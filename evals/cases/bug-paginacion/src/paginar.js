/**
 * Devuelve una página de una lista.
 * @param {unknown[]} items Lista completa.
 * @param {number} n Número de página, empezando en 1.
 * @param {number} tam Elementos por página.
 */
function paginar(items, n, tam) {
  const inicio = n * tam;
  return items.slice(inicio, inicio + tam);
}

module.exports = { paginar };
