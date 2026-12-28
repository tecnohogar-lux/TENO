// Sonido y vibración del escaneo: distintos para correcto y duplicado.
let audio = null;

// Los teléfonos solo permiten sonido si se activa desde un toque: llamar al pulsar un botón.
export function prepararSonido() {
  const Contexto = window.AudioContext || window.webkitAudioContext;
  if (!Contexto) return;
  if (!audio) audio = new Contexto();
  if (audio.state !== 'running') audio.resume();
}

function pitido(frecuencia, inicio, duracion, onda) {
  const oscilador = audio.createOscillator();
  const volumen = audio.createGain();
  oscilador.type = onda;
  oscilador.frequency.value = frecuencia;
  volumen.gain.value = 0.35;
  oscilador.connect(volumen).connect(audio.destination);
  oscilador.start(audio.currentTime + inicio);
  oscilador.stop(audio.currentTime + inicio + duracion);
}

export const puedeVibrar = () => typeof navigator.vibrate === 'function';

export function avisarCorrecto() {
  if (audio) {
    pitido(880, 0, 0.1, 'sine');
    pitido(1320, 0.12, 0.14, 'sine');
  }
  if (puedeVibrar()) navigator.vibrate(120);
}

export function avisarDuplicado() {
  if (audio) {
    [0, 0.25, 0.5].forEach((inicio) => pitido(220, inicio, 0.18, 'square'));
  }
  if (puedeVibrar()) navigator.vibrate([200, 100, 200, 100, 200]);
}
