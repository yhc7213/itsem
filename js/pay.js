// pay.js — one place where real-money purchases plug in.
// The game asks "what does this cost?", "buy this", and "what does this account already own?".
// No store is connected yet, so the paid section of the shop stays hidden.
//
// A store registers itself with Pay.use({ name, price(id), buy(id), owned() }):
//   price(id)  the price as the store words it ('₩1,100'), or '' to use the planned price
//   buy(id)    resolves { order } once the money has really been taken, or null when it was cancelled.
//              `order` is the store's own id for the purchase.
//   owned()    resolves the ids of the keep-forever products this account has bought
//
// ?pay=test on a local address turns on a stand-in that asks "count this as bought?" and takes no money.
// It never works on the public address. ?pay=off turns it off.

import { standIn } from './ads.js';

const KEY = 'itsem.paytest';
const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

function testProvider() {
  const owned = new Set();
  return {
    name: 'test',
    price: () => '',
    async buy(id) {
      const answer = await standIn({
        title: '결제 화면이 나올 자리',
        text: '실제 결제가 아닙니다. 돈이 나가지 않아요. 산 것으로 치고 흐름만 확인합니다.',
        seconds: 0,
        ok: '산 것으로 하기',
      });
      if (answer !== 'viewed') return null;
      owned.add(id);
      return { order: `test-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}` };
    },
    async owned() { return [...owned]; },
  };
}

export const Pay = {
  provider: null,
  busy: false,

  init() {
    if (!LOCAL) return;
    let flag = null;
    try {
      const q = new URLSearchParams(location.search).get('pay');
      if (q === 'test') localStorage.setItem(KEY, '1');
      if (q === 'off') localStorage.removeItem(KEY);
      flag = localStorage.getItem(KEY);
    } catch { /* storage unavailable */ }
    if (flag === '1') this.provider = testProvider();
  },

  use(provider) { this.provider = provider; },

  get ready() { return !!this.provider; },
  get test() { return !!this.provider && this.provider.name === 'test'; },

  price(id) {
    try { return (this.provider && this.provider.price(id)) || ''; } catch { return ''; }
  },

  async buy(id) {
    if (!this.provider || this.busy) return null;
    this.busy = true;
    let res = null;
    try { res = await this.provider.buy(id); } catch { res = null; }
    this.busy = false;
    return res && typeof res.order === 'string' && res.order ? res : null;
  },

  async owned() {
    if (!this.provider) return [];
    try { return (await this.provider.owned()) || []; } catch { return []; }
  },
};
