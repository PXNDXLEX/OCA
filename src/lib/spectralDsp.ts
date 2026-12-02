import { midiToFrequency } from './ocarinaData';

const TWO_PI = Math.PI * 2;

export class Radix2FFT {
  public readonly size: number;
  private readonly bitRev: Uint32Array;
  private readonly cosTable: Float32Array;
  private readonly sinTable: Float32Array;
  private readonly window: Float32Array;
  private readonly re: Float32Array;
  private readonly im: Float32Array;

  constructor(size: number) {
    this.size = size;
    const bits = Math.round(Math.log2(size));
    if (1 << bits !== size) {
      throw new Error('FFT size must be a power of 2');
    }

    this.bitRev = new Uint32Array(size);
    for (let i = 0; i < size; i++) {
      let x = i;
      let rev = 0;
      for (let b = 0; b < bits; b++) {
        rev = (rev << 1) | (x & 1);
        x >>= 1;
      }
      this.bitRev[i] = rev;
    }

    const half = size >> 1;
    this.cosTable = new Float32Array(half);
    this.sinTable = new Float32Array(half);
    for (let i = 0; i < half; i++) {
      const angle = (-TWO_PI * i) / size;
      this.cosTable[i] = Math.cos(angle);
      this.sinTable[i] = Math.sin(angle);
    }

    this.window = new Float32Array(size);
    for (let i = 0; i < size; i++) {
      this.window[i] = 0.5 * (1 - Math.cos((TWO_PI * i) / (size - 1)));
    }

    this.re = new Float32Array(size);
    this.im = new Float32Array(size);
  }

  public computeMagnitude(
    signal: Float32Array,
    offset: number,
    maxBin: number,
    out: Float32Array
  ): void {
    const n = this.size;
    const re = this.re;
    const im = this.im;
    const bitRev = this.bitRev;
    const win = this.window;

    for (let i = 0; i < n; i++) {
      const j = bitRev[i];
      re[j] = signal[offset + i] * win[i];
      im[j] = 0;
    }

    const cosT = this.cosTable;
    const sinT = this.sinTable;

    for (let step = 2; step <= n; step <<= 1) {
      const halfStep = step >> 1;
      const tableStep = n / step;
      for (let i = 0; i < n; i += step) {
        let k = 0;
        for (let j = i; j < i + halfStep; j++) {
          const l = j + halfStep;
          const wr = cosT[k];
          const wi = sinT[k];
          const tr = wr * re[l] - wi * im[l];
          const ti = wr * im[l] + wi * re[l];
          re[l] = re[j] - tr;
          im[l] = im[j] - ti;
          re[j] += tr;
          im[j] += ti;
          k += tableStep;
        }
      }
    }

    const scale = 2 / n;
    for (let b = 0; b < maxBin; b++) {
      out[b] = Math.hypot(re[b], im[b]) * scale;
    }
  }
}

function fastMedianSmall(arr: Float32Array, count: number): number {
  for (let i = 1; i < count; i++) {
    const key = arr[i];
    let j = i - 1;
    while (j >= 0 && arr[j] > key) {
      arr[j + 1] = arr[j];
      j--;
    }
    arr[j + 1] = key;
  }
  return arr[count >> 1];
}

/**
 * Harmonic-Percussive Source Separation (HPSS) on a magnitude spectrogram.
 */
