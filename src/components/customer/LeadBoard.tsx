import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { isOpenStage, LEAD_STAGES, STAGE_LABELS, type BoardLead, type LeadBoard as Board, type LeadStage } from '../../utils/leadBoard.ts';
import { format, mutedCls, secondaryBtnCls } from './growthUi.ts';

/** The light of each column goes from blue to green as a deal gets closer. */
const STAGE_LIGHT: Record<LeadStage, string> = { new_lead: '#3987e5', contacted: '#2f9fd0', qualified: '#8a7fe0', proposal: '#c98500', negotiation: '#d5703a', won: '#1fa877', lost: '#8496a6' };
const COLUMNS = LEAD_STAGES.filter((s) => s !== 'lost');

export const daysText = (l: BoardLead) => {
  const time = l.daysInStage === 0 ? 'today' : l.daysInStage === 1 ? '1 day' : `${l.daysInStage} days`;
  if (l.pipelineStage === 'new_lead') return l.daysInStage === 0 ? 'Came in today' : `Waiting ${time}`;
  if (!isOpenStage(l.pipelineStage)) return l.daysInStage === 0 ? 'Since today' : `${time} ago`;
  return l.daysInStage === 0 ? 'Here since today' : `Here for ${time}`;
};

export function StageSelect({ lead, disabled, onMove, className = '' }: { lead: BoardLead; disabled: boolean; onMove: (lead: BoardLead, to: LeadStage) => void; className?: string }) {
  return (
    <select aria-label={`Stage of ${lead.name}`} value={lead.pipelineStage} disabled={disabled} onChange={(e) => onMove(lead, e.target.value as LeadStage)} className={`field min-h-10 px-2 text-[13px] sm:min-h-8 ${className}`}>
      {LEAD_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
    </select>
  );
}

interface LeadBoardProps {
  board: Board;
  canEdit: boolean;
  searching: boolean;
  busyId: string | null;
  onMove: (lead: BoardLead, to: LeadStage) => void;
  onOpen: (lead: BoardLead) => void;
}

export function LeadBoard({ board, canEdit, searching, busyId, onMove, onOpen }: LeadBoardProps) {
  const [dragged, setDragged] = useState<BoardLead | null>(null);
  const [over, setOver] = useState<LeadStage | null>(null);
  const [showLost, setShowLost] = useState(false);
  // A phone shows one column at a time. Start where somebody is waiting.
  const [current, setCurrent] = useState<LeadStage>(() => board.stages.find((s) => s.stage !== 'lost' && s.count > 0)?.stage ?? 'new_lead');
  const stageOf = (stage: LeadStage) => board.stages.find((s) => s.stage === stage)!;
  const lost = stageOf('lost');

  const target = (stage: LeadStage) =>
    canEdit && {
      onDragOver: (e: React.DragEvent) => {
        if (!dragged || dragged.pipelineStage === stage) return;
        e.preventDefault();
        setOver(stage);
      },
      onDragLeave: (e: React.DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
      },
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        if (dragged && dragged.pipelineStage !== stage) onMove(dragged, stage);
        setDragged(null);
        setOver(null);
      },
    };

  const card = (l: BoardLead) => {
    const next = LEAD_STAGES[LEAD_STAGES.indexOf(l.pipelineStage) + 1];
    return (
      <li
        key={l.id}
        data-lead={l.name}
        onClick={() => onOpen(l)}
        draggable={canEdit && busyId === null}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', l.name);
          setDragged(l);
        }}
        onDragEnd={() => {
          setDragged(null);
          setOver(null);
        }}
        className={`panel lead-card cursor-pointer p-3.5 ${dragged?.id === l.id ? 'opacity-40' : ''}`}
      >
        {/* For the keyboard. The mouse goes to the card, because a button cannot be dragged in every browser. */}
        <button type="button" className="pointer-events-none block w-full truncate text-start text-sm font-semibold">{l.name}</button>
        <p className={`mt-0.5 truncate ${mutedCls}`}>{l.fromShop ? 'Online shop' : l.leadSource}</p>
        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="text-sm font-bold tabular-nums">{l.monthlyValueUsd > 0 ? format(l.monthlyValueUsd, 'usd') : ''}</span>
          <span className="text-xs font-medium">{daysText(l)}</span>
        </div>
        {l.nextAction && <p className="mt-2 line-clamp-2 border-t border-slate-400/40 pt-2 text-xs"><span className="font-semibold">Next:</span> {l.nextAction}</p>}
        {canEdit && (
          <div onClick={(e) => e.stopPropagation()} className="mt-3 flex gap-2 lg:hidden">
            <StageSelect lead={l} disabled={busyId !== null} onMove={onMove} className="min-w-0 flex-1" />
            {isOpenStage(l.pipelineStage) && next && (
              <button type="button" disabled={busyId !== null} aria-label={`Move ${l.name} to ${STAGE_LABELS[next]}`} onClick={() => onMove(l, next)} className={`${secondaryBtnCls} min-h-10`}>{STAGE_LABELS[next]} <ArrowRight className="h-3.5 w-3.5" /></button>
            )}
          </div>
        )}
      </li>
    );
  };

  const note = (s: Board['stages'][number]) => (s.matches > s.leads.length ? <p className={`px-1 pt-1 ${mutedCls}`}>Showing {s.leads.length} of {s.matches}. Search to find the others.</p> : null);

  return (
    <section aria-label="Lead board" className="space-y-4">
      <div role="group" aria-label="Stage to show" className="screen dark flex gap-1 overflow-x-auto p-2 lg:hidden">
        {LEAD_STAGES.map((s) => (
          <button key={s} type="button" aria-pressed={current === s} onClick={() => setCurrent(s)} className={`flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-xl px-3 text-[13px] font-semibold ${current === s ? 'seg-on' : 'text-slate-200'}`}>
            {STAGE_LABELS[s]} <span className="tabular-nums">{stageOf(s).count}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-flow-col lg:auto-cols-[minmax(10.5rem,1fr)] lg:grid-cols-none lg:overflow-x-auto lg:pb-3">
        {COLUMNS.map((stage) => {
          const s = stageOf(stage);
          return (
            <section key={stage} aria-label={STAGE_LABELS[stage]} data-stage={stage} {...target(stage)} style={{ '--light': STAGE_LIGHT[stage] } as React.CSSProperties} className={`tray min-w-0 flex-col p-2.5 lg:flex lg:min-h-96 ${current === stage ? 'flex' : 'hidden'} ${over === stage ? 'tray-over' : ''}`}>
              <div className="px-1 pb-3 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="truncate text-sm font-bold">{STAGE_LABELS[stage]}</h2>
                  <span className="count tabular-nums">{s.count}</span>
                </div>
                <p className={`mt-0.5 min-h-4 ${mutedCls}`}>{s.valueUsd > 0 ? format(s.valueUsd, 'usd') : ''}</p>
              </div>
              {s.leads.length > 0 ? (
                <ul className="scroll-tray min-h-0 flex-1 space-y-2.5 lg:max-h-[34rem] lg:overflow-y-auto">{s.leads.map(card)}</ul>
              ) : (
                <p className={`grid min-h-24 flex-1 place-items-center px-2 text-center ${mutedCls}`}>{searching && s.count > 0 ? 'No match here' : canEdit && board.summary.total > 0 ? <><span className="hidden lg:inline">Drag a lead here</span><span className="lg:hidden">Nobody here</span></> : 'Nobody here'}</p>
              )}
              {note(s)}
            </section>
          );
        })}
      </div>

      <section aria-label="Lost" data-stage="lost" {...target('lost')} style={{ '--light': STAGE_LIGHT.lost } as React.CSSProperties} className={`tray p-3 lg:block ${current === 'lost' ? 'block' : 'hidden'} ${over === 'lost' ? 'tray-over' : ''}`}>
        <div className="flex min-h-9 items-center justify-between gap-3 px-1">
          <p className="text-sm"><span className="font-bold">Lost</span> <span className={mutedCls}>{lost.count === 0 ? 'Nobody' : lost.count}{canEdit && <span className="hidden lg:inline"> · Drag a lead here if it did not work out</span>}</span></p>
          {lost.count > 0 && <button type="button" aria-expanded={showLost} onClick={() => setShowLost(!showLost)} className={`${secondaryBtnCls} !hidden lg:!inline-flex`}>{showLost ? 'Hide' : 'Show'}</button>}
        </div>
        <div className={showLost ? '' : 'lg:hidden'}>
          <ul className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">{lost.leads.map(card)}</ul>
          {note(lost)}
        </div>
      </section>
    </section>
  );
}
