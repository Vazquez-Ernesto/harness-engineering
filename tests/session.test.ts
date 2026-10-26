/**
 * Tests de la sesión web: simulan lo que haría el navegador (mensajes del
 * protocolo) y comprueban lo que el servidor le respondería. Sin red.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Session } from "../src/server/session.js";
import type { ServerMessage } from "../src/server/protocol.js";
import { isAllowedOrigin } from "../src/server/server.js";
import { loadConfig } from "../src/config.js";
import { ConversationStore } from "../src/persistence/conversation-store.js";
import { FakeModel, message, text, toolUse } from "./helpers/fake-model.js";
import { makeWorkspace } from "./helpers/workspace.js";

const env = { OPENROUTER_API_KEY: "x" };

function makeSession(root: string, model: FakeModel) {
  const sent: ServerMessage[] = [];
  const session = new Session({
    config: loadConfig(env),
    workspaceRoot: root,
    send: (m) => sent.push(m),
    env,
    modelFactory: () => model,
    persistTranscript: false,
  });
  return { session, sent };
}

/** Espera hasta que llegue un mensaje del tipo indicado. */
async function waitFor(sent: ServerMessage[], type: ServerMessage["type"]): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (sent.some((m) => m.type === type)) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`No llegó ningún mensaje "${type}"`);
}

describe("Session", () => {
  it("al conectar envía la info de sesión con los proveedores", async () => {
    const { sent } = makeSession(await makeWorkspace(), new FakeModel([]));
    const info = sent.find((m) => m.type === "session");
    expect(info).toMatchObject({ provider: "openrouter" });
    expect(info?.type === "session" && info.providers.find((p) => p.id === "openrouter")?.configured).toBe(true);
    expect(info?.type === "session" && info.providers.find((p) => p.id === "gemini")?.configured).toBe(false);
  });

  it("flujo completo: pide permiso, el usuario aprueba y se escribe el archivo", async () => {
    const root = await makeWorkspace();
    const model = new FakeModel([
      message("tool_use", [toolUse("write_file", { path: "hola.txt", content: "hola" })]),
      message("end_turn", [text("Listo.")]),
    ]);
    const { session, sent } = makeSession(root, model);

    const turn = session.handle({ type: "user_message", text: "crea hola.txt" });
    await waitFor(sent, "approval_request");
    const request = sent.find((m) => m.type === "approval_request");
    await session.handle({ type: "approval", toolUseId: request!.type === "approval_request" ? request!.toolUseId : "", answer: "yes" });
    await turn;

    expect(await fs.readFile(path.join(root, "hola.txt"), "utf8")).toBe("hola");
    expect(sent.map((m) => m.type)).toEqual([
      "session", "conversations", "conversation",
      "busy", "tool_call", "approval_request", "tool_result", "text", "turn_end",
      "conversations", // se guardó la conversación al terminar el turno
      "busy",
    ]);
  });

  it("cancelar rechaza la aprobación pendiente y no escribe nada", async () => {
    const root = await makeWorkspace();
    const model = new FakeModel([message("tool_use", [toolUse("write_file", { path: "x.txt", content: "x" })])]);
    const { session, sent } = makeSession(root, model);

    const turn = session.handle({ type: "user_message", text: "escribe" });
    await waitFor(sent, "approval_request");
    await session.handle({ type: "cancel" });
    await turn;

    expect(sent).toContainEqual(expect.objectContaining({ type: "turn_end", outcome: "aborted" }));
    await expect(fs.access(path.join(root, "x.txt"))).rejects.toThrow();
  });

  it("no permite elegir un proveedor sin clave", async () => {
    const { session, sent } = makeSession(await makeWorkspace(), new FakeModel([]));
    await session.handle({ type: "configure", provider: "gemini", model: "" });
    expect(sent.at(-1)).toMatchObject({ type: "error", message: expect.stringMatching(/GEMINI_API_KEY/) });
  });
});

