import { useEffect, useState } from 'react';
import useFetch from '../hooks/useFetch';
import useIsMobile from '../hooks/useIsMobile';

const DIA_LABEL = { 0: 'domingo', 6: 'sábado' };

function getHoraLimiteDeHoy(settings) {
  if (!settings) return null;
  const dow = new Date().getDay(); // 0 = domingo, 6 = sábado
  if (dow === 0) return settings.envio_deadline_hora_domingo || settings.envio_deadline_hora;
  if (dow === 6) return settings.envio_deadline_hora_sabado || settings.envio_deadline_hora;
  return settings.envio_deadline_hora;
}

function getRemaining(horaLimite) {
  if (!horaLimite) return null;
  const [h, m] = horaLimite.split(':').map(Number);
  const now = new Date();
  const deadline = new Date();
  deadline.setHours(h, m, 0, 0);

  const diffMs = deadline.getTime() - now.getTime();
  if (diffMs <= 0) return { closed: true };

  const totalMinutes = Math.floor(diffMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return { closed: false, hours, minutes };
}

export default function DeadlineBanner() {
  const { data } = useFetch('/api/settings');
  const movil = useIsMobile();
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(interval);
  }, []);

  const horaLimite = getHoraLimiteDeHoy(data);
  if (!horaLimite) return null;

  const remaining = getRemaining(horaLimite);
  if (!remaining) return null;

  const diaLabel = DIA_LABEL[new Date().getDay()];

  return (
    <div className={`tablero-plazo${remaining.closed ? ' tablero-plazo--cerrado' : ''}`} role="status">
      <span className="tablero-plazo__punto" aria-hidden="true" />
      <span className="tablero-plazo__texto">
        {movil ? `Hora límite ${horaLimite}` : `Hora límite de envíos${diaLabel ? ` (${diaLabel})` : ''}: ${horaLimite}`}
      </span>
      <strong className="tablero-plazo__resto">
        {remaining.closed
          ? 'Envíos cerrados por hoy'
          : movil
            ? `quedan ${remaining.hours}h ${remaining.minutes}m`
            : `Quedan ${remaining.hours}h ${remaining.minutes}m para el último envío del día`}
      </strong>
    </div>
  );
}
