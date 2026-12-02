import React from 'react';
import { HOLE_LABELS_ES } from '../lib/ocarinaData';
import type { FingeringMap, HoleKey } from '../types';

interface OcarinaDiagramProps {
  holes: FingeringMap;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  interactive?: boolean;
  onToggleHole?: (hole: HoleKey) => void;
  disabled?: boolean;
  active?: boolean;
  className?: string;
}

interface HoleSpec {
  key: HoleKey;
  cx: number;
  cy: number;
  r: number;
  isSub?: boolean;
  isThumb?: boolean;
}

/**
 * Ergonomic 12-hole Alto C transverse ocarina layout (viewBox 0 0 180 112).
 * Top row: Left hand (L4, L3, L2, L1) + Right hand (R1, R2, R3, R4)
 * Subholes: Ls (near L2), Rs (near R2)
 * Bottom underside pills: Left Thumb (LT) and Right Thumb (RT)
 */
const HOLE_SPECS: HoleSpec[] = [
  // Left hand top 4 holes (ergonomic arch)
  { key: 'L4', cx: 28, cy: 48, r: 6.2 },
  { key: 'L3', cx: 45, cy: 36, r: 7.4 },
  { key: 'L2', cx: 63, cy: 31, r: 7.8 },
  { key: 'L1', cx: 81, cy: 36, r: 7.4 },
  // Left subhole (small, below L2)
  { key: 'Ls', cx: 66, cy: 47, r: 3.9, isSub: true },

  // Right hand top 4 holes (ergonomic arch)
  { key: 'R1', cx: 103, cy: 36, r: 7.8 },
  { key: 'R2', cx: 121, cy: 31, r: 7.6 },
  { key: 'R3', cx: 139, cy: 36, r: 7.2 },
  { key: 'R4', cx: 155, cy: 48, r: 6.2 },
  // Right subhole (small, below R2)
  { key: 'Rs', cx: 118, cy: 47, r: 4.3, isSub: true },

  // Underside thumb holes (clearly separated below with subtle label)
  { key: 'LT', cx: 68, cy: 90, r: 8.2, isThumb: true },
  { key: 'RT', cx: 116, cy: 90, r: 8.2, isThumb: true },
];

const SIZE_MAP = {
  xs: { width: 64, height: 40 },
  sm: { width: 92, height: 58 },
  md: { width: 148, height: 92 },
  lg: { width: 320, height: 200 },
};