describe("Session: persistencia de conversaciones", () => {
  const last = <T extends ServerMessage["type"]>(sent: ServerMessage[], type: T) =>
    sent.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type).at(-1)!;

  it("guarda la conversación al terminar el turno y la muestra en el historial", async () => {
    const root = await makeWorkspace();
    const { session, sent } = makeSession(root, new FakeModel([message("end_turn", [text("¡Hola!")])]));

    await session.handle({ type: "user_message", text: "hola agente" });

    const list = last(sent, "conversations").list;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ title: "hola agente", messageCount: 2, provider: "openrouter" });
    expect(new ConversationStore(root).load(list[0]!.id)?.messages).toHaveLength(2);
  });

  it("al reabrir una conversación, el agente recibe todo el contexto anterior", async () => {
    const root = await makeWorkspace();
    const first = makeSession(root, new FakeModel([message("end_turn", [text("Tu color favorito es el azul.")])]));
    await first.session.handle({ type: "user_message", text: "mi color favorito es el azul" });
    const id = last(first.sent, "conversations").list[0]!.id;

    // Otra pestaña (o tras reiniciar el servidor): sesión nueva, mismo workspace.
    const model = new FakeModel([message("end_turn", [text("Azul.")])]);
    const second = makeSession(root, model);
    await second.session.handle({ type: "open_conversation", id });

    expect(last(second.sent, "conversation")).toMatchObject({
      id,
      items: [
        { kind: "user", text: "mi color favorito es el azul" },
        { kind: "assistant", text: "Tu color favorito es el azul." },
      ],
    });

    await second.session.handle({ type: "user_message", text: "¿cuál es mi color favorito?" });
    // El modelo recibió la conversación anterior + la pregunta nueva.
    expect(model.requests[0]!.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    // Y se sigue guardando en la MISMA conversación, no en una nueva.
    expect(new ConversationStore(root).list()).toHaveLength(1);
    expect(new ConversationStore(root).load(id)?.messages).toHaveLength(4);
  });

  it("Nueva conversación empieza sin contexto y con otro id", async () => {
    const root = await makeWorkspace();
    const model = new FakeModel([message("end_turn", [text("uno")]), message("end_turn", [text("dos")])]);
    const { session, sent } = makeSession(root, model);
    await session.handle({ type: "user_message", text: "primera" });
    const firstId = last(sent, "conversation").id;

    await session.handle({ type: "reset" });
    await session.handle({ type: "user_message", text: "segunda" });

    expect(last(sent, "conversation").id).not.toBe(firstId);
    expect(model.requests[1]!.messages).toHaveLength(1);
    expect(new ConversationStore(root).list().map((c) => c.title)).toEqual(["segunda", "primera"]);
  });

  it("borrar la conversación activa la quita del historial y empieza una nueva", async () => {
    const root = await makeWorkspace();
    const { session, sent } = makeSession(root, new FakeModel([message("end_turn", [text("ok")])]));
    await session.handle({ type: "user_message", text: "borrame" });
    const id = last(sent, "conversation").id;

    await session.handle({ type: "delete_conversation", id });

    expect(last(sent, "conversations").list).toEqual([]);
    expect(last(sent, "conversation").id).not.toBe(id);
  });

  it("rechaza ids inválidos que vienen del navegador", async () => {
    const { session, sent } = makeSession(await makeWorkspace(), new FakeModel([]));
    await session.handle({ type: "open_conversation", id: "../../etc/passwd" });
    expect(sent.at(-1)).toMatchObject({ type: "error", message: "Id de conversación inválido." });
    await session.handle({ type: "delete_conversation", id: "../x" });
    expect(sent.at(-1)).toMatchObject({ type: "error", message: "Id de conversación inválido." });
  });
});

describe("isAllowedOrigin (protección contra Cross-Site WebSocket Hijacking)", () => {
  it("acepta la propia UI y el servidor de desarrollo de Vite", () => {
    expect(isAllowedOrigin("http://localhost:4317", 4317)).toBe(true);
    expect(isAllowedOrigin("http://127.0.0.1:5173", 4317)).toBe(true);
  });

  it("rechaza otras webs y conexiones sin Origin", () => {
    expect(isAllowedOrigin("https://web-maliciosa.com", 4317)).toBe(false);
    expect(isAllowedOrigin("http://localhost:9999", 4317)).toBe(false);
    expect(isAllowedOrigin(undefined, 4317)).toBe(false);
  });
});
