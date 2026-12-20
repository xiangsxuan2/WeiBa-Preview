// 创建战场，推进单位行动和技能效果并判定胜负。由 tools/build.py 自动生成，请勿直接修改。
'use strict';

// combat/status.js
// 处理减速、打断、控制、光环和倒地触发效果。
// Inherited skills keep their level. Only the equipped class gets branch upgrades.
const rank = (u, k) => (u.path === k ? tier(u) : 0);
const impairments = [
  "stun",
  "cc",
  "mute",
  "taunt",
  "dark",
  "slow",
  "frail",
  "mist",
  "rot",
  "weak",
  "exposed",
  "shred",
  "chill",
  "hexPower",
  "hexRate",
  "hexGuard",
];
const debuffs = (b, v) => impairments.filter((k) => v[k] > b.t);
function clean(b, v, n) {
  let keys = debuffs(b, v).slice(0, n);
  keys.forEach((k) => (v[k] = 0));
  return keys.length;
}
function slow(b, v, q, d) {
  if (v.immune > b.t) return;
  if (!(v.slow > b.t) || v.slowBy < q) v.slowBy = q;
  v.slow = Math.max(v.slow || 0, b.t + Math.ceil(d * (v.resist || 1)));
}
function expose(b, v, q) {
  v.exposure = v.exposed > b.t ? Math.max(q, v.exposure) : q;
  v.exposed = b.t + 60;
}
function interrupt(b, u) {
  let before = b.warnings.length;
  b.warnings = b.warnings.filter(
    (w) => w.id !== u.id || !["S4", "S5", "B2"].includes(w.code),
  );
  return b.warnings.length < before;
}
function control(b, u, key, length) {
  if (
    !alive(u) ||
    u.immune > b.t ||
    (u.big && key === "taunt") ||
    (u.recent > b.t && u.lastCC <= b.t)
  )
    return false;
  if (u.tal === 98 && !u.iron) {
    u.iron = b.t + 100;
    return false;
  }
  let d = Math.max(
    1,
    Math.round(length * (u.big ? 0.25 : u.boss ? 0.5 : 1) * (u.resist || 1)),
  );
  u[key] = Math.max(u[key] || 0, b.t + d);
  u.controlled = true;
  u.lastCC = Math.max(u.lastCC || 0, u[key]);
  u.recent = u.lastCC + 10;
  if (key === "stun" || key === "mute") {
    interrupt(b, u);
    u.casting = null;
  }
  return true;
}
function advancedAuras(b, u, friends) {
  let t = b.t,
    neighbors = within(u, 3, friends);
  u.resist = 1 - 0.2 * Math.max(...neighbors.map((p) => bonus(p, 7)), 0);
  if (u.iron > t) {
    u.armor += 30;
    u.res += 30;
  }
  if (u.combo > t) u.rate += u.comboBy;
  const focus =
    passiveValue(u, "W2") *
    live(b, true).filter((e) => e.target === u.id).length;
  u.armor += focus;
  u.res += focus;
  u.reduction += classAura(u, friends, "P1");
  u.damageAura = classAura(u, friends, "P2");
  u.rate += classAura(u, friends, "K1");
}
function onDefeated(b, v) {
  if (v.code === "E15") warn(b, v, "E15", spot(v), 1.5);
  fx(b, "down", v, null, "", 9);
}


// combat/fighters.js
// 创建战场和战斗单位，结算伤害、治疗与护盾，记录声画效果。
// A battle is a deterministic clock. The renderer only consumes units and short-lived cues.
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
  ratio = (a) => a.hp / a.max;
const by = (list, f) =>
  [...list].sort((a, b) => f(a) - f(b) || a.hp - b.hp || a.id - b.id);
const near = (a, list) => by(list, (b) => gap(a, b)),
  within = (o, r, list) => list.filter((t) => gap(o, t) <= r + 0.0001);
const crowd = (a, list, r) =>
  by(near(a, list), (b) => -within(b, r, list).length * 100 + gap(a, b))[0];
const spot = (a) => ({ x: a.x, y: a.y });
function lineTo(a, b, d) {
  let f = d / Math.max(0.001, gap(a, b));
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
}
function inline(a, b, t, width) {
  let dx = b.x - a.x,
    dy = b.y - a.y,
    len = Math.max(0.001, Math.hypot(dx, dy)),
    u = ((t.x - a.x) * dx + (t.y - a.y) * dy) / len;
  return (
    u >= -0.05 &&
    u <= len + 0.15 &&
    Math.abs((t.x - a.x) * dy - (t.y - a.y) * dx) <= width * 0.5 * len
  );
}
const alive = (u) => u && u.hp > 0,
  knows = (u, k) => u.skills.find((s) => s.id === k)?.lv || 0;
const bonus = (a, k) =>
  a.s === k ? (a.q === 4 ? 1.5 : 1) : a.sub === k ? 1 : 0;
const guard = (u) => u.sh.reduce((n, x) => n + x.n, 0),
  boost = (n) => 1 + 0.15 * (n - 1),
  buff = (n) => 1 + 0.08 * (n - 1);
function battle(g) {
  let stage = g.stage,
    e = encounter(g),
    b = {
      stage,
      map: g.map,
      boon: { ...g.boon },
      t: 0,
      r: e.seed,
      no: 1000,
      waves: e.waves,
      wave: 0,
      next: 0,
      limit: isBoss(stage) ? 1500 : 900,
      units: [],
      fx: [],
      warnings: [],
      jobs: [],
      items: g.items,
      history: [],
      uid: 0,
    };
  for (let p of field(g)) {
    let a = {
      ...stats(p, g),
      ...copy(p),
      job: idOf(p),
      dmg: 0,
      kills: 0,
      healing: 0,
      x: p.x * 8 + 0.5,
      y: 8.1 + p.y * 3.6,
      enemy: false,
      medal: affinity(g, p.s, 1),
    };
    b.units.push(initFighter(a));
  }
  for (let u of b.units) {
    if (u.initShield) shield(b, u, u, u.max * u.initShield, 100, "旅行壶");
    if (g.boon.shield)
      shield(
        b,
        u,
        u,
        u.max * g.boon.shield,
        g.boon.shield === 0.12 ? 120 : 80,
        "平路",
      );
    if (u.tal === 103)
      for (let v of b.units) shield(b, u, v, u.max * 0.12, 120, "归途明灯");
  }
  spawn(b);
  return b;
}
function initFighter(u) {
  Object.assign(u, {
    sh: [],
    time: {},
    skills: u.skills || [],
    hp: u.max,
    target: 0,
    lock: 0,
    cds: {},
    atkAt: 0,
    castAt: 0,
    hits: 0,
    taken: 0,
    streak: 0,
    foot: 0,
    heal: 0,
    cc: 0,
  });
  return u;
}
const live = (b, enemy) =>
    b.units.filter((u) => u.hp > 0 && !(u.hidden > b.t) && u.enemy === enemy),
  fetchU = (b, id) => b.units.find((u) => u.id === id);
