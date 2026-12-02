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
 * Authentic 12-hole Alto C transverse ocarina layout (viewBox 0 0 188 116),
 * modeled directly after a real 12H ocarina:
 * - Left hand ascending diagonal: L4 -> L3 (with tiny Ls tucked below) -> L2 -> L1 (highest)
 * - Right hand ergonomic sweep: R1 (low center) -> R2 (with Rs directly above) -> R3 -> R4 (pointed tip)
 * - Underside thumb tray: Left Thumb (LT) and Right Thumb (RT) cleanly separated below
 */
const HOLE_SPECS: HoleSpec[] = [
  // Left hand (4 main holes climbing diagonally up-right + tiny subhole directly under L3)
  { key: 'L4', cx: 25, cy: 44, r: 5.6 },
  { key: 'L3', cx: 44.5, cy: 42, r: 7.4 },
  { key: 'Ls', cx: 48, cy: 55.5, r: 3.1, isSub: true },
  { key: 'L2', cx: 67, cy: 33.5, r: 7.4 },
  { key: 'L1', cx: 89, cy: 23.5, r: 7.2 },

  // Right hand (low-center R1, paired Rs above R2, then R3 and small R4 toward the pointed tip)
  { key: 'R1', cx: 97, cy: 53, r: 6.9 },
  { key: 'Rs', cx: 116, cy: 30, r: 3.8, isSub: true },
  { key: 'R2', cx: 119.5, cy: 44.5, r: 6.1 },
  { key: 'R3', cx: 142, cy: 38.5, r: 6.2 },
  { key: 'R4', cx: 162.5, cy: 41.5, r: 4.8 },

  // Underside thumb holes (clearly separated below the body, right of the mouthpiece)
  { key: 'LT', cx: 98, cy: 91, r: 7.6, isThumb: true },
  { key: 'RT', cx: 138, cy: 91, r: 7.6, isThumb: true },
];

const SIZE_MAP = {
  xs: { width: 66, height: 41 },
  sm: { width: 94, height: 58 },
  md: { width: 150, height: 93 },
  lg: { width: 326, height: 202 },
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
      viewBox="0 0 188 116"
      width={dims.width}
      height={dims.height}
      className={`select-none overflow-visible ${className}`}
      aria-label="Diagrama de digitación de ocarina de 12 huecos"
    >
      {/* Authentic transverse 12H ocarina silhouette with seamless bottom-left mouthpiece */}
      <path
        d="M 10 43 C 10 19, 39 10, 82 11 C 126 12, 166 24, 178 38 C 182 42, 181 46, 175 49 C 156 61, 117 71, 72 72 L 69 85 Q 58.5 87.5, 48 85 L 46 71 C 23 68, 10 58, 10 43 Z"
        className={
          disabled
            ? 'fill-rose-500/10 stroke-rose-400/70 dark:fill-rose-500/15 dark:stroke-rose-400/60'
            : active
              ? 'fill-indigo-500/15 stroke-indigo-500 dark:fill-indigo-400/20 dark:stroke-indigo-400'
              : 'fill-slate-100 stroke-slate-300 dark:fill-slate-800/90 dark:stroke-slate-600'
        }
        strokeWidth={size === 'xs' ? 2.8 : size === 'sm' ? 2.4 : 2}
        strokeLinejoin="round"
      />

      {/* Subtle mouthpiece collar accent line */}
      <path
        d="M 47.2 76.5 Q 58.5 78.2, 70 76.5"
        className={
          disabled
            ? 'fill-none stroke-rose-400/40'
            : active
              ? 'fill-none stroke-indigo-500/45 dark:stroke-indigo-400/45'
              : 'fill-none stroke-slate-300/80 dark:stroke-slate-600/70'
        }
        strokeWidth={size === 'xs' ? 1.6 : 1.3}
        strokeLinecap="round"
      />

      {/* Underside thumb tray indicator */}
      <rect
        x="80"
        y="79"
        width="76"
        height="24"
        rx="12"
        className="fill-slate-200/45 stroke-slate-300/70 dark:fill-slate-900/60 dark:stroke-slate-700"
        strokeWidth="1.2"
        strokeDasharray="3 2"
      />

      {showLabels && (
        <>
          <text
            x="118"
            y="111.5"
            textAnchor="middle"
            className="fill-slate-400 dark:fill-slate-500 text-[6.8px] font-medium"
          >
            PULGARES (PARTE INFERIOR)
          </text>
          <text
            x="44"
            y="8"
            textAnchor="middle"
            className="fill-slate-400 dark:fill-slate-500 text-[6.5px] font-semibold"
          >
            MANO IZQ.
          </text>
          <text
            x="138"
            y="14"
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
                r={spec.r + 3.2}
                className="fill-transparent group-hover:fill-indigo-500/20 transition-colors"
              />
            )}
            <circle
              cx={spec.cx}
              cy={spec.cy}
              r={spec.r}
              className={`transition-all duration-150 ${closed ? closedClass : openClass}`}
              strokeWidth={spec.isSub ? 1.45 : 1.85}
            />
            {showLabels && !spec.isSub && (
              <text
                x={spec.cx}
                y={spec.cy + 2.1}
                textAnchor="middle"
                className={`pointer-events-none text-[5.1px] font-bold ${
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

