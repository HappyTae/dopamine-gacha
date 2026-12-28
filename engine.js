/* ============================================================
   engine.js — 저장/불러오기 · 계산 · 게임 로직
   ------------------------------------------------------------
   · 저장 키(ng_*)와 localStorage 읽기/쓰기, 채굴량·전투력·배율 계산,
   · 뽑기·전투 판정·파견·환생·슬롯 정산 로직이 순서대로 들어 있다.
   · DOM 을 직접 그리지 않는다 (표시가 필요하면 ui.js 함수를 호출).
   ============================================================ */

/* ================= 저장 키 ================= */

const KEYS = { state: 'ng_state_v5', owned: 'ng_owned_v5', pve: 'ng_pve_v5' };

/* 스테이지 저장값 이상치 방어용 상한 — 극단값(1e9 등)이 세이브에 들어와도
   전투 스테이지 칩·파견 피커가 멈추지 않게 로더와 칩 생성 루프가 함께 쓴다 */
const STAGE_MAX = 1000;

/* 👻 환생 흔적 — 한 번이라도 획득한 카드 목록. 기존 저장 키와 분리된 ng_ever_owned_v1 에만 저장한다.
   owned·★·도감 보너스·업적·전투 계산에는 쓰지 않고, 도감 표시에만 쓴다. */
const EVER_OWNED_KEY = 'ng_ever_owned_v1';

/* ================= 게임 상태 — 불러오기 · 마이그레이션 ================= */

/* ============ 저장/불러오기 ============ */
function clone(v) { return JSON.parse(JSON.stringify(v)); }

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return clone(fallback);
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    const base = clone(fallback);
    if (parsed && typeof parsed === 'object') {
      for (const k in parsed) {
        if (Object.prototype.hasOwnProperty.call(parsed, k)) base[k] = parsed[k];
      }
    }
    return base;
  } catch (e) {
    return clone(fallback);
  }
}

const state = loadJSON(KEYS.state, {
  gems: 500,
  machine: 'rookie',
  pity: clone(PITY_DEFAULT),
  pulls: clone(PULL_DEFAULT),
  statHpPct: 0,
  statAtkPct: 0,
  statPulls: 0,
  lastSavedAt: Date.now()
});

let owned = loadJSON(KEYS.owned, {});

const pve = loadJSON(KEYS.pve, {
  stage: 1,
  maxCleared: 0,
  cleared: [],
  deck: [null, null, null],
  wins: 0,
  losses: 0
});

if (!state.pity || typeof state.pity !== 'object') state.pity = clone(PITY_DEFAULT);
if (!state.pulls || typeof state.pulls !== 'object') state.pulls = clone(PULL_DEFAULT);
for (const mk of MACHINE_ORDER) {
  if (typeof state.pity[mk] !== 'number' || !isFinite(state.pity[mk])) state.pity[mk] = 0;
  if (typeof state.pulls[mk] !== 'number' || !isFinite(state.pulls[mk])) state.pulls[mk] = 0;
}
if (!MACHINES[state.machine]) state.machine = 'rookie';
if (typeof state.gems !== 'number' || !isFinite(state.gems)) state.gems = 500;
if (typeof state.lastSavedAt !== 'number' || !isFinite(state.lastSavedAt)) state.lastSavedAt = Date.now();

if (typeof state.chicken !== 'number' || !isFinite(state.chicken)) state.chicken = 0;
state.chicken = Math.floor(state.chicken);
if (typeof state.boostLv !== 'number' || !isFinite(state.boostLv)) state.boostLv = 0;
state.boostLv = Math.max(0, Math.floor(state.boostLv));

/* 스탯 강화: 기존 저장값에 없어도 0 으로 안전하게 시작 (하위 호환) */
if (typeof state.statHpPct !== 'number' || !isFinite(state.statHpPct)) state.statHpPct = 0;
state.statHpPct = Math.max(0, Math.floor(state.statHpPct));
if (typeof state.statAtkPct !== 'number' || !isFinite(state.statAtkPct)) state.statAtkPct = 0;
state.statAtkPct = Math.max(0, Math.floor(state.statAtkPct));
if (typeof state.statPulls !== 'number' || !isFinite(state.statPulls)) state.statPulls = 0;
state.statPulls = Math.max(0, Math.floor(state.statPulls));
/* 2026-12-28(4): 업적용 누적 기록 3종 — 기존 세이브에는 이번 회차 기록으로 소급 초기화한다.
   · everPulls      : 환생 넘어 누적 뽑기 수 (이전 회차 기록은 저장돼 있지 않아 이번 회차 합계로 시작)
   · totalStatPulls : 환생 넘어 누적 스탯 강화 수 (위와 같음)
   · peakGps        : 역대 최고 초당 채굴량 (아래 achievementGpsValue 가 처음 읽을 때 계산) */
if (typeof state.everPulls !== 'number' || !isFinite(state.everPulls) || state.everPulls < 0) {
  let _everP = 0;
  for (const _mk of MACHINE_ORDER) _everP += state.pulls[_mk] || 0;
  state.everPulls = _everP;
}
state.everPulls = Math.max(0, Math.floor(state.everPulls));
if (typeof state.totalStatPulls !== 'number' || !isFinite(state.totalStatPulls) || state.totalStatPulls < 0) {
  state.totalStatPulls = state.statPulls || 0;
}
state.totalStatPulls = Math.max(0, Math.floor(state.totalStatPulls));
state.autoDeck = !!state.autoDeck;
state.autoDispatch = !!state.autoDispatch;

if (!owned || typeof owned !== 'object' || Array.isArray(owned)) owned = {};
for (const k in owned) {
  if (typeof owned[k] !== 'number' || !isFinite(owned[k])) delete owned[k];
}

/* 👻 한 번이라도 획득한 카드 흔적 — { 카드id: 1 }.
   기존 세이브에 이 키가 없으면(구버전 세이브) 지금 보유 중인 owned 카드를 자동으로 합쳐 넣는다. */
const ITEM_ID_SET = {};
for (const it of ITEMS) ITEM_ID_SET[it.id] = true;

