/* ============================================================
   data.js — 정적 데이터 테이블 (수치만 있는 파일)
   ------------------------------------------------------------
   · 티어/뽑기 머신/카드 200종/스테이지/유물/업적/슬롯/적 풀/BGM 목록 등 "값"만 모아 둔다.
   · 밸런스를 고칠 때는 이 파일의 숫자만 보면 된다. 로직·상태·DOM 은 없다.
   ============================================================ */

/* ================= 티어 · 뽑기 머신 · 카드 200종 · 스테이지 ================= */

/* ============ 기본 데이터 ============ */
const TIER_NAMES = {
  1: '아이언', 2: '브론즈', 3: '실버', 4: '골드', 5: '플래티넘',
  6: '에메랄드', 7: '다이아몬드', 8: '마스터', 9: '그랜드마스터', 10: '챌린저'
};

const TIER_BASE_GPS = {
  1: 1, 2: 2, 3: 4, 4: 8, 5: 16,
  6: 32, 7: 65, 8: 130, 9: 280, 10: 600
};

const TIER_HP = {
  1: 120, 2: 190, 3: 300, 4: 470, 5: 740,
  6: 1150, 7: 1800, 8: 2800, 9: 4400, 10: 7000
};

const TIER_ATK = {
  1: 16, 2: 25, 3: 39, 4: 61, 5: 95,
  6: 148, 7: 232, 8: 365, 9: 570, 10: 900
};

const MACHINE_ORDER = ['rookie', 'pro', 'elite', 'master', 'challenger'];

/* 🎴 뽑기 1회 비용 증가 (2026-12-15 밸런스 개편)
   2026-12-15 이전: 모든 회차 +2.5% 복리 → 회차가 쌓이면 비용이 지수로 폭발해
   (전설 300회째 1회 68.4억 · 400회째 807억) 방치 수입이 아무리 커도 덱 성장이 멈췄다.
   이제 앞 50회는 그대로 +2.5%(초반 밸런스 동일) · 51회부터 +1.2% 로 완만해진다.
     140회째 1.32억 → 4,190만 · 300회째 68.4억 → 2.82억 */
const PULL_COST_EARLY_PULLS = 50;
const PULL_COST_GROWTH_EARLY = 1.025;
const PULL_COST_GROWTH_LATE = 1.012;

const MACHINES = {
  rookie: {
    name: '일반 뽑기', shortName: '일반', icon: '🐢', accent: '#d4d4d8',
    cost1: 200, unlockStage: 0, minRank: 1, maxRank: 6,
    pityMinRank: 4, pityName: '골드+', pityMax: 50,
    rates: [
      { rank: 1, rate: 40 }, { rank: 2, rate: 28 }, { rank: 3, rate: 18 },
      { rank: 4, rate: 8.5 }, { rank: 5, rate: 4 }, { rank: 6, rate: 1.5 }
    ]
  },
  pro: {
    name: '고급 뽑기', shortName: '고급', icon: '🕊️', accent: '#7dd3fc',
    cost1: 2400, unlockStage: 3, minRank: 2, maxRank: 7,
    pityMinRank: 5, pityName: '플래티넘+', pityMax: 50,
    rates: [
      { rank: 2, rate: 36 }, { rank: 3, rate: 28 }, { rank: 4, rate: 19 },
      { rank: 5, rate: 10 }, { rank: 6, rate: 5 }, { rank: 7, rate: 2 }
    ]
  },
  elite: {
    name: '희귀 뽑기', shortName: '희귀', icon: '🦄', accent: '#c4b5fd',
    cost1: 28800, unlockStage: 7, minRank: 3, maxRank: 8,
    pityMinRank: 6, pityName: '에메랄드+', pityMax: 50,
    rates: [
      { rank: 3, rate: 34 }, { rank: 4, rate: 27 }, { rank: 5, rate: 20 },
      { rank: 6, rate: 10.5 }, { rank: 7, rate: 6 }, { rank: 8, rate: 2.5 }
    ]
  },
  master: {
    name: '영웅 뽑기', shortName: '영웅', icon: '🐦‍🔥', accent: '#9b8fc0',
    cost1: 345600, unlockStage: 12, minRank: 4, maxRank: 9,
    pityMinRank: 7, pityName: '다이아몬드+', pityMax: 50,
    rates: [
      { rank: 4, rate: 31 }, { rank: 5, rate: 26 }, { rank: 6, rate: 20 },
      { rank: 7, rate: 12 }, { rank: 8, rate: 7.5 }, { rank: 9, rate: 3.5 }
    ]
  },
  challenger: {
    name: '전설 뽑기', shortName: '전설', icon: '🐉', accent: '#fbbf24',
    cost1: 4147200, unlockStage: 14, minRank: 5, maxRank: 10,
    pityMinRank: 8, pityName: '마스터+', pityMax: 50,
    rates: [
      { rank: 5, rate: 28 }, { rank: 6, rate: 25 }, { rank: 7, rate: 20 },
      { rank: 8, rate: 13 }, { rank: 9, rate: 9 }, { rank: 10, rate: 5 }
    ]
  }
};

const RAW_DATA = [
  // 1. 아이언 (10)
  [1, '부서진 동전', '🪙'], [1, '미지근한 콜라', '🥤'],
  [1, '네온 스티커', '🏷️'], [1, '럭키 주사위', '🎲'],
  [1, '형광 배지', '📛'], [1, '구겨진 영수증', '🧾'],
  [1, '나무 숟가락', '🥄'], [1, '낡은 운동화', '👟'],
  [1, '빈 유리병', '🍾'], [1, '녹슨 열쇠', '🗝️'],
  // 2. 브론즈 (10)
  [2, '미니 건전지', '🔋'], [2, '구형 칩셋', '💾'],
  [2, '종이 티켓', '🎫'], [2, '초록 슬라임', '🟢'],
  [2, '야광 팔찌', '💫'], [2, '붉은 고리', '⭕'],
  [2, '라면 타이머', '⏱️'], [2, '손전등', '🔦'],
  [2, '고장난 체온계', '🌡️'], [2, '동메달', '🥉'],
  // 3. 실버 (10)
  [3, '사이버 고글', '🥽'], [3, '물빛 크리스탈', '💠'],
  [3, '아케이드 패드', '🎮'], [3, '발광 스케이트', '🛼'],
  [3, '홀로그램 카드', '🃏'], [3, '은제 단검', '🗡️'],
  [3, '스틸 방패', '🛡️'], [3, '실버 워치', '⌚'],
  [3, '크롬 헤드셋', '🎧'], [3, '은메달', '🥈'],
  // 4. 골드 (10)
  [4, '플라즈마 캔', '🧪'], [4, '터보 코어', '⚙️'],
  [4, '수상한 해커냥', '😼'], [4, '레이저 카타나', '⚔️'],
  [4, '퀀텀 드론', '🛸'], [4, '별빛 마술봉', '🪄'],
  [4, '황금 자물쇠', '🔒'], [4, '은빛 마이크', '🎙️'],
  [4, '무너진 벽돌', '🧱'], [4, '금메달', '🥇'],
  // 5. 플래티넘 (10)
  [5, '하이퍼 키보드', '⌨️'], [5, '잭팟 벨', '🔔'],
  [5, '메카 피클 암', '🦾'], [5, '스위트 체리밤', '🍒'],
  [5, '마그넷 글러브', '🧤'], [5, '영광의 건배', '🥂'],
  [5, '사이오닉 오브', '🔮'], [5, '제트팩', '🎒'],
  [5, '아크 원자로', '⚛️'], [5, '플래티넘 카드', '💳'],
  // 6. 에메랄드 (10)
  [6, '카지노 슬롯머신', '🎰'], [6, '비취 공작', '🦚'],
  [6, '서약의 매듭', '🪢'], [6, '숲의 고목', '🌳'],
  [6, '초고속 로켓', '🚀'], [6, '네잎클로버 코어', '🍀'],
  [6, '질풍 부메랑', '🪃'], [6, '생명의 묘목', '🌱'],
  [6, '에메랄드 하트', '💚'], [6, '바람의 날개', '🍃'],
  // 7. 다이아몬드 (10)
  [7, '다이아 코어', '💎'], [7, '빙결 비둘기', '🕊️'],
  [7, '시간의 모래시계', '⏳'], [7, '블루 사파이어', '🔷'],
  [7, '스타라이트 활', '🏹'], [7, '프로스트 망토', '🧥'],
  [7, '아이스 드래곤', '🐲'], [7, '양자 컴퓨터', '💻'],
  [7, '극지의 왕관', '❄️'], [7, '별똥별 잭팟', '🌠'],
  // 8. 마스터 (10)
  [8, '블랙홀 코어', '🕳️'], [8, '전장의 발키리', '🪽'],
  [8, '암흑 물질병', '⚗️'], [8, '차원문 열쇠', '🔑'],
  [8, '보랏빛 오브', '🟣'], [8, '혼돈의 눈', '👁️'],
  [8, '타오르는 혜성', '☄️'], [8, '스톰 브링어', '🌩️'],
  [8, '영혼의 등불', '🏮'], [8, '마스터 엠블럼', '🔱'],
  // 9. 그랜드마스터 (10)
  [9, '크림슨 피닉스', '🐦‍🔥'], [9, '블러드 문', '🩸'],
  [9, '태양의 심장', '❤️‍🔥'], [9, '적색 초신성', '💥'],
  [9, '용왕의 역린', '🔥'], [9, '심판의 망치', '🔨'],
  [9, '패왕의 목도리', '🧣'], [9, '핏빛 다이아', '♦️'],
  [9, '파멸의 북', '🥁'], [9, '그마의 왕좌', '🪑'],
  // 10. 챌린저 (10)
  [10, '초월체: 오메가 피클', '🌌'], [10, '창세의 별빛', '✨'],
  [10, '신화의 챌린저 링', '💍'], [10, '무한의 보물함', '🧰'],
  [10, '우주의 나침반', '🧭'], [10, '빛의 전령', '☀️'],
  [10, '정의의 천칭', '⚖️'], [10, '시공의 지배자', '⌛'],
  [10, '은하수 왕관', '👑'], [10, '챌린저 트로피', '🏆'],

  /* ===== 2차 도감 (card_101~card_200) · 위 100종 뒤에만 덧붙인다 ===== */
  // 11. 아이언 2nd (10)
  [1, '접힌 종이비행기', '✈️'], [1, '삐걱이는 경첩', '🔩'],
  [1, '말라붙은 볼펜', '🖊️'], [1, '반쪽 지우개', '🧽'],
  [1, '한 짝 버선', '🧦'], [1, '깨진 요요', '🪀'],
  [1, '시든 화분', '🪴'], [1, '새는 양동이', '🪣'],
  [1, '껍질뿐인 도토리', '🌰'], [1, '숨 넘어간 풍선', '🎈'],
  // 12. 브론즈 2nd (10)
  [2, '딸랑이 방울', '🛎️'], [2, '구부러진 포크', '🍴'],
  [2, '철제 자물쇠', '🔐'], [2, '반짝이 클립', '📎'],
  [2, '일자 드라이버', '🪛'], [2, '접이식 미니 우산', '☂️'],
  [2, '줄 끊긴 연', '🪁'], [2, '투박한 도자기 병', '🍶'],
  [2, '낙서된 메모지', '📝'], [2, '짝퉁 동메달', '🏅'],
  // 13. 실버 2nd (10)
  [3, '녹음기 카세트', '📼'], [3, '휴대 손거울', '🪞'],
  [3, '클래식 만년필', '🖋️'], [3, '손풍금', '🪗'],
  [3, '회중시계', '🕰️'], [3, '은실 바늘', '🪡'],
  [3, '빈티지 라디오', '📻'], [3, '서류 가방', '💼'],
  [3, '정비 스패너', '🔧'], [3, '삐삐 호출기', '📟'],
  // 14. 골드 2nd (10)
  [4, '진주 조개', '🦪'], [4, '날쌘 도마뱀', '🦎'],
  [4, '화려한 부채', '🪭'], [4, '고대의 깃펜', '🪶'],
  [4, '기밀 서류함', '🗃️'], [4, '금장 훈장', '🎖️'],
  [4, '가을 벼 이삭', '🌾'], [4, '금빛 나팔', '📯'],
  [4, '따뜻한 하트', '💛'], [4, '행운의 마트료시카', '🪆'],
  // 15. 플래티넘 2nd (10)
  [5, '백금 안테나', '📡'], [5, '미러 선글라스', '🕶️'],
  [5, '스피드 하키 스틱', '🏒'], [5, '말랑 젤리', '🍬'],
  [5, '메인 서버', '🖥️'], [5, '초전도 자석', '🧲'],
  [5, '스매시 라켓', '🏸'], [5, '광섬유 실타래', '🧵'],
  [5, '연극의 가면', '🎭'], [5, '수호의 성채', '🏰'],
  // 16. 에메랄드 2nd (10)
  [6, '이끼 낀 룬', '🪨'], [6, '대나무 피리', '🪈'],
  [6, '열대 앵무', '🦜'], [6, '덩굴 채찍', '🌿'],
  [6, '유리 풍경', '🎐'], [6, '거북 등껍질 방패', '🐢'],
  [6, '소원 대나무', '🎋'], [6, '독초 달인 약병', '🧴'],
  [6, '영험한 사슴', '🦌'], [6, '새벽 거미줄', '🕸️'],
  // 17. 다이아몬드 2nd (10)
  [7, '빙하 조각', '🧊'], [7, '서리 눈동자', '🧿'],
  [7, '맑은 눈물', '💧'], [7, '얼음 장미', '🌹'],
  [7, '설원 늑대 송곳니', '🦷'], [7, '빙축 도끼', '🪓'],
  [7, '무지갯빛 프리즘', '🌈'], [7, '백야의 별', '🌟'],
  [7, '얼어붙은 우유', '🥛'], [7, '빙상 스톤', '🥌'],
  // 18. 마스터 2nd (10)
  [8, '심해 해파리', '🪼'], [8, '공허의 성배', '🏺'],
  [8, '지식의 서고', '📚'], [8, '은은한 촛불', '🕯️'],
  [8, '중력 구슬', '🪐'], [8, '기억의 리본', '🎗️'],
  [8, '마스터의 부적', '🪬'], [8, '봉인된 서', '📜'],
  [8, '월식의 조각', '🌑'], [8, '무한 뫼비우스', '♾️'],
  // 19. 그랜드마스터 2nd (10)
  [9, '불꽃 심장', '🫀'], [9, '분노한 화산', '🌋'],
  [9, '강철 갈고리', '🪝'], [9, '피의 서약서', '📕'],
  [9, '왕가의 깃발', '🏴'], [9, '왕실 문장', '⚜️'],
  [9, '창공의 독수리', '🦅'], [9, '불타는 사슬', '⛓️'],
  [9, '고요한 석상', '🗿'], [9, '두근대는 하트', '💗'],
  // 20. 챌린저 2nd (10)
  [10, '태초의 알', '🥚'], [10, '나선 회랑', '🌀'],
  [10, '성운의 휘장', '🎆'], [10, '천상의 악보', '🎼'],
  [10, '절대자의 성전', '🏛️'], [10, '종말의 시각', '🕛'],
  [10, '영원한 불씨', '🪔'], [10, '심연 고래', '🐋'],
  [10, '무한대 불꽃', '🎇'], [10, '최후의 한 장', '🎴']
];

const ITEMS = RAW_DATA.map(function (d, idx) {
  return {
    id: 'card_' + (idx + 1),
    rank: d[0],
    name: d[1],
    icon: d[2],
    gps: Math.max(1, Math.round(TIER_BASE_GPS[d[0]] * (1 + (idx % 10) * 0.03)))
  };
});

