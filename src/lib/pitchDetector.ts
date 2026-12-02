import { frequencyToMidiFloat } from './ocarinaData';

export interface PitchResult {
  frequency: number;
  midiFloat: number;
  midi: number;
  cents: number; // -50 to +50 relative to nearest semitone
  clarity: number; // 0 to 1
  rms: number;
}

/**
 * YIN fundamental frequency estimator with parabolic interpolation.
 * Ideal for monophonic wind instruments (ocarina, flute, voice) and melody extraction.
 */
export function detectPitchYIN(
  buffer: Float32Array,
  sampleRate: number,
  options?: {
    minFreq?: number;
    maxFreq?: number;
    threshold?: number;
    minRms?: number;
  }
): PitchResult | null {
  const minFreq = options?.minFreq ?? 130; // ~C3
  const maxFreq = options?.maxFreq ?? 1850; // ~Bb6 (covers full 12-hole Alto C A4-F6 + harmonics headroom)
  const threshold = options?.threshold ?? 0.16;
  const minRms = options?.minRms ?? 0.012;

  const size = buffer.length;
  let sumSq = 0;
  for (let i = 0; i < size; i++) {
    const v = buffer[i];
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / size);
  if (rms < minRms) return null;

  const halfSize = Math.floor(size / 2);
  const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));
  const maxTau = Math.min(halfSize - 1, Math.ceil(sampleRate / minFreq));
  if (maxTau <= minTau) return null;

  // Step 1 & 2: Difference function + Cumulative Mean Normalized Difference (CMNDF)
  const yin = new Float32Array(maxTau + 1);
  yin[0] = 1;
  let runningSum = 0;

  for (let tau = 1; tau <= maxTau; tau++) {
    let diffSum = 0;
    for (let i = 0; i < halfSize; i++) {
      const delta = buffer[i] - buffer[i + tau];
      diffSum += delta * delta;
    }
    runningSum += diffSum;
    yin[tau] = runningSum > 0 ? (diffSum * tau) / runningSum : 1;
  }

  // Step 3: Absolute threshold — pick first dip below threshold
  let tauEstimate = -1;
  for (let tau = minTau; tau <= maxTau; tau++) {
    if (yin[tau] < threshold) {
      while (tau + 1 <= maxTau && yin[tau + 1] < yin[tau]) {
        tau++;
      }
      tauEstimate = tau;
      break;
    }
  }

  // Fallback to best global minimum if reasonably periodic
  if (tauEstimate === -1) {
    let bestVal = 1;
    for (let tau = minTau; tau <= maxTau; tau++) {
      if (yin[tau] < bestVal) {
        bestVal = yin[tau];
        tauEstimate = tau;
      }
    }
    if (bestVal > Math.min(0.32, threshold * 1.8) || tauEstimate === -1) {
      return null;
    }
  }

  // Step 4: Parabolic interpolation for sub-sample precision
  let betterTau = tauEstimate;
  if (tauEstimate > 1 && tauEstimate < maxTau) {
    const s0 = yin[tauEstimate - 1];
    const s1 = yin[tauEstimate];
    const s2 = yin[tauEstimate + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-8) {
      const shift = (s2 - s0) / denom;
      if (Math.abs(shift) < 1) {
        betterTau = tauEstimate + shift;
      }
    }
  }

  const frequency = sampleRate / betterTau;
  if (!Number.isFinite(frequency) || frequency < minFreq || frequency > maxFreq) {
    return null;
  }

  const midiFloat = frequencyToMidiFloat(frequency);
  const midi = Math.round(midiFloat);
  const cents = Math.round((midiFloat - midi) * 100);
  const clarity = Math.max(0, Math.min(1, 1 - yin[tauEstimate]));

  return {
    frequency,
    midiFloat,
    midi,
    cents,
    clarity,
    rms,
  };
}

