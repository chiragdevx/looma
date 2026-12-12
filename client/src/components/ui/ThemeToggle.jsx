import React from 'react';
import { Sun, Moon, Monitor } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';

export default function ThemeToggle({ isCompact = false }) {
  const { theme, setTheme } = useTheme();

  const options = [
    { id: 'light', label: 'Light', icon: Sun },
    { id: 'system', label: 'Auto', icon: Monitor },
    { id: 'dark', label: 'Dark', icon: Moon }
  ];

  if (isCompact) {
    const nextTheme = theme === 'light' ? 'dark' : theme === 'dark' ? 'system' : 'light';
    const CurrentIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;

    return (
      <button
        onClick={() => setTheme(nextTheme)}
        className="p-2 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)] hover:border-[var(--border-strong)] transition-all shadow-2xs"
        title={`Theme: ${theme} (Click to cycle)`}
        aria-label={`Toggle theme (Current: ${theme})`}
      >
        <CurrentIcon className="w-4 h-4" />
      </button>
    );
  }

  return (
    <div className="flex items-center justify-between w-full p-1 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] shadow-2xs">
      {options.map(opt => {
        const Icon = opt.icon;
        const isActive = theme === opt.id;
        return (
          <button
            key={opt.id}
            onClick={() => setTheme(opt.id)}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all select-none ${
              isActive
                ? 'bg-[var(--surface)] text-[var(--brand-primary)] dark:text-emerald-300 shadow-sm border border-[var(--border)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)]'
            }`}
            title={`Switch to ${opt.label} theme`}
            aria-label={`${opt.label} theme`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
