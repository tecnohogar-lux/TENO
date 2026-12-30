// Estado de la venta al cambiar el estado de su paquete.
// Parámetros de la consulta: $1 = estado del paquete, $2 = estado de venta que se fuerza (o null).
const NUEVO_ESTADO_VENTA_SQL = `COALESCE($2::text, CASE
  WHEN $1::text = 'cancelado' AND status = 'completado' THEN 'cancelado'
  WHEN $1::text NOT IN ('entregado', 'cancelado') AND (status = 'completado' OR (status = 'cancelado' AND delivery_status = 'cancelado')) THEN 'pendiente'
  ELSE status END)`;

module.exports = { NUEVO_ESTADO_VENTA_SQL };
