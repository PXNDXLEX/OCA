import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { MidiSearchResult } from '../types';

const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'bitmidi.com',
  'www.bitmidi.com',
  'midiworld.com',
  'www.midiworld.com',
  'midis101.com',
  'www.midis101.com',
  'midilatino.net',
  'www.midilatino.net',
  'raw.githubusercontent.com',
]);

function stripAccents(str: string): string {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/%20/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toTitleCase(str: string): string {
  return str
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function cleanMidiTitle(raw: string, fallbackArtist = 'Biblioteca MIDI'): {
  title: string;
  artist: string;
} {
  const noExt = decodeHtmlEntities(raw)
    .replace(/\.midi?$/i, '')
    .replace(/^(?:spanish|espagnol(?:\s+portugais)?|latino|cl[aá]sica\s+mejicana)\s+/i, '')
    .replace(/_/g, ' ')
    .replace(/\s{2,}/g, ' - ')
    .trim();

  const parenMatch = noExt.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  if (parenMatch && !/^\d+$/.test(parenMatch[2].trim())) {
    return { title: parenMatch[1].trim(), artist: parenMatch[2].trim() };
  }

  const dashIdx = noExt.indexOf(' - ');
  if (dashIdx > 0) {
    return {
      artist: noExt.slice(0, dashIdx).trim(),
      title: noExt.slice(dashIdx + 3).trim(),
    };
  }
  return { title: noExt, artist: fallbackArtist };
}

async function nativeGetText(url: string): Promise<string | null> {
  try {
    const res = await CapacitorHttp.get({
      url,
      headers: { 'User-Agent': 'OcarinaStudio12H/1.0' },
      responseType: 'text',
      connectTimeout: 9000,
      readTimeout: 9000,
    });
    if (res.status < 200 || res.status >= 300) return null;
    return typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
  } catch {
    return null;
  }
}

async function nativeGetJson<T>(url: string): Promise<T | null> {
  try {
    const res = await CapacitorHttp.get({
      url,
      headers: { 'User-Agent': 'OcarinaStudio12H/1.0' },
      responseType: 'json',
      connectTimeout: 9000,
      readTimeout: 9000,
    });
    if (res.status < 200 || res.status >= 300) return null;
    return (typeof res.data === 'string' ? JSON.parse(res.data) : res.data) as T;
  } catch {
    return null;
  }
}

// ---------- Native Android/Capacitor HTTP search across all 5 libraries ----------

interface MidisayaEntry {
  path: string;
  title: string;
  artist: string;
  normSearch: string;
  hasMelodyTag: boolean;
}
let midisayaNativeCache: MidisayaEntry[] | null = null;

async function searchMidisayaNative(query: string): Promise<MidiSearchResult[]> {
  if (!midisayaNativeCache) {
    const json = await nativeGetJson<{ tree?: Array<{ path: string; type: string }> }>(
      'https://api.github.com/repos/wachin/midisaya/git/trees/main?recursive=1'
    );
    if (!json?.tree) return [];
    midisayaNativeCache = json.tree
      .filter((x) => x.type === 'blob' && /\.mid$/i.test(x.path))
      .map((x) => {
        const parts = x.path.split('/');
        const fileName = parts[parts.length - 1];
        const folderArtist =
          parts.length >= 3 && parts[0] === 'Autores' ? parts[1] : 'Música Cristiana';
        const hasMelodyTag = /\)M\.mid$/i.test(fileName) || /CM\.mid$/i.test(fileName);
        const cleaned = fileName
          .replace(/\.midi?$/i, '')
          .replace(/\([^)]*🎹[^)]*\)[A-Za-z]*$/u, '')
          .replace(/\([^)]*MIDI[^)]*\)[A-Za-z]*$/i, '')
          .trim();
        let title = cleaned;
        let artist = folderArtist;
        const dashIdx = cleaned.lastIndexOf(' - ');
        if (dashIdx > 0) {
          title = cleaned.slice(0, dashIdx).trim();
          const afterDash = cleaned.slice(dashIdx + 3).trim();
          if (afterDash && !/^(no conocido|desconocido|d\.?\s*r\.?\s*a\.?)$/i.test(afterDash)) {
            artist = afterDash;
          }
        }
        return {
          path: x.path,
          title: hasMelodyTag ? `${title} (Melodía)` : title,
          artist,
          normSearch: stripAccents(`${title} ${artist} ${folderArtist}`).toLowerCase(),
          hasMelodyTag,
        };
      });
  }

  const normQ = stripAccents(query).toLowerCase().trim();
  const words = normQ.split(/\s+/).filter((w) => w.length >= 2);
  if (words.length === 0) return [];

  const scored: Array<{ entry: MidisayaEntry; score: number }> = [];
  for (const entry of midisayaNativeCache) {
    let matches = 0;
    for (const w of words) {
      if (entry.normSearch.includes(w)) matches++;
    }
    if (matches === 0) continue;
    if (words.length >= 2 && matches < Math.ceil(words.length * 0.6)) continue;
    let score = matches * 4;
    if (entry.normSearch.includes(normQ)) score += 6;
    if (entry.hasMelodyTag) score += 2.5;
    scored.push({ entry, score });
  }
  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, 20).map(({ entry }) => ({
    id: `ms-${entry.path}`,
    title: entry.title,
    artist: entry.artist,
    source: 'Midisaya' as const,
    downloadUrl: `https://raw.githubusercontent.com/wachin/midisaya/main/${entry.path
      .split('/')
      .map((s) => encodeURIComponent(s))
      .join('/')}`,
  }));
}

