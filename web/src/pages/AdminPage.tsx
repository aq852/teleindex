import { useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Crown,
  FolderKanban,
  History,
  KeyRound,
  Lock,
  Radio,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { adminListChannels } from '../api/client';
import { AdultTab } from '../components/admin/AdultTab';
import { BackfillTab } from '../components/admin/BackfillTab';
import { ChannelsTab } from '../components/admin/ChannelsTab';
import { FilesTab } from '../components/admin/FilesTab';
import { LogsTab } from '../components/admin/LogsTab';
import { PremiumTab } from '../components/admin/PremiumTab';
import { SettingsTab } from '../components/admin/SettingsTab';

type Tab = 'channels' | 'backfill' | 'files' | 'premium' | 'adult' | 'logs' | 'settings';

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
      <div className="flex min-h-screen items-center justify-center bg-[#09090b] p-4 text-zinc-100">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-sm space-y-5 rounded-2xl border border-zinc-800 bg-zinc-900/80 p-6 shadow-2xl shadow-rose-950/20 backdrop-blur"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-600/20 text-rose-400">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-white">TeleIndex Admin</h1>
              <p className="text-xs text-zinc-400">Enter your ADMIN_API_KEY to continue</p>
            </div>
          </div>
          <input
            type="password"
            required
            value={inputKey}
            onChange={(e) => setInputKey(e.target.value)}
            placeholder="Enter ADMIN_API_KEY"
            className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-rose-500"
          />
          {authError && <p className="text-xs text-rose-400">{authError}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onBack}
              className="rounded-xl border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
            >
              Back
            </button>
            <button
              type="submit"
              className="flex-1 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-rose-600/30 transition hover:bg-rose-500"
            >
              Unlock Dashboard
            </button>
          </div>
        </form>
      </div>
    );
  }

  const tabs: Array<{ id: Tab; label: string; Icon: typeof Radio }> = [
    { id: 'channels', label: 'Channels & FSub', Icon: Radio },
    { id: 'backfill', label: 'Backfill', Icon: History },
    { id: 'files', label: 'Manage Files', Icon: FolderKanban },
    { id: 'premium', label: 'VIP, Codes & Bans', Icon: Crown },
    { id: 'adult', label: '18+ Settings', Icon: ShieldAlert },
    { id: 'logs', label: 'Stats & Broadcast', Icon: Activity },
    { id: 'settings', label: 'Settings', Icon: SlidersHorizontal },
  ];

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100">
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-[#09090b]/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5">
          <div className="flex items-center gap-3">
            <button
              onClick={onBack}
              className="rounded-xl border border-zinc-800 bg-zinc-900 p-2 text-zinc-300 transition hover:border-rose-500/50 hover:text-white"
              title="Back to Portal"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-600 text-white shadow-sm shadow-rose-600/30">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <div>
                <h1 className="text-sm font-bold text-white sm:text-base">TeleIndex Admin</h1>
                <p className="hidden text-[11px] text-zinc-400 sm:block">
                  Control channels, VIPs, ads, shortener &amp; bot settings
                </p>
              </div>
            </div>
          </div>
          <button
            onClick={() => {
              sessionStorage.removeItem('teleindex_admin_key');
              setAdminKey('');
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-rose-500/50 hover:text-white"
          >
            <Lock className="h-3.5 w-3.5" />
            Lock
          </button>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-6">
        <div className="no-scrollbar mb-6 flex gap-2 overflow-x-auto border-b border-zinc-800/80 pb-3">
          {tabs.map(({ id, label, Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                tab === id
                  ? 'bg-rose-600 text-white shadow-sm shadow-rose-600/30'
                  : 'border border-zinc-800/80 bg-zinc-900/60 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {tab === 'channels' && <ChannelsTab adminKey={adminKey} />}
        {tab === 'backfill' && <BackfillTab adminKey={adminKey} />}
        {tab === 'files' && <FilesTab adminKey={adminKey} />}
        {tab === 'premium' && <PremiumTab adminKey={adminKey} />}
        {tab === 'adult' && <AdultTab adminKey={adminKey} />}
        {tab === 'logs' && <LogsTab adminKey={adminKey} />}
        {tab === 'settings' && <SettingsTab adminKey={adminKey} />}
      </div>
    </div>
  );
}
