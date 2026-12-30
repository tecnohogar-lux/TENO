// Una entrega del conteo de etiquetas: escaneo, lista de paquetes, firma del chofer y reenvío.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Layout from '../components/Layout';
import CamaraEscaner from '../components/conteo/CamaraEscaner';
import EntregaLista from '../components/conteo/EntregaLista';
import EnviarEntrega from '../components/conteo/EnviarEntrega';
import FirmaPad from '../components/conteo/FirmaPad';
import { FotoLocal, FotoServidor, VisorFoto } from '../components/conteo/Fotos';
import TextoDialog from '../components/conteo/TextoDialog';
import { ConteoTipos, Tipo } from '../components/conteo/Tipos';
import apiClient from '../api/client';
import useAuth from '../hooks/useAuth';
import useColaConteo from '../hooks/useColaConteo';
import useConfirm from '../hooks/useConfirm';
import {
  cambiarEnCola, claveCache, claveHermanos, descartarEscaneo, enviarEscaneo, guardarEnCola, nuevoUuid,
  olvidarEntrega, paqueteDe,
} from '../utils/colaConteo';
import { avisarCorrecto, avisarDuplicado, prepararSonido } from '../utils/avisosEscaneo';
import {
  barrasEnLaFoto, blobABase64, normalizarCodigo, prepararFotos,
} from '../utils/lecturaEtiquetas';
import { formatDate, formatHora } from '../utils/format';
import { controlTotal } from '../utils/permisosConteo';
import { esFacebook, separarPorTipo } from '../utils/tiposConteo';

const PAUSA_TRAS_LEER_MS = 500;
const ATRASO_MS = 5000; // un envío que tarda más que esto se muestra como "sin enviar"

const esperar = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

