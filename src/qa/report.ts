/**
 * El informe de diagnóstico: qué le pedimos al modelo y cómo lo leemos.
 *
 * El informe tiene un formato fijo (campos en negrita) para que lo entienda
 * una persona y, a la vez, un programa: la GitHub Action y las evals leen
 * de ahí el tipo de fallo y la confianza.
 */
import { truncateMiddle } from "../tools/truncate.js";

export const FAILURE_KINDS = ["bug en el código", "test incorrecto", "flaky", "entorno"] as const;
export type FailureKind = (typeof FAILURE_KINDS)[number];
export const CONFIDENCE_LEVELS = ["alta", "media", "baja"] as const;
export type Confidence = (typeof CONFIDENCE_LEVELS)[number];

/** Tope de salida de tests que se le pasa al modelo (los logs de CI pueden ser enormes). */
const MAX_OUTPUT_CHARS = 20_000;
/** Con reporte JUnit, la salida de consola pasa a ser secundaria: se recorta más. */
const MAX_OUTPUT_CHARS_WITH_JUNIT = 6_000;

/**
 * @param junitSummary Resumen de los reportes JUnit XML generados por esta
 *   ejecución (Maven, Gradle...), si los hay. Es la fuente más fiable.
 */
export function buildDiagnosePrompt(
  testCommand: string,
  exitCode: number | null,
  output: string,
  junitSummary?: string | null,
): string {
  const junit = junitSummary
    ? `<junit_report>
${junitSummary}
</junit_report>

`
    : "";
  const outputLimit = junitSummary ? MAX_OUTPUT_CHARS_WITH_JUNIT : MAX_OUTPUT_CHARS;
  return `Los tests de este proyecto fallan. Tu trabajo es diagnosticar por qué, SIN modificar ningún archivo.

Comando: \`${testCommand}\` (código de salida: ${exitCode ?? "terminado por señal"})

${junit}<test_output>
${truncateMiddle(output, outputLimit)}
</test_output>

Cómo trabajar:
1. Identifica qué tests fallan y con qué error.${junitSummary ? " Usa <junit_report> como fuente principal: dice qué test falló, el mensaje y en qué línea." : ""}
2. Lee el test que falla Y el código que prueba (con read_file). No adivines el contenido de un archivo: léelo.
   Concluir solo con la salida de los tests no vale: esa salida dice DÓNDE se ve el fallo, no DÓNDE está.
3. Decide el tipo de fallo:
   - "bug en el código": el código hace algo mal y el test lo detecta bien.
   - "test incorrecto": el test espera algo equivocado o desactualizado.
   - "flaky": falla a veces sin cambios (tiempos, orden, aleatoriedad, red). Puedes volver a ejecutar exactamente \`${testCommand}\` para comprobarlo.
   - "entorno": falta una dependencia, una variable, un servicio, etc.
4. No puedes escribir archivos ni ejecutar otros comandos: si lo intentas, se rechazará.

Termina tu respuesta con este informe, exactamente con estos campos y nada después:

## Diagnóstico
**Tests que fallan:** nombres de los tests
**Tipo:** uno de: ${FAILURE_KINDS.join(" | ")}
**Causa:** una o dos frases
**Evidencia:** archivo:línea DONDE ESTÁ el problema y qué muestra (si es "bug en el código", una línea del código que leíste, no del test)
**Arreglo propuesto:** el cambio concreto (un diff corto si es posible)
**Confianza:** alta | media | baja, y por qué ("alta" solo si leíste el código implicado)`;
}

export interface ParsedDiagnosis {
  kind: FailureKind | null;
  confidence: Confidence | null;
  /** Solo la sección "## Diagnóstico" (sin el razonamiento previo). */
  section: string;
}

/**
 * Valor de un campo "**Nombre:** valor". Se busca línea a línea con
 * startsWith en vez de con una regex: más simple y sin riesgo de
 * backtracking con textos largos que vienen del modelo.
 */
function field(report: string, name: string): string | null {
  const prefix = `**${name.toLowerCase()}:**`;
  for (const line of report.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.toLowerCase().startsWith(prefix)) return trimmed.slice(prefix.length).trim();
  }
  return null;
}

/** Lee el informe del modelo. Tolerante: los modelos no siempre siguen el formato al pie de la letra. */
export function parseDiagnosis(report: string): ParsedDiagnosis {
  const start = report.search(/^##\s*Diagn[oó]stico/im);
  const section = (start >= 0 ? report.slice(start) : report).trim();
  const kindText = field(section, "Tipo")?.toLowerCase() ?? "";
  const confidenceText = field(section, "Confianza")?.toLowerCase() ?? "";
  return {
    kind: FAILURE_KINDS.find((k) => kindText.includes(k)) ?? null,
    confidence: CONFIDENCE_LEVELS.find((c) => confidenceText.startsWith(c)) ?? null,
    section,
  };
}
