// Lo que el PC deja en Google Drive y el programa de Google recoge.
export const CARPETA = "playnite-actividad";
export const BIBLIOTECA = "playnite-juegos.json";
export const ACTIVIDAD = "playnite-actividad.json";
export const CARATULAS = "caratulas.json"; // las que la web ya tiene o ya se han copiado
export const nombreEnDrive = (origen: string) => `${origen.replace(/[\\/]/g, "__")}.jpg`;