/* 1~15 는 고정 스테이지, 16 부터는 getStage() 가 끝없이 만들어 낸다 */
const STAGE_TABLE = [
  { stage: 1, tier: 1, count: 2, scale: 0.65 },
  { stage: 2, tier: 1, count: 3, scale: 0.95 },
  { stage: 3, tier: 2, count: 3, scale: 0.92 },
  { stage: 4, tier: 2, count: 3, scale: 1.08 },
  { stage: 5, tier: 3, count: 3, scale: 1.12 },
  { stage: 6, tier: 4, count: 3, scale: 1.18 },
  { stage: 7, tier: 5, count: 3, scale: 1.24 },
  { stage: 8, tier: 6, count: 3, scale: 1.3 },
  { stage: 9, tier: 7, count: 3, scale: 1.36 },
  { stage: 10, tier: 8, count: 3, scale: 1.45, boss: true },
  { stage: 11, tier: 9, count: 3, scale: 1.52 },
  { stage: 12, tier: 9, count: 3, scale: 1.62 },
  { stage: 13, tier: 10, count: 3, scale: 1.6 },
  { stage: 14, tier: 10, count: 3, scale: 1.63 },
  { stage: 15, tier: 10, count: 3, scale: 1.54, boss: true }
];
const INF_BASE = STAGE_TABLE.length;      // 15스테이지까지 고정
const INF_TIER = 10;
const INF_COUNT = 3;
const INF_BOSS_EVERY = 5;                 // 20, 25, 30... 보스
/* 적 난이도 배율 (2026-12-23 후반 밸런스 조정): ST 50까지 스테이지당 ×1.18 · ST 51부터 ×1.10 */
const INF_SCALE_EARLY_MAX = 50;
const INF_SCALE_EARLY = 1.18;
const INF_SCALE_LATE = 1.10;
/* 2026-12-28(4) 후반 보스 완화 — ST 1~77 밸런스는 그대로 두고 ST 78+ 보스만:
   · ST 78부터 마지막 보스 적 배율 1.2 → 1.10
   · ST 85부터 스테이지 배율 ×0.95 (ST 84→85 계단 ×1.10 → ×1.045) — ST 85 보스 급벽 완화 */
const INF_BOSS_MUL = 1.2;
const INF_BOSS_LATE_FROM = 78;
const INF_BOSS_LATE_MUL = 1.10;
const INF_SCALE_SMOOTH_FROM = 85;
const INF_SCALE_SMOOTH_FACTOR = 0.95;

function getStage(n) {
  n = Math.max(1, Math.floor(n || 1));
  if (n <= INF_BASE) return STAGE_TABLE[n - 1];
  const base = STAGE_TABLE[INF_BASE - 1].scale;
  /* ST 50에서 한 번 끊고, 그 화면 값(소수 둘째 자리)을 기준으로 51부터 ×1.10 */
  const earlyMaxScale = +(base * Math.pow(INF_SCALE_EARLY, INF_SCALE_EARLY_MAX - INF_BASE)).toFixed(2);
  let scale = n <= INF_SCALE_EARLY_MAX
    ? base * Math.pow(INF_SCALE_EARLY, n - INF_BASE)
    : earlyMaxScale * Math.pow(INF_SCALE_LATE, n - INF_SCALE_EARLY_MAX);
  if (n >= INF_SCALE_SMOOTH_FROM) scale *= INF_SCALE_SMOOTH_FACTOR;
  return {
    stage: n,
    tier: INF_TIER,
    count: INF_COUNT,
    scale: +scale.toFixed(2),
    boss: n % INF_BOSS_EVERY === 0
  };
}

/* 오프라인 채굴: 지급률 100% · 최대 24시간 유지 */
const OFFLINE_CAP_SEC = 86400;

/* 🗺️ 최고 스테이지 채굴 보너스 (2026-12-15 신설)
   이번 회차 최고 클리어 스테이지(pve.maxCleared) 1당 +3% 채굴.
   43스테이지면 +129%(×2.29). 환생 직후에는 maxCleared 가 0 이라 0% — 초반 인플레가 없다.
   적 난이도는 50스테이지까지 ×1.18 · 51스테이지부터 ×1.10 으로 오르므로
   이 보너스(선형)가 난이도(복리)를 앞지르지 않는다. */
const STAGE_MINE_STEP = 0.03;

/* 🍗 치킨 보상 · 영구 채굴 배율 (레벨당 +10%)
   13~15 는 중반 구간에 걸린 만큼 한 번의 클리어가 다음 강화로 이어지도록 조금 더 두툼하게 준다 */
const BOOST_PERM_STEP = 0.10;
const CHICKEN_FIRST = [2, 4, 6, 9, 12, 16, 22, 28, 36, 45, 55, 68, 92, 118, 150];
/* 첫 클리어 보상 증가율 (2026-12-24 후반 조정): ST 50까지 ×1.12 · ST 51부터 ×1.05
   ST 50 보상(7,920)에서 한 번 끊고, 그 값에 ×1.05를 곱해 나간다 */
const CHICKEN_REWARD_EARLY_MAX = 50;
const CHICKEN_REWARD_EARLY_RATE = 1.12;
const CHICKEN_REWARD_LATE_RATE = 1.05;

/* ============ 🛒 환생 상점 (영구 특성) — 2026-12-16 신설 ============
   💫 환생 코인으로 사는 영구 특성 3종. 기존 15개 저장 키는 그대로 두고
   ng_prestige_shop_v1 에만 저장한다. 환생 1회 = 💫1 · 특성 1레벨 = 💫1 (모든 특성 공통).
   · 🍔 시작 버거 부스트: Lv당 환생 직후 🍔 +500 (최대 Lv.100 → +50,000, 기본 500 과 합쳐 50,500)
   · 🎰 슬롯 3개 일치 확률: Lv당 3개 일치 확률 +0.05%p (최대 Lv.10 → +0.5%p) — 꽝 확률에서만 차감 (2026-12-28 완화)
   · 🍖 파견 시간 단축: Lv당 파견 주기 -1% (최대 Lv.10 → -10%) */
const PSHOP_KEY = 'ng_prestige_shop_v1';
const PSHOP_COST = 1;                    /* 특성 1레벨 = 💫1 */
const PSHOP_ITEMS = [
  { id: 'burger',   icon: '🍔', name: '시작 버거 부스트', max: 100 },
  { id: 'jackpot',  icon: '🎰', name: '슬롯 3개 일치 확률', max: 10 },
  { id: 'dispatch', icon: '🍖', name: '파견 시간 단축',   max: 10 }
];
const PSHOP_MAX = { burger: 100, jackpot: 10, dispatch: 10 };
const PSHOP_STEP = { burger: 500, jackpot: 0.05, dispatch: 1 };   /* Lv당: 🍔 +500 · 3개 일치 +0.05%p · 파견 -1% */
const PSHOP_BY_ID = {};
for (const it of PSHOP_ITEMS) PSHOP_BY_ID[it.id] = it;

/* ============ 🗺️ 스테이지 파견 (치킨 수급) ============
   기존 저장값 5개 키와 완전히 분리된 ng_dispatch_v5 에만 저장한다. */
const DSP_KEY = 'ng_dispatch_v5';
const DSP_UNLOCK = [1, 3, 7, 12, 14];   /* 이 스테이지를 클리어하면 슬롯이 하나씩 열린다 */
const DSP_MAX_SLOTS = 5;
/* 누적 상한 없음 — collectedAt 이후 경과 시간만큼 무제한으로 쌓인다 */
const DSP_MIN_SEC = 300;                /* 최소 주기 5분 */

const DSP_BASE_SEC = 1800;              /* 전 슬롯 기본 주기 30분 통일 */

/* ================= 상수 — 오프라인 · 치킨 보상 · 파견 · 유물 수치 ================= */

/* ============ 🏺 전투 유물 (아티팩트) ============
   전투 스타일별 30종 · 최대 3종 장착 · 🍗 치킨으로 뽑기(미보유 해금 / 보유 강화).
   레벨 0 = 미해금, 1 이상 = 해금됨. 상태는 기존 저장값과 완전히 분리된 키에 보관.
   2026-12-10(4) 10종 → 20종 확장: 앞 10종 id·저장값은 그대로이고 새 10종은 미보유(0)로 시작한다.
   2026-12-13 20종 → 30종 확장: 앞 20종 id·저장값은 그대로이고 새 10종(확률 7 · 확정 3)은 미보유(0)로 시작한다. */
const RELIC_KEY = 'ng_relic_v5';
const RELIC_IDS = ['lightning', 'shield', 'berserk', 'grail', 'hourglass',
                   'mirror', 'venom', 'gale', 'crown', 'phoenix',
                   'meteor', 'regen', 'sniper', 'horn', 'fortress',
                   'executioner', 'hammer', 'aegis', 'ember', 'clockwork',
                   /* 2026-12-13 신규 10종 — 확률 발동형 7 · 확정 발동형 3 */
                   'cloak', 'twinsword', 'scythe', 'chainring', 'lantern',
                   'chaos', 'eyeguard', 'banner', 'torch', 'heirloom'];
const SHIELD_TRIGGER = 0.40;   /* 🛡️ 강철 방패 — 이번 공격으로 아군 카드 HP가 40% 이하가 되거나 0이 될 때, 맞기 전에 1회 */
const HOURGLASS_EVERY = 3;     /* 3턴마다 */
const GALE_EVERY = 3;          /* 3턴마다 연속 공격 */
const VENOM_MAX = 5;           /* 독 중첩 상한 */
const METEOR_EVERY = 4;        /* ☄️ 유성 조각 — 4턴마다 적 전체 */
const HORN_MAX = 5;            /* 🔔 황금 진군종 — ATK 상승 최대 5중첩 */
const CLOCKWORK_EVERY = 2;     /* ⚙️ 가속 톱니바퀴 — 2턴마다 덱 총 ATK 기준 추가 공격 */
const EXECUTION_HP = 0.50;     /* 🪓 처형자 도끼 — 적 HP 50% 이하일 때 */
const TWINSWORD_HIT = 1.10;    /* ⚔️ 연격 쌍검 — 추가 타격은 그 공격 피해의 110% (2026-12-13 80% → 110%) */
const TORCH_FROM_TURN = 3;     /* 🔥 꺼지지 않는 불꽃 — 3턴부터 발동 (2026-12-27 5턴 → 3턴) */
const HEIRLOOM_MAX = 3;        /* 💠 영혼 계승석 — 아군 1명당 ATK 증가 최대 3중첩 */
const BANNER_INHERIT = 0.5;    /* 🏹 돌격 화살 — 선봉이 쓰러지면 증가분의 절반을 다음 아군이 계승 (계승할 때마다 절반) */
const BANNER_INHERIT_MAX = 2;  /*   계승은 최대 2번(카드 3장 기준) · 카드마다 1번만 받는다 */
const SCYTHE_ATK_MULT = 3;     /* 💀 절명 해골 — 추가 피해 상한: 공격력×3 … */
const SCYTHE_MAXHP_CAP = 0.12; /*   … 또는 적 최대 HP의 12% 중 큰 값 (2026-12-27 상한 재설계) */
const LANTERN_CD = 1;          /* 🕯️ 희망 촛불 — 발동 후 1턴 쿨타임 (2 → 1, 다친 아군 있을 때만 발동) */
/* 🍗 뽑기 비용은 보유 유물의 누적 레벨(totalCumLv)에 비례해 오른다 — 2026-12-10 장기 인플레이션 억제.
   relicPullCostAt(cumLv) = 25 + floor(cumLv × 0.5)  (0레벨 25 · 70레벨 60 · 200레벨 125 · 490레벨 270)
   누적 레벨 = 보유 유물마다 (등급-1)×10 + 레벨 의 합 — 승급해도 줄지 않는다. */
const RELIC_PULL_BASE_COST = 25;   /* 🍗 뽑기 기본 비용 */
const RELIC_MAX_LV = 10;       /* 유물 레벨 상한 — Lv.10 도달 후에는 등급 승급 */

/* 🏺 유물 등급 — 카드처럼 일반 → 고급 → 희귀 → 영웅 → 전설.
   Lv.10 에서 ⬆️ 승급하면 등급이 1 오르고 Lv.1 로 다시 시작한다.
   cost 는 그 등급으로 올라가는 데 드는 🍗 치킨. */
/* 2026-12-10 승급비: 🍗0 / 100 / 250 / 500 / 1000
   2026-12-10(2) 등급 '배율'을 없앴다 — 등급은 누적 성장 지수의 한 칸이고, 수치는 아래 RELIC_CURVE 의
   base(일반 Lv.1) → top(전설 Lv.10) 사이를 등급 가중 성장으로 올라간다. 승급해도 효과가 줄지 않는다.
   2026-12-10(3) 등급 성장폭·상한 상향: 일반 구간은 그대로 두고 고급~전설 구간에 등급 가중 배율을 곱해
   전설 Lv.10 이 기존보다 약 +28% 세지도록 올렸다(고급 승급 직후부터 바로 세진다). */
const RELIC_GRADES = [
  { grade: 1, name: '일반', cost: 0,    color: '#a1a1aa', cls: 'rg1' },
  { grade: 2, name: '고급', cost: 100,  color: '#7dd3fc', cls: 'rg2' },
  { grade: 3, name: '희귀', cost: 250,  color: '#c4b5fd', cls: 'rg3' },
  { grade: 4, name: '영웅', cost: 500,  color: '#fbbf24', cls: 'rg4' },
  { grade: 5, name: '전설', cost: 1000, color: '#fb7185', cls: 'rg5' }
];
const RELIC_GRADE_MAX = RELIC_GRADES.length;

/* 🧮 등급 가중 성장 — 등급마다 레벨업 한 칸의 무게가 다르고, 승급(Lv.10 → 다음 등급 Lv.1)에는 보너스 칸이 붙는다.
     일반(1) 레벨업 1 · 승급 +6      고급(2) 1.4 · +8      희귀(3) 1.8 · +10      영웅(4) 2.3 · +12      전설(5) 2.8
   누적 무게 = 앞 등급들의 (9칸 × 레벨업 무게 + 승급 보너스) + (레벨-1) × 이 등급 레벨업 무게
     일반 Lv.1 = 0 · 일반 Lv.10 = 9 · 고급 Lv.1 = 15 · 희귀 Lv.1 = 35.6
     영웅 Lv.1 = 61.8 · 전설 Lv.1 = 94.5 · 전설 Lv.10 = 119.7 */
const RELIC_LV_WEIGHT = [1, 1.4, 1.8, 2.3, 2.8];   /* 등급별 레벨업 1칸의 무게 */
const RELIC_PROMO_WEIGHT = [6, 8, 10, 12];         /* 일반→고급 / 고급→희귀 / 희귀→영웅 / 영웅→전설 승급 보너스 */
const RELIC_W_ORD10 = (RELIC_MAX_LV - 1) * RELIC_LV_WEIGHT[0];                 /* 9 — 일반 Lv.10 */
const RELIC_W_MAX = (function () {                                             /* 119.7 — 전설 Lv.10 */
  let w = 0;
  for (let g = 1; g < RELIC_GRADE_MAX; g++) {
    w += (RELIC_MAX_LV - 1) * RELIC_LV_WEIGHT[g - 1] + RELIC_PROMO_WEIGHT[g - 1];
  }
  return w + (RELIC_MAX_LV - 1) * RELIC_LV_WEIGHT[RELIC_GRADE_MAX - 1];
})();

/* 2026-12-10(3) 등급 성장폭·전설 Lv.10 상한 상향 — 고급~전설 값을 등급 가중 배율로 한 번 더 키운다.
     배율 m = 1 + (RELIC_GRADE_BUFF - 1) × √((무게 - 9) / (119.7 - 9))    (일반 등급은 m = 1 그대로)
   제곱근이라 첫 승급(고급 Lv.1)부터 바로 세지고, 전설 Lv.10 에서 정확히 ×1.28 이 된다. */
const RELIC_GRADE_BUFF = 1.28;
/* 예전(2026-12-10(2)) 53 step 체계 — 일반 Lv.1 → 전설 Lv.10 을 한 줄로 보간하던 기준.
   이 곡선을 그대로 두고 고급 이상에만 배율을 곱하므로 일반 등급 수치는 1도 바뀌지 않는다. */
const RELIC_OLD_STEP_PER_GRADE = (RELIC_MAX_LV - 1) + 2;   /* 11 */

/* 🔢 유물별 성장 곡선 [base(일반 Lv.1), ord10(일반 Lv.10), (buff)]
   · base  = 2026-12-09 30% 하향 직후의 일반 Lv.1 값 그대로
   · ord10 = 2026-12-10 배포본의 일반 Lv.10 값 그대로 — 이 두 점으로 예전 53 step 곡선을 되살린다
   · buff  = 이 수치의 등급 배율 (없으면 RELIC_GRADE_BUFF 1.28). 이미 천장에 닿은
             부활 HP(최대 100%)·치명 확률(최대 100%)은 1.0 — 더 올릴 수 없어 예전 그대로 둔다 */
