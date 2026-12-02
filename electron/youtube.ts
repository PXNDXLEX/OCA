import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { YouTubeAudioResult } from '../src/types';

const MAX_DURATION_SEC = 900; // 15 minutes safety cap
const MAX_AUDIO_BYTES = 45 * 1024 * 1024; // 45 MB RAM cap

export function validateYouTubeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Ingresa un enlace de YouTube válido.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('El enlace no tiene un formato de URL válido.');
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const allowedHosts = new Set([
    'youtube.com',
    'm.youtube.com',
    'music.youtube.com',
    'youtu.be',
  ]);
  if (!allowedHosts.has(host)) {
    throw new Error('Por favor pega un enlace válido de YouTube (youtube.com o youtu.be).');
  }
  return parsed.toString();
}

export function resolveYtDlpPath(resourcesPath: string, appPath: string): string {
  const candidates = [
    path.join(resourcesPath, 'bin', 'yt-dlp.exe'),
    path.join(appPath, 'resources', 'bin', 'yt-dlp.exe'),
    path.join(__dirname, '..', 'resources', 'bin', 'yt-dlp.exe'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error(
    'No se encontró el motor de audio de YouTube (yt-dlp.exe). Reinstala o recompila la aplicación.'
  );
}

function runMetadata(ytDlpPath: string, url: string): Promise<{
  title: string;
  artist: string;
  durationSec: number;
  isLive: boolean;
}> {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      ytDlpPath,
      ['--dump-single-json', '--no-playlist', '--no-warnings', '--skip-download', url],
      { windowsHide: true }
    );

    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    const timeout = setTimeout(() => {
      proc.kill();
      reject(new Error('Tiempo de espera agotado al consultar el video de YouTube.'));
    }, 30000);

    proc.stdout.on('data', (chunk: Buffer) => outChunks.push(chunk));
    proc.stderr.on('data', (chunk: Buffer) => errChunks.push(chunk));

    proc.on('error', (err) => {
      clearTimeout(timeout);
      reject(new Error(`Error al iniciar yt-dlp: ${err.message}`));
    });

    proc.on('close', (code) => {
      clearTimeout(timeout);
      if (code !== 0) {
        const stderr = Buffer.concat(errChunks).toString('utf8').trim();
        reject(
          new Error(
            stderr
              ? `No se pudo leer el video de YouTube: ${stderr.split('\n')[0]}`
              : 'No se pudo obtener la información del video de YouTube.'
          )
        );
        return;
      }

      try {
        const meta = JSON.parse(Buffer.concat(outChunks).toString('utf8')) as {
          title?: string;
          uploader?: string;
          channel?: string;
          artist?: string;
          duration?: number;
          is_live?: boolean;
        };
        resolve({
          title: meta.title || 'Canción de YouTube',
          artist: meta.artist || meta.uploader || meta.channel || 'YouTube',
          durationSec: typeof meta.duration === 'number' ? meta.duration : 0,
          isLive: Boolean(meta.is_live),
        });
      } catch {
        reject(new Error('No se pudieron leer los metadatos del video de YouTube.'));
      }
    });
  });
}

function streamAudioToMemory(ytDlpPath: string, url: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      ytDlpPath,
      [
        '-f',
        'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio',
        '--no-playlist',
        '--no-part',
        '--no-cache-dir',
        '--no-warnings',
        '-o',
        '-',
        url,
      ],
      { windowsHide: true }
    );

    const chunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    let totalBytes = 0;
    let aborted = false;

    const timeout = setTimeout(() => {
      aborted = true;
      proc.kill();
      reject(new Error('Tiempo de espera agotado al recibir el audio de YouTube.'));
    }, 90000);

    proc.stdout.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_AUDIO_BYTES) {
        aborted = true;
        proc.kill();
        clearTimeout(timeout);
        reject(new Error('El audio del video supera el límite de 45 MB en memoria.'));
        return;
      }
      chunks.push(chunk);
    });

    proc.stderr.on('data', (chunk: Buffer) => errChunks.push(chunk));

    proc.on('error', (err) => {
      clearTimeout(timeout);
      if (!aborted) reject(new Error(`Error de lectura de audio: ${err.message}`));
    });

    proc.on('close', (code) => {
      clearTimeout(timeout);
      if (aborted) return;
      if (code !== 0 || totalBytes === 0) {
        const stderr = Buffer.concat(errChunks).toString('utf8').trim();
        reject(
          new Error(
            stderr
              ? `Error al escuchar el audio de YouTube: ${stderr.split('\n').pop()}`
              : 'No se pudo obtener el flujo de audio de este video.'
          )
        );
        return;
      }
      const buf = Buffer.concat(chunks, totalBytes);
      resolve(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
    });
  });
}

/**
 * Streams audio from a YouTube video directly into RAM (zero files written to disk)
 * so the renderer can detect instruments/tones and save ONLY the resulting sheet music.
 */
export async function fetchYouTubeAudioInMemory(
  rawUrl: string,
  resourcesPath: string,
  appPath: string
): Promise<YouTubeAudioResult> {
  const url = validateYouTubeUrl(rawUrl);
  const ytDlpPath = resolveYtDlpPath(resourcesPath, appPath);

  const meta = await runMetadata(ytDlpPath, url);
  if (meta.isLive) {
    throw new Error('No se pueden analizar transmisiones en vivo. Usa un video normal de YouTube.');
  }
  if (meta.durationSec > MAX_DURATION_SEC) {
    throw new Error(
      `El video dura ${Math.round(meta.durationSec / 60)} minutos. Por favor usa videos de hasta 15 minutos.`
    );
  }

  const audioData = await streamAudioToMemory(ytDlpPath, url);

  return {
    title: meta.title,
    artist: meta.artist,
    durationSec: meta.durationSec,
    audioData,
  };
}

