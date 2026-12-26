import { resolveMediaUrl } from '../api/client';
import type { FileItem } from '../types';

export interface ParsedTitleInfo {
  cleanTitle: string;
  groupKey: string;
  quality: string | null;
  tag: string | null;
  season: number | null;
  episode: number | null;
}

export interface GroupedFileItem {
  groupKey: string;
  cleanTitle: string;
  category: FileItem['category'];
  latestDate: string;
  qualities: string[];
  seasons: number[];
  isSeries: boolean;
  totalSize: number;
  posterUrl?: string | null;
  rating?: number | null;
  overview?: string | null;
  primary: FileItem;
  variants: FileItem[];
}

const QUALITY_RE = /\b(2160p|4k|1080p|720p|540p|480p|360p)\b/i;
const SEASON_EP_RE =
  /(?:^|[\s._\-\[\(])(?:S\d{1,2}(?=[\s._\-\[\(E]|$)|Season[\s._-]*\d{1,2}\b|E(?:P|pisodes?)?\s*[\[\(]?\s*\d{1,3}(?:\s*[-–to]+\s*E?(?:P)?\s*\d{1,3})?[\]\)]?)/i;
const PART_RE = /(?:^|[._\s-])(part[\s._-]*\d+|cd[\s._-]*\d+|disc[\s._-]*\d+)\b/i;
const SPLIT_EXT_RE = /(?:\.(?:mkv|mp4|avi|mov|zip|rar|7z))?\.(\d{3})$/i;
const PROMO_PREFIX_RE =
  /^(?:@[A-Za-z0-9_]+(?:\s+(?:4x|team|hub|club|world|movies?|channel|links?|network|official))*\s*[-_|:•]*\s*|(?:https?:\/\/\S+|www\.[A-Za-z0-9.-]+\.[a-z]{2,5})\s*[-_|:•]*\s*)/i;
const BRACKET_PROMO_RE =
  /(?:\[[^\]]*(?:@|t\.me|http|join|team|hub|world|club|movies?)[^\]]*\]|\([^)]*(?:@|t\.me|http|join)[^)]*\)|【[^】]*】)/gi;
const MENTION_RE = /@[A-Za-z0-9_]{2,}/g;
const CUT_TOKENS_RE =
  /\b(2160p|4k|1080p|720p|540p|480p|360p|web-?dl|webrip|bluray|bdrip|hdrip|dvdrip|hdtv|amzn|nf|jhs|ds4k|hevc|x265|x264|h\.?265|h\.?264|av1|10bit|8bit|ddp?5\.?1|ddp?2\.?0|aac\d*\.?\d*|esub|multi|dual|hindi|english|tamil|telugu|malayalam|kannada|combined|complete)\b/i;

