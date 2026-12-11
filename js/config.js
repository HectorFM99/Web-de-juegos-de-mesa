/* global module */
// Dirección de la API, según dónde se abra la web:
//  - En local (Live Server o Docker) el backend escucha en el puerto 3000.
//  - Publicada en GitHub Pages, se usa el servicio desplegado en Render.
// Si cambias el nombre del servicio en Render, actualiza PRODUCTION_API_URL
// y el connect-src de la CSP en nginx.conf.
const LOCAL_API_URL = 'http://localhost:3000';
const PRODUCTION_API_URL = 'https://web-de-juegos-de-mesa.onrender.com';
const LOCAL_HOSTNAMES = ['localhost', '127.0.0.1', ''];

function resolveApiBase(hostname) {
  return LOCAL_HOSTNAMES.includes(hostname) ? LOCAL_API_URL : PRODUCTION_API_URL;
}

// Los demás scripts leen window.SOBREMESA_API_URL (este archivo se carga antes que ellos).
if (typeof window !== 'undefined') {
  window.SOBREMESA_API_URL = resolveApiBase(window.location?.hostname || '');
}

// Exportable para tests (Node) sin afectar la carga como <script> en el navegador.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { resolveApiBase, LOCAL_API_URL, PRODUCTION_API_URL, LOCAL_HOSTNAMES };
}
