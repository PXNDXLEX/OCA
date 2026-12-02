import { unzipSync } from 'fflate';
import { buildScoreFromTimedNotes } from './mp3Analyzer';
import { getMidiLabel } from './ocarinaData';
import type { ParsedMidiResult } from './midiParser';
import type { MidiTrackOption, NotationStyle, TimedNote } from '../types';

export interface ParsedMusicXmlResult extends ParsedMidiResult {
  title?: string;
  artist?: string;
}

const STEP_SEMITONE: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

function decodeXmlBytes(bytes: Uint8Array): string {
  // Check ZIP magic header ("PK\x03\x04") for compressed .mxl files
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    const entries = unzipSync(bytes);
    const decoder = new TextDecoder('utf-8');

    // Look for META-INF/container.xml to locate rootfile
    const containerKey = Object.keys(entries).find(
      (k) => k.toLowerCase() === 'meta-inf/container.xml'
    );
    if (containerKey) {
      const containerText = decoder.decode(entries[containerKey]);
      const match = containerText.match(/full-path=["']([^"']+)["']/i);
      if (match && entries[match[1]]) {
        return decoder.decode(entries[match[1]]);
      }
    }

    // Fallback: first .musicxml or .xml file not inside META-INF
    const xmlKey = Object.keys(entries).find(
      (k) => !k.toLowerCase().startsWith('meta-inf/') && /\.(musicxml|xml)$/i.test(k)
    );
    if (!xmlKey) {
      throw new Error('El archivo .mxl no contiene un documento MusicXML válido.');
    }
    return decoder.decode(entries[xmlKey]);
  }

  return new TextDecoder('utf-8').decode(bytes);
}

interface RawXmlNote {
  startBeat: number;
  endBeat: number;
  midi: number;
  voice: string;
}

function skylineReduceXmlNotes(notes: RawXmlNote[], bpm: number): TimedNote[] {
  if (notes.length === 0) return [];
  const beatSec = 60 / Math.max(40, bpm);
  const eps = 0.04;

  const sorted = [...notes].sort((a, b) =>
    Math.abs(a.startBeat - b.startBeat) <= eps ? b.midi - a.midi : a.startBeat - b.startBeat
  );

  const topNotes: RawXmlNote[] = [];
  for (const n of sorted) {
    if (topNotes.length === 0) {
      topNotes.push({ ...n });
      continue;
    }
    const prev = topNotes[topNotes.length - 1];
    if (n.startBeat - prev.startBeat <= eps) {
      if (n.midi > prev.midi) {
        topNotes[topNotes.length - 1] = { ...n };
      }
      continue;
    }
    if (n.midi < prev.midi - 4 && n.startBeat < prev.endBeat - 0.15) {
      continue;
    }
    topNotes.push({ ...n });
  }

  return topNotes
    .map((n) => ({
      startSec: n.startBeat * beatSec,
      endSec: Math.max(n.startBeat * beatSec + 0.08, n.endBeat * beatSec),
      startBeat: n.startBeat,
      durationBeats: Math.max(0.25, n.endBeat - n.startBeat),
      midi: n.midi,
    }))
    .filter((n) => n.midi >= 24 && n.midi <= 108);
}

/**
 * Parses uncompressed (.musicxml, .xml) and compressed (.mxl) MusicXML files
 * exported from MuseScore, Flat.io, Finale, or Sibelius into exact selectable tracks!
 */
