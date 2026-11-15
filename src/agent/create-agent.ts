/**
 * Ensambla un Agent con todas sus piezas. Lo usan tanto la CLI como el
 * servidor de la UI web: misma lógica, distinta "cara".
 */
import { Agent, type AgentEvents } from "./agent.js";
import type { HarnessConfig } from "../config.js";
import { createModelClient } from "../model/providers.js";
import type { ModelClient } from "../model/client.js";
import { createDefaultRegistry } from "../tools/registry.js";
import {
  PermissionManager,
  type Approver,
  type PermissionMode,
  type PermissionPolicy,
} from "../permissions/permissions.js";
import { buildSystemPrompt } from "../prompts/system.js";
import { loadProjectMemory } from "../prompts/project-memory.js";
import type { Transcript } from "../observability/transcript.js";

export interface CreateAgentOptions {
  config: HarnessConfig;
  workspaceRoot: string;
  approver: Approver;
  permissionMode?: PermissionMode;
  /** Reglas automáticas que se aplican antes de preguntar (p. ej. modo diagnóstico). */
  policy?: PermissionPolicy;
  events?: AgentEvents;
  transcript?: Transcript;
  /** Para tests: sustituye al modelo real. */
  model?: ModelClient;
  /** Líneas de log del adaptador del modelo (peticiones HTTP, reintentos). */
  log?: (message: string) => void;
}

export function createAgent(options: CreateAgentOptions): Agent {
  const { config, workspaceRoot } = options;
  return new Agent({
    model: options.model ?? createModelClient(config, process.env, options.log),
    tools: createDefaultRegistry(),
    permissions: new PermissionManager(options.permissionMode ?? "ask", options.approver, options.policy),
    system: buildSystemPrompt({
      workspaceRoot,
      platform: process.platform,
      date: new Date().toISOString().slice(0, 10),
      projectMemory: loadProjectMemory(workspaceRoot),
    }),
    workspaceRoot,
    maxSteps: config.maxSteps,
    events: options.events,
    transcript: options.transcript,
  });
}
