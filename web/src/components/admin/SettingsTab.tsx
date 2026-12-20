import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { adminUpdateSettings, fetchPublicConfig } from '../../api/client';

export function SettingsTab({ adminKey }: { adminKey: string }) {
  const [siteTitle, setSiteTitle] = useState('TeleIndex');
  const [siteSubtitle, setSiteSubtitle] = useState('');
  const [autoDeleteSeconds, setAutoDeleteSeconds] = useState(300);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    fetchPublicConfig().then((cfg) => {
      setSiteTitle(cfg.site_title);
      setSiteSubtitle(cfg.site_subtitle);
      setAutoDeleteSeconds(cfg.auto_delete_seconds);
    });
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(false);
    await adminUpdateSettings(adminKey, {
      site_title: siteTitle,
      site_subtitle: siteSubtitle,
      auto_delete_seconds: Number(autoDeleteSeconds),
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
