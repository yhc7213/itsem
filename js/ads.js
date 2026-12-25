// ads.js — one place where ads plug in.
// The game asks two things: "show a rewarded ad, did the player finish it?" and
// "show an ad between games". Which network answers is decided here and nowhere else.
//
// - ADSENSE_CLIENT empty (now): no network. Every ad button stays hidden and nothing comes up between games.
// - ADSENSE_CLIENT set: Google's H5 Games Ads (the Ad Placement API) is loaded and used.
// - ?ads=test: a labelled stand-in card instead of ads, to try the reward flows. ?ads=off turns it off.
//   Once a real network is set, the stand-in only works on a local address.
// - The store app (app/) sets window.ItsemNative before the game starts; its network (AdMob) is used instead.

// The publisher id from AdSense, 'ca-pub-' followed by 16 digits.
export const ADSENSE_CLIENT = '';

const KEY = 'itsem.adtest';
const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const WAIT_MS = 6000; // how long to wait for the network before giving up on one request

// ---------- the stand-in ----------

// A plain card that counts down. It is not an ad and earns nothing.
// Resolves 'viewed' when the count ran out, 'dismissed' when it was closed early.
export function standIn({ title, text, seconds, skip = '건너뛰기', done = '보상을 받았어요', ok = null }) {
  return new Promise((resolve) => {
    const box = document.getElementById('ad-test');
    if (!box) { resolve('none'); return; }
    const count = document.getElementById('ad-test-count');
    const close = document.getElementById('ad-test-close');
    const yes = document.getElementById('ad-test-ok');
    document.getElementById('ad-test-title').textContent = title;
    document.getElementById('ad-test-text').textContent = text;
    let left = seconds;
    let timer = 0;
    const paint = () => { count.textContent = left > 0 ? `${left}초 남았어요` : done; };
    const end = (result) => {
      clearInterval(timer);
      close.onclick = null;
      yes.onclick = null;
      box.classList.remove('on');
      resolve(result);
    };
    if (ok) { // a question with two answers instead of a countdown
      count.textContent = '';
      yes.hidden = false;
      yes.textContent = ok;
      yes.onclick = () => end('viewed');
      close.textContent = '취소';
      close.onclick = () => end('dismissed');
    } else {
      yes.hidden = true;
      close.textContent = skip;
      close.onclick = () => end(left <= 0 ? 'viewed' : 'dismissed');
      timer = setInterval(() => {
        left -= 1;
        paint();
        if (left <= 0) { clearInterval(timer); close.textContent = '닫기'; }
      }, 1000);
      paint();
    }
    box.classList.add('on');
  });
}

function testProvider() {
  return {
    name: 'test',
    rewarded: () => standIn({
      title: '광고가 나올 자리',
      text: '보상을 주는 광고가 여기에 나옵니다. 지금은 시험용 화면이고 실제 광고가 아닙니다.',
      seconds: 3,
    }),
    between: () => standIn({
      title: '판 사이 광고가 나올 자리',
      text: '판을 몇 번 끝내면 다음 판으로 넘어가기 전에 광고가 한 번 나옵니다. 지금은 시험용 화면입니다.',
      seconds: 2,
      skip: '닫기',
      done: '이제 닫을 수 있어요',
    }).then(() => 'viewed'),
    sound() {},
  };
}

// ---------- Google H5 Games Ads (Ad Placement API) ----------
// https://developers.google.com/ad-placement — adBreak() and adConfig() are both a push onto window.adsbygoogle.

function adsenseProvider(client, sound) {
  window.adsbygoogle = window.adsbygoogle || [];
  const push = (o) => window.adsbygoogle.push(o);
  const tag = document.createElement('script');
  tag.async = true;
  tag.crossOrigin = 'anonymous';
  tag.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(client)}`;
  tag.setAttribute('data-ad-frequency-hint', '120s');
  if (LOCAL) tag.setAttribute('data-adbreak-test', 'on'); // test ads while developing
  document.head.appendChild(tag);
  push({ preloadAdBreaks: 'on', sound: sound ? 'on' : 'off' });

  // One request. If the library never answers (blocked, offline), it counts as "no ad" after WAIT_MS.
  const ask = (build) => new Promise((resolve) => {
    let over = false;
    const end = (result) => { if (over) return; over = true; clearTimeout(timer); resolve(result); };
    const timer = setTimeout(() => end('none'), WAIT_MS);
    push(build({ hold: () => clearTimeout(timer), live: () => !over, end }));
  });

  return {
    name: 'adsense',
    rewarded(name) {
      return ask(({ hold, live, end }) => {
        let seen = 'none';
        return {
          type: 'reward',
          name,
          beforeAd: hold,
          // the player already pressed our button, so the ad starts at once; a late answer is dropped
          beforeReward: (show) => { if (!live()) return; hold(); show(); },
          adDismissed: () => { seen = 'dismissed'; },
          adViewed: () => { seen = 'viewed'; },
          adBreakDone: () => end(seen),
        };
      });
    },
    between(name) {
      return ask(({ hold, end }) => ({
        type: 'next',
        name,
        beforeAd: hold,
        adBreakDone: (info) => end(info && info.breakStatus === 'viewed' ? 'viewed' : 'none'),
      }));
    },
    sound(on) { push({ sound: on ? 'on' : 'off' }); },
  };
}

// ---------- what the game talks to ----------

export const Ads = {
  provider: null,
  busy: false,
  last: 'none', // how the latest rewarded ad ended: 'viewed', 'dismissed' or 'none' (nothing to show)
  lastAt: 0,    // when any ad last ended
  hooks: { before() {}, after() {} }, // the game goes quiet while an ad is up

  init({ sound = true } = {}) {
    const native = typeof window !== 'undefined' && window.ItsemNative;
    if (native && native.ads) { this.provider = native.ads({ sound }); return; }
    let flag = null;
    try {
      const q = new URLSearchParams(location.search).get('ads');
      if (q === 'test') localStorage.setItem(KEY, '1');
      if (q === 'off') localStorage.removeItem(KEY);
      flag = localStorage.getItem(KEY);
    } catch { /* storage unavailable */ }
    if (flag === '1' && (LOCAL || !ADSENSE_CLIENT)) this.provider = testProvider();
    else if (ADSENSE_CLIENT) this.provider = adsenseProvider(ADSENSE_CLIENT, sound);
  },

  // Another network registers itself here: { name, rewarded(name), between(name), sound(on) },
  // where both calls resolve 'viewed', 'dismissed' or 'none'.
  use(provider) { this.provider = provider; },

  get ready() { return !!this.provider; },
  get test() { return !!this.provider && this.provider.name === 'test'; },

  sound(on) { if (this.provider && this.provider.sound) this.provider.sound(on); },

  async run(kind, placement) {
    if (!this.provider || this.busy || !this.provider[kind]) return 'none';
    this.busy = true;
    this.hooks.before();
    let result = 'none';
    try { result = (await this.provider[kind](placement)) || 'none'; } catch { result = 'none'; }
    this.hooks.after();
    this.busy = false;
    if (result !== 'none') this.lastAt = Date.now();
    return result;
  },

  // Resolves true only when the player watched to the end.
  async rewarded(placement) {
    this.last = await this.run('rewarded', placement);
    return this.last === 'viewed';
  },

  // The ad between games. Resolves true when one was shown.
  async between(placement) {
    return (await this.run('between', placement)) === 'viewed';
  },
};
