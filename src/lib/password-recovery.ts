/** Lookup and sending failures must never be reported as absence or delivery. */
export async function requestPasswordRecovery(
  accountExists: () => Promise<boolean>,
  send: () => Promise<{ error: unknown }>,
): Promise<'sent' | 'notFound' | 'error'> {
  try {
    if (!(await accountExists())) return 'notFound';
    const { error } = await send();
    return error ? 'error' : 'sent';
  } catch {
    return 'error';
  }
}