const RELIC_CURVE = {
  lightning: { pct: [0.84, 1.2679245283018867] },             /* 번개 84% · 126.8% → 430% */
  shield:    { pct: [0.406, 0.6527698113207547] },            /* 방패 40.6% · 65.3% → 238% */
  /* 💥 광폭 일격 · 🎯 백발백중 과녁 · 💫 아찔한 별빛 — 확률형이라 RELIC_ANCHORS 로 옮겼다 */
  grail:     { pct: [0.322, 0.4371320754716981] },            /* 흡혈 32.2% · 43.7% → 128% */
  hourglass: { pct: [0.28, 0.5310490566037736],               /* 냉기 28% · 53.1% → 225% */
               freeze: [0.245, 0.3213132075471698] },           /* 적 공격 감소 24.5% · 32.1% → 88.9% */
  mirror:    { pct: [0.287, 0.4080754716981132] },            /* 반사 28.7% · 40.8% → 128% */
  venom:     { pct: [0.042, 0.08051320754716981] },           /* 독 4.2% · 8.1% → 34.4% */
  gale:      { pow: [0.70, 1.1136603773584905] },             /* 질풍 70% · 111.4% → 401% */
  crown:     { pct: [0.168, 0.2878188679245283] },            /* 왕관 16.8% · 28.8% → 112% */
  phoenix:   { pct: [0.329, 0.4429433962264151, 1.0] },       /* 부활 32.9% · 44.3% → 100% (최대 HP 100% 가 천장 · 2026-12-10(5) 부활 1~3회로 보상) */
  meteor:    { pct: [0.30, 0.48] },                           /* 유성 30% · 48% → 174% (4턴마다 적 전체) */
  regen:     { pct: [0.030, 0.050] },                         /* 재생 3% · 5% → 18.9% (매 턴 전원 회복) */
  horn:      { pct: [0.028, 0.045] },                         /* 종 중첩당 2.8% · 4.5% → 16.4% (최대 5중첩) */
  fortress:  { pct: [0.11, 0.18] },                           /* 성벽 댐감 11% · 18% → 66.8% */
  executioner: { pct: [0.40, 0.60] },                         /* 처형 추가 피해 40% · 60% → 202% */
  aegis:     { pct: [0.13, 0.22] },                           /* 수호막 13% · 22% → 84.5% (전투 시작) */
  ember:     { pct: [0.08, 0.13] },                           /* 폭발 8% · 13% → 47.9% (쓰러질 때 자기 최대 HP 기준) */
  clockwork: { pow: [0.302, 0.4647] },                        /* 톱니바퀴 18.7% · 28.8% → 100% (2턴마다 덱 총 ATK 기준 추가 공격 · 2026-12-27 선봉 ATK → 덱 총 ATK) */
  /* ===== 2026-12-13 신규 10종 =====
     확률 발동형 7종(cloak · twinsword · scythe · chainring · lantern · chaos · eyeguard)은
     아래 RELIC_ANCHORS 로 옮겼다 — 여기 남은 3종은 확정 발동형이다. */
  banner:    { pct: [0.13, 0.23] },                           /* 선봉 8.1% · 14.3% → 57.1% */
  torch:     { pct: [0.078, 0.13] },                          /* 불꽃 4.8% · 8.1% → 30.5% */
  heirloom:  { pct: [0.065, 0.11] }                           /* 계승석 4% · 6.8% → 26.2% (최대 3중첩) */
};

/* ⚖️ 2026-12-13 확률형 유물 10종 전용 곡선 — [일반 Lv.1, 일반 Lv.10, 전설 Lv.10] 의 '최종 표시값'
   확률형은 터졌을 때의 한 방이 같은 레벨·등급의 확정형보다 반드시 커야 하고, 기대값(확률 × 효과)도
   확정형 이상이어야 한다는 지시에 따른 재조정이다.
   기존 RELIC_CURVE 처럼 base → ord10 → 전설로 늘려 가면 일반 Lv.10 단계에서 이미 확정형을 크게
   웃돌고 전설 Lv.10 에서는 천장을 넘길 만큼 폭증하므로, 세 점을 직접 고정하고
   등급·레벨 누적 step(0 · 9 · 53) 위에서 직선 보간한다. 등급 배율·다중 슬롯 계수(0.62)는 적용하지 않는다.
   → 일반 Lv.10 < 고급 Lv.1 이 항상 성립하고(step 9 → 11), 어떤 값도 RELIC_CAP 을 넘지 않는다. */
const RELIC_ANCHORS = {
  berserk:   { chance: [0.45, 0.55, 0.90],      /* 치명 확률 45% · 55% → 90% (천장 100%) */
               mult: [1.92, 2.05, 3.20] },        /* 치명 배율 1.92 · 2.05 · 3.20배 (기본 1.8배) */
  sniper:    { chance: [0.20, 0.28, 0.75],      /* 정밀 타격 20% · 28% → 75% */
               bonus: [0.55, 0.95, 2.00] },       /* 정밀 피해 +55% · +95% → +200% (전설 폭주 억제) */
  hammer:    { chance: [0.15, 0.22, 0.50] },    /* 기절 15% · 22% → 50% (천장 50%) */
  cloak:     { chance: [0.20, 0.28, 0.58] },    /* 회피 20% · 28% → 58% */
  twinsword: { chance: [0.20, 0.28, 0.58] },    /* 추가 타격 20% · 28% → 58% (타격은 공격 피해의 110%) */
  scythe:    { chance: [0.09, 0.14, 0.35],      /* 사신 9% · 14% → 35% */
               pct: [0.05, 0.09, 0.32] },        /* 적 현재 HP 5% · 9% → 32% */
  chainring: { chance: [0.26, 0.34, 0.75],      /* 연쇄 26% · 34% → 75% */
               pct: [0.22, 0.30, 0.62] },        /* 전이 22% · 30% → 62% */
  lantern:   { chance: [0.33, 0.40, 0.70],      /* 촛불 33% · 40% → 70% */
               pct: [0.07, 0.10, 0.30] },        /* 회복 7% · 10% → 30% (재생 3% · 5% → 11.7%) */
  chaos:     { chance: [0.33, 0.40, 0.78],      /* 혼돈 33% · 40% → 78% */
               pct: [0.32, 0.52, 1.05] },        /* ATK 증폭 32% · 52% → 105% (왕관 10.4% · 17.8% → 69.3%) */
  eyeguard:  { chance: [0.28, 0.36, 0.75],      /* 눈동자 28% · 36% → 75% */
               red: [0.25, 0.38, 0.80],          /* 피해 경감 25% · 38% → 80% (성벽 6.8% · 11.2% → 41.4%) */
               shield: [0.022, 0.034, 0.078] }    /* 보호막 2.2% · 3.4% → 7.8% */
};

/* 안전 상한 — 계산된 값을 이 선에서 자른다. 지금 곡선은 어느 것도 닿지 않지만,
   나중에 배율을 더 올릴 때 100%·확률 같은 물리적 천장을 넘지 않게 막는 안전장치다. */
const RELIC_CAP = {
  lightning: { pct: 8.0 },
  shield:    { pct: 2.60 },   /* 보호막 = 최대 HP 의 260% 까지 */
  berserk:   { chance: 1.0, mult: 4.0 },   /* 치명 확률 100% · 배율 4.0배 까지 */
  grail:     { pct: 1.35 },   /* 흡혈 = 가한 피해의 135% 까지 (회복은 최대 HP 가 천장) */
  hourglass: { pct: 6.0, freeze: 0.92 },   /* 적 공격 감소 = -92% 까지 */
  mirror:    { pct: 1.35 },   /* 반사 = 입은 피해의 135% 까지 */
  venom:     { pct: 0.45 },   /* 독 1중첩당 덱 ATK 의 45% 까지 */
  gale:      { pow: 4.40 },   /* 질풍 위력 4.4배 까지 */
  crown:     { pct: 3.0 },    /* 왕관 HP·ATK +300% 까지 */
  phoenix:   { pct: 1.0 },    /* 부활 HP = 최대 HP 의 100% 까지 */
  meteor:    { pct: 3.0 },    /* 유성 = 덱 ATK 의 300% 까지 */
  regen:     { pct: 0.35 },   /* 재생 = 매 턴 최대 HP 의 35% 까지 */
  sniper:    { chance: 0.85, bonus: 5.0 },   /* 정밀 타격 확률 85% · 추가 피해 +500% 까지 */
  horn:      { pct: 0.20 },   /* 종 중첩당 +20% (5중첩 +100%) 까지 */
  fortress:  { pct: 0.70 },   /* 피해 감소 70% 까지 (게임이 망가지지 않는 천장) */
  executioner: { pct: 2.5 },  /* 처형 추가 피해 +250% 까지 */
  hammer:    { chance: 0.50 },/* 기절 확률 50% 까지 (게임이 망가지지 않는 천장) */
  aegis:     { pct: 2.0 },    /* 수호막 = 최대 HP 의 200% 까지 */
  ember:     { pct: 1.0 },    /* 폭발 = 최대 HP 의 100% 까지 */
  clockwork: { pow: 2.0 },    /* 덱 총 ATK 대비 추가 공격 위력 200% 까지 */
  /* ===== 2026-12-13 신규 10종 ===== */
  cloak:     { chance: 0.60 },                        /* 회피 확률 60% 까지 */
  twinsword: { chance: 0.60 },                        /* 추가 타격 확률 60% 까지 */
  scythe:    { chance: 0.38, pct: 0.38 },             /* 사신 확률 38% · 적 현재 HP 38% 까지 (전설 Lv.10 = 35% · 32%) */
  chainring: { chance: 0.85, pct: 0.85 },             /* 연쇄 확률 85% · 전이 85% 까지 */
  lantern:   { chance: 0.85, pct: 0.35 },             /* 촛불 확률 85% · 회복 35% 까지 */
  chaos:     { chance: 0.85, pct: 1.15 },             /* 혼돈 확률 85% · ATK 증폭 115% 까지 (전설 Lv.10 = 105%) */
  eyeguard:  { chance: 0.85, red: 0.85, shield: 0.30 },/* 눈동자 확률 85% · 경감 85% · 보호막 30% 까지 */
  banner:    { pct: 1.0 },                            /* 선봉 HP·ATK +100% 까지 */
  torch:     { pct: 0.50 },                           /* 5턴 이후 피해 +50% 까지 */
  heirloom:  { pct: 0.35 }                            /* 중첩당 ATK +35% 까지 (최대 3중첩 = +105%) */
};

/* 2026-12-11 다중 유물 슬롯(최대 3슬롯) 도입에 따른 전체 유물 능력치 밸런스 계수 (~62%)
   2슬롯 기준 1.24배 · 3슬롯 기준 1.86배가 되도록 맞추고, 기본 치명타(15% · 1.8배)는 바닥선 아래로 내려가지 않게 보정한다.
   2026-12-13 부터 확률 발동형 10종은 RELIC_ANCHORS 값을 그대로 쓰므로 이 계수를 곱하지 않는다. */
const RELIC_MULTI_SCALE = 0.62;

/* 10종 균등 확률 · 어떤 유물이 나와도 손해가 없도록 수치 조정
   2026-12-09 유물 개편: ① 기본/레벨당 계수 전면 약 30% 하향(×0.7) — 환생해도 유지되는 만큼 하향
                          ② 레벨 상한 RELIC_MAX_LV(10) ③ Lv.10 승급 시 등급 적용
   2026-12-10(2) 승급 역전 제거: 모든 수치는 RELIC_CURVE 의 base(일반 Lv.1) → top(전설 Lv.10) 사이를
                 relicEffStep(등급·레벨 누적 step)/53 으로 보간 — 일반 Lv.10 < 고급 Lv.1 이 항상 성립한다.
   2026-12-13    확률 발동형 10종은 RELIC_ANCHORS(세 점 고정)로 계산한다 — 위 RELIC_CURVE 는 확정형 20종용.
   모든 효과 함수는 (lv, gradeOverride) 를 받는다 — gradeOverride 를 주면 승급 전/후를 미리 계산할 수 있다. */
