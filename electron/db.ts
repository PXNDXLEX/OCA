import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database } from 'sql.js';
import type { AppSettings, PracticeSession, SongRecord } from '../src/types';

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  disabledMidis: [],
  displayMode: 'both',
  notationStyle: 'solfege',
  showOctave: true,
  micToleranceCents: 45,
};

const SEED_SONGS = [
  {
    title: 'Estrellita (Twinkle Twinkle)',
    artist: 'Tradicional',
    bpm: 100,
    transpose: 0,
    source_type: 'preset' as const,
    raw_text:
      'do do sol sol | la la sol:2 |\nfa fa mi mi | re re do:2 |\nsol sol fa fa | mi mi re:2 |\nsol sol fa fa | mi mi re:2 |\ndo do sol sol | la la sol:2 |\nfa fa mi mi | re re do:2',
    notes_json: JSON.stringify([
      { id: 's1-1', midi: 72, duration: 1 },
      { id: 's1-2', midi: 72, duration: 1 },
      { id: 's1-3', midi: 79, duration: 1 },
      { id: 's1-4', midi: 79, duration: 1, measureEnd: true },
      { id: 's1-5', midi: 81, duration: 1 },
      { id: 's1-6', midi: 81, duration: 1 },
      { id: 's1-7', midi: 79, duration: 2, measureEnd: true, lineBreakAfter: true },
      { id: 's1-8', midi: 77, duration: 1 },
      { id: 's1-9', midi: 77, duration: 1 },
      { id: 's1-10', midi: 76, duration: 1 },
      { id: 's1-11', midi: 76, duration: 1, measureEnd: true },
      { id: 's1-12', midi: 74, duration: 1 },
      { id: 's1-13', midi: 74, duration: 1 },
      { id: 's1-14', midi: 72, duration: 2, measureEnd: true, lineBreakAfter: true },
      { id: 's1-15', midi: 79, duration: 1 },
      { id: 's1-16', midi: 79, duration: 1 },
      { id: 's1-17', midi: 77, duration: 1 },
      { id: 's1-18', midi: 77, duration: 1, measureEnd: true },
      { id: 's1-19', midi: 76, duration: 1 },
      { id: 's1-20', midi: 76, duration: 1 },
      { id: 's1-21', midi: 74, duration: 2, measureEnd: true, lineBreakAfter: true },
      { id: 's1-22', midi: 79, duration: 1 },
      { id: 's1-23', midi: 79, duration: 1 },
      { id: 's1-24', midi: 77, duration: 1 },
      { id: 's1-25', midi: 77, duration: 1, measureEnd: true },
      { id: 's1-26', midi: 76, duration: 1 },
      { id: 's1-27', midi: 76, duration: 1 },
      { id: 's1-28', midi: 74, duration: 2, measureEnd: true, lineBreakAfter: true },
      { id: 's1-29', midi: 72, duration: 1 },
      { id: 's1-30', midi: 72, duration: 1 },
      { id: 's1-31', midi: 79, duration: 1 },
      { id: 's1-32', midi: 79, duration: 1, measureEnd: true },
      { id: 's1-33', midi: 81, duration: 1 },
      { id: 's1-34', midi: 81, duration: 1 },
      { id: 's1-35', midi: 79, duration: 2, measureEnd: true, lineBreakAfter: true },
      { id: 's1-36', midi: 77, duration: 1 },
      { id: 's1-37', midi: 77, duration: 1 },
      { id: 's1-38', midi: 76, duration: 1 },
      { id: 's1-39', midi: 76, duration: 1, measureEnd: true },
      { id: 's1-40', midi: 74, duration: 1 },
      { id: 's1-41', midi: 74, duration: 1 },
      { id: 's1-42', midi: 72, duration: 2 },
    ]),
  },
  {
    title: 'Himno a la Alegría',
    artist: 'Ludwig van Beethoven',
    bpm: 108,
    transpose: 0,
    source_type: 'preset' as const,
    raw_text:
      'mi mi fa sol | sol fa mi re | do do re mi | mi:1.5 re:0.5 re:2 |\nmi mi fa sol | sol fa mi re | do do re mi | re:1.5 do:0.5 do:2',
    notes_json: JSON.stringify([
      { id: 's2-1', midi: 76, duration: 1 },
      { id: 's2-2', midi: 76, duration: 1 },
      { id: 's2-3', midi: 77, duration: 1 },
      { id: 's2-4', midi: 79, duration: 1, measureEnd: true },
      { id: 's2-5', midi: 79, duration: 1 },
      { id: 's2-6', midi: 77, duration: 1 },
      { id: 's2-7', midi: 76, duration: 1 },
      { id: 's2-8', midi: 74, duration: 1, measureEnd: true },
      { id: 's2-9', midi: 72, duration: 1 },
      { id: 's2-10', midi: 72, duration: 1 },
      { id: 's2-11', midi: 74, duration: 1 },
      { id: 's2-12', midi: 76, duration: 1, measureEnd: true },
      { id: 's2-13', midi: 76, duration: 1.5 },
      { id: 's2-14', midi: 74, duration: 0.5 },
      { id: 's2-15', midi: 74, duration: 2, measureEnd: true, lineBreakAfter: true },
      { id: 's2-16', midi: 76, duration: 1 },
      { id: 's2-17', midi: 76, duration: 1 },
      { id: 's2-18', midi: 77, duration: 1 },
      { id: 's2-19', midi: 79, duration: 1, measureEnd: true },
      { id: 's2-20', midi: 79, duration: 1 },
      { id: 's2-21', midi: 77, duration: 1 },
      { id: 's2-22', midi: 76, duration: 1 },
      { id: 's2-23', midi: 74, duration: 1, measureEnd: true },
      { id: 's2-24', midi: 72, duration: 1 },
      { id: 's2-25', midi: 72, duration: 1 },
      { id: 's2-26', midi: 74, duration: 1 },
      { id: 's2-27', midi: 76, duration: 1, measureEnd: true },
      { id: 's2-28', midi: 74, duration: 1.5 },
      { id: 's2-29', midi: 72, duration: 0.5 },
      { id: 's2-30', midi: 72, duration: 2 },
    ]),
  },
  {
    title: 'Nana de la Ocarina (Estudio Melódico)',
    artist: 'Clásico 12H',
    bpm: 92,
    transpose: 0,
    source_type: 'preset' as const,
    raw_text:
      'si:2 re6:1 la:2 | sol:0.5 la:0.5 si:2 re6:1 la:3 |\nsi:2 re6:1 mi6:1 re6:1 | do6:2 si:0.5 la:0.5 sol:2',
    notes_json: JSON.stringify([
      { id: 's3-1', midi: 83, duration: 2 },
      { id: 's3-2', midi: 86, duration: 1 },
      { id: 's3-3', midi: 81, duration: 2, measureEnd: true },
      { id: 's3-4', midi: 79, duration: 0.5 },
      { id: 's3-5', midi: 81, duration: 0.5 },
      { id: 's3-6', midi: 83, duration: 2 },
      { id: 's3-7', midi: 86, duration: 1 },
      { id: 's3-8', midi: 81, duration: 3, measureEnd: true, lineBreakAfter: true },
      { id: 's3-9', midi: 83, duration: 2 },
      { id: 's3-10', midi: 86, duration: 1 },
      { id: 's3-11', midi: 88, duration: 1 },
      { id: 's3-12', midi: 86, duration: 1, measureEnd: true },
      { id: 's3-13', midi: 84, duration: 2 },
      { id: 's3-14', midi: 83, duration: 0.5 },
      { id: 's3-15', midi: 81, duration: 0.5 },
      { id: 's3-16', midi: 79, duration: 2 },
    ]),
  },
];

