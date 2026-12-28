// Fotos protegidas: se piden con la sesión y se muestran desde la memoria del teléfono.
import { useEffect, useRef, useState } from 'react';
import apiClient from '../../api/client';

export async function pedirFoto(paqueteId, { mini = false, version = '' } = {}) {
  const { data } = await apiClient.get(`/api/conteo/paquetes/${paqueteId}/foto`, {
    params: { ...(mini ? { mini: 1 } : {}), v: version },
    responseType: 'blob',
  });
  return data;
}

function useUrlDeBlob(blob) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!blob) { setUrl(''); return undefined; }
    const nueva = URL.createObjectURL(blob);
    setUrl(nueva);
    return () => URL.revokeObjectURL(nueva);
  }, [blob]);
  return url;
}

// Miniatura de una foto que todavía está solo en el teléfono.
export function FotoLocal({ blob, alt, onVer }) {
  const url = useUrlDeBlob(blob);
  if (!url) return <span className="conteo-mini conteo-mini--sin">Sin foto</span>;
  return (
    <button type="button" className="conteo-mini" onClick={() => onVer?.(blob)} aria-label={`Ver foto de ${alt}`}>
      <img src={url} alt="" />
    </button>
  );
}

// Miniatura del servidor. Se pide recién cuando aparece en pantalla.
export function FotoServidor({ paquete, onVer }) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);
  const [blob, setBlob] = useState(null);
  const version = paquete.foto_tomada_at || '';

  useEffect(() => {
    if (!paquete.tiene_foto || !ref.current) return undefined;
    const observador = new IntersectionObserver(([entrada]) => {
      if (entrada.isIntersecting) { setVisible(true); observador.disconnect(); }
    }, { rootMargin: '200px' });
    observador.observe(ref.current);
    return () => observador.disconnect();
  }, [paquete.tiene_foto]);

  useEffect(() => {
    if (!visible || !paquete.tiene_foto) return undefined;
    let vigente = true;
    pedirFoto(paquete.id, { mini: true, version })
      .then((b) => { if (vigente) setBlob(b); })
      .catch(() => {});
    return () => { vigente = false; };
  }, [visible, paquete.id, paquete.tiene_foto, version]);

  const url = useUrlDeBlob(blob);

  if (!paquete.tiene_foto) {
    return <span className="conteo-mini conteo-mini--sin">{paquete.foto_borrada_at ? 'Foto borrada' : 'Sin foto'}</span>;
  }
  return (
    <button
      ref={ref}
      type="button"
      className="conteo-mini"
      aria-label={`Ver foto de ${paquete.codigo}`}
      onClick={() => pedirFoto(paquete.id, { version }).then(onVer).catch(() => {})}
    >
      {url && <img src={url} alt="" />}
    </button>
  );
}

// Foto a pantalla completa. Se cierra con un toque.
export function VisorFoto({ blob, onCerrar }) {
  const url = useUrlDeBlob(blob);
  if (!url) return null;
  return (
    <div className="conteo-visor-foto" role="dialog" aria-label="Foto del paquete">
      <img src={url} alt="Etiqueta del paquete" />
      <button type="button" className="btn btn-secondary conteo-grande" onClick={onCerrar}>Cerrar foto</button>
    </div>
  );
}
