import { parseScoreText } from './scoreParser';
import type { AppSettings, PracticeSession, SongRecord } from '../types';

const LS_SONGS_KEY = 'ocarina_studio_songs_v1';
const LS_SETTINGS_KEY = 'ocarina_studio_settings_v1';
const LS_PRACTICE_KEY = 'ocarina_studio_practice_v1';
const LS_SEEDED_KEY = 'ocarina_studio_seeded_v1';

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'dark',
  disabledMidis: [],
  displayMode: 'both',
  notationStyle: 'solfege',
  showOctave: true,
  micToleranceCents: 45,
};

function buildLocalSeedSongs(): SongRecord[] {
  const now = new Date().toISOString();
  const presets = [
    {
      id: 1,
      title: 'Estrellita (Twinkle Twinkle)',
      artist: 'Tradicional',
      bpm: 100,
      raw_text:
        'do do sol sol | la la sol:2 |\nfa fa mi mi | re re do:2 |\nsol sol fa fa | mi mi re:2 |\nsol sol fa fa | mi mi re:2 |\ndo do sol sol | la la sol:2 |\nfa fa mi mi | re re do:2',
    },
    {
      id: 2,
      title: 'Himno a la Alegría',
      artist: 'Ludwig van Beethoven',
      bpm: 108,
      raw_text:
        'mi mi fa sol | sol fa mi re | do do re mi | mi:1.5 re:0.5 re:2 |\nmi mi fa sol | sol fa mi re | do do re mi | re:1.5 do:0.5 do:2',
    },
    {
      id: 3,
      title: 'Nana de la Ocarina (Estudio Melódico)',
      artist: 'Clásico 12H',
      bpm: 92,
      raw_text:
        'si:2 re6:1 la:2 | sol:0.5 la:0.5 si:2 re6:1 la:3 |\nsi:2 re6:1 mi6:1 re6:1 | do6:2 si:0.5 la:0.5 sol:2',
    },
  ];
  return presets.map((p) => ({
    id: p.id,
    title: p.title,
    artist: p.artist,
    bpm: p.bpm,
    transpose: 0,
    raw_text: p.raw_text,
    notes_json: JSON.stringify(parseScoreText(p.raw_text).notes),
    source_type: 'preset' as const,
    created_at: now,
    updated_at: now,
  }));
}

function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeLocal<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

function ensureLocalSeeded(): void {
  try {
    if (!localStorage.getItem(LS_SEEDED_KEY)) {
      const existing = readLocal<SongRecord[]>(LS_SONGS_KEY, []);
      if (existing.length === 0) {
        writeLocal(LS_SONGS_KEY, buildLocalSeedSongs());
      }
      localStorage.setItem(LS_SEEDED_KEY, '1');
    }
  } catch {
    // ignore
  }
}

export const storage = {
  isDesktopElectron(): boolean {
    return Boolean(window.ocarinaAPI);
  },

  async getDbPath(): Promise<string> {
    if (window.ocarinaAPI) return window.ocarinaAPI.getDbPath();
    return 'Almacenamiento local del dispositivo';
  },

  async listSongs(): Promise<SongRecord[]> {
    if (window.ocarinaAPI) return window.ocarinaAPI.listSongs();
    ensureLocalSeeded();
    return readLocal<SongRecord[]>(LS_SONGS_KEY, []);
  },

  async saveSong(
    song: Omit<SongRecord, 'id' | 'created_at' | 'updated_at'> & { id?: number }
  ): Promise<SongRecord> {
    if (window.ocarinaAPI) return window.ocarinaAPI.saveSong(song);
    ensureLocalSeeded();
    const list = readLocal<SongRecord[]>(LS_SONGS_KEY, []);
    const now = new Date().toISOString();
    if (song.id) {
      const idx = list.findIndex((s) => s.id === song.id);
      if (idx >= 0) {
        const updated: SongRecord = { ...list[idx], ...song, id: song.id, updated_at: now };
        list[idx] = updated;
        writeLocal(LS_SONGS_KEY, list);
        return updated;
      }
    }
    const nextId = list.reduce((m, s) => Math.max(m, s.id), 0) + 1;
    const created: SongRecord = {
      ...song,
      id: nextId,
      created_at: now,
      updated_at: now,
    };
    list.unshift(created);
    writeLocal(LS_SONGS_KEY, list);
    return created;
  },

  async deleteSong(id: number): Promise<boolean> {
    if (window.ocarinaAPI) return window.ocarinaAPI.deleteSong(id);
    const list = readLocal<SongRecord[]>(LS_SONGS_KEY, []).filter((s) => s.id !== id);
    writeLocal(LS_SONGS_KEY, list);
    return true;
  },

  async getSettings(): Promise<AppSettings> {
    if (window.ocarinaAPI) return window.ocarinaAPI.getSettings();
    return { ...DEFAULT_APP_SETTINGS, ...readLocal<Partial<AppSettings>>(LS_SETTINGS_KEY, {}) };
  },

  async saveSettings(settings: AppSettings): Promise<boolean> {
    if (window.ocarinaAPI) return window.ocarinaAPI.saveSettings(settings);
    writeLocal(LS_SETTINGS_KEY, settings);
    return true;
  },

  async savePracticeSession(
    session: Omit<PracticeSession, 'id' | 'played_at' | 'song_title'>
  ): Promise<PracticeSession> {
    if (window.ocarinaAPI) return window.ocarinaAPI.savePracticeSession(session);
    const list = readLocal<PracticeSession[]>(LS_PRACTICE_KEY, []);
    const rec: PracticeSession = {
      ...session,
      id: list.length + 1,
      played_at: new Date().toISOString(),
    };
    list.unshift(rec);
    writeLocal(LS_PRACTICE_KEY, list.slice(0, 30));
    return rec;
  },

  async listPracticeSessions(songId?: number): Promise<PracticeSession[]> {
    if (window.ocarinaAPI) return window.ocarinaAPI.listPracticeSessions(songId);
    const list = readLocal<PracticeSession[]>(LS_PRACTICE_KEY, []);
    return songId ? list.filter((x) => x.song_id === songId) : list;
  },
};
