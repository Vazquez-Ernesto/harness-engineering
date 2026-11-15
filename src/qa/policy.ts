/**
 * Política del modo diagnóstico: el agente investiga, pero no toca nada.
 *
 *   - Leer archivos: sí (lo decide el PermissionManager, siempre permitido).
 *   - Escribir archivos: no. Un diagnóstico propone el arreglo, no lo aplica.
 *   - Ejecutar comandos: solo EXACTAMENTE los permitidos (el comando de tests,
 *     para confirmar o detectar un flaky). Nada de prefijos: con
 *     "empieza por npm test" el modelo podría ejecutar "npm test; rm -rf ."
 *
 * Así se puede correr en CI sin que nadie apruebe nada y sin riesgo.
 */
import type { PermissionPolicy } from "../permissions/permissions.js";

export function diagnosePolicy(allowedCommands: string[]): PermissionPolicy {
  const allowed = new Set(allowedCommands.map((c) => c.trim()));
  return ({ tool, input }) => {
    if (tool.risk === "write") {
      return { allowed: false, reason: "modo diagnóstico: no se pueden modificar archivos; propón el cambio en el informe" };
    }
    if (tool.risk === "execute") {
      const command = typeof input === "object" && input && "command" in input ? String(input.command).trim() : "";
      if (allowed.has(command)) return { allowed: true, reason: "comando de tests permitido en modo diagnóstico" };
      return {
        allowed: false,
        reason: `modo diagnóstico: solo se puede ejecutar exactamente ${[...allowed].map((c) => `\`${c}\``).join(" o ")}`,
      };
    }
    return null;
  };
}
