/** URL base de la API, leída del entorno. */
function urlApi() {
  const url = process.env.API_URL;
  if (!url) throw new Error("Falta la variable de entorno API_URL");
  return url;
}

module.exports = { urlApi };
