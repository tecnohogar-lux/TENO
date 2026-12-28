// Comprobante PDF, Excel y textos para compartir de una entrega del conteo.
import { pedirFoto } from '../components/conteo/Fotos';
import { formatDate, formatHora } from './format';

const vivos = (paquetes) => paquetes
  .filter((p) => !p.eliminado_at)
  .sort((a, b) => a.escaneado_at.localeCompare(b.escaneado_at));

export const nombreArchivo = (entrega, extension) =>
  `entrega-${entrega.id}-${String(entrega.iniciada_at).slice(0, 10)}.${extension}`;

export function textoEntrega(entrega, paquetes) {
  const lista = vivos(paquetes);
  return [
    `Entrega #${entrega.id} · ${formatDate(entrega.iniciada_at)}`,
    `Chofer: ${entrega.chofer} (${entrega.rut})`,
    `Escaneó: ${entrega.usuario}`,
    `Total: ${lista.length} paquetes`,
    '',
    ...lista.map((p, i) => `${i + 1}. ${p.codigo} (${formatHora(p.escaneado_at)})`),
  ].join('\n');
}

export async function descargarExcel(filas, archivo) {
  const XLSX = await import('xlsx');
  const hoja = XLSX.utils.json_to_sheet(filas.map((p) => ({
    Entrega: p.entrega_id,
    Fecha: formatDate(p.iniciada_at),
    Chofer: p.chofer,
    RUT: p.rut,
    Código: p.codigo,
    Escaneado: formatDate(p.escaneado_at),
    'Escaneó': p.escaneado_por,
    Salida: p.salida,
    'Motivo de reenvío': p.motivo_reenvio || '',
    Estado: p.eliminado_at ? 'Eliminado' : 'Entregado',
    'Eliminado por': p.eliminado_por || '',
    'Fecha de eliminación': p.eliminado_at ? formatDate(p.eliminado_at) : '',
    'Motivo de eliminación': p.motivo_eliminacion || '',
  })));
  hoja['!cols'] = [8, 17, 24, 13, 20, 17, 20, 7, 28, 11, 20, 17, 28].map((wch) => ({ wch }));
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
  y += 3;

  lista.forEach((p, i) => {
    if (y > 280) { pdf.addPage(); y = 18; }
    linea(`${i + 1}.  ${p.codigo}    ${formatHora(p.escaneado_at)}`, 10);
  });

  if (entrega.firma) {
    if (y > 235) { pdf.addPage(); y = 18; }
    y += 6;
    linea('Firma del chofer', 11, true);
    pdf.addImage(entrega.firma, 'PNG', 14, y, 72, 30);
  }

  // Cuatro fotos por hoja, cada una con su código.
  const conFoto = lista.filter((p) => p.tiene_foto);
  for (let i = 0; i < conFoto.length; i++) {
    alAvanzar?.(i + 1, conFoto.length);
    const hueco = i % 4;
    if (hueco === 0) pdf.addPage();
    const x = 12 + (hueco % 2) * 96;
    const arriba = 12 + Math.floor(hueco / 2) * 140;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.text(conFoto[i].codigo, x, arriba);
    const foto = await fotoParaPdf(await pedirFoto(conFoto[i].id, { version: conFoto[i].foto_tomada_at }));
    const alto = Math.min(132, 90 / foto.proporcion);
    pdf.addImage(foto.datos, 'JPEG', x, arriba + 2, alto * foto.proporcion, alto);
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
