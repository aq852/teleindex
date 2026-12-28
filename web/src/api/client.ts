import type {
  BannedUserItem,
  ChannelItem,
  FileItem,
  IndexJobItem,
  PremiumUserItem,
  PublicConfig,
  RedeemCodeItem,
  StatsResponse,
} from '../types';

const API_BASE = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_URL || '').replace(/\/$/, '');

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, init);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export function fetchPublicConfig(): Promise<PublicConfig> {
  return request<PublicConfig>('/api/public-config');
}

export function fetchTrending(userId?: string | null): Promise<FileItem[]> {
  const qs = userId ? `?user_id=${encodeURIComponent(userId)}` : '';
  return request<FileItem[]>(`/api/trending${qs}`);
}

export function fetchFileById(shortId: string, userId?: string | null): Promise<FileItem> {
  const qs = userId ? `?user_id=${encodeURIComponent(userId)}` : '';
  return request<FileItem>(`/api/files/${shortId}${qs}`);
}

export function fetchPremiumStatus(
  userId: string
): Promise<{ is_premium: boolean; expires_at: string | null }> {
  return request(`/api/premium-status?user_id=${encodeURIComponent(userId)}`);
}

export function fetchStats(): Promise<StatsResponse> {
  return request<StatsResponse>('/api/stats');
}

export function fetchFiles(params: {
  page?: number;
  limit?: number;
  q?: string;
  category?: string;
  sort?: 'newest' | 'oldest' | 'largest';
  userId?: string | null;
}): Promise<{ items: FileItem[]; total: number; page: number; limit: number }> {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.category && params.category !== 'all') qs.set('category', params.category);
  if (params.sort) qs.set('sort', params.sort);
  if (params.userId) qs.set('user_id', params.userId);
  return request(`/api/files?${qs.toString()}`);
}

function adminHeaders(adminKey: string): HeadersInit {
  return {
    'Content-Type': 'application/json',
    'X-Admin-Key': adminKey,
  };
}

export function adminListChannels(adminKey: string): Promise<ChannelItem[]> {
  return request('/api/admin/channels', { headers: adminHeaders(adminKey) });
}

export function adminAddChannel(
  adminKey: string,
  payload: {
    chat_id: number;
    title: string;
    username?: string | null;
    invite_link?: string | null;
    role: 'index_source' | 'force_join' | 'both';
    is_adult?: boolean;
    show_channel_link?: boolean;
    show_on_homepage?: boolean;
    show_in_search?: boolean;
    protect_content?: boolean;
  }
): Promise<ChannelItem> {
  return request('/api/admin/channels', {
    method: 'POST',
    headers: adminHeaders(adminKey),
    body: JSON.stringify(payload),
  });
}

export function adminDeleteChannel(
  adminKey: string,
  chatId: number
): Promise<{ deleted: boolean }> {
  return request(`/api/admin/channels/${chatId}`, {
    method: 'DELETE',
    headers: adminHeaders(adminKey),
  });
}

export function adminUpdateChannel(
  adminKey: string,
  chatId: number,
  payload: {
    title?: string;
    username?: string | null;
    invite_link?: string | null;
    role?: 'index_source' | 'force_join' | 'both';
    is_adult?: boolean;
    show_channel_link?: boolean;
    show_on_homepage?: boolean;
    show_in_search?: boolean;
    protect_content?: boolean;
  }
): Promise<ChannelItem> {
  return request(`/api/admin/channels/${chatId}`, {
    method: 'PATCH',
    headers: adminHeaders(adminKey),
    body: JSON.stringify(payload),
  });
}

export function adminStartBackfill(
  adminKey: string,
  payload: { chat_id: number; end_msg_id: number; start_msg_id?: number }
): Promise<{ job_id: string }> {
  return request('/api/admin/backfill', {
    method: 'POST',
    headers: adminHeaders(adminKey),
    body: JSON.stringify(payload),
  });
}

