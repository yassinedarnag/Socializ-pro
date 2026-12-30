import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Check, Circle, Copy, ExternalLink, Plus, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { roleCan, type CustomerRole } from '../../config/customerRoles.ts';
import { campaignKey } from '../../utils/attribution.ts';
import type { Finding, Section } from '../../utils/businessIntelligence.ts';
import { checkPage, MAX_BENEFITS, type PageContent } from '../../utils/landingPage.ts';
import { checkSearch, searchDescription, searchTitle } from '../../utils/seo.ts';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';
import { PicturePicker } from './PicturePicker.tsx';
import { SearchPreview } from './SearchPreview.tsx';
import { SuggestionList } from './SuggestionList.tsx';

interface Page {
  id: string;
  slug: string;
  name: string;
  draft: PageContent;
  version: number;
  liveVersion: number | null;
  isLive: boolean;
  isTesting: boolean;
  visits: number;
  requests: number;
}
interface Editor {
  /** Null while the page has never been saved. */
  page: Page | null;
  name: string;
  content: PageContent;
  benefitsText: string;
  dirty: boolean;
}

interface LandingPagesWorkspaceProps {
  workspaceId: string;
  role: CustomerRole;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onCopy: (text: string) => Promise<void>;
  onOpenSection: (section: Section) => void;
}

const SHARE_CHANNELS = [
  { label: 'LinkedIn', source: 'linkedin', medium: 'social' },
  { label: 'Instagram', source: 'instagram', medium: 'social' },
  { label: 'Facebook', source: 'facebook', medium: 'social' },
  { label: 'TikTok', source: 'tiktok', medium: 'social' },
  { label: 'Email', source: 'email', medium: 'email' },
  { label: 'WhatsApp', source: 'whatsapp', medium: 'message' },
  { label: 'Google Ads', source: 'google', medium: 'cpc' },
];

const pageUrl = (slug: string) => `${window.location.origin}/p/${slug}`;
const toLines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean);

function ShareLink({ page, onCopy }: { page: Page; onCopy: (text: string) => Promise<void> }) {
  const [channel, setChannel] = useState(0);
  const [campaign, setCampaign] = useState('');
  const url = new URL(pageUrl(page.slug));
  url.searchParams.set('utm_source', SHARE_CHANNELS[channel].source);
  url.searchParams.set('utm_medium', SHARE_CHANNELS[channel].medium);
  if (campaignKey(campaign)) url.searchParams.set('utm_campaign', campaignKey(campaign));
  return (
    <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
      <p className={mutedCls}>Use a separate link for each place, so you see where visitors come from. Give a campaign the same name as in Campaigns &amp; ROI to compare it with its cost.</p>
      <div className="flex flex-wrap gap-2">
        <select aria-label="Where you will share it" value={channel} onChange={(e) => setChannel(Number(e.target.value))} className={`${inputCls} !w-auto`}>
          {SHARE_CHANNELS.map((c, i) => (
            <option key={c.label} value={i}>
              {c.label}
            </option>
          ))}
        </select>
        <input aria-label="Campaign name" placeholder="Campaign (optional)" maxLength={60} value={campaign} onChange={(e) => setCampaign(e.target.value)} className={`${inputCls} !w-48`} />
        <button type="button" onClick={() => void onCopy(url.toString())} className={secondaryBtnCls}>
          <Copy className="h-3.5 w-3.5" /> Copy link
        </button>
      </div>
      <p className="break-all font-mono text-xs text-slate-500">{url.toString()}</p>
    </div>
  );
}

