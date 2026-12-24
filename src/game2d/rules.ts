import type {
  ArenaId,
  ArenaSpec,
  ClassSpec,
  CoverCrate,
  Difficulty,
  ExplosiveBarrel,
  FighterClass,
  FighterId,
  FighterState,
  LaptopKind,
  MimicSkillEntry,
  MimicSkillId,
  Platform,
  TacticalPerk,
} from './types.ts';

export const LAPTOP_ORDER: LaptopKind[] = ['macbook', 'gaming', 'thinkpad', 'gram', 'chromebook'];

export const LAPTOP_LABEL_KO: Record<LaptopKind, string> = {
  macbook: '맥북 프로',
  gaming: 'RGB 게이밍',
  thinkpad: '씽크패드',
  gram: '화이트 그램',
  chromebook: '크롬북',
};

export function pickNextLaptopKind(current?: LaptopKind): LaptopKind {
  const pool = current ? LAPTOP_ORDER.filter((k) => k !== current) : LAPTOP_ORDER;
  return pool[Math.floor(Math.random() * pool.length)];
}

export const WORLD_W = 1600;
export const WORLD_H = 900;
export const GROUND_Y = 770;
export const GRAVITY = 1820;
export const FIGHTER_RADIUS = 20;
export const BASE_FIGHTER_HEIGHT = 84; // ~160cm baseline; MJ = 1.15x (~180cm)

export const CLASS_ORDER: FighterClass[] = ['sean', 'andy', 'mj', 'ian', 'jun'];

export const MIMIC_SKILLS: MimicSkillEntry[] = [
  { id: 'sean_q', sourceCls: 'sean', nameKo: '노트북 빙빙', color: '#38bdf8' },
  { id: 'sean_e', sourceCls: 'sean', nameKo: '노트북 투척', color: '#60a5fa' },
  { id: 'andy_q', sourceCls: 'andy', nameKo: '신발끈 묶기', color: '#22c55e' },
  { id: 'andy_e', sourceCls: 'andy', nameKo: '지랄 폭주', color: '#84cc16' },
  { id: 'mj_q', sourceCls: 'mj', nameKo: '뇌진탕 찍기', color: '#d97706' },
  { id: 'mj_e', sourceCls: 'mj', nameKo: '잡아던지기', color: '#b45309' },
  { id: 'jun_q', sourceCls: 'jun', nameKo: '4족 보행', color: '#a855f7' },
  { id: 'jun_e', sourceCls: 'jun', nameKo: '골프공 샷', color: '#f59e0b' },
];

export function pickNextMimicSkill(
  excludeId?: MimicSkillId,
  opponentCls?: FighterClass,
): MimicSkillEntry {
  // Strictly copy ONLY the active opponent's skills when opponent is not Ian
  if (opponentCls && opponentCls !== 'ian') {
    const oppSkills = MIMIC_SKILLS.filter((m) => m.sourceCls === opponentCls);
    if (oppSkills.length > 0) {
      const other = oppSkills.filter((m) => m.id !== excludeId);
      const list = other.length > 0 ? other : oppSkills;
      return list[Math.floor(Math.random() * list.length)];
    }
  }
  const pool = MIMIC_SKILLS.filter((m) => m.id !== excludeId);
  return pool[Math.floor(Math.random() * pool.length)];
}

