import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { findLeaks, parseEnvFile } from '../../scripts/check-build-secrets';

const root = mkdtempSync(join(tmpdir(), 'rf-build-'));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

// Se construye en tiempo de ejecución para que el código fuente no contenga nada con forma de clave (lo vigila verify.ps1).
const SECRET = ['sb', 'secret', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ012345'].join('_');

describe('comprobación de secretos en el build (constitución 5)', () => {
  it('no encuentra nada en un build limpio', () => {
    const dir = join(root, 'limpio');
    mkdirSync(join(dir, 'chunks'), { recursive: true });
    writeFileSync(join(dir, 'chunks', 'app.js'), 'console.log("hola", process.env.NEXT_PUBLIC_X)');
    expect(findLeaks(dir, { SERVICE_KEY: SECRET })).toEqual([]);
  });

  it('detecta el valor de un secreto, aunque esté en un subdirectorio profundo', () => {
    const dir = join(root, 'filtrado');
    mkdirSync(join(dir, 'a', 'b', 'c'), { recursive: true });
    writeFileSync(join(dir, 'a', 'b', 'c', 'chunk.js'), `var k="${SECRET}";`);
    const leaks = findLeaks(dir, { SERVICE_KEY: SECRET });
    expect(leaks).toHaveLength(1);
    expect(leaks[0]).toContain('SERVICE_KEY');
    expect(leaks[0]).toContain('chunk.js');
  });

  it('no imprime el valor del secreto, solo su nombre y el archivo', () => {
    const dir = join(root, 'sinvalor');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'x.js'), SECRET);
    expect(findLeaks(dir, { SERVICE_KEY: SECRET }).join('\n')).not.toContain(SECRET);
  });

  it('ignora valores demasiado cortos para ser un secreto (evita falsos positivos)', () => {
    const dir = join(root, 'corto');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'x.js'), 'localhost 127.0.0.1 true');
    expect(findLeaks(dir, { SHORT: 'localhost', EMPTY: '' })).toEqual([]);
  });

  it('un directorio inexistente no es un build limpio: se avisa', () => {
    expect(() => findLeaks(join(root, 'no-existe'), { SERVICE_KEY: SECRET })).toThrow();
  });

  it('lee un archivo .env ignorando comentarios y líneas vacías', () => {
    const file = join(root, '.env.test');
    writeFileSync(file, `# comentario\n\nA=uno\nSUPABASE_SERVICE_ROLE_KEY="${SECRET}"\nVACIA=\n`);
    expect(parseEnvFile(file)).toEqual({ A: 'uno', SUPABASE_SERVICE_ROLE_KEY: SECRET, VACIA: '' });
  });
});
