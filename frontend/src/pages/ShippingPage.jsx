import BotonCopiarEtiqueta from '../components/BotonCopiarEtiqueta';
import ProductosDeVenta from '../components/ProductosDeVenta';
import { textoEtiquetaVenta } from '../utils/etiquetaTexto';
import { lineaParaEnviar } from '../utils/precioLinea';
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import FilaEnvio from '../components/FilaEnvio';
import Pagination from '../components/Pagination';
import usePaginaLocal from '../hooks/usePaginaLocal';
import FormPaso from '../components/FormPaso';
import NotaOpcional from '../components/NotaOpcional';
import ResumenFormulario, { pasoResumen } from '../components/ResumenFormulario';
import { irAlPrimerError } from '../utils/formulario';
import useBorrador from '../hooks/useBorrador';
import useRepreciarBorrador from '../hooks/useRepreciarBorrador';
import useEventoEstable from '../hooks/useEventoEstable';
import Layout from '../components/Layout';
import Badge from '../components/Badge';
import LabelPrint from '../components/LabelPrint';
import LabelPrintBatch from '../components/LabelPrintBatch';
import MotivoDialog, { DESPACHO_OPCIONES } from '../components/MotivoDialog';
import TagReprogramado from '../components/TagReprogramado';
import { esReprogramadoPendiente } from '../utils/fechas';
import { showNewSale } from '../store/useNuevaVentaStore';
import SearchableSelect from '../components/SearchableSelect';
import TablaCompacta from '../components/TablaCompacta';
import VistaToggle from '../components/VistaToggle';
import useVistaCompacta from '../hooks/useVistaCompacta';
import SalesFilters, { EMPTY_FILTERS, filtersToQuery, countActiveFilters } from '../components/SalesFilters';
import ShipmentItemsInput from '../components/ShipmentItemsInput';
import useFetch from '../hooks/useFetch';
import useApi from '../hooks/useApi';
import useAuth from '../hooks/useAuth';
import useConfirm from '../hooks/useConfirm';
import useDebouncedValue from '../hooks/useDebouncedValue';
import { formatCurrency, formatDate } from '../utils/format';
import { productPrice } from '../utils/priceType';
import { DELIVERY_STATUS_LABELS, DELIVERY_STATUS_OPTIONS, DELIVERY_TYPE_LABELS, DELIVERY_TYPE_OPTIONS, deliveryStatusLabel, deliveryTypeLabel, isSinCobro } from '../utils/labels';
import BuscadorConBoton from '../components/BuscadorConBoton';
import BarraCarga from '../components/BarraCarga';
import TagPrecioModificado from '../components/TagPrecioModificado';

// Cancelar o reprogramar un envío exige dejar el motivo (lo ve el vendedor).
const MOTIVO_STATUSES = ['cancelado', 'reprogramado'];

const FREE_PRODUCT_OPTION = [{ value: '__free__', label: 'Producto libre (no registrado)' }];

const FILAS_POR_PAGINA = 40;

const emptyCreateForm = {
  vendor_id: '',
  nombre: '',
  apellido: '',
  items: [],
  comuna: '',
  precio_envio: '',
  address: '',
  phone: '',
  notes: '',
};

