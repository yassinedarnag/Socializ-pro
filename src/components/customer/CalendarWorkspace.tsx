import { useDialog } from '../useDialog.ts';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  Film,
  List,
  Send,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatLocalDateKey,
  buildMonthCalendarGrid,
  computePostStatusSummary,
} from '../../utils/customerWorkspaceEngine.ts';
import { findAvoided } from '../../utils/brandVoice.ts';
import { roleCan, type CustomerRole } from '../../config/customerRoles.ts';
import { pictureUrl } from '../../utils/pictures.ts';
import { PageLinkPicker } from './PageLinkPicker.tsx';
import { PicturePicker } from './PicturePicker.tsx';
import { VideoPicker } from './VideoPicker.tsx';
import { PostShare } from './PostShare.tsx';
import { joinSchedule, scheduleText, splitSchedule } from '../../utils/postTime.ts';
import { PostPreview, type PreviewBrand } from './PostPreview.tsx';
import type { PostQuality } from '../../utils/postQuality.ts';
import { PostCheck, QualityChip } from './QualityChip.tsx';
import { PostDiscussion } from './PostDiscussion.tsx';
import { checkPost } from '../../utils/postPreview.ts';
import { goesOutAlone, liveNetworks, type Links } from '../../utils/socialAccounts.ts';
import { buildCsv } from '../../utils/importExport.ts';
import { canCheckWriting, scoreConversionCopy } from '../../utils/marketingGrowthKit.ts';

export interface CustomerPost {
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
}

