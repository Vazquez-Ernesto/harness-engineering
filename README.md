# harness-engineering

[![CI](https://github.com/Vazquez-Ernesto/harness-engineering/actions/workflows/ci.yml/badge.svg)](https://github.com/Vazquez-Ernesto/harness-engineering/actions/workflows/ci.yml)

Un **agente de código para la terminal construido desde cero**, en TypeScript, sobre la API de Claude.

Tiene dos objetivos:

1. **Aprender** cómo funciona por dentro un harness de agentes (lo que hay detrás de Claude Code, Cursor, Codex…), sin frameworks que escondan las piezas.
2. **Ser la base de un producto** que se pueda vender más adelante (ver [docs/ROADMAP.md](docs/ROADMAP.md)).

> **¿Qué es un harness?** El modelo de IA solo genera texto. El *harness* es todo el software que lo rodea y lo convierte en un agente: el bucle que lo llama una y otra vez, las herramientas que puede usar, los permisos, la gestión del contexto, los logs y los límites. *Harness engineering* es diseñar bien esas piezas. Explicación completa en [docs/01-conceptos.md](docs/01-conceptos.md).

## Puesta en marcha

Requisitos: Node.js 20.12 o superior para usar el harness (para desarrollarlo y correr `npm test`, Node.js 22.12 o superior) y **una** API key de cualquiera de estos proveedores:

| Proveedor | Variable | Modelo por defecto | Notas |
|---|---|---|---|
| Google Gemini | `GEMINI_API_KEY` | `gemini-4-hydrogen` | Capa gratuita en AI Studio |
| OpenRouter | `OPENROUTER_API_KEY` | `qwen/qwen3-coder:free` | Modelos gratis con sufijo `:free` |
| Ollama | `OLLAMA_API_KEY` o `OLLAMA_BASE_URL` | `gpt-oss:120b` | Cloud con clave, o local sin clave |
| Anthropic | `ANTHROPIC_API_KEY` | `claude-opus-5-5` | De pago |

```bash
npm install
cp .env.example .env      # y rellena tu(s) clave(s) en .env
```

> Los modelos gratuitos cambian a menudo. Si uno da error, elige otro: en la UI se cambia desde la cabecera, en la CLI con `HARNESS_MODEL`. Para el agente conviene un modelo que soporte *tool calling* (llamadas a herramientas).

### Interfaz web

```bash
npm run ui                              # compila y abre http://localhost:4317
npm run ui -- --cwd ../mi-proyecto      # el agente trabaja sobre otro proyecto
```

En la cabecera eliges proveedor y modelo. Cada acción de escritura o ejecución aparece con botones **Sí / Siempre en esta sesión / No**, y "Detener" cancela el turno.

Para desarrollar la UI con recarga en caliente, usa dos terminales: `npm run dev:server` y `npm run dev:web` (abre http://localhost:5173).

### Línea de comandos

```bash
npm run dev                                   # modo interactivo en la carpeta actual
npm run dev -- --cwd ../mi-proyecto           # trabajar sobre otro proyecto
npm run dev -- "explica la estructura de este repo"   # una sola tarea y termina
```

Dentro del modo interactivo: `/help`, `/usage` (tokens y coste), `/history`, `/reset`, `/exit`. Con `--resume` continúas la última conversación. **Ctrl+C** cancela el turno en curso.

Cuando el agente quiera escribir un archivo o ejecutar un comando, te preguntará: `s` (sí), `n` (no) o `t` (sí a todo lo de esa herramienta durante la sesión). `--auto-approve` desactiva las preguntas: úsalo solo en carpetas desechables.

### Variables de entorno opcionales

| Variable | Por defecto | Para qué |
|---|---|---|
| `HARNESS_PROVIDER` | el primero con clave | `anthropic`, `gemini`, `openrouter` u `ollama` |
| `HARNESS_MODEL` | según proveedor | Modelo concreto |
| `HARNESS_EFFORT` | `high` | Solo Anthropic: cuánto razona el modelo (`low` … `max`) |
| `HARNESS_REASONING_EFFORT` | lo que decida el modelo | Gemini, OpenRouter y Ollama: `none`, `low`, `medium` o `high`. `none` apaga el razonamiento (mucho más rápido en un PC sin GPU) |
| `HARNESS_MAX_STEPS` | `50` | Máximo de llamadas al modelo por cada mensaje tuyo |
| `HARNESS_PORT` | `4317` | Puerto de la UI web |
| `HARNESS_LOG` | `info` | Log en la consola del servidor: `off`, `info` o `debug` |

## Scripts

| Comando | Qué hace |
|---|---|
| `npm run ui` | Compila todo y arranca la interfaz web |
| `npm run dev:server` + `npm run dev:web` | UI en modo desarrollo (recarga en caliente) |
| `npm run dev` | Ejecuta el CLI desde el código fuente (tsx) |
| `npm test` | Tests unitarios y de integración (vitest). **No usan la API ni gastan tokens** |
| `npm run test:e2e` | Tests E2E con un navegador real (Playwright) contra un modelo simulado |
| `npm run test:e2e:ui` | Lo mismo, con la interfaz visual de Playwright para ver cada paso |
| `npm run check` | Todo lo anterior + typecheck: lo mismo que la CI |
| `npm run typecheck` | Comprueba tipos (servidor y web) |
| `npm run build` / `npm start` | Compila a `dist/` y ejecuta la CLI compilada |

## Diagnóstico de tests (agente de QA)

> **¿Lo querés en los PRs de tu repo?** [Guía de 5 minutos](docs/quickstart.md): `harness init` genera el workflow.

La función principal del producto (ver [docs/PRODUCTO.md](docs/PRODUCTO.md)): ejecuta tus tests y, si fallan, el agente investiga **sin modificar nada** y entrega un informe.

```bash
npm run diagnose -- --cwd ../mi-proyecto --test "npm test" --out informe.md
```

```
## Diagnóstico
**Tests que fallan:** un 10 % de descuento sobre 100 deja 90
**Tipo:** bug en el código
**Causa:** precioConDescuento trata el porcentaje como fracción.
**Evidencia:** src/descuento.js:8 hace precio - precio * porcentaje
**Arreglo propuesto:** usar precio - precio * porcentaje / 100
**Confianza:** alta, el test y el código no dejan dudas
```

- **Tipos de fallo:** bug en el código, test incorrecto, flaky o entorno.
- **Solo lectura:** puede leer archivos y re-ejecutar *exactamente* tu comando de tests (por ejemplo, para comprobar si es flaky). Escribir o ejecutar cualquier otra cosa se rechaza, así que es seguro en CI.
- **Código de salida:** `0` los tests pasan, `1` fallan y hay diagnóstico, `2` no se pudo diagnosticar.
- **Pruébalo:** `examples/tienda-demo` tiene un bug sembrado: `npm run diagnose -- --cwd examples/tienda-demo --test "npm test"`.
- **Mídelo:** `npm run evals` ejecuta 10 casos (JavaScript y Java) con fallos sembrados de los cuatro tipos y te da el % de acierto de tu modelo. Ver [evals/README.md](evals/README.md).
- **En cada PR:** la GitHub Action comenta el diagnóstico cuando los tests fallan. Ver [docs/github-action.md](docs/github-action.md).

### Java y JUnit (Maven, Gradle)

Funciona con cualquier comando de tests: `mvn -B -q test`, `gradle test`, `./mvnw test`…
Además, si la ejecución genera **reportes JUnit XML** (Maven y Gradle siempre lo hacen, en
`target/surefire-reports/` y `build/test-results/`), el agente los recibe resumidos: qué test
falló, con qué mensaje y en qué línea de **tu** código (sin los frames de JUnit ni del JDK).
Es más preciso y gasta menos tokens que leer la salida de Maven. Jest, Vitest, pytest y
Playwright también pueden generar JUnit XML con una opción, y se aprovechan igual.

Requisitos para Java: JDK 17+ y Maven (o Gradle) en el `PATH` (`mvn -v` debe funcionar).

## Windows (PowerShell)

En Windows, los comandos que ejecuta el harness (tus tests y la herramienta `bash` del agente)
corren con **PowerShell**, y el agente lo sabe, así que escribe los comandos en esa sintaxis.

Funciona igual en Windows PowerShell 5.1 y en PowerShell 7. Dos reglas para no tropezar:
- Separa comandos con `;`: `&&` no existe en PowerShell 5.1.
- Usa `node --import tsx src/cli.ts …` en lugar de `npm run … -- …`: el atajo `npm.ps1` se come el `--` y los argumentos no llegan.

**Una sola vez:**

```powershell
git clone https://github.com/Vazquez-Ernesto/harness-engineering.git
cd harness-engineering
npm install
Copy-Item .env.example .env
notepad .env   # pon OLLAMA_API_KEY=... y HARNESS_PROVIDER=ollama
```

**Actualizar y medir (evals):**

```powershell
git checkout main; git pull; npm install
node --import tsx src/cli.ts evals --repeat 3
```

**Diagnosticar un proyecto tuyo:**

```powershell
node --import tsx src/cli.ts diagnose --cwd C:\ruta\a\mi-proyecto --test "mvn -B -q test"
```

**Modelo local con Ollama (gratis, tu código no sale de tu PC):**

```powershell
ollama pull qwen3:8b
notepad .env   # HARNESS_PROVIDER=ollama, HARNESS_MODEL=qwen3:8b, OLLAMA_BASE_URL=http://localhost:11434/v1
node --import tsx src/cli.ts evals --case bug-descuento   # prueba con UN caso antes de lanzar todos
```

- `OLLAMA_BASE_URL` es obligatorio si también tienes `OLLAMA_API_KEY`: sin ella, el harness usa Ollama Cloud.
- Sin GPU, un modelo de 8B tarda varios minutos por caso. Con `HARNESS_REASONING_EFFORT=none` no "piensa" antes de responder y va bastante más rápido (a cambio, puede razonar peor: compáralo con las evals).
- Mira cuánta memoria usa con `ollama ps`. Si la columna CONTEXT es enorme y el PC se arrastra, crea una variante con contexto más chico: un archivo `Modelfile` con dos líneas, `FROM qwen3:8b` y `PARAMETER num_ctx 16384`, y luego `ollama create qwen3-16k -f Modelfile` (y `HARNESS_MODEL=qwen3-16k`).

**Si algo de la configuración está mal, el harness te lo dice al arrancar:** variables repetidas en el `.env`, proveedor elegido solo porque falta `HARNESS_PROVIDER`, o una clave sin créditos (402), inválida (401/403) o un modelo que no existe (404). En las evals, esos errores cortan la ejecución en el primer caso y no se guarda un informe falso.

**Comando `harness` desde cualquier carpeta** (opcional): `npm run build` y luego `npm link`, una vez, en la carpeta del harness. Después, desde la carpeta de cualquier proyecto: `harness diagnose --cwd . --test "mvn -B -q test"`. Las claves se leen del `.env` del proyecto y, si no está ahí, del `.env` de la carpeta del harness.

## Historial y memoria

**Historial de conversaciones.** Cada conversación se guarda sola al terminar cada respuesta en `<workspace>/.harness/conversations/<id>.json`. Así no se pierden al cerrar la pestaña ni al reiniciar el servidor.

- **UI:** la barra lateral lista las conversaciones (la más reciente arriba). Al hacer clic en una, reaparece en pantalla y el agente **recupera todo el contexto**: puedes seguir donde lo dejaste. "+ Nueva conversación" empieza de cero y la × borra.
- **CLI:** `npm run dev -- --resume` continúa la última; `/history` lista las guardadas y `--resume <id>` continúa una concreta.

**Memoria del proyecto (`AGENTS.md`).** Las conversaciones no se recuerdan entre sí. Para lo que el agente debe saber *siempre* (cómo se corren los tests, convenciones, carpetas prohibidas), crea un `AGENTS.md` en la raíz del proyecto: el agente lo lee al empezar cada conversación. Si le dices "recuerda que…", lo añade él mismo, pidiéndote permiso porque es una escritura. Como es un archivo normal, lo puedes revisar, editar y subir a git para compartirlo con tu equipo.

| | Dónde | Para qué |
|---|---|---|
| Conversación | `.harness/conversations/*.json` | Continuar una charla concreta con todo su contexto |
| Memoria | `AGENTS.md` | Reglas y datos que valen para todas las conversaciones |
| Transcript | `.harness/sessions/*.jsonl` | Log completo para auditar qué pasó (no se usa para continuar) |

## Logs y depuración

Hay tres sitios donde mirar qué hace el agente:

1. **Consola del servidor** (la de IntelliJ o la terminal de `npm run ui`). Una línea por paso:

   ```
   00:46:08 [s1] › usuario: Crea un README para este proyecto
   00:46:09 [s1] ◆ modelo: paso 1 · stop=tool_use · 0 in / 0 out · pide: list_files
   00:46:09 [s1] ⏺ list_files {"path":".","max_depth":3}
   00:46:09 [s1] ✓ permiso list_files: lectura permitida por defecto
   00:46:09 [s1] ↳ list_files: (carpeta vacía)
   00:46:10 [s1] ■ fin del turno · completed · 3 pasos · 812 in / 64 out
   ```

   `[s1]` identifica la pestaña. Con `HARNESS_LOG=debug` verás además cada petición HTTP al modelo (`→` / `←` con su latencia), el texto completo de las respuestas y los resultados de las herramientas. `HARNESS_LOG=off` lo apaga.

2. **Transcript JSONL**: `<workspace>/.harness/sessions/<fecha>.jsonl`, con todo en crudo. Ideal para analizar una sesión después.

3. **DevTools del navegador** → pestaña *Network* → filtro *WS* → mensajes de `/ws`: lo que viaja entre la UI y el servidor.

### Desde IntelliJ

Necesitas **IntelliJ IDEA Ultimate** (o WebStorm): la edición Community no trae soporte para Node.js. El repo incluye configuraciones listas en `.run/`; IntelliJ las muestra solas en el desplegable de ejecución:

| Configuración | Qué hace |
|---|---|
| **UI completa (compila y arranca)** | Equivale a `npm run ui`. Abre http://localhost:4317 |
| **Servidor (debug con breakpoints)** | Arranca el servidor desde el código TypeScript con `HARNESS_LOG=debug`. Úsala con el botón 🐞 *Debug* para poner breakpoints, por ejemplo en `src/agent/agent.ts` |
| **Web dev (Vite, recarga en caliente)** | La UI en http://localhost:5173. Úsala junto con la de debug del servidor |
| **Tests** | `npm test` |

Detalles a tener en cuenta:
- El `.env` se lee desde el **directorio de trabajo**, que debe ser la raíz del repo (las configuraciones ya lo tienen así).
- "Servidor (debug)" sirve la UI compilada: si cambiaste la web, compílala antes con `npm run build` o usa "Web dev".
- Para que el agente trabaje sobre otro proyecto, edita la configuración y pon `--cwd ../mi-proyecto` en *Application parameters*.

## Tests y CI

Tres niveles, de más rápido a más realista:

| Nivel | Dónde | Qué prueba |
|---|---|---|
| Unitarios | `tests/*.test.ts` | Herramientas, permisos, adaptadores, formato de logs |
| Integración | `tests/agent.test.ts`, `tests/session.test.ts` | El bucle del agente y la sesión web con un `FakeModel` |
| E2E | `e2e/*.spec.ts` | La app completa en un navegador: UI → WebSocket → agente → HTTP → modelo |

Los E2E arrancan dos servidores (ver `playwright.config.ts`): un **modelo falso** compatible con OpenAI (`e2e/mock-llm.ts`), que responde según una etiqueta en tu mensaje (`[crear-aprobado]`, `[error]`...) y que solo devuelve textos constantes, y el **harness real** apuntando a él, con el workspace en `e2e/.workspace/`. Así se prueba todo el recorrido sin red, sin claves y sin gastar tokens.

La primera vez en tu máquina instala el navegador con `npx playwright install chromium`. Si ya tienes un Chromium instalado y no puedes descargar otro, indícalo con `PW_CHROMIUM_PATH=/ruta/a/chrome`.

**CI**: `.github/workflows/ci.yml` ejecuta typecheck, tests, build y E2E en cada PR y en cada push a `main`. Si un E2E falla, el informe de Playwright (capturas y trazas) queda como *artifact* de la ejecución en la pestaña *Actions* de GitHub. Para abrir una traza: `npx playwright show-trace trace.zip`.

## Mapa del código

```
src/
├── cli.ts                  Interfaz de terminal
├── config.ts               Proveedor, modelo, límites (desde variables de entorno / .env)
├── agent/agent.ts          ★ EL BUCLE DEL AGENTE: empieza a leer por aquí
├── agent/create-agent.ts   Ensambla un agente (lo usan la CLI y la web)
├── model/
│   ├── client.ts           Contrato "un modelo de IA" que usa el bucle
│   ├── anthropic.ts        Adaptador para Claude (SDK oficial)
│   ├── openai-compatible.ts Adaptador para Gemini, OpenRouter, Ollama... (fetch + SSE a mano)
│   └── providers.ts        Catálogo de proveedores y sus claves
├── server/                 Servidor de la UI web
│   ├── server.ts           HTTP + WebSocket (con chequeo de Origin)
│   ├── session.ts          Una pestaña conectada = una sesión con su agente
│   └── protocol.ts         Mensajes entre web y servidor (tipos compartidos)
├── tools/                  Lo que el agente puede hacer
│   ├── types.ts            Contrato de una herramienta
│   ├── registry.ts         Traduce herramientas al formato de la API
│   ├── workspace.ts        Impide salir de la carpeta del proyecto
│   ├── truncate.ts         Recorta salidas enormes (gestión de contexto)
│   └── read-file · list-files · search-files · edit-file · write-file · bash
├── permissions/            Quién decide si una acción se ejecuta
├── observability/          Transcript JSONL de cada sesión + tokens y coste
├── qa/                     Agente de QA: diagnose, informe y política de solo lectura
├── evals/                  Runner de evals: casos, puntuación e informe
├── ci/                     GitHub Action: comentario en el PR, outputs y resumen
├── persistence/            Conversaciones guardadas en disco y cómo redibujarlas
├── prompts/                System prompt + memoria del proyecto (AGENTS.md)
└── ui/terminal.ts          Cómo se pinta todo en la terminal
web/src/                    La UI en React (Vite)
├── useAgent.ts             Hook: WebSocket + reducer con el estado del chat
└── components/             Header, Composer, ChatItemView
tests/                      Tests unitarios y de integración (sin red ni tokens)
e2e/                        Tests E2E con Playwright + modelo falso (mock-llm.ts)
examples/tienda-demo/       Proyecto con un bug sembrado para demos y E2E
evals/                      Casos de evaluación y resultados por modelo
.github/workflows/ci.yml    Integración continua
action.yml                  Definición de la GitHub Action
```

Cada sesión queda registrada en `.harness/sessions/*.jsonl` dentro del proyecto sobre el que trabaja el agente: qué se pidió, qué respondió el modelo, qué herramientas usó, qué se aprobó y cuántos tokens costó.

## Seguridad: lo que hay que saber

- Las herramientas de archivos **no pueden salir del workspace** (se bloquean `../`, rutas absolutas y symlinks hacia fuera).
- `bash` **no está aislado**: corre con tus permisos de usuario. La protección es que te pregunta antes de cada comando. Aislarlo en un contenedor está en el roadmap.
- Ningún comando que ejecuta el harness (ni `bash` ni los tests) ve tus API keys ni el `GITHUB_TOKEN`: se quitan del entorno.
- La UI web solo escucha en `127.0.0.1` y rechaza conexiones WebSocket de otros orígenes: sin eso, cualquier web que visitaras podría pedirle al agente que ejecute comandos (*Cross-Site WebSocket Hijacking*).
- Nunca subas tu `.env` ni pegues tus API keys en chats, issues o capturas (`.env` ya está en `.gitignore`).
- Qué datos salen de tu máquina y a dónde van: [PRIVACY.md](PRIVACY.md). Reportar vulnerabilidades: [SECURITY.md](SECURITY.md).

## Licencia

[Apache 2.0](LICENSE): podés usarlo, modificarlo y distribuirlo, también con fines comerciales, citando el origen.
El agente (CLI y GitHub Action) es y seguirá siendo open source; las funciones para equipos que se agreguen
más adelante (historial, flaky, dashboard) serán un servicio aparte.
