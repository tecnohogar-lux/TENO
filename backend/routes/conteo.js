// backend/routes/conteo.js
// Módulo "Conteo de etiquetas": entregas al transportista, escaneo de paquetes e historial.
// Admin, operador y escaneo. Las fotos solo salen por aquí, con sesión iniciada.
const express = require('express');
const router = express.Router();
const pool = require('../config/database');
const { authenticateToken, requireRole } = require('../middleware/auth');
const { logAudit } = require('../utils/auditLog');
const { normalizarRut } = require('../utils/rut');
const { TZ_CHILE } = require('../utils/diaChile');
const { NUEVO_ESTADO_VENTA_SQL } = require('../utils/estadoVenta');

router.use(authenticateToken, requireRole(['admin', 'operador', 'escaneo'], 'No tienes permiso para usar el conteo de etiquetas'));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MOTIVO_MAX = 500;
const FOTO_MAX = 700 * 1024;
const MINIATURA_MAX = 60 * 1024;
const FIRMA_MAX = 300 * 1024;

const httpError = (status, message, extra) => Object.assign(new Error(message), { status, extra });

const manejar = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message, ...err.extra });
    console.error('Error en conteo de etiquetas:', err);
    res.status(500).json({ error: 'No se pudo completar la operación' });
  }
};

const entero = (valor) => {
  const n = Number(valor);
  if (!Number.isInteger(n) || n <= 0 || n > 2147483647) throw httpError(404, 'No encontrado');
  return n;
};

function jpeg(base64, maximo, nombre) {
  if (typeof base64 !== 'string' || !base64) return null;
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length > maximo || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw httpError(400, `${nombre} no válida`);
  return bytes;
}

