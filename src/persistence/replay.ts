/**
 * Reconstruye lo que hay que mostrar en pantalla a partir del historial del
 * agente. Se usa al reabrir una conversación guardada.
 *
 * El historial tiene la forma de la API (bloques text / tool_use /
 * tool_result); la UI quiere "mensaje del usuario", "respuesta" y "tarjeta
 * de herramienta con su resultado". Aquí se emparejan cada tool_use con su
 * tool_result por id.
 */
import type { BetaMessageParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { ToolRegistry } from "../tools/registry.js";
import type { ToolRisk } from "../tools/types.js";

export type ReplayItem =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string }
  | { kind: "tool"; id: string; name: string; summary: string; risk: ToolRisk; result: string; isError: boolean };

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((part) => (part && typeof part === "object" && "text" in part ? String(part.text) : "")).join("");
  }
  return "";
}

export function replayItems(messages: BetaMessageParam[], tools: ToolRegistry): ReplayItem[] {
  const items: ReplayItem[] = [];
  const toolIndexById = new Map<string, number>();

  for (const message of messages) {
    if (typeof message.content === "string") {
      items.push({ kind: message.role === "assistant" ? "assistant" : "user", text: message.content });
      continue;
    }

    for (const block of message.content) {
      if (block.type === "text" && block.text.trim()) {
        items.push({ kind: message.role === "assistant" ? "assistant" : "user", text: block.text });
      } else if (block.type === "tool_use") {
        const tool = tools.get(block.name);
        const parsed = tool?.schema.safeParse(block.input);
        const summary = tool && parsed?.success ? (tool.summarize?.(parsed.data) ?? "") : JSON.stringify(block.input);
        toolIndexById.set(block.id, items.length);
        items.push({ kind: "tool", id: block.id, name: block.name, summary, risk: tool?.risk ?? "execute", result: "", isError: false });
      } else if (block.type === "tool_result") {
        const index = toolIndexById.get(block.tool_use_id);
        const item = index === undefined ? undefined : items[index];
        if (item?.kind === "tool") {
          item.result = textOf(block.content);
          item.isError = block.is_error ?? false;
        }
      }
    }
  }
  return items;
}