// A cue describes a resolved impact, not a particle. Multi-target hits
// share one onset per tick. Playback never consumes battle randomness.
function cueSound(b, id) {
  const sounds = (b.audio ??= []);
  if (!sounds.includes(id)) sounds.push(id);
}
function attackCue(u) {
  const k = u.job;
  let variation =
    k.startsWith("R") && u.s === 5
      ? "_sling"
      : k.startsWith("F") && u.s === 1
        ? "_glove"
        : k === "W0" && u.s === 3
          ? "_great"
          : "";
  return "atk_" + k + variation;
}
function fx(b, k, a, c, text = "", len = 12) {
  b.fx.push({
    k,
    x: a.x,
    y: a.y,
    dx: c?.x ?? a.x,
    dy: c?.y ?? a.y,
    text,
    t: b.t,
    len,
  });
}
function remember(b, s) {
  b.history.unshift((b.t / 20).toFixed(1) + "秒 · " + s);
  b.history.length = Math.min(b.history.length, 40);
}
function shield(b, u, v, n, d, name) {
  if (!alive(v)) return;
  let old = v.sh.find((k) => k.name === name);
  if (old && old.n > n) return;
  v.sh = v.sh.filter((k) => k.name !== name);
  n = Math.min(Math.floor(n), Math.floor(v.max * 0.65) - guard(v));
  if (n > 0) {
    v.sh.push({ name, n, end: b.t + d });
    v.sh.sort((a, b) => a.end - b.end);
    fx(b, "shield", v, null, "+" + n);
    const mercy = passiveValue(u, "H3");
    if (mercy) heal(b, u, v, (n * mercy) / 100);
    return true;
  }
}
function heal(b, u, v, n) {
  if (!alive(v)) return;
  if (u.tal === 99 && ratio(v) < 0.3 && !(u["em" + v.id] > b.t)) {
    n *= 1.6;
    u["em" + v.id] = b.t + 100;
  }
  n = Math.min(
    v.max - v.hp,
    Math.floor(
      n *
        Math.max(
          0,
          1 +
            (v.recv || 0) -
            (v.rot > b.t ? 0.35 : 0) -
            (v.dark > b.t ? 0.25 : 0),
        ),
    ),
  );
  if (n <= 0) return;
  v.hp += n;
  v.healed = b.t + 80;
  u.healing = (u.healing || 0) + n;
  fx(b, "heal", v, null, "+" + n);
  return true;
}
function absorb(b, u, v, n, amp = 1) {
  let had = guard(v);
  const before = had + v.hp;
  for (let s of v.sh) {
    let block = Math.min(Math.floor(n * amp), s.n);
    n -= block / amp;
    s.n -= block;
    if (n < 1) break;
  }
  v.sh = v.sh.filter((s) => s.n > 0);
  if (had && !guard(v)) v.broken = true;
  v.hp = Math.max(0, v.hp - Math.floor(n));
  if (v.hp <= 0 && v.tal === 91 && !v.saved) {
    v.saved = true;
    v.hp = 1;
    shield(b, v, v, v.max * 0.2, 60, "守夜");
  }
  v.received = (v.received || 0) + Math.max(0, before - guard(v) - v.hp);
  if (v.hp === 0) {
    onDefeated(b, v);
    u.kills++;
    b.fallen = b.fallen || !v.enemy;
    v.died = b.t;
    if (v.tal === 101 && b.t >= 100 && !v.revived) {
      v.revive = b.t + 40;
      v.back = 0.4;
    } else if (!v.enemy && flags(b, 118) && !b.light) {
      v.revive = b.t + 40;
      v.back = 0.35;
      b.light = true;
    }
    if (!v.enemy && isBoss(b.stage) && flags(b, 110) && !b.tea) {
      b.tea = true;
      for (let z of live(b, false)) heal(b, v, z, z.max * 0.18);
    }
    remember(b, v.name + (v.revive ? " · 等待复活" : " · 倒下"));
  }
}
function hit(
  b,
  u,
  v,
  m,
  magic = false,
  direct = false,
  pwr = u.atk || u.power,
  pierce = 0,
) {
  if (!alive(v)) return false;
  const dodge =
    direct &&
    !v.enemy &&
    rnd(b, "r") <
      Math.min(0.45, 0.1 * bonus(v, 1) + (v.evade > b.t ? 0.15 : 0));
  if (dodge) {
    fx(b, "miss", v, null, "闪避");
    return false;
  }
  const crit = direct && rnd(b, "r") < Math.min(0.75, u.crit ?? 0.05);
  let extra = u.damageAura || 0,
    def = v.reduction || 0;
  if (!u.enemy) {
    if (ratio(v) < 0.5) extra += passiveValue(u, "S1") / 100;
    if (ratio(v) > 0.5) extra += passiveValue(u, "F2") / 100;
  }
  if (v.exposed > b.t) extra += v.exposure;
  if (direct) {
    if (crit) {
      u.critted = true;
      v.tookcrit = true;
    }
    if (!u.enemy) {
      if (v.marked > b.t && v.mark !== u.id) extra += 0.16 * bonus(u, 3);
      v.marked = b.t + 40;
      v.mark = u.id;
      if (v.boss && flags(b, 116)) extra += 0.25;
      if (u.frenzy > b.t) extra += 0.25;
      if ((v.slow > b.t || v.cc > b.t) && flags(b, 106)) extra += 0.25;
    } else {
      if (flags(b, 100) && v.dist < 3 && v.taken < 3) def += 0.4;
      if (u.boss && flags(b, 116)) def += 0.15;
    }
    v.taken++;
  }
  let n = Math.max(
    1,
    Math.floor(
      ((pwr * m * (crit ? 1.5 : 1) * 100) /
        (100 + (magic ? v.res : v.armor * (1 - pierce)))) *
        (1 + extra) *
        (1 - clamp(def, 0, 0.65)),
    ),
  );
  u.dmg += Math.min(n, v.hp + guard(v));
  v.lastHit = b.t;
  fx(b, crit ? "crit" : "hit", v, null, "" + n, 13);
  if (direct && u.enemy) {
    let other = live(b, false).filter((x) => x !== v),
      cover = other.find((z) => v.bond === z.id && v.bondEnd > b.t),
      fraction = v.share;
    let dog = by(
      within(v, 2, other).filter(
        (z) =>
          bonus(z, 0) &&
          by(
            within(
              z,
              2,
              live(b, false).filter((y) => y !== z),
            ),
            ratio,
          )[0] === v,
      ),
      (z) => -bonus(z, 0) * 20 + gap(z, v),
    )[0];
    if (dog && (!cover || 0.2 * bonus(dog, 0) > fraction)) {
      cover = dog;
      fraction = 0.2 * bonus(dog, 0);
    }
    if (cover) {
      let r = Math.floor(n * fraction);
      if (r) {
        absorb(b, u, cover, r);
        fx(b, "shield", cover, null, "分担");
        n -= r;
      }
    }
  }
  absorb(
    b,
    u,
    v,
    n,
    u.code === "E10" ? 2 : !u.enemy && direct && flags(b, 108) ? 1.4 : 1,
  );
  if (!alive(v) && u.tal === 100 && direct) u.chase = b.t + 100;
  return true;
}
function aura(b, u, k, r) {
  return Math.max(
    0,
    ...within(u, r, live(b, false)).map(
      (z) => knows(z, k) || (passiveId(z) === k ? z.passiveLv || 1 : 0),
    ),
  );
}
function update(b, u) {
  let t = b.t;
  u.sh = u.sh.filter((s) => s.end > t);
  u.armor = u.arm;
  u.res = u.mr;
  u.atk = u.power;
  u.rate = u.speed + (u.horn > t ? 0.15 : 0);
  u.v = u.walk * (u.slow > t ? 1 - (u.slowBy || 0.4) : 1);
  if (u.chill > t) u.rate -= u.chillBy;
  for (const [key, sign] of [
    ["gift", 1],
    ["hex", -1],
  ]) {
    if (u[key + "Power"] > t) u.atk *= 1 + sign * u[key + "PowerBy"];
    if (u[key + "Rate"] > t) u.rate += sign * u[key + "RateBy"];
    if (u[key + "Guard"] > t) {
      u.armor = Math.max(0, u.armor + sign * 100 * u[key + "GuardBy"]);
      u.res = Math.max(0, u.res + sign * 100 * u[key + "GuardBy"]);
    }
  }
  if (u.chorus > t) {
    u.atk *= 1 + u.chorusBy;
    u.armor += u.chorusDef;
    u.res += u.chorusDef;
  }
  if (u.frail > t) u.rate -= 0.2;
  if (u.mist > t) u.rate -= 0.15;
  if (u.enemy) {
    u.v *= 1 - classAura(u, live(b, false), "K2");
    if (u.shred > t) u.res = Math.max(0, u.res - 20);
    if (within(u, 2, live(b, true)).some((z) => z.code === "E13"))
      u.armor += 15;
    if (u.weak > t) u.atk *= 1 - u.weakBy;
    return;
  }
  let friends = live(b, false),
    close = within(u, 2, friends).filter((x) => x !== u),
    danger = within(u, 2, live(b, true)),
    j = u.tal - 1;
  let active =
    j < 60 &&
    [
      t < 120,
      ratio(u) < 0.5,
      b.glow > t || (isBoss(b.stage) && t >= 120 && t < 220),
      !close.length,
      close.length >= 2,
      danger.length >= 2,
      u.echo > t,
      u.stride > t,
      u.healed > t,
      t >= 200,
    ][Math.floor(j / 6)];
  let a = active ? j % 6 : -1,
    k0 = aura(b, u, "K0", 2.5);
  u.atk *= 1 + (a === 1 ? 0.09 : 0);
  u.crit = 0.05 + (a === 5 ? 0.07 : 0);
  u.armor += a === 3 ? 15 : 0;
  u.recv =
    (b.boon.heal || 0) +
    (a === 4 ? 0.18 : 0) +
    (flags(b, 102) && friends.some((z) => z.base === "H0") ? 0.25 : 0);
  u.rate +=
    0.16 * bonus(u, 2) + (a === 2 ? 0.12 : 0) + (u.chase > t ? 0.25 : 0);
  if (u.chase > t) u.v *= 1.25;
  u.reduction =
    0.12 * bonus(u, 6) +
    (k0 ? 0.06 * buff(k0) : 0) +
    (a === 0 ? 0.08 : 0) +
    (flags(b, 112) && within(u, 3, friends).some((z) => z.s === 7) ? 0.1 : 0);
  advancedAuras(b, u, friends);
  if (
    u.tal >= 61 &&
    u.tal <= 90 &&
    !u.proced &&
    [
      true,
      ratio(u) < 0.5,
      b.fallen,
      u.tookcrit,
      u.controlled,
      u.hits >= 5,
      u.critted,
      u.hasCast,
      u.broken,
      live(b, true).some((z) => z.boss && ratio(z) < 0.5),
    ][Math.floor((j - 60) / 3)]
  ) {
    u.proced = true;
    if (j % 3 === 0) {
      for (let z of near(u, friends).slice(0, 2))
        shield(b, u, z, 0.8 * u.atk, 60, "之壳");
    }
    if (j % 3 === 1) u.frenzy = t + 60;
    if (j % 3 === 2) heal(b, u, by(friends, ratio)[0], 1.1 * u.atk);
  }
  if (flags(b, 98) && !b.line && ratio(u) < 0.3) {
    b.line = true;
    shield(b, u, u, u.max * 0.3, 80, "红线团");
  }
  if (u.medal && !u.usedMedal && ratio(u) < 0.4) {
    u.usedMedal = true;
    shield(b, u, u, u.max * 0.22, 60, "勋章");
  }
  if (u.tal === 93 && t >= 160 && t <= 320 && !(t % 40))
    heal(b, u, u, u.max * 0.04);
  if (u.tal === 94 && !u.escort && close.some((z) => ratio(z) < 0.4)) {
    let v = by(close, ratio)[0];
    u.escort = true;
    move(u, v, clamp(gap(u, v) - 0.5, 0, 2));
    shield(b, u, v, u.atk * 1.8, 80, "护送");
  }
}