export const OcarinaDiagram: React.FC<OcarinaDiagramProps> = ({
  holes,
  size = 'sm',
  interactive = false,
  onToggleHole,
  disabled = false,
  active = false,
  className = '',
}) => {
  const dims = SIZE_MAP[size];
  const showLabels = size === 'lg';

  return (
    <svg
      viewBox="0 0 184 114"
      width={dims.width}
      height={dims.height}
      className={`select-none overflow-visible ${className}`}
      aria-label="Diagrama de digitación de ocarina de 12 huecos"
    >
      {/* Main ocarina ceramic body silhouette */}
      <path
        d="M 14 52 C 12 24, 46 10, 92 12 C 138 14, 174 28, 172 52 C 170 68, 146 74, 114 72 C 98 71, 86 71, 74 73 C 58 76, 46 84, 34 81 C 22 78, 16 66, 14 52 Z"
        className={
          disabled
            ? 'fill-rose-500/10 stroke-rose-400/70 dark:fill-rose-500/15 dark:stroke-rose-400/60'
            : active
              ? 'fill-indigo-500/15 stroke-indigo-500 dark:fill-indigo-400/20 dark:stroke-indigo-400'
              : 'fill-slate-100 stroke-slate-300 dark:fill-slate-800/90 dark:stroke-slate-600'
        }
        strokeWidth={size === 'xs' ? 2.8 : size === 'sm' ? 2.4 : 2}
      />

      {/* Mouthpiece notch on bottom-left */}
      <path
        d="M 48 73 L 40 87 L 54 89 L 61 74"
        className={
          disabled
            ? 'fill-rose-500/10 stroke-rose-400/60'
            : active
              ? 'fill-indigo-500/15 stroke-indigo-500 dark:stroke-indigo-400'
              : 'fill-slate-100 stroke-slate-300 dark:fill-slate-800/90 dark:stroke-slate-600'
        }
        strokeWidth={size === 'sm' ? 2.2 : 1.8}
        strokeLinejoin="round"
      />

      {/* Subtle center divider line between left and right hand */}
      <line
        x1="92"
        y1="20"
        x2="92"
        y2="62"
        className="stroke-slate-300/60 dark:stroke-slate-600/50"
        strokeWidth="1.2"
        strokeDasharray="2.5 2.5"
      />

      {/* Underside thumb tray indicator */}
      <rect
        x="52"
        y="78"
        width="80"
        height="24"
        rx="12"
        className="fill-slate-200/45 stroke-slate-300/70 dark:fill-slate-900/60 dark:stroke-slate-700"
        strokeWidth="1.2"
        strokeDasharray="3 2"
      />

      {showLabels && (
        <>
          <text
            x="92"
            y="109"
            textAnchor="middle"
            className="fill-slate-400 dark:fill-slate-500 text-[7px] font-medium"
          >
            PULGARES (PARTE INFERIOR)
          </text>
          <text
            x="55"
            y="21"
            textAnchor="middle"
            className="fill-slate-400 dark:fill-slate-500 text-[6.5px] font-semibold"
          >
            MANO IZQ.
          </text>
          <text
            x="130"
            y="21"
            textAnchor="middle"
            className="fill-slate-400 dark:fill-slate-500 text-[6.5px] font-semibold"
          >
            MANO DER.
          </text>
        </>
      )}

      {/* Render all 12 holes */}
      {HOLE_SPECS.map((spec) => {
        const closed = holes[spec.key];
        const closedClass = disabled
          ? 'fill-rose-500 stroke-rose-600 dark:fill-rose-400 dark:stroke-rose-300'
          : active
            ? 'fill-indigo-600 stroke-indigo-700 dark:fill-indigo-400 dark:stroke-indigo-300'
            : 'fill-slate-800 stroke-slate-900 dark:fill-indigo-400 dark:stroke-indigo-300';

        const openClass = disabled
          ? 'fill-white stroke-rose-400 dark:fill-slate-900 dark:stroke-rose-400/80'
          : 'fill-white stroke-slate-400 dark:fill-slate-900 dark:stroke-slate-500';

        return (
          <g
            key={spec.key}
            className={interactive ? 'cursor-pointer group' : undefined}
            onClick={
              interactive && onToggleHole
                ? (e) => {
                    e.stopPropagation();
                    onToggleHole(spec.key);
                  }
                : undefined
            }
          >
            <title>
              {HOLE_LABELS_ES[spec.key]} ({closed ? 'Tapado' : 'Abierto'})
            </title>
            {interactive && (
              <circle
                cx={spec.cx}
                cy={spec.cy}
                r={spec.r + 3.5}
                className="fill-transparent group-hover:fill-indigo-500/20 transition-colors"
              />
            )}
            <circle
              cx={spec.cx}
              cy={spec.cy}
              r={spec.r}
              className={`transition-all duration-150 ${closed ? closedClass : openClass}`}
              strokeWidth={spec.isSub ? 1.5 : 1.9}
            />
            {showLabels && !spec.isSub && (
              <text
                x={spec.cx}
                y={spec.cy + 2.3}
                textAnchor="middle"
                className={`pointer-events-none text-[5.5px] font-bold ${
                  closed
                    ? 'fill-white dark:fill-slate-950'
                    : 'fill-slate-500 dark:fill-slate-400'
                }`}
              >
                {spec.key}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
};

