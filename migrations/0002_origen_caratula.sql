-- Imagen de Playnite de la que salió la carátula («id\fichero.jpg»). Si cambia
-- en Playnite se renueva; las carátulas propias la llevan a NULL.
ALTER TABLE games ADD COLUMN cover_source TEXT;
