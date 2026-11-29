# Guía de 5 minutos: diagnóstico de tests en tus PRs

Al terminar, cada PR de tu repo corre los tests y, si fallan, un agente deja en el PR **la causa,
la evidencia (archivo y línea) y un arreglo propuesto**. El agente solo lee: no cambia tu código.

Funciona con proyectos **Node** (npm), **Java con Maven** y **Java con Gradle** en GitHub Actions.

## 1. Conseguí una clave de IA (1 minuto)

Creá una clave gratis de Gemini en https://aistudio.google.com/apikey.
Es tuya: el código de tu repo solo se manda a Google con esa clave ([qué datos salen](../PRIVACY.md)).

## 2. Guardala como secret (1 minuto)

En tu repo de GitHub: **Settings → Secrets and variables → Actions → New repository secret**

- **Name:** `GEMINI_API_KEY`
- **Secret:** tu clave

## 3. Generá el workflow (2 minutos)

**Opción A: con `harness init`.** Detecta si tu proyecto es Maven, Gradle o Node y arma el archivo.

```bash
git clone https://github.com/Vazquez-Ernesto/harness-engineering.git
cd harness-engineering
npm ci
node --import tsx src/cli.ts init --cwd ../mi-proyecto
```

En Windows (PowerShell) es igual, con la ruta de tu proyecto: `--cwd C:\ruta\a\mi-proyecto`.

Crea `.github/workflows/harness.yml` en tu proyecto. Opciones:

| Opción | Para qué |
|---|---|
| `--test "comando"` | Usar otro comando de tests (p. ej. `--test "npm run test:unit"`) |
| `--provider ollama` | Otro proveedor: `gemini` (por defecto), `ollama`, `openrouter`, `anthropic`. El secret cambia según el proveedor |
| `--force` | Reemplazar un workflow que ya existe |

**Opción B: a mano.** Copiá el ejemplo de [la documentación de la Action](github-action.md#uso) en
`.github/workflows/harness.yml` y ajustá `test-command`.

## 4. Probalo (1 minuto)

```bash
git add .github/workflows/harness.yml
git commit -m "CI: tests con diagnóstico"
git push
```

Abrí un PR. En unos minutos vas a ver un comentario del agente:

- **Tests en verde:** "Los tests pasan. Nada que diagnosticar."
- **Tests en rojo:** el diagnóstico con tipo de fallo (bug en el código, test incorrecto, flaky o entorno), causa, evidencia y arreglo.

## Si algo no anda

| Lo que ves | Qué hacer |
|---|---|
| "no hay API key", los tests corren sin diagnóstico | El secret no se llama exactamente `GEMINI_API_KEY`, o el PR viene de un fork (GitHub no les pasa secretos) |
| "gemini respondió 429" | Se agotó la cuota diaria de la capa gratis. Esperá o usá un plan pago |
| "gemini respondió 503" o "timeout" | Gemini está saturado. Volvé a correr el job en unos minutos |
| "gemini respondió 404" | El modelo no existe para tu clave. Elegí otro con el input `model` |
| No aparece el comentario | Revisá que el workflow tenga `pull-requests: write` en `permissions` |

¿Querés probar el agente sin instalar nada? Pegá la salida de tus tests en el
[chat del agente de QA](https://qadvanced.io/agente-qa/chat).