export function separateHarmonicSpectrogram(
  magFrames: Float32Array[],
  numBins: number
): { harmonic: Float32Array[]; percussiveRatio: number } {
  const numFrames = magFrames.length;
  const harmonic: Float32Array[] = new Array(numFrames);
  for (let t = 0; t < numFrames; t++) {
    harmonic[t] = new Float32Array(numBins);
  }

  const timeRad = 4;
  const freqRad = 4;
  const scratch = new Float32Array(11);

  let totalEnergy = 0;
  let percEnergy = 0;

  const percFrames: Float32Array[] = new Array(numFrames);
  for (let t = 0; t < numFrames; t++) {
    const src = magFrames[t];
    const dst = new Float32Array(numBins);
    for (let k = 0; k < numBins; k++) {
      let c = 0;
      const k0 = Math.max(0, k - freqRad);
      const k1 = Math.min(numBins - 1, k + freqRad);
      for (let kk = k0; kk <= k1; kk++) scratch[c++] = src[kk];
      dst[k] = fastMedianSmall(scratch, c);
    }
    percFrames[t] = dst;
  }

  for (let k = 0; k < numBins; k++) {
    for (let t = 0; t < numFrames; t++) {
      let c = 0;
      const t0 = Math.max(0, t - timeRad);
      const t1 = Math.min(numFrames - 1, t + timeRad);
      for (let tt = t0; tt <= t1; tt++) scratch[c++] = magFrames[tt][k];
      const h = fastMedianSmall(scratch, c);
      const p = percFrames[t][k];
      const h2 = h * h;
      const p2 = p * p;
      const mask = h2 + p2 > 1e-12 ? h2 / (h2 + p2) : 0;
      const v = magFrames[t][k];
      harmonic[t][k] = v * mask;
      totalEnergy += v;
      percEnergy += v * (1 - mask);
    }
  }

  return {
    harmonic,
    percussiveRatio: totalEnergy > 1e-8 ? percEnergy / totalEnergy : 0,
  };
}

/**
 * Local spectral whitening: subtracts the local floor so sharp harmonic peaks stand out
 * while broadband noise/distortion collapses to 0.
 */
export function whitenSpectrum(mag: Float32Array, out: Float32Array, radius = 7): void {
  const n = mag.length;
  let sum = 0;
  let winCount = 0;
  for (let i = 0; i <= Math.min(n - 1, radius); i++) {
    sum += mag[i];
    winCount++;
  }
  for (let k = 0; k < n; k++) {
    const mean = sum / winCount;
    const peak = mag[k] - mean * 1.15;
    out[k] = peak > 0 ? peak : 0;

    const addIdx = k + radius + 1;
    if (addIdx < n) {
      sum += mag[addIdx];
      winCount++;
    }
    const remIdx = k - radius;
    if (remIdx >= 0) {
      sum -= mag[remIdx];
      winCount--;
    }
  }
}

export interface KeyEstimate {
  rootPc: number;
  mode: 'major' | 'minor';
  label: string;
  scaleWeights: Float32Array;
}

const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const MAJOR_SCALE = new Set([0, 2, 4, 5, 7, 9, 11]);
const MINOR_SCALE = new Set([0, 2, 3, 5, 7, 8, 10]);
const SOLFEGE_ROOTS = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
const AMERICAN_ROOTS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function pearsonCorr(a: Float32Array, b: number[], shift: number): number {
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < 12; i++) {
    meanA += a[i];
    meanB += b[i];
  }
  meanA /= 12;
  meanB /= 12;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < 12; i++) {
    const da = a[(i + shift) % 12] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const den = Math.sqrt(denA * denB);
  return den > 1e-8 ? num / den : 0;
}

export function detectMusicalKey(chroma: Float32Array): KeyEstimate {
  let bestRoot = 0;
  let bestMode: 'major' | 'minor' = 'major';
  let bestCorr = -Infinity;

  for (let r = 0; r < 12; r++) {
    const cMaj = pearsonCorr(chroma, MAJOR_PROFILE, r);
    if (cMaj > bestCorr) {
      bestCorr = cMaj;
      bestRoot = r;
      bestMode = 'major';
    }
    const cMin = pearsonCorr(chroma, MINOR_PROFILE, r);
    if (cMin > bestCorr) {
      bestCorr = cMin;
      bestRoot = r;
      bestMode = 'minor';
    }
  }

  const scaleSet = bestMode === 'major' ? MAJOR_SCALE : MINOR_SCALE;
  const scaleWeights = new Float32Array(12);
  for (let pc = 0; pc < 12; pc++) {
    const rel = (pc - bestRoot + 12) % 12;
    if (rel === 0 || rel === 7) {
      scaleWeights[pc] = 1.18;
    } else if (scaleSet.has(rel)) {
      scaleWeights[pc] = 1.12;
    } else {
      scaleWeights[pc] = 0.92;
    }
  }

  const modeEs = bestMode === 'major' ? 'Mayor' : 'menor';
  const modeEn = bestMode === 'major' ? '' : 'm';
  const label = `${SOLFEGE_ROOTS[bestRoot]} ${modeEs} (${AMERICAN_ROOTS[bestRoot]}${modeEn})`;

  return { rootPc: bestRoot, mode: bestMode, label, scaleWeights };
}

