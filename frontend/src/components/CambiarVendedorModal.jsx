import { useMemo, useState } from 'react';
import SearchableSelect from './SearchableSelect';
import useFetch from '../hooks/useFetch';
import useApi from '../hooks/useApi';
import { formatCurrency } from '../utils/format';
import { isSinCobro } from '../utils/labels';

// Cambia el vendedor de una venta ya registrada: la comisión se le quita al anterior y se le suma al nuevo
// (el servidor la ajusta al porcentaje del nuevo vendedor). Se monta solo mientras hay una venta elegida.
// sale necesita: id, client_name, vendor_id, vendor_name, comision, y product_name o items.
export default function CambiarVendedorModal({ sale, onClose, onDone }) {
  const { put } = useApi();
  const { data: usersData } = useFetch('/api/users');
  const [nuevoVendedor, setNuevoVendedor] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const opciones = useMemo(
    () => (usersData?.users || [])
      .filter((u) => u.role === 'vendedor' && u.is_active && u.id !== sale.vendor_id)
      .map((u) => ({ value: u.id, label: u.name })),
    [usersData, sale.vendor_id]
  );

  const producto = Array.isArray(sale.items) && sale.items.length > 1 ? `${sale.items.length} productos` : sale.product_name;

  async function guardar(e) {
    e.preventDefault();
    if (!nuevoVendedor) return setError('Selecciona el vendedor al que se asigna la venta');
    setGuardando(true);
    setError('');
    const result = await put(`/api/sales/${sale.id}/vendor`, { vendor_id: Number(nuevoVendedor) });
    setGuardando(false);
    if (result.success) onDone();
    else setError(result.error || 'No se pudo cambiar el vendedor');
  }

  return (
    <div className="modal-overlay" onClick={() => !guardando && onClose()}>
      <form className="modal-panel" style={{ width: 440, maxHeight: '85vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()} onSubmit={guardar}>
        <h3 style={{ margin: '0 0 4px', fontSize: 17 }}>Cambiar vendedor</h3>
        <div style={{ fontSize: 13, color: 'var(--color-text-muted)', marginBottom: 16 }}>
          Venta #{sale.id} · {sale.client_name} · {producto}
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-field">
          <label>Vendedor actual</label>
          <input value={sale.vendor_name || ''} disabled />
        </div>
        <div className="form-field">
          <label>Nuevo vendedor</label>
          <SearchableSelect value={nuevoVendedor} onChange={setNuevoVendedor} options={opciones} placeholder="Selecciona un vendedor" />
        </div>
        {sale.comision !== null && sale.comision !== undefined && !isSinCobro(sale) && (
          <div style={{ fontSize: 13, color: 'var(--color-text-muted)', lineHeight: 1.5, marginBottom: 16 }}>
            La comisión de esta venta ({formatCurrency(sale.comision)}) se le quita a {sale.vendor_name} y se le suma al nuevo
            vendedor. Si tiene otro porcentaje de comisión, el monto se ajusta a ese porcentaje.
          </div>
        )}
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={onClose} disabled={guardando}>Cancelar</button>
          <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={guardando || !nuevoVendedor}>
            {guardando ? 'Guardando...' : 'Cambiar vendedor'}
          </button>
        </div>
      </form>
    </div>
  );
}
