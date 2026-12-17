import { useState } from 'react';
import Layout from '../components/Layout';
import useFetch from '../hooks/useFetch';
import { formatCurrency } from '../utils/format';

// Creado una sola vez (en iPhone, crear formateadores en cada render es lento).
const formatoMes = new Intl.DateTimeFormat('es-CL', { month: 'long', year: 'numeric' });

function nombreMes(clave) {
  const [anio, mes] = clave.split('-').map(Number);
  const texto = formatoMes.format(new Date(anio, mes - 1, 1)).replace(' de ', ' ');
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

function claveMesActual() {
  const hoy = new Date();
  return `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`;
}

const CANALES = [
  { clave: 'caja', titulo: 'Tienda y caja' },
  { clave: 'envios', titulo: 'Delivery y envíos' },
  { clave: 'total', titulo: 'Total' },
];

const FILAS = [
  { campo: 'ventas', titulo: 'Ventas', formato: (v) => Number(v).toLocaleString('es-CL') },
  { campo: 'monto', titulo: 'Monto vendido', formato: formatCurrency },
  { campo: 'costo', titulo: 'Costos', formato: formatCurrency },
  { campo: 'comision', titulo: 'Comisión', formato: formatCurrency },
  { campo: 'ganancia', titulo: 'Ganancia', formato: formatCurrency, destacada: true },
];

function TablaConsolidado({ datos }) {
  return (
    <table className="cm-tabla">
      <thead>
        <tr>
          <th scope="col"><span className="sr-only">Concepto</span></th>
          {CANALES.map((c) => <th key={c.clave} scope="col" className={c.clave === 'total' ? 'cm-total' : undefined}>{c.titulo}</th>)}
        </tr>
      </thead>
      <tbody>
        {FILAS.map((f) => (
          <tr key={f.campo} className={f.destacada ? 'cm-ganancia' : undefined}>
            <th scope="row">{f.titulo}</th>
            {CANALES.map((c) => <td key={c.clave} className={c.clave === 'total' ? 'cm-total' : undefined}>{f.formato(datos[c.clave][f.campo])}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function ConsolidadoMensualPage() {
  const [anio, setAnio] = useState('');
  const { data, loading, error } = useFetch(`/api/consolidado-mensual${anio ? `?anio=${anio}` : ''}`, { deps: [anio] });
  const actual = claveMesActual();
  const sinCostoAnual = data?.total_anual?.total.sin_costo || 0;

  return (
    <Layout>
      <div className="cm-cabecera">
        <div>
          <h1 style={{ fontSize: 22, margin: '0 0 4px' }}>Consolidado mensual</h1>
          <p className="cm-nota">
            Ganancia = monto vendido - costos - comisión. El monto no incluye el valor del envío. Tienda y caja suma las ventas
            de caja (tienda, retiros y envío prepagado); Delivery y envíos, los despachos entregados.
          </p>
        </div>
        {data && data.anios.length > 0 && (
          <label className="cm-anio">
            <span>Año</span>
            <select value={data.anio} onChange={(e) => setAnio(e.target.value)}>
              {data.anios.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        )}
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {loading && !data && <div className="page-loading"><div className="spinner" /></div>}

      {data && data.meses.length === 0 && (
        <div className="card" style={{ padding: 20, color: 'var(--color-text-muted)' }}>No hay ventas registradas en {data.anio}.</div>
      )}

      {data && data.meses.length > 0 && (
        <>
          <section className="cm-panel cm-anual" aria-label={`Total del año ${data.anio}`}>
            <div className="cm-panel__titulo">
              <h2>Total {data.anio}</h2>
              <div className="cm-panel__cifra" aria-label="Ganancia del año">{formatCurrency(data.total_anual.total.ganancia)}<small>de ganancia</small></div>
            </div>
            <TablaConsolidado datos={data.total_anual} />
            {sinCostoAnual > 0 && (
              <p className="cm-aviso">Hay {formatCurrency(sinCostoAnual)} en productos sin costo: cuentan en el monto vendido, pero no en costos ni ganancia.</p>
            )}
          </section>

          {data.meses.map((m) => (
            <section key={m.mes} className="cm-panel" aria-label={nombreMes(m.mes)}>
              <div className="cm-panel__titulo">
                <h2>{nombreMes(m.mes)}{m.mes === actual && <span className="cm-curso">en curso</span>}</h2>
                <div className="cm-panel__cifra" aria-label="Ganancia del mes">{formatCurrency(m.total.ganancia)}<small>de ganancia</small></div>
              </div>
              <TablaConsolidado datos={m} />
              {m.total.sin_costo > 0 && (
                <p className="cm-aviso">Sin costo: {formatCurrency(m.total.sin_costo)} en productos no incluidos en costos ni ganancia.</p>
              )}
            </section>
          ))}
        </>
      )}
    </Layout>
  );
}
