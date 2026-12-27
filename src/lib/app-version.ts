import pkg from '../../package.json';

/** Versión publicada de la app (package.json). Se muestra junto al copyright; solo se importa en el servidor. */
export const APP_VERSION: string = pkg.version;
