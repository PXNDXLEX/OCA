import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Award,
  CheckCircle2,
  Clock,
  Mic,
  MicOff,
  Play,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { getMidiLabel, getOcarinaNote } from '../lib/ocarinaData';
import { ocarinaSynth } from '../lib/ocarinaSynth';
import { detectPitchYIN, type PitchResult } from '../lib/pitchDetector';
import { parseScoreText } from '../lib/scoreParser';
import type { AppSettings, PracticeSession, ScoreNote, SongRecord } from '../types';
import { OcarinaDiagram } from './OcarinaDiagram';
import { ScoreCard } from './ScoreCard';

interface PracticeModeProps {
  songs: SongRecord[];
  initialSongId: number | null;
  settings: AppSettings;
  sessions: PracticeSession[];
  onSaveSession: (session: Omit<PracticeSession, 'id' | 'played_at' | 'song_title'>) => Promise<void>;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
}

type NoteOutcome = 'pending' | 'current' | 'hit' | 'miss';

export const PracticeMode: React.FC<PracticeModeProps> = ({
  songs,
  initialSongId,
  settings,
  sessions,
  onSaveSession,
  onUpdateSettings,
}) => {
  const [selectedSongId, setSelectedSongId] = useState<number>(
    initialSongId ?? songs[0]?.id ?? 0
  );
  const selectedSong = useMemo(
    () => songs.find((s) => s.id === selectedSongId) ?? songs[0] ?? null,
    [songs, selectedSongId]
  );

  const notes: ScoreNote[] = useMemo(() => {
    if (!selectedSong) return [];
    try {
      const parsed = JSON.parse(selectedSong.notes_json) as ScoreNote[];
      return Array.isArray(parsed) && parsed.length > 0
        ? parsed
        : parseScoreText(selectedSong.raw_text).notes;
    } catch {
      return parseScoreText(selectedSong.raw_text).notes;
    }
  }, [selectedSong]);

  const [practiceBpm, setPracticeBpm] = useState<number>(selectedSong?.bpm ?? 90);
  const [mode, setMode] = useState<'rhythm' | 'wait'>('rhythm');
  const [metronomeOn, setMetronomeOn] = useState(true);
  const [guideToneOn, setGuideToneOn] = useState(false);

  // Microphone live state
  const [micActive, setMicActive] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [livePitch, setLivePitch] = useState<PitchResult | null>(null);
  const [liveLevel, setLiveLevel] = useState(0);

  // Practice run state
  const [phase, setPhase] = useState<'idle' | 'countdown' | 'running' | 'finished'>('idle');
  const [countdownBeat, setCountdownBeat] = useState<number>(4);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [noteProgress, setNoteProgress] = useState<number>(0);
  const [outcomes, setOutcomes] = useState<NoteOutcome[]>([]);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);

  // Refs for real-time audio loop without stale closures
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const latestPitchRef = useRef<PitchResult | null>(null);

  const phaseRef = useRef(phase);
  const currentIdxRef = useRef(currentIndex);
  const modeRef = useRef(mode);
  const outcomesRef = useRef<NoteOutcome[]>(outcomes);
  const hitHoldMsRef = useRef(0);
  const noteStartTimeRef = useRef(0);
  const lastFrameTimeRef = useRef(0);
  const noteHitRegisteredRef = useRef(false);
  const metronomeTimerRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const activeCardRef = useRef<HTMLDivElement | null>(null);

  phaseRef.current = phase;
  currentIdxRef.current = currentIndex;
  modeRef.current = mode;
  outcomesRef.current = outcomes;

  useEffect(() => {
    if (initialSongId && songs.some((s) => s.id === initialSongId)) {
      setSelectedSongId(initialSongId);
    }
  }, [initialSongId, songs]);

  useEffect(() => {
    if (selectedSong) {
      setPracticeBpm(selectedSong.bpm);
      setOutcomes(notes.map(() => 'pending'));
      setCurrentIndex(0);
      setPhase('idle');
      setStreak(0);
      setBestStreak(0);
    }
  }, [selectedSong?.id, notes.length]);

  // Scroll active card into view
  useEffect(() => {
    if (phase === 'running' && activeCardRef.current) {
      activeCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  }, [currentIndex, phase]);

  const stopMetronomeAndTimers = useCallback(() => {
    if (metronomeTimerRef.current !== null) {
      window.clearInterval(metronomeTimerRef.current);
      metronomeTimerRef.current = null;
    }
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    ocarinaSynth.stopAll();
  }, []);

  const stopMicrophone = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
    latestPitchRef.current = null;
    setMicActive(false);
    setLivePitch(null);
    setLiveLevel(0);
  }, []);

  useEffect(() => {
    return () => {
      stopMetronomeAndTimers();
      stopMicrophone();
    };
  }, [stopMetronomeAndTimers, stopMicrophone]);

  const finishPractice = useCallback(
    (finalOutcomes: NoteOutcome[]) => {
      stopMetronomeAndTimers();
      setPhase('finished');
      setNoteProgress(0);

      const pitchedIndices = notes
        .map((n, i) => (n.midi !== null ? i : -1))
        .filter((i) => i >= 0);
      const total = pitchedIndices.length;
      const hits = pitchedIndices.filter((i) => finalOutcomes[i] === 'hit').length;
      const scorePercent = total > 0 ? Math.round((hits / total) * 100) : 100;

      if (selectedSong && total > 0) {
        void onSaveSession({
          song_id: selectedSong.id,
          score_percent: scorePercent,
          hits,
          total_notes: total,
          bpm: practiceBpm,
          mode: modeRef.current,
        });
      }
    },
    [notes, onSaveSession, practiceBpm, selectedSong, stopMetronomeAndTimers]
  );

  const advanceToNote = useCallback(
    (nextIdx: number, updatedOutcomes: NoteOutcome[]) => {
      if (nextIdx >= notes.length) {
        setOutcomes(updatedOutcomes);
        finishPractice(updatedOutcomes);
        return;
      }

      const nextCopy = [...updatedOutcomes];
      nextCopy[nextIdx] = 'current';
      setOutcomes(nextCopy);
      outcomesRef.current = nextCopy;
      setCurrentIndex(nextIdx);
      currentIdxRef.current = nextIdx;
      noteStartTimeRef.current = performance.now();
      hitHoldMsRef.current = 0;
      noteHitRegisteredRef.current = false;
      setNoteProgress(0);

      const targetNote = notes[nextIdx];
      if (guideToneOn && targetNote.midi !== null && selectedSong) {
        const beatSec = 60 / Math.max(40, practiceBpm);
        ocarinaSynth.playNote(
          targetNote.midi + selectedSong.transpose,
          Math.min(1.0, targetNote.duration * beatSec * 0.75),
          0.2
        );
      }
    },
    [finishPractice, guideToneOn, notes, practiceBpm, selectedSong]
  );

  const startMicrophone = useCallback(async (): Promise<boolean> => {
    if (micActive && analyserRef.current) return true;
    setMicError(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      analyser.smoothingTimeConstant = 0.1;
      source.connect(analyser);

      audioCtxRef.current = ctx;
      streamRef.current = stream;
      analyserRef.current = analyser;
      setMicActive(true);

      const buffer = new Float32Array(analyser.fftSize);
      lastFrameTimeRef.current = performance.now();

      const loop = (now: number) => {
        const dt = Math.min(80, Math.max(4, now - lastFrameTimeRef.current));
        lastFrameTimeRef.current = now;

        if (analyserRef.current && audioCtxRef.current) {
          analyserRef.current.getFloatTimeDomainData(buffer);

          let sumSq = 0;
          for (let i = 0; i < buffer.length; i++) sumSq += buffer[i] * buffer[i];
          const rms = Math.sqrt(sumSq / buffer.length);
          setLiveLevel(Math.min(1, rms * 6.5));

          const pitch = detectPitchYIN(buffer, audioCtxRef.current.sampleRate, {
            minFreq: 220, // A3
            maxFreq: 1850, // Bb6
            threshold: 0.17,
            minRms: 0.015,
          });
          latestPitchRef.current = pitch;
          setLivePitch(pitch);

          // Evaluate active practice note
          if (phaseRef.current === 'running' && selectedSong) {
            const idx = currentIdxRef.current;
            const targetNote = notes[idx];
            if (targetNote) {
              const targetMidi =
                targetNote.midi !== null ? targetNote.midi + selectedSong.transpose : null;
              const beatMs = (60 / Math.max(40, practiceBpm)) * 1000;
              const noteDurMs = targetNote.duration * beatMs;
              const elapsed = now - noteStartTimeRef.current;

              // Check if mic matches target note within tolerance
              let isMatchingNow = false;
              if (targetMidi !== null && pitch) {
                const diffCents = Math.abs((pitch.midiFloat - targetMidi) * 100);
                if (diffCents <= settings.micToleranceCents) {
                  isMatchingNow = true;
                }
              }

              if (modeRef.current === 'wait') {
                if (targetMidi === null) {
                  // Auto-advance rests in wait mode after brief beat
                  const prog = Math.min(1, elapsed / Math.min(600, noteDurMs));
                  setNoteProgress(prog);
                  if (prog >= 1) {
                    const updated = [...outcomesRef.current];
                    updated[idx] = 'hit';
                    advanceToNote(idx + 1, updated);
                  }
                } else {
                  if (isMatchingNow) {
                    hitHoldMsRef.current += dt;
                  } else {
                    hitHoldMsRef.current = Math.max(0, hitHoldMsRef.current - dt * 0.6);
                  }
                  const requiredHold = 150;
                  setNoteProgress(Math.min(1, hitHoldMsRef.current / requiredHold));
                  if (hitHoldMsRef.current >= requiredHold) {
                    const updated = [...outcomesRef.current];
                    updated[idx] = 'hit';
                    setStreak((s) => {
                      const ns = s + 1;
                      setBestStreak((b) => Math.max(b, ns));
                      return ns;
                    });
                    advanceToNote(idx + 1, updated);
                  }
                }
              } else {
                // Rhythm (timed) mode
                const prog = Math.min(1, elapsed / noteDurMs);
                setNoteProgress(prog);

                if (targetMidi !== null && isMatchingNow) {
                  hitHoldMsRef.current += dt;
                  const minHoldNeeded = Math.min(130, noteDurMs * 0.35);
                  if (hitHoldMsRef.current >= minHoldNeeded && !noteHitRegisteredRef.current) {
                    noteHitRegisteredRef.current = true;
                    const updated = [...outcomesRef.current];
                    updated[idx] = 'hit';
                    setOutcomes(updated);
                    outcomesRef.current = updated;
                    setStreak((s) => {
                      const ns = s + 1;
                      setBestStreak((b) => Math.max(b, ns));
                      return ns;
                    });
                  }
                }

                if (elapsed >= noteDurMs) {
                  const updated = [...outcomesRef.current];
                  if (targetMidi === null) {
                    updated[idx] = 'hit';
                  } else if (!noteHitRegisteredRef.current) {
                    updated[idx] = 'miss';
                    setStreak(0);
                  }
                  advanceToNote(idx + 1, updated);
                }
              }
            }
          }
        }

        rafRef.current = requestAnimationFrame(loop);
      };

      rafRef.current = requestAnimationFrame(loop);
      return true;
    } catch (err) {
      setMicError(
        `No se pudo acceder al micrófono. Verifica los permisos de Windows/micrófono. (${
          err instanceof Error ? err.message : 'Permiso denegado'
        })`
      );
      return false;
    }
  }, [
    advanceToNote,
    micActive,
    notes,
    practiceBpm,
    selectedSong,
    settings.micToleranceCents,
  ]);

  // Restart loop closure cleanly when practice settings/song change while mic is on
  useEffect(() => {
    if (micActive && phase === 'idle') {
      // Keep mic running with fresh closure on next start
    }
  }, [micActive, phase]);

  const handleStartPractice = async () => {
    if (!selectedSong || notes.length === 0) return;
    stopMetronomeAndTimers();

    // Restart mic loop so it captures the latest notes/bpm/mode cleanly
    if (micActive) {
      stopMicrophone();
    }
    const ok = await startMicrophone();
    if (!ok) return;

    const freshOutcomes: NoteOutcome[] = notes.map(() => 'pending');
    setOutcomes(freshOutcomes);
    outcomesRef.current = freshOutcomes;
    setCurrentIndex(0);
    setStreak(0);
    setBestStreak(0);
    setNoteProgress(0);

    if (mode === 'wait') {
      setPhase('running');
      phaseRef.current = 'running';
      advanceToNote(0, freshOutcomes);
      return;
    }

    // Rhythm mode: 4-beat countdown
    setPhase('countdown');
    phaseRef.current = 'countdown';
    const beatMs = (60 / Math.max(40, practiceBpm)) * 1000;
    let beatsLeft = 4;
    setCountdownBeat(beatsLeft);
    if (metronomeOn) ocarinaSynth.playMetronomeClick(true);

    countdownTimerRef.current = window.setInterval(() => {
      beatsLeft -= 1;
      if (beatsLeft > 0) {
        setCountdownBeat(beatsLeft);
        if (metronomeOn) ocarinaSynth.playMetronomeClick(false);
      } else {
        if (countdownTimerRef.current !== null) {
          window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        setPhase('running');
        phaseRef.current = 'running';
        advanceToNote(0, freshOutcomes);

        // Start continuous beat metronome while running
        if (metronomeOn) {
          let beatNum = 0;
          ocarinaSynth.playMetronomeClick(true);
          metronomeTimerRef.current = window.setInterval(() => {
            beatNum = (beatNum + 1) % 4;
            ocarinaSynth.playMetronomeClick(beatNum === 0);
          }, beatMs);
        }
      }
    }, beatMs);
  };

  const handleStopPractice = () => {
    stopMetronomeAndTimers();
    setPhase('idle');
    phaseRef.current = 'idle';
    setNoteProgress(0);
    setOutcomes(notes.map(() => 'pending'));
  };

  const currentNote = notes[currentIndex] ?? null;
  const targetMidi =
    currentNote && currentNote.midi !== null && selectedSong
      ? currentNote.midi + selectedSong.transpose
      : null;
  const targetOcarina = getOcarinaNote(targetMidi);

  // Tuning meter offset (-50 to +50 cents relative to target note if running, or relative to nearest note)
  const tunerCents = useMemo(() => {
    if (!livePitch) return 0;
    if (phase === 'running' && targetMidi !== null) {
      const diff = (livePitch.midiFloat - targetMidi) * 100;
      return Math.max(-100, Math.min(100, Math.round(diff)));
    }
    return livePitch.cents;
  }, [livePitch, phase, targetMidi]);

  const isInTune =
    livePitch !== null && Math.abs(tunerCents) <= settings.micToleranceCents;

  // Compute live score stats
  const scoreSummary = useMemo(() => {
    const pitchedIdx = notes.map((n, i) => (n.midi !== null ? i : -1)).filter((i) => i >= 0);
    const hits = pitchedIdx.filter((i) => outcomes[i] === 'hit').length;
    const total = pitchedIdx.length;
    const pct = total > 0 ? Math.round((hits / total) * 100) : 0;
    return { hits, total, pct };
  }, [notes, outcomes]);

  const isCompactMobile =
    typeof window !== 'undefined' && (window.innerWidth < 820 || window.innerHeight < 540);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Top Practice Controls Bar (single-row scroll on phones) */}
      <div className="flex flex-nowrap lg:flex-wrap items-center justify-between gap-2 overflow-x-auto no-scrollbar border-b border-slate-200 bg-white px-3 py-2 sm:px-5 sm:py-3 dark:border-slate-800 dark:bg-slate-950/60">
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          {/* Song selector */}
          <select
            value={selectedSong?.id ?? ''}
            disabled={phase === 'running' || phase === 'countdown'}
            onChange={(e) => setSelectedSongId(parseInt(e.target.value, 10))}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            {songs.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title} ({s.bpm} BPM)
              </option>
            ))}
          </select>

          {/* Mode selector */}
          <div className="flex rounded-xl bg-slate-100 p-1 text-xs font-semibold dark:bg-slate-800">
            <button
              type="button"
              disabled={phase === 'running' || phase === 'countdown'}
              onClick={() => setMode('rhythm')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1 transition cursor-pointer ${
                mode === 'rhythm'
                  ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-950 dark:text-indigo-400'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              Con Tiempos (Ritmo)
            </button>
            <button
              type="button"
              disabled={phase === 'running' || phase === 'countdown'}
              onClick={() => setMode('wait')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1 transition cursor-pointer ${
                mode === 'wait'
                  ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-950 dark:text-indigo-400'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Esperar Nota
            </button>
          </div>

          {/* Tempo control */}
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900">
            <span className="font-semibold text-slate-500">Tempo:</span>
            <input
              type="range"
              min={45}
              max={180}
              disabled={phase === 'running' || phase === 'countdown'}
              value={practiceBpm}
              onChange={(e) => setPracticeBpm(parseInt(e.target.value, 10))}
              className="w-24 accent-indigo-500"
            />
            <span className="min-w-[54px] font-bold text-slate-800 dark:text-slate-100">
              {practiceBpm} BPM
            </span>
          </div>

          {/* Metronome & Guide toggles */}
          <button
            type="button"
            onClick={() => setMetronomeOn((v) => !v)}
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
              metronomeOn
                ? 'border-indigo-500/40 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300'
                : 'border-slate-200 text-slate-500 dark:border-slate-800'
            }`}
          >
            {metronomeOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            Metrónomo
          </button>

          <button
            type="button"
            onClick={() => setGuideToneOn((v) => !v)}
            title="Reproduce un tono suave de guía en cada nota"
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
              guideToneOn
                ? 'border-teal-500/40 bg-teal-500/10 text-teal-600 dark:text-teal-300'
                : 'border-slate-200 text-slate-500 dark:border-slate-800'
            }`}
          >
            Guía de audio
          </button>
        </div>

        {/* Start / Stop + Mic Button */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => (micActive ? stopMicrophone() : void startMicrophone())}
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition cursor-pointer ${
              micActive
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
            }`}
          >
            {micActive ? <Mic className="h-4 w-4 animate-pulse" /> : <MicOff className="h-4 w-4" />}
            {micActive ? 'Mic Activo' : 'Probar Mic'}
          </button>

          {phase === 'running' || phase === 'countdown' ? (
            <button
              type="button"
              onClick={handleStopPractice}
              className="flex items-center gap-1.5 rounded-xl bg-rose-500 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-rose-600 cursor-pointer"
            >
              <Square className="h-3.5 w-3.5" />
              Detener
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleStartPractice()}
              className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-md shadow-indigo-500/25 hover:bg-indigo-500 cursor-pointer"
            >
              {phase === 'finished' ? (
                <RotateCcw className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              {phase === 'finished' ? 'Practicar de nuevo' : 'Iniciar Práctica'}
            </button>
          )}
        </div>
      </div>

      {micError && (
        <div className="mx-5 mt-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
          {micError}
        </div>
      )}

      {/* Main HUD + Score Area */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-3 sm:space-y-5">
        {/* Live Practice HUD */}
        <div className="grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-12">
          {/* Target Note Card */}
          <div className="md:col-span-5 relative flex flex-col items-center justify-between rounded-2xl border border-slate-200 bg-white p-3 sm:p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
            <div className="flex w-full items-center justify-between text-xs">
              <span className="font-bold uppercase tracking-wider text-indigo-500">
                Nota a tocar ({Math.min(currentIndex + 1, notes.length)}/{notes.length})
              </span>
              {targetMidi !== null && (
                <button
                  type="button"
                  onClick={() => ocarinaSynth.playNote(targetMidi, 0.75, 0.4)}
                  className="flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 font-semibold text-slate-600 hover:bg-indigo-100 hover:text-indigo-600 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
                >
                  <Volume2 className="h-3.5 w-3.5" /> Oír tono
                </button>
              )}
            </div>

            {phase === 'countdown' ? (
              <div className="my-6 flex flex-col items-center">
                <div className="flex h-24 w-24 items-center justify-center rounded-full bg-indigo-600 text-5xl font-black text-white shadow-xl shadow-indigo-500/30 animate-bounce">
                  {countdownBeat}
                </div>
                <p className="mt-3 text-xs font-semibold text-slate-500">
                  ¡Prepárate para tocar con el ritmo!
                </p>
              </div>
            ) : phase === 'finished' ? (
              <div className="my-4 flex flex-col items-center text-center">
                <Award className="h-14 w-14 text-amber-500" />
                <div className="mt-2 text-3xl font-black text-slate-900 dark:text-white">
                  {scoreSummary.pct}% Precisión
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {scoreSummary.hits} de {scoreSummary.total} notas acertadas • Mejor racha:{' '}
                  {bestStreak}
                </p>
              </div>
            ) : (
              <div className="my-2 flex items-center gap-5">
                {targetOcarina ? (
                  <OcarinaDiagram
                    holes={targetOcarina.holes}
                    size="md"
                    active={phase === 'running'}
                  />
                ) : (
                  <div className="flex h-[92px] w-[148px] items-center justify-center rounded-xl border border-dashed border-slate-300 text-sm font-bold text-slate-400 dark:border-slate-700">
                    {targetMidi === null ? 'Silencio (Pausa)' : 'Fuera de rango'}
                  </div>
                )}

                <div className="text-left">
                  <div className="text-3xl font-black text-slate-900 dark:text-white">
                    {targetMidi !== null
                      ? getMidiLabel(targetMidi, settings.notationStyle, settings.showOctave)
                      : 'Pausa'}
                  </div>
                  {targetOcarina && (
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {targetOcarina.americanFull} • {Math.round(targetOcarina.frequency)} Hz
                    </div>
                  )}
                  {currentNote && (
                    <div className="mt-1.5 inline-block rounded-lg bg-indigo-500/10 px-2 py-0.5 text-[11px] font-bold text-indigo-600 dark:text-indigo-300">
                      Duración: {currentNote.duration} tiempo(s)
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Beat / Hold progress bar */}
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all duration-75"
                style={{ width: `${Math.round(noteProgress * 100)}%` }}
              />
            </div>
          </div>

          {/* Real-Time Microphone & Tuner Panel */}
          <div className="md:col-span-4 flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-3 sm:p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                <Activity className="h-4 w-4" />
                Micrófono / Afinador
              </span>
              <span className="text-[11px] text-slate-400">
                Tolerancia: ±{settings.micToleranceCents}¢
              </span>
            </div>

            <div className="my-3 text-center">
              <div
                className={`text-4xl font-black tracking-tight transition-colors ${
                  !livePitch
                    ? 'text-slate-300 dark:text-slate-700'
                    : isInTune
                      ? 'text-emerald-500'
                      : 'text-amber-500'
                }`}
              >
                {livePitch
                  ? getMidiLabel(livePitch.midi, settings.notationStyle, true)
                  : micActive
                    ? 'Escuchando...'
                    : 'Mic apagado'}
              </div>
              <div className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                {livePitch
                  ? `${livePitch.frequency.toFixed(1)} Hz • ${
                      tunerCents > 0 ? `+${tunerCents}` : tunerCents
                    } cents ${
                      Math.abs(tunerCents) <= settings.micToleranceCents
                        ? '(¡Afinado!)'
                        : tunerCents < 0
                          ? '(Bajo — sopla un poco más fuerte)'
                          : '(Alto — sopla más suave)'
                    }`
                  : 'Sopla tu ocarina para ver la nota y afinación en tiempo real'}
              </div>
            </div>

            {/* Visual Tuning Gauge */}
            <div className="space-y-2">
              <div className="relative h-4 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                {/* Center sweet-spot zone */}
                <div className="absolute inset-y-0 left-1/2 w-10 -translate-x-1/2 bg-emerald-500/20" />
                <div className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-emerald-500" />
                {/* Needle */}
                {livePitch && (
                  <div
                    className={`absolute top-0.5 bottom-0.5 w-3 -translate-x-1/2 rounded-full transition-all duration-75 ${
                      isInTune ? 'bg-emerald-500 shadow-sm shadow-emerald-400' : 'bg-amber-500'
                    }`}
                    style={{
                      left: `${Math.max(4, Math.min(96, 50 + tunerCents * 0.48))}%`,
                    }}
                  />
                )}
              </div>

              {/* Input volume level bar + tolerance slider */}
              <div className="flex items-center justify-between gap-3 pt-1">
                <div className="flex flex-1 items-center gap-2">
                  <span className="text-[10px] font-semibold text-slate-400">Vol</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-full bg-teal-500 transition-all duration-75"
                      style={{ width: `${Math.round(liveLevel * 100)}%` }}
                    />
                  </div>
                </div>
                <input
                  type="range"
                  min={25}
                  max={70}
                  step={5}
                  value={settings.micToleranceCents}
                  onChange={(e) =>
                    onUpdateSettings({ micToleranceCents: parseInt(e.target.value, 10) })
                  }
                  title="Tolerancia de afinación del micrófono (cents)"
                  className="w-20 accent-teal-500"
                />
              </div>
            </div>
          </div>

          {/* Score + Recent History */}
          <div className="md:col-span-3 flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-3 sm:p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Puntuación
              </span>
              <span className="rounded-lg bg-indigo-500/10 px-2 py-0.5 text-xs font-bold text-indigo-600 dark:text-indigo-400">
                Racha: {streak}
              </span>
            </div>

            <div className="my-2 flex items-baseline gap-2">
              <span className="text-4xl font-black text-slate-900 dark:text-white">
                {scoreSummary.pct}%
              </span>
              <span className="text-xs font-semibold text-slate-500">
                ({scoreSummary.hits}/{scoreSummary.total})
              </span>
            </div>

            <div className="mt-2 border-t border-slate-100 pt-2 dark:border-slate-800">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Historial reciente (BD)
              </div>
              <div className="mt-1.5 max-h-20 overflow-y-auto space-y-1">
                {sessions.slice(0, 4).map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300"
                  >
                    <span className="truncate max-w-[125px]">{s.song_title || 'Canción'}</span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                      {Math.round(s.score_percent)}%
                    </span>
                  </div>
                ))}
                {sessions.length === 0 && (
                  <p className="text-[11px] text-slate-400">Aún sin sesiones guardadas</p>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Interactive Scrolling Score Strip */}
        <div className="rounded-2xl border border-slate-200 bg-white/80 p-4 dark:border-slate-800 dark:bg-slate-900/40">
          <div className="mb-3 flex items-center justify-between text-xs">
            <span className="font-bold text-slate-700 dark:text-slate-200">
              Partitura en práctica — {selectedSong?.title}
            </span>
            <span className="text-slate-400">
              Verde = acertada • Rojo = fallada • Clic en una nota para oír referencia
            </span>
          </div>
          <div className={`flex flex-wrap ${isCompactMobile ? 'gap-1.5' : 'gap-2.5'}`}>
            {notes.map((note, idx) => (
              <div
                key={note.id}
                ref={idx === currentIndex ? activeCardRef : undefined}
              >
                <ScoreCard
                  note={note}
                  index={idx}
                  transpose={selectedSong?.transpose ?? 0}
                  disabledMidis={settings.disabledMidis}
                  displayMode={settings.displayMode}
                  notationStyle={settings.notationStyle}
                  showOctave={settings.showOctave}
                  cardSize={isCompactMobile ? 'xs' : 'sm'}
                  practiceStatus={
                    phase === 'idle'
                      ? undefined
                      : idx === currentIndex && phase === 'running'
                        ? 'current'
                        : outcomes[idx]
                  }
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

