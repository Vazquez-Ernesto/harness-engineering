/**
 * Puntuación de un diagnóstico contra la respuesta correcta.
 *
 * Un caso cuenta como ACIERTO si:
 *   1. el tipo de fallo coincide, y
 *   2. la sección "Evidencia" cita alguno de los archivos esperados
 *      (por ruta o por nombre de archivo).
 * Acertar el tipo "por suerte" sin señalar dónde está el problema no basta.
 */
import path from "node:path";
import type { ParsedDiagnosis } from "../qa/report.js";
import type { EvalCase } from "./cases.js";

export interface CaseScore {
  kindOk: boolean;
  evidenceOk: boolean;
  passed: boolean;
}

function evidenceText(section: string): string {
  const line = section.split("\n").find((l) => l.trim().toLowerCase().startsWith("**evidencia:**"));
  // Si el modelo no usó el campo, buscamos en todo el informe (más permisivo, pero no regalamos el tipo).
  return (line ?? section).toLowerCase();
}

export function scoreDiagnosis(diagnosis: ParsedDiagnosis, expected: EvalCase["expected"]): CaseScore {
  const kindOk = diagnosis.kind === expected.kind;
  const evidence = evidenceText(diagnosis.section);
  const evidenceOk = expected.files.some((f) => evidence.includes(f.toLowerCase()) || evidence.includes(path.basename(f).toLowerCase()));
  return { kindOk, evidenceOk, passed: kindOk && evidenceOk };
}