export const CLASS_SPECS: Record<FighterClass, ClassSpec> = {
  sean: {
    id: 'sean',
    slot: 1,
    nameKo: '작션',
    displayName: '작션',
    heightScale: 1.0,
    roleTagKo: '컴덕 · 노트북 파괴왕',
    weaponNameKo: '게이밍 노트북',
    outfitKo: '하늘색 집업 + 베이지 티',
    roleKo: '코드가 안 돌아가면 노트북으로 친구 머리를 두드림. 부서지면 가방에서 또 다른 브랜드 노트북이 무한히 나옴(부자 아님, 중고장터 마니아).',
    passiveNameKo: '중고장터 무한 리필',
    passiveDescKo: '5번 때리면 파손 · 재장전마다 맥북/게이밍/씽크패드/그램/크롬북이 랜덤 출현!',
    skills: [
      {
        id: 'laptop_spin',
        keyHint: 'Q',
        nameKo: '노트북 빙빙 돌리기',
        descKo: 'AS센터 직원 기절각! 양손으로 노트북을 쥐고 360° 선풍기처럼 갈아버림',
        cooldown: 9.5,
        duration: 2.2,
        color: '#38bdf8',
      },
      {
        id: 'laptop_throw',
        keyHint: 'E',
        nameKo: '노트북 투척',
        descKo: '던져 터뜨리고 둔화 부여 후 쿨하게 새 모델 개봉!',
        cooldown: 3.0,
        duration: 3.0,
        color: '#60a5fa',
      },
    ],
    maxHp: 118,
    moveSpeed: 340,
    jumpSpeed: 960,
    meleeDamage: 17,
    meleeRange: 98,
    meleeCooldown: 0.37,
    meleeWindup: 0.11,
    knockback: 225,
    chargeable: false,
    accentColor: '#38bdf8',
  },
  andy: {
    id: 'andy',
    slot: 2,
    nameKo: '앤디',
    displayName: '앤디',
    heightScale: 1.0,
    roleTagKo: '삼선 슬리퍼 · 체면 파괴범',
    weaponNameKo: '삼선 슬리퍼',
    outfitKo: '초록색 맨투맨 + 회색 바지 + 삼선 슬리퍼',
    roleKo: '선생님 안 볼 때 친구 신발끈부터 노리는 전설의 악동. 화나면 이성을 잃고 팔다리를 풍차처럼 돌리며 날뜀.',
    passiveNameKo: '찰싹 슬리퍼 스냅',
    passiveDescKo: '국민 삼선 슬리퍼의 찰진 손맛으로 미친 듯이 뺨(?)을 때림',
    skills: [
      {
        id: 'tie_laces',
        keyHint: 'Q',
        nameKo: '신발끈 묶기',
        descKo: '멀리 있으면 냅다 돌진해 신발끈을 묶어버림! 뒤뚱뒤뚱 + 전 능력 하락',
        cooldown: 11.5,
        duration: 3.6,
        color: '#22c55e',
      },
      {
        id: 'tantrum',
        keyHint: 'E',
        nameKo: '지랄 (폭주)',
        descKo: '진짜 개지랄 시작! 4초간 미친 듯이 팔다리 휘저으며 공속·이속 폭증',
        cooldown: 10.5,
        duration: 4.0,
        color: '#84cc16',
      },
    ],
    maxHp: 112,
    moveSpeed: 350,
    jumpSpeed: 965,
    meleeDamage: 11,
    meleeRange: 88,
    meleeCooldown: 0.27,
    meleeWindup: 0.05,
    knockback: 155,
    chargeable: false,
    accentColor: '#22c55e',
  },
  mj: {
    id: 'mj',
    slot: 3,
    nameKo: 'MJ',
    displayName: 'MJ',
    heightScale: 1.15, // ~180cm tall vs 160cm others
    roleTagKo: '180cm 거인 · 발목 사냥꾼',
    weaponNameKo: '180cm 맨주먹',
    outfitKo: '갈색 집업 후드티 + 검은 바지',
    roleKo: '혼자 성장판이 열려있는 180cm 거인. 걷는 건 조금 느리지만 걸리면 손목·발목 잡혀서 창밖으로 던져짐.',
    passiveNameKo: '위에서 내려다보기',
    passiveDescKo: '다른 애들보다 머리 하나가 더 커서 체력도 사거리도 듬직함',
    skills: [
      {
        id: 'concussion_stomp',
        keyHint: 'Q',
        nameKo: '뇌진탕 만들기',
        descKo: '발을 걸어 넘어뜨린 뒤 높이 점프해 밟아버림! 4.5초간 멍해짐(반토막)',
        cooldown: 13.0,
        duration: 4.5,
        color: '#d97706',
      },
      {
        id: 'grab_throw',
        keyHint: 'E',
        nameKo: '잡아던지기',
        descKo: '상대 손목·발목을 확 낚아채서 한 바퀴 빙 돌려 패대기!',
        cooldown: 8.5,
        duration: 0.4,
        color: '#b45309',
      },
    ],
    maxHp: 136,
    moveSpeed: 239,
    jumpSpeed: 945,
    meleeDamage: 17,
    meleeRange: 106,
    meleeCooldown: 0.4,
    meleeWindup: 0.11,
    knockback: 265,
    chargeable: false,
    accentColor: '#d97706',
  },
  ian: {
    id: 'ian',
    slot: 4,
    nameKo: '이안',
    displayName: '이안',
    heightScale: 1.0,
    roleTagKo: '젓가락 스나이퍼 · 기습 죽빵',
    weaponNameKo: '나무 젓가락',
    outfitKo: '파란색 티셔츠 + 안경 + 검은 바지',
    roleKo: '평소엔 급식실 젓가락만 던지며 얌전한 척하다가, 친구 기술 훔쳐 쓰고 기습으로 턱에 죽빵 꽂는 숨은 깡패.',
    passiveNameKo: '급식실 젓가락 (20발)',
    passiveDescKo: '20개 재장전 · 피해 6',
    skills: [
      {
        id: 'ai_mimic',
        keyHint: 'Q',
        nameKo: 'AI (상대 스킬 복제)',
        descKo: '',
        cooldown: 8.0,
        duration: 0.3,
        color: '#3b82f6',
      },
      {
        id: 'jukppang',
        keyHint: 'E',
        nameKo: '죽빵',
        descKo: '',
        cooldown: 6.5,
        duration: 0.5,
        color: '#ef4444',
      },
    ],
    maxHp: 116,
    moveSpeed: 348,
    jumpSpeed: 965,
    meleeDamage: 6,
    meleeRange: 340,
    meleeCooldown: 0.32,
    meleeWindup: 0.04,
    knockback: 105,
    chargeable: false,
    rangedBasic: true,
    accentColor: '#3b82f6',
  },
  jun: {
    id: 'jun',
    slot: 5,
    nameKo: '준',
    displayName: '준',
    heightScale: 1.0,
    roleTagKo: '골프채 차징 · 야생 4족보행',
    weaponNameKo: '골프채 드라이버',
    outfitKo: '검은 자켓 + 남색 티 + 선글라스',
    roleKo: '선글라스 끼고 폼 잡다가 갑자기 네 발로 바닥을 기어 다니는 미스터리 야수파. 풀스윙 맞으면 집 가고 싶어짐.',
    passiveNameKo: '나이스샷 차징',
    passiveDescKo: '꾹 눌러 0.55초 만에 풀스윙 장전! 맞으면 최대 38 피해로 날아감',
    skills: [
      {
        id: 'quadruped',
        keyHint: 'Q',
        nameKo: '4족 보행',
        descKo: '체면 따윈 버렸다! 네 발로 질주해 이속 +42% · 점프력 +22%',
        cooldown: 6.0,
        duration: 6.5,
        color: '#a855f7',
      },
      {
        id: 'golf_shot',
        keyHint: 'E',
        nameKo: '골프공 샷 (3발)',
        descKo: '공 3발 보유 · E 꾹 눌러 차징 후 매운맛 드라이버 샷 발사!',
        cooldown: 0.4,
        duration: 0.3,
        color: '#f59e0b',
      },
    ],
    maxHp: 118,
    moveSpeed: 335,
    jumpSpeed: 955,
    meleeDamage: 17,
    meleeRange: 102,
    meleeCooldown: 0.44,
    meleeWindup: 0.11,
    knockback: 245,
    chargeable: true,
    accentColor: '#64748b',
  },
};