interface CalendarWorkspaceProps {
  workspaceId: string;
  brand: PreviewBrand;
  posts: CustomerPost[];
  /** Networks the app publishes to by itself. */
  links: Links;
  /** Words this brand does not use. */
  avoid: readonly string[];
  role: CustomerRole;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onRefresh: () => Promise<void>;
  onCopy: (text: string) => Promise<void>;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const PLATFORMS = ['Instagram', 'TikTok', 'LinkedIn', 'Facebook', 'YouTube', 'X'];

export function CalendarWorkspace({
  workspaceId,
  brand,
  posts,
  links,
  avoid,
  role,
  apiCall,
  notify,
  onRefresh,
  onCopy,
}: CalendarWorkspaceProps) {
  const mayWrite = roleCan(role, 'content');
  const mayDesign = roleCan(role, 'design');
  const mayApprove = roleCan(role, 'approve');
  /** Writers may remove their drafts, but not something that was approved or published. */
  const mayDelete = (status: string) => mayApprove || (mayWrite && ['draft', 'pending_review'].includes(status));
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [filter, setFilter] = useState<'all' | 'draft' | 'scheduled' | 'published'>('all');
  const [platformFilter, setPlatformFilter] = useState<string>('all');
  const [busy, setBusy] = useState(false);

  const now = new Date();
  const [monthCursor, setMonthCursor] = useState({ year: now.getUTCFullYear(), month: now.getUTCMonth() });
  const [editing, setEditing] = useState<CustomerPost | null>(null);
  const [editCaption, setEditCaption] = useState('');
  const [editHashtags, setEditHashtags] = useState('');
  const [editPlatform, setEditPlatform] = useState('Instagram');
  const [editDate, setEditDate] = useState('');
  const [editImageId, setEditImageId] = useState<string | null>(null);
  const [editVideoId, setEditVideoId] = useState<string | null>(null);
  const [editStatus, setEditStatus] = useState('draft');
  const [editTime, setEditTime] = useState('');
  const [sharing, setSharing] = useState<CustomerPost | null>(null);
  /** Approved, and on a network this app cannot post to by itself. */
  const byHand = (p: CustomerPost) => Boolean(p.approvedAt) && p.status === 'scheduled' && !goesOutAlone(links, p.platform);
  const auto = liveNetworks(links);
  const todayKey = formatLocalDateKey(now.getFullYear(), now.getMonth(), now.getDate());
  const due = posts.filter((p) => byHand(p) && p.scheduledFor && p.scheduledFor.slice(0, 10) <= todayKey).sort((a, b) => b.scheduledFor.localeCompare(a.scheduledFor));

  // Live updates normally bring the news. This is the safety net while a video is on its way.
  const sending = posts.some((p) => p.status === 'publishing');
  useEffect(() => {
    if (!sending) return;
    const timer = setInterval(() => void onRefresh(), 15_000);
    return () => clearInterval(timer);
  }, [sending, onRefresh]);

  const summary = useMemo(() => computePostStatusSummary(posts), [posts]);

  const filteredPosts = useMemo(
    () =>
      posts.filter(
        (p) =>
          (filter === 'all' || p.status === filter) &&
          (platformFilter === 'all' || p.platform === platformFilter),
      ),
    [filter, platformFilter, posts],
  );

  const grid = useMemo(
    () => buildMonthCalendarGrid(monthCursor.year, monthCursor.month, filteredPosts),
    [filteredPosts, monthCursor],
  );

  const visibleMonthPostCount = useMemo(
    () => grid.cells.reduce((acc, cell) => acc + (cell.inCurrentMonth ? cell.posts.length : 0), 0),
    [grid.cells],
  );

  const jumpTarget = useMemo(() => {
    if (visibleMonthPostCount > 0) return null;
    const dated = filteredPosts
      .map((p) => (p.scheduledFor || '').slice(0, 7))
      .filter((ym) => /^\d{4}-\d{2}$/.test(ym))
      .sort();
    if (dated.length === 0) return null;
    const curYm = `${monthCursor.year}-${String(monthCursor.month + 1).padStart(2, '0')}`;
    const targetYm = dated.find((ym) => ym > curYm) ?? dated[0];
    if (!targetYm || targetYm === curYm) return null;
    const [y, m] = targetYm.split('-').map(Number);
    const count = dated.filter((ym) => ym === targetYm).length;
    const label = new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-US', {
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
    return { year: y, month: m - 1, count, label };
  }, [filteredPosts, monthCursor, visibleMonthPostCount]);

  const shiftMonth = (delta: number) => {
    const next = new Date(Date.UTC(monthCursor.year, monthCursor.month + delta, 1));
    setMonthCursor({ year: next.getUTCFullYear(), month: next.getUTCMonth() });
  };

  const openEditor = (p: CustomerPost) => {
    setEditing(p);
    setEditCaption(p.caption);
    setEditHashtags(p.hashtags || '');
    setEditPlatform(p.platform);
    setEditDate(splitSchedule(p.scheduledFor || '').day);
    setEditTime(splitSchedule(p.scheduledFor || '').time);
    setEditStatus(p.status);
    setEditImageId(p.imageId);
    setEditVideoId(p.videoId);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editCaption.trim()) return;
    const old = splitSchedule(editing.scheduledFor || '');
    const scheduleChanged = old.day !== editDate || (editDate !== '' && old.time !== editTime);
    setBusy(true);
    try {
      await apiCall(`/api/customer/posts/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          workspaceId,
          ...(mayWrite && { platform: editPlatform, caption: editCaption.trim(), hashtags: editHashtags.trim() }),
          // Only when changed: someone in another time zone must not move the post by saving a text.
          ...(scheduleChanged ? { scheduledFor: joinSchedule(editDate, editTime) } : {}),
          imageId: editImageId,
          videoId: editVideoId,
          // "failed" and "publishing" are set by the publisher and cannot be sent back.
          ...(!mayWrite || ['failed', 'publishing'].includes(editStatus) ? {} : { status: editStatus }),
        }),
      });
      setEditing(null);
      notify('Post updated.', 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update post.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleQuickStatus = async (postId: string, status: string) => {
    try {
      await apiCall(`/api/customer/posts/${postId}`, {
        method: 'PATCH',
        body: JSON.stringify({ workspaceId, status }),
      });
      notify(`Post marked as ${status}.`, 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update post.', 'error');
    }
  };

  const handlePublish = async ({ id: postId, platform }: CustomerPost) => {
    if (!window.confirm(`Publish this post to ${platform} now? Everyone will be able to see it.`)) return;
    setBusy(true);
    try {
      const { post } = await apiCall(`/api/customer/posts/${postId}/publish`, { method: 'POST', body: JSON.stringify({ workspaceId }) });
      notify(post.status === 'publishing' ? `Your post is on its way to ${platform}. This can take a few minutes.` : `Published to ${platform}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not publish this post.', 'error');
    } finally {
      await onRefresh();
      setBusy(false);
    }
  };

  const handleDelete = async (postId: string) => {
    setBusy(true);
    try {
      await apiCall(`/api/customer/posts/${postId}?workspaceId=${encodeURIComponent(workspaceId)}`, {
        method: 'DELETE',
      });
      if (editing?.id === postId) setEditing(null);
      notify('Post removed.', 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not remove post.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleBulkApprove = async () => {
    if (summary.draft === 0) return;
    setBusy(true);
    try {
      const res = await apiCall('/api/customer/posts/bulk-approve', {
        method: 'POST',
        body: JSON.stringify({ workspaceId }),
      });
      notify(`Approved ${res.approvedCount ?? 0} draft(s) to scheduled.`, 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Bulk approve failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const undated = posts.filter((p) => !/^\d{4}-\d{2}-\d{2}/.test(p.scheduledFor)).length;
  const drafts = posts.filter((p) => p.status === 'draft');
  const handleSendToClient = async () => {
    setBusy(true);
    try {
      const res = await apiCall('/api/customer/posts/send-to-client', { method: 'POST', body: JSON.stringify({ workspaceId, postIds: drafts.map((p) => p.id).slice(0, 60) }) });
      notify(`Sent for review: ${res.sent}`, 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Something went wrong.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    const csv = buildCsv(
      ['scheduledFor', 'platform', 'handle', 'status', 'caption', 'hashtags', 'publishMode'],
      filteredPosts.map((p) => [p.scheduledFor, p.platform, p.handle, p.status, p.caption, p.hashtags, p.publishMode]),
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(brand.name || 'brand').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-calendar.csv`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Calendar CSV downloaded.', 'success');
  };

  const cardCls = 'panel';
  const inputCls =
    'w-full field px-3 py-2 text-sm text-slate-900 dark:text-slate-100';
  const btnSecondaryCls =
    'inline-flex items-center justify-center gap-1.5 btn-quiet px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer disabled:opacity-50';
  const btnPrimaryCls =
    'inline-flex items-center justify-center gap-1.5 btn-main px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50';

  const statusTone = (st: string) =>
    st === 'scheduled'
      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
      : st === 'published'
        ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
        : st === 'failed'
        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';

  const liveScore = editing && canCheckWriting(editCaption) ? scoreConversionCopy(editCaption, editPlatform) : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Content Calendar</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {summary.total} total · {summary.draft} drafts · {summary.scheduled} scheduled · {summary.published} published.
            <span className="block">{auto.length > 0 ? `Approved posts for ${auto.join(', ')} go out by themselves. For the others, press “Post it” on your phone.` : 'Press “Post it” on your phone to share an approved post.'}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {mayWrite && drafts.length > 0 && (
            <button type="button" disabled={busy} onClick={() => void handleSendToClient()} className={btnSecondaryCls}>
              <Send className="h-3.5 w-3.5" />
              Send drafts for review ({drafts.length})
            </button>
          )}
          {mayApprove && summary.draft > 0 && (
            <button type="button" disabled={busy} onClick={() => void handleBulkApprove()} className={btnPrimaryCls}>
              <CheckCheck className="h-3.5 w-3.5" />
              Approve All Drafts ({summary.draft})
            </button>
          )}
          <button type="button" onClick={handleExportCsv} className={btnSecondaryCls}>
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {due.length > 0 && (
        <section aria-label="Ready to post" className="panel space-y-3 p-4">
          <h2 className="font-display text-base font-semibold">Ready to post ({due.length})</h2>
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {due.slice(0, 5).map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                {p.imageId && <img src={pictureUrl(p.imageId, true)} alt="" loading="lazy" className="h-11 w-11 shrink-0 rounded-lg object-cover" />}
                {p.videoId && <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-slate-900 text-slate-100"><Film className="h-4 w-4" /></span>}
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">{p.platform} · {scheduleText(p.scheduledFor)}</p>
                  <p dir="auto" className="truncate text-sm">{p.caption}</p>
                </div>
                <button type="button" onClick={() => setSharing(p)} className={`${btnPrimaryCls} min-h-10`}><Share2 className="h-3.5 w-3.5" /> Post it</button>
              </li>
            ))}
          </ul>
          {due.length > 5 && <p className="text-xs text-slate-500 dark:text-slate-400">The newest five. You find the older ones in the list below.</p>}
        </section>
      )}

      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80">
            {(['all', 'draft', 'scheduled', 'published'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilter(st)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize cursor-pointer ${
                  filter === st ? 'seg-on' : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
          <select
            aria-label="Filter by platform"
            value={platformFilter}
            onChange={(e) => setPlatformFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
          >
            <option value="all">All channels</option>
            {PLATFORMS.map((pl) => (
              <option key={pl} value={pl}>
                {pl}
              </option>
            ))}
          </select>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
              viewMode === 'grid' ? 'seg-on' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <CalendarIcon className="h-3.5 w-3.5" />
            Month Grid
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
              viewMode === 'list' ? 'seg-on' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <List className="h-3.5 w-3.5" />
            List
          </button>
        </div>
      </div>

      {/* MONTH GRID VIEW */}
      {viewMode === 'grid' ? (
        <div className="space-y-4">
          {undated > 0 && (
            <p className="text-sm">
              Posts without a day: {undated}. <button type="button" onClick={() => setViewMode('list')} className="cursor-pointer font-semibold underline underline-offset-2">Show them in the list</button>
            </p>
          )}
          <div className={`${cardCls} overflow-hidden`}>
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <button type="button" onClick={() => shiftMonth(-1)} aria-label="Previous month" className={btnSecondaryCls}>
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <h2 className="font-display text-sm sm:text-base font-bold">{grid.label}</h2>
                {jumpTarget && (
                  <button
                    type="button"
                    onClick={() => setMonthCursor({ year: jumpTarget.year, month: jumpTarget.month })}
                    className="text-xs font-semibold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
                  >
                    {jumpTarget.count} post{jumpTarget.count === 1 ? '' : 's'} in {jumpTarget.label} →
                  </button>
                )}
              </div>
              <button type="button" onClick={() => shiftMonth(1)} aria-label="Next month" className={btnSecondaryCls}>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-x-auto">
              <div className="min-w-[680px]">
                <div className="grid grid-cols-7 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
                  {WEEKDAYS.map((d) => (
                    <div key={d} className="py-2 px-2 text-center text-[11px] font-semibold text-slate-500">
                      {d}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7 divide-x divide-y divide-slate-200 dark:divide-slate-800">
                  {grid.cells.map((cell) => (
                    <div
                      key={cell.dateKey}
                      className={`min-h-[104px] p-1.5 space-y-1 ${
                        cell.inCurrentMonth ? 'bg-white dark:bg-slate-900/60' : 'bg-slate-50/70 dark:bg-slate-950/40 text-slate-400'
                      }`}
                    >
                      <div className="flex items-center justify-between px-1">
                        <span
                          className={`text-[11px] font-mono tabular-nums ${
                            cell.isToday
                              ? 'px-1.5 py-0.5 rounded-md bg-orange-500 text-white font-bold'
                              : cell.inCurrentMonth
                                ? 'text-slate-600 dark:text-slate-300'
                                : 'text-slate-400'
                          }`}
                        >
                          {cell.dayNumber}
                        </span>
                      </div>
                      {cell.posts.slice(0, 3).map((post) => (
                        <button
                          key={post.id}
                          type="button"
                          onClick={() => openEditor(post as CustomerPost)}
                          className={`w-full text-start rounded-md border px-1.5 py-1 text-[10px] leading-tight truncate cursor-pointer hover:opacity-85 ${statusTone(post.status)}`}
                        >
                          <span className="font-semibold">{splitSchedule(post.scheduledFor ?? '').time} {post.platform.slice(0, 2)}:</span> {post.caption}
                        </button>
                      ))}
                      {cell.posts.length > 3 && (
                        <div className="text-[10px] text-slate-500 px-1">+{cell.posts.length - 3} more</div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {grid.unscheduledPosts.length > 0 && (
            <div className={`${cardCls} p-4 space-y-2`}>
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Unscheduled drafts ({grid.unscheduledPosts.length}) — click to assign a publish date
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {grid.unscheduledPosts.map((post) => (
                  <button
                    key={post.id}
                    type="button"
                    onClick={() => openEditor(post as CustomerPost)}
                    className={`text-start rounded-lg border p-2.5 text-xs hover:border-orange-500 cursor-pointer ${statusTone(post.status)}`}
                  >
                    <div className="font-semibold">{post.platform} · {post.status}</div>
                    <div className="line-clamp-2 mt-1 opacity-90">{post.caption}</div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* LIST VIEW */
        <div className={`${cardCls} overflow-x-auto`}>
          {filteredPosts.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No posts match this filter yet.
            </div>
          ) : (
            <table className="w-full text-start text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-medium">Date</th>
                  <th className="py-3 px-4 font-medium">Channel</th>
                  <th className="py-3 px-4 font-medium">Caption</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-end">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredPosts.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono text-xs tabular-nums whitespace-nowrap">{scheduleText(p.scheduledFor || '') || '—'}</td>
                    <td className="py-3 px-4 whitespace-nowrap">{p.platform}</td>
                    <td className="py-3 px-4 max-w-md">
                      <div className="flex items-start gap-2">
                        {p.imageId && <img src={pictureUrl(p.imageId, true)} alt="" loading="lazy" className="h-9 w-9 shrink-0 rounded object-cover" />}
                        {p.videoId && <span title="With a video" className="grid h-9 w-9 shrink-0 place-items-center rounded bg-slate-900 text-slate-100"><Film className="h-4 w-4" /><span className="sr-only">With a video</span></span>}
                        <div className="line-clamp-2 text-slate-800 dark:text-slate-200">{p.caption}</div>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {p.status === 'publishing' ? <span className="whitespace-nowrap">{p.videoId ? 'Sending the video…' : 'Sending the post…'}</span> : <span className="capitalize whitespace-nowrap">{p.status.replace('_', ' ')}</span>}
                      <QualityChip post={p} />
                      {p.publishError && <div className="mt-1 max-w-[14rem] text-rose-600 dark:text-rose-400">{p.publishError}</div>}
                    </td>
                    <td className="py-3 px-4 text-end whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {p.publishedUrl && (
                          <a href={p.publishedUrl} target="_blank" rel="noreferrer" className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline">
                            View post
                          </a>
                        )}
                        {mayApprove && goesOutAlone(links, p.platform) && p.approvedAt && ['scheduled', 'failed'].includes(p.status) && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handlePublish(p)}
                            className="text-xs font-semibold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer disabled:opacity-50"
                          >
                            {p.status === 'failed' ? 'Try again' : 'Publish now'}
                          </button>
                        )}
                        {!mayApprove && mayWrite && p.status === 'draft' && (
                          <button
                            type="button"
                            onClick={() => void handleQuickStatus(p.id, 'pending_review')}
                            className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                          >
                            Send for review
                          </button>
                        )}
                        {mayApprove && (['draft', 'pending_review'].includes(p.status) || (p.status === 'scheduled' && !p.approvedAt)) && (
                          <button
                            type="button"
                            onClick={() => void handleQuickStatus(p.id, 'scheduled')}
                            className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                          >
                            Approve
                          </button>
                        )}
                        {byHand(p) && <button type="button" onClick={() => setSharing(p)} className="text-xs font-semibold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer">Post it</button>}
                        <button type="button" onClick={() => openEditor(p)} aria-label="Edit post" className="p-1 text-slate-500 hover:text-orange-500 cursor-pointer">
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" onClick={() => void onCopy(`${p.caption}\n\n${p.hashtags}`)} aria-label="Copy caption" className="p-1 text-slate-500 hover:text-orange-500 cursor-pointer">
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        {mayDelete(p.status) && (
                          <button type="button" onClick={() => void handleDelete(p.id)} aria-label="Delete post" className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {sharing && (
        <PostShare
          key={sharing.id}
          workspaceId={workspaceId}
          post={sharing}
          mayFinish={mayApprove}
          apiCall={apiCall}
          onClose={() => setSharing(null)}
          onPosted={() => {
            setSharing(null);
            notify('Marked as published.', 'success');
            void onRefresh();
          }}
        />
      )}

      {/* INLINE EDIT & PREVIEW MODAL */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <EditDialog label="Edit post" onClose={() => setEditing(null)}>
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-display text-base font-bold">Edit Post &amp; Preview</h3>
              <button type="button" onClick={() => setEditing(null)} aria-label="Close editor" className="p-1 text-slate-400 hover:text-white cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 items-start gap-6 p-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <form onSubmit={handleSaveEdit} className="min-w-0 space-y-4">
              <fieldset disabled={!mayWrite} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Channel</label>
                  <select value={editPlatform} onChange={(e) => setEditPlatform(e.target.value)} className={inputCls}>
                    {PLATFORMS.map((pl) => (
                      <option key={pl} value={pl}>
                        {pl}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="edit-day" className="block text-xs text-slate-500 mb-1">Day</label>
                  <input id="edit-day" type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label htmlFor="edit-time" className="block text-xs text-slate-500 mb-1">Time</label>
                  <input id="edit-time" type="time" disabled={!editDate} value={editTime} onChange={(e) => setEditTime(e.target.value)} className={`${inputCls} disabled:opacity-50`} />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Status</label>
                  <select value={editStatus} onChange={(e) => setEditStatus(e.target.value)} className={inputCls}>
                    <option value="draft">Draft</option>
                    <option value="pending_review">Pending review</option>
                    {(mayApprove || editing.status === 'scheduled') && <option value="scheduled">Approved &amp; scheduled</option>}
                    {(mayApprove || editing.status === 'published') && <option value="published">Published by me</option>}
                    {['failed', 'publishing'].includes(editStatus) && <option value={editStatus}>{editStatus}</option>}
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-slate-500">Caption</label>
                  {liveScore && (
                    <span className="font-mono text-xs tabular-nums text-slate-500">
                      Writing check: <strong className={liveScore.score >= 70 ? 'text-emerald-500' : 'text-amber-500'}>{liveScore.score}/100</strong>
                    </span>
                  )}
                </div>
                <textarea rows={5} dir="auto" required value={editCaption} onChange={(e) => setEditCaption(e.target.value)} className={inputCls} />
                {checkPost(editPlatform, { caption: editCaption, hashtags: editHashtags, imageId: editImageId, videoId: editVideoId }).map((c) => (
                  <p key={c.text} className={`mt-1.5 text-xs ${c.level === 'problem' ? 'font-semibold text-rose-700 dark:text-rose-300' : 'text-slate-600 dark:text-slate-400'}`}>{c.text}</p>
                ))}
              </div>

              {findAvoided(`${editCaption} ${editHashtags}`, avoid).length > 0 && <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">Your Brand Kit says to avoid: {findAvoided(`${editCaption} ${editHashtags}`, avoid).join(', ')}</p>}
              {mayWrite && editStatus !== 'published' && (
                <PageLinkPicker workspaceId={workspaceId} postId={editing.id} caption={editCaption} apiCall={apiCall} onAdd={(url) => setEditCaption((c) => `${c.trimEnd()}\n\n${url}`)} />
              )}

              <div>
                <label className="block text-xs text-slate-500 mb-1">Hashtags</label>
                <input dir="auto" value={editHashtags} onChange={(e) => setEditHashtags(e.target.value)} className={inputCls} placeholder="#growth #marketing" />
              </div>

              </fieldset>
              <fieldset disabled={!mayWrite && !mayDesign} className="space-y-4">
              {(mayWrite || mayDesign) && <PicturePicker mayUpload={mayDesign} workspaceId={workspaceId} label="Picture" value={editImageId} apiCall={apiCall} onChange={(p) => { setEditImageId(p?.id ?? null); if (p) setEditVideoId(null); }} />}
              {(mayWrite || mayDesign) && <VideoPicker workspaceId={workspaceId} value={editVideoId} apiCall={apiCall} onChange={(id) => { setEditVideoId(id); if (id) setEditImageId(null); }} />}

              {!mayApprove && (mayWrite || mayDesign) && editing.approvedAt && (
                <p className="text-xs text-amber-600 dark:text-amber-400">This post is approved. If you change it, it goes back for review.</p>
              )}
              </fieldset>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  disabled={busy || !mayDelete(editing.status)}
                  onClick={() => void handleDelete(editing.id)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-500 hover:underline cursor-pointer disabled:invisible"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Post
                </button>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => void onCopy(`${editCaption}\n\n${editHashtags}`)} className={btnSecondaryCls}>
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </button>
                  {editImageId && (
                    <a href={pictureUrl(editImageId)} download className={btnSecondaryCls}>
                      <Download className="h-3.5 w-3.5" />
                      Picture
                    </a>
                  )}
                  {(mayWrite || mayDesign) && (
                    <button type="submit" disabled={busy} className={btnPrimaryCls}>
                      {busy ? 'Saving…' : 'Save Changes'}
                    </button>
                  )}
                </div>
              </div>
            </form>
            <PostPreview auto={goesOutAlone(links, editPlatform)} platform={editPlatform} brand={brand} caption={editCaption} hashtags={editHashtags} imageId={editImageId} videoId={editVideoId} workspaceId={workspaceId} />
            <div className="min-w-0 space-y-4 lg:col-span-2">
              <PostCheck workspaceId={workspaceId} post={posts.find((p) => p.id === editing.id) ?? editing} mayCheck={mayWrite} apiCall={apiCall} notify={notify} onChecked={onRefresh} />
              <PostDiscussion
                workspaceId={workspaceId}
                postId={editing.id}
                canComment={mayWrite || mayDesign}
                canRequestChanges={mayApprove && ['draft', 'pending_review', 'scheduled', 'failed'].includes(editing.status)}
                apiCall={apiCall}
                notify={notify}
                onSentBack={() => {
                  setEditing(null);
                  void onRefresh();
                }}
              />
            </div>
            </div>
          </EditDialog>
        </div>
      )}
    </div>
  );
}

function EditDialog({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  const box = useDialog(onClose);
  return (
    <div ref={box} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} className="w-full max-w-4xl max-h-[92dvh] overflow-y-auto panel shadow-2xl outline-none">
      {children}
    </div>
  );
}
