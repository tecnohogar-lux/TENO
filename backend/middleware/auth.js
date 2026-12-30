// Middleware de autenticación
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const pool = require('../config/database');

// Las sesiones del rol de escaneo no vencen, así que llevan una huella de la contraseña:
// al cambiarla en Usuarios se cierran en todos los teléfonos (por ejemplo, si se pierde uno).
const huellaClave = (hash) => crypto.createHmac('sha256', process.env.JWT_SECRET)
  .update(String(hash)).digest('base64url').slice(0, 16);

// El rol y el estado de la cuenta se leen de la base (con una caché corta) y no solo del token:
// así un usuario desactivado o con el rol cambiado pierde el acceso enseguida, sin esperar a que
// venza su token. Se invalida al editar/desactivar/eliminar usuarios.
const CACHE_MS = 15000;
const userCache = new Map();

function invalidateUserCache(id) {
  if (id === undefined) userCache.clear();
  else userCache.delete(Number(id));
}

async function loadActiveUser(id) {
  const cached = userCache.get(id);
  if (cached && cached.expires > Date.now()) return cached.user;

  const result = await pool.query('SELECT id, name, role, is_active, password FROM users WHERE id = $1', [id]);
  const fila = result.rows[0];
  const user = fila && fila.is_active
    ? { id: fila.id, name: fila.name, role: fila.role, huella: huellaClave(fila.password) }
    : null;
  userCache.set(id, { user, expires: Date.now() + CACHE_MS });
  return user;
}

// El rol de escaneo solo usa el conteo de etiquetas. El resto se cierra aquí para todas las rutas,
// incluidas las que se agreguen después. Sus preferencias y leer la configuración (de ahí salen los
// avisos de actualización) los necesita la app para funcionar.
const permitidoEscaneo = (req) => ['/api/conteo', '/api/preferences'].includes(req.baseUrl)
  || (req.baseUrl === '/api/settings' && req.method === 'GET');

const authenticateToken = (req, res, next) => {
  // Obtener token del header
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Token no proporcionado' });
  }

  // Verificar token. Un token inválido o vencido responde 401 para que el frontend cierre la sesión.
  jwt.verify(token, process.env.JWT_SECRET, async (err, decoded) => {
    if (err) {
      return res.status(401).json({ error: 'Sesión vencida o inválida' });
    }
    try {
      const activeUser = await loadActiveUser(decoded.id);
      if (!activeUser) {
        return res.status(401).json({ error: 'Tu cuenta ya no está activa' });
      }
      // Una sesión sin vencimiento solo sirve mientras siga siendo de escaneo y con la misma contraseña.
      if (decoded.sinVencimiento && (activeUser.role !== 'escaneo' || decoded.clave !== activeUser.huella)) {
        return res.status(401).json({ error: 'Cambió tu usuario o tu contraseña. Ingresa de nuevo.' });
      }
      req.user = { ...decoded, role: activeUser.role, name: activeUser.name };
      if (activeUser.role === 'escaneo' && !permitidoEscaneo(req)) {
        return res.status(403).json({ error: 'Tu usuario solo puede usar el conteo de etiquetas' });
      }
      next();
    } catch (dbErr) {
      next(dbErr);
    }
  });
};

// Middleware factory: exige que req.user.role esté en la lista dada.
// Uso: requireRole(['admin', 'operador'], 'Mensaje de error opcional')
const requireRole = (roles, message = 'No tienes permiso para realizar esta acción') => (req, res, next) => {
  if (!roles.includes(req.user.role)) {
    return res.status(403).json({ error: message });
  }
  next();
};

module.exports = { authenticateToken, requireRole, invalidateUserCache, huellaClave };
