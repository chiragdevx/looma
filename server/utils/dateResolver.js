/**
 * Canonical Date-Range & Timezone Engine for Buddhaji Commerce Intelligence
 * Timezone: Asia/Kolkata (+05:30)
 */

export function getKolkataTodayString() {
  const now = new Date();
  const formatter = new Intl.DateTimeFormat('en-CA', { 
    timeZone: 'Asia/Kolkata', 
    year: 'numeric', 
    month: '2-digit', 
    day: '2-digit' 
  });
  return formatter.format(now); // Guaranteed "YYYY-MM-DD"
}

export function resolveCanonicalDateRange({ preset, startDate, endDate, dateFrom, dateTo, includeToday } = {}) {
  const todayStr = getKolkataTodayString();
  const [year, month, day] = todayStr.split('-').map(Number);
  const kolkataDate = new Date(Date.UTC(year, month - 1, day));

  const yDate = new Date(kolkataDate);
  yDate.setUTCDate(yDate.getUTCDate() - 1);
  const yesterdayStr = yDate.toISOString().split('T')[0];

  const p = String(preset || '').toLowerCase().replace(/[\s_-]/g, '');
  const isInc = includeToday !== false && includeToday !== 'false';

  let start = startDate || dateFrom;
  let end = endDate || dateTo || todayStr;

  if (p === 'today') {
    start = todayStr;
    end = todayStr;
  } else if (p === 'yesterday') {
    start = yesterdayStr;
    end = yesterdayStr;
  } else if (p === 'todayyesterday' || p === 'today+yesterday') {
    start = yesterdayStr;
    end = todayStr;
  } else if (p === 'last7d' || p === '7d' || p === 'last7days' || p === 'last7' || p === '7') {
    if (isInc) {
      const d = new Date(kolkataDate);
      d.setUTCDate(d.getUTCDate() - 6);
      start = d.toISOString().split('T')[0];
      end = todayStr;
    } else {
      const d = new Date(yDate);
      d.setUTCDate(d.getUTCDate() - 6);
      start = d.toISOString().split('T')[0];
      end = yesterdayStr;
    }
  } else if (p === 'last14d' || p === '14d' || p === 'last14days' || p === 'last14' || p === '14') {
    if (isInc) {
      const d = new Date(kolkataDate);
      d.setUTCDate(d.getUTCDate() - 13);
      start = d.toISOString().split('T')[0];
      end = todayStr;
    } else {
      const d = new Date(yDate);
      d.setUTCDate(d.getUTCDate() - 13);
      start = d.toISOString().split('T')[0];
      end = yesterdayStr;
    }
  } else if (p === 'last28d' || p === '28d' || p === 'last28days' || p === 'last28' || p === '28') {
    if (isInc) {
      const d = new Date(kolkataDate);
      d.setUTCDate(d.getUTCDate() - 27);
      start = d.toISOString().split('T')[0];
      end = todayStr;
    } else {
      const d = new Date(yDate);
      d.setUTCDate(d.getUTCDate() - 27);
      start = d.toISOString().split('T')[0];
      end = yesterdayStr;
    }
  } else if (p === 'last30d' || p === '30d' || p === 'last30days' || p === 'last30' || p === '30') {
    if (isInc) {
      const d = new Date(kolkataDate);
      d.setUTCDate(d.getUTCDate() - 29);
      start = d.toISOString().split('T')[0];
      end = todayStr;
    } else {
      const d = new Date(yDate);
      d.setUTCDate(d.getUTCDate() - 29);
      start = d.toISOString().split('T')[0];
      end = yesterdayStr;
    }
  } else if (p === 'last90d' || p === '90d' || p === 'last90days' || p === 'last90' || p === '90') {
    if (isInc) {
      const d = new Date(kolkataDate);
      d.setUTCDate(d.getUTCDate() - 89);
      start = d.toISOString().split('T')[0];
      end = todayStr;
    } else {
      const d = new Date(yDate);
      d.setUTCDate(d.getUTCDate() - 89);
      start = d.toISOString().split('T')[0];
      end = yesterdayStr;
    }
  } else if (p === 'thisweek') {
    const d = new Date(kolkataDate);
    const dayOfWeek = d.getUTCDay();
    const distanceToMonday = dayOfWeek === 0 ? 6 : (dayOfWeek - 1);
    d.setUTCDate(d.getUTCDate() - distanceToMonday);
    start = d.toISOString().split('T')[0];
    if (isInc) {
      end = todayStr;
    } else {
      end = (dayOfWeek === 1) ? start : yesterdayStr;
    }
  } else if (p === 'lastweek') {
    const d = new Date(kolkataDate);
    const dayOfWeek = d.getUTCDay();
    const distanceToMonday = dayOfWeek === 0 ? 6 : (dayOfWeek - 1);
    const lastSunday = new Date(d);
    lastSunday.setUTCDate(d.getUTCDate() - distanceToMonday - 1);
    const lastMonday = new Date(lastSunday);
    lastMonday.setUTCDate(lastSunday.getUTCDate() - 6);
    start = lastMonday.toISOString().split('T')[0];
    end = lastSunday.toISOString().split('T')[0];
  } else if (p === 'thismonth') {
    const startOfMonth = new Date(Date.UTC(year, month - 1, 1)).toISOString().split('T')[0];
    start = startOfMonth;
    if (isInc) {
      end = todayStr;
    } else {
      end = (day === 1) ? start : yesterdayStr;
    }
  } else if (p === 'lastmonth') {
    const startOfLastMonth = new Date(Date.UTC(year, month - 2, 1)).toISOString().split('T')[0];
    const endOfLastMonth = new Date(Date.UTC(year, month - 1, 0)).toISOString().split('T')[0];
    start = startOfLastMonth;
    end = endOfLastMonth;
  } else if (p === 'all' || p === 'max' || p === 'maximum') {
    start = '2024-01-01';
    end = todayStr;
  }

  // Ensure clean ISO format YYYY-MM-DD
  const cleanStart = (start && start !== 'All' && start !== 'all' && start !== 'undefined' && start !== 'null') ? start.trim().slice(0, 10) : null;
  const cleanEnd = (end && end !== 'All' && end !== 'all' && end !== 'undefined' && end !== 'null') ? end.trim().slice(0, 10) : null;

  return {
    cleanStart,
    cleanEnd,
    startDate: cleanStart,
    endDate: cleanEnd,
    timezone: 'Asia/Kolkata'
  };
}

