import { useState } from 'react';
import { ArrowLeft, KeyRound } from 'lucide-react';
import { adminListChannels } from '../api/client';
import { BackfillTab } from '../components/admin/BackfillTab';
import { ChannelsTab } from '../components/admin/ChannelsTab';
import { FilesTab } from '../components/admin/FilesTab';
import { LogsTab } from '../components/admin/LogsTab';
import { PremiumTab } from '../components/admin/PremiumTab';
import { SettingsTab } from '../components/admin/SettingsTab';

type Tab = 'channels' | 'backfill' | 'files' | 'premium' | 'logs' | 'settings';

export function AdminPage({ onBack }: { onBack: () => void }) {
  const [adminKey, setAdminKey] = useState(
    () => sessionStorage.getItem('teleindex_admin_key') || ''
  );
  const [inputKey, setInputKey] = useState('');
  const [authError, setAuthError] = useState('');
  const [tab, setTab] = useState<Tab>('channels');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    try {
      await adminListChannels(inputKey.trim());
      sessionStorage.setItem('teleindex_admin_key', inputKey.trim());
      setAdminKey(inputKey.trim());
    } catch {
      setAuthError('Invalid Admin API Key');
    }
  };

  if (!adminKey) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 p-4 text-slate-100">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-xl"
        >
          <div className="flex items-center gap-2 text-sky-400">
            <KeyRound className="h-5 w-5" />
            <h1 className="text-lg font-bold text-white">Admin Access</h1>
          </div>
          <input
            type="password"
            required
            value={inputKey}
            onChange={(e) => setInputKey(e.target.value)}
            placeholder="Enter ADMIN_API_KEY"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm outline-none focus:border-sky-500"
          />
          {authError && <p className="text-xs text-rose-400">{authError}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onBack}
              className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300"
            >
              Back
            </button>
            <button
              type="submit"
              className="flex-1 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500"
            >
              Unlock
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-950/90">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
          <div className="flex items-center gap-3">
            <button
              onClick={onBack}
              className="rounded-xl border border-slate-800 p-2 text-slate-300 hover:bg-slate-900"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <h1 className="text-lg font-bold">TeleIndex Admin</h1>
          </div>
          <button
            onClick={() => {
              sessionStorage.removeItem('teleindex_admin_key');
              setAdminKey('');
            }}
            className="text-xs text-slate-400 hover:text-slate-200"
          >
            Lock
          </button>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-6">
        <div className="mb-6 flex flex-wrap gap-2 border-b border-slate-800 pb-3">
          {(
            [
              ['channels', 'Channels & Force Join'],
              ['backfill', 'Historical Backfill'],
              ['files', 'Manage Files'],
              ['premium', 'Premium Users'],
              ['logs', 'Logs & Stats'],
              ['settings', 'Settings'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                tab === id
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'channels' && <ChannelsTab adminKey={adminKey} />}
        {tab === 'backfill' && <BackfillTab adminKey={adminKey} />}
        {tab === 'files' && <FilesTab adminKey={adminKey} />}
        {tab === 'premium' && <PremiumTab adminKey={adminKey} />}
        {tab === 'logs' && <LogsTab adminKey={adminKey} />}
        {tab === 'settings' && <SettingsTab adminKey={adminKey} />}
      </div>
    </div>
  );
}
