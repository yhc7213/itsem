// ads.js — one place where rewarded ads plug in.
// The game only ever asks "is a rewarded ad available?" and "show one, did the player finish it?".
// No ad network is connected yet, so by default nothing is available and every ad button stays hidden.
// Opening the game with ?ads=test turns on a stand-in that shows a labelled placeholder instead of an ad,
// which is how the reward flows are tried out. ?ads=off turns it back off.

const KEY = 'itsem.adtest';

// The stand-in: a plain card that counts down. It is not an ad and earns nothing.
function testProvider() {
  return {
    name: 'test',
    rewarded() {
      return new Promise((resolve) => {
        const box = document.getElementById('ad-test');
        const count = document.getElementById('ad-test-count');
        const close = document.getElementById('ad-test-close');
        if (!box) { resolve(false); return; }
        let left = 3;
        const paint = () => { count.textContent = left > 0 ? `${left}초 뒤에 보상을 받아요` : '보상을 받았어요'; };
        const done = (ok) => {
          clearInterval(timer);
          close.onclick = null;
          box.classList.remove('on');
          resolve(ok);
        };
        const timer = setInterval(() => {
          left -= 1;
          paint();
          if (left <= 0) { clearInterval(timer); close.textContent = '닫기'; }
        }, 1000);
        close.textContent = '건너뛰기';
        close.onclick = () => done(left <= 0);
        paint();
        box.classList.add('on');
      });
    },
  };
}

export const Ads = {
  provider: null,

  init() {
    let flag = null;
    try {
      const q = new URLSearchParams(location.search).get('ads');
      if (q === 'test') localStorage.setItem(KEY, '1');
      if (q === 'off') localStorage.removeItem(KEY);
      flag = localStorage.getItem(KEY);
    } catch { /* storage unavailable */ }
    if (flag === '1') this.provider = testProvider();
  },

  // A real network (AdSense for games on the web, AdMob in the store app) registers itself here.
  use(provider) { this.provider = provider; },

  get ready() { return !!this.provider; },
  get test() { return !!this.provider && this.provider.name === 'test'; },

  // Resolves true only when the player watched to the end.
  async rewarded(placement) {
    if (!this.provider) return false;
    try { return !!(await this.provider.rewarded(placement)); } catch { return false; }
  },
};
