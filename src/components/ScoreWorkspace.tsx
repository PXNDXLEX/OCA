import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Database,
  FileAudio,
  Globe,
  GripHorizontal,
  Keyboard,
  ListMusic,
  Music,
  Play,
  Plus,
  Save,
  Search,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  X,
  Youtube,
} from 'lucide-react';
import {
  adaptUnplayableNotes,
  findBestTransposition,
  getMidiLabel,
  isMidiPlayable,
  OCARINA_NOTES,
} from '../lib/ocarinaData';
import { ocarinaSynth } from '../lib/ocarinaSynth';
import { createNoteId, parseScoreText, serializeScoreToText } from '../lib/scoreParser';
import type { AppSettings, DisplayMode, ScoreNote, SongRecord } from '../types';
import { AudioSourceImporter } from './AudioSourceImporter';
import { MidiLibraryImporter } from './MidiLibraryImporter';
import { ScoreCard } from './ScoreCard';

interface ScoreWorkspaceProps {
  songs: SongRecord[];
  activeSongId: number | null;
  settings: AppSettings;
  onSelectSong: (id: number) => void;
  onSaveSong: (
    song: Omit<SongRecord, 'id' | 'created_at' | 'updated_at'> & { id?: number }
  ) => Promise<SongRecord>;
  onDeleteSong: (id: number) => Promise<void>;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onStartPractice: (songId: number) => void;
}

