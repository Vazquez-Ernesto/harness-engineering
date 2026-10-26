/**
 * Una sesión = una pestaña del navegador conectada.
 *
 * Traduce mensajes del protocolo en llamadas al Agent y los eventos del Agent
 * en mensajes para la web. No sabe nada de WebSockets: recibe una función
 * `send`, lo que permite testearla sin red.
 */
import { Agent } from "../agent/agent.js";
import { createAgent } from "../agent/create-agent.js";
import type { HarnessConfig } from "../config.js";
import type { ModelClient } from "../model/client.js";
import { PROVIDERS, isConfigured, isProviderId } from "../model/providers.js";
import type { ApprovalAnswer, ApprovalRequest } from "../permissions/permissions.js";
import { JsonlTranscript, type Transcript } from "../observability/transcript.js";
import { teeTranscript, type ConsoleLog } from "../observability/console-log.js";
import { estimateCostUsd } from "../observability/usage.js";
import {
  ConversationStore,
  deriveTitle,
  isValidConversationId,
  newConversationId,
  type ConversationSummary,
} from "../persistence/conversation-store.js";
import { replayItems, type ReplayItem } from "../persistence/replay.js";
import { createDefaultRegistry } from "../tools/registry.js";
import type * as Protocol from "./protocol.js";
import type { ClientMessage, ProviderOption, ServerMessage } from "./protocol.js";
import type { ProviderId } from "../model/providers.js";
import type { ToolRisk } from "../tools/types.js";
import type { TurnOutcome } from "../agent/agent.js";

// protocol.ts repite algunos tipos para que la web no dependa de código de
// Node. Estas líneas hacen que TypeScript falle si alguna vez divergen.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const _protocolInSync: [
  Same<Protocol.ProviderId, ProviderId>,
  Same<Protocol.ToolRisk, ToolRisk>,
  Same<Protocol.TurnOutcome, TurnOutcome>,
  Same<Protocol.ApprovalAnswer, ApprovalAnswer>,
  Same<Protocol.ConversationSummary, ConversationSummary>,
  Same<Protocol.ReplayItem, ReplayItem>,
] = [true, true, true, true, true, true];
void _protocolInSync;

export interface SessionOptions {
  config: HarnessConfig;
  workspaceRoot: string;
  send: (message: ServerMessage) => void;
  env?: NodeJS.ProcessEnv;
  /** Para tests: fábrica de modelos falsos. */
  modelFactory?: (config: HarnessConfig) => ModelClient;
  /** Para tests: false = no escribir transcript en disco. */
  persistTranscript?: boolean;
  /** Log en la consola del servidor. Si falta, no se muestra nada. */
  log?: ConsoleLog;
}

export class Session {
  private config: HarnessConfig;
  /** null si el proveedor elegido no tiene clave: la web puede elegir otro. */
  private agent: Agent | null = null;
  /** Todos los eventos van a la vez al archivo JSONL y a la consola. */
  private readonly transcript: Transcript;
  private readonly transcriptFile: string;
  private running: AbortController | null = null;
  /** Aprobaciones esperando respuesta del usuario, por id de tool_use. */
  private readonly pendingApprovals = new Map<string, (answer: ApprovalAnswer) => void>();
  /** Dónde se guardan las conversaciones (en el workspace). */
  private readonly store: ConversationStore;
  /** Conversación activa: se guarda al final de cada turno. */
  private conversationId = newConversationId();
  private conversationCreatedAt = new Date().toISOString();

  constructor(private readonly options: SessionOptions) {
    this.config = options.config;
    this.store = new ConversationStore(options.workspaceRoot);
    const targets: Transcript[] = [];
    if (options.persistTranscript !== false) {
      const jsonl = new JsonlTranscript(options.workspaceRoot);
      this.transcriptFile = jsonl.file;
      targets.push(jsonl);
    } else {
      this.transcriptFile = "";
    }
    if (options.log) targets.push(options.log);
    this.transcript = teeTranscript(...targets);
    this.transcript.record({ type: "session_start", ui: "web", provider: this.config.provider, model: this.config.model });
    this.sendSessionInfo();
    this.sendConversationList();
    this.options.send({ type: "conversation", id: this.conversationId, items: [] });
    try {
      this.agent = this.buildAgent();
    } catch (err) {
      this.error(`${(err as Error).message} Elige un proveedor configurado en la cabecera.`);
    }
  }

  private get env(): NodeJS.ProcessEnv {
    return this.options.env ?? process.env;
  }

  private buildAgent(): Agent {
    const send = this.options.send;
    return createAgent({
      config: this.config,
      workspaceRoot: this.options.workspaceRoot,
      model: this.options.modelFactory?.(this.config),
      transcript: this.transcript,
      log: this.options.log ? (message) => this.options.log!.debug(message) : undefined,
      approver: (request) => this.requestApproval(request),
      events: {
        onText: (delta) => send({ type: "text", delta }),
        onThinking: (delta) => send({ type: "thinking", delta }),
        onToolCall: (call) => send({ type: "tool_call", ...call }),
        onToolResult: (result) => send({ type: "tool_result", ...result }),
        onNotice: (message) => send({ type: "notice", message }),
      },
    });
  }

  private sendSessionInfo(): void {
    const providers: ProviderOption[] = Object.values(PROVIDERS).map((p) => ({
      id: p.id,
      label: p.label,
      defaultModel: p.defaultModel,
      configured: isConfigured(p.id, this.env),
    }));
    this.options.send({
      type: "session",
      provider: this.config.provider,
      model: this.config.model,
      workspace: this.options.workspaceRoot,
      providers,
      transcriptFile: this.transcriptFile,
    });
  }

