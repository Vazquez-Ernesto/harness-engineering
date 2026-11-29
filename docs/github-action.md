# GitHub Action: diagnóstico de tests en cada PR

Cuando los tests de un PR fallan, la Action ejecuta `harness diagnose` y deja **un comentario**
en el PR con la causa, la evidencia, el tipo de fallo y el arreglo propuesto. El comentario se
actualiza en cada push (no se acumulan) y, cuando los tests vuelven a pasar, lo dice.

## Uso

La forma más rápida es `harness init`, que genera este archivo según tu proyecto: [guía de 5 minutos](quickstart.md).

```yaml
# .github/workflows/diagnostico.yml
name: Tests con diagnóstico

on: pull_request

permissions:
  contents: read
  pull-requests: write   # para comentar en el PR

jobs:
  test:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci

      - uses: Vazquez-Ernesto/harness-engineering@v1
        with:
          test-command: npm test
          provider: gemini
          api-key: ${{ secrets.GEMINI_API_KEY }}
```

Crea el secret `GEMINI_API_KEY` en *Settings → Secrets and variables → Actions* del repositorio
(clave gratis en https://aistudio.google.com/apikey).

**Versiones:** `@v1` recibe las mejoras y arreglos de la 1.x sin cambios que rompan tu workflow.
Para fijar una versión exacta, usa `@v1.0.0` o un commit.

## Inputs

| Input | Por defecto | Para qué |
|---|---|---|
| `test-command` | (obligatorio) | Comando que ejecuta los tests |
| `working-directory` | `.` | Carpeta del proyecto dentro del repo |
| `provider` | `gemini` | `gemini`, `ollama`, `openrouter` o `anthropic` |
| `model` | el del proveedor | Modelo concreto |
| `api-key` | | Clave del proveedor, **siempre desde un secret** |
| `ollama-base-url` | | Servidor Ollama propio |
| `comment` | `true` | Comentar en el PR |
| `fail-on-test-failure` | `true` | Hacer fallar el job si los tests fallan |
| `github-token` | `github.token` | Token para comentar |

**Outputs:** `status` (`passed`, `diagnosed`, `no_report`, o `not_diagnosed` si los tests fallan y no hay API key), `kind` (tipo de fallo) y `confidence`.

## Seguridad

Un PR trae código de otra persona, y ese código se ejecuta con los tests. La Action está pensada para ese escenario:

- **El agente solo lee.** Puede leer archivos y volver a ejecutar exactamente `test-command`. No puede escribir ni ejecutar otros comandos.
- **Los secretos no llegan a los tests.** El harness quita `OLLAMA_API_KEY`, `GITHUB_TOKEN` y el resto de claves del entorno de todo comando que ejecuta. Un test malicioso no puede robarlas.
- **El comentario se sanea.** El informe lo escribe un modelo que leyó código del PR: se neutralizan las menciones (`@usuario`) y se recorta el tamaño.
- **Sin inyección en el YAML.** Los inputs llegan como variables de entorno, nunca interpolados dentro de un script.
- **Usa `on: pull_request`, nunca `pull_request_target`.** El segundo ejecuta el código del PR con acceso a tus secretos.
- **PRs desde forks:** GitHub no les pasa secretos. La Action lo detecta y avisa: los tests se ejecutan igual (y el job falla si fallan), solo que sin diagnóstico.
- **Fija la versión** de la Action (`@v1`, `@v1.0.0` o un commit) en vez de `@main`, para que un cambio en este repo no cambie tu CI sin que lo sepas.

## Este repo la usa

El job `checks` de `.github/workflows/ci.yml` corre los tests unitarios **del propio harness** con esta Action y Gemini: si un PR rompe un test, el harness comenta en ese PR por qué. Para activarlo, crea el secret `GEMINI_API_KEY` (clave de https://aistudio.google.com/apikey) en *Settings → Secrets and variables → Actions*. El modelo por defecto es `gemini-4-hydrogen`. Para cambiarlo sin tocar el código, crea la variable `HARNESS_GEMINI_MODEL` en la pestaña *Variables* de esa misma página. El ID exacto de cada modelo aparece en AI Studio, en *Run settings*, debajo del nombre.

## Cómo se prueba

El job `action` de `.github/workflows/ci.yml` usa esta misma Action en un runner real, contra el
modelo falso de los E2E y sobre `examples/tienda-demo`, y comprueba sus outputs.
