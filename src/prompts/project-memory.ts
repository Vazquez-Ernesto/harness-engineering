/**
 * Memoria del proyecto: un archivo AGENTS.md en la raíz del workspace.
 *
 * Es la convención que usan muchos agentes de código: un Markdown con las
 * reglas del proyecto ("los tests se corren con npm test", "usamos tabs",
 * "no toques la carpeta legacy/"). El agente lo lee al empezar cada
 * conversación y, si le pides que recuerde algo, lo añade ahí. Como es un
 * archivo normal, lo puedes revisar, editar y versionar con git.
 */
import fs from "node:fs";
import path from "node:path";

export const MEMORY_FILE = "AGENTS.md";
/** Tope para que un AGENTS.md enorme no se coma la ventana de contexto. */
const MAX_CHARS = 20_000;

export function loadProjectMemory(workspaceRoot: string): string | null {
  let content: string;
  try {
    content = fs.readFileSync(path.join(workspaceRoot, MEMORY_FILE), "utf8").trim();
  } catch {
    return null;
  }
  if (!content) return null;
  return content.length > MAX_CHARS ? content.slice(0, MAX_CHARS) + `\n\n[... ${MEMORY_FILE} recortado por el harness ...]` : content;
}
