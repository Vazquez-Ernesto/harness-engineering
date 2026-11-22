/**
 * `harness diagnose`: la función estrella del agente de QA.
 *
 *   1. Ejecuta el comando de tests (sin modelo: es determinista y gratis).
 *   2. Si pasan, termina. Si fallan, le da la salida al agente.
 *   3. El agente investiga con permisos de solo lectura y entrega un informe
 *      con causa, evidencia, tipo de fallo y arreglo propuesto.
 */
import { createAgent } from "../agent/create-agent.js";
import type { AgentEvents, TurnResult } from "../agent/agent.js";
import type { HarnessConfig } from "../config.js";
import type { ModelClient } from "../model/client.js";
import type { Transcript } from "../observability/transcript.js";
import { runShell } from "../tools/shell.js";
import { diagnosePolicy } from "./policy.js";
import { buildDiagnosePrompt, parseDiagnosis, type ParsedDiagnosis } from "./report.js";
import { findJUnitReports, formatJUnitSummary, readJUnitReports } from "./junit.js";

export interface DiagnoseOptions {
  config: HarnessConfig;
  workspaceRoot: string;
  testCommand: string;
  /** Tiempo máximo para la ejecución inicial de los tests. */
  testTimeoutMs?: number;
  events?: AgentEvents;
  transcript?: Transcript;
  signal?: AbortSignal;
  /** Para tests: sustituye al modelo real. */
  model?: ModelClient;
}

export type DiagnoseResult =
  | { status: "passed"; exitCode: 0; durationMs: number }
  | {
      status: "diagnosed" | "no_report";
      exitCode: number | null;
      testOutput: string;
      /** Respuesta completa del agente (razonamiento + informe). */
      report: string;
      diagnosis: ParsedDiagnosis;
      turn: TurnResult;
    };

/** El texto de la última respuesta del agente. */
function lastAssistantText(messages: { role: string; content: unknown }[]): string {
  const last = [...messages].reverse().find((m) => m.role === "assistant");
  if (!last) return "";
  if (typeof last.content === "string") return last.content;
  return (last.content as { type: string; text?: string }[])
    .filter((b) => b.type === "text")
    .map((b) => b.text ?? "")
    .join("");
}

export async function diagnose(options: DiagnoseOptions): Promise<DiagnoseResult> {
  const { config, workspaceRoot, testCommand } = options;

  const startedAt = Date.now();
  const run = await runShell(testCommand, {
    cwd: workspaceRoot,
    timeoutMs: options.testTimeoutMs ?? 10 * 60_000,
    signal: options.signal,
  });
  if (run.exitCode === 0) return { status: "passed", exitCode: 0, durationMs: run.durationMs };

  const testOutput = [run.stdout, run.stderr].filter(Boolean).join("\n");
  // Reportes JUnit XML de ESTA ejecución (Maven, Gradle, o Jest/pytest configurados para generarlos).
  const junit = readJUnitReports(findJUnitReports(workspaceRoot, startedAt));
  const junitSummary = junit.failed.length > 0 ? formatJUnitSummary(junit, workspaceRoot) : null;
  const agent = createAgent({
    config,
    workspaceRoot,
    model: options.model,
    events: options.events,
    transcript: options.transcript,
    policy: diagnosePolicy([testCommand]),
    // Nadie a quien preguntar: lo que la política no permite, se rechaza.
    approver: async () => "no",
  });

  const turn = await agent.send(buildDiagnosePrompt(testCommand, run.exitCode, testOutput, junitSummary), options.signal);
  const report = lastAssistantText(agent.messages);
  const diagnosis = parseDiagnosis(report);
  return {
    status: diagnosis.kind ? "diagnosed" : "no_report",
    exitCode: run.exitCode,
    testOutput,
    report,
    diagnosis,
    turn,
  };
}
