/**
 * Subcomando de la CLI:
 *
 *   harness evals [--case id[,id]] [--repeat N] [--min-score 0.8]
 *                 [--provider p] [--model m] [--cases-dir dir] [--out-dir dir]
 *
 * Ejecuta los casos de evals/cases, imprime cada resultado y guarda el
 * informe en evals/results/ (Markdown + JSON). Sale con 1 si el acierto
 * queda por debajo de --min-score (útil en CI para no empeorar el agente).
 */
import fs from "node:fs";
import path from "node:path";
import { loadConfig, loadDotEnv } from "../config.js";
import { autoProviderNotice } from "../model/providers.js";
import { bold, dim, green, red, yellow } from "../ui/terminal.js";
import { loadCases } from "./cases.js";
import { renderMarkdown, resultsBaseName } from "./report.js";
import { runEvals, type RunRecord } from "./runner.js";

export interface EvalsArgs {
  cases: string[];
  repeat: number;
  minScore: number;
  provider: string | null;
  model: string | null;
  casesDir: string;
  outDir: string;
}

const USAGE =
  "Uso: harness evals [--case id[,id]] [--repeat N] [--min-score 0..1] [--provider p] [--model m] [--cases-dir dir] [--out-dir dir]";

export function parseEvalsArgs(argv: string[]): EvalsArgs {
  const args: EvalsArgs = {
    cases: [],
    repeat: 1,
    minScore: 0,
    provider: null,
    model: null,
    casesDir: "evals/cases",
    outDir: "evals/results",
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = argv[i + 1];
    const known = ["--case", "--repeat", "--min-score", "--provider", "--model", "--cases-dir", "--out-dir"];
    if (!arg || !known.includes(arg)) throw new Error(`Argumento desconocido: ${arg}\n${USAGE}`);
    if (value === undefined) throw new Error(`Falta el valor de ${arg}\n${USAGE}`);
    i++;
    if (arg === "--case") args.cases.push(...value.split(",").map((s) => s.trim()).filter(Boolean));
    else if (arg === "--repeat") args.repeat = Number(value);
    else if (arg === "--min-score") args.minScore = Number(value);
    else if (arg === "--provider") args.provider = value;
    else if (arg === "--model") args.model = value;
    else if (arg === "--cases-dir") args.casesDir = value;
    else args.outDir = value;
  }
  if (!Number.isInteger(args.repeat) || args.repeat < 1) throw new Error("--repeat debe ser un entero mayor que 0");
  if (!(args.minScore >= 0 && args.minScore <= 1)) throw new Error("--min-score debe estar entre 0 y 1 (p. ej. 0.8)");
  return args;
}

function describe(r: RunRecord): string {
  if (r.status === "diagnosed") {
    const evidenceNote = r.score.kindOk && !r.score.evidenceOk ? yellow(" (evidencia sin el archivo esperado)") : "";
    return `${r.kind}${evidenceNote}`;
  }
  if (r.status === "passed") return yellow("no reprodujo el fallo");
  if (r.status === "error") return yellow(`error: ${r.error}`);
  return yellow("sin informe");
}

function line(r: RunRecord): string {
  const mark = r.score.passed ? green("✓") : red("✗");
  const reviewed = r.reviewed ? " · revisado por el harness" : "";
  const meta = dim(`· ${r.steps} pasos · ${(r.durationMs / 1000).toFixed(1)} s${reviewed}`);
  return `${mark} ${r.caseId} #${r.attempt}  ${dim(`esperado: ${r.expectedKind} ·`)} ${describe(r)} ${meta}`;
}

export async function runEvalsCli(argv: string[]): Promise<number> {
  const args = parseEvalsArgs(argv);
  loadDotEnv();
  // --provider / --model sobrescriben el .env solo para esta ejecución.
  if (args.provider) process.env.HARNESS_PROVIDER = args.provider;
  if (args.model) process.env.HARNESS_MODEL = args.model;
  const config = loadConfig();

  let cases = loadCases(path.resolve(args.casesDir));
  if (args.cases.length > 0) {
    const unknown = args.cases.filter((id) => !cases.some((c) => c.id === id));
    if (unknown.length > 0) throw new Error(`Casos desconocidos: ${unknown.join(", ")}`);
    cases = cases.filter((c) => args.cases.includes(c.id));
  }

  console.log(`${bold("harness evals")} ${dim(`· ${config.provider} · ${config.model} · ${cases.length} casos × ${args.repeat}`)}`);
  const notice = autoProviderNotice(process.env);
  if (notice) console.log(yellow(`⚠ ${notice}`));
  const stamp = new Date().toISOString().split(":").join("-").split(".").join("-");
  const summary = await runEvals({
    config,
    cases,
    repeat: args.repeat,
    runsDir: path.resolve("evals", ".runs", stamp),
    onRun: (r) => console.log(line(r)),
  });

  if (summary.aborted) {
    // No se guarda informe: un 0 % por falta de créditos no dice nada del agente
    // y ensuciaría el historial de resultados.
    console.log(`\n${red(bold("Evals cortadas: el proveedor rechazó la petición y los demás casos fallarían igual."))}`);
    console.log(summary.aborted);
    console.log(dim("No se guardó ningún informe. Corrige la configuración y vuelve a lanzarlas."));
    return 2;
  }

  fs.mkdirSync(args.outDir, { recursive: true });
  const base = path.join(args.outDir, resultsBaseName(summary));
  fs.writeFileSync(`${base}.json`, JSON.stringify(summary, null, 2) + "\n", "utf8");
  fs.writeFileSync(`${base}.md`, renderMarkdown(summary), "utf8");

  const ok = summary.accuracy >= args.minScore;
  const color = ok ? green : red;
  const minNote = args.minScore > 0 ? dim(` · mínimo exigido ${Math.round(args.minScore * 100)} %`) : "";
  console.log(`\n${color(bold(`Acierto: ${Math.round(summary.accuracy * 100)} % (${summary.passed}/${summary.total})`))}${minNote}`);
  console.log(dim(`Informe: ${base}.md`));
  return ok ? 0 : 1;
}