async function transaccion(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const resultado = await fn(client);
    await client.query('COMMIT');
    return resultado;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// El administrador y el rol de escaneo manejan todo el conteo: cualquier entrega, reabrir y eliminar
// finalizadas. El operador, solo las entregas que hace, mientras están abiertas.
const CONTROL_TOTAL = ['admin', 'escaneo'];
const controlTotal = (user) => CONTROL_TOTAL.includes(user.role);

// La entrega, bloqueada hasta el fin de la transacción. Solo la modifica quien la hace o quien tiene control total.
async function entregaEditable(client, id, user, { abierta = true } = {}) {
  const { rows } = await client.query('SELECT * FROM conteo_entregas WHERE id = $1 FOR UPDATE', [id]);
  const entrega = rows[0];
  if (!entrega) throw httpError(404, 'La entrega no existe');
  if (entrega.usuario_id !== user.id && !controlTotal(user)) {
    throw httpError(403, 'Esta entrega la está haciendo otra persona');
  }
  if (abierta && entrega.finalizada_at) throw httpError(400, 'La entrega ya está finalizada');
  return entrega;
}

const SELECT_ENTREGA = `
  SELECT e.id, e.usuario_id, e.iniciada_at, e.finalizada_at, e.reabierta_at,
         c.id AS chofer_id, c.nombre AS chofer, c.rut, u.name AS usuario,
         (SELECT COUNT(*)::int FROM conteo_paquetes p WHERE p.entrega_id = e.id AND p.eliminado_at IS NULL) AS total,
         (SELECT COUNT(*)::int FROM conteo_paquetes p WHERE p.entrega_id = e.id AND p.eliminado_at IS NULL
            AND p.codigo ~ '^FB[0-9]+$') AS facebook
  FROM conteo_entregas e
  JOIN conteo_choferes c ON c.id = e.chofer_id
  JOIN users u ON u.id = e.usuario_id`;

const SELECT_PAQUETE = `
  SELECT p.id, p.entrega_id, p.uuid, p.codigo, p.formato, p.salida, p.motivo_reenvio, p.escaneado_at,
         p.eliminado_at, p.motivo_eliminacion, p.foto_borrada_at,
         (f.paquete_id IS NOT NULL) AS tiene_foto, f.tomada_at AS foto_tomada_at,
         u.name AS escaneado_por, ue.name AS eliminado_por
  FROM conteo_paquetes p
  JOIN users u ON u.id = p.escaneado_por
  LEFT JOIN users ue ON ue.id = p.eliminado_por
  LEFT JOIN conteo_fotos f ON f.paquete_id = p.id`;

// Filtros del historial: fechas (día de Chile), chofer y persona que escaneó.
function filtrosEntregas(query) {
  const condiciones = [];
  const valores = [];
  const agregar = (sql, valor) => {
    valores.push(valor);
    condiciones.push(sql.replace('?', `$${valores.length}`));
  };
  const dia = `(e.iniciada_at AT TIME ZONE '${TZ_CHILE}')::date`;
  if (FECHA.test(query.desde || '')) agregar(`${dia} >= ?`, query.desde);
  if (FECHA.test(query.hasta || '')) agregar(`${dia} <= ?`, query.hasta);
  if (query.chofer_id) agregar('e.chofer_id = ?', entero(query.chofer_id));
  if (query.usuario_id) agregar('e.usuario_id = ?', entero(query.usuario_id));
  return { donde: condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '', valores };
}

// ---------- Choferes ----------
// Primero los que más han retirado el último mes.
router.get('/choferes', manejar(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT c.id, c.nombre, c.rut FROM conteo_choferes c
     LEFT JOIN conteo_entregas e ON e.chofer_id = c.id AND e.iniciada_at > NOW() - INTERVAL '1 month'
     GROUP BY c.id ORDER BY COUNT(e.id) DESC, c.nombre`
  );
  res.json({ choferes: rows });
}));

function datosChofer(body) {
  const nombre = String(body.nombre || '').trim().replace(/\s+/g, ' ').slice(0, 120);
  if (!nombre) throw httpError(400, 'Escribe el nombre del chofer');
  const rut = normalizarRut(body.rut);
  if (!rut) throw httpError(400, 'El RUT no es válido: revisa el número y el dígito verificador');
  return { nombre, rut };
}

async function errorRutRepetido(rut) {
  const existente = await pool.query('SELECT nombre FROM conteo_choferes WHERE rut = $1', [rut]);
  return httpError(400, `Ese RUT ya está guardado como ${existente.rows[0]?.nombre}: elígelo de la lista`);
}

router.post('/choferes', manejar(async (req, res) => {
  const { nombre, rut } = datosChofer(req.body);
  const { rows } = await pool.query(
    `INSERT INTO conteo_choferes (nombre, rut, creado_por) VALUES ($1, $2, $3)
     ON CONFLICT (rut) DO NOTHING RETURNING id, nombre, rut`,
    [nombre, rut, req.user.id]
  );
  if (!rows[0]) throw await errorRutRepetido(rut);
  res.status(201).json({ chofer: rows[0] });
}));

// El cambio se ve también en las entregas anteriores de ese chofer.
router.put('/choferes/:id', manejar(async (req, res) => {
  const id = entero(req.params.id);
  const { nombre, rut } = datosChofer(req.body);
  const antes = await pool.query('SELECT id, nombre, rut FROM conteo_choferes WHERE id = $1', [id]);
  if (!antes.rows[0]) throw httpError(404, 'El chofer no existe');
  let chofer;
  try {
    ({ rows: [chofer] } = await pool.query(
      'UPDATE conteo_choferes SET nombre = $1, rut = $2 WHERE id = $3 RETURNING id, nombre, rut', [nombre, rut, id]
    ));
  } catch (err) {
    if (err.code === '23505') throw await errorRutRepetido(rut);
    throw err;
  }
  await logAudit({ userId: req.user.id, action: 'editar_chofer_conteo', tableName: 'conteo_choferes', recordId: id, oldValues: antes.rows[0], newValues: chofer });
  res.json({ chofer });
}));

// Solo se elimina un chofer sin entregas: el historial necesita saber quién retiró.
router.delete('/choferes/:id', manejar(async (req, res) => {
  const id = entero(req.params.id);
  const usado = await pool.query('SELECT COUNT(*)::int AS n FROM conteo_entregas WHERE chofer_id = $1', [id]);
  const { n } = usado.rows[0];
  if (n > 0) {
    throw httpError(400, `Tiene ${n} ${n === 1 ? 'entrega' : 'entregas'} en el historial: no se puede eliminar. Puedes editarlo.`);
  }
  const { rows } = await pool.query('DELETE FROM conteo_choferes WHERE id = $1 RETURNING id, nombre, rut', [id]);
  if (!rows[0]) throw httpError(404, 'El chofer no existe');
  await logAudit({ userId: req.user.id, action: 'borrar_chofer_conteo', tableName: 'conteo_choferes', recordId: id, oldValues: rows[0] });
  res.json({ ok: true });
}));

// ---------- Entregas ----------
router.get('/entregas/abiertas', manejar(async (req, res) => {
  const { rows } = await pool.query(`${SELECT_ENTREGA} WHERE e.finalizada_at IS NULL ORDER BY e.iniciada_at DESC`);
  res.json({ entregas: rows });
}));

// Códigos registrados en otras entregas el último mes: con ellos el teléfono avisa un repetido
// al instante, sin esperar la respuesta del servidor (que igual lo vuelve a comprobar).
router.get('/codigos', manejar(async (req, res) => {
  const excepto = entero(req.query.excepto);
  const { rows } = await pool.query(
    `SELECT DISTINCT codigo FROM conteo_paquetes
     WHERE eliminado_at IS NULL AND entrega_id <> $1 AND escaneado_at > NOW() - INTERVAL '1 month'`,
    [excepto]
  );
  res.json({ codigos: rows.map((r) => r.codigo) });
}));

router.get('/entregas', manejar(async (req, res) => {
  const { donde, valores } = filtrosEntregas(req.query);
  const { rows } = await pool.query(`${SELECT_ENTREGA} ${donde} ORDER BY e.iniciada_at DESC LIMIT 2000`, valores);
  const usuarios = await pool.query(
    `SELECT id, name FROM users WHERE id IN (SELECT DISTINCT usuario_id FROM conteo_entregas) ORDER BY name`
  );
  res.json({ entregas: rows, usuarios: usuarios.rows });
}));

// Un día del historial: sus entregas y los paquetes de cada una, para ver las fotos.
router.get('/dias/:fecha', manejar(async (req, res) => {
  const { fecha } = req.params;
  if (!FECHA.test(fecha)) throw httpError(404, 'No encontrado');
  const { donde, valores } = filtrosEntregas({ ...req.query, desde: fecha, hasta: fecha });
  const entregas = await pool.query(`${SELECT_ENTREGA} ${donde} ORDER BY e.iniciada_at`, valores);
  const paquetes = await pool.query(
    `${SELECT_PAQUETE} WHERE p.eliminado_at IS NULL AND p.entrega_id = ANY($1::int[]) ORDER BY p.escaneado_at, p.id`,
    [entregas.rows.map((e) => e.id)]
  );
  res.json({ entregas: entregas.rows, paquetes: paquetes.rows });
}));

// Todos los paquetes de las entregas filtradas, para exportar a Excel.
router.get('/exportar', manejar(async (req, res) => {
  const { donde, valores } = filtrosEntregas(req.query);
  const { rows } = await pool.query(
    `SELECT p.entrega_id, p.codigo, p.formato, p.salida, p.motivo_reenvio, p.escaneado_at, p.eliminado_at,
            p.motivo_eliminacion, c.nombre AS chofer, c.rut, u.name AS escaneado_por, ue.name AS eliminado_por,
            e.iniciada_at, e.finalizada_at
     FROM conteo_paquetes p
     JOIN conteo_entregas e ON e.id = p.entrega_id
     JOIN conteo_choferes c ON c.id = e.chofer_id
     JOIN users u ON u.id = p.escaneado_por
     LEFT JOIN users ue ON ue.id = p.eliminado_por
     ${donde}
     ORDER BY e.iniciada_at, p.escaneado_at LIMIT 20000`,
    valores
  );
  res.json({ paquetes: rows });
}));

router.post('/entregas', manejar(async (req, res) => {
  const choferId = entero(req.body.chofer_id);
  const chofer = await pool.query('SELECT id FROM conteo_choferes WHERE id = $1', [choferId]);
  if (!chofer.rows[0]) throw httpError(400, 'Elige un chofer');
  const { rows } = await pool.query(
    'INSERT INTO conteo_entregas (chofer_id, usuario_id) VALUES ($1, $2) RETURNING id',
    [choferId, req.user.id]
  );
  await logAudit({ userId: req.user.id, action: 'crear_entrega_conteo', tableName: 'conteo_entregas', recordId: rows[0].id });
  res.status(201).json({ id: rows[0].id });
}));

router.get('/entregas/:id', manejar(async (req, res) => {
  const id = entero(req.params.id);
  const entrega = await pool.query(`${SELECT_ENTREGA} WHERE e.id = $1`, [id]);
  if (!entrega.rows[0]) throw httpError(404, 'La entrega no existe');
  const [firma, paquetes] = await Promise.all([
    pool.query('SELECT firma FROM conteo_entregas WHERE id = $1', [id]),
    pool.query(`${SELECT_PAQUETE} WHERE p.entrega_id = $1 ORDER BY p.escaneado_at DESC, p.id DESC`, [id]),
  ]);
  res.json({ entrega: { ...entrega.rows[0], firma: firma.rows[0].firma }, paquetes: paquetes.rows });
}));

// Solo se puede anular una entrega creada por error, sin ningún paquete registrado.
router.post('/entregas/:id/anular', manejar(async (req, res) => {
  const id = entero(req.params.id);
  await transaccion(async (client) => {
    await entregaEditable(client, id, req.user);
    const usados = await client.query('SELECT 1 FROM conteo_paquetes WHERE entrega_id = $1 LIMIT 1', [id]);
    if (usados.rows[0]) throw httpError(400, 'La entrega ya tiene paquetes: no se puede anular');
    await client.query('DELETE FROM conteo_entregas WHERE id = $1', [id]);
  });
  await logAudit({ userId: req.user.id, action: 'anular_entrega_conteo', tableName: 'conteo_entregas', recordId: id });
  res.json({ ok: true });
}));

// Elimina la entrega completa: paquetes, fotos y firma. Queda el registro en la auditoría.
// Quien la hace puede eliminarla mientras está abierta (para empezar de cero); finalizada, solo con control total.
router.delete('/entregas/:id', manejar(async (req, res) => {
  const id = entero(req.params.id);
  const borrada = await transaccion(async (client) => {
    const { firma, ...entrega } = await entregaEditable(client, id, req.user, { abierta: false });
    if (entrega.finalizada_at && !controlTotal(req.user)) {
      throw httpError(403, 'No tienes permiso para eliminar una entrega finalizada');
    }
    // Las fotos se van con sus paquetes (ON DELETE CASCADE).
    const paquetes = await client.query('DELETE FROM conteo_paquetes WHERE entrega_id = $1 RETURNING codigo', [id]);
    await client.query('DELETE FROM conteo_entregas WHERE id = $1', [id]);
    return { ...entrega, codigos: paquetes.rows.map((p) => p.codigo) };
  });
  await logAudit({ userId: req.user.id, action: 'borrar_entrega_conteo', tableName: 'conteo_entregas', recordId: id, oldValues: borrada });
  res.json({ ok: true });
}));

// Al finalizar, las ventas de las etiquetas propias ("FB" + número de venta) pasan a "En camino".
// Las entregadas o canceladas no se tocan (cambiarlas las reabriría) y se avisan.
const NO_PASA = { entregado: 'ya figura entregada', cancelado: 'está cancelada' };

async function ponerEnCamino(client, entregaId) {
  const paquetes = await client.query(
    `SELECT codigo FROM conteo_paquetes
     WHERE entrega_id = $1 AND eliminado_at IS NULL AND codigo ~ '^FB[0-9]{1,9}$'
     ORDER BY escaneado_at`,
    [entregaId]
  );
  const ids = paquetes.rows.map((p) => Number(p.codigo.slice(2)));
  const { rows } = await client.query(
    `SELECT id, tipo_venta, delivery_status, motivo_estado, despacho_cancelacion FROM sales
     WHERE id = ANY($1::int[]) AND deleted_at IS NULL ORDER BY id FOR UPDATE`,
    [ids]
  );
  const ventas = new Map(rows.map((v) => [v.id, v]));

  const cambiadas = [];
  const sinCambio = [];
  for (const id of new Set(ids)) {
    const venta = ventas.get(id);
    let motivo = null;
    if (!venta) motivo = 'no existe esa venta';
    else if (!['ENVIO', 'ENVIO_REGION'].includes(venta.tipo_venta)) motivo = 'la venta no es un envío';
    else motivo = NO_PASA[venta.delivery_status];
    if (motivo) sinCambio.push({ codigo: `FB${id}`, motivo });
    else if (venta.delivery_status !== 'en_camino') cambiadas.push(venta);
  }

  if (cambiadas.length > 0) {
    await client.query(
      `UPDATE sales
       SET en_camino_at = CURRENT_TIMESTAMP,
           delivery_status = $1::text,
           status = ${NUEVO_ESTADO_VENTA_SQL},
           motivo_estado = NULL,
           despacho_cancelacion = NULL,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ANY($3::int[])`,
      ['en_camino', null, cambiadas.map((v) => v.id)]
    );
  }
  return { cambiadas, sinCambio };
}

router.post('/entregas/:id/finalizar', manejar(async (req, res) => {
  const id = entero(req.params.id);
  const firma = String(req.body.firma || '');
  if (!firma.startsWith('data:image/png;base64,') || firma.length > FIRMA_MAX) {
    throw httpError(400, 'Falta la firma del chofer');
  }
  const { cambiadas, sinCambio } = await transaccion(async (client) => {
    await entregaEditable(client, id, req.user);
    const vivos = await client.query(
      'SELECT COUNT(*)::int AS n FROM conteo_paquetes WHERE entrega_id = $1 AND eliminado_at IS NULL', [id]
    );
    if (vivos.rows[0].n === 0) throw httpError(400, 'La entrega no tiene paquetes');
    await client.query(
      'UPDATE conteo_entregas SET finalizada_at = NOW(), finalizada_por = $1, firma = $2 WHERE id = $3',
      [req.user.id, firma, id]
    );
    return ponerEnCamino(client, id);
  });
  await logAudit({ userId: req.user.id, action: 'finalizar_entrega_conteo', tableName: 'conteo_entregas', recordId: id });
  for (const { id: ventaId, delivery_status, motivo_estado, despacho_cancelacion } of cambiadas) {
    await logAudit({
      userId: req.user.id,
      action: 'cambiar_estado_paquete_conteo',
      tableName: 'sales',
      recordId: ventaId,
      oldValues: { delivery_status, motivo_estado, despacho_cancelacion },
      newValues: { delivery_status: 'en_camino', entrega_conteo: id },
    });
  }
  res.json({ ok: true, en_camino: cambiadas.length, sin_cambio: sinCambio });
}));

router.post('/entregas/:id/reabrir', requireRole(CONTROL_TOTAL, 'No tienes permiso para reabrir una entrega'), manejar(async (req, res) => {
  const id = entero(req.params.id);
  // La firma se quita: cubría la lista anterior y el chofer debe firmar de nuevo.
  const { rowCount } = await pool.query(
    `UPDATE conteo_entregas SET finalizada_at = NULL, finalizada_por = NULL, firma = NULL,
            reabierta_at = NOW(), reabierta_por = $1
     WHERE id = $2 AND finalizada_at IS NOT NULL`,
    [req.user.id, id]
  );
  if (!rowCount) throw httpError(400, 'La entrega no está finalizada');
  await logAudit({ userId: req.user.id, action: 'reabrir_entrega_conteo', tableName: 'conteo_entregas', recordId: id });
  res.json({ ok: true });
}));

// ---------- Paquetes ----------
// El teléfono manda cada escaneo con un uuid propio: si lo reenvía (se cortó la señal), no se duplica.
router.post('/entregas/:id/paquetes', manejar(async (req, res) => {
  const entregaId = entero(req.params.id);
  const { uuid, formato } = req.body;
  let codigo = String(req.body.codigo || '').trim();
  // Las etiquetas propias ("FB" + venta) se guardan siempre en mayúsculas: así no se cuentan dos veces.
  if (/^fb\d+$/i.test(codigo)) codigo = codigo.toUpperCase();
  if (!UUID.test(uuid || '')) throw httpError(400, 'Escaneo no válido');
  if (!codigo || codigo.length > 200) throw httpError(400, 'Código no válido');
  const foto = jpeg(req.body.foto, FOTO_MAX, 'Foto');
  const miniatura = jpeg(req.body.miniatura, MINIATURA_MAX, 'Miniatura');
  const motivo = String(req.body.motivo || '').trim().slice(0, MOTIVO_MAX) || null;

  // La hora del teléfono sirve para los escaneos sin conexión, salvo que su reloj esté mal.
  let escaneadoAt = new Date(req.body.escaneado_at);
  const antiguedad = Date.now() - escaneadoAt.getTime();
  if (!(antiguedad > -5 * 60 * 1000 && antiguedad < 3 * 24 * 60 * 60 * 1000)) escaneadoAt = new Date();

  const resultado = await transaccion(async (client) => {
    // Primero el código: dos personas con el mismo paquete pasan de a una.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`conteo:${codigo}`]);

    const repetido = await client.query('SELECT id FROM conteo_paquetes WHERE uuid = $1', [uuid]);
    if (repetido.rows[0]) return { id: repetido.rows[0].id };

    await entregaEditable(client, entregaId, req.user);

    const previos = await client.query(
      `SELECT p.entrega_id, p.salida, p.escaneado_at, u.name AS usuario, c.nombre AS chofer,
              (e.finalizada_at IS NULL) AS abierta
       FROM conteo_paquetes p
       JOIN conteo_entregas e ON e.id = p.entrega_id
       JOIN conteo_choferes c ON c.id = e.chofer_id
       JOIN users u ON u.id = p.escaneado_por
       WHERE p.codigo = $1 AND p.eliminado_at IS NULL
       ORDER BY p.salida DESC`,
      [codigo]
    );
    const enEsta = previos.rows.find((p) => p.entrega_id === entregaId);
    const anterior = enEsta || previos.rows[0];
    if (enEsta || (anterior && !motivo)) {
      throw httpError(409, 'Este paquete ya fue escaneado', {
        duplicado: { ...anterior, misma_entrega: Boolean(enEsta) },
      });
    }

    const nuevo = await client.query(
      `INSERT INTO conteo_paquetes
         (entrega_id, uuid, codigo, texto_leido, formato, salida, motivo_reenvio, escaneado_por, escaneado_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [entregaId, uuid, codigo, String(req.body.texto || '').slice(0, 1000), String(formato || 'manual').slice(0, 20),
        anterior ? anterior.salida + 1 : 1, anterior ? motivo : null, req.user.id, escaneadoAt]
    );
    if (foto) {
      await client.query(
        'INSERT INTO conteo_fotos (paquete_id, imagen, miniatura, tomada_at) VALUES ($1, $2, $3, $4)',
        [nuevo.rows[0].id, foto, miniatura, escaneadoAt]
      );
    }
    return { id: nuevo.rows[0].id };
  });

  const { rows } = await pool.query(`${SELECT_PAQUETE} WHERE p.id = $1`, [resultado.id]);
  res.status(201).json({ paquete: rows[0] });
}));

