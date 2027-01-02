import type { MetaStatus } from '../../services/metaAccounts.ts';
import { goesOutAlone, type Links } from '../../utils/socialAccounts.ts';
import { SocialConnections } from './SocialConnections.tsx';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  PenTool,
  Sun,
  Moon,
  LogOut,
  ArrowLeft,
  Check,
  RefreshCw,
  Globe,
  Plus,
  Copy,
  Menu,
  X,
  Repeat2,
  Target,
} from 'lucide-react';
import { onReturnMessage, openInNewTab } from '../../lib/returnChannel.ts';
import { ROLE_LABEL, roleCan, type CustomerPermission, type CustomerRole } from '../../config/customerRoles.ts';
import type { HomeData } from '../../services/homeService.ts';
import { AGENCY_TABS, BUSINESS_TABS, AreaTile, areaOf, CustomerMenu, Icon3d, tabLabel, type Icon3dName, type CustomerTab } from './CustomerMenu.tsx';
import { HomeWorkspace } from './HomeWorkspace.tsx';
import { UsagePanel } from './UsagePanel.tsx';
import { EmailWorkspace } from './EmailWorkspace.tsx';
import { HelpWorkspace } from './HelpWorkspace.tsx';
import { useEveryMinute } from '../../lib/useEveryMinute.ts';
import { DeleteAccount } from './DeleteAccount.tsx';
import { LegalLinks } from '../LegalLinks.tsx';
import { JourneyWorkspace } from './JourneyWorkspace.tsx';
import { CompetitorsWorkspace } from './CompetitorsWorkspace.tsx';
import { SeoWorkspace } from './SeoWorkspace.tsx';
import { ShopWorkspace } from './ShopWorkspace.tsx';
import { ReviewsWorkspace } from './ReviewsWorkspace.tsx';
import { LoyaltyWorkspace } from './LoyaltyWorkspace.tsx';
import { LandingPagesWorkspace } from './LandingPagesWorkspace.tsx';
import { WhatIfWorkspace } from './WhatIfWorkspace.tsx';
import { ForecastWorkspace } from './ForecastWorkspace.tsx';
import { HealthRadarWorkspace } from './HealthRadarWorkspace.tsx';
import { BusinessReviewWorkspace } from './BusinessReviewWorkspace.tsx';
import type { LinkedInStatus } from './LinkedInConnection.tsx';
import { MultiverseLogo } from '../MultiverseBranding.tsx';
import { canCheckWriting, scoreConversionCopy, type AdVariation, type RepurposedDraft, type UtmBuildResult } from '../../utils/marketingGrowthKit.ts';
import { CalendarWorkspace } from './CalendarWorkspace.tsx';
import { LeadsWorkspace } from './LeadsWorkspace.tsx';
import { RoiAnalyticsWorkspace } from './RoiAnalyticsWorkspace.tsx';
import { BrandWatch } from './BrandWatch.tsx';
import { BrandLook } from './BrandLook.tsx';
import { AutopilotWorkspace } from './AutopilotWorkspace.tsx';
import { InboxWorkspace } from './InboxWorkspace.tsx';
import { CreativeStudioWorkspace, type StudioStart } from './CreativeStudioWorkspace.tsx';
import { PageTestsWorkspace } from './PageTestsWorkspace.tsx';
import { LogoPlate } from './LogoPlate.tsx';
import { EMPTY_POST, PostComposer } from './PostComposer.tsx';
import { LanguagePicker } from '../../i18n/LanguagePicker.tsx';
import { CONTENT_LANGUAGES } from '../../utils/languages.ts';
import type { PostQuality } from '../../utils/postQuality.ts';
import { scheduleText } from '../../utils/postTime.ts';
import { PostPreview, type PreviewBrand } from './PostPreview.tsx';
import { AgencyBrand } from './AgencyBrand.tsx';
import { AgencyClients } from './AgencyClients.tsx';
import { AgencyMark, useTitle, type ShownBrand } from './AgencyMark.tsx';
import { AgencyPosts } from './AgencyPosts.tsx';
import { fromDraft, toDraft, VoiceForm, type VoiceDraft } from './VoiceForm.tsx';
import { EMPTY_VOICE, parsePersonas, parseVoice, type Persona, type VoiceProfile } from '../../utils/brandVoice.ts';
import { TeamWorkspace } from './TeamWorkspace.tsx';

interface PlanRow {
  id: string;
  slug: string;
  name: string;
  audienceLabel: string;
  monthlyPriceUsd: number;
  annualPriceUsd: number;
  maxPostsPerMonth: number;
  maxAiCreditsPerMonth: number;
  maxSocialAccounts: number;
  maxTeamSeats: number;
  maxEmailsPerMonth: number;
  maxClients: number;
  features: string[];
}

interface CustomerOverview {
  role: CustomerRole;
  workspace: { id: string; name: string; industry: string; currency: string; type: string };
  subscription: { id: string; status: string; billingCycle: string; currentPeriodEnd: string; plan: PlanRow; canManageBilling: boolean; canPay: boolean; blockedReason: string | null };
  linkedin: LinkedInStatus;
  meta: MetaStatus;
  links: Links;
  plans: PlanRow[];
  quotas: {
    periodYm: string;
    posts: { used: number; limit: number; remaining: number; pct: number; status: string };
    aiCredits: { used: number; limit: number; remaining: number; pct: number; status: string };
    socialAccountsUsed: number;
    socialAccountsLimit: number;
  };
  brandKit: {
    businessName: string;
    websiteUrl: string;
    industry: string;
    targetAudience: string;
    brandVoice: string;
    contentLanguage: string;
    voiceProfile: Partial<VoiceProfile>;
    personas: Persona[];
    primaryOffer: string;
    contentPillars: string[];
    preferredPlatforms: string[];
    primaryColor: string;
    secondaryColor: string;
    logoId: string | null;
    weeklyPostGoal: number;
    onboardingCompleted: boolean;
  };
  posts: Array<{
    id: string;
    platform: string;
    handle: string;
    caption: string;
    hashtags: string;
    status: string;
    scheduledFor: string;
    publishMode: string;
    approvedAt: string | null;
    publishedUrl: string | null;
    publishError: string | null;
    imageId: string | null;
    videoId: string | null;
    createdAt: string;
    quality: PostQuality | null;
  }>;
  leads: Array<{
    id: string;
    name: string;
    contactName: string;
    email: string;
    phone?: string;
    leadSource: string;
    monthlyValueUsd: number;
    status: string;
    pipelineStage: string;
    nextAction?: string;
    notes?: string;
    createdAt: string;
  }>;
  campaigns: Array<{
    id: string;
    platform: string;
    campaignName: string;
    periodYm: string;
    adSpendUsd: number;
    impressions: number;
    clicks: number;
    leads: number;
    conversions: number;
    revenueUsd: number;
  }>;
  roi: {
    totalSpendUsd: number;
    totalRevenueUsd: number;
    netProfitUsd: number;
    totalLeads: number;
    totalConversions: number;
    roas: number | null;
    roiPct: number | null;
    cplUsd: number | null;
    cpaUsd: number | null;
    byPlatform: Array<{
      platform: string;
      spendUsd: number;
      revenueUsd: number;
      netProfitUsd: number;
      leads: number;
      roas: number | null;
    }>;
  };
  checklist: Array<{ id: string; label: string; done: boolean; section: CustomerTab }>;
}

