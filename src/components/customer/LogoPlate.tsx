import React, { useState } from 'react';
import { needsDarkPlate } from '../../utils/logoPlate.ts';
import { pictureUrl } from '../../utils/pictures.ts';

interface LogoPlateProps {
  logoId: string;
  /** Shown while there is no picture to show, also when it cannot be loaded. */
  fallback: React.ReactNode;
  className?: string;
  /** Wide logos get a wide plate, so that their letters stay readable. */
  wideClassName?: string;
}

function look(img: HTMLImageElement): { dark: boolean; wide: boolean; square: boolean } {
  const ratio = img.naturalWidth / img.naturalHeight;
  const shape = { wide: ratio > 1.5, square: ratio > 0.8 && ratio < 1.25 };
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 40;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { dark: false, ...shape };
  ctx.drawImage(img, 0, 0, 40, 40);
  return { dark: needsDarkPlate(ctx.getImageData(0, 0, 40, 40).data), ...shape };
}

/** A customer's logo, whole and on a background where it can be seen. Give it the logo id as key. */
export function LogoPlate({ logoId, fallback, className = '', wideClassName = className }: LogoPlateProps) {
  const [seen, setSeen] = useState<ReturnType<typeof look> | 'broken' | null>(null);
  if (seen === 'broken') return <>{fallback}</>;
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden ${seen?.wide ? wideClassName : className}`} style={{ background: seen?.dark ? '#1b2731' : '#fff' }}>
      <img src={pictureUrl(logoId, true)} alt="" onLoad={(e) => setSeen(look(e.currentTarget))} onError={() => setSeen('broken')} className={`min-h-0 min-w-0 object-contain ${seen?.square ? 'h-[78%] w-[78%]' : seen?.wide ? 'h-[80%] w-[88%]' : 'h-[74%] w-[74%]'}`} />
    </span>
  );
}
