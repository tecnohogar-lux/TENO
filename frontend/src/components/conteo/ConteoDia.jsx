// Un día del historial: cada entrega con las fotos de sus paquetes, Facebook y General por separado.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FotoServidor, VisorFoto } from './Fotos';
import TarjetaEntrega from './TarjetaEntrega';
import { ConteoTipos } from './Tipos';
import apiClient from '../../api/client';
import { formatDiaLargo } from '../../utils/format';
import { separarPorTipo } from '../../utils/tiposConteo';

export const nombreDia = (ymd) => formatDiaLargo(`${ymd}T12:00:00`);

// version cambia cuando se elimina una entrega, para volver a pedir el día.
export default function ConteoDia({ dia, choferId, usuarioId, version, onEliminar }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState('');
  const [foto, setFoto] = useState(null);

  const cargar = useCallback(async () => {
    try {
      const { data } = await apiClient.get(`/api/conteo/dias/${dia}`, { params: { chofer_id: choferId, usuario_id: usuarioId } });
      setDatos(data);
      setError('');
    } catch (err) {
      setError(err.response?.data?.error || 'No se pudo cargar. Revisa la conexión.');
    }
  }, [dia, choferId, usuarioId]);

  useEffect(() => { cargar(); }, [cargar, version]);
  useEffect(() => { window.scrollTo(0, 0); }, [dia]);

  const total = datos?.entregas.reduce((suma, e) => suma + e.total, 0) ?? 0;
  const facebook = datos?.entregas.reduce((suma, e) => suma + e.facebook, 0) ?? 0;

  return (
    <>
      <Link to="/conteo/historial" className="conteo-volver">← Historial</Link>
      <h1>{nombreDia(dia)}</h1>
      {error && <div className="alert alert-error">{error}</div>}
      {!datos && !error && <div className="page-loading"><div className="spinner" /></div>}

      {datos?.entregas.length === 0 && <p className="conteo-ayuda">No quedan entregas de este día.</p>}
      {datos?.entregas.length > 0 && (
        <p className="conteo-ayuda">
          {datos.entregas.length} {datos.entregas.length === 1 ? 'entrega' : 'entregas'} · {total} {total === 1 ? 'paquete' : 'paquetes'}{' '}
          <ConteoTipos facebook={facebook} total={total} />
        </p>
      )}

      {datos?.entregas.map((entrega) => (
        <section key={entrega.id} className="conteo-dia-entrega">
          <TarjetaEntrega entrega={entrega} onEliminar={onEliminar(entrega)} />
          {separarPorTipo(datos.paquetes.filter((p) => p.entrega_id === entrega.id))
            .filter((g) => g.lista.length > 0)
            .map((g) => (
              <div key={g.tipo}>
                <h3 className="conteo-dia-tipo">{g.tipo} · {g.lista.length}</h3>
                <ul className="conteo-galeria">
                  {g.lista.map((p) => (
                    <li key={p.id}>
                      <FotoServidor paquete={p} onVer={setFoto} />
                      <span>{p.codigo}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
        </section>
      ))}
      {foto && <VisorFoto blob={foto} onCerrar={() => setFoto(null)} />}
    </>
  );
}
