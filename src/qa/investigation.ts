/**
 * Control de calidad del diagnóstico, hecho por el HARNESS y no por el modelo.
 *
 * Los modelos (sobre todo los pequeños) a veces concluyen mirando solo la
 * salida de los tests: aciertan la zona, pero la causa es una suposición y la
 * evidencia señala el test en vez del código. Pedirlo en el prompt no basta,
 * porque el modelo puede saltarse la instrucción. Comprobarlo en código sí:
 * miramos qué archivos leyó de verdad y, si no cuadra con lo que concluye,
 * le devolvemos el trabajo una vez con una indicación concreta.
 */
import type { BetaMessageParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { ParsedDiagnosis } from "./report.js";

/** Carpetas que, por convención, contienen tests (Node, Java, Python, Go...). */
const TEST_DIRS = new Set(["test", "tests", "__tests__", "spec", "specs", "e2e"]);

/** ¿Es un archivo de tests? Por su carpeta o por su nombre. */
export function isTestPath(filePath: string): boolean {
  const parts = filePath.split(/[\\/]/).filter(Boolean);
  const name = parts.at(-1) ?? "";
  if (parts.slice(0, -1).some((dir) => TEST_DIRS.has(dir.toLowerCase()))) return true;
  return (
    /\.(test|spec)\.[a-z0-9]+$/i.test(name) || // descuento.test.js, app.spec.ts
    /(Test|Tests|IT)\.(java|kt)$/.test(name) || // CalculadoraTest.java
    /^test_.+\.py$/.test(name) ||
    /_test\.(go|py)$/.test(name)
  );
}

/**
 * Rutas de los archivos que el agente leyó con read_file en esta conversación.
 * Solo cuentan las lecturas que funcionaron: pedir un archivo que no existe no es haberlo leído.
 */
export function filesRead(messages: BetaMessageParam[]): string[] {
  const requested = new Map<string, string>(); // id de la llamada -> ruta
  const failed = new Set<string>();
  for (const message of messages) {
    if (typeof message.content === "string") continue;
    for (const block of message.content) {
      if (block.type === "tool_use" && block.name === "read_file") {
        const input = block.input as { path?: unknown } | null;
        if (typeof input?.path === "string") requested.set(block.id, input.path);
      } else if (block.type === "tool_result" && block.is_error) {
        failed.add(block.tool_use_id);
      }
    }
  }
  return [...requested].filter(([id]) => !failed.has(id)).map(([, filePath]) => filePath);
}

const REWRITE = "Después escribe de nuevo el informe completo, con el mismo formato.";

/**
 * Si la investigación no respalda el diagnóstico, devuelve la indicación que
 * hay que darle al agente; si está bien, null.
 */
export function investigationFeedback(messages: BetaMessageParam[], diagnosis: ParsedDiagnosis): string | null {
  if (!diagnosis.kind) return null;
  const read = filesRead(messages);
  if (read.length === 0) {
    return `Todavía no leíste ningún archivo: tu diagnóstico se basa solo en la salida de los tests. Lee con read_file el test que falla y el código que prueba, y comprueba tu hipótesis. ${REWRITE}`;
  }
  if (diagnosis.kind === "bug en el código" && read.every(isTestPath)) {
    return `Concluiste "bug en el código" sin leer el código: solo leíste tests (${read.join(", ")}). Lee con read_file el archivo de código que prueba el test y, en **Evidencia**, cita archivo:línea de ESE código. ${REWRITE}`;
  }
  return null;
}
