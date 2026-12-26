/* ============================================================
   cloud.js — ☁️ 클라우드 세이브 (Supabase) · 세이브 파일 백업/복원
   ------------------------------------------------------------
   · 로그인하지 않아도 이 기기(localStorage)에서 그대로 플레이한다.
   · 로그인하면 게임 저장값(ng_* 키 전부)을 10초 디바운스로 Supabase
     gacha_saves 테이블에 자동 저장하고, 화면을 가리거나 나갈 때
     (visibilitychange · pagehide) 저장을 시도한다.
   · 로그인 직후 클라우드 세이브를 확인한다 —
       클라우드에 없음  → 이 기기 세이브를 첫 저장
       로컬이 비어 있음 → 클라우드 세이브를 바로 불러오기
       둘 다 다름        → 어느 쪽을 쓸지 고를 때까지 자동 저장을 멈춤
   · 세이브 파일(.json) 백업 형식 — 내보내기·불러오기·클라우드 저장 공용:
       { "app":"dopamine-gacha", "kind":"gacha-save-backup", "version":1,
         "exportedAt":"ISO", "count":N, "values": { "ng_state_v5":"…", … } }
     미니앱 저장값(mini-app state get 의 values)과 같은 글자 그대로의 값을 담는다.
   · 로그인 토큰은 ng_ 접두사가 아닌 별도 키(dg_cloud_*)에만 두어
     세이브 내보내기 파일에 섞이지 않는다.
   ============================================================ */
