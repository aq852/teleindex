import type { GroupedFileItem } from './titleGroup';

export interface TimeGroup {
  label: 'Today' | 'Yesterday' | 'This Week' | 'Older';
  items: GroupedFileItem[];
}

export function groupFilesByTime(items: GroupedFileItem[]): TimeGroup[] {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86400_000;
  const startOfWeek = startOfToday - 6 * 86400_000;

  const buckets: Record<TimeGroup['label'], GroupedFileItem[]> = {
    Today: [],
    Yesterday: [],
    'This Week': [],
    Older: [],
  };

  for (const item of items) {
    const ts = new Date(item.latestDate).getTime();
    if (ts >= startOfToday) {
      buckets.Today.push(item);
    } else if (ts >= startOfYesterday) {
      buckets.Yesterday.push(item);
    } else if (ts >= startOfWeek) {
      buckets['This Week'].push(item);
    } else {
      buckets.Older.push(item);
    }
  }

  return (['Today', 'Yesterday', 'This Week', 'Older'] as const)
    .filter((label) => buckets[label].length > 0)
    .map((label) => ({ label, items: buckets[label] }));
}
