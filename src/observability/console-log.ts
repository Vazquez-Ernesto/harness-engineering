/**
 * Log legible en la consola del servidor (la que ves en IntelliJ o en la
 * terminal donde lanzas `npm run ui`).
 *
 * Reutiliza los mismos eventos que el transcript JSONL: el agente registra
 * cada paso una sola vez y aquí decidimos cómo mostrarlo. Niveles con
 * HARNESS_LOG:
 *   - off   -> nada
 *   - info  -> una línea por evento (por defecto)
 *   - debug -> además, el texto completo del modelo y de los resultados
 */
import type { Transcript, TranscriptEvent } from "./transcript.js";

export type LogLevel = "off" | "info" | "debug";

export function parseLogLevel(value: string | undefined): LogLevel {
  if (value === "off" || value === "debug") return value;
  return "info";
}

/** Una línea, recortada: para que la consola se pueda leer de un vistazo. */
function short(text: unknown, max = 120): string {
  const flat = String(text ?? "").replace(/\s+/g, " ").trim();
  return flat.length > max ? flat.slice(0, max) + "…" : flat;
}

function indent(text: string): string {
  return text
    .split("\n")
    .map((line) => `      │ ${line}`)
    .join("\n");
}

interface ContentBlockLike {
  type: string;
  text?: string;
  name?: string;
  input?: unknown;
}

interface UsageLike {
  input_tokens?: number;
  output_tokens?: number;
}

export class ConsoleLog implements Transcript {
  constructor(
    /** Identifica la sesión (pestaña) cuando hay varias abiertas. */
    private readonly sessionId: string,
    private readonly level: LogLevel,
    private readonly write: (line: string) => void = (line) => console.log(line),
  ) {}

  /** Línea libre del propio servidor o del adaptador del modelo. */
  info(message: string): void {
    if (this.level !== "off") this.print("·", message);
  }

  debug(message: string): void {
    if (this.level === "debug") this.print("·", message);
  }

  record(event: TranscriptEvent): void {
    if (this.level === "off") return;
    const line = this.format(event);
    if (line) this.print(line.icon, line.text, line.detail);
  }

  private print(icon: string, text: string, detail?: string): void {
    const time = new Date().toTimeString().slice(0, 8);
    this.write(`${time} [${this.sessionId}] ${icon} ${text}`);
    if (detail && this.level === "debug") this.write(indent(detail));
  }

  private format(e: TranscriptEvent): { icon: string; text: string; detail?: string } | null {
    switch (e.type) {
      case "session_start":
        return { icon: "●", text: `sesión iniciada · ${e.provider} · ${e.model}` };
      case "user_message":
        return { icon: "›", text: `usuario: ${short(e.text)}`, detail: String(e.text) };
      case "assistant_message": {
        const content = (e.content as ContentBlockLike[]) ?? [];
        const usage = (e.usage as UsageLike) ?? {};
        const text = content.filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
        const tools = content.filter((b) => b.type === "tool_use").map((b) => b.name);
        const parts = [`paso ${e.step}`, `stop=${e.stop_reason}`, `${usage.input_tokens ?? 0} in / ${usage.output_tokens ?? 0} out`];
        if (tools.length > 0) parts.push(`pide: ${tools.join(", ")}`);
        return { icon: "◆", text: `modelo: ${parts.join(" · ")}`, detail: text || undefined };
      }
      case "tool_call":
        return { icon: "⏺", text: `${e.tool} ${short(JSON.stringify(e.input))}`, detail: JSON.stringify(e.input, null, 2) };
      case "permission":
        return { icon: e.allowed ? "✓" : "✗", text: `permiso ${e.tool}: ${e.reason}` };
      case "tool_result":
        return {
          icon: e.is_error ? "✗" : "↳",
          text: `${e.tool}${e.is_error ? " ERROR" : ""}: ${short(e.content)}`,
          detail: String(e.content),
        };
      case "retry":
        return { icon: "↻", text: `reintento (${e.reason}): ${short(e.error)}` };
      case "turn_end": {
        const usage = (e.usage as { inputTokens?: number; outputTokens?: number }) ?? {};
        return { icon: "■", text: `fin del turno · ${e.outcome} · ${e.steps} pasos · ${usage.inputTokens ?? 0} in / ${usage.outputTokens ?? 0} out` };
      }
      case "error":
        return { icon: "✗", text: `ERROR: ${e.message}` };
      case "configure":
        return { icon: "●", text: `modelo cambiado · ${e.provider} · ${e.model}` };
      case "reset":
        return { icon: "●", text: "conversación reiniciada" };
      default:
        return { icon: "·", text: e.type };
    }
  }
}

/** Envía cada evento a varios destinos (p. ej. archivo JSONL + consola). */
export function teeTranscript(...targets: Transcript[]): Transcript {
  return { record: (event) => targets.forEach((t) => t.record(event)) };
}
