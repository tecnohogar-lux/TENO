// En modo oscuro los tokens --color-success/warning/danger se aclaran (para usarse como texto), y con texto blanco
// encima no se leen: la insignia usa siempre el relleno oscuro equivalente.
const RELLENO = {
  'var(--color-success)': '#4c7a52',
  'var(--color-warning)': '#8f6a14',
  'var(--color-danger)': '#b3423a',
};

export default function Badge({ label, color }) {
  return (
    <span
      style={{
        display: 'inline-block',
        padding: '3px 10px',
        borderRadius: 999,
        fontSize: 12,
        fontWeight: 500,
        color: '#fff',
        background: RELLENO[color] || color || '#5f6579',
        whiteSpace: 'nowrap',
      }}
    >
      {label}
    </span>
  );
}
