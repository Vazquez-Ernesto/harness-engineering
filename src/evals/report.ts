/**
 * Informe de resultados de las evals, en Markdown (para leer y compartir) y
 * JSON (para comparar modelos o versiones del prompt).
 */
import type { EvalSummary, RunRecord } from "./runner.js";

const pct = (n: number) => `${Math.round(n * 100)} %`;

/** Nombre de archivo seguro: el nombre del modelo viene de fuera (p. ej. "gpt-oss:120b"). */
export function resultsBaseName(summary: EvalSummary): string {
  const safe = (s: string) =>
    s
      .toLowerCase()
      .split("")
      .map((ch) => (/[a-z0-9.]/.test(ch) ? ch : "-"))
      .join("");
  return `${summary.startedAt.slice(0, 10)}_${safe(summary.provider)}_${safe(summary.model)}`;
}

function statusLabel(r: RunRecord): string {
  if (r.status === "passed") return "no reprodujo el fallo";
  if (r.status === "error") return `error: ${r.error ?? "?"}`;
  if (r.status === "no_report") return "sin informe";
  return r.kind ?? "?";
}

export function renderMarkdown(summary: EvalSummary): string {
  const byCase = new Map<string, RunRecord[]>();
  for (const r of summary.runs) byCase.set(r.caseId, [...(byCase.get(r.caseId) ?? []), r]);

  const rows = [...byCase.entries()].map(([id, runs]) => {
    const ok = runs.filter((r) => r.score.passed).length;
    const got = runs.map(statusLabel).join(", ");
    const evidence = runs.filter((r) => r.score.evidenceOk).length;
    return `| ${id} | ${runs[0]!.expectedKind} | ${got} | ${evidence}/${runs.length} | **${ok}/${runs.length}** |`;
  });

  const failures = summary.runs
    .filter((r) => !r.score.passed)
    .map((r) => {
      const note = r.score.kindOk && !r.score.evidenceOk ? " (tipo bien, evidencia sin el archivo esperado)" : "";
      const line = `- \`${r.caseId}\` #${r.attempt}: ${statusLabel(r)}${note}. Transcript en \`${r.workspace}/.harness/\``;
      // El informe del agente, citado: así se ve qué concluyó sin abrir el transcript.
      const quoted = r.report ? "\n" + r.report.split("\n").map((l) => `  > ${l}`).join("\n") : "";
      return line + quoted;
    });

  const tokens = summary.totalUsage;
  const cost = summary.costUsd === null ? "sin precio conocido para este modelo" : `~$${summary.costUsd.toFixed(4)}`;
  const kindRate = summary.total ? summary.kindCorrect / summary.total : 0;
  return [
    `# Evals · ${summary.provider} · ${summary.model}`,
    "",
    `Fecha: ${summary.startedAt.replace("T", " ").slice(0, 16)} UTC`,
    "",
    `**Acierto: ${pct(summary.accuracy)}** (${summary.passed}/${summary.total}) · tipo correcto: ${pct(kindRate)} · tokens: ${tokens.inputTokens} in / ${tokens.outputTokens} out · coste: ${cost}`,
    "",
    "| Caso | Esperado | Obtenido | Evidencia | Acierto |",
    "|---|---|---|---|---|",
    ...rows,
    "",
    failures.length > 0 ? `## Fallos para investigar\n\n${failures.join("\n")}` : "Sin fallos.",
    "",
  ].join("\n");
}
