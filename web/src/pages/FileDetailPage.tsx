import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Clock,
  Crown,
  Download,
  ExternalLink,
  Film,
  HardDrive,
  Link2,
  Play,
  Send,
  Share2,
  Star,
} from 'lucide-react';
import {
  fetchFileById,
  fetchFiles,
  fetchPublicConfig,
  getDirectDownloadUrl,
  getStreamUrl,
  resolveMediaUrl,
} from '../api/client';
import { FileCard } from '../components/FileCard';
import type { FileItem, PublicConfig } from '../types';
import { formatBytes } from '../utils/format';
import { groupFilesByTitle, parseFileTitle, type GroupedFileItem } from '../utils/titleGroup';
import { addRecentViewedId, isWatchlisted, toggleWatchlistId } from '../utils/watchlist';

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
  const [expandedNames, setExpandedNames] = useState<Record<string, boolean>>({});
  const [saved, setSaved] = useState(() => isWatchlisted(shortId));
  const [suggestions, setSuggestions] = useState<GroupedFileItem[]>([]);
  const [qualityTab, setQualityTab] = useState<string>('all');
  const [seasonTab, setSeasonTab] = useState<number | 'all'>('all');
  const [adultBlurred, setAdultBlurred] = useState<boolean>(
    () => localStorage.getItem('teleindex_safe_blur') !== '0'
  );
  const [previewShortId, setPreviewShortId] = useState<string | null>(null);

  useEffect(() => {
    fetchPublicConfig().then(setConfig).catch(() => {});
  }, []);

  const extraWords = useMemo(
    () =>
      (config.clean_words || '')
        .split(',')
        .map((w) => w.trim())
        .filter(Boolean),
    [config.clean_words]
  );

  useEffect(() => {
    addRecentViewedId(shortId);
    setQualityTab('all');
    setSeasonTab('all');
    setAdultBlurred(localStorage.getItem('teleindex_safe_blur') !== '0');
    setSaved(isWatchlisted(shortId));
    const hasInitial = Boolean(
      initialGroup && initialGroup.variants.some((v) => v.short_id === shortId)
    );
    if (hasInitial && initialGroup) {
      setGroup(initialGroup);
      setLoading(false);
    }

    let active = true;
    if (!hasInitial) setLoading(true);
    fetchFileById(shortId, vipUserId)
      .then(async (item: FileItem) => {
        if (!active) return;
        const parsed = parseFileTitle(item.file_name, item.caption, extraWords);
        try {
          const res = await fetchFiles({
            page: 1,
            limit: 100,
            q: parsed.cleanTitle,
            ...(item.category === 'adult' ? { category: 'adult' } : {}),
            userId: vipUserId,
          });
          const grouped = groupFilesByTitle(res.items, extraWords);
          const matched = grouped.find((g) =>
            g.variants.some((v) => v.short_id === shortId)
          );
          if (matched) {
            const existingIds = new Set(matched.variants.map((v) => v.short_id));
            const titleNeedle = parsed.cleanTitle.toLowerCase().trim();
            const extraDirectLinks = res.items.filter((v) => {
              if (existingIds.has(v.short_id) || v.category !== 'direct_link') return false;
              const vParsed = parseFileTitle(v.file_name, v.caption, extraWords);
              return (
                vParsed.groupKey === matched.groupKey ||
                (titleNeedle.length >= 4 && vParsed.cleanTitle.toLowerCase().includes(titleNeedle))
              );
            });
            if (extraDirectLinks.length > 0) {
              matched.variants = [...matched.variants, ...extraDirectLinks];
            }
          }
          if (
            active &&
            matched &&
            (!initialGroup || matched.variants.length >= initialGroup.variants.length)
          ) {
            setGroup(matched);
            return;
          }
        } catch {
          // fallback to single item
        }
        if (active && !hasInitial) {
          setGroup({
            groupKey: parsed.groupKey,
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

  useEffect(() => {
    if (group?.isSeries && group.seasons.length > 0 && seasonTab === 'all') {
      setSeasonTab(group.seasons[0]);
    }
  }, [group?.groupKey, group?.isSeries]);

  const filteredVariants = useMemo(() => {
    if (!group) return [];
    let list = group.variants;
    if (group.isSeries && seasonTab !== 'all') {
      list = list.filter((v) => parseFileTitle(v.file_name, v.caption).season === seasonTab);
    }
    if (qualityTab !== 'all') {
      list = list.filter((v) => parseFileTitle(v.file_name, v.caption).quality === qualityTab);
    }
    if (group.isSeries) {
      return [...list].sort((a, b) => {
        const pa = parseFileTitle(a.file_name, a.caption, extraWords);
        const pb = parseFileTitle(b.file_name, b.caption, extraWords);
        const sa = pa.season ?? 999;
        const sb = pb.season ?? 999;
        if (sa !== sb) return sa - sb;
        const epDiff = (pa.episode ?? 9999) - (pb.episode ?? 9999);
        if (epDiff !== 0) return epDiff;
        return (a.file_size || 0) - (b.file_size || 0);
      });
    }
    return [...list].sort((a, b) => (a.file_size || 0) - (b.file_size || 0));
  }, [group, qualityTab, seasonTab]);

  const episodeGroups = useMemo(() => {
    if (!group?.isSeries) return null;
    const map = new Map<
      string,
      {
        label: string;
        items: FileItem[];
        directLinks: { shortId: string; dl: NonNullable<FileItem['direct_links']>[number] }[];
      }
    >();
    const getOrCreate = (lbl: string) => {
      let entry = map.get(lbl);
      if (!entry) {
        entry = { label: lbl, items: [], directLinks: [] };
        map.set(lbl, entry);
      }
      return entry;
    };
    for (const v of filteredVariants) {
      const p = parseFileTitle(v.file_name, v.caption, extraWords);
      const fallbackLabel = p.tag || v.file_name;
      if (v.category === 'direct_link' && v.direct_links && v.direct_links.length > 0) {
        for (const dl of v.direct_links) {
          const targetLabel = dl.episode_tag || fallbackLabel;
          getOrCreate(targetLabel).directLinks.push({ shortId: v.short_id, dl });
        }
      } else {
        const entry = getOrCreate(fallbackLabel);
        entry.items.push(v);
        if (v.direct_links && v.direct_links.length > 0) {
          for (const dl of v.direct_links) {
            const targetLabel = dl.episode_tag || fallbackLabel;
            getOrCreate(targetLabel).directLinks.push({ shortId: v.short_id, dl });
          }
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [group?.isSeries, filteredVariants, extraWords]);

  const seasonAnchor = useMemo(() => {
    if (!group || !group.isSeries || seasonTab === 'all') return null;
    return filteredVariants[0] || group.variants.find(
      (v) => parseFileTitle(v.file_name, v.caption).season === seasonTab
    ) || null;
  }, [group, seasonTab, filteredVariants]);

  const handleShare = () => {
    navigator.clipboard?.writeText(window.location.href).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 p-6 dark:bg-[#09090b]">
        <div className="mx-auto max-w-4xl space-y-4">
          <div className="h-10 w-32 animate-pulse rounded-xl bg-slate-200 dark:bg-zinc-800" />
          <div className="h-64 animate-pulse rounded-2xl bg-slate-200 dark:bg-zinc-900" />
        </div>
      </div>
    );
  }

  if (!group) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 p-6 text-slate-900 dark:bg-[#09090b] dark:text-zinc-100">
        <p className="text-lg font-semibold">File not found</p>
        <button
          onClick={onBack}
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white"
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

  const renderChannelButton = (v: FileItem) => {
    if (v.show_channel_link === false) return null;
    if (config.premium_channel_enabled && !v.channel_link) {
      const target = config.premium_url || '#';
      return (
        <a
          href={target}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-400 transition hover:bg-amber-500/25"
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
        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
      >
        <ExternalLink className="h-3.5 w-3.5" />
        Open in Channel
      </a>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#09090b] dark:text-zinc-100">
      <header className="border-b border-slate-200 bg-white/85 backdrop-blur-md dark:border-zinc-800/80 dark:bg-[#09090b]/90">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3 sm:px-6">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-900"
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
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70 sm:p-6">
          <div className="flex flex-col gap-5 sm:flex-row">
            {group.posterUrl ? (
              <div
                onClick={() => {
                  if (group.category === 'adult') setAdultBlurred((b) => !b);
                }}
                className={`group relative aspect-[2/3] w-40 shrink-0 self-center overflow-hidden rounded-xl shadow-lg sm:self-start ${
                  group.category === 'adult' ? 'cursor-pointer' : ''
                }`}
              >
                <img
                  src={group.posterUrl}
                  alt={group.cleanTitle}
                  loading="lazy"
                  decoding="async"
                  className={`h-full w-full object-cover transition duration-300 ${
                    group.category === 'adult' && adultBlurred
                      ? 'scale-110 blur-md group-hover:scale-100 group-hover:blur-none'
                      : ''
                  }`}
                />
                {group.category === 'adult' && (
                  <span className="absolute bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-zinc-950/85 px-2.5 py-1 text-[10px] font-semibold text-zinc-100 backdrop-blur">
                    {adultBlurred ? '18+ • Tap to Unblur' : '18+ • Tap to Blur'}
                  </span>
                )}
              </div>
            ) : (
              <div className="flex aspect-[2/3] w-40 shrink-0 flex-col items-center justify-center self-center rounded-xl border border-zinc-800 bg-gradient-to-br from-zinc-900 via-zinc-950 to-rose-950/50 p-4 text-center sm:self-start">
                <Film className="mb-2 h-8 w-8 text-rose-400" />
                <p className="line-clamp-3 text-xs font-bold text-zinc-100">{group.cleanTitle}</p>
              </div>
            )}

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-rose-500/15 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-rose-400">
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
                    className="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                  >
                    {q}
                  </span>
                ))}
              </div>

              <h1 className="mt-3 break-words text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                {group.cleanTitle}
              </h1>

              {group.overview && (
                <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-zinc-300">
                  {group.overview}
                </p>
              )}

              <div className="mt-4 flex flex-wrap gap-3 text-xs text-slate-500 dark:text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  <HardDrive className="h-4 w-4 text-rose-500" />
                  {group.variants.length > 1
                    ? `${group.variants.length} versions`
                    : formatBytes(primary.file_size)}
                </span>
                <span>•</span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-4 w-4 text-rose-500" />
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

        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="border-l-4 border-rose-600 pl-2.5 text-sm font-bold uppercase tracking-wider text-slate-700 dark:text-zinc-200">
              Download Options ({filteredVariants.length})
            </h2>
            {primary.category !== 'direct_link' && (
              <span className="text-xs text-slate-500 dark:text-zinc-400">
                {autoDeleteLabel}
              </span>
            )}
          </div>

          {group.isSeries && group.seasons.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-zinc-800">
              <div className="flex flex-wrap gap-1.5">
                {group.seasons.map((s) => (
                  <button
                    key={s}
                    onClick={() => setSeasonTab(s)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                      seasonTab === s
                        ? 'bg-rose-600 text-white'
                        : 'border border-slate-200 bg-slate-100 text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                    }`}
                  >
                    Season {s}
                  </button>
                ))}
                {group.seasons.length > 1 && (
                  <button
                    onClick={() => setSeasonTab('all')}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                      seasonTab === 'all'
                        ? 'bg-rose-600 text-white'
                        : 'border border-slate-200 bg-slate-100 text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                    }`}
                  >
                    All Seasons
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {config.bot_username && (
                  <a
                    href={`https://t.me/${config.bot_username.replace(/^@/, '')}?start=sub_${primary.short_id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 transition hover:bg-sky-500/25"
                  >
                    🔔 Notify New Episodes
                  </a>
                )}
                {seasonAnchor &&
                  config.bot_username &&
                  seasonTab !== 'all' &&
                  config.full_season_enabled !== false && (
                    <a
                      href={`https://t.me/${config.bot_username.replace(/^@/, '')}?start=season_${seasonAnchor.short_id}_${seasonTab}`}
                      target="_blank"
                      rel="noreferrer"
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition ${
                        config.full_season_vip_only
                          ? 'bg-amber-600 hover:bg-amber-500'
                          : 'bg-emerald-600 hover:bg-emerald-500'
                      }`}
                    >
                      <Send className="h-3.5 w-3.5" />
                      {config.full_season_vip_only
                        ? `👑 Get Full Season ${seasonTab} (VIP)`
                        : `Get Full Season ${seasonTab}`}
                    </a>
                  )}
              </div>
            </div>
          )}

          {group.qualities.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              {['all', ...group.qualities].map((q) => (
                <button
                  key={q}
                  onClick={() => setQualityTab(q)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                    qualityTab === q
                      ? 'bg-rose-600 text-white'
                      : 'border border-slate-200 bg-slate-100 text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                  }`}
                >
                  {q === 'all' ? 'All Qualities' : q}
                </button>
              ))}
            </div>
          )}

          {episodeGroups ? (
            <div className="space-y-3">
              {episodeGroups.map((ep) => {
                const epQualities = Array.from(
                  new Set([
                    ...ep.items
                      .map((v) => parseFileTitle(v.file_name, v.caption, extraWords).quality)
                      .filter(Boolean),
                    ...ep.directLinks.map((d) => d.dl.quality).filter(Boolean),
                  ])
                );
                return (
                  <div
                    key={ep.label}
                    className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/90 p-4 shadow-sm dark:border-zinc-800/90 dark:bg-zinc-950/70"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-400">
                          {ep.label}
                        </span>
                        {epQualities.map((q) => (
                          <span
                            key={String(q)}
                            className="rounded-md bg-zinc-800 px-2 py-0.5 text-[10px] font-semibold text-zinc-300"
                          >
                            {q}
                          </span>
                        ))}
                      </div>
                      <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                        {ep.items.length + ep.directLinks.length} option(s)
                      </span>
                    </div>

                    {ep.items.length > 0 && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {ep.items.map((v) => {
                          const p = parseFileTitle(v.file_name, v.caption, extraWords);
                          const qLabel = p.quality || 'File';
                          return (
                            <div
                              key={v.short_id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/90"
                            >
                              <div className="flex items-center gap-2">
                                <span className="rounded-md bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                  {qLabel}
                                </span>
                                <span className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                                  {formatBytes(v.file_size)}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {Boolean(config.stream_enabled) &&
                                  (v.category === 'video' || v.category === 'adult') &&
                                  v.file_size > 0 &&
                                  v.file_size <= (config.max_stream_mb ?? 20) * 1024 * 1024 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPreviewShortId((cur) =>
                                          cur === v.short_id ? null : v.short_id
                                        )
                                      }
                                      className="inline-flex items-center gap-1 rounded-lg bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-400 hover:bg-sky-500/25"
                                    >
                                      <Play className="h-3 w-3" />
                                      Play
                                    </button>
                                  )}
                                {v.category !== 'direct_link' &&
                                  v.file_size > 0 &&
                                  v.file_size <= (config.max_direct_mb ?? 50) * 1024 * 1024 && (
                                    <a
                                      href={getDirectDownloadUrl(v.short_id)}
                                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-400 hover:bg-emerald-500/25"
                                    >
                                      <Download className="h-3 w-3" />
                                      DL
                                    </a>
                                  )}
                                {v.category !== 'direct_link' && v.bot_link && (
                                  <a
                                    href={v.bot_link}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-rose-600 to-pink-600 px-3 py-1 text-[11px] font-bold text-white shadow-sm hover:from-rose-500 hover:to-pink-500"
                                  >
                                    <Send className="h-3 w-3" />
                                    Bot
                                  </a>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {ep.directLinks.length > 0 && (
                      <div className="grid grid-cols-1 gap-2 border-t border-slate-200 pt-2.5 dark:border-zinc-800 sm:grid-cols-2">
                        {ep.directLinks.map(({ shortId: sid, dl }, idx) => (
                          <a
                            key={`${sid}-${dl.url}-${idx}`}
                            href={dl.url}
                            target="_blank"
                            rel="noreferrer"
                            className="group flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-gradient-to-r from-emerald-500/15 to-zinc-900 px-3.5 py-2.5 text-xs font-semibold text-emerald-300 shadow-sm transition hover:border-emerald-400/60 hover:from-emerald-500/25"
                          >
                            <span className="flex min-w-0 items-center gap-2 truncate">
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400">
                                <Link2 className="h-3.5 w-3.5" />
                              </span>
                              <span className="truncate">{dl.label}</span>
                              {dl.quality && (
                                <span className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                  {dl.quality}
                                </span>
                              )}
                            </span>
                            <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-zinc-300">
                              {dl.size && <span>{dl.size}</span>}
                              <ExternalLink className="h-3.5 w-3.5 text-emerald-400 transition group-hover:translate-x-0.5" />
                            </span>
                          </a>
                        ))}
                      </div>
                    )}

                    {ep.items.some((v) => v.short_id === previewShortId) && previewShortId && (
                      <div className="overflow-hidden rounded-xl border border-zinc-800 bg-black">
                        <video
                          src={getStreamUrl(previewShortId)}
                          controls
                          autoPlay
                          playsInline
                          preload="metadata"
                          className="max-h-96 w-full"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
          <div className="space-y-3">
            {filteredVariants.map((v) => {
              const parsed = parseFileTitle(v.file_name, v.caption, extraWords);
              const techBadges = Array.from(
                new Set(
                  (v.file_name.match(
                    /\b(WEB-DL|WEBRip|BluRay|HDRip|HDTC|HEVC|x265|x264|H\.?265|H\.?264|AV1|10bit|DDP?5\.?1|Atmos|AAC|Hindi|English|Dual|Multi|ESub)\b/gi
                  ) || []
                  ).map((t) => t.toUpperCase())
                )
              ).slice(0, 5);
              const isExpanded = Boolean(expandedNames[v.short_id]);
              return (
                <div
                  key={v.short_id}
                  className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/90 p-4 shadow-sm dark:border-zinc-800/90 dark:bg-zinc-950/70"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {parsed.quality && (
                        <span className="rounded-lg bg-rose-600 px-2.5 py-0.5 text-[11px] font-bold text-white shadow-sm">
                          {parsed.quality}
                        </span>
                      )}
                      {parsed.tag && (
                        <span className="rounded-lg bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-400">
                          {parsed.tag}
                        </span>
                      )}
                      {techBadges.map((b) => (
                        <span
                          key={b}
                          className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                        >
                          {b}
                        </span>
                      ))}
                    </div>
                    <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-bold text-slate-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100">
                      {formatBytes(v.file_size)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <p
                      className={`min-w-0 flex-1 text-xs text-slate-600 dark:text-zinc-400 ${
                        isExpanded ? 'break-all' : 'truncate'
                      }`}
                    >
                      {v.file_name}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedNames((prev) => ({
                          ...prev,
                          [v.short_id]: !isExpanded,
                        }))
                      }
                      className="shrink-0 text-[11px] font-semibold text-rose-400 hover:text-rose-300"
                    >
                      {isExpanded ? 'Less' : 'Details'}
                    </button>
                  </div>

                  {(v.category !== 'direct_link' || Boolean(config.stream_enabled)) && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {v.category !== 'direct_link' && v.bot_link && (
                        <a
                          href={v.bot_link}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-400/30 bg-gradient-to-r from-rose-600 to-pink-600 px-4 py-2.5 text-xs font-bold text-white shadow-md shadow-rose-950/30 transition hover:from-rose-500 hover:to-pink-500"
                        >
                          <span className="flex h-5 w-5 items-center justify-center rounded-md bg-white/15">
                            <Send className="h-3 w-3" />
                          </span>
                          <span>Send via Bot</span>
                        </a>
                      )}
                      {v.category !== 'direct_link' &&
                        v.file_size > 0 &&
                        v.file_size <= (config.max_direct_mb ?? 50) * 1024 * 1024 && (
                          <a
                            href={getDirectDownloadUrl(v.short_id)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2.5 text-xs font-semibold text-emerald-400 transition hover:bg-emerald-500/25"
                          >
                            <Download className="h-3.5 w-3.5" />
                            Direct Download
                          </a>
                        )}
                      {Boolean(config.stream_enabled) &&
                        (v.category === 'video' || v.category === 'adult') &&
                        v.file_size > 0 &&
                        v.file_size <= (config.max_stream_mb ?? 20) * 1024 * 1024 && (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewShortId((cur) =>
                                cur === v.short_id ? null : v.short_id
                              )
                            }
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3.5 py-2.5 text-xs font-semibold text-sky-400 transition hover:bg-sky-500/25"
                          >
                            <Play className="h-3.5 w-3.5" />
                            {previewShortId === v.short_id ? 'Hide Player' : 'Watch / Preview'}
                          </button>
                        )}
                      {renderChannelButton(v)}
                    </div>
                  )}

                  {previewShortId === v.short_id && (
                    <div className="overflow-hidden rounded-xl border border-zinc-800 bg-black">
                      <video
                        src={getStreamUrl(v.short_id)}
                        controls
                        autoPlay
                        playsInline
                        preload="metadata"
                        className="max-h-96 w-full"
                      />
                    </div>
                  )}

                  {v.direct_links && v.direct_links.length > 0 && (
                    <div className="grid grid-cols-1 gap-2 border-t border-slate-200 pt-3 dark:border-zinc-800 sm:grid-cols-2">
                      {v.direct_links.map((dl, idx) => (
                        <a
                          key={`${dl.url}-${idx}`}
                          href={dl.url}
                          target="_blank"
                          rel="noreferrer"
                          className="group flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-gradient-to-r from-emerald-500/15 to-zinc-900 px-3.5 py-2.5 text-xs font-semibold text-emerald-300 shadow-sm transition hover:border-emerald-400/60 hover:from-emerald-500/25"
                        >
                          <span className="flex min-w-0 items-center gap-2 truncate">
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400">
                              <Link2 className="h-3.5 w-3.5" />
                            </span>
                            <span className="truncate">{dl.label}</span>
                            {dl.quality && (
                              <span className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                {dl.quality}
                              </span>
                            )}
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-zinc-300">
                            {dl.size && <span>{dl.size}</span>}
                            <ExternalLink className="h-3.5 w-3.5 text-emerald-400 transition group-hover:translate-x-0.5" />
                          </span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          )}
        </section>

        {suggestions.length > 0 && (
          <section className="space-y-3 pt-2">
            <div className="flex items-center gap-2">
              <h2 className="border-l-4 border-rose-600 pl-2.5 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-zinc-200">
                You May Also Like
              </h2>
              <div className="h-px flex-1 bg-slate-200 dark:bg-zinc-800" />
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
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