export const TACTICAL_PERKS: TacticalPerk[] = [
  {
    id: 'extra_cushion',
    nameKo: '매점 두꺼운 패딩',
    descKo: '최대 체력 +20 및 라운드 시작 보호막 +25 부여',
    tagKo: '체력 · 생존',
  },
  {
    id: 'energy_drink',
    nameKo: '핫식스 쿨다운 캔',
    descKo: 'Q / E 모든 스킬 재사용 대기시간 -22% 단축',
    tagKo: '스킬 회전',
  },
  {
    id: 'heavy_swing',
    nameKo: '교실 물리학 스윙',
    descKo: '모든 기본 공격 및 스킬 피해량 +15% 증가',
    tagKo: '공격 강화',
  },
  {
    id: 'gym_shoes',
    nameKo: '체육시간 에어 운동화',
    descKo: '기본 이동속도 +14% 상승 및 구르기 쿨타임 단축',
    tagKo: '기동력',
  },
];

// Ordered logically by school floor: 1F Classroom -> 2F Courtyard -> 3F Rooftop
export const ARENA_ORDER: ArenaId[] = ['wms_hall', 'wms_courtyard', 'wms_rooftop'];

export const ARENAS: Record<ArenaId, ArenaSpec> = {
  wms_hall: {
    id: 'wms_hall',
    nameKo: '1층 교실',
    descKo: '햇살 잘 드는 원목 마루 교실',
    gimmickKo: '칠판 앞 아늑한 실내 난투',
    backdropImage: '/maps/1f_classroom.jpg',
    skyTop: '#fef9ef',
    skyBottom: '#efe2c6',
    ridgeFar: '#d9c6a5',
    ridgeNear: '#c7b08a',
    groundColor: '#a46c3e',
    groundTop: '#d29c64',
    p1Spawn: { x: 220, y: GROUND_Y },
    p2Spawn: { x: 1380, y: GROUND_Y },
    p3Spawn: { x: 640, y: 545 },
    platforms: [
      { id: 'floor', x: 0, y: GROUND_Y, w: WORLD_W, h: WORLD_H - GROUND_Y, oneWay: false, material: 'wood_deck' },
      { id: 'hall_l', x: 110, y: 605, w: 320, h: 20, oneWay: true, material: 'wood_deck' },
      { id: 'hall_r', x: 1170, y: 605, w: 320, h: 20, oneWay: true, material: 'wood_deck' },
      { id: 'hall_mid', x: 520, y: 545, w: 560, h: 22, oneWay: true, material: 'wood_deck' },
      { id: 'hall_top_l', x: 250, y: 425, w: 220, h: 18, oneWay: true, material: 'white_concrete' },
      { id: 'hall_top_r', x: 1130, y: 425, w: 220, h: 18, oneWay: true, material: 'white_concrete' },
    ],
    crates: [
      { id: 'hc1', x: 480, y: GROUND_Y - 54, w: 54, h: 54, hp: 80, maxHp: 80, kind: 'desk' },
      { id: 'hc2', x: 1064, y: GROUND_Y - 54, w: 54, h: 54, hp: 80, maxHp: 80, kind: 'desk' },
      { id: 'hc3', x: 774, y: 545 - 48, w: 52, h: 48, hp: 70, maxHp: 70, kind: 'desk' },
    ],
    barrels: [
      { id: 'hb1', x: 640, y: GROUND_Y - 50, w: 32, h: 50, hp: 32, maxHp: 32 },
      { id: 'hb2', x: 928, y: GROUND_Y - 50, w: 32, h: 50, hp: 32, maxHp: 32 },
    ],
    captureZone: { x: 660, y: 545 - 110, w: 280, h: 110, labelKo: '칠판 앞 명당' },
    pickupSpots: [
      { x: 800, y: GROUND_Y, kind: 'medkit' },
      { x: 360, y: 425, kind: 'shield' },
      { x: 1240, y: 425, kind: 'cooldown' },
    ],
  },
  wms_courtyard: {
    id: 'wms_courtyard',
    nameKo: '2층 중정',
    descKo: '인조잔디와 파란 야외 계단 마당',
    gimmickKo: '맑은 하늘 야외 그늘막 난투',
    backdropImage: '/maps/2f_courtyard.jpg',
    skyTop: '#2563eb',
    skyBottom: '#bae6fd',
    ridgeFar: '#60a5fa',
    ridgeNear: '#3b82f6',
    groundColor: '#166534',
    groundTop: '#22c55e',
    p1Spawn: { x: 240, y: GROUND_Y },
    p2Spawn: { x: 1360, y: GROUND_Y },
    p3Spawn: { x: 640, y: 545 },
    platforms: [
      { id: 'floor', x: 0, y: GROUND_Y, w: WORLD_W, h: WORLD_H - GROUND_Y, oneWay: false, material: 'turf' },
      { id: 'glass_roof_l', x: 90, y: 590, w: 390, h: 24, oneWay: true, material: 'glass_frame' },
      { id: 'mid_deck', x: 560, y: 545, w: 480, h: 22, oneWay: true, material: 'white_concrete' },
      { id: 'top_sail', x: 670, y: 375, w: 260, h: 18, oneWay: true, material: 'blue_steel' },
      { id: 'stairs_2f', x: 1120, y: 615, w: 220, h: 20, oneWay: true, material: 'blue_steel' },
      { id: 'stairs_3f', x: 1260, y: 455, w: 240, h: 20, oneWay: true, material: 'blue_steel' },
    ],
    crates: [
      { id: 'wc1', x: 420, y: GROUND_Y - 54, w: 54, h: 54, hp: 75, maxHp: 75, kind: 'desk' },
      { id: 'wc2', x: 772, y: GROUND_Y - 60, w: 56, h: 60, hp: 95, maxHp: 95, kind: 'locker' },
      { id: 'wc3', x: 1124, y: GROUND_Y - 54, w: 54, h: 54, hp: 75, maxHp: 75, kind: 'desk' },
      { id: 'wc4', x: 775, y: 545 - 48, w: 50, h: 48, hp: 70, maxHp: 70, kind: 'soda_crate' },
    ],
    barrels: [
      { id: 'wb1', x: 530, y: GROUND_Y - 50, w: 32, h: 50, hp: 32, maxHp: 32 },
      { id: 'wb2', x: 1035, y: GROUND_Y - 50, w: 32, h: 50, hp: 32, maxHp: 32 },
    ],
    captureZone: { x: 660, y: 545 - 110, w: 280, h: 110, labelKo: '중정 그늘막' },
    pickupSpots: [
      { x: 800, y: 375, kind: 'medkit' },
      { x: 285, y: 590, kind: 'cooldown' },
      { x: 1380, y: 455, kind: 'shield' },
    ],
  },
  wms_rooftop: {
    id: 'wms_rooftop',
    nameKo: '3층 루프탑',
    descKo: '노을과 전구가 빛나는 옥상 테라스',
    gimmickKo: '노을빛 옥상 파고라 결전',
    backdropImage: '/maps/3f_rooftop.jpg',
    skyTop: '#312e81',
    skyBottom: '#fb923c',
    ridgeFar: '#6d28d9',
    ridgeNear: '#4c1d95',
    groundColor: '#5c3d28',
    groundTop: '#b47c4e',
    p1Spawn: { x: 230, y: GROUND_Y },
    p2Spawn: { x: 1370, y: GROUND_Y },
    p3Spawn: { x: 640, y: 545 },
    platforms: [
      { id: 'floor', x: 0, y: GROUND_Y, w: WORLD_W, h: WORLD_H - GROUND_Y, oneWay: false, material: 'wood_deck' },
      { id: 'pergola_l', x: 140, y: 600, w: 280, h: 20, oneWay: true, material: 'wood_deck' },
      { id: 'pergola_r', x: 1180, y: 600, w: 280, h: 20, oneWay: true, material: 'wood_deck' },
      { id: 'pergola_mid', x: 540, y: 545, w: 520, h: 22, oneWay: true, material: 'white_concrete' },
      { id: 'pergola_top', x: 650, y: 380, w: 300, h: 18, oneWay: true, material: 'wood_deck' },
    ],
    crates: [
      { id: 'rc1', x: 460, y: GROUND_Y - 56, w: 56, h: 56, hp: 80, maxHp: 80, kind: 'soda_crate' },
      { id: 'rc2', x: 1084, y: GROUND_Y - 56, w: 56, h: 56, hp: 80, maxHp: 80, kind: 'soda_crate' },
      { id: 'rc3', x: 774, y: 545 - 50, w: 52, h: 50, hp: 75, maxHp: 75, kind: 'desk' },
    ],
    barrels: [
      { id: 'rb1', x: 620, y: GROUND_Y - 50, w: 32, h: 50, hp: 32, maxHp: 32 },
      { id: 'rb2', x: 948, y: GROUND_Y - 50, w: 32, h: 50, hp: 32, maxHp: 32 },
    ],
    captureZone: { x: 660, y: GROUND_Y - 110, w: 280, h: 110, labelKo: '루프탑 중앙' },
    pickupSpots: [
      { x: 800, y: 380, kind: 'medkit' },
      { x: 280, y: 600, kind: 'speed' },
      { x: 1320, y: 600, kind: 'cooldown' },
    ],
  },
};

