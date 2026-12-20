import { Clock, ExternalLink, HardDrive, Link2, Send, Star, X } from 'lucide-react';
import { formatBytes } from '../utils/format';
import { parseFileTitle, type GroupedFileItem } from '../utils/titleGroup';

interface FileModalProps {
  group: GroupedFileItem | null;
  autoDeleteSeconds: number;
  onClose: () => void;
}

export function FileModal({ group, autoDeleteSeconds, onClose }: FileModalProps) {
  if (!group) return null;

  const autoDeleteLabel =
    autoDeleteSeconds > 0
      ? autoDeleteSeconds >= 60
        ? `Bot auto-deletes after ${Math.round(autoDeleteSeconds / 60)} min`
        : `Bot auto-deletes after ${autoDeleteSeconds} sec`
      : 'Delivered via Telegram Bot';

  const isMulti = group.variants.length > 1;
  const primary = group.primary;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-xl flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3.5">
            {group.posterUrl && (
              <img
                src={group.posterUrl}
                alt={group.cleanTitle}
                className="h-24 w-16 shrink-0 rounded-xl object-cover shadow"
              />
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-block rounded-full bg-sky-500/15 px-2.5 py-0.5 text-xs font-medium uppercase tracking-wide text-sky-500">
                  {group.category}
                </span>
                {group.rating && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400">
                    <Star className="h-3.5 w-3.5 fill-amber-400" />
                    {group.rating}
                  </span>
                )}
                {isMulti && (
                  <span className="text-xs font-medium text-slate-400">
                    {group.variants.length} versions available
                  </span>
                )}
              </div>
              <h2 className="mt-2 break-words text-lg font-bold text-slate-900 dark:text-slate-100">
                {group.cleanTitle}
              </h2>
              {group.overview && (
                <p className="mt-1.5 line-clamp-3 text-xs text-slate-500 dark:text-slate-400">
                  {group.overview}
                </p>
              )}
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!isMulti ? (
          <>
            {primary.caption && (
              <p className="mt-3 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-sm text-slate-600 dark:bg-slate-950/60 dark:text-slate-300">
                {primary.caption}
              </p>
            )}

            <div className="mt-4 grid grid-cols-2 gap-3 text-xs text-slate-600 dark:text-slate-300">
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
                <HardDrive className="h-4 w-4 text-sky-500" />
                <span>Size: {formatBytes(primary.file_size)}</span>
              </div>
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
                <Clock className="h-4 w-4 text-sky-500" />
                <span>{new Date(primary.message_date).toLocaleString()}</span>
              </div>
            </div>

            {primary.direct_links && primary.direct_links.length > 0 && (
              <div className="mt-4 space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Direct Download Links
                </p>
                <div className="grid grid-cols-1 gap-2 max-h-40 overflow-y-auto">
                  {primary.direct_links.map((dl, idx) => (
                    <a
                      key={`${dl.url}-${idx}`}
                      href={dl.url}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between gap-2 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3.5 py-2 text-xs font-semibold text-cyan-300 transition hover:bg-cyan-500/20"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <Link2 className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{dl.label}</span>
                        {dl.quality && (
                          <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px]">
                            {dl.quality}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-[11px] text-cyan-200/80">
                        {dl.size || dl.host}
                      </span>
                    </a>
                  ))}
                </div>
              </div>
            )}

            <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
              {autoDeleteLabel}. Force-join channel membership may be required by the bot.
            </p>

            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
              {primary.bot_link ? (
                <a
                  href={primary.bot_link}
                  target="_blank"
                  rel="noreferrer"
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-500"
                >
                  <Send className="h-4 w-4" />
                  Get via Bot
                </a>
              ) : (
                <span className="flex flex-1 items-center justify-center rounded-xl bg-slate-200 px-4 py-2.5 text-sm text-slate-500 dark:bg-slate-800">
                  Bot link unavailable
                </span>
              )}
              <a
                href={primary.channel_link}
                target="_blank"
                rel="noreferrer"
                className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <ExternalLink className="h-4 w-4" />
                Open in Channel
              </a>
            </div>
          </>
        ) : (
          <>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {autoDeleteLabel}. Pick a quality or part below:
            </p>
            <div className="mt-3 space-y-2.5 overflow-y-auto pr-1">
              {group.variants.map((v) => {
                const parsed = parseFileTitle(v.file_name, v.caption);
                return (
                  <div
                    key={v.short_id}
                    className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {parsed.quality && (
                          <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-400">
                            {parsed.quality}
                          </span>
                        )}
                        {parsed.tag && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-400">
                            {parsed.tag}
                          </span>
                        )}
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                          {formatBytes(v.file_size)}
                        </span>
                      </div>
                      <p className="mt-1 break-all text-xs text-slate-500 dark:text-slate-400">
                        {v.file_name}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {v.bot_link && (
                        <a
                          href={v.bot_link}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-500 sm:flex-initial"
                        >
                          <Send className="h-3.5 w-3.5" />
                          Get via Bot
                        </a>
                      )}
                      <a
                        href={v.channel_link}
                        target="_blank"
                        rel="noreferrer"
                        title="Open in Channel"
                        className="inline-flex items-center justify-center rounded-lg border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-200 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
