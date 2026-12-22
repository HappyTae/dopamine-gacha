# 🎰 도파민 가챠 — 웹 버전 (dopamine-gacha)

「도파민 가챠」를 브라우저에서 바로 즐기고, 이메일 로그인으로 세이브를 클라우드에 자동 보관하는 웹 버전입니다.

- 주소: https://happytae.github.io/dopamine-gacha/
- 저장: 브라우저(localStorage) + 로그인 시 Supabase `gacha_saves` 테이블에 자동 저장
- 백업 파일: ⚙️ 환경설정 → ☁️ 클라우드 세이브 → `세이브 파일 내보내기(.json)` / `불러오기(.json)`

## 파일 구성

| 파일 | 역할 |
| --- | --- |
| `index.html` | 페이지와 환경설정 모달(☁️ 클라우드 세이브 섹션 포함) |
| `data.js` · `engine.js` · `ui.js` · `styles.css` | 게임 본체 (피클 미니앱과 같은 코드) |
| `cloud.js` · `cloud.css` | 로그인·자동 저장·불러오기·세이브 파일 백업/복원 |
| `supabase-setup.sql` | Supabase SQL Editor에 한 번 실행하는 표·권한·정책 설정 (`gacha_saves`) |
| `supabase-backups.sql` | (선택) 서버 세이브 스냅샷 백업 표 `gacha_save_backups` 설정 — 실행 전에도 게임은 그대로 동작 |
| `*.mp3` | 배경음악 20곡 · 효과음 6종 × 3타입(18개) |

## 처음 한 번만 하면 되는 Supabase 설정

1. Supabase 대시보드 → **SQL Editor** → New query
2. `supabase-setup.sql` 내용을 붙여 넣고 **Run**
3. (선택) 서버 백업 기록까지 쓰려면 `supabase-backups.sql` 내용도 같은 방법으로 한 번 **Run**
4. (선택) 회원가입 뒤 이메일 인증 메일을 받지 않고 바로 쓰고 싶으면
   **Authentication → Providers → Email → Confirm email** 을 끄세요.
5. (보안) 공개 페이지에는 **Publishable key**만 씁니다.
   Supabase 대시보드의 **Secret key**는 비밀번호 같은 값이라 코드·파일 어디에도 넣으면 안 됩니다.

## 세이브 백업 파일 형식 (`gacha-save-backup` v1)

```json
{
  "app": "dopamine-gacha",
  "kind": "gacha-save-backup",
  "version": 1,
  "exportedAt": "2026-12-19T04:20:00.000Z",
  "count": 16,
  "values": { "ng_state_v5": "…", "ng_owned_v5": "…" }
}
```

- `values`에는 게임이 `localStorage`에 저장하는 `ng_*` 키 전부가 글자 그대로 들어갑니다.
- 미니앱의 `mini-app state get` 결과(`data.values`)나 평면 `ng_*` 맵도 같은 불러오기로 읽힙니다.
- 로그인 토큰 등 클라우드 전용 값(`dg_cloud_*`)은 백업 파일에 담기지 않습니다.
