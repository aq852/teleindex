import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { adminGetSettings, adminUpdateSettings } from '../../api/client';

export function SettingsTab({ adminKey }: { adminKey: string }) {
  const [siteTitle, setSiteTitle] = useState('TeleIndex');
  const [siteSubtitle, setSiteSubtitle] = useState('');
  const [autoDeleteSeconds, setAutoDeleteSeconds] = useState(300);
  const [welcomeMessage, setWelcomeMessage] = useState('');
  const [webUrl, setWebUrl] = useState('');
  const [requestGroupUrl, setRequestGroupUrl] = useState('https://t.me/aksearch');
  const [tmdbApiKey, setTmdbApiKey] = useState('');
  const [premiumChannelEnabled, setPremiumChannelEnabled] = useState(false);
  const [premiumUrl, setPremiumUrl] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    adminGetSettings(adminKey).then((cfg) => {
      setSiteTitle(cfg.site_title);
      setSiteSubtitle(cfg.site_subtitle);
      setAutoDeleteSeconds(cfg.auto_delete_seconds);
      setWelcomeMessage(cfg.welcome_message || '');
      setWebUrl(cfg.web_url || '');
      setRequestGroupUrl(cfg.request_group_url || 'https://t.me/aksearch');
      setTmdbApiKey(cfg.tmdb_api_key || '');
      setPremiumChannelEnabled(Boolean(cfg.premium_channel_enabled));
      setPremiumUrl(cfg.premium_url || '');
    });
  }, [adminKey]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(false);
    await adminUpdateSettings(adminKey, {
      site_title: siteTitle,
      site_subtitle: siteSubtitle,
      auto_delete_seconds: Number(autoDeleteSeconds),
      welcome_message: welcomeMessage,
      web_url: webUrl,
      request_group_url: requestGroupUrl,
      tmdb_api_key: tmdbApiKey,
      premium_channel_enabled: premiumChannelEnabled,
      premium_url: premiumUrl,
    });
    setSaved(true);
  };

  return (
    <form
      onSubmit={handleSave}
      className="max-w-xl space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5"
    >
      <div>
        <label className="mb-1 block text-xs font-medium text-slate-400">Site Title</label>
        <input
          value={siteTitle}
          onChange={(e) => setSiteTitle(e.target.value)}
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />
      </div>
      <div>
        <label className="mb-1 block text-xs font-medium text-slate-400">Site Subtitle</label>
        <input
          value={siteSubtitle}
          onChange={(e) => setSiteSubtitle(e.target.value)}
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />
      </div>
      <div>
        <label className="mb-1 block text-xs font-medium text-slate-400">
          Bot Auto-Delete Timer (seconds, 0 = disabled)
        </label>
        <input
          type="number"
          min={0}
          max={86400}
          value={autoDeleteSeconds}
          onChange={(e) => setAutoDeleteSeconds(Number(e.target.value))}
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />
      </div>
      <div>
        <label className="mb-1 block text-xs font-medium text-slate-400">
          TMDB API Key (optional — auto-fetches movie posters &amp; ratings)
        </label>
        <input
          type="password"
          value={tmdbApiKey}
          onChange={(e) => setTmdbApiKey(e.target.value)}
          placeholder="Paste your TMDB v3 API Key"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />
      </div>

      <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
        <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-amber-400">
          <input
            type="checkbox"
            checked={premiumChannelEnabled}
            onChange={(e) => setPremiumChannelEnabled(e.target.checked)}
            className="rounded border-slate-700 bg-slate-950"
          />
          Make &quot;Open in Channel&quot; Premium Only
        </label>
        {premiumChannelEnabled && (
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-400">
              Premium Join / Contact URL
            </label>
            <input
              value={premiumUrl}
              onChange={(e) => setPremiumUrl(e.target.value)}
              placeholder="https://t.me/your_premium_contact"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
            />
          </div>
        )}
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-slate-400">
          Bot /start Welcome Message (supports {'{site_title}'})
        </label>
        <textarea
          rows={3}
          value={welcomeMessage}
          onChange={(e) => setWelcomeMessage(e.target.value)}
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />
      </div>
      <div>
        <label className="mb-1 block text-xs font-medium text-slate-400">
          Web Portal URL (for Bot /start &amp; /search buttons)
        </label>
        <input
          value={webUrl}
          onChange={(e) => setWebUrl(e.target.value)}
          placeholder="https://akmovieverse-teleindex.cloud.mistral.run"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />
      </div>
      <div>
        <label className="mb-1 block text-xs font-medium text-slate-400">
          Request Group Link
        </label>
        <input
          value={requestGroupUrl}
          onChange={(e) => setRequestGroupUrl(e.target.value)}
          placeholder="https://t.me/aksearch"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />
      </div>
      <div className="flex items-center gap-3">
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500"
        >
          <Save className="h-4 w-4" />
          Save Settings
        </button>
        {saved && <span className="text-xs text-emerald-400">Saved!</span>}
      </div>
    </form>
  );
}
