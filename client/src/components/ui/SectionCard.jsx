import React from 'react';

export default function SectionCard({
  title,
  subtitle,
  icon: Icon,
  badge,
  actions,
  children,
  className = '',
  bodyClassName = ''
}) {
  return (
    <div className={`gp-card overflow-hidden ${className}`}>
      {(title || actions) && (
        <div className="px-5 sm:px-6 py-4 border-b border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[var(--surface)]">
          <div className="flex items-center gap-3">
            {Icon && (
              <div className="p-2 rounded-xl bg-[var(--surface-subtle)] text-[var(--brand-primary)] dark:text-emerald-400 border border-[var(--border)]">
                <Icon className="w-4.5 h-4.5" />
              </div>
            )}
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-bold text-[var(--text-primary)] tracking-tight">
                  {title}
                </h3>
                {badge && <div>{badge}</div>}
              </div>
              {subtitle && (
                <p className="text-xs text-[var(--text-muted)] font-medium mt-0.5">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
      )}
      <div className={`p-5 sm:p-6 ${bodyClassName}`}>
        {children}
      </div>
    </div>
  );
}
