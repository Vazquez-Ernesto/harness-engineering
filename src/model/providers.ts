/**
 * Catálogo de proveedores de modelos y cómo crear el adaptador de cada uno.
 *
 * Añadir un proveedor compatible con OpenAI es añadir una entrada aquí.
 * Las claves se leen SIEMPRE de variables de entorno (o de un archivo .env
 * que no se sube al repo); nunca se escriben en el código.
 */
import { AnthropicModelClient } from "./anthropic.js";
import { OpenAICompatibleModelClient } from "./openai-compatible.js";
import type { ModelClient } from "./client.js";
import type { Effort } from "../config.js";

export type ProviderId = "anthropic" | "gemini" | "openrouter" | "ollama";

export interface ProviderPreset {
  id: ProviderId;
  label: string;
  /** Variable de entorno con la API key. */
  apiKeyEnv: string;
  /** Modelo por defecto. Cámbialo con HARNESS_MODEL o desde la UI. */
  defaultModel: string;
}

export const PROVIDERS: Record<ProviderId, ProviderPreset> = {
  anthropic: { id: "anthropic", label: "Anthropic (Claude)", apiKeyEnv: "ANTHROPIC_API_KEY", defaultModel: "claude-opus-5-5" },
  gemini: { id: "gemini", label: "Google Gemini", apiKeyEnv: "GEMINI_API_KEY", defaultModel: "gemini-4-hydrogen" },
  openrouter: { id: "openrouter", label: "OpenRouter", apiKeyEnv: "OPENROUTER_API_KEY", defaultModel: "qwen/qwen3-coder:free" },
  ollama: { id: "ollama", label: "Ollama", apiKeyEnv: "OLLAMA_API_KEY", defaultModel: "gpt-oss:120b" },
};

/** Orden de preferencia cuando no eliges proveedor explícitamente. */
const PREFERENCE: ProviderId[] = ["anthropic", "gemini", "openrouter", "ollama"];

export function isProviderId(value: string): value is ProviderId {
  return value in PROVIDERS;
}

/** ¿Hay credenciales/configuración para usar este proveedor? */
export function isConfigured(id: ProviderId, env: NodeJS.ProcessEnv): boolean {
  if (env[PROVIDERS[id].apiKeyEnv]) return true;
  // Ollama local no necesita clave, solo saber dónde está.
  return id === "ollama" && Boolean(env.OLLAMA_BASE_URL);
}

export function configuredProviders(env: NodeJS.ProcessEnv): ProviderId[] {
  return PREFERENCE.filter((id) => isConfigured(id, env));
}

/**
 * Proveedor elegido: HARNESS_PROVIDER, o el primero que tenga clave.
 * Se aceptan mayúsculas y espacios ("OLLAMA", " ollama "): la intención es
 * obvia y rechazarla solo genera fricción.
 */
export function resolveProvider(env: NodeJS.ProcessEnv): ProviderId {
  const requested = env.HARNESS_PROVIDER?.trim().toLowerCase();
  if (requested) {
    if (!isProviderId(requested)) {
      throw new Error(`HARNESS_PROVIDER inválido: "${env.HARNESS_PROVIDER}". Usa uno de: ${Object.keys(PROVIDERS).join(", ")}`);
    }
    return requested;
  }
  return configuredProviders(env)[0] ?? "anthropic";
}

/**
 * Aviso cuando el proveedor se eligió solo (sin HARNESS_PROVIDER) habiendo
 * varios con clave: es fácil no darse cuenta de que se está usando otro.
 */
export function autoProviderNotice(env: NodeJS.ProcessEnv): string | null {
  if (env.HARNESS_PROVIDER?.trim()) return null;
  const configured = configuredProviders(env);
  if (configured.length < 2) return null;
  return `HARNESS_PROVIDER no está definido: uso ${configured[0]} por ser el primero con clave (también hay: ${configured
    .slice(1)
    .join(", ")}). Fíjalo en tu .env, p. ej. HARNESS_PROVIDER=${configured.at(-1)}`;
}

export interface ModelSelection {
  provider: ProviderId;
  model: string;
  maxTokens: number;
  effort: Effort;
  /** Solo proveedores compatibles con OpenAI: "none" apaga el razonamiento (más rápido en local). */
  reasoningEffort?: string | null;
}

export function createModelClient(
  selection: ModelSelection,
  env: NodeJS.ProcessEnv = process.env,
  /** Opcional: recibe líneas de log sobre las peticiones HTTP. */
  log?: (message: string) => void,
): ModelClient {
  const { provider, model } = selection;
  const reasoningEffort = selection.reasoningEffort ?? undefined;
  if (!isConfigured(provider, env)) {
    throw new Error(`Falta ${PROVIDERS[provider].apiKeyEnv} para usar ${PROVIDERS[provider].label}.`);
  }
  switch (provider) {
    case "anthropic":
      return new AnthropicModelClient(selection);
    case "gemini":
      return new OpenAICompatibleModelClient({
        provider,
        model,
        baseURL: "https://generativelanguage.googleapis.com/v1beta/openai",
        apiKey: env.GEMINI_API_KEY,
        reasoningEffort,
        log,
      });
    case "openrouter":
      return new OpenAICompatibleModelClient({
        provider,
        model,
        baseURL: "https://openrouter.ai/api/v1",
        apiKey: env.OPENROUTER_API_KEY,
        // OpenRouter usa estas cabeceras (opcionales) para identificar la app.
        headers: { "X-Title": "harness-engineering" },
        reasoningEffort,
        log,
      });
    case "ollama":
      return new OpenAICompatibleModelClient({
        provider,
        model,
        // Con clave -> Ollama Cloud. Sin clave -> tu Ollama local.
        baseURL: env.OLLAMA_BASE_URL || (env.OLLAMA_API_KEY ? "https://ollama.com/v1" : "http://localhost:11434/v1"),
        apiKey: env.OLLAMA_API_KEY,
        reasoningEffort,
        log,
      });
  }
}
