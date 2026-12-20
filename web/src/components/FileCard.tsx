import {
  Archive,
  FileText,
  Film,
  Image as ImageIcon,
  Music,
  Package,
  File as FileIcon,
  ExternalLink,
  Send,
} from 'lucide-react';
import type { FileCategory, FileItem } from '../types';
import { formatBytes, formatRelativeDate } from '../utils/format';

const CATEGORY_META: Record<
  FileCategory,
  { label: string; color: string; Icon: typeof FileIcon }
> = {
  video: { label: 'Video', color: 'bg-rose-500/15 text-rose-400 border-rose-500/30', Icon: Film },
  document: { label: 'Document', color: 'bg-sky-500/15 text-sky-400 border-sky-500/30', Icon: FileText },
  archive: { label: 'Archive', color: 'bg-amber-500/15 text-amber-400 border-amber-500/30', Icon: Archive },
  audio: { label: 'Audio', color: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30', Icon: Music },
  image: { label: 'Image', color: 'bg-purple-500/15 text-purple-400 border-purple-500/30', Icon: ImageIcon },
  app: { label: 'App', color: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30', Icon: Package },
  other: { label: 'File', color: 'bg-slate-500/15 text-slate-300 border-slate-500/30', Icon: FileIcon },
};

interface FileCardProps {
  file: FileItem;
  viewMode: 'grid' | 'list';
  onSelect: (file: FileItem) => void;
}

export function FileCard({ file, viewMode, onSelect }: FileCardProps) {
  const meta = CATEGORY_META[file.category] || CATEGORY_META.other;
  const Icon = meta.Icon;

  if (viewMode === 'list') {
    return (
      <div
        onClick={() => onSelect(file)}
        className="group flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-3.5 transition hover:border-sky-500/50 hover:shadow-md dark:border-slate-800 dark:bg-slate-900/70 dark:hover:border-sky-500/40 cursor-pointer"
      >
        <div className="flex min-w-0 items-center gap-3.5">
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${meta.color}`}>
            <Icon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-slate-900 group-hover:text-sky-500 dark:text-slate-100">
              {file.file_name}
            </h3>
            <p className="mt-0.5 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>{meta.label}</span>
              <span>•</span>
              <span>{formatBytes(file.file_size)}</span>
              <span>•</span>
              <span>{formatRelativeDate(file.message_date)}</span>
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2" onClick={(e) => e.stopPropagation()}>
          {file.bot_link && (
            <a
              href={file.bot_link}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-sky-500"
            >
              <Send className="h-3.5 w-3.5" />
              Get via Bot
            </a>
          )}
          <a
            href={file.channel_link}
            target="_blank"
            rel="noreferrer"
            title="Open in Channel"
            className="inline-flex items-center justify-center rounded-lg border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    );
  }

  return (
    <div
      onClick={() => onSelect(file)}
      className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 transition hover:-translate-y-0.5 hover:border-sky-500/50 hover:shadow-lg dark:border-slate-800 dark:bg-slate-900/70 dark:hover:border-sky-500/40 cursor-pointer"
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className={`flex h-11 w-11 items-center justify-center rounded-xl border ${meta.color}`}>
            <Icon className="h-5 w-5" />
          </div>
          <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${meta.color}`}>
            {meta.label}
          </span>
        </div>
        <h3
          className="mt-3.5 line-clamp-2 text-sm font-semibold leading-snug text-slate-900 group-hover:text-sky-500 dark:text-slate-100"
          title={file.file_name}
        >
          {file.file_name}
        </h3>
        {file.caption && (
          <p className="mt-1.5 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
            {file.caption}
          </p>
        )}
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
        <span className="font-medium text-slate-700 dark:text-slate-300">
          {formatBytes(file.file_size)}
        </span>
        <span>{formatRelativeDate(file.message_date)}</span>
      </div>
    </div>
  );
}
