import type { AccentColor } from '../types/os';

export function SocializLogo({ size = 34 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <defs>
        <linearGradient id="szGrad1" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fb923c" />
          <stop offset="55%" stopColor="#f97316" />
          <stop offset="100%" stopColor="#ea580c" />
        </linearGradient>
      </defs>
      <path
        d="M20 4L33 11.5V16L22.5 10L12.5 15.8L25 23L33 18.4V28.5L20 36L7 28.5V24L17.5 30L27.5 24.2L15 17L7 21.6V11.5L20 4Z"
        fill="url(#szGrad1)"
      />
      <path
        d="M15.5 13L24.5 18.2L24.5 27L15.5 21.8V13Z"
        stroke="#fff"
        strokeOpacity="0.35"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface AvatarSpec {
  bg1: string;
  bg2: string;
  skin: string;
  hair: string;
  suit: string;
  shirt: string;
  accent: string;
  longHair?: boolean;
  glasses?: boolean;
  beard?: boolean;
}

const AVATAR_SPECS: Record<string, AvatarSpec> = {
  ceo: { bg1: '#1e293b', bg2: '#334155', skin: '#e8c4a8', hair: '#18181b', suit: '#0f172a', shirt: '#f8fafc', accent: '#f97316', beard: true },
  cmo: { bg1: '#2e1065', bg2: '#4c1d95', skin: '#f1d1b8', hair: '#5b3a29', suit: '#1e1b4b', shirt: '#f472b6', accent: '#d946ef', longHair: true },
  cfo: { bg1: '#052e16', bg2: '#14532d', skin: '#c6936c', hair: '#111827', suit: '#111827', shirt: '#e2e8f0', accent: '#22c55e', glasses: true },
  cto: { bg1: '#172554', bg2: '#1e3a8a', skin: '#e9c7ac', hair: '#27272a', suit: '#1e293b', shirt: '#38bdf8', accent: '#3b82f6', glasses: true },
  'mkt-dir': { bg1: '#431407', bg2: '#7c2d12', skin: '#efccaf', hair: '#3b2314', suit: '#1f2937', shirt: '#fb923c', accent: '#f97316', longHair: true },
  'soc-dir': { bg1: '#3b0764', bg2: '#581c87', skin: '#d8a682', hair: '#1f2937', suit: '#18181b', shirt: '#c084fc', accent: '#a855f7', beard: true },
  'cnt-dir': { bg1: '#0c4a6e', bg2: '#075985', skin: '#f2d3ba', hair: '#451a03', suit: '#0f172a', shirt: '#60a5fa', accent: '#3b82f6', longHair: true },
  'sls-dir': { bg1: '#064e3b', bg2: '#065f46', skin: '#e4b898', hair: '#111827', suit: '#0f172a', shirt: '#e2e8f0', accent: '#22c55e', beard: true },
  'ops-dir': { bg1: '#164e63', bg2: '#155e75', skin: '#ecc6a8', hair: '#2e1d12', suit: '#1e293b', shirt: '#22d3ee', accent: '#06b6d4', longHair: true },
  'hr-dir': { bg1: '#4a044e', bg2: '#701a75', skin: '#f0ceba', hair: '#3b251c', suit: '#1e293b', shirt: '#e879f9', accent: '#a855f7', longHair: true, glasses: true },
  'spec-1': { bg1: '#172554', bg2: '#1d4ed8', skin: '#ddb08d', hair: '#18181b', suit: '#0f172a', shirt: '#cbd5e1', accent: '#3b82f6' },
  'spec-2': { bg1: '#3b0764', bg2: '#7e22ce', skin: '#f2d3bc', hair: '#1c1917', suit: '#18181b', shirt: '#e9d5ff', accent: '#a855f7', longHair: true },
  'spec-3': { bg1: '#431407', bg2: '#9a3412', skin: '#cfa07d', hair: '#0f172a', suit: '#1e293b', shirt: '#fed7aa', accent: '#f97316', beard: true },
  'atlas-1': { bg1: '#451a03', bg2: '#92400e', skin: '#ecc2a2', hair: '#2c1810', suit: '#1c1917', shirt: '#fbbf24', accent: '#f97316', longHair: true },
};

export function AgentAvatar({
  seed,
  size = 54,
  ringColor,
}: {
  seed: string;
  size?: number;
  ringColor?: AccentColor;
}) {
  const spec = AVATAR_SPECS[seed] ?? AVATAR_SPECS.ceo;
  const ringMap: Record<AccentColor, string> = {
    orange: 'ring-orange-500/50',
    purple: 'ring-purple-500/50',
    green: 'ring-emerald-500/50',
    blue: 'ring-blue-500/50',
    pink: 'ring-fuchsia-500/50',
    cyan: 'ring-cyan-500/50',
  };
  const gradId = `av-${seed.replace(/[^a-zA-Z0-9]/g, '')}-${size}`;

  return (
    <div
      style={{ width: size, height: size }}
      className={`rounded-full overflow-hidden shrink-0 ring-2 ${
        ringColor ? ringMap[ringColor] : 'ring-slate-500/40'
      }`}
    >
      <svg viewBox="0 0 80 80" width={size} height={size} xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <radialGradient id={gradId} cx="35%" cy="25%" r="75%">
            <stop offset="0%" stopColor={spec.bg2} />
            <stop offset="100%" stopColor={spec.bg1} />
          </radialGradient>
        </defs>
        <rect width="80" height="80" fill={`url(#${gradId})`} />
        {/* Shoulders & suit */}
        <path d="M12 82 C14 57 26 52 40 52 C54 52 66 57 68 82 Z" fill={spec.suit} />
        <path d="M31 53 L40 69 L49 53 Z" fill={spec.shirt} />
        <path d="M38 56 L42 56 L41 68 L39 68 Z" fill={spec.accent} opacity="0.85" />
        {/* Neck */}
        <rect x="34" y="45" width="12" height="10" rx="4" fill={spec.skin} />
        {/* Long hair back layer */}
        {spec.longHair && (
          <path d="M22 33 C22 17 58 17 58 33 L60 55 C55 58 48 56 46 52 L34 52 C32 56 25 58 20 55 Z" fill={spec.hair} />
        )}
        {/* Head */}
        <ellipse cx="40" cy="34" rx="14" ry="16" fill={spec.skin} />
        {/* Ears */}
        <circle cx="26" cy="35" r="2.6" fill={spec.skin} />
        <circle cx="54" cy="35" r="2.6" fill={spec.skin} />
        {/* Hair top */}
        <path
          d={
            spec.longHair
              ? 'M25 32 C25 18 55 18 55 32 C50 25 30 25 25 32 Z'
              : 'M25 30 C25 15 55 15 55 30 C52 24 44 21 36 22 C30 23 27 26 25 30 Z'
          }
          fill={spec.hair}
        />
        {/* Beard */}
        {spec.beard && (
          <path d="M28 38 C29 48 35 51 40 51 C45 51 51 48 52 38 C49 44 45 45 40 45 C35 45 31 44 28 38 Z" fill={spec.hair} opacity="0.72" />
        )}
        {/* Eyes */}
        <circle cx="34.5" cy="34" r="1.6" fill="#0f172a" />
        <circle cx="45.5" cy="34" r="1.6" fill="#0f172a" />
        {/* Glasses */}
        {spec.glasses && (
          <g stroke="#e2e8f0" strokeWidth="1.3" fill="none" opacity="0.88">
            <rect x="29.5" y="30.5" width="9" height="6.5" rx="2" />
            <rect x="41.5" y="30.5" width="9" height="6.5" rx="2" />
            <line x1="38.5" y1="33.5" x2="41.5" y2="33.5" />
          </g>
        )}
        {/* Subtle smile */}
        <path d="M35.5 41.5 Q40 44.5 44.5 41.5" stroke="#7c3f28" strokeWidth="1.3" fill="none" strokeLinecap="round" opacity="0.75" />
        {/* Soft rim light */}
        <circle cx="40" cy="40" r="39" stroke={spec.accent} strokeOpacity="0.22" strokeWidth="1.5" fill="none" />
      </svg>
    </div>
  );
}

export function EarthHorizonGraphic() {
  return (
    <svg viewBox="0 0 260 92" className="w-full h-[84px] block" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <defs>
        <radialGradient id="earthAtmos" cx="50%" cy="135%" r="85%">
          <stop offset="48%" stopColor="#0ea5e9" stopOpacity="0.05" />
          <stop offset="68%" stopColor="#38bdf8" stopOpacity="0.55" />
          <stop offset="76%" stopColor="#e0f2fe" stopOpacity="0.9" />
          <stop offset="81%" stopColor="#1e3a8a" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#050811" stopOpacity="1" />
        </radialGradient>
        <linearGradient id="earthGlow" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#1d4ed8" stopOpacity="0" />
          <stop offset="30%" stopColor="#38bdf8" stopOpacity="0.9" />
          <stop offset="50%" stopColor="#ffffff" stopOpacity="1" />
          <stop offset="70%" stopColor="#38bdf8" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#1d4ed8" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="260" height="92" fill="#030712" />
      {/* subtle stars */}
      <circle cx="28" cy="14" r="1" fill="#e2e8f0" opacity="0.6" />
      <circle cx="72" cy="22" r="0.8" fill="#cbd5e1" opacity="0.45" />
      <circle cx="132" cy="10" r="1.1" fill="#ffffff" opacity="0.7" />
      <circle cx="195" cy="18" r="0.9" fill="#bae6fd" opacity="0.6" />
      <circle cx="234" cy="28" r="1" fill="#e2e8f0" opacity="0.5" />
      <circle cx="48" cy="36" r="0.7" fill="#93c5fd" opacity="0.5" />
      {/* Glowing horizon sphere */}
      <ellipse cx="130" cy="138" rx="168" ry="102" fill="url(#earthAtmos)" />
      {/* Bright atmosphere rim */}
      <path d="M-25 82 Q130 22 285 82" stroke="url(#earthGlow)" strokeWidth="2.5" fill="none" />
      {/* City lights speckles */}
      <g fill="#fde68a" opacity="0.55">
        <circle cx="78" cy="68" r="1" />
        <circle cx="96" cy="61" r="0.9" />
        <circle cx="114" cy="57" r="1.1" />
        <circle cx="122" cy="60" r="0.8" />
        <circle cx="146" cy="56" r="1" />
        <circle cx="158" cy="61" r="0.9" />
        <circle cx="176" cy="67" r="1" />
        <circle cx="135" cy="69" r="0.9" />
      </g>
    </svg>
  );
}

export function SkylineBannerGraphic() {
  return (
    <svg
      viewBox="0 0 380 140"
      className="absolute inset-0 w-full h-full object-cover pointer-events-none"
      preserveAspectRatio="xMaxYMax slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="skyGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#090d1b" />
          <stop offset="45%" stopColor="#1e1540" />
          <stop offset="78%" stopColor="#4c1d45" />
          <stop offset="100%" stopColor="#9a3412" />
        </linearGradient>
        <radialGradient id="sunsetSun" cx="76%" cy="80%" r="50%">
          <stop offset="0%" stopColor="#fb923c" stopOpacity="0.85" />
          <stop offset="40%" stopColor="#f97316" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#4c1d95" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="380" height="140" fill="url(#skyGrad)" />
      <rect width="380" height="140" fill="url(#sunsetSun)" />
      {/* Skyline silhouettes inspired by the reference card */}
      <g fill="#0c1021" opacity="0.92">
        <rect x="210" y="96" width="16" height="44" />
        <rect x="230" y="80" width="18" height="60" />
        <rect x="252" y="92" width="14" height="48" />
        <rect x="268" y="68" width="19" height="72" />
        {/* Spire tower */}
        <path d="M298 140 L302 68 L305 32 L307 18 L309 32 L312 68 L316 140 Z" />
        <rect x="320" y="84" width="16" height="56" />
        <rect x="339" y="62" width="22" height="78" />
        <rect x="364" y="88" width="20" height="52" />
      </g>
      {/* Subtle window lights */}
      <g fill="#fdba74" opacity="0.4">
        <rect x="272" y="76" width="2" height="3" />
        <rect x="277" y="84" width="2" height="3" />
        <rect x="272" y="94" width="2" height="3" />
        <rect x="344" y="72" width="2" height="3" />
        <rect x="351" y="78" width="2" height="3" />
        <rect x="346" y="90" width="2" height="3" />
        <rect x="305" y="48" width="2" height="2" fill="#ffffff" />
      </g>
      {/* Left contrast scrim */}
      <linearGradient id="bannerScrim" x1="0%" y1="0%" x2="72%" y2="0%">
        <stop offset="0%" stopColor="#080c17" stopOpacity="0.96" />
        <stop offset="58%" stopColor="#0a0f1d" stopOpacity="0.72" />
        <stop offset="100%" stopColor="#0a0f1d" stopOpacity="0.08" />
      </linearGradient>
      <rect width="380" height="140" fill="url(#bannerScrim)" />
    </svg>
  );
}
