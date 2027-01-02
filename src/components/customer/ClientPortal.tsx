import React, { useCallback, useState } from 'react';
import { LogOut, Moon, Sun } from 'lucide-react';
import { LanguagePicker } from '../../i18n/LanguagePicker.tsx';
import { authFetch } from '../../lib/firebase.ts';
import { AgencyMark, useTitle, type ShownBrand } from './AgencyMark.tsx';
import { inputCls, mutedCls, secondaryBtnCls } from './growthUi.ts';
import { LogoPlate } from './LogoPlate.tsx';
import { ReviewBoard, type Board } from './ReviewBoard.tsx';

interface ClientPortalProps {
  workspaceId: string;
  workspaces: Array<{ id: string; name: string }>;
  brand: ShownBrand | null;
  userName: string;
  darkMode: boolean;
  liveRefreshTick: number;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  onSwitchWorkspace: (workspaceId: string) => void;
  onToggleTheme: () => void;
  onSignOut: () => void;
}

/** What a client approver with a login sees: their posts, under the brand of the agency, and nothing else. */
export function ClientPortal({ workspaceId, workspaces, brand, userName, darkMode, liveRefreshTick, apiCall, onSwitchWorkspace, onToggleTheme, onSignOut }: ClientPortalProps) {
  const [board, setBoard] = useState<Board | null>(null);
  const url = '/api/customer/review-board';
  const query = `?workspaceId=${encodeURIComponent(workspaceId)}`;
  const load = useCallback(() => apiCall(`${url}${query}`), [apiCall, query]);
  const send = useCallback((body: object) => apiCall(url, { method: 'POST', body: JSON.stringify({ workspaceId, ...body }) }), [apiCall, workspaceId]);
  const write = (path: string, body: object = {}) => apiCall(`${url}/posts/${path}`, { method: 'POST', body: JSON.stringify({ workspaceId, ...body }) });
  useTitle(brand?.name ?? board?.businessName);
  return (
    <div data-area="content" className="portal min-h-screen p-4 text-slate-900 sm:p-8 dark:text-slate-100">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            {brand ? <AgencyMark brand={brand} className="h-10 w-10" /> : board?.logoId && <LogoPlate key={board.logoId} logoId={board.logoId} fallback={null} className="h-10 w-10 rounded-xl" />}
            <span className="truncate font-display text-base font-bold">{brand?.name ?? board?.businessName ?? ''}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {workspaces.length > 1 && (
              <select aria-label="Workspace" value={workspaceId} onChange={(e) => onSwitchWorkspace(e.target.value)} className={`${inputCls} !w-auto max-w-44`}>
                {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            )}
            <LanguagePicker />
            <button type="button" onClick={onToggleTheme} aria-label="Toggle theme" className={`${secondaryBtnCls} min-h-10`}>{darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</button>
            <button type="button" onClick={onSignOut} className={`${secondaryBtnCls} min-h-10`}><LogOut className="h-4 w-4" /> Sign out</button>
          </div>
        </header>
        <div>
          <h1 className="font-display text-2xl font-bold">Posts for {board?.businessName ?? 'your business'}</h1>
          <p className="mt-1 text-sm">Hello {userName}. Look at each post, then approve it or ask for changes.</p>
        </div>
        <ReviewBoard load={load} send={send} revise={(id, body) => write(`${encodeURIComponent(id)}/revise`, body)} undo={(id) => write(`${encodeURIComponent(id)}/undo`)} video={(id) => authFetch(`${url}/posts/${encodeURIComponent(id)}/video${query}`)} onLoaded={setBoard} refresh={liveRefreshTick} />
        <p className={mutedCls}>Approved posts go out on their day, by themselves where an account is connected. The others are posted by your agency.</p>
      </div>
    </div>
  );
}
