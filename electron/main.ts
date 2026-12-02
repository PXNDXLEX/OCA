import { app, BrowserWindow, ipcMain, session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { OcarinaDatabase } from './db';
import { downloadOnlineMidiInMemory, searchOnlineMidiLibraries } from './midiLibrary';
import { fetchYouTubeAudioInMemory } from './youtube';

let mainWindow: BrowserWindow | null = null;
let database: OcarinaDatabase;

function resolveWasmPath(): string {
  const candidates = [
    path.join(process.resourcesPath, 'sql-wasm.wasm'),
    path.join(app.getAppPath(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
    path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 1024,
    minHeight: 700,
    title: 'Ocarina Studio 12H',
    backgroundColor: '#0b0f19',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  // Allow microphone access seamlessly for Practice Mode
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'media') {
      callback(true);
    } else {
      callback(false);
    }
  });

  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    if (permission === 'media') {
      return true;
    }
    return false;
  });

  database = new OcarinaDatabase(app.getPath('userData'));
  await database.init(resolveWasmPath());

  ipcMain.handle('db:getPath', () => database.getPath());
  ipcMain.handle('songs:list', () => database.listSongs());
  ipcMain.handle('songs:save', (_e, song) => database.saveSong(song));
  ipcMain.handle('songs:delete', (_e, id: number) => database.deleteSong(id));
  ipcMain.handle('settings:get', () => database.getSettings());
  ipcMain.handle('settings:save', (_e, settings) => database.saveSettings(settings));
  ipcMain.handle('practice:save', (_e, rec) => database.savePracticeSession(rec));
  ipcMain.handle('practice:list', (_e, songId?: number) => database.listPracticeSessions(songId));
  ipcMain.handle('youtube:fetchAudio', (_e, url: string) =>
    fetchYouTubeAudioInMemory(url, process.resourcesPath, app.getAppPath())
  );
  ipcMain.handle('midi:search', (_e, query: string) => searchOnlineMidiLibraries(query));
  ipcMain.handle('midi:download', (_e, url: string) => downloadOnlineMidiInMemory(url));

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
