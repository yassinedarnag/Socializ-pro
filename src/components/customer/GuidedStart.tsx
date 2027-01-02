import { goesOutAlone, isAutoNetwork } from '../../utils/socialAccounts.ts';
import { SocialConnections, type SocialStatus } from './SocialConnections.tsx';
import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, Globe } from 'lucide-react';
import type { GuideData } from '../../services/guideService.ts';
import { GUIDE_ORDER, nextGuideStep, type GuideStep } from '../../utils/guidedStart.ts';
import { CONTENT_LANGUAGES } from '../../utils/languages.ts';
import type { PageContent } from '../../utils/landingPage.ts';
import { LeadAlertCard } from './LeadAlertCard.tsx';
import { cardCls, inputCls, mutedCls, primaryBtnCls, secondaryBtnCls } from './growthUi.ts';

export interface GuideKit {
  businessName: string;
  websiteUrl: string;
  industry: string;
  targetAudience: string;
  brandVoice: string;
  contentLanguage: string;
  primaryOffer: string;
  contentPillars: string[];
  preferredPlatforms: string[];
  weeklyPostGoal: number;
}

interface GuidedStartProps {
  workspaceId: string;
  guide: GuideData;
  kit: GuideKit;
  social: SocialStatus;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onRefresh: () => Promise<void>;
  onReload: () => Promise<void>;
  onCopy: (text: string) => Promise<void>;
}

const STEP_LABEL: Record<GuideStep, string> = { brand: 'Your business', page: 'Your page', post: 'Your first post' };
const PLATFORMS = ['LinkedIn', 'Instagram', 'Facebook', 'TikTok', 'X', 'YouTube'];
const labelCls = 'block text-sm font-medium mb-1';