export interface SalienceOptions {
  numHarmonics?: number;
  scaleWeights?: Float32Array;
  /**
   * When true, computes a Skyline / Top-Voice salience matrix:
   * - Applies logarithmic compression so loud bass/left-hand chords don't crush delicate right-hand melodies
   * - Favors the upper melodic register (C5..D6) over low accompaniment (G4..B4)
   * - Penalizes notes that are merely weak 2nd/3rd harmonics of a stronger active lower chord note
   */
  skylineTopVoice?: boolean;
}

export function computeLayerSalienceMatrix(
  frames: Float32Array[],
  sampleRate: number,
  fftSize: number,
  minMidi: number,
  maxMidi: number,
  options: SalienceOptions = {}
): {
  salience: Float32Array[];
  frameMaxSalience: Float32Array;
  frameOnsetFlux: Float32Array;
  globalChroma: Float32Array;
} {
  const numHarmonics = options.numHarmonics ?? 5;
  const scaleWeights = options.scaleWeights;
  const skylineTopVoice = options.skylineTopVoice ?? false;

  const numFrames = frames.length;
  const numBins = frames[0]?.length ?? 0;
  const binHz = sampleRate / fftSize;
  const numNotes = maxMidi - minMidi + 1;

  // Precompute harmonic bin lookup table
  const harmonicBins = new Int32Array(numNotes * numHarmonics);
  const harmonicWeights = new Float32Array(numHarmonics);
  for (let h = 0; h < numHarmonics; h++) {
    harmonicWeights[h] = Math.pow(0.72, h);
  }
  for (let n = 0; n < numNotes; n++) {
    const f0 = midiToFrequency(minMidi + n);
    for (let h = 0; h < numHarmonics; h++) {
      const bin = Math.round((f0 * (h + 1)) / binHz);
      harmonicBins[n * numHarmonics + h] = bin < numBins - 1 ? bin : -1;
    }
  }

  // Precompute fundamental bins for lower octave (2f0), twelfth (3f0), and double-octave (4f0) checks
  const lowCheckBins = new Int32Array(numNotes * 3);
  for (let n = 0; n < numNotes; n++) {
    const f0 = midiToFrequency(minMidi + n);
    const bOct = Math.round((f0 * 0.5) / binHz);
    const bTwelfth = Math.round((f0 / 3) / binHz);
    const bTwoOct = Math.round((f0 * 0.25) / binHz);
    lowCheckBins[n * 3] = bOct > 1 && bOct < numBins - 1 ? bOct : -1;
    lowCheckBins[n * 3 + 1] = bTwelfth > 1 && bTwelfth < numBins - 1 ? bTwelfth : -1;
    lowCheckBins[n * 3 + 2] = bTwoOct > 1 && bTwoOct < numBins - 1 ? bTwoOct : -1;
  }

  const whitened = new Float32Array(numBins);
  const prevWhitened = new Float32Array(numBins);
  const salience: Float32Array[] = new Array(numFrames);
  const frameMaxSalience = new Float32Array(numFrames);
  const frameOnsetFlux = new Float32Array(numFrames);
  const globalChroma = new Float32Array(12);

  const minBandBin = Math.max(2, Math.floor(midiToFrequency(minMidi) / binHz));
  const maxBandBin = Math.min(numBins - 1, Math.ceil((midiToFrequency(maxMidi) * 2.5) / binHz));

  for (let t = 0; t < numFrames; t++) {
    whitenSpectrum(frames[t], whitened, 7);

    // Band-limited positive spectral flux (pinpoints piano keystrikes & note re-attacks!)
    let flux = 0;
    if (t > 0) {
      for (let k = minBandBin; k <= maxBandBin; k++) {
        const diff = whitened[k] - prevWhitened[k];
        if (diff > 0) flux += diff;
      }
    }
    frameOnsetFlux[t] = flux;

    const row = new Float32Array(numNotes);
    let maxVal = 0;

    for (let n = 0; n < numNotes; n++) {
      const midi = minMidi + n;
      const baseIdx = n * numHarmonics;
      const b0 = harmonicBins[baseIdx];
      if (b0 <= 1) continue;

      const f0Raw = Math.max(whitened[b0 - 1], whitened[b0], whitened[b0 + 1]);
      if (f0Raw <= 1e-6) continue;

      // For Skyline top-voice melody: subtract expected overtone bleed from active lower chord/bass notes
      // (2nd harmonic = octave below, 3rd harmonic = twelfth below, 4th harmonic = 2 octaves below)
      let f0Effective = f0Raw;
      if (skylineTopVoice) {
        const bOct = lowCheckBins[n * 3];
        const bTw = lowCheckBins[n * 3 + 1];
        const bTwoOct = lowCheckBins[n * 3 + 2];
        const octMag = bOct > 1 ? Math.max(whitened[bOct - 1], whitened[bOct], whitened[bOct + 1]) : 0;
        const twMag = bTw > 1 ? Math.max(whitened[bTw - 1], whitened[bTw], whitened[bTw + 1]) : 0;
        const twoOctMag =
          bTwoOct > 1 ? Math.max(whitened[bTwoOct - 1], whitened[bTwoOct], whitened[bTwoOct + 1]) : 0;
        f0Effective = Math.max(0, f0Raw - octMag * 0.42 - twMag * 0.24 - twoOctMag * 0.18);
        if (f0Effective <= 1e-6) continue;
      }

      // Log-compressed amplitude helps delicate high melody notes compete fairly against booming left-hand bass!
      const compress = (v: number) => (skylineTopVoice ? Math.log1p(v * 65) : v);

      let score = compress(f0Effective);
      let activeHarmonics = 1;

      for (let h = 1; h < numHarmonics; h++) {
        const bh = harmonicBins[baseIdx + h];
        if (bh <= 1 || bh >= numBins - 1) break;
        const hp = Math.max(whitened[bh - 1], whitened[bh], whitened[bh + 1]);
        if (hp > f0Raw * 0.06) {
          score += compress(hp) * harmonicWeights[h];
          activeHarmonics++;
        }
      }

      if (activeHarmonics >= 2) {
        score *= 1 + Math.min(0.32, (activeHarmonics - 1) * 0.09);
      }

      // Skyline melodic register preference: gently favors right-hand/ocarina melody range (C5=72 .. D6=86)
      // over low accompaniment chords (G4=67 .. B4=71), while still allowing C#5/B4/A4 melodies when solo!
      if (skylineTopVoice) {
        if (midi >= 72 && midi <= 88) {
          // Slight rising preference so the highest active melodic voice wins in chords!
          score *= 1.15 + ((midi - 72) / 16) * 0.22;
        } else if (midi < 72) {
          // Gently attenuate low-mid chord range so left-hand piano arpeggios don't hijack the melody
          score *= 0.72 + ((midi - minMidi) / Math.max(1, 72 - minMidi)) * 0.28;
        }
      }

      if (scaleWeights) {
        score *= scaleWeights[midi % 12];
      }

      row[n] = score;
      if (score > maxVal) maxVal = score;
      globalChroma[midi % 12] += score;
    }

    // TRUE SKYLINE / TOP-VOICE BOOST:
    // Boost ONLY a genuinely strong top melody peak (salience >= 64% of frame max) by 1.55x
    // so faint upper overtones never steal the melody, while true right-hand notes stay on top!
    if (skylineTopVoice && maxVal > 1e-6) {
      let topIdx = -1;
      for (let n = numNotes - 1; n >= 0; n--) {
        if (row[n] >= maxVal * 0.64) {
          const leftVal = n > 0 ? row[n - 1] : 0;
          const rightVal = n < numNotes - 1 ? row[n + 1] : 0;
          if (row[n] >= leftVal && row[n] >= rightVal) {
            topIdx = n;
            break;
          }
        }
      }
      if (topIdx >= 0) {
        row[topIdx] *= 1.55;
        if (row[topIdx] > maxVal) maxVal = row[topIdx];
      }
    }

    salience[t] = row;
    frameMaxSalience[t] = maxVal;
    prevWhitened.set(whitened);
  }

  return { salience, frameMaxSalience, frameOnsetFlux, globalChroma };
}