export function createFighter(
  id: FighterId,
  cls: FighterClass,
  isBot: boolean,
  x: number,
  y: number,
  enemyCls?: FighterClass,
): FighterState {
  const spec = CLASS_SPECS[cls];
  const facing: 1 | -1 = id === 'p1' ? 1 : -1;
  const initialMimic = pickNextMimicSkill(undefined, enemyCls);
  return {
    id,
    isBot,
    cls,
    x,
    y,
    vx: 0,
    vy: 0,
    facing,
    aimAngle: facing === 1 ? 0 : Math.PI,
    hp: spec.maxHp,
    trailHp: spec.maxHp,
    maxHp: spec.maxHp,
    shield: 0,
    maxShield: 60,
    grounded: true,
    crouching: false,
    rolling: false,
    rollTimer: 0,
    rollCooldown: 0,
    rollDir: facing,
    dashTimer: 0,
    dashDir: facing,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    dropThroughTimer: 0,
    attackCooldown: 0,
    swingAnimTimer: 0,
    swingMaxTime: 0.25,
    windupTimer: 0,
    pendingSwingPower: 1,
    charging: false,
    chargeRatio: 0,
    skillCooldowns: [0, 0],
    skillDurations: [0, 0],
    seanSpinTimer: 0,
    seanLaptopHp: 5,
    seanLaptopMaxHp: 5,
    seanLaptopReloadTimer: 0,
    seanLaptopReloadMax: 1.4,
    seanLaptopKind: 'macbook',
    andyFrenzyTimer: 0,
    andyLacePhase: 'none',
    andyLaceTimer: 0,
    andyLaceHasHit: false,
    ianAiSkillId: initialMimic.id,
    ianAiMimicLabel: initialMimic.nameKo,
    ianMimicVisualTimer: 0,
    ianMimicVisualSkill: null,
    ianChopsticks: 20,
    ianChopstickMax: 20,
    ianReloadTimer: 0,
    ianPunchPhase: 'none',
    ianPunchTimer: 0,
    ianPunchHitDone: false,
    chokeLockTimer: 0,
    chokeTypeLabel: '',
    junQuadTimer: 0,
    junBalls: 3,
    junBallMax: 3,
    junBallRechargeTimer: 0,
    junECharging: false,
    junEChargeRatio: 0,
    mjStompPhase: 'none',
    mjStompTimer: 0,
    mjStompTargetX: x,
    mjGrabTimer: 0,
    mjGrabTargetId: null,
    mjGrabDir: facing,
    mjGrabbedById: null,
    knockedDownTimer: 0,
    slowedTimer: 0,
    lacesTiedTimer: 0,
    concussedTimer: 0,
    stunTimer: 0,
    speedBoostTimer: 0,
    invulnTimer: 0,
    injuries: { head: 0, torso: 0, legs: 0 },
    lastHurtZone: null,
    hitFlashTimer: 0,
    hitTilt: 0,
    walkPhase: 0,
    scaleX: 1,
    scaleY: 1,
    ko: false,
    koTimer: 0,
    koAngle: 0,
    prevAttackHeld: false,
    prevSkillEHeld: false,
    cooldownMult: 1,
    damageMult: 1,
    speedMult: 1,
    aiThinkTimer: 0,
    aiGoalX: x,
    aiWantJump: false,
    aiWantCrouch: false,
    aiWantRoll: false,
    aiAimError: 0,
    aiChargeHoldTimer: 0,
    aiWantSkill: [false, false],
  };
}

