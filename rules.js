// 处理旅程、伙伴成长、召唤、合成和事件规则。由 tools/build.py 自动生成，请勿直接修改。
'use strict';

// core/shared.js
// 提供带种子的随机抽取、队伍特性判断和技能查询函数。
const SPEC = ["狗", "猫", "兔子", "狼", "狐狸", "猴子", "熊猫", "卡皮巴拉"],
  POOL = ["WP", "SF", "RS", "WF", "MH", "RM", "PH", "K"];
const RACIAL = [
  "忠诚 · 替附近受伤的伙伴分担20%直接伤害",
  "灵巧 · 直接攻击闪避率增加10%",
  "敏捷 · 攻速增加16%",
  "群猎 · 追击同伴的目标增伤16%",
  "聪慧 · 主动技能冷却缩短10%",
  "模仿 · 每8秒模仿同伴主动技能首段的40%",
  "厚实 · 受到的伤害降低12%",
  "情绪稳定 · 缩短附近伙伴20%异常时间",
];
const Q = ["普通", "稀有", "史诗", "传奇", "梦幻"],
  PAY = [1, 2, 3, 5, 8],
  LEVEL = [1, 2, 3, 5, 10],
  IQ = ["普通", "稀有", "传奇", "梦幻"],
  PRICE = [4, 8, 15, 24];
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
const copy = (v) => JSON.parse(JSON.stringify(v)),
  seq = (n) => Array.from({ length: n }, (_, i) => i),
  clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const idOf = (p) => p.path || p.base,
  skillOf = (p) => SK[idOf(p)],
  range = (p) => skillOf(p).dist || BASE[p.base][4],
  front = (p) => "WPF".includes(p.base[0]),
  canUp = (p) => p.lv >= 10 && !p.path;
