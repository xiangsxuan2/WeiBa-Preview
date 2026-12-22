// 创建战场，推进单位行动和技能效果并判定胜负。由 tools/build.py 自动生成，请勿直接修改。
'use strict';

// combat/status.js
// 处理减速、打断、控制、光环和倒地触发效果。
// Inherited skills keep their level. Only the equipped class gets branch upgrades.
/** 检查技能与本职路线是否一致。参数：u（单位）、k（路线编号）。返回：本职转数，不匹配为0。 */
const rank = (u, k) => (u.path === k ? tier(u) : 0);
// 随机和指定来源共用状态键、计时与强度规则。
const giftPool = [
  "giftPower", "giftGuard", "giftRate", "giftStride", "giftCrit",
  "giftDodge", "giftWard", "giftDrain", "giftRegen", "giftPierce", "giftTempo",
  "giftCrane", "giftMirror", "giftRewind", "giftReach", "giftEcho",
  "giftComet", "giftBell", "giftRelay", "giftSeed", "giftTwins",
];
const hexPool = [
  "hexPower", "hexGuard", "hexRate", "hexSnare", "hexFlaw",
  "hexBlind", "hexVulnerable", "hexBlunt", "hexDecay", "hexWither", "hexLink",
  "hexFuse", "hexRecoil", "hexMagnet", "hexLeash", "hexCandy",
  "hexHive", "hexCompass", "hexReverse", "hexLonely", "hexKnell",
];
const seedGifts = giftPool.filter((key) => key !== "giftSeed");
// 保留与普通状态相同的结束步字段。存档经 JSON 往返时，永久状态也能保留数值。
const PERMANENT = Number.MAX_SAFE_INTEGER;
const ENEMY_GIFT_POWER = 0.15;
const ENEMY_MIRROR_CAP = 0.75;
// 新生先按临时或敌方永久状态换算成每秒最大生命百分比，再调整治疗倍率。
const giftRegenPercent = (strength, permanentEnemy, b) =>
  healingPercent(strength / (permanentEnemy ? 20 : 10), b);
const GIFT_CYCLE = 100; // 永久回溯与蒲公英每 5 秒结算一次。

// 固定项占用一个原有名额。巨盾长仅在巨盾存续时使用镜匣，破晓后停止回溯。
const signatureGift = {
  S1: "giftComet", S2: "giftMirror", S3: "giftEcho", S4: "giftTwins", S5: "giftSeed",
  B1: "giftComet", B2: "giftRelay", B3: "giftRewind",
};

// 第15关减员后仍用原第四个位置抽首领战技与永久增益。
function openingDrawSlot(stage,slot,code,version) {
  return version >= 3 && stage === 15 && slot === 2 && (code === "S2" || code === "S5") ? 3 : slot;
}

/** 敌情与实战共用本场的抽签。独立随机流让预览、波次间隔和重放不改变抽签。 */
function enemyOpening(stage, seed, wave, lineup, slot, code = lineup[slot], formation = null, version = 3) {
  const waveSeed = seed ^ Math.imul(wave, 0x9e3779b1);
  const elite = stage >= 4 && !isBoss(stage) && slot < lineup.length &&
    !lineup.some((k) => PERIOD[k]) &&
    slot === Math.floor(rnd({ r: waveSeed ^ 0x61c88647 }, "r") * lineup.length);
  const count = (code.startsWith("B") ? 3 : code.startsWith("S") ? 2 : Number(elite)) +
    (stage > 30 ? 2 : 0);
  const drawSlot = openingDrawSlot(stage,slot,code,version);
  const draw = { r: waveSeed ^ Math.imul(drawSlot + 1, 0x27d4eb2d) ^ 0x165667b1 };
  const variant = enemyVariant(seed, wave, lineup, slot, code);
  const fixed = signatureGift[code];
  const gifts = fixed
    ? [fixed, ...randomTargets(draw, giftPool.filter(k => k !== fixed), count - 1)]
    : randomTargets(draw, giftPool, count);
  // 春雨阵已有周期回复。只替换冲突位，保留合奏、另一项随机增益与战斗随机流。
  const excludeRegen = stage === 20 && code === "B2" && formation?.id === "rain" ||
    version >= 2 && stage === 30 && code === "B3";
  if (excludeRegen && gifts.includes("giftRegen")) {
    const pool = giftPool.filter(k => !gifts.includes(k) && k !== "giftRewind");
    gifts[gifts.indexOf("giftRegen")] = battlePick(draw, pool);
  }
  return { elite, variant, gifts };
}
const impairments = [
  "stun",
  "cc",
  "mute",
  "taunt",
  "dark",
  "slow",
  "frail",
  "iceShard",
  "spores",
  "frostGuard",
  "mist",
  "rot",
  "weak",
  "exposed",
  "shred",
  "chill",
  ...hexPool,
];
/** 返回当前生效的强度。到期与净化都以结束时间为准。 */
const intensity = (u, key, t) => u[key] > t ? u[key + "By"] : 0;

// 固定效果不消耗战斗随机数。负面效果统一检查免疫与持续时间抗性。
function grantSign(b, source, target, key, power, seconds) {
  if (!alive(target)) return;
  const harm = hexPool.includes(key);
  if (harm && target.immune > b.t) return;
  const ticks = Math.max(1, Math.round(seconds * 20 * (harm ? target.resist || 1 : 1)));
  return applyEnchantment(b, target, key, power, b.t + ticks, source);
}

// 条件增益可被驱散，需要跨过加时起点，又要与不可驱散的永久增益区分。
const conditionalEnd = (b) => hasOvertime(b) ? PERMANENT - 1 : b.limit + 1;
// 只在进入条件时赋予，使驱散有效。离开时保留其他来源与永久同名增益。
function conditionalGift(b, u, key, power, active) {
  if (!!u.conditionActive === active) return;
  u.conditionActive = active;
  if (active) applyEnchantment(b, u, key, power, conditionalEnd(b), u);
  else if (u[key] === conditionalEnd(b)) u[key] = 0;
}

// 仅驱散临时祝福或号角。永久增益、光环和盾本体不受影响。
function dispelGift(b, u, offense = false) {
  const pool = offense ? ["giftPower","giftRate","horn","giftCrit","giftPierce","giftEcho", ...giftPool] : [...giftPool, "horn"];
  const key = pool.find(k => u[k] > b.t && u[k] !== PERMANENT);
  if (!key) return false;
  u[key] = 0;
  fx(b, "mist", u, null, "驱散", 10);
  return true;
}

/** 同名取强，等强刷新。持续结算沿用下次触发时间，避免频繁施加推迟首跳。 */
function enchant(b, z, q, secs, harm = false, source = z, pool = harm ? hexPool : giftPool, count = 1) {
  if (!alive(z) || (harm && z.immune > b.t)) return;
  if (count === 1) return grantSign(b, source, z, battlePick(b, pool), q, secs);
  // 多项减益不重复抽取。已有更强的同名效果时，另一项仍独立结算。
  for (const key of randomTargets(b, pool, count))
    grantSign(b, source, z, key, q, secs);
}

function applyEnchantment(b, z, key, q, end, source) {
  const harm = hexPool.includes(key);
  const active = z[key] > b.t;
  if (z[key] === PERMANENT || (active && z[key + "By"] > q)) return;
  if (key === "giftDrain") z.drainOrigin = "giftDrain";
  z[key + "By"] = q;
  z[key] = end;
  (z.time ??= {})[key] = b.t;
  // 刷新沿用计数、位置和周期起点。净化、自然到期后重新抽中才开始新一轮。
  if (!active) {
    if (key === "giftRewind") z.rewindHp = z.hp;
    if (key === "giftMirror") z.mirrorCharge = 0;
    if (key === "giftComet") z.cometDistance = 0;
    if (key === "hexLeash") z.leashPoint = spot(z);
    if (key === "hexCandy") z.candyLast = null;
    if (key === "hexHive") z.hiveHits = 0;
    if (key === "hexKnell") z.knellAt = b.t;
    if (["giftBell", "hexMagnet", "hexLonely"].includes(key)) z[key + "First"] = b.t + 20;
  }
  if (harm && ["hexFuse", "hexMagnet", "hexLeash", "hexCandy", "hexHive", "hexLonely",
    "hexKnell", "hexRecoil", "hexReverse"].includes(key)) {
    z[key + "Source"] = source.id;
    z[key + "Power"] = source.atk ?? source.power;
  }
  if (key === "giftTempo" && !active) z.tempoProgress = 0;
  if (key === "giftRegen" || key === "hexDecay") {
    if (!active) z[key + "First"] = b.t + 20;
    z[key + "Source"] = source.id;
    if (harm) z.decayPower = source.atk ?? source.power;
  }
  return key;
}

