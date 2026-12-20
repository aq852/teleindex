import { useEffect, useMemo, useState } from 'react';
import {
  Crown,
  Database as DbIcon,
  Flame,
  LayoutGrid,
  List,
  MessageSquarePlus,
  Moon,
  Search,
  Settings,
  Sun,
} from 'lucide-react';
import {
  fetchFiles,
  fetchPremiumStatus,
  fetchPublicConfig,
  fetchStats,
  fetchTrending,
} from '../api/client';
import { FileCard } from '../components/FileCard';
import type { FileItem, PublicConfig, StatsResponse } from '../types';
import { formatBytes } from '../utils/format';
import { groupFilesByTime } from '../utils/timeGroup';
import { groupFilesByTitle, type GroupedFileItem } from '../utils/titleGroup';

const CATEGORIES = [
  { id: 'all', label: 'All' },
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
    site_subtitle: 'Fast, searchable Telegram file archive',
    auto_delete_seconds: 300,
    bot_username: '',
    request_group_url: 'https://t.me/aksearch',
  });
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [trending, setTrending] = useState<FileItem[]>([]);
  const [files, setFiles] = useState<FileItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [category, setCategory] = useState('all');
  const [qualityFilter, setQualityFilter] = useState('all');
  const [sort, setSort] = useState<'newest' | 'oldest' | 'largest'>('newest');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [loading, setLoading] = useState(true);
  const [adultVerified, setAdultVerified] = useState(
    () => sessionStorage.getItem('teleindex_18_ok') === '1'
  );
  const [vipUserId, setVipUserId] = useState<string>(
    () => localStorage.getItem('teleindex_vip_uid') || ''
  );
  const [isVip, setIsVip] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
      setDebouncedQ(q);
    }, 280);
    return () => clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    fetchPublicConfig().then(setConfig).catch(() => {});
    fetchStats().then(setStats).catch(() => {});
  }, []);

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
    fetchFiles({
      page,
      limit: 60,
      q: effectiveQuery,
      category,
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

  const groupedByTitle = useMemo(() => groupFilesByTitle(files), [files]);
  const trendingGrouped = useMemo(() => groupFilesByTitle(trending), [trending]);
  const requestUrl = config.request_group_url || 'https://t.me/aksearch';
  const groups =
    sort === 'largest'
      ? [{ label: 'Sorted by Size' as const, items: groupedByTitle }]
      : groupFilesByTime(groupedByTitle);
  const totalPages = Math.max(1, Math.ceil(total / 60));

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-slate-200 bg-white/80 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/80">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              {config.site_title}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {config.site_subtitle}
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            {stats && (
              <div className="hidden items-center gap-2 rounded-full border border-slate-200 bg-slate-100/70 px-3 py-1 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 sm:flex">
                <DbIcon className="h-3.5 w-3.5 text-sky-500" />
                <span>{stats.total_files} files</span>
                <span>•</span>
                <span>{formatBytes(stats.total_size)}</span>
              </div>
            )}
            {config.premium_channel_enabled && (
              <button
                onClick={handleVipClick}
                title={isVip ? 'VIP Active' : 'Unlock VIP Premium'}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  isVip
                    ? 'border-amber-500/40 bg-amber-500/20 text-amber-400'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-900'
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
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-sky-500"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Request</span>
            </a>
            <button
              onClick={onToggleDark}
              title="Toggle theme"
              className="rounded-xl border border-slate-200 p-2 text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              onClick={onOpenAdmin}
              title="Admin Panel"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-900"
            >
              <Settings className="h-3.5 w-3.5" />
              Admin
            </button>
          </div>
        </div>
      </header>

      <div className="sticky top-0 z-30 border-b border-slate-200 bg-slate-50/90 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/90">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3 sm:px-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search indexed files by name or caption..."
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 dark:border-slate-800 dark:bg-slate-900"
              />
            </div>

            <div className="flex items-center gap-2">
              <select
                value={qualityFilter}
                onChange={(e) => {
                  setPage(1);
                  setQualityFilter(e.target.value);
                }}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium outline-none dark:border-slate-800 dark:bg-slate-900"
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
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium outline-none dark:border-slate-800 dark:bg-slate-900"
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
                <option value="largest">Largest Size</option>
              </select>

              <div className="flex rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
                <button
                  onClick={() => setViewMode('grid')}
                  className={`rounded-lg p-1.5 ${
                    viewMode === 'grid'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <LayoutGrid className="h-4 w-4" />
                </button>
                <button
                  onClick={() => setViewMode('list')}
                  className={`rounded-lg p-1.5 ${
                    viewMode === 'list'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <List className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                onClick={() => {
                  if (cat.id === 'adult' && !adultVerified) {
                    const ok = window.confirm(
                      'This category contains 18+ content. Confirm you are 18 or older to view.'
                    );
                    if (!ok) return;
                    sessionStorage.setItem('teleindex_18_ok', '1');
                    setAdultVerified(true);
                  }
                  setPage(1);
                  setCategory(cat.id);
                }}
                className={`shrink-0 rounded-full px-3.5 py-1 text-xs font-medium transition ${
                  category === cat.id
                    ? 'bg-sky-600 text-white'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className="h-40 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/50"
              />
            ))}
          </div>
        ) : groupedByTitle.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 py-16 text-center dark:border-slate-800">
            <p className="text-base font-medium text-slate-600 dark:text-slate-300">
              No files found
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Try a different search term or filter, or request this file in our group.
            </p>
            {config.premium_channel_enabled && (
              <button
                onClick={handleVipClick}
                title={isVip ? 'VIP Active' : 'Unlock VIP Premium'}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  isVip
                    ? 'border-amber-500/40 bg-amber-500/20 text-amber-400'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-900'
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
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-500"
            >
              <MessageSquarePlus className="h-4 w-4" />
              Request in Telegram Group
            </a>
          </div>
        ) : (
          <div className="space-y-8">
            {page === 1 && !effectiveQuery && category === 'all' && trendingGrouped.length > 0 && (
              <section>
                <div className="mb-3 flex items-center gap-2">
                  <Flame className="h-4 w-4 text-amber-400" />
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                    Trending Now
                  </h2>
                  <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                </div>
                <div className="no-scrollbar flex gap-3 overflow-x-auto pb-2">
                  {trendingGrouped.slice(0, 8).map((item) => (
                    <div key={`trend-${item.groupKey}`} className="w-44 shrink-0">
                      <FileCard group={item} viewMode="grid" onSelect={onOpenFile} />
                    </div>
                  ))}
                </div>
              </section>
            )}
            {groups.map((group) => (
              <section key={group.label}>
                <div className="mb-3 flex items-center gap-2">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {group.label}
                  </h2>
                  <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                </div>
                <div
                  className={
                    viewMode === 'grid'
                      ? 'grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'
                      : 'space-y-2.5'
                  }
                >
                  {group.items.map((item) => (
                    <FileCard
                      key={item.groupKey}
                      group={item}
                      viewMode={viewMode}
                      onSelect={onOpenFile}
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
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium disabled:opacity-40 dark:border-slate-800"
                >
                  Previous
                </button>
                <span className="text-xs text-slate-500">
                  Page {page} of {totalPages}
                </span>
                <button
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium disabled:opacity-40 dark:border-slate-800"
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
