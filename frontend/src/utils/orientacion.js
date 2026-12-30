// Se escanea siempre en vertical: si el teléfono se acuesta, las fotos no deben quedar de lado.

// Cuántos grados hay que girar el cuadro de la cámara para que quede como con el teléfono parado.
// Con la pantalla acostada la cámara entrega la imagen apaisada; si no hace falta girar, devuelve 0.
export function giroNecesario(video) {
  const angulo = typeof window.orientation === 'number' ? window.orientation : window.screen.orientation?.angle;
  const giro = ((angulo || 0) + 360) % 360;
  return (giro === 90 || giro === 270) && video.videoWidth > video.videoHeight ? giro : 0;
}

// En Android la pantalla se puede fijar en vertical, pero solo a pantalla completa, y hay que
// pedirlo justo al tocar un botón. En iPhone el navegador no lo permite.
export async function fijarVertical() {
  const raiz = document.documentElement;
  if (!window.screen.orientation?.lock || !raiz.requestFullscreen) return;
  if (!window.matchMedia('(pointer: coarse)').matches) return; // en el computador no hace falta
  try {
    if (!document.fullscreenElement) await raiz.requestFullscreen({ navigationUI: 'hide' });
    await window.screen.orientation.lock('portrait');
  } catch {
    // El teléfono no dejó: las fotos igual se guardan en vertical.
  }
}

export function soltarVertical() {
  if (!document.fullscreenElement) return;
  try { window.screen.orientation?.unlock?.(); } catch { /* no estaba fija */ }
  document.exitFullscreen().catch(() => {});
}
