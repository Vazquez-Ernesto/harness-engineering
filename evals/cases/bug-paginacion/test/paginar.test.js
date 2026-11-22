const test = require("node:test");
const assert = require("node:assert/strict");
const { paginar } = require("../src/paginar.js");

const numeros = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

test("la página 1 tiene los tres primeros", () => {
  assert.deepEqual(paginar(numeros, 1, 3), [1, 2, 3]);
});

test("la página 2 sigue donde terminó la 1", () => {
  assert.deepEqual(paginar(numeros, 2, 3), [4, 5, 6]);
});
