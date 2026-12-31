import React, { useEffect, useState } from 'react';
import { BarChart3, Binoculars, Calculator, Calendar, ChevronDown, ClipboardList, CreditCard, FlaskConical, Gift, HeartPulse, Home, Layers, Mail, Palette, PanelsTopLeft, PenTool, Route, Search, Settings, ShieldCheck, ShoppingCart, Star, Telescope, TrendingUp, Users } from 'lucide-react';

export type CustomerTab = 'today' | 'brand' | 'studio' | 'creative' | 'calendar' | 'pages' | 'experiments' | 'email' | 'loyalty' | 'reviews' | 'shop' | 'seo' | 'competitors' | 'leads' | 'journey' | 'roi' | 'forecast' | 'whatif' | 'health' | 'review' | 'team' | 'billing';
type Icon = React.ComponentType<{ className?: string }>;
interface Item {
  id: CustomerTab;
  label: string;
  icon: Icon;
}
export type Readiness = Partial<Record<CustomerTab, boolean>>;

const HOME: Item = { id: 'today', label: 'Home', icon: Home };
const GROUPS: ReadonlyArray<{ id: string; label: string; icon: Icon; items: readonly Item[] }> = [
  {
    id: 'content',
    label: 'Content',
    icon: PenTool,
    items: [
      { id: 'studio', label: 'Post & Ad Studio', icon: PenTool },
      { id: 'calendar', label: 'Content Calendar', icon: Calendar },
      { id: 'creative', label: 'Brand & Creative Studio', icon: Layers },
      { id: 'pages', label: 'Landing Pages', icon: PanelsTopLeft },
      { id: 'seo', label: 'Search Engines', icon: Search },
      { id: 'experiments', label: 'Page Tests', icon: FlaskConical },
    ],
  },
  {
    id: 'customers',
    label: 'Customers',
    icon: Users,
    items: [
      { id: 'leads', label: 'Leads Inbox', icon: Users },
      { id: 'email', label: 'Email Marketing', icon: Mail },
      { id: 'reviews', label: 'Reviews', icon: Star },
      { id: 'loyalty', label: 'Loyalty', icon: Gift },
    ],
  },
  {
    id: 'sales',
    label: 'Sales',
    icon: ShoppingCart,
    items: [
      { id: 'shop', label: 'Online Shop', icon: ShoppingCart },
      { id: 'roi', label: 'Campaigns & ROI', icon: TrendingUp },
      { id: 'competitors', label: 'Competitors', icon: Binoculars },
    ],
  },
  {
    id: 'results',
    label: 'Results',
    icon: BarChart3,
    items: [
      { id: 'review', label: 'Business Review', icon: ClipboardList },
      { id: 'health', label: 'Health & Opportunities', icon: HeartPulse },
      { id: 'journey', label: 'Sources & Journeys', icon: Route },
      { id: 'forecast', label: 'Forecast', icon: Telescope },
      { id: 'whatif', label: 'What If', icon: Calculator },
    ],
  },
  {
    id: 'settings',
    label: 'Settings',
    icon: Settings,
    items: [
      { id: 'brand', label: 'Brand Kit', icon: Palette },
      { id: 'team', label: 'Team & Approvals', icon: ShieldCheck },
      { id: 'billing', label: 'Plan & Usage', icon: CreditCard },
    ],
  },
];

/** Pages that say little without a history of records. They stay reachable, one click further away. */
const NEEDS_DATA: readonly CustomerTab[] = ['experiments', 'forecast', 'whatif'];

export const tabLabel = (tab: CustomerTab) => [HOME, ...GROUPS.flatMap((g) => g.items)].find((i) => i.id === tab)!.label;
/** The area a page belongs to. It gives the page its color, see index.css. */
export const areaOf = (tab: CustomerTab) => groupOf(tab) ?? 'home';
const ALL_ITEMS = [HOME, ...GROUPS.flatMap((g) => g.items)];

