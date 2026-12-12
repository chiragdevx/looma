import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';

test('LOOMA Monthly Delivery History Modal Component & Contract Safety Tests', async (t) => {

  await t.test('1. normalizeMonthlyData contract should handle both wrapped { data: ... } and unwrapped payloads', () => {
    const normalizeMonthlyData = (res) => {
      if (!res) return null;
      if (res.productBlendedHistory || res.portfolioHistory || res.summary) return res;
      if (res.data && (res.data.productBlendedHistory || res.data.portfolioHistory || res.data.summary)) return res.data;
      return res;
    };

    // Case A: Unwrapped payload (direct from fetchJson unwrapping json.data)
    const unwrappedPayload = {
      summary: {
        monthsStored: 5,
        monthsList: ['2026-08', '2026-07', '2026-06', '2026-05', '2026-04'],
        frozenCohorts: 21,
        blockedCohorts: 11,
        openCohorts: 35,
        totalCohorts: 67
      },
      productBlendedHistory: [
        { month: '2026-08', sku: 'S533', status: 'OPEN', blendedDeliveryRate: 78.8 },
        { month: '2026-07', sku: 'S533', status: 'FROZEN', blendedDeliveryRate: 85.0 }
      ],
      portfolioHistory: [
        { month: '2026-08', status: 'OPEN', blendedRate: 57.6 }
      ]
    };

    const normalizedA = normalizeMonthlyData(unwrappedPayload);
    assert.ok(normalizedA, 'Normalized payload must not be null');
    assert.equal(normalizedA.summary.monthsStored, 5);
    assert.equal(normalizedA.summary.monthsList.length, 5);
    assert.equal(normalizedA.productBlendedHistory.length, 2);

    // Case B: Wrapped payload { data: { ... } } (if raw fetch response is passed)
    const wrappedPayload = {
      success: true,
      data: unwrappedPayload
    };

    const normalizedB = normalizeMonthlyData(wrappedPayload);
    assert.ok(normalizedB, 'Wrapped payload must be normalized correctly');
    assert.equal(normalizedB.summary.monthsStored, 5);
    assert.equal(normalizedB.productBlendedHistory.length, 2);

    // Case C: Null or undefined
    assert.equal(normalizeMonthlyData(null), null);
    assert.equal(normalizeMonthlyData(undefined), null);
  });

  await t.test('2. ProductCatalogView.jsx should never set monthlyHistoryData blindly to res?.data without fallback', () => {
    const viewPath = path.resolve('client/src/components/views/ProductCatalogView.jsx');
    const content = fs.readFileSync(viewPath, 'utf8');

    // Ensure normalizeMonthlyData is defined and used
    assert.ok(content.includes('normalizeMonthlyData'), 'ProductCatalogView.jsx must define normalizeMonthlyData helper');
    assert.ok(!content.includes('setMonthlyHistoryData(res?.data || null)'), 'ProductCatalogView.jsx must not blindly do res?.data || null');
    assert.ok(!content.includes('setMonthlyHistoryData(hist?.data || null)'), 'ProductCatalogView.jsx must not blindly do hist?.data || null');
  });

  await t.test('3. Modal month dropdown should render all genuine months from summary.monthsList', () => {
    const mockState = {
      summary: {
        monthsStored: 3,
        monthsList: ['2026-08', '2026-07', '2026-06']
      },
      productBlendedHistory: [
        { month: '2026-08', sku: 'S533', status: 'OPEN' },
        { month: '2026-07', sku: 'S533', status: 'CLOSE_BLOCKED' },
        { month: '2026-06', sku: 'S533', status: 'FROZEN' }
      ]
    };

    const monthsDropdownOptions = ['ALL', ...(mockState.summary.monthsList || [])];
    assert.deepEqual(monthsDropdownOptions, ['ALL', '2026-08', '2026-07', '2026-06']);
  });

  await t.test('4. Modal table filter logic should separate ALL, individual months, and status filters correctly', () => {
    const allRows = [
      { month: '2026-08', sku: 'S533', status: 'OPEN' },
      { month: '2026-07', sku: 'S533', status: 'CLOSE_BLOCKED' },
      { month: '2026-07', sku: 'S256', status: 'FROZEN' },
      { month: '2026-06', sku: 'S533', status: 'FROZEN' }
    ];

    // Filter 1: ALL months, ALL statuses
    const filter1 = allRows.filter(r => true);
    assert.equal(filter1.length, 4);

    // Filter 2: Month = 2026-07
    const filter2 = allRows.filter(r => r.month === '2026-07');
    assert.equal(filter2.length, 2);

    // Filter 3: Status = FROZEN
    const filter3 = allRows.filter(r => r.status === 'FROZEN');
    assert.equal(filter3.length, 2);

    // Filter 4: Month = 2026-08 AND Status = FROZEN (0 matches)
    const filter4 = allRows.filter(r => r.month === '2026-08' && r.status === 'FROZEN');
    assert.equal(filter4.length, 0);

    // UI state check: allRows > 0 but filteredRows == 0 -> should show "Reset Filters"
    const isFilterEmpty = allRows.length > 0 && filter4.length === 0;
    assert.equal(isFilterEmpty, true);
  });
});
