import type { MidiSearchResult } from '../src/types';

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
  let noExt = decodeHtmlEntities(raw)
    .replace(/\.midi?$/i, '')
    .replace(/^(?:spanish|espagnol(?:\s+portugais)?|latino|cl[aá]sica\s+mejicana)\s+/i, '')
    .replace(/_/g, ' ')
    .replace(/\s{2,}/g, ' - ')
    .trim();

  // Pattern: "Song Name (Artist Name)" from MidiWorld
  const parenMatch = noExt.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  if (parenMatch && !/^\d+$/.test(parenMatch[2].trim())) {
    return { title: parenMatch[1].trim(), artist: parenMatch[2].trim() };
  }

  // Pattern: "Artist - Song Name"
  const dashIdx = noExt.indexOf(' - ');
  if (dashIdx > 0) {
    return {
      artist: noExt.slice(0, dashIdx).trim(),
      title: noExt.slice(dashIdx + 3).trim(),
    };
  }
  return { title: noExt, artist: fallbackArtist };
}

// ---------- Source 0: Midisaya (6,440+ Christian / Alabanza / Adoración Spanish MIDIs) ----------

interface MidisayaEntry {
  path: string;
  title: string;
  artist: string;
  normSearch: string;
  hasMelodyTag: boolean;
}

let midisayaCache: MidisayaEntry[] | null = null;
let midisayaCacheTime = 0;

function parseMidisayaPath(filePath: string): MidisayaEntry {
  const parts = filePath.split('/');
  const fileName = parts[parts.length - 1];
  const folderArtist = parts.length >= 3 && parts[0] === 'Autores' ? parts[1] : 'Música Cristiana';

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
    path: filePath,
    title: hasMelodyTag ? `${title} (Melodía)` : title,
    artist,
    normSearch: stripAccents(`${title} ${artist} ${folderArtist}`).toLowerCase(),
    hasMelodyTag,
  };
}

async function getMidisayaIndex(): Promise<MidisayaEntry[]> {
  if (midisayaCache && Date.now() - midisayaCacheTime < 60 * 60 * 1000) {
    return midisayaCache;
  }
  try {
    const res = await fetch(
      'https://api.github.com/repos/wachin/midisaya/git/trees/main?recursive=1',
      {
        headers: { 'User-Agent': 'OcarinaStudio12H/1.0' },
        signal: AbortSignal.timeout(12000),
      }
    );
    if (!res.ok) return midisayaCache ?? [];
    const json = (await res.json()) as { tree?: Array<{ path: string; type: string }> };
    const entries = (json.tree ?? [])
      .filter((x) => x.type === 'blob' && /\.mid$/i.test(x.path))
      .map((x) => parseMidisayaPath(x.path));
    midisayaCache = entries;
    midisayaCacheTime = Date.now();
    return entries;
  } catch {
    return midisayaCache ?? [];
  }
}

async function searchMidisaya(query: string): Promise<MidiSearchResult[]> {
  const index = await getMidisayaIndex();
  if (index.length === 0) return [];

  const normQ = stripAccents(query).toLowerCase().trim();
  const words = normQ.split(/\s+/).filter((w) => w.length >= 2);
  if (words.length === 0) return [];

  const scored: Array<{ entry: MidisayaEntry; score: number }> = [];
  for (const entry of index) {
    let matches = 0;
    for (const w of words) {
      if (entry.normSearch.includes(w)) matches++;
    }
    if (matches === 0) continue;
    // If multi-word query, require at least half the words (or all if 2 words)
    if (words.length >= 2 && matches < Math.ceil(words.length * 0.6)) continue;

    let score = matches * 4;
    if (entry.normSearch.includes(normQ)) score += 6;
    if (entry.hasMelodyTag) score += 2.5; // prefer versions explicitly marked with melody!
    scored.push({ entry, score });
  }

  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, 20).map(({ entry }) => {
    const encodedPath = entry.path
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    return {
      id: `ms-${entry.path}`,
      title: entry.title,
      artist: entry.artist,
      source: 'Midisaya' as const,
      downloadUrl: `https://raw.githubusercontent.com/wachin/midisaya/main/${encodedPath}`,
    };
  });
}

// ---------- Source 1: MidiLatino (100% Spanish & Latin catalog) ----------

interface MidiLatinoArtist {
  param: string;
  name: string;
  normName: string;
}

let midiLatinoArtistCache: MidiLatinoArtist[] | null = null;
let midiLatinoCacheTime = 0;

