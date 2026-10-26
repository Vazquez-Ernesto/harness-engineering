/**
 * Persistencia de conversaciones: que no se pierdan al cerrar la pestaña o
 * reiniciar el servidor.
 *
 * Cada conversación es un archivo JSON en <workspace>/.harness/conversations/.
 * Guardamos el HISTORIAL DEL AGENTE (los mensajes que se envían al modelo), no
 * el estado de la UI: al reabrir una conversación, el agente recupera todo su
 * contexto y la UI se reconstruye a partir de esos mismos mensajes. Una sola
 * fuente de verdad.
 *
 * Diferencia con el transcript JSONL (observability/transcript.ts): el
 * transcript es un LOG de todo lo que pasó (para auditar); esto es el ESTADO
 * mínimo necesario para continuar una conversación.
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { BetaMessageParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";

export interface Conversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  provider: string;
  model: string;
  messages: BetaMessageParam[];
}

/** Lo que muestra la lista del historial (sin cargar todos los mensajes en la UI). */
export interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
  provider: string;
  model: string;
  messageCount: number;
}

const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TITLE_MAX = 60;

export function newConversationId(): string {
  return randomUUID();
}

/**
 * El id llega desde el navegador y se usa para formar una ruta de archivo:
 * es input no confiable. Solo aceptamos UUIDs; cualquier otra cosa
 * ("../../etc/passwd") se rechaza antes de tocar el disco.
 */
export function isValidConversationId(id: string): boolean {
  return ID_PATTERN.test(id);
}

/** Título = primer mensaje del usuario, en una línea y recortado. */
export function deriveTitle(messages: BetaMessageParam[]): string {
  const first = messages.find((m) => m.role === "user" && typeof m.content === "string");
  const text = typeof first?.content === "string" ? first.content.replace(/\s+/g, " ").trim() : "";
  if (!text) return "Conversación sin título";
  return text.length > TITLE_MAX ? text.slice(0, TITLE_MAX - 1) + "…" : text;
}

export class ConversationStore {
  readonly dir: string;

  constructor(workspaceRoot: string) {
    this.dir = path.join(workspaceRoot, ".harness", "conversations");
  }

  private fileFor(id: string): string {
    if (!isValidConversationId(id)) throw new Error(`Id de conversación inválido: ${JSON.stringify(id)}`);
    return path.join(this.dir, `${id}.json`);
  }

  /**
   * Guarda la conversación de forma atómica: escribe un archivo temporal y lo
   * renombra. Si el proceso muere a mitad de la escritura, el archivo bueno
   * anterior sigue intacto (nunca queda un JSON a medias).
   */
  save(conversation: Conversation): void {
    const file = this.fileFor(conversation.id);
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(conversation, null, 2), "utf8");
    fs.renameSync(tmp, file);
  }

  load(id: string): Conversation | null {
    const file = this.fileFor(id);
    try {
      return JSON.parse(fs.readFileSync(file, "utf8")) as Conversation;
    } catch {
      return null;
    }
  }

  delete(id: string): boolean {
    try {
      fs.unlinkSync(this.fileFor(id));
      return true;
    } catch {
      return false;
    }
  }

  /** Conversaciones guardadas, la más reciente primero. Ignora archivos corruptos. */
  list(): ConversationSummary[] {
    let names: string[];
    try {
      names = fs.readdirSync(this.dir);
    } catch {
      return [];
    }
    const summaries: ConversationSummary[] = [];
    for (const name of names) {
      const id = name.replace(/\.json$/, "");
      if (!name.endsWith(".json") || !isValidConversationId(id)) continue;
      const conversation = this.load(id);
      if (!conversation) continue;
      summaries.push({
        id: conversation.id,
        title: conversation.title,
        updatedAt: conversation.updatedAt,
        provider: conversation.provider,
        model: conversation.model,
        messageCount: conversation.messages.length,
      });
    }
    return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  /** La conversación más reciente (para `--resume` en la CLI). */
  latest(): Conversation | null {
    const [first] = this.list();
    return first ? this.load(first.id) : null;
  }
}
