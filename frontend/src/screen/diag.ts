/**
 * What happened during a try-on, sent to our server so a failure on a mirror
 * with no keyboard can be read afterwards (GET /api/mirror/log). Technical
 * events only: no pictures, names or credentials.
 */
let send: ((line: string) => void) | null = null;

export function setDiagSink(fn: (line: string) => void): void {
  send = fn;
}

export function diag(...parts: unknown[]): void {
  const line = parts.map((p) => (typeof p === 'string' ? p : p instanceof Error ? `${p.name}: ${p.message}` : JSON.stringify(p))).join(' ');
  console.info('[tryon]', line);
  try {
    send?.(line.slice(0, 300));
  } catch {
    // Logging must never get in the way of a try-on.
  }
}
