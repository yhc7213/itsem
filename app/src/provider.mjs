// The AdMob side of the game's ad adapter (js/ads.js). It answers the same two questions as the web
// networks: "show a rewarded ad, did the player finish it?" and "show an ad between games",
// each resolving 'viewed', 'dismissed' or 'none'.
//
// The plugin is passed in, so this file runs under node with a stand-in plugin (tests/provider.test.mjs).

export const EVENTS = {
  reward: {
    showed: 'onRewardedVideoAdShowed',
    failedToShow: 'onRewardedVideoAdFailedToShow',
    dismissed: 'onRewardedVideoAdDismissed',
    rewarded: 'onRewardedVideoAdReward',
  },
  between: {
    showed: 'interstitialAdShowed',
    failedToShow: 'interstitialAdFailedToShow',
    dismissed: 'interstitialAdDismissed',
  },
};

const withTimeout = (promise, ms) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('timeout')), ms);
  promise.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
});

export function admobProvider(AdMob, {
  units,             // { rewarded, between }
  testing = true,    // mark every request as a test
  sound = true,
  loadMs = 6000,     // how long one load may take before the request counts as "no ad"
  settleMs = 600,    // after show() fails, how long to wait for a closing event before giving up
  maxMs = 180000,    // an ad that never reports closing is given up on after this long
} = {}) {
  let ready = null;                             // the start-up promise: consent, then initialize
  const loaded = { rewarded: null, between: null }; // a load in flight or finished, per kind

  async function start() {
    try {
      // The consent message (needed in Europe and some US states) comes from AdMob's own settings.
      const info = await AdMob.requestConsentInfo();
      if (info && info.isConsentFormAvailable && info.status === 'REQUIRED') await AdMob.showConsentForm();
    } catch { /* no consent message set up, or offline: carry on */ }
    await AdMob.initialize({ initializeForTesting: testing });
    try { await AdMob.setApplicationMuted({ muted: !sound }); } catch { /* older plugin */ }
    load('rewarded');
    load('between');
  }

  function load(kind) {
    const opts = { adId: units[kind], isTesting: testing };
    const p = (kind === 'rewarded' ? AdMob.prepareRewardVideoAd(opts) : AdMob.prepareInterstitial(opts))
      .then(() => true, () => false);
    loaded[kind] = p;
    return p;
  }

  // Shows one ad. `result(state)` turns what happened into the answer once the ad has closed.
  async function show(kind, names, call, result) {
    try { await ready; } catch { return 'none'; }
    let ok = false;
    try { ok = await withTimeout(loaded[kind] || load(kind), loadMs); } catch { ok = false; }
    if (!ok) { load(kind); return 'none'; }
    loaded[kind] = null; // an ad can be shown once

    const state = { showed: false, rewarded: false };
    const handles = [];
    const answer = await new Promise((resolve) => {
      let over = false;
      let end = (v) => { if (!over) { over = true; resolve(v); } };
      const on = (name, fn) => { if (name) handles.push(AdMob.addListener(name, fn)); };
      on(names.showed, () => { state.showed = true; });
      on(names.rewarded, () => { state.rewarded = true; });
      on(names.failedToShow, () => end('none'));
      on(names.dismissed, () => end(result(state)));
      const guard = setTimeout(() => end(result(state)), maxMs);
      const done = end;
      end = (v) => { clearTimeout(guard); done(v); };
      Promise.all(handles).then(() => call()).catch(() => {
        // show() failed. If the ad did come up, its closing event still decides; otherwise give up.
        setTimeout(() => end(state.showed ? result(state) : 'none'), settleMs);
      });
    });
    for (const h of handles) Promise.resolve(h).then((x) => x && x.remove && x.remove()).catch(() => {});
    load(kind); // have the next one waiting
    return answer;
  }

  return {
    name: 'admob',
    start() { if (!ready) ready = start(); return ready; },
    rewarded() {
      this.start();
      return show('rewarded', EVENTS.reward, () => AdMob.showRewardVideoAd(),
        (s) => (s.rewarded ? 'viewed' : 'dismissed'));
    },
    between() {
      this.start();
      return show('between', EVENTS.between, () => AdMob.showInterstitial(), () => 'viewed');
    },
    sound(on) {
      Promise.resolve(ready).then(() => AdMob.setApplicationMuted({ muted: !on })).catch(() => {});
    },
  };
}
