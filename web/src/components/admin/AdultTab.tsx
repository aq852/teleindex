import { useEffect, useState } from 'react';
import { Lock, Save, ShieldAlert } from 'lucide-react';
import {
  adminGetSettings,
  adminListChannels,
  adminUpdateChannel,
  adminUpdateSettings,
} from '../../api/client';
import type { ChannelItem } from '../../types';

export function AdultTab({ adminKey }: { adminKey: string }) {
  const [adultVerifierEnabled, setAdultVerifierEnabled] = useState(false);
  const [adultBotVerifierEnabled, setAdultBotVerifierEnabled] = useState(true);
  const [adultProtectContent, setAdultProtectContent] = useState(false);
  const [adultUnlockHours, setAdultUnlockHours] = useState(12);
  const [adultBackupPin, setAdultBackupPin] = useState('');
  const [shortenerUrl, setShortenerUrl] = useState('');
  const [shortenerApiKey, setShortenerApiKey] = useState('');
  const [channels, setChannels] = useState<ChannelItem[]>([]);
  const [saved, setSaved] = useState(false);

  const loadChannels = () => {
    adminListChannels(adminKey)
      .then((list) => setChannels(list.filter((c) => c.is_adult)))
      .catch(() => {});
  };

  useEffect(() => {
    adminGetSettings(adminKey).then((cfg) => {
      setAdultVerifierEnabled(Boolean(cfg.adult_verifier_enabled));
      setAdultBotVerifierEnabled(cfg.adult_bot_verifier_enabled ?? true);
      setAdultProtectContent(Boolean(cfg.adult_protect_content));
      setAdultUnlockHours(cfg.adult_unlock_hours ?? 12);
      setAdultBackupPin(cfg.adult_backup_pin || '');
      setShortenerUrl(cfg.shortener_url || '');
      setShortenerApiKey(cfg.shortener_api_key || '');
    });
    loadChannels();
  }, [adminKey]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(false);
    await adminUpdateSettings(adminKey, {
      adult_verifier_enabled: adultVerifierEnabled,
      adult_bot_verifier_enabled: adultBotVerifierEnabled,
      adult_protect_content: adultProtectContent,
      adult_unlock_hours: Number(adultUnlockHours) || 12,
      adult_backup_pin: adultBackupPin,
      shortener_url: shortenerUrl,
      shortener_api_key: shortenerApiKey,
    });
    setSaved(true);
  };

  return (
    <div className="max-w-xl space-y-6">
      <form
        onSubmit={handleSave}
        className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5"
      >
        <div className="flex items-center gap-2 text-rose-400">
          <ShieldAlert className="h-5 w-5" />
          <h2 className="text-sm font-bold uppercase tracking-wider">
            18+ Protection &amp; Verification
          </h2>
        </div>

        <label className="flex items-center gap-2 text-xs font-medium text-zinc-200">
          <input
            type="checkbox"
            checked={adultVerifierEnabled}
            onChange={(e) => setAdultVerifierEnabled(e.target.checked)}
            className="rounded border-zinc-600 bg-zinc-950"
          />
          Website 18+ Shortener Verifier (Free users verify to unlock 18+ tab; VIPs skip)
        </label>

        <label className="flex items-center gap-2 text-xs font-medium text-zinc-200">
          <input
            type="checkbox"
            checked={adultBotVerifierEnabled}
            onChange={(e) => setAdultBotVerifierEnabled(e.target.checked)}
            className="rounded border-zinc-600 bg-zinc-950"
          />
          18+ Bot Verification Gate (Require shortener verify before 18+ bot delivery &amp; search)
        </label>

        <label className="flex items-center gap-2 text-xs font-medium text-amber-300">
          <input
            type="checkbox"
            checked={adultProtectContent}
            onChange={(e) => setAdultProtectContent(e.target.checked)}
            className="rounded border-zinc-600 bg-zinc-950"
          />
          <Lock className="h-3.5 w-3.5" />
          Block Forwarding on All 18+ Files (Free users cannot forward; VIPs can)
        </label>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Unlock Duration (hours)</label>
            <input
              type="number"
              min={1}
              max={168}
              value={adultUnlockHours}
              onChange={(e) => setAdultUnlockHours(Number(e.target.value))}
              className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none focus:border-rose-500"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Backup PIN (optional)</label>
            <input
              value={adultBackupPin}
              onChange={(e) => setAdultBackupPin(e.target.value)}
              placeholder="e.g. 6969"
              className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none focus:border-rose-500"
            />
          </div>
        </div>

        <div className="space-y-2 border-t border-zinc-800 pt-3">
          <label className="block text-xs font-medium text-zinc-400">
            Shortener API (shared with Season &amp; 18+ Verifier)
          </label>
          <input
            value={shortenerUrl}
            onChange={(e) => setShortenerUrl(e.target.value)}
            placeholder="Shortener API URL (e.g. https://gplinks.co/api)"
            className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none focus:border-rose-500"
          />
          <input
            type="password"
            value={shortenerApiKey}
            onChange={(e) => setShortenerApiKey(e.target.value)}
            placeholder="Shortener API Key"
            className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none focus:border-rose-500"
          />
        </div>

        <button
          type="submit"
          className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
        >
          <Save className="h-4 w-4" />
          Save 18+ Settings
        </button>
        {saved && <span className="ml-3 text-xs text-emerald-400">Saved!</span>}
      </form>

      <div className="space-y-2 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
        <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
          18+ Channels ({channels.length})
        </h3>
        {channels.length === 0 && (
          <p className="text-xs text-zinc-500">
            No channels marked 18+ yet. Mark a channel as 18+ in the Channels tab.
          </p>
        )}
        {channels.map((ch) => (
          <div
            key={ch.chat_id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3.5 py-2.5 text-xs"
          >
            <span className="font-semibold text-white">{ch.title || ch.chat_id}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  adminUpdateChannel(adminKey, ch.chat_id, {
                    protect_content: !ch.protect_content,
                  }).then(loadChannels)
                }
                className={`rounded-lg border px-2.5 py-1 font-medium ${
                  ch.protect_content
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                    : 'border-zinc-700 text-zinc-400'
                }`}
              >
                {ch.protect_content ? 'No Forward: ON' : 'No Forward: OFF'}
              </button>
              <button
                type="button"
                onClick={() =>
                  adminUpdateChannel(adminKey, ch.chat_id, {
                    show_channel_link: !(ch.show_channel_link ?? true),
                  }).then(loadChannels)
                }
                className={`rounded-lg border px-2.5 py-1 font-medium ${
                  (ch.show_channel_link ?? true)
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-zinc-700 text-zinc-400'
                }`}
              >
                {(ch.show_channel_link ?? true) ? 'Channel Link: ON' : 'Channel Link: OFF'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
