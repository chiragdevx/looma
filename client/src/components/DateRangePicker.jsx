import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Calendar as CalendarIcon, 
  ChevronLeft, 
  ChevronRight, 
  ChevronDown, 
  Check, 
  Clock, 
  Globe, 
  X 
} from 'lucide-react';
import { useGlobalFilters, getKolkataDateString, resolveClientDateRange, isRollingPreset } from '../context/GlobalFilterContext';
import { useSyncContext } from '../context/SyncContext';

const PRESET_LIST = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'today_yesterday', label: 'Today + Yesterday' },
  { key: 'last_7d', label: 'Last 7 Days' },
  { key: 'last_14d', label: 'Last 14 Days' },
  { key: 'last_28d', label: 'Last 28 Days' },
  { key: 'last_30d', label: 'Last 30 Days' },
  { key: 'last_90d', label: 'Last 90 Days' },
  { key: 'this_week', label: 'This Week' },
  { key: 'last_week', label: 'Last Week' },
  { key: 'this_month', label: 'This Month' },
  { key: 'last_month', label: 'Last Month' },
  { key: 'maximum', label: 'Maximum' },
  { key: 'custom', label: 'Custom' }
];

export default function DateRangePicker() {
  const { 
    datePreset, 
    setDatePreset, 
    startDate, 
    endDate, 
    setCustomDates,
    includeToday,
    setIncludeToday
  } = useGlobalFilters();
  const { triggerRefresh } = useSyncContext();

  const [isOpen, setIsOpen] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState(datePreset);
  const [tempStart, setTempStart] = useState(startDate);
  const [tempEnd, setTempEnd] = useState(endDate);
  const [tempIncludeToday, setTempIncludeToday] = useState(includeToday !== false);
  const [hoverDate, setHoverDate] = useState(null);

  const todayStr = getKolkataDateString();
  const [curY, curM] = todayStr.split('-').map(Number);
  const [viewYear, setViewYear] = useState(curY);
  const [viewMonth, setViewMonth] = useState(curM - 1);

  const containerRef = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setSelectedPreset(datePreset);
      setTempStart(startDate);
      setTempEnd(endDate);
      setTempIncludeToday(includeToday !== false);
    }
  }, [isOpen, datePreset, startDate, endDate, includeToday]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutsideClick = (e) => {
      if (
        containerRef.current && 
        !containerRef.current.contains(e.target) &&
        triggerRef.current &&
        !triggerRef.current.contains(e.target)
      ) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleSelectPreset = (key) => {
    setSelectedPreset(key);
    if (key !== 'custom') {
      const bounds = resolveClientDateRange(key, tempIncludeToday);
      setTempStart(bounds.start);
      setTempEnd(bounds.end);
    }
  };

  const handleDayClick = (dateIso) => {
    setSelectedPreset('custom');
    if (!tempStart || (tempStart && tempEnd)) {
      setTempStart(dateIso);
      setTempEnd(null);
    } else if (tempStart && !tempEnd) {
      if (dateIso < tempStart) {
        setTempEnd(tempStart);
        setTempStart(dateIso);
      } else {
        setTempEnd(dateIso);
      }
    }
  };

  const handleApply = () => {
    if (triggerRefresh) triggerRefresh({ duration: 650 });
    setIncludeToday(tempIncludeToday);
    if (selectedPreset === 'custom') {
      if (tempStart && tempEnd) {
        setCustomDates(tempStart, tempEnd);
      } else if (tempStart) {
        setCustomDates(tempStart, tempStart);
      }
    } else {
      setDatePreset(selectedPreset);
    }
    setIsOpen(false);
  };

  const handleCancel = () => {
    setIsOpen(false);
  };

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear(viewYear - 1);
    } else {
      setViewMonth(viewMonth - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear(viewYear + 1);
    } else {
      setViewMonth(viewMonth + 1);
    }
  };

  const buildMonthGrid = (year, monthIdx) => {
    const firstDay = new Date(Date.UTC(year, monthIdx, 1));
    const lastDay = new Date(Date.UTC(year, monthIdx + 1, 0));
    const totalDays = lastDay.getUTCDate();
    const startDayOfWeek = firstDay.getUTCDay();

    const days = [];
    for (let i = 0; i < startDayOfWeek; i++) {
      days.push(null);
    }
    for (let d = 1; d <= totalDays; d++) {
      const dStr = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push(dStr);
    }
    return days;
  };

  const leftMonthName = new Date(Date.UTC(viewYear, viewMonth, 1)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const rightMonthIdx = viewMonth === 11 ? 0 : viewMonth + 1;
  const rightYear = viewMonth === 11 ? viewYear + 1 : viewYear;
  const rightMonthName = new Date(Date.UTC(rightYear, rightMonthIdx, 1)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  const leftDays = useMemo(() => buildMonthGrid(viewYear, viewMonth), [viewYear, viewMonth]);
  const rightDays = useMemo(() => buildMonthGrid(rightYear, rightMonthIdx), [rightYear, rightMonthIdx]);

  const formatDateDisplay = (start, end, preset) => {
    const foundPreset = PRESET_LIST.find(p => p.key === preset);
    if (!start || !end) return foundPreset ? foundPreset.label : 'Select Dates';
    try {
      const [sY, sM, sD] = start.split('-').map(Number);
      const [eY, eM, eD] = end.split('-').map(Number);
      const s = new Date(Date.UTC(sY, sM - 1, sD));
      const e = new Date(Date.UTC(eY, eM - 1, eD));
      const sMonth = s.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
      const eMonth = e.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
      const rangeText = (sMonth === eMonth && sY === eY) ? `${sMonth} ${sD} – ${eD}` : `${sMonth} ${sD} – ${eMonth} ${eD}`;
      return `${foundPreset && foundPreset.key !== 'custom' ? `${foundPreset.label} · ` : ''}${rangeText}`;
    } catch {
      return `${start} – ${end}`;
    }
  };

  const getDayRangeStatus = (dateIso) => {
    if (!dateIso) return { isSelected: false, isStart: false, isEnd: false, isBetween: false, inRange: false, isSingleDay: true };
    const effectiveEnd = tempEnd || (!tempEnd && hoverDate ? hoverDate : null);
    
    if (tempStart && !effectiveEnd) {
      const isStart = dateIso === tempStart;
      return { isSelected: isStart, isStart, isEnd: false, isBetween: false, inRange: isStart, isSingleDay: true };
    }

    if (tempStart && effectiveEnd) {
      const minD = tempStart < effectiveEnd ? tempStart : effectiveEnd;
      const maxD = tempStart < effectiveEnd ? effectiveEnd : tempStart;
      
      const isStart = dateIso === minD;
      const isEnd = dateIso === maxD;
      const isBetween = dateIso > minD && dateIso < maxD;
      const inRange = dateIso >= minD && dateIso <= maxD;
      const isSingleDay = minD === maxD;

      return {
        isSelected: isStart || isEnd,
        isStart,
        isEnd,
        isBetween,
        inRange,
        isSingleDay
      };
    }

    return { isSelected: false, isStart: false, isEnd: false, isBetween: false, inRange: false, isSingleDay: true };
  };

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="btn-tactile flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-1.5 rounded-lg border text-[11px] sm:text-xs font-medium transition-all shadow-xs bg-[var(--surface)] text-[var(--text-primary)] border-[var(--border-strong)] hover:border-[var(--brand-primary)] hover:bg-[var(--surface-subtle)] active:scale-[0.98]"
        title={formatDateDisplay(startDate, endDate, datePreset)}
      >
        <CalendarIcon className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
        <span className="hidden sm:inline font-semibold truncate">{formatDateDisplay(startDate, endDate, datePreset)}</span>
        {includeToday && isRollingPreset(datePreset) && (
          <span className="hidden sm:inline-block px-1.5 py-0.5 text-[9px] font-mono bg-[var(--surface-subtle)] text-[var(--brand-primary)] rounded border border-[var(--border)] font-bold">
            +Today
          </span>
        )}
        <ChevronDown className={`w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <div
          ref={containerRef}
          className="popover-spring fixed right-2.5 sm:right-6 left-2.5 sm:left-auto top-[4.25rem] z-50 rounded-2xl shadow-2xl border overflow-y-auto overflow-x-hidden flex flex-col md:flex-row sm:w-[min(700px,calc(100vw-3rem))] lg:w-[min(720px,calc(100vw-18rem))] max-h-[calc(100dvh-9rem)] md:max-h-[85vh] bg-[var(--surface)] text-[var(--text-primary)] border-[var(--border)] origin-top-right glass-panel"
          style={{
            boxShadow: '0 24px 48px -12px rgba(0, 0, 0, 0.35), 0 0 0 1px var(--border)'
          }}
        >
          {/* Presets Sidebar (horizontal scrollable chips on mobile, vertical list on md+) */}
          <div className="w-full md:w-44 border-b md:border-b-0 md:border-r p-2.5 flex flex-col justify-between shrink-0 bg-[var(--surface-subtle)] border-[var(--border)]">
            <div className="flex flex-row md:flex-col gap-1 md:gap-0.5 overflow-x-auto md:overflow-y-auto pb-1 md:pb-0">
              <div className="hidden md:block px-2 py-1 text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)] font-bold">
                Presets
              </div>
              {PRESET_LIST.map((preset) => {
                const isSelected = selectedPreset === preset.key;
                return (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={() => handleSelectPreset(preset.key)}
                    className={`btn-tactile shrink-0 whitespace-nowrap md:w-full flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-left transition-all font-medium active:scale-[0.98] ${
                      isSelected
                        ? 'bg-[var(--brand-primary)] text-[var(--brand-on-primary)] font-bold shadow-xs'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span>{preset.label}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-[var(--brand-on-primary)]" />}
                  </button>
                );
              })}
            </div>

            <div className="hidden md:flex items-center gap-1.5 p-2 rounded-lg border text-[10px] font-mono mt-3 bg-[var(--surface)] text-[var(--text-muted)] border-[var(--border-subtle)]">
              <Globe className="w-3 h-3 text-[var(--accent-sage)] shrink-0" />
              <span>Asia/Kolkata (GMT+5:30)</span>
            </div>
          </div>

          {/* Main Calendar Panel */}
          <div className="flex-1 p-4 flex flex-col justify-between bg-[var(--surface)]">
            <div>
              {/* Header Inputs & Month Navigation */}
              <div className="flex items-center justify-between mb-4 pb-3 border-b border-[var(--border-subtle)] gap-2">
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={tempStart || ''}
                    onChange={(e) => {
                      setSelectedPreset('custom');
                      setTempStart(e.target.value);
                    }}
                    className="border text-xs rounded px-2.5 py-1 font-mono focus:outline-none focus:ring-1 focus:ring-[var(--brand-primary)] bg-[var(--app-bg)] text-[var(--text-primary)] border-[var(--border-subtle)]"
                  />
                  <span className="text-[var(--text-muted)] text-xs font-mono">to</span>
                  <input
                    type="date"
                    value={tempEnd || ''}
                    onChange={(e) => {
                      setSelectedPreset('custom');
                      setTempEnd(e.target.value);
                    }}
                    className="border text-xs rounded px-2.5 py-1 font-mono focus:outline-none focus:ring-1 focus:ring-[var(--brand-primary)] bg-[var(--app-bg)] text-[var(--text-primary)] border-[var(--border-subtle)]"
                  />
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={prevMonth}
                    className="p-1.5 rounded transition hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    title="Previous Month"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={nextMonth}
                    className="p-1.5 rounded transition hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    title="Next Month"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Dual Month Calendars */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                {/* Left Month */}
                <div>
                  <div className="text-xs font-bold text-center mb-2 font-mono text-[var(--text-primary)]">
                    {leftMonthName}
                  </div>
                  <div className="grid grid-cols-7 text-[10px] text-center font-mono mb-1 text-[var(--text-muted)]">
                    <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                  </div>
                  <div className="grid grid-cols-7 gap-y-1 text-center text-xs">
                    {leftDays.map((dStr, idx) => {
                      if (!dStr) return <div key={`empty-left-${idx}`} className="h-8 w-full" />;
                      const { isStart, isEnd, isBetween, inRange, isSingleDay } = getDayRangeStatus(dStr);
                      const isToday = dStr === todayStr;
                      const dayOfWeek = idx % 7;
                      const dayNum = parseInt(dStr.split('-')[2], 10);
                      return (
                        <div key={dStr} className="relative h-8 w-full flex items-center justify-center p-0">
                          {/* Continuous Range Connection Layer */}
                          {inRange && !isSingleDay && (
                            <div
                              className={`absolute inset-y-0.5 pointer-events-none transition-colors ${
                                isStart
                                  ? 'left-1/2 right-0 bg-emerald-500/20 dark:bg-emerald-400/25 rounded-l-none'
                                  : isEnd
                                  ? 'left-0 right-1/2 bg-emerald-500/20 dark:bg-emerald-400/25 rounded-r-none'
                                  : 'left-0 right-0 bg-emerald-500/20 dark:bg-emerald-400/25'
                              } ${
                                dayOfWeek === 0 && !isStart ? 'rounded-l-lg' : ''
                              } ${
                                dayOfWeek === 6 && !isEnd ? 'rounded-r-lg' : ''
                              }`}
                            />
                          )}

                          {/* Interactive Day Button */}
                          <button
                            type="button"
                            onClick={() => handleDayClick(dStr)}
                            onMouseEnter={() => !tempEnd && setHoverDate(dStr)}
                            onMouseLeave={() => setHoverDate(null)}
                            className={`relative z-10 h-7 w-7 rounded-lg flex items-center justify-center font-mono text-[11px] transition-all select-none ${
                              isStart || isEnd
                                ? 'bg-emerald-600 dark:bg-emerald-500 text-white font-extrabold shadow-sm scale-105'
                                : isBetween
                                ? 'text-emerald-950 dark:text-emerald-100 font-bold hover:bg-emerald-500/30'
                                : isToday
                                ? 'border border-emerald-500 text-emerald-700 dark:text-emerald-400 font-bold hover:bg-[var(--hover)]'
                                : 'text-[var(--text-secondary)] hover:bg-[var(--hover)] hover:text-[var(--text-primary)] font-medium'
                            }`}
                          >
                            {dayNum}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Right Month */}
                <div>
                  <div className="text-xs font-bold text-center mb-2 font-mono text-[var(--text-primary)]">
                    {rightMonthName}
                  </div>
                  <div className="grid grid-cols-7 text-[10px] text-center font-mono mb-1 text-[var(--text-muted)]">
                    <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                  </div>
                  <div className="grid grid-cols-7 gap-y-1 text-center text-xs">
                    {rightDays.map((dStr, idx) => {
                      if (!dStr) return <div key={`empty-right-${idx}`} className="h-8 w-full" />;
                      const { isStart, isEnd, isBetween, inRange, isSingleDay } = getDayRangeStatus(dStr);
                      const isToday = dStr === todayStr;
                      const dayOfWeek = idx % 7;
                      const dayNum = parseInt(dStr.split('-')[2], 10);
                      return (
                        <div key={dStr} className="relative h-8 w-full flex items-center justify-center p-0">
                          {/* Continuous Range Connection Layer */}
                          {inRange && !isSingleDay && (
                            <div
                              className={`absolute inset-y-0.5 pointer-events-none transition-colors ${
                                isStart
                                  ? 'left-1/2 right-0 bg-emerald-500/20 dark:bg-emerald-400/25 rounded-l-none'
                                  : isEnd
                                  ? 'left-0 right-1/2 bg-emerald-500/20 dark:bg-emerald-400/25 rounded-r-none'
                                  : 'left-0 right-0 bg-emerald-500/20 dark:bg-emerald-400/25'
                              } ${
                                dayOfWeek === 0 && !isStart ? 'rounded-l-lg' : ''
                              } ${
                                dayOfWeek === 6 && !isEnd ? 'rounded-r-lg' : ''
                              }`}
                            />
                          )}

                          {/* Interactive Day Button */}
                          <button
                            type="button"
                            onClick={() => handleDayClick(dStr)}
                            onMouseEnter={() => !tempEnd && setHoverDate(dStr)}
                            onMouseLeave={() => setHoverDate(null)}
                            className={`relative z-10 h-7 w-7 rounded-lg flex items-center justify-center font-mono text-[11px] transition-all select-none ${
                              isStart || isEnd
                                ? 'bg-emerald-600 dark:bg-emerald-500 text-white font-extrabold shadow-sm scale-105'
                                : isBetween
                                ? 'text-emerald-950 dark:text-emerald-100 font-bold hover:bg-emerald-500/30'
                                : isToday
                                ? 'border border-emerald-500 text-emerald-700 dark:text-emerald-400 font-bold hover:bg-[var(--hover)]'
                                : 'text-[var(--text-secondary)] hover:bg-[var(--hover)] hover:text-[var(--text-primary)] font-medium'
                            }`}
                          >
                            {dayNum}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Footer Actions & Include Today Control */}
            <div className="pt-4 mt-4 border-t border-[var(--border-subtle)] flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs">
                {['last_7d', 'last_14d', 'last_28d', 'last_30d', 'this_week', 'this_month'].includes(selectedPreset) ? (
                  <label className="flex items-center gap-1.5 cursor-pointer text-[var(--text-secondary)] select-none hover:text-[var(--text-primary)] transition">
                    <input
                      type="checkbox"
                      checked={tempIncludeToday}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setTempIncludeToday(checked);
                        if (selectedPreset !== 'custom') {
                          const bounds = resolveClientDateRange(selectedPreset, checked);
                          setTempStart(bounds.start);
                          setTempEnd(bounds.end);
                        }
                      }}
                      className="rounded border-[var(--border-prominent)] bg-[var(--app-bg)] text-[var(--brand-primary)] focus:ring-0 w-3.5 h-3.5"
                    />
                    <span className="font-semibold">Include Today</span>
                  </label>
                ) : (
                  <div className="text-[11px] text-[var(--text-muted)] font-mono">
                    {selectedPreset === 'today' || selectedPreset === 'today_yesterday'
                      ? 'Includes Today by definition'
                      : selectedPreset === 'yesterday' || selectedPreset === 'last_week' || selectedPreset === 'last_month'
                      ? 'Completed historical period'
                      : 'Fixed custom range'}
                  </div>
                )}
              </div>

              <div className="sticky bottom-0 z-10 bg-[var(--surface)] py-2 -mx-4 px-4 border-t border-[var(--border)] flex items-center justify-end gap-2 self-end w-[calc(100%+2rem)] sm:w-auto sm:static sm:border-t-0 sm:py-0 sm:mx-0 sm:px-0">
                <button
                  type="button"
                  onClick={handleCancel}
                  className="btn-tactile px-3.5 py-1.5 rounded-lg text-xs font-semibold transition text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)] active:scale-[0.97]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleApply}
                  className="btn-tactile px-4 py-1.5 rounded-lg text-xs font-semibold shadow-xs transition flex items-center gap-1.5 bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-[var(--brand-on-primary)] active:scale-[0.97]"
                >
                  <Check className="w-3.5 h-3.5" />
                  Apply Range
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
