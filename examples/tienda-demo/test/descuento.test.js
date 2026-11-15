const test = require("node:test");
const assert = require("node:assert/strict");
const { precioConDescuento } = require("../src/descuento.js");

test("un 10 % de descuento sobre 100 deja 90", () => {
  assert.equal(precioConDescuento(100, 10), 90);
});

test("sin descuento el precio no cambia", () => {
  assert.equal(precioConDescuento(80, 0), 80);
});
