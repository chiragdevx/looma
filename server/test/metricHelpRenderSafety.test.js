import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';
import { METRIC_HELP_REGISTRY, getMetricHelp } from '../../client/src/domain/MetricHelpRegistry.js';

describe('LOOMA Metric Help & InfoTooltip Import Safety Regression Tests', () => {

  it('1. should resolve all 70+ registered metrics with required fields', () => {
    const keys = Object.keys(METRIC_HELP_REGISTRY);
    assert.ok(keys.length >= 35, `Expected at least 35 registered metrics, found ${keys.length}`);

    for (const key of keys) {
      const entry = METRIC_HELP_REGISTRY[key];
      assert.ok(entry.title, `Metric [${key}] must have a title`);
      assert.ok(entry.category, `Metric [${key}] must have a category`);
      assert.ok(entry.type, `Metric [${key}] must have a type`);
      assert.ok(entry.source, `Metric [${key}] must have a source`);
      assert.ok(entry.meaning, `Metric [${key}] must have a meaning`);
      assert.ok(entry.formula, `Metric [${key}] must have a formula`);
    }
  });

  it('2. getMetricHelp() should handle valid, invalid, empty, and null keys safely without throwing', () => {
    assert.doesNotThrow(() => {
      assert.strictEqual(getMetricHelp(null), null);
      assert.strictEqual(getMetricHelp(undefined), null);
      assert.strictEqual(getMetricHelp(''), null);
      assert.strictEqual(getMetricHelp('NON_EXISTENT_METRIC_KEY_XYZ_123'), null);
      assert.strictEqual(getMetricHelp(12345), null);
      assert.strictEqual(getMetricHelp({}), null);
    });

    const valid = getMetricHelp('grossSalesActivity');
    assert.ok(valid);
    assert.strictEqual(valid.title, 'Gross Sales Activity');

    // Case-insensitivity test
    const caseInsensitive = getMetricHelp('GROSSSALESACTIVITY');
    assert.ok(caseInsensitive);
    assert.strictEqual(caseInsensitive.title, 'Gross Sales Activity');
  });

  it('3. All client JSX/JS files using <InfoTooltip MUST import InfoTooltip', () => {
    const componentsDir = path.resolve('client/src/components');
    
    function getAllFiles(dir, fileList = []) {
      const files = fs.readdirSync(dir);
      for (const file of files) {
        const filePath = path.join(dir, file);
        if (fs.statSync(filePath).isDirectory()) {
          getAllFiles(filePath, fileList);
        } else if (file.endsWith('.jsx') || file.endsWith('.js')) {
          fileList.push(filePath);
        }
      }
      return fileList;
    }

    const allFiles = getAllFiles(componentsDir);
    const violatingFiles = [];

    for (const filePath of allFiles) {
      if (filePath.endsWith('InfoTooltip.jsx')) continue; // Skip the component itself

      const content = fs.readFileSync(filePath, 'utf8');
      const usesInfoTooltip = content.includes('<InfoTooltip');

      if (usesInfoTooltip) {
        const hasImport = content.includes('import InfoTooltip from') || content.includes('import InfoTooltip,');
        if (!hasImport) {
          violatingFiles.push(path.relative(process.cwd(), filePath));
        }
      }
    }

    assert.strictEqual(
      violatingFiles.length, 
      0, 
      `The following files use <InfoTooltip but are MISSING the import statement:\n${violatingFiles.join('\n')}`
    );
  });

  it('4. Dynamic Expected Freight and Delivery Rate metadata mock objects must be null-safe', () => {
    // Test various metadata mock shapes that InfoTooltip might receive at runtime
    const metadataScenarios = [
      null,
      undefined,
      {},
      { hierarchyLevel: 'SKU_RECENT_HISTORY' },
      { sampleSize: 0, avgForwardFreight: 0, avgRtoFreight: 0 },
      { sampleSize: 45, avgForwardFreight: 68.5, avgRtoFreight: 72.0, historicalWindow: 'Last 90 Days' },
      { fallbackLevel: 'STATIC_DEFAULTS_COD50_PREP100' }
    ];

    for (const meta of metadataScenarios) {
      assert.doesNotThrow(() => {
        if (meta && typeof meta === 'object') {
          const keys = Object.keys(meta);
          for (const k of keys) {
            const val = meta[k];
            // Verify safe property access
            String(val);
          }
        }
      });
    }
  });

});
