# Privacidad: qué datos salen de tu máquina

**Resumen:** el harness corre en tu computadora o en tu CI. Lo único que sale es lo que se le manda
al proveedor de IA que vos elegís, con tu propia clave. QAdvanced no recibe ni guarda nada.

## Qué se envía y a quién

| Qué | A dónde va | Cuándo |
|---|---|---|
| Salida de los tests, contenido de los archivos que el agente lee, tu pedido | Al proveedor de IA que configuraste (Anthropic, Google Gemini, OpenRouter u Ollama) con **tu** API key | En cada llamada al modelo |
| El diagnóstico (causa, evidencia y arreglo) | Un comentario en tu pull request de GitHub | Solo con la GitHub Action y `comment: true` |
| Nada | Servidores de QAdvanced | Nunca: no hay telemetría ni servidor propio |

Con Ollama en tu propia máquina (`OLLAMA_BASE_URL=http://localhost:11434/v1`), **nada sale de tu computadora**.

## Qué queda guardado y dónde

En la carpeta `.harness/` del proyecto que analizás, en tu disco:

- **Transcripts** (`*.jsonl`): cada paso del agente, incluido el contenido de los archivos que leyó.
- **Conversaciones** de la UI y la CLI.

Esa carpeta no se sube sola a ningún lado. Si no querés versionarla, agregala a tu `.gitignore`.

## Lo que conviene revisar

- **Términos del proveedor de IA:** las capas gratuitas de algunos proveedores pueden usar lo que les mandás
  para mejorar sus modelos. Si tu código es confidencial, revisá los términos o usá un plan pago o Ollama local.
- **Quién ve los comentarios del PR:** cualquiera con acceso al repositorio. En un repo público, cualquiera.

## Lo que el harness hace para proteger tus datos

- Tus API keys y el `GITHUB_TOKEN` **nunca** llegan a los comandos que ejecuta (tus tests incluidos).
- En modo diagnóstico, el agente **solo lee**: no puede escribir archivos ni ejecutar otro comando que el de tus tests.
- Los comentarios en el PR neutralizan las menciones (`@usuario`) y tienen un tamaño máximo.

Detalles técnicos en [SECURITY.md](SECURITY.md).
