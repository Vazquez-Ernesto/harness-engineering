/**
 * Modelo de IA FALSO para los tests E2E.
 *
 * Imita una API compatible con OpenAI (como Ollama) pero responde con un
 * guion fijo. Así los tests son deterministas, rápidos, gratis y no
 * necesitan internet ni API keys.
 *
 * No guarda estado: decide qué responder mirando la conversación que recibe
 * (el último mensaje del usuario y los resultados de herramientas que ya
 * hay). El mensaje del usuario lleva una etiqueta que elige el escenario:
 *
 *   [crear-aprobado] (y las demás claves de FILES) -> lista archivos y pide crear ese archivo
 *   [error]          -> responde HTTP 400 (error del proveedor)
 *   [contexto]       -> dice cuántos mensajes del usuario recibió (prueba que llega el historial)
 *   <test_output>    -> diagnóstico de `harness diagnose` sobre examples/tienda-demo
 *   cualquier otro   -> responde "Mensaje recibido."
 *
 * Importante: NUNCA devuelve texto que venga de la petición, solo textos
 * constantes de este archivo. Reflejar la entrada en la respuesta es el
 * patrón de una vulnerabilidad XSS reflejada, y SonarCloud lo marca aunque
 * sea código de test.
 *
 * Uso: node --import tsx e2e/mock-llm.ts   (puerto con MOCK_LLM_PORT)
 */
import http from "node:http";

interface ChatMessage {
  role: string;
  content?: string | null;
}

type Chunk = Record<string, unknown>;

const PORT = Number(process.env.MOCK_LLM_PORT ?? 11998);

/** Informe fijo para el escenario de diagnóstico (examples/tienda-demo). */
const DIAGNOSIS_REPORT = `## Diagnóstico
**Tests que fallan:** un 10 % de descuento sobre 100 deja 90
**Tipo:** bug en el código
**Causa:** precioConDescuento trata el porcentaje como fracción.
**Evidencia:** src/descuento.js:8 hace precio - precio * porcentaje
**Arreglo propuesto:** usar precio - precio * porcentaje / 100
**Confianza:** alta, el test y el código no dejan dudas`;

/** Escenarios de creación de archivos: etiqueta -> archivo que el "modelo" crea. */
const FILES: Record<string, string> = {
  "crear-aprobado": "aprobado.md",
  "crear-rechazado": "rechazado.md",
  "crear-cancelado": "cancelado.md",
};

const text = (content: string): Chunk => ({ choices: [{ delta: { content } }] });
const reasoning = (content: string): Chunk => ({ choices: [{ delta: { reasoning: content } }] });
const toolCall = (id: string, name: string, args: unknown): Chunk => ({
  choices: [{ delta: { tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: "tool_calls" }],
});
const stop = (): Chunk => ({ choices: [{ delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 500, completion_tokens: 40 } });

/** Decide la respuesta a partir de la conversación. */
function script(messages: ChatMessage[]): Chunk[] | { status: number; body: string } {
  const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
  // Solo cuentan los resultados de herramientas DESPUÉS del último mensaje del usuario.
  const lastUserIndex = messages.map((m) => m.role).lastIndexOf("user");
  const toolResults = messages.slice(lastUserIndex + 1).filter((m) => m.role === "tool");
  const lastResult = toolResults.at(-1)?.content ?? "";

  if (lastUser.includes("[error]")) {
    return { status: 400, body: JSON.stringify({ error: { message: "modelo simulado: petición inválida" } }) };
  }

  if (lastUser.includes("<test_output>")) {
    if (toolResults.length === 0) {
      return [text("Miro el código del descuento."), toolCall("call_diag_read", "read_file", { path: "src/descuento.js" })];
    }
    return [text(DIAGNOSIS_REPORT), stop()];
  }

  if (lastUser.includes("[contexto]")) {
    // Solo un número calculado, nunca texto de la petición.
    const userMessages = messages.filter((m) => m.role === "user").length;
    return [text(`Veo ${userMessages} mensajes tuyos en esta conversación.`), stop()];
  }

  const tag = Object.keys(FILES).find((key) => lastUser.includes(`[${key}]`));
  if (tag) {
    const file = FILES[tag]!;
    if (toolResults.length === 0) {
      return [text("Voy a mirar qué hay en el proyecto."), toolCall(`call_list_${file}`, "list_files", {})];
    }
    if (toolResults.length === 1) {
      return [reasoning(`No existe ${file}; lo creo.`), toolCall(`call_write_${file}`, "write_file", { path: file, content: `# ${file}\n` })];
    }
    if (lastResult.startsWith("ERROR")) {
      return [text(`Entendido, no creo ${file}.`), stop()];
    }
    return [text(`Listo: creé **${file}**.`), stop()];
  }

  return [text("Mensaje recibido."), stop()];
}

function start(): void {
  http
    .createServer((req, res) => {
      if (req.method === "GET") {
        res.writeHead(200).end("mock-llm ok");
        return;
      }
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      req.on("end", () => {
        const body = JSON.parse(raw || "{}") as { messages?: ChatMessage[] };
        const result = script(body.messages ?? []);
        if (!Array.isArray(result)) {
          res.writeHead(result.status, { "content-type": "application/json" }).end(result.body);
          return;
        }
        // Streaming SSE con una pequeña pausa entre eventos, como un modelo real.
        res.writeHead(200, { "content-type": "text/event-stream" });
        let i = 0;
        const next = () => {
          if (i < result.length) {
            res.write(`data: ${JSON.stringify(result[i++])}\n\n`);
            setTimeout(next, 30);
          } else {
            res.end("data: [DONE]\n\n");
          }
        };
        next();
      });
    })
    .listen(PORT, "127.0.0.1", () => console.log(`mock-llm escuchando en http://127.0.0.1:${PORT}`));
}

start();
