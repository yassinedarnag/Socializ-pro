import { useEffect } from 'react';

/** Runs now, then once a minute while the page is visible, and when someone comes back to it. */
export function useEveryMinute(work: () => void) {
  useEffect(() => {
    const run = () => {
      if (document.visibilityState === 'visible') work();
    };
    work();
    const timer = window.setInterval(run, 60_000);
    document.addEventListener('visibilitychange', run);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
    };
  }, [work]);
}
