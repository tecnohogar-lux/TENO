// Una entrega en el historial: abre su detalle y, aparte, permite eliminarla.
import { Link } from 'react-router-dom';
import { ConteoTipos } from './Tipos';
import { formatHora } from '../../utils/format';

export default function TarjetaEntrega({ entrega, onEliminar }) {
  return (
    <div className="conteo-con-accion">
      <Link to={`/conteo/entrega/${entrega.id}`} className="conteo-tarjeta">
        <strong>{entrega.total}</strong>
        <div>
          <span>#{entrega.id} · Chofer {entrega.chofer}</span>
          <span className="conteo-barra-nota">
            {formatHora(entrega.iniciada_at)} · {entrega.usuario} · {entrega.finalizada_at ? 'finalizada' : 'abierta'}
          </span>
          <ConteoTipos facebook={entrega.facebook} total={entrega.total} />
        </div>
      </Link>
      {onEliminar && (
        <button type="button" className="btn btn-secondary conteo-eliminar" onClick={() => onEliminar(entrega)} aria-label={`Eliminar entrega #${entrega.id}`}>
          Eliminar
        </button>
      )}
    </div>
  );
}