// combat/traits.js
// 读取职业分级参数，处理被动技能、职业光环和攻击后效果。
// A native pair follows the unit's career. An inherited half of a pair is rank one.
function passiveLevel(u, k) {
  if (!u || u.enemy) return 0;
  return passiveId(u) === k + "p" ? u.passiveLv || 1 : knows(u, k + "p");
}
function tuning(u, k) {
  return SK[k].tuning[Math.max(0, rank(u, k) - 1)];
}
function passiveValue(u, k) {
  let lv = passiveLevel(u, k);
  if (!lv) return 0;
  return (
    tuning(u, k).p *
    ([
      "S1",
      "F2",
      "W2",
      "S3",
      "M2",
      "H2",
      "H3",
      "P1",
      "P2",
      "K1",
      "K2",
      "M3",
    ].includes(k)
      ? buff(lv)
      : boost(lv))
  );
}
function classAura(u, all, k) {
  let value = 0;
  for (const a of all) {
    if (!passiveLevel(a, k)) continue;
    if (k[0] === "P" && (a === u || gap(a, u) > tuning(a, k).reach)) continue;
    value = Math.max(value, passiveValue(a, k) / 100);
  }
  return value;
}
const battlePick = (b, arr) => arr[Math.floor(rnd(b, "r") * arr.length)];
function randomTargets(b, group, n) {
  let pool = [...group],
    result = [];
  while (result.length < n && pool.length)
    result.push(...pool.splice(Math.floor(rnd(b, "r") * pool.length), 1));
  return result;
}
function enchant(b, z, q, secs, harm = false) {
  if (!alive(z) || (harm && z.immune > b.t)) return;
  const stat = battlePick(b, ["Power", "Guard", "Rate"]);
  let key = (harm ? "hex" : "gift") + stat;
  if (!(z[key] > b.t) || z[key + "By"] <= q) {
    z[key + "By"] = q;
    z[key] = b.t + Math.round(20 * secs * (harm ? z.resist || 1 : 1));
  }
  fx(
    b,
    harm ? "curse" : "bless",
    z,
    null,
    { Power: "攻击", Guard: "双防", Rate: "攻速" }[stat] + (harm ? "↓" : "↑"),
    17,
  );
}
function weakest(group) {
  return by(
    group,
    (z) => (z.hp + guard(z)) * (1 + (z.armor ?? z.arm) / 100),
  )[0];
}
function bestLine(u, group) {
  return by(
    group,
    (v) =>
      -group.filter((z) => inline(u, lineTo(u, v, 16), z, 1.2)).length * 100 +
      gap(u, v),
  )[0];
}
function firstBlock(b, u, v) {
  return near(u, live(b, true)).find((z) => inline(u, v, z, 0.8)) || v;
}
function sweepRay(b, u, end, width, apply, style = "wave") {
  fx(b, style, u, end, "", 12);
  for (const z of near(u, live(b, true)))
    if (inline(u, end, z, width)) apply(z);
}
// Keep the next tick when refreshing. Fast attacks must not reset a DoT forever.
function afflict(b, u, v, key, w, kind = "poison") {
  if (!alive(v)) return;
  const old = b.jobs.find(
    (j) => j.kind === "dot" && j.u === u.id && j.v === v.id && j.source === key,
  );
  if (old) {
    old.left = 3;
    old.w = w;
    old.power = u.atk;
  } else
    b.jobs.push({
      kind: "dot",
      u: u.id,
      v: v.id,
      source: key,
      element: kind,
      at: b.t + 20,
      w,
      left: 3,
      power: u.atk,
    });
  v[kind] = b.t + 60;
  fx(b, kind, v, null, "", 14);
}
function afterAttack(b, u, v, aim) {
  const t = b.t,
    third = u.hits % 3 === 0;
  const passives = [passiveId(u), ...u.skills.map((s) => s.id)].filter((id) =>
    id?.endsWith("p"),
  );
  for (const trait of [...new Set(passives)]) {
    const k = trait.slice(0, -1);

    const d = tuning(u, k),
      p = passiveValue(u, k) / 100;
    switch (k) {
      case "W1":
        if (third) {
          sweepRay(
            b,
            u,
            lineTo(u, aim, d.reach),
            1.25,
            (z) => hit(b, u, z, p),
            "blade",
          );
          cueSound(b, "fx_W1");
        }
        break;
      case "P3":
        if (hit(b, u, v, p, true)) fx(b, "curse", v);
        break;
      case "S2":
        afflict(b, u, v, k, p);
        break;
      case "F1":
        if (third && hit(b, u, v, p)) {
          fx(b, "slash", u, v);
          cueSound(b, "fx_F1");
        }
        break;
      case "F3":
        if (third) shield(b, u, u, u.atk * p, 80, k);
        break;
      case "R1":
        for (let enemy of near(u, within(u, Math.max(3, u.dist), live(b, true)))
          .filter((z) => z !== aim)
          .slice(0, d.n - 1)) {
          const z = firstBlock(b, u, enemy);
          fx(b, "arrow", u, z, "", 7);
          hit(b, u, z, p);
        }
        break;
      case "R2": {
        const end = lineTo(u, v, 16);
        for (const z of near(u, live(b, true))
          .filter((z) => gap(u, z) > gap(u, v) && inline(u, end, z, 0.95))
          .slice(0, d.n)) {
          hit(b, u, z, p);
          fx(b, "arrow", v, z, "", 7);
        }
        break;
      }
      case "R3": {
        const visited = [v];
        while (visited.length <= d.n) {
          let from = visited.at(-1),
            z = near(from, within(from, 4, live(b, true))).find(
              (a) => !visited.includes(a),
            );
          if (!z) break;
          fx(b, "arrow", from, z, "", 9);
          hit(b, u, z, p);
          visited.push(z);
        }
        break;
      }
      case "M1":
        afflict(b, u, v, k, p, "burn");
        break;
      case "M2":
        if (!(v.immune > t)) {
          v.chillBy = v.chill > t ? Math.max(p, v.chillBy) : p;
          v.chill = t + 60;
          fx(b, "frost", v);
        }
        break;
      case "M3": {
        const cut = 20 + (p > 0 && rnd(b, "r") < p ? 10 : 0);
        for (const id in u.cds)
          if (u.cds[id] > t) u.cds[id] = Math.max(t, u.cds[id] - cut);
        break;
      }
      case "H1": {
        const injured = live(b, false).filter((z) => ratio(z) < 1);
        if (injured.length) heal(b, u, battlePick(b, injured), p * u.atk);
        break;
      }
      case "H2":
        enchant(b, battlePick(b, live(b, false)), p, 3);
        break;
    }
  }
}


