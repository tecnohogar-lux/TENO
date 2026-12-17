// Consolidado mensual de ventas, separado en dos canales:
//  - caja: tienda (incluye retiros en tienda) y envío prepagado, las ventas que pasan por Caja y cuentan en sus cierres.
//  - envios: Delivery Santiago y Envíos a regiones, una vez entregados (venta completada).
// El mes es el de la fecha de la venta, en hora de Chile. Las ventas canceladas, eliminadas y los envíos sin cobro no cuentan.
// Monto vendido = productos (sin el valor del envío). Ganancia = vendido - costo - comisión, solo con los productos
// que tienen costo: los demás se informan aparte en `sin_costo` (no se les inventa un costo).
const pool = require('../config/database');
const { agregarCostos } = require('./costosVenta');
const { gananciaDeVenta } = require('./gananciaCierre');
const { cuentaEnCajaSql } = require('./cajaFiltros');
const { conCobroSql } = require('./sinCobro');
const { TZ_CHILE } = require('./diaChile');

const r2 = (n) => Math.round(n * 100) / 100;
const MES_SQL = `to_char((s.created_at AT TIME ZONE current_setting('TimeZone')) AT TIME ZONE '${TZ_CHILE}', 'YYYY-MM')`;

const vacio = () => ({ ventas: 0, monto: 0, costo: 0, comision: 0, vendido_con_costo: 0, sin_costo: 0 });
function sumar(t, g, venta) {
  t.ventas += 1;
  t.monto += g.vendido + g.sinCosto;
  t.costo += g.costo;
  t.comision += Number(venta.comision) || 0;
  t.vendido_con_costo += g.vendido;
  t.comision_con_costo = (t.comision_con_costo || 0) + g.comision;
  t.sin_costo += g.sinCosto;
}
function cerrar(t) {
  return {
    ventas: t.ventas,
    monto: r2(t.monto),
    costo: r2(t.costo),
    comision: r2(t.comision),
    ganancia: r2(t.vendido_con_costo - t.costo - (t.comision_con_costo || 0)),
    sin_costo: r2(t.sin_costo),
  };
}

// Años en los que hay ventas (para el selector), más recientes primero.
async function aniosConVentas() {
  const r = await pool.query(
    `SELECT DISTINCT substr(${MES_SQL}, 1, 4)::int AS anio FROM sales s WHERE s.deleted_at IS NULL ORDER BY anio DESC`
  );
  return r.rows.map((x) => x.anio);
}

async function consolidadoDelAnio(anio) {
  const { rows } = await pool.query(
    `SELECT ${MES_SQL} AS mes, s.tipo_venta, s.items, s.quantity, s.total, s.precio_producto, s.comision, s.costo_total,
            s.product_name, s.product_id, s.price_type
     FROM sales s
     WHERE s.deleted_at IS NULL AND ${conCobroSql('s.')}
       AND ${MES_SQL} LIKE $1
       AND (
         (s.tipo_venta IN ('TIENDA', 'ENVIO_PREPAGADO') AND ${cuentaEnCajaSql('s.')})
         OR (s.tipo_venta IN ('ENVIO', 'ENVIO_REGION') AND s.status = 'completado' AND COALESCE(s.delivery_status, '') <> 'cancelado')
       )`,
    [`${anio}-%`]
  );
  const conCostos = await agregarCostos(rows);

  const meses = new Map();
  const anual = { caja: vacio(), envios: vacio(), total: vacio() };
  rows.forEach((venta, i) => {
    const canal = venta.tipo_venta === 'TIENDA' || venta.tipo_venta === 'ENVIO_PREPAGADO' ? 'caja' : 'envios';
    const g = gananciaDeVenta(venta, conCostos[i].costos_lineas);
    if (!meses.has(venta.mes)) meses.set(venta.mes, { caja: vacio(), envios: vacio(), total: vacio() });
    for (const acum of [meses.get(venta.mes), anual]) {
      sumar(acum[canal], g, venta);
      sumar(acum.total, g, venta);
    }
  });

  const formato = (m) => ({ caja: cerrar(m.caja), envios: cerrar(m.envios), total: cerrar(m.total) });
  return {
    anio: Number(anio),
    meses: [...meses.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([mes, m]) => ({ mes, ...formato(m) })),
    total_anual: formato(anual),
  };
}

module.exports = { aniosConVentas, consolidadoDelAnio };
