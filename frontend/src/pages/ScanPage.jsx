import { useRef, useState } from 'react';
import Layout from '../components/Layout';
import CamaraEscaner from '../components/conteo/CamaraEscaner';
import apiClient from '../api/client';
import useApi from '../hooks/useApi';
import { avisarCorrecto, avisarDuplicado } from '../utils/avisosEscaneo';
import { ventaDeEtiqueta } from '../utils/tiposConteo';

// Estados con los que un paquete ya no puede salir: pasarlo a "En camino" reabriría la venta.
const NO_SALE = { en_camino: 'ya está en camino', entregado: 'ya fue entregado', cancelado: 'está cancelado' };

export default function ScanPage() {
  const { put, loading: delivering, error: deliverError } = useApi();
  const [batch, setBatch] = useState([]);
  const [aviso, setAviso] = useState(null); // { ok, texto } del último escaneo
  const [successMsg, setSuccessMsg] = useState('');
  const batchRef = useRef(batch);
  batchRef.current = batch;

  function responder(ok, texto) {
    if (ok) avisarCorrecto(); else avisarDuplicado();
    setAviso({ ok, texto });
  }

  async function registrar({ codigo }) {
    const id = ventaDeEtiqueta(codigo);
    if (!id) return responder(false, `No es una etiqueta de TENO: ${codigo}`);
    if (batchRef.current.some((item) => item.id === id)) return responder(false, `El paquete #${id} ya está en la lista`);

    let venta;
    try {
      ({ data: venta } = await apiClient.get(`/api/sales/${id}`));
    } catch (err) {
      return responder(false, `#${id}: ${err.response?.data?.error || 'sin conexión, vuelve a escanearlo'}`);
    }
    if (!['ENVIO', 'ENVIO_REGION'].includes(venta.tipo_venta)) return responder(false, `La venta #${id} no es un envío`);
    if (NO_SALE[venta.delivery_status]) return responder(false, `El paquete #${id} ${NO_SALE[venta.delivery_status]}`);

    setBatch((prev) => [...prev, { id, cliente: venta.client_name, comuna: venta.comuna }]);
    setSuccessMsg('');
    return responder(true, `Paquete #${id} agregado`);
  }

  function removeFromBatch(id) {
    setBatch((prev) => prev.filter((item) => item.id !== id));
  }

  async function handleDeliver() {
    if (batch.length === 0) return;
    const result = await put('/api/sales/batch-status', {
      ids: batch.map((item) => item.id),
      status: 'en_camino',
    });
    if (result.success) {
      setSuccessMsg(`${result.data.sales.length} paquete(s) marcados como en camino`);
      setBatch([]);
      setAviso(null);
    }
  }

  return (
    <Layout>
      <h1 style={{ fontSize: 22, marginBottom: 4 }}>Escanear paquetes</h1>
      <p style={{ color: 'var(--color-text-muted)', marginTop: 0, marginBottom: 28 }}>
        Escanea todos los paquetes que llevarás y presiona "Entregar" al final para marcarlos como "En camino"
      </p>

      <div className="form-grid-2" style={{ gap: 20 }}>
        <div className="card" style={{ padding: 20 }}>
          <CamaraEscaner leyendo={!delivering} onLectura={registrar} />
          {aviso && (
            <div className={`alert ${aviso.ok ? 'alert-success' : 'alert-error'}`} style={{ margin: '12px 0 0' }} aria-live="polite">
              {aviso.texto}
            </div>
          )}
        </div>

        <div className="card" style={{ padding: 20 }}>
          <h3 style={{ margin: '0 0 16px', fontSize: 15 }}>Paquetes escaneados ({batch.length})</h3>

          {successMsg && <div className="alert alert-success">{successMsg}</div>}
          {deliverError && <div className="alert alert-error">{deliverError}</div>}

          {batch.length === 0 ? (
            <p style={{ color: 'var(--color-text-muted)', fontSize: 14 }}>Aún no has escaneado ningún paquete</p>
          ) : (
            <table style={{ marginBottom: 20 }}>
              <thead>
                <tr>
                  <th>Paquete</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {batch.map((item) => (
                  <tr key={item.id}>
                    <td>#{item.id} · {item.cliente}{item.comuna ? ` · ${item.comuna}` : ''}</td>
                    <td>
                      <button className="btn btn-secondary" onClick={() => removeFromBatch(item.id)}>
                        Quitar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <button
            className="btn btn-primary"
            style={{ width: '100%' }}
            disabled={batch.length === 0 || delivering}
            onClick={handleDeliver}
          >
            {delivering ? 'Enviando...' : `Entregar (${batch.length})`}
          </button>
        </div>
      </div>
    </Layout>
  );
}
