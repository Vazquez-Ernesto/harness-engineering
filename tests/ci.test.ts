import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runShell, safeEnv } from "../src/tools/shell.js";
import {
  COMMENT_MARKER,
  readPullRequestNumber,
  sanitizeForComment,
  upsertPullRequestComment,
  writeOutputs,
} from "../src/ci/github.js";
import { applyApiKey, readActionInputs, runAction } from "../src/ci/action.js";
import { loadConfig } from "../src/config.js";
import { FakeModel, message, readFile, text } from "./helpers/fake-model.js";
import { ProviderError } from "../src/model/openai-compatible.js";
import { makeWorkspace } from "./helpers/workspace.js";

const REPORT = `Revisé el código.

## Diagnóstico
**Tests que fallan:** descuento
**Tipo:** bug en el código
**Causa:** el porcentaje se usa como fracción. Avisar a @equipo-pagos
**Evidencia:** src/descuento.js:7
**Arreglo propuesto:** dividir entre 100
**Confianza:** alta`;

/** Respuesta HTTP JSON para el fetch falso. */
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe("los secretos no llegan a los comandos", () => {
  afterEach(() => {
    delete process.env.OLLAMA_API_KEY;
    delete process.env.GITHUB_TOKEN;
  });

  it("safeEnv quita las claves del harness y deja el resto", () => {
    const env = safeEnv({ OLLAMA_API_KEY: "k", GITHUB_TOKEN: "t", PATH: "/bin", API_URL: "x" });
    expect(env).toEqual({ PATH: "/bin", API_URL: "x" });
  });

  it("un test malicioso no puede leer la API key ni el token", async () => {
    process.env.OLLAMA_API_KEY = "clave-secreta";
    process.env.GITHUB_TOKEN = "token-secreto";
    const root = await makeWorkspace();
    const run = await runShell('echo "[$OLLAMA_API_KEY][$GITHUB_TOKEN]"', { cwd: root, timeoutMs: 10_000 });
    expect(run.stdout).toBe("[][]\n");
  });
});

describe("integración con GitHub", () => {
  it("neutraliza menciones y recorta informes enormes", () => {
    expect(sanitizeForComment("hola @equipo y @org/team")).toBe("hola @​equipo y @​org/team");
    expect(sanitizeForComment("correo: a@b.com")).toBe("correo: a@​b.com");
    expect(sanitizeForComment("x".repeat(70_000)).length).toBeLessThan(61_000);
  });

  it("lee el número de PR del evento, o null si no es un PR", async () => {
    const root = await makeWorkspace({ "pr.json": '{"pull_request":{"number":42}}', "push.json": '{"ref":"refs/heads/main"}' });
    expect(readPullRequestNumber(path.join(root, "pr.json"))).toBe(42);
    expect(readPullRequestNumber(path.join(root, "push.json"))).toBeNull();
    expect(readPullRequestNumber(undefined)).toBeNull();
  });

  it("escribe outputs en el formato de $GITHUB_OUTPUT", async () => {
    const file = path.join(await makeWorkspace(), "out");
    writeOutputs(file, { kind: "bug en el código" });
    expect(fs.readFileSync(file, "utf8")).toBe("kind<<EOF_KIND\nbug en el código\nEOF_KIND\n");
  });

  it("crea el comentario si no existe", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(json(200, [{ id: 1, body: "otro" }])).mockResolvedValueOnce(json(201, {}));
    const result = await upsertPullRequestComment({ token: "t", repository: "o/r", prNumber: 7, fetch: fetchMock }, "hola");
    expect(result).toBe("created");
    const [url, init] = fetchMock.mock.calls[1]!;
    expect(url).toBe("https://api.github.com/repos/o/r/issues/7/comments");
    expect(init).toMatchObject({ method: "POST", body: '{"body":"hola"}' });
  });

  it("actualiza el comentario existente (lo encuentra aunque esté en la página 2)", async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => ({ id: i, body: "ruido" }));
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json(200, page1))
      .mockResolvedValueOnce(json(200, [{ id: 555, body: `${COMMENT_MARKER}\nviejo` }]))
      .mockResolvedValueOnce(json(200, {}));
    const result = await upsertPullRequestComment({ token: "t", repository: "o/r", prNumber: 7, fetch: fetchMock }, "nuevo");
    expect(result).toBe("updated");
    expect(fetchMock.mock.calls[2]![0]).toBe("https://api.github.com/repos/o/r/issues/comments/555");
    expect(fetchMock.mock.calls[2]![1]).toMatchObject({ method: "PATCH" });
  });

  it("propaga los errores de la API", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response("prohibido", { status: 403 }));
    await expect(upsertPullRequestComment({ token: "t", repository: "o/r", prNumber: 7, fetch: fetchMock }, "x")).rejects.toThrow(/403/);
  });
});

