import { authFetch } from './firebase.ts';

const SILENCE_MS = 60_000; // the server sends a sign of life every 25 seconds
const GROUP_MS = 400; // several changes at once give one refresh

/**
 * Calls `onChange` whenever something in the workspace changed, also after a lost connection:
 * it reconnects by itself, and then reports one change, because something may have been missed.
 */
export function listenForChanges(workspaceId: string, onChange: () => void): () => void {
  let stopped = false;
  let current: AbortController | null = null;
  let pending: number | undefined;
  let wake: (() => void) | undefined;
  const changed = () => {
    window.clearTimeout(pending);
    pending = window.setTimeout(onChange, GROUP_MS);
  };
  const online = () => wake?.();
  window.addEventListener('online', online);

  void (async () => {
    let failures = 0;
    let lost = false;
    while (!stopped) {
      const connection = new AbortController();
      current = connection;
      let watchdog = window.setTimeout(() => connection.abort(), SILENCE_MS);
      try {
        const res = await authFetch(`/api/events/stream?workspaceId=${encodeURIComponent(workspaceId)}`, { signal: connection.signal });
        if (res.status === 401 || res.status === 403) return; // no access any more: trying again does not help
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        failures = 0;
        if (lost) changed();
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let text = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          window.clearTimeout(watchdog);
          watchdog = window.setTimeout(() => connection.abort(), SILENCE_MS);
          text += decoder.decode(value, { stream: true });
          const messages = text.split('\n\n');
          text = messages.pop() ?? '';
          if (messages.some((m) => m.startsWith('event: workspace_event'))) changed();
        }
      } catch {
        // tried again below
      } finally {
        window.clearTimeout(watchdog);
      }
      lost = true;
      if (stopped) return;
      failures += 1;
      const wait = Math.min(30_000, 1000 * 2 ** (failures - 1)) * (0.75 + Math.random() / 2);
      await new Promise<void>((done) => {
        const timer = window.setTimeout(done, wait);
        wake = () => {
          window.clearTimeout(timer);
          done();
        };
      });
    }
  })();

  return () => {
    stopped = true;
    window.clearTimeout(pending);
    window.removeEventListener('online', online);
    current?.abort();
    wake?.();
  };
}
