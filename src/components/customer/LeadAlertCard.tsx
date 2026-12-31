import React, { useCallback, useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';

interface AlertState {
  mode: 'live' | 'test' | 'off';
  state: 'off' | 'waiting' | 'on';
  email: string;
  stopReason: 'self' | 'link' | 'bounced' | 'complained' | 'access' | null;
  last: { id: string; status: string; at: string } | null;
}

interface LeadAlertCardProps {
  workspaceId: string;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  classes: { card: string; primary: string; secondary: string };
}

const WHY_OFF: Record<string, string> = {
  link: 'They were stopped with the link in an email.',
  bounced: 'They were stopped because your address did not accept them.',
  complained: 'They were stopped because an alert was reported as spam.',
  access: 'They were stopped while you had no access to the leads.',
};

/** Each person's own switch for emails about new leads. */
export function LeadAlertCard({ workspaceId, liveRefreshTick, apiCall, notify, classes }: LeadAlertCardProps) {
  const [data, setData] = useState<AlertState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const query = `workspaceId=${encodeURIComponent(workspaceId)}`;

  const load = useCallback(async () => {
    try {
      setData(await apiCall(`/api/customer/lead-alerts?${query}`));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your alert setting.');
    }
  }, [apiCall, query]);
  useEffect(() => void load(), [load, liveRefreshTick]);

  const change = async (on: boolean) => {
    setBusy(true);
    try {
      const next: AlertState = await apiCall('/api/customer/lead-alerts', { method: 'PUT', body: JSON.stringify({ workspaceId, on }) });
      setData(next);
      setPreview(null);
      notify(!on ? 'You get no more emails about new leads.' : next.state === 'waiting' ? `Open the email we sent to ${next.email} and confirm.` : 'New-lead emails are on.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not change your alerts.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const look = async () => {
    if (preview || !data?.last) return setPreview(null);
    try {
      setPreview(await apiCall(`/api/customer/email/messages/${data.last.id}?${query}`));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not open this email.', 'error');
    }
  };

  let text = 'Loading…';
  if (data) {
    if (data.state === 'on') text = `On. When someone fills in your form, you get an email at ${data.email}. If several people write within 10 minutes, they come in one email.`;
    else if (data.state === 'waiting') text = `Almost done: open the email we sent to ${data.email} and confirm. Alerts start after that.`;
    else text = `Be the first to answer. We email ${data.email || 'you'} as soon as someone fills in your form.`;
  }
  const lastFailed = data?.state === 'on' && data.last && ['failed', 'bounced'].includes(data.last.status);

  return (
    <section aria-label="New-lead emails" className={`${classes.card} space-y-3`}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <BellRing className="h-4 w-4 text-orange-500" />
            Email me about new leads
          </h2>
          {error && !data ? (
            <p role="alert" className="mt-1 text-sm text-rose-600 dark:text-rose-400">{error}</p>
          ) : (
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 break-words">{text}</p>
          )}
          {data?.stopReason && WHY_OFF[data.stopReason] && <p className="mt-1 text-sm text-amber-700 dark:text-amber-400">{WHY_OFF[data.stopReason]}</p>}
          {lastFailed && <p className="mt-1 text-sm text-amber-700 dark:text-amber-400">The last email did not arrive. Check that {data.email} works.</p>}
          {data?.mode === 'off' && <p className="mt-1 text-sm text-amber-700 dark:text-amber-400">Not available yet: your provider has not connected an email service. New leads still appear here.</p>}
          {data?.mode === 'test' && <p className="mt-1 text-sm text-amber-700 dark:text-amber-400">Test mode: nothing is sent. You can look at the email here.</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {error && !data && <button type="button" onClick={() => void load()} className={classes.secondary}>Try again</button>}
          {data?.mode === 'test' && data.state === 'on' && data.last && (
            <button type="button" aria-expanded={preview !== null} onClick={() => void look()} className={classes.secondary}>{preview ? 'Close email' : 'See last test email'}</button>
          )}
          {data?.state === 'waiting' && data.mode === 'live' && <button type="button" disabled={busy} onClick={() => void change(true)} className={classes.secondary}>Send again</button>}
          {data && (data.state === 'off' ? (
            <button type="button" disabled={busy || data.mode === 'off'} onClick={() => void change(true)} className={classes.primary}>Turn on</button>
          ) : (
            <button type="button" disabled={busy} onClick={() => void change(false)} className={classes.secondary}>Turn off</button>
          ))}
        </div>
      </div>
      {preview && (
        <div>
          <p className="mb-2 text-sm font-semibold">{preview.subject}</p>
          <iframe title="Test alert" sandbox="" srcDoc={preview.html} className="h-[420px] w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white" />
        </div>
      )}
    </section>
  );
}
