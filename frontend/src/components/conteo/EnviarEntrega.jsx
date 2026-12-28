// Reenviar los códigos y las fotos de una entrega por WhatsApp u otra app del teléfono.
// El teléfono solo deja compartir justo después de un toque, por eso los archivos se preparan
// primero y se envían con un segundo botón.
import { useState } from 'react';
import {
  descargarBlob, descargarExcel, nombreArchivo, pdfEntrega, textoEntrega,
} from '../../utils/conteoExportar';
import CompartirFotos from './CompartirFotos';

const puedeCompartir = (archivos) => Boolean(navigator.canShare?.({ files: archivos }));

export default function EnviarEntrega({ entrega, paquetes }) {
  const [pdf, setPdf] = useState(null);
  const [ocupado, setOcupado] = useState('');
  const [aviso, setAviso] = useState('');

  async function hacer(mensaje, tarea) {
    setOcupado(mensaje);
    setAviso('');
    try {
      await tarea();
    } catch (e) {
      // AbortError: la persona cerró la ventana de compartir.
      if (e.name !== 'AbortError') setAviso('No se pudo completar. Revisa la conexión e inténtalo de nuevo.');
    } finally {
      setOcupado('');
    }
  }

  const compartirCodigos = () => hacer('codigos', async () => {
    const text = textoEntrega(entrega, paquetes);
    if (navigator.share) await navigator.share({ text });
    else {
      await navigator.clipboard.writeText(text);
      setAviso('Lista copiada: pégala donde quieras enviarla.');
    }
  });

  const prepararPdf = () => hacer('pdf', async () => {
    const blob = await pdfEntrega(entrega, paquetes, (n, total) => setOcupado(`pdf ${n} de ${total}`));
    setPdf(new File([blob], nombreArchivo(entrega, 'pdf'), { type: 'application/pdf' }));
  });

  const enviarPdf = () => hacer('enviando', async () => {
    if (puedeCompartir([pdf])) await navigator.share({ files: [pdf] });
    else {
      descargarBlob(pdf, pdf.name);
      setAviso('Este navegador no permite compartir archivos: el PDF se descargó.');
    }
  });

  return (
    <section className="conteo-enviar">
      <h2>Reenviar esta entrega</h2>
      {aviso && <div className="alert alert-error">{aviso}</div>}

      <button type="button" className="btn btn-primary conteo-grande" onClick={compartirCodigos} disabled={Boolean(ocupado)}>
        Enviar la lista de códigos
      </button>

      {pdf ? (
        <button type="button" className="btn btn-primary conteo-grande" onClick={enviarPdf} disabled={Boolean(ocupado)}>
          Enviar PDF con códigos y fotos
        </button>
      ) : (
        <button type="button" className="btn btn-secondary conteo-grande" onClick={prepararPdf} disabled={Boolean(ocupado)}>
          {ocupado.startsWith('pdf') ? `Preparando PDF… ${ocupado.slice(4)}` : 'Preparar PDF con códigos y fotos'}
        </button>
      )}

      <CompartirFotos paquetes={paquetes} />

      <div className="conteo-fila">
        {pdf && (
          <button type="button" className="btn btn-secondary" onClick={() => descargarBlob(pdf, pdf.name)}>Descargar PDF</button>
        )}
        <button
          type="button"
          className="btn btn-secondary"
          disabled={Boolean(ocupado)}
          onClick={() => hacer('excel', () => descargarExcel(
            paquetes.map((p) => ({ ...p, chofer: entrega.chofer, rut: entrega.rut, iniciada_at: entrega.iniciada_at })),
            nombreArchivo(entrega, 'xlsx')
          ))}
        >
          Descargar Excel
        </button>
      </div>
    </section>
  );
}
