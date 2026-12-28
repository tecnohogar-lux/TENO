// Las fotos del conteo de etiquetas se borran solas al mes de tomadas; el resto del registro queda.
const pool = require('../config/database');

const CADA_MS = 6 * 60 * 60 * 1000;

async function borrarFotosVencidas() {
  const { rowCount } = await pool.query(
    `WITH borradas AS (
       DELETE FROM conteo_fotos WHERE tomada_at < NOW() - INTERVAL '1 month' RETURNING paquete_id
     )
     UPDATE conteo_paquetes SET foto_borrada_at = NOW() WHERE id IN (SELECT paquete_id FROM borradas)`
  );
  return rowCount;
}

function programarLimpieza() {
  const correr = () => borrarFotosVencidas()
    .then((n) => { if (n > 0) console.log(`Conteo de etiquetas: ${n} fotos de más de un mes borradas`); })
    // 42P01: las tablas todavía no existen (falta la migración 043).
    .catch((err) => { if (err.code !== '42P01') console.error('Error al borrar fotos vencidas:', err.message); });
  correr();
  setInterval(correr, CADA_MS).unref();
}

module.exports = { borrarFotosVencidas, programarLimpieza };