/** What someone needs to change things on a page. Pages without an entry hide their own buttons. */
const TAB_PERMISSION: Partial<Record<CustomerTab, CustomerPermission | CustomerPermission[]>> = {
  brand: 'settings',
  studio: 'content',
  creative: 'design',
  calendar: ['content', 'design'],
  pages: 'content',
  leads: 'leads',
  roi: 'results',
  health: 'results',
  review: 'results',
};

/** Pages that are only forms: everything on them is switched off without permission. */
const WRITE_ONLY_TABS: readonly CustomerTab[] = ['brand', 'studio'];

/** The five places people need most, at the thumb on a phone. Everything else is in the menu. */
const DOCK = [['today', 'today', 'Home'], ['studio', 'studio', 'Create'], ['leads', 'leads', 'Leads'], ['roi', 'shop', 'Sales'], ['review', 'results', 'Results']] as const satisfies ReadonlyArray<readonly [CustomerTab, Icon3dName, string]>;

const DOCK_WITHOUT_BUSINESS = [['today', 'today', 'Home'], ['calendar', 'calendar', 'Calendar'], ['creative', 'creative', 'Pictures'], ['studio', 'studio', 'Create'], ['pages', 'pages', 'Pages']] as const satisfies ReadonlyArray<readonly [CustomerTab, Icon3dName, string]>;

interface CustomerPortalProps {
  workspaceId: string;
  /** Every workspace this person belongs to. */
  workspaces: Array<{ id: string; name: string; agencyId?: string | null }>;
  /** Shown instead of our name, in the agency and in all of its clients. */
  agencyBrand: (ShownBrand & { linkBase: string | null }) | null;
  onBrandChanged: () => void;
  onSwitchWorkspace: (workspaceId: string) => void;
  user: { displayName: string; email: string; role: string };
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  darkMode: boolean;
  liveRefreshTick?: number;
  onToggleTheme: () => void;
  onSignOut: () => void;
  onBackToOwner?: () => void;
}

