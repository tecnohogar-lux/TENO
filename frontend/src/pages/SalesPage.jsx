import BotonCopiarEtiqueta from '../components/BotonCopiarEtiqueta';
import { textoEtiquetaVenta } from '../utils/etiquetaTexto';
import { useMemo, useState } from 'react';
import SearchableSelect from '../components/SearchableSelect';
import Layout from '../components/Layout';
import Badge from '../components/Badge';
import MetricsCard from '../components/MetricsCard';
import Pagination from '../components/Pagination';
import SalesFilters, { EMPTY_FILTERS, filtersToQuery, countActiveFilters } from '../components/SalesFilters';
import useFetch from '../hooks/useFetch';
import useApi from '../hooks/useApi';
import useAuth from '../hooks/useAuth';
import useConfirm from '../hooks/useConfirm';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { formatCurrency, formatDate } from '../utils/format';
import { fechaRegistro, fechaSalida, esReprogramadoPendiente } from '../utils/fechas';
import TagReprogramado from '../components/TagReprogramado';
import { SALE_STATUS_LABELS, DELIVERY_STATUS_LABELS, TIPO_VENTA_LABELS, saleStatusLabel, deliveryStatusLabel, tipoVentaLabel, paymentMethodLabel, paymentBreakdownLines, isSinCobro, deliveryTypeLabel } from '../utils/labels';
import { PRICE_TYPE_LABELS, priceTypeLabel } from '../utils/priceType';
import PriceTypeBadge from '../components/PriceTypeBadge';
import { shareSaleViaWhatsApp } from '../utils/whatsapp';
import { saleLines } from '../utils/saleLines';
import BuscadorConBoton from '../components/BuscadorConBoton';
import BarraCarga from '../components/BarraCarga';
import TagPrecioModificado from '../components/TagPrecioModificado';

const PAGE_SIZE = 25;

// En el panel principal: un producto => su nombre; varios => solo cuántos son.
function saleProductLabel(sale) {
  return Array.isArray(sale.items) && sale.items.length > 1 ? `${sale.items.length} productos` : sale.product_name;
}

