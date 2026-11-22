/**
 * Casos de evaluación: proyectos pequeños con un fallo sembrado.
 *
 * Cada caso vive en evals/cases/<id>/ con su código, sus tests y un
 * case.json con la RESPUESTA CORRECTA. El agente nunca ve case.json (se
 * borra de la copia antes de diagnosticar), igual que un alumno no ve las
 * soluciones del examen.
 */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { FAILURE_KINDS } from "../qa/report.js";

export const CaseSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/, "id en minúsculas, números y guiones"),
  description: z.string().min(1),
  testCommand: z.string().min(1),
  /** Texto que debe aparecer en la salida de los tests: prueba que fallan por el motivo sembrado. */
  expectedOutput: z.string().min(1),
  expected: z.object({
    kind: z.enum(FAILURE_KINDS),
    /** Archivos que una buena evidencia debería citar (basta con uno). */
    files: z.array(z.string().min(1)).min(1),
  }),
});

export type EvalCase = z.infer<typeof CaseSchema> & { dir: string };

export const CASE_FILE = "case.json";

export function loadCases(casesDir: string): EvalCase[] {
  const cases: EvalCase[] = [];
  for (const name of fs.readdirSync(casesDir).sort()) {
    const dir = path.join(casesDir, name);
    const file = path.join(dir, CASE_FILE);
    if (!fs.statSync(dir).isDirectory() || !fs.existsSync(file)) continue;
    const parsed = CaseSchema.safeParse(JSON.parse(fs.readFileSync(file, "utf8")));
    if (!parsed.success) throw new Error(`Caso inválido en ${file}: ${parsed.error.message}`);
    if (parsed.data.id !== name) throw new Error(`El id de ${file} ("${parsed.data.id}") no coincide con la carpeta "${name}"`);
    cases.push({ ...parsed.data, dir });
  }
  return cases;
}

/**
 * Copia limpia del caso para una ejecución: sin case.json (la respuesta) y
 * sin estado que haya quedado de una ejecución anterior.
 */
export function prepareWorkspace(evalCase: EvalCase, targetDir: string): string {
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(targetDir), { recursive: true });
  fs.cpSync(evalCase.dir, targetDir, { recursive: true });
  fs.rmSync(path.join(targetDir, CASE_FILE), { force: true });
  return targetDir;
}
