import { saleLines } from '../utils/saleLines';
import PriceTypeBadge from './PriceTypeBadge';

// Productos de una venta, uno por fila (cantidad, nombre y tipo de precio), en vez de un solo texto corrido.
export default function ProductosDeVenta({ sale }) {
  const lines = saleLines(sale);
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
      {lines.map((l, i) => (
        <li
          key={i}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '8px 10px',
            border: '1px solid var(--color-border)',
            borderRadius: 8,
            background: 'var(--color-surface, transparent)',
          }}
        >
          <span style={{ fontWeight: 700, fontSize: 14, minWidth: 28, flexShrink: 0 }}>{l.quantity}×</span>
          <span style={{ flex: 1, minWidth: 0, fontSize: 14, lineHeight: 1.35, overflowWrap: 'anywhere' }}>{l.product_name}</span>
          {l.price_type && <PriceTypeBadge type={l.price_type} />}
        </li>
      ))}
    </ul>
  );
}
