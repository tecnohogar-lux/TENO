// Una entrega del conteo de etiquetas: escaneo, lista de paquetes, firma del chofer y reenvío.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Layout from '../components/Layout';
import CamaraEscaner from '../components/conteo/CamaraEscaner';
import EnviarEntrega from '../components/conteo/EnviarEntrega';
import FirmaPad from '../components/conteo/FirmaPad';
import { FotoLocal, FotoServidor, VisorFoto } from '../components/conteo/Fotos';
import TextoDialog from '../components/conteo/TextoDialog';
import apiClient from '../api/client';
import useAuth from '../hooks/useAuth';
import useColaConteo from '../hooks/useColaConteo';
import useConfirm from '../hooks/useConfirm';
import {
  enviarEscaneo, guardarEnCola, nuevoUuid, quitarDeCola,
} from '../utils/colaConteo';
import { avisarCorrecto, avisarDuplicado, prepararSonido } from '../utils/avisosEscaneo';
import { blobABase64, normalizarCodigo, prepararFotos } from '../utils/lecturaEtiquetas';
import { formatDate, formatHora } from '../utils/format';

const ESPERA_SERVIDOR_MS = 2500;
const PAUSA_TRAS_LEER_MS = 700;

const esperar = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const claveCache = (id) => `teno_conteo_entrega_${id}`;

function leerCache(id) {
  try { return JSON.parse(localStorage.getItem(claveCache(id))); } catch { return null; }
}

function textoDuplicado(info) {
  if (info.misma_entrega) return `Ya está en esta entrega: lo escaneó ${info.usuario} a las ${formatHora(info.escaneado_at)}.`;
  return `Ya salió en la entrega #${info.entrega_id} (${info.abierta ? 'abierta ahora' : 'finalizada'}), chofer ${info.chofer}. `
    + `Lo escaneó ${info.usuario} el ${formatDate(info.escaneado_at)}.`;
}

