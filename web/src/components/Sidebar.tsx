import { useEffect } from "react";
import type { ConversationSummary } from "../../../src/server/protocol";

interface Props {
  conversations: ConversationSummary[];
  currentId: string | null;
  busy: boolean;
  open: boolean;
  onNew: () => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

/** "hace 5 min", "ayer"... para que la lista se lea de un vistazo. */
function relativeTime(iso: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "ahora";
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.round(hours / 24);
  return days === 1 ? "ayer" : `hace ${days} días`;
}

export function Sidebar({ conversations, currentId, busy, open, onNew, onOpen, onDelete, onClose }: Props) {
  // En móvil, Escape cierra el panel (además de tocar fuera).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <>
      {/* Un <button> y no un <div onClick>: así también funciona con teclado y lectores de pantalla. */}
      {open && <button type="button" className="sidebar-backdrop" aria-label="Cerrar historial" onClick={onClose} />}
      <aside className={`sidebar ${open ? "sidebar-open" : ""}`} aria-label="Historial de conversaciones">
        <button className="btn btn-primary sidebar-new" onClick={onNew} disabled={busy}>
          + Nueva conversación
        </button>
        <h2 className="sidebar-title">Historial</h2>
        {conversations.length === 0 ? (
          <p className="sidebar-empty">Las conversaciones se guardan solas al terminar cada respuesta.</p>
        ) : (
          <ul className="conversation-list">
            {conversations.map((c) => (
              <li key={c.id} className={c.id === currentId ? "conversation conversation-active" : "conversation"}>
                <button className="conversation-open" onClick={() => onOpen(c.id)} disabled={busy} title={c.title}>
                  <span className="conversation-title">{c.title}</span>
                  <span className="conversation-meta">
                    {relativeTime(c.updatedAt)} · {c.model}
                  </span>
                </button>
                <button
                  className="conversation-delete"
                  aria-label={`Borrar "${c.title}"`}
                  disabled={busy}
                  onClick={() => {
                    if (confirm(`¿Borrar la conversación "${c.title}"? No se puede deshacer.`)) onDelete(c.id);
                  }}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>
    </>
  );
}
