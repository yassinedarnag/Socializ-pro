import { useEffect, useRef } from 'react';

const openDialogs: symbol[] = [];

/**
 * What every pop-up window needs: Escape closes the top one, the keyboard starts inside it,
 * and goes back to where it was afterwards. Put the returned ref on the element with role="dialog".
 */
export function useDialog<T extends HTMLElement = HTMLDivElement>(onClose: () => void) {
  const box = useRef<T>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const me = Symbol();
    const before = document.activeElement as HTMLElement | null;
    openDialogs.push(me);
    if (!box.current?.contains(before)) box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || openDialogs[openDialogs.length - 1] !== me) return;
      e.preventDefault();
      close.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      openDialogs.splice(openDialogs.indexOf(me), 1);
      if (before?.isConnected) before.focus();
    };
  }, []);

  return box;
}
