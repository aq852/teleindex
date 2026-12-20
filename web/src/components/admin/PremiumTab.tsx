import { useEffect, useState } from 'react';
import { Crown, Plus, Trash2 } from 'lucide-react';
import { adminAddPremium, adminListPremium, adminRemovePremium } from '../../api/client';
import type { PremiumUserItem } from '../../types';

export function PremiumTab({ adminKey }: { adminKey: string }) {
  const [users, setUsers] = useState<PremiumUserItem[]>([]);
  const [userId, setUserId] = useState('');
  const [days, setDays] = useState('30');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  const load = () => {
    adminListPremium(adminKey).then(setUsers).catch((e) => setError(String(e)));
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
    </div>
  );
}
