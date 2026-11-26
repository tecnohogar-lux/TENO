import { useNavigate } from 'react-router-dom';

// Dos accesos directos del dashboard: abren el formulario de registro de cada módulo.
// La página destino lee `state.abrirFormulario` y despliega el formulario al llegar.
export default function AccesosRapidos() {
  const navigate = useNavigate();
  return (
    <div className="tablero-acciones">
      <button type="button" className="tablero-accion" onClick={() => navigate('/retiro-tienda', { state: { abrirFormulario: true } })}>
        <span>Registrar Retiro en Tienda</span>
        <span className="tablero-accion__flecha" aria-hidden="true">→</span>
      </button>
      <button type="button" className="tablero-accion" onClick={() => navigate('/shipping', { state: { abrirFormulario: true } })}>
        <span>Registrar Delivery Santiago</span>
        <span className="tablero-accion__flecha" aria-hidden="true">→</span>
      </button>
    </div>
  );
}
