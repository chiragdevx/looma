import React from 'react';
import { Check, ChevronDown, Layers } from 'lucide-react';
import ProviderLogo from './ui/ProviderLogo';

function ReportIcon({ provider }) {
  return provider === 'all'
    ? <Layers aria-hidden="true" className="h-5 w-5 shrink-0 text-[var(--brand-primary)]" />
    : <span aria-hidden="true"><ProviderLogo provider={provider} size="xs" /></span>;
}

export default function ReportDropdown({ title, choices, selected, onSelect }) {
  if (choices.length === 1) {
    return (
      <span className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold text-[var(--text-primary)]">
        <ReportIcon provider={selected.provider} />
        <span className="whitespace-nowrap">{selected.displayName}</span>
      </span>
    );
  }
  return (
    <details
      className="relative min-w-0 max-w-full"
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && event.currentTarget.open) {
          event.currentTarget.querySelector('summary')?.focus();
          event.currentTarget.open = false;
        }
      }}
    >
      <summary className="flex w-full min-w-0 cursor-pointer list-none items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)] [&::-webkit-details-marker]:hidden">
        <span className="sr-only">{title} report </span>
        <ReportIcon provider={selected.provider} />
        <span className="flex-1 whitespace-nowrap">{selected.displayName}</span>
        <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0" />
      </summary>
      <div className="absolute left-0 top-full z-20 mt-1 w-max min-w-full max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 shadow-lg">
        {choices.map(choice => (
          <button
            type="button"
            key={choice.provider}
            aria-pressed={choice.provider === selected.provider}
            onClick={event => {
              const dropdown = event.currentTarget.closest('details');
              dropdown.querySelector('summary')?.focus();
              dropdown.open = false;
              onSelect(choice.provider);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-[var(--text-primary)] hover:bg-[var(--hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)]"
          >
            <ReportIcon provider={choice.provider} />
            <span className="flex-1">{choice.displayName}</span>
            {choice.provider === selected.provider && <Check aria-hidden="true" className="h-4 w-4 text-[var(--brand-primary)]" />}
          </button>
        ))}
      </div>
    </details>
  );
}
