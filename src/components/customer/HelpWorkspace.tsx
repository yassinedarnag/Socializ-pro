import React, { useCallback, useEffect, useState } from 'react';
import { useEveryMinute } from '../../lib/useEveryMinute.ts';
import type { SupportMessage } from '../../services/supportService.ts';
import { Conversation } from '../Conversation.tsx';
import { cardCls, inputCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';

interface Props {
  workspaceId: string;
  email: string;
  /** The owner of the platform looks at a customer's screens. The conversation is not shown there. */
  preview: boolean;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  onSeen: () => void;
}

export function HelpWorkspace({ preview, ...rest }: Props) {
  return (
    <section aria-labelledby="help-title" className={`${cardCls} max-w-3xl space-y-4`}>
      <div>
        <h1 id="help-title" className="text-xl font-semibold">How can we help?</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Ask a question, report a problem or tell us what you miss.</p>
      </div>
      {preview ? <p className="text-sm">Here your customers write to you. You find their messages under Messages in your own dashboard.</p> : <Talk {...rest} />}
    </section>
  );
}

function Talk({ workspaceId, email, apiCall, onSeen }: Omit<Props, 'preview'>) {
  const [data, setData] = useState<{ messages: SupportMessage[]; emails: boolean } | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      setData(await apiCall('/api/customer/support'));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your messages.');
    }
  }, [apiCall]);
  useEveryMinute(load);

  const newest = data?.messages.filter((m) => m.fromOwner && !m.done).at(-1)?.id;
  useEffect(() => {
    if (newest) apiCall('/api/customer/support/seen', { method: 'POST', body: JSON.stringify({ upTo: newest }) }).then(onSeen).catch(() => undefined);
  }, [newest, apiCall, onSeen]);

  const send = async (text: string) => {
    await apiCall('/api/customer/support', { method: 'POST', body: JSON.stringify({ workspaceId, text }) });
    await load();
  };
  if (!data) {
    return error ? (
      <div role="alert" className="text-sm">{error} <button type="button" onClick={() => void load()} className={`${secondaryBtnCls} ml-2`}>Try again</button></div>
    ) : (
      <p role="status" className="text-sm">Loading…</p>
    );
  }
  const waits = data.messages.at(-1)?.fromOwner === false;
  return (
    <>
      {waits && (
        <p role="status" className="text-sm font-medium">
          We got your message. The answer appears here{data.emails ? `, and we send a short note to ${email}` : ''}.
        </p>
      )}
      <Conversation
        messages={data.messages}
        side="customer"
        otherName="Support"
        label={data.messages.length ? 'Write another message' : 'Your message'}
        inputCls={inputCls}
        buttonCls={primaryBtnCls}
        mineCls="bg-[#1c4b80] text-white"
        theirsCls="bg-slate-200 text-slate-900 dark:bg-slate-700 dark:text-white"
        onSend={send}
      />
      <p className="text-xs text-slate-600 dark:text-slate-300">Your colleagues do not see this conversation. Please do not send passwords or card numbers.</p>
    </>
  );
}
