import {
  findBestTransposition,
  getMidiLabel,
  MAX_OCARINA_MIDI,
  MIN_OCARINA_MIDI,
} from './ocarinaData';
import { createNoteId } from './scoreParser';
import {
  computeLayerSalienceMatrix,
  detectMusicalKey,
  estimateBpmFromSpectrogram,
  Radix2FFT,
  separateHarmonicSpectrogram,
  viterbiTrackMelody,
} from './spectralDsp';
import type {
  DetectedInstrumentTrack,
  InstrumentLayerKind,
  NotationStyle,
  ScoreNote,
  TimedNote,
} from '../types';

export interface AudioAnalysisOptions {
  engine?: 'ai' | 'dsp';     // 'ai' = Spotify Basic Pitch neural net (default), 'dsp' = fast FFT
  minNoteMs?: number;        // default 130ms
  sensitivity?: number;      // 0.1 to 1.0 (default 0.6)
  startSec?: number;         // default 0
  maxDurationSec?: number;   // default 90s
  disabledMidis?: number[];
  autoTranspose?: boolean;
  notationStyle?: NotationStyle;
  onProgress?: (percent: number, stage: string) => void;
}

export interface MultiTrackAnalysisResult {
  tracks: DetectedInstrumentTrack[];
  estimatedBpm: number;
  detectedKey: string;
  durationSec: number;
  analyzedStartSec: number;
  analyzedEndSec: number;
  waveform: number[];
  percussionFilteredPercent: number;
  isStereo: boolean;
}

function computeRms(buf: Float32Array): number {
  let acc = 0;
  for (let i = 0; i < buf.length; i++) acc += buf[i] * buf[i];
  return Math.sqrt(acc / Math.max(1, buf.length));
}

function downsampleArray(
  input: Float32Array,
  origRate: number,
  targetRate: number
): { samples: Float32Array; sampleRate: number } {
  if (origRate <= targetRate * 1.1) {
    return { samples: input, sampleRate: origRate };
  }
  const ratio = origRate / targetRate;
  const outLen = Math.floor(input.length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let acc = 0;
    const count = Math.max(1, end - start);
    for (let j = start; j < end; j++) acc += input[j];
    out[i] = acc / count;
  }
  return { samples: out, sampleRate: origRate / ratio };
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

function quantizeDurationBeats(beats: number): number {
  const grid = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];
  let best = 0.5;
  let bestDist = Infinity;
  for (const g of grid) {
    const d = Math.abs(beats - g);
    if (d < bestDist) {
      bestDist = d;
      best = g;
    }
  }
  return best;
}

interface SpectralLayerSpec {
  id: InstrumentLayerKind;
  name: string;
  subtitle: string;
  priority: number;
  color: string;
  minMidi: number;
  maxMidi: number;
  numHarmonics: number;
  skylineTopVoice?: boolean;
  source: 'full_harmonic' | 'center_vocal' | 'stereo_side' | 'mid_bass';
}

const SPECTRAL_LAYERS: SpectralLayerSpec[] = [
  {
    id: 'melody_top',
    name: 'Melodía Principal (Mano Derecha / Lead)',
    subtitle: 'Voz melódica superior (Sol4 – Do7) • Ideal para piano, synth, flauta y ocarina',
    priority: 1,
    color: '#6366f1',
    minMidi: 67, // G4 (392 Hz)
    maxMidi: 96, // C7 (2093 Hz)
    numHarmonics: 4,
    skylineTopVoice: true,
    source: 'full_harmonic',
  },
  {
    id: 'vocal_lead',
    name: 'Voz Central / Registro Medio',
    subtitle: 'Aislamiento central (Sol3 – Sol#5) • Voz cantante masculina o lead medio',
    priority: 2,
    color: '#14b8a6',
    minMidi: 55, // G3 (196 Hz)
    maxMidi: 80, // G#5 (830 Hz)
    numHarmonics: 5,
    source: 'center_vocal',
  },
  {
    id: 'accompaniment',
    name: 'Acordes / Mano Izquierda / Guitarras',
    subtitle: 'Registro armónico (Do3 – Do5) • Acordes de piano, arpegios o guitarras',
    priority: 3,
    color: '#f59e0b',
    minMidi: 48, // C3 (130.8 Hz)
    maxMidi: 72, // C5 (523.2 Hz)
    numHarmonics: 5,
    source: 'stereo_side',
  },
  {
    id: 'bass',
    name: 'Línea de Bajo',
    subtitle: 'Registro grave (La1 – Sib3) • Bajo eléctrico, cello o notas graves del piano',
    priority: 4,
    color: '#ec4899',
    minMidi: 33, // A1 (55 Hz)
    maxMidi: 58, // Bb3 (233 Hz)
    numHarmonics: 4,
    source: 'mid_bass',
  },
];