export default function ConteoEntregaPage() {
  const entregaId = Number(useParams().id);
  const { user } = useAuth();
  const navigate = useNavigate();
  const { confirm, dialog: dialogoConfirmar } = useConfirm();
  const camaraRef = useRef(null);
  const enCursoRef = useRef(null);

  const [datos, setDatos] = useState(null);
  const [sinConexion, setSinConexion] = useState(false);
  const [errorCarga, setErrorCarga] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [duplicado, setDuplicado] = useState(null); // { codigo, info, uuid }
  const [ultimo, setUltimo] = useState(null); // { uuid, codigo, estado }
  const [retomar, setRetomar] = useState(null); // { codigo, paqueteId } o { codigo, uuid }
  const [dialogo, setDialogo] = useState(null); // { tipo: 'eliminar' | 'reenvio', ... }
  const [manual, setManual] = useState(null); // texto del ingreso manual, o null si está cerrado
  const [paso, setPaso] = useState('escanear'); // escanear | firmar
  const [firma, setFirma] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [destello, setDestello] = useState(null);
  const [foto, setFoto] = useState(null);

  const cargar = useCallback(async () => {
    try {
      const { data } = await apiClient.get(`/api/conteo/entregas/${entregaId}`);
      setDatos(data);
      setSinConexion(false);
      setErrorCarga('');
    } catch (err) {
      if (err.response) {
        setErrorCarga(err.response.data?.error || 'No se pudo cargar la entrega');
        return;
      }
      const guardado = leerCache(entregaId);
      setSinConexion(true);
      if (guardado) setDatos((actual) => actual || guardado);
      else setErrorCarga('Sin conexión: no se pudo cargar la entrega');
    }
  }, [entregaId]);

  useEffect(() => { cargar(); }, [cargar]);

  // Se quita solo: si la animación no corre, el color no debe quedarse tapando la pantalla.
  useEffect(() => {
    if (!destello) return undefined;
    const t = setTimeout(() => setDestello(null), 700);
    return () => clearTimeout(t);
  }, [destello]);

  useEffect(() => {
    if (!datos) return;
    try { localStorage.setItem(claveCache(entregaId), JSON.stringify(datos)); } catch { /* sin espacio: solo no hay copia */ }
  }, [datos, entregaId]);

  function avisar(tipo) {
    if (tipo === 'correcto') avisarCorrecto(); else avisarDuplicado();
    setDestello({ tipo, id: Date.now() });
  }

  const agregarPaquete = useCallback((paquete) => {
    setDatos((actual) => (!actual || actual.paquetes.some((p) => p.id === paquete.id)
      ? actual
      : { ...actual, paquetes: [paquete, ...actual.paquetes] }));
  }, []);

  // Escaneos que se enviaron en segundo plano (al volver la señal).
  const { cola, recargar: recargarCola } = useColaConteo(user.id, (cambios) => {
    let avisarRepetido = false;
    cambios.forEach((c) => {
      if (c.item.entregaId !== entregaId) return;
      if (c.paquete) agregarPaquete(c.paquete);
      if (c.estado === 'duplicado' && enCursoRef.current !== c.item.uuid) avisarRepetido = true;
    });
    if (avisarRepetido) avisar('duplicado');
    setSinConexion(false);
  });

  const paquetes = datos?.paquetes ?? [];
  const entrega = datos?.entrega;
  const colaEntrega = cola.filter((i) => i.entregaId === entregaId);
  const enServidor = new Set(paquetes.map((p) => p.uuid));
  const pendientes = colaEntrega.filter((i) => i.estado === 'pendiente' && !enServidor.has(i.uuid));
  const porRevisar = colaEntrega.filter((i) => i.estado !== 'pendiente');
  const total = paquetes.filter((p) => !p.eliminado_at).length + pendientes.length;
  const finalizada = Boolean(entrega?.finalizada_at);
  const editable = Boolean(entrega) && !finalizada && (entrega.usuario_id === user.id || user.role === 'admin');
  const leyendo = !ocupado && !duplicado && !retomar && !dialogo && manual === null && !foto;

  async function registrar({ codigo, texto, formato }, canvas) {
    setOcupado(true);
    setError('');
    setUltimo(null);
    try {
      const previo = paquetes.find((p) => !p.eliminado_at && p.codigo === codigo);
      const enCola = colaEntrega.find((i) => i.codigo === codigo);
      if (previo || enCola) {
        avisar('duplicado');
        setDuplicado({
          codigo,
          info: {
            misma_entrega: true,
            usuario: previo?.escaneado_por || user.name,
            escaneado_at: previo?.escaneado_at || enCola.escaneadoAt,
          },
        });
        return;
      }

      const item = {
        uuid: nuevoUuid(),
        entregaId,
        usuarioId: user.id,
        codigo,
        texto,
        formato,
        escaneadoAt: new Date().toISOString(),
        estado: 'pendiente',
        ...(await prepararFotos(canvas)),
      };
      await guardarEnCola(item);
      enCursoRef.current = item.uuid;
      await recargarCola();
      setUltimo({ uuid: item.uuid, codigo, estado: 'enviando' });

      const envio = enviarEscaneo(item.uuid);
      const resultado = await Promise.race([
        envio,
        esperar(ESPERA_SERVIDOR_MS).then(() => ({ estado: 'lento' })),
      ]);

      if (resultado.estado === 'duplicado') {
        avisar('duplicado');
        setUltimo(null);
        setDuplicado({ codigo, info: resultado.info, uuid: item.uuid });
      } else if (resultado.estado === 'rechazado') {
        avisar('duplicado');
        setUltimo(null);
        setError(resultado.error);
      } else {
        avisar('correcto');
        if (resultado.paquete) agregarPaquete(resultado.paquete);
        setUltimo({ uuid: item.uuid, codigo, estado: resultado.estado === 'ok' ? 'ok' : 'pendiente' });
        if (resultado.estado !== 'ok') {
          envio.then(async (tarde) => {
            if (tarde.paquete) agregarPaquete(tarde.paquete);
            if (tarde.estado === 'duplicado') avisar('duplicado');
            await recargarCola();
          });
        }
      }
      await recargarCola();
      await esperar(PAUSA_TRAS_LEER_MS);
    } catch (e) {
      avisar('duplicado');
      setError(`No se pudo guardar el escaneo en el teléfono: ${e?.message || 'sin espacio'}`);
    } finally {
      enCursoRef.current = null;
      setOcupado(false);
    }
  }

  function guardarManual(e) {
    e.preventDefault();
    prepararSonido();
    const codigo = normalizarCodigo(manual);
    if (!codigo) return;
    const canvas = camaraRef.current?.capturar();
    if (!canvas) {
      setError('Enciende la cámara para tomar la foto del paquete');
      return;
    }
    setManual(null);
    registrar({ codigo, texto: manual.trim(), formato: 'manual' }, canvas);
  }

  async function descartar(uuid) {
    if (uuid) {
      await quitarDeCola(uuid);
      await recargarCola();
    }
    setDuplicado(null);
  }

  async function reenviar(motivo) {
    const item = colaEntrega.find((i) => i.uuid === dialogo.uuid);
    setGuardando(true);
    if (item) {
      await guardarEnCola({ ...item, estado: 'pendiente', motivo });
      const resultado = await enviarEscaneo(item.uuid);
      await recargarCola();
      if (resultado.paquete) agregarPaquete(resultado.paquete);
      avisar(resultado.estado === 'ok' || resultado.estado === 'pendiente' ? 'correcto' : 'duplicado');
      if (resultado.error) setError(resultado.error);
    }
    setGuardando(false);
    setDialogo(null);
    setDuplicado(null);
  }

  // Devuelve true si salió bien; si no, deja el mensaje en pantalla.
  async function pedir(tarea) {
    setGuardando(true);
    setError('');
    try {
      await tarea();
      return true;
    } catch (err) {
      setError(err.response?.data?.error || 'Sin conexión: inténtalo de nuevo cuando vuelva la señal');
      return false;
    } finally {
      setGuardando(false);
    }
  }

  async function eliminar(motivo) {
    const ok = await pedir(() => apiClient.post(`/api/conteo/paquetes/${dialogo.paquete.id}/eliminar`, { motivo }));
    if (!ok) return;
    setDialogo(null);
    setUltimo(null);
    await cargar();
  }

  function abrirRetomar(objetivo) {
    setError('');
    setRetomar(objetivo);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function tomarFoto() {
    const canvas = camaraRef.current?.capturar();
    if (!canvas) {
      setError('Enciende la cámara para tomar la foto');
      return;
    }
    setGuardando(true); // comprimir puede tardar: que no se toque dos veces
    const fotos = await prepararFotos(canvas);
    const enCola = retomar.uuid && colaEntrega.find((i) => i.uuid === retomar.uuid);
    if (enCola) {
      await guardarEnCola({ ...enCola, ...fotos });
      await recargarCola();
      setRetomar(null);
      setGuardando(false);
      return;
    }
    const paqueteId = retomar.paqueteId || paquetes.find((p) => p.uuid === retomar.uuid)?.id;
    const ok = await pedir(async () => {
      await apiClient.put(`/api/conteo/paquetes/${paqueteId}/foto`, {
        foto: await blobABase64(fotos.foto),
        miniatura: await blobABase64(fotos.miniatura),
      });
    });
    if (!ok) return;
    setRetomar(null);
    await cargar();
  }

  async function finalizar() {
    const ok = await pedir(() => apiClient.post(`/api/conteo/entregas/${entregaId}/finalizar`, { firma }));
    if (!ok) return;
    setPaso('escanear');
    setFirma('');
    await cargar();
    window.scrollTo(0, 0);
  }

  async function reabrir() {
    if (!(await confirm('Se borra la firma y se podrán agregar o eliminar paquetes. El chofer tendrá que firmar de nuevo.', {
      title: '¿Reabrir la entrega?', confirmLabel: 'Reabrir',
    }))) return;
    if (await pedir(() => apiClient.post(`/api/conteo/entregas/${entregaId}/reabrir`))) await cargar();
  }

  async function anular() {
    if (!(await confirm('La entrega no tiene paquetes y se quitará de la lista.', {
      title: '¿Anular la entrega?', confirmLabel: 'Anular', danger: true,
    }))) return;
    if (await pedir(() => apiClient.post(`/api/conteo/entregas/${entregaId}/anular`))) navigate('/conteo');
  }

  if (!entrega) {
    return (
      <Layout>
        <div className="conteo">
          <Link to="/conteo" className="conteo-volver">← Entregas</Link>
          {errorCarga ? <div className="alert alert-error">{errorCarga}</div> : <div className="page-loading"><div className="spinner" /></div>}
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="conteo">
        <Link to={finalizada ? '/conteo/historial' : '/conteo'} className="conteo-volver">
          ← {finalizada ? 'Historial' : 'Entregas'}
        </Link>

        <div className="conteo-barra">
          <strong>{total}</strong>
          <div>
            <span>{total === 1 ? 'paquete' : 'paquetes'} · entrega #{entrega.id}</span>
            <span className="conteo-barra-nota">Chofer {entrega.chofer} · escanea {entrega.usuario}</span>
          </div>
          {pendientes.length > 0 && <em>{pendientes.length} sin enviar</em>}
        </div>

        {sinConexion && <div className="alert alert-error">Sin conexión. Los escaneos quedan guardados en este teléfono.</div>}
        {error && <div className="alert alert-error">{error}</div>}

        {finalizada && (
          <>
            <p className="conteo-finalizada">Entrega finalizada el {formatDate(entrega.finalizada_at)}</p>
            <EnviarEntrega entrega={entrega} paquetes={paquetes} />
            {entrega.firma && (
              <img className="conteo-firma-vista" src={entrega.firma} alt={`Firma de ${entrega.chofer}`} />
            )}
            {user.role === 'admin' && (
              <button type="button" className="btn btn-secondary conteo-grande" onClick={reabrir} disabled={guardando}>
                Reabrir entrega
              </button>
            )}
          </>
        )}

        {editable && paso === 'escanear' && (
          <>
            <CamaraEscaner ref={camaraRef} leyendo={leyendo} onLectura={registrar}>
              {duplicado && (
                <div className="conteo-alerta" role="alert">
                  <p className="conteo-veredicto">Duplicado</p>
                  <p className="conteo-codigo">{duplicado.codigo}</p>
                  <p>{textoDuplicado(duplicado.info)}</p>
                </div>
              )}
            </CamaraEscaner>

            {duplicado && (
              <div className="conteo-fila">
                <button type="button" className="btn btn-primary" onClick={() => descartar(duplicado.uuid)}>
                  {duplicado.uuid ? 'No agregar' : 'Continuar'}
                </button>
                {duplicado.uuid && !duplicado.info.misma_entrega && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setDialogo({ tipo: 'reenvio', uuid: duplicado.uuid })}
                  >
                    Sale de nuevo
                  </button>
                )}
              </div>
            )}

            {retomar && (
              <div className="conteo-retomar">
                <p>Nueva foto para <strong>{retomar.codigo}</strong>: deja la etiqueta completa a la vista.</p>
                <div className="conteo-fila">
                  <button type="button" className="btn btn-secondary" onClick={() => setRetomar(null)}>Cancelar</button>
                  <button type="button" className="btn btn-primary" onClick={tomarFoto} disabled={guardando}>Tomar foto</button>
                </div>
              </div>
            )}

            {ultimo && !retomar && !duplicado && (
              <div className="conteo-ultimo" aria-live="polite">
                <div>
                  <strong>{ultimo.codigo}</strong>
                  <span>
                    {ultimo.estado === 'ok' && 'Guardado'}
                    {ultimo.estado === 'enviando' && 'Guardando…'}
                    {ultimo.estado === 'pendiente' && 'Guardado en el teléfono, se envía al volver la señal'}
                  </span>
                </div>
                <button type="button" className="btn btn-secondary" onClick={() => abrirRetomar({ codigo: ultimo.codigo, uuid: ultimo.uuid })}>
                  Repetir foto
                </button>
              </div>
            )}

            {manual === null ? (
              <button type="button" className="btn btn-secondary conteo-grande" onClick={() => setManual('')}>
                Ingresar código a mano
              </button>
            ) : (
              <form onSubmit={guardarManual} className="conteo-manual">
                <div className="form-field">
                  <label htmlFor="conteo-manual">Código del paquete</label>
                  <input
                    id="conteo-manual"
                    autoFocus
                    autoComplete="off"
                    autoCapitalize="characters"
                    maxLength={200}
                    value={manual}
                    onChange={(e) => setManual(e.target.value)}
                  />
                </div>
                <div className="conteo-fila">
                  <button type="button" className="btn btn-secondary" onClick={() => setManual(null)}>Cancelar</button>
                  <button type="submit" className="btn btn-primary" disabled={!manual.trim()}>Guardar con foto</button>
                </div>
              </form>
            )}

            <button
              type="button"
              className="btn btn-primary conteo-grande"
              onClick={() => { setError(''); setUltimo(null); setRetomar(null); setDuplicado(null); setPaso('firmar'); }}
              disabled={total === 0 || colaEntrega.length > 0}
            >
              Finalizar entrega
            </button>
            {colaEntrega.length > 0 && (
              <p className="conteo-ayuda">
                Para finalizar, todos los escaneos deben estar enviados{porRevisar.length > 0 ? ' y los de "Por revisar" resueltos' : ''}.
              </p>
            )}
            {paquetes.length === 0 && colaEntrega.length === 0 && (
              <button type="button" className="btn btn-secondary conteo-grande" onClick={anular} disabled={guardando}>
                Anular entrega vacía
              </button>
            )}
          </>
        )}

        {editable && paso === 'firmar' && (
          <section>
            <h2>Firma del chofer</h2>
            <p className="conteo-ayuda">
              {entrega.chofer} (RUT {entrega.rut}) recibe {total} {total === 1 ? 'paquete' : 'paquetes'}.
            </p>
            <FirmaPad onCambio={setFirma} />
            <button type="button" className="btn btn-primary conteo-grande" onClick={finalizar} disabled={!firma || guardando}>
              {guardando ? 'Finalizando…' : 'Confirmar y finalizar'}
            </button>
            <button type="button" className="btn btn-secondary conteo-grande" onClick={() => setPaso('escanear')} disabled={guardando}>
              Volver a escanear
            </button>
          </section>
        )}

        {!editable && !finalizada && (
          <p className="conteo-finalizada">La está haciendo {entrega.usuario}. Solo puedes ver la lista.</p>
        )}

        {porRevisar.length > 0 && (
          <section>
            <h2>Por revisar ({porRevisar.length})</h2>
            <ul className="conteo-lista">
              {porRevisar.map((i) => (
                <li key={i.uuid} className="conteo-item conteo-item--problema">
                  <FotoLocal blob={i.miniatura} alt={i.codigo} onVer={() => setFoto(i.foto)} />
                  <div>
                    <strong>{i.codigo}</strong>
                    <span>{i.estado === 'duplicado' ? textoDuplicado(i.info) : i.error}</span>
                    <div className="conteo-fila">
                      <button type="button" className="btn btn-secondary" onClick={() => descartar(i.uuid)}>Descartar</button>
                      {i.estado === 'duplicado' && !i.info.misma_entrega && (
                        <button type="button" className="btn btn-secondary" onClick={() => setDialogo({ tipo: 'reenvio', uuid: i.uuid })}>
                          Sale de nuevo
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {(paquetes.length > 0 || pendientes.length > 0) && paso === 'escanear' && (
          <section>
            <h2>Paquetes</h2>
            <ul className="conteo-lista">
              {pendientes.slice().reverse().map((i) => (
                <li key={i.uuid} className="conteo-item">
                  <FotoLocal blob={i.miniatura} alt={i.codigo} onVer={() => setFoto(i.foto)} />
                  <div>
                    <strong>{i.codigo}</strong>
                    <span>{formatHora(i.escaneadoAt)} · sin enviar</span>
                  </div>
                </li>
              ))}
              {paquetes.map((p) => (
                <li key={p.id} className={`conteo-item${p.eliminado_at ? ' conteo-item--eliminado' : ''}`}>
                  <FotoServidor paquete={p} onVer={setFoto} />
                  <div>
                    <strong>{p.codigo}</strong>
                    <span>{formatHora(p.escaneado_at)} · {p.escaneado_por}{p.formato === 'manual' ? ' · a mano' : ''}</span>
                    {p.salida > 1 && <span>Sale de nuevo: {p.motivo_reenvio}</span>}
                    {p.eliminado_at && (
                      <span>Eliminado por {p.eliminado_por} a las {formatHora(p.eliminado_at)}: {p.motivo_eliminacion}</span>
                    )}
                    {editable && !p.eliminado_at && (
                      <div className="conteo-fila">
                        <button type="button" className="btn btn-secondary" onClick={() => abrirRetomar({ codigo: p.codigo, paqueteId: p.id })}>
                          Repetir foto
                        </button>
                        <button type="button" className="btn btn-secondary" onClick={() => { setError(''); setDialogo({ tipo: 'eliminar', paquete: p }); }}>
                          Eliminar
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {dialogo?.tipo === 'eliminar' && (
        <TextoDialog
          titulo={`Eliminar ${dialogo.paquete.codigo}`}
          ayuda="Queda en la lista como eliminado y no suma al total."
          confirmar="Eliminar paquete"
          ocupado={guardando}
          error={error}
          onConfirm={eliminar}
          onCancel={() => { setError(''); setDialogo(null); }}
        />
      )}
      {dialogo?.tipo === 'reenvio' && (
        <TextoDialog
          titulo="El paquete sale de nuevo"
          ayuda="Escribe por qué volvió a salir (por ejemplo: no estaba el cliente)."
          confirmar="Registrar salida"
          ocupado={guardando}
          onConfirm={reenviar}
          onCancel={() => setDialogo(null)}
        />
      )}
      {dialogoConfirmar}
      {foto && <VisorFoto blob={foto} onCerrar={() => setFoto(null)} />}
      {destello && <div key={destello.id} className={`conteo-destello conteo-destello--${destello.tipo}`} aria-hidden="true" />}
    </Layout>
  );
}
