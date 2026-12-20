import { useEffect, useState } from 'react';
import { Trash2, Plus } from 'lucide-react';
import {
  adminAddChannel,
  adminDeleteChannel,
  adminListChannels,
  adminUpdateChannel,
} from '../../api/client';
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
  const [showInSearch, setShowInSearch] = useState(true);
  const [protectContent, setProtectContent] = useState(false);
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
        show_in_search: showInSearch,
        protect_content: protectContent,
      });
      setChatId('');
      setTitle('');
      setUsername('');
      setInviteLink('');
      setIsAdult(false);
      setShowChannelLink(true);
      setShowOnHomepage(true);
      setShowInSearch(true);
      setProtectContent(false);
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
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={showInSearch}
              onChange={(e) => setShowInSearch(e.target.checked)}
              className="rounded border-slate-700 bg-slate-950"
            />
            Show in Search
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={protectContent}
              onChange={(e) => setProtectContent(e.target.checked)}
              className="rounded border-slate-700 bg-slate-950"
            />
            No Forward (Free users)
          </label>
        </div>
      </form>

      {error && <p className="text-xs text-rose-400">{error}</p>}

      <div className="space-y-2">
        {channels.map((ch) => (
          <div
            key={ch.chat_id}
            className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <p className="text-sm font-semibold text-slate-100">
                {ch.title || ch.chat_id}
                {ch.is_adult && (
                  <span className="ml-2 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-400">
                    18+
                  </span>
                )}
              </p>
              <p className="text-xs text-slate-400">
                ID: {ch.chat_id}
                {ch.username ? ` • @${ch.username}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={ch.role}
                onChange={(e) =>
                  adminUpdateChannel(adminKey, ch.chat_id, {
                    role: e.target.value as 'index_source' | 'force_join' | 'both',
                  }).then(load)
                }
                className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-200 outline-none"
              >
                <option value="both">Index + Force Join</option>
                <option value="index_source">Index Only</option>
                <option value="force_join">Force Join Only</option>
              </select>
              <button
                onClick={() =>
                  adminUpdateChannel(adminKey, ch.chat_id, {
                    is_adult: !ch.is_adult,
                  }).then(load)
                }
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                  ch.is_adult
                    ? 'border-rose-500/40 bg-rose-500/20 text-rose-300'
                    : 'border-slate-700 text-slate-400'
                }`}
              >
                18+
              </button>
              <button
                onClick={() =>
                  adminUpdateChannel(adminKey, ch.chat_id, {
                    show_channel_link: ch.show_channel_link === false,
                  }).then(load)
                }
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                  ch.show_channel_link !== false
                    ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                    : 'border-slate-700 text-slate-500'
                }`}
              >
                Channel Link
              </button>
              <button
                onClick={() =>
                  adminUpdateChannel(adminKey, ch.chat_id, {
                    show_on_homepage: ch.show_on_homepage === false,
                  }).then(load)
                }
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                  ch.show_on_homepage !== false
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 text-amber-400'
                }`}
              >
                {ch.show_on_homepage !== false ? 'Homepage: ON' : 'Search Only'}
              </button>
              <button
                onClick={() =>
                  adminUpdateChannel(adminKey, ch.chat_id, {
                    show_in_search: ch.show_in_search === false,
                  }).then(load)
                }
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                  ch.show_in_search !== false
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 text-rose-400'
                }`}
              >
                {ch.show_in_search !== false ? 'Search: ON' : 'Hidden in Search'}
              </button>
              <button
                onClick={() =>
                  adminUpdateChannel(adminKey, ch.chat_id, {
                    protect_content: !ch.protect_content,
                  }).then(load)
                }
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                  ch.protect_content
                    ? 'border-amber-500/40 bg-amber-500/20 text-amber-300'
                    : 'border-slate-700 text-slate-400'
                }`}
              >
                {ch.protect_content ? 'No Forward' : 'Forward: ON'}
              </button>
              <button
                onClick={() => handleDelete(ch.chat_id)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-rose-400"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
        {channels.length === 0 && (
          <p className="text-xs text-slate-500">No channels configured yet.</p>
        )}
      </div>
    </div>
  );
}
