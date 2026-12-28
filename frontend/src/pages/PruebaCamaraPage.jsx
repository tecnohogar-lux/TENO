// Prueba de cámara del futuro módulo "Conteo de etiquetas". No guarda ni envía nada:
// las lecturas y las fotos viven solo en la pantalla hasta salir de ella.
import { useCallback, useEffect, useRef, useState } from 'react';
import Layout from '../components/Layout';
import {
  RECUADRO, comprimirFoto, elegirCodigo, leerRecuadro, leerTodo,
} from '../utils/lecturaEtiquetas';
import {
  avisarCorrecto, avisarDuplicado, prepararSonido, puedeVibrar,
} from '../utils/avisosEscaneo';

const ESPERA_QR_MS = 500; // tras ver una barra, margen para que aparezca un QR
const PAUSA_MS = 80;
const OLVIDAR_MS = 1000; // tiempo sin ver el último código para volver a aceptarlo
const ACOMODAR_MS = 1500; // pausa al repetir la foto, para volver a apuntar

const porcentaje = (n) => `${n * 100}%`;

function copiarCanvas(origen) {
  const copia = document.createElement('canvas');
  copia.width = origen.width;
  copia.height = origen.height;
  copia.getContext('2d').drawImage(origen, 0, 0);
  return copia;
}

