-- Quién puede entrar. Solo se guarda la huella SHA-256 de cada llave: con la
-- base en la mano no se puede reconstruir ninguna.
CREATE TABLE llaves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  huella TEXT NOT NULL UNIQUE,
  tipo TEXT NOT NULL CHECK (tipo IN ('dueno', 'pc', 'invitacion')),
  nombre TEXT NOT NULL,
  creada INTEGER NOT NULL,
  caduca INTEGER,  -- obligatoria en las invitaciones
  usada INTEGER,   -- una invitación usada ya no vale
  anulada INTEGER
);
