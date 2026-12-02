import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  FolderOpen,
  Globe,
  Loader2,
  Music2,
  Play,
  Search,
  Sparkles,
  Square,
} from 'lucide-react';
import { midiClient } from '../lib/midiClient';
import { mergeSelectedMidiTracks, parseMidiFile, type ParsedMidiResult } from '../lib/midiParser';
import { parseMusicXmlFile } from '../lib/musicXmlParser';
import { getMidiLabel } from '../lib/ocarinaData';
import { ocarinaSynth } from '../lib/ocarinaSynth';
import { serializeScoreToText } from '../lib/scoreParser';
import type { MidiSearchResult, MidiTrackOption, NotationStyle, ScoreNote } from '../types';

interface MidiLibraryImporterProps {
  disabledMidis: number[];
  notationStyle: NotationStyle;
  onImport: (payload: {
    title: string;
    artist: string;
    notes: ScoreNote[];
    rawText: string;
    bpm: number;
    sourceType: 'midi';
  }) => void;
}

const QUICK_SEARCHES = [
  'Alaba a Dios',
  'Aleluya',
  'Marcos Witt',
  'Sublime Gracia',
  'Soda Stereo',
  'Maná',
  'Luis Miguel',
  'Crawling Linkin Park',
  'Zelda',
];

