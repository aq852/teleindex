import { useEffect, useState } from 'react';
import { Eye, EyeOff, Trash2 } from 'lucide-react';
import { adminDeleteFile, adminListFiles, adminUpdateFile } from '../../api/client';
import type { FileItem } from '../../types';
import { formatBytes } from '../../utils/format';

export function FilesTab({ adminKey }: { adminKey: string }) {
  const [files, setFiles] = useState<FileItem[]>([]);
  const [q, setQ] = useState('');

  const load = () => {
    adminListFiles(adminKey, { page: 1, limit: 50, q }).then((res) => setFiles(res.items));
  };

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [adminKey, q]);

  return (
    <div className="space-y-4">
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Filter indexed files..."
        className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
      />
      <div className="space-y-2">
        {files.map((f) => (
          <div
            key={f.short_id}
            className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-3"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-slate-100">
                {f.file_name}{' '}
                {f.hidden && (
                  <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                    Hidden
                  </span>
                )}
              </p>
              <p className="text-xs text-slate-400">
                {formatBytes(f.file_size)} • {f.clicks} clicks • {f.short_id}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                onClick={() =>
                  adminUpdateFile(adminKey, f.short_id, { hidden: !f.hidden }).then(load)
                }
                title={f.hidden ? 'Unhide' : 'Hide'}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-sky-400"
              >
                {f.hidden ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
              </button>
              <button
                onClick={() => adminDeleteFile(adminKey, f.short_id).then(load)}
                title="Delete"
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-rose-400"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