function leerJson(clave) {
  try { return JSON.parse(localStorage.getItem(clave)); } catch { return null; }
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
  const contenedorRef = useRef(null);
  const guardadosRef = useRef(new Map()); // uuid -> promesa de haberlo guardado en el teléfono
  const descartadosRef = useRef(new Set());
  const reenviadosRef = useRef(new Set());
  const otrosRef = useRef(new Set()); // códigos registrados en otras entregas
  const hermanosRef = useRef(null); // segundo código de una etiqueta -> el que se contó
  if (hermanosRef.current === null) hermanosRef.current = leerJson(claveHermanos(entregaId)) || {};

  const [datos, setDatos] = useState(null);
  const [sinConexion, setSinConexion] = useState(false);
  const [errorCarga, setErrorCarga] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [duplicado, setDuplicado] = useState(null); // { codigo, info, uuid }
  const [misma, setMisma] = useState(null); // { lectura, canvas, principal }
  const [recientes, setRecientes] = useState([]); // leídos que aún no terminan de guardarse
  const [ultimo, setUltimo] = useState(null); // { uuid, codigo, estado }
  const [retomar, setRetomar] = useState(null); // { codigo, paqueteId } o { codigo, uuid }
  const [dialogo, setDialogo] = useState(null); // { tipo: 'eliminar' | 'reenvio', ... }
  const [manual, setManual] = useState(null); // texto del ingreso manual, o null si está cerrado
  const [paso, setPaso] = useState('escanear'); // escanear | firmar
  const [recienFinalizada, setRecienFinalizada] = useState(false);
  const [ventas, setVentas] = useState(null); // qué pasó con las ventas de Facebook al finalizar
  const [firma, setFirma] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [destello, setDestello] = useState(null);
  const [foto, setFoto] = useState(null);
  const [escaneando, setEscaneando] = useState(false); // cámara encendida: en el teléfono ocupa toda la pantalla
  const [quitando, setQuitando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const { data } = await apiClient.get(`/api/conteo/entregas/${entregaId}`);
      // Se conserva lo que se confirmó mientras llegaba esta respuesta (el servidor no quita paquetes).
      setDatos((actual) => {
        if (actual?.entrega.id !== data.entrega.id) return data;
        const ids = new Set(data.paquetes.map((p) => p.id));
        return { ...data, paquetes: [...actual.paquetes.filter((p) => !ids.has(p.id)), ...data.paquetes] };
      });
      setSinConexion(false);
      setErrorCarga('');
    } catch (err) {
      if (err.response) {
        setErrorCarga(err.response.data?.error || 'No se pudo cargar la entrega');
        return;
      }
      const guardado = leerJson(claveCache(entregaId));
      setSinConexion(true);
      if (guardado) setDatos((actual) => actual || guardado);
      else setErrorCarga('Sin conexión: no se pudo cargar la entrega');
    }
  }, [entregaId]);

  useEffect(() => { cargar(); }, [cargar]);

  // Al entrar o salir de la pantalla completa se parte desde arriba.
  useEffect(() => {
    window.scrollTo(0, 0);
    contenedorRef.current?.scrollTo(0, 0);
  }, [escaneando]);

  useEffect(() => {
    apiClient.get('/api/conteo/codigos', { params: { excepto: entregaId } })
      .then(({ data }) => { otrosRef.current = new Set(data.codigos); })
      .catch(() => {}); // sin la lista, el repetido avisa cuando responde el servidor
  }, [entregaId]);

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

  // Respuestas del servidor: las subidas van en segundo plano mientras se sigue escaneando.
  const { cola, recargar: recargarCola } = useColaConteo(user.id, ({
    estado, item, paquete, info, error: motivoRechazo,
  }) => {
    if (item.entregaId !== entregaId) return;
    const cambiarUltimo = (cambio) => setUltimo((u) => (u?.uuid === item.uuid ? cambio && { ...u, ...cambio } : u));
    if (estado === 'pendiente') { cambiarUltimo({ estado: 'pendiente' }); return; }
    setSinConexion(false);
    if (estado === 'ok') {
      agregarPaquete(paquete);
      cambiarUltimo({ estado: 'ok' });
      if (item.dudoso) {
        // Parecía repetido y no lo era (se borró el anterior): se cuenta.
        setDuplicado((d) => (d?.uuid === item.uuid ? null : d));
        avisar('correcto');
      }
      return;
    }
    cambiarUltimo(null);
    // Ya se resolvió en pantalla antes de que llegara la respuesta.
    if (descartadosRef.current.has(item.uuid) || (reenviadosRef.current.has(item.uuid) && !item.motivo)) return;
    if (estado === 'duplicado') {
      if (!item.dudoso) avisar('duplicado'); // los dudosos ya sonaron al leerlos
      setDuplicado({ codigo: item.codigo, uuid: item.uuid, info });
    } else {
      avisar('duplicado');
      setDuplicado((d) => (d?.uuid === item.uuid ? null : d));
      setError(`${item.codigo}: ${motivoRechazo}`);
    }
  });

  const paquetes = datos?.paquetes ?? [];
  const entrega = datos?.entrega;
  const vivos = paquetes.filter((p) => !p.eliminado_at);
  const colaEntrega = cola.filter((i) => i.entregaId === entregaId);
  const enTelefono = [
    ...colaEntrega,
    ...recientes.filter((r) => r.entregaId === entregaId && !colaEntrega.some((c) => c.uuid === r.uuid)),
  ].filter((i) => !descartadosRef.current.has(i.uuid));
  const enServidor = new Set(paquetes.map((p) => p.uuid));
  const pendientes = enTelefono.filter((i) => i.estado === 'pendiente' && !i.dudoso && !enServidor.has(i.uuid));
  const porRevisar = enTelefono.filter((i) => (i.estado !== 'pendiente' || i.dudoso) && i.uuid !== duplicado?.uuid);
  const atrasado = (i) => sinConexion || Date.now() - Date.parse(i.escaneadoAt) > ATRASO_MS;
  const sinEnviar = pendientes.filter(atrasado).length;
  const total = vivos.length + pendientes.length;
  const facebook = [...vivos, ...pendientes].filter((p) => esFacebook(p.codigo)).length;
  // La lista se muestra por tipo, cada grupo con lo que aún no sube y lo ya guardado.
  const porSubir = separarPorTipo(pendientes.slice().reverse());
  const grupos = separarPorTipo(paquetes)
    .map((g, i) => ({ ...g, porSubir: porSubir[i].lista, cuenta: g.lista.filter((p) => !p.eliminado_at).length + porSubir[i].lista.length }))
    .filter((g) => g.lista.length + g.porSubir.length > 0);
  const finalizada = Boolean(entrega?.finalizada_at);
  const editable = Boolean(entrega) && !finalizada && (entrega.usuario_id === user.id || controlTotal(user));
  // Abierta la puede eliminar quien la hace; finalizada, solo quien tiene control total.
  const puedeEliminar = controlTotal(user) || (!finalizada && editable);
  const leyendo = !ocupado && !duplicado && !misma && !retomar && !dialogo && manual === null && !foto && !quitando;

  // Un respiro tras cada lectura para alcanzar a ver el resultado.
  async function pausa() {
    setOcupado(true);
    await esperar(PAUSA_TRAS_LEER_MS);
    setOcupado(false);
  }

  async function anotarHermanos(codigo, canvas) {
    try {
      const otros = (await barrasEnLaFoto(canvas)).filter((c) => c !== codigo);
      if (otros.length === 0) return;
      otros.forEach((c) => { hermanosRef.current[c] = codigo; });
      localStorage.setItem(claveHermanos(entregaId), JSON.stringify(hermanosRef.current));
    } catch {
      // Es una ayuda: si falla, el escaneo se guarda igual.
    }
  }

  async function guardarYEnviar(item, canvas) {
    try {
      await esperar(30); // que se vea el aviso antes de ponerse a comprimir
      if (item.formato !== 'manual' && item.formato !== 'QRCode' && !esFacebook(item.codigo)) await anotarHermanos(item.codigo, canvas);
      await guardarEnCola({ ...item, ...(await prepararFotos(canvas)) });
      await recargarCola();
      if (!descartadosRef.current.has(item.uuid)) enviarEscaneo(item.uuid).catch(() => {});
    } catch (e) {
      avisar('duplicado');
      setUltimo(null);
      setError(`No se pudo guardar ${item.codigo} en el teléfono (${e?.message || 'sin espacio'}). Escanéalo de nuevo.`);
    } finally {
      setRecientes((lista) => lista.filter((r) => r.uuid !== item.uuid));
    }
  }

  // Suena y cuenta al instante; la foto se comprime y se sube después.
  function anotar({ codigo, texto, formato }, canvas) {
    const item = {
      uuid: nuevoUuid(),
      entregaId,
      usuarioId: user.id,
      codigo,
      texto,
      formato,
      escaneadoAt: new Date().toISOString(),
      estado: 'pendiente',
      dudoso: otrosRef.current.has(codigo),
    };
    setRecientes((lista) => [...lista, item]);
    if (item.dudoso) {
      avisar('duplicado');
      setUltimo(null);
      setDuplicado({ codigo, uuid: item.uuid, info: null });
    } else {
      avisar('correcto');
      setUltimo({ uuid: item.uuid, codigo, estado: 'enviando' });
    }
    guardadosRef.current.set(item.uuid, guardarYEnviar(item, canvas));
  }

  function registrar(lectura, canvas) {
    const { codigo, formato } = lectura;
    setError('');
    const previo = vivos.find((p) => p.codigo === codigo);
    const enCola = enTelefono.find((i) => i.codigo === codigo);
    const principal = hermanosRef.current[codigo];
    if (previo || enCola) {
      avisar('duplicado');
      setUltimo(null);
      setDuplicado(enCola?.estado === 'duplicado' ? { codigo, uuid: enCola.uuid, info: enCola.info } : {
        codigo,
        info: {
          misma_entrega: true,
          usuario: previo?.escaneado_por || user.name,
          escaneado_at: previo?.escaneado_at || enCola.escaneadoAt,
        },
      });
    } else if (principal && formato !== 'QRCode' && formato !== 'manual'
      && [...vivos, ...enTelefono].some((p) => p.codigo === principal)) {
      avisar('duplicado');
      setUltimo(null);
      setMisma({ lectura, canvas, principal });
    } else {
      anotar(lectura, canvas);
    }
    return pausa();
  }

  function esOtroPaquete() {
    delete hermanosRef.current[misma.lectura.codigo];
    setMisma(null);
    anotar(misma.lectura, misma.canvas);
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

  function descartar(uuid) {
    setDuplicado(null);
    if (!uuid) return;
    descartadosRef.current.add(uuid);
    setRecientes((lista) => lista.filter((r) => r.uuid !== uuid));
    Promise.resolve(guardadosRef.current.get(uuid))
      .then(() => descartarEscaneo(uuid))
      .then(recargarCola)
      .catch(() => {});
  }

  async function reenviar(motivo) {
    const { uuid } = dialogo;
    setDialogo(null);
    setDuplicado(null);
    setError('');
    reenviadosRef.current.add(uuid);
    avisar('correcto');
    await guardadosRef.current.get(uuid);
    await cambiarEnCola(uuid, { estado: 'pendiente', motivo, dudoso: false });
    await recargarCola();
    enviarEscaneo(uuid).catch(() => {});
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

  async function eliminar(paquete) {
    if (!(await confirm('Queda en la lista como eliminado y no suma al total.', {
      title: `¿Eliminar ${paquete.codigo}?`, confirmLabel: 'Eliminar', danger: true,
    }))) return;
    await eliminarEnServidor(paquete.id);
  }

  async function eliminarEnServidor(id) {
    if (!(await pedir(() => apiClient.post(`/api/conteo/paquetes/${id}/eliminar`)))) return;
    setDatos((actual) => ({
      ...actual,
      paquetes: actual.paquetes.map((p) => (p.id === id
        ? { ...p, eliminado_at: new Date().toISOString(), eliminado_por: user.name }
        : p)),
    }));
    setUltimo(null);
    cargar();
  }

  // Deshace la última lectura, siga en el teléfono o ya haya llegado al servidor.
  async function quitarUltimo() {
    const { uuid, codigo } = ultimo;
    setQuitando(true); // que no lea otra etiqueta mientras se pregunta
    const seguro = await confirm('No suma al total. Puedes volver a escanearlo.', {
      title: `¿Quitar ${codigo}?`, confirmLabel: 'Quitar', danger: true,
    });
    if (seguro) {
      const registrado = paquetes.find((p) => p.uuid === uuid)?.id;
      setUltimo(null);
      setError('');
      descartadosRef.current.add(uuid);
      setRecientes((lista) => lista.filter((r) => r.uuid !== uuid));
      await guardadosRef.current.get(uuid);
      await descartarEscaneo(uuid); // va en turno: espera a que termine un envío en curso
      await recargarCola();
      const id = paqueteDe(uuid) || registrado;
      if (id) await eliminarEnServidor(id);
    }
    setQuitando(false);
  }

  async function eliminarEntrega() {
    if (!(await confirm(`Se borran la entrega, sus paquetes (${total}), las fotos y la firma. No se puede recuperar.`, {
      title: `¿Eliminar la entrega #${entregaId}?`, confirmLabel: 'Eliminar entrega', danger: true,
    }))) return;
    if (!(await pedir(() => apiClient.delete(`/api/conteo/entregas/${entregaId}`)))) return;
    enTelefono.forEach((i) => descartar(i.uuid)); // incluye las fotos que aún se estén comprimiendo
    await olvidarEntrega(entregaId);
    navigate(finalizada && !recienFinalizada ? '/conteo/historial' : '/conteo');
  }

  function abrirRetomar(objetivo) {
    setError('');
    setRetomar(objetivo);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    contenedorRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function cambiarFoto({ codigo, uuid, paqueteId }, canvas) {
    try {
      const fotos = await prepararFotos(canvas);
      if (uuid) {
        await guardadosRef.current.get(uuid);
        if (await cambiarEnCola(uuid, fotos)) {
          await recargarCola();
          return;
        }
      }
      const id = paqueteId || paqueteDe(uuid) || paquetes.find((p) => p.uuid === uuid)?.id;
      await apiClient.put(`/api/conteo/paquetes/${id}/foto`, {
        foto: await blobABase64(fotos.foto),
        miniatura: await blobABase64(fotos.miniatura),
      });
      await cargar();
    } catch (err) {
      setError(`No se pudo guardar la nueva foto de ${codigo}: ${err.response?.data?.error || 'sin conexión'}. Repítela.`);
    }
  }

  function tomarFoto() {
    const canvas = camaraRef.current?.capturar();
    if (!canvas) {
      setError('Enciende la cámara para tomar la foto');
      return;
    }
    avisar('correcto');
    cambiarFoto(retomar, canvas);
    setRetomar(null);
  }

  async function finalizar() {
    let resultado;
    const ok = await pedir(async () => {
      ({ data: resultado } = await apiClient.post(`/api/conteo/entregas/${entregaId}/finalizar`, { firma }));
    });
    if (!ok) return;
    setVentas(resultado);
    setDatos((actual) => ({ ...actual, entrega: { ...actual.entrega, finalizada_at: new Date().toISOString(), firma } }));
    setPaso('escanear');
    setFirma('');
    setRecienFinalizada(true);
    window.scrollTo(0, 0);
    cargar();
  }

  async function reabrir() {
    if (!(await confirm('Se borra la firma y se podrán agregar o eliminar paquetes. El chofer tendrá que firmar de nuevo.', {
      title: '¿Reabrir la entrega?', confirmLabel: 'Reabrir',
    }))) return;
    if (!(await pedir(() => apiClient.post(`/api/conteo/entregas/${entregaId}/reabrir`)))) return;
    await cargar();
    setRecienFinalizada(false);
    window.scrollTo(0, 0);
  }

  if (!entrega) {
    return (
      <Layout>
        <div className="conteo">
          <Link to="/conteo" className="conteo-volver">← Entregas</Link>
          {errorCarga ? <div className="alert alert-error">{errorCarga}</div> : <div className="page-loading"><div className="spinner" /></div>}
          {errorCarga === 'La entrega no existe' && colaEntrega.length > 0 && (
            <button type="button" className="btn btn-secondary conteo-grande" onClick={() => colaEntrega.forEach((i) => descartar(i.uuid))}>
              Descartar los escaneos guardados ({colaEntrega.length})
            </button>
          )}
        </div>
      </Layout>
    );
  }

  if (recienFinalizada) {
    return (
      <Layout>
        {error && <div className="conteo"><div className="alert alert-error">{error}</div></div>}
        <EntregaLista
          entrega={entrega}
          paquetes={paquetes}
          ventas={ventas}
          puedeReabrir={controlTotal(user)}
          ocupado={guardando}
          onReabrir={reabrir}
          onInicio={() => navigate('/conteo')}
          onDetalle={() => { setRecienFinalizada(false); window.scrollTo(0, 0); }}
          onEliminar={puedeEliminar ? eliminarEntrega : null}
        />
        {dialogoConfirmar}
      </Layout>
    );
  }

  return (
    <Layout>
      <div ref={contenedorRef} className={`conteo${escaneando ? ' conteo--escaneando' : ''}`}>
        <Link to={finalizada ? '/conteo/historial' : '/conteo'} className="conteo-volver">
          ← {finalizada ? 'Historial' : 'Entregas'}
        </Link>

        <div className="conteo-barra">
          <strong>{total}</strong>
          <div>
            <ConteoTipos facebook={facebook} total={total} />
            <span className="conteo-barra-nota">Entrega #{entrega.id} · chofer {entrega.chofer} · escanea {entrega.usuario}</span>
          </div>
          {sinEnviar > 0 && <em>{sinEnviar} sin enviar</em>}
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
            {controlTotal(user) && (
              <button type="button" className="btn btn-secondary conteo-grande" onClick={reabrir} disabled={guardando}>
                Reabrir entrega
              </button>
            )}
            {puedeEliminar && (
              <button type="button" className="btn btn-secondary conteo-grande conteo-borrar" onClick={eliminarEntrega} disabled={guardando}>
                Eliminar entrega completa
              </button>
            )}
          </>
        )}

        {editable && paso === 'escanear' && (
          <>
            <CamaraEscaner ref={camaraRef} leyendo={leyendo} onLectura={registrar} onActiva={setEscaneando}>
              {duplicado && (
                <div className="conteo-alerta" role="alert">
                  <p className="conteo-veredicto">Duplicado</p>
                  <p className="conteo-codigo">{duplicado.codigo}</p>
                  <p>{duplicado.info ? textoDuplicado(duplicado.info) : 'Este código ya salió en otra entrega.'}</p>
                </div>
              )}
              {misma && (
                <div className="conteo-alerta conteo-alerta--aviso" role="alert">
                  <p className="conteo-veredicto">¿Misma etiqueta?</p>
                  <p className="conteo-codigo">{misma.lectura.codigo}</p>
                  <p>Se veía junto a {misma.principal}, que ya está contado.</p>
                </div>
              )}
            </CamaraEscaner>

            {duplicado && (
              <div className="conteo-fila">
                <button type="button" className="btn btn-primary" onClick={() => descartar(duplicado.uuid)}>
                  {duplicado.uuid ? 'No agregar' : 'Continuar'}
                </button>
                {duplicado.uuid && !duplicado.info?.misma_entrega && (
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

            {misma && (
              <div className="conteo-fila">
                <button type="button" className="btn btn-primary" onClick={() => setMisma(null)}>No contar</button>
                <button type="button" className="btn btn-secondary" onClick={esOtroPaquete}>Es otro paquete</button>
              </div>
            )}

            {retomar && (
              <div className="conteo-retomar">
                <p>Nueva foto para <strong>{retomar.codigo}</strong>: deja la etiqueta completa a la vista.</p>
                <div className="conteo-fila">
                  <button type="button" className="btn btn-secondary" onClick={() => setRetomar(null)}>Cancelar</button>
                  <button type="button" className="btn btn-primary" onClick={tomarFoto}>Tomar foto</button>
                </div>
              </div>
            )}

            {ultimo && !retomar && !duplicado && !misma && (
              <div className="conteo-ultimo" aria-live="polite">
                <div>
                  <strong>{ultimo.codigo} <Tipo codigo={ultimo.codigo} /></strong>
                  <span>
                    {ultimo.estado === 'ok' && 'Guardado'}
                    {ultimo.estado === 'enviando' && 'Contado, subiendo la foto…'}
                    {ultimo.estado === 'pendiente' && 'Guardado en el teléfono, se envía al volver la señal'}
                  </span>
                </div>
                <div className="conteo-fila">
                  <button type="button" className="btn btn-secondary" onClick={() => abrirRetomar({ codigo: ultimo.codigo, uuid: ultimo.uuid })}>
                    Repetir foto
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={quitarUltimo} disabled={guardando}>
                    Quitar
                  </button>
                </div>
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

            {/* Escaneando queda fijo abajo, salvo mientras se escribe un código (lo taparía). */}
            <div className={`conteo-pie${manual === null ? '' : ' conteo-pie--suelto'}`}>
              <button
                type="button"
                className="btn btn-primary conteo-grande"
                onClick={() => { setError(''); setUltimo(null); setRetomar(null); setDuplicado(null); setMisma(null); setPaso('firmar'); }}
                disabled={total === 0 || enTelefono.length > 0}
              >
                {pendientes.length > 0 && sinEnviar === 0 && porRevisar.length === 0 ? `Subiendo ${pendientes.length}…` : 'Finalizar entrega'}
              </button>
            </div>
            {(sinEnviar > 0 || porRevisar.length > 0) && (
              <p className="conteo-ayuda">
                Para finalizar, todos los escaneos deben estar enviados{porRevisar.length > 0 ? ' y los de "Por revisar" resueltos' : ''}.
              </p>
            )}
            <button type="button" className="btn btn-secondary conteo-grande conteo-borrar" onClick={eliminarEntrega} disabled={guardando}>
              Eliminar entrega completa
            </button>
          </>
        )}

        {editable && paso === 'firmar' && (
          <section>
            <h2>Firma del chofer</h2>
            <p className="conteo-ayuda">
              {entrega.chofer} (RUT {entrega.rut}) recibe {total} {total === 1 ? 'paquete' : 'paquetes'}.
            </p>
            {facebook > 0 && <p className="conteo-ayuda">Al finalizar, las ventas de Facebook pasan a &quot;En camino&quot;.</p>}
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
                    <span>
                      {i.estado === 'duplicado' && textoDuplicado(i.info)}
                      {i.estado === 'rechazado' && i.error}
                      {i.estado === 'pendiente' && 'Ya salió en otra entrega: falta que el servidor confirme cuál.'}
                    </span>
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

        {paso === 'escanear' && grupos.map((g) => (
          <section key={g.tipo}>
            <h2 className={`conteo-grupo conteo-grupo--${g.tipo.toLowerCase()}`}>
              {g.tipo} <b>{g.cuenta}</b>
            </h2>
            <ul className="conteo-lista">
              {g.porSubir.map((i) => (
                <li key={i.uuid} className="conteo-item">
                  <FotoLocal blob={i.miniatura} alt={i.codigo} onVer={() => setFoto(i.foto)} />
                  <div>
                    <strong>{i.codigo}</strong>
                    <span>{formatHora(i.escaneadoAt)} · {atrasado(i) ? 'sin enviar' : 'subiendo…'}</span>
                  </div>
                </li>
              ))}
              {g.lista.map((p) => (
                <li key={p.id} className={`conteo-item${p.eliminado_at ? ' conteo-item--eliminado' : ''}`}>
                  <FotoServidor paquete={p} onVer={setFoto} />
                  <div>
                    <strong>{p.codigo}</strong>
                    <span>{formatHora(p.escaneado_at)} · {p.escaneado_por}{p.formato === 'manual' ? ' · a mano' : ''}</span>
                    {p.salida > 1 && <span>Sale de nuevo: {p.motivo_reenvio}</span>}
                    {p.eliminado_at && (
                      <span>Eliminado por {p.eliminado_por} a las {formatHora(p.eliminado_at)}{p.motivo_eliminacion ? `: ${p.motivo_eliminacion}` : ''}</span>
                    )}
                    {editable && !p.eliminado_at && (
                      <div className="conteo-fila">
                        <button type="button" className="btn btn-secondary" onClick={() => abrirRetomar({ codigo: p.codigo, paqueteId: p.id })}>
                          Repetir foto
                        </button>
                        <button type="button" className="btn btn-secondary" onClick={() => eliminar(p)} disabled={guardando}>
                          Eliminar
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {dialogo?.tipo === 'reenvio' && (
        <TextoDialog
          titulo="El paquete sale de nuevo"
          ayuda="Escribe por qué volvió a salir (por ejemplo: no estaba el cliente)."
          confirmar="Registrar salida"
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
