import { describe, expect, it, vi } from 'vitest';
import { requestPasswordRecovery } from '../../src/lib/password-recovery';

describe('password recovery outcomes', () => {
  it('does not claim delivery for an absent account', async () => {
    const send = vi.fn();
    expect(await requestPasswordRecovery(() => Promise.resolve(false), send)).toBe('notFound');
    expect(send).not.toHaveBeenCalled();
  });
  it('reports sent only after an existing account and accepted send', async () => {
    expect(await requestPasswordRecovery(() => Promise.resolve(true), () => Promise.resolve({ error: null }))).toBe('sent');
  });
  it('does not confuse lookup failure with absence', async () => {
    const send = vi.fn();
    expect(await requestPasswordRecovery(() => Promise.reject(new Error('database')), send)).toBe('error');
    expect(send).not.toHaveBeenCalled();
  });
  it('reports provider errors including rate limits', async () => {
    expect(await requestPasswordRecovery(() => Promise.resolve(true), () => Promise.resolve({ error: { status: 429 } }))).toBe('error');
  });
  it('reports transport exceptions without claiming success', async () => {
    expect(await requestPasswordRecovery(() => Promise.resolve(true), () => Promise.reject(new Error('network')))).toBe('error');
  });
});