export function GuidedStart({ workspaceId, guide, kit, social, liveRefreshTick, apiCall, notify, onRefresh, onReload, onCopy }: GuidedStartProps) {
  const [skipped, setSkipped] = useState<GuideStep[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const step = nextGuideStep(guide.steps, skipped);

  // Someone using a screen reader or keyboard has to land on the new step.
  const title = useRef<HTMLHeadingElement>(null);
  const shownStep = useRef(step);
  useEffect(() => {
    if (shownStep.current !== step) title.current?.focus();
    shownStep.current = step;
  }, [step]);

  /** Runs one action, then reads the records again: they decide which step comes next. */
  const act = async (work: () => Promise<unknown>, message?: string) => {
    setBusy(true);
    setError('');
    try {
      await work();
      if (message) notify(message, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    }
    // Also after an error: part of the work may be saved.
    await Promise.all([onRefresh(), onReload()]);
    setBusy(false);
  };
  const send = (method: string, url: string, body: object) => apiCall(url, { method, body: JSON.stringify({ workspaceId, ...body }) });
  const close = () => act(() => send('PUT', '/api/customer/guide', { open: false }));

  const skip = step && (
    <button type="button" disabled={busy} onClick={() => { setError(''); setSkipped([...skipped, step]); }} className={secondaryBtnCls}>Skip for now</button>
  );
  const heading = (text: string) => <h2 ref={title} tabIndex={-1} className="font-display text-lg font-semibold focus:outline-none">{text}</h2>;
  const problem = error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{error}</p>;

  return (
    <section aria-label="Guided start" className="space-y-4">
      <ol className="flex flex-wrap gap-x-6 gap-y-2">
        {GUIDE_ORDER.map((s, i) => (
          <li key={s} aria-current={s === step ? 'step' : undefined} className={`flex items-center gap-2 text-sm ${s === step ? 'font-semibold' : 'text-slate-500 dark:text-slate-400'}`}>
            <span className={`grid h-6 w-6 place-items-center rounded-full text-xs font-semibold ${guide.steps[s] ? 'bg-emerald-600 text-white' : s === step ? 'bg-orange-500 text-white' : 'border border-slate-300 dark:border-slate-700'}`}>
              {guide.steps[s] ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : i + 1}
            </span>
            {STEP_LABEL[s]}
            {guide.steps[s] && <span className="sr-only">(done)</span>}
          </li>
        ))}
      </ol>

      <div className={`${cardCls} space-y-4`}>
        {step === 'brand' && <BrandStep kit={kit} busy={busy} act={act} send={send} heading={heading} problem={problem} skip={skip} />}
        {step === 'page' && <PageStep page={guide.page} busy={busy} act={act} send={send} heading={heading} problem={problem} skip={skip} />}
        {step === 'post' && (
          <PostStep key={guide.post?.id ?? 'new'} post={guide.post} hasPage={guide.steps.page} social={social} preferred={kit.preferredPlatforms[0]} busy={busy} act={act} send={send} heading={heading} problem={problem} skip={skip} onCopy={onCopy}>
            <SocialConnections workspaceId={workspaceId} social={social} only={guide.post?.platform} apiCall={apiCall} notify={notify} onRefresh={onRefresh} />
          </PostStep>
        )}
        {step === null && (
          <>
            {heading(skipped.some((s) => !guide.steps[s]) ? 'That is enough for now' : 'You are ready')}
            {guide.page?.isLive ? (
              <div className="space-y-2">
                <p className="text-sm">This is your page. Put the link in your social profiles, your email signature and your messages.</p>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="min-w-0 break-all rounded-lg bg-slate-100 dark:bg-slate-950 px-3 py-2 text-xs">{`${window.location.origin}/p/${guide.page.slug}`}</code>
                  <button type="button" onClick={() => void onCopy(`${window.location.origin}/p/${guide.page!.slug}`)} className={secondaryBtnCls}><Copy className="h-3.5 w-3.5" /> Copy link</button>
                  <a href={`/p/${guide.page.slug}?nocount=1`} target="_blank" rel="noreferrer" className={secondaryBtnCls}><ExternalLink className="h-3.5 w-3.5" /> Open page</a>
                </div>
                <p className="text-sm">Try it: open your page and send the form yourself. The request appears in your Leads Inbox.</p>
              </div>
            ) : (
              <p className="text-sm">Without a page, visitors have no form to write to you. You can come back to it at any time.</p>
            )}
            {problem}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => void close()} className={primaryBtnCls}>Go to my home page</button>
              {skipped.some((s) => !guide.steps[s]) && <button type="button" onClick={() => setSkipped([])} className={secondaryBtnCls}>Back to the skipped steps</button>}
            </div>
          </>
        )}
      </div>
      {step === null && <LeadAlertCard workspaceId={workspaceId} liveRefreshTick={liveRefreshTick} apiCall={apiCall} notify={notify} classes={{ card: cardCls, primary: primaryBtnCls, secondary: secondaryBtnCls }} />}
      {step !== null && (
        <button type="button" disabled={busy} onClick={() => void close()} className={`${mutedCls} hover:underline cursor-pointer`}>I do not need this guide</button>
      )}
    </section>
  );
}

interface StepProps {
  busy: boolean;
  act: (work: () => Promise<unknown>, message?: string) => Promise<void>;
  send: (method: string, url: string, body: object) => Promise<any>;
  heading: (text: string) => React.ReactNode;
  problem: React.ReactNode;
  skip: React.ReactNode;
}

function BrandStep({ kit, busy, act, send, heading, problem, skip }: StepProps & { kit: GuideKit }) {
  const [f, setF] = useState({ name: kit.businessName, offer: kit.primaryOffer, audience: kit.targetAudience, industry: kit.industry, website: kit.websiteUrl, language: kit.contentLanguage });
  const [note, setNote] = useState('');
  const set = (key: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [key]: e.target.value });

  const readWebsite = () =>
    act(async () => {
      setNote('');
      const res = await send('POST', '/api/customer/onboarding/scan-website', { websiteUrl: f.website.trim() });
      const s = res.suggested ?? {};
      // What the person typed themselves stays.
      const next = { ...f, offer: f.offer || s.primaryOffer || '', audience: f.audience || s.targetAudience || '', industry: f.industry || s.industry || '' };
      const found = next.offer !== f.offer || next.audience !== f.audience;
      setF(next);
      setNote(found ? 'We filled in what we found. Please check it.' : res.fetched ? 'We found nothing to add. Please fill it in yourself.' : `We could not read this website. ${res.note ?? ''}`);
    });
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void act(() =>
      send('PUT', '/api/customer/brand-kit', { ...kit, businessName: f.name.trim(), primaryOffer: f.offer.trim(), targetAudience: f.audience.trim(), industry: f.industry.trim(), websiteUrl: f.website.trim(), contentLanguage: f.language }),
    );
  };

  return (
    <form onSubmit={save} className="space-y-4">
      {heading('Tell us about your business')}
      <p className="text-sm text-slate-600 dark:text-slate-300">We use this for your page and your posts. You can change it later in the Brand Kit.</p>
      <div>
        <label htmlFor="gs-web" className={labelCls}>Your website (if you have one)</label>
        <div className="flex flex-wrap gap-2">
          <input id="gs-web" value={f.website} onChange={set('website')} maxLength={300} placeholder="www.example.com" inputMode="url" className={`${inputCls} flex-1 min-w-48`} />
          <button type="button" disabled={busy || !f.website.trim()} onClick={() => void readWebsite()} className={secondaryBtnCls}><Globe className="h-3.5 w-3.5" /> Fill in from my website</button>
        </div>
        {note && <p role="status" className={`mt-1 ${mutedCls}`}>{note}</p>}
      </div>
      <div>
        <label htmlFor="gs-name" className={labelCls}>Name of your business</label>
        <input id="gs-name" required value={f.name} onChange={set('name')} maxLength={120} className={inputCls} />
      </div>
      <div>
        <label htmlFor="gs-offer" className={labelCls}>What do you offer?</label>
        <input id="gs-offer" required value={f.offer} onChange={set('offer')} maxLength={400} placeholder="Fresh bread, delivered every morning" className={inputCls} />
      </div>
      <div>
        <label htmlFor="gs-audience" className={labelCls}>Who is it for?</label>
        <input id="gs-audience" value={f.audience} onChange={set('audience')} maxLength={400} placeholder="Cafes and families in our town" className={inputCls} />
      </div>
      <div>
        <label htmlFor="gs-language" className={labelCls}>In which language do you post?</label>
        <select id="gs-language" value={f.language} onChange={set('language')} className={inputCls}>
          {CONTENT_LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
        </select>
      </div>
      {problem}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={primaryBtnCls}>{busy ? 'One moment…' : 'Save and continue'}</button>
        {skip}
      </div>
    </form>
  );
}

