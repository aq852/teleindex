import { useEffect, useState } from 'react';
import { Pause, Play, Square } from 'lucide-react';
import {
  adminCancelJob,
  adminListJobs,
  adminPauseJob,
  adminResumeJob,
  adminStartBackfill,
} from '../../api/client';
import type { IndexJobItem } from '../../types';

export function BackfillTab({ adminKey }: { adminKey: string }) {
  const [jobs, setJobs] = useState<IndexJobItem[]>([]);
  const [chatId, setChatId] = useState('');
  const [startId, setStartId] = useState('1');
  const [endId, setEndId] = useState('');
  const [error, setError] = useState('');

  const load = () => {
    adminListJobs(adminKey).then(setJobs).catch((e) => setError(String(e)));
  };

  useEffect(() => {
    load();
    const timer = setInterval(load, 4000);
    return () => clearInterval(timer);
  }, [adminKey]);

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await adminStartBackfill(adminKey, {
        chat_id: Number(chatId),
        start_msg_id: Number(startId) || 1,
        end_msg_id: Number(endId),
      });
      setEndId('');
      load();
    } catch (err) {
      setError(String(err));
    }
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleStart}
        className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:grid-cols-4"
      >
        <input
          required
          value={chatId}
          onChange={(e) => setChatId(e.target.value)}
          placeholder="Channel Chat ID (-100...)"
          className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />
        <input
          value={startId}
          onChange={(e) => setStartId(e.target.value)}
          placeholder="Start Msg ID (1)"
          className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />
        <input
          required
          value={endId}
          onChange={(e) => setEndId(e.target.value)}
          placeholder="Last Msg ID (e.g. 5000)"
          className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
        />
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500"
        >
          <Play className="h-3.5 w-3.5" />
          Start Historical Scan
        </button>
      </form>

      {error && <p className="text-xs text-rose-400">{error}</p>}

      <div className="space-y-3">
        {jobs.map((job) => {
          const total = Math.max(1, job.end_msg_id - job.start_msg_id + 1);
          const done = Math.max(0, job.current_msg_id - job.start_msg_id + 1);
          const pct = Math.min(100, Math.round((done / total) * 100));
          return (
            <div
              key={job.job_id}
              className="rounded-xl border border-slate-800 bg-slate-900/50 p-4"
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold">
                    Chat {job.chat_id} ({job.start_msg_id}..{job.end_msg_id})
                  </p>
                  <p className="text-xs text-slate-400">
                    Status: <span className="text-sky-400">{job.status}</span> • Indexed:{' '}
                    {job.indexed_count} • Skipped: {job.skipped_count}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {job.status === 'running' && (
                    <>
                      <button
                        onClick={() => adminPauseJob(adminKey, job.job_id).then(load)}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 px-2.5 py-1 text-xs text-amber-400 hover:bg-amber-500/10"
                      >
                        <Pause className="h-3 w-3" />
                        Pause
                      </button>
                      <button
                        onClick={() => adminCancelJob(adminKey, job.job_id).then(load)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 px-2.5 py-1 text-xs text-rose-400 hover:bg-rose-500/10"
                      >
                        <Square className="h-3 w-3" />
                        Cancel
                      </button>
                    </>
                  )}
                  {job.status === 'paused' && (
                    <button
                      onClick={() => adminResumeJob(adminKey, job.job_id).then(load)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 px-2.5 py-1 text-xs text-emerald-400 hover:bg-emerald-500/10"
                    >
                      <Play className="h-3 w-3" />
                      Resume
                    </button>
                  )}
                </div>
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-sky-500 transition-all"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