export function CustomerPortal({
  workspaceId,
  workspaces,
  agencyBrand,
  onBrandChanged,
  onSwitchWorkspace,
  user,
  apiCall,
  notify,
  darkMode,
  liveRefreshTick = 0,
  onToggleTheme,
  onSignOut,
  onBackToOwner,
}: CustomerPortalProps) {
  // Links in our emails open the inbox or the answer from support.
  const [tab, setTab] = useState<CustomerTab>(() => ({ '#open=leads': 'leads', '#open=help': 'help' } as const)[window.location.hash] ?? 'today');
  const [newAnswers, setNewAnswers] = useState(0);
  const preview = Boolean(onBackToOwner);
  const loadAnswers = useCallback(() => {
    if (!preview) apiCall('/api/customer/support/unread').then((r: { unread: number }) => setNewAnswers(r.unread)).catch(() => undefined);
  }, [apiCall, preview]);
  useEveryMinute(loadAnswers);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [overview, setOverview] = useState<CustomerOverview | null>(null);
  const role: CustomerRole = overview?.role ?? 'viewer';
  const may = (permission: CustomerPermission | CustomerPermission[]) => roleCan(role, permission);
  const isClient = Boolean(workspaces.find((w) => w.id === workspaceId)?.agencyId);
  const linkBase = agencyBrand?.linkBase ?? window.location.origin;
  const business = !overview || may('business');
  const hidden: CustomerTab[] = [...(business ? [] : BUSINESS_TABS), ...(may('clients') && !isClient ? [] : AGENCY_TABS), ...(isClient ? (['billing'] as const) : [])];
  useTitle(agencyBrand?.name);
  const [home, setHome] = useState<HomeData | null>(null);
  const [homeError, setHomeError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Brand Kit form state
  const [bkName, setBkName] = useState('');
  const [bkUrl, setBkUrl] = useState('');
  const [bkIndustry, setBkIndustry] = useState('');
  const [bkAudience, setBkAudience] = useState('');
  const [bkVoice, setBkVoice] = useState('');
  const [bkPersonal, setBkPersonal] = useState<VoiceDraft>(() => toDraft(EMPTY_VOICE, []));
  const [bkLanguage, setBkLanguage] = useState('en');
  const [bkOffer, setBkOffer] = useState('');
  const [bkPillars, setBkPillars] = useState('');
  const [bkPlatforms, setBkPlatforms] = useState('Instagram, LinkedIn, TikTok');
  const [bkWeeklyGoal, setBkWeeklyGoal] = useState(5);

  // Post Studio state
  const [studioMode, setStudioMode] = useState<'quick' | 'repurpose' | 'ads'>('quick');
  const [postDraft, setPostDraft] = useState(EMPTY_POST);
  const [studioStart, setStudioStart] = useState<StudioStart | null>(null);
  // Used once: the next visit to the studio begins empty again.
  useEffect(() => {
    if (tab !== 'creative') setStudioStart(null);
  }, [tab]);

  // 1-to-5 Repurposer state
  const [repurposeSource, setRepurposeSource] = useState('');
  const [repurposeResults, setRepurposeResults] = useState<RepurposedDraft[]>([]);

  // A/B Ad Angles state
  const [adOffer, setAdOffer] = useState('');
  const [adAudience, setAdAudience] = useState('');
  const [adGoal, setAdGoal] = useState<'Leads' | 'Sales' | 'Bookings' | 'Traffic'>('Leads');
  const [adVariations, setAdVariations] = useState<AdVariation[]>([]);

  const hydrateBrandForm = useCallback((kit: CustomerOverview['brandKit']) => {
    setBkName(kit.businessName || '');
    setBkUrl(kit.websiteUrl || '');
    setBkIndustry(kit.industry || '');
    setBkAudience(kit.targetAudience || '');
    setBkVoice(kit.brandVoice || '');
    setBkLanguage(kit.contentLanguage || 'en');
    setBkPersonal(toDraft(parseVoice(kit.voiceProfile), parsePersonas(kit.personas)));
    setBkOffer(kit.primaryOffer || '');
    setBkPillars((kit.contentPillars || []).join(', '));
    setBkPlatforms((kit.preferredPlatforms || []).join(', '));
    setBkWeeklyGoal(kit.weeklyPostGoal || 5);
  }, []);

  const loadOverview = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    try {
      const res = (await apiCall(`/api/customer/overview?workspaceId=${encodeURIComponent(workspaceId)}`)) as CustomerOverview;
      setOverview(res);
      hydrateBrandForm(res.brandKit);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load your Growth Studio.', 'error');
    } finally {
      setLoading(false);
    }
  }, [apiCall, hydrateBrandForm, notify, workspaceId]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  // Also feeds the menu. A slow answer for an earlier request must not replace a newer one.
  const homeRequest = useRef(0);
  const loadHome = useCallback(async () => {
    const request = ++homeRequest.current;
    setHomeError('');
    try {
      const res = (await apiCall(`/api/customer/home?workspaceId=${encodeURIComponent(workspaceId)}`)) as HomeData;
      if (request === homeRequest.current) setHome(res);
    } catch (err) {
      if (request === homeRequest.current) setHomeError(err instanceof Error ? err.message : 'Could not load your tasks.');
    }
  }, [apiCall, workspaceId]);
  useEffect(() => setHome(null), [workspaceId]);
  useEffect(() => {
    if (overview) void loadHome();
  }, [overview, tab === 'today', loadHome]);

  useEffect(() => {
    if (liveRefreshTick > 0) {
      void loadOverview();
    }
  }, [liveRefreshTick, loadOverview]);

  const handleScanWebsite = async () => {
    if (!bkUrl.trim()) {
      notify('Enter your website URL first.', 'info');
      return;
    }
    setBusy(true);
    try {
      const res = await apiCall('/api/customer/onboarding/scan-website', {
        method: 'POST',
        body: JSON.stringify({ workspaceId, websiteUrl: bkUrl.trim() }),
      });
      const s = res.suggested || {};
      if (s.businessName) setBkName(s.businessName);
      if (s.industry) setBkIndustry(s.industry);
      if (s.targetAudience) setBkAudience(s.targetAudience);
      if (s.brandVoice) setBkVoice(s.brandVoice);
      if (s.primaryOffer) setBkOffer(s.primaryOffer);
      if (s.contentLanguage) setBkLanguage(s.contentLanguage);
      if (s.voiceProfile || s.personas) setBkPersonal((d) => { const now = fromDraft(d); return toDraft(s.voiceProfile ? { ...parseVoice(s.voiceProfile), samples: now.voiceProfile.samples } : now.voiceProfile, s.personas ?? now.personas); });
      if (Array.isArray(s.contentPillars)) setBkPillars(s.contentPillars.join(', '));
      if (Array.isArray(s.preferredPlatforms)) setBkPlatforms(s.preferredPlatforms.join(', '));
      notify(res.note || 'Brand details pre-filled from your site.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not scan website.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBrandKit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiCall('/api/customer/brand-kit', {
        method: 'PUT',
        body: JSON.stringify({
          workspaceId,
          businessName: bkName.trim() || overview?.workspace.name || 'My Brand',
          websiteUrl: bkUrl.trim(),
          industry: bkIndustry.trim(),
          targetAudience: bkAudience.trim(),
          brandVoice: bkVoice.trim(),
          contentLanguage: bkLanguage,
          ...fromDraft(bkPersonal),
          primaryOffer: bkOffer.trim(),
          contentPillars: bkPillars.split(',').map((x) => x.trim()).filter(Boolean),
          preferredPlatforms: bkPlatforms.split(',').map((x) => x.trim()).filter(Boolean),
          weeklyPostGoal: bkWeeklyGoal,
        }),
      });
      notify('Brand Kit saved.', 'success');
      await loadOverview();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save Brand Kit.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerate7DayPlan = async () => {
    setBusy(true);
    try {
      const res = await apiCall('/api/customer/growth-plan/generate', {
        method: 'POST',
        body: JSON.stringify({ workspaceId, days: 7, saveToCalendar: true }),
      });
      const sourceNote =
        res.generatedBy && res.generatedBy !== 'deterministic_blueprint'
          ? 'via live AI'
          : 'from a template, because AI was not available';
      notify(`Created ${res.savedCount ?? 0} ready-to-review posts ${sourceNote}.`, 'success');
      await loadOverview();
      setTab('calendar');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to generate growth plan.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchPlan = async (plan: PlanRow) => {
    const paidAlready = Boolean(overview?.subscription.canManageBilling && overview.subscription.status !== 'cancelled');
    if (paidAlready && !window.confirm(`Change to ${plan.name} at $${plan.monthlyPriceUsd}/month? Your saved card is charged the difference now.`)) {
      return;
    }
    setBusy(true);
    try {
      await openInNewTab(async () => {
        const res = await apiCall('/api/customer/upgrade-plan', {
          method: 'POST',
          body: JSON.stringify({ workspaceId, planSlug: plan.slug, billingCycle: 'monthly' }),
        });
        if (res.updated) notify(`You are now on ${plan.name}.`, 'success');
        return res.checkoutUrl ?? null;
      });
      await loadOverview();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not start the payment.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleManageBilling = async () => {
    setBusy(true);
    try {
      await openInNewTab(async () => {
        const res = await apiCall('/api/customer/billing-portal', { method: 'POST', body: JSON.stringify({ workspaceId }) });
        return res.url as string;
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not open billing.', 'error');
    } finally {
      setBusy(false);
    }
  };

  useEffect(
    () =>
      onReturnMessage((msg) => {
        if (msg.type !== 'billing') return;
        if (msg.result === 'success') notify('Payment received. Your plan updates in a few seconds.', 'success');
        void loadOverview();
      }),
    [loadOverview, notify],
  );

  const handleRepurposeContent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repurposeSource.trim()) return;
    setBusy(true);
    try {
      const res = await apiCall('/api/customer/repurpose', {
        method: 'POST',
        body: JSON.stringify({ workspaceId, sourceContent: repurposeSource.trim(), saveDrafts: true }),
      });
      setRepurposeResults(res.drafts ?? []);
      const sourceLabel = res.source === 'ai' ? 'via live AI' : 'from a template, because AI was not available';
      notify(`Created ${res.savedCount ?? res.drafts?.length ?? 0} channel-native drafts ${sourceLabel}.`, 'success');
      await loadOverview();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Repurposing failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateAds = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adOffer.trim()) return;
    setBusy(true);
    try {
      const res = await apiCall('/api/customer/ad-variations', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId,
          offer: adOffer.trim(),
          audience: adAudience.trim() || undefined,
          goal: adGoal,
        }),
      });
      setAdVariations(res.variations ?? []);
      const sourceLabel = res.source === 'ai' ? 'via live AI' : 'from a template, because AI was not available';
      notify(`Generated 3 A/B ad angles ${sourceLabel}.`, 'success');
      await loadOverview();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Ad generation failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAdDraft = async (ad: AdVariation) => {
    setBusy(true);
    try {
      await apiCall('/api/customer/posts/quick-create', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId,
          platform: 'Instagram',
          format: 'ad_copy',
          useAi: false, // keep the words that were shown
          caption: [ad.headline, ad.primaryText, ad.ctaLabel].filter(Boolean).join('\n\n'),
        }),
      });
      notify(`Saved "${ad.angle}" ad copy to your calendar.`, 'success');
      await loadOverview();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save ad draft.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const copyCaption = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify('Copied to clipboard.', 'success');
    } catch {
      notify('Copy blocked by browser permissions.', 'info');
    }
  };

  const inputCls =
    'w-full field px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500';
  const primaryBtnCls =
    'inline-flex items-center justify-center gap-2 btn-main disabled:opacity-60 px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer';
  const secondaryBtnCls =
    'inline-flex items-center justify-center gap-2 btn-quiet px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer';
  const cardCls =
    'panel p-5';

  const previewBrand: PreviewBrand = {
    name: overview?.brandKit.businessName || overview?.workspace.name || 'Your business',
    logoId: overview?.brandKit.logoId ?? null,
    color: overview?.brandKit.primaryColor || '#1c4b80',
    accountNames: {
      ...(overview?.linkedin.connected && overview.linkedin.displayName ? { linkedin: overview.linkedin.displayName } : {}),
      ...(overview?.meta.facebook?.live ? { facebook: overview.meta.facebook.displayName } : {}),
      ...(overview?.meta.instagram?.live ? { instagram: overview.meta.instagram.displayName } : {}),
    },
  };

  const avoid = parseVoice(overview?.brandKit.voiceProfile).avoid;

  const firstName = (user.displayName || user.email.split('@')[0]!).split(' ')[0]!;
  const newLeads = home?.newLeads ?? 0;

  const logoId = overview?.brandKit.logoId ?? null;
  const ownMark = <span className="portrait grid h-16 w-16 place-items-center">{agencyBrand ? <AgencyMark brand={agencyBrand} className="h-11 w-11" /> : <MultiverseLogo className="h-9 w-9" />}</span>;

  const renderSidebar = () => (
    <div data-area="settings" className="dark side relative flex flex-col h-full overflow-hidden">
      <button
        type="button"
        onClick={() => setMobileNavOpen(false)}
        aria-label="Close menu"
        className="lg:hidden absolute end-3 top-3 p-2 text-slate-300 hover:text-white"
      >
        <X className="h-4 w-4" />
      </button>
      <div className="px-4 pt-6 pb-2 flex flex-col items-center text-center">
        {logoId ? (
          <LogoPlate key={logoId} logoId={logoId} fallback={ownMark} className="portrait h-16 w-16" wideClassName="portrait portrait-wide h-16 w-44" />
        ) : (
          ownMark
        )}
        <p className="mt-3 max-w-full truncate text-base font-semibold text-white">Hi, {firstName}!</p>
        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-300">{agencyBrand ? <><AgencyMark brand={agencyBrand} className="h-5 w-5 !rounded-md !text-[10px]" /> {agencyBrand.name}</> : <>{logoId && <MultiverseLogo className="h-4 w-4" />} Growth Studio</>}</p>
        {overview && !logoId && may('settings') && (
          <button type="button" onClick={() => { setTab('brand'); setMobileNavOpen(false); }} className="mt-1 min-h-9 cursor-pointer px-2 text-xs font-semibold text-white underline underline-offset-2">Add your logo</button>
        )}
      </div>

      <CustomerMenu
        tab={tab}
        ready={home?.ready ?? {}}
        newLeads={home?.newLeads ?? 0}
        urgent={home?.inbox?.urgent ?? 0}
        newAnswers={newAnswers}
        hidden={hidden}
        onSelect={(next) => {
          setTab(next);
          setMobileNavOpen(false);
        }}
      />

      <div className="p-3 space-y-3">
        {workspaces.length > 1 && (
          <select aria-label="Workspace" value={workspaceId} onChange={(e) => onSwitchWorkspace(e.target.value)} className={inputCls}>
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {workspaces.some((x) => x.agencyId === w.id) ? `★ ${w.name}` : w.name}
              </option>
            ))}
          </select>
        )}
        {overview && (
          <div className="side-card p-3.5 text-xs text-slate-200 space-y-2">
            <div className="flex items-center gap-2.5">
              <Icon3d name="crown" className="h-9 w-9" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">{overview.subscription.plan.name} plan</p>
                <p className="tabular-nums">{overview.quotas.posts.used} of {overview.quotas.posts.limit} posts used</p>
              </div>
            </div>
            <div className="groove">
              <div className="tube bg-[#5cc8c8] transition-all" style={{ width: `${overview.quotas.posts.pct}%` }} />
            </div>
          </div>
        )}

        {onBackToOwner && (
          <button
            type="button"
            onClick={onBackToOwner}
            className="w-full inline-flex items-center justify-center gap-2 btn-quiet px-3 py-2 text-xs font-semibold cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Owner Console
          </button>
        )}

        <div className="flex items-center justify-between pt-1">
          <span className="ps-1 text-xs text-slate-300 truncate max-w-[140px]">
            {user.displayName || user.email}
          </span>
          <div className="flex items-center gap-1">
            <LanguagePicker unsaved={Boolean(postDraft.caption.trim() || postDraft.idea.trim())} className="text-slate-300" />
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Sign out"
              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div data-area={areaOf(tab)} className="portal min-h-screen flex text-slate-900 dark:text-slate-100">
      <aside className="hidden lg:block w-64 2xl:w-72 shrink-0 sticky top-0 h-screen p-3 pe-0">{renderSidebar()}</aside>

      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileNavOpen(false)} />
          <aside className="relative w-72 max-w-[86vw] h-full z-10 p-3">{renderSidebar()}</aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="px-4 sm:px-8 pt-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open menu"
              className="lg:hidden btn-quiet grid h-10 w-10 place-items-center"
            >
              <Menu className="h-4 w-4" />
            </button>
            <AreaTile tab={tab} className="hidden sm:inline-flex h-9 w-9" />
            {logoId && <span className="lg:hidden"><LogoPlate key={logoId} logoId={logoId} fallback={null} className="h-9 w-9 rounded-xl" wideClassName="h-9 w-20 rounded-xl" /></span>}
            <div className="text-sm font-medium text-slate-500 dark:text-slate-400 truncate">
              <span className="text-slate-900 dark:text-white font-semibold">
                {overview?.brandKit.businessName || overview?.workspace.name || 'Your Brand'}
              </span>
              <span className="mx-2 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="hidden sm:inline">{tabLabel(tab)}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {newLeads > 0 && (
              <button type="button" data-area="customers" onClick={() => setTab('leads')} aria-label={`${newLeads} new ${newLeads === 1 ? 'lead' : 'leads'}: open the inbox`} className="btn-quiet relative grid h-10 w-10 shrink-0 place-items-center cursor-pointer">
                <Icon3d name="bell" className="h-6 w-6" />
                <span className="absolute -end-1 -top-1 min-w-5 rounded-full bg-red-600 px-1 text-xs font-semibold leading-5 text-white tabular-nums">{newLeads > 99 ? '99+' : newLeads}</span>
              </button>
            )}
            <button type="button" onClick={() => void loadOverview()} className={`${secondaryBtnCls} max-sm:hidden`} aria-label="Refresh">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            {may('content') && (
              <button type="button" onClick={() => setTab('studio')} className={primaryBtnCls}>
                <Plus className="h-4 w-4" />
                New Post
              </button>
            )}
          </div>
        </header>

        <nav aria-label="Main areas" className="dark side dock fixed inset-x-3 z-20 grid grid-cols-5 p-1.5 lg:hidden">
          {(business ? DOCK : DOCK_WITHOUT_BUSINESS).map(([id, icon, label]) => {
            const on = tab !== 'help' && areaOf(tab) === areaOf(id);
            return (
              <button key={id} type="button" aria-current={on ? 'page' : undefined} onClick={() => { setTab(id); window.scrollTo({ top: 0 }); }} className={`relative flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-2xl text-xs font-semibold cursor-pointer ${on ? 'seg-on' : 'text-slate-200'}`}>
                <Icon3d name={icon} className="h-7 w-7" />
                {label}
                {id === 'leads' && newLeads > 0 && <span className="absolute left-1/2 ms-2 top-1 h-3 w-3 rounded-full bg-red-600 ring-2 ring-white/70"><span className="sr-only">{newLeads} new</span></span>}
              </button>
            );
          })}
        </nav>
        <main className={`flex-1 px-4 py-4 pb-32 sm:px-8 sm:py-6 sm:pb-32 lg:pb-10 ${tab === 'today' ? 'max-w-[110rem]' : 'max-w-[90rem]'} w-full mx-auto space-y-6`}>
          {onBackToOwner && overview && (
            <p role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/50 bg-amber-100 px-4 py-3 text-sm text-amber-950 dark:bg-amber-950/60 dark:text-amber-100">
              <span className="min-w-0 break-words">You are looking at <strong>{overview.workspace.name}</strong>. {role === 'viewer' ? 'You can look, but not change anything. The customer’s history shows that support was here.' : 'This business is yours, so changes are real.'}</span>
              <button type="button" onClick={onBackToOwner} className="min-h-10 cursor-pointer font-semibold underline underline-offset-2">Back to my dashboard</button>
            </p>
          )}
          {newAnswers > 0 && tab !== 'help' && (
            <p role="status" className="panel flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
              <span>You have an answer from support.</span>
              <button type="button" onClick={() => setTab('help')} className={`${secondaryBtnCls} min-h-10`}>Read it</button>
            </p>
          )}
          {/* Help must work even when the rest does not load. */}
          {tab === 'help' ? (
            <HelpWorkspace workspaceId={workspaceId} email={user.email} preview={preview} apiCall={apiCall} onSeen={loadAnswers} />
          ) : loading && !overview ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[0, 1, 2, 3].map((k) => (
                <div key={k} className="h-28 panel animate-pulse" />
              ))}
            </div>
          ) : !overview ? (
            <div className={cardCls}>
              <p className="text-sm text-slate-600 dark:text-slate-400">Could not load your Growth Studio data.</p>
              <button type="button" onClick={() => void loadOverview()} className={`${primaryBtnCls} mt-3`}>
                Retry
              </button>
            </div>
          ) : (
            <fieldset disabled={WRITE_ONLY_TABS.includes(tab) && !may(TAB_PERMISSION[tab]!)} className="min-w-0 space-y-6">
              {tab === 'today' && (
                <HomeWorkspace
                  key={workspaceId}
                  workspaceId={workspaceId}
                  role={role}
                  businessName={overview.brandKit.businessName || overview.workspace.name}
                  firstName={firstName}
                  home={home}
                  error={homeError}
                  checklist={overview.checklist}
                  hasPosts={overview.posts.length > 0}
                  planBusy={busy}
                  apiCall={apiCall}
                  notify={notify}
                  brandKit={overview.brandKit}
                  social={overview}
                  liveRefreshTick={liveRefreshTick}
                  onReload={loadHome}
                  onRefresh={loadOverview}
                  onCopy={copyCaption}
                  onGeneratePlan={() => void handleGenerate7DayPlan()}
                  onOpenSection={setTab}
                />
              )}

              {/* TAB 2: Brand Kit & 3-Minute Website Auto-Onboarding */}
              {tab === 'brand' && (
                <div className="space-y-5">
                  <div>
                    <h1 className="font-display text-2xl font-bold tracking-tight">Brand Kit & 3-Minute Setup</h1>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                      Paste your website once so every AI post, ad hook, and calendar matches your real voice and offer.
                    </p>
                  </div>

                  <div className={cardCls}>
                    <label htmlFor="bk-url" className="block text-sm font-semibold mb-2">
                      Quick fill from website
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <input
                        id="bk-url"
                        type="url"
                        value={bkUrl}
                        onChange={(e) => setBkUrl(e.target.value)}
                        placeholder="https://yourbusiness.com"
                        className={inputCls}
                      />
                      <button type="button" disabled={busy} onClick={() => void handleScanWebsite()} className={primaryBtnCls}>
                        <Globe className="h-4 w-4" />
                        {busy ? 'Scanning…' : 'Scan Website'}
                      </button>
                    </div>
                  </div>

                  <BrandWatch {...{ workspaceId, liveRefreshTick, apiCall, notify }} mayManage={roleCan(role, 'settings')} mayWrite={roleCan(role, 'content')} onChanged={loadOverview} />

                  <BrandLook
                    workspaceId={workspaceId}
                    brandName={overview.brandKit.businessName || overview.workspace.name}
                    look={{ logoId: overview.brandKit.logoId, primaryColor: overview.brandKit.primaryColor, secondaryColor: overview.brandKit.secondaryColor }}
                    apiCall={apiCall}
                    notify={notify}
                    onSaved={loadOverview}
                  />

                  <form onSubmit={handleSaveBrandKit} className={`${cardCls} space-y-4`}>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">Business name</label>
                        <input value={bkName} onChange={(e) => setBkName(e.target.value)} required className={inputCls} />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">Industry</label>
                        <input value={bkIndustry} onChange={(e) => setBkIndustry(e.target.value)} placeholder="e.g. Beauty, SaaS, Fitness" className={inputCls} />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">Ideal customer audience</label>
                        <textarea rows={2} value={bkAudience} onChange={(e) => setBkAudience(e.target.value)} className={inputCls} placeholder="Who buys from you and what frustrates them?" />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">Main offer / CTA</label>
                        <textarea rows={2} value={bkOffer} onChange={(e) => setBkOffer(e.target.value)} className={inputCls} placeholder="Free audit, starter bundle, book a demo..." />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">Brand voice</label>
                        <input value={bkVoice} onChange={(e) => setBkVoice(e.target.value)} className={inputCls} />
                      </div>
                      <div>
                        <label htmlFor="bk-language" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">Language AI writes in</label>
                        <select id="bk-language" value={bkLanguage} onChange={(e) => setBkLanguage(e.target.value)} className={inputCls}>
                          {CONTENT_LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">Weekly post goal</label>
                        <input type="number" min={1} max={35} value={bkWeeklyGoal} onChange={(e) => setBkWeeklyGoal(Number(e.target.value) || 5)} className={inputCls} />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">Content pillars (comma-separated)</label>
                        <input value={bkPillars} onChange={(e) => setBkPillars(e.target.value)} className={inputCls} />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">Preferred platforms (comma-separated)</label>
                        <input value={bkPlatforms} onChange={(e) => setBkPlatforms(e.target.value)} className={inputCls} />
                      </div>
                    </div>

                    <details className="rounded-xl border border-slate-300 p-4 dark:border-slate-700" open={bkPersonal.personas.length > 0 || Boolean(bkPersonal.dos || bkPersonal.avoid)}>
                      <summary className="cursor-pointer text-sm font-semibold">AI voice: words, rules, examples and typical customers</summary>
                      <div className="pt-4"><VoiceForm draft={bkPersonal} onChange={setBkPersonal} /></div>
                    </details>

                    <div className="flex flex-wrap gap-3 pt-2">
                      <button type="submit" disabled={busy} className={primaryBtnCls}>
                        {busy ? 'Saving…' : 'Save Brand Kit'}
                      </button>
                      <button type="button" disabled={busy} onClick={() => void handleGenerate7DayPlan()} className={secondaryBtnCls}>
                        Save & Build 7-Day Plan
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* TAB 3: AI Post & Ad Studio */}
              {tab === 'studio' && (
                <div className="space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                    <div>
                      <h1 className="font-display text-2xl font-bold tracking-tight">AI Post &amp; Ad Studio</h1>
                      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                        Write a post and see how it will look, turn one idea into five posts, or compare ads.
                      </p>
                    </div>
                    <div className="inline-flex max-w-full flex-wrap items-center gap-1 p-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 lg:shrink-0">
                      <button
                        type="button"
                        onClick={() => setStudioMode('quick')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                          studioMode === 'quick' ? 'seg-on' : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <PenTool className="h-3.5 w-3.5" />
                        Quick Post
                      </button>
                      <button
                        type="button"
                        onClick={() => setStudioMode('repurpose')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                          studioMode === 'repurpose' ? 'seg-on' : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <Repeat2 className="h-3.5 w-3.5" />
                        1-to-5 Repurpose
                      </button>
                      <button
                        type="button"
                        onClick={() => setStudioMode('ads')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                          studioMode === 'ads' ? 'seg-on' : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <Target className="h-3.5 w-3.5" />
                        A/B Ad Angles
                      </button>
                    </div>
                  </div>

                  {studioMode === 'quick' && (
                    <PostComposer
                      links={overview.links}
                      workspaceId={workspaceId}
                      brand={previewBrand}
                      language={overview.brandKit.contentLanguage}
                      avoid={avoid}
                      mayDesign={may('design')}
                      draft={postDraft}
                      setDraft={setPostDraft}
                      creditsLeft={overview.quotas.aiCredits.remaining}
                      postsLeft={overview.quotas.posts.remaining}
                      planBusy={busy}
                      apiCall={apiCall}
                      notify={notify}
                      onRefresh={loadOverview}
                      onGeneratePlan={() => void handleGenerate7DayPlan()}
                      onOpenCalendar={() => setTab('calendar')}
                    />
                  )}

                  {studioMode === 'repurpose' && (
                    <div className="space-y-4">
                      <form onSubmit={handleRepurposeContent} className={`${cardCls} space-y-3`}>
                        <label className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                          Paste one article snippet, video idea, email, or promo offer
                        </label>
                        <textarea
                          rows={4}
                          required
                          value={repurposeSource}
                          onChange={(e) => setRepurposeSource(e.target.value)}
                          placeholder="e.g. Most clinics lose 30% of repeat bookings because they stop following up after visit #1. A simple 3-message SMS reminder brings clients back within 14 days."
                          className={inputCls}
                        />
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            Creates 5 channel-native drafts (Instagram, LinkedIn, TikTok, X, Facebook) and adds them to your Content Calendar.
                          </span>
                          <button type="submit" disabled={busy} className={primaryBtnCls}>
                            <Repeat2 className="h-4 w-4" />
                            {busy ? 'Repurposing…' : 'Repurpose to 5 Channels'}
                          </button>
                        </div>
                      </form>

                      {repurposeResults.length > 0 && (
                        <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4">
                          {repurposeResults.map((d, idx) => (
                            <div key={`${d.platform}-${idx}`} className={`${cardCls} space-y-2`}>
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-semibold">{d.platform} · <span className="font-normal text-slate-500">{d.format}</span></span>
                                <div className="flex items-center gap-3">
                                  {canCheckWriting(d.caption) && <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">Writing check {d.score.score}/100</span>}
                                  <button
                                    type="button"
                                    onClick={() => void copyCaption(`${d.caption}\n\n${d.hashtags}`)}
                                    className="inline-flex items-center gap-1 text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
                                  >
                                    <Copy className="h-3.5 w-3.5" />
                                    Copy
                                  </button>
                                </div>
                              </div>
                              <PostPreview auto={goesOutAlone(overview.links, d.platform)} platform={d.platform} brand={previewBrand} caption={d.caption} hashtags={d.hashtags} imageId={null} />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {studioMode === 'ads' && (
                    <div className="space-y-4">
                      <form onSubmit={handleGenerateAds} className={`${cardCls} space-y-4`}>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">Offer or product</label>
                            <input
                              required
                              value={adOffer}
                              onChange={(e) => setAdOffer(e.target.value)}
                              placeholder="20% off starter bundle"
                              className={inputCls}
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">Target audience</label>
                            <input
                              value={adAudience}
                              onChange={(e) => setAdAudience(e.target.value)}
                              placeholder={overview.brandKit.targetAudience || 'Busy professionals aged 25-45'}
                              className={inputCls}
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">Campaign goal</label>
                            <select value={adGoal} onChange={(e) => setAdGoal(e.target.value as typeof adGoal)} className={inputCls}>
                              <option value="Leads">Leads</option>
                              <option value="Sales">Sales</option>
                              <option value="Bookings">Bookings</option>
                              <option value="Traffic">Traffic</option>
                            </select>
                          </div>
                        </div>
                        <div className="flex justify-end">
                          <button type="submit" disabled={busy} className={primaryBtnCls}>
                            <Target className="h-4 w-4" />
                            {busy ? 'Generating…' : 'Build 3 Ad Angles'}
                          </button>
                        </div>
                      </form>

                      {adVariations.length > 0 && (
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                          {adVariations.map((ad, idx) => (
                            <div key={`${ad.angle}-${idx}`} className={`${cardCls} flex flex-col justify-between space-y-3`}>
                              <div className="space-y-2">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="font-semibold text-orange-600 dark:text-orange-400">{ad.angle}</span>
                                  {canCheckWriting(ad.primaryText) && <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">Writing check {ad.score.score}/100</span>}
                                </div>
                                <h3 className="font-display text-base font-bold leading-snug">{ad.headline}</h3>
                                <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap">{ad.primaryText}</p>
                                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1">
                                  <div><strong>CTA button:</strong> {ad.ctaLabel}</div>
                                  <div><strong>Visual brief:</strong> {ad.visualBrief}</div>
                                </div>
                              </div>
                              <div className="flex gap-2 pt-2">
                                <button
                                  type="button"
                                  onClick={() => void copyCaption(`${ad.headline}\n\n${ad.primaryText}\nCTA: ${ad.ctaLabel}`)}
                                  className={`flex-1 ${secondaryBtnCls}`}
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                  Copy
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleSaveAdDraft(ad)}
                                  className={`flex-1 ${primaryBtnCls}`}
                                >
                                  Save Draft
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div className={cardCls}>
                    <h2 className="font-display text-lg font-semibold mb-3">Recent creations</h2>
                    {overview.posts.length === 0 ? (
                      <p className="text-sm text-slate-500 dark:text-slate-400">No posts created yet.</p>
                    ) : (
                      <div className="divide-y divide-slate-200 dark:divide-slate-800">
                        {overview.posts.slice(0, 6).map((p) => {
                          const s = scoreConversionCopy(p.caption, p.platform);
                          return (
                            <div key={p.id} className="py-3.5 space-y-1.5">
                              <div className="flex items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
                                <span>{p.platform} · {scheduleText(p.scheduledFor) || 'Unscheduled'} · {p.status}{canCheckWriting(p.caption) && <> · <span className="font-mono tabular-nums">Writing check {s.score}/100</span></>}</span>
                                <button
                                  type="button"
                                  onClick={() => void copyCaption(`${p.caption}\n\n${p.hashtags}`)}
                                  className="inline-flex items-center gap-1 text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                  Copy
                                </button>
                              </div>
                              <p className="text-sm whitespace-pre-wrap">{p.caption}</p>
                              {p.hashtags && <p className="text-xs text-slate-500 dark:text-slate-400">{p.hashtags}</p>}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3B: Pictures, graphics and video scripts */}
              {tab === 'creative' && (
                <CreativeStudioWorkspace
                  start={studioStart}
                  workspaceId={workspaceId}
                  role={role}
                  liveRefreshTick={liveRefreshTick}
                  brandName={overview.brandKit.businessName || overview.workspace.name}
                  look={overview.brandKit}
                  apiCall={apiCall}
                  notify={notify}
                  onRefresh={loadOverview}
                  onCopy={copyCaption}
                  onOpenSection={setTab}
                  onUseInPost={(videoId) => {
                    // A text that was already started stays. LinkedIn is where the video can go out from here.
                    setPostDraft((d) => ({ ...d, platform: d.caption.trim() || d.idea.trim() ? d.platform : 'LinkedIn', videoId, imageId: null }));
                    setStudioMode('quick');
                    setTab('studio');
                  }}
                />
              )}

              {TAB_PERMISSION[tab] && !may(TAB_PERMISSION[tab]) && (
                <p role="note" className="rounded-xl border border-slate-300 dark:border-slate-700 p-3 text-sm">
                  Your role is {ROLE_LABEL[role]}. You can look at this page, but you cannot make changes here.
                </p>
              )}

              {overview.subscription.blockedReason && tab !== 'billing' && (
                <div role="alert" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
                  <span>{overview.subscription.blockedReason}</span>
                  <button type="button" onClick={() => setTab('billing')} className={primaryBtnCls}>
                    See plans
                  </button>
                </div>
              )}

              {/* TAB 4: Content Calendar (Month Grid + Inline Edit + Bulk Approve + CSV) */}
              {tab === 'calendar' && (
                <div className="space-y-5">
                  {may('settings') && (
                    <SocialConnections workspaceId={workspaceId} social={overview} apiCall={apiCall} notify={notify} onRefresh={loadOverview} />
                  )}
                  <CalendarWorkspace
                    workspaceId={workspaceId}
                    brand={previewBrand}
                    posts={overview.posts}
                    avoid={avoid}
                    links={overview.links}
                    role={role}
                    apiCall={apiCall}
                    notify={notify}
                    onRefresh={loadOverview}
                    onCopy={copyCaption}
                  />
                </div>
              )}

              {/* TAB 5: Leads Inbox (Public Capture + Pipeline + AI Follow-Up + Won-to-ROI) */}
              {tab === 'leads' && (
                <LeadsWorkspace
                  workspaceId={workspaceId}
                  brandName={overview.brandKit.businessName || overview.workspace.name}
                  canEdit={may('leads')}
                  liveRefreshTick={liveRefreshTick}
                  apiCall={apiCall}
                  notify={notify}
                  onRefresh={loadOverview}
                  onCopy={copyCaption}
                />
              )}

              {/* TAB 6: Campaigns & ROI Profit Center */}
              {tab === 'clients' && <AgencyClients workspaceId={workspaceId} role={role} linkBase={linkBase} liveRefreshTick={liveRefreshTick} apiCall={apiCall} notify={notify} onCopy={copyCaption} onOpenClient={onSwitchWorkspace} />}
              {tab === 'crosspost' && <AgencyPosts workspaceId={workspaceId} liveRefreshTick={liveRefreshTick} postsLeft={overview.quotas.posts.remaining} creditsLeft={overview.quotas.aiCredits.remaining} apiCall={apiCall} notify={notify} onRefresh={loadOverview} onOpenClient={onSwitchWorkspace} />}
              {tab === 'agencybrand' && <AgencyBrand workspaceId={workspaceId} apiCall={apiCall} notify={notify} onCopy={copyCaption} onSaved={onBrandChanged} />}
              {tab === 'experiments' && <PageTestsWorkspace workspaceId={workspaceId} role={role} liveRefreshTick={liveRefreshTick} apiCall={apiCall} notify={notify} onOpenSection={setTab} />}
              {tab === 'pages' && (
                <LandingPagesWorkspace
                  workspaceId={workspaceId}
                  role={role}
                  liveRefreshTick={liveRefreshTick}
                  apiCall={apiCall}
                  notify={notify}
                  onCopy={copyCaption}
                  onOpenSection={setTab}
                />
              )}

              {tab === 'email' && <EmailWorkspace workspaceId={workspaceId} role={role} liveRefreshTick={liveRefreshTick} apiCall={apiCall} notify={notify} onOpenSection={setTab} />}

              {tab === 'loyalty' && <LoyaltyWorkspace workspaceId={workspaceId} role={role} liveRefreshTick={liveRefreshTick} apiCall={apiCall} notify={notify} onCopy={copyCaption} onOpenSection={setTab} />}

              {tab === 'reviews' && <ReviewsWorkspace workspaceId={workspaceId} role={role} liveRefreshTick={liveRefreshTick} apiCall={apiCall} notify={notify} onCopy={copyCaption} onOpenSection={setTab} />}

              {tab === 'autopilot' && (
                <AutopilotWorkspace
                  workspaceId={workspaceId}
                  role={role}
                  language={overview.brandKit.contentLanguage}
                  networks={overview.brandKit.preferredPlatforms}
                  creditsLeft={overview.quotas.aiCredits.remaining}
                  liveRefreshTick={liveRefreshTick}
                  apiCall={apiCall}
                  notify={notify}
                  onRefresh={loadOverview}
                  onOpenSection={setTab}
                  onOpenStudio={(start) => {
                    setStudioStart(start);
                    setTab('creative');
                  }}
                />
              )}
              {tab === 'inbox' && <InboxWorkspace workspaceId={workspaceId} role={role} liveRefreshTick={liveRefreshTick} apiCall={apiCall} notify={notify} onCopy={copyCaption} onOpenSection={setTab} />}
              {tab === 'competitors' && <CompetitorsWorkspace workspaceId={workspaceId} role={role} liveRefreshTick={liveRefreshTick} apiCall={apiCall} notify={notify} onOpenSection={setTab} />}

              {tab === 'seo' && <SeoWorkspace workspaceId={workspaceId} role={role} liveRefreshTick={liveRefreshTick} apiCall={apiCall} notify={notify} onOpenSection={setTab} />}

              {tab === 'shop' && <ShopWorkspace workspaceId={workspaceId} role={role} liveRefreshTick={liveRefreshTick} apiCall={apiCall} notify={notify} onOpenSection={setTab} />}

              {tab === 'journey' && (
                <JourneyWorkspace workspaceId={workspaceId} role={role} leads={overview.leads} liveRefreshTick={liveRefreshTick} apiCall={apiCall} notify={notify} onOpenSection={setTab} />
              )}

              {tab === 'roi' && (
                <RoiAnalyticsWorkspace
                  workspaceId={workspaceId}
                  brandName={overview.brandKit.businessName || overview.workspace.name}
                  campaigns={overview.campaigns}
                  roi={overview.roi}
                  apiCall={apiCall}
                  notify={notify}
                  onRefresh={loadOverview}
                  onCopy={copyCaption}
                />
              )}

              {tab === 'whatif' && <WhatIfWorkspace workspaceId={workspaceId} role={role} liveRefreshTick={liveRefreshTick} apiCall={apiCall} notify={notify} onOpenSection={setTab} />}
              {tab === 'forecast' && <ForecastWorkspace workspaceId={workspaceId} role={role} liveRefreshTick={liveRefreshTick} apiCall={apiCall} notify={notify} onOpenSection={setTab} />}
              {/* Business Health and Opportunity Radar */}
              {tab === 'health' && (
                <HealthRadarWorkspace workspaceId={workspaceId} liveRefreshTick={liveRefreshTick} apiCall={apiCall} notify={notify} onOpenSection={setTab} />
              )}

              {/* Business Review: goals, actual results, actions, monthly summary */}
              {tab === 'review' && (
                <BusinessReviewWorkspace
                  workspaceId={workspaceId}
                  leads={overview.leads}
                  liveRefreshTick={liveRefreshTick}
                  apiCall={apiCall}
                  notify={notify}
                  onOpenSection={setTab}
                />
              )}

              {/* TAB 6B: Team & Client Approvals */}
              {tab === 'team' && (
                <TeamWorkspace
                  workspaceId={workspaceId}
                  linkBase={linkBase}
                  hasClients={workspaces.some((w) => w.agencyId === workspaceId)}
                  role={role}
                  liveRefreshTick={liveRefreshTick}
                  apiCall={apiCall}
                  notify={notify}
                  onCopy={copyCaption}
                />
              )}

              {/* TAB 7: Plan & Usage */}
              {tab === 'billing' && (
                <div className="space-y-6">
                  <div>
                    <h1 className="font-display text-2xl font-bold tracking-tight">Plan & Usage</h1>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                      Current plan: {overview.subscription.plan.name} · Status: {overview.subscription.status} · Billing cycle: {overview.subscription.billingCycle}
                    </p>
                  </div>

                  <UsagePanel workspaceId={workspaceId} liveRefreshTick={liveRefreshTick} apiCall={apiCall} />

                  <h2 className="font-display text-base font-semibold">Plans</h2>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {overview.plans.map((plan) => {
                      // A trial is not a purchase, so the trial's own plan can still be bought.
                      const isCurrent = plan.id === overview.subscription.plan.id && overview.subscription.status === 'active';
                      return (
                        <div
                          key={plan.id}
                          className={`${cardCls} flex flex-col justify-between ${isCurrent ? 'border-orange-500' : ''}`}
                        >
                          <div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">{plan.audienceLabel}</div>
                            <h2 className="mt-1 font-display text-xl font-bold">{plan.name}</h2>
                            <div className="mt-3 font-mono text-3xl font-bold tabular-nums">
                              ${plan.monthlyPriceUsd}
                              <span className="text-sm font-normal text-slate-500">/mo</span>
                            </div>
                            <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs text-slate-600 dark:text-slate-300">
                              <div className="flex justify-between">
                                <span>Monthly posts</span>
                                <span className="font-mono tabular-nums font-semibold">{plan.maxPostsPerMonth}</span>
                              </div>
                              <div className="flex justify-between">
                                <span>AI credits</span>
                                <span className="font-mono tabular-nums font-semibold">{plan.maxAiCreditsPerMonth.toLocaleString()}</span>
                              </div>
                              <div className="flex justify-between">
                                <span>Team seats, with the owner</span>
                                <span className="font-mono tabular-nums font-semibold">{plan.maxTeamSeats}</span>
                              </div>
                              <div className="flex justify-between">
                                <span>Agency clients</span>
                                <span className="font-mono tabular-nums font-semibold">{plan.maxClients}</span>
                              </div>
                              <div className="flex justify-between">
                                <span>Marketing emails / mo</span>
                                <span className="font-mono tabular-nums font-semibold">{plan.maxEmailsPerMonth.toLocaleString()}</span>
                              </div>
                            </div>
                            <ul className="mt-4 space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
                              {plan.features.map((f) => (
                                <li key={f} className="flex items-start gap-2">
                                  <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" />
                                  <span>{f}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                          <button
                            type="button"
                            disabled={isCurrent || busy || !may('billing') || !overview.subscription.canPay}
                            onClick={() => void handleSwitchPlan(plan)}
                            className={`mt-5 w-full ${isCurrent ? secondaryBtnCls : primaryBtnCls}`}
                          >
                            {isCurrent ? 'Current Plan' : `Choose ${plan.name}`}
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {!overview.subscription.canPay && <p role="note" className="text-sm">Card payments are not open yet, so you cannot change your plan here. Please use Help &amp; contact.</p>}
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                    <span>{may('billing') ? 'Payments open in a new tab on Stripe. Your plan changes once the payment is confirmed.' : 'Only the workspace owner can change the plan.'}</span>
                    {may('billing') && overview.subscription.canManageBilling && (
                      <button type="button" disabled={busy} onClick={() => void handleManageBilling()} className={secondaryBtnCls}>
                        Manage card, invoices or cancel
                      </button>
                    )}
                  </div>
                  <LegalLinks className="text-sm" />
                </div>
              )}
            </fieldset>
          )}
          {/* A person's own account: shown even if the workspace did not load, never in the owner's preview. */}
          {tab === 'billing' && !onBackToOwner && <DeleteAccount apiCall={apiCall} />}
        </main>
      </div>
    </div>
  );
}