function PageStep({ page, busy, act, send, heading, problem, skip }: StepProps & { page: GuideData['page'] }) {
  const [edits, setEdits] = useState<{ id: string; content: PageContent } | null>(null);
  const [html, setHtml] = useState('');
  const content = page && (edits?.id === page.id ? edits.content : page.draft);
  const change = (patch: Partial<PageContent>) => page && content && setEdits({ id: page.id, content: { ...content, ...patch } });

  const sendRef = useRef(send);
  sendRef.current = send;
  // A half-typed link must not stop the preview.
  const wanted = content ? JSON.stringify({ ...content, privacyUrl: /^https?:\/\/[^\s.]+\.\S+$/.test(content.privacyUrl) ? content.privacyUrl : '' }) : '';
  useEffect(() => {
    if (!wanted) return;
    let active = true;
    const timer = setTimeout(() => {
      sendRef.current('POST', '/api/customer/pages/preview', { content: JSON.parse(wanted) })
        .then((res) => active && setHtml(res.html))
        .catch(() => undefined); // For example too many reasons. The last good preview stays, and publishing explains it.
    }, 500);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [wanted]);

  const write = () =>
    act(async () => {
      const draft = await send('POST', '/api/customer/pages/draft', { offer: '' });
      await send('POST', '/api/customer/pages', { name: 'Contact us', content: draft.content });
    });

  if (!page || !content) {
    return (
      <>
        {heading('Make a page where people can write to you')}
        <p className="text-sm text-slate-600 dark:text-slate-300">We write a simple page from what you told us, with a contact form. Everyone who sends the form appears in your Leads Inbox. You check the page before it goes online.</p>
        {problem}
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => void write()} className={primaryBtnCls}>{busy ? 'Writing…' : 'Write my page'}</button>
          {skip}
        </div>
      </>
    );
  }

  const publish = (e: React.FormEvent) => {
    e.preventDefault();
    void act(async () => {
      const clean = { ...content, benefits: content.benefits.map((b) => b.trim()).filter(Boolean) };
      const saved = await send('PUT', `/api/customer/pages/${page.id}`, { name: page.name, version: page.version, content: clean });
      await send('POST', `/api/customer/pages/${page.id}/publish`, { version: saved.page.version });
    }, 'Your page is online.');
  };
  return (
    <form onSubmit={publish} className="space-y-4">
      {heading('Check your page')}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-4">
          <div>
            <label htmlFor="gs-head" className={labelCls}>Headline</label>
            <input id="gs-head" required value={content.headline} onChange={(e) => change({ headline: e.target.value })} maxLength={120} className={inputCls} />
          </div>
          <div>
            <label htmlFor="gs-sub" className={labelCls}>Short text</label>
            <textarea id="gs-sub" rows={3} value={content.subheadline} onChange={(e) => change({ subheadline: e.target.value })} maxLength={240} className={inputCls} />
          </div>
          <div>
            <label htmlFor="gs-benefits" className={labelCls}>Why people choose you (one reason per line, up to 6)</label>
            <textarea id="gs-benefits" rows={4} value={content.benefits.join('\n')} onChange={(e) => change({ benefits: e.target.value ? e.target.value.split('\n') : [] })} placeholder={'Baked the same morning\nDelivered to your door'} className={inputCls} />
          </div>
          <div>
            <label htmlFor="gs-cta" className={labelCls}>Text on the button</label>
            <input id="gs-cta" required value={content.ctaLabel} onChange={(e) => change({ ctaLabel: e.target.value })} maxLength={40} className={inputCls} />
          </div>
          <div>
            <label htmlFor="gs-privacy" className={labelCls}>Link to your privacy policy</label>
            <input id="gs-privacy" value={content.privacyUrl} onChange={(e) => change({ privacyUrl: e.target.value })} maxLength={300} placeholder="https://" className={inputCls} />
            <p className={`mt-1 ${mutedCls}`}>The form asks for personal details, and many countries require this link. You can add it later.</p>
          </div>
        </div>
        <div>
          <p className={labelCls}>Preview</p>
          {html ? <iframe title="Page preview" sandbox="" srcDoc={html} className="h-[520px] w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white" /> : <p role="status" className={mutedCls}>Loading the preview…</p>}
        </div>
      </div>
      {problem}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={primaryBtnCls}>{busy ? 'One moment…' : 'Put my page online'}</button>
        {skip}
      </div>
      <p className={mutedCls}>Anyone with the link can see the page. You can change it or take it offline in Landing Pages.</p>
    </form>
  );
}

