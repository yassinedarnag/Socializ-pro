import React, { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';

export type CustomerTab = 'autopilot' | 'inbox' | 'today' | 'brand' | 'studio' | 'creative' | 'calendar' | 'pages' | 'experiments' | 'email' | 'loyalty' | 'reviews' | 'shop' | 'seo' | 'competitors' | 'leads' | 'journey' | 'roi' | 'forecast' | 'whatif' | 'health' | 'review' | 'team' | 'billing' | 'help' | 'clients' | 'crosspost' | 'agencybrand';
interface Item {
  id: CustomerTab;
  label: string;
}
export type Readiness = Partial<Record<CustomerTab, boolean>>;

const HOME: Item = { id: 'today', label: 'Home' };
const HELP: Item = { id: 'help', label: 'Help & contact' };
const GROUPS: ReadonlyArray<{ id: string; label: string; items: readonly Item[] }> = [
  {
    id: 'content',
    label: 'Content',
    items: [
      { id: 'autopilot', label: 'AI Autopilot' },
      { id: 'studio', label: 'Post & Ad Studio' },
      { id: 'calendar', label: 'Content Calendar' },
      { id: 'creative', label: 'Brand & Creative Studio' },
      { id: 'pages', label: 'Landing Pages' },
      { id: 'seo', label: 'Search Engines' },
      { id: 'experiments', label: 'Page Tests' },
    ],
  },
  {
    id: 'customers',
    label: 'Customers',
    items: [
      { id: 'inbox', label: 'Message Inbox' },
      { id: 'leads', label: 'Leads Inbox' },
      { id: 'email', label: 'Email Marketing' },
      { id: 'reviews', label: 'Reviews' },
      { id: 'loyalty', label: 'Loyalty' },
    ],
  },
  {
    id: 'sales',
    label: 'Sales',
    items: [
      { id: 'shop', label: 'Online Shop' },
      { id: 'roi', label: 'Campaigns & ROI' },
      { id: 'competitors', label: 'Competitors' },
    ],
  },
  {
    id: 'results',
    label: 'Results',
    items: [
      { id: 'review', label: 'Business Review' },
      { id: 'health', label: 'Health & Opportunities' },
      { id: 'journey', label: 'Sources & Journeys' },
      { id: 'forecast', label: 'Forecast' },
      { id: 'whatif', label: 'What If' },
    ],
  },
  {
    id: 'agency',
    label: 'Agency',
    items: [
      { id: 'clients', label: 'Agency clients' },
      { id: 'crosspost', label: 'Post for several clients' },
      { id: 'agencybrand', label: 'Agency brand' },
    ],
  },
  {
    id: 'settings',
    label: 'Settings',
    items: [
      { id: 'brand', label: 'Brand Kit' },
      { id: 'team', label: 'Team & Approvals' },
      { id: 'billing', label: 'Plan & Usage' },
    ],
  },
];

/** Pages with customers, sales and results. Writers and designers do not see them. */
export const BUSINESS_TABS: readonly CustomerTab[] = ['inbox', 'leads', 'email', 'reviews', 'loyalty', 'shop', 'roi', 'review', 'health', 'journey', 'forecast', 'whatif', 'billing'];
export const AGENCY_TABS: readonly CustomerTab[] = ['clients', 'crosspost', 'agencybrand'];

/** Pages that say little without a history of records. They stay reachable, one click further away. */
const NEEDS_DATA: readonly CustomerTab[] = ['experiments', 'forecast', 'whatif'];

export const tabLabel = (tab: CustomerTab) => [HOME, HELP, ...GROUPS.flatMap((g) => g.items)].find((i) => i.id === tab)!.label;
/** The area a page belongs to. It gives the page its color, see index.css. */
export const areaOf = (tab: CustomerTab) => groupOf(tab) ?? 'home';

/** The cells of public/assets/ui/icons.webp, row by row. The order is that of scripts/art/icons.json. */
const SHEET = ['today', 'studio', 'calendar', 'creative', 'pages', 'seo', 'experiments', 'leads', 'email', 'reviews', 'loyalty', 'shop', 'roi', 'competitors', 'results', 'review', 'health', 'journey', 'forecast', 'whatif', 'settings', 'brand', 'team', 'billing', 'crown', 'bell', 'approve', 'send'] as const;
export type Icon3dName = (typeof SHEET)[number];
const GROUP_ICON: Record<string, Icon3dName> = { content: 'studio', customers: 'leads', sales: 'shop', results: 'results', agency: 'crown', settings: 'settings' };

export function Icon3d({ name, className = 'h-7 w-7' }: { name: Icon3dName; className?: string }) {
  const at = SHEET.indexOf(name);
  return <span aria-hidden="true" className={`icon3d ${className}`} style={{ backgroundPosition: `${((at % 7) / 6) * 100}% ${(Math.floor(at / 7) / 3) * 100}%` }} />;
}

const OTHER_ICON = new Map<CustomerTab, Icon3dName>([['autopilot', 'approve'], ['inbox', 'bell'], ['help', 'send'], ['clients', 'crown'], ['crosspost', 'send'], ['agencybrand', 'brand']]);
const iconOf = (tab: CustomerTab): Icon3dName => OTHER_ICON.get(tab) ?? (tab as Icon3dName);

/** The icon of a page on a small raised tile in the color of its area. */
export function AreaTile({ tab, className = 'h-10 w-10' }: { tab: CustomerTab; className?: string }) {
  return <span data-area={areaOf(tab)} className={`tile ${className}`}><Icon3d name={iconOf(tab)} className="" /></span>;
}

const groupOf = (tab: CustomerTab) => GROUPS.find((g) => g.items.some((i) => i.id === tab))?.id ?? null;

interface CustomerMenuProps {
  tab: CustomerTab;
  ready: Readiness;
  newLeads: number;
  /** Messages that should not wait. */
  urgent: number;
  /** Answers from support that were not read yet. */
  newAnswers: number;
  /** Pages this person cannot open, or that do not belong to this workspace. */
  hidden: readonly CustomerTab[];
  onSelect: (tab: CustomerTab) => void;
}

const rowCls = 'w-full flex items-center gap-2.5 rounded-xl text-start text-sm font-medium transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-orange-500';
const idleCls = 'text-slate-600 dark:text-slate-300 hover:bg-white/10';

export function CustomerMenu({ tab, ready, newLeads, urgent, newAnswers, hidden, onSelect }: CustomerMenuProps) {
  const [open, setOpen] = useState<string | null>(groupOf(tab));
  const [showLater, setShowLater] = useState<string | null>(null);
  // Buttons on pages also change the page, and the menu follows.
  useEffect(() => {
    if (groupOf(tab)) setOpen(groupOf(tab));
  }, [tab]);

  const badge = newLeads > 0 && (
    <span className="ms-auto rounded-full bg-red-600 px-1.5 text-xs font-semibold leading-5 text-white tabular-nums">
      {newLeads > 99 ? '99+' : newLeads}
      <span className="sr-only"> new {newLeads === 1 ? 'lead' : 'leads'}</span>
    </span>
  );
  const urgentBadge = urgent > 0 && <span className="ms-auto rounded-full bg-red-600 px-1.5 text-xs font-semibold leading-5 text-white tabular-nums">{urgent}<span className="sr-only"> urgent</span></span>;
  const item = ({ id, label }: Item, nested = true) => (
    <button key={id} data-area={areaOf(id)} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => onSelect(id)} className={`${rowCls} ${nested ? 'py-2 ps-6 pe-1' : 'py-2 px-2.5'} ${tab === id ? 'seg-on' : idleCls}`}>
      <Icon3d name={iconOf(id)} className={nested ? 'h-5 w-5' : 'h-8 w-8'} />
      <span className="truncate">{label}</span>
      {id === 'leads' && tab !== 'leads' && badge}
      {id === 'inbox' && urgentBadge}
      {id === 'help' && newAnswers > 0 && <span className="ms-auto rounded-full bg-red-600 px-1.5 text-xs font-semibold leading-5 text-white tabular-nums">{newAnswers}<span className="sr-only"> new {newAnswers === 1 ? 'answer' : 'answers'}</span></span>}
    </button>
  );

  return (
    <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1.5" aria-label="Customer Navigation">
      {item(HOME, false)}
      {GROUPS.map((group) => ({ ...group, items: group.items.filter((i) => !hidden.includes(i.id)) })).filter((g) => g.items.length > 0).map((g) => {
        const expanded = open === g.id;
        const later = g.items.filter((i) => NEEDS_DATA.includes(i.id) && !ready[i.id] && i.id !== tab);
        return (
          <div key={g.id} data-area={g.id}>
            <button type="button" aria-expanded={expanded} aria-controls={`menu-${g.id}`} onClick={() => setOpen(expanded ? null : g.id)} className={`${rowCls} px-2.5 py-2 ${idleCls} ${groupOf(tab) === g.id ? '!text-slate-900 dark:!text-white' : ''}`}>
              <Icon3d name={GROUP_ICON[g.id]!} className="h-8 w-8" />
              <span className="truncate">{g.label}</span>
              {g.id === 'customers' && !expanded && (urgentBadge || badge)}
              <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${g.id === 'customers' && !expanded && newLeads + urgent > 0 ? '' : 'ms-auto'} ${expanded ? 'rotate-180' : ''}`} />
            </button>
            {expanded && (
              <div id={`menu-${g.id}`} role="group" aria-label={g.label} className="mt-1 space-y-0.5">
                {g.items.filter((i) => !later.includes(i)).map((i) => item(i))}
                {later.length > 0 && (
                  <>
                    <button type="button" aria-expanded={showLater === g.id} onClick={() => setShowLater(showLater === g.id ? null : g.id)} className={`${rowCls} py-1.5 ps-5 pe-1 !text-xs ${idleCls}`}>
                      {showLater === g.id ? 'Show less' : `${later.length} more, once you have more data`}
                    </button>
                    {showLater === g.id && later.map((i) => item(i))}
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}
      {item(HELP, false)}
    </nav>
  );
}