function rnd(o, key) {
  let a = (o[key] = (o[key] + 0x6d2b79f5) >>> 0);
  a = Math.imul(a ^ (a >>> 15), a | 1);
  a ^= a + Math.imul(a ^ (a >>> 7), a | 61);
  return ((a ^ (a >>> 14)) >>> 0) / 4294967296;
}
function randomInt(g, n, k = "draw") {
  return Math.floor(rnd(g.rng, k) * n);
}
function pick(g, a, k) {
  return a[randomInt(g, a.length, k)];
}
function shuffle(g, a, k) {
  a = [...a];
  for (let i = a.length - 1; i; i--) {
    let j = randomInt(g, i + 1, k);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function weighted(g, w, k) {
  let v = rnd(g.rng, k) * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < w.length; i++) if ((v -= w[i]) < 0) return i;
  return w.length - 1;
}
function flags(g, idx) {
  return g.items.includes(idx);
}
function affinity(g, s, kind) {
  return g.items.some(
    (i) =>
      i >= 61 &&
      i <= 90 &&
      (i - 61) % 3 === kind &&
      GROUPS[Math.floor((i - 61) / 3)].includes(s),
  );
}

// Passive skills have independent IDs without adding phantom professions to the album.
for (const [id, skill] of Object.entries(SK)) {
  if (skill.passive)
    Object.defineProperty(SK, id + "p", { value: skill.passive });
}
function nativeCount(p) {
  return p.path ? 2 : 1;
}
const passiveId = (p) => (p.path ? p.passiveId || p.path + "p" : null);
const skillTier = (p, id) =>
  p.path && id.slice(0, 2) === p.path ? tier(p) : 1;
function skillList(p) {
  return p.path
    ? [
        p.skills[0],
        { id: passiveId(p), lv: p.passiveLv || 1 },
        ...p.skills.slice(1),
      ]
    : p.skills;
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
  [0, 3],
  [4, 5],
  [2, 5],
];
const index30 = (stage) => ((stage - 1) % 30) + 1;
const isBoss = (stage) => stage > 0 && stage % 5 === 0;
const tier = (p) => (!p.path ? 0 : p.lv >= 50 ? 3 : p.lv >= 30 ? 2 : 1);
const role = (p) => skillOf(p)[["job", "job", "up", "final"][tier(p)]];
const world = (g) => WORLDS[g.map];
const encounter = (g) => g.encounters[index30(g.stage) - 1];
const bossCode = (g) => encounter(g).waves[0].find((k) => /^[SB]/.test(k));
const rangedEnemy = (k) =>
  ["E03", "E05", "E07", "E08", "E09", "E12", "E14"].includes(k);
function innWeight(id, s) {
  let set = INN_GROUP[id] || [];
  return set.length === 0
    ? 0.132
    : set.length === 1
      ? set.includes(s)
        ? 0.204
        : 0.12
      : set.includes(s)
        ? 0.18
        : 0.1128;
}
function unlockedInn(db, i) {
  if (!i) return true;
  if (i === 1) return db.records[1] >= 10;
  if (i <= 7) return db.records[i - 1] >= 30;
  let job = ["W", "M", "R"][i - 8];
  return [1, 2, 3].every((n) => db.found.jobs.includes(job + n));
}
// Generate a full chapter in advance. The enemy stream is isolated from all other draws.
function buildChapter(g, endless = false) {
  const mini = shuffle(g, ["S1", "S2", "S3", "S4", "S5"], "enemy");
  function group(stage, count) {
    const size = endless
      ? 15
      : stage < 4
        ? 4
        : stage <= 10
          ? 8
          : stage <= 20
            ? 12
            : 15;
    const choices = seq(size).map((i) => "E" + String(i + 1).padStart(2, "0"));
    const list = [];
    for (let i = 0; i < count; i++) {
      let valid = choices.filter(
        (k) =>
          list.filter((x) => x === k).length < 2 &&
          (!rangedEnemy(k) ||
            (i > 0 && list.filter(rangedEnemy).length < Math.floor(count / 2))),
      );
      list.push(pick(g, valid, "enemy"));
    }
    return list;
  }
  return seq(30).map((i) => {
    const n = i + 1;
    let waves;
    if (n % 10 === 0) waves = [["B" + n / 10]];
    else if (n % 5 === 0) waves = [[...group(n, 2), mini.pop()]];
    else
      waves = seq([1, 2, 2, 3][i % 5]).map(() =>
        group(n, endless ? 4 : 2 + Math.floor(i / 10)),
      );
    return { waves, seed: randomInt(g, 0x7fffffff, "enemy") };
  });
}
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
function win(g, units) {
  if (
    g.phase !== "battle" ||
    g.battle?.result === "fail" ||
    g.clear === g.stage
  )
    return false;
  const boss = isBoss(g.stage);
  const gold = boss ? (g.stage % 10 ? 6 : 10) : 3 + Number(flags(g, 94)),
    xp = boss ? 280 : 210;
  g.clear = g.stage;
  g.gold += gold;
  g.undo = null;
  g.phase = "win";
  g.last = { gold, xp, levels: {} };
  const poorest = field(g)
    .sort((a, b) => a.lv - b.lv || a.id - b.id)
    .slice(0, 2);
  for (const p of field(g)) {
    const u = units?.find((a) => a.id === p.id);
    g.last.levels[p.id] = p.lv;
    gain(p, xp + (flags(g, 99) && poorest.includes(p) ? 50 : 0));
    p.dmg += u?.dmg || 0;
    p.kills += u?.kills || 0;
    g.kills += u?.kills || 0;
  }
  if (boss) g.max = Math.min(8, g.max + 1);
  if (!(g.stage % 10)) {
    if (flags(g, 115)) g.tickets++;
    if (flags(g, 113)) g.newStar = true;
  }
  return true;
}
function toNext(g) {
  if (g.phase !== "win") return;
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
    shopRoll(g);
  }
}
function shopRoll(g) {
  const stock = [];
  // Free trials can visit before clearing the first stage.
  const segment = Math.floor((index30(Math.max(1, g.clear)) - 1) / 10);
  const table = [
    [65, 29, 5, 1],
    [48, 36, 13, 3],
    [32, 40, 21, 7],
  ][segment];
  for (let j = 0; j < 4; j++) {
    let sets = seq(4).map((q) =>
      seq(120)
        .map((i) => i + 1)
        .filter((k) => ITEM[k].q === q && !flags(g, k) && !stock.includes(k)),
    );
    let w = table.map((n, i) => (sets[i].length ? n : 0));
    if (j === 3 && !stock.some((k) => ITEM[k].q < 2) && (w[0] || w[1]))
      w[2] = w[3] = 0;
    if (!w.some(Boolean)) break;
    stock.push(pick(g, sets[weighted(g, w, "shop")], "shop"));
  }
  g.stock = stock;
}
function refreshCost(g) {
  return (!g.refresh && flags(g, 95)) || g.tickets
    ? 0
    : Math.max(0, (g.refresh + 1) * 2 - (g.discount || 0));
}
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
const field = (g) => g.team.filter((p) => p.on),
  regular = (g) => field(g).filter((p) => p.s !== 7),
  bench = (g) => g.team.filter((p) => !p.on);
