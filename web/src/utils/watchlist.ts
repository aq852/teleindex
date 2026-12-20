const KEY = 'teleindex_watchlist';

export function getWatchlistIds(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function isWatchlisted(shortId: string): boolean {
  return getWatchlistIds().includes(shortId);
}

export function toggleWatchlistId(shortId: string): string[] {
  const current = getWatchlistIds();
  const next = current.includes(shortId)
    ? current.filter((id) => id !== shortId)
    : [shortId, ...current];
  localStorage.setItem(KEY, JSON.stringify(next.slice(0, 200)));
  return next;
}
