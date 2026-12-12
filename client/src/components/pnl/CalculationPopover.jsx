import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info, X, Calculator, ShieldCheck, AlertTriangle, Sparkles, ArrowRight } from 'lucide-react';
import { formatIndianCurrency } from '../ui/FinancialValue';

const STATUS = {
  verified: { label: 'Verified source data', icon: ShieldCheck, className: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20' },
  estimated: { label: 'Estimate from your history', icon: Sparkles, className: 'text-blue-600 dark:text-blue-400 bg-blue-500/10 border-blue-500/20' },
  setup: { label: 'Needs setup', icon: AlertTriangle, className: 'text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/20' }
};

const OPERATOR = { '+': '+', '-': '−', '=': '=', '×': '×', '÷': '÷' };

export function formatCalcValue(row) {
  if (row.text != null) return row.text;
  if (row.value == null || Number.isNaN(row.value)) return 'Not Available';
  if (row.format === 'percent') return `${Number(row.value).toFixed(1)}%`;
  if (row.format === 'count') return Number(row.value).toLocaleString('en-IN');
  return formatIndianCurrency(row.value);
}

/**
 * Click/tap (i) trigger that opens a calculation breakdown with the live figures plugged in.
 * `calc` = { title, meaning, formula, rows: [{ op, label, value, text, format, note }], status, source, missing: [{ label, href }], notes: [] }
 */
export default function CalculationPopover({ calc, label, className = '' }) {
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState(null);
  const triggerRef = useRef(null);
  const panelRef = useRef(null);
  const panelId = useId();

  const close = useCallback(() => setOpen(false), []);

  const position = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const margin = 12;
    const width = Math.min(380, window.innerWidth - margin * 2);
    const height = panelRef.current?.offsetHeight ?? 360;
    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const below = spaceBelow >= height || spaceBelow >= rect.top - margin;
    const left = Math.min(Math.max(margin, rect.left + rect.width / 2 - width / 2), window.innerWidth - width - margin);
    const top = below ? rect.bottom + 8 : Math.max(margin, rect.top - height - 8);
    const maxHeight = below ? window.innerHeight - top - margin : rect.top - 8 - margin;
    setPlacement({ top, left, width, maxHeight, originX: rect.left + rect.width / 2 - left, below });
  }, []);

  useLayoutEffect(() => {
    if (open) position();
  }, [open, position]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = event => {
      if (panelRef.current?.contains(event.target) || triggerRef.current?.contains(event.target)) return;
      close();
    };
    const onKey = event => {
      if (event.key === 'Escape') {
        close();
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    panelRef.current?.focus();
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [open, close, position]);

  if (!calc) return null;
  const status = STATUS[calc.status] ?? null;
  const StatusIcon = status?.icon;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label ?? `How ${calc.title} is calculated`}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={event => {
          event.stopPropagation();
          setOpen(value => !value);
        }}
        onKeyDown={event => event.stopPropagation()}
        className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-[var(--text-muted)] hover:text-[var(--brand-primary)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] active:scale-[0.92] transition-transform duration-100 ease-out shrink-0 ${open ? 'text-[var(--brand-primary)]' : ''} ${className}`}
      >
        <Info className="w-3.5 h-3.5" />
      </button>
      {open && createPortal(
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label={calc.title}
          tabIndex={-1}
          onClick={event => event.stopPropagation()}
          style={{
            position: 'fixed',
            top: placement?.top ?? -9999,
            left: placement?.left ?? -9999,
            width: placement?.width ?? 380,
            maxHeight: placement?.maxHeight ?? 480,
            transformOrigin: `${placement?.originX ?? 190}px ${placement?.below === false ? '100%' : '0%'}`,
            zIndex: 9999
          }}
          className="overflow-y-auto rounded-2xl border border-black/5 dark:border-white/10 bg-[var(--surface)]/95 backdrop-blur-xl shadow-2xl text-left font-sans focus:outline-none animate-[calcPopoverIn_160ms_cubic-bezier(0.2,0,0,1)] motion-reduce:animate-none"
        >
          <style>{'@keyframes calcPopoverIn{from{opacity:0;transform:scale(0.96)}to{opacity:1;transform:scale(1)}}'}</style>
          <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 border-b border-[var(--border)]">
            <div className="flex items-start gap-2.5 min-w-0">
              <Calculator className="w-4 h-4 mt-0.5 text-[var(--brand-primary)] shrink-0" />
              <div className="min-w-0">
                <h4 className="text-sm font-display font-extrabold tracking-tight text-[var(--text-primary)]">{calc.title}</h4>
                {calc.meaning && <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">{calc.meaning}</p>}
              </div>
            </div>
            <button
              type="button"
              onClick={() => { close(); triggerRef.current?.focus(); }}
              aria-label="Close calculation"
              className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] active:scale-[0.92] transition-transform duration-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="px-4 py-3 space-y-3">
            {calc.formula && (
              <div className="rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] px-3 py-2">
                <span className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--text-muted)]">Formula</span>
                <span className="block mt-0.5 text-xs font-mono text-[var(--text-primary)] leading-relaxed">{calc.formula}</span>
              </div>
            )}

            {calc.rows?.length > 0 && (
              <div>
                <span className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">With your numbers</span>
                <dl className="space-y-1">
                  {calc.rows.map((row, index) => {
                    const isResult = row.op === '=';
                    return (
                      <div
                        key={`${row.label}-${index}`}
                        className={`grid grid-cols-[1.25rem_1fr_auto] items-baseline gap-x-2 text-xs ${isResult ? 'pt-1.5 mt-1 border-t border-dashed border-[var(--border)] font-bold' : ''}`}
                      >
                        <span className="font-mono text-[var(--text-muted)] text-center">{OPERATOR[row.op] ?? ''}</span>
                        <dt className={`${isResult ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'} leading-snug`}>
                          {row.label}
                          {row.note && <span className="block text-[10px] font-normal text-[var(--text-muted)]">{row.note}</span>}
                        </dt>
                        <dd className={`font-mono font-extrabold tabular-nums whitespace-nowrap ${row.value == null && row.text == null ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--text-primary)]'}`}>
                          {formatCalcValue(row)}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              </div>
            )}

            {calc.notes?.length > 0 && (
              <ul className="space-y-1 text-[11px] leading-relaxed text-[var(--text-muted)] list-disc pl-4">
                {calc.notes.map(note => <li key={note}>{note}</li>)}
              </ul>
            )}

            {calc.missing?.length > 0 && (
              <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2 space-y-1">
                <span className="block text-[11px] font-bold text-amber-700 dark:text-amber-300">To calculate this, add:</span>
                {calc.missing.map(item => (
                  <a
                    key={item.label}
                    href={item.href}
                    className="flex items-center justify-between gap-2 text-xs text-amber-700 dark:text-amber-300 hover:underline"
                  >
                    <span>{item.label}</span>
                    <ArrowRight className="w-3 h-3 shrink-0" />
                  </a>
                ))}
              </div>
            )}
          </div>

          {(status || calc.source) && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-t border-[var(--border)] bg-[var(--surface-subtle)]/60">
              {status && (
                <span className={`inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${status.className}`}>
                  <StatusIcon className="w-3 h-3" />
                  {status.label}
                </span>
              )}
              {calc.source && <span className="text-[10px] font-mono text-[var(--text-muted)]">Source: {calc.source}</span>}
            </div>
          )}
        </div>,
        document.body
      )}
    </>
  );
}
