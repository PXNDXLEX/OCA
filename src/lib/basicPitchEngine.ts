import * as tf from '@tensorflow/tfjs';
import {
  noteFramesToTime,
  outputToNotesPoly,
  type NoteEventTime,
} from '@spotify/basic-pitch';
import {
  buildScoreFromTimedNotes,
  type AudioAnalysisOptions,
  type MultiTrackAnalysisResult,
} from './mp3Analyzer';
import { getMidiLabel } from './ocarinaData';
import { detectMusicalKey } from './spectralDsp';
import type { DetectedInstrumentTrack, InstrumentLayerKind, TimedNote } from '../types';

const AUDIO_SAMPLE_RATE = 22050;
const FFT_HOP = 256;
const ANNOTATIONS_FPS = Math.floor(AUDIO_SAMPLE_RATE / FFT_HOP); // 86
const AUDIO_N_SAMPLES = AUDIO_SAMPLE_RATE * 2 - FFT_HOP; // 43844
const N_OVERLAPPING_FRAMES = 30;
const N_OVERLAP_OVER_2 = Math.floor(N_OVERLAPPING_FRAMES / 2); // 15
const OVERLAP_LENGTH_FRAMES = N_OVERLAPPING_FRAMES * FFT_HOP; // 7680
const HOP_SIZE = AUDIO_N_SAMPLES - OVERLAP_LENGTH_FRAMES; // 36164

let cachedModelPromise: Promise<tf.GraphModel> | null = null;

async function ensureTfBackend(): Promise<string> {
  try {
    await tf.ready();
  } catch {
    // Fallback to CPU if WebGL initialization fails in restricted environments
    await tf.setBackend('cpu');
    await tf.ready();
  }
  return tf.getBackend();
}

async function loadBasicPitchModelOffline(): Promise<tf.GraphModel> {
  if (cachedModelPromise) return cachedModelPromise;

  cachedModelPromise = (async () => {
    await ensureTfBackend();

    // On Electron (file:// protocol), fetch() cannot read local files -> load via IPC into tf.io.fromMemory!
    if (window.ocarinaAPI?.loadBasicPitchModel) {
      const { modelJson, weightData } = await window.ocarinaAPI.loadBasicPitchModel();
      const parsed = JSON.parse(modelJson) as {
        modelTopology: Record<string, unknown>;
        weightsManifest: Array<{ weights: tf.io.WeightsManifestEntry[] }>;
        format?: string;
        generatedBy?: string;
        convertedBy?: string;
      };
      const weightSpecs = parsed.weightsManifest.flatMap((g) => g.weights);
      const ab = weightData.buffer.slice(
        weightData.byteOffset,
        weightData.byteOffset + weightData.byteLength
      ) as ArrayBuffer;

      const handler = tf.io.fromMemory({
        modelTopology: parsed.modelTopology,
        weightSpecs,
        weightData: ab,
        format: parsed.format,
        generatedBy: parsed.generatedBy,
        convertedBy: parsed.convertedBy,
      });
      return tf.loadGraphModel(handler);
    }

    // On Android Capacitor (https://localhost) or Vite dev server (http://localhost:5173):
    return tf.loadGraphModel('./models/basic-pitch/model.json');
  })().catch((err) => {
    cachedModelPromise = null;
    throw err;
  });

  return cachedModelPromise;
}

/**
 * Memory-safe (zero tensor leak) Basic Pitch inference runner.
 * Disposes all intermediate GPU/CPU tensors on every window and skips unused contour readback.
 */