export default function SalesPage() {
  const { user } = useAuth();
  const isAdmin = user.role === 'admin';
  const canManage = user.role === 'admin' || user.role === 'operador' || user.role === 'caja';
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const debouncedFilters = useDebouncedValue(filters);
  const filtersQuery = filtersToQuery(debouncedFilters);
  const activeFilters = countActiveFilters(filters);
  // Vendedor y operador solo tienen sentido para el personal; un vendedor ya ve solo lo suyo.
  const filterFields = canManage
    ? ['canal', 'vendedor_id', 'operador_id', 'cliente', 'desde', 'hasta', 'forma_pago']
    : ['canal', 'cliente', 'desde', 'hasta', 'forma_pago'];

  const { data, loading, error, refetch } = useFetch(
    `/api/sales?page=${page}&limit=${PAGE_SIZE}&search=${encodeURIComponent(search)}&${filtersQuery}`,
    { deps: [page, search, filtersQuery] }
  );
  const { data: summary } = useFetch(
    `/api/sales/summary?search=${encodeURIComponent(search)}&${filtersQuery}`,
    { deps: [search, filtersQuery] }
  );

  function handleFiltersChange(next) {
    setFilters(next);
    setPage(1);
  }
  const { put, del } = useApi();
  const { confirm, dialog: confirmDialog } = useConfirm();
  const [actionError, setActionError] = useState('');
  const [detailSale, setDetailSale] = useState(null);

  // Cambiar el vendedor de una venta ya registrada (la comisión pasa de un vendedor al otro).
  const { data: usersData } = useFetch('/api/users', { enabled: canManage });
  const vendorOptions = useMemo(
    () => (usersData?.users || []).filter((u) => u.role === 'vendedor' && u.is_active).map((u) => ({ value: u.id, label: u.name })),
    [usersData]
  );
  const [vendorSale, setVendorSale] = useState(null);
  const [nuevoVendedor, setNuevoVendedor] = useState('');
  const [vendorError, setVendorError] = useState('');
  const [guardandoVendedor, setGuardandoVendedor] = useState(false);

  function abrirCambioVendedor(sale) {
    setVendorSale(sale);
    setNuevoVendedor('');
    setVendorError('');
  }

  async function guardarCambioVendedor(e) {
    e.preventDefault();
    if (!nuevoVendedor) return setVendorError('Selecciona el vendedor al que se asigna la venta');
    setGuardandoVendedor(true);
    setVendorError('');
    const result = await put(`/api/sales/${vendorSale.id}/vendor`, { vendor_id: Number(nuevoVendedor) });
    setGuardandoVendedor(false);
    if (result.success) {
      setVendorSale(null);
      refetch();
    } else {
      setVendorError(result.error || 'No se pudo cambiar el vendedor');
    }
  }

  function buscarTexto(texto) {
    setSearch(texto);
    setPage(1);
  }

  async function toggleTransferenciaVerificada(sale) {
    setActionError('');
    const result = await put(`/api/sales/${sale.id}`, { transferencia_verificada: !sale.transferencia_verificada });
    if (result.success) refetch();
    else if (result.error) setActionError(result.error);
  }

  // Pago mixto: alterna "verificada" solo en la línea de transferencia del detalle.
  async function toggleBreakdownTransferenciaVerificada(sale) {
    setActionError('');
    const breakdown = paymentBreakdownLines(sale).map((leg) =>
      leg.method === 'transferencia' ? { ...leg, transferencia_verificada: !leg.transferencia_verificada } : leg
    );
    const result = await put(`/api/sales/${sale.id}`, { payment_breakdown: breakdown });
    if (result.success) refetch();
    else if (result.error) setActionError(result.error);
  }

  async function handleDelete(sale) {
    setActionError('');
    const ok = await confirm(`¿Eliminar la venta "${saleProductLabel(sale)}" de ${sale.client_name}? Podrás recuperarla desde la Papelera.`, {
      title: 'Eliminar venta',
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    const result = await del(`/api/sales/${sale.id}`);
    if (result.success) refetch();
    else if (result.error) setActionError(result.error);
  }

  return (
    <Layout>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 24, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 22, margin: 0 }}>Todas Las Etiquetas</h1>
          <p style={{ color: 'var(--color-text-muted)', marginTop: 4, marginBottom: 0, fontSize: 13 }}>
            Vista general de envíos y ventas en tienda. Para crear una etiqueta de envío ve a Delivery Santiago; para una venta en tienda ve a Caja.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <BuscadorConBoton value={search} onSearch={buscarTexto} placeholder="Buscar por vendedor, cliente o producto..." width={300} loading={loading} />
          <button type="button" className="btn btn-secondary" onClick={() => setShowFilters((v) => !v)}>
            Filtros{activeFilters > 0 ? ` (${activeFilters})` : ''} {showFilters ? '▴' : '▾'}
          </button>
        </div>
      </div>

      {showFilters && <SalesFilters filters={filters} onChange={handleFiltersChange} fields={filterFields} canManage={canManage} />}

      {actionError && <div className="alert alert-error">{actionError}</div>}

      {summary && (
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 24 }}>
          <MetricsCard label="Total etiquetas" value={summary.total} />
          <MetricsCard label="Envíos" value={summary.envios} />
          <MetricsCard label="Tienda" value={summary.tienda} />
        </div>
      )}

      {loading && !data && (
        <div className="page-loading">
          <div className="spinner" />
        </div>
      )}
      <BarraCarga activo={loading && !!data} />
      {error && <div className="alert alert-error">{error}</div>}

      {data && (
        <div className={`card${loading ? ' cargando' : ''}`} style={{ padding: 20 }}>
          <div className="tabla-scroll" style={{ overflowX: 'auto' }}>
          <table className="responsive-stack tabla-fija">
            <thead>
              <tr>
                <th>Producto</th>
                <th>Cliente</th>
                <th>Vendedor</th>
                <th>Tipo</th>
                <th>Precios</th>
                <th>Cantidad</th>
                <th>Total</th>
                <th>Estado</th>
                <th>Envío</th>
                <th>Pago</th>
                <th>Fecha creación</th>
                <th>En camino / Retirado</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {data.sales.length === 0 ? (
                <tr>
                  <td colSpan={13} style={{ color: 'var(--color-text-muted)' }}>Sin ventas que coincidan</td>
                </tr>
              ) : (
                data.sales.map((s) => (
                  <tr key={s.id} className={esReprogramadoPendiente(s) ? 'fila-reprogramada' : undefined}>
                    <td data-label="Producto">{saleProductLabel(s)}{s.precio_modificado && <> <TagPrecioModificado original={s.precio_original} /></>}</td>
                    <td data-label="Cliente">{s.client_name}</td>
                    <td data-label="Vendedor">{s.vendor_name}</td>
                    <td data-label="Tipo">
                      <Badge label={tipoVentaLabel(s.tipo_venta)} color={TIPO_VENTA_LABELS[s.tipo_venta]?.color} />
                    </td>
                    <td data-label="Precios"><Badge label={priceTypeLabel(s.price_type)} color={PRICE_TYPE_LABELS[s.price_type]?.color} /></td>
                    <td data-label="Cantidad">{s.quantity}</td>
                    <td data-label="Total">{isSinCobro(s) ? '—' : formatCurrency(s.total)}</td>
                    <td data-label="Estado">
                      <Badge label={saleStatusLabel(s.status)} color={SALE_STATUS_LABELS[s.status]?.color} />
                    </td>
                    <td data-label="Envío">
                      {['ENVIO', 'ENVIO_PREPAGADO', 'ENVIO_REGION'].includes(s.tipo_venta) ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-end' }}>
                          {esReprogramadoPendiente(s) && <TagReprogramado s={s} />}
                          <Badge label={deliveryStatusLabel(s.delivery_status)} color={DELIVERY_STATUS_LABELS[s.delivery_status]?.color} />
                        </div>
                      ) : (
                        <span style={{ color: 'var(--color-text-muted)' }}>-</span>
                      )}
                    </td>
                    <td data-label="Pago">
                      {s.payment_method ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-end' }}>
                          {s.payment_method === 'mixto' ? (
                            paymentBreakdownLines(s).map((leg) => (
                              <span key={leg.method} style={{ fontSize: 12 }}>
                                {paymentMethodLabel(leg.method)}: {formatCurrency(leg.amount)}
                                {leg.method === 'transferencia' && (
                                  canManage ? (
                                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 6, fontSize: 11, color: 'var(--color-text-muted)' }}>
                                      <input type="checkbox" checked={!!leg.transferencia_verificada} onChange={() => toggleBreakdownTransferenciaVerificada(s)} />
                                      Verificada
                                    </label>
                                  ) : (
                                    <Badge
                                      label={leg.transferencia_verificada ? 'Verificada' : 'Sin verificar'}
                                      color={leg.transferencia_verificada ? 'var(--color-success)' : 'var(--color-warning)'}
                                    />
                                  )
                                )}
                              </span>
                            ))
                          ) : (
                            <>
                              <span>{paymentMethodLabel(s.payment_method)}</span>
                              {s.payment_method === 'transferencia' && (
                                canManage ? (
                                  <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--color-text-muted)' }}>
                                    <input type="checkbox" checked={!!s.transferencia_verificada} onChange={() => toggleTransferenciaVerificada(s)} />
                                    Verificada
                                  </label>
                                ) : (
                                  <Badge
                                    label={s.transferencia_verificada ? 'Verificada' : 'Sin verificar'}
                                    color={s.transferencia_verificada ? 'var(--color-success)' : 'var(--color-warning)'}
                                  />
                                )
                              )}
                            </>
                          )}
                        </div>
                      ) : (
                        <span style={{ color: 'var(--color-text-muted)' }}>-</span>
                      )}
                    </td>
                    <td data-label="Fecha creación">{formatDate(fechaRegistro(s))}</td>
                    <td data-label="En camino / Retirado">{formatDate(fechaSalida(s))}</td>
                    <td data-label="Acciones">
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        <button className="btn btn-secondary" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => setDetailSale(s)}>
                          Detalles
                        </button>
                        <button className="btn btn-secondary" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => shareSaleViaWhatsApp(s)}>
                          WhatsApp
                        </button>
                        {canManage && (
                          <button className="btn btn-secondary" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => abrirCambioVendedor(s)}>
                            Cambiar vendedor
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            className="btn btn-secondary"
                            style={{ padding: '6px 10px', fontSize: 12, color: 'var(--color-danger)', borderColor: 'var(--color-danger)' }}
                            onClick={() => handleDelete(s)}
                          >
                            Eliminar
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          </div>

          <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPageChange={setPage} />
        </div>
      )}

      {detailSale && (
        <div className="modal-overlay" onClick={() => setDetailSale(null)}>
          <div className="modal-panel" style={{ width: 560, maxHeight: '85vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 16 }}>
              <div>
                <h3 style={{ margin: '0 0 4px', fontSize: 17 }}>Detalle de la venta</h3>
                <div style={{ fontSize: 13, color: 'var(--color-text-muted)' }}>
                  {detailSale.client_name} · {detailSale.vendor_name} · Creada: {formatDate(fechaRegistro(detailSale))} · {['ENVIO', 'ENVIO_PREPAGADO', 'ENVIO_REGION'].includes(detailSale.tipo_venta) ? 'En camino' : 'Retirada'}: {formatDate(fechaSalida(detailSale))}
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8 }}>
                <Badge label={tipoVentaLabel(detailSale.tipo_venta)} color={TIPO_VENTA_LABELS[detailSale.tipo_venta]?.color} />
                <BotonCopiarEtiqueta obtenerTexto={() => textoEtiquetaVenta(detailSale)} />
              </div>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table className="responsive-stack" style={{ fontSize: 13 }}>
                <thead>
                  <tr>
                    <th>Producto</th>
                    <th>Precios</th>
                    <th>Cant.</th>
                    <th>Precio</th>
                    <th>Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  {saleLines(detailSale).map((l, i) => (
                    <tr key={i}>
                      <td data-label="Producto">{l.product_name}</td>
                      <td data-label="Precios"><PriceTypeBadge type={l.price_type} /></td>
                      <td data-label="Cant.">{l.quantity}</td>
                      <td data-label="Precio">{isSinCobro(detailSale) ? '—' : formatCurrency(l.price)}{l.precio_modificado && <> <TagPrecioModificado original={l.precio_original} /></>}</td>
                      <td data-label="Subtotal">{isSinCobro(detailSale) ? '—' : formatCurrency(Number(l.quantity) * Number(l.price))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ marginTop: 12, textAlign: 'right', fontSize: 14, lineHeight: 1.7 }}>
              {isSinCobro(detailSale) ? (
                <div style={{ color: 'var(--color-text-muted)' }}>Sin cobro · {deliveryTypeLabel(detailSale.delivery_type)}</div>
              ) : (
                <>
                  {detailSale.precio_envio !== null && detailSale.precio_envio !== undefined && Number(detailSale.precio_envio) > 0 && (
                    <div style={{ color: 'var(--color-text-muted)' }}>Envío: {formatCurrency(detailSale.precio_envio)}</div>
                  )}
                  <div style={{ fontSize: 17, fontWeight: 700 }}>Total: {formatCurrency(detailSale.total)}</div>
                  {detailSale.comision !== null && detailSale.comision !== undefined && (
                    <div style={{ color: 'var(--color-text-muted)' }}>Comisión: {formatCurrency(detailSale.comision)}</div>
                  )}
                </>
              )}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 16, fontSize: 13 }}>
              <Badge label={saleStatusLabel(detailSale.status)} color={SALE_STATUS_LABELS[detailSale.status]?.color} />
              <PriceTypeBadge type={detailSale.price_type} />
              {detailSale.payment_method === 'mixto' ? (
                <span>Pago: {paymentBreakdownLines(detailSale).map((l) => `${paymentMethodLabel(l.method)} ${formatCurrency(l.amount)}`).join(' + ')}</span>
              ) : (
                detailSale.payment_method && <span>Pago: {paymentMethodLabel(detailSale.payment_method)}</span>
              )}
              {['ENVIO', 'ENVIO_PREPAGADO', 'ENVIO_REGION'].includes(detailSale.tipo_venta) && (
                <Badge label={deliveryStatusLabel(detailSale.delivery_status)} color={DELIVERY_STATUS_LABELS[detailSale.delivery_status]?.color} />
              )}
            </div>
            {(detailSale.address || detailSale.comuna) && (
              <div style={{ marginTop: 12, fontSize: 13, color: 'var(--color-text-muted)' }}>
                {[detailSale.address, detailSale.comuna, detailSale.region].filter(Boolean).join(', ')}
              </div>
            )}
            {detailSale.notes && <div style={{ marginTop: 8, fontSize: 13, color: 'var(--color-text-muted)' }}>Notas: {detailSale.notes}</div>}

            <button type="button" className="btn btn-secondary" style={{ width: '100%', marginTop: 20 }} onClick={() => setDetailSale(null)}>
              Cerrar
            </button>
          </div>
        </div>
      )}

      {vendorSale && (
        <div className="modal-overlay" onClick={() => !guardandoVendedor && setVendorSale(null)}>
          <form className="modal-panel" style={{ width: 440, maxHeight: '85vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()} onSubmit={guardarCambioVendedor}>
            <h3 style={{ margin: '0 0 4px', fontSize: 17 }}>Cambiar vendedor</h3>
            <div style={{ fontSize: 13, color: 'var(--color-text-muted)', marginBottom: 16 }}>
              Venta #{vendorSale.id} · {vendorSale.client_name} · {saleProductLabel(vendorSale)}
            </div>
            {vendorError && <div className="alert alert-error">{vendorError}</div>}
            <div className="form-field">
              <label>Vendedor actual</label>
              <input value={vendorSale.vendor_name || ''} disabled />
            </div>
            <div className="form-field">
              <label>Nuevo vendedor</label>
              <SearchableSelect
                value={nuevoVendedor}
                onChange={setNuevoVendedor}
                options={vendorOptions.filter((o) => o.value !== vendorSale.vendor_id)}
                placeholder="Selecciona un vendedor"
              />
            </div>
            {vendorSale.comision !== null && vendorSale.comision !== undefined && !isSinCobro(vendorSale) && (
              <div style={{ fontSize: 13, color: 'var(--color-text-muted)', lineHeight: 1.5, marginBottom: 16 }}>
                La comisión de esta venta ({formatCurrency(vendorSale.comision)}) se le quita a {vendorSale.vendor_name} y se le suma al nuevo
                vendedor. Si tiene otro porcentaje de comisión, el monto se ajusta a ese porcentaje.
              </div>
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={() => setVendorSale(null)} disabled={guardandoVendedor}>Cancelar</button>
              <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={guardandoVendedor || !nuevoVendedor}>
                {guardandoVendedor ? 'Guardando...' : 'Cambiar vendedor'}
              </button>
            </div>
          </form>
        </div>
      )}

      {confirmDialog}
    </Layout>
  );
}
