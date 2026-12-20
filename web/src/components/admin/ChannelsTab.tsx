import { useEffect, useState } from 'react';
import { Trash2, Plus } from 'lucide-react';
import { adminAddChannel, adminDeleteChannel, adminListChannels } from '../../api/client';
import type { ChannelItem } from '../../types';

export function ChannelsTab({ adminKey }: { adminKey: string }) {
  const [channels, setChannels] = useState<ChannelItem[]>([]);
  const [chatId, setChatId] = useState('');
  const [title, setTitle] = useState('');
  const [username, setUsername] = useState('');
  const [inviteLink, setInviteLink] = useState('');
  const [role, setRole] = useState<'index_source' | 'force_join' | 'both'>('both');
  const [isAdult, setIsAdult] = useState(false);
  const [showChannelLink, setShowChannelLink] = useState(true);
  const [showOnHomepage, setShowOnHomepage] = useState(true);
  const [error, setError] = useState('');

  const load = () => {
    adminListChannels(adminKey).then(setChannels).catch((e) => setError(String(e)));
  };

  useEffect(() => {
    load();
  }, [adminKey]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await adminAddChannel(adminKey, {
        chat_id: Number(chatId),
        title: title || `Channel ${chatId}`,
        username: username.trim() || null,
        invite_link: inviteLink.trim() || null,
        role,
        is_adult: isAdult,
        show_channel_link: showChannelLink,
        show_on_homepage: showOnHomepage,
      });
      setChatId('');
      setTitle('');
      setUsername('');
      setInviteLink('');
      setIsAdult(false);
      setShowChannelLink(true);
      setShowOnHomepage(true);
      load();
    } catch (err) {
      setError(String(err));
    }
  };

  const handleDelete = async (id: number) => {
    await adminDeleteChannel(adminKey, id);
    load();
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleAdd}
        className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <input
            required
            value={chatId}
            onChange={(e) => setChatId(e.target.value)}
            placeholder="Chat ID (e.g. -100123456)"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
          />
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Channel Title"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
          />
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Username (optional)"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
          />
          <input
            value={inviteLink}
            onChange={(e) => setInviteLink(e.target.value)}
            placeholder="Invite Link (for private FJ)"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-sky-500"
          />
          <div className="flex gap-2">
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as 'index_source' | 'force_join' | 'both')}
              className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs outline-none"
            >
              <option value="both">Index + Force Join</option>
              <option value="index_source">Index Only</option>
              <option value="force_join">Force Join Only</option>
            </select>
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-500"
            >
              <Plus className="h-4 w-4" />
              Add
            </button>
          </div>
        </div>
        <div className="flex flex-wrap gap-4">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={isAdult}
              onChange={(e) => setIsAdult(e.target.checked)}
              className="rounded border-slate-700 bg-slate-950"
            />
            18+ Channel
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={showChannelLink}
              onChange={(e) => setShowChannelLink(e.target.checked)}
              className="rounded border-slate-700 bg-slate-950"
            />
            Show &quot;Open in Channel&quot; button
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={showOnHomepage}
              onChange={(e) => setShowOnHomepage(e.target.checked)}
              className="rounded border-slate-700 bg-slate-950"
            />
            Show on Homepage
          </label>
        </div>
      </form>

      {error && <p className="text-xs text-rose-400">{error}</p>}

      <div className="space-y-2">
        {channels.map((ch) => (
          <div
            key={ch.chat_id}
            className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-3"
          >
            <div>
              <p className="text-sm font-semibold text-slate-100">
                {ch.title || ch.chat_id}
                {ch.is_adult && (
                  <span className="ml-2 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-400">
                    18+
                  </span>
                )}
                {ch.show_channel_link === false && (
                  <span className="ml-2 rounded bg-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300">
                    No Channel Link
                  </span>
                )}
                {ch.show_on_homepage === false && (
                  <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                    Search Only
                  </span>
                )}
              </p>
              <p className="text-xs text-slate-400">
                ID: {ch.chat_id} • Role: <span className="text-sky-400">{ch.role}</span>
                {ch.username ? ` • @${ch.username}` : ''}
              </p>
            </div>
            <button
              onClick={() => handleDelete(ch.chat_id)}
              className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-rose-400"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
        {channels.length === 0 && (
          <p className="text-xs text-slate-500">No channels configured yet.</p>
        )}
      </div>
    </div>
  );
}
