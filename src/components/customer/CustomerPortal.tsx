import React, { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Palette,
  Gift,
  Search,
  Binoculars,
  ShoppingCart,
  Star,
  Mail,
  PanelsTopLeft,
  Route,
  PenTool,
  Calculator,
  Calendar,
  ClipboardList,
  FlaskConical,
  HeartPulse,
  Users,
  TrendingUp,
  CreditCard,
  Sun,
  Moon,
  LogOut,
  ArrowLeft,
  Check,
  RefreshCw,
  Globe,
  Plus,
  Send,
  Copy,
  Menu,
  X,
  Trash2,
  Link2,
  Repeat2,
  Target,
  Telescope,
  Layers,
  ShieldCheck,
} from 'lucide-react';
import { onReturnMessage, openInNewTab } from '../../lib/returnChannel.ts';
import { roleCan, type CustomerPermission, type CustomerRole } from '../../config/customerRoles.ts';
import { UsagePanel } from './UsagePanel.tsx';
import { EmailWorkspace } from './EmailWorkspace.tsx';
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
import { LinkedInConnection, type LinkedInStatus } from './LinkedInConnection.tsx';
import { MultiverseLogo } from '../MultiverseBranding.tsx';
import { scoreConversionCopy, type AdVariation, type RepurposedDraft, type UtmBuildResult } from '../../utils/marketingGrowthKit.ts';
import { CalendarWorkspace } from './CalendarWorkspace.tsx';
import { LeadsWorkspace } from './LeadsWorkspace.tsx';
import { RoiAnalyticsWorkspace } from './RoiAnalyticsWorkspace.tsx';
import { BrandLook } from './BrandLook.tsx';
import { CreativeStudioWorkspace } from './CreativeStudioWorkspace.tsx';
import { PageTestsWorkspace } from './PageTestsWorkspace.tsx';
import { PicturePicker } from './PicturePicker.tsx';
import { TeamWorkspace } from './TeamWorkspace.tsx';

type CustomerTab = 'today' | 'brand' | 'studio' | 'creative' | 'calendar' | 'pages' | 'experiments' | 'email' | 'loyalty' | 'reviews' | 'shop' | 'seo' | 'competitors' | 'leads' | 'journey' | 'roi' | 'forecast' | 'whatif' | 'health' | 'review' | 'team' | 'billing';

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
  features: string[];
}

interface CustomerOverview {
  role: CustomerRole;
  workspace: { id: string; name: string; industry: string; currency: string; type: string };
  subscription: { id: string; status: string; billingCycle: string; currentPeriodEnd: string; plan: PlanRow; canManageBilling: boolean; blockedReason: string | null };
  linkedin: LinkedInStatus;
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
    createdAt: string;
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

const NAV_ITEMS: ReadonlyArray<{ id: CustomerTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'today', label: "Today's Growth", icon: LayoutDashboard },
  { id: 'brand', label: 'Brand Kit', icon: Palette },
  { id: 'studio', label: 'Post & Ad Studio', icon: PenTool },
  { id: 'creative', label: 'Brand & Creative Studio', icon: Layers },
  { id: 'calendar', label: 'Content Calendar', icon: Calendar },
  { id: 'pages', label: 'Landing Pages', icon: PanelsTopLeft },
  { id: 'experiments', label: 'Page Tests', icon: FlaskConical },
  { id: 'seo', label: 'Search Engines', icon: Search },
  { id: 'competitors', label: 'Competitors', icon: Binoculars },
  { id: 'email', label: 'Email Marketing', icon: Mail },
  { id: 'leads', label: 'Leads Inbox', icon: Users },
  { id: 'shop', label: 'Online Shop', icon: ShoppingCart },
  { id: 'loyalty', label: 'Loyalty', icon: Gift },
  { id: 'reviews', label: 'Reviews', icon: Star },
  { id: 'journey', label: 'Sources & Journeys', icon: Route },
  { id: 'roi', label: 'Campaigns & ROI', icon: TrendingUp },
  { id: 'forecast', label: 'Forecast', icon: Telescope },
  { id: 'whatif', label: 'What If', icon: Calculator },
  { id: 'health', label: 'Health & Opportunities', icon: HeartPulse },
  { id: 'review', label: 'Business Review', icon: ClipboardList },
  { id: 'team', label: 'Team & Approvals', icon: ShieldCheck },
  { id: 'billing', label: 'Plan & Usage', icon: CreditCard },
];

