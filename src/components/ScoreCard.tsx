import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, GripVertical, Minus, Plus, Sparkles, Trash2, Volume2 } from 'lucide-react';
import {
  getMidiLabel,
  getOcarinaNote,
  MAX_OCARINA_MIDI,
  MIN_OCARINA_MIDI,
  suggestNoteAdaptations,
} from '../lib/ocarinaData';
import { ocarinaSynth } from '../lib/ocarinaSynth';
import type { DisplayMode, NotationStyle, ScoreNote } from '../types';
import { OcarinaDiagram } from './OcarinaDiagram';

export const DURATION_STEPS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];

interface ScoreCardProps {
  note: ScoreNote;
  index: number;
  transpose: number;
  disabledMidis: number[];
  displayMode: DisplayMode;
  notationStyle: NotationStyle;
  showOctave: boolean;
  cardSize?: 'xs' | 'sm' | 'md';
  isPlaying?: boolean;
  practiceStatus?: 'pending' | 'current' | 'hit' | 'miss';
  editable?: boolean;
  isDragOver?: boolean;
  dragOverSide?: 'before' | 'after' | null;
  onDelete?: (index: number) => void;
  onSetDuration?: (index: number, duration: number) => void;
  onReplaceMidi?: (index: number, newEffectiveMidi: number) => void;
  onInsertPauseAfter?: (index: number) => void;
  onDragStartCard?: (index: number, e: React.DragEvent) => void;
  onDragOverCard?: (index: number, side: 'before' | 'after', e: React.DragEvent) => void;
  onDragLeaveCard?: () => void;
  onDropOnCard?: (index: number, side: 'before' | 'after', e: React.DragEvent) => void;
}

function formatDurationBadge(duration: number): { symbol: string; label: string } {
  if (duration <= 0.25) return { symbol: '𝅘𝅥𝅯', label: '¼ tiempo (semicorchea)' };
  if (duration <= 0.5) return { symbol: '♪', label: '½ tiempo (corchea)' };
  if (duration <= 0.75) return { symbol: '♪.', label: '¾ tiempo' };
  if (duration <= 1) return { symbol: '♩', label: '1 tiempo (negra)' };
  if (duration <= 1.5) return { symbol: '♩.', label: '1.5 tiempos' };
  if (duration <= 2) return { symbol: '𝅗𝅥', label: '2 tiempos (blanca)' };
  if (duration <= 3) return { symbol: '𝅗𝅥.', label: '3 tiempos' };
  return { symbol: '𝅝', label: `${duration} tiempos (redonda)` };
}

function stepDuration(current: number, dir: -1 | 1): number {
  let closestIdx = 0;
  let bestDist = Infinity;
  DURATION_STEPS.forEach((d, idx) => {
    const dist = Math.abs(d - current);
    if (dist < bestDist) {
      bestDist = dist;
      closestIdx = idx;
    }
  });
  const nextIdx = Math.max(0, Math.min(DURATION_STEPS.length - 1, closestIdx + dir));
  return DURATION_STEPS[nextIdx];
}

