export type HoleKey =
  | 'LT'
  | 'RT'
  | 'L4'
  | 'L3'
  | 'L2'
  | 'L1'
  | 'Ls'
  | 'R1'
  | 'R2'
  | 'R3'
  | 'R4'
  | 'Rs';

export type FingeringMap = Record<HoleKey, boolean>;

export interface OcarinaNoteDef {
  midi: number;
  solfege: string;      // e.g. "Do", "Do#", "Re"
  solfegeFull: string;  // e.g. "Do5", "Fa#5"
  american: string;     // e.g. "C", "C#", "D"
  americanFull: string; // e.g. "C5", "F#5"
  octave: number;
  frequency: number;
  isSharp: boolean;
  holes: FingeringMap;
  breathTip: string;
}

export interface ScoreNote {
  id: string;
  midi: number | null; // null represents a rest (silencio)
  duration: number;    // in beats (e.g. 0.5, 1, 1.5, 2, 4)
  lineBreakAfter?: boolean;
  measureEnd?: boolean;
}

export interface SongRecord {
  id: number;
  title: string;
  artist: string;
  bpm: number;
  transpose: number;
  raw_text: string;
  notes_json: string;
  source_type: 'manual' | 'mp3' | 'youtube' | 'midi' | 'preset';
  created_at: string;
  updated_at: string;
}

export interface MidiSearchResult {
  id: string;
  title: string;
  artist: string;
  source: 'Midisaya' | 'MidiLatino' | 'Midis101' | 'MidiWorld' | 'BitMidi';
  downloadUrl: string;
}

export interface MidiTrackOption {
  trackIndex: number;
  name: string;
  instrumentName: string;
  channel: number;
  noteCount: number;
  pitchRangeLabel: string;
  playablePercent: number;
  appliedTranspose: number;
  recommended: boolean;
  timedNotes: TimedNote[];
  previewNotes: ScoreNote[];
}

export interface TimedNote {
  startSec: number;
  endSec: number;
  startBeat: number;
  durationBeats: number;
  midi: number;
}

export type InstrumentLayerKind = 'melody_top' | 'vocal_lead' | 'accompaniment' | 'bass';

export interface DetectedInstrumentTrack {
  id: InstrumentLayerKind;
  name: string;
  subtitle: string;
  priority: number;
  color: string;
  timedNotes: TimedNote[];
  previewNotes: ScoreNote[]; // transposed preview notes ready for ocarinaSynth
  noteCount: number;
  clarityPercent: number;
  playablePercent: number;
  recommended: boolean;
  pitchRangeLabel: string;
  appliedTranspose: number;
}

export interface YouTubeAudioResult {
  title: string;
  artist: string;
  durationSec: number;
  audioData: Uint8Array;
}

export type DisplayMode = 'both' | 'holes' | 'solfege';
export type NotationStyle = 'solfege' | 'american';
export type ThemeMode = 'dark' | 'light';

export interface AppSettings {
  theme: ThemeMode;
  disabledMidis: number[];
  displayMode: DisplayMode;
  notationStyle: NotationStyle;
  showOctave: boolean;
  micToleranceCents: number;
}

export interface PracticeSession {
  id: number;
  song_id: number;
  song_title?: string;
  score_percent: number;
  hits: number;
  total_notes: number;
  bpm: number;
  mode: 'rhythm' | 'wait';
  played_at: string;
}

export interface OcarinaBridgeAPI {
  getDbPath: () => Promise<string>;
  listSongs: () => Promise<SongRecord[]>;
  saveSong: (song: Omit<SongRecord, 'id' | 'created_at' | 'updated_at'> & { id?: number }) => Promise<SongRecord>;
  deleteSong: (id: number) => Promise<boolean>;
  getSettings: () => Promise<AppSettings>;
  saveSettings: (settings: AppSettings) => Promise<boolean>;
  savePracticeSession: (session: Omit<PracticeSession, 'id' | 'played_at' | 'song_title'>) => Promise<PracticeSession>;
  listPracticeSessions: (songId?: number) => Promise<PracticeSession[]>;
  fetchYouTubeAudio: (url: string) => Promise<YouTubeAudioResult>;
  searchOnlineMidi: (query: string) => Promise<MidiSearchResult[]>;
  downloadOnlineMidi: (url: string) => Promise<Uint8Array>;
  loadBasicPitchModel: () => Promise<{ modelJson: string; weightData: Uint8Array }>;
}

declare global {
  interface Window {
    ocarinaAPI?: OcarinaBridgeAPI;
  }
}

