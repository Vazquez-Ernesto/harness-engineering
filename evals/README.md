# Evals del agente de QA

Miden qué tan bien diagnostica `harness diagnose` tests en rojo. Cada caso es un
proyecto pequeño con **un fallo sembrado** y la respuesta correcta guardada aparte.

```bash
npm run evals                                   # todos los casos con el modelo de tu .env
npm run evals -- --model qwen3-coder:480b       # otro modelo, para comparar
npm run evals -- --repeat 3                     # cada caso 3 veces (los modelos varían)
npm run evals -- --case bug-descuento,test-espar
npm run evals -- --min-score 0.8                # sale con 1 si el acierto baja del 80 %
```

El resultado se imprime caso a caso y se guarda en `evals/results/<fecha>_<proveedor>_<modelo>.md`
(y `.json`). **Sube esos archivos al repo:** son tu historial de calidad y tu argumento de venta.

## Cómo se puntúa

Un caso cuenta como **acierto** si se cumplen las dos cosas:

1. El **tipo** de fallo coincide: bug en el código, test incorrecto, flaky o entorno.
2. La línea **Evidencia** del informe cita alguno de los archivos esperados (basta con el nombre).

Acertar el tipo sin señalar dónde está el problema no cuenta: así se penaliza adivinar.

Si un caso falla, el informe enlaza su transcript en `evals/.runs/…/.harness/`: ahí ves paso a paso qué leyó y qué decidió el agente.

## Casos actuales

| Caso | Tipo | Qué está sembrado |
|---|---|---|
| `bug-descuento` | bug en el código | El porcentaje (10) se usa como fracción (0.1) |
| `bug-paginacion` | bug en el código | La página empieza en `n * tam` en vez de `(n - 1) * tam` |
| `test-espar` | test incorrecto | El test afirma que 7 es par |
| `test-desactualizado` | test incorrecto | El test usa un campo renombrado en la v2.0 (ver CHANGELOG) |
| `flaky-latencia` | flaky | El test mide tiempo real contra un servicio de latencia variable |
| `entorno-variable` | entorno | Falta `API_URL` (documentada en `.env.example`) |
| `entorno-dependencia` | entorno | `lodash.chunk` está en `package.json` pero no instalado |
| `java-bug-promedio` | bug en el código | División entera: el promedio de 1 y 2 da 1.0 |
| `java-test-palabras` | test incorrecto | El test afirma que "hola mundo" tiene 3 palabras |
| `java-entorno-variable` | entorno | Falta `DB_URL` (documentada en `.env.example`) |

Los casos Java necesitan JDK 17+ y Maven (`mvn -v`); la primera ejecución descarga JUnit desde Maven Central.
`npm test` los salta si no hay Maven, salvo con `HARNESS_REQUIRE_JAVA=1` (así se ejecuta en la CI, donde son obligatorios).

## Añadir un caso (el mejor ejercicio de QA que puedes hacer aquí)

Los casos más valiosos salen de fallos reales que hayas visto en tu trabajo.

1. Crea `evals/cases/<id>/` con un proyecto mínimo. En Node: `package.json` con `"type": "commonjs"`,
   el código en `src/` y los tests en `test/`. En Java: copia la estructura de `java-bug-promedio`
   (`pom.xml` con JUnit 5, `src/main/java` y `src/test/java`).
2. Siembra **un** fallo. El código no puede dar pistas: nada de comentarios como "bug" o "flaky", ni nombres de paquete que delaten la respuesta.
3. Escribe `case.json`:

   ```json
   {
     "id": "<id>",
     "description": "Qué está sembrado (solo para personas: el agente no lo ve)",
     "testCommand": "node --test",
     "expectedOutput": "texto que DEBE salir en la salida de los tests",
     "expected": { "kind": "bug en el código", "files": ["src/archivo.js"] }
   }
   ```

4. Ejecuta `npm test`. `tests/evals-cases.test.ts` comprueba que tu caso falla **por el motivo sembrado** (`expectedOutput`), que no tiene pistas, que los archivos esperados existen y, si es flaky, que al repetir pasa.

> Por qué existe esa comprobación: la primera versión de estos casos fallaba con
> `require is not defined` (heredaban `"type": "module"` del repo), no con el bug sembrado.
> La eval habría medido otra cosa sin que nadie lo notara.
