import { useEffect, useState } from 'react';
import { Download, Megaphone, RefreshCw, Save, Upload } from 'lucide-react';
import {
  adminExportConfig,
  adminGetSettings,
  adminGetTmdbSyncStatus,
  adminImportConfig,
  adminSendDigest,
  adminStartTmdbSync,
  adminUpdateSettings,
} from '../../api/client';

export function SettingsTab({ adminKey }: { adminKey: string }) {
  const [siteTitle, setSiteTitle] = useState('TeleIndex');
  const [siteSubtitle, setSiteSubtitle] = useState('');
  const [autoDeleteSeconds, setAutoDeleteSeconds] = useState(300);
  const [premiumAutoDeleteSeconds, setPremiumAutoDeleteSeconds] = useState(3600);
  const [requestGroupAutoDeleteSeconds, setRequestGroupAutoDeleteSeconds] = useState(300);
  const [rateLimitSeconds, setRateLimitSeconds] = useState(10);
  const [welcomeMessage, setWelcomeMessage] = useState('');
  const [webUrl, setWebUrl] = useState('');
  const [requestGroupUrl, setRequestGroupUrl] = useState('https://t.me/aksearch');
  const [tmdbApiKey, setTmdbApiKey] = useState('');
  const [logChannelId, setLogChannelId] = useState('');
  const [digestChatId, setDigestChatId] = useState('');
  const [digestEnabled, setDigestEnabled] = useState(false);
  const [digestAutoDeleteHours, setDigestAutoDeleteHours] = useState(0);
  const [digestDeletePrevious, setDigestDeletePrevious] = useState(false);
  const [digestUsePoster, setDigestUsePoster] = useState(false);
  const [digestClickableLinks, setDigestClickableLinks] = useState(false);
  const [digestShowRequestBtn, setDigestShowRequestBtn] = useState(false);
  const [digestStatus, setDigestStatus] = useState('');
  const [botNoticeEnabled, setBotNoticeEnabled] = useState(false);
  const [botNoticeText, setBotNoticeText] = useState('');
  const [skipDuplicates, setSkipDuplicates] = useState(false);
  const [verifyMinSeconds, setVerifyMinSeconds] = useState(10);
  const [autopostEnabled, setAutopostEnabled] = useState(false);
  const [autopostChatId, setAutopostChatId] = useState('');
  const [backupMsg, setBackupMsg] = useState('');
  const [shortenerEnabled, setShortenerEnabled] = useState(false);
  const [shortenerUrl, setShortenerUrl] = useState('');
  const [shortenerApiKey, setShortenerApiKey] = useState('');
  const [fullSeasonEnabled, setFullSeasonEnabled] = useState(true);
  const [fullSeasonVipOnly, setFullSeasonVipOnly] = useState(false);
  const [mainBotVerifierEnabled, setMainBotVerifierEnabled] = useState(false);
  const [mainUnlockHours, setMainUnlockHours] = useState(12);
  const [mainShorteners, setMainShorteners] = useState<{ url: string; api_key: string }[]>([]);
  const [streamEnabled, setStreamEnabled] = useState(false);
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');
  const [adBannerEnabled, setAdBannerEnabled] = useState(false);
  const [adBannerText, setAdBannerText] = useState('');
  const [adBannerImageUrl, setAdBannerImageUrl] = useState('');
  const [adBannerLink, setAdBannerLink] = useState('');
  const [adBannerClicks, setAdBannerClicks] = useState(0);
  const [popupAdEnabled, setPopupAdEnabled] = useState(false);
  const [popupAdTitle, setPopupAdTitle] = useState('');
  const [popupAdText, setPopupAdText] = useState('');
  const [popupAdImageUrl, setPopupAdImageUrl] = useState('');
  const [popupAdLink, setPopupAdLink] = useState('');
  const [adultVerifierEnabled, setAdultVerifierEnabled] = useState(false);
  const [adultUnlockHours, setAdultUnlockHours] = useState(12);
  const [adultBackupPin, setAdultBackupPin] = useState('');
  const [cleanWords, setCleanWords] = useState('');
  const [hiddenCategories, setHiddenCategories] = useState<string[]>([]);
  const [premiumChannelEnabled, setPremiumChannelEnabled] = useState(false);
  const [premiumUrl, setPremiumUrl] = useState('');
  const [saved, setSaved] = useState(false);
  const [syncStatus, setSyncStatus] = useState<{
    running: boolean;
    updated: number;
    checked: number;
  } | null>(null);

  useEffect(() => {
    adminGetSettings(adminKey).then((cfg) => {
      setSiteTitle(cfg.site_title);
      setSiteSubtitle(cfg.site_subtitle);
      setAutoDeleteSeconds(cfg.auto_delete_seconds);
      setPremiumAutoDeleteSeconds(cfg.premium_auto_delete_seconds ?? 3600);
      setRequestGroupAutoDeleteSeconds(cfg.request_group_auto_delete_seconds ?? 300);
      setRateLimitSeconds(cfg.rate_limit_seconds ?? 10);
      setWelcomeMessage(cfg.welcome_message || '');
      setWebUrl(cfg.web_url || '');
      setRequestGroupUrl(cfg.request_group_url || 'https://t.me/aksearch');
      setTmdbApiKey(cfg.tmdb_api_key || '');
      setLogChannelId(cfg.log_channel_id ? String(cfg.log_channel_id) : '');
      setDigestChatId(cfg.digest_chat_id ? String(cfg.digest_chat_id) : '');
      setDigestEnabled(Boolean(cfg.digest_enabled));
      setDigestAutoDeleteHours(cfg.digest_auto_delete_hours ?? 0);
      setDigestDeletePrevious(Boolean(cfg.digest_delete_previous));
      setDigestUsePoster(Boolean(cfg.digest_use_poster));
      setDigestClickableLinks(Boolean(cfg.digest_clickable_links));
      setDigestShowRequestBtn(Boolean(cfg.digest_show_request_btn));
      setShortenerEnabled(Boolean(cfg.shortener_enabled));
      setShortenerUrl(cfg.shortener_url || '');
      setShortenerApiKey(cfg.shortener_api_key || '');
      setFullSeasonEnabled(cfg.full_season_enabled !== false);
      setFullSeasonVipOnly(Boolean(cfg.full_season_vip_only));
      setMainBotVerifierEnabled(Boolean(cfg.main_bot_verifier_enabled));
      setMainUnlockHours(cfg.main_unlock_hours ?? 12);
      setMainShorteners(
        Array.isArray(cfg.main_shorteners)
          ? cfg.main_shorteners.map((s) => ({ url: s.url || '', api_key: s.api_key || '' }))
          : []
      );
      setStreamEnabled(Boolean(cfg.stream_enabled));
      setMaintenanceMode(Boolean(cfg.maintenance_mode));
      setMaintenanceMessage(cfg.maintenance_message || '');
      setAdBannerEnabled(Boolean(cfg.ad_banner_enabled));
      setAdBannerText(cfg.ad_banner_text || '');
      setAdBannerImageUrl(cfg.ad_banner_image_url || '');
      setAdBannerLink(cfg.ad_banner_link || '');
      setAdBannerClicks(cfg.ad_banner_clicks ?? 0);
      setPopupAdEnabled(Boolean(cfg.popup_ad_enabled));
      setPopupAdTitle(cfg.popup_ad_title || '');
      setPopupAdText(cfg.popup_ad_text || '');
      setPopupAdImageUrl(cfg.popup_ad_image_url || '');
      setPopupAdLink(cfg.popup_ad_link || '');
      setAdultVerifierEnabled(Boolean(cfg.adult_verifier_enabled));
      setAdultUnlockHours(cfg.adult_unlock_hours ?? 12);
      setAdultBackupPin(cfg.adult_backup_pin || '');
      setCleanWords(cfg.clean_words || '');
      setHiddenCategories(cfg.hidden_categories || []);
      setBotNoticeEnabled(Boolean(cfg.bot_notice_enabled));
      setBotNoticeText(cfg.bot_notice_text || '');
      setSkipDuplicates(Boolean(cfg.skip_duplicates));
      setVerifyMinSeconds(cfg.verify_min_seconds ?? 10);
      setAutopostEnabled(Boolean(cfg.autopost_enabled));
      setAutopostChatId(cfg.autopost_chat_id ? String(cfg.autopost_chat_id) : '');
      setPremiumChannelEnabled(Boolean(cfg.premium_channel_enabled));
      setPremiumUrl(cfg.premium_url || '');
    });
    adminGetTmdbSyncStatus(adminKey).then(setSyncStatus).catch(() => {});
  }, [adminKey]);

  useEffect(() => {
    if (!syncStatus?.running) return;
    const t = setInterval(() => {
      adminGetTmdbSyncStatus(adminKey).then(setSyncStatus).catch(() => {});
    }, 2500);
    return () => clearInterval(t);
  }, [adminKey, syncStatus?.running]);

  const handleSyncTmdb = async () => {
    try {
      await adminStartTmdbSync(adminKey);
      const st = await adminGetTmdbSyncStatus(adminKey);
      setSyncStatus(st);
    } catch (err) {
      window.alert(String(err));
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(false);
    await adminUpdateSettings(adminKey, {
      site_title: siteTitle,
      site_subtitle: siteSubtitle,
      auto_delete_seconds: Number(autoDeleteSeconds),
      premium_auto_delete_seconds: Number(premiumAutoDeleteSeconds),
      request_group_auto_delete_seconds: Number(requestGroupAutoDeleteSeconds),
      rate_limit_seconds: Number(rateLimitSeconds),
      welcome_message: welcomeMessage,
      web_url: webUrl,
      request_group_url: requestGroupUrl,
      tmdb_api_key: tmdbApiKey,
      log_channel_id: logChannelId.trim() ? Number(logChannelId.trim()) : null,
      digest_chat_id: digestChatId.trim() ? Number(digestChatId.trim()) : null,
      digest_enabled: digestEnabled,
      digest_auto_delete_hours: Number(digestAutoDeleteHours) || 0,
      digest_delete_previous: digestDeletePrevious,
      digest_use_poster: digestUsePoster,
      digest_clickable_links: digestClickableLinks,
      digest_show_request_btn: digestShowRequestBtn,
      shortener_enabled: shortenerEnabled,
      shortener_url: shortenerUrl,
      shortener_api_key: shortenerApiKey,
      full_season_enabled: fullSeasonEnabled,
      full_season_vip_only: fullSeasonVipOnly,
      main_bot_verifier_enabled: mainBotVerifierEnabled,
      main_unlock_hours: Number(mainUnlockHours) || 12,
      main_shorteners: mainShorteners.filter((s) => s.url.trim() && s.api_key.trim()),
      bot_notice_enabled: botNoticeEnabled,
      bot_notice_text: botNoticeText,
      skip_duplicates: skipDuplicates,
      verify_min_seconds: Number(verifyMinSeconds) || 0,
      autopost_enabled: autopostEnabled,
      autopost_chat_id: autopostChatId.trim() ? Number(autopostChatId.trim()) : null,
      stream_enabled: streamEnabled,
      maintenance_mode: maintenanceMode,
      maintenance_message: maintenanceMessage,
      ad_banner_enabled: adBannerEnabled,
      ad_banner_text: adBannerText,
      ad_banner_image_url: adBannerImageUrl,
      ad_banner_link: adBannerLink,
      popup_ad_enabled: popupAdEnabled,
      popup_ad_title: popupAdTitle,
      popup_ad_text: popupAdText,
      popup_ad_image_url: popupAdImageUrl,
      popup_ad_link: popupAdLink,
      adult_verifier_enabled: adultVerifierEnabled,
      adult_unlock_hours: Number(adultUnlockHours) || 12,
      adult_backup_pin: adultBackupPin,
      clean_words: cleanWords,
      hidden_categories: hiddenCategories,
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
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-400">
            Free Auto-Delete (seconds)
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
            Premium Auto-Delete (seconds)
          </label>
          <input
            type="number"
            min={0}
            max={604800}
            value={premiumAutoDeleteSeconds}
            onChange={(e) => setPremiumAutoDeleteSeconds(Number(e.target.value))}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
          />
        </div>
      </div>
      <div>
        <label className="mb-1 block text-xs font-medium text-slate-400">
          Anti-Spam Cooldown (seconds between bot file requests, 0 = disabled)
        </label>
        <input
          type="number"
          min={0}
          max={300}
          value={rateLimitSeconds}
          onChange={(e) => setRateLimitSeconds(Number(e.target.value))}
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
      <div>
        <label className="mb-1 block text-xs font-medium text-slate-400">
          Request Group Auto-Reply Delete (seconds, 0 = never delete)
        </label>
        <input
          type="number"
          min={0}
          max={86400}
          value={requestGroupAutoDeleteSeconds}
          onChange={(e) => setRequestGroupAutoDeleteSeconds(Number(e.target.value))}
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />
      </div>
      <div>
        <label className="mb-1 block text-xs font-medium text-slate-400">
          Telegram Log Channel ID (optional — bot sends VIP/event logs here)
        </label>
        <input
          value={logChannelId}
          onChange={(e) => setLogChannelId(e.target.value)}
          placeholder="-1001234567890"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />
      </div>
      <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
        <label className="block text-xs font-medium text-slate-300">
          Auto Channel Digest (Daily New Additions Post)
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            value={digestChatId}
            onChange={(e) => setDigestChatId(e.target.value)}
            placeholder="Target Channel / Group ID (-100...)"
            className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
          />
          <button
            type="button"
            onClick={async () => {
              setDigestStatus('Sending...');
              try {
                const parsedId = digestChatId.trim() ? Number(digestChatId.trim()) : undefined;
                if (parsedId && Number.isFinite(parsedId)) {
                  await adminUpdateSettings(adminKey, {
                    digest_chat_id: parsedId,
                    digest_enabled: digestEnabled,
                    digest_auto_delete_hours: Number(digestAutoDeleteHours) || 0,
                    digest_delete_previous: digestDeletePrevious,
                    digest_use_poster: digestUsePoster,
                    digest_clickable_links: digestClickableLinks,
                    digest_show_request_btn: digestShowRequestBtn,
                  });
                }
                const res = await adminSendDigest(adminKey, parsedId);
                setDigestStatus(res.message);
              } catch (err) {
                setDigestStatus(String(err));
              }
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
          >
            <Megaphone className="h-3.5 w-3.5" />
            Post Digest Now
          </button>
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={digestEnabled}
            onChange={(e) => setDigestEnabled(e.target.checked)}
            className="rounded border-slate-600 bg-slate-900"
          />
          Auto-post daily every 24h
        </label>
        <div className="grid grid-cols-1 gap-2 border-t border-slate-800/80 pt-2 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={digestDeletePrevious}
              onChange={(e) => setDigestDeletePrevious(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900"
            />
            Delete previous digest before new post
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={digestUsePoster}
              onChange={(e) => setDigestUsePoster(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900"
            />
            Include TMDB poster photo
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={digestClickableLinks}
              onChange={(e) => setDigestClickableLinks(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900"
            />
            Clickable movie links
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={digestShowRequestBtn}
              onChange={(e) => setDigestShowRequestBtn(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900"
            />
            Add Request Movie button
          </label>
        </div>
        <div className="flex items-center gap-2 pt-1">
          <span className="text-xs text-slate-400">Auto-delete digest after (hours, 0 = off):</span>
          <input
            type="number"
            min={0}
            max={168}
            value={digestAutoDeleteHours}
            onChange={(e) => setDigestAutoDeleteHours(Number(e.target.value))}
            className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs outline-none focus:border-sky-500"
          />
        </div>
        {digestStatus && (
          <p className="text-[11px] text-slate-400">{digestStatus}</p>
        )}
      </div>
      <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
          <label className="flex items-center gap-2 text-xs font-medium text-emerald-300">
            <input
              type="checkbox"
              checked={fullSeasonEnabled}
              onChange={(e) => setFullSeasonEnabled(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900"
            />
            Enable &quot;Get Full Season&quot; Button
          </label>
          <label className="flex items-center gap-2 text-xs font-medium text-amber-300">
            <input
              type="checkbox"
              checked={fullSeasonVipOnly}
              onChange={(e) => setFullSeasonVipOnly(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900"
            />
            VIP / Premium Only (unchecked = Free for everyone)
          </label>
        </div>
        <label className="flex items-center gap-2 text-xs font-medium text-slate-300">
          <input
            type="checkbox"
            checked={shortenerEnabled}
            onChange={(e) => setShortenerEnabled(e.target.checked)}
            className="rounded border-slate-600 bg-slate-900"
          />
          Enable Link Shortener on &quot;Get Full Season&quot; (Free users only — Premium skips)
        </label>
        <input
          value={shortenerUrl}
          onChange={(e) => setShortenerUrl(e.target.value)}
          placeholder="Shortener API URL (e.g. https://gplinks.co/api)"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />
        <input
          type="password"
          value={shortenerApiKey}
          onChange={(e) => setShortenerApiKey(e.target.value)}
          placeholder="Shortener API Key"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />
      </div>
      <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-300">
            <input
              type="checkbox"
              checked={mainBotVerifierEnabled}
              onChange={(e) => setMainBotVerifierEnabled(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900"
            />
            Enable Movies Bot Verification (Round-Robin Shortener — VIP skips)
          </label>
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <span>Unlock Hours:</span>
            <input
              type="number"
              min={1}
              max={720}
              value={mainUnlockHours}
              onChange={(e) => setMainUnlockHours(Number(e.target.value) || 12)}
              className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none focus:border-sky-500"
            />
            <span className="ml-2">Anti-Bypass (sec):</span>
            <input
              type="number"
              min={0}
              max={120}
              value={verifyMinSeconds}
              onChange={(e) => setVerifyMinSeconds(Number(e.target.value) || 0)}
              className="w-14 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none focus:border-sky-500"
            />
          </div>
        </div>
        <div className="space-y-2">
          {mainShorteners.map((entry, idx) => (
            <div key={idx} className="flex flex-wrap items-center gap-2">
              <span className="w-6 text-center text-[11px] font-semibold text-slate-500">
                #{idx + 1}
              </span>
              <input
                value={entry.url}
                onChange={(e) => {
                  const next = [...mainShorteners];
                  next[idx] = { ...next[idx], url: e.target.value };
                  setMainShorteners(next);
                }}
                placeholder="Shortener API URL (e.g. https://gplinks.co/api)"
                className="min-w-[180px] flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs outline-none focus:border-sky-500"
              />
              <input
                type="password"
                value={entry.api_key}
                onChange={(e) => {
                  const next = [...mainShorteners];
                  next[idx] = { ...next[idx], api_key: e.target.value };
                  setMainShorteners(next);
                }}
                placeholder="API Key"
                className="min-w-[140px] flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs outline-none focus:border-sky-500"
              />
              <button
                type="button"
                onClick={() => setMainShorteners(mainShorteners.filter((_, i) => i !== idx))}
                className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/25"
              >
                Remove
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => setMainShorteners([...mainShorteners, { url: '', api_key: '' }])}
            className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/25"
          >
            + Add Round-Robin Shortener
          </button>
        </div>
      </div>
      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
        <label className="flex items-center gap-2 text-xs font-medium text-slate-300">
          <input
            type="checkbox"
            checked={streamEnabled}
            onChange={(e) => setStreamEnabled(e.target.checked)}
            className="rounded border-slate-600 bg-slate-900"
          />
          Enable In-Browser Video Streaming (Watch / Preview button — keep OFF on free tier if slow)
        </label>
        <label className="mt-2 flex items-center gap-2 text-xs font-medium text-cyan-300">
          <input
            type="checkbox"
            checked={skipDuplicates}
            onChange={(e) => setSkipDuplicates(e.target.checked)}
            className="rounded border-slate-600 bg-slate-900"
          />
          Skip Duplicate Files on Index (auto-skip matching Telegram file_unique_id)
        </label>
      </div>
      <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
        <label className="flex items-center gap-2 text-xs font-medium text-emerald-300">
          <input
            type="checkbox"
            checked={autopostEnabled}
            onChange={(e) => setAutopostEnabled(e.target.checked)}
            className="rounded border-slate-600 bg-slate-900"
          />
          Enable Live Auto-Post Channel (Poster + Get File &amp; Portal buttons on new upload)
        </label>
        <input
          value={autopostChatId}
          onChange={(e) => setAutopostChatId(e.target.value)}
          placeholder="Auto-Post Channel ID (e.g. -1001234567890)"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
        />
      </div>
      <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
        <label className="flex items-center gap-2 text-xs font-medium text-amber-300">
          <input
            type="checkbox"
            checked={maintenanceMode}
            onChange={(e) => setMaintenanceMode(e.target.checked)}
            className="rounded border-slate-600 bg-slate-900"
          />
          Maintenance Mode (pauses bot for non-admins &amp; shows notice on portal)
        </label>
        <input
          value={maintenanceMessage}
          onChange={(e) => setMaintenanceMessage(e.target.value)}
          placeholder="We are currently undergoing maintenance. Please check back shortly!"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-amber-500"
        />
      </div>
      <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-2 text-xs font-medium text-sky-300">
            <input
              type="checkbox"
              checked={adBannerEnabled}
              onChange={(e) => setAdBannerEnabled(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900"
            />
            Site-Wide Ad Banner (Hidden automatically for VIPs)
          </label>
          <span className="text-[11px] text-slate-400">Clicks: {adBannerClicks}</span>
        </div>
        <input
          value={adBannerText}
          onChange={(e) => setAdBannerText(e.target.value)}
          placeholder="Banner Text (e.g. Join our main channel for daily updates!)"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />
        <input
          value={adBannerImageUrl}
          onChange={(e) => setAdBannerImageUrl(e.target.value)}
          placeholder="Banner Image URL (optional)"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />
        <input
          value={adBannerLink}
          onChange={(e) => setAdBannerLink(e.target.value)}
          placeholder="Click Target URL (https://...)"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />
      </div>
      <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
        <label className="flex items-center gap-2 text-xs font-medium text-purple-300">
          <input
            type="checkbox"
            checked={popupAdEnabled}
            onChange={(e) => setPopupAdEnabled(e.target.checked)}
            className="rounded border-slate-600 bg-slate-900"
          />
          24h Popup Ad (Shows once per 24h; VIPs skip)
        </label>
        <input
          value={popupAdTitle}
          onChange={(e) => setPopupAdTitle(e.target.value)}
          placeholder="Popup Title (e.g. Special Offer / Join Channel)"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-purple-500"
        />
        <input
          value={popupAdText}
          onChange={(e) => setPopupAdText(e.target.value)}
          placeholder="Popup Message"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-purple-500"
        />
        <input
          value={popupAdImageUrl}
          onChange={(e) => setPopupAdImageUrl(e.target.value)}
          placeholder="Popup Image URL (optional)"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-purple-500"
        />
        <input
          value={popupAdLink}
          onChange={(e) => setPopupAdLink(e.target.value)}
          placeholder="Popup Button Link (https://...)"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-purple-500"
        />
      </div>
      <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
        <label className="flex items-center gap-2 text-xs font-medium text-rose-300">
          <input
            type="checkbox"
            checked={adultVerifierEnabled}
            onChange={(e) => setAdultVerifierEnabled(e.target.checked)}
            className="rounded border-slate-600 bg-slate-900"
          />
          18+ Link Shortener Verifier (Free users verify to unlock; VIPs skip)
        </label>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            type="number"
            min={1}
            max={168}
            value={adultUnlockHours}
            onChange={(e) => setAdultUnlockHours(Number(e.target.value))}
            placeholder="Unlock Hours (e.g. 12)"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-rose-500"
          />
          <input
            value={adultBackupPin}
            onChange={(e) => setAdultBackupPin(e.target.value)}
            placeholder="Optional Backup PIN (e.g. 6969)"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-rose-500"
          />
        </div>
      </div>
      <div>
        <label className="mb-1 block text-xs font-medium text-slate-400">
          Custom Clean / Blocked Words (comma-separated — auto-removed from titles &amp; TMDB search)
        </label>
        <input
          value={cleanWords}
          onChange={(e) => setCleanWords(e.target.value)}
          placeholder="4kHdHub, Vegamovies, FilmyZilla, @MyPromo"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />
      </div>
      <div>
        <label className="mb-1.5 block text-xs font-medium text-slate-400">
          Hide Specific Categories from Homepage
        </label>
        <div className="flex flex-wrap gap-2">
          {['video', 'document', 'archive', 'audio', 'image', 'app', 'direct_link', 'adult', 'other'].map(
            (cat) => {
              const isHidden = hiddenCategories.includes(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() =>
                    setHiddenCategories((prev) =>
                      isHidden ? prev.filter((c) => c !== cat) : [...prev, cat]
                    )
                  }
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                    isHidden
                      ? 'border-rose-500/50 bg-rose-500/20 text-rose-300 line-through'
                      : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {cat === 'adult' ? '18+' : cat}
                </button>
              );
            }
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500"
        >
          <Save className="h-4 w-4" />
          Save Settings
        </button>
        <button
          type="button"
          onClick={handleSyncTmdb}
          disabled={syncStatus?.running}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-4 py-2 text-xs font-semibold text-sky-400 hover:bg-slate-800 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncStatus?.running ? 'animate-spin' : ''}`} />
          {syncStatus?.running ? 'Syncing Posters...' : 'Sync Posters & Clean Words'}
        </button>
        {saved && <span className="text-xs text-emerald-400">Saved!</span>}
      </div>
      <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
        <label className="flex items-center gap-2 text-xs font-medium text-emerald-300">
          <input
            type="checkbox"
            checked={autopostEnabled}
            onChange={(e) => setAutopostEnabled(e.target.checked)}
            className="rounded border-slate-600 bg-slate-900"
          />
          Enable Live Auto-Post Channel (Poster + Get File &amp; Portal buttons on new upload)
        </label>
        <input
          value={autopostChatId}
          onChange={(e) => setAutopostChatId(e.target.value)}
          placeholder="Auto-Post Channel ID (e.g. -1001234567890)"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-emerald-500"
        />
      </div>
      <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
        <label className="flex items-center gap-2 text-xs font-medium text-amber-300">
          <input
            type="checkbox"
            checked={botNoticeEnabled}
            onChange={(e) => setBotNoticeEnabled(e.target.checked)}
            className="rounded border-slate-600 bg-slate-900"
          />
          Show Announcement / Notice Banner on Bot /start
        </label>
        <input
          value={botNoticeText}
          onChange={(e) => setBotNoticeText(e.target.value)}
          placeholder="e.g. New server live! Join backup channel for latest updates."
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-amber-500"
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
        <div>
          <p className="text-xs font-semibold text-slate-200">Config Backup (Channels + Settings)</p>
          <p className="text-[11px] text-slate-400">Export or restore your bot configuration as JSON</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              const data = await adminExportConfig(adminKey);
              const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `teleindex-config-${new Date().toISOString().slice(0, 10)}.json`;
              a.click();
              URL.revokeObjectURL(url);
              setBackupMsg('Config exported!');
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-sky-500"
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </button>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-emerald-500">
            <Upload className="h-3.5 w-3.5" />
            Import JSON
            <input
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const parsed = JSON.parse(await file.text());
                  const res = await adminImportConfig(adminKey, parsed);
                  setBackupMsg(`Imported ${res.channels} channels & ${res.settings} settings!`);
                } catch {
                  setBackupMsg('Invalid config JSON');
                }
                e.target.value = '';
              }}
            />
          </label>
          {backupMsg && <span className="text-xs text-emerald-400">{backupMsg}</span>}
        </div>
      </div>
      {syncStatus && (syncStatus.running || syncStatus.checked > 0) && (
        <p className="text-[11px] text-slate-400">
          {syncStatus.running ? 'Syncing posters... ' : 'Last sync: '}
          Checked {syncStatus.checked} • Updated {syncStatus.updated}
        </p>
      )}
    </form>
  );
}