async function runBasicPitchModelTidy(
  model: tf.GraphModel,
  samples: Float32Array,
  onProgress?: (pct: number) => void
): Promise<{ frames: number[][]; onsets: number[][] }> {
  const frames: number[][] = [];
  const onsets: number[][] = [];

  const reshapedInput = tf.tidy(() => {
    const wavSamples = tf.concat1d([
      tf.zeros([Math.floor(OVERLAP_LENGTH_FRAMES / 2)], 'float32'),
      tf.tensor1d(samples, 'float32'),
    ]);
    return tf.expandDims(tf.signal.frame(wavSamples, AUDIO_N_SAMPLES, HOP_SIZE, true, 0), -1);
  });

  const numWindows = reshapedInput.shape[0];
  const nOutputFramesOriginal = Math.floor(samples.length * (ANNOTATIONS_FPS / AUDIO_SAMPLE_RATE));
  let calculatedFrames = 0;

  try {
    for (let i = 0; i < numWindows; i++) {
      onProgress?.(i / Math.max(1, numWindows));
      if (calculatedFrames >= nOutputFramesOriginal) break;

      const { fTensor, oTensor, taken } = tf.tidy(() => {
        const singleBatch = tf.slice(reshapedInput, i, 1);
        const rawOut = model.execute(singleBatch, ['Identity_1', 'Identity_2']) as tf.Tensor[];
        const unwrap = (t: tf.Tensor) => {
          const sliced = t.slice(
            [0, N_OVERLAP_OVER_2, 0],
            [-1, t.shape[1]! - 2 * N_OVERLAP_OVER_2, -1]
          );
          return sliced.reshape([sliced.shape[0]! * sliced.shape[1]!, sliced.shape[2]!]);
        };

        let unwrappedF = unwrap(rawOut[0]);
        let unwrappedO = unwrap(rawOut[1]);
        const winFrames = unwrappedF.shape[0]!;
        const remaining = nOutputFramesOriginal - calculatedFrames;
        const count = Math.min(winFrames, remaining);

        if (count < winFrames) {
          unwrappedF = unwrappedF.slice([0, 0], [count, -1]);
          unwrappedO = unwrappedO.slice([0, 0], [count, -1]);
        }
        return { fTensor: unwrappedF, oTensor: unwrappedO, taken: count };
      });

      const [fArr, oArr] = await Promise.all([
        fTensor.array() as Promise<number[][]>,
        oTensor.array() as Promise<number[][]>,
      ]);
      fTensor.dispose();
      oTensor.dispose();

      frames.push(...fArr);
      onsets.push(...oArr);
      calculatedFrames += taken;

      // Yield briefly to keep UI responsive
      if (i % 2 === 1) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }
  } finally {
    reshapedInput.dispose();
  }

  onProgress?.(1);
  return { frames, onsets };
}

async function resampleToMono22050(
  audioBuffer: AudioBuffer,
  startSec: number,
  maxDurationSec: number
): Promise<{ samples: Float32Array; analyzedStartSec: number; analyzedEndSec: number }> {
  const totalSec = audioBuffer.duration;
  const clampedStart = Math.max(0, Math.min(Math.max(0, totalSec - 1), startSec));
  const clampedEnd = Math.min(totalSec, clampedStart + maxDurationSec);
  const segDur = Math.max(0.5, clampedEnd - clampedStart);

  const targetRate = 22050;
  const targetLen = Math.max(22050, Math.ceil(segDur * targetRate));

  const offlineCtx = new OfflineAudioContext(1, targetLen, targetRate);
  const src = offlineCtx.createBufferSource();
  src.buffer = audioBuffer;
  src.connect(offlineCtx.destination);
  src.start(0, clampedStart, segDur);

  const rendered = await offlineCtx.startRendering();
  return {
    samples: rendered.getChannelData(0),
    analyzedStartSec: clampedStart,
    analyzedEndSec: clampedEnd,
  };
}

function buildWaveform(samples: Float32Array, bars = 100): number[] {
  const result: number[] = [];
  const step = Math.max(1, Math.floor(samples.length / bars));
  let maxPeak = 0.001;
  for (let i = 0; i < bars; i++) {
    const start = i * step;
    const end = Math.min(samples.length, start + step);
    let peak = 0;
    for (let j = start; j < end; j++) {
      const v = Math.abs(samples[j]);
      if (v > peak) peak = v;
    }
    if (peak > maxPeak) maxPeak = peak;
    result.push(peak);
  }
  return result.map((p) => Math.max(0.06, p / maxPeak));
}

