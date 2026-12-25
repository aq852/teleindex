import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Link2,
  MessageSquarePlus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  adminDeleteRequest,
  adminGrantVerification,
  adminListRequests,
  adminListVerifications,
  adminMarkRequestDone,
  adminRevokeVerification,
} from '../../api/client';
import type { MissingRequestItem } from '../../types';

export function InsightsTab({ adminKey }: { adminKey: string }) {
  const [requests, setRequests] = useState<MissingRequestItem[]>([]);
  const [mainVer, setMainVer] = useState<Array<{ user_id: number; expires_at: string }>>([]);
  const [adultVer, setAdultVer] = useState<Array<{ user_id: number; expires_at: string }>>([]);
  const [shortenerStats, setShortenerStats] = useState<
    Record<string, { hits?: number; failures?: number }>
  >({});
  const [loading, setLoading] = useState(true);
  const [grantUserId, setGrantUserId] = useState('');
  const [grantBotKind, setGrantBotKind] = useState<'main' | 'adult'>('main');
  const [grantHours, setGrantHours] = useState(12);
  const [msg, setMsg] = useState('');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [reqRes, verRes] = await Promise.all([
        adminListRequests(adminKey),
        adminListVerifications(adminKey),
      ]);
      setRequests(reqRes.items || []);
      setMainVer(verRes.main || []);
      setAdultVer(verRes.adult || []);
      setShortenerStats(verRes.shortener_stats || {});
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [adminKey]);

  const handleGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    const uid = Number(grantUserId.trim());
    if (!uid) return;
    setMsg('');
    try {
      await adminGrantVerification(adminKey, uid, grantBotKind, grantHours);
      setGrantUserId('');
      setMsg(`Granted ${grantHours}h ${grantBotKind} verification to ${uid}`);
      await loadAll();
    } catch {
      setMsg('Failed to grant verification');
    }
  };

  const statEntries = Object.entries(shortenerStats);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-white">Requests &amp; Verification Insights</h2>
          <p className="text-xs text-zinc-400">
            Track missing group requests, shortener performance &amp; active bot passes
          </p>
        </div>
        <button
          type="button"
          onClick={loadAll}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:border-rose-500/50 hover:text-white"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Round-Robin Shortener Analytics */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Link2 className="h-4 w-4 text-sky-400" />
          Round-Robin Shortener Stats (Movies Bot)
        </div>
        {statEntries.length === 0 ? (
          <p className="text-xs text-zinc-500">
            No shortener hits recorded yet. Enable Movies Bot Verification in Settings to track stats.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {statEntries.map(([key, val]) => (
              <div
                key={key}
                className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 text-xs"
              >
                <p className="truncate font-semibold text-zinc-200">{key.replace(/_/g, '.')}</p>
                <div className="mt-2 flex items-center gap-4">
                  <span className="text-emerald-400 font-semibold">
                    Hits: {val.hits ?? 0}
                  </span>
                  <span className="text-rose-400 font-semibold">
                    Failures: {val.failures ?? 0}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Pending Group Requests */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <MessageSquarePlus className="h-4 w-4 text-rose-400" />
            Missing Movie Requests ({requests.filter((r) => !r.done).length} pending)
          </div>
        </div>
        {requests.length === 0 ? (
          <p className="text-xs text-zinc-500">
            No missing requests logged from request group yet.
          </p>
        ) : (
          <div className="divide-y divide-zinc-800/70 rounded-xl border border-zinc-800 bg-zinc-950/60">
            {requests.map((req) => (
              <div
                key={req.query_lower}
                className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <span
                    className={`font-semibold ${
                      req.done ? 'line-through text-zinc-500' : 'text-zinc-100'
                    }`}
                  >
                    {req.query}
                  </span>
                  <span className="ml-2 rounded-full bg-rose-600/20 px-2 py-0.5 text-[10px] font-bold text-rose-300">
                    {req.count}x
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await adminMarkRequestDone(adminKey, req.query_lower, !req.done);
                      if (!req.done && (res as { notified?: number }).notified) {
                        setMsg(
                          `Marked "${req.query}" done & notified ${(res as { notified?: number }).notified} user(s) via DM!`
                        );
                      }
                      await loadAll();
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                      req.done
                        ? 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
                        : 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                    }`}
                  >
                    <CheckCircle2 className="h-3 w-3" />
                    {req.done ? 'Reopen' : 'Mark Done'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await adminDeleteRequest(adminKey, req.query_lower);
                      await loadAll();
                    }}
                    className="rounded-lg bg-rose-500/15 p-1.5 text-rose-300 hover:bg-rose-500/25"
                    title="Delete request"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Active Bot Verifications + Manual Grant */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <UserCheck className="h-4 w-4 text-emerald-400" />
          Verified Users &amp; Manual Pass
        </div>
        <form onSubmit={handleGrant} className="flex flex-wrap items-center gap-2">
          <input
            value={grantUserId}
            onChange={(e) => setGrantUserId(e.target.value)}
            placeholder="Telegram User ID"
            className="w-40 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-white outline-none focus:border-rose-500"
          />
          <select
            value={grantBotKind}
            onChange={(e) => setGrantBotKind(e.target.value as 'main' | 'adult')}
            className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-white outline-none focus:border-rose-500"
          >
            <option value="main">Movies Bot</option>
            <option value="adult">18+ Bot</option>
          </select>
          <input
            type="number"
            min={1}
            max={720}
            value={grantHours}
            onChange={(e) => setGrantHours(Number(e.target.value) || 12)}
            className="w-20 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-white outline-none focus:border-rose-500"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Grant Verify
          </button>
          {msg && <span className="text-xs text-emerald-400">{msg}</span>}
        </form>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 space-y-2">
            <p className="text-xs font-semibold text-zinc-200">
              Movies Bot Verified ({mainVer.length})
            </p>
            {mainVer.length === 0 ? (
              <p className="text-[11px] text-zinc-500">No active verified users.</p>
            ) : (
              <div className="max-h-52 space-y-1.5 overflow-y-auto">
                {mainVer.map((u) => (
                  <div
                    key={u.user_id}
                    className="flex items-center justify-between rounded-lg bg-zinc-900 px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="font-mono text-zinc-200">{u.user_id}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await adminRevokeVerification(adminKey, 'main', u.user_id);
                        await loadAll();
                      }}
                      className="text-rose-400 hover:text-rose-300"
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 space-y-2">
            <p className="text-xs font-semibold text-zinc-200">
              18+ Bot Verified ({adultVer.length})
            </p>
            {adultVer.length === 0 ? (
              <p className="text-[11px] text-zinc-500">No active verified users.</p>
            ) : (
              <div className="max-h-52 space-y-1.5 overflow-y-auto">
                {adultVer.map((u) => (
                  <div
                    key={u.user_id}
                    className="flex items-center justify-between rounded-lg bg-zinc-900 px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="font-mono text-zinc-200">{u.user_id}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await adminRevokeVerification(adminKey, 'adult', u.user_id);
                        await loadAll();
                      }}
                      className="text-rose-400 hover:text-rose-300"
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