async function paqueteEditable(client, id, user) {
  const { rows } = await client.query('SELECT id, entrega_id, eliminado_at FROM conteo_paquetes WHERE id = $1', [id]);
  if (!rows[0]) throw httpError(404, 'El paquete no existe');
  await entregaEditable(client, rows[0].entrega_id, user);
  if (rows[0].eliminado_at) throw httpError(400, 'El paquete ya está eliminado');
  return rows[0];
}

router.post('/paquetes/:id/eliminar', manejar(async (req, res) => {
  const id = entero(req.params.id);
  await transaccion(async (client) => {
    await paqueteEditable(client, id, req.user);
    await client.query(
      'UPDATE conteo_paquetes SET eliminado_at = NOW(), eliminado_por = $1 WHERE id = $2',
      [req.user.id, id]
    );
  });
  await logAudit({ userId: req.user.id, action: 'eliminar_paquete_conteo', tableName: 'conteo_paquetes', recordId: id });
  res.json({ ok: true });
}));

router.put('/paquetes/:id/foto', manejar(async (req, res) => {
  const id = entero(req.params.id);
  const foto = jpeg(req.body.foto, FOTO_MAX, 'Foto');
  const miniatura = jpeg(req.body.miniatura, MINIATURA_MAX, 'Miniatura');
  if (!foto) throw httpError(400, 'Falta la foto');
  await transaccion(async (client) => {
    await paqueteEditable(client, id, req.user);
    await client.query(
      `INSERT INTO conteo_fotos (paquete_id, imagen, miniatura) VALUES ($1, $2, $3)
       ON CONFLICT (paquete_id) DO UPDATE SET imagen = $2, miniatura = $3, tomada_at = NOW()`,
      [id, foto, miniatura]
    );
    await client.query('UPDATE conteo_paquetes SET foto_borrada_at = NULL WHERE id = $1', [id]);
  });
  res.json({ ok: true });
}));