export function parseMusicXmlFile(
  bytes: Uint8Array,
  options?: {
    disabledMidis?: number[];
    autoTranspose?: boolean;
    notationStyle?: NotationStyle;
  }
): ParsedMusicXmlResult {
  const disabledMidis = options?.disabledMidis ?? [];
  const autoTranspose = options?.autoTranspose ?? true;
  const notationStyle = options?.notationStyle ?? 'solfege';

  const xmlText = decodeXmlBytes(bytes);
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');

  if (doc.querySelector('parsererror')) {
    throw new Error('No se pudo leer el archivo MusicXML (XML mal formado).');
  }

  const title =
    doc.querySelector('work > work-title')?.textContent?.trim() ||
    doc.querySelector('movement-title')?.textContent?.trim() ||
    undefined;

  const artist =
    doc.querySelector('identification > creator[type="composer"]')?.textContent?.trim() ||
    doc.querySelector('identification > creator')?.textContent?.trim() ||
    undefined;

  // Detect tempo (BPM)
  let bpm = 100;
  const soundEl = doc.querySelector('sound[tempo]');
  if (soundEl) {
    const val = parseFloat(soundEl.getAttribute('tempo') || '');
    if (Number.isFinite(val) && val >= 35 && val <= 240) {
      bpm = Math.round(val);
    }
  } else {
    const perMinEl = doc.querySelector('metronome > per-minute');
    if (perMinEl?.textContent) {
      const val = parseFloat(perMinEl.textContent);
      if (Number.isFinite(val) && val >= 35 && val <= 240) {
        bpm = Math.round(val);
      }
    }
  }

  // Part names map from <part-list>
  const partNameById = new Map<string, string>();
  doc.querySelectorAll('part-list > score-part').forEach((sp) => {
    const id = sp.getAttribute('id') || '';
    const name = sp.querySelector('part-name')?.textContent?.trim() || id || 'Instrumento';
    if (id) partNameById.set(id, name);
  });

  const trackGroups: Array<{
    name: string;
    instrumentName: string;
    notes: RawXmlNote[];
  }> = [];

  doc.querySelectorAll('score-partwise > part').forEach((partEl, pIdx) => {
    const partId = partEl.getAttribute('id') || `P${pIdx + 1}`;
    const baseName = partNameById.get(partId) || `Parte ${pIdx + 1}`;

    let divisions = 1;
    let measureStartBeat = 0;

    // Separate by staff (e.g. Piano staff 1 = Mano Derecha, staff 2 = Mano Izquierda!)
    const notesByStaff = new Map<string, RawXmlNote[]>();
    const pendingTies = new Map<string, RawXmlNote>();

    const measures = Array.from(partEl.children).filter((c) => c.tagName === 'measure');
    for (const measure of measures) {
      let cursorBeat = measureStartBeat;
      let maxMeasureBeat = measureStartBeat;
      let lastNoteStartBeat = measureStartBeat;

      for (const child of Array.from(measure.children)) {
        const tag = child.tagName;

        if (tag === 'attributes') {
          const divEl = child.querySelector('divisions');
          if (divEl?.textContent) {
            const d = parseFloat(divEl.textContent);
            if (Number.isFinite(d) && d > 0) divisions = d;
          }
        } else if (tag === 'backup') {
          const dur = parseFloat(child.querySelector('duration')?.textContent || '0');
          cursorBeat = Math.max(measureStartBeat, cursorBeat - dur / divisions);
        } else if (tag === 'forward') {
          const dur = parseFloat(child.querySelector('duration')?.textContent || '0');
          cursorBeat += dur / divisions;
          if (cursorBeat > maxMeasureBeat) maxMeasureBeat = cursorBeat;
        } else if (tag === 'note') {
          if (child.querySelector('grace')) continue; // skip grace ornaments
          const isChord = Boolean(child.querySelector('chord'));
          const isRest = Boolean(child.querySelector('rest'));
          const durRaw = parseFloat(child.querySelector('duration')?.textContent || '0');
          const durBeats = durRaw > 0 ? durRaw / divisions : 0;

          const startBeat = isChord ? lastNoteStartBeat : cursorBeat;
          if (!isChord) {
            lastNoteStartBeat = cursorBeat;
            cursorBeat += durBeats;
            if (cursorBeat > maxMeasureBeat) maxMeasureBeat = cursorBeat;
          }

          if (isRest || durBeats <= 0) continue;

          const pitchEl = child.querySelector('pitch');
          if (!pitchEl) continue;

          const step = (pitchEl.querySelector('step')?.textContent || '').trim().toUpperCase();
          const alter = parseInt(pitchEl.querySelector('alter')?.textContent || '0', 10) || 0;
          const octave = parseInt(pitchEl.querySelector('octave')?.textContent || '4', 10);
          const semi = STEP_SEMITONE[step];
          if (semi === undefined || Number.isNaN(octave)) continue;

          const midi = (octave + 1) * 12 + semi + alter;
          const staff = child.querySelector('staff')?.textContent?.trim() || '1';
          const voice = child.querySelector('voice')?.textContent?.trim() || '1';

          const tieTypes = Array.from(child.querySelectorAll('tie')).map((t) =>
            t.getAttribute('type')
          );
          const hasTieStop = tieTypes.includes('stop');
          const hasTieStart = tieTypes.includes('start');
          const tieKey = `${staff}:${voice}:${midi}`;

          if (hasTieStop && pendingTies.has(tieKey)) {
            const prevNote = pendingTies.get(tieKey)!;
            prevNote.endBeat = Math.max(prevNote.endBeat, startBeat + durBeats);
            if (!hasTieStart) {
              pendingTies.delete(tieKey);
            }
            continue;
          }

          const noteObj: RawXmlNote = {
            startBeat,
            endBeat: startBeat + durBeats,
            midi,
            voice,
          };

          const arr = notesByStaff.get(staff) ?? [];
          arr.push(noteObj);
          notesByStaff.set(staff, arr);

          if (hasTieStart) {
            pendingTies.set(tieKey, noteObj);
          }
        }
      }

      measureStartBeat = maxMeasureBeat > measureStartBeat ? maxMeasureBeat : measureStartBeat + 4;
    }

    const staffKeys = Array.from(notesByStaff.keys()).sort();
    for (const staff of staffKeys) {
      const staffNotes = notesByStaff.get(staff) ?? [];
      if (staffNotes.length < 2) continue;
      const staffSuffix =
        staffKeys.length > 1 ? (staff === '1' ? ' (Mano Derecha)' : ` (Pentagrama ${staff})`) : '';
      trackGroups.push({
        name: `${baseName}${staffSuffix}`,
        instrumentName: baseName,
        notes: staffNotes,
      });
    }
  });

  let totalDurationSec = 0;
  const trackOptions: MidiTrackOption[] = [];

  trackGroups.forEach((grp, idx) => {
    const timed = skylineReduceXmlNotes(grp.notes, bpm);
    if (timed.length < 2) return;
    const lastEnd = timed[timed.length - 1].endSec;
    if (lastEnd > totalDurationSec) totalDurationSec = lastEnd;

    const midis = timed.map((t) => t.midi);
    const pitchRangeLabel = `${getMidiLabel(Math.min(...midis), notationStyle, true)} – ${getMidiLabel(
      Math.max(...midis),
      notationStyle,
      true
    )}`;

    const built = buildScoreFromTimedNotes(timed, bpm, disabledMidis, autoTranspose);
    trackOptions.push({
      trackIndex: idx,
      name: grp.name,
      instrumentName: grp.instrumentName,
      channel: idx,
      noteCount: timed.length,
      pitchRangeLabel,
      playablePercent: built.playablePercent,
      appliedTranspose: built.appliedTranspose,
      recommended: idx === 0,
      timedNotes: timed,
      previewNotes: built.notes,
    });
  });

  // Recommend highest melodic voice / right-hand / vocal / flute / violin track
  if (trackOptions.length > 1) {
    trackOptions.forEach((t) => (t.recommended = false));
    let best = trackOptions[0];
    let bestScore = -Infinity;
    for (const t of trackOptions) {
      const lower = t.name.toLowerCase();
      let score = 0;
      if (/(derecha|vocal|voice|voz|melod|flut|flauta|violin|ocarina|lead|soprano)/i.test(lower)) {
        score += 50;
      }
      if (/(izquierda|bass|bajo|pentagrama 2)/i.test(lower)) score -= 40;
      const sortedM = t.timedNotes.map((n) => n.midi).sort((a, b) => a - b);
      const med = sortedM[Math.floor(sortedM.length / 2)];
      if (med >= 64 && med <= 86) score += 25;
      if (score > bestScore) {
        bestScore = score;
        best = t;
      }
    }
    best.recommended = true;
  }

  return {
    title,
    artist,
    bpm,
    ticksPerQuarter: 480,
    tracks: trackOptions,
    totalDurationSec,
  };
}