const SOURCE_BADGE_CLASS: Record<MidiSearchResult['source'], string> = {
  Midisaya: 'bg-purple-500/15 text-purple-700 dark:text-purple-300',
  MidiLatino: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  Midis101: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',
  MidiWorld: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
  BitMidi: 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

export const MidiLibraryImporter: React.FC<MidiLibraryImporterProps> = ({
  disabledMidis,
  notationStyle,
  onImport,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<MidiSearchResult[]>([]);
  const [hasSearched, setHasSearched] = useState(false);

  const [loadingMidiId, setLoadingMidiId] = useState<string | null>(null);
  const [loadedSongMeta, setLoadedSongMeta] = useState<{ title: string; artist: string } | null>(
    null
  );
  const [parsedMidi, setParsedMidi] = useState<ParsedMidiResult | null>(null);
  const [rawFileBytes, setRawFileBytes] = useState<{
    bytes: Uint8Array;
    format: 'midi' | 'musicxml';
  } | null>(null);
  const [selectedTrackIndices, setSelectedTrackIndices] = useState<number[]>([]);
  const [autoTranspose, setAutoTranspose] = useState(true);
  const [previewPlayingTrack, setPreviewPlayingTrack] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => ocarinaSynth.stopAll();
  }, []);

  // Re-parse preview notes cleanly when autoTranspose / disabledMidis / notationStyle changes
  useEffect(() => {
    if (!rawFileBytes) return;
    try {
      const reparsed =
        rawFileBytes.format === 'musicxml'
          ? parseMusicXmlFile(rawFileBytes.bytes, {
              disabledMidis,
              autoTranspose,
              notationStyle,
            })
          : parseMidiFile(rawFileBytes.bytes, {
              disabledMidis,
              autoTranspose,
              notationStyle,
            });
      setParsedMidi(reparsed);
    } catch {
      // ignore
    }
  }, [rawFileBytes, disabledMidis, autoTranspose, notationStyle]);

  const handleSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? query).trim();
    if (!q) return;
    if (overrideQuery !== undefined) setQuery(overrideQuery);

    if (!midiClient.isSupported()) {
      setError('La búsqueda online está disponible dentro de la app de Windows (.exe) o Android (.apk).');
      return;
    }

    ocarinaSynth.stopAll();
    setPreviewPlayingTrack(null);
    setError(null);
    setSearching(true);
    setHasSearched(true);

    try {
      const list = await midiClient.search(q);
      setResults(list);
      if (list.length === 0) {
        setError(
          `No se encontraron archivos MIDI para "${q}". Prueba buscar solo el nombre de la canción o del artista en inglés.`
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo conectar con la biblioteca MIDI online. Verifica tu conexión a internet.'
      );
    } finally {
      setSearching(false);
    }
  };

  const loadScoreBytes = (
    bytes: Uint8Array,
    title: string,
    artist: string,
    format: 'midi' | 'musicxml' = 'midi'
  ) => {
    ocarinaSynth.stopAll();
    setPreviewPlayingTrack(null);
    const parsed =
      format === 'musicxml'
        ? parseMusicXmlFile(bytes, {
            disabledMidis,
            autoTranspose,
            notationStyle,
          })
        : parseMidiFile(bytes, {
            disabledMidis,
            autoTranspose,
            notationStyle,
          });
    if (parsed.tracks.length === 0) {
      setError('Este archivo no contiene pistas melódicas tocables (solo percusión o vacío).');
      setParsedMidi(null);
      setRawFileBytes(null);
      return;
    }
    const xmlMeta = parsed as { title?: string; artist?: string };
    const finalTitle = format === 'musicxml' && xmlMeta.title ? xmlMeta.title : title;
    const finalArtist = format === 'musicxml' && xmlMeta.artist ? xmlMeta.artist : artist;
    setRawFileBytes({ bytes, format });
    setParsedMidi(parsed);
    setLoadedSongMeta({ title: finalTitle, artist: finalArtist });
    const rec = parsed.tracks.find((t) => t.recommended) ?? parsed.tracks[0];
    setSelectedTrackIndices([rec.trackIndex]);
  };

  const handleSelectOnlineSong = async (item: MidiSearchResult) => {
    if (!midiClient.isSupported()) return;
    setError(null);
    setLoadingMidiId(item.id);
    try {
      const bytes = await midiClient.download(item.downloadUrl);
      loadScoreBytes(bytes, item.title, `${item.artist} (${item.source})`, 'midi');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo cargar este MIDI. Prueba con otro resultado de la lista.'
      );
    } finally {
      setLoadingMidiId(null);
    }
  };

  const handleLocalMidiPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const buf = await file.arrayBuffer();
      const isXml = /\.(musicxml|xml|mxl)$/i.test(file.name);
      loadScoreBytes(
        new Uint8Array(buf),
        file.name.replace(/\.(midi?|musicxml|xml|mxl)$/i, ''),
        isXml ? 'Partitura MusicXML' : 'Archivo MIDI local',
        isXml ? 'musicxml' : 'midi'
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo leer el archivo .mid / .musicxml seleccionado.'
      );
    }
  };

  const toggleTrack = (trackIdx: number) => {
    setSelectedTrackIndices((prev) =>
      prev.includes(trackIdx) ? prev.filter((x) => x !== trackIdx) : [...prev, trackIdx]
    );
  };

  const handlePreviewTrack = (track: MidiTrackOption, e: React.MouseEvent) => {
    e.stopPropagation();
    if (previewPlayingTrack === track.trackIndex) {
      ocarinaSynth.stopAll();
      setPreviewPlayingTrack(null);
      return;
    }
    ocarinaSynth.stopAll();
    setPreviewPlayingTrack(track.trackIndex);
    ocarinaSynth.playSequence(
      track.previewNotes.slice(0, 32),
      parsedMidi?.bpm ?? 110,
      0,
      () => {},
      () => setPreviewPlayingTrack(null)
    );
  };

  const selectedTracks = useMemo(() => {
    if (!parsedMidi) return [];
    return parsedMidi.tracks.filter((t) => selectedTrackIndices.includes(t.trackIndex));
  }, [parsedMidi, selectedTrackIndices]);

  const handleConfirmImport = () => {
    if (!parsedMidi || !loadedSongMeta || selectedTracks.length === 0) return;
    ocarinaSynth.stopAll();
    setPreviewPlayingTrack(null);

    const merged = mergeSelectedMidiTracks(
      selectedTracks,
      parsedMidi.bpm,
      disabledMidis,
      autoTranspose
    );
    const rawText = serializeScoreToText(merged.notes, notationStyle);
    const trackNames = selectedTracks.map((t) => t.instrumentName).slice(0, 2).join(' + ');

    onImport({
      title: loadedSongMeta.title,
      artist: `${loadedSongMeta.artist} • ${trackNames}`,
      notes: merged.notes,
      rawText,
      bpm: parsedMidi.bpm,
      sourceType: 'midi',
    });
  };

  return (
    <div className="space-y-4">
      {/* Search Bar + Local MIDI upload */}
      <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <Globe className="h-4 w-4" />
            </div>
            <div>
              <h4 className="text-xs font-extrabold text-slate-900 dark:text-white">
                Biblioteca de Partituras MIDI Online (Notas 100% exactas por instrumento)
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Busca en 5 bibliotecas abiertas: <strong>Midisaya</strong> (+6,400 cristianas),{' '}
                <strong>MidiLatino</strong>, <strong>Midis101</strong>, <strong>MidiWorld</strong>{' '}
                y <strong>BitMidi</strong>, o importa archivos <code>.mid</code> y{' '}
                <code>.musicxml / .mxl</code> (MuseScore).
              </p>
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".mid,.midi,.musicxml,.xml,.mxl"
            onChange={(e) => void handleLocalMidiPick(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
          >
            <FolderOpen className="h-3.5 w-3.5 text-indigo-500" />
            Abrir .MID / .MusicXML
          </button>
        </div>

        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSearch();
              }}
              placeholder="Ej: Alaba a Dios, Aleluya, Marcos Witt, Sublime Gracia, Soda Stereo, Zelda..."
              className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3 pl-9 text-xs text-slate-800 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-900"
            />
          </div>
          <button
            type="button"
            disabled={searching}
            onClick={() => void handleSearch()}
            className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white shadow-md shadow-emerald-500/20 transition hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
          >
            {searching ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4" />
            )}
            Buscar Canción
          </button>
        </div>

        {/* Quick suggestions */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-semibold text-slate-400">Sugerencias:</span>
          {QUICK_SEARCHES.map((term) => (
            <button
              key={term}
              type="button"
              onClick={() => void handleSearch(term)}
              className="rounded-lg bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 border border-slate-200 hover:border-emerald-400 hover:text-emerald-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300 dark:hover:text-emerald-400 cursor-pointer"
            >
              {term}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Search Results List */}
      {results.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Resultados encontrados ({results.length}) — Haz clic para extraer sus pistas exactas:
          </div>
          <div className="grid max-h-48 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
            {results.map((item) => {
              const isLoading = loadingMidiId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={loadingMidiId !== null}
                  onClick={() => void handleSelectOnlineSong(item)}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left transition hover:border-emerald-500 hover:bg-emerald-50/40 dark:border-slate-800 dark:bg-slate-900/80 dark:hover:border-emerald-500/70 dark:hover:bg-emerald-950/30 cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-bold text-slate-800 dark:text-slate-100">
                      {item.title}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                      <span className="truncate">{item.artist}</span>
                      <span>•</span>
                      <span
                        className={`rounded px-1.5 py-0.2 font-semibold ${SOURCE_BADGE_CLASS[item.source]}`}
                      >
                        {item.source}
                      </span>
                    </div>
                  </div>
                  {isLoading ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-emerald-500" />
                  ) : (
                    <Music2 className="h-4 w-4 shrink-0 text-slate-400" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!searching && hasSearched && results.length === 0 && !error && (
        <div className="text-center text-xs text-slate-400 py-2">
          Sin resultados para esa búsqueda.
        </div>
      )}

      {/* Parsed Exact MIDI Tracks Picker */}
      {parsedMidi && loadedSongMeta && (
        <div className="rounded-2xl border border-emerald-300/70 bg-emerald-50/40 p-4 space-y-3.5 dark:border-emerald-800/60 dark:bg-emerald-950/20">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                {loadedSongMeta.title}
              </h4>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-bold text-emerald-700 dark:text-emerald-400">
                  MIDI Exacto
                </span>
                <span>{parsedMidi.bpm} BPM</span>
                <span>•</span>
                <span>{parsedMidi.tracks.length} pistas instrumentales</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoTranspose}
                  onChange={(e) => setAutoTranspose(e.target.checked)}
                  className="rounded accent-emerald-500"
                />
                <span>Auto-transponer a mi ocarina</span>
              </label>

              <button
                type="button"
                disabled={selectedTracks.length === 0}
                onClick={handleConfirmImport}
                className="flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-md shadow-emerald-500/25 transition hover:bg-emerald-500 disabled:opacity-45 cursor-pointer"
              >
                <Sparkles className="h-4 w-4" />
                Crear Partitura Exacta ({selectedTracks.length}{' '}
                {selectedTracks.length === 1 ? 'pista' : 'pistas'})
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {parsedMidi.tracks.map((track) => {
              const isSelected = selectedTrackIndices.includes(track.trackIndex);
              const isPlaying = previewPlayingTrack === track.trackIndex;
              const sampleNotes = track.previewNotes
                .filter((n) => n.midi !== null)
                .slice(0, 10)
                .map((n) => getMidiLabel(n.midi as number, notationStyle, true));

              return (
                <div
                  key={track.trackIndex}
                  onClick={() => toggleTrack(track.trackIndex)}
                  className={`flex cursor-pointer flex-col justify-between rounded-xl border p-3 transition-all ${
                    isSelected
                      ? 'border-emerald-500 bg-white shadow-sm ring-1 ring-emerald-500/30 dark:border-emerald-400 dark:bg-slate-900'
                      : 'border-slate-200 bg-white/75 opacity-80 hover:opacity-100 dark:border-slate-800 dark:bg-slate-900/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <div
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                          isSelected
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-800'
                        }`}
                      >
                        {isSelected && <Check className="h-3.5 w-3.5" />}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                            {track.name}
                          </span>
                          {track.recommended && (
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                              Melodía Recomendada
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {track.instrumentName} • {track.noteCount} notas • Rango{' '}
                          {track.pitchRangeLabel} •{' '}
                          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                            {track.playablePercent}% tocable
                          </span>
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => handlePreviewTrack(track, e)}
                      className={`flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition cursor-pointer ${
                        isPlaying
                          ? 'bg-rose-500 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-emerald-600 hover:text-white dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-emerald-500'
                      }`}
                    >
                      {isPlaying ? (
                        <>
                          <Square className="h-3 w-3" /> Parar
                        </>
                      ) : (
                        <>
                          <Play className="h-3 w-3" /> Oír
                        </>
                      )}
                    </button>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-slate-100 pt-2 dark:border-slate-800">
                    {sampleNotes.map((lbl, i) => (
                      <span
                        key={i}
                        className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      >
                        {lbl}
                      </span>
                    ))}
                    {track.noteCount > 10 && <span className="text-[10px] text-slate-400">...</span>}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
            Notas 100% exactas extraídas del archivo MIDI sin ruido. Escucha cada pista con{' '}
            <strong>Oír</strong> para elegir la melodía exacta que deseas tocar en tu ocarina.
          </div>
        </div>
      )}
    </div>
  );
};

