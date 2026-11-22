const test = require("node:test");
const assert = require("node:assert/strict");
const { crearUsuario } = require("../src/usuario.js");

test("un usuario nuevo está activo", () => {
  assert.equal(crearUsuario("Ada", "Lovelace").activo, true);
});

test("guarda el nombre y el apellido", () => {
  assert.equal(crearUsuario("Ada", "Lovelace").nombre, "Ada Lovelace");
});
