// Escaneos guardados en el teléfono, con reintento automático al volver la señal.
import { useCallback, useEffect, useRef, useState } from 'react';
import { enviarPendientes, leerCola } from '../utils/colaConteo';

const CADA_MS = 8000;

export default function useColaConteo(usuarioId, alEnviar) {
  const [cola, setCola] = useState([]);
  const alEnviarRef = useRef(alEnviar);
  alEnviarRef.current = alEnviar;

  const recargar = useCallback(async () => {
    try {
      setCola(await leerCola(usuarioId));
    } catch {
      // Sin IndexedDB (modo privado): la pantalla avisa al intentar guardar.
    }
  }, [usuarioId]);

  useEffect(() => {
    const sincronizar = async () => {
      try {
        const cambios = await enviarPendientes(usuarioId);
        await recargar();
        if (cambios.length > 0) alEnviarRef.current?.(cambios);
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