export const ScoreCard: React.FC<ScoreCardProps> = ({
  note,
  index,
  transpose,
  disabledMidis,
  displayMode,
  notationStyle,
  showOctave,
  cardSize = 'sm',
  isPlaying = false,
  practiceStatus,
  editable = false,
  isDragOver = false,
  dragOverSide = null,
  onDelete,
  onSetDuration,
  onReplaceMidi,
  onInsertPauseAfter,
  onDragStartCard,
  onDragOverCard,
  onDragLeaveCard,
  onDropOnCard,
}) => {
  const [clickedPulse, setClickedPulse] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  const effectiveMidi = note.midi !== null ? note.midi + transpose : null;
  const ocarinaNote = getOcarinaNote(effectiveMidi);
  const isOutOfRange =
    effectiveMidi !== null && (effectiveMidi < MIN_OCARINA_MIDI || effectiveMidi > MAX_OCARINA_MIDI);
  const isDisabledFingering =
    effectiveMidi !== null && !isOutOfRange && disabledMidis.includes(effectiveMidi);
  const isProblem = isOutOfRange || isDisabledFingering;

  const adaptations = useMemo(() => {
    if (!editable || !isProblem || effectiveMidi === null) return [];
    return suggestNoteAdaptations(effectiveMidi, disabledMidis).slice(0, 2);
  }, [editable, isProblem, effectiveMidi, disabledMidis]);

  const durInfo = formatDurationBadge(note.duration);
  const isCompact = cardSize === 'xs';
  const isLarge = cardSize === 'md';

  // Subtle visual width scaling so longer durations look visibly longer on the score!
  const widthFactor = isCompact ? 0.55 : isLarge ? 1.25 : 1;
  const extraWidthPx = Math.round(
    (note.duration >= 3 ? 40 : note.duration >= 2 ? 26 : note.duration >= 1.5 ? 12 : 0) * widthFactor
  );

  const handlePlayTone = () => {
    if (effectiveMidi === null || isResizing) return;
    ocarinaSynth.playNote(effectiveMidi, Math.min(1.5, Math.max(0.4, note.duration * 0.55)));
    setClickedPulse(true);
    window.setTimeout(() => setClickedPulse(false), 550);
  };

  // Drag right-edge handle to stretch or shrink duration visually!
  const handleResizePointerDown = (e: React.PointerEvent) => {
    if (!editable || !onSetDuration) return;
    e.stopPropagation();
    e.preventDefault();
    setIsResizing(true);

    const startX = e.clientX;
    let startStepIdx = DURATION_STEPS.findIndex((d) => Math.abs(d - note.duration) < 0.05);
    if (startStepIdx < 0) startStepIdx = 3; // 1 beat default
    let lastApplied = note.duration;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const deltaSteps = Math.round(dx / 24);
      const nextIdx = Math.max(0, Math.min(DURATION_STEPS.length - 1, startStepIdx + deltaSteps));
      const nextDur = DURATION_STEPS[nextIdx];
      if (nextDur !== lastApplied) {
        lastApplied = nextDur;
        onSetDuration(index, nextDur);
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.setTimeout(() => setIsResizing(false), 40);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const computeDropSide = (e: React.DragEvent): 'before' | 'after' => {
    const rect = cardRef.current?.getBoundingClientRect();
    if (!rect) return 'before';
    return e.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
  };

  // Practice / state border styling
  let statusClasses =
    'border-slate-200/90 bg-white hover:border-indigo-400/70 hover:shadow-md dark:border-slate-800 dark:bg-slate-900/90 dark:hover:border-indigo-500/60';

  if (practiceStatus === 'current' || isPlaying) {
    statusClasses =
      'border-indigo-500 bg-indigo-50/90 shadow-lg shadow-indigo-500/20 scale-[1.04] ring-2 ring-indigo-500/40 dark:border-indigo-400 dark:bg-indigo-950/60';
  } else if (practiceStatus === 'hit') {
    statusClasses =
      'border-emerald-500/80 bg-emerald-50/70 dark:border-emerald-500/70 dark:bg-emerald-950/35';
  } else if (practiceStatus === 'miss') {
    statusClasses =
      'border-rose-500/70 bg-rose-50/70 dark:border-rose-500/60 dark:bg-rose-950/35';
  } else if (isProblem) {
    statusClasses =
      'border-amber-400/90 bg-amber-50/70 dark:border-amber-500/60 dark:bg-amber-950/25';
  }

  const dropIndicatorClass = isDragOver
    ? dragOverSide === 'before'
      ? 'ring-2 ring-indigo-500/30 before:content-[""] before:absolute before:-left-2 before:top-1 before:bottom-1 before:w-1 before:rounded-full before:bg-indigo-500'
      : 'ring-2 ring-indigo-500/30 after:content-[""] after:absolute after:-right-2 after:top-1 after:bottom-1 after:w-1 after:rounded-full after:bg-indigo-500'
    : '';

  const dragProps = editable
    ? {
        draggable: !isResizing,
        onDragStart: (e: React.DragEvent) => {
          if (isResizing) {
            e.preventDefault();
            return;
          }
          onDragStartCard?.(index, e);
        },
        onDragOver: (e: React.DragEvent) => {
          e.preventDefault();
          onDragOverCard?.(index, computeDropSide(e), e);
        },
        onDragLeave: () => onDragLeaveCard?.(),
        onDrop: (e: React.DragEvent) => {
          e.preventDefault();
          onDropOnCard?.(index, computeDropSide(e), e);
        },
      }
    : {};

  // Inline duration stepper (− [dur] + on sm/md; tap-to-cycle pill on xs compact mobile)
  const renderDurationControls = () => {
    if (isCompact) {
      return (
        <button
          type="button"
          onClick={(e) => {
            if (editable && onSetDuration) {
              e.stopPropagation();
              const nextIdx =
                (DURATION_STEPS.findIndex((d) => Math.abs(d - note.duration) < 0.05) + 1) %
                DURATION_STEPS.length;
              onSetDuration(index, DURATION_STEPS[nextIdx]);
            }
          }}
          title={`Duración: ${durInfo.label} (toca para cambiar)`}
          className="rounded bg-slate-100/90 px-1 py-0.2 text-[9px] font-bold text-slate-600 dark:bg-slate-800/90 dark:text-slate-300 cursor-pointer"
        >
          {note.duration}t
        </button>
      );
    }

    return (
      <div
        className="flex items-center gap-0.5 rounded-md bg-slate-100/90 px-1 py-0.5 dark:bg-slate-800/90"
        onClick={(e) => e.stopPropagation()}
      >
        {editable && onSetDuration && (
          <button
            type="button"
            onClick={() => onSetDuration(index, stepDuration(note.duration, -1))}
            disabled={note.duration <= DURATION_STEPS[0]}
            title="Acortar tiempo"
            className="flex h-4 w-4 items-center justify-center rounded text-slate-500 hover:bg-indigo-500/20 hover:text-indigo-500 disabled:opacity-30 cursor-pointer"
          >
            <Minus className="h-2.5 w-2.5" />
          </button>
        )}
        <span
          className="px-0.5 text-[10px] font-bold text-slate-600 dark:text-slate-300"
          title={`Duración: ${durInfo.label} (usa −/+ o arrastra el borde derecho)`}
        >
          {durInfo.symbol} {note.duration}t
        </span>
        {editable && onSetDuration && (
          <button
            type="button"
            onClick={() => onSetDuration(index, stepDuration(note.duration, 1))}
            disabled={note.duration >= DURATION_STEPS[DURATION_STEPS.length - 1]}
            title="Alargar tiempo"
            className="flex h-4 w-4 items-center justify-center rounded text-slate-500 hover:bg-indigo-500/20 hover:text-indigo-500 disabled:opacity-30 cursor-pointer"
          >
            <Plus className="h-2.5 w-2.5" />
          </button>
        )}
      </div>
    );
  };

  // Rest (Pausa) Card
  if (effectiveMidi === null) {
    const restBaseW = isCompact
      ? displayMode === 'solfege'
        ? 52
        : 66
      : displayMode === 'solfege'
        ? 84
        : 96;
    return (
      <div
        ref={cardRef}
        {...dragProps}
        style={{ minWidth: restBaseW + extraWidthPx }}
        className={`group relative flex flex-col items-center justify-between rounded-xl border border-dashed ${
          isCompact ? 'px-1.5 py-1.5' : 'px-2.5 py-2'
        } transition-all select-none ${
          editable ? 'cursor-grab active:cursor-grabbing' : ''
        } ${statusClasses} ${dropIndicatorClass} ${
          isCompact
            ? displayMode === 'solfege'
              ? 'min-h-[58px]'
              : 'min-h-[78px]'
            : displayMode === 'solfege'
              ? 'min-h-[82px]'
              : 'min-h-[114px]'
        }`}
        title={`Silencio (${durInfo.label}) — Arrastra para mover o usa −/+ para cambiar tiempo`}
      >
        <div className="flex w-full items-center justify-between gap-1">
          {editable && !isCompact && (
            <GripVertical className="h-3 w-3 shrink-0 text-slate-300 group-hover:text-indigo-400 dark:text-slate-600" />
          )}
          {renderDurationControls()}
        </div>

        {editable && onDelete && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(index);
            }}
            className="absolute -top-2 -right-2 hidden group-hover:flex h-5 w-5 items-center justify-center rounded-full bg-rose-500 text-white shadow hover:bg-rose-600 cursor-pointer z-10"
            title="Eliminar pausa"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        )}

        <div className="flex flex-col items-center my-0.5">
          <span
            className={`${
              isCompact ? 'text-lg' : 'text-2xl'
            } font-bold text-slate-400 dark:text-slate-500 leading-none`}
          >
            𝄽
          </span>
          <span
            className={`mt-0.5 ${
              isCompact ? 'text-[9px]' : 'text-[11px]'
            } font-semibold text-slate-400 dark:text-slate-500`}
          >
            Pausa
          </span>
        </div>

        {/* Right-edge duration resize handle */}
        {editable && onSetDuration && (
          <div
            onPointerDown={handleResizePointerDown}
            title="Arrastra el borde derecho para alargar o acortar esta pausa"
            className="absolute top-2 bottom-2 right-0 w-2 cursor-ew-resize rounded-r-xl transition-colors hover:bg-indigo-500/35"
          />
        )}
      </div>
    );
  }

  const label = getMidiLabel(effectiveMidi, notationStyle, showOctave);
  const noteBaseW = isCompact
    ? displayMode === 'solfege'
      ? 56
      : 74
    : isLarge
      ? displayMode === 'solfege'
        ? 104
        : 136
      : displayMode === 'solfege'
        ? 88
        : 112;

  return (
    <div
      ref={cardRef}
      {...dragProps}
      onClick={handlePlayTone}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handlePlayTone();
        }
      }}
      style={{ minWidth: noteBaseW + extraWidthPx }}
      title={
        isOutOfRange
          ? `${label} — Fuera del rango de la ocarina 12H (La4–Fa6). Clic para escuchar, arrastra para mover.`
          : isDisabledFingering
            ? `${label} — Digitación deshabilitada. Clic para escuchar, arrastra para mover.`
            : `${label} — Clic para escuchar • Arrastra para mover • Borde derecho para alargar tiempo`
      }
      className={`group relative flex cursor-pointer flex-col items-center justify-between rounded-xl border ${
        isCompact ? 'px-1.5 py-1.5' : 'px-2.5 py-2'
      } transition-all duration-150 select-none ${statusClasses} ${dropIndicatorClass} ${
        clickedPulse ? 'animate-note-pulse' : ''
      } ${displayMode === 'solfege' ? (isCompact ? 'py-1.5' : 'py-2.5') : ''}`}
    >
      {/* Top bar: drag grip + duration stepper + status/sound */}
      <div className="flex w-full items-center justify-between gap-0.5 text-[10px]">
        <div className="flex items-center gap-0.5">
          {editable && !isCompact && (
            <GripVertical className="h-3 w-3 shrink-0 cursor-grab text-slate-300 group-hover:text-indigo-400 dark:text-slate-600" />
          )}
          {renderDurationControls()}
        </div>

        {isProblem ? (
          <span
            className="flex items-center gap-0.5 rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold text-amber-700 dark:text-amber-300"
            title={isOutOfRange ? 'Fuera de rango A4–F6' : 'Digitación deshabilitada'}
          >
            <AlertTriangle className="h-2.5 w-2.5" />
          </span>
        ) : (
          !isCompact && (
            <Volume2 className="h-3 w-3 shrink-0 text-slate-300 transition-colors group-hover:text-indigo-500 dark:text-slate-600 dark:group-hover:text-indigo-400" />
          )
        )}
      </div>

      {/* Hover action pills: Delete & Insert Pause after */}
      {editable && (
        <div className="absolute -top-2.5 -right-2 hidden group-hover:flex items-center gap-1 z-10">
          {onInsertPauseAfter && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onInsertPauseAfter(index);
              }}
              className="flex h-5 items-center gap-0.5 rounded-full bg-indigo-600 px-1.5 text-[9px] font-bold text-white shadow hover:bg-indigo-500 cursor-pointer"
              title="Insertar pausa después de esta nota"
            >
              +𝄽
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(index);
              }}
              className="flex h-5 w-5 items-center justify-center rounded-full bg-rose-500 text-white shadow hover:bg-rose-600 cursor-pointer"
              title="Eliminar nota"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          )}
        </div>
      )}

      {/* Ocarina holes diagram */}
      {(displayMode === 'both' || displayMode === 'holes') && (
        <div className={`${isCompact ? 'my-0.5' : 'my-1.5'} flex items-center justify-center`}>
          {ocarinaNote ? (
            <OcarinaDiagram
              holes={ocarinaNote.holes}
              size={isCompact ? 'xs' : isLarge ? 'md' : 'sm'}
              disabled={isDisabledFingering}
              active={isPlaying || practiceStatus === 'current' || clickedPulse}
            />
          ) : (
            <div
              className={`flex ${
                isCompact ? 'h-[40px] w-[64px] text-[8px]' : 'h-[58px] w-[92px] text-[10px]'
              } flex-col items-center justify-center rounded-lg border border-dashed border-amber-400/70 bg-amber-500/10 font-semibold text-amber-700 dark:text-amber-300`}
            >
              <span>Fuera</span>
              <span>rango</span>
            </div>
          )}
        </div>
      )}

      {/* Solfege / Note Name */}
      {(displayMode === 'both' || displayMode === 'solfege') && (
        <div className="flex flex-col items-center">
          <span
            className={`font-bold tracking-tight ${
              displayMode === 'solfege'
                ? isCompact
                  ? 'text-sm my-0.5'
                  : 'text-xl my-1'
                : isCompact
                  ? 'text-[11px]'
                  : 'text-sm'
            } ${
              isProblem
                ? 'text-amber-700 dark:text-amber-300'
                : isPlaying || practiceStatus === 'current'
                  ? 'text-indigo-700 dark:text-indigo-300'
                  : 'text-slate-800 dark:text-slate-100'
            }`}
          >
            {label}
          </span>
        </div>
      )}

      {/* Quick inline adaptation chips for out-of-range / disabled notes */}
      {editable && isProblem && onReplaceMidi && adaptations.length > 0 && (
        <div
          className="mt-1.5 flex w-full flex-wrap items-center justify-center gap-1 border-t border-amber-300/50 pt-1.5 dark:border-amber-700/50"
          onClick={(e) => e.stopPropagation()}
        >
          {adaptations.map((opt) => (
            <button
              key={opt.targetMidi}
              type="button"
              onClick={() => {
                ocarinaSynth.playNote(opt.targetMidi, 0.6, 0.4);
                onReplaceMidi(index, opt.targetMidi);
              }}
              title={`Adaptar a ${getMidiLabel(opt.targetMidi, notationStyle, true)} — ${opt.reason}`}
              className={`flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[9px] font-bold transition cursor-pointer ${
                opt.kind === 'octave'
                  ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                  : 'bg-amber-500/20 text-amber-800 hover:bg-amber-500 hover:text-white dark:text-amber-200'
              }`}
            >
              {opt.kind === 'octave' && <Sparkles className="h-2.5 w-2.5" />}
              → {getMidiLabel(opt.targetMidi, notationStyle, true)}
            </button>
          ))}
        </div>
      )}

      {/* Right-edge duration drag-resize handle */}
      {editable && onSetDuration && (
        <div
          onPointerDown={handleResizePointerDown}
          title="Arrastra este borde derecho para alargar o acortar el tiempo de la nota"
          className="absolute top-2 bottom-2 right-0 w-2 cursor-ew-resize rounded-r-xl transition-colors hover:bg-indigo-500/35"
        />
      )}
    </div>
  );
};