/**
 * Converts a TimedNote timeline into clean, rhythm-accurate monophonic ScoreNote[]
 * using true Inter-Onset Intervals (IOI) so notes NEVER stack or stretch out of tempo,
 * and applying contour-preserving global transposition (no destructive octave folding!).
 */
export function buildScoreFromTimedNotes(
  timedNotes: TimedNote[],
  bpm: number,
  disabledMidis: number[],
  autoTranspose: boolean
): {
  notes: ScoreNote[];
  appliedTranspose: number;
  playablePercent: number;
} {
  if (timedNotes.length === 0) {
    return { notes: [], appliedTranspose: 0, playablePercent: 100 };
  }

  const beatSec = 60 / Math.max(40, bpm);
  const sorted = [...timedNotes].sort((a, b) => a.startSec - b.startSec);

  let rawNotes: ScoreNote[] = [];
  let beatAcc = 0;
  let measureCount = 0;

  const pushNote = (midi: number | null, durBeats: number) => {
    const qDur = quantizeDurationBeats(durBeats);
    const item: ScoreNote = {
      id: createNoteId('trk'),
      midi,
      duration: qDur,
    };
    beatAcc += qDur;
    if (beatAcc >= 3.99) {
      item.measureEnd = true;
      beatAcc = 0;
      measureCount++;
      if (measureCount % 4 === 0) {
        item.lineBreakAfter = true;
      }
    }
    rawNotes.push(item);
  };

  for (let i = 0; i < sorted.length; i++) {
    const curr = sorted[i];
    const next = sorted[i + 1];

    if (next) {
      const ioiSec = Math.max(0.05, next.startSec - curr.startSec);
      const silenceGapSec = next.startSec - curr.endSec;

      if (silenceGapSec >= beatSec * 0.48) {
        // Real pause between phrases: note plays its own duration, followed by rest
        const noteDurSec = Math.max(0.08, curr.endSec - curr.startSec);
        pushNote(curr.midi, noteDurSec / beatSec);
        pushNote(null, Math.min(4, silenceGapSec / beatSec));
      } else {
        // Connected/legato melody: note duration equals exact Inter-Onset Interval to next note!
        pushNote(curr.midi, ioiSec / beatSec);
      }
    } else {
      const noteDurSec = Math.max(0.12, curr.endSec - curr.startSec);
      pushNote(curr.midi, noteDurSec / beatSec);
    }

    if (rawNotes.length >= 260) break;
  }

  let appliedTranspose = 0;
  if (autoTranspose && rawNotes.some((n) => n.midi !== null)) {
    const pitched = rawNotes
      .filter((n) => n.midi !== null)
      .map((n) => n.midi as number)
      .sort((a, b) => a - b);
    const medianMidi = pitched[Math.floor(pitched.length / 2)];

    // First align overall octave near C5..C6 (MIDI 78) — especially helpful for bass/accompaniment layers
    let octaveShift = 0;
    while (medianMidi + octaveShift < 73) octaveShift += 12;
    while (medianMidi + octaveShift > 83) octaveShift -= 12;

    const shiftedBase = rawNotes.map((n) =>
      n.midi !== null ? { ...n, midi: n.midi + octaveShift } : n
    );
    // Only shift away from original key (after octave alignment) if <95% of notes are playable
    // (i.e., out of 12H range or hitting user-disabled fingerings). That way the melody stays in
    // the exact recognizable key of the YouTube/MP3 song whenever possible!
    const disabledSetCheck = new Set(disabledMidis);
    const basePlayableCount = shiftedBase.filter(
      (n) =>
        n.midi !== null &&
        n.midi >= MIN_OCARINA_MIDI &&
        n.midi <= MAX_OCARINA_MIDI &&
        !disabledSetCheck.has(n.midi)
    ).length;
    const basePlayableRatio = basePlayableCount / Math.max(1, pitched.length);

    let semitoneShift = 0;
    if (basePlayableRatio < 0.95) {
      const best = findBestTransposition(shiftedBase, disabledMidis, 0);
      semitoneShift = best.semitones;
    }
    appliedTranspose = octaveShift + semitoneShift;

    rawNotes = shiftedBase.map((n) => {
      if (n.midi === null) return n;
      return { ...n, midi: n.midi + semitoneShift };
    });
  }

  const disabledSet = new Set(disabledMidis);
  const pitchedAfter = rawNotes.filter((n) => n.midi !== null);
  const playableAfter = pitchedAfter.filter(
    (n) =>
      (n.midi as number) >= MIN_OCARINA_MIDI &&
      (n.midi as number) <= MAX_OCARINA_MIDI &&
      !disabledSet.has(n.midi as number)
  );
  const playablePercent =
    pitchedAfter.length > 0 ? Math.round((playableAfter.length / pitchedAfter.length) * 100) : 100;

  return { notes: rawNotes, appliedTranspose, playablePercent };
}