const RELICS = [
  {
    id: 'lightning', icon: '⚡', name: '번개 오브', accent: '#7dd3fc',
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    vals: function (lv, g) { return pctText(this.pct(lv, g)); },
    desc: function (lv, g) { return '전투 시작 시 적 전체에게 덱 총 ATK의 ' + this.vals(lv, g) + ' 번개 피해'; },
    brief: function (lv, g) { return '전투 시작 적 전체에 ' + this.vals(lv, g) + ' 번개'; }
  },
  {
    id: 'shield', icon: '🛡️', name: '강철 방패', accent: '#7dd3fc',
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    vals: function (lv, g) { return pctText(this.pct(lv, g)); },
    desc: function (lv, g) { return '이번 공격으로 아군 카드 HP가 40% 이하가 되거나 쓰러질 때, 맞기 전에 최대 HP의 ' + this.vals(lv, g) + ' 보호막 (카드당 1회)'; },
    brief: function (lv, g) { return 'HP 40% 이하·0이 될 공격 전에 최대 HP ' + this.vals(lv, g) + ' 보호막 (1회)'; }
  },
  {
    id: 'berserk', icon: '💥', name: '광폭 일격', accent: '#fb7185',
    chance: function (lv, g) { return relicEffVal(this.id, 'chance', lv, g); },
    mult: function (lv, g) { return relicEffVal(this.id, 'mult', lv, g); },
    vals: function (lv, g) { return pctText(this.chance(lv, g)) + ' · ' + this.mult(lv, g).toFixed(2) + '배'; },
    desc: function (lv, g) { return '아군 공격마다 ' + pctText(this.chance(lv, g)) + ' 확률 치명타 · 피해 ' + this.mult(lv, g).toFixed(2) + '배'; },
    brief: function (lv, g) { return '치명타 ' + pctText(this.chance(lv, g)) + ' · ' + this.mult(lv, g).toFixed(2) + '배'; }
  },
  {
    id: 'grail', icon: '🩸', name: '선혈 방울', accent: '#fb7185',
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    vals: function (lv, g) { return pctText(this.pct(lv, g)); },
    desc: function (lv, g) { return '아군이 가한 피해의 ' + this.vals(lv, g) + '만큼 자기 HP 회복 (최대 HP 까지)'; },
    brief: function (lv, g) { return '가한 피해의 ' + this.vals(lv, g) + ' HP 회복'; }
  },
  {
    id: 'hourglass', icon: '❄️', name: '서리 눈꽃', accent: '#d4d4d8',
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    freeze: function (lv, g) { return relicEffVal(this.id, 'freeze', lv, g); },
    vals: function (lv, g) { return pctText(this.pct(lv, g)) + ' · -' + pctText(this.freeze(lv, g)); },
    desc: function (lv, g) { return '3턴마다 적에게 덱 ATK의 ' + pctText(this.pct(lv, g)) + ' 냉기 피해 + 적 다음 공격 ' + pctText(this.freeze(lv, g)) + ' 감소'; },
    brief: function (lv, g) { return '3턴마다 냉기 ' + pctText(this.pct(lv, g)) + ' · 적 공격 -' + pctText(this.freeze(lv, g)); }
  },
  {
    id: 'mirror', icon: '💎', name: '거울빛 보석', accent: '#d4d4d8',
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    vals: function (lv, g) { return pctText(this.pct(lv, g)); },
    desc: function (lv, g) { return '아군이 피격될 때마다 보호막을 뚫고 HP에 들어간 피해의 ' + this.vals(lv, g) + '를 공격한 적에게 반사'; },
    brief: function (lv, g) { return '보호막 뺀 HP 피해 ' + this.vals(lv, g) + ' 반사'; }
  },
  {
    id: 'venom', icon: '🐍', name: '맹독 살무사', accent: '#7fb79a',
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    vals: function (lv, g) { return pctText(this.pct(lv, g)); },
    desc: function (lv, g) { return '아군 공격 시 지금 공격 중인 적에게 독 1중첩(최대 5중첩 · 그 적이 쓰러지면 초기화) · 매 턴 시작마다 적이 아군 덱 총 ATK의 ' + this.vals(lv, g) + ' × 중첩 만큼 지속 피해'; },
    brief: function (lv, g) { return '적 하나에 독 최대 5중첩(쓰러지면 초기화) · 턴마다 덱 ATK ' + this.vals(lv, g) + '×중첩'; }
  },
  {
    id: 'gale', icon: '🌪️', name: '몰아치는 돌풍', accent: '#7dd3fc',
    pow: function (lv, g) { return relicEffVal(this.id, 'pow', lv, g); },
    vals: function (lv, g) { return pctText(this.pow(lv, g)); },
    desc: function (lv, g) { return '매 3턴째 아군 전원이 위력 ' + this.vals(lv, g) + ' 연속 공격'; },
    brief: function (lv, g) { return '3턴마다 전원 연속 공격 · ' + this.vals(lv, g) + ' 위력'; }
  },
  {
    id: 'crown', icon: '👑', name: '황제 왕관', accent: '#fbbf24',
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    vals: function (lv, g) { return pctText(this.pct(lv, g)); },
    desc: function (lv, g) { return '전투 시작 시 아군 덱 전체 HP·ATK ' + this.vals(lv, g) + ' 증가'; },
    brief: function (lv, g) { return '전투 시작 아군 HP·ATK ' + this.vals(lv, g); }
  },
  {
    id: 'phoenix', icon: '🌟', name: '소생하는 별', accent: '#fb923c',
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    revives: function (lv, g) { return phoenixRevives(g != null ? g : relicGradeOf(this.id)); },
    vals: function (lv, g) { return pctText(this.pct(lv, g)) + ' (' + this.revives(lv, g) + '회)'; },
    desc: function (lv, g) { return '아군 카드가 쓰러질 때마다 최대 HP의 ' + pctText(this.pct(lv, g)) + '로 즉시 부활 (카드당 ' + this.revives(lv, g) + '회)'; },
    brief: function (lv, g) { return '카드당 ' + this.revives(lv, g) + '회 · 최대 HP ' + pctText(this.pct(lv, g)) + ' 부활'; }
  },

  /* ===== 2026-12-10(4) 신규 10종 — 기존 10종과 겹치지 않는 고유 메커니즘 ===== */
  {
    id: 'meteor', icon: '☄️', name: '유성 조각', accent: '#fdba74',
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    vals: function (lv, g) { return pctText(this.pct(lv, g)); },
    desc: function (lv, g) { return '매 4턴마다 적 전체에게 덱 총 ATK의 ' + this.vals(lv, g) + ' 유성 피해'; },
    brief: function (lv, g) { return '4턴마다 적 전체 유성 ' + this.vals(lv, g); }
  },
  {
    id: 'regen', icon: '🌿', name: '푸른 치유초', accent: '#86efac',
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    vals: function (lv, g) { return pctText(this.pct(lv, g)); },
    desc: function (lv, g) { return '매 턴 종료 시 다친 아군 전원이 최대 HP의 ' + this.vals(lv, g) + ' 회복'; },
    brief: function (lv, g) { return '매 턴 다친 아군 ' + this.vals(lv, g) + ' 회복'; }
  },
  {
    id: 'sniper', icon: '🎯', name: '백발백중 과녁', accent: '#e4e4e7',
    chance: function (lv, g) { return relicEffVal(this.id, 'chance', lv, g); },
    bonus: function (lv, g) { return relicEffVal(this.id, 'bonus', lv, g); },
    vals: function (lv, g) { return pctText(this.chance(lv, g)) + ' · +' + pctText(this.bonus(lv, g)); },
    desc: function (lv, g) { return '아군 공격마다 ' + pctText(this.chance(lv, g)) + ' 확률로 정밀 타격 · 그 공격의 피해 +' + pctText(this.bonus(lv, g)); },
    brief: function (lv, g) { return pctText(this.chance(lv, g)) + ' 확률 정밀 타격 · 피해 +' + pctText(this.bonus(lv, g)); }
  },
  {
    id: 'horn', icon: '🔔', name: '황금 진군종', accent: '#fcd34d',
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    vals: function (lv, g) { return pctText(this.pct(lv, g)); },
    desc: function (lv, g) { return '매 턴 아군 전원의 ATK가 ' + this.vals(lv, g) + '씩 누적 상승 (최대 5중첩 · 합계 +' + pctText(this.pct(lv, g) * HORN_MAX) + ') · 기본 공격은 선봉 1명(돌풍 공격은 전원 반영)'; },
    brief: function (lv, g) { return '매 턴 ATK +' + this.vals(lv, g) + ' (최대 5중첩 · 공격은 선봉)'; }
  },
  {
    id: 'fortress', icon: '🧱', name: '난공불락 성벽', accent: '#a1a1aa',
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    vals: function (lv, g) { return pctText(this.pct(lv, g)); },
    desc: function (lv, g) { return '아군이 받는 모든 피해 ' + this.vals(lv, g) + ' 고정 감소'; },
    brief: function (lv, g) { return '받는 피해 -' + this.vals(lv, g); }
  },
  {
    id: 'executioner', icon: '🪓', name: '처형자 도끼', accent: '#fb7185',
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    vals: function (lv, g) { return pctText(this.pct(lv, g)); },
    desc: function (lv, g) { return 'HP ' + Math.round(EXECUTION_HP * 100) + '% 이하인 적을 공격할 때 피해 +' + this.vals(lv, g); },
    brief: function (lv, g) { return 'HP 50% 이하 적 피해 +' + this.vals(lv, g); }
  },
  {
    id: 'hammer', icon: '💫', name: '아찔한 별빛', accent: '#c4b5fd',
    chance: function (lv, g) { return relicEffVal(this.id, 'chance', lv, g); },
    vals: function (lv, g) { return pctText(this.chance(lv, g)); },
    desc: function (lv, g) { return '아군 공격마다 ' + this.vals(lv, g) + ' 확률로 적 1턴 기절 (기절한 적은 공격할 수 없음 · 기절 후 2턴 면역)'; },
    brief: function (lv, g) { return this.vals(lv, g) + ' 확률 적 1턴 기절 · 이후 2턴 면역'; }
  },
  {
    id: 'aegis', icon: '🔰', name: '수호 엠블럼', accent: '#7dd3fc',
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    vals: function (lv, g) { return pctText(this.pct(lv, g)); },
    desc: function (lv, g) { return '전투 시작 시 아군 전원에게 최대 HP의 ' + this.vals(lv, g) + ' 보호막 부여 (뒷카드 보호막은 그 카드가 나설 때 사용)'; },
    brief: function (lv, g) { return '전투 시작 아군 보호막 ' + this.vals(lv, g) + ' (뒷카드는 나설 때)'; }
  },
  {
    id: 'ember', icon: '💣', name: '시한 자폭탄', accent: '#f97316',
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    vals: function (lv, g) { return pctText(this.pct(lv, g)); },
    desc: function (lv, g) { return '아군 카드가 쓰러질 때 적 전체에게 그 카드 최대 HP의 ' + this.vals(lv, g) + ' 폭발 피해'; },
    brief: function (lv, g) { return '쓰러질 때 적 전체 폭발 ' + this.vals(lv, g); }
  },
  {
    id: 'clockwork', icon: '⚙️', name: '가속 톱니바퀴', accent: '#d4d4d8',
    pow: function (lv, g) { return relicEffVal(this.id, 'pow', lv, g); },
    vals: function (lv, g) { return pctText(this.pow(lv, g)); },
    desc: function (lv, g) { return '매 2턴마다 적 선봉에게 덱 총 ATK의 ' + this.vals(lv, g) + ' 만큼 추가 공격 1회'; },
    brief: function (lv, g) { return '2턴마다 덱 총 ATK ' + this.vals(lv, g) + ' 추가 공격'; }
  },

  /* ===== 2026-12-13 신규 10종 — 확률 발동형 7 · 확정 발동형 3 ===== */
  {
    id: 'cloak', icon: '🌀', name: '신기루 소용돌이', accent: '#7dd3fc',
    chance: function (lv, g) { return relicEffVal(this.id, 'chance', lv, g); },
    vals: function (lv, g) { return pctText(this.chance(lv, g)); },
    desc: function (lv, g) { return '아군 카드가 공격받을 때 ' + this.vals(lv, g) + ' 확률로 그 공격을 완전히 회피 (피해 0 · 회피 성공 후 다음 피격 2회 동안 회피 불가)'; },
    brief: function (lv, g) { return '피격 ' + this.vals(lv, g) + ' 확률 완전 회피 (이후 2회 불가)'; }
  },
  {
    id: 'twinsword', icon: '⚔️', name: '연격 쌍검', accent: '#e4e4e7',
    chance: function (lv, g) { return relicEffVal(this.id, 'chance', lv, g); },
    vals: function (lv, g) { return pctText(this.chance(lv, g)); },
    desc: function (lv, g) { return '아군 공격 시 ' + this.vals(lv, g) + ' 확률로 즉시 1회 추가 타격 (그 공격 피해의 ' + Math.round(TWINSWORD_HIT * 100) + '%)'; },
    brief: function (lv, g) { return this.vals(lv, g) + ' 확률 추가 타격'; }
  },
  {
    id: 'scythe', icon: '💀', name: '절명 해골', accent: '#c4b5fd',
    chance: function (lv, g) { return relicEffVal(this.id, 'chance', lv, g); },
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    vals: function (lv, g) { return pctText(this.chance(lv, g)) + ' · ' + pctText(this.pct(lv, g)); },
    desc: function (lv, g) { return '아군 공격 시 ' + pctText(this.chance(lv, g)) + ' 확률로 적 현재 HP의 ' + pctText(this.pct(lv, g)) + ' 만큼 추가 피해 (최대 공격력×' + SCYTHE_ATK_MULT + ' 또는 적 최대 HP의 ' + Math.round(SCYTHE_MAXHP_CAP * 100) + '% 중 큰 값)'; },
    brief: function (lv, g) { return pctText(this.chance(lv, g)) + ' 확률 적 현재 HP ' + pctText(this.pct(lv, g)) + ' 피해 (최대 공격력×' + SCYTHE_ATK_MULT + '·적 HP ' + Math.round(SCYTHE_MAXHP_CAP * 100) + '%)'; }
  },
  {
    id: 'chainring', icon: '✨', name: '도약 섬광', accent: '#fbbf24',
    chance: function (lv, g) { return relicEffVal(this.id, 'chance', lv, g); },
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    vals: function (lv, g) { return pctText(this.chance(lv, g)) + ' · ' + pctText(this.pct(lv, g)); },
    desc: function (lv, g) { return '아군 공격 시 ' + pctText(this.chance(lv, g)) + ' 확률로 다른 적 1체에 그 피해의 ' + pctText(this.pct(lv, g)) + ' 전이 (다른 적이 있을 때만)'; },
    brief: function (lv, g) { return pctText(this.chance(lv, g)) + ' 확률 다른 적에 ' + pctText(this.pct(lv, g)) + ' 전이 (다른 적 있을 때만)'; }
  },
  {
    id: 'lantern', icon: '🕯️', name: '희망 촛불', accent: '#fcd34d',
    chance: function (lv, g) { return relicEffVal(this.id, 'chance', lv, g); },
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    vals: function (lv, g) { return pctText(this.chance(lv, g)) + ' · ' + pctText(this.pct(lv, g)); },
    desc: function (lv, g) { return '매 턴 종료 시 다친 아군이 있을 때만 ' + pctText(this.chance(lv, g)) + ' 확률로 다친 아군 전원이 최대 HP의 ' + pctText(this.pct(lv, g)) + ' 회복 (발동 후 ' + LANTERN_CD + '턴 쿨타임)'; },
    brief: function (lv, g) { return '턴 종료 ' + pctText(this.chance(lv, g)) + ' 다친 아군 ' + pctText(this.pct(lv, g)) + ' 회복 (' + LANTERN_CD + '턴 쿨)'; }
  },
  {
    id: 'chaos', icon: '🧪', name: '혼돈 시약', accent: '#86efac',
    chance: function (lv, g) { return relicEffVal(this.id, 'chance', lv, g); },
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    vals: function (lv, g) { return pctText(this.chance(lv, g)) + ' · ' + pctText(this.pct(lv, g)); },
    desc: function (lv, g) { return '매 턴 시작 시 ' + pctText(this.chance(lv, g)) + ' 확률로 그 턴 아군 전원의 ATK ' + pctText(this.pct(lv, g)) + ' 증폭 (발동 후 2턴 쿨타임 · 기본 공격은 선봉 1명, 돌풍 공격은 전원 반영)'; },
    brief: function (lv, g) { return '턴 시작 ' + pctText(this.chance(lv, g)) + ' ATK +' + pctText(this.pct(lv, g)) + ' (2턴 쿨 · 공격은 선봉)'; }
  },
  {
    id: 'eyeguard', icon: '🧿', name: '푸른 수호안', accent: '#7dd3fc',
    chance: function (lv, g) { return relicEffVal(this.id, 'chance', lv, g); },
    red: function (lv, g) { return relicEffVal(this.id, 'red', lv, g); },
    shield: function (lv, g) { return relicEffVal(this.id, 'shield', lv, g); },
    vals: function (lv, g) { return pctText(this.chance(lv, g)) + ' · ' + pctText(this.red(lv, g)); },
    desc: function (lv, g) { return '아군 카드가 공격받을 때 ' + pctText(this.chance(lv, g)) + ' 확률로 피해 ' + pctText(this.red(lv, g)) + ' 경감 + 아군 전원 최대 HP의 ' + pctText(this.shield(lv, g)) + ' 보호막 (발동 후 다음 피격 2회 불가 · 보호막은 각 카드가 나설 때 사용)'; },
    brief: function (lv, g) { return '피격 ' + pctText(this.chance(lv, g)) + ' 피해 -' + pctText(this.red(lv, g)) + '·보호막 (2회 쿨 · 뒷카드는 나설 때)'; }
  },
  {
    id: 'banner', icon: '🏹', name: '돌격 화살', accent: '#fb7185',
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    vals: function (lv, g) { return pctText(this.pct(lv, g)); },
    desc: function (lv, g) { return '전투 시작 시 선봉(1번) 카드의 HP·ATK ' + this.vals(lv, g) + ' 증가. 선봉이 쓰러지면 그 증가분의 절반(' + Math.round(BANNER_INHERIT * 100) + '%)을 다음 아군이 이어받고, 다음 카드가 쓰러지면 다시 그 절반을 이어받음 (카드마다 1번 · 최대 ' + BANNER_INHERIT_MAX + '번)'; },
    brief: function (lv, g) { return '전투 시작 선봉 HP·ATK +' + this.vals(lv, g) + ' · 쓰러지면 절반을 다음 아군이 계승'; }
  },
  {
    id: 'torch', icon: '🔥', name: '꺼지지 않는 불꽃', accent: '#f97316',
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    vals: function (lv, g) { return pctText(this.pct(lv, g)); },
    desc: function (lv, g) { return TORCH_FROM_TURN + '턴부터 아군 전원이 가하는 피해 ' + this.vals(lv, g) + ' 증가 (확정)'; },
    brief: function (lv, g) { return TORCH_FROM_TURN + '턴부터 아군 피해 +' + this.vals(lv, g); }
  },
  {
    id: 'heirloom', icon: '💠', name: '영혼 계승석', accent: '#7dd3fc',
    pct: function (lv, g) { return relicEffVal(this.id, 'pct', lv, g); },
    vals: function (lv, g) { return pctText(this.pct(lv, g)); },
    desc: function (lv, g) { return '아군 카드가 쓰러질 때마다(부활로 다시 일어났다가 또 쓰러질 때도) 남은 아군 전원의 ATK ' + this.vals(lv, g) + ' 증가 (최대 ' + HEIRLOOM_MAX + '중첩 · 확정)'; },
    brief: function (lv, g) { return '쓰러질 때 남은 아군 ATK +' + this.vals(lv, g) + ' (부활 후도 · 최대 ' + HEIRLOOM_MAX + '중첩)'; }
  }
];

const RELIC_BY_ID = {};
for (const def of RELICS) RELIC_BY_ID[def.id] = def;

