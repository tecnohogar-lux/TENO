// backend/routes/consolidado.js
// Consolidado mensual de ventas (monto, costo, comisión y ganancia) por canal. Usa los costos: solo admin y operador.
const express = require('express');
const router = express.Router();
const { authenticateToken, requireRole } = require('../middleware/auth');
const { aniosConVentas, consolidadoDelAnio } = require('../utils/consolidadoMensual');

router.get('/', authenticateToken, requireRole(['admin', 'operador'], 'No tienes permiso para ver el consolidado mensual'), async (req, res) => {
  try {
    const anios = await aniosConVentas();
    const pedido = parseInt(req.query.anio, 10);
    const anio = anios.includes(pedido) ? pedido : (anios[0] || new Date().getFullYear());
    res.json({ anios, ...(await consolidadoDelAnio(anio)) });
  } catch (err) {
    console.error('Error al calcular el consolidado mensual:', err);
    res.status(500).json({ error: 'Error al calcular el consolidado mensual' });
  }
});

module.exports = router;