/** 每步只结算一次。3 秒效果在第 20、40、60 步生效，最后一跳包括到期步。 */
function tickEnchantments(b, u) {
  const t = b.t;
  if (u.giftTempo >= t) {
    u.tempoProgress += u.giftTempoBy;
    if (u.tempoProgress >= 1 - 1e-9) {
      u.tempoProgress -= 1;
      for (const k in u.cds) if (u.cds[k] > t) u.cds[k]--;
      if (u.enemy) {
        if (u.trickAt > t) u.trickAt--;
        if (u.artAt > t) u.artAt--;
        if (u.cast > t) u.cast--;
      }
    }
  }
  if (signPulse(u, "giftRegen", t)) {
    const amount = u.max * giftRegenPercent(u.giftRegenBy * 100, u.enemy && u.giftRegen === PERMANENT, b) / 100;
    healFrom(b, "giftRegen", fetchU(b, u.giftRegenSource), u, amount);
  }
  if (signPulse(u, "hexDecay", t)) {
    hitFrom(b, "hexDecay", fetchU(b, u.hexDecaySource), u, u.hexDecayBy, true, false, u.decayPower, 0, "dot");
  }
  if (alive(u)) tickSpecialSigns(b, u);
}
/** 列出仍生效的异常状态。参数：b（战场）、v（目标）。返回：状态键列表。 */
const debuffs = (b, v) => impairments.filter(/* 筛选仍生效的异常。参数：k。返回：是否匹配。 */ (k) => v[k] > b.t);
/** 按上限解除异常状态。参数：b（战场）、v（目标）、n（最多解除数）。返回：实际解除数。 */
function clean(b, v, n) {
  let keys = debuffs(b, v).slice(0, n);
  keys.forEach(/* 清除异常状态。参数：k。返回：赋入值。 */ (k) => (v[k] = 0));
  if (keys.includes("cc")) delete v.netSource;
  return keys.length;
}
/** 施加减速并保留较强效果。参数：b（战场）、v（目标）、q（减速强度）、d（持续步数）。返回：无。 */
function slow(b, v, q, d) {
  if (v.immune > b.t) return;
  if (!(v.slow > b.t) || v.slowBy < q) v.slowBy = q;
  v.slow = Math.max(v.slow || 0, b.t + Math.ceil(d * (v.resist || 1)));
}
/** 刷新易伤效果。参数：b（战场）、v（目标）、q（易伤强度）。返回：无。 */
function expose(b, v, q) {
  v.exposure = v.exposed > b.t ? Math.max(q, v.exposure) : q;
  v.exposed = b.t + 60;
}
/** 取消可打断的首领预警。参数：b（战场）、u（施法者）。返回：是否取消了预警。 */
function interrupt(b, u) {
  let before = b.warnings.length;
  b.warnings = b.warnings.filter(
    /* 筛选需保留的预警。参数：w。返回：是否匹配。 */
    (w) => w.id !== u.id || (!w.art && !["S4", "S5", "B2"].includes(w.code)),
  );
  return b.warnings.length < before;
}
/** 检查免疫与抗性后施加控制。参数：b（战场）、u（目标）、key（控制类型）、length（持续步数）。返回：是否生效。 */
function control(b, u, key, length) {
  if (
    !alive(u) ||
    u.immune > b.t ||
    (u.big && key === "taunt") ||
    (u.recent > b.t && u.lastCC <= b.t)
  )
    return false;
  if (u.tal === 98 && !u.iron) {
    u.iron = b.t + 120;
    return false;
  }
  if (!u.enemy && flags(b, 60) && !u.starlit) {
    u.starlit = true;
    fx(b, "bless", u, null, ITEM[60].name);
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
/** 更新进阶职业的光环加成。参数：b（战场）、u（单位）、friends（友军列表）。返回：无。 */
function advancedAuras(b, u, friends) {
  let t = b.t,
    neighbors = within(u, 3, friends);
  u.resist = 1 - Math.max(0, ...neighbors.map((p) => racialRate(p, 7)));
  if (u.iron > t) {
    u.armor += 35;
    u.res += 35;
  }
  if (u.roarGuard > t) {
    u.armor += u.roarGuardBy;
    u.res += u.roarGuardBy;
  }
  if (u.combo > t) u.rate += u.comboBy;
  const focus =
    passiveValue(u, "W2") *
    live(b, true).filter(/* 筛选锁定自身的敌人。参数：e。返回：是否匹配。 */ (e) => e.target === u.id).length;
  u.armor += focus;
  u.res += focus;
  const oath = classAura(u, friends, "P1"), sun = classAura(u, friends, "K1");
  addReduction(u, "P1p", oath);
  u.damageAura = classAura(u, friends, "P2");
  u.rate += sun;
  if (focus) u.auras.push("focus");
  if (oath || passiveLevel(u, "P1")) u.auras.push("oath");
  if (u.damageAura) u.auras.push("judgment");
  if (sun) u.auras.push("sun");
  if (u.resist < 1) u.auras.push("steady");
}
/** 处理单位倒地后的触发效果。参数：b（战场）、v（倒地单位）。返回：无。 */
function onDefeated(b, v) {
  delete v.netSource;
  if (b.balanceVersion >= 2) transferOnDefeat(b, v);
  deathSigns(b, v);
  if (v.code === "E15") warn(b, v, "E15", spot(v), 1.5);
  fx(b, "down", v, null, "", 9);
}


// combat/enchantments.js
// 按战斗事件结算随机状态。追加伤害都走非直接命中，不再触发普攻、反射或集火计数。
function signTrail(b, key, from, to = from) {
  fx(b, "sign", from, to, "", 9).sign = key;
}

function signHit(b, source, v, power, factor, key, from = source) {
  if (!alive(v) || !source || power <= 0) return;
  signTrail(b, key, from, v);
  hitFrom(b, key, source, v, factor, true, false, power, 0, "status");
}

// 诅咒伤害采用施加时的攻击快照，来源即使已倒下也能正确记入战报。
function curseHit(b, bearer, key, scale = 1, target = bearer, from = bearer) {
  signHit(b, fetchU(b, bearer[key + "Source"]), target,
    bearer[key + "Power"], scale * bearer[key + "By"], key, from);
}

function explodeSeed(b, u) {
  u.hexFuse = 0;
  const others = within(u, 2, live(b, u.enemy)).filter((v) => v !== u);
  fx(b, "meteor", u, null, 2, 10);
  curseHit(b, u, "hexFuse", 2);
  for (const z of near(u, others).slice(0, 2)) curseHit(b, u, "hexFuse", 2, z);
}

function deathSigns(b, fallen) {
  if (fallen.hexFuse >= b.t && fallen.hexFuse > 0) explodeSeed(b, fallen);
  for (const z of live(b, fallen.enemy)) {
    if (z.hexKnell > b.t && z.knellAt <= b.t && alive(z)) {
      // 先记入冷却，避免倒地连锁在同一步内重复敲钟。
      z.knellAt = b.t + 10;
      curseHit(b, z, "hexKnell", 2, z, fallen);
    }
  }
}

const signPulse = (u, key, t) =>
  u[key] >= t && t >= u[key + "First"] && (t - u[key + "First"]) % 20 === 0;

// 敌方增益与伙伴增益共用事件和数值，目标始终按持有者的阵营选择。
const giftTarget = (b, u, from = u) =>
  near(from, u.enemy ? visibleParty(b) : live(b, true))[0];
const giftDue = (u, key, t) => u[key] === t ||
  (u[key] === PERMANENT && t > u.time[key] && (t - u.time[key]) % GIFT_CYCLE === 0);

function tickSpecialSigns(b, u) {
  const t = b.t;
  const delay = u.giftRewind === PERMANENT ? u.rewindDelay || 0 : 0;
  if (giftDue(u, "giftRewind", t - delay)) {
    if (u.hp < u.rewindHp) {
      signTrail(b, "giftRewind", u);
      healFrom(b, "giftRewind", u, u, (u.rewindHp - u.hp) * healRate(b, u.giftRewindBy * 200));
    }
    if (u.giftRewind === PERMANENT) u.rewindHp = u.hp;
  }
  if (giftDue(u, "giftSeed", t)) {
    const others = near(u, live(b, u.enemy).filter((z) => z !== u));
    const pal = (u.code === "S5" && others.find(z => z.reinforcement)) || others[0] || u;
    const pool = seedGifts.filter((k) => pal[k] !== PERMANENT && !(k === "giftRewind" && pal.dawn));
    signTrail(b, "giftSeed", u, pal);
    enchant(b, pal, u.giftSeedBy, 2, false, u, pool);
  }
  if (signPulse(u, "giftBell", t)) {
    if (clean(b, u, 1)) {
      signTrail(b, "giftBell", u);
      healFrom(b, "giftBell", u, u, u.atk * healRate(b, u.giftBellBy * 100));
    } else {
      signHit(b, u, giftTarget(b, u), u.atk, u.giftBellBy / 2, "giftBell");
    }
  }
  if (!alive(u)) return;
  if (u.netSource != null && !(u.cc > t)) {
    const source = fetchU(b, u.netSource);
    delete u.netSource;
    if (source) grantSign(b, source, u, "hexLeash", 0.12, 3);
  }
  if (u.hexFuse === t && t > 0) explodeSeed(b, u);
  if (!alive(u)) return;
  if (u.hexLeash > 0 && u.hexLeash >= t && gap(u, u.leashPoint) >= 2) {
    u.hexLeash = 0;
    const old = spot(u);
    if (!u.boss && !(u.immune > t)) move(u, u.leashPoint, gap(u, u.leashPoint));
    curseHit(b, u, "hexLeash", 2, u, old);
  }
  if (!alive(u)) return;
  if (signPulse(u, "hexMagnet", t)) {
    const others = within(u, 3, live(b, u.enemy)).filter((z) => z !== u && !(z.immune > t));
    for (const z of near(u, others).slice(0, 2)) {
      if (!alive(u)) break;
      if (!z.boss) move(z, u, Math.min(1, Math.max(0, gap(z, u) - 0.9)));
      curseHit(b, u, "hexMagnet", 0.5, z);
    }
  }
  if (signPulse(u, "hexLonely", t) && !live(b, u.enemy).some((z) => z !== u && gap(z, u) <= 2))
    curseHit(b, u, "hexLonely", 2);
}

/** 只累计主动行走的距离，碰撞挤开与强制位移不会蓄积星步。 */
function cometStep(b, u, distance) {
  u.cometDistance += distance;
  while (u.cometDistance >= 1.5) {
    u.cometDistance -= 1.5;
    signHit(b, u, giftTarget(b, u), u.atk, 1.5 * u.giftCometBy, "giftComet");
  }
}

// 冲锋沿途按星步间距发射，另设单次上限。不会将整段路程的星弹集中打在终点。
function chargeStars(b, u, from) {
  const length = gap(from, u);
  const count = Math.min(3, Math.floor(length / 1.5));
  for (let i = 1; i <= count; i++) {
    const point = lineTo(from, u, length * i / (count + 1));
    signHit(b, u, giftTarget(b, u, point), u.atk, 1.5 * u.giftCometBy, "giftComet", point);
  }
}

// 镜匣按命中时的攻击力限制本次追加法伤，释放后清空全部蓄力。
function mirrorReleasePower(u) {
  if (u.code === "E30" && u.giftMirror !== PERMANENT) return Math.min(u.mirrorCharge, u.atk * 0.5);
  return u.enemy && u.giftMirror === PERMANENT
    ? Math.min(u.mirrorCharge, u.atk * ENEMY_MIRROR_CAP)
    : u.mirrorCharge;
}

/** 每次普攻只结算一次，多段普攻不会反复赠盾或召唤残影。 */
function basicSigns(b, u, v) {
  if (!alive(u)) return;
  if (u.hexRecoil > b.t) {
    const others = within(u, 3, live(b, u.enemy)).filter((z) => z !== u);
    signHit(b, fetchU(b, u.hexRecoilSource), near(u, others)[0] || u,
      u.atk, u.hexRecoilBy, "hexRecoil", u);
    if (!alive(u)) return;
  }
  if (u.giftMirror > b.t && u.mirrorCharge > 0) {
    const target = alive(v) ? v : giftTarget(b, u, v);
    signHit(b, u, target, mirrorReleasePower(u), 1, "giftMirror");
    u.mirrorCharge = 0;
  }
  if (u.giftCrane > b.t) {
    const pal = by(live(b, u.enemy), ratio)[0];
    if (shield(b, u, pal, u.atk * u.giftCraneBy, 40, "纸鹤")) signTrail(b, "giftCrane", u, pal);
  }
  if (u.giftEcho > b.t) {
    b.jobs.push({ kind: "afterimage", at: b.t + 8, u: u.id, v: v.id,
      p: spot(v), power: u.atk, w: u.giftEchoBy });
  }
}

/** 成功施法时合奏，优先邀请攻击最高的另一位伙伴。 */
function playDuet(b, u, q) {
  const pal = by(live(b, u.enemy).filter((z) => z !== u), (z) => -z.atk)[0];
  if (!pal && u.code === "B2") return;
  const striker = pal || u;
  signHit(b, striker, giftTarget(b, u), striker.atk, 2 * q, "giftRelay");
}

/** 每次直接攻击命中时，处理镜面反击、换人奖励和蜂巢计数。 */
function directSigns(b, u, v, lost, absorbed) {
  if (v.code === "E30" && lost > 0 && !v.usedMirror) {
    v.usedMirror = true;
    grantSign(b, v, v, "giftMirror", 0.1, 3);
  }
  // 伙伴镜匣也储存直接攻击被盾抵挡的实际伤害。破盾加倍消耗的盾值不计入。
  const received = lost + (v.enemy ? 0 : absorbed);
  if (v.giftMirror > b.t && received > 0 && v.code !== "S2") {
    v.mirrorCharge += received * v.giftMirrorBy;
    signTrail(b, "giftMirror", v);
  }
  if (v.hexCandy > b.t) {
    if (v.candyLast != null && v.candyLast !== u.id) {
      const source = fetchU(b, v.hexCandySource);
      if (healFrom(b, "hexCandy", source, u, v.hexCandyPower * healRate(b, v.hexCandyBy * 100))) signTrail(b, "hexCandy", v, u);
    }
    v.candyLast = u.id;
  }
  if (v.hexHive > b.t && alive(v) && ++v.hiveHits === 3) {
    v.hiveHits = 0;
    curseHit(b, v, "hexHive", 2);
  }
}


// combat/report.js
// 按施予者、对象、来源合并相同结算，不保留逐帧日志。只存编号与数字，随战场一起存读。
function recordAmounts(b, u, v, source, amounts) {
  if (!b.sources) return;
  source ||= "其他效果";
  const id = u.id + ":" + v.id + ":" + source;
  const row = b.sources[id] ??= { from: u.id, to: v.id, source };
  for (const k in amounts) {
    if (amounts[k]) row[k] = (row[k] || 0) + amounts[k];
  }
  return row;
}

// 只解释已发生的治疗。按急救、枯萎、受疗加减的顺序分摊取整差额，不参与战斗计算。
function recordHealing(b, u, v, source, base, boosted, adjusted, effective, items) {
  if (!b.sources) return;
  const row = recordAmounts(b, u, v, source, {
    heals: 1, base: recoveryAmount(base), adjusted, healed: effective,
    overflow: adjusted - effective,
  });
  let last = recoveryAmount(base);
  function delta(name, next) {
    const mods = row.mods ??= {};
    mods[name] = (mods[name] || 0) + next - last;
    last = next;
  }
  if (boosted !== base) delta("T99", recoveryAmount(boosted));
  const beforeRecv = boosted * (1 - Math.min(0.8, 2 * intensity(v, "hexWither", b.t)));
  if (beforeRecv !== boosted) delta("hexWither", recoveryAmount(beforeRecv));
  let factor = 1;
  function change(name, n) {
    if (!n) return;
    factor += n;
    delta(name, recoveryAmount(beforeRecv * Math.max(0, factor)));
  }
  if (v.recv) {
    const spring = v.auras?.includes("spring") ? talentStatsFor(b, v.tal)?.spring / 100 : 0;
    if (spring) change("T" + v.tal, spring);
    const bamboo = v.bambooRecv ? healRate(b, 8) : 0;
    if (bamboo) change("I37", bamboo);
    const rest = v.recv - (spring || 0) - bamboo;
    if (Math.abs(rest) > 1e-9) change(b.boon?.heal ? "奇遇受疗加成" : "受疗加成", rest);
  }
  for (const id in items) change("I" + id, items[id]);
  if (v.rot > b.t) change("腐朽", -0.35);
  if (v.dark > b.t) change("暗幕", -0.25);
  else if (v.spores > b.t && !(v.rot > b.t)) change("腐孢", -0.15);
  if (last !== adjusted) delta("其他受疗修正", adjusted);
}

// 同次直接命中的多件吸血道具合算一次，不能拆开取整或重复触发连心阵。
function drainLabel(u, wolf) {
  const ids = (u.recoveryItems || []).filter(id => itemBonuses[id]?.drain);
  if (wolf) ids.push(71);
  return ["道具吸血", ...ids.map(id => "I" + id)].join("/");
}

// 同一乘区按结算顺序逐项计算差值。显示各来源和取整后的净额，绝不重算闪避或暴击。
function recordHitBreakdown(row, raw, base, magic, crit, boosts, reductions, damage, beforeOvertime, n, dealt) {
  const parts = row.damageMods ??= {};
  let last = 0;
  function add(name, amount) {
    if (amount !== last) parts[name] = (parts[name] || 0) + amount - last;
    last = amount;
  }
  add("基础伤害", Math.floor(raw));
  if (crit) add("暴击加成", Math.floor(raw * 1.5));
  add(magic ? "魔抗" : "护甲", Math.floor(base));
  let def = 0;
  for (const [name, rate] of reductions) {
    def += rate;
    add(name, Math.max(1, Math.floor(base * (1 - clamp(def, 0, 0.65)))));
  }
  add("最低伤害", damage(0));
  let bonus = 0;
  for (const [name, rate] of boosts) {
    bonus += rate;
    add(name, damage(bonus));
  }
  add("取整修正", beforeOvertime);
  add("加时增伤", n);
  add("超出剩余生命与盾值", dealt);
}

// 保存本步重算的减伤分项。按战斗时点记录，避免复盘按结算后的站位倒推。
function addReduction(u, key, amount) {
  u.reduction += amount;
  if (u.reductions && amount) u.reductions.push([key, amount]);
}


// combat/fighters.js
// 创建战场和战斗单位，结算伤害、治疗与护盾，记录声画效果。
// A battle is a deterministic clock. The renderer only consumes units and short-lived cues.
/** 计算直线距离。参数：a（第一点）、b（第二点）。返回：距离。 */
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
  /** 计算剩余生命比例。参数：a（单位）。返回：当前生命占比。 */
  ratio = (a) => a.hp / a.max;
/** 按评分、生命和编号升序排序。参数：list（单位列表）、f（评分函数）。返回：排序副本。 */
const by = (list, f) =>
  [...list].sort(/* 按评分与生命优先比较。参数：a、b。返回：排序差值。 */ (a, b) => f(a) - f(b) || a.hp - b.hp || a.id - b.id);
/** 按距离从近到远排序。参数：a（参照点）、list（单位列表）。返回：排序副本。 */
const near = (a, list) => by(list, /* 计算距离。参数：b。返回：排序分值。 */ (b) => gap(a, b)),
  /** 筛选圆形范围内的单位。参数：o（圆心）、r（半径）、list（单位列表）。返回：命中列表。 */
  within = (o, r, list) => list.filter(/* 筛选范围内单位。参数：t。返回：是否匹配。 */ (t) => gap(o, t) <= r + 0.0001);
/** 优先选取周围单位密集的目标。参数：a（参照点）、list（候选列表）、r（半径）。返回：目标或undefined。 */
const crowd = (a, list, r) =>
  by(near(a, list),
    /* 计算聚集度与距离评分。参数：b。返回：排序分值。 */
    (b) => -within(b, r, list).length * 100 + gap(a, b))[0];
/** 复制当前位置。参数：a（单位）。返回：坐标对象。 */
const spot = (a) => ({ x: a.x, y: a.y });
/** 从起点沿指定方向延伸。参数：a（起点）、b（方向点）、d（距离）。返回：终点坐标。 */
function lineTo(a, b, d) {
  let f = d / Math.max(0.001, gap(a, b));
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
}
/** 检测目标是否落在线形区域内。参数：a（起点）、b（终点）、t（目标）、width（线宽）。返回：是否命中。 */
function inline(a, b, t, width) {
  let dx = b.x - a.x,
    dy = b.y - a.y,
    len = Math.hypot(dx, dy);
  // 起点与终点重合时只命中原地，避免退化的线段覆盖全场。
  if (len < 0.001) return gap(a, t) <= width * 0.5;
  const u = ((t.x - a.x) * dx + (t.y - a.y) * dy) / len;
  return (
    u >= -0.05 &&
    u <= len + 0.15 &&
    Math.abs((t.x - a.x) * dy - (t.y - a.y) * dx) <= width * 0.5 * len
  );
}
/** 检查单位存在且生命为正。参数：u（单位）。返回：存活判断值。 */
const alive = (u) => u && u.hp > 0,
  /** 查找已学技能。参数：u（单位）、k（技能编号）。返回：技能等级，未学习为0。 */
  knows = (u, k) => u.skills.find(/* 查找指定技能。参数：s。返回：是否匹配。 */ (s) => s.id === k)?.lv || 0;
/** 累计剩余护盾。参数：u（单位）。返回：总护盾量。 */
const guard = (u) => u.sh.reduce(/* 累加。参数：n、x。返回：护盾总量。 */ (n, x) => n + x.n, 0),
  /** 计算技能升级倍率。参数：n（技能等级）。返回：每级增加15%的倍率。 */
  boost = (n) => 1 + 0.15 * (n - 1),
  /** 计算增益升级倍率。参数：n（技能等级）。返回：每级增加8%的倍率。 */
  buff = (n) => 1 + 0.08 * (n - 1);
// 旧回放没有保存概率上限。新战场连同后续波次和援军的普攻间隔一起保存。
const legacyHitCaps = { crit: 0.75, dodge: 0.45 };
const BALANCE_VERSION = 8;
const healRate = (b, percent) => healingPercent(percent, b) / 100;
/** 根据阵容和遭遇配置创建战斗。参数：g（旅程）。返回：初始战场。 */
function battle(g) {
  let stage = g.stage,
    e = encounter(g),
    b = {
      stage,
      map: g.map,
      // 开场快照保留规则版本。旧战场没有此字段，后续出兵和施法仍沿用原规则。
      balanceVersion: BALANCE_VERSION,
      sources: {},
      attackRules: {
        ...HIT_CAPS,
        enemyCd: Object.fromEntries(Object.entries(TROOPS).map(([id, role]) => [id, role.cd])),
      },
      formation: activeFormation(g),
      enemyFormation: drawEnemyFormation(g),
      boon: { ...g.boon },
      t: 0,
      r: e.seed,
      trickSeed: e.seed,
      no: 1000,
      waves: battleWaves(g),
      wave: 0,
      next: 0,
      limit: (isBoss(stage) ? 75 : 45) * 20,
      units: [],
      fx: [],
      warnings: [],
      jobs: [],
      items: [...g.items],
      history: [],
      moments: [],
      uid: 0,
    };
  for (let p of field(g)) {
    let a = {
      ...stats(p, g, b.formation),
      recoveryItems: g.items.filter(id => (itemBonuses[id]?.recv || itemBonuses[id]?.drain) &&
        itemApplies(id, p, g, field(g))),
      ...copy(p),
      job: idOf(p),
      x: p.x * 8 + 0.5,
      y: 8.1 + p.y * 3.6,
      enemy: false,
    };
    b.units.push(initFighter(a));
  }
  for (let u of b.units) {
    openItems(b, u);
    if (g.boon.shield)
      shield(
        b,
        u,
        u,
        u.max * g.boon.shield,
        eventShieldSeconds(g.boon.shield) * 20,
        "奇遇护盾",
      );
    openTalent(b, u);
  }
  if (b.formation) remember(b, b.formation.name + " · 生效");
  if (b.enemyFormation) remember(b, "敌方阵型 · " + b.enemyFormation.name);
  spawn(b);
  return b;
}
/** 重置生命、护盾及行动状态。参数：u（单位）。返回：初始化后的原单位。 */
function initFighter(u) {
  Object.assign(u, {
    dmg: 0,
    damageByType: { physical: 0, magic: 0, dot: 0, status: 0 },
    kills: 0,
    received: 0,
    absorbed: 0,
    healing: 0,
    shielding: 0,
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
/** 筛选存活且未隐藏的指定阵营单位。参数：b（战场）、enemy（是否敌方）。返回：单位列表。 */
const live = (b, enemy) =>
    b.units.filter(
      /* 筛选存活可见单位。参数：u。返回：是否匹配。 */
      (u) => u.hp > 0 && !(u.hidden > b.t) && u.enemy === enemy),
  /** 查找战斗单位。参数：b（战场）、id（单位编号）。返回：单位或undefined。 */
  fetchU = (b, id) => b.units.find(/* 查找指定单位。参数：u。返回：是否匹配。 */ (u) => u.id === id);
// A cue describes a resolved impact, not a particle. Multi-target hits
// share one onset per tick. Playback never consumes battle randomness.
/** 把音效加入本步播放队列。参数：b（战场）、id（音效编号）。返回：无。 */
function cueSound(b, id) {
  const sounds = (b.audio ??= []);
  if (!sounds.includes(id)) sounds.push(id);
}
/** 选择武器攻击音效。参数：u（攻击者）。返回：音效编号。 */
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
/** 保留原武器声，按攻击者和武器类型另外选择命中声。 */
function basicImpact(u, magic) {
  if (u.enemy) {
    if (magic) return "impact_shade";
    return u.dist >= 3 ? "impact_stone" : "impact_claw";
  }
  if (magic) return "impact_spark";
  if (u.dist >= 3) return "impact_arrow";
  return "FP".includes(u.job[0]) ? "impact_fist" : "impact_cut";
}

/** 只给命中的技能叠加冲击声。回声仍按间接伤害结算，持续伤害不经过这里。 */
function skillHit(b, ...args) {
  return skillHitFrom(b, "技能", ...args);
}
function skillHitFrom(b, origin, u, v, factor, magic, direct = true, power, pierce) {
  if (!hitFrom(b, origin, u, v, factor, magic, direct, power, pierce)) return false;
  if (u.boss) cueSound(b, magic ? "impact_nova" : "impact_quake");
  else if (u.enemy) cueSound(b, magic ? "impact_storm" : "impact_crush");
  else cueSound(b, magic ? "impact_flare" : "impact_cleave");
  return true;
}
/** 登记战斗特效并返回记录，供施法时标明本次技能类型。 */
function fx(b, k, a, c, text = "", len = 12) {
  const effect = {
    k,
    source: a.id,
    target: c?.id,
    x: a.x,
    y: a.y,
    dx: c?.x ?? a.x,
    dy: c?.y ?? a.y,
    text,
    t: b.t,
    len,
  };
  b.fx.push(effect);
  return effect;
}
// 只保存出手那一刻的目标、朝向和技能。表现层不改变单位位置，也不额外抽取战斗随机数。
function poseCue(b, u, v, skill = "", kind = "attack") {
  const cue = fx(b, "pose", u, v, "", kind === "attack" ? 9 : kind === "follow" ? 8 : 20);
  cue.skill = skill;
  cue.kind = kind;
  cue.swing = u.hits % 2 ? -1 : 1;
  cue.rank = u.enemy ? (u.big ? 3 : u.boss || u.elite ? 2 : 1)
    : skill ? Math.max(1, rank(u, skill)) : 0;
  return cue;
}
// 范围落点、跳弹、追加段可能没有施法者坐标，按产生顺序关联本次技能。
function styleEffects(b, start, skill, level) {
  for (let i = start; i < b.fx.length; i++) {
    const z = b.fx[i];
    z.skill ??= skill;
    z.rank ??= level;
  }
}
/** 记录战斗消息。参数：b（战场）、s（消息）。返回：无。 */
function remember(b, s) {
  b.history.unshift((b.t / 20).toFixed(1) + "秒 · " + s);
  b.history.length = Math.min(b.history.length, 40);
}

// 只存复盘所需的战斗步、单位编号和现场数值。回放用开场快照重算，不在存档里逐帧复制战场。
function recordMoment(b, kind, target, source, detail) {
  (b.moments ??= []).push({
    t: b.t, wave: b.wave, kind, target: target.id, source: source.id, ...detail,
  });
}
function recordDefeat(b, u, v, hp, had, impact, direct) {
  const detail = { hp, shield: had, type: impact?.damage, crit: impact?.k === "crit" };
  if (v.enemy && v.boss && !u.enemy) {
    // 命中时点名，后续反伤、持续伤害或同一步复活都不改变这一刻的在场者。
    detail.alone = alive(u) && !b.units.some((z) => !z.enemy && z !== u && alive(z));
    detail.arrow = !!impact?.arrow;
  }
  if (!v.enemy) {
    detail.shared = !!impact && impact.source !== v.id;
    detail.focus = live(b, true).filter((z) => z.target === v.id).length;
    // 震地战吼以施法者为圆心，检查攻击者是否超出所有在场战吼的范围。
    if (direct && !detail.shared && u.enemy && alive(u) && !u.big) {
      const guards = live(b, false).filter((z) => knows(z, "W2"));
      const defender = near(u, guards)[0];
      if (defender && guards.every((z) => gap(z, u) > tuning(z, "W2").radius + 0.0001)) {
        detail.guardId = defender.id;
        detail.distance = gap(defender, u);
        detail.radius = tuning(defender, "W2").radius;
      }
    }
  }
  recordMoment(b, "down", v, u, detail);
}
// 消除百分比乘算的浮点尾差，例如 100 × 58% 应为 58。实际小数仍向下取整。
const recoveryAmount = (n) => Math.floor(n + 1e-9);
/** 施加或刷新同名护盾。参数：b（战场）、u（来源）、v（目标）、n（护盾量）、d（持续步数）、name（护盾名）。返回：生效为true，否则为undefined。 */
function shield(b, u, v, n, d, name, origin = name) {
  if (!alive(v)) return;
  const original = recoveryAmount(n);
  n = recoveryAmount(n * (1 - Math.min(0.8, 2 * intensity(v, "hexWither", b.t))));
  const weakened = original - n;
  let old = v.sh.find(/* 查找同名护盾。参数：k。返回：是否匹配。 */ (k) => k.name === name);
  if (old && old.n > n) {
    recordAmounts(b, u, v, origin, { denied: 1, discarded: n, weakened });
    return;
  }
  v.sh = v.sh.filter(/* 筛选其他护盾。参数：k。返回：是否匹配。 */ (k) => k.name !== name);
  n = Math.min(n, Math.floor(v.max * 0.65) - guard(v));
  if (n > 0) {
    const ward = { name, n, end: b.t + d, source: u.id };
    if (b.sources && origin !== name) ward.origin = origin;
    v.sh.push(ward);
    recordAmounts(b, u, v, origin, { shields: 1, granted: n, replaced: old?.n, weakened, capped: original - weakened - n });
    if (v.code === "E02") conditionalGift(b, v, "giftGuard", 0.1, true);
    v.sh.sort(/* 按到期时间升序比较。参数：a、b。返回：排序差值。 */ (a, b) => a.end - b.end);
    fx(b, "shield", v, null, "+" + n);
    const mercy = passiveValue(u, "H3", b);
    if (mercy) healFrom(b, "H3p/" + origin, u, v, (n * mercy) / 100);
    return true;
  }
  recordAmounts(b, u, v, origin, { denied: 1, weakened, capped: original - weakened });
}
/** 恢复生命并记录治疗量。参数：b（战场）、u（治疗者）、v（目标）、n（基础治疗量）。返回：生效为true，否则为undefined。 */
function heal(b, u, v, n, canRelay = true, skill = "", overflowCap = 0) {
  return healFrom(b, skill || "治疗", u, v, n, canRelay, skill, overflowCap);
}
function healFrom(b, origin, u, v, n, canRelay = true, skill = "", overflowCap = 0) {
  if (!alive(v)) return;
  const base = n, items = b.sources ? {} : null;
  if (u.tal === 99 && n > 0 && ratio(v) < 0.4 && !(u["em" + v.id] > b.t)) {
    n *= 1 + healRate(b, 50);
    clean(b, v, 1);
    u["em" + v.id] = b.t + 80;
  }
  const adjusted = recoveryAmount(
      n *
        (1 - Math.min(0.8, 2 * intensity(v, "hexWither", b.t))) *
        Math.max(
          0,
          1 +
            (v.recv || 0) + itemHealingBonus(b, v, items) -
            (v.rot > b.t ? 0.35 : 0) -
            (v.dark > b.t ? 0.25 : v.spores > b.t && !(v.rot > b.t) ? 0.15 : 0),
        ),
    );
  const effective = Math.min(v.max - v.hp, adjusted);
  recordHealing(b, u, v, origin, base, n, adjusted, effective, items);
  n = effective;
  if (overflowCap && adjusted>n) shield(b,u,v,Math.min(overflowCap,adjusted-n),40,"P3");
  if (n <= 0) return;
  if (skill && !u.enemy && u !== v && ratio(v) <= 0.25 && v.hp + n > v.max * 0.25) {
    const aids = (u.urgentHeals ??= {});
    aids[skill] = (aids[skill] || 0) + 1;
  }
  // 每方只记首次从低血量获得的大额治疗，避免持续回血淹没倒地记录。
  if (ratio(v) <= 0.25 && n >= v.max * 0.15 &&
      !b.moments?.some((e) => e.kind === "heal" && e.enemy === v.enemy))
    recordMoment(b, "heal", v, u, { hp: v.hp, amount: n, enemy: v.enemy });
  v.hp += n;
  v.healed = b.t + 80;
  u.healing = (u.healing || 0) + n;
  fx(b, "heal", v, null, "+" + n);
  // 灯塔师共享孪星。自身已有孪星时只结算较强的一次，伤害取实际治疗量。
  const lamp = v.enemy && live(b, true).find(z => z.code === "S4" && z.giftTwins > b.t);
  const twins = Math.max(intensity(v, "giftTwins", b.t), lamp ? lamp.giftTwinsBy : 0);
  if (twins) signHit(b, v, giftTarget(b, v), n, twins, "giftTwins");
  if (canRelay && formationFor(b, v.enemy)?.effect.relay)
    relayFormationHeal(b, u, v, n, origin);
  return true;
}
/** 依次扣除护盾和生命并记录伤害，在道具回血前记录实际扣血和破盾。 */
function absorb(b, u, v, n, amp = 1, impact, direct = false, origin = "直接扣血") {
  const had = guard(v), hp = v.hp;
  let absorbed = 0;
  for (let s of v.sh) {
    let block = Math.min(Math.floor(n * amp), s.n);
    const incoming = Math.floor(n);
    n -= block / amp;
    s.n -= block;
    // 破盾倍率会额外消耗盾值，只将实际抵消的伤害记给施盾者。
    const source = fetchU(b, s.source);
    const prevented = incoming - Math.floor(n);
    absorbed += prevented;
    // 巨盾长仅将巨盾实际抵消的直接伤害计入镜匣，破盾即清空。
    if (v.code === "S2" && s.name === "巨盾" && v.giftMirror > b.t) {
      if (!s.n) v.mirrorCharge = 0;
      else if (direct) v.mirrorCharge += prevented * v.giftMirrorBy;
    }
    if (source?.shielding != null) {
      source.shielding += prevented;
      recordAmounts(b, source, v, s.origin || s.name, { blocked: prevented });
    }
    if (n < 1) break;
  }
  v.sh = v.sh.filter(/* 筛选剩余护盾。参数：s。返回：是否匹配。 */ (s) => s.n > 0);
  const shattered = had > 0 && !v.sh.length;
  if (shattered) {
    v.broken = true;
    if (b.balanceVersion >= 2 && b.stage >= 21 && v.code === "E30" && !v.mirrorCleanSpent) {
      v.mirrorCleanSpent = true;
      v.skipMirrorClean = true;
      clean(b, v, 1);
    }
    if (v.code === "E02") conditionalGift(b, v, "giftGuard", 0.1, false);
    if (direct && u.code === "E10") grantSign(b, u, v, "hexFlaw", 0.1, 3);
    fx(b, "shatter", v, u, "", 10);
    cueSound(b, "impact_break");
  }
  const nightWatch = Math.floor(n) >= hp && v.tal === 91 && !v.saved;
  v.hp = Math.max(nightWatch ? 1 : 0, hp - Math.floor(n));
  // 在免死天赋生成新盾和可能触发治疗前记录本次承伤。
  if (v.absorbed != null) v.absorbed += absorbed;
  const damageToLife = hp - v.hp;
  v.received = (v.received || 0) + damageToLife + absorbed;
  recordAmounts(b, u, v, origin, { loss: damageToLife, absorbed, taken: damageToLife + absorbed });
  if (nightWatch) {
    recordAmounts(b, v, v, "T91", { saves: 1 });
    v.saved = true;
    recordMoment(b, "save", v, v, { reason: TAL[v.tal].name, hp: v.hp });
    clean(b, v, Infinity);
    talentShield(b, v, v, v.max * 0.4, 6);
  }
  if (!v.hp && formationFor(b, v.enemy)?.effect.rescue) rescueByFormation(b, v);
  // 旧回放保持回填后的差值。新战场的吸血、传导等只使用这次命中的实扣生命。
  const lost = b.balanceVersion >= 4 ? damageToLife : hp - v.hp;
  if (v.hp === 0) {
    recordDefeat(b, u, v, hp, had, impact, direct);
    onDefeated(b, v);
    u.kills++;
    recordAmounts(b, u, v, origin, { kills: 1 });
    b.fallen = b.fallen || !v.enemy;
    v.died = b.t;
    if (v.tal === 101 && !v.revived) {
      v.revive = b.t + 20;
      v.back = 0.5;
      const ally = by(live(b, false), ratio)[0];
      if (ally) talentShield(b, v, ally, ally.max * 0.2, 5);
    } else if (!v.enemy && flags(b, 118) && !b.light) {
      v.revive = b.t + 20;
      v.back = 0.55;
      v.lightShield = true;
      b.light = true;
    }
    if (!v.enemy) rallyItems(b, v);
    remember(b, v.name + (v.revive ? " · 等待复活" : " · 倒下"));
  } else if (v.enemy && v.boss && lost > 0) {
    // 按首领最低血量推进。回血不重开门槛，一击跨多档也只奖励一次。
    const checkpoint = (life) => Math.max(0, 3 - Math.floor(4 * life / v.max));
    const reached = checkpoint(v.hp);
    if (reached > Math.max(checkpoint(hp), b.bossReward || (b.halfReward ? 2 : 0))) {
      b.bossReward = reached;
      for (const ally of live(b, false)) defeatRewards(b, ally);
    }
  } else if (!v.enemy) {
    if (lost > 0) emergencyItems(b, v);
    if (nightWatch) healFrom(b, "T91", v, v, v.max * healRate(b, 25));
    if (shattered && flags(b, 135) && !(v.umbrella > b.t)) {
      // 破盾时有护佑施予者存活，按较长间隔结算，避免一轮双盾再叠满回血。
      const guarded = live(b, false).some((z) => passiveLevel(z, "H3"));
      v.umbrella = b.t + (guarded ? 200 : 120);
      healFrom(b, "I135", v, v, v.max * healRate(b, guarded ? 3 : 6));
    }
  }
  return { shattered, lost, absorbed };
}
/** 校验命中并结算伤害和触发效果。type 只用于战报，持续伤害仍按魔抗结算。 */
function hit(b, ...args) {
  return hitFrom(b, "普攻", ...args);
}
function hitFrom(
  b,
  origin,
  u,
  v,
  m,
  magic = false,
  direct = false,
  pwr = u.atk || u.power,
  pierce = 0,
  type = magic ? "magic" : "physical",
  arrow = false,
) {
  if (!alive(v)) return false;
  const form = formationFor(b, u.enemy)?.effect;
  const defending = formationFor(b, v.enemy)?.effect;
  if (direct && defending?.firstDodge && !v.formationDodged) {
    v.formationDodged = true;
    recordAmounts(b, u, v, origin, { misses: 1, snow: 1 });
    dodgeItems(b, v);
    fx(b, "miss", v, null, "踏雪");
    return false;
  }
  const caps = b.attackRules ?? legacyHitCaps;
  const dodge =
    direct &&
    (!v.enemy || v.giftDodge > b.t || u.hexBlind > b.t) &&
    rnd(b, "r") <
      Math.min(
        caps.dodge,
        (v.dodge ?? racialRate(v, 1) + (v.itemDodge || 0)) + (v.evade > b.t ? 0.15 : 0) +
          (intensity(v, "giftDodge", b.t) + intensity(u, "hexBlind", b.t)) / 2,
      );
  if (dodge) {
    recordAmounts(b, u, v, origin, { misses: 1 });
    dodgeItems(b, v);
    fx(b, "miss", v, null, "闪避");
    return false;
  }
  if (v.tal === 1) v.oakUntil ??= b.t + 100;
  const crit = direct && rnd(b, "r") < Math.min(
    caps.crit, (u.crit ?? u.baseCrit ?? 0.05) + intensity(u, "giftCrit", b.t) + intensity(v, "hexFlaw", b.t),
  );
  // 赞歌与裁决光环加算伤害，不提高治疗、护盾和其他以攻击力为基数的效果。
  const boosts = b.sources ? [] : null;
  const reductions = b.sources ? (v.reductions ? [...v.reductions] : []) : null;
  if (reductions && !reductions.length && v.reduction)
    reductions.push([v.code === "B2" ? "首领护卫" : "减伤", v.reduction]);
  function boostDamage(name, value) {
    if (boosts && value) boosts.push([name, value]);
    return value;
  }
  function reduceDamage(name, value) {
    if (reductions && value) reductions.push([name, value]);
    return value;
  }
  let extra = boostDamage("P2p", u.damageAura || 0) + boostDamage("H2", intensity(u, "chorus", b.t)),
    def = (v.reduction || 0) + reduceDamage("giftWard", intensity(v, "giftWard", b.t));
  const low = ratio(v) < 0.5;
  if (low && form?.execute) extra += boostDamage(formationFor(b,u.enemy).name, form.execute / 100);
  if (!u.enemy) {
    if (low) extra += boostDamage("S1p", passiveValue(u, "S1") / 100);
    if (ratio(v) > 0.5) extra += boostDamage("F2p", passiveValue(u, "F2") / 100);
  }
  let normalBonus;
  let statusBonus = boostDamage("exposed", v.exposed > b.t ? v.exposure : 0) +
    boostDamage("hexVulnerable", intensity(v, "hexVulnerable", b.t));
  extra += statusBonus;
  if (direct) {
    if (crit) {
      u.critted = true;
      v.tookcrit = true;
    }
    if (!u.enemy) {
      if (v.marked > b.t && v.mark !== u.id) {
        extra += boostDamage("群猎", racialRate(u, 3));
        if (u.s === 3 && flags(b, 23)) extra += boostDamage("I23", 0.12);
      }
      v.marked = b.t + 40;
      v.mark = u.id;
      if (low && u.s === 3 && flags(b, 20)) extra += boostDamage("I20", 0.15);
      if (v.boss && flags(b, 116)) extra += boostDamage("I116", low ? 0.18 : 0.1);
      if (u.frenzy > b.t) extra += boostDamage("T" + u.tal, 0.25);
      const status = statusItemDamage(b, v, boosts);
      // 先记无异常时的倍率，避免从合计中倒扣时出现浮点尾差。
      if (flags(b, 133)) normalBonus = extra - statusBonus + foxMaskBase;
      extra += status;
      statusBonus += status;
    } else {
      if (v.tal === 96 && b.t < veilDuration) def += reduceDamage("T96", gap(u, v) > 2 ? 0.35 : 0.15);
      if (flags(b, 100) && v.dist < 3 && v.taken < 6) def += reduceDamage("I100", 0.4);
      if (u.boss && flags(b, 116)) def += reduceDamage("I116", 0.06);
    }
    v.taken++;
  }
  if (direct && form?.shred) {
    v.rendStacks = Math.min(form.stacks, (v.rendStacks || 0) + 1);
  }
  const defense = (magic ? v.res : v.armor * (1 - pierce)) *
    (1 - (v.rendStacks || 0) * (form?.shred || 0) / 100) *
    (1 - Math.min(0.8, 2 * intensity(u, "giftPierce", b.t)));
  const base = (pwr * m * (crit ? 1.5 : 1) * 100) / (100 + defense);
  // 加时倍率作用于本次命中的最终伤害，分担与盾挡之前只取整一次。
  const overtime = overtimePercent(b);
  const damage = (bonus, percent = 0) => {
    const amount = base * (1 + bonus) * (1 - clamp(def, 0, 0.65));
    return Math.max(1, Math.floor(percent ? amount * (100 + percent) / 100 : amount));
  };
  let n = damage(extra, overtime);
  const dealt = Math.min(n, v.hp + guard(v));
  u.dmg += dealt;
  if (u.damageByType) {
    // 先扣除溢出，再拆出由异常状态产生的额外伤害。
    const normal = statusBonus ? Math.min(dealt, damage(normalBonus ?? (extra - statusBonus), overtime)) : dealt;
    u.damageByType[type] += normal;
    u.damageByType.status += dealt - normal;
    const row = recordAmounts(b, u, v, origin, { hits: 1, crits: +crit, damage: dealt, [type]: normal });
    if (row) recordHitBreakdown(row, pwr * m, base, magic, crit, boosts, reductions, damage,
      overtime ? damage(extra) : n, n, dealt);
    if (dealt > normal) recordAmounts(b, u, v, origin, { status: dealt - normal });
  }
  v.lastHit = b.t;
  const impact = fx(b, crit ? "crit" : "hit", v, u, "" + n, 13);
  impact.damage = type;
  if (arrow) impact.arrow = true;
  impact.hpBefore = ratio(v);
  impact.blocked = guard(v) > 0;
  impact.weight = type === "dot" || type === "status" ? 0.28
    : crit ? 1.65 : clamp(0.7 + dealt / v.max * 2.5, 0.72, 1.4);
  if (direct && u.enemy) {
    let other = live(b, false).filter(/* 筛选其他伙伴。参数：x。返回：是否匹配。 */ (x) => x !== v),
      cover = other.find(/* 查找绑定伙伴。参数：z。返回：是否匹配。 */ (z) => v.bond === z.id && v.bondEnd > b.t),
      fraction = v.share;
    let dog = by(
      within(v, 2, other).filter(
        /* 筛选可分担伤害的伙伴。参数：z。返回：是否匹配。 */
        (z) =>
          bonus(z, 0) &&
          by(
            within(
              z,
              2,
              live(b, false).filter(/* 筛选其他单位。参数：y。返回：是否匹配。 */ (y) => y !== z),
            ),
            ratio,
          )[0] === v,
      ),
      /* 计算分担优先级。参数：z。返回：排序分值。 */
      (z) => -bonus(z, 0) * 20 + gap(z, v),
    )[0];
    let reason = "绑定分担";
    if (dog && (!cover || racialRate(dog, 0) > fraction)) {
      reason = "忠诚分担";
      cover = dog;
      fraction = racialRate(dog, 0);
    }
    if (cover) {
      let r = Math.floor(n * fraction);
      if (r) {
        cover.sharedDamage = (cover.sharedDamage || 0) + r;
        recordAmounts(b, cover, v, reason, { shared: r });
        absorb(b, u, cover, r, 1, impact, direct, origin + "/" + reason);
        fx(b, "block", cover, u, "", 7);
        fx(b, "shield", cover, null, "分担");
        n -= r;
      }
    }
  }
  const { shattered, lost, absorbed } = absorb(
    b,
    u,
    v,
    n,
    u.code === "E10" ? 2 : !u.enemy && direct && flags(b, 108) ? 1.5 : 1,
    impact, direct, origin,
  );
  if (direct && impact.blocked && !shattered) cueSound(b, "impact_guard");
  if (crit) cueSound(b, "impact_crit");
  // 道具、汲取、阵型反伤与传导仍按实扣生命结算。
  if (direct) directItemEffects(b, u, v, lost, shattered, low);
  if (direct && form?.ignite && u.enemy !== v.enemy) igniteFormation(b, u, v);
  if (direct && lost > 0) {
    if (form?.drain) healFrom(b, "饮月阵", u, u, lost * form.drain / 100);
    if (defending?.reflect && alive(v) && alive(u)) {
      fx(b, "venom", v, u);
      hitFrom(b, formationFor(b, v.enemy).name, v, u, defending.reflect / 100, true, false, lost);
    }
    if (u.giftDrain > b.t) healFrom(b, u.drainOrigin || "giftDrain", u, u, lost * healRate(b, u.giftDrainBy * 100));
    if (v.hexLink > b.t) {
      const other = within(v, 3, live(b, v.enemy)).filter((z) => z !== v);
      const next = near(v, other)[0];
      if (next) {
        fx(b, "bolt", v, next);
        hitFrom(b, "hexLink", u, next, v.hexLinkBy, true, false, lost, 0, "status");
      }
    }
  }
  if (direct && absorbed > 0 && u.enemy && !v.enemy && alive(u) && alive(v))
    oathCounter(b, v, u, absorbed);
  if (direct) directSigns(b, u, v, lost, absorbed);
  return true;
}
/** 查找范围内最强的友军技能光环。参数：b（战场）、u（中心单位）、k（技能编号）、r（半径）。返回：最高等级，无光环为0。 */
function aura(b, u, k, r) {
  return Math.max(
    0,
    ...within(u, r, live(b, false)).map(
      /* 读取光环等级。参数：z。返回：技能等级或0。 */
      (z) => knows(z, k) || (passiveId(z) === k ? z.passiveLv || 1 : 0),
    ),
  );
}
/** 刷新单位属性与持续状态。参数：b（战场）、u（单位）。返回：无。 */
function update(b, u) {
  let t = b.t;
  // 随站位和天赋条件重算，供画布和暂停面板读取本步实际生效的光环。
  u.auras = [];
  u.sh = u.sh.filter(/* 筛选未过期护盾。参数：s。返回：是否匹配。 */ (s) => s.end > t);
  if (u.code === "S2" && !u.sh.some(s => s.name === "巨盾")) u.mirrorCharge = 0;
  if (u.code === "E02") conditionalGift(b, u, "giftGuard", 0.1, guard(u) > 0);
  if (u.code === "E17") conditionalGift(b, u, "giftDrain", 0.15, ratio(u) < 0.5);
  u.armor = u.arm;
  u.res = u.mr;
  u.atk = u.power;
  u.rate = u.speed + (u.horn > t ? 0.15 : 0);
  u.v = u.walk * (u.slow > t ? 1 - (u.slowBy || 0.4) : 1);
  u.v *= (1 + intensity(u, "giftStride", t)) * (1 - intensity(u, "hexSnare", t));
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
    u.armor += u.chorusDef;
    u.res += u.chorusDef;
  }
  if (u.frail > t) u.rate -= 0.2;
  else if (u.iceShard > t) u.rate -= 0.1;
  if (u.mist > t) u.rate -= 0.15;
  if (u.enemy) {
    if (u.big) updateBossPassive(b, u);
    const dusk = classAura(u, live(b, false), "K2");
    if (dusk) u.auras.push("dusk");
    u.v *= 1 - dusk;
    if (u.shred > t) u.res = Math.max(0, u.res - 20);
    if (within(u, 2, live(b, true)).some(/* 检查指定敌人。参数：z。返回：是否匹配。 */ (z) => z.code === "E13")) {
      u.auras.push("banner");
      u.armor += 15;
    }
    if (u.weak > t) u.atk *= 1 - u.weakBy;
    return;
  }
  const friends = live(b, false), k0 = aura(b, u, "K0", 2.5);
  if (k0) u.auras.push("lucky");
  // 旧战场快照只存道具加成，继续按原规则回放。新战场每步从开场常驻值重算。
  u.crit = u.baseCrit ?? 0.05 + (b.formation?.effect.crit || 0) / 100 + (u.itemCrit || 0);
  u.recv = b.boon.heal || 0;
  u.rate += racialRate(u, 2) + (u.chase > t ? 0.4 : 0);
  if (u.chase > t) u.v *= 1.4;
  u.reduction = 0;
  if (b.sources) u.reductions = [];
  addReduction(u, "厚实", racialRate(u, 6));
  if (k0) addReduction(u, "K0", 0.06 * buff(k0));
  applyItemStats(b, u, friends);
  applyTalentStats(b, u, friends);
  advancedAuras(b, u, friends);
}


// combat/items.js
// 道具的计数只存战场和单位。伤害走间接命中，不再产生普攻、施法或反伤。
function itemShield(b, u, v, id, fraction, seconds) {
  shield(b, u, v, v.max * fraction, seconds * 20, ITEM[id].name, "I" + id);
}
function itemBuff(b, u, key, value, seconds) {
  const applied = applyEnchantment(b, u, key, value, b.t + seconds * 20, u);
  if (applied && key === "giftDrain") u.drainOrigin = "I136/giftDrain";
}
function openItems(b, u) {
  if (u.s === 1) {
    if (flags(b, 11)) u.bellStrike = true;
    if (flags(b, 65)) catDance(b, u);
  }
  if (u.s === 0 && flags(b, 6)) {
    const ally = near(u, live(b, false)).find((z) => z !== u);
    itemShield(b, u, u, 6, 0.14, 10);
    if (ally) itemShield(b, u, ally, 6, 0.14, 10);
  }
  if (flags(b, 60)) itemShield(b, u, u, 60, 0.05, 6);
}

function applyItemStats(b, u, friends) {
  u.bambooRecv = false;
  if (u.s === 3 && flags(b, 22) && friends.some((z) => z !== u && gap(z, u) <= 2)) {
    u.armor += 18;
    u.res += 18;
  }
  // 熊猫本体享受面板加成。附近的其他物种按道具各受益一次。
  if (u.s !== 6 && [37, 38, 39, 41].some((id) => flags(b, id)) &&
      friends.some((z) => z.s === 6 && gap(z, u) <= 3)) {
    if (flags(b, 37)) {
      u.recv += healRate(b, 8);
      u.bambooRecv = true;
    }
    if (flags(b, 38)) u.crit += 0.06;
    if (flags(b, 39)) { u.rate += 0.07; u.res += 6; }
    if (flags(b, 41)) { u.armor += 5; u.res += 5; }
  }
  if (flags(b, 40) && ratio(u) < 0.5) {
    if (u.s === 6) addReduction(u, "I40", 0.12);
    else if (within(u, 3, friends).some((z) => z.s === 6)) {
      u.auras.push("bamboo");
      addReduction(u, "I40", 0.09);
    }
  }
  if (u.dist < 3 && flags(b, 48) && guard(u)) addReduction(u, "I48", 0.06);
  if (u.dist >= 3 && flags(b, 52) && !live(b, true).some((z) => gap(z, u) <= 2)) u.crit += 0.12;
  if (flags(b, 102) && friends.some((z) => z.base === "H0")) {
    u.auras.push("lamp");
  }
  if (flags(b, 112) && within(u, 4, friends).some((z) => z.s === 7)) {
    u.auras.push("bath");
    addReduction(u, "I112", 0.12);
  }
}

// 同一战斗步内可能先受击、再触发急救，治疗加成按此刻的血量与存活光环计算。
function itemHealingBonus(b, u, items) {
  if (u.enemy || !b.items?.length) return 0;
  const low = ratio(u) < 0.5;
  let bonus = u.itemRecv || 0;
  if (items && bonus) for (const id of u.recoveryItems || []) {
    if (itemBonuses[id].recv) items[id] = healRate(b, baseItemBonuses[id].recv);
  }
  function add(id, percent) {
    const value = healRate(b, percent);
    bonus += value;
    if (items) items[id] = value;
  }
  if (low && u.s === 6 && flags(b, 40)) add(40, 20);
  if (low && flags(b, 59)) add(59, 10);
  if (flags(b, 102) && live(b, false).some((z) => z.base === "H0")) add(102, low ? 18 : 10);
  if (flags(b, 112) && within(u, 4, live(b, false)).some((z) => z.s === 7)) add(112, 14);
  return bonus;
}

// 以同一次扣血后的生命比例判定所有门槛。先登记次数，再执行治疗、净化和护盾。
function emergencyItems(b, u) {
  const hp = ratio(u), missing = u.max - u.hp;
  if (hp >= 0.6 || hp <= 0) return;
  function first(id, threshold, owner = u) {
    if (hp >= threshold || !flags(b, id) || owner.usedItems?.[id]) return false;
    (owner.usedItems ??= {})[id] = true;
    remember(b, ITEM[id].name + " · " + u.name);
    return true;
  }
  if (u.dist < 3 && first(48, 0.6)) itemShield(b, u, u, 48, 0.13, 8);
  if (first(135, 0.6)) itemShield(b, u, u, 135, 0.14, 8);
  if (u.s === 0 && first(5, 0.5)) {
    if (!clean(b, u, 2)) u.cleanUntil = b.t + 40;
    itemShield(b, u, u, 5, 0.15, 5);
  }
  if (u.s === 1 && first(12, 0.45)) {
    healFrom(b, "I12", u, u, u.max * healRate(b, 16));
    itemBuff(b, u, "giftDodge", 0.3, 3);
  }
  // 熊猫各自保留自救机会。每件道具另可援护三名不同的队友，多只熊猫共享名额。
  if (u.s !== 6 && (flags(b, 42) || flags(b, 80))) {
    const panda = near(u, live(b, false)).find((z) => z.s === 6);
    if (panda && (b.bambooHeals || 0) < 3 && first(42, 0.5)) {
      b.bambooHeals = (b.bambooHeals || 0) + 1;
      clean(b, u, 1);
      healFrom(b, "I42", panda, u, u.max * healRate(b, 15));
    }
    if (panda && (b.bambooGuards || 0) < 3 && first(80, 0.55)) {
      b.bambooGuards = (b.bambooGuards || 0) + 1;
      clean(b, u, Infinity);
      healFrom(b, "I80", panda, u, u.max * healRate(b, 10));
      itemShield(b, panda, u, 80, 0.3, 6);
    }
  }
  if (u.s === 6 && first(42, 0.6)) {
    clean(b, u, 1);
    healFrom(b, "I42", u, u, u.max * healRate(b, 12));
  }
  if (u.dist >= 3 && first(54, 0.5)) {
    itemShield(b, u, u, 54, 0.15, 4);
    itemBuff(b, u, "giftStride", 0.3, 4);
  }
  if (u.s === 0 && first(62, 0.55)) {
    const ally = by(live(b, false).filter((z) => z !== u), ratio)[0];
    itemShield(b, u, u, 62, 0.18, 5);
    if (ally) itemShield(b, u, ally, 62, 0.18, 5);
  }
  if (u.s === 6 && first(80, 0.5)) {
    clean(b, u, Infinity);
    itemShield(b, u, u, 80, 0.25, 6);
  }
  // 旧战场用 line 标记毛线球已经触发。
  if (!b.line && first(98, 0.45, b)) {
    clean(b, u, Infinity);
    itemShield(b, u, u, 98, 0.36, 7);
    healFrom(b, "I98", u, u, missing * healRate(b, 35));
    const second = by(live(b, false).filter((z) => z !== u), ratio)[0];
    if (second) itemShield(b, u, second, 98, 0.25, 7);
  }
  if (first(126, 0.4)) healFrom(b, "I126", u, u, missing * healRate(b, 16));
  if (hp < 0.35) rallyItems(b, u);
  if (first(134, 0.5)) {
    // 当下所有主动技都已就绪时，保留一次减冷却给下一次成功施法。
    if (Object.values(u.cds).some((end) => end > b.t)) shortenSkills(b, u, 80);
    else u.hourglassReady = true;
    itemBuff(b, u, "giftRate", 0.3, 7);
    itemShield(b, u, u, 134, 0.12, 5);
  }
  if (first(137, 0.4, b)) {
    for (const z of live(b, false)) clean(b, z, Infinity);
    healFrom(b, "I137", u, u, u.max * healRate(b, 45));
    itemShield(b, u, u, 137, 0.25, 5);
    const ally = by(live(b, false).filter((z) => z !== u), ratio)[0];
    if (ally) healFrom(b, "I137", u, ally, ally.max * healRate(b, 12));
  }
}

// 首次濒危时提前救场。若直接阵亡，仍在原倒下时机结算，整队各限一次。
function rallyItems(b, u) {
  if (isBoss(b.stage) && flags(b, 110) && !b.tea) {
    b.tea = true;
    for (const z of live(b, false)) {
      clean(b, z, 2);
      healFrom(b, "I110", u, z, z.max * healRate(b, 21));
    }
  }
  if (flags(b, 136) && !b.conch) {
    b.conch = true;
    for (const z of live(b, false)) {
      itemBuff(b, z, "giftRate", 0.35, 8);
      itemBuff(b, z, "giftDrain", 0.18, 8);
    }
  }
}

function dodgeItems(b, u) {
  if (u.enemy || u.s !== 1) return;
  if (flags(b, 11)) u.bellStrike = true;
  if (flags(b, 65)) catDance(b, u);
}
function catDance(b, u) {
  itemBuff(b, u, "giftRate", 0.35, 6);
  itemBuff(b, u, "giftCrit", 0.2, 6);
}

function attackItems(b, u, v) {
  if (!alive(u)) return;
  const n = u.hits;
  if (flags(b, 106) && !(n % 5) && alive(v)) slow(b, v, 0.25, 30);
  if (u.s === 1 && n === 1 && flags(b, 9)) itemBuff(b, u, "giftRate", 0.35, 8);
  if (u.bellStrike) {
    u.bellStrike = false;
    talentStrike(b, u, v, 160, false, "I11");
  }
  if (u.s === 2) {
    if (flags(b, 15) && !(n % 4)) shortenSkills(b, u, 20);
    if (flags(b, 18) && !(n % 5)) {
      const team = live(b, false);
      const lamp = flags(b, 102) && team.some((z) => z.base === "H0");
      healFrom(b, "I18", u, by(team, ratio)[0], u.atk * healRate(b, lamp ? 22 : 28));
    }
    if (flags(b, 68) && !(n % 3)) talentStrike(b, u, near(u, live(b, true)).at(-1), 115, false, "I68");
  }
  if (u.dist >= 3 && flags(b, 101) && !(n % 4)) {
    const other = near(u, live(b, true)).find((z) => z !== v);
    talentStrike(b, u, other || v, other ? 180 : 135, false, "I101");
  }
  if (flags(b, 124) && ["F0", "S0"].includes(u.base) && !(n % 3)) talentStrike(b, u, v, 70, false, "I124");
  if (flags(b, 127)) {
    u.topHits = u.topTarget === v.id ? u.topHits + 1 : 1;
    u.topTarget = v.id;
    if (u.topHits === 3) {
      u.topHits = 0;
      talentStrike(b, u, v, 49, false, "I127");
    }
  }
  if (u.dist < 3 && flags(b, 131) && !(n % 3)) {
    for (const z of within(v, 2, live(b, true))) slow(b, z, 0.35, 60);
    talentStrike(b, u, v, 75, true, "I131");
    fx(b, "mist", v, null, "", 12);
  }
  if (flags(b, 132)) {
    b.beeHits = ((b.beeHits || 0) + 1) % 10;
    if (!b.beeHits) talentStrike(b, u, by(live(b, true), ratio)[0], 180, true, "I132");
  }
}

function castItems(b, u, first) {
  if (!alive(u)) return;
  if (u.s === 4) {
    if (flags(b, 27)) itemBuff(b, u, "giftRate", 0.25, 4);
    if (first && flags(b, 29)) {
      u.studyWard = u.atk * 1.8;
      studyWard(b, u);
    }
    if (flags(b, 30)) healFrom(b, "I30", u, u, u.max * healRate(b, 5));
    if (flags(b, 74)) {
      const targets = near(u, live(b, true)).slice(0, 2);
      for (const z of targets) talentStrike(b, u, z, targets.length === 1 ? 280 : 140, true, "I74");
    }
  }
  if (first && flags(b, 104)) {
    itemBuff(b, u, "giftRate", 0.25, 5);
    itemBuff(b, u, "giftPower", 0.15, 5);
  }
  if (first && flags(b, 128)) {
    u.violinUntil = b.t + 140;
    u.violinHeal = u.atk * healRate(b, 110);
    playViolin(b, u);
  }
  if (flags(b, 140)) {
    b.kiteCasts = ((b.kiteCasts || 0) + 1) % 7;
    if (!b.kiteCasts) {
      remember(b, ITEM[140].name + " · " + u.name);
      for (const z of live(b, true)) talentStrike(b, u, z, 100, true, "I140");
      for (const z of live(b, false)) healFrom(b, "I140", u, z, z.max * healRate(b, 5));
    }
  }
}

// 首施锁定治疗量，等待另一名伙伴低于七成血量，七秒后有伤即治。每名施法者各有一次机会。
function playViolin(b, u) {
  const ally = by(live(b, false).filter((z) => z !== u && z.hp < z.max), ratio)[0];
  if (!ally || b.t < u.violinUntil && ratio(ally) >= 0.7) return;
  u.violinUntil = 0;
  healFrom(b, "I128", u, ally, u.violinHeal + (ally.max - ally.hp) * healRate(b, 10));
}

// 狐狸先锁定施法时攻击，等到有人低于血线再提供护盾。
function studyWard(b, u) {
  const targets = by(live(b, false), ratio).slice(0, 2);
  if (!targets.length || ratio(targets[0]) >= 0.75) return;
  for (const z of targets) shield(b, u, z, u.studyWard + z.max * 0.07, 200, ITEM[29].name, "I29");
  u.studyWard = 0;
}

function pulseItems(b) {
  if (flags(b, 5) || flags(b, 29) || flags(b, 128)) {
    for (const u of live(b, false)) {
      if (u.studyWard) studyWard(b, u);
      if (u.cleanUntil >= b.t && clean(b, u, 2)) u.cleanUntil = 0;
      if (u.violinUntil >= b.t) playViolin(b, u);
    }
  }
  if (b.t % 80 === 40 && flags(b, 105)) {
    const source = by(live(b, false), (z) => -z.atk)[0];
    const target = source && near(source, live(b, true))[0];
    if (target)
      for (const z of within(target, 2, live(b, true))) talentStrike(b, source, z, 185, true, "I105");
  }
  if (b.t % 80 === 0 && flags(b, 121)) {
    const team = live(b, false), capy = team.find((z) => z.s === 7);
    if (capy) healFrom(b, "I121", capy, by(within(capy, 4, team), ratio)[0], capy.atk * healRate(b, 85));
  }
  if (b.t % 120 === 0 && flags(b, 92)) {
    const team = live(b, false), capy = team.find((z) => z.s === 7);
    if (capy) for (const z of by(team, ratio).slice(0, 2)) itemShield(b, capy, z, 92, 0.18, 5);
  }
  if (b.t % 160 === 0 && flags(b, 130))
    for (const z of by(live(b, false), ratio).slice(0, 2)) healFrom(b, "I130", z, z, z.max * healRate(b, 7));
  if (b.t % 140 === 0 && flags(b, 139) && live(b, false).length) {
    for (const z of live(b, false)) itemShield(b, z, z, 139, 0.1, 4);
    for (const z of live(b, true)) slow(b, z, 0.3, 60);
  }
}

// 只有外部直接命中调用。附带状态的增伤单独计入战报。
const foxMaskBase = 0.09;
function statusItemDamage(b, v, boosts) {
  let extra = 0;
  const burning = v.burn > b.t, poisoned = v.poison > b.t;
  if (flags(b, 106) && (v.slow > b.t || v.hexSnare > b.t || v.cc > b.t || v.stun > b.t))
    extra += burning ? 0.32 : 0.2;
  if (boosts && extra) boosts.push(["I106", extra]);
  if (flags(b, 133)) {
    const mask = burning && poisoned ? 0.36 : burning || poisoned ? 0.26 : foxMaskBase;
    if (boosts) boosts.push(["I133", Math.min(0.52 - extra, mask)]);
    extra += mask;
  }
  // 只限制两件状态道具的直伤加成，独立于首领、职业及阵型增伤。
  return Math.min(0.52, extra);
}

function directItemEffects(b, u, v, lost, shattered, low) {
  if (u.enemy) {
    if (!alive(v) || v.dist >= 3) return;
    if (v.taken === 4 && flags(b, 100)) healFrom(b, "I100", v, v, v.max * healRate(b, 18));
    if (lost > 0 && flags(b, 46) && alive(u)) hitFrom(b, "I46", v, u, 0.28, true, false, lost);
    return;
  }
  if (!alive(u)) return;
  if (shattered && flags(b, 108)) shortenSkills(b, u, 20);
  if (lost > 0) {
    const wolf = low && u.s === 3 && flags(b, 71);
    const drain = (u.itemDrain || 0) + (wolf ? healRate(b, 25) : 0);
    if (drain) healFrom(b, drainLabel(u, wolf), u, u, lost * drain);
  }
  if (!alive(v)) defeatRewards(b, u);
}

// 首领跨过血量门槛也可领取击败奖励，不增加击杀数。
function defeatRewards(b, u) {
  if (u.tal === 100) {
    u.chase = b.t + 160;
    shortenSkills(b, u, 40);
  }
  if (u.s === 3 && flags(b, 24)) {
    healFrom(b, "I24", u, u, u.max * healRate(b, 12));
    shortenSkills(b, u, 20);
  }
}


// combat/talents.js
// 随机天赋按存档编号查找。条件只检查持有者需要的状态，数值以点或百分数表示。
const talentConditions = {
  opening: (b) => b.t < 100,
  oak: (b, u) => u.oakUntil == null || b.t < u.oakUntil,
  fresh: (b, u) => ratio(u) >= 0.8,
  firstBlows: (b, u) => u.taken < 6,
  hurt: (b, u) => ratio(u) < 0.8,
  firstFive: (b, u) => u.hits < 5,
  low: (b, u) => ratio(u) < 0.4,
  wounded: (b, u) => ratio(u) < 0.6,
  rest: (b) => isBoss(b.stage) ? b.t >= 120 && b.t < 220 : b.wave >= 2 && b.next > b.t,
  second: (b) => isBoss(b.stage) ? b.t >= 120 : b.wave >= 2,
  space: (b, u, friends) => !friends.some((z) => z !== u && gap(u, z) <= 1.5),
  alone: (b, u, friends) => !friends.some((z) => z !== u && gap(u, z) <= 2),
  pair: (b, u, friends) => friends.some((z) => z !== u && gap(u, z) <= 2),
  company: (b, u, friends) => within(u, 3, friends).length >= 3,
  pack: (b, u, friends) => within(u, 2.5, friends).length >= 3,
  nearbyHurt: (b, u, friends) => friends.some((z) => z !== u && ratio(z) < 0.7 && gap(u, z) <= 2),
  clear: (b, u) => !live(b, true).some((z) => gap(u, z) <= 2),
  engaged: (b, u) => live(b, true).some((z) => gap(u, z) <= 2),
  crowded: (b, u) => within(u, 2, live(b, true)).length >= 2,
  clash: (b, u) => live(b, true).some((z) => gap(u, z) <= 3),
  echo: (b, u) => u.echo > b.t,
  ringing: (b, u) => u.hasCast,
  stride: (b, u) => u.stride > b.t,
  shielded: (b, u) => guard(u) > 0,
  healed: (b, u) => u.healed > b.t,
  late: (b) => b.t >= 160,
  veteran: (b, u) => u.hits >= 5,
  battered: (b, u) => u.taken >= 4,
};
const baseTalentBonuses = {
  1: ["oak", { wall: 12, stone: 9 }],
  2: ["fresh", { edge: 10, feather: 8 }],
  3: ["opening", { feather: 16, breeze: 15 }],
  4: ["firstBlows", { stone: 17, wall: 7 }],
  5: ["hurt", { spring: 18, stone: 4 }],
  6: ["firstFive", { ember: 16, edge: 9 }],
  7: ["low", { wall: 12 }],
  8: ["hurt", { edge: 11, feather: 12 }],
  9: ["hurt", { feather: 12, breeze: 12 }],
  10: ["low", { stone: 19 }],
  11: ["low", { spring: 30 }],
  12: ["hurt", { ember: 15, edge: 9 }],
  13: ["rest", { wall: 11, spring: 10 }],
  14: ["rest", { edge: 11 }],
  15: ["rest", { feather: 16 }],
  16: ["second", { stone: 12 }],
  17: ["second", { spring: 12, wall: 2 }],
  18: ["rest", { ember: 16 }],
  19: ["space", { wall: 12, stone: 10 }],
  20: ["space", { edge: 11, ember: 10 }],
  21: ["clear", { feather: 10 }],
  22: ["space", { stone: 19, spring: 16 }],
  23: ["alone", { spring: 22, breeze: 18 }],
  24: ["clear", { ember: 13, feather: 8 }],
  25: ["pair", { wall: 7 }],
  26: ["company", { edge: 10 }],
  27: ["pair", { feather: 10 }],
  28: ["pack", { stone: 15 }],
  29: ["nearbyHurt", { spring: 18, wall: 5 }],
  30: ["company", { ember: 12, edge: 7 }],
  31: ["crowded", { wall: 12 }],
  32: ["clash", { edge: 10, stone: 8 }],
  33: ["clash", { feather: 16, wall: 8 }],
  34: ["engaged", { stone: 10 }],
  35: ["crowded", { spring: 25, stone: 8 }],
  36: ["clash", { ember: 12 }],
  37: ["echo", { wall: 10 }],
  38: ["echo", { edge: 11, ember: 9 }],
  39: ["echo", { feather: 16 }],
  40: ["ringing", { stone: 12 }],
  41: ["ringing", { spring: 14, breeze: 10 }],
  42: ["echo", { ember: 15, feather: 9 }],
  43: ["stride", { wall: 10, stone: 4 }],
  44: ["stride", { edge: 11 }],
  45: ["stride", { feather: 16, breeze: 15, ember: 9 }],
  46: ["shielded", { stone: 14 }],
  47: ["shielded", { spring: 24 }],
  48: ["stride", { ember: 15, edge: 9 }],
  49: ["healed", { wall: 9 }],
  50: ["healed", { edge: 11 }],
  51: ["healed", { feather: 14 }],
  52: ["healed", { stone: 12 }],
  53: ["wounded", { spring: 22, wall: 4 }],
  54: ["healed", { ember: 14, edge: 8 }],
  55: ["late", { wall: 9 }],
  56: ["veteran", { edge: 9 }],
  57: ["late", { feather: 13, breeze: 10 }],
  58: ["battered", { stone: 13 }],
  59: ["battered", { spring: 20 }],
  60: ["veteran", { ember: 12, edge: 7 }],
};

const talentBonuses = Object.fromEntries(Object.entries(baseTalentBonuses).map(([id, [condition, stats]]) =>
  [id, [condition, stats.spring ? { ...stats, spring: healingPercent(stats.spring) } : stats]]));
const talentStatsFor = (b, id) => (b.balanceVersion >= 8 ? talentBonuses : baseTalentBonuses)[id]?.[1];
const veilDuration = 240;
function applyTalentStats(b, u, friends) {
  if (u.tal === 98 && !u.iron) {
    u.armor += 15;
    u.res += 15;
  }
  if (u.tal === 112 && u.hits) {
    u.rate += Math.min(6, u.hits) * 0.04;
    u.auras.push("drum");
  }
  const entry = talentBonuses[u.tal];
  if (!entry || !talentConditions[entry[0]](b, u, friends)) return;
  const bonus = talentStatsFor(b, u.tal);
  u.auras.push(...Object.keys(bonus));
  if (bonus.wall) addReduction(u, "T" + u.tal, bonus.wall / 100);
  u.atk *= 1 + (bonus.edge || 0) / 100;
  u.rate += (bonus.feather || 0) / 100;
  u.armor += bonus.stone || 0;
  u.res += bonus.stone || 0;
  u.recv += (bonus.spring || 0) / 100;
  u.crit += (bonus.ember || 0) / 100;
  u.v *= 1 + (bonus.breeze || 0) / 100;
}

// 同名盾按天赋名取最高值。开场时施予者还没有经过第一次属性刷新。
function talentShield(b, u, v, amount, seconds) {
  shield(b, u, v, amount, seconds * 20, TAL[u.tal].name, "T" + u.tal);
}
function talentPair(u, friends, strongest = false) {
  const others = friends.filter((z) => z !== u);
  const pal = strongest ? by(others, (z) => -z.atk)[0] : near(u, others)[0];
  return pal ? [u, pal] : [u];
}
function openTalent(b, u) {
  if (u.tal === 1 || u.tal === 4) talentShield(b, u, u, u.max * (u.tal === 1 ? 0.14 : 0.1), 8);
  if (u.tal === 46 || u.tal === 47) talentShield(b, u, u, u.max * 0.07, 8);
  if (u.tal === 96) talentShield(b, u, u, u.max * 0.15, 8);
  if (u.tal === 61)
    for (const v of talentPair(u, live(b, false))) talentShield(b, u, v, v.max * 0.1, 6);
  if (u.tal === 103)
    for (const v of live(b, false)) talentShield(b, u, v, u.max * 0.12, 7);
  if (u.tal === 104)
    for (const v of talentPair(u, live(b, false))) {
      applyEnchantment(b, v, "giftStride", 0.25, b.t + 100, u);
      applyEnchantment(b, v, "giftRate", 0.05, b.t + 100, u);
    }
}
function shortenSkills(b, u, ticks) {
  for (const k in u.cds)
    if (u.cds[k] > b.t) u.cds[k] = Math.max(b.t, u.cds[k] - ticks);
}
function talentStrike(b, u, v, percent, magic = false, origin = "T" + u.tal) {
  if (!alive(v)) return;
  fx(b, magic ? "spark" : gap(u, v) > 2 ? "arrow" : "slash", u, v, "", 8);
  hitFrom(b, origin, u, v, 1, magic, false, u.atk * percent / 100);
}

// 普通天赋的附伤只在对应属性生效时计数。有限次数使常驻条件不会无限放大攻速收益。
const openingStrikes = {
  6: 100, 14: 115, 18: 115, 26: 95, 30: 65, 36: 110, 44: 85, 48: 85, 50: 75,
};
// 普攻本体命中后只进一次。反伤、溅射、重放及天赋追击均不增加命中数。
function attackTalent(b, u, v) {
  if (!alive(u)) return;
  const n = u.hits;
  const extra = openingStrikes[u.tal];
  if (extra && (u.openingHits || 0) < 3 && alive(v)) {
    const entry = talentBonuses[u.tal];
    if (u.auras.includes(Object.keys(entry[1])[0])) {
      u.openingHits = (u.openingHits || 0) + 1;
      talentStrike(b, u, v, extra, true);
    }
  }
  switch (u.tal) {
    case 62:
      if (n === 1) {
        u.frenzy = b.t + 160;
        applyEnchantment(b, u, "giftRate", 0.25, b.t + 160, u);
      }
      if (n <= 4) talentStrike(b, u, v, 135);
      break;
    case 80:
      if (u.frenzy > b.t && (u.duetHits || 0) < 3 && alive(v)) {
        u.duetHits = (u.duetHits || 0) + 1;
        talentStrike(b, u, v, 100);
      }
      break;
    case 76:
      if (n === 4) talentShield(b, u, u, u.max * 0.15, 6);
      break;
    case 77:
      if (n === 4) {
        applyEnchantment(b, u, "giftRate", 0.2, b.t + 120, u);
        applyEnchantment(b, u, "giftCrit", 0.15, b.t + 120, u);
      }
      break;
    case 78:
      if (!(n % 5) && !(u.fruitAt > b.t)) {
        u.fruitAt = b.t + 100;
        const [first, second] = by(live(b, false), ratio);
        healFrom(b, "T" + u.tal, u, first, u.atk * healRate(b, 30));
        if (second) healFrom(b, "T" + u.tal, u, second, u.atk * healRate(b, 20));
      }
      break;
    case 95:
      if (!(n % 2)) {
        const other = near(u, live(b, true)).find((z) => z !== v);
        talentStrike(b, u, other || v, other ? 180 : 135);
      }
      break;
    case 106:
      if (!(n % 4)) talentStrike(b, u, near(u, live(b, true)).at(-1), 45, true);
      break;
    case 110:
      if (n === 1 && alive(v)) {
        slow(b, v, 0.25, 40);
        talentStrike(b, u, v, 40);
      }
      break;
    case 113:
      if (!(n % 3)) {
        talentStrike(b, u, v, 105, true);
        const other = near(v, within(v, 3, live(b, true))).find((z) => z !== v);
        talentStrike(b, u, other, 75, true);
      }
      break;
    case 115:
      if ((n - 1) % 4 === 0 && alive(v)) slow(b, v, 0.25, 40);
      if (!(u.leapAt > b.t) && ["slow", "hexSnare", "stun", "cc", "mute", "taunt"].some((k) => v[k] > b.t)) {
        u.leapAt = b.t + 60;
        shortenSkills(b, u, 20);
        talentStrike(b, u, v, 70);
      }
      break;
    case 118:
      if (!(n % 3)) {
        talentStrike(b, u, v, 55);
        talentShield(b, u, u, u.atk * 45 / 100, 3);
      }
      break;
    case 122:
      if (!(n % 5)) {
        const team = live(b, false);
        const pals = by(team.filter((z) => z !== u), (z) => -z.atk).slice(0, team.length >= 6 ? 3 : 2);
        for (const z of pals.length ? pals : [u])
          talentStrike(b, z, near(z, live(b, true))[0], team.length >= 6 ? 175 : 135, true, "T122");
      }
      break;
  }
}

// 施法时锁定盾量，等到有人受伤再选目标。到期仍未触发则直接发盾。
function shellWard(b, u) {
  const allies = by(live(b, false), ratio);
  if (b.t < u.shellUntil && ratio(allies[0]) >= 0.75) return;
  for (const z of allies.slice(0, 3)) {
    talentShield(b, u, z, u.shellAmount, 7);
    healFrom(b, "T" + u.tal, u, z, (z.max - z.hp) * healRate(b, 15));
  }
  u.shellUntil = 0;
}

// 只从成功结算的主动技进入，重放与模仿走延迟任务，不会再发出施法通知。
function castTalent(b, u, k, events) {
  const count = () => Object.values(u.casts).reduce((n, v) => n + v, 0);
  switch (u.tal) {
    case 82:
      if (count() === 1) {
        u.shellUntil = b.t + 120;
        u.shellAmount = u.atk * 1.1;
        shellWard(b, u);
      }
      break;
    case 83:
      if (count() <= 4) {
        const targets = near(u, live(b, true)).slice(0, 2);
        for (const z of targets) talentStrike(b, u, z, targets.length === 1 ? 230 : 150);
      }
      break;
    case 84:
      if (!(u.tideAt > b.t)) {
        u.tideAt = b.t + 80;
        healFrom(b, "T" + u.tal, u, by(live(b, false), ratio)[0], u.atk * healRate(b, 38));
      }
      break;
    case 97:
      if (count() <= 3 && u.cds[k] > b.t) u.cds[k] = b.t + Math.round((u.cds[k] - b.t) * 0.45);
      if (!(u.quillAt > b.t)) {
        const hit = events.find((e) => !e.kind && alive(fetchU(b, e.target)));
        if (hit) {
          u.quillAt = b.t + 60;
          talentStrike(b, u, fetchU(b, hit.target), 245, true);
        }
      }
      break;
    case 102:
      if (events.length && !(u.wishAt > b.t)) {
        u.wishAt = b.t + 60;
        // 「护佑」会把实际盾量再转为治疗。按被动判定，继承的护佑也适用。
        const mercy = passiveLevel(u, "H3") && events.some((e) => e.kind === "shield");
        if (!mercy && !events.some((e) => e.kind === "heal") && u.cds[k] > b.t)
          u.cds[k] = Math.max(b.t, u.cds[k] - 20);
        b.jobs.push({ kind: "repeat", origin: "T102", at: b.t + 12, u: u.id, skill: k,
          rank: Math.max(1, rank(u, k)), events, retarget: true, ...repeatPower(b, u.atk, mercy ? 25 : 90) });
      }
      break;
    case 119:
      if (count() % 2 === 1) {
        const other = by(live(b, false).filter((z) => z !== u), ratio)[0];
        for (const z of other ? [u, other] : [u]) {
          enchant(b, z, 0.24, 6, false, u);
          healFrom(b, "T" + u.tal, u, z, z.max * healRate(b, 6));
        }
      }
      break;
  }
}

// 各单位本步属性刷新完毕后再选队友、治疗或反击，避免受编队顺序影响。
function tickTalent(b, u) {
  const t = b.t, id = u.tal;
  if (u.proced || !alive(u)) return;
  if (id <= 60) {
    if ((id === 8 || id === 12) && ratio(u) < 0.8) {
      u.proced = true;
      if (id === 8) healFrom(b, "T" + u.tal, u, u, u.max * healRate(b, 16));
      else talentShield(b, u, u, u.max * 0.16, 8);
    } else if (id === 19 && u.auras.includes("wall") && ratio(u) < 0.8) {
      u.proced = true;
      talentShield(b, u, u, u.max * 0.16, 8);
    }
    return;
  }
  const lowest = (n) => by(live(b, false), ratio).slice(0, n);
  const pal = () => by(live(b, false).filter((z) => z !== u), ratio)[0];
  const give = (v, key, amount, seconds) => applyEnchantment(b, v, key, amount, t + seconds * 20, u);
  const ward = (v, fraction, seconds) => talentShield(b, u, v, v.max * fraction, seconds);
  const recover = (v, percent) => healFrom(b, "T" + u.tal, u, v, v.max * healRate(b, percent));
  // 破盾类天赋只在没有外部护盾、尚未触发时提供一次启动机会。
  if (id >= 85 && id <= 87 && !u.broken && !u.budWard && !guard(u) && ratio(u) < 0.75) {
    u.budWard = true;
    ward(u, 0.12, 8);
  }
  switch (id) {
    case 96:
      if (ratio(u) >= 0.5) return;
      clean(b, u, 1);
      ward(u, 0.2, 6);
      recover(u, 15);
      break;
    case 63:
      if (!live(b, false).some((z) => ratio(z) < 0.75)) return;
      for (const z of lowest(3)) healFrom(b, "T" + u.tal, u, z, u.atk * healRate(b, 120) + (z.max - z.hp) * healRate(b, 10));
      break;
    case 64:
      if (ratio(u) >= 0.5) return;
      clean(b, u, 1);
      ward(u, 0.25, 7);
      recover(u, 8);
      break;
    case 65:
      if (ratio(u) >= 0.5) return;
      u.frenzy = t + 120;
      give(u, "giftStride", 0.3, 6);
      break;
    case 66:
      if (ratio(u) >= 0.45) return;
      healFrom(b, "T" + u.tal, u, u, (u.max - u.hp) * healRate(b, 48));
      ward(u, 0.1, 5);
      break;
    case 67:
      if (!b.fallen && ratio(lowest(1)[0]) >= 0.35) return;
      for (const z of lowest(3)) ward(z, 0.16, 6);
      break;
    case 68:
      if (!b.fallen && ratio(lowest(1)[0]) >= 0.4) return;
      for (const z of talentPair(u, live(b, false), true)) {
        give(z, "giftRate", 0.35, 8);
        give(z, "giftPower", 0.2, 8);
        ward(z, 0.14, 6);
      }
      break;
    case 69:
      if (!b.fallen) return;
      for (const z of live(b, false)) recover(z, 10);
      break;
    case 70:
      if (!u.tookcrit && ratio(u) >= 0.55) return;
      ward(u, 0.28, 7);
      give(u, "giftGuard", 0.3, 6);
      break;
    case 71:
      if (!u.tookcrit && ratio(u) >= 0.55) return;
      for (const z of near(u, live(b, true)).slice(0, 2)) talentStrike(b, u, z, 225);
      ward(u, 0.22, 6);
      break;
    case 72:
      if (!u.tookcrit && ratio(u) >= 0.55) return;
      clean(b, u, 2);
      recover(u, 21);
      ward(u, 0.15, 6);
      break;
    case 73:
    case 74:
      if (!u.controlled && ratio(u) >= 0.55 && (id === 73 || !debuffs(b, u).length)) return;
      clean(b, u, Infinity);
      if (id === 73) talentShield(b, u, u, u.atk * 1.8 + u.max * 0.12, 6);
      else {
        give(u, "giftRate", 0.4, 7);
        give(u, "giftPower", 0.2, 7);
        recover(u, 20);
        ward(u, 0.18, 6);
        const ally = pal();
        if (ally) ward(ally, 0.16, 6);
      }
      break;
    case 75:
      if (!u.controlled && ratio(u) >= 0.5) return;
      for (const z of talentPair(u, live(b, false))) {
        clean(b, z, 1);
        healFrom(b, "T" + u.tal, u, z, u.atk * healRate(b, 130) + z.max * healRate(b, 6));
      }
      break;
    case 79:
      if (!u.critted) return;
      ward(lowest(1)[0], 0.18, 6);
      break;
    case 80:
      if (!u.critted && u.hits < 4) return;
      u.frenzy = t + 160;
      give(u, "giftCrit", 0.2, 8);
      give(u, "giftRate", 0.2, 8);
      break;
    case 81: {
      if (!u.critted) return;
      const [z] = lowest(1);
      clean(b, z, 1);
      healFrom(b, "T" + u.tal, u, z, u.atk * healRate(b, 140));
      break;
    }
    case 82:
      if (u.shellUntil) shellWard(b, u);
      return;
    case 85:
      if (!u.broken) return;
      ward(u, 0.12, 5);
      recover(u, 6);
      break;
    case 86:
      if (!u.broken) return;
      for (const z of near(u, within(u, 3, live(b, true))).slice(0, 3)) {
        slow(b, z, 0.3, 60);
        talentStrike(b, u, z, 100, true);
      }
      break;
    case 87:
      if (!u.broken) return;
      for (const z of lowest(2)) healFrom(b, "T" + u.tal, u, z, u.atk * healRate(b, 110));
      break;
    case 88:
    case 89:
    case 90:
      if (!live(b, true).some((z) => z.boss && ratio(z) < 0.6)) return;
      if (id === 88) for (const z of live(b, false)) ward(z, 0.09, 6);
      if (id === 89) {
        u.frenzy = t + 160;
        give(u, "giftRate", 0.2, 8);
      }
      if (id === 90)
        for (const z of lowest(3)) {
          clean(b, z, 1);
          recover(z, 15);
        }
      break;
    case 93:
      if (t >= 120 && t <= 280 && !(t % 40)) {
        recover(u, 5);
        const other = talentPair(u, live(b, false))[1];
        if (other) recover(other, 2);
      }
      return;
    case 94: {
      const z = by(within(u, 4, live(b, false)).filter((z) => z !== u), ratio)[0];
      if (u.escort || !z || ratio(z) >= 0.55) return;
      move(u, z, clamp(gap(u, z) - 0.5, 0, 2));
      clean(b, z, 1);
      talentShield(b, u, z, u.atk * 2.4, 7);
      recover(z, 25);
      ward(u, 0.16, 7);
      const other = by(live(b, false).filter((p) => p !== u && p !== z), ratio)[0];
      if (other) ward(other, 0.16, 7);
      break;
    }
    case 98:
      // 附加的防护不消耗首次免控，触发顺序与受控的先后无关。
      if (!u.iron && ratio(u) >= 0.6) return;
      ward(u, 0.25, 7);
      recover(u, 14);
      break;
    case 103:
      if (t !== 160) return;
      openTalent(b, u);
      break;
    case 105:
      if (u.taken < 3) return;
      recover(u, 10);
      break;
    case 107:
      if (ratio(u) >= 0.65) return;
      clean(b, u, 1);
      recover(u, 7);
      break;
    case 108:
    case 120: {
      const z = pal();
      if (!z || ratio(z) >= (id === 108 ? 0.6 : 0.3)) return;
      if (id === 108) ward(z, 0.1, 4);
      else {
        recover(z, 25);
        ward(z, 0.25, 5);
      }
      break;
    }
    case 109:
      if (!(t % 120)) healFrom(b, "T" + u.tal, u, lowest(1)[0], u.atk * healRate(b, 40));
      return;
    case 111:
      if (!clean(b, u, 1) && ratio(u) >= 0.5) return;
      ward(u, 0.14, 6);
      recover(u, 8);
      break;
    case 114:
      if (!(t % 140)) {
        const [z] = lowest(1);
        for (const v of talentPair(z, within(z, 2, live(b, false))))
          talentShield(b, u, v, u.atk * (z === v ? 0.4 : 0.2), 4);
      }
      return;
    case 116:
      if (!(t % 120))
        for (const z of lowest(2)) healFrom(b, "T" + u.tal, u, z, u.atk * healRate(b, 35));
      return;
    case 117:
      if (t !== 100) return;
      for (const z of talentPair(u, live(b, false), true)) {
        shortenSkills(b, z, 40);
        give(z, "giftRate", 0.2, 4);
      }
      break;
    case 121:
      if (ratio(u) >= 0.45) return;
      healFrom(b, "T" + u.tal, u, u, (u.max - u.hp) * healRate(b, 60));
      ward(u, 0.15, 6);
      shortenSkills(b, u, Infinity);
      break;
    case 123:
      if (b.talentChorus || !live(b, false).some((z) => ratio(z) < 0.4)) return;
      b.talentChorus = true;
      for (const z of live(b, false)) {
        clean(b, z, Infinity);
        recover(z, 18);
        give(z, "giftRate", 0.25, 6);
      }
      break;
    default:
      return;
  }
  u.proced = true;
}


// combat/formations.js
// 开战时锁定阵型。沿用战斗时钟与目标排序，读档和回放无需重新检查旅程队伍。
function formationFor(b, enemy) {
  return enemy ? b.enemyFormation : b.formation;
}

// 双方各自累计免死和轮转次数，沿用旧战斗快照中我方的字段。
function formationProgress(b, enemy) {
  return enemy ? (b.enemyFormationProgress ??= {}) : b;
}

// 关卡与阵型分别缩短主动技能周期，合并后只取整一次。预警、场地与阵型脉冲不变。
function enemyCooldown(b, ticks) {
  const growth = b.balanceVersion >= 5 ? enemyGrowth(b.stage, b.stage % 10 === 0).cooldown : 0;
  const reduction = b.enemyFormation?.effect.cooldown || 0;
  const pace = b.balanceVersion >= 7 ? stagePace[b.stage] : null;
  return Math.round(ticks * (1 - growth / 100) * (1 - reduction / 100) * (pace ? pace.cooldown / 100 : 1));
}
const trickCooldown = (b, boss) => enemyCooldown(b, boss ? 180 : 140);
const artCooldown = (b) => enemyCooldown(b, 96);

// 回声可以同时复制伤害、治疗和护盾。只调整治疗强度，模仿的额外加成单独取整。
function repeatPower(b, attack, percent, bonus = 0) {
  return {
    power: attack * (percent + bonus) / 100,
    healPower: attack * (healingPercent(percent, b) + healingPercent(bonus, b)) / 100,
  };
}

// 敌方战技和首领招式复用技能回声队列，记录原目标与施法时的数值。
// 普攻特长、场地、持续伤害和回声本身不经过这三个入口。
function echoEnemySkill(b, u, v, amount, event, skill) {
  const effect = b.enemyFormation?.effect;
  if (!effect?.repeat || !alive(v)) return;
  b.jobs.push({
    kind: "repeat", origin: "回声阵/" + skill, at: b.t + 20 * effect.delay, u: u.id,
    ...repeatPower(b, amount, effect.repeat),
    events: [{ target: v.id, w: 1, ...event }],
  });
}

function enemySkillHit(b, u, v, factor, magic, pierce = 0, origin = u.trick) {
  // 同一步的范围招式统一减伤，不改变预告、冷却或普攻钝刃。
  if (u.big && (u.frostGuard>b.t || u.frostStrike===b.t)) {
    u.frostStrike = b.t;
    u.frostGuard = 0;
    factor *= 0.92;
  }
  echoEnemySkill(b, u, v, u.atk * factor, { magic, pierce }, origin);
  return skillHitFrom(b, origin, u, v, factor, magic, true, u.atk, pierce);
}

function enemySkillHeal(b, u, v, amount, origin = u.trick) {
  echoEnemySkill(b, u, v, amount, { kind: "heal" }, origin);
  return healFrom(b, origin, u, v, amount);
}

function enemySkillShield(b, u, v, amount, d, name) {
  echoEnemySkill(b, u, v, amount, { kind: "shield", d }, name);
  return shield(b, u, v, amount, d, name);
}

function shieldFormation(b, enemy) {
  const form = formationFor(b, enemy);
  if (!form?.effect.shield || (b.wave > 1 && !form.effect.perWave)) return;
  const { name, effect } = form;
  // 开场潜伏的敌人也在编队内。
  for (const u of b.units)
    if (alive(u) && u.enemy === enemy)
      shield(b, u, u, u.max * effect.shield / 100, effect.duration * 20, name);
}

function pulseFormation(b, enemy) {
  const effect = formationFor(b, enemy)?.effect;
  if (!effect?.interval || b.t % (20 * effect.interval)) return;
  const allies = live(b, enemy);
  if (!allies.length) return;
  if (effect.cleanse) {
    for (const u of allies) {
      if (!clean(b, u, effect.cleanse)) continue;
      u.immune = Math.max(u.immune || 0, b.t + 20 * effect.immunity);
      fx(b, "bless", u, null, "净化");
    }
  }
  if (effect.heal) {
    for (const u of by(allies, ratio).slice(0, effect.targets))
      healFrom(b, formationFor(b, enemy).name, u, u, u.max * effect.heal / 100);
  }
  if (effect.bolt) {
    const caster = by(allies, (u) => -u.atk)[0];
    for (const v of near(caster, live(b, !enemy)).slice(0, effect.targets)) {
      fx(b, "bolt", caster, v);
      skillHitFrom(b, formationFor(b, enemy).name, caster, v, effect.bolt / 100, true, false);
    }
  }
}

// 个人免死天赋优先，之后全队共享一次免死。救援先于倒下和复活判定。
function rescueByFormation(b, v) {
  const progress = formationProgress(b, v.enemy);
  if (progress.rescued) return;
  const { name, effect } = formationFor(b, v.enemy);
  progress.rescued = true;
  v.hp = Math.round(v.max * effect.rescue / 100);
  recordAmounts(b, v, v, name, { saves: 1, rescued: v.hp });
  recordMoment(b, "save", v, v, { reason: name, hp: v.hp });
  fx(b, "heal", v, null, name);
  remember(b, name + " · 救下" + v.name);
  for (const ally of live(b, v.enemy))
    if (ally !== v) healFrom(b, name + "/群疗", v, ally, ally.max * effect.rally / 100);
}

// 每次成功普攻只计一次。物魔混合的两段命中共享这次普攻。
function formationAttack(b, u, v) {
  const effect = formationFor(b, u.enemy)?.effect;
  if (!effect?.every || u.hits % effect.every || !alive(v)) return;
  if (effect.follow) {
    fx(b, "blade", u, v);
    hitFrom(b, formationFor(b,u.enemy).name, u, v, effect.follow / 100);
  }
  if (effect.stun && control(b, v, "stun", effect.stun * 20))
    fx(b, "slash", u, v, "震地");
}

// 星火按目标累计。爆炸本身不是直接命中，不会给周围目标再叠星火。
function igniteFormation(b, u, v) {
  const { effect } = formationFor(b, u.enemy);
  v.embers = (v.embers || 0) + 1;
  if (v.embers < effect.ignite) return;
  v.embers = 0;
  fx(b, "ring", v, null, "星火");
  for (const z of within(v, effect.radius, live(b, v.enemy)))
    skillHitFrom(b, formationFor(b,u.enemy).name, u, z, effect.blast / 100, true, false);
}

// 只传递实际补回的生命。保留原治疗者的战报归属，额外治疗不再传递。
function relayFormationHeal(b, source, target, amount, origin) {
  const { effect } = formationFor(b, target.enemy);
  const wounded = live(b, target.enemy).filter((p) => p !== target && p.hp < p.max);
  for (const ally of by(wounded, ratio).slice(0, effect.targets))
    healFrom(b, "连心阵/" + origin, source, ally, amount * effect.relay / 100, false);
}

// 用编号数组记录本轮实际完成施法的单位，读档后可接续。保留施法动作间隔。
function countFormationCast(b, u, skill) {
  if (skill && (!u.enemy || b.sources)) {
    const casts = u.casts ??= {};
    casts[skill] = (casts[skill] || 0) + 1;
  }
  const form = formationFor(b, u.enemy);
  if (!form?.effect.casters) return;
  const { name, effect } = form;
  const progress = formationProgress(b, u.enemy);
  if ((progress.cycleCount || 0) >= effect.resets) return;
  const casters = (progress.cycleCasters ??= []);
  if (!casters.includes(u.id)) casters.push(u.id);
  if (casters.length < effect.casters) return;
  progress.cycleCount = (progress.cycleCount || 0) + 1;
  casters.length = 0;
  for (const ally of live(b, u.enemy)) {
    if (u.enemy) {
      ally.trickAt = b.t;
      // 首领预警和周期技能在下一步调度，已发出的预警仍按原时刻结算。
      if (ally.boss) {
        ally.artAt = b.t;
        ally.cast = b.t + 1;
      }
      ally.cycleReady = b.t + 1;
      continue;
    }
    // 同一步还有伙伴正在施法时，保留数值供首发冷却天赋读取。
    for (const id in ally.cds)
      if (ally.cds[id] > b.t) ally.cds[id] = b.t;
  }
  fx(b, "cast", u, null, name).skillType = "support";
  remember(b, (u.enemy ? "敌方" : "") + name + " · 全队技能冷却重置");
}


// combat/traits.js
// 读取职业分级参数，处理被动技能、职业光环和攻击后效果。
// A native pair follows the unit's career. An inherited half of a pair is rank one.
/** 查询指定路线的被动等级。参数：u（单位）、k（路线编号）。返回：被动等级，未装备为0。 */
function passiveLevel(u, k) {
  if (!u || u.enemy) return 0;
  return passiveId(u) === k + "p" ? u.passiveLv || 1 : knows(u, k + "p");
}
/** 读取对应转职阶段的技能数值。参数：u（单位）、k（路线编号）。返回：参数对象。 */
// 旧战斗按原始职业倍率重放。无战场参数的整备和图鉴读取当前配置。
function tuning(u, k, b) {
  const i = Math.max(0, rank(u, k) - 1), d = SK[k].tuning[i];
  if (!b || b.balanceVersion >= 8) return d;
  switch (k) {
    case "H1": return { ...d, p: [40.5, 50.4, 63][i], a: [37.8, 44.1, 52.2][i] };
    case "H3": return { ...d, p: [36, 38, 50][i] };
    case "P2": return { ...d, heal: [110, 145, 180][i], splitHeal: 135 };
    case "P3": return { ...d, refund: 50 };
    case "M3": return { ...d, heal: d.a };
    default: return d;
  }
}
/** 便签与战斗使用相同的被动升级倍率。 */
function passiveScale(k, lv) {
  return ["S1", "F2", "W2", "S3", "M2", "H2", "H3", "P1", "P2", "K1", "K2", "M3"].includes(k)
    ? buff(lv) : boost(lv);
}
/** 计算被动技能的实际强度。参数：u（单位）、k（路线编号）。返回：生效数值。 */
function passiveValue(u, k, b) {
  const lv = passiveLevel(u, k);
  return lv ? tuning(u, k, b).p * passiveScale(k, lv) : 0;
}
/** 汇总职业光环。参数：u（单位）、all（单位集合）、k（路线编号）。返回：光环强度。 */
function classAura(u, all, k) {
  let value = 0;
  for (const a of all) {
    if (!passiveLevel(a, k)) continue;
    if (k[0] === "P" && (a === u || gap(a, u) > tuning(a, k).reach)) continue;
    value = Math.max(value, passiveValue(a, k) / 100);
  }
  return value;
}
// 格挡当下按存活光环的覆盖范围取最高倍率。自身也能反击，减伤仍只给队友。
function oathCounter(b, defender, attacker, absorbed) {
  let percent = 0;
  for (const pal of live(b, false)) {
    if (!passiveLevel(pal, "P1")) continue;
    const d = tuning(pal, "P1");
    if (gap(pal, defender) <= d.reach) percent = Math.max(percent, d.counter);
  }
  // 走间接法伤，不能再次触发反击、汲取或镜匣蓄力。
  if (percent) signHit(b, defender, attacker, absorbed, percent / 100, "oath");
}
/** 使用战斗随机流抽取元素。参数：b（战场）、arr（候选数组）。返回：抽中元素。 */
const battlePick = (b, arr) => arr[Math.floor(rnd(b, "r") * arr.length)];
/** 随机选择多个战斗目标。参数：b（战场）、group（候选列表）、n（数量）。返回：目标列表。 */
function randomTargets(b, group, n) {
  let pool = [...group],
    result = [];
  while (result.length < n && pool.length)
    result.push(...pool.splice(Math.floor(rnd(b, "r") * pool.length), 1));
  return result;
}
/** 选择优先救援的单位。参数：group（候选列表）。返回：目标或undefined。 */
function weakest(group) {
  return by(
    group,
    /* 计算救援优先级。参数：z。返回：排序分值。 */
    (z) => (z.hp + guard(z)) * (1 + (z.armor ?? z.arm) / 100),
  )[0];
}
/** 选择能覆盖更多敌人的直线方向。参数：u（施法者）、group（候选列表）。返回：瞄准单位或undefined。 */
function bestLine(u, group) {
  return by(
    group,
    /* 计算直线覆盖评分。参数：v。返回：排序分值。 */
    (v) =>
      -group.filter(
        /* 筛选射线内单位。参数：z。返回：是否匹配。 */
        (z) => inline(u, lineTo(u, v, 16), z, 1.2)).length * 100 +
      gap(u, v),
  )[0];
}
// 瞄准和结算共用同一条贯穿带。沿箭路投影判断前后，避免误伤首目标侧前方的敌人。
function pierceTargets(u, v, group) {
  const distance = gap(u, v);
  if (distance < 0.001) return [];
  const dx = (v.x - u.x) / distance, dy = (v.y - u.y) / distance;
  const depth = (z) => (z.x - v.x) * dx + (z.y - v.y) * dy;
  const d = tuning(u, "R2");
  const behind = group.filter((z) => {
    const along = depth(z);
    return along > 1e-9 && distance + along <= 16 + 1e-9 &&
      Math.abs((z.x - v.x) * dy - (z.y - v.y) * dx) <= d.width / 2 + 1e-9;
  });
  return by(behind, depth).slice(0, d.n);
}
// 首目标必须在普攻射程内，身后的贯穿目标可以在射程外。等分时优先最近者。
function crossbowAim(u, sorted, reach) {
  const limit = tuning(u, "R2").n;
  let best = sorted[0], score = -1;
  for (const target of sorted) {
    if (gap(u, target) > reach + 0.01) break;
    const hits = pierceTargets(u, target, sorted).length;
    if (hits > score) {
      best = target;
      score = hits;
      if (hits === limit) break;
    }
  }
  return best;
}
/** 查找射线上的首个拦截者。参数：b（战场）、u（攻击者）、v（原目标）。返回：拦截者或原目标。 */
function firstBlock(b, u, v) {
  return near(u, live(b, true)).find(/* 查找首个阻挡单位。参数：z。返回：是否匹配。 */ (z) => inline(u, v, z, 0.8)) || v;
}
/** 沿射线依次处理命中的敌人。参数：b（战场）、u（施法者）、end（终点）、width（线宽）、apply（命中回调）、style（特效样式）。返回：无。 */
function sweepRay(b, u, end, width, apply, style = "wave") {
  fx(b, style, u, end, "", 12);
  for (const z of near(u, live(b, true)))
    if (inline(u, end, z, width)) apply(z);
}
// Keep the next tick when refreshing. Fast attacks must not reset a DoT forever.
/** 添加或刷新同源持续伤害。参数：b（战场）、u（来源）、v（目标）、key（来源标识）、w（伤害系数）、kind（效果类型）。返回：无。 */
function afflict(b, u, v, key, w, kind = "poison") {
  if (!alive(v)) return;
  const old = b.jobs.find(
    /* 查找同源持续伤害。参数：j。返回：是否匹配。 */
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
/** 结算普通攻击后的被动效果。参数：b（战场）、u（攻击者）、v（目标）、aim（瞄准点）。返回：无。 */
function afterAttack(b, u, v, aim) {
  const t = b.t,
    third = u.hits % 3 === 0;
  const passives = [passiveId(u), ...u.skills.map(
    /* 读取技能编号。参数：s。返回：技能ID。 */
    (s) => s.id)].filter(
      /* 筛选被动技能。参数：id。返回：是否匹配。 */
      (id) =>
    id?.endsWith("p"),
  );
  for (const trait of [...new Set(passives)]) {
    const k = trait.slice(0, -1);
    const first = b.fx.length;

    const d = tuning(u, k),
      p = passiveValue(u, k, b) / 100;
    switch (k) {
      case "W1":
        if (careerStage(b,u,k)===3) {
          u.swordCharge = ((u.swordCharge ?? (u.hits-1))+1)%3;
          if (!u.swordCharge) swordWave(b,u,aim);
        } else if (third) swordWave(b,u,aim);
        break;
      case "P3":
        if (skillHitFrom(b, trait, u, v, p, true, false)) fx(b, "curse", v);
        break;
      case "S2":
        afflict(b, u, v, k, p);
        break;
      case "F1":
        if (third && skillHitFrom(b, trait, u, v, p, false, false)) {
          fx(b, "slash", u, v);
          cueSound(b, "fx_F1");
        }
        break;
      case "F3":
        if (third) shield(b, u, u, u.atk * p, 80, k, trait);
        break;
      case "R1": {
        const stage = careerStage(b,u,k);
        const targets = near(u,within(u,Math.max(3,u.dist),live(b,true))).filter(z=>z!==aim);
        if (stage>=2) {
          const end = lineTo(u,aim,Math.max(3,u.dist));
          const covered = z => inline(u,end,z,0.8) || firstBlock(b,u,z)===v;
          targets.sort((a,c)=>Number(covered(a))-Number(covered(c)));
        }
        if (stage===3) u.sideHits = [];
        for (let enemy of targets.slice(0,d.n-1)) {
          const z = firstBlock(b, u, enemy);
          fx(b, "arrow", u, z, "", 7);
          if (hitFrom(b,trait,u,z,p) && stage===3) u.sideHits.push(z.id);
        }
        break;
      }
      case "R2": {
        for (const z of pierceTargets(u, v, live(b, true))) {
          hitFrom(b, trait, u, z, p);
          fx(b, "arrow", v, z, "", 7);
        }
        break;
      }
      case "R3": {
        const visited = [v];
        while (visited.length <= d.n) {
          const from = visited.at(-1), rest = live(b,true).filter(a=>!visited.includes(a));
          const options = near(from,within(from,4,rest));
          const z = (careerStage(b,u,k)>=2 && options.find(x=>within(x,4,rest).length>1)) || options[0];
          if (!z) break;
          fx(b, "arrow", from, z, "", 9);
          hitFrom(b, trait, u, z, p);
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
        shortenSkills(b, u, p > 0 && rnd(b, "r") < p ? 20 : 10);
        break;
      }
      case "H1": {
        const injured = live(b, false).filter(/* 筛选受伤目标。参数：z。返回：是否匹配。 */ (z) => ratio(z) < 1);
        const mercy = b.balanceVersion >= 4 ? p :
          [45,56,70][Math.max(0,rank(u,k)-1)] * boost(passiveLevel(u,k)) / 100;
        if (injured.length) healFrom(b, trait, u, battlePick(b, injured), mercy * u.atk);
        break;
      }
      case "H2": {
        const group = live(b,false);
        if (careerStage(b,u,k)>=2) {
          const key = battlePick(b,giftPool), eligible = group.filter(z=>!(z[key]>t));
          grantSign(b,u,battlePick(b,eligible.length ? eligible : group),key,p,3);
        } else enchant(b,battlePick(b,group),p,3,false,u);
        break;
      }
    }
    styleEffects(b, first, k, Math.max(1, rank(u, k)));
  }
}


// combat/advancement.js
// 旧快照保留当时的数值与选敌方式。只有本职的技能能获得二、三转机制。
const careerStage = (b,u,k) => b.balanceVersion >= 2 ? rank(u,k) : 0;

function targetsBackline(b,enemy) {
  const target = fetchU(b, enemy.target);
  return alive(target) && !target.enemy && target.dist >= 3;
}

function cleaveAim(u, targets, range, width) {
  return by(targets, v => {
    const end = lineTo(u,v,range);
    return gap(u,v) - 100 * targets.filter(z => inline(u,end,z,width)).length;
  })[0];
}

function swordWave(b,u,aim) {
  const d = tuning(u,"W1");
  const group = within(u,d.reach,live(b,true));
  const target = careerStage(b,u,"W1") >= 2 && group.length
    ? cleaveAim(u,group,d.reach,1.25) : aim;
  const power = passiveValue(u,"W1")/100;
  sweepRay(b,u,lineTo(u,target,d.reach),1.25,z=>skillHitFrom(b,"W1p",u,z,power,false,false),"blade");
  cueSound(b,"fx_W1");
}

const swordElements = ["火焰剑","冰冻剑","闪电剑"];
function drawElement(b,u,stage) {
  if (stage < 2) return battlePick(b,swordElements);
  if (stage === 2) {
    u.lastElement = battlePick(b,swordElements.filter(k=>k!==u.lastElement));
    return u.lastElement;
  }
  // 先决定下一剑，存入快照。新一组三剑不能以刚用过的元素开头。
  u.elements ??= randomTargets(b,swordElements,3);
  const current = u.elements.shift();
  if (!u.elements.length) {
    const next = battlePick(b,swordElements.filter(k=>k!==current));
    u.elements = [next,...randomTargets(b,swordElements.filter(k=>k!==next),2)];
  }
  fx(b,"cast",u,null,"下次·"+u.elements[0],14).skillType = "magic";
  return current;
}

function protectAgainstTaunt(b,u,protectedAlly,defense) {
  function give(v,n) {
    v.roarGuardBy = v.roarGuard > b.t ? Math.max(n,v.roarGuardBy) : n;
    v.roarGuard = b.t + 80;
  }
  const share = protectedAlly ? defense/4 : 0;
  give(u,defense-share);
  if (share) give(protectedAlly,share);
}

// 转移仅沿用剩余时间与数值，不再施法，也不触发新一轮护佑或毒伤传递。
function transferOnDefeat(b,v) {
  const t = b.t;
  if (v.enemy) {
    if (!(v.poison >= t)) return;
    const target = near(v,within(v,3,live(b,true)))[0];
    if (!target) return;
    const dot = [...b.jobs,...(b.processing || [])].find(j =>
      j.kind==="dot" && j.element==="poison" && j.v===v.id && j.left>0 &&
      j.at>=t && !j.moved && careerStage(b,fetchU(b,j.u),"S2")===3);
    if (dot) {
      b.jobs.push({...dot, v:target.id, at:Math.max(t+1,dot.at), left:1, moved:true, source:"spread"});
      target.poison = Math.max(target.poison||0,t+1,dot.at);
      fx(b,"venom",v,target,"",8);
    }
    return;
  }
  const allies = live(b,false);
  // 队友倒下时自身盾通常已耗尽，由施盾者转出同一次同心誓留下的盾。
  for (const pal of allies) {
    if (!pal.oathWards?.includes(v.id)) continue;
    pal.oathWards = [];
    const ward = pal.sh.find(s=>s.name==="P1" && s.source===pal.id && s.end>t);
    if (!ward) continue;
    const target = by(allies.filter(z=>z!==pal && z.hp<z.max && !z.sh.some(s=>s.name==="P1") &&
      guard(z)<Math.floor(z.max*0.65)),ratio)[0];
    if (!target) continue;
    const n = Math.min(ward.n,Math.floor(target.max*0.65)-guard(target));
    target.sh.push({...ward,n});
    recordAmounts(b, pal, target, "P1", { transferred: n });
    target.sh.sort((a,c)=>a.end-c.end);
    ward.n -= n;
    if (!ward.n) pal.sh = pal.sh.filter(s=>s!==ward);
    fx(b,"shield",target,null,"+"+n);
  }
  if (v.relaySong && v.giftRelay>t && v.time.giftRelay===v.relaySong.start) {
    const singer = fetchU(b,v.relaySong.id);
    const target = by(allies.filter(z=>z!==singer && !(z.giftRelay>t)),z=>-z.atk)[0];
    if (target) {
      applyEnchantment(b,target,"giftRelay",v.giftRelayBy,v.giftRelay,singer);
      v.giftRelay = 0;
    }
  }
}

// 摔投只在远离施法者的半圆内选方向。优先避开友方，等分沿原方向。
function tossEnemy(b,u,v,reach,stage) {
  const from = spot(v);
  if (stage < 2) move(v,u,-reach);
  else {
    const allies = live(b,false);
    const angle = Math.atan2(v.y-u.y,v.x-u.x);
    const options = [0,-1,1,-2,2].map(i=>{
      const a = angle + i*Math.PI/6;
      const p = spot(v);
      move(p,{x:p.x+Math.cos(a),y:p.y+Math.sin(a)},reach);
      return p;
    });
    const distance = p => Math.round(100*gap(p,near(p,allies)[0] || u));
    const best = options.reduce((a,c)=>distance(c)>distance(a) ? c : a);
    Object.assign(v,best);
  }
  fx(b,"toss",from,v,"",10);
  v.airborne = b.t+10;
  const applied = grantSign(b,u,v,"hexLonely",0.15,3);
  if (stage===3 && applied && gap(from,v)+0.01<reach &&
      !live(b,true).some(z=>z!==v && gap(v,z)<=2)) {
    // 将首跳提前，保留第二、三跳。
    v.hexLonelyFirst += 20;
    curseHit(b,v,"hexLonely",2);
  }
}

function randomBlessings(b,u,group,stage,power,secs) {
  const choices = group.filter(z=>!giftPool.some(k=>z[k]>b.t));
  const first = stage>=2 && choices.length ? by(choices,z=>-z.atk)[0] : null;
  const list = first ? [first,...randomTargets(b,group.filter(z=>z!==first),2)] : randomTargets(b,group,3);
  list.forEach((z,i)=>{
    const pool = i ? giftPool : blessingPool(z);
    const free = i && stage===3 ? pool.filter(k=>!(z[k]>b.t)) : [];
    enchant(b,z,power,secs,false,u,free.length ? free : pool);
  });
}

function randomCurses(b,u,enemies,stage,power,secs) {
  const threats = stage>=2 ? enemies.filter(z=>targetsBackline(b,z)) : [];
  const list = threats.length ? randomTargets(b,threats,3) : [];
  list.push(...randomTargets(b,enemies.filter(z=>!list.includes(z)),3-list.length));
  for (const z of list) {
    const pool = cursePool(b,z,enemies);
    if (enemies.length===1 && stage===3) {
      for (const group of [["hexPower","hexRate","hexBlind","hexBlunt","hexReverse"],
                           ["hexGuard","hexFlaw","hexVulnerable","hexWither"]])
        enchant(b,z,power,secs,true,u,pool.filter(k=>group.includes(k)));
      continue;
    }
    const first = battlePick(b,pool);
    grantSign(b,u,z,first,power,secs);
    if (enemies.length===1) enchant(b,z,power,secs,true,u,pool.filter(k=>k!==first));
  }
}


// combat/regions.js
// 仅替换一名普通兵的首个战技。预览和实战从原波次中选同一个槽位。
const regionTricks = [
  null,
  ["E16", "叶锋横扫", "横扫最前排，对沿线伙伴各造成65%物伤。前排可错开站位"],
  ["E07", "雾铃泉", "治疗水圈内生命比例最低的1名友军，回复量为施法者攻击的72%。可打断"],
  ["E03", "双沙坑", "在最近和最远的伙伴脚下先后形成沙坑，每个沙坑对1.25格内的伙伴各造成35%物伤"],
  ["E21", "冰棱", "向最远的伙伴发射冰棱，沿线伙伴受到55%法伤，攻速降低10%，持续1.5秒"],
  ["E22", "磁轨", "在相距最远的2名伙伴之间放电，对沿线伙伴各造成60%法伤"],
  ["E20", "腐孢", "瞄准生命比例最低的伙伴，使落点1.4格内的伙伴受到的治疗降低15%，持续2秒。可净化"],
  ["E29", "十字裂纹", "先横扫，再纵向攻击，每次造成35%物伤。斜向站位可避开"],
  ["E18", "风环", "将距中心1至2.6格的伙伴向内拉近最多0.8格，内圈安全"],
  ["E27", "孤灯", "瞄准落单的伙伴，落点1.8格内的伙伴共同分担100%法伤"],
  ["E12", "双星轨", "沿直线造成40%法伤。0.6秒后，对终点1.2格内的伙伴再造成30%法伤"],
];

function regionalSlot(map, stage, seed, wave, lineup) {
  const carrier = regionTricks[map]?.[0];
  if (!carrier || stage < 11 || stage > 29 || isBoss(stage) || !lineup?.includes(carrier) ||
      lineup.some(k => PERIOD[k])) return -1;
  // 保留固定雷印与灯咒协作。
  if (carrier === "E22" && lineup.includes("E18") && lineup.includes("E08")) return -1;
  if (carrier === "E27" && (lineup.includes("E09") || lineup.includes("E21"))) return -1;
  return lineup.findIndex((k, slot) => k === carrier && !enemyOpening(stage,seed,wave,lineup,slot).elite);
}

// 保底波沿用已有合格携带者。需补位时保留原先近战首位，不挤占精英槽。
function regionalOpening(map,stage,seed,line) {
  if (line.length !== (stage===18 ? 3 : 4) || regionalSlot(map,stage,seed,1,line)>=0)
    return line;
  const code = regionTricks[map][0];
  const group = [line[0],stage===18 ? "E02" : "E13",code];
  if (stage===27) group.push("E19");
  if (enemyOpening(stage,seed,1,group,2).elite)
    [group[1],group[2]] = [group[2],group[1]];
  return group;
}

function startRegionalTrick(b,u,v) {
  const map = u.region, name = regionTricks[map][1];
  const group = visibleParty(b);
  if (!group.length) return false;
  const ally = map === 2 && by(live(b,true),ratio)[0];
  if (ally && ally.hp >= ally.max) return false;
  if (!ally && gap(u,v) > Math.max(4,u.dist+0.15)) return false;
  const add = (z, power, r, width = 0, a = spot(u), delay = 16, inner = 0) =>
    warn(b,u,name,z,r,width,delay,a,{ art:true, regional:map, power, inner });
  const ranked = near(u,group);
  const far = ranked.at(-1);
  switch (map) {
    case 1: {
      const y = by(group,z=>z.y)[0].y;
      add({x:9,y},0.65,0,1.2,{x:0,y});
      break;
    }
    case 2: add(ally,healRate(b, 80),1.6); break;
    case 3:
      add(ranked[0],0.35,1.25);
      if (far !== ranked[0]) add(far,0.35,1.25,0,spot(u),26);
      break;
    case 4: add(lineTo(u,far,14),0.55,0,1.1); break;
    case 5: {
      const first = by(group,z=>-gap(z,near(z,group).at(-1)))[0];
      if (group.length === 1) add(first,0.6,0.65);
      else add(near(first,group).at(-1),0.6,0,0.9,spot(first));
      break;
    }
    case 6: add(by(group,ratio)[0],0,1.4); break;
    case 7:
      add({x:9,y:v.y},0.35,0,1,{x:0,y:v.y});
      add({x:v.x,y:12},0.35,0,1,{x:v.x,y:0},26);
      break;
    case 8: add(v,0,2.6,0,spot(u),16,1); break;
    case 9: add(by(group,z=>within(z,2,group).length)[0],1,1.8); break;
    case 10:
      add(v,0.4,0,1);
      add(v,0.3,1.2,0,spot(u),28);
      break;
  }
  u.regionUsed = true;
  u.trickAt = b.t + trickCooldown(b, false);
  u.strike = b.t;
  enemyLabel(b,u,name,map===2 ? "support" : [1,3,7].includes(map) ? "physical" : "magic");
  return true;
}

function resolveRegionalTrick(b,w,u,victims) {
  const {regional:map,z,r,width,a,power} = w;
  if (map === 2) {
    fx(b,"hymn",z,null,r,12);
    const ally = by(within(z,r,live(b,true)),ratio)[0];
    if (ally) enemySkillHeal(b,u,ally,power*u.atk,w.code);
    return;
  }
  const magic = ![1,3,7].includes(map);
  if (width) fx(b,magic?"bolt":"blade",a,z);
  else if (w.inner) fx(b,"annulus",z,null,r,12).inner = w.inner;
  else fx(b,map===6?"poison":"meteor",z,null,r,12);
  for (const v of victims) {
    if (power && !enemySkillHit(b,u,v,map===9?power/victims.length:power,magic,0,w.code)) continue;
    if (!alive(v) || v.immune>b.t) continue;
    const end = ticks => b.t + Math.ceil(ticks*(v.resist||1));
    if (map===4) v.iceShard = end(30);
    if (map===6) v.spores = end(40);
    if (map===8) dragEnemyTarget(b,v,z,0.8);
  }
}


// combat/enemies.js
// 生成敌方单位，调度首领技能预警和场地危险。
const PERIOD = { S1: 6, S2: 7, S3: 6, S4: 7, S5: 8, B1: 6, B2: 8, B3: 7 };
// 使用实际关号，无尽章节的同名首领保留完整机制。
const giantShieldPercent = (stage) => stage === 5 ? 13 : 15;
const summonLimit = (stage, code) => stage === 5 && code === "S5" ? 1 : 3;
const canSummonEnemy = (b, u) =>
  ["S5", "B2"].includes(u.code) && u.adds < summonLimit(b.balanceVersion ? b.stage : 0, u.code);
// 不改已经抽好的章节，也不消耗后续关卡的随机流。预览和开战共用这份阵容。
function battleWaves(g) {
  const {stage,map} = g, {waves,seed} = encounter(g);
  const wave = waves[0];
  if (stage === 18 || stage === 27)
    return [regionalOpening(map,stage,seed,wave), ...waves.slice(1)];
  const plan = openingPairs[stage];
  if (!plan || wave.length !== 4) return waves;
  return [[wave[0], ...plan.line], ...waves.slice(1)];
}

// 从本波入场起计时。提前清场仍由战斗时钟负责衔接。
function waveDelay(stage, wave, version = BALANCE_VERSION) {
  if (version >= 7) {
    // 中段两人开场的普通关缩短波间隔，避免拆波后敌人逐个被击破。
    if ((stage >= 11 && stage <= 14) || [17, 19, 23].includes(stage)) return 60;
    if (wave === 1 && [16, 18, 21].includes(stage)) return 80;
    if (stage === 25 && wave === 1) return 120;
    if (stage > 5 && isBoss(stage)) return stage % 10 === 0 ? 240 : 180;
  }
  if (version >= 3 && wave === 1 && coveredWaves(stage)) return stage === 29 ? 50 : 40;
  return 100;
}

// 固定协作只占首波指定槽位。首招照常受距离、沉默、嘲讽和隐身约束。
const openingPairs = {
  26: {
    line:["E10","E14","E19"], start:2, ready:16, lead:"标记", follow:"连射", state:"exposed",
    tip:"追猎者先标记，连弩手优先连射易伤目标。及时净化或拉开距离。"
  },
  29: {
    line:["E23","E08","E28"], start:1, ready:22, lead:"缠根", follow:"火油", state:"cc",
    tip:"荆棘卫先缠根，炮手优先向禁锢目标泼火油。分散站位避开连带伤害。"
  },
};
const coveredWaves = stage => stage >= 26 && stage <= 29;
function openingPair(stage, wave, line) {
  const plan = openingPairs[stage];
  if (wave === 1 && plan && line && plan.line.every((k,i)=>line[i+1]===k)) return plan;
}
function battleTrick(stage,seed,wave,line,slot,code=line[slot],version=3) {
  const plan = version >= 3 && openingPair(stage,wave,line);
  if (plan && slot === plan.start) return plan.lead;
  if (plan && slot === plan.start+1) return plan.follow;
  return enemyTrick(code,seed,wave,openingDrawSlot(stage,slot,code,version),line);
}
const defenseBias = Object.fromEntries([
  [6, "E02 E10 E13 E16 E23 E29 S2 B2"],
  [3, "E01 E04 E06 E11 E15 E17 E18 E26 S1 S3 B1"],
  [-3, "E03 E05 E07 E08 E09 E14 E19 E24 E25 E28 S5"],
  [-6, "E12 E20 E21 E22 E27 E30 S4"],
  [0, "B3"],
].flatMap(([points, ids]) => ids.split(" ").map(id => [id, points])));
const earlyAttackTricks = new Set(["急袭","碎石","侧闪","追刃","火油","破甲","凿击","雷弧","汲能","贯穿","旋斩","连射","毒雾","雷印","灯咒","回旋"]);
const BIG_STATS = {
  B1: { hp: 1.16, atk: 0.9 },
  B2: { hp: 1.04, atk: 0.83 },
  B3: { hp: 1.62, atk: 1.1 },
};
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
// 第11关起叠加到原有曲线。双防按点数，其余为百分数。无尽保留封顶值，由原指数继续增长。
function enemyGrowth(stage, big) {
  if (stage <= 10) return { hp: 0, power: 0, defense: 0, rate: 0, cooldown: 0 };
  // 大首领战已有高倍率、场地和永久增益，投石援军跟随本场首领。
  if (big) return stage <= 20
    ? { hp: 4, power: 4, defense: 1, rate: 5, cooldown: 5 }
    : { hp: 1, power: 5, defense: 1, rate: 7, cooldown: 7 };
  const defense = Math.min(10, Math.ceil((stage - 10) / 2));
  if (stage <= 15) {
    const n = stage - 10;
    return { hp: 8 + 2 * n, power: 4 + 2 * n, defense, rate: 4 + n, cooldown: 5 + n };
  }
  // 第16关扩编且主力陆续二转。第22关起固定协作陆续加入，血攻加成和出手节奏封顶。
  const n = Math.min(6, stage - 16);
  return { hp: 34 + n, power: 19 + n, defense, rate: 12 + n, cooldown: 14 + n };
}

// 生命、攻击、周期相对现有曲线乘算，攻速为加成百分点。未列出的关卡沿用原值。
const midgamePace = { hp: 108, power: 110, rate: 6, cooldown: 92 };
const latePace = { hp: 100, power: 106, rate: 4, cooldown: 95 };
const stagePace = {
  15: { hp: 100, power: 108, rate: 4, cooldown: 95 },
  17: midgamePace, 18: midgamePace, 19: latePace, 24: latePace, 28: latePace,
};

/** 按关卡和种类计算敌方属性。旧战场的后续波次和召唤物沿用开场版本。 */
function enemyStats(stage, map, k, version = BALANCE_VERSION, reinforcement = false) {
  const m = WORLDS[map].monsters[k],
    s = Math.min(30, stage) - 1,
    extra = Math.max(0, stage - 30),
    D = 1 + 0.025 * (map - 1);
  const big = k.startsWith("B"),
    boss = big || k.startsWith("S");
  const armor = 8 + Math.floor((s + 1) / 2) + (big ? 12 : 0);
  const bias = version >= 2 && stage > 10 && stage <= 30
    ? Math.trunc(defenseBias[k] / (stage <= 20 ? 2 : 1)) : 0;
  const health = [1.36, 1.55, 1.7, 1.75, 1.8][s] || 1.8 + 0.023 * (s - 4);
  const power = [1.1, 1.3, 1.5, 1.68, 1.83][s] || 1.83 + 0.015 * (s - 4);
  const factor = health * (big ? BIG_STATS[k].hp : boss ? 1.34 : 1);
  const stats = {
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
        (big ? BIG_STATS[k].atk : 1) *
        1.025 ** extra,
    ),
    arm: armor + bias,
    mr: armor - bias,
    boss,
    big,
    name: m.name,
  };
  // 按实际关号调整首领的基础面板，随从和无尽模式的同名首领沿用原值。
  if (boss && (stage === 5 || stage === 10)) {
    stats.max = Math.floor(stats.max * 0.9);
    stats.power = Math.floor(stats.power * 0.95);
  }
  if (version >= 5 && stage > 10) {
    const growth = enemyGrowth(stage, big || (reinforcement && k === "E03"));
    // 后段小首领用攻击追赶扩编。巨盾和自疗按生命上限计算，限制二者的复合收益。
    const hp = k === "S2" || k === "S4" ? Math.min(25, growth.hp) : growth.hp;
    const powerBonus = growth.power + (stage >= 25 && k.startsWith("S") ? 35 : 0);
    stats.max = Math.floor(stats.max * (100 + hp) / 100);
    stats.power = Math.floor(stats.power * (100 + powerBonus) / 100);
    stats.arm += growth.defense;
    stats.mr += growth.defense;
    stats.speed = growth.rate / 100;
  }
  if (version >= 7) {
    const pace = stagePace[stage];
    if (pace) {
      stats.max = Math.floor(stats.max * pace.hp / 100);
      stats.power = Math.floor(stats.power * pace.power / 100);
      stats.speed += pace.rate / 100;
    }
    if (stage === 20 && big) stats.power = Math.floor(stats.power * 105 / 100);
  }
  return stats;
}
// 第5关随从分两波到齐，保留完整属性。第25关的提灯使和首领技能召唤物单独处理。
const ESCORT_PERCENT = 35;
function lightEscort(b) {
  return b.balanceVersion >= 7 && b.stage > 5 && isBoss(b.stage) && b.wave > 1 &&
    !(b.stage === 25 && b.wave === 2);
}
// 备战敌情和实际入场共用计入阵型、尚未结算永久增益的面板。
function enemyPanel(b, k, reinforcement = false) {
  const effect = b.enemyFormation?.effect || {};
  const stats = enemyStats(b.stage, b.map, k, b.balanceVersion || 0, reinforcement);
  if (!reinforcement && lightEscort(b)) {
    stats.power = Math.floor(stats.power * ESCORT_PERCENT / 100);
    stats.max = Math.floor(stats.max * ESCORT_PERCENT / 100);
  }
  // 投石援兵同样携带战技，降低基础属性以控制多轮召唤的总压力。
  if (reinforcement && k === "E03") {
    stats.power = Math.floor(stats.power * 0.72);
    stats.max = Math.floor(stats.max * 0.8);
  }
  stats.max = Math.floor(stats.max * (1 + (effect.hp || 0) / 100));
  stats.power = Math.floor(stats.power * (1 + (effect.power || 0) / 100));
  stats.arm += effect.defense || 0;
  stats.mr += effect.defense || 0;
  stats.speed = (stats.speed || 0) + (effect.rate || 0) / 100;
  return stats;
}
/** 将敌人放入战场。参数：b（战场）、k（敌人编码）、x（横坐标）、y（纵坐标）。返回：无。 */
function addEnemy(b, k, x, y, slot = b.no, reinforcement = false) {
  const role = TROOPS[k];
  const effect = b.enemyFormation?.effect || {};
  const stats = enemyPanel(b, k, reinforcement);
  const opening = enemyOpening(b.stage, b.trickSeed ?? b.stage, b.wave, b.waves[b.wave - 1] || [],
    slot, k, b.balanceVersion ? b.enemyFormation : null, b.balanceVersion || 0);
  let a = initFighter({
    ...stats,
    variant: opening.variant,
    name: opening.variant ? WORLDS[b.map].monsters[k].variant : stats.name,
    enemy: true,
    elite: opening.elite,
    code: k,
    tal: 0,
    id: ++b.no,
    x: clamp(x, 0.4, 8.6),
    y: clamp(y, 0.4, 11.6),
    job: "enemy",
    wave: b.wave,
    reinforcement,
    crit: 0.05 + (effect.crit || 0) / 100,
    walk: role.walk * (1 + (effect.walk || 0) / 100),
    dist: role.dist + (role.dist >= 3 ? effect.reach || 0 : 0),
    trick: battleTrick(b.stage, b.trickSeed ?? b.stage, b.wave, b.waves[b.wave - 1], slot, k, b.balanceVersion || 0),
    cd: b.attackRules?.enemyCd[k] ?? 1.4, // 旧开场快照的敌兵统一为 1.4 秒。
    spawn: b.t,
    mech: b.t + 60,
    cast: PERIOD[k] ? b.t + enemyCooldown(b, PERIOD[k] * 20) - 20 : b.t,
    adds: 0,
  });
  if (b.balanceVersion >= 2) {
    if (b.stage === 25 && k.startsWith("S")) a.cast -= 40;
    if (b.stage === 10 && k === "B1") a.rewindDelay = 40;
    if (!reinforcement && regionalSlot(b.map, b.stage, b.trickSeed, b.wave, b.waves[b.wave-1]) === slot)
      a.region = b.map;
    if (b.stage >= 26 && b.stage <= 29 && k !== "E06" && earlyAttackTricks.has(a.trick))
      a.trickAt = b.t + 22 + (a.id % 5) * 6;
  }
  if (b.balanceVersion >= 3 && !reinforcement) {
    // 地域首招统一提前半秒，保留原来的错峰和完整预警。
    if (a.region) a.trickAt = (a.trickAt ?? b.t + 32 + (a.id % 5) * 6) - 10;
    const plan = openingPair(b.stage,b.wave,b.waves[b.wave-1]);
    if (plan && slot === plan.start) a.trickAt = b.t + plan.ready;
    if (plan && slot === plan.start+1) {
      a.trickAt = b.t + plan.ready + 8;
      a.followState = plan.state;
    }
  }
  if (k === "E02") shield(b, a, a, a.max * 0.2, 1800, "铁盾");
  if (k === "E06") {
    if (b.balanceVersion && b.stage >= 21) a.trickAt = b.t + 20;
    let m = by(
      live(b, false).filter(/* 筛选未隐身伙伴。参数：p。返回：是否匹配。 */ (p) => !(p.stealth > b.t)),
      /* 计算距离降序。参数：v。返回：排序分值。 */
      (v) => -gap(a, v),
    )[0];
    if (m) move(a, m, 3);
  }
  if (k === "E11") a.hidden = b.t + 20;
  b.units.push(a);
  for (const key of opening.gifts)
    applyEnchantment(b, a, key, ENEMY_GIFT_POWER, PERMANENT, a);
  update(b, a);
}
// 调整纵深，保持出手顺序和刺客的入场位移。每名可见近战只保护一名同波远程。
function arrangeEscort(b,group) {
  const guards = group.filter(u=>u.dist<3 && u.code!=="E06" && !(u.hidden>b.t));
  const back = group.filter(u=>u.dist>=3);
  for (const u of guards) u.y += 0.8;
  for (const u of back) {
    u.x = clamp(u.x+(u.x<4.5 ? -0.5 : 0.5),0.4,8.6);
    u.y -= 0.6;
  }
  if (b.stage===26 && b.wave===1) {
    // 追猎者与连弩手跟上破盾兵，减少一方已放出标记、另一方却在射程外的情况。
    for (const u of back) {
      if (u.code==="E14") u.y += 1.35;
      if (u.code==="E19") u.y += 1.1;
    }
  }
  for (const u of back) {
    const guard = near(u,guards)[0];
    if (!guard) break;
    guards.splice(guards.indexOf(guard),1);
    shield(b,guard,u,u.max*0.25,70,"掩护");
  }
}

/** 生成下一波敌人。参数：b（战场）。返回：无。 */
function spawn(b) {
  const wave = b.waves[b.wave++];
  wave.forEach(/* 生成波次单位。参数：k、i。返回：无。 */ (k, i) =>
    addEnemy(
      b,
      k,
      PERIOD[k]
        ? 4.5
        : ((i + 0.5) * 9) /
            (wave.length - Number(!!wave.find(/* 查找有技能周期的敌人。参数：c。返回：是否匹配。 */ (c) => PERIOD[c]))) +
            (rnd(b, "r") - 0.5) * 0.5,
      PERIOD[k] ? 1.05 : 1.45 + rnd(b, "r") * 0.5,
      i,
    ),
  );
  // 第24关只对调两名支援兵的位置，保留行动顺序、外观、精英与战技抽签。
  if (b.balanceVersion && b.stage === 24 && b.wave === 1 &&
      wave[2] === "E25" && wave[3] === "E07") {
    const start = b.units.length - wave.length;
    const repair = b.units[start + 2], medic = b.units[start + 3];
    [repair.x, medic.x] = [medic.x, repair.x];
  }
  const covered = b.balanceVersion >= 3 && coveredWaves(b.stage);
  if (covered) arrangeEscort(b,b.units.slice(-wave.length));
  b.next = b.t + waveDelay(b.stage, b.wave, b.balanceVersion || 0);
  b.empty = 0;
  shieldFormation(b, false);
  shieldFormation(b, true);
}
/** 登记即将命中的攻击区域。参数：b（战场）、u（施法者）、code（技能编码）、z（落点）、r（半径）、width（线宽）、delay（延迟步数）、a（起点）、rest（附加字段）。返回：无。 */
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
  // 多道预警共用一次合奏。预警被打断时，一并取消追击。
  if (u.boss && u.giftRelay > b.t && code !== "path" && u.duetCast !== b.t) {
    u.duetCast = b.t;
    rest.duet = u.giftRelayBy;
  }
  // 多道预警落地时只记一次施法和轮转。场地和倒下后的爆炸不计。
  if ((b.sources || b.enemyFormation?.effect.casters) && code !== "path" && code !== "E15" && u.cycleWarnAt !== b.t) {
    u.cycleWarnAt = b.t;
    rest.cycleCast = true;
  }
  b.warnings.push({
    id: u.id,
    code,
    a,
    z: spot(z),
    r,
    width,
    start: b.t,
    due: b.t + delay,
    ...rest,
  });
}
// 轮转后从下次起手重新计时，场地机关和入场时间不变。
function enemyPeriodDue(b, u, ticks, windup = 0) {
  // 后段普通战很短，号手、游医和炮手提前第一次出手，后续冷却与预警长度不变。
  const early = b.stage >= 21 && ["E05", "E07", "E08"].includes(u.code);
  const first = u.cycleReady ?? (u.spawn + enemyCooldown(b, early ? 60 : ticks) - windup);
  return b.t >= first && (b.t - first) % enemyCooldown(b, ticks) === 0;
}

/** 按首领类型安排技能。参数：b（战场）、u（首领）、targets（候选目标）。返回：无。 */
function scheduleBoss(b, u, targets) {
  let t = b.t,
    k = u.code,
    m = b.map,
    v = targets.find(/* 查找锁定目标。参数：v。返回：是否匹配。 */ (v) => v.id === u.target) || targets[0],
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
        victims: targets.slice(0, 2).map(/* 读取单位编号。参数：p。返回：战场单位ID。 */ (p) => p.id),
      });
    } else {
      warn(b, u, "path", v, m === 3 ? 1.6 : m === 9 ? 2 : m === 10 ? 1 : 1.5);
      if (m === 10) warn(b, u, "path", targets[1] || v, 1, 0, 32);
    }
  }
  if (k === "B2" && enemyPeriodDue(b, u, 100, 20)) warn(b, u, "quake", u, 2);
  if (t !== u.cast) return;
  u.cast += enemyCooldown(b, PERIOD[k] * 20);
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
      if (canSummonEnemy(b, u)) warn(b, u, k, u, 0.8);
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
/** 结算预警区域内的攻击。参数：b（战场）、w（预警记录）、u（施法者）。返回：无。 */
function resolveWarning(b, w, u) {
  const { a, z, code: k, r, width } = w,
    f = live(b, false),
    t = b.t;
  const victims = f.filter(/* 筛选预警范围内伙伴。参数：p。返回：是否匹配。 */ (p) =>
    width ? inline(a, z, p, width) : gap(p, z) <= r && (!w.inner || gap(p, z) >= w.inner),
  );
  if (w.cycleCast) countFormationCast(b, u, Omen[k] || k);
  if (w.regional) return resolveRegionalTrick(b,w,u,victims);
  if (k !== "path" && k !== "E15") {
    const style = ["S2", "S4", "S5", "B2"].includes(k) ? "support"
      : ["S1", "S3", "B1", "sweep", "quake"].includes(k) ? "physical" : "magic";
    const pose = poseCue(b, u, z, k, style);
    if (style === "support") cueSound(b, "impact_ward");
    if (w.effect === "hunt" && victims.length) cueSound(b, "impact_curse");
    const first = b.fx.length;
    if (w.art) {
      resolveArt(b, w, u, victims);
      styleEffects(b, first, k, pose.rank);
      return;
    }
    if (width) fx(b, "blade", a, z, "", 10);
    else if (k === "B3" || k === "E08") fx(b, "starfall", z, null, r, 12);
    else if (k === "S5" || k === "B2") fx(b, "hymn", u, null, 1.6, 14);
    else if (k === "quake" || k === "S3") fx(b, "roar", z, null, r, 12);
    styleEffects(b, first, k, pose.rank);
  } else if (k === "E15") fx(b, "burn", z, null, r, 12).skill = k;
  else if (width) fx(b, b.map === 5 ? "bolt" : "blade", a, z).skill = k;
  else fx(b, "ring", z, null, r, 10).skill = k;
  if (k === "path") {
    if (b.map === 2 || b.map === 6) {
      b.zones ??= [];
      b.zones.push({ id: u.id, z, r, start: t, end: t + 60 });
      return;
    }
    for (const p of b.map === 5
      ? f.filter(/* 筛选已记录受击者。参数：p。返回：是否匹配。 */ (p) => w.victims.includes(p.id))
      : victims) {
      switch (b.map) {
        case 1:
          skillHitFrom(b, "场地/" + FIELD_NAMES[b.map], u, p, 0.6, false);
          break;
        case 3:
          if (!(p.immune > t)) move(p, z, Math.min(1, gap(p, z)));
          break;
        case 4:
          if (!(p.immune > t)) p.frail = t + Math.round(60 * p.resist);
          break;
        case 5:
          skillHitFrom(b, "场地/" + FIELD_NAMES[b.map], u, p, 0.55, true);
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
          skillHitFrom(b, "场地/" + FIELD_NAMES[b.map], u, p, 0.6, true);
          break;
      }
    }
    return;
  }
  if (k === "S1" || k === "S3" || k === "B1") {
    const from = spot(u);
    move(u, z, gap(u, z));
    if (k === "B1" && u.giftComet > t) chargeStars(b, u, from);
  }
  if (k === "B1") {
    u.recover = t + 20;
    const name = bossPassives.B1[0];
    if (shield(b, u, u, u.max * 0.015, 60, name)) enemyLabel(b, u, name, "support");
  }
  if (k === "S2") {
    const fraction = giantShieldPercent(b.balanceVersion ? b.stage : 0) / 100;
    enemySkillShield(b, u, u, u.max * fraction, 80, "巨盾");
  }
  if (k === "S4") enemySkillHeal(b, u, u, u.max * healRate(b, 6), Omen[k]);
  if (k === "S5" || k === "B2") {
    let big = k === "B2";
    for (let i = 0; i < (big ? 2 : 1); i++)
      addEnemy(b, big ? "E03" : "E01", u.x + (i ? 1 : -1), u.y - 0.8, b.no, true);
    for (const add of b.units.slice(big ? -2 : -1)) fx(b, "mist", add, null, "", 12).skill = "援军";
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
  if (damage) {
    let center;
    for (let p of victims) {
      if (k === "E15") skillHitFrom(b, Omen[k], u, p, damage, true, false);
      else if (enemySkillHit(b, u, p, damage, k === "B3", 0, Omen[k]) && k === "E08" && alive(p) &&
        (!center || gap(p, z) < gap(center, z))) center = p;
    }
    if (center) grantSign(b, u, center, "hexFuse", 0.12, 2);
  }
}
/** 更新危险区域并处理到期预警。参数：b（战场）。返回：无。 */
function hazards(b) {
  const t = b.t,
    f = live(b, false);
  if (!f.length) return;
  for (const u of live(b, true)) {
    // 兼容升级前已在战场中的敌人。旧快照没有战技种子，按关卡与单位编号补齐。
    u.trick ??= enemyTrick(u.code, b.trickSeed ?? b.stage, b.wave, u.id - 1, b.waves[b.wave - 1]);
    let targets = near(
        u,
        f.filter(/* 筛选未隐身伙伴。参数：p。返回：是否匹配。 */ (p) => !(p.stealth > t)),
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
      scheduleArts(b, u, targets);
      continue;
    }
    if (!age || u.mute > t || u.stun > t) continue;
    if (k === "E05" && enemyPeriodDue(b, u, 120)) {
      poseCue(b, u, u, "号角", "support");
      cueSound(b, "impact_ward");
      fx(b, "hymn", u, null, 2, 14).skill = "号角";
      const group = within(u, 2, live(b, true));
      for (let z of group) z.horn = t + 60;
      grantSign(b, u, by(group, z => -z.atk)[0], "giftEcho", 0.12, 3);
      countFormationCast(b, u, "号角");
    }
    if (k === "E07" && enemyPeriodDue(b, u, 100)) {
      const ally = by(live(b, true), ratio)[0];
      poseCue(b, u, ally, "医治", "support");
      cueSound(b, "impact_ward");
      if (ally !== u) fx(b, "grace", u, ally, "", 10);
      if (enemySkillHeal(b, u, ally, healRate(b, 140) * u.atk, "游医/医治")) grantSign(b, u, ally, "giftRegen", 0.1, 2);
      countFormationCast(b, u, "游医/医治");
    }
    if (k === "E08" && enemyPeriodDue(b, u, 120, 20))
      warn(b, u, k, crowd(u, targets, 1.4), 1.4);
    if (k === "E09" && enemyPeriodDue(b, u, 100)) {
      const z = targets[0];
      if (z) {
        if (control(b, z, "cc", 20)) z.netSource = u.id;
        poseCue(b, u, z, "绊索", "physical");
        cueSound(b, "impact_curse");
        fx(b, "throw", u, z).skill = "绊索";
        countFormationCast(b, u, "绊索");
      }
    }
    if (k === "E11" && age === 20) {
      const p = by(targets, /* 计算纵坐标降序。参数：v。返回：排序分值。 */ (v) => -v.y)[0];
      const burrow = poseCue(b, u, p, "掘地", "physical");
      cueSound(b, "impact_curse");
      u.x = p.x;
      u.y = Math.max(0.4, p.y - 2);
      burrow.dy = u.y;
      fx(b, "ring", u).skill = "掘地";
    }
  }
  const old = b.warnings;
  b.warnings = [];
  for (const w of old) {
    let u = fetchU(b, w.id);
    if (!alive(u) && w.code !== "E15") continue;
    if (w.regional && (u.mute > t || u.stun > t)) continue;
    if (w.due > t) b.warnings.push(w);
    else {
      resolveWarning(b, w, u);
      if (w.duet && alive(u)) playDuet(b, u, w.duet);
    }
  }
  b.zones = (b.zones || []).filter(/* 筛选未结束区域。参数：a。返回：是否匹配。 */ (a) => a.end > t);
  for (let a of b.zones)
    for (let p of within(a.z, a.r, f)) {
      if (b.map === 2) slow(b, p, 0.25, 2);
      else if ((t - a.start) % 20 === 0) hitFrom(b, "场地/" + FIELD_NAMES[b.map], fetchU(b, a.id), p, 0.2, true);
    }
}


// combat/tactics.js
// 只对可见目标评分。优先级相同时，距离、生命和单位编号决定结果。
function isolated(u, list) {
  return by(list, (v) => within(v, 2.4, list).length * 100 + gap(u, v))[0];
}
function enemyAim(b, u, list) {
  const focus = list.find((v) => v.id === u.hunt && u.huntEnd > b.t);
  if (focus) return focus;
  switch (TROOPS[u.code].aim) {
    case "拦截": {
      const rear = live(b, true).filter((a) => a !== u && a.dist >= 3);
      const ally = by(rear, ratio)[0];
      if (ally) return near(ally, list)[0];
      break;
    }
    case "落单": return isolated(u, list);
    case "后排": return by(list, (v) => -v.y)[0];
    case "密集": return crowd(u, list, 1.6);
    case "护盾": return list.find((v) => guard(v)) || list[0];
    case "低魔抗": return by(list, (v) => v.res)[0];
    case "残血": return by(list, ratio)[0];
    case "成线": return bestLine(u, list);
    case "高血": return by(list, (v) => -v.hp)[0];
    case "远程": return list.find((v) => v.dist >= 3) || list[0];
    case "低甲": return by(list, (v) => v.armor)[0];
    case "最快": return by(list, (v) => -v.v)[0];
    case "高攻": return by(list, (v) => -v.atk)[0];
    case "施法": return list.find((v) => v.casting) || list.find((v) => v.dist >= 3) || list[0];
  }
  return list[0];
}

// 战术移动只占用普攻间隙，受禁锢和嘲讽限制。侧移和后撤均有冷却，避免无限风筝。
function steerEnemy(b, u, v, closest, reach) {
  const d = gap(u, v), stride = u.v / 20, t = b.t;
  const tactic = u.taunt > t ? "贴身" : TROOPS[u.code].tactic;
  // 长臂可以提前普攻。准备释放近身招式时仍需走进技能范围。
  if ((u.trickAt <= t && !supportTricks.includes(u.trick)) ||
      (u.code === "S2" && u.nextRoleArt && u.artAt <= t))
    reach = u.dist;
  if (tactic === "拉距" || tactic === "散开") {
    if (u.evadeUntil > t) {
      move(u, u.escapePoint, Math.min(gap(u, u.escapePoint), stride));
      return;
    }
    if (!(u.escapeAt > t)) {
      const ally = tactic === "散开" && live(b, true).find((z) => z !== u && gap(u, z) < 1.5);
      const threat = gap(u, closest) < 1.8 ? closest : ally;
      if (threat) {
        const dest = lineTo(u, threat, -1.5);
        u.escapePoint = { x: clamp(dest.x + (u.x < 4.5 ? 0.8 : -0.8), 0.45, 8.55), y: clamp(dest.y, 0.5, 11.5) };
        u.evadeUntil = t + 13;
        u.escapeAt = t + 65;
      }
    }
  }
  if (tactic === "绕侧" && t - u.spawn < 45 && d > 2.8) {
    const flank = { x: u.x < 4.5 ? 0.65 : 8.35, y: v.y };
    move(u, flank, Math.min(gap(u, flank), stride));
    return;
  }
  if (tactic === "随护" || tactic === "聚队" || tactic === "掩护") {
    const allies = live(b, true).filter((z) => z !== u);
    const anchor = tactic === "随护" ? by(allies, ratio)[0]
      : tactic === "掩护" ? near(u, allies.filter((z) => z.dist >= 3))[0]
      : crowd(u, allies, 2);
    if (anchor) {
      const protect = tactic === "掩护";
      const threat = gap(anchor, v);
      // 拦截点必须在攻击距离内，近战护旗手也不应为了归队反复离开战线。
      const regroup = protect ? threat < 3 && d > reach
        : gap(u, anchor) > 2.5 && (u.dist >= 3 || threat < d);
      const offset = protect ? Math.min(threat, Math.max(1.25, threat - reach + 0.1)) : -0.9;
      const aim = lineTo(anchor, v, offset);
      if (regroup && gap(u, aim) > 0.35) {
        move(u, aim, Math.min(gap(u, aim), stride));
        return;
      }
    }
  }
  if (d > reach) {
    const rush = tactic === "突进" && d > 3 && t - u.spawn < 45;
    move(u, v, Math.min(stride * (rush ? 1.2 : 1), d - reach + 0.01));
  }
}

// 后段首次触发提前，之后仍需命中三次。只影响固有特长，不改变普攻或阵型计数。
function troopSpecialDue(b, u) {
  const first = b.balanceVersion && b.stage >= 21 ? (u.code === "E26" ? 1 : 2) : 3;
  return u.hits >= first && (u.hits - first) % 3 === 0;
}
// 兵种固有特长只在普攻实际命中后触发。追加段不再次触发普攻。
function troopStrike(b, u, v) {
  const trigger = troopSpecialDue(b, u);
  switch (u.code) {
    case "E16": {
      const end = lineTo(u, v, 3.6);
      const extra = near(u, visibleParty(b)).find((z) => z !== v && inline(u, end, z, 1));
      if (extra) {
        fx(b, "pierce", u, end).skill = "贯穿";
        hitFrom(b, "贯穿追击", u, extra, 0.32);
      }
      break;
    }
    case "E18":
      if (trigger && alive(v) && !(v.immune > b.t)) {
        const hook = poseCue(b, u, v, "拖钩", "physical");
        hook.pull = dragEnemyTarget(b, v, u, 1);
      }
      break;
    case "E19":
      if (trigger && alive(v)) {
        fx(b, "arrow", u, v).skill = "连射";
        hitFrom(b, "连射追击", u, v, 0.52);
      }
      break;
    case "E20":
      if (!(v.immune > b.t)) {
        if (v.poison > b.t) grantSign(b, u, v, "hexWither", 0.1, 2);
        afflict(b, u, v, u.code, 0.09);
      }
      break;
    case "E21":
      if (alive(v) && !(v.immune > b.t)) {
        if (v.slow > b.t || v.hexSnare > b.t) grantSign(b, u, v, "hexRate", 0.12, 2);
        slow(b, v, 0.22, 32);
        fx(b, "frost", v, null, "", 8);
      }
      break;
    case "E22":
    case "E28": {
      const arc = u.code === "E22";
      const next = near(v, visibleParty(b)).find((z) => z !== v && gap(z, v) <= (arc ? 2 : 3));
      if (next) {
        fx(b, arc ? "bolt" : "throw", v, next).skill = arc ? "雷弧" : "回旋";
        hitFrom(b, arc ? "雷弧弹射" : "回旋弹射", u, next, arc ? 0.29 : 0.22, arc);
      }
      break;
    }
    case "E23":
      if (trigger && control(b, v, "cc", 12)) fx(b, "snare", v, null, "", 12).skill = "缠根";
      break;
    case "E24":
      if (trigger) {
        const group = within(u, 3, live(b, true));
        for (const z of group) z.horn = b.t + 40;
        grantSign(b, u, by(group, z => -z.atk)[0], "giftTempo", 0.15, 3);
        fx(b, "hymn", u, null, 3, 12).skill = "战旗";
      }
      break;
    case "E25":
      if (trigger) {
        const ally = by(live(b, true), ratio)[0];
        if (shield(b, u, ally, u.atk, 50, "修补")) {
          grantSign(b, u, ally, "giftCrane", 0.12, 3);
          if (ally !== u) fx(b, "oath", u, ally);
        }
      }
      break;
    case "E26":
      if (trigger && alive(v) && !(u.cc > b.t)) {
        poseCue(b, u, v, "穿身", "physical");
        fx(b, "mist", u);
        move(u, v, gap(u, v) + 0.85);
      }
      break;
    case "E27":
      if (trigger && alive(v) && !(v.immune > b.t)) {
        v.dark = b.t + 40;
        lanternRecoil(b, u, v);
        fx(b, "curse", v).skill = "灯咒";
      }
      break;
    case "E29":
      if (trigger && control(b, v, "stun", 8)) fx(b, "roar", v, null, 0.9, 8).skill = "重锤";
      break;
    case "E30":
      if (trigger) {
        if (u.skipMirrorClean) u.skipMirrorClean = false;
        else clean(b, u, 1);
        shield(b, u, u, 0.8 * u.atk, 40, "镜面");
      }
      break;
  }
}
function lanternRecoil(b, u, v) {
  if (visibleParty(b).filter(z => z.atk > v.atk).length < 2)
    grantSign(b, u, v, "hexRecoil", 0.12, 3);
}
const visibleParty = (b) => live(b, false).filter((v) => !(v.stealth > b.t));
function dragEnemyTarget(b, v, point, distance) {
  if (!alive(v) || v.immune > b.t) return;
  move(v, point, Math.min(distance, Math.max(0, gap(v, point) - 0.65)));
  return spot(v);
}

// 每个敌人只抽一次。技能名同时作为存档键和敌情、战场飘字的名称。
const TRICKS = {
  急袭: "冲向4格内的目标，造成65%物伤",
  标记: "使目标受到的伤害提高12%，持续3秒",
  架盾: "为4格内生命比例最低的友军加盾3秒，盾值为施法者攻击的125%",
  盾推: "造成60%物伤，将目标推开1格",
  碎石: "对目标及其周围1.4格内的伙伴各造成55%物伤",
  缓击: "造成55%伤害，类型与普攻相同。目标移速降低30%，持续2秒",
  侧闪: "向侧面移动0.9格，获得自身攻击45%的护盾，持续1.5秒，并造成65%物伤",
  鼓舞: "3格内的友军攻速提高15%，持续3秒",
  授旗: "为3格内生命比例最低的最多3名友军加盾3秒，盾值为施法者攻击的65%",
  追刃: "造成65%物伤。若目标生命低于50%，改为105%物伤",
  净泉: "为4格内生命比例最低的友军解除1项异常，并回复相当于施法者攻击63%的生命",
  回春: "治疗4格内生命比例最低的2名友军，每人回复施法者攻击72%的生命",
  火油: "点燃目标及其周围1.6格内的伙伴，每秒造成20%法伤，持续3秒",
  绊索: "造成50%物伤，并使目标无法移动0.7秒",
  破甲: "造成65%物伤，本次攻击无视目标50%的护甲",
  凿击: "造成70%物伤。若目标有护盾，改为115%物伤",
  震地: "对周围2格内的伙伴各造成60%物伤，使其移速降低25%，持续1.4秒",
  雷弧: "向目标2.4格内最近的另一名伙伴弹射，最多命中3名不同伙伴，各造成50%法伤",
  汲能: "造成75%法伤。命中后，施法者回复自身攻击54%的生命",
  贯穿: "贯穿前方直线上的伙伴，各造成65%物伤",
  旋斩: "对周围1.8格内的伙伴各造成75%物伤",
  拖钩: "对4格内的目标造成55%物伤，并将其拉近最多1.8格",
  连射: "对同一目标连射2次，每次造成45%物伤",
  毒雾: "使目标及其周围1.6格内的伙伴中毒，每秒造成18%法伤，持续3秒",
  冰锥: "造成65%法伤，使目标攻速降低20%，持续2秒",
  雷印: "造成60%法伤，使目标受到的伤害提高10%，持续3秒",
  缠根: "使目标及其周围1.25格内的伙伴无法移动0.6秒",
  灯咒: "造成60%法伤，使目标受到的治疗降低25%，持续3秒",
  回旋: "掷出飞镖，对目标造成45%物伤。0.5秒后飞镖返回，对沿途伙伴各造成45%物伤",
};
const supportTricks = ["架盾", "鼓舞", "授旗", "净泉", "回春"];
const magicTricks = ["火油", "雷弧", "汲能", "毒雾", "冰锥", "雷印", "灯咒", "缠根"];
function enemyLabel(b, u, name, kind) {
  const label = fx(b, "cast", u, null, name, 14);
  label.skillType = kind;
  label.enemy = true;
  if (kind === "support") cueSound(b, "impact_ward");
  remember(b, u.name + " · " + name);
}
function tryTrick(b, u, v) {
  const t = b.t, k = u.trick;
  u.trickAt ??= u.spawn + (u.boss ? 86 : 32 + (u.id % 5) * 6);
  if (t < u.trickAt || u.mute > t) return false;
  if (u.region && !u.regionUsed) return startRegionalTrick(b,u,v);
  if (u.cc > t && (k === "急袭" || k === "侧闪")) return false;
  // 刺客开场接近后，首次战技可从4格内追上后排。禁锢时只允许原距离内的追刃。
  if (b.balanceVersion && b.stage >= 21 && u.code === "E06" && !u.pursued) {
    const distance = gap(u, v);
    if (distance > u.dist + 0.15 && distance <= 4 && !(u.cc > t)) move(u, v, distance - 0.95);
    if (gap(u, v) > u.dist + 0.15) return false;
    u.pursued = true;
  }
  if (u.followState && !(u.taunt > t || u.hexCompass > t)) {
    const marked = near(u,visibleParty(b)).find(z=>z[u.followState]>t && gap(u,z)<=u.dist+0.15);
    if (marked) {
      v = marked;
      u.target = v.id;
    }
  }
  const support = supportTricks.includes(k);
  const range = k === "急袭" || k === "拖钩" ? 4 : u.dist + 0.15;
  if (!support && gap(u, v) > range) return false;
  const friends = support ? by(within(u, 4, live(b, true)), ratio) : [];
  if ((k === "回春" || k === "净泉") && friends[0].hp === friends[0].max &&
      (k === "回春" || !debuffs(b, friends[0]).length)) return false;
  const magic = magicTricks.includes(k) || (k === "缓击" && TROOPS[u.code].magic);
  u.trickAt = t + trickCooldown(b, u.boss);
  u.recover = t + 5;
  u.strike = t;
  countFormationCast(b, u, k);
  const kind = support ? "support" : magic ? "magic" : "physical";
  enemyLabel(b, u, k, kind);
  if (["标记", "缠根", "毒雾", "火油"].includes(k)) cueSound(b, "impact_curse");
  const cue = poseCue(b, u, support ? friends[0] : v, k, kind);
  const start = b.fx.length;
  const strike = (z, power, pierce = 0) =>
    alive(u) && enemySkillHit(b, u, z, power, magic, pierce);
  if (["缓击", "追刃", "绊索", "连射", "冰锥", "灯咒", "汲能", "雷印"].includes(k))
    fx(b, magic ? "spark" : gap(u, v) > 2 ? "arrow" : "slash", u, v, "", 8);
  switch (k) {
    case "急袭":
      move(u, v, Math.max(0, gap(u, v) - 0.95));
      strike(v, 0.65);
      break;
    case "侧闪":
      move(u, { x: u.x < 4.5 ? 9 : 0, y: v.y }, 0.9);
      enemySkillShield(b, u, u, 0.45 * u.atk, 30, k);
      strike(v, 0.65);
      break;
    case "标记": expose(b, v, 0.12); break;
    case "架盾": enemySkillShield(b, u, friends[0], 1.25 * u.atk, 60, k); break;
    case "鼓舞":
      for (const z of within(u, 3, friends)) z.horn = t + 60;
      fx(b, "hymn", u, null, 3);
      break;
    case "授旗":
      for (const z of within(u, 3, friends).slice(0, 3)) enemySkillShield(b, u, z, 0.65 * u.atk, 60, k);
      break;
    case "净泉":
      clean(b, friends[0], 1);
      enemySkillHeal(b, u, friends[0], healRate(b, 70) * u.atk);
      break;
    case "回春":
      for (const z of friends.slice(0, 2)) enemySkillHeal(b, u, z, healRate(b, 80) * u.atk);
      break;
    case "盾推":
      if (strike(v, 0.6) && alive(v) && !(v.immune > t)) move(v, u, -1);
      break;
    case "缓击": if (strike(v, 0.55)) slow(b, v, 0.3, 40); break;
    case "追刃": strike(v, ratio(v) < 0.5 ? 1.05 : 0.65); break;
    case "绊索":
      if (strike(v, 0.5) && control(b, v, "cc", 14) && u.code === "E09") v.netSource = u.id;
      break;
    case "拖钩":
      fx(b, "pierce", v, u);
      if (strike(v, 0.55)) cue.pull = dragEnemyTarget(b, v, u, 1.8);
      break;
    case "破甲": strike(v, 0.65, 0.5); break;
    case "凿击": strike(v, guard(v) ? 1.15 : 0.7); break;
    case "连射":
      fx(b, "arrow", u, v, "", 6);
      strike(v, 0.45);
      strike(v, 0.45);
      break;
    case "回旋":
      fx(b, "throw", u, v, "", 10);
      b.jobs.push({ kind: "boomerang", u: u.id, at: t + 10, p: spot(v) });
      strike(v, 0.45);
      break;
    case "冰锥":
    case "灯咒":
      if (strike(v, k === "冰锥" ? 0.65 : 0.6) && !(v.immune > t)) {
        if (k === "冰锥") v.frail = t + 40;
        else {
          v.dark = t + 60;
          if (u.code === "E27") lanternRecoil(b, u, v);
        }
      }
      break;
    case "雷印":
      if (strike(v, 0.6) && !(v.immune > t)) {
        expose(b, v, 0.1);
        if (u.code === "E22") grantSign(b, u, v, "hexLink", 0.1, 3);
      }
      break;
    case "汲能": if (strike(v, 0.75)) enemySkillHeal(b, u, u, healRate(b, 60) * u.atk); break;
    case "雷弧": {
      const seen = new Set();
      let from = u, z = v;
      while (z && seen.size < 3 && alive(u)) {
        seen.add(z);
        fx(b, "bolt", from, z).jump = seen.size - 1;
        strike(z, 0.5);
        from = z;
        z = near(from, visibleParty(b)).find((a) => !seen.has(a) && gap(a, from) <= 2.4);
      }
      break;
    }
    case "贯穿": {
      const end = lineTo(u, v, Math.max(4, u.dist + 1));
      fx(b, "pierce", u, end);
      for (const z of visibleParty(b)) if (inline(u, end, z, 1.1)) strike(z, 0.65);
      break;
    }
    case "震地":
    case "旋斩":
    case "碎石": {
      const center = k === "碎石" ? v : u;
      const r = k === "震地" ? 2 : k === "旋斩" ? 1.8 : 1.4;
      fx(b, k === "旋斩" ? "whirl" : "roar", center, null, r);
      for (const z of within(center, r, visibleParty(b))) {
        if (strike(z, k === "旋斩" ? 0.75 : k === "震地" ? 0.6 : 0.55) && k === "震地")
          slow(b, z, 0.25, 28);
      }
      break;
    }
    case "缠根":
      fx(b, "poison", v, null, 1.25);
      for (const z of within(v, 1.25, visibleParty(b)))
        if (control(b, z, "cc", 12)) fx(b, "snare", z, null, "", 12);
      break;
    case "毒雾":
    case "火油": {
      const fire = k === "火油";
      fx(b, fire ? "burn" : "poison", v, null, 1.6);
      for (const z of within(v, 1.6, visibleParty(b)))
        if (!(z.immune > t)) afflict(b, u, z, k, fire ? 0.2 : 0.18, fire ? "burn" : "poison");
      break;
    }
  }
  styleEffects(b, start, k, cue.rank);
  if (alive(u) && u.giftRelay > t) playDuet(b, u, u.giftRelayBy);
  return true;
}


// combat/bossMoves.js
// 每位首领保留原有周期技能与场地机制，另有一项职业招式、一项地图招式。
const bossArts = {
  S1: ["回马枪", "沿直线贯穿伙伴，造成80%物伤，使其移速降低30%，持续1.75秒。"],
  S2: ["盾墙反震", "震退周围2格内的伙伴1.15格，造成65%物伤。首领起手时有护盾则改为95%物伤。"],
  S3: ["影缚钉", "瞄准最后排的伙伴，对落点1.25格内的伙伴各造成70%物伤，并禁锢0.8秒。"],
  S4: ["引灯渡火", "瞄准攻击最高的伙伴，对落点1.45格内的伙伴各造成75%法伤。命中后，敌方生命比例最低者回复首领攻击90%的生命，每次施放限1次。"],
  S5: ["合围猎哨", "标记范围内生命比例最低的伙伴，使其受到的伤害提高15%。首领和随从攻速提高15%，优先攻击该伙伴。效果持续3秒。"],
  B1: ["剪锋", "从两侧斜向攻击伙伴最密集处，每道攻击造成60%物伤。"],
  B2: ["铁索围城", "对伙伴密集处2.6格内的伙伴各造成65%物伤，并将其向中心拉近最多1.55格。"],
  B3: ["日蚀光环", "距首领2至5格的伙伴受到95%法伤。贴近或远离首领可避开。"],
};
const regionArts = [
  null,
  ["疾风叶刃", "横扫最前排，对沿线伙伴各造成70%物伤。"],
  ["雾铃汲水", "对伙伴密集处1.8格内的伙伴各造成65%法伤。每命中1人，首领回复自身攻击31%的生命。"],
  ["双生流沙", "最近和最远的伙伴脚下先后塌陷。每处对1.35格内的伙伴各造成55%物伤，使其移速降低30%，持续1.75秒。"],
  ["霜脊冰棱", "向最远的伙伴射出冰棱，沿线伙伴受到70%法伤，攻速降低20%，持续2秒。"],
  ["磁轨弹射", "在相距最远的2名伙伴之间放电，对沿线伙伴各造成75%法伤，并将其推开1.15格。"],
  ["腐花绽放", "瞄准生命比例最低的伙伴，对落点1.8格内的伙伴各造成60%法伤，使其受到的治疗降低35%，持续3秒。"],
  ["碎晶回响", "先纵向再横向攻击伙伴密集处，每次造成50%物伤。"],
  ["逆风眼", "距风眼中心1.15至3.4格的伙伴受到65%法伤，并被向内拉近最多1.55格。内圈安全。"],
  ["独幕聚光", "瞄准落单的伙伴，落点1.8格内的伙伴共同分担135%法伤。"],
  ["星轨二重奏", "朝最远的伙伴降下星尘，沿线造成60%法伤。终点随后爆炸，对周围1.45格内的伙伴再造成60%法伤。"],
];
const bossPassives = {
  B1: ["冲阵铁衣", "破阵冲锋结束后，首领获得自身生命上限1.5%的护盾，持续3秒。"],
  B2: ["众志成城", "每有1名随从存活，首领受到的伤害降低5%，最多降低15%。"],
  B3: ["破晓", "生命首次降至50%或以下时，首领停止回溯，解除全部可净化异常，攻速提高20%直到战斗结束。"],
};
function bossSkills(map, code) {
  return [bossArts[code], regionArts[map]];
}

// 地图招式先手，让近战首领有时间进入交锋距离。额外招式的计时不挤掉原技能。
function scheduleArts(b, u, targets) {
  const t = b.t;
  u.artAt ??= u.spawn + 27;
  if (t < u.artAt || u.stun > t || u.mute > t || u.recover > t ||
      b.warnings.some((w) => w.id === u.id)) return;
  const region = !u.nextRoleArt;
  const name = (region ? regionArts[b.map] : bossArts[u.code])[0];
  const front = targets[0], far = targets.at(-1), packed = crowd(u, targets, 1.6);
  const fragile = by(targets, ratio)[0];
  // 预警只存数值与坐标。方向、圆心、内圈均在起手时固定。
  function area(z, r, power, effect, delay = 16, inner = 0) {
    warn(b, u, name, z, r, 0, delay, spot(u), { art: true, power, effect, inner });
  }
  function line(a, z, width, power, effect, delay = 16) {
    warn(b, u, name, z, 0, width, delay, spot(a), { art: true, power, effect });
  }
  if (region) {
    switch (b.map) {
      case 1: {
        const y = by(targets, (v) => v.y)[0].y;
        line({ x: 0, y }, { x: 9, y }, 1.3, 0.7, "blade");
        break;
      }
      case 2: area(packed, 1.8, 0.65, "drain"); break;
      case 3:
        area(front, 1.35, 0.55, "sand");
        if (far !== front) area(far, 1.35, 0.55, "sand", 27);
        break;
      case 4: line(u, lineTo(u, far, 14), 1.35, 0.7, "ice"); break;
      case 5: {
        const ends = by(targets, (v) => -gap(v, near(v, targets).at(-1)));
        const a = ends[0], z = near(a, targets).at(-1);
        if (a === z) area(a, 1.25, 0.75, "magnet");
        else line(a, z, 1.25, 0.75, "magnet");
        break;
      }
      case 6: area(fragile, 1.8, 0.6, "rot"); break;
      case 7:
        line({ x: packed.x, y: 0 }, { x: packed.x, y: 12 }, 1.2, 0.5, "blade");
        line({ x: 0, y: packed.y }, { x: 9, y: packed.y }, 1.2, 0.5, "blade", 26);
        break;
      case 8: area(packed, 3.4, 0.65, "wind", 20, 1.15); break;
      case 9: area(isolated(u, targets), 1.8, 1.35, "share", 20); break;
      case 10:
        line(u, far, 1.25, 0.6, "star");
        area(far, 1.45, 0.6, "star", 27);
        break;
    }
  } else {
    switch (u.code) {
      case "S1": line(u, lineTo(u, bestLine(u, targets), 10), 1.3, 0.8, "sand"); break;
      case "S2":
        if (gap(u, front) > 2) return;
        area(u, 2, guard(u) ? 0.95 : 0.65, "bash");
        break;
      case "S3": area(by(targets, (v) => -v.y)[0], 1.25, 0.7, "pin"); break;
      case "S4": area(by(targets, (v) => -v.atk)[0], 1.45, 0.75, "lamp"); break;
      case "S5": area(fragile, 1.3, 0, "hunt"); break;
      case "B1":
        for (const x of [0, 9]) {
          const a = { x, y: Math.max(0, packed.y - 3.5) };
          line(a, lineTo(a, packed, 13), 1.3, 0.6, "blade", 20);
        }
        break;
      case "B2": area(packed, 2.6, 0.65, "pull", 20); break;
      case "B3": area(u, 5, 0.95, "star", 22, 2); break;
    }
  }
  u.nextRoleArt = region;
  u.artAt = t + artCooldown(b);
  remember(b, u.name + " · " + name);
}

function resolveArt(b, w, u, victims) {
  const { effect, power, a, z } = w;
  const magic = ["drain", "ice", "magnet", "rot", "wind", "share", "star", "lamp"].includes(effect);
  const style = w.width ? (magic ? "bolt" : "blade")
    : effect === "rot" ? "poison" : effect === "star" ? "meteor" : magic ? "mist" : "roar";
  if (w.width) fx(b, style, a, z);
  else if (w.inner) {
    // 环形危险不向安全内圈填充伤害特效。
    fx(b, "annulus", z, null, w.r, 12).inner = w.inner;
    for (const v of victims) fx(b, "spark", u, v);
  } else fx(b, style, z, null, w.r);
  if (effect === "hunt") {
    const hunted = by(victims, ratio)[0];
    if (!hunted) return;
    expose(b, hunted, 0.15);
    for (const ally of live(b, true)) {
      ally.hunt = hunted.id;
      ally.huntEnd = ally.horn = b.t + 60;
      ally.lock = 0;
      fx(b, "hymn", ally);
    }
    return;
  }
  let lit = false;
  for (const v of victims) {
    const factor = effect === "share" ? power / victims.length : power;
    if (!enemySkillHit(b, u, v, factor, magic, 0, w.code)) continue;
    if (effect === "drain") enemySkillHeal(b, u, u, u.atk * healRate(b, 35), w.code);
    if (effect === "lamp" && !lit && alive(u)) {
      enemySkillHeal(b, u, by(live(b, true), ratio)[0], u.atk * healRate(b, 100), w.code);
      lit = true;
    }
    if (!alive(v) || v.immune > b.t) continue;
    if (effect === "sand") slow(b, v, 0.3, 35);
    if (effect === "ice") v.frail = b.t + Math.ceil(40 * (v.resist || 1));
    if (effect === "rot") v.rot = b.t + Math.ceil(60 * (v.resist || 1));
    if (effect === "bash" || effect === "magnet") move(v, u, -1.15);
    if (effect === "pin") control(b, v, "cc", 16);
    if (effect === "pull" || effect === "wind") dragEnemyTarget(b, v, z, 1.55);
  }
}

function updateBossPassive(b, u) {
  if (u.code === "B2") {
    u.reduction = Math.min(3, live(b, true).filter((a) => !a.boss).length) * 0.05;
    if (u.reduction) u.auras.push("retinue");
  }
  if (u.code === "B3") {
    if (!u.dawn && ratio(u) <= 0.5) {
      u.dawn = true;
      u.giftRewind = 0;
      clean(b, u, impairments.length);
      enemyLabel(b, u, bossPassives.B3[0], "support");
      poseCue(b, u, u, bossPassives.B3[0], "support");
      fx(b, "hymn", u, null, 1.5).rank = 3;
    }
    if (u.dawn) {
      u.rate += 0.2;
      u.auras.push("daybreak");
    }
  }
}


// combat/actions.js
// 处理战场移动、目标选择和普通攻击。
/** 向目标移动并限制在战场内。参数：u（单位）、p（目标位置）、d（移动距离）。返回：无。 */
function move(u, p, d) {
  let z = lineTo(u, p, d);
  u.x = clamp(z.x, 0.35, 8.65);
  u.y = clamp(z.y, 0.4, 11.65);
}
const basicReach = (u, t) => u.dist + 5 * intensity(u, "giftReach", t);
/** 按锁定状态和职业策略选敌。参数：b（战场）、u（行动单位）、enemies（敌人列表）。返回：攻击目标或null。 */
function selectTarget(b, u, enemies) {
  let list = near(u, enemies);
  if (!list.length) return null;
  if (u.taunt > b.t && enemies.includes(fetchU(b, u.from)))
    return fetchU(b, u.from);
  if (u.hexCompass > b.t) {
    const far = list.filter((z) => gap(u, z) <= u.dist + 5 * u.hexCompassBy).at(-1);
    u.target = (far || list[0]).id;
    u.lock = 0;
    return far || list[0];
  }
  let job = u.job,
    old = fetchU(b, u.target);
  const piercing = job === "R2" && passiveLevel(u, "R2");
  if (
    !(piercing && u.atkAt <= b.t) &&
    enemies.includes(old) &&
    (u.lock > b.t || ["F0", "F1", "W1"].includes(job))
  )
    return old;
  let target = u.enemy ? enemyAim(b, u, list) : list[0];
  if (job === "S0")
    target = by(list, /* 计算远程优先评分。参数：v。返回：排序分值。 */ (v) => (v.dist >= 3 ? 0 : 1000) + v.max)[0];
  if (job === "R1") target = list.at(-1);
  if (job === "M3") target = by(list, /* 计算最大生命降序。参数：v。返回：排序分值。 */ (v) => -v.max)[0];
  if (job === "M2") target = by(list, /* 计算速度降序。参数：v。返回：排序分值。 */ (v) => -v.v)[0];
  if (job === "K2") target = by(list, /* 计算攻击降序。参数：v。返回：排序分值。 */ (v) => -v.atk)[0];
  if (job === "S1") target = weakest(list);
  if (job === "S3") target = by(list, /* 计算纵坐标。参数：z。返回：排序分值。 */ (z) => z.y)[0];
  if (piercing) target = crossbowAim(u, list, basicReach(u, b.t));
  else if (["F3", "R2", "R3"].includes(job)) target = bestLine(u, list);
  if (job === "F2")
    target = list.find(/* 查找高生命目标。参数：z。返回：是否匹配。 */ (z) => ratio(z) > 0.5 && gap(u, z) < 3) || target;
  if (job === "S2")
    target = by(list, /* 计算中毒优先级。参数：v。返回：排序分值。 */ (v) => (v.poison > b.t ? 10000 : 0) - v.max)[0];
  if (["W2", "P3", "M0", "M1"].includes(job))
    target = crowd(u, list, 1.6);
  if (job === "W2" && careerStage(b,u,"W2")>=2)
    target = list.find(z=>targetsBackline(b,z)) || target;
  if (job === "P3" && u.swordTargets?.length)
    target = list.find(z=>u.swordTargets.includes(z.id)) || target;
  if (job === "S3" && u.ambush && careerStage(b,u,"S3")>=2)
    target = list.find(z=>z.casting || b.warnings.some(w=>w.id===z.id && w.code!=="path")) || target;
  if (job === "P2")
    target = list.find(
      /* 查找正在预警的敌人。参数：v。返回：是否匹配。 */
      (v) => b.warnings.some(
        /* 检查目标预警。参数：w。返回：是否匹配。 */
        (w) => w.id === v.id)) || target;
  if (["P0", "P1"].includes(job)) {
    let weak = by(
      live(b, false).filter(/* 筛选远程敌人。参数：z。返回：是否匹配。 */ (z) => z.dist >= 3),
      /* 计算最大生命。参数：v。返回：排序分值。 */
      (v) => v.max,
    )[0];
    if (weak) target = near(weak, list)[0];
  }
  if (u.target !== target.id) u.lock = b.t + 10;
  u.target = target.id;
  return target;
}
/** 执行普通攻击及后续触发。参数：b（战场）、u（攻击者）、v（目标）。返回：无。 */
function basic(b, u, v) {
  let ranged = u.dist >= 3,
    magic = u.enemy ? TROOPS[u.code].magic : "MHK".includes(u.base[0]);
  if (u.swordTargets) delete u.swordTargets;
  const aim = v,
    split = passiveLevel(u, "R1");
  // A longbow remains blockable even when split shot is exchanged.
  if (u.job === "R1" || split) v = firstBlock(b, u, v);
  u.strike = b.t;
  const swing = poseCue(b, u, v);
  u.atkAt = b.t + attackTicks(u.cd, u.rate);
  if (u.hexReverse > b.t) {
    if (u.topHits) u.topHits = 0;
    swing.kind = "support";
    u.hexReverse = 0;
    signTrail(b, "hexReverse", u, v);
    healFrom(b, "hexReverse", fetchU(b, u.hexReverseSource), v, u.atk * healRate(b, u.hexReverseBy * 100));
    return;
  }
  if (u.giftReach > b.t && gap(u, v) > u.dist) signTrail(b, "giftReach", u, v);
  swing.weapon = magic ? "spark" : ranged ? "arrow" : "slash";
  const mixed = passiveValue(u, "W3"),
    strength = 1 - intensity(u, "hexBlunt", b.t);
  const shot = !u.enemy && u.job.startsWith("R") && u.s !== 5;
  const strike = (factor, magic) => hitFrom(b, mixed ? "普攻/W3p" : "普攻", u, v, factor, magic, true, undefined, 0, undefined, shot);
  if (!strike(mixed ? strength * mixed / 200 : strength, mixed ? false : magic)) {
    if (u.topHits) u.topHits = 0;
    return;
  }
  if (mixed) strike(strength * mixed / 200, true);
  cueSound(b, basicImpact(u, magic));
  basicSigns(b, u, v);
  u.hits++;
  if (!u.enemy) attackTalent(b, u, v);
  if (alive(u)) formationAttack(b, u, v);
  if (u.enemy) {
    if (alive(u)) troopStrike(b, u, v);
    return;
  }
  cueSound(b, attackCue(u));
  if (u.ambush) {
    if (skillHitFrom(b, "S3", u, v, u.ambush, false, false)) {
      const recipient = !alive(v) && careerStage(b,u,"S3")===3 ? near(v,live(b,true))[0] : v;
      grantSign(b,u,recipient,"hexBlind",0.15,3);
    }
    u.ambush = 0;
  }
  if ((knows(u, "F0") || passiveId(u) === "F0") && u.hits % 3 === 0) {
    poseCue(b, u, v, "F0", skillTypes.F0);
    if (skillHitFrom(b, "F0", u, v, boost(knows(u, "F0") || u.passiveLv || 1), false, false))
      cueSound(b, "fx_F0");
    fx(b, "cast", u, null, SK.F0.name).skillType = skillTypes.F0;
  }
  afterAttack(b, u, v, aim);
  attackItems(b, u, v);
}


// combat/skills.js
// 处理主动技能的起手、施放和延迟生效。
function rapidTarget(b, targets) {
  if (!targets.length) return;
  const focus = targets.filter(z => z.hexHive > b.t || z.exposed > b.t);
  return battlePick(b, focus.length ? focus : targets);
}

function blessingPool(u) {
  if (["W2", "P0", "P1", "P2", "P3"].includes(u.job)) return ["giftMirror", "giftGuard", "giftWard"];
  if ("HK".includes(u.base[0])) return ["giftTempo", "giftCrane", "giftRelay"];
  if (u.base[0] === "M") return ["giftTempo", "giftRelay", "giftPierce"];
  return ["giftRate", "giftCrit", "giftEcho"];
}

// 根据站位和兵种加权。第二抽排除第一项的全部副本。
function cursePool(b, z, enemies) {
  const nearby = enemies.some(v => z !== v && gap(v, z) <= 3);
  const alone = enemies.length === 1 && !(
    canSummonEnemy(b, z) ||
    b.wave < b.waves.length || b.units.some(v => v.enemy && v !== z && alive(v))
  );
  const pool = alone ? hexPool.filter(k => !["hexLink", "hexMagnet", "hexKnell"].includes(k)) : [...hexPool];
  if (nearby) pool.push("hexLink", "hexMagnet", "hexFuse");
  else pool.push("hexLonely");
  if (["E07", "E17", "E25", "S2", "S4"].includes(z.code)) pool.push("hexWither", "hexWither");
  else if (z.dist >= 3) pool.push("hexBlind", "hexRecoil");
  else pool.push("hexPower", "hexBlunt");
  return pool;
}

function ambushBonus(b, v) {
  let count = debuffs(b, v).length;
  for (const k of ["poison", "burn", "airborne"]) if (v[k] > b.t) count++;
  if (v.auras?.includes("dusk")) count++;
  if (v.marked > b.t && live(b, false).some(z => z.id !== v.mark && bonus(z, 3))) count++;
  return Math.min(3, count) * 0.06;
}
/** 检查冷却与目标并开始施法。参数：b（战场）、u（施法者）、s（技能记录）。返回：是否成功起手。 */
function startSkill(b, u, s) {
  let id = s.id,
    k = SK[id],
    t = b.t;
  if (!k.type.startsWith("主动") || u.cds[id] > t) return false;
  let r = +skillRange(id, skillTier(u, id)),
    e = near(u, within(u, r, live(b, true))),
    f = by(within(u, r, live(b, false)), ratio),
    v = e[0];
  const data = k.tuning ? tuning(u, id) : null;
  if (id === "H0" || id === "P0")
    v = f.find(
      /* 查找需要治疗的目标。参数：z。返回：是否匹配。 */
      (z) =>
        ratio(z) < 0.85 ||
        (id === "P0" &&
          live(b, true).filter(/* 筛选正在攻击目标的敌人。参数：x。返回：是否匹配。 */ (x) => x.target === z.id).length >= 2),
    );
  if (id === "P1" || id === "H3")
    v = f.find(
      /* 查找受伤目标。参数：z。返回：是否匹配。 */
      (z) =>
        ratio(z) < 0.96 || live(b, true).some(
          /* 检查范围内威胁。参数：x。返回：是否匹配。 */
          (x) => gap(z, x) < x.dist + 1.5),
    );
  if (id === "H1") v = f.find(/* 查找受伤单位。参数：z。返回：是否匹配。 */ (z) => ratio(z) < 0.96);
  if (id === "H2" || id === "K1") v = e.length ? u : null;
  if (["M0", "M1", "M2", "R1"].includes(id))
    v = crowd(u, e, data?.radius || 1.5);
  if (id === "R3" || id === "F3") v = bestLine(u, e);
  if (id === "S1") v = weakest(e);
  if (id === "S0") v = by(e, /* 计算最大生命。参数：x。返回：排序分值。 */ (x) => x.max)[0];
  if (id === "S2") v = e.find(/* 查找未中毒单位。参数：z。返回：是否匹配。 */ (z) => !(z.poison > t)) || v;
  if (id === "M3") v = by(e, /* 计算最大生命降序。参数：z。返回：排序分值。 */ (z) => -z.max)[0];
  const stage = careerStage(b,u,id);
  if (stage>=2 && e.length) {
    if (id==="S1") v = weakest(e.filter(z=>ratio(z)<0.5 && ambushBonus(b,z)>0)) || v;
    if (id==="F3") v = cleaveAim(u,e,data.reach,data.width);
    if (id==="M2" || (id==="R1" && stage===3)) {
      const marked = e.filter(z=>id==="M2" ? z.chill>t : u.sideHits?.includes(z.id));
      if (marked.length) v = by(marked,z=>-within(z,data.radius,e).length)[0];
    }
  }
  if (!v) return false;
  let cd =
    Number(k.type.match(/[\d.]+/)[0]) *
    20 *
    (1 - (b.formation?.effect.cooldown || 0) / 100) *
    (1 -
      Math.min(
        0.4,
        racialRate(u, 4) + (flags(b, 104) && !u.hasCast ? 0.25 : 0),
      ));
  u.cds[id] = t + Math.round(cd);
  u.castAt = t + 12;
  u.casting = {
    id,
    start: t,
    lv: s.lv,
    end: t + (id === "R1" ? 6 : 3),
    v: v.id,
    cd,
    p: spot(v),
  };
  return true;
}
/** 结算当前施法并安排后续效果。参数：b（战场）、u（施法者）。返回：无。 */
function cast(b, u) {
  let { v: id, p, id: k, lv, cd } = u.casting,
    t = b.t,
    v = fetchU(b, id);
  u.casting = null;
  if (!alive(v)) {
    u.cds[k] = t + Math.floor(cd / 2);
    return;
  }
  const duet = intensity(u, "giftRelay", t);
  u.recover = t + 4;
  u.echo = t + 80;
  u.strike = t;
  const firstCast = !u.hasCast;
  u.hasCast = true;
  countFormationCast(b, u, k);
  const label = fx(b, "cast", u, null, SK[k].name, 15);
  label.skillType = skillTypes[k];
  const pose = poseCue(b, u, v, k, label.skillType);
  const start = b.fx.length;
  remember(b, u.name + "施放" + SK[k].name);
  const stage = careerStage(b,u,k);
  const d = SK[k].tuning ? tuning(u, k, b) : null,
    // 旧战斗保留三转同心誓的250%盾量，以及春潮祷告原来的分段治疗倍率。
    a = k === "P1" && rank(u,k) === 3 && !(b.balanceVersion >= 3) ? 2.5 :
      k === "H1" && !(b.balanceVersion >= 4) ? [42,49,58][Math.max(0,rank(u,k)-1)] / 100 : (d?.a || 0) / 100;
  let m = boost(lv),
    amp = buff(lv),
    E = near(u, live(b, true)),
    F = live(b, false),
    events = [];
  /** 播放本次技能音效。参数：无。返回：无。 */
  const signal = () => cueSound(b, "fx_" + k);
  // 只计算有伤害首段的主动技。一次施法按目标去重，群攻最多追加三次。
  const dawn = u.tal === 92 && !(u.dawnAt > t) ? new Set() : null;
  /** 按技能系数造成伤害。参数：z（目标）、w（系数）、magic（是否魔法伤害）。返回：无。 */
  let doHit = (z, w, magic = false) => {
    if (!alive(z)) return;
    if (k === "R2") {
      pose.dx = z.x;
      pose.dy = z.y;
      pose.target = z.id;
    }
    events.push({ target: z.id, w: w * m, magic });
    const extra = dawn && dawn.size < 3 && !dawn.has(z.id);
    const landed = skillHitFrom(b, k, u, z, w * m, magic, true, u.atk);
    if (landed && extra) {
      dawn.add(z.id);
      u.dawnAt = t + 100;
      talentStrike(b, u, z, 300, true);
    }
    // 范围技能使用自己的落点或轨迹，避免对每个目标再画一束普通飞弹。
    if (["S0", "S1", "F1", "F2", "R0", "R2", "M3"].includes(k))
      fx(b, magic ? "spark" : k[0] === "R" ? "arrow" : "slash", u, z, "", 7);
    return landed;
  };
  /** 按技能系数恢复生命。参数：z（目标）、w（系数）。返回：无。 */
  let doHeal = (z, w) => {
    if (u !== z) fx(b, "grace", u, z, "", 10);
    events.push({ target: z.id, w: w * m, kind: "heal" });
    if (healFrom(b, k === "H1" ? "H1/首跳" : k, u, z, w * m * u.atk, true, k)) signal();
  };
  /** 按技能系数施加护盾。参数：z（目标）、w（系数）、d（持续步数）。返回：无。 */
  let doShield = (z, w, d) => {
    if (u !== z) fx(b, "oath", u, z, "", 10);
    events.push({ target: z.id, w: w * m, kind: "shield", d });
    const placed = shield(b, u, z, w * m * u.atk, d, k);
    if (placed) signal();
    return placed;
  };
  /** 登记延迟技能效果。参数：kind（任务类型）、dt（延迟步数）、rest（附加字段）。返回：入队后的任务数。 */
  let job = (kind, dt, rest) =>
    b.jobs.push({
      kind,
      skill: k,
      rank: pose.rank,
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
      fx(b, "bladeFan", u, v, 1.64, 9);
      let dir = Math.atan2(v.y - u.y, v.x - u.x);
      for (let z of within(u, 1.64, E)
        .filter(
          /* 筛选方向范围内的单位。参数：x。返回：是否匹配。 */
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
      fx(b, "starfall", p, null, 1.5, 12);
      for (const z of within(p, 1.5, E).slice(0, 4)) doHit(z, 1.6, true);
      break;
    case "H0":
      doHeal(v, b.balanceVersion >= 4 ? healRate(b, 162) : 1.8);
      break;
    case "W1": {
      fx(b, "whirl", u, null, d.radius, 14);
      let hits = 0;
      for (const z of within(u, d.radius, E)) if (doHit(z, a)) hits++;
      if (hits >= 3) {
        grantSign(b,u,u,"giftRate",0.2,3);
        if (stage===3 && u.swordCharge && passiveLevel(u,k) && alive(u)) {
          u.swordCharge = 0;
          swordWave(b,u,v);
        }
      }
      break;
    }
    case "W2": {
      fx(b, "roar", u, null, d.radius, 18);
      grantSign(b, u, u, "giftMirror", d.mirror / 100, 3);
      let resisted = false, protectedAlly;
      for (const z of within(u, d.radius, E)) {
        if (control(b, z, "taunt", Math.round(20 * d.secs * amp))) {
          z.target = z.from = u.id;
          z.lock = 0;
          fx(b, "curse", z, null, "嘲讽");
        } else {
          resisted = true;
          const ally = fetchU(b,z.target);
          if (stage===3 && !protectedAlly && F.includes(ally) && ally!==u) protectedAlly = ally;
        }
      }
      // 混合敌群仍能嘲讽普通敌人。多个免控目标只刷新一次自身防御。
      if (resisted) {
        if (b.balanceVersion>=2) protectAgainstTaunt(b,u,protectedAlly,d.defense*amp);
        else {
          u.roarGuard = t + 80;
          u.roarGuardBy = d.defense * amp;
        }
      }
      break;
    }
    case "W3": {
      const elem = drawElement(b,u,stage);
      fx(b, "bladeFan", u, v, 1.65, 11).element = elem;
      fx(b, "cast", v, null, elem, 18).skillType = "magic";
      if (!doHit(v, a, true)) break;
      grantSign(b, u, v, { 火焰剑: "hexFuse", 冰冻剑: "hexRate", 闪电剑: "hexLink" }[elem], 0.12, 3);
      if (elem === "火焰剑") afflict(b, u, v, k, (d.burn * m) / 100, "burn");
      if (elem === "冰冻剑") {
        control(b, v, "stun", 20 * d.secs);
        fx(b, "frost", v);
      }
      if (elem === "闪电剑") {
        let last = v;
        for (let z of near(v, within(v, 4, E))
          .filter(/* 筛选其他目标。参数：z。返回：是否匹配。 */ (z) => z !== v)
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
      if (doShield(u, a, d.secs * 20)) grantSign(b, u, u, "giftMirror", d.mirror / 100, d.secs);
      const allies = by(F.filter(z=>z!==u), z=>
        ratio(z) - (stage>=2 && E.filter(e=>e.target===z.id).length>=2 ? 2 : 0)).slice(0,d.n);
      if (stage===3) u.oathWards = [];
      for (const pal of allies) {
        if (!doShield(pal, a, d.secs * 20)) continue;
        if (stage===3) u.oathWards.push(pal.id);
        grantSign(b,u,pal,"giftRewind",b.balanceVersion>=2 ? 0.10 : 0.12,3);
        grantSign(b, u, pal, "giftMirror", d.mirror / 100, d.secs);
      }
      break;
    }
    case "P2":
    case "P3": {
      const dark = k === "P3";
      let paid = 0;
      if (dark) {
        paid = Math.min(u.hp - 1, Math.ceil((u.hp * d.cost) / 100));
        u.hp -= paid;
        recordAmounts(b, u, u, "P3", { paid });
        emergencyItems(b, u);
        if (grantSign(b, u, u, "giftDrain", 0.15, 3)) u.drainOrigin = "P3/giftDrain";
      }
      fx(b, dark ? "night" : "dawn", u, v, d.radius, 16);
      let dir = Math.atan2(v.y - u.y, v.x - u.x);
      if (dark && stage>=2) { u.swordTargets = []; u.lock = 0; u.target = 0; }
      let dispelled = 0, struck = 0;
      for (let z of within(u, d.radius, E)) {
        if (Math.cos(Math.atan2(z.y - u.y, z.x - u.x) - dir) < 0.4999) continue;
        if (!doHit(z, a, true)) continue;
        struck++;
        if (dark) {
          if (stage>=2 && alive(z)) u.swordTargets.push(z.id);
          // 仅剩一名可见首领时才返还，按本次实付量计算，压疗照常生效。
          if (b.balanceVersion && E.length===1 && z.boss && paid && alive(u)) {
            healFrom(b,"P3/献血返还",u,u,paid*d.refund/100,true,"",stage===3 ? paid*0.25 : 0);
          }
        } else if (alive(z) && dispelled < 2 && dispelGift(b,z,stage>=2)) dispelled++;
      }
      if (!dark) {
        const ally = by(
          F.filter(/* 筛选受伤友军。参数：z。返回：是否匹配。 */ (z) => z !== u && z.hp < z.max),
          /* 计算当前生命。参数：z。返回：排序分值。 */
          (z) => z.hp,
        )[0];
        if (ally) {
          const split = stage === 3 && struck >= 2 && !dispelled;
          doHeal(ally, (split ? d.splitHeal : d.heal) / 100);
          if (split) doShield(ally, d.splitShield / 100, 40);
        }
      }
      break;
    }
    case "S1": {
      const old = spot(u);
      move(u, v, gap(u, v) + 0.78);
      fx(b, "mist", old, u, "", 13);
      u.target = v.id;
      u.lock = t + 12;
      if (doHit(v,a*(1+ambushBonus(b,v))) && stage===3 && !alive(v) && alive(u) && !(u.cc>t)) {
        const pal = near(u,F.filter(z=>z!==u && alive(z)))[0];
        if (pal) move(u,pal,Math.min(2,gap(u,pal)));
      }
      break;
    }
    case "S2": {
      // 起手后目标可能移出范围。分击完毕后只能回投给圈内仍存活的目标。
      const struck = new Set();
      for (let i = 0; i < 3; i++) {
        const targets = within(u, +SK.S2.range, E).filter(alive);
        const target = (stage>=2 && targets.find(z=>!struck.has(z) && !(z.poison>t))) ||
          targets.find(z=>!struck.has(z)) || (targets.includes(v) ? v : targets[0]);
        if (!target) break;
        struck.add(target);
        if (doHit(target, a)) {
          if (target.poison > t) grantSign(b, u, target, "hexWither", 0.1, 3);
          afflict(b, u, target, k + i, (d.burn * m) / 100);
        }
        fx(b, "venom", u, target, "", 7 + i * 2);
      }
      break;
    }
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
      if (stage>=2) {
        u.target = 0;
        u.lock = 0;
      }
      fx(b, "mist", u, null, "隐身", 20);
      break;
    case "F1": {
      u.combo = t + d.secs * 20;
      u.comboBy = (d.haste * amp) / 100;
      const activeHive = v.hexHive > t;
      if (doHit(v, a)) {
        // 已有蜂巢时首拳已在直接命中阶段计数，首次施加才计入第一拳。
        if (grantSign(b, u, v, "hexHive", 0.1, 3) && !activeHive) v.hiveHits = 1;
      }
      for (const dt of [2, 4]) job("more", dt, { w: a * m, ...(stage>=2 ? {punch:1+dt/2} : {}) });
      break;
    }
    case "F2":
      if (!doHit(v, a) || !alive(v)) break;
      if (v.boss || v.big) {
        if (b.balanceVersion && alive(u)) shield(b, u, u, u.atk * d.brace * m / 100, 60, k);
      } else if (!(v.immune > t)) {
        tossEnemy(b,u,v,d.reach,stage);
      }
      break;
    case "F3":
      if (guard(u)) {
        const pal = stage===3 && near(u,F).find(z=>z!==u && inline(u,lineTo(u,v,d.reach),z,d.width));
        grantSign(b,u,u,"giftPierce",0.1,pal ? 1 : 2);
        if (pal) grantSign(b,u,pal,"giftPierce",0.1,1);
      }
      sweepRay(b, u, lineTo(u, v, d.reach), d.width, /* 施加魔法伤害。参数：z。返回：无。 */ (z) => doHit(z, a, true));
      break;
    case "R1":
    case "M1":
    case "M2": {
      const fire = k === "M1",
        ice = k === "M2";
      let fireTarget;
      fx(b, fire ? "meteor" : ice ? "snow" : "volley", p, null, d.radius, 16);
      for (const z of within(p, d.radius, E)) {
        if (!doHit(z, a, k !== "R1")) continue;
        if (k === "R1") grantSign(b, u, z, "hexFlaw", 0.1, 3);
        if (ice && z.chill > t) {
          grantSign(b,u,z,"hexBlunt",0.15,3);
          if (stage===3 && z.big && alive(z) && !(z.immune>t)) z.frostGuard = t+60;
        }
        if (fire && stage>=2 && (!fireTarget || !alive(fetchU(b,fireTarget)))) fireTarget = z.id;
        if (fire) afflict(b, u, z, k + "A", (d.burn * m) / 100, "burn");
        if (ice) slow(b, z, d.slow / 100, 20 * d.secs);
      }
      if (fire)
        job("rain",10,{r:d.radius,w:a*m,burn:d.burn*m/100,...(fireTarget ? {fireTarget} : {})});
      break;
    }
    case "R2": {
      const first = rapidTarget(b,within(u,+SK[k].range,E));
      const focus = stage>=2 && first && (first.hexHive>t || first.exposed>t);
      doHit(first,a);
      for (let i=1; i<d.shots; i++)
        job("rapid",2*i,{w:a*m,...(focus || (first && stage===3) ? {v:first.id, focus:!!focus} : {})});
      break;
    }
    case "R3": {
      const end = lineTo(u, v, 16);
      let linked = false, lineHits = [];
      sweepRay(b, u, end, 1, (z) => {
        if (!doHit(z,a)) return;
        if (stage===3) lineHits.push(z.id);
        if (!linked) {
          linked = true;
          grantSign(b, u, z, "hexLink", 0.1, 3);
        }
      }, "pierce");
      for (let i = 1; i < d.shots; i++) job("long",3*i,{end,w:a*m,...(i===1 && lineHits.length ? {lineHits} : {})});
      break;
    }
    case "M3": {
      const injured = F.filter(z=>z.hp<z.max);
      const urgent = stage===3 && !(u.magicRescue>t) && by(injured.filter(z=>ratio(z)<0.3),ratio)[0];
      if (urgent) u.magicRescue = t+200;
      const harm = !urgent && ((stage>=2 && !injured.length) || rnd(b,"r")<0.5);
      const target = harm ? v : urgent || battlePick(b,injured.length ? injured : F);
      if (harm) {
        if (!doHit(v, a, true)) break;
      } else {
        pose.kind = label.skillType = "support";
        pose.dx = target.x;
        pose.dy = target.y;
        pose.target = target.id;
        doHeal(target, d.heal / 100);
      }
      const pool = harm ? cursePool(b, target, E) : injured.length ? giftPool
        : ["giftMirror", "giftEcho", "giftRelay", "giftPower", "giftRate"];
      enchant(b, target, (d.effect * amp) / 100, d.secs, harm, u, pool);
      break;
    }
    case "H1": {
      const patients = by(F, ratio).slice(0, d.n);
      grantSign(b, u, patients[0], "giftTwins", 0.1, 4);
      for (let z of patients) {
        doHeal(z, a);
        for (let dt of [20, 40, 60]) job("prayer",dt,{v:z.id,w:a*m,...(stage>=2 ? {patients:patients.map(p=>p.id)} : {})});
      }
      break;
    }
    case "H2": {
      const center = crowd(u, F, d.radius);
      fx(b, "hymn", center, null, d.radius, 20);
      const choir = by(within(center, d.radius, F), z => -z.atk).slice(0, d.n);
      const lead = choir.find(z => z !== u);
      if (grantSign(b,u,lead,"giftRelay",0.1,4) && stage===3)
        lead.relaySong = {id:u.id,start:t};
      for (let z of choir) {
        if (z.chorus > t && z.chorusBy > a * amp) continue;
        z.chorus = t + d.secs * 20;
        z.chorusBy = a * amp;
        z.chorusDef = d.defense * amp;
        fx(b, "bless", z);
      }
      break;
    }
    case "H3": {
      const pair = by(
        F,
        /* 计算治疗优先级。参数：x。返回：排序分值。 */
        (x) => ratio(x) - (x.dist < 3 ? 0.45 : 0) - (x.hp < x.max ? 1 : 0) + (stage>=2 && guard(x) ? 2 : 0),
      ).slice(0, 2);
      const warded = [];
      for (const z of pair) if (doShield(z, a, d.secs * 20)) warded.push(z);
      if (d.rescue) {
        const critical = F.filter((z) => !pair.includes(z) && ratio(z) < 0.7 &&
          !z.sh.some(s=>s.name===k && s.end>t) && (stage<3 || guard(z)<u.atk*d.rescue*m/100));
        const third = by(critical, ratio)[0];
        if (third && doShield(third, d.rescue / 100, d.secs * 20)) warded.push(third);
      }
      grantSign(b, u, by(warded, ratio)[0], "giftBell", 0.12, 2);
      break;
    }
    case "K1": randomBlessings(b,u,F,stage,a*amp,d.secs); break;
    case "K2": randomCurses(b,u,E,stage,a*amp,d.secs); break;
  }

  styleEffects(b, start, k, pose.rank);
  if (["W2", "K2", "S3"].includes(k)) cueSound(b, "impact_curse");
  else if (label.skillType === "support") cueSound(b, "impact_ward");
  if (duet) playDuet(b, u, duet);
  if (u.hourglassReady && u.cds[k] > b.t) {
    u.hourglassReady = false;
    u.cds[k] = Math.max(b.t, u.cds[k] - 80);
  }
  castTalent(b, u, k, events);
  castItems(b, u, firstCast);
  if (!events.length) return;
  const form = b.formation?.effect;
  if (form?.repeat)
    job("repeat", 20 * form.delay, { origin: "回声阵", events, ...repeatPower(b, u.atk, form.repeat) });
  for (let monkey of F.filter(
    /* 筛选可触发天赋的友军。参数：z。返回：是否匹配。 */
    (z) => z !== u && bonus(z, 5) && !(z.mimic > t),
  )) {
    let valid = events.filter(
      /* 筛选来源仍存活的任务。参数：e。返回：是否匹配。 */
      (e) => alive(fetchU(b, e.target))).slice(0, 3);
    if (!valid.length) continue;
    const boosted = monkey.s === 5 && flags(b, 77);
    monkey.mimic = t + (monkey.s === 5 && flags(b, 33) ? 120 : 160) - (boosted ? 40 : 0);
    if (boosted) shortenSkills(b, monkey, 40);
    if (monkey.s === 5 && flags(b, 31)) {
      itemShield(b, monkey, monkey, 31, 0.12, 7);
      const ally = by(F.filter((z) => z !== monkey && z !== u), ratio)[0];
      itemShield(b, monkey, u, 31, 0.12, 7);
      if (ally) itemShield(b, monkey, ally, 31, 0.1, 7);
    }
    if (monkey.s === 5 && flags(b, 76))
      itemShield(b, monkey, by(F, ratio)[0], 76, 0.12, 6);
    if (monkey.s === 5 && flags(b, 36)) {
      const pal = u.hp < u.max ? u : by(F.filter((z) => z !== monkey), ratio)[0];
      healFrom(b, "I36", monkey, monkey, monkey.max * healRate(b, 13));
      if (pal) healFrom(b, "I36", monkey, pal, pal.max * healRate(b, 13));
    }
    const kind = valid[0].kind ? "support" : valid[0].magic ? "magic" : "physical";
    fx(b, "cast", monkey, null, "模仿").skillType = kind;
    poseCue(b, monkey, fetchU(b, valid[0].target), "模仿", kind);
    b.jobs.push({
      kind: "repeat", origin: "模仿",
      skill: k,
      rank: 1,
      at: t + 1,
      u: monkey.id,
      ...repeatPower(b, monkey.atk, Math.round(racialRate(monkey, 5) * 100), boosted ? 50 : 0),
      events: valid,
    });
  }
  // 混合技能的伤害与支援分别冷却。先取齐同类首段，再登记冷却，避免多目标只回响一个。
  if (flags(b, 119)) {
    const repeats = events.filter((e) => !(e.kind ? u.echoHelpAt > t : u.echoHitAt > t));
    if (repeats.length) {
      job("repeat", 1, { origin: "I119", events: repeats, retarget: true, ...repeatPower(b, u.atk, 65) });
      if (repeats.some((e) => e.kind)) u.echoHelpAt = t + 160;
      if (repeats.some((e) => !e.kind)) u.echoHitAt = t + 160;
    }
  }
}
/** 执行到期的技能任务。参数：b（战场）。返回：无。 */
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
    const first = b.fx.length;
    /** 处理延迟效果的命中反馈。参数：applied（是否生效）。返回：无。 */
    const impact = (applied) => {
      if (applied && j.skill) cueSound(b, "fx_" + j.skill);
    };
    if (j.kind === "boomerang") {
      if (alive(u)) {
        fx(b, "throw", j.p, u, "", 10).skill = "回旋";
        for (const target of visibleParty(b))
          if (inline(j.p, u, target, 1)) enemySkillHit(b, u, target, 0.45, false, 0, "回旋/返程");
      }
      continue;
    }
    if (j.kind === "afterimage") {
      const target = alive(v) ? v : giftTarget(b, u, j.p);
      signHit(b, u, target, j.power, j.w, "giftEcho");
      continue;
    }
    if (j.kind === "repeat") {
      const origin = [j.origin || "回声", j.skill].filter(Boolean).join("/");
      // 只有万花筒和双子星可以改选。保留原始多段，替补目标不能与原目标或其他替补重复。
      const reserved = j.retarget && new Set(j.events.map((e) => e.target));
      for (const e of j.events) {
        let z = fetchU(b, e.target);
        if (!alive(z) && reserved) {
          const candidates = live(b, !e.kind).filter((p) => !reserved.has(p.id));
          z = e.kind ? by(candidates, ratio)[0] : near(u, candidates)[0];
          if (z) reserved.add(z.id);
        }
        if (!alive(z)) continue;
        if (!e.kind) fx(b, e.magic ? "spark" : gap(u, z) > 2 ? "arrow" : "slash", u, z, "", 6);
        if (e.kind === "heal" || e.kind === "shield") {
          const applied = e.kind === "heal" ? healFrom(b, origin, u, z, e.w * (j.healPower ?? j.power))
            : shield(b, u, z, e.w * j.power, e.d, "回声", origin);
          if (applied) cueSound(b, "impact_ward");
          impact(applied);
        } else impact(skillHitFrom(b, origin, u, z, e.w, e.magic, false, j.power, e.pierce));
      }
    }
    if (j.kind === "rapid" && alive(u)) {
      const targets = within(u, +SK.R2.range, live(b, true));
      if (!targets.length) continue;
      if (!(j.focus && targets.includes(v) && (v.hexHive>t || v.exposed>t))) {
        const next = !alive(v) && careerStage(b,u,"R2")===3 && v && pierceTargets(u,v,targets)[0];
        v = next || rapidTarget(b,targets);
        if (careerStage(b,u,"R2")>=2)
          for (const later of all) if (later.kind==="rapid" && later.u===u.id && later.at>t) {
            later.v = v.id;
            later.focus = !!(v.hexHive>t || v.exposed>t);
          }
      }
    }
    if (j.punch && alive(u)) {
      const close = near(u,within(u,+SK.F1.range,live(b,true)));
      const marked = j.punch===3 && j.rank===3 && close.find(z=>z.hexHive>t);
      if (marked || !alive(v)) v = marked || close[0];
    }
    if (["rapid", "more"].includes(j.kind) && alive(v) && alive(u)) {
      poseCue(b, u, v, j.skill, "follow");
      impact(skillHitFrom(b, j.skill, u, v, j.w, false, true, j.power));
      fx(
        b,
        j.skill === "R0" || j.kind === "rapid" || gap(u, v) > 2 ? "arrow" : "slash",
        u,
        v,
        "",
        6,
      );
    }
    if (j.kind === "long" && alive(u)) {
      if (j.lineHits) {
        const targets = live(b,true);
        const choices = targets.filter(z=>j.lineHits.includes(z.id));
        const next = by(choices,z=>-targets.filter(p=>inline(u,lineTo(u,z,16),p,1)).length)[0];
        if (next) j.end = lineTo(u,next,16);
      }
      poseCue(b, u, j.end, j.skill, "follow");
      sweepRay(
        b,
        u,
        j.end,
        1,
        /* 结算射线命中。参数：z。返回：无。 */
        (z) => impact(skillHitFrom(b, j.skill, u, z, j.w, false, true, j.power)),
        "pierce",
      );
    }
    if (j.kind === "rain") {
      if (j.fireTarget) {
        let target = fetchU(b,j.fireTarget);
        if (!alive(target) && j.rank===3)
          target = near(j.p,within(j.p,4,live(b,true))).find(z=>z.burn>t);
        if (alive(target) && target.burn>t) j.p = spot(target);
      }
      fx(b, "meteor", j.p, null, j.r, 16);
      const targets = within(j.p, j.r, live(b, true));
      // 3.3 的陨石和灼烧分开排队，burn 是布尔标记或缺省，不能当作新版本的伤害系数。
      if (!Number.isFinite(j.burn)) {
        for (const z of targets.slice(0, 5)) {
          if (j.burn) hitFrom(b, j.skill, u, z, j.w, true, false, j.power, 0, "dot");
          else impact(skillHitFrom(b, j.skill, u, z, j.w, true, true, j.power));
        }
        continue;
      }
      let seeded = false;
      for (const z of targets) {
        const landed = skillHitFrom(b, j.skill, u, z, j.w, true, true, j.power);
        impact(landed);
        if (!landed) continue;
        if (!seeded && z.burn > t && grantSign(b, u, z, "hexFuse", 0.12, 2)) seeded = true;
        afflict(b, u, z, "M1A", j.burn, "burn");
      }
    }
    if (j.kind==="prayer" && alive(v)) {
      if (j.patients && v.hp===v.max) {
        const other = live(b,false).filter(z=>z.hp<z.max && !j.patients.includes(z.id));
        const patient = by(other,z=>ratio(z)-(j.rank===3 && (z.poison>t || z.burn>t || z.hexDecay>t) ? 1 : 0))[0];
        if (patient) {
          v = patient;
          for (const otherJob of all)
            if (otherJob.kind==="prayer" && otherJob.at===t && otherJob.u===j.u && otherJob.patients)
              otherJob.patients.push(v.id);
        }
      }
      healFrom(b,"H1/持续",u,v,j.power*j.w,true,j.skill);
    }
    if (j.kind === "dot" && alive(v)) {
      j.left--;
      const origin = j.moved ? "S2/转移" : j.source === "S2" || j.source === "M1" ?
        j.source + "p" : /^(S2[0-9]+|M1A)$/.test(j.source) ? j.source.slice(0, 2) :
        j.source === "E20" ? "毒瓶师" : j.source;
      hitFrom(b, origin + (j.element === "burn" ? "/灼烧" : "/中毒"), u, v, j.w, true, false, j.power, 0, "dot");
      fx(b, j.element, v, null, "", 9);
      if (j.left > 0) {
        j.at += 20;
        b.jobs.push(j);
      }
    }
    if (j.skill) styleEffects(b, first, j.skill, j.rank || 1);
  }
}


// combat/clock.js
// 按时间步推进波次、状态和单位行动，判定战斗结果。
// 旧战场按开场快照中的时限判负。新战场只按模拟步计算加时，暂停、读档与回放共用同一进度。
const OVERTIME_SECONDS = 3, OVERTIME_PERCENT = 10;
const hasOvertime = (b) => b.balanceVersion >= 6;
const battleTimedOut = (b) => !hasOvertime(b) && b.t >= b.limit;
const overtimePercent = (b) => hasOvertime(b) && b.t >= b.limit
  ? Math.floor((b.t - b.limit) / (OVERTIME_SECONDS * 20)) * OVERTIME_PERCENT : 0;

// 按主动行走的实际距离结算，绕后也计入，强制位移、挤开和抵住边界不计。
function walkEffects(b, u, distance) {
  if (!u.enemy && flags(b, 129)) {
    const walked = (u.pinwheelDistance || 0) + distance;
    u.pinwheelDistance = walked % 4;
    if (walked >= 4) shortenSkills(b, u, 20 * Math.floor(walked / 4));
  }
  if (u.giftComet > b.t) cometStep(b, u, distance);
  if (talentBonuses[u.tal]?.[0] !== "stride") return;
  u.foot += distance;
  const quick = u.tal !== 43;
  if (u.foot >= (quick ? 1 : 2) && !(u.rest > b.t)) {
    u.foot = 0;
    u.stride = b.t + 100;
    u.rest = b.t + 140;
  }
}
/** 推进一个战斗时间步并检查胜负。参数：b（战场）。返回：当前战果，未结束时为空值。 */
function step(b) {
  if (b.result) return b.result;
  let t = ++b.t;
  b.audio = [];
  if (t === 1)
    for (const u of live(b, false)) {
      if (knows(u, "K0") || passiveId(u) === "K0") {
        cueSound(b, "fx_K0");
        cueSound(b, "impact_ward");
        poseCue(b, u, u, "K0", "support");
        fx(b, "hymn", u, null, 2.5, 18);
      }
      if (passiveLevel(u, "S3")) u.flank = true;
    }
  b.fx = b.fx.filter(/* 筛选未过期特效。参数：z。返回：是否匹配。 */ (z) => t - z.t < z.len);
  for (let u of b.units)
    if (u.revive === t) {
      u.hp = Math.round(u.back * u.max);
      recordAmounts(b, u, u, u.lightShield ? "I118" : "T101", { revived: u.hp, revives: 1 });
      u.revive = null;
      u.revived = true;
      u.casting = null;
      u.cc = 0;
      u.sh = [];
      if (u.tal === 101 && !u.lightShield) {
        clean(b, u, Infinity);
        talentShield(b, u, u, u.max * 0.3, 5);
      }
      if (u.lightShield) {
        u.lightShield = false;
        clean(b, u, Infinity);
        itemShield(b, u, u, 118, 0.25, 5);
      }
      fx(b, "heal", u, null, "归队");
      recordMoment(b, "revive", u, u, { hp: u.hp });
    }
  if (
    b.wave < b.waves.length &&
    (b.next <= t || (b.empty && t >= b.empty + 12))
  )
    spawn(b);
  for (let u of b.units) if (alive(u)) update(b, u);
  for (const u of live(b, false)) tickTalent(b, u);
  pulseFormation(b, false);
  pulseFormation(b, true);
  for (let u of b.units) if (alive(u)) tickEnchantments(b, u);
  pending(b);
  b.processing = null;
  hazards(b);
  pulseItems(b);
  for (let u of b.units) {
    if (!alive(u)) continue;
    u.moving = false;
    if (u.stun > t || u.hidden > t) continue;
    if (u.casting) {
      if (t >= u.casting.end) cast(b, u);
      continue;
    }
    if (u.recover > t || b.warnings.some(/* 检查当前单位预警。参数：w。返回：是否匹配。 */ (w) => w.id === u.id)) continue;
    let e = live(b, !u.enemy).filter(/* 筛选可见对手。参数：z。返回：是否匹配。 */ (z) => !u.enemy || !(z.stealth > t));
    if (!e.length) continue;
    let v = fetchU(b, u.target);
    if (u.flank && !(u.cc > t)) {
      let rear = by(e, /* 计算纵坐标。参数：z。返回：排序分值。 */ (z) => z.y)[0],
        edge = u.x > 4.5 ? 8.35 : 0.65;
      if (!u.rounded && Math.abs(u.x - edge) < 0.45) u.rounded = true;
      let waypoint = u.rounded
        ? rear
        : { x: edge, y: Math.max(rear.y, u.y - 3) };
      if (gap(u, rear) > 1.2 && t < 55) {
        u.moving = true;
        const before = spot(u);
        move(
          u,
          waypoint,
          Math.min(gap(u, waypoint), (u.v * passiveValue(u, "S3")) / 20),
        );
        walkEffects(b, u, gap(u, before));
        u.target = rear.id;
        if (!(t % 3)) fx(b, "mist", u, null, "", 7);
        continue;
      }
      u.flank = false;
    }
    const aimPierce = u.job === "R2" && t >= u.atkAt && passiveLevel(u, "R2");
    if (!e.includes(v) || t % 5 === 0 || u.hexCompass > t || aimPierce)
      v = selectTarget(b, u, e);
    if (!v) continue;
    if (u.enemy && tryTrick(b, u, v)) continue;
    if (
      !u.enemy &&
      !(u.mute > t) &&
      u.castAt <= t &&
      [...u.skills]
        .sort(
          /* 按技能施放优先级比较。参数：a、b。返回：排序差值。 */
          (a, b) =>
            Number(/^([HP]|W2)/.test(b.id)) - Number(/^([HP]|W2)/.test(a.id)),
        )
        .some(/* 检查成功起手的技能。参数：s。返回：是否匹配。 */ (s) => startSkill(b, u, s))
    )
      continue;
    let d = gap(u, v);
    // 长臂只延伸普攻，保留原始职业的远近判定及技能半径。
    const reach = basicReach(u, t);
    if (d <= reach + 0.01 && t >= u.atkAt) {
      basic(b, u, v);
      continue;
    }
    if (u.cc > t) continue;
    let x = u.x,
      y = u.y,
      close = near(u, e)[0],
      k = u.job;
    if (u.enemy) steerEnemy(b, u, v, close, reach);
    else if (
      ["R0", "R2", "R3", "M1", "R1", "M3"].includes(k) &&
      gap(u, close) < (k === "R2" ? 2 : 1.65)
    )
      move(u, close, -u.v / 20);
    else if (d > reach) {
      if (k === "K0" || k === "K1" || k === "K2" || k[0] === "H") {
        let friends = live(b, false).filter(/* 筛选其他单位。参数：z。返回：是否匹配。 */ (z) => u !== z),
          z =
            k === "H1" || k === "H3"
              ? by(friends, ratio)[0]
              : crowd(u, friends, 2.4);
        if (z && gap(u, z) > 2.2) v = z;
      }
      if ((k === "S0" || k === "S1") && d > 3.1 && u.y > 6)
        v = { x: u.x > 4.5 ? 8.35 : 0.65, y: v.y };
      move(u, v, Math.min(u.v / 20, d - reach + 0.01));
    }
    u.moving = Math.abs(u.x - x) + Math.abs(u.y - y) > 0.002;
    if (u.moving) walkEffects(b, u, Math.hypot(u.x - x, u.y - y));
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
    !b.units.some(/* 检查存活敌人。参数：u。返回：是否匹配。 */ (u) => u.enemy && alive(u)) &&
    !b.warnings.some(/* 检查指定增援预警。参数：w。返回：是否匹配。 */ (w) => w.code === "E15")
  ) {
    if (b.wave === b.waves.length) b.result = "win";
    else if (!b.empty) b.empty = t;
  }
  if (
    !b.result &&
    (battleTimedOut(b) ||
      (!live(b, false).length && !b.units.some(/* 检查等待复活的单位。参数：u。返回：是否匹配。 */ (u) => u.revive > t)))
  )
    b.result = "fail";
  if (!b.result && t === b.limit && hasOvertime(b))
    b.moments.push({ kind: "overtime", t, wave: b.wave });
  return b.result;
}
