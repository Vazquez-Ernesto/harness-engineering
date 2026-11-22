/**
 * Ejecutar un comando de shell y quedarse con todo: stdout, stderr y el
 * código de salida. Lo usan la herramienta `bash` (para el modelo) y el
 * diagnóstico de QA (para correr los tests del usuario).
 */
import { spawn } from "node:child_process";

export interface ShellResult {
  stdout: string;
  stderr: string;
  /** null si el proceso terminó por una señal (timeout, cancelación). */
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  durationMs: number;
}

export interface ShellOptions {
  cwd: string;
  timeoutMs: number;
  signal?: AbortSignal;
}

/**
 * Secretos del propio harness que NUNCA se pasan a los comandos que ejecuta.
 *
 * Los comandos pueden ser código ajeno: los tests de un PR, o algo que pidió
 * el modelo. Si vieran estas variables, un PR malicioso podría robar tu API
 * key o el token de GitHub de la CI con un simple `console.log(process.env)`.
 */
export const SECRET_ENV_VARS = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "GEMINI_API_KEY",
  "OPENROUTER_API_KEY",
  "OLLAMA_API_KEY",
  "GITHUB_TOKEN",
  "GH_TOKEN",
  "HARNESS_GITHUB_TOKEN",
] as const;

/** Copia del entorno sin los secretos del harness. */
export function safeEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const copy = { ...env };
  for (const name of SECRET_ENV_VARS) delete copy[name];
  return copy;
}

export function runShell(command: string, options: ShellOptions): Promise<ShellResult> {
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn("bash", ["-c", command], {
      cwd: options.cwd,
      env: safeEnv(),
      signal: options.signal,
      timeout: options.timeoutMs,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", (err) => (stderr += `\n[error del proceso: ${err.message}]`));
    child.on("close", (exitCode, signal) => {
      resolve({ stdout, stderr, exitCode, signal, durationMs: Date.now() - started });
    });
  });
}
