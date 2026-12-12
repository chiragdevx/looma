import React from 'react';
import { CheckCircle2, ShieldCheck, UserCheck, Sparkles, AlertCircle, HelpCircle } from 'lucide-react';

export default function ProvenanceIndicator({ provenance = 'RECONCILED', showLabel = true, className = '' }) {
  const configs = {
    SOURCE_VERIFIED: {
      label: 'Source Verified',
      icon: CheckCircle2,
      bg: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20',
      tooltip: 'Directly verified from source API ledger (Shopify / Shiprocket)'
    },
    RECONCILED: {
      label: 'Reconciled',
      icon: ShieldCheck,
      bg: 'bg-teal-500/10 text-teal-700 dark:text-teal-300 border-teal-500/20',
      tooltip: 'Cross-matched across commercial, logistics, and ad sources'
    },
    MANUAL_VERIFIED: {
      label: 'Manual Verified',
      icon: UserCheck,
      bg: 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/20',
      tooltip: 'Verified manual financial entry backed by invoice evidence'
    },
    ESTIMATED: {
      label: 'Estimated',
      icon: Sparkles,
      bg: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20',
      tooltip: 'Statistical projection or rule-based estimation'
    },
    INCOMPLETE: {
      label: 'Incomplete',
      icon: AlertCircle,
      bg: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20',
      tooltip: 'Missing required source data for accurate booking'
    },
    CONFIGURATION_REQUIRED: {
      label: 'Config Required',
      icon: HelpCircle,
      bg: 'bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-500/20',
      tooltip: 'Requires tenant financial setup (e.g. GST slab, landed COGS)'
    }
  };

  const config = configs[provenance] || configs.RECONCILED;
  const Icon = config.icon;

  return (
    <span
      title={config.tooltip}
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${config.bg} ${className}`}
    >
      <Icon className="w-3 h-3 shrink-0" />
      {showLabel && <span>{config.label}</span>}
    </span>
  );
}
