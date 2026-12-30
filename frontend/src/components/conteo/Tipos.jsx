// Cómo se ven los dos tipos de etiqueta: "Facebook" (las propias, FB…) y "General" (el resto).
import { tipoDe } from '../../utils/tiposConteo';

export function Tipo({ codigo }) {
  const tipo = tipoDe(codigo);
  return <span className={`conteo-tipo conteo-tipo--${tipo.toLowerCase()}`}>{tipo}</span>;
}

// Cuántas hay de cada uno.
export function ConteoTipos({ facebook = 0, total }) {
  return (
    <span className="conteo-tipos">
      <span className="conteo-tipo conteo-tipo--facebook">Facebook <b>{facebook}</b></span>
      <span className="conteo-tipo conteo-tipo--general">General <b>{total - facebook}</b></span>
    </span>
  );
}
