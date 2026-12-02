import { getMidiLabel } from './ocarinaData';
import type { NotationStyle, ScoreNote } from '../types';

const NOTE_BASE_SEMITONE: Record<string, number> = {
  // Spanish solfege (+ common typos / variants)
  do: 0,
  re: 2,
  mi: 4,
  me: 4, // common typo mentioned by user ("re do me")
  fa: 5,
  sol: 7,
  so: 7, // common shorthand ("do re mi fa so")
  la: 9,
  si: 11,
  ti: 11,
  // American notation
  c: 0,
  d: 2,
  e: 4,
  f: 5,
  g: 7,
  a: 9,
  b: 11,
};

const REST_TOKENS = new Set(['-', '_', 'r', 'rest', 'pausa', 'silencio', 'p', 'x']);

export interface ParseResult {
  notes: ScoreNote[];
  unrecognized: string[];
}

let noteUidCounter = 1;
export function createNoteId(prefix = 'n'): string {
  noteUidCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${noteUidCounter}`;
}

/**
 * Parses human-written note text (Spanish solfege or American letters) into ScoreNote[].
 * Supported examples:
 * - "do re mi fa sol la si do6"
 * - "do# re5 mib fa:2 sol:0.5 - la4"
 * - "C5 D5 E5 | F5:2 G5:2"
 * - "do' re'" (apostrophe = octave 6), "la_" (underscore suffix = octave 4)
 */
export function parseScoreText(rawText: string): ParseResult {
  const notes: ScoreNote[] = [];
  const unrecognized: string[] = [];

  const lines = rawText.split(/\r?\n/);

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx].trim();
    if (!line) continue;

    // Separate barlines so `sol|` works cleanly
    const normalizedLine = line.replace(/\|/g, ' | ').replace(/,/g, ' ');
    const tokens = normalizedLine.split(/\s+/).filter(Boolean);

    for (let tIdx = 0; tIdx < tokens.length; tIdx++) {
      const token = tokens[tIdx];

      if (token === '|') {
        if (notes.length > 0) {
          notes[notes.length - 1].measureEnd = true;
        }
        continue;
      }

      // Parse optional duration suffix (:2, :0.5, /2, *2, or trailing dot .)
      let body = token.toLowerCase();
      let duration = 1;

      const colonMatch = body.match(/^(.*):(\d+(?:\.\d+)?)$/);
      if (colonMatch) {
        body = colonMatch[1];
        duration = Math.max(0.25, Math.min(8, parseFloat(colonMatch[2])));
      } else {
        const slashMatch = body.match(/^(.*)\/(\d+)$/);
        if (slashMatch) {
          body = slashMatch[1];
          const denom = parseInt(slashMatch[2], 10);
          if (denom > 0) duration = Math.max(0.25, Math.min(8, 1 / denom));
        } else if (body.endsWith('.') && body.length > 1) {
          body = body.slice(0, -1);
          duration = 1.5;
        }
      }

      if (REST_TOKENS.has(body)) {
        notes.push({
          id: createNoteId('r'),
          midi: null,
          duration,
        });
        continue;
      }

      // Match note name + optional accidental (#/s/b) + optional octave (4,5,6 or ' / + / _)
      const match = body.match(
        /^(sol|do|re|mi|me|fa|so|la|si|ti|[cdefgab])(#|s|b|♭|♯)?([3-7]|'+|\+|-|_)?$/
      );

      if (!match) {
        unrecognized.push(token);
        continue;
      }

      const [, baseRaw, accRaw, octRaw] = match;
      let semitone = NOTE_BASE_SEMITONE[baseRaw];
      if (semitone === undefined) {
        unrecognized.push(token);
        continue;
      }

      if (accRaw === '#' || accRaw === 's' || accRaw === '♯') {
        semitone += 1;
      } else if (accRaw === 'b' || accRaw === '♭') {
        semitone -= 1;
      }

      // Default octave for 12-hole Alto C ocarina is 5 (C5–B5)
      let octave = 5;
      if (octRaw) {
        if (/^[3-7]$/.test(octRaw)) {
          octave = parseInt(octRaw, 10);
        } else if (octRaw.startsWith("'") || octRaw === '+') {
          octave = 6;
        } else if (octRaw === '_' || octRaw === '-') {
          octave = 4;
        }
      }

      const midi = (octave + 1) * 12 + semitone;
      notes.push({
        id: createNoteId('n'),
        midi,
        duration,
      });
    }

    if (notes.length > 0 && lineIdx < lines.length - 1) {
      notes[notes.length - 1].lineBreakAfter = true;
    }
  }

  return { notes, unrecognized };
}

export function serializeScoreToText(
  notes: ScoreNote[],
  style: NotationStyle = 'solfege'
): string {
  const parts: string[] = [];

  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    let token = '-';
    if (n.midi !== null) {
      const octave = Math.floor(n.midi / 12) - 1;
      const showOct = octave !== 5;
      token = getMidiLabel(n.midi, style, showOct).toLowerCase();
      if (style === 'american') {
        token = getMidiLabel(n.midi, 'american', showOct);
      }
    }

    if (Math.abs(n.duration - 1) > 0.01) {
      const rounded = Math.round(n.duration * 100) / 100;
      token += `:${rounded}`;
    }

    parts.push(token);

    if (n.measureEnd) {
      parts.push('|');
    }
    if (n.lineBreakAfter) {
      parts.push('\n');
    }
  }

  return parts
    .join(' ')
    .replace(/ \n /g, '\n')
    .replace(/ \n/g, '\n')
    .trim();
}