export class OcarinaDatabase {
  private db!: Database;
  private dbPath: string;

  constructor(userDataDir: string) {
    fs.mkdirSync(userDataDir, { recursive: true });
    this.dbPath = path.join(userDataDir, 'ocarina_studio.db');
  }

  getPath(): string {
    return this.dbPath;
  }

  async init(wasmPath: string): Promise<void> {
    const SQL = await initSqlJs({
      locateFile: () => wasmPath,
    });

    if (fs.existsSync(this.dbPath)) {
      const fileBuffer = fs.readFileSync(this.dbPath);
      this.db = new SQL.Database(fileBuffer);
    } else {
      this.db = new SQL.Database();
    }

    this.db.run(`
      CREATE TABLE IF NOT EXISTS songs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        artist TEXT NOT NULL DEFAULT '',
        bpm INTEGER NOT NULL DEFAULT 100,
        transpose INTEGER NOT NULL DEFAULT 0,
        raw_text TEXT NOT NULL DEFAULT '',
        notes_json TEXT NOT NULL DEFAULT '[]',
        source_type TEXT NOT NULL DEFAULT 'manual',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS practice_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        song_id INTEGER NOT NULL,
        score_percent REAL NOT NULL,
        hits INTEGER NOT NULL,
        total_notes INTEGER NOT NULL,
        bpm INTEGER NOT NULL,
        mode TEXT NOT NULL DEFAULT 'rhythm',
        played_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    const seededRes = this.db.exec("SELECT value FROM settings WHERE key = 'initialized'");
    if (seededRes.length === 0) {
      for (const s of SEED_SONGS) {
        this.db.run(
          `INSERT INTO songs (title, artist, bpm, transpose, raw_text, notes_json, source_type)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [s.title, s.artist, s.bpm, s.transpose, s.raw_text, s.notes_json, s.source_type]
        );
      }
      this.db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('initialized', '1')");
      this.db.run(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('app_settings', ?)",
        [JSON.stringify(DEFAULT_SETTINGS)]
      );
      this.persist();
    }
  }

  private persist(): void {
    const data = this.db.export();
    const tmpPath = `${this.dbPath}.tmp`;
    fs.writeFileSync(tmpPath, Buffer.from(data));
    fs.renameSync(tmpPath, this.dbPath);
  }

  private mapRows<T>(query: string, params: unknown[] = []): T[] {
    const stmt = this.db.prepare(query);
    stmt.bind(params as (string | number | null | Uint8Array)[]);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    stmt.free();
    return rows;
  }

  listSongs(): SongRecord[] {
    return this.mapRows<SongRecord>('SELECT * FROM songs ORDER BY updated_at DESC, id DESC');
  }

  saveSong(
    song: Omit<SongRecord, 'id' | 'created_at' | 'updated_at'> & { id?: number }
  ): SongRecord {
    const now = new Date().toISOString();
    if (song.id && song.id > 0) {
      this.db.run(
        `UPDATE songs
         SET title = ?, artist = ?, bpm = ?, transpose = ?, raw_text = ?, notes_json = ?, source_type = ?, updated_at = ?
         WHERE id = ?`,
        [
          song.title,
          song.artist,
          song.bpm,
          song.transpose,
          song.raw_text,
          song.notes_json,
          song.source_type,
          now,
          song.id,
        ]
      );
      this.persist();
      return this.mapRows<SongRecord>('SELECT * FROM songs WHERE id = ?', [song.id])[0];
    }

    this.db.run(
      `INSERT INTO songs (title, artist, bpm, transpose, raw_text, notes_json, source_type, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        song.title,
        song.artist,
        song.bpm,
        song.transpose,
        song.raw_text,
        song.notes_json,
        song.source_type,
        now,
        now,
      ]
    );
    const idRow = this.mapRows<{ id: number }>('SELECT last_insert_rowid() as id')[0];
    this.persist();
    return this.mapRows<SongRecord>('SELECT * FROM songs WHERE id = ?', [idRow.id])[0];
  }

  deleteSong(id: number): boolean {
    this.db.run('DELETE FROM practice_sessions WHERE song_id = ?', [id]);
    this.db.run('DELETE FROM songs WHERE id = ?', [id]);
    this.persist();
    return true;
  }

  getSettings(): AppSettings {
    const rows = this.mapRows<{ value: string }>(
      "SELECT value FROM settings WHERE key = 'app_settings'"
    );
    if (rows.length === 0) return { ...DEFAULT_SETTINGS };
    try {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(rows[0].value) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  saveSettings(settings: AppSettings): boolean {
    this.db.run(
      "INSERT OR REPLACE INTO settings (key, value) VALUES ('app_settings', ?)",
      [JSON.stringify(settings)]
    );
    this.persist();
    return true;
  }

  savePracticeSession(
    session: Omit<PracticeSession, 'id' | 'played_at' | 'song_title'>
  ): PracticeSession {
    const now = new Date().toISOString();
    this.db.run(
      `INSERT INTO practice_sessions (song_id, score_percent, hits, total_notes, bpm, mode, played_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        session.song_id,
        session.score_percent,
        session.hits,
        session.total_notes,
        session.bpm,
        session.mode,
        now,
      ]
    );
    const idRow = this.mapRows<{ id: number }>('SELECT last_insert_rowid() as id')[0];
    this.persist();
    return this.mapRows<PracticeSession>(
      `SELECT ps.*, s.title as song_title
       FROM practice_sessions ps
       LEFT JOIN songs s ON s.id = ps.song_id
       WHERE ps.id = ?`,
      [idRow.id]
    )[0];
  }

  listPracticeSessions(songId?: number): PracticeSession[] {
    if (songId) {
      return this.mapRows<PracticeSession>(
        `SELECT ps.*, s.title as song_title
         FROM practice_sessions ps
         LEFT JOIN songs s ON s.id = ps.song_id
         WHERE ps.song_id = ?
         ORDER BY ps.played_at DESC LIMIT 30`,
        [songId]
      );
    }
    return this.mapRows<PracticeSession>(
      `SELECT ps.*, s.title as song_title
       FROM practice_sessions ps
       LEFT JOIN songs s ON s.id = ps.song_id
       ORDER BY ps.played_at DESC LIMIT 30`
    );
  }
}