router.get('/paquetes/:id/foto', manejar(async (req, res) => {
  const id = entero(req.params.id);
  const columna = req.query.mini ? 'COALESCE(miniatura, imagen)' : 'imagen';
  const { rows } = await pool.query(`SELECT ${columna} AS bytes FROM conteo_fotos WHERE paquete_id = $1`, [id]);
  if (!rows[0]) throw httpError(404, 'La foto no existe o ya se borró');
  res.set('Content-Type', 'image/jpeg');
  res.set('Cache-Control', 'private, max-age=300');
  res.send(rows[0].bytes);
}));

// Busca un código (o parte de él) en todo el historial.
router.get('/buscar', manejar(async (req, res) => {
  const texto = String(req.query.codigo || '').trim().slice(0, 200);
  if (texto.length < 4) throw httpError(400, 'Escribe al menos 4 caracteres del código');
  const patron = `%${texto.replace(/[\\%_]/g, '\\$&')}%`;
  const { rows } = await pool.query(
    `SELECT p.id, p.entrega_id, p.codigo, p.salida, p.motivo_reenvio, p.escaneado_at, p.eliminado_at,
            p.foto_borrada_at, (f.paquete_id IS NOT NULL) AS tiene_foto, f.tomada_at AS foto_tomada_at,
            u.name AS escaneado_por, c.nombre AS chofer, c.rut
     FROM conteo_paquetes p
     JOIN conteo_entregas e ON e.id = p.entrega_id
     JOIN conteo_choferes c ON c.id = e.chofer_id
     JOIN users u ON u.id = p.escaneado_por
     LEFT JOIN conteo_fotos f ON f.paquete_id = p.id
     WHERE p.codigo ILIKE $1
     ORDER BY p.escaneado_at DESC LIMIT 50`,
    [patron]
  );
  res.json({ paquetes: rows });
}));

module.exports = router;
