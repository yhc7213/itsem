// The AdMob provider against a stand-in plugin: what the game is told for each way an ad can end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { admobProvider, EVENTS } from '../src/provider.mjs';

// A plugin double. `script` says how each call behaves; `fire(name)` sends an event to the listeners.
function fake(script = {}) {
  const listeners = new Map();
  const calls = [];
  const api = {
    calls,
    fire(name) { for (const fn of [...(listeners.get(name) || [])]) fn({}); },
    count: (name) => (listeners.get(name) || new Set()).size,
    async requestConsentInfo() { calls.push('consentInfo'); if (script.consent) return script.consent; throw new Error('none'); },
    async showConsentForm() { calls.push('consentForm'); return {}; },
    async initialize(o) { calls.push(['initialize', o]); if (script.initFails) throw new Error('init'); },
    async setApplicationMuted(o) { calls.push(['muted', o.muted]); },
    async prepareRewardVideoAd(o) { calls.push(['prepareReward', o]); if (script.noFill) throw new Error('no fill'); if (script.hang) return new Promise(() => {}); return {}; },
    async prepareInterstitial(o) { calls.push(['prepareBetween', o]); if (script.noFill) throw new Error('no fill'); return {}; },
    async showRewardVideoAd() { calls.push('showReward'); return script.showReward ? script.showReward(api) : new Promise(() => {}); },
    async showInterstitial() { calls.push('showBetween'); return script.showBetween ? script.showBetween(api) : undefined; },
    async addListener(name, fn) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
      return { remove: async () => { listeners.get(name).delete(fn); } };
    },
  };
  return api;
}
const UNITS = { rewarded: 'R', between: 'B' };
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const make = (script, extra) => {
  const plugin = fake(script);
  return { plugin, ads: admobProvider(plugin, { units: UNITS, loadMs: 40, settleMs: 10, ...extra }) };
};

test('watching to the end is "viewed"', async () => {
  const { plugin, ads } = make({
    showReward: async (p) => { p.fire(EVENTS.reward.showed); p.fire(EVENTS.reward.rewarded); setTimeout(() => p.fire(EVENTS.reward.dismissed), 5); return { type: 'x', amount: 1 }; },
  });
  assert.equal(await ads.rewarded('continue'), 'viewed');
  await tick();
  assert.equal(plugin.count(EVENTS.reward.dismissed), 0, 'listeners are removed');
  assert.equal(plugin.calls.filter((c) => c[0] === 'prepareReward').length, 2, 'the next ad is loaded');
});

test('closing early is "dismissed", whether show() rejects or never settles', async () => {
  for (const reject of [true, false]) {
    const { ads } = make({
      showReward: (p) => { p.fire(EVENTS.reward.showed); setTimeout(() => p.fire(EVENTS.reward.dismissed), 5); return reject ? Promise.reject(new Error('closed')) : new Promise(() => {}); },
    });
    assert.equal(await ads.rewarded('x'), 'dismissed');
  }
});

test('no ad to show is "none": no fill, a load that hangs, a show that fails', async () => {
  assert.equal(await make({ noFill: true }).ads.rewarded('x'), 'none');
  assert.equal(await make({ hang: true }).ads.rewarded('x'), 'none');
  assert.equal(await make({ showReward: (p) => { p.fire(EVENTS.reward.failedToShow); return Promise.reject(new Error('x')); } }).ads.rewarded('x'), 'none');
  assert.equal(await make({ showReward: () => Promise.reject(new Error('x')) }).ads.rewarded('x'), 'none', 'rejects without any event');
  assert.equal(await make({ initFails: true }).ads.rewarded('x'), 'none');
});

test('an ad that never reports closing is given up on', async () => {
  const { ads } = make({ showReward: (p) => { p.fire(EVENTS.reward.showed); return new Promise(() => {}); } }, { maxMs: 30 });
  assert.equal(await ads.rewarded('x'), 'dismissed');
});

test('the ad between games is "viewed" once closed, "none" without fill', async () => {
  const { ads } = make({ showBetween: async (p) => { p.fire(EVENTS.between.showed); setTimeout(() => p.fire(EVENTS.between.dismissed), 5); } });
  assert.equal(await ads.between('next'), 'viewed');
  assert.equal(await make({ noFill: true }).ads.between('next'), 'none');
});

test('start-up: consent form only when required, test flag and unit ids passed on, sound follows the game', async () => {
  const a = make({ consent: { isConsentFormAvailable: true, status: 'REQUIRED' } }, { sound: false });
  await a.ads.start();
  assert.ok(a.plugin.calls.includes('consentForm'));
  assert.deepEqual(a.plugin.calls.find((c) => c[0] === 'initialize')[1], { initializeForTesting: true });
  assert.deepEqual(a.plugin.calls.find((c) => c[0] === 'muted'), ['muted', true]);
  assert.deepEqual(a.plugin.calls.find((c) => c[0] === 'prepareReward')[1], { adId: 'R', isTesting: true });
  assert.deepEqual(a.plugin.calls.find((c) => c[0] === 'prepareBetween')[1], { adId: 'B', isTesting: true });

  const b = make({ consent: { isConsentFormAvailable: true, status: 'NOT_REQUIRED' } }, { testing: false });
  await b.ads.start();
  assert.ok(!b.plugin.calls.includes('consentForm'));
  assert.deepEqual(b.plugin.calls.find((c) => c[0] === 'prepareReward')[1], { adId: 'R', isTesting: false });
  b.ads.sound(false);
  await tick();
  assert.deepEqual(b.plugin.calls.filter((c) => c[0] === 'muted').pop(), ['muted', true]);
});
