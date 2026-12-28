-- Migración 043: módulo "Conteo de etiquetas".
-- Cuenta los paquetes de plataformas (Mercado Libre Flex y con barra, Falabella) que se entregan al
-- transportista: una entrega por chofer, con un código y una foto por paquete. Solo agrega tablas
-- nuevas; no modifica ni borra nada de lo existente. Es seguro repetirla.
--
--  * conteo_choferes: choferes guardados para elegirlos de una lista (RUT sin puntos, "12345678-9").
--  * conteo_entregas: abierta mientras finalizada_at es NULL. La firma es un PNG en base64.
--  * conteo_paquetes: "salida" numera las veces que un mismo código salió (1, y 2 o más si volvió).
--    Los eliminados se marcan, no se borran. El índice único impide que dos personas registren el
--    mismo paquete a la vez.
--  * conteo_fotos: aparte para que listar paquetes no cargue las imágenes. Se borran al mes.

CREATE TABLE IF NOT EXISTS conteo_choferes (
  id SERIAL PRIMARY KEY,
  nombre VARCHAR(120) NOT NULL,
  rut VARCHAR(12) NOT NULL UNIQUE,
  creado_por INTEGER REFERENCES users(id),
  creado_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS conteo_entregas (
  id SERIAL PRIMARY KEY,
  chofer_id INTEGER NOT NULL REFERENCES conteo_choferes(id),
  usuario_id INTEGER NOT NULL REFERENCES users(id),
  iniciada_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finalizada_at TIMESTAMPTZ,
  finalizada_por INTEGER REFERENCES users(id),
  firma TEXT,
  reabierta_at TIMESTAMPTZ,
  reabierta_por INTEGER REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_conteo_entregas_iniciada ON conteo_entregas (iniciada_at);

CREATE TABLE IF NOT EXISTS conteo_paquetes (
  id SERIAL PRIMARY KEY,
  entrega_id INTEGER NOT NULL REFERENCES conteo_entregas(id),
  uuid UUID NOT NULL UNIQUE,
  codigo VARCHAR(200) NOT NULL,
  texto_leido TEXT,
  formato VARCHAR(20) NOT NULL,
  salida INTEGER NOT NULL DEFAULT 1,
  motivo_reenvio TEXT,
  escaneado_por INTEGER NOT NULL REFERENCES users(id),
  escaneado_at TIMESTAMPTZ NOT NULL,
  recibido_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  eliminado_at TIMESTAMPTZ,
  eliminado_por INTEGER REFERENCES users(id),
  motivo_eliminacion TEXT,
  foto_borrada_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_conteo_paquetes_codigo_salida
  ON conteo_paquetes (codigo, salida) WHERE eliminado_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_conteo_paquetes_entrega ON conteo_paquetes (entrega_id);
CREATE INDEX IF NOT EXISTS idx_conteo_paquetes_codigo ON conteo_paquetes (codigo);

CREATE TABLE IF NOT EXISTS conteo_fotos (
  paquete_id INTEGER PRIMARY KEY REFERENCES conteo_paquetes(id) ON DELETE CASCADE,
  imagen BYTEA NOT NULL,
  miniatura BYTEA,
  tomada_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_conteo_fotos_tomada ON conteo_fotos (tomada_at);
