// Comparte las fotos sueltas de una entrega por WhatsApp u otra app. Las fotos se preparan recién al
// tocar el botón. El teléfono solo deja compartir justo después de un toque: si prepararlas tardó
// demasiado, quedan listas y se envían con un segundo toque.
import { useState } from 'react';
import { descargarBlob } from '../../utils/conteoExportar';
import { pedirFoto } from './Fotos';

const POR_TANDA = 10; // máximo de archivos que los teléfonos comparten de una vez

export default function CompartirFotos({ paquetes, principal = false }) {
  const [tanda, setTanda] = useState(0);
  const [listas, setListas] = useState(null); // { clave, archivos } a la espera del segundo toque
  const [preparando, setPreparando] = useState(false);
  const [aviso, setAviso] = useState('');

  const conFoto = paquetes
    .filter((p) => !p.eliminado_at && p.tiene_foto)
    .sort((a, b) => a.escaneado_at.localeCompare(b.escaneado_at));
  const tandas = Math.ceil(conFoto.length / POR_TANDA);
  const desde = tanda * POR_TANDA + 1;
  const hasta = Math.min(conFoto.length, desde + POR_TANDA - 1);
  const lote = conFoto.slice(desde - 1, hasta);
  const clave = lote.map((p) => `${p.id}:${p.foto_tomada_at}`).join();
  const fotos = listas?.clave === clave ? listas.archivos : null;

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
    if (tandas > 1) setTanda((t) => (t + 1) % tandas);
  }

  async function alTocar() {
    setAviso('');
    if (fotos) {
      compartir(fotos);
      return;
    }
    setPreparando(true);
    try {
      // Todas a la vez, para alcanzar a compartir con este mismo toque.
      const archivos = await Promise.all(lote.map(async (p) => new File(
        [await pedirFoto(p.id, { version: p.foto_tomada_at })],
        `${p.codigo.replace(/[^\w-]+/g, '_')}.jpg`,
        { type: 'image/jpeg' }
      )));
      await compartir(archivos);
    } catch {
      setAviso('No se pudieron preparar las fotos. Revisa la conexión y toca de nuevo.');
    } finally {
      setPreparando(false);
    }
  }

  if (tandas === 0) return null;

  const rango = tandas > 1 ? ` ${desde} a ${hasta} (de ${conFoto.length})` : ` (${conFoto.length})`;
  let texto = `Compartir fotos${rango}`;
  if (preparando) texto = 'Preparando fotos…';
  else if (fotos) texto = `Fotos listas: toca para enviar${tandas > 1 ? ` (${desde} a ${hasta})` : ''}`;

  return (
    <>
      {aviso && <div className="alert alert-error">{aviso}</div>}
      <button
        type="button"
        className={`btn ${fotos || principal ? 'btn-primary' : 'btn-secondary'} conteo-grande`}
        onClick={alTocar}
        disabled={preparando}
      >
        {texto}
      </button>
    </>
  );
}
