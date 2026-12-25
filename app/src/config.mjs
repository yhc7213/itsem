// The app's ad settings, all in one place.
//
// Empty unit ids (now): Google's public demo units are used and every request is marked as a test,
// so nothing here can earn money or break AdMob's rules while the app is being built.
// To go live: put the two unit ids from AdMob here, and the AdMob app id in
// android/app/src/main/res/values/strings.xml (admob_app_id).
export const ADMOB = {
  rewarded: '', // 'ca-app-pub-XXXXXXXXXXXXXXXX/NNNNNNNNNN'
  between: '',  // the interstitial shown between games
};

// Google's demo units for Android (https://developers.google.com/admob/android/test-ads).
export const DEMO = {
  rewarded: 'ca-app-pub-3940256099942544/5224354917',
  between: 'ca-app-pub-3940256099942544/1033173712',
};

// Where links made inside the app (challenges, sharing) point.
export const HOME = 'https://yhc7213.github.io/itsem/';