interface MidiLatinoArtist {
  param: string;
  name: string;
  normName: string;
}
let mlCache: MidiLatinoArtist[] | null = null;

async function searchMidiLatinoNative(query: string): Promise<MidiSearchResult[]> {
  if (!mlCache) {
    const html = await nativeGetText('https://midilatino.net/');
    if (!html) return [];
    const list: MidiLatinoArtist[] = [];
    const regex = /href=["']\?p=([^"']+)["'][^>]*>([^<]+)</gi;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(html)) !== null) {
      const name = decodeHtmlEntities(m[2]);
      if (!name || /privacy/i.test(name)) continue;
      list.push({ param: m[1], name, normName: stripAccents(name).toLowerCase() });
    }
    mlCache = list;
  }

  const normQ = stripAccents(query).toLowerCase().trim();
  const words = normQ.split(/\s+/).filter((w) => w.length >= 2);
  const matched = mlCache
    .filter(
      (a) =>
        a.normName.includes(normQ) ||
        normQ.includes(a.normName) ||
        words.some((w) => w.length >= 3 && a.normName.includes(w))
    )
    .slice(0, 4);

  if (matched.length === 0) return [];

  const lists = await Promise.all(
    matched.map(async (artist) => {
      const html = await nativeGetText(`https://midilatino.net/?p=${artist.param}`);
      if (!html) return [] as MidiSearchResult[];
      const out: MidiSearchResult[] = [];
      const seen = new Set<string>();
      const regex = /href=["'](mid\/([^"'?]+\.mid))["']/gi;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(html)) !== null) {
        const relPath = m[1];
        if (seen.has(relPath)) continue;
        seen.add(relPath);
        const fileName = decodeURIComponent(m[2]);
        out.push({
          id: `ml-${artist.param}-${fileName}`,
          title: toTitleCase(fileName.replace(/\.mid$/i, '')),
          artist: artist.name,
          source: 'MidiLatino',
          downloadUrl: `https://midilatino.net/${relPath}`,
        });
      }
      return out;
    })
  );

  return lists.flat().slice(0, 20);
}

