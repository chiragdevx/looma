/**
 * LOOMA FRESHNESS FORMATTERS
 */

export function formatRelativeFreshness(isoDateStr) {
  if (!isoDateStr) return 'Not synced yet';
  try {
    const d = new Date(isoDateStr);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    if (isNaN(diffMs) || diffMs < 0) return 'Updated just now';

    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHour = Math.floor(diffMin / 60);

    if (diffSec < 45) return 'Updated just now';
    if (diffMin < 60) return `Updated ${diffMin}m ago`;
    if (diffHour < 24) return `Updated ${diffHour}h ago`;

    return `Data as of ${d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric', timeZone: 'Asia/Kolkata' })}`;
  } catch (e) {
    return 'Recently updated';
  }
}

export function formatExactTime(isoDateStr) {
  if (!isoDateStr) return '';
  try {
    const d = new Date(isoDateStr);
    return d.toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  } catch (e) {
    return '';
  }
}
