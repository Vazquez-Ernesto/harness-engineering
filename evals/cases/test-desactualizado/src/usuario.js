/**
 * Crea un usuario a partir de su nombre y apellido.
 * @returns {{ nombreCompleto: string, activo: boolean }}
 */
function crearUsuario(nombre, apellido) {
  return { nombreCompleto: `${nombre} ${apellido}`, activo: true };
}

module.exports = { crearUsuario };
