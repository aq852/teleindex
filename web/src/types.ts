export type FileCategory =
  | 'video'
  | 'document'
  | 'archive'
  | 'audio'
  | 'image'
  | 'app'
  | 'direct_link'
  | 'adult'
  | 'other';

export interface DirectLinkItem {
  label: string;
  host: string;
  url: string;
  size?: string | null;
  quality?: string | null;
  episode_tag?: string | null;
}

export interface FileItem {
  short_id: string;
  chat_id: number;
  message_id: number;
  channel_title?: string | null;
  channel_username?: string | null;
  file_name: string;
  file_size: number;
  mime_type?: string | null;
  category: FileCategory;
  caption?: string | null;
  direct_links?: DirectLinkItem[];
  quality?: string | null;
  audio_tags?: string[];
  poster_url?: string | null;
  backdrop_url?: string | null;
  tmdb_title?: string | null;
  tmdb_rating?: number | null;
  tmdb_overview?: string | null;
  message_date: string;
  indexed_at: string;
  hidden: boolean;
  pinned?: boolean;
  clicks: number;
  bot_link: string;
  channel_link: string;
  show_channel_link?: boolean;
}

export interface PublicConfig {
  site_title: string;
  site_subtitle: string;
  auto_delete_seconds: number;
  premium_auto_delete_seconds?: number;
  request_group_auto_delete_seconds?: number;
  rate_limit_seconds?: number;
  bot_username: string;
  welcome_message?: string;
  web_url?: string;
  request_group_url?: string;
  premium_channel_enabled?: boolean;
  premium_url?: string;
  has_tmdb_key?: boolean;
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
  clean_words?: string;
  hidden_categories?: string[];
  max_direct_mb?: number;
  max_stream_mb?: number;
  stream_enabled?: boolean;
  maintenance_mode?: boolean;
  maintenance_message?: string;
  ad_banner_enabled?: boolean;
  ad_banner_text?: string;
  ad_banner_image_url?: string;
  ad_banner_link?: string;
  ad_banner_clicks?: number;
  popup_ad_enabled?: boolean;
  popup_ad_title?: string;
  popup_ad_text?: string;
  popup_ad_image_url?: string;
  popup_ad_link?: string;
  adult_verifier_enabled?: boolean;
  adult_bot_verifier_enabled?: boolean;
  adult_protect_content?: boolean;
  adult_unlock_hours?: number;
  adult_backup_pin?: string;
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
}

export interface MissingRequestItem {
  query: string;
  query_lower: string;
  count: number;
  last_requested_at: string;
  done?: boolean;
}

export interface StatsResponse {
  total_files: number;
  total_size: number;
  categories: Record<string, number>;
}

export interface ChannelItem {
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
  added_at: string;
}

export interface IndexJobItem {
  job_id: string;
  chat_id: number;
  start_msg_id: number;
  end_msg_id: number;
  current_msg_id: number;
  indexed_count: number;
  skipped_count: number;
  status: 'running' | 'paused' | 'completed' | 'cancelled' | 'failed';
  started_at: string;
  updated_at: string;
  error?: string | null;
}

export interface PremiumUserItem {
  user_id: number;
  expires_at: string;
  note?: string;
  added_at?: string;
}

export interface RedeemCodeItem {
  code: string;
  days: number;
  note?: string;
  used_by?: number | null;
  used_at?: string | null;
  created_at: string;
}

export interface BannedUserItem {
  user_id: number;
  reason?: string;
  banned_at: string;
}
