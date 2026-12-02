import { buildScoreFromTimedNotes } from './mp3Analyzer';
import { getMidiLabel } from './ocarinaData';
import type { MidiTrackOption, NotationStyle, ScoreNote, TimedNote } from '../types';

export interface ParsedMidiResult {
  bpm: number;
  ticksPerQuarter: number;
  tracks: MidiTrackOption[];
  totalDurationSec: number;
}

function getGmInstrumentNameEs(program: number): string {
  if (program < 0) return 'Melodía';
  if (program <= 7) return 'Piano';
  if (program <= 15) return 'Percusión cromática / Campanas';
  if (program <= 23) return 'Órgano';
  if (program <= 25) return 'Guitarra acústica';
  if (program <= 31) return 'Guitarra eléctrica';
  if (program <= 39) return 'Bajo';
  if (program <= 47) return 'Cuerdas / Violín';
  if (program <= 51) return 'Ensamble de cuerdas';
  if (program <= 55) return 'Voz / Coro';
  if (program <= 63) return 'Metales / Trompeta';
  if (program <= 71) return 'Saxofón / Clarinete';
  if (program === 79) return 'Ocarina';
  if (program <= 79) return 'Flauta / Viento';
  if (program <= 87) return 'Synth Lead (Melodía)';
  if (program <= 95) return 'Synth Pad';
  if (program <= 103) return 'Efectos Synth';
  if (program <= 111) return 'Instrumento étnico';
  return 'Instrumento';
}

interface RawMidiNote {
  startTick: number;
  endTick: number;
  midi: number;
  velocity: number;
  channel: number;
}

class BinaryReader {
  private pos = 0;
  private view: DataView;

