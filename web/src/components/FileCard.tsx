import { useState } from 'react';
import {
  Archive,
  Bookmark,
  FileText,
  Film,
  Image as ImageIcon,
  Music,
  Package,
  File as FileIcon,
  ExternalLink,
  Send,
  Layers,
  Link2,
  ShieldAlert,
  Star,
} from 'lucide-react';
import type { FileCategory } from '../types';
import { formatBytes, formatRelativeDate } from '../utils/format';
import type { GroupedFileItem } from '../utils/titleGroup';

const CATEGORY_META: Record<
  FileCategory,
  { label: string; color: string; Icon: typeof FileIcon }
> = {
  video: { label: 'Video', color: 'bg-rose-500/15 text-rose-400 border-rose-500/30', Icon: Film },
  document: { label: 'Document', color: 'bg-sky-500/15 text-sky-400 border-sky-500/30', Icon: FileText },
  archive: { label: 'Archive', color: 'bg-amber-500/15 text-amber-400 border-amber-500/30', Icon: Archive },
  audio: { label: 'Audio', color: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30', Icon: Music },
  image: { label: 'Image', color: 'bg-purple-500/15 text-purple-400 border-purple-500/30', Icon: ImageIcon },
  app: { label: 'App', color: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30', Icon: Package },
  direct_link: { label: 'Direct Link', color: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30', Icon: Link2 },
  adult: { label: '18+', color: 'bg-rose-600/20 text-rose-400 border-rose-500/40', Icon: ShieldAlert },
  other: { label: 'File', color: 'bg-slate-500/15 text-slate-300 border-slate-500/30', Icon: FileIcon },
};

interface FileCardProps {
  group: GroupedFileItem;
  viewMode: 'grid' | 'list';
  onSelect: (group: GroupedFileItem) => void;
  bookmarked?: boolean;
  onToggleBookmark?: (shortId: string) => void;
  blurAdult?: boolean;
}

export function FileCard({
  group,
  viewMode,
  onSelect,
  bookmarked = false,
  onToggleBookmark,
  blurAdult = true,
}: FileCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const meta = CATEGORY_META[group.category] || CATEGORY_META.other;
  const Icon = meta.Icon;
  const isMulti = group.variants.length > 1;
  const file = group.primary;
  const isBlurred = group.category === 'adult' && blurAdult;

  if (viewMode === 'list') {
    return (
      <div
        onClick={() => onSelect(group)}
        className="animate-fade-up group flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 transition duration-200 hover:-translate-y-0.5 hover:border-rose-500/50 hover:shadow-lg hover:shadow-rose-950/20 active:scale-[0.99] dark:border-slate-800 dark:bg-slate-900/70 dark:hover:border-rose-500/40 sm:flex-row sm:items-center sm:justify-between sm:gap-4 cursor-pointer"
      >
        <div className="flex min-w-0 items-center gap-3.5">
          {group.posterUrl ? (
            <div className="relative h-12 w-9 shrink-0 overflow-hidden rounded-lg bg-zinc-950">
              <img
                src={group.posterUrl}
                alt={group.cleanTitle}
                loading="lazy"
                decoding="async"
                className={`h-full w-full object-cover transition duration-300 ${
                  isBlurred ? 'scale-110 blur-sm group-hover:scale-100 group-hover:blur-none' : ''
                }`}
              />
            </div>
          ) : (
            <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${meta.color}`}>
              <Icon className="h-5 w-5" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-sm font-semibold text-slate-900 group-hover:text-sky-500 dark:text-slate-100">
              {group.cleanTitle}
            </h3>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span>{meta.label}</span>
              <span>•</span>
              <span>{isMulti ? `${group.variants.length} files` : formatBytes(file.file_size)}</span>
              <span>•</span>
              <span>{formatRelativeDate(group.latestDate)}</span>
              {group.qualities.map((q) => (
                <span
                  key={q}
                  className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-400"
                >
                  {q}
                </span>
              ))}
            </div>
          </div>
        </div>
        <div
          className="flex shrink-0 items-center gap-2 self-end sm:self-auto"
          onClick={(e) => e.stopPropagation()}
        >
          {isMulti ? (
            <button
              onClick={() => onSelect(group)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-sky-500"
            >
              <Layers className="h-3.5 w-3.5" />
              View {group.variants.length} Versions
            </button>
          ) : (
            <>
              {file.bot_link && (
                <a
                  href={file.bot_link}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-sky-500"
                >
                  <Send className="h-3.5 w-3.5" />
                  Get via Bot
                </a>
              )}
              <a
                href={file.channel_link}
                target="_blank"
                rel="noreferrer"
                title="Open in Channel"
                className="inline-flex items-center justify-center rounded-lg border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      onClick={() => onSelect(group)}
      className="animate-fade-up group flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-white transition duration-200 hover:-translate-y-1 hover:border-rose-500/60 hover:shadow-xl hover:shadow-rose-950/25 active:scale-[0.98] dark:border-zinc-800/90 dark:bg-zinc-900/70 dark:hover:border-rose-500/50 cursor-pointer"
    >
      <div>
        <div className="relative aspect-[2/3] w-full overflow-hidden bg-zinc-950">
          {group.posterUrl && !imgFailed ? (
            <>
              <img
                src={group.posterUrl}
                alt={group.cleanTitle}
                loading="lazy"
                onError={() => setImgFailed(true)}
                className={`h-full w-full object-cover transition duration-300 ${
                  isBlurred
                    ? 'scale-110 blur-md group-hover:scale-105 group-hover:blur-none'
                    : 'group-hover:scale-105'
                }`}
              />
              {isBlurred && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-zinc-950/35 transition duration-300 group-hover:opacity-0">
                  <span className="rounded-full border border-rose-500/40 bg-zinc-950/85 px-2.5 py-1 text-[10px] font-semibold text-rose-200 backdrop-blur">
                    18+ • Safe Blur
                  </span>
                </div>
              )}
            </>
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-zinc-900 via-zinc-950 to-rose-950/50 p-4 text-center">
              <div className={`mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border ${meta.color}`}>
                <Icon className="h-6 w-6" />
              </div>
              <p className="line-clamp-3 text-xs font-bold leading-snug text-zinc-100">
                {group.cleanTitle}
              </p>
              <span className={`mt-2.5 rounded-full border px-2 py-0.5 text-[10px] font-medium ${meta.color}`}>
                {meta.label}
              </span>
            </div>
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-zinc-950/90 via-transparent to-transparent" />
          {onToggleBookmark && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onToggleBookmark(file.short_id);
              }}
              title={bookmarked ? 'Remove from Watchlist' : 'Save to Watchlist'}
              className={`absolute left-2 top-2 rounded-full p-1.5 backdrop-blur transition duration-200 hover:scale-110 active:scale-90 ${
                bookmarked
                  ? 'bg-rose-600 text-white shadow-md shadow-rose-600/40'
                  : 'bg-zinc-950/70 text-zinc-300 hover:bg-zinc-900 hover:text-white'
              }`}
            >
              <Bookmark className={`h-3.5 w-3.5 ${bookmarked ? 'fill-current' : ''}`} />
            </button>
          )}
          <div className="absolute right-2 top-2 flex items-center gap-1">
            {group.rating && (
              <span className="inline-flex items-center gap-1 rounded-full bg-zinc-950/80 px-2 py-0.5 text-[10px] font-semibold text-amber-400 backdrop-blur">
                <Star className="h-3 w-3 fill-amber-400" />
                {group.rating}
              </span>
            )}
            {isMulti && (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-600/95 px-2 py-0.5 text-[10px] font-semibold text-white">
                <Layers className="h-3 w-3" />
                {group.variants.length}
              </span>
            )}
          </div>
        </div>

        <div className="p-3">
          <h3
            className="line-clamp-2 text-xs sm:text-sm font-semibold leading-snug text-slate-900 group-hover:text-rose-500 dark:text-zinc-100"
            title={group.cleanTitle}
          >
            {group.cleanTitle}
          </h3>
          {group.qualities.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {group.qualities.slice(0, 3).map((q) => (
                <span
                  key={q}
                  className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                >
                  {q}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
