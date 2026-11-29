# Producto: agente de QA

## Posicionamiento

**Para** equipos de desarrollo y QA que pierden horas investigando tests en rojo,
**harness** es un agente que diagnostica por qué fallan los tests: encuentra la causa,
muestra la evidencia (archivo y línea), clasifica el fallo y propone el arreglo.

- **Local y en CI.** Corre en la máquina del cliente y en su pipeline. El código nunca sale de su empresa.
- **Trae tu propio modelo (BYOK).** El cliente usa su API key u Ollama local. Para nosotros, cero coste de inferencia.
- **Seguro por diseño.** En modo diagnóstico solo lee y re-ejecuta el comando de tests; no puede escribir ni ejecutar otra cosa.

## Por qué QA y no un agente de código genérico

Un agente genérico compite con productos gratuitos o muy pulidos (Claude Code, Cursor, Codex).
Diagnosticar tests es un problema concreto, medible ("acierta el X %") y que conocemos por
experiencia: tests flaky, fallos de entorno, tests desactualizados, bugs reales.

## Ruta hasta poder vender

| Fase | Qué | Estado |
|---|---|---|
| 1. Función estrella | `harness diagnose`: corre los tests y, si fallan, investiga en solo lectura y entrega un informe | ✅ |
| 2. Evals | Repos con bugs sembrados de cada tipo; % de diagnósticos correctos, pasos y coste por modelo | ✅ Framework y 7 casos. Falta medir con modelos reales |
| 3. CI | GitHub Action que comenta el diagnóstico en el PR cuando los tests fallan | ✅ Ver [github-action.md](github-action.md) |
| 4. Flaky | Re-ejecución, clasificación e historial de tests inestables | |
| 5. Comercial | Paquete instalable, licencias, landing, precios, documentación | |

## Cómo se medirá

- **Precisión del diagnóstico:** % de casos donde el tipo de fallo y la causa coinciden con el bug sembrado.
- **Coste por diagnóstico:** tokens y USD por caso, por modelo.
- **Tiempo:** segundos desde el fallo hasta el informe.

Las evals (fase 2) son a la vez la red de seguridad para mejorar el agente sin empeorarlo
y el argumento de venta con números reales.

## Pendiente de decidir (antes de la fase 5)

- **Licencia:** ✅ decidido: open-core. El agente (CLI + Action) es open source con [Apache 2.0](../LICENSE); las funciones para equipos serán un servicio pago aparte.
- **Precio:** por desarrollador o por repositorio; plan gratuito para uso individual.
- **Términos:** revisar los términos de uso comercial de cada proveedor de modelos.
