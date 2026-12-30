// Historial del conteo de etiquetas: entregas por fecha, chofer y persona, y búsqueda de un código.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Layout from '../components/Layout';
import { FotoServidor, VisorFoto } from '../components/conteo/Fotos';
import { ConteoTipos, Tipo } from '../components/conteo/Tipos';
import apiClient from '../api/client';
import useAuth from '../hooks/useAuth';
import useConfirm from '../hooks/useConfirm';
import { olvidarEntrega } from '../utils/colaConteo';
import { controlTotal } from '../utils/permisosConteo';
import { descargarExcel } from '../utils/conteoExportar';
import { formatDate } from '../utils/format';
import { hoyChileYmd, sumarDiasYmd } from '../utils/fechas';

const mensajeDe = (err) => err.response?.data?.error || 'No se pudo cargar. Revisa la conexión.';

export default function ConteoHistorialPage() {
  const { user } = useAuth();
  const { confirm, dialog: dialogoConfirmar } = useConfirm();
  const [filtros, setFiltros] = useState(() => ({
    desde: sumarDiasYmd(hoyChileYmd(), -6), hasta: hoyChileYmd(), chofer_id: '', usuario_id: '',
  }));
  const [entregas, setEntregas] = useState(null);
  const [usuarios, setUsuarios] = useState([]);
  const [choferes, setChoferes] = useState([]);
  const [busqueda, setBusqueda] = useState('');
  const [encontrados, setEncontrados] = useState(null);
  const [error, setError] = useState('');
  const [exportando, setExportando] = useState(false);
  const [foto, setFoto] = useState(null);

  useEffect(() => {
    apiClient.get('/api/conteo/choferes').then(({ data }) => setChoferes(data.choferes)).catch(() => {});
  }, []);

  const cargar = useCallback(async () => {
    try {
      const { data } = await apiClient.get('/api/conteo/entregas', { params: filtros });
      setEntregas(data.entregas);
      setUsuarios(data.usuarios);
      setError('');
    } catch (err) {
      setError(mensajeDe(err));
    }
  }, [filtros]);

  useEffect(() => { cargar(); }, [cargar]);

  const cambiar = (campo) => (e) => setFiltros((f) => ({ ...f, [campo]: e.target.value }));

  async function buscar(e) {
    e.preventDefault();
    setError('');
    try {
      const { data } = await apiClient.get('/api/conteo/buscar', { params: { codigo: busqueda } });
      setEncontrados(data.paquetes);
    } catch (err) {
      setError(mensajeDe(err));
    }
  }

  async function exportar() {
    setExportando(true);
    setError('');
    try {
      const { data } = await apiClient.get('/api/conteo/exportar', { params: filtros });
      await descargarExcel(data.paquetes, `conteo-${filtros.desde}-a-${filtros.hasta}.xlsx`);
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setExportando(false);
    }
  }

  async function eliminarEntrega(entrega) {
    if (!(await confirm(`Se borran la entrega, sus paquetes (${entrega.total}), las fotos y la firma. No se puede recuperar.`, {
      title: `¿Eliminar la entrega #${entrega.id}?`, confirmLabel: 'Eliminar entrega', danger: true,
    }))) return;
    setError('');
    try {
      await apiClient.delete(`/api/conteo/entregas/${entrega.id}`);
    } catch (err) {
      setError(err.response?.data?.error || 'No se pudo eliminar. Revisa la conexión.');
      return;
    }
    await olvidarEntrega(entrega.id);
    setEncontrados((lista) => lista && lista.filter((p) => p.entrega_id !== entrega.id));
    await cargar();
  }

  const totalPaquetes = entregas?.reduce((suma, e) => suma + e.total, 0) ?? 0;
  const totalFacebook = entregas?.reduce((suma, e) => suma + (e.facebook ?? 0), 0) ?? 0;

  return (
    <Layout>
      <div className="conteo">
        <Link to="/conteo" className="conteo-volver">← Entregas</Link>
        <h1>Historial</h1>

        {error && <div className="alert alert-error">{error}</div>}

        <form onSubmit={buscar}>
          <div className="form-field">
            <label htmlFor="buscar-codigo">Buscar un código</label>
            <input id="buscar-codigo" autoComplete="off" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
          </div>
          <div className="conteo-fila">
            {encontrados && (
              <button type="button" className="btn btn-secondary" onClick={() => { setEncontrados(null); setBusqueda(''); }}>Limpiar</button>
            )}
            <button type="submit" className="btn btn-primary" disabled={busqueda.trim().length < 4}>Buscar</button>
          </div>
        </form>

        {encontrados && (
          <section>
            <h2>{encontrados.length === 0 ? 'No se encontró ese código' : `Resultados (${encontrados.length})`}</h2>
            <ul className="conteo-lista">
              {encontrados.map((p) => (
                <li key={p.id} className={`conteo-item${p.eliminado_at ? ' conteo-item--eliminado' : ''}`}>
                  <FotoServidor paquete={p} onVer={setFoto} />
                  <div>
                    <strong>{p.codigo} <Tipo codigo={p.codigo} /></strong>
                    <span>{formatDate(p.escaneado_at)} · chofer {p.chofer}</span>
                    <span>Escaneó {p.escaneado_por}{p.eliminado_at ? ' · eliminado' : ''}{p.salida > 1 ? ` · salida ${p.salida}` : ''}</span>
                    <Link to={`/conteo/entrega/${p.entrega_id}`}>Ver entrega #{p.entrega_id}</Link>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <h2>Entregas</h2>
        <div className="conteo-filtros">
          <div className="form-field">
            <label htmlFor="desde">Desde</label>
            <input id="desde" type="date" value={filtros.desde} onChange={cambiar('desde')} />
          </div>
          <div className="form-field">
            <label htmlFor="hasta">Hasta</label>
            <input id="hasta" type="date" value={filtros.hasta} onChange={cambiar('hasta')} />
          </div>
          <div className="form-field">
            <label htmlFor="f-chofer">Chofer</label>
            <select id="f-chofer" value={filtros.chofer_id} onChange={cambiar('chofer_id')}>
              <option value="">Todos</option>
              {choferes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="f-usuario">Escaneó</label>
            <select id="f-usuario" value={filtros.usuario_id} onChange={cambiar('usuario_id')}>
              <option value="">Todos</option>
              {usuarios.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </div>
        </div>

        {entregas && (
          <p className="conteo-ayuda">
            {entregas.length} {entregas.length === 1 ? 'entrega' : 'entregas'} · {totalPaquetes} paquetes{' '}
            <ConteoTipos facebook={totalFacebook} total={totalPaquetes} />
          </p>
        )}
        <button type="button" className="btn btn-secondary conteo-grande" onClick={exportar} disabled={exportando || !entregas?.length}>
          {exportando ? 'Preparando Excel…' : 'Exportar a Excel'}
        </button>

        <ul className="conteo-lista">
          {entregas?.map((e) => (
            <li key={e.id} className="conteo-con-accion">
              <Link to={`/conteo/entrega/${e.id}`} className="conteo-tarjeta">
                <strong>{e.total}</strong>
                <div>
                  <span>#{e.id} · Chofer {e.chofer}</span>
                  <span className="conteo-barra-nota">
                    {formatDate(e.iniciada_at)} · {e.usuario} · {e.finalizada_at ? 'finalizada' : 'abierta'}
                  </span>
                  <ConteoTipos facebook={e.facebook} total={e.total} />
                </div>
              </Link>
              {(controlTotal(user) || (!e.finalizada_at && e.usuario_id === user.id)) && (
                <button type="button" className="btn btn-secondary conteo-eliminar" onClick={() => eliminarEntrega(e)} aria-label={`Eliminar entrega #${e.id}`}>
                  Eliminar
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
      {dialogoConfirmar}
      {foto && <VisorFoto blob={foto} onCerrar={() => setFoto(null)} />}
    </Layout>
  );
}
