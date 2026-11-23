import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadCases, type EvalCase } from "../src/evals/cases.js";
import { scoreDiagnosis } from "../src/evals/score.js";
import { runEvals } from "../src/evals/runner.js";
import { renderMarkdown, resultsBaseName } from "../src/evals/report.js";
import { parseEvalsArgs } from "../src/evals/cli.js";
import { parseDiagnosis } from "../src/qa/report.js";
import { ProviderError } from "../src/model/openai-compatible.js";
import { loadConfig } from "../src/config.js";
import { FakeModel, message, readFile, text } from "./helpers/fake-model.js";

const cases = loadCases(path.resolve("evals/cases"));
const byId = (id: string) => cases.find((c) => c.id === id)!;
const config = loadConfig({ OLLAMA_BASE_URL: "http://127.0.0.1:1/v1", HARNESS_MODEL: "gpt-oss:120b" });

function report(kind: string, evidence: string): string {
  return `## Diagnóstico
**Tests que fallan:** algo
**Tipo:** ${kind}
**Causa:** algo
**Evidencia:** ${evidence}
**Arreglo propuesto:** algo
**Confianza:** alta`;
}

function runsDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "eval-runs-"));
}

describe("scoreDiagnosis", () => {
  const expected = byId("bug-descuento").expected;

  it("acierta con el tipo correcto y el archivo en la evidencia (ruta o nombre)", () => {
    expect(scoreDiagnosis(parseDiagnosis(report("bug en el código", "src/descuento.js:7")), expected).passed).toBe(true);
    expect(scoreDiagnosis(parseDiagnosis(report("bug en el código", "en descuento.js, línea 7")), expected).passed).toBe(true);
  });

  it("no basta con acertar el tipo si la evidencia no señala el archivo", () => {
    const score = scoreDiagnosis(parseDiagnosis(report("bug en el código", "el código del descuento")), expected);
    expect(score).toEqual({ kindOk: true, evidenceOk: false, passed: false });
  });

  it("falla si el tipo es otro", () => {
    expect(scoreDiagnosis(parseDiagnosis(report("test incorrecto", "src/descuento.js")), expected).passed).toBe(false);
  });
});

describe("runEvals", () => {
  it("ejecuta cada caso, puntúa y resume", async () => {
    const scripts = [
      [readFile("src/descuento.js"), message("end_turn", [text(report("bug en el código", "src/descuento.js:7"))])],
      [readFile("src/numeros.js"), message("end_turn", [text(report("bug en el código", "src/numeros.js"))])], // test-espar: tipo equivocado
    ];
    const summary = await runEvals({
      config,
      cases: [byId("bug-descuento"), byId("test-espar")],
      repeat: 1,
      runsDir: runsDir(),
      modelFactory: () => new FakeModel(scripts.shift()!),
    });

    expect(summary).toMatchObject({ total: 2, passed: 1, kindCorrect: 1, accuracy: 0.5, model: "gpt-oss:120b" });
    expect(summary.runs.map((r) => [r.caseId, r.status, r.score.passed])).toEqual([
      ["bug-descuento", "diagnosed", true],
      ["test-espar", "diagnosed", false],
    ]);
  });

  it("repite cada caso --repeat veces en copias limpias", async () => {
    const summary = await runEvals({
      config,
      cases: [byId("flaky-latencia")],
      repeat: 2,
      runsDir: runsDir(),
      modelFactory: () => new FakeModel([readFile("test/servicio.test.js"), message("end_turn", [text(report("flaky", "test/servicio.test.js"))])]),
    });
    // Copias limpias: el estado del flaky no pasa de una ejecución a la siguiente, así que ambas fallan y se diagnostican.
    expect(summary.runs.map((r) => r.status)).toEqual(["diagnosed", "diagnosed"]);
    expect(summary.accuracy).toBe(1);
  });

  it("si el caso no reproduce el fallo, cuenta como no acertado sin llamar al modelo", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eval-pasa-"));
    const passing: EvalCase = { ...byId("bug-descuento"), id: "pasa", testCommand: "exit 0", dir };
    const model = new FakeModel([]);
    const summary = await runEvals({ config, cases: [passing], repeat: 1, runsDir: runsDir(), modelFactory: () => model });
    expect(summary.runs[0]).toMatchObject({ status: "passed", score: { passed: false } });
    expect(model.requests).toHaveLength(0);
  });

  it("un error del modelo no detiene las evals: queda registrado", async () => {
    const summary = await runEvals({
      config,
      cases: [byId("bug-descuento")],
      repeat: 1,
      runsDir: runsDir(),
      modelFactory: () => new FakeModel([new Error("se cayó el proveedor")]),
    });
    expect(summary.runs[0]).toMatchObject({ status: "error", error: "se cayó el proveedor" });
  });
});

