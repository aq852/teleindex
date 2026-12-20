import { useEffect, useState } from 'react';
import { Ban, Copy, Crown, Plus, Ticket, Trash2 } from 'lucide-react';
import {
  adminAddPremium,
  adminBanUser,
  adminCreateRedeemCodes,
  adminDeleteRedeemCode,
  adminListBans,
  adminListPremium,
  adminListRedeemCodes,
  adminRemovePremium,
  adminUnbanUser,
} from '../../api/client';
import type { BannedUserItem, PremiumUserItem, RedeemCodeItem } from '../../types';

export function PremiumTab({ adminKey }: { adminKey: string }) {
  const [users, setUsers] = useState<PremiumUserItem[]>([]);
  const [codes, setCodes] = useState<RedeemCodeItem[]>([]);
  const [bans, setBans] = useState<BannedUserItem[]>([]);
  const [userId, setUserId] = useState('');
  const [days, setDays] = useState('30');
  const [note, setNote] = useState('');
  const [codeDays, setCodeDays] = useState('30');
  const [codeCount, setCodeCount] = useState('1');
  const [codeNote, setCodeNote] = useState('');
  const [banUid, setBanUid] = useState('');
  const [banReason, setBanReason] = useState('');
  const [error, setError] = useState('');

  const load = () => {
    adminListPremium(adminKey).then(setUsers).catch((e) => setError(String(e)));
    adminListRedeemCodes(adminKey).then(setCodes).catch(() => {});
    adminListBans(adminKey).then(setBans).catch(() => {});
  };

  useEffect(() => {
    load();
  }, [adminKey]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await adminAddPremium(adminKey, {
        user_id: Number(userId),
        days: Number(days) || 30,
        note: note.trim(),
      });
      setUserId('');
      setNote('');
      load();
    } catch (err) {
      setError(String(err));
    }
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleAdd}
        className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:grid-cols-4"
      >
        <input
          required
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
          placeholder="Telegram User ID"
          className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />
        <input
          required
          type="number"
          min={1}
          max={3650}
          value={days}
          onChange={(e) => setDays(e.target.value)}
          placeholder="Days (e.g. 30)"
          className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Note / Name (optional)"
          className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-500"
        >
          <Plus className="h-4 w-4" />
          Add / Extend Premium
        </button>
      </form>

      {error && <p className="text-xs text-rose-400">{error}</p>}

      <div className="space-y-2">
        {users.map((u) => {
          const expDate = new Date(u.expires_at);
          const daysLeft = Math.max(
            0,
            Math.ceil((expDate.getTime() - Date.now()) / 86400_000)
          );
          return (
            <div
              key={u.user_id}
              className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-3"
            >
              <div>
                <p className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <Crown className="h-4 w-4 text-amber-400" />
                  <span>{u.user_id}</span>
                  {u.note && <span className="text-xs font-normal text-slate-400">({u.note})</span>}
                </p>
                <p className="text-xs text-slate-400">
                  Expires: {expDate.toLocaleString()} ({daysLeft}d left)
                </p>
              </div>
              <button
                onClick={() => adminRemovePremium(adminKey, u.user_id).then(load)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-rose-400"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          );
        })}
        {users.length === 0 && (
          <p className="text-xs text-slate-500">
            No active Premium users. You can also use /addpremium &lt;user_id&gt; &lt;days&gt; in the bot.
          </p>
        )}
      </div>

      <div className="space-y-3 border-t border-slate-800 pt-5">
        <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
          <Ticket className="h-4 w-4 text-emerald-400" />
          VIP Redeem Codes (Users type /redeem CODE in Bot)
        </h3>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await adminCreateRedeemCodes(adminKey, {
              days: Number(codeDays) || 30,
              count: Number(codeCount) || 1,
              note: codeNote.trim(),
            });
            setCodeNote('');
            load();
          }}
          className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:grid-cols-4"
        >
          <input
            required
            type="number"
            min={1}
            max={3650}
            value={codeDays}
            onChange={(e) => setCodeDays(e.target.value)}
            placeholder="Days (e.g. 30)"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
          />
          <input
            required
            type="number"
            min={1}
            max={50}
            value={codeCount}
            onChange={(e) => setCodeCount(e.target.value)}
            placeholder="Count (1-50)"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
          />
          <input
            value={codeNote}
            onChange={(e) => setCodeNote(e.target.value)}
            placeholder="Note (optional)"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            <Plus className="h-4 w-4" />
            Generate Code(s)
          </button>
        </form>
        <div className="space-y-2">
          {codes.map((c) => (
            <div
              key={c.code}
              className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-2.5 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <code className="rounded bg-slate-950 px-2 py-1 font-mono font-bold text-emerald-300">
                  {c.code}
                </code>
                <span className="text-slate-300">{c.days}d</span>
                {c.note && <span className="text-slate-400">• {c.note}</span>}
                {c.used_by ? (
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-400">
                    Used by {c.used_by}
                  </span>
                ) : (
                  <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-400">
                    Unused
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(c.code)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                  title="Copy code"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => adminDeleteRedeemCode(adminKey, c.code).then(load)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-400"
                  title="Delete code"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-3 border-t border-slate-800 pt-5">
        <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
          <Ban className="h-4 w-4 text-rose-400" />
          Banned Bot Users
        </h3>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!banUid.trim()) return;
            await adminBanUser(adminKey, {
              user_id: Number(banUid.trim()),
              reason: banReason.trim(),
            });
            setBanUid('');
            setBanReason('');
            load();
          }}
          className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:grid-cols-3"
        >
          <input
            required
            value={banUid}
            onChange={(e) => setBanUid(e.target.value)}
            placeholder="Telegram User ID to Ban"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-rose-500"
          />
          <input
            value={banReason}
            onChange={(e) => setBanReason(e.target.value)}
            placeholder="Reason (optional)"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-rose-500"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
          >
            <Ban className="h-4 w-4" />
            Ban User
          </button>
        </form>
        <div className="space-y-2">
          {bans.map((b) => (
            <div
              key={b.user_id}
              className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-2.5 text-xs"
            >
              <div>
                <span className="font-semibold text-white">User {b.user_id}</span>
                {b.reason && <span className="ml-2 text-slate-400">({b.reason})</span>}
              </div>
              <button
                type="button"
                onClick={() => adminUnbanUser(adminKey, b.user_id).then(load)}
                className="rounded-lg border border-slate-700 px-2.5 py-1 text-slate-300 hover:border-emerald-500 hover:text-emerald-400"
              >
                Unban
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
