// Ventana que pide un texto obligatorio (motivo de eliminación o de reenvío).
import { useState } from 'react';

export default function TextoDialog({ titulo, ayuda, confirmar, ocupado, error, onConfirm, onCancel }) {
  const [texto, setTexto] = useState('');

  return (
    <div className="modal-overlay">
      <form
        className="modal-panel"
        onSubmit={(e) => { e.preventDefault(); if (texto.trim()) onConfirm(texto.trim()); }}
      >
        <h3 style={{ margin: '0 0 8px', fontSize: 17 }}>{titulo}</h3>
        {ayuda && <p className="conteo-ayuda">{ayuda}</p>}
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-field">
          <label htmlFor="conteo-motivo">Motivo</label>
          <textarea
            id="conteo-motivo"
            rows={3}
            autoFocus
            required
            maxLength={500}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
        </div>
        <div className="conteo-fila">
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={ocupado}>Volver</button>
          <button type="submit" className="btn btn-primary" disabled={ocupado || !texto.trim()}>{confirmar}</button>
        </div>
      </form>
    </div>
  );
}