/* 🏺 유물 목록 한 줄용 짧은 효과 이름 — 수치는 같은 계산식(vals·pctText)을 그대로 쓴다 */
var RELIC_SHORT = {
  lightning: function (d, lv, g) { return '번개 ' + d.vals(lv, g); },
  shield:    function (d, lv, g) { return '보호막 ' + d.vals(lv, g); },
  berserk:   function (d, lv, g) { return '치명 ' + pctText(d.chance(lv, g)); },
  grail:     function (d, lv, g) { return '흡혈 ' + d.vals(lv, g); },
  hourglass: function (d, lv, g) { return '냉기 ' + pctText(d.pct(lv, g)); },
  mirror:    function (d, lv, g) { return '반사 ' + d.vals(lv, g); },
  venom:     function (d, lv, g) { return '독 ' + d.vals(lv, g); },
  gale:      function (d, lv, g) { return '돌풍 ' + d.vals(lv, g); },
  crown:     function (d, lv, g) { return 'HP·ATK ' + d.vals(lv, g); },
  phoenix:   function (d, lv, g) { return '부활 ' + pctText(d.pct(lv, g)); },
  meteor:    function (d, lv, g) { return '유성 ' + d.vals(lv, g); },
  regen:     function (d, lv, g) { return '재생 ' + d.vals(lv, g); },
  sniper:    function (d, lv, g) { return '정밀 ' + pctText(d.chance(lv, g)); },
  horn:      function (d, lv, g) { return 'ATK ' + d.vals(lv, g); },
  fortress:  function (d, lv, g) { return '댐감 ' + d.vals(lv, g); },
  executioner: function (d, lv, g) { return '처형 ' + d.vals(lv, g); },
  hammer:    function (d, lv, g) { return '기절 ' + pctText(d.chance(lv, g)); },
  aegis:     function (d, lv, g) { return '보호막 ' + d.vals(lv, g); },
  ember:     function (d, lv, g) { return '폭발 ' + d.vals(lv, g); },
  clockwork: function (d, lv, g) { return '톱니 ' + d.vals(lv, g); },
  /* 2026-12-13 신규 10종 — 목록 한 줄용 */
  cloak:     function (d, lv, g) { return '회피 ' + d.vals(lv, g); },
  twinsword: function (d, lv, g) { return '추가타 ' + d.vals(lv, g); },
  scythe:    function (d, lv, g) { return 'HP비례 ' + pctText(d.pct(lv, g)); },
  chainring: function (d, lv, g) { return '연쇄 ' + pctText(d.pct(lv, g)); },
  lantern:   function (d, lv, g) { return '회복 ' + pctText(d.pct(lv, g)); },
  chaos:     function (d, lv, g) { return 'ATK+' + pctText(d.pct(lv, g)); },
  eyeguard:  function (d, lv, g) { return '경감 ' + pctText(d.red(lv, g)); },
  banner:    function (d, lv, g) { return '선봉 +' + d.vals(lv, g); },
  torch:     function (d, lv, g) { return TORCH_FROM_TURN + '턴+' + d.vals(lv, g); },
  heirloom:  function (d, lv, g) { return '계승 +' + d.vals(lv, g); }
};
/* ===== 🏺 유물 유형 · 발동 방식 (2026-12-15 유물 목록 개편) =====
   목록에서 같은 유형끼리 묶어 보고(유형순), 상세 스펙에 태그로 보여 주기 위한 분류다.
   수치·전투 판정에는 전혀 쓰이지 않는다(보여 주기 전용).
     kind : attack(공격) · guard(방어·생존) · boost(강화·지원) · special(제어·특수)
     fire : chance(확률로 발동) · sure(항상·주기 확정) · cond(조건이 맞으면 확정) */
const RELIC_KINDS = [
  { key: 'attack',  name: '공격',      icon: '⚔️' },
  { key: 'guard',   name: '방어·생존', icon: '🛡️' },
  { key: 'boost',   name: '강화·지원', icon: '📈' },
  { key: 'special', name: '제어·특수', icon: '🌀' }
];
const RELIC_KIND_BY_KEY = {};
for (const k of RELIC_KINDS) RELIC_KIND_BY_KEY[k.key] = k;

const RELIC_FIRES = {
  chance: { key: 'chance', name: '확률', icon: '🎲' },
  sure:   { key: 'sure',   name: '확정', icon: '✅' },
  cond:   { key: 'cond',   name: '조건', icon: '🔔' }
};

/* 30종 각각의 [유형, 발동 방식] — 위 RELICS 의 실제 효과 정의를 보고 묶었다 */
const RELIC_CLASS = {
  lightning:   ['attack',  'sure'],     /* 전투 시작 적 전체 번개 */
  shield:      ['guard',   'cond'],     /* HP 40% 이하에서 보호막 */
  berserk:     ['attack',  'chance'],   /* 확률 치명타 */
  grail:       ['guard',   'sure'],     /* 가한 피해만큼 회복 */
  hourglass:   ['special', 'sure'],     /* 3턴마다 냉기 + 적 공격 감소 */
  mirror:      ['guard',   'sure'],     /* 피격 피해 반사 */
  venom:       ['attack',  'sure'],     /* 독 중첩 지속 피해 */
  gale:        ['attack',  'sure'],     /* 3턴마다 전원 연속 공격 */
  crown:       ['boost',   'sure'],     /* 전투 시작 아군 HP·ATK */
  phoenix:     ['guard',   'cond'],     /* 쓰러질 때 부활 */
  meteor:      ['attack',  'sure'],     /* 4턴마다 적 전체 */
  regen:       ['guard',   'sure'],     /* 매 턴 회복 */
  sniper:      ['attack',  'chance'],   /* 확률 정밀 타격 */
  horn:        ['boost',   'sure'],     /* 매 턴 ATK 누적 */
  fortress:    ['guard',   'sure'],     /* 받는 피해 감소 */
  executioner: ['attack',  'cond'],     /* 적 HP 50% 이하일 때 */
  hammer:      ['special', 'chance'],   /* 확률 기절 */
  aegis:       ['guard',   'sure'],     /* 전투 시작 보호막 */
  ember:       ['attack',  'cond'],     /* 쓰러질 때 폭발 */
  clockwork:   ['attack',  'sure'],     /* 2턴마다 덱 총 ATK 기준 추가 공격 */
  cloak:       ['guard',   'chance'],   /* 확률 회피 */
  twinsword:   ['attack',  'chance'],   /* 확률 추가 타격 */
  scythe:      ['attack',  'chance'],   /* 확률 현재 HP 비례 피해 */
  chainring:   ['attack',  'chance'],   /* 확률 전이 */
  lantern:     ['guard',   'chance'],   /* 확률 회복 */
  chaos:       ['boost',   'chance'],   /* 확률 ATK 증폭 */
  eyeguard:    ['guard',   'chance'],   /* 확률 경감 + 보호막 */
  banner:      ['boost',   'sure'],     /* 전투 시작 선봉 집중 강화 · 쓰러지면 절반 계승 */
  torch:       ['boost',   'sure'],     /* 3턴부터 피해 증가 */
  heirloom:    ['boost',   'cond']      /* 쓰러질 때마다 아군 ATK */
};

const PITY_DEFAULT = { rookie: 0, pro: 0, elite: 0, master: 0, challenger: 0 };
const PULL_DEFAULT = { rookie: 0, pro: 0, elite: 0, master: 0, challenger: 0 };

/* ⚔️ 스탯 강화 뽑기: 덱 전체 카드의 ❤·⚔ 에 영구 누적 (+%p)
   비용은 🍔 로 지불. 2026-12-15 밸런스 개편으로
     ① 1회 비용 증가: 100회까지 +4%(기존 그대로) · 101회부터 +3%
        → 330회째 1회 비용 4.17억 → 4,530만 (계속 오르되 지수 폭발은 멈춘다)
     ② 1회 증가폭 상향: 1/2/3/4/5%p → 2/3/4/6/8%p (평균 1.77 → 2.84%p, ×1.6) — 후반에도 누르는 맛이 난다
   등급 확률(50/30/14/5/1)은 그대로 두고 오르는 폭만 키웠다. */
const STAT_COST_BASE = 1000;
const STAT_COST_EARLY_PULLS = 100;
const STAT_COST_GROWTH = 1.04;         /* 앞 100회 — 기존과 동일 */
const STAT_COST_GROWTH_LATE = 1.03;    /* 101회부터 */
const STAT_GRADES = [
  { key: 'normal',   name: '일반 강화', rate: 50, pct: 2, color: '#a1a1aa' },
  { key: 'advanced', name: '고급 강화', rate: 30, pct: 3, color: '#7dd3fc' },
  { key: 'rare',     name: '희귀 강화', rate: 14, pct: 4, color: '#dfb5ff' },
  { key: 'hero',     name: '영웅 강화', rate: 5,  pct: 6, color: '#fbbf24' },
  { key: 'legend',   name: '전설 강화', rate: 1,  pct: 8, color: '#fb7185' }
];

/* ============ 🏵️ 아티팩트 — 유물 30종 전설 Lv.10 달성 후 해금 (2026-12-21 / 2슬롯 2026-12-22) ============
   기존 저장 키와 완전히 분리된 ng_artifact_v1 에만 저장한다 (환생해도 초기화하지 않는다).
   해금 전에는 화면 어디에도 존재를 드러내지 않는다.
   · 기본 비용 100,000🍗 · 빈 슬롯에 뽑는 즉시 자동 장착 (기본 1슬롯)
   · 🔓 2번째 슬롯: 🍗1,000,000 으로 영구 해금 (환생해도 유지) · 같은 효과는 두 슬롯에 중복 장착 불가
   · 5단계 등급 확률 32 / 26 / 20 / 14 / 8% (합 100) — 2026-12-25 개편
   · 효과 수치는 등급별 고정 정수표(values[등급-1]) — 무작위 구간 롤 없음 · 소수점 없음
   · 2026-12-25(4) 개편: 삭제 효과 1종 정리 · 신규 5종 추가 → 효과 10종 */
const ARTIFACT_KEY = 'ng_artifact_v1';
const ARTIFACT_BASE_COST = 100000;
const ARTIFACT_SLOT2_COST = 1000000;   /* 2번째 슬롯 영구 해금 비용 */
const ARTIFACT_TIERS = [
  { tier: 1, name: '최하급', rate: 32 },
  { tier: 2, name: '하급',   rate: 26 },
  { tier: 3, name: '중급',   rate: 20 },
  { tier: 4, name: '상급',   rate: 14 },
  { tier: 5, name: '최상급', rate: 8 }
];
const ARTIFACT_TIER_MAX = ARTIFACT_TIERS.length;

/* 유일 효과 10종 — 기존 유물·환생 상점·강화·업적과 겹치지 않는 효과만
   values = [최하급, 하급, 중급, 상급, 최상급] 고정 효과 수치 (%) — 소수점 없음 (2026-12-25-4) */
const ARTIFACT_EFFECTS = [
  { id: 'prestige_coin', icon: '💫', name: '환생 코인 추가',       kind: 'pct', values: [10, 20, 30, 40, 50] },
  { id: 'tier_up',       icon: '⬆️', name: '카드 티어 업그레이드', kind: 'pct', values: [1, 2, 3, 4, 5] },
  { id: 'dup_star',      icon: '🎲', name: '중복 카드 ★+2 확률',  kind: 'pct', values: [2, 4, 6, 8, 10] },
  { id: 'dsp_double',    icon: '🐔', name: '파견 치킨 2배 확률',   kind: 'pct', values: [2, 4, 6, 8, 10] },
  { id: 'stat_disc',     icon: '💸', name: '스탯 강화 비용 할인',  kind: 'pct', values: [2, 4, 6, 8, 10] },
  { id: 'slot_free',     icon: '🆓', name: '슬롯 무료 스핀 확률',   kind: 'pct', values: [2, 4, 6, 8, 10] },
  { id: 'offline_bonus', icon: '🍔', name: '방치 보상 보너스',     kind: 'pct', values: [2, 4, 6, 8, 10] },
  { id: 'slot_payout',   icon: '🎰', name: '슬롯 당첨금 보너스',   kind: 'pct', values: [2, 4, 6, 8, 10] },
  { id: 'gacha_disc',    icon: '🎟️', name: '카드 뽑기 비용 할인',  kind: 'pct', values: [2, 4, 6, 8, 10] },
  { id: 'dsp_instant',   icon: '⚡', name: '파견 즉시 완료',       kind: 'pct', values: [2, 4, 6, 8, 10] }
];
const ARTIFACT_BY_ID = {};
for (const e of ARTIFACT_EFFECTS) ARTIFACT_BY_ID[e.id] = e;

/* 효과 id + 등급(1~5) → 그 등급의 고정 효과 수치 (범위 밖 등급은 1·5등급으로 맞춤) */
function artifactFixedValue(id, tier) {
  const e = ARTIFACT_BY_ID[id];
  if (!e || !e.values || !e.values.length) return 0;
  const n = Math.floor(Number(tier));
  const t = (isFinite(n) && n >= 1) ? Math.min(ARTIFACT_TIER_MAX, n) : 1;
  return e.values[t - 1];
}

/* ================= 강화 비용 · 각성 · 도감 상수 ================= */

const RELIC_MAX_SLOTS = 3;

/* 🏺 유물 도감 전투 보너스 (HP·ATK)
   해금 1종당 +1% · 보유 유물 총 레벨 1당 +0.2% — 별도 저장 없이 ng_relic_v5 레벨에서 바로 계산.
   (2026-12-09 +2%/+1% → +1%/+0.5%, 2026-12-10 레벨당 +0.5% → +0.2%)
   적 카드에는 적용하지 않고 아군(내 덱)에게만 곱한다. */
const RELIC_CODEX_KIND_STEP = 0.01;
const RELIC_CODEX_LV_STEP = 0.002;   /* 2026-12-10 +0.5% → +0.2% (레벨이 쌓일수록 커지는 인플레이션 억제) */

/* ============ ✨ 카드 각성 ============
   보유 장수(★)에 따라 자동으로 단계가 붙는다. ★5 / ★10 / ★20 / ★30.
   각성 배율은 채굴·HP·ATK 모두에 곱해지는 "전체 배율"이다. */
const AWAKEN_TIERS = [
  { tier: 1, min: 5,  name: '각성', label: '1차 각성', icon: '💙', mult: 1.15, cls: 'awk-1' },
  { tier: 2, min: 10, name: '각성', label: '2차 각성', icon: '💜', mult: 1.35, cls: 'awk-2' },
  { tier: 3, min: 20, name: '각성', label: '3차 각성', icon: '💛', mult: 1.65, cls: 'awk-3' },
  { tier: 4, min: 30, name: '각성', label: '4차 각성', icon: '💖', mult: 2.05, cls: 'awk-4' }
];

/* 🃏 도감 채굴 보너스: 카드 등급(1~10티어)별 차등
   저티어 양산으로는 크게 오르지 않고, 상위 티어를 모으고 초월할수록 가치가 커진다 */
const CODEX_RANK_STEP = {
  1:  { kind: 0.004,  star: 0.0016 },   // 아이언   종류 +0.4%  / ★ +0.16%
  2:  { kind: 0.008,  star: 0.0032 },   // 브론즈   종류 +0.8%  / ★ +0.32%
  3:  { kind: 0.012,  star: 0.0048 },   // 실버     종류 +1.2%  / ★ +0.48%
  4:  { kind: 0.020,  star: 0.0080 },   // 골드     종류 +2.0%  / ★ +0.8%
  5:  { kind: 0.032,  star: 0.0120 },   // 플래티넘 종류 +3.2%  / ★ +1.2%
  6:  { kind: 0.048,  star: 0.0180 },   // 에메랄드 종류 +4.8%  / ★ +1.8%
  7:  { kind: 0.072,  star: 0.0280 },   // 다이아   종류 +7.2%  / ★ +2.8%
  8:  { kind: 0.104,  star: 0.0400 },   // 마스터   종류 +10.4% / ★ +4.0%
  9:  { kind: 0.152,  star: 0.0600 },   // 그랜드   종류 +15.2% / ★ +6.0%
  10: { kind: 0.220,  star: 0.0880 }    // 챌린저   종류 +22%   / ★ +8.8%
};

/* ================= 🏆 업적 — 계열 · 표시 166종 + 숨겨진 아티팩트 7종 = 173종 (2026-12-29(3) 6개 범주 +22단계) ================= */

/* 계열(chain)별 단계 업적: 한 계열은 카드 1장으로만 보이고,
   앞 단계를 수령하면 다음 단계가 열린다. id 는 기존 저장값(ng_ach_v5)과 100% 호환되도록 그대로 유지. */
