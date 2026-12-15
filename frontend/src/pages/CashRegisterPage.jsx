import { useState } from 'react';
import Layout from '../components/Layout';
import MetricsCard from '../components/MetricsCard';
import Pagination from '../components/Pagination';
import Badge from '../components/Badge';
import CierreDetalle from '../components/CierreDetalle';
import useFetch from '../hooks/useFetch';
import useApi from '../hooks/useApi';
import useAuth from '../hooks/useAuth';
import { formatCurrency, formatDate } from '../utils/format';
import { saleStatusLabel, deliveryStatusLabel, tipoVentaLabel, paymentMethodLabel, paymentBreakdownLines, TIPO_VENTA_LABELS, PAYMENT_METHODS } from '../utils/labels';
import { PRICE_TYPE_LABELS, priceTypeLabel } from '../utils/priceType';

const emptyFilters = { order_id: '', cliente: '', vendedor: '', fecha: '', producto: '', estado: '', forma_pago: '' };

function buildQuery(filters) {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => { if (v) params.set(k, v); });
  return params.toString();
}

export default function CashRegisterPage() {
  const { user } = useAuth();
  const isAdmin = user.role === 'admin';
  const verGanancia = isAdmin || user.role === 'operador';
  const { data: currentData, loading: loadingCurrent, error: errorCurrent, refetch: refetchCurrent } = useFetch('/api/cash-register/current');
  const { post, loading: opening, error: openError } = useApi();
  const { post: closePost, loading: closing, error: closeError } = useApi();

  const [saldoInicial, setSaldoInicial] = useState('');
  const [showCloseForm, setShowCloseForm] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  const [efectivoContado, setEfectivoContado] = useState('');
  const [notas, setNotas] = useState('');
  const [closedResult, setClosedResult] = useState(null);

  const [filters, setFilters] = useState(emptyFilters);
  const [appliedFilters, setAppliedFilters] = useState(emptyFilters);

  const caja = currentData?.caja || null;
  const detailQuery = caja ? `/api/cash-register/${caja.id}?${buildQuery(appliedFilters)}` : null;
  const { data: detailData, loading: loadingDetail, refetch: refetchDetail } = useFetch(detailQuery || '/api/cash-register/current', {
    enabled: !!detailQuery,
    deps: [caja?.id, appliedFilters],
  });

  const [historyPage, setHistoryPage] = useState(1);
  const [historyRange, setHistoryRange] = useState({ desde: '', hasta: '' });
  const [detalleId, setDetalleId] = useState(null); // cierre pasado abierto para revisar/corregir (solo admin)
  const rangeQuery = `${historyRange.desde ? `&desde=${historyRange.desde}` : ''}${historyRange.hasta ? `&hasta=${historyRange.hasta}` : ''}`;
  const { data: historyData, refetch: refetchHistory } = useFetch(`/api/cash-register/history?page=${historyPage}&limit=10${rangeQuery}`, { deps: [historyPage, rangeQuery] });

  async function handleOpen(e) {
    e.preventDefault();
    const result = await post('/api/cash-register/open', { saldo_inicial: saldoInicial || 0 });
    if (result.success) {
      setSaldoInicial('');
      refetchCurrent();
    }
  }

  function handlePreview(e) {
    e.preventDefault();
    if (efectivoContado === '') return;
    setPreviewMode(true);
  }

  function handleBackToEdit() {
    setPreviewMode(false);
  }

  function toggleCloseForm() {
    setShowCloseForm((v) => !v);
    setPreviewMode(false);
  }

  async function handleConfirmClose() {
    const result = await closePost(`/api/cash-register/${caja.id}/close`, { efectivo_contado: efectivoContado, notas });
    if (result.success) {
      setClosedResult({ ...result.data.caja, por_forma_pago: result.data.por_forma_pago });
      setShowCloseForm(false);
      setPreviewMode(false);
      setEfectivoContado('');
      setNotas('');
      refetchCurrent();
      refetchHistory();
    }
  }

  function applyFilters(e) {
    e.preventDefault();
    setAppliedFilters(filters);
  }

  function clearFilters() {
    setFilters(emptyFilters);
    setAppliedFilters(emptyFilters);
  }

  return (
    <Layout>
      <h1 style={{ fontSize: 22, marginBottom: 4 }}>Apertura/Cierre de Caja</h1>
      <p style={{ color: 'var(--color-text-muted)', marginTop: 0, marginBottom: 24 }}>
        Una sola caja global por día. Cualquier Operador o Admin puede abrirla y cerrarla.
      </p>

      {closedResult && (
        <div className="card" style={{ padding: 20, marginBottom: 24, borderLeft: '4px solid var(--color-success)' }}>
          <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>Caja cerrada correctamente</h3>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <MetricsCard label="Saldo real" value={formatCurrency(closedResult.saldo_real)} />
            <MetricsCard label="Efectivo contado" value={formatCurrency(closedResult.efectivo_contado)} />
            <MetricsCard
              label="Diferencia"
              value={formatCurrency(closedResult.diferencia)}
              subtext={Number(closedResult.diferencia) === 0 ? 'Cuadra exacto' : (Number(closedResult.diferencia) > 0 ? 'Sobra efectivo' : 'Falta efectivo')}
            />
          </div>

          {closedResult.por_forma_pago && (
            <>
              <h4 style={{ margin: '16px 0 8px', fontSize: 13, color: 'var(--color-text-muted)' }}>Debería haber por forma de pago</h4>
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                {PAYMENT_METHODS.map((m) => (
                  <MetricsCard key={m} label={paymentMethodLabel(m)} value={formatCurrency(closedResult.por_forma_pago[m])} />
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {loadingCurrent && (
        <div className="page-loading">
          <div className="spinner" />
        </div>
      )}
      {errorCurrent && <div className="alert alert-error">{errorCurrent}</div>}

      {currentData && !caja && (
        <div className="card" style={{ padding: 20, maxWidth: 420, marginBottom: 32 }}>
          <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>No hay una caja abierta</h3>
          {openError && <div className="alert alert-error">{openError}</div>}
          <form onSubmit={handleOpen}>
            <div className="form-field">
              <label>Saldo inicial</label>
              <input type="number" value={saldoInicial} onChange={(e) => setSaldoInicial(e.target.value)} placeholder="0" />
            </div>
            <button type="submit" className="btn btn-primary" disabled={opening} style={{ marginTop: 8 }}>
              {opening ? 'Abriendo...' : 'Abrir caja'}
            </button>
          </form>
        </div>
      )}

      {caja && (
        <>
          <div className="card" style={{ padding: 20, marginBottom: 24 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 16 }}>
              <div>
                <h3 style={{ margin: '0 0 4px', fontSize: 15 }}>Caja abierta</h3>
                <div style={{ fontSize: 13, color: 'var(--color-text-muted)' }}>
                  Apertura: {formatDate(caja.opened_at)} · Responsable: {caja.opened_by_name || '-'}
                </div>
              </div>
              <button className="btn btn-primary" onClick={toggleCloseForm}>
                {showCloseForm ? 'Cancelar' : 'Cerrar caja'}
              </button>
            </div>

            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 20 }}>
              <MetricsCard label="Saldo inicial" value={formatCurrency(caja.saldo_inicial)} />
              <MetricsCard label="Total vendido" value={formatCurrency(caja.total_vendido)} />
              <MetricsCard label="Total gastos" value={formatCurrency(caja.total_gastos)} />
              <MetricsCard label="Ingresos a caja" value={formatCurrency(caja.total_ingresos)} />
              <MetricsCard label="Saldo real (efectivo esperado)" value={formatCurrency(caja.saldo_real)} />
            </div>

            {showCloseForm && !previewMode && (
              <form onSubmit={handlePreview} className="card" style={{ padding: 16, marginTop: 20, background: 'var(--color-bg)' }}>
                {closeError && <div className="alert alert-error">{closeError}</div>}
                <div style={{ display: 'grid', gridTemplateColumns: '200px 1fr', gap: 16 }}>
                  <div className="form-field">
                    <label>Efectivo contado</label>
                    <input type="number" value={efectivoContado} onChange={(e) => setEfectivoContado(e.target.value)} required />
                  </div>
                  <div className="form-field">
                    <label>Notas</label>
                    <input value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Opcional" />
                  </div>
                </div>
                <button type="submit" className="btn btn-primary" style={{ marginTop: 8 }}>
                  Previsualizar cierre
                </button>
              </form>
            )}

            {showCloseForm && previewMode && (() => {
              const diferenciaPreview = Number(efectivoContado || 0) - Number(caja.saldo_real || 0);
              return (
                <div className="card" style={{ padding: 16, marginTop: 20, background: 'var(--color-bg)', border: '1px solid var(--color-primary)' }}>
                  <h4 style={{ margin: '0 0 4px', fontSize: 14 }}>Previsualización del cierre</h4>
                  <p style={{ margin: '0 0 16px', fontSize: 12, color: 'var(--color-text-muted)' }}>
                    Revisa que todo esté en orden antes de confirmar. Esto todavía no cierra la caja.
                  </p>
                  {closeError && <div className="alert alert-error">{closeError}</div>}

                  <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 16 }}>
                    <MetricsCard label="Saldo inicial" value={formatCurrency(caja.saldo_inicial)} />
                    <MetricsCard label="Total vendido" value={formatCurrency(caja.total_vendido)} />
                    <MetricsCard label="Total gastos" value={formatCurrency(caja.total_gastos)} />
                    <MetricsCard label="Ingresos a caja" value={formatCurrency(caja.total_ingresos)} />
                    <MetricsCard label="Saldo real (esperado)" value={formatCurrency(caja.saldo_real)} />
                    <MetricsCard label="Efectivo contado" value={formatCurrency(efectivoContado)} />
                    <MetricsCard
                      label="Diferencia"
                      value={formatCurrency(diferenciaPreview)}
                      subtext={diferenciaPreview === 0 ? 'Cuadra exacto' : (diferenciaPreview > 0 ? 'Sobra efectivo' : 'Falta efectivo')}
                    />
                  </div>

                  {detailData?.por_canal && (
                    <>
                      <h5 style={{ margin: '0 0 8px', fontSize: 13, color: 'var(--color-text-muted)' }}>Ventas del período por canal</h5>
                      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 16 }}>
                        <MetricsCard label="Tienda" value={detailData.por_canal.tienda.cantidad} subtext={formatCurrency(detailData.por_canal.tienda.total)} />
                        <MetricsCard label="Envío prepagado" value={detailData.por_canal.prepagado.cantidad} subtext={formatCurrency(detailData.por_canal.prepagado.total)} />
                      </div>
                    </>
                  )}

                  {detailData?.por_forma_pago && (
                    <>
                      <h5 style={{ margin: '0 0 8px', fontSize: 13, color: 'var(--color-text-muted)' }}>Debería haber por forma de pago</h5>
                      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 16 }}>
                        {PAYMENT_METHODS.map((m) => (
                          <MetricsCard key={m} label={paymentMethodLabel(m)} value={formatCurrency(detailData.por_forma_pago[m])} />
                        ))}
                      </div>
                    </>
                  )}

                  {notas && (
                    <div style={{ fontSize: 13, marginBottom: 16 }}>
                      <strong>Notas:</strong> {notas}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 12 }}>
                    <button type="button" className="btn btn-primary" style={{ flex: 1 }} disabled={closing} onClick={handleConfirmClose}>
                      {closing ? 'Cerrando...' : 'Confirmar cierre'}
                    </button>
                    <button type="button" className="btn btn-secondary" style={{ flex: 1 }} disabled={closing} onClick={handleBackToEdit}>
                      Volver a editar
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>

          {detailData && (
            <div style={{ marginBottom: 32 }}>
              <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>Ventas del período por canal</h3>
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 20 }}>
                <MetricsCard label="Tienda" value={detailData.por_canal.tienda.cantidad} subtext={formatCurrency(detailData.por_canal.tienda.total)} />
                <MetricsCard label="Envío prepagado" value={detailData.por_canal.prepagado.cantidad} subtext={formatCurrency(detailData.por_canal.prepagado.total)} />
              </div>

              {detailData.por_forma_pago && (
                <>
                  <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>Debería haber por forma de pago</h3>
                  <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 20 }}>
                    {PAYMENT_METHODS.map((m) => (
                      <MetricsCard key={m} label={paymentMethodLabel(m)} value={formatCurrency(detailData.por_forma_pago[m])} />
                    ))}
                  </div>
                </>
              )}

              <form onSubmit={applyFilters} className="card" style={{ padding: 16, marginBottom: 16 }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
                  <input placeholder="N° de pedido" value={filters.order_id} onChange={(e) => setFilters({ ...filters, order_id: e.target.value })} />
                  <input placeholder="Cliente" value={filters.cliente} onChange={(e) => setFilters({ ...filters, cliente: e.target.value })} />
                  <input placeholder="Vendedor" value={filters.vendedor} onChange={(e) => setFilters({ ...filters, vendedor: e.target.value })} />
                  <input placeholder="Producto" value={filters.producto} onChange={(e) => setFilters({ ...filters, producto: e.target.value })} />
                  <input type="date" value={filters.fecha} onChange={(e) => setFilters({ ...filters, fecha: e.target.value })} />
                  <select value={filters.forma_pago} onChange={(e) => setFilters({ ...filters, forma_pago: e.target.value })}>
                    <option value="">Forma de pago (todas)</option>
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>{paymentMethodLabel(m)}</option>
                    ))}
                  </select>
                  <button type="submit" className="btn btn-primary">Filtrar</button>
                  <button type="button" className="btn btn-secondary" onClick={clearFilters}>Limpiar</button>
                </div>
              </form>

              {loadingDetail && (
                <div className="page-loading">
                  <div className="spinner" />
                </div>
              )}

              <div className="card" style={{ padding: 20 }}>
                <div className="tabla-scroll" style={{ overflowX: 'auto' }}>
                  <table className="responsive-stack tabla-fija">
                    <thead>
                      <tr>
                        <th>N°</th>
                        <th>Producto</th>
                        <th>Cliente</th>
                        <th>Vendedor</th>
                        <th>Tipo</th>
                        <th>Precios</th>
                        <th>Total</th>
                        <th>Estado</th>
                        <th>Pago</th>
                        <th>Fecha</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detailData.ventas.length === 0 ? (
                        <tr>
                          <td colSpan={10} style={{ color: 'var(--color-text-muted)' }}>Sin ventas en este período</td>
                        </tr>
                      ) : (
                        detailData.ventas.map((s) => (
                          <tr key={s.id}>
                            <td data-label="N°">#{s.id}</td>
                            <td data-label="Producto">{s.product_name}</td>
                            <td data-label="Cliente">{s.client_name}</td>
                            <td data-label="Vendedor">{s.vendor_name}</td>
                            <td data-label="Tipo"><Badge label={tipoVentaLabel(s.tipo_venta)} color={TIPO_VENTA_LABELS[s.tipo_venta]?.color} /></td>
                            <td data-label="Precios"><Badge label={priceTypeLabel(s.price_type)} color={PRICE_TYPE_LABELS[s.price_type]?.color} /></td>
                            <td data-label="Total">{formatCurrency(s.total)}</td>
                            <td data-label="Estado">{s.tipo_venta === 'TIENDA' ? saleStatusLabel(s.status) : deliveryStatusLabel(s.delivery_status)}</td>
                            <td data-label="Pago">
                              {s.payment_method === 'mixto'
                                ? paymentBreakdownLines(s).map((l) => `${paymentMethodLabel(l.method)} ${formatCurrency(l.amount)}`).join(' + ')
                                : paymentMethodLabel(s.payment_method)}
                            </td>
                            <td data-label="Fecha">{formatDate(s.created_at)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12, margin: '0 0 12px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 15 }}>Historial de cierres</h3>
          {verGanancia && (
            <div style={{ fontSize: 12, color: 'var(--color-text-muted)', marginTop: 2 }}>
              Ganancia = precio de venta - costo - comisión del vendedor. No resta gastos ni incluye el valor del envío.
            </div>
          )}
          {isAdmin && (
            <div style={{ fontSize: 12, color: 'var(--color-text-muted)', marginTop: 2 }}>
              Como admin puedes abrir cualquier cierre para ver sus transacciones y corregir errores.
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <label style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>Desde</label>
          <input type="date" value={historyRange.desde} max={historyRange.hasta || undefined} onChange={(e) => { setHistoryRange({ ...historyRange, desde: e.target.value }); setHistoryPage(1); }} />
          <label style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>Hasta</label>
          <input type="date" value={historyRange.hasta} min={historyRange.desde || undefined} onChange={(e) => { setHistoryRange({ ...historyRange, hasta: e.target.value }); setHistoryPage(1); }} />
          {(historyRange.desde || historyRange.hasta) && (
            <button type="button" className="btn btn-secondary" onClick={() => { setHistoryRange({ desde: '', hasta: '' }); setHistoryPage(1); }}>Limpiar</button>
          )}
        </div>
      </div>
      {historyData && (
        <div className="card" style={{ padding: 20 }}>
          <div className="tabla-scroll" style={{ overflowX: 'auto' }}>
          <table className="responsive-stack">
            <thead>
              <tr>
                <th>Apertura</th>
                <th>Cierre</th>
                <th>Responsable</th>
                <th>Total vendido</th>
                {verGanancia && <th>Ganancia</th>}
                <th>Saldo real</th>
                <th>Diferencia</th>
                {isAdmin && <th>Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {historyData.cierres.length === 0 ? (
                <tr>
                  <td colSpan={6 + (isAdmin ? 1 : 0) + (verGanancia ? 1 : 0)} style={{ color: 'var(--color-text-muted)' }}>
                    {rangeQuery ? 'Sin cierres en ese rango de fechas' : 'Sin cierres registrados todavía'}
                  </td>
                </tr>
              ) : (
                historyData.cierres.map((c) => (
                  <tr key={c.id}>
                    <td data-label="Apertura">{formatDate(c.opened_at)}</td>
                    <td data-label="Cierre">{formatDate(c.closed_at)}</td>
                    <td data-label="Responsable">{c.closed_by_name || '-'}</td>
                    <td data-label="Total vendido" style={{ whiteSpace: 'nowrap' }}>{formatCurrency(c.total_vendido)}</td>
                    {verGanancia && (
                      <td data-label="Ganancia">
                        {c.ganancia && (
                          <div>
                            <strong>{formatCurrency(c.ganancia.monto)}</strong>
                            <div style={{ fontSize: 11, color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}>
                              <div>Venta {formatCurrency(c.ganancia.vendido)}</div>
                              <div>Costo -{formatCurrency(c.ganancia.costo)}</div>
                              <div>Comisión -{formatCurrency(c.ganancia.comision)}</div>
                            </div>
                            {c.ganancia.sin_costo > 0 && (
                              <div style={{ fontSize: 11, color: 'var(--color-warning)' }}>
                                Sin costo: {formatCurrency(c.ganancia.sin_costo)} no incluidos
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                    )}
                    <td data-label="Saldo real" style={{ whiteSpace: 'nowrap' }}>{formatCurrency(c.saldo_real)}</td>
                    <td data-label="Diferencia" style={{ whiteSpace: 'nowrap', color: Number(c.diferencia) === 0 ? 'var(--color-success)' : 'var(--color-danger)' }}>
                      {formatCurrency(c.diferencia)}
                    </td>
                    {isAdmin && (
                      <td data-label="Acciones">
                        <button type="button" className="btn btn-secondary" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => setDetalleId(c.id)}>
                          Ver / corregir
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
          </div>
          <Pagination page={historyData.page} totalPages={historyData.totalPages} total={historyData.total} onPageChange={setHistoryPage} />
        </div>
      )}

      {isAdmin && detalleId && (
        <CierreDetalle cajaId={detalleId} onClose={() => setDetalleId(null)} onChanged={refetchHistory} />
      )}
    </Layout>
  );
}
