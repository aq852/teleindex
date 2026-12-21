import { useEffect, useState } from 'react';
import { RefreshCw, Search, Send, Users } from 'lucide-react';
import {
  adminGetBroadcastStatus,
  adminGetLogs,
  adminGetOverview,
  adminListUsers,
  adminStartBroadcast,
} from '../../api/client';
import { formatBytes } from '../../utils/format';

export function LogsTab({ adminKey }: { adminKey: string }) {
  const [lines, setLines] = useState<string[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [userPage, setUserPage] = useState(1);
  const [usersData, setUsersData] = useState<{
    items: Array<{
      user_id: number;
      first_name?: string | null;
      username?: string | null;
      joined_at?: string;
      last_seen?: string;
    }>;
    total: number;
  }>({ items: [], total: 0 });
  const [broadcastText, setBroadcastText] = useState('');
  const [broadcastStatus, setBroadcastStatus] = useState<{
    running: boolean;
    total: number;
    sent: number;
    failed: number;
    removed: number;
  } | null>(null);
  const [overview, setOverview] = useState<{
    total_files: number;
    total_size: number;
    bot_users: number;
    user_stats?: {
      total: number;
      new_24h: number;
      active_24h: number;
      active_7d: number;
    };
    premium_users: number;
    pending_deletes: number;
    bot_username: string;
    databases?: Array<{
      index: number;
      name: string;
      objects: number;
      used_bytes: number;
      max_bytes: number;
    }>;
  } | null>(null);

  const load = () => {
    adminGetOverview(adminKey).then(setOverview).catch(() => {});
    adminGetLogs(adminKey).then((res) => setLines(res.lines)).catch(() => {});
    adminGetBroadcastStatus(adminKey).then(setBroadcastStatus).catch(() => {});
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastText.trim()) return;
    try {
      await adminStartBroadcast(adminKey, broadcastText.trim());
      setBroadcastText('');
      const st = await adminGetBroadcastStatus(adminKey);
      setBroadcastStatus(st);
    } catch (err) {
      window.alert(String(err));
    }
  };

  useEffect(() => {
    load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [adminKey]);

  useEffect(() => {
    adminListUsers(adminKey, { page: userPage, limit: 30, q: userSearch })
      .then((res) => setUsersData({ items: res.items, total: res.total }))
      .catch(() => {});
  }, [adminKey, userPage, userSearch]);

  return (
    <div className="space-y-5">
      {overview && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <p className="text-[11px] text-slate-400">Indexed Files</p>
            <p className="mt-1 text-lg font-bold text-white">{overview.total_files}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <p className="text-[11px] text-slate-400">Total Size</p>
            <p className="mt-1 text-lg font-bold text-white">{formatBytes(overview.total_size)}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <p className="text-[11px] text-slate-400">Bot Users</p>
            <p className="mt-1 text-lg font-bold text-white">{overview.bot_users}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <p className="text-[11px] text-slate-400">Active VIPs</p>
            <p className="mt-1 text-lg font-bold text-amber-400">{overview.premium_users}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <p className="text-[11px] text-slate-400">Pending Deletes</p>
            <p className="mt-1 text-lg font-bold text-sky-400">{overview.pending_deletes}</p>
          </div>
        </div>
      )}

      {overview?.user_stats && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <p className="text-[11px] text-slate-400">New Users (24h)</p>
            <p className="mt-1 text-lg font-bold text-emerald-400">
              +{overview.user_stats.new_24h}
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <p className="text-[11px] text-slate-400">Active Today (24h)</p>
            <p className="mt-1 text-lg font-bold text-white">
              {overview.user_stats.active_24h}
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <p className="text-[11px] text-slate-400">Active (7 days)</p>
            <p className="mt-1 text-lg font-bold text-white">
              {overview.user_stats.active_7d}
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
            <p className="text-[11px] text-slate-400">Total Reachable Users</p>
            <p className="mt-1 text-lg font-bold text-rose-400">
              {overview.user_stats.total}
            </p>
          </div>
        </div>
      )}

      <form
        onSubmit={handleBroadcast}
        className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            Broadcast to All Bot Users
          </h2>
          <span className="text-[11px] text-slate-400">
            Tip: For photo/video posts, reply to it in Bot DM with /broadcast
          </span>
        </div>
        <textarea
          rows={3}
          value={broadcastText}
          onChange={(e) => setBroadcastText(e.target.value)}
          placeholder="Type announcement or update message for all bot users..."
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-rose-500"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="submit"
            disabled={broadcastStatus?.running || !broadcastText.trim()}
            className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {broadcastStatus?.running ? 'Broadcasting...' : 'Send Broadcast'}
          </button>
          {broadcastStatus && broadcastStatus.total > 0 && (
            <span className="text-xs text-slate-300">
              {broadcastStatus.running ? 'Sending: ' : 'Last run: '}
              {broadcastStatus.sent}/{broadcastStatus.total} sent • {broadcastStatus.removed} blocked removed • {broadcastStatus.failed} failed
            </span>
          )}
        </div>
      </form>

      <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
            <Users className="h-4 w-4 text-rose-400" />
            Bot Users Directory ({usersData.total})
          </h2>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              value={userSearch}
              onChange={(e) => {
                setUserPage(1);
                setUserSearch(e.target.value);
              }}
              placeholder="Search name, @username, ID..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-3 text-xs text-slate-100 outline-none focus:border-rose-500 sm:w-64"
            />
          </div>
        </div>
        <div className="max-h-72 overflow-auto rounded-xl border border-slate-800 bg-slate-950/70">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 border-b border-slate-800 bg-slate-900 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Username</th>
                <th className="px-3 py-2">User ID</th>
                <th className="px-3 py-2">Joined</th>
                <th className="px-3 py-2">Last Seen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-slate-300">
              {usersData.items.map((u) => (
                <tr key={u.user_id} className="hover:bg-slate-900/50">
                  <td className="px-3 py-2 font-medium text-white">
                    {u.first_name || '—'}
                  </td>
                  <td className="px-3 py-2 text-sky-400">
                    {u.username ? `@${u.username.replace(/^@/, '')}` : '—'}
                  </td>
                  <td className="px-3 py-2 font-mono text-[11px] text-slate-400">
                    {u.user_id}
                  </td>
                  <td className="px-3 py-2 text-[11px] text-slate-400">
                    {u.joined_at ? new Date(u.joined_at).toLocaleDateString() : '—'}
                  </td>
                  <td className="px-3 py-2 text-[11px] text-slate-400">
                    {u.last_seen ? new Date(u.last_seen).toLocaleString() : '—'}
                  </td>
                </tr>
              ))}
              {usersData.items.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                    No users found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {usersData.total > 30 && (
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Page {userPage}</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={userPage <= 1}
                onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-slate-700 px-2.5 py-1 disabled:opacity-40"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={userPage * 30 >= usersData.total}
                onClick={() => setUserPage((p) => p + 1)}
                className="rounded-lg border border-slate-700 px-2.5 py-1 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {overview?.databases && overview.databases.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {overview.databases.map((d) => {
            const pct = Math.min(100, Math.round((d.used_bytes / d.max_bytes) * 100));
            return (
              <div
                key={d.index}
                className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">{d.name}</span>
                  <span className="text-slate-400">
                    {formatBytes(d.used_bytes)} / {formatBytes(d.max_bytes)} ({d.objects} docs)
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full transition-all ${
                      pct >= 85 ? 'bg-rose-500' : 'bg-emerald-500'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Live Server &amp; Bot Logs (last 200 lines)
          </h2>
          <button
            onClick={load}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-900"
          >
            <RefreshCw className="h-3 w-3" />
            Refresh
          </button>
        </div>
        <div className="max-h-96 overflow-y-auto rounded-xl bg-black/60 p-3 font-mono text-[11px] leading-relaxed text-slate-300">
          {lines.length === 0 ? (
            <p className="text-slate-500">No log lines captured yet.</p>
          ) : (
            lines.slice().reverse().map((ln, idx) => (
              <div key={idx} className="whitespace-pre-wrap break-all border-b border-slate-900/60 py-0.5">
                {ln}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