const ACH_CHAINS = {
  pull:         { icon: '🎰', name: '뽑기 마니아' },
  stat:         { icon: '⚔️', name: '스탯 단련' },
  dex:          { icon: '📖', name: '도감 수집' },
  star5:        { icon: '💙', name: '★5 카드' },
  star10:       { icon: '💜', name: '★10 카드' },
  star20:       { icon: '💛', name: '★20 카드' },
  star50:       { icon: '💖', name: '★30 카드' },
  stage:        { icon: '🏟️', name: '전투 정복' },
  tier:         { icon: '💎', name: '고등급 수집' },
  relic:        { icon: '🏺', name: '유물 수집가' },
  prestige:     { icon: '💫', name: '환생' },
  slot_spin:    { icon: '🎲', name: '슬롯 스핀' },
  slot_jackpot: { icon: '💰', name: '슬롯 3개 일치' },
  wins:         { icon: '🥊', name: '전투 승리' },
  relic_lv_sum: { icon: '🔮', name: '유물 레벨' },
  relic_max_lv: { icon: '🏵️', name: '최고 유물' },
  boost_lv:     { icon: '🍗', name: '치킨 채굴' },
  total_stars:  { icon: '✨', name: '별의 총합' },
  gps:          { icon: '🍔', name: '채굴 속도' },
  artifact:     { icon: '🏵️', name: '아티팩트' }   /* 숨겨진 업적 — 아티팩트 해금 전에는 목록·합계에서 제외 */
};

/* 보상은 전부 '영구 배율' — miningPct(🍔 채굴 %p) / statPct(⚔️ 전투 HP·ATK %p).
   단계가 오를수록 커지고(0.5 ~ 9.5), 수령한 업적의 %p 합이 그대로 영구 배율이 된다.
   저장값(ng_ach_v5.claimed)에는 id 만 있으므로 이미 받은 업적도 소급 적용되고 환생해도 유지된다. */
