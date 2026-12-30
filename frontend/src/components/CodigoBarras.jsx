import { barrasCode128 } from '../utils/code128';

const MARGEN = 10; // módulos en blanco a cada lado: sin ellos el lector no lo reconoce

export default function CodigoBarras({ texto, modulo = 2, alto = 40 }) {
  const { barras, ancho } = barrasCode128(texto);
  const total = ancho + MARGEN * 2;
  return (
    <svg width={total * modulo} height={alto} viewBox={`0 0 ${total} ${alto}`} preserveAspectRatio="none" shapeRendering="crispEdges" role="img" aria-label={`Código de barras ${texto}`}>
      <rect width={total} height={alto} fill="#fff" />
      {barras.map((b) => <rect key={b.x} x={b.x + MARGEN} width={b.ancho} height={alto} fill="#000" />)}
    </svg>
  );
}
