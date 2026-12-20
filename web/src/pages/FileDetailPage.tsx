import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Clock,
  Crown,
  ExternalLink,
  HardDrive,
  Link2,
  Send,
  Share2,
  Star,
} from 'lucide-react';
import { fetchFileById, fetchFiles, fetchPublicConfig } from '../api/client';
import { FileCard } from '../components/FileCard';
import type { FileItem, PublicConfig } from '../types';
import { formatBytes } from '../utils/format';
import { groupFilesByTitle, parseFileTitle, type GroupedFileItem } from '../utils/titleGroup';
import { isWatchlisted, toggleWatchlistId } from '../utils/watchlist';

interface FileDetailPageProps {
  shortId: string;
  initialGroup: GroupedFileItem | null;
  onBack: () => void;
  onOpenFile: (group: GroupedFileItem) => void;
}

export function FileDetailPage({ shortId, initialGroup, onBack, onOpenFile }: FileDetailPageProps) {
  const [group, setGroup] = useState<GroupedFileItem | null>(initialGroup);
  const [config, setConfig] = useState<PublicConfig>({
    site_title: 'TeleIndex',
    site_subtitle: '',
    auto_delete_seconds: 300,
    bot_username: '',
    premium_channel_enabled: false,
    premium_url: '',
  });
  const vipUserId = localStorage.getItem('teleindex_vip_uid') || null;
  const [loading, setLoading] = useState(!initialGroup);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(() => isWatchlisted(shortId));
  const [suggestions, setSuggestions] = useState<GroupedFileItem[]>([]);

  useEffect(() => {
    fetchPublicConfig().then(setConfig).catch(() => {});
  }, []);

  useEffect(() => {
    if (initialGroup && initialGroup.variants.some((v) => v.short_id === shortId)) {
      setGroup(initialGroup);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    fetchFileById(shortId, vipUserId)
      .then(async (item: FileItem) => {
        if (!active) return;
        const parsed = parseFileTitle(item.file_name, item.caption);
        // Fetch sibling qualities/versions with the same clean title
        try {
          const res = await fetchFiles({
            page: 1,
            limit: 40,
            q: parsed.cleanTitle,
            category: item.category,
            userId: vipUserId,
          });
          const grouped = groupFilesByTitle(res.items);
          const matched = grouped.find((g) =>
            g.variants.some((v) => v.short_id === shortId)
          );
          if (active && matched) {
            setGroup(matched);
            return;
          }
        } catch {
          // fallback to single item group
        }
        if (active) {
          setGroup({
            groupKey: parsed.groupKey,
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
        }
      })
      .catch(() => {
        if (active) setGroup(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [shortId, initialGroup]);

  useEffect(() => {
    fetchFiles({ page: 1, limit: 24, sort: 'newest', userId: vipUserId })
      .then((res) => {
        const grouped = groupFilesByTitle(res.items).filter(
          (g) => !group || g.groupKey !== group.groupKey
        );
        setSuggestions(grouped.slice(0, 10));
      })
      .catch(() => {});
  }, [shortId, group?.groupKey, vipUserId]);

  const handleShare = () => {
    navigator.clipboard?.writeText(window.location.href).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 p-6 dark:bg-slate-950">
        <div className="mx-auto max-w-4xl space-y-4">
          <div className="h-10 w-32 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
          <div className="h-64 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-900" />
        </div>
      </div>
    );
  }

  if (!group) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 p-6 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <p className="text-lg font-semibold">File not found</p>
        <button
          onClick={onBack}
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Home
        </button>
      </div>
    );
  }

  const primary = group.primary;
  const autoDeleteSecs = config.auto_delete_seconds;
  const autoDeleteLabel =
    autoDeleteSecs > 0
      ? autoDeleteSecs >= 60
        ? `Bot auto-deletes after ${Math.round(autoDeleteSecs / 60)} min`
        : `Bot auto-deletes after ${autoDeleteSecs} sec`
      : 'Delivered via Telegram Bot';

  const renderChannelButton = (v: FileItem, fullWidth = false) => {
    if (v.show_channel_link === false) return null;
    if (config.premium_channel_enabled && !v.channel_link) {
      const target = config.premium_url || '#';
      return (
        <a
          href={target}
          target="_blank"
          rel="noreferrer"
          className={`inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-400 transition hover:bg-amber-500/25 ${
            fullWidth ? 'flex-1 py-2.5 text-sm' : ''
          }`}
        >
          <Crown className="h-3.5 w-3.5" />
          Open in Channel (Premium)
        </a>
      );
    }
    if (!v.channel_link) return null;
    return (
      <a
        href={v.channel_link}
        target="_blank"
        rel="noreferrer"
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 ${
          fullWidth ? 'flex-1 py-2.5 text-sm' : ''
        }`}
      >
        <ExternalLink className="h-3.5 w-3.5" />
        Open in Channel
      </a>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-slate-200 bg-white/80 backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/80">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3.5 sm:px-6">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-900"
          >
            <ArrowLeft className="h-4 w-4" />
            All Files
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                toggleWatchlistId(group.primary.short_id);
                setSaved((s) => !s);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                saved
                  ? 'border-rose-500/40 bg-rose-600 text-white'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-900'
              }`}
            >
              <Bookmark className={`h-3.5 w-3.5 ${saved ? 'fill-current' : ''}`} />
              {saved ? 'Saved' : 'Save'}
            </button>
            <button
              onClick={handleShare}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-900"
            >
              <Share2 className="h-3.5 w-3.5" />
              {copied ? 'Link Copied!' : 'Share'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6">
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900/70">
          <div className="flex flex-col gap-5 sm:flex-row">
            {group.posterUrl && (
              <img
                src={group.posterUrl}
                alt={group.cleanTitle}
                className="h-60 w-40 shrink-0 self-center rounded-xl object-cover shadow-lg sm:self-start"
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-sky-500">
                  {group.category === 'adult' ? '18+' : group.category}
                </span>
                {group.rating && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-400">
                    <Star className="h-3.5 w-3.5 fill-amber-400" />
                    {group.rating}
                  </span>
                )}
                {group.qualities.map((q) => (
                  <span
                    key={q}
                    className="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {q}
                  </span>
                ))}
              </div>

              <h1 className="mt-3 break-words text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                {group.cleanTitle}
              </h1>

              {group.overview && (
                <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  {group.overview}
                </p>
              )}

              <div className="mt-4 flex flex-wrap gap-3 text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <HardDrive className="h-4 w-4 text-sky-500" />
                  {group.variants.length > 1
                    ? `${group.variants.length} versions`
                    : formatBytes(primary.file_size)}
                </span>
                <span>•</span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-4 w-4 text-sky-500" />
                  {new Date(group.latestDate).toLocaleString()}
                </span>
              </div>

              {primary.audio_tags && primary.audio_tags.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {primary.audio_tags.map((aud) => (
                    <span
                      key={aud}
                      className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-400"
                    >
                      {aud}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900/70">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Download Options ({group.variants.length})
            </h2>
            {primary.category !== 'direct_link' && (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {autoDeleteLabel}
              </span>
            )}
          </div>

          <div className="space-y-3">
            {group.variants.map((v) => {
              const parsed = parseFileTitle(v.file_name, v.caption);
              return (
                <div
                  key={v.short_id}
                  className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {parsed.quality && (
                          <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-400">
                            {parsed.quality}
                          </span>
                        )}
                        {parsed.tag && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-400">
                            {parsed.tag}
                          </span>
                        )}
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                          {formatBytes(v.file_size)}
                        </span>
                      </div>
                      <p className="mt-1 break-all text-xs font-medium text-slate-700 dark:text-slate-300">
                        {v.file_name}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {v.category !== 'direct_link' && v.bot_link && (
                        <a
                          href={v.bot_link}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-500"
                        >
                          <Send className="h-3.5 w-3.5" />
                          Get via Bot
                        </a>
                      )}
                      {renderChannelButton(v)}
                    </div>
                  </div>

                  {v.direct_links && v.direct_links.length > 0 && (
                    <div className="grid grid-cols-1 gap-2 border-t border-slate-200 pt-3 dark:border-slate-800 sm:grid-cols-2">
                      {v.direct_links.map((dl, idx) => (
                        <a
                          key={`${dl.url}-${idx}`}
                          href={dl.url}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center justify-between gap-2 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3.5 py-2 text-xs font-semibold text-cyan-400 transition hover:bg-cyan-500/20"
                        >
                          <span className="flex items-center gap-2 truncate">
                            <Link2 className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{dl.label}</span>
                            {dl.quality && (
                              <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px]">
                                {dl.quality}
                              </span>
                            )}
                          </span>
                          <span className="shrink-0 text-[11px] text-cyan-300/80">
                            {dl.size || dl.host}
                          </span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {suggestions.length > 0 && (
          <section className="space-y-3 pt-2">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                You May Also Like
              </h2>
              <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            </div>
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
              {suggestions.map((item) => (
                <FileCard
                  key={`sug-${item.groupKey}`}
                  group={item}
                  viewMode="grid"
                  onSelect={onOpenFile}
                />
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
