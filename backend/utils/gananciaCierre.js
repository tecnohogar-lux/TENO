// Ganancia de cada cierre de caja: precio de venta - costo - comisión del vendedor.
// Entran las mismas ventas que cuentan en la caja (tienda completada y envío prepagado, sin el precio del envío).
// Los productos sin costo (escritos a mano o sin costo cargado) no se pueden calcular: no se les inventa un
// costo, se dejan fuera de la ganancia y su monto se informa aparte en `sin_costo`.
const pool = require('../config/database');
const { agregarCostos } = require('./costosVenta');
const { cuentaEnCajaSql } = require('./cajaFiltros');
const { conCobroSql } = require('./sinCobro');

const r2 = (n) => Math.round(n * 100) / 100;

function lineasDe(v) {
  if (Array.isArray(v.items) && v.items.length > 0) return v.items;
  const cantidad = Number(v.quantity) || 1;
  return [{ quantity: cantidad, price: Number(v.precio_producto ?? v.total) / cantidad }];
}

// `costosLineas`: costo unitario de cada línea (de agregarCostos), usado si la venta no guardó su costo.
function gananciaDeVenta(venta, costosLineas) {
  const guardado = Number(venta.costo_total);
  let vendido = 0;
  let costo = 0;
  let sinCosto = 0;
  lineasDe(venta).forEach((l, i) => {
    const monto = Number(l.price) * Number(l.quantity);
    const unitario = Number(costosLineas[i]);
    if (guardado > 0) vendido += monto;
    else if (unitario > 0) {
      vendido += monto;
      costo += unitario * Number(l.quantity);
    } else sinCosto += monto;
  });
  if (guardado > 0) costo = guardado;
  // La comisión solo se resta si la venta tiene algún producto que entra en la ganancia.
  const comision = vendido > 0 ? Number(venta.comision) || 0 : 0;
  return { vendido, costo, comision, sinCosto };
}

// Map(id de cierre => { monto, vendido, costo, comision, sin_costo }) para los cierres ya cerrados indicados.
async function gananciasDeCierres(cierreIds) {
  const suma = new Map(cierreIds.map((id) => [id, { vendido: 0, costo: 0, comision: 0, sin_costo: 0 }]));
  if (cierreIds.length === 0) return suma;

  const { rows } = await pool.query(
    `SELECT cc.id AS cierre_id, s.items, s.quantity, s.total, s.precio_producto, s.comision, s.costo_total,
            s.product_name, s.product_id, s.price_type
     FROM cierre_caja cc
     JOIN sales s ON s.created_at >= cc.opened_at AND s.created_at <= cc.closed_at
     WHERE cc.id = ANY($1::int[]) AND s.deleted_at IS NULL AND s.tipo_venta NOT IN ('ENVIO', 'ENVIO_REGION')
       AND ${conCobroSql('s.')} AND ${cuentaEnCajaSql('s.')}`,
    [cierreIds]
  );
  const conCostos = await agregarCostos(rows);
  rows.forEach((venta, i) => {
    const g = gananciaDeVenta(venta, conCostos[i].costos_lineas);
    const t = suma.get(venta.cierre_id);
    t.vendido += g.vendido;
    t.costo += g.costo;
    t.comision += g.comision;
    t.sin_costo += g.sinCosto;
  });

  for (const [id, t] of suma) {
    suma.set(id, {
      monto: r2(t.vendido - t.costo - t.comision),
      vendido: r2(t.vendido), costo: r2(t.costo), comision: r2(t.comision), sin_costo: r2(t.sin_costo),
    });
  }
  return suma;
}

module.exports = { gananciaDeVenta, gananciasDeCierres };