export function parseFileTitle(
  fileName: string,
  caption?: string | null,
  extraWords: string[] = []
): ParsedTitleInfo {
  const combined = `${fileName} ${caption || ''}`;
  const qMatch = combined.match(QUALITY_RE);
  const quality = qMatch
    ? qMatch[1].toUpperCase() === '4K' || qMatch[1] === '2160p'
      ? '4K'
      : qMatch[1].toLowerCase()
    : null;

  const splitMatch = fileName.match(SPLIT_EXT_RE);
  const partMatch = fileName.match(PART_RE);
  const epMatch = fileName.match(
    /(?:^|[\s._\-\[\(])(?:S(\d{1,2})\s*[\[\(._\- ]?\s*E(?:P)?\s*[\[\(]?\s*(\d{1,3})(?:\s*[-–to]+\s*E?(?:P)?\s*(\d{1,3}))?[\]\)]?|E(?:P)?\s*[\[\(]?\s*(\d{1,3})\s*[-–to]+\s*E?(?:P)?\s*(\d{1,3})[\]\)]?|(S)(\d{1,2})\s+(?:Complete|Combined)\b)/i
  );
  const season = epMatch
    ? epMatch[6]
      ? parseInt(epMatch[7], 10)
      : epMatch[1]
        ? parseInt(epMatch[1], 10)
        : 1
    : null;
  const episode = epMatch ? (epMatch[6] ? 1 : parseInt(epMatch[2] || epMatch[4], 10)) : null;
  const endEp = epMatch ? epMatch[3] || epMatch[5] : null;
  const tag = epMatch
    ? epMatch[6]
      ? `S${String(season).padStart(2, '0')} Complete`
      : endEp
        ? `S${String(season).padStart(2, '0')} E${String(episode).padStart(2, '0')}-E${String(parseInt(endEp, 10)).padStart(2, '0')}`
        : `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`
    : splitMatch
      ? `Part ${parseInt(splitMatch[1], 10)}`
      : partMatch
        ? partMatch[1].replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim()
        : null;

  // Strip split-volume (.mkv.001 / .001), extension, part markers, emojis, custom clean words, and promo clutter
  let base = fileName.replace(SPLIT_EXT_RE, '').replace(/\.[a-z0-9]{2,5}$/i, '');
  base = base.replace(PART_RE, ' ');
  base = base.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ');
  for (const raw of extraWords) {
    const w = raw.trim();
    if (w) {
      const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      base = base.replace(new RegExp(escaped, 'gi'), ' ');
    }
  }
  base = base.replace(BRACKET_PROMO_RE, ' ').replace(PROMO_PREFIX_RE, '').replace(MENTION_RE, ' ');
  base = base.replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();

  // If it's a series episode like "The Court S01E63 ...", group all seasons/episodes under "The Court"
  const seMatch = base.match(SEASON_EP_RE);
  if (seMatch && seMatch.index !== undefined && seMatch.index > 1) {
    base = base.slice(0, seMatch.index).trim();
  } else {
    // Cut at first release/codec/quality/language token if present after the title
    const cutMatch = base.match(CUT_TOKENS_RE);
    if (cutMatch && cutMatch.index !== undefined && cutMatch.index > 2) {
      base = base.slice(0, cutMatch.index).trim();
    }
  }

  // Clean trailing brackets/dashes and deduplicate trailing year if already in parens
  base = base.replace(/[\[\(\-\s|_~]+$/g, '').trim();
  if (!base) {
    base = fileName;
  }

  const groupKey = base
    .toLowerCase()
    .replace(/\b(uncut|remastered|extended|proper|repack|hq|org|camrip|hdcam|predvd|dvdscr|hdts|telesync|combined|complete|season\s*\d+|episodes?)\b/g, ' ')
    .replace(/\b(19|20)\d{2}\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return { cleanTitle: base, groupKey: groupKey || fileName.toLowerCase(), quality, tag, season, episode };
}

export function groupFilesByTitle(
  items: FileItem[],
  extraWords: string[] = []
): GroupedFileItem[] {
  const map = new Map<string, GroupedFileItem>();

  for (const item of items) {
    const parsed = parseFileTitle(item.file_name, item.caption, extraWords);
    const bucket = item.category === 'adult' ? 'adult' : 'media';
    const key = `${bucket}:${parsed.groupKey}`;
    const existing = map.get(key);

    if (!existing) {
      map.set(key, {
        groupKey: key,
        cleanTitle: parsed.cleanTitle,
        category: item.category,
        latestDate: item.message_date,
        qualities: parsed.quality ? [parsed.quality] : [],
        seasons: parsed.season !== null ? [parsed.season] : [],
        isSeries: parsed.season !== null,
        totalSize: item.file_size,
        posterUrl: resolveMediaUrl(item.poster_url),
        rating: item.tmdb_rating || null,
        overview: item.tmdb_overview || null,
        primary: item,
        variants: [item],
      });
    } else {
      existing.variants.push(item);
      existing.totalSize += item.file_size;
      if (!existing.posterUrl && item.poster_url) {
        existing.posterUrl = resolveMediaUrl(item.poster_url);
      }
      if (!existing.rating && item.tmdb_rating) {
        existing.rating = item.tmdb_rating;
      }
      if (!existing.overview && item.tmdb_overview) {
        existing.overview = item.tmdb_overview;
      }
      if (parsed.quality && !existing.qualities.includes(parsed.quality)) {
        existing.qualities.push(parsed.quality);
      }
      if (parsed.season !== null && !existing.seasons.includes(parsed.season)) {
        existing.seasons.push(parsed.season);
        existing.seasons.sort((a, b) => a - b);
        existing.isSeries = true;
      }
      if (new Date(item.message_date).getTime() > new Date(existing.latestDate).getTime()) {
        existing.latestDate = item.message_date;
        existing.primary = item;
      }
    }
  }

  return Array.from(map.values());
}
