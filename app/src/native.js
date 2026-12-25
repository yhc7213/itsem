// Bundled into www/native.js and loaded before the game. It tells the game it is running inside
// the store app and hands it the AdMob provider. The web game never loads this file.
import { Capacitor } from '@capacitor/core';
import { AdMob } from '@capacitor-community/admob';
import { ADMOB, DEMO, HOME } from './config.mjs';
import { admobProvider } from './provider.mjs';

if (Capacitor.isNativePlatform()) {
  const live = !!(ADMOB.rewarded && ADMOB.between);
  window.ItsemNative = {
    home: HOME,
    ads({ sound }) {
      const provider = admobProvider(AdMob, { units: live ? ADMOB : DEMO, testing: !live, sound });
      provider.start().catch(() => {});
      return provider;
    },
  };
}