export function getFighterHeight(f: FighterState): number {
  const spec = CLASS_SPECS[f.cls];
  const baseH = BASE_FIGHTER_HEIGHT * spec.heightScale;
  if (f.knockedDownTimer > 0) return Math.round(baseH * 0.34);
  if (f.junQuadTimer > 0) return Math.round(baseH * 0.56);
  if (f.crouching || f.rolling) return Math.round(baseH * 0.64);
  return Math.round(baseH);
}

export function getFighterBodyBox(f: FighterState): {
  left: number;
  right: number;
  top: number;
  bottom: number;
  headCx: number;
  headCy: number;
  headR: number;
} {
  const h = getFighterHeight(f);
  const headR = f.cls === 'mj' ? 14 : 13;
  const top = f.y - h;
  return {
    left: f.x - FIGHTER_RADIUS,
    right: f.x + FIGHTER_RADIUS,
    top,
    bottom: f.y,
    headCx: f.junQuadTimer > 0 ? f.x + f.facing * 20 : f.x + f.facing * 2,
    headCy: f.junQuadTimer > 0 ? top + 16 : top + headR + 1,
    headR,
  };
}

export function computeMaxJumpHeight(cls: FighterClass): number {
  const v = CLASS_SPECS[cls].jumpSpeed;
  return (v * v) / (2 * GRAVITY);
}

