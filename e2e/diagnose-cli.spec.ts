/**
 * E2E de la CLI de QA: ejecuta `harness diagnose` de verdad (proceso aparte)
 * sobre el proyecto demo con un bug sembrado, contra el modelo falso.
 * No usa el navegador: Playwright aquí solo es el runner.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { MOCK_LLM_PORT } from "../playwright.config.js";

function runDiagnose(cwd: string, testCommand: string, out?: string) {
  const args = ["--import", "tsx", "src/cli.ts", "diagnose", "--cwd", cwd, "--test", testCommand];
  if (out) args.push("--out", out);
  return spawnSync("node", args, {
    encoding: "utf8",
    timeout: 60_000,
    env: {
      ...process.env,
      HARNESS_PROVIDER: "ollama",
      HARNESS_MODEL: "modelo-e2e",
      OLLAMA_BASE_URL: `http://127.0.0.1:${MOCK_LLM_PORT}/v1`,
      OLLAMA_API_KEY: "",
      NO_COLOR: "1",
    },
  });
}

test("diagnostica el bug sembrado en tienda-demo y guarda el informe", () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "diag-")), "informe.md");

  const result = runDiagnose("examples/tienda-demo", "npm test", out);

  expect(result.status, result.stderr).toBe(1); // 1 = tests en rojo, con diagnóstico
  expect(result.stdout).toContain("read_file src/descuento.js");
  expect(result.stdout).toContain("tipo: bug en el código · confianza: alta");
  const report = fs.readFileSync(out, "utf8");
  expect(report).toMatch(/^## Diagnóstico/);
  expect(report).toContain("**Tipo:** bug en el código");
});

test("si los tests pasan, sale con 0 sin llamar al modelo", () => {
  const result = runDiagnose("examples/tienda-demo", "node -e 'process.exit(0)'");
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain("Los tests pasan");
});