/**
 * Viterbi Dynamic Programming melody contour tracker.
 */
export function viterbiTrackMelody(
  salience: Float32Array[],
  frameMaxSalience: Float32Array,
  minMidi: number,
  maxMidi: number,
  sensitivity: number,
  skylineTopVoice = false
): {
  midis: Array<number | null>;
  confidences: Float32Array;
} {
  const numFrames = salience.length;
  const numNotes = maxMidi - minMidi + 1;
  const numStates = numNotes + 1;

  if (numFrames === 0) {
    return { midis: [], confidences: new Float32Array(0) };
  }

  const sortedMax = Float32Array.from(frameMaxSalience).sort();
  const refSalience = sortedMax[Math.floor(sortedMax.length * 0.78)] || 1e-4;
  const silenceThreshold = refSalience * (0.45 - sensitivity * 0.26);

  const dpPrev = new Float32Array(numStates);
  const dpCurr = new Float32Array(numStates);
  const backptr = new Uint8Array(numFrames * numStates);

  const switchNoteBase = skylineTopVoice ? 0.42 : 0.28;
  const semitoneSlope = skylineTopVoice ? 0.055 : 0.036;
  const octavePenalty = skylineTopVoice ? 1.55 : 0.95;
  const enterFromSilence = 0.2;
  const exitToSilence = 0.22;

  const norm0 = Math.max(refSalience, 1e-6);
  dpPrev[0] = silenceThreshold / norm0;
  for (let s = 1; s < numStates; s++) {
    dpPrev[s] = salience[0][s - 1] / norm0;
  }

  for (let t = 1; t < numFrames; t++) {
    const row = salience[t];
    const localNorm = Math.max(refSalience, frameMaxSalience[t] * 0.55, 1e-6);
    const silEmission = Math.min(0.65, silenceThreshold / localNorm);

    let bestSil = dpPrev[0];
    let bestSilPrev = 0;
    for (let ps = 1; ps < numStates; ps++) {
      const cand = dpPrev[ps] - exitToSilence;
      if (cand > bestSil) {
        bestSil = cand;
        bestSilPrev = ps;
      }
    }
    dpCurr[0] = bestSil + silEmission;
    backptr[t * numStates] = bestSilPrev;

    for (let s = 1; s < numStates; s++) {
      const emit = row[s - 1] / localNorm;

      let bestScore = dpPrev[s];
      let bestPrev = s;

      const fromSil = dpPrev[0] - enterFromSilence;
      if (fromSil > bestScore) {
        bestScore = fromSil;
        bestPrev = 0;
      }

      const pMin = Math.max(1, s - 14);
      const pMax = Math.min(numStates - 1, s + 14);
      for (let ps = pMin; ps <= pMax; ps++) {
        if (ps === s) continue;
        const dist = Math.abs(s - ps);
        // In Skyline mode, strongly penalize large sudden dips (>6 semitones) so left-hand arpeggios
        // don't pull the melody line downward between right-hand melody notes!
        const bigJumpExtra =
          skylineTopVoice && dist >= 7 ? (dist - 6) * 0.11 + (s < ps ? 0.28 : 0.08) : dist > 7 ? (dist - 7) * 0.035 : 0;
        const pen =
          dist === 12
            ? octavePenalty
            : switchNoteBase + dist * semitoneSlope + bigJumpExtra;
        const cand = dpPrev[ps] - pen;
        if (cand > bestScore) {
          bestScore = cand;
          bestPrev = ps;
        }
      }

      dpCurr[s] = bestScore + emit;
      backptr[t * numStates + s] = bestPrev;
    }

    dpPrev.set(dpCurr);
  }

  let bestFinal = 0;
  let bestFinalScore = dpPrev[0];
  for (let s = 1; s < numStates; s++) {
    if (dpPrev[s] > bestFinalScore) {
      bestFinalScore = dpPrev[s];
      bestFinal = s;
    }
  }

  const midis: Array<number | null> = new Array(numFrames);
  const confidences = new Float32Array(numFrames);
  let state = bestFinal;

  for (let t = numFrames - 1; t >= 0; t--) {
    if (state === 0) {
      midis[t] = null;
      confidences[t] = 0;
    } else {
      const noteIdx = state - 1;
      midis[t] = minMidi + noteIdx;
      const maxS = frameMaxSalience[t];
      confidences[t] = maxS > 1e-6 ? Math.min(1, salience[t][noteIdx] / maxS) : 0;
    }
    state = backptr[t * numStates + state];
  }

  return { midis, confidences };
}