export function computeEffectiveMoveSpeed(f: FighterState): number {
  const spec = CLASS_SPECS[f.cls];
  let speed = spec.moveSpeed * f.speedMult;
  if (f.crouching) speed *= 0.52;
  if (f.charging) speed *= 0.65;
  if (f.andyFrenzyTimer > 0) speed *= 1.36;
  if (f.junQuadTimer > 0) speed *= 1.42;
  if (f.speedBoostTimer > 0) speed *= 1.24;
  if (f.slowedTimer > 0) speed *= 0.55;
  if (f.lacesTiedTimer > 0) speed *= 0.68;
  if (f.concussedTimer > 0) speed *= 0.5;
  // Severe leg injury slightly slows footwork
  if (f.injuries.legs > 0.65) speed *= 0.9;
  return speed;
}

export function computeEffectiveAttackCooldown(f: FighterState): number {
  const spec = CLASS_SPECS[f.cls];
  let cd = spec.meleeCooldown;
  if (f.andyFrenzyTimer > 0) {
    cd /= 1.5;
  }
  if (f.lacesTiedTimer > 0) {
    cd /= 0.72;
  }
  if (f.concussedTimer > 0) {
    cd *= 2.0; // Half attack speed!
  }
  return cd;
}

export function computeEffectiveMeleeDamage(f: FighterState, chargeRatio: number): number {
  const spec = CLASS_SPECS[f.cls];
  let dmg = spec.meleeDamage * f.damageMult;
  if (f.cls === 'jun' && chargeRatio > 0) {
    dmg = Math.round((17 + chargeRatio * 21) * f.damageMult);
  }
  if (f.lacesTiedTimer > 0) {
    dmg = Math.round(dmg * 0.72);
  }
  return Math.max(1, Math.round(dmg));
}

export function computePositionalChokeType(
  attacker: FighterState,
  target: FighterState,
): {
  label: string;
  damage: number;
  knockVy: number;
  stunSec: number;
  slowSec: number;
} {
  if (!target.grounded) {
    return {
      label: '공중 플라잉 암바!',
      damage: 27,
      knockVy: 340,
      stunSec: 0.75,
      slowSec: 1.8,
    };
  }
  if (target.crouching || target.junQuadTimer > 0 || target.lacesTiedTimer > 0 || target.knockedDownTimer > 0) {
    return {
      label: '트라이앵글 조르기!',
      damage: 25,
      knockVy: -110,
      stunSec: 0.8,
      slowSec: 2.4,
    };
  }
  const behindTarget = attacker.facing === target.facing;
  if (behindTarget) {
    return {
      label: '백 리어 네이키드 초크!',
      damage: 26,
      knockVy: -150,
      stunSec: 0.9,
      slowSec: 1.8,
    };
  }
  return {
    label: '스탠딩 길로틴 초크!',
    damage: 22,
    knockVy: -130,
    stunSec: 0.75,
    slowSec: 1.5,
  };
}

export function computeIncomingDamage(
  rawDamage: number,
  target: FighterState,
): { hpDamage: number; shieldBlocked: number } {
  const dmg = Math.max(0, Math.round(rawDamage));
  const shieldBlocked = Math.min(target.shield, dmg);
  target.shield = Math.max(0, target.shield - shieldBlocked);
  const hpDamage = Math.max(0, dmg - shieldBlocked);
  return { hpDamage, shieldBlocked };
}

