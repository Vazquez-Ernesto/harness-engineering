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

export function runShell(command: string, options: ShellOptions): Promise<ShellResult> {
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn("bash", ["-c", command], {
      cwd: options.cwd,
      env: process.env,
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
