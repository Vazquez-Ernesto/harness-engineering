/**
 * Subcomando de la CLI:
 *
 *   harness diagnose --test "npm test" [--cwd ../proyecto] [--out informe.md]
 *
 * Pensado también para CI: no pregunta nada (política de solo lectura) y
 * devuelve un código de salida útil:
 *   0 = los tests pasan
 *   1 = los tests fallan y hay diagnóstico
 *   2 = no se pudo diagnosticar (error del harness o el modelo no dio informe)
 */
import fs from "node:fs";
import path from "node:path";
import { loadConfig, loadDotEnv } from "../config.js";
import { autoProviderNotice } from "../model/providers.js";
import { JsonlTranscript } from "../observability/transcript.js";
import { formatUsage } from "../observability/usage.js";
import { createTerminalEvents, bold, dim, green, red, yellow } from "../ui/terminal.js";
import { diagnose } from "./diagnose.js";

interface DiagnoseArgs {
  cwd: string;
  test: string | null;
  out: string | null;
}

const USAGE = `Uso: harness diagnose --test "<comando de tests>" [--cwd <carpeta>] [--out <archivo.md>]`;

export function parseDiagnoseArgs(argv: string[]): DiagnoseArgs {
  const args: DiagnoseArgs = { cwd: process.cwd(), test: null, out: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--cwd") args.cwd = path.resolve(argv[++i] ?? ".");
    else if (arg === "--test") args.test = argv[++i] ?? null;
    else if (arg === "--out") args.out = argv[++i] ?? null;
    else throw new Error(`Argumento desconocido: ${arg}\n${USAGE}`);
  }
  return args;
}

export async function runDiagnoseCli(argv: string[]): Promise<number> {
  const args = parseDiagnoseArgs(argv);
  if (!args.test) {
    console.error(USAGE);
    return 2;
  }
  loadDotEnv();
  const config = loadConfig();
  const transcript = new JsonlTranscript(args.cwd);
  transcript.record({ type: "session_start", mode: "diagnose", provider: config.provider, model: config.model, test: args.test });

  console.log(`${bold("harness diagnose")} ${dim(`· ${config.provider} · ${config.model} · ${args.cwd}`)}`);
  const notice = autoProviderNotice(process.env);
  if (notice) console.log(yellow(`⚠ ${notice}`));
  console.log(dim(`Ejecutando: ${args.test}`));

  const result = await diagnose({
    config,
    workspaceRoot: args.cwd,
    testCommand: args.test,
    events: createTerminalEvents(),
    transcript,
  });

  if (result.status === "passed") {
    console.log(green(`✓ Los tests pasan (${(result.durationMs / 1000).toFixed(1)} s). Nada que diagnosticar.`));
    return 0;
  }

  // El informe ya se vio en pantalla mientras llegaba (streaming): no se repite.
  const report = result.diagnosis.section || result.report;
  if (result.review) console.log(dim("\n[El harness le pidió al agente que verificara su hipótesis leyendo el código.]"));
  console.log(`\n${dim(`[${result.turn.steps} pasos · ${formatUsage(config.model, result.turn.usage)}]`)}`);
  if (args.out) {
    fs.writeFileSync(path.resolve(args.out), report + "\n", "utf8");
    console.log(dim(`Informe guardado en ${args.out}`));
  }

  if (result.status === "no_report") {
    console.log(yellow("⚠ El modelo no entregó un informe con el formato esperado."));
    return 2;
  }
  console.log(red(`✗ Tests en rojo · tipo: ${result.diagnosis.kind} · confianza: ${result.diagnosis.confidence ?? "?"}`));
  return 1;
}