async function fetchMidis101Native(query: string): Promise<MidiSearchResult[]> {
  const html = await nativeGetText(
    `https://www.midis101.com/search/${encodeURIComponent(stripAccents(query).trim())}`
  );
  if (!html) return [];
  const results: MidiSearchResult[] = [];
  const seen = new Set<string>();
  const regex = /href=["']\/free-midi\/([^"']+)["'][^>]*>([^<]+)</gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(html)) !== null) {
    const slug = m[1];
    if (seen.has(slug)) continue;
    seen.add(slug);
    const parsed = cleanMidiTitle(m[2], 'Midis101');
    results.push({
      id: `m101-${slug}`,
      title: parsed.title,
      artist: parsed.artist,
      source: 'Midis101',
      downloadUrl: `https://www.midis101.com/download/${slug}`,
    });
    if (results.length >= 16) break;
  }
  return results;
}

async function searchMidis101Native(query: string): Promise<MidiSearchResult[]> {
  const direct = await fetchMidis101Native(query);
  if (direct.length >= 4) return direct;
  const words = stripAccents(query).trim().split(/\s+/).filter((w) => w.length >= 4);
  if (words.length <= 1) return direct;
  const longest = [...words].sort((a, b) => b.length - a.length)[0];
  const extra = await fetchMidis101Native(longest);
  const map = new Map<string, MidiSearchResult>();
  for (const item of [...direct, ...extra]) map.set(item.id, item);
  return Array.from(map.values());
}