export default function PruebaCamaraPage() {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const canvasRef = useRef(null);
  const ignorarRef = useRef(null); // { codigo, visto } del último leído, para no releerlo al instante
  const lecturasRef = useRef([]);
  const leerDesdeRef = useRef(0);

  const [estado, setEstado] = useState('apagada'); // apagada | abriendo | leyendo | resultado
  const [error, setError] = useState('');
  const [resolucion, setResolucion] = useState(null);
  const [hayLinterna, setHayLinterna] = useState(false);
  const [linterna, setLinterna] = useState(false);
  const [resultado, setResultado] = useState(null);
  const [lecturas, setLecturas] = useState([]);
  const [destello, setDestello] = useState('');
  const [copiado, setCopiado] = useState(false);
  lecturasRef.current = lecturas;

  const apagar = useCallback(() => {
    streamRef.current?.getTracks().forEach((pista) => pista.stop());
    streamRef.current = null;
    setLinterna(false);
    setHayLinterna(false);
  }, []);

  useEffect(() => apagar, [apagar]);

  useEffect(() => {
    if (!destello) return undefined;
    const t = setTimeout(() => setDestello(''), 700);
    return () => clearTimeout(t);
  }, [destello]);

  async function encender() {
    prepararSonido();
    setError('');
    setEstado('abriendo');
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Este navegador no permite usar la cámara (la dirección debe empezar con https).');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      video.srcObject = stream;
      await video.play();
      setEstado('leyendo');
      // Algunos teléfonos informan la linterna un momento después de abrir la cámara.
      setTimeout(() => {
        setHayLinterna(Boolean(stream.getVideoTracks()[0]?.getCapabilities?.().torch));
      }, 600);
    } catch (e) {
      apagar();
      setEstado('apagada');
      setError(e.name === 'NotAllowedError'
        ? 'No diste permiso para usar la cámara. Actívalo en los ajustes del navegador.'
        : e.message || 'No se pudo abrir la cámara.');
    }
  }

  async function alternarLinterna() {
    try {
      await streamRef.current.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: !linterna }] });
      setLinterna(!linterna);
    } catch {
      setError('El teléfono no dejó encender la linterna.');
    }
  }

  const registrar = useCallback(async (elegido, foto, analisis) => {
    const duplicado = lecturasRef.current.some((l) => l.codigo === elegido.codigo);
    if (duplicado) avisarDuplicado(); else avisarCorrecto();
    setDestello(duplicado ? 'duplicado' : 'correcto');
    ignorarRef.current = { codigo: elegido.codigo, visto: performance.now() };

    const [comprimida, todos] = await Promise.all([comprimirFoto(foto), leerTodo(foto)]);
    const lectura = {
      ...elegido,
      duplicado,
      analisis,
      todos,
      url: URL.createObjectURL(comprimida.blob),
      kb: Math.round(comprimida.blob.size / 1024),
      medidas: `${comprimida.ancho} × ${comprimida.alto}`,
    };
    setLecturas((antes) => [...antes, lectura]);
    setResultado(lectura);
  }, []);

  // Ciclo de lectura: solo corre en estado "leyendo" y se corta al aceptar un código.
  useEffect(() => {
    if (estado !== 'leyendo') return undefined;
    let activo = true;
    let temporizador;
    let primero = null; // momento en que se vio el primer candidato
    const candidatos = new Map();

    // En iPhone la cámara puede quedar detenida al volver de la pantalla de resultado.
    videoRef.current?.play().catch(() => {});

    async function paso() {
      const video = videoRef.current;
      if (!activo || !video) return;
      try {
        if (video.videoWidth && performance.now() >= leerDesdeRef.current) {
          if (!canvasRef.current) canvasRef.current = document.createElement('canvas');
          const canvas = canvasRef.current;
          if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            setResolucion({ ancho: video.videoWidth, alto: video.videoHeight });
          }
          canvas.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0);
          const inicio = performance.now();
          let codigos = await leerRecuadro(canvas);
          if (!activo) return;

          const ahora = performance.now();
          const analisis = Math.round(ahora - inicio);
          const ignorado = ignorarRef.current;
          if (ignorado) {
            if (codigos.some((c) => c.codigo === ignorado.codigo)) ignorado.visto = ahora;
            else if (ahora - ignorado.visto > OLVIDAR_MS) ignorarRef.current = null;
            codigos = codigos.filter((c) => c.codigo !== ignorarRef.current?.codigo);
          }

          if (codigos.length > 0) {
            primero = primero ?? ahora;
            const foto = copiarCanvas(canvas);
            codigos.forEach((c) => candidatos.set(`${c.formato}:${c.texto}`, { ...c, foto }));
          }

          const lista = [...candidatos.values()];
          const hayQr = lista.some((c) => c.formato === 'QRCode');
          if (lista.length > 0 && (hayQr || ahora - primero >= ESPERA_QR_MS)) {
            const { foto, ...elegido } = elegirCodigo(lista);
            activo = false;
            setEstado('resultado');
            await registrar(elegido, foto, analisis);
            return;
          }
        }
      } catch (e) {
        setError(`El lector falló: ${e.message}`);
        setEstado('apagada');
        apagar();
        return;
      }
      temporizador = setTimeout(paso, PAUSA_MS);
    }

    paso();
    return () => {
      activo = false;
      clearTimeout(temporizador);
    };
  }, [estado, registrar, apagar]);

  function siguiente() {
    setResultado(null);
    setCopiado(false);
    setEstado(streamRef.current ? 'leyendo' : 'apagada');
  }

  function repetir() {
    URL.revokeObjectURL(resultado.url);
    setLecturas((antes) => antes.filter((l) => l !== resultado));
    ignorarRef.current = null;
    leerDesdeRef.current = performance.now() + ACOMODAR_MS;
    siguiente();
  }

  function probarAviso(tipo) {
    prepararSonido();
    if (tipo === 'duplicado') avisarDuplicado(); else avisarCorrecto();
    setDestello(tipo);
  }

  async function copiarInforme() {
    const lineas = [
      `Teléfono: ${navigator.userAgent}`,
      `Cámara: ${resolucion ? `${resolucion.ancho} × ${resolucion.alto}` : 'sin abrir'}`,
      `Linterna: ${hayLinterna ? 'sí' : 'no'} · Vibración: ${puedeVibrar() ? 'sí' : 'no'}`,
      ...lecturas.map((l, i) => [
        `${i + 1}) ${l.codigo} (${l.formato}), análisis ${l.analisis} ms, foto ${l.kb} KB ${l.medidas}`,
        `   en la foto: ${l.todos.map((c) => `${c.formato} ${c.texto}`).join(' | ') || 'ninguno'}`,
      ].join('\n')),
    ];
    try {
      await navigator.clipboard.writeText(lineas.join('\n'));
      setCopiado(true);
    } catch {
      setError('No se pudo copiar. Toma una captura de pantalla.');
    }
  }

  const distintos = new Set(lecturas.map((l) => l.codigo)).size;

  return (
    <Layout>
      <div className="conteo">
        <h1>Prueba de cámara</h1>
        <p className="conteo-ayuda">
          No guarda ni envía nada. Pon dentro del recuadro el código que quieres leer, dejando
          la etiqueta completa a la vista.
        </p>

        {error && <div className="alert alert-error">{error}</div>}

        <div className="conteo-contador">
          <strong>{distintos}</strong> {distintos === 1 ? 'paquete leído' : 'paquetes leídos'}
        </div>

        <div
          className={`conteo-visor${estado === 'leyendo' ? '' : ' conteo-visor--oculto'}`}
          style={{ '--proporcion': resolucion ? resolucion.ancho / resolucion.alto : 0.5625 }}
        >
          <video ref={videoRef} playsInline muted />
          <div
            className="conteo-recuadro"
            style={{
              left: porcentaje(RECUADRO.x),
              top: porcentaje(RECUADRO.y),
              width: porcentaje(RECUADRO.ancho),
              height: porcentaje(RECUADRO.alto),
            }}
          />
        </div>

        {(estado === 'apagada' || estado === 'abriendo') && (
          <button className="btn btn-primary conteo-grande" onClick={encender} disabled={estado === 'abriendo'}>
            {estado === 'abriendo' ? 'Abriendo cámara…' : 'Encender cámara'}
          </button>
        )}

        {estado === 'leyendo' && hayLinterna && (
          <button className="btn btn-secondary conteo-grande" onClick={alternarLinterna} aria-pressed={linterna}>
            {linterna ? 'Apagar linterna' : 'Encender linterna'}
          </button>
        )}

        {estado === 'resultado' && !resultado && <p className="conteo-ayuda">Guardando la foto…</p>}

        {resultado && (
          <section className={`conteo-resultado${resultado.duplicado ? ' conteo-resultado--duplicado' : ''}`}>
            <p className="conteo-veredicto">{resultado.duplicado ? 'Duplicado' : 'Correcto'}</p>
            <p className="conteo-codigo">{resultado.codigo}</p>
            <p className="conteo-ayuda">
              {resultado.formato === 'QRCode' ? 'Código QR' : 'Código de barra'} · foto de {resultado.kb} KB
              ({resultado.medidas}) · el teléfono tarda {resultado.analisis} ms por lectura
            </p>
            <button className="btn btn-primary conteo-grande" onClick={siguiente}>Siguiente</button>
            <button className="btn btn-secondary conteo-grande" onClick={repetir}>Repetir foto</button>
            <p className="conteo-ayuda">Toca la foto para verla grande y revisar si se lee la etiqueta.</p>
            <a href={resultado.url} target="_blank" rel="noreferrer">
              <img className="conteo-foto" src={resultado.url} alt={`Etiqueta ${resultado.codigo}`} />
            </a>
            <details>
              <summary>Todos los códigos que hay en la foto ({resultado.todos.length})</summary>
              <ul>
                {resultado.todos.map((c) => (
                  <li key={`${c.formato}:${c.texto}`}>{c.formato}: {c.texto}</li>
                ))}
              </ul>
            </details>
          </section>
        )}

        <div className="conteo-pruebas">
          <button className="btn btn-secondary" onClick={() => probarAviso('correcto')}>Probar sonido correcto</button>
          <button className="btn btn-secondary" onClick={() => probarAviso('duplicado')}>Probar sonido duplicado</button>
          <button className="btn btn-secondary" onClick={copiarInforme}>
            {copiado ? 'Resultados copiados' : 'Copiar resultados'}
          </button>
        </div>
        <p className="conteo-ayuda">
          Vibración: {puedeVibrar() ? 'este teléfono la permite' : 'este navegador no la permite'}.
          {estado === 'leyendo' && !hayLinterna && ' Linterna: no disponible.'}
        </p>
      </div>

      {destello && <div className={`conteo-destello conteo-destello--${destello}`} aria-hidden="true" />}
    </Layout>
  );
}
