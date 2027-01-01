import React, { useState } from 'react';
import { Plus, Sparkles, Calendar, Video, Image as ImageIcon, CheckCircle2, Upload, Trash2, Share2, Download, Copy, Edit3, Music } from 'lucide-react';
import { buildCsv } from '../../utils/importExport.ts';
import {
  HonestNotice,
  ModalShell,
  PageHeader,
  Panel,
  StatusBadge,
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
  type ModuleProps,
} from './shared.tsx';
import { copyText } from '../../utils/copyText.ts';

export function SocialMediaModule({ data, onRefresh, apiCall, notify, onOpenImport }: ModuleProps) {
  const [tab, setTab] = useState<'calendar' | 'accounts' | 'inbox'>('calendar');
  const [platform, setPlatform] = useState('LinkedIn');
  const [platformFilter, setPlatformFilter] = useState('all');
  const [caption, setCaption] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');
  const [aiTopic, setAiTopic] = useState('');
  const [generatingPost, setGeneratingPost] = useState(false);
  const [editingPost, setEditingPost] = useState<{ id: string; platform: string; caption: string; hashtags: string; scheduledFor: string } | null>(null);
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [accountForm, setAccountForm] = useState({ handle: '', notes: '' });

  const visiblePosts = data.posts.filter((p) => platformFilter === 'all' || p.platform === platformFilter);

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!caption.trim()) return;
    await apiCall('/api/resources/posts', {
      method: 'POST',
      body: JSON.stringify({
        workspaceId: data.activeWorkspaceId,
        platform,
        handle: data.socialAccounts.find((s) => s.platform === platform)?.handle || '@multiverse_advance',
        caption: caption.trim(),
        scheduledFor,
        status: 'draft',
      }),
    });
    setCaption('');
    notify('Saved as manual_draft (external social API not connected).', 'info');
    await onRefresh();
  };

  return (
    <div>
      <PageHeader
        title="08 · Social Media Management"
        subtitle="Account readiness, content calendar, draft import, manual composer, and honest inbox state."
        actions={
          <>
            <button
              type="button"
              onClick={() => {
                const csv = buildCsv(
                  ['platform', 'handle', 'scheduledFor', 'status', 'caption', 'hashtags'],
                  data.posts.map((p) => [p.platform, p.handle, p.scheduledFor, p.status, p.caption, p.hashtags]),
                );
                const blob = new Blob([csv], { type: 'text/csv' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a'); a.href = url; a.download = 'multiverse-social-calendar.csv'; a.click();
                URL.revokeObjectURL(url);
              }}
              className={btnSecondaryCls}
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
            <button type="button" onClick={() => onOpenImport?.('posts')} className={btnSecondaryCls}>
              <Upload className="h-3.5 w-3.5" /> Import Drafts CSV
            </button>
          </>
        }
      />
      <HonestNotice
        title="External Social APIs Not Connected"
        message="Official Instagram, LinkedIn, X, YouTube, Facebook, and TikTok publishing credentials (or a Postiz bridge) are not configured. Posts save as manual drafts for export and human publishing."
      />

      <div className="flex gap-2 mb-4">
        {(['calendar', 'accounts', 'inbox'] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize cursor-pointer ${tab === t ? 'bg-orange-500 text-white' : 'bg-[#0c1322] border border-slate-700/60 text-slate-300'}`}>
            {t}
          </button>
        ))}
      </div>

      {tab === 'accounts' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {data.socialAccounts.map((acc) => {
            const isEditing = editingAccountId === acc.id;
            return (
              <Panel key={acc.id} className="p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-bold text-white">{acc.platform}</div>
                  <div className="flex items-center gap-1.5">
                    <StatusBadge status={acc.connectionStatus} />
                    {!isEditing && (
                      <button aria-label="Edit handle & notes"
                        type="button"
                        onClick={() => {
                          setEditingAccountId(acc.id);
                          setAccountForm({ handle: acc.handle, notes: acc.notes || '' });
                        }}
                        className="text-slate-400 hover:text-sky-400 cursor-pointer"
                        title="Edit handle & notes"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                {isEditing ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await apiCall(`/api/resources/social-accounts/${acc.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ workspaceId: data.activeWorkspaceId, handle: accountForm.handle.trim(), notes: accountForm.notes.trim() }),
                      });
                      setEditingAccountId(null);
                      notify(`${acc.platform} account details updated.`, 'success');
                      await onRefresh();
                    }}
                    className="space-y-2"
                  >
                    <input required value={accountForm.handle} onChange={(e) => setAccountForm((p) => ({ ...p, handle: e.target.value }))} className={inputCls} placeholder="@handle" />
                    <textarea rows={2} value={accountForm.notes} onChange={(e) => setAccountForm((p) => ({ ...p, notes: e.target.value }))} className={inputCls} placeholder="Account notes" />
                    <div className="flex justify-end gap-1.5">
                      <button type="button" onClick={() => setEditingAccountId(null)} className={btnSecondaryCls}>Cancel</button>
                      <button type="submit" className={btnPrimaryCls}>Save</button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="text-[11px] font-mono text-slate-400">{acc.handle}</div>
                    <p className="text-[10px] text-slate-500">{acc.notes}</p>
                  </>
                )}
              </Panel>
            );
          })}
        </div>
      )}

      {tab === 'inbox' && (
        <Panel className="p-6 text-center text-xs text-slate-400">
          Unified Social Inbox is awaiting connected official API credentials (Instagram, LinkedIn, X, Facebook, YouTube, TikTok). Zero fabricated comments or DMs are displayed.
        </Panel>
      )}

      {tab === 'calendar' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Panel className="lg:col-span-4 p-4 space-y-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!aiTopic.trim()) return;
                setGeneratingPost(true);
                try {
                  const res = await apiCall('/api/social/generate-post', {
                    method: 'POST',
                    body: JSON.stringify({ workspaceId: data.activeWorkspaceId, platform, topic: aiTopic.trim(), scheduledFor }),
                  });
                  setAiTopic('');
                  notify(`AI post drafted via ${res.provider}.`, 'success');
                  await onRefresh();
                } catch (err) {
                  notify(err instanceof Error ? err.message : 'AI draft failed', 'error');
                } finally {
                  setGeneratingPost(false);
                }
              }}
              className="space-y-2.5 pb-4 border-b border-slate-800"
            >
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-sky-400" /> AI Post Generator (Brand + RAG)
              </h3>
              <select value={platform} onChange={(e) => setPlatform(e.target.value)} className={inputCls}>
                {data.socialAccounts.map((s) => <option key={s.id} value={s.platform}>{s.platform}</option>)}
              </select>
              <input required value={aiTopic} onChange={(e) => setAiTopic(e.target.value)} className={inputCls} placeholder="Topic or launch announcement…" />
              <button type="submit" disabled={generatingPost} className={`${btnPrimaryCls} w-full justify-center`}>
                <Sparkles className="h-3.5 w-3.5" /> {generatingPost ? 'Drafting…' : 'Generate Draft'}
              </button>
            </form>
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-1.5">
              <Calendar className="h-4 w-4 text-orange-400" /> Manual Draft Composer
            </h3>
            <form onSubmit={handleSaveDraft} className="space-y-3">
              <textarea rows={3} required value={caption} onChange={(e) => setCaption(e.target.value)} className={inputCls} placeholder="Write draft copy for approval and manual publishing…" />
              <input type="date" value={scheduledFor} onChange={(e) => setScheduledFor(e.target.value)} className={inputCls} />
              <button type="submit" className={`${btnSecondaryCls} w-full justify-center`}><Plus className="h-3.5 w-3.5" /> Save Manual Draft</button>
            </form>
          </Panel>

          <Panel className="lg:col-span-8 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h3 className="font-display text-sm font-bold text-white">Content Calendar &amp; Drafts ({visiblePosts.length}/{data.posts.length})</h3>
              <select value={platformFilter} onChange={(e) => setPlatformFilter(e.target.value)} className={`${inputCls} max-w-[160px]`}>
                <option value="all">All Platforms</option>
                {Array.from(new Set(data.socialAccounts.map((s) => s.platform))).map((pl) => (
                  <option key={pl} value={pl}>{pl}</option>
                ))}
              </select>
            </div>
            {visiblePosts.map((p) => (
              <div key={p.id} className="rounded-xl border border-slate-800 bg-[#070b15] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-white">{p.platform} · <span className="font-mono text-slate-400">{p.handle}</span></div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-mono text-slate-500">{p.scheduledFor || 'Unscheduled'}</span>
                    <select
                      value={p.status}
                      onChange={async (e) => {
                        await apiCall(`/api/resources/posts/${p.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ workspaceId: data.activeWorkspaceId, status: e.target.value }),
                        });
                        notify('Post status updated.', 'success');
                        await onRefresh();
                      }}
                      className="rounded-lg bg-[#0c1322] border border-slate-700 px-2 py-0.5 text-[10px] uppercase text-slate-200"
                    >
                      <option value="draft">Draft</option>
                      <option value="pending_review">Approved / Review</option>
                      <option value="scheduled">Scheduled</option>
                      <option value="published">Published (Manual)</option>
                    </select>
                    <StatusBadge status={p.publishMode} />
                    <button aria-label="Edit post"
                      type="button"
                      onClick={() => setEditingPost({ id: p.id, platform: p.platform, caption: p.caption, hashtags: p.hashtags || '', scheduledFor: p.scheduledFor || '' })}
                      className="text-slate-400 hover:text-orange-400 cursor-pointer"
                      title="Edit post"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button aria-label="Copy post caption & hashtags"
                      type="button"
                      onClick={async () => {
                        void copyText(`${p.caption}${p.hashtags ? `\n\n${p.hashtags}` : ''}`).then((ok) => (ok ? notify('Post copy copied to clipboard.', 'success') : notify('Your browser does not allow copying. Select the text and copy it yourself.', 'error')));
                      }}
                      className="text-slate-400 hover:text-sky-400 cursor-pointer"
                      title="Copy post caption & hashtags"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button aria-label="Delete"
                      type="button"
                      onClick={async () => {
                        await apiCall(`/api/resources/posts/${p.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' });
                        notify('Draft removed.', 'info');
                        await onRefresh();
                      }}
                      className="text-slate-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <p className="text-xs text-slate-300 mt-1.5 whitespace-pre-wrap">{p.caption}</p>
                {p.hashtags && (
                  <div className="text-[10px] font-mono text-sky-400 mt-1">{p.hashtags}</div>
                )}
              </div>
            ))}
          </Panel>
        </div>
      )}

      {editingPost && (
        <ModalShell title={`Edit ${editingPost.platform} Draft`} onClose={() => setEditingPost(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiCall(`/api/resources/posts/${editingPost.id}`, {
                method: 'PATCH',
                body: JSON.stringify({
                  workspaceId: data.activeWorkspaceId,
                  caption: editingPost.caption,
                  hashtags: editingPost.hashtags,
                  scheduledFor: editingPost.scheduledFor,
                }),
              });
              setEditingPost(null);
              notify('Post updated.', 'success');
              await onRefresh();
            }}
            className="space-y-3 text-xs"
          >
            <textarea required rows={5} value={editingPost.caption} onChange={(e) => setEditingPost((p) => (p ? { ...p, caption: e.target.value } : null))} className={inputCls} placeholder="Caption" />
            <input value={editingPost.hashtags} onChange={(e) => setEditingPost((p) => (p ? { ...p, hashtags: e.target.value } : null))} className={inputCls} placeholder="#hashtags" />
            <input type="date" value={editingPost.scheduledFor} onChange={(e) => setEditingPost((p) => (p ? { ...p, scheduledFor: e.target.value } : null))} className={inputCls} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingPost(null)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Save Post</button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}

export function ContentStudioModule({ data, onRefresh, apiCall, notify }: ModuleProps) {
  const [tab, setTab] = useState<'writer' | 'brands' | 'media'>('writer');
  const [statusFilter, setStatusFilter] = useState('all');
  const [title, setTitle] = useState('');
  const [assetType, setAssetType] = useState('article');
  const [prompt, setPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [brandName, setBrandName] = useState('');
  const [brandTone, setBrandTone] = useState('Executive and clear');
  const [brandColor, setBrandColor] = useState('#f97316');
  const [editingAsset, setEditingAsset] = useState<{ id: string; title: string; body: string; status: string } | null>(null);
  const [editingBrandId, setEditingBrandId] = useState<string | null>(null);
  const [brandEditForm, setBrandEditForm] = useState({ toneOfVoice: '', primaryColor: '#f97316' });
  const [mediaBusyId, setMediaBusyId] = useState<string | null>(null);
  const [creativePack, setCreativePack] = useState<{ assetId: string; kind: string; data: Record<string, unknown> } | null>(null);

  const visibleAssets = data.contentAssets.filter((a) => statusFilter === 'all' || a.status === statusFilter);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !prompt.trim()) return;
    setGenerating(true);
    try {
      await apiCall('/api/content/generate', {
        method: 'POST',
        body: JSON.stringify({ workspaceId: data.activeWorkspaceId, title: title.trim(), assetType, brandName: data.brands[0]?.name || 'MULTIVERSE ADVANCE', prompt: prompt.trim() }),
      });
      setTitle(''); setPrompt('');
      notify('AI draft created and moved to AI Review.', 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Generation failed', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleAddBrand = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiCall('/api/resources/brands', {
      method: 'POST',
      body: JSON.stringify({ workspaceId: data.activeWorkspaceId, name: brandName, toneOfVoice: brandTone, primaryColor: brandColor }),
    });
    setBrandName('');
    notify('Brand kit saved.', 'success');
    await onRefresh();
  };

  return (
    <div>
      <PageHeader
        title="09 · Content Studio"
        subtitle="AI Content Writer powered by your active AI provider & Knowledge Base, brand kit management, and approval workflow."
      />
      <HonestNotice
        tone="sky"
        title="Multimodal & Open-Source Rendering Ready"
        message="Generate Video Storyboards & Soundtrack Briefs inline on any asset below. Full binary rendering connects to self-hosted open-source endpoints (IMAGE_GEN_BASE_URL, VIDEO_GEN_BASE_URL, MUSIC_GEN_BASE_URL) in Settings → AI Platform."
      />

      <div className="flex gap-2 mb-4">
        {(['writer', 'brands', 'media'] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize cursor-pointer ${tab === t ? 'bg-orange-500 text-white' : 'bg-[#0c1322] border border-slate-700/60 text-slate-300'}`}>
            {t}
          </button>
        ))}
      </div>

      {tab === 'writer' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Panel className="lg:col-span-4 p-4">
            <h3 className="font-display text-sm font-bold text-white mb-3 flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-orange-400" /> AI Content Writer
            </h3>
            <form onSubmit={handleGenerate} className="space-y-3">
              <input required value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} placeholder="Asset Title" />
              <select value={assetType} onChange={(e) => setAssetType(e.target.value)} className={inputCls}>
                <option value="article">Article / Blog Post</option>
                <option value="caption">Social Caption</option>
                <option value="video_script">Video Script (Brief)</option>
                <option value="image_prompt">Image Prompt (Brief)</option>
                <option value="ad_copy">Ad Copy</option>
                <option value="email">Email Sequence</option>
              </select>
              <textarea required rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)} className={inputCls} placeholder="Describe target audience, objective, and key facts…" />
              <button type="submit" disabled={generating} className={`${btnPrimaryCls} w-full justify-center`}>
                <Sparkles className="h-3.5 w-3.5" /> {generating ? 'Writing Draft…' : 'Generate Draft'}
              </button>
            </form>
          </Panel>

          <Panel className="lg:col-span-8 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-white">Content Library ({visibleAssets.length}/{data.contentAssets.length})</h3>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={`${inputCls} max-w-[150px]`}>
                <option value="all">All Statuses</option>
                <option value="draft">Draft</option>
                <option value="ai_review">AI Review</option>
                <option value="approved">Approved</option>
              </select>
            </div>
            {visibleAssets.map((asset) => (
              <div key={asset.id} className="rounded-xl border border-slate-800 bg-[#070b15] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-sm font-bold text-white">{asset.title}</span>
                    <span className="ml-2 font-mono text-[10px] text-slate-500 uppercase">{asset.assetType} · v{asset.version}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={asset.status} />
                    {asset.status !== 'approved' && (
                      <button type="button" onClick={async () => {
                        await apiCall(`/api/resources/content-assets/${asset.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, status: 'approved' }) });
                        notify('Asset approved.', 'success');
                        await onRefresh();
                      }} className={btnSecondaryCls}>
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Approve
                      </button>
                    )}
                    <button aria-label="Edit asset"
                      type="button"
                      onClick={() => setEditingAsset({ id: asset.id, title: asset.title, body: asset.body, status: asset.status })}
                      className="text-slate-400 hover:text-orange-400 cursor-pointer"
                      title="Edit asset"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button aria-label="Copy content"
                      type="button"
                      onClick={async () => {
                        void copyText(`# ${asset.title}\n\n${asset.body}`).then((ok) => (ok ? notify('Asset copied to clipboard.', 'success') : notify('Your browser does not allow copying. Select the text and copy it yourself.', 'error')));
                      }}
                      className="text-slate-400 hover:text-sky-400 cursor-pointer"
                      title="Copy content"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button aria-label="Export Markdown"
                      type="button"
                      onClick={() => {
                        const slug = asset.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'asset';
                        const blob = new Blob([`# ${asset.title}\n\n${asset.body}`], { type: 'text/markdown' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a'); a.href = url; a.download = `${slug}.md`; a.click();
                        URL.revokeObjectURL(url);
                        notify(`Exported ${slug}.md`, 'success');
                      }}
                      className="text-slate-400 hover:text-emerald-400 cursor-pointer"
                      title="Export Markdown"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" onClick={async () => {
                      await apiCall('/api/resources/posts', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, platform: 'LinkedIn', handle: '@multiverse_advance', caption: asset.body.slice(0, 600), status: 'draft' }) });
                      notify('Copied to Social Media manual drafts.', 'info');
                      await onRefresh();
                    }} className={btnSecondaryCls} title="Send to Social Drafts">
                      <Share2 className="h-3.5 w-3.5" /> Draft Post
                    </button>
                    <button
                      type="button"
                      disabled={mediaBusyId === `sb-${asset.id}`}
                      onClick={async () => {
                        setMediaBusyId(`sb-${asset.id}`);
                        try {
                          const res = await apiCall('/api/media/storyboard', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, brief: `${asset.title}: ${asset.body.slice(0, 700)}`, platform: 'Reels / Shorts / LinkedIn' }) });
                          setCreativePack({ assetId: asset.id, kind: 'Video Storyboard (Wan 2.1 / LTX-Video)', data: res.structured });
                          notify('Video storyboard saved to Media Assets.', 'success');
                          await onRefresh();
                        } catch (err) {
                          notify(err instanceof Error ? err.message : 'Storyboard failed', 'error');
                        } finally {
                          setMediaBusyId(null);
                        }
                      }}
                      className={btnSecondaryCls}
                      title="Generate Open-Source Video Storyboard"
                    >
                      <Video className="h-3.5 w-3.5 text-rose-400" /> {mediaBusyId === `sb-${asset.id}` ? '…' : 'Storyboard'}
                    </button>
                    <button
                      type="button"
                      disabled={mediaBusyId === `jg-${asset.id}`}
                      onClick={async () => {
                        setMediaBusyId(`jg-${asset.id}`);
                        try {
                          const res = await apiCall('/api/media/jingle-script', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, brief: `${asset.title}: ${asset.body.slice(0, 500)}` }) });
                          setCreativePack({ assetId: asset.id, kind: 'Soundtrack Brief (ACE-Step)', data: res.structured });
                          notify('Soundtrack brief generated.', 'success');
                        } catch (err) {
                          notify(err instanceof Error ? err.message : 'Soundtrack brief failed', 'error');
                        } finally {
                          setMediaBusyId(null);
                        }
                      }}
                      className={btnSecondaryCls}
                      title="Generate ACE-Step Soundtrack Brief"
                    >
                      <Music className="h-3.5 w-3.5 text-teal-400" /> {mediaBusyId === `jg-${asset.id}` ? '…' : 'Soundtrack'}
                    </button>
                    <button aria-label="Delete" type="button" onClick={async () => {
                      await apiCall(`/api/resources/content-assets/${asset.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' });
                      notify('Asset deleted.', 'info');
                      await onRefresh();
                    }} className="text-slate-500 hover:text-rose-400 cursor-pointer">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <p className="text-xs text-slate-300 mt-2 whitespace-pre-wrap max-h-48 overflow-y-auto">{asset.body}</p>
                {creativePack?.assetId === asset.id && (
                  <div className="mt-2 pt-2 border-t border-slate-800 space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-mono text-orange-300">
                      <span>{creativePack.kind}</span>
                      <button type="button" onClick={() => setCreativePack(null)} className="text-slate-400 hover:text-white cursor-pointer">Close</button>
                    </div>
                    <pre className="rounded-lg bg-[#0c1322] p-2 text-[10px] font-mono text-slate-200 overflow-x-auto max-h-44">{JSON.stringify(creativePack.data, null, 2)}</pre>
                  </div>
                )}
              </div>
            ))}
          </Panel>
        </div>
      )}

      {tab === 'brands' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Panel className="lg:col-span-4 p-4">
            <h3 className="font-display text-sm font-bold text-white mb-3">Create Brand Kit</h3>
            <form onSubmit={handleAddBrand} className="space-y-3">
              <input required value={brandName} onChange={(e) => setBrandName(e.target.value)} className={inputCls} placeholder="Brand Name" />
              <input value={brandTone} onChange={(e) => setBrandTone(e.target.value)} className={inputCls} placeholder="Tone of Voice" />
              <div className="flex items-center gap-2">
                <input type="color" value={brandColor} onChange={(e) => setBrandColor(e.target.value)} className="h-8 w-12 rounded bg-transparent border border-slate-700" />
                <span className="font-mono text-xs text-slate-400">{brandColor}</span>
              </div>
              <button type="submit" className={`${btnPrimaryCls} w-full justify-center`}><Plus className="h-3.5 w-3.5" /> Save Brand</button>
            </form>
          </Panel>
          <Panel className="lg:col-span-8 p-4 grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.brands.map((b) => {
              const isEditing = editingBrandId === b.id;
              return (
                <div key={b.id} className="rounded-xl bg-[#070b15] border border-slate-800 p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold text-white">{b.name}</div>
                      {!isEditing && <div className="text-[11px] text-slate-400 mt-0.5">{b.toneOfVoice}</div>}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="h-6 w-6 rounded-lg border border-white/20" style={{ backgroundColor: isEditing ? brandEditForm.primaryColor : b.primaryColor }} />
                      {!isEditing && (
                        <button aria-label="Edit brand kit"
                          type="button"
                          onClick={() => {
                            setEditingBrandId(b.id);
                            setBrandEditForm({ toneOfVoice: b.toneOfVoice, primaryColor: b.primaryColor });
                          }}
                          className="text-slate-400 hover:text-sky-400 cursor-pointer"
                          title="Edit brand kit"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button aria-label="Delete"
                        type="button"
                        onClick={async () => {
                          await apiCall(`/api/resources/brands/${b.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' });
                          notify('Brand kit deleted.', 'info');
                          await onRefresh();
                        }}
                        className="text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  {isEditing && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        await apiCall(`/api/resources/brands/${b.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ workspaceId: data.activeWorkspaceId, toneOfVoice: brandEditForm.toneOfVoice, primaryColor: brandEditForm.primaryColor }),
                        });
                        setEditingBrandId(null);
                        notify('Brand kit updated.', 'success');
                        await onRefresh();
                      }}
                      className="space-y-2 pt-1"
                    >
                      <input required value={brandEditForm.toneOfVoice} onChange={(e) => setBrandEditForm((p) => ({ ...p, toneOfVoice: e.target.value }))} className={inputCls} placeholder="Tone of voice" />
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <input type="color" value={brandEditForm.primaryColor} onChange={(e) => setBrandEditForm((p) => ({ ...p, primaryColor: e.target.value }))} className="h-7 w-10 rounded bg-transparent border border-slate-700" />
                          <span className="font-mono text-[11px] text-slate-400">{brandEditForm.primaryColor}</span>
                        </div>
                        <div className="flex gap-1.5">
                          <button type="button" onClick={() => setEditingBrandId(null)} className={btnSecondaryCls}>Cancel</button>
                          <button type="submit" className={btnPrimaryCls}>Save</button>
                        </div>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </Panel>
        </div>
      )}

      {tab === 'media' && (
        <Panel className="p-4">
          <div className="text-xs text-slate-400 mb-3 flex items-center gap-2">
            <ImageIcon className="h-4 w-4 text-purple-400" />
            <Video className="h-4 w-4 text-orange-400" />
            Creative Briefs & Prompt Library ({data.contentAssets.filter((a) => a.assetType === 'image_prompt' || a.assetType === 'video_script').length})
          </div>
          <div className="space-y-2">
            {data.contentAssets.filter((a) => a.assetType === 'image_prompt' || a.assetType === 'video_script').map((a) => (
              <div key={a.id} className="rounded-xl bg-[#070b15] border border-slate-800 p-3 text-xs">
                <div className="font-bold text-white">{a.title}</div>
                <p className="text-slate-400 mt-1 whitespace-pre-wrap">{a.body}</p>
              </div>
            ))}
            {data.contentAssets.filter((a) => a.assetType === 'image_prompt' || a.assetType === 'video_script').length === 0 && (
              <div className="text-xs text-slate-500 py-4">Use AI Content Writer with "Image Prompt" or "Video Script" to build your prompt library.</div>
            )}
          </div>
        </Panel>
      )}

      {editingAsset && (
        <ModalShell title="Edit Content Asset" onClose={() => setEditingAsset(null)} maxWidth="max-w-2xl">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiCall(`/api/resources/content-assets/${editingAsset.id}`, {
                method: 'PATCH',
                body: JSON.stringify({
                  workspaceId: data.activeWorkspaceId,
                  title: editingAsset.title,
                  body: editingAsset.body,
                  status: editingAsset.status,
                }),
              });
              setEditingAsset(null);
              notify('Content asset updated.', 'success');
              await onRefresh();
            }}
            className="space-y-3 text-xs"
          >
            <input required value={editingAsset.title} onChange={(e) => setEditingAsset((p) => (p ? { ...p, title: e.target.value } : null))} className={inputCls} placeholder="Asset title" />
            <select value={editingAsset.status} onChange={(e) => setEditingAsset((p) => (p ? { ...p, status: e.target.value } : null))} className={inputCls}>
              <option value="draft">Draft</option>
              <option value="ai_review">AI Review</option>
              <option value="approved">Approved</option>
              <option value="published">Published</option>
            </select>
            <textarea required rows={10} value={editingAsset.body} onChange={(e) => setEditingAsset((p) => (p ? { ...p, body: e.target.value } : null))} className={`${inputCls} font-mono`} placeholder="Content body" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingAsset(null)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Save Asset</button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