function estimateBpmFromNotes(notes: NoteEventTime[]): number {
  if (notes.length < 6) return 105;
  const sorted = [...notes].sort((a, b) => a.startTimeSeconds - b.startTimeSeconds);

  // Build inter-onset histogram across BPM candidates 72..158
  const onsets: number[] = [];
  for (const n of sorted) {
    if (onsets.length === 0 || n.startTimeSeconds - onsets[onsets.length - 1] > 0.06) {
      onsets.push(n.startTimeSeconds);
    }
  }
  if (onsets.length < 5) return 105;

  let bestBpm = 105;
  let bestScore = -1;
  for (let bpm = 72; bpm <= 158; bpm++) {
    const beatSec = 60 / bpm;
    let alignScore = 0;
    for (let i = 1; i < onsets.length; i++) {
      const ioi = onsets[i] - onsets[i - 1];
      if (ioi < 0.09 || ioi > 2.5) continue;
      // Check alignment to 1/2 beat, 1 beat, or 2 beats
      const ratio = ioi / (beatSec * 0.5);
      const nearest = Math.max(1, Math.round(ratio));
      const err = Math.abs(ratio - nearest);
      if (err < 0.16) {
        alignScore += 1 - err * 4;
      }
    }
    const prior = Math.exp(-0.5 * Math.pow((bpm - 108) / 30, 2));
    const weighted = alignScore * (0.72 + 0.28 * prior);
    if (weighted > bestScore) {
      bestScore = weighted;
      bestBpm = bpm;
    }
  }
  return bestBpm;
}

/**
 * Reduces polyphonic Basic Pitch neural notes into a clean monophonic voice for a given layer.
 */
function reducePolyNotesToVoice(
  polyNotes: NoteEventTime[],
  bpm: number,
  mode: 'skyline' | 'loudest' | 'lowest'
): TimedNote[] {
  if (polyNotes.length === 0) return [];
  const beatSec = 60 / Math.max(40, bpm);
  const chordWinSec = 0.08;

  // Group near-simultaneous notes into chord clusters, then pick the best voice per cluster
  const timeSorted = [...polyNotes].sort((a, b) => a.startTimeSeconds - b.startTimeSeconds);
  const clusters: NoteEventTime[][] = [];
  for (const n of timeSorted) {
    const last = clusters[clusters.length - 1];
    if (last && n.startTimeSeconds - last[0].startTimeSeconds <= chordWinSec) {
      last.push(n);
    } else {
      clusters.push([n]);
    }
  }

  const chosen: NoteEventTime[] = [];
  for (const cluster of clusters) {
    let pick: NoteEventTime;
    if (mode === 'skyline') {
      // Amplitude-gated Skyline: ignore faint overtones (< 45% of strongest note in cluster)
      // and among strong notes, take the highest pitch!
      const maxAmp = Math.max(...cluster.map((n) => n.amplitude));
      const strong = cluster.filter((n) => n.amplitude >= maxAmp * 0.45);
      strong.sort((a, b) => b.pitchMidi - a.pitchMidi || b.amplitude - a.amplitude);
      pick = { ...strong[0] };
    } else if (mode === 'lowest') {
      const copy = [...cluster].sort((a, b) => a.pitchMidi - b.pitchMidi || b.amplitude - a.amplitude);
      pick = { ...copy[0] };
    } else {
      const copy = [...cluster].sort((a, b) => b.amplitude - a.amplitude || b.pitchMidi - a.pitchMidi);
      pick = { ...copy[0] };
    }

    if (chosen.length > 0 && mode === 'skyline') {
      const prev = chosen[chosen.length - 1];
      const prevEnd = prev.startTimeSeconds + prev.durationSeconds;
      // Ignore lower accompaniment notes starting while a higher melody note is still sustaining
      if (
        pick.pitchMidi < prev.pitchMidi - 4 &&
        pick.startTimeSeconds < prevEnd - 0.05 &&
        pick.amplitude < prev.amplitude * 1.35
      ) {
        continue;
      }
    }

    chosen.push(pick);
  }

  // Filter brief 1-note phantom V-dips in skyline mode
  const finalList: NoteEventTime[] = [];
  for (let i = 0; i < chosen.length; i++) {
    const curr = chosen[i];
    if (mode === 'skyline' && finalList.length > 0 && i < chosen.length - 1) {
      const prev = finalList[finalList.length - 1];
      const next = chosen[i + 1];
      if (
        curr.durationSeconds < 0.25 &&
        prev.pitchMidi - curr.pitchMidi >= 5 &&
        next.pitchMidi - curr.pitchMidi >= 5
      ) {
        prev.durationSeconds = Math.max(
          prev.durationSeconds,
          curr.startTimeSeconds + curr.durationSeconds - prev.startTimeSeconds
        );
        continue;
      }
    }
    finalList.push(curr);
  }

  return finalList.map((n) => ({
    startSec: n.startTimeSeconds,
    endSec: n.startTimeSeconds + Math.max(0.08, n.durationSeconds),
    startBeat: Math.round((n.startTimeSeconds / beatSec) * 4) / 4,
    durationBeats: Math.max(0.25, n.durationSeconds / beatSec),
    midi: Math.round(n.pitchMidi),
  }));
}

