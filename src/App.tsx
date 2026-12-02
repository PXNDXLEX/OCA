import React, { useEffect, useState } from 'react';
import {
  Database,
  FileMusic,
  Mic,
  Moon,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import { FingeringStudio } from './components/FingeringStudio';
import { PracticeMode } from './components/PracticeMode';
import { ScoreWorkspace } from './components/ScoreWorkspace';
import { DEFAULT_APP_SETTINGS, storage } from './lib/storage';
import type { AppSettings, PracticeSession, SongRecord } from './types';

type ActiveTab = 'scores' | 'ocarina' | 'practice';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('scores');
  const [songs, setSongs] = useState<SongRecord[]>([]);
  const [activeSongId, setActiveSongId] = useState<number | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [sessions, setSessions] = useState<PracticeSession[]>([]);
  const [dbPath, setDbPath] = useState<string>('');
  const [ready, setReady] = useState(false);

  // Initial load from SQLite via IPC
  useEffect(() => {
    const load = async () => {
      const [loadedSongs, loadedSettings, loadedSessions, pathStr] = await Promise.all([
        storage.listSongs(),
        storage.getSettings(),
        storage.listPracticeSessions(),
        storage.getDbPath(),
      ]);
      setSongs(loadedSongs);
      if (loadedSongs.length > 0) setActiveSongId(loadedSongs[0].id);
      setSettings(loadedSettings);
      setSessions(loadedSessions);
      setDbPath(pathStr);
      setReady(true);
    };
    void load();
  }, []);

  // Apply Dark / Light class to root <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.theme]);

  const updateSettings = (partial: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...partial };
      void storage.saveSettings(next);
      return next;
    });
  };

  const handleSaveSong = async (
    song: Omit<SongRecord, 'id' | 'created_at' | 'updated_at'> & { id?: number }
  ): Promise<SongRecord> => {
    const saved = await storage.saveSong(song);
    const updatedList = await storage.listSongs();
    setSongs(updatedList);
    return saved;
  };

  const handleDeleteSong = async (id: number): Promise<void> => {
    await storage.deleteSong(id);
    const updatedList = await storage.listSongs();
    setSongs(updatedList);
    if (activeSongId === id) {
      setActiveSongId(updatedList[0]?.id ?? null);
    }
  };

  const handleSavePracticeSession = async (
    rec: Omit<PracticeSession, 'id' | 'played_at' | 'song_title'>
  ): Promise<void> => {
    await storage.savePracticeSession(rec);
    const updated = await storage.listPracticeSessions();
    setSessions(updated);
  };

  if (!ready) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-slate-950 text-slate-200">
        <div className="text-center">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-indigo-500 border-t-transparent" />
          <p className="mt-3 text-sm font-semibold">Cargando Ocarina Studio 12H...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen flex-col bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      {/* Modern Top Navigation Bar (responsive for desktop & Android) */}
      <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 sm:px-5 dark:border-slate-800 dark:bg-slate-900/90">
        {/* Brand */}
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-teal-500 text-white shadow-md shadow-indigo-500/25">
            <svg viewBox="0 0 24 24" className="h-5 w-5 fill-current" aria-hidden="true">
              <path d="M12 3C6.8 3 2.5 6.4 2.5 11.2c0 3.7 2.8 6.4 6.6 6.4 2.3 0 4.2-.6 5.9-1.1 2.2-.7 4.4.4 5.3-1.4 1.3-2.5 1-6.5-1.4-9.1C17.1 4.1 14.7 3 12 3zm-4 9a1.4 1.4 0 1 1 0-2.8A1.4 1.4 0 0 1 8 12zm3.5-1.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3.8 1.3a1.4 1.4 0 1 1 0-2.8 1.4 1.4 0 0 1 0 2.8z" />
            </svg>
          </div>
          <div className="hidden sm:block">
            <h1 className="text-sm font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight">
              Ocarina Studio <span className="text-indigo-500">12H</span>
            </h1>
            <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
              {storage.isDesktopElectron()
                ? 'Partituras • MIDI, MP3 & YouTube • Práctica con Micrófono'
                : 'Partituras • Bibliotecas MIDI & MP3 • Práctica con Micrófono'}
            </p>
          </div>
        </div>

        {/* Center Navigation Pills */}
        <nav className="flex items-center gap-1 rounded-2xl bg-slate-100 p-1 dark:bg-slate-800/80">
          <button
            type="button"
            onClick={() => setActiveTab('scores')}
            className={`flex items-center gap-1.5 rounded-xl px-3 sm:px-4 py-1.5 text-xs font-bold transition cursor-pointer ${
              activeTab === 'scores'
                ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-950 dark:text-indigo-400'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <FileMusic className="h-4 w-4" />
            <span>Partituras</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('ocarina')}
            className={`flex items-center gap-1.5 rounded-xl px-3 sm:px-4 py-1.5 text-xs font-bold transition cursor-pointer ${
              activeTab === 'ocarina'
                ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-950 dark:text-indigo-400'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span>Mi Ocarina</span>
            {settings.disabledMidis.length > 0 && (
              <span className="rounded-full bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-extrabold text-rose-500">
                {settings.disabledMidis.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('practice')}
            className={`flex items-center gap-1.5 rounded-xl px-3 sm:px-4 py-1.5 text-xs font-bold transition cursor-pointer ${
              activeTab === 'practice'
                ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-950 dark:text-indigo-400'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <Mic className="h-4 w-4" />
            <span>Práctica</span>
          </button>
        </nav>

        {/* Right Theme Toggle + DB indicator */}
        <div className="flex items-center gap-2">
          <div
            title={`Base de datos local: ${dbPath}`}
            className="hidden lg:flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400"
          >
            <Database className="h-3.5 w-3.5 text-emerald-500" />
            {storage.isDesktopElectron() ? 'SQLite Activa' : 'BD Local'}
          </div>

          <button
            type="button"
            onClick={() =>
              updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })
            }
            title={settings.theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
          >
            {settings.theme === 'dark' ? (
              <>
                <Sun className="h-4 w-4 text-amber-400" />
                Claro
              </>
            ) : (
              <>
                <Moon className="h-4 w-4 text-indigo-500" />
                Oscuro
              </>
            )}
          </button>
        </div>
      </header>

      {/* Active View Body */}
      <main className="flex-1 overflow-hidden">
        {activeTab === 'scores' && (
          <ScoreWorkspace
            songs={songs}
            activeSongId={activeSongId}
            settings={settings}
            onSelectSong={setActiveSongId}
            onSaveSong={handleSaveSong}
            onDeleteSong={handleDeleteSong}
            onUpdateSettings={updateSettings}
            onStartPractice={(songId) => {
              setActiveSongId(songId);
              setActiveTab('practice');
            }}
          />
        )}

        {activeTab === 'ocarina' && (
          <FingeringStudio
            disabledMidis={settings.disabledMidis}
            notationStyle={settings.notationStyle}
            onChangeDisabledMidis={(midis) => updateSettings({ disabledMidis: midis })}
          />
        )}

        {activeTab === 'practice' && (
          <PracticeMode
            songs={songs}
            initialSongId={activeSongId}
            settings={settings}
            sessions={sessions}
            onSaveSession={handleSavePracticeSession}
            onUpdateSettings={updateSettings}
          />
        )}
      </main>
    </div>
  );
};

export default App;