  constructor(private bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get offset(): number {
    return this.pos;
  }

  set offset(v: number) {
    this.pos = v;
  }

  get remaining(): number {
    return this.bytes.length - this.pos;
  }

  readU8(): number {
    return this.bytes[this.pos++];
  }

  readU16(): number {
    const v = this.view.getUint16(this.pos, false);
    this.pos += 2;
    return v;
  }

  readU32(): number {
    const v = this.view.getUint32(this.pos, false);
    this.pos += 4;
    return v;
  }

  readAscii(len: number): string {
    let s = '';
    for (let i = 0; i < len && this.pos < this.bytes.length; i++) {
      s += String.fromCharCode(this.bytes[this.pos++]);
    }
    return s;
  }

  readBytes(len: number): Uint8Array {
    const slice = this.bytes.subarray(this.pos, Math.min(this.bytes.length, this.pos + len));
    this.pos += len;
    return slice;
  }

  readVarLen(): number {
    let val = 0;
    for (let i = 0; i < 4 && this.pos < this.bytes.length; i++) {
      const b = this.bytes[this.pos++];
      val = (val << 7) | (b & 0x7f);
      if ((b & 0x80) === 0) break;
    }
    return val;
  }
}

/**
 * Reduces a potentially polyphonic MIDI track (e.g. piano chords) into a clean monophonic
 * Skyline melody by keeping the highest pitch played at each simultaneous attack window.
 */
function skylineReduceMidiNotes(
  notes: RawMidiNote[],
  ticksPerQuarter: number,
  bpm: number
): TimedNote[] {
  if (notes.length === 0) return [];
  const secPerTick = 60 / (bpm * ticksPerQuarter);
  const chordWindowTicks = Math.max(1, Math.round(ticksPerQuarter * 0.1));

  // Sort by startTick ascending, then highest pitch first
  const sorted = [...notes].sort((a, b) =>
    Math.abs(a.startTick - b.startTick) <= chordWindowTicks
      ? b.midi - a.midi
      : a.startTick - b.startTick
  );

  // Keep only the top note of each simultaneous chord cluster
  const topNotes: RawMidiNote[] = [];
  for (const n of sorted) {
    if (topNotes.length === 0) {
      topNotes.push({ ...n });
      continue;
    }
    const prev = topNotes[topNotes.length - 1];
    if (n.startTick - prev.startTick <= chordWindowTicks) {
      if (n.midi > prev.midi) {
        topNotes[topNotes.length - 1] = { ...n };
      }
      continue;
    }
    // If a lower accompaniment note starts while a higher melody note is still actively sustaining,
    // ignore the lower note unless the higher note is nearly done!
    if (n.midi < prev.midi - 4 && n.startTick < prev.endTick - ticksPerQuarter * 0.15) {
      continue;
    }
    topNotes.push({ ...n });
  }

  return topNotes
    .map((n) => {
      const startSec = n.startTick * secPerTick;
      const endSec = Math.max(startSec + 0.08, n.endTick * secPerTick);
      const startBeat = n.startTick / ticksPerQuarter;
      const durationBeats = Math.max(0.25, (n.endTick - n.startTick) / ticksPerQuarter);
      return {
        startSec,
        endSec,
        startBeat,
        durationBeats,
        midi: n.midi,
      };
    })
    .filter((n) => n.midi >= 24 && n.midi <= 108);
}

/**
 * Parses a Standard MIDI File (.mid) binary buffer into clean, exact multi-instrument tracks
 * ready for previewing and generating 12-hole ocarina sheet music!
 */
export function parseMidiFile(
  bytes: Uint8Array,
  options?: {
    disabledMidis?: number[];
    autoTranspose?: boolean;
    notationStyle?: NotationStyle;
  }
): ParsedMidiResult {
  const disabledMidis = options?.disabledMidis ?? [];
  const autoTranspose = options?.autoTranspose ?? true;
  const notationStyle = options?.notationStyle ?? 'solfege';

  const reader = new BinaryReader(bytes);
  const headerTag = reader.readAscii(4);
  if (headerTag !== 'MThd') {
    throw new Error('Archivo MIDI inválido (falta cabecera MThd).');
  }
  const headerLen = reader.readU32();
  const format = reader.readU16();
  const numTracks = reader.readU16();
  const division = reader.readU16();
  if (headerLen > 6) {
    reader.readBytes(headerLen - 6);
  }

  const ticksPerQuarter = (division & 0x8000) === 0 ? division : 480;

  let detectedBpm = 110;
  let tempoFound = false;

  interface ParsedTrackRaw {
    trackIndex: number;
    name: string;
    programByChannel: Map<number, number>;
    notes: RawMidiNote[];
  }

  const rawTracks: ParsedTrackRaw[] = [];

  for (let tr = 0; tr < numTracks && reader.remaining >= 8; tr++) {
    const tag = reader.readAscii(4);
    const chunkLen = reader.readU32();
    const chunkEnd = Math.min(bytes.length, reader.offset + chunkLen);

    if (tag !== 'MTrk') {
      reader.offset = chunkEnd;
      continue;
    }

    let absTick = 0;
    let runningStatus = 0;
    let trackName = '';
    const programByChannel = new Map<number, number>();
    const activeNotes = new Map<string, { startTick: number; velocity: number }>();
    const finishedNotes: RawMidiNote[] = [];

    while (reader.offset < chunkEnd) {
      const delta = reader.readVarLen();
      absTick += delta;
      if (reader.offset >= chunkEnd) break;

      let status = reader.readU8();
      if (status < 0x80) {
        // Running status: rewind 1 byte and reuse previous status
        reader.offset -= 1;
        status = runningStatus;
      } else if (status < 0xf0) {
        runningStatus = status;
      }

      if (status === 0xff) {
        // Meta event
        if (reader.offset >= chunkEnd) break;
        const metaType = reader.readU8();
        const metaLen = reader.readVarLen();
        const metaData = reader.readBytes(metaLen);

        if (metaType === 0x51 && metaData.length === 3 && !tempoFound) {
          const microSecPerQuarter =
            (metaData[0] << 16) | (metaData[1] << 8) | metaData[2];
          if (microSecPerQuarter > 0) {
            detectedBpm = Math.max(45, Math.min(220, Math.round(60_000_000 / microSecPerQuarter)));
            tempoFound = true;
          }
        } else if (metaType === 0x03 && !trackName) {
          trackName = new TextDecoder('utf-8', { fatal: false })
            .decode(metaData)
            .replace(/[^\x20-\x7E\u00C0-\u024F]/g, '')
            .trim();
        } else if (metaType === 0x2f) {
          // End of track
          break;
        }
      } else if (status === 0xf0 || status === 0xf7) {
        // SysEx event
        const syxLen = reader.readVarLen();
        reader.readBytes(syxLen);
      } else {
        const type = status & 0xf0;
        const channel = status & 0x0f;

        if (type === 0x90) {
          const note = reader.readU8();
          const vel = reader.readU8();
          const key = `${channel}:${note}`;
          if (vel > 0) {
            if (activeNotes.has(key)) {
              const prev = activeNotes.get(key)!;
              finishedNotes.push({
                startTick: prev.startTick,
                endTick: absTick,
                midi: note,
                velocity: prev.velocity,
                channel,
              });
            }
            activeNotes.set(key, { startTick: absTick, velocity: vel });
          } else {
            const prev = activeNotes.get(key);
            if (prev) {
              activeNotes.delete(key);
              finishedNotes.push({
                startTick: prev.startTick,
                endTick: Math.max(prev.startTick + 1, absTick),
                midi: note,
                velocity: prev.velocity,
                channel,
              });
            }
          }
        } else if (type === 0x80) {
          const note = reader.readU8();
          reader.readU8(); // release velocity
          const key = `${channel}:${note}`;
          const prev = activeNotes.get(key);
          if (prev) {
            activeNotes.delete(key);
            finishedNotes.push({
              startTick: prev.startTick,
              endTick: Math.max(prev.startTick + 1, absTick),
              midi: note,
              velocity: prev.velocity,
              channel,
            });
          }
        } else if (type === 0xc0) {
          const prog = reader.readU8();
          if (!programByChannel.has(channel)) {
            programByChannel.set(channel, prog);
          }
        } else if (type === 0xd0) {
          reader.readU8();
        } else if (type === 0xa0 || type === 0xb0 || type === 0xe0) {
          reader.readU8();
          reader.readU8();
        }
      }
    }

    // Close any lingering active notes
    for (const [key, prev] of activeNotes.entries()) {
      const [chStr, noteStr] = key.split(':');
      finishedNotes.push({
        startTick: prev.startTick,
        endTick: Math.max(prev.startTick + ticksPerQuarter, absTick),
        midi: parseInt(noteStr, 10),
        velocity: prev.velocity,
        channel: parseInt(chStr, 10),
      });
    }

    reader.offset = chunkEnd;

    if (finishedNotes.length > 0) {
      rawTracks.push({
        trackIndex: tr,
        name: trackName,
        programByChannel,
        notes: finishedNotes,
      });
    }
  }

  // If Format 0 (or a single track containing multiple channels), split cleanly by MIDI channel!
  const splitGroups: Array<{
    trackIndex: number;
    name: string;
    channel: number;
    program: number;
    notes: RawMidiNote[];
  }> = [];

  for (const rt of rawTracks) {
    const byChannel = new Map<number, RawMidiNote[]>();
    for (const n of rt.notes) {
      if (n.channel === 9) continue; // Skip GM percussion channel 10!
      const arr = byChannel.get(n.channel) ?? [];
      arr.push(n);
      byChannel.set(n.channel, arr);
    }

    for (const [ch, chNotes] of byChannel.entries()) {
      if (chNotes.length < 4) continue;
      const prog = rt.programByChannel.get(ch) ?? -1;
      const instName = getGmInstrumentNameEs(prog);
      const label =
        rt.name && byChannel.size === 1
          ? rt.name
          : rt.name
            ? `${rt.name} (${instName})`
            : `${instName} (Canal ${ch + 1})`;
      splitGroups.push({
        trackIndex: splitGroups.length,
        name: label,
        channel: ch,
        program: prog,
        notes: chNotes,
      });
    }
  }

  let totalDurationSec = 0;
  const trackOptions: MidiTrackOption[] = [];

  for (const grp of splitGroups) {
    const timed = skylineReduceMidiNotes(grp.notes, ticksPerQuarter, detectedBpm);
    if (timed.length < 4) continue;

    const lastEnd = timed[timed.length - 1].endSec;
    if (lastEnd > totalDurationSec) totalDurationSec = lastEnd;

    const midis = timed.map((t) => t.midi);
    const minM = Math.min(...midis);
    const maxM = Math.max(...midis);
    const pitchRangeLabel = `${getMidiLabel(minM, notationStyle, true)} – ${getMidiLabel(
      maxM,
      notationStyle,
      true
    )}`;

    const built = buildScoreFromTimedNotes(timed, detectedBpm, disabledMidis, autoTranspose);

    trackOptions.push({
      trackIndex: grp.trackIndex,
      name: grp.name,
      instrumentName: getGmInstrumentNameEs(grp.program),
      channel: grp.channel,
      noteCount: timed.length,
      pitchRangeLabel,
      playablePercent: built.playablePercent,
      appliedTranspose: built.appliedTranspose,
      recommended: false,
      timedNotes: timed,
      previewNotes: built.notes,
    });
  }

  // Score tracks to auto-recommend the main vocal/lead melody!
  if (trackOptions.length > 0) {
    let bestTrack = trackOptions[0];
    let bestScore = -Infinity;

    for (const t of trackOptions) {
      const lower = `${t.name} ${t.instrumentName}`.toLowerCase();
      let score = 0;

      // Strong name/instrument hints for lead melody
      if (/(vocal|voice|voz|melod|lead|sing|cant|flute|flauta|ocarina|right|solo)/i.test(lower)) {
        score += 55;
      }
      if (/(synth|piano|violin|sax|oboe|clarinet|trumpet)/i.test(lower)) {
        score += 20;
      }
      if (/(bass|bajo|drum|perc|kit|rhythm|chord|left|pad|fx)/i.test(lower)) {
        score -= 45;
      }

      // Median pitch in singing / ocarina melodic range (C4=60 .. C6=84)
      const sortedM = t.timedNotes.map((n) => n.midi).sort((a, b) => a - b);
      const med = sortedM[Math.floor(sortedM.length / 2)];
      if (med >= 60 && med <= 86) score += 28;
      else if (med < 52) score -= 40;

      // Prefer healthy melodic note counts (neither empty nor crazy 2000-note arpeggio spam)
      if (t.noteCount >= 20 && t.noteCount <= 500) score += 18;
      score += t.playablePercent * 0.15;

      if (score > bestScore) {
        bestScore = score;
        bestTrack = t;
      }
    }
    bestTrack.recommended = true;
  }

  return {
    bpm: detectedBpm,
    ticksPerQuarter,
    tracks: trackOptions,
    totalDurationSec,
  };
}

/**
 * Merges 1 or more selected exact MIDI tracks into a playable 12-hole ocarina ScoreNote[].
 */
export function mergeSelectedMidiTracks(
  selectedTracks: MidiTrackOption[],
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

  // Primary track = recommended track if selected, otherwise first selected track
  const ordered = [...selectedTracks].sort((a, b) => Number(b.recommended) - Number(a.recommended));
  const primaryMidis = ordered[0].timedNotes.map((t) => t.midi).sort((a, b) => a - b);
  const primaryMedian =
    primaryMidis.length > 0 ? primaryMidis[Math.floor(primaryMidis.length / 2)] : 74;

  const merged: TimedNote[] = [];

  for (const track of ordered) {
    const midis = track.timedNotes.map((t) => t.midi).sort((a, b) => a - b);
    const med = midis.length > 0 ? midis[Math.floor(midis.length / 2)] : primaryMedian;
    let octShift = 0;
    while (med + octShift < primaryMedian - 7) octShift += 12;
    while (med + octShift > primaryMedian + 7) octShift -= 12;

    for (const note of track.timedNotes) {
      const blocked = merged.some(
        (existing) => note.startSec >= existing.startSec - 0.03 && note.startSec < existing.endSec - 0.03
      );
      if (blocked) continue;

      let trimmedEnd = note.endSec;
      for (const existing of merged) {
        if (existing.startSec > note.startSec && existing.startSec < trimmedEnd) {
          trimmedEnd = existing.startSec;
        }
      }
      if (trimmedEnd - note.startSec < 0.06) continue;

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

