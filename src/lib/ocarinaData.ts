import type { FingeringMap, HoleKey, NotationStyle, OcarinaNoteDef, ScoreNote } from '../types';

export const MIN_OCARINA_MIDI = 69; // A4 (La4)
export const MAX_OCARINA_MIDI = 89; // F6 (Fa6)

export const HOLE_KEYS: HoleKey[] = [
  'LT',
  'RT',
  'L4',
  'L3',
  'L2',
  'L1',
  'Ls',
  'R1',
  'R2',
  'R3',
  'R4',
  'Rs',
];

export const HOLE_LABELS_ES: Record<HoleKey, string> = {
  LT: 'Pulgar Izq.',
  RT: 'Pulgar Der.',
  L4: 'Meñique Izq.',
  L3: 'Anular Izq.',
  L2: 'Medio Izq.',
  L1: 'Índice Izq.',
  Ls: 'Sub-hueco Izq.',
  R1: 'Índice Der.',
  R2: 'Medio Der.',
  R3: 'Anular Der.',
  R4: 'Meñique Der.',
  Rs: 'Sub-hueco Der.',
};

function makeHoles(closed: HoleKey[]): FingeringMap {
  const set = new Set(closed);
  return {
    LT: set.has('LT'),
    RT: set.has('RT'),
    L4: set.has('L4'),
    L3: set.has('L3'),
    L2: set.has('L2'),
    L1: set.has('L1'),
    Ls: set.has('Ls'),
    R1: set.has('R1'),
    R2: set.has('R2'),
    R3: set.has('R3'),
    R4: set.has('R4'),
    Rs: set.has('Rs'),
  };
}

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function frequencyToMidiFloat(freq: number): number {
  return 69 + 12 * Math.log2(freq / 440);
}

const SOLFEGE_NAMES = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
const AMERICAN_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function getMidiLabel(
  midi: number,
  style: NotationStyle = 'solfege',
  showOctave = true
): string {
  const pc = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  const base = style === 'solfege' ? SOLFEGE_NAMES[pc] : AMERICAN_NAMES[pc];
  return showOctave ? `${base}${octave}` : base;
}

