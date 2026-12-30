import React, { useEffect, useState } from 'react';
import { CheckCircle2, Send, ArrowRight } from 'lucide-react';

interface PublicFormMeta {
  workspaceId: string;
  businessName: string;
  industry: string;
  primaryOffer: string;
  primaryColor: string;
}

export function PublicLeadFormPage({ workspaceId }: { workspaceId: string }) {
  const [meta, setMeta] = useState<PublicFormMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [websiteTrap, setWebsiteTrap] = useState(''); // hidden honeypot
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const source = params?.get('utm_source') || params?.get('source') || 'Web Form';
  const utmCampaign = params?.get('utm_campaign') || '';

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/public/lead-form/${encodeURIComponent(workspaceId)}`);
        if (!res.ok) {
          if (!cancelled) setNotFound(true);
          return;
        }
        const json = (await res.json()) as PublicFormMeta;
        if (!cancelled) setMeta(json);
      } catch {
        if (!cancelled) setNotFound(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await fetch(`/api/public/lead-form/${encodeURIComponent(workspaceId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          email,
          phone,
          message,
          source,
          utmCampaign,
          website: websiteTrap,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Could not submit your request. Please check your details.');
        return;
      }
      setSubmitted(true);
    } catch {
      setError('Network error. Please try again in a moment.');
    } finally {
      setSubmitting(false);
    }
  };

  const accent = meta?.primaryColor || '#f97316';

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#050811] flex items-center justify-center p-6 text-sm text-slate-500">
        Loading inquiry form…
      </div>
    );
  }

  if (notFound || !meta) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#050811] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-3">
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">Form unavailable</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            This inquiry link is inactive or no longer valid.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#050811] text-slate-900 dark:text-slate-100 flex items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] shadow-xl overflow-hidden">
        <div className="h-1.5 w-full" style={{ backgroundColor: accent }} />
        <div className="p-6 sm:p-8 space-y-6">
          <div className="space-y-1.5">
            {meta.industry && (
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {meta.industry}
              </div>
            )}
            <h1 className="font-display text-2xl font-bold tracking-tight">{meta.businessName}</h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">{meta.primaryOffer}</p>
          </div>

          {submitted ? (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-6 text-center space-y-3">
              <CheckCircle2 className="h-10 w-10 text-emerald-500 mx-auto" />
              <h2 className="font-display text-lg font-bold">Request received</h2>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Thanks, {name || 'there'}. The team at {meta.businessName} has your message and will follow up shortly.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSubmitted(false);
                  setName('');
                  setEmail('');
                  setPhone('');
                  setMessage('');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
              >
                Send another inquiry <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
                  {error}
                </div>
              )}

              <div>
                <label htmlFor="plf-name" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Full name *
                </label>
                <input
                  id="plf-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm focus:outline-none focus:border-orange-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="plf-email" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Email address
                  </label>
                  <input
                    id="plf-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm focus:outline-none focus:border-orange-500"
                  />
                </div>
                <div>
                  <label htmlFor="plf-phone" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Phone / WhatsApp
                  </label>
                  <input
                    id="plf-phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+1 555 0100"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm focus:outline-none focus:border-orange-500"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="plf-message" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  How can we help?
                </label>
                <textarea
                  id="plf-message"
                  rows={3}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Tell us about your goal, product interest, or timeline…"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 py-2.5 text-sm focus:outline-none focus:border-orange-500"
                />
              </div>

              {/* Hidden anti-spam honeypot field */}
              <div className="hidden" aria-hidden="true">
                <label htmlFor="plf-website">Website</label>
                <input
                  id="plf-website"
                  tabIndex={-1}
                  autoComplete="off"
                  value={websiteTrap}
                  onChange={(e) => setWebsiteTrap(e.target.value)}
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                style={{ backgroundColor: accent }}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-60 transition-opacity cursor-pointer"
              >
                <Send className="h-4 w-4" />
                {submitting ? 'Sending…' : 'Send Request'}
              </button>
              <p className="text-[11px] text-center text-slate-400">
                Provide your email or phone number so {meta.businessName} can reply.
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
