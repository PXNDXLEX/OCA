import { contextBridge, ipcRenderer } from 'electron';
import type { AppSettings, OcarinaBridgeAPI, PracticeSession, SongRecord } from '../src/types';

const api: OcarinaBridgeAPI = {
  getDbPath: () => ipcRenderer.invoke('db:getPath'),
  listSongs: () => ipcRenderer.invoke('songs:list'),
  saveSong: (song: Omit<SongRecord, 'id' | 'created_at' | 'updated_at'> & { id?: number }) =>
    ipcRenderer.invoke('songs:save', song),
  deleteSong: (id: number) => ipcRenderer.invoke('songs:delete', id),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings: AppSettings) => ipcRenderer.invoke('settings:save', settings),
  savePracticeSession: (session: Omit<PracticeSession, 'id' | 'played_at' | 'song_title'>) =>
    ipcRenderer.invoke('practice:save', session),
  listPracticeSessions: (songId?: number) => ipcRenderer.invoke('practice:list', songId),
  fetchYouTubeAudio: (url: string) => ipcRenderer.invoke('youtube:fetchAudio', url),
  searchOnlineMidi: (query: string) => ipcRenderer.invoke('midi:search', query),
  downloadOnlineMidi: (url: string) => ipcRenderer.invoke('midi:download', url),
  loadBasicPitchModel: () => ipcRenderer.invoke('ai:loadBasicPitchModel'),
};

contextBridge.exposeInMainWorld('ocarinaAPI', api);

