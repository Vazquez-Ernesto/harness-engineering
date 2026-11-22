const test = require("node:test");
const assert = require("node:assert/strict");
const { urlApi } = require("../src/config.js");

test("la URL de la API usa https", () => {
  assert.ok(urlApi().startsWith("https://"));
});
