// Las etiquetas que imprime TENO llevan una barra "FB" + número de venta: en el conteo son
// "Facebook". Todo lo demás (plataformas) es "General".
export const codigoDeVenta = (id) => `FB${id}`;

// Número de venta de una etiqueta de TENO: la barra "FB123" o el QR "TENO-123" de las antiguas.
export const ventaDeEtiqueta = (codigo) => Number(/^(?:FB|TENO-)(\d{1,9})$/i.exec(codigo)?.[1]) || null;

export const esFacebook = (codigo) => /^FB\d+$/.test(codigo);

export const tipoDe = (codigo) => (esFacebook(codigo) ? 'Facebook' : 'General');

// Los dos grupos, en el orden en que se muestran.
export function separarPorTipo(lista) {
  return [
    { tipo: 'Facebook', lista: lista.filter((p) => esFacebook(p.codigo)) },
    { tipo: 'General', lista: lista.filter((p) => !esFacebook(p.codigo)) },
  ];
}
