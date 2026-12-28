// Conteo de etiquetas: entregas abiertas y creación de una nueva (con su chofer).
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import apiClient from '../api/client';
import useAuth from '../hooks/useAuth';
import useColaConteo from '../hooks/useColaConteo';
import { formatDate } from '../utils/format';

const mensajeDe = (err) => err.response?.data?.error || 'Sin conexión: inténtalo de nuevo';

export default function ConteoPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [abiertas, setAbiertas] = useState(null);
  const [choferes, setChoferes] = useState([]);
  const [choferId, setChoferId] = useState('');
  const [nuevo, setNuevo] = useState(null); // { nombre, rut } mientras se agrega un chofer
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const [entregas, lista] = await Promise.all([
        apiClient.get('/api/conteo/entregas/abiertas'),
        apiClient.get('/api/conteo/choferes'),
      ]);
      setAbiertas(entregas.data.entregas);
      setChoferes(lista.data.choferes);
      setError('');
    } catch (err) {
      setAbiertas((actual) => actual || []);
      setError(mensajeDe(err));
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);
  const { cola } = useColaConteo(user.id, cargar);

  async function guardarChofer(e) {
    e.preventDefault();
    setGuardando(true);
    setError('');
    try {
      const { data } = await apiClient.post('/api/conteo/choferes', nuevo);
      setChoferes((lista) => [...lista, data.chofer].sort((a, b) => a.nombre.localeCompare(b.nombre)));
      setChoferId(String(data.chofer.id));
      setNuevo(null);
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setGuardando(false);
    }
  }

  async function empezar() {
    setGuardando(true);
    setError('');
    try {
      const { data } = await apiClient.post('/api/conteo/entregas', { chofer_id: Number(choferId) });
      navigate(`/conteo/entrega/${data.id}`);
    } catch (err) {
      setError(mensajeDe(err));
      setGuardando(false);
    }
  }

  const sinEnviar = [...new Set(cola.map((i) => i.entregaId))]
    .map((id) => ({ id, n: cola.filter((i) => i.entregaId === id).length }));

  return (
    <Layout>
      <div className="conteo">
        <h1>Conteo de etiquetas</h1>
        <Link to="/conteo/historial" className="btn btn-secondary conteo-grande">Historial y búsqueda de códigos</Link>

        {error && <div className="alert alert-error">{error}</div>}

        {sinEnviar.map((s) => (
          <Link key={s.id} to={`/conteo/entrega/${s.id}`} className="alert alert-error conteo-aviso">
            {s.n} {s.n === 1 ? 'escaneo' : 'escaneos'} de la entrega #{s.id} sin enviar o por revisar. Tocar para ver.
          </Link>
        ))}

        <h2>Nueva entrega</h2>
        {nuevo ? (
          <form onSubmit={guardarChofer}>
            <div className="form-field">
              <label htmlFor="chofer-nombre">Nombre del chofer</label>
              <input id="chofer-nombre" autoFocus required maxLength={120} value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
            </div>
            <div className="form-field">
              <label htmlFor="chofer-rut">RUT</label>
              <input id="chofer-rut" required autoComplete="off" maxLength={12} placeholder="12.345.678-5" value={nuevo.rut} onChange={(e) => setNuevo({ ...nuevo, rut: e.target.value })} />
            </div>
            <div className="conteo-fila">
              <button type="button" className="btn btn-secondary" onClick={() => setNuevo(null)}>Cancelar</button>
              <button type="submit" className="btn btn-primary" disabled={guardando}>Guardar chofer</button>
            </div>
          </form>
        ) : (
          <>
            <div className="form-field">
              <label htmlFor="chofer">Chofer</label>
              <select id="chofer" value={choferId} onChange={(e) => setChoferId(e.target.value)}>
                <option value="">Elegir chofer</option>
                {choferes.map((c) => <option key={c.id} value={c.id}>{c.nombre} · {c.rut}</option>)}
              </select>
            </div>
            <button type="button" className="btn btn-secondary conteo-grande" onClick={() => setNuevo({ nombre: '', rut: '' })}>
              Agregar chofer nuevo
            </button>
            <button type="button" className="btn btn-primary conteo-grande" onClick={empezar} disabled={!choferId || guardando}>
              Empezar entrega
            </button>
          </>
        )}

        <h2>Entregas abiertas</h2>
        {!abiertas && <div className="page-loading"><div className="spinner" /></div>}
        {abiertas?.length === 0 && <p className="conteo-ayuda">No hay entregas abiertas.</p>}
        <ul className="conteo-lista">
          {abiertas?.map((e) => (
            <li key={e.id}>
              <Link to={`/conteo/entrega/${e.id}`} className="conteo-tarjeta">
                <strong>{e.total}</strong>
                <div>
                  <span>#{e.id} · Chofer {e.chofer}</span>
                  <span className="conteo-barra-nota">
                    {e.usuario_id === user.id ? 'La haces tú' : `La hace ${e.usuario}`} desde {formatDate(e.iniciada_at)}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </Layout>
  );
}
