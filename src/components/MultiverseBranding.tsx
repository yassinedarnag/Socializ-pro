import React, { useId } from 'react';

export function MultiverseLogo({ className = 'h-8 w-8' }: { className?: string }) {
  // Each logo needs its own id: a hidden logo with the same one would take the color away from this one.
  const gradient = useId();
  return (
    <svg viewBox="0 0 40 40" fill="none" className={className} aria-label="MULTIVERSE ADVANCE Logo">
      <defs>
        <linearGradient id={gradient} x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop stopColor="#fb923c" />
          <stop offset="0.55" stopColor="#f97316" />
          <stop offset="1" stopColor="#a855f7" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="36" height="36" rx="10" fill="rgba(249,115,22,0.12)" stroke={`url(#${gradient})`} strokeWidth="1.6" />
      <path d="M9.5 28V13.5L15.2 21.8L20 15L24.8 21.8L30.5 13.5V28" stroke={`url(#${gradient})`} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="20" cy="10.2" r="2" fill="#38bdf8" />
    </svg>
  );
}

const AVATAR_PALETTES: Record<string, { bg: string; fg: string; accent: string }> = {
  ceo: { bg: '#1e1b4b', fg: '#fed7aa', accent: '#f97316' },
  cmo: { bg: '#2e1065', fg: '#fce7f3', accent: '#ec4899' },
  cfo: { bg: '#052e16', fg: '#dcfce7', accent: '#22c55e' },
  cto: { bg: '#0c2748', fg: '#dbeafe', accent: '#38bdf8' },
  social: { bg: '#3b0764', fg: '#fae8ff', accent: '#d946ef' },
  content: { bg: '#172554', fg: '#e0f2fe', accent: '#3b82f6' },
  creative: { bg: '#2e1065', fg: '#ede9fe', accent: '#a855f7' },
  sales: { bg: '#064e3b', fg: '#d1fae5', accent: '#10b981' },
  support: { bg: '#083344', fg: '#cffafe', accent: '#06b6d4' },
  ops: { bg: '#1e293b', fg: '#e2e8f0', accent: '#38bdf8' },
  strategy: { bg: '#312e81', fg: '#e0e7ff', accent: '#818cf8' },
  growth: { bg: '#451a03', fg: '#fef3c7', accent: '#f59e0b' },
  legal: { bg: '#422006', fg: '#fef9c3', accent: '#eab308' },
  qa: { bg: '#14532d', fg: '#dcfce7', accent: '#4ade80' },
  security: { bg: '#4a044e', fg: '#fae8ff', accent: '#e879f9' },
  data: { bg: '#164e63', fg: '#cffafe', accent: '#22d3ee' },
  research: { bg: '#3b0764', fg: '#f3e8ff', accent: '#c084fc' },
  hr: { bg: '#1e3a8a', fg: '#dbeafe', accent: '#60a5fa' },
};

export function AgentAvatar({
  seed = 'ceo',
  name,
  size = 'md',
}: {
  seed?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}) {
  const palette = AVATAR_PALETTES[seed] ?? AVATAR_PALETTES.ceo;
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const dims =
    size === 'xs'
      ? 'h-6 w-6 text-[10px]'
      : size === 'sm'
        ? 'h-8 w-8 text-[11px]'
        : size === 'lg'
          ? 'h-12 w-12 text-base'
          : 'h-10 w-10 text-xs';

  return (
    <div
      className={`${dims} shrink-0 rounded-full flex items-center justify-center font-display font-bold border border-white/15 relative overflow-hidden`}
      style={{
        background: `radial-gradient(circle at 30% 25%, ${palette.accent}55, ${palette.bg} 72%)`,
        color: palette.fg,
      }}
      title={name}
    >
      <span className="relative z-10">{initials}</span>
      <span
        className="absolute inset-0 rounded-full opacity-35"
        style={{ boxShadow: `inset 0 0 12px ${palette.accent}` }}
      />
    </div>
  );
}

export function EarthHorizonGraphic({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 220 56" fill="none" className={className} aria-hidden="true">
      <defs>
        <radialGradient id="earthGlow" cx="50%" cy="105%" r="85%">
          <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.85" />
          <stop offset="45%" stopColor="#2563eb" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#050811" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="110" cy="64" rx="115" ry="44" fill="url(#earthGlow)" />
      <path d="M-8 54 Q110 12 228 54" stroke="#60a5fa" strokeWidth="1.4" strokeOpacity="0.8" />
      <path d="M18 54 Q110 24 202 54" stroke="#38bdf8" strokeWidth="0.7" strokeOpacity="0.45" />
    </svg>
  );
}

export function AccentDot({ color }: { color: string }) {
  const cls =
    color === 'orange'
      ? 'bg-orange-400'
      : color === 'purple'
        ? 'bg-purple-400'
        : color === 'blue'
          ? 'bg-sky-400'
          : color === 'green'
            ? 'bg-emerald-400'
            : color === 'magenta'
              ? 'bg-fuchsia-400'
              : color === 'amber'
                ? 'bg-amber-400'
                : 'bg-cyan-400';
  return <span className={`inline-block h-2 w-2 rounded-full ${cls}`} />;
}
