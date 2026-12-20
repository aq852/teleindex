import type { FileItem } from '../types';

export interface ParsedTitleInfo {
  cleanTitle: string;
  groupKey: string;
  quality: string | null;
  tag: string | null;
}

export interface GroupedFileItem {
  groupKey: string;
  cleanTitle: string;
  category: FileItem['category'];
  latestDate: string;
  qualities: string[];
  totalSize: number;
  posterUrl?: string | null;
  rating?: number | null;
  overview?: string | null;
  primary: FileItem;
  variants: FileItem[];
}

const QUALITY_RE = /\b(2160p|4k|1080p|720p|480p|360p)\b/i;
const SEASON_EP_RE = /\b(S\d{1,2})E\d{1,3}\b/i;
const PART_RE = /\b(part\s*\d+|cd\s*\d+|disc\s*\d+)\b/i;
const CUT_TOKENS_RE =
  /\b(2160p|4k|1080p|720p|480p|360p|web-?dl|webrip|bluray|bdrip|hdrip|dvdrip|hdtv|amzn|nf|jhs|ds4k|hevc|x265|x264|h\.?265|h\.?264|av1|10bit|8bit|ddp?5\.?1|ddp?2\.?0|aac\d*\.?\d*|esub|multi|dual)\b/i;

export function parseFileTitle(fileName: string, caption?: string | null): ParsedTitleInfo {
  const combined = `${fileName} ${caption || ''}`;
  const qMatch = combined.match(QUALITY_RE);
  const quality = qMatch
    ? qMatch[1].toUpperCase() === '4K' || qMatch[1] === '2160p'
      ? '4K'
      : qMatch[1].toLowerCase()
    : null;

  const partMatch = fileName.match(PART_RE);
  const epMatch = fileName.match(/\b(S\d{1,2}E\d{1,3})\b/i);
  const tag = epMatch ? epMatch[1].toUpperCase() : partMatch ? partMatch[1].replace(/\s+/g, ' ') : null;

  // Strip extension and normalize dots/underscores
  let base = fileName.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[._]+/g, ' ').trim();

  // If it's a series episode like "The Court S01E63 ...", group by "The Court S01"
  const seMatch = base.match(SEASON_EP_RE);
  if (seMatch && seMatch.index !== undefined) {
    base = `${base.slice(0, seMatch.index).trim()} ${seMatch[1].toUpperCase()}`.trim();
  } else {
    // Cut at first release/codec/quality token if present after the title
    const cutMatch = base.match(CUT_TOKENS_RE);
    if (cutMatch && cutMatch.index !== undefined && cutMatch.index > 2) {
      base = base.slice(0, cutMatch.index).trim();
    }
  }

  // Clean trailing brackets/dashes
  base = base.replace(/[\[\(\-\s]+$/g, '').trim();
  if (!base) {
    base = fileName;
  }

  const groupKey = base.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return { cleanTitle: base, groupKey: groupKey || fileName.toLowerCase(), quality, tag };
}

export function groupFilesByTitle(items: FileItem[]): GroupedFileItem[] {
  const map = new Map<string, GroupedFileItem>();

  for (const item of items) {
    const parsed = parseFileTitle(item.file_name, item.caption);
    const key = `${item.category}:${parsed.groupKey}`;
    const existing = map.get(key);

    if (!existing) {
      map.set(key, {
        groupKey: key,
        cleanTitle: parsed.cleanTitle,
        category: item.category,
        latestDate: item.message_date,
        qualities: parsed.quality ? [parsed.quality] : [],
        totalSize: item.file_size,
        posterUrl: item.poster_url || null,
        rating: item.tmdb_rating || null,
        overview: item.tmdb_overview || null,
        primary: item,
        variants: [item],
      });
    } else {
      existing.variants.push(item);
      existing.totalSize += item.file_size;
      if (!existing.posterUrl && item.poster_url) {
        existing.posterUrl = item.poster_url;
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
      if (new Date(item.message_date).getTime() > new Date(existing.latestDate).getTime()) {
        existing.latestDate = item.message_date;
        existing.primary = item;
      }
    }
  }

  return Array.from(map.values());
}
