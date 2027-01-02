import React, { useCallback, useState } from 'react';
import { LanguagePicker } from '../../i18n/LanguagePicker.tsx';
import { AgencyMark, useTitle } from './AgencyMark.tsx';
import { mutedCls } from './growthUi.ts';
import { LogoPlate } from './LogoPlate.tsx';
import { ReviewBoard, type Board } from './ReviewBoard.tsx';

async function answerOf(res: Response) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || 'Something went wrong. Please try again.');
  return body;
}

/** The review page behind a link. It shows the client's brand and the agency's, never ours. */
export function PublicApprovalBoardPage({ token }: { token: string }) {
  const [board, setBoard] = useState<Board | null>(null);
  const base = `/api/public/approval-board/${encodeURIComponent(token)}`;
  const load = useCallback(() => fetch(base).then(answerOf), [base]);
  const send = useCallback((body: object) => fetch(`${base}/approve`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(answerOf), [base]);
  const write = useCallback((path: string, body: object = {}) => fetch(`${base}/posts/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(answerOf), [base]);
  useTitle(board ? (board.agency?.name ?? board.businessName) : 'Posts to review');
  return (
    <div data-area="content" className="portal min-h-screen p-4 text-slate-900 sm:p-8 dark:text-slate-100">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            {board?.logoId && <LogoPlate key={board.logoId} logoId={board.logoId} fallback={null} className="h-12 w-12 rounded-xl" wideClassName="h-12 w-28 rounded-xl" />}
            <div className="min-w-0">
              <h1 className="font-display truncate text-2xl font-bold">{board?.businessName || 'Posts to review'}</h1>
              {board && <p className="text-sm">{board.reviewer.name && <>Hello {board.reviewer.name}. </>}{board.reviewer.canApprove ? 'Look at each post, then approve it or ask for changes.' : 'Look at each post and tell us what you think.'}</p>}
            </div>
          </div>
          <LanguagePicker />
        </header>
        <ReviewBoard load={load} send={send} revise={(id, body) => write(`${encodeURIComponent(id)}/revise`, body)} undo={(id) => write(`${encodeURIComponent(id)}/undo`)} video={(id) => fetch(`${base}/posts/${encodeURIComponent(id)}/video`)} onLoaded={setBoard} />
        {board && (
          <footer className={`flex flex-wrap items-center justify-between gap-3 ${mutedCls}`}>
            {board.agency ? <span className="inline-flex items-center gap-2"><AgencyMark brand={board.agency} className="h-7 w-7" /> Prepared by {board.agency.name}</span> : <span />}
            <span>{board.reviewer.until ? `This link is only for you. It works until ${new Date(board.reviewer.until).toLocaleDateString()}.` : 'Keep this link for yourself. Everyone who has it can answer here.'}</span>
          </footer>
        )}
      </div>
    </div>
  );
}