const unit = (g, id) => g.team.find((p) => p.id === +id),
  capable = (g, p) =>
    p.s === 7 ? !field(g).some((a) => a.s === 7) : regular(g).length < g.max;
function makeHero(g, s, q = 0, lv = 1, job = "", source = "摇铃") {
  let available = NAMES[s].filter((n) => !g.team.some((a) => a.name === n));
  let name = pick(g, available.length ? available : NAMES[s], "friend");
  if (!available.length) {
    let j = 2;
    while (g.team.some((a) => a.name === name + j)) j++;
    name += j;
  }
  let base = job || pick(g, POOL[s], "friend") + "0",
    t = weighted(g, [65, 27, 7, 1], "friend");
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
    tal: [1, 61, 91, 101][t] + randomInt(g, [60, 30, 10, 3][t], "friend"),
    on: false,
    log: ["第" + g.stage + "关 · " + source + "加入"],
    dmg: 0,
    kills: 0,
  };
  g.team.push(p);
  positionBench(g, p);
  return p;
}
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
    ([x, y]) =>
      !bench(g).some(
        (a) => p !== a && Math.hypot(x - a.x, (y - a.y) * 0.43) < 0.16,
      ),
  );
  [p.x, p.y] = avail || [
    0.16 + ((g.no * 117) % 700) / 1000,
    0.32 + ((g.no * 37) % 390) / 1000,
  ];
}
function startSlots(g, units) {
  let first = units.find(front);
  [first, ...units.filter((p) => p !== first)].forEach((p, i) => {
    p.on = true;
    [p.x, p.y] = [
      [0.5, 0.245],
      [0.218, 0.712],
      [0.78, 0.712],
    ][i];
  });
}
function gain(p, xp) {
  let e = p.xp + xp;
  p.lv = Math.min(200, p.lv + Math.floor(e / 100));
  p.xp = p.lv === 200 ? 0 : e % 100;
}
function pathOptions(p) {
  return seq(p.base === "K0" ? 2 : 3).map((i) => p.base[0] + (i + 1));
}
function advance(p, path) {
  if (!canUp(p) || !pathOptions(p).includes(path)) return false;
  p.path = path;
  p.passiveId = path + "p";
  p.skills[0].id = path;
  let conflict = p.skills.findIndex((a, i) => i && a.id === path);
  if (conflict > 0)
    p.skills[0].lv = Math.min(
      5,
      p.skills[0].lv + p.skills.splice(conflict, 1)[0].lv,
    );
  let same = p.skills.findIndex((a, i) => i && a.id === path + "p");
  p.passiveLv = same > 0 ? Math.min(5, 1 + p.skills.splice(same, 1)[0].lv) : 1;
  p.log.push("一转 · 成为" + role(p));
  return true;
}
function fuseBase(g, a, b) {
  let p = copy(a),
    reward =
      LEVEL[b.q] +
      Number(affinity(g, b.s, 2)) +
      (!g.mergeUsed && b.q > 0 && flags(g, 120) ? 2 : 0);
  p.lv = Math.min(200, Math.max(p.lv + reward, Math.floor(b.lv * 0.8)));
  p.q = Math.max(p.q, b.q);
  return p;
}
// A token is an index in the two original skill lists (0–5 and 6–11).
// The editor only moves tokens. Levels are read from the heroes on preview
// and commit, so a cancelled drag or modified option cannot mint a skill.
function fusionRows(a, b) {
  const side = (p, base) =>
    seq(6).map((i) => (skillList(p)[i] ? [i + base] : []));
  return { rows: [side(a, 0), side(b, 6)], talent: false };
}
function sourceSkill(a, b, ref) {
  if (!Number.isInteger(ref) || ref < 0 || ref >= 12) return;
  return skillList(ref < 6 ? a : b)[ref % 6];
}
function plan(g, a, b, opt = {}) {
  const p = fuseBase(g, a, b);
  const invalid = (err) => ({ p, err });
  let rows = opt.rows;
  // Simulation scripts may ask to learn just one specific skill.
  if (!rows) {
    rows = fusionRows(a, b).rows;
    if (opt.learn) {
      const src = skillList(b).findIndex((s) => s.id === opt.learn);
      const same = skillList(a).findIndex((s) => s.id === opt.learn);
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
      (r) =>
        !Array.isArray(r) ||
        r.length !== 6 ||
        r.some((slot) => !Array.isArray(slot)),
    ) ||
    (!a.path && !rows[0][0].includes(0))
  )
    return invalid("本职技能锁定");
  const all = rows.flat(2);
  if (
    all.length !== skillList(a).length + skillList(b).length ||
    new Set(all).size !== all.length ||
    all.some((i) => !sourceSkill(a, b, i))
  )
    return invalid("技能来源有误");
  if (a.path) {
    const [active, passive] = rows[0].map(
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
    const parts = slot.map((i) => sourceSkill(a, b, i));
    const id = parts[0].id;
    if (parts.some((s) => s.id !== id) || skills.some((s) => s.id === id))
      return invalid("请把同名技能拖到一起升级");
    const level = parts.reduce((sum, s) => sum + s.lv, 0);
    skills.push({ id, lv: Math.min(5, level) });
    if (slot.some((i) => i >= 6)) acquired.push(SK[id].name);
    if (level > 5) overflow.push({ id, amount: level - 5 });
  }
  if (a.path) {
    const chosen = skills.splice(1, 1)[0];
    p.passiveId = chosen.id;
    p.passiveLv = chosen.lv;
  }
  p.skills = skills;
  if (opt.talent) p.tal = b.tal;
  if (b.q === 4 && b.s !== a.s) p.sub = b.s;
  return { p, err: "", learn: acquired.join("、"), overflow };
}
// Both drag directions address the same two cells. A stacked skill can be
// split back onto a vacant lower cell before confirmation.
function swapFusionSkill(a, b, rows, upper, lower) {
  const top = rows[0][upper],
    bottom = rows[1][lower];
  if (!top || !bottom || upper >= Math.max(a.q, b.q) + nativeCount(a))
    return "该技能栏尚未解锁";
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
    rows[0].some((s) => s.length && read(s[0]).id === read(bottom[0]).id)
  )
    return "请拖到上排的同名技能上升级";
  [rows[0][upper], rows[1][lower]] = [bottom, top];
  return "";
}
function canLose(g, p) {
  return !p.on || p.s === 7 || regular(g).length > 1;
}
function retire(g, p, reason) {
  g.team = g.team.filter((x) => x.id !== p.id);
  p.log.push(reason);
  g.retired.push(p);
  g.log.push(p.name + " · " + reason);
}
function merge(g, aid, bid, opt) {
  let a = unit(g, aid),
    b = unit(g, bid);
  if (!a || !b || a === b || !canLose(g, b)) return false;
  let { p, err, learn } = plan(g, a, b, opt);
  if (err) return false;
  p.log.push(
    "第" +
      g.stage +
      "关 · " +
      b.name +
      "传承" +
      (learn || "经验") +
      "，升至 Lv." +
      p.lv,
  );
  g.team[g.team.indexOf(a)] = p;
  retire(g, b, "向" + a.name + "传承后回店");
  g.mergeUsed = true;
  return true;
}
function backPay(g, p) {
  return PAY[p.q] + (flags(g, 96) && !g.returnUsed ? 2 : 0);
}
function backInn(g, p) {
  if (!canLose(g, p)) return false;
  g.gold += backPay(g, p);
  g.returnUsed = true;
  retire(g, p, "回到" + INNS[g.lodge]);
  return true;
}
function stats(p, g) {
  let [hp, atk, arm, mr, d, cd] = BASE[p.base],
    x = p.lv - 1,
    dist = range(p),
    on = field(g);
  let v = [0, 0, 0, 0, 0, 0];
  for (let i of g.items)
    if (i <= 60) {
      let j = Math.floor((i - 1) / 6),
        type = (i - 1) % 6;
      if (
        (j === p.s && j < 7) ||
        (j === 7 && dist < 3) ||
        (j === 8 && dist >= 3) ||
        j === 9
      )
        v[type] += (
          j === 9
            ? [0.07, 0.06, 0.07, 10, 10, 0.07]
            : [0.16, 0.14, 0.16, 22, 22, 0.16]
        )[type];
    }
  let lower = flags(g, 109) && p.q < 2 ? 0.15 : 0;
  let full = flags(g, 97) && regular(g).length === g.max ? 0.12 : 0;
  let resonance =
    flags(g, 117) && new Set(regular(g).map((p) => p.s)).size >= 5 ? 0.15 : 0;
  let many = flags(g, 103) && new Set(on.map((p) => p.base)).size >= 3;
  return {
    max: Math.floor(hp * (1 + 0.055 * x) * (1 + v[0] + lower + full)),
    power: Math.floor(
      atk *
        (1 + 0.042 * x) *
        (1 +
          v[1] +
          lower +
          resonance +
          (g.boon?.power || 0) +
          (g.boon?.hero === p.id ? 0.2 : 0)),
    ),
    arm: arm + Math.floor(x / 4) + v[3],
    mr: mr + Math.floor(x / 4) + v[4],
    speed: v[2] + resonance + (g.boon?.rate || 0) + (many ? 0.1 : 0),
    walk:
      (dist >= 3 ? 2.2 : "SF".includes(p.base[0]) ? 3.2 : 2.5) *
      (many ? 1.2 : 1),
    dist,
    cd,
    initShield: v[5],
  };
}