const RAW_FINGERINGS: Array<{
  midi: number;
  closed: HoleKey[];
  breathTip: string;
}> = [
  {
    midi: 69, // A4 / La4
    closed: ['LT', 'RT', 'L4', 'L3', 'L2', 'L1', 'Ls', 'R1', 'R2', 'R3', 'R4', 'Rs'],
    breathTip: 'Soplo muy suave y cálido (ambos sub-huecos tapados)',
  },
  {
    midi: 70, // A#4 / Bb4
    closed: ['LT', 'RT', 'L4', 'L3', 'L2', 'L1', 'R1', 'R2', 'R3', 'R4', 'Rs'],
    breathTip: 'Soplo muy suave (solo sub-hueco derecho tapado)',
  },
  {
    midi: 71, // B4 / Si4
    closed: ['LT', 'RT', 'L4', 'L3', 'L2', 'L1', 'Ls', 'R1', 'R2', 'R3', 'R4'],
    breathTip: 'Soplo suave (solo sub-hueco izquierdo tapado)',
  },
  {
    midi: 72, // C5 / Do5
    closed: ['LT', 'RT', 'L4', 'L3', 'L2', 'L1', 'R1', 'R2', 'R3', 'R4'],
    breathTip: 'Nota base: los 10 huecos principales tapados, sub-huecos abiertos',
  },
  {
    midi: 73, // C#5 / Do#5
    closed: ['LT', 'RT', 'L4', 'L3', 'L2', 'L1', 'Ls', 'R1', 'R2', 'R3'],
    breathTip: 'Levanta meñique derecho y tapa sub-hueco izquierdo',
  },
  {
    midi: 74, // D5 / Re5
    closed: ['LT', 'RT', 'L4', 'L3', 'L2', 'L1', 'R1', 'R2', 'R3'],
    breathTip: 'Levanta meñique derecho; soplo moderado',
  },
  {
    midi: 75, // D#5 / Re#5
    closed: ['LT', 'RT', 'L4', 'L3', 'L2', 'L1', 'R1', 'R2', 'R4'],
    breathTip: 'Digitación cruzada: abre anular derecho y mantén meñique cerrado',
  },
  {
    midi: 76, // E5 / Mi5
    closed: ['LT', 'RT', 'L4', 'L3', 'L2', 'L1', 'R1', 'R2'],
    breathTip: 'Soplo firme y constante',
  },
  {
    midi: 77, // F5 / Fa5
    closed: ['LT', 'RT', 'L4', 'L3', 'L2', 'L1', 'R1'],
    breathTip: 'Solo índice derecho + mano izquierda tapados',
  },
  {
    midi: 78, // F#5 / Fa#5
    closed: ['LT', 'RT', 'L4', 'L3', 'L2', 'L1', 'R2'],
    breathTip: 'Digitación cruzada: abre índice derecho y tapa medio derecho',
  },
  {
    midi: 79, // G5 / Sol5
    closed: ['LT', 'RT', 'L4', 'L3', 'L2', 'L1'],
    breathTip: 'Toda la mano izquierda + pulgar derecho tapados',
  },
  {
    midi: 80, // G#5 / Sol#5
    closed: ['LT', 'RT', 'L3', 'L2', 'L1', 'R2'],
    breathTip: 'Digitación cruzada: levanta meñique izq. y tapa medio der.',
  },
  {
    midi: 81, // A5 / La5
    closed: ['LT', 'RT', 'L3', 'L2', 'L1'],
    breathTip: 'Aumenta levemente la presión de aire',
  },
  {
    midi: 82, // A#5 / Bb5
    closed: ['LT', 'RT', 'L4', 'L2', 'L1'],
    breathTip: 'Digitación cruzada: abre anular izq. y mantén meñique izq. cerrado',
  },
  {
    midi: 83, // B5 / Si5
    closed: ['LT', 'RT', 'L2', 'L1'],
    breathTip: 'Registro medio-alto: aire firme',
  },
  {
    midi: 84, // C6 / Do6
    closed: ['LT', 'RT', 'L1'],
    breathTip: 'Índice izquierdo y ambos pulgares tapados',
  },
  {
    midi: 85, // C#6 / Do#6
    closed: ['LT', 'RT', 'L2'],
    breathTip: 'Digitación cruzada aguda: medio izquierdo + ambos pulgares',
  },
  {
    midi: 86, // D6 / Re6
    closed: ['LT', 'RT'],
    breathTip: 'Solo ambos pulgares tapados; soplo enérgico',
  },
  {
    midi: 87, // D#6 / Re#6
    closed: ['LT', 'L1'],
    breathTip: 'Pulgar izquierdo + índice izquierdo; aire alto',
  },
  {
    midi: 88, // E6 / Mi6
    closed: ['LT'],
    breathTip: 'Solo pulgar izquierdo tapado; inclina ligeramente la ocarina hacia el pecho',
  },
  {
    midi: 89, // F6 / Fa6
    closed: [],
    breathTip: 'Todos los huecos abiertos; requiere aire rápido y postura "acute bend"',
  },
];

export const OCARINA_NOTES: OcarinaNoteDef[] = RAW_FINGERINGS.map((item) => {
  const pc = ((item.midi % 12) + 12) % 12;
  const octave = Math.floor(item.midi / 12) - 1;
  const solfege = SOLFEGE_NAMES[pc];
  const american = AMERICAN_NAMES[pc];
  return {
    midi: item.midi,
    solfege,
    solfegeFull: `${solfege}${octave}`,
    american,
    americanFull: `${american}${octave}`,
    octave,
    frequency: Number(midiToFrequency(item.midi).toFixed(2)),
    isSharp: solfege.includes('#'),
    holes: makeHoles(item.closed),
    breathTip: item.breathTip,
  };
});