/**
 * Merges 1 or more user-selected instrument tracks onto a single playable monophonic
 * timeline for the 12-hole ocarina using true time windows (seconds).
 */
export function mergeSelectedTracks(
  selectedTracks: DetectedInstrumentTrack[],
  bpm: number,
  disabledMidis: number[],
  autoTranspose: boolean
): {
  notes: ScoreNote[];
  appliedTranspose: number;
  playablePercent: number;
} {
  if (selectedTracks.length === 0) {
    return { notes: [], appliedTranspose: 0, playablePercent: 100 };
  }

  if (selectedTracks.length === 1) {
    return buildScoreFromTimedNotes(selectedTracks[0].timedNotes, bpm, disabledMidis, autoTranspose);
  }

  const ordered = [...selectedTracks].sort((a, b) => a.priority - b.priority);
  const primaryMidis = ordered[0].timedNotes.map((t) => t.midi).sort((a, b) => a - b);
  const primaryMedian =
    primaryMidis.length > 0 ? primaryMidis[Math.floor(primaryMidis.length / 2)] : 76;

  // Build non-overlapping chronological timeline in seconds (primary track wins overlaps)
  const merged: TimedNote[] = [];

  for (const track of ordered) {
    const midis = track.timedNotes.map((t) => t.midi).sort((a, b) => a - b);
    const med = midis.length > 0 ? midis[Math.floor(midis.length / 2)] : primaryMedian;
    let octShift = 0;
    while (med + octShift < primaryMedian - 7) octShift += 12;
    while (med + octShift > primaryMedian + 7) octShift -= 12;

    for (const note of track.timedNotes) {
      // Check if an already-placed higher-priority note overlaps this note's onset
      const blocked = merged.some(
        (existing) => note.startSec >= existing.startSec - 0.04 && note.startSec < existing.endSec - 0.04
      );
      if (blocked) continue;

      // Trim endSec if a higher-priority note begins during this note
      let trimmedEnd = note.endSec;
      for (const existing of merged) {
        if (existing.startSec > note.startSec && existing.startSec < trimmedEnd) {
          trimmedEnd = existing.startSec;
        }
      }
      if (trimmedEnd - note.startSec < 0.09) continue;

      merged.push({
        startSec: note.startSec,
        endSec: trimmedEnd,
        startBeat: note.startBeat,
        durationBeats: note.durationBeats,
        midi: note.midi + octShift,
      });
    }
  }

  return buildScoreFromTimedNotes(merged, bpm, disabledMidis, autoTranspose);
}