export function LandingPagesWorkspace({ workspaceId, role, liveRefreshTick, apiCall, notify, onCopy, onOpenSection }: LandingPagesWorkspaceProps) {
  const [data, setData] = useState<{ period: string; businessName: string; pages: Page[]; suggestions: Finding[] } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [offer, setOffer] = useState('');
  const [editor, setEditor] = useState<Editor | null>(null);
  const [preview, setPreview] = useState('');
  const [previewError, setPreviewError] = useState('');
  const mayWrite = roleCan(role, 'content');
  const mayPublish = roleCan(role, 'approve');

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await apiCall(`/api/customer/pages?workspaceId=${encodeURIComponent(workspaceId)}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your pages.');
    }
  }, [apiCall, workspaceId]);
  useEffect(() => {
    void load();
  }, [load, liveRefreshTick]);

  // The preview comes from the server, so it is exactly what visitors will see.
  const content = editor?.content;
  useEffect(() => {
    if (!content) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const { html } = await apiCall('/api/customer/pages/preview', { method: 'POST', body: JSON.stringify({ workspaceId, content }) });
        if (active) setPreview(html);
        if (active) setPreviewError('');
      } catch (err) {
        if (active) setPreviewError(err instanceof Error ? err.message : 'Could not load the preview.');
      }
    }, 400);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [apiCall, content, workspaceId]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const send = (url: string, method: string, body: object = {}) => apiCall(url, { method, body: JSON.stringify({ workspaceId, ...body }) });
  const open = (page: Page | null, name: string, c: PageContent, dirty: boolean) => {
    setPreview('');
    setPreviewError('');
    setEditor({ page, name, content: c, benefitsText: c.benefits.join('\n'), dirty });
  };

  const startNew = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const res = await send('/api/customer/pages/draft', 'POST', { offer: offer.trim() });
      open(null, offer.trim().slice(0, 80) || 'New page', res.content, true);
      notify(res.source === 'ai' ? 'AI wrote a first version. Check that every word is true.' : 'Started from your own words. AI text is not available right now.', 'info');
      setOffer('');
    });
  };
  const save = async (): Promise<Page> => {
    const body = { name: editor!.name, content: editor!.content };
    const saved = editor!.page ? await send(`/api/customer/pages/${editor!.page.id}`, 'PUT', { ...body, version: editor!.page.version }) : await send('/api/customer/pages', 'POST', body);
    // Visit counts are not part of a saved page, so keep the ones on screen.
    const page: Page = { ...saved.page, isLive: saved.page.live !== null, isTesting: editor!.page?.isTesting ?? false, visits: editor!.page?.visits ?? 0, requests: editor!.page?.requests ?? 0 };
    setEditor((cur) => cur && { ...cur, page, dirty: false });
    return page;
  };
  const saveOnly = () =>
    run(async () => {
      await save();
      notify('Saved. Visitors see your changes after you publish.', 'success');
      await load();
    });
  const publish = () =>
    run(async () => {
      const page = editor!.dirty ? await save() : editor!.page!;
      await send(`/api/customer/pages/${page.id}/publish`, 'POST', { version: page.version });
      setEditor(null);
      notify('Your page is online.', 'success');
      await load();
    });
  const unpublish = (p: Page) => {
    if (!window.confirm(`Take "${p.name}" offline? Its links stop working.${p.isTesting ? ' The running test ends without a result.' : ''}`)) return;
    void run(async () => {
      await send(`/api/customer/pages/${p.id}/unpublish`, 'POST');
      notify('The page is offline.', 'success');
      await load();
    });
  };
  const remove = (p: Page) => {
    if (!window.confirm(`Delete "${p.name}"? Its links stop working. Leads and visits stay.${p.isTesting ? ' The running test is deleted.' : ''}`)) return;
    void run(async () => {
      await send(`/api/customer/pages/${p.id}`, 'DELETE');
      notify('Page deleted.', 'success');
      await load();
    });
  };
  const close = () => {
    if (editor?.dirty && !window.confirm('Leave without saving?')) return;
    setEditor(null);
  };

  if (editor) {
    const set = (patch: Partial<PageContent>) => setEditor((cur) => cur && { ...cur, content: { ...cur.content, ...patch }, dirty: true });
    const field = (label: string, key: 'headline' | 'subheadline' | 'details' | 'quote' | 'quoteName' | 'ctaLabel' | 'thanksText' | 'imageAlt' | 'privacyUrl' | 'searchPhrase' | 'seoTitle' | 'seoDescription', max: number, rows = 1, placeholder = '') => (
      <label className={`block ${mutedCls}`}>
        {label}
        {rows > 1 ? (
          <textarea rows={rows} maxLength={max} value={editor.content[key] ?? ''} placeholder={placeholder} onChange={(e) => set({ [key]: e.target.value })} className={`${inputCls} mt-1`} />
        ) : (
          <input maxLength={max} value={editor.content[key] ?? ''} placeholder={placeholder} onChange={(e) => set({ [key]: e.target.value })} className={`${inputCls} mt-1`} />
        )}
      </label>
    );
    const checks = checkPage(editor.content);
    const businessName = data?.businessName ?? '';
    const { inSearch } = editor.content;
    const suggest = () =>
      run(async () => {
        const { source, ...texts } = await send('/api/customer/seo/suggest', 'POST', { content: editor.content });
        set(texts);
        notify(source === 'ai' ? 'AI wrote a suggestion. Check that every word is true.' : 'Filled in from your own words. AI text is not available right now.', 'info');
      });
    const list = (items: typeof checks) => (
      <ul className="space-y-1.5 text-sm">
        {items.map((c) => (
          <li key={c.key} className="flex gap-2">
            {c.ok ? <Check aria-label="Done" className="h-4 w-4 mt-0.5 shrink-0 text-emerald-500" /> : <Circle aria-label="Open" className="h-4 w-4 mt-0.5 shrink-0 text-slate-400" />}
            {c.label}
          </li>
        ))}
      </ul>
    );
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={close} className={secondaryBtnCls}>
            <ArrowLeft className="h-3.5 w-3.5" /> All pages
          </button>
          <div className="flex flex-wrap items-center gap-2">
            {mayWrite && (
              <button type="button" disabled={busy || !editor.dirty} onClick={() => void saveOnly()} className={secondaryBtnCls}>
                {editor.dirty ? 'Save draft' : 'Saved'}
              </button>
            )}
            {editor.page?.isTesting ? (
              <span className={mutedCls}>A test is running. You can save a draft, and publish after the test.</span>
            ) : mayPublish ? (
              <button type="button" disabled={busy || (!editor.dirty && editor.page?.liveVersion === editor.page?.version)} onClick={() => void publish()} className={primaryBtnCls}>
                {editor.page?.isLive ? 'Publish changes' : 'Publish'}
              </button>
            ) : (
              <span className={mutedCls}>A manager can publish it.</span>
            )}
          </div>
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
          <fieldset disabled={!mayWrite} className={`${cardCls} min-w-0 space-y-4`}>
            <label className={`block ${mutedCls}`}>
              Page name (only you see this)
              <input maxLength={80} value={editor.name} onChange={(e) => setEditor({ ...editor, name: e.target.value, dirty: true })} className={`${inputCls} mt-1`} />
            </label>
            {field('Headline', 'headline', 120)}
            {field('Text under the headline', 'subheadline', 240, 2)}
            <label className={`block ${mutedCls}`}>
              Benefits, one per line (up to {MAX_BENEFITS})
              <textarea
                rows={4}
                value={editor.benefitsText}
                onChange={(e) => {
                  const benefitsText = e.target.value;
                  setEditor({ ...editor, benefitsText, content: { ...editor.content, benefits: toLines(benefitsText) }, dirty: true });
                }}
                className={`${inputCls} mt-1`}
              />
            </label>
            <PicturePicker workspaceId={workspaceId} label="Picture" value={editor.content.imageId ?? null} apiCall={apiCall} onChange={(p) => set({ imageId: p?.id, imageAlt: p?.alt ?? '' })} />
            {editor.content.imageId && field('What does the picture show?', 'imageAlt', 200, 1, 'Read aloud to people who cannot see it')}
            {field('More details', 'details', 2000, 4)}
            {field('Words from a real customer', 'quote', 400, 2, 'Only use real words, with permission')}
            {field('Name of that customer', 'quoteName', 80)}
            {field('Button text', 'ctaLabel', 40)}
            {field('Text after sending', 'thanksText', 240, 2)}
            {field('Link to your privacy policy', 'privacyUrl', 300, 1, 'https://')}
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={editor.content.askPhone} onChange={(e) => set({ askPhone: e.target.checked })} /> Ask for a phone number
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={editor.content.askMessage} onChange={(e) => set({ askMessage: e.target.checked })} /> Allow a message
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={editor.content.askNews === true} onChange={(e) => set({ askNews: e.target.checked })} /> Offer email news (visitors choose)
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={editor.content.showReviews === true} onChange={(e) => set({ showReviews: e.target.checked })} /> Show my reviews (choose them in Reviews)
              </label>
            </div>
            <div className="space-y-4 border-t border-slate-200 dark:border-slate-800 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-base font-semibold">In search engines</h2>
                {inSearch !== false && (
                  <button type="button" disabled={busy || !editor.content.headline} onClick={() => void suggest()} className={secondaryBtnCls}>
                    <Sparkles className="h-3.5 w-3.5" /> Suggest texts (2 AI credits)
                  </button>
                )}
              </div>
              <label className={`block ${mutedCls}`}>
                May people find this page on Google and other search engines?
                <select value={inSearch === undefined ? '' : String(inSearch)} onChange={(e) => set({ inSearch: e.target.value === '' ? undefined : e.target.value === 'true' })} className={`${inputCls} mt-1`}>
                  <option value="">Not decided yet</option>
                  <option value="true">Yes, list it for search engines</option>
                  <option value="false">No, ask them not to show it</option>
                </select>
              </label>
              {inSearch !== false && (
                <>
                  {field('Words your customers would search for', 'searchPhrase', 80, 1, 'For example: garden care Boston')}
                  {field('Title in search results (empty: your headline)', 'seoTitle', 100)}
                  {field('Description in search results (empty: the text under the headline)', 'seoDescription', 300, 3)}
                  <SearchPreview title={searchTitle(editor.content, businessName)} description={searchDescription(editor.content)} slug={editor.page?.slug ?? '…'} />
                  {list(checkSearch(editor.content, businessName))}
                  <p className={mutedCls}>Search engines decide what they show, and may use other words from your page. New pages can take days or weeks to appear.</p>
                </>
              )}
            </div>
          </fieldset>
          <div className="space-y-5 min-w-0">
            <section className={`${cardCls} space-y-2`}>
              <h2 className="font-display text-base font-semibold">Advice for this page</h2>
              {list(checks)}
              <p className={mutedCls}>General advice for pages with a form. Your own visits and requests show what really works.</p>
            </section>
            <section className={`${cardCls} space-y-2`}>
              <h2 className="font-display text-base font-semibold">Preview</h2>
              {previewError && (
                <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
                  {previewError}
                </p>
              )}
              {preview ? (
                <iframe title="Page preview" sandbox="" srcDoc={preview} className="h-[640px] w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white" />
              ) : (
                !previewError && <p role="status" className={mutedCls}>Loading the preview…</p>
              )}
            </section>
          </div>
        </div>
      </div>
    );
  }

  const header = (
    <div>
      <h1 className="font-display text-2xl font-bold tracking-tight">Landing Pages</h1>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">One page per offer, with a form. Requests go straight to your Leads Inbox.</p>
    </div>
  );
  if (!data) {
    return (
      <div className="space-y-5">
        {header}
        {error ? (
          <div role="alert" className={`${cardCls} text-center space-y-3`}>
            <p className="text-sm">{error}</p>
            <button type="button" onClick={() => void load()} className={secondaryBtnCls}>
              <RefreshCw className="h-3.5 w-3.5" /> Try again
            </button>
          </div>
        ) : (
          <div role="status" className={`${cardCls} text-center text-sm text-slate-500`}>
            Loading your pages…
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {header}
      {mayWrite && (
        <form onSubmit={startNew} className={`${cardCls} space-y-3`}>
          <label className="block text-sm font-medium" htmlFor="page-offer">
            What do you want to offer?
          </label>
          <div className="flex flex-wrap gap-2">
            <input id="page-offer" required maxLength={300} value={offer} onChange={(e) => setOffer(e.target.value)} placeholder="For example: free 30-minute first consultation" className={`${inputCls} flex-1 min-w-[12rem]`} />
            <button type="submit" disabled={busy} className={primaryBtnCls}>
              <Plus className="h-3.5 w-3.5" /> {busy ? 'Working…' : 'Create page'}
            </button>
          </div>
          <p className={`${mutedCls} flex items-center gap-1.5`}>
            <Sparkles className="h-3.5 w-3.5" /> AI writes a first version from this and your Brand Kit (3 AI credits). You check it before it goes online.
          </p>
        </form>
      )}
      <SuggestionList workspaceId={workspaceId} suggestions={data.suggestions} canDecide={roleCan(role, 'results')} apiCall={apiCall} notify={notify} onChanged={load} onOpenSection={onOpenSection} />
      {data.pages.length === 0 && (
        <div className={`${cardCls} text-center text-sm text-slate-500`}>No pages yet. Describe an offer above to make your first one.</div>
      )}
      {data.pages.map((p) => (
        <section key={p.id} aria-label={p.name} className={`${cardCls} space-y-3`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold">{p.name}</h2>
              <p className={mutedCls}>{p.isTesting && 'Test running. '}{!p.isLive ? 'Not online' : p.liveVersion === p.version ? 'Online' : 'Online, with changes that are not published yet'}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => open(p, p.name, p.draft, false)} className={secondaryBtnCls}>
                {mayWrite ? 'Edit' : 'View'}
              </button>
              {p.isLive && (
                // This link does not count as a visit.
                <a href={`/p/${p.slug}?nocount=1`} target="_blank" rel="noreferrer" className={secondaryBtnCls}>
                  <ExternalLink className="h-3.5 w-3.5" /> Open
                </a>
              )}
              {p.isLive && mayPublish && (
                <button type="button" disabled={busy} onClick={() => unpublish(p)} className={secondaryBtnCls}>
                  Take offline
                </button>
              )}
              {(p.isLive ? mayPublish : mayWrite) && (
                <button type="button" disabled={busy} aria-label={`Delete ${p.name}`} onClick={() => remove(p)} className="p-1.5 text-slate-400 hover:text-rose-500 cursor-pointer">
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
          <dl className="grid grid-cols-3 gap-3 text-sm">
            {[
              ['Visits this month', String(p.visits)],
              ['Requests', String(p.requests)],
              ['Visits that became requests', p.visits > 0 ? `${((p.requests / p.visits) * 100).toFixed(1)}%` : '—'],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className={mutedCls}>{label}</dt>
                <dd className="font-mono text-lg tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          {p.visits > 0 && p.visits < 100 && <p className={mutedCls}>With fewer than 100 visits, this percentage can change a lot by chance.</p>}
          {p.isLive && <ShareLink page={p} onCopy={onCopy} />}
        </section>
      ))}
      {data.pages.length > 0 && (
        <p className={mutedCls}>
          Actual counts for {data.period} (UTC). A visit is one page view, not one person: we use no cookies. Known bots, and browsers that block scripts, are not counted unless they send the form.
        </p>
      )}
    </div>
  );
}
