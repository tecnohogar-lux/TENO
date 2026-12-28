// Escaneos guardados en el teléfono, con reintento automático al volver la señal.
import { useCallback, useEffect, useRef, useState } from 'react';
import { alResolver, enviarPendientes, leerCola } from '../utils/colaConteo';

const CADA_MS = 8000;

export default function useColaConteo(usuarioId, alResponder) {
  const [cola, setCola] = useState([]);
  const alResponderRef = useRef(alResponder);
  alResponderRef.current = alResponder;

  const recargar = useCallback(async () => {
    try {
      setCola(await leerCola(usuarioId));
    } catch {
      // Sin IndexedDB (modo privado): la pantalla avisa al intentar guardar.
    }
  }, [usuarioId]);

  // Primero se avisa (el paquete pasa a la lista) y después se relee la cola: el total no parpadea.
  useEffect(() => alResolver((resultado) => {
    alResponderRef.current?.(resultado);
    recargar();
  }), [recargar]);

  useEffect(() => {
    const sincronizar = async () => {
      try {
        await enviarPendientes(usuarioId);
        await recargar();
      } catch {
        // Se reintenta en la siguiente vuelta.
      }
    };
    recargar();
    sincronizar();
    const alVolver = () => { if (document.visibilityState === 'visible') sincronizar(); };
    window.addEventListener('online', sincronizar);
    document.addEventListener('visibilitychange', alVolver);
    const reloj = setInterval(sincronizar, CADA_MS);
    return () => {
      window.removeEventListener('online', sincronizar);
      document.removeEventListener('visibilitychange', alVolver);
      clearInterval(reloj);
    };
  }, [usuarioId, recargar]);

  return { cola, recargar };
}
