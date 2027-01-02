import React, { useState } from 'react';
import { Bookmark, Heart, ImageIcon, MessageCircle, Repeat2, Send, Share2, ThumbsUp } from 'lucide-react';
import { loadVideoFile, VideoFile } from './VideoPicker.tsx';
import { LogoPlate } from './LogoPlate.tsx';
import { pictureUrl } from '../../utils/pictures.ts';
import { buildPostText, foldText, rulesOf, splitPostText } from '../../utils/postPreview.ts';

export interface PreviewBrand {
  name: string;
  logoId: string | null;
  color: string;
  /** Connected accounts posts go out from, by network in small letters. */
  accountNames: Partial<Record<string, string>>;
}

function Avatar({ brand, className = 'h-9 w-9' }: { brand: PreviewBrand; className?: string }) {
  const letter = <span className={`${className} grid shrink-0 place-items-center rounded-full text-sm font-bold text-white`} style={{ background: `linear-gradient(rgb(0 0 0 / 0.25), rgb(0 0 0 / 0.25)), ${brand.color}` }}>{(brand.name.trim()[0] ?? '?').toUpperCase()}</span>;
  return brand.logoId ? <LogoPlate key={brand.logoId} logoId={brand.logoId} fallback={letter} className={`${className} rounded-full border border-black/10`} /> : letter;
}

function Text({ platform, text, lead, whole }: { platform: string; text: string; lead?: string; whole: boolean }) {
  const [open, setOpen] = useState(whole);
  const cut = foldText(platform, text);
  const shown = cut !== null && !open ? cut : text;
  return (
    <p dir="auto" className="whitespace-pre-wrap break-words text-[13px] leading-[1.4]">
      {lead && <strong>{lead} </strong>}
      {splitPostText(shown).map((p, i) => (p.mark ? <span key={i} className="post-mark">{p.text}</span> : <React.Fragment key={i}>{p.text}</React.Fragment>))}
      {cut !== null && <> <button type="button" onClick={() => setOpen(!open)} className="cursor-pointer font-semibold opacity-60">{open ? 'less' : '… more'}</button></>}
    </p>
  );
}