/**
 * Polyphonic FFT + HPSS + Skyline Top-Voice Melody + Stereo Mid/Side Separation
 * + Key Detection + Viterbi Melody Tracking + Onset Re-Attack Splitting.
 */
export async function analyzeRawPcmMultiTrack(
  leftChannel: Float32Array,
  rightChannel: Float32Array | null,
  origSampleRate: number,
  options: AudioAnalysisOptions = {}
): Promise<MultiTrackAnalysisResult> {
  const minNoteMs = options.minNoteMs ?? 155;
  const sensitivity = options.sensitivity ?? 0.6;
  const totalDurationSec = leftChannel.length / origSampleRate;
  const startSec = Math.max(0, Math.min(totalDurationSec - 1, options.startSec ?? 0));
  const maxDurationSec = options.maxDurationSec ?? 90;
  const endSec = Math.min(totalDurationSec, startSec + maxDurationSec);

  const disabledMidis = options.disabledMidis ?? [];
  const autoTranspose = options.autoTranspose ?? true;
  const notationStyle = options.notationStyle ?? 'solfege';

  const startSample = Math.floor(startSec * origSampleRate);
  const endSample = Math.min(leftChannel.length, Math.floor(endSec * origSampleRate));
  const sliceLen = Math.max(0, endSample - startSample);
  const isStereo = rightChannel !== null && rightChannel.length >= endSample;

  const midRaw = new Float32Array(sliceLen);
  const sideRaw = new Float32Array(sliceLen);
  if (isStereo && rightChannel) {
    for (let i = 0; i < sliceLen; i++) {
      const l = leftChannel[startSample + i];
      const r = rightChannel[startSample + i];
      midRaw[i] = 0.5 * (l + r);
      sideRaw[i] = 0.5 * (l - r);
    }
  } else {
    midRaw.set(leftChannel.subarray(startSample, endSample));
  }

  const dsMid = downsampleArray(midRaw, origSampleRate, 22050);
  const dsSide = isStereo
    ? downsampleArray(sideRaw, origSampleRate, 22050)
    : { samples: new Float32Array(dsMid.samples.length), sampleRate: dsMid.sampleRate };

  const sampleRate = dsMid.sampleRate;
  const waveform = buildWaveform(dsMid.samples, 100);
  const midRms = computeRms(dsMid.samples);
  const sideRms = computeRms(dsSide.samples);
  const hasRealStereo = isStereo && midRms > 0.001 && sideRms / midRms > 0.08;

  // Step 1: Shared high-resolution STFT spectrogram (FFT 4096, hop 512)
  options.onProgress?.(22, 'Calculando espectrograma FFT de alta resolución...');
  const fftSize = 4096;
  const hopSize = 512;
  const hopSec = hopSize / sampleRate;
  const hopMs = hopSec * 1000;
  const maxBin = Math.min(fftSize >> 1, Math.ceil(4200 / (sampleRate / fftSize)) + 2);
  const numFrames = Math.max(0, Math.floor((dsMid.samples.length - fftSize) / hopSize));

  const fft = new Radix2FFT(fftSize);
  const midMag: Float32Array[] = new Array(numFrames);
  const sideMag: Float32Array[] = new Array(numFrames);

  for (let t = 0; t < numFrames; t++) {
    const offset = t * hopSize;
    const mOut = new Float32Array(maxBin);
    fft.computeMagnitude(dsMid.samples, offset, maxBin, mOut);
    midMag[t] = mOut;

    if (hasRealStereo) {
      const sOut = new Float32Array(maxBin);
      fft.computeMagnitude(dsSide.samples, offset, maxBin, sOut);
      sideMag[t] = sOut;
    } else {
      sideMag[t] = new Float32Array(maxBin);
    }

    if (t % 300 === 0) {
      const pct = 22 + Math.round((t / Math.max(1, numFrames)) * 20);
      options.onProgress?.(pct, 'Calculando espectrograma FFT...');
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  const estimatedBpm = estimateBpmFromSpectrogram(midMag, hopSec);
  const beatSec = 60 / estimatedBpm;

  // Step 2: Harmonic-Percussive Source Separation (HPSS)
  options.onProgress?.(46, 'Filtrando percusión y separando armónicos (HPSS)...');
  await new Promise((r) => setTimeout(r, 0));

  const midHpss = separateHarmonicSpectrogram(midMag, maxBin);
  const sideHpss = hasRealStereo
    ? separateHarmonicSpectrogram(sideMag, maxBin)
    : { harmonic: sideMag, percussiveRatio: 0 };

  const percussionFilteredPercent = Math.min(95, Math.round(midHpss.percussiveRatio * 100));

  // Step 3: Isolated source spectrograms
  options.onProgress?.(60, 'Separando melodía superior, voz central, acordes y bajo...');
  await new Promise((r) => setTimeout(r, 0));

  const centerVocalMag: Float32Array[] = new Array(numFrames);
  const fullHarmonicMag: Float32Array[] = new Array(numFrames);

  for (let t = 0; t < numFrames; t++) {
    const mh = midHpss.harmonic[t];
    const sh = sideHpss.harmonic[t];
    const cv = new Float32Array(maxBin);
    const fh = new Float32Array(maxBin);

    for (let k = 0; k < maxBin; k++) {
      const v = hasRealStereo ? mh[k] - sh[k] * 0.85 : mh[k];
      cv[k] = v > 0 ? v : 0;
      fh[k] = mh[k] + sh[k] * 0.65;
    }
    centerVocalMag[t] = cv;
    fullHarmonicMag[t] = fh;
  }

  // Step 4: Global Musical Key detection
  options.onProgress?.(68, 'Detectando tonalidad y escala musical...');
  const keyProbe = computeLayerSalienceMatrix(
    fullHarmonicMag,
    sampleRate,
    fftSize,
    40,
    88,
    { numHarmonics: 5 }
  );
  const keyEstimate = detectMusicalKey(keyProbe.globalChroma);

  // Step 5: Track each musical layer
  const tracks: DetectedInstrumentTrack[] = [];
  const minFrames = Math.max(3, Math.round(minNoteMs / hopMs));

  for (let idx = 0; idx < SPECTRAL_LAYERS.length; idx++) {
    const spec = SPECTRAL_LAYERS[idx];
    options.onProgress?.(72 + idx * 6, `Extrayendo tonos: ${spec.name}...`);
    await new Promise((r) => setTimeout(r, 0));

    const sourceFrames =
      spec.source === 'full_harmonic'
        ? fullHarmonicMag
        : spec.source === 'center_vocal'
          ? centerVocalMag
          : spec.source === 'stereo_side'
            ? hasRealStereo
              ? sideHpss.harmonic
              : midHpss.harmonic
            : midHpss.harmonic;

    const { salience, frameMaxSalience, frameOnsetFlux } = computeLayerSalienceMatrix(
      sourceFrames,
      sampleRate,
      fftSize,
      spec.minMidi,
      spec.maxMidi,
      {
        numHarmonics: spec.numHarmonics,
        scaleWeights: keyEstimate.scaleWeights,
        skylineTopVoice: spec.skylineTopVoice,
      }
    );

    const { midis, confidences } = viterbiTrackMelody(
      salience,
      frameMaxSalience,
      spec.minMidi,
      spec.maxMidi,
      sensitivity,
      Boolean(spec.skylineTopVoice)
    );

    // Compute adaptive onset threshold for splitting repeated piano/plucked notes cleanly
    const sortedFlux = Float32Array.from(frameOnsetFlux).sort();
    const fluxThreshold = (sortedFlux[Math.floor(sortedFlux.length * 0.88)] || 0.01) * 1.15;

    const timedNotes: TimedNote[] = [];
    let curMidi: number | null = midis[0] ?? null;
    let curStart = 0;
    let curFrames = 1;
    let confSum = confidences[0] ?? 0;
    let totalConfSum = 0;
    let totalConfCount = 0;

    const flush = (endFrame: number) => {
      if (curMidi !== null && curFrames >= minFrames) {
        const sSec = curStart * hopSec;
        const eSec = endFrame * hopSec;
        timedNotes.push({
          startSec: sSec,
          endSec: eSec,
          startBeat: Math.round((sSec / beatSec) * 4) / 4,
          durationBeats: quantizeDurationBeats((eSec - sSec) / beatSec),
          midi: curMidi,
        });
        totalConfSum += confSum / curFrames;
        totalConfCount++;
      }
    };

    for (let t = 1; t < numFrames; t++) {
      const m = midis[t];
      // Split repeated identical notes ONLY when THIS EXACT NOTE's own pitch salience dips
      // and rises sharply (prevents left-hand chords from chopping a sustained right-hand note!)
      let isReAttack = false;
      if (
        m !== null &&
        m === curMidi &&
        curFrames >= Math.max(minFrames + 3, Math.round(240 / hopMs)) &&
        t >= 3
      ) {
        const nIdx = m - spec.minMidi;
        const sPrev2 = salience[t - 2][nIdx];
        const sPrev1 = salience[t - 1][nIdx];
        const sCurr = salience[t][nIdx];
        const dipMin = Math.min(sPrev2, sPrev1);
        isReAttack =
          dipMin > 1e-6 &&
          sCurr > dipMin * 1.75 &&
          frameOnsetFlux[t] > fluxThreshold;
      }

      if (m === curMidi && !isReAttack) {
        curFrames++;
        confSum += confidences[t];
      } else {
        flush(t);
        curMidi = m;
        curStart = t;
        curFrames = 1;
        confSum = confidences[t];
      }
    }
    flush(numFrames);

    if (timedNotes.length < 3) continue;

    // Clean brief phantom spikes/dips (both downward left-hand arpeggio dips AND upward overtone blips):
    // If a very brief note (< 0.28s) jumps >= 4 semitones away from BOTH neighbors and immediately returns
    // to the same/nearby melodic register, absorb it into the previous sustained note!
    let cleanedNotes = timedNotes;
    if (spec.skylineTopVoice && timedNotes.length >= 3) {
      const filtered: TimedNote[] = [timedNotes[0]];
      for (let i = 1; i < timedNotes.length - 1; i++) {
        const prev = filtered[filtered.length - 1];
        const curr = timedNotes[i];
        const next = timedNotes[i + 1];
        const currDur = curr.endSec - curr.startSec;

        const isDownDip =
          currDur < 0.34 && prev.midi - curr.midi >= 6 && next.midi - curr.midi >= 6;
        const isUpOvertoneSpike =
          currDur < 0.28 && curr.midi - prev.midi >= 5 && curr.midi - next.midi >= 5;
        const isBriefOutlierReturn =
          currDur < 0.22 &&
          Math.abs(prev.midi - next.midi) <= 2 &&
          Math.abs(curr.midi - prev.midi) >= 4;

        if (isDownDip || isUpOvertoneSpike || isBriefOutlierReturn) {
          prev.endSec = Math.max(prev.endSec, curr.endSec);
          continue;
        }
        // Merge consecutive identical notes if gap is tiny (< 80ms) after absorbing a phantom glitch
        if (prev.midi === curr.midi && curr.startSec - prev.endSec < 0.08) {
          prev.endSec = Math.max(prev.endSec, curr.endSec);
          continue;
        }
        filtered.push(curr);
      }
      const last = timedNotes[timedNotes.length - 1];
      const prevFinal = filtered[filtered.length - 1];
      if (prevFinal.midi === last.midi && last.startSec - prevFinal.endSec < 0.08) {
        prevFinal.endSec = Math.max(prevFinal.endSec, last.endSec);
      } else {
        filtered.push(last);
      }
      cleanedNotes = filtered;
    }

    const cappedNotes = cleanedNotes.slice(0, 260);
    const minM = Math.min(...cappedNotes.map((n) => n.midi));
    const maxM = Math.max(...cappedNotes.map((n) => n.midi));
    const pitchRangeLabel = `${getMidiLabel(minM, notationStyle, true)} – ${getMidiLabel(
      maxM,
      notationStyle,
      true
    )}`;

    const built = buildScoreFromTimedNotes(cappedNotes, estimatedBpm, disabledMidis, autoTranspose);
    const clarityPercent = Math.min(
      99,
      Math.max(40, Math.round((totalConfCount > 0 ? totalConfSum / totalConfCount : 0.65) * 100))
    );

    // Avoid adding duplicate layers
    const isDuplicate = tracks.some((prev) => {
      if (Math.abs(prev.timedNotes.length - cappedNotes.length) > Math.max(4, cappedNotes.length * 0.25)) {
        return false;
      }
      const n = Math.min(prev.timedNotes.length, cappedNotes.length, 24);
      let same = 0;
      for (let k = 0; k < n; k++) {
        if (prev.timedNotes[k].midi === cappedNotes[k].midi) same++;
      }
      return n > 0 && same / n > 0.88;
    });
    if (isDuplicate) continue;

    tracks.push({
      id: spec.id,
      name: spec.name,
      subtitle:
        spec.id === 'accompaniment' && !hasRealStereo
          ? 'Registro armónico (Do3 – Do5) • Acordes de piano, arpegios o guitarras'
          : spec.subtitle,
      priority: spec.priority,
      color: spec.color,
      timedNotes: cappedNotes,
      previewNotes: built.notes,
      noteCount: cappedNotes.length,
      clarityPercent,
      playablePercent: built.playablePercent,
      recommended: false,
      pitchRangeLabel,
      appliedTranspose: built.appliedTranspose,
    });
  }

  // Always prefer Melody Top (Right-hand / Lead) as the recommended ocarina melody!
  if (tracks.length > 0) {
    const melodyTop = tracks.find((t) => t.id === 'melody_top');
    if (melodyTop) {
      melodyTop.recommended = true;
    } else {
      tracks[0].recommended = true;
    }
  }

  options.onProgress?.(100, `¡Listo! Tonalidad detectada: ${keyEstimate.label}`);

  return {
    tracks,
    estimatedBpm,
    detectedKey: keyEstimate.label,
    durationSec: totalDurationSec,
    analyzedStartSec: startSec,
    analyzedEndSec: endSec,
    waveform,
    percussionFilteredPercent,
    isStereo: hasRealStereo,
  };
}

export async function analyzeAudioArrayBuffer(
  arrayBuffer: ArrayBuffer,
  options: AudioAnalysisOptions = {}
): Promise<MultiTrackAnalysisResult> {
  options.onProgress?.(8, 'Decodificando audio en memoria (sin guardar archivos)...');
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  let audioBuffer: AudioBuffer;
  try {
    audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
  } finally {
    await ctx.close();
  }

  const engine = options.engine ?? 'ai';
  if (engine === 'ai') {
    try {
      const { analyzeWithBasicPitchAI } = await import('./basicPitchEngine');
      return await analyzeWithBasicPitchAI(audioBuffer, options);
    } catch (err) {
      console.warn('Basic Pitch AI fallback to FFT DSP:', err);
      options.onProgress?.(16, 'Cambiando a motor espectral FFT...');
    }
  }

  options.onProgress?.(16, 'Preparando canales estéreo y forma de onda...');
  const left = audioBuffer.getChannelData(0);
  const right = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : null;

  return analyzeRawPcmMultiTrack(left, right, audioBuffer.sampleRate, options);
}

export async function analyzeAudioFile(
  file: File,
  options: AudioAnalysisOptions = {}
): Promise<MultiTrackAnalysisResult> {
  const arrayBuffer = await file.arrayBuffer();
  return analyzeAudioArrayBuffer(arrayBuffer, options);
}