export function adminListJobs(adminKey: string): Promise<IndexJobItem[]> {
  return request('/api/admin/jobs', { headers: adminHeaders(adminKey) });
}

export function adminCancelJob(
  adminKey: string,
  jobId: string
): Promise<{ cancelled: boolean }> {
  return request(`/api/admin/jobs/${jobId}/cancel`, {
    method: 'POST',
    headers: adminHeaders(adminKey),
  });
}

export function adminPauseJob(
  adminKey: string,
  jobId: string
): Promise<{ paused: boolean }> {
  return request(`/api/admin/jobs/${jobId}/pause`, {
    method: 'POST',
    headers: adminHeaders(adminKey),
  });
}

export function adminResumeJob(
  adminKey: string,
  jobId: string
): Promise<{ resumed: boolean }> {
  return request(`/api/admin/jobs/${jobId}/resume`, {
    method: 'POST',
    headers: adminHeaders(adminKey),
  });
}

export function adminGetSettings(adminKey: string): Promise<PublicConfig> {
  return request('/api/admin/settings', { headers: adminHeaders(adminKey) });
}

export function adminUpdateSettings(
  adminKey: string,
  payload: {
    auto_delete_seconds?: number;
    premium_auto_delete_seconds?: number;
    request_group_auto_delete_seconds?: number;
    rate_limit_seconds?: number;
    site_title?: string;
    site_subtitle?: string;
    welcome_message?: string;
    web_url?: string;
    request_group_url?: string;
    premium_channel_enabled?: boolean;
    premium_url?: string;
    tmdb_api_key?: string;
    log_channel_id?: number | null;
    digest_chat_id?: number | null;
    digest_enabled?: boolean;
    digest_auto_delete_hours?: number;
    digest_delete_previous?: boolean;
    digest_use_poster?: boolean;
    digest_clickable_links?: boolean;
    digest_show_request_btn?: boolean;
    shortener_enabled?: boolean;
    shortener_url?: string;
    shortener_api_key?: string;
    stream_enabled?: boolean;
    maintenance_mode?: boolean;
    maintenance_message?: string;
    ad_banner_enabled?: boolean;
    ad_banner_text?: string;
    ad_banner_image_url?: string;
    ad_banner_link?: string;
    popup_ad_enabled?: boolean;
    popup_ad_title?: string;
    popup_ad_text?: string;
    popup_ad_image_url?: string;
    popup_ad_link?: string;
    adult_verifier_enabled?: boolean;
    adult_bot_verifier_enabled?: boolean;
    adult_protect_content?: boolean;
    adult_unlock_hours?: number;
    main_bot_verifier_enabled?: boolean;
    main_unlock_hours?: number;
    main_shorteners?: { url: string; api_key: string }[];
    bot_notice_enabled?: boolean;
    bot_notice_text?: string;
    skip_duplicates?: boolean;
    verify_min_seconds?: number;
    autopost_enabled?: boolean;
    autopost_chat_id?: number | null;
    full_season_enabled?: boolean;
    full_season_vip_only?: boolean;
    adult_backup_pin?: string;
    clean_words?: string;
    hidden_categories?: string[];
  }
): Promise<PublicConfig> {
  return request('/api/admin/settings', {
    method: 'PATCH',
    headers: adminHeaders(adminKey),
    body: JSON.stringify(payload),
  });
}

export function adminSendDigest(
  adminKey: string,
  chatId?: number
): Promise<{ sent: boolean; count: number; message: string }> {
  const qs = chatId ? `?chat_id=${encodeURIComponent(String(chatId))}` : '';
  return request(`/api/admin/digest${qs}`, {
    method: 'POST',
    headers: adminHeaders(adminKey),
  });
}

export function trackAdClick(): Promise<{ ok: boolean }> {
  return request('/api/ad-click', { method: 'POST' });
}

export function startAdultVerify(returnUrl: string): Promise<{ url: string }> {
  return request('/api/adult/start-verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ return_url: returnUrl }),
  });
}

