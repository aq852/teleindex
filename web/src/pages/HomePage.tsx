import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Clapperboard,
  Clock,
  Crown,
  Database as DbIcon,
  Film,
  Flame,
  LayoutGrid,
  List,
  MessageSquarePlus,
  Moon,
  Search,
  Settings,
  Star,
  Sun,
  X,
} from 'lucide-react';
import {
  fetchFiles,
  fetchPremiumStatus,
  fetchPublicConfig,
  fetchStats,
  fetchTrending,
  startAdultVerify,
  trackAdClick,
  verifyAdultAccess,
} from '../api/client';
import { FileCard } from '../components/FileCard';
import type { FileItem, PublicConfig, StatsResponse } from '../types';
import { formatBytes } from '../utils/format';
import { groupFilesByTime } from '../utils/timeGroup';
import { groupFilesByTitle, type GroupedFileItem } from '../utils/titleGroup';
import { getWatchlistIds, toggleWatchlistId } from '../utils/watchlist';

const CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'saved', label: 'My List' },
  { id: 'video', label: 'Video' },
  { id: 'document', label: 'Document' },
  { id: 'archive', label: 'Archive' },
  { id: 'audio', label: 'Audio' },
  { id: 'app', label: 'App' },
  { id: 'direct_link', label: 'Direct Links' },
  { id: 'adult', label: '18+' },
  { id: 'other', label: 'Other' },
];

const QUALITIES = ['all', '4K', '1080p', '720p', '480p'];

interface HomePageProps {
  darkMode: boolean;
  onToggleDark: () => void;
  onOpenAdmin: () => void;
  onOpenFile: (group: GroupedFileItem) => void;
}

