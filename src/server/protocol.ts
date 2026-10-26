/**
 * Protocolo entre la UI web y el servidor, por WebSocket.
 *
 * Es solo un contrato de tipos: lo importan el servidor (Node) y la web
 * (React), así ambos lados hablan exactamente el mismo idioma y TypeScript
 * avisa si uno cambia sin el otro.
 */

export type ProviderId = "anthropic" | "gemini" | "openrouter" | "ollama";
export type ToolRisk = "read" | "write" | "execute";
export type ApprovalAnswer = "yes" | "no" | "always";
export type TurnOutcome = "completed" | "max_steps" | "max_tokens" | "refusal" | "context_exceeded" | "aborted";

export interface UsageSummary {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface ProviderOption {
  id: ProviderId;
  label: string;
  defaultModel: string;
  /** ¿Hay clave configurada en el servidor para este proveedor? */
  configured: boolean;
}

/** Entrada del historial de conversaciones guardadas. */
export interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
  provider: string;
  model: string;
  messageCount: number;
}

/** Elemento para redibujar una conversación guardada al reabrirla. */
export type ReplayItem =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string }
  | { kind: "tool"; id: string; name: string; summary: string; risk: ToolRisk; result: string; isError: boolean };

/** Mensajes que la web envía al servidor. */
export type ClientMessage =
  | { type: "user_message"; text: string }
  | { type: "approval"; toolUseId: string; answer: ApprovalAnswer }
  | { type: "cancel" }
  /** Empieza una conversación nueva (la actual ya quedó guardada). */
  | { type: "reset" }
  | { type: "open_conversation"; id: string }
  | { type: "delete_conversation"; id: string }
  | { type: "configure"; provider: ProviderId; model: string };

/** Mensajes que el servidor envía a la web. */
export type ServerMessage =
  | {
      type: "session";
      provider: ProviderId;
      model: string;
      workspace: string;
      providers: ProviderOption[];
      transcriptFile: string;
    }
  /** Lista del historial: llega al conectar y cada vez que cambia. */
  | { type: "conversations"; list: ConversationSummary[] }
  /** La conversación activa cambió (nueva o reabierta): la UI se redibuja con `items`. */
  | { type: "conversation"; id: string; items: ReplayItem[] }
  | { type: "busy"; busy: boolean }
  | { type: "text"; delta: string }
  | { type: "thinking"; delta: string }
  | { type: "tool_call"; id: string; name: string; summary: string; risk: ToolRisk }
  | { type: "approval_request"; toolUseId: string }
  | { type: "tool_result"; id: string; name: string; content: string; isError: boolean }
  | { type: "notice"; message: string }
  | { type: "turn_end"; outcome: TurnOutcome; steps: number; usage: UsageSummary; costUsd: number | null }
  | { type: "error"; message: string };