export function verifyAdultAccess(payload: {
  token?: string;
  pin?: string;
}): Promise<{ unlocked: boolean; hours: number }> {
  return request('/api/adult/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function getDirectDownloadUrl(shortId: string): string {
  return `${API_BASE}/api/download/${shortId}`;
}

export function getStreamUrl(shortId: string): string {
  return `${API_BASE}/api/stream/${shortId}`;
}

export function resolveMediaUrl(url?: string | null): string | null {
  if (!url) return null;
  if (url.startsWith('/')) return `${API_BASE}${url}`;
  return url;
}

export function adminListFiles(
  adminKey: string,
  params: {
    page?: number;
    limit?: number;
    q?: string;
    chatId?: number;
    category?: string;
    onlyPinned?: boolean;
    onlyHidden?: boolean;
    missingPoster?: boolean;
  }
): Promise<{ items: FileItem[]; total: number; page: number; limit: number }> {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.chatId !== undefined) qs.set('chat_id', String(params.chatId));
  if (params.category) qs.set('category', params.category);
  if (params.onlyPinned) qs.set('only_pinned', 'true');
  if (params.onlyHidden) qs.set('only_hidden', 'true');
  if (params.missingPoster) qs.set('missing_poster', 'true');
  return request(`/api/admin/files?${qs.toString()}`, {
    headers: adminHeaders(adminKey),
  });
}

export function adminUpdateFile(
  adminKey: string,
  shortId: string,
  payload: {
    hidden?: boolean;
    pinned?: boolean;
    poster_url?: string;
    file_name?: string;
    category?: string;
  }
): Promise<FileItem> {
  return request(`/api/admin/files/${shortId}`, {
    method: 'PATCH',
    headers: adminHeaders(adminKey),
    body: JSON.stringify(payload),
  });
}

export function adminDeleteFile(
  adminKey: string,
  shortId: string
): Promise<{ deleted: boolean }> {
  return request(`/api/admin/files/${shortId}`, {
    method: 'DELETE',
    headers: adminHeaders(adminKey),
  });
}

export function adminBulkDeleteFilesByIds(
  adminKey: string,
  shortIds: string[]
): Promise<{ deleted: number }> {
  return request('/api/admin/files/bulk-delete', {
    method: 'POST',
    headers: adminHeaders(adminKey),
    body: JSON.stringify({ short_ids: shortIds }),
  });
}

export function adminDeleteFilesByQuery(
  adminKey: string,
  q: string,
  chatId?: number
): Promise<{ deleted: number }> {
  const qs = new URLSearchParams({ q });
  if (chatId !== undefined) qs.set('chat_id', String(chatId));
  return request(`/api/admin/files?${qs.toString()}`, {
    method: 'DELETE',
    headers: adminHeaders(adminKey),
  });
}

export function adminBulkDeleteFiles(
  adminKey: string,
  opts: { chatId?: number; confirm?: string }
): Promise<{ deleted: number }> {
  const qs = new URLSearchParams();
  if (opts.chatId !== undefined) qs.set('chat_id', String(opts.chatId));
  if (opts.confirm) qs.set('confirm', opts.confirm);
  return request(`/api/admin/files?${qs.toString()}`, {
    method: 'DELETE',
    headers: adminHeaders(adminKey),
  });
}

export function adminListPremium(adminKey: string): Promise<PremiumUserItem[]> {
  return request('/api/admin/premium', { headers: adminHeaders(adminKey) });
}

export function adminAddPremium(
  adminKey: string,
  payload: { user_id: number; days: number; note?: string }
): Promise<PremiumUserItem> {
  return request('/api/admin/premium', {
    method: 'POST',
    headers: adminHeaders(adminKey),
    body: JSON.stringify(payload),
  });
}

export function adminRemovePremium(
  adminKey: string,
  userId: number
): Promise<{ removed: boolean }> {
  return request(`/api/admin/premium/${userId}`, {
    method: 'DELETE',
    headers: adminHeaders(adminKey),
  });
}

