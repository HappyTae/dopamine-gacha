/* ============================================================
   ui.js — 화면 렌더링 · 모달 · 이벤트 · 오디오/이펙트
   ------------------------------------------------------------
   · render/update 함수(DOM 그리기), 모달·탭·필터·피커,
   · BGM 20곡·효과음 6종×3타입과 환경설정 버튼, 파티클·토스트, 부팅 시퀀스.
   ============================================================ */

/* ================= 🛡️ 전역 오류 안내 (2026-12-20) =================
   진짜 런타임 JS 오류일 때만 30초에 한 번 토스트로 알린다.
   외부 스크립트·네트워크 실패·ResizeObserver 경고처럼 사소한 것은 무시하고,
   게임 세이브 데이터(localStorage 의 ng_*)는 절대 건드리지 않는다. */
(function installGlobalErrorGuard() {
  const ERROR_COOLDOWN_MS = 30000;
  const ERROR_TOAST_MSG = '일시적 오류가 발생했어요. 진행이 멈추면 새로고침해 주세요.';
  let lastErrorToastAt = 0;

  function isExternalScript(source) {
    if (!source) return false;
    try {
      const u = new URL(source, location.href);
      return u.origin !== location.origin;
    } catch (e) { return false; }
  }

  function showErrorToast() {
    const now = Date.now();
    if (now - lastErrorToastAt < ERROR_COOLDOWN_MS) return;
    lastErrorToastAt = now;
    try {
      if (typeof toast === 'function') { toast(ERROR_TOAST_MSG); return; }
    } catch (e) {}
    try {
      const box = document.getElementById('toast');
      if (box) {
        box.textContent = ERROR_TOAST_MSG;
        box.classList.add('show');
        setTimeout(function () { box.classList.remove('show'); }, 2500);
      } else if (window.console && console.warn) {
        console.warn(ERROR_TOAST_MSG);
      }
    } catch (e) {}
  }

  window.addEventListener('error', function (ev) {
    if (!ev || (ev.target && ev.target !== window)) return;   /* 이미지·스크립트 로드 실패는 무시 */
    const message = String(ev.message || '');
    if (!message) return;
    if (/ResizeObserver/i.test(message)) return;
    if (/^Script error\.?$/i.test(message)) return;           /* 교차 출처 스크립트 */
    if (isExternalScript(ev.filename)) return;                /* 외부 CDN 등 */
    if (/Failed to fetch|NetworkError|Load failed|Network request failed/i.test(message)) return;
    showErrorToast();
  });

  window.addEventListener('unhandledrejection', function (ev) {
    const reason = ev ? ev.reason : null;
    const name = String((reason && reason.name) || '');
    const message = String((reason && reason.message) || reason || '');
    if (name === 'AbortError' || /AbortError/i.test(message)) return;
    if (/ResizeObserver/i.test(message)) return;
    if (/Failed to fetch|NetworkError|Load failed|Network request failed/i.test(message)) return;
    if (/^Script error\.?$/i.test(message)) return;
    showErrorToast();
  });
})();

/* ================= 화면 상태 — 탭 · 필터 · 잠금 플래그 ================= */

let activeFilter = 0;
let ownedFilter = 'all';
let colSubTab = 'cards';             /* 도감 서브탭: cards | relics */
let gachaSubTab = 'all';             /* 가챠 서브탭: all | card | stat | relic | slot (저장 안 함) */
let relicOwnFilter = 'all';          /* 유물 도감 보유 필터: all | own | none */
/* 🏺 유물 목록 정렬 (2026-12-15) — 이 화면의 선택만 새 키 ng_relic_sort_v1 에 남긴다.
   게임 저장값(ng_state_v5 · ng_relic_v5 …)은 절대 건드리지 않는다. */
const RELIC_SORT_KEY = 'ng_relic_sort_v1';
const RELIC_SORTS = [
  { key: 'default',   name: '승급 우선', hint: '승급 가능 → 장착 → 보유' },
  { key: 'gradeDesc', name: '등급순',    hint: '높은 등급 → 낮은 등급' },
  { key: 'gradeAsc',  name: '등급역순',  hint: '낮은 등급 → 높은 등급' },
  { key: 'kind',      name: '유형순',    hint: '공격·방어·강화·특수로 묶기' },
  { key: 'level',     name: '레벨순',    hint: '누적 레벨 높은 순' }
];
let relicSort = loadRelicSort();
let relicSortOpen = false;                 /* 정렬 선택 펼침 (저장 안 함) */
let relicDetailOpen = Object.create(null); /* 펼친 유물 id → true (저장 안 함) */
let isPulling = false;
let isStatPulling = false;
let lastRelicPulls = null;
let lastArtifactPull = null;       /* 🏵️ 마지막 아티팩트 뽑기 결과 (engine.executeArtifactPull 이 채운다) */
let lastShopResultsHtml = null;
let lastGachaResultsHtml = null;
let battle = null;
let battleSpeed = 1;
/* 🔁 연속 도전 — 저장하지 않는다(재실행하면 항상 꺼진 상태) */
let battleAuto = false;
let battleAutoTimer = null;      /* 다음 스테이지 예약 — 항상 하나만 */
let battleResultTimer = null;    /* 전투 종료 뒤 결과 처리 예약 — 환생 등으로 판을 정리할 때 함께 취소 */
let pendingBattleResult = null;  /* 다른 탭을 보는 동안 끝난 전투 결과 — 전투 탭으로 돌아오면 결과 창으로 보여 준다 */
let battleAutoStreak = 0;        /* 이번 연속 도전에서 이긴 판 수 */
/* ♻️ 패배 시 재도전 — 화면 설정이라 저장하고, 켜 두면 지더라도 그 스테이지에 계속 도전 */
const RETRY_ON_LOSE_KEY = 'ng_battle_retry_v1';
let battleAutoRetries = 0;       /* 같은 스테이지에 재도전한 횟수 (진행 중에만 쓰는 값) */
let battleRetryOnLose = (function () {
  try { return localStorage.getItem(RETRY_ON_LOSE_KEY) === '1'; } catch (e) { return false; }
})();
let editingSlot = -1;
let pendingOff = 0;              /* 방치 보상 대기분 (수령 확정 전까지 localStorage 에도 보관) */
let pendingOffMs = 0;            /* 대기 보상이 포함한 방치 시간(ms, 최대 24시간 상한) */
let pendingOffAt = 0;            /* 대기 보상이 어느 시각까지의 방치 시간을 반영했는지 */
const OFFLINE_PENDING_KEY = 'ng_offline_pending_v1';   /* 수령 전 방치 보상 안전 보관 키 */
let toastTimer = null;
let jackpotTimer = null;   /* 잭팟 배너 숨김 예약 — 새 배너가 뜰 때 이전 예약을 취소하려고 들고 있는다 */

/* ================= 🎵 오디오 — BGM 20곡 · 효과음 6종 × 3타입 ================= */

/* ============ 사운드/이펙트 ============ */
const audioPref = { bgm: false, sfx: false };
let ecoMode = (function () {
  try { return localStorage.getItem('ng_eco_v1') === '1'; } catch (e) { return false; }
})();
if (ecoMode) document.body.classList.add('eco-mode');

/* ---- 배경음악 : 20곡 중 고른 1곡을 모든 화면에서 반복 ---- */
const BGM_TRACK_KEY = 'ng_bgm_track_v1';

function normalizeBgmTrackId(id) {
  return Object.prototype.hasOwnProperty.call(BGM_TRACK_BY_ID, id) ? id : BGM_DEFAULT_TRACK;
}
function bgmTrackFile(id) {
  const t = BGM_TRACK_BY_ID[normalizeBgmTrackId(id)];
  return t ? t.file : 'bgm.mp3';
}
function bgmTrackLabel(id) {
  const t = BGM_TRACK_BY_ID[normalizeBgmTrackId(id)];
  return t ? t.label : '';
}
let bgmTrackId = (function () {
  try { return normalizeBgmTrackId(localStorage.getItem(BGM_TRACK_KEY)); }
  catch (e) { return BGM_DEFAULT_TRACK; }
})();
/* 지금 bgmAudio 객체에 실제로 물려 있는 파일. src 는 절대 URL 로 풀리므로
   src 끼리 비교하지 않고 이 값(상대 경로)으로 같은 곡인지 판단한다. */
let currentBgmKey = '';
const bgmAudio = new Audio();
bgmAudio.loop = true;
bgmAudio.volume = 0.25;
bgmAudio.preload = 'auto';

/* ---- 효과음 3가지 스타일 — Type 1(기본) · Type 2(레트로 8비트) · Type 3(맑은 글래스·벨) ----
   고른 스타일만 ng_sfx_type_v1 에 저장한다 (세이브 스키마는 건드리지 않는다). */
const SFX_TYPE_KEY = 'ng_sfx_type_v1';
const SFX_TYPE_IDS = ['type1', 'type2', 'type3'];
const SFX_TYPES = {
  type1: {
    tap:  'sfx-tap.mp3',
    pull: 'sfx-pull.mp3',
    rare: 'sfx-rare.mp3',
    coin: 'sfx-coin.mp3',
    hit:  'sfx-hit.mp3',
    lose: 'sfx-lose.mp3'
  },
  type2: {
    tap:  'sfx-t2-tap.mp3',
    pull: 'sfx-t2-pull.mp3',
    rare: 'sfx-t2-rare.mp3',
    coin: 'sfx-t2-coin.mp3',
    hit:  'sfx-t2-hit.mp3',
    lose: 'sfx-t2-lose.mp3'
  },
  type3: {
    tap:  'sfx-t3-tap.mp3',
    pull: 'sfx-t3-pull.mp3',
    rare: 'sfx-t3-rare.mp3',
    coin: 'sfx-t3-coin.mp3',
    hit:  'sfx-t3-hit.mp3',
    lose: 'sfx-t3-lose.mp3'
  }
};
function normalizeSfxTypeId(id) {
  return SFX_TYPE_IDS.indexOf(id) >= 0 ? id : 'type1';
}
let sfxTypeId = (function () {
  try { return normalizeSfxTypeId(localStorage.getItem(SFX_TYPE_KEY)); }
  catch (e) { return 'type1'; }
})();

/* 타입별 풀은 그 타입을 처음 쓸 때 만든다 — 안 고른 타입의 효과음 파일은 받지 않는다 */
const SFX_POOLS = {};
const SFX_IDX = {};
function sfxPoolFor(typeId) {
  const id = normalizeSfxTypeId(typeId);
  if (SFX_POOLS[id]) return SFX_POOLS[id];
  const files = SFX_TYPES[id];
  const pools = {};
  for (const k of Object.keys(files)) {
    const a0 = new Audio(files[k]);
    const a1 = new Audio(files[k]);
    a0.preload = 'auto';
    a1.preload = 'auto';
    a0.volume = 0.45;
    a1.volume = 0.45;
    pools[k] = [a0, a1];
    SFX_IDX[id + ':' + k] = 0;
  }
  SFX_POOLS[id] = pools;
  return pools;
}
function playSfxFromPool(pool, idxKey, key) {
  const arr = pool[key] || pool.tap;
  if (!arr) return;
  const idx = (SFX_IDX[idxKey] || 0) % arr.length;
  SFX_IDX[idxKey] = idx + 1;
  const audio = arr[idx];
  try {
    audio.currentTime = 0;
    const p = audio.play();
    if (p && p.catch) p.catch(function () {});
  } catch (e) {}
}

let lastSfxAt = 0;
function playSfxKey(key) {
  if (!audioPref.sfx) return;
  const now = Date.now();
  if (now - lastSfxAt < 35 && key !== 'rare') return;
  lastSfxAt = now;
  playSfxFromPool(sfxPoolFor(sfxTypeId), sfxTypeId + ':' + key, key);
}

/* 타입을 누르면 효과음이 꺼져 있어도 그 타입 소리를 한 번 들려준다 (미리듣기) */
function previewSfxType(typeId) {
  const id = normalizeSfxTypeId(typeId);
  playSfxFromPool(sfxPoolFor(id), id + ':preview', 'rare');
}

function updateSfxTypeButtons() {
  const seg = document.getElementById('sfxTypeSeg');
  if (!seg || !seg.querySelectorAll) return;
  const btns = seg.querySelectorAll('[data-sfx-type]');
  for (let i = 0; i < btns.length; i++) {
    const btn = btns[i];
    const on = btn.getAttribute('data-sfx-type') === sfxTypeId;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
}

function setSfxType(id) {
  const next = normalizeSfxTypeId(id);
  const changed = next !== sfxTypeId;
  sfxTypeId = next;
  try { localStorage.setItem(SFX_TYPE_KEY, sfxTypeId); } catch (e) {}
  updateSfxTypeButtons();
  previewSfxType(sfxTypeId);   /* 즉시 전환 + 그 타입 소리 1회 미리듣기 */
  return changed;
}

function setSoundHelp(open) {
  const box = document.getElementById('soundHelpPanel');
  const btn = document.getElementById('soundHelpBtn');
  if (box) box.hidden = !open;
  if (btn) {
    btn.classList.toggle('on', !!open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
}

function syncBgmPlayback() {
  /* 꺼져 있거나 화면이 가려져 있으면 파일을 미리 받지 않고 멈추기만 한다 */
  if (!audioPref.bgm || document.visibilityState === 'hidden') {
    try { bgmAudio.pause(); } catch (e) {}
    return;
  }
  /* 고른 1곡만 타므로 탭을 옮겨도 여기서 곡이 바뀌지 않는다 */
  const file = bgmTrackFile(bgmTrackId);
  if (file !== currentBgmKey) {
    currentBgmKey = file;
    try { bgmAudio.pause(); } catch (e) {}
    try {
      bgmAudio.src = file;
      if (bgmAudio.load) bgmAudio.load();
      bgmAudio.currentTime = 0;
    } catch (e) {}
  }
  try {
    const p = bgmAudio.play();
    if (p && p.catch) p.catch(function () {});
  } catch (e) {}
}

function buildBgmTrackList() {
  const box = document.getElementById('bgmTrackList');
  if (!box) return;
  let html = '';
  BGM_GROUPS.forEach(function (g) {
    const tracks = BGM_TRACKS.filter(function (t) { return t.group === g.key; });
    /* 4곱 그룹은 2×2, 6곱 그룹은 3×2 — 둘 다 빈 칸 없이 이쁘게 차도록 */
    const cols = tracks.length <= 4 ? 2 : 3;
    html += '<div class="bgm-group"><div class="bgm-group-label">' + g.label + '</div>' +
      '<div class="bgm-track-grid bgm-cols-' + cols + '">';
    tracks.forEach(function (t) {
      html += '<button type="button" class="bgm-track-btn" data-bgm-track="' + t.id + '" aria-pressed="false">' +
        '<span class="bgm-track-emoji">' + t.emoji + '</span>' +
        '<span class="bgm-track-name">' + t.name + '</span>' +
        '</button>';
    });
    html += '</div></div>';
  });
  box.innerHTML = html;
}

/* 접기/펼치기 : 환경설정을 다시 열면 항상 접힌 상태로 시작 */
function setBgmAccordion(open) {
  const row = document.getElementById('bgmAccordion');
  const head = document.getElementById('bgmAccHead');
  const arrow = document.getElementById('bgmAccArrow');
  if (row) row.classList.toggle('open', !!open);
  if (head) head.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (arrow) arrow.textContent = open ? '▴' : '▾';
}

function updateBgmTrackHeader() {
  const cur = document.getElementById('bgmAccCurrent');
  if (cur) cur.textContent = bgmTrackLabel(bgmTrackId);
}

function updateBgmTrackButtons() {
  const box = document.getElementById('bgmTrackList');
  if (!box || !box.querySelectorAll) return;
  const btns = box.querySelectorAll('[data-bgm-track]');
  for (let i = 0; i < btns.length; i++) {
    const btn = btns[i];
    const on = btn.getAttribute('data-bgm-track') === bgmTrackId;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
}

function setBgmTrack(id) {
  const next = normalizeBgmTrackId(id);
  /* 같은 곡을 다시 누르면 처음부터 다시 틀지 않고 그대로 둔다 */
  if (next === bgmTrackId) return;
  bgmTrackId = next;
  try { localStorage.setItem(BGM_TRACK_KEY, bgmTrackId); } catch (e) {}
  updateBgmTrackButtons();
  updateBgmTrackHeader();
  syncBgmPlayback();   /* BGM 이 켜져 있으면 바로 그 곡으로 교체 */
}

function updateAudioButtons() {
  const b = document.getElementById('bgmToggleBtn');
  const s = document.getElementById('sfxToggleBtn');
  const ec = document.getElementById('ecoToggleBtn');
  if (b) {
    b.classList.toggle('off', !audioPref.bgm);
    b.textContent = audioPref.bgm ? 'ON' : 'OFF';
  }
  if (s) {
    s.classList.toggle('off', !audioPref.sfx);
    s.textContent = audioPref.sfx ? 'ON' : 'OFF';
  }
  if (ec) {
    ec.classList.toggle('off', !ecoMode);
    ec.textContent = ecoMode ? 'ON' : 'OFF';
  }
}

function playTone(freq, dur, type) {
  if (!audioPref.sfx) return;
  dur = dur || 0.08;
  type = type || 'sine';
  let key = 'tap';
  if (dur >= 0.24 && freq >= 780) key = 'rare';
  else if (type === 'sawtooth' && freq <= 260) key = 'lose';
  else if (type === 'square' || type === 'sawtooth') key = 'hit';
  else if (freq >= 750 && dur >= 0.11) key = 'coin';
  else if (freq >= 500 && dur >= 0.10) key = 'pull';
  playSfxKey(key);
}

/* ================= ✨ 이펙트 — 캔버스 파티클 · 토스트 ================= */

const canvas = document.getElementById('fxCanvas');
const ctx = canvas.getContext('2d');
let particles = [];

function resizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

const MAX_PARTICLES = 70;
let flashTimer = 0;

function spawnParticles(colorList, count) {
  if (ecoMode) return;
  count = count || 45;
  const cx = canvas.width / 2;
  const cy = canvas.height * 0.36;
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 2.5 + Math.random() * 9;
    particles.push({
      x: cx,
      y: cy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 2,
      size: 3 + Math.random() * 4,
      color: colorList[Math.floor(Math.random() * colorList.length)],
      life: 1
    });
  }
  if (particles.length > MAX_PARTICLES) {
    particles.splice(0, particles.length - MAX_PARTICLES);
  }
  startParticles();
}

/* 파티클이 있을 때만 프레임을 돈다 — 평상시에는 requestAnimationFrame 을 잡지 않는다 */
let animRaf = 0;
let hadParticles = false;

function animLoop() {
  animRaf = 0;
  if (!particles.length) {
    if (hadParticles) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      hadParticles = false;
    }
    return;
  }
  hadParticles = true;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  particles = particles.filter(function (p) { return p.life > 0.02; });
  for (const p of particles) {
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.22;
    p.life *= 0.94;
    ctx.globalAlpha = p.life;
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, p.size, p.size);
  }
  ctx.globalAlpha = 1;
  animRaf = requestAnimationFrame(animLoop);
}

function startParticles() {
  if (!animRaf) animRaf = requestAnimationFrame(animLoop);
}

function flashScreen() {
  if (ecoMode) return;
  const flash = document.getElementById('flashOverlay');
  if (!flash) return;
  flash.classList.add('active');
  clearTimeout(flashTimer);
  flashTimer = setTimeout(function () { flash.classList.remove('active'); }, 180);
}

function toast(msg) {
  const el = document.getElementById('toast');
  /* 🍗 는 앞뒤 숫자와 떨어져 줄바꿈되지 않도록 줄바꿈 없는 공백(NBSP)으로 붙인다 */
  el.textContent = String(msg)
    .replace(/🍗 ?(?=\d)/g, '🍗\u00A0')
    .replace(/(\d) 🍗/g, '$1\u00A0🍗');
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2000);
}

function renderStatSummary() {
  const body = document.getElementById('statSummaryBody');
  if (!body) return;
  const g = calcEconomy();
  const base = baseGps();
  const cs = collectionStats();
  const totalMineMult = g.perm * g.col * g.prest * g.ach * g.stage;

  const minerText = base.miner
    ? (base.miner.icon + ' ' + base.miner.name + ' (★' + (owned[base.miner.id] || 1) + ')')
    : '기본 채굴';

  const sb = statBonus();
  const rcs = relicCodexStats();
  const amp = achMiningPct();
  const asp = achStatPct();
  const artifactSection = artifactUnlocked() ? artifactSpecSectionHtml() : '';   /* 해금 전에는 섹션 자체가 없음 */
  const curDeck = deckItems();
  const eqRelics = equippedRelicIds()
    .map(function (rid) { return RELIC_BY_ID[rid]; })
    .filter(Boolean);

  const relicChipsHtml = eqRelics.length
    ? eqRelics.map(function (r) {
        return '<span class="spec-relic-chip">' + r.icon + ' ' + r.name + ' ' + relicLvText(r.id) + '</span>';
      }).join('')
    : '<span class="spec-sub" style="font-size:11px;color:var(--text-muted);">장착된 유물이 없어요</span>';

  /* 🛒 환생 상점 특성 — 💫 코인·투자 레벨·3종 현재 효과 (환생 상점 탭과 같은 함수로 숫자를 낸다) */
  const shopCoins = syncPShopCoins();
  const shopLv = { burger: pshopLv('burger'), jackpot: pshopLv('jackpot'), dispatch: pshopLv('dispatch') };
  const shopTotal = shopLv.burger + shopLv.jackpot + shopLv.dispatch;
  const shopRowsHtml = PSHOP_ITEMS.map(function (it) {
    const lv = shopLv[it.id] || 0;
    return '<div class="spec-row"><span>' + it.icon + ' ' + it.name + '</span><b>' +
      '<span class="spec-sub">Lv.' + lv + ' / ' + PSHOP_MAX[it.id] + '</span>' +
      pshopEffectText(it.id, lv) + '</b></div>';
  }).join('');

  body.innerHTML =
    '<div class="spec-section">' +
      '<div class="spec-sec-head"><span>🍔 채굴 배율 상세</span><span class="spec-badge">총 ×' + fmtMult2(totalMineMult) + '</span></div>' +
      '<div class="spec-row"><span>대표 채굴 카드</span><b><span class="spec-sub">' + minerText + '</span>' + fmt(g.base) + '/초</b></div>' +
      '<div class="spec-row"><span>🃏 카드 도감 (' + cs.kinds + '종 · ' + cs.stars + '★)</span><b><span class="spec-sub">' + fmtPct(cs.bonus) + '</span>×' + fmtMult2(g.col) + '</b></div>' +
      '<div class="spec-row"><span>🍗 치킨 상점 부스트 (Lv.' + state.boostLv + ')</span><b><span class="spec-sub">+' + Math.round((g.perm - 1) * 100) + '%</span>×' + fmtMult2(g.perm) + '</b></div>' +
      '<div class="spec-row"><span>🏆 업적 영구 채굴 (' + ach.claimed.length + '개)</span><b><span class="spec-sub">' + fmtPctHalf(amp / 100) + '</span>×' + fmtMult2(g.ach) + '</b></div>' +
      '<div class="spec-row"><span>💫 환생 영구 채굴 (' + prestige.count + '회차)</span><b><span class="spec-sub">+' + prestige.miningPct + '%</span>×' + fmtMult2(g.prest) + '</b></div>' +
      '<div class="spec-row"><span>🗺️ 최고 스테이지 채굴 (' + Math.floor(pve.maxCleared || 0) + '스테이지)</span><b><span class="spec-sub">+' + g.stagePct + '%</span>×' + fmtMult2(g.stage) + '</b></div>' +
      '<div class="spec-total"><span>최종 초당 채굴량</span><span>+' + fmt(g.gps) + ' /초</span></div>' +
    '</div>' +
    '<div class="spec-section">' +
      '<div class="spec-sec-head"><span>⚔️ 전투 배율 상세</span><span class="spec-badge">전투력 ' + fmt(deckPower()) + '</span></div>' +
      '<div class="spec-row"><span>편성 덱</span><b>' + curDeck.length + ' / 3장</b></div>' +
      '<div class="spec-row"><span>💪 스탯 강화 (HP · ATK)</span><b>HP +' + sb.hp + '% · ATK +' + sb.atk + '%</b></div>' +
      '<div class="spec-row"><span>🏺 유물 도감 (' + rcs.kinds + ' / ' + RELICS.length + '종)</span><b><span class="spec-sub">' + fmtPct(rcs.bonus) + '</span>×' + fmtMult2(rcs.mult) + '</b></div>' +
      '<div class="spec-row"><span>🏆 업적 영구 전투 (' + ach.claimed.length + '개)</span><b><span class="spec-sub">' + fmtPctHalf(asp / 100) + '</span>×' + fmtMult2(achStatMult()) + '</b></div>' +
      '<div class="spec-row"><span>💫 환생 영구 전투 (' + prestige.count + '회차)</span><b><span class="spec-sub">+' + prestige.statPct + '%</span>×' + fmtMult2(prestigeStatMult()) + '</b></div>' +
      '<div class="spec-relic-chips">' + relicChipsHtml + '</div>' +
    '</div>' +
    '<div class="spec-section">' +
      '<div class="spec-sec-head"><span>🛒 환생 상점 특성</span><span class="spec-badge">💫 ' + fmtCoin(shopCoins) + ' · 총 ' + shopTotal + 'Lv</span></div>' +
      shopRowsHtml +
    '</div>' +
    artifactSection;
}

/* ================= 🪟 모달 · 공통 헬퍼 ================= */

function openStatSummary() {
  renderStatSummary();
  openModal('statSummaryModal');
}

function openModal(id) {
  holdCancel('modal');
  document.getElementById(id).classList.add('show');
  /* 20261228-8: 모달이 뜨는 동안에는 신규 튜토리얼 말풍선을 숨긴다 */
  if (typeof onboardCoachSync === 'function') onboardCoachSync();
  /* 20261228-10: 파견 2단계 말풍선도 모달이 뜨는 동안 숨긴다 */
  if (typeof dspCoachSync === 'function') dspCoachSync();
  /* 20261228-12: 유물 3단계 말풍선도 모달이 뜨는 동안 숨긴다 */
  if (typeof relicCoachSync === 'function') relicCoachSync();
  /* 20261228-13: 스탯 강화 말풍선도 모달이 뜨는 동안 숨긴다 */
  if (typeof statCoachSync === 'function') statCoachSync();
  /* 20261228-14: 첫 환생 말풍선도 모달이 뜨는 동안 숨긴다 */
  if (typeof prestigeCoachSync === 'function') prestigeCoachSync();
  /* 20261228-15: 미니 슬롯 말풍선도 모달이 뜨는 동안 숨긴다 */
  if (typeof slotCoachSync === 'function') slotCoachSync();
  /* 20261228-16: 아티팩트 말풍선도 모달이 뜨는 동안 숨긴다 */
  if (typeof artifactCoachSync === 'function') artifactCoachSync();
}
function closeModal(id) {
  document.getElementById(id).classList.remove('show');
  /* 20261228-8: 모달이 닫힌 직후 말풍선을 다시 판정 (한 장 순환도 닫힘 → 첫 말풍선) */
  if (typeof onboardCoachSync === 'function') onboardCoachSync();
  /* 20261228-10: 파견 2단계 말풍선도 모달이 닫힌 직후 다시 판정 */
  if (typeof dspCoachSync === 'function') dspCoachSync();
  /* 20261228-12: 유물 3단계 말풍선도 모달이 닫힌 직후 다시 판정 (유물 피커 닫힘 → 추천 조합 안내) */
  if (typeof relicCoachSync === 'function') relicCoachSync();
  /* 20261228-13: 스탯 강화 말풍선도 모달이 닫힌 직후 다시 판정 */
  if (typeof statCoachSync === 'function') statCoachSync();
  /* 20261228-14: 첫 환생 말풍선도 모달이 닫힌 직후 다시 판정 */
  if (typeof prestigeCoachSync === 'function') prestigeCoachSync();
  /* 20261228-15: 미니 슬롯 말풍선도 모달이 닫힌 직후 다시 판정 */
  if (typeof slotCoachSync === 'function') slotCoachSync();
  /* 20261228-16: 아티팩트 말풍선도 모달이 닫힌 직후 다시 판정 */
  if (typeof artifactCoachSync === 'function') artifactCoachSync();
  /* 방치 보상이 전투·다른 모달 때문에 미뤄져 있었으면, 닫힌 직후 보여 준다 */
  if (id !== 'offlineModal' && pendingOff > 0 && typeof showOfflineModalIfReady === 'function') {
    setTimeout(showOfflineModalIfReady, 0);
  }
}

/* ================= 🎴 가챠 화면 — 카드 · 강화 · 유물 · 상점 · 환생 ================= */

/* 장착 중인 유물 박스 — 치킨 상점·가챠 탭 패널·도감이 함께 쓰는 한 줄 요약 */
function relicEqMarkup() {
  const eq = equippedRelicIds();
  const maxS = relicUnlockedSlots();
  if (!eq.length) {
    return {
      on: false,
      html: '<span class="sre-ico">🏺</span>' +
        '<span class="sre-name">장착 중인 유물 없음</span>' +
        '<span class="sre-tag">0/' + maxS + '</span>'
    };
  }
  const rid = eq[0];
  const def = RELIC_BY_ID[rid];
  const extra = eq.length > 1 ? ' 외 ' + (eq.length - 1) + '종' : '';
  return {
    on: true,
    html: '<span class="sre-ico">' + def.icon + '</span>' +
      '<span class="sre-name">' + def.name + extra + '</span>' +
      relicGradeBadgeHTML(rid) +
      '<span class="sre-lv">' + relicLvShort(rid) + '</span>' +
      '<span class="sre-tag">' + (eq.some(relicCanPromote) ? '⬆️ 승급' : eq.length + '/' + maxS) + '</span>'
  };
}

function relicResultsHtml() {
  return (lastRelicPulls && lastRelicPulls.length)
    ? lastRelicPulls.map(relicPullRowHtml).join('')
    : '';
}

function renderRelicBar() {
  const wrap = document.getElementById('relicBar');
  if (!wrap) return;
  /* 2026-12-28(4): 유물 1칸 해금(STAGE 5 클리어 후) 전에는 잠금 안내만 */
  if (typeof relicFirstSlotUnlocked === 'function' && !relicFirstSlotUnlocked()) {
    wrap.innerHTML = '<div class="lock-note show relic-lock-note">🔒 STAGE 5 클리어 후 열려요</div>';
    return;
  }
  const eq = equippedRelicIds();
  const maxS = relicUnlockedSlots();
  const unlockedCnt = relicUnlockedCount();

  function slotHtml(idx, rid) {
    if (!rid) {
      return '<div class="relic-slot empty">' +
        '<button class="relic-hit" data-relicopen="1">' +
          '<span class="relic-ico">🏺</span>' +
          '<span class="relic-main">' +
            '<span class="relic-name">유물 슬롯 ' + (idx + 1) + ' (' + unlockedCnt + '/' + RELICS.length + '종 보유)</span>' +
          '</span>' +
          '<span class="relic-cta">🔄 장착</span>' +
        '</button>' +
      '</div>';
    }
    const def = RELIC_BY_ID[rid];
    const cost = relicNextGradeCost(rid);
    return '<div class="relic-slot">' +
      '<button class="relic-hit" data-relicopen="1">' +
        '<span class="relic-ico">' + def.icon + '</span>' +
        '<span class="relic-main">' +
          '<span class="relic-name">' + def.name + relicGradeBadgeHTML(rid) +
            '<span class="relic-lv">' + relicLvText(rid) + '</span></span>' +
          '<span class="relic-eff">' + def.brief(relicEffLv(rid)) + '</span>' +
        '</span>' +
      '</button>' +
      (relicCanPromote(rid)
        ? '<button class="relic-promote" data-relicpromote="' + rid + '"' +
            ((state.chicken || 0) < cost ? ' disabled' : '') + '>⬆️ 승급 · 🍗' + cost + '</button>'
        : '<button class="relic-cta" data-relicopen="1" style="cursor:pointer;">🔄 교체</button>') +
    '</div>';
  }

  /* 잠금 칸 — 처음부터 3칸 자리를 고정해 두어 해금될 때 화면이 밀리지 않게 한다 */
  function lockedSlotHtml(idx) {
    const unlockStage = idx === 1 ? 10 : 20;
    return '<div class="relic-slot locked" aria-disabled="true">' +
      '<button class="relic-hit" type="button" disabled>' +
        '<span class="relic-ico">🔒</span>' +
        '<span class="relic-main">' +
          '<span class="relic-name">유물 슬롯 ' + (idx + 1) + '</span>' +
          '<span class="relic-eff">STAGE ' + unlockStage + ' 클리어 시 사용 가능</span>' +
        '</span>' +
      '</button>' +
    '</div>';
  }

  const rows = [];
  for (let i = 0; i < RELIC_MAX_SLOTS; i++) {
    rows.push(i < maxS ? slotHtml(i, eq[i] || null) : lockedSlotHtml(i));
  }
  wrap.innerHTML = '<div class="relic-stack">' + rows.join('') + '</div>';
  wrap.querySelectorAll('[data-relicopen]').forEach(function (el) {
    el.addEventListener('click', openRelicModal);
  });
  wrap.querySelectorAll('[data-relicpromote]').forEach(function (pb) {
    pb.addEventListener('click', function () {
      upgradeRelicGrade(pb.getAttribute('data-relicpromote'));
    });
  });
}

/* ⬆️ 유물 승급 버튼 — 치킨이 모자라면 못 누르는 버튼(회색)으로 맞칩니다.
   전투 탭 유물 바 · 유물 목록 · 유물 도감의 승급 버튼을 한 번에 갱신한다.
   1초 틱과 renderAll 에서 불려 치킨이 모이는 대로 바로 활성화된다. */
function updateRelicPromoteButtons() {
  const ch = state.chicken || 0;
  const nodes = document.querySelectorAll('[data-relicpromote], [data-act="promote"], [data-rcx="promote"]');
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    const rid = el.getAttribute('data-relicpromote') || el.getAttribute('data-id');
    if (!rid) continue;
    const c = relicNextGradeCost(rid);
    el.disabled = (c == null) || ch < c;
  }
}

function relicPullRowHtml(p, i) {
  const def = RELIC_BY_ID[p.id];
  const tag = p.isNew
    ? '<span class="rg-tag new">✨ NEW!</span>'
    : '<span class="rg-tag up">⬆️ Lv.' + p.before + ' → ' + p.after + '</span>';
  const reached = p.after >= RELIC_MAX_LV && relicGradeOf(p.id) < RELIC_GRADE_MAX;
  const carry = Math.max(0, p.after - RELIC_MAX_LV);
  const state = p.isNew
    ? ('Lv.1/' + RELIC_MAX_LV + ' 해금' + (p.autoEquip ? ' · 자동 장착' : ''))
    : (carry > 0
      ? ('Lv.' + RELIC_MAX_LV + '/' + RELIC_MAX_LV + ' (+' + carry + ' 누적 · 승급 시 이월)')
      : ('Lv.' + p.after + '/' + RELIC_MAX_LV + ' 달성 · ' + def.vals(relicLvClamp(p.after)) +
         (reached ? ' · ⬆️ 승급 가능' : '')));
  return '<div class="rg-row" style="--ac:' + def.accent + ';animation-delay:' + (i * 45) + 'ms;">' +
    '<span class="rg-ico">' + def.icon + '</span>' +
    '<span class="rg-main"><span class="rg-name">' + def.name + relicGradeBadgeHTML(p.id) + '</span>' +
      '<span class="rg-state">' + state + '</span></span>' + tag +
  '</div>';
}

/* ============ 📉 낮은 등급 우선 (2곳 체크 동기화) ============
   체크 상태는 engine 의 relicLowFirst 하나이고(저장 키 ng_relic_low_prio_v1),
   가챠 탭·치킨 상점의 체크박스가 여기를 통해 같은 값을 보여 준다.
   (2026-12-15 유물 목록 개편으로 유물 모달의 체크박스는 뺐다 — 뽑기가 그 두 곳에만 있다.) */
const RELIC_LOW_TOGGLES = [
  ['gachaRelicLow', 'gachaRelicLowWrap'],
  ['shopRelicLow', 'shopRelicLowWrap']
];

/* 풀 안내 줄 — 승급·만렙 안내만 표시 (체크 상태는 옆 버튼으로 바로 보이므로 중복 제거) */
function relicPoolNoteLine() {
  return relicPoolNote();
}

function syncRelicLowUI() {
  for (const pair of RELIC_LOW_TOGGLES) {
    const input = document.getElementById(pair[0]);
    if (input && input.checked !== relicLowFirst) input.checked = relicLowFirst;
    const wrap = document.getElementById(pair[1]);
    if (wrap) wrap.classList.toggle('on', relicLowFirst);
  }
  const note = relicPoolNoteLine();
  for (const id of ['gachaRelicNote', 'shopRelicNote']) {
    const el = document.getElementById(id);
    if (el && el.textContent !== note) el.textContent = note;
  }
}

/* 체크를 바꿀 때 — 저장하고, 3곳 체크·안내 문구·빈 결과줄을 바로 다시 맞춘다 */
function applyRelicLow(on) {
  setRelicLowFirst(on);
  syncRelicLowUI();
  lastShopResultsHtml = '';
  lastGachaResultsHtml = '';
  renderShopRelic();
  renderGachaRelic();
  if (typeof playSfxKey === 'function') playSfxKey('tap');
}

/* 치킨 상점 카드: 보유 유물 수 · 장착 유물 · 상점 안 뽑기 버튼 · 최근 결과 */
function renderShopRelic() {
  const count = document.getElementById('shopRelicCount');
  if (!count) return;

  syncRelicLowUI();

  count.textContent = '보유 ' + relicUnlockedCount() + ' / ' + RELICS.length + '종';
  relicCostLabels();

  const eq = document.getElementById('shopRelicEquipped');
  if (eq) {
    const parts = relicEqMarkup();
    eq.className = 'shop-relic-eq' + (parts.on ? ' on' : '');
    eq.innerHTML = parts.html;
  }

  const p1 = document.getElementById('shopRelicPull1Btn');
  const p5 = document.getElementById('shopRelicPull5Btn');
  const shopEmpty = relicPullPool().length === 0 || artifactUnlocked();
  if (p1) p1.disabled = shopEmpty || state.chicken < relicPullNeed(1);
  if (p5) p5.disabled = shopEmpty || state.chicken < relicPullNeed(5);
  const shopNote = document.getElementById('shopRelicNote');
  if (shopNote) shopNote.textContent = relicPoolNoteLine();

  /* 결과 줄은 내용이 바뀰을 때만 다시 그린다 (매초 다시 그리면 등장 연출이 반복된다) */
  const res = document.getElementById('shopRelicResults');
  if (res) {
    const html = relicResultsHtml();
    if (lastShopResultsHtml !== html) {
      res.innerHTML = html;
      lastShopResultsHtml = html;
    }
  }
}

/* 가챠 탭 유물 뽑기 패널: 보유 종수 · 장착 유물 · 뽑기 버튼 · 최근 결과 */
function renderGachaRelic() {
  const count = document.getElementById('gachaRelicCount');
  if (!count) return;

  /* 2026-12-28(4): 유물 1칸 해금(STAGE 5 클리어 후) 전에는 유물 패널을 잠근다 */
  const relicOpen = (typeof relicFirstSlotUnlocked === 'function') ? relicFirstSlotUnlocked() : true;
  const rp = document.getElementById('gachaRelicBar');
  if (rp) rp.classList.toggle('locked', !relicOpen);
  const rlock = document.getElementById('gachaRelicLockNote');
  if (rlock) rlock.classList.toggle('show', !relicOpen);

  syncRelicLowUI();

  count.textContent = '보유 ' + relicUnlockedCount() + ' / ' + RELICS.length + '종';
  relicCostLabels();

  const eq = document.getElementById('gachaRelicEquipped');
  if (eq) {
    const parts = relicEqMarkup();
    const cls = 'shop-relic-eq' + (parts.on ? ' on' : '');
    if (eq.className !== cls) eq.className = cls;
    if (eq.innerHTML !== parts.html) eq.innerHTML = parts.html;
  }

  const g1 = document.getElementById('gachaRelicPull1Btn');
  const g5 = document.getElementById('gachaRelicPull5Btn');
  const gachaEmpty = relicPullPool().length === 0;
  const artOpen = artifactUnlocked();   /* 모든 유물 전설 Lv.10 → 유물 뽑기 버튼 비활성화, 아티팩트 뽑기로 전환 */
  if (g1) g1.disabled = !relicOpen || gachaEmpty || artOpen || state.chicken < relicPullNeed(1);
  if (g5) g5.disabled = !relicOpen || gachaEmpty || artOpen || state.chicken < relicPullNeed(5);
  const gNote = document.getElementById('gachaRelicNote');
  if (gNote) gNote.textContent = relicPoolNoteLine();

  const gres = document.getElementById('gachaRelicResults');
  if (gres) {
    const ghtml = relicResultsHtml();
    if (lastGachaResultsHtml !== ghtml) {
      gres.innerHTML = ghtml;
      lastGachaResultsHtml = ghtml;
    }
  }
}

/* ================= 🏵️ 아티팩트 화면 — 해금 후에만 보이고 동작한다 =================
   · 해금 전: 상단 아이콘·뽑기 패널·도움말·상세 모달·내 스펙 항목이 전부 없다 (빈 자리도 남기지 않음).
   · 해금 후: 상단 고정 바에는 '아티팩트' 라벨 + 아이콘만(수치 없음), 상세 효과는 라벨·아이콘을 눌렀을 때
     또는 내 스펙 내역에서만 보여 준다.
   · 뽑기는 🎰 뽑기 탭에서만 가능 (상점 탭·다른 탭에는 뽑기 버튼을 두지 않는다). */

/* 상단 고정 바 '아티팩트' 라벨 + 아이콘 — 해금 후에만 보인다 (숨길 때는 자리도 차지하지 않음)
   2026-12-24: 아이콘은 🏵️ 대신 '지금 적용 중인 효과'의 이모지(슬롯 1 → 슬롯 2 순서, 2개면 2개).
   2026-12-24(8): 꺼진(비활성) 슬롯은 아이콘·이름에서 빼고, 둘 다 꺼져 있으면 🏵️로 돌아간다.
   장착된 아티팩트가 없으면 기본 🏵️. title·aria-label 에도 적용 중인 효과 이름을 담는다. */
let artifactTopIconKey = '';
function updateArtifactTopIcon() {
  const btn = document.getElementById('artifactPill');
  const lbl = document.getElementById('artifactTopLabel');
  const on = artifactUnlocked();
  if (lbl) {
    lbl.hidden = !on;
    lbl.classList.toggle('hidden', !on);
    lbl.setAttribute('aria-hidden', on ? 'false' : 'true');
  }
  if (!btn) return;
  btn.hidden = !on;
  btn.classList.toggle('hidden', !on);
  btn.setAttribute('aria-hidden', on ? 'false' : 'true');
  if (!on) { artifactTopIconKey = ''; return; }
  const icons = [];
  const names = [];
  for (let slot = 1; slot <= 2; slot++) {
    if (!artifactSlotEnabled(slot)) continue;
    const entry = artifactSlotEntry(slot);
    const eff = entry ? ARTIFACT_BY_ID[entry.id] : null;
    if (!eff) continue;
    icons.push(eff.icon);
    names.push(eff.name);
  }
  const label = names.length ? ('아티팩트: ' + names.join(' · ')) : '';
  const key = icons.join('|') + '#' + label;
  if (key === artifactTopIconKey) return;
  artifactTopIconKey = key;
  btn.classList.toggle('multi', icons.length >= 2);
  if (icons.length === 0) btn.textContent = '🏵️';
  else if (icons.length === 1) btn.textContent = icons[0];
  else btn.innerHTML = icons.map(function (ic) { return '<span class="artifact-pill-ico">' + ic + '</span>'; }).join('');
  btn.title = label || '아티팩트';
  btn.setAttribute('aria-label', label || '아티팩트 상세');
}

/* 아티팩트 뽑기 패널은 해금 후 '전체'·'유물' 서브탭에서만 보인다 */
function artifactPanelAllowed() {
  return artifactUnlocked() && (gachaSubTab === 'all' || gachaSubTab === 'relic');
}

function syncArtifactPanelVisibility() {
  const panel = document.getElementById('artifactPanel');
  const div = document.getElementById('artifactTopDivider');
  const show = artifactPanelAllowed();
  if (panel) {
    panel.classList.toggle('hidden', !show);
    panel.hidden = !show;
  }
  if (div) div.classList.toggle('hidden', !show);
}

/* 아티팩트 슬롯 한 줄 요약 — 뽑기 패널·치킨 상점 카드가 같은 문구를 쓴다 (1번·2번 슬롯 두 줄) */
function artifactSlotRowHtml(slot) {
  const entry = artifactSlotEntry(slot);
  const locked2 = slot === 2 && !artifact.slot2Unlocked;
  if (entry) {
    const eff = ARTIFACT_BY_ID[entry.id] || { icon: '🏵️', name: '' };
    const enabled = artifactSlotEnabled(slot);
    return '<div class="as-row ' + (enabled ? 'on' : 'off') + '" data-art-slot="' + slot + '">' +
      '<span class="as-tag">' + slot + '번</span>' +
      (enabled ? '' : '<span class="as-off-tag">꺼짐</span>') +
      '<span class="sre-ico">' + eff.icon + '</span>' +
      '<span class="sre-name">' + eff.name + '</span>' +
      artifactTierBadge(entry.tier) +
      '<span class="sre-lv">' + artifactValText(entry.id, entry.val) + '</span>' +
    '</div>';
  }
  if (locked2) {
    return '<div class="as-row locked" data-art-slot="2">' +
      '<span class="as-tag">2번</span>' +
      '<span class="sre-ico">🔒</span>' +
      '<span class="sre-name">2번 슬롯 잠김 · 🍗 ' + fmtChicken(ARTIFACT_SLOT2_COST) + '</span>' +
    '</div>';
  }
  return '<div class="as-row" data-art-slot="' + slot + '">' +
    '<span class="as-tag">' + slot + '번</span>' +
    '<span class="sre-ico">🏵️</span>' +
    '<span class="sre-name">' + ((slot === 1 && !artifact.current) ? '아직 뽑은 아티팩트가 없어요' : '빈 슬롯 — 다음 뽑기가 자동 장착') + '</span>' +
  '</div>';
}

function artifactSlotsHtml() {
  return '<div class="as-list">' + artifactSlotRowHtml(1) + artifactSlotRowHtml(2) + '</div>';
}

function artifactAnyEquipped() { return !!(artifact.current || artifact.equipped2); }

/* 🔒 고정 대상 선택 칩 — 두 슬롯이 모두 차 있을 때만 보인다 */
function artifactLockTargetHtml() {
  if (!(artifact.current && artifact.equipped2)) return '';
  const t = artifactLockTargetSlot();
  const dis = artifact.locked || !!artifact.pending;
  const chip = function (slot) {
    const e = artifactSlotEntry(slot);
    const eff = e ? ARTIFACT_BY_ID[e.id] : null;
    /* 칩이 좁아 효과 이름까지 넣으면 390px·320px 모두 말줄임(…)으로 잘렸다(2026-12-23).
       칩에는 슬롯 번호와 아이콘만 두고, 전체 이름은 title·aria-label 로 남긴다 */
    const full = slot + '번 슬롯 고정' + (eff ? ' · ' + eff.icon + ' ' + eff.name : '');
    return '<button type="button" class="as-target-chip' + (t === slot ? ' on' : '') + '" data-art-lockslot="' + slot + '"' +
      ' title="' + full + '" aria-label="' + full + '"' + (dis ? ' disabled' : '') + '>' +
      slot + '번 고정' + (eff ? ' · ' + eff.icon : '') + '</button>';
  };
  return '<div class="as-target-row"><span class="as-target-lbl">🔒 고정 대상</span>' + chip(1) + chip(2) + '</div>' +
    (artifact.locked ? '<div class="as-target-note">고정을 끈 뒤에 고정할 슬롯을 바꿀 수 있어요</div>' : '');
}

/* 뽑기 패널·상세 모달의 2번째 슬롯 열기 버튼 — 아티팩트 해금 후 2번째 슬롯이 잠겨 있을 때만 */
function artifactUnlock2BtnHtml(prefix) {
  if (!artifactUnlocked() || artifact.slot2Unlocked) return '';
  const can = (state.chicken || 0) >= ARTIFACT_SLOT2_COST;
  return '<button class="btn btn-1 as-unlock2-btn" id="' + prefix + 'Unlock2Btn" type="button"' + (can ? '' : ' disabled') + '>' +
    '🔓 2번째 슬롯 열기 · 🍗 ' + fmtChicken(ARTIFACT_SLOT2_COST) + '</button>' +
    (can ? '' : '<div class="am-lock-hint">🍗 치킨이 부족해요 (보유 🍗 ' + fmtChicken(state.chicken || 0) + ')</div>');
}

/* 도움말 본문 — 상세 모달의 ? · 뽑기 패널의 ? · 치킨 상점의 ? 가 같은 내용을 공유한다.
   2026-12-25(3): 두괄식 요약(.h-lead) + • 불릿(.h-list) + 구분선(.h-sep) + 접이식 토글(.h-tog).
   수치·조건·예외 문구는 20261225-2 원문을 그대로 보존한다. */
function artifactHelpHtml() {
  const tiers = ARTIFACT_TIERS.map(function (t) {
    return '<span class="ah-tier">' + artifactTierBadge(t.tier) + ' ' + t.rate + '%</span>';
  }).join('');
  const tierSummary = ARTIFACT_TIERS.map(function (t) { return t.name + ' ' + t.rate + '%'; }).join(' · ');
  const lines = {
    prestige_coin: '환생 1회마다 그 확률로 💫 코인 +1을 더 받아요 (기본 1 + 당첨 1 = 최대 2)',
    tier_up: '카드 뽑기 시 그 확률로 +1 티어 카드로 승급해요 (그 뽑기 기계의 최고 티어까지 · 최고 티어면 그대로)',
    dup_star: '중복 카드가 나올 때 그 확률로 별 2개(★+2)',
    dsp_double: '파견 수령 시 그 확률로 치킨 2배',
    stat_disc: '스탯 강화 비용이 그만큼 줄어요 (표시·차감 동일)',
    slot_free: '슬롯 정산 시 그 확률로 배팅금 100% 환급 (연속 발동 가능)',
    offline_bonus: '방치 보상 수령량이 그만큼 늘어요 (최대 24시간 · 모달 표시·실제 지급 동일)',
    slot_payout: '슬롯 당첨금이 그만큼 늘어요 (수동·자동 공통 · 표시·지급 동일)',
    gacha_disc: '카드 뽑기 비용이 그만큼 줄어요 (1회·10연·50연 버튼 금액·실제 차감 동일)',
    dsp_instant: '파견 수령 시 그 확률로 1주기를 기다림 없이 바로 더 받아요 (1회분 치킨 추가 · 🐔 2배와 함께 적용)'
  };
  const effs = ARTIFACT_EFFECTS.map(function (e) {
    const cells = (e.values || []).map(function (v, i) {
      const t = ARTIFACT_TIERS[i];
      return '<span><em>' + (t ? t.name : '') + '</em><b>' + artifactValText(e.id, v) + '</b></span>';
    }).join('');
    return '<div class="ah-eff"><b>' + e.icon + ' ' + e.name + '</b>' +
      '<div class="ah-vals">' + cells + '</div>' +
      '<div class="ah-eff-d">' + (lines[e.id] || '') + '</div></div>';
  }).join('');
  return '<div class="h-lead">유물 30종을 모두 전설 Lv.10까지 완성하면 열리는 영구 효과예요. 뽑아서 슬롯에 장착하면 환생해도 유지돼요.</div>' +
    '<ul class="h-list">' +
      '<li><b>🏵️ 아티팩트</b> — 유물 30종을 모두 전설 Lv.10까지 완성하면 열려요. 기본 1슬롯으로 시작하고 환생해도 유지돼요.</li>' +
      '<li><b>뽑기 · 비용</b> — 기본 비용 🍗100,000 · 처음 뽑으면 빈 슬롯에 바로 장착돼요.</li>' +
      '<li><b>🔓 2번째 슬롯</b> — 🍗' + fmtChicken(ARTIFACT_SLOT2_COST) + '으로 한 번 열면 환생해도 계속 열려 있어요. 빈 슬롯이 있으면 새로 뽑은 아티팩트가 그 슬롯에 자동 장착돼요(🔒 효과 고정 중에는 자동 장착되지 않아요). <b>같은 효과는 두 슬롯에 함께 장착할 수 없어요.</b></li>' +
    '</ul>' +
    '<div class="h-sep"></div>' +
    '<details class="h-tog"><summary>🎲 교체 뽑기 · 🔒 효과 고정 · 활성 · 비활성 규칙</summary><div class="h-tog-body"><ul class="h-list">' +
      '<li><b>빈 슬롯 채우기</b> — 빈 슬롯이 있으면 새로 뽑은 아티팩트가 그 슬롯에 먼저 자동 장착돼요(빈 슬롯의 🎲 뽑기). <b>🔒 효과 고정 ON 중에는 빈 슬롯 버튼이 잠기고 자동 장착되지 않아요</b>(고정한 슬롯만 다시 뽑아요).</li>' +
      '<li><b>🔄 교체 뽑기</b> — 각 슬롯 카드의 <b>🔄 교체 뽑기</b> 버튼을 누르면 확인창(차감될 치킨·고정 여부)을 거쳐 다시 뽑아요. 결과창에는 <b>교체 뽑기를 누른 슬롯(지금 장착 중, 왼쪽)과 새로 뽑은 결과(오른쪽)</b>만 나란히 보여 주고, <b>기존 아티팩트 유지</b>(지금 슬롯 그대로 · 새 결과 버리기) · <b>새로운 아티팩트 교체</b>(그 슬롯에 장착) 중에 골라요. 🔒 고정 ON이면 고정한 슬롯만 다시 뽑아요.</li>' +
      '<li><b>두 슬롯이 모두 차 있을 때</b> — 뽑기 패널의 뽑기 버튼으로 다시 뽑으면 기본 대상 슬롯(1번 · 고정 대상이 2번이면 2번)과 새로 뽑은 결과만 비교해서 <b>기존 아티팩트 유지 · 새로운 아티팩트 교체</b> 중에 골라요. 뽑기 비용은 어느 쪽을 고르든 차감돼요.</li>' +
      '<li><b>🔒 효과 고정 OFF / 🔓 효과 고정 ON</b> — 한 번 이상 뽑은 뒤에 각 슬롯 카드의 <b>🔒 효과 고정 OFF</b> 버튼을 누르면 <b>🔓 효과 고정 ON</b>으로 바뀌어요. 한 번에 <b>한 슬롯만</b> 고정되고, 다른 슬롯을 고정하려면 먼저 고정을 꺼 주세요. 고정 시 고른 슬롯 효과만 다시 뽑아요. 비용은 ×2 → ×3 → ×4… 로 올라요(뽑을 때마다 ×1). 고정을 끄면 🍗100,000으로 돌아가요.</li>' +
      '<li><b>활성 · 비활성</b> — 각 슬롯 카드 오른쪽 위 <b>활성</b> 버튼을 누르면 <b>비활성</b>으로 바뀌고 그 슬롯의 아티팩트 효과만 잠시 멈춰요. 아티팩트는 슬롯에 그대로 남고, 다시 누르면(활성) 바로 켜져요. 꺼진 슬롯은 상단 바 아이콘에서도 빠져요(둘 다 끄면 🏵️). 꺼 둔 슬롯에 새 아티팩트를 교체·장착하면 그 슬롯은 <b>활성</b>으로 다시 켜져요.</li>' +
    '</ul></div></details>' +
    '<details class="h-tog"><summary>🎲 5단계 등급 확률 — ' + tierSummary + '</summary><div class="h-tog-body">' +
      '<div class="ah-sec"><b>5단계 등급 (확률 합 100%)</b></div>' +
      '<div class="ah-tiers">' + tiers + '</div>' +
    '</div></details>' +
    '<details class="h-tog"><summary>💫 등급별 고정 효과 10종 — 등급이 정해지면 고정값 그대로 적용 (50칸 표)</summary><div class="h-tog-body">' +
      '<div class="ah-sec"><b>등급별 고정 효과 10종</b> — 등급이 정해지면 그 등급의 고정값이 그대로 적용돼요 (무작위 구간·소수점 없음).</div>' +
      effs +
    '</div></details>';
}

/* 뽑기 패널·치킨 상점 카드 공용 안내 문구 */
function artifactNoteText() {
  if (artifact.locked) {
    const slot = artifactLockTargetSlot();
    const e = artifactSlotEntry(slot);
    const eff = e ? ARTIFACT_BY_ID[e.id] : null;
    return '🔒 종류 고정 ON · ' + slot + '번 슬롯' + (eff ? ' (' + eff.icon + ' ' + eff.name + ')' : '') + '만 다시 뽑아요 (뽑을 때마다 비용 ×1 증가)';
  }
  if (artifact.pending) return '새로 뽑은 결과로 교체할지 기존 아티팩트를 유지할지 골라 주세요';
  if (artifactAnyEquipped()) {
    if (artifact.slot2Unlocked && artifactHasEmptySlot()) return '빈 슬롯에 뽑는 즉시 자동 장착돼요 (같은 효과는 중복 불가)';
    return artifact.slot2Unlocked
      ? '교체 뽑기를 누른 슬롯과 새 결과를 비교해 기존 아티팩트 유지 · 새로운 아티팩트 교체 중에 골라요 (비용 먼저 차감)'
      : '다시 뽑은 뒤 이전 효과와 새 효과 중에 고를 수 있어요 (비용 먼저 차감)';
  }
  return '뽑는 즉시 자동 장착 · 환생해도 그대로 유지돼요';
}

/* 뽑기 탭 아티팩트 패널 갱신 */
function renderArtifactPanel() {
  syncArtifactPanelVisibility();
  if (!artifactUnlocked()) return;

  const cnt = document.getElementById('artifactPullCount');
  if (cnt) cnt.textContent = '뽑기 ' + (artifact.pulls || 0) + '회';

  const curEl = document.getElementById('artifactPanelCurrent');
  if (curEl) {
    const html = artifactSlotsHtml();
    const cls = 'shop-relic-eq artifact-eq artifact-slots' + (artifactAnyEquipped() ? ' on' : '');
    if (curEl.className !== cls) curEl.className = cls;
    if (curEl.innerHTML !== html) curEl.innerHTML = html;
  }
  /* 치킨 상점 안 아티팩트 섹션도 같은 슬롯 카드로 갱신 */
  renderShopArtifactCard();

  const unlockEl = document.getElementById('artifactPanelUnlock2');
  if (unlockEl) {
    const html = artifactUnlock2BtnHtml('artifactPanel');
    if (unlockEl.innerHTML !== html) unlockEl.innerHTML = html;
  }

  const targetEl = document.getElementById('artifactPanelLockTarget');
  if (targetEl) {
    const html = artifactLockTargetHtml();
    if (targetEl.innerHTML !== html) targetEl.innerHTML = html;
  }

  const cost = artifactCost();
  const costEl = document.getElementById('artifactCostText');
  if (costEl) {
    const txt = '🍗 ' + fmtChicken(cost);
    if (costEl.textContent !== txt) costEl.textContent = txt;
  }
  const btn = document.getElementById('artifactPullBtn');
  if (btn) btn.disabled = !!artifact.pending || state.chicken < cost;

  const lockBtn = document.getElementById('artifactPanelLockBtn');
  const lockState = document.getElementById('artifactPanelLockState');
  const lockOn = !!artifact.locked;
  const canLock = (artifact.pulls || 0) > 0 && !artifact.pending;
  if (lockBtn) {
    lockBtn.classList.toggle('on', lockOn);
    lockBtn.disabled = !canLock;
    lockBtn.title = canLock ? '효과 종류 고정' : '아티팩트를 한 번 이상 뽑은 뒤에 고정할 수 있어요';
  }
  if (lockState) {
    const txt = lockOn ? ('ON ×' + artifactLockMult() + ' · ' + artifactLockTargetSlot() + '번') : 'OFF';
    if (lockState.textContent !== txt) lockState.textContent = txt;
  }

  const note = document.getElementById('artifactNote');
  if (note) {
    const txt = artifactNoteText();
    if (note.textContent !== txt) note.textContent = txt;
  }

  const help = document.getElementById('artifactPanelHelpBox');
  if (help && !help.innerHTML) help.innerHTML = artifactHelpHtml();

  const am = document.getElementById('artifactModal');
  if (am && am.classList.contains('show')) updateArtifactModalChicken();
}

/* 치킨 상점 안 아티팩트 섹션 — 아티팩트 상세 팝업(#artifactModal)과 완전히 같은 슬롯 카드
   (artifactSlotCardsHtml)를 그대로 쓴다. 여기서는 섹션 머리(제목·뽑기 횟수·?)와 도움말만 더한다. */
function renderShopArtifactCard() {
  const card = document.getElementById('shopArtifactCard');
  if (!card) return;
  const open = artifactUnlocked();
  card.classList.toggle('hidden', !open);
  card.hidden = !open;
  if (!open) return;

  const cnt = document.getElementById('shopArtifactPullCount');
  if (cnt) cnt.textContent = '뽑기 ' + (artifact.pulls || 0) + '회';

  const curEl = document.getElementById('shopArtifactCurrent');
  if (curEl) {
    const html = artifactSlotCardsHtml();
    if (curEl.innerHTML !== html) curEl.innerHTML = html;
  }

  const help = document.getElementById('shopArtifactHelpBox');
  if (help && !help.innerHTML) help.innerHTML = artifactHelpHtml();
}

function toggleShopArtifactHelp() {
  const box = document.getElementById('shopArtifactHelpBox');
  const btn = document.getElementById('shopArtifactHelpBtn');
  if (!box || !artifactUnlocked()) return;
  const open = box.hidden;
  box.hidden = !open;
  if (btn) {
    btn.classList.toggle('on', open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
}

/* 상세 모달 헤더 오른쪽 위 — 치킨 보유량 (열려 있는 동안 매초 갱신) */
function updateArtifactModalChicken() {
  const ch = document.getElementById('artifactModalChicken');
  if (!ch) return;
  const txt = '🍗 ' + fmtChickenShort(state.chicken || 0);
  if (ch.textContent !== txt) ch.textContent = txt;
}

function toggleArtifactPanelHelp() {
  const box = document.getElementById('artifactPanelHelpBox');
  const btn = document.getElementById('artifactPanelHelpBtn');
  if (!box || !artifactUnlocked()) return;
  const open = box.hidden;
  box.hidden = !open;
  if (btn) {
    btn.classList.toggle('on', open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
}

/* 아티팩트 슬롯 카드 한 장 — 상세 팝업(#artifactModal)과 치킨 상점 아티팩트 섹션(#shopArtifactCard)이
   이 한 함수를 그대로 같이 쓴다 (2026-12-24(9) UI 통일).
   2026-12-24(7): 장착 슬롯은 그 카드 안에 [효과 고정] + [🔄 교체 뽑기] 버튼을 두고,
   빈 슬롯은 [🎲 뽑기](첫 뽑기는 🏵️ 첫 뽑기), 잠긴 2번 슬롯은 [🔒 2번째 슬롯 열기] 버튼만 둔다.
   2026-12-24(9): 고정 버튼은 두 줄(🔒 효과 고정 / OFF · 🔓 효과 고정 / ON), 교체 뽑기는
   '🔄 교체 뽑기 · 🍗 100,000' 한 줄로 바꿨다. 활성/비활성 토글은 이모지 없이 '활성'·'비활성'만.
   슬롯·고정·중복 규칙 설명은 전부 ? 도움말(#artifactHelpBox) 안에 있다. */
let artifactRerollTarget = 0;   /* UI 전용 — '🔄 교체 뽑기'를 누른 슬롯 번호 (저장하지 않음) */

function artifactSlotCardHtml(slot) {
  const entry = artifactSlotEntry(slot);
  const locked2 = slot === 2 && !artifact.slot2Unlocked;
  const pending = !!artifact.pending;
  const lockOn = !!artifact.locked;
  const isTarget = lockOn && artifactLockTargetSlot() === slot;
  const canLock = (artifact.pulls || 0) > 0 && !pending;

  if (entry) {
    const eff = ARTIFACT_BY_ID[entry.id] || { icon: '🏵️', name: '' };
    const mult = isTarget ? artifactLockMult() : 1;
    const cost = ARTIFACT_BASE_COST * mult;
    const costTxt = '🍗 ' + fmtChicken(cost) + (mult > 1 ? ' · ×' + mult : '');
    const lack = (state.chicken || 0) < cost;
    const emptyFirst = !!artifactHasEmptySlot() && !isTarget;   /* 빈 슬롯이 있으면(고정 OFF) 먼저 빈 슬롯을 채워요 */
    const otherLocked = lockOn && !isTarget;
    const lockDis = !canLock || otherLocked;
    const lockTitle = otherLocked ? '고정을 끈 뒤에 고정할 슬롯을 바꿀 수 있어요'
      : (!canLock ? (pending ? '먼저 뽑기 결과를 선택해 주세요' : '아티팩트를 한 번 이상 뽑은 뒤에 고정할 수 있어요')
        : slot + '번 슬롯 효과 고정');
    const rrDis = pending || otherLocked || lack || emptyFirst;
    const rrTitle = otherLocked ? (artifactLockTargetSlot() + '번 슬롯 고정 중 — 고정을 끄면 ' + slot + '번도 교체 뽑기 가능')
      : (emptyFirst ? '빈 슬롯을 먼저 채워 주세요 (빈 슬롯의 🎲 뽑기)'
        : (lack ? '🍗 치킨이 부족해요' : slot + '번 슬롯을 다시 뽑아요 · 🍗' + fmtChicken(cost)));
    const enabled = artifactSlotEnabled(slot);
    const lockMain = isTarget ? '🔓 효과 고정' : '🔒 효과 고정';
    const lockState = isTarget ? 'ON' : 'OFF';
    const lockAria = slot + '번 슬롯 효과 고정 ' + lockState;
    return '<div class="am-cur on' + (isTarget ? ' locked' : '') + (enabled ? '' : ' pw-off') + '" data-art-card="' + slot + '">' +
      '<div class="am-cur-head">' +
        '<div class="am-cur-label">' + slot + '번 슬롯 · 장착 중</div>' +
        '<button class="am-pw-btn' + (enabled ? ' on' : '') + '" type="button" data-art-toggle="' + slot + '" aria-pressed="' + (enabled ? 'true' : 'false') + '"' +
          ' title="' + slot + '번 슬롯 아티팩트 효과 ' + (enabled ? '끄기 (효과만 잠시 멈춰요)' : '켜기') + '"' +
          ' aria-label="' + slot + '번 슬롯 아티팩트 효과 ' + (enabled ? '켜짐' : '꺼짐') + '">' + (enabled ? '활성' : '비활성') + '</button>' +
      '</div>' +
      '<div class="am-cur-top"><span class="am-ico">' + eff.icon + '</span>' +
        '<span class="am-name">' + eff.name + '</span>' + artifactTierBadge(entry.tier) +
        '<span class="am-val">' + artifactValText(entry.id, entry.val) + '</span></div>' +
      '<div class="am-eff">' + artifactEffectText(entry.id, entry.val) + '</div>' +
      '<div class="am-card-btns">' +
        '<button class="am-slot-btn am-lock-slot-btn' + (isTarget ? ' on' : '') + '" type="button" data-art-lock-slot="' + slot + '"' +
          (lockDis ? ' disabled' : '') + ' title="' + lockTitle + '" aria-label="' + lockAria + '" aria-pressed="' + (isTarget ? 'true' : 'false') + '">' +
          '<span class="am-lock-main">' + lockMain + '</span> <span class="am-lock-state">' + lockState + '</span></button>' +
        '<button class="am-slot-btn am-reroll-btn" type="button" data-art-reroll="' + slot + '"' +
          (rrDis ? ' disabled' : '') + ' title="' + rrTitle + '">' +
          '<span class="am-rr-label">🔄 교체 뽑기</span> <span class="am-rr-cost">· ' + costTxt + '</span></button>' +
      '</div>' +
    '</div>';
  }
  if (locked2) {
    const can = (state.chicken || 0) >= ARTIFACT_SLOT2_COST;
    return '<div class="am-cur am-slot-locked" data-art-card="2">' +
      '<div class="am-cur-label">2번 슬롯 · 잠김</div>' +
      '<button class="btn btn-1 am-unlock2-btn" data-art-unlock2="1" type="button"' + (can ? '' : ' disabled') + '>🔒 2번째 슬롯 열기 · 🍗 ' + fmtChicken(ARTIFACT_SLOT2_COST) + '</button>' +
      (can ? '' : '<div class="am-lock-hint">🍗 치킨 부족</div>') +
    '</div>';
  }
  /* 빈 슬롯 — 해금됐고 아직 아무것도 장착하지 않은 슬롯 */
  const first = !artifactAnyEquipped() && slot === 1;
  const cost = ARTIFACT_BASE_COST;
  const lack = (state.chicken || 0) < cost;
  const dis = pending || lockOn || lack;
  const title = pending ? '먼저 뽑기 결과를 선택해 주세요'
    : (lockOn ? '고정을 끄면 빈 슬롯에 뽑을 수 있어요' : (lack ? '🍗 치킨이 부족해요' : '빈 슬롯에 뽑기 · 나오면 바로 이 슬롯에 장착돼요'));
  return '<div class="am-cur am-slot-empty" data-art-card="' + slot + '">' +
    '<div class="am-cur-label">' + slot + '번 슬롯 · 비어 있음</div>' +
    '<button class="btn btn-1 am-slot-pull-btn" type="button" data-art-pull="' + slot + '"' + (dis ? ' disabled' : '') + ' title="' + title + '">' +
      (first ? '🏵️ 첫 뽑기' : '🎲 뽑기') + ' · 🍗 ' + fmtChicken(cost) + '</button>' +
    (lack && !pending ? '<div class="am-lock-hint">🍗 치킨 부족</div>' : '') +
  '</div>';
}

/* 1·2번 슬롯 카드 묶음 — 상세 팝업과 치킨 상점 아티팩트 섹션이 같은 HTML 을 쓴다 */
function artifactSlotCardsHtml() {
  return '<div class="am-slots">' + artifactSlotCardHtml(1) + artifactSlotCardHtml(2) + '</div>';
}

/* 상세 모달 본문 — 1·2번 슬롯 카드(활성/비활성·효과 고정·교체 뽑기 버튼 포함).
   2026-12-24(8): 밖에 있던 고정 안내 2줄과 '총 뽑기 · 최고 등급' 줄은 없앴다. 설명은 전부 ? 도움말 안에만 있다.
   (총 뽑기·최고 등급 기록 ng_artifact_v1 은 그대로 남아 업적·내 스펙에서 계속 쓴다.) */
function renderArtifactModal() {
  const body = document.getElementById('artifactDetailBody');
  if (!body) return;
  updateArtifactModalChicken();
  if (!artifactUnlocked()) { body.innerHTML = ''; return; }
  const html = artifactSlotCardsHtml();
  if (body.innerHTML !== html) body.innerHTML = html;
  const help = document.getElementById('artifactHelpBox');
  if (help && !help.innerHTML) help.innerHTML = artifactHelpHtml();
}

function renderArtifactModalIfOpen() {
  const m = document.getElementById('artifactModal');
  if (m && m.classList.contains('show')) renderArtifactModal();
}

function openArtifactDetail() {
  if (!artifactUnlocked()) return;
  artifactRerollTarget = 0;
  renderArtifactModal();
  const help = document.getElementById('artifactHelpBox');
  const helpBtn = document.getElementById('artifactHelpBtn');
  if (help) help.hidden = true;
  if (helpBtn) { helpBtn.classList.remove('on'); helpBtn.setAttribute('aria-expanded', 'false'); }
  openModal('artifactModal');
}

/* 슬롯 카드 묶음 위임 클릭 — 아티팩트 상세 팝업(#artifactDetailBody)과 치킨 상점 아티팩트 섹션
   (#shopArtifactCurrent)이 같은 슬롯 카드 DOM 을 쓰므로 이 함수 하나를 같이 분다. */
function handleArtifactSlotClick(ev) {
  if (!ev.target || !ev.target.closest) return;
  const unlockB = ev.target.closest('[data-art-unlock2]');
  if (unlockB) { doArtifactUnlockSlot2(); return; }
  const toggleB = ev.target.closest('[data-art-toggle]');
  if (toggleB) { onArtifactSlotToggleClick(Number(toggleB.getAttribute('data-art-toggle')) === 2 ? 2 : 1); return; }
  const lockSlotB = ev.target.closest('[data-art-lock-slot]');
  if (lockSlotB) { onArtifactSlotLockClick(Number(lockSlotB.getAttribute('data-art-lock-slot')) === 2 ? 2 : 1); return; }
  const rerollB = ev.target.closest('[data-art-reroll]');
  if (rerollB) { onArtifactRerollClick(Number(rerollB.getAttribute('data-art-reroll')) === 2 ? 2 : 1); return; }
  const pullB = ev.target.closest('[data-art-pull]');
  if (pullB) {
    if (artifact.pending) { showArtifactChoiceModal(); return; }
    artifactRerollTarget = 0;
    onArtifactPullClick();
    return;
  }
  const tgtB = ev.target.closest('[data-art-lockslot]');
  if (tgtB) { doArtifactSetLockSlot(Number(tgtB.getAttribute('data-art-lockslot')) === 2 ? 2 : 1); return; }
}

/* 🔒 슬롯 카드 안의 '🔒 효과 고정 OFF / 🔓 효과 고정 ON' — 한 번에 한 슬롯만 고정(상호 배타).
   다른 슬롯이 고정 중이면 그 카드의 고정 버튼은 비활성 → 먼저 고정을 끄고 바꿔야 한다(engine 규칙 유지) */
function onArtifactSlotLockClick(slot) {
  if (!artifactUnlocked()) return;
  if (!artifactSlotEntry(slot)) return;
  if (artifact.pending) { toast('먼저 뽑기 결과를 선택해 주세요'); return; }
  if ((artifact.pulls || 0) <= 0) { toast('아티팩트를 한 번 이상 뽑은 뒤에 고정할 수 있어요'); return; }
  if (artifact.locked) {
    if (artifactLockTargetSlot() !== slot) { toast('고정을 끈 뒤에 고정할 슬롯을 바꿀 수 있어요'); return; }
    toggleArtifactLock();
    toast('🔒 효과 고정 OFF · 다음 비용 🍗' + fmtChicken(artifactCost()));
  } else {
    if (artifactLockTargetSlot() !== slot && !setArtifactLockSlot(slot)) return;
    if (!toggleArtifactLock()) return;
    toast('🔓 효과 고정 ON · ' + slot + '번 슬롯 효과만 다시 뽑아요 · 다음 🍗' + fmtChicken(artifactCost()) + ' (×' + artifactLockMult() + ')');
  }
  keepScrollDuring(function () { renderArtifactModal(); renderAll(); renderShopArtifactCard(); });
}

/* 슬롯 카드의 활성/비활성 토글 — 효과만 잠시 멈추고 슬롯의 아티팩트 데이터는 그대로 남긴다 */
function onArtifactSlotToggleClick(slot) {
  if (!artifactUnlocked()) return;
  const entry = artifactSlotEntry(slot);
  if (!entry) return;
  const on = toggleArtifactSlotActive(slot);
  const eff = ARTIFACT_BY_ID[entry.id] || { icon: '🏵️', name: '' };
  toast(on
    ? (slot + '번 슬롯 활성 · ' + eff.icon + ' ' + eff.name + ' 효과 다시 켜짐')
    : (slot + '번 슬롯 비활성 · ' + eff.icon + ' ' + eff.name + ' 효과 잠시 멈춤 (슬롯에 그대로 남아요)'));
  keepScrollDuring(function () { renderArtifactModal(); renderAll(); renderShopArtifactCard(); });
}

/* 🔄 슬롯 카드 안의 '교체 뽑기' — 어느 슬롯을 다시 뽑는지(artifactRerollTarget)를 담아
   기존 안전 확인창(#artifactConfirmModal) → 결과 선택창(#artifactChoiceModal) 로직을 그대로 탄다. */
function onArtifactRerollClick(slot) {
  if (!artifactUnlocked()) return;
  if (artifact.pending) { showArtifactChoiceModal(); return; }
  if (!artifactSlotEntry(slot)) return;
  if (artifact.locked && artifactLockTargetSlot() !== slot) {
    toast('🔒 ' + artifactLockTargetSlot() + '번 슬롯 고정 중 — 고정을 끄면 ' + slot + '번도 다시 뽑을 수 있어요');
    return;
  }
  if (artifactHasEmptySlot() && !(artifact.locked && artifactLockTargetSlot() === slot)) {
    toast('빈 슬롯을 먼저 채워 주세요 (빈 슬롯의 🎲 뽑기)');
    return;
  }
  const cost = artifactCost();
  if ((state.chicken || 0) < cost) { toast('🍗 치킨이 부족해요 (아티팩트 🍗' + fmtChicken(cost) + ')'); return; }
  artifactRerollTarget = slot;
  onArtifactPullClick();
}

/* 🔄 뽑기 의도 슬롯 — 확인창의 '교체 대상'과 결과창에 담을 슬롯이 같은 기준을 쓴다.
   고정 ON이면 고정한 슬롯, 아니면 이번에 교체 뽑기를 누른 슬롯, 없으면 기본 대상 슬롯(1번, 고정 대상 2번이면 2번) */
function artifactPullIntentSlot() {
  if (artifact.locked) return artifactLockTargetSlot();
  if (artifactRerollTarget === 2 && artifactSlotEntry(2)) return 2;
  if (artifactRerollTarget === 1 && artifactSlotEntry(1)) return 1;
  return artifactLockTargetSlot();
}

/* 뽑기 버튼 — 선택 대기 중이면 비교창을 다시 띄우고, 빈 슬롯에 바로 장착되지 않는 뽑기라면 비용 확인창을 먼저 띄운다 */
function onArtifactPullClick() {
  if (!artifactUnlocked()) return;
  if (artifact.pending) {
    showArtifactChoiceModal();
    return;
  }
  if (artifactPullNeedsConfirm()) {
    renderArtifactConfirm();
    openModal('artifactConfirmModal');
    return;
  }
  executeArtifactPull(artifactPullIntentSlot());
}

/* 재뽑기 경고 확인창 — 현재 슬롯 효과·차감될 치킨·고정 여부와 '어느 슬롯을 교체 뽑는지'를 명확히 */
function renderArtifactConfirm() {
  const body = document.getElementById('artifactConfirmBody');
  if (!body) return;
  if (!artifactAnyEquipped()) { body.innerHTML = ''; return; }
  const cost = artifactCost();
  const lockOn = !!artifact.locked;
  const targetSlot = artifactLockTargetSlot();
  const intentSlot = lockOn ? targetSlot
    : (artifactRerollTarget === 2 && artifactSlotEntry(2) ? 2
      : (artifactRerollTarget === 1 && artifactSlotEntry(1) ? 1 : targetSlot));
  const slotCard = function (slot) {
    const e = artifactSlotEntry(slot);
    if (!e) return '';
    const eff = ARTIFACT_BY_ID[e.id] || { icon: '🏵️', name: '' };
    const isIntent = slot === intentSlot;
    return '<div class="ac-cur' + (isIntent ? ' target' : '') + '">' +
      '<div class="ac-cur-label">' + slot + '번 슬롯 · 장착 중' + (isIntent ? ' · 🔄 교체 대상' : '') + '</div>' +
      '<div class="am-cur-top"><span class="am-ico">' + eff.icon + '</span>' +
        '<span class="am-name">' + eff.name + '</span>' + artifactTierBadge(e.tier) +
        '<span class="am-val">' + artifactValText(e.id, e.val) + '</span></div>' +
      '<div class="am-eff">' + artifactEffectText(e.id, e.val) + '</div>' +
    '</div>';
  };
  const te = artifactSlotEntry(targetSlot);
  const teff = te ? ARTIFACT_BY_ID[te.id] : null;
  const two = artifact.slot2Unlocked;
  body.innerHTML =
    '<div class="ac-target">🔄 <b>' + intentSlot + '번 슬롯</b> 교체 뽑기</div>' +
    slotCard(1) + slotCard(2) +
    '<div class="ac-warn">뽑기 비용이 먼저 차감돼요. 뽑은 뒤 ' + (two
      ? intentSlot + '번 슬롯과 새 결과만 비교해 <b>기존 아티팩트 유지</b> · <b>새로운 아티팩트 교체</b> 중에서 고를 수 있어요.'
      : '기존 효과와 새 효과를 비교해 <b>기존 아티팩트 유지</b> 또는 <b>새로운 아티팩트 교체</b>를 고를 수 있어요.') + '</div>' +
    '<div class="ac-row"><span>차감될 치킨</span><b>🍗 ' + fmtChicken(cost) + '</b></div>' +
    '<div class="ac-row"><span>🔒 종류 고정</span><b>' + (lockOn
      ? ('ON · ×' + artifactLockMult() + ' (' + targetSlot + '번 슬롯 ' + (teff ? teff.icon + ' ' + teff.name : '') + '만 다시 뽑아요)')
      : 'OFF · 아무 효과나 나와요 (이미 장착된 효과는 제외)') + '</b></div>' +
    (lockOn ? '<div class="ac-sub">뽑은 뒤 다음 비용은 🍗' + fmtChicken(ARTIFACT_BASE_COST * (artifactLockMult() + 1)) + ' (×' + (artifactLockMult() + 1) + ') 이 돼요.</div>' : '');
  const execBtn = document.getElementById('artifactConfirmExecBtn');
  if (execBtn) {
    execBtn.textContent = '재뽑기 · 🍗' + fmtChicken(cost);
    execBtn.disabled = state.chicken < cost;
  }
}

/* 재뽑기 결과 비교 카드 한 장 — 이전 효과(왼쪽) · 새로 뽑은 효과(오른쪽) */
function artifactCompareCardHtml(label, entry, cls) {
  if (!entry) {
    return '<div class="ac-card ' + cls + '">' +
      '<div class="ac-card-label">' + label + '</div>' +
      '<div class="ac-card-empty">빈 슬롯</div>' +
    '</div>';
  }
  const eff = ARTIFACT_BY_ID[entry.id] || { icon: '🏵️', name: '' };
  return '<div class="ac-card ' + cls + '">' +
    '<div class="ac-card-label">' + label + '</div>' +
    '<div class="ac-card-top"><span class="am-ico">' + eff.icon + '</span>' +
      '<span class="am-name">' + eff.name + '</span></div>' +
    '<div class="ac-card-meta">' + artifactTierBadge(entry.tier) +
      '<span class="am-val">' + artifactValText(entry.id, entry.val) + '</span></div>' +
    '<div class="ac-card-eff">' + artifactEffectText(entry.id, entry.val) + '</div>' +
  '</div>';
}

/* 결과창에 보여 줄 슬롯 — 재뽑기 때 처음 선택한 슬롯(저장값 pendingSlot).
   예전 저장값 등 기록이 없으면 UI 선택(artifactRerollTarget) · 고정 슬롯 · 같은 효과 순서로 되짚는다 */
function artifactChoiceTargetSlot() {
  const pend = artifact.pending;
  if (!pend) return 1;
  if (artifact.pendingSlot === 2 && artifactSlotEntry(2)) return 2;
  if (artifact.pendingSlot === 1 && artifactSlotEntry(1)) return 1;
  if (artifactRerollTarget === 2 && artifactSlotEntry(2)) return 2;
  if (artifactRerollTarget === 1 && artifactSlotEntry(1)) return 1;
  if (artifact.locked) return artifactLockTargetSlot();
  if (artifact.current && pend.id === artifact.current.id) return 1;
  if (artifact.equipped2 && pend.id === artifact.equipped2.id) return 2;
  return artifactLockTargetSlot();
}

/* 재뽑기 결과창 — 처음 선택한 슬롯(지금 장착 중, 왼쪽)과 새로 뽑은 결과(오른쪽)만 비교하고
   왼쪽 '기존 아티팩트 유지' · 오른쪽 '새로운 아티팩트 교체' 2개만 고른다 */
/* 20261229-1: 결과 선택창 버튼을 비교 카드와 같은 좌우 순서로 — 왼쪽 '기존 아티팩트 유지' · 오른쪽 '새로운 아티팩트 교체' */
function renderArtifactChoice() {
  const body = document.getElementById('artifactChoiceBody');
  if (!body) return;
  const pend = artifact.pending;
  if (!pend) { body.innerHTML = ''; return; }
  const slot = artifactChoiceTargetSlot();
  const cur = artifactSlotEntry(slot);
  const other = slot === 1 ? artifact.equipped2 : artifact.current;
  const canReplace = !(other && other.id === pend.id);              /* 같은 효과끼리 중복 장착 불가 */
  const slotLabel = slot + '번 슬롯 (지금)';
  const html = '<div class="ac-compare">' +
      artifactCompareCardHtml(slotLabel, cur, 'old') +
      artifactCompareCardHtml('새로 뽑은 결과', pend, 'new') +
    '</div>' +
    '<div class="ac-cost-note">뽑기 비용은 이미 차감됐어요.</div>' +
    (canReplace ? '' : '<div class="ac-dupe-note">🔁 같은 효과는 두 슬롯에 함께 장착할 수 없어요.</div>');
  body.innerHTML = html;
  const actions = document.getElementById('artifactChoiceActions');
  if (actions) actions.classList.remove('two');
  const take = document.getElementById('artifactTakeBtn');
  const keep = document.getElementById('artifactKeepBtn');
  if (take) { take.textContent = '새로운 아티팩트 교체'; take.disabled = !canReplace; take.classList.add('btn-1'); }
  if (keep) keep.textContent = '기존 아티팩트 유지';
}

function showArtifactChoiceModal() {
  if (!artifact.pending) return;
  renderArtifactChoice();
  openModal('artifactChoiceModal');
}

/* 선택 처리 — choice: 'slot1'(1번 슬롯 새로운 아티팩트로 교체) / 'slot2'(2번 슬롯 새로운 아티팩트로 교체) / 'keep'(기존 아티팩트 유지) */
function onArtifactChoice(choice) {
  if (!artifact.pending) return;
  const targetSlot = artifactChoiceTargetSlot();
  const pend = artifact.pending;
  const peff = ARTIFACT_BY_ID[pend.id] || { icon: '🏵️', name: '' };
  /* 꺼 둔 슬롯에 새 아티팩트가 들어가면 활성으로 다시 켜진다 — 토스트에 안내 */
  const wasOff = (choice === 'slot1' || choice === true) ? !!artifact.disabled[0]
    : (choice === 'slot2' ? !!artifact.disabled[1] : false);
  if (!resolveArtifactChoice(choice)) {
    toast('🔁 같은 효과는 두 슬롯에 함께 장착할 수 없어요');
    return;
  }
  artifactRerollTarget = 0;
  closeModal('artifactChoiceModal');
  keepScrollDuring(function () {
    renderAll();
    if (document.getElementById('artifactModal').classList.contains('show')) renderArtifactModal();
    renderShopArtifactCard();
  });
  if (choice === 'slot1' || choice === true) {
    toast('🏵️ 새로운 아티팩트 교체! · 1번 슬롯 · ' + peff.icon + ' ' + peff.name + ' ' +
      artifactTierDef(pend.tier).name + ' ' + artifactValText(pend.id, pend.val) + (wasOff ? ' · 활성으로 전환' : ''));
  } else if (choice === 'slot2') {
    toast('🏵️ 새로운 아티팩트 교체! · 2번 슬롯 · ' + peff.icon + ' ' + peff.name + ' ' +
      artifactTierDef(pend.tier).name + ' ' + artifactValText(pend.id, pend.val) + (wasOff ? ' · 활성으로 전환' : ''));
  } else {
    const kept = [artifact.current, artifact.equipped2].filter(Boolean).map(function (e) {
      const ef = ARTIFACT_BY_ID[e.id] || { icon: '🏵️', name: '' };
      return ef.icon + ' ' + ef.name;
    });
    toast('↩️ 기존 아티팩트 유지 — 새 결과를 버리고 ' + targetSlot + '번 슬롯 그대로' + (kept.length ? ' · ' + kept.join(' / ') : ''));
  }
}

/* 🔓 2번째 슬롯 열기 — engine 에서 차감·저장 후 화면 갱신 */
function doArtifactUnlockSlot2() {
  if (!artifactUnlockSlot2()) return;
  keepScrollDuring(function () {
    renderAll();
    if (document.getElementById('artifactModal').classList.contains('show')) renderArtifactModal();
    renderShopArtifactCard();
  });
}

/* 🔒 고정 대상 슬롯 변경 */
function doArtifactSetLockSlot(slot) {
  if (!setArtifactLockSlot(slot)) return;
  keepScrollDuring(function () {
    renderAll();
    if (document.getElementById('artifactModal').classList.contains('show')) renderArtifactModal();
    renderShopArtifactCard();
  });
}

/* 해금 순간 1회 자동 팝업 — renderAll() 끝에서 매번 안전 체크한다 */
function checkArtifactUnlockPopup() {
  if (!artifactUnlocked() || artifact.seenUnlock) return false;
  artifact.seenUnlock = true;
  saveArtifact();
  renderArtifactPanel();
  openModal('artifactUnlockModal');
  return true;
}

/* 내 스펙 내역 — 해금 후에만 아티팩트 섹션을 추가한다 (1·2번 슬롯 모두 표시) */
function artifactSpecSectionHtml() {
  if (!artifactUnlocked()) return '';
  let rows = '';
  const slotRow = function (slot) {
    const e = artifactSlotEntry(slot);
    if (!e) return '';
    const eff = ARTIFACT_BY_ID[e.id] || { icon: '🏵️', name: '' };
    const enabled = artifactSlotEnabled(slot);
    return '<div class="spec-row"><span>' + slot + '번 · ' + eff.icon + ' ' + eff.name + ' ' + artifactTierBadge(e.tier) + (enabled ? '' : ' <span class="spec-art-off">꺼짐</span>') + '</span><b>' + artifactValText(e.id, e.val) + '</b></div>' +
      '<div class="spec-art-eff">' + artifactEffectText(e.id, e.val) + '</div>';
  };
  const r1 = slotRow(1), r2 = slotRow(2);
  if (!r1 && !r2) {
    rows += '<div class="spec-row"><span>장착 중인 아티팩트 없음</span><b>—</b></div>';
  } else {
    rows += r1 + r2;
    if (artifact.slot2Unlocked && !artifact.equipped2) {
      rows += '<div class="spec-row"><span>2번 슬롯 · 비어 있음</span><b>—</b></div>';
    }
  }
  if (!artifact.slot2Unlocked) {
    rows += '<div class="spec-row"><span>2번 슬롯 · 잠김</span><b>🍗 ' + fmtChicken(ARTIFACT_SLOT2_COST) + '</b></div>';
  }
  const cnt = (artifact.current ? 1 : 0) + (artifact.equipped2 ? 1 : 0);
  rows += '<div class="spec-row"><span>총 뽑기 · 최고 등급</span><b>' + (artifact.pulls || 0) + '회 · ' +
    (artifact.bestTier > 0 ? artifactTierBadge(artifact.bestTier) : '—') + '</b></div>';
  return '<div class="spec-section artifact-spec-sec">' +
    '<div class="spec-sec-head"><span>🏵️ 아티팩트</span><span class="spec-badge">' +
      (cnt > 0 ? (cnt + ' / ' + (artifact.slot2Unlocked ? 2 : 1) + '슬롯') : '미보유') + '</span></div>' + rows + '</div>';
}

/* ================= 🏺 유물 목록 (2026-12-15 개편) =================
   이 화면은 유물 목록에만 집중한다 — 🍗 유물 뽑기 패널과 보유 치킨 표시는 여기서 뺐다.
   (뽑기 기능 자체는 🎰 가챠 탭과 🍗 치킨 상점에 그대로 있다.)
   여기서 하는 일: 유형·발동 태그, 유물별 상세 스펙(지금·다음·성장), 정렬 선택, 장착·해제·승급. */

function renderRelicModal() {
  const ownText = document.getElementById('relicOwnText');
  if (ownText) ownText.textContent = '보유 ' + relicUnlockedCount() + ' / ' + RELICS.length + '종';
  renderRelicSlotSummary();
  renderRelicSortBar();
  renderRelicList();
}

/* 🏺 장착 슬롯 줄 — 누르면 그 자리에서 해제 */
function renderRelicSlotSummary() {
  const sumEl = document.getElementById('relicSlotSummary');
  if (!sumEl) return;
  const eqIds = equippedRelicIds();
  const maxS = relicUnlockedSlots();
  const unlockTexts = ['', 'ST.10', 'ST.20'];
  const chips = [];
  for (let i = 0; i < RELIC_MAX_SLOTS; i++) {
    if (i >= maxS) {
      chips.push('<div class="relic-sum-chip lock"><span>🔒 슬롯' + (i + 1) + '</span><span>' + unlockTexts[i] + '</span></div>');
    } else if (eqIds[i]) {
      const d = RELIC_BY_ID[eqIds[i]];
      chips.push('<button class="relic-sum-chip on" data-sumunequip="' + eqIds[i] + '"><span>' + d.icon + ' ' + d.name + '</span><span>×</span></button>');
    } else {
      chips.push('<div class="relic-sum-chip"><span>🏺 슬롯' + (i + 1) + '</span><span>빈칸</span></div>');
    }
  }
  sumEl.innerHTML = chips.join('');
  sumEl.querySelectorAll('[data-sumunequip]').forEach(function (b) {
    b.addEventListener('click', function () { relicAction('unequip', b.getAttribute('data-sumunequip')); });
  });
}

/* 정렬 바 — 지금 정렬 이름과 [모두 펼치기/접기]를 한 줄에 */
function renderRelicSortBar() {
  const def = relicSortDef(relicSort);
  const nameEl = document.getElementById('relicSortName');
  if (nameEl && nameEl.textContent !== def.name) nameEl.textContent = def.name;
  const btn = document.getElementById('relicSortBtn');
  if (btn) {
    btn.classList.toggle('open', relicSortOpen);
    btn.setAttribute('aria-expanded', relicSortOpen ? 'true' : 'false');
  }
  const allOpen = RELICS.every(function (d) { return !!relicDetailOpen[d.id]; });
  const allBtn = document.getElementById('relicDetailAllBtn');
  if (allBtn) {
    const txt = allOpen ? '모두 접기' : '모두 펼치기';
    if (allBtn.textContent !== txt) allBtn.textContent = txt;
    allBtn.classList.toggle('on', allOpen);
  }
  const menu = document.getElementById('relicSortMenu');
  if (!menu) return;
  if (!relicSortOpen) {
    if (menu.innerHTML) menu.innerHTML = '';
    menu.classList.remove('show');
    return;
  }
  menu.classList.add('show');
  menu.innerHTML = RELIC_SORTS.map(function (s) {
    const on = s.key === relicSort;
    return '<button class="rl-sort-row' + (on ? ' on' : '') + '" type="button" role="option"' +
      ' aria-selected="' + (on ? 'true' : 'false') + '" data-sort="' + s.key + '">' +
      '<span class="rl-sr-name">' + (on ? '✓ ' : '') + s.name + '</span>' +
      '<span class="rl-sr-hint">' + s.hint + '</span></button>';
  }).join('');
}

/* 목록 — 유물 1줄 + (펼치면) 상세 스펙. 유형순일 때는 유형 머리줄을 끼운다. */
function renderRelicList() {
  const list = document.getElementById('relicList');
  if (!list) return;
  const eqIds = equippedRelicIds();
  const rows = RELICS.map(function (def, i) {
    const lv = relicLv(def.id);
    const has = lv > 0;
    return {
      def: def,
      idx: i,
      has: has,
      isOn: eqIds.indexOf(def.id) >= 0,
      promotable: has && relicCanPromote(def.id),
      maxed: has && relicIsMaxed(def.id)
    };
  });
  const sorted = relicSortRows(rows);

  const items = [];
  let lastKind = null;
  for (const r of sorted) {
    if (relicSort === 'kind') {
      const k = relicKindOf(r.def.id);
      if (k.key !== lastKind) {
        lastKind = k.key;
        const group = sorted.filter(function (x) { return relicKindOf(x.def.id).key === k.key; });
        const owned = group.filter(function (x) { return x.has; }).length;
        items.push({
          key: 'grp:' + k.key,
          cls: 'rl-group',
          html: '<span class="rl-g-ico">' + k.icon + '</span>' +
            '<span class="rl-g-name">' + k.name + '</span>' +
            '<span class="rl-g-cnt">' + owned + '/' + group.length + '</span>'
        });
      }
    }
    items.push(relicRowItem(r));
  }
  patchList(list, items);
  updateRelicPromoteButtons();
}

/* 정렬 — 기본(승급 우선)은 예전 그대로, 나머지는 고른 기준으로 */
function relicSortRows(rows) {
  const list = rows.slice();
  const grade = function (r) { return r.has ? relicGradeOf(r.def.id) : 1; };
  const total = function (r) { return r.has ? relicTotalLvOf(r.def.id) : 0; };
  if (relicSort === 'gradeDesc') {
    list.sort(function (a, b) {
      return (grade(b) - grade(a)) || (total(b) - total(a)) || (a.idx - b.idx);
    });
  } else if (relicSort === 'gradeAsc') {
    list.sort(function (a, b) {
      return (grade(a) - grade(b)) || (total(a) - total(b)) || (a.idx - b.idx);
    });
  } else if (relicSort === 'kind') {
    list.sort(function (a, b) {
      return (relicKindIndex(a.def.id) - relicKindIndex(b.def.id)) ||
        (grade(b) - grade(a)) || (total(b) - total(a)) || (a.idx - b.idx);
    });
  } else if (relicSort === 'level') {
    list.sort(function (a, b) {
      return ((b.has ? 1 : 0) - (a.has ? 1 : 0)) || (total(b) - total(a)) || (a.idx - b.idx);
    });
  } else {
    /* ⬆️ 승급 가능 → 장착중 → 보유 → 미보유 (묶음 안은 기존 순서 그대로) */
    list.sort(function (a, b) { return relicRowRank(a) - relicRowRank(b); });
  }
  return list;
}

/* 목록 정렬 순위 — 0: 승급 가능 · 1: 장착중 · 2: 보유 · 3: 미보유 */
function relicRowRank(r) {
  if (r.promotable) return 0;
  if (r.isOn) return 1;
  return r.has ? 2 : 3;
}

/* 유물 1개 = 1줄(아이콘·이름·등급·Lv·효과·버튼) + 펼친 상세 */
function relicRowItem(r) {
  const def = r.def;
  const id = def.id;
  const open = !!relicDetailOpen[id];
  const cls = 'relic-card' + (r.isOn ? ' on' : '') + (r.has ? '' : ' locked') +
    (r.promotable ? ' can-up' : '') + (open ? ' open' : '');

  let tag = '';
  if (!r.has) tag = '<span class="rc-tag lock">🔒 미보유</span>';
  else if (r.maxed) tag = '<span class="rc-tag max">🏆 최고</span>';

  /* 효과는 한 줄 요약 — 승급 줄은 버튼 자리를 내주기 위해 숨긴다 (펼치면 상세에 다 나온다) */
  const eff = (r.promotable && !open) ? '' : relicShort(def, r.has ? relicEffLv(id) : 1);

  let btns = '';
  if (r.has) {
    const eqBtn = r.isOn
      ? '<button class="btn rc-btn rc-btn-off" data-act="unequip" data-id="' + id + '">해제</button>'
      : '<button class="btn btn-1 rc-btn" data-act="equip" data-id="' + id + '">장착</button>';
    const upBtn = r.promotable
      ? (function () {
          const upCost = relicNextGradeCost(id);
          return '<button class="btn rc-btn rc-btn-up" data-act="promote" data-id="' + id + '"' +
            ((state.chicken || 0) < upCost ? ' disabled' : '') + '>⬆️ 🍗' + upCost + '</button>';
        })()
      : '';
    /* ⬆️ 승급은 줄의 맨 오른쪽 끝 — 장착/해제 버튼이 있어도 승급이 가장 오른쪽 */
    btns = '<div class="rc-btns">' + eqBtn + upBtn + '</div>';
  }

  return {
    key: id,
    cls: cls,
    html:
      '<div class="rc-line" data-relicrow="' + id + '">' +
        '<span class="rc-ico">' + def.icon + '</span>' +
        '<span class="rc-name">' + def.name + '</span>' +
        (r.has ? relicGradeBadgeHTML(id) + '<span class="rc-lv">' + relicLvShort(id) + '</span>' : '') +
        (eff ? '<span class="rc-eff">' + eff + '</span>' : '') +
        tag +
        '<span class="rc-caret' + (open ? ' up' : '') + '" aria-hidden="true">▾</span>' +
        btns +
      '</div>' +
      (open ? relicSpecHtml(r) : '')
  };
}

/* 상세 스펙 — 유형·발동 방식, 지금 효과, 다음 레벨(또는 승급), 일반 Lv.1 → 전설 Lv.10 성장 폭 */
function relicSpecHtml(r) {
  const def = r.def;
  const id = def.id;
  const kind = relicKindOf(id);
  const fire = relicFireOf(id);
  const has = r.has;
  const g = has ? relicGradeOf(id) : 1;
  const gdef = relicGradeDef(g);
  const lv = has ? relicEffLv(id) : 1;

  const tags =
    '<span class="rl-tag knd">' + kind.icon + ' ' + kind.name + '</span>' +
    '<span class="rl-tag fire ' + fire.key + '">' + fire.icon + ' ' + fire.name + '</span>' +
    (has
      ? '<span class="rl-tag grd ' + gdef.cls + '">' + gdef.name + ' · Lv.' + lv + '/' + RELIC_MAX_LV + '</span>'
      : '<span class="rl-tag lock">🔒 미보유</span>');

  const now = has
    ? def.desc(lv, g)
    : ('Lv.1 로 얻으면 — ' + def.desc(1, 1));

  let next;
  if (!has) {
    next = 'Lv.2 · ' + def.brief(2);
  } else if (lv >= RELIC_MAX_LV) {
    if (r.promotable) {
      const ng = relicGradeDef(g + 1);
      next = '⬆️ ' + ng.name + ' 승급 → Lv.1 · ' + def.desc(1, g + 1) +
        ' · 🍗' + relicNextGradeCost(id);
    } else {
      next = '최고 등급 · 최대 효과';
    }
  } else {
    next = 'Lv.' + (lv + 1) + ' · ' + def.brief(lv + 1);
  }

  const grow = '일반 Lv.1 ' + def.vals(1, 1) + ' → 전설 Lv.' + RELIC_MAX_LV + ' ' +
    def.vals(RELIC_MAX_LV, RELIC_GRADE_MAX);

  return '<div class="rl-detail">' +
    '<div class="rl-tags">' + tags + '</div>' +
    '<div class="rl-spec now"><span class="rl-k">지금</span><span class="rl-v">' + now + '</span></div>' +
    '<div class="rl-spec"><span class="rl-k">다음</span><span class="rl-v">' + next + '</span></div>' +
    '<div class="rl-spec grow"><span class="rl-k">성장</span><span class="rl-v">' + grow + '</span></div>' +
  '</div>';
}

/* 줄을 눌러 상세를 펼치고 접는다 — 버튼(장착·해제·승급)은 그대로 동작 */
function relicToggleDetail(id) {
  if (!RELIC_BY_ID[id]) return;
  if (relicDetailOpen[id]) delete relicDetailOpen[id];
  else relicDetailOpen[id] = true;
  renderRelicSortBar();
  renderRelicList();
}

/* 모두 펼치기 / 모두 접기 */
function relicToggleAllDetail() {
  const allOpen = RELICS.every(function (d) { return !!relicDetailOpen[d.id]; });
  for (const d of RELICS) {
    if (allOpen) delete relicDetailOpen[d.id];
    else relicDetailOpen[d.id] = true;
  }
  renderRelicSortBar();
  renderRelicList();
  if (typeof playSfxKey === 'function') playSfxKey('tap');
}

/* 정렬 선택 — 새 저장 키(ng_relic_sort_v1)에만 남긴다. 게임 저장값은 건드리지 않는다. */
function relicSortDef(key) {
  for (const s of RELIC_SORTS) if (s.key === key) return s;
  return RELIC_SORTS[0];
}

function loadRelicSort() {
  try {
    const v = localStorage.getItem(RELIC_SORT_KEY);
    for (const s of RELIC_SORTS) if (s.key === v) return s.key;
  } catch (e) {}
  return RELIC_SORTS[0].key;
}

function setRelicSort(key) {
  relicSort = relicSortDef(key).key;
  try { localStorage.setItem(RELIC_SORT_KEY, relicSort); } catch (e) {}
  relicSortOpen = false;
  renderRelicSortBar();
  renderRelicList();
  if (typeof playSfxKey === 'function') playSfxKey('tap');
}

function toggleRelicSortMenu() {
  relicSortOpen = !relicSortOpen;
  renderRelicSortBar();
  if (typeof playSfxKey === 'function') playSfxKey('tap');
}

function openRelicModal() {
  if (typeof relicFirstSlotUnlocked === 'function' && !relicFirstSlotUnlocked()) { toast('🔒 STAGE 5 클리어 후 열려요'); return; }
  if (battleInProgress()) { toast('전투 중에는 유물을 바꿀 수 없어요'); return; }
  relicSortOpen = false;
  renderRelicModal();
  openModal('relicModal');
}

/* 1회/5회 뽑기 버튼 안의 비용 표시를 현재 누적 레벨 기준으로 다시 쓴다.
   풀이 비었을 때(모든 유물 만렙)는 1회·5회 모두 '🏆 만렙'으로 통일한다 — 1회만 기본가가 남아 불일치하던 것 방지. */
function relicCostLabels() {
  const empty = relicPullRemainingLv() <= 0;
  const c1 = empty ? null : relicPullNeed(1);
  const c5 = empty ? null : relicPullNeed(5);
  const sets = [
    ['gachaRelicCost1', c1], ['gachaRelicCost5', c5],
    ['shopRelicCost1', c1],  ['shopRelicCost5', c5]
  ];
  for (const s of sets) {
    const el = document.getElementById(s[0]);
    if (!el) continue;
    const txt = s[1] === null ? '🏆 만렙' : ('🍗 ' + s[1]);
    if (el.textContent !== txt) el.textContent = txt;
  }
}

function themeOrb() {
  if (isPulling) return;
  const orb = document.getElementById('orbCore');
  orb.style.background = 'radial-gradient(circle at 34% 26%, #4c4c55 0%, #2b2b32 46%, #121216 78%)';
  orb.style.boxShadow = 'inset 0 1px 1px rgba(255,255,255,0.20), inset 0 -8px 14px rgba(0,0,0,0.65)';
}

function showJackpotBanner(rank) {
  const banner = document.getElementById('jackpotBanner');
  const colors = {
    4: '#fbbf24',
    5: '#5eead4',
    6: '#34d399',
    7: '#7dd3fc',
    8: '#c4b5fd',
    9: '#fb7185',
    10: '#fbbf24'
  };
  banner.style.borderColor = colors[rank] || colors[6];
  banner.style.background = '#202028';
  banner.style.boxShadow = '0 18px 48px rgba(0,0,0,0.66)';
  banner.textContent = rank === 10 ? '👑 챌린저 잭팟!!' : '✨ ' + TIER_NAMES[rank] + ' 등장!';
  banner.classList.add('show');
  /* 새 배너가 뜨면 이전 배너의 숨김 예약은 취소한다 — 않으면 새 배너가 일찍 사라진다 */
  clearTimeout(jackpotTimer);
  jackpotTimer = setTimeout(function () { banner.classList.remove('show'); }, 1350);
}

/* 50회처럼 결과가 많을 때 맨 위 한 줄 — 장수 · NEW · 티어별 개수 */
function pullSummaryHTML(drops) {
  const newCnt = drops.filter(function (d) { return d.isNew; }).length;
  const byRank = {};
  drops.forEach(function (d) { byRank[d.item.rank] = (byRank[d.item.rank] || 0) + 1; });
  const ranks = Object.keys(byRank).map(Number).sort(function (a, b) { return b - a; });
  const chips = ranks.map(function (r) {
    return '<span class="rs-chip' + (r >= 7 ? ' hi' : '') + '">' + TIER_NAMES[r] + ' ×' + byRank[r] + '</span>';
  }).join('');
  return '<span class="rs-head">📦 ' + drops.length + '장' +
    (newCnt ? ' · <b>NEW ' + newCnt + '장</b>' : '') + '</span>' + chips;
}

/* ============================================================================
   ✨ 뽑기 결과 — 1장씩 늦게 그리면, 그 사이 다시 뽑았을 때 **이전 뽑기의 남은 타이머**가
   새 그리드에 옛 카드를 더 그려 넣어 결과가 섮인다. 그래서 그릴 때마다 번호(seq)를 올리고
   예약된 그리기는 자기 번호일 때만 실행한다 (늦은 그리기는 조용히 버린다).
   ============================================================================ */
let resultsSeq = 0;

function renderResults(drops) {
  const grid = document.getElementById('resultsGrid');
  resultsSeq += 1;
  const seq = resultsSeq;
  /* 결과를 비우기 전에 지금 높이를 minHeight로 잠시 잡아 둔다 — innerHTML='' 로 그리드가
     0px로 줄면 문서 높이도 줄어 브라우저가 scrollY를 위로 끌어올려(연타할수록 맨 위로 튄다).
     연타 중 아직 다 못 그린 이전 결과의 높이도 함께 지켜 준다. */
  const prevH = Math.max(grid.offsetHeight, parseFloat(grid.style.minHeight) || 0);
  if (prevH > 0) grid.style.minHeight = prevH + 'px';
  grid.innerHTML = '';
  const sorted = drops.slice().sort(function (a, b) { return b.item.rank - a.item.rank; });
  const many = drops.length > 10;
  /* 카드를 다 그린 뒤(더 새로운 뽑기가 끼어들지 않았을 때만) 높이 고정을 푼다.
     더 짧은 결과로 바뀌어 문서가 줄어도 보던 위치는 최대한 그대로 둔다. */
  const releaseHeight = function () {
    if (seq !== resultsSeq) return;
    if (!grid.style.minHeight) return;
    const y = window.scrollY || window.pageYOffset || 0;
    grid.style.minHeight = '';
    void grid.offsetHeight;   /* 바뀐 높이로 레이아웃을 먼저 확정 */
    if ((window.scrollY || window.pageYOffset || 0) !== y) window.scrollTo(0, y);
  };
  const makeCard = function (d) {
    if (seq !== resultsSeq) return;   /* 더 새로운 결과가 이미 그려졌으면 버린다 */
    const card = document.createElement('div');
    card.className = 'g-card tier-' + d.item.rank;
    card.innerHTML =
      (d.isNew ? '<span class="new-tag">NEW!</span>' : '') +
      (d.tierUp ? '<span class="up-tag">⬆️ 승급!</span>' : '') +
      '<span class="tier-badge bg-' + d.item.rank + '">' + TIER_NAMES[d.item.rank] + '</span>' +
      '<div class="card-emoji">' + d.item.icon + '</div>' +
      '<div class="card-name">' + d.item.name + '</div>' +
      '<div class="card-sub">' + (d.isNew ? '+' + fmt(d.item.gps) + '/s' : '★' + d.lv + ' 강화!' + (d.starDouble ? ' 🎲★+2' : '')) + '</div>';
    grid.appendChild(card);
  };
  if (many) {
    /* 50회 — 요약 한 줄 + 50장을 기다림 없이 한 번에 그린다(카드마다 45ms 씩 늘리면 2초 넘게 빈다) */
    const sum = document.createElement('div');
    sum.className = 'results-summary';
    sum.innerHTML = pullSummaryHTML(drops);
    grid.appendChild(sum);
  }
  if (ecoMode || many) {
    sorted.forEach(makeCard);
    releaseHeight();
    return;
  }
  if (!sorted.length) { releaseHeight(); return; }
  sorted.forEach(function (d, idx) {
    setTimeout(function () {
      makeCard(d);
      if (idx === sorted.length - 1) releaseHeight();
    }, idx * 45);
  });
}

function playPullFx(bestRank, drops, mk, pityTriggered) {
  const m = MACHINES[mk];
  const minFxRank = Math.max(1, (m ? m.maxRank : 6) - 2);
  const fxLevel = bestRank >= minFxRank ? (bestRank - minFxRank + 1) : 0;

  const orb = document.getElementById('orbCore');
  orb.style.background = '';
  orb.style.boxShadow = '';
  orb.classList.add('charging');

  if (fxLevel >= 3) orb.classList.add('glow-omega');
  else if (fxLevel >= 2) orb.classList.add('glow-ultra');
  else if (fxLevel >= 1) orb.classList.add('glow-high');

  playTone(fxLevel >= 2 ? 420 : 280, 0.1, 'triangle', 0.08);

  setTimeout(function () {
    orb.classList.remove('charging', 'glow-high', 'glow-ultra', 'glow-omega');

    if (fxLevel >= 1 && !ecoMode) {
      document.body.classList.remove('shake');
      void document.body.offsetWidth;
      document.body.classList.add('shake');
      flashScreen();
      spawnParticles(
        fxLevel >= 3
          ? ['#c2686b', '#d8b06a', '#7fb79a', '#d4d4d8', '#b4a8d0', '#ffffff']
          : fxLevel >= 2
            ? ['#a8b6c8', '#b4a8d0', '#ffffff']
            : ['#5f9e86', '#d8b06a', '#ffffff'],
        fxLevel >= 3 ? 140 : fxLevel >= 2 ? 85 : 55
      );
      playTone(fxLevel >= 3 ? 988 : fxLevel >= 2 ? 880 : 660, 0.3, 'sine', 0.15);
      showJackpotBanner(bestRank);
    } else {
      spawnParticles(['#d4d4d8', '#b4a8d0'], 16);
      playTone(520, 0.1, 'sine', 0.06);
    }

    renderResults(drops);
    isPulling = false;
    renderAll();
    const upCount = drops.filter(function (d) { return d.tierUp; }).length;
    if (pityTriggered && upCount > 0) toast('🎯 천장 발동! ' + MACHINES[mk].pityName + ' 확정 · ⬆️ 티어 승급 ' + upCount + '장');
    else if (pityTriggered) toast('🎯 천장 발동! ' + MACHINES[mk].pityName + ' 확정');
    else if (upCount > 0) toast('⬆️ 아티팩트 티어 승급! ' + upCount + '장이 +1 티어로 올라갔어요');
  }, fxLevel >= 1 ? 160 : 120);
}

/* ---------- 🎰 가챠 서브탭 (전체 · 카드 · 강화 · 유물 · 슬롯) ---------- */
const GACHA_SUB_KEYS = ['all', 'card', 'stat', 'relic', 'slot'];

/* 서브탭 상태를 화면에 반영: 활성 버튼 표시 + 해당 블럭만 남기고 구분선은 전체에서만 */
function syncGachaSub() {
  const view = document.getElementById('viewGacha');
  if (!view) return;
  if (GACHA_SUB_KEYS.indexOf(gachaSubTab) < 0) gachaSubTab = 'all';
  const wrap = document.getElementById('gachaSubTabs');
  if (wrap && wrap.querySelectorAll) {
    wrap.querySelectorAll('[data-gacha-sub]').forEach(function (b) {
      const on = b.getAttribute('data-gacha-sub') === gachaSubTab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  const all = gachaSubTab === 'all';
  const card = view.querySelector ? view.querySelector('.machine-panel') : null;
  const stat = document.getElementById('statPanel');
  const relic = document.getElementById('gachaRelicBar');
  const slot = document.getElementById('slotPanel');
  if (card) card.classList.toggle('hidden', !all && gachaSubTab !== 'card');
  if (stat) stat.classList.toggle('hidden', !all && gachaSubTab !== 'stat');
  if (relic) relic.classList.toggle('hidden', !all && gachaSubTab !== 'relic');
  if (slot) slot.classList.toggle('hidden', !all && gachaSubTab !== 'slot');
  if (view.querySelectorAll) {
    view.querySelectorAll('.gacha-divider').forEach(function (d) {
      d.classList.toggle('hidden', !all);
    });
  }
  syncArtifactPanelVisibility();   /* 🏵️ 아티팩트 패널은 해금 후 '전체'·'유물' 서브탭에서만 */
}

function renderGacha() {
  const m = MACHINES[state.machine];
  const unlocked = isMachineUnlocked(state.machine);

  for (const k of MACHINE_ORDER) {
    const tab = document.querySelector('.m-tab[data-m="' + k + '"]');
    if (!tab) continue;
    const active = k === state.machine;
    const tabOpen = isMachineUnlocked(k);
    tab.classList.toggle('active', active);
    tab.classList.toggle('locked', !tabOpen);
    tab.style.borderColor = '';
    tab.style.boxShadow = '';
    const ico = tab.querySelector('.m-ico');
    if (ico) ico.textContent = tabOpen ? MACHINES[k].icon : '🔒';
    const sub = document.getElementById('sub-' + k);
    if (sub) sub.textContent = tabOpen
      ? state.pulls[k] + '회 · P' + Math.min(state.pity[k], machinePityMax(k)) + '/' + machinePityMax(k)
      : 'STAGE ' + machineUnlockStage(k);
  }

  document.getElementById('pityLabel').textContent = '🎯 ' + m.pityName + ' 천장';
  const pityCap = machinePityMax(state.machine);
  document.getElementById('pityText').textContent = Math.min(state.pity[state.machine], pityCap) + ' / ' + pityCap;
  document.getElementById('pityBar').style.width = Math.min(100, (state.pity[state.machine] / pityCap) * 100) + '%';
  const gachaDiscPct = Math.round((1 - artifactGachaCostMult()) * 100);
  document.getElementById('machineNote').textContent =
    m.name + ' · 티어 ' + m.minRank + '~' + m.maxRank + ' · 천장 ' + pityCap + '회 ' + m.pityName +
    ' · 뽑을수록 +2.5%, 50번 뽑은 뒤(52회째)부터 +1.2%' +
    (gachaDiscPct > 0 ? ' · 🏵️ 비용 -' + gachaDiscPct + '%' : '') +
    (unlocked ? '' : ' · 🔒 STAGE ' + machineUnlockStage(state.machine) + ' 클리어 후 해금');
  const gachaHelpMachine = document.getElementById('gachaHelpMachine');
  if (gachaHelpMachine) {
    const gmTxt = '지금 기계: ' + m.name + ' · 티어 ' + m.minRank + '~' + m.maxRank + ' · 천장 ' + pityCap + '회 ' + m.pityName + ' 확정' +
      (unlocked ? '' : ' · 🔒 STAGE ' + machineUnlockStage(state.machine) + ' 클리어 후 해금');
    if (gachaHelpMachine.textContent !== gmTxt) gachaHelpMachine.textContent = gmTxt;
  }
  document.getElementById('machineIcon').textContent = unlocked ? m.icon : '🔒';

  const miner = baseGps().miner;
  const minerEl = document.getElementById('minerLine');
  if (minerEl) {
    minerEl.innerHTML = miner
      ? '⛏ <b>' + miner.icon + ' ' + miner.name + ' +' + fmt(Math.round(itemGps(miner))) + '/s</b>'
      : '⛏ 기본 1/초';
  }

  const cs = collectionStats();
  const codexEl = document.getElementById('codexLine');
  if (codexEl) {
    codexEl.innerHTML =
      '<span class="cx-main">🃏 도감 채굴 보너스 <b>×' + (1 + cs.bonus).toFixed(2) + ' (' + fmtPct(cs.bonus) + ')</b></span>' +
      '<span class="cx-sub">' + cs.kinds + '종 ' + fmtPct(cs.kindBonus) + ' · ' + cs.stars + '★ ' + fmtPct(cs.starBonus) + '</span>';
  }

  const lockEl = document.getElementById('lockNote');
  if (lockEl) {
    if (unlocked) {
      lockEl.classList.remove('show');
      lockEl.textContent = '';
    } else {
      lockEl.textContent = '🔒 STAGE ' + machineUnlockStage(state.machine) + ' 클리어 후 해금' +
        (pve.maxCleared > 0 ? ' (현재 최고 STAGE ' + pve.maxCleared + ' 클리어)' : '');
      lockEl.classList.add('show');
    }
  }

  const c1 = getMachineCost(state.machine, 1);
  const c10 = getMachineCost(state.machine, 10);
  const c50 = getMachineCost(state.machine, 50);
  document.getElementById('cost1Text').textContent = '🍔 ' + fmt(c1);
  document.getElementById('cost10Text').textContent = '🍔 ' + fmt(c10);
  const c50El = document.getElementById('cost50Text');
  if (c50El) c50El.textContent = '🍔 ' + fmt(c50);
  updatePullButtons();

  if (!isPulling) themeOrb();
  renderStat();
  renderSlot();
  renderGachaRelic();
  renderArtifactPanel();
}

function updatePullButtons() {
  const c1 = getMachineCost(state.machine, 1);
  const c10 = getMachineCost(state.machine, 10);
  const c50 = getMachineCost(state.machine, 50);
  const locked = !isMachineUnlocked(state.machine);
  document.getElementById('pull1Btn').disabled = isPulling || locked || state.gems < c1;
  document.getElementById('pull10Btn').disabled = isPulling || locked || state.gems < c10;
  const b50 = document.getElementById('pull50Btn');
  if (b50) b50.disabled = isPulling || locked || state.gems < c50;
}

function renderTop() {
  updateBoostUI();
  updatePrestigeUI();
  updateArtifactTopIcon();
  const econ = calcEconomy();
  document.getElementById('gemText').textContent = fmt(state.gems);
  document.getElementById('gpsText').textContent = '+' + fmt(econ.gps) + ' /초';
  updateFightButtonUI();
}

/* ---------- 🍗 치킨 · 영구 채굴 배율 ---------- */
function updateBoostUI() {
  document.getElementById('chickenText').textContent = fmtChickenShort(state.chicken);

  /* 1행 = 🍔 채굴 보너스(치킨·도감), 2행 = ⚔️ 카드 전투 보너스(스탯·유물) */
  let mine = '';
  if (state.boostLv > 0) {
    mine += '<span class="boost-tag" title="치킨 채굴 보너스">🍗×' + permMult().toFixed(2) + '</span>';
  }
  const cs = collectionStats();
  if (cs.bonus > 0) {
    mine += '<span class="boost-tag codex" title="도감 채굴 보너스">🃏×' + (1 + cs.bonus).toFixed(2) + '</span>';
  }
  const amp = achMiningPct();
  if (amp > 0) {
    mine += '<span class="boost-tag ach" title="🏆 업적 영구 채굴 보너스 · 수령 ' + ach.claimed.length + '개 합산 ' + fmtPctHalf(amp / 100) + '">🏆×' + fmtMult2(achMiningMult()) + '</span>';
  }
  /* 🗺️ 최고 스테이지 채굴 보너스 — 이번 회차 클리어한 만큼 붙는다 */
  const stagePct = stageMinePct();
  if (stagePct > 0) {
    mine += '<span class="boost-tag stage" title="🗺️ 최고 스테이지 채굴 보너스 · STAGE ' + Math.floor(pve.maxCleared || 0) + ' 클리어 +' + stagePct + '%">🗺️×' + fmtMult2(stageMiningMult()) + '</span>';
  }
  let battle = '';
  const sb = statBonus();
  if (sb.hp > 0 || sb.atk > 0) {
    battle += '<span class="boost-tag stat" title="스탯 강화 (보유 카드 전체 적용)">❤+' + sb.hp + '% ⚔+' + sb.atk + '%</span>';
  }
  const rcs = relicCodexStats();
  if (rcs.bonus > 0) {
    battle += '<span class="boost-tag relic" title="유물 도감 전투 보너스 (HP·ATK)">🏺×' + fmtMult2(rcs.mult) + '</span>';
  }
  const asp = achStatPct();
  if (asp > 0) {
    battle += '<span class="boost-tag ach" title="🏆 업적 영구 전투 보너스 · 수령 ' + ach.claimed.length + '개 합산 ' + fmtPctHalf(asp / 100) + '">🏆×' + fmtMult2(achStatMult()) + '</span>';
  }
  /* 보너스가 없는 그룹은 줄 자체를 그리지 않는다 */
  let tags = '';
  if (mine) {
    tags += '<span class="tag-row mine"><span class="boost-group-label">🍔 채굴</span>' + mine + '</span>';
  }
  if (battle) {
    tags += '<span class="tag-row battle"><span class="boost-group-label">⚔️ 카드 전투</span>' + battle + '</span>';
  }
  // 💫 환생 배율은 1행 오른쪽의 #prestigePill 배지가 보여 주므로 여기서 중복 표기하지 않는다
  const tagBox = document.getElementById('boostTags');
  if (tagBox.innerHTML !== tags) tagBox.innerHTML = tags;
  /* 배지가 하나도 없으면 빈 줄을 남기지 않는다 (환생·아티팩트는 아래 별도 줄에 있음) */
  const multiRow = tagBox.parentElement;
  if (multiRow) multiRow.classList.toggle('empty', !tags);
}

function renderBoost() {
  const lv = state.boostLv;
  const curPct = Math.round(lv * BOOST_PERM_STEP * 100);
  const nextPct = Math.round((lv + 1) * BOOST_PERM_STEP * 100);
  const base = baseGps().gps;
  const cs = collectionStats();
  const col = 1 + cs.bonus;
  const curRaw = base * (1 + lv * BOOST_PERM_STEP) * col * prestigeMiningMult() * achMiningMult() * stageMiningMult();
  const nextRaw = base * (1 + (lv + 1) * BOOST_PERM_STEP) * col * prestigeMiningMult() * achMiningMult() * stageMiningMult();
  const curGps = Math.round(curRaw);
  const nextGps = Math.round(nextRaw);
  /* 반올림하면 차이가 안 보이는 구간에서는 소수 한 자리까지 */
  const tie = curGps === nextGps;
  const curTxt = tie ? curRaw.toFixed(1) : fmt(curGps);
  const nextTxt = tie ? nextRaw.toFixed(1) : fmt(nextGps);

  document.getElementById('shopWallet').textContent = fmtChicken(state.chicken);
  renderShopArtifactCard();
  document.getElementById('permLvText').textContent = 'Lv.' + lv;
  document.getElementById('permCurPct').textContent = '+' + curPct + '%';
  document.getElementById('permNextPct').textContent = '+' + nextPct + '%';
  document.getElementById('permDesc').textContent = curTxt + ' → ' + nextTxt + '/초';

  const codexNote = document.getElementById('permCodexNote');
  if (codexNote) {
    codexNote.innerHTML =
      '<span>🃏 도감 채굴 보너스</span>' +
      '<b>×' + col.toFixed(2) + ' (' + fmtPct(cs.bonus) + ')</b>';
  }

  const permBtn = document.getElementById('buyPermBtn');
  const cost = permCost(lv);
  permBtn.textContent = '🍗 ' + fmtChicken(cost) + ' · Lv.' + (lv + 1) + ' 강화';
  permBtn.disabled = state.chicken < cost;

  renderShopRelic();
}

function openBoost() {
  renderBoost();
  openModal('boostModal');
}

/* ---------- 💫 환생 (프레스티지) ---------- */
let lastPrestige = null;
let prestigeTab = 'prestige';   /* 'prestige' | 'shop' — 모달 상단 2분할 탭 */
let pshopResetArmed = false;    /* 🔄 환생 상점 초기화 2단계 확인 대기 */

function prestigeRelicKinds() {
  let n = 0;
  for (const rid of RELIC_IDS) {
    if (relicLv(rid) > 0) n++;
  }
  return n;
}

/* 상단 바 배지 + 전투 탭 상단 행 */
function updatePrestigeUI() {
  const mp = prestige.miningPct || 0;
  const sp = prestige.statPct || 0;
  const cnt = prestige.count || 0;
  const unlocked = prestigeUnlocked();
  const unlockStage = prestigeUnlockStage();
  const mc = Math.floor(pve.maxCleared || 0);

  const ptxt = document.getElementById('prestigePillText');
  if (ptxt) ptxt.textContent = '×' + prestigeMiningMult().toFixed(2);
  const pill = document.getElementById('prestigePill');
  if (pill) {
    pill.classList.toggle('locked', mp <= 0 && sp <= 0 && !unlocked);
    pill.title = '환생 ' + cnt + '회 · 💫 코인 ' + fmtCoin(syncPShopCoins()) +
      ' · 채굴 +' + prestigePctText(mp) + '% · 전투 +' + prestigePctText(sp) + '%';
  }

  const row = document.getElementById('prestigeRowBtn');
  const rlabel = document.getElementById('prestigeRowLabel');
  const rval = document.getElementById('prestigeRowVal');
  if (row && rval) {
    row.classList.toggle('locked', mp <= 0 && sp <= 0 && !unlocked);
    if (rlabel) rlabel.textContent = unlocked ? '💫 환생 가능 (STAGE ' + unlockStage + '+)' : '💫 환생';
    if (unlocked) {
      const g = prestigeGain(mc);
      rval.textContent = '+' + g.mining + '% · +' + g.stat + '%';
    } else if (cnt > 0) {
      rval.textContent = '채굴 ×' + prestigeMiningMult().toFixed(2);
    } else {
      rval.textContent = 'STAGE ' + unlockStage + ' 해금';
    }
  }
}

function openPrestigeModal() {
  if (battleInProgress()) { toast('전투 중에는 환생할 수 없어요'); return; }
  /* 20261228-14: 첫 환생 말풍선 완료 — 환생 버튼 클릭으로 모달이 열리면 완료 */
  if (typeof prestigeCoachComplete === 'function') prestigeCoachComplete('open');
  pshopResetArmed = false;
  lastPrestige = null;
  prestigeTab = 'prestige';
  renderPrestigeModal();
  renderAll();
  openModal('prestigeModal');
}

/* 모달 상단 2분할 탭 (💫 환생 / 🛒 환생 상점) */
function setPrestigeTab(tab) {
  prestigeTab = (tab === 'shop') ? 'shop' : 'prestige';
  pshopResetArmed = false;
  renderPrestigeModal();
}

function syncPrestigeTabs() {
  const bar = document.getElementById('prestigeTabBar');
  if (bar && bar.querySelectorAll) {
    const btns = bar.querySelectorAll('[data-prtab]');
    for (let i = 0; i < btns.length; i++) {
      const on = btns[i].getAttribute('data-prtab') === prestigeTab;
      btns[i].classList.toggle('active', on);
      btns[i].setAttribute('aria-selected', on ? 'true' : 'false');
    }
  }
}

/* ---------- 🛒 환생 상점 탭 ---------- */

/* 특성 1개의 현재 → 다음 효과 (숫자만 — 단위는 라벨이 갖는다) */
function pshopFx(id, lv) {
  if (id === 'burger') {
    return {
      label: '환생 직후 🍔',
      now: fmtChicken(pshopStartGems(lv)),
      next: fmtChicken(pshopStartGems(lv + 1))
    };
  }
  if (id === 'jackpot') {
    const base = slotTripleProbs().triple * 100;
    return {
      label: '3개 일치',
      now: (Math.round((base + lv * PSHOP_STEP.jackpot) * 100) / 100).toFixed(2) + '%',
      next: (Math.round((base + (lv + 1) * PSHOP_STEP.jackpot) * 100) / 100).toFixed(2) + '%'
    };
  }
  return {
    label: '주기',
    now: '-' + (lv * PSHOP_STEP.dispatch) + '%',
    next: '-' + ((lv + 1) * PSHOP_STEP.dispatch) + '%'
  };
}

function pshopHtml() {
  const coins = syncPShopCoins();   /* 환생 횟수와 코인을 맞춘다 (화면만, 저장 안 함) */
  let html = '<div class="pshop-hero">' +
    '<div class="pshop-coin"><span class="pc-ico">💫</span><b>' + fmtCoin(coins) + '</b>' +
      '<span class="pc-unit">환생 코인</span></div>' +
    '<div class="pshop-hero-sub">환생 1회 = 💫1 · 특성 1레벨 = 💫1 · 환생해도 유지</div>' +
  '</div>';

  let spent = 0;
  for (const it of PSHOP_ITEMS) spent += pshopLv(it.id);

  for (const it of PSHOP_ITEMS) {
    const max = PSHOP_MAX[it.id];
    const lv = pshopLv(it.id);
    const isMax = lv >= max;
    const fx = pshopFx(it.id, lv);
    const can1 = !isMax && coins >= PSHOP_COST;
    html += '<div class="pshop-card">' +
      '<div class="pshop-row1">' +
        '<span class="pshop-ico">' + it.icon + '</span>' +
        '<span class="pshop-nm">' + it.name + '</span>' +
        '<span class="pshop-lv">Lv.' + lv + ' / ' + max + '</span>' +
      '</div>' +
      '<div class="pshop-row2">' +
        '<span class="pshop-fx">' + fx.label + ' <b>' + fx.now + '</b>' +
          (isMax ? ' <span class="pfx-max">MAX</span>'
                 : ' <span class="pfx-ar">→</span> <b class="pfx-next">' + fx.next + '</b>') +
        '</span>' +
        '<span class="pshop-btns">' +
          '<button class="pshop-buy" type="button" data-pshop="' + it.id + '" data-pshop-n="1"' +
            (can1 ? '' : ' disabled') + ' aria-label="' + it.name + ' 1레벨 강화">💫 1</button>' +
        '</span>' +
      '</div>' +
    '</div>';
  }

  /* 🔄 초기화 — 투자한 레벨이 0이면 비활성, 실수 방지 2단계 확인 (인라인) */
  const refund = spent * PSHOP_COST;
  if (pshopResetArmed && spent > 0) {
    html += '<div class="pshop-reset-bar armed">' +
      '<button class="pshop-reset-cancel" type="button" data-pshop-reset="cancel">취소</button>' +
      '<button class="pshop-reset armed" type="button" data-pshop-reset="exec">한 번 더 누르면 초기화 (+💫' + refund + ')</button>' +
    '</div>';
  } else {
    html += '<div class="pshop-reset-bar">' +
      '<button class="pshop-reset" type="button" data-pshop-reset="arm"' + (spent > 0 ? '' : ' disabled') +
        ' aria-label="환생 상점 초기화">🔄 환생 상점 초기화' +
        (spent > 0 ? ' · 💫' + refund + ' 반환' : '') + '</button>' +
    '</div>';
  }

  html += '<div class="pshop-note">특성 최대: 버거 100 · 3개 일치 10 · 파견 10 · 초기화하면 쓴 코인 전액 반환</div>';
  return html;
}

function renderPrestigeModal() {
  const box = document.getElementById('prestigeBody');
  if (!box) return;
  syncPrestigeTabs();
  if (prestigeTab === 'shop') { box.innerHTML = pshopHtml(); return; }
  const unlocked = prestigeUnlocked();
  const unlockStage = prestigeUnlockStage();
  const mc = Math.floor(pve.maxCleared || 0);
  const mp = prestige.miningPct || 0;
  const sp = prestige.statPct || 0;
  const cnt = prestige.count || 0;
  const gain = prestigeGain(unlocked ? mc : unlockStage);

  let html = '';

  if (lastPrestige) {
    html += '<div class="pr-done">🎉 환생 ' + lastPrestige.count + '회 완료!<br>' +
      '영구 채굴 +' + prestigePctText(lastPrestige.miningPct) + '% · 전투 스탯 +' + prestigePctText(lastPrestige.statPct) + '%</div>';
  }

  html += '<div class="pr-hero">' +
    '<div class="pr-count">💫 환생 ' + cnt + '회</div>' +
    (unlocked
      ? '<div class="pr-base"><span>🎯 이번 회차 환생 기준</span><b>STAGE ' + unlockStage + ' 클리어부터</b></div>' +
        '<div class="pr-base-next">다음 회차 기준 STAGE ' + prestigeUnlockStageAt((prestige.count || 0) + 1) + '</div>'
      : '') +
    '<div class="pr-mult-row">' +
      '<div class="pr-mult"><span>영구 채굴 보너스</span><strong>+' + prestigePctText(mp) + '%</strong></div>' +
      '<div class="pr-mult"><span>영구 전투 스탯</span><strong>+' + prestigePctText(sp) + '%</strong></div>' +
    '</div>' +
    '<div class="pr-note" style="text-align:center;">💫 환생 적용 · 채굴 ×' + prestigeMiningMult().toFixed(2) +
      ' · 아군 HP·ATK ×' + prestigeStatMult().toFixed(2) +
      (prestige.bestStage > 0 ? ' · 역대 최고 STAGE ' + prestige.bestStage : '') + '</div>' +
  '</div>';

  if (unlocked) {
    html += '<div class="pr-sec">' +
      '<h4>📈 이번 환생 획득 (최고 STAGE ' + mc + ' · 기준 ' + unlockStage + ')</h4>' +
      '<div class="pr-gain"><span>영구 채굴 보너스</span><b>이번 +' + gain.mining + '% (총 +' + prestigePctText(mp + gain.mining) + '%)</b></div>' +
      '<div class="pr-gain"><span>영구 전투 스탯</span><b>이번 +' + gain.stat + '% (총 +' + prestigePctText(sp + gain.stat) + '%)</b></div>' +
      '<div class="pr-note">채굴 +20% + (STAGE − ' + unlockStage + ') × 5% · 전투 +10% + (STAGE − ' + unlockStage + ') × 2%</div>' +
    '</div>';
  } else {
    html += '<div class="pr-lock">🔒 STAGE ' + unlockStage + ' 클리어 시 해금' +
      '<span>현재 최고 STAGE ' + mc + ' · ' + Math.max(0, unlockStage - mc) + '스테이지 더 클리어하면 열려요</span>' +
      '<span style="color:#c9a888;font-weight:800;">STAGE ' + unlockStage + ' 달성 시 채굴 +' + gain.mining + '% · 전투 +' + gain.stat + '%</span></div>';
  }

  html += '<div class="pr-sec reset"><h4>♻️ 초기화되는 것</h4><ul>' +
    '<li>🍔 햄버거 → <b>' + fmtChicken(pshopStartGems()) + '</b>' +
      (pshopLv('burger') > 0
        ? ' <span style="color:#fcd34d;">(기본 500 + 🍔 상점 +' + fmtChicken(pshopLv('burger') * PSHOP_STEP.burger) + ')</span>'
        : '') + '</li>' +
    '<li>🃏 카드 도감·★강화 <b>전체</b></li>' +
    '<li>🎰 뽑기 횟수·천장</li>' +
    '<li>⚔️ 스탯 강화 (+%·횟수)</li>' +
    '<li>🏟️ 전투 진행도 (STAGE 1부터)</li>' +
    '<li>🗺️ 파견 편성</li>' +
  '</ul></div>' +
  '<div class="pr-sec keep"><h4>🔒 그대로 남는 것</h4><ul>' +
    '<li>🍗 치킨 <b>' + fmtChicken(state.chicken) + '</b> · 채굴 강화 <b>Lv.' + state.boostLv + '</b></li>' +
    '<li>🏺 유물 <b>' + prestigeRelicKinds() + '종</b> (레벨·장착 유지)</li>' +
    '<li>🏆 업적 수령 기록 (영구 배율)</li>' +
    '<li>🏆 업적 누적 기록 (🎰 총 뽑기 · ⚔️ 누적 스탯 · 📖 역대 수집 · 🍔 역대 최고 채굴 속도)</li>' +
    '<li>⚔️ 전투 승리·패배 기록, 🎰 슬롯 스핀·3개 일치 기록</li>' +
    '<li>💫 환생 누적 배율</li>' +
    '<li>🛒 환생 상점 특성 · 💫 코인 <b>' + fmtCoin(syncPShopCoins()) + '</b></li>' +
    (artifactUnlocked() ? '<li>🏵️ 아티팩트 (효과 유지)</li>' : '') +
  '</ul></div>';

  if (!unlocked) {
    html += '<button class="btn" disabled style="width:100%;padding:13px;margin-top:9px;font-size:13px;border-color:#3f3f46;">🔒 STAGE ' + unlockStage + ' 클리어 시 해금</button>';
  } else {
    html += '<button class="btn" data-prestige="arm" style="width:100%;padding:13px;margin-top:9px;font-size:13px;font-weight:900;border-color:#fcd34d;background:#f59e0b;color:#111827;">💫 환생 실행</button>';
  }

  box.innerHTML = html;
}

function openPrestigeConfirmModal() {
  if (!prestigeUnlocked()) { toast('STAGE ' + prestigeUnlockStage() + ' 클리어 시 환생이 해금돼요'); return; }
  if (battleInProgress()) { toast('전투 중에는 환생할 수 없어요'); return; }
  const mc = Math.floor(pve.maxCleared || 0);
  const gain = prestigeGain(mc);
  const cg = prestigeCoinNextGain();   /* 🏵️ '환생 코인 추가' — 확률 지급 미리보기 */
  const coinTxt = cg.chance > 0
    ? '💫 코인 +1~2 <span style="opacity:.8;font-weight:600;">(🏵️ ' + artifactPctText(cg.pct) + '% 확률로 +1 더)</span>'
    : '💫 코인 +1';
  const body = document.getElementById('prestigeConfirmBody');
  if (body) {
    const dspReady = dspTotalReady(Date.now());
    /* 20261228-2: 표시 숫자는 확률 보너스 전 '보장' 수령량 — 괄호에는 실제로 장착·활성화된 파견 아티팩트만 적는다 */
    const dspBuffs = [];
    if (artifactActiveSlotOf('dsp_double')) dspBuffs.push('🐔 2배');
    if (artifactActiveSlotOf('dsp_instant')) dspBuffs.push('⚡ 즉시 완료');
    const dspNote = dspReady > 0
      ? '🗺️ 파견 미수령 치킨 <b>+' + fmtChickenShort(dspReady) + '🍗</b>(보장)은 환생 시 자동으로 수령됩니다.' +
        (dspBuffs.length ? ' (🏵️ ' + dspBuffs.join(' · ') + ' 확률 반영)' : '')
      : '🗺️ 파견 미수령 치킨은 환생 시 자동으로 수령됩니다.';
    body.innerHTML =
      '<div>보유 카드 <b>' + ownedCardCount() + '종</b>, 전투 진행도(<b>STAGE ' + mc + '</b>), 햄버거·스탯·파견이 초기화됩니다.</div>' +
      '<div class="pc-gain">영구 채굴 +' + gain.mining + '% · 전투 스탯 +' + gain.stat + '% · ' + coinTxt + '</div>' +
      '<div style="opacity:.85;">' + dspNote + '</div>' +
      '<div style="opacity:.85;">한 번 모은 카드는 도감에 어두운 흔적으로 남아요.</div>';
  }
  openModal('prestigeConfirmModal');
}

/* 환생 실패 롤백용 — 평범한 객체 내용을 통째로 되돌린다 */
function restorePlainObject(target, src) {
  for (const k of Object.keys(target)) delete target[k];
  Object.assign(target, clone(src));
}

/* 환생 실행 — 초기화 + 영구 배율 누적 */
function executePrestige() {
  if (!prestigeUnlocked()) { toast('STAGE ' + prestigeUnlockStage() + ' 클리어 시 환생이 해금돼요'); return false; }
  if (battleInProgress()) { toast('전투 중에는 환생할 수 없어요'); return false; }
  /* 20261228-14: 환생 실행 시 첫 환생 말풍선 완료 */
  if (typeof prestigeCoachComplete === 'function') prestigeCoachComplete('execute');

  /* 20261226-3: 저장 실패 시 되돌릴 메모리 스냅샷 — 카드·스테이지만 초기화되고
     환생 보너스는 날아가는 부분 저장 상태를 막는다 */
  const prevSnap = {
    prestige: clone(prestige), pshop: clone(pshop), lastGrant: clone(lastPShopGrant),
    state: clone(state), owned: clone(owned), pve: clone(pve), dispatch: clone(dispatch)
  };

  const mc = Math.floor(pve.maxCleared || 0);
  const gain = prestigeGain(mc);

  /* 진행 중인 전투·연속 도전·예약 타이머를 먼저 깔끔히 정리한다 (덱 초기화와 꼬이지 않게) */
  if (typeof stopBattleAll === 'function') stopBattleAll();

  /* 20261228-1: 환생으로 파견 편성이 초기화되기 전에 모든 슬롯의 미수령 치킨을 자동 수령한다.
     🏵️ '파견 치킨 2배' · '⚡ 즉시 완료' 확률도 수령 때 그대로 반영된다.
     실패 시 아래 롤백(prevSnap)이 state.chicken·dispatch 를 환생 전으로 되돌린다. */
  const dspAutoInfo = {};
  let dspAutoGained = 0;
  {
    const claimNow = Date.now();
    for (let i = 0; i < DSP_MAX_SLOTS; i++) {
      const got = dspClaimAt(i, claimNow, dspAutoInfo);
      if (got > 0) dspAutoGained += got;
    }
  }
  const dspAutoTag = dspAutoGained > 0
    ? ' · 🗺️ 파견 미수령 +' + fmtChickenShort(dspAutoGained) + '🍗' +
      (dspAutoInfo.doubled ? ' (🐔 2배 ' + dspAutoInfo.doubled + '회)' : '') +
      (dspAutoInfo.instant ? ' (⚡ 즉시 완료 ' + dspAutoInfo.instant + '회)' : '')
    : '';

  prestige.count = (prestige.count || 0) + 1;
  prestige.miningPct = Math.round(((prestige.miningPct || 0) + gain.mining) * 100) / 100;
  prestige.statPct = Math.round(((prestige.statPct || 0) + gain.stat) * 100) / 100;
  prestige.bestStage = Math.max(prestige.bestStage || 0, mc);

  /* 초기화: 햄버거·뽑기·천장·스탯·카드·전투·파견 */
  state.gems = pshopStartGems();   /* 기본 500 + 🍔 시작 버거 부스트 (상점 특성) */
  state.machine = 'rookie';        /* 전투 진행도를 0으로 되돌리므로 잠긴 뽑기 기계 대신 기본 해금 기계로 복귀 */
  state.pulls = clone(PULL_DEFAULT);
  state.pity = clone(PITY_DEFAULT);
  state.statHpPct = 0;
  state.statAtkPct = 0;
  state.statPulls = 0;
  /* 👻 환생 직전: 지금 보유 중인 카드를 전부 흔적(everOwned)에 합쳐 저장한 뒤 보유만 초기화한다 */
  if (typeof mergeOwnedIntoEverOwned === 'function') mergeOwnedIntoEverOwned();
  owned = {};
  pve.stage = 1;
  pve.maxCleared = 0;
  pve.cleared = [];
  pve.deck = [null, null, null];
  const slots = [];
  for (let i = 0; i < DSP_MAX_SLOTS; i++) slots.push({ stage: null, cardId: null, collectedAt: 0 });
  dispatch = { slots: slots };
  battle = null;
  isPulling = false;
  isStatPulling = false;
  lastRelicPulls = null;
  lastShopResultsHtml = null;

  /* 영구 유지: state.chicken · state.boostLv · 유물 · 업적 · 환생 정보 · 🛒 상점 · 🏵️ 아티팩트(ng_artifact_v1 은 건드리지 않는다) */
  let saved = savePrestige();
  const coinsBefore = pshop.coins;
  lastPShopGrant = { add: 0, bonus: 0 };
  syncPShopCoins();   /* 💫 환생 코인 +1 (+ 🏵️ 아티팩트 '환생 코인 추가'는 확률로 +1) — 환생 횟수와 코인을 맞춘다 */
  const grantBonus = lastPShopGrant.bonus || 0;
  if (saved) saved = savePShop();
  const coinsGained = pshopRoundCoins(pshop.coins - coinsBefore);
  if (saved) saved = saveDispatch();
  if (saved) saved = saveAll();
  if (!saved) {
    /* 하나라도 기기에 저장하지 못했으면 환생 전 상태로 통째로 되돌린다 (최대한 디스크도 복구) */
    restorePlainObject(prestige, prevSnap.prestige);
    restorePlainObject(pshop, prevSnap.pshop);
    lastPShopGrant = prevSnap.lastGrant;
    restorePlainObject(state, prevSnap.state);
    owned = prevSnap.owned;
    restorePlainObject(pve, prevSnap.pve);
    restorePlainObject(dispatch, prevSnap.dispatch);
    savePrestige(); savePShop(); saveDispatch(); saveAll();
    toast('⚠️ 저장 공간이 부족해 환생을 저장하지 못했어요. 공간을 비우고 다시 시도해 주세요.');
    renderAll();
    renderPrestigeModal();
    return false;
  }

  lastPrestige = {
    count: prestige.count,
    miningPct: prestige.miningPct,
    statPct: prestige.statPct,
    stage: mc
  };

  flashScreen();
  spawnParticles(['#c98a5a', '#d8b06a', '#cbb6d4', '#e4e4e7', '#ffffff'], 150);
  playTone(1046, 0.34, 'sine', 0.14);
  /* 20261228-17: 토스트 끝의 보유 코인 괄호 표기 제거 — 이번에 얻은 코인만 보여 준다 */
  /* 20261228-18: 아티팩트 보너스 수치(+N 추가)는 코인 수치처럼 읽혀 '발동' 표시만 남긴다 */
  toast('💫 환생 ' + prestige.count + '회 · 채굴 +' + prestigePctText(prestige.miningPct) +
    '% · 전투 +' + prestigePctText(prestige.statPct) + '% · 💫 코인 +' + fmtCoin(coinsGained) +
    (grantBonus > 0 ? ' (🏵️ 아티팩트 발동)' : '') + dspAutoTag);

  renderAll();
  renderPrestigeModal();
  const prBox = document.querySelector('#prestigeModal .modal-box');
  if (prBox) prBox.scrollTop = 0;
  return true;
}

function showStatResults(drops) {
  const box = document.getElementById('statLast');
  if (!box) return;
  const labelOf = function (d) {
    return (d.hp && d.atk)
      ? '❤⚔ +' + d.hp + '%'
      : (d.hp ? '❤ +' + d.hp + '%' : '⚔ +' + d.atk + '%');
  };
  let headerHtml = '';
  if (drops.length >= 2) {
    const hp = drops.reduce(function (s, d) { return s + (d.hp || 0); }, 0);
    const atk = drops.reduce(function (s, d) { return s + (d.atk || 0); }, 0);
    headerHtml =
      '<div class="stat-sum">' +
        '<span>' + drops.length + '회 결과 합계</span>' +
        '<span>❤ +' + (Math.round(hp * 10) / 10) + '% · ⚔ +' + (Math.round(atk * 10) / 10) + '%</span>' +
      '</div>';
  }
  const rowsHtml = drops.map(function (d, idx) {
    return '<div class="stat-drop" style="border-color:' + d.grade.color + '77;background:' + d.grade.color + '16;color:' + d.grade.color + ';">' +
      '<span class="stat-drop-grade">' + (idx + 1) + '. ' + d.grade.name + '</span>' +
      '<span>' + labelOf(d) + '</span>' +
    '</div>';
  }).join('');
  box.innerHTML = headerHtml + rowsHtml;
}

function buildStatRates() {
  const wrap = document.getElementById('statRates');
  if (!wrap) return;
  wrap.innerHTML = '';
  for (const g of STAT_GRADES) {
    const el = document.createElement('div');
    el.className = 'stat-rate';
    el.style.borderColor = g.color + '55';
    el.innerHTML =
      '<span class="sr-name" style="color:' + g.color + ';">' + g.name + '</span>' +
      '<span class="sr-pct">❤/⚔ +' + g.pct + '%</span>' +
      '<span class="sr-rate">' + g.rate + '%</span>';
    wrap.appendChild(el);
  }
}

function renderStat() {
  const statOpen = (typeof statUnlocked === 'function') ? statUnlocked() : true;   /* 2026-12-28(4): 환생 1회+ 해금 */
  const stPanel = document.getElementById('statPanel');
  if (stPanel) stPanel.classList.toggle('locked', !statOpen);
  const stLock = document.getElementById('statLockNote');
  if (stLock) stLock.classList.toggle('show', !statOpen);
  const sb = statBonus();
  const bonusEl = document.getElementById('statBonusText');
  if (bonusEl) bonusEl.textContent = '❤ +' + sb.hp + '% · ⚔ +' + sb.atk + '%';
  const subEl = document.getElementById('statSub');
  if (subEl) {
    if (!statOpen) {
      subEl.textContent = '🔒 STAGE 6 클리어 후 열려요';
    } else {
      const disc = artifactStatCostMult();
      const discEq = artifactActiveSlotOf('stat_disc');
      subEl.textContent = '보유 카드 전체 영구 적용 · 이번 회차 ' + (state.statPulls || 0) + '회' +
        (disc < 1 ? ' · 💸 할인 -' + artifactPctText(discEq ? discEq.entry.val : 0) + '%' : '');
    }
  }
  const c1 = document.getElementById('statCost1');
  const c5 = document.getElementById('statCost5');
  const c10 = document.getElementById('statCost10');
  if (c1) c1.textContent = '🍔 ' + fmt(statCost(1));
  if (c5) c5.textContent = '🍔 ' + fmt(statCost(5));
  if (c10) c10.textContent = '🍔 ' + fmt(statCost(10));
  updateStatButtons();
}

function updateStatButtons() {
  const b1 = document.getElementById('statPull1Btn');
  const b5 = document.getElementById('statPull5Btn');
  const b10 = document.getElementById('statPull10Btn');
  const open = (typeof statUnlocked === 'function') ? statUnlocked() : true;   /* 2026-12-28(4): 환생 1회+ 해금 */
  if (b1) b1.disabled = !open || isStatPulling || state.gems < statCost(1);
  if (b5) b5.disabled = !open || isStatPulling || state.gems < statCost(5);
  if (b10) b10.disabled = !open || isStatPulling || state.gems < statCost(10);
}

/* ================= 🗺️ 파견 화면 ================= */

/* ============ 🗺️ 스테이지 파견 ============ */
let dspEditing = -1;

/* 모두 수령 버튼: 받을 치킨이 없으면 비활성(🍗모두 수령 / 🍗0), 있을 때만 합계(🍗모두 수령 +12 / 🍗+12)와 함께 활성.
   넓은 폭(≥375px)은 .dsp-lbl-full, 좁은 폭(<375px)은 .dsp-lbl-short 라벨을 CSS로 골라 표시한다. */
function updateClaimAllBtn(now) {
  const btn = document.getElementById('dspClaimAllBtn');
  if (!btn) return;
  const total = dspTotalReady(now);
  btn.disabled = !(total > 0) || firstPullLocked();   /* 2026-12-28(4): 첫 카드 뽑기 전 잠금 */
  const short = fmtChickenShort(total);
  const fullLbl = btn.querySelector('.dsp-lbl-full');
  const shortLbl = btn.querySelector('.dsp-lbl-short');
  if (fullLbl) fullLbl.textContent = total > 0 ? '🍗모두 수령 +' + short : '🍗모두 수령';
  if (shortLbl) shortLbl.textContent = total > 0 ? '🍗+' + short : '🍗0';
  btn.dataset.claimAmount = total > 0 ? '+' + short : '0';
  const label = total > 0 ? '파견 치킨 모두 수령 +' + fmtChickenShort(total) : '수령할 파견 치킨 없음';
  btn.title = label;
  btn.setAttribute('aria-label', label);
}

/* 2026-12-28(4): 파견 탭 신규 뱃지 — 새 슬롯이 열렸는데 아직 파견 탭을 안 열었을 때 표시.
   마지막으로 확인한 해금 슬롯 수(ng_dsp_seen_v1)를 저장하고, 탭을 열면 현재 수로 갱신해 해제한다. */
const DSP_SEEN_KEY = 'ng_dsp_seen_v1';
function dspSeenSlots() {
  try {
    const raw = localStorage.getItem(DSP_SEEN_KEY);
    if (raw == null) return null;
    const n = Number(raw);
    return isFinite(n) && n >= 0 ? Math.floor(n) : null;
  } catch (e) { return null; }
}
function dspNewSlotCount() {
  if ((prestige.count || 0) >= 1) return 0;   /* 2026-12-28(4): 환생 1회 이상은 해금 안내·뱃지 전부 생략 */
  const cur = dspUnlocked();
  const seen = dspSeenSlots();
  if (seen == null) {
    try { localStorage.setItem(DSP_SEEN_KEY, String(cur)); } catch (e) {}
    return 0;
  }
  return Math.max(0, cur - seen);
}
function dspMarkSeen() {
  try { localStorage.setItem(DSP_SEEN_KEY, String(dspUnlocked())); } catch (e) {}
  updateDispatchBadge();
}

function updateDispatchBadge() {
  const badge = document.getElementById('dispatchBadge');
  if (badge) {
    const n = dspReadyCount();
    badge.textContent = n > 9 ? '9+' : String(n);
    badge.classList.toggle('show', n > 0);
  }
  const nb = document.getElementById('dispatchNewBadge');
  if (nb) nb.hidden = !(dspNewSlotCount() > 0);
}

function renderDispatch() {
  updateDispatchBadge();
  updateClaimAllBtn();
  const autoDspBtn = document.getElementById('autoDspToggleBtn');
  if (autoDspBtn) {
    /* ⚡자동 배치: ON/OFF는 .is-on 색·테두리와 aria-pressed 로 표시 (라벨은 폭에 따라 풀/짧은 span) */
    const autoFull = autoDspBtn.querySelector('.dsp-lbl-full');
    const autoShort = autoDspBtn.querySelector('.dsp-lbl-short');
    if (autoFull) autoFull.textContent = '⚡자동 배치';
    if (autoShort) autoShort.textContent = '⚡자동';
    autoDspBtn.classList.toggle('is-on', !!state.autoDispatch);
    autoDspBtn.setAttribute('aria-pressed', state.autoDispatch ? 'true' : 'false');
    autoDspBtn.dataset.autoState = state.autoDispatch ? 'on' : 'off';
    autoDspBtn.title = state.autoDispatch ? '파견 자동 배치 ON — 누르면 끔' : '파견 자동 배치 OFF — 켜면 즉시 최강 배치';
  }
  const firstLock = (typeof firstPullLocked === 'function') && firstPullLocked();   /* 2026-12-28(4) */
  const dspFirstNote = document.getElementById('dspFirstPullNote');
  if (dspFirstNote) dspFirstNote.classList.toggle('show', !!firstLock);
  if (autoDspBtn) autoDspBtn.disabled = !!firstLock;

  const view = document.getElementById('viewDispatch');
  if (!view || view.classList.contains('hidden')) return;

  const now = Date.now();
  const unlocked = dspUnlocked();
  let filled = 0;
  for (let i = 0; i < DSP_MAX_SLOTS; i++) {
    if (dispatch.slots[i].cardId && dispatch.slots[i].stage) filled += 1;
  }

  const hourly = document.getElementById('dspHourly');
  if (hourly) {
    const hv = dspHourly();
    hourly.textContent = '🍗 +' + (hv >= 1000 ? fmt(hv) : dspHourText(hv)) + '/h';
    /* 시간당 기대 수급 = 기본 수급 × (1 + 🐔 2배 + ⚡ 즉시 완료) — title 에 반영 내역을 적는다 */
    const dblPct = Math.round(artifactDspDoubleChance() * 1000) / 10;
    const insPct = Math.round(artifactDspInstantChance() * 1000) / 10;
    const parts = [];
    if (dblPct > 0) parts.push('🐔 2배 +' + dblPct + '%');
    if (insPct > 0) parts.push('⚡ 즉시 완료 +' + insPct + '% (1주기씩 받을 때 기준)');
    hourly.title = '지금 파견대 시간당 기대 수급' + (parts.length ? ' · 아티팩트 반영: ' + parts.join(' · ') : ' (아티팩트 보너스 없음)');
  }
  const slotTag = document.getElementById('dspSlotTag');
  if (slotTag) {
    slotTag.textContent = filled + '/' + unlocked;
    slotTag.title = '가동 ' + filled + ' / 해금 ' + unlocked + '슬롯';
    slotTag.setAttribute('aria-label', '가동 ' + filled + ' / 해금 ' + unlocked + '슬롯');
  }
  const note = document.getElementById('dspNote');
  if (note) {
    /* 2026-12-25(3): 두괄식 요약 + • 불릿 구조 (문구·수치는 원문 그대로) */
    const nHtml = '<div class="h-lead">⚡자동을 켜면 즉시 최강 배치되고 그대로 자동 유지돼요.</div>' +
      '<ul class="h-list"><li>' + (unlocked < DSP_MAX_SLOTS
        ? 'STAGE ' + DSP_UNLOCK[unlocked] + ' 클리어 시 다음 슬롯 해금'
        : '모든 슬롯 해금') + '</li><li>' + (unlocked < DSP_MAX_SLOTS
        ? '무제한 누적'
        : '미수령분은 상한 없이 무제한 누적') + '</li></ul>';
    if (note.dataset.dspNoteHtml !== nHtml) {
      note.innerHTML = nHtml;
      note.dataset.dspNoteHtml = nHtml;
    }
  }

  const list = document.getElementById('dspList');
  if (!list) return;
  const items = [];
  for (let i = 0; i < DSP_MAX_SLOTS; i++) {
    const slot = dispatch.slots[i];
    if (i >= unlocked) {
      items.push({ key: 'slot' + i, cls: 'dsp-slot locked', html:
        '<div class="dsp-head"><span class="dsp-stage">SLOT ' + (i + 1) + '</span>' +
          '<span class="dsp-tag">🔒 잠김</span></div>' +
        '<div class="dsp-empty">STAGE ' + DSP_UNLOCK[i] + ' 클리어 시 해금</div>' });
      continue;
    }
    const item = slot.cardId ? dspItem(slot.cardId) : null;
    const p = (item && slot.stage) ? dspPending(slot, now) : null;
    if (!p) {
      items.push({ key: 'slot' + i, cls: 'dsp-slot', html:
        '<div class="dsp-head"><span class="dsp-stage">SLOT ' + (i + 1) + '</span>' +
          '<span class="dsp-tag">비어 있음</span></div>' +
        '<div class="dsp-empty">스테이지와 카드를 배치하면 치킨이 계속 쌓여요</div>' +
        '<div class="dsp-btns" style="grid-template-columns:1fr;">' +
          '<button class="dsp-btn" data-dsp="edit" data-i="' + i + '">스테이지/카드 변경</button>' +
        '</div>' });
      continue;
    }
    const lv = owned[item.id] || 0;
    const redPct = Math.round(dspReducePct(item) * 100);
    /* 20261228-1: 실제 총 단축률(카드 × 상점)을 함께 표기 — 주기와 숫자가 일치한다 */
    const totalPct = Math.round((1 - (p.intervalMs / 1000) / DSP_BASE_SEC) * 100);
    const shopPct = Math.round(pshopLv('dispatch') * PSHOP_STEP.dispatch);
    const redNote = shopPct > 0
      ? '총 -' + totalPct + '% (카드 -' + redPct + '% · 상점 -' + shopPct + '%)'
      : '카드 -' + redPct + '%';
    const ready = p.chicken > 0;
    items.push({ key: 'slot' + i, cls: 'dsp-slot' + (ready ? ' ready' : ''), html:
      '<div class="dsp-head">' +
        '<span class="dsp-stage">SLOT ' + (i + 1) + ' · STAGE ' + slot.stage + '</span>' +
        '<span class="dsp-tag' + (ready ? ' ready' : '') + '" id="dspTag-' + i + '">' +
          (ready ? (p.count > 0 ? '📦 ' + p.count + '회' : '📦 미수령') : '⏳ 파견 중') + '</span>' +
      '</div>' +
      '<div class="dsp-body">' +
        '<div class="dsp-ico">' + item.icon + '</div>' +
        '<div class="dsp-main">' +
          '<div class="dsp-name">' + item.name + '<span class="dstar">★' + lv + '</span></div>' +
          '<div class="dsp-meta"><span class="tier-badge bg-' + item.rank + '">' + TIER_NAMES[item.rank] + '</span> ' +
            '1회 <b>+' + fmtChickenShort(p.amount) + '🍗</b> · ' + dspDurText(p.intervalMs / 1000) + '마다 · ' + redNote + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="dsp-prog"><div class="dsp-fill" id="dspBar-' + i + '" style="width:' +
        Math.round(p.progress * 100) + '%"></div></div>' +
      '<div class="dsp-cd" id="dspCd-' + i + '">' +
        (ready ? dspReadyText(p) : '다음 수령까지 ' + dspClock(p.remainMs)) +
      '</div>' +
      '<div class="dsp-btns">' +
        '<button class="dsp-btn" data-dsp="edit" data-i="' + i + '">스테이지/카드 변경</button>' +
        '<button class="dsp-btn claim" id="dspClaim-' + i + '" data-dsp="claim" data-i="' + i + '"' +
          (ready ? ' aria-label="수령 +' + fmtChickenShort(p.chicken) + '🍗"' : '') +
          (ready ? '' : ' disabled') + '>수령</button>' +
      '</div>' });
  }
  patchList(list, items);
}

/* 1초마다 카운트다운/뱃지/모두 수령 버튼만 갱신 (전체 재렌더 없이) */
function tickDispatch() {
  updateDispatchBadge();
  updateClaimAllBtn();
  /* 파견 탭이 보이지 않으면 슬롯 DOM 은 건드리지 않는다 */
  const view = document.getElementById('viewDispatch');
  if (!view || view.classList.contains('hidden')) return;
  /* 20261228-10: 버튼 라벨 폭·요소 높이가 바뀌어도 파견 말풍선 화살촉이 대상을 계속 가리키게 */
  if (dspCoachCfg) dspCoachPosition();
  for (let i = 0; i < DSP_MAX_SLOTS; i++) {
    const cd = document.getElementById('dspCd-' + i);
    if (!cd) continue;
    const p = dspPending(dispatch.slots[i]);
    if (!p) continue;
    const ready = p.chicken > 0;
    const row = cd.parentNode;
    if (row && row.classList) row.classList.toggle('ready', ready);
    cd.textContent = ready
      ? dspReadyText(p)
      : '다음 수령까지 ' + dspClock(p.remainMs);
    const bar = document.getElementById('dspBar-' + i);
    if (bar) bar.style.width = Math.round(p.progress * 100) + '%';
    const btn = document.getElementById('dspClaim-' + i);
    if (btn) {
      btn.disabled = !ready;
      btn.textContent = '수령';
      if (ready) btn.setAttribute('aria-label', '수령 +' + fmtChickenShort(p.chicken) + '🍗');
      else btn.removeAttribute('aria-label');
    }
    const tag = document.getElementById('dspTag-' + i);
    if (tag) {
      tag.textContent = ready ? (p.count > 0 ? '📦 ' + p.count + '회' : '📦 미수령') : '⏳ 파견 중';
      tag.classList.toggle('ready', ready);
    }
  }
}

function openDspPicker(i) {
  if (i < 0 || i >= dspUnlocked()) { toast('아직 열리지 않은 슬롯이에요'); return; }
  dspEditing = i;
  renderDspPicker();
  openModal('dspPicker');
}

function renderDspPicker() {
  const i = dspEditing;
  if (i < 0 || i >= DSP_MAX_SLOTS) return;
  const slot = dispatch.slots[i];
  const maxOk = Math.min(STAGE_MAX, Math.max(1, Math.floor(pve.maxCleared || 1)));
  const titleEl = document.getElementById('dspPickerTitle');
  if (titleEl) titleEl.textContent = '🗺️ SLOT ' + (i + 1) + ' 파견 편성';
  const subEl = document.getElementById('dspPickerSub');
  if (subEl) {
    const item = slot.cardId ? dspItem(slot.cardId) : null;
    subEl.textContent = (item && slot.stage)
      ? 'STAGE ' + slot.stage + ' · ' + item.name + ' — 바꿔도 쌓인 치킨은 그대로 유지돼요'
      : '클리어한 스테이지(1~' + maxOk + ')와 보유 카드를 고르세요';
  }

  const grid = document.getElementById('dspStageGrid');
  if (grid) {
    let sh = '';
    for (let st = maxOk; st >= 1; st--) {
      sh += '<button class="dsp-sc' + (slot.stage === st ? ' active' : '') + '" data-dspstage="' + st + '">' +
        '<span class="n">' + st + '</span><span class="c">+' + fmtChickenShort(dspChicken(st)) + '🍗</span></button>';
    }
    grid.innerHTML = sh;
  }
  const hint = document.getElementById('dspStageHint');
  if (hint) hint.textContent = '최고 STAGE ' + maxOk;

  const list = document.getElementById('dspCardList');
  if (!list) return;
  const rows = [];
  for (const it of ITEMS) {
    const lv = owned[it.id] || 0;
    if (lv > 0) rows.push({ item: it, lv: lv, red: dspReducePct(it) });
  }
  rows.sort(dspCardRank);
  if (!rows.length) {
    list.innerHTML = '<div class="empty-note">아직 보유한 카드가 없어요. 가챠 탭에서 먼저 뽑아 보세요!</div>';
  } else {
    let ch = '';
    for (const r of rows) {
      const it = r.item;
      let where = '';
      for (let j = 0; j < DSP_MAX_SLOTS; j++) {
        if (j !== i && dispatch.slots[j].cardId === it.id) where = ' · SLOT ' + (j + 1);
      }
      const iv = dspIntervalSec(slot.stage || maxOk, it);
      const ivPct = Math.round((1 - iv / DSP_BASE_SEC) * 100);
      ch += '<button class="pick-row tier-' + it.rank + '" data-dspcard="' + it.id + '">' +
        '<span class="pick-emoji">' + it.icon + '</span>' +
        '<span class="pick-main">' +
          '<span class="pick-name">' + it.name + (where ? ' <em>' + where + '</em>' : '') + '</span>' +
          '<span class="pick-sub"><span class="tier-badge bg-' + it.rank + '">' + TIER_NAMES[it.rank] + '</span> ★' + r.lv +
            ' · -' + ivPct + '% · ' + dspDurText(iv) + '마다</span>' +
        '</span>' +
        '<span class="pick-power">' + (slot.cardId === it.id ? '✓' : '') + '</span>' +
      '</button>';
    }
    list.innerHTML = ch;
  }

  const clearBtn = document.getElementById('dspClearBtn');
  if (clearBtn) clearBtn.disabled = (!slot.cardId && !slot.stage);
}

/* ============ 렌더링 ============ */
function updateFightButtonUI() {
  const firstLock = (typeof firstPullLocked === 'function') && firstPullLocked();   /* 2026-12-28(4): 첫 카드 뽑기 전 잠금 */
  const fb = document.getElementById('fightBtn');
  if (fb) {
    const running = !!(battle && battle.running);
    fb.disabled = running || firstLock;
    fb.textContent = running
      ? '⚔️ 전투 중…'
      : '⚔️ STAGE ' + pve.stage + ' 도전';
    fb.title = firstLock ? '먼저 카드를 뽑아 보세요!' : '';
  }
  const firstNote = document.getElementById('battleFirstPullNote');
  if (firstNote) firstNote.classList.toggle('show', !!firstLock);
  /* ⏭️ 전투 스킵 — 최악의 난수에서도 100% 이기는 판에서만 활성
     조건 설명은 ? 도움말(#battleHelpBox) 안에만 있어서 버튼 밖에는 따로 적지 않는다 */
  const sb = document.getElementById('battleSkipBtn');
  if (sb) {
    const hasDeck = deckItems().length > 0;
    const ok = hasDeck && !firstLock && (typeof battleSkipAvailable === 'function') && battleSkipAvailable();
    sb.disabled = !ok;
    sb.classList.toggle('ready', !!ok);
    sb.title = ok ? '100% 승리 확정 — 바로 클리어' : '전투 스킵';
  }
  updateEnemyRerollBtn();
}

/* 🎲 적 이름·이모지 교체 버튼 — 전투 진행 중 · 연속 도전 중 · 스킵 연출 중에는 잠근다 */
function updateEnemyRerollBtn() {
  const btn = document.getElementById('enemyRerollBtn');
  if (!btn) return;
  btn.disabled = enemyRerollLocked();
}

/* ⏭️ 전투 스킵 파괴 연출 — 상대 카드가 쓰러질 때(markDead)와 같은 파편·효과음·반동을 한꺼번에 */
function battleSkipFx(foes) {
  if (!foes || !foes.length) return;
  for (const f of foes) {
    hitFx(f, true);
    spawnFloat(f, '💥', 'crit');
  }
  spawnParticles(['#d4d4d8', '#b4a8d0', '#fb7185', '#ffffff'], 80);
  arenaKick();
  playTone(988, 0.16, 'triangle', 0.1);
  logLine('⏭️ 스킵 — 압도적인 전력으로 STAGE ' + pve.stage + ' 격파!');
}

/* ================= 🎰 미니 슬롯 화면 ================= */

const SLOT_BET_IDS = { low: 'slotBetLow', basic: 'slotBetBasic', high: 'slotBetHigh' };
const SLOT_STOP_MS = [350, 650, 950];
const SLOT_AUTO_GAP = 420;          /* 자동 스핀: 정산 후 다음 스핀까지 쉬는 시간 */
let appTab = 'gacha';               /* 현재 보이는 탭 (자동 스핀은 가챠 탭에서만) */

const slotReelCache = [null, null, null];
const slotSymCache = [null, null, null];

function getSlotReel(i) {
  if (!slotReelCache[i]) {
    const el = document.getElementById('slotReel' + i);
    if (el) {
      slotReelCache[i] = el;
      slotSymCache[i] = el.querySelector ? el.querySelector('.slot-sym') : null;
    }
  }
  return slotReelCache[i];
}

function slotSetSymbol(i, id) {
  getSlotReel(i);
  const sym = slotSymCache[i];
  if (sym) sym.textContent = SLOT_BY_ID[id] ? SLOT_BY_ID[id].icon : '❓';
}

function slotResultText(last) {
  const r = last.r;
  const icons = last.reels.map(function (id) {
    return SLOT_BY_ID[id] ? SLOT_BY_ID[id].icon : '❓';
  }).join(' ');
  const freeTag = r.free ? ' · 🆓 무료 스핀 +🍔 ' + fmt(r.refund) : '';
  const payoutTag = (r.payoutBonus > 0) ? ' · 🎰 보너스 +🍔 ' + fmt(r.payoutBonus) : '';
  if (r.kind === 'jackpot') {
    return (r.mult >= 30 ? '👑 잭팟! ' : '✨ 3개 일치! ') + icons +
      ' · ×' + r.mult + ' · +🍔 ' + fmt(r.win) +
      (r.chicken ? ' · 🍗 +' + fmtChicken(r.chicken) : '') + payoutTag + freeTag;
  }
  if (r.kind === 'pair') return '2개 일치 · ×' + SLOT_PAIR_MULT + ' · +🍔 ' + fmt(r.win) + payoutTag + freeTag;
  if (r.free) return '🆓 무료 스핀! · +🍔 ' + fmt(r.refund) + ' 환급';
  return '다음 기회에! · -🍔 ' + fmt(r.bet);
}

function updateSlotButtons() {
  const tiers = slotBetTiers();
  let bet = tiers.length > 1 ? tiers[1].amount : 0;
  for (const t of tiers) { if (t.key === slotBetTier) bet = t.amount; }
  const unlocked = (typeof slotUnlocked === 'function') ? slotUnlocked() : true;   /* 2026-12-28(4): 환생 3회+ 해금 */
  const afford = state.gems >= bet;
  const locked = slotSpinning || slotAuto || !unlocked;
  const btn = document.getElementById('slotSpinBtn');
  if (btn) {
    btn.disabled = slotSpinning || !afford || !unlocked;
    btn.classList.toggle('spinning', slotSpinning);
  }
  const sub = document.getElementById('slotSpinSub');
  if (sub) sub.textContent = !unlocked ? '🔒 잠김' : (afford ? '🍔 ' + fmt(bet) : '잔액 부족');
  const autoBtn = document.getElementById('slotAutoBtn');
  if (autoBtn) { autoBtn.classList.toggle('on', slotAuto); autoBtn.disabled = !unlocked; }
  const autoLabel = document.getElementById('slotAutoLabel');
  if (autoLabel) autoLabel.textContent = slotAuto ? '⏹ 자동 정지' : '🔁 자동 스핀';
  const spdBtn = document.getElementById('slotSpeedBtn');
  if (spdBtn) spdBtn.disabled = !unlocked;
  /* 회전 중·자동 스핀 중·미해금에는 배팅을 바꾸지 못하게 잠근다 */
  for (const t of tiers) {
    const chip = document.getElementById(SLOT_BET_IDS[t.key]);
    if (chip) chip.disabled = locked;
  }
}

function renderSlot() {
  const unlocked = (typeof slotUnlocked === 'function') ? slotUnlocked() : true;   /* 2026-12-28(4): 환생 3회+ 해금 */
  const spPanel = document.getElementById('slotPanel');
  if (spPanel) spPanel.classList.toggle('locked', !unlocked);
  const spLock = document.getElementById('slotLockNote');
  if (spLock) spLock.classList.toggle('show', !unlocked);
  if (!unlocked) { updateSlotButtons(); return; }
  const tiers = slotBetTiers();
  for (const t of tiers) {
    const btn = document.getElementById(SLOT_BET_IDS[t.key]);
    const val = document.getElementById(SLOT_BET_IDS[t.key] + 'Val');
    if (val) val.textContent = '🍔 ' + fmt(t.amount);
    if (btn) {
      btn.classList.toggle('active', t.key === slotBetTier);
      btn.classList.toggle('poor', t.amount > state.gems);
    }
  }
  updateSlotButtons();

  const st = document.getElementById('slotStatsText');
  if (st) {
    const net = slotGame.netGems;
    st.textContent = slotGame.spins > 0
      ? fmt(slotGame.spins) + '회 · 3개 일치 ' + fmt(slotGame.jackpots) +
        ' · ' + (net > 0 ? '+' : net < 0 ? '-' : '') + fmt(Math.abs(net))
      : '';
  }

  /* 🏵️ '슬롯 당첨금 보너스'가 켜져 있으면 배당 안내 줄에도 같은 %를 표시 */
  const payoutEl = document.getElementById('slotPayout');
  if (payoutEl) {
    if (!payoutEl.dataset.base) payoutEl.dataset.base = payoutEl.textContent;
    const payoutPct = Math.round((artifactSlotPayoutMult() - 1) * 100);
    const ptxt = payoutEl.dataset.base + (payoutPct > 0 ? ' · 🎰 보너스 +' + payoutPct + '%' : '');
    if (payoutEl.textContent !== ptxt) payoutEl.textContent = ptxt;
  }

  const res = document.getElementById('slotResult');
  if (res) {
    if (slotSpinning) {
      res.className = 'slot-result';
      res.textContent = '🎰 돌아가는 중…';
    } else if (slotLast) {
      res.className = 'slot-result ' + slotLast.r.kind;
      res.textContent = slotResultText(slotLast);
    } else {
      res.className = 'slot-result';
      res.textContent = '배팅을 고르고 스핀을 눌러요';
    }
  }
}

function slotPickBet(key) {
  if (slotSpinning || slotAuto) return;
  if (!SLOT_BETS.some(function (t) { return t.key === key; })) return;
  slotBetTier = key;
  renderSlot();
}

/* 릴 정지 예약 — 회차마다 새로 잡고, 정산·새 스핀 직전에 모두 지운다.
   이렇게 하지 않으면 앱을 가렸다가 돌아와 바로 다시 돌릴 때, 이전 회차의 남은 예약이
   새 회차의 릴을 먼저 멈춰 결과가 일찍 뜨는(연출이 끊기는) 문제가 생긴다. */
let slotLandTimers = [];

function slotClearLandTimers() {
  for (let i = 0; i < slotLandTimers.length; i++) clearTimeout(slotLandTimers[i]);
  slotLandTimers = [];
}

/* 3개 릴이 0.35 / 0.65 / 0.95초(x1 기준)에 왼쪽부터 차례로 멈춘다 — 배속으로 나눈 시간 */
function slotSpin() {
  if (slotSpinning) return;
  if (!slotUnlocked()) { toast('🔒 환생 3회 후 열려요'); return; }   /* 2026-12-28(4): 환생 3회+ 해금 */
  const bet = slotBetAmount(slotBetTier);
  if (state.gems < bet) {
    if (slotAuto) slotAutoOff('shortage');
    else toast('🍔 햄버거가 부족해요');
    updateSlotButtons();
    return;
  }

  /* 20261228-15: 미니 슬롯 말풍선 완료 — 실제 스핀을 시작하기 전(스핀 횟수 증가 전)에 호출해야
     기존 스핀 기록이 있는 유저와 아직 안 돌려 본 신규 유저를 구분할 수 있다. */
  if (typeof slotCoachComplete === 'function') slotCoachComplete('spin');

  slotAutoClear();
  slotClearLandTimers();
  const reels = slotRollReels();
  state.gems -= bet;
  slotSpinning = true;
  slotPending = { reels: reels, bet: bet };

  for (let i = 0; i < 3; i++) {
    const el = getSlotReel(i);
    if (!el) continue;
    el.classList.remove('win', 'jackpot', 'land');
    el.classList.add('spinning');
  }
  renderSlot();
  if (!slotAuto && slotSpeed === 1) playTone(190, 0.05, 'square', 0.04);

  if (slotTickTimer) clearInterval(slotTickTimer);
  slotTickTimer = setInterval(function () {
    for (let i = 0; i < 3; i++) {
      const el = getSlotReel(i);
      if (el && el.classList.contains('spinning')) slotSetSymbol(i, slotRoll());
    }
  }, Math.max(36, Math.round(60 / slotSpeed)));

  for (let i = 0; i < 3; i++) {
    (function (idx) {
      slotLandTimers.push(setTimeout(function () { slotLandReel(idx); }, Math.round(SLOT_STOP_MS[idx] / slotSpeed)));
    })(i);
  }
}

function slotLandReel(i) {
  if (!slotPending) return;
  const el = getSlotReel(i);
  if (el) {
    slotSetSymbol(i, slotPending.reels[i]);
    el.classList.remove('spinning');
    el.classList.add('land');
  }
  if (!slotAuto && slotSpeed === 1) playTone(320 + i * 90, 0.05, 'square', 0.05);
  if (i === 2) slotFinish();
}

function slotFinish() {
  if (!slotPending) return null;
  const p = slotPending;
  slotPending = null;
  slotSpinning = false;
  slotClearLandTimers();
  if (slotTickTimer) { clearInterval(slotTickTimer); slotTickTimer = null; }

  const r = slotSettle(p.reels, p.bet);
  slotLast = { reels: p.reels.slice(), r: r };
  if (r.free && !slotAuto) toast('🆓 무료 스핀! 배팅금 🍔 ' + fmt(r.refund) + ' 환급');

  const flags = slotWinFlags(p.reels);
  for (let i = 0; i < 3; i++) {
    const el = getSlotReel(i);
    if (!el) continue;
    el.classList.remove('spinning', 'land');
    el.classList.toggle('win', !!flags[i]);
    el.classList.toggle('jackpot', r.kind === 'jackpot');
  }

  if (r.kind === 'jackpot') {
    if (!slotAuto && slotSpeed <= 2) {
      if (slotSpeed === 1) flashScreen();
      spawnParticles(
        r.mult >= 30
          ? ['#fbbf24', '#fcd34d', '#fff7db', '#f59e0b']
          : ['#fbbf24', '#d4d4d8', '#fff7db'],
        slotSpeed === 1 ? (r.mult >= 30 ? 70 : 45) : (r.mult >= 30 ? 28 : 18)
      );
      const panel = document.getElementById('slotPanel');
      if (panel && !ecoMode) {
        panel.classList.remove('shake');
        requestAnimationFrame(function () { panel.classList.add('shake'); });
      }
    }
    playTone(988, 0.32, 'sine', 0.16);
  } else if (r.kind === 'pair') {
    if (!slotAuto && slotSpeed === 1) {
      spawnParticles(['#d4d4d8', '#fbbf24'], 12);
      playTone(660, 0.1, 'sine', 0.06);
    }
  }

  renderSlot();
  if (slotAuto) slotAutoSync();
  return r;
}

function buildSlotTable() {
  const box = document.getElementById('slotTable');
  if (!box) return;
  const order = ['seven', 'gem', 'chick', 'burger', 'fry', 'drink'];
  let html = '<span class="st-h">조합</span><span class="st-h">배당</span><span class="st-h">치킨</span>';
  for (const id of order) {
    const s = SLOT_BY_ID[id];
    html += '<span>' + s.icon + ' ' + s.icon + ' ' + s.icon + '</span>' +
      '<span>×' + SLOT_TRIPLE[id] + '</span>' +
      '<span>' + (SLOT_TRIPLE_CHICKEN[id] ? '🍗 ' + SLOT_TRIPLE_CHICKEN[id] : '—') + '</span>';
  }
  html += '<span>2개 일치</span><span>×' + SLOT_PAIR_MULT + '</span><span>—</span>';
  html += '<span>0개 일치</span><span>꽝</span><span>—</span>';
  box.innerHTML = html;
}

function toggleSlotHelp() {
  const panel = document.getElementById('slotPanel');
  if (panel) panel.classList.toggle('help-open');
}

/* ================= 📖 도감 화면 — 카드 / 유물 ================= */

function openCardDetail(item) {
  const st = cardStats(item);
  const box = document.getElementById('cardBox');
  const w = codexStep(item.rank);
  const isGhost = (owned[item.id] || 0) <= 0 && everOwnedHas(item.id);

  /* 👻 환생 전 흔적만 남은 카드 — 지금 미보유이므로 기본 정보와 '과거 획득 기록 · 현재 미보유' 안내만 보여 준다 */
  if (isGhost) {
    const baseHp = TIER_HP[item.rank];
    const baseAtk = TIER_ATK[item.rank];
    box.innerHTML =
      '<div style="font-size: 38px; filter: grayscale(0.85) brightness(0.65); opacity: 0.8;">' + item.icon + '</div>' +
      '<div><span class="tier-badge bg-' + item.rank + '">' + TIER_NAMES[item.rank] + '</span> <span style="font-size:10px;color:var(--text-muted);font-weight:700;">도감 ' + fmtRatePct(w.kind) + '%/' + fmtRatePct(w.star) + '%</span></div>' +
      '<div class="modal-title">' + item.name + '</div>' +
      '<div class="modal-sub ghost-banner">👻 과거 획득 기록 · 현재 미보유</div>' +
      '<div class="modal-sub">환생으로 보유 카드가 초기화되면서 지금은 가지고 있지 않아요. 다시 뽑으면 ★1부터 새로 쌓이고, 어두운 흔적만으로는 도감 보너스·전투·채굴에는 반영되지 않지만 📖 도감 수집 업적은 역대 수집 기준이라 함께 반영돼요.</div>' +
      '<div class="detail-grid">' +
        '<div><span>❤ HP (기본)</span><strong>' + fmt(baseHp) + '</strong></div>' +
        '<div><span>⚔ ATK (기본)</span><strong>' + fmt(baseAtk) + '</strong></div>' +
        '<div><span>💥 전투력 (기본)</span><strong>' + fmt(powerOf({ hp: baseHp, atk: baseAtk })) + '</strong></div>' +
        '<div><span>🍔 채굴 (기본)</span><strong>+' + fmt(Math.round(item.gps)) + '/s</strong></div>' +
        '<div><span>📦 현재 보유</span><strong>0장 (흔적)</strong></div>' +
        '<div><span>🃏 도감 반영</span><strong>미반영</strong></div>' +
      '</div>' +
      '<div class="modal-sub">🃏 다시 보유하면 ' + TIER_NAMES[item.rank] + ' 등급 도감 보너스 1종 +' + fmtRatePct(w.kind) + '%, ★1당 +' + fmtRatePct(w.star) + '% 가 반영돼요.</div>' +
      '<button class="btn btn-1" id="closeCardBtn" style="padding:10px;">닫기</button>';
    document.getElementById('closeCardBtn').addEventListener('click', function () { closeModal('cardModal'); });
    openModal('cardModal');
    return;
  }

  const starCnt = st.lv;
  const myContribution = w.kind + starCnt * w.star;
  const awk = awakenOf(starCnt);
  const awkPct = Math.round(awakenProgress(starCnt) * 100);
  const awkPanel =
    '<div class="awk-panel ' + awk.cls + '">' +
      '<div class="awk-panel-top"><span>' + (awk.cur ? awk.icon : '✨') + '</span>' +
        '<strong>' + (awk.cur ? awk.cur.label : '각성 전') + '</strong>' +
        '<span class="awk-mult">' + (awk.cur ? '채굴·HP·ATK ×' + awk.cur.mult : '×1.0') + '</span>' +
      '</div>' +
      '<div class="awk-track"><div class="awk-fill" style="width:' + awkPct + '%"></div></div>' +
      '<div class="awk-panel-sub">' + (awk.next
        ? ('보유 ' + starCnt + '장 · 다음 ' + awk.next.label + ' ★' + awk.next.min + '까지 ' + awk.nextNeed + '장')
        : ('보유 ' + starCnt + '장 · 최종 각성 완료 (' + awk.cur.label + ' ×' + awk.cur.mult + ')')) + '</div>' +
    '</div>';
  box.innerHTML =
    '<div style="font-size: 38px;">' + item.icon + '</div>' +
    '<div><span class="tier-badge bg-' + item.rank + '">' + TIER_NAMES[item.rank] + '</span> <span style="font-size:10px;color:var(--text-muted);font-weight:700;">도감 ' + fmtRatePct(w.kind) + '%/' + fmtRatePct(w.star) + '%</span></div>' +
    '<div class="modal-title">' + item.name + '</div>' +
    awkPanel +
    '<div class="detail-grid">' +
      '<div><span>❤ HP</span><strong>' + fmt(st.hp) + '</strong></div>' +
      '<div><span>⚔ ATK</span><strong>' + fmt(st.atk) + '</strong></div>' +
      '<div><span>💥 전투력</span><strong>' + fmt(powerOf(st)) + '</strong></div>' +
      '<div><span>🍔 채굴</span><strong>+' + fmt(Math.round(item.gps * cardMult(st.lv))) + '/s</strong></div>' +
      '<div><span>★ 보유</span><strong>Lv ' + st.lv + '</strong></div>' +
      '<div><span>📦 보유</span><strong>' + st.lv + '장</strong></div>' +
      '<div><span>✨ 각성</span><strong>' + (awk.cur ? awk.cur.tier + '차 ' + awk.cur.name : '없음') + '</strong></div>' +
      '<div><span>🌱 다음 각성</span><strong>' + (awk.next ? '★' + awk.next.min + '까지 ' + awk.nextNeed + '장' : '완료') + '</strong></div>' +
    '</div>' +
    '<div class="modal-sub">🃏 ' + TIER_NAMES[item.rank] + ' 등급 도감 보너스: 1종 +' + fmtRatePct(w.kind) + '%, ★1당 +' + fmtRatePct(w.star) + '%' +
      ' → 이 카드 기여 <b style="color:#d9cfe6;">+' + (myContribution * 100).toFixed(2) + '%</b> (' + starCnt + '★ 반영)</div>' +
    '<div class="modal-sub">✨ 각성: 보유 장수가 ★5 / ★10 / ★20 / ★30 에 닿으면 💙 1차(×1.15) → 💜 2차(×1.35) → 💛 3차(×1.65) → 💖 4차(×2.05) 각성이 자동으로 붙고, 채굴·HP·ATK에 함께 곱해집니다.</div>' +
    '<div class="modal-sub">중복 1장마다 채굴·HP·ATK가 +12% 강해집니다. 채굴은 보유 카드 중 최고 1장에 자동 적용되고, 치킨 채굴 보너스·도감 채굴 보너스·🏆 업적 배율·환생 배율이 곱해집니다.</div>' +
    '<div class="modal-sub">⚔️ 스탯 강화 적용 중: 보유 카드 전체 ❤ +' + (state.statHpPct || 0) + '% · ⚔ +' + (state.statAtkPct || 0) + '% (가챠 탭 스탯 강화 뽑기)' +
      ((prestige.statPct || 0) > 0 ? ' · 💫 환생 ×' + prestigeStatMult().toFixed(2) : '') +
      (achStatPct() > 0 ? ' · 🏆 업적 ×' + fmtMult2(achStatMult()) : '') + '</div>' +
    (relicCodexStats().bonus > 0
      ? '<div class="modal-sub">🏺 유물 도감 전투 보너스 ×' + fmtMult2(relicCodexStatMult()) +
        ' → 전투 HP ❤' + fmt(cardCombatStats(item).hp) + ' · ATK ⚔' + fmt(cardCombatStats(item).atk) + ' (적에게는 미적용)</div>'
      : '<div class="modal-sub">🏺 유물 도감 전투 보너스: 보유 유물이 생기면 내 덱 HP·ATK에 배율이 붙어요.</div>') +
    '<button class="btn btn-1" id="closeCardBtn" style="padding:10px;">닫기</button>';
  document.getElementById('closeCardBtn').addEventListener('click', function () { closeModal('cardModal'); });
  openModal('cardModal');
}

function renderFilters() {
  const strip = document.getElementById('filterStrip');
  strip.innerHTML = '';
  const opts = [{ rank: 0, name: '전체' }];
  for (const k in TIER_NAMES) opts.push({ rank: Number(k), name: TIER_NAMES[k] });

  for (const o of opts) {
    const chip = document.createElement('button');
    chip.className = 'filter-chip' + (activeFilter === o.rank ? ' active' : '');
    const total = o.rank === 0 ? ITEMS.length : ITEMS.filter(function (x) { return x.rank === o.rank; }).length;
    const got = o.rank === 0
      ? ITEMS.filter(function (x) { return (owned[x.id] || 0) > 0; }).length
      : ITEMS.filter(function (x) { return x.rank === o.rank && (owned[x.id] || 0) > 0; }).length;
    chip.textContent = o.name + ' ' + got + '/' + total;
    chip.addEventListener('click', function () {
      activeFilter = o.rank;
      renderFilters();
      renderCollectionGrid();
    });
    strip.appendChild(chip);
  }
}

/* 보유 필터: 전체 / 보유만 / 미보유 */
function renderOwnFilters() {
  const strip = document.getElementById('ownFilterStrip');
  if (!strip) return;
  strip.innerHTML = '';
  const kinds = ownedCardCount();
  const opts = [
    { key: 'all', name: '전체 ' + ITEMS.length },
    { key: 'own', name: '보유만 ' + kinds },
    { key: 'none', name: '미보유 ' + (ITEMS.length - kinds) }
  ];
  for (const o of opts) {
    const chip = document.createElement('button');
    chip.className = 'filter-chip own' + (ownedFilter === o.key ? ' active' : '');
    chip.textContent = o.name;
    chip.addEventListener('click', function () {
      ownedFilter = o.key;
      renderOwnFilters();
      renderCollectionGrid();
    });
    strip.appendChild(chip);
  }
}

function renderCollectionGrid() {
  const grid = document.getElementById('colGrid');
  let list = (activeFilter === 0 ? ITEMS : ITEMS.filter(function (x) { return x.rank === activeFilter; }))
    .slice()
    .sort(function (a, b) { return a.rank - b.rank; });
  if (ownedFilter === 'own') {
    list = list.filter(function (x) { return (owned[x.id] || 0) > 0; });
  } else if (ownedFilter === 'none') {
    list = list.filter(function (x) { return !((owned[x.id] || 0) > 0); });
  }
  if (!list.length) {
    patchList(grid, [{
      key: '__empty', cls: 'col-empty',
      html: ownedFilter === 'own'
        ? '이 등급에서 보유한 카드가 아직 없어요'
        : '이 등급의 카드를 모두 모았어요! 🏆'
    }]);
    return;
  }
  /* 200장 카드를 매번 새로 만들지 않고 카드 id 기준으로 재사용한다 */
  const items = [];
  for (const item of list) {
    const lv = owned[item.id] || 0;
    const ghost = lv === 0 && everOwnedHas(item.id);
    const st = cardStats(item);
    const awk = awakenOf(lv);
    let cardHtml;
    if (lv > 0) {
      cardHtml =
        '<span class="tier-badge bg-' + item.rank + '">' + TIER_NAMES[item.rank] + '</span>' +
        '<div class="card-emoji">' + item.icon + '</div>' +
        '<div class="card-name">' + item.name + '</div>' +
        '<div class="card-stats"><span>❤' + fmt(st.hp) + '</span><span>⚔' + fmt(st.atk) + '</span></div>' +
        '<div class="card-sub">★' + lv + ' · +' + fmt(Math.round(item.gps * cardMult(lv))) + '/s</div>' +
        '<div class="awk-line">' + awakenBadgeHTML(lv) + '</div>' +
        nextAwakenHTML(lv);
    } else if (ghost) {
      /* 👻 환생 전 흔적 — 그림·이름은 보이되 어둡게, '환생 전 획득' 표기 */
      cardHtml =
        '<span class="tier-badge bg-' + item.rank + '">' + TIER_NAMES[item.rank] + '</span>' +
        '<div class="card-emoji">' + item.icon + '</div>' +
        '<div class="card-name">' + item.name + '</div>' +
        '<div class="card-sub ghost-tag">환생 전 획득</div>';
    } else {
      cardHtml =
        '<span class="tier-badge bg-' + item.rank + '">' + TIER_NAMES[item.rank] + '</span>' +
        '<div class="card-emoji">❓</div>' +
        '<div class="card-name">미획득</div>' +
        '<div class="card-sub" style="color: var(--text-muted);">???</div>';
    }
    items.push({
      key: item.id,
      cls: 'col-slot tier-' + item.rank +
        (lv === 0 ? (ghost ? ' ghost' : ' locked') : '') +
        (lv > 0 && awk.cls ? ' ' + awk.cls : ''),
      html: cardHtml
    });
  }
  patchList(grid, items);
  /* 카드 노드에 data-cardid 를 붙여 두고 클릭은 위임으로 한 번만 받는다 */
  for (let i = 0; i < grid.children.length && i < items.length; i++) {
    const el = grid.children[i];
    if (el.dataset && el.dataset.cardid !== items[i].key) el.dataset.cardid = items[i].key;
  }
}

/* 도감 카드 클릭 — 노드를 재사용해도 리스너가 중복되지 않게 위임으로 처리 */
function bindCollectionGridClicks() {
  const grid = document.getElementById('colGrid');
  if (!grid || grid.__clickBound) return;
  grid.__clickBound = true;
  grid.addEventListener('click', function (ev) {
    const slot = ev.target && ev.target.closest ? ev.target.closest('.col-slot') : null;
    if (!slot || slot.classList.contains('locked')) return;
    const id = slot.getAttribute('data-cardid');
    const item = id ? ITEMS.find(function (x) { return x.id === id; }) : null;
    if (item) openCardDetail(item);
  });
}

function renderCollection() {
  syncColSub();
  if (colSubTab === 'relics') {
    renderRelicCodex();
    return;
  }

  const econ = calcEconomy();
  document.getElementById('colCountText').textContent = econ.count + ' / ' + ITEMS.length;
  document.getElementById('colPowerText').textContent = '덱 전투력 ' + fmt(deckPower());
  const ghostEl = document.getElementById('colGhostText');
  if (ghostEl) {
    const ghostN = ghostCardCount();
    ghostEl.textContent = ghostN > 0 ? ' 지금 환생 전 흔적 ' + ghostN + '종.' : '';
  }

  const cs = econ.codex;
  const box = document.getElementById('codexBox');
  if (box) {
    let tierRows = '';
    for (let r = 1; r <= 10; r++) {
      const w = codexStep(r);
      const t = cs.byTier[r];
      tierRows +=
        '<div class="ct-row' + (t ? ' on' : '') + '">' +
          '<span class="ct-name">' + TIER_NAMES[r] + '</span>' +
          '<span class="ct-rate">+' + fmtRatePct(w.kind) + '%/★+' + fmtRatePct(w.star) + '%</span>' +
          (t ? '<span class="ct-own">' + fmtPct(t.kindBonus + t.starBonus) + '</span>' : '') +
        '</div>';
    }
    box.innerHTML =
      '<div class="cb-top"><span>🃏 도감 채굴 보너스</span><strong>채굴 ×' + econ.col.toFixed(2) + '</strong></div>' +
      '<div class="cb-formula">' +
        '보유 <span class="k">' + cs.kinds + '종</span> (' + fmtPct(cs.kindBonus) + ')' +
        ' + 총 <span class="k">' + cs.stars + '★</span> (' + fmtPct(cs.starBonus) + ')' +
        ' = <em>' + fmtPct(cs.bonus) + '</em>' +
      '</div>' +
      '<div class="cb-tiers">' + tierRows + '</div>' +
      '<div class="cb-tip"><ul class="h-list">' +
        '<li><b>등급별 차등 적용</b> — 아이언 1종 +0.4%/★+0.16% ~ 챌린저 1종 +22%/★+8.8%.</li>' +
        '<li>밝은 줄이 지금 모은 등급이고, 상위 티어일수록 · ★을 모을수록 훨씬 크게 올라요.</li>' +
        '<li>치킨 채굴 보너스·🏆 업적 배율과 함께 곱해집니다.</li>' +
      '</ul></div>';
  }

  renderFilters();
  renderOwnFilters();
  renderCollectionGrid();
}

/* ---------- 🏺 유물 도감 (도감 탭 · 유물 서브탭) ---------- */
/* 서브탭 상태를 화면에 반영: 활성 탭 표시 + 카드 패널/유물 패널 교체 */
function syncColSub() {
  const wrap = document.getElementById('colSubTabs');
  if (wrap) {
    wrap.querySelectorAll('[data-colsub]').forEach(function (b) {
      const on = b.getAttribute('data-colsub') === colSubTab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }
  const card = document.getElementById('colCardPanel');
  const relicPanel = document.getElementById('relicCodexPanel');
  if (card) card.classList.toggle('hidden', colSubTab !== 'cards');
  if (relicPanel) relicPanel.classList.toggle('hidden', colSubTab !== 'relics');
}

function toggleColHelp() {
  const view = document.getElementById('viewCollection');
  if (!view) return;
  const on = view.classList.toggle('help-open');
  ['colHelpBtn', 'rcxHelpBtn'].forEach(function (id) {
    const b = document.getElementById(id);
    if (b) {
      b.classList.toggle('on', !!on);
      b.setAttribute('aria-expanded', on ? 'true' : 'false');
    }
  });
}

/* 유물 도감에서 바로 장착 — 전투 중에는 기존 규칙대로 막고 토스트로 알린다 */
function codexEquipRelic(id) {
  const def = RELIC_BY_ID[id];
  if (!def || relicLv(id) < 1) return;
  if (battleInProgress()) { toast('전투 중에는 유물을 바꿀 수 없어요'); return; }
  if (equippedRelic() === id) return;
  relicAction('equip', id);
}

/* 유물 도감에서 바로 승급 */
function codexPromoteRelic(id) {
  upgradeRelicGrade(id);
  renderRelicCodex();
}

function renderRelicCodex() {
  /* 2026-12-28(4): 유물 1칸 해금 전에는 유물 도감도 잠금 안내만 */
  const relicOpen = (typeof relicFirstSlotUnlocked === 'function') ? relicFirstSlotUnlocked() : true;
  const rcPanel = document.getElementById('relicCodexPanel');
  if (rcPanel) rcPanel.classList.toggle('locked', !relicOpen);
  const rcLock = document.getElementById('relicCodexLockNote');
  if (rcLock) rcLock.classList.toggle('show', !relicOpen);
  const titleText = document.getElementById('rcxTitleText');
  if (titleText) titleText.textContent = '🏺 유물 도감 (' + RELICS.length + '종)';
  const cnt = document.getElementById('rcxCountText');
  if (cnt) cnt.textContent = '보유 ' + relicUnlockedCount() + ' / ' + RELICS.length + '종';
  const hint = document.getElementById('rcxHintText');
  if (hint) {
    /* 2026-12-25(3): 두괄식 요약 + • 불릿 + 구분선 + 접이식 토글 (문구·수치는 원문 그대로) */
    const txt = '<div class="h-lead">🍗 치킨으로 유물을 뽑아 모으고, Lv.10에서 승급해 다음 등급으로 올려요.</div>' +
      '<ul class="h-list">' +
        '<li><b>🏺 🍗 치킨으로 유물 뽑기</b> — 1회·5회 뽑기가 있어요. 1회 비용은 25🍗에서 시작해 보유 유물 누적 레벨(유물마다 (등급-1)×10 + 레벨)이 2 오를 때마다 1🍗씩 올라요(지금 1회 ' + relicPullCost() + '🍗). 5회 뽑기는 5번 비용을 합쳐 내요.</li>' +
        '<li><b>🏅 5등급 · 승급</b> — 일반 → 고급 → 희귀 → 영웅 → 전설 5등급이에요. 같은 유물이 또 나오면 레벨이 올라 효과가 세지고, Lv.10에서 🍗 승급하면 다음 등급 Lv.1이 돼요. 승급비는 고급 100 · 희귀 250 · 영웅 500 · 전설 1,000🍗예요.</li>' +
        '<li><b>🛡️ 장착</b> — 지금 장착 칸은 ' + relicUnlockedSlots() + '칸이에요(최대 3칸 · STAGE 5 클리어 후 1칸 · 스테이지 10·20 클리어마다 +1칸).</li>' +
      '</ul>' +
      '<div class="h-sep"></div>' +
      '<details class="h-tog"><summary>📈 Lv.10 누적 · 👑 만렙 · 🏵️ 아티팩트</summary><div class="h-tog-body"><ul class="h-list">' +
        '<li><b>📈 Lv.10 누적</b> — 일반~영웅은 Lv.10에서 더 뽑히면 효과는 Lv.10에서 멈추지만 뽑기 풀에 남아 <b>Lv.10/10 (+N)</b>으로 넘친 레벨이 쌓여요. 승급하면 쌓인 만큼 레벨이 더 올라가요(효과 감소 없음).</li>' +
        '<li><b>👑 만렙 · 🏵️ 아티팩트</b> — 전설 Lv.10이 최종 만렙이라 뽑기 풀에서 빠져요. 유물 ' + RELICS.length + '종을 모두 전설 Lv.10으로 만들면 🏵️ 아티팩트가 해금돼요.</li>' +
      '</ul></div></details>';
    if (hint.dataset.rcxHint !== txt) {
      hint.innerHTML = txt;
      hint.dataset.rcxHint = txt;
    }
  }

  renderRelicCodexBonusBox();

  const eq = document.getElementById('rcxEquipped');
  if (eq) {
    const parts = relicEqMarkup();
    eq.className = 'shop-relic-eq rcx-eq' + (parts.on ? ' on' : '');
    eq.innerHTML = parts.html;
  }

  renderRelicFilters();
  renderRelicGrid();
  updateRelicPromoteButtons();
}

/* 🏺 유물 도감 전투 보너스 박스 — 카드 도감 .codex-box 와 같은 규격 */
function renderRelicCodexBonusBox() {
  const box = document.getElementById('relicCodexBonusBox');
  if (!box) return;
  const rs = relicCodexStats();
  box.innerHTML =
    '<div class="cb-top"><span>🏺 유물 도감 전투 보너스</span><strong>전투 ×' + fmtMult2(rs.mult) + '</strong></div>' +
    '<div class="cb-formula">' +
      '보유 <span class="k">' + rs.kinds + '종</span> (' + fmtPctHalf(rs.kindBonus) + ')' +
      ' + 총 <span class="k">' + rs.totalLevels + '레벨</span> (' + fmtPctHalf(rs.levelBonus) + ')' +
      ' = <em>' + fmtPctHalf(rs.bonus) + '</em> (종당 +1% · 레벨당 +0.2% · 등급 승급분 포함)' +
    '</div>' +
    '<div class="cb-tip">' + (rs.bonus > 0
      ? '내 덱 카드의 ❤ HP · ⚔ ATK 에 곱해집니다. 적 카드에는 적용되지 않고, 장착한 유물 효과·🏆 업적·💫 환생 배율과도 함께 곱해져요.'
      : '아직 보유한 유물이 없어 보너스가 없어요 — 🍗 치킨 뽑기로 유물을 모으면 여기서 배율이 올라갑니다.') +
    '</div>';
}

function renderRelicFilters() {
  const strip = document.getElementById('relicFilterStrip');
  if (!strip) return;
  strip.innerHTML = '';
  const kinds = relicUnlockedCount();
  const opts = [
    { key: 'all', name: '전체 ' + RELICS.length },
    { key: 'own', name: '보유 ' + kinds },
    { key: 'none', name: '미보유 ' + (RELICS.length - kinds) }
  ];
  for (const o of opts) {
    const chip = document.createElement('button');
    chip.className = 'filter-chip own' + (relicOwnFilter === o.key ? ' active' : '');
    chip.textContent = o.name;
    chip.addEventListener('click', function () {
      relicOwnFilter = o.key;
      renderRelicFilters();
      renderRelicGrid();
    });
    strip.appendChild(chip);
  }
}

/* 다음 레벨 미리보기 한 줄 — Lv.10 이면 승급 전/후 수치를 그대로 보여 준다 */
function relicNextLine(def, lv) {
  const g = relicGradeOf(def.id);
  if (lv >= RELIC_MAX_LV) {
    if (relicCanPromote(def.id)) {
      const gdef = relicGradeDef(g + 1);
      return '<div class="rcx-next up"><b>⬆️ ' + gdef.name + ' 승급 시</b><br>' +
        relicGradeDef(g).name + ' Lv.' + RELIC_MAX_LV + ' ' + def.vals(RELIC_MAX_LV, g) +
        ' → <b>' + gdef.name + ' Lv.1 ' + def.vals(1, g + 1) + '</b></div>';
    }
    return '<div class="rcx-next"><b>최고 등급 · ' + relicLvText(def.id) + '</b> · 최대 효과</div>';
  }
  const cur = def.brief(lv);
  const nxt = def.brief(lv + 1);
  if (nxt === cur) return '<div class="rcx-next"><b>Lv.' + (lv + 1) + '</b> · 최대 효과</div>';
  return '<div class="rcx-next"><b>다음 Lv.' + (lv + 1) + '</b> · ' + nxt + '</div>';
}

function renderRelicGrid() {
  const grid = document.getElementById('relicCodexList');
  if (!grid) return;
  grid.innerHTML = '';
  const eqIds = equippedRelicIds();

  let list = RELICS;
  if (relicOwnFilter === 'own') list = RELICS.filter(function (r) { return relicLv(r.id) > 0; });
  else if (relicOwnFilter === 'none') list = RELICS.filter(function (r) { return relicLv(r.id) < 1; });

  /* ⬆️ 승급 가능한 유물은 도감에서도 맨 위로 (묶음 안 순서는 기존 그대로) */
  list = list.slice().sort(function (a, b) {
    return (relicCanPromote(a.id) ? 0 : 1) - (relicCanPromote(b.id) ? 0 : 1);
  });

  if (!list.length) {
    const note = document.createElement('div');
    note.className = 'col-empty';
    note.textContent = relicOwnFilter === 'own'
      ? '아직 보유한 유물이 없어요 — 🍗 치킨 뽑기로 모아 보세요'
      : RELICS.length + '종을 모두 모았어요! 🏆';
    grid.appendChild(note);
    return;
  }

  for (const def of list) {
    const lv = relicLv(def.id);
    const has = lv > 0;
    const isOn = has && eqIds.indexOf(def.id) >= 0;
    const promotable = has && relicCanPromote(def.id);
    const maxed = has && relicIsMaxed(def.id);
    const card = document.createElement('div');
    card.className = 'rcx-card' + (isOn ? ' on' : '') + (has ? '' : ' locked') +
      (promotable ? ' can-up' : '') + (maxed ? ' maxed' : '');

    let tag = '';
    if (isOn) tag = '<span class="rc-tag on">장착중</span>';
    else if (!has) tag = '<span class="rc-tag lock">미보유</span>';
    else if (maxed) tag = '<span class="rc-tag max">최고</span>';

    const eff = has ? def.desc(relicEffLv(def.id)) : def.desc(1);
    const next = has
      ? relicNextLine(def, relicEffLv(def.id))
      : '<div class="rcx-next"><b>Lv.2</b> · ' + def.brief(2) + '</div>';

    let btns = '';
    if (!has) {
      btns = '<button class="btn rcx-btn rc-btn-lock" disabled>🔒 뽑기로 획득</button>';
    } else {
      if (promotable) {
        const upCost = relicNextGradeCost(def.id);
        btns += '<button class="btn rcx-btn rc-btn-up" data-rcx="promote" data-id="' + def.id + '"' +
          ((state.chicken || 0) < upCost ? ' disabled' : '') + '>⬆️ ' +
          relicGradeDef(relicGradeOf(def.id) + 1).name + ' 승급 · 🍗' +
          upCost + '</button>';
      }
      if (!isOn) {
        btns += '<button class="btn btn-1 rcx-btn" data-rcx="equip" data-id="' + def.id + '">장착하기</button>';
      }
    }

    card.innerHTML =
      '<div class="rcx-top">' +
        '<span class="rcx-ico">' + def.icon + '</span>' +
        '<span class="rcx-name">' + def.name +
          (has ? relicGradeBadgeHTML(def.id) + '<span class="rcx-lv">' + relicLvText(def.id) + '</span>' : '') +
        '</span>' +
        tag +
      '</div>' +
      '<div class="rcx-eff">' + eff + '</div>' +
      next + (btns ? '<div class="rcx-btns">' + btns + '</div>' : '');
    grid.appendChild(card);
  }
}

/* ================= 🏆 업적 화면 ================= */

function updateAchBadge() {
  const badge = document.getElementById('achBadge');
  if (!badge) return;
  const n = achReadyList().length;
  badge.textContent = n > 99 ? '99+' : String(n);
  badge.classList.toggle('show', n > 0);
}

function renderAchievements() {
  const view = document.getElementById('viewAchievements');
  if (!view || view.classList.contains('hidden')) { updateAchBadge(); return; }

  /* 계열당 카드 1장 — 열린 단계(가장 앞선 미수령 단계)만 보여준다.
     🏵️ 숨겨진 아티팩트 업적은 해금 전에는 계열·목록·달성 합계 어디에도 잡히지 않는다. */
  const chainOrder = achVisibleChainOrder();
  const cards = [];
  let doneCount = 0;
  for (const g of chainOrder) {
    const meta = ACH_CHAINS[g] || { icon: '🏆', name: '' };
    const steps = achVisibleSteps(g);
    for (const a of steps) {
      if (isAchClaimed(a.id) || achValue(a) >= a.target) doneCount++;
    }
    const open = achChainOpen(g);
    if (!open) {
      cards.push({ group: g, meta: meta, steps: steps, open: null, cur: 0, ready: false, ratio: 1 });
      continue;
    }
    const cur = achValue(open);
    cards.push({
      group: g, meta: meta, steps: steps, open: open, cur: cur,
      ready: cur >= open.target,
      ratio: open.target > 0 ? Math.min(1, cur / open.target) : 1
    });
  }

  const readyCards = cards.filter(function (c) { return c.open && c.ready; });
  const goingCards = cards.filter(function (c) { return c.open && !c.ready; });
  const doneCards = cards.filter(function (c) { return !c.open; });
  readyCards.sort(function (x, y) { return y.ratio - x.ratio; });
  goingCards.sort(function (x, y) { return y.ratio - x.ratio; });
  const ordered = readyCards.concat(goingCards, doneCards);

  const total = achTotalSteps();   /* 숨긴 업적 제외 — 해금 후에는 아티팩트 7단계까지 포함 */

  const lbl = view.querySelector('.as-label');
  if (lbl) lbl.textContent = '🏆 업적 · ' + chainOrder.length + '계열';

  document.getElementById('achDoneText').textContent = doneCount;
  document.getElementById('achTotalText').textContent = total;
  document.getElementById('achSummaryBar').style.width = (total ? Math.round((doneCount / total) * 100) : 0) + '%';

  /* 🏆 지금 적용 중인 영구 배율 — 수령한 업적들의 %p 합 */
  const permMine = document.getElementById('achPermMine');
  if (permMine) permMine.textContent = '🍔 채굴 ' + fmtPctHalf(achMiningPct() / 100);
  const permStat = document.getElementById('achPermStat');
  if (permStat) permStat.textContent = '⚔️ 전투 ' + fmtPctHalf(achStatPct() / 100);

  const readyCount = achReadyList().length;
  const readyText = document.getElementById('achReadyText');
  readyText.textContent = readyCount ? '수령 가능 ' + readyCount + '개' : '수령 가능한 보상 없음';
  readyText.classList.toggle('on', readyCount > 0);

  const allBtn = document.getElementById('achClaimAllBtn');
  if (allBtn) allBtn.disabled = readyCount === 0;

  const list = document.getElementById('achList');
  const items = [];
  for (const c of ordered) {
    const a = c.open;
    const stepTotal = c.steps.length;
    const isDone = !a;

    let body =
      '<div class="ac-top">' +
        '<span class="ac-chain">' + c.meta.name + '</span>' +
        '<span class="ac-step">' + (isDone ? stepTotal + ' / ' + stepTotal : 'STEP ' + a.step + ' / ' + stepTotal) + '</span>' +
      '</div>';

    if (isDone) {
      body +=
        '<div class="ac-title done-title">✅ 모든 단계 완료</div>' +
        '<div class="ac-cond">' + c.meta.name + ' ' + stepTotal + '단계를 모두 수령했어요</div>';
    } else {
      const pct = Math.round(c.ratio * 100);
      const shown = Math.min(c.cur, a.target);
      let chainReady = 0;
      for (const s of c.steps) {
        if (!achHiddenNow(s) && !isAchClaimed(s.id) && achValue(s) >= s.target) chainReady++;
      }
      body +=
        '<div class="ac-title">' + a.title + '</div>' +
        '<div class="ac-cond">' + a.cond + '</div>' +
        '<div class="ac-prog">' +
          '<div class="ac-track"><div class="ac-fill" style="width:' + pct + '%"></div></div>' +
          '<span class="ac-num">' + shown.toLocaleString() + ' / ' + a.target.toLocaleString() + '</span>' +
        '</div>' +
        (chainReady > 1 ? '<div class="ac-more">지금 ' + chainReady + '단계까지 수령 가능</div>' : '');
    }

    let right = '';
    if (isDone) {
      right = '<span class="ac-done-tag">✓ 완료</span>';
    } else {
      right =
        '<div class="ac-rewards">' +
          (a.miningPct ? '<span class="ac-reward" title="수령하면 영구 채굴 +' + achPctNum(a.miningPct) + '%">🍔 채굴 +' + achPctNum(a.miningPct) + '%</span>' : '') +
          (a.statPct ? '<span class="ac-reward power" title="수령하면 영구 전투 HP·ATK +' + achPctNum(a.statPct) + '%">⚔️ 전투 +' + achPctNum(a.statPct) + '%</span>' : '') +
        '</div>' +
        (c.ready ? '<button class="ac-btn" data-ach="' + a.id + '">수령</button>' : '');
    }

    /* 계열 키로 노드를 재사용 — 수령해도 다른 카드는 그대로 둔다 */
    items.push({
      key: c.group,
      cls: 'ach-card' + (c.ready ? ' claimable' : '') + (isDone ? ' done' : ''),
      html:
        '<div class="ac-icon">' + c.meta.icon + '</div>' +
        '<div class="ac-body">' + body + '</div>' +
        '<div class="ac-right">' + right + '</div>'
    });
  }
  patchList(list, items);

  updateAchBadge();
}

/* ================= ⚔️ 전투 화면 — 전장 · 전투 연출 · 결과 ================= */

/* ---------- 전투 렌더 ---------- */
/* editSlot 을 넘기면 그 카드가 전장에서 바로 눌러 교체되는 슬롯이 된다 (전투 중엔 넘기지 않음) */
function fighterHTML(f, editSlot) {
  const pct = Math.max(0, (f.hp / f.maxHp) * 100);
  const editable = (typeof editSlot === 'number');
  return '' +
    '<div class="fighter ' + f.side + ' tier-' + f.rank + (f.alive ? '' : ' dead') + (editable ? ' deck-edit' : '') + '" id="' + f.side + '-f' + f.idx + '"' +
      (editable ? ' data-deck-slot="' + editSlot + '" role="button" tabindex="0" title="눌러서 카드 바꾸기"' : '') + '>' +
      (editable ? '<span class="f-edit-pin">✎</span>' : '') +
      '<div class="f-emoji">' + f.icon + '</div>' +
      '<div class="f-name">' + f.name + '</div>' +
      '<div class="hp-bar"><div class="hp-ghost"></div><div class="hp-fill" style="width:' + pct + '%"></div></div>' +
      '<div class="f-hp">' + fmt(f.hp) + ' / ' + fmt(f.maxHp) + '</div>' +
      '<div class="f-atk">⚔ ' + fmt(f.atk) + '</div>' +
      ((f.shield || 0) > 0 ? '<div class="f-shield">🛡 ' + fmt(f.shield) + '</div>' : '') +
    '</div>';
}

function renderArena() {
  const st = getStage(pve.stage);
  const running = !!(battle && battle.running);
  const myBox = document.getElementById('myFighters');
  let en;
  if (running) {
    en = battle.en;
    /* 전투 중에는 카드 교체를 막는다 — 연출 그대로, 클릭 연결도 붙이지 않는다 */
    myBox.innerHTML = battle.my.map(function (f) { return fighterHTML(f); }).join('');
  } else {
    en = buildEnemyFighters(st);
    /* 전장이 곧 내 덱 편성판 — 슬롯 3칸을 그대로 그리고 누르면 그 자리에서 교체 */
    let myHtml = '';
    for (let i = 0; i < 3; i++) {
      const it = deckSlotItem(i);
      if (it) {
        myHtml += fighterHTML(makeFighter(it, 'mine', i), i);
      } else {
        myHtml +=
          '<div class="fighter mine deck-edit empty-slot" id="mine-f' + i + '" data-deck-slot="' + i + '" role="button" tabindex="0" title="눌러서 카드 넣기">' +
            '<div class="f-plus">＋</div>' +
            '<div class="f-empty">카드 선택</div>' +
          '</div>';
      }
    }
    myBox.innerHTML = myHtml;
  }
  const myLabel = document.getElementById('myLabel');
  if (myLabel) myLabel.textContent = '내 덱';
  document.getElementById('foeLabel').textContent = '적';
  document.getElementById('foeFighters').innerHTML = en.map(function (f) { return fighterHTML(f); }).join('');
  document.getElementById('roundText').textContent = running
    ? 'ROUND ' + battle.round
    : (pve.cleared.indexOf(st.stage) >= 0 ? 'CLEARED' : 'READY');
}

/* ⚔️ 내 덱 조작 바 — 카드는 전장(#myFighters)에만 그린다 */
function renderDeckBar() {
  const autoDeckTgl = document.getElementById('autoDeckToggleBtn');
  if (autoDeckTgl) {
    autoDeckTgl.textContent = state.autoDeck ? '⚡ 자동 배치 ON' : '⚡ 자동 배치 OFF';
    autoDeckTgl.classList.toggle('is-on', !!state.autoDeck);
  }
}

function renderBattle() {
  updateFightButtonUI();

  const st = getStage(pve.stage);
  document.getElementById('deckPowerText').textContent = fmt(deckPower());
  updatePrestigeUI();

  const strip = document.getElementById('stageStrip');
  const stripSig = pve.stage + '|' + pve.maxCleared + '|' + pve.cleared.join(',');
  if (strip.__sig !== stripSig) {
    strip.__sig = stripSig;
    strip.innerHTML = '';
    const lastShown = Math.min(STAGE_MAX + 2, Math.max(15, pve.maxCleared + 2, pve.stage));
    for (let n = 1; n <= lastShown; n++) {
      const locked = n > pve.maxCleared + 1;
      const cleared = pve.cleared.indexOf(n) >= 0;
      const chip = document.createElement('button');
      chip.className = 'stage-chip' + (pve.stage === n ? ' active' : '') +
        (cleared ? ' cleared' : '') + (locked ? ' locked' : '');
      chip.innerHTML = '<span class="sc-num">' + n + '</span>';
      if (!locked) {
        (function (stageNum) {
          chip.addEventListener('click', function () {
            if (battle && battle.running) { toast('전투가 끝나면 이동할 수 있어요'); return; }
            if (battleAuto) battleAutoOff('manual');
            if (pve.stage !== stageNum) battleAutoRetries = 0;   /* 스테이지 변경 시 연패 카운터 리셋 */
            pve.stage = stageNum;
            saveAll();
            renderBattle();
          });
        })(n);
      }
      strip.appendChild(chip);
    }
  }

  document.getElementById('stageTitle').textContent = 'STAGE ' + st.stage;
  const clearedNow = pve.cleared.indexOf(st.stage) >= 0;
  /* 상대 덱 등급(아이언~챌린저) 배지는 전투에 쓸모가 없어 뺐다 —
     st.tier 는 적 HP·ATK 계산(getStage → buildEnemyFighters)에만 그대로 쓴다. */
  document.getElementById('stageMeta').innerHTML =
    '<span>적 ' + st.count + '명</span>' +
    '<span>· ' + (clearedNow ? '클리어 완료' : '첫 클리어 +' + fmtChickenShort(stageFirstReward(st.stage)) + ' 🍗') + '</span>';

  /* 활성 칩이 바뀔 때만 가로 스크롤한다 (매 렌더 touch 없이) */
  if (strip.__active !== pve.stage) {
    const actChip = strip.querySelector('.stage-chip.active');
    if (actChip) strip.scrollLeft = Math.max(0, actChip.offsetLeft - 16);
    strip.__active = pve.stage;
  }

  renderDeckBar();
  renderRelicBar();
  if (!battle || !battle.running) battle = null;
  renderArena();

  const fb = document.getElementById('fightBtn');
  const running = !!(battle && battle.running);
  fb.disabled = running || firstPullLocked();
  fb.textContent = running
    ? '⚔️ 전투 중…'
    : '⚔️ STAGE ' + st.stage + ' 도전';
  updateAutoBattleUI();
}

/* 전투 화면(전투 탭)을 보고 있을 때만 전투 연출을 그린다.
   다른 탭을 보는 동안 백그라운드로 도는 전투는 상태·로그·보상만 처리하고 화면 연출은 건너뛴다 (20261224-2). */
function battleFxVisible() {
  return appTab === 'battle' && document.visibilityState !== 'hidden';
}

function fighterDom(f) {
  return document.getElementById(f.side + '-f' + f.idx);
}

function spawnFloat(f, text, cls) {
  if (!battleFxVisible()) return;
  const el = fighterDom(f);
  if (!el) return;
  const div = document.createElement('div');
  div.className = 'dmg-float' + (cls ? ' ' + cls : '');
  div.textContent = text;
  /* 숫자가 항상 같은 자리에 겹치지 않게 좌우로 흩는다 */
  const dx = (Math.round((Math.random() - 0.5) * 26)) + 'px';
  if (div.style && div.style.setProperty) div.style.setProperty('--dx', dx);
  else if (div.style) div.style['--dx'] = dx;
  el.appendChild(div);
  setTimeout(function () { if (div.parentNode) div.parentNode.removeChild(div); }, 900);
}

/* 카드가 피격될 때: 떨림 + 플래시 (치명타는 금빛으로 더 크게) + 아레나 반동 */
function hitFx(f, crit) {
  if (!battleFxVisible()) return;
  const el = fighterDom(f);
  if (!el) return;
  el.classList.remove('hit', 'hit-crit');
  void el.offsetWidth;
  el.classList.add(crit ? 'hit-crit' : 'hit');
  if (el._hitT) clearTimeout(el._hitT);
  el._hitT = setTimeout(function () {
    el.classList.remove('hit', 'hit-crit');
    el._hitT = null;
  }, crit ? 360 : 300);
  if (crit) arenaKick();
}

/* 유물이 특정 카드에 걸릴 때: 테두리가 금빛으로 한 번 빛난다 */
function goldPulse(f) {
  if (!battleFxVisible()) return;
  const el = fighterDom(f);
  if (!el) return;
  el.classList.remove('gold-glow');
  void el.offsetWidth;
  el.classList.add('gold-glow');
  setTimeout(function () { el.classList.remove('gold-glow'); }, 760);
}

function arenaKick() {
  if (!battleFxVisible()) return;
  const box = document.getElementById('arenaBox');
  if (!box) return;
  box.classList.remove('kick');
  void box.offsetWidth;
  box.classList.add('kick');
  setTimeout(function () { box.classList.remove('kick'); }, 260);
}

/* 아레나 상단 유물 발동 배지 */
function relicPulse(rid, txt) {
  if (!battleFxVisible()) return;
  const box = document.getElementById('relicPulse');
  if (!box) return;
  const def = RELIC_BY_ID[rid];
  if (!def) return;
  box.innerHTML = '<span>' + def.icon + '</span><span>' + def.name + '</span>' +
    (txt ? '<span class="rp-txt">' + txt + '</span>' : '');
  box.classList.remove('show');
  void box.offsetWidth;
  box.classList.add('show');
}

/* 체력바·수치·보호막만 다시 그림 */
function syncFighterDom(f) {
  if (!battleFxVisible()) return;   /* 숨은 전투 화면은 돌아올 때 renderArena 가 현재 상태로 다시 그린다 */
  const el = fighterDom(f);
  if (!el) return;
  const pctNow = Math.max(0, Math.min(100, Math.round((f.hp / f.maxHp) * 10000) / 100));
  const pctPrev = (typeof f._pctShown === 'number') ? f._pctShown : pctNow;
  const fill = el.querySelector('.hp-fill');
  const ghost = el.querySelector('.hp-ghost');
  if (ghost) {
    if (pctNow < pctPrev - 0.4) {
      /* 깎일 때: 잔상은 이전 값에 머물렀다가 따라 내려온다 */
      ghost.style.transition = 'none';
      ghost.style.width = pctPrev + '%';
      void ghost.offsetWidth;
      ghost.style.transition = '';
      ghost.style.width = pctNow + '%';
    } else {
      ghost.style.width = pctNow + '%';
    }
  }
  if (fill) fill.style.width = pctNow + '%';
  const hpEl = el.querySelector('.f-hp');
  if (hpEl) hpEl.textContent = fmt(Math.max(0, f.hp)) + ' / ' + fmt(f.maxHp);
  el.classList.toggle('low', !!f.alive && pctNow <= 30);
  let sh = el.querySelector('.f-shield');
  if ((f.shield || 0) > 0) {
    if (!sh) {
      sh = document.createElement('div');
      sh.className = 'f-shield';
      el.appendChild(sh);
    }
    sh.textContent = '🛡 ' + fmt(f.shield);
  } else if (sh && sh.parentNode) {
    sh.parentNode.removeChild(sh);
  }
  f._pctShown = pctNow;
}

function logLine(txt) {
  const el = document.getElementById('battleLog');
  const div = document.createElement('div');
  div.className = 'log-line';
  div.textContent = txt;
  el.appendChild(div);
  while (el.children.length > 40) el.removeChild(el.firstChild);
  el.scrollTop = el.scrollHeight;
}

/* ♻️ 패배시 재도전 스위치 — 화면 설정이라 저장한다(연속 도전 자체는 저장하지 않음) */
function toggleRetryOnLose() {
  battleRetryOnLose = !battleRetryOnLose;
  if (!battleRetryOnLose) battleAutoRetries = 0;   /* 재도전 해제 시 연패 카운터 리셋 */
  try { localStorage.setItem(RETRY_ON_LOSE_KEY, battleRetryOnLose ? '1' : '0'); } catch (e) {}
  updateAutoBattleUI();
  toast(battleRetryOnLose
    ? '✓ 패배해도 같은 스테이지에 계속 도전'
    : '✓ 패배하면 연속 도전을 멈춥니다');
}

function updateAutoBattleUI() {
  /* ⏹ 정지를 눌러 진행 중인 전투가 끝나기를 기다리는 동안(다음 판 예약 없음) */
  const pending = (typeof battleAutoStopPending === 'function') && battleAutoStopPending();
  const active = battleAuto || pending;
  const btn = document.getElementById('autoBattleBtn');
  if (btn) {
    btn.classList.toggle('on', active);
    btn.textContent = active ? (pending ? '⏹ 정지 중' : '⏹ 정지') : '🔁 연속 도전 & 3배속';
    btn.disabled = (typeof firstPullLocked === 'function') && firstPullLocked();
  }
  const rbtn = document.getElementById('retryOnLoseBtn');
  if (rbtn) {
    rbtn.classList.toggle('on', battleRetryOnLose);
    rbtn.textContent = '✓ 패배시 재도전';
  }
  const strip = document.getElementById('autoStrip');
  if (strip) strip.classList.toggle('show', active);
  const txt = document.getElementById('autoStripText');
  if (txt) txt.textContent = pending
    ? '⏹ 이번 전투가 끝나면 멈춰요'
    : battleAuto
      ? (battleRetryOnLose && battleAutoRetries > 0
          ? '🔁 STAGE ' + pve.stage + ' · 재도전 ' + battleAutoRetries + '연패'
          : '🔁 STAGE ' + pve.stage + ' 진행 중')
      : '';
  const sk = document.getElementById('autoStreak');
  if (sk) sk.textContent = battleAutoStreak > 0 ? (battleAutoStreak + '연승') : '—';
  updateEnemyRerollBtn();
}

/* 2026-12-28(4): 첫 클리어로 새로 열리는 기능 안내 (1회차 전용 — prestige.count >= 1 이면 showResult 가 통째로 생략).
   · ST1 파견 첫 해금 / ST5 유물 첫 칸 / ST6 스탯 강화 / ST15 환생
   · ST3·7·12·14 뽑기 기계 + 같은 스테이지에서 열리는 파견 칸(ST3·7·12·14)
   · 같은 스테이지에서 여러 개가 겹치면 한 박스에 함께 보여 준다. */
function machineUnlockDesc(m) {
  return TIER_NAMES[m.minRank] + '~' + TIER_NAMES[m.maxRank] + ' 등급 카드를 뽑을 수 있어요.';
}
function stageUnlockEntries(stageNum) {
  const out = [];
  if (stageNum === 1) {
    out.push({ icon: '🗺️', title: '파견 해금', desc: '클리어한 스테이지에 카드를 보내 두면 🍗 치킨을 벌어 와요. 다음 칸은 STAGE 3 클리어 시 열려요.' });
  }
  for (const k of MACHINE_ORDER) {
    if (machineUnlockStage(k) === stageNum) {
      const m = MACHINES[k];
      out.push({ icon: '🔓', title: m.icon + ' ' + m.name + ' 해금', desc: machineUnlockDesc(m) });
    }
  }
  if (stageNum === 5) {
    out.push({ icon: '🏺', title: '유물 해금', desc: '🍗 치킨으로 유물을 뽑아 장착하면 전투에 특별한 효과가 붙어요. 다음 칸은 STAGE 10 클리어 시 열려요.' });
  }
  if (stageNum === 6) {
    out.push({ icon: '⚔️', title: '스탯 강화 해금', desc: '🍔을 써서 보유 카드 전체의 ❤ HP · ⚔ ATK를 올려요. 강화는 회차마다 새로 시작돼요.' });
  }
  const di = DSP_UNLOCK.indexOf(stageNum);
  if (di >= 1) {
    const nextStage = DSP_UNLOCK[di + 1];
    out.push({ icon: '🗺️', title: '파견 슬롯 ' + (di + 1) + '칸 열림',
      desc: nextStage != null
        ? '파견 칸이 늘었어요. 다음 칸은 STAGE ' + nextStage + ' 클리어 시 열려요.'
        : '마지막 파견 칸이 열렸어요. 카드를 더 보내 🍗를 모아요.' });
  }
  if (stageNum === 15) {
    out.push({ icon: '💫', title: '환생 해금', desc: '카드·버거·스테이지를 되돌리는 대신 영구 채굴·전투 배율과 💫 환생 코인을 남겨요. 전투 탭 맨 위에서 할 수 있어요.' });
  }
  return out;
}

function showResult(win, reward, firstClear, stageNum, relicFill, autoPaused) {
  const st = getStage(stageNum);
  const box = document.getElementById('resultBox');
  const hasNext = pve.maxCleared >= stageNum;
  /* 10·20 스테이지 첫 클리어로 늘어난 유물 칸이 자동으로 채워졌을 때만 한 줄 안내 */
  const relicNote = (win && relicFill && relicFill.length)
    ? '<div class="modal-sub" style="color:var(--gold);font-size:12.5px;font-weight:800;">🏺 유물 ' +
      relicUnlockedSlots() + '번째 칸 자동 장착 · ' +
      relicFill.map(function (rid) { return RELIC_BY_ID[rid].name; }).join(' · ') + '</div>'
    : '';
  /* 2026-12-28(4): 새 기능 해금 안내 — 1회차(firstClear & prestige.count===0)에만 한 박스로 통합 표시.
     환생 1회 이상이면 어떤 해금 안내도 띄우지 않는다. */
  const unlockEntries = (win && firstClear && (prestige.count || 0) === 0) ? stageUnlockEntries(stageNum) : [];
  const unlockNote = unlockEntries.length
    ? '<div class="result-unlock">' +
        '<div class="ru-head">🔓 새 기능 해금</div>' +
        unlockEntries.map(function (e) {
          return '<div class="ru-row"><div class="ru-title">' + e.icon + ' ' + e.title + '</div>' +
            '<div class="ru-desc">' + e.desc + '</div></div>';
        }).join('') +
      '</div>'
    : '';
  /* 2026-12-28(7): 연속 도전 중 1회차 첫 해금 안내가 떠서 자동 전투를 멈춘 경우에만 한 줄 안내 */
  const autoPausedNote = (win && autoPaused && unlockEntries.length > 0)
    ? '<div class="result-auto-paused">⏸️ 새 기능 확인을 위해 자동 전투를 잠시 멈췄어요</div>'
    : '';

  if (win) {
    const subTitle = firstClear ? '첫 클리어 보너스' : '이미 클리어한 스테이지';
    box.innerHTML =
      '<div class="res-emoji">🏆</div>' +
      '<div class="res-title">STAGE ' + st.stage + ' 클리어!</div>' +
      '<div class="modal-sub">' + subTitle + '</div>' +
      (reward > 0
        ? '<div class="res-reward">+' + fmtChickenShort(reward) + ' 🍗</div>'
        : '<div class="res-reward" style="font-size:15px;color:var(--text-muted);">보상 지급 완료 (첫 클리어 1회 한정)</div>') +
      relicNote +
      unlockNote +
      autoPausedNote +
      '<div class="modal-sub">보유 치킨 🍗 ' + fmtChickenShort(state.chicken) + '</div>' +
      '<div class="res-btns res-btns-2">' +
        '<button class="btn" id="boostFromResultBtn">🍗 치킨 상점</button>' +
        (hasNext
          ? '<button class="btn btn-10" id="nextStageBtn">STAGE ' + (stageNum + 1) + ' ▶</button>'
          : '<button class="btn btn-10" id="closeResultBtn">닫기</button>') +
      '</div>';
    const boostBtn = document.getElementById('boostFromResultBtn');
    if (boostBtn) {
      boostBtn.addEventListener('click', function () {
        closeModal('resultModal');
        openBoost();
      });
    }
    const nextBtn = document.getElementById('nextStageBtn');
    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        if (pve.stage <= stageNum) {
          pve.stage = stageNum + 1;
          battleAutoRetries = 0;   /* 스테이지 변경 시 연패 카운터 리셋 */
          saveAll();
        }
        closeModal('resultModal');
        renderBattle();
      });
    }
  } else {
    const pending = pve.cleared.indexOf(stageNum) < 0;
    box.innerHTML =
      '<div class="res-emoji">💀</div>' +
      '<div class="res-title">패배…</div>' +
      '<div class="modal-sub">적이 더 강해요. 카드를 더 모으거나 각성을 올리고, 덱을 바꿔 보세요.</div>' +
      (pending ? '<div class="res-reward" style="color: var(--text-muted);">첫 클리어 보상은 아직 남아 있어요</div>' : '') +
      '<div class="res-btns">' +
        '<button class="btn btn-1" id="retryBtn" aria-label="다시 도전">다시 도전</button>' +
        '<button class="btn" id="gachaFromResultBtn" aria-label="가챠 탭으로 이동">가챠</button>' +
        '<button class="btn btn-10" id="closeResultBtn">닫기</button>' +
      '</div>';
    const retryBtn = document.getElementById('retryBtn');
    if (retryBtn) {
      retryBtn.addEventListener('click', function () {
        closeModal('resultModal');
        pve.stage = stageNum;
        startBattle();
      });
    }
    const gachaBtn = document.getElementById('gachaFromResultBtn');
    if (gachaBtn) {
      gachaBtn.addEventListener('click', function () {
        closeModal('resultModal');
        switchTab('gacha');
      });
    }
  }
  /* 승리는 오른쪽 버튼이 다음 스테이지(#nextStageBtn)로 통합돼 닫기가 없을 수 있다 */
  const closeResultBtn = document.getElementById('closeResultBtn');
  if (closeResultBtn) {
    closeResultBtn.addEventListener('click', function () {
      closeModal('resultModal');
      renderBattle();
    });
  }
  openModal('resultModal');
}

/* ============ 다른 탭을 보는 동안 끝난 전투 결과 (20261224-2) ============
   전투 탭을 보고 있으면 바로 결과 창을 띄우고, 다른 탭이면 토스트로만 알린 뒤
   전투 탭으로 돌아왔을 때 결과 창을 띄운다. */
function presentBattleResult(win, reward, firstClear, stageNum, relicFill, autoPaused) {
  if (battleFxVisible()) {
    showResult(win, reward, firstClear, stageNum, relicFill, autoPaused);
    return;
  }
  pendingBattleResult = {
    win: !!win, reward: reward || 0, firstClear: !!firstClear,
    stageNum: stageNum, unlockedFill: relicFill || [], autoPaused: !!autoPaused
  };
  if (win) {
    toast('🏆 STAGE ' + stageNum + ' 클리어' +
      (reward > 0 ? ' ·\u00A0+' + fmtChickenShort(reward) + '\u00A0🍗' : '') + '\n전투 탭에서 결과 확인');
  } else {
    toast('💀 STAGE ' + stageNum + ' 패배\n전투 탭에서 결과 확인');
  }
}

function flushPendingBattleResult() {
  const r = pendingBattleResult;
  if (!r) return;
  pendingBattleResult = null;
  if (battle && battle.running) return;   /* 이미 다음 판이 진행 중이면 결과 창을 겹쳐 띄우지 않는다 */
  showResult(r.win, r.reward, r.firstClear, r.stageNum, r.unlockedFill, r.autoPaused);
}

function clearPendingBattleResult() {
  pendingBattleResult = null;
}

/* ============ 덱 편성 ============ */
function openDeckPicker(slot) {
  if (battleInProgress()) { toast('전투 중에는 덱을 바꿀 수 없어요'); return; }
  editingSlot = slot;
  document.getElementById('deckPickerTitle').textContent = '슬롯 ' + (slot + 1) + ' 카드 선택';

  const list = document.getElementById('deckPickerList');
  list.innerHTML = '';
  const ownedList = ITEMS.filter(function (it) { return (owned[it.id] || 0) > 0; })
    .map(function (it) { return { item: it, st: cardStats(it) }; })
    .sort(function (a, b) { return powerOf(b.st) - powerOf(a.st); });

  if (!ownedList.length) {
    list.innerHTML = '<div class="empty-note">아직 보유한 카드가 없어요. 가챠 탭에서 먼저 뽑아 보세요!</div>';
  }

  for (const row of ownedList) {
    const it = row.item;
    const slotsUsed = [];
    for (let i = 0; i < 3; i++) {
      if (pve.deck[i] === it.id) slotsUsed.push(i + 1);
    }
    const btn = document.createElement('button');
    const awk = awakenOf(row.st.lv);
    btn.className = 'pick-row tier-' + it.rank + (awk.cls ? ' ' + awk.cls : '');
    btn.innerHTML =
      '<span class="pick-emoji">' + it.icon + '</span>' +
      '<span class="pick-main">' +
        '<span class="pick-name">' + it.name + (slotsUsed.length ? ' <em>· 슬롯 ' + slotsUsed.join('·') + '</em>' : '') +
          (awk.cur ? ' ' + awakenBadgeHTML(row.st.lv) : '') + '</span>' +
        '<span class="pick-sub"><span class="tier-badge bg-' + it.rank + '">' + TIER_NAMES[it.rank] + '</span>' +
          '★' + row.st.lv + ' · ❤' + fmt(row.st.hp) + ' ⚔' + fmt(row.st.atk) + '</span>' +
      '</span>' +
      '<span class="pick-power">' + fmt(powerOf(row.st)) + '</span>';
    (function (itemId) {
      btn.addEventListener('click', function () { assignDeck(editingSlot, itemId); });
    })(it.id);
    list.appendChild(btn);
  }
  openModal('deckPicker');
}

/* ================= 🧰 공통 — 스크롤 유지 · 목록 패치 · 전체 렌더 ================= */

/* ============ 목록 갱신 도우미 ============
   수령·승급 직후 목록을 innerHTML 로 통째로 갈아 버리면 ① 스크롤 위치가 튀고
   ② 누르던 버튼이 사라지며 ③ iOS WKWebView 에서 페이지 스크롤이 잠긴다.
   그래서 (1) 스크롤·포커스를 잠시 보관해 되돌리고,
   (2) 목록은 키별로 기존 노드를 재사용하면서 달라진 카드만 다시 쓴다. */

const SCROLL_KEEP_SEL = '.modal-box, .pick-list, .relic-list, .rg-results, .dsp-stage-grid, .battle-log';

function keepScrollDuring(fn) {
  const y = window.scrollY || window.pageYOffset || 0;
  const saved = [];
  const els = document.querySelectorAll(SCROLL_KEEP_SEL);
  for (let i = 0; i < els.length; i++) {
    if (els[i].scrollTop) saved.push([els[i], els[i].scrollTop]);
  }
  /* 사라질 요소에 포커스가 남아 있으면 iOS 가 스크롤 제스처를 놓지 못한다 */
  const act = document.activeElement;
  if (act && act !== document.body && typeof act.blur === 'function') act.blur();
  try {
    fn();
  } finally {
    for (let i = 0; i < saved.length; i++) {
      if (saved[i][0].scrollTop !== saved[i][1]) saved[i][0].scrollTop = saved[i][1];
    }
    const y2 = window.scrollY || window.pageYOffset || 0;
    if (y2 !== y) window.scrollTo(0, y);
  }
}

/* 컨테이너 자식들을 key 기준으로 재사용한다.
   items: [{ key, tag(기본 div), cls, html }]
   - 같은 key 의 기존 노드를 그대로 쓰고, 내용이 달라졌을 때만 그 노드 하나만 다시 쓴다.
   - 순서가 바뀌면 새로 만들지 않고 노드만 옮긴다(포커스·스크롤 보존). */
function patchList(container, items) {
  if (!container) return;
  const cache = container.__patch || (container.__patch = { map: Object.create(null) });
  const oldMap = cache.map;
  const nextMap = Object.create(null);
  const alive = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    let el = oldMap[it.key];
    if (!el) el = document.createElement(it.tag || 'div');
    const cls = it.cls || '';
    if (el.className !== cls) el.className = cls;
    if (el.__html !== it.html) { el.innerHTML = it.html; el.__html = it.html; }
    nextMap[it.key] = el;
    alive.push(el);
  }
  cache.map = nextMap;
  for (let i = 0; i < alive.length; i++) {
    const cur = container.children[i];
    if (cur !== alive[i]) container.insertBefore(alive[i], cur || null);
  }
  while (container.children.length > alive.length) container.removeChild(container.lastElementChild);
}

/* ================= ⚡ 자동 편성 — 5가지 구성 선택 창 =================
   「✨ 추천 조합」을 누르면 구성 후보 5개를 계산해 선택 창을 띄운다.
   줄을 누르면 임시 선택(노란 강조)만 옮겨 가고, [적용]을 눌러야 실제로 장착된다.
   [취소]·바깥 배경을 누르면 아무것도 바꾸지 않고 창만 닫는다.
   지난번에 [적용]한 구성은 ng_autobuild_v1 에 남겨 두었다가 다시 열 때 선택 + '선택됨'으로 보여 준다. */
let autoBuildCache = null;   /* 창을 연 뒤 계산해 둔 5가지 후보 */
let autoBuildSel = null;     /* 창 안에서 지금 고른 구성 (적용 전 임시 선택) */

function openAutoBuild() {
  if (battleInProgress()) { toast('전투 중에는 덱을 바꿀 수 없어요'); return; }
  const plan = autoBuildPlan();
  /* 아직 장착할 유물이 없으면 예전처럼 카드 3장만 편성한다 */
  if (!plan) { autoDeck(false); return; }
  autoBuildCache = plan;
  /* 전에 적용해 둔 구성이 있는데 지금도 활성이면 그 줄을 선택 상태로 미리 잡아 둔다
     (처음이거나 그 구성이 지금은 비활성이면 아무 줄도 선택 안 됨) */
  autoBuildSel = plan.options.some(function (o) { return o.id === autoBuildStyle && !o.disabled; })
    ? autoBuildStyle : null;
  renderAutoBuild(plan);
  openModal('autoBuildModal');
  updateAutoBuildActions();
}

function renderAutoBuild(plan) {
  /* 20261225-5: 적 전투력(과 대비 배율)은 표시하지 않는다 — 내 덱 전투력만 보여 준다.
     추천 계산에 쓰는 plan.enemyPower · plan.powerRatio 는 내부용으로 그대로 둔다. */
  document.getElementById('aabSummary').innerHTML =
    '<span class="aab-sum-l">STAGE ' + plan.stage.stage + ' · 내 덱 <b>' + fmt(plan.myPower) + '</b></span>';

  const hint = document.getElementById('aabSlotHint');
  if (plan.slots < 3) {
    hint.textContent = '🏺 유물 ' + plan.slots + '/3칸 · STAGE ' +
      (plan.slots === 1 ? '10' : '20') + ' 클리어 시 +1칸';
    hint.style.display = '';
  } else {
    hint.textContent = '';
    hint.style.display = 'none';
  }

  const list = document.getElementById('aabList');
  list.innerHTML = '';
  plan.options.forEach(function (opt, i) {
    const row = document.createElement('button');
    row.type = 'button';
    const off = !!opt.disabled;
    const sel = !off && opt.id === autoBuildSel;
    row.className = 'aab-row' + (sel ? ' is-sel' : '') + (off ? ' is-off' : '');
    row.setAttribute('data-style', opt.id);
    row.setAttribute('aria-pressed', sel ? 'true' : 'false');
    if (off) {
      row.disabled = true;
      row.setAttribute('aria-disabled', 'true');
    }

    let relics = '';
    if (off) {
      /* 20261228-3: 테마 유물이 없거나 부족한 후보 — 유물 대신 안내 문구만 보여 주고 누를 수 없게 한다 */
      relics = '<span class="aab-lack">' + opt.lackText + '</span>';
    } else if (opt.relics.length) {
      relics = opt.relics.map(function (rid) {
        const def = RELIC_BY_ID[rid];
        return '<span class="aab-rel" title="' + def.name + '"><i>' + def.icon +
          '</i><span>' + def.name + '</span></span>';
      }).join('');
    } else {
      relics = '<span class="aab-rel none">장착할 유물 없음</span>';
    }

    /* ⭐ 추천 = 작은 테두리 칩 · 선택됨 = 마지막으로 적용한 구성 (지금 고른 줄과 별개)
       비활성 후보에는 두 배지 모두 붙이지 않는다 */
    let badges = '';
    if (!off && opt.id === plan.recommend) badges += '<span class="aab-badge rec">⭐ 추천</span>';
    if (!off && opt.id === autoBuildStyle) badges += '<span class="aab-badge on">선택됨</span>';
    if (badges) badges = '<span class="aab-badges">' + badges + '</span>';
    const reason = (!off && opt.id === plan.recommend && plan.reason)
      ? '<span class="aab-reason">' + plan.reason + '</span>' : '';
    /* 혼합 최강형처럼 활성이지만 슬롯을 다 못 채우는 경우의 부족 안내 */
    const note = (!off && opt.lackText)
      ? '<span class="aab-note">' + opt.lackText + '</span>' : '';

    row.innerHTML =
      '<span class="aab-idx">' + (i + 1) + '</span>' +
      '<span class="aab-main">' +
        '<span class="aab-top"><span class="aab-icon">' + opt.icon + '</span>' +
          '<span class="aab-name">' + opt.name + '</span>' + badges + '</span>' +
        '<span class="aab-desc">' + opt.desc + '</span>' +
        '<span class="aab-preview">' + relics + '</span>' +
        note +
        reason +
      '</span>';
    row.addEventListener('click', function () { if (!off) selectAutoBuild(opt.id); });
    list.appendChild(row);
  });
}

/* 줄을 누르면 임시 선택만 옮긴다 — 장착은 [적용]에서 */
function selectAutoBuild(styleId) {
  const plan = autoBuildCache;
  if (!plan) return;
  const opt = plan.options.filter(function (o) { return o.id === styleId; })[0];
  if (!opt || opt.disabled) return;   /* 비활성 후보는 골라지지 않는다 */
  if (autoBuildSel === styleId) return;
  autoBuildSel = styleId;
  const list = document.getElementById('aabList');
  for (let i = 0; i < list.children.length; i++) {
    const row = list.children[i];
    const on = row.getAttribute('data-style') === styleId;
    row.classList.toggle('is-sel', on);
    row.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  updateAutoBuildActions();
}

/* 하단 [적용]은 고른 구성이 있을 때만 눌린다 */
function updateAutoBuildActions() {
  const btn = document.getElementById('aabApplyBtn');
  if (!btn) return;
  const plan = autoBuildCache;
  const opt = (plan && autoBuildSel)
    ? plan.options.filter(function (o) { return o.id === autoBuildSel; })[0] : null;
  const ready = !!(opt && !opt.disabled);
  btn.disabled = !ready;
  btn.setAttribute('aria-disabled', ready ? 'false' : 'true');
}

/* [적용] — 지금 고른 구성으로 카드 + 유물을 실제 장착하고 닫는다 */
function applyAutoBuild() {
  if (!autoBuildSel) { toast('구성을 먼저 선택해 주세요'); return; }
  let plan = autoBuildCache;
  if (!plan) return;
  /* 창을 연 뒤 스테이지·덱·유물이 바뀌었으면 그때 조건으로 다시 계산한다 */
  if (autoBuildSignature() !== plan.sig) {
    plan = autoBuildPlan();
    if (!plan) return;
    autoBuildCache = plan;
  }
  const styleId = autoBuildSel;
  const fresh = plan.options.filter(function (o) { return o.id === styleId; })[0];
  if (!fresh || fresh.disabled) {
    /* 다시 계산한 조건에서 그 구성이 비활성이 됐으면 선택을 풀고 창을 새로 그린다 */
    autoBuildSel = null;
    renderAutoBuild(plan);
    updateAutoBuildActions();
    return;
  }
  const opt = autoBuildApply(plan, styleId);
  if (!opt) return;
  closeAutoBuildModal();
}

/* [취소]·바깥 배경 — 아무것도 바꾸지 않고 창만 닫는다 */
function cancelAutoBuild() {
  closeAutoBuildModal();
}

function closeAutoBuildModal() {
  autoBuildSel = null;
  autoBuildCache = null;
  closeModal('autoBuildModal');
}

function renderAll() {
  keepScrollDuring(function () {
    renderTop();
    updateArtifactTopIcon();
    /* 보이는 탭만 다시 그린다 — 숨은 탭까지 매번 갈아엎으면 강제 리플로우로 렉이 쌓인다 */
    if (appTab === 'battle') renderBattle();
    else if (appTab === 'dispatch') renderDispatch();
    else if (appTab === 'collection') renderCollection();
    else if (appTab === 'achievements') renderAchievements();
    else renderGacha();
    /* 치킨 상점을 열어 둔 채 다른 탭에서 아티팩트가 바뀌어도 상점 섹션이 바로 따라간다 */
    if (document.getElementById('boostModal').classList.contains('show')) renderShopArtifactCard();
    /* 숨은 탭이어도 항상 최신이어야 하는 배지·숫자만 따로 */
    updateAchBadge();
    updateDispatchBadge();
    updateClaimAllBtn();
    updatePullButtons();
    updateStatButtons();
    updateSlotButtons();
    updateRelicPromoteButtons();
  });
  /* 🏵️ 아티팩트 해금 순간 1회 자동 팝업 — 페이지 로드·모든 렌더에서 안전하게 체크 */
  checkArtifactUnlockPopup();
  /* 방치 보상이 전투·다른 모달 때문에 미뤄져 있었으면 지금 보여 준다 */
  if (pendingOff > 0 && typeof showOfflineModalIfReady === 'function') showOfflineModalIfReady();
  /* 20261228-8: 신규 첫 튜토리얼 말풍선 — 상태가 바뀔 때마다 한 곳에서 판정 */
  if (typeof onboardCoachSync === 'function') onboardCoachSync();
  /* 20261228-10: 파견 2단계 말풍선 — 같은 지점에서 함께 판정 */
  if (typeof dspCoachSync === 'function') dspCoachSync();
  /* 20261228-12: 유물 3단계 말풍선 — 같은 지점에서 함께 판정 */
  if (typeof relicCoachSync === 'function') relicCoachSync();
  /* 20261228-13: 스탯 강화 말풍선 — 같은 지점에서 함께 판정 */
  if (typeof statCoachSync === 'function') statCoachSync();
  /* 20261228-14: 첫 환생 말풍선 — 같은 지점에서 함께 판정 */
  if (typeof prestigeCoachSync === 'function') prestigeCoachSync();
  /* 20261228-15: 미니 슬롯 말풍선 — 같은 지점에서 함께 판정 */
  if (typeof slotCoachSync === 'function') slotCoachSync();
  /* 20261228-16: 아티팩트 말풍선 — 같은 지점에서 함께 판정 */
  if (typeof artifactCoachSync === 'function') artifactCoachSync();
}

/* ================= 📊 확률표 · 오프라인 · 탭 전환 ================= */

/* ============ 확률표/오프라인/탭 ============ */
function renderRates() {
  const m = MACHINES[state.machine];
  document.getElementById('ratesModalTitle').textContent = '📊 ' + m.name + ' 확률표';
  const list = document.getElementById('ratesList');
  list.innerHTML = '';
  for (const r of m.rates) {
    const row = document.createElement('div');
    row.className = 'rate-row';
    row.innerHTML =
      '<span class="tier-badge bg-' + r.rank + '">' + TIER_NAMES[r.rank] + '</span>' +
      '<strong>' + r.rate + '%</strong>';
    list.appendChild(row);
  }
  document.getElementById('ratesNote').textContent =
    '티어 ' + m.minRank + '~' + m.maxRank + ' · ' + machinePityMax(state.machine) + '회 천장 시 ' + m.pityName +
    ' 확정 · 1회 기본 🍔' + fmt(m.cost1) + ' (뽑을수록 +2.5%, 50번 뽑은 뒤(52회째)부터 +1.2%)' +
    (isMachineUnlocked(state.machine) ? '' : ' · 🔒 STAGE ' + machineUnlockStage(state.machine) + ' 클리어 후 해금');
}

/* ---------- 🍔 방치(오프라인) 보상 — 대기분 안전 보관 (20261228-1) ----------
   · 계산한 보상은 즉시 pending 과 localStorage(ng_offline_pending_v1)에 보관한다.
   · 수령 확정(모두 수령하기) 전까지는 state.lastSavedAt 을 건드리지 않는다.
   · 15초 자동 저장은 대기 보상이 반영한 시각(pendingOffAt)만 갱신하고 pending 를 다시 저장한다.
   · 모달을 기다리는 동안 새로 흐른 방치 시간은 기존 pending 에 합산한다 (총 24시간 상한). */
function saveOfflinePending() {
  try {
    if (pendingOff > 0) {
      localStorage.setItem(OFFLINE_PENDING_KEY, JSON.stringify({ amount: pendingOff, ms: pendingOffMs, at: pendingOffAt }));
      return true;
    }
    localStorage.removeItem(OFFLINE_PENDING_KEY);
    return true;
  } catch (e) { notifySaveFailure(); return false; }
}

function clearOfflinePending() {
  try { localStorage.removeItem(OFFLINE_PENDING_KEY); } catch (e) {}
}

function loadOfflinePending() {
  try {
    const raw = localStorage.getItem(OFFLINE_PENDING_KEY);
    if (!raw) return;
    const p = JSON.parse(raw);
    if (!p || typeof p !== 'object') return;
    const amount = Math.floor(Number(p.amount) || 0);
    const ms = Math.max(0, Math.min(OFFLINE_CAP_SEC * 1000, Math.floor(Number(p.ms) || 0)));
    const at = Number(p.at) || 0;
    if (amount > 0) {
      pendingOff = amount;
      pendingOffMs = ms;
      pendingOffAt = at > 0 ? at : Date.now();
    }
  } catch (e) { pendingOff = 0; pendingOffMs = 0; pendingOffAt = 0; }
}

/* saveAll 이 부른다 — 대기 보상이 있으면 lastSavedAt 대신 대기 보상 시각만 갱신하고 true 를 돌려준다.
   화면이 가려진 동안(백그라운드 자동 저장 포함)에는 시각을 진행하지 않는다 — 그 시간은 돌아올 때 방치 시간으로 더한다. */
function offlinePendingHold() {
  if (!(pendingOff > 0)) return false;
  if (typeof document === 'undefined' || document.visibilityState !== 'hidden') pendingOffAt = Date.now();
  saveOfflinePending();
  return true;
}

function renderOfflineModalText() {
  /* 20261225-5: 1분(60초) 미만은 초 단위로 — 40초 자리 비움 → "40초 동안" */
  const secs = Math.floor(pendingOffMs / 1000);
  let dur;
  if (secs < 60) {
    dur = secs + '초';
  } else {
    const mins = Math.floor(secs / 60);
    dur = mins >= 60 ? Math.floor(mins / 60) + '시간 ' + (mins % 60) + '분' : mins + '분';
  }
  document.getElementById('offDurText').textContent = dur + ' 동안 방치 수익이 쌓였어요!';
  document.getElementById('offGemText').textContent = '+' + fmt(pendingOff) + ' 🍔';
  const offMult = artifactOfflineMult();
  const offBonusEl = document.getElementById('offBonusText');
  if (offBonusEl) offBonusEl.textContent = offMult > 1
    ? '🏵️ 🍔 방치 보상 보너스 +' + Math.round((offMult - 1) * 100) + '% 적용'
    : '';
}

function fillOfflineModal() {
  renderOfflineModalText();
  openModal('offlineModal');
}

/* 다른 모달·전투가 끝난 뒤에 방치 보상 모달을 보여 준다 (전투 중 복귀해도 보상은 pending 에 저장됨) */
function showOfflineModalIfReady() {
  if (!(pendingOff > 0)) return false;
  if (battle && battle.running) return false;
  if (battleAuto) return false;   /* 연속 도전 중에는 판 사이에 끼어들지 않고 멈춘 뒤에 보여 준다 */
  const modal = document.getElementById('offlineModal');
  if (modal && modal.classList.contains('show')) { renderOfflineModalText(); return true; }
  const open = document.querySelectorAll('.modal-backdrop.show');
  if (open && open.length > 0) return false;
  fillOfflineModal();
  return true;
}

function checkOffline() {
  const now = Date.now();
  const capMs = OFFLINE_CAP_SEC * 1000;
  const hasPending = pendingOff > 0;
  /* 대기분이 있으면 마지막 정산 시각(pendingOffAt) 이후 새로 흐른 시간만 더한다 */
  const extraMs = hasPending
    ? Math.max(0, now - (pendingOffAt || now))
    : Math.max(0, now - (state.lastSavedAt || now));
  if (extraMs >= 20000) {
    const room = hasPending ? Math.max(0, capMs - (pendingOffMs || 0)) : capMs;
    const addMs = Math.min(extraMs, room);
    if (addMs > 0) {
      const gain = offlineGain(addMs);
      if (gain > 0) {
        pendingOff += gain;
        pendingOffMs = (hasPending ? pendingOffMs : 0) + addMs;
      }
    }
    pendingOffAt = now;
    if (pendingOff > 0) saveOfflinePending();
  }
  if (pendingOff <= 0) return;
  showOfflineModalIfReady();
}

/* 같은 탭을 다시 누르면 그 화면을 맨 위로 올린다.
   탭을 다시 그리지 않고 스크롤만 옮기므로 깜빡임이 없다.
   페이지 스크롤(window)이 본체이고, 파견 스테이지 같은 안쪽 목록도 함께 올린다.
   전투 기록은 최신 줄이 아래에 쌓이므로 손대지 않는다. */
function scrollViewToTop() {
  const smooth = !ecoMode;
  const y = window.scrollY || window.pageYOffset || 0;
  if (y > 0) {
    if (smooth) {
      try {
        window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
        /* 부드러운 스크롤 옵션을 무시하는 웹뷰에서는 한 픽셀도 움직이지 않는다.
           그때만(600ms 뒤에도 제자리) 즉시 이동으로 받쳐 준다. */
        setTimeout(function () {
          const now = window.scrollY || window.pageYOffset || 0;
          if (now === y) window.scrollTo(0, 0);
        }, 600);
      } catch (e) { window.scrollTo(0, 0); }
    } else {
      window.scrollTo(0, 0);
    }
  }
  /* 탭 안에 따로 스크롤되는 목록이 있으면 그것도 함께 맨 위로.
     모달 안 목록은 건드리지 않고, 전투 기록도 손대지 않는다(새 기록이 아래에 쌓임). */
  const lists = document.querySelectorAll('.dsp-stage-grid, .relic-list, .rg-results');
  for (let i = 0; i < lists.length; i++) {
    const el = lists[i];
    if (!el.scrollTop) continue;
    if (el.closest('.modal-backdrop')) continue;
    if (!el.getClientRects().length) continue;   /* 숨은 탭의 목록은 그대로 둔다 */
    if (smooth) {
      try { el.scrollTo({ top: 0, left: 0, behavior: 'smooth' }); }
      catch (e) { el.scrollTop = 0; }
    } else {
      el.scrollTop = 0;
    }
  }
}

/* 다른 탭으로 전환하면 그 화면은 언제나 맨 위에서 열린다.
   이전 탭에서 내려 둔 페이지 스크롤이 그대로 남아 중간부터 보이던 문제를 없앤다.
   (같은 탭을 다시 눌렀을 때의 부드러운 스크롤은 scrollViewToTop() 이 그대로 맡는다.) */
function resetScrollToTop() {
  /* 탭 안에서 따로 스크롤되는 목록도 함께 맨 위로. 모달 안 목록은 건드리지 않는다. */
  const lists = document.querySelectorAll('.dsp-stage-grid, .relic-list, .rg-results');
  for (let i = 0; i < lists.length; i++) {
    const el = lists[i];
    if (!el.scrollTop) continue;
    if (el.closest('.modal-backdrop')) continue;
    if (!el.getClientRects().length) continue;   /* 숨은 탭의 목록은 그대로 둔다 */
    el.scrollTop = 0;
  }
  window.scrollTo(0, 0);
  /* iOS WKWebView 는 window.scrollTo 만으로 움직이지 않는 경우가 있어 문서 스크롤도 함께 0 으로 */
  document.documentElement.scrollTop = 0;
  if (document.body) document.body.scrollTop = 0;
}

function switchTab(tab) {
  holdCancel('tab');   /* 탭을 옮기면 꾹 누르기 연속 실행은 즉시 끝낸다 */
  appTab = tab;
  /* 다른 탭으로 옮겨도 전투·연속 도전은 백그라운드에서 계속 진행된다 (20261224-2) */
  document.querySelectorAll('.nav-btn').forEach(function (b) {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  document.getElementById('viewGacha').classList.toggle('hidden', tab !== 'gacha');
  document.getElementById('viewBattle').classList.toggle('hidden', tab !== 'battle');
  document.getElementById('viewDispatch').classList.toggle('hidden', tab !== 'dispatch');
  document.getElementById('viewCollection').classList.toggle('hidden', tab !== 'collection');
  document.getElementById('viewAchievements').classList.toggle('hidden', tab !== 'achievements');
  if (tab === 'battle') renderBattle();
  if (tab === 'dispatch') { dspMarkSeen(); renderDispatch(); }   /* 2026-12-28(4): 파견 탭을 열면 신규 슬롯 뱃지 해제 */
  if (tab === 'collection') renderCollection();
  if (tab === 'achievements') renderAchievements();
  if (tab === 'gacha') { renderGacha(); syncGachaSub(); }
  if (slotAuto) slotAutoSync();
  maybeShowTabTip(tab);
  /* 다른 탭에 있는 동안 끝난 전투가 있으면 전투 탭으로 돌아온 순간 결과 창을 띄운다 */
  if (tab === 'battle') flushPendingBattleResult();
  /* 전투가 끝나기를 기다리던 방치 보상이 있으면 여기서도 보여 준다 */
  if (pendingOff > 0 && typeof showOfflineModalIfReady === 'function') showOfflineModalIfReady();
  /* 렌더가 끝난 뒤 전환한 탭 화면을 즉시 맨 위에서 연다 */
  resetScrollToTop();
  /* 20261228-8: 전투 탭으로 옮기면 '카드를 배치해 보세요!' 말풍선 */
  if (typeof onboardCoachSync === 'function') onboardCoachSync();
  /* 20261228-10: 파견 탭으로 오면 2단계 말풍선(1단계 배치 → 2단계 자동 배치) */
  if (typeof dspCoachSync === 'function') dspCoachSync();
  /* 20261228-12: 가챠/전투 탭으로 오면 유물 3단계 말풍선(뽑기 → 장착 → 추천 조합) */
  if (typeof relicCoachSync === 'function') relicCoachSync();
  /* 20261228-13: 가챠 탭으로 오면 스탯 강화 말풍선 */
  if (typeof statCoachSync === 'function') statCoachSync();
  /* 20261228-14: 전투 탭으로 오면 첫 환생 말풍선 */
  if (typeof prestigeCoachSync === 'function') prestigeCoachSync();
  /* 20261228-15: 가챠 탭으로 오면 미니 슬롯 말풍선 */
  if (typeof slotCoachSync === 'function') slotCoachSync();
  /* 20261228-16: 가챠 탭으로 오면 아티팩트 말풍선 */
  if (typeof artifactCoachSync === 'function') artifactCoachSync();
  /* 배경음악은 탭과 무관하다 — 고른 한 곡을 끊지 않고 이어서 튼다 */
}

/* ---------- 📖 첫 플레이 튜토리얼 · 탭별 1회 가이드 ---------- */
const TUT_WELCOME_KEY = 'dg_tut_welcome_v1';
const TUT_TABS_KEY = 'dg_tut_tabs_v1';
const TUT_TAB_TIPS = {
  gacha: {
    viewId: 'viewGacha',
    title: '💡 뽑기 가이드',
    desc: '🍔를 모아 카드를 뽑아 보세요. 같은 카드를 또 뽑으면 ★이 오르고 카드가 세져요.'
  },
  battle: {
    viewId: 'viewBattle',
    title: '💡 덱 편성 & 던전 가이드',
    desc: '빈 덱 슬롯을 눌러 보유 카드를 최대 3장까지 배치하세요. 스테이지를 클리어하면 다음 던전과 새 뽑기기, 파견 슬롯이 열려요!'
  },
  dispatch: {
    viewId: 'viewDispatch',
    title: '💡 파견 가이드',
    desc: '클리어한 스테이지에 카드를 보내 두면 접속하지 않아도 🍗 치킨을 모아 와요. 수령 버튼으로 한 번에 챙길 수 있어요.'
  },
  collection: {
    viewId: 'viewCollection',
    title: '💡 도감 & 중복 강화 가이드',
    desc: '중복 카드는 ★이 오르고 ★5·10·20·30마다 각성이 자동으로 붙어요. 모아 둘수록 채굴 배율도 함께 올라가요.'
  },
  achievements: {
    viewId: 'viewAchievements',
    title: '💡 업적 보상 가이드',
    desc: '조건을 채운 업적을 수령하면 채굴·전투 배율이 영구히 올라가요. 빨간 숫자가 뜨면 바로 받아 가세요!'
  }
};

function readTutTabs() {
  try {
    const raw = localStorage.getItem(TUT_TABS_KEY);
    const obj = raw ? JSON.parse(raw) : {};
    return (obj && typeof obj === 'object') ? obj : {};
  } catch (e) {
    return {};
  }
}

function writeTutTabs(obj) {
  try { localStorage.setItem(TUT_TABS_KEY, JSON.stringify(obj)); } catch (e) {}
}

function markAllTutSeen() {
  try { localStorage.setItem(TUT_WELCOME_KEY, '1'); } catch (e) {}
  const all = {};
  for (const k in TUT_TAB_TIPS) all[k] = 1;
  writeTutTabs(all);
  document.querySelectorAll('.tut-banner').forEach(function (el) { el.remove(); });
}

function removeTabTip(tab) {
  const el = document.querySelector('.tut-banner[data-tut-tab="' + tab + '"]');
  if (el) el.remove();
}

function maybeShowTabTip(tab) {
  const cfg = TUT_TAB_TIPS[tab];
  if (!cfg) return;
  const seen = readTutTabs();
  if (seen[tab]) {
    removeTabTip(tab);
    return;
  }
  const view = document.getElementById(cfg.viewId);
  if (!view || view.querySelector('.tut-banner[data-tut-tab="' + tab + '"]')) return;
  const banner = document.createElement('div');
  banner.className = 'tut-banner';
  banner.dataset.tutTab = tab;
  banner.innerHTML =
    '<div class="tut-banner-body">' +
      '<div class="tut-banner-title">' + cfg.title + '</div>' +
      '<div class="tut-banner-desc">' + cfg.desc + '</div>' +
    '</div>' +
    '<button type="button" class="tut-banner-close">알겠어요</button>';
  banner.querySelector('.tut-banner-close').addEventListener('click', function () {
    const cur = readTutTabs();
    cur[tab] = 1;
    writeTutTabs(cur);
    banner.remove();
    /* 20261228-10: 안내 배너가 사라지면 위쪽 요소가 올라가므로 말풍선 위치를 다시 잡는다 */
    if (typeof onboardCoachSync === 'function') onboardCoachSync();
    if (typeof dspCoachSync === 'function') dspCoachSync();
    if (typeof relicCoachSync === 'function') relicCoachSync();
    if (typeof statCoachSync === 'function') statCoachSync();
    if (typeof prestigeCoachSync === 'function') prestigeCoachSync();
    if (typeof slotCoachSync === 'function') slotCoachSync();
    if (typeof artifactCoachSync === 'function') artifactCoachSync();
  });
  view.insertBefore(banner, view.firstChild);
}

/* ---------- 📖 처음 하는 사람을 위한 쉬운 용어 사전 · 탭 안내 (2026-12-22) ----------
   · 탭별 한눈에 보기 + 쉬운 용어 사전을 튜토리얼 모달 하나에 담는다.
   · 아티팩트는 해금 전에는 용어 사전에도 넣지 않는다. */
function guideTabList() {
  return [
    { key: 'gacha', ico: '🎰', name: '가챠', text: '🍔로 카드를 뽑아 키워요. 🏺 유물은 STAGE 5, ⚔️ 스탯 강화는 STAGE 6 클리어 후 열려요(첫 환생 후에는 모두 열려요). 🎰 슬롯은 환생 3회 후에 열려요. 가만히 있어도 제일 센 카드 한 장이 🍔를 알아서 모아 와요.' },
    { key: 'battle', ico: '⚔️', name: '전투', text: '내 카드 3장으로 스테이지를 차례로 깨요. 이기면 다음 스테이지와 새 뽑기 기계가 열려요. 지면 ✓ 다시 도전으로 바로 한 번 더 할 수 있어요.' },
    { key: 'dispatch', ico: '🗺️', name: '파견', text: '클리어한 스테이지에 카드를 보내 두면 기본 30분(카드·상점으로 더 짧게)마다 🍗 치킨을 벌어 와요. 앱을 꺼 둬도 쌓여 있어요.' },
    { key: 'collection', ico: '📖', name: '도감', text: '모은 카드와 유물을 구경하는 곳이에요. 같은 카드를 또 뽑으면 ★이 오르고, ★5·10·20·30마다 각성이 붙어 훨씬 세져요. 많이 모을수록 채굴·전투 배율도 올라요. 환생해도 한 번 모은 카드는 어두운 흔적으로 남아요.' },
    { key: 'achievements', ico: '🏆', name: '업적', text: '조건을 채우면 보상을 받아요. 보상은 전부 영구 배율이라 환생해도 사라지지 않아요. 빨간 숫자가 보이면 받아 가요.' }
  ];
}

function guideGlossary() {
  const list = [
    { ico: '🍔', term: '햄버거', text: '카드를 뽑고 스탯을 올리는 기본 돈이에요. 가만히 있어도 저절로 차요.' },
    { ico: '🍗', term: '치킨', text: '전투·파견으로 버는 돈이에요. 치킨 상점에서 영구 강화와 유물 뽑기에 써요.' },
    { ico: '🎰', term: '뽑기', text: '돈을 내고 카드를 무작위로 받는 것이에요. 높은 등급일수록 세요.' },
    { ico: '🎯', term: '천장', text: '정해진 횟수(보통 50회)만큼 뽑으면 높은 등급이 확정으로 나오는 안전장치예요.' },
    { ico: '✖️', term: '배율', text: '내 힘에 곱해지는 숫자예요. ×1.50이면 1.5배라는 뜻이에요.' },
    { ico: '⭐', term: '★ 강화 · 각성', text: '같은 카드를 또 뽑으면 ★이 오르고 세져요. ★5·10·20·30을 채우면 각성이 자동으로 붙어요.' },
    { ico: '🃏', term: '도감 보너스', text: '카드와 유물을 많이 모을수록 저절로 오르는 배율이에요.' },
    { ico: '🏺', term: '유물', text: '🍗 치킨으로 뽑는 특별한 아이템이에요. STAGE 5 클리어 후 열리고 3칸까지 장착하며, 많이 모을수록 도감 보너스가 붙어요.' },
    { ico: '🗺️', term: '파견', text: '카드를 보내 두고 시간이 지나면 🍗 치킨을 버는 것이에요.' },
    { ico: '💫', term: '환생', text: '카드·버거·스테이지를 처음으로 되돌리는 대신 영구 배율과 💫 환생 코인을 남겨요. 다음엔 훨씬 빨라져요. 첫 환생은 STAGE 15, 회차가 오를수록 기준이 올라가요(20회차까지 +2, 그다음 +1, STAGE 70 상한). 한 번 모은 카드는 도감에 어두운 흔적으로 남아요.' },
    { ico: '🛒', term: '환생 코인 · 상점', text: '환생할 때마다 1개씩 쌓여요. 환생 상점에서 시작 버거 증가 같은 영구 특성을 살 수 있어요.' },
    { ico: '🏆', term: '업적', text: '조건을 채우면 영구 배율 보상을 받아요.' }
  ];
  if (artifactUnlocked()) {
    const coinTerm = list.find(function (x) { return x.term === '환생 코인 · 상점'; });
    if (coinTerm) coinTerm.text += ' 🏵️ 환생 코인 추가 아티팩트가 있으면 환생할 때마다 그 확률로 💫 코인 +1을 더 받아요.';
    list.push({ ico: '🏵️', term: '아티팩트', text: '유물 30종을 모두 전설 Lv.10까지 모으면 열리는 아주 특별한 영구 효과예요. 기본 1칸이고, 🍗1,000,000으로 2번째 칸을 열면 2개까지 장착돼요. 같은 효과는 두 칸에 함께 넣을 수 없어요. 등급이 정해지면 효과 수치는 등급별 고정값으로 정해져요.' });
  }
  return list;
}

/* ============ 접이식 인라인 도움말 — ? 버튼과 자기 자리 박스 한 쌍 ============
   박스는 hidden 기본값. 누를 때마다 hidden · 버튼 .on · aria-expanded 를 함께 맞춘다. */
function toggleHelpBox(btnId, boxId) {
  const btn = document.getElementById(btnId);
  const box = document.getElementById(boxId);
  if (!btn || !box) return false;
  const open = box.hidden;
  box.hidden = !open;
  btn.classList.toggle('on', open);
  btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  return open;
}

const INLINE_HELP_PAIRS = [
  ['gachaHelpBtn', 'gachaHelpBox'],
  ['statHelpBtn', 'statHelpBox'],
  ['relicPanelHelpBtn', 'relicPanelHelpBox'],
  ['shopRelicHelpBtn', 'shopRelicHelpBox'],
  ['battleHelpBtn', 'battleHelpBox'],
  ['achHelpBtn', 'achHelpBox'],
  ['prestigeHelpBtn', 'prestigeHelpBox'],
  ['soundHelpBtn', 'soundHelpPanel']
];

let tutorialMode = 'welcome';

/* ---------- 🍔 첫 접속 한 장 순환도 (2026-12-26, 20261226-1) ----------
   welcome 모드에서는 긴 탭 목록·용어 사전 대신 블랙+골드 순환도 카드 하나만 보여 준다.
   5단계(버거 → 뽑기·강화 → 전투 → 치킨·유물·파견 → 환생)를 아래 화살표로 잇고,
   오른쪽 홈의 얇은 골드 점선(5 → 1)으로 계속 도는 순환 루프를 그린다.
   guide 모드(⚙️ → 쉬운 용어 · 탭 안내)는 기존 탭 목록·접이식 용어 사전 그대로다. */
const WELCOME_LOOP_STEPS = [
  { num: 1, ico: '🍔', name: '버거 모으기', desc: '가만히 있어도 쌓여요' },
  { num: 2, ico: '🎰', name: '뽑기 · 강화', desc: '카드 뽑고 더 세게' },
  { num: 3, ico: '⚔️', name: '전투', desc: '스테이지 돌파' },
  { num: 4, ico: '🍗', name: '치킨 · 유물 · 파견', desc: '영구 성장 챙기기' },
  { num: 5, ico: '💫', name: '환생', desc: '영구 배율로 다시 빠르게' }
];
const WELCOME_DOWN_ARROW = '<svg class="fl-arrow-svg" width="14" height="13" viewBox="0 0 14 13" aria-hidden="true">' +
  '<path d="M7 1 V10 M3.2 6.6 L7 11 L10.8 6.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function welcomeLoopHtml() {
  let html = '<div class="fl-wrap"><div class="fl-track">';
  for (let i = 0; i < WELCOME_LOOP_STEPS.length; i++) {
    const s = WELCOME_LOOP_STEPS[i];
    if (i > 0) html += '<div class="fl-arrow" aria-hidden="true">' + WELCOME_DOWN_ARROW + '</div>';
    html += '<div class="fl-node">' +
      '<span class="fl-num">' + s.num + '</span>' +
      '<span class="fl-ico">' + s.ico + '</span>' +
      '<span class="fl-body"><b class="fl-title">' + s.name + '</b><span class="fl-desc">' + s.desc + '</span></span>' +
    '</div>';
  }
  html += '</div><svg class="fl-loop-svg" aria-hidden="true"></svg></div>' +
    '<div class="fl-note">자세한 설명은 <b>⚙️ → 쉬운 용어 · 탭 안내</b>에서 볼 수 있어요.</div>';
  return html;
}

/* 루프 화살표는 5번째 카드 오른쪽 → 오른쪽 홈 → 위 → 1번째 카드 오른쪽(왼쪽을 가리키는 화살촉).
   높이는 카드 줄 수에 따라 달라지므로 열린 뒤 실제 배치(offset*)를 재서 그린다 — PC 배율(zoom)에도 안 흔들림. */
function drawWelcomeLoop() {
  const wrap = document.querySelector('#tutSteps .fl-wrap');
  if (!wrap) return;
  const svg = wrap.querySelector('.fl-loop-svg');
  const nodes = wrap.querySelectorAll('.fl-node');
  if (!svg || nodes.length < 2) return;
  const W = wrap.offsetWidth, H = wrap.offsetHeight;
  if (!W || !H) return;
  const first = nodes[0], last = nodes[nodes.length - 1];
  const yTop = first.offsetTop + first.offsetHeight / 2;
  const yBot = last.offsetTop + last.offsetHeight / 2;
  const xEnd = first.offsetLeft + first.offsetWidth;
  const x0 = xEnd + 5;
  const gx = W - 9;
  const r = 8;
  const d = 'M ' + x0 + ' ' + yBot +
    ' H ' + (gx - r) + ' Q ' + gx + ' ' + yBot + ' ' + gx + ' ' + (yBot - r) +
    ' V ' + (yTop + r) + ' Q ' + gx + ' ' + yTop + ' ' + (gx - r) + ' ' + yTop +
    ' H ' + (x0 + 2);
  svg.setAttribute('width', W);
  svg.setAttribute('height', H);
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  svg.innerHTML =
    '<path d="' + d + '" fill="none" stroke="rgba(251,191,36,0.62)" stroke-width="1.4" stroke-dasharray="3 3.2" stroke-linecap="round"/>' +
    '<path d="M ' + x0 + ' ' + yTop + ' L ' + (x0 + 6.5) + ' ' + (yTop - 4) + ' L ' + (x0 + 6.5) + ' ' + (yTop + 4) + ' Z" fill="rgba(251,191,36,0.92)"/>';
  let badge = wrap.querySelector('.fl-loop-badge');
  if (!badge) {
    badge = document.createElement('span');
    badge.className = 'fl-loop-badge';
    badge.setAttribute('aria-hidden', 'true');
    badge.textContent = '↻';
    wrap.appendChild(badge);
  }
  badge.style.top = ((yTop + yBot) / 2) + 'px';
}

function drawWelcomeLoopSoon() {
  drawWelcomeLoop();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(drawWelcomeLoop);
  setTimeout(drawWelcomeLoop, 60);
}

function renderTutorialGuide(mode) {
  const steps = document.getElementById('tutSteps');
  if (!steps) return;
  const isGuide = (mode === 'guide');
  const title = document.getElementById('tutModalTitle');
  const sub = document.getElementById('tutModalSub');
  const box = steps.closest ? steps.closest('.modal-box') : null;
  if (box) box.classList.toggle('tut-welcome', !isGuide);
  const startBtn = document.getElementById('tutStartBtn');
  const skipBtn = document.getElementById('tutSkipBtn');
  if (!isGuide) {
    if (title) title.textContent = '🍔 도파민 가챠';
    if (sub) sub.textContent = '이 흐름만 알면 끝이에요!';
    steps.innerHTML = welcomeLoopHtml();
    if (startBtn) startBtn.textContent = '시작하기';
    /* 20261226-1: welcome에서도 '팁 모두 끄기'는 숨긴다 — DOM·리스너는 그대로 둔다 */
    if (skipBtn) skipBtn.hidden = true;
    drawWelcomeLoopSoon();
    return;
  }
  if (title) title.textContent = '📖 쉬운 용어 · 탭 안내';
  if (sub) sub.textContent = '어려운 말 없이 탭과 용어를 풀어 놨어요.';
  const tabs = guideTabList();
  const gloss = guideGlossary();
  /* 2026-12-25(3): 두괄식 요약 + • 불릿 탭 목록 + 구분선 + 접이식 용어 사전 (문구는 원문 그대로) */
  let html = '<div class="h-lead">🎮 도파민 가챠 — 🎰 가챠 · ⚔️ 전투 · 🗺️ 파견 · 📖 도감 · 🏆 업적, 5개 탭으로 이루어져 있어요.</div>';
  html += '<div class="tut-sec-title">🗂️ 탭 한눈에 보기</div><ul class="h-list">';
  for (const t of tabs) {
    html += '<li data-guide-tab="' + t.key + '"><b>' + t.ico + ' ' + t.name + '</b> — ' + t.text + '</li>';
  }
  html += '</ul><div class="h-sep"></div>';
  const preview = gloss.slice(0, 4).map(function (g) { return g.ico + ' ' + g.term; }).join(' · ');
  html += '<details class="h-tog"><summary>📚 쉬운 용어 사전 ' + gloss.length + '개 — ' + preview + ' …</summary>' +
    '<div class="h-tog-body"><ul class="h-list">';
  for (const g of gloss) {
    html += '<li><b>' + g.ico + ' ' + g.term + '</b> — ' + g.text + '</li>';
  }
  html += '</ul></div></details>';
  steps.innerHTML = html;
  if (startBtn) startBtn.textContent = '닫기';
  if (skipBtn) skipBtn.hidden = true;
}

/* 쉬운 용어 · 탭 안내 모달은 어떤 경로로 열든 제목줄 포함 맨 위부터 보여 준다.
   모달(#tutorialModal)과 실제 스크롤되는 안쪽(.modal-box.tut-modal, #tutSteps)를
   즉시 + 다음 프레임 + 잠깐 뒤까지 세 번 0으로 되돌려 직전 스크롤·포커스 영향을 지운다. */
function resetTutorialScroll() {
  const modal = document.getElementById('tutorialModal');
  if (!modal) return;
  const zero = function () {
    modal.scrollTop = 0;
    const boxes = modal.querySelectorAll('.modal-box, .tut-modal, #tutSteps');
    for (let i = 0; i < boxes.length; i++) boxes[i].scrollTop = 0;
  };
  zero();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(zero);
  setTimeout(zero, 60);
}

function closeTutorialModal() {
  resetTutorialScroll();
  closeModal('tutorialModal');
}

function openTutorialModal() {
  tutorialMode = 'welcome';
  renderTutorialGuide('welcome');
  openModal('tutorialModal');
  resetTutorialScroll();
  drawWelcomeLoop();
}

function openEasyGuide() {
  tutorialMode = 'guide';
  renderTutorialGuide('guide');
  openModal('tutorialModal');
  resetTutorialScroll();
}

function initTutorial() {
  const startBtn = document.getElementById('tutStartBtn');
  const skipBtn = document.getElementById('tutSkipBtn');
  const reopenBtn = document.getElementById('openTutorialBtn');
  const backdrop = document.getElementById('tutorialModal');

  if (startBtn) {
    startBtn.addEventListener('click', function () {
      if (tutorialMode === 'welcome') { try { localStorage.setItem(TUT_WELCOME_KEY, '1'); } catch (e) {} }
      closeTutorialModal();
    });
  }
  if (skipBtn) {
    skipBtn.addEventListener('click', function () {
      markAllTutSeen();
      closeTutorialModal();
    });
  }
  if (backdrop) {
    backdrop.addEventListener('click', function (e) {
      if (e.target === backdrop) {
        if (tutorialMode === 'welcome') { try { localStorage.setItem(TUT_WELCOME_KEY, '1'); } catch (e) {} }
        closeTutorialModal();
      }
    });
  }
  if (reopenBtn) {
    reopenBtn.addEventListener('click', function () {
      closeModal('settingsModal');
      openEasyGuide();
    });
  }
  /* 창 크기가 바뀌면(가로/세로 회전 포함) 순환도 루프 화살표를 새 배치로 다시 그린다 */
  window.addEventListener('resize', function () {
    if (tutorialMode === 'welcome') drawWelcomeLoop();
  });
  /* 각 메뉴의 ? — 자기 자리에 있는 접이식 도움말 박스만 여닫는다 (전체 안내 모달 아님) */
  for (const pair of INLINE_HELP_PAIRS) {
    const b = document.getElementById(pair[0]);
    if (b) b.addEventListener('click', function () { toggleHelpBox(pair[0], pair[1]); });
  }

  let seenWelcome = null;
  try { seenWelcome = localStorage.getItem(TUT_WELCOME_KEY); } catch (e) {}
  if (seenWelcome === '1') return;

  const isVeteran = ownedCardCount() > 0 || (pve.maxCleared || 0) > 0 || (prestige.count || 0) > 0;
  if (isVeteran) {
    markAllTutSeen();
    return;
  }
  openTutorialModal();
}

/* ---------- 🧭 신규 첫 튜토리얼 동선 (2026-12-28, 20261228-8) ----------
   처음 온 유저가 카드 2장을 뽑고 → 전투 탭에서 배치 → 자동 배치 안내까지
   화면을 막지 않는 말풍선(코치마크)으로 한 단계씩 따라오게 한다.
   · 시작 조건: 환생 0회 · 클리어 0 · (뽑기 0회 또는 보유 카드 2장 미만) · ng_onboard_coach_v1 !== 'done'
   · 한 장 순환도 등 다른 모달이 열려 있거나 뽑기 연출 중에는 띄우지 않고, 닫힌 직후부터 보여 준다.
   · 기존 유저(환생·클리어·카드 2장+뽑기 기록)에게는 어느 단계도 뜨지 않는다. */
const ONBOARD_COACH_KEY = 'ng_onboard_coach_v1';
let onboardCoachShown = null;      /* 지금 떠 있는 단계 키 (null이면 없음) */
let onboardCoachCfg = null;        /* 지금 떠 있는 단계의 { key, targetEl, place } */
let onboardCoachPulseEl = null;    /* 골드 맥박 링을 두른 대상 요소 */
let onboardCoachReady = false;     /* 첫 접속 안내(한 장 순환도)를 정하기 전까지는 판정을 미룬다 */
let onboardCoachReTimer = null;    /* 등장 직후 배치가 바뀔 수 있어 한 번 더 좌표를 잡는다 */

/* 저장값: 없음 = 아직 시작 전 · JSON({v:1,active:true,popupShown}) = 진행 중 · 'done' = 완료(다시 안 뜸) */
function onboardReadProgress() {
  let raw = null;
  try { raw = localStorage.getItem(ONBOARD_COACH_KEY); } catch (e) {}
  if (raw === 'done') return { done: true, active: true, popupShown: true };
  if (raw) {
    try {
      const o = JSON.parse(raw);
      if (o && typeof o === 'object') {
        return { done: o.done === true, active: o.active === true, popupShown: o.popupShown === true };
      }
    } catch (e) {}
  }
  return { done: false, active: false, popupShown: false };
}

function onboardWriteProgress(p) {
  try {
    localStorage.setItem(ONBOARD_COACH_KEY,
      p && p.done ? 'done' : JSON.stringify({ v: 1, active: !!(p && p.active), popupShown: !!(p && p.popupShown) }));
  } catch (e) {}
}

/* 보유 카드 총 장수 (같은 카드 중복 포함 — 뽑은 카드 수) */
function onboardOwnedTotal() {
  let n = 0;
  for (const it of ITEMS) n += (owned[it.id] || 0);
  return n;
}

/* 시작 전(기록 없음)에만 보는 신규 유저 조건 — 환생 0회 · 클리어 0 · (뽑기 0회 또는 보유 2장 미만) */
function onboardStartConditionMet() {
  if ((prestige.count || 0) !== 0) return false;
  if ((pve.maxCleared || 0) !== 0) return false;
  if ((state.everPulls || 0) > 0 && onboardOwnedTotal() >= 2) return false;
  return true;
}

/* 한번 시작(active 저장)된 뒤에는 카드를 더 뽑았더라도 중간에 보호 조건으로 끊기지 않는다.
   기록이 없는 기존 유저(환생·클리어·카드 2장+뽑기 기록)만 시작 조건에서 걸러진다. */
function onboardCoachEligible() {
  const p = onboardReadProgress();
  if (p.done) return false;
  if (p.active) return true;
  return onboardStartConditionMet();
}

/* 순수 판단 함수 — DOM 없이도 같은 표를 돌릴 수 있게 분리한다(quickjs 검증용).
   반환: 'draw0' | 'draw1' | 'movePopup' | 'place' | 'auto' | null
   null이면 표시할 것 없음(보호 대상 · 완료 · 모달 열림 · 뽑기 연출 중).
   s = { done, active, popupShown, prestigeCount, maxCleared, everPulls, ownedTotal,
         isPulling, modalOpen, appTab, deckCount } */
function onboardCoachDecide(s) {
  if (s.done) return null;
  const startOk = (s.prestigeCount || 0) === 0 && (s.maxCleared || 0) === 0 &&
    !((s.everPulls || 0) > 0 && (s.ownedTotal || 0) >= 2);
  if (!s.active && !startOk) return null;
  if (s.isPulling) return null;
  if (s.modalOpen) return null;
  if (!s.popupShown) {
    if ((s.ownedTotal || 0) >= 2) return 'movePopup';
    if (s.appTab !== 'gacha') return null;   /* 뽑기 말풍선은 가챠 탭에서만 */
    if ((s.ownedTotal || 0) === 1) return 'draw1';
    return 'draw0';
  }
  if (s.appTab !== 'battle') return null;
  if ((s.deckCount || 0) >= 1) return 'auto';
  return 'place';
}

/* 말풍선 문구·대상 — 설계안 그대로 */
function onboardStepConfig(step) {
  if (step === 'draw0') return { key: 'draw0', text: '카드를 뽑아보세요!', target: function () { return document.getElementById('pull1Btn'); }, place: 'above', close: false };
  if (step === 'draw1') return { key: 'draw1', text: '한 장 더 뽑아보세요!', target: function () { return document.getElementById('pull1Btn'); }, place: 'above', close: false };
  if (step === 'place') return { key: 'place', text: '카드를 배치해 보세요!', target: function () { return document.getElementById('myFighters'); }, place: 'above', close: false };
  if (step === 'auto') return { key: 'auto', text: '어려우면 자동 배치 버튼을 눌러 보세요!', target: function () { return document.getElementById('autoDeckToggleBtn'); }, place: 'below', close: true };
  return null;
}

/* 열린 모달이 하나라도 있으면(한 장 순환도·전투 이동 팝업 포함) 말풍선을 띄우지 않는다 */
function onboardAnyModalOpen() {
  const list = document.querySelectorAll('.modal-backdrop.show');
  return !!(list && list.length);
}

function onboardCoachHide() {
  const root = document.getElementById('onboardCoach');
  if (root) {
    root.hidden = true;
    root.classList.remove('show', 'oc-below', 'oc-closable');
    root.style.visibility = '';
  }
  if (onboardCoachPulseEl) {
    onboardCoachPulseEl.classList.remove('oc-pulse');
    onboardCoachPulseEl = null;
  }
  onboardCoachShown = null;
  onboardCoachCfg = null;
}

function onboardCoachPosition() {
  const root = document.getElementById('onboardCoach');
  const cfg = onboardCoachCfg;
  if (!root || root.hidden || !cfg) return;
  const target = cfg.targetEl;
  if (!target || !target.isConnected) { onboardCoachHide(); return; }
  const bubble = root.querySelector('.oc-bubble');
  const arrow = root.querySelector('.oc-arrow');
  if (!bubble || !arrow) return;
  const t = target.getBoundingClientRect();
  const vw = window.innerWidth || document.documentElement.clientWidth || 390;
  const vh = window.innerHeight || document.documentElement.clientHeight || 700;
  /* 대상이 화면 밖으로 나갔으면 숨겼다가 돌아오면 다시 보여 준다 (숨김은 visibility 로) */
  if (t.width <= 0 || t.height <= 0 || t.bottom < 4 || t.top > vh - 4) {
    root.style.visibility = 'hidden';
    return;
  }
  root.style.visibility = '';
  const bw = bubble.offsetWidth;
  const bh = bubble.offsetHeight;
  if (!bw || !bh) return;
  const gap = 7, arrowH = 8, margin = 8;
  const navEl = document.querySelector('.bottom-nav');
  const navTop = navEl ? navEl.getBoundingClientRect().top : vh;
  const maxBottom = Math.min(vh, navTop) - 6;   /* 하단 내비게이션을 가리지 않게 */
  const anchorX = t.left + t.width / 2;
  let place = cfg.place;
  /* 위에 자리가 없으면 아래로, 아래에 자리가 없으면 위로 (기본 배치 유지 우선) */
  if (place === 'above' && t.top - gap - arrowH - bh < margin) place = 'below';
  else if (place === 'below' && t.bottom + gap + arrowH + bh > maxBottom) place = 'above';
  let top;
  if (place === 'above') {
    top = t.top - gap - arrowH - bh;
    if (top < margin) top = margin;
  } else {
    top = t.bottom + gap;
    if (top + arrowH + bh > maxBottom) top = Math.max(margin, maxBottom - arrowH - bh);
  }
  let left = Math.round(anchorX - bw / 2);
  left = Math.max(margin, Math.min(left, Math.max(margin, vw - margin - bw)));
  root.classList.toggle('oc-below', place === 'below');
  root.style.left = left + 'px';
  root.style.top = Math.round(top) + 'px';
  /* 화살촉을 대상 가운데로 (말풍선 밖으로 벗어나지 않게) */
  let arrowX = Math.round(anchorX - left - 7);
  arrowX = Math.max(10, Math.min(arrowX, bw - 24));
  arrow.style.marginLeft = arrowX + 'px';
}

function onboardCoachShow(step) {
  const cfg = onboardStepConfig(step);
  const root = document.getElementById('onboardCoach');
  const textEl = document.getElementById('onboardCoachText');
  const bubble = root ? root.querySelector('.oc-bubble') : null;
  if (!cfg || !root || !textEl || !bubble) { onboardCoachHide(); return; }
  const target = cfg.target();
  if (!target) { onboardCoachHide(); return; }
  const fresh = onboardCoachShown !== cfg.key || !onboardCoachCfg || onboardCoachCfg.targetEl !== target;
  if (fresh) {
    textEl.textContent = cfg.text;
    root.classList.toggle('oc-closable', !!cfg.close);
    /* 단계가 바뀌면 말풍선이 살짝 다시 튀어나오게 */
    bubble.style.animation = 'none';
    void bubble.offsetWidth;
    bubble.style.animation = '';
  }
  if (onboardCoachPulseEl !== target || !target.classList.contains('oc-pulse')) {
    if (onboardCoachPulseEl) onboardCoachPulseEl.classList.remove('oc-pulse');
    target.classList.add('oc-pulse');
    onboardCoachPulseEl = target;
  }
  /* 말풍선을 한 번이라도 띄웠으면 '진행 중'으로 저장 — 카드를 더 뽑아도 튜토리얼이 끊기지 않는다 */
  const progNow = onboardReadProgress();
  if (!progNow.active && !progNow.done) onboardWriteProgress({ active: true, popupShown: progNow.popupShown });
  onboardCoachShown = cfg.key;
  onboardCoachCfg = { key: cfg.key, targetEl: target, place: cfg.place };
  root.hidden = false;
  root.classList.add('show');
  onboardCoachPosition();
  /* 화면 흔들림(고등급 뽑기 연출)이나 직후 레이아웃 변화가 끝난 뒤 좌표를 한 번 더 맞춘다 */
  if (onboardCoachReTimer) clearTimeout(onboardCoachReTimer);
  onboardCoachReTimer = setTimeout(function () {
    onboardCoachReTimer = null;
    if (onboardCoachCfg && onboardCoachShown) onboardCoachPosition();
  }, 320);
}

/* 카드 2장 → 전투 탭 이동 안내 팝업 (딱 1회). 띄우는 순간 기록해 새로고침해도 다시 안 뜬다. */
function onboardShowMovePopup() {
  const modal = document.getElementById('onboardMoveModal');
  if (!modal || modal.classList.contains('show')) return;
  const prog = onboardReadProgress();
  if (!prog.popupShown || !prog.active) {
    prog.popupShown = true;
    prog.active = true;
    onboardWriteProgress(prog);
  }
  openModal('onboardMoveModal');
}

function onboardCloseMovePopup() {
  const modal = document.getElementById('onboardMoveModal');
  if (modal && modal.classList.contains('show')) modal.classList.remove('show');
}

/* 튜토리얼 깔끔히 완료 — ✕ 닫기 · 자동 배치 · 전투 시작에서 불린다 */
function onboardCoachComplete(reason) {
  if (!onboardCoachEligible()) return;
  onboardWriteProgress({ done: true, active: true, popupShown: true });
  onboardCoachHide();
  onboardCloseMovePopup();
}

function onboardCoachSync() {
  if (!onboardCoachReady) return;
  const root = document.getElementById('onboardCoach');
  if (!root) return;
  if (!onboardCoachEligible()) {
    onboardCoachHide();
    onboardCloseMovePopup();
    return;
  }
  const prog = onboardReadProgress();
  const step = onboardCoachDecide({
    done: prog.done,
    active: prog.active,
    popupShown: prog.popupShown,
    prestigeCount: prestige.count || 0,
    maxCleared: pve.maxCleared || 0,
    everPulls: state.everPulls || 0,
    ownedTotal: onboardOwnedTotal(),
    isPulling: !!isPulling,
    modalOpen: onboardAnyModalOpen(),
    appTab: appTab,
    deckCount: deckItems().length
  });
  if (step === 'movePopup') {
    onboardCoachHide();
    onboardShowMovePopup();
    return;
  }
  if (!step) { onboardCoachHide(); return; }
  onboardCoachShow(step);
}

function initOnboardCoach() {
  const closeBtn = document.getElementById('onboardCoachClose');
  if (closeBtn) closeBtn.addEventListener('click', function (ev) {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    onboardCoachComplete('close');
  });
  const modal = document.getElementById('onboardMoveModal');
  const goBtn = document.getElementById('onboardMoveGoBtn');
  const dismissBtn = document.getElementById('onboardMoveCloseBtn');
  const dismiss = function () {
    closeModal('onboardMoveModal');
    onboardCoachSync();
  };
  if (goBtn) goBtn.addEventListener('click', function () {
    closeModal('onboardMoveModal');
    switchTab('battle');
    onboardCoachSync();
  });
  if (dismissBtn) dismissBtn.addEventListener('click', dismiss);
  if (modal) modal.addEventListener('click', function (ev) { if (ev.target === modal) dismiss(); });
  window.addEventListener('resize', function () { if (onboardCoachCfg) onboardCoachPosition(); });
  window.addEventListener('scroll', function () { if (onboardCoachCfg && onboardCoachShown) onboardCoachPosition(); }, { passive: true });
  /* 고등급 뽑기 흔들림(body.shake .app-shell)이 끝나면 대상 위치가 제자리로 돌아오므로 말풍선도 다시 맞춘다 */
  const shell = document.querySelector('.app-shell');
  if (shell) shell.addEventListener('animationend', function () { if (onboardCoachCfg) onboardCoachPosition(); });
}

/* ---------- 🗺️ 파견 2단계 말풍선 코치마크 (2026-12-28, 20261228-10) ----------
   20261228-8 의 .onboard-coach 말풍선 컴포넌트·스타일을 그대로 재사용해
   파견 탭에서 전투 탭과 같은 2단계 순서로 안내한다.
   · 1단계('place') : SLOT 1 '스테이지/카드 변경' 버튼 → "스테이지와 카드를 배치해 보세요!" (✕ 없음)
   · 2단계('auto')  : 카드를 1장 직접 배치 완료하면 '⚡자동 배치' 버튼(#autoDspToggleBtn) 아래로
                      "어려우면 자동 배치 버튼을 눌러 보세요!" + ✕
   · 완료('done')   : ✕ 닫기 · ⚡자동 배치 실행 (1단계에서 바로 눌러도 'done')
   저장 키는 ng_dsp_coach_v1 하나뿐 — 없음 → 'place' → 'auto' → 'done', 'done' 이면 영구 미표시.
   · 기존 유저 보호: 환생 1회 이상 · 이미 'done' · 기록이 없는데 이미 슬롯에 카드가 있거나
     자동 파견이 켜진 유저에게는 키를 만들지도, 띄우지도 않는다.
   · 표시 조건: 환생 0회 · STAGE 1 클리어(파견 해금) · 파견 탭 · 열린 모달 없음 */
const DSP_COACH_KEY = 'ng_dsp_coach_v1';
let dspCoachShown = null;          /* 지금 떠 있는 단계 키 ('dspPlace' | 'dspAuto' | null) */
let dspCoachCfg = null;            /* 지금 떠 있는 말풍선의 { key, targetEl, place } */
let dspCoachPulseEl = null;        /* 골드 맥박 링을 두른 대상 버튼 */
let dspCoachReTimer = null;        /* 등장 직후 배치가 바뀔 수 있어 좌표를 한 번 더 잡는다 */

/* 저장값: 없음 = 시작 전 · 'place' = 1단계 진행 중 · 'auto' = 2단계 대기 · 'done' = 완료(영구 미표시) */
function dspCoachState() {
  let raw = null;
  try { raw = localStorage.getItem(DSP_COACH_KEY); } catch (e) {}
  if (raw === 'done' || raw === 'place' || raw === 'auto') return raw;
  return null;
}

function dspCoachWrite(state) {
  try { localStorage.setItem(DSP_COACH_KEY, state); } catch (e) {}
}

/* 파견 슬롯에 이미 배치된 카드 · 누적 파견(수령·보관) 기록이 있는지 */
function dspCoachSlotsUsed() {
  for (let i = 0; i < DSP_MAX_SLOTS; i++) {
    const s = dispatch.slots[i];
    if (!s) continue;
    if (s.cardId || s.stage) return true;
    if ((s.collectedAt || 0) > 0 || (s.banked || 0) > 0) return true;
  }
  return false;
}

/* 순수 판단 함수 — DOM 없이 같은 표를 돌릴 수 있게 분리(quickjs 검증용).
   반환: 'dspPlace' | 'dspAuto' | null
   s = { state, prestigeCount, maxCleared, autoDispatch, slotUsed, modalOpen, appTab } */
function dspCoachDecide(s) {
  if (s.state === 'done') return null;
  if ((s.prestigeCount || 0) !== 0) return null;   /* 환생 1회 이상은 절대 노출 안 함 */
  if ((s.maxCleared || 0) < 1) return null;        /* STAGE 1 클리어(파견 해금) 전에는 안 띄운다 */
  if (s.modalOpen) return null;                    /* 피커 등 모달이 열리면 숨긴다 */
  if (s.appTab !== 'dispatch') return null;
  if (s.state === 'auto') return s.autoDispatch ? null : 'dspAuto';
  if (s.autoDispatch) return null;                 /* 파견 자동 배치를 이미 쓰던 유저 */
  if (s.slotUsed) return s.state === 'place' ? 'dspAuto' : null;   /* 기록 없는 기존 배치 유저에게는 안 띄운다 */
  return 'dspPlace';
}

/* 단계 전환·완료 — engine dspSetCard('place') · ✕ 닫기('close') · ⚡자동 배치('auto-dispatch')에서 불린다.
   · 'place' : 1단계('place')를 본 유저가 카드를 직접 1장 배치 → 2단계('auto')로
   · 'close' / 'auto-dispatch' : 완료('done') → 영구 미표시
   기존 유저(환생 1회 이상 · 기록 없이 이미 파견을 쓰던 유저)에게는 키를 만들지 않는다. */
function dspCoachComplete(reason) {
  const cur = dspCoachState();
  if (cur === 'done') return;
  if ((prestige.count || 0) !== 0) return;
  if ((pve.maxCleared || 0) < 1) return;
  if (reason === 'place') {
    /* 1단계를 실제로 본 유저의 직접 배치만 2단계로 — 키가 없는 기존 유저에게는 키를 만들지 않는다 */
    if (cur !== 'place') return;
    dspCoachWrite('auto');
    dspCoachHide();
    return;
  }
  if (cur === null && (state.autoDispatch || dspCoachSlotsUsed())) return;
  dspCoachWrite('done');
  dspCoachHide();
}

function dspCoachHide() {
  const root = document.getElementById('dspCoach');
  if (root) {
    root.hidden = true;
    root.classList.remove('show', 'oc-below', 'oc-closable');
    root.style.visibility = '';
  }
  if (dspCoachPulseEl) {
    dspCoachPulseEl.classList.remove('oc-pulse');
    dspCoachPulseEl = null;
  }
  dspCoachShown = null;
  dspCoachCfg = null;
}

/* 단계별 대상 — 1단계: SLOT 1 '스테이지/카드 변경' 버튼 · 2단계: '⚡자동 배치' 버튼 */
function dspCoachTarget(step) {
  if (step === 'dspPlace') return document.querySelector('#dspList [data-dsp="edit"][data-i="0"]');
  return document.getElementById('autoDspToggleBtn');
}

/* 단계별 문구·기본 배치 — 1단계는 ✕ 없음(버튼 클릭으로 진행), 2단계는 ✕ 닫기 */
function dspCoachStepConfig(step) {
  if (step === 'dspPlace') return { key: 'dspPlace', text: '스테이지와 카드를 배치해 보세요!', place: 'below', close: false };
  if (step === 'dspAuto') return { key: 'dspAuto', text: '어려우면 자동 배치 버튼을 눌러 보세요!', place: 'below', close: true };
  return null;
}

/* 20261228-8 onboardCoachPosition 과 같은 계산 — 대상 버튼 기준(기본 아래, 자리가 없으면 위) */
function dspCoachPosition() {
  const root = document.getElementById('dspCoach');
  const cfg = dspCoachCfg;
  if (!root || root.hidden || !cfg) return;
  const target = cfg.targetEl;
  if (!target || !target.isConnected) { dspCoachHide(); return; }
  const bubble = root.querySelector('.oc-bubble');
  const arrow = root.querySelector('.oc-arrow');
  if (!bubble || !arrow) return;
  const t = target.getBoundingClientRect();
  const vw = window.innerWidth || document.documentElement.clientWidth || 390;
  const vh = window.innerHeight || document.documentElement.clientHeight || 700;
  /* 대상이 화면 밖으로 나갔으면 숨겼다가 돌아오면 다시 보여 준다 (숨김은 visibility 로) */
  if (t.width <= 0 || t.height <= 0 || t.bottom < 4 || t.top > vh - 4) {
    root.style.visibility = 'hidden';
    return;
  }
  root.style.visibility = '';
  const bw = bubble.offsetWidth;
  const bh = bubble.offsetHeight;
  if (!bw || !bh) return;
  const gap = 7, arrowH = 8, margin = 8;
  const navEl = document.querySelector('.bottom-nav');
  const navTop = navEl ? navEl.getBoundingClientRect().top : vh;
  const maxBottom = Math.min(vh, navTop) - 6;   /* 하단 내비게이션을 가리지 않게 */
  const anchorX = t.left + t.width / 2;
  let place = cfg.place;
  if (place === 'above' && t.top - gap - arrowH - bh < margin) place = 'below';
  else if (place === 'below' && t.bottom + gap + arrowH + bh > maxBottom) place = 'above';
  let top;
  if (place === 'above') {
    top = t.top - gap - arrowH - bh;
    if (top < margin) top = margin;
  } else {
    top = t.bottom + gap;
    if (top + arrowH + bh > maxBottom) top = Math.max(margin, maxBottom - arrowH - bh);
  }
  let left = Math.round(anchorX - bw / 2);
  left = Math.max(margin, Math.min(left, Math.max(margin, vw - margin - bw)));
  root.classList.toggle('oc-below', place === 'below');
  root.style.left = left + 'px';
  root.style.top = Math.round(top) + 'px';
  let arrowX = Math.round(anchorX - left - 7);
  arrowX = Math.max(10, Math.min(arrowX, bw - 24));
  arrow.style.marginLeft = arrowX + 'px';
}

function dspCoachShow(step) {
  const cfg = dspCoachStepConfig(step);
  const root = document.getElementById('dspCoach');
  const textEl = document.getElementById('dspCoachText');
  const bubble = root ? root.querySelector('.oc-bubble') : null;
  if (!cfg || !root || !textEl || !bubble) { dspCoachHide(); return; }
  const target = dspCoachTarget(step);
  if (!target) { dspCoachHide(); return; }
  const fresh = dspCoachShown !== cfg.key || !dspCoachCfg || dspCoachCfg.targetEl !== target;
  if (fresh) {
    textEl.textContent = cfg.text;
    root.classList.toggle('oc-closable', !!cfg.close);
    /* 단계가 바뀌면 말풍선이 살짝 다시 튀어나오게 */
    bubble.style.animation = 'none';
    void bubble.offsetWidth;
    bubble.style.animation = '';
  }
  if (dspCoachPulseEl !== target || !target.classList.contains('oc-pulse')) {
    if (dspCoachPulseEl) dspCoachPulseEl.classList.remove('oc-pulse');
    target.classList.add('oc-pulse');
    dspCoachPulseEl = target;
  }
  /* 1단계를 처음 띄우면 'place' 를 기록 — 기존 유저는 decide 에서 걸러지므로 여기까지 오지 않는다 */
  if (step === 'dspPlace' && dspCoachState() === null) dspCoachWrite('place');
  dspCoachShown = cfg.key;
  dspCoachCfg = { key: cfg.key, targetEl: target, place: cfg.place };
  root.hidden = false;
  root.classList.add('show');
  dspCoachPosition();
  if (dspCoachReTimer) clearTimeout(dspCoachReTimer);
  dspCoachReTimer = setTimeout(function () {
    dspCoachReTimer = null;
    if (dspCoachCfg && dspCoachShown) dspCoachPosition();
  }, 320);
}

function dspCoachSync() {
  const root = document.getElementById('dspCoach');
  if (!root) return;
  const step = dspCoachDecide({
    state: dspCoachState(),
    prestigeCount: prestige.count || 0,
    maxCleared: pve.maxCleared || 0,
    autoDispatch: !!state.autoDispatch,
    slotUsed: dspCoachSlotsUsed(),
    modalOpen: onboardAnyModalOpen(),
    appTab: appTab
  });
  if (step !== 'dspPlace' && step !== 'dspAuto') { dspCoachHide(); return; }
  dspCoachShow(step);
}

function initDspCoach() {
  const closeBtn = document.getElementById('dspCoachClose');
  if (closeBtn) closeBtn.addEventListener('click', function (ev) {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    dspCoachComplete('close');
  });
  window.addEventListener('resize', function () { if (dspCoachCfg) dspCoachPosition(); });
  window.addEventListener('scroll', function () { if (dspCoachCfg) dspCoachPosition(); }, { passive: true });
  /* 고등급 뽑기 흔들림(body.shake .app-shell)이 끝나면 대상 위치가 제자리로 돌아오므로 말풍선도 다시 맞춘다 */
  const shell = document.querySelector('.app-shell');
  if (shell) shell.addEventListener('animationend', function () { if (dspCoachCfg) dspCoachPosition(); });
}

/* ---------- 🏺 유물 3단계 말풍선 코치마크 (2026-12-28, 20261228-12) ----------
   20261228-8 의 .onboard-coach 말풍선 컴포넌트·스타일을 그대로 재사용해
   STAGE 5 클리어(유물 1칸 해금) 직후 유물 뽑기 → 장착 → 추천 조합 순서를 안내한다.
   · 1단계('pull')   : 가챠 탭(전체·유물 서브탭) · 보유 유물 0 · 🍗 >= 1회 뽑기 비용
                       대상 #gachaRelicPull1Btn · "유물을 뽑아 보세요!" (✕ 없음)
   · 2단계('equip')  : 보유 유물 >= 1 · 장착 유물 === 0 · 전투 탭
                       대상 #relicBar · "유물을 장착해 보세요!" (✕ 없음)
   · 3단계('preset') : 보유 유물 >= 1 · 장착 유물 >= 1 · 전투 탭
                       대상 #autoDeckBtn(✨ 추천 조합) · "추천 조합으로 쉽게 맞출 수 있어요!" + ✕
   · 완료('done')    : ✕ 닫기 · 추천 조합 클릭 → 영구 미표시
   저장 키는 ng_relic_coach_v1 하나뿐 — 없음 → 'pull' → 'equip' → 'preset' → 'done'.
   · 첫 유물은 뽑는 즉시 빈 슬롯에 자동 장착되므로(engine executeRelicPull),
     뽑기 성공 뒤 이미 장착 >= 1 이면 'equip' 을 건너뛰고 바로 'preset' 으로 간다.
   · 기존 유저 보호: 환생 1회 이상 · 이미 'done' · 기록이 없는데 이미 유물을 보유/장착한 유저는
     띄우지도, 키를 만들지도 않는다.
   · 다른 코치마크(#onboardCoach · #dspCoach)가 떠 있는 동안 · 모달 열림 · STAGE 5 전에는 숨긴다. */
const RELIC_COACH_KEY = 'ng_relic_coach_v1';
let relicCoachShown = null;         /* 지금 떠 있는 단계 키 ('relicPull' | 'relicEquip' | 'relicPreset' | null) */
let relicCoachCfg = null;           /* 지금 떠 있는 말풍선의 { key, targetEl, place } */
let relicCoachPulseEl = null;       /* 골드 맥박 링을 두른 대상 요소 */
let relicCoachReTimer = null;       /* 등장 직후 배치가 바뀔 수 있어 좌표를 한 번 더 잡는다 */

/* 저장값: 없음 = 시작 전 · 'pull' · 'equip' · 'preset' = 진행 중 · 'done' = 완료(영구 미표시) */
function relicCoachState() {
  let raw = null;
  try { raw = localStorage.getItem(RELIC_COACH_KEY); } catch (e) {}
  if (raw === 'done' || raw === 'pull' || raw === 'equip' || raw === 'preset') return raw;
  return null;
}

function relicCoachWrite(state) {
  try { localStorage.setItem(RELIC_COACH_KEY, state); } catch (e) {}
}

/* 단계 키 → 저장값 */
function relicCoachStateOfStep(step) {
  if (step === 'relicPull') return 'pull';
  if (step === 'relicEquip') return 'equip';
  if (step === 'relicPreset') return 'preset';
  return null;
}

/* 다른 코치마크(#onboardCoach · #dspCoach)가 지금 떠 있는지 — 겹쳐 뜨지 않게 */
function relicCoachOtherVisible() {
  for (const id of ['onboardCoach', 'dspCoach']) {
    const el = document.getElementById(id);
    if (el && !el.hidden && el.classList.contains('show')) return true;
  }
  return false;
}

/* 순수 판단 함수 — DOM 없이도 같은 표를 돌릴 수 있게 분리(quickjs 검증용).
   반환: 'relicPull' | 'relicEquip' | 'relicPreset' | null
   s = { state, prestigeCount, maxCleared, ownedCount, equippedCount, chicken, pullCost,
         modalOpen, appTab, gachaSub, otherCoachVisible } */
function relicCoachDecide(s) {
  if (s.state === 'done') return null;
  if ((s.prestigeCount || 0) !== 0) return null;   /* 환생 1회 이상은 절대 노출 안 함 */
  if ((s.maxCleared || 0) < 5) return null;        /* STAGE 5 클리어(유물 1칸 해금) 전에는 안 띄운다 */
  if (s.otherCoachVisible) return null;
  if (s.modalOpen) return null;
  const owned = s.ownedCount || 0;
  const eq = s.equippedCount || 0;
  let st = s.state;
  if (st === null) {
    /* 기록이 없는 기존 유저(이미 유물을 보유·장착)에게는 키를 만들지 않는다 */
    if (owned > 0 || eq > 0) return null;
    if (s.appTab !== 'gacha') return null;
    if (s.gachaSub !== 'all' && s.gachaSub !== 'relic') return null;
    if ((s.pullCost || 0) <= 0 || (s.chicken || 0) < (s.pullCost || 0)) return null;
    return 'relicPull';
  }
  if (st === 'pull') {
    if (owned < 1) {
      /* 아직 뽑기 전 — 1단계 조건을 그대로 다시 본다 */
      if (s.appTab !== 'gacha') return null;
      if (s.gachaSub !== 'all' && s.gachaSub !== 'relic') return null;
      if ((s.pullCost || 0) <= 0 || (s.chicken || 0) < (s.pullCost || 0)) return null;
      return 'relicPull';
    }
    /* 뽑기 성공 — 첫 유물은 빈 슬롯에 자동 장착되므로 보통 'preset' 으로 직행 */
    st = eq >= 1 ? 'preset' : 'equip';
  }
  if (st === 'equip') {
    if (owned < 1) return null;
    if (eq >= 1) st = 'preset';
    else return s.appTab === 'battle' ? 'relicEquip' : null;
  }
  if (st === 'preset') {
    if (eq < 1) return s.appTab === 'battle' ? 'relicEquip' : null;   /* 해제해서 0개가 되면 다시 장착 안내 */
    return s.appTab === 'battle' ? 'relicPreset' : null;
  }
  return null;
}

/* 단계별 대상 — 1단계: 유물 1회 뽑기 버튼 · 2단계: 전투 탭 유물 슬롯 바 · 3단계: ✨ 추천 조합 버튼 */
function relicCoachTarget(step) {
  if (step === 'relicPull') return document.getElementById('gachaRelicPull1Btn');
  if (step === 'relicEquip') return document.getElementById('relicBar');
  if (step === 'relicPreset') return document.getElementById('autoDeckBtn');
  return null;
}

/* 단계별 문구·기본 배치 — 1·2단계는 ✕ 없음(버튼 클릭으로 진행), 3단계만 ✕ 닫기 */
function relicCoachStepConfig(step) {
  if (step === 'relicPull') return { key: 'relicPull', text: '유물을 뽑아 보세요!', place: 'below', close: false };
  if (step === 'relicEquip') return { key: 'relicEquip', text: '유물을 장착해 보세요!', place: 'above', close: false };
  if (step === 'relicPreset') return { key: 'relicPreset', text: '추천 조합으로 쉽게 맞출 수 있어요!', place: 'below', close: true };
  return null;
}

function relicCoachHide() {
  const root = document.getElementById('relicCoach');
  if (root) {
    root.hidden = true;
    root.classList.remove('show', 'oc-below', 'oc-closable');
    root.style.visibility = '';
  }
  if (relicCoachPulseEl) {
    relicCoachPulseEl.classList.remove('oc-pulse');
    relicCoachPulseEl = null;
  }
  relicCoachShown = null;
  relicCoachCfg = null;
}

/* 20261228-8 onboardCoachPosition 과 같은 계산 — 대상 요소 기준(기본 아래, 자리가 없으면 위) */
function relicCoachPosition() {
  const root = document.getElementById('relicCoach');
  const cfg = relicCoachCfg;
  if (!root || root.hidden || !cfg) return;
  const target = cfg.targetEl;
  if (!target || !target.isConnected) { relicCoachHide(); return; }
  const bubble = root.querySelector('.oc-bubble');
  const arrow = root.querySelector('.oc-arrow');
  if (!bubble || !arrow) return;
  const t = target.getBoundingClientRect();
  const vw = window.innerWidth || document.documentElement.clientWidth || 390;
  const vh = window.innerHeight || document.documentElement.clientHeight || 700;
  /* 대상이 화면 밖으로 나갔으면 숨겼다가 돌아오면 다시 보여 준다 (숨김은 visibility 로) */
  if (t.width <= 0 || t.height <= 0 || t.bottom < 4 || t.top > vh - 4) {
    root.style.visibility = 'hidden';
    return;
  }
  root.style.visibility = '';
  const bw = bubble.offsetWidth;
  const bh = bubble.offsetHeight;
  if (!bw || !bh) return;
  const gap = 7, arrowH = 8, margin = 8;
  const navEl = document.querySelector('.bottom-nav');
  const navTop = navEl ? navEl.getBoundingClientRect().top : vh;
  const maxBottom = Math.min(vh, navTop) - 6;   /* 하단 내비게이션을 가리지 않게 */
  const anchorX = t.left + t.width / 2;
  let place = cfg.place;
  if (place === 'above' && t.top - gap - arrowH - bh < margin) place = 'below';
  else if (place === 'below' && t.bottom + gap + arrowH + bh > maxBottom) place = 'above';
  let top;
  if (place === 'above') {
    top = t.top - gap - arrowH - bh;
    if (top < margin) top = margin;
  } else {
    top = t.bottom + gap;
    if (top + arrowH + bh > maxBottom) top = Math.max(margin, maxBottom - arrowH - bh);
  }
  let left = Math.round(anchorX - bw / 2);
  left = Math.max(margin, Math.min(left, Math.max(margin, vw - margin - bw)));
  root.classList.toggle('oc-below', place === 'below');
  root.style.left = left + 'px';
  root.style.top = Math.round(top) + 'px';
  let arrowX = Math.round(anchorX - left - 7);
  arrowX = Math.max(10, Math.min(arrowX, bw - 24));
  arrow.style.marginLeft = arrowX + 'px';
}

function relicCoachShow(step) {
  const cfg = relicCoachStepConfig(step);
  const root = document.getElementById('relicCoach');
  const textEl = document.getElementById('relicCoachText');
  const bubble = root ? root.querySelector('.oc-bubble') : null;
  if (!cfg || !root || !textEl || !bubble) { relicCoachHide(); return; }
  const target = relicCoachTarget(step);
  if (!target) { relicCoachHide(); return; }
  const fresh = relicCoachShown !== cfg.key || !relicCoachCfg || relicCoachCfg.targetEl !== target;
  if (fresh) {
    textEl.textContent = cfg.text;
    root.classList.toggle('oc-closable', !!cfg.close);
    /* 단계가 바뀌면 말풍선이 살짝 다시 튀어나오게 */
    bubble.style.animation = 'none';
    void bubble.offsetWidth;
    bubble.style.animation = '';
  }
  if (relicCoachPulseEl !== target || !target.classList.contains('oc-pulse')) {
    if (relicCoachPulseEl) relicCoachPulseEl.classList.remove('oc-pulse');
    target.classList.add('oc-pulse');
    relicCoachPulseEl = target;
  }
  /* 지금 보여 주는 단계를 저장값에 반영 — 기록이 없던 신규 유저만 여기까지 온다 */
  const stepState = relicCoachStateOfStep(step);
  if (stepState && relicCoachState() !== stepState) relicCoachWrite(stepState);
  relicCoachShown = cfg.key;
  relicCoachCfg = { key: cfg.key, targetEl: target, place: cfg.place };
  root.hidden = false;
  root.classList.add('show');
  relicCoachPosition();
  if (relicCoachReTimer) clearTimeout(relicCoachReTimer);
  relicCoachReTimer = setTimeout(function () {
    relicCoachReTimer = null;
    if (relicCoachCfg && relicCoachShown) relicCoachPosition();
  }, 320);
}

/* 단계 전환·완료 — engine executeRelicPull('pull') · ✕ 닫기('close') · 추천 조합 버튼('recommend')에서 불린다.
   · 'pull' : 1단계를 보던 중 유물 뽑기 성공 → 'equip' 로 (이미 자동 장착됐으면 전투 탭에서 'preset' 으로 보임)
   · 그 밖  : 완료('done') → 영구 미표시. 기록이 없는 기존 유저에게는 키를 만들지 않는다. */
function relicCoachComplete(reason) {
  const cur = relicCoachState();
  if (cur === 'done') return;
  if ((prestige.count || 0) !== 0) return;          /* 환생 1회 이상은 절대 노출 안 함 */
  if ((pve.maxCleared || 0) < 5) return;
  if (reason === 'pull') {
    if (cur !== 'pull') return;
    relicCoachWrite('equip');
    relicCoachHide();
    return;
  }
  if (cur === null) return;   /* 아직 시작 전(기록 없음) — 기존 유저 보호 · 키 생성 금지 */
  relicCoachWrite('done');
  relicCoachHide();
}

function relicCoachSync() {
  const root = document.getElementById('relicCoach');
  if (!root) return;
  /* 첫 부팅 때 onboardCoach 판정이 끝나기 전에는 다른 말풍선 표시 여부를 알 수 없으니 미룬다 */
  if (typeof onboardCoachReady !== 'undefined' && !onboardCoachReady) return;
  const step = relicCoachDecide({
    state: relicCoachState(),
    prestigeCount: prestige.count || 0,
    maxCleared: pve.maxCleared || 0,
    ownedCount: (typeof relicUnlockedCount === 'function') ? relicUnlockedCount() : 0,
    equippedCount: (typeof equippedRelicIds === 'function') ? equippedRelicIds().length : 0,
    chicken: state.chicken || 0,
    pullCost: (typeof relicPullNeed === 'function') ? relicPullNeed(1) : 0,
    modalOpen: onboardAnyModalOpen(),
    appTab: appTab,
    gachaSub: gachaSubTab,
    otherCoachVisible: relicCoachOtherVisible()
  });
  if (step !== 'relicPull' && step !== 'relicEquip' && step !== 'relicPreset') { relicCoachHide(); return; }
  relicCoachShow(step);
}

function initRelicCoach() {
  const closeBtn = document.getElementById('relicCoachClose');
  if (closeBtn) closeBtn.addEventListener('click', function (ev) {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    relicCoachComplete('close');
  });
  window.addEventListener('resize', function () { if (relicCoachCfg) relicCoachPosition(); });
  window.addEventListener('scroll', function () { if (relicCoachCfg) relicCoachPosition(); }, { passive: true });
  /* 고등급 뽑기 흔들림(body.shake .app-shell)이 끝나면 대상 위치가 제자리로 돌아오므로 말풍선도 다시 맞춘다 */
  const shell = document.querySelector('.app-shell');
  if (shell) shell.addEventListener('animationend', function () { if (relicCoachCfg) relicCoachPosition(); });
}

/* ---------- ⚔️ 스탯 강화 말풍선 코치마크 (2026-12-28, 20261228-13) ----------
   20261228-8 의 .onboard-coach 말풍선 컴포넌트·스타일을 그대로 재사용해
   STAGE 6 클리어(스탯 강화 해금) 직후 스탯 강화 1회 뽑기 버튼을 안내한다.
   · 단계('statPull') : 가챠 탭(전체·강화 서브탭) · 환생 0 · STAGE 6 클리어 · 모달 닫힘 ·
                        다른 코치마크(#onboardCoach · #dspCoach · #relicCoach)가 떠 있지 않을 때
                        대상 #statPull1Btn · "여유 버거로 보유 카드 전체를 강화해 보세요!" + ✕
   · 완료('done')     : ✕ 닫기 또는 스탯 강화 뽑기 실행 성공 → 영구 미표시
   저장 키는 ng_stat_coach_v1 하나뿐 — 없음 → 'done'.
   · 기존 유저 보호: 환생 1회 이상 · 이미 'done' · 기록이 없는데 이미 스탯 강화 기록
     (statPulls > 0 || statHpPct > 0 || statAtkPct > 0)이 있으면 띄우지도, 키를 만들지도 않는다.
   · 표시 조건: 환생 0회 · STAGE 6 클리어 · 가챠 탭(전체·강화) · 열린 모달 없음 · 다른 코치마크 없음 */
const STAT_COACH_KEY = 'ng_stat_coach_v1';
let statCoachShown = null;          /* 지금 떠 있는 단계 키 ('statPull' | null) */
let statCoachCfg = null;            /* 지금 떠 있는 말풍선의 { key, targetEl, place } */
let statCoachPulseEl = null;        /* 골드 맥박 링을 두른 대상 버튼 */
let statCoachReTimer = null;        /* 등장 직후 배치가 바뀔 수 있어 좌표를 한 번 더 잡는다 */

/* 저장값: 없음 = 아직 완료 전 · 'done' = 완료(영구 미표시) */
function statCoachState() {
  let raw = null;
  try { raw = localStorage.getItem(STAT_COACH_KEY); } catch (e) {}
  if (raw === 'done') return 'done';
  return null;
}

function statCoachWrite(v) {
  try { localStorage.setItem(STAT_COACH_KEY, v); } catch (e) {}
}

/* 이번 회차 스탯 강화 기록이 이미 있는지 — 기록 없는 기존 유저 보호 */
function statCoachUsed() {
  return (state.statPulls || 0) > 0 || (state.statHpPct || 0) > 0 || (state.statAtkPct || 0) > 0;
}

/* 다른 코치마크(#onboardCoach · #dspCoach · #relicCoach)가 지금 떠 있는지 — 겹쳐 뜨지 않게 */
function statCoachOtherVisible() {
  for (const id of ['onboardCoach', 'dspCoach', 'relicCoach']) {
    const el = document.getElementById(id);
    if (el && !el.hidden && el.classList.contains('show')) return true;
  }
  return false;
}

/* 순수 판단 함수 — DOM 없이도 같은 표를 돌릴 수 있게 분리(quickjs 검증용).
   반환: 'statPull' | null
   s = { state, prestigeCount, maxCleared, statUsed, modalOpen, appTab, gachaSub, otherCoachVisible } */
function statCoachDecide(s) {
  if (s.state === 'done') return null;
  if ((s.prestigeCount || 0) !== 0) return null;   /* 환생 1회 이상은 절대 노출 안 함 */
  if ((s.maxCleared || 0) < 6) return null;        /* STAGE 6 클리어(스탯 강화 해금) 전에는 안 띄운다 */
  if (s.otherCoachVisible) return null;
  if (s.modalOpen) return null;
  if (s.state === null && s.statUsed) return null; /* 기록이 없는 기존 유저에게는 띄우지도, 키를 만들지도 않는다 */
  if (s.appTab !== 'gacha') return null;
  if (s.gachaSub !== 'all' && s.gachaSub !== 'stat') return null;
  return 'statPull';
}

/* 대상 — 스탯 강화 1회 뽑기 버튼 */
function statCoachTarget(step) {
  return document.getElementById('statPull1Btn');
}

/* 문구·기본 배치 — ✕ 닫기 있음. 버튼 아래에 말풍선, 자리가 없으면 위로 뒤집는다 */
function statCoachStepConfig(step) {
  if (step === 'statPull') return { key: 'statPull', text: '여유 버거로 보유 카드 전체를 강화해 보세요!', place: 'below', close: true };
  return null;
}

function statCoachHide() {
  const root = document.getElementById('statCoach');
  if (root) {
    root.hidden = true;
    root.classList.remove('show', 'oc-below', 'oc-closable');
    root.style.visibility = '';
  }
  if (statCoachPulseEl) {
    statCoachPulseEl.classList.remove('oc-pulse');
    statCoachPulseEl = null;
  }
  statCoachShown = null;
  statCoachCfg = null;
}

/* 20261228-8 onboardCoachPosition 과 같은 계산 — 대상 버튼 기준(기본 아래, 자리가 없으면 위) */
function statCoachPosition() {
  const root = document.getElementById('statCoach');
  const cfg = statCoachCfg;
  if (!root || root.hidden || !cfg) return;
  const target = cfg.targetEl;
  if (!target || !target.isConnected) { statCoachHide(); return; }
  const bubble = root.querySelector('.oc-bubble');
  const arrow = root.querySelector('.oc-arrow');
  if (!bubble || !arrow) return;
  const t = target.getBoundingClientRect();
  const vw = window.innerWidth || document.documentElement.clientWidth || 390;
  const vh = window.innerHeight || document.documentElement.clientHeight || 700;
  /* 대상이 화면 밖으로 나갔으면 숨겼다가 돌아오면 다시 보여 준다 (숨김은 visibility 로) */
  if (t.width <= 0 || t.height <= 0 || t.bottom < 4 || t.top > vh - 4) {
    root.style.visibility = 'hidden';
    return;
  }
  root.style.visibility = '';
  const bw = bubble.offsetWidth;
  const bh = bubble.offsetHeight;
  if (!bw || !bh) return;
  const gap = 7, arrowH = 8, margin = 8;
  const navEl = document.querySelector('.bottom-nav');
  const navTop = navEl ? navEl.getBoundingClientRect().top : vh;
  const maxBottom = Math.min(vh, navTop) - 6;   /* 하단 내비게이션을 가리지 않게 */
  const anchorX = t.left + t.width / 2;
  let place = cfg.place;
  if (place === 'above' && t.top - gap - arrowH - bh < margin) place = 'below';
  else if (place === 'below' && t.bottom + gap + arrowH + bh > maxBottom) place = 'above';
  let top;
  if (place === 'above') {
    top = t.top - gap - arrowH - bh;
    if (top < margin) top = margin;
  } else {
    top = t.bottom + gap;
    if (top + arrowH + bh > maxBottom) top = Math.max(margin, maxBottom - arrowH - bh);
  }
  let left = Math.round(anchorX - bw / 2);
  left = Math.max(margin, Math.min(left, Math.max(margin, vw - margin - bw)));
  root.classList.toggle('oc-below', place === 'below');
  root.style.left = left + 'px';
  root.style.top = Math.round(top) + 'px';
  let arrowX = Math.round(anchorX - left - 7);
  arrowX = Math.max(10, Math.min(arrowX, bw - 24));
  arrow.style.marginLeft = arrowX + 'px';
}

function statCoachShow(step) {
  const cfg = statCoachStepConfig(step);
  const root = document.getElementById('statCoach');
  const textEl = document.getElementById('statCoachText');
  const bubble = root ? root.querySelector('.oc-bubble') : null;
  if (!cfg || !root || !textEl || !bubble) { statCoachHide(); return; }
  const target = statCoachTarget(step);
  if (!target) { statCoachHide(); return; }
  const fresh = statCoachShown !== cfg.key || !statCoachCfg || statCoachCfg.targetEl !== target;
  if (fresh) {
    textEl.textContent = cfg.text;
    root.classList.toggle('oc-closable', !!cfg.close);
    bubble.style.animation = 'none';
    void bubble.offsetWidth;
    bubble.style.animation = '';
  }
  if (statCoachPulseEl !== target || !target.classList.contains('oc-pulse')) {
    if (statCoachPulseEl) statCoachPulseEl.classList.remove('oc-pulse');
    target.classList.add('oc-pulse');
    statCoachPulseEl = target;
  }
  statCoachShown = cfg.key;
  statCoachCfg = { key: cfg.key, targetEl: target, place: cfg.place };
  root.hidden = false;
  root.classList.add('show');
  statCoachPosition();
  if (statCoachReTimer) clearTimeout(statCoachReTimer);
  statCoachReTimer = setTimeout(function () {
    statCoachReTimer = null;
    if (statCoachCfg && statCoachShown) statCoachPosition();
  }, 320);
}

/* 완료 — engine executeStatPull('pull', 성공이 확정된 직후·상태 갱신 전) · ✕ 닫기('close')에서 불린다.
   기록이 없는 기존 유저(이미 스탯 강화 기록 있음)에게는 키를 만들지 않는다. */
function statCoachComplete(reason) {
  const cur = statCoachState();
  if (cur === 'done') return;
  if ((prestige.count || 0) !== 0) return;          /* 환생 1회 이상은 절대 노출 안 함 */
  if ((pve.maxCleared || 0) < 6) return;
  if (cur === null && statCoachUsed()) return;      /* 기존 유저 보호 · 키 생성 금지 */
  statCoachWrite('done');
  statCoachHide();
}

function statCoachSync() {
  const root = document.getElementById('statCoach');
  if (!root) return;
  /* 첫 부팅 때 onboardCoach 판정이 끝나기 전에는 다른 말풍선 표시 여부를 알 수 없으니 미룬다 */
  if (typeof onboardCoachReady !== 'undefined' && !onboardCoachReady) return;
  const step = statCoachDecide({
    state: statCoachState(),
    prestigeCount: prestige.count || 0,
    maxCleared: pve.maxCleared || 0,
    statUsed: statCoachUsed(),
    modalOpen: onboardAnyModalOpen(),
    appTab: appTab,
    gachaSub: gachaSubTab,
    otherCoachVisible: statCoachOtherVisible()
  });
  if (step !== 'statPull') { statCoachHide(); return; }
  statCoachShow(step);
}

function initStatCoach() {
  const closeBtn = document.getElementById('statCoachClose');
  if (closeBtn) closeBtn.addEventListener('click', function (ev) {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    statCoachComplete('close');
  });
  window.addEventListener('resize', function () { if (statCoachCfg) statCoachPosition(); });
  window.addEventListener('scroll', function () { if (statCoachCfg) statCoachPosition(); }, { passive: true });
  /* 고등급 뽑기 흔들림(body.shake .app-shell)이 끝나면 대상 위치가 제자리로 돌아오므로 말풍선도 다시 맞춘다 */
  const shell = document.querySelector('.app-shell');
  if (shell) shell.addEventListener('animationend', function () { if (statCoachCfg) statCoachPosition(); });
}

/* ---------- 💫 첫 환생 말풍선 코치마크 (2026-12-28, 20261228-14) ----------
   20261228-8 의 .onboard-coach 말풍선 컴포넌트·스타일을 그대로 재사용해
   STAGE 15 클리어(첫 환생 해금) 직후 전투 탭 환생 버튼을 안내한다.
   · 단계('prestigeBtn') : 환생 0회 · STAGE 15 클리어 · 전투 탭 · 모달 닫힘 ·
                           다른 코치마크(#onboardCoach · #dspCoach · #relicCoach · #statCoach)가 떠 있지 않을 때
                           대상 #prestigeRowBtn · "첫 환생으로 영구 배율과 코인을 얻어 보세요!" + ✕
   · 완료('done')        : ✕ 닫기 또는 환생 버튼 클릭(모달 열기 · 환생 실행) → 영구 미표시
   저장 키는 ng_prestige_coach_v1 하나뿐 — 없음 → 'done'.
   · 기존 유저 보호: 환생 1회 이상 · 이미 'done' · STAGE 15 전이면 노출 0·키 생성 0 */
const PRESTIGE_COACH_KEY = 'ng_prestige_coach_v1';
let prestigeCoachShown = null;      /* 지금 떠 있는 단계 키 ('prestigeBtn' | null) */
let prestigeCoachCfg = null;        /* 지금 떠 있는 말풍선의 { key, targetEl, place } */
let prestigeCoachPulseEl = null;    /* 골드 맥박 링을 두른 대상 버튼 */
let prestigeCoachReTimer = null;    /* 등장 직후 배치가 바뀔 수 있어 좌표를 한 번 더 잡는다 */

/* 저장값: 없음 = 아직 완료 전 · 'done' = 완료(영구 미표시) */
function prestigeCoachState() {
  let raw = null;
  try { raw = localStorage.getItem(PRESTIGE_COACH_KEY); } catch (e) {}
  if (raw === 'done') return 'done';
  return null;
}

function prestigeCoachWrite(v) {
  try { localStorage.setItem(PRESTIGE_COACH_KEY, v); } catch (e) {}
}

/* 다른 코치마크(#onboardCoach · #dspCoach · #relicCoach · #statCoach)가 지금 떠 있는지 — 겹쳐 뜨지 않게 */
function prestigeCoachOtherVisible() {
  for (const id of ['onboardCoach', 'dspCoach', 'relicCoach', 'statCoach']) {
    const el = document.getElementById(id);
    if (el && !el.hidden && el.classList.contains('show')) return true;
  }
  return false;
}

/* 순수 판단 함수 — DOM 없이도 같은 표를 돌릴 수 있게 분리(quickjs 검증용).
   반환: 'prestigeBtn' | null
   s = { state, prestigeCount, maxCleared, modalOpen, appTab, otherCoachVisible } */
function prestigeCoachDecide(s) {
  if (s.state === 'done') return null;
  if ((s.prestigeCount || 0) !== 0) return null;   /* 환생 1회 이상은 절대 노출 안 함 */
  if ((s.maxCleared || 0) < 15) return null;       /* STAGE 15 클리어(환생 해금) 전에는 안 띄운다 */
  if (s.otherCoachVisible) return null;
  if (s.modalOpen) return null;
  if (s.appTab !== 'battle') return null;
  return 'prestigeBtn';
}

/* 대상 — 전투 탭 상단 환생 버튼 */
function prestigeCoachTarget(step) {
  return document.getElementById('prestigeRowBtn');
}

/* 문구·기본 배치 — ✕ 닫기 있음. 버튼 아래에 말풍선, 자리가 없으면 위로 뒤집는다 */
function prestigeCoachStepConfig(step) {
  if (step === 'prestigeBtn') return { key: 'prestigeBtn', text: '첫 환생으로 영구 배율과 코인을 얻어 보세요!', place: 'below', close: true };
  return null;
}

function prestigeCoachHide() {
  const root = document.getElementById('prestigeCoach');
  if (root) {
    root.hidden = true;
    root.classList.remove('show', 'oc-below', 'oc-closable');
    root.style.visibility = '';
  }
  if (prestigeCoachPulseEl) {
    prestigeCoachPulseEl.classList.remove('oc-pulse');
    prestigeCoachPulseEl = null;
  }
  prestigeCoachShown = null;
  prestigeCoachCfg = null;
}

/* 20261228-8 onboardCoachPosition 과 같은 계산 — 대상 버튼 기준(기본 아래, 자리가 없으면 위) */
function prestigeCoachPosition() {
  const root = document.getElementById('prestigeCoach');
  const cfg = prestigeCoachCfg;
  if (!root || root.hidden || !cfg) return;
  const target = cfg.targetEl;
  if (!target || !target.isConnected) { prestigeCoachHide(); return; }
  const bubble = root.querySelector('.oc-bubble');
  const arrow = root.querySelector('.oc-arrow');
  if (!bubble || !arrow) return;
  const t = target.getBoundingClientRect();
  const vw = window.innerWidth || document.documentElement.clientWidth || 390;
  const vh = window.innerHeight || document.documentElement.clientHeight || 700;
  /* 대상이 화면 밖으로 나갔으면 숨겼다가 돌아오면 다시 보여 준다 (숨김은 visibility 로) */
  if (t.width <= 0 || t.height <= 0 || t.bottom < 4 || t.top > vh - 4) {
    root.style.visibility = 'hidden';
    return;
  }
  root.style.visibility = '';
  const bw = bubble.offsetWidth;
  const bh = bubble.offsetHeight;
  if (!bw || !bh) return;
  const gap = 7, arrowH = 8, margin = 8;
  const navEl = document.querySelector('.bottom-nav');
  const navTop = navEl ? navEl.getBoundingClientRect().top : vh;
  const maxBottom = Math.min(vh, navTop) - 6;   /* 하단 내비게이션을 가리지 않게 */
  const anchorX = t.left + t.width / 2;
  let place = cfg.place;
  if (place === 'above' && t.top - gap - arrowH - bh < margin) place = 'below';
  else if (place === 'below' && t.bottom + gap + arrowH + bh > maxBottom) place = 'above';
  let top;
  if (place === 'above') {
    top = t.top - gap - arrowH - bh;
    if (top < margin) top = margin;
  } else {
    top = t.bottom + gap;
    if (top + arrowH + bh > maxBottom) top = Math.max(margin, maxBottom - arrowH - bh);
  }
  let left = Math.round(anchorX - bw / 2);
  left = Math.max(margin, Math.min(left, Math.max(margin, vw - margin - bw)));
  root.classList.toggle('oc-below', place === 'below');
  root.style.left = left + 'px';
  root.style.top = Math.round(top) + 'px';
  let arrowX = Math.round(anchorX - left - 7);
  arrowX = Math.max(10, Math.min(arrowX, bw - 24));
  arrow.style.marginLeft = arrowX + 'px';
}

function prestigeCoachShow(step) {
  const cfg = prestigeCoachStepConfig(step);
  const root = document.getElementById('prestigeCoach');
  const textEl = document.getElementById('prestigeCoachText');
  const bubble = root ? root.querySelector('.oc-bubble') : null;
  if (!cfg || !root || !textEl || !bubble) { prestigeCoachHide(); return; }
  const target = prestigeCoachTarget(step);
  if (!target) { prestigeCoachHide(); return; }
  const fresh = prestigeCoachShown !== cfg.key || !prestigeCoachCfg || prestigeCoachCfg.targetEl !== target;
  if (fresh) {
    textEl.textContent = cfg.text;
    root.classList.toggle('oc-closable', !!cfg.close);
    bubble.style.animation = 'none';
    void bubble.offsetWidth;
    bubble.style.animation = '';
  }
  if (prestigeCoachPulseEl !== target || !target.classList.contains('oc-pulse')) {
    if (prestigeCoachPulseEl) prestigeCoachPulseEl.classList.remove('oc-pulse');
    target.classList.add('oc-pulse');
    prestigeCoachPulseEl = target;
  }
  prestigeCoachShown = cfg.key;
  prestigeCoachCfg = { key: cfg.key, targetEl: target, place: cfg.place };
  root.hidden = false;
  root.classList.add('show');
  prestigeCoachPosition();
  if (prestigeCoachReTimer) clearTimeout(prestigeCoachReTimer);
  prestigeCoachReTimer = setTimeout(function () {
    prestigeCoachReTimer = null;
    if (prestigeCoachCfg && prestigeCoachShown) prestigeCoachPosition();
  }, 320);
}

/* 완료 — ✕ 닫기('close') · 환생 버튼 클릭으로 모달 열기('open') · 환생 실행('execute')에서 불린다.
   환생 1회 이상·STAGE 15 전에는 키를 만들지 않는다. */
function prestigeCoachComplete(reason) {
  const cur = prestigeCoachState();
  if (cur === 'done') return;
  if ((prestige.count || 0) !== 0) return;          /* 환생 1회 이상은 절대 노출 안 함 */
  if ((pve.maxCleared || 0) < 15) return;
  prestigeCoachWrite('done');
  prestigeCoachHide();
}

function prestigeCoachSync() {
  const root = document.getElementById('prestigeCoach');
  if (!root) return;
  /* 첫 부팅 때 onboardCoach 판정이 끝나기 전에는 다른 말풍선 표시 여부를 알 수 없으니 미룬다 */
  if (typeof onboardCoachReady !== 'undefined' && !onboardCoachReady) return;
  const step = prestigeCoachDecide({
    state: prestigeCoachState(),
    prestigeCount: prestige.count || 0,
    maxCleared: pve.maxCleared || 0,
    modalOpen: onboardAnyModalOpen(),
    appTab: appTab,
    otherCoachVisible: prestigeCoachOtherVisible()
  });
  if (step !== 'prestigeBtn') { prestigeCoachHide(); return; }
  prestigeCoachShow(step);
}

function initPrestigeCoach() {
  const closeBtn = document.getElementById('prestigeCoachClose');
  if (closeBtn) closeBtn.addEventListener('click', function (ev) {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    prestigeCoachComplete('close');
  });
  window.addEventListener('resize', function () { if (prestigeCoachCfg) prestigeCoachPosition(); });
  window.addEventListener('scroll', function () { if (prestigeCoachCfg) prestigeCoachPosition(); }, { passive: true });
  /* 고등급 뽑기 흔들림(body.shake .app-shell)이 끝나면 대상 위치가 제자리로 돌아오므로 말풍선도 다시 맞춘다 */
  const shell = document.querySelector('.app-shell');
  if (shell) shell.addEventListener('animationend', function () { if (prestigeCoachCfg) prestigeCoachPosition(); });
}

/* ---------- 🎰 미니 슬롯 말풍선 코치마크 (2026-12-28, 20261228-15) ----------
   20261228-8 의 .onboard-coach 말풍선 컴포넌트·스타일을 그대로 재사용해
   환생 3회(미니 슬롯 해금)를 채운 뒤, 아직 한 번도 스핀하지 않은 유저에게 가챠 탭 스핀 버튼을 안내한다.
   · 단계('slotSpin') : 환생 3회 이상 · 스핀 0회 · 가챠 탭(전체·슬롯 서브탭) · 모달 닫힘 ·
                        다른 코치마크(#onboardCoach · #dspCoach · #relicCoach · #statCoach · #prestigeCoach)가 떠 있지 않을 때
                        대상 #slotSpinBtn · "여유 버거로 가볍게 돌려 볼 수 있어요!" + ✕
   · 완료('done')     : ✕ 닫기 또는 스핀 실행(스핀 시작 직전 · 스핀 횟수 증가 전) → 영구 미표시
   저장 키는 ng_slot_coach_v1 하나뿐 — 없음 → 'done'.
   · 기존 유저 보호: 환생 3회 미만 · 이미 스핀 기록(slotGame.spins > 0) · 이미 'done' 이면 노출 0·키 생성 0 */
const SLOT_COACH_KEY = 'ng_slot_coach_v1';
let slotCoachShown = null;          /* 지금 떠 있는 단계 키 ('slotSpin' | null) */
let slotCoachCfg = null;            /* 지금 떠 있는 말풍선의 { key, targetEl, place } */
let slotCoachPulseEl = null;        /* 골드 맥박 링을 두른 대상 버튼 */
let slotCoachReTimer = null;        /* 등장 직후 배치가 바뀔 수 있어 좌표를 한 번 더 잡는다 */

/* 저장값: 없음 = 아직 완료 전 · 'done' = 완료(영구 미표시) */
function slotCoachState() {
  let raw = null;
  try { raw = localStorage.getItem(SLOT_COACH_KEY); } catch (e) {}
  if (raw === 'done') return 'done';
  return null;
}

function slotCoachWrite(v) {
  try { localStorage.setItem(SLOT_COACH_KEY, v); } catch (e) {}
}

/* 다른 코치마크(#onboardCoach · #dspCoach · #relicCoach · #statCoach · #prestigeCoach)가 지금 떠 있는지 — 겹쳐 뜨지 않게 */
function slotCoachOtherVisible() {
  for (const id of ['onboardCoach', 'dspCoach', 'relicCoach', 'statCoach', 'prestigeCoach']) {
    const el = document.getElementById(id);
    if (el && !el.hidden && el.classList.contains('show')) return true;
  }
  return false;
}

/* 순수 판단 함수 — DOM 없이도 같은 표를 돌릴 수 있게 분리(quickjs 검증용).
   반환: 'slotSpin' | null
   s = { state, prestigeCount, spins, modalOpen, appTab, gachaSub, otherCoachVisible } */
function slotCoachDecide(s) {
  if (s.state === 'done') return null;
  if ((s.prestigeCount || 0) < 3) return null;   /* 환생 3회(슬롯 해금) 전에는 절대 노출 안 함 */
  if ((s.spins || 0) !== 0) return null;         /* 이미 스핀해 본 유저(기존 세이브 포함)는 노출 안 함 */
  if (s.otherCoachVisible) return null;
  if (s.modalOpen) return null;
  if (s.appTab !== 'gacha') return null;
  if (s.gachaSub !== 'all' && s.gachaSub !== 'slot') return null;
  return 'slotSpin';
}

/* 대상 — 미니 슬롯 스핀 버튼 */
function slotCoachTarget(step) {
  return document.getElementById('slotSpinBtn');
}

/* 문구·기본 배치 — ✕ 닫기 있음. 버튼 아래에 말풍선, 자리가 없으면 위로 뒤집는다 */
function slotCoachStepConfig(step) {
  if (step === 'slotSpin') return { key: 'slotSpin', text: '여유 버거로 가볍게 돌려 볼 수 있어요!', place: 'below', close: true };
  return null;
}

function slotCoachHide() {
  const root = document.getElementById('slotCoach');
  if (root) {
    root.hidden = true;
    root.classList.remove('show', 'oc-below', 'oc-closable');
    root.style.visibility = '';
  }
  if (slotCoachPulseEl) {
    slotCoachPulseEl.classList.remove('oc-pulse');
    slotCoachPulseEl = null;
  }
  slotCoachShown = null;
  slotCoachCfg = null;
}

/* 20261228-8 onboardCoachPosition 과 같은 계산 — 대상 버튼 기준(기본 아래, 자리가 없으면 위) */
function slotCoachPosition() {
  const root = document.getElementById('slotCoach');
  const cfg = slotCoachCfg;
  if (!root || root.hidden || !cfg) return;
  const target = cfg.targetEl;
  if (!target || !target.isConnected) { slotCoachHide(); return; }
  const bubble = root.querySelector('.oc-bubble');
  const arrow = root.querySelector('.oc-arrow');
  if (!bubble || !arrow) return;
  const t = target.getBoundingClientRect();
  const vw = window.innerWidth || document.documentElement.clientWidth || 390;
  const vh = window.innerHeight || document.documentElement.clientHeight || 700;
  /* 대상이 화면 밖으로 나갔으면 숨겼다가 돌아오면 다시 보여 준다 (숨김은 visibility 로) */
  if (t.width <= 0 || t.height <= 0 || t.bottom < 4 || t.top > vh - 4) {
    root.style.visibility = 'hidden';
    return;
  }
  root.style.visibility = '';
  const bw = bubble.offsetWidth;
  const bh = bubble.offsetHeight;
  if (!bw || !bh) return;
  const gap = 7, arrowH = 8, margin = 8;
  const navEl = document.querySelector('.bottom-nav');
  const navTop = navEl ? navEl.getBoundingClientRect().top : vh;
  const maxBottom = Math.min(vh, navTop) - 6;   /* 하단 내비게이션을 가리지 않게 */
  const anchorX = t.left + t.width / 2;
  let place = cfg.place;
  if (place === 'above' && t.top - gap - arrowH - bh < margin) place = 'below';
  else if (place === 'below' && t.bottom + gap + arrowH + bh > maxBottom) place = 'above';
  let top;
  if (place === 'above') {
    top = t.top - gap - arrowH - bh;
    if (top < margin) top = margin;
  } else {
    top = t.bottom + gap;
    if (top + arrowH + bh > maxBottom) top = Math.max(margin, maxBottom - arrowH - bh);
  }
  let left = Math.round(anchorX - bw / 2);
  left = Math.max(margin, Math.min(left, Math.max(margin, vw - margin - bw)));
  root.classList.toggle('oc-below', place === 'below');
  root.style.left = left + 'px';
  root.style.top = Math.round(top) + 'px';
  let arrowX = Math.round(anchorX - left - 7);
  arrowX = Math.max(10, Math.min(arrowX, bw - 24));
  arrow.style.marginLeft = arrowX + 'px';
}

function slotCoachShow(step) {
  const cfg = slotCoachStepConfig(step);
  const root = document.getElementById('slotCoach');
  const textEl = document.getElementById('slotCoachText');
  const bubble = root ? root.querySelector('.oc-bubble') : null;
  if (!cfg || !root || !textEl || !bubble) { slotCoachHide(); return; }
  const target = slotCoachTarget(step);
  if (!target) { slotCoachHide(); return; }
  const fresh = slotCoachShown !== cfg.key || !slotCoachCfg || slotCoachCfg.targetEl !== target;
  if (fresh) {
    textEl.textContent = cfg.text;
    root.classList.toggle('oc-closable', !!cfg.close);
    bubble.style.animation = 'none';
    void bubble.offsetWidth;
    bubble.style.animation = '';
  }
  if (slotCoachPulseEl !== target || !target.classList.contains('oc-pulse')) {
    if (slotCoachPulseEl) slotCoachPulseEl.classList.remove('oc-pulse');
    target.classList.add('oc-pulse');
    slotCoachPulseEl = target;
  }
  slotCoachShown = cfg.key;
  slotCoachCfg = { key: cfg.key, targetEl: target, place: cfg.place };
  root.hidden = false;
  root.classList.add('show');
  slotCoachPosition();
  if (slotCoachReTimer) clearTimeout(slotCoachReTimer);
  slotCoachReTimer = setTimeout(function () {
    slotCoachReTimer = null;
    if (slotCoachCfg && slotCoachShown) slotCoachPosition();
  }, 320);
}

/* 완료 — ✕ 닫기('close') · 스핀 실행('spin', slotSpin 에서 스핀 시작 직전)에서 불린다.
   환생 3회 미만·스핀 기록이 이미 있는 유저에게는 키를 만들지 않는다. */
function slotCoachComplete(reason) {
  const cur = slotCoachState();
  if (cur === 'done') return;
  if ((prestige.count || 0) < 3) return;            /* 환생 3회 미만은 절대 노출 안 함 */
  if ((slotGame.spins || 0) !== 0) return;          /* 이미 스핀 기록이 있으면 키를 만들지 않는다 */
  slotCoachWrite('done');
  slotCoachHide();
}

function slotCoachSync() {
  const root = document.getElementById('slotCoach');
  if (!root) return;
  /* 첫 부팅 때 onboardCoach 판정이 끝나기 전에는 다른 말풍선 표시 여부를 알 수 없으니 미룬다 */
  if (typeof onboardCoachReady !== 'undefined' && !onboardCoachReady) return;
  const step = slotCoachDecide({
    state: slotCoachState(),
    prestigeCount: prestige.count || 0,
    spins: slotGame.spins || 0,
    modalOpen: onboardAnyModalOpen(),
    appTab: appTab,
    gachaSub: gachaSubTab,
    otherCoachVisible: slotCoachOtherVisible()
  });
  if (step !== 'slotSpin') { slotCoachHide(); return; }
  slotCoachShow(step);
}

function initSlotCoach() {
  const closeBtn = document.getElementById('slotCoachClose');
  if (closeBtn) closeBtn.addEventListener('click', function (ev) {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    slotCoachComplete('close');
  });
  window.addEventListener('resize', function () { if (slotCoachCfg) slotCoachPosition(); });
  window.addEventListener('scroll', function () { if (slotCoachCfg) slotCoachPosition(); }, { passive: true });
  /* 고등급 뽑기 흔들림(body.shake .app-shell)이 끝나면 대상 위치가 제자리로 돌아오므로 말풍선도 다시 맞춘다 */
  const shell = document.querySelector('.app-shell');
  if (shell) shell.addEventListener('animationend', function () { if (slotCoachCfg) slotCoachPosition(); });
}

/* ---------- 🏵️ 아티팩트 말풍선 코치마크 (2026-12-28, 20261228-16) ----------
   20261228-8 의 .onboard-coach 말풍선 컴포넌트·스타일을 그대로 재사용해
   유물 30종 전설 Lv.10 달성(아티팩트 해금) 후, 아직 한 번도 아티팩트를 뽑지 않은 유저에게
   가챠 탭 아티팩트 뽑기 버튼을 안내한다.
   · 단계('artifactPull') : 아티팩트 해금(artifactUnlocked()) · 뽑기 0회 · 슬롯 1·2 모두 빔 ·
                           가챠 탭(전체·유물 서브탭) · 모달 닫힘 ·
                           다른 코치마크(#onboardCoach · #dspCoach · #relicCoach · #statCoach · #prestigeCoach · #slotCoach)가
                           떠 있지 않을 때
                           대상 #artifactPullBtn · "아티팩트를 뽑아 보세요!" + ✕
   · 완료('done')        : ✕ 닫기 또는 아티팩트 뽑기 실행(뽑기 성공 확정 직후 · pulls 증가 전) → 영구 미표시
   저장 키는 ng_artifact_coach_v1 하나뿐 — 없음 → 'done'.
   · 기존 유저 보호: 해금 전 · 이미 뽑은 기록(artifact.pulls > 0 || 슬롯 1·2에 아티팩트 있음) ·
     이미 'done' 이면 노출 0·키 생성 0 */
const ARTIFACT_COACH_KEY = 'ng_artifact_coach_v1';
let artifactCoachShown = null;      /* 지금 떠 있는 단계 키 ('artifactPull' | null) */
let artifactCoachCfg = null;        /* 지금 떠 있는 말풍선의 { key, targetEl, place } */
let artifactCoachPulseEl = null;    /* 골드 맥박 링을 두른 대상 버튼 */
let artifactCoachReTimer = null;    /* 등장 직후 배치가 바뀔 수 있어 좌표를 한 번 더 잡는다 */

/* 저장값: 없음 = 아직 완료 전 · 'done' = 완료(영구 미표시) */
function artifactCoachState() {
  let raw = null;
  try { raw = localStorage.getItem(ARTIFACT_COACH_KEY); } catch (e) {}
  if (raw === 'done') return 'done';
  return null;
}

function artifactCoachWrite(v) {
  try { localStorage.setItem(ARTIFACT_COACH_KEY, v); } catch (e) {}
}

/* 이미 아티팩트를 뽑았거나 슬롯 1·2에 아티팩트가 있는지 — 기록 없는 기존 유저 보호 */
function artifactCoachUsed() {
  return (artifact.pulls || 0) > 0 || !!artifact.current || !!artifact.equipped2;
}

/* 다른 코치마크(#onboardCoach · #dspCoach · #relicCoach · #statCoach · #prestigeCoach · #slotCoach)가
   지금 떠 있는지 — 겹쳐 뜨지 않게 */
function artifactCoachOtherVisible() {
  for (const id of ['onboardCoach', 'dspCoach', 'relicCoach', 'statCoach', 'prestigeCoach', 'slotCoach']) {
    const el = document.getElementById(id);
    if (el && !el.hidden && el.classList.contains('show')) return true;
  }
  return false;
}

/* 순수 판단 함수 — DOM 없이도 같은 표를 돌릴 수 있게 분리(quickjs 검증용).
   반환: 'artifactPull' | null
   s = { state, unlocked, pulls, hasCurrent, hasEquipped2, modalOpen, appTab, gachaSub, otherCoachVisible } */
function artifactCoachDecide(s) {
  if (s.state === 'done') return null;
  if (!s.unlocked) return null;                         /* 아티팩트 해금 전에는 절대 노출 안 함 */
  if ((s.pulls || 0) > 0) return null;                  /* 이미 뽑아 본 유저(기존 세이브 포함)는 노출 안 함 */
  if (s.hasCurrent || s.hasEquipped2) return null;      /* 슬롯 1·2가 비어 있어야 한다 */
  if (s.otherCoachVisible) return null;
  if (s.modalOpen) return null;
  if (s.appTab !== 'gacha') return null;
  if (s.gachaSub !== 'all' && s.gachaSub !== 'relic') return null;
  return 'artifactPull';
}

/* 대상 — 아티팩트 1회 뽑기 버튼 */
function artifactCoachTarget(step) {
  return document.getElementById('artifactPullBtn');
}

/* 문구·기본 배치 — ✕ 닫기 있음. 버튼 아래에 말풍선, 자리가 없으면 위로 뒤집는다 */
function artifactCoachStepConfig(step) {
  if (step === 'artifactPull') return { key: 'artifactPull', text: '아티팩트를 뽑아 보세요!', place: 'below', close: true };
  return null;
}

function artifactCoachHide() {
  const root = document.getElementById('artifactCoach');
  if (root) {
    root.hidden = true;
    root.classList.remove('show', 'oc-below', 'oc-closable');
    root.style.visibility = '';
  }
  if (artifactCoachPulseEl) {
    artifactCoachPulseEl.classList.remove('oc-pulse');
    artifactCoachPulseEl = null;
  }
  artifactCoachShown = null;
  artifactCoachCfg = null;
}

/* 20261228-8 onboardCoachPosition 과 같은 계산 — 대상 버튼 기준(기본 아래, 자리가 없으면 위) */
function artifactCoachPosition() {
  const root = document.getElementById('artifactCoach');
  const cfg = artifactCoachCfg;
  if (!root || root.hidden || !cfg) return;
  const target = cfg.targetEl;
  if (!target || !target.isConnected) { artifactCoachHide(); return; }
  const bubble = root.querySelector('.oc-bubble');
  const arrow = root.querySelector('.oc-arrow');
  if (!bubble || !arrow) return;
  const t = target.getBoundingClientRect();
  const vw = window.innerWidth || document.documentElement.clientWidth || 390;
  const vh = window.innerHeight || document.documentElement.clientHeight || 700;
  /* 대상이 화면 밖으로 나갔으면 숨겼다가 돌아오면 다시 보여 준다 (숨김은 visibility 로) */
  if (t.width <= 0 || t.height <= 0 || t.bottom < 4 || t.top > vh - 4) {
    root.style.visibility = 'hidden';
    return;
  }
  root.style.visibility = '';
  const bw = bubble.offsetWidth;
  const bh = bubble.offsetHeight;
  if (!bw || !bh) return;
  const gap = 7, arrowH = 8, margin = 8;
  const navEl = document.querySelector('.bottom-nav');
  const navTop = navEl ? navEl.getBoundingClientRect().top : vh;
  const maxBottom = Math.min(vh, navTop) - 6;   /* 하단 내비게이션을 가리지 않게 */
  const anchorX = t.left + t.width / 2;
  let place = cfg.place;
  if (place === 'above' && t.top - gap - arrowH - bh < margin) place = 'below';
  else if (place === 'below' && t.bottom + gap + arrowH + bh > maxBottom) place = 'above';
  let top;
  if (place === 'above') {
    top = t.top - gap - arrowH - bh;
    if (top < margin) top = margin;
  } else {
    top = t.bottom + gap;
    if (top + arrowH + bh > maxBottom) top = Math.max(margin, maxBottom - arrowH - bh);
  }
  let left = Math.round(anchorX - bw / 2);
  left = Math.max(margin, Math.min(left, Math.max(margin, vw - margin - bw)));
  root.classList.toggle('oc-below', place === 'below');
  root.style.left = left + 'px';
  root.style.top = Math.round(top) + 'px';
  let arrowX = Math.round(anchorX - left - 7);
  arrowX = Math.max(10, Math.min(arrowX, bw - 24));
  arrow.style.marginLeft = arrowX + 'px';
}

function artifactCoachShow(step) {
  const cfg = artifactCoachStepConfig(step);
  const root = document.getElementById('artifactCoach');
  const textEl = document.getElementById('artifactCoachText');
  const bubble = root ? root.querySelector('.oc-bubble') : null;
  if (!cfg || !root || !textEl || !bubble) { artifactCoachHide(); return; }
  const target = artifactCoachTarget(step);
  if (!target) { artifactCoachHide(); return; }
  const fresh = artifactCoachShown !== cfg.key || !artifactCoachCfg || artifactCoachCfg.targetEl !== target;
  if (fresh) {
    textEl.textContent = cfg.text;
    root.classList.toggle('oc-closable', !!cfg.close);
    bubble.style.animation = 'none';
    void bubble.offsetWidth;
    bubble.style.animation = '';
  }
  if (artifactCoachPulseEl !== target || !target.classList.contains('oc-pulse')) {
    if (artifactCoachPulseEl) artifactCoachPulseEl.classList.remove('oc-pulse');
    target.classList.add('oc-pulse');
    artifactCoachPulseEl = target;
  }
  artifactCoachShown = cfg.key;
  artifactCoachCfg = { key: cfg.key, targetEl: target, place: cfg.place };
  root.hidden = false;
  root.classList.add('show');
  artifactCoachPosition();
  if (artifactCoachReTimer) clearTimeout(artifactCoachReTimer);
  artifactCoachReTimer = setTimeout(function () {
    artifactCoachReTimer = null;
    if (artifactCoachCfg && artifactCoachShown) artifactCoachPosition();
  }, 320);
}

/* 완료 — ✕ 닫기('close') · 아티팩트 뽑기 실행('pull', executeArtifactPull 성공 확정 직후·상태 갱신 전)에서 불린다.
   해금 전·이미 뽑은 기록이 있는 유저에게는 키를 만들지 않는다. */
function artifactCoachComplete(reason) {
  const cur = artifactCoachState();
  if (cur === 'done') return;
  if (!artifactUnlocked()) return;                      /* 해금 전에는 절대 노출 안 함 */
  if (cur === null && artifactCoachUsed()) return;      /* 이미 뽑은 기록이 있으면 키를 만들지 않는다 */
  artifactCoachWrite('done');
  artifactCoachHide();
}

function artifactCoachSync() {
  const root = document.getElementById('artifactCoach');
  if (!root) return;
  /* 첫 부팅 때 onboardCoach 판정이 끝나기 전에는 다른 말풍선 표시 여부를 알 수 없으니 미룬다 */
  if (typeof onboardCoachReady !== 'undefined' && !onboardCoachReady) return;
  const step = artifactCoachDecide({
    state: artifactCoachState(),
    unlocked: artifactUnlocked(),
    pulls: artifact.pulls || 0,
    hasCurrent: !!artifact.current,
    hasEquipped2: !!artifact.equipped2,
    modalOpen: onboardAnyModalOpen(),
    appTab: appTab,
    gachaSub: gachaSubTab,
    otherCoachVisible: artifactCoachOtherVisible()
  });
  if (step !== 'artifactPull') { artifactCoachHide(); return; }
  artifactCoachShow(step);
}

function initArtifactCoach() {
  const closeBtn = document.getElementById('artifactCoachClose');
  if (closeBtn) closeBtn.addEventListener('click', function (ev) {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    artifactCoachComplete('close');
  });
  window.addEventListener('resize', function () { if (artifactCoachCfg) artifactCoachPosition(); });
  window.addEventListener('scroll', function () { if (artifactCoachCfg) artifactCoachPosition(); }, { passive: true });
  /* 고등급 뽑기 흔들림(body.shake .app-shell)이 끝나면 대상 위치가 제자리로 돌아오므로 말풍선도 다시 맞춘다 */
  const shell = document.querySelector('.app-shell');
  if (shell) shell.addEventListener('animationend', function () { if (artifactCoachCfg) artifactCoachPosition(); });
}

/* ============ 초기화/이벤트 ============ */
function buildMachineTabs() {
  const wrap = document.getElementById('machineStrip');
  wrap.innerHTML = '';
  for (const k of MACHINE_ORDER) {
    const m = MACHINES[k];
    const btn = document.createElement('button');
    btn.className = 'm-tab';
    btn.dataset.m = k;
    btn.innerHTML =
      '<span class="m-ico">' + m.icon + '</span>' +
      '<span class="m-name">' + (m.shortName || m.name.replace(' 뽑기', '')) + '</span>' +
      '<span class="sub" id="sub-' + k + '">0회 · P0/50</span>';
    (function (key) {
      btn.addEventListener('click', function () {
        if (isPulling) return;
        state.machine = key;
        saveAll();
        renderGacha();
      });
    })(k);
    wrap.appendChild(btn);
  }
}

/* ================= ⏱️ 꾹 누르기 연속 실행 (2026-12-23) =================
   뽑기 · 스탯 강화 · 유물 뽑기 · 전투 스킵 버튼을 0.8초 이상 누르고 있으면
   0.6초마다 자동으로 실행한다.
   · 0.8초 미만 탭: 기존 click 1회와 똑같이 동작 (중복 실행 없음)
   · 800ms 유지: 즉시 1회 실행 + 600ms 간격 반복 + .hold-active 표시
   · 손 떼기 · 취소 · 이탈 · 화면 숨김 · 탭 전환 · 모달 · 비활성(disabled) 시 즉시 정지
   · 연속 실행이 발동한 뒤 손을 뗄 때 오는 click 1회는 무시한다 (마지막 중복 방지)
   대상에서 아티팩트 뽑기 · 슬롯 스핀 · 환생/구매/모달 확인 버튼은 제외한다. */
const HOLD_DELAY_MS = 800;
const HOLD_REPEAT_MS = 600;
const HOLD_MOVE_CANCEL_PX = 12;
const HOLD_BUTTON_IDS = [
  'pull1Btn', 'pull10Btn', 'pull50Btn',
  'statPull1Btn', 'statPull5Btn', 'statPull10Btn',
  'gachaRelicPull1Btn', 'gachaRelicPull5Btn',
  'battleSkipBtn'
];

const holdRepeat = {
  btn: null,          /* 지금 꾹 누르고 있는 버튼 (0.8초 대기 중이거나 연속 실행 중) */
  pointerId: null,
  downX: 0,
  downY: 0,
  delayTimer: null,   /* 800ms 유지 대기 */
  repeatTimer: null,  /* 600ms 반복 간격 */
  watchdogTimer: null,/* 중지 안전장치 (비활성 · 모달 · 숨김) */
  active: false,      /* 연속 실행 모드에 들어갔는지 */
  suppressBtn: null   /* 손 뗄 때 따라오는 브라우저 click 1회를 무시할 버튼 */
};

/* 연출 중 잠깐 비활성화되는 경우 — 이때는 멈추지 않고 다음 틱에 다시 본다
   (카드 뽑기 160ms 연출 · 전투 스킵 360ms 파괴 연출) */
function holdTransientBusy(btn) {
  if (!btn) return false;
  if (btn.id === 'battleSkipBtn') return (typeof battleSkipBusy !== 'undefined') && battleSkipBusy;
  if (btn.id === 'pull1Btn' || btn.id === 'pull10Btn' || btn.id === 'pull50Btn') return isPulling;
  if (btn.id === 'statPull1Btn' || btn.id === 'statPull5Btn' || btn.id === 'statPull10Btn') return isStatPulling;
  return false;
}

function holdAnyModalOpen() {
  return !!document.querySelector('.modal-backdrop.show');
}

function holdClearTimers() {
  if (holdRepeat.delayTimer) { clearTimeout(holdRepeat.delayTimer); holdRepeat.delayTimer = null; }
  if (holdRepeat.repeatTimer) { clearInterval(holdRepeat.repeatTimer); holdRepeat.repeatTimer = null; }
  if (holdRepeat.watchdogTimer) { clearInterval(holdRepeat.watchdogTimer); holdRepeat.watchdogTimer = null; }
}

/* 꾹 누르기 제스처 종료 — 타이머 정리 + .hold-active 제거.
   연속 실행이 한 번이라도 발동했으면 손 뗄 때 따라오는 click 1회를 무시하도록 표시한다. */
function holdEndGesture(suppressTrailingClick) {
  if (!holdRepeat.btn) return;
  const b = holdRepeat.btn;
  const wasActive = holdRepeat.active;
  holdClearTimers();
  b.classList.remove('hold-active');
  holdRepeat.btn = null;
  holdRepeat.pointerId = null;
  holdRepeat.active = false;
  if (suppressTrailingClick && wasActive) holdRepeat.suppressBtn = b;
}

function holdCancel(reason) { holdEndGesture(true); }

/* 800ms 유지 → 연속 실행 모드 진입: 즉시 1회 + 600ms 간격 반복 */
function holdBeginRepeat(b) {
  holdRepeat.delayTimer = null;
  if (holdRepeat.btn !== b) return;
  if (b.disabled) { holdEndGesture(false); return; }
  holdRepeat.active = true;
  b.classList.add('hold-active');
  b.click();   /* 스크립트 click(isTrusted=false) — 기존 click 처리기를 그대로 탄다 */
  holdRepeat.repeatTimer = setInterval(holdTick, HOLD_REPEAT_MS);
  holdRepeat.watchdogTimer = setInterval(holdWatchdog, 100);
}

/* 600ms 마다 반복 실행 — 비활성이면 정지, 연출 중 일시 비활성이면 이번 틱만 건너뛴다 */
function holdTick() {
  const b = holdRepeat.btn;
  if (!b || !holdRepeat.active) return;
  if (holdAnyModalOpen() || document.visibilityState === 'hidden') { holdEndGesture(true); return; }
  if (b.disabled) {
    if (holdTransientBusy(b)) return;
    holdEndGesture(true);
    return;
  }
  b.click();
}

/* 100ms 안전장치 — 재화 부족(disabled) · 모달 · 화면 숨김 · 요소가 숨겨졌을 때 즉시 정지 */
function holdWatchdog() {
  const b = holdRepeat.btn;
  if (!b || !holdRepeat.active) return;
  if (holdAnyModalOpen() || document.visibilityState === 'hidden' || b.getClientRects().length === 0) {
    holdEndGesture(true);
    return;
  }
  if (b.disabled && !holdTransientBusy(b)) holdEndGesture(true);
}

function bindHoldRepeat() {
  for (const id of HOLD_BUTTON_IDS) {
    (function (btn) {
      if (!btn) return;
      btn.addEventListener('pointerdown', function (ev) {
        if (ev.isPrimary === false) return;
        if (ev.button !== 0) return;                 /* 왼쪽 버튼 · 터치 · 펜만 */
        if (btn.disabled) return;
        if (holdRepeat.btn && holdRepeat.btn !== btn) holdEndGesture(true);
        holdClearTimers();
        btn.classList.remove('hold-active');
        holdRepeat.btn = btn;
        holdRepeat.pointerId = ev.pointerId;
        holdRepeat.downX = ev.clientX || 0;
        holdRepeat.downY = ev.clientY || 0;
        holdRepeat.active = false;
        holdRepeat.delayTimer = setTimeout(function () { holdBeginRepeat(btn); }, HOLD_DELAY_MS);
      });
      btn.addEventListener('pointermove', function (ev) {
        if (holdRepeat.btn !== btn || holdRepeat.pointerId !== ev.pointerId) return;
        const dx = (ev.clientX || 0) - holdRepeat.downX;
        const dy = (ev.clientY || 0) - holdRepeat.downY;
        if (dx * dx + dy * dy > HOLD_MOVE_CANCEL_PX * HOLD_MOVE_CANCEL_PX) {
          holdEndGesture(true);   /* 스크롤 의도 — 길게 누르기 취소 */
        }
      });
      btn.addEventListener('pointerup', function (ev) {
        if (holdRepeat.btn !== btn || holdRepeat.pointerId !== ev.pointerId) return;
        holdEndGesture(true);
      });
      btn.addEventListener('pointercancel', function (ev) {
        if (holdRepeat.btn !== btn || holdRepeat.pointerId !== ev.pointerId) return;
        holdEndGesture(true);
      });
      btn.addEventListener('pointerleave', function () {
        if (holdRepeat.btn !== btn) return;
        holdEndGesture(true);
      });
      btn.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });   /* iOS/Android 길게 누르기 팝업 방지 */
    })(document.getElementById(id));
  }

  /* 연속 실행 뒤 손을 뗄 때 따라오는 브라우저 click 1회 무시 (스크립트 click은 isTrusted=false 라 통과) */
  document.addEventListener('click', function (ev) {
    if (!ev.isTrusted || !holdRepeat.suppressBtn) return;
    const target = (ev.target && ev.target.closest) ? ev.target.closest('button') : null;
    if (target === holdRepeat.suppressBtn) {
      holdRepeat.suppressBtn = null;
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
    }
  }, true);

  /* 새 제스처가 시작되면 지난번 무시 표시는 지운다 */
  document.addEventListener('pointerdown', function () { holdRepeat.suppressBtn = null; }, true);

  window.addEventListener('blur', function () { holdCancel('blur'); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') holdCancel('hidden');
  });
}

/* ================= 🖱 이벤트 바인딩 · 부팅 · 타이머 ================= */

function bindEvents() {
  document.getElementById('ratesBtn').addEventListener('click', function () {
    renderRates();
    openModal('ratesModal');
  });
  document.getElementById('chickenPill').addEventListener('click', openBoost);
  document.getElementById('prestigePill').addEventListener('click', openPrestigeModal);
  const prestigeLabel = document.getElementById('prestigeLabel');
  if (prestigeLabel) prestigeLabel.addEventListener('click', openPrestigeModal);
  document.getElementById('prestigeRowBtn').addEventListener('click', openPrestigeModal);
  document.getElementById('closePrestigeBtn').addEventListener('click', function () {
    closeModal('prestigeModal');
  });
  /* 🛒 환생 상점 탭 — 💫 환생 / 🛒 환생 상점 2분할 */
  document.getElementById('prestigeTabBar').addEventListener('click', function (ev) {
    const tab = (ev.target && ev.target.closest) ? ev.target.closest('[data-prtab]') : null;
    if (!tab) return;
    setPrestigeTab(tab.getAttribute('data-prtab'));
  });
  document.getElementById('prestigeBody').addEventListener('click', function (ev) {
    const resetBtn = (ev.target && ev.target.closest) ? ev.target.closest('[data-pshop-reset]') : null;
    if (resetBtn) {
      const act = resetBtn.getAttribute('data-pshop-reset');
      if (act === 'arm') {
        let spentNow = 0;
        for (const it of PSHOP_ITEMS) spentNow += pshopLv(it.id);
        if (spentNow <= 0) return;
        pshopResetArmed = true;
        keepScrollDuring(function () { renderPrestigeModal(); });
      } else if (act === 'cancel') {
        pshopResetArmed = false;
        keepScrollDuring(function () { renderPrestigeModal(); });
      } else if (act === 'exec') {
        pshopResetArmed = false;
        if (resetPrestigeShop()) {
          keepScrollDuring(function () {
            renderPrestigeModal();
            renderAll();
          });
        } else {
          renderPrestigeModal();
        }
      }
      return;
    }
    const shopBtn = (ev.target && ev.target.closest) ? ev.target.closest('[data-pshop]') : null;
    if (shopBtn) {
      const id = shopBtn.getAttribute('data-pshop');
      const n = parseInt(shopBtn.getAttribute('data-pshop-n') || '1', 10) || 1;
      pshopResetArmed = false;
      if (buyPShop(id, n)) {
        keepScrollDuring(function () {
          renderPrestigeModal();
          renderAll();
        });
      }
      return;
    }
    const btn = (ev.target && ev.target.closest) ? ev.target.closest('[data-prestige]') : null;
    if (!btn) return;
    const act = btn.getAttribute('data-prestige');
    if (act === 'arm') {
      openPrestigeConfirmModal();
    } else if (act === 'cancel') {
      closeModal('prestigeConfirmModal');
    } else if (act === 'exec') {
      closeModal('prestigeConfirmModal');
      executePrestige();
    }
  });
  const prCancelBtn = document.getElementById('prestigeConfirmCancelBtn');
  if (prCancelBtn) prCancelBtn.addEventListener('click', function () {
    closeModal('prestigeConfirmModal');
  });
  const prExecBtn = document.getElementById('prestigeConfirmExecBtn');
  if (prExecBtn) prExecBtn.addEventListener('click', function () {
    closeModal('prestigeConfirmModal');
    executePrestige();
  });
  document.getElementById('closeBoostBtn').addEventListener('click', function () {
    closeModal('boostModal');
  });
  document.getElementById('relicFromShopBtn').addEventListener('click', function () {
    closeModal('boostModal');
    openRelicModal();
  });
  document.getElementById('shopRelicPull1Btn').addEventListener('click', function () { executeRelicPull(1); });
  document.getElementById('shopRelicPull5Btn').addEventListener('click', function () { executeRelicPull(5); });
  document.getElementById('gachaRelicPull1Btn').addEventListener('click', function () { executeRelicPull(1); });
  document.getElementById('gachaRelicPull5Btn').addEventListener('click', function () { executeRelicPull(5); });
  document.getElementById('gachaRelicBarBtn').addEventListener('click', openRelicModal);
  /* 🏵️ 아티팩트 — 해금 후에만 보이는 요소들이지만 이벤트는 미리 걸어 둔다 */
  const artifactPillBtn = document.getElementById('artifactPill');
  if (artifactPillBtn) artifactPillBtn.addEventListener('click', openArtifactDetail);
  const artifactTopLabel = document.getElementById('artifactTopLabel');
  if (artifactTopLabel) artifactTopLabel.addEventListener('click', openArtifactDetail);
  const artifactPullBtn = document.getElementById('artifactPullBtn');
  if (artifactPullBtn) artifactPullBtn.addEventListener('click', onArtifactPullClick);
  const artifactPanelLockBtn = document.getElementById('artifactPanelLockBtn');
  if (artifactPanelLockBtn) artifactPanelLockBtn.addEventListener('click', function () {
    if ((artifact.pulls || 0) <= 0) return;
    toggleArtifactLock();
    keepScrollDuring(function () { renderAll(); renderArtifactModalIfOpen(); });
  });
  const artifactPanelUnlock2 = document.getElementById('artifactPanelUnlock2');
  if (artifactPanelUnlock2) artifactPanelUnlock2.addEventListener('click', function (ev) {
    const b = (ev.target && ev.target.closest) ? ev.target.closest('#artifactPanelUnlock2Btn') : null;
    if (b) doArtifactUnlockSlot2();
  });
  const artifactPanelLockTarget = document.getElementById('artifactPanelLockTarget');
  if (artifactPanelLockTarget) artifactPanelLockTarget.addEventListener('click', function (ev) {
    const b = (ev.target && ev.target.closest) ? ev.target.closest('[data-art-lockslot]') : null;
    if (b) doArtifactSetLockSlot(Number(b.getAttribute('data-art-lockslot')) === 2 ? 2 : 1);
  });
  const artifactPanelHelpBtn = document.getElementById('artifactPanelHelpBtn');
  if (artifactPanelHelpBtn) artifactPanelHelpBtn.addEventListener('click', toggleArtifactPanelHelp);
  const shopArtifactHelpBtn = document.getElementById('shopArtifactHelpBtn');
  if (shopArtifactHelpBtn) shopArtifactHelpBtn.addEventListener('click', toggleShopArtifactHelp);
  /* 상세 팝업과 치킨 상점 아티팩트 섹션은 같은 슬롯 카드 DOM 을 쓰므로 클릭 처리도 같은 함수를 분다 */
  const artifactDetailBody = document.getElementById('artifactDetailBody');
  if (artifactDetailBody) artifactDetailBody.addEventListener('click', handleArtifactSlotClick);
  const shopArtifactCurrent = document.getElementById('shopArtifactCurrent');
  if (shopArtifactCurrent) shopArtifactCurrent.addEventListener('click', handleArtifactSlotClick);
  const artifactHelpBtn = document.getElementById('artifactHelpBtn');
  if (artifactHelpBtn) artifactHelpBtn.addEventListener('click', function () {
    const box = document.getElementById('artifactHelpBox');
    if (!box) return;
    const open = box.hidden;
    box.hidden = !open;
    artifactHelpBtn.classList.toggle('on', open);
    artifactHelpBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  const closeArtifactBtn = document.getElementById('closeArtifactBtn');
  if (closeArtifactBtn) closeArtifactBtn.addEventListener('click', function () { closeModal('artifactModal'); });
  const artifactConfirmCancelBtn = document.getElementById('artifactConfirmCancelBtn');
  if (artifactConfirmCancelBtn) artifactConfirmCancelBtn.addEventListener('click', function () {
    artifactRerollTarget = 0;
    closeModal('artifactConfirmModal');
  });
  const artifactConfirmExecBtn = document.getElementById('artifactConfirmExecBtn');
  if (artifactConfirmExecBtn) artifactConfirmExecBtn.addEventListener('click', function () {
    closeModal('artifactConfirmModal');
    executeArtifactPull(artifactPullIntentSlot());
  });
  const artifactKeepBtn = document.getElementById('artifactKeepBtn');
  if (artifactKeepBtn) artifactKeepBtn.addEventListener('click', function () { onArtifactChoice('keep'); });
  const artifactTakeBtn = document.getElementById('artifactTakeBtn');
  if (artifactTakeBtn) artifactTakeBtn.addEventListener('click', function () {
    onArtifactChoice(artifactChoiceTargetSlot() === 2 ? 'slot2' : 'slot1');
  });
  const artifactUnlockCloseBtn = document.getElementById('artifactUnlockCloseBtn');
  if (artifactUnlockCloseBtn) artifactUnlockCloseBtn.addEventListener('click', function () { closeModal('artifactUnlockModal'); });
  const artifactUnlockGoBtn = document.getElementById('artifactUnlockGoBtn');
  if (artifactUnlockGoBtn) artifactUnlockGoBtn.addEventListener('click', function () {
    closeModal('artifactUnlockModal');
    gachaSubTab = 'relic';
    if (appTab !== 'gacha') switchTab('gacha');
    else { syncGachaSub(); renderAll(); }
  });
  /* 📉 낮은 등급 우선 — 3곳 체크박스가 모두 같은 설정 하나를 바꾼다 */
  for (const pair of RELIC_LOW_TOGGLES) {
    const box = document.getElementById(pair[0]);
    if (box) box.addEventListener('change', function () { applyRelicLow(box.checked); });
  }
  document.getElementById('closeRelicBtn').addEventListener('click', function () {
    closeModal('relicModal');
    relicSortOpen = false;
    renderRelicSortBar();
  });
  const rlmHelpBtn = document.getElementById('rlmHelpBtn');
  const rlmHelpBox = document.getElementById('rlmHelpBox');
  if (rlmHelpBtn && rlmHelpBox) {
    rlmHelpBtn.addEventListener('click', function () {
      const open = rlmHelpBox.hidden;
      rlmHelpBox.hidden = !open;
      rlmHelpBtn.classList.toggle('on', open);
      rlmHelpBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }
  /* 🏺 유물 목록 — 정렬 선택 · 모두 펼치기 · 줄 펼치기/접기 · 장착·해제·승급 */
  document.getElementById('relicSortBtn').addEventListener('click', toggleRelicSortMenu);
  document.getElementById('relicSortMenu').addEventListener('click', function (ev) {
    const row = (ev.target && ev.target.closest) ? ev.target.closest('[data-sort]') : null;
    if (!row) return;
    setRelicSort(row.getAttribute('data-sort'));
  });
  document.getElementById('relicDetailAllBtn').addEventListener('click', relicToggleAllDetail);
  document.getElementById('relicList').addEventListener('click', function (ev) {
    const act = (ev.target && ev.target.closest) ? ev.target.closest('[data-act]') : null;
    if (act) {
      relicAction(act.getAttribute('data-act'), act.getAttribute('data-id'));
      return;
    }
    /* 상세 글자를 눌렀을 때는 접히지 않게 한다 */
    if (ev.target && ev.target.closest && ev.target.closest('.rl-detail')) return;
    const card = (ev.target && ev.target.closest) ? ev.target.closest('.relic-card') : null;
    if (!card) return;
    const row = card.querySelector('[data-relicrow]');
    if (row) relicToggleDetail(row.getAttribute('data-relicrow'));
  });
  document.getElementById('buyPermBtn').addEventListener('click', buyPerm);
  document.getElementById('closeRatesBtn').addEventListener('click', function () {
    closeModal('ratesModal');
  });

  document.getElementById('pull1Btn').addEventListener('click', function () { executePull(1); });
  document.getElementById('pull10Btn').addEventListener('click', function () { executePull(10); });
  document.getElementById('pull50Btn').addEventListener('click', function () { executePull(50); });
  document.getElementById('statPull1Btn').addEventListener('click', function () { executeStatPull(1); });
  document.getElementById('statPull5Btn').addEventListener('click', function () { executeStatPull(5); });
  document.getElementById('statPull10Btn').addEventListener('click', function () { executeStatPull(10); });

  /* 전장(#myFighters)의 내 덱 카드·빈 슬롯을 눌러 그 자리에서 교체 — 전투 중에는 슬롯 속성이 없어 열리지 않는다 */
  (function () {
    const myBox = document.getElementById('myFighters');
    if (!myBox) return;
    const tapSlot = function (ev) {
      const el = (ev.target && ev.target.closest) ? ev.target.closest('[data-deck-slot]') : null;
      if (!el) return;
      const slot = parseInt(el.getAttribute('data-deck-slot'), 10);
      if (isNaN(slot)) return;
      openDeckPicker(slot);
    };
    myBox.addEventListener('click', tapSlot);
    myBox.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); tapSlot(ev); }
    });
  })();

  document.getElementById('claimOffBtn').addEventListener('click', function () {
    if (pendingOff <= 0) { closeModal('offlineModal'); return; }
    state.gems += pendingOff;
    pendingOff = 0;
    pendingOffMs = 0;
    pendingOffAt = 0;
    clearOfflinePending();
    state.lastSavedAt = Date.now();   /* 수령 확정 시에만 저장 시각을 지금으로 갱신 */
    saveAll();
    closeModal('offlineModal');
    renderAll();
  });

  document.getElementById('autoDeckToggleBtn').addEventListener('click', function () {
    state.autoDeck = !state.autoDeck;
    saveAll();
    if (state.autoDeck) autoDeck(true);
    renderAll();
    toast(state.autoDeck ? '⚡ 전투 덱 자동 배치 ON' : '전투 덱 자동 배치 OFF');
  });
  document.getElementById('autoDeckBtn').addEventListener('click', function () {
    /* 20261228-12: ✨ 추천 조합을 누르면 유물 3단계 말풍선 완료 */
    if (typeof relicCoachComplete === 'function') relicCoachComplete('recommend');
    openAutoBuild();
  });
  document.getElementById('fightBtn').addEventListener('click', function () {
    if (battleAuto) battleAutoOff('manual');
    startBattle();
  });
  /* 🎲 적 이름·이모지 교체 — 이름·이모지만 새로 뽑고 전투력은 그대로 */
  const enemyRerollBtn = document.getElementById('enemyRerollBtn');
  if (enemyRerollBtn) enemyRerollBtn.addEventListener('click', function () {
    if (enemyRerollLocked()) return;
    if (!rerollEnemySkins()) return;
    playSfxKey('tap');
    renderArena();
    updateEnemyRerollBtn();
  });
  const battleSkipBtn = document.getElementById('battleSkipBtn');
  if (battleSkipBtn) battleSkipBtn.addEventListener('click', function () {
    if (battleSkipBusy) return;   /* 파괴 연출 중 연타 무시 */
    if (skipBattle()) return;
    if (!deckItems().length) toast('먼저 가챠로 카드를 뽑고 덱을 편성해 주세요');
    else toast('⏭️ 스킵은 100% 이기는 게 확정된 판에서만 열려요');
  });
  document.getElementById('autoBattleBtn').addEventListener('click', autoBattleToggle);
  document.getElementById('retryOnLoseBtn').addEventListener('click', toggleRetryOnLose);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden' && battleAuto) battleAutoOff('hide');
  });
  document.getElementById('speedBtn').addEventListener('click', function () {
    battleSpeed = battleSpeed === 3 ? 1 : battleSpeed + 1;
    if (battle) battle.speed = battleSpeed;
    this.textContent = battleSpeed === 1 ? '▶ x1' : battleSpeed === 2 ? '▶▶ x2' : '▶▶▶ x3';
  });

  document.getElementById('closeDeckPicker').addEventListener('click', function () {
    closeModal('deckPicker');
  });
  document.getElementById('aabCancelBtn').addEventListener('click', function () {
    cancelAutoBuild();
  });
  document.getElementById('aabApplyBtn').addEventListener('click', function () {
    applyAutoBuild();
  });
  document.getElementById('clearSlotBtn').addEventListener('click', function () {
    if (editingSlot >= 0 && editingSlot <= 2) {
      pve.deck[editingSlot] = null;
      saveAll();
      closeModal('deckPicker');
      renderAll();
    }
  });

  document.querySelectorAll('.nav-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const tab = btn.dataset.tab;
      /* 이미 보고 있는 탭을 다시 누르면 전환 대신 맨 위로 (연속 두 번 눌러도 같은 결과) */
      if (appTab === tab) { scrollViewToTop(); return; }
      switchTab(tab);
    });
  });

  const autoDspToggleBtn = document.getElementById('autoDspToggleBtn');
  if (autoDspToggleBtn) autoDspToggleBtn.addEventListener('click', function () {
    const dspAutoOn = !state.autoDispatch;
    /* 20261228-10: 파견 자동 배치 버튼을 실행하면 파견 말풍선 완료 — 1단계에서 바로 눌러도 'done' */
    if (dspAutoOn && typeof dspCoachComplete === 'function') dspCoachComplete('auto-dispatch');
    state.autoDispatch = dspAutoOn;
    saveAll();
    if (state.autoDispatch && dspUnlocked() >= 1) dspAutoPlace(true);
    renderAll();
    toast(state.autoDispatch ? '⚡ 파견 자동 배치 ON' : '파견 자동 배치 OFF');
  });
  const dspClaimAllBtn = document.getElementById('dspClaimAllBtn');
  if (dspClaimAllBtn) dspClaimAllBtn.addEventListener('click', dspClaimAll);
  document.getElementById('dspHelpBtn').addEventListener('click', function () {
    const note = document.getElementById('dspNote');
    if (!note) return;
    const on = note.classList.toggle('show');
    this.classList.toggle('on', !!on);
    this.setAttribute('aria-expanded', on ? 'true' : 'false');
  });
  document.getElementById('colHelpBtn').addEventListener('click', toggleColHelp);
  document.getElementById('rcxHelpBtn').addEventListener('click', toggleColHelp);
  document.getElementById('gachaSubTabs').addEventListener('click', function (ev) {
    const btn = (ev.target && ev.target.closest) ? ev.target.closest('[data-gacha-sub]') : null;
    if (!btn) return;
    const next = btn.getAttribute('data-gacha-sub');
    if (GACHA_SUB_KEYS.indexOf(next) < 0) return;
    if (gachaSubTab === next) return;
    holdCancel('subtab');   /* 서브탭을 옮기면 꾹 누르기 연속 실행은 즉시 끝낸다 */
    gachaSubTab = next;
    syncGachaSub();
    /* 20261228-12: 전제·유물 서브탭을 고르면 유물 뽑기 말풍선을 바로 판정 */
    if (typeof relicCoachSync === 'function') relicCoachSync();
    /* 20261228-13: 전체·강화 서브탭을 고르면 스탯 강화 말풍선을 바로 판정 */
    if (typeof statCoachSync === 'function') statCoachSync();
    /* 20261228-15: 전체·슬롯 서브탭을 고르면 미니 슬롯 말풍선을 바로 판정 */
    if (typeof slotCoachSync === 'function') slotCoachSync();
    /* 20261228-16: 전체·유물 서브탭을 고르면 아티팩트 말풍선을 바로 판정 */
    if (typeof artifactCoachSync === 'function') artifactCoachSync();
  });
  document.getElementById('colSubTabs').addEventListener('click', function (ev) {
    const btn = (ev.target && ev.target.closest) ? ev.target.closest('[data-colsub]') : null;
    if (!btn) return;
    const next = btn.getAttribute('data-colsub');
    if (next !== 'cards' && next !== 'relics') return;
    if (colSubTab === next) return;
    colSubTab = next;
    renderCollection();
  });
  document.getElementById('relicCodexList').addEventListener('click', function (ev) {
    const btn = (ev.target && ev.target.closest) ? ev.target.closest('[data-rcx]') : null;
    if (!btn) return;
    const act = btn.getAttribute('data-rcx');
    if (act === 'equip') codexEquipRelic(btn.getAttribute('data-id'));
    else if (act === 'promote') codexPromoteRelic(btn.getAttribute('data-id'));
  });
  document.getElementById('dspList').addEventListener('click', function (ev) {
    const btn = (ev.target && ev.target.closest) ? ev.target.closest('[data-dsp]') : null;
    if (!btn) return;
    const idx = Number(btn.getAttribute('data-i'));
    const act = btn.getAttribute('data-dsp');
    if (act === 'claim') dspClaimSlot(idx);
    else if (act === 'edit') openDspPicker(idx);
  });
  document.getElementById('dspStageGrid').addEventListener('click', function (ev) {
    const btn = (ev.target && ev.target.closest) ? ev.target.closest('[data-dspstage]') : null;
    if (!btn) return;
    dspSetStage(dspEditing, Number(btn.getAttribute('data-dspstage')));
    renderDspPicker();
  });
  document.getElementById('dspCardList').addEventListener('click', function (ev) {
    const btn = (ev.target && ev.target.closest) ? ev.target.closest('[data-dspcard]') : null;
    if (!btn) return;
    dspSetCard(dspEditing, btn.getAttribute('data-dspcard'));
    renderDspPicker();
  });
  document.getElementById('dspClearBtn').addEventListener('click', function () {
    if (dspEditing >= 0) dspClearSlot(dspEditing);
  });
  document.getElementById('dspCloseBtn').addEventListener('click', function () {
    closeModal('dspPicker');
  });

  document.getElementById('achClaimAllBtn').addEventListener('click', claimAllAch);
  document.getElementById('achList').addEventListener('click', function (ev) {
    const btn = ev.target && ev.target.closest ? ev.target.closest('.ac-btn') : null;
    if (btn && btn.dataset.ach) claimAch(btn.dataset.ach);
  });

  document.getElementById('slotSpinBtn').addEventListener('click', slotSpin);
  document.getElementById('slotAutoBtn').addEventListener('click', slotAutoToggle);
  document.getElementById('slotSpeedBtn').addEventListener('click', slotCycleSpeed);
  document.getElementById('slotHelpBtn').addEventListener('click', toggleSlotHelp);
  document.getElementById('slotPayout').addEventListener('click', toggleSlotHelp);
  for (const t of SLOT_BETS) {
    (function (key) {
      const b = document.getElementById(SLOT_BET_IDS[key]);
      if (b) b.addEventListener('click', function () { slotPickBet(key); });
    })(t.key);
  }
  buildSlotTable();
  bindCollectionGridClicks();

  const gemDisplayBtn = document.getElementById('gemDisplayBtn');
  if (gemDisplayBtn) gemDisplayBtn.addEventListener('click', openStatSummary);
  const boostTagsBtn = document.getElementById('boostTags');
  if (boostTagsBtn) boostTagsBtn.addEventListener('click', openStatSummary);
  const closeStatSummaryBtn = document.getElementById('closeStatSummaryBtn');
  if (closeStatSummaryBtn) closeStatSummaryBtn.addEventListener('click', function () { closeModal('statSummaryModal'); });

  const settingsBtn = document.getElementById('settingsBtn');
  if (settingsBtn) settingsBtn.addEventListener('click', function () {
    updateAudioButtons();
    updateBgmTrackButtons();
    updateBgmTrackHeader();
    updateSfxTypeButtons();
    setSoundHelp(false);      /* 사운드 안내는 열 때는 항상 접힌 상태 */
    setBgmAccordion(false);   /* 열 때는 항상 접힌 상태 */
    openModal('settingsModal');
  });
  const bgmAccHead = document.getElementById('bgmAccHead');
  if (bgmAccHead) bgmAccHead.addEventListener('click', function () {
    const row = document.getElementById('bgmAccordion');
    setBgmAccordion(!(row && row.classList.contains('open')));
  });
  const bgmTrackList = document.getElementById('bgmTrackList');
  if (bgmTrackList) bgmTrackList.addEventListener('click', function (ev) {
    let node = ev.target;
    while (node && node !== bgmTrackList && !(node.getAttribute && node.getAttribute('data-bgm-track'))) node = node.parentNode;
    if (!node || node === bgmTrackList) return;
    const picked = node.getAttribute('data-bgm-track');
    if (picked === bgmTrackId) return;
    setBgmTrack(picked);
    playSfxKey('tap');
  });
  const closeSettingsBtn = document.getElementById('closeSettingsBtn');
  if (closeSettingsBtn) closeSettingsBtn.addEventListener('click', function () { closeModal('settingsModal'); });
  /* 📜 이용약관 · 개인정보 안내 모달 (20270102-3) — 열기 · 닫기 · Esc */
  const openLegalBtn = document.getElementById('openLegalBtn');
  if (openLegalBtn) openLegalBtn.addEventListener('click', function () { openModal('legalModal'); });
  const closeLegalBtn = document.getElementById('closeLegalBtn');
  if (closeLegalBtn) closeLegalBtn.addEventListener('click', function () { closeModal('legalModal'); });
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape' && ev.key !== 'Esc') return;
    const legalModal = document.getElementById('legalModal');
    if (legalModal && legalModal.classList.contains('show')) closeModal('legalModal');
  });

  const bgmToggleBtn = document.getElementById('bgmToggleBtn');
  if (bgmToggleBtn) bgmToggleBtn.addEventListener('click', function () {
    audioPref.bgm = !audioPref.bgm;
    updateAudioButtons();
    syncBgmPlayback();
  });
  const sfxToggleBtn = document.getElementById('sfxToggleBtn');
  if (sfxToggleBtn) sfxToggleBtn.addEventListener('click', function () {
    audioPref.sfx = !audioPref.sfx;
    updateAudioButtons();
    if (audioPref.sfx) playSfxKey('coin');
  });
  const sfxTypeSeg = document.getElementById('sfxTypeSeg');
  if (sfxTypeSeg) sfxTypeSeg.addEventListener('click', function (ev) {
    let node = ev.target;
    while (node && node !== sfxTypeSeg && !(node.getAttribute && node.getAttribute('data-sfx-type'))) node = node.parentNode;
    if (!node || node === sfxTypeSeg) return;
    setSfxType(node.getAttribute('data-sfx-type'));
  });
  const ecoToggleBtn = document.getElementById('ecoToggleBtn');
  if (ecoToggleBtn) ecoToggleBtn.addEventListener('click', function () {
    ecoMode = !ecoMode;
    try { localStorage.setItem('ng_eco_v1', ecoMode ? '1' : '0'); } catch (e) {}
    document.body.classList.toggle('eco-mode', ecoMode);
    if (ecoMode) {
      particles = [];
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    updateAudioButtons();
  });
  /* 📊 플레이 통계 — 전체 누적 / 이번 회차 2탭 */
  let playStatsTab = 'all';
  function renderPlayStats() {
    const body = document.getElementById('playStatsBody');
    const tabBar = document.getElementById('playStatsTabBar');
    if (tabBar) {
      const tabBtns = tabBar.querySelectorAll('[data-psstats-tab]');
      for (let i = 0; i < tabBtns.length; i++) {
        const on = tabBtns[i].getAttribute('data-psstats-tab') === playStatsTab;
        tabBtns[i].classList.toggle('active', on);
        tabBtns[i].setAttribute('aria-selected', on ? 'true' : 'false');
      }
    }
    if (!body) return;
    /* 통계 화면은 축약(K/M) 없이 정확한 숫자를 보여 준다 */
    const full = function (n) { const v = Math.floor(Number(n) || 0); return v.toLocaleString(); };
    const row = function (k, v, cls) {
      return '<div class="spec-row"><span class="spec-k">' + k + '</span><span class="spec-v' + (cls ? ' ' + cls : '') + '">' + v + '</span></div>';
    };
    if (playStatsTab === 'run') {
      /* 이번 회차 — 환생 때 초기화되는 현재 회차 수치만 */
      body.innerHTML =
        '<div class="spec-card"><div class="spec-card-title">🎰 뽑기 · 수집</div>' +
        row('카드 뽑기', full(achTotalPulls()) + '회', 'cyan') +
        row('보유 카드', full(ownedCardCount()) + '종') +
        '</div>' +
        '<div class="spec-card"><div class="spec-card-title">⚔️ 전투 · 강화</div>' +
        row('최고 클리어 스테이지', 'STAGE ' + full(pve.maxCleared || 0), 'gold') +
        row('스탯 강화', full(state.statPulls || 0) + '회') +
        '</div>';
      return;
    }
    const cs = collectionStats();
    const rc = relicCodexStats();
    const slotNet = slotGame.netGems || 0;
    const slotNetText = (slotNet >= 0 ? '+' : '-') + full(Math.abs(slotNet)) + ' 🍔';
    const slotPairs = Math.max(0, (slotGame.wins || 0) - (slotGame.jackpots || 0));
    const achDone = (ach && Array.isArray(ach.claimed)) ? ach.claimed.length : 0;
    /* 🛒 환생 상점 — 💫 코인·투자 레벨도 같은 화면에서 보이게 */
    const shopCoins = syncPShopCoins();
    const psB = pshopLv('burger');
    const psJ = pshopLv('jackpot');
    const psD = pshopLv('dispatch');
    const psTotal = psB + psJ + psD;
    const psInvText = '총 ' + full(psTotal) + '레벨' +
      (psTotal > 0 ? ' (🍔' + full(psB) + ' · 🎰' + full(psJ) + ' · 🍖' + full(psD) + ')' : '');
    body.innerHTML =
      '<div class="spec-card"><div class="spec-card-title">🎰 뽑기 · 수집</div>' +
      row('누적 카드 뽑기', full(state.everPulls || 0) + '회', 'cyan') +
      row('수집 카드 종류', full(cs.kinds) + ' / ' + full(cs.totalKinds) + '종') +
      row('카드 누적 ★ 합계', full(cs.stars) + '★') +
      row('보유 유물', full(rc.kinds) + ' / ' + full(rc.totalKinds) + '종 (총 Lv.' + full(rc.totalLevels) + ')') +
      '</div>' +
      '<div class="spec-card"><div class="spec-card-title">⚔️ 전투 · 환생 · 업적</div>' +
      row('역대 최고 스테이지', 'STAGE ' + full(Math.max(prestige.bestStage || 0, pve.maxCleared || 0)), 'gold') +
      row('누적 환생 횟수', full(prestige.count || 0) + '회') +
      row('보유 환생 코인', '💫 ' + fmtCoin(shopCoins) + '개', 'gold') +
      row('환생 상점 투자', psInvText) +
      row('업적 달성', full(achDone) + ' / ' + full(achTotalSteps()) + '개') +
      '</div>' +
      '<div class="spec-card"><div class="spec-card-title">🎲 슬롯 머신</div>' +
      row('총 스핀', full(slotGame.spins || 0) + '회') +
      row('3개 일치 / 2개 일치', full(slotGame.jackpots || 0) + '회 / ' + full(slotPairs) + '회') +
      row('누적 순수익', slotNetText, slotNet >= 0 ? 'green' : '') +
      '</div>';
  }
  const openPlayStatsBtn = document.getElementById('openPlayStatsBtn');
  if (openPlayStatsBtn) openPlayStatsBtn.addEventListener('click', function () {
    playStatsTab = 'all';
    renderPlayStats();
    closeModal('settingsModal');
    openModal('playStatsModal');
  });
  const playStatsTabBar = document.getElementById('playStatsTabBar');
  if (playStatsTabBar) playStatsTabBar.addEventListener('click', function (ev) {
    const tab = (ev.target && ev.target.closest) ? ev.target.closest('[data-psstats-tab]') : null;
    if (!tab) return;
    playStatsTab = tab.getAttribute('data-psstats-tab') === 'run' ? 'run' : 'all';
    renderPlayStats();
  });
  const closePlayStatsBtn = document.getElementById('closePlayStatsBtn');
  if (closePlayStatsBtn) closePlayStatsBtn.addEventListener('click', function () {
    closeModal('playStatsModal');
  });
  updateAudioButtons();
  updateBgmTrackButtons();
  updateBgmTrackHeader();
  updateSfxTypeButtons();
  document.addEventListener('pointerdown', function unlockAudioOnce() {
    syncBgmPlayback();
    document.removeEventListener('pointerdown', unlockAudioOnce);
  }, { passive: true });

  const backdrops = ['deckPicker', 'resultModal', 'cardModal', 'ratesModal', 'boostModal', 'relicModal', 'dspPicker', 'autoBuildModal', 'prestigeModal', 'prestigeConfirmModal', 'statSummaryModal', 'settingsModal', 'legalModal', 'playStatsModal', 'artifactModal', 'artifactConfirmModal', 'artifactUnlockModal'];
  for (const id of backdrops) {
    const el = document.getElementById(id);
    el.addEventListener('click', function (ev) {
      if (ev.target !== el) return;
      if (id === 'autoBuildModal') { cancelAutoBuild(); return; }
      if (id === 'artifactConfirmModal') artifactRerollTarget = 0;
      closeModal(id);
    });
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      /* 슬롯 회전 중 화면이 가려져도 배당을 놓치지 않도록 즉시 정산 */
      slotOnSuspend();
      try { bgmAudio.pause(); } catch (e) {}
      /* 방치 보상 대기 중이면 가려진 순간을 방치 시간의 시작점으로 잡는다 (백그라운드 자동 저장은 이 시각을 건드리지 않는다) */
      if (pendingOff > 0) pendingOffAt = Date.now();
      saveAll();
    }
    else {
      /* 20261228-1: 전투 중이어도 방치 정산은 항상 수행한다. 모달은 전투·다른 모달이 끝나면 보여 준다 */
      checkOffline();
      if (!(battle && battle.running)) renderAll();
      slotOnResume();
      syncBgmPlayback();
      if (appTab === 'battle') flushPendingBattleResult();
    }
  });
  window.addEventListener('pagehide', function () {
    slotOnSuspend();
    saveAll();
  });
  window.addEventListener('pageshow', slotOnResume);
}

buildMachineTabs();
buildStatRates();
buildBgmTrackList();
setBgmAccordion(false);   /* 첫 화면에서도 접힌 상태 */
bindEvents();
bindHoldRepeat();   /* ⏱️ 뽑기·강화·스킵 버튼 꾹 누르기 연속 실행 */
syncRelicLowUI();   /* 저장된 📉 낮은 등급 우선 체크 상태를 첫 화면에 바로 반영 */
loadOfflinePending();   /* 수령 전 방치 보상이 저장돼 있으면 먼저 불러온다 */
checkOffline();
renderAll();
syncGachaSub();
updateAutoBattleUI();   /* 저장된 ✓ 패배시 재도전 상태를 첫 화면에 바로 반영 */
initOnboardCoach();
initTutorial();
/* 첫 부팅도 가챠 탭에서 시작하므로 탭 가이드 배너를 여기서도 띄운다 (switchTab에만 있어 첫 방문 때 안 뜨던 것) */
maybeShowTabTip('gacha');
onboardCoachReady = true;
onboardCoachSync();   /* 20261228-8: 첫 접속 안내가 닫혀 있으면 말풍선부터 바로 판정 (배너 배치 뒤에) */
initDspCoach();       /* 20261228-10: 파견 2단계 말풍선 초기화 */
dspCoachSync();       /* 20261228-10: 파견 2단계 말풍선 첫 판정 */
initRelicCoach();     /* 20261228-12: 유물 3단계 말풍선 초기화 */
relicCoachSync();     /* 20261228-12: 유물 3단계 말풍선 첫 판정 */
initStatCoach();      /* 20261228-13: 스탯 강화 말풍선 초기화 */
statCoachSync();      /* 20261228-13: 스탯 강화 말풍선 첫 판정 */
initPrestigeCoach();  /* 20261228-14: 첫 환생 말풍선 초기화 */
prestigeCoachSync();  /* 20261228-14: 첫 환생 말풍선 첫 판정 */
initSlotCoach();      /* 20261228-15: 미니 슬롯 말풍선 초기화 */
slotCoachSync();      /* 20261228-15: 미니 슬롯 말풍선 첫 판정 */
initArtifactCoach();  /* 20261228-16: 아티팩트 말풍선 초기화 */
artifactCoachSync();  /* 20261228-16: 아티팩트 말풍선 첫 판정 */
/* 🏵️ 선택 대기 중인 아티팩트가 있으면(새로고침 직전에 재뽑기만 한 상태) 비교 선택창을 다시 띄운다 */
if (artifact.pending) showArtifactChoiceModal();

/* 초당 채굴 */
setInterval(function () {
  const econ = calcEconomy();
  state.gems += econ.gps;
  document.getElementById('gemText').textContent = fmt(state.gems);
  document.getElementById('gpsText').textContent = '+' + fmt(econ.gps) + ' /초';
  updateBoostUI();
  tickDispatch();
  updateAchBadge();
  updatePullButtons();
  updateStatButtons();
  updateSlotButtons();
  updateRelicPromoteButtons();
  if (document.getElementById('boostModal').classList.contains('show')) renderBoost();
  updateFightButtonUI();
  renderArtifactPanel();
  /* 20261228-12: 치킨이 모여 유물 1회 뽑기 비용을 넘기면 "유물을 뽑아 보세요!" 말풍선을 띄운다 */
  if (typeof relicCoachSync === 'function') relicCoachSync();
  /* 20261228-14: 다른 말풍선이 닫히거나 환생 조건이 바뀌면 첫 환생 말풍선을 판정 */
  if (typeof prestigeCoachSync === 'function') prestigeCoachSync();
  /* 20261228-15: 다른 말풍선이 닫히거나 슬롯 조건이 바뀌면 미니 슬롯 말풍선을 판정 */
  if (typeof slotCoachSync === 'function') slotCoachSync();
  /* 20261228-16: 다른 말풍선이 닫히거나 아티팩트 조건이 바뀌면 아티팩트 말풍선을 판정 */
  if (typeof artifactCoachSync === 'function') artifactCoachSync();
}, 1000);

/* 주기 저장 (마지막 저장 시각 기준 오프라인 정산) */
setInterval(saveAll, 15000);

/* ================= 🔄 새 버전 업데이트 확인 (2026-12-20) =================
   앱 시작 5초 뒤 · 화면으로 돌아올 때(최소 60초 간격) version.json 을 확인해
   meta[name="app-version"] 과 다르면 상단 배너를 보여 준다. 실패는 조용히 무시. */
const APP_VERSION = (function () {
  const m = document.querySelector('meta[name="app-version"]');
  return m ? String(m.getAttribute('content') || '').trim() : '';
})();
let updateCheckLastAt = 0;
let updateBannerDismissed = false;

function checkForAppUpdate(force) {
  if (!APP_VERSION) return;
  const now = Date.now();
  if (!force && now - updateCheckLastAt < 60000) return;
  updateCheckLastAt = now;
  fetch('version.json?t=' + now, { cache: 'no-store' })
    .then(function (res) { return res && res.ok ? res.json() : null; })
    .then(function (data) {
      const latest = data && data.version ? String(data.version).trim() : '';
      if (!latest || latest === APP_VERSION) return;
      const banner = document.getElementById('updateBanner');
      if (!banner || updateBannerDismissed) return;
      banner.hidden = false;
    })
    .catch(function () { /* 오프라인·일시 오류는 조용히 무시 */ });
}

(function bindUpdateBanner() {
  const reloadBtn = document.getElementById('updateReloadBtn');
  const closeBtn = document.getElementById('updateCloseBtn');
  if (reloadBtn) reloadBtn.addEventListener('click', function () { location.reload(); });
  if (closeBtn) closeBtn.addEventListener('click', function () {
    updateBannerDismissed = true;
    const banner = document.getElementById('updateBanner');
    if (banner) banner.hidden = true;
  });
  const verEl = document.getElementById('appVersionLabel');
  if (verEl && APP_VERSION) verEl.textContent = '버전 ' + APP_VERSION;
  setTimeout(function () { checkForAppUpdate(true); }, 5000);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') checkForAppUpdate(false);
  });
})();