export function resolveMeleeHitbox(
  attacker: FighterState,
  target: FighterState,
  extraRange = 0,
): boolean {
  if (target.ko || target.rolling || target.dashTimer > 0 || target.invulnTimer > 0) return false;
  const spec = CLASS_SPECS[attacker.cls];
  const baseRange = spec.rangedBasic ? 94 : spec.meleeRange;
  const reach = baseRange + extraRange;
  const dx = target.x - attacker.x;
  const dy = (target.y - getFighterHeight(target) * 0.5) - (attacker.y - getFighterHeight(attacker) * 0.5);
  const inFront = Math.sign(dx || attacker.facing) === attacker.facing || Math.abs(dx) < 36;
  return inFront && Math.abs(dx) <= reach && Math.abs(dy) <= 88;
}

export function segmentIntersectsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const checks: Array<[number, number]> = [
    [-dx, x1 - rx],
    [dx, rx + rw - x1],
    [-dy, y1 - ry],
    [dy, ry + rh - y1],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-6) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

export function resolveProjectileHit(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  target: FighterState,
  crates: CoverCrate[],
  barrels: ExplosiveBarrel[],
): { type: 'none' | 'fighter' | 'crate' | 'barrel'; id?: string } {
  for (const br of barrels) {
    if (br.exploded) continue;
    if (segmentIntersectsRect(x1, y1, x2, y2, br.x, br.y, br.w, br.h)) {
      return { type: 'barrel', id: br.id };
    }
  }
  for (const cr of crates) {
    if (cr.destroyed) continue;
    if (segmentIntersectsRect(x1, y1, x2, y2, cr.x, cr.y, cr.w, cr.h)) {
      return { type: 'crate', id: cr.id };
    }
  }
  if (!target.ko && !target.rolling && target.dashTimer <= 0 && target.invulnTimer <= 0) {
    const box = getFighterBodyBox(target);
    if (
      segmentIntersectsRect(
        x1,
        y1,
        x2,
        y2,
        box.left - 4,
        box.top,
        box.right - box.left + 8,
        box.bottom - box.top,
      )
    ) {
      return { type: 'fighter' };
    }
  }
  return { type: 'none' };
}

export function resolvePlatformLanding(
  f: FighterState,
  prevY: number,
  platforms: Platform[],
): boolean {
  if (f.vy < 0) return false;
  for (const p of platforms) {
    if (p.oneWay && f.dropThroughTimer > 0) continue;
    const withinX = f.x + FIGHTER_RADIUS * 0.75 > p.x && f.x - FIGHTER_RADIUS * 0.75 < p.x + p.w;
    if (!withinX) continue;
    if (prevY <= p.y + 4 && f.y >= p.y) {
      f.y = p.y;
      f.vy = 0;
      return true;
    }
  }
  return false;
}

export interface AiCommand {
  moveDir: -1 | 0 | 1;
  jump: boolean;
  crouch: boolean;
  roll: boolean;
  aimAngle: number;
  attackHeld: boolean;
  attackJustPressed: boolean;
  skills: [boolean, boolean];
  skillEHeld: boolean;
}

