const test = require("node:test");
const assert = require("node:assert/strict");
const { enLotes } = require("../src/lotes.js");

test("agrupa los pedidos en lotes de dos", () => {
  assert.deepEqual(enLotes([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});
