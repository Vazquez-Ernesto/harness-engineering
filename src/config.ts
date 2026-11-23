/**
 * Configuración central del harness.
 *
 * Todo lo que "afina" el comportamiento del agente vive aquí, para que puedas
 * experimentar cambiando una variable de entorno en vez de tocar código.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PROVIDERS, resolveProvider, type ProviderId } from "./model/providers.js";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

const EFFORTS: readonly Effort[] = ["low", "medium", "high", "xhigh", "max"];

/** Valores de HARNESS_REASONING_EFFORT (proveedores compatibles con OpenAI). */
const REASONING_EFFORTS = ["none", "low", "medium", "high"] as const;

export interface HarnessConfig {
  /** Proveedor del modelo: anthropic, gemini, openrouter u ollama. */
  provider: ProviderId;
  /** Modelo concreto dentro del proveedor. */
  model: string;
  /** Tope de tokens de salida por respuesta (solo Anthropic). */
  maxTokens: number;
  /** Cuánto "piensa" el modelo (solo Anthropic): más esfuerzo = mejor calidad, más tokens. */
  effort: Effort;
  /** Máximo de vueltas del bucle (llamadas al modelo) por cada mensaje tuyo. */
  maxSteps: number;
  /**
   * Razonamiento de modelos compatibles con OpenAI (Ollama, Gemini, OpenRouter).
   * null = lo que decida el modelo. "none" lo apaga: en un PC sin GPU es mucho más rápido.
   */
  reasoningEffort: string | null;
}

/**
 * Carga un archivo .env de la carpeta actual si existe (Node 20.12+ lo trae
 * de serie). Las variables ya definidas en la terminal tienen prioridad.
 */
export function loadDotEnv(warn: (message: string) => void = (m) => console.warn(`⚠ ${m}`)): void {
  // 1) .env de la carpeta actual (tu proyecto), 2) .env de la carpeta del harness.
  // El segundo permite usar el comando `harness` desde cualquier carpeta con
  // tus claves guardadas en un solo sitio. loadEnvFile no pisa lo ya definido,
  // así que manda el primero que defina cada variable (y la terminal antes que ambos).
  const harnessRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const files = [...new Set([path.resolve(".env"), path.join(harnessRoot, ".env")])];
  for (const file of files) {
    let content: string;
    try {
      content = fs.readFileSync(file, "utf8");
    } catch {
      continue; // No existe ese .env: no pasa nada.
    }
    for (const problem of dotEnvProblems(content)) warn(`${file}: ${problem}`);
    process.loadEnvFile(file);
  }
}

/**
 * Errores típicos al editar un .env a mano. No se corrigen solos (podríamos
 * adivinar mal), pero se avisan: un .env mal escrito no da error, simplemente
 * hace otra cosa, y eso es lo más difícil de descubrir.
 */
export function dotEnvProblems(content: string): string[] {
  const problems: string[] = [];
  const seen = new Map<string, number>();
  const lines = content.replace(/^\uFEFF/, "").split(/\r?\n/);
  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const eq = line.indexOf("=");
    if (eq <= 0) {
      problems.push(`línea ${index + 1}: no tiene la forma NOMBRE=valor, se ignora`);
      return;
    }
    const name = line.slice(0, eq).trim();
    const first = seen.get(name);
    if (first === undefined) seen.set(name, index + 1);
    else problems.push(`${name} aparece dos veces (líneas ${first} y ${index + 1}); deja solo una para no confundirte`);
  });
  return problems;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): HarnessConfig {
  const effort = (env.HARNESS_EFFORT ?? "high") as Effort;
  if (!EFFORTS.includes(effort)) {
    throw new Error(`HARNESS_EFFORT inválido: "${effort}". Usa uno de: ${EFFORTS.join(", ")}`);
  }

  const maxSteps = Number(env.HARNESS_MAX_STEPS ?? 50);
  if (!Number.isInteger(maxSteps) || maxSteps < 1) {
    throw new Error(`HARNESS_MAX_STEPS debe ser un entero positivo, recibí "${env.HARNESS_MAX_STEPS}"`);
  }

  const reasoningEffort = env.HARNESS_REASONING_EFFORT?.trim().toLowerCase() || null;
  if (reasoningEffort && !(REASONING_EFFORTS as readonly string[]).includes(reasoningEffort)) {
    throw new Error(
      `HARNESS_REASONING_EFFORT inválido: "${env.HARNESS_REASONING_EFFORT}". Usa uno de: ${REASONING_EFFORTS.join(", ")}`,
    );
  }

  const provider = resolveProvider(env);
  return {
    provider,
    // "||" y no "??": un input vacío de GitHub Actions llega como "" y debe valer como "sin definir".
    model: env.HARNESS_MODEL || PROVIDERS[provider].defaultModel,
    // Con streaming podemos dar margen amplio sin riesgo de timeouts HTTP.
    maxTokens: 64_000,
    effort,
    maxSteps,
    reasoningEffort,
  };
}
