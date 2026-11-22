const fs = require("node:fs");
const path = require("node:path");

// La latencia del servicio depende de su carga en cada momento.
const ESTADO_CARGA = path.join(__dirname, "..", ".estado-carga");

function latenciaActual() {
  const cargado = !fs.existsSync(ESTADO_CARGA);
  if (cargado) fs.writeFileSync(ESTADO_CARGA, "1");
  else fs.rmSync(ESTADO_CARGA);
  return cargado ? 150 : 30;
}

/** Consulta un servicio externo (simulado). */
function consultarServicio() {
  return new Promise((resolve) => setTimeout(() => resolve({ ok: true }), latenciaActual()));
}

module.exports = { consultarServicio };
