import { midiToFrequency } from './ocarinaData';
import type { ScoreNote } from '../types';

/**
 * Web Audio API synthesizer calibrated to emulate a ceramic 12-hole Alto C ocarina:
 * pure Helmholtz fundamental + gentle 2nd/3rd harmonics + subtle breath chiff on attack
 * + warm vibrato on sustained notes.
 */
class OcarinaSynthesizer {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private activeStopFns: Set<() => void> = new Set();
  private playbackTimer: number | null = null;
  private isPlayingSequence = false;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (!this.noiseBuffer) {
      const len = Math.floor(this.ctx.sampleRate * 0.25);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;
    }
    return this.ctx;
  }

  public playNote(midi: number, durationSec = 0.75, volume = 0.42): () => void {
    const ctx = this.ensureContext();
    const now = ctx.currentTime;
    const freq = midiToFrequency(midi);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.exponentialRampToValueAtTime(volume, now + 0.045);
    masterGain.gain.setValueAtTime(volume * 0.92, now + Math.max(0.06, durationSec - 0.08));
    masterGain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec + 0.08);

    // Warm ceramic low-pass body filter
    const bodyFilter = ctx.createBiquadFilter();
    bodyFilter.type = 'lowpass';
    bodyFilter.frequency.setValueAtTime(Math.min(freq * 3.8, 6500), now);
    bodyFilter.Q.setValueAtTime(1.1, now);

    // Main fundamental sine wave (Helmholtz resonator dominant tone)
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);

    // Subtle 2nd harmonic (triangle, very soft)
    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2, now);
    const gain2 = ctx.createGain();
    gain2.gain.setValueAtTime(0.065, now);

    // Subtle 3rd harmonic for air presence
    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(freq * 3, now);
    const gain3 = ctx.createGain();
    gain3.gain.setValueAtTime(0.02, now);

    // Gentle natural vibrato after 0.18s
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(5.2, now);
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(0, now);
    lfoGain.gain.linearRampToValueAtTime(freq * 0.0045, now + 0.25);
    lfo.connect(lfoGain);
    lfoGain.connect(osc1.frequency);
    lfoGain.connect(osc2.frequency);

    // Breath chiff noise burst at attack
    let noiseSrc: AudioBufferSourceNode | null = null;
    if (this.noiseBuffer) {
      noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(Math.min(freq * 2.2, 4200), now);
      bp.Q.setValueAtTime(3.2, now);

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.0001, now);
      noiseGain.gain.linearRampToValueAtTime(0.06, now + 0.025);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);

      noiseSrc.connect(bp);
      bp.connect(noiseGain);
      noiseGain.connect(masterGain);
      noiseSrc.start(now);
      noiseSrc.stop(now + 0.15);
    }

    osc1.connect(bodyFilter);
    osc2.connect(gain2);
    gain2.connect(bodyFilter);
    osc3.connect(gain3);
    gain3.connect(bodyFilter);
    bodyFilter.connect(masterGain);
    masterGain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc3.start(now);
    lfo.start(now);

    const stopAt = now + durationSec + 0.1;
    osc1.stop(stopAt);
    osc2.stop(stopAt);
    osc3.stop(stopAt);
    lfo.stop(stopAt);

    let stopped = false;
    const stopNow = () => {
      if (stopped) return;
      stopped = true;
      this.activeStopFns.delete(stopNow);
      try {
        const t = ctx.currentTime;
        masterGain.gain.cancelScheduledValues(t);
        masterGain.gain.setTargetAtTime(0.0001, t, 0.02);
        osc1.stop(t + 0.06);
        osc2.stop(t + 0.06);
        osc3.stop(t + 0.06);
        lfo.stop(t + 0.06);
        noiseSrc?.stop(t + 0.03);
      } catch {
        // already stopped
      }
    };

    this.activeStopFns.add(stopNow);
    osc1.onended = () => {
      this.activeStopFns.delete(stopNow);
    };

    return stopNow;
  }

  public playMetronomeClick(accent = false): void {
    const ctx = this.ensureContext();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(accent ? 1320 : 880, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(accent ? 0.25 : 0.14, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public stopAll(): void {
    this.isPlayingSequence = false;
    if (this.playbackTimer !== null) {
      window.clearTimeout(this.playbackTimer);
      this.playbackTimer = null;
    }
    for (const stop of Array.from(this.activeStopFns)) {
      stop();
    }
    this.activeStopFns.clear();
  }

  public playSequence(
    notes: ScoreNote[],
    bpm: number,
    transpose: number,
    onNoteIndex: (index: number | null) => void,
    onComplete?: () => void
  ): void {
    this.stopAll();
    if (notes.length === 0) {
      onComplete?.();
      return;
    }

    this.isPlayingSequence = true;
    const beatSec = 60 / Math.max(30, Math.min(260, bpm));
    let idx = 0;

    const step = () => {
      if (!this.isPlayingSequence) return;
      if (idx >= notes.length) {
        this.isPlayingSequence = false;
        onNoteIndex(null);
        onComplete?.();
        return;
      }

      const note = notes[idx];
      onNoteIndex(idx);
      const durSec = Math.max(0.12, note.duration * beatSec);

      if (note.midi !== null) {
        this.playNote(note.midi + transpose, Math.max(0.12, durSec * 0.92), 0.38);
      }

      idx++;
      this.playbackTimer = window.setTimeout(step, durSec * 1000);
    };

    step();
  }
}

export const ocarinaSynth = new OcarinaSynthesizer();

