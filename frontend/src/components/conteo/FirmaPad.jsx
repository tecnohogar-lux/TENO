// Firma en pantalla. onCambio recibe la imagen PNG, o '' si está en blanco.
import { useEffect, useRef, useState } from 'react';

const ANCHO = 600;
const ALTO = 250;

export default function FirmaPad({ onCambio }) {
  const canvasRef = useRef(null);
  const trazando = useRef(false);
  const [vacia, setVacia] = useState(true);

  function limpiar() {
    const ctx = canvasRef.current.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, ANCHO, ALTO);
    setVacia(true);
    onCambio('');
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(limpiar, []);

  function punto(e) {
    const caja = canvasRef.current.getBoundingClientRect();
    return [((e.clientX - caja.left) * ANCHO) / caja.width, ((e.clientY - caja.top) * ALTO) / caja.height];
  }

  function empezar(e) {
    e.currentTarget.setPointerCapture(e.pointerId);
    trazando.current = true;
    const ctx = canvasRef.current.getContext('2d');
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(...punto(e));
  }

  function trazar(e) {
    if (!trazando.current) return;
    const ctx = canvasRef.current.getContext('2d');
    ctx.lineTo(...punto(e));
    ctx.stroke();
    setVacia(false);
  }

  function terminar() {
    if (!trazando.current) return;
    trazando.current = false;
    onCambio(canvasRef.current.toDataURL('image/png'));
  }

  return (
    <div>
      <canvas
        ref={canvasRef}
        className="conteo-firma"
        width={ANCHO}
        height={ALTO}
        onPointerDown={empezar}
        onPointerMove={trazar}
        onPointerUp={terminar}
        onPointerCancel={terminar}
        aria-label="Firma del chofer"
      />
      <button type="button" className="btn btn-secondary" onClick={limpiar} disabled={vacia}>Borrar firma</button>
    </div>
  );
}
