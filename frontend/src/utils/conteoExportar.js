// Comprobante PDF, Excel y textos para compartir de una entrega del conteo.
import { pedirFoto } from '../components/conteo/Fotos';
import { formatDate, formatHora } from './format';
import { separarPorTipo, tipoDe } from './tiposConteo';

const vivos = (paquetes) => paquetes
  .filter((p) => !p.eliminado_at)
  .sort((a, b) => a.escaneado_at.localeCompare(b.escaneado_at));

// Facebook y General por separado, sin los grupos vacíos.
const grupos = (lista) => separarPorTipo(lista).filter((g) => g.lista.length > 0);
const resumen = (lista) => separarPorTipo(lista).map((g) => `${g.tipo}: ${g.lista.length}`).join(' · ');

export const nombreArchivo = (entrega, extension) =>
  `entrega-${entrega.id}-${String(entrega.iniciada_at).slice(0, 10)}.${extension}`;

export function textoEntrega(entrega, paquetes) {
  const lista = vivos(paquetes);
  return [
    `Entrega #${entrega.id} · ${formatDate(entrega.iniciada_at)}`,
    `Chofer: ${entrega.chofer} (${entrega.rut})`,
    `Escaneó: ${entrega.usuario}`,
    `Total: ${lista.length} paquetes`,
    resumen(lista),
    ...grupos(lista).flatMap((g) => [
      '',
      `${g.tipo} (${g.lista.length})`,
      ...g.lista.map((p, i) => `${i + 1}. ${p.codigo} (${formatHora(p.escaneado_at)})`),
    ]),
  ].join('\n');
}

export async function descargarExcel(filas, archivo) {
  const XLSX = await import('xlsx');
  // Dentro de cada entrega, primero las de Facebook y después las generales.
  const ordenadas = [...filas].sort((a, b) => a.entrega_id - b.entrega_id || tipoDe(a.codigo).localeCompare(tipoDe(b.codigo)));
  const hoja = XLSX.utils.json_to_sheet(ordenadas.map((p) => ({
    Entrega: p.entrega_id,
    Fecha: formatDate(p.iniciada_at),
    Chofer: p.chofer,
    RUT: p.rut,
    Código: p.codigo,
    Tipo: tipoDe(p.codigo),
    Escaneado: formatDate(p.escaneado_at),
    'Escaneó': p.escaneado_por,
    Salida: p.salida,
    'Motivo de reenvío': p.motivo_reenvio || '',
    Estado: p.eliminado_at ? 'Eliminado' : 'Entregado',
    'Eliminado por': p.eliminado_por || '',
    'Fecha de eliminación': p.eliminado_at ? formatDate(p.eliminado_at) : '',
  })));
  hoja['!cols'] = [8, 17, 24, 13, 20, 10, 17, 20, 7, 28, 11, 20, 17, 28].map((wch) => ({ wch }));
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, hoja, 'Paquetes');
  XLSX.writeFile(libro, archivo);
}

// Reduce la foto para que un PDF con cientos de paquetes se pueda mandar por WhatsApp.
async function fotoParaPdf(blob) {
  const imagen = await createImageBitmap(blob);
  const escala = Math.min(1, 1100 / Math.max(imagen.width, imagen.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(imagen.width * escala);
  canvas.height = Math.round(imagen.height * escala);
  canvas.getContext('2d').drawImage(imagen, 0, 0, canvas.width, canvas.height);
  imagen.close();
  return { datos: canvas.toDataURL('image/jpeg', 0.6), proporcion: canvas.width / canvas.height };
}

export async function pdfEntrega(entrega, paquetes, alAvanzar) {
  const { default: JsPDF } = await import('jspdf');
  const lista = vivos(paquetes);
  const pdf = new JsPDF({ unit: 'mm', format: 'a4' });
  let y = 18;
  const linea = (texto, tamano = 11, negrita = false) => {
    pdf.setFont('helvetica', negrita ? 'bold' : 'normal');
    pdf.setFontSize(tamano);
    pdf.text(String(texto), 14, y);
    y += tamano * 0.55;
  };

  linea(`Comprobante de entrega #${entrega.id}`, 16, true);
  linea(`Fecha: ${formatDate(entrega.iniciada_at)}`);
  linea(`Chofer: ${entrega.chofer} · RUT ${entrega.rut}`);
  linea(`Escaneó: ${entrega.usuario}`);
  linea(`Total de paquetes: ${lista.length}`, 13, true);
  linea(resumen(lista));

  for (const g of grupos(lista)) {
    y += 4;
    if (y > 270) { pdf.addPage(); y = 18; }
    linea(`${g.tipo} (${g.lista.length})`, 12, true);
    g.lista.forEach((p, i) => {
      if (y > 280) { pdf.addPage(); y = 18; }
      linea(`${i + 1}.  ${p.codigo}    ${formatHora(p.escaneado_at)}`, 10);
    });
  }

  if (entrega.firma) {
    if (y > 235) { pdf.addPage(); y = 18; }
    y += 6;
    linea('Firma del chofer', 11, true);
    pdf.addImage(entrega.firma, 'PNG', 14, y, 72, 30);
  }

  // Cuatro fotos por hoja, cada una con su código. Cada tipo empieza en hoja aparte, con su título.
  const gruposFoto = grupos(lista.filter((p) => p.tiene_foto));
  const totalFotos = gruposFoto.reduce((suma, g) => suma + g.lista.length, 0);
  let hecha = 0;
  for (const g of gruposFoto) {
    for (let i = 0; i < g.lista.length; i++) {
      const p = g.lista[i];
      alAvanzar?.(++hecha, totalFotos);
      const hueco = i % 4;
      pdf.setFont('helvetica', 'bold');
      if (hueco === 0) {
        pdf.addPage();
        pdf.setFontSize(13);
        pdf.text(`Fotos ${g.tipo}`, 12, 10);
      }
      const x = 12 + (hueco % 2) * 96;
      const arriba = 17 + Math.floor(hueco / 2) * 140;
      pdf.setFontSize(10);
      pdf.text(p.codigo, x, arriba);
      const foto = await fotoParaPdf(await pedirFoto(p.id, { version: p.foto_tomada_at }));
      const alto = Math.min(132, 90 / foto.proporcion);
      pdf.addImage(foto.datos, 'JPEG', x, arriba + 2, alto * foto.proporcion, alto);
    }
  }

  return pdf.output('blob');
}

export function descargarBlob(blob, archivo) {
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = archivo;
  enlace.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
