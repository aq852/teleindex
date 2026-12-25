import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Crown,
  Database,
  FileCheck2,
  FolderKanban,
  History,
  KeyRound,
  Lock,
  MessageSquarePlus,
  Radio,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { adminGetOverview, adminListChannels } from '../api/client';
import { AdultTab } from '../components/admin/AdultTab';
import { BackfillTab } from '../components/admin/BackfillTab';
import { ChannelsTab } from '../components/admin/ChannelsTab';
import { FilesTab } from '../components/admin/FilesTab';
import { InsightsTab } from '../components/admin/InsightsTab';
import { LogsTab } from '../components/admin/LogsTab';
import { PremiumTab } from '../components/admin/PremiumTab';
import { SettingsTab } from '../components/admin/SettingsTab';

type Tab =
  | 'channels'
  | 'backfill'
  | 'files'
  | 'insights'
  | 'premium'
  | 'adult'
  | 'logs'
  | 'settings';

export function AdminPage({ onBack }: { onBack: () => void }) {
  const [adminKey, setAdminKey] = useState(
    () => sessionStorage.getItem('teleindex_admin_key') || ''
  );
  const [inputKey, setInputKey] = useState('');
  const [authError, setAuthError] = useState('');
  const [tab, setTab] = useState<Tab>('channels');
  const [overview, setOverview] = useState<Awaited<ReturnType<typeof adminGetOverview>> | null>(
    null
  );

  useEffect(() => {
    if (!adminKey) return;
    adminGetOverview(adminKey)
      .then(setOverview)
      .catch(() => {});
  }, [adminKey, tab]);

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

  const tabs: Array<{ id: Tab; label: string; Icon: typeof Radio; badge?: string | number }> = [
    { id: 'channels', label: 'Channels & FSub', Icon: Radio, badge: overview?.active_channels },
    {
      id: 'backfill',
      label: 'Backfill',
      Icon: History,
      badge: overview?.backfill_running ? 'LIVE' : undefined,
    },
    { id: 'files', label: 'Manage Files', Icon: FolderKanban },
    {
      id: 'insights',
      label: 'Requests & Verify',
      Icon: MessageSquarePlus,
      badge: overview?.pending_requests || undefined,
    },
    { id: 'premium', label: 'VIP, Codes & Bans', Icon: Crown, badge: overview?.premium_users },
    { id: 'adult', label: '18+ Settings', Icon: ShieldAlert },
    { id: 'logs', label: 'Stats & Broadcast', Icon: Activity },
    { id: 'settings', label: 'Settings', Icon: SlidersHorizontal },
  ];

  const totalDbUsed = (overview?.databases || []).reduce((s, d) => s + (d.used_bytes || 0), 0);
  const totalDbMax = (overview?.databases || []).reduce((s, d) => s + (d.max_bytes || 0), 0);
  const dbPct = totalDbMax > 0 ? Math.min(100, Math.round((totalDbUsed / totalDbMax) * 100)) : 0;

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100">
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-[#09090b]/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5">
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
                <div className="flex items-center gap-2">
                  <h1 className="text-sm font-bold text-white sm:text-base">TeleIndex Admin</h1>
                  {overview?.maintenance_mode && (
                    <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                      MAINTENANCE
                    </span>
                  )}
                  {overview?.backfill_running && (
                    <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                      BACKFILLING
                    </span>
                  )}
                </div>
                <p className="hidden text-[11px] text-zinc-400 sm:block">
                  Control channels, VIPs, ads, shorteners &amp; bot settings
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

      <div className="mx-auto max-w-7xl px-4 py-5 space-y-5">
        {/* Overview KPI Strip */}
        {overview && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
            <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-3.5">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>Indexed Files</span>
                <FileCheck2 className="h-3.5 w-3.5 text-rose-400" />
              </div>
              <p className="mt-1 text-lg font-bold text-white">
                {overview.total_files.toLocaleString()}
              </p>
            </div>
            <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-3.5">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>Bot Users (24h)</span>
                <Users className="h-3.5 w-3.5 text-sky-400" />
              </div>
              <p className="mt-1 text-lg font-bold text-white">
                {overview.bot_users.toLocaleString()}{' '}
                <span className="text-xs font-medium text-sky-400">
                  ({overview.user_stats?.active_24h ?? 0} active)
                </span>
              </p>
            </div>
            <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-3.5">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>VIP / Verified</span>
                <Crown className="h-3.5 w-3.5 text-amber-400" />
              </div>
              <p className="mt-1 text-lg font-bold text-white">
                {overview.premium_users}{' '}
                <span className="text-xs font-medium text-emerald-400">
                  / {(overview.verifications?.main ?? 0) + (overview.verifications?.adult ?? 0)} pass
                </span>
              </p>
            </div>
            <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-3.5">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>Pending Requests</span>
                <MessageSquarePlus className="h-3.5 w-3.5 text-pink-400" />
              </div>
              <p className="mt-1 text-lg font-bold text-white">
                {overview.pending_requests ?? 0}
              </p>
            </div>
            <div className="col-span-2 sm:col-span-4 lg:col-span-1 rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-3.5">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>DB Storage</span>
                <Database className="h-3.5 w-3.5 text-emerald-400" />
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className={`h-full rounded-full ${
                      dbPct > 85 ? 'bg-rose-500' : 'bg-emerald-500'
                    }`}
                    style={{ width: `${dbPct}%` }}
                  />
                </div>
                <span className="text-xs font-bold text-zinc-200">{dbPct}%</span>
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-6 lg:flex-row">
          {/* Mobile Horizontal Pills / Desktop Sidebar */}
          <aside className="lg:w-56 lg:shrink-0">
            <div className="no-scrollbar flex gap-2 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible lg:pb-0">
              {tabs.map(({ id, label, Icon, badge }) => (
                <button
                  key={id}
                  onClick={() => setTab(id)}
                  className={`inline-flex shrink-0 items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition ${
                    tab === id
                      ? 'bg-rose-600 text-white shadow-sm shadow-rose-600/30'
                      : 'border border-zinc-800/80 bg-zinc-900/60 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Icon className="h-3.5 w-3.5" />
                    <span>{label}</span>
                  </span>
                  {badge !== undefined && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                        tab === id ? 'bg-white/20 text-white' : 'bg-zinc-800 text-zinc-300'
                      }`}
                    >
                      {badge}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </aside>

          <main className="min-w-0 flex-1">
            {tab === 'channels' && <ChannelsTab adminKey={adminKey} />}
            {tab === 'backfill' && <BackfillTab adminKey={adminKey} />}
            {tab === 'files' && <FilesTab adminKey={adminKey} />}
            {tab === 'insights' && <InsightsTab adminKey={adminKey} />}
            {tab === 'premium' && <PremiumTab adminKey={adminKey} />}
            {tab === 'adult' && <AdultTab adminKey={adminKey} />}
            {tab === 'logs' && <LogsTab adminKey={adminKey} />}
            {tab === 'settings' && <SettingsTab adminKey={adminKey} />}
          </main>
        </div>
      </div>
    </div>
  );
}
