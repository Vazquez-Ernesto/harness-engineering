const chunk = require("lodash.chunk");

/** Divide los pedidos en lotes para procesarlos de a varios. */
function enLotes(pedidos, tam) {
  return chunk(pedidos, tam);
}

module.exports = { enLotes };
