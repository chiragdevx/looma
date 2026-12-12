import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const recovery = index.match(/<script id="looma-startup-recovery">([\s\S]+?)<\/script>/)[1];
const origin = 'https://looma.example';

function runRecovery(path, { mounted = false, scriptOrigin = origin } = {}) {
  const location = new URL(path, origin);
  const reloads = [];
  location.replace = href => reloads.push(new URL(href));
  const button = {};
  const fallback = { hidden: true, querySelector: () => button };
  const root = { firstElementChild: mounted ? {} : null };
  const listeners = new Map();
  const window = { location, addEventListener: (event, callback) => listeners.set(event, callback) };
  const document = { readyState: 'complete', getElementById: id => id === 'root' ? root : fallback };
  runInNewContext(recovery, { window, document, URL, Date });
  listeners.get('error')({ target: { matches: () => true, src: `${scriptOrigin}/assets/index.js` } });
  return { reloads, button, fallback };
}

test('a missing startup bundle retries once on the same page with fresh HTML', () => {
  const { reloads, fallback } = runRecovery('/connections?includeToday=true#store');
  assert.equal(reloads.length, 1);
  assert.equal(reloads[0].origin, origin);
  assert.equal(reloads[0].pathname, '/connections');
  assert.equal(reloads[0].searchParams.get('includeToday'), 'true');
  assert.ok(reloads[0].searchParams.has('_loomaReload'));
  assert.equal(reloads[0].hash, '#store');
  assert.equal(fallback.hidden, true);
});

test('a repeated failure reveals manual retry without an automatic reload loop', () => {
  const { reloads, fallback, button } = runRecovery('/connections?_loomaReload=1');
  assert.equal(reloads.length, 0);
  assert.equal(fallback.hidden, false);
  button.onclick();
  assert.equal(reloads.length, 1);
  assert.notEqual(reloads[0].searchParams.get('_loomaReload'), '1');
});

test('a separate service or a mounted app cannot trigger startup recovery', () => {
  assert.equal(runRecovery('/connections', { mounted: true }).reloads.length, 0);
  assert.equal(runRecovery('/connections', { scriptOrigin: 'https://other.example' }).reloads.length, 0);
});
