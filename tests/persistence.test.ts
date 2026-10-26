import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { BetaMessageParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import {
  ConversationStore,
  deriveTitle,
  isValidConversationId,
  newConversationId,
  type Conversation,
} from "../src/persistence/conversation-store.js";
import { replayItems } from "../src/persistence/replay.js";
import { createDefaultRegistry } from "../src/tools/registry.js";
import { loadProjectMemory } from "../src/prompts/project-memory.js";
import { buildSystemPrompt } from "../src/prompts/system.js";
import { makeWorkspace } from "./helpers/workspace.js";

function conversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: newConversationId(),
    title: "Hola",
    createdAt: "2026-10-26T10:00:00.000Z",
    updatedAt: "2026-10-26T10:00:00.000Z",
    provider: "ollama",
    model: "m",
    messages: [{ role: "user", content: "hola" }],
    ...overrides,
  };
}

describe("ConversationStore", () => {
  it("guarda y vuelve a cargar una conversación idéntica", async () => {
    const store = new ConversationStore(await makeWorkspace());
    const original = conversation();
    store.save(original);
    expect(store.load(original.id)).toEqual(original);
  });

  it("lista la más reciente primero, con un resumen", async () => {
    const store = new ConversationStore(await makeWorkspace());
    const vieja = conversation({ title: "vieja", updatedAt: "2026-10-01T00:00:00.000Z" });
    const nueva = conversation({ title: "nueva", updatedAt: "2026-10-20T00:00:00.000Z" });
    store.save(vieja);
    store.save(nueva);
    expect(store.list().map((c) => c.title)).toEqual(["nueva", "vieja"]);
    expect(store.list()[0]).toMatchObject({ id: nueva.id, messageCount: 1, model: "m" });
    expect(store.latest()?.id).toBe(nueva.id);
  });

  it("sin conversaciones devuelve lista vacía (la carpeta aún no existe)", async () => {
    const store = new ConversationStore(await makeWorkspace());
    expect(store.list()).toEqual([]);
    expect(store.latest()).toBeNull();
  });

  it("ignora archivos corruptos o ajenos al listar", async () => {
    const store = new ConversationStore(await makeWorkspace());
    store.save(conversation());
    fs.writeFileSync(path.join(store.dir, `${newConversationId()}.json`), "{ esto no es json");
    fs.writeFileSync(path.join(store.dir, "notas.txt"), "hola");
    expect(store.list()).toHaveLength(1);
  });

  it("escribe de forma atómica: no deja archivos temporales", async () => {
    const store = new ConversationStore(await makeWorkspace());
    store.save(conversation());
    expect(fs.readdirSync(store.dir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it("borra conversaciones", async () => {
    const store = new ConversationStore(await makeWorkspace());
    const c = conversation();
    store.save(c);
    expect(store.delete(c.id)).toBe(true);
    expect(store.load(c.id)).toBeNull();
    expect(store.delete(c.id)).toBe(false);
  });

  it("rechaza ids que no son UUID (path traversal)", async () => {
    const store = new ConversationStore(await makeWorkspace());
    for (const bad of ["../../etc/passwd", "..", "abc", `${newConversationId()}/../x`]) {
      expect(isValidConversationId(bad)).toBe(false);
      expect(() => store.load(bad)).toThrow(/inválido/);
    }
  });
});

describe("deriveTitle", () => {
  it("usa el primer mensaje del usuario, en una línea y recortado", () => {
    expect(deriveTitle([{ role: "user", content: "  arregla\nel login  " }])).toBe("arregla el login");
    expect(deriveTitle([{ role: "user", content: "x".repeat(100) }])).toHaveLength(60);
    expect(deriveTitle([])).toBe("Conversación sin título");
  });
});

describe("replayItems", () => {
  it("reconstruye mensajes y empareja cada herramienta con su resultado", () => {
    const messages: BetaMessageParam[] = [
      { role: "user", content: "lee a.txt" },
      {
        role: "assistant",
        content: [
          { type: "text", text: "Voy." },
          { type: "tool_use", id: "t1", name: "read_file", input: { path: "a.txt" } },
        ],
      },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "no existe", is_error: true }] },
      { role: "assistant", content: [{ type: "text", text: "El archivo no existe." }] },
    ];

    expect(replayItems(messages, createDefaultRegistry())).toEqual([
      { kind: "user", text: "lee a.txt" },
      { kind: "assistant", text: "Voy." },
      { kind: "tool", id: "t1", name: "read_file", summary: "a.txt", risk: "read", result: "no existe", isError: true },
      { kind: "assistant", text: "El archivo no existe." },
    ]);
  });
});

describe("memoria del proyecto (AGENTS.md)", () => {
  it("se carga y entra en el system prompt", async () => {
    const root = await makeWorkspace({ "AGENTS.md": "- Los tests se corren con npm test\n" });
    const memory = loadProjectMemory(root);
    expect(memory).toBe("- Los tests se corren con npm test");
    const prompt = buildSystemPrompt({ workspaceRoot: root, platform: "linux", date: "2026-10-26", projectMemory: memory });
    expect(prompt).toContain("<project_memory>\n- Los tests se corren con npm test\n</project_memory>");
  });

  it("sin AGENTS.md no hay sección de memoria", async () => {
    const root = await makeWorkspace();
    expect(loadProjectMemory(root)).toBeNull();
    expect(buildSystemPrompt({ workspaceRoot: root, platform: "linux", date: "2026-10-26" })).not.toContain("<project_memory>");
  });

  it("recorta un AGENTS.md enorme", async () => {
    const root = await makeWorkspace({ "AGENTS.md": "a".repeat(50_000) });
    expect(loadProjectMemory(root)!.length).toBeLessThan(21_000);
  });
});
