/**
 * Aplica un descuento a un precio.
 * @param {number} precio Precio original.
 * @param {number} porcentaje Descuento en porcentaje (10 = 10 %).
 */
function precioConDescuento(precio, porcentaje) {
  // BUG SEMBRADO para la demo: trata el porcentaje como fracción (0.1) en vez de como 10.
  return precio - precio * porcentaje;
}

module.exports = { precioConDescuento };
