// Envía las fotos sueltas de una entrega por WhatsApp u otra app. Las fotos se preparan recién al
// tocar el botón. El teléfono solo deja compartir justo después de un toque: si prepararlas tardó
// demasiado, quedan listas y se envían con un segundo toque.
// Chrome (Android y computador) rechaza más de 10 archivos al compartir, así que ahí además se
// pueden descargar todas y adjuntarlas juntas desde la galería.
import { useState } from 'react';
import { descargarBlob } from '../../utils/conteoExportar';
import { pedirFoto } from './Fotos';
import { separarPorTipo, tipoDe } from '../../utils/tiposConteo';

const ES_IPHONE = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);
const POR_TANDA = ES_IPHONE ? 100 : 10; // en iPhone, el máximo que acepta WhatsApp
const DESCARGAS_A_LA_VEZ = 6;
const PAUSA_ENTRE_DESCARGAS_MS = 250; // si salen todas juntas, el navegador descarta algunas

const esperar = (ms) => new Promise((resolver) => { setTimeout(resolver, ms); });

// Baja las fotos del servidor, unas pocas a la vez, y las devuelve como archivos en el mismo orden.
async function traerArchivos(paquetes, nombre, alAvanzar) {
  const archivos = new Array(paquetes.length);
  let siguiente = 0;
  let hechas = 0;
  let fallo = false;
  async function traer() {
    while (!fallo && siguiente < paquetes.length) {
      const i = siguiente;
      siguiente += 1;
      const p = paquetes[i];
      try {
        const blob = await pedirFoto(p.id, { version: p.foto_tomada_at });
        archivos[i] = new File([blob], nombre(p, i), { type: 'image/jpeg' });
      } catch (e) {
        fallo = true;
        throw e;
      }
      hechas += 1;
      alAvanzar(hechas);
    }
  }
  await Promise.all(Array.from({ length: Math.min(DESCARGAS_A_LA_VEZ, paquetes.length) }, traer));
  return archivos;
}

// El tipo va en el nombre del archivo, para reconocerlas también fuera de la app.
const nombreCodigo = (p) => `${tipoDe(p.codigo)}_${p.codigo.replace(/[^\w-]+/g, '_')}`;

export default function CompartirFotos({ paquetes, principal = false }) {
  const [tanda, setTanda] = useState(0);
  const [listas, setListas] = useState(null); // { clave, archivos } a la espera del segundo toque
  const [ocupado, setOcupado] = useState(null); // 'compartir' | 'descargar'
  const [hechas, setHechas] = useState(0);
  const [aviso, setAviso] = useState('');
  const [ayuda, setAyuda] = useState('');

  // Salen agrupadas: primero las de Facebook y después las generales.
  const conFoto = separarPorTipo(paquetes
    .filter((p) => !p.eliminado_at && p.tiene_foto)
    .sort((a, b) => a.escaneado_at.localeCompare(b.escaneado_at)))
    .flatMap((g) => g.lista);
  const tandas = Math.ceil(conFoto.length / POR_TANDA);
  const actual = tanda < tandas ? tanda : 0;
  const desde = actual * POR_TANDA + 1;
  const hasta = Math.min(conFoto.length, desde + POR_TANDA - 1);
  const lote = conFoto.slice(desde - 1, hasta);
  const clave = lote.map((p) => `${p.id}:${p.foto_tomada_at}`).join();
  const fotos = listas?.clave === clave ? listas.archivos : null;
  const conDescarga = !ES_IPHONE && tandas > 1;

  async function compartir(archivos) {
    try {
      if (navigator.canShare?.({ files: archivos })) await navigator.share({ files: archivos });
      else {
        archivos.forEach((f) => descargarBlob(f, f.name));
        setAviso('Este navegador no permite compartir archivos: las fotos se descargaron.');
      }
    } catch (e) {
      // El toque ya caducó: se dejan listas para enviarlas con otro.
      if (e.name === 'NotAllowedError') setListas({ clave, archivos });
      // AbortError: la persona cerró la ventana de compartir.
      else if (e.name !== 'AbortError') setAviso('No se pudieron compartir las fotos. Inténtalo de nuevo.');
      return;
    }
    setListas(null);
    if (tandas > 1) setTanda((actual + 1) % tandas);
  }

  // Prepara las fotos mostrando el avance y luego hace con ellas lo que pida el botón.
  async function preparar(accion, lista, nombre, despues) {
    setAviso('');
    setAyuda('');
    setHechas(0);
    setOcupado(accion);
    try {
      await despues(await traerArchivos(lista, nombre, setHechas));
    } catch {
      setAviso('No se pudieron preparar las fotos. Revisa la conexión y toca de nuevo.');
    } finally {
      setOcupado(null);
    }
  }

  function alCompartir() {
    if (fotos) {
      setAviso('');
      compartir(fotos);
      return;
    }
    preparar('compartir', lote, (p) => `${nombreCodigo(p)}.jpg`, compartir);
  }

  function alDescargar() {
    const nombre = (p, i) => `entrega${p.entrega_id}_${String(i + 1).padStart(3, '0')}_${nombreCodigo(p)}.jpg`;
    preparar('descargar', conFoto, nombre, async (archivos) => {
      setAyuda('Si el teléfono pregunta por descargar varios archivos, toca Permitir. Después, en WhatsApp: '
        + 'adjuntar, Galería, carpeta Download, marca hasta 100 y envía.');
      for (const [i, f] of archivos.entries()) {
        setHechas(i + 1);
        descargarBlob(f, f.name);
        await esperar(PAUSA_ENTRE_DESCARGAS_MS);
      }
    });
  }

  if (tandas === 0) return null;

  const rango = tandas > 1 ? `${desde} a ${hasta}` : '';
  let textoCompartir = `Compartir fotos (${conFoto.length})`;
  if (conDescarga) textoCompartir = `Compartir de a 10: ${rango}`;
  else if (tandas > 1) textoCompartir = `Compartir fotos ${rango} (de ${conFoto.length})`;
  if (ocupado === 'compartir') textoCompartir = `Preparando fotos… ${hechas} de ${lote.length}`;
  else if (fotos) textoCompartir = `Fotos listas: toca para enviar${rango ? ` (${rango})` : ''}`;

  const estiloCompartir = fotos || (principal && !conDescarga) ? 'btn-primary' : 'btn-secondary';

  return (
    <>
      {aviso && <div className="alert alert-error">{aviso}</div>}
      {conDescarga && (
        <button
          type="button"
          className={`btn ${principal ? 'btn-primary' : 'btn-secondary'} conteo-grande`}
          onClick={alDescargar}
          disabled={Boolean(ocupado)}
        >
          {ocupado === 'descargar' ? `Descargando… ${hechas} de ${conFoto.length}` : `Descargar las ${conFoto.length} fotos`}
        </button>
      )}
      {ayuda && <p className="conteo-ayuda">{ayuda}</p>}
      <button
        type="button"
        className={`btn ${estiloCompartir} conteo-grande`}
        onClick={alCompartir}
        disabled={Boolean(ocupado)}
      >
        {textoCompartir}
      </button>
    </>
  );
}