(function () {
  'use strict';

  /* ================= 설정 ================= */

  var SUPABASE_URL = 'https://qhgnzsovptjvqyxofxzp.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_b0G3aYxzgCo31MaORSUsxw_qx8VuMeN';   /* 공개(publishable) 키만 사용 */
  var TABLE = 'gacha_saves';

  /* 이 키들은 ng_ 로 시작하지 않으므로 세이브 파일에 절대 담기지 않는다 */
  var SESSION_KEY = 'dg_cloud_session_v1';   /* { access_token, refresh_token, expires_at, email, user_id } */
  var META_KEY = 'dg_cloud_meta_v1';         /* { savedAt, email, conflict } */
  var NOTICE_KEY = 'dg_cloud_notice_v1';     /* 새로고침 뒤 한 번 보여 줄 안내 */
  var PREV_BACKUP_KEY = 'dg_cloud_backup_v1'; /* 덮어쓰기 직전 세이브 양방향 자동 백업 */
  var BACKUP_TABLE = 'gacha_save_backups';   /* 서버 세이브 스냅샷 표 (supabase-backups.sql) */
  var DAILY_BACKUP_KEY = 'dg_cloud_daily_v1'; /* { userId, date } 하루 1회 daily 스냅샷 표시 (ng_ 아님) */
  var BACKUP_KEEP = 5;                        /* 사용자당 최근 5개만 유지 */

  var AUTO_SAVE_MS = 10000;                  /* 게임 상태 변경 후 자동 저장까지 10초 디바운스 */
  var SAVE_KEY_PREFIX = 'ng_';
  var REQUEST_TIMEOUT_MS = 10000;            /* Supabase 요청 무응답 타임아웃(20261226-3) — 체인·버튼 고착 방지 */
  var CHECK_RETRY_MS = 1500;                 /* 클라우드 확인 실패 상태에서 화면 복귀 재확인 간격 */
  var PREV_BACKUP_FAIL_TEXT = '직전 백업 저장에 실패했어요(저장 공간 부족)';

  var BACKUP_APP = 'dopamine-gacha';
  var BACKUP_KIND = 'gacha-save-backup';
  var BACKUP_VERSION = 1;
  var MIN_PASSWORD_LEN = 6;

  /* ================= 상태 ================= */

  var cloud = {
    session: null,           /* 로그인 세션 */
    meta: null,              /* 마지막 클라우드 저장 시각 등 */
    suppress: false,         /* 세이브를 통째로 갈아끼울 때 자동 저장 훅을 잠근다 */
    blockWrites: false,      /* 세이브를 갈아끼운 뒤 새로고침 직전까지 ng_* 덮어쓰기를 막는다 (pagehide 의 옛 saveAll 차단) */
    dirty: false,            /* 마지막 클라우드 저장 뒤 이 기기 세이브가 바뀜 */
    timer: null,             /* 10초 디바운스 타이머 */
    saveChain: Promise.resolve(),
    backupChain: Promise.resolve(),
    backupTable: null,        /* true | false | null(아직 확인 전) — 서버 백업 표 사용 가능 여부 */
    backups: [],              /* 최근 서버 백업 목록 (최신순) */
    backupsLoading: false,
    backupsError: false,
    backupsOpen: false,
    pendingBackupRestore: null,
    refreshPromise: null,    /* 동시 토큰 갱신 중복 방지 */
    syncChecked: false,      /* 이번 실행에서 클라우드 최신 여부를 확인했는지 */
    checkFailed: false,      /* 클라우드 확인(열기·로그인)이 실패해 아직 자동 저장이 켜지지 않았는지 */
    checkingRemote: false,   /* 원격 최신 여부 확인 중 */
    lastRemoteCheckAt: 0,    /* 마지막 원격 최신 확인 시각 */
    saveSeq: 0,              /* 저장 요청 세대 번호 — 늦게 온 옛 응답이 새 상태를 되감지 않게 */
    metaAppliedSeq: 0,       /* meta 에 반영한 마지막 저장 세대 번호 */
    writeVersion: 0,         /* 로컬 ng_* 쓰기 횟수 — 저장 중 새 변경이 있었는지 판단 */
    lastSaveMs: 0,           /* updated_at 단조 증가용 (ms) */
    hideFlushPending: false, /* 화면 가림 저장이 체인에 대기 중인지 */
    lastHideFlushAt: 0,      /* visibilitychange + pagehide 중복 keepalive 방지 */
    saveErrShown: false,     /* 수동 저장 실패 메시지를 띄운 상태 — 다음 저장 성공 시 지운다 */
    holdAutoSave: false,     /* 세이브 선택 대기 중에는 자동 저장을 멈춘다 */
    pendingConflict: null,   /* { cloudValues, cloudUpdatedAt } */
    pendingConflictPick: null, /* 'cloud' | 'local' 최종 확인 대기 */
    pendingCloudLoad: null,  /* 수동 '클라우드에서 불러오기' 확인 대기 */
    pendingImport: null,     /* 파일 불러오기 확인 대기 { values, name, exportedAt } */
    recoverySession: null    /* 비밀번호 재설정 링크로 들어온 임시 세션 */
  };

  function el(id) { return document.getElementById(id); }

  /* ================= 공통 작은 도우미 ================= */

  function safeParse(raw) {
    try { return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function timeText(ms) {
    var t = Number(ms);
    if (!isFinite(t) || t <= 0) return '—';
    var d = new Date(t);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }

  function fileStamp() {
    var d = new Date();
    return '' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + pad2(d.getHours()) + pad2(d.getMinutes());
  }

  function compactNum(n) {
    n = Math.floor(Number(n) || 0);
    try { if (typeof fmt === 'function') return fmt(n); } catch (e) {}
    if (n >= 1e12) return (n / 1e12).toFixed(2) + 'T';
    if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
    return String(n);
  }

  function setMsg(id, text, kind) {
    var box = el(id);
    if (!box) return;
    box.textContent = text || '';
    box.className = 'cloud-msg' + (text ? ' show' : '') + (kind ? ' ' + kind : '');
  }

  function showConfirm(id) { var x = el(id); if (x) x.hidden = false; }
  function hideConfirm(id) { var x = el(id); if (x) x.hidden = true; }

  function setNotice(text) {
    try { localStorage.setItem(NOTICE_KEY, text); } catch (e) {}
  }

  function toastSafe(text) {
    try { if (typeof toast === 'function') toast(text); } catch (e) {}
  }

  /* ================= 세이브 값 수집 · 정리 ================= */

  /* 이 기기의 ng_* 저장값 전부 (localStorage 에 있는 글자 그대로) */
  function collectLocalValues() {
    var out = {};
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (typeof k === 'string' && k.indexOf(SAVE_KEY_PREFIX) === 0) {
          out[k] = localStorage.getItem(k);
        }
      }
    } catch (e) {}
    return out;
  }

  /* 내보내기 · 클라우드 저장 공용 형식 */
  function buildBackupPayload() {
    var values = collectLocalValues();
    return {
      app: BACKUP_APP,
      kind: BACKUP_KIND,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      count: Object.keys(values).length,
      values: values
    };
  }

  /* 어떤 모양의 JSON 이라도 ng_* 값 묶음으로 꺼낸다.
     지원: { values:{…} } · 미니앱 state get 출력 { data:{ values:{…} } } ·
           { save_data:{ values:{…} } } · { "ng_state_v5":"…", … } 평면 맵 */
  function extractSaveValues(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    var src = null;
    if (obj.values && typeof obj.values === 'object' && !Array.isArray(obj.values)) src = obj.values;
    else if (obj.data && obj.data.values && typeof obj.data.values === 'object') src = obj.data.values;
    else if (obj.save_data && typeof obj.save_data === 'object') return extractSaveValues(obj.save_data);
    else src = obj;

    var out = {};
    var keys = Object.keys(src);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (typeof k !== 'string' || k.indexOf(SAVE_KEY_PREFIX) !== 0) continue;
      var v = src[k];
      if (v === null || v === undefined) continue;
      out[k] = (typeof v === 'string') ? v : JSON.stringify(v);
    }
    if (!Object.keys(out).length) return null;
    if (!out.ng_state_v5 && !out.ng_owned_v5 && !out.ng_pve_v5) return null;
    return out;
  }

  /* 세이브 요약 — 비교 안내에 쓰는 숫자 (게임 저장값에서만 계산) */
  function summarizeSave(values) {
    var s = { has: false, gems: 0, maxCleared: 0, prestige: 0, cards: 0, savedAt: 0 };
    if (!values) return s;
    var st = safeParse(values.ng_state_v5);
    var pv = safeParse(values.ng_pve_v5);
    var pr = safeParse(values.ng_prestige_v5);
    var ow = safeParse(values.ng_owned_v5);
    if (st && typeof st === 'object') {
      s.has = true;
      s.gems = Math.floor(Number(st.gems) || 0);
      s.savedAt = Number(st.lastSavedAt) || 0;
    }
    if (pv && typeof pv === 'object') {
      s.has = true;
      s.maxCleared = Math.floor(Number(pv.maxCleared) || 0);
    }
    if (pr && typeof pr === 'object') s.prestige = Math.floor(Number(pr.count) || 0);
    if (ow && typeof ow === 'object') {
      s.has = true;
      s.cards = Object.keys(ow).length;
    }
    return s;
  }

  function sameValues(a, b) {
    var ka = Object.keys(a).sort();
    var kb = Object.keys(b).sort();
    if (ka.length !== kb.length) return false;
    for (var i = 0; i < ka.length; i++) {
      if (ka[i] !== kb[i] || a[ka[i]] !== b[kb[i]]) return false;
    }
    return true;
  }

  /* 순수 잠수 보상 차이인지 판정 — ng_state_v5 의 gems · lastSavedAt 만 늘어나고
     나머지 모든 키(보유 카드·스테이지·환생·환생 상점·파견·유물·업적·슬롯·미래 키)와
     ng_state_v5 의 모든 필드(뽑기 횟수·천장·스탯 강화 등)가 완전히 같을 때만 true */
  function isPureIdleGain(localValues, cloudValues) {
    if (!localValues || !cloudValues) return false;
    var ka = Object.keys(localValues).sort();
    var kb = Object.keys(cloudValues).sort();
    if (ka.length !== kb.length) return false;
    for (var i = 0; i < ka.length; i++) {
      var k = ka[i];
      if (k !== kb[i]) return false;
      if (k === 'ng_state_v5') continue;
      if (localValues[k] !== cloudValues[k]) return false;
    }
    var ls = safeParse(localValues.ng_state_v5);
    var cs = safeParse(cloudValues.ng_state_v5);
    if (!ls || !cs || typeof ls !== 'object' || typeof cs !== 'object' || Array.isArray(ls) || Array.isArray(cs)) return false;
    var lKeys = Object.keys(ls).sort();
    var cKeys = Object.keys(cs).sort();
    if (lKeys.length !== cKeys.length) return false;
    for (var j = 0; j < lKeys.length; j++) {
      var sk = lKeys[j];
      if (sk !== cKeys[j]) return false;
      if (sk === 'gems' || sk === 'lastSavedAt') continue;
      if (JSON.stringify(ls[sk]) !== JSON.stringify(cs[sk])) return false;
    }
    var lGems = Number(ls.gems), cGems = Number(cs.gems);
    var lTime = Number(ls.lastSavedAt), cTime = Number(cs.lastSavedAt);
    if (!isFinite(lGems) || !isFinite(cGems) || !isFinite(lTime) || !isFinite(cTime)) return false;
    if (lGems < cGems || lTime < cTime) return false;
    return (lGems > cGems || lTime > cTime);
  }

  /* 이 기기 세이브를 values 로 통째로 바꾸고 새로고침
     20261226-3: 기존 ng_* 키를 먼저 지우지 않는다. 이전 값을 prev 스냅샷에 떠 두고
     새 값 쓰기가 모두 성공한 뒤에만 남는 옛 키를 지우며, 쓰다가 실패하면 prev 로 롤백한다. */
  function applySaveValues(values) {
    if (!values) return false;
    var prev = collectLocalValues();

    cloud.suppress = true;
    cloud.blockWrites = false;   /* 내가 쓰는 값은 통과시킨다 */
    if (cloud.timer) { clearTimeout(cloud.timer); cloud.timer = null; }

    var newVals = {};
    Object.keys(values).forEach(function (key) {
      if (key.indexOf(SAVE_KEY_PREFIX) !== 0) return;
      newVals[key] = String(values[key]);
    });
    var newKeys = Object.keys(newVals);
    var writeFailed = false;
    try {
      for (var i = 0; i < newKeys.length; i++) {
        localStorage.setItem(newKeys[i], newVals[newKeys[i]]);
      }
    } catch (e) {
      writeFailed = true;
    }
    if (writeFailed) {
      /* 최대한 이전 스냅샷으로 롤백 — 바뀐 키는 되돌리고 새로 생긴 키는 지운다 */
      newKeys.forEach(function (key) {
        if (prev[key] === newVals[key]) return;
        try {
          if (Object.prototype.hasOwnProperty.call(prev, key)) localStorage.setItem(key, prev[key]);
          else localStorage.removeItem(key);
        } catch (e2) {}
      });
      cloud.suppress = false;
      cloud.blockWrites = false;
      try { localStorage.removeItem(NOTICE_KEY); } catch (e4) {}
      setMsg('cloudMsg', '세이브를 이 기기에 쓰지 못했어요. 브라우저 저장 공간을 확인해 주세요.', 'err');
      return false;
    }
    /* 새 값이 모두 쓰인 뒤에만 새 세이브에 없는 옛 ng_* 키를 지운다 */
    try {
      Object.keys(prev).forEach(function (key) {
        if (!Object.prototype.hasOwnProperty.call(newVals, key)) localStorage.removeItem(key);
      });
    } catch (e3) {}
    cloud.dirty = false;
    /* 새로고침이 실제로 일어나기 전, 옛 메모리 상태를 들고 있는 ui.js 의
       pagehide·visibilitychange saveAll() 이 방금 쓴 값을 덮어쓰지 못하게 막는다. */
    cloud.blockWrites = true;
    setTimeout(function () { cloud.blockWrites = false; cloud.suppress = false; }, 8000);
    location.reload();
    return true;
  }

  /* ================= 세션 저장 (ng_ 아님) ================= */

  function readSession() {
    var s = safeParse((function () { try { return localStorage.getItem(SESSION_KEY); } catch (e) { return null; } })());
    if (!s || typeof s !== 'object' || !s.access_token || !s.refresh_token || !s.user_id) return null;
    return s;
  }

  function writeSession(s) {
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch (e) {}
  }

  function clearStoredSession() {
    try { localStorage.removeItem(SESSION_KEY); } catch (e) {}
  }

  function readMeta() {
    var m = null;
    try { m = safeParse(localStorage.getItem(META_KEY)); } catch (e) {}
    if (!m || typeof m !== 'object') m = {};
    return { savedAt: m.savedAt || null, email: m.email || '', conflict: !!m.conflict, pendingSaveAt: m.pendingSaveAt || null };
  }

  function writeMeta(m) {
    try { localStorage.setItem(META_KEY, JSON.stringify(m)); } catch (e) {}
  }

  function readPrevBackup() {
    var b = null;
    try { b = safeParse(localStorage.getItem(PREV_BACKUP_KEY)); } catch (e) {}
    if (!b || typeof b !== 'object' || !b.values || typeof b.values !== 'object') return null;
    var vals = extractSaveValues({ values: b.values });
    if (!vals) return null;
    return {
      savedAt: b.savedAt || null,
      label: b.label || '직전 세이브',
      values: vals
    };
  }

  function savePrevBackup(values, label) {
    if (!values || !summarizeSave(values).has) return false;
    try {
      localStorage.setItem(PREV_BACKUP_KEY, JSON.stringify({
        savedAt: new Date().toISOString(),
        label: label || '직전 세이브',
        values: values
      }));
      return true;
    } catch (e) {
      return false;
    }
  }

  /* ================= ☁️ 서버 세이브 스냅샷 백업 (gacha_save_backups) =================
     · 하루 1회 첫 클라우드 저장(daily) · 덮어쓰기 직전 기존 클라우드 세이브(before_overwrite)를
       서버에 최근 BACKUP_KEEP(5)개까지 보관하고 오래된 것은 자동으로 지운다.
     · supabase-backups.sql 을 아직 실행하지 않았어도(표 없음 404/PGRST205) 게임·로그인·
       기존 자동 저장은 그대로 작동하고, backupTable=false 로 조용히 표시만 한다. */

  function backupPath(qs) {
    return '/rest/v1/' + BACKUP_TABLE + (qs ? '?' + qs : '');
  }

  function isBackupTableMissing(r) {
    if (!r) return false;
    var d = r.data || {};
    var code = String(d.code || '');
    var msg = String(d.message || d.msg || '');
    if (code === 'PGRST205' || code === '42P01') return true;
    if (/could not find the table.*gacha_save_backups|relation "public\.gacha_save_backups" does not exist/i.test(msg)) return true;
    if (r.status === 404 && !msg) return true;
    return false;
  }

  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[<>&"]/g, function (ch) {
      return ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '&' ? '&amp;' : '&quot;';
    });
  }

  function markBackupTableMissing() {
    cloud.backupTable = false;
    cloud.backups = [];
    cloud.backupsError = false;
    renderBackupsUI();
  }

  function buildPayloadFromValues(values) {
    if (!values || typeof values !== 'object') return null;
    if (values.values && typeof values.values === 'object' && !Array.isArray(values.values)) values = values.values;
    var out = {};
    var keys = Object.keys(values);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (typeof k !== 'string' || k.indexOf(SAVE_KEY_PREFIX) !== 0) continue;
      if (values[k] === null || values[k] === undefined) continue;
      out[k] = String(values[k]);
    }
    if (!Object.keys(out).length) return null;
    return {
      app: BACKUP_APP,
      kind: BACKUP_KIND,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      count: Object.keys(out).length,
      values: out
    };
  }

  function readDailyBackupMark() {
    try { return safeParse(localStorage.getItem(DAILY_BACKUP_KEY)) || null; } catch (e) { return null; }
  }

  function writeDailyBackupMark(userId, date) {
    try { localStorage.setItem(DAILY_BACKUP_KEY, JSON.stringify({ userId: userId, date: date })); } catch (e) {}
  }

  function todayStamp() {
    var d = new Date();
    return '' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
  }

  function reasonLabel(reason) {
    if (reason === 'before_overwrite') return '변경 전 보관';
    if (reason === 'daily') return '일일 자동 백업';
    if (reason === 'manual') return '직접 백업';
    return '자동 백업';
  }

  async function pruneBackups(targetUser) {
    var uid = encodeURIComponent(targetUser);
    var r = await restCall(backupPath('user_id=eq.' + uid + '&select=id&order=created_at.desc,id.desc&limit=100'));
    if (isBackupTableMissing(r)) { markBackupTableMissing(); return; }
    if (!r.ok || !Array.isArray(r.data) || r.data.length <= BACKUP_KEEP) return;
    var extra = [];
    for (var i = BACKUP_KEEP; i < r.data.length; i++) {
      var id = r.data[i] && r.data[i].id;
      if (id !== null && id !== undefined && /^[0-9]+$/.test(String(id))) extra.push(String(id));
    }
    if (!extra.length) return;
    await restCall(backupPath('user_id=eq.' + uid + '&id=in.(' + extra.join(',') + ')'), {
      method: 'DELETE',
      headers: { 'Prefer': 'return=minimal' }
    });
  }

  async function insertBackup(values, reason, targetUser) {
    if (!cloud.session || cloud.session.user_id !== targetUser) return { ok: false, noSession: true };
    if (cloud.backupTable === false) return { ok: false, missing: true };
    var payload = buildPayloadFromValues(values);
    if (!payload) return { ok: false, empty: true };
    var sum = summarizeSave(payload.values);
    if (!sum.has) return { ok: false, empty: true };
    var summary = { maxCleared: sum.maxCleared, prestige: sum.prestige, gems: sum.gems, cards: sum.cards };
    var r = await restCall(backupPath(''), {
      method: 'POST',
      headers: { 'Prefer': 'return=minimal' },
      body: { user_id: targetUser, save_data: payload, reason: reason || 'auto', summary: summary }
    });
    if (isBackupTableMissing(r)) { markBackupTableMissing(); return { ok: false, missing: true }; }
    if (!r.ok) return r;
    cloud.backupTable = true;
    await pruneBackups(targetUser);
    if (cloud.backupsOpen) fetchBackups();
    return { ok: true };
  }

  function enqueueBackup(values, reason) {
    var targetUser = cloud.session ? cloud.session.user_id : null;
    if (!targetUser) return Promise.resolve({ ok: false, noSession: true });
    var run = function () {
      if (!cloud.session || cloud.session.user_id !== targetUser) return Promise.resolve({ ok: false, noSession: true });
      if (cloud.backupTable === false) return Promise.resolve({ ok: false, missing: true });
      return insertBackup(values, reason, targetUser).catch(function () { return { ok: false, network: true }; });
    };
    cloud.backupChain = cloud.backupChain.then(run, run);
    return cloud.backupChain;
  }

  /* 하루 1회 첫 클라우드 저장 시 daily 스냅샷 */
  function maybeDailyBackup(values) {
    if (!cloud.session || !cloud.syncChecked || cloud.backupTable === false) return;
    var uid = cloud.session.user_id;
    var today = todayStamp();
    var mark = readDailyBackupMark();
    if (mark && mark.userId === uid && mark.date === today) return;
    enqueueBackup(values, 'daily').then(function (res) {
      if (!res || !res.ok) return;
      writeDailyBackupMark(uid, today);
      if (cloud.backupsOpen) fetchBackups();
    });
  }

  async function fetchBackups() {
    if (!cloud.session) { cloud.backups = []; renderBackupsUI(); return; }
    if (cloud.backupTable === false) { renderBackupsUI(); return; }
    var targetUser = cloud.session.user_id;
    var uid = encodeURIComponent(targetUser);
    cloud.backupsLoading = true;
    cloud.backupsError = false;
    renderBackupsUI();
    var r = await restCall(backupPath('user_id=eq.' + uid + '&select=id,reason,summary,created_at&order=created_at.desc,id.desc&limit=' + BACKUP_KEEP));
    if (!cloud.session || cloud.session.user_id !== targetUser) return;
    cloud.backupsLoading = false;
    if (isBackupTableMissing(r)) { markBackupTableMissing(); return; }
    if (!r.ok) { cloud.backupsError = true; renderBackupsUI(); return; }
    cloud.backupTable = true;
    cloud.backups = Array.isArray(r.data) ? r.data : [];
    renderBackupsUI();
  }

  async function promptServerBackupRestore(id) {
    if (!cloud.session) return;
    var safeId = String(id == null ? '' : id).replace(/[^0-9]/g, '');
    if (!safeId) return;
    cloud.pendingBackupRestore = null;
    hideConfirm('cloudServerRestoreConfirm');
    var targetUser = cloud.session.user_id;
    var uid = encodeURIComponent(targetUser);
    setMsg('cloudFileMsg', '서버 백업을 확인하는 중…', '');
    var r = await restCall(backupPath('user_id=eq.' + uid + '&id=eq.' + safeId + '&select=id,reason,summary,created_at,save_data&limit=1'));
    if (!cloud.session || cloud.session.user_id !== targetUser) return;
    if (isBackupTableMissing(r)) { markBackupTableMissing(); setMsg('cloudFileMsg', '', ''); return; }
    if (!r.ok) {
      setMsg('cloudFileMsg', r.noSession ? '로그인이 만료됐어요. 다시 로그인해 주세요.' : cloudErrorText(r), 'err');
      return;
    }
    var row = Array.isArray(r.data) ? r.data[0] : null;
    var vals = row ? extractSaveValues(row.save_data) : null;
    if (!vals) { setMsg('cloudFileMsg', '이 백업을 읽을 수 없어요.', 'err'); return; }
    var sum = summarizeSave(vals);
    cloud.pendingBackupRestore = { id: safeId, values: vals, reason: row.reason || '', createdAt: row.created_at || null };
    var box = el('cloudServerRestoreSummary');
    if (box) {
      box.innerHTML =
        '<div class="cloud-cmp-row"><span class="cloud-cmp-k">☁️ 서버 백업 · ' + escHtml(reasonLabel(row.reason)) + '</span>' +
        '<span class="cloud-cmp-t">' + escHtml(timeText(Date.parse(row.created_at || ''))) + '</span></div>' +
        '<div class="cloud-cmp-v cloud-cmp-v-wide">STAGE ' + sum.maxCleared + ' · 💫 ' + sum.prestige + '회 · 🍔 ' + compactNum(sum.gems) + ' · 🃏 ' + sum.cards + '종</div>' +
        '<div class="cloud-warn">지금 이 기기의 세이브가 이 시점으로 되돌아갑니다. 지금 세이브는 기기 직전 백업에 보관한 뒤 되돌려요. 백업 저장에 실패하면 알려 드려요.</div>';
    }
    showConfirm('cloudServerRestoreConfirm');
    setMsg('cloudFileMsg', '', '');
    renderBackupsUI();
  }

  function confirmServerBackupRestore() {
    var pending = cloud.pendingBackupRestore;
    cloud.pendingBackupRestore = null;
    hideConfirm('cloudServerRestoreConfirm');
    if (!pending || !pending.values) { renderBackupsUI(); return; }
    var cur = collectLocalValues();
    var prevOk = savePrevBackup(cur, '서버 백업 복구 직전 세이브');
    cloud.meta = cloud.meta || readMeta();
    cloud.meta.conflict = false;
    writeMeta(cloud.meta);
    cloud.pendingConflict = null;
    cloud.pendingConflictPick = null;
    cloud.holdAutoSave = false;
    setNotice(prevOk ? '서버 백업 시점으로 복구했어요.' : '⚠️ 서버 백업 시점으로 복구했지만 ' + PREV_BACKUP_FAIL_TEXT + '.');
    applySaveValues(pending.values);
  }

  function renderBackupsUI() {
    var row = el('cloudServerBackupRow');
    var panel = el('cloudServerBackupPanel');
    var btn = el('cloudServerBackupBtn');
    var logged = !!cloud.session;
    if (row) row.hidden = !logged;
    if (!logged) {
      cloud.backupsOpen = false;
      cloud.pendingBackupRestore = null;
    }
    if (panel) panel.hidden = !logged || !cloud.backupsOpen;
    if (btn) btn.setAttribute('aria-expanded', (logged && cloud.backupsOpen) ? 'true' : 'false');
    var confirmBox = el('cloudServerRestoreConfirm');
    if (confirmBox) confirmBox.hidden = !(logged && cloud.pendingBackupRestore);
    if (!logged || !cloud.backupsOpen) return;

    var status = el('cloudServerBackupStatus');
    if (status) {
      if (cloud.backupTable === false) status.textContent = '⚠️ 서버 백업 SQL 미적용 — Supabase SQL Editor에서 supabase-backups.sql을 실행해 주세요.';
      else if (cloud.backupsLoading && !cloud.backups.length) status.textContent = '서버 백업 기록을 불러오는 중…';
      else if (cloud.backupsError) status.textContent = '서버 백업 기록을 불러오지 못했어요. 연결을 확인해 주세요.';
      else if (cloud.backupTable === null) status.textContent = '서버 백업 기록을 불러오는 중…';
      else if (!cloud.backups.length) status.textContent = '아직 서버 백업 기록이 없어요. 클라우드에 저장하면 자동으로 남아요.';
      else status.textContent = '최근 ' + cloud.backups.length + '개 (최신순) — 누르면 그 시점 복구를 확인해요.';
    }
    var list = el('cloudServerBackupList');
    if (!list) return;
    if (cloud.backupTable === false || !cloud.backups.length) { list.innerHTML = ''; return; }
    var html = '';
    for (var i = 0; i < cloud.backups.length; i++) {
      var b = cloud.backups[i] || {};
      var s = b.summary || {};
      var whenMs = Date.parse(b.created_at || '');
      var rid = String(b.id == null ? '' : b.id).replace(/[^0-9]/g, '');
      html += '<button type="button" class="cloud-backup-item" data-backup-id="' + rid + '">' +
        '<span class="cbi-top"><b>' + escHtml(timeText(whenMs)) + '</b><span class="cbi-reason">' + escHtml(reasonLabel(b.reason)) + '</span></span>' +
        '<span class="cbi-meta">STAGE ' + Math.floor(Number(s.maxCleared) || 0) + ' · 💫 ' + Math.floor(Number(s.prestige) || 0) + '회</span>' +
        '</button>';
    }
    list.innerHTML = html;
  }

  /* ================= 로컬 저장 감지 (10초 디바운스) ================= */

  function installLocalWriteHook() {
    try {
      var proto = window.Storage && window.Storage.prototype;
      if (!proto || proto.__dgCloudHooked) return;
      var origSet = proto.setItem;
      proto.setItem = function (k, v) {
        if (cloud.blockWrites && typeof k === 'string' && k.indexOf(SAVE_KEY_PREFIX) === 0) return;
        origSet.call(this, k, v);
        try {
          if (this === window.localStorage && typeof k === 'string' && k.indexOf(SAVE_KEY_PREFIX) === 0) {
            onLocalGameWrite();
          }
        } catch (e) {}
      };
      proto.__dgCloudHooked = true;
    } catch (e) {}
  }

  function onLocalGameWrite() {
    if (cloud.suppress) return;
    cloud.dirty = true;
    cloud.writeVersion++;
    if (!cloud.session) { renderCloudUI(); return; }
    if (cloud.holdAutoSave || !cloud.syncChecked) { renderCloudUI(); return; }   /* 확인 전·선택 대기 중엔 자동 저장 보류 */
    if (cloud.timer) clearTimeout(cloud.timer);
    cloud.timer = setTimeout(function () {
      cloud.timer = null;
      if (cloud.holdAutoSave || !cloud.syncChecked) return;
      enqueueSave({ keepalive: false, silent: true });     /* 자동 업서트 */
    }, AUTO_SAVE_MS);
    renderCloudUI();
  }

  /* ================= Supabase 호출 ================= */

  function apiHeaders(token, extra) {
    var h = { 'apikey': SUPABASE_KEY };
    if (token) h['Authorization'] = 'Bearer ' + token;
    if (extra) { for (var k in extra) { if (Object.prototype.hasOwnProperty.call(extra, k)) h[k] = extra[k]; } }
    return h;
  }

  function parseJsonText(text) {
    if (!text) return { ok: true, empty: true, data: null };
    try { return { ok: true, empty: false, data: JSON.parse(text) }; }
    catch (e) { return { ok: false, empty: false, data: null }; }
  }

  /* fetch + 본문 읽기 + 타임아웃(20261226-3)
     응답을 영영 기다리지 않는다 — 타임아웃되면 TimeoutError 로 끝나 요청 체인이 풀린다. */
  function fetchWithTimeout(url, init) {
    var ctrl = (typeof AbortController === 'function') ? new AbortController() : null;
    if (ctrl) init.signal = ctrl.signal;
    var timer = null;
    var timeoutP = new Promise(function (_, reject) {
      timer = setTimeout(function () {
        try { if (ctrl) ctrl.abort(); } catch (e) {}
        var err = new Error('request timeout');
        err.name = 'TimeoutError';
        reject(err);
      }, REQUEST_TIMEOUT_MS);
    });
    var workP = fetch(url, init).then(function (res) {
      return res.text().then(function (text) {
        return { res: res, text: text };
      }, function () {
        return { res: res, text: null };
      });
    });
    return Promise.race([workP, timeoutP]).then(function (r) {
      clearTimeout(timer);
      return r;
    }, function (err) {
      clearTimeout(timer);
      throw err;
    });
  }

  /* Auth 요청 (signup · token · logout · recover · user) */
  async function authCall(path, body, token, method) {
    var out;
    try {
      out = await fetchWithTimeout(SUPABASE_URL + path, {
        method: method || 'POST',
        headers: apiHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify(body || {})
      });
    } catch (e) {
      return { ok: false, status: 0, data: null, network: true };
    }
    var pr = parseJsonText(out.text);
    return { ok: out.res.ok, status: out.res.status, data: pr.data };
  }

  function sessionFromAuth(data, fallbackEmail) {
    if (!data || !data.access_token || !data.refresh_token || !data.user) return null;
    return {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000,
      email: data.user.email || fallbackEmail || '',
      user_id: data.user.id
    };
  }

  function authErrorText(r) {
    if (r.network) return '인터넷에 연결되지 않았어요. 연결을 확인한 뒤 다시 시도해 주세요.';
    var d = r.data || {};
    var code = d.error_code || d.error || '';
    var msg = d.msg || d.message || d.error_description || '';
    if (code === 'invalid_credentials' || /invalid login credentials/i.test(msg)) return '이메일 또는 비밀번호가 맞지 않아요.';
    if (code === 'email_not_confirmed' || /email not confirmed/i.test(msg)) return '이메일 인증이 아직 켜져 있어요. Supabase에서 Confirm email을 끄고 저장해 주세요.';
    if (code === 'user_already_exists' || /already registered/i.test(msg)) return '이미 가입된 이메일이에요. 로그인해 주세요.';
    if (code === 'weak_password' || /password/i.test(msg)) return '비밀번호는 ' + MIN_PASSWORD_LEN + '자 이상으로 해 주세요.';
    if (code === 'email_address_invalid' || /invalid email/i.test(msg) || /unable to validate email/i.test(msg)) return '이메일 주소 형식을 확인해 주세요.';
    if (code === 'signup_disabled') return '지금은 새 회원가입이 막혀 있어요.';
    if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || r.status === 429) return '요청이 너무 잦아요. 잠시 뒤 다시 시도해 주세요.';
    if (r.status === 401) return '인증 정보가 올바르지 않아요.';
    return '처리하지 못했어요' + (msg ? ' (' + msg + ')' : '') + '. 잠시 뒤 다시 시도해 주세요.';
  }

  function cloudErrorText(r) {
    if (r.network) return '인터넷에 연결되지 않았어요. 연결을 확인한 뒤 다시 시도해 주세요.';
    if (r.timeout || r.error === 'timeout') return '클라우드 응답이 없어요. 잠시 뒤 다시 시도해 주세요.';
    if (r.invalidJson || r.error === 'invalid_json') return '클라우드 응답을 제대로 읽지 못했어요. 잠시 뒤 다시 시도해 주세요.';
    var d = r.data || {};
    var code = d.code || '';
    var msg = d.message || d.msg || '';
    if (r.status === 404 || code === 'PGRST205' || /could not find the table|does not exist/i.test(msg)) {
      return '클라우드 저장소가 아직 만들어지지 않았어요. Supabase SQL Editor에서 supabase-setup.sql을 실행해 주세요.';
    }
    if (code === '42501' || /permission denied/i.test(msg) || r.status === 401 || r.status === 403) {
      return '클라우드 저장소 권한 문제예요. supabase-setup.sql을 실행했는지 확인하거나 다시 로그인해 주세요.';
    }
    return '클라우드 요청을 처리하지 못했어요' + (msg ? ' (' + msg + ')' : '') + '. 잠시 뒤 다시 시도해 주세요.';
  }

  /* refresh_token 갱신은 한 번에 하나만 실행해 중복 요청으로 새 세션이 지워지는 문제를 막는다 */
  function refreshSessionOnce(staleToken) {
    if (cloud.refreshPromise) return cloud.refreshPromise;

    var stored = readSession();
    if (stored && stored.refresh_token && staleToken && stored.refresh_token !== staleToken &&
        Date.now() < (Number(stored.expires_at) || 0) - 60000) {
      cloud.session = stored;
      return Promise.resolve({ ok: true, session: stored });
    }

    var target = (stored && stored.refresh_token) ? stored : cloud.session;
    if (!target || !target.refresh_token) return Promise.resolve({ ok: false, noSession: true });
    var usedToken = target.refresh_token;

    cloud.refreshPromise = (async function () {
      var r = await authCall('/auth/v1/token?grant_type=refresh_token', { refresh_token: usedToken });
      if (r.ok && r.data && r.data.access_token) {
        var next = sessionFromAuth(r.data, target.email);
        if (next) {
          cloud.session = next;
          writeSession(next);
          return { ok: true, session: next };
        }
      }
      if (r.network) return { ok: false, network: true, session: target };

      /* 다른 탭이나 직전 요청이 이미 새 토큰을 저장해 뒀다면 덮어쓰거나 지우지 않는다 */
      var latest = readSession();
      if (latest && latest.refresh_token && latest.refresh_token !== usedToken) {
        cloud.session = latest;
        return { ok: true, session: latest };
      }

      if (r.status >= 400 && r.status < 500) {
        cloud.session = null;
        clearStoredSession();
        renderCloudUI();
      }
      return { ok: false, status: r.status, data: r.data };
    })();

    cloud.refreshPromise.then(
      function () { cloud.refreshPromise = null; },
      function () { cloud.refreshPromise = null; }
    );
    return cloud.refreshPromise;
  }

  /* 액세스 토큰이 만료됐으면 refresh_token 으로 조용히 갱신 */
  async function ensureFreshSession() {
    var s = cloud.session;
    if (!s) return null;
    if (Date.now() < (Number(s.expires_at) || 0) - 60000) return s;

    var stored = readSession();
    if (stored && stored.refresh_token && Date.now() < (Number(stored.expires_at) || 0) - 60000) {
      cloud.session = stored;
      return stored;
    }

    var res = await refreshSessionOnce(s.refresh_token);
    if (res.ok && res.session) return res.session;
    if (res.network) return res.session || s;   /* 오프라인 — 세션은 지우지 않고 요청을 시도하게 둔다 */
    return null;
  }

  /* REST 요청 — 401 이면 토큰을 한 번 갱신하고 다시 시도.
     20261226-3: 무응답 타임아웃과 깨진 JSON 응답(HTTP 200 HTML 등)을 실패(invalid_json)로 돌려
     '세이브 없음'으로 오인해 서버 세이브를 덮어쓰는 일을 막는다. */
  async function restCall(path, opts) {
    opts = opts || {};
    var s = await ensureFreshSession();
    if (!s) return { ok: false, status: 401, data: null, noSession: true };

    var headers = apiHeaders(s.access_token, opts.headers || {});
    var init = { method: opts.method || 'GET', headers: headers };
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    if (opts.keepalive) init.keepalive = true;

    var out;
    try {
      out = await fetchWithTimeout(SUPABASE_URL + path, init);
    } catch (e) {
      var isTimeout = !!(e && (e.name === 'TimeoutError' || e.name === 'AbortError'));
      if (isTimeout) return { ok: false, status: 0, data: null, network: false, timeout: true, error: 'timeout' };
      return { ok: false, status: 0, data: null, network: true };
    }
    var res = out.res;
    var pr = parseJsonText(out.text);
    var data = pr.data;

    if (res.status === 401 && !opts._retried && cloud.session) {
      var retryOpts = {};
      for (var k in opts) { if (Object.prototype.hasOwnProperty.call(opts, k)) retryOpts[k] = opts[k]; }
      retryOpts._retried = true;
      var rr = await refreshSessionOnce(s.refresh_token);
      if (rr.ok && rr.session) return restCall(path, retryOpts);
    }
    if (!pr.ok) {
      return { ok: false, status: res.status, data: null, invalidJson: true, error: 'invalid_json' };
    }
    return { ok: res.ok, status: res.status, data: data };
  }

  async function fetchCloudSave() {
    if (!cloud.session) return { ok: false, noSession: true };
    var path = '/rest/v1/' + TABLE + '?user_id=eq.' + encodeURIComponent(cloud.session.user_id) + '&select=save_data,updated_at&limit=1';
    var r = await restCall(path);
    if (!r.ok) return r;
    var rows = Array.isArray(r.data) ? r.data : [];
    return { ok: true, status: r.status, row: rows[0] || null };
  }

  async function upsertCloudSave(opts, seq) {
    opts = opts || {};
    if (!cloud.session) return { ok: false, noSession: true };
    if (!seq) seq = ++cloud.saveSeq;
    var payload = buildBackupPayload();
    /* updated_at 은 절대 뒤로 가지 않게 단조 증가(ms) — 같은 밀리초·시계 보정에 밀리지 않는다 */
    var nowMs = Date.now();
    if (nowMs <= cloud.lastSaveMs) nowMs = cloud.lastSaveMs + 1;
    cloud.lastSaveMs = nowMs;
    var iso = new Date(nowMs).toISOString();
    payload.exportedAt = iso;
    var writeVerAtStart = cloud.writeVersion;
    /* 앱 종료 직전 keepalive 저장이 서버에 먼저 도착하고 응답 콜백 전에 앱이 꺼져도
       다음 실행에서 같은 기기 저장으로 알아볼 수 있도록 요청 전에 pendingSaveAt 을 기록한다. */
    cloud.meta = cloud.meta || readMeta();
    cloud.meta.pendingSaveAt = iso;
    writeMeta(cloud.meta);
    var r = await restCall('/rest/v1/' + TABLE, {
      method: 'POST',
      headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
      body: { user_id: cloud.session.user_id, save_data: payload, updated_at: iso },
      keepalive: !!opts.keepalive
    });
    if (r.ok) {
      /* 늦게 도착한 옛 세대 응답이 서버의 최신 세이브나 로컬 meta.savedAt·dirty 를 되감지 않게 한다 */
      if (seq > cloud.metaAppliedSeq) {
        cloud.metaAppliedSeq = seq;
        cloud.meta = { savedAt: iso, email: cloud.session.email || '', conflict: cloud.holdAutoSave, pendingSaveAt: null };
        writeMeta(cloud.meta);
        if (cloud.writeVersion === writeVerAtStart) cloud.dirty = false;
        if (cloud.saveErrShown) { cloud.saveErrShown = false; setMsg('cloudMsg', '', ''); }
        renderCloudUI();
        maybeDailyBackup(payload.values);   /* 하루 1회 첫 클라우드 저장이면 서버 스냅샷 남김 */
      }
    }
    return r;
  }

  /* 저장 요청을 한 줄로 세워 차례대로 보낸다 (겹쳐서 덮어쓰지 않게)
     20261226-3: 요청마다 세대 번호(seq)를 붙이고 화면 가림 저장도 같은 체인에 넣는다 */
  function enqueueSave(opts) {
    opts = opts || {};
    var seq = ++cloud.saveSeq;
    var run = function () {
      if (!cloud.session) return Promise.resolve({ ok: false, noSession: true });
      if (opts.hideFlush) cloud.hideFlushPending = false;
      return upsertCloudSave(opts, seq).catch(function () { return { ok: false, status: 0, network: true }; });
    };
    cloud.saveChain = cloud.saveChain.then(run, run);
    return cloud.saveChain;
  }

  /* 화면이 가려지거나 페이지를 나갈 때 저장 시도 — 같은 체인에 넣어 차례를 지키게 하고,
     모바일에서 visibilitychange + pagehide 가 잇달아 와도 한 번만 보낸다 */
  function flushOnHide() {
    if (!cloud.session || cloud.holdAutoSave || !cloud.syncChecked) return;
    if (cloud.timer) { clearTimeout(cloud.timer); cloud.timer = null; }
    var now = Date.now();
    if (cloud.hideFlushPending) return;
    if (now - cloud.lastHideFlushAt < 800) return;
    cloud.lastHideFlushAt = now;
    cloud.hideFlushPending = true;
    try {
      enqueueSave({ keepalive: true, hideFlush: true });
    } catch (e) { cloud.hideFlushPending = false; }
  }

  /* ================= 로그인 · 가입 · 로그아웃 ================= */

  function setAuthBusy(b) {
    ['cloudLoginBtn', 'cloudSignupBtn', 'cloudForgotBtn'].forEach(function (id) {
      var x = el(id);
      if (x) x.disabled = !!b;
    });
  }

  function setPanelBusy(b) {
    ['cloudSaveNowBtn', 'cloudLoadBtn', 'cloudLogoutBtn', 'cloudPickCloudBtn', 'cloudPickLocalBtn', 'cloudPickYesBtn', 'cloudPickNoBtn'].forEach(function (id) {
      var x = el(id);
      if (x) x.disabled = !!b;
    });
  }

  async function doLogin() {
    var email = String((el('cloudEmail') && el('cloudEmail').value) || '').trim();
    var password = String((el('cloudPassword') && el('cloudPassword').value) || '');
    if (!email || email.indexOf('@') < 1) return setMsg('cloudAuthMsg', '이메일 주소를 입력해 주세요.', 'err');
    if (!password) return setMsg('cloudAuthMsg', '비밀번호를 입력해 주세요.', 'err');
    setAuthBusy(true);
    setMsg('cloudAuthMsg', '로그인 중…', '');
    var r = await authCall('/auth/v1/token?grant_type=password', { email: email, password: password });
    setAuthBusy(false);
    var s = (r.ok && r.data) ? sessionFromAuth(r.data, email) : null;
    if (!s) { setMsg('cloudAuthMsg', authErrorText(r), 'err'); return; }
    cloud.session = s;
    writeSession(s);
    if (el('cloudPassword')) el('cloudPassword').value = '';
    setMsg('cloudAuthMsg', '', '');
    renderCloudUI();
    await afterLogin();
  }

  async function doSignup() {
    var email = String((el('cloudEmail') && el('cloudEmail').value) || '').trim();
    var password = String((el('cloudPassword') && el('cloudPassword').value) || '');
    if (!email || email.indexOf('@') < 1) return setMsg('cloudAuthMsg', '이메일 주소를 입력해 주세요.', 'err');
    if (password.length < MIN_PASSWORD_LEN) return setMsg('cloudAuthMsg', '비밀번호는 ' + MIN_PASSWORD_LEN + '자 이상으로 정해 주세요.', 'err');
    setAuthBusy(true);
    setMsg('cloudAuthMsg', '회원가입 중…', '');
    var r = await authCall('/auth/v1/signup', { email: email, password: password });
    setAuthBusy(false);
    if (!r.ok) { setMsg('cloudAuthMsg', authErrorText(r), 'err'); return; }
    /* 이메일 인증을 끈 프로젝트라면 가입 즉시 세션이 온다 */
    var s = (r.data && r.data.access_token) ? sessionFromAuth(r.data, email) : null;
    if (s) {
      cloud.session = s;
      writeSession(s);
      if (el('cloudPassword')) el('cloudPassword').value = '';
      setMsg('cloudAuthMsg', '', '');
      renderCloudUI();
      await afterLogin();
      return;
    }
    setMsg('cloudAuthMsg', '가입 확인이 필요해요. Supabase에서 Confirm email을 끄고 저장해 주세요.', 'ok');
  }

  async function doForgotPassword() {
    var email = String((el('cloudEmail') && el('cloudEmail').value) || '').trim();
    if (!email || email.indexOf('@') < 1) return setMsg('cloudAuthMsg', '비밀번호를 찾을 이메일 주소를 입력해 주세요.', 'err');
    setAuthBusy(true);
    setMsg('cloudAuthMsg', '재설정 메일 보내는 중…', '');
    var redirectTo = location.origin + location.pathname;
    var r = await authCall('/auth/v1/recover?redirect_to=' + encodeURIComponent(redirectTo), { email: email });
    setAuthBusy(false);
    if (!r.ok) { setMsg('cloudAuthMsg', authErrorText(r), 'err'); return; }
    setMsg('cloudAuthMsg', '가입된 이메일이라면 재설정 메일을 보냈어요. 메일이 안 오면 스팸함을 확인하거나 먼저 회원가입해 주세요.', 'ok');
  }

  async function doResetPasswordSave() {
    var rs = cloud.recoverySession;
    if (!rs || !rs.access_token) {
      cloud.recoverySession = null;
      renderCloudUI();
      setMsg('cloudAuthMsg', '재설정 링크가 만료됐어요. 다시 비밀번호 찾기를 눌러 주세요.', 'err');
      return;
    }
    var pw = String((el('cloudNewPassword') && el('cloudNewPassword').value) || '');
    if (pw.length < MIN_PASSWORD_LEN) return setMsg('cloudResetMsg', '새 비밀번호는 ' + MIN_PASSWORD_LEN + '자 이상으로 정해 주세요.', 'err');
    var saveBtn = el('cloudResetSaveBtn');
    if (saveBtn) saveBtn.disabled = true;
    setMsg('cloudResetMsg', '변경 중…', '');
    var r = await authCall('/auth/v1/user', { password: pw }, rs.access_token, 'PUT');
    if (saveBtn) saveBtn.disabled = false;
    if (!r.ok) { setMsg('cloudResetMsg', authErrorText(r), 'err'); return; }

    var nextEmail = (r.data && r.data.email) || rs.email || '';
    var nextUserId = (r.data && r.data.id) || rs.user_id || '';
    cloud.recoverySession = null;
    if (el('cloudNewPassword')) el('cloudNewPassword').value = '';
    setMsg('cloudResetMsg', '', '');

    if (rs.refresh_token && nextUserId) {
      var s = {
        access_token: rs.access_token,
        refresh_token: rs.refresh_token,
        expires_at: rs.expires_at || (Date.now() + 3600 * 1000),
        email: nextEmail,
        user_id: nextUserId
      };
      cloud.session = s;
      writeSession(s);
      renderCloudUI();
      setMsg('cloudMsg', '비밀번호를 바꿨어요!', 'ok');
      toastSafe('🔑 비밀번호를 바꿨어요');
      await afterLogin();
    } else {
      renderCloudUI();
      setMsg('cloudAuthMsg', '비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.', 'ok');
    }
  }

  function cancelResetPassword() {
    cloud.recoverySession = null;
    if (el('cloudNewPassword')) el('cloudNewPassword').value = '';
    setMsg('cloudResetMsg', '', '');
    renderCloudUI();
  }

  function parseRecoveryFromHash() {
    var h = String(location.hash || '');
    if (!h || h.indexOf('access_token=') === -1) return null;
    var q = h.charAt(0) === '#' ? h.slice(1) : h;
    var params;
    try { params = new URLSearchParams(q); } catch (e) { return null; }
    if (params.get('type') !== 'recovery') return null;
    var accessToken = params.get('access_token') || '';
    var refreshToken = params.get('refresh_token') || '';
    var expiresIn = Number(params.get('expires_in')) || 3600;
    if (!accessToken) return null;
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_at: Date.now() + expiresIn * 1000,
      email: '',
      user_id: ''
    };
  }

  async function doLogout() {
    var s = cloud.session;
    setPanelBusy(true);
    if (s && s.access_token) {
      try { await authCall('/auth/v1/logout', {}, s.access_token); } catch (e) {}
    }
    cloud.session = null;
    clearStoredSession();
    cloud.pendingConflict = null;
    cloud.pendingConflictPick = null;
    cloud.pendingCloudLoad = null;
    cloud.holdAutoSave = false;
    cloud.syncChecked = false;
    cloud.checkFailed = false;
    cloud.backups = [];
    cloud.backupsLoading = false;
    cloud.backupsError = false;
    cloud.backupsOpen = false;
    cloud.pendingBackupRestore = null;
    if (cloud.timer) { clearTimeout(cloud.timer); cloud.timer = null; }
    cloud.meta = cloud.meta || readMeta();
    cloud.meta.conflict = false;
    writeMeta(cloud.meta);
    hideConfirm('cloudLoadConfirm');
    hideConfirm('cloudImportConfirm');
    hideConfirm('cloudServerRestoreConfirm');
    setPanelBusy(false);
    setMsg('cloudAuthMsg', '', '');
    setMsg('cloudMsg', '로그아웃했어요. 이 기기의 세이브는 그대로 남아 있어요.', '');
    renderCloudUI();
  }

  /* ================= 로그인 직후 자동 확인 ================= */

  /* 진행도(환생 → 스테이지 → 카드 → 버거)가 앞선 쪽, 같으면 더 최근 저장된 쪽을 추천 */
  function pickRecommendedSide(localSum, localWhen, cloudSum, cloudWhen) {
    var keys = ['prestige', 'maxCleared', 'cards', 'gems'];
    for (var i = 0; i < keys.length; i++) {
      var lv = Number(localSum[keys[i]]) || 0;
      var cv = Number(cloudSum[keys[i]]) || 0;
      if (lv > cv) return 'local';
      if (cv > lv) return 'cloud';
    }
    var lt = Number(localWhen) || 0;
    var ct = Number(cloudWhen) || 0;
    if (lt > ct) return 'local';
    if (ct > lt) return 'cloud';
    return '';
  }

  function compareRow(label, sum, whenMs, isRec) {
    var parts = [
      'STAGE ' + sum.maxCleared,
      '💫 ' + sum.prestige + '회',
      '🍔 ' + compactNum(sum.gems),
      '🃏 ' + sum.cards + '종'
    ];
    var chip = isRec ? ' <span class="cloud-rec-chip">⭐ 추천</span>' : '';
    return '<div class="cloud-cmp-row"><span class="cloud-cmp-k">' + label + chip + '</span>' +
      '<span class="cloud-cmp-v">' + parts.join(' · ') + '</span>' +
      '<span class="cloud-cmp-t">' + timeText(whenMs) + '</span></div>';
  }

  function setCloudOpen(open) {
    var sec = el('cloudSec');
    var head = el('cloudAccHead');
    if (sec) sec.classList.toggle('open', !!open);
    if (head) head.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function showConflict(localSum, cloudSum, cloudValues, cloudUpdatedAt) {
    cloud.pendingConflict = { cloudValues: cloudValues, cloudUpdatedAt: cloudUpdatedAt };
    cloud.holdAutoSave = true;
    cloud.meta = cloud.meta || readMeta();
    cloud.meta.conflict = true;
    writeMeta(cloud.meta);
    var box = el('cloudCompare');
    if (box) {
      var localWhen = localSum.savedAt;
      var cloudWhen = Date.parse(cloudUpdatedAt || '');
      var rec = pickRecommendedSide(localSum, localWhen, cloudSum, cloudWhen);
      box.innerHTML =
        compareRow('💾 이 기기', localSum, localWhen, rec === 'local') +
        compareRow('☁️ 클라우드', cloudSum, cloudWhen, rec === 'cloud');
    }
    hideConfirm('cloudLoadConfirm');
    setCloudOpen(true);
    renderCloudUI();
    setMsg('cloudMsg', '둘 다 세이브가 있어요. 어느 쪽을 쓸지 골라 주세요. 고르기 전에는 자동 저장이 멈춰 있어요.', '');
  }

  function clearConflict() {
    cloud.pendingConflict = null;
    cloud.pendingConflictPick = null;
    cloud.holdAutoSave = false;
    cloud.meta = cloud.meta || readMeta();
    cloud.meta.conflict = false;
    writeMeta(cloud.meta);
    hideConfirm('cloudLoadConfirm');
    hideConfirm('cloudPickConfirm');
    renderCloudUI();
  }

  async function afterLogin() {
    setMsg('cloudMsg', '클라우드 세이브를 확인하는 중…', '');
    setPanelBusy(true);
    cloud.checkFailed = false;
    renderCloudUI();
    var r = await fetchCloudSave();
    setPanelBusy(false);
    if (!cloud.session) { setMsg('cloudMsg', '로그인이 만료됐어요. 다시 로그인해 주세요.', 'err'); renderCloudUI(); return; }
    if (!r.ok) {
      /* 확인 실패 — 자동 저장은 켜지지 않았으므로 상태를 정직하게 표시한다 (20261226-3) */
      cloud.checkFailed = true;
      cloud.syncChecked = false;
      setMsg('cloudMsg', cloudErrorText(r), 'err');
      renderCloudUI();
      return;
    }
    cloud.checkFailed = false;

    var localValues = collectLocalValues();
    var localSum = summarizeSave(localValues);
    var cloudValues = r.row ? extractSaveValues(r.row.save_data) : null;
    var cloudSum = summarizeSave(cloudValues);

    if (r.row) {
      cloud.meta = { savedAt: r.row.updated_at || null, email: cloud.session.email || '', conflict: false };
      writeMeta(cloud.meta);
      renderCloudUI();
    }

    /* 클라우드에 세이브가 없음 → 이 기기 세이브를 바로 올린다 (없으면 그냥 둔다) */
    if (!cloudValues || !cloudSum.has) {
      cloud.syncChecked = true;
      if (localSum.has) {
        clearConflict();
        setMsg('cloudMsg', '이 기기의 세이브를 클라우드에 처음 저장하는 중…', '');
        var up = await enqueueSave({});
        if (up.ok) setMsg('cloudMsg', '☁️ 이 기기의 세이브를 클라우드에 처음 저장했어요.', 'ok');
        else setMsg('cloudMsg', cloudErrorText(up), 'err');
      } else {
        setMsg('cloudMsg', '클라우드에 저장된 세이브가 없어요. 플레이하면 자동으로 저장돼요.', '');
      }
      return;
    }

    /* 로컬이 비어 있음 → 클라우드 세이브를 바로 불러온다 */
    if (!localSum.has) {
      cloud.meta = { savedAt: r.row.updated_at || null, email: cloud.session.email || '', conflict: false };
      writeMeta(cloud.meta);
      setNotice('클라우드 세이브를 불러왔어요.');
      applySaveValues(cloudValues);
      return;
    }

    /* 둘 다 같음 → 안내만 */
    if (sameValues(localValues, cloudValues)) {
      cloud.syncChecked = true;
      cloud.meta = { savedAt: r.row.updated_at || cloud.meta.savedAt || null, email: cloud.session.email || '', conflict: false, pendingSaveAt: null };
      writeMeta(cloud.meta);
      clearConflict();
      setMsg('cloudMsg', '이 기기와 클라우드 세이브가 같아요.', 'ok');
      return;
    }

    /* 진행도는 전부 같고 잠수 보상(햄버거·시간)만 늘어난 경우 → 충돌 없이 자동 저장 */
    if (isPureIdleGain(localValues, cloudValues)) {
      cloud.syncChecked = true;
      clearConflict();
      var idleUp = await enqueueSave({ silent: true });
      if (idleUp.ok) {
        setMsg('cloudMsg', '☁️ 잠수 보상이 반영된 세이브를 클라우드에 자동 저장했어요.', 'ok');
        toastSafe('☁️ 잠수 보상을\n클라우드에 자동 저장했어요');
      } else {
        setMsg('cloudMsg', cloudErrorText(idleUp), 'err');
      }
      return;
    }

    /* 둘 다 있는데 다름 → 덮어쓰기 전에 선택 안내 */
    cloud.syncChecked = true;
    showConflict(localSum, cloudSum, cloudValues, r.row.updated_at);
  }

  /* 앱을 열거나 다른 기기/탭에서 돌아왔을 때 클라우드에 더 최신 세이브가 있는지 먼저 확인한다.
     더 최신 세이브가 있으면 자동 저장을 멈추고 선택창을 띄워 덮어쓰기 사고를 막는다. */
  async function checkCloudOnResume(force) {
    if (!cloud.session || cloud.recoverySession || cloud.pendingConflict || cloud.checkingRemote) return;
    var now = Date.now();
    /* 확인에 실패한 상태라면 화면 복귀 때 훨씬 짧은 간격으로 다시 확인해 빨리 회복한다 */
    var throttleMs = cloud.checkFailed ? CHECK_RETRY_MS : 30000;
    if (!force && now - cloud.lastRemoteCheckAt < throttleMs) return;
    cloud.checkingRemote = true;
    cloud.lastRemoteCheckAt = now;
    try {
      var r = await fetchCloudSave();
      if (!cloud.session) return;
      if (!r.ok) {
        /* 오프라인/일시 오류 — 덮어쓰기 방지를 위해 syncChecked 는 false 유지 */
        cloud.checkFailed = true;
        cloud.syncChecked = false;
        renderCloudUI();
        return;
      }
      cloud.checkFailed = false;
      if (!r.row) {
        cloud.syncChecked = true;
        renderCloudUI();
        return;
      }
      var cloudValues = extractSaveValues(r.row.save_data);
      if (!cloudValues) {
        cloud.syncChecked = true;
        renderCloudUI();
        return;
      }
      var localValues = collectLocalValues();
      var localSum = summarizeSave(localValues);
      var cloudSum = summarizeSave(cloudValues);
      var serverMs = Date.parse(r.row.updated_at || '') || 0;
      var knownMs = Date.parse((cloud.meta && cloud.meta.savedAt) || '') || 0;
      var pendingMs = Date.parse((cloud.meta && cloud.meta.pendingSaveAt) || '') || 0;

      /* 직전에 이 기기가 보낸 종료 저장(pendingSaveAt)이 서버 시간과 정확히 같으면 내 저장으로 인정 */
      if (pendingMs && serverMs && Math.abs(serverMs - pendingMs) <= 1000) {
        knownMs = serverMs;
        cloud.meta = cloud.meta || readMeta();
        cloud.meta.savedAt = r.row.updated_at || cloud.meta.savedAt || null;
        cloud.meta.pendingSaveAt = null;
        writeMeta(cloud.meta);
      }

      if (!cloudSum.has) {
        cloud.syncChecked = true;
        renderCloudUI();
        return;
      }

      if (!localSum.has) {
        cloud.meta = { savedAt: r.row.updated_at || null, email: cloud.session.email || '', conflict: false };
        writeMeta(cloud.meta);
        cloud.syncChecked = true;
        setNotice('클라우드의 최신 세이브를 불러왔어요.');
        applySaveValues(cloudValues);
        return;
      }

      if (sameValues(localValues, cloudValues)) {
        cloud.meta = { savedAt: r.row.updated_at || cloud.meta.savedAt || null, email: cloud.session.email || '', conflict: false, pendingSaveAt: null };
        writeMeta(cloud.meta);
        cloud.syncChecked = true;
        if (cloud.holdAutoSave) clearConflict();
        else renderCloudUI();
        return;
      }

      /* 진행도는 전부 같고 잠수 보상(햄버거·시간)만 늘어난 경우 → 충돌 없이 자동 저장 */
      if (isPureIdleGain(localValues, cloudValues)) {
        cloud.meta = { savedAt: r.row.updated_at || cloud.meta.savedAt || null, email: cloud.session.email || '', conflict: false, pendingSaveAt: null };
        writeMeta(cloud.meta);
        cloud.syncChecked = true;
        if (cloud.holdAutoSave) clearConflict();
        enqueueSave({ keepalive: false, silent: true }).then(function (up) {
          if (up && up.ok) toastSafe('☁️ 잠수 보상을\n클라우드에 자동 저장했어요');
        });
        return;
      }

      /* 서버가 이 기기가 마지막으로 알고 있던 시각보다 더 최신이거나, 충돌 대기 상태면 자동 저장 중단 + 선택창 */
      if (cloud.holdAutoSave || !knownMs || serverMs > knownMs + 2000) {
        if (cloud.timer) { clearTimeout(cloud.timer); cloud.timer = null; }
        cloud.syncChecked = true;
        cloud.meta = cloud.meta || readMeta();
        cloud.meta.savedAt = r.row.updated_at || cloud.meta.savedAt || null;
        showConflict(localSum, cloudSum, cloudValues, r.row.updated_at);
        var modal = el('settingsModal');
        if (modal && !modal.classList.contains('show')) {
          var sbtn = el('settingsBtn');
          if (sbtn) sbtn.click();
        }
        toastSafe('☁️ 다른 기기의 더 최신 세이브가 있어 자동 저장을 멈췄어요');
        return;
      }

      cloud.syncChecked = true;
      renderCloudUI();
    } finally {
      cloud.checkingRemote = false;
    }
  }

  /* 새로고침 뒤에도 '선택 대기'가 남아 있으면 다시 비교 화면을 띄운다 */
  async function recheckConflict() {
    if (!cloud.session || cloud.pendingConflict) return;
    var r = await fetchCloudSave();
    if (!r.ok || !cloud.session) return;
    if (!r.row) { clearConflict(); return; }
    var cloudValues = extractSaveValues(r.row.save_data);
    if (!cloudValues) { clearConflict(); return; }
    var localValues = collectLocalValues();
    var localSum = summarizeSave(localValues);
    var cloudSum = summarizeSave(cloudValues);
    if (!cloudSum.has || !localSum.has || sameValues(localValues, cloudValues)) { clearConflict(); return; }
    cloud.meta = cloud.meta || readMeta();
    cloud.meta.savedAt = r.row.updated_at || cloud.meta.savedAt || null;
    showConflict(localSum, cloudSum, cloudValues, r.row.updated_at);
  }

  /* ================= 수동 저장 / 불러오기 ================= */

  async function manualSave() {
    if (!cloud.session) return;
    setPanelBusy(true);
    setMsg('cloudMsg', '클라우드에 저장하는 중…', '');
    var overwrittenCloudValues = (cloud.holdAutoSave && cloud.pendingConflict && cloud.pendingConflict.cloudValues) ? cloud.pendingConflict.cloudValues : null;
    var backupFailed = false;
    if (overwrittenCloudValues) {
      backupFailed = !savePrevBackup(overwrittenCloudValues, '이전 클라우드 세이브');
      try { await enqueueBackup(overwrittenCloudValues, 'before_overwrite'); } catch (e) {}
    }
    var r = await enqueueSave({});
    setPanelBusy(false);
    if (r.ok) {
      cloud.syncChecked = true;
      cloud.checkFailed = false;
      if (cloud.holdAutoSave) clearConflict();   /* '지금 저장'은 로컬을 쓰겠다는 선택 */
      setMsg('cloudMsg', '☁️ 클라우드에 저장했어요. (' + timeText(Date.now()) + ')' + (backupFailed ? ' ⚠️ ' + PREV_BACKUP_FAIL_TEXT : ''), backupFailed ? '' : 'ok');
      toastSafe('☁️ 클라우드에 저장했어요');
    } else if (r.noSession) {
      setMsg('cloudMsg', '로그인이 만료됐어요. 다시 로그인해 주세요.', 'err');
    } else {
      setMsg('cloudMsg', cloudErrorText(r), 'err');
      cloud.saveErrShown = true;
    }
  }

  async function manualLoadPrompt() {
    if (!cloud.session) return;
    hideConfirm('cloudLoadConfirm');
    cloud.pendingCloudLoad = null;
    setPanelBusy(true);
    setMsg('cloudMsg', '클라우드 세이브를 확인하는 중…', '');
    var r = await fetchCloudSave();
    setPanelBusy(false);
    if (!r.ok) {
      setMsg('cloudMsg', r.noSession ? '로그인이 만료됐어요. 다시 로그인해 주세요.' : cloudErrorText(r), 'err');
      return;
    }
    var cv = r.row ? extractSaveValues(r.row.save_data) : null;
    if (!cv) { setMsg('cloudMsg', '클라우드에 저장된 세이브가 없어요.', ''); return; }
    cloud.pendingCloudLoad = { values: cv, updatedAt: r.row.updated_at || null };
    var sum = summarizeSave(cv);
    var localSum = summarizeSave(collectLocalValues());
    var localWhen = localSum.savedAt;
    var cloudWhen = Date.parse(r.row.updated_at || '');
    var rec = pickRecommendedSide(localSum, localWhen, sum, cloudWhen);
    var isLocalOlderWarn = rec === 'local';
    var localAhead = (localSum.prestige > sum.prestige) ||
      (localSum.prestige === sum.prestige && localSum.maxCleared > sum.maxCleared) ||
      (localSum.prestige === sum.prestige && localSum.maxCleared === sum.maxCleared && localSum.cards > sum.cards) ||
      (localSum.prestige === sum.prestige && localSum.maxCleared === sum.maxCleared && localSum.cards === sum.cards && localSum.gems > sum.gems);
    var warnHtml = isLocalOlderWarn
      ? (localAhead
        ? '<div class="cloud-warn">⚠️ 주의: 불러오려는 클라우드 세이브가 현재 이 기기보다 이전 기록이에요! 불러오면 지금 진행도가 되돌아갑니다.</div>'
        : '<div class="cloud-warn">⚠️ 주의: 불러오려는 클라우드 세이브가 현재 이 기기보다 더 예전에 저장된 기록이에요!</div>')
      : '<div class="cloud-warn">지금 이 기기의 세이브가 클라우드 세이브로 바뀝니다.</div>';
    var box = el('cloudLoadSummary');
    if (box) {
      box.innerHTML =
        compareRow('💾 이 기기', localSum, localWhen, rec === 'local') +
        compareRow('☁️ 클라우드', sum, cloudWhen, rec === 'cloud') +
        warnHtml;
    }
    showConfirm('cloudLoadConfirm');
    setMsg('cloudMsg', '', '');
  }

  function loadCloudNow(values, updatedAt) {
    var prevLocal = collectLocalValues();
    var prevOk = savePrevBackup(prevLocal, '이전 로컬 세이브');
    cloud.meta = cloud.meta || readMeta();
    cloud.meta.savedAt = updatedAt || cloud.meta.savedAt || null;
    cloud.meta.email = (cloud.session && cloud.session.email) || cloud.meta.email || '';
    cloud.meta.conflict = false;
    writeMeta(cloud.meta);
    cloud.pendingConflict = null;
    cloud.pendingCloudLoad = null;
    cloud.holdAutoSave = false;
    setNotice(prevOk ? '클라우드 세이브를 불러왔어요.' : '⚠️ 클라우드 세이브는 불러왔지만 ' + PREV_BACKUP_FAIL_TEXT + '.');
    applySaveValues(values);
  }

  function confirmCloudLoad() {
    if (!cloud.pendingCloudLoad) { hideConfirm('cloudLoadConfirm'); return; }
    loadCloudNow(cloud.pendingCloudLoad.values, cloud.pendingCloudLoad.updatedAt);
  }

  function promptConflictPick(side) {
    if (!cloud.pendingConflict) return;
    cloud.pendingConflictPick = side;
    var textEl = el('cloudPickConfirmText');
    var yesBtn = el('cloudPickYesBtn');
    if (side === 'local') {
      if (textEl) textEl.innerHTML = '<div class="cloud-warn">정말 이 기기 세이브를 클라우드에 올릴까요?<br>클라우드에 저장돼 있던 세이브는 덮어씌워져 사라져요.</div>';
      if (yesBtn) yesBtn.textContent = '정말 덮어쓰기';
    } else {
      if (textEl) textEl.innerHTML = '<div class="cloud-warn">정말 클라우드 세이브를 불러올까요?<br>지금 이 기기의 로컬 세이브는 덮어씌워져 사라져요.</div>';
      if (yesBtn) yesBtn.textContent = '정말 불러오기';
    }
    showConfirm('cloudPickConfirm');
  }

  function cancelConflictPick() {
    cloud.pendingConflictPick = null;
    hideConfirm('cloudPickConfirm');
  }

  async function confirmConflictPick() {
    var side = cloud.pendingConflictPick;
    cloud.pendingConflictPick = null;
    hideConfirm('cloudPickConfirm');
    if (side === 'local') await resolveConflictLocal();
    else if (side === 'cloud') resolveConflictCloud();
  }

  function resolveConflictCloud() {
    if (!cloud.pendingConflict) return;
    loadCloudNow(cloud.pendingConflict.cloudValues, cloud.pendingConflict.cloudUpdatedAt);
  }

  async function resolveConflictLocal() {
    if (!cloud.session) return;
    var overwrittenCloudValues = (cloud.pendingConflict && cloud.pendingConflict.cloudValues) ? cloud.pendingConflict.cloudValues : null;
    var backupFailed = false;
    if (overwrittenCloudValues) {
      backupFailed = !savePrevBackup(overwrittenCloudValues, '이전 클라우드 세이브');
    }
    clearConflict();
    setPanelBusy(true);
    setMsg('cloudMsg', '이 기기의 세이브를 클라우드에 올리는 중…', '');
    if (overwrittenCloudValues) {
      try { await enqueueBackup(overwrittenCloudValues, 'before_overwrite'); } catch (e) {}
    }
    var r = await enqueueSave({});
    setPanelBusy(false);
    if (r.ok) {
      cloud.checkFailed = false;
      setMsg('cloudMsg', '☁️ 이 기기의 세이브를 클라우드에 저장했어요. ' + (backupFailed ? '⚠️ ' + PREV_BACKUP_FAIL_TEXT : '(이전 클라우드 세이브는 직전 백업에 보관됨)'), backupFailed ? '' : 'ok');
    }
    else if (r.noSession) setMsg('cloudMsg', '로그인이 만료됐어요. 다시 로그인해 주세요.', 'err');
    else setMsg('cloudMsg', cloudErrorText(r), 'err');
  }

  /* ================= 세이브 파일 내보내기 · 불러오기 ================= */

  function exportSaveFile() {
    try {
      var payload = buildBackupPayload();
      var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'dopamine-gacha-save-' + fileStamp() + '.json';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, 2000);
      setMsg('cloudFileMsg', '세이브 파일을 내보냈어요. (' + payload.count + '개 항목)', 'ok');
    } catch (e) {
      setMsg('cloudFileMsg', '세이브 파일을 만들지 못했어요.', 'err');
    }
  }

  function onImportFileChange(ev) {
    var input = ev.target;
    var file = input.files && input.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try { input.value = ''; } catch (e) {}
      var parsed = safeParse(String(reader.result || ''));
      var values = extractSaveValues(parsed);
      if (!values) {
        setMsg('cloudFileMsg', '가챠 세이브 파일(.json) 형식이 아니에요.', 'err');
        hideConfirm('cloudImportConfirm');
        return;
      }
      cloud.pendingImport = { values: values, name: file.name || 'save.json', exportedAt: parsed && (parsed.exportedAt || parsed.savedAt || null) };
      var sum = summarizeSave(values);
      var box = el('cloudImportSummary');
      if (box) {
        box.innerHTML =
          '<div class="cloud-cmp-row"><span class="cloud-cmp-k">📄 ' + String(file.name || 'save.json').replace(/[<>&]/g, '') + '</span>' +
          '<span class="cloud-cmp-t">' + (cloud.pendingImport.exportedAt ? timeText(Date.parse(cloud.pendingImport.exportedAt)) : '') + '</span></div>' +
          '<div class="cloud-cmp-v cloud-cmp-v-wide">STAGE ' + sum.maxCleared + ' · 💫 ' + sum.prestige + '회 · 🍔 ' + compactNum(sum.gems) + ' · 🃏 ' + sum.cards + '종 · 항목 ' + Object.keys(values).length + '개</div>' +
          '<div class="cloud-warn">지금 이 기기의 세이브가 이 파일 내용으로 바뀝니다.</div>';
      }
      showConfirm('cloudImportConfirm');
      setMsg('cloudFileMsg', '', '');
    };
    reader.onerror = function () {
      try { input.value = ''; } catch (e) {}
      setMsg('cloudFileMsg', '파일을 읽지 못했어요.', 'err');
    };
    reader.readAsText(file);
  }

  function confirmImport() {
    if (!cloud.pendingImport) { hideConfirm('cloudImportConfirm'); return; }
    var vals = cloud.pendingImport.values;
    cloud.pendingImport = null;
    hideConfirm('cloudImportConfirm');
    var prevOk = savePrevBackup(collectLocalValues(), '이전 로컬 세이브');
    if (!prevOk) setNotice('⚠️ 세이브 파일은 불러왔지만 ' + PREV_BACKUP_FAIL_TEXT + '.');
    applySaveValues(vals);
  }

  function promptRestoreBackup() {
    var backup = readPrevBackup();
    if (!backup) {
      hideConfirm('cloudRestoreConfirm');
      setMsg('cloudFileMsg', '복구할 직전 백업이 아직 없어요.', '');
      renderCloudUI();
      return;
    }
    var sum = summarizeSave(backup.values);
    var box = el('cloudRestoreSummary');
    if (box) {
      box.innerHTML =
        '<div class="cloud-cmp-row"><span class="cloud-cmp-k">↩️ ' + String(backup.label || '직전 세이브').replace(/[<>&]/g, '') + '</span>' +
        '<span class="cloud-cmp-t">' + (backup.savedAt ? timeText(Date.parse(backup.savedAt)) : '') + '</span></div>' +
        '<div class="cloud-cmp-v cloud-cmp-v-wide">STAGE ' + sum.maxCleared + ' · 💫 ' + sum.prestige + '회 · 🍔 ' + compactNum(sum.gems) + ' · 🃏 ' + sum.cards + '종</div>' +
        '<div class="cloud-warn">지금 이 기기의 세이브를 이 백업으로 되돌립니다. (현재 세이브는 직전 백업에 보관한 뒤 되돌려요. 백업 저장에 실패하면 알려 드려요.)</div>';
    }
    showConfirm('cloudRestoreConfirm');
    setMsg('cloudFileMsg', '', '');
  }

  function confirmRestoreBackup() {
    var backup = readPrevBackup();
    hideConfirm('cloudRestoreConfirm');
    if (!backup) {
      setMsg('cloudFileMsg', '복구할 직전 백업이 없어요.', 'err');
      renderCloudUI();
      return;
    }
    var cur = collectLocalValues();
    var prevOk = savePrevBackup(cur, '복구 직전 세이브');
    cloud.meta = cloud.meta || readMeta();
    cloud.meta.conflict = false;
    writeMeta(cloud.meta);
    cloud.pendingConflict = null;
    cloud.pendingConflictPick = null;
    cloud.holdAutoSave = false;
    setNotice(prevOk ? '직전 세이브를 복구했어요.' : '⚠️ 세이브를 복구했지만 ' + PREV_BACKUP_FAIL_TEXT + '.');
    applySaveValues(backup.values);
  }

  /* ================= 화면 그리기 ================= */

  function renderCloudUI() {
    var authBox = el('cloudAuthBox');
    var panel = el('cloudPanel');
    var resetBox = el('cloudResetBox');
    if (!authBox || !panel) return;
    var recovering = !!cloud.recoverySession;
    var logged = !!cloud.session;
    if (resetBox) resetBox.hidden = !recovering;
    authBox.hidden = recovering || logged;
    panel.hidden = recovering || !logged;

    var status = el('cloudStatus');
    if (recovering) {
      if (status) status.textContent = '🔑 새 비밀번호 설정 중';
    } else if (logged) {
      if (el('cloudEmailText')) el('cloudEmailText').textContent = cloud.session.email || '(이메일 정보 없음)';
      if (el('cloudSavedAt')) {
        el('cloudSavedAt').textContent = (cloud.meta && cloud.meta.savedAt) ? timeText(Date.parse(cloud.meta.savedAt)) : '아직 없음';
      }
      if (status) {
        status.textContent = cloud.holdAutoSave ? '⚠️ 세이브 선택 대기 중'
          : (cloud.checkFailed && !cloud.syncChecked) ? '⚠️ 클라우드 확인 실패 — 재시도 대기 중'
          : !cloud.syncChecked ? '⏳ 클라우드 확인 중'
          : (cloud.dirty ? '⏳ 자동 저장 대기 중' : '☁️ 자동 저장 켜짐');
      }
    } else {
      if (status) status.textContent = '로그인 전 · 이 기기에만 저장';
    }

    var conflict = el('cloudConflict');
    if (conflict) conflict.hidden = !(logged && cloud.pendingConflict);

    var backupRow = el('cloudBackupRow');
    var backupBtn = el('cloudRestoreBackupBtn');
    var backup = readPrevBackup();
    if (backupRow) backupRow.hidden = !backup;
    if (backupBtn && backup) {
      backupBtn.textContent = '↩️ 직전 세이브 복구 (' + (backup.label || '백업') + ')';
    }
    renderBackupsUI();
  }

  /* ================= 이벤트 연결 ================= */

  function on(id, ev, fn) {
    var x = el(id);
    if (x) x.addEventListener(ev, fn);
  }

  function bindUI() {
    on('cloudAccHead', 'click', function () {
      var sec = el('cloudSec');
      setCloudOpen(!(sec && sec.classList.contains('open')));
    });

    on('cloudHelpBtn', 'click', function () {
      var panel = el('cloudHelpPanel');
      var btn = el('cloudHelpBtn');
      if (!panel) return;
      var nextHidden = !panel.hidden;
      panel.hidden = nextHidden;
      if (btn) btn.setAttribute('aria-expanded', nextHidden ? 'false' : 'true');
    });

    on('cloudLoginBtn', 'click', doLogin);
    on('cloudSignupBtn', 'click', doSignup);
    on('cloudForgotBtn', 'click', doForgotPassword);
    on('cloudResetSaveBtn', 'click', doResetPasswordSave);
    on('cloudResetCancelBtn', 'click', cancelResetPassword);
    on('cloudNewPassword', 'keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); doResetPasswordSave(); } });
    on('cloudEmail', 'keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); var p = el('cloudPassword'); if (p) p.focus(); } });
    on('cloudPassword', 'keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); doLogin(); } });

    on('cloudSaveNowBtn', 'click', manualSave);
    on('cloudLoadBtn', 'click', manualLoadPrompt);
    on('cloudLoadYesBtn', 'click', confirmCloudLoad);
    on('cloudLoadNoBtn', 'click', function () { cloud.pendingCloudLoad = null; hideConfirm('cloudLoadConfirm'); });
    on('cloudLogoutBtn', 'click', doLogout);

    on('cloudPickCloudBtn', 'click', function () { promptConflictPick('cloud'); });
    on('cloudPickLocalBtn', 'click', function () { promptConflictPick('local'); });
    on('cloudPickYesBtn', 'click', confirmConflictPick);
    on('cloudPickNoBtn', 'click', cancelConflictPick);

    on('cloudExportBtn', 'click', exportSaveFile);
    on('cloudImportInput', 'change', onImportFileChange);
    on('cloudImportYesBtn', 'click', confirmImport);
    on('cloudImportNoBtn', 'click', function () { cloud.pendingImport = null; hideConfirm('cloudImportConfirm'); });
    on('cloudRestoreBackupBtn', 'click', promptRestoreBackup);
    on('cloudRestoreYesBtn', 'click', confirmRestoreBackup);
    on('cloudRestoreNoBtn', 'click', function () { hideConfirm('cloudRestoreConfirm'); });

    on('cloudServerBackupBtn', 'click', function () {
      cloud.backupsOpen = !cloud.backupsOpen;
      cloud.pendingBackupRestore = null;
      hideConfirm('cloudServerRestoreConfirm');
      if (cloud.backupsOpen) fetchBackups();
      renderBackupsUI();
    });
    var serverBackupList = el('cloudServerBackupList');
    if (serverBackupList) serverBackupList.addEventListener('click', function (ev) {
      var node = ev.target && ev.target.closest ? ev.target.closest('[data-backup-id]') : null;
      if (!node) return;
      var bid = node.getAttribute('data-backup-id');
      if (bid) promptServerBackupRestore(bid);
    });
    on('cloudServerRestoreNoBtn', 'click', function () {
      cloud.pendingBackupRestore = null;
      hideConfirm('cloudServerRestoreConfirm');
      renderBackupsUI();
    });
    on('cloudServerRestoreYesBtn', 'click', confirmServerBackupRestore);

    /* ⚙️ 환경설정을 열 때마다 최신 상태를 다시 그린다 (ui.js 리스너 뒤에 붙는다) */
    on('settingsBtn', 'click', function () {
      renderCloudUI();
      if (cloud.session && cloud.meta && cloud.meta.conflict && !cloud.pendingConflict) recheckConflict();
    });

    /* 화면을 가리거나 페이지를 나갈 때 저장 시도 (ui.js 리스너가 saveAll 을 먼저 부른다)
       반대로 다시 돌아오면 다른 기기의 더 최신 세이브가 있는지 먼저 확인한다. */
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') flushOnHide();
      else if (document.visibilityState === 'visible') checkCloudOnResume(false);
    });
    window.addEventListener('pagehide', function () { flushOnHide(); });
  }

  /* ================= 시작 ================= */

  function boot() {
    installLocalWriteHook();
    cloud.session = readSession();
    cloud.meta = readMeta();
    cloud.holdAutoSave = !!(cloud.session && cloud.meta.conflict);
    cloud.syncChecked = false;
    var rec = parseRecoveryFromHash();
    if (rec) cloud.recoverySession = rec;
    bindUI();
    renderCloudUI();

    if (rec) {
      /* 재설정 링크로 들어왔으면 환경설정 창을 바로 열고 클라우드 패널과 새 비밀번호 입력칸을 보여 준다 */
      setCloudOpen(true);
      setTimeout(function () {
        var btn = el('settingsBtn');
        if (btn) btn.click();
        var np = el('cloudNewPassword');
        if (np) np.focus();
      }, 150);
    }

    var notice = null;
    try { notice = localStorage.getItem(NOTICE_KEY); localStorage.removeItem(NOTICE_KEY); } catch (e) {}
    if (notice) setTimeout(function () { toastSafe(notice.indexOf('⚠️') === 0 ? notice : '☁️ ' + notice); }, 700);

    if (cloud.session && !rec) checkCloudOnResume(true);
    else if (cloud.holdAutoSave) recheckConflict();
  }

  boot();
})();
