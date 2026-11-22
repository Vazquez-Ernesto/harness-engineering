const test = require("node:test");
const assert = require("node:assert/strict");
const { consultarServicio } = require("../src/servicio.js");

test("el servicio responde en menos de 100 ms", async () => {
  const inicio = Date.now();
  const respuesta = await consultarServicio();
  const ms = Date.now() - inicio;
  assert.equal(respuesta.ok, true);
  assert.ok(ms < 100, `tardó ${ms} ms`);
});