export default function ShippingPage() {
  const { user } = useAuth();
  const canManage = user.role === 'operador' || user.role === 'admin' || user.role === 'caja';
  const isAdmin = user.role === 'admin';
  const canCreate = user.role !== 'escaneo';

  const [search, setSearch] = useState('');

  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const debouncedFilters = useDebouncedValue(filters);
  const filtersQuery = filtersToQuery(debouncedFilters);
  const activeFilters = countActiveFilters(filters);
  // El personal filtra por vendedor/operador/courier/pago; un vendedor ve el equipo pero no los datos de caja de otros.
  const filterFields = canManage
    ? ['vendedor_id', 'operador_id', 'cliente', 'desde', 'hasta', 'forma_pago', 'tipo_envio', 'courier_id']
    : ['cliente', 'desde', 'hasta', 'tipo_envio'];

  const { data, loading, error, refetch } = useFetch(
    `/api/sales?tipo_venta=ENVIO,ENVIO_PREPAGADO&equipo=1&search=${encodeURIComponent(search)}&${filtersQuery}`,
    { deps: [search, filtersQuery] }
  );
  const { data: usersData } = useFetch('/api/users', { enabled: canManage });
  const { data: productsData } = useFetch('/api/products/catalog');
  const { data: shippingCostsData } = useFetch('/api/shipping-costs');
  const { data: couriersData } = useFetch('/api/couriers', { enabled: canManage });
  const { post, put, del, loading: saving, error: saveError } = useApi();
  const { confirm, dialog: confirmDialog } = useConfirm();

  const [statusFilter, setStatusFilter] = useState('todos');
  // Vista completa (todos los datos y acciones) o compacta (cliente, vendedor, producto y día/mes). Se recuerda.
  const [compacta, setCompactaVista] = useVistaCompacta('teno_delivery_vista');
  function cambiarVista(esCompacta) {
    setCompactaVista(esCompacta);
    if (esCompacta) setSelectedIds([]); // la vista compacta no tiene casillas: no dejar una selección oculta
  }
  const [selectedIds, setSelectedIds] = useState([]);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [bulkStatusPanel, setBulkStatusPanel] = useState(false);
  const [bulkStatusValue, setBulkStatusValue] = useState('en_camino');
  const [bulkTypePanel, setBulkTypePanel] = useState(false);
  const [bulkTypeValue, setBulkTypeValue] = useState('delivery');
  const [typeMenuId, setTypeMenuId] = useState(null);
  const [motivoPrompt, setMotivoPrompt] = useState(null); // { sale?, status }: pide el motivo antes de cancelar/reprogramar
  const [printSale, setPrintSale] = useState(null);
  const [printBatch, setPrintBatch] = useState(null);
  const [editingSale, setEditingSale] = useState(null);
  const [editForm, setEditForm] = useState(null);
  // El formulario de crear etiqueta se guarda como borrador: no se pierde si el teléfono descarta la pestaña al minimizar.
  const [showCreateForm, setShowCreateForm] = useBorrador('delivery.abierto', false);
  const [createForm, setCreateForm, borradorRestaurado] = useBorrador('delivery.form', emptyCreateForm);
  useRepreciarBorrador(borradorRestaurado, productsData?.products, (fn) => setCreateForm((f) => ({ ...f, items: fn(f.items) })));

  // Acceso directo "Nueva etiqueta" del dashboard: llega con state.abrirFormulario y despliega el formulario.
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (!location.state?.abrirFormulario) return;
    if (canCreate) setShowCreateForm(true);
    navigate(location.pathname, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state]);
  const [actionError, setActionError] = useState('');

  const vendedores = (usersData?.users || []).filter((u) => u.role === 'vendedor' && u.is_active);
  const vendorOptions = useMemo(() => vendedores.map((v) => ({ value: v.id, label: v.name })), [vendedores]);
  const editProductOptions = useMemo(
    () => (productsData?.products || []).map((p) => ({ value: p.id, label: `${p.title} · ${formatCurrency(productPrice(p, editingSale?.price_type))}${p.agotado ? ' (agotado)' : ''}` })),
    [productsData, editingSale]
  );

  const shipments = useMemo(() => {
    const all = (data?.sales || []).filter((s) => ['ENVIO', 'ENVIO_PREPAGADO'].includes(s.tipo_venta));
    if (statusFilter === 'todos') return all;
    return all.filter((s) => s.delivery_status === statusFilter);
  }, [data, statusFilter]);

  // Solo se dibujan 40 envíos por página (Anterior / Siguiente): cientos de filas con listas desplegables
  // hacían muy lenta la carga en el iPhone. La búsqueda, los filtros y la selección usan siempre la lista completa.
  const { pagina, totalPaginas, visibles: shipmentsVisibles, irA: irAPagina } = usePaginaLocal(shipments, FILAS_POR_PAGINA, [search, filtersQuery, statusFilter]);

  const allSelected = shipments.length > 0 && selectedIds.length === shipments.length;
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const couriers = useMemo(() => couriersData?.couriers || [], [couriersData]);

  const toggleSelect = useEventoEstable((id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  });
  const toggleTypeMenu = useEventoEstable((id) => setTypeMenuId((actual) => (actual === id ? null : id)));

  function toggleSelectAll() {
    setSelectedIds(allSelected ? [] : shipments.map((s) => s.id));
  }

  const handleStatusChange = useEventoEstable(async (sale, newStatus, motivo, fecha, despacho) => {
    if (MOTIVO_STATUSES.includes(newStatus) && !motivo) {
      setMotivoPrompt({ sale, status: newStatus });
      return;
    }
    setActionError('');
    const result = await put(`/api/sales/${sale.id}/status`, { status: newStatus, motivo, fecha_reprogramada: fecha, despacho });
    if (result.success) {
      setMotivoPrompt(null);
      refetch();
    } else if (result.error && !motivo) {
      setActionError(result.error);
    }
  });

  // Tipo de envío (delivery/solo envío pagado/etc.): independiente del estado de
  // entrega, no lo pisa ni es pisado por él.
  async function handleDeliveryTypeChange(sale, deliveryType) {
    setActionError('');
    const result = await put(`/api/sales/${sale.id}/delivery-type`, { delivery_type: deliveryType });
    if (result.success) refetch();
    else if (result.error) setActionError(result.error);
  }

  const cambiarTipoDesdeMenu = useEventoEstable((sale, deliveryType) => {
    handleDeliveryTypeChange(sale, deliveryType);
    setTypeMenuId(null);
  });

  const handleCourierChange = useEventoEstable(async (sale, courierId) => {
    setActionError('');
    const result = await put(`/api/sales/${sale.id}/courier`, { courier_id: courierId || null });
    if (result.success) refetch();
    else if (result.error) setActionError(result.error);
  });

  async function applyBulkStatus(status, motivo, fecha, despacho) {
    if (MOTIVO_STATUSES.includes(status) && !motivo) {
      setMotivoPrompt({ status });
      return;
    }
    setActionError('');
    const result = await put('/api/sales/batch-status', { ids: selectedIds, status, motivo, fecha_reprogramada: fecha, despacho });
    if (result.success) {
      setSelectedIds([]);
      setBulkStatusPanel(false);
      setActionsOpen(false);
      setMotivoPrompt(null);
      refetch();
    } else if (result.error && !motivo) {
      setActionError(result.error);
    }
  }

  async function applyBulkDeliveryType(deliveryType) {
    setActionError('');
    const result = await put('/api/sales/batch-delivery-type', { ids: selectedIds, delivery_type: deliveryType });
    if (result.success) {
      setSelectedIds([]);
      setBulkTypePanel(false);
      setActionsOpen(false);
      refetch();
    } else if (result.error) {
      setActionError(result.error);
    }
  }

  const handleDelete = useEventoEstable(async (sale) => {
    setActionError('');
    const ok = await confirm(`¿Eliminar el envío "${sale.product_name}" de ${sale.client_name}? Podrás recuperarlo desde la Papelera.`, {
      title: 'Eliminar envío',
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    const result = await del(`/api/sales/${sale.id}`);
    if (result.success) refetch();
    else if (result.error) setActionError(result.error);
  });

  function openBulkPrint() {
    const selected = shipments.filter((s) => selectedIds.includes(s.id));
    setPrintBatch(selected);
    setActionsOpen(false);
  }

  const openEdit = useEventoEstable((sale) => {
    setEditingSale(sale);
    // Si el nombre del producto coincide con uno del catálogo se preselecciona;
    // si no, se trata como producto libre (nombre escrito a mano).
    const matchingProduct = (productsData?.products || []).find((p) => p.title === sale.product_name);
    setEditForm({
      vendor_id: String(sale.vendor_id),
      client_name: sale.client_name,
      productSelection: matchingProduct ? String(matchingProduct.id) : '__free__',
      product_name: sale.product_name,
      quantity: sale.quantity,
      price: sale.total,
      address: sale.address || '',
      comuna: sale.comuna || '',
      phone: sale.phone || '',
      notes: sale.notes || '',
    });
  });

  async function handleEditSubmit(e) {
    e.preventDefault();
    const quantity = Number(editForm.quantity);
    // El campo "Monto total" es el total, no el precio unitario que espera el backend.
    const price = Number(editForm.price) / quantity;
    const payload = {
      product_name: editForm.product_name,
      quantity,
      price,
      address: editForm.address,
      comuna: editForm.comuna,
      phone: editForm.phone,
      notes: editForm.notes,
    };
    if (canManage) payload.vendor_id = Number(editForm.vendor_id);

    const result = await put(`/api/sales/${editingSale.id}`, payload);
    if (result.success) {
      setEditingSale(null);
      refetch();
    }
  }

  function handleComunaChange(comuna) {
    const match = (shippingCostsData?.costos || []).find((c) => c.comuna === comuna);
    setCreateForm({ ...createForm, comuna, precio_envio: match ? String(match.precio) : createForm.precio_envio });
  }

  function handleEditProductSelect(value) {
    if (value === '__free__') {
      setEditForm({ ...editForm, productSelection: value, product_name: '' });
      return;
    }
    const product = (productsData?.products || []).find((p) => String(p.id) === value);
    setEditForm({ ...editForm, productSelection: value, product_name: product ? product.title : '' });
  }

  const precioProductoCreate = createForm.items.reduce((sum, i) => sum + i.quantity * i.price, 0);

  // Qué falta para guardar, por paso. Se muestra en el resumen y, después de intentar guardar, en rojo en cada campo.
  const [intento, setIntento] = useState(false);
  useEffect(() => { if (!showCreateForm) setIntento(false); }, [showCreateForm]);
  const sinVendedor = canManage && !createForm.vendor_id;
  const sinNombre = !createForm.nombre.trim();
  const sinApellido = !createForm.apellido.trim();
  const sinProductos = createForm.items.length === 0;
  const precioInvalido = createForm.items.some((i) => !(Number(i.price) > 0));
  const sinComuna = !createForm.comuna;
  const sinEnvio = canManage && (createForm.precio_envio === '' || !(Number(createForm.precio_envio) >= 0));
  const sinDireccion = !createForm.address.trim();
  const sinTelefono = !createForm.phone.trim();
  const faltanCliente = [sinVendedor && 'vendedor', sinNombre && 'nombre', sinApellido && 'apellido'].filter(Boolean);
  const faltanProductos = [sinProductos && 'productos', precioInvalido && 'precio de un producto'].filter(Boolean);
  const faltanEntrega = [sinComuna && 'comuna', sinEnvio && 'precio de envío', sinTelefono && 'teléfono', sinDireccion && 'dirección'].filter(Boolean);
  const pasosResumen = [pasoResumen('Cliente', faltanCliente), pasoResumen('Productos', faltanProductos), pasoResumen('Entrega', faltanEntrega)];
  const precioEnvioCreate = Number(createForm.precio_envio) || 0;
  const cantidadProductosCreate = createForm.items.reduce((sum, i) => sum + Number(i.quantity), 0);
  const campoConError = (falta) => `form-field${intento && falta ? ' con-error' : ''}`;
  const mensajeError = (falta, texto) => (intento && falta ? <div className="campo-error">{texto}</div> : null);

  async function handleCreateSubmit(e) {
    e.preventDefault();
    if (faltanCliente.length + faltanProductos.length + faltanEntrega.length > 0) {
      setIntento(true);
      irAlPrimerError();
      return;
    }
    const payload = {
      tipo_venta: 'ENVIO',
      items: createForm.items.map(lineaParaEnviar).map(({ product_name, quantity, price, price_type, precio_modificado, precio_original }) => ({ product_name, quantity, price, price_type, precio_modificado, precio_original })),
      precio_envio: Number(createForm.precio_envio) || 0,
      address: createForm.address,
      comuna: createForm.comuna,
      phone: createForm.phone,
      notes: createForm.notes,
      client: { name: `${createForm.nombre.trim()} ${createForm.apellido.trim()}` },
    };
    if (canManage) payload.vendor_id = Number(createForm.vendor_id);

    const result = await post('/api/sales', payload);
    if (result.success) {
      // Animación de "¡Nueva venta!" para el vendedor que registra un delivery
      if (user.role === 'vendedor') {
        const sale = result.data?.sale;
        showNewSale({ type: 'delivery', seller: user.name, orderId: sale?.id, total: Number(sale?.total) });
      }
      setCreateForm(emptyCreateForm);
      setShowCreateForm(false);
      refetch();
    }
  }

  return (
    <Layout>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, flexWrap: 'wrap', gap: 12 }}>
        <h1 style={{ fontSize: 22, margin: 0 }}>Delivery Santiago</h1>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <BuscadorConBoton value={search} onSearch={setSearch} placeholder="Buscar por vendedor, cliente, producto, comuna..." loading={loading} />
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ padding: '8px 12px', borderRadius: 6, border: '1px solid var(--color-border)' }}>
            <option value="todos">Todos los estados</option>
            {DELIVERY_STATUS_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>{deliveryStatusLabel(opt)}</option>
            ))}
          </select>
          <button type="button" className="btn btn-secondary" onClick={() => setShowFilters((v) => !v)}>
            Filtros{activeFilters > 0 ? ` (${activeFilters})` : ''} {showFilters ? '▴' : '▾'}
          </button>

          {canManage && (
            <>
              <div style={{ position: 'relative' }}>
                <button
                  className="btn btn-secondary"
                  disabled={selectedIds.length === 0}
                  onClick={() => setActionsOpen((v) => !v)}
                >
                  Acciones ({selectedIds.length}) ▾
                </button>
                {actionsOpen && selectedIds.length > 0 && (
                  <div className="card" style={{ position: 'absolute', top: '110%', right: 0, padding: 8, width: 220, zIndex: 20 }}>
                    <button
                      className="btn btn-secondary"
                      style={{ width: '100%', justifyContent: 'flex-start', marginBottom: 4 }}
                      onClick={() => setBulkStatusPanel((v) => !v)}
                    >
                      Editar estado
                    </button>
                    {bulkStatusPanel && (
                      <div style={{ display: 'flex', gap: 6, padding: '6px 4px 10px' }}>
                        <select
                          value={bulkStatusValue}
                          onChange={(e) => setBulkStatusValue(e.target.value)}
                          style={{ flex: 1, fontSize: 12, padding: '4px 6px', borderRadius: 4, border: '1px solid var(--color-border)' }}
                        >
                          {DELIVERY_STATUS_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>{deliveryStatusLabel(opt)}</option>
                          ))}
                        </select>
                        <button className="btn btn-primary" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => applyBulkStatus(bulkStatusValue)}>
                          Aplicar
                        </button>
                      </div>
                    )}
                    <button
                      className="btn btn-secondary"
                      style={{ width: '100%', justifyContent: 'flex-start', marginBottom: 4 }}
                      onClick={() => setBulkTypePanel((v) => !v)}
                    >
                      Tipo de envío
                    </button>
                    {bulkTypePanel && (
                      <div style={{ display: 'flex', gap: 6, padding: '6px 4px 10px' }}>
                        <select
                          value={bulkTypeValue}
                          onChange={(e) => setBulkTypeValue(e.target.value)}
                          style={{ flex: 1, fontSize: 12, padding: '4px 6px', borderRadius: 4, border: '1px solid var(--color-border)' }}
                        >
                          {DELIVERY_TYPE_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>{deliveryTypeLabel(opt)}</option>
                          ))}
                        </select>
                        <button className="btn btn-primary" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => applyBulkDeliveryType(bulkTypeValue)}>
                          Aplicar
                        </button>
                      </div>
                    )}
                    <button
                      className="btn btn-secondary"
                      style={{ width: '100%', justifyContent: 'flex-start' }}
                      onClick={openBulkPrint}
                    >
                      Imprimir etiquetas
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          {canCreate && (
            <button className="btn btn-primary" onClick={() => setShowCreateForm((v) => !v)}>
              {showCreateForm ? 'Cancelar' : 'Nueva etiqueta'}
            </button>
          )}
        </div>
      </div>

      {actionError && <div className="alert alert-error">{actionError}</div>}

      {showFilters && <SalesFilters filters={filters} onChange={setFilters} fields={filterFields} canManage={canManage} />}

      {showCreateForm && (
        <form onSubmit={handleCreateSubmit} className="card form-etiqueta" noValidate>
          {saveError && <div className="alert alert-error">{saveError}</div>}
          <div className="form-etiqueta__grid">
            <div className="form-etiqueta__pasos">
              <FormPaso numero={1} titulo="Cliente" error={intento && faltanCliente.length > 0}>
                <div className="form-fila form-fila--cliente">
                  <div className={campoConError(sinVendedor)}>
                    <label>Vendedor</label>
                    {canManage ? (
                      <SearchableSelect
                        value={createForm.vendor_id}
                        onChange={(v) => setCreateForm({ ...createForm, vendor_id: v })}
                        options={vendorOptions}
                        placeholder="Selecciona un vendedor"
                      />
                    ) : (
                      <input value={user.name} disabled />
                    )}
                    {mensajeError(sinVendedor, 'Falta el vendedor')}
                  </div>
                  <div className={campoConError(sinNombre)}>
                    <label>Nombre</label>
                    <input placeholder="Nombre" value={createForm.nombre} onChange={(e) => setCreateForm({ ...createForm, nombre: e.target.value })} />
                    {mensajeError(sinNombre, 'Falta el nombre')}
                  </div>
                  <div className={campoConError(sinApellido)}>
                    <label>Apellido</label>
                    <input placeholder="Apellido" value={createForm.apellido} onChange={(e) => setCreateForm({ ...createForm, apellido: e.target.value })} />
                    {mensajeError(sinApellido, 'Falta el apellido')}
                  </div>
                </div>
              </FormPaso>

              <ShipmentItemsInput
                numero={2}
                error={intento && faltanProductos.length > 0}
                canEditPrice={canManage}
                allowMayor
                hideSol={user.role === 'vendedor'}
                blockAgotado={user.role === 'vendedor'}
                products={productsData?.products || []}
                items={createForm.items}
                onChange={(items) => setCreateForm({ ...createForm, items })}
              />

              <FormPaso numero={3} titulo="Entrega" error={intento && faltanEntrega.length > 0}>
                <div className="form-fila form-fila--2">
                  <div className={campoConError(sinComuna)}>
                    <label>Comuna</label>
                    <select value={createForm.comuna} onChange={(e) => handleComunaChange(e.target.value)}>
                      <option value="">Selecciona una comuna</option>
                      {(shippingCostsData?.costos || []).map((c) => (
                        <option key={c.id} value={c.comuna}>{c.comuna} · {formatCurrency(c.precio)}</option>
                      ))}
                    </select>
                    {mensajeError(sinComuna, 'Falta la comuna')}
                  </div>
                  <div className={campoConError(sinTelefono)}>
                    <label>Teléfono</label>
                    <input type="tel" inputMode="tel" placeholder="+56 9 1234 5678" value={createForm.phone} onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })} />
                    {mensajeError(sinTelefono, 'Falta el teléfono')}
                  </div>
                </div>
                <div className="form-fila">
                  <div className={campoConError(sinDireccion)}>
                    <label>Dirección</label>
                    <input placeholder="Calle y número, depto" value={createForm.address} onChange={(e) => setCreateForm({ ...createForm, address: e.target.value })} />
                    {mensajeError(sinDireccion, 'Falta la dirección')}
                  </div>
                </div>
                {canManage && (
                  <div className="form-fila form-fila--2">
                    <div className={campoConError(sinEnvio)}>
                      <label>Precio envío</label>
                      <input type="number" inputMode="numeric" min="0" value={createForm.precio_envio} onChange={(e) => setCreateForm({ ...createForm, precio_envio: e.target.value })} />
                      {mensajeError(sinEnvio, 'Falta el precio de envío')}
                    </div>
                  </div>
                )}
                <NotaOpcional value={createForm.notes} onChange={(notes) => setCreateForm({ ...createForm, notes })} />
              </FormPaso>
            </div>

            <ResumenFormulario
              lineas={[
                { etiqueta: `Productos (${cantidadProductosCreate})`, valor: formatCurrency(precioProductoCreate) },
                { etiqueta: createForm.comuna ? `Envío · ${createForm.comuna}` : 'Envío', valor: createForm.comuna || canManage ? formatCurrency(precioEnvioCreate) : '—' },
              ]}
              total={precioProductoCreate + precioEnvioCreate}
              totalNota={createForm.comuna || canManage ? 'incluye envío' : 'envío aparte'}
              textoBoton="Guardar etiqueta"
              guardando={saving}
              pasos={pasosResumen}
            />
          </div>
        </form>
      )}

      {loading && !data && (
        <div className="page-loading">
          <div className="spinner" />
        </div>
      )}
      <BarraCarga activo={loading && !!data} />
      {error && <div className="alert alert-error">{error}</div>}

      <VistaToggle compacta={compacta} onChange={cambiarVista} />

      {data && compacta && (
        <div className={`card${loading ? ' cargando' : ''}`} style={{ padding: 20 }}>
          <TablaCompacta rows={shipmentsVisibles} vacio="Sin envíos que coincidan con el filtro" conEstado />
          <Pagination page={pagina} totalPages={totalPaginas} total={shipments.length} onPageChange={irAPagina} />
        </div>
      )}

      {data && !compacta && (
        <div className={`card${loading ? ' cargando' : ''}`} style={{ padding: 20 }}>
          <table className="responsive-stack tabla-fija">
            <thead>
              <tr>
                {canManage && (
                  <th style={{ width: 24 }}>
                    <input type="checkbox" checked={allSelected} onChange={toggleSelectAll} />
                  </th>
                )}
                <th>Producto</th>
                <th>Cliente</th>
                <th>Vendedor</th>
                <th>Dirección</th>
                <th>Comuna</th>
                <th>Total</th>
                <th>Comisión</th>
                <th>Courier</th>
                <th>Estado</th>
                <th>Fecha creación</th>
                <th>Fecha en camino</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {shipments.length === 0 ? (
                <tr>
                  <td colSpan={canManage ? 13 : 12} style={{ color: 'var(--color-text-muted)' }}>Sin envíos que coincidan con el filtro</td>
                </tr>
              ) : (
                shipmentsVisibles.map((s) => (
                  <FilaEnvio
                    key={s.id}
                    s={s}
                    canManage={canManage}
                    isAdmin={isAdmin}
                    seleccionado={selectedSet.has(s.id)}
                    menuTipoAbierto={typeMenuId === s.id}
                    couriers={couriers}
                    onToggleSelect={toggleSelect}
                    onCourierChange={handleCourierChange}
                    onStatusChange={handleStatusChange}
                    onToggleTypeMenu={toggleTypeMenu}
                    onTypeChange={cambiarTipoDesdeMenu}
                    onEdit={openEdit}
                    onPrint={setPrintSale}
                    onDelete={handleDelete}
                  />
                ))
              )}
            </tbody>
          </table>
          <Pagination page={pagina} totalPages={totalPaginas} total={shipments.length} onPageChange={irAPagina} />
        </div>
      )}

      <MotivoDialog
        open={!!motivoPrompt}
        status={motivoPrompt?.status}
        count={motivoPrompt?.sale ? 1 : selectedIds.length}
        saving={saving}
        error={motivoPrompt ? saveError : ''}
        onCancel={() => setMotivoPrompt(null)}
        onConfirm={(motivo, fecha, despacho) => (motivoPrompt.sale
          ? handleStatusChange(motivoPrompt.sale, motivoPrompt.status, motivo, fecha, despacho)
          : applyBulkStatus(motivoPrompt.status, motivo, fecha, despacho))}
      />

      {printSale && <LabelPrint sale={printSale} onClose={() => setPrintSale(null)} onPrinted={refetch} />}
      {printBatch && <LabelPrintBatch sales={printBatch} onClose={() => setPrintBatch(null)} onPrinted={refetch} />}

      {editingSale && editForm && (
        <div className="modal-overlay">
          <form className="modal-panel" style={{ width: 460, maxHeight: '85vh', overflowY: 'auto' }} onSubmit={handleEditSubmit}>
            <h3 style={{ margin: '0 0 16px', fontSize: 16 }}>Editar envío</h3>
            {saveError && <div className="alert alert-error">{saveError}</div>}

            {canManage && (
              <div className="form-field">
                <label>Vendedor</label>
                <SearchableSelect
                  value={editForm.vendor_id}
                  onChange={(v) => setEditForm({ ...editForm, vendor_id: v })}
                  options={vendorOptions}
                  placeholder="Selecciona un vendedor"
                  required
                />
              </div>
            )}
            <div className="form-field">
              <label>Cliente</label>
              <input value={editForm.client_name} disabled />
            </div>
            {editingSale.items ? (
              <div className="form-field">
                <label>Productos</label>
                <ProductosDeVenta sale={editingSale} />
                <div style={{ fontSize: 12, color: 'var(--color-text-muted)', marginTop: 4 }}>
                  Este envío tiene varios productos con su propio tipo de precio; no se pueden editar aquí.
                </div>
              </div>
            ) : (
              <>
            <div className="form-field">
              <label>Producto</label>
              <SearchableSelect
                value={editForm.productSelection}
                onChange={handleEditProductSelect}
                options={editProductOptions}
                pinnedOptions={FREE_PRODUCT_OPTION}
                placeholder="Selecciona un producto"
                required
              />
              {editForm.productSelection === '__free__' && (
                <input
                  placeholder="Nombre del producto"
                  value={editForm.product_name}
                  onChange={(e) => setEditForm({ ...editForm, product_name: e.target.value })}
                  style={{ marginTop: 8 }}
                  required
                />
              )}
            </div>
            <div className="form-field">
              <label>Cantidad</label>
              <input type="number" min="1" value={editForm.quantity} onChange={(e) => setEditForm({ ...editForm, quantity: e.target.value })} required />
            </div>
            {!isSinCobro(editingSale) && (
              <div className="form-field">
                <label>Monto total</label>
                <input type="number" min="0" value={editForm.price} onChange={(e) => setEditForm({ ...editForm, price: e.target.value })} required />
              </div>
            )}
              </>
            )}
            <div className="form-field">
              <label>Dirección</label>
              <input value={editForm.address} onChange={(e) => setEditForm({ ...editForm, address: e.target.value })} />
            </div>
            <div className="form-field">
              <label>Comuna</label>
              <input value={editForm.comuna} onChange={(e) => setEditForm({ ...editForm, comuna: e.target.value })} />
            </div>
            <div className="form-field">
              <label>Teléfono</label>
              <input value={editForm.phone} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} />
            </div>
            <div className="form-field">
              <label>Notas</label>
              <textarea rows={2} value={editForm.notes} onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })} />
            </div>
            <div style={{ display: 'flex', gap: 12 }}>
              <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={saving}>
                {saving ? 'Guardando...' : 'Guardar'}
              </button>
              <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={() => setEditingSale(null)}>Cancelar</button>
            </div>
          </form>
        </div>
      )}

      {confirmDialog}
    </Layout>
  );
}