async function fetchMidiWorldNative(query: string): Promise<MidiSearchResult[]> {
  const html = await nativeGetText(
    `https://www.midiworld.com/search/?q=${encodeURIComponent(stripAccents(query).trim())}`
  );
  if (!html) return [];
  const results: MidiSearchResult[] = [];
  const seen = new Set<string>();
  const liRegex = /<li[^>]*>([\s\S]*?)<\/li>/gi;
  let m: RegExpExecArray | null;
  while ((m = liRegex.exec(html)) !== null) {
    const block = m[1];
    const linkMatch = block.match(
      /href=["'](https?:\/\/(?:www\.)?midiworld\.com\/download\/(\d+))["']/i
    );
    if (!linkMatch) continue;
    const id = `mw-${linkMatch[2]}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const before = block
      .slice(0, linkMatch.index)
      .replace(/<a\b[^>]*$/i, '')
      .replace(/<[^>]+>/g, '');
    const cleanLabel = decodeHtmlEntities(before).replace(/\s*-\s*$/, '').trim();
    if (!cleanLabel) continue;
    const parsed = cleanMidiTitle(cleanLabel, 'MidiWorld');
    results.push({
      id,
      title: parsed.title,
      artist: parsed.artist,
      source: 'MidiWorld',
      downloadUrl: linkMatch[1],
    });
    if (results.length >= 16) break;
  }
  return results;
}

async function searchMidiWorldNative(query: string): Promise<MidiSearchResult[]> {
  const direct = await fetchMidiWorldNative(query);
  if (direct.length >= 3) return direct;
  const words = stripAccents(query).trim().split(/\s+/).filter((w) => w.length >= 3);
  if (words.length <= 1) return direct;
  const longest = [...words].sort((a, b) => b.length - a.length)[0];
  const terms = Array.from(new Set([words[0], longest])).slice(0, 2);
  const extra = await Promise.all(terms.map((w) => fetchMidiWorldNative(w)));
  const map = new Map<string, MidiSearchResult>();
  for (const item of [...direct, ...extra.flat()]) map.set(item.id, item);
  return Array.from(map.values());
}

async function searchBitMidiNative(query: string): Promise<MidiSearchResult[]> {
  const json = await nativeGetJson<{
    result?: { results?: Array<{ id: number; name: string; downloadUrl?: string }> };
  }>(`https://bitmidi.com/api/midi/search?q=${encodeURIComponent(stripAccents(query).trim())}`);
  const items = json?.result?.results ?? [];
  return items.slice(0, 15).map((item) => {
    const parsed = cleanMidiTitle(item.name || `MIDI ${item.id}`, 'BitMidi');
    const dlPath = item.downloadUrl || `/uploads/${item.id}.mid`;
    return {
      id: `bm-${item.id}`,
      title: parsed.title,
      artist: parsed.artist,
      source: 'BitMidi' as const,
      downloadUrl: dlPath.startsWith('http') ? dlPath : `https://bitmidi.com${dlPath}`,
    };
  });
}

function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export const midiClient = {
  isSupported(): boolean {
    return Boolean(window.ocarinaAPI?.searchOnlineMidi) || Capacitor.isNativePlatform();
  },

  async search(query: string): Promise<MidiSearchResult[]> {
    if (window.ocarinaAPI?.searchOnlineMidi) {
      return window.ocarinaAPI.searchOnlineMidi(query);
    }

    const trimmed = query.trim();
    if (!trimmed) return [];

    const [ms, ml, m101, mw, bm] = await Promise.all([
      searchMidisayaNative(trimmed),
      searchMidiLatinoNative(trimmed),
      searchMidis101Native(trimmed),
      searchMidiWorldNative(trimmed),
      searchBitMidiNative(trimmed),
    ]);

    const combined = [...ms, ...ml, ...m101, ...mw, ...bm];
    const normFull = stripAccents(trimmed).toLowerCase();
    const terms = normFull.split(/\s+/).filter(Boolean);

    combined.sort((a, b) => {
      const hayA = stripAccents(`${a.title} ${a.artist}`).toLowerCase();
      const hayB = stripAccents(`${b.title} ${b.artist}`).toLowerCase();
      const scoreA =
        (hayA.includes(normFull) ? 5 : 0) +
        terms.reduce((acc, t) => acc + (hayA.includes(t) ? 2 : 0), 0) +
        (a.source === 'Midisaya'
          ? a.title.includes('(Melodía)')
            ? 1.0
            : 0.6
          : a.source === 'MidiLatino'
            ? 0.5
            : 0);
      const scoreB =
        (hayB.includes(normFull) ? 5 : 0) +
        terms.reduce((acc, t) => acc + (hayB.includes(t) ? 2 : 0), 0) +
        (b.source === 'Midisaya'
          ? b.title.includes('(Melodía)')
            ? 1.0
            : 0.6
          : b.source === 'MidiLatino'
            ? 0.5
            : 0);
      return scoreB - scoreA;
    });

    return combined.slice(0, 40);
  },

  async download(rawUrl: string): Promise<Uint8Array> {
    if (window.ocarinaAPI?.downloadOnlineMidi) {
      return window.ocarinaAPI.downloadOnlineMidi(rawUrl);
    }

    const parsed = new URL(rawUrl);
    if (!ALLOWED_DOWNLOAD_HOSTS.has(parsed.hostname.toLowerCase())) {
      throw new Error('Origen MIDI no permitido.');
    }

    const res = await CapacitorHttp.get({
      url: parsed.toString(),
      headers: { 'User-Agent': 'OcarinaStudio12H/1.0' },
      responseType: 'arraybuffer',
      connectTimeout: 15000,
      readTimeout: 15000,
    });

    if (res.status < 200 || res.status >= 300) {
      throw new Error(`No se pudo descargar el MIDI (HTTP ${res.status}).`);
    }

    let bytes: Uint8Array;
    if (typeof res.data === 'string') {
      bytes = base64ToUint8Array(res.data);
    } else if (res.data instanceof ArrayBuffer) {
      bytes = new Uint8Array(res.data);
    } else if (ArrayBuffer.isView(res.data)) {
      bytes = new Uint8Array(res.data.buffer, res.data.byteOffset, res.data.byteLength);
    } else {
      throw new Error('Formato de respuesta MIDI no reconocido.');
    }

    if (
      bytes.length < 14 ||
      bytes[0] !== 0x4d ||
      bytes[1] !== 0x54 ||
      bytes[2] !== 0x68 ||
      bytes[3] !== 0x64
    ) {
      throw new Error('El archivo recibido no es un archivo MIDI (.mid) válido.');
    }
    return bytes;
  },
};

