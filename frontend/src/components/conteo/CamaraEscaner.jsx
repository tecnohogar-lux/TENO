// Cámara con recuadro de lectura. Lee un código a la vez mientras "leyendo" sea verdadero y espera
// a que onLectura termine antes de seguir. El último código leído no se vuelve a tomar hasta que
// salga de la vista.
import {
  forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState,
} from 'react';
import {
  RECUADRO, copiarCanvas, elegirCodigo, leerRecuadro,
} from '../../utils/lecturaEtiquetas';
import { prepararSonido } from '../../utils/avisosEscaneo';

const ESPERA_QR_MS = 250; // tras ver una barra, margen para que aparezca un QR
const PAUSA_MS = 80;
const OLVIDAR_MS = 1000;

const porcentaje = (n) => `${n * 100}%`;

const CamaraEscaner = forwardRef(function CamaraEscaner({ leyendo, onLectura, children }, ref) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const canvasRef = useRef(null);
  const ignorarRef = useRef(null);
  const onLecturaRef = useRef(onLectura);
  onLecturaRef.current = onLectura;

  const [estado, setEstado] = useState('apagada'); // apagada | abriendo | encendida
  const [error, setError] = useState('');
  const [proporcion, setProporcion] = useState(0.5625);
  const [hayLinterna, setHayLinterna] = useState(false);
  const [linterna, setLinterna] = useState(false);

  const apagar = useCallback(() => {
    streamRef.current?.getTracks().forEach((pista) => pista.stop());
    streamRef.current = null;
    setLinterna(false);
    setHayLinterna(false);
    setEstado('apagada');
  }, []);

  useEffect(() => apagar, [apagar]);

  // Copia del cuadro actual, o null si la cámara está apagada.
  function capturar() {
    const video = videoRef.current;
    if (!streamRef.current || !video?.videoWidth) return null;
    if (!canvasRef.current) canvasRef.current = document.createElement('canvas');
    const canvas = canvasRef.current;
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      setProporcion(video.videoWidth / video.videoHeight);
    }
    canvas.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0);
    return canvas;
  }
  const capturarRef = useRef(capturar);
  capturarRef.current = capturar;
  useImperativeHandle(ref, () => ({
    capturar: () => {
      const canvas = capturarRef.current();
      return canvas ? copiarCanvas(canvas) : null;
    },
  }), []);

  async function encender() {
    prepararSonido();
    setError('');
    setEstado('abriendo');
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Este navegador no permite usar la cámara.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      streamRef.current = stream;
      stream.getVideoTracks()[0].onended = apagar;
      const video = videoRef.current;
      video.srcObject = stream;
      await video.play();
      setEstado('encendida');
      // Algunos teléfonos informan la linterna un momento después de abrir la cámara.
      setTimeout(() => {
        setHayLinterna(Boolean(stream.getVideoTracks()[0]?.getCapabilities?.().torch));
      }, 600);
    } catch (e) {
      apagar();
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

  // Al volver a la app, algunos teléfonos dejan la imagen detenida.
  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState === 'visible' && streamRef.current) videoRef.current?.play().catch(() => {});
    };
    document.addEventListener('visibilitychange', alVolver);
    return () => document.removeEventListener('visibilitychange', alVolver);
  }, []);

  useEffect(() => {
    if (estado !== 'encendida' || !leyendo) return undefined;
    let activo = true;
    let temporizador;
    let primero = null;
    const candidatos = new Map();

    async function paso() {
      if (!activo) return;
      try {
        const canvas = capturarRef.current();
        if (canvas) {
          let codigos = await leerRecuadro(canvas);
          if (!activo) return;

          const ahora = performance.now();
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
            const { foto, y, ...elegido } = elegirCodigo(lista);
            ignorarRef.current = { codigo: elegido.codigo, visto: ahora };
            candidatos.clear();
            primero = null;
            await onLecturaRef.current(elegido, foto);
          }
        }
      } catch (e) {
        setError(`El lector falló: ${e.message}`);
        apagar();
        return;
      }
      if (activo) temporizador = setTimeout(paso, PAUSA_MS);
    }

    videoRef.current?.play().catch(() => {});
    paso();
    return () => {
      activo = false;
      clearTimeout(temporizador);
    };
  }, [estado, leyendo, apagar]);

  return (
    <div className="conteo-camara">
      {error && <div className="alert alert-error">{error}</div>}

      <div
        className={`conteo-visor${estado === 'encendida' ? '' : ' conteo-visor--oculto'}`}
        style={{ '--proporcion': proporcion }}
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
        {hayLinterna && (
          <button type="button" className="conteo-linterna" onClick={alternarLinterna} aria-pressed={linterna}>
            {linterna ? 'Apagar linterna' : 'Linterna'}
          </button>
        )}
        {children}
      </div>

      {estado !== 'encendida' && (
        <button type="button" className="btn btn-primary conteo-grande" onClick={encender} disabled={estado === 'abriendo'}>
          {estado === 'abriendo' ? 'Abriendo cámara…' : 'Comenzar a escanear'}
        </button>
      )}
    </div>
  );
});

export default CamaraEscaner;
