import { useEffect, useState } from 'react';
import { RefreshCw, Send } from 'lucide-react';
import {
  adminGetBroadcastStatus,
  adminGetLogs,
  adminGetOverview,
  adminStartBroadcast,
} from '../../api/client';
import { formatBytes } from '../../utils/format';

export function LogsTab({ adminKey }: { adminKey: string }) {
  const [lines, setLines] = useState<string[]>([]);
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
