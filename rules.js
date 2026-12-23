// 处理旅程、伙伴成长、召唤、合成和事件规则。由 tools/build.py 自动生成，请勿直接修改。
'use strict';

// core/shared.js
// 提供带种子的随机抽取、队伍特性判断和技能查询函数。
const SPEC = ["狗", "猫", "兔子", "狼", "狐狸", "猴子", "熊猫", "卡皮巴拉"],
  POOL = ["WP", "SF", "RS", "WF", "MH", "RM", "PH", "K"];
// 按每一项治疗倍率取整。低于 1% 时保留折算后的小数，避免小额持续治疗归零。
function healingPercent(percent, battle) {
  if (battle && !(battle.balanceVersion >= 8)) return percent;
  const reduced = percent * 9 / 10;
  return reduced < 1 ? +reduced.toFixed(10) : Math.floor(reduced + 1e-9);
}
// 战斗和说明共用基础比例。梦幻只强化主天赋，副天赋保留基础效果。
const RACIAL = [
  { name: "忠诚", rate: 0.2, desc: (n) => `为2格内生命比例最低的队友分担${n}%直接伤害` },
  { name: "灵巧", rate: 0.1, desc: (n) => `受到直接攻击时，闪避率增加${n}个百分点` },
  { name: "敏捷", rate: 0.16, desc: (n) => `攻速增加${n}%` },
  { name: "群猎", rate: 0.16, desc: (n) => `若上一次直接命中该敌人的是队友，且距今不到2秒，本次直接伤害提高${n}%` },
  { name: "聪慧", rate: 0.1, desc: (n) => `主动技能冷却缩短${n}%` },
  { name: "模仿", rate: 0.4, desc: (n) => `队友施放主动技能时，模仿首段效果，伤害和护盾强度为${n}%，治疗强度为${healingPercent(n)}%。冷却8秒` },
  { name: "厚实", rate: 0.12, desc: (n) => `受到的伤害降低${n}%` },
  { name: "情绪稳定", rate: 0.2, desc: (n) => `自己和3格内队友受到的异常状态持续时间缩短${n}%` },
];
const bonus = (p, s) =>
  p.s === s ? (p.q === 4 ? 1.5 : 1) : p.sub === s ? 1 : 0;
const racialRate = (p, s) => RACIAL[s].rate * bonus(p, s);
// 面板与战斗共用同一套 20 步/秒取整规则。攻速只改变下一次普攻的等待步数。
const attackTicks = (cd, rate = 0) =>
  Math.max(1, Math.round(cd * 20 / (1 + clamp(rate, -0.75, 1.5))));
const animalTalents = (p) =>
  p.sub != null && p.sub !== p.s ? [p.s, p.sub] : [p.s];
function racialEffect(s, p) {
  const trait = RACIAL[s];
  const rate = p ? racialRate(p, s) : trait.rate;
  return trait.desc(Math.round(rate * 100));
}
function racialText(s, p) {
  return RACIAL[s].name + " · " + racialEffect(s, p);
}
const Q = ["普通", "稀有", "史诗", "传奇", "梦幻"],
  PAY = [1, 2, 3, 5, 8],
  LEVEL = [1, 2, 3, 5, 10],
  IQ = ["普通", "稀有", "传奇", "梦幻"],
  PRICE = [4, 8, 15, 24],
  BAG_LIMIT = 8,
  BENCH_LIMIT = 4;
const LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];
const GROUPS = [[0], [1], [2], [3], [4], [5], [6], [0, 3], [2, 5], [4, 6]];
/** 深拷贝可序列化数据。参数：v（原值）。返回：独立副本。 */
const copy = (v) => JSON.parse(JSON.stringify(v)),
  /** 生成从零起的连续下标。参数：n（长度）。返回：下标数组。 */
  seq = (n) => Array.from({ length: n }, /* 提取序列下标。参数：_（占位值）、i（下标）。返回：i。 */ (_, i) => i),
  /** 限制数值范围。参数：x（原值）、a（下限）、b（上限）。返回：截断后的数值。 */
  clamp = (x, a, b) => Math.min(b, Math.max(a, x));
/** 优先读取转职路线。参数：p（伙伴）。返回：路线或基础职业编号。 */
const idOf = (p) => p.path || p.base,
  /** 查找当前职业配置。参数：p（伙伴）。返回：职业技能记录。 */
  skillOf = (p) => SK[idOf(p)],
  /** 职业只随本职路线和转职阶段变化，合成替换技能不改变属性。 */
  jobStats = (id, stage) => JOB_STATS[stage > 1 ? id + "-" + stage : id],
  profession = (p) => jobStats(idOf(p), tier(p)),
  range = (p) => profession(p).dist,
  /** 判断是否属于前排职业。参数：p（伙伴）。返回：是否前排。 */
  front = (p) => "WPF".includes(p.base[0]),
  /** 检查等级和转职状态。参数：p（伙伴）。返回：能否首次转职。 */
  canUp = (p) => p.lv >= 10 && !p.path;
