# 잇셈 앱 (안드로이드)

웹 게임(저장소 루트)을 Capacitor로 감싼 스토어용 앱입니다. 게임 코드는 그대로 쓰고, 광고만 애드몹으로 바꿔 끼웁니다.

## 구성

| 파일 | 하는 일 |
|---|---|
| `build.mjs` | 루트의 게임 파일을 `www/`로 복사하고 `src/native.js`를 `www/native.js`로 묶습니다. `sw.js`는 넣지 않습니다. |
| `src/config.mjs` | 애드몹 광고 단위 ID 두 개와 공유 링크가 가리킬 웹 주소. **광고 설정은 여기와 `strings.xml` 두 곳뿐입니다.** |
| `src/provider.mjs` | 게임의 광고 연결부(`js/ads.js`)가 쓰는 애드몹 제공자. 보상형·판 사이 광고가 `viewed`/`dismissed`/`none` 중 무엇으로 끝났는지 알려 줍니다. |
| `src/native.js` | 앱 안에서만 `window.ItsemNative`를 만들어 게임에 애드몹 제공자를 넘깁니다. |
| `tests/provider.test.mjs` | 가짜 플러그인으로 제공자를 시험합니다. |
| `make-assets.py` | 게임 아이콘으로 앱 아이콘과 시작 화면을 그립니다(Pillow 필요). |
| `android/` | Capacitor가 만든 안드로이드 프로젝트. 패키지 이름 `io.github.yhc7213.itsem`, 세로 고정. |

## 지금 상태

- 광고 단위 ID가 비어 있어 **구글의 공개 시험용 광고 단위**를 쓰고, 모든 요청에 시험 표시가 붙습니다. 수익이 나지 않습니다.
- `android/app/src/main/res/values/strings.xml`의 `admob_app_id`도 구글의 시험용 앱 ID입니다.
- 앱 안 결제(구글 플레이 결제)는 연결하지 않았습니다. 그래서 앱에서는 유료 상품 칸이 보이지 않습니다.
- 순위 서버는 앱의 주소(`https://localhost`)를 허용 목록에 넣어야 앱에서 순위가 됩니다(`server/wrangler.toml`의 `ORIGINS`, 다시 배포 필요).

## 빌드

필요한 것: Node 24 이상, JDK, Android SDK(플랫폼 API 37). Capacitor 9 문서는 Android Studio 2026.1.4 이상을 요구합니다.

이 PC에는 Android Studio를 설치했고(2026-12-25), 그 안의 Java를 씁니다. 빌드 전에 두 값을 잡아 줍니다.

```
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
```

```
npm install
npm test
npm run sync
cd android
./gradlew.bat assembleDebug
```

만들어진 파일은 `android/app/build/outputs/apk/debug/app-debug.apk`입니다. 게임 파일을 고친 뒤에는 `npm run sync`를 다시 실행합니다.

## 실제 광고로 바꾸기

1. 애드몹에서 앱을 등록하고 보상형·전면 광고 단위를 하나씩 만듭니다.
2. `src/config.mjs`의 `ADMOB.rewarded`, `ADMOB.between`에 광고 단위 ID를 넣습니다. 둘 다 채워야 시험 표시가 꺼집니다.
3. `strings.xml`의 `admob_app_id`를 애드몹 앱 ID(`ca-app-pub-…~…`)로 바꿉니다.
4. 루트의 `privacy.html`에 광고(구글 애드몹, 광고 ID) 내용을 넣습니다. 플레이 스토어 등록에도 이 주소가 필요합니다.
5. 유럽 등에서 필요한 동의 메시지는 애드몹의 "개인 정보 보호 및 메시지"에서 만듭니다. 앱은 필요할 때만 그 메시지를 띄웁니다.
6. `npm run sync` 후 서명한 AAB를 만들어 올립니다. 자기 광고는 누르지 않습니다. 개발 기기는 애드몹에 시험 기기로 등록합니다.