let everOwned = {};
(function loadEverOwned() {
  try {
    const raw = localStorage.getItem(EVER_OWNED_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    for (const k in parsed) {
      if (Object.prototype.hasOwnProperty.call(parsed, k) && ITEM_ID_SET[k] && parsed[k]) everOwned[k] = 1;
    }
  } catch (e) { everOwned = {}; }
})();

function everOwnedHas(id) { return !!everOwned[id]; }

/* 저장 실패 알림 (20261226-3) — 용량 부족 등으로 기기에 저장하지 못했을 때
   플레이어에게 알린다. 저장 함수가 자주 불리므로 15초에 한 번만 띄운다. */
let lastSaveFailNoticeAt = 0;
function notifySaveFailure() {
  if (typeof toast !== 'function') return;   /* ui.js 로딩 전(부팅 첫 마이그레이션)에는 조용히 넘어간다 */
  const now = Date.now();
  if (now - lastSaveFailNoticeAt < 15000) return;
  lastSaveFailNoticeAt = now;
  try { toast('⚠️ 저장 공간이 부족해 진행 내용이 기기에 저장되지 않았어요.'); } catch (e) {}
}

function saveEverOwned() {
  try { localStorage.setItem(EVER_OWNED_KEY, JSON.stringify(everOwned)); return true; } catch (e) { notifySaveFailure(); return false; }
}

/* 지금 보유 중인 카드를 흔적에 합친다 — 첫 로드 마이그레이션과 환생 직전에 호출한다 */
function mergeOwnedIntoEverOwned() {
  let changed = false;
  for (const item of ITEMS) {
    if ((owned[item.id] || 0) > 0 && !everOwned[item.id]) { everOwned[item.id] = 1; changed = true; }
  }
  if (changed) saveEverOwned();
  return changed;
}

/* 한 번이라도 획득했지만 지금은 보유하지 않은 카드 수 (도감 '흔적') */
function ghostCardCount() {
  let n = 0;
  for (const item of ITEMS) {
    if (everOwned[item.id] && (owned[item.id] || 0) <= 0) n++;
  }
  return n;
}

mergeOwnedIntoEverOwned();

if (!Array.isArray(pve.cleared)) pve.cleared = [];
if (typeof pve.maxCleared !== 'number' || !isFinite(pve.maxCleared) || pve.maxCleared < 0) pve.maxCleared = 0;
pve.maxCleared = Math.min(STAGE_MAX, Math.floor(pve.maxCleared));
if (!Array.isArray(pve.deck)) pve.deck = [null, null, null];
while (pve.deck.length < 3) pve.deck.push(null);
pve.deck = pve.deck.slice(0, 3).map(function (id) {
  return (typeof id === 'string' && owned[id]) ? id : null;
});
if (typeof pve.stage !== 'number' || !isFinite(pve.stage) || pve.stage < 1) pve.stage = 1;
pve.stage = Math.min(STAGE_MAX, Math.floor(pve.stage));
if (typeof pve.wins !== 'number' || !isFinite(pve.wins) || pve.wins < 0) pve.wins = 0;
if (typeof pve.losses !== 'number' || !isFinite(pve.losses) || pve.losses < 0) pve.losses = 0;

/* =================   · 환생(프레스티지) 상태 ================= */

/* ============ 💫 환생 (프레스티지) ============
   기존 저장값 5개 키와 완전히 분리된 ng_prestige_v5 에만 저장한다.
   키가 없으면(첫 플레이·기존 사용자) 쓰지 않고 메모리 기본값으로만 동작한다. */
const PRESTIGE_KEY = 'ng_prestige_v5';
const PRESTIGE_UNLOCK = 15;   /* 1회차 해금 기준 STAGE 15 — 20회차까지 회차마다 +2 (prestigeUnlockStage) */
const PRESTIGE_UNLOCK_STEP_LATE_AT = 20;  /* 21회차부터는 회차마다 +1 */
const PRESTIGE_UNLOCK_CAP = 70;           /* 35회차부터 STAGE 70 상한 고정 */
let prestige = { count: 0, miningPct: 0, statPct: 0, bestStage: 0 };

(function loadPrestige() {
  let parsed = null;
  try {
    const raw = localStorage.getItem(PRESTIGE_KEY);
    if (raw) parsed = JSON.parse(raw);
  } catch (e) { parsed = null; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
  const cnt = Math.floor(Number(parsed.count));
  const mine = Number(parsed.miningPct);
  const stat = Number(parsed.statPct);
  const best = Math.floor(Number(parsed.bestStage));
  prestige.count = (isFinite(cnt) && cnt > 0) ? cnt : 0;
  prestige.miningPct = (isFinite(mine) && mine > 0) ? Math.round(mine * 100) / 100 : 0;
  prestige.statPct = (isFinite(stat) && stat > 0) ? Math.round(stat * 100) / 100 : 0;
  prestige.bestStage = (isFinite(best) && best > 0) ? best : 0;
})();

function savePrestige() {
  try {
    localStorage.setItem(PRESTIGE_KEY, JSON.stringify({
      count: prestige.count,
      miningPct: prestige.miningPct,
      statPct: prestige.statPct,
      bestStage: prestige.bestStage
    }));
    return true;
  } catch (e) { notifySaveFailure(); return false; }
}

/* 회차가 오를수록 요구 스테이지가 계단식으로 오른다 (2026-12-23 후반 밸런스 조정)
   0~20회차: 회차마다 +2 — 0회차 15 · 1회차 17 … 20회차 55
   21~34회차: 회차마다 +1 — 21회차 56 … 34회차 69
   35회차부터: STAGE 70 상한 고정 */
function prestigeUnlockStageAt(count) {
  count = Math.max(0, Math.floor(Number(count) || 0));
  if (count <= PRESTIGE_UNLOCK_STEP_LATE_AT) return PRESTIGE_UNLOCK + count * 2;
  return Math.min(PRESTIGE_UNLOCK_CAP, PRESTIGE_UNLOCK + PRESTIGE_UNLOCK_STEP_LATE_AT * 2 + (count - PRESTIGE_UNLOCK_STEP_LATE_AT));
}
function prestigeUnlockStage() {
  return prestigeUnlockStageAt(prestige.count);
}

function prestigeUnlocked() {
  return Math.floor(pve.maxCleared || 0) >= prestigeUnlockStage();
}

/* 이번 회차 최고 클리어 스테이지 기준 획득 배율 (%p)
   2026-12-09 인플레이션 조정: 기본 +20/+10, 기준 초과 1스테이지당 +5/+2 (기존 +30/+15, +10/+5 의 절반) */
function prestigeGain(maxCleared) {
  const mc = Math.floor(Number(maxCleared) || 0);
  const over = Math.max(0, mc - prestigeUnlockStage());
  return { mining: 20 + over * 5, stat: 10 + over * 2, stage: mc };
}

function prestigeMiningMult() {
  return 1 + (prestige.miningPct || 0) / 100;
}

function prestigeStatMult() {
  return 1 + (prestige.statPct || 0) / 100;
}

/* 🗺️ 최고 스테이지 채굴 배율 (2026-12-15 신설) — 이번 회차 최고 클리어 1스테이지당 +3%
   환생 직후 maxCleared 가 0 이면 1.00 (보너스 없음) → 초반 인플레가 없다.
   스테이지를 뚫을수록 방치 수입이 같이 커져 후반 성장이 멈추지 않는다. */
function stageMinePct() {
  return Math.round(Math.max(0, Math.floor(pve.maxCleared || 0)) * STAGE_MINE_STEP * 1000) / 10;
}

function stageMiningMult() {
  return 1 + (stageMinePct() || 0) / 100;
}

function prestigePctText(v) {
  const n = Math.round((Number(v) || 0) * 10) / 10;
  return (n % 1 === 0 ? n.toFixed(0) : n.toFixed(1));
}

/* =================   · 🏵️ 아티팩트 상태 (기존 키와 분리된 ng_artifact_v1) =================
   유물 30종 전부 전설 Lv.10 달성 후 해금. 환생(executePrestige)에서도 절대 초기화하지 않는다.
   다른 상태 로더(loadPShop → syncPShopCoins → artifactPrestigeCoinBonus)보다 먼저 읽어 둔다. */
let artifact = { current: null, pending: null, pendingSlot: 0, locked: false, lockPulls: 0, pulls: 0, bestTier: 0, seenUnlock: false, slot2Unlocked: false, equipped2: null, lockSlot: 1, disabled: [false, false] };

/* 저장된 아티팩트 1개 항목 검증 — 예전 저장값(current만 있음)과 새 pending 모두 이 함수를 쓴다.
   2026-12-25(4) 마이그레이션:
   · 값(val)은 그 효과·등급의 새 고정 정수표로 자동 정렬한다.
   · 삭제된 효과처럼 더 이상 없는 id 가 저장돼 있으면 등급(tier)은 그대로 두고
     다른 슬롯과 겹치지 않는 유효 효과로 안정적으로 바꾼 뒤 그 등급의 고정값을 적용한다.
   (pulls·bestTier·slot2Unlocked·locked·disabled·pulledAt 등 다른 값은 건드리지 않는다.) */
function artifactEntryTier(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 0;
  const t = Math.floor(Number(raw.tier));
  if (!(isFinite(t) && t >= 1 && t <= ARTIFACT_TIER_MAX)) return 0;
  return Math.min(ARTIFACT_TIER_MAX, t);
}

/* 삭제된 효과를 대신할 유효 효과 id — usedIds(다른 슬롯에 이미 쓰인 효과)를 피하고
   등급 순서로 안정적으로 고른다 (같은 저장값이면 항상 같은 결과). */
function artifactReplacementId(tier, usedIds) {
  const used = Array.isArray(usedIds) ? usedIds : [];
  const pool = ARTIFACT_EFFECTS.filter(function (e) { return used.indexOf(e.id) < 0; });
  const src = pool.length ? pool : ARTIFACT_EFFECTS;
  const t = Math.max(1, Math.min(ARTIFACT_TIER_MAX, Math.floor(Number(tier)) || 1));
  return src[(t - 1) % src.length].id;
}

function parseArtifactEntry(cur, usedIds) {
  if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return null;
  const tier = artifactEntryTier(cur);
  if (!tier) return null;
  let id = cur.id;
  if (!ARTIFACT_BY_ID[id]) id = artifactReplacementId(tier, usedIds);
  return {
    id: id,
    tier: tier,
    val: artifactFixedValue(id, tier),
    pulledAt: Number(cur.pulledAt) || 0
  };
}

(function loadArtifact() {
  let parsed = null;
  try {
    const raw = localStorage.getItem(ARTIFACT_KEY);
    if (raw) parsed = JSON.parse(raw);
  } catch (e) { parsed = null; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
  let migrated = false;   /* 구 값·삭제된 효과가 새 고정 정수표·유효 효과로 바뀌었는지 */
  /* 다른 슬롯에 원래 유효하게 저장돼 있던 효과 id — 삭제된 효과를 대체할 때 중복을 피하려고 먼저 모은다 */
  const validRawId = function (c) {
    return (c && typeof c === 'object' && ARTIFACT_BY_ID[c.id] && artifactEntryTier(c)) ? c.id : null;
  };
  const cur = parseArtifactEntry(parsed.current, [validRawId(parsed.equipped2), validRawId(parsed.pending)].filter(Boolean));
  const usedIds = cur ? [cur.id] : [];
  const eq2 = parseArtifactEntry(parsed.equipped2, usedIds.concat([validRawId(parsed.pending)].filter(Boolean)));
  if (eq2) usedIds.push(eq2.id);
  const pend = parseArtifactEntry(parsed.pending, usedIds);
  const oldVal = function (c) { return (c && typeof c === 'object') ? Number(c.val) : NaN; };
  const oldId = function (c) { return (c && typeof c === 'object') ? c.id : undefined; };
  if (cur && (oldId(parsed.current) !== cur.id || oldVal(parsed.current) !== cur.val)) migrated = true;
  if (pend && (oldId(parsed.pending) !== pend.id || oldVal(parsed.pending) !== pend.val)) migrated = true;
  if (eq2 && (oldId(parsed.equipped2) !== eq2.id || oldVal(parsed.equipped2) !== eq2.val)) migrated = true;
  artifact.current = cur;
  /* pending = 다시 뽑아서 나온 새 결과(아직 선택 전). 예전 저장값에는 없으므로 없으면 null */
  artifact.pending = pend;
  /* 20261228-11: 재뽑기 때 처음 선택한 슬롯(1·2) — 결과창에서 그 슬롯만 비교한다. 새로고침 뒤에도 유지.
     예전 저장값에 기록이 없으면 같은 효과를 고정 재뽑기한 경우에만 슬롯을 되짚는다 */
  const psRaw = Math.floor(Number(parsed.pendingSlot));
  let pendingSlot = (psRaw === 1 || psRaw === 2) ? psRaw : 0;
  if (pendingSlot === 1 && !cur) pendingSlot = 0;
  if (pendingSlot === 2 && !eq2) pendingSlot = 0;
  if (pend && !pendingSlot) {
    if (cur && pend.id === cur.id) pendingSlot = 1;
    else if (eq2 && pend.id === eq2.id) pendingSlot = 2;
  }
  artifact.pendingSlot = pend ? pendingSlot : 0;
  artifact.locked = !!parsed.locked;
  const lp = Math.floor(Number(parsed.lockPulls));
  artifact.lockPulls = (isFinite(lp) && lp > 0) ? lp : 0;
  const pl = Math.floor(Number(parsed.pulls));
  artifact.pulls = (isFinite(pl) && pl > 0) ? pl : 0;
  const bt = Math.floor(Number(parsed.bestTier));
  artifact.bestTier = (isFinite(bt) && bt >= 0) ? Math.min(ARTIFACT_TIER_MAX, bt) : 0;
  artifact.seenUnlock = !!parsed.seenUnlock;
  /* 🔓 2번째 슬롯(2026-12-22 추가) — 예전 저장값에는 없으므로 없으면 잠김 · 2번 슬롯 비어 있음 */
  artifact.equipped2 = eq2;
  artifact.slot2Unlocked = !!parsed.slot2Unlocked || !!eq2;
  artifact.lockSlot = parsed.lockSlot === 2 ? 2 : 1;
  /* 🔛 슬롯 활성/비활성(2026-12-24-8) — 예전 저장값에는 없으므로 없으면 둘 다 활성(false = 꺼지지 않음).
     꺼도 슬롯의 아티팩트 데이터(entry)는 그대로 남고, 실제 효과 계산에서만 빠진다. */
  const dis = Array.isArray(parsed.disabled) ? parsed.disabled : [];
  artifact.disabled = [!!dis[0], !!dis[1]];
  /* 같은 효과가 두 슬롯에 동시에 장착된 손상된 저장값은 중복 효과 불가 원칙에 따라 2번 슬롯만 비운다 */
  if (artifact.equipped2 && artifact.current && artifact.equipped2.id === artifact.current.id) { artifact.equipped2 = null; migrated = true; }
  if (!artifact.locked) artifact.lockPulls = 0;   /* 고정 OFF면 배수는 항상 초기화 */
  /* 값이 바뀐 경우에만 새 고정값을 저장해 둔다 (다른 필드는 그대로) */
  if (migrated) saveArtifact();
})();

function saveArtifact() {
  try {
    localStorage.setItem(ARTIFACT_KEY, JSON.stringify({
      current: artifact.current ? {
        id: artifact.current.id,
        tier: artifact.current.tier,
        val: artifact.current.val,
        pulledAt: artifact.current.pulledAt
      } : null,
      pending: artifact.pending ? {
        id: artifact.pending.id,
        tier: artifact.pending.tier,
        val: artifact.pending.val,
        pulledAt: artifact.pending.pulledAt
      } : null,
      pendingSlot: artifact.pending ? (artifact.pendingSlot === 2 ? 2 : (artifact.pendingSlot === 1 ? 1 : 0)) : 0,
      locked: !!artifact.locked,
      lockPulls: artifact.locked ? Math.max(0, Math.floor(artifact.lockPulls || 0)) : 0,
      pulls: Math.max(0, Math.floor(artifact.pulls || 0)),
      bestTier: Math.max(0, Math.min(ARTIFACT_TIER_MAX, Math.floor(artifact.bestTier || 0))),
      seenUnlock: !!artifact.seenUnlock,
      slot2Unlocked: !!artifact.slot2Unlocked,
      equipped2: artifact.equipped2 ? {
        id: artifact.equipped2.id,
        tier: artifact.equipped2.tier,
        val: artifact.equipped2.val,
        pulledAt: artifact.equipped2.pulledAt
      } : null,
      lockSlot: artifact.lockSlot === 2 ? 2 : 1,
      disabled: [!!artifact.disabled[0], !!artifact.disabled[1]]
    }));
    return true;
  } catch (e) { notifySaveFailure(); return false; }
}

/* =================   · 🛒 환생 상점 (영구 특성) ================= */

/* ============ 🛒 환생 상점 상태 (기존 키와 분리된 ng_prestige_shop_v1) ============
   · 코인은 환생 1회마다 +1, 특성 1레벨에 -1. 환생해도 그대로 남는 영구 재화다.
   · 저장 키가 없으면 메모리에서 prestige.count 만큼 소급 지급한다(지금 13회 → 💫13).
     페이지를 열기만 해서는 저장하지 않고, 코인을 쓰거나 환생할 때만 새 키를 만든다.
   · prestige.count 가 syncedCount 보다 크면(다른 기기에서 환생 등) 그 차액만 더해
     어떤 상태에서도 코인이 누락되지 않는다. */
/* 마지막 syncPShopCoins 지급 내역 — 환생 토스트가 추가 보너스를 안내하는 데 쓴다.
   loadPShop IIFE 안에서 syncPShopCoins()가 이 값을 쓰므로 반드시 그 위에서 선언한다(TDZ 방지). */
let lastPShopGrant = { add: 0, bonus: 0 };
let pshop = { coins: 0, syncedCount: 0, levels: { burger: 0, jackpot: 0, dispatch: 0 }, frac: 0 };

(function loadPShop() {
  let parsed = null;
  try {
    const raw = localStorage.getItem(PSHOP_KEY);
    if (raw) parsed = JSON.parse(raw);
  } catch (e) { parsed = null; }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const c = Math.floor(Number(parsed.coins));
    const rawC = Number(parsed.coins);
    const sc = Math.floor(Number(parsed.syncedCount));
    const fr = Number(parsed.frac);
    const migratedFrac = (isFinite(fr) && fr > 0 && fr < 1) ? fr : 0;
    pshop.coins = (isFinite(rawC) && rawC > 0) ? Math.round((rawC + migratedFrac) * 1000) / 1000 : migratedFrac;
    pshop.syncedCount = (isFinite(sc) && sc > 0) ? sc : 0;
    const lv = (parsed.levels && typeof parsed.levels === 'object') ? parsed.levels : {};
    for (const it of PSHOP_ITEMS) {
      const v = Math.floor(Number(lv[it.id]));
      pshop.levels[it.id] = (isFinite(v) && v > 0) ? Math.min(PSHOP_MAX[it.id], v) : 0;
    }
    pshop.frac = 0;
    syncPShopCoins();   /* 기록이 있으면 차액만 지급 (확률 보너스 포함) */
    return;
  }
  /* 20261228-2: 환생 상점 기록이 없는 구형 세이브 — 소급 지급분에는 🏵️ '환생 코인 추가' 확률 보너스를
     붙이지 않고 여기서 동기화를 확정한다. (보너스를 굴리면 저장 전 새로고침마다 결과가 바뀌어 재굴림됐다.)
     기록이 없으면 상점 레벨 0·소수 잔량 0이므로 환생 횟수만큼(정수)이 그대로 코인이 된다.
     메모리에서만 확정하므로 페이지를 열기만 해서는 저장 키를 만들지 않고, 새로고침해도 같은 값이다. */
  const legacyCnt = Math.max(0, Math.floor(prestige.count || 0));
  pshop.coins = pshopRoundCoins(legacyCnt);
  pshop.syncedCount = legacyCnt;
  pshop.frac = 0;
})();

function pshopRoundCoins(v) {
  const n = Number(v);
  if (!isFinite(n) || n <= 0) return 0;
  return Math.round(n * 1000) / 1000;
}

function fmtCoin(v) {
  const n = pshopRoundCoins(v);
  const parts = n.toFixed(3).replace(/\.?0+$/, '').split('.');
  parts[0] = Number(parts[0]).toLocaleString();
  return parts.join('.');
}

/* 환생 횟수와 보유 코인을 맞춘다 (부족한 만큼만 더한다)
   🏵️ 아티팩트 '환생 코인 추가'가 장착되어 있으면 새로 환생한 회차마다 각각 그 확률(pct%)로 💫 +1을 더 받는다.
   · 기본 코인 +1도, 추가 보너스 +1도 정수 — 기존 세이브의 소수점 잔량(예: 3.4)은 그대로 두고 그 위에 더한다. */
function syncPShopCoins() {
  const cnt = Math.max(0, Math.floor(prestige.count || 0));
  if (cnt > pshop.syncedCount) {
    const add = cnt - pshop.syncedCount;
    const bonus = artifactPrestigeCoinBonus(add);
    lastPShopGrant = { add: add, bonus: bonus };
    pshop.coins = pshopRoundCoins((pshop.coins || 0) + add + bonus);
    pshop.syncedCount = cnt;
  }
  return pshopRoundCoins(pshop.coins || 0);
}

function savePShop() {
  try {
    localStorage.setItem(PSHOP_KEY, JSON.stringify({
      coins: pshopRoundCoins(pshop.coins || 0),
      syncedCount: Math.max(0, Math.floor(pshop.syncedCount || 0)),
      levels: {
        burger: pshopLv('burger'),
        jackpot: pshopLv('jackpot'),
        dispatch: pshopLv('dispatch')
      }
    }));
    return true;
  } catch (e) { notifySaveFailure(); return false; }
}

function pshopLv(id) {
  const max = PSHOP_MAX[id];
  if (!max) return 0;
  const v = Math.floor(Number(pshop.levels[id]) || 0);
  return Math.max(0, Math.min(max, v));
}

/* 🍔 시작 버거 부스트 — 환생 직후 햄버거 = 500 + Lv×500 (최대 50,500). lv 를 주면 그 레벨의 시작량 */
function pshopStartGems(lv) {
  const l = (lv === undefined) ? pshopLv('burger') : Math.max(0, Math.floor(Number(lv) || 0));
  return 500 + l * PSHOP_STEP.burger;
}

/* 🎰 슬롯 3개 일치 확률 — 3개 일치 확률에 더할 값(%p 단위 아님, Lv당 0.0005 · 최대 0.005) */
function pshopJackpotBoost() {
  return pshopLv('jackpot') * (PSHOP_STEP.jackpot / 100);
}

/* 🍖 파견 시간 단축 — 파견 주기에 곱할 배율 (1.00 ~ 0.90) */
function pshopDispatchMult() {
  return 1 - pshopLv('dispatch') * (PSHOP_STEP.dispatch / 100);
}

/* 특성 1개의 한 단계 효과 문구 — 화면(현재/다음)과 알림이 같은 문구를 쓴다
   20261228-2: 시작 버거는 보너스가 아니라 환생 직후 실제 시작량(기본 500 + Lv×500)으로 적는다 */
function pshopEffectText(id, lv) {
  const l = Math.max(0, Math.floor(Number(lv) || 0));
  if (id === 'burger') return '환생 직후 🍔 ' + fmtChicken(pshopStartGems(l));
  if (id === 'jackpot') return '+' + pshopPct1(l * PSHOP_STEP.jackpot) + '%p';
  if (id === 'dispatch') return '-' + (l * PSHOP_STEP.dispatch) + '%';
  return '';
}

/* 잭팟률 상승폭 표기 — Lv당 0.05%p 처럼 소수 둘째 자리가 필요해 끝의 0만 지우고 보여 준다 */
function pshopPct1(v) {
  const n = Math.round((Number(v) || 0) * 100) / 100;
  return String(n);
}

/* 💫 이번에 살 수 있는 만큼만 산다 — 코인·최대 레벨·요청량 중 가장 작은 값
   (n 을 크게 줘도 남은 레벨과 코인을 넘지 않는다) */
function buyPShop(id, n) {
  const def = PSHOP_BY_ID[id];
  if (!def) return false;
  if (battle && battle.running) { toast('전투 중에는 환생 상점을 쓸 수 없어요'); return false; }
  syncPShopCoins();
  const max = PSHOP_MAX[id];
  const cur = pshopLv(id);
  if (cur >= max) { toast('이미 최고 레벨이에요 (Lv.' + max + ')'); return false; }
  const want = Math.max(1, Math.floor(Number(n) || 1));
  const buy = Math.min(want, max - cur, Math.floor((pshop.coins + 1e-9) / PSHOP_COST));
  if (buy <= 0) { toast('💫 환생 코인이 부족해요 (1레벨 = 💫' + PSHOP_COST + ')'); return false; }

  pshop.levels[id] = cur + buy;
  pshop.coins = pshopRoundCoins(pshop.coins - buy * PSHOP_COST);
  savePShop();

  const after = pshop.levels[id];
  playTone(880, 0.14, 'triangle', 0.08);
  spawnParticles(['#fbbf24', '#fcd34d', '#ffffff'], 40);
  toast(def.icon + ' ' + def.name + ' Lv.' + after + ' → ' + pshopEffectText(id, after) +
    (buy < want ? ' (' + want + '개 중 ' + buy + '개 · 💫 부족)' : '') +
    ' · 💫' + Math.max(0, pshop.coins) + ' 남음');
  return true;
}

/* 🔄 환생 상점 초기화 — 3종 특성에 투자한 레벨을 모두 0으로 되돌리고 쓴 코인을 전액 돌려준다.
   전투 중이거나 투자한 레벨이 없으면 막는다. 실수 방지 2단계 확인은 화면(ui.js)이 맡는다. */
function resetPrestigeShop() {
  if (battle && battle.running) { toast('전투 중에는 환생 상점을 쓸 수 없어요'); return false; }
  let spent = 0;
  for (const it of PSHOP_ITEMS) spent += pshopLv(it.id);
  if (spent <= 0) { toast('초기화할 환생 상점 투자가 없어요'); return false; }

  for (const it of PSHOP_ITEMS) pshop.levels[it.id] = 0;
  const refund = spent * PSHOP_COST;
  pshop.coins += refund;
  savePShop();

  playTone(660, 0.16, 'triangle', 0.08);
  spawnParticles(['#fbbf24', '#fcd34d', '#ffffff'], 40);
  toast('🔄 환생 상점 초기화 · 💫' + refund + ' 코인 반환');
  return true;
}

/* =================   · 파견 상태 ================= */

/* ============ 🗺️ 파견 상태 (기존 키와 분리된 ng_dispatch_v5) ============
   slots: [{ stage, cardId, collectedAt }] — 미수령분은 collectedAt 이후 경과 시간으로 계산 */
let dispatch = { slots: [] };
(function loadDispatch() {
  let parsedDsp = null;
  try {
    const rawDsp = localStorage.getItem(DSP_KEY);
    if (rawDsp) parsedDsp = JSON.parse(rawDsp);
  } catch (e) { parsedDsp = null; }
  const srcSlots = (parsedDsp && Array.isArray(parsedDsp.slots)) ? parsedDsp.slots : [];
  const maxOk = Math.max(0, Math.floor(pve.maxCleared || 0));
  for (let i = 0; i < DSP_MAX_SLOTS; i++) {
    const src = srcSlots[i];
    const slot = { stage: null, cardId: null, collectedAt: 0, banked: 0 };
    if (src && typeof src === 'object') {
      const st = Math.floor(Number(src.stage));
      const cid = (typeof src.cardId === 'string') ? src.cardId : null;
      const item = cid ? dspItem(cid) : null;
      const bk = Math.max(0, Math.floor(Number(src.banked) || 0));
      if (item && (owned[item.id] || 0) > 0 && isFinite(st) && st >= 1 && st <= maxOk) {
        const at = Number(src.collectedAt);
        slot.stage = st;
        slot.cardId = cid;
        slot.collectedAt = (isFinite(at) && at > 0) ? at : Date.now();
        slot.banked = bk;
      }
    }
    dispatch.slots.push(slot);
  }
})();

/* =================   · 유물 상태 ================= */

/* ============ 🏺 유물 상태 ============
   기존 4개 키와 별도로 ng_relic_v5 에만 저장. 없는 경우(기존 사용자) 레벨 0 · 미장착으로 시작.
   2026-12-09 등급 추가: grades 필드만 더하고 기존 levels·equipped 는 그대로 이어받는다. */
let relic = { levels: {}, grades: {}, equipped: null, equippedList: [] };
try {
  const rawRelic = localStorage.getItem(RELIC_KEY);
  if (rawRelic) {
    const parsedRelic = JSON.parse(rawRelic);
    if (parsedRelic && typeof parsedRelic === 'object' && !Array.isArray(parsedRelic)) {
      const lvMap = (parsedRelic.levels && typeof parsedRelic.levels === 'object') ? parsedRelic.levels : {};
      const gMap = (parsedRelic.grades && typeof parsedRelic.grades === 'object') ? parsedRelic.grades : {};
      for (const rid of RELIC_IDS) {
        const lv = Math.floor(Number(lvMap[ rid ]));
        relic.levels[ rid ] = (isFinite(lv) && lv > 0) ? lv : 0;
        const g = Math.floor(Number(gMap[ rid ]));
        relic.grades[ rid ] = (isFinite(g) && g >= 1) ? Math.min(RELIC_GRADE_MAX, g) : 1;
      }
      if (Array.isArray(parsedRelic.equippedList)) {
        for (const eid of parsedRelic.equippedList) {
          if (typeof eid === 'string' && relic.levels[ eid ] > 0 && relic.equippedList.indexOf(eid) < 0) {
            relic.equippedList.push(eid);
          }
        }
      } else if (typeof parsedRelic.equipped === 'string' && relic.levels[ parsedRelic.equipped ] > 0) {
        relic.equippedList = [parsedRelic.equipped];
      }
      relic.equipped = relic.equippedList[0] || null;
    }
  }
} catch (e) { relic = { levels: {}, grades: {}, equipped: null, equippedList: [] }; }
for (const rid of RELIC_IDS) {
  if (typeof relic.levels[ rid ] !== 'number') relic.levels[ rid ] = 0;
  if (typeof relic.grades[ rid ] !== 'number') relic.grades[ rid ] = 1;
}
relic.equippedList = (relic.equippedList || []).filter(function (id) { return relic.levels[ id ] > 0; }).slice(0, 3);
relic.equipped = relic.equippedList[0] || null;

/* =================   · 업적 상태 · 영구 배율 ================= */

/* ============ 🏆 업적 ============ */
const ACH_KEY = 'ng_ach_v5';

/* 수령 상태는 기존 저장값과 분리된 키에 보관 */
let ach = { claimed: [] };
try {
  const rawAch = localStorage.getItem(ACH_KEY);
  if (rawAch) {
    const parsedAch = JSON.parse(rawAch);
    if (parsedAch && Array.isArray(parsedAch.claimed)) {
      /* 같은 업적 id가 중복 저장된 손상·편집 세이브에서도 배율이 두 번 합산되지 않게 중복을 제거한다 */
      ach.claimed = Array.from(new Set(parsedAch.claimed.filter(function (id) {
        return typeof id === 'string' && !!ACH_BY_ID[id];
      })));
    }
  }
} catch (e) { ach = { claimed: [] }; }

/* 🏆 업적 영구 배율 — 별도 저장·마이그레이션 없이 수령한 id 의 %p 를 매번 합산한다 */
function achMiningPct() {
  let s = 0;
  for (const id of new Set(ach.claimed)) {
    const a = ACH_BY_ID[id];
    if (a && a.miningPct) s += a.miningPct;
  }
  return Math.round(s * 10) / 10;
}

function achStatPct() {
  let s = 0;
  for (const id of new Set(ach.claimed)) {
    const a = ACH_BY_ID[id];
    if (a && a.statPct) s += a.statPct;
  }
  return Math.round(s * 10) / 10;
}

function achMiningMult() {
  return 1 + achMiningPct() / 100;
}

function achStatMult() {
  return 1 + achStatPct() / 100;
}

/* ================= 저장하기 ================= */

function saveAll() {
  /* 20261228-1: 방치 보상 대기분이 있으면 수령 확정 전까지 저장 시각(lastSavedAt)을 건드리지 않는다.
     ui.js 의 offlinePendingHold() 가 대기 보상 시각만 갱신하고 pending 를 안전 저장한다. */
  if (typeof offlinePendingHold === 'function' && offlinePendingHold()) {
    /* lastSavedAt 유지 */
  } else {
    state.lastSavedAt = Date.now();
  }
  try {
    localStorage.setItem(KEYS.state, JSON.stringify(state));
    localStorage.setItem(KEYS.owned, JSON.stringify(owned));
    localStorage.setItem(KEYS.pve, JSON.stringify(pve));
    localStorage.setItem(EVER_OWNED_KEY, JSON.stringify(everOwned));
    return true;
  } catch (e) { notifySaveFailure(); return false; }
}

/* ================= 🏺 유물 — 비용 · 등급 · 성장 곡선 · 효과 수치 ================= */

function relicPullCostAt(cumLv) {
  const n = Math.floor(Number(cumLv));
  return RELIC_PULL_BASE_COST + Math.floor((isFinite(n) && n > 0 ? n : 0) * 0.5);
}

/* 🌟 소생하는 별 부활 횟수 — 등급이 오를수록 카드당 부활 횟수가 늘어난다.
   일반·고급 1회 · 희귀·영웅 2회 · 전설 3회 (2026-12-10(5) 부활 HP 가 최대 HP 100% 천장에
   막혀 고등급에서 다른 유물에 뒤처지던 문제를 횟수로 푼다). */
const PHOENIX_REVIVES = [1, 1, 2, 2, 3];
function phoenixRevives(grade) {
  const g = Math.floor(Number(grade));
  const i = (isFinite(g) && g >= 1) ? Math.min(RELIC_GRADE_MAX, g) : 1;
  return PHOENIX_REVIVES[i - 1];
}

/* 레벨은 1~RELIC_MAX_LV 로 읽는다 (저장값이 10 을 넘어도 효과는 10 기준) */
function relicLvClamp(lv) {
  const n = Math.floor(Number(lv));
  if (!isFinite(n) || n < 1) return 1;
  return Math.min(RELIC_MAX_LV, n);
}

function relicGradeOf(id) {
  const raw = (relic.grades && typeof relic.grades === 'object') ? relic.grades[ id ] : 1;
  const g = Math.floor(Number(raw));
  return (isFinite(g) && g >= 1) ? Math.min(RELIC_GRADE_MAX, g) : 1;
}

function relicGradeDef(g) {
  const n = Math.floor(Number(g));
  return RELIC_GRADES[ (isFinite(n) && n >= 1 ? Math.min(RELIC_GRADE_MAX, n) : 1) - 1 ];
}

function relicGradeName(id) { return relicGradeDef(relicGradeOf(id)).name; }

/* 🏺 유형·발동 방식 조회 (2026-12-15 유물 목록) — 분류표에 없으면 공격·확정으로 본다.
   kindIndex 는 유형순 정렬에 쓰는 순서값(0 공격 · 1 방어·생존 · 2 강화·지원 · 3 제어·특수). */
function relicKindOf(id) {
  const c = RELIC_CLASS[id];
  return RELIC_KIND_BY_KEY[(c && c[0]) || 'attack'] || RELIC_KINDS[0];
}
function relicKindIndex(id) {
  return RELIC_KINDS.indexOf(relicKindOf(id));
}
function relicFireOf(id) {
  const c = RELIC_CLASS[id];
  return RELIC_FIRES[(c && c[1]) || 'sure'] || RELIC_FIRES.sure;
}

function relicGradeBadgeHTML(id) {
  const d = relicGradeDef(relicGradeOf(id));
  return '<span class="rgrade ' + d.cls + '">' + d.name + '</span>';
}

/* 🧮 등급 + 레벨 → { 등급, 레벨, 누적 성장 무게(0 ~ 119.7) }.
   lvOverride · gradeOverride 로 지금과 다른 등급/레벨의 효과도 미리 계산한다(승급 미리보기). */
function relicEffPos(rid, lvOverride, gradeOverride) {
  const gRaw = (gradeOverride != null) ? gradeOverride : relicGradeOf(rid);
  const gNum = Math.floor(Number(gRaw));
  const g = isFinite(gNum) ? Math.min(RELIC_GRADE_MAX, Math.max(1, gNum)) : 1;
  const lvRaw = (lvOverride != null) ? lvOverride : relicEffLv(rid);
  const lv = relicLvClamp(lvRaw || 1);
  let w = 0;
  for (let k = 1; k < g; k++) {
    w += (RELIC_MAX_LV - 1) * RELIC_LV_WEIGHT[k - 1] + RELIC_PROMO_WEIGHT[k - 1];
  }
  return { g: g, lv: lv, w: w + (lv - 1) * RELIC_LV_WEIGHT[g - 1] };
}

/* 유물 효과 수치 — ① 확률형 10종은 RELIC_ANCHORS 세 점 보간값을 그대로 쓴다(등급 배율·0.62 미적용)
   ② 나머지는 예전 53 step 곡선 그대로의 값(prev)에 등급 가중 배율(1 → 1.28)을 곱한 뒤 다중 슬롯 스케일(0.62)을 적용한다. */
function relicEffVal(rid, stat, lvOverride, gradeOverride) {
  const pos = relicEffPos(rid, lvOverride, gradeOverride);
  const capRow = RELIC_CAP[rid] || {};
  const cap = (capRow[stat] != null) ? capRow[stat] : Infinity;
  const anchor = RELIC_ANCHORS[rid] && RELIC_ANCHORS[rid][stat];
  if (anchor) {
    const step = (pos.g - 1) * RELIC_OLD_STEP_PER_GRADE + (pos.lv - 1);
    const mid = RELIC_MAX_LV - 1;                                                    /* 9 — 일반 Lv.10 */
    const end = (RELIC_GRADE_MAX - 1) * RELIC_OLD_STEP_PER_GRADE + (RELIC_MAX_LV - 1); /* 53 — 전설 Lv.10 */
    const val = (step <= mid)
      ? anchor[0] + (anchor[1] - anchor[0]) * (step / mid)
      : anchor[1] + (anchor[2] - anchor[1]) * ((step - mid) / (end - mid));
    return Math.min(val, cap);
  }
  const curve = RELIC_CURVE[rid] && RELIC_CURVE[rid][stat];
  if (!curve) return 0;
  const base = curve[0];
  const ord10 = curve[1];
  const buff = (curve[2] != null) ? curve[2] : RELIC_GRADE_BUFF;
  const oldStep = (pos.g - 1) * RELIC_OLD_STEP_PER_GRADE + (pos.lv - 1);
  const prev = base + (ord10 - base) * (oldStep / (RELIC_MAX_LV - 1));
  const ramp = (pos.g <= 1) ? 0 : Math.sqrt((pos.w - RELIC_W_ORD10) / (RELIC_W_MAX - RELIC_W_ORD10));
  let val = prev * (1 + (buff - 1) * ramp);
  if (rid === 'berserk' && stat === 'mult') {
    val = 1.8 + Math.max(0, val - 1.8) * RELIC_MULTI_SCALE;
  } else if (rid === 'berserk' && stat === 'chance') {
    val = 0.15 + Math.max(0, val - 0.15) * RELIC_MULTI_SCALE;
  } else {
    val = val * RELIC_MULTI_SCALE;
  }
  return Math.min(val, cap);
}

/* % 표기: 소수가 필요할 때만 소수 한 자리 (12% · 14.5%) */
function pctText(v) {
  const n = Math.round(v * 1000) / 10;
  return (n % 1 === 0 ? n.toFixed(0) : n.toFixed(1)) + '%';
}

function relicShort(def, lv, g) {
  const fn = RELIC_SHORT[def.id];
  return fn ? fn(def, lv, g) : def.brief(lv, g);
}

/* 목록용 짧은 레벨 표기 — Lv.7 / Lv.10(+3) */
function relicLvShort(id) {
  const carry = Math.max(0, relicLv(id) - RELIC_MAX_LV);
  return 'Lv.' + relicEffLv(id) + (carry > 0 ? '(+' + carry + ')' : '');
}

/* =================   · 보유/장착 · 도감 · 뽑기/승급 실행 ================= */

/* ============ 🏺 유물 관리 ============ */
function saveRelic() {
  relic.equipped = (relic.equippedList && relic.equippedList[0]) || null;
  try { localStorage.setItem(RELIC_KEY, JSON.stringify({ levels: relic.levels, grades: relic.grades, equipped: relic.equipped, equippedList: relic.equippedList })); return true; } catch (e) { notifySaveFailure(); return false; }
}

function relicLv(id) {
  return relic.levels[id] || 0;
}

/* 효과 계산에 쓰는 레벨 — 저장값이 상한을 넘어도 Lv.10 기준으로 본다 */
function relicEffLv(id) {
  const lv = relicLv(id);
  return lv > 0 ? relicLvClamp(lv) : 0;
}

/* 등급까지 합친 누적 레벨 — 승급으로 levels 가 10→1 로 내려가도 줄지 않는다 */
function relicTotalLvOf(id) {
  const lv = relicLv(id);
  if (lv < 1) return 0;
  return (relicGradeOf(id) - 1) * RELIC_MAX_LV + lv;
}

/* 다음 등급으로 올라갈 때 드는 🍗 (최고 등급이면 null) */
function relicNextGradeCost(id) {
  const g = relicGradeOf(id);
  return g >= RELIC_GRADE_MAX ? null : relicGradeDef(g + 1).cost;
}

function relicCanPromote(id) {
  return relicLv(id) >= RELIC_MAX_LV && relicGradeOf(id) < RELIC_GRADE_MAX;
}

function relicIsMaxed(id) {
  return relicLv(id) >= RELIC_MAX_LV && relicGradeOf(id) >= RELIC_GRADE_MAX;
}

function relicAllMaxed() {
  return RELIC_IDS.every(function (id) { return relicIsMaxed(id); });
}

/* 뽑기 풀 = 최고 등급 Lv.10 미만인 유물 (1~4등급은 Lv.10 이후에도 계속 뽑혀 누적, 승급 시 이월).
   30종 모두 전설 Lv.10이면 풀은 빈 배열 [] 이다 (전설 Lv.10이 최종 만렙). */
function relicPullPool() {
  return RELIC_IDS.filter(function (id) { return !relicIsMaxed(id); });
}

/* 풀이 비었거나 승급할 유물이 있으면 안내 문구 */
function relicPoolNote() {
  const promote = RELIC_IDS.some(function (id) { return relicCanPromote(id); });
  if (relicAllMaxed()) {
    return '모든 유물 전설 Lv.10 달성!';
  }
  return promote ? '⬆️ 승급 가능한 유물이 있어요' : '';
}

/* Lv.X/10 표기 (10 초과 누적 시 +N 표시 · 전설 Lv.10은 최종 만렙이라 표시하지 않는다) */
function relicLvText(id) {
  const lv = relicLv(id);
  if (lv > RELIC_MAX_LV && relicGradeOf(id) < RELIC_GRADE_MAX) {
    return 'Lv.' + RELIC_MAX_LV + '/' + RELIC_MAX_LV + ' (+' + (lv - RELIC_MAX_LV) + ')';
  }
  return 'Lv.' + relicEffLv(id) + '/' + RELIC_MAX_LV;
}
/* 2026-12-28(4) 유물 1칸 해금: STAGE 5 클리어 이후(환생 1회 이상 · 기존 유저 보호로 이미 보유 유물 레벨 > 0 도 열림).
   2칸(ST 10)·3칸(ST 20)은 기존 그대로다. */
function relicFirstSlotUnlocked() {
  if ((prestige.count || 0) >= 1) return true;
  if (Math.floor((pve && pve.maxCleared) || 0) >= 5) return true;
  for (const rid of RELIC_IDS) { if (relicLv(rid) > 0) return true; }
  return false;
}
function relicUnlockedSlots() {
  if (!relicFirstSlotUnlocked()) return 0;
  const mc = Math.floor((pve && pve.maxCleared) || 0);
  let n = 1;
  if (mc >= 10) n += 1;
  if (mc >= 20) n += 1;
  return n;
}

function equippedRelicIds() {
  const maxS = relicUnlockedSlots();
  if (maxS <= 0) return [];
  const list = Array.isArray(relic.equippedList) ? relic.equippedList : (relic.equipped ? [relic.equipped] : []);
  const out = [];
  for (const id of list) {
    if (out.length >= maxS) break;
    if (id && RELIC_BY_ID[id] && relicLv(id) > 0 && out.indexOf(id) < 0) out.push(id);
  }
  return out;
}

function equippedRelic() {
  return equippedRelicIds()[0] || null;
}

function isRelicEquipped(id) {
  return equippedRelicIds().indexOf(id) >= 0;
}

function relicUnlockedCount() {
  return RELICS.filter(function (r) { return relicLv(r.id) > 0; }).length;
}

function relicCodexStats() {
  let kinds = 0;
  let totalLevels = 0;
  for (const rid of RELIC_IDS) {
    const lv = relicLv(rid);
    if (lv > 0) {
      kinds += 1;
      totalLevels += relicTotalLvOf(rid);   /* 등급 승급분 포함 — 승급해도 절대 줄지 않는다 */
    }
  }
  const kindBonus = kinds * RELIC_CODEX_KIND_STEP;
  const levelBonus = totalLevels * RELIC_CODEX_LV_STEP;
  const bonus = kindBonus + levelBonus;
  return {
    kinds: kinds,
    totalLevels: totalLevels,
    totalKinds: RELIC_IDS.length,
    kindBonus: kindBonus,
    levelBonus: levelBonus,
    bonus: bonus,
    mult: 1 + bonus
  };
}

function relicCodexStatMult() {
  return 1 + relicCodexStats().bonus;
}

/* ============ 📉 낮은 등급 우선 (2026-12-13) ============
   화면 설정 하나로 켜고 끈다 — 기존 저장 키는 그대로 두고 새 키(기본 꺼짐)에만 적는다.
   켜면 미보유·낮은 등급·낮은 레벨이 더 잘 뽑히고, 끄면 지금까지와 똑같이 완전 균등이다. */
const RELIC_LOW_PRIO_KEY = 'ng_relic_low_prio_v1';
let relicLowFirst = false;
try { relicLowFirst = localStorage.getItem(RELIC_LOW_PRIO_KEY) === '1'; } catch (e) { relicLowFirst = false; }

function setRelicLowFirst(on) {
  relicLowFirst = !!on;
  try { localStorage.setItem(RELIC_LOW_PRIO_KEY, relicLowFirst ? '1' : '0'); } catch (e) {}
  return relicLowFirst;
}

/* 뽑기 풀 안에서의 등급 — 미보유(레벨 0)는 일반(1)보다도 낮은 0 으로 본다 */
function relicLowEffGrade(id) {
  const lv = relicLv(id);
  return lv > 0 ? relicGradeOf(id) : 0;
}

/* 낮은 등급 우선 가중치 — 풀의 최고 등급(maxG)과의 차이만큼 4배씩,
   같은 등급 안에서는 레벨이 낮을수록 조금 더(레벨 1칸당 +25%).
   저장 레벨이 Lv.10 을 넘는 누적분은 10 으로 보고 계산해 가중치가 0 이하로 내려가지 않게 한다. */
function relicLowWeight(id, maxG) {
  const g = relicLowEffGrade(id);
  const lv = Math.min(RELIC_MAX_LV, Math.max(0, relicLv(id)));
  return Math.pow(4, maxG - g) * (1 + (RELIC_MAX_LV - lv) * 0.25);
}

/* 🎰 유물 뽑기 : 미만렙 유물 중 추첨 · 미보유면 Lv.1 해금, 보유 중이면 Lv+1
   Lv.10 에 도달한 유물은 승급 대기/최고 등급이므로 풀에서 빠진다.
   낮은 등급 우선이 꺼져 있으면 예전과 100% 같은 균등 추첨(난수 1회)이다. */
function drawRelicId(pool) {
  const p = pool || relicPullPool();
  if (!p.length) return null;
  if (!relicLowFirst) return p[ Math.floor(Math.random() * p.length) ];

  let maxG = 0;
  for (const id of p) {
    const g = relicLowEffGrade(id);
    if (g > maxG) maxG = g;
  }
  const weights = [];
  let total = 0;
  for (const id of p) {
    const w = relicLowWeight(id, maxG);
    weights.push(w);
    total += w;
  }
  if (!(total > 0)) return p[ Math.floor(Math.random() * p.length) ];
  let r = Math.random() * total;
  for (let i = 0; i < p.length; i++) {
    r -= weights[ i ];
    if (r < 0) return p[ i ];
  }
  return p[ p.length - 1 ];
}

/* 1회 뽑기 비용 — 보유 유물 누적 레벨 기준 */
function relicPullCost() { return relicPullCostAt(relicPullTotalCumLv()); }

function relicPullTotalCumLv() {
  let sum = 0;
  for (const rid of RELIC_IDS) {
    const lv = relicLv(rid);
    if (lv > 0) sum += relicTotalLvOf(rid);
  }
  return sum;
}

/* 지금 실제로 더 뽑을 수 있는 횟수 — 최고 등급 Lv.10 미만인 유물의 남은 총 스텝.
   모든 유물이 전설 Lv.10이면 풀이 비어 0 이다. */
function relicPullRemainingLv() {
  let n = 0;
  for (const rid of relicPullPool()) {
    const g = relicGradeOf(rid);
    if (g >= RELIC_GRADE_MAX) n += Math.max(0, RELIC_MAX_LV - relicLv(rid));
    else n += Math.max(10, (RELIC_GRADE_MAX - g) * RELIC_MAX_LV + Math.max(0, RELIC_MAX_LV - relicLv(rid)));
  }
  return n;
}

/* count 회 뽑기의 회차별 비용 — 뽑을 때마다 누적 레벨이 1씩 오르므로 매회 다르다.
   실제로 뽑을 수 있는 횟수만큼만 계산해서, 표시 금액과 차감액이 어긋나지 않게 한다. */
function relicPullPlan(count) {
  const n = Math.min(Math.max(0, Math.floor(Number(count) || 0)), relicPullRemainingLv());
  const base = relicPullTotalCumLv();
  const costs = [];
  for (let i = 0; i < n; i++) costs.push(relicPullCostAt(base + i));
  return costs;
}

function relicPullNeed(count) {
  let sum = 0;
  for (const c of relicPullPlan(count)) sum += c;
  return sum;
}

function executeRelicPull(count) {
  if (!(count === 1 || count === 5)) return;
  if (!relicFirstSlotUnlocked()) { toast('🔒 STAGE 5 클리어 후 열려요'); return; }   /* 2026-12-28(4): 유물 1칸 해금 */
  const poolAtStart = relicPullPool().length;
  if (!poolAtStart) { toast('🏺 ' + relicPoolNote()); return; }
  if (state.chicken < relicPullNeed(count)) { toast('🍗 치킨이 부족해요'); return; }

  const pulls = [];
  let newCount = 0;
  let spent = 0;
  const plan = relicPullPlan(count);   /* 회차별 비용 — 표시 금액과 1🍗도 틀리지 않게 그대로 쓴다 */
  let planned = 0;
  for (const c of plan) planned += c;  /* 뽑기 전 표시 금액 (뽑은 뒤에는 누적 레벨이 올라 다시 못 구한다) */
  for (let i = 0; i < count; i++) {
    const pool = relicPullPool();
    if (!pool.length || i >= plan.length) break;
    const cost = plan[i];
    if (state.chicken - spent < cost) break;
    spent += cost;
    const id = drawRelicId(pool);
    const before = relicLv(id);
    let autoEquip = false;
    if (before < 1) {
      relic.levels[id] = 1;
      newCount += 1;
      if (equippedRelicIds().length < relicUnlockedSlots() && !isRelicEquipped(id)) {
        relic.equippedList = equippedRelicIds().concat([id]);
        autoEquip = true;
      }
    } else {
      relic.levels[id] = before + 1;
    }
    pulls.push({ id: id, before: before, after: relicLv(id), isNew: before < 1, autoEquip: autoEquip });
  }
  if (!pulls.length) { toast('🏺 ' + relicPoolNote()); return; }

  /* 실제로 뽑은 만큼만 치킨을 쓴다 — 5회 중 풀이 바닥나도 치킨 손실 없음 */
  state.chicken -= spent;

  lastRelicPulls = pulls;
  saveRelic();
  saveAll();
  /* 20261228-12: 유물 1단계 말풍선을 보던 중 뽑기 성공 → 다음 단계(장착, 자동 장착이면 추천 조합)로 */
  if (typeof relicCoachComplete === 'function') relicCoachComplete('pull');
  /* 뽑기 결과 줄은 내용이 같더라도 새 뽑기니까 다시 그려서 등장 연출을 살린다 */
  lastShopResultsHtml = null;
  lastGachaResultsHtml = null;

  const colors = [];
  for (const p of pulls) colors.push(RELIC_BY_ID[p.id].accent);
  colors.push('#ffffff');
  playTone(newCount > 0 ? 900 : 700, 0.14, 'triangle', 0.09);
  spawnParticles(colors, newCount > 0 ? 60 : 34);
  if (newCount > 0) flashScreen();

  keepScrollDuring(function () {
    renderAll();
    renderBoost();
    renderRelicModal();
  });
  const refund = planned - spent;
  toast('🎰 유물 ' + pulls.length + '회 뽑기 · ' +
    (newCount > 0 ? '새 유물 ' + newCount + '종!' : '보유 유물 강화!') +
    (refund > 0 ? ' · 미만렙 ' + poolAtStart + '종뿐이라 🍗' + refund + ' 절약' : ''));
}

/* ⬆️ 유물 등급 승급 — Lv.10 에서 등급 +1, 레벨은 Lv.1 로. 도감 누적 레벨은 그대로/상승. */
function upgradeRelicGrade(id) {
  const def = RELIC_BY_ID[id];
  if (!def) return;
  if (!relicCanPromote(id)) {
    toast(relicLv(id) < RELIC_MAX_LV
      ? 'Lv.' + RELIC_MAX_LV + ' 에서 승급할 수 있어요'
      : '이미 최고 등급이에요');
    return;
  }
  const nextG = relicGradeOf(id) + 1;
  const gdef = relicGradeDef(nextG);
  if ((state.chicken || 0) < gdef.cost) { toast('🍗 치킨이 부족해요 (승급 🍗' + gdef.cost + ')'); return; }

  const prevLv = relicLv(id);
  const prevGrade = relicGradeOf(id);
  const prevGradeName = relicGradeDef(prevGrade).name;
  const beforeVal = def.vals(RELIC_MAX_LV, prevGrade);   /* 일반 Lv.10 시점 효과 */
  state.chicken -= gdef.cost;
  relic.grades[id] = nextG;
  relic.levels[id] = 1 + Math.max(0, prevLv - RELIC_MAX_LV);   /* 10 초과 누적분은 그대로 이월 */
  const newLv = relic.levels[id];
  const afterVal = def.vals(relicEffLv(id), nextG);
  saveRelic();
  saveAll();
  lastShopResultsHtml = null;
  lastGachaResultsHtml = null;

  playTone(940, 0.16, 'triangle', 0.09);
  spawnParticles([gdef.color, '#ffffff', '#fbbf24'], 70);
  flashScreen();
  keepScrollDuring(function () {
    renderAll();
    renderRelicModal();
  });
  toast('⬆️ ' + def.name + ' ' + gdef.name + ' 승급! ' + prevGradeName + ' Lv.' + RELIC_MAX_LV + ' ' + beforeVal +
    ' → ' + gdef.name + ' Lv.' + Math.min(RELIC_MAX_LV, newLv) +
    (newLv > RELIC_MAX_LV ? '(+' + (newLv - RELIC_MAX_LV) + ')' : '') + ' ' + afterVal);
}

function relicAction(act, id) {
  const def = RELIC_BY_ID[id];
  if (!def || relicLv(id) < 1) return;

  if (act === 'promote') {
    upgradeRelicGrade(id);
    return;
  }

  if (act === 'equip' || act === 'unequip') {
    if (battleInProgress()) { toast('전투 중에는 유물을 바꿀 수 없어요'); return; }
  }

  if (act === 'equip') {
    const cur = equippedRelicIds();
    const maxS = relicUnlockedSlots();
    if (cur.indexOf(id) >= 0) return;
    if (cur.length >= maxS) {
      toast('🏺 슬롯 ' + maxS + '개가 모두 찼어요 — 상단 슬롯에서 하나를 해제해 주세요');
      return;
    }
    relic.equippedList = cur.concat([id]);
    saveRelic();
    playTone(640, 0.1, 'triangle', 0.07);
    toast(def.icon + ' ' + def.name + ' 장착 (' + relic.equippedList.length + '/' + maxS + ')');
  } else if (act === 'unequip') {
    const cur = equippedRelicIds().filter(function (x) { return x !== id; });
    relic.equippedList = cur;
    saveRelic();
    playTone(420, 0.1, 'triangle', 0.06);
    toast(def.icon + ' ' + def.name + ' 해제');
  } else {
    return;
  }

  keepScrollDuring(function () {
    renderAll();
    renderRelicModal();
  });
}

/* ================= 🏵️ 아티팩트 (유물 30종 전설 Lv.10 달성 후 해금) =================
   · 뽑기는 🎰 뽑기 탭에서만. 기본 비용 100,000🍗 · 빈 슬롯이 있으면 뽑는 즉시 그 슬롯에 자동 장착.
   · 5단계 등급 확률 32/26/20/14/8%(합 100) · 등급이 정해지면 효과 수치는 등급별 고정 정수표에서 바로 정해진다(2026-12-25).
   · 🔒 종류 고정 ON: 고른 슬롯의 효과 종류만 다시 뽑고 비용 ×2 → ×3 → ×4 … (뽑을 때마다 ×1 증가, 해제 시 초기화).
   · 🔓 2번째 슬롯(2026-12-22): 🍗1,000,000으로 영구 해금 · 환생해도 유지 · 같은 효과는 두 슬롯에 중복 장착 불가. */

/* 해금 여부 — 모든 유물이 전설 Lv.10 이거나, 이미 아티팩트를 뽑은 적이 있으면 유지 */
function artifactUnlocked() {
  if (artifact.pulls > 0 || artifact.current || artifact.equipped2 || artifact.slot2Unlocked) return true;
  return relicAllMaxed();
}

/* 효과 id가 어느 슬롯에 장착돼 있는지 — 중복 효과가 없으므로 최대 1개만 찾는다 */
function artifactEquippedSlotOf(id) {
  if (artifact.current && artifact.current.id === id) return { slot: 1, entry: artifact.current };
  if (artifact.equipped2 && artifact.equipped2.id === id) return { slot: 2, entry: artifact.equipped2 };
  return null;
}

function artifactEquippedIds() {
  const ids = [];
  if (artifact.current) ids.push(artifact.current.id);
  if (artifact.equipped2) ids.push(artifact.equipped2.id);
  return ids;
}

/* 지금 바로 새 결과를 받을 빈 슬롯 번호 — 없으면 0 */
function artifactHasEmptySlot() {
  if (!artifact.current) return 1;
  if (artifact.slot2Unlocked && !artifact.equipped2) return 2;
  return 0;
}

function artifactSlotEntry(slot) {
  return slot === 2 ? artifact.equipped2 : artifact.current;
}

/* 🔛 슬롯 활성 여부 — 기본 활성. 꺼진 슬롯은 슬롯 데이터를 그대로 둔 채 효과 계산에서만 빠진다 */
function artifactSlotEnabled(slot) {
  return slot === 2 ? !artifact.disabled[1] : !artifact.disabled[0];
}

/* 장착 + 활성 상태인 슬롯만 돌려준다 — 실제 효과 계산(10종 헬퍼)은 모두 이 함수를 쓴다 */
function artifactActiveSlotOf(id) {
  const eq = artifactEquippedSlotOf(id);
  if (!eq || !artifactSlotEnabled(eq.slot)) return null;
  return eq;
}

/* 슬롯 활성/비활성 토글 — 아티팩트 데이터는 지우지 않고 boolean 플래그만 바꾼다 */
function toggleArtifactSlotActive(slot) {
  if (slot !== 1 && slot !== 2) return false;
  if (!artifactSlotEntry(slot)) return false;
  const idx = slot === 2 ? 1 : 0;
  artifact.disabled[idx] = !artifact.disabled[idx];
  saveArtifact();
  saveAll();
  return artifactSlotEnabled(slot);
}

/* 🔒 종류 고정 대상 슬롯 — 두 슬롯이 모두 차 있을 때만 2번을 고를 수 있고, 빈 슬롯은 대상이 되지 않는다 */
function artifactLockTargetSlot() {
  if (artifact.lockSlot === 2 && artifact.equipped2) return 2;
  if (artifact.current) return 1;
  if (artifact.equipped2) return 2;
  return 1;
}

function artifactLockTargetEntry() {
  return artifactSlotEntry(artifactLockTargetSlot());
}

function setArtifactLockSlot(slot) {
  if (slot !== 1 && slot !== 2) return false;
  if (artifact.pending) { toast('먼저 뽑기 결과를 선택해 주세요'); return false; }
  if (artifact.locked) { toast('고정을 끈 뒤에 고정할 슬롯을 바꿀 수 있어요'); return false; }
  if (!artifactSlotEntry(slot)) return false;
  artifact.lockSlot = slot;
  saveArtifact();
  return true;
}

function artifactTierDef(tier) {
  const n = Math.floor(Number(tier));
  return ARTIFACT_TIERS[(isFinite(n) && n >= 1 ? Math.min(ARTIFACT_TIER_MAX, n) : 1) - 1];
}

/* 등급 배지 — 유물 등급 배지(rgrade rg1~rg5)와 같은 매트 블랙 톤을 그대로 쓴다 */
function artifactTierBadge(tier) {
  const d = artifactTierDef(tier);
  return '<span class="rgrade rg' + d.tier + '">' + d.name + '</span>';
}

/* % 표기: 소수가 필요할 때만 소수 한 자리 (12% · 12.5%) */
function artifactPctText(v) {
  const n = Math.round((Number(v) || 0) * 10) / 10;
  return (n % 1 === 0 ? n.toFixed(0) : n.toFixed(1));
}

/* 효과 수치 표기 — 퍼센트 고정 정수. 할인 효과(💸 스탯 강화·🎟️ 카드 뽑기)는 '-10%', 나머지는 '+10%' */
function artifactValText(id, val) {
  const v = Number(val) || 0;
  const isDiscount = (id === 'stat_disc' || id === 'gacha_disc');
  return (isDiscount ? '-' : '+') + artifactPctText(v) + '%';
}

/* 효과 설명 한 줄 — 뽑기 카드·상세 모달·내 스펙이 모두 같은 문구를 쓴다 */
function artifactEffectText(id, val) {
  const eff = ARTIFACT_BY_ID[id];
  const v = Number(val) || 0;
  if (!eff) return '';
  const p = artifactPctText(v);
  if (id === 'prestige_coin') return '환생할 때 ' + p + '% 확률로 💫 코인 +1 추가 획득';
  if (id === 'tier_up') return '카드 뽑기 시 ' + p + '% 확률로 +1 티어 승급 (기계 최고 티어까지)';
  if (id === 'dup_star') return '중복 카드가 나올 때 ' + p + '% 확률로 별 2개(★+2)';
  if (id === 'dsp_double') return '파견 수령 시 ' + p + '% 확률로 치킨 2배';
  if (id === 'stat_disc') return '스탯 강화 비용 -' + p + '%';
  if (id === 'slot_free') return '슬롯 정산 시 ' + p + '% 확률로 배팅금 100% 환급';
  if (id === 'offline_bonus') return '방치 보상 수령량 +' + p + '% (최대 24시간)';
  if (id === 'slot_payout') return '슬롯 당첨금 +' + p + '%';
  if (id === 'gacha_disc') return '카드 뽑기 비용 -' + p + '%';
  if (id === 'dsp_instant') return '파견 수령 시 ' + p + '% 확률로 1주기 즉시 완료 (1회분 치킨 추가)';
  return eff.name;
}

/* 🔒 종류 고정 — 1회 이상 뽑은 뒤에만 켤 수 있다. 해제하면 배수도 초기화(다음 ×2) */
function artifactLockMult() {
  return artifact.locked ? (2 + Math.max(0, Math.floor(artifact.lockPulls || 0))) : 1;
}

function artifactCost() {
  return ARTIFACT_BASE_COST * artifactLockMult();
}

/* 🔓 2번째 슬롯 열기 — 🍗1,000,000 · 영구(환생해도 유지) · 한 번만 결제 */
function artifactUnlockSlot2() {
  if (!artifactUnlocked()) return false;
  if (artifact.slot2Unlocked) return false;
  if ((state.chicken || 0) < ARTIFACT_SLOT2_COST) {
    toast('🍗 치킨이 부족해요 (2번째 슬롯 🍗' + fmtChicken(ARTIFACT_SLOT2_COST) + ')');
    return false;
  }
  state.chicken -= ARTIFACT_SLOT2_COST;
  artifact.slot2Unlocked = true;
  artifact.equipped2 = null;
  saveArtifact();
  saveAll();
  playTone(988, 0.24, 'triangle', 0.12);
  spawnParticles(['#d8b06a', '#fcd34d', '#ffffff'], 70);
  flashScreen();
  toast('🔓 아티팩트 2번째 슬롯 열림! 이제 2개까지 장착할 수 있어요 (같은 효과는 중복 불가)');
  return true;
}

function toggleArtifactLock() {
  if ((artifact.pulls || 0) <= 0) { toast('아티팩트를 한 번 이상 뽑은 뒤에 고정할 수 있어요'); return false; }
  if (artifact.pending) { toast('먼저 뽑기 결과를 선택해 주세요'); return false; }
  if (artifact.locked) {
    artifact.locked = false;
    artifact.lockPulls = 0;       /* 고정 해제 → 비용 100,000🍗 로 초기화 */
  } else {
    if (!artifactLockTargetEntry()) { toast('고정할 아티팩트가 없어요'); return false; }
    artifact.locked = true;
    artifact.lockPulls = 0;       /* 고정 ON 첫 회차는 ×2 */
  }
  saveArtifact();
  return artifact.locked;
}

/* 5단계 등급 추첨 (32 / 26 / 20 / 14 / 8 % · 합 100) */
function rollArtifactTier() {
  let total = 0;
  for (const t of ARTIFACT_TIERS) total += t.rate;
  let r = Math.random() * total;
  for (const t of ARTIFACT_TIERS) {
    r -= t.rate;
    if (r <= 0) return t;
  }
  return ARTIFACT_TIERS[ARTIFACT_TIERS.length - 1];
}

/* 등급이 정해지면 효과 수치는 등급별 고정 정수표에서 바로 나온다 (2026-12-25 · 랜덤 구간 롤 폐지)
   예: prestige_coin 3등급 → 30 · tier_up 5등급 → 5 · slot_free 2등급 → 4 */
function rollArtifactValue(effect, tierDef) {
  if (!effect) return 0;
  const tier = (tierDef && tierDef.tier) ? tierDef.tier : 1;
  return artifactFixedValue(effect.id, tier);
}

/* 이번 뽑기가 확인창(경고)을 거쳐야 하는지 — 빈 슬롯에 자동 장착되는 경우에만 확인 없이 바로 뽑는다.
   · 슬롯이 다 차 있으면(1슬롯만 해금 포함) 비교 선택이 필요 → 확인창
   · 빈 슬롯이 있어도 종류 고정 ON이면 기존 슬롯과 같은 종류가 나와 중복 장착이 될 수 있어 → 확인창 */
function artifactPullNeedsConfirm() {
  if (!artifact.current && !artifact.equipped2) return false;
  if (artifactHasEmptySlot() && !artifact.locked) return false;
  return true;
}

/* 아티팩트 1회 뽑기 — 치킨을 차감하고 결과를 뽑는다.
   · 빈 슬롯이 있고 다른 슬롯에 같은 효과가 없으면 그 빈 슬롯에 바로 장착·저장한다.
   · 슬롯이 다 찼으면(또는 고정으로 같은 효과가 나오면) 새 결과를 pending 에 담아 두고, 화면(ui.js)이
     결과창에서 '교체하기' / '유지하기'를 고르게 한다. 결과창에는 처음 선택한 슬롯(targetSlot · 고정 중이면
     고정한 슬롯)만 보여 주도록 그 슬롯을 pendingSlot 에 담아 저장한다. 선택 전에 닫거나
     새로고침해도 기존 슬롯은 그대로이고, pending 은 다음 로드에서 다시 물어본다.
   · 🔁 중복 효과 불가 — 고정 OFF로 뽑을 때는 이미 장착된 효과 id를 추첨 풀에서 아예 뺀다. */
function executeArtifactPull(targetSlot) {
  if (!artifactUnlocked()) return false;
  if (artifact.pending) { toast('먼저 뽑기 결과를 선택해 주세요'); return false; }
  const cost = artifactCost();
  if ((state.chicken || 0) < cost) { toast('🍗 치킨이 부족해요 (아티팩트 🍗' + fmtChicken(cost) + ')'); return false; }

  /* 20261228-16: 아티팩트 말풍선 완료 — 상태를 갱신하기 전에 호출해야 뽑기 기록이 없는 신규 유저와
     이미 뽑은 기록이 있는 기존 유저를 구분할 수 있다(기존 유저는 키를 만들지 않는다). */
  if (typeof artifactCoachComplete === 'function') artifactCoachComplete('pull');

  const wasLocked = !!artifact.locked;
  const targetEntry = wasLocked ? artifactLockTargetEntry() : null;
  let effect = null;
  if (targetEntry && ARTIFACT_BY_ID[targetEntry.id]) {
    effect = ARTIFACT_BY_ID[targetEntry.id];       /* 🔒 고정: 선택한 슬롯의 효과 종류만 */
  } else {
    const equippedIds = artifactEquippedIds();
    const pool = ARTIFACT_EFFECTS.filter(function (e) { return equippedIds.indexOf(e.id) < 0; });
    const src = pool.length ? pool : ARTIFACT_EFFECTS;
    effect = src[Math.floor(Math.random() * src.length)];   /* 🔁 이미 장착된 효과는 제외 */
  }
  const tierDef = rollArtifactTier();
  const val = rollArtifactValue(effect, tierDef);
  const rolled = { id: effect.id, tier: tierDef.tier, val: val, pulledAt: Date.now() };

  state.chicken -= cost;
  artifact.pulls = (artifact.pulls || 0) + 1;
  artifact.bestTier = Math.max(artifact.bestTier || 0, tierDef.tier);
  artifact.seenUnlock = true;          /* 뽑았다면 해금 안내는 이미 본 것으로 */
  if (wasLocked) artifact.lockPulls = (artifact.lockPulls || 0) + 1;
  else artifact.lockPulls = 0;

  playTone(tierDef.tier >= 4 ? 988 : 760, 0.18, 'triangle', 0.1);
  spawnParticles(tierDef.tier >= 4 ? ['#fbbf24', '#fb7185', '#ffffff', '#d8b06a'] : ['#d8b06a', '#a1a1aa', '#ffffff'], tierDef.tier >= 4 ? 80 : 40);
  if (tierDef.tier >= 4) flashScreen();

  const emptySlot = artifactHasEmptySlot();
  const dupeEquipped = artifactEquippedIds().indexOf(rolled.id) >= 0;
  if (emptySlot && !dupeEquipped) {
    /* 빈 슬롯 자동 장착 — 2슬롯 해금 직후 첫 2번째 뽑기, 또는 아예 첫 뽑기
       새 아티팩트가 들어가는 슬롯은 항상 활성으로 시작한다 (이전에 꺼 둔 슬롯이어도 켜짐) */
    const wasDisabled = !!artifact.disabled[emptySlot - 1];
    artifact.disabled[emptySlot - 1] = false;
    if (emptySlot === 1) artifact.current = rolled; else artifact.equipped2 = rolled;
    artifact.pendingSlot = 0;
    saveArtifact();
    saveAll();
    lastArtifactPull = { id: rolled.id, tier: rolled.tier, val: rolled.val, prev: null, cost: cost, pending: false, slot: emptySlot };
    keepScrollDuring(function () {
      renderAll();
      if (typeof renderArtifactModal === 'function') renderArtifactModal();
    });
    toast('🏵️ 아티팩트 · ' + effect.icon + ' ' + effect.name + ' ' + artifactTierDef(tierDef.tier).name +
      ' ' + artifactValText(effect.id, val) + ' → ' + emptySlot + '번 슬롯 장착!' +
      (wasDisabled ? ' · 활성으로 전환' : '') +
      (wasLocked ? ' · 🔒 다음 🍗' + fmtChicken(artifactCost()) : ''));
    return true;
  }

  /* 슬롯이 다 찼거나(또는 고정으로 기존과 같은 효과) → 선택 대기.
     결과창에 보여 줄 슬롯 = 고정 중이면 고정한 슬롯, 아니면 이번에 교체 뽑기를 누른 슬롯(없으면 기본 대상 슬롯) */
  const requestedSlot = (targetSlot === 2 && artifact.equipped2) ? 2 : ((targetSlot === 1 && artifact.current) ? 1 : 0);
  const intentSlot = wasLocked ? artifactLockTargetSlot() : (requestedSlot || artifactLockTargetSlot());
  artifact.pending = rolled;
  artifact.pendingSlot = intentSlot;
  saveArtifact();
  saveAll();
  const prev = artifact.current ? clone(artifact.current) : null;
  const prev2 = artifact.equipped2 ? clone(artifact.equipped2) : null;
  lastArtifactPull = { id: rolled.id, tier: rolled.tier, val: rolled.val, prev: prev, prev2: prev2, cost: cost, pending: true };
  keepScrollDuring(function () {
    renderAll();
    if (typeof showArtifactChoiceModal === 'function') showArtifactChoiceModal();
    if (typeof renderArtifactModal === 'function') renderArtifactModal();
  });
  return true;
}

/* 재뽑기 결과 선택 — choice: 'slot1'(1번 슬롯 교체하기) / 'slot2'(2번 슬롯 교체하기) / 'keep'(유지하기).
   예전 호출 호환: true = 1번 교체, false = 유지.
   같은 effectId가 두 슬롯에 동시에 장착되는 선택은 거부한다 (중복 효과 불가).
   비용·뽑기 횟수·최고 등급·고정 배수는 뽑기 시점에 이미 반영돼 있고 여기서는 되돌리지 않는다. */
function resolveArtifactChoice(choice) {
  if (!artifact.pending) return false;
  if (choice === true) choice = 'slot1';
  if (choice === false || choice == null) choice = 'keep';
  const pend = artifact.pending;
  /* 새 아티팩트가 들어가는 슬롯은 꺼져 있었어도 항상 활성으로 초기화한다 (20261227-2) */
  if (choice === 'slot1') {
    if (artifact.equipped2 && artifact.equipped2.id === pend.id) return false;
    artifact.current = pend;
    artifact.disabled[0] = false;
  } else if (choice === 'slot2') {
    if (!artifact.slot2Unlocked) return false;
    if (artifact.current && artifact.current.id === pend.id) return false;
    artifact.equipped2 = pend;
    artifact.disabled[1] = false;
  } else if (choice !== 'keep') {
    return false;
  }
  artifact.pending = null;
  artifact.pendingSlot = 0;
  saveArtifact();
  saveAll();
  return true;
}

/* ---------- 🏵️ 아티팩트 효과 — 실제 게임 계산과 표시가 같은 헬퍼를 쓴다 (1·2번 슬롯 모두 적용) ---------- */

/* 🎯 뽑기 천장 — 카드 뽑기 천장 판정(engine)과 표시(ui)가 모두 machinePityMax()를 쓴다.
   2026-12-25(4) 아티팩트 효과 개편 후에는 기계의 기본 천장값 그대로다. */
function machinePityMax(machineKey) {
  const m = MACHINES[machineKey] || MACHINES.rookie;
  return (typeof m.pityMax === 'number') ? m.pityMax : 50;
}

/* 🎲 중복 카드 ★+2 확률 (0~1) */
function artifactDupStarChance() {
  const eq = artifactActiveSlotOf('dup_star');
  if (!eq) return 0;
  return Math.max(0, Math.min(1, (Number(eq.entry.val) || 0) / 100));
}

/* 🐔 파견 치킨 2배 확률 (0~1) */
function artifactDspDoubleChance() {
  const eq = artifactActiveSlotOf('dsp_double');
  if (!eq) return 0;
  return Math.max(0, Math.min(1, (Number(eq.entry.val) || 0) / 100));
}

/* 💸 스탯 강화 비용 할인 배율 (1 − val/100) */
function artifactStatCostMult() {
  const eq = artifactActiveSlotOf('stat_disc');
  if (!eq) return 1;
  const pct = Math.max(0, Math.min(90, Number(eq.entry.val) || 0));
  return 1 - pct / 100;
}

/* 🆓 슬롯 무료 스핀 확률 (0~1) */
function artifactSlotFreeChance() {
  const eq = artifactActiveSlotOf('slot_free');
  if (!eq) return 0;
  return Math.max(0, Math.min(1, (Number(eq.entry.val) || 0) / 100));
}

/* 💫 환생 코인 추가 확률 (0~1) — 장착·활성일 때만 */
function artifactPrestigeCoinChance() {
  const eq = artifactActiveSlotOf('prestige_coin');
  if (!eq) return 0;
  return Math.max(0, Math.min(1, (Number(eq.entry.val) || 0) / 100));
}

/* ⬆️ 카드 티어 업그레이드 확률 (0~1) — 카드 뽑기 때 그 확률로 +1 티어 승급 */
function artifactTierUpChance() {
  const eq = artifactActiveSlotOf('tier_up');
  if (!eq) return 0;
  return Math.max(0, Math.min(1, (Number(eq.entry.val) || 0) / 100));
}

/* 🍔 방치 보상 보너스 배율 (1 + val/100) */
function artifactOfflineMult() {
  const eq = artifactActiveSlotOf('offline_bonus');
  if (!eq) return 1;
  const pct = Math.max(0, Math.min(90, Number(eq.entry.val) || 0));
  return 1 + pct / 100;
}

/* 🎰 슬롯 당첨금 보너스 배율 (1 + val/100) */
function artifactSlotPayoutMult() {
  const eq = artifactActiveSlotOf('slot_payout');
  if (!eq) return 1;
  const pct = Math.max(0, Math.min(90, Number(eq.entry.val) || 0));
  return 1 + pct / 100;
}

/* 🎟️ 카드 뽑기 비용 할인 배율 (1 − val/100) */
function artifactGachaCostMult() {
  const eq = artifactActiveSlotOf('gacha_disc');
  if (!eq) return 1;
  const pct = Math.max(0, Math.min(90, Number(eq.entry.val) || 0));
  return 1 - pct / 100;
}

/* ⚡ 파견 즉시 완료 확률 (0~1) */
function artifactDspInstantChance() {
  const eq = artifactActiveSlotOf('dsp_instant');
  if (!eq) return 0;
  return Math.max(0, Math.min(1, (Number(eq.entry.val) || 0) / 100));
}

/* 🏵️ '환생 코인 추가' — 새로 환생한 회차마다 각각 그 확률(pct%)로 💫 1개를 추가로 받는다.
   2026-12-25 확률 지급: +30% → 환생할 때마다 30% 확률로 +1 (기본 1 + 당첨 1 = 총 2).
   · 회차가 여럿이면(add > 1) 각 회차를 독립적으로 추첨해 당첨 횟수를 정수로 돌려준다. */
function artifactPrestigeCoinBonus(n) {
  const cnt = Math.max(0, Math.floor(Number(n) || 0));
  if (cnt <= 0) return 0;
  const chance = artifactPrestigeCoinChance();
  if (chance <= 0) return 0;
  let won = 0;
  for (let i = 0; i < cnt; i++) {
    if (Math.random() < chance) won += 1;
  }
  return won;
}

/* 다음 환생 1회에서 받을 코인 미리보기 (확인창 표시용 · 상태를 바꾸지 않는다 · 추첨하지 않는다)
   · chance 0이면 확정 +1, 0보다 크면 기본 1 + 그 확률로 +1(최대 2) */
function prestigeCoinNextGain() {
  const chance = artifactPrestigeCoinChance();
  return {
    base: 1,
    chance: chance,
    pct: Math.round(chance * 1000) / 10,
    bonus: chance > 0 ? 1 : 0,
    min: 1,
    max: chance > 0 ? 2 : 1
  };
}

/* ================= 🗺️ 파견 — 주기 · 보상 · 배치 ================= */

/* 1회 파견 보상 — 2026-12-11 열린 슬롯 수·스테이지 보상 비례 보정 (STAGE 4~50 전 구간 2시간 ≈ 1스테이지의 90~110%) */
function dspChicken(stage) {
  const s = Math.max(1, Math.floor(stage || 1));
  const M = Math.max(1, Math.floor((pve && pve.maxCleared) || 1));
  const ns = Math.max(1, dspUnlocked());
  let wSum = 0;
  for (let i = 0; i < ns; i++) wSum += stageFirstReward(Math.max(1, M - i));
  const red = M < 7 ? 0.08 : (M < 12 ? 0.14 : (M < 20 ? 0.20 : 0.24));
  const cyc2h = 7200 / (DSP_BASE_SEC * (1 - red));
  const targetOnce = stageFirstReward(M) / cyc2h;
  return Math.max(1, Math.round(targetOnce * stageFirstReward(s) / Math.max(1, wSum)));
}

/* 기본 주기 — 전 슬롯 30분(1,800초) 통일, 카드 등급·★ 단축률만 차감 적용 */
function dspBaseSec() { return DSP_BASE_SEC; }

/* 카드 단축률: 등급 + 강화(★) — 최대 34% (등급 10 × 2.5% + ★ 최대 30 × 0.3%) */
function dspReducePct(item) {
  const lv = item ? (owned[item.id] || 0) : 0;
  return Math.min(0.45, item.rank * 0.025 + Math.min(30, lv) * 0.003);
}

/* 실제 파견 주기 = 기본 30분 × (1 − 카드 단축률) × (1 − 🍖 파견 특성)
   🛒 환생 상점 '🍖 파견 시간 단축'은 기존 주기에 그대로 곱한다 (Lv당 -1%, 최대 -10%). */
function dspIntervalSec(stage, item) {
  const r = item ? dspReducePct(item) : 0;
  return Math.max(DSP_MIN_SEC, Math.round(dspBaseSec(stage) * (1 - r) * pshopDispatchMult()));
}

function dspItem(id) {
  return ITEMS.find(function (x) { return x.id === id; }) || null;
}

function saveDispatch() {
  try { localStorage.setItem(DSP_KEY, JSON.stringify({ slots: dispatch.slots })); return true; } catch (e) { notifySaveFailure(); return false; }
}

/* 클리어한 스테이지 수로 열리는 슬롯 수 (1·3·7·12·14) */
function dspUnlocked() {
  const done = achClearedStages();
  let n = 0;
  for (const t of DSP_UNLOCK) { if (done >= t) n++; }
  return n;
}

/* 카드 단축률 높은 순 (같으면 등급 → 강화) */
function dspCardRank(a, b) {
  if (b.red !== a.red) return b.red - a.red;
  if (b.item.rank !== a.item.rank) return b.item.rank - a.item.rank;
  return b.lv - a.lv;
}

/* 슬롯 1개의 누적 상태 */
function dspPending(slot, now) {
  if (!slot || !slot.stage || !slot.cardId) return null;
  const item = dspItem(slot.cardId);
  if (!item || (owned[item.id] || 0) <= 0) return null;
  const iv = dspIntervalSec(slot.stage, item) * 1000;
  const at = slot.collectedAt || (now || Date.now());
  const el = Math.max(0, (now || Date.now()) - at);
  const count = Math.floor(el / iv);
  const elapsed = el % iv;
  const amount = dspChicken(slot.stage);
  const banked = Math.max(0, Math.floor(slot.banked || 0));
  return {
    item: item,
    intervalMs: iv,
    count: count,
    amount: amount,
    banked: banked,
    chicken: banked + count * amount,
    full: false,                       /* 상한 없음 */
    elapsedMs: elapsed,                /* 다음 1회분 진행 경과 */
    remainMs: iv - elapsed,
    progress: elapsed / iv
  };
}

/* 수령 — 상한 없이 누적분 전액 지급 · collectedAt 을 잔여 진행 시간 기준으로 갱신
   🏵️ '파견 치킨 2배 확률' 이 있으면 수령할 때마다 해당 확률로 치킨을 2배로 준다.
   🏵️ '파견 즉시 완료' 이 있으면 수령할 때마다 해당 확률로 1주기를 기다림 없이 바로 더 받는다(1회분 추가).
   info 를 넘기면 { doubled: 횟수, bonus: 2배로 더 받은 양, instant: 횟수, instantBonus: 즉시 완료로 더 받은 양 } 을 채워 준다 (토스트 안내용).
   · 두 확률 모두 실제로 쌓인 치킨을 수령할 때만 1번씩 추첨한다 — 카드·스테이지 교체 로는 추첨하지 않으므로 반복 교체로 파밍할 수 없다. */
function dspClaimAt(i, now, info) {
  const slot = dispatch.slots[i];
  if (!slot) return 0;
  const t = now || Date.now();
  const p = dspPending(slot, t);
  if (!p || p.chicken <= 0) return 0;
  const base = p.chicken;
  const doubleChance = artifactDspDoubleChance();
  const doubled = doubleChance > 0 && Math.random() < doubleChance;
  const instantChance = artifactDspInstantChance();
  const instant = instantChance > 0 && Math.random() < instantChance;
  const extra = instant ? p.amount : 0;
  const gain = (doubled ? base * 2 : base) + extra;
  state.chicken += gain;
  if (info) {
    if (doubled) {
      info.doubled = (info.doubled || 0) + 1;
      info.bonus = (info.bonus || 0) + base;
    }
    if (instant) {
      info.instant = (info.instant || 0) + 1;
      info.instantBonus = (info.instantBonus || 0) + extra;
    }
  }
  slot.banked = 0;
  slot.collectedAt = t - p.elapsedMs;
  return gain;
}

/* 편성 교체 시 자동 수령 대신 미수령 치킨을 슬롯 보관분(banked)으로 이월 */
function dspBankAt(i, now) {
  const slot = dispatch.slots[i];
  if (!slot) return 0;
  const t = now || Date.now();
  const p = dspPending(slot, t);
  if (!p) return 0;
  slot.banked = p.chicken;
  slot.collectedAt = t - p.elapsedMs;
  return p.chicken;
}

/* 20261228-1: 모든 파견 슬롯의 미수령분을 '지금 단가'로 banked 에 고정한다.
   dspChicken() 단가는 최고 스테이지·클리어 목록·슬롯 해금 수에 따라 달라지므로,
   스테이지 클리어로 그 값들이 바뀌기 '전에' 불러 누적분이 재평가로 줄지 않게 한다. */
function dspBankAll(now) {
  const t = now || Date.now();
  let changed = false;
  let total = 0;
  for (let i = 0; i < DSP_MAX_SLOTS; i++) {
    const p = dspPending(dispatch.slots[i], t);
    if (!p || !(p.chicken > 0)) continue;
    dispatch.slots[i].banked = p.chicken;
    dispatch.slots[i].collectedAt = t - p.elapsedMs;
    total += p.chicken;
    changed = true;
  }
  if (changed) saveDispatch();
  return total;
}

/* 🏵️ '파견 즉시 완료' — 2026-12-27(2)부터는 파견을 보낼 때가 아니라 '수령할 때' dspClaimAt 안에서
   확률을 추첨한다(1주기 추가 지급). 예전처럼 배치·카드 교체·스테이지 교체 시점에 collectedAt 을
   당겨 재추첨하는 함수는 없다 — 카드 왕복 교체로 무한 파밍하던 경로를 없앴다. */
function dspClaimSlot(i) {
  const info = {};
  const got = dspClaimAt(i, undefined, info);
  if (!got) { toast('아직 받을 치킨이 없어요'); return; }
  saveDispatch();
  saveAll();
  playTone(820, 0.12, 'triangle', 0.08);
  spawnParticles(['#d8b06a', '#c98a5a', '#ffffff'], 26);
  toast('🍗 파견 수령 +' + fmtChickenShort(got) + (info.doubled ? ' · 🐔 2배! +' + fmtChickenShort(info.bonus) : '') +
    (info.instant ? ' · ⚡ 즉시 완료 +1주기 +' + fmtChickenShort(info.instantBonus) + '🍗' : ''));
  renderAll();
}

function dspClaimAll() {
  const now = Date.now();
  let total = 0;
  let slots = 0;
  const info = {};
  for (let i = 0; i < DSP_MAX_SLOTS; i++) {
    const got = dspClaimAt(i, now, info);
    if (got > 0) { total += got; slots += 1; }
  }
  if (!slots) { toast('아직 받을 치킨이 없어요'); return; }
  saveDispatch();
  saveAll();
  playTone(880, 0.16, 'triangle', 0.1);
  flashScreen();
  spawnParticles(['#d8b06a', '#c98a5a', '#ffffff'], 60);
  toast('🍗 파견 ' + slots + '슬롯 수령 · +' + fmtChickenShort(total) +
    (info.doubled ? ' · 🐔 2배 ' + info.doubled + '회!' : '') +
    (info.instant ? ' · ⚡ 즉시 완료 ' + info.instant + '회!' : ''));
  renderAll();
}

/* 편성을 바꾸기 전에 미수령분을 먼저 받아 손실이 없게 한다 */
function dspFlush(i, info) {
  return dspClaimAt(i, Date.now(), info);
}

function dspSetStage(i, stage) {
  const slot = dispatch.slots[i];
  const maxOk = Math.floor(pve.maxCleared || 0);
  const st = Math.floor(Number(stage));
  if (!slot || !isFinite(st) || st < 1 || st > maxOk) return;
  const now = Date.now();
  /* 스테이지를 바꿔도 수동 수령 전까지 치킨은 자동 지급하지 않고 미수령분과 진행 시간을 그대로 이어받는다 */
  const prev = dspPending(slot, now);
  const prevElapsed = prev ? prev.elapsedMs : 0;
  const kept = dspBankAt(i, now);
  slot.stage = st;
  slot.collectedAt = slot.cardId ? (now - prevElapsed) : 0;
  saveDispatch();
  saveAll();
  renderAll();
  toast('STAGE ' + st + ' 파견' + (kept > 0 ? ' · 미수령 +' + fmtChickenShort(kept) + '🍗 유지' : ''));
}

function dspSetCard(i, cardId) {
  const slot = dispatch.slots[i];
  const item = dspItem(cardId);
  if (!slot || !item || (owned[item.id] || 0) <= 0) return;
  const now = Date.now();
  /* 카드를 바꿔도 수동 수령 전까지 치킨은 자동 지급하지 않고 미수령분과 진행 시간을 그대로 이어받는다 */
  const targetPending = dspPending(slot, now);
  const targetElapsed = (targetPending && targetPending.elapsedMs) || 0;
  let movedElapsed = 0;
  let kept = dspBankAt(i, now);
  /* 같은 카드는 한 슬롯에만 배치 */
  for (let j = 0; j < DSP_MAX_SLOTS; j++) {
    if (j === i) continue;
    const other = dispatch.slots[j];
    if (other.cardId === cardId) {
      const op = dspPending(other, now);
      if (op) {
        movedElapsed = op.elapsedMs;
        kept += op.chicken;
      }
      other.stage = null;
      other.cardId = null;
      other.collectedAt = 0;
      other.banked = 0;
    }
  }
  /* 20261228-1: 옮겨 온 카드의 부분 진행과 원래 슬롯의 부분 진행 중 큰 쪽을 이어받는다 (최대 1주기) */
  const nextStage = slot.stage || Math.max(1, Math.floor(pve.maxCleared || 1));
  const nextIv = dspIntervalSec(nextStage, item) * 1000;
  const keepElapsed = Math.min(Math.max(targetElapsed, movedElapsed), Math.max(0, nextIv - 1));
  /* 카드·스테이지 교체로는 ⚡ 즉시 완료 추첨을 하지 않는다 (2026-12-27(2) — 무한 파밍 차단, 수령 시 추첨) */
  slot.cardId = cardId;
  slot.banked = kept;
  if (!slot.stage) slot.stage = Math.max(1, Math.floor(pve.maxCleared || 1));
  slot.collectedAt = now - keepElapsed;   /* 이어받은 진행 시간만큼 뒤로 당겨 둔다 (없으면 지금부터 시작) */
  /* 20261228-9: 사용자가 파견 슬롯에 카드를 직접 배치 완료하면 파견 자동 배치 말풍선 튜토리얼 완료 */
  if (typeof dspCoachComplete === 'function') dspCoachComplete('place');
  saveDispatch();
  saveAll();
  renderAll();
  toast(item.icon + ' ' + item.name + ' 파견' + (kept > 0 ? ' · 미수령 +' + fmtChickenShort(kept) + '🍗 유지' : ''));
}

function dspClearSlot(i) {
  const slot = dispatch.slots[i];
  if (!slot) return;
  const info = {};
  const got = dspFlush(i, info);
  slot.stage = null;
  slot.cardId = null;
  slot.collectedAt = 0;
  slot.banked = 0;
  saveDispatch();
  saveAll();
  renderAll();
  renderDspPicker();
  toast('슬롯을 비웠어요' + (got > 0 ? ' · 미수령 +' + fmtChickenShort(got) + '🍗' + (info.doubled ? ' · 🐔 2배!' : '') + (info.instant ? ' · ⚡ 즉시 완료!' : '') : ''));
}

/* ✨ 자동 배치: 가장 높은 클리어 스테이지부터, 단축률(등급+강화)이 가장 높은 카드부터 */
function dspAutoPlace(isAuto) {
  const n = dspUnlocked();
  if (n < 1) { if (!isAuto) toast('STAGE 1 클리어 후 파견이 열려요'); return; }
  const pool = [];
  for (const it of ITEMS) {
    const lv = owned[it.id] || 0;
    if (lv > 0) pool.push({ item: it, lv: lv, red: dspReducePct(it) });
  }
  if (!pool.length) { if (!isAuto) toast('보유한 카드가 없어요. 먼저 뽑아 보세요!'); return; }
  pool.sort(dspCardRank);

  const maxOk = Math.max(1, Math.floor(pve.maxCleared || 1));
  if (isAuto) {
    let changed = false;
    for (let i = 0; i < DSP_MAX_SLOTS; i++) {
      const slot = dispatch.slots[i];
      const paired = (i < n && pool[i]) ? pool[i] : null;
      const stage = paired ? Math.max(1, maxOk - i) : null;
      const cardId = paired ? paired.item.id : null;
      if (slot.stage !== stage || slot.cardId !== cardId) { changed = true; break; }
    }
    if (!changed) return;
  }

  const now = Date.now();
  /* 편성을 바꿔도 수동 수령 전까지 자동 지급하지 않고 미수령분(banked)과 진행 시간을 보관한다 */
  const prevElapsed = [];
  for (let i = 0; i < DSP_MAX_SLOTS; i++) {
    const p = dspPending(dispatch.slots[i], now);
    prevElapsed[i] = p ? p.elapsedMs : 0;
  }

  let got = 0;
  const claimInfo = {};
  for (let i = 0; i < DSP_MAX_SLOTS; i++) {
    const slot = dispatch.slots[i];
    const paired = (i < n && pool[i]) ? pool[i] : null;
    const stage = paired ? Math.max(1, maxOk - i) : null;
    const cardId = paired ? paired.item.id : null;
    const same = (slot.stage === stage && slot.cardId === cardId);
    if (!cardId) {
      got += dspClaimAt(i, now, claimInfo);
      slot.stage = null;
      slot.cardId = null;
      slot.collectedAt = 0;
      slot.banked = 0;
    } else if (!same) {
      dspBankAt(i, now);
      slot.stage = stage;
      slot.cardId = cardId;
      slot.collectedAt = now - (prevElapsed[i] || 0);   /* 교체 전 진행 시간을 그대로 이어받는다 — 교체로는 ⚡ 즉시 완료를 추첨하지 않는다 */
    }
  }
  saveDispatch();
  saveAll();
  renderAll();
  toast((isAuto ? '⚡ 파견 자동 교체 · ' : '✨ 파견 최강 배치 · ') + Math.min(n, pool.length) + '슬롯' +
    (got > 0 ? ' · 미수령 +' + fmtChickenShort(got) + '🍗' + (claimInfo.doubled ? ' · 🐔 2배!' : '') + (claimInfo.instant ? ' · ⚡ 즉시 완료!' : '') : ''));
}

function dspClock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(sec).padStart(2, '0');
  return h > 0 ? h + ':' + mm + ':' + ss : mm + ':' + ss;
}

/* 수령 가능 문구 — 누적분 전액 + 다음 1회까지 남은 시간 */
function dspReadyText(p) {
  return '수령 가능 +' + fmtChickenShort(p.chicken) + '🍗 (다음까지 ' + dspClock(p.remainMs) + ')';
}

function dspDurText(sec) {
  if (sec < 3600) return Math.max(1, Math.round(sec / 60)) + '분';
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  if (m >= 60) return (h + 1) + '시간';
  return m ? h + '시간 ' + m + '분' : h + '시간';
}

/* 시간당 기대 수급량 — 기본 수급에 아티팩트의 확률 보너스를 반영한다.
   · 🐔 치킨 2배 확률: 수령할 때마다 그 확률로 2배 → 기대 ×(1 + p)
   · ⚡ 파견 즉시 완료 확률: 수령할 때마다 그 확률로 1주기 추가 → 기대 ×(1 + p) (1주기씩 수령 기준)
   수치는 파견 화면 상단 '🍗 +N/h' 표시와 title 풀이에 같은 값을 쓴다. */
function dspHourly() {
  const now = Date.now();
  let sum = 0;
  for (let i = 0; i < DSP_MAX_SLOTS; i++) {
    const p = dspPending(dispatch.slots[i], now);
    if (!p) continue;
    sum += (3600 / (p.intervalMs / 1000)) * p.amount;
  }
  return sum * (1 + artifactDspDoubleChance() + artifactDspInstantChance());
}

function dspHourText(v) {
  const n = Math.round(v * 10) / 10;
  return (n % 1 === 0 ? n.toFixed(0) : n.toFixed(1));
}

function dspReadyCount() {
  const now = Date.now();
  let n = 0;
  for (let i = 0; i < DSP_MAX_SLOTS; i++) {
    const p = dspPending(dispatch.slots[i], now);
    if (p && p.chicken > 0) n += 1;
  }
  return n;
}

/* 지금 수령 가능한 치킨 합계 (보관분 banked + 슬롯별 count × amount 의 합) */
function dspTotalReady(now) {
  const t = now || Date.now();
  let sum = 0;
  for (let i = 0; i < DSP_MAX_SLOTS; i++) {
    const p = dspPending(dispatch.slots[i], t);
    if (p && p.chicken > 0) sum += p.chicken;
  }
  return sum;
}

/* ================= 🎴 뽑기 · 강화 — 확률 · 비용 · 스탯 ================= */

/* ============ 뽑기 ============ */
function rollFromMachine(machineKey, forcePity) {
  const m = MACHINES[machineKey];
  const list = forcePity
    ? m.rates.filter(function (r) { return r.rank >= m.pityMinRank; })
    : m.rates;

  const total = list.reduce(function (s, r) { return s + r.rate; }, 0);
  let roll = Math.random() * total;
  let chosenRank = list[0].rank;
  for (const r of list) {
    roll -= r.rate;
    if (roll <= 0) { chosenRank = r.rank; break; }
  }
  const pool = ITEMS.filter(function (x) { return x.rank === chosenRank; });
  return pool[Math.floor(Math.random() * pool.length)];
}

function machineUnlockStage(machineKey) {
  const m = MACHINES[machineKey];
  return m && typeof m.unlockStage === 'number' ? m.unlockStage : 0;
}

/* pve.maxCleared >= unlockStage 이면 해금 (rookie 는 0 이라 항상 열려 있음) */
function isMachineUnlocked(machineKey) {
  return pve.maxCleared >= machineUnlockStage(machineKey);
}

function getMachineCost(machineKey, count) {
  const m = MACHINES[machineKey] || MACHINES.rookie;
  const startN = state.pulls[machineKey] || 0;
  const disc = artifactGachaCostMult();   /* 🏵️ '카드 뽑기 비용 할인' — 표시·차감이 같은 함수를 쓴다 */
  let total = 0;
  for (let i = 0; i < count; i++) {
    total += Math.max(1, Math.round(pullUnitCost(m.cost1, startN + i) * disc));
  }
  return total;
}

/* 뽑기 n번째 1회 비용 — 앞 50회는 +2.5%, 그 뒤로는 +1.2% (2026-12-15 개편) */
function pullUnitCost(cost1, n) {
  const early = Math.min(n, PULL_COST_EARLY_PULLS);
  const late = Math.max(0, n - PULL_COST_EARLY_PULLS);
  return cost1 * Math.pow(PULL_COST_GROWTH_EARLY, early) * Math.pow(PULL_COST_GROWTH_LATE, late);
}

function executePull(count) {
  if (isPulling) return;

  const mk = state.machine;
  if (!isMachineUnlocked(mk)) {
    toast('🔒 STAGE ' + machineUnlockStage(mk) + ' 클리어 후 해금');
    return;
  }
  const cost = getMachineCost(mk, count);
  if (state.gems < cost) { toast('🍔 햄버거가 부족해요'); return; }

  isPulling = true;
  state.gems -= cost;
  state.pulls[mk] += count;
  state.everPulls = (state.everPulls || 0) + count;   /* 업적 '총 뽑기' — 환생 넘어 누적 */

  const drops = [];
  let bestRank = 1;
  let pityTriggered = false;

  const pityMax = machinePityMax(mk);
  const dupStarChance = artifactDupStarChance();   /* 🏵️ '중복 카드 ★+2 확률' */
  const tierUpChance = artifactTierUpChance();     /* 🏵️ '카드 티어 업그레이드' */
  const mMaxRank = (typeof MACHINES[mk].maxRank === 'number') ? MACHINES[mk].maxRank : 10;
  for (let i = 0; i < count; i++) {
    state.pity[mk] += 1;
    let force = false;
    if (state.pity[mk] >= pityMax) {
      force = true;
      state.pity[mk] = 0;
      pityTriggered = true;
    }
    let item = rollFromMachine(mk, force);
    /* ⬆️ 티어 업그레이드 — 뽑힌 카드가 이 뽑기 기계의 최고 티어 미만이면 그 확률로 +1 티어 카드로 승급.
       단일·10연·50연 모두 이 한 경로를 지나므로 도감·업적·★ 강화·결과 표시가 똑같이 반영된다. */
    let tierUp = false;
    if (item.rank < mMaxRank && tierUpChance > 0 && Math.random() < tierUpChance) {
      const upPool = ITEMS.filter(function (x) { return x.rank === item.rank + 1; });
      if (upPool.length) {
        item = upPool[Math.floor(Math.random() * upPool.length)];
        tierUp = true;
      }
    }
    if (item.rank > bestRank) bestRank = item.rank;
    const prev = owned[item.id] || 0;
    let gain = 1;
    let starDouble = false;
    if (prev > 0 && dupStarChance > 0 && Math.random() < dupStarChance) {
      gain = 2;          /* 이미 보유한 중복 카드가 이 확률로 ★+2 */
      starDouble = true;
    }
    owned[item.id] = prev + gain;
    if (!everOwned[item.id]) everOwned[item.id] = 1;   /* 한 번 획득한 카드는 흔적으로 영구 기록 */
    drops.push({ item: item, isNew: prev === 0, lv: prev + gain, starDouble: starDouble, tierUp: tierUp });
  }

  saveAll();
  if (state.autoDeck) autoDeck(true);
  if (state.autoDispatch && dspUnlocked() >= 1) dspAutoPlace(true);
  renderAll();
  playPullFx(bestRank, drops, mk, pityTriggered);
}

/* ---------- ⚔️ 스탯 강화 뽑기 ---------- */
function statCost(count, startN) {
  const n0 = (typeof startN === 'number') ? startN : (state.statPulls || 0);
  const disc = artifactStatCostMult();   /* 🏵️ '스탯 강화 비용 할인' — 표시·차감이 같은 함수를 쓴다 */
  let total = 0;
  for (let i = 0; i < count; i++) {
    total += Math.max(1, Math.round(statUnitCost(n0 + i) * disc));
  }
  return total;
}

/* 스탯 강화 n번째 1회 비용 — 앞 100회는 +4%, 그 뒤로는 +3% (2026-12-15 개편) */
function statUnitCost(n) {
  const early = Math.min(n, STAT_COST_EARLY_PULLS);
  const late = Math.max(0, n - STAT_COST_EARLY_PULLS);
  return STAT_COST_BASE * Math.pow(STAT_COST_GROWTH, early) * Math.pow(STAT_COST_GROWTH_LATE, late);
}

function rollStatGrade() {
  const total = STAT_GRADES.reduce(function (s, g) { return s + g.rate; }, 0);
  let roll = Math.random() * total;
  let picked = STAT_GRADES[0];
  for (const g of STAT_GRADES) {
    roll -= g.rate;
    if (roll <= 0) { picked = g; break; }
  }
  return picked;
}

function executeStatPull(count) {
  if (isStatPulling) return;
  if (!statUnlocked()) { toast('🔒 STAGE 6 클리어 후 열려요'); return; }   /* 2026-12-28(4): 환생 1회 이상 또는 STAGE 6 클리어 */

  const cost = statCost(count);
  if (state.gems < cost) { toast('🍔 햄버거가 부족해요'); return; }

  /* 20261228-13: 스탯 강화 말풍선 완료 — 상태를 갱신하기 전에 호출해야 기록 없는 신규 유저와
     이미 강화 기록이 있는 기존 유저를 구분할 수 있다(기존 유저는 키를 만들지 않는다). */
  if (typeof statCoachComplete === 'function') statCoachComplete('pull');

  isStatPulling = true;
  state.gems -= cost;
  state.statPulls = (state.statPulls || 0) + count;
  state.totalStatPulls = (state.totalStatPulls || 0) + count;   /* 업적 '스탯 강화' — 환생 넘어 누적 */

  const drops = [];
  let best = -1;
  for (let i = 0; i < count; i++) {
    const g = rollStatGrade();
    const toHp = Math.random() < 0.5;
    const addHp = toHp ? g.pct : 0;
    const addAtk = toHp ? 0 : g.pct;
    state.statHpPct = Math.round(((state.statHpPct || 0) + addHp) * 10) / 10;
    state.statAtkPct = Math.round(((state.statAtkPct || 0) + addAtk) * 10) / 10;
    drops.push({ grade: g, hp: addHp, atk: addAtk });
    const gi = STAT_GRADES.indexOf(g);
    if (gi > best) best = gi;
  }

  saveAll();
  renderAll();
  showStatResults(drops);

  if (best >= 3 && !ecoMode) {
    document.body.classList.remove('shake');
    void document.body.offsetWidth;
    document.body.classList.add('shake');
    flashScreen();
    spawnParticles(best >= 4 ? ['#c2686b', '#d8b06a', '#ffffff', '#b4a8d0'] : ['#d8b06a', '#ffffff', '#c2686b'], best >= 4 ? 110 : 55);
    playTone(best >= 4 ? 988 : 780, 0.26, 'sine', 0.14);
  } else if (best >= 3) {
    playTone(best >= 4 ? 988 : 780, 0.26, 'sine', 0.14);
  } else {
    spawnParticles(['#c2686b', '#d4d4d8'], 14);
    playTone(520, 0.08, 'triangle', 0.06);
  }

  const legendCount = drops.filter(function (d) { return d.grade.key === 'legend'; }).length;
  const heroPct = (STAT_GRADES.find(function (g) { return g.key === 'hero'; }) || { pct: 0 }).pct;
  const legendPct = (STAT_GRADES.find(function (g) { return g.key === 'legend'; }) || { pct: 0 }).pct;
  if (legendCount > 0) {
    toast('🌟 전설 강화! ❤/⚔ +' + (legendCount * legendPct) + '%');
  } else if (best >= 3) {
    toast('✨ 영웅 강화! ❤/⚔ +' + heroPct + '%');
  }
  isStatPulling = false;
  updateStatButtons();
}

/* ================= 💰 경제 — 채굴량 · 전투력 · 배율 · 숫자 포맷 ================= */

/* ============ 숫자/계산 ============ */
function fmt(n) {
  n = Math.floor(Number(n));
  if (!isFinite(n)) return '0';
  if (n < 1000) return n.toLocaleString();
  const units = ['K', 'M', 'B', 'T'];
  let u = -1, v = n;
  while (v >= 1000 && u < units.length - 1) {
    v /= 1000;
    u++;
  }
  return v.toFixed(v >= 100 ? 0 : 1) + units[u];
}

function fmtChicken(n) {
  n = Math.floor(Number(n));
  return (isFinite(n) ? n : 0).toLocaleString();
}

/* 치킨 보상 표시용 축약 — 1만 미만은 정확한 숫자, 그 이상은 fmt() 단위(K·M·B·T)와 맞춘다.
   상단 🍗 알약·스테이지 클리어 보상(배너·결과·로그)·전투/보상 토스트·파견 보상 표시에 쓴다.
   치킨 상점 모달(#shopWallet)과 유물·아티팩트 비용처럼 정확한 숫자가 필요한 곳은 fmtChicken() 풀 숫자를 그대로 보여 준다. */
function fmtChickenShort(n) {
  n = Math.floor(Number(n) || 0);
  return n < 10000 ? n.toLocaleString() : fmt(n);
}

function awakenOf(lv) {
  const l = Math.max(0, Math.floor(Number(lv) || 0));
  let cur = null;
  let next = null;
  for (const t of AWAKEN_TIERS) {
    if (l >= t.min) cur = t;
    else if (!next) next = t;
  }
  return {
    lv: l,
    cur: cur,
    next: next,
    tier: cur ? cur.tier : 0,
    mult: cur ? cur.mult : 1,
    cls: cur ? cur.cls : '',
    icon: cur ? cur.icon : '',
    label: cur ? cur.label : '각성 전',
    nextNeed: next ? Math.max(0, next.min - l) : 0
  };
}

function awakenMult(lv) {
  return awakenOf(lv).mult;
}

function awakenBadgeHTML(lv) {
  const a = awakenOf(lv);
  if (!a.cur) return '<span class="awk-badge">각성 전</span>';
  return '<span class="awk-badge ' + a.cur.cls + '">' + a.cur.icon + ' ' + a.cur.tier + '차</span>';
}

/* 카드 아래 한 줄: 다음 각성까지 남은 장수 */
function nextAwakenHTML(lv) {
  const a = awakenOf(lv);
  if (!a.next) return '<div class="awk-next done">최종 각성 완료</div>';
  const t = a.next;
  return '<div class="awk-next">다음 ' + t.label + ' ★' + t.min + '까지 <b>' + a.nextNeed + '장</b></div>';
}

/* 다음 각성까지 진행도 (0~1) */
function awakenProgress(lv) {
  const a = awakenOf(lv);
  if (!a.next) return 1;
  const from = a.cur ? a.cur.min : 0;
  const span = a.next.min - from;
  if (span <= 0) return 1;
  return Math.max(0, Math.min(1, (a.lv - from) / span));
}

function cardMult(lv) {
  const base = 1 + Math.max(lv - 1, 0) * 0.12;
  return base * awakenMult(lv);
}

/* 덱 전체에 적용되는 스탯 강화 배율 (⬛❤ +X% / ⚔ +Y%) */
function statBonus() {
  return { hp: state.statHpPct || 0, atk: state.statAtkPct || 0 };
}

function cardStats(item) {
  const lv = owned[item.id] || 0;
  const m = cardMult(lv);
  const sb = statBonus();
  return {
    lv: lv,
    hp: Math.round(TIER_HP[item.rank] * m * (1 + sb.hp / 100)),
    atk: Math.round(TIER_ATK[item.rank] * m * (1 + sb.atk / 100))
  };
}

/* 전투에 실제로 서는 스탯 — 스탯 강화 뽑기 + 🏺 유물 도감 보너스까지 반영한 아군 기준값 */
function cardCombatStats(item) {
  const st = cardStats(item);
  const rm = relicCodexStatMult();
  return {
    lv: st.lv,
    hp: Math.round(st.hp * rm),
    atk: Math.round(st.atk * rm)
  };
}

function powerOf(st) {
  return Math.round(st.hp * 0.6 + st.atk * 7);
}

/* 초월(중복) 보너스까지 반영한 카드 1장의 초당 채굴량 */
function itemGps(item) {
  const lv = owned[item.id] || 0;
  return item.gps * cardMult(lv);
}

/* 보유 카드 전체 중 채굴량이 가장 높은 1장 (덱 편성 여부 무관) */
function bestOwnedMiner() {
  let best = null;
  let bestGps = 0;
  for (const item of ITEMS) {
    if ((owned[item.id] || 0) <= 0) continue;
    const g = itemGps(item);
    if (g > bestGps) { bestGps = g; best = item; }
  }
  return { item: best, gps: bestGps };
}

function ownedCardCount() {
  let count = 0;
  for (const item of ITEMS) {
    if ((owned[item.id] || 0) > 0) count++;
  }
  return count;
}

/* 채굴은 보유 카드 중 최고 1장 자동 적용: 보유 카드가 없으면 기본 1/초 */
function baseGps() {
  const miner = bestOwnedMiner();
  return {
    gps: miner.item ? miner.gps : 1,
    count: ownedCardCount(),
    miner: miner.item
  };
}

function permMult() {
  return 1 + state.boostLv * BOOST_PERM_STEP;
}

function codexStep(rank) {
  return CODEX_RANK_STEP[rank] || CODEX_RANK_STEP[1];
}

/* 보유 카드마다 그 등급의 가중치를 적용해 합산 (★ 상한 없음) */
function collectionStats() {
  let kinds = 0;
  let stars = 0;
  let kindBonus = 0;
  let starBonus = 0;
  const byTier = {};
  for (const item of ITEMS) {
    const lv = Math.floor(owned[item.id] || 0);
    if (lv <= 0) continue;
    const w = codexStep(item.rank);
    const st = lv;
    kinds += 1;
    stars += st;
    kindBonus += w.kind;
    starBonus += st * w.star;
    if (!byTier[item.rank]) {
      byTier[item.rank] = { kindBonus: 0, starBonus: 0 };
    }
    byTier[item.rank].kindBonus += w.kind;
    byTier[item.rank].starBonus += st * w.star;
  }
  return {
    kinds: kinds,
    stars: stars,
    totalKinds: ITEMS.length,
    kindBonus: kindBonus,
    starBonus: starBonus,
    bonus: kindBonus + starBonus,
    byTier: byTier
  };
}

function collectionMult() {
  return 1 + collectionStats().bonus;
}

function fmtPct(frac, digits) {
  const d = (digits == null) ? 1 : digits;
  const p = frac * 100;
  return (p > 0 ? '+' : '') + p.toFixed(d) + '%';
}

/* 0.5%p 단위 퍼센트 표기 — 1%p 로 떨어지면 정수로, 아니면 소수 한 자리로 (예: +31%, +31.5%) */
function fmtPctHalf(frac) {
  const p = +(frac * 100).toFixed(2);
  return (p > 0 ? '+' : '') + p + '%';
}

/* 배율 2자리 표기 — 반올림 경계(×1.315 등)에서 내림으로 어긋나지 않게 반올림한다 */
function fmtMult2(m) {
  return (Math.round((Number(m) || 0) * 100 + 1e-9) / 100).toFixed(2);
}

/* 등급별 배율 표기용: 필요한 소수 자리만 남긴다 (0.1 / 0.04 / 0.45 / 5.5) */
function fmtRatePct(frac) {
  return String(+(frac * 100).toFixed(2));
}

function calcEconomy() {
  const base = baseGps();
  const perm = permMult();
  const codex = collectionStats();
  const col = 1 + codex.bonus;
  const prest = prestigeMiningMult();
  const achM = achMiningMult();
  const stage = stageMiningMult();
  return {
    gps: Math.round(base.gps * perm * col * prest * achM * stage),
    base: Math.round(base.gps),
    count: base.count,
    perm: perm,
    col: col,
    prest: prest,
    ach: achM,
    stage: stage,
    stagePct: stageMinePct(),
    codex: codex
  };
}

function offlineGain(elapsedMs) {
  const base = Math.round((elapsedMs / 1000) * baseGps().gps * permMult() * collectionMult() * prestigeMiningMult() * achMiningMult() * stageMiningMult());
  const mult = artifactOfflineMult();   /* 🏵️ '방치 보상 보너스' — 모달 표시·실제 지급이 모두 이 함수를 쓴다 */
  return mult === 1 ? base : Math.round(base * mult);
}

function permCost(lv) {
  return Math.round(10 + lv * 8 + lv * lv * 2);
}

function deckItems() {
  const out = [];
  for (const id of pve.deck) {
    if (!id) continue;
    const it = ITEMS.find(function (x) { return x.id === id; });
    if (it && (owned[it.id] || 0) > 0) out.push(it);
  }
  return out;
}

function deckPower() {
  let p = 0;
  for (const it of deckItems()) p += powerOf(cardCombatStats(it));
  return Math.round(p * prestigeStatMult() * achStatMult());
}

function stageFirstReward(n) {
  n = Math.max(1, Math.floor(n || 1));
  if (n <= CHICKEN_FIRST.length) return CHICKEN_FIRST[n - 1];
  /* 16~50스테이지: 15스테이지 보상에서 시작해 층마다 ×1.12 씩 불어난다 */
  const last = CHICKEN_FIRST[CHICKEN_FIRST.length - 1];
  if (n <= CHICKEN_REWARD_EARLY_MAX) return Math.round(last * Math.pow(CHICKEN_REWARD_EARLY_RATE, n - CHICKEN_FIRST.length));
  /* 51스테이지부터: 50스테이지 보상(7,920)을 기준으로 층마다 ×1.05 (2026-12-24 조정) */
  const r50 = Math.round(last * Math.pow(CHICKEN_REWARD_EARLY_RATE, CHICKEN_REWARD_EARLY_MAX - CHICKEN_FIRST.length));
  return Math.round(r50 * Math.pow(CHICKEN_REWARD_LATE_RATE, n - CHICKEN_REWARD_EARLY_MAX));
}

/* ================= 🍗 치킨 상점 ================= */

function buyPerm() {
  const lv = state.boostLv;
  const cost = permCost(lv);
  if (state.chicken < cost) { toast('🍗 치킨이 부족해요'); return; }
  state.chicken -= cost;
  state.boostLv = lv + 1;
  saveAll();
  playTone(760, 0.14, 'triangle', 0.09);
  spawnParticles(['#d8b06a', '#c98a5a', '#ffffff'], 30);
  toast('🍗 치킨 채굴 보너스 ×' + permMult().toFixed(2) + ' 달성! (Lv.' + state.boostLv + ')');
  renderAll();
  renderBoost();
}

/* ================= 🎰 미니 슬롯 — 배당 · 정산 · 자동 스핀 ================= */

/* ============ 🎰 3릴 미니 슬롯머신 ============
   기존 저장값과 완전히 분리된 ng_slot_v5 에만 통계를 저장한다.
   첫 스핀 전에는 키를 만들지 않는다. */
const SLOT_KEY = 'ng_slot_v5';

let slotGame = { spins: 0, wins: 0, jackpots: 0, netGems: 0 };   /* 2026-12-25(4): 구 연속제한 플래그 삭제 — 구 세이브에 남아 있어도 읽지 않는다 */
let slotBetTier = 'basic';
let slotSpinning = false;
let slotPending = null;
let slotLast = null;
let slotTickTimer = null;
let slotSpeed = 1;                  /* 🎰 슬롯 배속 1x/2x/3x — 전투 탭과 같이 저장하지 않는다 (2026-12-28(4): 즉시 모드 제거) */
let slotAuto = false;               /* 자동 스핀 켜짐 */
let slotAutoTimer = null;           /* 다음 스핀 예약 — 항상 하나만 */

(function loadSlot() {
  try {
    const raw = localStorage.getItem(SLOT_KEY);
    if (!raw) return;
    const p = JSON.parse(raw);
    if (!p || typeof p !== 'object') return;
    for (const k of ['spins', 'wins', 'jackpots', 'netGems']) {
      const v = Number(p[k]);
      if (isFinite(v)) slotGame[k] = Math.floor(v);
    }
    slotGame.spins = Math.max(0, slotGame.spins);
    slotGame.wins = Math.max(0, slotGame.wins);
    slotGame.jackpots = Math.max(0, slotGame.jackpots);
    /* 구 세이브의 연속제한 플래그는 조건과 함께 삭제됐다 — 있어도 무시한다 */
  } catch (e) { slotGame = { spins: 0, wins: 0, jackpots: 0, netGems: 0 }; }
})();

function saveSlot() {
  try {
    localStorage.setItem(SLOT_KEY, JSON.stringify({
      spins: slotGame.spins,
      wins: slotGame.wins,
      jackpots: slotGame.jackpots,
      netGems: slotGame.netGems
    }));
    return true;
  } catch (e) { notifySaveFailure(); return false; }
}

function slotBetTiers() {
  const gps = calcEconomy().gps;
  return SLOT_BETS.map(function (t) {
    return { key: t.key, label: t.label, amount: Math.max(t.min, Math.round(gps * t.gps)) };
  });
}

function slotBetAmount(key) {
  const list = slotBetTiers();
  for (const t of list) { if (t.key === key) return t.amount; }
  return list[1].amount;
}

function slotRoll() {
  let total = 0;
  for (const s of SLOT_SYMBOLS) total += s.weight;
  let r = Math.random() * total;
  for (const s of SLOT_SYMBOLS) {
    r -= s.weight;
    if (r < 0) return s.id;
  }
  return SLOT_SYMBOLS[0].id;
}

/* 🎰 3릴 실제 확률 (가중치에서 바로 계산) — 3개 일치 / 2개 일치 / 꽝 */
function slotTripleProbs() {
  let W = 0;
  for (const s of SLOT_SYMBOLS) W += s.weight;
  let triple = 0, pair = 0;
  for (const s of SLOT_SYMBOLS) {
    const p = s.weight / W;
    triple += p * p * p;
    pair += 3 * p * p * (1 - p);
  }
  return { triple: triple, pair: pair, miss: Math.max(0, 1 - triple - pair) };
}

/* 3개 일치 기호 뽑기 — 자연 잭팟과 같은 비중(w³)으로 고른다 */
function slotRollTriple() {
  let W = 0;
  for (const s of SLOT_SYMBOLS) W += s.weight;
  let total = 0;
  for (const s of SLOT_SYMBOLS) total += Math.pow(s.weight / W, 3);
  let r = Math.random() * total;
  for (const s of SLOT_SYMBOLS) {
    r -= Math.pow(s.weight / W, 3);
    if (r < 0) return s.id;
  }
  return SLOT_SYMBOLS[SLOT_SYMBOLS.length - 1].id;
}

/* 🎰 3릴 결과 — 🛒 환생 상점 '🎰 슬롯 3개 일치 확률'이 있으면
   3개 일치 확률을 정확히 +0.05%p × Lv 만큼 올린다.
   · 차감은 '꽝'에서만 한다 → 2개 일치 확률과 전체 합(100%)이 그대로여서
     배당 기대값이 어긋나지 않고, 이미 나온 2개 일치·잭팟은 건드리지 않는다.
   · 꽝이 나온 판만 대상으로 (상향폭 ÷ 꽝 확률) 만큼 다시 굴려 잭팟으로 바꾼다. */
function slotRollReels() {
  const r0 = slotRoll(), r1 = slotRoll(), r2 = slotRoll();
  const reels = [r0, r1, r2];
  const boost = pshopJackpotBoost();
  if (boost <= 0) return reels;
  if (r0 === r1 || r1 === r2 || r0 === r2) return reels;   /* 이미 잭팟 또는 2개 일치 */
  const miss = slotTripleProbs().miss;
  if (miss <= 0) return reels;
  const q = Math.min(1, boost / miss);
  if (Math.random() >= q) return reels;
  const id = slotRollTriple();
  return [id, id, id];
}

/* 정산 규칙: 3개 일치(잭팟) / 2개 일치 / 꽝 */
function slotOutcome(reels, bet) {
  const b = Math.max(0, Math.floor(Number(bet) || 0));
  const s0 = reels[0], s1 = reels[1], s2 = reels[2];
  const triple = !!SLOT_BY_ID[s0] && s0 === s1 && s1 === s2;
  let kind = 'miss', mult = 0, chicken = 0;
  if (triple) {
    kind = 'jackpot';
    mult = SLOT_TRIPLE[s0] || 0;
    chicken = SLOT_TRIPLE_CHICKEN[s0] || 0;
  } else if (s0 === s1 || s1 === s2 || s0 === s2) {
    kind = 'pair';
    mult = SLOT_PAIR_MULT;
  }
  const win = Math.round(b * mult);
  return { kind: kind, mult: mult, bet: b, win: win, chicken: chicken, net: win - b };
}

function slotWinFlags(reels) {
  const s0 = reels[0], s1 = reels[1], s2 = reels[2];
  if (s0 === s1 && s1 === s2) return [true, true, true];
  return [s0 === s1 || s0 === s2, s0 === s1 || s1 === s2, s0 === s2 || s1 === s2];
}

/* 정산: 배당금·치킨 지급 + 누적 통계 저장
   🏵️ '슬롯 무료 스핀 확률' — 정산할 때마다 해당 확률로 배팅금을 100% 환급한다 (연속 발동 가능 · 2026-12-25(4) 연속 불가 삭제).
   🏵️ '슬롯 당첨금 보너스' — 당첨금(잭팟·2개 일치)을 ×(1 + pct/100) 로 높여 지급한다 (수동·자동 공통).
   수동·자동 스핀 모두 이 정산 한 곳을 지나므로 똑같이 적용된다. */
function slotSettle(reels, bet) {
  const r = slotOutcome(reels, bet);
  const payoutMult = artifactSlotPayoutMult();
  if (r.win > 0 && payoutMult !== 1) {
    const baseWin = r.win;
    r.win = Math.round(baseWin * payoutMult);
    r.payoutBonus = r.win - baseWin;
  } else {
    r.payoutBonus = 0;
  }
  state.gems += r.win;
  if (r.chicken > 0) state.chicken += r.chicken;
  const freeChance = artifactSlotFreeChance();
  const free = freeChance > 0 && Math.random() < freeChance;
  const refund = free ? r.bet : 0;
  if (refund > 0) state.gems += refund;
  r.free = free;
  r.refund = refund;
  r.net = r.win + refund - r.bet;
  slotGame.spins += 1;
  if (r.win > 0) slotGame.wins += 1;
  if (r.kind === 'jackpot') slotGame.jackpots += 1;
  slotGame.netGems += r.net;
  saveSlot();
  saveAll();
  return r;
}

/* 결과 문구(slotResultText)는 화면 쪽(ui.js)에만 있다 — 여기 있던 같은 함수는
   ui.js 가 다시 정의해 덮어쓰던 죽은 사본이라 2026-12-16 점검에서 지웠다. */

/* ============ 🔁 자동 스핀 ============
   플래그 slotAuto 와 타이머 slotAutoTimer 하나로만 돌아간다.
   예약 전에는 항상 기존 타이머를 지우므로 중복 실행이 없다.
   가챠 탭이 보이지 않거나 앱이 가려지면 예약을 버리고(숨은 채로 회전 금지),
   돌아오면 이어서 회전한다. */
function slotAutoAble() {
  return document.visibilityState !== 'hidden' && appTab === 'gacha';
}

function slotAutoClear() {
  if (slotAutoTimer) { clearTimeout(slotAutoTimer); slotAutoTimer = null; }
}

function slotAutoOff(reason) {
  const was = slotAuto;
  slotAuto = false;
  slotAutoClear();
  updateSlotButtons();
  if (was && reason === 'shortage') toast('🍔 햄버거가 부족해 자동 스핀을 멈췄어요');
}

function slotAutoSync(delay) {
  slotAutoClear();
  if (!slotAuto) return;
  if (slotSpinning || !slotAutoAble()) return;
  if (state.gems < slotBetAmount(slotBetTier)) { slotAutoOff('shortage'); return; }
  const gap = (typeof delay === 'number')
    ? Math.max(0, delay)
    : Math.round(SLOT_AUTO_GAP / slotSpeed);
  slotAutoTimer = setTimeout(function () {
    slotAutoTimer = null;
    if (!slotAuto || slotSpinning || !slotAutoAble()) return;
    if (state.gems < slotBetAmount(slotBetTier)) { slotAutoOff('shortage'); return; }
    slotSpin();
  }, gap);
}

/* 🎰 배속: 1 → 2 → 3 → 1 순환 (2026-12-28(4): ⚡ 즉시 모드 제거 — 3단계만).
   회전 중에 눌러도 예약된 릴 정지는 그대로 두고, 대기 중인 자동 스핀 간격만 새 배속으로 다시 잡는다(예약은 항상 하나). */
function slotSpeedLabel() {
  return slotSpeed === 1 ? '▶ x1' : slotSpeed === 2 ? '▶▶ x2' : '▶▶▶ x3';
}

function slotCycleSpeed() {
  if (!slotUnlocked()) return;
  slotSpeed = slotSpeed >= 3 ? 1 : slotSpeed + 1;
  const btn = document.getElementById('slotSpeedBtn');
  if (btn) btn.textContent = slotSpeedLabel();
  if (slotAuto && !slotSpinning) slotAutoSync();
}

function slotAutoToggle() {
  if (!slotUnlocked()) { toast('🔒 환생 3회 후 열려요'); return; }
  if (slotAuto) { slotAutoOff(); return; }
  slotAuto = true;
  slotAutoSync(0);
  updateSlotButtons();
}

/* 앱이 가려지거나 닫힐 때: 회전 중이면 즉시 정산하고 자동 스핀 예약은 버린다 */
function slotOnSuspend() {
  if (slotPending) slotFinish();
  slotAutoClear();
}

function slotOnResume() {
  if (slotAuto) slotAutoSync();
}

/* ================= 🏆 업적 — 조건 판정 · 수령 ================= */

/* ---------- 🏆 업적 ---------- */

/* ===== 2026-12-28(4) 단계별 해금 규칙 =====
   · 첫 카드 뽑기 전: 환생 0회 + 이번 회차 뽑기 0 + 보유 카드 0 이면 전투·파견 시작 잠금
   · 스탯 강화: 환생 1회 이상 또는 STAGE 6 클리어 후 — 기존 유저 보호로 이미 강화 기록(횟수·HP/ATK%)이 있으면 열린 채 유지
   · 유물 1칸: STAGE 5 클리어 후 (relicFirstSlotUnlocked · 환생 1회 이상 · 기존 보유 유물 기록 예외)
   · 슬롯: 환생 3회 이상 — 기존 유저 보호로 이미 스핀 기록이 있으면 열린 채 유지 */
function firstPullLocked() {
  return (prestige.count || 0) === 0 && achTotalPulls() === 0 && ownedCardCount() === 0;
}
function statUnlocked() {
  if ((prestige.count || 0) >= 1) return true;
  if (Math.floor((pve && pve.maxCleared) || 0) >= 6) return true;
  return (state.statPulls || 0) > 0 || (state.statHpPct || 0) > 0 || (state.statAtkPct || 0) > 0;
}
function slotUnlocked() {
  return (prestige.count || 0) >= 3 || (slotGame.spins || 0) > 0;
}

/* 한 번이라도 획득한 카드 수(역대 — 환생 전 흔적 포함) — 도감 수집 업적 기준 */
function everOwnedCardCount() {
  let n = 0;
  for (const it of ITEMS) {
    if (everOwnedHas(it.id)) n++;
  }
  return n;
}

/* 🍔 채굴 속도 업적 진행도 = 역대 최고 기록(state.peakGps).
   기존 세이브에 기록이 없으면 지금 gps 와 이미 수령한 채굴 속도 업적의 목표 중 가장 큰 값으로 초기화한다. */
function achievementGpsValue() {
  const g = calcEconomy().gps;
  let peak = Number(state.peakGps);
  if (!isFinite(peak) || peak < 0) {
    peak = g;
    for (const a of ACHIEVEMENTS) {
      if (a.metric === 'peakGps' && isAchClaimed(a.id) && a.target > peak) peak = a.target;
    }
    state.peakGps = Math.floor(peak);
    return state.peakGps;
  }
  peak = Math.floor(peak);
  if (g > peak) {
    peak = g;
    state.peakGps = peak;
  }
  return peak;
}

function achTotalPulls() {
  let n = 0;
  for (const k of MACHINE_ORDER) n += state.pulls[k] || 0;
  return n;
}

function achStarCount(min) {
  let n = 0;
  for (const it of ITEMS) {
    if ((owned[it.id] || 0) >= min) n++;
  }
  return n;
}

function achClearedStages() {
  let n = pve.maxCleared || 0;
  for (const s of pve.cleared) {
    if (typeof s === 'number' && s > n) n = s;
  }
  return n;
}

function achMaxTier() {
  let t = 0;
  for (const it of ITEMS) {
    if ((owned[it.id] || 0) > 0 && it.rank > t) t = it.rank;
  }
  return t;
}

function achRelicKinds() {
  let n = 0;
  for (const rid of RELIC_IDS) {
    if (relicLv(rid) > 0) n++;
  }
  return n;
}

/* 유물 레벨 합계 · 단일 최고 레벨 — 등급 승급분(등급당 +10레벨)까지 합산해 승급해도 줄지 않는다 */
function achRelicLvSum() {
  let n = 0;
  for (const rid of RELIC_IDS) n += relicTotalLvOf(rid);
  return n;
}

function achRelicMaxLv() {
  let m = 0;
  for (const rid of RELIC_IDS) m = Math.max(m, relicTotalLvOf(rid));
  return m;
}

/* 보유 카드의 ★ 총합 */
function achTotalStars() {
  let n = 0;
  for (const it of ITEMS) n += Math.floor(owned[it.id] || 0);
  return n;
}

function achValue(a) {
  if (a.metric === 'everPulls') return state.everPulls || 0;            /* 2026-12-28(4): 환생 넘어 누적 */
  if (a.metric === 'totalStatPulls') return state.totalStatPulls || 0;  /* 2026-12-28(4): 환생 넘어 누적 */
  if (a.metric === 'everKinds') return everOwnedCardCount();           /* 2026-12-28(4): 역대 수집(흔적 포함) */
  if (a.metric === 'peakGps') return achievementGpsValue();            /* 2026-12-28(4): 역대 최고 채굴 속도 */
  if (a.metric === 'star5') return achStarCount(5);
  if (a.metric === 'star10') return achStarCount(10);
  if (a.metric === 'star20') return achStarCount(20);
  if (a.metric === 'star30') return achStarCount(30);
  if (a.metric === 'relicKinds') return achRelicKinds();
  if (a.metric === 'prestiges') return prestige.count || 0;
  if (a.metric === 'stages') return achClearedStages();
  if (a.metric === 'tier') return achMaxTier();
  if (a.metric === 'slotSpins') return slotGame.spins || 0;
  if (a.metric === 'slotJackpots') return slotGame.jackpots || 0;
  if (a.metric === 'wins') return pve.wins || 0;
  if (a.metric === 'relicLvSum') return achRelicLvSum();
  if (a.metric === 'relicMaxLv') return achRelicMaxLv();
  if (a.metric === 'boostLv') return state.boostLv || 0;
  if (a.metric === 'totalStars') return achTotalStars();
  if (a.metric === 'artifactPulls') return artifact.pulls || 0;
  if (a.metric === 'artifactBestTier') return artifact.bestTier || 0;
  return 0;
}

/* 🏵️ 숨겨진 업적 — 아티팩트 해금 전에는 목록·달성 합계·수령 보상 어디에도 나타나지 않는다.
   (해금 조건은 artifactUnlocked() — 모든 유물 전설 Lv.10 또는 이미 아티팩트를 뽑은 상태) */
function achHiddenNow(a) {
  return !!(a && a.hidden) && !artifactUnlocked();
}

function achVisibleSteps(group) {
  return (ACH_CHAIN_STEPS[group] || []).filter(function (a) { return !achHiddenNow(a); });
}

function achVisibleChainOrder() {
  return ACH_CHAIN_ORDER.filter(function (g) { return achVisibleSteps(g).length > 0; });
}

/* 화면·통계에 보이는 업적 총 개수 (숨긴 업적 제외) */
function achTotalSteps() {
  let n = 0;
  for (const g of ACH_CHAIN_ORDER) n += achVisibleSteps(g).length;
  return n;
}

function isAchClaimed(id) {
  return ach.claimed.indexOf(id) >= 0;
}

function achReady(a) {
  if (achHiddenNow(a)) return false;
  return !isAchClaimed(a.id) && achValue(a) >= a.target;
}

/* 수령 가능한 단계를 계열·단계 순서대로 (앞 단계부터 차례로 수령되도록) */
function achReadyList() {
  const out = [];
  for (const g of ACH_CHAIN_ORDER) {
    for (const a of ACH_CHAIN_STEPS[g]) {
      if (achReady(a)) out.push(a);
    }
  }
  return out;
}

/* 계열에서 지금 열린 단계 = 아직 미수령이고 조건을 채운(바로 수령 가능한) 단계가 있으면 그중 가장 앞선 단계.
   없으면 가장 앞선 미수령 단계 (모두 수령했으면 null).
   (숨겨진 아티팩트 업적처럼 단계 순서와 달성 순서가 다른 계열에서도 카드의 수령 버튼과 배지가 어긋나지 않는다) */
function achChainOpen(group) {
  const steps = ACH_CHAIN_STEPS[group] || [];
  let firstOpen = null;
  for (const a of steps) {
    if (achHiddenNow(a)) continue;
    if (isAchClaimed(a.id)) continue;
    if (achValue(a) >= a.target) return a;
    if (!firstOpen) firstOpen = a;
  }
  return firstOpen;
}

function saveAch() {
  try { localStorage.setItem(ACH_KEY, JSON.stringify({ claimed: ach.claimed })); return true; } catch (e) { notifySaveFailure(); return false; }
}

/* 🏆 업적 보상은 지급형이 아니라 영구 배율 — 수령 기록(ach.claimed)만 쌓고 배율은 그 합으로 매번 계산한다 */
function achPctNum(v) {
  return String(+(Number(v) || 0).toFixed(1));
}

function achRewardText(a) {
  const parts = [];
  if (a.miningPct) parts.push('영구 채굴 +' + achPctNum(a.miningPct) + '%');
  if (a.statPct) parts.push('영구 전투 +' + achPctNum(a.statPct) + '%');
  return parts.join(' · ');
}

function claimAch(id) {
  const a = ACH_BY_ID[id];
  if (!a) return false;
  if (achHiddenNow(a)) return false;
  if (isAchClaimed(a.id)) { toast('이미 수령한 업적이에요'); return false; }
  if (achValue(a) < a.target) { toast('아직 조건을 채우지 못했어요'); return false; }

  ach.claimed.push(a.id);
  saveAch();
  playTone(880, 0.16, 'triangle', 0.1);
  spawnParticles(['#d8b06a', '#e4d2a6', '#ffffff'], 40);
  toast('🏆 ' + a.title + ' · ' + achRewardText(a));
  renderAll();
  return true;
}

function claimAllAch() {
  const list = achReadyList();
  if (!list.length) { toast('수령할 업적 보상이 없어요'); return; }

  let mp = 0;
  let sp = 0;
  for (const a of list) {
    ach.claimed.push(a.id);
    mp += a.miningPct || 0;
    sp += a.statPct || 0;
  }
  saveAch();

  const parts = [];
  if (mp) parts.push('영구 채굴 +' + achPctNum(mp) + '%');
  if (sp) parts.push('영구 전투 +' + achPctNum(sp) + '%');
  playTone(988, 0.28, 'sine', 0.14);
  flashScreen();
  spawnParticles(['#d8b06a', '#e4d2a6', '#d4d4d8', '#ffffff'], 110);
  toast('🏆 업적 ' + list.length + '개 수령 · ' + parts.join(' · '));
  renderAll();
}

/* ================= ⚔️ 전투 — 편성 · 판정 · 유물 발동 · 연속 도전 ================= */

/* 덱 슬롯 번호 → 그 자리에 선 카드 (없거나 미보유면 null) */
function deckSlotItem(i) {
  const id = pve.deck[i];
  if (!id) return null;
  const it = ITEMS.find(function (x) { return x.id === id; });
  if (!it || (owned[it.id] || 0) <= 0) return null;
  return it;
}

function makeFighter(item, side, idx) {
  /* 🏺 유물 도감 전투 보너스(HP·ATK)는 아군에게만, 적 카드는 기본 스탯 그대로 */
  const st = side === 'mine' ? cardCombatStats(item) : cardStats(item);
  /* 💫 환생 영구 스탯 배율은 아군에게만 적용 */
  const pm = side === 'mine' ? prestigeStatMult() : 1;
  /* 🏆 업적 영구 전투 배율도 아군에게만 */
  const am = side === 'mine' ? achStatMult() : 1;
  const hp = Math.max(1, Math.round(st.hp * pm * am));
  const atk = Math.max(1, Math.round(st.atk * pm * am));
  return {
    id: item.id, name: item.name, icon: item.icon, rank: item.rank,
    lv: st.lv, hp: hp, maxHp: hp, atk: atk,
    shield: 0, shieldUsed: false, reviveUsed: 0,
    dodgeCd: 0, stunCd: 0, eyeCd: 0,
    alive: true, side: side, idx: idx
  };
}

function buildEnemyFighters(stageDef) {
  const out = [];
  let seed = ((stageDef.stage * 2654435761) ^ 0x9e3779b9) >>> 0;
  /* 🎲 적 이름·이모지 뽑기(enemySkinSeed)는 이름용 난수에만 섞는다 — HP·ATK 계산에는 쓰이지 않는다 */
  if (enemySkinSeed) seed = (seed ^ Math.imul(enemySkinSeed, 0x85ebca6b)) >>> 0;
  const nextRand = function () {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  const usedPool = [];
  const usedAdj = [];
  for (let i = 0; i < stageDef.count; i++) {
    const bossLast = stageDef.boss && i === stageDef.count - 1;
    /* 2026-12-28(4) 후반 보스 완화: ST 1~77 보스(10·15·…·75)는 1.2 그대로, ST 78+ 보스(80·85·…·100)만 1.10 */
    const bossMul = (stageDef.stage >= INF_BOSS_LATE_FROM) ? INF_BOSS_LATE_MUL : INF_BOSS_MUL;
    const mul = bossLast ? bossMul : 1;
    const hp = Math.round(TIER_HP[stageDef.tier] * stageDef.scale * (0.92 + i * 0.04) * mul);
    const atk = Math.round(TIER_ATK[stageDef.tier] * stageDef.scale * (0.86 + i * 0.04) * mul);
    let adjIdx = nextRand() % ENEMY_ADJ.length;
    while (usedAdj.indexOf(adjIdx) >= 0) adjIdx = (adjIdx + 1) % ENEMY_ADJ.length;
    usedAdj.push(adjIdx);
    let poolIdx = nextRand() % ENEMY_POOL.length;
    while (usedPool.indexOf(poolIdx) >= 0) poolIdx = (poolIdx + 1) % ENEMY_POOL.length;
    usedPool.push(poolIdx);
    const picked = ENEMY_POOL[poolIdx];
    out.push({
      id: 'en_' + i,
      name: ENEMY_ADJ[adjIdx] + ' ' + picked[0] + (bossLast ? ' 👑' : ''),
      icon: picked[1],
      rank: stageDef.tier,
      lv: 0,
      hp: hp, maxHp: hp, atk: atk,
      shield: 0, shieldUsed: false,
      dodgeCd: 0, stunCd: 0, eyeCd: 0,
      alive: true, side: 'foe', idx: i
    });
  }
  return out;
}

/* 🎲 적 이름·이모지 교체 — 순수 재미 요소(2026-12-23). 저장하지 않는 메모리 시드다.
   ENEMY_ADJ × ENEMY_POOL = 100×80 = 8,000가지 조합에서 이름·이모지만 새로 뽑는다.
   HP·maxHP·ATK·보스 왕관·인원 수는 buildEnemyFighters 가 시드와 무관하게 그대로 계산한다. */
let enemySkinSeed = 0;

/* 직전과 비교해 모든 적의 이름·이모지가 달라졌는지 */
function enemySkinsAllChanged(before, after) {
  if (!before || before.length !== after.length) return true;
  for (let i = 0; i < before.length; i++) {
    if (before[i].name === after[i].name && before[i].icon === after[i].icon) return false;
  }
  return true;
}

/* 버튼이 잠겨야 하는 순간: 전투 진행 중 · 연속 도전 중 · 스킵 연출 중 */
function enemyRerollLocked() {
  return !!(battle && battle.running) || !!battleAuto || !!battleSkipBusy ||
    ((typeof battleAutoStopPending === 'function') && battleAutoStopPending());
}

/* 시드를 1씩 올려, 모든 적의 이름·이모지가 직전과 달라지는 조합이 나올 때까지 다시 뽑는다 */
function rerollEnemySkins() {
  if (enemyRerollLocked()) return false;
  const st = getStage(pve.stage);
  const before = buildEnemyFighters(st);
  for (let tries = 0; tries < 64; tries++) {
    enemySkinSeed = (enemySkinSeed + 1) >>> 0;
    if (enemySkinSeed === 0) enemySkinSeed = 1;
    const after = buildEnemyFighters(st);
    if (enemySkinsAllChanged(before, after)) return true;
  }
  return true;
}

/* ============ 전투 ============ */
/* 연출 템포 — 답답하지 않게, 다만 타격이 읽힐 만큼만 */
const BATTLE_OPEN_MS = 430;    /* 전투 개시 → 1턴 */
const BATTLE_TURN_MS = 360;    /* 아군 공격 → 적 공격 */
const BATTLE_ROUND_MS = 450;   /* 한 라운드 → 다음 라운드 */
const AUTO_NEXT_MS = 880;      /* 연속 도전: 승리 → 다음 스테이지 */
let battleAutoFillNote = null; /* 연속 도전 중 새 유물 칸이 채워졌을 때, 다음 전투가 시작될 때 알릴 문구 */
/* 다른 탭을 보는 동안 백그라운드로 도는 전투에서는 화면 연출·효과음을 생략한다 (20261224-2).
   전투 상태·로그·승패·보상은 그대로 처리된다. */
function bTone(freq, dur, type) { if (battleFxVisible()) playTone(freq, dur, type); }
function bFx(colors, count) { if (battleFxVisible()) spawnParticles(colors, count); }
function bFlash() { if (battleFxVisible()) flashScreen(); }
let autoDeckDue = false;   /* 전투 중에 뽑은 새 카드가 있어, 판이 끝난 뒤 다음 판 전에 자동 배치를 적용해야 함 */

/* 지금 전투가 진행 중이거나 연속 도전이 이어지고 있는지 (전투 사이 880ms 빈틈 포함).
   연속 도전 중에는 다음 판이 곧바로 시작되므로 덱·유물·환생 같은 편성 변경을 막는다 (20261224-2). */
function battleInProgress() {
  return !!(battle && battle.running) || !!battleAuto ||
    ((typeof battleAutoStopPending === 'function') && battleAutoStopPending());
}

function bHasRelic(id) { return !!(battle && battle.relics && battle.relics.indexOf(id) >= 0); }
function bRelicLv(id) { return (battle && battle.relicMeta && battle.relicMeta[id]) ? battle.relicMeta[id].lv : 0; }
function bRelicGrade(id) { return (battle && battle.relicMeta && battle.relicMeta[id]) ? battle.relicMeta[id].grade : 1; }

/* 장착 유물의 지금 레벨·등급 수치 (신규 10종이 여러 수치를 쓰므로 짧게) */
function bRelicVal(id, stat) {
  const def = RELIC_BY_ID[id];
  if (!def || typeof def[stat] !== 'function') return 0;
  return def[stat](bRelicLv(id), bRelicGrade(id));
}

/* 🔥 꺼지지 않는 불꽃 : 5턴부터 아군이 가하는 모든 피해 배율 (공격·유물 피해 공통) */
function allyDmgMult() {
  if (bHasRelic('torch') && battle && battle.round >= TORCH_FROM_TURN) return 1 + bRelicVal('torch', 'pct');
  return 1;
}

/* 아군 ATK 다시 계산 — 기준 ATK × (종 중첩) × (계승석 중첩) × (혼돈 이번 턴 증폭).
   종·계승석·혼돈이 서로 덮어쓰지 않도록 한 곳에서만 ATK 를 만든다. */
function recalcAllyAtk(f) {
  if (!f) return;
  const base = (f.baseAtk != null) ? f.baseAtk : f.atk;
  let mult = 1;
  if (bHasRelic('horn')) mult *= 1 + bRelicVal('horn', 'pct') * (battle.hornStacks || 0);
  if (bHasRelic('heirloom')) mult *= 1 + bRelicVal('heirloom', 'pct') * (f.heirloomStacks || 0);
  mult *= (f.chaosMult || 1);
  f.atk = Math.max(1, Math.round(base * mult));
  syncFighterDom(f);
}

function startBattle() {
  if (battle && battle.running) return;
  if (firstPullLocked()) { toast('🎴 먼저 카드를 뽑아 보세요!'); return; }   /* 2026-12-28(4): 첫 카드 뽑기 전 잠금 */

  const cards = deckItems();
  if (!cards.length) {
    toast('먼저 가챠로 카드를 뽑고 덱을 편성해 주세요');
    return;
  }

  /* 20261228-8: 신규 첫 튜토리얼(배치 → 자동 배치 말풍선) — 전투를 시작하면 깔끔히 완료 */
  if (typeof onboardCoachComplete === 'function') onboardCoachComplete('battle');

  const st = getStage(pve.stage);
  const eqIds = equippedRelicIds();
  const relicMeta = {};
  for (const eqId of eqIds) {
    relicMeta[eqId] = { lv: relicLv(eqId), grade: relicGradeOf(eqId) };
  }
  battle = {
    my: cards.map(function (c, i) { return makeFighter(c, 'mine', i); }),
    en: buildEnemyFighters(st),
    round: 1,
    running: true,
    timer: null,
    speed: battleSpeed,
    relics: eqIds,
    relicMeta: relicMeta,
    frozenPct: 0,
    hornStacks: 0,
    torchOn: false,
    lanternCd: 0,   /* 🕯️ 희망 촛불 — 전투마다 0으로 리셋 */
    chaosCd: 0      /* 🧪 혼돈 시약 — 전투마다 0으로 리셋 */
  };

  /* 첫 카드부터 유물 배율 전 원래 능력치를 기억한다 — 🏹 돌격 화살 계승분이 👑 황제 왕관 배율과
     곱해져 과도하게 커지지 않게, 계승은 이 원래 능력치 기준으로 더한다 */
  for (const f of battle.my) { f.origMaxHp = f.maxHp; f.origAtk = f.atk; }

  /* 👑 황제 왕관 : 전투 시작 시 아군 덱 전체 HP·ATK 증가 */
  if (bHasRelic('crown')) relicCrown();

  /* 🏹 돌격 화살 : 전투 시작 시 1번(선봉) 카드의 HP·ATK 집중 증가 (기준 ATK 를 잡기 전에) */
  const bannerPct = bHasRelic('banner') ? relicBanner() : 0;

  /* 🔔 황금 진군종 : 중첩 상승의 기준이 되는 전투 시작 ATK (왕관 배율이 붙은 뒤 값) */
  for (const f of battle.my) f.baseAtk = f.atk;

  /* 🔰 수호 엠블럼 : 전투 시작 시 아군 전원 보호막 */
  const aegisPct = bHasRelic('aegis') ? relicAegis() : 0;

  saveAll();
  renderBattle();

  const log = document.getElementById('battleLog');
  log.innerHTML = '';
  logLine('⚔️ STAGE ' + st.stage + ' 전투 개시!');
  logLine('🔷 출전: ' + cards.map(function (c) { return c.name; }).join(', '));
  for (const eqId of eqIds) {
    const def = RELIC_BY_ID[eqId];
    logLine('🏺 ' + def.icon + ' ' + def.name + ' [' + relicGradeName(eqId) + '] ' + relicLvText(eqId) + ' 장착');
  }
  if (bHasRelic('crown')) {
    logLine('👑 황제 왕관 → 아군 HP·ATK +' +
      pctText(RELIC_BY_ID.crown.pct(bRelicLv('crown'), bRelicGrade('crown'))));
    relicPulse('crown', '아군 HP·ATK +' + pctText(RELIC_BY_ID.crown.pct(bRelicLv('crown'), bRelicGrade('crown'))));
    for (const f of battle.my) goldPulse(f);
  }
  if (bHasRelic('banner')) {
    const van = battle.my[0];
    logLine('🏹 돌격 화살 → ' + (van ? van.name : '선봉') + ' HP·ATK +' + pctText(bannerPct));
    relicPulse('banner', '선봉 HP·ATK +' + pctText(bannerPct));
    if (van) goldPulse(van);
  }
  if (bHasRelic('aegis')) {
    logLine('🔰 수호 엠블럼 → 아군 전원 보호막 ' + pctText(aegisPct) + ' 부여');
    relicPulse('aegis', '아군 보호막 ' + pctText(aegisPct));
    bTone(720, 0.1, 'sine', 0.05);
  }
  bTone(440, 0.08, 'triangle', 0.06);

  /* ⚡ 번개 오브 : 전투 시작 시 적 전체 포격 */
  if (bHasRelic('lightning')) {
    relicLightning();
    if (checkBattleEnd()) return;
  }

  battle.timer = setTimeout(stepBattle, BATTLE_OPEN_MS / battle.speed);
}

function stepBattle() {
  if (!battle || !battle.running) return;

  /* 🐍 맹독 살무사 : 턴 시작마다 독 지속 피해 */
  if (bHasRelic('venom')) {
    relicVenomTick();
    if (checkBattleEnd()) return;
  }

  /* ❄️ 서리 눈꽃 : 3턴마다 냉기 */
  if (bHasRelic('hourglass') && battle.round % HOURGLASS_EVERY === 0) {
    relicHourglass();
    if (checkBattleEnd()) return;
  }

  /* ☄️ 유성 조각 : 4턴마다 적 전체 유성 */
  if (bHasRelic('meteor') && battle.round % METEOR_EVERY === 0) {
    relicMeteor();
    if (checkBattleEnd()) return;
  }

  /* 🔥 꺼지지 않는 불꽃 : 5턴 진입을 한 번만 알린다 */
  if (bHasRelic('torch') && !battle.torchOn && battle.round >= TORCH_FROM_TURN) {
    battle.torchOn = true;
    logLine('🔥 꺼지지 않는 불꽃 → ' + TORCH_FROM_TURN + '턴부터 아군 전원 피해 +' +
      pctText(bRelicVal('torch', 'pct')));
    relicPulse('torch', '아군 피해 +' + pctText(bRelicVal('torch', 'pct')));
  }

  /* 🧪 혼돈 시약 : 매 턴 시작 시 확률로 그 턴 아군 ATK 증폭 */
  if (bHasRelic('chaos')) relicChaosTick();

  /* 🔔 황금 진군종 : 매 턴 아군 ATK 누적 상승 */
  if (bHasRelic('horn')) relicHornTick();

  attackOnce('mine');
  if (checkBattleEnd()) return;

  battle.timer = setTimeout(function () {
    if (!battle || !battle.running) return;
    attackOnce('foe');
    if (checkBattleEnd()) return;
    /* 🌿 푸른 치유초 : 턴 종료 시 아군 전원 회복 */
    if (bHasRelic('regen')) relicRegenTick();
    /* 🕯️ 희망 촛불 : 턴 종료 시 확률로 아군 전원 추가 회복 */
    if (bHasRelic('lantern')) relicLanternTick();
    /* 🧪 혼돈 시약 : 이번 턴 증폭은 턴이 끝나면 풀린다 */
    if (bHasRelic('chaos')) relicChaosClear();
    battle.round += 1;
    const rt = document.getElementById('roundText');
    if (rt) rt.textContent = 'ROUND ' + battle.round;
    battle.timer = setTimeout(stepBattle, BATTLE_ROUND_MS / battle.speed);
  }, BATTLE_TURN_MS / battle.speed);
}

function markDead(f, bySide, freq) {
  if (!f || f.hp > 0 || !f.alive) return false;

  /* 💠 영혼 계승석 : 쓰러질 때마다 남은 아군 전원 ATK 증가
     — 부활(소생하는 별)로 다시 일어났다가 또 쓰러질 때도 1중첩으로 세고, 쓰러지는 카드 본인은 제외한다 */
  if (f.side === 'mine' && battle && bHasRelic('heirloom')) relicHeirloom(f);

  /* 🌟 소생하는 별 : 아군 카드가 쓰러질 때마다 등급별 최대 횟수까지 (일반·고급 1 · 희귀·영웅 2 · 전설 3회) */
  if (f.side === 'mine' && battle && bHasRelic('phoenix')) {
    const maxRev = RELIC_BY_ID.phoenix.revives(bRelicLv('phoenix'), bRelicGrade('phoenix'));
    const used = f.reviveUsed || 0;
    if (used < maxRev) {
      f.reviveUsed = used + 1;
      const pct = RELIC_BY_ID.phoenix.pct(bRelicLv('phoenix'), bRelicGrade('phoenix'));
      f.hp = Math.max(1, Math.round(f.maxHp * pct));
      f.alive = true;
      const revTxt = '(' + f.reviveUsed + '/' + maxRev + '회)';
      const rel = fighterDom(f);
      if (rel) rel.classList.remove('dead');
      syncFighterDom(f);
      spawnFloat(f, '🌟 +' + fmt(f.hp), 'heal');
      relicPulse('phoenix', '최대 HP ' + Math.round(pct * 100) + '% 부활 ' + revTxt);
      goldPulse(f);
      logLine('🌟 소생하는 별 → ' + f.name + ' 최대 HP ' + Math.round(pct * 100) + '% 부활 ' + revTxt);
      bTone(980, 0.14, 'sine', 0.06);
      return false;
    }
  }

  f.alive = false;
  const el = fighterDom(f);
  if (el) el.classList.add('dead');
  logLine('💀 ' + f.name + ' 쓰러졌다!');
  bFx(bySide === 'mine' ? ['#d8b06a', '#ffffff', '#c2686b'] : ['#d4d4d8', '#b4a8d0'], 24);
  bTone(freq || 620, 0.08, 'square', 0.05);

  /* 💣 시한 자폭탄 : 아군 카드가 쓰러질 때 적 전체에 그 카드 최대 HP의 N% 폭발 */
  if (f.side === 'mine' && battle && bHasRelic('ember')) relicEmber(f);
  /* 🏹 돌격 화살 : 쓰러진 선봉·계승자의 증가분 절반을 다음 아군이 계승 */
  if (f.side === 'mine' && battle && bHasRelic('banner')) relicBannerInherit(f);
  return true;
}

/* ⚡ 번개 오브 : 전투 시작 시 적 전체에게 덱 총 ATK의 N% */
function relicLightning() {
  if (!battle) return;
  const totalAtk = battle.my.reduce(function (s, f) { return s + f.atk; }, 0);
  const pct = RELIC_BY_ID.lightning.pct(bRelicLv('lightning'), bRelicGrade('lightning'));
  const dmg = Math.max(1, Math.round(totalAtk * pct * allyDmgMult()));
  const targets = battle.en.filter(function (f) { return f.alive; });
  if (!targets.length) return;
  relicPulse('lightning', '적 전체 ' + fmt(dmg));
  for (const target of targets) {
    target.hp = Math.max(0, target.hp - dmg);
    syncFighterDom(target);
    spawnFloat(target, '⚡ -' + fmt(dmg), 'relic');
    goldPulse(target);
  }
  logLine('⚡ 번개 오브 → 적 전체 ' + fmt(dmg) + ' 번개 피해');
  bTone(1180, 0.1, 'square', 0.06);
  arenaKick();
  for (const target of targets) markDead(target, 'mine', 980);
}

/* ❄️ 서리 눈꽃 : 3턴마다 냉기 피해 + 적 다음 공격 감소 */
function relicHourglass() {
  if (!battle) return;
  const totalAtk = battle.my.reduce(function (s, f) { return s + f.atk; }, 0);
  const dmg = Math.max(1, Math.round(totalAtk * RELIC_BY_ID.hourglass.pct(bRelicLv('hourglass'), bRelicGrade('hourglass')) * allyDmgMult()));
  const freezePct = RELIC_BY_ID.hourglass.freeze(bRelicLv('hourglass'), bRelicGrade('hourglass'));
  const target = battle.en.find(function (f) { return f.alive; });
  if (!target) return;
  target.hp = Math.max(0, target.hp - dmg);
  battle.frozenPct = freezePct;
  syncFighterDom(target);
  spawnFloat(target, '❄️ -' + fmt(dmg), 'frost');
  relicPulse('hourglass', fmt(dmg) + ' 냉기');
  goldPulse(target);
  logLine('❄️ 서리 눈꽃 → ' + target.name + ' ' + fmt(dmg) + ' 냉기 · 적 다음 공격 -' +
    Math.round(freezePct * 100) + '%');
  bTone(520, 0.12, 'sine', 0.05);
  markDead(target, 'mine', 760);
}

/* 👑 황제 왕관 : 전투 시작 시 아군 덱 전체 HP·ATK 증가 */
function relicCrown() {
  if (!battle) return 0;
  const pct = RELIC_BY_ID.crown.pct(bRelicLv('crown'), bRelicGrade('crown'));
  for (const f of battle.my) {
    const maxHp = Math.max(1, Math.round(f.maxHp * (1 + pct)));
    f.maxHp = maxHp;
    f.hp = maxHp;
    f.atk = Math.max(1, Math.round(f.atk * (1 + pct)));
  }
  return pct;
}

/* 🏹 돌격 화살 : 전투 시작 시 1번(선봉) 카드의 HP·ATK 집중 증가 */
function relicBanner() {
  if (!battle) return 0;
  const van = battle.my.find(function (f) { return f.alive; });
  if (!van) return 0;
  const pct = RELIC_BY_ID.banner.pct(bRelicLv('banner'), bRelicGrade('banner'));
  van.maxHp = Math.max(1, Math.round(van.maxHp * (1 + pct)));
  van.hp = van.maxHp;
  van.atk = Math.max(1, Math.round(van.atk * (1 + pct)));
  van.bannerCarrier = true;   /* 이 카드가 지금 돌격 화살 증가분을 들고 있다 */
  van.bannerDepth = 0;        /* 0 = 선봉(원래 증가분), 1·2 = 계승 */
  syncFighterDom(van);
  spawnFloat(van, '🏹 HP·ATK +' + pctText(pct), 'relic');
  return pct;
}

/* 🏹 돌격 화살 계승 : 선봉(또는 계승자)이 쓰러지면 그 증가분의 절반을 다음 아군이 이어받는다.
   · 계승분은 원래 능력치(왕관 전) 기준으로 더한다 — 👑 황제 왕관과 같이 써도 곱해지지 않음
   · 카드마다 계승은 1번만(부활 후 다시 쓰러져도 또 받지 않음) · 계승 깊이 최대 2(카드 3장) */
function relicBannerInherit(dead) {
  if (!battle || !dead || !dead.bannerCarrier) return 0;
  dead.bannerCarrier = false;
  const depth = dead.bannerDepth || 0;
  if (depth >= BANNER_INHERIT_MAX) return 0;
  const next = battle.my.find(function (f) { return f.alive && f !== dead && !f.bannerReceived; });
  if (!next) return 0;
  const basePct = RELIC_BY_ID.banner.pct(bRelicLv('banner'), bRelicGrade('banner'));
  const pct = basePct * Math.pow(BANNER_INHERIT, depth + 1);
  const addHp = Math.max(1, Math.round((next.origMaxHp || next.maxHp) * pct));
  const addAtk = Math.max(1, Math.round((next.origAtk || next.atk) * pct));
  next.maxHp += addHp;
  next.hp += addHp;
  next.baseAtk = Math.max(1, (next.baseAtk != null ? next.baseAtk : next.atk) + addAtk);
  next.bannerReceived = true;
  next.bannerCarrier = true;
  next.bannerDepth = depth + 1;
  recalcAllyAtk(next);
  syncFighterDom(next);
  spawnFloat(next, '🏹 HP·ATK +' + pctText(pct), 'relic');
  goldPulse(next);
  relicPulse('banner', next.name + ' 계승 HP·ATK +' + pctText(pct));
  logLine('🏹 돌격 화살 → ' + next.name + ' 계승! HP·ATK +' + pctText(pct) + ' (' + dead.name + '의 증가분 절반)');
  return pct;
}

/* 보호막 → HP 순으로 피해 적용 (신규 유물 공통) */
function relicDeal(target, amount) {
  if (!target) return 0;
  const abs = Math.min(target.shield || 0, amount);
  if (abs > 0) target.shield = (target.shield || 0) - abs;
  const hpDmg = amount - abs;
  target.hp = Math.max(0, target.hp - hpDmg);
  return hpDmg;
}

/* 🔰 수호 엠블럼 : 전투 시작 시 아군 전원에게 최대 HP의 N% 보호막 */
function relicAegis() {
  if (!battle) return 0;
  const pct = RELIC_BY_ID.aegis.pct(bRelicLv('aegis'), bRelicGrade('aegis'));
  for (const f of battle.my) {
    const amt = Math.max(1, Math.round(f.maxHp * pct));
    f.shield = (f.shield || 0) + amt;
    syncFighterDom(f);
    spawnFloat(f, '🔰 +' + fmt(amt), 'shield');
  }
  return pct;
}

/* ☄️ 유성 조각 : 4턴마다 적 전체에게 덱 총 ATK의 N% */
function relicMeteor() {
  if (!battle) return 0;
  const totalAtk = battle.my.reduce(function (s, f) { return s + f.atk; }, 0);
  const pct = RELIC_BY_ID.meteor.pct(bRelicLv('meteor'), bRelicGrade('meteor'));
  const dmg = Math.max(1, Math.round(totalAtk * pct * allyDmgMult()));
  const targets = battle.en.filter(function (f) { return f.alive; });
  if (!targets.length) return 0;
  relicPulse('meteor', '적 전체 ' + fmt(dmg));
  for (const target of targets) {
    relicDeal(target, dmg);
    syncFighterDom(target);
    spawnFloat(target, '☄️ -' + fmt(dmg), 'relic');
    goldPulse(target);
  }
  logLine('☄️ 유성 조각 → 적 전체 ' + fmt(dmg) + ' 유성 피해');
  bTone(880, 0.1, 'triangle', 0.05);
  arenaKick();
  for (const target of targets) markDead(target, 'mine', 860);
  return dmg;
}

/* 🔔 황금 진군종 : 매 턴 아군 전원 ATK 누적 상승 (최대 5중첩) */
function relicHornTick() {
  if (!battle) return 0;
  if ((battle.hornStacks || 0) >= HORN_MAX) return 0;
  const pct = RELIC_BY_ID.horn.pct(bRelicLv('horn'), bRelicGrade('horn'));
  battle.hornStacks = (battle.hornStacks || 0) + 1;
  for (const f of battle.my) recalcAllyAtk(f);
  relicPulse('horn', '아군 ATK +' + pctText(pct * battle.hornStacks) + ' (' + battle.hornStacks + '/' + HORN_MAX + ')');
  logLine('🔔 황금 진군종 → 아군 ATK +' + pctText(pct) + ' · ' + battle.hornStacks + '/' + HORN_MAX +
    '중첩 (합계 +' + pctText(pct * battle.hornStacks) + ')');
  bTone(600, 0.08, 'triangle', 0.04);
  return pct;
}

/* 🌿 푸른 치유초 : 매 턴 종료 시 살아 있는 아군 전원 회복 */
function relicRegenTick() {
  if (!battle) return 0;
  const pct = RELIC_BY_ID.regen.pct(bRelicLv('regen'), bRelicGrade('regen'));
  let healed = 0;
  for (const f of battle.my) {
    if (!f.alive || f.hp >= f.maxHp) continue;
    const amt = Math.min(f.maxHp - f.hp, Math.max(1, Math.round(f.maxHp * pct)));
    if (amt <= 0) continue;
    f.hp += amt;
    healed += amt;
    syncFighterDom(f);
    spawnFloat(f, '🌿 +' + fmt(amt), 'heal');
  }
  if (healed > 0) {
    relicPulse('regen', '아군 +' + fmt(healed));
    logLine('🌿 푸른 치유초 → 아군 전원 최대 HP ' + pctText(pct) + ' 회복 (+' + fmt(healed) + ')');
    bTone(660, 0.08, 'sine', 0.04);
  }
  return healed;
}

/* 💣 시한 자폭탄 : 아군 카드가 쓰러질 때 적 전체에 그 카드 최대 HP의 N% 폭발 */
function relicEmber(f) {
  if (!battle || !f) return 0;
  const pct = RELIC_BY_ID.ember.pct(bRelicLv('ember'), bRelicGrade('ember'));
  const dmg = Math.max(1, Math.round(f.maxHp * pct * allyDmgMult()));
  const targets = battle.en.filter(function (t) { return t.alive; });
  if (!targets.length) return 0;
  relicPulse('ember', '폭발 ' + fmt(dmg));
  for (const t of targets) {
    relicDeal(t, dmg);
    syncFighterDom(t);
    spawnFloat(t, '💣 -' + fmt(dmg), 'relic');
    goldPulse(t);
  }
  logLine('💣 시한 자폭탄 → ' + f.name + ' 폭발! 적 전체 ' + fmt(dmg) + ' 피해');
  bTone(300, 0.12, 'sawtooth', 0.05);
  for (const t of targets) markDead(t, 'mine', 720);
  return dmg;
}

/* 🕯️ 희망 촛불 : 매 턴 종료 시 다친 아군(현재 HP < 최대 HP)이 있을 때만 확률로 다친 아군 전원 회복.
   · 다친 아군이 없으면 판정 자체를 하지 않는다 — 풀피일 때 헛발동으로 쿨타임을 쓰지 않음
   · 발동하면 lanternCd = LANTERN_CD(1) — 다음 1번의 턴 종료 시점은 판정 없이 1씩 줄고(1→0),
     그 다음 턴 종료 시점부터 다시 발동할 수 있다. */
function relicLanternTick() {
  if (!battle) return 0;
  if ((battle.lanternCd || 0) > 0) { battle.lanternCd -= 1; return 0; }
  const hurt = battle.my.some(function (f) { return f.alive && f.hp < f.maxHp; });
  if (!hurt) return 0;
  const chance = RELIC_BY_ID.lantern.chance(bRelicLv('lantern'), bRelicGrade('lantern'));
  if (Math.random() >= chance) return 0;
  battle.lanternCd = LANTERN_CD;
  const pct = RELIC_BY_ID.lantern.pct(bRelicLv('lantern'), bRelicGrade('lantern'));
  let healed = 0;
  let hit = 0;
  for (const f of battle.my) {
    if (!f.alive || f.hp >= f.maxHp) continue;
    const amt = Math.min(f.maxHp - f.hp, Math.max(1, Math.round(f.maxHp * pct)));
    if (amt <= 0) continue;
    f.hp += amt;
    healed += amt;
    hit += 1;
    syncFighterDom(f);
    spawnFloat(f, '🕯️ +' + fmt(amt), 'heal');
  }
  relicPulse('lantern', '다친 아군 +' + fmt(healed) + ' · 이후 ' + LANTERN_CD + '턴 쿨타임');
  if (hit > 0) {
    logLine('🕯️ 희망 촛불 → 다친 아군 전원 최대 HP ' + pctText(pct) + ' 회복 (+' + fmt(healed) + ') (이후 ' + LANTERN_CD + '턴 쿨타임)');
  }
  bTone(760, 0.09, 'sine', 0.04);
  return healed;
}

/* 🧪 혼돈 시약 : 매 턴 시작 시 확률로 그 턴 아군 전원 ATK 증폭.
   발동하면 chaosCd = 2 — 다음 2번의 턴 시작 시점은 판정 없이 1씩 줄고(2→1→0),
   3번째 턴 시작 시점부터 다시 발동할 수 있다. */
function relicChaosTick() {
  if (!battle) return 0;
  if ((battle.chaosCd || 0) > 0) { battle.chaosCd -= 1; return 0; }
  const chance = RELIC_BY_ID.chaos.chance(bRelicLv('chaos'), bRelicGrade('chaos'));
  if (Math.random() >= chance) return 0;
  battle.chaosCd = 2;
  const pct = RELIC_BY_ID.chaos.pct(bRelicLv('chaos'), bRelicGrade('chaos'));
  for (const f of battle.my) {
    if (!f.alive) continue;
    f.chaosMult = 1 + pct;
    recalcAllyAtk(f);
    spawnFloat(f, '🧪 ATK +' + pctText(pct), 'relic');
  }
  relicPulse('chaos', '이번 턴 ATK +' + pctText(pct) + ' · 이후 2턴 쿨타임');
  logLine('🧪 혼돈 시약 → 이번 턴 아군 전원 ATK +' + pctText(pct) + ' (이후 2턴 쿨타임)');
  bTone(560, 0.1, 'triangle', 0.05);
  return pct;
}

/* 🧪 혼돈 시약 : 이번 턴 증폭 해제 */
function relicChaosClear() {
  if (!battle) return;
  for (const f of battle.my) {
    if (!f.chaosMult) continue;
    f.chaosMult = 1;
    recalcAllyAtk(f);
  }
}

/* 💠 영혼 계승석 : 아군 카드가 쓰러질 때 살아 있는 아군 전원 ATK 증가 (쓰러지는 카드 본인은 제외) */
function relicHeirloom(dead) {
  if (!battle) return 0;
  const pct = RELIC_BY_ID.heirloom.pct(bRelicLv('heirloom'), bRelicGrade('heirloom'));
  let n = 0;
  let capped = false;
  for (const f of battle.my) {
    if (!f.alive || f === dead) continue;
    const cur = f.heirloomStacks || 0;
    if (cur >= HEIRLOOM_MAX) { capped = true; continue; }
    f.heirloomStacks = cur + 1;
    recalcAllyAtk(f);
    spawnFloat(f, '💠 ATK +' + pctText(pct), 'relic');
    goldPulse(f);
    n += 1;
  }
  if (n > 0) {
    relicPulse('heirloom', '아군 ATK +' + pctText(pct));
    logLine('💠 영혼 계승석 → ' + (dead ? dead.name : '아군') + '의 의지! 살아 있는 아군 ' + n +
      '명 ATK +' + pctText(pct) + (capped ? ' (최대 ' + HEIRLOOM_MAX + '중첩)' : ''));
    bTone(820, 0.12, 'triangle', 0.05);
  }
  return n;
}

/* ⚙️ 가속 톱니바퀴 : 매 2턴마다 덱 총 ATK의 N% 만큼 적 선봉에게 추가 공격 1회
   (2026-12-27: 선봉 1장 ATK 기준 → 덱 총 ATK 기준 — 서리 눈꽃·유성과 같은 기준으로 통일) */
function relicClockwork() {
  if (!battle) return 0;
  const target = battle.en.find(function (f) { return f.alive; });
  if (!target) return 0;
  const totalAtk = battle.my.reduce(function (s, f) { return s + f.atk; }, 0);
  const pow = RELIC_BY_ID.clockwork.pow(bRelicLv('clockwork'), bRelicGrade('clockwork'));
  const dmg = Math.max(1, Math.round(totalAtk * pow * (0.9 + Math.random() * 0.2) * allyDmgMult()));
  const absorbed = Math.min(target.shield || 0, dmg);
  relicDeal(target, dmg);
  syncFighterDom(target);
  spawnFloat(target, '⚙️ -' + fmt(dmg), 'relic');
  relicPulse('clockwork', fmt(dmg) + ' 추가 공격');
  goldPulse(target);
  logLine('⚙️ 가속 톱니바퀴 → 덱 총 ATK ' + pctText(pow) + ' 추가 공격! ' + target.name + ' -' + fmt(dmg) +
    (absorbed ? ' 🛡' + fmt(absorbed) + ' 흡수' : ''));
  bTone(900, 0.08, 'square', 0.05);
  markDead(target, 'mine', 900);
  return dmg;
}

/* 🐍 맹독 살무사 : 턴 시작마다 중첩된 독 지속 피해 */
function relicVenomTick() {
  if (!battle) return;
  const totalAtk = battle.my.reduce(function (s, f) { return s + f.atk; }, 0);
  const pct = RELIC_BY_ID.venom.pct(bRelicLv('venom'), bRelicGrade('venom'));
  let ticked = 0;
  for (const f of battle.en) {
    if (!f.alive || !((f.poison || 0) > 0)) continue;
    const dmg = Math.max(1, Math.round(totalAtk * pct * f.poison));
    f.hp = Math.max(0, f.hp - dmg);
    syncFighterDom(f);
    spawnFloat(f, '🐍 -' + fmt(dmg), 'frost');
    logLine('🐍 맹독 살무사 → ' + f.name + ' 독 ' + f.poison + '중첩 · ' + fmt(dmg) + ' 지속 피해');
    ticked++;
    markDead(f, 'mine', 700);
  }
  if (ticked) bTone(420, 0.1, 'sawtooth', 0.04);
}

function attackOnce(side) {
  if (!battle || !battle.running) return;
  const atkList = side === 'mine' ? battle.my : battle.en;
  const defList = side === 'mine' ? battle.en : battle.my;
  const attacker = atkList.find(function (f) { return f.alive; });
  const defender = defList.find(function (f) { return f.alive; });
  if (!attacker || !defender) return;

  const isMine = side === 'mine';

  /* 💫 아찔한 별빛 : 기절 중인 적은 이번 턴 행동 불가.
     stunCd 는 기절 턴에도 1 줄어 3→2, 이후 면역 턴마다 1씩 줄어 2→1→0 (기절 후 정확히 2턴 면역) */
  if (!isMine && (attacker.stun || 0) > 0) {
    attacker.stun -= 1;
    if ((attacker.stunCd || 0) > 0) attacker.stunCd -= 1;
    syncFighterDom(attacker);
    spawnFloat(attacker, '💫 기절', 'relic');
    logLine('💫 ' + attacker.name + ' 기절 — 이번 턴 공격 불가' +
      (attacker.stunCd > 0 ? ' (면역 ' + attacker.stunCd + '턴 남음)' : ''));
    bTone(320, 0.08, 'square', 0.04);
    return;
  }
  /* 기절이 아닌 일반 적 턴에도 면역 카운트는 1 감소한다 */
  if (!isMine && (attacker.stunCd || 0) > 0) attacker.stunCd -= 1;

  /* 🌀 신기루 소용돌이 : 아군 카드가 공격받을 때 확률로 그 공격을 완전히 회피 (피해 0).
     회피에 성공하면 dodgeCd = 2 — 다음 피격 2회 동안은 회피하지 못하고, 피격 1회마다 1씩 줄어든다 */
  let dodged = false;
  if (!isMine && bHasRelic('cloak')) {
    if ((defender.dodgeCd || 0) === 0) {
      if (Math.random() < RELIC_BY_ID.cloak.chance(bRelicLv('cloak'), bRelicGrade('cloak'))) {
        defender.dodgeCd = 2;
        dodged = true;
      }
    } else {
      defender.dodgeCd -= 1;
    }
  }
  if (dodged) {
    const aEl = fighterDom(attacker);
    if (aEl && battleFxVisible()) {
      aEl.classList.remove('attacking');
      void aEl.offsetWidth;
      aEl.classList.add('attacking');
      setTimeout(function () { aEl.classList.remove('attacking'); }, 340);
    }
    spawnFloat(defender, '🌀 회피', 'relic');
    relicPulse('cloak', '완전 회피 · 다음 2회 불가');
    logLine('🌀 신기루 소용돌이 → ' + defender.name + ' ' + attacker.name + '의 공격 완전 회피 (피해 0 · 다음 2회 회피 불가)');
    bTone(1240, 0.07, 'sine', 0.04);
    return;
  }

  /* 💥 광폭 일격 : 아군 공격 치명타 확률/배율 교체 */
  const berserkOn = isMine && bHasRelic('berserk');
  const critRate = berserkOn
    ? RELIC_BY_ID.berserk.chance(bRelicLv('berserk'), bRelicGrade('berserk'))
    : 0.15;
  const critMult = berserkOn ? RELIC_BY_ID.berserk.mult(bRelicLv('berserk'), bRelicGrade('berserk')) : 1.8;
  const crit = Math.random() < critRate;
  let dmg = Math.max(1, Math.round(attacker.atk * (0.9 + Math.random() * 0.2) * (crit ? critMult : 1)));

  let frozen = false;
  if (!isMine && battle.frozenPct > 0) {
    dmg = Math.max(1, Math.round(dmg * (1 - battle.frozenPct)));
    battle.frozenPct = 0;
    frozen = true;
  }

  /* 🎯 백발백중 과녁 : 확률 정밀 타격 — 그 공격의 피해 증가 */
  let sniperHit = false;
  if (isMine && bHasRelic('sniper') &&
      Math.random() < RELIC_BY_ID.sniper.chance(bRelicLv('sniper'), bRelicGrade('sniper'))) {
    dmg = Math.max(1, Math.round(dmg * (1 + RELIC_BY_ID.sniper.bonus(bRelicLv('sniper'), bRelicGrade('sniper')))));
    sniperHit = true;
  }

  /* 🪓 처형자 도끼 : HP 50% 이하인 적을 공격할 때 피해 증가 */
  let execHit = false;
  if (isMine && bHasRelic('executioner') && defender.hp <= defender.maxHp * EXECUTION_HP) {
    dmg = Math.max(1, Math.round(dmg * (1 + RELIC_BY_ID.executioner.pct(bRelicLv('executioner'), bRelicGrade('executioner')))));
    execHit = true;
  }

  /* 🧱 난공불락 성벽 : 아군이 받는 모든 피해 고정 감소 */
  let fortCut = false;
  if (!isMine && bHasRelic('fortress')) {
    dmg = Math.max(1, Math.round(dmg * (1 - RELIC_BY_ID.fortress.pct(bRelicLv('fortress'), bRelicGrade('fortress')))));
    fortCut = true;
  }

  /* 🔥 꺼지지 않는 불꽃 : 5턴부터 아군이 가하는 피해 확정 증가 */
  let torchHit = false;
  if (isMine) {
    const tMult = allyDmgMult();
    if (tMult > 1) {
      dmg = Math.max(1, Math.round(dmg * tMult));
      torchHit = true;
    }
  }

  /* 🧿 푸른 수호안 : 피격 시 확률로 피해 대폭 경감 (+ 아군 전원 소량 보호막).
     발동한 아군은 eyeCd = 2 — 다음 피격 2회 동안은 발동하지 못하고, 실제 피격마다 1씩 줄어든다.
     기절 스킵·회피(cloak) 성공 공격은 여기까지 오지 않으므로 eyeCd 판정·소모가 없다. */
  let eyeCut = 0;
  if (!isMine && bHasRelic('eyeguard')) {
    if ((defender.eyeCd || 0) > 0) {
      defender.eyeCd -= 1;
    } else if (Math.random() < RELIC_BY_ID.eyeguard.chance(bRelicLv('eyeguard'), bRelicGrade('eyeguard'))) {
      defender.eyeCd = 2;
      const red = RELIC_BY_ID.eyeguard.red(bRelicLv('eyeguard'), bRelicGrade('eyeguard'));
      const before = dmg;
      dmg = Math.max(1, Math.round(dmg * (1 - red)));
      eyeCut = Math.max(0, before - dmg);
    }
  }

  /* 🛡️ 강철 방패 : 이번 공격으로 HP가 40% 이하가 되거나 0이 될 상황이면, 맞기 전에 보호막을 1회 펼친다 (카드당 1회)
     — 피해를 받기 전에 확인하므로 큰 한 방에 HP 40% 선을 건너뛰어 쓰러지는 경우에도 발동하고, 이 보호막이 그 공격을 받아 낸다 */
  if (!isMine && bHasRelic('shield') && defender.alive && !defender.shieldUsed) {
    const preAbsorb = Math.min(defender.shield || 0, dmg);
    const hpAfter = defender.hp - (dmg - preAbsorb);
    if (hpAfter <= defender.maxHp * SHIELD_TRIGGER) {
      const amt = Math.max(1, Math.round(defender.maxHp * RELIC_BY_ID.shield.pct(bRelicLv('shield'), bRelicGrade('shield'))));
      defender.shield = (defender.shield || 0) + amt;
      defender.shieldUsed = true;
      syncFighterDom(defender);
      spawnFloat(defender, '🛡 +' + fmt(amt), 'shield');
      relicPulse('shield', '+' + fmt(amt));
      goldPulse(defender);
      logLine('🛡️ 강철 방패 → ' + defender.name + ' 보호막 ' + fmt(amt));
      bTone(640, 0.1, 'sine', 0.05);
    }
  }

  /* 🛡 보호막이 피해를 먼저 흡수 */
  let absorbed = 0;
  if ((defender.shield || 0) > 0) {
    absorbed = Math.min(defender.shield, dmg);
    defender.shield -= absorbed;
  }
  const hpDmg = dmg - absorbed;
  defender.hp = Math.max(0, defender.hp - hpDmg);

  const aEl = fighterDom(attacker);
  if (aEl && battleFxVisible()) {
    aEl.classList.remove('attacking');
    void aEl.offsetWidth;
    aEl.classList.add('attacking');
    setTimeout(function () { aEl.classList.remove('attacking'); }, 340);
  }

  syncFighterDom(defender);
  hitFx(defender, crit);

  spawnFloat(defender, '-' + fmt(dmg), crit ? 'crit' : (frozen ? 'frost' : ''));
  if (absorbed) {
    setTimeout(function () {
      if (defender.alive || defender.hp >= 0) spawnFloat(defender, '🛡 ' + fmt(absorbed), 'shield');
    }, 130);
  }

  logLine((isMine ? '🔷' : '🔺') + ' ' + attacker.name + ' → ' + defender.name +
    (crit ? (berserkOn ? ' 💥치명타!' : ' 💥크리!') : '') +
    (frozen ? ' ❄️빙결' : '') + (sniperHit ? ' 🎯정밀' : '') + (execHit ? ' 🪓처형' : '') +
    (torchHit ? ' 🔥역전' : '') + (eyeCut > 0 ? ' 🧿경감' : '') +
    (fortCut ? ' 🧱경감' : '') + ' -' + fmt(dmg) +
    (absorbed ? ' 🛡' + fmt(absorbed) + ' 흡수' : ''));

  /* 🧿 푸른 수호안 : 경감이 터지면 아군 전원에게 소량 보호막 */
  if (eyeCut > 0) {
    const sp = RELIC_BY_ID.eyeguard.shield(bRelicLv('eyeguard'), bRelicGrade('eyeguard'));
    let shieldSum = 0;
    for (const ally of battle.my) {
      if (!ally.alive) continue;
      const amt = Math.max(1, Math.round(ally.maxHp * sp));
      ally.shield = (ally.shield || 0) + amt;
      shieldSum += amt;
      syncFighterDom(ally);
      spawnFloat(ally, '🧿 +' + fmt(amt), 'shield');
    }
    relicPulse('eyeguard', '피해 -' + fmt(eyeCut) + ' · 보호막 +' + fmt(shieldSum) + ' · 다음 2회 불가');
    logLine('🧿 푸른 수호안 → 피해 ' + fmt(eyeCut) + ' 경감 · 아군 전원 보호막 +' + fmt(shieldSum) + ' (다음 2회 발동 불가)');
    bTone(700, 0.1, 'sine', 0.05);
  }

  /* 💎 거울빛 보석 : 아군 피격 시 입은 피해의 N% 를 공격한 적에게 반사 */
  if (!isMine && bHasRelic('mirror') && hpDmg > 0 && attacker.alive) {
    const reflectPct = RELIC_BY_ID.mirror.pct(bRelicLv('mirror'), bRelicGrade('mirror'));
    const reflect = Math.max(1, Math.round(hpDmg * reflectPct));
    attacker.hp = Math.max(0, attacker.hp - reflect);
    syncFighterDom(attacker);
    spawnFloat(attacker, '💎 -' + fmt(reflect), 'relic');
    relicPulse('mirror', fmt(reflect) + ' 반사');
    goldPulse(attacker);
    logLine('💎 거울빛 보석 → ' + attacker.name + ' ' + fmt(reflect) + ' 반사');
    markDead(attacker, 'mine', 900);
  }

  /* 🩸 선혈 방울 : 아군이 가한 피해의 N% 만큼 자기 HP 회복 */
  if (isMine && bHasRelic('grail') && attacker.alive) {
    const healPct = RELIC_BY_ID.grail.pct(bRelicLv('grail'), bRelicGrade('grail'));
    const heal = Math.min(attacker.maxHp - attacker.hp, Math.round(dmg * healPct));
    if (heal > 0) {
      attacker.hp += heal;
      syncFighterDom(attacker);
      spawnFloat(attacker, '🩸 +' + fmt(heal), 'heal');
      goldPulse(attacker);
      logLine('🩸 선혈 방울 → ' + attacker.name + ' +' + fmt(heal));
    }
  }

  /* 🐍 맹독 살무사 : 아군 공격 시 적에게 독 중첩 부여 */
  if (isMine && bHasRelic('venom') && defender.alive) {
    defender.poison = Math.min(VENOM_MAX, (defender.poison || 0) + 1);
    syncFighterDom(defender);
    logLine('🐍 맹독 살무사 → ' + defender.name + ' 독 ' + defender.poison + '중첩' +
      (defender.poison >= VENOM_MAX ? ' (최대)' : ''));
  }

  /* 💫 아찔한 별빛 : 아군 공격 시 확률로 적 1턴 기절 — 기절 중이거나 면역(stunCd) 중인 적은 재기절 불가 */
  if (isMine && bHasRelic('hammer') && defender.alive &&
      (defender.stun || 0) === 0 && (defender.stunCd || 0) === 0 &&
      Math.random() < RELIC_BY_ID.hammer.chance(bRelicLv('hammer'), bRelicGrade('hammer'))) {
    defender.stun = 1;
    defender.stunCd = 3;
    syncFighterDom(defender);
    spawnFloat(defender, '💫 기절', 'relic');
    relicPulse('hammer', '1턴 기절 · 이후 2턴 면역');
    logLine('💫 아찔한 별빛 → ' + defender.name + ' 1턴 기절 (이후 2턴 면역)');
    bTone(720, 0.08, 'square', 0.04);
  }

  /* 💀 절명 해골 : 낮은 확률로 적 현재 HP의 N% 추가 피해
     — 상한은 '공격자 ATK×3' 또는 '적 최대 HP의 12%' 중 큰 값 (2026-12-27: 후반에도 현재 HP 비례가 살아나게) */
  if (isMine && bHasRelic('scythe') && defender.alive &&
      Math.random() < RELIC_BY_ID.scythe.chance(bRelicLv('scythe'), bRelicGrade('scythe'))) {
    const cutPct = RELIC_BY_ID.scythe.pct(bRelicLv('scythe'), bRelicGrade('scythe'));
    const raw = Math.max(1, Math.round(defender.hp * cutPct));
    const cap = Math.max(1, Math.round(Math.max(attacker.atk * SCYTHE_ATK_MULT, defender.maxHp * SCYTHE_MAXHP_CAP)));
    const cut = Math.min(raw, cap);
    const capped = raw > cap;
    relicDeal(defender, cut);
    syncFighterDom(defender);
    spawnFloat(defender, '💀 -' + fmt(cut), 'relic');
    relicPulse('scythe', '현재 HP ' + pctText(cutPct) + ' · ' + fmt(cut) + (capped ? ' (상한)' : ''));
    goldPulse(defender);
    logLine('💀 절명 해골 → ' + defender.name + ' 현재 HP ' + pctText(cutPct) + ' 추가 피해 -' + fmt(cut) +
      (capped ? ' (상한 적용)' : ''));
    bTone(240, 0.14, 'sawtooth', 0.06);
    markDead(defender, 'mine', 860);
  }

  /* ⚔️ 연격 쌍검 : 확률로 같은 적(쓰러졌으면 다음 적)을 한 번 더 타격 */
  if (isMine && bHasRelic('twinsword') &&
      Math.random() < RELIC_BY_ID.twinsword.chance(bRelicLv('twinsword'), bRelicGrade('twinsword'))) {
    const t2 = defender.alive ? defender : battle.en.find(function (f) { return f.alive; });
    if (t2) {
      const d2 = Math.max(1, Math.round(dmg * TWINSWORD_HIT));
      relicDeal(t2, d2);
      syncFighterDom(t2);
      spawnFloat(t2, '⚔️ -' + fmt(d2), 'relic');
      relicPulse('twinsword', fmt(d2) + ' 추가 타격');
      goldPulse(t2);
      logLine('⚔️ 연격 쌍검 → ' + attacker.name + ' 추가 타격! ' + t2.name + ' -' + fmt(d2));
      bTone(960, 0.08, 'square', 0.05);
      markDead(t2, 'mine', 880);
    }
  }

  /* ✨ 도약 섬광 : 확률로 다른 적 1체에 그 피해의 N% 전이 */
  if (isMine && bHasRelic('chainring') &&
      Math.random() < RELIC_BY_ID.chainring.chance(bRelicLv('chainring'), bRelicGrade('chainring'))) {
    let other = null;
    for (const f of battle.en) {
      if (!f.alive || f === defender) continue;
      other = f;
      break;
    }
    if (other) {
      const cPct = RELIC_BY_ID.chainring.pct(bRelicLv('chainring'), bRelicGrade('chainring'));
      const cDmg = Math.max(1, Math.round(dmg * cPct));
      relicDeal(other, cDmg);
      syncFighterDom(other);
      spawnFloat(other, '✨ -' + fmt(cDmg), 'relic');
      relicPulse('chainring', fmt(cDmg) + ' 전이');
      goldPulse(other);
      logLine('✨ 도약 섬광 → ' + other.name + ' ' + fmt(cDmg) + ' 전이 (피해의 ' + pctText(cPct) + ')');
      bTone(1060, 0.07, 'triangle', 0.04);
      markDead(other, 'mine', 900);
    }
  }

  /* 🌪️ 몰아치는 돌풍 : 매 3턴마다 살아 있는 아군 전원이 연속 공격 1회 */
  if (isMine && bHasRelic('gale') && battle.round % GALE_EVERY === 0) {
    const galePow = RELIC_BY_ID.gale.pow(bRelicLv('gale'), bRelicGrade('gale'));
    let galeHit = 0;
    for (const ally of battle.my) {
      if (!ally.alive) continue;
      const galeTarget = battle.en.find(function (f) { return f.alive; });
      if (!galeTarget) break;
      const gDmg = Math.max(1, Math.round(ally.atk * galePow * (0.9 + Math.random() * 0.2) * allyDmgMult()));
      const gAbs = Math.min(galeTarget.shield || 0, gDmg);
      if (gAbs > 0) galeTarget.shield -= gAbs;
      galeTarget.hp = Math.max(0, galeTarget.hp - (gDmg - gAbs));
      syncFighterDom(galeTarget);
      spawnFloat(galeTarget, '🌪️ -' + fmt(gDmg), 'relic');
      goldPulse(galeTarget);
      logLine('🌪️ 몰아치는 돌풍 → ' + ally.name + ' 연속 공격! ' + galeTarget.name + ' -' + fmt(gDmg) +
        (gAbs ? ' 🛡' + fmt(gAbs) + ' 흡수' : ''));
      markDead(galeTarget, 'mine', 900);
      galeHit++;
    }
    if (galeHit) {
      relicPulse('gale', galeHit + '회 연속');
      bTone(1040, 0.09, 'square', 0.05);
    }
  }

  /* ⚙️ 가속 톱니바퀴 : 매 2턴마다 아군 선봉 추가 공격 */
  if (isMine && bHasRelic('clockwork') && battle.round % CLOCKWORK_EVERY === 0) {
    relicClockwork();
  }

  markDead(defender, side, crit ? 880 : 620);
}

function checkBattleEnd() {
  if (!battle) return true;
  const myAlive = battle.my.some(function (f) { return f.alive; });
  const enAlive = battle.en.some(function (f) { return f.alive; });
  if (!enAlive) { finishBattle(true); return true; }
  if (!myAlive) { finishBattle(false); return true; }
  return false;
}

/* ============ ⏭️ 전투 스킵 — 최악의 난수에서도 100% 이기는 판만 ============
   실제 전투(attackOnce)의 피해식만 그대로 가져와, 아군에게 불리한 극단값으로만 계산한다.
   · 아군 공격: 매턴 최저 난수(0.9배) · 치명타 없음
   · 적 공격: 매턴 최고 난수(1.1배) · 항상 치명타(1.8배)
   · 장착 유물 효과·치명타·회피·치유·보호막·부활·반사·확률 발동은 전부 뺀다
     (장착 유물은 아군에게만 유리하게 작용하므로, 이 조건에서 이기면 실제 전투도 반드시 이긴다).
   적·아군 모두 첫 살아 있는 카드부터 차례로 공격하는 실제 순서(아군 선공)를 그대로 따른다. */
const BATTLE_SKIP_MAX_ROUNDS = 2000;

function battleWorstCaseWin(stageNum) {
  const cards = deckItems();
  if (!cards.length) return false;
  const st = getStage(stageNum || pve.stage);
  const my = cards.map(function (c, i) { return makeFighter(c, 'mine', i); });
  const en = buildEnemyFighters(st);
  const alive = function (list) { return list.some(function (f) { return f.alive; }); };
  const first = function (list) { for (const f of list) { if (f.alive) return f; } return null; };
  let guard = 0;
  while (guard++ < BATTLE_SKIP_MAX_ROUNDS) {
    const a = first(my), d = first(en);
    if (!a || !d) break;
    d.hp = Math.max(0, d.hp - Math.max(1, Math.round(a.atk * 0.9)));
    if (d.hp <= 0) d.alive = false;
    if (!alive(en)) return true;
    const ea = first(en), ed = first(my);
    if (!ea || !ed) break;
    ed.hp = Math.max(0, ed.hp - Math.max(1, Math.round(ea.atk * 1.1 * 1.8)));
    if (ed.hp <= 0) ed.alive = false;
    if (!alive(my)) return false;
  }
  return !alive(en);
}

let battleSkipBusy = false;

function battleSkipAvailable() {
  if (battleSkipBusy) return false;
  if (!deckItems().length) return false;
  return battleWorstCaseWin(pve.stage);
}

/* ⏭️ 전투 스킵 실행 — 보상·기록·통계는 일반 승리와 똑같이 finishBattle(true) 로 처리한다. */
function skipBattle() {
  if (!battleSkipAvailable()) return false;
  let foes;
  if (battle && battle.running) {
    clearTimeout(battle.timer);
    battle.running = false;      /* 진행 중이던 턴 예약을 모두 무효화 */
    foes = (battle.en && battle.en.length) ? battle.en : buildEnemyFighters(getStage(pve.stage));
  } else {
    foes = buildEnemyFighters(getStage(pve.stage));
    battle = { my: [], en: foes, round: 1, running: false, timer: null, speed: battleSpeed, relics: [], relicMeta: {},
               lanternCd: 0, chaosCd: 0 };
  }
  battleSkipBusy = true;
  for (const f of foes) {
    f.hp = 0;
    f.alive = false;
    const el = (typeof fighterDom === 'function') ? fighterDom(f) : null;
    if (el) el.classList.add('dead');
  }
  if (typeof battleSkipFx === 'function') battleSkipFx(foes);
  if (typeof updateFightButtonUI === 'function') updateFightButtonUI();   /* 연타 방지: 바로 비활성 표시 */
  setTimeout(function () {
    battleSkipBusy = false;
    finishBattle(true, true);
    if (typeof updateFightButtonUI === 'function') updateFightButtonUI();
  }, 360);
  return true;
}

/* ============ 🏺 10·20 스테이지 첫 클리어 — 늘어난 유물 칸 즉시 채움 ============
   유물 칸은 STAGE 10·20 최고 클리어에서 1→2→3 으로 열린다.
   ⚡ 자동 배치가 켜져 있으면, 이미 장착한 유물은 그대로 두고 새로 열린 빈 칸만
   다음 스테이지 기준 최적 유물로 채운다 (전투 중 여부와 상관없이 즉시).
   반환값은 이번에 새로 장착한 유물 id 배열. */
function fillUnlockedRelicSlots(maxS, nextStage) {
  if (!state.autoDeck) return [];
  const cur = equippedRelicIds();
  if (cur.length >= maxS) return [];
  if (!RELIC_IDS.some(function (rid) { return relicLv(rid) > 0; })) return [];
  const cards = deckItems();
  if (!cards.length) return [];
  const best = autoPickRelics(cards, getStage(nextStage), maxS);
  const next = cur.slice();
  for (const bid of best) {
    if (next.length >= maxS) break;
    if (next.indexOf(bid) < 0) next.push(bid);
  }
  if (next.length === cur.length) return [];
  relic.equippedList = next;
  saveRelic();
  return next.slice(cur.length);
}

function finishBattle(win, fast) {
  if (!battle) return;
  battle.running = false;
  battle.autoStopPending = false;
  clearTimeout(battle.timer);

  const stageNum = pve.stage;
  let reward = 0;
  let firstClear = false;
  let unlockedFill = [];

  if (win) {
    /* 20261228-1: 최고 스테이지·클리어 목록·슬롯 해금이 바뀌기 전에 파견 미수령분을 지금 단가로 고정 (재평가 손실 방지) */
    if (typeof dspBankAll === 'function') dspBankAll();
    pve.wins += 1;
    if (pve.cleared.indexOf(stageNum) < 0) {
      firstClear = true;
      pve.cleared.push(stageNum);
      reward = stageFirstReward(stageNum);
      state.chicken += reward;
      logLine('🏆 승리! +' + fmtChickenShort(reward) + ' 🍗');
    } else {
      logLine('🏆 승리! (이미 클리어한 스테이지)');
    }
    if (stageNum > pve.maxCleared) {
      const slotsBefore = relicUnlockedSlots();
      pve.maxCleared = stageNum;
      const slotsAfter = relicUnlockedSlots();
      if (slotsAfter > slotsBefore) unlockedFill = fillUnlockedRelicSlots(slotsAfter, stageNum + 1);
      if (state.autoDispatch) dspAutoPlace(true);
    }
    pve.stage = stageNum + 1;
    bFx(['#d8b06a', '#d4d4d8', '#b4a8d0', '#ffffff'], 120);
    bTone(988, 0.3, 'sine', 0.14);
    bFlash();
    const rt = document.getElementById('roundText');
    if (rt) rt.textContent = 'WIN';
  } else {
    pve.losses += 1;
    logLine('💀 패배… 덱을 강화해 다시 도전하자.');
    bTone(180, 0.35, 'sawtooth', 0.08);
    const rt = document.getElementById('roundText');
    if (rt) rt.textContent = 'LOSE';
  }

  saveAll();

  /* 2026-12-28(7): 1회차(prestige.count === 0)에서 첫 해금 안내가 뜨는 승리라면,
     안내를 놓치고 지나치지 않도록 연속 도전을 깔끔하게 멈추고 결과 창을 띄운다.
     환생 1회 이상은 해금 안내가 없으므로 여기서 절대 멈추지 않는다. */
  const autoPausedForUnlock = !!(battleAuto && win && firstClear &&
    (prestige.count || 0) === 0 && stageUnlockEntries(stageNum).length > 0);
  if (autoPausedForUnlock) battleAutoOff('unlock');

  /* 🔁 연속 도전: 이기면 결과 모달 없이 짧게 알리고 바로 다음 스테이지,
     지면 멈춘다 — 단 ♻️ 패배시 재도전이 켜져 있으면 같은 스테이지에 다시 도전한다 */
  if (battleAuto) {
    if (win) {
      battleAutoRetries = 0;
      battleAutoStreak += 1;
      toast('🏆 STAGE ' + stageNum + ' 클리어' +
        (reward > 0 ? ' ·\u00A0+' + fmtChickenShort(reward) + '\u00A0🍗' : '') + ' · 다음 스테이지');
      /* 새 유물 칸은 토스트를 짧게 유지하려고 다음 전투가 시작될 때 따로 알린다 */
      battleAutoFillNote = unlockedFill.length
        ? '🏺 유물 ' + relicUnlockedSlots() + '번째 칸 자동 장착'
        : null;
      updateAutoBattleUI();
      if (battleAutoTimer) { clearTimeout(battleAutoTimer); battleAutoTimer = null; }
      battleAutoTimer = setTimeout(function () {
        battleAutoTimer = null;
        if (!battleAuto) { battleAutoFillNote = null; return; }
        renderAll();
        if (battleAutoFillNote) { toast(battleAutoFillNote); battleAutoFillNote = null; }
        battleAutoStep();
      }, AUTO_NEXT_MS);
      return;
    }
    if (battleRetryOnLose) {
      battleAutoRetries += 1;
      battleAutoStreak = 0;
      toast('💀 패배 · STAGE ' + stageNum + ' 재도전 ' + battleAutoRetries + '연패');
      updateAutoBattleUI();
      if (battleAutoTimer) { clearTimeout(battleAutoTimer); battleAutoTimer = null; }
      battleAutoTimer = setTimeout(function () {
        battleAutoTimer = null;
        if (!battleAuto) { battleAutoFillNote = null; return; }
        renderAll();
        battleAutoStep();
      }, AUTO_NEXT_MS);
      return;
    }
    battleAutoOff('lose');
    battleResultTimer = setTimeout(function () {
      battleResultTimer = null;
      if (battle && battle.running) return;
      flushAutoDeckDue();
      presentBattleResult(false, 0, false, stageNum);
      renderAll();
    }, 460);
    return;
  }

  /* ⏭️ 스킵 종료: 클리어 팝업을 빼고 토스트만 띄운 뒤 다음 스테이지 대기 화면으로 이동한다.
     연속 도전이 켜져 있으면 위의 연속 도전 흐름을 그대로 따른다 (자동으로 다음 판 시작). */
  updateAutoBattleUI();
  if (fast && win && !autoPausedForUnlock) {
    toast('🏆 STAGE ' + stageNum + ' 클리어' +
      (reward > 0 ? ' ·\u00A0+' + fmtChickenShort(reward) + '\u00A0🍗' : '') +
      (unlockedFill.length ? ' · 🏺 유물 ' + relicUnlockedSlots() + '번째 칸 자동 장착' : ''));
    battleResultTimer = setTimeout(function () {
      battleResultTimer = null;
      flushAutoDeckDue();
      renderBattle();
      renderAll();
    }, 160);
    return;
  }
  /* 정지를 눌러 이번 판이 끝나기를 기다리던 중이었다면, 판이 끝나자마자 버튼·안내 띠를 원래대로 돌린다.
     전투 탭을 보고 있으면 바로 결과 창, 다른 탭이면 토스트로 알리고 돌아왔을 때 결과 창을 띄운다 (20261224-2). */
  battleResultTimer = setTimeout(function () {
    battleResultTimer = null;
    if (battle && battle.running) return;   /* 그 사이 새 전투가 시작됐으면 결과 창을 겹쳐 띄우지 않는다 */
    flushAutoDeckDue();
    presentBattleResult(win, reward, firstClear, stageNum, unlockedFill, autoPausedForUnlock);
    renderAll();
  }, fast ? 160 : 750);
}

/* ============ 🔁 연속 도전 ============
   전투 1판이 끝나면 결과 모달 없이 짧게 알리고 곧바로 다음 스테이지로 넘어간다.
   상태 플래그 battleAuto 와 예약 타이머 battleAutoTimer 하나로만 돌아가며,
   예약 전에 항상 기존 예약을 지우므로 중복 실행이 없다.
   패배·화면 가림·카드 없음에서 바로 멈추고,
   수동 정지는 진행 중인 전투를 끝까지 마친 뒤 다음 판부터 멈춘다.
   다른 탭으로 이동해도 계속된다 — 화면이 완전히 가려졌을 때만 멈춘다 (20261224-2). */
function battleAutoAble() {
  return document.visibilityState !== 'hidden';
}

function battleAutoStep() {
  if (!battleAuto) return;
  if (!battleAutoAble()) { battleAutoOff('hide'); return; }
  if (!deckItems().length) { battleAutoOff('deck'); return; }
  if (battle && battle.running) return;   /* 중복 방지 */
  flushAutoDeckDue();                     /* 전투 중에 뽑은 새 카드가 있으면 다음 판 전에 자동 배치 */
  startBattle();
  updateAutoBattleUI();
}

/* ⏹ 정지를 눌러 진행 중인 전투가 끝나기를 기다리는 상태인지.
   battleAuto 는 이미 false 이고, 그 전투만 끝까지 진행한 뒤 다음 판은 시작하지 않는다. */
function battleAutoStopPending() {
  return !battleAuto && !!(battle && battle.running && battle.autoStopPending);
}

function battleAutoOff(reason) {
  const was = battleAuto;
  battleAuto = false;
  if (battleAutoTimer) { clearTimeout(battleAutoTimer); battleAutoTimer = null; }
  /* 수동 정지(manual)는 진행 중인 전투를 끊지 않고 끝까지 두고 다음 판부터 멈춘다.
     화면 가림·패배·카드 없음은 진행 중인 전투를 즉시 취소한다. */
  const keepBattle = reason === 'manual' && !!(battle && battle.running);
  if (battle && battle.running) {
    if (keepBattle) {
      battle.autoStopPending = true;
    } else {
      clearTimeout(battle.timer);
      battle.running = false;
      battle = null;
      renderArena();
    }
  }
  battleAutoRetries = 0;
  battleAutoStreak = 0;
  updateAutoBattleUI();
  updateFightButtonUI();
  if (!was && !keepBattle) return;
  const msg = {
    manual: keepBattle ? '⏹ 이번 전투가 끝나면 멈출게요' : '⏹ 연속 도전을 멈췄어요',
    lose: '💀 패배 — 연속 도전을 멈췄어요',
    hide: '연속 도전을 멈췄어요 (화면이 가려짐)',
    deck: '출전할 카드가 없어 연속 도전을 멈췄어요'
  }[reason];
  if (msg) toast(msg);
}

/* 진행 중인 전투·연속 도전·예약된 결과/전환 타이머를 모두 정리한다.
   환생처럼 지금 판 자체를 무효화하는 동작 앞에서 부른다 (20261224-2). */
function stopBattleAll() {
  if (battleAutoTimer) { clearTimeout(battleAutoTimer); battleAutoTimer = null; }
  if (battleResultTimer) { clearTimeout(battleResultTimer); battleResultTimer = null; }
  battleAuto = false;
  battleAutoStreak = 0;
  battleAutoRetries = 0;
  battleAutoFillNote = null;
  autoDeckDue = false;
  if (battle) {
    clearTimeout(battle.timer);
    battle.timer = null;
    battle.running = false;
    battle.autoStopPending = false;
  }
  battle = null;
  if (typeof clearPendingBattleResult === 'function') clearPendingBattleResult();
  updateAutoBattleUI();
  updateFightButtonUI();
}

function autoBattleToggle() {
  if (battleAutoStopPending()) {
    /* 이미 정지 대기 중 — 다시 눌러도 진행 중인 전투는 그대로 끝까지 진행하고 다음 판은 이어지지 않는다 */
    toast('⏹ 이번 전투가 끝나면 멈출게요');
    return;
  }
  if (battleAuto) { battleAutoOff('manual'); return; }
  if (!deckItems().length) { toast('먼저 가챠로 카드를 뽑고 덱을 편성해 주세요'); return; }
  battleAuto = true;
  battleAutoStreak = 0;
  battleAutoRetries = 0;
  /* 연속 도전 시 3배속 자동 켜기 */
  battleSpeed = 3;
  if (battle) battle.speed = 3;
  const spdBtn = document.getElementById('speedBtn');
  if (spdBtn) spdBtn.textContent = '▶▶▶ x3';
  updateAutoBattleUI();
  battleAutoStep();
}

function assignDeck(slot, itemId) {
  if (slot < 0 || slot > 2) return;
  for (let i = 0; i < 3; i++) {
    if (i !== slot && pve.deck[i] === itemId) pve.deck[i] = null;
  }
  pve.deck[slot] = itemId;
  saveAll();
  closeModal('deckPicker');
  renderAll();
}

/* ================= 🤖 자동 편성 — 유물 시뮬레이션 · 최강 덱 ================= */

/* ============ 🏺 최적 유물 자동 장착 ============
   「최강 자동 편성」이 덱을 세운 뒤, 보유(레벨 1 이상) 유물을 하나씩 실제 전투 공식
   (makeFighter · buildEnemyFighters · attackOnce · 유물 효과)으로 시뮬레이션해
   현재 덱 + 현재 스테이지에서 가장 유리한 1종을 고른다.
   확률 효과(치명타·번개·빙결 등)는 고정 시드 난수로 여러 판 돌린 기대값으로 공정하게 반영하고,
   판정은 기대 승률 → 잔여 HP 비율 → 적 격파도(패배 시 승리 근접도) → 소요 라운드 순이다.
   같은 입력이면 항상 같은 결론이 난다. */
const AUTO_RELIC_SIMS = 48;        /* 유물 1종당 시뮬레이션 판 수 */
const AUTO_RELIC_MAX_ROUNDS = 400; /* 무한 전투 방지 상한 */

/* 고정 시드 PRNG (mulberry32) */
function autoRelicRng(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* 실제 전투 1판을 DOM 없이 그대로 재현 — attackOnce / stepBattle / markDead 와 같은 순서·수식 */
function autoRelicSimBattle(rid, lv, cards, stageDef, rnd) {
  const def = RELIC_BY_ID[rid];
  const my = cards.map(function (c, i) { return makeFighter(c, 'mine', i); });
  const en = buildEnemyFighters(stageDef);
  let frozenPct = 0;
  let round = 1;
  let hornStacks = 0;
  let baseAtk = my.map(function (f) { return f.atk; });
  /* 2026-12-27 — 🏹 돌격 화살 계승용: 유물 배율 전 원래 능력치와 계승 상태 */
  const origMaxHp = my.map(function (f) { return f.maxHp; });
  const origAtk = my.map(function (f) { return f.atk; });
  const bannerCarrier = my.map(function () { return false; });
  const bannerReceived = my.map(function () { return false; });
  const bannerDepth = my.map(function () { return 0; });
  /* 2026-12-13 신규 유물 — 혼돈(이번 턴 ATK 증폭) · 계승석(쓰러질 때마다 중첩) */
  const chaosMult = my.map(function () { return 1; });
  const heirStacks = my.map(function () { return 0; });
  /* 2026-12-23 — 혼돈 시약·희망 촛불 쿨타임 (전투마다 0으로 시작) */
  let lanternCd = 0;
  let chaosCd = 0;

  /* 아군 ATK 다시 계산 — 생전 시뮬도 같은 합성식(종 × 계승석 × 혼돈)을 쓴다 */
  function recalcAtk() {
    for (let i = 0; i < my.length; i++) {
      let mult = 1;
      if (rid === 'horn') mult *= (1 + def.pct(lv) * hornStacks);
      if (rid === 'heirloom') mult *= (1 + def.pct(lv) * heirStacks[i]);
      mult *= chaosMult[i];
      my[i].atk = Math.max(1, Math.round(baseAtk[i] * mult));
    }
  }

  function totalAtk() {
    let sum = 0;
    for (const f of my) sum += f.atk;
    return sum;
  }
  function firstAlive(list) {
    for (const f of list) { if (f.alive) return f; }
    return null;
  }
  function allDead(list) {
    for (const f of list) { if (f.alive) return false; }
    return true;
  }
  function hpRatio() {
    let hp = 0, max = 0;
    for (const f of my) { hp += Math.max(0, f.hp); max += f.maxHp; }
    return max > 0 ? hp / max : 0;
  }
  /* 적을 얼마나 쓰러뜨렸는가 (1 = 전멸) — 지는 판에서도 "승리에 얼마나 가까웠는지" */
  function crushRatio() {
    let hp = 0, max = 0;
    for (const f of en) { hp += Math.max(0, f.hp); max += f.maxHp; }
    return max > 0 ? 1 - hp / max : 1;
  }
  /* 🏹 돌격 화살 계승 : 선봉(계승자)이 쓰러지면 증가분의 절반을 다음 아군이 이어받는다 (원래 능력치 기준 · 카드마다 1번) */
  function bannerInherit(f) {
    const di = my.indexOf(f);
    if (di < 0 || !bannerCarrier[di]) return;
    bannerCarrier[di] = false;
    const depth = bannerDepth[di] || 0;
    if (depth >= BANNER_INHERIT_MAX) return;
    let ni = -1;
    for (let i = 0; i < my.length; i++) {
      if (my[i].alive && my[i] !== f && !bannerReceived[i]) { ni = i; break; }
    }
    if (ni < 0) return;
    const p = def.pct(lv) * Math.pow(BANNER_INHERIT, depth + 1);
    const addHp = Math.max(1, Math.round(origMaxHp[ni] * p));
    my[ni].maxHp += addHp;
    my[ni].hp += addHp;
    baseAtk[ni] = Math.max(1, baseAtk[ni] + Math.max(1, Math.round(origAtk[ni] * p)));
    bannerReceived[ni] = true;
    bannerCarrier[ni] = true;
    bannerDepth[ni] = depth + 1;
    recalcAtk();
  }
  function kill(f) {
    if (!f || f.hp > 0 || !f.alive) return false;
    /* 💠 영혼 계승석 : 쓰러질 때마다 남은 아군 ATK 증가 (부활 후 다시 쓰러질 때도 인정 · 본인 제외 · 최대 3중첩) */
    if (f.side === 'mine' && rid === 'heirloom') {
      for (let i = 0; i < my.length; i++) {
        if (!my[i].alive || my[i] === f) continue;
        if (heirStacks[i] >= HEIRLOOM_MAX) continue;
        heirStacks[i] += 1;
      }
      recalcAtk();
    }
    if (f.side === 'mine' && rid === 'phoenix') {
      const maxRev = def.revives(lv);
      if ((f.reviveUsed || 0) < maxRev) {
        f.reviveUsed = (f.reviveUsed || 0) + 1;
        f.hp = Math.max(1, Math.round(f.maxHp * def.pct(lv)));
        f.alive = true;
        return false;
      }
    }
    f.alive = false;
    /* 💣 시한 자폭탄 : 아군 카드가 쓰러질 때 적 전체에 그 카드 최대 HP 의 N% 폭발 */
    if (f.side === 'mine' && rid === 'ember') {
      const boom = Math.max(1, Math.round(f.maxHp * def.pct(lv)));
      for (const g of en) {
        if (!g.alive) continue;
        deal(g, boom);
        kill(g);
      }
    }
    if (f.side === 'mine' && rid === 'banner') bannerInherit(f);
    return true;
  }
  function deal(target, amount) {
    const abs = Math.min(target.shield || 0, amount);
    if (abs > 0) target.shield = (target.shield || 0) - abs;
    const hpDmg = amount - abs;
    target.hp = Math.max(0, target.hp - hpDmg);
    return hpDmg;
  }

  /* 👑 황제 왕관 : 전투 시작 시 아군 덱 전체 HP·ATK 증가 */
  if (rid === 'crown') {
    const pct = def.pct(lv);
    for (const f of my) {
      const maxHp = Math.max(1, Math.round(f.maxHp * (1 + pct)));
      f.maxHp = maxHp;
      f.hp = maxHp;
      f.atk = Math.max(1, Math.round(f.atk * (1 + pct)));
    }
  }
  /* 🏹 돌격 화살 : 전투 시작 시 1번(선봉) 카드 HP·ATK 집중 증가 */
  if (rid === 'banner') {
    const van = firstAlive(my);
    if (van) {
      const pct = def.pct(lv);
      van.maxHp = Math.max(1, Math.round(van.maxHp * (1 + pct)));
      van.hp = van.maxHp;
      van.atk = Math.max(1, Math.round(van.atk * (1 + pct)));
      const vi = my.indexOf(van);
      bannerCarrier[vi] = true;
      bannerDepth[vi] = 0;
    }
  }
  /* 기준 ATK 는 전투 시작 증가(왕관·화살)가 끝난 뒤 값 */
  baseAtk = my.map(function (f) { return f.atk; });

  /* ⚡ 번개 오브 : 전투 시작 시 적 전체 포격 */
  if (rid === 'lightning') {
    const dmg = Math.max(1, Math.round(totalAtk() * def.pct(lv)));
    for (const f of en) {
      if (!f.alive) continue;
      deal(f, dmg);
      kill(f);
    }
  }
  /* 🔰 수호 엠블럼 : 전투 시작 시 아군 전원에게 최대 HP 의 N% 보호막 */
  if (rid === 'aegis') {
    const pct = def.pct(lv);
    for (const f of my) f.shield = (f.shield || 0) + Math.max(1, Math.round(f.maxHp * pct));
  }
  if (allDead(en)) return { win: true, hp: hpRatio(), crush: 1, rounds: 0 };

  while (round <= AUTO_RELIC_MAX_ROUNDS) {
    /* 🐍 맹독 살무사 : 턴 시작마다 독 지속 피해 */
    if (rid === 'venom') {
      const pct = def.pct(lv);
      const ta = totalAtk();
      for (const f of en) {
        if (!f.alive || !((f.poison || 0) > 0)) continue;
        deal(f, Math.max(1, Math.round(ta * pct * f.poison)));
        kill(f);
      }
      if (allDead(en)) return { win: true, hp: hpRatio(), crush: 1, rounds: round };
    }
    /* ❄️ 서리 눈꽃 : 3턴마다 냉기 + 적 다음 공격 감소 */
    if (rid === 'hourglass' && round % HOURGLASS_EVERY === 0) {
      const target = firstAlive(en);
      if (target) {
        deal(target, Math.max(1, Math.round(totalAtk() * def.pct(lv))));
        frozenPct = def.freeze(lv);
        kill(target);
      }
      if (allDead(en)) return { win: true, hp: hpRatio(), crush: 1, rounds: round };
    }

    /* ☄️ 유성 조각 : 4턴마다 적 전체 */
    if (rid === 'meteor' && round % METEOR_EVERY === 0) {
      const dmgM = Math.max(1, Math.round(totalAtk() * def.pct(lv)));
      for (const f of en) {
        if (!f.alive) continue;
        deal(f, dmgM);
        kill(f);
      }
      if (allDead(en)) return { win: true, hp: hpRatio(), crush: 1, rounds: round };
    }

    /* 🧪 혼돈 시약 : 매 턴 시작 시 확률로 그 턴 아군 ATK 증폭 — 발동 후 2턴 쿨타임(chaosCd) */
    if (rid === 'chaos') {
      if (chaosCd > 0) chaosCd -= 1;
      else if (rnd() < def.chance(lv)) {
        chaosCd = 2;
        for (let i = 0; i < my.length; i++) chaosMult[i] = 1 + def.pct(lv);
        recalcAtk();
      }
    }

    /* 🔔 황금 진군종 : 매 턴 아군 ATK 누적 상승 (최대 5중첩) */
    if (rid === 'horn' && hornStacks < HORN_MAX) {
      hornStacks += 1;
      recalcAtk();
    }

    /* 🔷 아군 공격 */
    const attacker = firstAlive(my);
    const defender = firstAlive(en);
    if (attacker && defender) {
      const berserkOn = rid === 'berserk';
      const critRate = berserkOn ? def.chance(lv) : 0.15;
      const critMult = berserkOn ? def.mult(lv) : 1.8;
      const crit = rnd() < critRate;
      let dmg = Math.max(1, Math.round(attacker.atk * (0.9 + rnd() * 0.2) * (crit ? critMult : 1)));

      /* 🎯 백발백중 과녁 : 확률 정밀 타격 — 피해 증가 */
      if (rid === 'sniper' && rnd() < def.chance(lv)) {
        dmg = Math.max(1, Math.round(dmg * (1 + def.bonus(lv))));
      }
      /* 🪓 처형자 도끼 : HP 50% 이하 적 공격 시 피해 증가 */
      if (rid === 'executioner' && defender.hp <= defender.maxHp * EXECUTION_HP) {
        dmg = Math.max(1, Math.round(dmg * (1 + def.pct(lv))));
      }
      /* 🔥 꺼지지 않는 불꽃 : 5턴부터 아군이 가하는 피해 증가 */
      if (rid === 'torch' && round >= TORCH_FROM_TURN) {
        dmg = Math.max(1, Math.round(dmg * (1 + def.pct(lv))));
      }
      deal(defender, dmg);

      /* 🩸 선혈 방울 : 가한 피해의 N% 자기 HP 회복 */
      if (rid === 'grail' && attacker.alive) {
        const heal = Math.min(attacker.maxHp - attacker.hp, Math.round(dmg * def.pct(lv)));
        if (heal > 0) attacker.hp += heal;
      }
      /* 🐍 맹독 살무사 : 공격 시 독 1중첩 */
      if (rid === 'venom' && defender.alive) {
        defender.poison = Math.min(VENOM_MAX, (defender.poison || 0) + 1);
      }
      /* 🌪️ 몰아치는 돌풍 : 매 3턴째 아군 전원 연속 공격 */
      if (rid === 'gale' && round % GALE_EVERY === 0) {
        for (const ally of my) {
          if (!ally.alive) continue;
          const galeTarget = firstAlive(en);
          if (!galeTarget) break;
          const gDmg = Math.max(1, Math.round(ally.atk * def.pow(lv) * (0.9 + rnd() * 0.2)));
          deal(galeTarget, gDmg);
          kill(galeTarget);
        }
      }
      /* 💫 아찔한 별빛 : 확률로 적 1턴 기절 — 기절 중이거나 면역(stunCd) 중이면 불가 */
      if (rid === 'hammer' && defender.alive &&
          (defender.stun || 0) === 0 && (defender.stunCd || 0) === 0 && rnd() < def.chance(lv)) {
        defender.stun = 1;
        defender.stunCd = 3;
      }
      /* ⚙️ 가속 톱니바퀴 : 매 2턴마다 덱 총 ATK 기준 추가 공격 */
      if (rid === 'clockwork' && round % CLOCKWORK_EVERY === 0) {
        const tgt = firstAlive(en);
        if (tgt) {
          deal(tgt, Math.max(1, Math.round(totalAtk() * def.pow(lv) * (0.9 + rnd() * 0.2))));
          kill(tgt);
        }
      }
      /* 💀 절명 해골 : 확률로 적 현재 HP 의 N% 추가 피해 — 상한은 공격자 ATK×3 또는 적 최대 HP의 12% 중 큰 값 */
      if (rid === 'scythe' && defender.alive && rnd() < def.chance(lv)) {
        const raw = Math.max(1, Math.round(defender.hp * def.pct(lv)));
        const cap = Math.max(1, Math.round(Math.max(attacker.atk * SCYTHE_ATK_MULT, defender.maxHp * SCYTHE_MAXHP_CAP)));
        deal(defender, Math.min(raw, cap));
        kill(defender);
      }
      /* ⚔️ 연격 쌍검 : 확률로 한 번 더 타격 */
      if (rid === 'twinsword' && rnd() < def.chance(lv)) {
        const t2 = defender.alive ? defender : firstAlive(en);
        if (t2) {
          deal(t2, Math.max(1, Math.round(dmg * TWINSWORD_HIT)));
          kill(t2);
        }
      }
      /* ✨ 도약 섬광 : 확률로 다른 적 1체에 피해 전이 */
      if (rid === 'chainring' && rnd() < def.chance(lv)) {
        let other = null;
        for (const g of en) { if (g.alive && g !== defender) { other = g; break; } }
        if (other) {
          deal(other, Math.max(1, Math.round(dmg * def.pct(lv))));
          kill(other);
        }
      }
      kill(defender);
    }
    if (allDead(en)) return { win: true, hp: hpRatio(), crush: 1, rounds: round };

    /* 🔺 적 공격 */
    const foe = firstAlive(en);
    const mine = firstAlive(my);
    if (foe && mine) {
      /* 💫 기절 중인 적은 이번 턴 행동 불가 (stunCd 는 기절 턴·면역 턴마다 1씩 감소) */
      if ((foe.stun || 0) > 0) {
        foe.stun -= 1;
        if ((foe.stunCd || 0) > 0) foe.stunCd -= 1;
      } else {
      if ((foe.stunCd || 0) > 0) foe.stunCd -= 1;
      /* 🌀 신기루 소용돌이 : 회피 성공 후 다음 피격 2회 불가 */
      let dodged = false;
      if (rid === 'cloak') {
        if ((mine.dodgeCd || 0) === 0) {
          if (rnd() < def.chance(lv)) { mine.dodgeCd = 2; dodged = true; }
        } else {
          mine.dodgeCd -= 1;
        }
      }
      if (!dodged) {
      const crit = rnd() < 0.15;
      let dmg = Math.max(1, Math.round(foe.atk * (0.9 + rnd() * 0.2) * (crit ? 1.8 : 1)));
      if (frozenPct > 0) {
        dmg = Math.max(1, Math.round(dmg * (1 - frozenPct)));
        frozenPct = 0;
      }
      /* 🧱 난공불락 성벽 : 아군이 받는 모든 피해 고정 감소 */
      if (rid === 'fortress') {
        dmg = Math.max(1, Math.round(dmg * (1 - def.pct(lv))));
      }
      /* 🧿 푸른 수호안 : 확률로 피해 경감 + 아군 전원 소량 보호막 — 발동한 아군은 다음 피격 2회 불가(eyeCd) */
      if (rid === 'eyeguard') {
        if ((mine.eyeCd || 0) > 0) {
          mine.eyeCd -= 1;
        } else if (rnd() < def.chance(lv)) {
          mine.eyeCd = 2;
          dmg = Math.max(1, Math.round(dmg * (1 - def.red(lv))));
          const sp = def.shield(lv);
          for (const f of my) {
            if (!f.alive) continue;
            f.shield = (f.shield || 0) + Math.max(1, Math.round(f.maxHp * sp));
          }
        }
      }
      /* 🛡 강철 방패 : 이번 공격으로 HP가 40% 이하가 되거나 0이 될 상황이면 맞기 전에 보호막 1회 (카드당 1회) */
      if (rid === 'shield' && mine.alive && !mine.shieldUsed) {
        const preAbsorb = Math.min(mine.shield || 0, dmg);
        const hpAfter = mine.hp - (dmg - preAbsorb);
        if (hpAfter <= mine.maxHp * SHIELD_TRIGGER) {
          mine.shield = (mine.shield || 0) + Math.max(1, Math.round(mine.maxHp * def.pct(lv)));
          mine.shieldUsed = true;
        }
      }
      const hpDmg = deal(mine, dmg);

      /* 💎 거울빛 보석 : 피격 피해의 N% 반사 */
      if (rid === 'mirror' && hpDmg > 0 && foe.alive) {
        deal(foe, Math.max(1, Math.round(hpDmg * def.pct(lv))));
        kill(foe);
      }
      kill(mine);
      }
      }
    }
    /* 🌿 푸른 치유초 : 턴 종료 시 아군 전원 회복 */
    if (rid === 'regen') {
      for (const f of my) {
        if (!f.alive) continue;
        f.hp = Math.min(f.maxHp, f.hp + Math.max(1, Math.round(f.maxHp * def.pct(lv))));
      }
    }
    /* 🕯️ 희망 촛불 : 다친 아군이 있을 때만 턴 종료 시 확률로 다친 아군 전원 회복 — 발동 후 1턴 쿨타임(lanternCd) */
    if (rid === 'lantern') {
      if (lanternCd > 0) lanternCd -= 1;
      else {
        let hurt = false;
        for (const f of my) { if (f.alive && f.hp < f.maxHp) { hurt = true; break; } }
        if (hurt && rnd() < def.chance(lv)) {
          lanternCd = LANTERN_CD;
          const lPct = def.pct(lv);
          for (const f of my) {
            if (!f.alive || f.hp >= f.maxHp) continue;
            f.hp = Math.min(f.maxHp, f.hp + Math.max(1, Math.round(f.maxHp * lPct)));
          }
        }
      }
    }
    /* 🧪 혼돈 시약 : 이번 턴 증폭은 턴이 끝나면 풀린다 */
    if (rid === 'chaos') {
      let dirty = false;
      for (let i = 0; i < my.length; i++) {
        if (chaosMult[i] !== 1) { chaosMult[i] = 1; dirty = true; }
      }
      if (dirty) recalcAtk();
    }
    if (allDead(en)) return { win: true, hp: hpRatio(), crush: 1, rounds: round };
    if (allDead(my)) return { win: false, hp: 0, crush: crushRatio(), rounds: round };
    round += 1;
  }
  return { win: false, hp: 0, crush: crushRatio(), rounds: AUTO_RELIC_MAX_ROUNDS };
}

/* 유물 1종의 기대 성적 (승률 · 평균 잔여 HP · 적 격파도 · 평균 라운드) */
function autoRelicStats(rid, cards, stageDef) {
  const lv = relicLv(rid);
  if (lv < 1) return null;
  let wins = 0, hpSum = 0, crushSum = 0, roundSum = 0;
  for (let i = 0; i < AUTO_RELIC_SIMS; i++) {
    const seed = (0x9E3779B1 ^ Math.imul(i + 1, 0x85EBCA6B)) >>> 0;
    const out = autoRelicSimBattle(rid, lv, cards, stageDef, autoRelicRng(seed));
    roundSum += out.rounds;
    crushSum += out.crush;
    if (out.win) { wins += 1; hpSum += out.hp; }
  }
  return {
    id: rid,
    winRate: wins / AUTO_RELIC_SIMS,
    hp: wins > 0 ? hpSum / wins : 0,
    crush: crushSum / AUTO_RELIC_SIMS,
    rounds: roundSum / AUTO_RELIC_SIMS
  };
}

/* 승률 → 잔여 HP → 적 격파도(지는 판의 승리 근접도) → 라운드 순으로 더 나은 쪽 */
function autoRelicBetter(a, b) {
  if (!b) return true;
  if (a.winRate > b.winRate + 1e-9) return true;
  if (a.winRate < b.winRate - 1e-9) return false;
  if (a.hp > b.hp + 1e-9) return true;
  if (a.hp < b.hp - 1e-9) return false;
  if (a.crush > b.crush + 1e-9) return true;
  if (a.crush < b.crush - 1e-9) return false;
  return a.rounds < b.rounds - 1e-9;
}

/* 보유 유물 중 현재 스테이지 기준 상위 maxSlots 종 선택 */
function autoPickRelics(cards, stageDef, maxSlots) {
  if (!cards || !cards.length) return [];
  if (!(maxSlots >= 1)) return [];
  const rows = [];
  for (const rid of RELIC_IDS) {
    if (relicLv(rid) < 1) continue;
    const row = autoRelicStats(rid, cards, stageDef);
    if (row) rows.push(row);
  }
  rows.sort(function (a, b) {
    if (autoRelicBetter(a, b)) return -1;
    if (autoRelicBetter(b, a)) return 1;
    return 0;
  });
  return rows.slice(0, Math.max(1, maxSlots || 1)).map(function (r) { return r.id; });
}

/* ================= ⚡ 자동 편성 — 5가지 구성 선택 =================
   「✨ 추천 조합」을 누르면 5가지 유물 구성 후보를 한 번에 계산해 선택 창을 띄운다.
   후보마다 실제 전투 순서(makeFighter · buildEnemyFighters · attackOnce · markDead 와 같은 수식)를
   그대로 옮긴 시뮬레이터로 '유물 3종 조합'을 평가한다 — 유물 1종씩 따로 보던 예전 방식과 달리
   조합끼리 겹치는 효과(왕관 + 종, 불꽃 + 질풍 등)까지 반영된다.
   판정은 기대 승률 → 잔여 HP 비율 → 적 격파도 → 소요 라운드 순이고, 고정 시드라 같은 조건이면 같은 결론이 난다.
   비용을 묶으려고 ① 유물 1종을 먼저 가볍게 평가해 후보를 줄이고 ② 그 후보 안에서 한 칸씩 최적을 더해 간다. */
const AUTO_BUILD_SLOTS = 3;          /* 최대 유물 3슬롯 (실제 해금 칸 수까지만 쓴다) */
const AUTO_BUILD_CAND = 12;          /* 조합 탐색에 올릴 1차 평가 상위 종수 */
const AUTO_BUILD_SINGLE_SIMS = 10;   /* 유물 1종 1차 평가 판 수 */
const AUTO_BUILD_COMBO_SIMS = 20;    /* 조합 1개 평가 판 수 */
const AUTO_BUILD_MAX_ROUNDS = 400;   /* 무한 전투 방지 상한 */

/* ⭐ 추천 이유 문구 — 5개 후보 중 시뮬 승률이 가장 높은 구성을 추천한다 (2026-12-27) */
const AUTO_BUILD_REASONS = {
  mixed:    '지금 스테이지에서 시뮬 승률이 가장 높은 3종이에요',
  safe:     '확정 발동 유물 중 지금 스테이지에서 가장 잘 이기는 3종이에요',
  chance:   '확률 발동 유물 중 지금 스테이지에서 가장 잘 이기는 3종이에요',
  survival: '보호막·회복·부활로 버티며 이기는 판이 가장 많아요',
  burst:    '빠르게 끝내 이기는 판이 가장 많아요'
};

/* 확률 발동형 10종 — 나머지 20종은 100% 확정 발동 */
const AUTO_CHANCE_RELICS = ['berserk', 'sniper', 'hammer', 'cloak', 'twinsword',
                            'scythe', 'chainring', 'lantern', 'chaos', 'eyeguard'];
/* 생존·장기전형 풀 — 보호막·회복·부활·피감·반사·독·꺼지지 않는 불꽃 */
const AUTO_SURVIVAL_RELICS = ['shield', 'aegis', 'grail', 'regen', 'phoenix', 'fortress', 'mirror',
                              'eyeguard', 'venom', 'torch', 'hourglass', 'lantern', 'heirloom'];
/* 속전속결형 풀 — 전투 시작 피해·선봉 강화·추가타·초반 연타 */
const AUTO_BURST_RELICS = ['lightning', 'banner', 'clockwork', 'gale', 'twinsword', 'sniper',
                           'meteor', 'crown', 'executioner', 'ember'];

/* 5가지 구성 — 화면에 보이는 순서 그대로 (혼합 최강형이 반드시 1번째)
   lack = 테마 유물이 하나도 없을 때 안내에 쓸 짧은 이름 ("보유한 ○○ 유물이 없어요") */
const AUTO_BUILD_STYLES = [
  { id: 'mixed', icon: '⚖️', name: '혼합 최강형', lack: '전체', desc: '확률·확정 가리지 않고 승률이 가장 높은 3종' },
  { id: 'safe', icon: '⚙️', name: '확정 안정형', lack: '확정', desc: '100% 확정 발동 20종에서 최적 3종' },
  { id: 'chance', icon: '🎲', name: '확률 돌파형', lack: '확률', desc: '확률 발동 10종으로 한 방 역전을 노리는 3종' },
  { id: 'survival', icon: '🛡️', name: '생존 · 장기전형', lack: '생존', desc: '보호막·회복·부활로 버티는 장기전 3종' },
  { id: 'burst', icon: '⚡', name: '속전속결형', lack: '속전', desc: '전투 시작 폭딜·추가타로 턴을 줄이는 3종' }
];

/* ============ ⚡ 마지막으로 [적용]한 자동 편성 구성 ============
   기존 저장값 11종과 별개인 ng_autobuild_v1 에 구성 ID 하나만 저장한다.
   창을 다시 열면 이 구성이 선택 상태 + '선택됨' 표시로 되살아난다. */
const AUTO_BUILD_KEY = 'ng_autobuild_v1';

function autoBuildStyleValid(id) {
  if (typeof id !== 'string') return false;
  for (const style of AUTO_BUILD_STYLES) {
    if (style.id === id) return true;
  }
  return false;
}

let autoBuildStyle = null;
try {
  const rawAB = localStorage.getItem(AUTO_BUILD_KEY);
  if (autoBuildStyleValid(rawAB)) autoBuildStyle = rawAB;
} catch (e) { autoBuildStyle = null; }

function saveAutoBuildStyle(id) {
  autoBuildStyle = autoBuildStyleValid(id) ? id : null;
  try {
    if (autoBuildStyle) localStorage.setItem(AUTO_BUILD_KEY, autoBuildStyle);
    else localStorage.removeItem(AUTO_BUILD_KEY);
  } catch (e) {}
}

function autoBuildStylePool(styleId) {
  if (styleId === 'mixed') return RELIC_IDS.slice();
  if (styleId === 'chance') return AUTO_CHANCE_RELICS.slice();
  if (styleId === 'survival') return AUTO_SURVIVAL_RELICS.slice();
  if (styleId === 'burst') return AUTO_BURST_RELICS.slice();
  return RELIC_IDS.filter(function (rid) { return AUTO_CHANCE_RELICS.indexOf(rid) < 0; });
}

/* 실제 전투 1판을 DOM 없이 재현 — 장착 유물 여러 개의 효과를 동시에 적용한다.
   attackOnce / stepBattle / markDead 의 순서를 그대로 따르므로 실제 전투와 판정이 어긋나지 않는다. */
function autoBuildSimBattle(rids, cards, stageDef, rnd) {
  const has = function (id) { return rids.indexOf(id) >= 0; };
  const val = function (id, stat) {
    const d = RELIC_BY_ID[id];
    return (d && typeof d[stat] === 'function') ? d[stat](relicLv(id), relicGradeOf(id)) : 0;
  };
  const my = cards.map(function (c, i) { return makeFighter(c, 'mine', i); });
  const en = buildEnemyFighters(stageDef);
  let round = 1;
  let frozenPct = 0;
  let hornStacks = 0;
  let baseAtk = my.map(function (f) { return f.atk; });
  /* 2026-12-27 — 🏹 돌격 화살 계승용: 유물 배율 전 원래 능력치와 계승 상태 */
  const origMaxHp = my.map(function (f) { return f.maxHp; });
  const origAtk = my.map(function (f) { return f.atk; });
  const bannerCarrier = my.map(function () { return false; });
  const bannerReceived = my.map(function () { return false; });
  const bannerDepth = my.map(function () { return 0; });
  const chaosMult = my.map(function () { return 1; });
  const heirStacks = my.map(function () { return 0; });
  /* 2026-12-23 — 혼돈 시약·희망 촛불 쿨타임 (전투마다 0으로 시작) */
  let lanternCd = 0;
  let chaosCd = 0;

  /* 🔥 꺼지지 않는 불꽃 — TORCH_FROM_TURN(3)턴부터 아군이 가하는 모든 피해 배율 */
  function allyMult() {
    return (has('torch') && round >= TORCH_FROM_TURN) ? 1 + val('torch', 'pct') : 1;
  }
  /* 아군 ATK 다시 계산 — 종 × 계승석 × 혼돈을 한 곳에서 합성 */
  function recalcAtk() {
    for (let i = 0; i < my.length; i++) {
      let mult = 1;
      if (has('horn')) mult *= (1 + val('horn', 'pct') * hornStacks);
      if (has('heirloom')) mult *= (1 + val('heirloom', 'pct') * heirStacks[i]);
      mult *= chaosMult[i];
      my[i].atk = Math.max(1, Math.round(baseAtk[i] * mult));
    }
  }
  function totalAtk() {
    let sum = 0;
    for (const f of my) sum += f.atk;
    return sum;
  }
  function firstAlive(list) {
    for (const f of list) { if (f.alive) return f; }
    return null;
  }
  function allDead(list) {
    for (const f of list) { if (f.alive) return false; }
    return true;
  }
  function hpRatio() {
    let hp = 0, max = 0;
    for (const f of my) { hp += Math.max(0, f.hp); max += f.maxHp; }
    return max > 0 ? hp / max : 0;
  }
  function crushRatio() {
    let hp = 0, max = 0;
    for (const f of en) { hp += Math.max(0, f.hp); max += f.maxHp; }
    return max > 0 ? 1 - hp / max : 1;
  }
  /* 보호막 → HP 순으로 피해 적용, 실제 HP 피해를 돌려준다 (거울빛 보석 기준) */
  function deal(target, amount) {
    if (!target) return 0;
    const abs = Math.min(target.shield || 0, amount);
    if (abs > 0) target.shield = (target.shield || 0) - abs;
    const hpDmg = amount - abs;
    target.hp = Math.max(0, target.hp - hpDmg);
    return hpDmg;
  }
  /* 🏹 돌격 화살 계승 : 선봉(계승자)이 쓰러지면 증가분의 절반을 다음 아군이 이어받는다 (원래 능력치 기준 · 카드마다 1번) */
  function bannerInherit(f) {
    const di = my.indexOf(f);
    if (di < 0 || !bannerCarrier[di]) return;
    bannerCarrier[di] = false;
    const depth = bannerDepth[di] || 0;
    if (depth >= BANNER_INHERIT_MAX) return;
    let ni = -1;
    for (let i = 0; i < my.length; i++) {
      if (my[i].alive && my[i] !== f && !bannerReceived[i]) { ni = i; break; }
    }
    if (ni < 0) return;
    const p = val('banner', 'pct') * Math.pow(BANNER_INHERIT, depth + 1);
    const addHp = Math.max(1, Math.round(origMaxHp[ni] * p));
    my[ni].maxHp += addHp;
    my[ni].hp += addHp;
    baseAtk[ni] = Math.max(1, baseAtk[ni] + Math.max(1, Math.round(origAtk[ni] * p)));
    bannerReceived[ni] = true;
    bannerCarrier[ni] = true;
    bannerDepth[ni] = depth + 1;
    recalcAtk();
  }
  function kill(f) {
    if (!f || f.hp > 0 || !f.alive) return false;
    /* 💠 영혼 계승석 — 쓰러질 때마다 남은 아군 ATK 증가 (부활 후 다시 쓰러질 때도 인정 · 본인 제외 · 최대 3중첩) */
    if (f.side === 'mine' && has('heirloom')) {
      for (let i = 0; i < my.length; i++) {
        if (!my[i].alive || my[i] === f || heirStacks[i] >= HEIRLOOM_MAX) continue;
        heirStacks[i] += 1;
      }
      recalcAtk();
    }
    /* 🌟 소생하는 별 */
    if (f.side === 'mine' && has('phoenix')) {
      const maxRev = RELIC_BY_ID.phoenix.revives(relicLv('phoenix'), relicGradeOf('phoenix'));
      if ((f.reviveUsed || 0) < maxRev) {
        f.reviveUsed = (f.reviveUsed || 0) + 1;
        f.hp = Math.max(1, Math.round(f.maxHp * val('phoenix', 'pct')));
        f.alive = true;
        return false;
      }
    }
    f.alive = false;
    /* 💣 시한 자폭탄 — 쓰러진 카드 최대 HP 의 N% 폭발 */
    if (f.side === 'mine' && has('ember')) {
      const boom = Math.max(1, Math.round(f.maxHp * val('ember', 'pct') * allyMult()));
      for (const g of en) {
        if (!g.alive) continue;
        deal(g, boom);
        kill(g);
      }
    }
    if (f.side === 'mine' && has('banner')) bannerInherit(f);
    return true;
  }

  /* 👑 황제 왕관 · 🏹 돌격 화살 — 전투 시작 아군 강화 */
  if (has('crown')) {
    const pct = val('crown', 'pct');
    for (const f of my) {
      f.maxHp = Math.max(1, Math.round(f.maxHp * (1 + pct)));
      f.hp = f.maxHp;
      f.atk = Math.max(1, Math.round(f.atk * (1 + pct)));
    }
  }
  if (has('banner')) {
    const van = firstAlive(my);
    if (van) {
      const pct = val('banner', 'pct');
      van.maxHp = Math.max(1, Math.round(van.maxHp * (1 + pct)));
      van.hp = van.maxHp;
      van.atk = Math.max(1, Math.round(van.atk * (1 + pct)));
      const vi = my.indexOf(van);
      bannerCarrier[vi] = true;
      bannerDepth[vi] = 0;
    }
  }
  baseAtk = my.map(function (f) { return f.atk; });

  /* 🔰 수호 엠블럼 — 전투 시작 보호막 */
  if (has('aegis')) {
    const pct = val('aegis', 'pct');
    for (const f of my) f.shield = (f.shield || 0) + Math.max(1, Math.round(f.maxHp * pct));
  }
  /* ⚡ 번개 오브 — 전투 시작 적 전체 포격 */
  if (has('lightning')) {
    const dmg = Math.max(1, Math.round(totalAtk() * val('lightning', 'pct')));
    for (const f of en) {
      if (!f.alive) continue;
      deal(f, dmg);
      kill(f);
    }
  }
  if (allDead(en)) return { win: true, hp: hpRatio(), crush: 1, rounds: 0 };

  function attackOnce(side) {
    const isMine = side === 'mine';
    const attacker = firstAlive(isMine ? my : en);
    const defender = firstAlive(isMine ? en : my);
    if (!attacker || !defender) return;

    /* 💫 아찔한 별빛 — 기절한 적은 행동 불가 (stunCd 는 기절 턴·면역 턴마다 1씩 감소) */
    if (!isMine) {
      if ((attacker.stun || 0) > 0) {
        attacker.stun -= 1;
        if ((attacker.stunCd || 0) > 0) attacker.stunCd -= 1;
        return;
      }
      if ((attacker.stunCd || 0) > 0) attacker.stunCd -= 1;
      /* 🌀 신기루 소용돌이 — 회피 성공 후 다음 피격 2회 불가 */
      if (has('cloak')) {
        if ((defender.dodgeCd || 0) === 0) {
          if (rnd() < val('cloak', 'chance')) { defender.dodgeCd = 2; return; }
        } else {
          defender.dodgeCd -= 1;
        }
      }
    }

    const berserkOn = isMine && has('berserk');
    const critRate = berserkOn ? val('berserk', 'chance') : 0.15;
    const critMult = berserkOn ? val('berserk', 'mult') : 1.8;
    const crit = rnd() < critRate;
    let dmg = Math.max(1, Math.round(attacker.atk * (0.9 + rnd() * 0.2) * (crit ? critMult : 1)));

    /* ❄️ 서리 눈꽃 — 적 다음 공격 감소 */
    if (!isMine && frozenPct > 0) {
      dmg = Math.max(1, Math.round(dmg * (1 - frozenPct)));
      frozenPct = 0;
    }
    /* 🎯 백발백중 과녁 */
    if (isMine && has('sniper') && rnd() < val('sniper', 'chance')) {
      dmg = Math.max(1, Math.round(dmg * (1 + val('sniper', 'bonus'))));
    }
    /* 🪓 처형자 도끼 */
    if (isMine && has('executioner') && defender.hp <= defender.maxHp * EXECUTION_HP) {
      dmg = Math.max(1, Math.round(dmg * (1 + val('executioner', 'pct'))));
    }
    /* 🧱 난공불락 성벽 */
    if (!isMine && has('fortress')) {
      dmg = Math.max(1, Math.round(dmg * (1 - val('fortress', 'pct'))));
    }
    /* 🔥 꺼지지 않는 불꽃 */
    if (isMine && allyMult() > 1) dmg = Math.max(1, Math.round(dmg * allyMult()));
    /* 🧿 푸른 수호안 — 경감 + 아군 전원 보호막 · 발동한 아군은 다음 피격 2회 불가(eyeCd) */
    if (!isMine && has('eyeguard')) {
      if ((defender.eyeCd || 0) > 0) {
        defender.eyeCd -= 1;
      } else if (rnd() < val('eyeguard', 'chance')) {
        defender.eyeCd = 2;
        dmg = Math.max(1, Math.round(dmg * (1 - val('eyeguard', 'red'))));
        const sp = val('eyeguard', 'shield');
        for (const a of my) {
          if (!a.alive) continue;
          a.shield = (a.shield || 0) + Math.max(1, Math.round(a.maxHp * sp));
        }
      }
    }
    /* 🛡 강철 방패 — 이번 공격으로 HP 40% 이하가 되거나 0이 될 상황이면 맞기 전에 보호막 1회 (카드당 1회) */
    if (!isMine && has('shield') && defender.alive && !defender.shieldUsed) {
      const preAbsorb = Math.min(defender.shield || 0, dmg);
      const hpAfter = defender.hp - (dmg - preAbsorb);
      if (hpAfter <= defender.maxHp * SHIELD_TRIGGER) {
        defender.shield = (defender.shield || 0) + Math.max(1, Math.round(defender.maxHp * val('shield', 'pct')));
        defender.shieldUsed = true;
      }
    }
    const hpDmg = deal(defender, dmg);

    /* 💎 거울빛 보석 */
    if (!isMine && has('mirror') && hpDmg > 0 && attacker.alive) {
      deal(attacker, Math.max(1, Math.round(hpDmg * val('mirror', 'pct'))));
      kill(attacker);
    }
    /* 🩸 선혈 방울 */
    if (isMine && has('grail') && attacker.alive) {
      const heal = Math.min(attacker.maxHp - attacker.hp, Math.round(dmg * val('grail', 'pct')));
      if (heal > 0) attacker.hp += heal;
    }
    /* 🐍 맹독 살무사 — 공격 시 독 1중첩 */
    if (isMine && has('venom') && defender.alive) {
      defender.poison = Math.min(VENOM_MAX, (defender.poison || 0) + 1);
    }
    /* 💫 아찔한 별빛 — 기절 중이거나 면역(stunCd) 중이면 재기절 불가 */
    if (isMine && has('hammer') && defender.alive &&
        (defender.stun || 0) === 0 && (defender.stunCd || 0) === 0 && rnd() < val('hammer', 'chance')) {
      defender.stun = 1;
      defender.stunCd = 3;
    }
    /* 💀 절명 해골 — 상한은 공격자 ATK×3 또는 적 최대 HP의 12% 중 큰 값 */
    if (isMine && has('scythe') && defender.alive && rnd() < val('scythe', 'chance')) {
      const raw = Math.max(1, Math.round(defender.hp * val('scythe', 'pct')));
      const cap = Math.max(1, Math.round(Math.max(attacker.atk * SCYTHE_ATK_MULT, defender.maxHp * SCYTHE_MAXHP_CAP)));
      deal(defender, Math.min(raw, cap));
      kill(defender);
    }
    /* ⚔️ 연격 쌍검 */
    if (isMine && has('twinsword') && rnd() < val('twinsword', 'chance')) {
      const t2 = defender.alive ? defender : firstAlive(en);
      if (t2) {
        deal(t2, Math.max(1, Math.round(dmg * TWINSWORD_HIT)));
        kill(t2);
      }
    }
    /* ✨ 도약 섬광 */
    if (isMine && has('chainring') && rnd() < val('chainring', 'chance')) {
      let other = null;
      for (const g of en) { if (g.alive && g !== defender) { other = g; break; } }
      if (other) {
        deal(other, Math.max(1, Math.round(dmg * val('chainring', 'pct'))));
        kill(other);
      }
    }
    /* 🌪️ 몰아치는 돌풍 — 3턴마다 아군 전원 연속 공격 */
    if (isMine && has('gale') && round % GALE_EVERY === 0) {
      const pow = val('gale', 'pow');
      for (const ally of my) {
        if (!ally.alive) continue;
        const t = firstAlive(en);
        if (!t) break;
        deal(t, Math.max(1, Math.round(ally.atk * pow * (0.9 + rnd() * 0.2) * allyMult())));
        kill(t);
      }
    }
    /* ⚙️ 가속 톱니바퀴 — 2턴마다 덱 총 ATK 기준 추가 공격 */
    if (isMine && has('clockwork') && round % CLOCKWORK_EVERY === 0) {
      const t = firstAlive(en);
      if (t) {
        deal(t, Math.max(1, Math.round(totalAtk() * val('clockwork', 'pow') * (0.9 + rnd() * 0.2) * allyMult())));
        kill(t);
      }
    }
    kill(defender);
  }

  while (round <= AUTO_BUILD_MAX_ROUNDS) {
    /* 🐍 맹독 살무사 — 턴 시작 지속 피해 */
    if (has('venom')) {
      const pct = val('venom', 'pct');
      const ta = totalAtk();
      for (const f of en) {
        if (!f.alive || !((f.poison || 0) > 0)) continue;
        deal(f, Math.max(1, Math.round(ta * pct * f.poison)));
        kill(f);
      }
      if (allDead(en)) return { win: true, hp: hpRatio(), crush: 1, rounds: round };
    }
    /* ❄️ 서리 눈꽃 — 3턴마다 */
    if (has('hourglass') && round % HOURGLASS_EVERY === 0) {
      const target = firstAlive(en);
      if (target) {
        deal(target, Math.max(1, Math.round(totalAtk() * val('hourglass', 'pct') * allyMult())));
        frozenPct = val('hourglass', 'freeze');
        kill(target);
      }
      if (allDead(en)) return { win: true, hp: hpRatio(), crush: 1, rounds: round };
    }
    /* ☄️ 유성 조각 — 4턴마다 적 전체 */
    if (has('meteor') && round % METEOR_EVERY === 0) {
      const dmg = Math.max(1, Math.round(totalAtk() * val('meteor', 'pct') * allyMult()));
      for (const f of en) {
        if (!f.alive) continue;
        deal(f, dmg);
        kill(f);
      }
      if (allDead(en)) return { win: true, hp: hpRatio(), crush: 1, rounds: round };
    }
    /* 🧪 혼돈 시약 — 이번 턴 ATK 증폭 · 발동 후 2턴 쿨타임(chaosCd) */
    if (has('chaos')) {
      if (chaosCd > 0) chaosCd -= 1;
      else if (rnd() < val('chaos', 'chance')) {
        chaosCd = 2;
        for (let i = 0; i < my.length; i++) chaosMult[i] = 1 + val('chaos', 'pct');
        recalcAtk();
      }
    }
    /* 🔔 황금 진군종 — 매 턴 누적 */
    if (has('horn') && hornStacks < HORN_MAX) {
      hornStacks += 1;
      recalcAtk();
    }

    attackOnce('mine');
    if (allDead(en)) return { win: true, hp: hpRatio(), crush: 1, rounds: round };
    attackOnce('foe');
    /* 실제 전투(checkBattleEnd)와 같은 순서 — 적 공격 뒤에 아군·적이 함께 전멸했으면(💣 시한 자폭탄) 적 전멸을 먼저 본다 */
    if (allDead(en)) return { win: true, hp: hpRatio(), crush: 1, rounds: round };
    if (allDead(my)) return { win: false, hp: 0, crush: crushRatio(), rounds: round };

    /* 🌿 푸른 치유초 */
    if (has('regen')) {
      const pct = val('regen', 'pct');
      for (const f of my) {
        if (!f.alive) continue;
        f.hp = Math.min(f.maxHp, f.hp + Math.max(1, Math.round(f.maxHp * pct)));
      }
    }
    /* 🕯️ 희망 촛불 — 다친 아군이 있을 때만 확률 회복 · 발동 후 1턴 쿨타임(lanternCd) */
    if (has('lantern')) {
      if (lanternCd > 0) lanternCd -= 1;
      else {
        let hurt = false;
        for (const f of my) { if (f.alive && f.hp < f.maxHp) { hurt = true; break; } }
        if (hurt && rnd() < val('lantern', 'chance')) {
          lanternCd = LANTERN_CD;
          const pct = val('lantern', 'pct');
          for (const f of my) {
            if (!f.alive || f.hp >= f.maxHp) continue;
            f.hp = Math.min(f.maxHp, f.hp + Math.max(1, Math.round(f.maxHp * pct)));
          }
        }
      }
    }
    /* 🧪 혼돈 증폭 해제 */
    if (has('chaos')) {
      let dirty = false;
      for (let i = 0; i < my.length; i++) {
        if (chaosMult[i] !== 1) { chaosMult[i] = 1; dirty = true; }
      }
      if (dirty) recalcAtk();
    }
    if (allDead(en)) return { win: true, hp: hpRatio(), crush: 1, rounds: round };
    if (allDead(my)) return { win: false, hp: 0, crush: crushRatio(), rounds: round };
    round += 1;
  }
  return { win: false, hp: 0, crush: crushRatio(), rounds: AUTO_BUILD_MAX_ROUNDS };
}

/* 유물 조합 1개의 기대 성적 (승률 · 평균 잔여 HP · 적 격파도 · 평균 라운드) */
function autoBuildComboStats(rids, cards, stageDef, sims) {
  const n = sims || AUTO_BUILD_COMBO_SIMS;
  let wins = 0, hpSum = 0, crushSum = 0, roundSum = 0;
  for (let i = 0; i < n; i++) {
    const seed = (0x9E3779B1 ^ Math.imul(i + 1, 0x85EBCA6B)) >>> 0;
    const out = autoBuildSimBattle(rids, cards, stageDef, autoRelicRng(seed));
    roundSum += out.rounds;
    crushSum += out.crush;
    if (out.win) { wins += 1; hpSum += out.hp; }
  }
  return {
    winRate: wins / n,
    hp: wins > 0 ? hpSum / wins : 0,
    crush: crushSum / n,
    rounds: roundSum / n
  };
}

function autoBuildBetter(a, b) {
  if (!b) return true;
  if (a.winRate > b.winRate + 1e-9) return true;
  if (a.winRate < b.winRate - 1e-9) return false;
  if (a.hp > b.hp + 1e-9) return true;
  if (a.hp < b.hp - 1e-9) return false;
  if (a.crush > b.crush + 1e-9) return true;
  if (a.crush < b.crush - 1e-9) return false;
  return a.rounds < b.rounds - 1e-9;
}

/* 보유 카드 중 전투력 상위 3장 — 자동 편성이 세울 덱 */
function autoBuildTopCards() {
  return ITEMS.filter(function (it) { return (owned[it.id] || 0) > 0; })
    .map(function (it) { return { item: it, st: cardStats(it) }; })
    .sort(function (a, b) { return powerOf(b.st) - powerOf(a.st); })
    .slice(0, 3)
    .map(function (row) { return row.item; });
}

/* 현재 스테이지 적 3명(보스 포함)의 전투력 합 — 아군과 같은 powerOf 식 */
function autoBuildEnemyPower(stageDef) {
  let p = 0;
  for (const f of buildEnemyFighters(stageDef)) p += powerOf({ hp: f.maxHp, atk: f.atk });
  return Math.round(p);
}

/* 한 칸씩 최적 유물을 더해 가며 조합을 만든다.
   테마 풀 후보를 먼저 다 쓰고, 3칸이 안 차면 다른 보유 유물 후보로 빈 칸을 채운다.
   2026-12-27: 1등 하나만 남기던 탐욕 탐색 → 단계마다 상위 AUTO_BUILD_BEAM(2)개를 남기는 빔 탐색.
   1등만 따라가면 첫 선택(예: 번개 오브)에 갇혀 100%로 이기는 '거울빛+소생' 조합을 놓쳤다. */
const AUTO_BUILD_BEAM = 2;           /* 각 단계에서 살려 두는 조합 수 */
function autoBuildBestCombo(poolCand, fillCand, cards, stageDef, slots, cache) {
  cache = cache || {};
  function score(list) {
    const key = list.join('|');
    if (!cache[key]) cache[key] = autoBuildComboStats(list, cards, stageDef);
    return cache[key];
  }
  let frontier = [{ relics: [], stats: null }];
  for (let depth = 0; depth < slots; depth++) {
    const next = [];
    for (const node of frontier) {
      const list = (node.relics.length < poolCand.length) ? poolCand : fillCand;
      for (const rid of list) {
        if (node.relics.indexOf(rid) >= 0) continue;
        const cand = node.relics.concat([rid]);
        next.push({ relics: cand, stats: score(cand) });
      }
    }
    if (!next.length) break;   /* 더 못 채우면 직전 단계 조합을 그대로 쓴다 (보유 유물이 슬롯보다 적을 때) */
    next.sort(function (a, b) {
      if (autoBuildBetter(a.stats, b.stats)) return -1;
      if (autoBuildBetter(b.stats, a.stats)) return 1;
      return 0;
    });
    const seen = {};
    frontier = [];
    for (const n of next) {
      const k = n.relics.slice().sort().join('|');
      if (seen[k]) continue;
      seen[k] = 1;
      frontier.push(n);
      if (frontier.length >= AUTO_BUILD_BEAM) break;
    }
  }
  const best = frontier[0] || { relics: [], stats: null };
  return { relics: best.relics, stats: best.stats };
}

/* 5가지 구성 후보 + 추천 배지 + 덱/적 전투력 — 선택 창이 쓰는 한 묶음 */
function autoBuildPlan() {
  const cards = autoBuildTopCards();
  if (!cards.length) return null;
  const st = getStage(pve.stage);
  const slots = Math.max(1, Math.min(AUTO_BUILD_SLOTS, relicUnlockedSlots()));
  const ownedIds = RELIC_IDS.filter(function (rid) { return relicLv(rid) > 0; });
  if (!ownedIds.length) return null;

  let myPower = 0;
  for (const c of cards) myPower += powerOf(cardCombatStats(c));
  myPower = Math.round(myPower * prestigeStatMult() * achStatMult());
  const enemyPower = autoBuildEnemyPower(st);

  /* ① 유물 1종 가벼운 평가 — 모든 구성이 같은 점수를 공유한다 */
  const single = {};
  for (const rid of ownedIds) single[rid] = autoBuildComboStats([rid], cards, st, AUTO_BUILD_SINGLE_SIMS);
  const rank = ownedIds.slice().sort(function (a, b) {
    if (autoBuildBetter(single[a], single[b])) return -1;
    if (autoBuildBetter(single[b], single[a])) return 1;
    return 0;
  });

  /* ② 구성별 조합 — 1차 상위 후보 안에서 한 칸씩 더한다 (구성이 겹치는 조합은 한 번만 계산)
        + 1차 단독 평가 상위 종을 그대로 묶은 조합도 후보로 견줘 본다 — 한 칸씩 더하는 탐색이 첫 선택에 갇히는 것 보완 */
  const comboCache = {};
  const options = [];
  function scoreCombo(list) {
    const key = list.join('|');
    if (!comboCache[key]) comboCache[key] = autoBuildComboStats(list, cards, st);
    return comboCache[key];
  }
  for (const style of AUTO_BUILD_STYLES) {
    const pool = autoBuildStylePool(style.id);
    const inPool = rank.filter(function (rid) { return pool.indexOf(rid) >= 0; });
    const poolOwned = inPool.length;
    /* 20261228-3: 테마 유물이 열린 슬롯을 다 못 채우면 다른 테마 유물로 억지로 채우지 않고
       후보를 비활성화한다 — 0개면 없음 안내, 1~(slots-1)개면 부족 안내.
       혼합 최강형(전체 보유 유물)은 보유 유물이 슬롯보다 적을 때 부족 안내를 붙이되,
       유물이 1개라도 있으면 가진 만큼만 채워 활성 유지한다 (신규 유저 UX 보호). */
    if (poolOwned < slots && (style.id !== 'mixed' || poolOwned === 0)) {
      options.push({
        id: style.id,
        icon: style.icon,
        name: style.name,
        desc: style.desc,
        relics: [],
        stats: null,
        poolOwned: poolOwned,
        disabled: true,
        lackText: poolOwned === 0
          ? '보유한 ' + style.lack + ' 유물이 없어요'
          : '보유 유물 부족 (' + poolOwned + ' / ' + slots + '개)'
      });
      continue;
    }
    const shortNote = (style.id === 'mixed' && poolOwned < slots)
      ? '보유 유물 부족 (' + poolOwned + ' / ' + slots + '개)' : '';
    const others = rank.filter(function (rid) { return pool.indexOf(rid) < 0; });
    const combo = autoBuildBestCombo(inPool.slice(0, AUTO_BUILD_CAND),
                                     others.slice(0, AUTO_BUILD_CAND), cards, st, slots, comboCache);
    let relics = combo.relics;
    let stats = combo.stats;
    /* 단독 상위 종 3종 묶음 후보 */
    const seed = inPool.slice(0, slots);
    for (const rid of others) {
      if (seed.length >= slots) break;
      seed.push(rid);
    }
    if (seed.length === slots && seed.length > 1) {
      const seedStats = scoreCombo(seed);
      if (autoBuildBetter(seedStats, stats)) { relics = seed.slice(); stats = seedStats; }
    }
    options.push({
      id: style.id,
      icon: style.icon,
      name: style.name,
      desc: style.desc,
      relics: relics,
      stats: stats,
      poolOwned: poolOwned,
      disabled: false,
      lackText: shortNote
    });
  }

  /* ③ 추천 배지 — 활성(사용 가능한) 후보 중 시뮬 승률이 가장 높은 구성 (동률이면 잔여 HP → 격파도 → 라운드 순,
        그것도 같으면 화면 순서(혼합 최강형) 우선). 유물이 없거나 부족해 비활성된 후보는 추천 대상에서 뺀다.
        예전엔 '확정 안정형 vs 확률 돌파형' 둘만 비교해 생존·장기전형이 100%로 이기는 판에서도
        0~1%짜리 확률 구성을 추천하는 일이 있었다. */
  const powerRatio = enemyPower > 0 ? (myPower / enemyPower) : 2;
  let recommend = null;
  let reason = null;
  let bestStats = null;
  for (const opt of options) {
    if (opt.disabled || !opt.stats || !opt.relics.length) continue;
    if (!bestStats || autoBuildBetter(opt.stats, bestStats)) {
      recommend = opt.id;
      reason = AUTO_BUILD_REASONS[opt.id];
      bestStats = opt.stats;
    }
  }

  return {
    cards: cards,
    stage: st,
    slots: slots,
    myPower: myPower,
    enemyPower: enemyPower,
    powerRatio: powerRatio,
    recommend: recommend,
    reason: reason,
    options: options,
    sig: autoBuildSignature()
  };
}

/* 계획을 세운 뒤 저장값이 바뀌었는지 비교하는 지문 (스테이지 · 덱 · 유물 레벨) */
function autoBuildSignature(ownedIds) {
  const lv = (ownedIds || RELIC_IDS).map(function (rid) { return rid + relicLv(rid) + ':' + relicGradeOf(rid); }).join(',');
  return 's' + pve.stage + '|d' + pve.deck.join(',') + '|r' + lv;
}

/* 선택한 구성을 실제로 장착 — 최강 카드 3장 + 그 구성의 유물들 */
function autoBuildApply(plan, styleId) {
  if (battleInProgress()) { toast('전투 중에는 덱을 바꿀 수 없어요'); return null; }
  if (!plan) return null;
  const opt = plan.options.filter(function (o) { return o.id === styleId; })[0];
  if (!opt) return null;
  if (opt.disabled || !opt.relics.length) {
    toast('보유 유물이 부족해 이 구성은 적용할 수 없어요');
    return null;
  }

  const nextDeck = [
    plan.cards[0] ? plan.cards[0].id : null,
    plan.cards[1] ? plan.cards[1].id : null,
    plan.cards[2] ? plan.cards[2].id : null
  ];
  pve.deck = nextDeck;
  relic.equippedList = opt.relics.slice();
  saveRelic();
  saveAutoBuildStyle(styleId);
  saveAll();
  renderAll();

  const names = opt.relics.map(function (rid) {
    return RELIC_BY_ID[rid].icon + ' ' + RELIC_BY_ID[rid].name;
  }).join(' · ');
  toast('✨ ' + opt.name + ' 편성 완료 · 🏺 ' + names);
  return opt;
}

function autoDeck(isAuto) {
  /* 실제로 판이 도는 중에는 덱을 바꾸지 않는다 — 자동 배치는 판이 끝난 뒤로 미뤄 둔다 */
  if (battle && battle.running) {
    if (isAuto) autoDeckDue = true;
    else toast('전투 중에는 덱을 바꿀 수 없어요');
    return;
  }
  /* 수동 자동 배치는 연속 도전의 전투 사이 빈틈에서도 막는다 */
  if (!isAuto && battleInProgress()) { toast('전투 중에는 덱을 바꿀 수 없어요'); return; }
  const top = ITEMS.filter(function (it) { return (owned[it.id] || 0) > 0; })
    .map(function (it) { return { item: it, st: cardStats(it) }; })
    .sort(function (a, b) { return powerOf(b.st) - powerOf(a.st); })
    .slice(0, 3);
  if (!top.length) { if (!isAuto) toast('보유한 카드가 없어요. 먼저 뽑아 보세요!'); return; }
  /* 20261228-8: 신규 첫 튜토리얼 — 자동 배치를 실행하면 완료 */
  if (typeof onboardCoachComplete === 'function') onboardCoachComplete('auto-deck');
  const nextDeck = [
    top[0] ? top[0].item.id : null,
    top[1] ? top[1].item.id : null,
    top[2] ? top[2].item.id : null
  ];
  const deckChanged = pve.deck[0] !== nextDeck[0] || pve.deck[1] !== nextDeck[1] || pve.deck[2] !== nextDeck[2];
  pve.deck = nextDeck;

  /* 🏺 새로 편성한 덱 + 현재 스테이지 기준 최적 유물 조합 (자동 편성 시엔 빈 슬롯만 채워 사용자 조합 유지) */
  const maxS = relicUnlockedSlots();
  const beforeList = equippedRelicIds();
  const cards = deckItems();
  const bestList = autoPickRelics(cards, getStage(pve.stage), maxS);
  let nextList = beforeList.slice();
  if (isAuto) {
    for (const bid of bestList) {
      if (nextList.length >= maxS) break;
      if (nextList.indexOf(bid) < 0) nextList.push(bid);
    }
  } else if (bestList.length) {
    nextList = bestList;
  }
  const relicChanged = nextList.join(',') !== beforeList.join(',');
  if (relicChanged) {
    relic.equippedList = nextList;
    saveRelic();
  }

  if (isAuto && !deckChanged && !relicChanged) return;

  saveAll();
  renderAll();

  const shownList = equippedRelicIds();
  if (isAuto) {
    toast('⚡ 더 강한 조합으로 덱 자동 교체!');
  } else if (shownList.length) {
    const names = shownList.map(function (id) { return RELIC_BY_ID[id].icon + ' ' + RELIC_BY_ID[id].name; }).join(' · ');
    toast('✨ 최강 덱 편성 완료 · 🏺 ' + names);
  } else {
    toast('✨ 최강 카드 3장으로 덱을 편성했어요');
  }
}

/* 전투 중에 뽑은 새 카드로 미뤄 둔 자동 배치를 판이 끝난 뒤 적용한다 */
function flushAutoDeckDue() {
  if (!autoDeckDue) return;
  autoDeckDue = false;
  if (state.autoDeck) autoDeck(true);
}
