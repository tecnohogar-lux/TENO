import { formatCompacto, formatCurrency } from '../utils/format';

// Ventas de los últimos 14 días. Barras en HTML (no SVG escalado) para que las etiquetas se lean a tamaño real
// también en teléfono. El día de hoy va en el color de acento y los anteriores atenuados; las líneas guía
// marcan el máximo y la mitad.
export default function SalesTrendChart({ data }) {
  if (!data || data.length === 0) return null;

  const max = Math.max(...data.map((d) => d.total), 0);
  const total = data.reduce((acc, d) => acc + d.total, 0);
  const sinVentas = max === 0;
  const ultimo = data.length - 1;
  const ddmm = (fecha) => `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;

  return (
    <section className="tablero-panel tablero-trend" aria-label="Ventas de los últimos 14 días">
      <header className="tablero-panel__cab">
        <h2 className="tablero-panel__titulo">Ventas de los últimos 14 días</h2>
        <span className="tablero-panel__nota">{formatCurrency(total)} en total</span>
      </header>

      <div className="tablero-trend__area">
        <div className="tablero-trend__eje" aria-hidden="true">
          {!sinVentas && <span style={{ top: 0 }}>{formatCompacto(max)}</span>}
          {!sinVentas && <span style={{ top: '50%' }}>{formatCompacto(max / 2)}</span>}
          <span style={{ top: '100%' }}>$0</span>
        </div>

        <div className="tablero-trend__plot">
          {!sinVentas && <div className="tablero-trend__linea" style={{ top: 0 }} />}
          {!sinVentas && <div className="tablero-trend__linea" style={{ top: '50%' }} />}
          {sinVentas ? (
            <div className="tablero-trend__vacio">Sin ventas en estos 14 días</div>
          ) : (
            <ol className="tablero-trend__barras">
              {data.map((d, i) => (
                <li
                  key={d.fecha}
                  className={`tablero-trend__col${i === ultimo ? ' hoy' : ''}${d.total === 0 ? ' vacio' : ''}`}
                  title={`${ddmm(d.fecha)}: ${formatCurrency(d.total)}`}
                >
                  <span className="tablero-trend__barra" style={{ '--h': (d.total / max) * 100 }} />
                  <span className="tablero-sr">{`${ddmm(d.fecha)}: ${formatCurrency(d.total)}`}</span>
                </li>
              ))}
            </ol>
          )}
        </div>

        <ol className="tablero-trend__dias" aria-hidden="true">
          {data.map((d, i) => (
            <li key={d.fecha} className={i === ultimo ? 'hoy' : undefined}>{d.fecha.slice(8, 10)}</li>
          ))}
        </ol>
      </div>
    </section>
  );
}
