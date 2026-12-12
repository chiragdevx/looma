import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { isRollingPreset } from '../../client/src/utils/datePresets.js';

test('▶ LOOMA Global Loading State & Race Condition Safety Tests', async (t) => {
  await t.test('1. isRollingPreset correctly identifies rolling date ranges vs absolute ranges', () => {
    assert.strictEqual(isRollingPreset('last_7d'), true);
    assert.strictEqual(isRollingPreset('7d'), true);
    assert.strictEqual(isRollingPreset('last_14d'), true);
    assert.strictEqual(isRollingPreset('last_30d'), true);
    assert.strictEqual(isRollingPreset('this_week'), true);
    assert.strictEqual(isRollingPreset('this_month'), true);
    assert.strictEqual(isRollingPreset('today'), false);
    assert.strictEqual(isRollingPreset('yesterday'), false);
    assert.strictEqual(isRollingPreset('last_month'), false);
    assert.strictEqual(isRollingPreset('all'), false);
    assert.strictEqual(isRollingPreset('custom'), false);
    assert.strictEqual(isRollingPreset(null), false);
    assert.strictEqual(isRollingPreset(undefined), false);
  });

  await t.test('2. DateRangePicker imports and uses isRollingPreset safely', () => {
    const pickerSrc = fs.readFileSync('client/src/components/DateRangePicker.jsx', 'utf8');
    assert.ok(pickerSrc.includes('isRollingPreset'), 'DateRangePicker must import isRollingPreset');
  });

  await t.test('3. MetricCard and FinancialValue support isLoading prop', () => {
    const fvSrc = fs.readFileSync('client/src/components/ui/FinancialValue.jsx', 'utf8');
    assert.ok(fvSrc.includes('isLoading = false'), 'FinancialValue must accept isLoading prop');
    assert.ok(fvSrc.includes("state === 'LOADING'"), 'FinancialValue must handle LOADING state');

    const mcSrc = fs.readFileSync('client/src/components/ui/MetricCard.jsx', 'utf8');
    assert.ok(mcSrc.includes('isLoading = false'), 'MetricCard must accept isLoading prop');
    assert.ok(mcSrc.includes('isLoading={isLoading}'), 'MetricCard must pass isLoading to FinancialValue');
  });

  await t.test('4. DataTable supports isLoading prop and renders skeleton rows', () => {
    const dtSrc = fs.readFileSync('client/src/components/ui/DataTable.jsx', 'utf8');
    assert.ok(dtSrc.includes('isLoading = false'), 'DataTable must accept isLoading prop');
    assert.ok(dtSrc.includes('isLoading ? ('), 'DataTable must conditionally render skeleton rows during loading');
  });

  await t.test('5. PnLIntelligenceView and CommandCenterView have race condition protection (request sequence tracking)', () => {
    const pnlSrc = fs.readFileSync('client/src/components/views/PnLIntelligenceView.jsx', 'utf8');
    assert.ok(pnlSrc.includes('requestSeqRef'), 'PnLIntelligenceView must track request sequence');
    assert.ok(pnlSrc.includes('currentSeq !== requestSeqRef.current'), 'PnLIntelligenceView must discard out-of-order stale responses');

    const ccSrc = fs.readFileSync('client/src/components/views/CommandCenterView.jsx', 'utf8');
    assert.ok(ccSrc.includes('requestSeqRef'), 'CommandCenterView must track request sequence');
    assert.ok(ccSrc.includes('currentSeq !== requestSeqRef.current'), 'CommandCenterView must discard out-of-order stale responses');
  });

  await t.test('6. Channel views (Shopify, Shiprocket, Ads) immediately set isLoading without blocking on existing data', () => {
    const shopifySrc = fs.readFileSync('client/src/components/views/ShopifyIntelligenceView.jsx', 'utf8');
    assert.ok(!shopifySrc.includes('!isManual && !data'), 'Shopify view must not suppress loading when data exists');

    const srSrc = fs.readFileSync('client/src/components/views/ShiprocketIntelligenceView.jsx', 'utf8');
    assert.ok(!srSrc.includes('!isManual && !data'), 'Shiprocket view must not suppress loading when data exists');

    const adsSrc = fs.readFileSync('client/src/components/views/AdsIntelligenceView.jsx', 'utf8');
    assert.ok(!adsSrc.includes('!isManual && !data'), 'Ads view must not suppress loading when data exists');
  });
});
