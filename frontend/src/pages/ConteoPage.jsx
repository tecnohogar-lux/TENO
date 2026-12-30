// Conteo de etiquetas: continuar o empezar una entrega (eligiendo el chofer), administrar choferes y
// ver las entregas abiertas.
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Layout from '../components/Layout';
import { ConteoTipos } from '../components/conteo/Tipos';
import apiClient from '../api/client';
import useAuth from '../hooks/useAuth';
import useColaConteo from '../hooks/useColaConteo';
import useConfirm from '../hooks/useConfirm';
import { formatDate } from '../utils/format';

const mensajeDe = (err) => err.response?.data?.error || 'Sin conexión: inténtalo de nuevo';

export default function ConteoPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  // El paso de elegir chofer va en la dirección, así el "atrás" del teléfono vuelve al inicio.
  const [parametros, setParametros] = useSearchParams();
  const eligiendo = parametros.has('nueva');
  const [abiertas, setAbiertas] = useState(null);
  const [choferes, setChoferes] = useState([]);
  const [ficha, setFicha] = useState(null); // { id?, nombre, rut } del chofer que se agrega o edita
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const { confirm, dialog: dialogoConfirmar } = useConfirm();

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
  useEffect(() => { setFicha(null); setError(''); window.scrollTo(0, 0); }, [eligiendo]);
  const { cola } = useColaConteo(user.id, cargar);

  async function empezar(choferId) {
    setGuardando(true);
    setError('');
    try {
      const { data } = await apiClient.post('/api/conteo/entregas', { chofer_id: choferId });
      navigate(`/conteo/entrega/${data.id}`, { replace: true });
    } catch (err) {
      setError(mensajeDe(err));
      setGuardando(false);
    }
  }

  const porNombre = (a, b) => a.nombre.localeCompare(b.nombre);

  // Un chofer nuevo empieza su entrega de inmediato; al editar solo se guarda.
  async function guardarChofer(e) {
    e.preventDefault();
    setGuardando(true);
    setError('');
    const { id, nombre, rut } = ficha;
    let chofer;
    try {
      const { data } = id
        ? await apiClient.put(`/api/conteo/choferes/${id}`, { nombre, rut })
        : await apiClient.post('/api/conteo/choferes', { nombre, rut });
      chofer = data.chofer;
    } catch (err) {
      setError(mensajeDe(err));
      setGuardando(false);
      return;
    }
    setFicha(null);
    if (id) {
      setChoferes((lista) => lista.map((c) => (c.id === id ? chofer : c)));
      setGuardando(false);
      cargar(); // las entregas abiertas muestran el nombre nuevo
      return;
    }
    setChoferes((lista) => [...lista, chofer].sort(porNombre));
    await empezar(chofer.id);
  }

  async function eliminarChofer() {
    if (!(await confirm('Se quita de la lista de choferes.', {
      title: `¿Eliminar a ${ficha.nombre}?`, confirmLabel: 'Eliminar', danger: true,
    }))) return;
    setGuardando(true);
    setError('');
    try {
      await apiClient.delete(`/api/conteo/choferes/${ficha.id}`);
      setChoferes((lista) => lista.filter((c) => c.id !== ficha.id));
      setFicha(null);
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setGuardando(false);
    }
  }

  const sinEnviar = [...new Set(cola.map((i) => i.entregaId))]
    .map((id) => ({ id, n: cola.filter((i) => i.entregaId === id).length }));

  if (eligiendo) {
    let titulo = '¿Qué chofer retira?';
    if (ficha) titulo = ficha.id ? 'Editar chofer' : 'Chofer nuevo';
    return (
      <Layout>
        <div className="conteo">
          <Link to="/conteo" className="conteo-volver">← Volver</Link>
          <h1>{titulo}</h1>
          {error && <div className="alert alert-error">{error}</div>}

          {ficha ? (
            <form onSubmit={guardarChofer}>
              <div className="form-field">
                <label htmlFor="chofer-nombre">Nombre del chofer</label>
                <input id="chofer-nombre" autoFocus required maxLength={120} value={ficha.nombre} onChange={(e) => setFicha({ ...ficha, nombre: e.target.value })} />
              </div>
              <div className="form-field">
                <label htmlFor="chofer-rut">RUT</label>
                <input id="chofer-rut" required autoComplete="off" maxLength={12} placeholder="12.345.678-5" value={ficha.rut} onChange={(e) => setFicha({ ...ficha, rut: e.target.value })} />
              </div>
              <div className="conteo-fila">
                <button type="button" className="btn btn-secondary" onClick={() => { setFicha(null); setError(''); }}>Cancelar</button>
                <button type="submit" className="btn btn-primary" disabled={guardando}>{ficha.id ? 'Guardar cambios' : 'Guardar y empezar'}</button>
              </div>
              {ficha.id && (
                <button type="button" className="btn btn-secondary conteo-grande conteo-borrar" onClick={eliminarChofer} disabled={guardando}>
                  Eliminar chofer
                </button>
              )}
            </form>
          ) : (
            <>
              {!abiertas && <div className="page-loading"><div className="spinner" /></div>}
              <ul className="conteo-lista">
                {choferes.map((c) => (
                  <li key={c.id} className="conteo-con-accion">
                    <button type="button" className="conteo-tarjeta" onClick={() => empezar(c.id)} disabled={guardando}>
                      <div>
                        <span>{c.nombre}</span>
                        <span className="conteo-barra-nota">{c.rut}</span>
                      </div>
                    </button>
                    <button type="button" className="btn btn-secondary conteo-editar" onClick={() => { setError(''); setFicha({ id: c.id, nombre: c.nombre, rut: c.rut }); }} aria-label={`Editar a ${c.nombre}`}>
                      Editar
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" className="btn btn-secondary conteo-grande" onClick={() => setFicha({ nombre: '', rut: '' })} disabled={guardando}>
                Agregar chofer nuevo
              </button>
            </>
          )}
        </div>
        {dialogoConfirmar}
      </Layout>
    );
  }

  // Si ya hay una entrega mía abierta, continuarla es lo principal (evita crear otra por error).
  const mia = abiertas?.find((e) => e.usuario_id === user.id);
  const otras = abiertas?.filter((e) => e !== mia);

  return (
    <Layout>
      <div className="conteo">
        <h1>Conteo de etiquetas</h1>

        {error && <div className="alert alert-error">{error}</div>}

        {sinEnviar.map((s) => (
          <Link key={s.id} to={`/conteo/entrega/${s.id}`} className="alert alert-error conteo-aviso">
            {s.n} {s.n === 1 ? 'escaneo' : 'escaneos'} de la entrega #{s.id} sin enviar o por revisar. Tocar para ver.
          </Link>
        ))}

        {mia && (
          <Link to={`/conteo/entrega/${mia.id}`} className="btn btn-primary conteo-grande conteo-empezar conteo-continuar">
            Continuar mi entrega
            <small>{mia.total} {mia.total === 1 ? 'paquete' : 'paquetes'} · Chofer {mia.chofer}</small>
            <small>Facebook {mia.facebook ?? 0} · General {mia.total - (mia.facebook ?? 0)}</small>
          </Link>
        )}
        <button type="button" className={`btn ${mia ? 'btn-secondary' : 'btn-primary'} conteo-grande conteo-empezar`} onClick={() => setParametros({ nueva: '1' })}>
          Empezar entrega
        </button>
        <Link to="/conteo/historial" className="btn btn-secondary conteo-grande">Historial y búsqueda de códigos</Link>

        <h2>{mia ? 'Otras entregas abiertas' : 'Entregas abiertas'}</h2>
        {!abiertas && <div className="page-loading"><div className="spinner" /></div>}
        {otras?.length === 0 && <p className="conteo-ayuda">No hay {mia ? 'otras ' : ''}entregas abiertas.</p>}
        <ul className="conteo-lista">
          {otras?.map((e) => (
            <li key={e.id}>
              <Link to={`/conteo/entrega/${e.id}`} className="conteo-tarjeta">
                <strong>{e.total}</strong>
                <div>
                  <span>#{e.id} · Chofer {e.chofer}</span>
                  <span className="conteo-barra-nota">
                    {e.usuario_id === user.id ? 'La haces tú' : `La hace ${e.usuario}`} desde {formatDate(e.iniciada_at)}
                  </span>
                  <ConteoTipos facebook={e.facebook} total={e.total} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </Layout>
  );
}
