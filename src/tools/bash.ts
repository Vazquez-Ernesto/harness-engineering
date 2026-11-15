import { z } from "zod";
import { defineTool } from "./types.js";
import { truncateMiddle } from "./truncate.js";
import { runShell } from "./shell.js";

const DEFAULT_TIMEOUT_MS = 120_000;
const MAX_TIMEOUT_MS = 600_000;

/**
 * Ejecuta un comando de shell en el workspace.
 *
 * OJO: esto NO es un sandbox. El comando corre con tus permisos de usuario y
 * puede tocar cualquier cosa de tu máquina. La única barrera es que el
 * sistema de permisos te pregunta antes de cada ejecución. Aislar esto
 * (contenedor, usuario sin privilegios) es uno de los siguientes pasos del roadmap.
 */
export const bashTool = defineTool({
  name: "bash",
  description:
    "Ejecuta un comando de bash en la carpeta del workspace y devuelve stdout, stderr y el código de salida. " +
    "Úsalo para correr tests, linters, builds, git, etc. Cada llamada es un proceso nuevo: " +
    "los cd y variables no persisten entre llamadas. No lances procesos interactivos ni servidores que no terminan.",
  risk: "execute",
  schema: z.object({
    command: z.string().min(1).describe("Comando a ejecutar"),
    timeout_ms: z.number().int().min(1000).max(MAX_TIMEOUT_MS).optional().describe("Tiempo máximo en ms"),
  }),
  summarize: (input) => input.command,
  async run(input, ctx) {
    const { stdout, stderr, exitCode, signal } = await runShell(input.command, {
      cwd: ctx.workspaceRoot,
      timeoutMs: input.timeout_ms ?? DEFAULT_TIMEOUT_MS,
      signal: ctx.signal,
    });
    const parts = [];
    if (stdout) parts.push(`<stdout>\n${truncateMiddle(stdout)}\n</stdout>`);
    if (stderr) parts.push(`<stderr>\n${truncateMiddle(stderr)}\n</stderr>`);
    parts.push(signal ? `Proceso terminado por señal ${signal} (¿timeout?)` : `Código de salida: ${exitCode}`);
    // Un exit code != 0 NO es un error del harness: es información útil
    // para el modelo (p. ej. un test que falla). Se devuelve como resultado normal.
    return parts.join("\n");
  },
});