// combat/enemies.js
// 生成敌方单位，调度首领技能预警和场地危险。
const PERIOD = { S1: 6, S2: 7, S3: 6, S4: 7, S5: 8, B1: 6, B2: 8, B3: 7 };
const Omen = {
  path: "场地变化",
  S1: "直线奔袭",
  S2: "巨盾防御",
  S3: "凌空突袭",
  S4: "灯火治疗",
  S5: "呼唤斥候",
  E08: "炮弹落点",
  E15: "爆裂",
  B1: "破阵冲锋",
  B2: "投石支援",
  quake: "围攻震击",
  B3: "终幕星落",
  sweep: "正面斩击",
};
const FIELD_NAMES = [
  "",
  "路标",
  "水洼",
  "流沙",
  "雪阵",
  "电网",
  "菌圈",
  "裂地",
  "气旋",
  "暗幕",
  "星雨",
];
function enemyStats(stage, map, k) {
  const m = WORLDS[map].monsters[k],
    s = Math.min(30, stage) - 1,
    extra = Math.max(0, stage - 30),
    D = 1 + 0.025 * (map - 1);
  const big = k.startsWith("B"),
    boss = big || k.startsWith("S");
  const armor = 8 + Math.floor((s + 1) / 2) + (big ? 12 : 0);
  const health = [1.36, 1.55, 1.7, 1.75, 1.8][s] || 1.8 + 0.023 * (s - 4);
  const power = [1.1, 1.3, 1.5, 1.68, 1.83][s] || 1.83 + 0.015 * (s - 4);
  const factor = big
    ? health * (k === "B2" ? 1.23 : k === "B3" ? 1.62 : 1.4)
    : boss
      ? health * 1.34
      : health;
  return {
    max: Math.floor(
      85 *
        (1 + 0.08 * s) *
        (1 + 0.035 * s) *
        D *
        m.hp *
        factor *
        1.045 ** extra,
    ),
    power: Math.floor(
      (9 + 0.9 * s) *
        D *
        m.atk *
        power *
        (k === "B2" ? 0.94 : k === "B3" ? 1.1 : 1) *
        1.025 ** extra,
    ),
    arm: armor,
    mr: armor,
    boss,
    big,
    name: m.name,
  };
}
function addEnemy(b, k, x, y) {
  let a = initFighter({
    ...enemyStats(b.stage, b.map, k),
    enemy: true,
    code: k,
    tal: 0,
    id: ++b.no,
    x: clamp(x, 0.4, 8.6),
    y: clamp(y, 0.4, 11.6),
    job: "enemy",
    dmg: 0,
    kills: 0,
    speed: 0,
    walk: k === "E04" ? 2.8 : 2,
    dist:
      { E03: 5, E05: 4, E07: 4, E08: 6, E09: 4, E12: 5, E14: 4, S4: 4, S5: 4 }[
        k
      ] || 1.2,
    cd: 1.4,
    spawn: b.t,
    mech: b.t + 60,
    cast: b.t + ((PERIOD[k] || 1) - 1) * 20,
    adds: 0,
  });
  if (k === "E02") shield(b, a, a, a.max * 0.2, 1800, "铁盾");
  if (k === "E06") {
    let m = by(
      live(b, false).filter((p) => !(p.stealth > b.t)),
      (v) => -gap(a, v),
    )[0];
    if (m) move(a, m, 3);
  }
  if (k === "E11") a.hidden = b.t + 20;
  b.units.push(a);
  update(b, a);
}
function spawn(b) {
  const wave = b.waves[b.wave++];
  wave.forEach((k, i) =>
    addEnemy(
      b,
      k,
      PERIOD[k]
        ? 4.5
        : ((i + 0.5) * 9) /
            (wave.length - Number(!!wave.find((c) => PERIOD[c]))) +
            (rnd(b, "r") - 0.5) * 0.5,
      PERIOD[k] ? 1.05 : 1.45 + rnd(b, "r") * 0.5,
    ),
  );
  b.next = b.t + 100;
  b.empty = 0;
}
function warn(
  b,
  u,
  code,
  z,
  r = 0,
  width = 0,
  delay = 20,
  a = spot(u),
  rest = {},
) {
  b.warnings.push({
    id: u.id,
    code,
    a,
    z: spot(z),
    r,
    width,
    due: b.t + delay,
    ...rest,
  });
}
function scheduleBoss(b, u, targets) {
  let t = b.t,
    k = u.code,
    m = b.map,
    v = targets.find((v) => v.id === u.target) || targets[0],
    far = targets.at(-1);
  if (t === u.mech) {
    u.mech += 160;
    if (m === 1) warn(b, u, "path", lineTo(u, v, 15), 0, 1.5);
    else if (m === 7)
      warn(b, u, "path", { x: 9, y: v.y }, 0, 1.5, 20, { x: 0, y: v.y });
    else if (m === 5) {
      let a = targets[0],
        z = targets[1] || a;
      warn(b, u, "path", z, 0, 0.55, 20, spot(a), {
        victims: targets.slice(0, 2).map((p) => p.id),
      });
    } else {
      warn(b, u, "path", v, m === 3 ? 1.6 : m === 9 ? 2 : m === 10 ? 1 : 1.5);
      if (m === 10) warn(b, u, "path", targets[1] || v, 1, 0, 32);
    }
  }
  if (k === "B2" && (t - u.spawn + 20) % 100 === 0) warn(b, u, "quake", u, 2);
  if (t !== u.cast) return;
  u.cast += PERIOD[k] * 20;
  if (u.mute > t || u.stun > t) return;
  switch (k) {
    case "S1":
      warn(b, u, k, lineTo(u, far, 4), 0, 1.5);
      break;
    case "S3":
      warn(b, u, k, far, 1);
      break;
    case "S5":
    case "B2":
      if (u.adds < 3) warn(b, u, k, u, 0.8);
      break;
    case "B1":
      warn(b, u, k, lineTo(u, crowd(u, targets, 2), 12), 0, 2);
      break;
    case "B3":
      for (const z of targets.slice(-2)) warn(b, u, k, z, 1.3);
      if (ratio(u) < 0.5) warn(b, u, "sweep", lineTo(u, v, 4), 0, 2);
      break;
    default:
      warn(b, u, k, u, 0.9);
  }
}
function resolveWarning(b, w, u) {
  const { a, z, code: k, r, width } = w,
    f = live(b, false),
    t = b.t;
  const victims = f.filter((p) =>
    width ? inline(a, z, p, width) : gap(p, z) <= r,
  );
  fx(b, "ring", z, null, "", 10);
  if (k === "path") {
    if (b.map === 2 || b.map === 6) {
      b.zones ??= [];
      b.zones.push({ id: u.id, z, r, start: t, end: t + 60 });
      return;
    }
    for (const p of b.map === 5
      ? f.filter((p) => w.victims.includes(p.id))
      : victims) {
      switch (b.map) {
        case 1:
          hit(b, u, p, 0.6, false, true);
          break;
        case 3:
          if (!(p.immune > t)) move(p, z, Math.min(1, gap(p, z)));
          break;
        case 4:
          if (!(p.immune > t)) p.frail = t + Math.round(60 * p.resist);
          break;
        case 5:
          hit(b, u, p, 0.55, true, true);
          break;
        case 7:
          control(b, p, "stun", 12);
          break;
        case 8:
          if (!(p.immune > t)) move(p, gap(p, z) < 0.02 ? u : z, -1);
          break;
        case 9:
          if (!(p.immune > t)) p.dark = t + Math.round(60 * p.resist);
          break;
        case 10:
          hit(b, u, p, 0.6, true, true);
          break;
      }
    }
    return;
  }
  if (k === "S1" || k === "S3" || k === "B1") move(u, z, gap(u, z));
  if (k === "B1") u.recover = t + 20;
  if (k === "S2") shield(b, u, u, u.max * 0.15, 80, "巨盾");
  if (k === "S4") heal(b, u, u, u.max * 0.06);
  if (k === "S5" || k === "B2") {
    let big = k === "B2";
    for (let i = 0; i < (big ? 2 : 1); i++)
      addEnemy(b, big ? "E03" : "E01", u.x + (i ? 1 : -1), u.y - 0.8);
    u.adds++;
  }
  const damage = {
    S1: 1.2,
    S3: 1.1,
    E08: 1.2,
    E15: 1.2,
    B1: 1.5,
    quake: 1.3,
    B3: 1.5,
    sweep: 1.2,
  }[k];
  if (damage)
    for (let p of victims)
      hit(b, u, p, damage, k === "B3" || k === "E15", k !== "E15");
}
function hazards(b) {
  const t = b.t,
    f = live(b, false);
  if (!f.length) return;
  for (const u of live(b, true)) {
    let targets = near(
        u,
        f.filter((p) => !(p.stealth > t)),
      ),
      age = t - u.spawn,
      k = u.code;
    if (!targets.length) {
      if (u.cast === t) u.cast++;
      if (u.mech === t) u.mech++;
      continue;
    }
    if (u.boss) {
      scheduleBoss(b, u, targets);
      continue;
    }
    if (!age || u.mute > t || u.stun > t) continue;
    if (k === "E05" && !(age % 120))
      for (let z of within(u, 2, live(b, true))) z.horn = t + 60;
    if (k === "E07" && !(age % 100))
      heal(b, u, by(live(b, true), ratio)[0], 1.6 * u.atk);
    if (k === "E08" && !((age + 20) % 120))
      warn(b, u, k, crowd(u, targets, 1.4), 1.4);
    if (k === "E09" && !(age % 100)) {
      let z = targets.find((v) => v.tal !== 96 || t >= 80 || f.length === 1);
      if (z) {
        control(b, z, "cc", 20);
        fx(b, "spark", u, z);
      }
    }
    if (k === "E11" && age === 20) {
      const p = by(targets, (v) => -v.y)[0];
      u.x = p.x;
      u.y = Math.max(0.4, p.y - 2);
      fx(b, "ring", u);
    }
  }
  const old = b.warnings;
  b.warnings = [];
  for (const w of old) {
    let u = fetchU(b, w.id);
    if (!alive(u) && w.code !== "E15") continue;
    if (w.due > t) b.warnings.push(w);
    else resolveWarning(b, w, u);
  }
  b.zones = (b.zones || []).filter((a) => a.end > t);
  for (let a of b.zones)
    for (let p of within(a.z, a.r, f)) {
      if (b.map === 2) slow(b, p, 0.25, 2);
      else if ((t - a.start) % 20 === 0) hit(b, fetchU(b, a.id), p, 0.2, true);
    }
}


