/**
 * Aplica un descuento a un precio.
 * @param {number} precio Precio original.
 * @param {number} porcentaje Descuento en porcentaje (10 = 10 %).
 */
function precioConDescuento(precio, porcentaje) {
  return precio - precio * porcentaje;
}

module.exports = { precioConDescuento };
