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
import { investigationFeedback } from "./investigation.js";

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
  | { status: "passed"; exitCode: 0; durationMs: number; testOutput: string }
  | {
      status: "diagnosed" | "no_report";
      exitCode: number | null;
      testOutput: string;
      /** Respuesta completa del agente (razonamiento + informe). */
      report: string;
      diagnosis: ParsedDiagnosis;
      /** Pasos y tokens de toda la investigación (incluida la revisión, si la hubo). */
      turn: TurnResult;
      /** Indicación que el harness le devolvió al agente porque su investigación no respaldaba el informe. */
      review: string | null;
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
  const testOutput = [run.stdout, run.stderr].filter(Boolean).join("\n");
  if (run.exitCode === 0) return { status: "passed", exitCode: 0, durationMs: run.durationMs, testOutput };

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
  let report = lastAssistantText(agent.messages);
  let diagnosis = parseDiagnosis(report);

  // Control del harness: ¿leyó lo necesario para concluir lo que concluye?
  // Una sola revisión: si tampoco la hace bien, nos quedamos con su mejor informe.
  const review = turn.outcome === "completed" ? investigationFeedback(agent.messages, diagnosis) : null;
  if (review) {
    options.transcript?.record({ type: "diagnose_review", feedback: review });
    const second = await agent.send(review, options.signal);
    turn.steps += second.steps;
    turn.usage.inputTokens += second.usage.inputTokens;
    turn.usage.outputTokens += second.usage.outputTokens;
    turn.usage.cacheReadTokens += second.usage.cacheReadTokens;
    turn.usage.cacheWriteTokens += second.usage.cacheWriteTokens;
    turn.outcome = second.outcome;
    const revised = lastAssistantText(agent.messages);
    const revisedDiagnosis = parseDiagnosis(revised);
    if (revisedDiagnosis.kind) {
      report = revised;
      diagnosis = revisedDiagnosis;
    }
  }

  return {
    status: diagnosis.kind ? "diagnosed" : "no_report",
    exitCode: run.exitCode,
    testOutput,
    report,
    diagnosis,
    turn,
    review,
  };
}