export const OCARINA_NOTE_BY_MIDI: Record<number, OcarinaNoteDef> = Object.fromEntries(
  OCARINA_NOTES.map((n) => [n.midi, n])
);

export function getOcarinaNote(midi: number | null): OcarinaNoteDef | null {
  if (midi === null) return null;
  return OCARINA_NOTE_BY_MIDI[midi] ?? null;
}

export function isMidiPlayable(midi: number | null, disabledMidis: number[]): boolean {
  if (midi === null) return true; // rests are always playable
  if (midi < MIN_OCARINA_MIDI || midi > MAX_OCARINA_MIDI) return false;
  return !disabledMidis.includes(midi);
}

export function findNoteByFingering(holes: FingeringMap): OcarinaNoteDef | null {
  for (const note of OCARINA_NOTES) {
    let matches = true;
    for (const key of HOLE_KEYS) {
      if (note.holes[key] !== holes[key]) {
        matches = false;
        break;
      }
    }
    if (matches) return note;
  }
  return null;
}

export interface AutoTransposeResult {
  semitones: number;
  playableCount: number;
  totalNotes: number;
  unplayableMidis: number[];
}

/**
 * Finds the optimal transposition (in semitones) that fits the maximum number
 * of notes inside the 12-hole ocarina range while avoiding user-disabled fingerings.
 * Tie-breaks by preferring natural C-major notes and smaller shift from current key.
 */
export function findBestTransposition(
  notes: ScoreNote[],
  disabledMidis: number[],
  currentShift = 0
): AutoTransposeResult {
  const pitched = notes.filter((n) => n.midi !== null).map((n) => n.midi as number);
  if (pitched.length === 0) {
    return { semitones: 0, playableCount: 0, totalNotes: 0, unplayableMidis: [] };
  }

  const disabledSet = new Set(disabledMidis);
  let bestShift = currentShift;
  let bestScore = -Infinity;
  let bestPlayable = 0;
  let bestUnplayable: number[] = [];

  for (let shift = -24; shift <= 24; shift++) {
    let playable = 0;
    let sharps = 0;
    let outOfRange = 0;
    const unplayableSet = new Set<number>();

    for (const m of pitched) {
      const target = m + shift;
      if (target < MIN_OCARINA_MIDI || target > MAX_OCARINA_MIDI) {
        outOfRange++;
        unplayableSet.add(target);
      } else if (disabledSet.has(target)) {
        unplayableSet.add(target);
      } else {
        playable++;
        const def = OCARINA_NOTE_BY_MIDI[target];
        if (def?.isSharp) sharps++;
      }
    }

    // Strongly prioritize playability, then fewer out-of-range, fewer sharps, then closer to current shift
    const score =
      playable * 1000 -
      outOfRange * 200 -
      sharps * 4 -
      Math.abs(shift - currentShift) * 0.5;

    if (score > bestScore) {
      bestScore = score;
      bestShift = shift;
      bestPlayable = playable;
      bestUnplayable = Array.from(unplayableSet);
    }
  }

  return {
    semitones: bestShift,
    playableCount: bestPlayable,
    totalNotes: pitched.length,
    unplayableMidis: bestUnplayable,
  };
}

/**
 * Suggests musical playable replacements for a note that is out of 12H range or disabled:
 * 1. Same pitch class shifted by octave (+12 / -12) — preserves exact harmony!
 * 2. Nearest playable neighbor note (closest enabled semitone within 12H range)
 */
export interface NoteAdaptationOption {
  targetMidi: number;
  kind: 'octave' | 'nearest_up' | 'nearest_down';
  reason: string;
}

