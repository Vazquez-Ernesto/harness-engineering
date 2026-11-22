/**
 * Integración con GitHub Actions y la API de GitHub, sin dependencias:
 *
 *   - Outputs del step ($GITHUB_OUTPUT) y resumen del job ($GITHUB_STEP_SUMMARY).
 *   - Un ÚNICO comentario en el PR, que se actualiza en cada ejecución (se
 *     reconoce por una marca HTML invisible) en vez de llenar el PR de
 *     comentarios repetidos.
 */
import fs from "node:fs";

/** Marca invisible para encontrar nuestro comentario en el PR. */
export const COMMENT_MARKER = "<!-- harness-diagnose -->";
/** GitHub limita los comentarios a 65 536 caracteres. */
const MAX_COMMENT_CHARS = 60_000;

/**
 * El informe lo escribe el modelo leyendo código del PR: es texto no confiable.
 * Se neutralizan las menciones (@usuario, @org/equipo) para que un PR no pueda
 * hacer que el bot notifique a quien quiera, y se recorta a un tamaño seguro.
 */
export function sanitizeForComment(text: string): string {
  const noMentions = text.replace(/@(?=[A-Za-z0-9])/g, "@​");
  return noMentions.length > MAX_COMMENT_CHARS
    ? noMentions.slice(0, MAX_COMMENT_CHARS) + "\n\n_(informe recortado)_"
    : noMentions;
}

/** Número de PR a partir del evento que disparó el workflow (null si no es un PR). */
export function readPullRequestNumber(eventPath: string | undefined): number | null {
  if (!eventPath || !fs.existsSync(eventPath)) return null;
  const event = JSON.parse(fs.readFileSync(eventPath, "utf8")) as { pull_request?: { number?: number } };
  return typeof event.pull_request?.number === "number" ? event.pull_request.number : null;
}

/** Escribe outputs del step en el formato de $GITHUB_OUTPUT. */
export function writeOutputs(file: string | undefined, outputs: Record<string, string>): void {
  if (!file) return;
  const lines = Object.entries(outputs).map(([key, value]) => {
    // Formato multilínea con delimitador por si algún valor tuviera saltos de línea.
    const delimiter = `EOF_${key.toUpperCase()}`;
    return `${key}<<${delimiter}\n${value}\n${delimiter}`;
  });
  fs.appendFileSync(file, lines.join("\n") + "\n");
}

export function appendSummary(file: string | undefined, markdown: string): void {
  if (file) fs.appendFileSync(file, markdown + "\n");
}

export interface CommentTarget {
  token: string;
  /** "owner/repo" */
  repository: string;
  prNumber: number;
  apiUrl?: string;
  fetch?: typeof fetch;
}

interface IssueComment {
  id: number;
  body?: string;
}

/** Crea el comentario o actualiza el que ya existe. Devuelve "created" o "updated". */
export async function upsertPullRequestComment(target: CommentTarget, body: string): Promise<"created" | "updated"> {
  const api = (target.apiUrl ?? "https://api.github.com").replace(/\/+$/, "");
  const doFetch = target.fetch ?? fetch;
  const headers = {
    authorization: `Bearer ${target.token}`,
    accept: "application/vnd.github+json",
    "content-type": "application/json",
    "x-github-api-version": "2022-11-28",
  };
  const base = `${api}/repos/${target.repository}/issues`;

  let existing: IssueComment | undefined;
  for (let page = 1; page <= 10 && !existing; page++) {
    const res = await doFetch(`${base}/${target.prNumber}/comments?per_page=100&page=${page}`, { headers });
    if (!res.ok) throw new Error(`GitHub respondió ${res.status} al listar comentarios: ${await res.text()}`);
    const comments = (await res.json()) as IssueComment[];
    existing = comments.find((c) => c.body?.includes(COMMENT_MARKER));
    if (comments.length < 100) break;
  }

  const payload = JSON.stringify({ body });
  const res = existing
    ? await doFetch(`${base}/comments/${existing.id}`, { method: "PATCH", headers, body: payload })
    : await doFetch(`${base}/${target.prNumber}/comments`, { method: "POST", headers, body: payload });
  if (!res.ok) throw new Error(`GitHub respondió ${res.status} al publicar el comentario: ${await res.text()}`);
  return existing ? "updated" : "created";
}
