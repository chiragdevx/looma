import React from 'react';
import { 
  CheckCircle2, 
  AlertCircle, 
  RefreshCw, 
  Clock, 
  Truck, 
  Package, 
  CreditCard,
  AlertTriangle,
  AlertOctagon,
  ShieldCheck
} from 'lucide-react';

export default function StatusBadge({ status, label, size = 'sm', className = '' }) {
  const norm = String(status || '').toUpperCase().trim();

  let text = label || status;
  let bg = 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border-[var(--border)]';
  let Icon = null;

  switch (norm) {
    case 'CONNECTED':
    case 'SUCCESS':
    case 'DELIVERED':
    case 'HEALTHY':
    case 'FRESH':
      bg = 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25';
      Icon = norm === 'HEALTHY' ? ShieldCheck : CheckCircle2;
      break;

    case 'SYNCING':
    case 'IN_PROGRESS':
      bg = 'bg-teal-500/10 text-teal-700 dark:text-teal-300 border-teal-500/25 animate-pulse';
      Icon = RefreshCw;
      break;

    case 'STALE':
    case 'AGING':
    case 'IN_TRANSIT':
    case 'TRANSIT':
    case 'AWAITING_DISPATCH':
      bg = 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25';
      Icon = Clock;
      break;

    case 'ATTENTION_REQUIRED':
    case 'WARNING':
    case 'NDR':
    case 'ACTIVE_NDR':
    case 'UNKNOWN':
      bg = 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30';
      Icon = AlertTriangle;
      break;

    case 'ERROR':
    case 'FAILED':
    case 'BLOCKED':
    case 'RTO':
    case 'RETURN':
    case 'INCOMPLETE':
      bg = 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25';
      Icon = norm === 'BLOCKED' ? AlertOctagon : AlertCircle;
      break;

    case 'COMING_SOON':
      bg = 'bg-[var(--surface-subtle)] text-[var(--text-muted)] border-[var(--border)] font-medium';
      text = label || 'Coming Soon';
      break;

    case 'PREPAID':
      bg = 'bg-teal-500/10 text-teal-700 dark:text-teal-300 border-teal-500/25';
      Icon = CreditCard;
      break;

    case 'COD':
      bg = 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25';
      Icon = Package;
      break;

    case 'CONFIGURED':
      bg = 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
      Icon = CheckCircle2;
      break;

    case 'REQUIRES_ATTENTION':
    case 'NEEDS_CONFIGURATION':
    case 'NEEDS_ATTENTION':
      bg = 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/35';
      Icon = AlertTriangle;
      break;

    default:
      bg = 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border-[var(--border)]';
      break;
  }

  const sizeClass = size === 'xs' ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-xs';

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full font-bold border ${bg} ${sizeClass} ${className}`}>
      {Icon && <Icon className={`w-3.5 h-3.5 shrink-0 ${norm === 'SYNCING' ? 'animate-spin' : ''}`} />}
      <span>{text}</span>
    </span>
  );
}