/**
 * Estimates song BPM using comb-harmonic autocorrelation on positive spectral flux,
 * preventing 2/3-tempo and half-tempo errors on piano ballads & rock tracks.
 */
export function estimateBpmFromSpectrogram(
  magFrames: Float32Array[],
  hopSec: number
): number {
  const numFrames = magFrames.length;
  if (numFrames < 40) return 105;

  const numBins = magFrames[0].length;
  const flux = new Float32Array(numFrames);
  for (let t = 1; t < numFrames; t++) {
    let acc = 0;
    const prev = magFrames[t - 1];
    const curr = magFrames[t];
    for (let k = 2; k < numBins; k++) {
      const diff = curr[k] - prev[k];
      if (diff > 0) acc += diff;
    }
    flux[t] = acc;
  }

  let mean = 0;
  for (let t = 0; t < numFrames; t++) mean += flux[t];
  mean /= numFrames;
  for (let t = 0; t < numFrames; t++) flux[t] = Math.max(0, flux[t] - mean);

  const autocorr = (lag: number): number => {
    if (lag < 2 || lag >= numFrames - 4) return 0;
    let c = 0;
    const lim = numFrames - lag;
    for (let t = 0; t < lim; t++) c += flux[t] * flux[t + lag];
    return c / lim;
  };

  let bestBpm = 105;
  let bestScore = -1;

  for (let bpm = 72; bpm <= 160; bpm++) {
    const lag = Math.round(60 / bpm / hopSec);
    // Comb score combines beat lag + 2x measure lag + half-beat subdivision!
    const scoreRaw =
      autocorr(lag) + 0.55 * autocorr(lag * 2) + 0.35 * autocorr(Math.round(lag / 2));
    // Natural tempo prior peaking around 108 BPM
    const prior = Math.exp(-0.5 * Math.pow((bpm - 108) / 30, 2));
    const weighted = scoreRaw * (0.65 + 0.35 * prior);
    if (weighted > bestScore) {
      bestScore = weighted;
      bestBpm = bpm;
    }
  }

  return bestBpm;
}
