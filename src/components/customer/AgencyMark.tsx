import React, { useEffect, useState } from 'react';
import { LogoPlate } from './LogoPlate.tsx';

/** An agency as its clients see it. */
export interface ShownBrand {
  name: string;
  logoId: string | null;
  color: string;
}

/** The logo of the agency, or its first letter in its color. */
export function AgencyMark({ brand, className = 'h-9 w-9' }: { brand: ShownBrand; className?: string }) {
  const letter = <span aria-hidden="true" className={`${className} grid shrink-0 place-items-center rounded-xl text-sm font-bold text-white`} style={{ background: `linear-gradient(rgb(0 0 0 / 0.25), rgb(0 0 0 / 0.25)), ${brand.color}` }}>{(brand.name.trim()[0] ?? '?').toUpperCase()}</span>;
  return brand.logoId ? <LogoPlate key={brand.logoId} logoId={brand.logoId} fallback={letter} className={`${className} rounded-xl border border-black/10`} /> : letter;
}

/** The browser tab shows the name of the agency, not ours. */
export function useTitle(name: string | null | undefined) {
  useEffect(() => {
    if (!name) return;
    const before = document.title;
    document.title = name;
    return () => {
      document.title = before;
    };
  }, [name]);
}

/** Whose address this is. Undefined while we ask, null for the address of the platform. */
export function useHostBrand(): ShownBrand | null | undefined {
  const [brand, setBrand] = useState<ShownBrand | null>();
  useEffect(() => {
    let active = true;
    fetch('/api/public/brand')
      .then((r) => (r.ok ? r.json() : null))
      .then((r) => active && setBrand(r?.brand ?? null))
      .catch(() => active && setBrand(null));
    return () => {
      active = false;
    };
  }, []);
  useTitle(brand?.name);
  return brand;
}
