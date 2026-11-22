const test = require("node:test");
const assert = require("node:assert/strict");
const { esPar } = require("../src/numeros.js");

test("reconoce números pares", () => {
  assert.equal(esPar(4), true);
  assert.equal(esPar(0), true);
});

test("reconoce números impares", () => {
  assert.equal(esPar(3), false);
  assert.equal(esPar(7), true);
});
