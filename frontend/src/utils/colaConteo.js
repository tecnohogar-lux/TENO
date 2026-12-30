// Cola de escaneos guardada en el teléfono (IndexedDB). Cada paquete se guarda aquí apenas se lee
// y se borra cuando el servidor lo confirma: si se corta internet, no se pierde.
import apiClient from '../api/client';
import { blobABase64 } from './lecturaEtiquetas';

// Copias que el teléfono guarda de cada entrega.
export const claveCache = (id) => `teno_conteo_entrega_${id}`;
export const claveHermanos = (id) => `teno_conteo_hermanos_${id}`;

const BASE = 'teno_conteo';
const ALMACEN = 'escaneos';

let abierta = null;

function abrir() {
  if (!abierta) {
    abierta = new Promise((resolve, reject) => {
      const pedido = indexedDB.open(BASE, 1);
      pedido.onupgradeneeded = () => pedido.result.createObjectStore(ALMACEN, { keyPath: 'uuid' });
      pedido.onsuccess = () => resolve(pedido.result);
      pedido.onerror = () => reject(pedido.error);
    }).catch((err) => {
      abierta = null;
      throw err;
    });
  }
  return abierta;
}

async function operar(modo, accion) {
  const db = await abrir();
  return new Promise((resolve, reject) => {
    const transaccion = db.transaction(ALMACEN, modo);
    const pedido = accion(transaccion.objectStore(ALMACEN));
    transaccion.oncomplete = () => resolve(pedido.result);
    transaccion.onerror = () => reject(transaccion.error);
    transaccion.onabort = () => reject(transaccion.error);
  });
}

export const guardarEnCola = (item) => operar('readwrite', (a) => a.put(item));
const quitarDeCola = (uuid) => operar('readwrite', (a) => a.delete(uuid));
const buscarEnCola = (uuid) => operar('readonly', (a) => a.get(uuid));

export async function leerCola(usuarioId) {
  const todos = await operar('readonly', (a) => a.getAll());
  return todos
    .filter((i) => i.usuarioId === usuarioId)
    .sort((a, b) => a.escaneadoAt.localeCompare(b.escaneadoAt));
}

// Quien muestre la cola se entera de cada respuesta del servidor, la haya pedido quien la haya pedido.
const oyentes = new Set();
export function alResolver(fn) {
  oyentes.add(fn);
  return () => oyentes.delete(fn);
}

// uuid del escaneo -> id del paquete ya registrado, para poder cambiarle la foto.
const enviados = new Map();
export const paqueteDe = (uuid) => enviados.get(uuid);

async function intentar(item) {
  try {
    const { data } = await apiClient.post(
      `/api/conteo/entregas/${item.entregaId}/paquetes`,
      {
        uuid: item.uuid,
        codigo: item.codigo,
        texto: item.texto,
        formato: item.formato,
        escaneado_at: item.escaneadoAt,
        motivo: item.motivo,
        foto: item.foto ? await blobABase64(item.foto) : null,
        miniatura: item.miniatura ? await blobABase64(item.miniatura) : null,
      },
      { timeout: 20000 }
    );
    enviados.set(item.uuid, data.paquete.id);
    await quitarDeCola(item.uuid);
    return { estado: 'ok', paquete: data.paquete };
  } catch (err) {
    const estadoHttp = err.response?.status;
    const info = err.response?.data?.duplicado;
    if (estadoHttp === 409 && info) {
      await guardarEnCola({ ...item, estado: 'duplicado', info });
      return { estado: 'duplicado', info };
    }
    // El servidor lo rechazó (entrega finalizada, sin permiso): reintentar no sirve.
    if ([400, 403, 404, 413].includes(estadoHttp)) {
      const error = err.response.data?.error || 'El servidor no aceptó este escaneo';
      await guardarEnCola({ ...item, estado: 'rechazado', error });
      return { estado: 'rechazado', error };
    }
    // Sin señal, servidor caído o sesión vencida: queda pendiente.
    return { estado: 'pendiente' };
  }
}

// Los envíos y los cambios a la cola van de a uno: así se conserva el orden, nada se manda dos
// veces a la vez y un cambio no se cruza con un envío en curso.
let cadena = Promise.resolve();

function enTurno(tarea) {
  const turno = cadena.then(tarea);
  cadena = turno.catch(() => {});
  return turno;
}

export const enviarEscaneo = (uuid) => enTurno(async () => {
  const item = await buscarEnCola(uuid);
  if (!item || item.estado !== 'pendiente') return null;
  const resultado = await intentar(item);
  oyentes.forEach((fn) => fn({ ...resultado, item }));
  return resultado;
});

// Devuelve false si el escaneo ya no está en el teléfono (ya se registró en el servidor).
export const cambiarEnCola = (uuid, cambios) => enTurno(async () => {
  const item = await buscarEnCola(uuid);
  if (!item) return false;
  await guardarEnCola({ ...item, ...cambios });
  return true;
});

export const descartarEscaneo = (uuid) => enTurno(() => quitarDeCola(uuid));

// Limpia lo que quede en el teléfono de una entrega que se acaba de eliminar.
export async function olvidarEntrega(entregaId) {
  const todos = await operar('readonly', (a) => a.getAll());
  await Promise.all(todos.filter((i) => i.entregaId === entregaId).map((i) => descartarEscaneo(i.uuid)));
  localStorage.removeItem(claveCache(entregaId));
  localStorage.removeItem(claveHermanos(entregaId));
}

// Reintenta todo lo pendiente.
export async function enviarPendientes(usuarioId) {
  const pendientes = (await leerCola(usuarioId)).filter((i) => i.estado === 'pendiente');
  for (const item of pendientes) {
    const resultado = await enviarEscaneo(item.uuid);
    if (resultado?.estado === 'pendiente') break; // sigue sin conexión
  }
}

export function nuevoUuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) =>
    (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16));
}