export function adminListRedeemCodes(adminKey: string): Promise<RedeemCodeItem[]> {
  return request('/api/admin/redeem-codes', { headers: adminHeaders(adminKey) });
}

export function adminCreateRedeemCodes(
  adminKey: string,
  payload: { days: number; count: number; note?: string }
): Promise<RedeemCodeItem[]> {
  return request('/api/admin/redeem-codes', {
    method: 'POST',
    headers: adminHeaders(adminKey),
    body: JSON.stringify(payload),
  });
}

export function adminDeleteRedeemCode(
  adminKey: string,
  code: string
): Promise<{ deleted: boolean }> {
  return request(`/api/admin/redeem-codes/${encodeURIComponent(code)}`, {
    method: 'DELETE',
    headers: adminHeaders(adminKey),
  });
}

export function adminListBans(adminKey: string): Promise<BannedUserItem[]> {
  return request('/api/admin/bans', { headers: adminHeaders(adminKey) });
}

export function adminBanUser(
  adminKey: string,
  payload: { user_id: number; reason?: string }
): Promise<BannedUserItem> {
  return request('/api/admin/bans', {
    method: 'POST',
    headers: adminHeaders(adminKey),
    body: JSON.stringify(payload),
  });
}

export function adminUnbanUser(
  adminKey: string,
  userId: number
): Promise<{ unbanned: boolean }> {
  return request(`/api/admin/bans/${userId}`, {
    method: 'DELETE',
    headers: adminHeaders(adminKey),
  });
}

export function adminStartTmdbSync(
  adminKey: string
): Promise<{ started: boolean; running?: boolean; updated?: number; checked?: number }> {
  return request('/api/admin/tmdb-sync', {
    method: 'POST',
    headers: adminHeaders(adminKey),
  });
}

export function adminGetTmdbSyncStatus(
  adminKey: string
): Promise<{ running: boolean; updated: number; checked: number }> {
  return request('/api/admin/tmdb-sync', { headers: adminHeaders(adminKey) });
}

export function adminGetLogs(adminKey: string): Promise<{ lines: string[] }> {
  return request('/api/admin/logs', { headers: adminHeaders(adminKey) });
}

export function adminGetOverview(adminKey: string): Promise<{
  total_files: number;
  total_size: number;
  bot_users: number;
  user_stats?: {
    total: number;
    new_24h: number;
    active_24h: number;
    active_7d: number;
  };
  premium_users: number;
  pending_deletes: number;
  active_channels?: number;
  pending_requests?: number;
  verifications?: { main: number; adult: number };
  maintenance_mode?: boolean;
  backfill_running?: boolean;
  bot_username: string;
  databases?: Array<{
    index: number;
    name: string;
    objects: number;
    used_bytes: number;
    max_bytes: number;
  }>;
}> {
  return request('/api/admin/overview', { headers: adminHeaders(adminKey) });
}

export function adminStartBroadcast(
  adminKey: string,
  message: string
): Promise<{ started: boolean }> {
  return request('/api/admin/broadcast', {
    method: 'POST',
    headers: adminHeaders(adminKey),
    body: JSON.stringify({ message }),
  });
}

export function adminGetBroadcastStatus(adminKey: string): Promise<{
  running: boolean;
  total: number;
  sent: number;
  failed: number;
  removed: number;
}> {
  return request('/api/admin/broadcast/status', { headers: adminHeaders(adminKey) });
}

export function adminListUsers(
  adminKey: string,
  params: { page?: number; limit?: number; q?: string } = {}
): Promise<{
  items: Array<{
    user_id: number;
    first_name?: string | null;
    username?: string | null;
    joined_at?: string;
    last_seen?: string;
  }>;
  total: number;
  page: number;
  limit: number;
}> {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.q?.trim()) qs.set('q', params.q.trim());
  return request(`/api/admin/users?${qs.toString()}`, {
    headers: adminHeaders(adminKey),
  });
}