const ACHIEVEMENTS = [
  /* ===== 🎰 뽑기 (10단계 · 2026-12-28(4): 환생 넘어 누적 everPulls 기준 · 상단 목표 완화 · 2026-12-29(3) +1단계) ===== */
  { id: 'pull_100',    group: 'pull', title: '뽑기의 맛',    cond: '총 뽑기 100회',       metric: 'everPulls', target: 100, miningPct: 0.5 },
  { id: 'pull_500',    group: 'pull', title: '뽑기 중독',    cond: '총 뽑기 500회',       metric: 'everPulls', target: 500, miningPct: 0.5 },
  { id: 'pull_1500',   group: 'pull', title: '뽑기 장인',    cond: '총 뽑기 1,500회',     metric: 'everPulls', target: 1500, miningPct: 1 },
  { id: 'pull_3000',   group: 'pull', title: '뽑기 신화',    cond: '총 뽑기 3,000회',     metric: 'everPulls', target: 3000, miningPct: 1 },
  { id: 'pull_5000',   group: 'pull', title: '뽑기 초월자',  cond: '총 뽑기 5,000회',     metric: 'everPulls', target: 5000, miningPct: 1.5 },
  { id: 'pull_10000',  group: 'pull', title: '뽑기의 신',    cond: '총 뽑기 10,000회',    metric: 'everPulls', target: 10000, miningPct: 1.5 },
  { id: 'pull_25000',  group: 'pull', title: '뽑기 광신도',  cond: '총 뽑기 20,000회',    metric: 'everPulls', target: 20000, miningPct: 2 },
  { id: 'pull_50000',  group: 'pull', title: '뽑기의 화신',  cond: '총 뽑기 35,000회',    metric: 'everPulls', target: 35000, miningPct: 2.5 },
  { id: 'pull_100000', group: 'pull', title: '뽑기 종결자',  cond: '총 뽑기 50,000회',    metric: 'everPulls', target: 50000, miningPct: 3, statPct: 1 },
  { id: 'pull_ever_100k', group: 'pull', title: '뽑기의 창조주', cond: '총 뽑기 100,000회', metric: 'everPulls', target: 100000, miningPct: 3.5, statPct: 1.5 },   /* id 충돌 주의: 기존 pull_100000(목표 50,000회)과 별개 */

  /* ===== ⚔️ 스탯 강화 (10단계 · 2026-12-28(4): 환생 넘어 누적 totalStatPulls 기준 · 상단 목표 완화 · 2026-12-29(3) +1단계) ===== */
  { id: 'stat_100',    group: 'stat', title: '단련의 시작',  cond: '누적 스탯 강화 100회',   metric: 'totalStatPulls', target: 100, statPct: 0.5 },
  { id: 'stat_300',    group: 'stat', title: '강화 습관',    cond: '누적 스탯 강화 300회',   metric: 'totalStatPulls', target: 300, statPct: 0.5 },
  { id: 'stat_600',    group: 'stat', title: '단련의 정점',  cond: '누적 스탯 강화 600회',   metric: 'totalStatPulls', target: 600, statPct: 1 },
  { id: 'stat_1200',   group: 'stat', title: '초인',         cond: '누적 스탯 강화 1,200회', metric: 'totalStatPulls', target: 1200, statPct: 1 },
  { id: 'stat_2000',   group: 'stat', title: '단련의 화신',  cond: '누적 스탯 강화 2,000회', metric: 'totalStatPulls', target: 2000, statPct: 1.5 },
  { id: 'stat_3500',   group: 'stat', title: '한계 돌파',    cond: '누적 스탯 강화 3,000회', metric: 'totalStatPulls', target: 3000, statPct: 1.5 },
  { id: 'stat_6000',   group: 'stat', title: '강화의 경지',  cond: '누적 스탯 강화 5,000회', metric: 'totalStatPulls', target: 5000, statPct: 2 },
  { id: 'stat_10000',  group: 'stat', title: '불굴의 의지',  cond: '누적 스탯 강화 7,000회', metric: 'totalStatPulls', target: 7000, statPct: 2.5 },
  { id: 'stat_20000',  group: 'stat', title: '무한 단련',    cond: '누적 스탯 강화 10,000회', metric: 'totalStatPulls', target: 10000, statPct: 3, miningPct: 1 },
  { id: 'stat_ever_20k', group: 'stat', title: '단련의 종결자', cond: '누적 스탯 강화 20,000회', metric: 'totalStatPulls', target: 20000, statPct: 3.5, miningPct: 1.5 },   /* id 충돌 주의: 기존 stat_20000(목표 10,000회)과 별개 */

  /* ===== 📖 도감 수집 (9단계 · 2026-12-28(4): 보유 대신 역대 수집 everOwned 기준 — 환생 후 흔적 포함) ===== */
  { id: 'dex_15',      group: 'dex',  title: '수집가 입문',  cond: '역대 수집 15종',      metric: 'everKinds', target: 15, miningPct: 0.5 },
  { id: 'dex_30',      group: 'dex',  title: '컬렉터',       cond: '역대 수집 30종',      metric: 'everKinds', target: 30, miningPct: 1 },
  { id: 'dex_50',      group: 'dex',  title: '도감 절반',    cond: '역대 수집 50종',      metric: 'everKinds', target: 50, miningPct: 1 },
  { id: 'dex_70',      group: 'dex',  title: '백과사전',     cond: '역대 수집 70종',      metric: 'everKinds', target: 70, miningPct: 1.5 },
  { id: 'dex_90',      group: 'dex',  title: '완전 수집',    cond: '역대 수집 90종',      metric: 'everKinds', target: 90, miningPct: 1.5 },
  { id: 'dex_120',     group: 'dex',  title: '수집의 달인',  cond: '역대 수집 120종',     metric: 'everKinds', target: 120, miningPct: 2 },
  { id: 'dex_150',     group: 'dex',  title: '컬렉션 마스터', cond: '역대 수집 150종',    metric: 'everKinds', target: 150, miningPct: 2.5 },
  { id: 'dex_180',     group: 'dex',  title: '전설의 수집가', cond: '역대 수집 180종',    metric: 'everKinds', target: 180, miningPct: 3 },
  { id: 'dex_200',     group: 'dex',  title: '도감 완전 정복', cond: '역대 수집 200종',   metric: 'everKinds', target: 200, miningPct: 3.5, statPct: 1 },

  /* ===== 💙 ★5 카드 (7단계 · 2026-12-29(3) +2단계) — 1차 프리즘 각성선 · 200종 상한 ===== */
  { id: 'star5_10',    group: 'star5', title: '별의 발아',   cond: '★5 카드 10종',       metric: 'star5',     target: 10, miningPct: 0.5 },
  { id: 'star5_25',    group: 'star5', title: '별의 새싹',   cond: '★5 카드 25종',       metric: 'star5',     target: 25, miningPct: 1 },
  { id: 'star5_50',    group: 'star5', title: '별의 온기',   cond: '★5 카드 50종',       metric: 'star5',     target: 50, miningPct: 1.5 },
  { id: 'star5_100',   group: 'star5', title: '별의 물결',   cond: '★5 카드 100종',      metric: 'star5',     target: 100, miningPct: 2 },
  { id: 'star5_150',   group: 'star5', title: '별의 항로',   cond: '★5 카드 150종',      metric: 'star5',     target: 150, miningPct: 2.5, statPct: 1 },
  { id: 'star5_180',   group: 'star5', title: '별의 대양',   cond: '★5 카드 180종',      metric: 'star5',     target: 180, miningPct: 3, statPct: 1 },
  { id: 'star5_200',   group: 'star5', title: '별의 찬란',   cond: '★5 카드 200종',      metric: 'star5',     target: 200, miningPct: 3.5, statPct: 1.5 },

  /* ===== 💜 ★10 카드 (7단계 · 2026-12-29(3) +2단계 · 200종 상한) ===== */
  { id: 'star10_10',   group: 'star10', title: '별의 씨앗',  cond: '★10 카드 10종',      metric: 'star10',    target: 10, miningPct: 1 },
  { id: 'star10_20',   group: 'star10', title: '별의 숲',    cond: '★10 카드 20종',      metric: 'star10',    target: 20, miningPct: 1.5 },
  { id: 'star10_40',   group: 'star10', title: '별의 정원',  cond: '★10 카드 40종',      metric: 'star10',    target: 40, miningPct: 2 },
  { id: 'star10_80',   group: 'star10', title: '별의 왕국',  cond: '★10 카드 80종',      metric: 'star10',    target: 80, miningPct: 2.5 },
  { id: 'star10_120',  group: 'star10', title: '별의 세계',  cond: '★10 카드 120종',     metric: 'star10',    target: 120, miningPct: 3, statPct: 1 },
  { id: 'star10_160',  group: 'star10', title: '별의 제국',  cond: '★10 카드 160종',     metric: 'star10',    target: 160, miningPct: 3.5, statPct: 1 },
  { id: 'star10_200',  group: 'star10', title: '별의 광휘',  cond: '★10 카드 200종',     metric: 'star10',    target: 200, miningPct: 4, statPct: 1.5 },

  /* ===== 💛 ★20 카드 (7단계 · 2026-12-29(3) +2단계 · 200종 상한) ===== */
  { id: 'star20_1',    group: 'star20', title: '초월의 시작', cond: '★20 카드 1종',       metric: 'star20',    target: 1, miningPct: 1.5 },
  { id: 'star20_5',    group: 'star20', title: '초월의 군주', cond: '★20 카드 5종',       metric: 'star20',    target: 5, miningPct: 2 },
  { id: 'star20_15',   group: 'star20', title: '초월의 성좌', cond: '★20 카드 15종',      metric: 'star20',    target: 15, miningPct: 2.5 },
  { id: 'star20_30',   group: 'star20', title: '초월의 신화', cond: '★20 카드 30종',      metric: 'star20',    target: 30, miningPct: 3 },
  { id: 'star20_60',   group: 'star20', title: '초월의 종말', cond: '★20 카드 60종',      metric: 'star20',    target: 60, miningPct: 3.5, statPct: 1 },
  { id: 'star20_100',  group: 'star20', title: '초월의 영광', cond: '★20 카드 100종',     metric: 'star20',    target: 100, miningPct: 4, statPct: 1 },
  { id: 'star20_150',  group: 'star20', title: '초월의 완성', cond: '★20 카드 150종',     metric: 'star20',    target: 150, miningPct: 4.5, statPct: 1.5 },

  /* ===== 💖 ★30 카드 (6단계 · 2026-12-29(3) +2단계 · 200종 상한) — 4차 프리즘 각성선. id 는 저장값 호환을 위해 star50_* 그대로 ===== */
  { id: 'star50_1',    group: 'star50', title: '별의 정점',  cond: '★30 카드 1종',       metric: 'star30',    target: 1, miningPct: 2.5 },
  { id: 'star50_5',    group: 'star50', title: '별의 은하',  cond: '★30 카드 5종',       metric: 'star30',    target: 5, miningPct: 3 },
  { id: 'star50_15',   group: 'star50', title: '별의 대폭발', cond: '★30 카드 15종',     metric: 'star30',    target: 15, miningPct: 3.5 },
  { id: 'star50_30',   group: 'star50', title: '별의 종언',  cond: '★30 카드 30종',      metric: 'star30',    target: 30, miningPct: 4.5, statPct: 1 },
  { id: 'star50_60',   group: 'star50', title: '별의 초신성', cond: '★30 카드 60종',     metric: 'star30',    target: 60, miningPct: 5, statPct: 1 },
  { id: 'star50_100',  group: 'star50', title: '별의 종착점', cond: '★30 카드 100종',    metric: 'star30',    target: 100, miningPct: 5.5, statPct: 1.5 },

  /* ===== 🏟️ 스테이지 정복 (13단계) ===== */
  { id: 'stage_5',     group: 'stage', title: '관문 돌파',  cond: 'STAGE 5 클리어',      metric: 'stages',    target: 5, statPct: 0.5 },
  { id: 'stage_10',    group: 'stage', title: '아레나 정복', cond: 'STAGE 10 클리어',    metric: 'stages',    target: 10, statPct: 0.5 },
  { id: 'stage_15',    group: 'stage', title: '심연 진입',  cond: 'STAGE 15 클리어',     metric: 'stages',    target: 15, statPct: 1 },
  { id: 'stage_20',    group: 'stage', title: '전장의 패자', cond: 'STAGE 20 클리어',   metric: 'stages',    target: 20, statPct: 1 },
  { id: 'stage_25',    group: 'stage', title: '심연의 정복자', cond: 'STAGE 25 클리어',  metric: 'stages',    target: 25, statPct: 1.5 },
  { id: 'stage_30',    group: 'stage', title: '영역의 지배자', cond: 'STAGE 30 클리어',    metric: 'stages',    target: 30, statPct: 1.5 },
  { id: 'stage_40',    group: 'stage', title: '무한의 지배자', cond: 'STAGE 40 클리어',  metric: 'stages',    target: 40, statPct: 2 },
  { id: 'stage_50',    group: 'stage', title: '끝없는 정복', cond: 'STAGE 50 클리어',    metric: 'stages',    target: 50, statPct: 2.5 },
  { id: 'stage_60',    group: 'stage', title: '종말의 문턱', cond: 'STAGE 60 클리어',    metric: 'stages',    target: 60, statPct: 3 },
  { id: 'stage_75',    group: 'stage', title: '심판자',      cond: 'STAGE 75 클리어',     metric: 'stages',    target: 75, statPct: 3.5 },
  { id: 'stage_85',    group: 'stage', title: '차원의 개척자', cond: 'STAGE 85 클리어',   metric: 'stages',    target: 85, miningPct: 0.5, statPct: 4 },
  { id: 'stage_90',    group: 'stage', title: '세계의 지배자', cond: 'STAGE 90 클리어',   metric: 'stages',    target: 90, miningPct: 0.5, statPct: 4.5 },
  { id: 'stage_100',   group: 'stage', title: '최종 지배자', cond: 'STAGE 100 클리어',   metric: 'stages',    target: 100, miningPct: 5, statPct: 5 },

  /* ===== 💎 최고 티어 (4단계) ===== */
  { id: 'tier_7',      group: 'tier',  title: '다이아몬드 손', cond: '7티어 카드 획득',  metric: 'tier',      target: 7, statPct: 0.5 },
  { id: 'tier_8',      group: 'tier',  title: '마스터의 증표', cond: '8티어 카드 획득',  metric: 'tier',      target: 8, statPct: 1 },
  { id: 'tier_9',      group: 'tier',  title: '그랜드의 왕좌', cond: '9티어 카드 획득',  metric: 'tier',      target: 9, statPct: 1.5 },
  { id: 'tier_10',     group: 'tier',  title: '챌린저의 왕관', cond: '10티어 카드 획득', metric: 'tier',      target: 10, statPct: 2, miningPct: 1 },

  /* ===== 🏺 유물 수집 (7단계 · 30종 확장 · 2026-12-13 +2단계) ===== */
  { id: 'relic_3',     group: 'relic', title: '유물 애호가', cond: '유물 3종 해금',      metric: 'relicKinds', target: 3, statPct: 0.5 },
  { id: 'relic_6',     group: 'relic', title: '유물 연구가', cond: '유물 6종 해금',      metric: 'relicKinds', target: 6, statPct: 1 },
  { id: 'relic_10',    group: 'relic', title: '유물의 주인', cond: '유물 10종 해금', metric: 'relicKinds', target: 10, statPct: 1.5 },
  { id: 'relic_15',    group: 'relic', title: '유물 수집의 달인', cond: '유물 15종 해금', metric: 'relicKinds', target: 15, statPct: 2 },
  { id: 'relic_20',    group: 'relic', title: '유물 도감 완성', cond: '유물 20종 해금', metric: 'relicKinds', target: 20, statPct: 2.5 },
  { id: 'relic_25',    group: 'relic', title: '유물 대가', cond: '유물 25종 해금', metric: 'relicKinds', target: 25, statPct: 3 },
  { id: 'relic_30',    group: 'relic', title: '만물의 수집가', cond: '유물 30종 해금', metric: 'relicKinds', target: 30, statPct: 3.5, miningPct: 1 },

  /* ===== 💫 환생 (7단계 · 2026-12-16 +2단계) ===== */
  { id: 'prestige_1',  group: 'prestige', title: '첫 환생',   cond: '환생 1회',  metric: 'prestiges', target: 1, miningPct: 1, statPct: 1 },
  { id: 'prestige_3',  group: 'prestige', title: '환생의 길', cond: '환생 3회',  metric: 'prestiges', target: 3, miningPct: 2, statPct: 2 },
  { id: 'prestige_5',  group: 'prestige', title: '환생의 달인', cond: '환생 5회', metric: 'prestiges', target: 5, miningPct: 3, statPct: 3 },
  { id: 'prestige_10', group: 'prestige', title: '윤회자',    cond: '환생 10회', metric: 'prestiges', target: 10, miningPct: 4, statPct: 4 },
  { id: 'prestige_20', group: 'prestige', title: '영겁의 순환', cond: '환생 20회', metric: 'prestiges', target: 20, miningPct: 5, statPct: 5 },
  { id: 'prestige_30', group: 'prestige', title: '윤회의 신', cond: '환생 30회', metric: 'prestiges', target: 30, miningPct: 6, statPct: 6 },
  { id: 'prestige_50', group: 'prestige', title: '무한의 윤회', cond: '환생 50회', metric: 'prestiges', target: 50, miningPct: 7, statPct: 7 },

  /* ===== 🎲 슬롯 스핀 (8단계 · 2026-12-29(3) +2단계) ===== */
  { id: 'slot_50',     group: 'slot_spin', title: '첫 손맛',    cond: '슬롯 50회',          metric: 'slotSpins', target: 50, miningPct: 0.5 },
  { id: 'slot_200',    group: 'slot_spin', title: '슬롯 단골',  cond: '슬롯 200회',         metric: 'slotSpins', target: 200, miningPct: 0.5 },
  { id: 'slot_500',    group: 'slot_spin', title: '슬롯 애호가', cond: '슬롯 500회',        metric: 'slotSpins', target: 500, miningPct: 1 },
  { id: 'slot_1500',   group: 'slot_spin', title: '슬롯 중독',  cond: '슬롯 1,500회',       metric: 'slotSpins', target: 1500, miningPct: 1.5 },
  { id: 'slot_5000',   group: 'slot_spin', title: '슬롯의 신',  cond: '슬롯 5,000회',       metric: 'slotSpins', target: 5000, miningPct: 2 },
  { id: 'slot_10000',  group: 'slot_spin', title: '슬롯 종결자', cond: '슬롯 10,000회',     metric: 'slotSpins', target: 10000, miningPct: 2.5, statPct: 1 },
  { id: 'slot_25000',  group: 'slot_spin', title: '슬롯 전설',  cond: '슬롯 25,000회',     metric: 'slotSpins', target: 25000, miningPct: 3, statPct: 1 },
  { id: 'slot_50000',  group: 'slot_spin', title: '슬롯 만신',  cond: '슬롯 50,000회',     metric: 'slotSpins', target: 50000, miningPct: 3.5, statPct: 1.5 },

  /* ===== 💰 슬롯 3개 일치 (10단계 · 2026-12-16 +4단계 · id 는 저장값 호환을 위해 jackpot_* 그대로) ===== */
  { id: 'jackpot_1',   group: 'slot_jackpot', title: '첫 3개 일치',   cond: '3개 일치 1회',        metric: 'slotJackpots', target: 1, miningPct: 0.5 },
  { id: 'jackpot_5',   group: 'slot_jackpot', title: '3개 일치 손',   cond: '3개 일치 5회',        metric: 'slotJackpots', target: 5, miningPct: 1 },
  { id: 'jackpot_15',  group: 'slot_jackpot', title: '3개 일치 사냥꾼', cond: '3개 일치 15회',     metric: 'slotJackpots', target: 15, miningPct: 1.5 },
  { id: 'jackpot_30',  group: 'slot_jackpot', title: '3개 일치 수집가', cond: '3개 일치 30회',     metric: 'slotJackpots', target: 30, miningPct: 2 },
  { id: 'jackpot_60',  group: 'slot_jackpot', title: '3개 일치의 화신', cond: '3개 일치 60회',     metric: 'slotJackpots', target: 60, miningPct: 2.5 },
  { id: 'jackpot_100', group: 'slot_jackpot', title: '3개 일치 신화', cond: '3개 일치 100회',      metric: 'slotJackpots', target: 100, miningPct: 3 },
  { id: 'jackpot_250', group: 'slot_jackpot', title: '3개 일치 폭풍', cond: '3개 일치 250회', metric: 'slotJackpots', target: 250, miningPct: 3.5 },
  { id: 'jackpot_500', group: 'slot_jackpot', title: '3개 일치 황제', cond: '3개 일치 500회', metric: 'slotJackpots', target: 500, miningPct: 4 },
  { id: 'jackpot_1000', group: 'slot_jackpot', title: '3개 일치 전설', cond: '3개 일치 1,000회', metric: 'slotJackpots', target: 1000, miningPct: 4.5 },
  { id: 'jackpot_2500', group: 'slot_jackpot', title: '3개 일치 종결자', cond: '3개 일치 2,500회', metric: 'slotJackpots', target: 2500, miningPct: 5, statPct: 1 },

  /* ===== ⚔️ 전투 승리 (8단계 · 2026-12-29(3) +2단계) ===== */
  { id: 'wins_10',     group: 'wins', title: '첫 승리',     cond: '전투 승리 10회',     metric: 'wins',      target: 10, statPct: 0.5 },
  { id: 'wins_50',     group: 'wins', title: '승리의 맛',   cond: '전투 승리 50회',     metric: 'wins',      target: 50, statPct: 1 },
  { id: 'wins_150',    group: 'wins', title: '백전노장',    cond: '전투 승리 150회',    metric: 'wins',      target: 150, statPct: 1.5 },
  { id: 'wins_500',    group: 'wins', title: '아레나 지배자', cond: '전투 승리 500회',  metric: 'wins',      target: 500, statPct: 2 },
  { id: 'wins_1500',   group: 'wins', title: '무패의 전설', cond: '전투 승리 1,500회',  metric: 'wins',      target: 1500, statPct: 2.5 },
  { id: 'wins_5000',   group: 'wins', title: '전투의 화신', cond: '전투 승리 5,000회',  metric: 'wins',      target: 5000, statPct: 3, miningPct: 1 },
  { id: 'wins_10000',  group: 'wins', title: '불패의 투신', cond: '전투 승리 10,000회', metric: 'wins',      target: 10000, statPct: 3.5, miningPct: 1 },
  { id: 'wins_20000',  group: 'wins', title: '전장의 신화', cond: '전투 승리 20,000회', metric: 'wins',      target: 20000, statPct: 4, miningPct: 1.5 },

  /* ===== 🔮 유물 레벨 합 (14단계 · 30종×Lv.50 = 1,500 체제 · 2026-12-16 +4단계) ===== */
  { id: 'rlvsum_5',    group: 'relic_lv_sum', title: '유물 육성',  cond: '유물 레벨 합 5',   metric: 'relicLvSum', target: 5, statPct: 0.5 },
  { id: 'rlvsum_15',   group: 'relic_lv_sum', title: '유물 성장',  cond: '유물 레벨 합 15',  metric: 'relicLvSum', target: 15, statPct: 1 },
  { id: 'rlvsum_30',   group: 'relic_lv_sum', title: '유물 단련',  cond: '유물 레벨 합 30',  metric: 'relicLvSum', target: 30, statPct: 1.5 },
  { id: 'rlvsum_50',   group: 'relic_lv_sum', title: '유물 레벨 대가', cond: '유물 레벨 합 50',  metric: 'relicLvSum', target: 50, statPct: 2 },
  { id: 'rlvsum_80',   group: 'relic_lv_sum', title: '유물의 정점', cond: '유물 레벨 합 80', metric: 'relicLvSum', target: 80, statPct: 2.5 },
  { id: 'rlvsum_120',  group: 'relic_lv_sum', title: '유물 초월',  cond: '유물 레벨 합 120', metric: 'relicLvSum', target: 120, statPct: 3 },
  { id: 'rlvsum_180',  group: 'relic_lv_sum', title: '유물 성좌',  cond: '유물 레벨 합 180', metric: 'relicLvSum', target: 180, statPct: 3.5 },
  { id: 'rlvsum_260',  group: 'relic_lv_sum', title: '유물 군주',  cond: '유물 레벨 합 260', metric: 'relicLvSum', target: 260, statPct: 4 },
  { id: 'rlvsum_360',  group: 'relic_lv_sum', title: '유물 신화',  cond: '유물 레벨 합 360', metric: 'relicLvSum', target: 360, statPct: 4.5 },
  { id: 'rlvsum_500',  group: 'relic_lv_sum', title: '유물 우주',  cond: '유물 레벨 합 500', metric: 'relicLvSum', target: 500, statPct: 5 },
  { id: 'rlvsum_800',  group: 'relic_lv_sum', title: '유물 초극',  cond: '유물 레벨 합 800',   metric: 'relicLvSum', target: 800,  statPct: 5.5 },
  { id: 'rlvsum_1000', group: 'relic_lv_sum', title: '유물 신역',  cond: '유물 레벨 합 1,000', metric: 'relicLvSum', target: 1000, statPct: 6 },
  { id: 'rlvsum_1200', group: 'relic_lv_sum', title: '유물 영겁',  cond: '유물 레벨 합 1,200', metric: 'relicLvSum', target: 1200, statPct: 6.5 },
  { id: 'rlvsum_1500', group: 'relic_lv_sum', title: '유물 만렙',  cond: '유물 레벨 합 1,500', metric: 'relicLvSum', target: 1500, statPct: 7, miningPct: 1 },

  /* ===== 🏵️ 최고 유물 레벨 (9단계 · 전설 Lv.10 = 누적 Lv.50 체제 · 2026-12-13 +4단계) ===== */
  { id: 'rlvmax_3',    group: 'relic_max_lv', title: '한 자루의 힘', cond: '유물 Lv.3 달성',  metric: 'relicMaxLv', target: 3, statPct: 1 },
  { id: 'rlvmax_5',    group: 'relic_max_lv', title: '빛나는 유물', cond: '유물 Lv.5 달성',   metric: 'relicMaxLv', target: 5, statPct: 1.5 },
  { id: 'rlvmax_8',    group: 'relic_max_lv', title: '깊어진 힘',   cond: '유물 Lv.8 달성',   metric: 'relicMaxLv', target: 8, statPct: 2 },
  { id: 'rlvmax_10',   group: 'relic_max_lv', title: '영원한 유물', cond: '유물 Lv.10 달성',  metric: 'relicMaxLv', target: 10, statPct: 2.5 },
  { id: 'rlvmax_15',   group: 'relic_max_lv', title: '유물의 신',   cond: '유물 누적 Lv.15 (승급 포함)', metric: 'relicMaxLv', target: 15, statPct: 3 },
  { id: 'rlvmax_20',   group: 'relic_max_lv', title: '각성한 유물', cond: '유물 누적 Lv.20 (승급 포함)', metric: 'relicMaxLv', target: 20, statPct: 3.5 },
  { id: 'rlvmax_30',   group: 'relic_max_lv', title: '전설의 서막', cond: '유물 누적 Lv.30 (승급 포함)', metric: 'relicMaxLv', target: 30, statPct: 4 },
  { id: 'rlvmax_40',   group: 'relic_max_lv', title: '신격의 유물', cond: '유물 누적 Lv.40 (승급 포함)', metric: 'relicMaxLv', target: 40, statPct: 4.5 },
  { id: 'rlvmax_50',   group: 'relic_max_lv', title: '완전체 유물', cond: '유물 누적 Lv.50 (전설 만렙)', metric: 'relicMaxLv', target: 50, statPct: 5, miningPct: 1 },

  /* ===== 🍗 치킨 채굴 보너스 (13단계 · 2026-12-16 +4단계 · 2026-12-29(3) +4단계) ===== */
  { id: 'boost_5',     group: 'boost_lv', title: '치킨 맛',     cond: '채굴 보너스 Lv.5',    metric: 'boostLv',   target: 5, miningPct: 0.5 },
  { id: 'boost_10',    group: 'boost_lv', title: '치킨 애호가', cond: '채굴 보너스 Lv.10',   metric: 'boostLv',   target: 10, miningPct: 1 },
  { id: 'boost_20',    group: 'boost_lv', title: '치킨 대식가', cond: '채굴 보너스 Lv.20',   metric: 'boostLv',   target: 20, miningPct: 1.5 },
  { id: 'boost_35',    group: 'boost_lv', title: '치킨 제왕',   cond: '채굴 보너스 Lv.35',   metric: 'boostLv',   target: 35, miningPct: 2 },
  { id: 'boost_50',    group: 'boost_lv', title: '치킨 신화',   cond: '채굴 보너스 Lv.50',   metric: 'boostLv',   target: 50, miningPct: 2.5 },
  { id: 'boost_75',    group: 'boost_lv', title: '치킨 명가',   cond: '채굴 보너스 Lv.75',   metric: 'boostLv',   target: 75,  miningPct: 3 },
  { id: 'boost_100',   group: 'boost_lv', title: '치킨 성지',   cond: '채굴 보너스 Lv.100',  metric: 'boostLv',   target: 100, miningPct: 3.5 },
  { id: 'boost_150',   group: 'boost_lv', title: '치킨 제국',   cond: '채굴 보너스 Lv.150',  metric: 'boostLv',   target: 150, miningPct: 4 },
  { id: 'boost_200',   group: 'boost_lv', title: '치킨 종결자', cond: '채굴 보너스 Lv.200',  metric: 'boostLv',   target: 200, miningPct: 4.5, statPct: 1 },
  { id: 'boost_250',   group: 'boost_lv', title: '치킨 전설',   cond: '채굴 보너스 Lv.250',  metric: 'boostLv',   target: 250, miningPct: 5, statPct: 1 },
  { id: 'boost_300',   group: 'boost_lv', title: '치킨 신격',   cond: '채굴 보너스 Lv.300',  metric: 'boostLv',   target: 300, miningPct: 5.5, statPct: 1 },
  { id: 'boost_400',   group: 'boost_lv', title: '치킨 초월',   cond: '채굴 보너스 Lv.400',  metric: 'boostLv',   target: 400, miningPct: 6, statPct: 1 },
  { id: 'boost_500',   group: 'boost_lv', title: '치킨 만신',   cond: '채굴 보너스 Lv.500',  metric: 'boostLv',   target: 500, miningPct: 6.5, statPct: 1.5 },

  /* ===== ✨ 보유 별 총합 (7단계 · 2026-12-29(3) +1단계 · 200종×★30 = 6,000 상한) ===== */
  { id: 'stars_50',    group: 'total_stars', title: '별의 시작',   cond: '보유 ★ 총합 50',   metric: 'totalStars', target: 50, miningPct: 0.5 },
  { id: 'stars_200',   group: 'total_stars', title: '별의 무리',   cond: '보유 ★ 총합 200',  metric: 'totalStars', target: 200, miningPct: 1 },
  { id: 'stars_500',   group: 'total_stars', title: '별의 바다',   cond: '보유 ★ 총합 500',  metric: 'totalStars', target: 500, miningPct: 1.5 },
  { id: 'stars_1000',  group: 'total_stars', title: '별의 성운',   cond: '보유 ★ 총합 1,000', metric: 'totalStars', target: 1000, miningPct: 2 },
  { id: 'stars_2500',  group: 'total_stars', title: '별의 은하수', cond: '보유 ★ 총합 2,500', metric: 'totalStars', target: 2500, miningPct: 2.5 },
  { id: 'stars_5000',  group: 'total_stars', title: '별의 우주',   cond: '보유 ★ 총합 5,000', metric: 'totalStars', target: 5000, miningPct: 3, statPct: 1 },
  { id: 'stars_6000',  group: 'total_stars', title: '별의 대우주', cond: '보유 ★ 총합 6,000', metric: 'totalStars', target: 6000, miningPct: 3.5, statPct: 1.5 },

  /* ===== 🍔 초당 채굴량 (10단계 · 2026-12-16 +5단계 · 2026-12-28(4): 역대 최고 기록 peakGps 기준 — 환생 후에도 진행도 유지) ===== */
  { id: 'gps_500',     group: 'gps', title: '채굴 입문',   cond: '초당 🍔 500',       metric: 'peakGps',       target: 500, miningPct: 1 },
  { id: 'gps_2500',    group: 'gps', title: '채굴 기계',   cond: '초당 🍔 2,500',     metric: 'peakGps',       target: 2500, miningPct: 1.5 },
  { id: 'gps_10000',   group: 'gps', title: '채굴 공장',   cond: '초당 🍔 10,000',    metric: 'peakGps',       target: 10000, miningPct: 2.5 },
  { id: 'gps_50000',   group: 'gps', title: '채굴 제국',   cond: '초당 🍔 50,000',    metric: 'peakGps',       target: 50000, miningPct: 3.5 },
  { id: 'gps_250000',  group: 'gps', title: '채굴 행성',   cond: '초당 🍔 250,000',   metric: 'peakGps',       target: 250000, miningPct: 4.5 },
  { id: 'gps_1000000',   group: 'gps', title: '채굴 성계', cond: '초당 🍔 1,000,000',   metric: 'peakGps', target: 1000000,   miningPct: 5.5 },
  { id: 'gps_5000000',   group: 'gps', title: '채굴 성단', cond: '초당 🍔 5,000,000',   metric: 'peakGps', target: 5000000,   miningPct: 6.5 },
  { id: 'gps_25000000',  group: 'gps', title: '채굴 은하', cond: '초당 🍔 25,000,000',  metric: 'peakGps', target: 25000000,  miningPct: 7.5 },
  { id: 'gps_100000000', group: 'gps', title: '채굴 우주', cond: '초당 🍔 100,000,000', metric: 'peakGps', target: 100000000, miningPct: 8.5 },
  { id: 'gps_500000000', group: 'gps', title: '채굴 차원', cond: '초당 🍔 500,000,000', metric: 'peakGps', target: 500000000, miningPct: 9.5, statPct: 1 },

  /* ===== 🏵️ 아티팩트 (7단계 · 숨겨진 업적 — 아티팩트 해금 전에는 목록·합계·보상 계산에 나타나지 않음)
     2026-12-29(3) +3단계: 뽑기 20·30·50회. 표시 순서 = 1 → 5 → 10 → 20 → 30 → 50 → 최상급 획득(art_top_tier, 별도 1종) ===== */
  { id: 'art_pull_1',   group: 'artifact', title: '고대의 문',     cond: '아티팩트 1회 뽑기',     metric: 'artifactPulls',    target: 1, miningPct: 0.5, statPct: 0.5, hidden: true },
  { id: 'art_pull_5',   group: 'artifact', title: '끝없는 탐구',   cond: '아티팩트 5회 뽑기',     metric: 'artifactPulls',    target: 5, miningPct: 1, statPct: 1, hidden: true },
  { id: 'art_pull_10',  group: 'artifact', title: '장인의 집념',   cond: '아티팩트 10회 뽑기',    metric: 'artifactPulls',    target: 10, miningPct: 1.5, statPct: 1.5, hidden: true },
  { id: 'art_pull_20',  group: 'artifact', title: '유적 탐험가',   cond: '아티팩트 20회 뽑기',    metric: 'artifactPulls',    target: 20, miningPct: 2, statPct: 2, hidden: true },
  { id: 'art_pull_30',  group: 'artifact', title: '고대 수집가',   cond: '아티팩트 30회 뽑기',    metric: 'artifactPulls',    target: 30, miningPct: 2.5, statPct: 2.5, hidden: true },
  { id: 'art_pull_50',  group: 'artifact', title: '신화의 탐구자', cond: '아티팩트 50회 뽑기',    metric: 'artifactPulls',    target: 50, miningPct: 3, statPct: 3, hidden: true },
  { id: 'art_top_tier', group: 'artifact', title: '신화의 한 조각', cond: '최상급 아티팩트 획득', metric: 'artifactBestTier', target: 5, miningPct: 2, statPct: 2, hidden: true }
];

