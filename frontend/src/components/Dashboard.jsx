import { Link } from 'react-router-dom';
import useIsMobile from '../hooks/useIsMobile';
import Badge from './Badge';
import SalesTrendChart from './SalesTrendChart';
import { formatCurrency, formatDate } from '../utils/format';
import { SALE_STATUS_LABELS, DELIVERY_STATUS_LABELS, saleStatusLabel, deliveryStatusLabel, isSinCobro } from '../utils/labels';

// Cifra secundaria del panel "Hoy": etiqueta chica arriba, número abajo, con una línea fina sobre cada una.
function Cifra({ etiqueta, valor }) {
  return (
    <div className="tablero-cifra">
      <dt>{etiqueta}</dt>
      <dd>{valor}</dd>
    </div>
  );
}

// Panel principal: el monto generado hoy es la cifra más grande de la pantalla; a su lado, la comparación con el
// período anterior; debajo, de dónde salió el dinero y el resto de las cifras del día.
function PanelHoy({ ventasHoy, comparacion, children }) {
  const d = ventasHoy.desglose;
  return (
    <section className="tablero-panel tablero-hoy">
      <div className="tablero-hoy__cabeza">
        <div>
          <h2 className="tablero-hoy__etiqueta">Monto generado hoy</h2>
          <p className="tablero-hoy__monto">{formatCurrency(ventasHoy.total)}</p>
          {d && (
            <dl className="tablero-desglose">
              <div><dt>Caja</dt><dd>{formatCurrency(d.caja)}</dd></div>
              <div><dt>Ingresos</dt><dd>{formatCurrency(d.ingresos)}</dd></div>
              <div><dt>Entregas</dt><dd>{formatCurrency(d.entregas)}</dd></div>
            </dl>
          )}
        </div>
        {comparacion}
      </div>
      <dl className="tablero-cifras">{children}</dl>
    </section>
  );
}

function PanelComparacion({ comparison, period, onPeriodChange }) {
  if (!comparison) return null;
  const actual = comparison.semana_actual.total;
  const anterior = comparison.semana_anterior.total;
  const pct = Number(comparison.variacion_pct) || 0;
  const sinVentas = actual === 0 && anterior === 0;
  const estado = sinVentas ? 'igual' : pct > 0 ? 'sube' : pct < 0 ? 'baja' : 'igual';
  const label = period === 'month' ? 'mes anterior' : 'semana anterior';
  return (
    <div className="tablero-comparacion">
      <div className="tablero-panel__cab">
        <h2 className="tablero-panel__titulo">Ventas vs. {label}</h2>
        {onPeriodChange && (
          <div className="segmentado segmentado--chico" role="group" aria-label="Período de comparación">
            <button type="button" aria-pressed={period === 'week'} onClick={() => onPeriodChange('week')}>Semana</button>
            <button type="button" aria-pressed={period === 'month'} onClick={() => onPeriodChange('month')}>Mes</button>
          </div>
        )}
      </div>
      <p className="tablero-comparacion__valor">{formatCurrency(actual)}</p>
      <p className={`tablero-comparacion__delta ${estado}`}>
        {sinVentas
          ? 'Sin ventas en el período'
          : (
            <>
              <span aria-hidden="true">{estado === 'sube' ? '▲' : estado === 'baja' ? '▼' : '•'}</span> {pct > 0 ? '+' : ''}{pct}% <small>vs {formatCurrency(anterior)}</small>
            </>
          )}
      </p>
    </div>
  );
}

function PanelPos({ ventasPos }) {
  return (
    <section className="tablero-panel tablero-c4">
      <h2 className="tablero-panel__titulo" style={{ marginBottom: 6 }}>Ventas POS (tienda)</h2>
      <dl className="tablero-cifras">
        <Cifra etiqueta="Ventas hoy" valor={ventasPos.cantidad} />
        <Cifra etiqueta="Monto generado hoy" valor={formatCurrency(ventasPos.total)} />
      </dl>
    </section>
  );
}

