# Reglas de review

Qué mirar al revisar un PR de este repo (lo leen `/code-review` y las personas).
Sumá una regla solo cuando el mismo problema apareció en 2 PRs o más, y borrala si deja de servir.

## Siempre

- Secretos: nada de claves, tokens o `.env` en el diff. Las variables van en el proveedor (Vercel, Render, GitHub Secrets).
- Datos de terceros: no subir listas de clientes, prospectos ni datos personales.
- Un PR, un objetivo. Si mezcla cambios no relacionados, pedir que se parta.
- Si cambia comportamiento visible, tiene que haber un test o una captura en "Cómo lo probé".

## Tests

- Un test que falla no se saltea ni se borra para poner el CI en verde: se arregla el código o se explica en el PR.
- Los selectores de Playwright usan roles o textos visibles antes que clases CSS.

## Este repo

- SonarCloud en rojo bloquea el merge igual que un test que falla. Los fixtures rotos a propósito se excluyen en `.sonarcloud.properties`, no se ignoran a mano.
- Si cambia el comportamiento del agente, actualizar o sumar el eval correspondiente en `evals/`.
