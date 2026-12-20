import { Clock, ExternalLink, HardDrive, Send, X } from 'lucide-react';
import type { FileItem } from '../types';
import { formatBytes } from '../utils/format';

interface FileModalProps {
  file: FileItem | null;
  autoDeleteSeconds: number;
  onClose: () => void;
}

export function FileModal({ file, autoDeleteSeconds, onClose }: FileModalProps) {
  if (!file) return null;

  const autoDeleteLabel =
    autoDeleteSeconds > 0
      ? autoDeleteSeconds >= 60
        ? `Bot auto-deletes after ${Math.round(autoDeleteSeconds / 60)} min`
        : `Bot auto-deletes after ${autoDeleteSeconds} sec`
      : 'Delivered via Telegram Bot';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <span className="inline-block rounded-full bg-sky-500/15 px-2.5 py-0.5 text-xs font-medium uppercase tracking-wide text-sky-500">
              {file.category}
            </span>
            <h2 className="mt-2 break-words text-lg font-bold text-slate-900 dark:text-slate-100">
              {file.file_name}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {file.caption && (
          <p className="mt-3 whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-sm text-slate-600 dark:bg-slate-950/60 dark:text-slate-300">
            {file.caption}
          </p>
        )}

        <div className="mt-4 grid grid-cols-2 gap-3 text-xs text-slate-600 dark:text-slate-300">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
            <HardDrive className="h-4 w-4 text-sky-500" />
            <span>Size: {formatBytes(file.file_size)}</span>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
            <Clock className="h-4 w-4 text-sky-500" />
            <span>{new Date(file.message_date).toLocaleString()}</span>
          </div>
        </div>

        <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
          {autoDeleteLabel}. Force-join channel membership may be required by the bot.
        </p>

        <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
          {file.bot_link ? (
            <a
              href={file.bot_link}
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
            href={file.channel_link}
            target="_blank"
            rel="noreferrer"
            className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <ExternalLink className="h-4 w-4" />
            Open in Channel
          </a>
        </div>
      </div>
    </div>
  );
}
