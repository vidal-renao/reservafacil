const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export function isLocalHost(host: string): boolean {
  return LOCAL_HOSTS.has(host.trim().toLowerCase());
}

/**
 * Constitución 9: sin coste ni producción por defecto. Un servidor de correo que no sea local solo se usa si
 * EMAIL_REAL_ENABLED=true, que únicamente se configura con autorización del propietario.
 */
export function assertEmailHostAllowed(host: string, realEnabled: boolean): void {
  if (!isLocalHost(host) && !realEnabled) {
    throw new Error('El servidor de correo no es local y EMAIL_REAL_ENABLED no está activado');
  }
}
