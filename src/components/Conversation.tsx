import React, { useEffect, useRef, useState } from 'react';
import type { SupportMessage } from '../services/supportService.ts';

interface Props {
  messages: SupportMessage[];
  /** Whose screen this is. Their own messages stand on the right. */
  side: 'customer' | 'owner';
  otherName: string;
  label: string;
  inputCls: string;
  buttonCls: string;
  mineCls: string;
  theirsCls: string;
  onSend: (text: string) => Promise<void>;
  children?: React.ReactNode;
}

const time = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** The messages and the field to write one. Used by the customer and by the owner. */
export function Conversation({ messages, side, otherName, label, inputCls, buttonCls, mineCls, theirsCls, onSend, children }: Props) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const lastId = messages.at(-1)?.id;
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lastId]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !text.trim()) return;
    setBusy(true);
    setError('');
    try {
      await onSend(text);
      setText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The message was not sent. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const severalBusinesses = new Set(messages.map((m) => m.business).filter(Boolean)).size > 1;
  const lastMine = messages.filter((m) => m.fromOwner === (side === 'owner')).at(-1);
  return (
    <div className="space-y-4">
      {messages.length > 0 && (
        <div ref={box} tabIndex={0} role="log" aria-label="Messages" className="max-h-[55vh] space-y-3 overflow-y-auto pr-1">
          {messages.length >= 200 && <p className="text-center text-xs opacity-70">Only the newest 200 messages are shown.</p>}
          {messages.map((m) => {
            const mine = m.fromOwner === (side === 'owner');
            return (
              <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm ${mine ? mineCls : theirsCls}`}>
                  <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{m.body}</p>
                  <p className="mt-1 text-xs opacity-80">
                    {mine ? 'You' : otherName} · {time(m.at)}
                    {severalBusinesses && m.business && ` · ${m.business}`}
                    {side === 'owner' && m === lastMine && ` · ${m.done ? 'Seen' : 'Not seen yet'}`}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <form onSubmit={send}>
        <label htmlFor="message-text" className="text-sm font-semibold">{label}</label>
        <textarea id="message-text" rows={4} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} className={`${inputCls} mt-1.5`} />
        {error && <p role="alert" className="mt-1 text-sm font-semibold text-rose-700 dark:text-rose-300">{error}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="submit" disabled={busy || !text.trim()} className={`${buttonCls} min-h-10`}>{busy ? 'Sending…' : 'Send'}</button>
          {children}
        </div>
      </form>
    </div>
  );
}
