import { useEffect } from 'react';

interface Lock {
  release(): Promise<void>;
}

/** Keeps the phone's screen on while `on`. Browsers without wake lock are left alone. */
export function useKeepAwake(on: boolean): void {
  useEffect(() => {
    const wakeLock = (navigator as { wakeLock?: { request(type: 'screen'): Promise<Lock> } }).wakeLock;
    if (!on || !wakeLock) return;
    let lock: Lock | null = null;
    let done = false;
    const take = () => {
      if (document.visibilityState !== 'visible') return;
      wakeLock
        .request('screen')
        .then((l) => {
          if (done) return void l.release();
          lock = l;
        })
        .catch(() => {}); // refused on low battery, for instance
    };
    take();
    // The lock is lost whenever the page is hidden.
    document.addEventListener('visibilitychange', take);
    return () => {
      done = true;
      document.removeEventListener('visibilitychange', take);
      void lock?.release().catch(() => {});
    };
  }, [on]);
}