// combat/actions.js
// 处理战场移动、目标选择和普通攻击。
function move(u, p, d) {
  let z = lineTo(u, p, d);
  u.x = clamp(z.x, 0.35, 8.65);
  u.y = clamp(z.y, 0.4, 11.65);
  u.foot += Math.abs(d);
}
function selectTarget(b, u, enemies) {
  let list = near(u, enemies);
  if (!list.length) return null;
  if (u.taunt > b.t && enemies.includes(fetchU(b, u.from)))
    return fetchU(b, u.from);
  let job = u.job,
    old = fetchU(b, u.target);
  if (
    enemies.includes(old) &&
    (u.lock > b.t || ["F0", "F1", "W1"].includes(job))
  )
    return old;
  let target = list[0];
  if (job === "S0")
    target = by(list, (v) => (v.dist >= 3 ? 0 : 1000) + v.max)[0];
  if (job === "R1") target = list.at(-1);
  if (job === "M3") target = by(list, (v) => -v.max)[0];
  if (job === "M2") target = by(list, (v) => -v.v)[0];
  if (job === "K2") target = by(list, (v) => -v.atk)[0];
  if (job === "S1") target = weakest(list);
  if (job === "S3") target = by(list, (z) => z.y)[0];
  if (u.code === "E14") target = by(list, ratio)[0];
  if (["F3", "R2", "R3"].includes(job)) target = bestLine(u, list);
  if (job === "F2")
    target = list.find((z) => ratio(z) > 0.5 && gap(u, z) < 3) || target;
  if (job === "S2")
    target = by(list, (v) => (v.poison > b.t ? 10000 : 0) - v.max)[0];
  if (["W2", "P3", "M0", "M1", "E08"].includes(job))
    target = crowd(u, list, 1.6);
  if (job === "P2")
    target = list.find((v) => b.warnings.some((w) => w.id === v.id)) || target;
  if (["P0", "P1"].includes(job)) {
    let weak = by(
      live(b, false).filter((z) => z.dist >= 3),
      (v) => v.max,
    )[0];
    if (weak) target = near(weak, list)[0];
  }
  if (u.target !== target.id) u.lock = b.t + 10;
  u.target = target.id;
  return target;
}
function basic(b, u, v) {
  let ranged = u.dist >= 3,
    magic = u.code === "E12" || (!u.enemy && "MHK".includes(u.base[0]));
  const aim = v,
    split = passiveLevel(u, "R1");
  // A longbow remains blockable even when split shot is exchanged.
  if (u.job === "R1" || split) v = firstBlock(b, u, v);
  u.strike = b.t;
  u.atkAt = b.t + Math.round((u.cd * 20) / (1 + clamp(u.rate, -0.75, 1.5)));
  fx(
    b,
    ranged ? (magic ? "spark" : "arrow") : "slash",
    u,
    v,
    "",
    ranged ? 6 : 4,
  );
  const mixed = passiveValue(u, "W3");
  if (mixed) {
    if (!hit(b, u, v, mixed / 200, false, true)) return;
    hit(b, u, v, mixed / 200, true, true);
  } else if (!hit(b, u, v, 1, magic, true)) return;
  if (u.enemy) {
    cueSound(b, "hit");
    return;
  }
  cueSound(b, attackCue(u));
  u.hits++;
  if (u.ambush) {
    hit(b, u, v, u.ambush);
    u.ambush = 0;
  }
  if ((knows(u, "F0") || passiveId(u) === "F0") && u.hits % 3 === 0) {
    if (hit(b, u, v, boost(knows(u, "F0") || u.passiveLv || 1)))
      cueSound(b, "fx_F0");
    fx(b, "cast", u, null, SK.F0.name);
  }
  afterAttack(b, u, v, aim);
  let alt = near(
    u,
    live(b, true).filter((z) => z !== v),
  )[0];
  if (alt && u.tal === 95 && u.hits % 4 === 0) hit(b, u, alt, 1);
  if (alt && ranged && flags(b, 101) && u.hits % 5 === 0) hit(b, u, alt, 0.9);
}


