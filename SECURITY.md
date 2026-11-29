# Seguridad

## Reportar una vulnerabilidad

No abras un issue público. Usá **Security → Report a vulnerability** en este repositorio
(reporte privado de GitHub).

## Modelo de seguridad

- **Archivos:** las herramientas no pueden salir del workspace (se bloquean `../`, rutas absolutas y symlinks hacia fuera).
- **Comandos:** `bash` corre con tus permisos de usuario y pide aprobación antes de cada comando. No está aislado en un contenedor (está en el roadmap).
- **Diagnóstico (`harness diagnose` y la GitHub Action):** solo lectura. El agente puede leer archivos y volver a ejecutar exactamente el comando de tests; cualquier otra acción se rechaza.
- **Secretos:** las API keys y el `GITHUB_TOKEN` se quitan del entorno de todo comando que ejecuta el harness. Un test malicioso no puede leerlos.
- **GitHub Action:** usa `on: pull_request`, nunca `pull_request_target`. Los inputs llegan como variables de entorno, nunca interpolados en scripts. En PRs desde forks no hay secretos: los tests corren igual, sin diagnóstico.
- **UI web:** solo escucha en `127.0.0.1` y rechaza conexiones WebSocket de otros orígenes. **No la expongas a internet**: no tiene login y el agente puede ejecutar comandos.

Qué datos salen de tu máquina: [PRIVACY.md](PRIVACY.md).
