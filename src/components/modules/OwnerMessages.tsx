import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Mail } from 'lucide-react';
import { useEveryMinute } from '../../lib/useEveryMinute.ts';
import type { SupportMessage, SupportThread } from '../../services/supportService.ts';
import { Conversation } from '../Conversation.tsx';

interface Props {
  apiCall: (path: string, init?: RequestInit) => Promise<any>;
  /** Open this person's conversation at once. */
  startWith: string | null;
  onChanged: () => void;
}
interface Thread {
  uid: string;
  person: string;
  email: string;
  messages: SupportMessage[];
}

const card = 'min-w-0 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0c1322]';
const muted = 'text-slate-600 dark:text-slate-400';
const quiet = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer disabled:opacity-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800';
const problemOf = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

export function OwnerMessages({ apiCall, startWith, onChanged }: Props) {
  const [threads, setThreads] = useState<SupportThread[] | null>(null);
  const [error, setError] = useState('');
  const [openUid, setOpenUid] = useState<string | null>(startWith);
  const load = useCallback(async () => {
    try {
      setThreads((await apiCall('/api/owner/messages')).threads);
      setError('');
    } catch (err) {
      setError(problemOf(err, 'Could not load the messages.'));
    }
  }, [apiCall]);
  useEveryMinute(load);
  const changed = useCallback(() => {
    void load();
    onChanged();
  }, [load, onChanged]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold sm:text-3xl">Messages</h1>
        <p className={`mt-1 text-sm ${muted}`}>Your customers write to you from “Help &amp; contact” in their dashboard.</p>
      </div>
      {error && <div role="alert" className={`${card} text-sm`}>{error} <button type="button" onClick={() => void load()} className={`${quiet} ml-2`}>Try again</button></div>}
      {!threads && !error && <p role="status" className="text-sm">Loading…</p>}
      {(threads || openUid) && (
        <div className="grid items-start gap-5 lg:grid-cols-[20rem_1fr]">
          <section aria-label="Conversations" className={`${card} !p-2 ${openUid ? 'max-lg:hidden' : ''}`}>
            {threads?.length === 0 && <p className="p-3 text-sm">No messages yet. When a customer writes, you see it here and on your home page.</p>}
            <ul className="lg:max-h-[75vh] lg:overflow-y-auto">
              {threads?.map((t) => (
                <li key={t.uid}>
                  <button type="button" aria-current={t.uid === openUid ? 'true' : undefined} onClick={() => setOpenUid(t.uid)} className={`w-full cursor-pointer rounded-xl px-3 py-2.5 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800 ${t.uid === openUid ? 'bg-slate-100 dark:bg-slate-800' : ''}`}>
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate font-semibold">{t.business || t.person}</span>
                      {t.waiting > 0 && <span className="shrink-0 rounded-full bg-rose-700 px-2 text-xs font-semibold leading-5 text-white">Waiting</span>}
                    </span>
                    <span className={`block truncate text-xs ${muted}`}>{t.lastFromOwner ? 'You: ' : ''}{t.last}</span>
                    <span className={`block text-xs ${muted}`}>{t.person} · {new Date(t.lastAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
          {openUid ? <Talk key={openUid} uid={openUid} apiCall={apiCall} onChanged={changed} onBack={() => setOpenUid(null)} /> : threads && threads.length > 0 && <p className={`${card} text-sm max-lg:hidden ${muted}`}>Choose a conversation.</p>}
        </div>
      )}
    </div>
  );
}

function Talk({ uid, apiCall, onChanged, onBack }: { uid: string; apiCall: Props['apiCall']; onChanged: () => void; onBack: () => void }) {
  const [thread, setThread] = useState<Thread | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const path = `/api/owner/messages/with/${encodeURIComponent(uid)}`;
  const load = useCallback(async () => {
    try {
      setThread(await apiCall(path));
      setError('');
    } catch (err) {
      setError(problemOf(err, 'Could not load this conversation.'));
    }
  }, [apiCall, path]);
  useEveryMinute(load);
  // With braces: scrollTo returns a promise in new browsers, and React would take it for a clean-up function and crash.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, []);

  const upTo = thread?.messages.at(-1)?.id ?? 0;
  const send = async (text: string) => {
    await apiCall(path, { method: 'POST', body: JSON.stringify({ text, upTo }) });
    await load();
    onChanged();
  };
  const noAnswer = async () => {
    setBusy(true);
    try {
      await apiCall(`${path}/done`, { method: 'POST', body: JSON.stringify({ upTo }) });
      await load();
      onChanged();
    } catch (err) {
      setError(problemOf(err, 'That did not work. Please try again.'));
    } finally {
      setBusy(false);
    }
  };
  const waits = thread?.messages.some((m) => !m.fromOwner && !m.done);
  return (
    <section aria-label="Conversation" className={`${card} space-y-4`}>
      <button type="button" onClick={onBack} className={`${quiet} lg:hidden`}><ArrowLeft aria-hidden className="h-4 w-4" /> All messages</button>
      {error && <div role="alert" className="text-sm">{error} <button type="button" onClick={() => void load()} className={`${quiet} ml-2`}>Try again</button></div>}
      {!thread && !error && <p role="status" className="text-sm">Loading…</p>}
      {thread && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0"><h2 className="break-words font-display text-lg font-semibold">{thread.person}</h2><p className={`break-all text-xs ${muted}`}>{thread.email}</p></div>
            <a href={`mailto:${encodeURIComponent(thread.email)}`} className={quiet}><Mail aria-hidden className="h-4 w-4" /> Email instead</a>
          </div>
          <Conversation
            messages={thread.messages}
            side="owner"
            otherName={thread.person}
            label={waits ? 'Your answer' : 'Write a message'}
            inputCls="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-950"
            buttonCls="inline-flex items-center rounded-lg bg-orange-700 px-5 py-2 text-xs font-semibold text-white hover:bg-orange-600 cursor-pointer disabled:opacity-50"
            mineCls="bg-orange-800 text-white"
            theirsCls="bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white"
            onSend={send}
          >
            {waits && <button type="button" disabled={busy} onClick={() => void noAnswer()} className={quiet}>No answer needed</button>}
          </Conversation>
        </>
      )}
    </section>
  );
}