export function suggestNoteAdaptations(
  effectiveMidi: number,
  disabledMidis: number[]
): NoteAdaptationOption[] {
  const disabledSet = new Set(disabledMidis);
  const playable = OCARINA_NOTES.map((n) => n.midi).filter((m) => !disabledSet.has(m));
  if (playable.length === 0) return [];

  const options: NoteAdaptationOption[] = [];
  const added = new Set<number>();

  // 1. Same pitch class in another octave (best harmonic match!)
  const samePcCandidates = playable
    .filter((m) => ((m % 12) + 12) % 12 === ((effectiveMidi % 12) + 12) % 12)
    .sort((a, b) => Math.abs(a - effectiveMidi) - Math.abs(b - effectiveMidi));

  if (samePcCandidates.length > 0) {
    const octMidi = samePcCandidates[0];
    const dir = octMidi > effectiveMidi ? 'octava arriba' : 'octava abajo';
    options.push({
      targetMidi: octMidi,
      kind: 'octave',
      reason: `Misma nota (${dir})`,
    });
    added.add(octMidi);
  }

  // 2. Nearest playable note above and below
  const nearestUp = playable.find((m) => m > effectiveMidi && !added.has(m));
  const nearestDown = [...playable].reverse().find((m) => m < effectiveMidi && !added.has(m));

  const neighbors: NoteAdaptationOption[] = [];
  if (nearestUp !== undefined) {
    neighbors.push({
      targetMidi: nearestUp,
      kind: 'nearest_up',
      reason: `Cercana (+${nearestUp - effectiveMidi} st)`,
    });
  }
  if (nearestDown !== undefined) {
    neighbors.push({
      targetMidi: nearestDown,
      kind: 'nearest_down',
      reason: `Cercana (${nearestDown - effectiveMidi} st)`,
    });
  }
  neighbors.sort(
    (a, b) => Math.abs(a.targetMidi - effectiveMidi) - Math.abs(b.targetMidi - effectiveMidi)
  );

  for (const nb of neighbors) {
    if (!added.has(nb.targetMidi)) {
      options.push(nb);
      added.add(nb.targetMidi);
    }
  }

  return options;
}

/**
 * Adapts all unplayable / disabled notes in a score using either:
 * - 'octave_first' (recommended): keeps exact pitch class by shifting ±1 octave, falling back to nearest playable
 * - 'nearest': replaces with closest playable semitone
 */
export function adaptUnplayableNotes(
  notes: ScoreNote[],
  transpose: number,
  disabledMidis: number[],
  strategy: 'octave_first' | 'nearest' = 'octave_first'
): ScoreNote[] {
  return notes.map((n) => {
    if (n.midi === null) return n;
    const effective = n.midi + transpose;
    if (isMidiPlayable(effective, disabledMidis)) return n;

    const suggestions = suggestNoteAdaptations(effective, disabledMidis);
    if (suggestions.length === 0) return n;

    let chosen = suggestions[0];
    if (strategy === 'nearest') {
      const nonOctave = suggestions.filter((s) => s.kind !== 'octave');
      if (nonOctave.length > 0) chosen = nonOctave[0];
    }

    return {
      ...n,
      midi: chosen.targetMidi - transpose,
    };
  });
}

/**
 * Preset disabled sets for common 12-hole ocarina limitations
 */
export const DISABLED_PRESETS = {
  allEnabled: {
    name: 'Todas habilitadas (21 notas)',
    description: 'Rango completo estándar A4 – F6',
    midis: [] as number[],
  },
  budgetOcarina: {
    name: 'Ocarina económica (sin extremos)',
    description: 'Desactiva A4, Bb4 (sub-huecos graves) y E6, F6 (agudos aireados)',
    midis: [69, 70, 88, 89],
  },
  noHighExtremes: {
    name: 'Sin agudos difíciles (D#6 – F6)',
    description: 'Ideal si los agudos suenan con mucho aire o chillan',
    midis: [87, 88, 89],
  },
  naturalCMajor: {
    name: 'Solo notas naturales (sin sostenidos)',
    description: 'Desactiva todas las digitaciones cruzadas con # / b',
    midis: OCARINA_NOTES.filter((n) => n.isSharp).map((n) => n.midi),
  },
};

