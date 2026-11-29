# Roadmap

Dos caminos en paralelo: **aprender** (cada fase añade un concepto de harness engineering) y **producto** (lo que hace falta para poder venderlo).

## Fase 0 — Núcleo ✅ (esta versión)

- [x] Bucle agéntico manual con streaming
- [x] Herramientas: `read_file`, `list_files`, `search_files`, `edit_file`, `write_file`, `bash`
- [x] Validación de entradas con zod y confinamiento al workspace
- [x] Permisos por nivel de riesgo (lectura / escritura / ejecución)
- [x] Límites: pasos máximos, timeout, recorte de salidas
- [x] Manejo de todos los `stop_reason` (refusal, max_tokens, pause_turn, contexto lleno)
- [x] Prompt caching, thinking adaptativo y fallback automático ante rechazos
- [x] Transcript JSONL por sesión y contabilidad de tokens/coste
- [x] Tests deterministas con `FakeModel`

**Ejercicio para ti:** lee `src/agent/agent.ts` de arriba abajo, ejecuta `npm test` y luego pídele al agente una tarea pequeña en un proyecto de prueba. Abre el `.jsonl` de la sesión y sigue cada paso.

## Fase 0.5 — Multi-proveedor e interfaz web ✅

- [x] Adaptador compatible con OpenAI: Gemini, OpenRouter, Ollama (cloud y local)
- [x] Reintentos con backoff ante límites de uso (429) y errores 5xx
- [x] UI web en React: streaming, razonamiento, tarjetas de herramientas, aprobaciones, cancelar, cambio de modelo
- [x] Servidor WebSocket con protección contra Cross-Site WebSocket Hijacking

Siguientes pasos de la UI:
- [ ] Ver el diff de cada edición antes de aprobarla
- [ ] Elegir el workspace desde la UI
- [ ] Login (p. ej. con Google) cuando haya usuarios remotos — hoy solo es local

## Fase 0.6 — Calidad automática ✅

- [x] Logs legibles en la consola del servidor y configuraciones de IntelliJ
- [x] Tests E2E con Playwright contra un modelo falso (aprobar, rechazar, cancelar, errores, seguridad)
- [x] CI en GitHub Actions: typecheck, tests, build y E2E en cada PR

## Fase 0.7 — Persistencia y memoria ✅

- [x] Conversaciones guardadas en disco (escritura atómica) y reabribles con todo su contexto
- [x] Barra lateral con historial en la UI; `--resume` y `/history` en la CLI
- [x] Memoria del proyecto con `AGENTS.md`, que el agente lee y actualiza

## Fase 0.8 — Agente de QA: diagnóstico ✅

Decisión de producto: **agente de QA, local y en CI** (ver [PRODUCTO.md](PRODUCTO.md)).

- [x] `harness diagnose`: corre los tests y, si fallan, el agente investiga y entrega un informe con formato fijo
- [x] Política de permisos de solo lectura (solo re-ejecuta el comando exacto de tests)
- [x] Proyecto demo con bug sembrado + E2E de la CLI real

## Fase 0.9 — Evals del diagnóstico ✅

- [x] 7 casos con fallos sembrados de los cuatro tipos (`evals/cases/`)
- [x] `harness evals`: copia limpia por caso, puntuación (tipo + evidencia), `--repeat`, `--min-score`, informe Markdown/JSON por modelo
- [x] Test de integridad de los casos: fallan por el motivo sembrado, sin pistas, el flaky pasa al repetir
- [ ] Medir con modelos reales de Ollama y subir los resultados
- [ ] Más casos sacados de fallos reales

## Fase 0.10 — GitHub Action ✅

- [x] `action.yml` reutilizable: diagnostica, comenta en el PR (un solo comentario que se actualiza), outputs y resumen del job
- [x] Los comandos que lanza el harness nunca reciben API keys ni `GITHUB_TOKEN`
- [x] Job de CI que usa la Action real contra el modelo falso
- [ ] Publicar en GitHub Marketplace con versiones (tags `v1`)

## Fase 0.11 — Java/JUnit y Windows ✅

- [x] Lectura de reportes JUnit XML (Maven, Gradle, y Jest/pytest/Playwright si los generan): el agente recibe el fallo exacto con la línea de tu código
- [x] 3 casos de eval en Java con Maven + JUnit 5, comprobados en la CI
- [x] Windows: los comandos corren con PowerShell; claves también desde el `.env` del harness para usarlo desde cualquier carpeta
- [x] Dependencias con vulnerabilidades conocidas actualizadas (`ws`)