// combat/skills.js
// 处理主动技能的起手、施放和延迟生效。
function startSkill(b, u, s) {
  let id = s.id,
    k = SK[id],
    t = b.t;
  if (!k.type.startsWith("主动") || u.cds[id] > t) return false;
  let r = +k.range,
    e = near(u, within(u, r, live(b, true))),
    f = by(within(u, r, live(b, false)), ratio),
    v = e[0];
  const data = k.tuning ? tuning(u, id) : null;
  if (id === "W1" || id === "W2" || id === "P2" || id === "P3")
    v = near(u, within(u, data.radius, live(b, true)))[0];
  if (id === "H0" || id === "P0")
    v = f.find(
      (z) =>
        ratio(z) < 0.85 ||
        (id === "P0" &&
          live(b, true).filter((x) => x.target === z.id).length >= 2),
    );
  if (id === "P1" || id === "H3")
    v = f.find(
      (z) =>
        ratio(z) < 0.96 || live(b, true).some((x) => gap(z, x) < x.dist + 1.5),
    );
  if (id === "H1") v = f.find((z) => ratio(z) < 0.96);
  if (id === "H2" || id === "K1") v = e.length ? u : null;
  if (["M0", "M1", "M2", "R1"].includes(id))
    v = crowd(u, e, data?.radius || 1.5);
  if (id === "R3" || id === "F3") v = bestLine(u, e);
  if (id === "S1") v = weakest(e);
  if (id === "S0") v = by(e, (x) => x.max)[0];
  if (id === "S2") v = e.find((z) => !(z.poison > t)) || v;
  if (id === "M3") v = by(e, (z) => -z.max)[0];
  if (!v) return false;
  let cd =
    Number(k.type.match(/[\d.]+/)[0]) *
    20 *
    (1 -
      Math.min(
        0.4,
        0.1 * bonus(u, 4) + (flags(b, 104) && !u.hasCast ? 0.3 : 0),
      ));
  u.cds[id] = t + Math.round(cd);
  u.castAt = t + 12;
  u.casting = {
    id,
    lv: s.lv,
    end: t + (id === "R1" ? 6 : 3),
    v: v.id,
    cd,
    p: spot(v),
  };
  return true;
}
function cast(b, u) {
  let { v: id, p, id: k, lv, cd } = u.casting,
    t = b.t,
    v = fetchU(b, id);
  u.casting = null;
  if (!alive(v)) {
    u.cds[k] = t + Math.floor(cd / 2);
    return;
  }
  u.recover = t + 4;
  u.echo = t + 80;
  u.strike = t;
  if (u.tal === 97 && !u.hasCast) u.cds[k] = Math.floor((u.cds[k] + t) / 2);
  u.hasCast = true;
  fx(b, "cast", u, null, SK[k].name, 15);
  remember(b, u.name + "施放" + SK[k].name);
  const d = SK[k].tuning ? tuning(u, k) : null,
    a = (d?.a || 0) / 100;
  let m = boost(lv),
    amp = buff(lv),
    E = near(u, live(b, true)),
    F = live(b, false),
    events = [];
  const signal = () => cueSound(b, "fx_" + k);
  let doHit = (z, w, magic = false) => {
    if (!alive(z)) return;
    events.push({ target: z.id, w: w * m, magic });
    if (u.tal === 92 && !u.fullHit && ratio(z) === 1) hit(b, u, z, 0.8);
    if (hit(b, u, z, w * m, magic, true, u.atk, 0)) signal();
    fx(b, magic ? "spark" : gap(u, z) > 2 ? "arrow" : "slash", u, z, "", 6);
  };
  let doHeal = (z, w) => {
    events.push({ target: z.id, w: w * m, kind: "heal" });
    if (heal(b, u, z, w * m * u.atk)) signal();
  };
  let doShield = (z, w, d) => {
    events.push({ target: z.id, w: w * m, kind: "shield", d });
    if (shield(b, u, z, w * m * u.atk, d, k)) signal();
  };
  let job = (kind, dt, rest) =>
    b.jobs.push({
      kind,
      skill: k,

      at: t + dt,
      u: u.id,
      v: id,
      p,
      power: u.atk,
      ...rest,
    });
  signal();
  switch (k) {
    case "W0": {
      let dir = Math.atan2(v.y - u.y, v.x - u.x);
      for (let z of within(u, 1.64, E)
        .filter(
          (x) => Math.cos(Math.atan2(x.y - u.y, x.x - u.x) - dir) >= 0.4999,
        )
        .slice(0, 3))
        doHit(z, 1.45);
      break;
    }
    case "P0":
      doShield(v, 1.9, 80);
      break;
    case "S0":
      doHit(v, 1.85);
      break;
    case "R0":
      doHit(v, 0.95);
      job("more", 3, { w: 0.95 * m });
      break;
    case "M0":
      fx(b, "ring", p);
      for (const z of within(p, 1.5, E).slice(0, 4)) doHit(z, 1.6, true);
      break;
    case "H0":
      doHeal(v, 1.8);
      break;
    case "W1":
      fx(b, "whirl", u, null, d.radius, 14);
      for (const z of within(u, d.radius, E)) doHit(z, a);
      break;
    case "W2":
      fx(b, "roar", u, null, d.radius, 18);
      for (const z of within(u, d.radius, E))
        if (control(b, z, "taunt", Math.round(20 * d.secs * amp))) {
          z.target = z.from = u.id;
          z.lock = 0;
          fx(b, "curse", z, null, "嘲讽");
        }
      break;
    case "W3": {
      const elem = battlePick(b, ["火焰剑", "冰冻剑", "闪电剑"]);
      fx(b, "cast", v, null, elem, 18);
      doHit(v, a, true);
      if (elem === "火焰剑") afflict(b, u, v, k, (d.burn * m) / 100, "burn");
      if (elem === "冰冻剑") {
        control(b, v, "stun", 20 * d.secs);
        fx(b, "frost", v);
      }
      if (elem === "闪电剑") {
        let last = v;
        for (let z of near(v, within(v, 4, E))
          .filter((z) => z !== v)
          .slice(0, d.n)) {
          fx(b, "bolt", last, z);
          doHit(z, 0.7 * a, true);
          last = z;
        }
        fx(b, "bolt", u, v);
      }
      break;
    }
    case "P1": {
      doShield(u, a, d.secs * 20);
      const pal = by(
        F.filter((z) => z !== u),
        ratio,
      )[0];
      if (pal) doShield(pal, a, d.secs * 20);
      break;
    }
    case "P2":
    case "P3": {
      const dark = k === "P3";
      if (dark) u.hp = Math.max(1, u.hp - Math.ceil((u.hp * d.cost) / 100));
      fx(b, dark ? "night" : "dawn", u, v, d.radius, 16);
      let dir = Math.atan2(v.y - u.y, v.x - u.x);
      for (let z of within(u, d.radius, E))
        if (Math.cos(Math.atan2(z.y - u.y, z.x - u.x) - dir) >= 0.4999)
          doHit(z, a, true);
      if (!dark) {
        const ally = by(
          F.filter((z) => z !== u && z.hp < z.max),
          (z) => z.hp,
        )[0];
        if (ally) doHeal(ally, d.heal / 100);
      }
      break;
    }
    case "S1": {
      const old = spot(u);
      move(u, v, gap(u, v) + 0.78);
      fx(b, "mist", old, u, "", 13);
      u.target = v.id;
      u.lock = t + 12;
      doHit(v, a);
      break;
    }
    case "S2":
      for (let i = 0; i < 3; i++) {
        const target = E[i] || v;
        if (!alive(target)) continue;
        doHit(target, a);
        afflict(b, u, target, k + i, (d.burn * m) / 100);
        fx(b, "venom", u, target, "", 7 + i * 2);
      }
      break;
    case "S3":
      u.stealth = t + 20;
      u.ambush = a * m;
      for (const z of E) {
        if (z.target === u.id) {
          z.target = 0;
          z.lock = 0;
        }
        if (z.from === u.id) z.taunt = 0;
      }
      fx(b, "mist", u, null, "隐身", 20);
      break;
    case "F1":
      u.combo = t + d.secs * 20;
      u.comboBy = (d.haste * amp) / 100;
      doHit(v, a);
      for (const dt of [2, 4]) job("more", dt, { w: a * m });
      break;
    case "F2":
      doHit(v, a);
      if (alive(v) && !v.boss && !v.big && !(v.immune > t)) {
        const from = spot(v);
        move(v, u, -d.reach);
        fx(b, "throw", from, v, "", 12);
        v.airborne = t + 10;
      }
      break;
    case "F3":
      sweepRay(b, u, lineTo(u, v, d.reach), d.width, (z) => doHit(z, a, true));
      break;
    case "R1":
    case "M1":
    case "M2": {
      const fire = k === "M1",
        ice = k === "M2";
      fx(b, fire ? "meteor" : ice ? "snow" : "volley", p, null, d.radius, 16);
      for (const z of within(p, d.radius, E)) {
        doHit(z, a, k !== "R1");
        if (fire) afflict(b, u, z, k + "A", (d.burn * m) / 100, "burn");
        if (ice) slow(b, z, d.slow / 100, 20 * d.secs);
      }
      if (fire)
        job("rain", 10, { r: d.radius, w: a * m, burn: (d.burn * m) / 100 });
      break;
    }
    case "R2":
      doHit(
        battlePick(
          b,
          within(u, +SK[k].range, E).length ? within(u, +SK[k].range, E) : [v],
        ),
        a,
      );
      for (let i = 1; i < d.shots; i++) job("rapid", 2 * i, { w: a * m });
      break;
    case "R3": {
      const end = lineTo(u, v, 16);
      sweepRay(b, u, end, 1, (z) => doHit(z, a), "pierce");
      for (let i = 1; i < d.shots; i++) job("long", 3 * i, { end, w: a * m });
      break;
    }
    case "M3": {
      const harm = rnd(b, "r") < 0.5,
        target = harm ? v : battlePick(b, F);
      if (harm) doHit(v, a, true);
      else doHeal(target, a);
      enchant(b, target, (d.effect * amp) / 100, d.secs, harm);
      break;
    }
    case "H1":
      for (let z of by(F, ratio).slice(0, d.n)) {
        doHeal(z, a);
        for (let dt of [20, 40, 60]) job("prayer", dt, { v: z.id, w: a * m });
      }
      break;
    case "H2": {
      const center = crowd(u, F, d.radius);
      fx(b, "hymn", center, null, d.radius, 20);
      for (let z of within(center, d.radius, F)) {
        if (z.chorus > t && z.chorusBy > a * amp) continue;
        z.chorus = t + d.secs * 20;
        z.chorusBy = a * amp;
        z.chorusDef = d.defense * amp;
        fx(b, "bless", z);
      }
      break;
    }
    case "H3":
      for (let z of by(
        F,
        (x) => ratio(x) - (x.dist < 3 ? 0.45 : 0) - (x.hp < x.max ? 1 : 0),
      ).slice(0, 2))
        doShield(z, a, d.secs * 20);
      break;
    case "K1":
    case "K2":
      for (let z of randomTargets(b, k === "K1" ? F : E, 3))
        enchant(b, z, a * amp, d.secs, k === "K2");
      break;
  }

  if (!events.length) return;
  for (let monkey of F.filter(
    (z) => z !== u && bonus(z, 5) && !(z.mimic > t),
  )) {
    let valid = events.filter((e) => alive(fetchU(b, e.target))).slice(0, 3);
    if (!valid.length) continue;
    monkey.mimic = t + 160;
    fx(b, "cast", monkey, null, "模仿");
    b.jobs.push({
      kind: "repeat",
      skill: k,
      at: t + 1,
      u: monkey.id,
      power: monkey.atk * 0.4 * bonus(monkey, 5),
      events: valid,
    });
  }
  if (u.tal === 102 && !u.twice) {
    u.twice = true;
    job("repeat", 12, { events, power: u.atk * 0.6 });
  }
  if (events.some((e) => !e.kind)) {
    if (flags(b, 119) && !u.fullHit)
      job("repeat", 1, {
        events: events.filter((e) => !e.kind),
        power: u.atk * 0.4,
      });
    u.fullHit = true;
  }
}
function pending(b) {
  const t = b.t,
    all = b.jobs;
  b.processing = all;
  b.jobs = [];
  for (let j of all) {
    let u = fetchU(b, j.u),
      v = fetchU(b, j.v);
    if (t < j.at) {
      b.jobs.push(j);
      continue;
    }
    const impact = (applied) => {
      if (applied && j.skill) cueSound(b, "fx_" + j.skill);
    };
    if (j.kind === "repeat")
      for (let e of j.events) {
        let z = fetchU(b, e.target);
        if (!alive(z)) continue;
        if (e.kind === "heal") impact(heal(b, u, z, e.w * j.power));
        else if (e.kind === "shield")
          impact(shield(b, u, z, e.w * j.power, e.d, "回声"));
        else impact(hit(b, u, z, e.w, e.magic, false, j.power));
      }
    if (j.kind === "rapid" && alive(u)) {
      const targets = within(u, +SK.R2.range, live(b, true));
      if (targets.length) v = battlePick(b, targets);
      else continue;
    }
    if (["rapid", "more"].includes(j.kind) && alive(v) && alive(u)) {
      impact(hit(b, u, v, j.w, false, true, j.power));
      fx(
        b,
        j.kind === "rapid" || gap(u, v) > 2 ? "arrow" : "slash",
        u,
        v,
        "",
        6,
      );
    }
    if (j.kind === "long" && alive(u))
      sweepRay(
        b,
        u,
        j.end,
        1,
        (z) => impact(hit(b, u, z, j.w, false, true, j.power)),
        "pierce",
      );
    if (j.kind === "rain") {
      fx(b, "meteor", j.p, null, j.r, 16);
      for (const z of within(j.p, j.r, live(b, true))) {
        impact(hit(b, u, z, j.w, true, true, j.power));
        afflict(b, u, z, "M1A", j.burn, "burn");
      }
    }
    if (j.kind === "prayer" && alive(v)) heal(b, u, v, j.power * j.w);
    if (j.kind === "dot" && alive(v)) {
      hit(b, u, v, j.w, true, false, j.power);
      fx(b, j.element, v, null, "", 9);
      if (--j.left > 0) {
        j.at += 20;
        b.jobs.push(j);
      }
    }
  }
}