// Solo estados reales del paquete: "solo envío", "solo entrega" y "cambio de producto" son tipos de envío y
// nunca son un estado (aparecían siempre en cero y sin nombre).
function PanelEstados({ rows }) {
  const estados = rows.filter((e) => DELIVERY_STATUS_LABELS[e.estado]);
  const conEnvios = estados.filter((e) => e.cantidad > 0);
  return (
    <section className="tablero-panel tablero-c8">
      <h2 className="tablero-panel__titulo" style={{ marginBottom: 12 }}>Envíos por estado</h2>
      {conEnvios.length > 0 && (
        <div className="tablero-barra" role="img" aria-label="Distribución de los envíos por estado">
          {conEnvios.map((e) => (
            <span key={e.estado} style={{ flexGrow: e.cantidad, background: DELIVERY_STATUS_LABELS[e.estado].color }} title={`${deliveryStatusLabel(e.estado)}: ${e.cantidad}`} />
          ))}
        </div>
      )}
      <ul className="tablero-estados">
        {estados.map((e) => (
          <li key={e.estado} className={e.cantidad === 0 ? 'vacio' : undefined}>
            <span className="tablero-estados__punto" style={{ background: DELIVERY_STATUS_LABELS[e.estado].color }} aria-hidden="true" />
            <span>{deliveryStatusLabel(e.estado)}</span>
            <strong>{e.cantidad}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}

// En teléfono se muestran las 5 últimas ventas (cada una ocupa un bloque compacto) y un enlace al resto.
const ULTIMAS_VENTAS_MOVIL = 5;

function VendedorDashboard({ data, comparison, period, onPeriodChange }) {
  const movil = useIsMobile();
  const ventas = movil ? data.ultimas_ventas.slice(0, ULTIMAS_VENTAS_MOVIL) : data.ultimas_ventas;
  return (
    <div className="tablero-rejilla">
      <section className="tablero-panel tablero-hoy">
        <div className="tablero-hoy__cabeza tablero-hoy__cabeza--sola">
          <div>
            <h2 className="tablero-hoy__etiqueta">Ventas hoy</h2>
            <p className="tablero-hoy__monto">{data.ventas_hoy.cantidad}</p>
          </div>
          <PanelComparacion comparison={comparison} period={period} onPeriodChange={onPeriodChange} />
        </div>
      </section>

      <SalesTrendChart data={data.tendencia_14_dias} />

      <section className="tablero-panel tablero-tabla">
        <h2 className="tablero-panel__titulo">Últimas ventas</h2>
        <table className="responsive-stack">
          <thead>
            <tr>
              <th>Producto</th>
              <th>Cliente</th>
              <th>Total</th>
              <th>Estado</th>
              <th>Fecha</th>
            </tr>
          </thead>
          <tbody>
            {ventas.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ color: 'var(--tb-sub)' }}>Sin ventas registradas</td>
              </tr>
            ) : (
              ventas.map((s) => (
                <tr key={s.id}>
                  <td data-label="Producto">{s.product_name}</td>
                  <td data-label="Cliente">{s.client_name}</td>
                  <td data-label="Total">{isSinCobro(s) ? '—' : formatCurrency(s.total)}</td>
                  <td data-label="Estado"><Badge label={saleStatusLabel(s.status)} color={SALE_STATUS_LABELS[s.status]?.color} /></td>
                  <td data-label="Fecha">{formatDate(s.created_at)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        {movil && data.ultimas_ventas.length > ULTIMAS_VENTAS_MOVIL && (
          <Link to="/sales" className="tablero-enlace">Ver todas las ventas</Link>
        )}
      </section>
    </div>
  );
}

function OperadorDashboard({ data, comparison, period, onPeriodChange }) {
  const hayEfectivo = data.efectivo_caja !== null && data.efectivo_caja !== undefined;
  return (
    <div className="tablero-rejilla">
      <PanelHoy ventasHoy={data.ventas_hoy} comparacion={<PanelComparacion comparison={comparison} period={period} onPeriodChange={onPeriodChange} />}>
        <Cifra etiqueta="Ventas hoy" valor={data.ventas_hoy.cantidad} />
        <Cifra etiqueta="Entregas pendientes" valor={data.entregas_pendientes} />
        <Cifra etiqueta="Entregadas ayer" valor={data.ventas_entregadas_ayer} />
        {hayEfectivo && <Cifra etiqueta="Efectivo en caja" valor={formatCurrency(data.efectivo_caja)} />}
      </PanelHoy>

      <SalesTrendChart data={data.tendencia_14_dias} />

      <section className="tablero-panel tablero-tabla">
        <h2 className="tablero-panel__titulo">Top productos del mes</h2>
        <table className="responsive-stack">
          <thead>
            <tr>
              <th>Producto</th>
              <th>Cantidad</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {data.top_productos.map((p) => (
              <tr key={p.nombre}>
                <td data-label="Producto">{p.nombre}</td>
                <td data-label="Cantidad">{p.cantidad}</td>
                <td data-label="Total">{formatCurrency(p.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <PanelEstados rows={data.estado_ordenes} />
      <PanelPos ventasPos={data.ventas_pos} />
    </div>
  );
}

function AdminDashboard({ data, comparison, period, onPeriodChange }) {
  const hayEfectivo = data.efectivo_caja !== null && data.efectivo_caja !== undefined;
  return (
    <div className="tablero-rejilla">
      <PanelHoy ventasHoy={data.ventas_hoy} comparacion={<PanelComparacion comparison={comparison} period={period} onPeriodChange={onPeriodChange} />}>
        <Cifra etiqueta="Ventas hoy" valor={data.ventas_hoy.cantidad} />
        <Cifra etiqueta="Ventas del mes" valor={formatCurrency(data.ventas_mes.total)} />
        <Cifra etiqueta="Entregas pendientes" valor={data.entregas_pendientes} />
        <Cifra etiqueta="Entregadas ayer" valor={data.ventas_entregadas_ayer} />
        {hayEfectivo && <Cifra etiqueta="Efectivo en caja" valor={formatCurrency(data.efectivo_caja)} />}
      </PanelHoy>

      <SalesTrendChart data={data.tendencia_14_dias} />

      <PanelEstados rows={data.estado_ordenes} />
      <PanelPos ventasPos={data.ventas_pos} />
    </div>
  );
}

export default function Dashboard({ data, comparison, period, onPeriodChange }) {
  if (data.role === 'vendedor') return <VendedorDashboard data={data} comparison={comparison} period={period} onPeriodChange={onPeriodChange} />;
  if (data.role === 'operador') return <OperadorDashboard data={data} comparison={comparison} period={period} onPeriodChange={onPeriodChange} />;
  return <AdminDashboard data={data} comparison={comparison} period={period} onPeriodChange={onPeriodChange} />;
}