export function AreaTile({ tab, className = 'h-10 w-10' }: { tab: CustomerTab; className?: string }) {
  const Icon = ALL_ITEMS.find((i) => i.id === tab)!.icon;
  return <span data-area={areaOf(tab)} aria-hidden="true" className={`tile ${className}`}><Icon className="h-1/2 w-1/2" /></span>;
}

const groupOf = (tab: CustomerTab) => GROUPS.find((g) => g.items.some((i) => i.id === tab))?.id ?? null;

interface CustomerMenuProps {
  tab: CustomerTab;
  ready: Readiness;
  newLeads: number;
  onSelect: (tab: CustomerTab) => void;
}

const rowCls = 'w-full flex items-center gap-2.5 rounded-lg text-left text-sm font-medium transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-orange-500';
const idleCls = 'text-slate-600 dark:text-slate-300 hover:bg-white/10';

export function CustomerMenu({ tab, ready, newLeads, onSelect }: CustomerMenuProps) {
  const [open, setOpen] = useState<string | null>(groupOf(tab));
  const [showLater, setShowLater] = useState<string | null>(null);
  // Buttons on pages also change the page, and the menu follows.
  useEffect(() => {
    if (groupOf(tab)) setOpen(groupOf(tab));
  }, [tab]);

  const badge = newLeads > 0 && (
    <span className="ml-auto rounded-full bg-red-600 px-1.5 text-xs font-semibold leading-5 text-white tabular-nums">
      {newLeads > 99 ? '99+' : newLeads}
      <span className="sr-only"> new {newLeads === 1 ? 'lead' : 'leads'}</span>
    </span>
  );
  const item = ({ id, label, icon: Icon }: Item, nested = true) => (
    <button key={id} data-area={areaOf(id)} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => onSelect(id)} className={`${rowCls} ${nested ? 'py-2 pl-6 pr-1' : 'py-2 px-2.5'} ${tab === id ? 'seg-on' : idleCls}`}>
      {nested ? <Icon className={`h-4 w-4 shrink-0 ${tab === id ? '' : 'text-orange-400'}`} /> : <AreaTile tab={id} className="h-7 w-7" />}
      <span className="truncate">{label}</span>
      {id === 'leads' && tab !== 'leads' && badge}
    </button>
  );

  return (
    <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Customer Navigation">
      {item(HOME, false)}
      {GROUPS.map((g) => {
        const expanded = open === g.id;
        const later = g.items.filter((i) => NEEDS_DATA.includes(i.id) && !ready[i.id] && i.id !== tab);
        return (
          <div key={g.id} data-area={g.id}>
            <button type="button" aria-expanded={expanded} aria-controls={`menu-${g.id}`} onClick={() => setOpen(expanded ? null : g.id)} className={`${rowCls} px-2.5 py-2 ${idleCls} ${groupOf(tab) === g.id ? '!text-slate-900 dark:!text-white' : ''}`}>
              <span className="tile h-7 w-7" aria-hidden="true"><g.icon className="h-1/2 w-1/2" /></span>
              <span className="truncate">{g.label}</span>
              {g.id === 'customers' && !expanded && badge}
              <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${g.id === 'customers' && !expanded && newLeads > 0 ? '' : 'ml-auto'} ${expanded ? 'rotate-180' : ''}`} />
            </button>
            {expanded && (
              <div id={`menu-${g.id}`} role="group" aria-label={g.label} className="mt-1 space-y-0.5">
                {g.items.filter((i) => !later.includes(i)).map((i) => item(i))}
                {later.length > 0 && (
                  <>
                    <button type="button" aria-expanded={showLater === g.id} onClick={() => setShowLater(showLater === g.id ? null : g.id)} className={`${rowCls} py-1.5 pl-5 pr-1 !text-xs ${idleCls}`}>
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
    </nav>
  );
}
