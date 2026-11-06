// Carga .env.local (claves locales de Supabase). En CI lo escribe scripts/write-env-local.mjs.
try {
  process.loadEnvFile('.env.local');
} catch (error) {
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error;
}