const ACH_BY_ID = {};
for (const a of ACHIEVEMENTS) ACH_BY_ID[a.id] = a;

/* 계열별 단계 묶음 — 배열 순서가 곧 단계 순서 */
const ACH_CHAIN_ORDER = [];
const ACH_CHAIN_STEPS = {};
for (const a of ACHIEVEMENTS) {
  if (!ACH_CHAIN_STEPS[a.group]) {
    ACH_CHAIN_STEPS[a.group] = [];
    ACH_CHAIN_ORDER.push(a.group);
  }
  ACH_CHAIN_STEPS[a.group].push(a);
}
for (const g of ACH_CHAIN_ORDER) {
  const steps = ACH_CHAIN_STEPS[g];
  for (let i = 0; i < steps.length; i++) {
    steps[i].step = i + 1;
    steps[i].steps = steps.length;
  }
}
/* 화면·통계에 보이는 업적 총 개수는 숨김 업적을 제외한 achTotalSteps() (engine.js) 를 쓴다. */

/* ================= 🎵 BGM 목록 — 20곡 (기존 12곡 + 신규 8곡) ================= */

const BGM_DEFAULT_TRACK = 'arcade-default';
const BGM_GROUPS = [
  { key: 'arcade',    label: '아케이드' },
  { key: 'lofi',      label: '로파이' },
  { key: 'synthwave', label: '신스웨이브' },
  { key: 'chill',     label: '칠·재즈' }
];
const BGM_TRACKS = [
  { id: 'arcade-default',   file: 'bgm.mp3',                     emoji: '🎮', name: '코인 러시',     group: 'arcade' },
  { id: 'arcade-battle',    file: 'bgm-arcade-battle.mp3',       emoji: '⚡', name: '네온 스파크',   group: 'arcade' },
  { id: 'arcade-adventure', file: 'bgm-arcade-dispatch.mp3',     emoji: '🚀', name: '픽셀 항해',     group: 'arcade' },
  { id: 'arcade-lobby',     file: 'bgm-arcade-collection.mp3',   emoji: '🌌', name: '스타 라운지',   group: 'arcade' },
  { id: 'arcade-reward',    file: 'bgm-arcade-achievements.mp3', emoji: '🌟', name: '골든 데이',     group: 'arcade' },
  { id: 'arcade-dash',      file: 'bgm-arcade-dash.mp3',         emoji: '🔥', name: '레트로 대시',   group: 'arcade' },
  { id: 'lofi-rose',        file: 'bgm-lofi-gacha.mp3',          emoji: '🎹', name: '미드나잇 로즈', group: 'lofi' },
  { id: 'lofi-chill',       file: 'bgm-lofi-battle.mp3',         emoji: '🌊', name: '딥 웨이브',     group: 'lofi' },
  { id: 'lofi-dream',       file: 'bgm-lofi-dispatch.mp3',       emoji: '☁️', name: '구름 산책',     group: 'lofi' },
  { id: 'lofi-jazz',        file: 'bgm-lofi-collection.mp3',     emoji: '☕', name: '새벽 카페',     group: 'lofi' },
  { id: 'lofi-bell',        file: 'bgm-lofi-achievements.mp3',   emoji: '🕯️', name: '작은 별빛',     group: 'lofi' },
  { id: 'lofi-rain',        file: 'bgm-lofi-rain.mp3',           emoji: '🌧️', name: '비 오는 밤',     group: 'lofi' },
  { id: 'synth-drive',      file: 'bgm-synth-drive.mp3',         emoji: '🌆', name: '네온 드라이브', group: 'synthwave' },
  { id: 'synth-horizon',    file: 'bgm-synth-horizon.mp3',       emoji: '🌅', name: '미드나잇 호라이즌', group: 'synthwave' },
  { id: 'synth-pulse',      file: 'bgm-synth-pulse.mp3',         emoji: '💜', name: '사이버 펄스',   group: 'synthwave' },
  { id: 'synth-arcade',     file: 'bgm-synth-arcade.mp3',        emoji: '🕹️', name: '선셋 아케이드', group: 'synthwave' },
  { id: 'chill-bossa',      file: 'bgm-chill-bossa.mp3',         emoji: '🍸', name: '선셋 보사',     group: 'chill' },
  { id: 'chill-musicbox',   file: 'bgm-chill-musicbox.mp3',      emoji: '🧸', name: '별빛 오르골',   group: 'chill' },
  { id: 'chill-piano',      file: 'bgm-chill-piano.mp3',         emoji: '🍂', name: '오후의 피아노', group: 'chill' },
  { id: 'chill-forest',     file: 'bgm-chill-forest.mp3',        emoji: '🌿', name: '초록 바람',     group: 'chill' }
];
/* 헤더·툴팁용 한 줄 이름표 */
BGM_TRACKS.forEach(function (t) { t.label = t.emoji + ' ' + t.name; });
const BGM_TRACK_BY_ID = {};
BGM_TRACKS.forEach(function (t) { BGM_TRACK_BY_ID[t.id] = t; });

/* ================= 🎰 미니 슬롯 — 기호 · 배당 · 배팅 ================= */

const SLOT_SYMBOLS = [
  { id: 'drink',  icon: '🥤', weight: 49 },
  { id: 'fry',    icon: '🍟', weight: 29 },
  { id: 'burger', icon: '🍔', weight: 16 },
  { id: 'chick',  icon: '🍗', weight: 11 },
  { id: 'gem',    icon: '💎', weight: 8 },
  { id: 'seven',  icon: '7️⃣', weight: 4 }
];
const SLOT_BY_ID = {};
for (const s of SLOT_SYMBOLS) SLOT_BY_ID[s.id] = s;

/* 3개 일치 배당(×배팅금) · 치킨 보너스 — 2026-12-28(4) 조정:
   상점 잭팟률 Lv.0 · 아티팩트 없음 기준 이론 환수율(RTP) 100.16%
   (3개 일치 33.49% + 2개 일치 ×1.25 = 66.67%) · Lv.10(+0.5%p)이면 약 101.97% — 투자할수록 100%를 넘는다 */
const SLOT_TRIPLE = { seven: 40, gem: 20, chick: 12, burger: 8, fry: 5, drink: 3 };
const SLOT_TRIPLE_CHICKEN = { seven: 3, chick: 1 };
const SLOT_PAIR_MULT = 1.25;

/* 배팅 3단계 — 초당 채굴량(gps)에 맞춰 자동 스케일링
   2026-12-22 조정: 소액 gps×5 (5초분, 최소 100) / 기본 gps×15 (15초분, 최소 500) / 하이롤 gps×60 (60초분, 최소 2,000) */
const SLOT_BETS = [
  { key: 'low',   label: '소액',   min: 100,  gps: 5 },
  { key: 'basic', label: '기본',   min: 500,  gps: 15 },
  { key: 'high',  label: '하이롤', min: 2000, gps: 60 }
];

/* ================= ⚔️ 적 카드 풀 ================= */

const ENEMY_ADJ = [
  '배고픈', '졸린', '수상한', '야근하는', '춤추는', '화난', '느긋한', '번개 같은',
  '고장 난', '쪼그만', '거대한', '시끄러운', '수줍은', '끈질긴', '행운의', '잠자는',
  '폭주하는', '얼어붙은', '불타는', '반짝이는', '투명한', '심심한', '예민한', '엉뚱한',
  '까칠한', '재빠른', '욕심쟁이', '방구석', '길 잃은', '당당한', '느린', '기운찬',
  /* 2026-12-23 확장: +68 = 총 100개 (80종 적과 8,000조합) · 앞 22개는 12-23 교체 */
  '설레는', '두근대는', '웃음 참는', '하품하는', '기지개 켜는', '고개 젓는', '끄덕이는', '손 흔드는',
  '발 동동', '투덜대는', '으쓱대는', '우쭐한', '떨고 있는', '몰래 웃는', '눈 감은', '뒤돌아본',
  '웅크린', '기웃대는', '두리번대는', '흐뭇한', '흥얼대는', '시무룩한', '눈치 보는', '폼 잡는',
  '해탈한', '삐진', '들뜬', '멍 때리는', '호들갑 떠는', '쿨한 척', '새침한', '뻔뻔한',
  '진지한', '능청스러운', '급발진', '긍정왕', '억울한', '외로운', '호기심 많은', '다급한',
  '반품된', '중고', '한정판', '가성비', '풀업글', '저전력', '무소음', '정체불명의',
  '전설의', '은둔형', '떠돌이', '심야의', '새벽 감성', '안개 속의', '빛바랜', '찐득한',
  '폭신한', '바삭한', '시원한', '따끈한', '갈라진', '접힌', '말랑한', '단단한',
  '어설픈', '철벽', '자유로운', '배달 중'
];
const ENEMY_POOL = [
  ['고블린', '👺'], ['오크', '👹'], ['해골', '💀'], ['유령', '👻'], ['외계인', '👾'], ['로봇', '🤖'],
  ['드래곤', '🐉'], ['티라노', '🦖'], ['문어', '🐙'], ['오징어', '🦑'], ['꽃게', '🦀'], ['랍스터', '🦞'],
  ['복어', '🐡'], ['상어', '🦈'], ['고래', '🐳'], ['악어', '🐊'], ['고릴라', '🦍'], ['호랑이', '🐯'],
  ['사자', '🦁'], ['늑대', '🐺'], ['여우', '🦊'], ['너구리', '🦝'], ['곰', '🐻'], ['판다', '🐼'],
  ['개구리', '🐸'], ['수탉', '🐔'], ['펭귄', '🐧'], ['부엉이', '🦉'], ['박쥐', '🦇'], ['소나무', '🌲'],
  ['히비스커스', '🌺'], ['꿀벌', '🐝'], ['달팽이', '🐌'], ['선인장', '🌵'], ['버섯', '🍄'], ['호박', '🎃'],
  ['눈사람', '☃️'], ['표범', '🐆'], ['마법 빗자루', '🧹'], ['관짝', '⚰️'], ['묘비', '🪦'], ['감자튀김', '🍟'],
  /* 2026-12-23 확장: +38종 = 총 80종 (내 카드 200종과 이모지 중복 0) */
  ['하마', '🦛'], ['코뿔소', '🦏'], ['얼룩말', '🦓'], ['기린', '🦒'], ['나무늘보', '🦥'], ['수달', '🦦'],
  ['고슴도치', '🦔'], ['플라밍고', '🦩'], ['백조', '🦢'], ['물개', '🦭'], ['돌고래', '🐬'], ['뱀', '🐍'],
  ['초식 공룡', '🦕'], ['유니콘', '🦄'], ['달걀프라이', '🍳'], ['타코', '🌮'], ['도넛', '🍩'], ['라면', '🍜'],
  ['초밥', '🍣'], ['만두', '🥟'], ['버블티', '🧋'], ['포춘쿠키', '🥠'], ['해바라기', '🌻'], ['통나무', '🪵'],
  ['나비', '🦋'], ['튤립', '🌷'], ['벚꽃', '🌸'], ['소화기', '🧯'], ['알람시계', '⏰'], ['조이스틱', '🕹️'],
  ['연꽃', '🪷'], ['곰 인형', '🧸'], ['미러볼', '🪩'], ['택배 상자', '📦'], ['야자수', '🌴'], ['킥보드', '🛴'],
  ['트랙터', '🚜'], ['헬리콥터', '🚁']
];