/**
 * Runs Spotify's Basic Pitch neural network completely offline to transcribe polyphonic audio
 * (MP3, WAV, YouTube, Worship, AI songs) into exact selectable instrument layers!
 */
export async function analyzeWithBasicPitchAI(
  audioBuffer: AudioBuffer,
  options: AudioAnalysisOptions = {}
): Promise<MultiTrackAnalysisResult> {
  const sensitivity = options.sensitivity ?? 0.6;
  const minNoteMs = options.minNoteMs ?? 130;
  const startSec = options.startSec ?? 0;
  const maxDurationSec = options.maxDurationSec ?? 90;
  const disabledMidis = options.disabledMidis ?? [];
  const autoTranspose = options.autoTranspose ?? true;
  const notationStyle = options.notationStyle ?? 'solfege';

  options.onProgress?.(12, 'Preparando audio (22050 Hz) para IA neuronal Basic Pitch...');
  const { samples, analyzedStartSec, analyzedEndSec } = await resampleToMono22050(
    audioBuffer,
    startSec,
    maxDurationSec
  );
  const waveform = buildWaveform(samples, 100);

  options.onProgress?.(18, 'Cargando red neuronal Spotify Basic Pitch (offline)...');
  const model = await loadBasicPitchModelOffline();

  const { frames, onsets } = await runBasicPitchModelTidy(model, samples, (pct) => {
    const uiPct = 22 + Math.round(pct * 64);
    options.onProgress?.(uiPct, 'IA Spotify Basic Pitch analizando melodía e instrumentos...');
  });

  options.onProgress?.(88, 'Extrayendo notas y separando capas instrumentales...');

  // Map UI sensitivity (0.25..0.95) cleanly to Basic Pitch onset/frame thresholds
  const onsetThresh = Math.max(0.25, Math.min(0.75, 0.72 - sensitivity * 0.4));
  const frameThresh = Math.max(0.18, Math.min(0.55, 0.52 - sensitivity * 0.3));
  const minNoteFrames = Math.max(4, Math.round((minNoteMs / 1000) * ANNOTATIONS_FPS));

  const rawPolyEvents = outputToNotesPoly(
    frames,
    onsets,
    onsetThresh,
    frameThresh,
    minNoteFrames,
    true,
    null,
    null,
    true
  );
  const polyNotes = noteFramesToTime(rawPolyEvents);

  const estimatedBpm = estimateBpmFromNotes(polyNotes);

  // Detect global key from neural notes
  const chroma = new Float32Array(12);
  for (const n of polyNotes) {
    chroma[((Math.round(n.pitchMidi) % 12) + 12) % 12] += n.durationSeconds * (0.4 + n.amplitude);
  }
  const keyEstimate = detectMusicalKey(chroma);

  // Smart melody floor: if the recording has a clear right-hand / soprano / ocarina register (>= Sol4 / MIDI 67),
  // keep melody_top >= 67 so left-hand piano or rhythm guitar chords (Do4..Fa#4) never leak in and trigger unwanted key shifts!
  // Otherwise (low solo voice), allow down to Do4 (MIDI 60).
  const highRegisterNotes = polyNotes.filter(
    (n) => n.pitchMidi >= 67 && n.pitchMidi <= 96 && n.amplitude >= 0.28
  );
  const midHighNotes = polyNotes.filter(
    (n) => n.pitchMidi >= 60 && n.pitchMidi <= 96 && n.amplitude >= 0.25
  );
  const useHighMelodyFloor =
    highRegisterNotes.length >= 6 &&
    highRegisterNotes.length >= midHighNotes.length * 0.3;

  const melodyTopMinMidi = useHighMelodyFloor ? 67 : 60;
  const melodyTopMinAmp = useHighMelodyFloor ? 0.28 : 0.24;

  // Separate Basic Pitch's polyphonic detections into 4 clear musical layers
  const layerConfigs: Array<{
    id: InstrumentLayerKind;
    name: string;
    subtitle: string;
    priority: number;
    color: string;
    minMidi: number;
    maxMidi: number;
    minAmp: number;
    reduceMode: 'skyline' | 'loudest' | 'lowest';
  }> = [
    {
      id: 'melody_top',
      name: 'Melodía Principal (IA Basic Pitch)',
      subtitle: useHighMelodyFloor
        ? 'Voz superior / mano derecha / registro ocarina (Sol4 – Do7)'
        : 'Voz superior / canto principal (Do4 – Do7)',
      priority: 1,
      color: '#6366f1',
      minMidi: melodyTopMinMidi,
      maxMidi: 96,
      minAmp: melodyTopMinAmp,
      reduceMode: 'skyline',
    },
    {
      id: 'vocal_lead',
      name: 'Voz / Registro Medio (IA)',
      subtitle: 'Canto principal y registro medio (Sol3 – La5)',
      priority: 2,
      color: '#14b8a6',
      minMidi: 55,
      maxMidi: 81,
      minAmp: 0.26,
      reduceMode: 'loudest',
    },
    {
      id: 'accompaniment',
      name: 'Acordes / Piano / Guitarra (IA)',
      subtitle: 'Acompañamiento armónico (Do3 – Do5)',
      priority: 3,
      color: '#f59e0b',
      minMidi: 48,
      maxMidi: 72,
      minAmp: 0.22,
      reduceMode: 'loudest',
    },
    {
      id: 'bass',
      name: 'Línea de Bajo (IA)',
      subtitle: 'Notas graves y bajo (La1 – Sib3)',
      priority: 4,
      color: '#ec4899',
      minMidi: 33,
      maxMidi: 58,
      minAmp: 0.2,
      reduceMode: 'lowest',
    },
  ];

  const tracks: DetectedInstrumentTrack[] = [];

  for (const cfg of layerConfigs) {
    const filtered = polyNotes.filter(
      (n) => n.pitchMidi >= cfg.minMidi && n.pitchMidi <= cfg.maxMidi && n.amplitude >= cfg.minAmp
    );
    if (filtered.length < 3) continue;

    const timed = reducePolyNotesToVoice(filtered, estimatedBpm, cfg.reduceMode);
    if (timed.length < 3) continue;

    const capped = timed.slice(0, 260);
    const midis = capped.map((t) => t.midi);
    const pitchRangeLabel = `${getMidiLabel(Math.min(...midis), notationStyle, true)} – ${getMidiLabel(
      Math.max(...midis),
      notationStyle,
      true
    )}`;

    const built = buildScoreFromTimedNotes(capped, estimatedBpm, disabledMidis, autoTranspose);
    const avgAmp =
      filtered.reduce((s, n) => s + n.amplitude, 0) / Math.max(1, filtered.length);
    const clarityPercent = Math.min(99, Math.max(68, Math.round(62 + avgAmp * 42)));

    // Avoid near-duplicate tracks on pure solo voice/instrument recordings
    const isDuplicate = tracks.some((prev) => {
      if (Math.abs(prev.timedNotes.length - capped.length) > Math.max(4, capped.length * 0.25)) {
        return false;
      }
      const n = Math.min(prev.timedNotes.length, capped.length, 24);
      let same = 0;
      for (let k = 0; k < n; k++) {
        if (prev.timedNotes[k].midi === capped[k].midi) same++;
      }
      return n > 0 && same / n > 0.88;
    });
    if (isDuplicate) continue;

    tracks.push({
      id: cfg.id,
      name: cfg.name,
      subtitle: cfg.subtitle,
      priority: cfg.priority,
      color: cfg.color,
      timedNotes: capped,
      previewNotes: built.notes,
      noteCount: capped.length,
      clarityPercent,
      playablePercent: built.playablePercent,
      recommended: false,
      pitchRangeLabel,
      appliedTranspose: built.appliedTranspose,
    });
  }

  if (tracks.length > 0) {
    const main = tracks.find((t) => t.id === 'melody_top') ?? tracks[0];
    main.recommended = true;
  }

  options.onProgress?.(100, `¡IA lista! Tonalidad detectada: ${keyEstimate.label}`);

  return {
    tracks,
    estimatedBpm,
    detectedKey: keyEstimate.label,
    durationSec: audioBuffer.duration,
    analyzedStartSec,
    analyzedEndSec,
    waveform,
    percussionFilteredPercent: 0,
    isStereo: audioBuffer.numberOfChannels > 1,
  };
}