function PostStep({ post, hasPage, social, preferred, busy, act, send, heading, problem, skip, onCopy, children }: StepProps & {
  post: GuideData['post'];
  hasPage: boolean;
  social: SocialStatus;
  preferred: string | undefined;
  onCopy: (text: string) => Promise<void>;
  children: React.ReactNode;
}) {
  const [platform, setPlatform] = useState(post?.platform ?? (social.links.LinkedIn === 'live' ? 'LinkedIn' : preferred && PLATFORMS.includes(preferred) ? preferred : 'Facebook'));
  const [caption, setCaption] = useState(post?.caption ?? '');
  const [hashtags, setHashtags] = useState(post?.hashtags ?? '');
  const byApp = (name: string) => goesOutAlone(social.links, name);

  if (!post) {
    return (
      <>
        {heading('Tell people about your business')}
        <p className="text-sm text-slate-600 dark:text-slate-300">We write a short post that introduces you{hasPage ? ' and links to your page' : ''}. You check it before anything goes out.</p>
        <div className="max-w-xs">
          <label htmlFor="gs-platform" className={labelCls}>Where do you want to post?</label>
          <select id="gs-platform" value={platform} onChange={(e) => setPlatform(e.target.value)} className={inputCls}>
            {PLATFORMS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </div>
        {problem}
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => void act(() => send('POST', '/api/customer/guide/post', { platform }))} className={primaryBtnCls}>{busy ? 'Writing…' : 'Write my post'}</button>
          {skip}
        </div>
      </>
    );
  }

  const canConnect = isAutoNetwork(post.platform) && !byApp(post.platform) && (post.platform === 'LinkedIn' ? social.linkedin.available : social.meta.available);
  const url = `/api/customer/posts/${post.id}`;
  const text = [post.caption, post.hashtags].filter(Boolean).join('\n\n');
  if (post.status === 'scheduled' || post.status === 'failed') {
    return (
      <>
        {heading(`Post it on ${post.platform}`)}
        <p className="whitespace-pre-wrap break-words rounded-lg bg-slate-100 dark:bg-slate-950 p-4 text-sm">{text}</p>
        {!problem && post.publishError && <p className="text-sm text-amber-700 dark:text-amber-400">{post.publishError}</p>}
        {canConnect && children}
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {byApp(post.platform) ? 'We can publish it for you.' : `Copy the text, post it on ${post.platform}, then come back and press "I posted it".`}
          {post.platform === 'Instagram' && ' Instagram needs a picture with it.'}
          {['TikTok', 'YouTube'].includes(post.platform) && ` ${post.platform} needs a video with it.`}
          {hasPage && ['Instagram', 'TikTok'].includes(post.platform) && ` Links in ${post.platform} posts cannot be clicked, so also put the link to your page in your profile.`}
        </p>
        {problem}
        <div className="flex flex-wrap gap-2">
          {byApp(post.platform) && <button type="button" disabled={busy} onClick={() => void act(() => send('POST', `${url}/publish`, {}), `Your post is on ${post.platform}.`)} className={primaryBtnCls}>{busy ? 'Publishing…' : `Publish on ${post.platform} now`}</button>}
          <button type="button" onClick={() => void onCopy(text)} className={byApp(post.platform) ? secondaryBtnCls : primaryBtnCls}><Copy className="h-3.5 w-3.5" /> Copy text</button>
          <button type="button" disabled={busy} onClick={() => void act(() => send('PATCH', url, { status: 'published' }), 'Well done. Your first post is out.')} className={secondaryBtnCls}><Check className="h-3.5 w-3.5" /> I posted it</button>
          {skip}
        </div>
      </>
    );
  }

  const approve = (e: React.FormEvent) => {
    e.preventDefault();
    const now = byApp(platform);
    void act(async () => {
      await send('PATCH', url, { platform, caption: caption.trim(), hashtags: hashtags.trim(), status: 'scheduled' });
      if (now) await send('POST', `${url}/publish`, {});
    }, now ? `Your post is on ${platform}.` : undefined);
  };
  return (
    <form onSubmit={approve} className="space-y-4">
      {heading('Check your post')}
      <div className="max-w-xs">
        <label htmlFor="gs-platform" className={labelCls}>Where do you want to post?</label>
        <select id="gs-platform" value={platform} onChange={(e) => setPlatform(e.target.value)} className={inputCls}>
          {[...new Set([post.platform, ...PLATFORMS])].map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="gs-caption" className={labelCls}>Text</label>
        <textarea id="gs-caption" required rows={9} value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={2500} className={inputCls} />
      </div>
      <div>
        <label htmlFor="gs-tags" className={labelCls}>Hashtags (optional)</label>
        <input id="gs-tags" value={hashtags} onChange={(e) => setHashtags(e.target.value)} maxLength={400} className={inputCls} />
      </div>
      {problem}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={primaryBtnCls}>{busy ? 'One moment…' : byApp(platform) ? `Publish on ${platform} now` : 'This text is good'}</button>
        {skip}
      </div>
    </form>
  );
}