async function getMidiLatinoArtists(): Promise<MidiLatinoArtist[]> {
  if (midiLatinoArtistCache && Date.now() - midiLatinoCacheTime < 30 * 60 * 1000) {
    return midiLatinoArtistCache;
  }
  try {
    const res = await fetch('https://midilatino.net/', {
      headers: { 'User-Agent': 'OcarinaStudio12H/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return midiLatinoArtistCache ?? [];
    const html = await res.text();
    const list: MidiLatinoArtist[] = [];
    const regex = /href=["']\?p=([^"']+)["'][^>]*>([^<]+)</gi;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(html)) !== null) {
      const name = decodeHtmlEntities(m[2]);
      if (!name || /privacy/i.test(name)) continue;
      list.push({
        param: m[1],
        name,
        normName: stripAccents(name).toLowerCase(),
      });
    }
    midiLatinoArtistCache = list;
    midiLatinoCacheTime = Date.now();
    return list;
  } catch {
    return midiLatinoArtistCache ?? [];
  }
}

async function fetchMidiLatinoArtistSongs(artist: MidiLatinoArtist): Promise<MidiSearchResult[]> {
  try {
    const res = await fetch(`https://midilatino.net/?p=${artist.param}`, {
      headers: { 'User-Agent': 'OcarinaStudio12H/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const html = await res.text();
    const results: MidiSearchResult[] = [];
    const seen = new Set<string>();
    const midRegex = /href=["'](mid\/([^"'?]+\.mid))["']/gi;
    let m: RegExpExecArray | null;
    while ((m = midRegex.exec(html)) !== null) {
      const relPath = m[1];
      const fileName = decodeURIComponent(m[2]);
      if (seen.has(relPath)) continue;
      seen.add(relPath);
      const songTitle = toTitleCase(fileName.replace(/\.mid$/i, ''));
      results.push({
        id: `ml-${artist.param}-${fileName}`,
        title: songTitle,
        artist: artist.name,
        source: 'MidiLatino',
        downloadUrl: `https://midilatino.net/${relPath}`,
      });
    }
    return results;
  } catch {
    return [];
  }
}

async function searchMidiLatino(query: string): Promise<MidiSearchResult[]> {
  const artists = await getMidiLatinoArtists();
  if (artists.length === 0) return [];

  const normQuery = stripAccents(query).toLowerCase().trim();
  const words = normQuery.split(/\s+/).filter((w) => w.length >= 2);

  // Match artists whose name matches query or any significant word
  const matchedArtists = artists
    .filter((a) => {
      if (a.normName.includes(normQuery) || normQuery.includes(a.normName)) return true;
      return words.some((w) => w.length >= 3 && a.normName.includes(w));
    })
    .slice(0, 4);

  if (matchedArtists.length === 0) return [];

  const lists = await Promise.all(matchedArtists.map((a) => fetchMidiLatinoArtistSongs(a)));
  return lists.flat().slice(0, 20);
}

// ---------- Source 2: Midis101 (huge global + Spanish catalog) ----------

async function fetchMidis101Query(query: string): Promise<MidiSearchResult[]> {
  try {
    const cleanQ = stripAccents(query).trim();
    const url = `https://www.midis101.com/search/${encodeURIComponent(cleanQ)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'OcarinaStudio12H/1.0' },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return [];
    const html = await res.text();
    const results: MidiSearchResult[] = [];
    const seen = new Set<string>();
    const regex = /href=["']\/free-midi\/([^"']+)["'][^>]*>([^<]+)</gi;
    let m: RegExpExecArray | null;

    while ((m = regex.exec(html)) !== null) {
      const slug = m[1];
      if (seen.has(slug)) continue;
      seen.add(slug);
      const rawTitle = decodeHtmlEntities(m[2]);
      if (!rawTitle) continue;
      const parsed = cleanMidiTitle(rawTitle, 'Midis101');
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
  } catch {
    return [];
  }
}

async function searchMidis101(query: string): Promise<MidiSearchResult[]> {
  const direct = await fetchMidis101Query(query);
  if (direct.length >= 4) return direct;

  const words = stripAccents(query)
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 4);
  if (words.length <= 1) return direct;

  const longest = [...words].sort((a, b) => b.length - a.length)[0];
  const extra = await fetchMidis101Query(longest);
  const merged = new Map<string, MidiSearchResult>();
  for (const item of [...direct, ...extra]) merged.set(item.id, item);
  return Array.from(merged.values());
}

// ---------- Source 3: MidiWorld ----------

async function fetchMidiWorldQuery(query: string): Promise<MidiSearchResult[]> {
  try {
    const cleanQ = stripAccents(query).trim();
    const url = `https://www.midiworld.com/search/?q=${encodeURIComponent(cleanQ)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'OcarinaStudio12H/1.0' },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return [];
    const html = await res.text();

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
      const downloadUrl = linkMatch[1];
      const id = `mw-${linkMatch[2]}`;
      if (seen.has(id)) continue;
      seen.add(id);

      const beforeLink = block
        .slice(0, linkMatch.index)
        .replace(/<a\b[^>]*$/i, '')
        .replace(/<[^>]+>/g, '');
      const cleanLabel = decodeHtmlEntities(beforeLink).replace(/\s*-\s*$/, '').trim();
      if (!cleanLabel) continue;

      const parsed = cleanMidiTitle(cleanLabel, 'MidiWorld');
      results.push({
        id,
        title: parsed.title,
        artist: parsed.artist,
        source: 'MidiWorld',
        downloadUrl,
      });
      if (results.length >= 16) break;
    }

    return results;
  } catch {
    return [];
  }
}

async function searchMidiWorld(query: string): Promise<MidiSearchResult[]> {
  const direct = await fetchMidiWorldQuery(query);
  if (direct.length >= 3) return direct;

  const words = stripAccents(query)
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  if (words.length <= 1) return direct;

  const longest = [...words].sort((a, b) => b.length - a.length)[0];
  const fallbackTerms = Array.from(new Set([words[0], longest])).slice(0, 2);
  const extraLists = await Promise.all(fallbackTerms.map((w) => fetchMidiWorldQuery(w)));

  const merged = new Map<string, MidiSearchResult>();
  for (const item of [...direct, ...extraLists.flat()]) {
    merged.set(item.id, item);
  }
  return Array.from(merged.values());
}

// ---------- Source 4: BitMidi (+113,000 songs) ----------

async function searchBitMidi(query: string): Promise<MidiSearchResult[]> {
  try {
    const cleanQ = stripAccents(query).trim();
    const url = `https://bitmidi.com/api/midi/search?q=${encodeURIComponent(cleanQ)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'OcarinaStudio12H/1.0' },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      result?: {
        results?: Array<{
          id: number;
          name: string;
          downloadUrl?: string;
        }>;
      };
    };

    const items = json.result?.results ?? [];
    return items.slice(0, 15).map((item) => {
      const parsed = cleanMidiTitle(item.name || `MIDI ${item.id}`, 'BitMidi');
      const dlPath = item.downloadUrl || `/uploads/${item.id}.mid`;
      const downloadUrl = dlPath.startsWith('http') ? dlPath : `https://bitmidi.com${dlPath}`;
      return {
        id: `bm-${item.id}`,
        title: parsed.title,
        artist: parsed.artist,
        source: 'BitMidi' as const,
        downloadUrl,
      };
    });
  } catch {
    return [];
  }
}

/**
 * Searches 5 open public MIDI libraries in parallel (Midisaya Cristianas, MidiLatino, Midis101,
 * MidiWorld, BitMidi) with Spanish accent normalization and smart multi-word relevance ranking.
 */
export async function searchOnlineMidiLibraries(query: string): Promise<MidiSearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const [msResults, mlResults, m101Results, mwResults, bmResults] = await Promise.all([
    searchMidisaya(trimmed),
    searchMidiLatino(trimmed),
    searchMidis101(trimmed),
    searchMidiWorld(trimmed),
    searchBitMidi(trimmed),
  ]);

  const combined = [...msResults, ...mlResults, ...m101Results, ...mwResults, ...bmResults];
  const normFull = stripAccents(trimmed).toLowerCase();
  const terms = normFull.split(/\s+/).filter(Boolean);

  combined.sort((a, b) => {
    const hayA = stripAccents(`${a.title} ${a.artist}`).toLowerCase();
    const hayB = stripAccents(`${b.title} ${b.artist}`).toLowerCase();

    const exactA = hayA.includes(normFull) ? 5 : 0;
    const exactB = hayB.includes(normFull) ? 5 : 0;

    const termScoreA = terms.reduce((acc, t) => acc + (hayA.includes(t) ? 2 : 0), 0);
    const termScoreB = terms.reduce((acc, t) => acc + (hayB.includes(t) ? 2 : 0), 0);

    const bonusA =
      a.source === 'Midisaya' ? (a.title.includes('(Melodía)') ? 1.0 : 0.6) : a.source === 'MidiLatino' ? 0.5 : 0;
    const bonusB =
      b.source === 'Midisaya' ? (b.title.includes('(Melodía)') ? 1.0 : 0.6) : b.source === 'MidiLatino' ? 0.5 : 0;

    return exactB + termScoreB + bonusB - (exactA + termScoreA + bonusA);
  });

  return combined.slice(0, 40);
}

/**
 * Downloads a MIDI file directly into RAM (zero files saved to disk).
 */
export async function downloadOnlineMidiInMemory(rawUrl: string): Promise<Uint8Array> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Enlace de descarga MIDI inválido.');
  }

  if (!ALLOWED_DOWNLOAD_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error('Origen MIDI no permitido.');
  }

  const res = await fetch(parsed.toString(), {
    headers: { 'User-Agent': 'OcarinaStudio12H/1.0' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    throw new Error(`No se pudo descargar el MIDI (HTTP ${res.status}).`);
  }

  const arrBuf = await res.arrayBuffer();
  const bytes = new Uint8Array(arrBuf);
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
}
