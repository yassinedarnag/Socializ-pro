import React from 'react';
import { exampleHome } from '../../utils/exampleHome.ts';
import { TrendScreen } from './Charts3d.tsx';
import type { CustomerTab } from './CustomerMenu.tsx';
import { ExampleTag, GoalsCard, HealthCard, LeadPanels, MonthCards } from './HomeCards.tsx';
import { mutedCls, secondaryBtnCls } from './growthUi.ts';

/** Ways to get the first own number onto this page. */
const STARTS: Array<[CustomerTab, string]> = [['leads', 'Add a lead'], ['shop', 'Bring in my orders'], ['pages', 'Make a page that collects leads']];

interface HomeExampleProps {
  ym: string;
  /** The guide above already says what to do next. */
  guiding: boolean;
  shown: boolean;
  mayOpen: (section: CustomerTab) => boolean;
  onShow: (on: boolean) => void;
  onOpen: (section: CustomerTab) => void;
}

/** What the home page looks like with numbers, for businesses that have none yet. Nothing here is saved or sent. */
export function HomeExample({ ym, guiding, shown, mayOpen, onShow, onOpen }: HomeExampleProps) {
  if (!shown) return <p className={mutedCls}><button type="button" onClick={() => onShow(true)} className="cursor-pointer font-semibold underline">Show me an example with numbers</button></p>;
  const data = exampleHome(ym);
  const starts = guiding ? [] : STARTS.filter(([section]) => mayOpen(section));
  return (
    <section aria-labelledby="example-title" className="example space-y-5 p-3 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-2xl space-y-1.5">
          <ExampleTag />
          <h2 id="example-title" className="font-display text-xl font-bold">This is how your page can look</h2>
          <p className="text-sm">These numbers are made up. They belong to a shop that does not exist. With your first lead or sale, this example goes away and your own numbers stand here.</p>
        </div>
        <button type="button" onClick={() => onShow(false)} className={`${secondaryBtnCls} min-h-10`}>Hide the example</button>
      </div>
      {starts.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {starts.map(([section, label]) => <button key={section} type="button" onClick={() => onOpen(section)} className={`${secondaryBtnCls} min-h-10`}>{label}</button>)}
        </div>
      )}
      <MonthCards data={data} />
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <TrendScreen example trend={data.trend} className="xl:col-span-8" />
        <GoalsCard metrics={data.metrics} className="xl:col-span-4" />
      </div>
      <LeadPanels data={data} />
      <HealthCard health={data.health!} />
    </section>
  );
}
