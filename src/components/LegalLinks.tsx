import React, { useEffect, useState } from 'react';
import type { LegalKind } from '../utils/legalText.ts';

type Online = Record<LegalKind, boolean>;

/** Links to the terms and privacy policy. Shows nothing until the owner has published them. */
export function LegalLinks({ agree, className = '' }: { agree?: boolean; className?: string }) {
  const [online, setOnline] = useState<Online | null>(null);
  useEffect(() => {
    let active = true;
    fetch('/api/auth/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg) => active && setOnline(cfg?.legal ?? null))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  if (!online?.terms && !online?.privacy) return null;
  const link = (kind: LegalKind, text: string) => (
    <a href={`/legal/${kind}`} target="_blank" rel="noopener" className="inline-block py-1 font-semibold underline underline-offset-2">{text}</a>
  );
  if (!agree) {
    return (
      <p className={`flex flex-wrap gap-x-4 ${className}`}>
        {online.terms && link('terms', 'Terms of service')}
        {online.privacy && link('privacy', 'Privacy policy')}
      </p>
    );
  }
  return (
    <p className={className}>
      {online.terms ? <>By creating an account, also with Google, you agree to the {link('terms', 'Terms of service')}.</> : null}
      {online.privacy ? <> {online.terms ? 'How we use your data' : 'How we use your data when you create an account'}: {link('privacy', 'Privacy policy')}.</> : null}
    </p>
  );
}
