/**
 * "Tests de los tests": comprueba que cada caso de evals/cases está bien hecho.
 *
 * Si un caso falla por el motivo equivocado (o no falla), la eval mide otra
 * cosa y sus números mienten. Esto ya pasó una vez: los casos heredaban
 * "type": "module" del package.json raíz y fallaban con "require is not
 * defined" en vez de con el bug sembrado.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CASE_FILE, loadCases, prepareWorkspace } from "../src/evals/cases.js";
import { runShell } from "../src/tools/shell.js";

const CASES_DIR = path.resolve("evals/cases");
const cases = loadCases(CASES_DIR);

/** Copia fuera del repo, como la vería alguien que clona solo ese proyecto. */
function freshCopy(id: string): string {
  const evalCase = cases.find((c) => c.id === id)!;
  return prepareWorkspace(evalCase, path.join(fs.mkdtempSync(path.join(os.tmpdir(), "eval-case-")), id));
}

function sourceFiles(dir: string): string[] {
  return fs
    .readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => !f.endsWith(CASE_FILE) && fs.statSync(path.join(dir, f)).isFile());
}

describe("casos de evals", () => {
  it("hay casos de los cuatro tipos de fallo", () => {
    const kinds = new Set(cases.map((c) => c.expected.kind));
    expect([...kinds].sort()).toEqual(["bug en el código", "entorno", "flaky", "test incorrecto"]);
  });

  describe.each(cases.map((c) => [c.id, c] as const))("%s", (id, evalCase) => {
    it("los archivos esperados existen", () => {
      for (const file of evalCase.expected.files) {
        expect(fs.existsSync(path.join(evalCase.dir, file)), file).toBe(true);
      }
    });

    it("no da pistas de la respuesta en el código", () => {
      for (const file of sourceFiles(evalCase.dir)) {
        const content = fs.readFileSync(path.join(evalCase.dir, file), "utf8").toLowerCase();
        for (const hint of ["bug", "sembrado", "flaky", "falla a propósito"]) {
          expect(content.includes(hint), `"${hint}" en ${file}`).toBe(false);
        }
      }
    });

    it("la copia de trabajo no incluye la respuesta (case.json)", () => {
      expect(fs.existsSync(path.join(freshCopy(id), CASE_FILE))).toBe(false);
    });

    it("los tests fallan, y por el motivo sembrado", async () => {
      const run = await runShell(evalCase.testCommand, { cwd: freshCopy(id), timeoutMs: 30_000 });
      expect(run.exitCode).not.toBe(0);
      expect(run.stdout + run.stderr).toContain(evalCase.expectedOutput);
    });

    if (evalCase.expected.kind === "flaky") {
      it("es flaky de verdad: al repetir, pasa", async () => {
        const dir = freshCopy(id);
        const first = await runShell(evalCase.testCommand, { cwd: dir, timeoutMs: 30_000 });
        const second = await runShell(evalCase.testCommand, { cwd: dir, timeoutMs: 30_000 });
        expect(first.exitCode).not.toBe(0);
        expect(second.exitCode).toBe(0);
      });
    }
  });
});
