import MultiSelectFiltro from './MultiSelectFiltro';
import { formatDia, hoyChileYmd, sumarDiasYmd } from '../utils/fechas';

// Panel de filtros de Reportes. Las fechas se aplican apenas se eligen: `rango` es el período que está
// puesto en los campos Desde / Hasta y `filters.fechas` los que se sumaron además (varios rangos o días).

export function etiquetaFecha(f) {
  if (f.desde && f.hasta) return f.desde === f.hasta ? `Día ${formatDia(f.desde)}` : `${formatDia(f.desde)} al ${formatDia(f.hasta)}`;
  if (f.desde) return `Desde ${formatDia(f.desde)}`;
  return `Hasta ${formatDia(f.hasta)}`;
}

// Mientras se escribe el año a mano, el campo de fecha entrega años a medias (0002, 0020...).
const completa = (v) => v >= '2000';

// Todos los períodos que filtran ahora, sin repetidos.
export function fechasActivas(fechas, rango) {
  const actual = { desde: completa(rango.desde) ? rango.desde : '', hasta: completa(rango.hasta) ? rango.hasta : '' };
  if (!actual.desde && !actual.hasta) return fechas;
  if (fechas.some((f) => f.desde === actual.desde && f.hasta === actual.hasta)) return fechas;
  return [...fechas, actual];
}

function atajos() {
  const hoy = hoyChileYmd();
  const inicioMes = `${hoy.slice(0, 7)}-01`;
  const finMesPasado = sumarDiasYmd(inicioMes, -1);
  return [
    { rotulo: 'Todo', desde: '', hasta: '' },
    { rotulo: 'Hoy', desde: hoy, hasta: hoy },
    { rotulo: 'Ayer', desde: sumarDiasYmd(hoy, -1), hasta: sumarDiasYmd(hoy, -1) },
    { rotulo: 'Últimos 7 días', desde: sumarDiasYmd(hoy, -6), hasta: hoy },
    { rotulo: 'Este mes', desde: inicioMes, hasta: hoy },
    { rotulo: 'Mes pasado', desde: `${finMesPasado.slice(0, 7)}-01`, hasta: finMesPasado },
  ];
}

const AYUDA_FECHA = {
  registro: 'En retiros en tienda, el día en que se registró en Caja.',
  envio: 'El día en que salió en camino o se retiró. Lo que aún no sale no aparece.',
  entrega: 'El día en que se marcó como entregado o se retiró en tienda. Lo que no está entregado no aparece.',
};