/** Instagram cuts very tall or very wide pictures. The other networks show them whole. */
function Picture({ id, crop, className = '' }: { id: string; crop: boolean; className?: string }) {
  const [ratio, setRatio] = useState<number | null>(null);
  return (
    <img
      src={pictureUrl(id)}
      alt="Picture of this post"
      onLoad={(e) => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
      style={crop && ratio ? { aspectRatio: Math.min(1.91, Math.max(0.8, ratio)) } : undefined}
      className={`w-full object-cover ${crop ? '' : 'max-h-96'} ${className}`}
    />
  );
}

const Actions = ({ items, between = true }: { items: Array<[typeof Heart, string]>; between?: boolean }) => (
  <div aria-hidden="true" className={`flex items-center px-3 py-2.5 text-[11px] font-semibold opacity-70 ${between ? 'justify-between' : 'gap-4'}`}>
    {items.map(([Icon, label], i) => <span key={i} className="flex items-center gap-1.5"><Icon className="h-[18px] w-[18px]" />{label}</span>)}
  </div>
);

interface PostPreviewProps {
  platform: string;
  brand: PreviewBrand;
  caption: string;
  hashtags: string;
  imageId: string | null;
  /** Instead of a picture. Opening it needs `workspaceId`. */
  videoId?: string | null;
  workspaceId?: string;
  /** For people without an account: how to open the video. */
  openVideo?: () => Promise<Response>;
  /** Someone decides about this post: the whole text is open, and nothing is said to the writer. */
  forReview?: boolean;
  /** The app posts it by itself. */
  auto?: boolean;
}

/** The post on a phone. It shows no likes or comments, because there are none yet. */
export function PostPreview({ platform, brand, caption, hashtags, imageId, videoId = null, workspaceId = '', openVideo, forReview = false, auto = false }: PostPreviewProps) {
  const video = (className: string) => videoId && <VideoFile key={videoId} load={openVideo ?? loadVideoFile(workspaceId, videoId)} name="Video of this post" className={className} />;
  const text = buildPostText({ caption, hashtags });
  const name = brand.accountNames[platform.toLowerCase()]?.replace(/^@/, '') ?? brand.name;
  const body = text ? <Text key={platform} whole={forReview} platform={platform} text={text} lead={platform === 'Instagram' ? name : undefined} /> : <p className="text-[13px] opacity-50">Your text appears here while you write.</p>;
  const header = (
    <div className="flex items-center gap-2.5 px-3 py-2.5">
      <Avatar brand={brand} />
      <div className="min-w-0">
        <p className="truncate text-[13px] font-bold">{name}</p>
        {platform !== 'Instagram' && <p className="text-[11px] opacity-60">Just now</p>}
      </div>
    </div>
  );
  const missing = (
    <div className="grid aspect-square place-items-center bg-[#e8edf1] text-center text-xs text-[#4a5a68]">
      <span><ImageIcon aria-hidden="true" className="mx-auto mb-2 h-8 w-8 opacity-50" />{forReview ? 'No picture yet' : 'Your picture'}</span>
    </div>
  );

  return (
    <figure aria-label={`Preview on ${platform}`} className="mx-auto w-full max-w-[21rem]">
      <div className="phone">
        <div className={`phone-screen ${platform === 'TikTok' ? 'phone-night' : ''}`}>
          <p className="border-b border-current/10 py-2.5 text-center text-xs font-bold">{platform}</p>
          {platform === 'Instagram' ? (
            <>
              {header}
              {videoId ? video('aspect-[4/5]') : imageId ? <Picture key={imageId} id={imageId} crop /> : missing}
              <Actions between={false} items={[[Heart, ''], [MessageCircle, ''], [Send, ''], [Bookmark, '']]} />
              <div className="px-3 pb-5">{body}</div>
            </>
          ) : platform === 'TikTok' ? (
            <div className="relative aspect-[9/15] overflow-hidden">
              {videoId ? <div className="absolute inset-0">{video('h-full')}</div> : imageId ? <img src={pictureUrl(imageId)} alt="Picture of this post" className="absolute inset-0 h-full w-full object-contain" /> : <p className="absolute inset-x-0 top-1/3 text-center text-xs opacity-70">{forReview ? 'No video yet' : 'Your video'}</p>}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 flex max-h-full items-end gap-3 bg-gradient-to-t from-black/90 to-transparent p-3 pt-16">
                <div className="pointer-events-auto min-w-0 flex-1 space-y-1"><p className="truncate text-[13px] font-bold">{name}</p>{body}</div>
                <div aria-hidden="true" className="flex flex-col items-center gap-4"><Avatar brand={brand} /><Heart className="h-6 w-6" /><MessageCircle className="h-6 w-6" /><Share2 className="h-6 w-6" /></div>
              </div>
            </div>
          ) : platform === 'X' ? (
            <div className="flex gap-2.5 p-3">
              <Avatar brand={brand} />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="truncate text-[13px]"><strong>{name}</strong> <span className="opacity-60">· now</span></p>
                {body}
                {video('aspect-video rounded-2xl')}
                {imageId && <Picture key={imageId} id={imageId} crop={false} className="rounded-2xl border border-black/10" />}
                <div className="-mx-3"><Actions items={[[MessageCircle, ''], [Repeat2, ''], [Heart, ''], [Bookmark, '']]} /></div>
              </div>
            </div>
          ) : (
            <>
              {header}
              <div className="px-3 pb-3">{body}</div>
              {video('aspect-square')}
              {imageId && <Picture key={imageId} id={imageId} crop={false} />}
              <Actions items={platform === 'LinkedIn' ? [[ThumbsUp, 'Like'], [MessageCircle, 'Comment'], [Repeat2, 'Repost'], [Send, 'Send']] : platform === 'YouTube' ? [[ThumbsUp, ''], [MessageCircle, ''], [Share2, '']] : [[ThumbsUp, 'Like'], [MessageCircle, 'Comment'], [Share2, 'Share']]} />
            </>
          )}
        </div>
      </div>
      <figcaption className="mt-3 text-center text-xs text-slate-600 dark:text-slate-400">
        About how it looks on a phone. {!forReview && rulesOf(platform).fold !== null && 'People see the text up to “more” first. '}{forReview || auto ? '' : `You post it on ${platform} yourself.`}
      </figcaption>
    </figure>
  );
}