export function adminListRequests(adminKey: string): Promise<{
  items: Array<{
    query: string;
    query_lower: string;
    count: number;
    last_requested_at: string;
    done?: boolean;
  }>;
}> {
  return request('/api/admin/requests', { headers: adminHeaders(adminKey) });
}

export function adminMarkRequestDone(
  adminKey: string,
  queryLower: string,
  done = true
): Promise<{ ok: boolean; notified?: number }> {
  const qs = new URLSearchParams({ query_lower: queryLower, done: String(done) });
  return request(`/api/admin/requests/done?${qs.toString()}`, {
    method: 'POST',
    headers: adminHeaders(adminKey),
  });
}

export function adminDeleteRequest(
  adminKey: string,
  queryLower: string
): Promise<{ ok: boolean }> {
  const qs = new URLSearchParams({ query_lower: queryLower });
  return request(`/api/admin/requests?${qs.toString()}`, {
    method: 'DELETE',
    headers: adminHeaders(adminKey),
  });
}

export function adminListVerifications(adminKey: string): Promise<{
  main: Array<{ user_id: number; expires_at: string }>;
  adult: Array<{ user_id: number; expires_at: string }>;
  shortener_stats: Record<string, { hits?: number; failures?: number }>;
}> {
  return request('/api/admin/verifications', { headers: adminHeaders(adminKey) });
}

export function adminGrantVerification(
  adminKey: string,
  userId: number,
  botKind: 'main' | 'adult',
  hours: number
): Promise<{ ok: boolean; user_id: number; bot_kind: string; expires_at: string }> {
  return request('/api/admin/verifications/grant', {
    method: 'POST',
    headers: adminHeaders(adminKey),
    body: JSON.stringify({ user_id: userId, bot_kind: botKind, hours }),
  });
}

export function adminRevokeVerification(
  adminKey: string,
  botKind: 'main' | 'adult',
  userId: number
): Promise<{ ok: boolean }> {
  return request(`/api/admin/verifications/${botKind}/${userId}`, {
    method: 'DELETE',
    headers: adminHeaders(adminKey),
  });
}

export function adminExportConfig(adminKey: string): Promise<{
  settings: Record<string, unknown>;
  channels: Array<Record<string, unknown>>;
}> {
  return request('/api/admin/export-config', { headers: adminHeaders(adminKey) });
}

export function adminImportConfig(
  adminKey: string,
  data: { settings?: Record<string, unknown>; channels?: Array<Record<string, unknown>> }
): Promise<{ settings: number; channels: number }> {
  return request('/api/admin/import-config', {
    method: 'POST',
    headers: adminHeaders(adminKey),
    body: JSON.stringify(data),
  });
}

export interface DuplicateScanGroup {
  key: string;
  keep: {
    short_id: string;
    file_name: string;
    file_size: number;
    channel_title?: string | null;
    clicks?: number;
  };
  duplicates: Array<{
    short_id: string;
    file_name: string;
    file_size: number;
    channel_title?: string | null;
    clicks?: number;
  }>;
}

export function adminScanDuplicates(
  adminKey: string,
  mode: 'exact' | 'name_size' = 'exact',
  keep: 'newest' | 'oldest' | 'most_clicked' = 'newest'
): Promise<{
  mode: string;
  keep: string;
  total_groups: number;
  total_duplicates: number;
  recoverable_bytes: number;
  groups: DuplicateScanGroup[];
}> {
  const qs = new URLSearchParams({ mode, keep });
  return request(`/api/admin/duplicates?${qs.toString()}`, {
    headers: adminHeaders(adminKey),
  });
}

export function adminCleanAllDuplicates(
  adminKey: string,
  mode: 'exact' | 'name_size' = 'exact',
  keep: 'newest' | 'oldest' | 'most_clicked' = 'newest'
): Promise<{ deleted: number; total_groups: number; recoverable_bytes: number }> {
  const qs = new URLSearchParams({ mode, keep });
  return request(`/api/admin/duplicates/clean?${qs.toString()}`, {
    method: 'POST',
    headers: adminHeaders(adminKey),
  });
}
