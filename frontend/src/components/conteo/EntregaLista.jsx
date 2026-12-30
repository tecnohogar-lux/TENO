// Pantalla que aparece al finalizar una entrega.
import CompartirFotos from './CompartirFotos';

export default function EntregaLista({
  entrega, paquetes, puedeReabrir, ocupado, onReabrir, onInicio, onDetalle, onEliminar,
}) {
  const total = paquetes.filter((p) => !p.eliminado_at).length;

  return (
    <div className="conteo conteo-exito">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="50" />
        <path d="M27 52l16 16 31-34" />
      </svg>
      <h1>Entrega finalizada</h1>
      <p className="conteo-exito-total">{total} {total === 1 ? 'paquete' : 'paquetes'}</p>
      <p className="conteo-ayuda">Entrega #{entrega.id} · Chofer {entrega.chofer}</p>

      <CompartirFotos paquetes={paquetes} principal />
      {puedeReabrir && (
        <button type="button" className="btn btn-secondary conteo-grande" onClick={onReabrir} disabled={ocupado}>
          Reabrir entrega
        </button>
      )}
      <button type="button" className="btn btn-secondary conteo-grande" onClick={onInicio}>
        Volver al inicio
      </button>
      <button type="button" className="conteo-enlace" onClick={onDetalle}>
        Ver detalle, PDF y lista de códigos
      </button>
      {onEliminar && (
        <button type="button" className="btn btn-secondary conteo-grande conteo-borrar" onClick={onEliminar} disabled={ocupado}>
          Eliminar entrega completa
        </button>
      )}
    </div>
  );
}
