# tienda-demo

Proyecto mínimo con un **bug sembrado** para enseñar y probar `harness diagnose`:
`precioConDescuento(100, 10)` debería dar `90`, pero el código trata el porcentaje
como una fracción y devuelve `-900`.

```bash
# desde la raíz del repo del harness
npm run dev -- diagnose --cwd examples/tienda-demo --test "npm test"
```

No lo arregles: la gracia es que el agente lo encuentre. Los tests E2E lo usan.
