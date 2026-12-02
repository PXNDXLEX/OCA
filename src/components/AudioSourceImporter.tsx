import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Check,
  CheckCircle2,
  Drum,
  FileAudio,
  Layers,
  Link2,
  Loader2,
  Play,
  ShieldCheck,
  Sparkles,
  Square,
  Upload,
  Youtube,
} from 'lucide-react';
import {
  analyzeAudioArrayBuffer,
  analyzeAudioFile,
  mergeSelectedTracks,
  type MultiTrackAnalysisResult,
} from '../lib/mp3Analyzer';
import { getMidiLabel } from '../lib/ocarinaData';
import { ocarinaSynth } from '../lib/ocarinaSynth';
import { serializeScoreToText } from '../lib/scoreParser';
import type { DetectedInstrumentTrack, InstrumentLayerKind, NotationStyle, ScoreNote } from '../types';

interface AudioSourceImporterProps {
  mode: 'mp3' | 'youtube';
  disabledMidis: number[];
  notationStyle: NotationStyle;
  onImport: (payload: {
    title: string;
    artist: string;
    notes: ScoreNote[];
    rawText: string;
    bpm: number;
    sourceType: 'mp3' | 'youtube';
  }) => void;
}

export const AudioSourceImporter: React.FC<AudioSourceImporterProps> = ({
  mode,
  disabledMidis,
  notationStyle,
  onImport,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [youtubeUrl, setYoutubeUrl] = useState('');

  const [engine, setEngine] = useState<'ai' | 'dsp'>('ai');
  const [sensitivity, setSensitivity] = useState(0.6);
  const [minNoteMs, setMinNoteMs] = useState(140);
  const [startSec, setStartSec] = useState(0);
  const [maxDurationSec, setMaxDurationSec] = useState(90);
  const [autoTranspose, setAutoTranspose] = useState(true);

  const [analyzing, setAnalyzing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [detectedTitle, setDetectedTitle] = useState('');
  const [detectedArtist, setDetectedArtist] = useState('');
  const [result, setResult] = useState<MultiTrackAnalysisResult | null>(null);
  const [selectedTrackIds, setSelectedTrackIds] = useState<InstrumentLayerKind[]>([]);
  const [previewPlayingId, setPreviewPlayingId] = useState<InstrumentLayerKind | null>(null);

  useEffect(() => {
    return () => {
      ocarinaSynth.stopAll();
    };
  }, []);

  // Reset state if switching between mp3 and youtube mode cleanly while idle
  useEffect(() => {
    ocarinaSynth.stopAll();
    setPreviewPlayingId(null);
    setError(null);
  }, [mode]);

  const applyAnalysisResult = (
    res: MultiTrackAnalysisResult,
    title: string,
    artist: string
  ) => {
    setDetectedTitle(title);
    setDetectedArtist(artist);
    if (res.tracks.length === 0) {
      setResult(null);
      setSelectedTrackIds([]);
      setError(
        'No se detectaron instrumentos o tonos melódicos claros. Prueba subir la sensibilidad o elegir un audio con melodía más definida.'
      );
      return;
    }
    setResult(res);
    const rec = res.tracks.find((t) => t.recommended) ?? res.tracks[0];
    setSelectedTrackIds([rec.id]);
  };

  const processFile = async (file: File) => {
    ocarinaSynth.stopAll();
    setPreviewPlayingId(null);
    setError(null);
    setResult(null);
    setAnalyzing(true);
    setProgress(4);
    setStage('Leyendo archivo de audio...');

    try {
      const cleanName = file.name.replace(/\.[^.]+$/, '');
      const res = await analyzeAudioFile(file, {
        engine,
        sensitivity,
        minNoteMs,
        startSec,
        maxDurationSec,
        disabledMidis,
        autoTranspose,
        notationStyle,
        onProgress: (pct, st) => {
          setProgress(pct);
          setStage(st);
        },
      });
      applyAnalysisResult(res, cleanName || 'Canción desde MP3', 'Detectado desde MP3');
    } catch (err) {
      setError(
        `No se pudo analizar el archivo de audio. Asegúrate de subir un MP3, WAV u OGG válido. (${
          err instanceof Error ? err.message : 'Error de decodificación'
        })`
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const processYouTube = async () => {
    const trimmed = youtubeUrl.trim();
    if (!trimmed) {
      setError('Pega un enlace de YouTube primero (ej. https://www.youtube.com/watch?v=...).');
      return;
    }
    if (!window.ocarinaAPI?.fetchYouTubeAudio) {
      setError('La lectura directa de YouTube solo está disponible dentro de la app de escritorio (.exe).');
      return;
    }

    ocarinaSynth.stopAll();
    setPreviewPlayingId(null);
    setError(null);
    setResult(null);
    setAnalyzing(true);
    setProgress(5);
    setStage('Conectando con YouTube y escuchando audio en memoria (sin guardar video)...');

    try {
      const yt = await window.ocarinaAPI.fetchYouTubeAudio(trimmed);
      setProgress(15);
      setStage(`Audio recibido ("${yt.title}"). Separando instrumentos y tonos...`);

      // Convert Uint8Array view into a clean ArrayBuffer for Web Audio decoding
      const buf = yt.audioData.buffer.slice(
        yt.audioData.byteOffset,
        yt.audioData.byteOffset + yt.audioData.byteLength
      ) as ArrayBuffer;

      const res = await analyzeAudioArrayBuffer(buf, {
        engine,
        sensitivity,
        minNoteMs,
        startSec,
        maxDurationSec,
        disabledMidis,
        autoTranspose,
        notationStyle,
        onProgress: (pct, st) => {
          setProgress(Math.max(16, pct));
          setStage(st);
        },
      });

      applyAnalysisResult(res, yt.title, `${yt.artist} (YouTube)`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo obtener el audio de YouTube. Verifica tu conexión y que el enlace sea público.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void processFile(file);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void processFile(file);
  };

  const toggleTrack = (id: InstrumentLayerKind) => {
    setSelectedTrackIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handlePreviewTrack = (track: DetectedInstrumentTrack, e: React.MouseEvent) => {
    e.stopPropagation();
    if (previewPlayingId === track.id) {
      ocarinaSynth.stopAll();
      setPreviewPlayingId(null);
      return;
    }
    ocarinaSynth.stopAll();
    setPreviewPlayingId(track.id);
    const snippet = track.previewNotes.slice(0, 26);
    ocarinaSynth.playSequence(
      snippet,
      result?.estimatedBpm ?? 108,
      0,
      () => {},
      () => setPreviewPlayingId(null)
    );
  };

  const selectedTracks = useMemo(() => {
    if (!result) return [];
    return result.tracks.filter((t) => selectedTrackIds.includes(t.id));
  }, [result, selectedTrackIds]);

  const handleConfirmImport = () => {
    if (!result || selectedTracks.length === 0) return;
    ocarinaSynth.stopAll();
    setPreviewPlayingId(null);

    const merged = mergeSelectedTracks(
      selectedTracks,
      result.estimatedBpm,
      disabledMidis,
      autoTranspose
    );
    const rawText = serializeScoreToText(merged.notes, notationStyle);
    const layerNames = selectedTracks.map((t) => t.name.split(' ')[0]).join(' + ');

    onImport({
      title: detectedTitle || (mode === 'youtube' ? 'Canción de YouTube' : 'Canción desde MP3'),
      artist: `${detectedArtist} • ${layerNames}`,
      notes: merged.notes,
      rawText,
      bpm: result.estimatedBpm,
      sourceType: mode,
    });
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Source Input Box (MP3 Dropzone OR YouTube Link Input) */}
        <div className="lg:col-span-2">
          {mode === 'youtube' ? (
            <div className="flex h-full flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/80 p-5 dark:border-slate-800 dark:bg-slate-900/70">
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-600 dark:text-rose-400">
                  <Youtube className="h-6 w-6" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Crear partitura desde enlace de YouTube
                  </h4>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Pega el enlace del video. La app escuchará el audio en memoria, separará los
                    instrumentos y te dejará elegir cuáles pasar a la partitura.
                  </p>
                </div>
              </div>

              {analyzing ? (
                <div className="my-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>
                      {stage} ({progress}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-rose-500 via-indigo-500 to-teal-400 transition-all duration-200"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>
              ) : (
                <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                  <div className="relative flex-1">
                    <Link2 className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="url"
                      value={youtubeUrl}
                      onChange={(e) => setYoutubeUrl(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void processYouTube();
                      }}
                      placeholder="https://www.youtube.com/watch?v=... o https://youtu.be/..."
                      className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3 pl-9 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void processYouTube()}
                    className="flex items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white shadow-md shadow-rose-500/20 transition hover:bg-rose-500 cursor-pointer"
                  >
                    <AudioLines className="h-4 w-4" />
                    Escuchar y Separar
                  </button>
                </div>
              )}

              <div className="mt-3 flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Sin descargas en disco: el video nunca se guarda, solo se guarda la partitura en tu
                  base de datos.
                </span>
              </div>
            </div>
          ) : (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => !analyzing && inputRef.current?.click()}
              className={`flex h-full min-h-[156px] flex-col items-center justify-center rounded-2xl border-2 border-dashed p-5 text-center transition-all cursor-pointer ${
                isDragging
                  ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                  : 'border-slate-300 bg-slate-50/70 hover:border-indigo-400 hover:bg-indigo-50/30 dark:border-slate-700 dark:bg-slate-900/60 dark:hover:border-indigo-500/70'
              }`}
            >
              <input
                ref={inputRef}
                type="file"
                accept=".mp3,.wav,.ogg,.m4a,.flac,audio/*"
                onChange={handleFilePick}
                className="hidden"
              />
              {analyzing ? (
                <div className="w-full max-w-md space-y-2.5">
                  <Loader2 className="mx-auto h-7 w-7 animate-spin text-indigo-500" />
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {stage} ({progress}%)
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-teal-400 transition-all duration-200"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
                    <Upload className="h-5 w-5" />
                  </div>
                  <p className="mt-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100">
                    Arrastra tu canción MP3 / WAV aquí o haz clic para seleccionarla
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Separará los instrumentos y sonidos (voz, agudos, acompañamiento, bajo) para que
                    elijas qué pasa a la partitura
                  </p>
                </>
              )}
            </div>
          )}
        </div>

        {/* Detection Settings Panel */}
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/70">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <Layers className="h-4 w-4 text-indigo-500" />
            Motor y separación
          </div>

          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-[11px] font-bold dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setEngine('ai')}
              className={`rounded-lg py-1 transition cursor-pointer ${
                engine === 'ai'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
              title="Red neuronal Spotify Basic Pitch (offline) — máxima precisión en canciones modernas, worship e IA"
            >
              IA Basic Pitch
            </button>
            <button
              type="button"
              onClick={() => setEngine('dsp')}
              className={`rounded-lg py-1 transition cursor-pointer ${
                engine === 'dsp'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
              title="Motor espectral FFT rápido"
            >
              FFT Rápido
            </button>
          </div>

          <div>
            <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Sensibilidad tonal</span>
              <span>{Math.round(sensitivity * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.25}
              max={0.95}
              step={0.05}
              value={sensitivity}
              onChange={(e) => setSensitivity(parseFloat(e.target.value))}
              className="mt-1 w-full accent-indigo-500"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Duración mínima nota</span>
              <span>{minNoteMs} ms</span>
            </div>
            <input
              type="range"
              min={70}
              max={240}
              step={15}
              value={minNoteMs}
              onChange={(e) => setMinNoteMs(parseInt(e.target.value, 10))}
              className="mt-1 w-full accent-indigo-500"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Tramo a analizar</span>
              <span>
                {startSec}s – {startSec + maxDurationSec}s
              </span>
            </div>
            <div className="mt-1.5 flex items-center gap-1.5">
              <input
                type="number"
                min={0}
                max={600}
                step={5}
                value={startSec}
                onChange={(e) => setStartSec(Math.max(0, parseInt(e.target.value, 10) || 0))}
                title="Segundo de inicio (ej. 20 para empezar en el estribillo)"
                className="w-16 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-center text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <span className="text-[11px] text-slate-400">seg, dur:</span>
              <select
                value={maxDurationSec}
                onChange={(e) => setMaxDurationSec(parseInt(e.target.value, 10))}
                className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value={45}>45 seg (rápido)</option>
                <option value={90}>1 min 30 s</option>
                <option value={180}>3 min</option>
                <option value={300}>Canción completa</option>
              </select>
            </div>
          </div>

          <label className="flex items-start gap-2 pt-0.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={autoTranspose}
              onChange={(e) => setAutoTranspose(e.target.checked)}
              className="mt-0.5 rounded accent-indigo-500"
            />
            <span>
              Auto-transponer evitando tus{' '}
              <strong>{disabledMidis.length} digitaciones deshabilitadas</strong>
            </span>
          </label>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Multi-Instrument / Sound Layer Selection Studio */}
      {result && (
        <div className="rounded-2xl border border-indigo-300/70 bg-indigo-50/40 p-4 space-y-4 dark:border-indigo-800/60 dark:bg-indigo-950/20">
          {/* Header & waveform */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-600 dark:text-indigo-400">
                {mode === 'youtube' ? (
                  <Youtube className="h-5 w-5" />
                ) : (
                  <FileAudio className="h-5 w-5" />
                )}
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  {detectedTitle}
                </h4>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                  <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-bold text-indigo-700 dark:text-indigo-300">
                    Tonalidad: {result.detectedKey}
                  </span>
                  <span>{result.tracks.length} capas detectadas</span>
                  <span>•</span>
                  <span>{result.estimatedBpm} BPM</span>
                  <span>•</span>
                  <span>
                    {result.isStereo ? 'Aislamiento Estéreo + FFT' : 'Separación Espectral FFT'}
                  </span>
                  {result.percussionFilteredPercent > 10 && (
                    <>
                      <span>•</span>
                      <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                        <Drum className="h-3 w-3" />
                        {result.percussionFilteredPercent}% batería/ruido filtrado
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={selectedTracks.length === 0}
              onClick={handleConfirmImport}
              className="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-md shadow-indigo-500/25 transition hover:bg-indigo-500 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
            >
              <Sparkles className="h-4 w-4" />
              Crear Partitura Final ({selectedTracks.length}{' '}
              {selectedTracks.length === 1 ? 'pista' : 'pistas'})
            </button>
          </div>

          {/* Mini Waveform */}
          <div className="flex h-10 items-end gap-[2px] rounded-xl bg-white/80 px-2 py-1.5 dark:bg-slate-900/70">
            {result.waveform.map((v, i) => (
              <div
                key={i}
                className="flex-1 rounded-full bg-indigo-500/70 dark:bg-indigo-400/65"
                style={{ height: `${Math.max(10, Math.round(v * 100))}%` }}
              />
            ))}
          </div>

          {/* Instruction label */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-slate-700 dark:text-slate-200">
              Elige qué instrumentos / capas de sonido pasarán a tu partitura final:
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Escucha cada pista en ocarina antes de seleccionarla. Puedes elegir 1 o combinar varias.
            </span>
          </div>

          {/* Separated Tracks Grid */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {result.tracks.map((track) => {
              const isSelected = selectedTrackIds.includes(track.id);
              const isPreviewPlaying = previewPlayingId === track.id;
              const sampleNoteLabels = track.previewNotes
                .filter((n) => n.midi !== null)
                .slice(0, 8)
                .map((n) => getMidiLabel(n.midi as number, notationStyle, true));

              return (
                <div
                  key={track.id}
                  onClick={() => toggleTrack(track.id)}
                  className={`flex cursor-pointer flex-col justify-between rounded-xl border p-3.5 transition-all ${
                    isSelected
                      ? 'border-indigo-500 bg-white shadow-sm ring-1 ring-indigo-500/30 dark:border-indigo-400 dark:bg-slate-900'
                      : 'border-slate-200 bg-white/75 opacity-80 hover:opacity-100 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <div
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                          isSelected
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-800'
                        }`}
                      >
                        {isSelected && <Check className="h-3.5 w-3.5" />}
                      </div>

                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className="inline-block h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: track.color }}
                          />
                          <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                            {track.name}
                          </span>
                          {track.recommended && (
                            <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                              Recomendada
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {track.subtitle}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => handlePreviewTrack(track, e)}
                      className={`flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition cursor-pointer ${
                        isPreviewPlaying
                          ? 'bg-rose-500 text-white hover:bg-rose-600'
                          : 'bg-slate-100 text-slate-700 hover:bg-indigo-600 hover:text-white dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-indigo-500'
                      }`}
                    >
                      {isPreviewPlaying ? (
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

                  {/* Stats & note preview pills */}
                  <div className="mt-3 space-y-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      <span>
                        <strong>{track.noteCount}</strong> tonos
                      </span>
                      <span>•</span>
                      <span>Rango: {track.pitchRangeLabel}</span>
                      <span>•</span>
                      <span>Claridad: {track.clarityPercent}%</span>
                      <span>•</span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                        {track.playablePercent}% tocable
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      {sampleNoteLabels.map((lbl, i) => (
                        <span
                          key={i}
                          className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        >
                          {lbl}
                        </span>
                      ))}
                      {track.noteCount > 8 && (
                        <span className="text-[10px] text-slate-400">...</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
            {selectedTracks.length > 1
              ? 'Modo combinado: la capa principal manda cuando coinciden notas y las secundarias rellenan intros y pausas automáticamente.'
              : 'Al crear la partitura podrás seguir editando notas, cambiar velocidad o practicarla con el micrófono.'}
          </div>
        </div>
      )}
    </div>
  );
};