describe("errores que no se arreglan reintentando", () => {
  it("sin créditos (402) corta las evals en el primer intento en vez de seguir fallando", async () => {
    let created = 0;
    const summary = await runEvals({
      config,
      cases: [byId("bug-descuento"), byId("test-espar")],
      repeat: 3,
      runsDir: runsDir(),
      modelFactory: () => {
        created++;
        return new FakeModel([new ProviderError("ollama", 402, "Add usage credits")]);
      },
    });
    expect(created).toBe(1);
    expect(summary.runs).toHaveLength(1);
    expect(summary.aborted).toMatch(/402/);
  });

  it("un error pasajero no corta las evals", async () => {
    const summary = await runEvals({
      config,
      cases: [byId("bug-descuento")],
      repeat: 2,
      runsDir: runsDir(),
      modelFactory: () => new FakeModel([new ProviderError("ollama", 503, "saturado")]),
    });
    expect(summary.runs).toHaveLength(2);
    expect(summary.aborted).toBeNull();
  });
});

describe("informe y CLI", () => {
  it("el nombre del archivo de resultados es seguro aunque el modelo tenga ':' o '/'", () => {
    const name = resultsBaseName({ startedAt: "2026-11-22T10:00:00.000Z", provider: "ollama", model: "qwen/qwen3:480b" } as never);
    expect(name).toBe("2026-11-22_ollama_qwen-qwen3-480b");
  });

  it("el Markdown incluye el acierto global y una fila por caso", async () => {
    const summary = await runEvals({
      config,
      cases: [byId("bug-descuento")],
      repeat: 1,
      runsDir: runsDir(),
      modelFactory: () => new FakeModel([readFile("src/descuento.js"), message("end_turn", [text(report("bug en el código", "src/descuento.js"))])]),
    });
    const md = renderMarkdown(summary);
    expect(summary.runs[0]!.report).toMatch(/^## Diagnóstico/);
    expect(md).toContain("**Acierto: 100 %** (1/1)");
    expect(md).toContain("| bug-descuento | bug en el código | bug en el código | 1/1 | **1/1** |");
  });

  it("parseEvalsArgs valida los argumentos", () => {
    expect(parseEvalsArgs(["--case", "a,b", "--repeat", "3", "--min-score", "0.8"])).toMatchObject({
      cases: ["a", "b"],
      repeat: 3,
      minScore: 0.8,
    });
    expect(() => parseEvalsArgs(["--repeat", "0"])).toThrow(/entero/);
    expect(() => parseEvalsArgs(["--min-score", "80"])).toThrow(/entre 0 y 1/);
    expect(() => parseEvalsArgs(["--nada"])).toThrow(/desconocido/);
  });
});

it("el informe cita el diagnóstico de los casos fallados, para ver por qué fallaron", async () => {
  const summary = await runEvals({
    config,
    cases: [byId("bug-descuento")],
    repeat: 1,
    runsDir: runsDir(),
    modelFactory: () =>
      new FakeModel([readFile("src/descuento.js"), message("end_turn", [text(report("bug en el código", "test/descuento.test.js:6"))])]),
  });
  expect(renderMarkdown(summary)).toContain("  > **Evidencia:** test/descuento.test.js:6");
});