export default function FiltrosReporte({ filters, setFilters, rango, setRango, fechaPor, setFechaPor, opciones, hayFiltros, onLimpiar }) {
  const cambiar = (clave) => (valor) => setFilters({ ...filters, [clave]: valor });
  const hayRango = completa(rango.desde) || completa(rango.hasta);

  // Al elegir solo "Desde" queda ese día; el otro campo se acomoda para que nunca quede al revés.
  function cambiarDesde(desde) {
    const hasta = completa(desde) && (!rango.hasta || rango.hasta < desde) ? desde : rango.hasta;
    setRango({ desde, hasta });
  }

  function cambiarHasta(hasta) {
    const desde = completa(hasta) && (!rango.desde || rango.desde > hasta) ? hasta : rango.desde;
    setRango({ desde, hasta });
  }

  function elegirAtajo({ desde, hasta }) {
    setFilters({ ...filters, fechas: [] });
    setRango({ desde, hasta });
  }

  function sumarOtro() {
    setFilters({ ...filters, fechas: fechasActivas(filters.fechas, rango) });
    setRango({ desde: '', hasta: '' });
  }

  return (
    <section className="card filtros-rep" aria-labelledby="filtros-rep-titulo">
      <div className="filtros-rep-cabecera">
        <h3 id="filtros-rep-titulo">Filtros</h3>
        {hayFiltros && <button type="button" className="multiselect-link filtros-rep-limpiar" onClick={onLimpiar}>Limpiar filtros</button>}
      </div>

      <div className="filtros-rep-periodo">
        <div className="filtros-rep-fila">
          <span className="filtros-rep-titulo">Período según la fecha de</span>
          <div className="segmentado segmentado--chico" role="group" aria-label="Fecha que se usa para filtrar">
            <button type="button" aria-pressed={fechaPor === 'registro'} onClick={() => setFechaPor('registro')}>Registro</button>
            <button type="button" aria-pressed={fechaPor === 'envio'} onClick={() => setFechaPor('envio')}>Envío</button>
            <button type="button" aria-pressed={fechaPor === 'entrega'} onClick={() => setFechaPor('entrega')}>Entrega</button>
          </div>
          <span className="filtros-rep-ayuda">
            {AYUDA_FECHA[fechaPor]}
          </span>
        </div>

        <div className="filtros-rep-fila">
          <div className="filtros-rep-atajos" role="group" aria-label="Períodos rápidos">
            {atajos().map((a) => (
              <button
                key={a.rotulo}
                type="button"
                className="filtros-rep-atajo"
                aria-pressed={filters.fechas.length === 0 && rango.desde === a.desde && rango.hasta === a.hasta}
                onClick={() => elegirAtajo(a)}
              >
                {a.rotulo}
              </button>
            ))}
          </div>
          <div className="filtros-rep-rango">
            <label>Desde <input type="date" value={rango.desde} onChange={(e) => cambiarDesde(e.target.value)} /></label>
            <label>Hasta <input type="date" value={rango.hasta} onChange={(e) => cambiarHasta(e.target.value)} /></label>
          </div>
          {hayRango && <button type="button" className="multiselect-link filtros-rep-sumar" onClick={sumarOtro}>+ Sumar otro día o rango</button>}
        </div>

        {filters.fechas.length > 0 && (
          <div className="fecha-chips">
            <span className="filtros-rep-ayuda">Sumados:</span>
            {filters.fechas.map((f, i) => (
              <span key={`${f.desde}-${f.hasta}`} className="fecha-chip">
                {etiquetaFecha(f)}
                <button type="button" onClick={() => cambiar('fechas')(filters.fechas.filter((_, j) => j !== i))} aria-label={`Quitar ${etiquetaFecha(f)}`}>×</button>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="filtros-rep-campos">
        <div className="form-field">
          <label htmlFor="filtro-nombre">Buscar</label>
          <input
            id="filtro-nombre"
            type="search"
            placeholder="Producto, cliente o vendedor"
            value={filters.nombre}
            onChange={(e) => cambiar('nombre')(e.target.value)}
          />
        </div>
        <div className="form-field">
          <label>Vendedor</label>
          <MultiSelectFiltro value={filters.vendedor} onChange={cambiar('vendedor')} options={opciones.vendedor} />
        </div>
        <div className="form-field">
          <label>Producto</label>
          <MultiSelectFiltro value={filters.producto} onChange={cambiar('producto')} options={opciones.producto} />
        </div>
        <div className="form-field">
          <label>Cliente</label>
          <MultiSelectFiltro value={filters.cliente} onChange={cambiar('cliente')} options={opciones.cliente} />
        </div>
        <div className="form-field">
          <label>Canal</label>
          <MultiSelectFiltro value={filters.canal} onChange={cambiar('canal')} options={opciones.canal} />
        </div>
        <div className="form-field">
          <label>Forma de pago</label>
          <MultiSelectFiltro value={filters.formaPago} onChange={cambiar('formaPago')} options={opciones.formaPago} todosLabel="Todas" />
        </div>
        <div className="form-field">
          <label>Tipo de precio</label>
          <MultiSelectFiltro value={filters.tipoPrecio} onChange={cambiar('tipoPrecio')} options={opciones.tipoPrecio} />
        </div>
        <div className="form-field">
          <label>Courier</label>
          <MultiSelectFiltro value={filters.courier} onChange={cambiar('courier')} options={opciones.courier} />
        </div>
      </div>
    </section>
  );
}