export function computeAiCommand(
  bot: FighterState,
  enemy: FighterState,
  difficulty: Difficulty,
  platforms: Platform[],
  dt: number,
): AiCommand {
  if (bot.ko || bot.stunTimer > 0 || bot.chokeLockTimer > 0 || bot.knockedDownTimer > 0) {
    return {
      moveDir: 0,
      jump: false,
      crouch: false,
      roll: false,
      aimAngle: bot.aimAngle,
      attackHeld: false,
      attackJustPressed: false,
      skills: [false, false],
      skillEHeld: false,
    };
  }

  const dx = enemy.x - bot.x;
  const dy = enemy.y - 40 - (bot.y - 45);
  const dist = Math.hypot(dx, dy);
  const idealAngle = Math.atan2(dy, dx);

  bot.aiThinkTimer -= dt;
  if (bot.aiThinkTimer <= 0) {
    bot.aiThinkTimer = difficulty === 'hard' ? 0.2 : difficulty === 'normal' ? 0.34 : 0.52;
    const errRange = difficulty === 'hard' ? 0.04 : difficulty === 'normal' ? 0.1 : 0.18;
    bot.aiAimError = (Math.random() - 0.5) * errRange;
    bot.aiWantSkill = [false, false];

    const isIanRanged = bot.cls === 'ian';
    const targetGap = isIanRanged ? 245 : bot.cls === 'sean' || bot.cls === 'jun' ? 88 : 74;
    if (isIanRanged) {
      if (Math.abs(dx) < 120) {
        bot.aiGoalX = bot.x - Math.sign(dx || 1) * 160;
      } else if (Math.abs(dx) > 360) {
        bot.aiGoalX = enemy.x - Math.sign(dx || 1) * targetGap;
      } else {
        bot.aiGoalX = bot.x + (Math.random() - 0.5) * 60;
      }
    } else if (Math.abs(dx) > targetGap) {
      bot.aiGoalX = enemy.x - Math.sign(dx || 1) * (targetGap * 0.75);
    } else {
      bot.aiGoalX = bot.x + (Math.random() - 0.5) * 40;
    }

    bot.aiWantCrouch = false;
    bot.aiWantJump =
      (enemy.y < bot.y - 80 ||
        platforms.some((p) => p.oneWay && Math.abs(p.y - (bot.y - 180)) < 55 && Math.abs(p.x + p.w * 0.5 - bot.x) < 120)) &&
      bot.grounded &&
      Math.random() < 0.55;
    bot.aiWantRoll =
      enemy.swingAnimTimer > 0 && Math.abs(dx) < 120 && bot.rollCooldown <= 0 && Math.random() < 0.45;

    if (bot.cls === 'sean') {
      if (bot.skillCooldowns[1] <= 0 && dist > 150 && Math.random() < 0.5) {
        bot.aiWantSkill[1] = true;
      } else if (bot.skillCooldowns[0] <= 0 && Math.abs(dx) < 140 && Math.random() < 0.45) {
        bot.aiWantSkill[0] = true;
      }
    } else if (bot.cls === 'andy') {
      if (bot.skillCooldowns[1] <= 0 && Math.random() < 0.4) {
        bot.aiWantSkill[1] = true;
      } else if (bot.skillCooldowns[0] <= 0 && Math.abs(dx) < 110 && Math.random() < 0.45) {
        bot.aiWantSkill[0] = true;
      }
    } else if (bot.cls === 'mj') {
      if (bot.skillCooldowns[0] <= 0 && Math.abs(dx) < 125 && Math.random() < 0.48) {
        bot.aiWantSkill[0] = true;
      } else if (bot.skillCooldowns[1] <= 0 && Math.abs(dx) < 110 && Math.random() < 0.45) {
        bot.aiWantSkill[1] = true;
      }
    } else if (bot.cls === 'ian') {
      if (bot.skillCooldowns[1] <= 0 && Math.abs(dx) < 120 && Math.random() < 0.45) {
        bot.aiWantSkill[1] = true; // E: Jukppang heavy haymaker!
      } else if (bot.skillCooldowns[0] <= 0 && Math.random() < 0.45) {
        bot.aiWantSkill[0] = true; // Q: AI mimicked friend skill
      }
    } else if (bot.cls === 'jun') {
      if (bot.skillCooldowns[1] <= 0 && dist > 170 && Math.random() < 0.48) {
        bot.aiWantSkill[1] = true;
      } else if (bot.skillCooldowns[0] <= 0 && bot.junQuadTimer <= 0 && dist > 230 && Math.random() < 0.55) {
        bot.aiWantSkill[0] = true;
      }
    }
  }

  let moveDir: -1 | 0 | 1 = 0;
  if (bot.aiGoalX > bot.x + 18) moveDir = 1;
  else if (bot.aiGoalX < bot.x - 18) moveDir = -1;

  let attackHeld = false;
  let attackJustPressed = false;
  const spec = CLASS_SPECS[bot.cls];
  const inAttackZone = spec.rangedBasic
    ? dist <= 620
    : Math.abs(dx) <= spec.meleeRange + 16 && Math.abs(dy) <= 90;

  if (!enemy.ko && inAttackZone) {
    if (bot.cls === 'jun') {
      if (bot.aiChargeHoldTimer <= 0 && bot.attackCooldown <= 0) {
        bot.aiChargeHoldTimer = difficulty === 'hard' ? 0.55 : 0.35;
        attackJustPressed = true;
        attackHeld = true;
      } else if (bot.aiChargeHoldTimer > 0) {
        bot.aiChargeHoldTimer -= dt;
        attackHeld = bot.aiChargeHoldTimer > 0;
      }
    } else if (bot.attackCooldown <= 0) {
      attackJustPressed = true;
      attackHeld = true;
    }
  }

  const jump = bot.aiWantJump;
  bot.aiWantJump = false;
  const roll = bot.aiWantRoll;
  bot.aiWantRoll = false;
  const skills: [boolean, boolean] = [...bot.aiWantSkill];
  bot.aiWantSkill = [false, false];

  return {
    moveDir,
    jump,
    crouch: bot.aiWantCrouch,
    roll,
    aimAngle: idealAngle + bot.aiAimError,
    attackHeld,
    attackJustPressed,
    skills,
    skillEHeld: skills[1],
  };
}

export function checkMatchWinner(
  p1Wins: number,
  p2Wins: number,
  roundsToWin: number,
  p3Wins = 0,
): FighterId | null {
  if (p1Wins >= roundsToWin) return 'p1';
  if (p2Wins >= roundsToWin) return 'p2';
  if (p3Wins >= roundsToWin) return 'p3';
  return null;
}