export function getPreviousPeriodBounds(startDate, endDate) {
  if (!startDate || !endDate) return { prevStart: null, prevEnd: null };
  const start = new Date(startDate);
  const end = new Date(endDate);
  const durationMs = end.getTime() - start.getTime();
  const prevEnd = new Date(start.getTime() - 86400000);
  const prevStart = new Date(prevEnd.getTime() - durationMs);
  return {
    prevStart: prevStart.toISOString().split('T')[0],
    prevEnd: prevEnd.toISOString().split('T')[0]
  };
}

export function getPreviousYearBounds(startDate, endDate) {
  if (!startDate || !endDate) return { prevYearStart: null, prevYearEnd: null };
  const [sY, sM, sD] = startDate.split('-').map(Number);
  const [eY, eM, eD] = endDate.split('-').map(Number);
  const prevYearStart = `${sY - 1}-${String(sM).padStart(2, '0')}-${String(sD).padStart(2, '0')}`;
  const prevYearEnd = `${eY - 1}-${String(eM).padStart(2, '0')}-${String(eD).padStart(2, '0')}`;
  return {
    prevYearStart,
    prevYearEnd
  };
}

export function normalizeRawDateToIso(rawDate) {
  if (!rawDate) return getKolkataTodayString();
  if (typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate.trim())) {
    return rawDate.trim();
  }
  if (typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(rawDate.trim())) {
    return rawDate.trim().split('T')[0];
  }
  if (typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}\s/.test(rawDate.trim())) {
    return rawDate.trim().split(' ')[0];
  }
  const parsed = new Date(rawDate);
  if (!isNaN(parsed.getTime())) {
    return parsed.toISOString().split('T')[0];
  }
  const cleaned = String(rawDate).replace(/(\d+)(st|nd|rd|th)/i, '$1');
  const d = new Date(cleaned);
  if (!isNaN(d.getTime())) {
    return d.toISOString().split('T')[0];
  }
  return getKolkataTodayString();
}
