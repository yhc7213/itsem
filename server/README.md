# 잇셈 순위 서버

온라인 순위를 맡는 작은 서버입니다. Cloudflare Workers(서버 코드)와 D1(데이터베이스)에 올리도록 만들었습니다.

## 하는 일

- 게임이 끝나면 브라우저가 **판의 시작 값과 둔 수 전체**를 보냅니다. 점수는 보내지 않습니다.
- 서버는 게임과 똑같은 규칙 코드(`../js/core.js`)로 그 판을 처음부터 다시 두어, 나온 점수를 기록합니다. 규칙에 맞지 않는 수가 하나라도 있으면 거부합니다.
- 순위표는 세 가지입니다.

  | 순위표 | 기준 | 오르는 조건 |
  |---|---|---|
  | 오늘의 퍼즐 | 그날 최고 점수 | 그날의 판을 끝내면 |
  | 끝없이 | 최고 점수 | 아이템과 이어하기 없이 끝낸 판만 |
  | 스테이지 | 모은 별의 합 (같으면 먼저 모은 사람) | 단계를 깨면 |

- 저장하는 것: 기기마다 무작위로 만든 번호, 그 기기만 아는 비밀 값의 해시, 설정에 적은 이름, 기록. 이메일이나 기기 정보는 받지 않습니다.

## 파일

| 파일 | 내용 |
|---|---|
| `worker.js` | 서버 본체 |
| `schema.sql` | 데이터베이스 표 |
| `wrangler.toml` | Cloudflare 설정 |
| `dev.mjs` | 이 PC에서 서버를 띄우는 프로그램 (Cloudflare 계정 없이 동작) |
| `d1-local.mjs` | `dev.mjs`와 테스트가 쓰는, D1을 흉내 낸 로컬 데이터베이스 |

## 이 PC에서 돌려 보기

1. 서버를 띄웁니다.

   ```powershell
   node server/dev.mjs
   ```

2. 게임을 로컬 주소로 열 때 뒤에 `?api=http://localhost:8787`을 붙입니다. 예: `http://localhost:5173/?api=http://localhost:8787`
   - 한 번 붙이면 그 브라우저에 기억됩니다. `?api=off`로 지웁니다.
   - 이 방법은 localhost에서 연 페이지에서만 통합니다. 공개 주소에서는 `js/online.js`에 적힌 주소만 씁니다.

3. 테스트는 서버를 띄우지 않아도 됩니다.

   ```powershell
   node --test tests/server.test.mjs
   ```

## Cloudflare에 올리기

**2026-12-24에 올렸습니다.** 주소는 `https://itsem-rank.yhc7213.workers.dev`이고, 데이터베이스 이름은 `itsem`입니다. 서버 코드를 고친 뒤에는 5번(`npx wrangler deploy`)만 다시 하면 됩니다. 아래는 처음부터 다시 올릴 때의 순서입니다.

Cloudflare 계정이 필요합니다(무료 요금제로 시작할 수 있습니다). 계정 만들기와 로그인 승인은 직접 하셔야 합니다.

1. `server` 폴더로 이동합니다.

   ```powershell
   cd server
   ```

2. Cloudflare에 로그인합니다. 브라우저가 열리면 승인합니다.

   ```powershell
   npx wrangler login
   ```

3. 데이터베이스를 만듭니다. 출력에 나오는 `database_id` 값을 `wrangler.toml`의 `database_id`에 붙여 넣습니다.

   ```powershell
   npx wrangler d1 create itsem
   ```

4. 표를 만듭니다.

   ```powershell
   npx wrangler d1 execute itsem --remote --file=schema.sql
   ```

5. 서버를 올립니다. 끝나면 `https://itsem-rank.<계정 이름>.workers.dev` 같은 주소가 나옵니다.

   ```powershell
   npx wrangler deploy
   ```

6. 그 주소를 브라우저로 열어 `{"ok":true,"game":"itsem","rules":3}`이 보이면 서버는 준비된 것입니다.

7. `js/online.js`의 `API`에 그 주소를 적고 커밋·푸시합니다. 이때부터 게임 홈 화면에 "순위"가 나타납니다.

   ```js
   export const API = 'https://itsem-rank.<계정 이름>.workers.dev';
   ```

게임을 다른 주소에서도 서비스하게 되면 `wrangler.toml`의 `ORIGINS`에 그 주소를 쉼표로 이어 적고 다시 올립니다.

## 운영하면서 알아둘 것

- **규칙을 바꾸면 서버도 다시 올립니다.** 숫자가 나오는 방식이나 점수 계산처럼 판의 흐름이 달라지는 변경을 하면 `js/core.js`의 `RULES_VERSION`을 올리고, 사이트를 푸시할 때 `npx wrangler deploy`도 같이 합니다. 버전이 서로 다르면 서버는 기록을 받지 않고(응답 409), 게임은 순위 표시 없이 그대로 진행됩니다.
- **이름에는 걸러내는 장치가 없습니다.** 8자까지, 꺾쇠와 제어 문자만 지웁니다. 문제가 되는 이름은 직접 지울 수 있습니다.

  ```powershell
  npx wrangler d1 execute itsem --remote --command "UPDATE players SET name = '' WHERE name = '지울 이름'"
  ```

- **오늘의 퍼즐 순위표**는 14일이 지나면 지워집니다. 날짜는 플레이어 기기의 날짜를 따르고, 서버 시각 기준으로 하루 앞뒤까지만 받습니다.
- **한 기기는 1.5초에 한 번만** 기록을 보낼 수 있습니다. 연결이 끊겼거나 거절된 기록은 기기에 8개까지 보관했다가 다음에 게임을 열 때 다시 보냅니다.
- **봇은 막지 못합니다.** 서버는 "규칙에 맞게 둔 판인가"만 확인합니다. 프로그램이 대신 둔 판도 규칙에는 맞으므로 걸러지지 않습니다.
- **무료 요금제 한도**(하루 요청 수, 요청 하나가 쓸 수 있는 계산 시간, 데이터베이스 읽기·쓰기 수)는 가입할 때 Cloudflare 안내에서 확인하세요. 판 하나를 다시 두는 데 이 PC에서는 1ms 안팎이 걸렸습니다. 실제 서버에서도 107수짜리 판(57,335점)을 받아들이는 것을 확인했습니다. 그보다 훨씬 긴 판이 한도에 걸리는지는 확인하지 못했습니다.
- 플레이 스토어에 올릴 때는 개인정보처리방침에 위 "저장하는 것"을 적어야 합니다.