  /** El Agent pide permiso: preguntamos a la web y esperamos su respuesta. */
  private requestApproval(request: ApprovalRequest): Promise<ApprovalAnswer> {
    return new Promise((resolve) => {
      this.pendingApprovals.set(request.toolUseId, resolve);
      this.options.send({ type: "approval_request", toolUseId: request.toolUseId });
    });
  }

  async handle(message: ClientMessage): Promise<void> {
    switch (message.type) {
      case "user_message":
        return this.runTurn(message.text);
      case "approval": {
        const resolve = this.pendingApprovals.get(message.toolUseId);
        this.pendingApprovals.delete(message.toolUseId);
        resolve?.(message.answer);
        return;
      }
      case "cancel":
        this.cancel();
        return;
      case "reset":
        if (this.running) return this.error("Espera a que termine el turno (o cancélalo) antes de reiniciar.");
        this.startNewConversation();
        return;
      case "open_conversation":
        return this.openConversation(message.id);
      case "delete_conversation":
        return this.deleteConversation(message.id);
      case "configure":
        return this.configure(message.provider, message.model);
    }
  }

  private async runTurn(text: string): Promise<void> {
    if (this.running) return this.error("El agente ya está trabajando. Espera o cancela el turno.");
    if (!text.trim()) return;
    if (!this.agent) return this.error("No hay ningún modelo configurado. Elige un proveedor con API key.");

    const agent = this.agent;
    const controller = new AbortController();
    this.running = controller;
    this.options.send({ type: "busy", busy: true });
    try {
      const result = await agent.send(text, controller.signal);
      this.options.send({
        type: "turn_end",
        outcome: result.outcome,
        steps: result.steps,
        usage: result.usage,
        costUsd: estimateCostUsd(this.config.model, result.usage),
      });
    } catch (err) {
      this.transcript.record({ type: "error", message: (err as Error).message });
      this.error((err as Error).message);
    } finally {
      this.running = null;
      // Se guarda pase lo que pase (completado, cancelado o error): así nunca
      // se pierde lo que ya se habló.
      this.saveConversation(agent);
      this.options.send({ type: "busy", busy: false });
    }
  }

  // ── Persistencia de conversaciones ─────────────────────────────────────

  private saveConversation(agent: Agent): void {
    if (agent.messages.length === 0) return;
    try {
      this.store.save({
        id: this.conversationId,
        title: deriveTitle(agent.messages),
        createdAt: this.conversationCreatedAt,
        updatedAt: new Date().toISOString(),
        provider: this.config.provider,
        model: this.config.model,
        messages: agent.messages,
      });
      this.sendConversationList();
    } catch (err) {
      this.error(`No pude guardar la conversación: ${(err as Error).message}`);
    }
  }

  private sendConversationList(): void {
    this.options.send({ type: "conversations", list: this.store.list() });
  }

  private startNewConversation(): void {
    this.agent?.reset();
    this.conversationId = newConversationId();
    this.conversationCreatedAt = new Date().toISOString();
    this.options.send({ type: "conversation", id: this.conversationId, items: [] });
  }

  private openConversation(id: string): void {
    if (this.running) return this.error("Espera a que termine el turno (o cancélalo) antes de cambiar de conversación.");
    if (!this.agent) return this.error("No hay ningún modelo configurado. Elige un proveedor con API key.");
    // El id viene del navegador: se valida antes de usarlo como nombre de archivo.
    if (!isValidConversationId(id)) return this.error("Id de conversación inválido.");
    const conversation = this.store.load(id);
    if (!conversation) return this.error("No encontré esa conversación (¿se borró?).");

    this.agent.loadHistory(conversation.messages);
    this.conversationId = conversation.id;
    this.conversationCreatedAt = conversation.createdAt;
    this.options.send({
      type: "conversation",
      id: conversation.id,
      items: replayItems(conversation.messages, createDefaultRegistry()),
    });
  }

  private deleteConversation(id: string): void {
    if (!isValidConversationId(id)) return this.error("Id de conversación inválido.");
    if (id === this.conversationId) {
      if (this.running) return this.error("No puedes borrar la conversación mientras el agente trabaja en ella.");
      this.startNewConversation();
    }
    this.store.delete(id);
    this.transcript.record({ type: "conversation_deleted", id });
    this.sendConversationList();
  }

  private configure(provider: string, model: string): void {
    if (this.running) return this.error("No puedes cambiar de modelo mientras el agente trabaja.");
    if (!isProviderId(provider)) return this.error(`Proveedor desconocido: ${provider}`);
    if (!isConfigured(provider, this.env)) {
      return this.error(`Falta ${PROVIDERS[provider].apiKeyEnv} en el servidor para usar ${PROVIDERS[provider].label}.`);
    }
    const next = { ...this.config, provider, model: model.trim() || PROVIDERS[provider].defaultModel };
    // Cambiar de modelo empieza una conversación nueva: cada proveedor guarda
    // detalles propios en el historial que otro no entendería.
    const previous = this.config;
    this.config = next;
    try {
      this.agent = this.buildAgent();
    } catch (err) {
      this.config = previous;
      return this.error((err as Error).message);
    }
    this.transcript.record({ type: "configure", provider: next.provider, model: next.model });
    this.sendSessionInfo();
    this.conversationId = newConversationId();
    this.conversationCreatedAt = new Date().toISOString();
    this.options.send({ type: "conversation", id: this.conversationId, items: [] });
  }

  /** Cancela el turno en curso y rechaza las aprobaciones pendientes. */
  cancel(): void {
    this.running?.abort();
    for (const resolve of this.pendingApprovals.values()) resolve("no");
    this.pendingApprovals.clear();
  }

  private error(message: string): void {
    this.options.send({ type: "error", message });
  }
}
