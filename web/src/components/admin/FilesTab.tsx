import { useEffect, useState } from 'react';
import { Copy, Eye, EyeOff, Film, Image as ImageIcon, Pin, ShieldAlert, Trash2 } from 'lucide-react';
import {
  adminBulkDeleteFiles,
  adminBulkDeleteFilesByIds,
  adminCleanAllDuplicates,
  adminDeleteFile,
  adminDeleteFilesByQuery,
  adminListChannels,
  adminListFiles,
  adminScanDuplicates,
  adminUpdateFile,
  resolveMediaUrl,
  type DuplicateScanGroup,
} from '../../api/client';
import type { ChannelItem, FileItem } from '../../types';
import { formatBytes } from '../../utils/format';

export function FilesTab({ adminKey }: { adminKey: string }) {
  const [files, setFiles] = useState<FileItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [channels, setChannels] = useState<ChannelItem[]>([]);
  const [selectedChannel, setSelectedChannel] = useState('');
  const [quickFilter, setQuickFilter] = useState<'all' | 'pinned' | 'hidden' | 'no_poster' | 'adult' | 'direct_link'>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [statusMsg, setStatusMsg] = useState('');
  const [dupOpen, setDupOpen] = useState(false);
  const [dupMode, setDupMode] = useState<'exact' | 'name_size'>('exact');
  const [dupKeep, setDupKeep] = useState<'newest' | 'oldest' | 'most_clicked'>('newest');
  const [dupLoading, setDupLoading] = useState(false);
  const [dupResult, setDupResult] = useState<{
    total_groups: number;
    total_duplicates: number;
    recoverable_bytes: number;
    groups: DuplicateScanGroup[];
  } | null>(null);

  const load = () => {
    adminListFiles(adminKey, {
      page,
      limit: 50,
      q,
      chatId: selectedChannel ? Number(selectedChannel) : undefined,
      onlyPinned: quickFilter === 'pinned',
      onlyHidden: quickFilter === 'hidden',
      missingPoster: quickFilter === 'no_poster',
      category:
        quickFilter === 'adult'
          ? 'adult'
          : quickFilter === 'direct_link'
          ? 'direct_link'
          : undefined,
    }).then((res) => {
      setFiles(res.items);
      setTotal(res.total);
      setSelectedIds([]);
    });
  };

  useEffect(() => {
    adminListChannels(adminKey).then(setChannels).catch(() => {});
  }, [adminKey]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [adminKey, q, page, selectedChannel, quickFilter]);

  const handleDeleteAll = async () => {
    const first = window.confirm('Delete ALL indexed files from database? This cannot be undone!');
    if (!first) return;
    const typed = window.prompt('Type DELETE_ALL to confirm deleting every file:');
    if (typed !== 'DELETE_ALL') return;
    const res = await adminBulkDeleteFiles(adminKey, { confirm: 'DELETE_ALL' });
    setStatusMsg(`Deleted ${res.deleted} files.`);
    setPage(1);
    load();
  };

  const handleDeleteChannel = async () => {
    if (!selectedChannel) return;
    const ok = window.confirm(`Delete all indexed files from channel ${selectedChannel}?`);
    if (!ok) return;
    const res = await adminBulkDeleteFiles(adminKey, { chatId: Number(selectedChannel) });
    setStatusMsg(`Deleted ${res.deleted} files from channel ${selectedChannel}.`);
    setPage(1);
    load();
  };

  const totalPages = Math.max(1, Math.ceil(total / 50));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <input
          value={q}
          onChange={(e) => {
            setPage(1);
            setQ(e.target.value);
          }}
          placeholder="Filter indexed files..."
          className="w-full max-w-sm rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedChannel}
            onChange={(e) => {
              setPage(1);
              setSelectedChannel(e.target.value);
            }}
            className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs outline-none"
          >
            <option value="">All Channels</option>
            {channels.map((ch) => (
              <option key={ch.chat_id} value={ch.chat_id}>
                {ch.title || ch.chat_id}
              </option>
            ))}
          </select>
          {q.trim() && (
            <button
              onClick={async () => {
                if (
                  !window.confirm(
                    `Delete ALL ${total} file(s) matching "${q.trim()}"? This cannot be undone!`
                  )
                )
                  return;
                const res = await adminDeleteFilesByQuery(
                  adminKey,
                  q.trim(),
                  selectedChannel ? Number(selectedChannel) : undefined
                );
                setStatusMsg(`Deleted ${res.deleted} matching file(s).`);
                load();
              }}
              className="rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/25"
            >
              Delete All Matching ({total})
            </button>
          )}
          {selectedIds.length > 0 && (
            <button
              onClick={async () => {
                if (
                  !window.confirm(
                    `Delete ${selectedIds.length} selected file(s)?`
                  )
                )
                  return;
                const res = await adminBulkDeleteFilesByIds(adminKey, selectedIds);
                setStatusMsg(`Deleted ${res.deleted} selected file(s).`);
                load();
              }}
              className="rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-500"
            >
              Delete Selected ({selectedIds.length})
            </button>
          )}
          <button
            onClick={handleDeleteChannel}
            disabled={!selectedChannel}
            className="rounded-xl border border-rose-500/40 px-3 py-2 text-xs font-semibold text-rose-400 hover:bg-rose-500/10 disabled:opacity-40"
          >
            Delete Channel&apos;s Files
          </button>
          <button
            onClick={handleDeleteAll}
            className="rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-500"
          >
            Delete All Files
          </button>
          <button
            type="button"
            onClick={() => setDupOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/25"
          >
            <Copy className="h-3.5 w-3.5" />
            Duplicate Scanner
          </button>
        </div>
      </div>

      {dupOpen && (
        <div className="space-y-3 rounded-2xl border border-cyan-500/30 bg-zinc-900/80 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-white">Duplicate File Scanner</h3>
              <p className="text-[11px] text-zinc-400">
                1 original copy stays safe in every group; only extra duplicates are removed.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={dupMode}
                onChange={(e) => setDupMode(e.target.value as 'exact' | 'name_size')}
                className="rounded-xl border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 outline-none"
              >
                <option value="exact">Exact (Telegram File ID)</option>
                <option value="name_size">Name + Size Match</option>
              </select>
              <select
                value={dupKeep}
                onChange={(e) =>
                  setDupKeep(e.target.value as 'newest' | 'oldest' | 'most_clicked')
                }
                className="rounded-xl border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 outline-none"
              >
                <option value="newest">Keep Newest</option>
                <option value="oldest">Keep Oldest</option>
                <option value="most_clicked">Keep Most Clicked</option>
              </select>
              <button
                type="button"
                disabled={dupLoading}
                onClick={async () => {
                  setDupLoading(true);
                  try {
                    const res = await adminScanDuplicates(adminKey, dupMode, dupKeep);
                    setDupResult(res);
                  } finally {
                    setDupLoading(false);
                  }
                }}
                className="rounded-xl bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
              >
                {dupLoading ? 'Scanning...' : 'Scan Now'}
              </button>
            </div>
          </div>

          {dupResult && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3.5 py-2.5 text-xs">
                <span className="text-zinc-200">
                  Found <strong>{dupResult.total_groups}</strong> group(s) •{' '}
                  <strong className="text-rose-400">{dupResult.total_duplicates}</strong> duplicate
                  file(s) •{' '}
                  <strong className="text-emerald-400">
                    {formatBytes(dupResult.recoverable_bytes)}
                  </strong>{' '}
                  recoverable
                </span>
                {dupResult.total_duplicates > 0 && (
                  <button
                    type="button"
                    disabled={dupLoading}
                    onClick={async () => {
                      if (
                        !window.confirm(
                          `Delete ALL ${dupResult.total_duplicates} duplicate file(s) from database? Original copy of every group will be kept safe (Telegram channel is untouched).`
                        )
                      )
                        return;
                      setDupLoading(true);
                      try {
                        const res = await adminCleanAllDuplicates(adminKey, dupMode, dupKeep);
                        setStatusMsg(`Deleted ALL ${res.deleted} duplicate file(s)!`);
                        const refreshed = await adminScanDuplicates(adminKey, dupMode, dupKeep);
                        setDupResult(refreshed);
                        load();
                      } finally {
                        setDupLoading(false);
                      }
                    }}
                    className="rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                  >
                    {dupLoading ? 'Deleting...' : `Delete All Duplicates (${dupResult.total_duplicates})`}
                  </button>
                )}
              </div>

              {dupResult.groups.length > 0 && (
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {dupResult.groups.map((g) => (
                    <div
                      key={g.key}
                      className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold text-emerald-400">
                          KEEP: {g.keep.file_name}
                        </span>
                        <span className="shrink-0 text-[11px] text-zinc-400">
                          {formatBytes(g.keep.file_size)} • {g.keep.clicks ?? 0} clicks
                        </span>
                      </div>
                      {g.duplicates.map((d) => (
                        <div
                          key={d.short_id}
                          className="flex items-center justify-between gap-2 pl-3 text-[11px] text-rose-300"
                        >
                          <span className="truncate">
                            DUP: {d.file_name} ({d.channel_title || d.short_id})
                          </span>
                          <span className="shrink-0 text-zinc-500">
                            {formatBytes(d.file_size)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {statusMsg && <p className="text-xs text-emerald-400">{statusMsg}</p>}

      <div className="flex flex-wrap items-center gap-1.5">
        {[
          { id: 'all', label: 'All' },
          { id: 'pinned', label: 'Pinned' },
          { id: 'hidden', label: 'Hidden' },
          { id: 'no_poster', label: 'No Poster' },
          { id: 'adult', label: '18+' },
          { id: 'direct_link', label: 'Direct Links' },
        ].map((chip) => (
          <button
            key={chip.id}
            type="button"
            onClick={() => {
              setQuickFilter(chip.id as typeof quickFilter);
              setPage(1);
            }}
            className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
              quickFilter === chip.id
                ? 'border-rose-500 bg-rose-600 text-white'
                : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {chip.label}
          </button>
        ))}
      </div>

      {files.length > 0 && (
        <label className="inline-flex items-center gap-2 text-xs text-slate-400">
          <input
            type="checkbox"
            checked={files.length > 0 && selectedIds.length === files.length}
            onChange={(e) =>
              setSelectedIds(e.target.checked ? files.map((f) => f.short_id) : [])
            }
            className="rounded border-slate-600 bg-slate-900"
          />
          Select all on this page ({files.length})
        </label>
      )}

      <div className="space-y-2">
        {files.map((f) => (
          <div
            key={f.short_id}
            className="flex flex-col gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <input
                type="checkbox"
                checked={selectedIds.includes(f.short_id)}
                onChange={(e) =>
                  setSelectedIds((prev) =>
                    e.target.checked
                      ? [...prev, f.short_id]
                      : prev.filter((id) => id !== f.short_id)
                  )
                }
                className="mt-1 shrink-0 rounded border-zinc-600 bg-zinc-950"
              />
              {f.poster_url ? (
                <img
                  src={resolveMediaUrl(f.poster_url) || ''}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="h-14 w-10 shrink-0 rounded-lg border border-zinc-800 object-cover"
                />
              ) : (
                <div className="flex h-14 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-500">
                  <Film className="h-4 w-4" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-semibold text-zinc-100">
                  {f.file_name}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
                  <span>{formatBytes(f.file_size)}</span>
                  <span>•</span>
                  <span>{f.clicks} clicks</span>
                  <span>•</span>
                  <code className="rounded bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-300">
                    {f.short_id}
                  </code>
                  {f.pinned && (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                      Pinned
                    </span>
                  )}
                  {f.hidden && (
                    <span className="rounded bg-zinc-700/60 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-300">
                      Hidden
                    </span>
                  )}
                  {f.category === 'adult' && (
                    <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-400">
                      18+
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap shrink-0 items-center gap-1.5">
              <button
                onClick={async () => {
                  const nextUrl = window.prompt(
                    'Enter new Poster Image URL (leave empty to clear):',
                    f.poster_url || ''
                  );
                  if (nextUrl === null) return;
                  await adminUpdateFile(adminKey, f.short_id, {
                    poster_url: nextUrl.trim(),
                  });
                  setStatusMsg(`Updated poster for ${f.short_id}.`);
                  load();
                }}
                title="Edit Poster URL"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-sky-500 hover:text-sky-400"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                Poster
              </button>
              <button
                onClick={() =>
                  adminUpdateFile(adminKey, f.short_id, {
                    category: f.category === 'adult' ? 'video' : 'adult',
                  }).then(load)
                }
                title={f.category === 'adult' ? 'Remove 18+ tag' : 'Mark 18+'}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium ${
                  f.category === 'adult'
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-400'
                    : 'border-slate-700 text-slate-300 hover:border-rose-500 hover:text-rose-400'
                }`}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                18+
              </button>
              <button
                onClick={() =>
                  adminUpdateFile(adminKey, f.short_id, { pinned: !f.pinned }).then(load)
                }
                title={f.pinned ? 'Unpin from Top' : 'Pin to Top'}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium ${
                  f.pinned
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-400'
                    : 'border-slate-700 text-slate-300 hover:border-amber-500 hover:text-amber-400'
                }`}
              >
                <Pin className="h-3.5 w-3.5" />
                {f.pinned ? 'Pinned' : 'Pin'}
              </button>
              <button
                onClick={() =>
                  adminUpdateFile(adminKey, f.short_id, { hidden: !f.hidden }).then(load)
                }
                title={f.hidden ? 'Unhide' : 'Hide'}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-sky-500 hover:text-sky-400"
              >
                {f.hidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                {f.hidden ? 'Show' : 'Hide'}
              </button>
              <button
                onClick={() => adminDeleteFile(adminKey, f.short_id).then(load)}
                title="Delete"
                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 px-2 py-1 text-[11px] font-medium text-rose-400 hover:bg-rose-500/15"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Del
              </button>
            </div>
          </div>
        ))}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded-xl border border-slate-700 px-3 py-1.5 text-xs disabled:opacity-40"
          >
            Previous
          </button>
          <span className="text-xs text-slate-400">
            Page {page} of {totalPages} ({total} files)
          </span>
          <button
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="rounded-xl border border-slate-700 px-3 py-1.5 text-xs disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
