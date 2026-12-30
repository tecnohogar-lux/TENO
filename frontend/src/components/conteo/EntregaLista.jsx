// Pantalla que aparece al finalizar una entrega.
import CompartirFotos from './CompartirFotos';
import { ConteoTipos } from './Tipos';
import { esFacebook } from '../../utils/tiposConteo';

export default function EntregaLista({
  entrega, paquetes, ventas, puedeReabrir, ocupado, onReabrir, onInicio, onDetalle, onEliminar,
}) {
  const vivos = paquetes.filter((p) => !p.eliminado_at);
  const total = vivos.length;
  const facebook = vivos.filter((p) => esFacebook(p.codigo)).length;

  return (
    <div className="conteo conteo-exito">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="50" />
        <path d="M27 52l16 16 31-34" />
      </svg>
      <h1>Entrega finalizada</h1>
      <p className="conteo-exito-total">{total} {total === 1 ? 'paquete' : 'paquetes'}</p>
      <ConteoTipos facebook={facebook} total={total} />
      <p className="conteo-ayuda">Entrega #{entrega.id} · Chofer {entrega.chofer}</p>
      {ventas?.en_camino > 0 && (
        <p className="conteo-finalizada">
          {ventas.en_camino === 1 ? '1 venta pasó' : `${ventas.en_camino} ventas pasaron`} a &quot;En camino&quot;
        </p>
      )}
      {ventas?.sin_cambio?.length > 0 && (
        <div className="alert alert-error conteo-sin-cambio" role="alert">
          <strong>Revisa antes de que salgan:</strong>
          {ventas.sin_cambio.map((v) => <span key={v.codigo}>{v.codigo}: {v.motivo}</span>)}
        </div>
      )}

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
