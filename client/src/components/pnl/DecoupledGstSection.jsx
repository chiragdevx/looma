import React from 'react';
import { ShieldCheck, Info, ArrowRight, Receipt, Landmark } from 'lucide-react';
import { formatIndianCurrency, formatPercentage } from '../ui/FinancialValue';
import InfoTooltip from '../InfoTooltip';

/**
 * DecoupledGstSection - Statutory Tax Offset & Balance Sheet Liability Engine
 * 
 * CFO Principle:
 * Statutory GST is a balance-sheet tax pass-through, strictly isolated from
 * Operating EBITDA so merchant operational performance is never artificially distorted.
 */
export default function DecoupledGstSection({
  outputGst = 0,
  courierGst = 0,
  marketingGst = null,
  estimatedMarketingGst = null,
  blendedGstSlab = null
}) {
  const totalItc = courierGst == null || marketingGst == null ? null : courierGst + marketingGst;
  const netGstPayable = outputGst == null || totalItc == null ? null : Math.max(0, outputGst - totalItc);
  const itcOffsetRatio = netGstPayable == null ? null : outputGst > 0 ? Math.min(100, Number(((totalItc / outputGst) * 100).toFixed(1))) : 0;
  const money = value => formatIndianCurrency(value, { fallback: 'Not Available' });

  return (
    <div className="p-5 sm:p-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xs space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center border border-amber-500/20 shrink-0">
            <Landmark className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold text-[var(--text-primary)] tracking-tight">
                Statutory GST & Input Tax Credit Position
              </h3>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                Decoupled from EBITDA
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)] font-medium">
              Tax neutrality ledger: Output GST collected from buyers offset by input tax credits (ITC)
            </p>
          </div>
        </div>

        <div className="text-left sm:text-right font-mono">
          <span className="text-[10px] uppercase text-[var(--text-muted)] font-bold block">Net Statutory Liability</span>
          <span className="text-lg font-black text-amber-600 dark:text-amber-400 tabular-nums">
            {money(netGstPayable)}
          </span>
        </div>
      </div>

      {/* 3-Column Offset Matrix */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Output GST */}
        <div className="p-4 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] space-y-1.5">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-[var(--text-secondary)] font-bold">1. Output GST Collected</span>
            <InfoTooltip metricKey="estimatedOutputGst" />
          </div>
          <div className="text-lg font-mono font-bold text-[var(--text-primary)] tabular-nums">
            {money(outputGst)}
          </div>
          <p className="text-[11px] text-[var(--text-muted)] leading-tight">
            Collected on realized sales demand based on catalog GST slabs ({blendedGstSlab != null ? `${blendedGstSlab}%` : '5% / 12% / 18%'}).
          </p>
        </div>

        {/* Input Tax Credit (ITC) */}
        <div className="p-4 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] space-y-1.5">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-[var(--text-secondary)] font-bold">2. Input Tax Credit (ITC)</span>
            <InfoTooltip metricKey="totalItcRecoverable" />
          </div>
          <div className="text-lg font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {money(totalItc)}
          </div>
          <div className="text-[10px] font-mono text-[var(--text-muted)] space-y-0.5">
            <div className="flex justify-between">
              <span>Logistics Freight ITC:</span>
              <span className="font-bold text-[var(--text-secondary)]">{money(courierGst)}</span>
            </div>
            <div className="flex justify-between">
              <span>Meta Ads GST ITC:</span>
              <span className="font-bold text-[var(--text-secondary)]">{money(marketingGst)}</span>
            </div>
            {estimatedMarketingGst != null && (
              <div className="flex justify-between gap-2">
                <span>Estimated Meta Ads GST</span>
                <span className="font-bold text-[var(--text-secondary)] whitespace-nowrap">{money(estimatedMarketingGst)}</span>
              </div>
            )}
          </div>
        </div>

        {/* Net GST Payable */}
        <div className="p-4 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] space-y-1.5">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-[var(--text-secondary)] font-bold">3. Net GST Payable</span>
            <InfoTooltip metricKey="netStatutoryGstPayable" />
          </div>
          <div className="text-lg font-mono font-bold text-amber-600 dark:text-amber-400 tabular-nums">
            {money(netGstPayable)}
          </div>
          <p className="text-[11px] text-[var(--text-muted)] leading-tight">
            Final statutory cash remittance due to the tax authority after 100% ITC credit offset.
          </p>
        </div>
      </div>

      {/* Visual Offset Bar */}
      <div className="p-3.5 rounded-xl bg-[var(--surface-subtle)]/60 border border-[var(--border)] space-y-2">
        <div className="flex items-center justify-between text-xs font-mono">
          <span className="text-[var(--text-secondary)] font-medium">
            Input Tax Credit Recovery Ratio:
          </span>
          <span className="font-bold text-emerald-600 dark:text-emerald-400">
            {itcOffsetRatio == null ? 'Not Available' : `${itcOffsetRatio}% Offset`}
          </span>
        </div>
        <div className="h-2 w-full bg-[var(--surface)] rounded-full overflow-hidden border border-[var(--border)]">
          <div 
            className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-full transition-all duration-300"
            style={{ width: `${itcOffsetRatio ?? 0}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)]">
          <span>₹0</span>
          <span>{money(outputGst)} Liability Cap</span>
        </div>
      </div>
    </div>
  );
}
