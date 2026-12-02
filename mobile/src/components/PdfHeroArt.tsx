import React from 'react';

/**
 * Minh hoạ "ảnh → PDF" kiểu 3D (SVG thuần, theo màu nhấn của theme): hai tấm ảnh xếp chồng bay sang một file PDF.
 * Dùng var(--c-accent) nên tự đổi màu theo theme Sáng / Tối.
 */
export function PdfHeroArt({ className = '' }: { className?: string }) {
  const accent = 'rgb(var(--c-accent))';
  return (
    <svg className={className} viewBox="0 0 260 180" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="ph-glow" cx="50%" cy="55%" r="55%">
          <stop offset="0" stopColor={accent} stopOpacity=".28" />
          <stop offset="1" stopColor={accent} stopOpacity="0" />
        </radialGradient>
        <linearGradient id="ph-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffd6e5" />
          <stop offset="1" stopColor="#ffeef4" />
        </linearGradient>
        <linearGradient id="ph-sky2" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#cfe3ff" />
          <stop offset="1" stopColor="#eef5ff" />
        </linearGradient>
        <linearGradient id="ph-hill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={accent} stopOpacity=".85" />
          <stop offset="1" stopColor={accent} stopOpacity=".55" />
        </linearGradient>
        <linearGradient id="ph-paper" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#f3f0f4" />
        </linearGradient>
        <linearGradient id="ph-badge" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff6b6b" />
          <stop offset="1" stopColor="#d9234b" />
        </linearGradient>
        <filter id="ph-shadow" x="-30%" y="-30%" width="160%" height="170%">
          <feDropShadow dx="0" dy="8" stdDeviation="7" floodColor="#3b0d22" floodOpacity=".22" />
        </filter>
        <filter id="ph-shadow-sm" x="-30%" y="-30%" width="160%" height="170%">
          <feDropShadow dx="0" dy="4" stdDeviation="3" floodColor="#3b0d22" floodOpacity=".25" />
        </filter>
      </defs>

      <ellipse cx="130" cy="96" rx="125" ry="80" fill="url(#ph-glow)" />
      <ellipse cx="130" cy="166" rx="92" ry="7" fill="#3b0d22" opacity=".08" />

      {/* Ảnh sau */}
      <g className="hero-float-slow" filter="url(#ph-shadow)">
        <g transform="rotate(-13 64 92)">
          <rect x="22" y="48" width="84" height="98" rx="10" fill="#fff" />
          <rect x="29" y="55" width="70" height="66" rx="6" fill="url(#ph-sky2)" />
          <circle cx="83" cy="70" r="7" fill="#ffc94d" />
          <path d="M29 108l18-20 14 14 10-9 28 22v6H29z" fill="#7aa7f7" />
          <rect x="29" y="128" width="40" height="5" rx="2.5" fill="#e6e1e8" />
        </g>
      </g>

      {/* Ảnh trước */}
      <g className="hero-float" filter="url(#ph-shadow)">
        <g transform="rotate(6 98 98)">
          <rect x="56" y="50" width="86" height="100" rx="10" fill="#fff" />
          <rect x="63" y="57" width="72" height="68" rx="6" fill="url(#ph-sky)" />
          <circle cx="116" cy="73" r="8" fill="#ffb347" />
          <path d="M63 114l20-24 15 16 11-10 26 22v7H63z" fill="url(#ph-hill)" />
          <rect x="63" y="133" width="46" height="5" rx="2.5" fill="#efe6ea" />
        </g>
      </g>

      {/* Mũi tên */}
      <path d="M150 70c14-14 30-16 44-8" stroke={accent} strokeWidth="3.5" strokeLinecap="round" strokeDasharray="1 8" />
      <path d="M190 54l7 9-11 3" stroke={accent} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />

      {/* File PDF */}
      <g className="hero-float" filter="url(#ph-shadow)">
        <path d="M172 76h44l20 20v66a8 8 0 01-8 8h-56a8 8 0 01-8-8V84a8 8 0 018-8z" fill="url(#ph-paper)" />
        <path d="M216 76v14a6 6 0 006 6h14z" fill="#e4dde3" />
        <rect x="178" y="104" width="44" height="5" rx="2.5" fill="#e6dfe6" />
        <rect x="178" y="114" width="36" height="5" rx="2.5" fill="#e6dfe6" />
        <rect x="178" y="124" width="40" height="5" rx="2.5" fill="#e6dfe6" />
        <g filter="url(#ph-shadow-sm)">
          <rect x="160" y="138" width="54" height="24" rx="7" fill="url(#ph-badge)" />
          <text x="187" y="155" textAnchor="middle" fontFamily="Inter, system-ui, sans-serif" fontWeight="800" fontSize="13" fill="#fff" letterSpacing=".5">PDF</text>
        </g>
      </g>

      {/* Lấp lánh */}
      <path d="M44 30l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill={accent} opacity=".7" className="hero-twinkle" />
      <path d="M232 46l2 4.5 4.5 2-4.5 2-2 4.5-2-4.5-4.5-2 4.5-2z" fill="#ffb347" className="hero-twinkle" />
      <circle cx="160" cy="34" r="3" fill={accent} opacity=".45" />
    </svg>
  );
}

/** Ô biểu tượng nổi khối cho nút lớn. */
export function IconTile({ children, inverted = false }: { children: React.ReactNode; inverted?: boolean }) {
  return (
    <span
      className={`w-14 h-14 shrink-0 rounded-2xl grid place-items-center ${
        inverted
          ? 'bg-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,.45),0_6px_14px_-6px_rgba(0,0,0,.35)] text-white'
          : 'bg-gradient-to-br from-accent to-accent/70 text-on-accent shadow-[inset_0_1px_0_rgba(255,255,255,.4),0_8px_18px_-8px_rgb(var(--c-accent)/0.9)]'
      }`}
    >
      {children}
    </span>
  );
}

export const CameraIcon = () => (
  <svg className="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 8.5A2.5 2.5 0 015.5 6h1.6l1.3-2h7.2l1.3 2h1.6A2.5 2.5 0 0121 8.5v9a2.5 2.5 0 01-2.5 2.5h-13A2.5 2.5 0 013 17.5z" />
    <circle cx="12" cy="13" r="3.6" />
  </svg>
);

export const GalleryIcon = () => (
  <svg className="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="5" width="15" height="14" rx="2.5" />
    <path d="M7 3h11.5A2.5 2.5 0 0121 5.5V16" />
    <circle cx="8" cy="10" r="1.6" />
    <path d="M3.5 17l4.5-4.5 3.5 3.5 2-2 4 4" />
  </svg>
);
