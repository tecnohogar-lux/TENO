// Lectura de etiquetas de plataformas (Mercado Libre Flex y con barra, Falabella directo).
// Solo se lee lo que está dentro del recuadro: el QR le gana a la barra y, si caben dos barras,
// se toma la de arriba (en Falabella es el número de orden).
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

// El lector se sirve desde la propia app; sin esto la librería lo descarga de un CDN externo.
prepareZXingModule({
  overrides: { locateFile: (ruta, prefijo) => (ruta.endsWith('.wasm') ? wasmUrl : prefijo + ruta) },
});

// Sin EAN/UPC a propósito: son los códigos del producto, no del envío.
const FORMATOS = ['QRCode', 'Code128', 'Code39', 'ITF'];

// Recuadro de lectura, como fracción de la imagen de la cámara. Va algo arriba del centro para
// que, al apuntar a un código de la parte alta, el resto de la etiqueta todavía quepa en la foto.
export const RECUADRO = { x: 0.05, y: 0.2, ancho: 0.9, alto: 0.35 };

const PESO_OBJETIVO = 210 * 1024;

// El QR de Mercado Libre es un JSON y su "id" es el mismo número que la barra.
export function normalizarCodigo(texto) {
  const limpio = String(texto).trim();
  if (limpio.startsWith('{')) {
    try {
      const { id } = JSON.parse(limpio);
      if (id) return String(id);
    } catch {
      // No era JSON: se guarda el texto tal cual.
    }
  }
  return limpio;
}

// desplazamiento: dónde empieza, dentro de la imagen completa, el trozo que se leyó.
async function leer(imageData, desplazamiento = { x: 0, y: 0 }) {
  const resultados = await readBarcodes(imageData, {
    formats: FORMATOS,
    tryHarder: true,
    maxNumberOfSymbols: 8,
  });
  return resultados
    .filter((r) => r.isValid && r.text)
    .map((r) => ({
      formato: r.format,
      texto: r.text,
      codigo: normalizarCodigo(r.text),
      y: desplazamiento.y + (r.position.topLeft.y + r.position.bottomRight.y) / 2,
    }));
}

export function leerRecuadro(canvas) {
  const x = Math.round(canvas.width * RECUADRO.x);
  const y = Math.round(canvas.height * RECUADRO.y);
  const ancho = Math.round(canvas.width * RECUADRO.ancho);
  const alto = Math.round(canvas.height * RECUADRO.alto);
  const contexto = canvas.getContext('2d', { willReadFrequently: true });
  return leer(contexto.getImageData(x, y, ancho, alto), { x, y });
}

// Todas las barras que se ven en la foto. Sirve para reconocer el segundo código de una misma
// etiqueta (Falabella trae dos) si después cae dentro del recuadro.
export async function barrasEnLaFoto(canvas) {
  const contexto = canvas.getContext('2d', { willReadFrequently: true });
  const codigos = await leer(contexto.getImageData(0, 0, canvas.width, canvas.height));
  return codigos.filter((c) => c.formato !== 'QRCode').map((c) => c.codigo);
}

export function elegirCodigo(candidatos) {
  const qr = candidatos.filter((c) => c.formato === 'QRCode');
  const lista = qr.length > 0 ? qr : candidatos;
  return [...lista].sort((a, b) => a.y - b.y)[0];
}

// No se usa canvas.toBlob: espera un momento libre del teléfono (cerca de 1 s por intento) y con la
// cámara andando casi nunca lo hay. toDataURL comprime de inmediato.
function aBlob(canvas, calidad) {
  const binario = atob(canvas.toDataURL('image/jpeg', calidad).split(',')[1]);
  return new Blob([Uint8Array.from(binario, (c) => c.charCodeAt(0))], { type: 'image/jpeg' });
}

// Baja primero la calidad y recién después el tamaño, para que la letra chica siga legible.
export async function comprimirFoto(origen) {
  let blob;
  let canvas;
  for (const ladoMayor of [1920, 1600, 1400, 1200]) {
    const escala = Math.min(1, ladoMayor / Math.max(origen.width, origen.height));
    canvas = document.createElement('canvas');
    canvas.width = Math.round(origen.width * escala);
    canvas.height = Math.round(origen.height * escala);
    canvas.getContext('2d').drawImage(origen, 0, 0, canvas.width, canvas.height);
    for (const calidad of [0.9, 0.8, 0.7, 0.6]) {
      blob = aBlob(canvas, calidad);
      if (blob.size <= PESO_OBJETIVO) return { blob, ancho: canvas.width, alto: canvas.height };
    }
  }
  return { blob, ancho: canvas.width, alto: canvas.height };
}

export function copiarCanvas(origen) {
  const copia = document.createElement('canvas');
  copia.width = origen.width;
  copia.height = origen.height;
  copia.getContext('2d').drawImage(origen, 0, 0);
  return copia;
}

// Foto comprimida y miniatura de un cuadro de la cámara.
export async function prepararFotos(origen) {
  const { blob } = await comprimirFoto(origen);
  const mini = document.createElement('canvas');
  mini.width = 160;
  mini.height = Math.round((origen.height / origen.width) * 160);
  mini.getContext('2d').drawImage(origen, 0, 0, mini.width, mini.height);
  return { foto: blob, miniatura: aBlob(mini, 0.7) };
}

export function blobABase64(blob) {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = () => resolve(String(lector.result).split(',')[1]);
    lector.onerror = () => reject(lector.error);
    lector.readAsDataURL(blob);
  });
}