/** What someone needs to change things on a page. Pages without an entry hide their own buttons. */
const TAB_PERMISSION: Partial<Record<CustomerTab, CustomerPermission>> = {
  brand: 'settings',
  studio: 'content',
  creative: 'content',
  calendar: 'content',
  pages: 'content',
  leads: 'leads',
  roi: 'results',
  health: 'results',
  review: 'results',
};

/** Pages that are only forms: everything on them is switched off without permission. */
const WRITE_ONLY_TABS: readonly CustomerTab[] = ['brand', 'studio'];

const fmtMoney = (n: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(
    Number.isFinite(n) ? n : 0,
  );

interface CustomerPortalProps {
  workspaceId: string;
  /** Every workspace this person belongs to. */
  workspaces: Array<{ id: string; name: string }>;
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
  const [tab, setTab] = useState<CustomerTab>('today');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [overview, setOverview] = useState<CustomerOverview | null>(null);
  const role: CustomerRole = overview?.role ?? 'viewer';
  const may = (permission: CustomerPermission) => roleCan(role, permission);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Brand Kit form state
  const [bkName, setBkName] = useState('');
  const [bkUrl, setBkUrl] = useState('');
  const [bkIndustry, setBkIndustry] = useState('');
  const [bkAudience, setBkAudience] = useState('');
  const [bkVoice, setBkVoice] = useState('');
  const [bkOffer, setBkOffer] = useState('');
  const [bkPillars, setBkPillars] = useState('');
  const [bkPlatforms, setBkPlatforms] = useState('Instagram, LinkedIn, TikTok');
  const [bkWeeklyGoal, setBkWeeklyGoal] = useState(5);

  // Post Studio state
  const [studioMode, setStudioMode] = useState<'quick' | 'repurpose' | 'ads'>('quick');
  const [postPlatform, setPostPlatform] = useState('Instagram');
  const [postFormat, setPostFormat] = useState('post');
  const [postTopic, setPostTopic] = useState('');
  const [postImageId, setPostImageId] = useState<string | null>(null);
  const [postDate, setPostDate] = useState('');

  // 1-to-5 Repurposer state
  const [repurposeSource, setRepurposeSource] = useState('');
  const [repurposeResults, setRepurposeResults] = useState<RepurposedDraft[]>([]);

  // A/B Ad Angles state
  const [adOffer, setAdOffer] = useState('');
  const [adAudience, setAdAudience] = useState('');
  const [adGoal, setAdGoal] = useState<'Leads' | 'Sales' | 'Bookings' | 'Traffic'>('Leads');
  const [adVariations, setAdVariations] = useState<AdVariation[]>([]);

  // Calendar filter
  const [calendarFilter, setCalendarFilter] = useState<'all' | 'draft' | 'scheduled' | 'published'>('all');

  // Lead form
  const [leadName, setLeadName] = useState('');
  const [leadEmail, setLeadEmail] = useState('');
  const [leadSource, setLeadSource] = useState('Instagram');
  const [leadValue, setLeadValue] = useState('');

  // Campaign ROI form
  const [cmpPlatform, setCmpPlatform] = useState('Instagram');
  const [cmpName, setCmpName] = useState('');
  const [cmpSpend, setCmpSpend] = useState('');
  const [cmpImpressions, setCmpImpressions] = useState('');
  const [cmpClicks, setCmpClicks] = useState('');
  const [cmpLeads, setCmpLeads] = useState('');
  const [cmpConversions, setCmpConversions] = useState('');
  const [cmpRevenue, setCmpRevenue] = useState('');

  // UTM attribution builder
  const [utmBaseUrl, setUtmBaseUrl] = useState('');
  const [utmCampaign, setUtmCampaign] = useState('');
  const [utmContent, setUtmContent] = useState('');
  const [utmLinks, setUtmLinks] = useState<UtmBuildResult[]>([]);

  const hydrateBrandForm = useCallback((kit: CustomerOverview['brandKit']) => {
    setBkName(kit.businessName || '');
    setBkUrl(kit.websiteUrl || '');
    setBkIndustry(kit.industry || '');
    setBkAudience(kit.targetAudience || '');
    setBkVoice(kit.brandVoice || '');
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
          : 'from structured blueprint (AI unavailable)';
      notify(`Created ${res.savedCount ?? 0} ready-to-review posts ${sourceNote}.`, 'success');
      await loadOverview();
      setTab('calendar');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to generate growth plan.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!postTopic.trim()) return;
    setBusy(true);
    try {
      const res = await apiCall('/api/customer/posts/quick-create', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId,
          platform: postPlatform,
          format: postFormat,
          topic: postTopic.trim(),
          scheduledFor: postDate || undefined,
          useAi: true,
          imageId: postImageId,
        }),
      });
      setPostImageId(null);
      setPostTopic('');
      setPostDate('');
      const sourceNote =
        res?.generatedBy === 'smart_template'
          ? 'from smart template (AI unavailable)'
          : res?.generatedBy && res.generatedBy !== 'manual'
            ? 'via live AI'
            : 'manually';
      notify(`Post created ${sourceNote} and saved to your calendar.`, 'success');
      await loadOverview();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to create post.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAddLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadName.trim()) return;
    setBusy(true);
    try {
      await apiCall('/api/customer/leads', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId,
          name: leadName.trim(),
          email: leadEmail.trim(),
          leadSource,
          monthlyValueUsd: leadValue ? Number(leadValue) : 0,
        }),
      });
      setLeadName('');
      setLeadEmail('');
      setLeadValue('');
      notify('Lead added to your inbox.', 'success');
      await loadOverview();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not add lead.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleLogCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cmpName.trim()) return;
    setBusy(true);
    try {
      await apiCall('/api/customer/roi', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId,
          platform: cmpPlatform,
          campaignName: cmpName.trim(),
          adSpendUsd: Number(cmpSpend || 0),
          impressions: Number(cmpImpressions || 0),
          clicks: Number(cmpClicks || 0),
          leads: Number(cmpLeads || 0),
          conversions: Number(cmpConversions || 0),
          revenueUsd: Number(cmpRevenue || 0),
        }),
      });
      setCmpName('');
      setCmpSpend('');
      setCmpImpressions('');
      setCmpClicks('');
      setCmpLeads('');
      setCmpConversions('');
      setCmpRevenue('');
      notify('Campaign ROI recorded.', 'success');
      await loadOverview();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not log campaign.', 'error');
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
      const sourceLabel = res.source === 'ai' ? 'via live AI' : 'from structured blueprint (AI unavailable)';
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
      const sourceLabel = res.source === 'ai' ? 'via live AI' : 'from structured blueprint (AI unavailable)';
      notify(`Generated 3 A/B ad angles ${sourceLabel}.`, 'success');
      await loadOverview();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Ad generation failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateLeadStage = async (leadId: string, pipelineStage: string) => {
    try {
      await apiCall(`/api/customer/leads/${leadId}`, {
        method: 'PATCH',
        body: JSON.stringify({ workspaceId, pipelineStage }),
      });
      notify(`Lead moved to ${pipelineStage.replace('_', ' ')}.`, 'success');
      await loadOverview();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update lead stage.', 'error');
    }
  };

  const handleDeleteCampaign = async (id: string) => {
    try {
      await apiCall(`/api/customer/roi/${id}?workspaceId=${encodeURIComponent(workspaceId)}`, {
        method: 'DELETE',
      });
      notify('Campaign entry removed.', 'success');
      await loadOverview();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not remove campaign entry.', 'error');
    }
  };

  const handleBuildUtm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!utmBaseUrl.trim() || !utmCampaign.trim()) return;
    setBusy(true);
    try {
      const res = await apiCall('/api/customer/utm-link', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId,
          baseUrl: utmBaseUrl.trim(),
          campaignName: utmCampaign.trim(),
          contentLabel: utmContent.trim() || undefined,
        }),
      });
      setUtmLinks(res.links ?? []);
      notify('Generated 6 tracking links ready to share.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not build tracking links.', 'error');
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
          topic: `${ad.headline} — ${ad.primaryText}`,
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
    'w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-orange-500';
  const primaryBtnCls =
    'inline-flex items-center justify-center gap-2 rounded-lg bg-orange-500 hover:bg-orange-400 disabled:opacity-60 px-4 py-2 text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer';
  const secondaryBtnCls =
    'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer';
  const cardCls =
    'rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 p-5';

  const completedSteps = overview ? overview.checklist.filter((c) => c.done).length : 0;
  const filteredPosts = (overview?.posts ?? []).filter((p) => calendarFilter === 'all' || p.status === calendarFilter);

  const renderSidebar = () => (
    <div className="flex flex-col h-full bg-white dark:bg-[#070b15] border-r border-slate-200 dark:border-slate-800">
      <div className="px-5 py-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2.5 min-w-0">
          <MultiverseLogo className="h-7 w-7 shrink-0" />
          <span className="font-display text-sm font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap truncate">
            Growth Studio
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close menu"
          className="lg:hidden p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Customer Navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-orange-500 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
        {workspaces.length > 1 && (
          <select aria-label="Workspace" value={workspaceId} onChange={(e) => onSwitchWorkspace(e.target.value)} className={inputCls}>
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        )}
        {overview && (
          <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1.5">
            <div className="flex justify-between">
              <span>{overview.subscription.plan.name} plan</span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {overview.quotas.posts.used}/{overview.quotas.posts.limit} posts
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-orange-500 transition-all"
                style={{ width: `${overview.quotas.posts.pct}%` }}
              />
            </div>
          </div>
        )}

        {onBackToOwner && (
          <button
            type="button"
            onClick={onBackToOwner}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Owner Console
          </button>
        )}

        <div className="flex items-center justify-between pt-1">
          <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[140px]">
            {user.displayName || user.email}
          </span>
          <div className="flex items-center gap-1">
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
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#050811] text-slate-900 dark:text-slate-100">
      <aside className="hidden lg:block w-60 shrink-0 sticky top-0 h-screen">{renderSidebar()}</aside>

      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileNavOpen(false)} />
          <aside className="relative w-64 max-w-[82vw] h-full z-10">{renderSidebar()}</aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-14 px-5 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-[#070b15]/90 backdrop-blur flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-1.5 rounded-lg border border-slate-200 dark:border-slate-800"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="text-sm font-medium text-slate-500 dark:text-slate-400 truncate">
              <span className="text-slate-900 dark:text-white font-semibold">
                {overview?.brandKit.businessName || overview?.workspace.name || 'Your Brand'}
              </span>
              <span className="mx-2" aria-hidden="true">
                /
              </span>
              <span>{NAV_ITEMS.find((n) => n.id === tab)?.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button type="button" onClick={() => void loadOverview()} className={secondaryBtnCls} aria-label="Refresh">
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

        <main className="flex-1 p-5 sm:p-8 max-w-6xl w-full mx-auto space-y-6">
          {loading && !overview ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[0, 1, 2, 3].map((k) => (
                <div key={k} className="h-28 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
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
              {/* TAB 1: Today's Growth */}
              {tab === 'today' && (
                <div className="space-y-6">
                  <div>
                    <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-balance">
                      Turn social media into predictable revenue
                    </h1>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                      {overview.subscription.plan.name} plan · {overview.quotas.posts.remaining} posts left this month · {overview.posts.length} total drafts and scheduled items
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className={cardCls}>
                      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Revenue tracked</div>
                      <div className="mt-2 font-mono text-2xl font-bold tabular-nums">{fmtMoney(overview.roi.totalRevenueUsd)}</div>
                      <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {overview.roi.roas !== null ? `${overview.roi.roas}x ROAS` : 'Log a campaign to measure'}
                      </div>
                    </div>
                    <div className={cardCls}>
                      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Net profit after ads</div>
                      <div className={`mt-2 font-mono text-2xl font-bold tabular-nums ${overview.roi.netProfitUsd < 0 ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'}`}>
                        {fmtMoney(overview.roi.netProfitUsd)}
                      </div>
                      <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Spend {fmtMoney(overview.roi.totalSpendUsd)}
                      </div>
                    </div>
                    <div className={cardCls}>
                      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Customer leads</div>
                      <div className="mt-2 font-mono text-2xl font-bold tabular-nums">{overview.leads.length}</div>
                      <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {overview.roi.cplUsd !== null ? `$${overview.roi.cplUsd} avg cost/lead` : 'From your leads inbox'}
                      </div>
                    </div>
                    <div className={cardCls}>
                      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Monthly post quota</div>
                      <div className="mt-2 font-mono text-2xl font-bold tabular-nums">
                        {overview.quotas.posts.used}/{overview.quotas.posts.limit}
                      </div>
                      <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {overview.quotas.aiCredits.used}/{overview.quotas.aiCredits.limit} AI credits
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                    <div className={`${cardCls} lg:col-span-5 flex flex-col justify-between`}>
                      <div>
                        <div className="flex items-center justify-between">
                          <h2 className="font-display text-lg font-semibold">Launch checklist</h2>
                          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {completedSteps}/{overview.checklist.length} done
                          </span>
                        </div>
                        <ul className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
                          {overview.checklist.map((item) => (
                            <li key={item.id} className="py-3 flex items-center justify-between gap-3">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className={`h-5 w-5 rounded-full flex items-center justify-center border shrink-0 ${
                                    item.done
                                      ? 'bg-emerald-600 border-emerald-600 text-white'
                                      : 'border-slate-300 dark:border-slate-700'
                                  }`}
                                >
                                  {item.done && <Check className="h-3 w-3" />}
                                </span>
                                <span className={`text-sm truncate ${item.done ? 'line-through text-slate-400' : ''}`}>
                                  {item.label}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => setTab(item.section)}
                                className="text-xs font-semibold text-orange-600 dark:text-orange-400 hover:underline whitespace-nowrap cursor-pointer"
                              >
                                {item.done ? 'Review' : 'Open'}
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleGenerate7DayPlan()}
                        className={`${primaryBtnCls} mt-4 w-full`}
                      >
                        {busy ? 'Generating plan…' : 'Generate 7-Day Social Plan'}
                      </button>
                    </div>

                    <div className={`${cardCls} lg:col-span-7 flex flex-col`}>
                      <div className="flex items-center justify-between">
                        <h2 className="font-display text-lg font-semibold">Upcoming content</h2>
                        <button
                          type="button"
                          onClick={() => setTab('calendar')}
                          className="text-xs font-semibold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
                        >
                          Open calendar
                        </button>
                      </div>
                      {overview.posts.length === 0 ? (
                        <div className="flex-1 flex flex-col items-center justify-center py-10 text-center">
                          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm">
                            No posts yet. Generate a 7-day social plan tailored to your Brand Kit to get started fast.
                          </p>
                          <button type="button" onClick={() => setTab('brand')} className={`${secondaryBtnCls} mt-4`}>
                            Set up Brand Kit
                          </button>
                        </div>
                      ) : (
                        <div className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">
                          {overview.posts.slice(0, 5).map((p) => (
                            <div key={p.id} className="py-3 flex items-start justify-between gap-4">
                              <div className="min-w-0">
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                  {p.platform} · {p.scheduledFor || 'Unscheduled'} · {p.status}
                                </div>
                                <p className="mt-1 text-sm text-slate-800 dark:text-slate-200 line-clamp-2">
                                  {p.caption}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => void copyCaption(`${p.caption}\n\n${p.hashtags}`)}
                                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                                aria-label="Copy caption"
                              >
                                <Copy className="h-4 w-4" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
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
              {tab === 'studio' && (() => {
                const liveScore = scoreConversionCopy(postTopic, postPlatform);
                return (
                <div className="space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                    <div>
                      <h1 className="font-display text-2xl font-bold tracking-tight">AI Post &amp; Ad Studio</h1>
                      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                        Create high-converting posts, repurpose one idea into five channels, or test A/B ad angles.
                      </p>
                    </div>
                    <div className="inline-flex items-center gap-1 p-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 shrink-0">
                      <button
                        type="button"
                        onClick={() => setStudioMode('quick')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                          studioMode === 'quick' ? 'bg-orange-500 text-white' : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <PenTool className="h-3.5 w-3.5" />
                        Quick Post
                      </button>
                      <button
                        type="button"
                        onClick={() => setStudioMode('repurpose')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                          studioMode === 'repurpose' ? 'bg-orange-500 text-white' : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <Repeat2 className="h-3.5 w-3.5" />
                        1-to-5 Repurpose
                      </button>
                      <button
                        type="button"
                        onClick={() => setStudioMode('ads')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                          studioMode === 'ads' ? 'bg-orange-500 text-white' : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <Target className="h-3.5 w-3.5" />
                        A/B Ad Angles
                      </button>
                    </div>
                  </div>

                  {studioMode === 'quick' && (
                    <form onSubmit={handleCreatePost} className={`${cardCls} space-y-4`}>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">Platform</label>
                          <select value={postPlatform} onChange={(e) => setPostPlatform(e.target.value)} className={inputCls}>
                            <option>Instagram</option>
                            <option>TikTok</option>
                            <option>LinkedIn</option>
                            <option>Facebook</option>
                            <option>YouTube</option>
                            <option>X</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">Format</label>
                          <select value={postFormat} onChange={(e) => setPostFormat(e.target.value)} className={inputCls}>
                            <option value="post">Single post</option>
                            <option value="carousel">Carousel outline</option>
                            <option value="short_video">Short video / Reel script</option>
                            <option value="ad_copy">Paid ad copy</option>
                            <option value="thread">Thread</option>
                            <option value="story">Story poll</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">Schedule date (optional)</label>
                          <input type="date" value={postDate} onChange={(e) => setPostDate(e.target.value)} className={inputCls} />
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                            What should this post promote or teach?
                          </label>
                          <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                            Conversion score: <strong className={liveScore.score >= 70 ? 'text-emerald-600 dark:text-emerald-400' : liveScore.score >= 45 ? 'text-amber-500' : 'text-slate-400'}>{liveScore.score}/100</strong>
                          </span>
                        </div>
                        <textarea
                          rows={3}
                          required
                          value={postTopic}
                          onChange={(e) => setPostTopic(e.target.value)}
                          placeholder="e.g. 3 mistakes slowing your morning routine? Get 20% off our starter bundle — DM us GLOW."
                          className={inputCls}
                        />
                        {postTopic.trim().length > 0 && (
                          <div className="mt-2 space-y-1.5">
                            <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                              <div
                                className={`h-full transition-all ${liveScore.score >= 75 ? 'bg-emerald-500' : liveScore.score >= 50 ? 'bg-amber-500' : 'bg-rose-500'}`}
                                style={{ width: `${liveScore.score}%` }}
                              />
                            </div>
                            {liveScore.tips[0] && (
                              <p className="text-xs text-slate-500 dark:text-slate-400">Tip: {liveScore.tips[0]}</p>
                            )}
                          </div>
                        )}
                      </div>

                      <PicturePicker workspaceId={workspaceId} label="Picture (optional)" value={postImageId} apiCall={apiCall} onChange={(p) => setPostImageId(p?.id ?? null)} />

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          Saved as a draft in your calendar. Nothing is published until you approve it.
                        </span>
                        <div className="flex gap-2">
                          <button type="button" disabled={busy} onClick={() => void handleGenerate7DayPlan()} className={secondaryBtnCls}>
                            Build 7-Day Pack
                          </button>
                          <button type="submit" disabled={busy} className={primaryBtnCls}>
                            <Send className="h-4 w-4" />
                            {busy ? 'Generating…' : 'Generate & Save'}
                          </button>
                        </div>
                      </div>
                    </form>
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
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                          {repurposeResults.map((d, idx) => (
                            <div key={`${d.platform}-${idx}`} className={`${cardCls} space-y-2`}>
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-semibold">{d.platform} · <span className="font-normal text-slate-500">{d.format}</span></span>
                                <div className="flex items-center gap-3">
                                  <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">{d.score.score}/100</span>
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
                              <p className="text-sm whitespace-pre-wrap">{d.caption}</p>
                              <p className="text-xs text-slate-500 dark:text-slate-400">{d.hashtags}</p>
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
                                  <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">{ad.score.score}/100</span>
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
                                <span>{p.platform} · {p.scheduledFor || 'Unscheduled'} · {p.status} · <span className="font-mono tabular-nums">{s.score}/100</span></span>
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
                );
              })()}

              {/* TAB 3B: Pictures, graphics and video scripts */}
              {tab === 'creative' && (
                <CreativeStudioWorkspace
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
                />
              )}

              {TAB_PERMISSION[tab] && !may(TAB_PERMISSION[tab]) && (
                <p role="note" className="rounded-xl border border-slate-300 dark:border-slate-700 p-3 text-sm">
                  Your role is {role}. You can look at this page, but you cannot make changes here.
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
                    <LinkedInConnection workspaceId={workspaceId} linkedin={overview.linkedin} apiCall={apiCall} notify={notify} onRefresh={loadOverview} />
                  )}
                  <CalendarWorkspace
                    workspaceId={workspaceId}
                    brandName={overview.brandKit.businessName || overview.workspace.name}
                    posts={overview.posts}
                    canPublishToLinkedIn={overview.linkedin.connected}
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
                  leads={overview.leads}
                  apiCall={apiCall}
                  notify={notify}
                  onRefresh={loadOverview}
                  onCopy={copyCaption}
                />
              )}

              {/* TAB 6: Campaigns & ROI Profit Center */}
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
                            disabled={isCurrent || busy || !may('billing')}
                            onClick={() => void handleSwitchPlan(plan)}
                            className={`mt-5 w-full ${isCurrent ? secondaryBtnCls : primaryBtnCls}`}
                          >
                            {isCurrent ? 'Current Plan' : `Choose ${plan.name}`}
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                    <span>{may('billing') ? 'Payments open in a new tab on Stripe. Your plan changes once the payment is confirmed.' : 'Only the workspace owner can change the plan.'}</span>
                    {may('billing') && overview.subscription.canManageBilling && (
                      <button type="button" disabled={busy} onClick={() => void handleManageBilling()} className={secondaryBtnCls}>
                        Manage card, invoices or cancel
                      </button>
                    )}
                  </div>
                </div>
              )}
            </fieldset>
          )}
        </main>
      </div>
    </div>
  );
}