export const ScoreWorkspace: React.FC<ScoreWorkspaceProps> = ({
  songs,
  activeSongId,
  settings,
  onSelectSong,
  onSaveSong,
  onDeleteSong,
  onUpdateSettings,
  onStartPractice,
}) => {
  const activeSong = useMemo(
    () => songs.find((s) => s.id === activeSongId) ?? songs[0] ?? null,
    [songs, activeSongId]
  );

  const [search, setSearch] = useState('');
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [bpm, setBpm] = useState(100);
  const [transpose, setTranspose] = useState(0);
  const [rawText, setRawText] = useState('');
  const [notes, setNotes] = useState<ScoreNote[]>([]);
  const [sourceType, setSourceType] = useState<'manual' | 'mp3' | 'youtube' | 'midi' | 'preset'>(
    'manual'
  );
  const [unrecognizedTokens, setUnrecognizedTokens] = useState<string[]>([]);

  const supportsYouTube = Boolean(window.ocarinaAPI?.fetchYouTubeAudio);
  const isCompactViewport = () =>
    typeof window !== 'undefined' && (window.innerWidth < 820 || window.innerHeight < 540);
  const [editorTab, setEditorTab] = useState<'text' | 'midi' | 'mp3' | 'youtube'>('text');
  const [dockOpen, setDockOpen] = useState<boolean>(() => !isCompactViewport());
  const [dockExpanded, setDockExpanded] = useState(false);
  const [cardSize, setCardSize] = useState<'xs' | 'sm' | 'md'>(() =>
    isCompactViewport() ? 'xs' : 'sm'
  );
  const [mobileLibraryOpen, setMobileLibraryOpen] = useState(false);
  const [playingIdx, setPlayingIdx] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  // Drag-and-drop state for reordering notes and dropping pauses/new notes between cards
  const [dragTarget, setDragTarget] = useState<{ index: number; side: 'before' | 'after' } | null>(
    null
  );

  // Hydrate editor when active song changes
  useEffect(() => {
    ocarinaSynth.stopAll();
    setIsPlaying(false);
    setPlayingIdx(null);

    if (!activeSong) {
      setTitle('Nueva Canción');
      setArtist('');
      setBpm(100);
      setTranspose(0);
      setRawText('do re mi fa | sol la si do6');
      setNotes(parseScoreText('do re mi fa | sol la si do6').notes);
      setSourceType('manual');
      setDirty(false);
      return;
    }

    setTitle(activeSong.title);
    setArtist(activeSong.artist);
    setBpm(activeSong.bpm);
    setTranspose(activeSong.transpose);
    setRawText(activeSong.raw_text);
    setSourceType(activeSong.source_type);

    try {
      const parsed = JSON.parse(activeSong.notes_json) as ScoreNote[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        setNotes(parsed);
      } else {
        setNotes(parseScoreText(activeSong.raw_text).notes);
      }
    } catch {
      setNotes(parseScoreText(activeSong.raw_text).notes);
    }
    setUnrecognizedTokens([]);
    setDirty(false);
  }, [activeSong?.id]);

  // Stop audio on unmount
  useEffect(() => {
    return () => ocarinaSynth.stopAll();
  }, []);

  const filteredSongs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return songs;
    return songs.filter(
      (s) => s.title.toLowerCase().includes(q) || s.artist.toLowerCase().includes(q)
    );
  }, [songs, search]);

  // Check how many notes violate disabled fingerings or 12H range
  const playabilityStats = useMemo(() => {
    const pitched = notes.filter((n) => n.midi !== null);
    let problems = 0;
    for (const n of pitched) {
      const eff = (n.midi as number) + transpose;
      if (!isMidiPlayable(eff, settings.disabledMidis)) {
        problems++;
      }
    }
    const suggestion = findBestTransposition(notes, settings.disabledMidis, transpose);
    return {
      totalPitched: pitched.length,
      problems,
      suggestion,
    };
  }, [notes, transpose, settings.disabledMidis]);

  const handleTextChange = (text: string) => {
    setRawText(text);
    const parsed = parseScoreText(text);
    setNotes(parsed.notes);
    setUnrecognizedTokens(parsed.unrecognized);
    setDirty(true);
  };

  const commitVisualNotes = (nextNotes: ScoreNote[]) => {
    setNotes(nextNotes);
    setRawText(serializeScoreToText(nextNotes, settings.notationStyle));
    setDirty(true);
  };

  const handleQuickInsertNote = (midi: number | null) => {
    if (midi !== null) {
      ocarinaSynth.playNote(midi, 0.5, 0.35);
    }
    const nextNotes: ScoreNote[] = [
      ...notes,
      {
        id: createNoteId(midi === null ? 'r' : 'q'),
        midi: midi !== null ? midi - transpose : null,
        duration: 1,
      },
    ];
    commitVisualNotes(nextNotes);
  };

  const handleDeleteNote = (index: number) => {
    commitVisualNotes(notes.filter((_, i) => i !== index));
  };

  const handleSetDuration = (index: number, duration: number) => {
    const nextNotes = notes.map((n, i) => (i === index ? { ...n, duration } : n));
    commitVisualNotes(nextNotes);
  };

  const handleReplaceMidi = (index: number, newEffectiveMidi: number) => {
    const nextNotes = notes.map((n, i) =>
      i === index ? { ...n, midi: newEffectiveMidi - transpose } : n
    );
    commitVisualNotes(nextNotes);
  };

  const handleAdaptAllProblems = (strategy: 'octave_first' | 'nearest') => {
    const adapted = adaptUnplayableNotes(notes, transpose, settings.disabledMidis, strategy);
    commitVisualNotes(adapted);
  };

  const handleInsertPauseAfter = (index: number) => {
    const nextNotes = [...notes];
    nextNotes.splice(index + 1, 0, {
      id: createNoteId('r'),
      midi: null,
      duration: 1,
    });
    commitVisualNotes(nextNotes);
  };

  const handleDragStartCard = (index: number, e: React.DragEvent) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('application/x-ocarina-move', String(index));
  };

  const handleDragStartPalette = (midi: number | null, e: React.DragEvent) => {
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData(
      'application/x-ocarina-insert',
      JSON.stringify({ midi: midi !== null ? midi - transpose : null, duration: 1 })
    );
  };

  const handleDropOnCard = (
    targetIndex: number,
    side: 'before' | 'after',
    e: React.DragEvent
  ) => {
    setDragTarget(null);
    const moveRaw = e.dataTransfer.getData('application/x-ocarina-move');
    const insertRaw = e.dataTransfer.getData('application/x-ocarina-insert');

    if (moveRaw !== '') {
      const fromIdx = parseInt(moveRaw, 10);
      if (Number.isNaN(fromIdx) || fromIdx < 0 || fromIdx >= notes.length) return;
      let insertAt = side === 'before' ? targetIndex : targetIndex + 1;
      if (fromIdx === insertAt || fromIdx + 1 === insertAt) return;
      const next = [...notes];
      const [moved] = next.splice(fromIdx, 1);
      if (fromIdx < insertAt) insertAt -= 1;
      next.splice(insertAt, 0, moved);
      commitVisualNotes(next);
      return;
    }

    if (insertRaw) {
      try {
        const parsed = JSON.parse(insertRaw) as { midi: number | null; duration: number };
        const insertAt = side === 'before' ? targetIndex : targetIndex + 1;
        const next = [...notes];
        next.splice(insertAt, 0, {
          id: createNoteId(parsed.midi === null ? 'r' : 'd'),
          midi: parsed.midi,
          duration: parsed.duration || 1,
        });
        commitVisualNotes(next);
      } catch {
        // ignore invalid drag payload
      }
    }
  };

  const handleTogglePlay = () => {
    if (isPlaying) {
      ocarinaSynth.stopAll();
      setIsPlaying(false);
      setPlayingIdx(null);
      return;
    }
    if (notes.length === 0) return;
    setIsPlaying(true);
    ocarinaSynth.playSequence(
      notes,
      bpm,
      transpose,
      (idx) => setPlayingIdx(idx),
      () => {
        setIsPlaying(false);
        setPlayingIdx(null);
      }
    );
  };

  const handleSave = async () => {
    const saved = await onSaveSong({
      id: activeSong?.id,
      title: title.trim() || 'Sin título',
      artist: artist.trim(),
      bpm,
      transpose,
      raw_text: rawText,
      notes_json: JSON.stringify(notes),
      source_type: sourceType,
    });
    onSelectSong(saved.id);
    setDirty(false);
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 1800);
  };

  const handleCreateNew = async () => {
    ocarinaSynth.stopAll();
    setIsPlaying(false);
    const defaultText = 'do re mi fa | sol la si do6';
    const parsed = parseScoreText(defaultText);
    const saved = await onSaveSong({
      title: `Nueva Partitura ${songs.length + 1}`,
      artist: 'Mi composición',
      bpm: 100,
      transpose: 0,
      raw_text: defaultText,
      notes_json: JSON.stringify(parsed.notes),
      source_type: 'manual',
    });
    onSelectSong(saved.id);
  };

  const handleAudioImport = async (payload: {
    title: string;
    artist: string;
    notes: ScoreNote[];
    rawText: string;
    bpm: number;
    sourceType: 'mp3' | 'youtube' | 'midi';
  }) => {
    const saved = await onSaveSong({
      title: payload.title,
      artist: payload.artist,
      bpm: payload.bpm,
      transpose: 0,
      raw_text: payload.rawText,
      notes_json: JSON.stringify(payload.notes),
      source_type: payload.sourceType,
    });
    onSelectSong(saved.id);
    setEditorTab('text');
    setDockExpanded(false);
    if (isCompactViewport()) setDockOpen(false);
  };

  const handleAutoTranspose = () => {
    setTranspose(playabilityStats.suggestion.semitones);
    setDirty(true);
  };

  // Group notes into lines based on lineBreakAfter
  const noteLines = useMemo(() => {
    const lines: Array<Array<{ note: ScoreNote; globalIndex: number }>> = [];
    let currentLine: Array<{ note: ScoreNote; globalIndex: number }> = [];
    notes.forEach((note, idx) => {
      currentLine.push({ note, globalIndex: idx });
      if (note.lineBreakAfter) {
        lines.push(currentLine);
        currentLine = [];
      }
    });
    if (currentLine.length > 0) lines.push(currentLine);
    return lines;
  }, [notes]);

  const disabledSet = useMemo(() => new Set(settings.disabledMidis), [settings.disabledMidis]);

  return (
    <div className="relative flex h-full overflow-hidden">
      {/* Mobile backdrop for song library drawer */}
      {mobileLibraryOpen && (
        <div
          onClick={() => setMobileLibraryOpen(false)}
          className="fixed inset-0 z-30 bg-slate-950/60 backdrop-blur-xs md:hidden"
        />
      )}

      {/* Left Song Library Sidebar (drawer on Android/mobile, fixed sidebar on desktop) */}
      <aside
        className={`${
          mobileLibraryOpen ? 'fixed inset-y-0 left-0 z-40 flex shadow-2xl' : 'hidden'
        } md:static md:z-auto md:flex w-72 shrink-0 flex-col border-r border-slate-200 bg-slate-50 dark:border-slate-800/90 dark:bg-slate-900 md:bg-slate-50/70 md:dark:bg-slate-900/50`}
      >
        <div className="p-4 space-y-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <Database className="h-3.5 w-3.5 text-indigo-500" />
              Mis Partituras ({songs.length})
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  void handleCreateNew();
                  setMobileLibraryOpen(false);
                }}
                className="flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-500 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Nueva
              </button>
              <button
                type="button"
                onClick={() => setMobileLibraryOpen(false)}
                className="md:hidden flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar canción..."
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-3 pl-8 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
          {filteredSongs.map((song) => {
            const isSelected = activeSong?.id === song.id;
            return (
              <div
                key={song.id}
                onClick={() => {
                  onSelectSong(song.id);
                  setMobileLibraryOpen(false);
                }}
                className={`group flex cursor-pointer items-center justify-between rounded-xl px-3 py-2.5 transition-all ${
                  isSelected
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/20'
                    : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800/70'
                }`}
              >
                <div className="min-w-0 flex-1 pr-2">
                  <div className="truncate text-xs font-bold">{song.title}</div>
                  <div
                    className={`mt-0.5 flex items-center gap-2 text-[10px] ${
                      isSelected ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <span>{song.bpm} BPM</span>
                    <span>•</span>
                    <span className="uppercase">{song.source_type}</span>
                  </div>
                </div>

                {songs.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void onDeleteSong(song.id);
                    }}
                    title="Eliminar canción"
                    className={`hidden group-hover:flex h-7 w-7 items-center justify-center rounded-lg transition cursor-pointer ${
                      isSelected
                        ? 'text-indigo-100 hover:bg-white/20 hover:text-white'
                        : 'text-slate-400 hover:bg-rose-500/15 hover:text-rose-500'
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </aside>

      {/* Main Editor + Score Renderer */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Top Song Toolbar (single compact scrollable row on phones) */}
        <div className="flex flex-nowrap md:flex-wrap items-center justify-between gap-2 overflow-x-auto no-scrollbar border-b border-slate-200 bg-white px-2.5 py-2 sm:px-5 sm:py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex shrink-0 md:min-w-0 md:flex-1 items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileLibraryOpen(true)}
              title="Abrir lista de canciones"
              className="md:hidden flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 cursor-pointer"
            >
              <ListMusic className="h-4 w-4" />
            </button>
            <input
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setDirty(true);
              }}
              placeholder="Título"
              className="w-32 sm:w-56 md:w-64 rounded-xl border border-transparent bg-slate-100/80 px-2.5 py-1 text-xs sm:text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:bg-slate-900 dark:text-white dark:focus:bg-slate-900"
            />
            <input
              type="text"
              value={artist}
              onChange={(e) => {
                setArtist(e.target.value);
                setDirty(true);
              }}
              placeholder="Artista / Nota"
              className="hidden xl:block w-44 rounded-xl border border-transparent bg-slate-100/60 px-3 py-1.5 text-xs text-slate-600 outline-none focus:border-indigo-500 focus:bg-white dark:bg-slate-900/60 dark:text-slate-300 dark:focus:bg-slate-900"
            />
          </div>

          {/* Playback + BPM + Transpose + Save */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {/* BPM control */}
            <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900">
              <span className="font-semibold text-slate-500">BPM</span>
              <input
                type="number"
                min={40}
                max={220}
                value={bpm}
                onChange={(e) => {
                  setBpm(Math.max(40, Math.min(220, parseInt(e.target.value, 10) || 100)));
                  setDirty(true);
                }}
                className="w-12 bg-transparent text-center font-bold text-slate-800 outline-none dark:text-slate-100"
              />
            </div>

            {/* Transpose controls */}
            <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-1.5 py-1 text-xs dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => {
                  setTranspose((t) => Math.max(-12, t - 1));
                  setDirty(true);
                }}
                className="rounded-lg p-1 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                title="Bajar 1 semitono"
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[44px] text-center font-bold text-slate-700 dark:text-slate-200">
                {transpose >= 0 ? `+${transpose}` : transpose} st
              </span>
              <button
                type="button"
                onClick={() => {
                  setTranspose((t) => Math.min(12, t + 1));
                  setDirty(true);
                }}
                className="rounded-lg p-1 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                title="Subir 1 semitono"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Play/Stop */}
            <button
              type="button"
              onClick={handleTogglePlay}
              className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold text-white shadow-sm transition cursor-pointer ${
                isPlaying
                  ? 'bg-rose-500 hover:bg-rose-600'
                  : 'bg-emerald-600 hover:bg-emerald-500'
              }`}
            >
              {isPlaying ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {isPlaying ? 'Detener' : 'Escuchar'}
            </button>

            {/* Save to DB */}
            <button
              type="button"
              onClick={() => void handleSave()}
              className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                justSaved
                  ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                  : dirty
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/25 hover:bg-indigo-500'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
              }`}
            >
              {justSaved ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
              {justSaved ? 'Guardado' : dirty ? 'Guardar*' : 'Guardar'}
            </button>

            {activeSong && (
              <button
                type="button"
                onClick={async () => {
                  if (dirty) await handleSave();
                  onStartPractice(activeSong.id);
                }}
                className="flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/10 px-3 py-2 text-xs font-bold text-indigo-600 transition hover:bg-indigo-500/20 dark:text-indigo-300 cursor-pointer"
              >
                <Music className="h-3.5 w-3.5" />
                Practicar
              </button>
            )}
          </div>
        </div>

        {/* Display Mode Bar + Zoom + Disabled Fingering Alert (compact single-row scroll on phones) */}
        <div className="flex flex-nowrap md:flex-wrap items-center justify-between gap-2 overflow-x-auto no-scrollbar border-b border-slate-200/80 bg-slate-50/80 px-2.5 py-1.5 sm:px-5 sm:py-2 dark:border-slate-800/80 dark:bg-slate-900/40">
          {/* Display Mode Segmented Control + Zoom */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <div className="flex rounded-xl bg-slate-200/80 p-0.5 text-[11px] sm:text-xs font-semibold dark:bg-slate-800">
              {(
                [
                  { id: 'both', label: 'Huecos+Notas' },
                  { id: 'holes', label: 'Huecos' },
                  { id: 'solfege', label: 'Do Re Mi' },
                ] as Array<{ id: DisplayMode; label: string }>
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onUpdateSettings({ displayMode: m.id })}
                  className={`rounded-lg px-2 sm:px-3 py-1 whitespace-nowrap transition cursor-pointer ${
                    settings.displayMode === m.id
                      ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-950 dark:text-indigo-400'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Card Size / Zoom selector (S / M / L) — great for phones & landscape! */}
            <div
              className="flex rounded-xl bg-slate-200/80 p-0.5 text-[11px] font-bold dark:bg-slate-800"
              title="Tamaño de las notas en pantalla"
            >
              {(
                [
                  { id: 'xs', label: 'S' },
                  { id: 'sm', label: 'M' },
                  { id: 'md', label: 'L' },
                ] as Array<{ id: 'xs' | 'sm' | 'md'; label: string }>
              ).map((sz) => (
                <button
                  key={sz.id}
                  type="button"
                  onClick={() => setCardSize(sz.id)}
                  className={`rounded-lg px-2 py-1 transition cursor-pointer ${
                    cardSize === sz.id
                      ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-950 dark:text-indigo-400'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  {sz.label}
                </button>
              ))}
            </div>

            {/* Solfege vs American toggle */}
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({
                  notationStyle: settings.notationStyle === 'solfege' ? 'american' : 'solfege',
                })
              }
              className="rounded-xl border border-slate-200 bg-white px-2 py-1 text-[11px] sm:text-xs font-semibold text-slate-700 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap cursor-pointer"
            >
              {settings.notationStyle === 'solfege' ? 'Do Re' : 'C D'}
            </button>

            <label className="hidden sm:flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={settings.showOctave}
                onChange={(e) => onUpdateSettings({ showOctave: e.target.checked })}
                className="rounded accent-indigo-500"
              />
              Octava
            </label>

            {/* Draggable Pause Pill */}
            <div
              draggable
              onDragStart={(e) => handleDragStartPalette(null, e)}
              onClick={() => handleQuickInsertNote(null)}
              title="Arrastra esta ficha entre dos notas para insertar una pausa, o toca para añadirla al final"
              className="flex cursor-grab active:cursor-grabbing items-center gap-1 rounded-xl border border-dashed border-indigo-400/80 bg-indigo-50/70 px-2.5 py-1 text-[11px] sm:text-xs font-bold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-500/60 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-900/50 whitespace-nowrap select-none"
            >
              <GripHorizontal className="h-3 w-3" />
              <span>𝄽 Pausa</span>
            </div>
          </div>

          {/* Warning & 1-click Auto-Transpose / Smart Note Adaptation buttons */}
          {playabilityStats.problems > 0 ? (
            <div className="flex shrink-0 items-center gap-1.5 rounded-xl border border-amber-300/80 bg-amber-50 px-2.5 py-1 text-[11px] sm:text-xs dark:border-amber-700/60 dark:bg-amber-950/40 whitespace-nowrap">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              <span className="font-medium text-amber-800 dark:text-amber-200">
                {playabilityStats.problems} bloq.
              </span>
              {playabilityStats.suggestion.semitones !== transpose && (
                <button
                  type="button"
                  onClick={handleAutoTranspose}
                  title="Transpone toda la canción para que quepan más notas"
                  className="flex items-center gap-1 rounded-lg bg-amber-500 px-2 py-0.5 text-[10px] sm:text-[11px] font-bold text-white hover:bg-amber-600 cursor-pointer"
                >
                  <Wand2 className="h-3 w-3" />
                  {playabilityStats.suggestion.semitones >= 0
                    ? `+${playabilityStats.suggestion.semitones}`
                    : playabilityStats.suggestion.semitones}
                  st
                </button>
              )}
              <button
                type="button"
                onClick={() => handleAdaptAllProblems('octave_first')}
                title="Sube o baja una octava cada nota fuera de rango (ej. Sol4 → Sol5) manteniendo la armonía exacta"
                className="flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-0.5 text-[10px] sm:text-[11px] font-bold text-white hover:bg-emerald-500 cursor-pointer"
              >
                <Sparkles className="h-3 w-3" />
                Octava
              </button>
              <button
                type="button"
                onClick={() => handleAdaptAllProblems('nearest')}
                title="Reemplaza cada nota fuera de rango por la digitación tocable más cercana (ej. Sol4 → La4)"
                className="rounded-lg border border-amber-400/80 bg-white/80 px-2 py-0.5 text-[10px] sm:text-[11px] font-bold text-amber-800 hover:bg-amber-100 dark:border-amber-600/60 dark:bg-slate-900/70 dark:text-amber-200 cursor-pointer"
              >
                Cercana
              </button>
            </div>
          ) : (
            <div className="hidden lg:block text-xs font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
              ✓ Todas las notas ({playabilityStats.totalPitched}) son tocables • Toca cualquier
              digitación para oír su tono
            </div>
          )}
        </div>

        {/* Visual Score Canvas */}
        <div className="flex-1 overflow-y-auto p-2.5 sm:p-5 space-y-2.5 sm:space-y-4 bg-slate-50/40 dark:bg-slate-950/30">
          {notes.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center text-slate-400 px-4">
              <Music className="h-10 w-10 opacity-40" />
              <p className="mt-2 text-sm font-semibold">Tu partitura está vacía</p>
              <p className="mt-1 text-xs">
                Toca abajo en <strong>Escribir</strong>, <strong>Buscar MIDI</strong> o{' '}
                <strong>Subir MP3</strong> para crear tu canción.
              </p>
            </div>
          ) : (
            noteLines.map((line, lIdx) => (
              <div
                key={lIdx}
                className={`flex flex-wrap items-stretch ${
                  cardSize === 'xs' ? 'gap-1.5 p-2' : 'gap-2.5 p-3.5'
                } rounded-2xl border border-slate-200/70 bg-white/60 dark:border-slate-800/70 dark:bg-slate-900/30`}
              >
                {line.map(({ note, globalIndex }) => (
                  <React.Fragment key={note.id}>
                    <ScoreCard
                      note={note}
                      index={globalIndex}
                      transpose={transpose}
                      disabledMidis={settings.disabledMidis}
                      displayMode={settings.displayMode}
                      notationStyle={settings.notationStyle}
                      showOctave={settings.showOctave}
                      cardSize={cardSize}
                      isPlaying={playingIdx === globalIndex}
                      editable
                      isDragOver={dragTarget?.index === globalIndex}
                      dragOverSide={dragTarget?.index === globalIndex ? dragTarget.side : null}
                      onDelete={handleDeleteNote}
                      onSetDuration={handleSetDuration}
                      onReplaceMidi={handleReplaceMidi}
                      onInsertPauseAfter={handleInsertPauseAfter}
                      onDragStartCard={handleDragStartCard}
                      onDragOverCard={(idx, side) => setDragTarget({ index: idx, side })}
                      onDragLeaveCard={() => setDragTarget(null)}
                      onDropOnCard={handleDropOnCard}
                    />
                    {note.measureEnd && (
                      <div className="mx-0.5 flex items-center">
                        <div
                          className={`${
                            cardSize === 'xs' ? 'h-10' : 'h-16'
                          } w-[2px] rounded-full bg-slate-300/90 dark:bg-slate-700`}
                        />
                      </div>
                    )}
                  </React.Fragment>
                ))}
              </div>
            ))
          )}
        </div>

        {/* Collapsible Bottom Input Dock (collapsed by default on mobile so score gets full screen!) */}
        <div className="shrink-0 border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex flex-nowrap items-center justify-between gap-2 overflow-x-auto no-scrollbar border-b border-slate-200/80 px-2.5 py-1.5 sm:px-5 sm:py-2 dark:border-slate-800">
            <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (dockOpen && editorTab === 'text') {
                    setDockOpen(false);
                  } else {
                    setEditorTab('text');
                    setDockOpen(true);
                  }
                }}
                className={`flex items-center gap-1 rounded-lg px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                  dockOpen && editorTab === 'text'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <Keyboard className="h-3.5 w-3.5" />
                Escribir
              </button>
              <button
                type="button"
                onClick={() => {
                  if (dockOpen && editorTab === 'midi') {
                    setDockOpen(false);
                  } else {
                    setEditorTab('midi');
                    setDockOpen(true);
                    setDockExpanded(true);
                  }
                }}
                className={`flex items-center gap-1 rounded-lg px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                  dockOpen && editorTab === 'midi'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-emerald-50 hover:text-emerald-600 dark:text-slate-300 dark:hover:bg-emerald-950/50 dark:hover:text-emerald-400'
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                Buscar MIDI
              </button>
              <button
                type="button"
                onClick={() => {
                  if (dockOpen && editorTab === 'mp3') {
                    setDockOpen(false);
                  } else {
                    setEditorTab('mp3');
                    setDockOpen(true);
                    setDockExpanded(true);
                  }
                }}
                className={`flex items-center gap-1 rounded-lg px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                  dockOpen && editorTab === 'mp3'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <FileAudio className="h-3.5 w-3.5" />
                MP3
              </button>
              {supportsYouTube && (
                <button
                  type="button"
                  onClick={() => {
                    if (dockOpen && editorTab === 'youtube') {
                      setDockOpen(false);
                    } else {
                      setEditorTab('youtube');
                      setDockOpen(true);
                      setDockExpanded(true);
                    }
                  }}
                  className={`flex items-center gap-1 rounded-lg px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                    dockOpen && editorTab === 'youtube'
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-rose-50 hover:text-rose-600 dark:text-slate-300 dark:hover:bg-rose-950/50 dark:hover:text-rose-400'
                  }`}
                >
                  <Youtube className="h-3.5 w-3.5" />
                  YouTube
                </button>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {dockOpen && editorTab === 'text' && (
                <div className="hidden xl:flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
                  <span>
                    Sintaxis: <code>do re mi fa sol la si</code> • agudos <code>do6</code> • graves{' '}
                    <code>la4</code> • duración <code>sol:2</code> • pausa <code>-</code> • compás{' '}
                    <code>|</code>
                  </span>
                </div>
              )}

              {dockOpen && (
                <button
                  type="button"
                  onClick={() => setDockExpanded((v) => !v)}
                  title={dockExpanded ? 'Reducir altura del panel' : 'Ampliar altura del panel'}
                  className="hidden sm:flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {dockExpanded ? 'Normal' : 'Ampliar'}
                </button>
              )}

              <button
                type="button"
                onClick={() => setDockOpen((v) => !v)}
                title={dockOpen ? 'Ocultar panel para ver más partitura' : 'Mostrar editor'}
                className="flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
              >
                {dockOpen ? (
                  <>
                    <ChevronDown className="h-3.5 w-3.5" /> Ocultar
                  </>
                ) : (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" /> Abrir
                  </>
                )}
              </button>
            </div>
          </div>

          {dockOpen && (
          <div
            className={`overflow-y-auto p-3 sm:p-4 transition-all ${
              dockExpanded ? 'max-h-[60vh] sm:max-h-[460px]' : 'max-h-56 sm:max-h-64'
            }`}
          >
            {editorTab === 'text' ? (
              <div className="space-y-3">
                {/* Quick note click strip */}
                <div className="flex flex-wrap items-center gap-1">
                  <span className="mr-1 text-[11px] font-semibold text-slate-400">
                    Insertar rápido:
                  </span>
                  {OCARINA_NOTES.map((n) => {
                    const isDis = disabledSet.has(n.midi);
                    return (
                      <button
                        key={n.midi}
                        type="button"
                        draggable
                        onDragStart={(e) => handleDragStartPalette(n.midi, e)}
                        onClick={() => handleQuickInsertNote(n.midi)}
                        title={
                          isDis
                            ? `${n.solfegeFull} (Deshabilitada — clic o arrastra a la partitura)`
                            : `Clic para añadir ${n.solfegeFull} o arrastra entre dos notas`
                        }
                        className={`rounded-lg px-2 py-1 text-[11px] font-bold transition cursor-grab active:cursor-grabbing ${
                          isDis
                            ? 'bg-rose-500/10 text-rose-500 line-through hover:bg-rose-500/20'
                            : n.isSharp
                              ? 'bg-slate-800 text-slate-100 hover:bg-indigo-600 dark:bg-slate-700 dark:hover:bg-indigo-500'
                              : 'bg-slate-100 text-slate-800 hover:bg-indigo-600 hover:text-white dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-indigo-500'
                        }`}
                      >
                        {getMidiLabel(n.midi, settings.notationStyle, true)}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    draggable
                    onDragStart={(e) => handleDragStartPalette(null, e)}
                    onClick={() => handleQuickInsertNote(null)}
                    title="Clic para añadir pausa al final o arrastra entre dos notas"
                    className="rounded-lg border border-dashed border-slate-300 px-2 py-1 text-[11px] font-bold text-slate-500 hover:border-indigo-400 hover:text-indigo-500 dark:border-slate-700 cursor-grab active:cursor-grabbing"
                  >
                    + Pausa (-)
                  </button>
                </div>

                {/* Live text area (fixed dark-mode focus background!) */}
                <textarea
                  rows={3}
                  value={rawText}
                  onChange={(e) => handleTextChange(e.target.value)}
                  placeholder="Escribe tus notas aquí... Ejemplo: do re mi fa | sol:2 la si do6"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-sm text-slate-800 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-indigo-400 dark:focus:bg-slate-900"
                />

                {unrecognizedTokens.length > 0 && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    Tokens no reconocidos (ignorados): {unrecognizedTokens.slice(0, 8).join(', ')}
                  </p>
                )}
              </div>
            ) : editorTab === 'midi' ? (
              <MidiLibraryImporter
                disabledMidis={settings.disabledMidis}
                notationStyle={settings.notationStyle}
                onImport={(payload) => void handleAudioImport(payload)}
              />
            ) : (
              <AudioSourceImporter
                mode={editorTab}
                disabledMidis={settings.disabledMidis}
                notationStyle={settings.notationStyle}
                onImport={(payload) => void handleAudioImport(payload)}
              />
            )}
          </div>
          )}
        </div>
      </div>
    </div>
  );
};

