/**
 * `harness ci`: lo que ejecuta la GitHub Action (action.yml).
 *
 *   1. Corre `diagnose` con la configuración que llega por variables de entorno.
 *   2. Escribe los outputs del step y el resumen del job.
 *   3. En un PR, crea o actualiza UN comentario con el diagnóstico (o avisa
 *      de que los tests ya pasan, para no dejar un diagnóstico viejo).
 *   4. Devuelve el código de salida: falla el job si los tests fallan
 *      (configurable con fail-on-test-failure).
 *
 * Las claves y el token nunca llegan a los tests: runShell los quita del entorno.
 */
import path from "node:path";
import { loadConfig, type HarnessConfig } from "../config.js";
import type { ModelClient } from "../model/client.js";
import { PROVIDERS, isProviderId, isConfigured } from "../model/providers.js";
import { DiagnoseModelError, diagnose, type DiagnoseResult } from "../qa/diagnose.js";
import { runShell } from "../tools/shell.js";
import {
  COMMENT_MARKER,
  appendSummary,
  readPullRequestNumber,
  sanitizeForComment,
  upsertPullRequestComment,
  writeOutputs,
} from "./github.js";

export interface ActionInputs {
  testCommand: string;
  workingDirectory: string;
  comment: boolean;
  failOnTestFailure: boolean;
}

/** Lee los inputs que action.yml pasa como variables de entorno HARNESS_*. */
export function readActionInputs(env: NodeJS.ProcessEnv): ActionInputs {
  const testCommand = env.HARNESS_TEST_COMMAND?.trim();
  if (!testCommand) throw new Error("Falta el input test-command (p. ej. \"npm test\").");
  const workspace = env.GITHUB_WORKSPACE ?? process.cwd();
  return {
    testCommand,
    workingDirectory: path.resolve(workspace, env.HARNESS_WORKING_DIRECTORY || "."),
    comment: (env.HARNESS_COMMENT ?? "true").toLowerCase() !== "false",
    failOnTestFailure: (env.HARNESS_FAIL_ON_TEST_FAILURE ?? "true").toLowerCase() !== "false",
  };
}

/**
 * El input api-key es genérico; el harness espera la variable del proveedor
 * (OLLAMA_API_KEY, GEMINI_API_KEY...). Aquí se traduce una en la otra.
 */
export function applyApiKey(env: NodeJS.ProcessEnv): void {
  const key = env.HARNESS_API_KEY;
  const provider = env.HARNESS_PROVIDER?.trim().toLowerCase();
  if (!key || !provider) return;
  if (!isProviderId(provider)) throw new Error(`Proveedor desconocido: ${provider}`);
  env[PROVIDERS[provider].apiKeyEnv] = key;
}

export function renderComment(result: DiagnoseResult, inputs: ActionInputs, config: HarnessConfig, durationMs: number): string {
  const steps = result.status === "passed" ? "" : ` · ${result.turn.steps} pasos`;
  const footer = `<sub>harness · ${config.provider} · ${config.model}${steps} · ${(durationMs / 1000).toFixed(1)} s. El agente solo leyó archivos y volvió a ejecutar \`${inputs.testCommand}\`: no modificó nada.</sub>`;
  if (result.status === "passed") {
    return `${COMMENT_MARKER}\n### Diagnóstico de tests\n\nLos tests pasan (\`${inputs.testCommand}\`). Nada que diagnosticar.\n\n${footer}`;
  }
  const header = `${COMMENT_MARKER}\n### Diagnóstico de tests\n\nLos tests fallan (\`${inputs.testCommand}\`, código ${result.exitCode ?? "señal"}).`;
  if (result.status === "no_report") {
    return `${header}\n\nNo se pudo generar un diagnóstico con el formato esperado. Revisa el log del job.\n\n${footer}`;
  }
  return `${header}\n\n${sanitizeForComment(result.diagnosis.section)}\n\n${footer}`;
}

export interface RunActionOptions {
  env?: NodeJS.ProcessEnv;
  /** Para tests. */
  model?: ModelClient;
  fetch?: typeof fetch;
  log?: (line: string) => void;
}