## Fase 0.12 — Lo que enseñó la primera medición real ✅

Las primeras evals con modelos reales fallaron por configuración, no por el agente, y un modelo local acertó el tipo sin leer el código. Arreglos:

- [x] El `.env` se valida al arrancar: variables repetidas, líneas mal escritas, proveedor elegido solo; `HARNESS_PROVIDER` acepta mayúsculas
- [x] Errores que no se arreglan reintentando (401/402/403/404) explican qué revisar y cortan las evals en el primer caso, sin guardar un informe falso
- [x] El informe de evals guarda el diagnóstico de cada caso: se ve por qué falló sin abrir el transcript
- [x] **Control del harness sobre la investigación:** si el agente concluye sin leer archivos, o culpa al código habiendo leído solo tests, se le devuelve el trabajo una vez
- [x] `HARNESS_REASONING_EFFORT` para apagar el razonamiento en modelos locales (más rápido sin GPU)

## Fase 1.0 — Lanzamiento v1 ✅

- [x] Repo público, licencia Apache 2.0, aviso de privacidad y política de seguridad
- [x] `harness init`: genera el workflow para Maven, Gradle o Node
- [x] Guía de 5 minutos ([docs/quickstart.md](quickstart.md))
- [x] Versión 1.0.0, tags `v1.0.0` y `v1`; Gemini como proveedor por defecto de la Action
- [ ] Publicar en GitHub Marketplace (se hace desde la web, al crear la release)

## Fase 1 — Evals: medir si el agente es bueno

Sin medición no hay mejora, y sin evidencia no hay venta.

- [ ] Carpeta `evals/` con 10–20 tareas reales (repo de ejemplo + instrucción + verificación automática, p. ej. "los tests pasan").
- [ ] Script que ejecuta cada tarea en un workspace temporal con `--auto-approve` y reporta: % de éxito, pasos, tokens y coste por tarea.
- [ ] Comparar cambios de system prompt, descripciones de herramientas y `effort` con números.

## Fase 2 — Contexto para sesiones largas

- [ ] **Compaction**: resumir la parte antigua del historial cuando se acerca al límite (la API tiene compaction del lado del servidor).

## Fase 3 — Extensibilidad

- [ ] **Hooks**: scripts que se ejecutan antes/después de cada herramienta (p. ej. formatear tras editar, bloquear `rm -rf`).
- [ ] Reglas de permisos configurables por archivo (permitir `npm test` siempre, denegar `git push`).
- [ ] **MCP**: conectar herramientas externas (Jira, bases de datos, navegador) mediante Model Context Protocol.
- [ ] **Subagentes**: delegar subtareas (p. ej. "investiga este módulo") en un agente con su propio contexto.
- [ ] Ejecutar herramientas de solo lectura en paralelo.

## Fase 4 — Seguridad seria

- [ ] Ejecutar `bash` dentro de un contenedor (Docker) o con un usuario sin privilegios.
- [ ] Lista de comandos y rutas sensibles bloqueadas (`.env`, claves SSH).
- [ ] Modo "solo lectura" para revisar código sin riesgo.

## Fase 5 — Producto

- [ ] Empaquetar como CLI instalable (`npm install -g`) con onboarding de API key.
- [ ] Modo CI/headless: ejecutar el agente en GitHub Actions (revisar PRs, arreglar tests que fallan).
- [ ] Telemetría opcional y panel de coste por usuario/equipo.

## Notas para venderlo

Un harness genérico compite con productos gratuitos o muy pulidos (Claude Code, Cursor, Codex). Lo que se vende es **especialización + confianza**:

- **Elige un nicho** donde sepas más que la competencia. Con 4 años de QA, un agente que mantiene suites de tests, investiga tests flaky o genera tests a partir de casos manuales es un diferenciador real. El núcleo de este repo sirve igual; cambian las herramientas, el system prompt y los evals.
- **Las evals son tu argumento de venta**: "resuelve el 80% de estas tareas a 0,15 $ cada una" convence más que una demo.
- **El coste por tarea define tu precio y tu margen**: por eso se mide desde la fase 0.
- **Seguridad y auditoría** (permisos, transcripts, sandbox) es lo que piden las empresas antes de dejar un agente tocar su código.
- **Licencia**: ✅ open-core con [Apache 2.0](../LICENSE) para el agente. Pendiente: revisar los términos de uso comercial de cada proveedor de modelos.
