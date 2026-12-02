import React, { useMemo, useState } from 'react';
import { Ban, CheckCircle2, Info, Sparkles, Volume2 } from 'lucide-react';
import {
  DISABLED_PRESETS,
  findNoteByFingering,
  getMidiLabel,
  OCARINA_NOTES,
} from '../lib/ocarinaData';
import { ocarinaSynth } from '../lib/ocarinaSynth';
import type { FingeringMap, HoleKey, NotationStyle } from '../types';
import { OcarinaDiagram } from './OcarinaDiagram';

interface FingeringStudioProps {
  disabledMidis: number[];
  notationStyle: NotationStyle;
  onChangeDisabledMidis: (midis: number[]) => void;
}

export const FingeringStudio: React.FC<FingeringStudioProps> = ({
  disabledMidis,
  notationStyle,
  onChangeDisabledMidis,
}) => {
  const [selectedMidi, setSelectedMidi] = useState<number>(72); // Do5 default
  const [customHoles, setCustomHoles] = useState<FingeringMap>(
    () => OCARINA_NOTES.find((n) => n.midi === 72)!.holes
  );
  const [playingMidi, setPlayingMidi] = useState<number | null>(null);

  const matchedNote = useMemo(() => findNoteByFingering(customHoles), [customHoles]);

  const disabledSet = useMemo(() => new Set(disabledMidis), [disabledMidis]);

  const selectAndPlayNote = (midi: number) => {
    const def = OCARINA_NOTES.find((n) => n.midi === midi);
    if (!def) return;
    setSelectedMidi(midi);
    setCustomHoles({ ...def.holes });
    setPlayingMidi(midi);
    ocarinaSynth.playNote(midi, 0.9, 0.45);
    window.setTimeout(() => {
      setPlayingMidi((curr) => (curr === midi ? null : curr));
    }, 850);
  };

  const handleToggleHole = (hole: HoleKey) => {
    const next: FingeringMap = { ...customHoles, [hole]: !customHoles[hole] };
    setCustomHoles(next);
    const matched = findNoteByFingering(next);
    if (matched) {
      setSelectedMidi(matched.midi);
      setPlayingMidi(matched.midi);
      ocarinaSynth.playNote(matched.midi, 0.75, 0.42);
      window.setTimeout(() => {
        setPlayingMidi((curr) => (curr === matched.midi ? null : curr));
      }, 700);
    }
  };

  const toggleDisabled = (midi: number, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const next = new Set(disabledMidis);
    if (next.has(midi)) {
      next.delete(midi);
    } else {
      next.add(midi);
    }
    onChangeDisabledMidis(Array.from(next).sort((a, b) => a - b));
  };

  const activeNoteDef = matchedNote ?? OCARINA_NOTES.find((n) => n.midi === selectedMidi) ?? null;

  const isNarrow = typeof window !== 'undefined' && window.innerWidth < 640;

  return (
    <div className="flex h-full flex-col overflow-y-auto p-3 sm:p-6 space-y-4 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Mi Ocarina 12 Huecos (Alto C)
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Haz clic en cualquier digitación para escuchar su tono y compararlo con tu ocarina real.
            Marca como <span className="font-semibold text-rose-500">deshabilitadas</span> las notas
            que no suenen bien en tu instrumento.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-sm shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <span className="text-slate-500 dark:text-slate-400">Digitaciones activas:</span>
          <span className="font-bold text-indigo-600 dark:text-indigo-400">
            {OCARINA_NOTES.length - disabledMidis.length} / {OCARINA_NOTES.length}
          </span>
        </div>
      </div>

      {/* Interactive Virtual Ocarina + Presets */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Big Interactive Ocarina */}
        <div className="xl:col-span-7 flex flex-col items-center justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
          <div className="flex w-full items-center justify-between">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-500">
                Ocarina Virtual Interactiva
              </span>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Haz clic en los huecos para probar combinaciones o presiona "Escuchar Tono"
              </p>
            </div>
            {matchedNote && (
              <button
                type="button"
                onClick={() => selectAndPlayNote(matchedNote.midi)}
                className="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-md shadow-indigo-500/25 transition hover:bg-indigo-500 cursor-pointer"
              >
                <Volume2 className="h-4 w-4" />
                Escuchar {getMidiLabel(matchedNote.midi, notationStyle, true)}
              </button>
            )}
          </div>

          <div className="my-3 sm:my-4 flex flex-col items-center">
            <OcarinaDiagram
              holes={customHoles}
              size={isNarrow ? 'md' : 'lg'}
              interactive
              onToggleHole={handleToggleHole}
              disabled={matchedNote ? disabledSet.has(matchedNote.midi) : false}
              active={matchedNote !== null && playingMidi === matchedNote.midi}
            />
          </div>

          <div className="w-full rounded-xl bg-slate-50 px-4 py-3 dark:bg-slate-800/70">
            {matchedNote ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-lg font-extrabold text-slate-900 dark:text-white">
                      {matchedNote.solfegeFull}
                    </span>
                    <span className="rounded-md bg-slate-200/80 px-2 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                      {matchedNote.americanFull} • {matchedNote.frequency} Hz
                    </span>
                    {disabledSet.has(matchedNote.midi) && (
                      <span className="rounded-md bg-rose-500/15 px-2 py-0.5 text-xs font-bold text-rose-600 dark:text-rose-400">
                        Deshabilitada
                      </span>
                    )}
                  </div>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                    <Info className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                    {matchedNote.breathTip}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => toggleDisabled(matchedNote.midi)}
                  className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer ${
                    disabledSet.has(matchedNote.midi)
                      ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                      : 'bg-rose-500/15 text-rose-600 hover:bg-rose-500/25 dark:text-rose-400'
                  }`}
                >
                  {disabledSet.has(matchedNote.midi) ? (
                    <>
                      <CheckCircle2 className="h-4 w-4" /> Habilitar esta digitación
                    </>
                  ) : (
                    <>
                      <Ban className="h-4 w-4" /> Marcar como no tocable
                    </>
                  )}
                </button>
              </div>
            ) : (
              <div className="text-center text-xs text-slate-500 dark:text-slate-400">
                Combinación personalizada de huecos (no corresponde a una digitación estándar).
                Selecciona una nota abajo para volver a una digitación estándar.
                {activeNoteDef && (
                  <button
                    type="button"
                    onClick={() => selectAndPlayNote(activeNoteDef.midi)}
                    className="ml-2 font-semibold text-indigo-500 hover:underline cursor-pointer"
                  >
                    Restaurar {activeNoteDef.solfegeFull}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Presets & Explanation Card */}
        <div className="xl:col-span-5 flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <Sparkles className="h-4 w-4 text-indigo-500" />
              Perfiles rápidos de ocarina
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Las ocarinas económicas suelen fallar en los agudos (Mi6, Fa6) o sub-huecos graves
              (La4, Sib4). Elige un perfil o desactiva notas una por una abajo:
            </p>

            <div className="mt-4 space-y-2.5">
              {Object.entries(DISABLED_PRESETS).map(([key, preset]) => {
                const isSame =
                  preset.midis.length === disabledMidis.length &&
                  preset.midis.every((m) => disabledSet.has(m));
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onChangeDisabledMidis([...preset.midis])}
                    className={`w-full rounded-xl border p-3 text-left transition cursor-pointer ${
                      isSame
                        ? 'border-indigo-500 bg-indigo-50/70 dark:border-indigo-400 dark:bg-indigo-950/40'
                        : 'border-slate-200 hover:border-indigo-300 dark:border-slate-800 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                        {preset.name}
                      </span>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                        {preset.midis.length} bloq.
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {preset.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-indigo-200/70 bg-indigo-50/50 p-3 text-xs text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-200">
            <strong>Tip automático:</strong> Cuando deshabilitas digitaciones aquí, el editor de
            partituras te avisará si una canción usa esas notas y te ofrecerá{' '}
            <strong>Auto-transponer</strong> la canción a una tonalidad donde puedas tocarla sin
            problemas.
          </div>
        </div>
      </div>

      {/* Complete 21-note chromatic grid */}
      <div>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
            Todas las digitaciones (La4 – Fa6) • Clic para escuchar tono
          </h3>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:gap-3 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-7">
          {OCARINA_NOTES.map((note) => {
            const isDis = disabledSet.has(note.midi);
            const isSel = selectedMidi === note.midi;
            const isPlay = playingMidi === note.midi;
            return (
              <div
                key={note.midi}
                onClick={() => selectAndPlayNote(note.midi)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    selectAndPlayNote(note.midi);
                  }
                }}
                className={`group relative flex cursor-pointer flex-col items-center rounded-2xl border p-3 transition-all ${
                  isDis
                    ? 'border-rose-300/80 bg-rose-50/50 opacity-85 hover:opacity-100 dark:border-rose-800/70 dark:bg-rose-950/25'
                    : isSel
                      ? 'border-indigo-500 bg-indigo-50/60 shadow-md shadow-indigo-500/10 dark:border-indigo-400 dark:bg-indigo-950/40'
                      : 'border-slate-200 bg-white hover:border-indigo-400 hover:shadow-sm dark:border-slate-800 dark:bg-slate-900/80'
                } ${isPlay ? 'animate-note-pulse' : ''}`}
              >
                {/* Header: note label + disable toggle */}
                <div className="flex w-full items-center justify-between">
                  <div className="flex flex-col leading-tight">
                    <span
                      className={`text-sm font-extrabold ${
                        isDis
                          ? 'text-rose-600 line-through dark:text-rose-400'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {getMidiLabel(note.midi, notationStyle, true)}
                    </span>
                    <span className="text-[10px] font-medium text-slate-400">
                      {notationStyle === 'solfege' ? note.americanFull : note.solfegeFull} •{' '}
                      {Math.round(note.frequency)}Hz
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => toggleDisabled(note.midi, e)}
                    title={
                      isDis
                        ? 'Digitación bloqueada — clic para habilitarla'
                        : 'Clic para marcar esta digitación como no tocable en tu ocarina'
                    }
                    className={`flex h-7 w-7 items-center justify-center rounded-lg transition cursor-pointer ${
                      isDis
                        ? 'bg-rose-500 text-white hover:bg-rose-600'
                        : 'bg-slate-100 text-slate-400 hover:bg-rose-100 hover:text-rose-600 dark:bg-slate-800 dark:text-slate-500 dark:hover:bg-rose-950 dark:hover:text-rose-400'
                    }`}
                  >
                    <Ban className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Diagram */}
                <div className="my-1.5 sm:my-2">
                  <OcarinaDiagram
                    holes={note.holes}
                    size={isNarrow ? 'xs' : 'sm'}
                    disabled={isDis}
                    active={isPlay}
                  />
                </div>

                {/* Footer */}
                <div className="flex w-full items-center justify-between text-[10px] font-medium">
                  <span
                    className={
                      isDis
                        ? 'text-rose-600 dark:text-rose-400 font-semibold'
                        : 'text-slate-400 group-hover:text-indigo-500'
                    }
                  >
                    {isDis ? 'Deshabilitada' : 'Clic para oír'}
                  </span>
                  <Volume2 className="h-3 w-3 text-slate-400 group-hover:text-indigo-500" />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

