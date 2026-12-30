import React, { useEffect, useState } from 'react';
import { mutedCls, secondaryBtnCls } from './growthUi.ts';

interface PageLinkPickerProps {
  workspaceId: string;
  postId: string;
  caption: string;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  onAdd: (url: string) => void;
}

/** Adds a landing page link that names this post, so its visits, leads and sales can be shown. */
export function PageLinkPicker({ workspaceId, postId, caption, apiCall, onAdd }: PageLinkPickerProps) {
  const [pages, setPages] = useState<Array<{ slug: string; name: string }>>([]);
  useEffect(() => {
    let active = true;
    apiCall(`/api/customer/pages?workspaceId=${encodeURIComponent(workspaceId)}`)
      .then((res) => active && setPages(res.pages.filter((p: { isLive: boolean }) => p.isLive)))
      .catch(() => undefined); // The post can be edited without this extra.
    return () => {
      active = false;
    };
  }, [apiCall, workspaceId]);

  const mark = `?post=${postId}`;
  if (caption.includes(mark)) return <p className={mutedCls}>The link in this post is tracked. See Sources &amp; Journeys for its results.</p>;
  if (pages.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className={mutedCls}>Add a tracked link to:</span>
      {pages.slice(0, 5).map((p) => (
        <button key={p.slug} type="button" onClick={() => onAdd(`${window.location.origin}/p/${p.slug}${mark}`)} className={secondaryBtnCls}>
          {p.name}
        </button>
      ))}
    </div>
  );
}