// core/summons.js
// 判断剩余召唤类型，计算权重并生成首盘和后续召唤结果。
function weights(g, special = false, natural = true) {
  if (special) return [...Array(7).fill(106 / 875), 133 / 875];
  let cap = Math.min(
    0.14,
    0.076 +
      (flags(g, 92) ? 0.02 : 0) +
      (flags(g, 112) ? 0.04 : 0) +
      (natural && g.mod === "orange" ? 0.02 : 0),
  );
  let w = seq(7).map((s) => {
    let v =
      innWeight(g.lodge, s) *
      (flags(g, 93) && g.room?.includes(s) ? 1.35 : 1) *
      (flags(g, 113) && s === g.star ? 2 : 1) *
      (natural && s === world(g).local && g.mod === "dog" ? 1.6 : 1);
    GROUPS.forEach((group, i) => {
      if (flags(g, 61 + i * 3) && group.includes(s))
        v *= group.length === 1 ? 1.5 : 1.25;
    });
    return v;
  });
  let rest = 1 - cap,
    idx = seq(7),
    out = [];
  while (idx.length) {
    let sum = idx.reduce((n, i) => n + w[i], 0),
      over = idx.filter((i) => (rest * w[i]) / sum > 0.3);
    if (!over.length) {
      idx.forEach((i) => (out[i] = (rest * w[i]) / sum));
      break;
    }
    over.forEach((i) => {
      out[i] = 0.3;
      rest -= 0.3;
    });
    idx = idx.filter((i) => !over.includes(i));
  }
  return [...out, cap];
}
function score(board, special = false, pair = false) {
  const normals = [...new Set(board.filter((x) => x !== 7))],
    groups = new Map(),
    lines = [];
  if (normals.length <= 1)
    return {
      lines: LINES,
      jackpot: true,
      awards: seq(8).map(() => ({
        s: normals[0] ?? 7,
        q: 4,
        lv: 1,
        k: 9,
        lines: 8,
      })),
    };
  for (const line of LINES) {
    const tray = [...new Set(line.map((i) => board[i]).filter((x) => x !== 7))];
    if (tray.length > 1) continue;
    let s = tray[0] ?? 7;
    if (!groups.has(s)) groups.set(s, []);
    groups.get(s).push(line);
    lines.push(line);
  }
  let awards = [];
  for (let [s, v] of groups) {
    let k =
      board.filter((a) => s === a).length +
      (s === 7 ? 0 : new Set(v.flat().filter((i) => board[i] === 7)).size);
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
      .map((s) => board.map((x, i) => (x === s ? i : -1)).filter((i) => i >= 0))
      .filter(
        (x) =>
          x.length > 1 &&
          LINES.some((l) => l.filter((i) => x.includes(i)).length >= 2),
      )
      .sort((a, b) => b.length - a.length || a[0] - b[0]);
    if (ids.length) {
      lines.push(
        LINES.map((l) => l.filter((i) => ids[0].includes(i))).find(
          (l) => l.length === 2,
        ),
      );
      awards.push({
        s: board[ids[0][0]],
        lv: 1,
        q: 0,
        k: 2,
        lines: 1,
        pair: true,
      });
    }
  }
  return { awards, lines };
}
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
    } while (!types.some((s) => [0, 1, 3, 6].includes(s)));
    do {
      jobs = types.map((s) => pick(g, POOL[s], "friend") + "0");
    } while (!jobs.some((b) => "WPF".includes(b[0])));
  }
  let col = randomInt(g, 2);
  return {
    jobs,
    board: seq(9).map((i) => types[col ? i % 3 : Math.floor(i / 3)]),
  };
}
function nextRoll(g) {
  return g.clear === 0 && !g.lab && g.left
    ? "first"
    : g.left
      ? "normal"
      : g.special
        ? "boss"
        : g.free
          ? "free"
          : null;
}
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
      fix?.board || seq(9).map(() => weighted(g, w, bonus ? "bonus" : "draw"));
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
  let got = res.awards.map(({ s, q, lv, pair }, i) => {
    if (!res.jackpot && nat && !pair) {
      if (!g.wins && !i && regular(g).length < g.max && flags(g, 107)) lv += 3;
      if (q === 1 && !g.firstRare && flags(g, 114)) {
        q = 2;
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
  if (first) {
    startSlots(g, got);
    g.left = 0;
  }
  if (special) {
    g.special = false;
    g.spHit = !!got.length;
    // An isolated lab draw never creates an ad entitlement. The item draw
    // after three misses stays available even if the chief draw succeeded.
    g.lucky =
      !g.wins &&
      !g.spHit &&
      g.round.filter((r) => r.kind === "normal").length === 3;
  }
  if (nat) {
    g.left--;
    if (got.length) g.wins++;
    if (g.mod) {
      // A choice made after the automatic draw still applies to three natural summons.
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
// 生成奇遇选项，处理购买、获取道具和事件结算。
// Keep prompts and resolved choices on the same predicates.
function prepareEvent(g) {
  g.pending = "event";
  g.event = pick(
    g,
    seq(10).filter((n) => !g.events.includes(n)),
    "event",
  );
  g.events.push(g.event);
  const sample = (from, n) =>
    shuffle(
      g,
      seq(n)
        .map((i) => from + i)
        .filter((i) => !flags(g, i)),
      "event",
    );
  g.prize = [
    ...sample(61, 30).slice(0, 2),
    sample(91, 20)[0],
    sample(1, 60)[0],
  ];
}
function eventOffer(g, right) {
  let n = g.event,
    m = g.map,
    targets = null,
    goods = null;
  let cost = right ? [0, 3, 0, 0, 4, 0, 8, 0, 0, 6][n] : 0;
  if (n === 1 && right) goods = g.prize.slice(0, 2);
  if (n === 4 && right) targets = g.team.filter((p) => p.skills[0].lv < 5);
  if (n === 5) {
    if (right) goods = [g.prize[3]];
    else targets = g.team;
  }
  if (n === 6 && right) goods = [g.prize[2]];
  if (n === 7 && right) {
    targets = g.team.filter((p) => canLose(g, p));
    if (m === 3) goods = [g.prize[0]];
  }
  if (n === 3) {
    if (!right && m === 6) goods = [g.prize[3]];
    if (right) {
      cost = { 6: 4, 9: 2, 10: 6 }[m] || 0;
      if ([2, 4, 7, 8, 9, 10].includes(m))
        targets = g.team.filter(
          (p) =>
            ({
              2: p.s !== 7,
              4: [0, 6].includes(p.s),
              7: true,
              8: ["R0", "M0"].includes(p.base),
              9: true,
              10: tier(p) === 3 && p.skills[0].lv < 5,
            })[m],
        );
    }
  }
  return { cost, targets, goods };
}
function acquire(g, id, replace, star) {
  if (!ITEM[id] || flags(g, id) || (id === 113 && !seq(7).includes(star)))
    return false;
  if (g.items.length >= 8) {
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
  if (id === 113) g.star = star;
  return true;
}
function purchase(g, index, replace, star) {
  let id = g.stock?.[index],
    price = PRICE[ITEM[id]?.q];
  if (
    g.pending !== "shop" ||
    !id ||
    g.gold < price ||
    !acquire(g, id, replace, star)
  )
    return false;
  g.gold -= price;
  g.stock[index] = null;
  return true;
}
function triggerEvent(g, right, heroId, itemId, replace) {
  if (g.pending !== "event") return false;
  const offer = eventOffer(g, right),
    p = unit(g, heroId),
    m = g.map,
    n = g.event;
  if (g.gold < offer.cost || (offer.targets && !offer.targets.includes(p)))
    return false;
  if (
    offer.goods &&
    (!offer.goods.includes(itemId) || !acquire(g, itemId, replace))
  )
    return false;
  g.gold -= offer.cost;
  const all = (xp) => field(g).forEach((z) => gain(z, xp)),
    low = (xp, count = 1) =>
      field(g)
        .sort((a, b) => a.lv - b.lv || a.id - b.id)
        .slice(0, count)
        .forEach((z) => gain(z, xp));
  const pay = (x, y = 0) => {
      g.gold += x;
      g.leaf += y;
    },
    discount = () => (g.discount = 2);
  switch (n) {
    case 0:
      if (right) {
        g.mod = "dog";
        g.modLeft = 3;
      } else pay(4);
      break;
    case 1:
      if (!right) pay(2, 1);
      break;
    case 2:
      if (right) makeHero(g, world(g).local, 0, 1, "", "旅途相遇");
      else pay(3);
      break;
    case 3:
      if (right)
        switch (m) {
          case 1:
            low(200);
            break;
          case 2:
            gain(p, 160);
            break;
          case 3:
            low(110, 2);
            break;
          case 4:
            gain(p, 240);
            break;
          case 5:
            low(150);
            discount();
            break;
          case 6:
            g.boon.heal = 0.4;
            break;
          case 7:
            gain(p, 100);
            g.boon.hero = p.id;
            break;
          case 8:
            gain(p, 260);
            break;
          case 9:
            gain(p, 200);
            break;
          case 10:
            p.skills[0].lv++;
            break;
        }
      else
        switch (m) {
          case 1:
            all(50);
            break;
          case 2:
            all(40);
            pay(1);
            break;
          case 3:
            g.boon.shield = 0.12;
            break;
          case 4:
            all(40);
            break;
          case 5:
            pay(4);
            break;
          case 6:
            break;
          case 7:
            pay(3);
            break;
          case 8:
            all(45);
            break;
          case 9:
            low(90, 2);
            break;
          case 10:
            all(55);
            break;
        }
      break;
    case 4:
      if (right) p.skills[0].lv++;
      else pay(0, 2);
      break;
    case 5:
      if (!right) gain(p, 120);
      break;
    case 6:
      if (!right) pay(5);
      break;
    case 7:
      if (right) {
        backInn(g, p);
        pay(
          [0, 6, 4, 0, 7, 5, 0, 3, 5, 4, 4][m],
          [0, 0, 1, 0, 0, 0, 0, 2, 1, 0, 0][m],
        );
        if (m === 5 || m === 9) discount();
        if (m === 6 || m === 10) all(m === 6 ? 50 : 35);
      } else {
        pay(
          [0, 3, 0, 4, 0, 2, 0, 3, 0, 0, 0][m],
          [0, 0, 2, 0, 0, 1, 2, 0, 0, 3, 2][m],
        );
        if (m === 4) g.boon.power = 0.1;
        if (m === 8) g.boon.rate = 0.12;
      }
      break;
    case 8:
      if (right) {
        g.mod = "orange";
        g.modLeft = 3;
      } else g.boon.shield = 0.15;
      break;
    case 9:
      if (right) makeHero(g, world(g).local, 1, 1, "", "旅途相遇");
      else {
        pay(4);
        discount();
      }
      break;
  }
  const row = world(g).events[n];
  g.log.push(row[0] + " · " + row[right ? 3 : 2]);
  g.pending = null;
  g.phase = "home";
  return true;
}


// core/trial.js
// 创建用于指定关卡演练的旅程状态。
// Test expedition never contributes to campaign unlocks or currency.
function trialGame(map, n, lodge, seed, legend = false) {
  let g = baseGame(seed, false, map, lodge);
  g.stage = n;
  g.clear = n - 1;
  g.lab = true;
  g.until = 0;
  g.phase = "camp";
  g.max = Math.min(8, 3 + Math.floor(g.clear / 5));
  g.left = 0;
  g.gold = 100;
  let lv = legend ? 60 : Math.max(1, 1 + Math.floor(g.clear * 2.35));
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
  if (legend) g.max = 8;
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
        legend ? 4 : Math.min(3, Math.floor(n / 8)),
        lv,
        k[0] + "0",
        "演练集结",
      );
    p.on = true;
    [p.x, p.y] = points[i];
    if (lv >= 10) advance(p, k);
    p.skills[0].lv = legend ? 5 : Math.min(4, 1 + Math.floor(g.clear / 10));
  }
  if (!legend)
    g.items = [55, 56, 57, 58, 59, 60].slice(0, Math.floor(g.clear / 5));
  return g;
}