export function HomePage({ darkMode, onToggleDark, onOpenAdmin, onOpenFile }: HomePageProps) {
  const [config, setConfig] = useState<PublicConfig>({
    site_title: 'TeleIndex',
    site_subtitle: '',
    auto_delete_seconds: 300,
    bot_username: '',
    request_group_url: 'https://t.me/aksearch',
  });
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [trending, setTrending] = useState<FileItem[]>([]);
  const [files, setFiles] = useState<FileItem[]>([]);
  const [total, setTotal] = useState(0);
  const initialParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const [page, setPage] = useState(() => {
    const p = Number(initialParams.get('page'));
    return Number.isFinite(p) && p >= 1 ? p : 1;
  });
  const [q, setQ] = useState(() => initialParams.get('q') || '');
  const [debouncedQ, setDebouncedQ] = useState(() => initialParams.get('q') || '');
  const [category, setCategory] = useState(() => initialParams.get('cat') || 'all');
  const [qualityFilter, setQualityFilter] = useState(() => initialParams.get('qual') || 'all');
  const [sort, setSort] = useState<'newest' | 'oldest' | 'largest'>(() => {
    const s = initialParams.get('sort');
    return s === 'oldest' || s === 'largest' ? s : 'newest';
  });
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [loading, setLoading] = useState(true);
  const [adultVerified, setAdultVerified] = useState(
    () => sessionStorage.getItem('teleindex_18_ok') === '1'
  );
  const [safeBlur, setSafeBlur] = useState<boolean>(
    () => localStorage.getItem('teleindex_safe_blur') !== '0'
  );
  const [adultModalOpen, setAdultModalOpen] = useState(false);
  const [adultPin, setAdultPin] = useState('');
  const [adultVerifyErr, setAdultVerifyErr] = useState('');
  const [adultVerifying, setAdultVerifying] = useState(false);
  const [popupOpen, setPopupOpen] = useState(false);
  const [vipUserId, setVipUserId] = useState<string>(
    () => localStorage.getItem('teleindex_vip_uid') || ''
  );
  const [isVip, setIsVip] = useState(false);
  const [watchlistIds, setWatchlistIds] = useState<string[]>(() => getWatchlistIds());
  const myListIds = watchlistIds;
  const [searchFocused, setSearchFocused] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('teleindex_recent_searches');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const [suggestItems, setSuggestItems] = useState<FileItem[]>([]);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const isFirstRender = useRef(true);
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    const timer = setTimeout(() => {
      setPage(1);
      const trimmed = q.trim();
      setDebouncedQ(q);
      if (trimmed.length >= 2) {
        setRecentSearches((prev) => {
          const next = [trimmed, ...prev.filter((x) => x.toLowerCase() !== trimmed.toLowerCase())].slice(0, 5);
          localStorage.setItem('teleindex_recent_searches', JSON.stringify(next));
          return next;
        });
      }
    }, 280);
    return () => clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    const params = new URLSearchParams();
    if (page > 1) params.set('page', String(page));
    if (debouncedQ.trim()) params.set('q', debouncedQ.trim());
    if (category !== 'all') params.set('cat', category);
    if (qualityFilter !== 'all') params.set('qual', qualityFilter);
    if (sort !== 'newest') params.set('sort', sort);
    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState({}, '', nextUrl);
  }, [page, debouncedQ, category, qualityFilter, sort]);

  useEffect(() => {
    const trimmed = q.trim();
    if (!searchFocused || trimmed.length < 2) {
      setSuggestItems([]);
      return;
    }
    const timer = setTimeout(() => {
      fetchFiles({
        page: 1,
        limit: 15,
        q: trimmed,
        category: category === 'saved' ? 'all' : category,
        userId: vipUserId || null,
      })
        .then((res) => setSuggestItems(res.items))
        .catch(() => setSuggestItems([]));
    }, 180);
    return () => clearTimeout(timer);
  }, [q, searchFocused, category, vipUserId]);

  useEffect(() => {
    if (
      config.popup_ad_enabled &&
      !isVip &&
      (config.popup_ad_title || config.popup_ad_text || config.popup_ad_image_url)
    ) {
      const until = Number(localStorage.getItem('teleindex_popup_until') || '0');
      if (until <= Date.now()) {
        setPopupOpen(true);
      }
    }
  }, [config.popup_ad_enabled, config.popup_ad_title, config.popup_ad_text, config.popup_ad_image_url, isVip]);

  useEffect(() => {
    fetchPublicConfig().then(setConfig).catch(() => {});
    fetchStats().then(setStats).catch(() => {});
    const params = new URLSearchParams(window.location.search);
    const unlockTok = params.get('adult_unlock');
    if (unlockTok) {
      verifyAdultAccess({ token: unlockTok })
        .then((res) => {
          const until = Date.now() + (res.hours || 12) * 3600_000;
          localStorage.setItem('teleindex_adult_until', String(until));
          sessionStorage.setItem('teleindex_18_ok', '1');
          setAdultVerified(true);
          setCategory('adult');
          setPage(1);
        })
        .catch(() => {})
        .finally(() => {
          params.delete('adult_unlock');
          const qs = params.toString();
          window.history.replaceState(null, '', qs ? `/?${qs}` : '/');
        });
    }
  }, []);

  useEffect(() => {
    if (category !== 'adult') return;
    const until = Number(localStorage.getItem('teleindex_adult_until') || '0');
    if (config.adult_verifier_enabled && !isVip && until <= Date.now()) {
      setAdultVerifyErr('');
      setAdultModalOpen(true);
      setCategory('all');
    }
  }, [category, config.adult_verifier_enabled, isVip]);

  useEffect(() => {
    fetchTrending(vipUserId || null).then(setTrending).catch(() => {});
    if (vipUserId) {
      fetchPremiumStatus(vipUserId)
        .then((res) => setIsVip(res.is_premium))
        .catch(() => setIsVip(false));
    } else {
      setIsVip(false);
    }
  }, [vipUserId]);

  const effectiveQuery = useMemo(() => {
    if (qualityFilter === 'all') return debouncedQ;
    return `${debouncedQ} ${qualityFilter}`.trim();
  }, [debouncedQ, qualityFilter]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const apiCat = category === 'saved' ? 'all' : category;
    fetchFiles({
      page,
      limit: 60,
      q: effectiveQuery,
      category: apiCat,
      sort,
      userId: vipUserId || null,
    })
      .then((res) => {
        if (!active) return;
        setFiles(res.items);
        setTotal(res.total);
      })
      .catch(() => {
        if (!active) return;
        setFiles([]);
        setTotal(0);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, effectiveQuery, category, sort, vipUserId]);

  const handleToggleBookmark = (shortId: string) => {
    setWatchlistIds(toggleWatchlistId(shortId));
  };

  const handleVipClick = async () => {
    const entered = window.prompt(
      'Enter your Telegram User ID (send /myplan to the bot to get your ID):',
      vipUserId
    );
    if (entered === null) return;
    const trimmed = entered.trim();
    if (!trimmed) {
      localStorage.removeItem('teleindex_vip_uid');
      setVipUserId('');
      setIsVip(false);
      return;
    }
    try {
      const res = await fetchPremiumStatus(trimmed);
      if (res.is_premium) {
        localStorage.setItem('teleindex_vip_uid', trimmed);
        setVipUserId(trimmed);
        setIsVip(true);
        window.alert('VIP Premium unlocked!');
      } else {
        window.alert('No active Premium plan found for this Telegram User ID.');
      }
    } catch {
      window.alert('Please enter a valid numeric Telegram User ID.');
    }
  };

  const visibleFiles = useMemo(() => {
    if (category !== 'saved') return files;
    const set = new Set(myListIds);
    return files.filter((f) => set.has(f.short_id));
  }, [files, category, myListIds]);

  const extraWords = useMemo(
    () =>
      (config.clean_words || '')
        .split(',')
        .map((w) => w.trim())
        .filter(Boolean),
    [config.clean_words]
  );

  const visibleCategories = useMemo(() => {
    const hidden = new Set(config.hidden_categories || []);
    return CATEGORIES.filter((cat) => !hidden.has(cat.id));
  }, [config.hidden_categories]);

  const groupedSuggestions = useMemo(
    () => groupFilesByTitle(suggestItems, extraWords).slice(0, 5),
    [suggestItems, extraWords]
  );

  const groupedByTitle = useMemo(
    () => groupFilesByTitle(visibleFiles, extraWords),
    [visibleFiles, extraWords]
  );
  const trendingGrouped = useMemo(
    () => groupFilesByTitle(trending, extraWords),
    [trending, extraWords]
  );
  const requestUrl = config.request_group_url || 'https://t.me/aksearch';
  const groups =
    sort === 'largest'
      ? [{ label: 'Sorted by Size' as const, items: groupedByTitle }]
      : groupFilesByTime(groupedByTitle);
  const totalPages = Math.max(1, Math.ceil(total / 60));

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-[#09090b] dark:text-zinc-100">
      <header className="border-b border-slate-200 bg-white/85 backdrop-blur-md dark:border-zinc-800/80 dark:bg-[#09090b]/90">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => {
              setQ('');
              setDebouncedQ('');
              setCategory('all');
              setQualityFilter('all');
              setSort('newest');
              setPage(1);
              window.history.replaceState({}, '', '/');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-600 text-white shadow-sm shadow-rose-600/30">
              <Clapperboard className="h-4 w-4" />
            </div>
            <h1 className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
              {config.site_title === 'TeleIndex' ? (
                <>
                  TELE <span className="text-rose-500">INDEX</span>
                </>
              ) : (
                config.site_title
              )}
            </h1>
          </button>

          <div className="flex items-center gap-2">
            {stats && (
              <div className="hidden items-center gap-2 rounded-full border border-slate-200 bg-slate-100/70 px-3 py-1 text-xs font-medium text-slate-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 sm:flex">
                <DbIcon className="h-3.5 w-3.5 text-rose-500" />
                <span>{stats.total_files} files</span>
                <span>•</span>
                <span>{formatBytes(stats.total_size)}</span>
              </div>
            )}
            {config.premium_channel_enabled && (
              <button
                onClick={handleVipClick}
                title={isVip ? 'VIP Active' : 'Unlock VIP Premium'}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-semibold transition ${
                  isVip
                    ? 'border-amber-500/40 bg-amber-500/20 text-amber-400'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-900'
                }`}
              >
                <Crown className="h-3.5 w-3.5 text-amber-400" />
                <span className="hidden sm:inline">{isVip ? 'VIP Active' : 'VIP'}</span>
              </button>
            )}
            <a
              href={requestUrl}
              target="_blank"
              rel="noreferrer"
              title="Request File"
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-2.5 py-2 text-xs font-semibold text-white transition hover:bg-rose-500"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Request</span>
            </a>
            <button
              onClick={onToggleDark}
              title="Toggle theme"
              className="rounded-xl border border-slate-200 p-2 text-slate-600 transition hover:bg-slate-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              onClick={onOpenAdmin}
              title="Admin Panel"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-900"
            >
              <Settings className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Admin</span>
            </button>
          </div>
        </div>
      </header>

      <div className="sticky top-0 z-30 border-b border-slate-200 bg-slate-50/90 backdrop-blur-md dark:border-zinc-800/80 dark:bg-[#09090b]/90">
        <div className="mx-auto flex max-w-7xl flex-col gap-2.5 px-4 py-2.5 sm:px-6">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative flex-1" ref={searchBoxRef}>
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={q}
                onFocus={() => setSearchFocused(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' || e.key === 'Enter') {
                    setSearchFocused(false);
                    if (e.key === 'Enter') e.currentTarget.blur();
                  }
                }}
                onChange={(e) => setQ(e.target.value)}
                placeholder={
                  category === 'adult'
                    ? 'Search 18+ files...'
                    : 'Search movies, series, files...'
                }
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-10 pr-8 text-sm outline-none transition focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20 dark:border-zinc-800 dark:bg-zinc-900"
              />
              {q && (
                <button
                  type="button"
                  onClick={() => {
                    setQ('');
                    setSuggestItems([]);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}

              {searchFocused && q.trim().length < 2 && recentSearches.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-40 mt-1.5 rounded-xl border border-slate-200 bg-white p-3 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Recent Searches
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        localStorage.removeItem('teleindex_recent_searches');
                        setRecentSearches([]);
                      }}
                      className="text-[11px] text-rose-400 hover:underline"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {recentSearches.map((term) => (
                      <button
                        key={term}
                        type="button"
                        onClick={() => {
                          setQ(term);
                          setSearchFocused(false);
                        }}
                        className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs text-slate-700 hover:border-rose-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                      >
                        <Clock className="h-3 w-3 text-zinc-400" />
                        {term}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {searchFocused && q.trim().length >= 2 && groupedSuggestions.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-40 mt-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
                  {groupedSuggestions.map((item) => (
                    <button
                      key={`sug-dd-${item.groupKey}`}
                      type="button"
                      onClick={() => {
                        setSearchFocused(false);
                        onOpenFile(item);
                      }}
                      className="flex w-full items-center gap-3 border-b border-slate-100 px-3 py-2 text-left transition last:border-b-0 hover:bg-slate-100 dark:border-zinc-800/80 dark:hover:bg-zinc-800/70"
                    >
                      {item.posterUrl ? (
                        <img
                          src={item.posterUrl}
                          alt={item.cleanTitle}
                          loading="lazy"
                          decoding="async"
                          className="h-10 w-7 shrink-0 rounded object-cover"
                        />
                      ) : (
                        <div className="flex h-10 w-7 shrink-0 items-center justify-center rounded bg-rose-500/15 text-rose-400">
                          <Film className="h-3.5 w-3.5" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-slate-900 dark:text-zinc-100">
                          {item.cleanTitle}
                        </p>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[10px]">
                          {item.qualities[0] && (
                            <span className="rounded bg-rose-600 px-1.5 py-0.5 font-semibold text-white">
                              {item.qualities[0]}
                            </span>
                          )}
                          {item.rating && (
                            <span className="inline-flex items-center gap-0.5 font-semibold text-amber-400">
                              <Star className="h-2.5 w-2.5 fill-amber-400" />
                              {item.rating}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <select
                value={qualityFilter}
                onChange={(e) => {
                  setPage(1);
                  setQualityFilter(e.target.value);
                }}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium outline-none dark:border-zinc-800 dark:bg-zinc-900"
              >
                {QUALITIES.map((qual) => (
                  <option key={qual} value={qual}>
                    {qual === 'all' ? 'All Qualities' : qual}
                  </option>
                ))}
              </select>

              <select
                value={sort}
                onChange={(e) => {
                  setPage(1);
                  setSort(e.target.value as 'newest' | 'oldest' | 'largest');
                }}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium outline-none dark:border-zinc-800 dark:bg-zinc-900"
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
                <option value="largest">Largest Size</option>
              </select>

              <div className="flex rounded-xl border border-slate-200 bg-white p-1 dark:border-zinc-800 dark:bg-zinc-900">
                <button
                  onClick={() => setViewMode('grid')}
                  className={`rounded-lg p-1.5 ${
                    viewMode === 'grid'
                      ? 'bg-rose-600 text-white'
                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  <LayoutGrid className="h-4 w-4" />
                </button>
                <button
                  onClick={() => setViewMode('list')}
                  className={`rounded-lg p-1.5 ${
                    viewMode === 'list'
                      ? 'bg-rose-600 text-white'
                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  <List className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-0.5">
            {visibleCategories.map((cat) => (
              <button
                key={cat.id}
                onClick={() => {
                  if (cat.id === 'adult') {
                    const until = Number(localStorage.getItem('teleindex_adult_until') || '0');
                    if (config.adult_verifier_enabled && !isVip && until <= Date.now()) {
                      setAdultVerifyErr('');
                      setAdultModalOpen(true);
                      return;
                    }
                    if (!adultVerified) {
                      const ok = window.confirm(
                        'This category contains 18+ content. Confirm you are 18 or older to view.'
                      );
                      if (!ok) return;
                      sessionStorage.setItem('teleindex_18_ok', '1');
                      setAdultVerified(true);
                    }
                  }
                  setPage(1);
                  setCategory(cat.id);
                }}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3.5 py-1 text-xs font-medium transition ${
                  category === cat.id
                    ? 'bg-rose-600 text-white shadow-sm shadow-rose-600/30'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800'
                }`}
              >
                {cat.id === 'saved' && <Bookmark className="h-3 w-3" />}
                {cat.id === 'saved' ? `My List (${myListIds.length})` : cat.label}
              </button>
            ))}
            {category === 'adult' && (
              <button
                onClick={() => {
                  const next = !safeBlur;
                  setSafeBlur(next);
                  localStorage.setItem('teleindex_safe_blur', next ? '1' : '0');
                }}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  safeBlur
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                    : 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                }`}
                title="Toggle 18+ thumbnail blur"
              >
                {safeBlur ? 'Safe Blur: ON' : 'Safe Blur: OFF'}
              </button>
            )}
          </div>
        </div>
      </div>

      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
        {config.maintenance_mode && (
          <div className="mb-5 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
            🛠️ {config.maintenance_message || 'We are currently undergoing maintenance. Please check back shortly!'}
          </div>
        )}
        {config.ad_banner_enabled && !isVip && (config.ad_banner_text || config.ad_banner_image_url) && (
          <a
            href={config.ad_banner_link || '#'}
            target={config.ad_banner_link ? '_blank' : undefined}
            rel="noreferrer"
            onClick={() => {
              trackAdClick().catch(() => {});
            }}
            className="mb-5 flex items-center justify-between gap-3 overflow-hidden rounded-2xl border border-zinc-800 bg-gradient-to-r from-zinc-900 via-zinc-900 to-rose-950/40 p-2.5 transition hover:border-rose-500/50 sm:p-3"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              {config.ad_banner_image_url && (
                <img
                  src={config.ad_banner_image_url}
                  alt="Sponsored"
                  loading="lazy"
                  decoding="async"
                  className="h-14 w-28 shrink-0 rounded-lg object-cover sm:h-16 sm:w-32"
                />
              )}
              <div className="min-w-0">
                <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-rose-300">
                  Sponsored
                </span>
                {config.ad_banner_text && (
                  <p className="mt-0.5 truncate text-xs font-semibold text-zinc-100 sm:text-sm">
                    {config.ad_banner_text}
                  </p>
                )}
              </div>
            </div>
            {config.ad_banner_link && (
              <span className="shrink-0 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm shadow-rose-600/30">
                Open
              </span>
            )}
          </a>
        )}
        {popupOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <div className="w-full max-w-md space-y-4 rounded-2xl border border-zinc-800 bg-zinc-950 p-5 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-white">
                  {config.popup_ad_title || 'Sponsored'}
                </h3>
                <button
                  onClick={() => {
                    localStorage.setItem('teleindex_popup_until', String(Date.now() + 24 * 3600_000));
                    setPopupOpen(false);
                  }}
                  className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {config.popup_ad_image_url && (
                <img
                  src={config.popup_ad_image_url}
                  alt="Sponsored"
                  loading="lazy"
                  decoding="async"
                  className="max-h-52 w-full rounded-xl object-cover"
                />
              )}
              {config.popup_ad_text && (
                <p className="text-sm text-zinc-300">{config.popup_ad_text}</p>
              )}
              <div className="flex gap-2">
                {config.popup_ad_link && (
                  <a
                    href={config.popup_ad_link}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => {
                      localStorage.setItem('teleindex_popup_until', String(Date.now() + 24 * 3600_000));
                      trackAdClick().catch(() => {});
                      setPopupOpen(false);
                    }}
                    className="flex-1 rounded-xl bg-rose-600 px-4 py-2.5 text-center text-xs font-semibold text-white hover:bg-rose-500"
                  >
                    Open Link
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    localStorage.setItem('teleindex_popup_until', String(Date.now() + 24 * 3600_000));
                    setPopupOpen(false);
                  }}
                  className="rounded-xl border border-zinc-700 px-4 py-2.5 text-xs font-semibold text-zinc-300 hover:bg-zinc-800"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
        {adultModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <div className="w-full max-w-md space-y-4 rounded-2xl border border-zinc-800 bg-zinc-950 p-5 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-white">18+ Access Verification</h3>
                <button
                  onClick={() => setAdultModalOpen(false)}
                  className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-xs text-zinc-400">
                Verify once via shortener to unlock the 18+ section for{' '}
                <strong className="text-zinc-200">{config.adult_unlock_hours ?? 12} hours</strong>, or use a VIP account for instant access.
              </p>
              <button
                type="button"
                disabled={adultVerifying}
                onClick={async () => {
                  setAdultVerifying(true);
                  setAdultVerifyErr('');
                  try {
                    const res = await startAdultVerify(window.location.origin + '/');
                    window.location.href = res.url;
                  } catch (err) {
                    setAdultVerifyErr(String(err));
                    setAdultVerifying(false);
                  }
                }}
                className="w-full rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-50"
              >
                {adultVerifying ? 'Preparing link...' : `Verify via Shortener (${config.adult_unlock_hours ?? 12}h Unlock)`}
              </button>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!adultPin.trim()) return;
                  setAdultVerifyErr('');
                  try {
                    const res = await verifyAdultAccess({ pin: adultPin.trim() });
                    const until = Date.now() + (res.hours || 12) * 3600_000;
                    localStorage.setItem('teleindex_adult_until', String(until));
                    sessionStorage.setItem('teleindex_18_ok', '1');
                    setAdultVerified(true);
                    setAdultModalOpen(false);
                    setAdultPin('');
                    setPage(1);
                    setCategory('adult');
                  } catch {
                    setAdultVerifyErr('Invalid PIN.');
                  }
                }}
                className="flex gap-2"
              >
                <input
                  value={adultPin}
                  onChange={(e) => setAdultPin(e.target.value)}
                  placeholder="Or enter backup PIN..."
                  className="flex-1 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white outline-none focus:border-rose-500"
                />
                <button
                  type="submit"
                  className="rounded-xl border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-700"
                >
                  Unlock
                </button>
              </form>
              {config.premium_url && (
                <a
                  href={config.premium_url}
                  target="_blank"
                  rel="noreferrer"
                  className="block w-full rounded-xl border border-amber-500/40 bg-amber-500/15 py-2 text-center text-xs font-semibold text-amber-300 hover:bg-amber-500/25"
                >
                  Get VIP (Instant Access, No Ads)
                </a>
              )}
              {adultVerifyErr && <p className="text-xs text-rose-400">{adultVerifyErr}</p>}
            </div>
          </div>
        )}
        {loading ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {Array.from({ length: 12 }).map((_, idx) => (
              <div
                key={idx}
                className="aspect-[2/3] animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/60"
              />
            ))}
          </div>
        ) : groupedByTitle.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 py-16 text-center dark:border-zinc-800">
            <p className="text-base font-medium text-slate-600 dark:text-zinc-300">
              {category === 'saved' ? 'Your My List is empty' : 'No files found'}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              {category === 'saved'
                ? 'Tap the bookmark icon on any card to save it here.'
                : 'Try a different search term or request this file in our group.'}
            </p>
            {category !== 'saved' && (
              <a
                href={requestUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-500"
              >
                <MessageSquarePlus className="h-4 w-4" />
                Request in Telegram Group
              </a>
            )}
          </div>
        ) : (
          <div className="space-y-7">
            {page === 1 && !effectiveQuery && category === 'all' && trendingGrouped.length > 0 && (
              <section>
                <div className="mb-2.5 flex items-center gap-2">
                  <Flame className="h-3.5 w-3.5 text-rose-500" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                    Trending Now
                  </h2>
                </div>
                <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
                  {trendingGrouped.slice(0, 10).map((item) => (
                    <button
                      key={`trend-${item.groupKey}`}
                      onClick={() => onOpenFile(item)}
                      className="flex w-60 shrink-0 items-center gap-3 rounded-xl border border-slate-200 bg-white p-2 text-left transition hover:border-rose-500/60 dark:border-zinc-800 dark:bg-zinc-900/80 dark:hover:border-rose-500/50"
                    >
                      {item.posterUrl ? (
                        <img
                          src={item.posterUrl}
                          alt={item.cleanTitle}
                          loading="lazy"
                          decoding="async"
                          className="h-14 w-10 shrink-0 rounded-lg object-cover"
                        />
                      ) : (
                        <div className="flex h-14 w-10 shrink-0 items-center justify-center rounded-lg bg-rose-500/15 text-rose-400">
                          <Film className="h-4 w-4" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-slate-900 dark:text-zinc-100">
                          {item.cleanTitle}
                        </p>
                        <div className="mt-1 flex items-center gap-1.5 text-[10px]">
                          {item.qualities[0] && (
                            <span className="rounded bg-rose-600 px-1.5 py-0.5 font-semibold text-white">
                              {item.qualities[0]}
                            </span>
                          )}
                          {item.rating && (
                            <span className="inline-flex items-center gap-0.5 font-semibold text-amber-400">
                              <Star className="h-2.5 w-2.5 fill-amber-400" />
                              {item.rating}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {groups.map((group) => (
              <section key={group.label}>
                <div className="mb-3 flex items-center gap-2">
                  <h2 className="border-l-4 border-rose-600 pl-2.5 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-zinc-200">
                    {group.label}
                  </h2>
                  <div className="h-px flex-1 bg-slate-200 dark:bg-zinc-800/80" />
                </div>
                <div
                  className={
                    viewMode === 'grid'
                      ? 'grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6'
                      : 'space-y-2.5'
                  }
                >
                  {group.items.map((item) => (
                    <FileCard
                      key={item.groupKey}
                      group={item}
                      viewMode={viewMode}
                      onSelect={onOpenFile}
                      bookmarked={watchlistIds.includes(item.primary.short_id)}
                      onToggleBookmark={handleToggleBookmark}
                      blurAdult={safeBlur}
                    />
                  ))}
                </div>
              </section>
            ))}

            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-3 pt-4">
                <button
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium disabled:opacity-40 dark:border-zinc-800"
                >
                  Previous
                </button>
                <span className="text-xs text-zinc-500">
                  Page {page} of {totalPages}
                </span>
                <button
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium disabled:opacity-40 dark:border-zinc-800"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