describe("inputs de la Action", () => {
  it("lee los inputs con sus valores por defecto", () => {
    expect(readActionInputs({ HARNESS_TEST_COMMAND: " npm test ", GITHUB_WORKSPACE: "/repo", HARNESS_WORKING_DIRECTORY: "app" })).toEqual({
      testCommand: "npm test",
      workingDirectory: "/repo/app",
      comment: true,
      failOnTestFailure: true,
    });
    expect(() => readActionInputs({})).toThrow(/test-command/);
  });

  it("traduce api-key a la variable del proveedor", () => {
    const env: NodeJS.ProcessEnv = { HARNESS_PROVIDER: "ollama", HARNESS_API_KEY: "k" };
    applyApiKey(env);
    expect(env.OLLAMA_API_KEY).toBe("k");
  });

  it("un input model vacío usa el modelo por defecto del proveedor", () => {
    expect(loadConfig({ HARNESS_PROVIDER: "ollama", HARNESS_MODEL: "", OLLAMA_API_KEY: "k" }).model).toBe("gpt-oss:120b");
  });
});

describe("runAction", () => {
  async function setup(files: Record<string, string>, extraEnv: NodeJS.ProcessEnv = {}) {
    const repo = await makeWorkspace({ "src/app.js": "module.exports = 1;\n", ...files });
    const meta = await makeWorkspace({ "event.json": '{"pull_request":{"number":7}}' });
    const env: NodeJS.ProcessEnv = {
      GITHUB_WORKSPACE: repo,
      GITHUB_REPOSITORY: "o/r",
      GITHUB_EVENT_PATH: path.join(meta, "event.json"),
      GITHUB_OUTPUT: path.join(meta, "output"),
      GITHUB_STEP_SUMMARY: path.join(meta, "summary"),
      HARNESS_GITHUB_TOKEN: "token",
      HARNESS_PROVIDER: "ollama",
      HARNESS_API_KEY: "k",
      HARNESS_TEST_COMMAND: "exit 1",
      ...extraEnv,
    };
    return { env, meta };
  }

  it("tests en rojo: diagnostica, escribe outputs y resumen, comenta en el PR y falla el job", async () => {
    const { env, meta } = await setup({ "src/descuento.js": "x" });
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(json(200, [])).mockResolvedValueOnce(json(201, {}));

    const code = await runAction({
      env,
      model: new FakeModel([readFile("src/app.js"), message("end_turn", [text(REPORT)])]),
      fetch: fetchMock,
      log: () => {},
    });

    expect(code).toBe(1);
    expect(fs.readFileSync(path.join(meta, "output"), "utf8")).toContain("kind<<EOF_KIND\nbug en el código\nEOF_KIND");
    expect(fs.readFileSync(path.join(meta, "summary"), "utf8")).toContain("**Tipo:** bug en el código");
    const body = JSON.parse(fetchMock.mock.calls[1]![1]!.body as string).body as string;
    expect(body.startsWith(COMMENT_MARKER)).toBe(true);
    expect(body).toContain("## Diagnóstico");
    expect(body).not.toContain("Revisé el código"); // solo la sección del informe
    expect(body).toContain("@​equipo-pagos"); // la mención quedó neutralizada
    expect(body).toContain("no modificó nada");
  });

  it("si el modelo no responde (503), informa los tests en rojo sin diagnóstico en vez de romperse", async () => {
    const { env, meta } = await setup({}, { HARNESS_TEST_COMMAND: "echo test roto; exit 1" });
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(json(200, [])).mockResolvedValueOnce(json(201, {}));
    const lines: string[] = [];

    const code = await runAction({
      env,
      model: new FakeModel([new ProviderError("gemini", 503, "This model is currently experiencing high demand.")]),
      fetch: fetchMock,
      log: (l) => lines.push(l),
    });

    expect(code).toBe(1);
    expect(lines).toContain("test roto"); // la salida de los tests no se pierde
    expect(fs.readFileSync(path.join(meta, "output"), "utf8")).toContain("not_diagnosed");
    const body = JSON.parse(fetchMock.mock.calls[1]![1]!.body as string).body as string;
    expect(body.startsWith(COMMENT_MARKER)).toBe(true);
    expect(body).toContain("no hay diagnóstico");
    expect(body).toContain("gemini respondió 503: This model is currently experiencing high demand.");
  });

  it("con fail-on-test-failure=false no falla el job", async () => {
    const { env } = await setup({}, { HARNESS_FAIL_ON_TEST_FAILURE: "false", HARNESS_COMMENT: "false" });
    const code = await runAction({ env, model: new FakeModel([readFile("src/app.js"), message("end_turn", [text(REPORT)])]), log: () => {} });
    expect(code).toBe(0);
  });

  it("si los tests pasan, actualiza el comentario anterior para no dejar un diagnóstico viejo", async () => {
    const { env } = await setup({}, { HARNESS_TEST_COMMAND: "exit 0" });
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json(200, [{ id: 9, body: `${COMMENT_MARKER}\nviejo` }]))
      .mockResolvedValueOnce(json(200, {}));

    const code = await runAction({ env, model: new FakeModel([]), fetch: fetchMock, log: () => {} });

    expect(code).toBe(0);
    expect(JSON.parse(fetchMock.mock.calls[1]![1]!.body as string).body).toContain("Los tests pasan");
  });

  it("sin API key (p. ej. PR desde un fork) igual ejecuta los tests: si fallan, el job falla", async () => {
    const { env, meta } = await setup({}, { HARNESS_API_KEY: "", HARNESS_TEST_COMMAND: "echo test roto; exit 1" });
    const lines: string[] = [];
    const code = await runAction({ env, log: (l) => lines.push(l) });
    expect(code).toBe(1);
    expect(lines[0]).toMatch(/::warning::.*no hay API key/);
    expect(lines).toContain("test roto");
    expect(fs.readFileSync(path.join(meta, "output"), "utf8")).toContain("not_diagnosed");
  });

  it("sin API key y con los tests en verde, el job pasa", async () => {
    const { env } = await setup({}, { HARNESS_API_KEY: "", HARNESS_TEST_COMMAND: "exit 0" });
    expect(await runAction({ env, log: () => {} })).toBe(0);
  });

  it("acepta el proveedor en mayúsculas también en la Action", () => {
    const env: NodeJS.ProcessEnv = { HARNESS_PROVIDER: "GEMINI", HARNESS_API_KEY: "k" };
    applyApiKey(env);
    expect(env.GEMINI_API_KEY).toBe("k");
  });

  it("si comentar falla, avisa pero mantiene el resultado de los tests", async () => {
    const { env } = await setup({});
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response("prohibido", { status: 403 }));
    const lines: string[] = [];
    const code = await runAction({
      env,
      model: new FakeModel([readFile("src/app.js"), message("end_turn", [text(REPORT)])]),
      fetch: fetchMock,
      log: (l) => lines.push(l),
    });
    expect(code).toBe(1);
    expect(lines.some((l) => l.includes("::warning::harness: no pude comentar"))).toBe(true);
  });
});
