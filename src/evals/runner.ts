/**
 * Ejecuta las evals: cada caso, N veces, con el modelo configurado.
 *
 * Los modelos no son deterministas: el mismo caso puede salir bien y mal.
 * Por eso se puede repetir cada caso (--repeat) y se informa la tasa de
 * acierto, no un sí/no.
 */
import path from "node:path";
import type { HarnessConfig } from "../config.js";
import { isFatalModelError, type ModelClient } from "../model/client.js";
import { JsonlTranscript } from "../observability/transcript.js";
import { emptyUsage, estimateCostUsd, type UsageTotals } from "../observability/usage.js";
import { diagnose } from "../qa/diagnose.js";
import type { FailureKind } from "../qa/report.js";
import { prepareWorkspace, type EvalCase } from "./cases.js";
import { scoreDiagnosis, type CaseScore } from "./score.js";

export interface RunRecord {
  caseId: string;
  attempt: number;
  /** passed = los tests pasaron (el caso no reprodujo el fallo); error = el harness falló. */
  status: "diagnosed" | "no_report" | "passed" | "error";
  expectedKind: FailureKind;
  kind: FailureKind | null;
  score: CaseScore;
  steps: number;
  usage: UsageTotals;
  durationMs: number;
  /** Carpeta de la ejecución: ahí queda el transcript para investigar fallos. */
  workspace: string;
  error?: string;
  /** La sección "## Diagnóstico" que entregó el agente: para ver POR QUÉ acertó o falló sin abrir el transcript. */
  report?: string;
  /** Si el harness tuvo que devolverle el trabajo al agente (ver qa/investigation.ts). */
  reviewed?: boolean;
}

export interface EvalSummary {
  provider: string;
  model: string;
  startedAt: string;
  runs: RunRecord[];
  total: number;
  passed: number;
  kindCorrect: number;
  accuracy: number;
  costUsd: number | null;
  totalUsage: UsageTotals;
  /**
   * Si las evals se cortaron por un error que no se arregla reintentando
   * (clave inválida, sin créditos, modelo inexistente), el motivo. Esos
   * resultados no miden al agente: no deben guardarse como si lo hicieran.
   */
  aborted: string | null;
}

export interface RunEvalsOptions {
  config: HarnessConfig;
  cases: EvalCase[];
  repeat: number;
  /** Carpeta donde se crean las copias de trabajo de cada ejecución. */
  runsDir: string;
  /** Para tests: un modelo nuevo por ejecución. */
  modelFactory?: () => ModelClient;
  onRun?: (record: RunRecord) => void;
  now?: () => Date;
}

function addTotals(total: UsageTotals, add: UsageTotals): void {
  total.inputTokens += add.inputTokens;
  total.outputTokens += add.outputTokens;
  total.cacheReadTokens += add.cacheReadTokens;
  total.cacheWriteTokens += add.cacheWriteTokens;
}

export async function runEvals(options: RunEvalsOptions): Promise<EvalSummary> {
  const { config, cases, repeat, runsDir } = options;
  const startedAt = (options.now ?? (() => new Date()))().toISOString();
  const runs: RunRecord[] = [];
  let aborted: string | null = null;

  for (const evalCase of cases) {
    if (aborted) break;
    for (let attempt = 1; attempt <= repeat && !aborted; attempt++) {
      const workspace = prepareWorkspace(evalCase, path.join(runsDir, `${evalCase.id}-${attempt}`));
      const started = Date.now();
      const base = {
        caseId: evalCase.id,
        attempt,
        expectedKind: evalCase.expected.kind,
        workspace,
      };
      let record: RunRecord;
      try {
        const result = await diagnose({
          config,
          workspaceRoot: workspace,
          testCommand: evalCase.testCommand,
          model: options.modelFactory?.(),
          transcript: new JsonlTranscript(workspace),
        });
        if (result.status === "passed") {
          record = {
            ...base,
            status: "passed",
            kind: null,
            score: { kindOk: false, evidenceOk: false, passed: false },
            steps: 0,
            usage: emptyUsage(),
            durationMs: Date.now() - started,
          };
        } else {
          record = {
            ...base,
            status: result.status,
            kind: result.diagnosis.kind,
            score: scoreDiagnosis(result.diagnosis, evalCase.expected),
            steps: result.turn.steps,
            usage: result.turn.usage,
            durationMs: Date.now() - started,
            report: result.diagnosis.section,
            reviewed: result.review !== null,
          };
        }
      } catch (err) {
        record = {
          ...base,
          status: "error",
          kind: null,
          score: { kindOk: false, evidenceOk: false, passed: false },
          steps: 0,
          usage: emptyUsage(),
          durationMs: Date.now() - started,
          error: (err as Error).message,
        };
        // Sin clave, sin créditos o sin modelo, los demás casos fallarían igual: se corta aquí.
        if (isFatalModelError(err)) aborted = (err as Error).message;
      }
      runs.push(record);
      options.onRun?.(record);
    }
  }

  const totalUsage = emptyUsage();
  for (const r of runs) addTotals(totalUsage, r.usage);
  const passed = runs.filter((r) => r.score.passed).length;
  return {
    provider: config.provider,
    model: config.model,
    startedAt,
    runs,
    total: runs.length,
    passed,
    kindCorrect: runs.filter((r) => r.score.kindOk).length,
    accuracy: runs.length === 0 ? 0 : passed / runs.length,
    costUsd: estimateCostUsd(config.model, totalUsage),
    totalUsage,
    aborted,
  };
}