export async function runAction(options: RunActionOptions = {}): Promise<number> {
  const env = options.env ?? process.env;
  const log = options.log ?? ((line: string) => console.log(line));
  const inputs = readActionInputs(env);
  applyApiKey(env);
  const config = loadConfig(env);

  if (!options.model && !isConfigured(config.provider, env)) {
    // Típico en PRs desde forks: GitHub no pasa secretos y no hay clave.
    // Sin clave no hay diagnóstico, pero los tests SÍ se ejecutan: si no, la
    // CI quedaría en verde sin haber probado nada.
    log(`::warning::harness: no hay API key para ${config.provider}; los tests se ejecutan, pero sin diagnóstico.`);
    return runTestsWithoutDiagnosis(inputs, env, log);
  }

  log(`harness: ejecutando \`${inputs.testCommand}\` en ${inputs.workingDirectory}`);
  const started = Date.now();
  let result: DiagnoseResult;
  try {
    result = await diagnose({
      config,
      workspaceRoot: inputs.workingDirectory,
      testCommand: inputs.testCommand,
      model: options.model,
      events: { onToolCall: ({ name, summary }) => log(`  ${name} ${summary}`) },
    });
  } catch (err) {
    if (!(err instanceof DiagnoseModelError)) throw err;
    // Los tests fallaron y el modelo no respondió: se informa igual, sin diagnóstico.
    return reportWithoutDiagnosis(err, inputs, config, env, log, options.fetch);
  }
  const durationMs = Date.now() - started;
  logTestOutput(result.testOutput, log);

  const kind = result.status === "passed" ? "" : (result.diagnosis.kind ?? "");
  const confidence = result.status === "passed" ? "" : (result.diagnosis.confidence ?? "");
  writeOutputs(env.GITHUB_OUTPUT, { status: result.status, kind, confidence });

  const body = renderComment(result, inputs, config, durationMs);
  appendSummary(env.GITHUB_STEP_SUMMARY, body.replace(COMMENT_MARKER, "").trim());
  log(result.status === "passed" ? "harness: los tests pasan." : `harness: ${result.status} · ${kind || "sin tipo"} · ${confidence || "?"}`);

  await commentOnPullRequest(body, inputs, env, log, options.fetch);

  if (result.status === "passed") return 0;
  return inputs.failOnTestFailure ? 1 : 0;
}

/** Crea o actualiza el comentario del harness en el PR, si corresponde. */
async function commentOnPullRequest(
  body: string,
  inputs: ActionInputs,
  env: NodeJS.ProcessEnv,
  log: (line: string) => void,
  fetchImpl?: typeof fetch,
): Promise<void> {
  const prNumber = readPullRequestNumber(env.GITHUB_EVENT_PATH);
  const token = env.HARNESS_GITHUB_TOKEN;
  if (!inputs.comment || prNumber === null || !token || !env.GITHUB_REPOSITORY) return;
  try {
    const action = await upsertPullRequestComment(
      { token, repository: env.GITHUB_REPOSITORY, prNumber, apiUrl: env.GITHUB_API_URL, fetch: fetchImpl },
      body,
    );
    log(`harness: comentario ${action === "created" ? "creado" : "actualizado"} en el PR #${prNumber}.`);
  } catch (err) {
    // Un fallo al comentar no debe ocultar el resultado de los tests.
    log(`::warning::harness: no pude comentar en el PR: ${(err as Error).message}`);
  }
}

/**
 * El modelo no respondió (caído, saturado, sin créditos...). Los tests ya
 * fallaron: eso se informa igual, para que nadie confunda "el diagnóstico no
 * llegó" con "no pasó nada". Un PR no debería quedarse sin señal por culpa del proveedor.
 */
async function reportWithoutDiagnosis(
  err: DiagnoseModelError,
  inputs: ActionInputs,
  config: HarnessConfig,
  env: NodeJS.ProcessEnv,
  log: (line: string) => void,
  fetchImpl?: typeof fetch,
): Promise<number> {
  logTestOutput(err.testOutput, log);
  const reason = err.message.replace(/\s+/g, " ").slice(0, 300);
  log(`::warning::harness: los tests fallan, pero ${config.provider} no pudo diagnosticar: ${reason}`);
  writeOutputs(env.GITHUB_OUTPUT, { status: "not_diagnosed", kind: "", confidence: "" });
  const body = [
    COMMENT_MARKER,
    "### Diagnóstico de tests",
    "",
    `Los tests fallan (\`${inputs.testCommand}\`, código ${err.exitCode ?? "señal"}), pero esta vez **no hay diagnóstico**: el modelo (${config.provider} · ${config.model}) no respondió.`,
    "",
    `> ${sanitizeForComment(reason)}`,
    "",
    "Suele ser temporal (demanda alta, límite de uso): vuelve a ejecutar el job en unos minutos. La salida de los tests está en el log del job.",
  ].join("\n");
  appendSummary(env.GITHUB_STEP_SUMMARY, body.replace(COMMENT_MARKER, "").trim());
  await commentOnPullRequest(body, inputs, env, log, fetchImpl);
  return inputs.failOnTestFailure ? 1 : 0;
}

/** Sin modelo: solo ejecuta los tests y respeta fail-on-test-failure. */
async function runTestsWithoutDiagnosis(inputs: ActionInputs, env: NodeJS.ProcessEnv, log: (line: string) => void): Promise<number> {
  const run = await runShell(inputs.testCommand, { cwd: inputs.workingDirectory, timeoutMs: 10 * 60_000 });
  logTestOutput([run.stdout, run.stderr].filter(Boolean).join("\n"), log);
  const passed = run.exitCode === 0;
  writeOutputs(env.GITHUB_OUTPUT, { status: passed ? "passed" : "not_diagnosed", kind: "", confidence: "" });
  log(passed ? "harness: los tests pasan." : `harness: los tests fallan (código ${run.exitCode ?? "señal"}); sin API key no hay diagnóstico.`);
  if (passed) return 0;
  return inputs.failOnTestFailure ? 1 : 0;
}

/** La salida de los tests en el log del job, plegada en un grupo para no taparlo todo. */
function logTestOutput(output: string, log: (line: string) => void): void {
  const trimmed = output.trimEnd();
  if (!trimmed) return;
  log("::group::Salida de los tests");
  log(trimmed);
  log("::endgroup::");
}
