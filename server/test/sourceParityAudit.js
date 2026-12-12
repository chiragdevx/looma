import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(process.cwd(), '.env.production.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config();

import { getDb } from '../db/database.js';
import { runCompleteSourceParityAudit, discoverProviderTimezones } from '../services/sourceParityService.js';

async function runCliParityAudit() {
  await getDb();
  console.log('================================================================================');
  console.log('--- LOOMA SOURCE PARITY AUDIT: LIVE PROVIDERS VS LOOMA RAW DATABASE ---');
  console.log('================================================================================\n');

  const report = await runCompleteSourceParityAudit('buddhaji');

  console.log('▶ A. PROVIDER TIMEZONES:');
  console.log('  Shopify Store Timezone:   ', report.timezones.shopify.ianaTimezone || 'NOT_CONFIGURED');
  console.log('  Meta Ad Account Timezone: ', report.timezones.meta.timezoneName || 'NOT_CONFIGURED');
  console.log('  Shiprocket Behavior:      ', report.timezones.shiprocket.timestampBehavior);
  console.log('  LOOMA Reporting Timezone: ', report.timezones.loomaReportingTimezone);

  console.log('\n▶ B. CANONICAL DATE-WINDOW BOUNDARIES:');
  for (const b of report.boundaries) {
    console.log(`  [${b.preset.toUpperCase().padEnd(15)}] ${b.startDate} -> ${b.endDate} | ${b.startKolkataInclusive} -> ${b.endKolkataInclusive} (UTC: ${b.startUtcIso} -> ${b.endUtcInclusiveIso})`);
  }

  console.log('\n▶ C. SHOPIFY LIVE PARITY MATRIX:');
  console.log('Range'.padEnd(16) + ' | Source Orders | LOOMA Orders | Diff | ID Match | Status');
  console.log('-------------------------------------------------------------------------');
  for (const s of report.shopify) {
    if (s.status === 'ERROR') {
      console.log(s.range.padEnd(16) + ' | ERROR: ' + s.error);
    } else if (s.status === 'SKIPPED') {
      console.log(s.range.padEnd(16) + ' | SKIPPED: ' + s.reason);
    } else {
      const metrics = s.metrics;
      console.log(
        s.range.padEnd(16) + ' | ' +
        String(metrics.sourceOrders).padStart(13) + ' | ' +
        String(metrics.loomaOrders).padStart(12) + ' | ' +
        String(metrics.difference).padStart(4) + ' | ' +
        String(metrics.idMatch).padStart(8) + ' | ' +
        metrics.status
      );
    }
  }

  console.log('\n▶ D. META ADS LIVE PARITY MATRIX:');
  console.log('Range'.padEnd(16) + ' | Live Raw Spend | LOOMA Raw Spend | Difference | Invariant | Status');
  console.log('---------------------------------------------------------------------------------');
  for (const m of report.meta) {
    if (m.status === 'ERROR') {
      console.log(m.range.padEnd(16) + ' | ERROR: ' + m.error);
    } else if (m.status === 'SKIPPED') {
      console.log(m.range.padEnd(16) + ' | SKIPPED: ' + m.reason);
    } else {
      console.log(
        m.range.padEnd(16) + ' | ' +
        ('₹' + m.metaLiveRawSpend.toFixed(2)).padStart(14) + ' | ' +
        ('₹' + m.loomaRawSpend.toFixed(2)).padStart(15) + ' | ' +
        ('₹' + m.difference.toFixed(2)).padStart(10) + ' | ' +
        String(m.attributionInvariant?.invariantHolds).padStart(9) + ' | ' +
        m.status
      );
    }
  }

  console.log('\n▶ E. SHIPROCKET LIVE PARITY MATRIX:');
  console.log('Range'.padEnd(16) + ' | Scoped Orders | Scoped Ships | Scoped AWBs | Ledger Ships | Ledger Orders | Status');
  console.log('-----------------------------------------------------------------------------------------------');
  for (const sr of report.shiprocket) {
    if (sr.status === 'ERROR') {
      console.log(sr.range.padEnd(16) + ' | ERROR: ' + sr.error);
    } else if (sr.status === 'SKIPPED') {
      console.log(sr.range.padEnd(16) + ' | SKIPPED: ' + sr.reason);
    } else {
      console.log(
        sr.range.padEnd(16) + ' | ' +
        String(sr.sourceScopedOrders).padStart(13) + ' | ' +
        String(sr.sourceScopedShipments).padStart(12) + ' | ' +
        String(sr.sourceScopedAwbs).padStart(11) + ' | ' +
        String(sr.loomaLedgerShipments).padStart(12) + ' | ' +
        String(sr.loomaLedgerOrders).padStart(13) + ' | ' +
        sr.status
      );
    }
  }

  console.log('\n▶ F. SYNC IDEMPOTENCY AUDIT:');
  console.log('  Status:', report.idempotency.status);
  console.log('  Run 1 Counts:', report.idempotency.run1Counts);
  console.log('  Run 2 Counts:', report.idempotency.run2Counts);
  console.log('  Difference:', report.idempotency.difference);

  console.log('\n▶ G. DATA → NORMALIZED INTELLIGENCE TRACE (LAST 30 DAYS):');
  console.log('  Placed Orders:    ', report.normalizedTrace.placedOrders);
  console.log('  Delivered Orders: ', report.normalizedTrace.deliveredOrders);
  console.log('  Meta Ad Spend:    ', '₹' + (report.normalizedTrace.metaSpend || 0));
  console.log('  Net PAT:          ', '₹' + (report.normalizedTrace.netPat || 0));

  console.log('\n================================================================================');
  console.log('--- AUDIT EXECUTION COMPLETE ---');
  console.log('================================================================================\n');

  return report;
}

runCliParityAudit().catch(err => {
  console.error('Audit execution error:', err);
  process.exit(1);
});