// combat/clock.js
// 按时间步推进波次、状态和单位行动，判定战斗结果。
function step(b) {
  if (b.result) return b.result;
  let t = ++b.t;
  b.audio = [];
  if (t === 1)
    for (const u of live(b, false)) {
      if (knows(u, "K0") || passiveId(u) === "K0") cueSound(b, "fx_K0");
      if (passiveLevel(u, "S3")) u.flank = true;
    }
  b.fx = b.fx.filter((z) => t - z.t < z.len);
  for (let u of b.units)
    if (u.revive === t) {
      u.hp = Math.round(u.back * u.max);
      u.revive = null;
      u.revived = true;
      u.casting = null;
      u.cc = 0;
      u.sh = [];
      fx(b, "heal", u, null, "归队");
    }
  if (
    b.wave < b.waves.length &&
    (b.next <= t || (b.empty && t >= b.empty + 12))
  )
    spawn(b);
  for (let u of b.units) if (alive(u)) update(b, u);
  pending(b);
  b.processing = null;
  hazards(b);
  if (flags(b, 105) && t % 120 === 0) {
    let u = by(live(b, false), (a) => -a.atk)[0];
    if (u)
      for (let z of near(u, live(b, true)).slice(0, 2)) hit(b, u, z, 1, true);
  }
  for (let u of b.units) {
    if (!alive(u)) continue;
    u.moving = false;
    if (u.stun > t || u.hidden > t) continue;
    if (u.casting) {
      if (t >= u.casting.end) cast(b, u);
      continue;
    }
    if (u.recover > t || b.warnings.some((w) => w.id === u.id)) continue;
    let e = live(b, !u.enemy).filter((z) => !u.enemy || !(z.stealth > t));
    if (!e.length) continue;
    let v = fetchU(b, u.target);
    if (u.flank && !(u.cc > t)) {
      let rear = by(e, (z) => z.y)[0],
        edge = u.x > 4.5 ? 8.35 : 0.65;
      if (!u.rounded && Math.abs(u.x - edge) < 0.45) u.rounded = true;
      let waypoint = u.rounded
        ? rear
        : { x: edge, y: Math.max(rear.y, u.y - 3) };
      if (gap(u, rear) > 1.2 && t < 55) {
        u.moving = true;
        move(
          u,
          waypoint,
          Math.min(gap(u, waypoint), (u.v * passiveValue(u, "S3")) / 20),
        );
        u.target = rear.id;
        if (!(t % 3)) fx(b, "mist", u, null, "", 7);
        continue;
      }
      u.flank = false;
    }
    if (!e.includes(v) || t % 5 === 0) v = selectTarget(b, u, e);
    if (!v) continue;
    if (
      !u.enemy &&
      !(u.mute > t) &&
      u.castAt <= t &&
      [...u.skills]
        .sort(
          (a, b) =>
            Number(/^([HP]|W2)/.test(b.id)) - Number(/^([HP]|W2)/.test(a.id)),
        )
        .some((s) => startSkill(b, u, s))
    )
      continue;
    let d = gap(u, v);
    if (d <= u.dist + 0.01 && t >= u.atkAt) {
      basic(b, u, v);
      continue;
    }
    if (u.cc > t) continue;
    let x = u.x,
      y = u.y,
      close = near(u, e)[0],
      k = u.job;
    if (
      ["R0", "R2", "R3", "M1", "R1", "M3"].includes(k) &&
      gap(u, close) < (k === "R2" ? 2 : 1.65)
    )
      move(u, close, -u.v / 20);
    else if (d > u.dist) {
      if (k === "K0" || k === "K1" || k === "K2" || k[0] === "H") {
        let friends = live(b, false).filter((z) => u !== z),
          z =
            k === "H1" || k === "H3"
              ? by(friends, ratio)[0]
              : crowd(u, friends, 2.4);
        if (z && gap(u, z) > 2.2) v = z;
      }
      if ((k === "S0" || k === "S1") && d > 3.1 && u.y > 6)
        v = { x: u.x > 4.5 ? 8.35 : 0.65, y: v.y };
      move(u, v, Math.min(u.v / 20, d - u.dist + 0.01));
    }
    u.moving = Math.abs(u.x - x) + Math.abs(u.y - y) > 0.002;
    if (u.foot >= 2 && !(u.rest > t)) {
      u.foot = 0;
      u.stride = t + 100;
      u.rest = t + 140;
    }
  }
  // Separation is continuous, never snapped to board cells.
  let living = b.units.filter(alive);
  for (let i = 0; i < living.length; i++)
    for (let j = 0; j < i; j++) {
      let a = living[i],
        z = living[j],
        d = gap(a, z),
        r = a.boss || z.boss ? 1.04 : a.enemy === z.enemy ? 0.92 : 0.76;
      if (d < r && !(a.hidden > t || z.hidden > t)) {
        if (!d) a.x += 0.001;
        let push = (r - d) * 0.49;
        move(a, z, -push);
        move(z, a, -push);
      }
    }
  if (
    !b.units.some((u) => u.enemy && alive(u)) &&
    !b.warnings.some((w) => w.code === "E15")
  ) {
    if (b.wave === b.waves.length) b.result = "win";
    else if (!b.empty) {
      b.empty = t;
      b.glow = t + 100;
    }
  }
  if (
    !b.result &&
    (t >= b.limit ||
      (!live(b, false).length && !b.units.some((u) => u.revive > t)))
  )
    b.result = "fail";
  return b.result;
}