/** 推进指定随机流。参数：o（随机状态）、key（流名）。返回：[0,1)内的随机数。 */
function rnd(o, key) {
  let a = (o[key] = (o[key] + 0x6d2b79f5) >>> 0);
  a = Math.imul(a ^ (a >>> 15), a | 1);
  a ^= a + Math.imul(a ^ (a >>> 7), a | 61);
  return ((a ^ (a >>> 14)) >>> 0) / 4294967296;
}
/** 按指定随机流取整。参数：g（旅程）、n（上限）、k（流名）。返回：从零到上限前一位的整数。 */
function randomInt(g, n, k = "draw") {
  return Math.floor(rnd(g.rng, k) * n);
}
/** 随机抽取一项。参数：g（旅程）、a（候选数组）、k（流名）。返回：选中元素。 */
function pick(g, a, k) {
  return a[randomInt(g, a.length, k)];
}
/** 打乱数组副本，保留原数组顺序。参数：g（旅程）、a（原数组）、k（流名）。返回：洗牌后的数组。 */
function shuffle(g, a, k) {
  a = [...a];
  for (let i = a.length - 1; i; i--) {
    let j = randomInt(g, i + 1, k);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
/** 按相对权重抽签。参数：g（旅程）、w（权重数组）、k（流名）。返回：选中项下标。 */
function weighted(g, w, k) {
  let v = rnd(g.rng, k) * w.reduce(/* 累加。参数：a、b。返回：权重总和。 */ (a, b) => a + b, 0);
  for (let i = 0; i < w.length; i++) if ((v -= w[i]) < 0) return i;
  return w.length - 1;
}
/** 查询已持有的道具。参数：g（旅程）、idx（道具编号）。返回：是否持有。 */
function flags(g, idx) {
  return g.items.includes(idx);
}
// Passive skills have independent IDs without adding phantom professions to the album.
for (const [id, skill] of Object.entries(SK)) {
  if (skill.passive)
    Object.defineProperty(SK, id + "p", { value: skill.passive });
}
// 小图标与战斗飘字共用技能分类，继承时仍看技能本身。双相剑锋物法各半，沿用魔剑士的魔法色。
const skillTypes = {
  W0: "physical", W1: "physical", W1p: "physical", W2: "support", W2p: "support", W3: "magic", W3p: "magic",
  P0: "support", P1: "support", P1p: "support", P2: "magic", P2p: "support", P3: "magic", P3p: "magic",
  S0: "physical", S1: "physical", S1p: "support", S2: "physical", S2p: "magic", S3: "physical", S3p: "support",
  F0: "physical", F1: "physical", F1p: "physical", F2: "physical", F2p: "support", F3: "magic", F3p: "support",
  R0: "physical", R1: "physical", R1p: "physical", R2: "physical", R2p: "physical", R3: "physical", R3p: "physical",
  M0: "magic", M1: "magic", M1p: "magic", M2: "magic", M2p: "support", M3: "magic", M3p: "support",
  H0: "support", H1: "support", H1p: "support", H2: "support", H2p: "support", H3: "support", H3p: "support",
  K0: "support", K1: "support", K1p: "support", K2: "support", K2p: "support",
};
/** 统计本职技能栏。参数：p（伙伴）。返回：未转职为1，否则为2。 */
function nativeCount(p) {
  return p.path ? 2 : 1;
}
/** 查找当前被动技能。参数：p（伙伴）。返回：被动编号，未转职为null。 */
const passiveId = (p) => (p.path ? p.passiveId || p.path + "p" : null);
/** 确定技能享受的转职阶段。参数：p（伙伴）、id（技能编号）。返回：本职阶段或默认1。 */
const skillTier = (p, id) =>
  p.path && id.slice(0, 2) === p.path ? tier(p) : 1;
// 贴身范围技按当前转职半径起手，远程技能的选敌射程和落点半径独立。
const skillRange = (id, stage = 1) => ["W1", "W2", "P2", "P3"].includes(id)
  ? SK[id].tuning[Math.max(0, stage - 1)].radius : SK[id].range;
/** 把被动插入技能栏顺序。参数：p（伙伴）。返回：完整技能列表。 */
function skillList(p) {
  return p.path
    ? [
        p.skills[0],
        { id: passiveId(p), lv: p.passiveLv || 1 },
        ...p.skills.slice(1),
      ]
    : p.skills;
}


// core/items.js
// 编号跟随存档，新增道具按品质并入商店、奇遇和图鉴，不依赖连续的编号区间。
const itemIds = Object.keys(ITEM).map(Number);
const itemPools = IQ.map((_, q) => itemIds.filter((id) => ITEM[id].q === q));
const itemSpeciesCount = id => id === 93 ? 2 : id === 113 ? 1 : 0;

// 只在胜利结算时生成候选。每件独立抽品质，同档排除已有和本次已抽到的道具。
function awardBossItem(g) {
  g.rng.bossGift ??= g.seed ^ 98423;
  const choices = [];
  for (let i = 0; i < 3; i++) {
    const q = 1 + weighted(g, [70, 25, 5], "bossGift");
    const pool = itemPools[q].filter(k => !flags(g, k) && !choices.includes(k));
    choices.push(pick(g, pool, "bossGift"));
  }
  g.last.bossChoices = choices;
}

function pendingBossItems(g) {
  if (g.phase !== "win") return null;
  if (g.last?.bossChoices) return g.last.bossChoices;
  // 旧版战报保留原先抽到的一件，自动入袋过的不再发放。
  const id = g.last?.bossItem;
  return id && !flags(g, id) ? [id] : null;
}

// 在临时行囊中验证整批赠礼。丢弃的新道具不触发获得效果，也不需要指定动物。
function resolveBossGifts(g, gifts, discard, targets = {}) {
  const choices = pendingBossItems(g);
  if (!choices || g.singleStage || g.reportOnly) return false;
  if (g.last.bossAll) {
    if (gifts.length !== 3 || !gifts.every((id, i) => id === choices[i])) return false;
  } else if (gifts.length !== 1 || !choices.includes(gifts[0])) return false;
  const pool = [...g.items, ...gifts];
  if (new Set(pool).size !== pool.length || discard.length !== Math.max(0, pool.length - BAG_LIMIT) ||
      new Set(discard).size !== discard.length || !discard.every(id => pool.includes(id))) return false;

  const draft = { items: g.items.slice(), tickets: g.tickets };
  const removed = discard.filter(id => flags(g, id));
  const log = [];
  for (const id of gifts) {
    if (discard.includes(id)) continue;
    const count = itemSpeciesCount(id), species = targets[id] || [];
    if (count && (species.length !== count || new Set(species).size !== count ||
        !species.every(s => seq(7).includes(s)))) return false;
    const replace = draft.items.length >= BAG_LIMIT ? removed.shift() : undefined;
    if (!acquire(draft, id, replace, species[0])) return false;
    if (id === 93) draft.room = species.slice();
    log.push(`第${g.clear}关 · 大首领赠礼「${ITEM[id].name}」` +
      (replace ? `，换下「${ITEM[replace].name}」` : ""));
  }
  Object.assign(g, draft);
  g.log.push(...log);
  delete g.last.bossChoices;
  delete g.last.bossItem;
  delete g.last.bossAll;
  return true;
}

// 旅程模拟仍按免费三选一结算。
function resolveBossItem(g, { id, replace, species = [], skip = false } = {}) {
  if (skip) id = pendingBossItems(g)?.[0];
  if (replace != null && !flags(g, replace)) return false;
  return resolveBossGifts(g, [id], skip ? [id] : replace == null ? [] : [replace], { [id]: species });
}

// 整备和战斗共用的常驻加成。百分数以百分点计，护甲、魔抗和射程用实际增量。
const baseItemBonuses = {
  1: { hp: 12, arm: 8 }, 2: { power: 10, drain: 10, hp: 10 }, 3: { rate: 12, walk: 18 },
  4: { arm: 14, recv: 15 }, 5: { hp: 8, mr: 12 },
  7: { hp: 13, crit: 8, arm: 6 }, 8: { power: 8, crit: 9, drain: 6 }, 9: { walk: 20, dodge: 4 },
  10: { arm: 9, mr: 9, dodge: 4 }, 11: { dodge: 5, hp: 9 },
  13: { hp: 10, walk: 16 }, 14: { power: 9, rate: 8 },
  16: { crit: 7, rate: 10 }, 17: { mr: 15, walk: 20 },
  19: { hp: 12, drain: 9 }, 20: { power: 7 }, 21: { power: 8, crit: 6 }, 23: { walk: 18 },
  25: { hp: 8, mr: 14 }, 26: { power: 8, recv: 8 }, 28: { arm: 12, crit: 7 },
  31: { hp: 12, arm: 9, mr: 9 }, 32: { power: 10, walk: 15, rate: 10 }, 33: { rate: 10 },
  34: { crit: 9, dodge: 4, power: 5 }, 35: { mr: 14, reach: 0.5, rate: 12, power: 7 },
  37: { hp: 11, recv: 14, rate: 10 }, 38: { power: 10, arm: 9 }, 39: { rate: 14, mr: 8 },
  41: { arm: 8, mr: 16, rate: 10 },
  43: { hp: 6, arm: 7 }, 44: { power: 6, drain: 4 }, 45: { walk: 15, rate: 9 },
  47: { mr: 10, recv: 8 },
  49: { hp: 8, dodge: 3 }, 50: { power: 4, crit: 3 }, 51: { rate: 8, reach: 0.4 },
  53: { arm: 10, mr: 8 },
  55: { hp: 4, recv: 5 }, 56: { power: 4, crit: 3 }, 57: { rate: 5, walk: 8 },
  58: { arm: 6, mr: 4 }, 59: { mr: 6 },
  61: { hp: 14, arm: 8, recv: 12 }, 64: { crit: 8, hp: 14, power: 12, dodge: 4, drain: 6 }, 65: { dodge: 6 }, 67: { rate: 9, power: 8, hp: 8 }, 70: { power: 10, drain: 7, hp: 5 },
  73: { mr: 12, power: 6 }, 76: { reach: 0.4, power: 14, rate: 14, hp: 12 }, 79: { recv: 18, power: 14, rate: 14, hp: 12 },
  82: { arm: 10, mr: 8, hp: 6 }, 83: { hp: 12, drain: 8 },
  85: { walk: 15, rate: 8, power: 5, hp: 5 }, 86: { rate: 24, reach: 0.6, power: 9 },
  88: { mr: 10, power: 9, hp: 10 }, 89: { power: 13, recv: 18, rate: 10 },
  92: { hp: 20 }, 93: { power: 8 }, 97: { hp: 10, arm: 6, mr: 6 },
  122: { power: 6, hp: 7 }, 123: { arm: 10, recv: 10 },
};

// 同次吸血或受疗加成合并之前，先按每件道具的倍率独立取整。
const itemBonuses = Object.fromEntries(Object.entries(baseItemBonuses).map(([id, stats]) => {
  const bonus = { ...stats };
  if (bonus.recv) bonus.recv = healingPercent(bonus.recv);
  if (bonus.drain) bonus.drain = healingPercent(bonus.drain);
  return [id, bonus];
}));

// 物种只认本体。双人徽章检查上阵名单，阵亡不撤销开战时已生效的组合。
function itemApplies(id, p, g, party) {
  if (id <= 42) return p.s === Math.floor((id - 1) / 6);
  if (id <= 48) return range(p) < 3;
  if (id <= 54) return range(p) >= 3;
  if (id <= 60) return true;
  if (id <= 90) {
    const group = GROUPS[Math.floor((id - 61) / 3)];
    return group.includes(p.s) && (![83, 86, 89].includes(id) ||
      group.every((s) => party.some((z) => z.s === s)));
  }
  switch (id) {
    case 92: return p.s === 7;
    case 93: return g.room?.includes(p.s);
    case 97: return regular(g).length === g.max;
    case 122: return ["H0", "K0"].includes(p.base);
    case 123: return ["W0", "P0"].includes(p.base);
    default: return false;
  }
}

// 预览和实战使用相同的计数与上限，常规位不含卡皮巴拉。
function ensembleBonus(g) {
  const count = new Set(regular(g).map((z) => z.s)).size;
  return { count, bonus: Math.min(9, count * 1.5) };
}

function itemStats(p, g) {
  const party = field(g);
  const mods = { hp: 0, power: 0, arm: 0, mr: 0, crit: 0, rate: 0, walk: 0,
    reach: 0, recv: 0, drain: 0, dodge: 0 };
  for (const id of g.items) {
    const bonus = itemBonuses[id];
    if (bonus && itemApplies(id, p, g, party))
      for (const [key, n] of Object.entries(bonus)) mods[key] += n;
  }
  if (flags(g, 103)) {
    const jobs = new Set(party.map((z) => z.base)).size;
    if (jobs >= 3) {
      mods.walk += 18;
      mods.rate += 10;
    }
    if (jobs >= 5) mods.crit += 6;
  }
  if (flags(g, 109) && p.q <= 2) {
    mods.hp += p.q === 2 ? 6 : 12;
    mods.power += p.q === 2 ? 4 : 8;
  }
  if (flags(g, 117)) {
    const { bonus } = ensembleBonus(g);
    mods.power += bonus;
    mods.rate += bonus;
  }
  return mods;
}

// 多件素材包只取最高奖励，首合的彩虹箱另外计算。预览与提交都不在此消耗次数。
function fusionItemLevels(g, a, b) {
  let n = 0;
  for (const id of g.items) {
    if (id < 63 || id > 90 || id % 3 !== 0) continue;
    const group = GROUPS[(id - 63) / 3];
    if (!group.includes(b.s)) continue;
    let levels = 1;
    switch (id) {
      case 63: if (a.s === b.s) levels = 3; break;
      case 72: if (b.path) levels = 3; break;
      case 75: levels = Math.min(3, b.skills[0].lv); break;
      case 78: if (a.base === b.base) levels = 3; break;
      case 81: if (["H0", "P0"].includes(a.base)) levels = 3; break;
      case 84: if (!g.mergeUsed && a.s !== b.s && group.includes(a.s)) levels = 3; break;
      case 87: if (b.q >= 1) levels = 2; break;
      case 90: if (!g.mergeUsed && a.s !== b.s) levels = 2; break;
    }
    n = Math.max(n, levels);
  }
  const first = !g.mergeUsed && flags(g, 120) ? (b.q ? 2 : 1) : 0;
  return Math.min(5, n + first);
}


// core/troops.js
// 兵种的解锁关、射程、普攻间隔（秒）、选敌、走位和可抽到的战技。首领的出现顺序由章节单独决定。
function troop(stage, dist, cd, aim, tactic, pool, walk = 2, magic = false) {
  return { stage, dist, cd, aim, tactic, pool: pool.split(" "), walk, magic };
}
const TROOPS = {
  E01: troop(1, 1.2, 1.35, "最近", "突进", "急袭 标记"),
  E02: troop(1, 1.2, 1.60, "拦截", "掩护", "架盾 盾推"),
  E03: troop(1, 5, 1.45, "最近", "拉距", "碎石 缓击"),
  E04: troop(1, 1.2, 1.15, "落单", "绕侧", "急袭 侧闪", 2.8),
  E05: troop(4, 4, 1.55, "拦截", "聚队", "鼓舞 授旗"),
  E06: troop(4, 1.2, 1.25, "后排", "绕侧", "侧闪 追刃", 2.45),
  E07: troop(4, 4, 1.65, "拦截", "随护", "净泉 回春"),
  E08: troop(4, 6, 1.65, "密集", "拉距", "碎石 火油"),
  E09: troop(11, 4, 1.40, "最近", "拉距", "缓击 绊索"),
  E10: troop(11, 1.2, 1.50, "护盾", "突进", "破甲 凿击"),
  E11: troop(11, 1.2, 1.30, "后排", "贴身", "绊索 震地"),
  E12: troop(11, 5, 1.50, "低魔抗", "散开", "雷弧 汲能", 2, true),
  E13: troop(21, 1.2, 1.55, "拦截", "聚队", "授旗 架盾"),
  E14: troop(21, 4, 1.25, "残血", "拉距", "标记 追刃"),
  E15: troop(21, 1.2, 1.35, "密集", "突进", "急袭 火油"),
  E16: troop(2, 2.2, 1.35, "成线", "掩护", "贯穿 破甲"),
  E17: troop(3, 1.2, 1.25, "高血", "突进", "旋斩 追刃", 2.2),
  E18: troop(4, 2.4, 1.50, "远程", "贴身", "拖钩 绊索"),
  E19: troop(4, 5.4, 1.15, "低甲", "散开", "贯穿 连射"),
  E20: troop(6, 4.2, 1.55, "密集", "散开", "毒雾 火油", 2, true),
  E21: troop(7, 4.5, 1.45, "最快", "拉距", "冰锥 缓击", 2, true),
  E22: troop(8, 4.8, 1.50, "密集", "散开", "雷弧 雷印", 2, true),
  E23: troop(9, 1.5, 1.55, "最快", "掩护", "缠根 盾推"),
  E24: troop(11, 3.5, 1.45, "拦截", "聚队", "鼓舞 授旗 净泉"),
  E25: troop(12, 3.8, 1.60, "拦截", "随护", "架盾 回春"),
  E26: troop(13, 1.2, 1.20, "落单", "绕侧", "旋斩 侧闪", 2.65),
  E27: troop(14, 4.2, 1.45, "高攻", "拉距", "汲能 灯咒", 2, true),
  E28: troop(16, 4.6, 1.30, "成线", "散开", "贯穿 回旋"),
  E29: troop(18, 1.5, 1.70, "护盾", "贴身", "凿击 震地", 1.85),
  E30: troop(21, 1.6, 1.55, "施法", "掩护", "灯咒 架盾", 2, true),
  S1: troop(5, 1.2, 1.35, "落单", "突进", "急袭 贯穿"),
  S2: troop(5, 1.2, 1.60, "拦截", "掩护", "架盾 凿击"),
  S3: troop(5, 1.2, 1.25, "后排", "绕侧", "追刃 侧闪"),
  S4: troop(5, 4, 1.55, "高攻", "随护", "净泉 灯咒"),
  S5: troop(5, 4, 1.45, "残血", "聚队", "标记 鼓舞"),
  B1: troop(10, 1.2, 1.45, "密集", "突进", "破甲 旋斩"),
  B2: troop(20, 1.2, 1.55, "拦截", "掩护", "授旗 拖钩"),
  B3: troop(30, 1.2, 1.35, "高攻", "贴身", "雷印 汲能"),
};
// 同兵种成对时一新一旧。其余优先让不同种族同场，援军按出场顺序交替。
function enemyVariant(seed, wave, lineup, slot, code = lineup[slot]) {
  if (FOE_FAMILY[code] == null) return false;
  if (slot >= lineup.length) return slot % 2 === 0;
  if (new Set(lineup).size < lineup.length) return lineup.indexOf(code) === slot;
  const families = lineup.map((k) => FOE_FAMILY[k]);
  const repeat = families.findIndex((v, i) => families.indexOf(v) < i);
  // 没有重复时让原有造型轮流出场，不消耗战斗或关卡随机数。
  const original = repeat >= 0 ? repeat : (seed + wave) % 5;
  return slot !== original;
}
// 按遭遇、波次、槽位派生战技。查看敌情不会消耗随机数，也不受上一波战斗耗时影响。
function enemyTrick(code, seed, wave, slot, lineup = []) {
  if (code === "E22" && lineup.includes("E18") && lineup.includes("E08")) return "雷印";
  if (code === "E27" && (lineup.includes("E09") || lineup.includes("E21"))) return "灯咒";
  const pool = TROOPS[code].pool;
  const state = { r: seed ^ Math.imul(wave, 0x9e3779b1) ^ Math.imul(slot + 1, 0x85ebca6b) };
  return pool[Math.floor(rnd(state, "r") * pool.length)];
}


// core/campaign.js
// 初始化旅程和章节，结算胜利并推进关卡，管理商店刷新。
const INNS = [
  "风铃旅店",
  "麦田哨所",
  "暖灯阁楼",
  "青草邮局",
  "松林营火",
  "烛光书舍",
  "藤桥树屋",
  "竹海客栈",
  "铁砧堡",
  "夜读室",
  "风筝坪",
];
const INN_GROUP = [
  [],
  [0],
  [1],
  [2],
  [3],
  [4],
  [5],
  [6],
  // 每种普通动物在一家专属旅店和一家组合旅店获得加成。
  [0, 3, 6], // 铁砧堡：狗、狼、熊猫
  [4, 5], // 夜读室：狐狸、猴子
  [2, 1], // 风筝坪：兔子、猫
];
const BASE_CAPYBARA_RATE = 0.076;
const INN_FAVORED_RATE = 0.16;
/** 将无尽关卡映射到章节内。参数：stage（关卡号）。返回：1至30的关号。 */
const index30 = (stage) => ((stage - 1) % 30) + 1;
/** 识别每五关一次的首领战。参数：stage（关卡号）。返回：是否首领关。 */
const isBoss = (stage) => stage > 0 && stage % 5 === 0;
/** 按路线和等级判定转职阶段。参数：p（伙伴）。返回：0至3的阶段。 */
const tier = (p) => (!p.path ? 0 : p.lv >= 50 ? 3 : p.lv >= 30 ? 2 : 1);
/** 读取当前阶段的职业名。参数：p（伙伴）。返回：职业名称。 */
const role = (p) => skillOf(p)[["job", "job", "up", "final"][tier(p)]];
/** 查找当前地图配置。参数：g（旅程）。返回：章节数据。 */
const world = (g) => WORLDS[g.map];
// 编队规则独立于战斗快照。旧章节沿用原种子和首领，已开战的波次保持不变。
const ENCOUNTER_VERSION = 2;
/** 定位当前关卡。参数：g（旅程）。返回：遭遇配置。 */
function encounter(g) {
  const n = index30(g.stage), saved = g.encounters[n - 1];
  const stage = g.stage > 30 ? n + 30 : n;
  if (saved.stage === stage && saved.version === ENCOUNTER_VERSION) return saved;
  const chief = saved.waves[0].find(k => /^[SB]/.test(k));
  return buildEncounter(g.map, stage, saved.seed, chief);
}
/** 在首波查找首领。参数：g（旅程）。返回：首领编码或undefined。 */
const bossCode = (g) => encounter(g).waves[0].find(/* 查找首领编码。参数：k。返回：是否匹配。 */ (k) => /^[SB]/.test(k));
/** 识别远程敌人。参数：k（敌人编码）。返回：是否远程。 */
const rangedEnemy = (k) => TROOPS[k].dist >= 3;
/** 计算旅店的物种偏好。参数：id（旅店编号）、s（物种编号）。返回：召唤权重。 */
function innWeight(id, s) {
  const group = INN_GROUP[id] || [];
  if (group.includes(s)) return INN_FAVORED_RATE;
  // 预留卡皮巴拉和各偏好物种的份额，其余常规动物等分，显示时再舍入。
  return (1 - BASE_CAPYBARA_RATE - group.length * INN_FAVORED_RATE) / (7 - group.length);
}
/** 根据通关记录判断旅店开放情况。参数：db（存档）、i（旅店编号）。返回：是否解锁。 */
function unlockedInn(db, i) {
  if (!i) return true;
  if (i === 1) return db.records[1] >= 10;
  if (i <= 7) return db.records[i - 1] >= 30;
  let job = ["W", "M", "R"][i - 8];
  return [1, 2, 3].every(/* 逐项检查已发现职业。参数：n。返回：是否匹配。 */ (n) => db.found.jobs.includes(job + n));
}
// 固定编队预留指定波次，空位按该关兵种池抽取。首领计入兵力，技能召唤另算。
function fixedLineups(stage, chief) {
  if (chief) {
    if (chief.startsWith("B")) return [[chief]];
    if (stage === 5) return [[null, chief]];
    const guard = stage === 15 && chief !== "S2" && chief !== "S5";
    const first = guard ? [null, null, null, chief] : [null, null, chief];
    return stage === 25 ? [first, ["E27"]] : [first];
  }
  switch (stage) {
    case 16: return [[null, null, null], ["E10", "E19"]];
    case 18: return [[null, null, null]]; // 保留地域首招的三个候选槽位。
    case 21: return [[null, null, null, null], ["E23", "E27"]];
    case 22: return [[null, "E18", "E22", "E08"]];
    case 24: return [[null, "E02", "E25", "E07"]];
    case 26: case 27: case 29: return [[null, null, null, null]];
    case 28: return [[null, "E23", "E27", "E09"], [null, "E16", "E21", "E27"]];
    default: return [];
  }
}

// 第 3 关引入增援，随后每隔 6～7 关加一波。第 28 关的两组协作各占四人。
const WAVE_MILESTONES = [3, 10, 16, 23, 29];
// 首关 2 名，每逢偶数关增加 1 名。第 30 关和无尽均为 17 名。
// 除固定编队外，剩余名额按波均分，余数先上。
function buildEncounter(map, stage, seed, chief) {
  const n = Math.min(stage, 30), waveCount = 1 + WAVE_MILESTONES.filter(start => n >= start).length;
  const waves = fixedLineups(stage, chief);
  let remaining = 2 + Math.floor(n / 2) - waves.flat().length;
  while (waves.length < waveCount) {
    const count = Math.ceil(remaining / (waveCount - waves.length));
    waves.push(Array(count).fill(null));
    remaining -= count;
  }

  // 每关独立抽取，调整某一波不会重抽其他关或影响召唤、商店和奇遇。
  const draw = { rng: { enemy: seed } };
  const choices = Object.keys(TROOPS).filter(k =>
    k.startsWith("E") && WORLDS[map].monsters[k] && TROOPS[k].stage <= stage);
  for (const [i, line] of waves.entries()) {
    const count = i === 0 && chief ? line.length - 1 : line.length;
    // 轻装援兵避开治疗和强控兵种，避免叠加首领机制。
    const pool = chief && i > 0 ? ["E01","E03","E04","E16","E17","E19"] : choices;
    for (let j = 0; j < line.length; j++) {
      if (line[j]) continue;
      if (stage === 15 && i === 0 && j === 2) {
        line[j] = ["E10","E23","E11"].find(k => !line.includes(k));
        continue;
      }
      const allowRanged = j > 0 && line.filter(x => x && rangedEnemy(x)).length < Math.floor(count / 2);
      const valid = pool.filter(k =>
        (allowRanged || !rangedEnemy(k)) && line.filter(x => x === k).length < 2);
      line[j] = pick(draw, valid, "enemy");
    }
  }
  return { version: ENCOUNTER_VERSION, stage, waves, seed };
}

function buildChapter(g, endless = false) {
  const mini = shuffle(g, ["S1", "S2", "S3", "S4", "S5"], "enemy");
  return seq(30).map(i => {
    const n = i + 1;
    const chief = n % 10 === 0 ? "B" + n / 10 : isBoss(n) ? mini.pop() : null;
    return buildEncounter(g.map, endless ? n + 30 : n, randomInt(g, 0x7fffffff, "enemy"), chief);
  });
}
/** 初始化随机流、队伍和关卡。参数：seed（种子）、guide（是否引导）、map（地图编号）、lodge（旅店编号）。返回：新旅程状态。 */
function baseGame(seed, guide = false, map = 1, lodge = 0) {
  const rng = {
    draw: seed,
    enemy: seed ^ 31337,
    event: seed ^ 11281,
    shop: seed ^ 2569,
    friend: seed ^ 7392,
    bonus: seed ^ 8162,
  };
  const g = {
    version: 3,
    map,
    lodge,
    seed,
    guide,
    rng,
    stage: 1,
    clear: 0,
    max: 3,
    gold: 5,
    items: [],
    team: [],
    formation: null,
    retired: [],
    log: [],
    no: 0,
    phase: "home",
    left: 1,
    wins: 0,
    retries: 0,
    leaf: 0,
    best: [],
    round: [],
    kills: 0,
    events: [],
    tickets: 0,
    boon: {},
  };
  g.encounters = buildChapter(g);
  return g;
}
/** 初始化当前关卡的回合状态。参数：g（旅程）。返回：无。 */
function round(g) {
  Object.assign(g, {
    left: 3,
    wins: 0,
    special: isBoss(g.clear),
    spHit: false,
    free: false,
    lucky: false,
    firstRare: false,
    returnUsed: false,
    mergeUsed: false,
    board: null,
    round: [],
    undo: null,
    phase: "home",
    pending: null,
    boon: {},
    battle: null,
    replay: null,
  });
}
/** 校验战斗结果并发放胜利收益。参数：g（旅程）、units（战场单位列表）。返回：是否完成结算。 */
function win(g, units) {
  if (
    g.phase !== "battle" ||
    g.battle?.result === "fail" ||
    g.clear === g.stage
  )
    return false;
  // 单关临时队伍不领取连续冒险的成长、金币或召唤。
  if (g.singleStage) {
    g.clear = g.stage;
    g.phase = "win";
    return true;
  }
  const boss = isBoss(g.stage), reserves = bench(g);
  // 每五关全勤共 720 经验，合成、奇遇和道具的额外成长另算。
  const big = g.stage % 10 === 0, xp = boss ? 172.8 : 136.8;
  // 第 19 关后累计 5 + 16×2 + 2×5 + 9 = 56 枚，够买七件稀有道具。
  let gold = big ? 9 : boss ? 5 : 2;
  if (flags(g, 94)) gold += boss ? (reserves.length ? 3 : 0) : 1;
  if (boss && flags(g, 115)) {
    g.tickets++;
    if (big) gold += 3;
  }
  // 金币每场只发一次，备战经验按人发放，普通参战经验只给上阵伙伴。
  if (reserves.length) {
    if (flags(g, 125)) gold++;
    const reserveXp = (flags(g, 99) ? 100 : 0) + (flags(g, 125) ? 40 : 0);
    if (reserveXp) for (const p of reserves) gain(p, reserveXp);
  }
  g.clear = g.stage;
  g.gold += gold;
  g.undo = null;
  g.phase = "win";
  g.last = { gold, xp, levels: {} };
  const poorest = field(g)
    .sort(/* 按等级优先比较。参数：a、b。返回：排序差值。 */ (a, b) => a.lv - b.lv || a.id - b.id)
    .slice(0, 2);
  for (const p of field(g)) {
    const u = units?.find(/* 查找对应战斗单位。参数：a。返回：是否匹配。 */ (a) => a.id === p.id);
    g.last.levels[p.id] = p.lv;
    gain(p, xp + (flags(g, 99) && poorest.includes(p) ? 60 : 0));
    p.dmg += u?.dmg || 0;
    p.kills += u?.kills || 0;
    g.kills += u?.kills || 0;
  }
  if (g.stage <= 30 && units) recordChapter(g, units);
  if (boss && g.max < 8) {
    g.max++;
    g.last.slotAdded = true;
  }
  if (big) {
    // 先结算原行囊。新收到的北星寻友盘只选一次，其他赠礼也不追溯本战收益。
    if (flags(g, 113)) g.newStar = true;
    awardBossItem(g);
  }
  return true;
}
/** 推进关卡并处理无尽阶段。参数：g（旅程）。返回：无。 */
function toNext(g) {
  if (g.phase !== "win" || pendingBossItems(g)) return;
  if (g.clear % 30 === 0) {
    g.encounters = buildChapter(g, true);
    g.events = [];
  }
  g.stage++;
  round(g);
  if (g.clear % 5 === 2) prepareEvent(g);
  if (g.clear % 5 === 4) {
    g.pending = "shop";
    g.refresh = 0;
    // 同一站内刷新货架或离开再进都不重置免单。
    delete g.shopGift;
    shopRoll(g);
  }
}
/** 重新抽取商店货物。参数：g（旅程）。返回：无。 */
function shopRoll(g) {
  const stock = [];
  const segment = Math.floor((index30(Math.max(1, g.clear)) - 1) / 10);
  const table = [
    [65, 29, 5, 1],
    [48, 36, 13, 3],
    [32, 40, 21, 7],
  ][segment];
  // 初次上架补足当次可买的稀有件数。保留首店的普通道具，刷新和无尽沿用原货池。
  const required = g.refresh ? [] : g.clear === 4 ? [0, 1] : [9, 14, 19].includes(g.clear) ? [1, 1] : [];
  for (let j = 0; j < 4; j++) {
    const sets = itemPools.map((pool) =>
      pool.filter((k) => !flags(g, k) && !stock.includes(k)));
    let w = table.map(/* 计算可用抽取权重。参数：n、i。返回：无候选时为0，否则为原权重。 */ (n, i) => (sets[i].length ? n : 0));
    if (required.length === 4 - j)
      w = w.map((n, q) => required.includes(q) ? n : 0);
    else if (j === 3 && !stock.some(k => ITEM[k].q < 2))
      w.fill(0, 2);
    if (!w.some(Boolean)) break;
    const q = weighted(g, w, "shop");
    const index = required.indexOf(q);
    if (index >= 0) required.splice(index, 1);
    stock.push(pick(g, sets[q], "shop"));
  }
  g.stock = stock;
}
/** 计算本次刷新价格。参数：g（旅程）。返回：所需金币。 */
function refreshCost(g) {
  return (!g.refresh && flags(g, 95)) || g.tickets
    ? 0
    : Math.max(0, (g.refresh + 1) * 2 - (g.discount || 0) - Number(flags(g, 95)));
}
/** 检查支付条件并刷新商店。参数：g（旅程）。返回：是否刷新成功。 */
function restock(g) {
  let cost = refreshCost(g);
  if (g.refresh >= 3 || g.gold < cost) return false;
  if (g.refresh || !flags(g, 95)) {
    if (g.tickets) g.tickets--;
    else g.discount = 0;
  }
  g.undo = null;
  g.gold -= cost;
  g.refresh++;
  shopRoll(g);
  return true;
}


// core/friends.js
// 创建伙伴，管理站位、成长、转职、合成继承和属性计算。
/** 筛选上阵成员。参数：g（旅程）。返回：上阵列表。 */
const field = (g) => g.team.filter(/* 筛选上阵伙伴。参数：p。返回：是否匹配。 */ (p) => p.on),
  /** 排除独立位置的卡皮巴拉。参数：g（旅程）。返回：上阵常规伙伴。 */
  regular = (g) => field(g).filter(/* 筛选常规伙伴。参数：p。返回：是否匹配。 */ (p) => p.s !== 7),
  /** 筛选未上阵成员。参数：g（旅程）。返回：备战列表。 */
  bench = (g) => g.team.filter(/* 筛选备战伙伴。参数：p。返回：是否匹配。 */ (p) => !p.on);
/** 按编号查找队员。参数：g（旅程）、id（伙伴编号）。返回：伙伴或undefined。 */
const unit = (g, id) => g.team.find(/* 查找指定伙伴。参数：p。返回：是否匹配。 */ (p) => p.id === +id),
  /** 检查对应类型的上阵空位。参数：g（旅程）、p（伙伴）。返回：能否上阵。 */
  capable = (g, p) =>
    p.s === 7 ? !field(g).some(/* 检查卡皮巴拉。参数：a。返回：是否匹配。 */ (a) => a.s === 7) : regular(g).length < g.max;
// 存档保留原编号。先按档位抽签，再从该档所有编号中等概率抽取，新增项无需连续排列。
const talentTiers = ["普通", "稀有", "独特", "梦幻"];
const talentWeights = [65, 27, 7, 1];
const talentPools = talentTiers.map((tier) =>
  TAL.flatMap((entry, id) => entry.q === tier ? [id] : []),
);
/** 生成伙伴及初始技能。参数：g（旅程）、s（物种）、q（品质）、lv（等级）、job（职业）、source（来源）。返回：伙伴对象。 */
function makeHero(g, s, q = 0, lv = 1, job = "", source = "摇铃") {
  const taken = (name) => g.team.some((a) => a.name === name);
  let available = NAMES[s].filter((n) => !taken(n));
  let name = pick(g, available.length ? available : NAMES[s], "friend");
  if (!available.length) {
    let j = 2;
    while (taken(name + j)) j++;
    name += j;
  }
  let base = job || pick(g, POOL[s], "friend") + "0",
    t = weighted(g, talentWeights, "friend");
  let p = {
    s,
    id: ++g.no,
    name,
    initial: name,
    q,
    lv,
    xp: 0,
    base,
    skills: [{ id: base, lv: 1 }],
    tal: pick(g, talentPools[t], "friend"),
    on: false,
    log: ["第" + g.stage + "关 · " + source + "加入"],
    dmg: 0,
    kills: 0,
  };
  g.team.push(p);
  positionBench(g, p);
  return p;
}
/** 安排备战位置。参数：g（旅程）、p（伙伴）。返回：无。 */
function positionBench(g, p) {
  p.on = false;
  let pts = [
    [0.19, 0.48],
    [0.51, 0.41],
    [0.8, 0.48],
    [0.34, 0.68],
    [0.65, 0.68],
    [0.33, 0.29],
    [0.69, 0.27],
    [0.1, 0.72],
    [0.9, 0.72],
  ];
  let avail = pts.find(
    /* 查找可用备战位置。参数：[x, y]。返回：是否匹配。 */
    ([x, y]) =>
      !bench(g).some(
        /* 检查过近的队友。参数：a。返回：是否匹配。 */
        (a) => p !== a && Math.hypot(x - a.x, (y - a.y) * 0.43) < 0.16,
      ),
  );
  [p.x, p.y] = avail || [
    0.16 + ((g.no * 117) % 700) / 1000,
    0.32 + ((g.no * 37) % 390) / 1000,
  ];
}
/** 分配初始站位。参数：g（旅程）、units（伙伴列表）。返回：无。 */
function startSlots(g, units) {
  let first = units.find(front);
  [first, ...units.filter(
    /* 筛选其余伙伴。参数：p。返回：是否匹配。 */
    (p) => p !== first)].forEach(
      /* 设置初始站位。参数：p、i。返回：无。 */
      (p, i) => {
    p.on = true;
    [p.x, p.y] = [
      [0.5, 0.245],
      [0.218, 0.712],
      [0.78, 0.712],
    ][i];
  });
}
// 经验按十分之一点做整数运算，避免累计误差影响升级。存档仍用经验点数。
const xpTenths = xp => Math.round(xp * 10);
/** 累加经验并处理升级。参数：p（伙伴）、xp（经验值）。返回：无。 */
function gain(p, xp) {
  const total = xpTenths(p.xp + xp);
  p.lv = Math.min(200, p.lv + Math.floor(total / 1000));
  p.xp = p.lv === 200 ? 0 : (total % 1000) / 10;
}
/** 列出基础职业可选分支。参数：p（伙伴）。返回：路线编号数组。 */
function pathOptions(p) {
  return seq(p.base === "K0" ? 2 : 3).map(/* 读取路线编号。参数：i。返回：职业分支ID。 */ (i) => p.base[0] + (i + 1));
}
/** 检查转职资格并应用路线。参数：p（伙伴）、path（路线编号）。返回：是否转职成功。 */
function advance(p, path) {
  if (!canUp(p) || !pathOptions(p).includes(path)) return false;
  p.path = path;
  p.passiveId = path + "p";
  p.skills[0].id = path;
  let conflict = p.skills.findIndex(/* 定位已学主动技能。参数：a、i。返回：是否匹配。 */ (a, i) => i && a.id === path);
  if (conflict > 0)
    p.skills[0].lv = Math.min(
      5,
      p.skills[0].lv + p.skills.splice(conflict, 1)[0].lv,
    );
  let same = p.skills.findIndex(/* 定位已学被动技能。参数：a、i。返回：是否匹配。 */ (a, i) => i && a.id === path + "p");
  p.passiveLv = same > 0 ? Math.min(5, 1 + p.skills.splice(same, 1)[0].lv) : 1;
  p.log.push("一转 · 成为" + role(p));
  return true;
}
/** 计算合成后的基础成长。参数：g（旅程）、a（主伙伴）、b（素材伙伴）。返回：合成预览伙伴。 */
function fuseBase(g, a, b) {
  let p = copy(a),
    reward = LEVEL[b.q] + fusionItemLevels(g, a, b);
  p.lv = Math.min(200, Math.max(p.lv + reward, Math.floor(b.lv * 0.8)));
  p.q = Math.max(p.q, b.q);
  // 只有梦幻素材能传授原生动物天赋，普通合成与同种合成都保留已有副天赋。
  if (b.q === 4 && b.s !== a.s) p.sub = b.s;
  return p;
}
// A token is an index in the two original skill lists (0–5 and 6–11).
// The editor only moves tokens. Levels are read from the heroes on preview
// and commit, so a cancelled drag or modified option cannot mint a skill.
/** 初始化上下排技能和天赋选择。参数：a（主伙伴）、b（素材伙伴）。返回：合成草稿。 */
function fusionRows(a, b) {
  /** 编码一排技能来源。参数：p（伙伴）、base（来源偏移量）。返回：六格引用数组。 */
  const side = (p, base) =>
    seq(6).map(/* 生成技能格引用。参数：i。返回：来源下标数组，空格为[]。 */ (i) => (skillList(p)[i] ? [i + base] : []));
  return { rows: [side(a, 0), side(b, 6)], talent: false };
}
/** 解析技能的原始归属。参数：a（主伙伴）、b（素材伙伴）、ref（来源编号）。返回：原技能或undefined。 */
function sourceSkill(a, b, ref) {
  if (!Number.isInteger(ref) || ref < 0 || ref >= 12) return;
  return skillList(ref < 6 ? a : b)[ref % 6];
}
/** 校验继承方案并预演合成。参数：g（旅程）、a（主伙伴）、b（素材伙伴）、opt（继承选项）。返回：预览伙伴和错误信息，成功时含习得与溢出信息。 */
function plan(g, a, b, opt = {}) {
  const p = fuseBase(g, a, b);
  /** 封装合成失败原因。参数：err（错误提示）。返回：预览伙伴与错误信息。 */
  const invalid = (err) => ({ p, err });
  let rows = opt.rows;
  // Simulation scripts may ask to learn just one specific skill.
  if (!rows) {
    rows = fusionRows(a, b).rows;
    if (opt.learn) {
      const src = skillList(b).findIndex(/* 定位指定学习技能。参数：s。返回：是否匹配。 */ (s) => s.id === opt.learn);
      const same = skillList(a).findIndex(/* 定位对应技能。参数：s。返回：是否匹配。 */ (s) => s.id === opt.learn);
      if (src < 0) return invalid("无法找到素材技能");
      const slot = same >= 0 ? same : (opt.slot ?? skillList(a).length);
      if (slot >= p.q + nativeCount(a) || slot < 0)
        return invalid("技能栏已满");
      const err = swapFusionSkill(a, b, rows, slot, src);
      if (err) return invalid(err);
    }
  }
  if (
    !Array.isArray(rows) ||
    rows.length !== 2 ||
    rows.some(
      /* 检查非法行。参数：r。返回：是否匹配。 */
      (r) =>
        !Array.isArray(r) ||
        r.length !== 6 ||
        r.some(/* 检查非法格。参数：slot。返回：是否匹配。 */ (slot) => !Array.isArray(slot)),
    ) ||
    (!a.path && !rows[0][0].includes(0))
  )
    return invalid("本职技能锁定");
  const all = rows.flat(2);
  if (
    all.length !== skillList(a).length + skillList(b).length ||
    new Set(all).size !== all.length ||
    all.some(/* 检查无效来源。参数：i。返回：是否匹配。 */ (i) => !sourceSkill(a, b, i))
  )
    return invalid("技能来源有误");
  if (a.path) {
    const [active, passive] = rows[0].map(
      /* 读取首个来源技能。参数：slot。返回：技能记录或空值。 */
      (slot) => sourceSkill(a, b, slot[0])?.id,
    );
    if (
      !active ||
      !passive ||
      !SK[active].type.startsWith("主动") ||
      SK[passive].type.startsWith("主动")
    )
      return invalid("前两栏需各有一个主动和被动技能");
  }
  const skills = [],
    acquired = [],
    overflow = [];
  for (const [index, slot] of rows[0].entries()) {
    if (!slot.length) continue;
    if (index >= p.q + nativeCount(a)) return invalid("品质尚未解锁该栏");
    const parts = slot.map(/* 读取来源技能。参数：i。返回：技能记录。 */ (i) => sourceSkill(a, b, i));
    const id = parts[0].id;
    if (parts.some(
      /* 检查不同技能。参数：s。返回：是否匹配。 */
      (s) => s.id !== id) || skills.some(
        /* 检查重复技能。参数：s。返回：是否匹配。 */
        (s) => s.id === id))
      return invalid("请把同名技能拖到一起升级");
    const level = parts.reduce(/* 累加。参数：sum、s。返回：累计等级。 */ (sum, s) => sum + s.lv, 0);
    skills.push({ id, lv: Math.min(5, level) });
    if (slot.some((i) => i >= 6)) acquired.push(id);
    if (level > 5) overflow.push({ id, amount: level - 5 });
  }
  if (a.path) {
    const chosen = skills.splice(1, 1)[0];
    p.passiveId = chosen.id;
    p.passiveLv = chosen.lv;
  }
  p.skills = skills;
  if (opt.talent) p.tal = b.tal;
  return { p, err: "", acquired, learn: acquired.map((id) => SK[id].name).join("、"), overflow };
}
// Both drag directions address the same two cells. A stacked skill can be
// split back onto a vacant lower cell before confirmation.
/** 交换或合并上下排技能。参数：a（主伙伴）、b（素材伙伴）、rows（两排引用）、upper（上排下标）、lower（下排下标）。返回：错误提示，成功为空串。 */
function swapFusionSkill(a, b, rows, upper, lower) {
  const top = rows[0][upper],
    bottom = rows[1][lower];
  if (!top || !bottom || upper >= Math.max(a.q, b.q) + nativeCount(a))
    return "该技能栏尚未解锁";
  /** 读取草稿引用的技能。参数：ref（来源编号）。返回：技能记录。 */
  const read = (ref) => sourceSkill(a, b, ref);
  if (top.length === 2) {
    if (bottom.length) return "请先将升级的技能拖回下排空格";
    bottom.push(top.pop());
    return "";
  }
  if (top.length && bottom.length && read(top[0]).id === read(bottom[0]).id) {
    if (read(top[0]).lv === 5) return "该技能已满级";
    top.push(bottom.pop());
    return "";
  }
  if (upper < nativeCount(a)) {
    if (!a.path) return "基础职业技能锁定，只能拖入同名技能升级";
    if (!bottom.length) return "主动与被动各保留一个";
    if (SK[read(bottom[0]).id].type.startsWith("主动") !== (upper === 0))
      return "请交换同类型技能，第一格主动，第二格被动";
  }
  if (
    bottom.length &&
    rows[0].some(/* 检查同名技能。参数：s。返回：是否匹配。 */ (s) => s.length && read(s[0]).id === read(bottom[0]).id)
  )
    return "请拖到上排的同名技能上升级";
  [rows[0][upper], rows[1][lower]] = [bottom, top];
  return "";
}
/** 检查移除后能否保留常规队员。参数：g（旅程）、p（伙伴）。返回：是否允许移除。 */
function canLose(g, p) {
  return !p.on || p.s === 7 || regular(g).length > 1;
}
/** 处理伙伴离队。参数：g（旅程）、p（伙伴）、reason（离队原因）。返回：无。 */
function retire(g, p, reason) {
  g.team = g.team.filter(/* 筛选其余伙伴。参数：x。返回：是否匹配。 */ (x) => x.id !== p.id);
  p.log.push(reason);
  g.retired.push(p);
  g.log.push(p.name + " · " + reason);
}
/** 校验方案并实际合成。参数：g（旅程）、aid（主伙伴编号）、bid（素材编号）、opt（合成选项）。返回：是否成功。 */
function merge(g, aid, bid, opt) {
  let a = unit(g, aid),
    b = unit(g, bid);
  if (!a || !b || a === b || !canLose(g, b)) return false;
  let { p, err, learn, acquired } = plan(g, a, b, opt);
  if (err) return false;
  if (!g.singleStage && g.stage <= 30) recordMentor(g, a, b, p, acquired);
  p.log.push(
    "第" +
      g.stage +
      "关 · " +
      b.name +
      "传承" +
      (learn || "经验") +
      (p.sub !== a.sub ? "，获得副天赋「" + RACIAL[p.sub].name + "」" : "") +
      "，升至 Lv." +
      p.lv,
  );
  // 预览只改副本，提交时同步保留伙伴，避免已打开的详情仍读取合成前的数据。
  Object.assign(a, p);
  retire(g, b, "向" + a.name + "传承后回店");
  g.mergeUsed = true;
  return true;
}
/** 计算送回旅店的收益。参数：g（旅程）、p（伙伴）。返回：金币数。 */
function backPay(g, p, first = !g.returnUsed) {
  const gift = first && flags(g, 96) ? (p.q ? 4 : 2) : 0;
  return PAY[p.q] + gift + Number(p.s === 1 && flags(g, 66));
}
/** 送回伙伴并结算收益。参数：g（旅程）、p（伙伴）。返回：是否成功。 */
function backInn(g, p) {
  if (unit(g, p.id) !== p || !canLose(g, p)) return false;
  g.gold += backPay(g, p);
  g.returnUsed = true;
  retire(g, p, "回到" + INNS[g.lodge]);
  return true;
}
/** 当前阶段的基值套用完整等级成长，百分比加成生效后再取整。 */
function levelStats(job, lv, lifeBonus = 0, powerBonus = 0) {
  const x = lv - 1, defense = Math.floor(x / 4);
  return {
    max: Math.floor(job.hp * (1 + 0.055 * x) * (1 + lifeBonus)),
    power: Math.floor(job.atk * (1 + 0.042 * x) * (1 + powerBonus)),
    arm: job.arm + defense,
    mr: job.mr + defense,
  };
}
/** 汇总伙伴成长、道具与上阵加成。战斗开始时复用已校验的阵型。 */
function stats(p, g, form = activeFormation(g)) {
  const job = profession(p), { cd, dist, crit, dodge, walk } = job;
  const item = itemStats(p, g);
  const effect = p.on && form ? form.effect : {};
  const life = (item.hp + (effect.hp || 0)) / 100;
  const power = (item.power + (effect.power || 0)) / 100 +
    (g.boon?.power || 0) + (g.boon?.hero === p.id ? EVENT_REWARDS.领队.hero : 0);
  const base = levelStats(job, p.lv, life, power);
  return {
    max: base.max,
    power: base.power,
    arm: base.arm + (effect.defense || 0) + item.arm,
    mr: base.mr + (effect.defense || 0) + item.mr,
    speed: (item.rate + (effect.rate || 0)) / 100 + (g.boon?.rate || 0),
    walk: walk * (1 + item.walk / 100) * (1 + (effect.walk || 0) / 100),
    dist: Math.round((dist + item.reach + (dist >= 3 ? effect.reach || 0 : 0)) * 10) / 10,
    cd,
    baseCrit: Math.min(HIT_CAPS.crit, crit + (item.crit + (effect.crit || 0)) / 100),
    dodge: Math.min(HIT_CAPS.dodge, dodge + racialRate(p, 1) + item.dodge / 100),
    itemDrain: item.drain / 100,
    itemRecv: item.recv / 100,
  };
}


// core/chronicle.js
// 只收录胜局。中途读入旧存档时从当前关开始，既不补造旧战况，也不靠昵称匹配伙伴。
function journeyNotes(g) {
  return (g.chronicle ??= { heroes: {}, lessons: [], scenes: [] });
}

function storyActor(p) {
  if (p.enemy) return { enemy: true, code: p.code, name: p.name };
  const { id, name, s, base, path, lv } = p;
  return { id, name, s, base, path, lv };
}

// 技能在合成时可能被换走或同名升级。旧传授仍保留当时的成绩，后续只记给当前来源。
function recordMentor(g, before, donor, after, acquired) {
  const { lessons } = journeyNotes(g);
  const kept = skillList(after).map((s) => s.id);
  for (const link of lessons)
    if (link.to === after.id && (!kept.includes(link.skill) || acquired.includes(link.skill)))
      link.closed = true;
  for (const skill of acquired) {
    const prior = skillList(before).find((s) => s.id === skill);
    if (prior && prior.lv >= skillList(after).find((s) => s.id === skill).lv) continue;
    lessons.push({
      from: storyActor(donor), to: after.id, stage: g.stage, skill,
      improved: !!prior, casts: 0, aids: 0,
    });
  }
}

function recordChapter(g, units) {
  const notes = journeyNotes(g);
  if (notes.last >= g.stage) return;
  notes.first ??= g.stage;
  if (g.stage === 1) notes.departure = units.filter((u) => !u.enemy).map((u) => u.name);
  notes.last = g.stage;
  for (const u of units) {
    if (u.enemy) continue;
    const p = unit(g, u.id);
    if (!p?.on) continue;
    const rec = notes.heroes[u.id] ??= {
      start: role(u), first: g.stage, wins: 0,
      sharedDamage: 0, healing: 0, shielding: 0, dmg: 0, kills: 0,
    };
    rec.wins++;
    rec.actor = storyActor(p);
    for (const stat of ["sharedDamage", "healing", "shielding", "dmg", "kills"])
      rec[stat] += u[stat] || 0;
    for (const link of notes.lessons) {
      if (link.to !== u.id || link.closed) continue;
      if (!skillList(u).some((s) => s.id === link.skill)) {
        link.closed = true;
        continue;
      }
      link.casts += u.casts?.[link.skill] || 0;
      link.aids += u.urgentHeals?.[link.skill] || 0;
    }
  }
  // 两段旅途各选一幕，终战另留一幕。快照中的姓名、职业和等级都停在当时。
  const section = g.stage === 30 ? 2 : g.stage <= 12 ? 0 : 1;
  for (const event of g.battle?.moments || []) {
    const from = units.find((u) => u.id === event.source);
    const to = units.find((u) => u.id === event.target);
    if (!to || !from || from.enemy) continue;
    let priority;
    if (event.kind === "down" && to.enemy && to.boss)
      priority = event.alone ? 9 : g.stage % 10 === 0 ? 4 : 2;
    else if (event.kind === "revive" && !to.enemy) priority = 7;
    else if (event.kind === "save" && !to.enemy) priority = 6;
    else if (event.kind === "heal" && !to.enemy) priority = from === to ? 3 : 5;
    else continue;
    if (section === 2 && event.kind === "down") priority = 10;
    if (notes.scenes[section]?.priority >= priority) continue;
    notes.scenes[section] = {
      priority, stage: g.stage, event, from: storyActor(from), to: storyActor(to),
    };
  }
}

const storyAmount = (n) => n.toLocaleString("zh-CN");

function sceneCaption({ stage, from, to, event: e }, notes) {
  const who = SPEC[from.s] + from.name;
  if (e.kind === "heal") {
    const helper = from.id === to.id ? "它给自己" : from.name + "为它";
    return `${to.name}只剩 ${e.hp} 点生命。${helper}补回了 ${storyAmount(e.amount)} 点，战斗还在继续。`;
  }
  if (e.kind === "save")
    return `「${e.reason}」救下了${to.name}。那一刻，它的生命只剩 ${e.hp} 点。`;
  if (e.kind === "revive")
    return `伙伴们又看见了${who}的身影。它带着 ${storyAmount(e.hp)} 点生命重新站了起来。`;
  const alone = e.alone ? "伙伴中只剩" + who + "还站着。它" : who;
  const action = e.arrow ? "一箭射倒了" : e.type === "dot" ? "留下的持续伤害击败了"
    : e.crit ? "一记暴击打倒了" : "击败了";
  if (stage === 30) {
    const first = notes.heroes[from.id]?.first;
    if (notes.first === 1 && first > 20 && !e.alone && !e.arrow)
      return `第 ${first} 关才第一次上阵的${who}，给了${to.name}最后一击。我们可以回家了！`;
    return alone + action + to.name + "。回旅店的路上，大家又走在了一起。";
  }
  if (!e.alone && !e.arrow && !e.crit && stage <= 12 && e.hp && !e.shield)
    return `${to.name}只剩 ${storyAmount(e.hp)} 点生命。${who}打出了最后一击。`;
  return alone + action + to.name + "。";
}

function heroPassage(rec) {
  const p = rec.actor, job = role(p);
  const start = rec.first === 1 ? "出发时，" : `第 ${rec.first} 关，`;
  const intro = rec.start !== job
    ? `${start}${p.name}还是一名${rec.start}。走到终点，它已是${job}。`
    : `${SPEC[p.s]}${p.name}以${job}的身份陪大家赢下了 ${rec.wins} 场战斗。`;
  const result = rec.sharedDamage
    ? `它替同伴分担了 ${storyAmount(rec.sharedDamage)} 点伤害。`
    : rec.shielding ? `它的护盾挡下了 ${storyAmount(rec.shielding)} 点伤害。`
    : rec.healing ? `一路上，它恢复了 ${storyAmount(rec.healing)} 点生命。`
    : rec.dmg ? `一路上，它打出了 ${storyAmount(rec.dmg)} 点伤害。`
    : `回到旅店时，它已经 ${p.lv} 级了。`;
  return { label: rec.start !== job ? "长大的尾巴" : "一路同行", actor: p, text: intro + result };
}

function legacyPassage(notes) {
  const lesson = notes.lessons.filter((l) => notes.heroes[l.to] && (l.aids || l.casts))
    .sort((a, b) => b.aids - a.aids || b.casts - a.casts)[0];
  if (!lesson) return;
  const { from, stage, skill, casts, aids, improved } = lesson;
  const pupil = notes.heroes[lesson.to].actor.name, move = "「" + SK[skill].name + "」";
  const lessonText = improved ? `和它一起练过的${move}` : `它传授的${move}`;
  const effect = aids ? `，有 ${aids} 次把伙伴的生命拉回了四分之一以上。` : "。";
  return { label: "留下的礼物", actor: from,
    text: `第 ${stage} 关，${SPEC[from.s]}${from.name}先回了旅店。后来，${pupil}又施放了 ${casts} 次${lessonText}${effect}` };
}

function storyTitle(team, scenes, map) {
  const tails = "零一二三四五六七八九"[team.length];
  if (team.some((p) => p.s === 7) && team.length > 1)
    return "零一二三四五六七八"[team.length - 1] + "条尾巴与一只卡皮巴拉";
  const end = scenes.at(-1);
  if (end?.stage === 30 && end.event.kind === "down") {
    if (end.event.arrow) return SPEC[end.from.s] + "的最后一箭";
    if (end.event.alone) return "最后站着的" + SPEC[end.from.s];
    if (Array.from(end.from.name).length <= 4) return end.from.name + "与" + end.to.name;
  }
  return WORLDS[map].name + "的" + tails + "条尾巴";
}

// 返回独立、可序列化的成书内容。无尽模式改名、转职或换阵都不会改写旧页。
function makeStory(g) {
  const notes = journeyNotes(g);
  const team = field(g).map(storyActor);
  const scenes = notes.scenes.filter(Boolean).map((s) => ({
    stage: s.stage, t: s.event.t, kind: s.event.kind, from: s.from, to: s.to, text: sceneCaption(s, notes),
  }));
  const heroes = team.map((p) => notes.heroes[p.id]).filter(Boolean);
  const grew = (h) => h.start !== role(h.actor);
  heroes.sort((a, b) => grew(b) - grew(a) || b.wins - a.wins || b.sharedDamage - a.sharedDamage || b.dmg - a.dmg);
  const passages = [];
  if (heroes.length) passages.push(heroPassage(heroes[0]));
  const legacy = legacyPassage(notes);
  if (legacy) passages.push(legacy);
  else if (heroes.length > 1) {
    const partner = heroes.slice(1).sort((a, b) => (b.healing + b.shielding) - (a.healing + a.shielding) || b.dmg - a.dmg)[0];
    const { actor, healing, shielding, dmg, kills } = partner;
    const text = healing || shielding
      ? `${actor.name}的本领，是让大家多撑一会儿。` +
        [healing && `恢复了 ${storyAmount(healing)} 点生命`, shielding && `用护盾抵挡了 ${storyAmount(shielding)} 点伤害`].filter(Boolean).join("，") + "。"
      : `${SPEC[actor.s]}${actor.name}一路冲锋，造成了 ${storyAmount(dmg)} 点伤害，击败了 ${kills} 名敌人。`;
    passages.push({ label: healing || shielding ? "身后的暖光" : "并肩作战", actor, text });
  }
  const { map, lodge, kills } = g;
  const title = storyTitle(team, notes.scenes.filter(Boolean), map);
  const first = notes.first || 30;
  const introduction = first === 1
    ? `旅程始于${world(g).name}。从${INNS[lodge]}出发时，第一场战斗的名单上写着${notes.departure.join("、")}。`
    : `在${world(g).name}，我们打赢了最后一战。回到${INNS[lodge]}，翻开从第 ${first} 关开始的手记。`;
  return { title, introduction, map, lodge, first, kills, team, passages, scenes };
}


// core/formations.js
// need 的数字键是物种编号，职业键为基础职业。效果数值以百分数、秒和人数表示。
const FORMATIONS = [
  {
    id: "sprout", name: "萌芽阵", size: 5, icon: "K1p",
    need: { species: 4 }, effect: { hp: 6, power: 6 },
  },
  {
    id: "breeze", name: "疾风阵", size: 5, icon: "R2p",
    need: { 2: 1, 5: 1 }, effect: { rate: 12, walk: 12 },
  },
  {
    id: "grove", name: "松林阵", size: 5, icon: "P1p",
    need: { same: 2 }, effect: { defense: 12 },
  },
  {
    id: "crescent", name: "月牙阵", size: 5, icon: "S1",
    need: { 1: 1, 3: 1 }, effect: { power: 4, crit: 8 },
  },
  {
    id: "firefly", name: "萤火阵", size: 5, icon: "H1",
    need: { H0: 1, jobs: 3 }, effect: { interval: 6, targets: 1, heal: 16 },
  },
  {
    id: "farSight", name: "鹰眼阵", size: 5, icon: "R1p",
    need: { R0: 1, M0: 1 }, effect: { reach: 1 },
  },
  {
    id: "snowstep", name: "踏雪阵", size: 5, icon: "S3p",
    need: { 1: 1, 2: 1 }, effect: { firstDodge: true },
  },
  {
    id: "chain", name: "连环阵", size: 5, icon: "F1p",
    need: { splitSpecies: 1 }, effect: { every: 3, follow: 50 },
  },
  {
    id: "unity", name: "同心阵", size: 6, icon: "K1",
    need: { jobs: 5 }, effect: { hp: 9, power: 9 },
  },
  {
    id: "volley", name: "连弩阵", size: 6, icon: "R1",
    need: { R0: 2 }, effect: { rate: 18, crit: 6 },
  },
  {
    id: "bulwark", name: "壁垒阵", size: 6, icon: "W2",
    need: { W0: 1, P0: 1 }, effect: { defense: 16, shield: 12, duration: 8 },
  },
  {
    id: "spark", name: "灵光阵", size: 6, icon: "M2p",
    need: { 4: 1, 5: 1 }, effect: { power: 8, cooldown: 12 },
  },
  {
    id: "rain", name: "春雨阵", size: 6, icon: "H1p",
    need: { 6: 1, H0: 1 }, effect: { hp: 6, interval: 5, targets: 2, heal: 16 },
    bossEffect: { heal: 5 },
  },
  {
    id: "thorns", name: "荆棘阵", size: 6, icon: "P3",
    need: { 0: 2, F0: 1 }, effect: { reflect: 45 },
    bossEffect: { reflect: 15 },
  },
  {
    id: "spring", name: "清泉阵", size: 6, icon: "P1",
    need: { 2: 1, 4: 1, H0: 1 }, effect: { interval: 4, cleanse: 2, immunity: 2 },
  },
  {
    id: "quake", name: "震地阵", size: 6, icon: "F2",
    need: { 3: 1, F0: 2 }, effect: { every: 4, stun: 1 },
  },
  {
    id: "dipper", name: "北斗阵", size: 7, icon: "K2",
    need: { species: 6 }, effect: { hp: 12, power: 12 },
  },
  {
    id: "hunt", name: "追猎阵", size: 7, icon: "S1p",
    need: { 3: 1, S0: 2 }, effect: { crit: 12, execute: 28 },
  },
  {
    id: "armor", name: "铁甲阵", size: 7, icon: "W2p",
    need: { 0: 1, 6: 2 }, effect: { defense: 22, shield: 16, duration: 8, perWave: true },
  },
  {
    id: "storm", name: "雷云阵", size: 7, icon: "M3",
    need: { M0: 2 }, effect: { power: 12, interval: 5, targets: 2, bolt: 150 },
  },
  {
    id: "bloom", name: "花海阵", size: 7, icon: "H3",
    need: { H0: 1, P0: 1, jobs: 5 }, effect: { hp: 10, interval: 4, targets: 3, heal: 16 },
  },
  {
    id: "siphon", name: "饮月阵", size: 7, icon: "S2p",
    need: { 1: 2, 3: 1, W0: 1 }, effect: { drain: 19 },
  },
  {
    id: "echo", name: "回声阵", size: 7, icon: "W3p",
    need: { 5: 2, P0: 1 }, effect: { repeat: 40, delay: 0.5 },
  },
  {
    id: "rend", name: "裂甲阵", size: 7, icon: "W1p",
    need: { pairedJobs: 2, W0: 1 }, effect: { shred: 15, stacks: 5 },
  },
  {
    id: "myriad", name: "万象阵", size: 8, icon: "K2p",
    need: { species: 6, jobs: 6 }, effect: { hp: 16, power: 16 },
  },
  {
    id: "gale", name: "风暴阵", size: 8, icon: "R3",
    need: { R0: 2, S0: 1, F0: 1 }, effect: { rate: 28, crit: 16 },
  },
  {
    id: "mountain", name: "山海阵", size: 8, icon: "P3p",
    need: { 6: 1, P0: 2, W0: 1 }, effect: { defense: 30, shield: 24, duration: 8, perWave: true },
  },
  {
    id: "tempest", name: "天雷阵", size: 8, icon: "M3p",
    need: { 4: 2, M0: 2 }, effect: { cooldown: 18, interval: 4, targets: 3, bolt: 200 },
    bossEffect: { bolt: 150 },
  },
  {
    id: "phoenix", name: "不灭阵", size: 8, icon: "H2p",
    need: { 7: 1, H0: 2 }, effect: { hp: 16, rescue: 60, rally: 22 },
  },
  {
    id: "wildfire", name: "星火阵", size: 8, icon: "M1",
    need: { pairedSpecies: 3 }, effect: { ignite: 6, radius: 2, blast: 200 },
    bossEffect: { blast: 150 },
  },
  {
    id: "kindred", name: "连心阵", size: 8, icon: "H3p",
    need: { 0: 1, 6: 1, H0: 2 }, effect: { relay: 63, targets: 2 },
  },
  {
    id: "cycle", name: "轮转阵", size: 8, icon: "M2",
    need: { 7: 1, W0: 1, M0: 1, R0: 1 }, effect: { casters: 4, resets: 2 },
  },
];

// 独立位置的卡皮巴拉也算一人。继承的副天赋和技能不改变动物或职业计数。
function formationCounts(g) {
  const team = field(g);
  const counts = {
    size: team.length, species: 0, jobs: 0, same: 0,
    pairedSpecies: 0, pairedJobs: 0, splitSpecies: 0,
  };
  const jobsBySpecies = new Map();
  for (const { s, base } of team) {
    if (!counts[s]) counts.species++;
    if (!counts[base]) counts.jobs++;
    counts[s] = (counts[s] || 0) + 1;
    counts[base] = (counts[base] || 0) + 1;
    counts.same = Math.max(counts.same, counts[s]);
    // 同一物种或职业即使有四人也只算一组。
    if (counts[s] === 2) counts.pairedSpecies++;
    if (counts[base] === 2) counts.pairedJobs++;
    if (!jobsBySpecies.has(s)) jobsBySpecies.set(s, new Set());
    jobsBySpecies.get(s).add(base);
  }
  for (const jobs of jobsBySpecies.values()) if (jobs.size >= 2) counts.splitSpecies++;
  return counts;
}

function formationReady(form, counts) {
  return counts.size >= form.size &&
    Object.entries(form.need).every(([key, n]) => (counts[key] || 0) >= n);
}

// 存档仅记一个编号。开战和查看属性时重新校验，旧存档视为未选择。
function activeFormation(g, counts) {
  if (!g.formation) return null;
  const form = FORMATIONS.find((f) => f.id === g.formation);
  return form && formationReady(form, counts || formationCounts(g)) ? form : null;
}

// 只替换大首领战敌方的指定系数，整场援军沿用同一份阵型。保留原阵供我方和其他战斗使用。
const bigBossFormations = new Map(FORMATIONS.filter((f) => f.bossEffect).map((f) =>
  [f.id, { ...f, effect: { ...f.effect, ...f.bossEffect } }]));

// 每次新建战斗都抽一次。单关挑战和旧存档从首次开战的关卡初始化独立随机流。
function drawEnemyFormation(g) {
  const { stage } = g;
  if (stage < 15) return null;
  const size = stage < 20 ? 5 : stage < 25 ? 6 : stage < 30 ? 7 : 8;
  const pool = FORMATIONS.filter((f) => f.size === size);
  g.rng.formation ??= encounter(g).seed ^ Math.imul(g.map, 0x9e3779b1) ^ stage;
  const form = pick(g, pool, "formation");
  return stage % 10 === 0 ? bigBossFormations.get(form.id) ?? form : form;
}


// core/summons.js
// 判断剩余召唤类型，计算权重并生成首盘和后续召唤结果。
/** 计算各物种的召唤权重。参数：g（旅程）、special（是否特殊召唤）、natural（是否自然召唤）。返回：物种权重数组。 */
function weights(g, special = false, natural = true) {
  if (special) return [...Array(7).fill(106 / 875), 133 / 875];
  let cap = Math.min(
    0.14,
    BASE_CAPYBARA_RATE +
      (flags(g, 92) ? 0.02 : 0) +
      (flags(g, 112) ? 0.04 : 0) +
      (natural && g.mod === "orange" ? 0.02 : 0),
  );
  let w = seq(7).map(/* 计算物种初始权重。参数：s。返回：调整后的权重值。 */ (s) => {
    let v =
      innWeight(g.lodge, s) *
      (flags(g, 93) && g.room?.includes(s) ? 1.35 : 1) *
      (flags(g, 113) && s === g.star ? 2 : 1) *
      (natural && g.mod === "dog" && s === world(g).local ? 1.6 : 1);
    GROUPS.forEach(/* 应用道具加权。参数：group、i。返回：无。 */ (group, i) => {
      if (flags(g, 61 + i * 3) && group.includes(s))
        v *= group.length === 1 ? 1.45 : 1.25;
    });
    return v;
  });
  let rest = 1 - cap,
    idx = seq(7),
    out = [];
  while (idx.length) {
    let sum = idx.reduce(/* 累加。参数：n、i。返回：可分配权重。 */ (n, i) => n + w[i], 0),
      over = idx.filter(/* 筛选超过上限的物种。参数：i。返回：是否匹配。 */ (i) => (rest * w[i]) / sum > 0.3);
    if (!over.length) {
      idx.forEach(/* 分摊剩余权重。参数：i。返回：赋入值。 */ (i) => (out[i] = (rest * w[i]) / sum));
      break;
    }
    over.forEach(/* 固定上限权重。参数：i。返回：无。 */ (i) => {
      out[i] = 0.3;
      rest -= 0.3;
    });
    idx = idx.filter(/* 筛选未封顶物种。参数：i。返回：是否匹配。 */ (i) => !over.includes(i));
  }
  return [...out, cap];
}
/** 按九宫格连线判定奖励。参数：board（盘面）、special（是否特殊召唤）、pair（是否启用配对规则）。返回：奖励与连线信息。 */
function score(board, special = false, pair = false) {
  const normals = [...new Set(board.filter(/* 筛选常规物种。参数：x。返回：是否匹配。 */ (x) => x !== 7))],
    groups = new Map(),
    lines = [];
  if (normals.length <= 1)
    return {
      lines: LINES,
      jackpot: true,
      awards: seq(8).map(/* 生成同色奖励。参数：无。返回：伙伴奖励对象。 */ () => ({
        s: normals[0] ?? 7,
        q: 4,
        lv: 1,
        k: 9,
        lines: 8,
      })),
    };
  for (const line of LINES) {
    const tray = [...new Set(line.map(
      /* 读取连线物种。参数：i。返回：格子中的物种编号。 */
      (i) => board[i]).filter(
        /* 筛选常规物种。参数：x。返回：是否匹配。 */
        (x) => x !== 7))];
    if (tray.length > 1) continue;
    let s = tray[0] ?? 7;
    if (!groups.has(s)) groups.set(s, []);
    groups.get(s).push(line);
    lines.push(line);
  }
  let awards = [];
  for (let [s, v] of groups) {
    let k =
      board.filter(/* 筛选相同物种。参数：a。返回：是否匹配。 */ (a) => s === a).length +
      (s === 7 ? 0 : new Set(v.flat().filter(/* 筛选卡皮巴拉格。参数：i。返回：是否匹配。 */ (i) => board[i] === 7)).size);
    awards.push({
      s,
      q: special ? [0, 1, 3, 4, 4, 4][k - 3] : Math.min(4, k - 3),
      k,
      lv: v.length >= 2 ? 1 + k - 3 : 1,
      lines: v.length,
    });
  }
  if (!awards.length && pair) {
    let ids = normals
      .map(
        /* 生成物种位置列表。参数：s。返回：匹配的下标数组。 */
        (s) => board.map(
          /* 生成对应格号。参数：x、i。返回：匹配时为下标，否则为-1。 */
          (x, i) => (x === s ? i : -1)).filter(
            /* 筛选有效格号。参数：i。返回：是否匹配。 */
            (i) => i >= 0))
      .filter(
        /* 筛选可配对组合。参数：x。返回：是否匹配。 */
        (x) =>
          x.length > 1 &&
          LINES.some(
            /* 检查连线交集。参数：l。返回：是否匹配。 */
            (l) => l.filter(
              /* 筛选属于组合的格子。参数：i。返回：是否匹配。 */
              (i) => x.includes(i)).length >= 2),
      )
      .sort(/* 按长度降序比较。参数：a、b。返回：排序差值。 */ (a, b) => b.length - a.length || a[0] - b[0]);
    if (ids.length) {
      lines.push(
        LINES.map(
          /* 取连线与首组的交集。参数：l（连线）。返回：重叠格列表。 */
          (l) => l.filter(
            /* 筛选首组内的格子。参数：i。返回：是否匹配。 */
            (i) => ids[0].includes(i))).find(
          /* 查找两格组合。参数：l。返回：是否匹配。 */
          (l) => l.length === 2,
        ),
      );
      awards.push({
        s: board[ids[0][0]],
        lv: 1,
        q: 1,
        k: 2,
        lines: 1,
        pair: true,
      });
    }
  }
  return { awards, lines };
}
/** 生成开局九宫格及职业分配。参数：g（旅程）。返回：初始盘面方案。 */
function firstBoard(g) {
  let types, jobs;
  if (g.guide) {
    types = [0, 2, 4];
    jobs = ["W0", "R0", "H0"];
  } else {
    do {
      types = [];
      let pool = weights(g).slice(0, 7);
      for (let j = 0; j < 3; j++) {
        let kind = weighted(g, pool, "draw");
        types.push(kind);
        pool[kind] = 0;
      }
    } while (!types.some(/* 检查可用前排物种。参数：s。返回：是否匹配。 */ (s) => [0, 1, 3, 6].includes(s)));
    do {
      jobs = types.map(/* 抽取随机基础职业。参数：s。返回：职业编码。 */ (s) => pick(g, POOL[s], "friend") + "0");
    } while (!jobs.some(/* 检查前排职业。参数：b。返回：是否匹配。 */ (b) => "WPF".includes(b[0])));
  }
  let col = randomInt(g, 2);
  return {
    jobs,
    board: seq(9).map(/* 生成开局格子物种。参数：i。返回：按行或列选取的物种编号。 */ (i) => types[col ? i % 3 : Math.floor(i / 3)]),
  };
}
/** 按优先级检查待用召唤。参数：g（旅程）。返回：下一次召唤类型或空值。 */
function nextRoll(g) {
  return g.clear === 0 && g.left
    ? "first"
    : g.left
      ? "normal"
      : g.special
        ? "boss"
        : g.free
          ? "free"
          : null;
}
/** 消耗召唤机会并将奖励加入队伍。参数：g（旅程）、bonus（是否额外召唤）。返回：召唤记录，条件不满足时为undefined。 */
function roll(g, bonus = false) {
  if (g.phase !== "inn" && g.phase !== "camp") return;
  let kind = bonus ? (g.lucky && !nextRoll(g) ? "lucky" : null) : nextRoll(g);
  if (!kind) return;
  let special = kind === "boss",
    nat = kind === "normal",
    first = kind === "first",
    fix = first ? firstBoard(g) : null,
    w = weights(g, special, nat),
    board,
    res,
    starter = false;
  do {
    board =
      fix?.board || seq(9).map(
        /* 按权重抽取物种。参数：无。返回：物种编号。 */
        () => weighted(g, w, bonus ? "bonus" : "draw"));
    if (g.guide && nat && g.clear === 4 && g.left >= 2) {
      board =
        g.left === 3
          ? [0, 0, 0, 1, 2, 3, 5, 6, 1]
          : [4, 4, 4, 2, 5, 3, 6, 4, 1];
      starter = true;
    }
    if (g.guide && special) board = [0, 0, 0, 0, 2, 1, 0, 6, 4];
    res = score(
      board,
      special,
      nat && g.left === 1 && !g.wins && flags(g, 111),
    );
  } while (bonus && !res.awards.length);
  let got = res.awards.map(
    /* 应用召唤加成并创建伙伴。参数：{ s, q, lv, pair }（物种、品质、等级和配对标志）、i（奖励下标）。返回：新伙伴。 */
    ({ s, q, lv, pair }, i) => {
    // 补线是独立的道具奖励，不占自然成线、风铃补摇和保底资格。
    if (!res.jackpot && (kind === "free" || (pair && flags(g, 91)))) lv += 4;
    if (!res.jackpot && nat && !pair) {
      if (s === 2 && flags(g, 69)) lv += 3;
      if (s === g.star && flags(g, 113)) lv += 3;
      if (!g.wins && regular(g).length < g.max && flags(g, 107)) lv += i ? 2 : 4;
      if (q === 1 && !g.firstRare && flags(g, 114)) {
        q = 2;
        lv += 2;
        g.firstRare = true;
      }
    }
    let job = fix?.jobs[i] || (starter && s === 4 ? "H0" : "");
    return makeHero(
      g,
      s,
      q,
      lv,
      job,
      special ? "特殊召唤" : bonus ? "保底召唤" : INNS[g.lodge],
    );
  });
  // 竿钓来的伙伴不产生新连线，也不消耗或领取自然盘的升品、等级奖励。
  if (nat && !g.wins && !res.jackpot && got.length && !res.awards[0].pair && flags(g, 138)) {
    const s = got[0].s;
    res.awards.push({ s, q: 1, lv: 1, k: 0, lines: 0, item: 138 });
    got.push(makeHero(g, s, 1, 1, "", ITEM[138].name));
  }
  if (first) {
    startSlots(g, got);
    g.left = 0;
  }
  if (special) {
    g.special = false;
    g.spHit = !!got.length;
    // 三次普通召唤和首领赠礼都落空才有保底，道具补召单独计算。
    g.lucky =
      !g.wins &&
      !g.spHit &&
      g.round.filter(/* 筛选普通召唤。参数：r。返回：是否匹配。 */ (r) => r.kind === "normal").length === 3;
  }
  if (nat) {
    g.left--;
    if (got.length && !res.awards[0].pair) g.wins++;
    if (g.mod) {
      // 只有普通召唤会消耗奇遇加成的次数。
      g.modLeft = (g.modLeft ?? g.left + 1) - 1;
      if (g.modLeft <= 0) {
        g.mod = null;
        g.modLeft = 0;
      }
    }
    if (!g.left) {
      if (!g.wins) {
        g.free = flags(g, 91);
        g.lucky = !g.special && !g.spHit;
      }
    }
  }
  if (bonus) g.lucky = false;
  if (kind === "free") g.free = false;
  let record = { board, kind, ...res, got: copy(got) };
  g.undo = null;
  g.board = record;
  g.round.push(record);
  if (res.jackpot) g.best.push(record);
  return record;
}


// core/events.js
// 抽取奇遇和候选道具只消耗事件随机流。
function prepareEvent(g) {
  g.pending = "event";
  const pool = seq(world(g).events.length).filter(i => !g.events.includes(i));
  g.event = pick(g, pool, "event");
  g.events.push(g.event);

  // 同品质优先匹配队内伙伴。同行的备战成员也能换上场或作为合成素材。
  function useful(id) {
    if (id === 121) return g.team.some(p => p.s === 7);
    if (id === 124) return g.team.some(p => ["F0", "S0"].includes(p.base));
    if (id === 125) return bench(g).length > 0;
    if (id >= 126 && id <= 130) return true;
    return g.team.some(p => itemApplies(id, p, g, g.team));
  }
  function sample(q) {
    return shuffle(g, itemPools[q].filter(id => !flags(g, id)), "event");
  }
  const pair = ids => ids.sort((a, b) => Number(useful(b)) - Number(useful(a))).slice(0, 2);
  // 前四个位置兼容旧档。重开页面不重抽，不补抽旧档缺少的第二件普通道具。
  g.prize = [...pair(sample(1)), sample(2)[0], ...pair(sample(0))];
}

const xpRoom = p => (200 - p.lv) * 100 - p.xp;

// 按固定总量分配，临近满级的伙伴先取能用的份额，余数给低等级伙伴。
function eventShares(g, reward) {
  let left = xpTenths(reward.shared || reward.low);
  const members = field(g).filter(p => xpRoom(p) > 0)
    .sort((a, b) => a.lv - b.lv || a.xp - b.xp || a.id - b.id);
  if (reward.low) members.splice(2);
  let capacity = members.reduce((sum, p) => sum + xpTenths(xpRoom(p)), 0);
  if (capacity < left) return [];
  const shares = [];
  for (let i = members.length - 1; i >= 0; i--) {
    const p = members[i], room = xpTenths(xpRoom(p));
    capacity -= room;
    // 照常按整点均分，其他人装不下的零头也分给当前伙伴。
    const share = Math.floor(left / 10 / (i + 1)) * 10;
    const xp = clamp(share, left - capacity, room);
    shares.push({ p, xp: xp / 10 });
    left -= xp;
  }
  return shares;
}

// 预览时就折算不能生效的奖励。满级或空阵时仍能完成两种委托。
function eventOffer(g, right) {
  const choices = world(g).events[g.event].choices;
  const choice = choices[right ? 1 : 0];
  let reward = EVENT_REWARDS[choice.reward];
  let targets = null, shares = null, goods = null, cost = 0;
  if (reward.skill) targets = g.team.filter(p => p.skills[0].lv + reward.skill <= 5);
  if (reward.xp) targets = g.team.filter(p => (!reward.hero || p.on) && xpRoom(p) >= reward.xp);
  if (reward.shared || reward.low) shares = eventShares(g, reward);
  if (reward.item != null) {
    const q = reward.item;
    goods = (g.prize || []).filter(id => ITEM[id]?.q === q && !flags(g, id));
    cost = PRICE[q] - EVENT_REWARDS.酬金.gold;
  }
  const species = reward.mod === "orange" ? 7 : world(g).local;
  const chance = reward.mod ? weights({ ...g, mod: reward.mod })[species] : null;
  if (targets?.length === 0 || shares?.length === 0 || goods?.length === 0 ||
      (reward.discount && g.discount) || (reward.mod && chance <= weights(g)[species])) {
    reward = right || choices[1].reward === "酬金" ? { gold: 2, leaf: 2 } : EVENT_REWARDS.酬金;
    targets = shares = goods = null;
    cost = 0;
  }
  const offer = { ...choice, ...reward, targets, shares, goods, cost, species, chance };
  offer.summary = eventSummary(offer);
  return offer;
}

// 按实际收益生成预告和履历，避免表格里的数字与结算不符。
function eventSummary(o) {
  const parts = [];
  if (o.gold) parts.push(o.gold + "金币");
  if (o.leaf) parts.push(o.leaf + "片纪念叶");
  if (o.discount) parts.push("下次付费刷新立减" + o.discount + "金币");
  if (o.mod) parts.push(`下3次普通召唤${SPEC[o.species]}单格${+(o.chance * 100).toFixed(2)}%`);
  if (o.recruit != null) parts.push(Q[o.recruit] + SPEC[o.species] + "加入备战");
  if (o.skill) parts.push("指定伙伴首格技能+" + o.skill + "级");
  if (o.xp) parts.push((o.hero ? "指定上阵伙伴" : "指定伙伴") + "+" + o.xp + "经验");
  if (o.hero) parts.push("下战该伙伴攻击+" + Math.round(o.hero * 100) + "%");
  if (o.shared) parts.push("上阵共享" + o.shared + "经验");
  if (o.low) parts.push("上阵等级最低" + o.shares.length + "人共得" + o.low + "经验");
  if (o.boon) {
    const { power, rate, shield } = o.boon;
    if (power) parts.push("下战全队攻击+" + Math.round(power * 100) + "%");
    if (rate) parts.push("下战全队攻速+" + Math.round(rate * 100) + "%");
    if (shield) parts.push(`下战全队开场${Math.round(shield * 100)}%生命盾${eventShieldSeconds(shield)}秒`);
  }
  if (o.cost) parts.push("花" + o.cost + "金币");
  if (o.goods) parts.push(IQ[o.item] + "道具" + (o.goods.length > 1 ? "二选一" : "「" + ITEM[o.goods[0]].name + "」"));
  return parts.join(" · ");
}

const eventShieldSeconds = shield => shield === 0.12 ? 6 : 4;

/** 校验背包并放入道具。参数：g（旅程）、id（道具编号）、replace（替换位置）、star（指定物种）。返回：是否获得道具。 */
function acquire(g, id, replace, star) {
  if (!ITEM[id] || flags(g, id) || (id === 113 && !seq(7).includes(star)))
    return false;
  if (g.items.length >= BAG_LIMIT) {
    let index = g.items.indexOf(replace);
    if (index < 0) return false;
    if (replace === 93) g.room = null;
    if (replace === 113) {
      g.star = null;
      g.newStar = false;
    }
    g.items.splice(index, 1);
  }
  g.items.push(id);
  if (id === 115) g.tickets++;
  if (id === 113) g.star = star;
  return true;
}
// 货架、确认页和实际扣款共用价格。刷新、取消和入袋失败都保留免单。
const purchasePrice = (g, id) => g.shopGift === "ready" ? 0 : PRICE[ITEM[id]?.q];

/** 购买指定货位并扣费。参数：g（旅程）、index（货位下标）、replace（替换位置）、star（指定物种）。返回：是否购买成功。 */
function purchase(g, index, replace, star) {
  const id = g.stock?.[index], price = purchasePrice(g, id);
  if (
    g.pending !== "shop" ||
    !id ||
    g.gold < price ||
    !acquire(g, id, replace, star)
  )
    return false;
  g.gold -= price;
  if (g.shopGift === "ready") g.shopGift = "used";
  g.stock[index] = null;
  return true;
}

/** 验证所有选择后一次性结算。取消换物或选错目标不会扣款或消耗奇遇。 */
function triggerEvent(g, right, heroId, itemId, replace) {
  if (g.pending !== "event" || ![false, true, 0, 1].includes(right)) return false;
  const offer = eventOffer(g, right);
  const p = unit(g, heroId);
  if (g.gold < offer.cost || (offer.targets && !offer.targets.includes(p))) return false;
  if (offer.goods && (!offer.goods.includes(itemId) || !acquire(g, itemId, replace))) return false;

  g.gold += (offer.gold || 0) - offer.cost;
  g.leaf += offer.leaf || 0;
  if (offer.discount) g.discount = offer.discount;
  if (offer.mod) {
    g.mod = offer.mod;
    g.modLeft = 3;
  }
  if (offer.skill) p.skills[0].lv += offer.skill;
  if (offer.xp) gain(p, offer.xp);
  if (offer.shares) for (const share of offer.shares) gain(share.p, share.xp);
  if (offer.hero) g.boon.hero = p.id;
  if (offer.boon) Object.assign(g.boon, offer.boon);

  let detail = offer.targets ? p.name : "";
  if (offer.recruit != null)
    detail = makeHero(g, offer.species, offer.recruit, 1, "", "旅途相遇").name;
  if (offer.goods && offer.goods.length > 1) detail = ITEM[itemId].name;
  const story = `「${world(g).events[g.event].name}」${offer.action}。${offer.ending}`;
  g.log.push(story + " " + offer.summary + (detail ? " · " + detail : ""));
  g.undo = null;
  g.pending = null;
  g.phase = "home";
  return true;
}


// core/trial.js
// 没有进行中的旅程时，为已解锁的单关挑战生成适级队伍。
function stageParty(map, n, lodge, seed) {
  let g = baseGame(seed, false, map, lodge);
  g.stage = n;
  g.clear = n - 1;
  g.phase = "camp";
  g.max = Math.min(8, 3 + Math.floor(g.clear / 5));
  g.left = 0;
  const lv = Math.max(1, 1 + Math.floor(g.clear * 2.35));
  let builds = [
    [0, "W2"],
    [2, "R1"],
    [4, "H1"],
    [3, "F2"],
    [5, "M1"],
    [1, "S1"],
    [6, "P2"],
    [2, "R2"],
    [7, "K1"],
  ];
  let points = [
    [0.48, 0.24],
    [0.2, 0.73],
    [0.76, 0.73],
    [0.23, 0.21],
    [0.47, 0.74],
    [0.88, 0.39],
    [0.68, 0.27],
    [0.12, 0.49],
    [0.49, 0.5],
  ];
  for (let i = 0; i < g.max + Number(g.max === 8); i++) {
    let [s, k] = builds[i],
      p = makeHero(
        g,
        s,
        Math.min(3, Math.floor(n / 8)),
        lv,
        k[0] + "0",
        "单关集结",
      );
    p.on = true;
    [p.x, p.y] = points[i];
    if (lv >= 10) advance(p, k);
    p.skills[0].lv = Math.min(4, 1 + Math.floor(g.clear / 10));
  }
  g.items = [55, 56, 57, 58, 59, 60].slice(0, Math.floor(g.clear / 5));
  return g;
}
