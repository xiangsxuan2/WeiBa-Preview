// 启动游戏界面，处理输入、存档、页面切换和声画表现。由 tools/build.py 自动生成，请勿直接修改。
'use strict';
(()=>{
const styleArtwork = {
  "assets/wide.webp": "#valley, .sceneBanner, .promopic, .vista, .sheet.lodgeSheet, .campHead",
  "assets/brush.webp": ".paint, .arc, .light, .regionChoice, .jobTab, .settingsMore, .soundMaster, .battleChoice, #game .settingsFolio header .arc",
  "assets/bellDice.svg": ".bellOdds i",
  "art/score.webp": ".bossGifts",
  "art/paper.webp": "#game .sheet.catalog, .pathDock, .postcard, .cardPaper, .sheet.stageJournal, .sheet.roadPoster, .volumeTrack, .paperSwitch, .paperSwitch, .settingCard, .lodgePaper",
  "art/talents.webp": ".talentArt",
  "art/meadow.webp": ".meadowStart",
  "art/trail-head.webp": ".pathHeading",
  "art/shield.webp": ".waypoint",
  "art/flag.webp": ".waypoint.chief",
  "assets/settingRays.svg": ".detailTitle, .detailTitle, .settingsDone, .settingsSubtitle",
  "art/story/job.webp": ".palPanels section, .skillNote, .skillCard, .effectPaper, .pathCards.twin, .jobTabs",
  "art/story/profile.webp": ".skillCard",
  "art/story/skill-physical.webp": ".skillCard.physical",
  "art/story/skill-magic.webp": ".skillCard.magic",
  "art/story/skill-support.webp": ".skillCard.support",
  "art/story/talent-animal.webp": ".skillCard.animalTalent",
  "art/story/talent-random.webp": ".skillCard.randomTalent",
  "assets/skillUnderline.svg": ".skillHero",
  "assets/skillLimit.svg": ".skillLimit",
  "art/story/fuse.webp": ".fusFolio .sheetbody, .confirmPair",
  "assets/passiveWash.svg": ".skillRing[data-passive]",
  "assets/talentWash.svg": ".skillRing.rarityFrame, .skillRing.animalTrait",
  "assets/settingBell.svg": ".volumeKnob",
  "assets/settingStick.svg": ".effectsRow .volumeKnob",
  "art/story/settings.webp": ".moreFolio .sheetbody",
  "art/g119.webp": ".moreFolio .sheetbody",
  "assets/inn-ui.webp": ".innTile, .reserveTag",
  "assets/inn-thumbs.webp": ".lodgeThumb i",
  "assets/camp.webp": ":is(#view, #pastView).camp, .campMeadow",
  "assets/camp-road.webp": ":is(#view, #pastView).camp"
};

// ui/base.js
// 初始化界面状态，读写本地存档，提供弹窗、提示和图鉴记录工具。
/** 查找页面元素。参数：q（选择器）。返回：首个匹配元素或null。 */
const $ = (q) => document.querySelector(q),
  game = $("#game"),
  view = $("#view"),
  layer = $("#layer"),
  key = "tail.stage3.v1";
// 旧存档和撤销快照只含早期的图鉴分类。
function albumProgress(saved) {
  return { jobs: [], monsters: [], talents: [], items: [], formations: [], buffs: [], debuffs: [], ...saved };
}
const fastBattleSpeed = 1.5;
const battleSpeeds = [1, fastBattleSpeed, 0.75];
// 旧版选择过 2 倍的存档沿用加速档。
const savedBattleSpeed = (speed) => battleSpeeds.includes(speed) ? speed : speed > 1 ? fastBattleSpeed : 1;
/** 创建空白进度，可沿用指定的设备设置。 */
function freshSave(settings = {}) {
  const data = {
    lodge: 0,
    records: {},
    progress: {},
    found: albumProgress(),
    volume: true,
    speed: savedBattleSpeed(settings.speed),
    cameraMode: 1,
    leaves: 0,
    journal: [],
    dex: {},
    best: 0,
    g: null,
    until: 0,
  };
  for (const k of [
    "volume", "mutedMusic", "mutedFx", "musicLevel", "fxLevel",
    "cameraMode", "reduced", "shake", "night",
  ])
    if (k in settings) data[k] = settings[k];
  return data;
}
// 旧版把一名备战伙伴单独存放。一起迁移撤销快照和冒险足迹，沿用原编号和成长记录。
function migrateBench(data) {
  for (const run of [data.g, data.g?.undo?.run, ...data.journal]) {
    if (run?.innGuest === undefined) continue;
    const p = run.innGuest;
    if (p && !unit(run, p.id)) {
      p.on = false;
      run.team.push(p);
    }
    delete run.innGuest;
  }
}
let db = freshSave(),
  storage = true;
try {
  const raw = localStorage.getItem(key);
  if (raw) {
    const saved = JSON.parse(raw);
    // 旧版更多页的两个开关已移除，不再随存档保存。
    delete saved.fast;
    delete saved.noad;
    db = { ...db, ...saved, found: albumProgress(saved.found) };
  } else {
    const prior = JSON.parse(localStorage.getItem("tail.a1.5") || "null");
    if (prior) {
      for (let k of ["volume", "speed", "leaves", "dex", "journal"])
        if (k in prior) db[k] = prior[k];
      db.records[1] = Math.min(5, prior.best || 0);
    }
  }
} catch {
  storage = false;
}
migrateBench(db);
db.speed = savedBattleSpeed(db.speed);
for (let a of Object.values(db.dex)) {
  a.paths ??= [];
  a.skills ??= [];
}
let g = db.g,
  b = null,
  raf = 0,
  mode = "cover",
  pause = false,
  touch = null,
  alarm,
  anim = 0,
  gate = 0,
  ctx,
  clock = 0,
  runId = 0,
  optGuide = false,
  actions = [],
  keep = 0,
  bagPick = null;
/** 转义页面文本。参数：v（原值）。返回：安全字符串。 */
const esc = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
let replaying = false,
  trialMap = 1,
  trialStage = 1;
/** 只覆盖本游戏的存档。写入失败时保留原有数据。 */
function writeSave(data) {
  try {
    localStorage.setItem(key, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}
/** 单关和末战复盘使用临时队伍，不覆盖正式旅程。 */
function save() {
  if (!g?.singleStage && !g?.reportOnly) db.g = g;
  const saved = writeSave(db);
  if (!saved && storage) note("此浏览器无法存档，请保持页面开启");
  storage = saved;
}
/** 展示短提示并按内容播放音效。参数：msg（消息）。返回：无。 */
function note(msg) {
  if (/不足|无法|请输入|不能|至少|已满/.test(msg)) sound("error");
  let o = $("#toast");
  o.textContent = msg;
  o.className = "on";
  clearTimeout(alarm);
  alarm = setTimeout(/* 清除提示样式。参数：无。返回：空字符串。 */ () => (o.className = ""), 2250);
}
/** 按帧裁切图集。参数：k（图集键）、i（帧下标）、h（高度）、other（附加属性）。返回：HTML 字符串。 */
function draw(k, i, h = "1em", other = "") {
  let a = ATLAS[k][i],
    [x, y, X, Y] = a.bounds,
    w = X - x,
    H = Y - y;
  let clip = a.frame
    .map(/* 计算百分比坐标。参数：[a, b]。返回：百分比字符串。 */ ([a, b]) => `${(100 * a) / 1536}% ${(100 * b) / 1024}%`)
    .join(",");
  return `<span aria-hidden="true" class="art ${other}" style="height:${h};aspect-ratio:${w}/${H}"><i style="width:${153600 / w}%;height:${102400 / H}%;left:${(-x * 100) / w}%;top:${(-y * 100) / H}%;background-image:url(assets/${k}.webp);clip-path:polygon(${clip})"></i></span>`;
}
/** 选择普通或首领图标。参数：n（图标编号）、h（高度）。返回：HTML 字符串。 */
const icon = (n, h) => draw(n > 7 ? "boss" : "icons", n > 7 ? n - 3 : n, h),
  /** 生成伙伴头像。参数：p（伙伴）、h（高度）。返回：HTML 字符串。 */
  hero = (p, h) => art(portrait(p), h, esc(p.name || SPEC[p.s]), "avatar"),
  /** 显示金币。参数：n（数量）。返回：HTML 字符串。 */
  gold = (n) => `${icon(0, "1.22em")} ${n}`,
  /** 显示叶子。参数：n（数量）。返回：HTML 字符串。 */
  leaf = (n) => `${icon(4, "1.3em")} ${n}`;
/** 按品质着色伙伴名。参数：p（伙伴）。返回：HTML 字符串。 */
const sn = (p) => `<b class="q${p.q}">${esc(p.name)}</b>`;
/** 注册交互动作。参数：fn（回调）。返回：动作下标。 */
function cb(fn) {
  return actions.push(fn) - 1;
}
/** 生成可绑定动作的按钮。参数：html（内容）、fn（点击回调）、cls（样式类）、label（无障碍标签）、ext（附加属性）。返回：HTML 字符串。 */
const btn = (html, fn, cls = "paint", label = "", ext = "") =>
  `<button class="${cls}" ${label ? 'aria-label="' + esc(label) + '"' : ""} ${fn ? 'data-do="' + cb(fn) + '"' : "disabled"} ${ext}>${html}</button>`;
/** 生成浅色按钮。参数：h（内容）、f（点击回调）、l（标签）。返回：HTML 字符串。 */
const lite = (h, f, l) => btn(h, f, "light", l),
  /** 生成弧形按钮。参数：h（内容）、f（点击回调）、l（标签）。返回：HTML 字符串。 */
  arc = (h, f, l) => btn(h, f, "arc", l),
  /** 横排组合内容。参数：...x（内容片段）。返回：HTML 字符串。 */
  line = (...x) => '<div class="row">' + x.join("") + "</div>",
  /** 纵排包装内容。参数：x（内容）。返回：HTML 字符串。 */
  stack = (x) => '<div class="stack">' + x + "</div>";
const inputSvg = {
  atlas: "M2 5L9 3L15 6L22 4V19L15 21L9 18L2 20ZM9 3V18M15 6V21",
  grid: "M3 3H10V10H3ZM14 3H21V10H14ZM3 14H10V21H3ZM14 14H21V21H14Z",
  book: "M12 6Q8 3 2 5V19Q8 17 12 20Q16 17 22 19V5Q16 3 12 6V20",
  bars: "M3 20V12H7V20ZM10 20V4H14V20ZM17 20V8H21V20Z",
  locate: "M19 12A7 7 0 1 1 5 12A7 7 0 1 1 19 12ZM12 2V5M12 19V22M2 12H5M19 12H22M11 12H13",
  crown: "M4 16L2 6L8 10L12 3L16 10L22 6L20 16ZM5 20H19",
  chevron: "M9 5L16 12L9 19",
  flag: "M5 22V3M5 4Q9 1 13 4T22 4L19 9L22 14Q18 17 13 14T5 14",
  heart: "M12 21 3.7 13C-2 6 7 0 12 6C17 0 26 6 20.3 13Z",
  sword: "M8 14 17 4 22 2 20 8 10 16M10 14 3 21M4 12 12 20",
  shield: "M12 2Q16 5 21 5V10Q21 18 12 22Q3 18 3 10V5Q8 5 12 2ZM12 7V16",
  gem: "M2 9 7 3H17L22 9 12 21ZM2 9H22M8 9 12 3 16 9 12 21Z",
  aim: "M21 12A9 9 0 1 1 12 3M15 12A3 3 0 1 1 12 9M12 12 21 3M17 3V7H21",
  back: "M10 4L2 12L10 20 M3 12H22",
  forward: "M3 12H21M14 5L21 12L14 19",
  merge: "M5 21V18Q5 15 8 13L12 10M19 21V18Q19 15 16 13L12 10V3M6 9L12 3L18 9",
  exchange: "M3 8H21L16 3 M21 16H3L8 21",
  close: "M6 6L18 18 M18 6L6 18",
  undo: "M10 4L3 10L10 16 M4 10H14A6 6 0 0 1 14 22",
  menu: "M4 6H20M4 12H17M4 18H20",
  home: "M3 11L12 3L21 11M5 10V21H10V14H14V21H19V10",
  pause: "M8 5V19 M16 5V19",
  pen: "M5 14L16 3L21 8L10 19L3 21Z M13 6L18 11",
  check: "M3 12L9 19L21 5",
  lock: "M5 10H19V21H5ZM8 10V7A4 4 0 0 1 16 7V10M12 14V17",
  sound: "M3 9H7L13 4V20L7 15H3ZM17 9Q20 12 17 15M20 6Q25 12 20 18",
};
/** 读取矢量图标。参数：id（图标键）。返回：HTML 字符串。 */
function svg(id) {
  return `<svg class="svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="${id === "pause" ? 4 : 2.6}" aria-hidden="true"><path d="${inputSvg[id] ?? statusPaths[id]}"/></svg>`;
}
/** 关闭弹层。参数：无。返回：无。 */
function close() {
  if (layer.innerHTML) sound("close");
  Transition.panel("");
  view.inert = false;
  actions.length = keep;
}
/** 显示带返回操作的弹层。参数：title（标题）、content（内容）、back（返回回调）、cls（样式类）、cue（音效）。返回：无。 */
function modal(title, content, back = close, cls = "", cue = "") {
  sound(
    cue
      ? cue
      : cls === "upgradeSheet"
        ? "job"
        : title.includes("悬赏")
          ? "poster"
          : title.includes("图鉴")
            ? "leaf"
            : "tab",
  );
  view.inert = true;
  Transition.panel(`<div class="veil"><section role="dialog" aria-modal="true" aria-label="${esc(title)}" class="sheet ${cls}"><header><h2>${title}</h2>${back ? arc(svg("back"), back, "返回上一级") : ""}</header><div class="sheetbody">${content}</div></section></div>`, cue);
}
/** 请求玩家确认。参数：t（标题）、desc（说明）、action（确认文案）、fn（确认回调）、back（返回回调）。返回：无。 */
const ask = (t, desc, action, fn, back = close) =>
  modal(
    t,
    `<div class="desc">${desc}</div>` +
      line(lite("取消", back), btn(action, fn)),
    back,
  );
/** 生成顶部货币栏。参数：无。返回：HTML 字符串。 */
function topGold() {
  return `<span class="coin">${gold(g.gold)}</span>`;
}
/** 登记已发现条目。参数：group（分类）、id（编号）。返回：无。 */
function found(group, id) {
  if (!db.found[group].includes(id)) db.found[group].push(id);
}
// 在战斗步结束后记录双方真正出现的状态。跳帧、倍速和图标轮播不影响收集。
function discoverBattle(state) {
  if (replaying) return;
  for (const form of [state.formation, state.enemyFormation])
    if (form) found("formations", form.id);
  for (const unit of state.units)
    for (const key of activeSigns(state, unit))
      found(negativeSigns.has(key) ? "debuffs" : "buffs", key);
}
/** 记录伙伴及其解锁内容。参数：p（伙伴）。返回：无。 */
function discover(p) {
  found("jobs", p.base);
  found("talents", p.tal);
  if (p.path) {
    found("jobs", p.path);
    for (let i = 2; i <= tier(p); i++) found("jobs", p.path + "-" + i);
  }
  let a = db.dex[p.s] || { q: -1, paths: [], skills: [], first: g.stage };
  a.q = Math.max(p.q, a.q);
  a.paths ??= [];
  a.skills ??= [];
  a.map ??= g.map;
  if (p.path && !a.paths.includes(p.path)) a.paths.push(p.path);
  skillList(p).forEach(/* 登记新技能。参数：k。返回：无。 */ (k) => {
    if (!a.skills.includes(k.id)) a.skills.push(k.id);
  });
  db.dex[p.s] = a;
}
/** 同步队伍和道具到图鉴。参数：无。返回：无。 */
function memorize() {
  if (g && !g.singleStage) {
    g.team.forEach(discover);
    g.items.forEach(/* 登记道具。参数：id。返回：无。 */ (id) => found("items", id));
  }
}


// ui/fx.js
// 540 × 960 的手绘边饰和 DOM 裁切共用进度，不把整页读回画布。
const TailFX = (() => {
  const W = 540,
    H = 960,
    PI = Math.PI,
    TAU = PI * 2,
    { sin, cos, abs, min, max } = Math;
  /** 限制动画进度。参数：u（进度）。返回：零到一之间的值。 */
  const cl = (u) => min(1, max(0, u)),
    /** 平滑过渡。参数：u（进度）。返回：缓入缓出值。 */
    ease = (u) => ((u = cl(u)), u * u * (3 - 2 * u)),
    /** 计算三次缓出。参数：u（进度）。返回：缓出值。 */
    out = (u) => 1 - (1 - cl(u)) ** 3;
  /** 生成可重复的粒子偏移。参数：j（序号）。返回：伪随机小数。 */
  function rnd(j) {
    const z = sin(j * 436.875 + 7.4) * 4523.452;
    return z - Math.floor(z);
  }
  /** 设置渐变色标。参数：g（渐变对象）、colors（颜色列表）。返回：更新后的渐变。 */
  function grad(g, colors) {
    colors.forEach(/* 添加渐变色标。参数：[p, c]。返回：无。 */ ([p, c]) => g.addColorStop(p, c));
    return g;
  }
  function draw(c, mode, t, style, center, leaves, variant) {
    c.save();
    c.scale(c.canvas.width / W, c.canvas.height / H);
    const p = ease(t), a = sin(t * PI);
    /** 填充矩形。参数：col（颜色）、x（横坐标）、y（纵坐标）、w（宽）、h（高）。返回：无。 */
    function fill(col, x = 0, y = 0, w = W, h = H) {
      c.fillStyle = col;
      c.fillRect(x, y, w, h);
    }
    /** 在指定透明度下绘制。参数：v（透明度）、fn（绘制回调）。返回：无。 */
    function alpha(v, fn) {
      c.save();
      c.globalAlpha = cl(v);
      fn();
      c.restore();
    }
    /** 绘制线段。参数：x（起点横坐标）、y（起点纵坐标）、u（终点横坐标）、v（终点纵坐标）、col（颜色）、l（线宽）。返回：无。 */
    function line(x, y, u, v, col, l = 2) {
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(u, v);
      c.lineWidth = l;
      c.strokeStyle = col;
      c.stroke();
    }
    /** 绘制光晕。参数：x（横坐标）、y（纵坐标）、r（半径）、col（颜色）、v（透明度）。返回：无。 */
    function glow(x, y, r, col = "#fff7b5", v = 0.6) {
      if (r <= 0 || v <= 0) return;
      const g = grad(c.createRadialGradient(x, y, 0, x, y, r), [
        [0, col],
        [0.25, col + "b5"],
        [1, col + "00"],
      ]);
      alpha(v, /* 填充光晕。参数：无。返回：无。 */ () => fill(g, x - r, y - r, 2 * r, 2 * r));
    }
    /** 绘制闪光。参数：x（横坐标）、y（纵坐标）、r（半径）、v（透明度）、col（颜色）。返回：无。 */
    function sparkle(x, y, r, v = 1, col = "#fffacc") {
      if (v < 0.01 || r < 0.6) return;
      glow(x, y, r * 2.4, "#ffce58", 0.38 * v);
      alpha(v, /* 绘制闪光形状。参数：无。返回：无。 */ () => {
        c.fillStyle = col;
        c.beginPath();
        c.moveTo(x, y - r * 1.38);
        c.quadraticCurveTo(x + r * 0.116, y + r * -0.112, x + r, y);
        c.quadraticCurveTo(x + r * 0.128, y + r * 0.16, x, y + r * 1.38);
        c.quadraticCurveTo(x - r * 0.12, y + r * 0.11, x - r, y);
        c.quadraticCurveTo(x - r * 0.11, y - r * 0.126, x, y - r * 1.38);
        c.fill();
      });
    }
    /** 绘制漂浮粒子。参数：n（数量）、col（颜色）、y0（起始纵坐标）、height（高度）、weight（权重）。返回：无。 */
    function floaters(n, col = "#fffdcf", y0 = 0, height = H, weight = 1) {
      for (let j = 0; j < n; j++) {
        let q = cl(t * 1.55 - rnd(j + 4) * 0.55),
          sz = 2 + rnd(j * 3) * 9;
        sparkle(
          rnd(j) * W + sin(10 * j + q * 5) * 13,
          y0 + height * rnd(j + 561) + (1 - q) * 95,
          sz * sin(PI * q),
          sin(PI * q) * weight,
          col,
        );
      }
    }
    /** 绘制圆环。参数：x（横坐标）、y（纵坐标）、r（半径）、l（线宽）、col（颜色）、v（透明度）。返回：无。 */
    function ring(x, y, r, l, col, v) {
      if (r <= 1 || v <= 0) return;
      alpha(v, /* 描边圆环。参数：无。返回：无。 */ () => {
        c.strokeStyle = col;
        c.lineWidth = l;
        c.beginPath();
        c.arc(x, y, r, 0, TAU);
        c.stroke();
      });
    }
    /** 绘制爪印。参数：x（横坐标）、y（纵坐标）、s（缩放）、r（旋转角）、col（颜色）。返回：无。 */
    function paw(x, y, s, r, col) {
      c.save();
      c.translate(x, y);
      c.scale(s, s);
      c.rotate(r);
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(-16, 13);
      c.bezierCurveTo(-19, 7, -5, -6, 0, -6);
      c.bezierCurveTo(6, -6, 20, 8, 16, 13);
      c.bezierCurveTo(14, 20, 5, 14, 0, 15);
      c.bezierCurveTo(-6, 14, -14, 20, -16, 13);
      c.fill();
      for (let j = 0; j < 4; j++) {
        let l = j - 1.5;
        c.beginPath();
        c.ellipse(l * 12, abs(l) * 10 - 20, 4.85, 7.2, l * 0.34, 0, TAU);
        c.fill();
      }
      c.restore();
    }
    /** 绘制转场装饰。参数：x（横坐标）、y（纵坐标）、d（装饰参数）、rot（旋转角）、sz（尺寸）、v（透明度）。返回：无。 */
    function deco(x, y, d, rot, sz, v) {
      if (!leaves || v < 0.02) return;
      const w = leaves.width / 2,
        h = leaves.height / 2;
      c.save();
      c.translate(x, y);
      c.rotate(rot);
      c.globalAlpha = cl(v);
      c.drawImage(
        leaves,
        (d % 2) * w,
        Math.floor(d / 2) * h,
        w,
        h,
        -sz / 2,
        -sz / 2,
        sz,
        sz,
      );
      c.restore();
    }
    // 遮罩和画笔使用同一条边界。CSS 坐标按宽高分别归一化，适配不同手机比例。
    const point = ([x, y]) => `${100 * x / W}% ${100 * y / H}%`;
    function clip(points) {
      style.clipPath = "polygon(" + points.map(point).join(",") + ")";
    }
    function stroke(points, color, width) {
      c.beginPath();
      for (const [x, y] of points) c.lineTo(x, y);
      c.strokeStyle = color;
      c.lineWidth = width;
      c.stroke();
    }
    function trim(points, color) {
      stroke(points, "#48261746", 21);
      stroke(points, "#834623", 13);
      stroke(points, color, 10);
      stroke(points, "#fff7cd", 3);
    }
    // 金属扣的内外两圈、珐琅底和爪印。
    function seal(x, y, radius, ink) {
      c.save();
      c.translate(x, y);
      c.rotate(.26 * (t - .5));
      c.fillStyle = ink;
      c.beginPath();
      c.arc(0, 0, radius, 0, TAU);
      c.fill();
      ring(0, 0, radius, 9, "#70361f", 1);
      ring(0, 0, radius, 5, "#f6ba50", 1);
      ring(0, 0, radius - 5, 1.8, "#fff5b2", 1);
      paw(0, radius * .09, radius / 37, -.1, "#ffdf88");
      sparkle(-radius * .72, -radius * .72, 10 * a);
      c.restore();
    }
    if (style) style.opacity = "1";
    if (variant) {
      drawTransitionVariant(c, mode, variant, t, center, style, {
        W, H, cl, ease, out, rnd, fill, grad, alpha, line, glow, sparkle, floaters,
        ring, paw, seal, clip, stroke, trim, deco: leaves?.naturalWidth ? deco : null,
      });
    } else switch (mode) {
      case "breeze":
      case "meadow": {
        // 沿一条有弧度的风带分层掠过。前景大叶片略迟于远处的金粉。
        const up = mode === "meadow";
        const span = up ? W : H, distance = up ? H : W;
        const edge = (z) => (distance + 300) * (.38 * t + .62 * p) - 150
          + 48 * sin(z / span * 5.2 - 1.5 * t) + 64 * (z / span - .5);
        const pos = (z, offset) => up ? [z, H - edge(z) - offset] : [edge(z) + offset, z];
        const wave = (offset) => Array.from({ length: 29 }, (_, i) => pos(span * i / 28, offset));
        clip([up ? [0, H] : [0, 0], ...wave(0), up ? [W, H] : [0, H]]);
        stroke(wave(0), "#ffe49648", 66);
        stroke(wave(0), "#fff1b98c", 21);
        stroke(wave(0), "#fffbd7", 4);
        stroke(wave(-24), "#fffde5ae", 2);
        for (let j = 0; j < 32; j++) {
          const z = span * ((j + .5) / 32) + 28 * sin(4 * t + j);
          const [x, y] = pos(z, (rnd(j + 17) - .5) * 158 + 26 * sin(t * 6 + j));
          if (j % 3 === 1 || !leaves.naturalWidth) {
            sparkle(x, y, a * (5 + rnd(j) * 10));
          } else {
            const size = 37 + 92 * rnd(j + 91) ** 2;
            deco(x, y, j % 7 === 0 ? 3 : j % 2 * 2, 4.4 * t + j, size, min(1, a * 2));
          }
        }
        break;
      }
      case "trail": {
        const y = H + 88 - p * (H + 176);
        style.clipPath = `inset(${100 * y / H}% 0 0)`;
        fill(grad(c.createLinearGradient(0, y - 55, 0, y + 18), [
          [0, "#66321d00"], [.7, "#77341482"], [1, "#fff0cb00"],
        ]), 0, y - 55, W, 73);
        const path = [[0, y], [W, y]];
        stroke(path, "#80512c", 39);
        stroke(path, "#f7d388", 35);
        stroke(path, "#fff0bf", 27);
        c.setLineDash([9, 8]);
        stroke(path, "#bd7934", 2);
        c.setLineDash([]);
        seal(W / 2, y, 37, "#206b57");
        for (let i = 0; i < 7; i++) {
          const x = 270 + 93 * sin(i + .2), yy = H - 100 - i * 122;
          const u = cl((yy - y - 35) / 325);
          if (u > 0 && u < 1) alpha(sin(PI * u), () => {
            paw(x, yy, 1.05, .52 * cos(i), "#fff4c7");
            paw(x, yy, .85, .52 * cos(i), "#915425");
          });
        }
        break;
      }
      case "chime":
      case "compass":
      case "gift": {
        const [x, y] = center;
        const compass = mode === "compass";
        const edge = Math.hypot(max(x, W - x), max(y, H - y));
        const r = (edge + 66) * (.22 * t + .78 * p);
        const gold = mode === "gift" ? "#ffc06a" : "#ffde81";
        style.clipPath = `ellipse(${100 * r / W}% ${100 * r / H}% at ${point(center)})`;
        ring(x, y, r, 52, gold, .26 * a);
        ring(x, y, r, 19, compass ? "#185746" : "#e09335", a);
        ring(x, y, r, 10, gold, a);
        ring(x, y, r, 4, "#ffffdf", a);
        ring(x, y, r * .83, 2.5, "#fff7be", .95 * a);
        const count = compass ? 64 : 24;
        for (let i = 0; i < count; i++) {
          const theta = TAU * i / count + .34 * t;
          const dx = cos(theta), dy = sin(theta);
          if (compass) {
            const tip = r - (i % 8 ? 20 : 43);
            line(x + (r - 8) * dx, y + (r - 8) * dy, x + tip * dx, y + tip * dy,
              "#ffebb6", i % 8 ? 2 : 5);
          } else {
            const d = r * (.77 + .33 * rnd(i));
            sparkle(x + d * dx, y + d * dy, (5 + 13 * rnd(68 + i)) * a);
          }
        }
        if (mode === "gift") floaters(26);
        break;
      }
      case "page": {
        const curl = sin(PI * p);
        const edge = (u) => W * (1 - p) + curl * (62 - 124 * u - 26 * sin(PI * u));
        const fold = (offset) => Array.from({ length: 21 }, (_, i) =>
          [edge(i / 20) + offset * (.45 + .55 * i / 20) * curl, H * i / 20]);
        clip([[W, 0], ...fold(0), [W, H]]);
        stroke(fold(0), "#51281338", 68 * curl + .1);
        stroke(fold(0), "#51281354", 30 * curl + .1);
        if (curl < .01) break;
        const x = edge(.5);
        const paper = grad(c.createLinearGradient(x - 103 * curl, 480, x, 480 + 13 * curl * curl), [
          [0, "#b47332"], [.2, "#ffe3a7"], [.58, "#fff9df"], [.88, "#fce6b6"], [1, "#ca8b47"],
        ]);
        c.beginPath();
        for (const [x, y] of [...fold(-135), ...fold(2).reverse()]) c.lineTo(x, y);
        c.closePath();
        c.fillStyle = paper;
        c.fill();
        c.strokeStyle = "#864d27";
        c.lineWidth = 1.6;
        c.stroke();
        stroke(fold(-121), "#c49451", 2 * curl);
        paw(x - 41 * curl, 480, 1.13 * curl, -.18, "#bf814a9c");
        break;
      }
      case "doors": {
        const half = (W / 2 + 40) * p;
        style.clipPath = `inset(0 ${50 - half * 100 / W}%)`;
        for (const sign of [-1, 1]) {
          const x = 270 + sign * half;
          const edge = [[x, 0], [x, H]];
          stroke(edge, "#63361f", 34);
          stroke(edge, "#b86932", 27);
          stroke(edge, "#ffbd62", 13);
          stroke(edge, "#fff5c4", 6);
          seal(x, 480, 21, "#8d482b");
          glow(x, 460, 215, "#fff1a2", a * .56);
        }
        floaters(20);
        break;
      }
      case "charge":
      case "reel": {
        const fight = mode === "charge", sign = fight ? 1 : -1;
        const phase = fight ? .55 * t + .45 * (.5 + 4 * (t - .5) ** 3) : p;
        const x = W / 2 + sign * (phase - .5) * (W + 620);
        const edge = [[x + 165 * sign, 0], [x - 165 * sign, H]];
        const start = fight ? 0 : W;
        clip([[start, 0], ...edge, [start, H]]);
        const ink = fight ? "#a23925" : "#155967";
        const width = fight ? 144 : 90;
        // 斜切的旗面在中央略停，徽章保持正圆。
        stroke(edge, "#49241555", width + 45);
        stroke(edge, "#6f351e", width + 9);
        stroke(edge, "#ffd379", width + 5);
        stroke(edge, ink, width - 5);
        for (const offset of [-1, 1]) {
          const at = (n) => edge.map(([x, y]) => [x + n * offset, y]);
          stroke(at(width / 2 - 7), "#ffd589", 3);
          c.setLineDash([7, 5]);
          stroke(at(width / 2 - 14), "#ffecb99c", 1.6);
          c.setLineDash([]);
          stroke(at(width / 2 + 27), "#fff3bba6", 3);
        }
        if (fight) {
          seal(x, 480, 68, "#17604f");
          for (const s of [-1, 1]) {
            const y = 480 + s * 110;
            sparkle(x - s * 38, y, 19 * a);
          }
        } else {
          for (const offset of [-11, 11]) {
            c.fillStyle = "#ffde8b";
            c.beginPath();
            c.moveTo(x + offset - 11, 480);
            c.lineTo(x + offset + 8, 463);
            c.lineTo(x + offset + 8, 497);
            c.fill();
          }
        }
        for (let j = 0; j < 16; j++) {
          const y = rnd(j + 3) * H;
          const xx = x - sign * ((y - 480) * 330 / H + 100 + 180 * rnd(j));
          line(xx, y, xx + sign * 85 * a, y - 6, "#fff3bfbb", 1.4 + 3 * rnd(j + 14));
        }
        break;
      }

      case "awning": {
        const y = -80 + (H + 166) * p;
        style.clipPath = `inset(0 0 ${(1 - y / H) * 100}% 0)`;
        c.save();
        c.translate(0, y);
        fill(
          grad(c.createLinearGradient(0, 21, 0, 61), [
            [0, "#531e1088"],
            [1, "#5f2d1700"],
          ]),
          0,
          21,
          W,
          41,
        );
        for (let i = 0; i < 8; i++) {
          let x = i * 67.5;
          c.fillStyle = grad(
            c.createLinearGradient(x, 0, x + 67.5, 0),
            i % 2
              ? [
                  [0, "#d0984b"],
                  [0.24, "#ffe2a4"],
                  [0.72, "#fff2c6"],
                  [1, "#e8b974"],
                ]
              : [
                  [0, "#9d3021"],
                  [0.4, "#ed774c"],
                  [0.7, "#ef7e52"],
                  [1, "#b34928"],
                ],
          );
          c.beginPath();
          c.moveTo(x, -50);
          c.lineTo(x + 68, -50);
          c.lineTo(x + 68, 9);
          c.bezierCurveTo(x + 67, 55, x + 1, 55, x, 9);
          c.closePath();
          c.fill();
          c.strokeStyle = "#a85f32";
          c.lineWidth = 1.2;
          c.stroke();
        }
        trim([[0, -48], [W, -48]], "#eaa450");
        c.setLineDash([6, 5]);
        line(0, -26, W, -26, "#fff4ce", 2);
        c.setLineDash([]);
        seal(270, 0, 33, "#97321d");
        c.restore();
        break;
      }
      case "sunrise": {
        style.opacity = String(ease(t * 1.56));
        c.save();
        c.translate(W / 2, 102);
        c.rotate(t * .22);
        c.fillStyle = "#ffe8a7";
        c.globalAlpha = a * .28;
        for (let i = 0; i < 16; i++) {
          c.rotate(TAU / 16);
          c.beginPath();
          c.moveTo(0, 0);
          c.lineTo(615, -33);
          c.lineTo(615, 33);
          c.fill();
        }
        c.restore();
        floaters(17, "#fff7ad", 0, 343);
        break;
      }
      case "dusk":
        style.opacity = String(p);
        alpha(.44 * a, () => fill("#4c3656"));
        for (let j = 0; j < 14; j++) {
          const x = rnd(j + 4) * W + sin(t * 3 + j) * 23;
          const y = rnd(j + 87) * H + t * 109 - 50;
          glow(x, y, 28, "#ffbf74", a * .55);
          sparkle(x, y, (3 + 6 * rnd(j)) * a);
        }
        break;
      case "prize":
        style.opacity = String(ease(t * 1.75));
        glow(270, 845, 240, "#ffe6a2", a * .48);
        floaters(16, "#fff6b1", 642, 240);
        break;
      case "focus":
        style.opacity = String(p);
        glow(395, 355, 153, "#ffebae", a * .37);
        break;
      case "fireworks": {
        const colors = [
          "#ffe36b",
          "#94fff1",
          "#ff8ab8",
          "#ffad4c",
          "#e0aaff",
          "#f7ffff",
        ];
        // 首领胜利时两侧各发射两轮纸花。
        for (let i = 0; i < 96; i++) {
          let side = i % 2 === 0 ? 1 : -1,
            u = cl((t - (i % 4 < 2 ? 0 : 0.37) - rnd(i + 8) * 0.06) * 1.85);
          if (!u || u >= 1) continue;
          let x =
              (side > 0 ? 0 : W) +
              side * (90 + rnd(i) * 290) * u +
              14 * sin(i + u * 13),
            y = 771 - (1150 + rnd(i + 2) * 1130) * u + 2280 * u * u;
          c.save();
          c.translate(x, y);
          c.rotate(i + u * 10);
          c.globalAlpha = cl(5 * sin(PI * u));
          fill(colors[i % 6], -4, -9, 3 + 6 * abs(cos(i + 8 * u)), 16);
          c.restore();
        }
        for (let j = 0; j < 5; j++) {
          let u = (t - [0.18, 0.34, 0.47, 0.6, 0.71][j]) * 3.6;
          if (u >= 1 || u < -0.42) continue;
          let x = [270, 185, 353, 252, 270][j],
            y = [222, 315, 215, 301, 143][j],
            r = [201, 128, 122, 177, 152][j];
          if (u < 0) {
            glow(x, y - u * 1260, 25, "#ffd268", 1);
            continue;
          }
          glow(x, y, 143 * (1 - u), colors[j], 0.82 * (1 - u));
          c.save();
          c.translate(x, y);
          c.lineCap = "round";
          for (let i = 0; i < 42; i++) {
            const theta = (i * TAU) / 42 + j,
              R = r * (0.55 + 0.45 * rnd(9 + i + j * 4)),
              dx = R * cos(theta),
              dy = R * sin(theta);
            let tail = Math.max(0, u - 0.105);
            c.globalAlpha = cl((1 - u) * 1.8);
            c.beginPath();
            c.moveTo(dx * out(tail), dy * out(tail) + 64 * tail * tail);
            c.lineTo(dx * out(u), dy * out(u) + 64 * u * u);
            c.lineWidth = 4.3 * (1 - u) + 0.7;
            c.strokeStyle = colors[(i % 3 ? j : j + 1) % 6];
            c.stroke();
            if (i % 3 === 0)
              fill("#fffbd3", dx * out(u), dy * out(u) + 64 * u * u, 4, 4);
          }
          c.restore();
        }
        break;
      }

      case "victory": {
        glow(W / 2, 176, 592, "#ffdf86", 0.75 * sin(PI * cl(t * 1.62)));
        floaters(22, "#fffcd5", 14, 365);
        for (let i = 0; i < 34; i++) {
          let g = rnd(i),
            u = cl(t * 1.35 - 0.35 * rnd(i * 4)),
            d = i % 2 ? 1 : -1;
          let x =
              (d === 1 ? 0 : W) + d * (g * 340 + 30) * u + 13 * sin(i + u * 6),
            y =
              H * (0.25 + 0.55 * rnd(i + 22)) -
              (502 + 794 * rnd(i + 46)) * u +
              917 * u * u;
          c.save();
          c.translate(x, y);
          c.rotate(i * 3 + u * 7.85);
          c.globalAlpha = cl(2.4 * sin(PI * u));
          fill(
            ["#ffbe21", "#fc7448", "#23ac8d", "#ffd763", "#fff6af"][i % 5],
            -4,
            -8,
            1 + 7 * abs(sin(9 * u + i)),
            12 + rnd(i + 2) * 8,
          );
          c.restore();
        }
        break;
      }
    }
    c.restore();
  }
  return {
    reveal: (c, style, mode, t, center, leaves, variant = 0) => draw(c, mode, t, style, center, leaves, variant),
    celebrate: (c, mode, t, variant = 0) => draw(c, mode, t, null, null, null, variant),
  };
})();


// ui/transitionArt.js
// 每组的第一套保留在 fx.js。另两套用不同轮廓和运动路径，返回时共用反向进度。
// 画布边缘直接取自裁切多边形，避免手机比例变化时镶边和画面错位。
function drawTransitionVariant(c, mode, variant, t, center, style, art) {
  const { W, H, cl, ease, out, rnd, fill, grad, alpha, line, glow, sparkle, floaters,
    ring, paw, seal, clip, stroke, trim, deco } = art;
  const { sin, cos, PI, max, min } = Math;
  const tau = 2 * PI, p = ease(t), a = sin(PI * t);
  const gold = "#ffcf62", pine = "#196352", cream = "#fff4c7", rust = "#b44026";
  c.lineJoin = "round";
  c.lineCap = "round";
  const sample = (n, fn) => Array.from({ length: n + 1 }, (_, i) => fn(i / n, i));
  const polar = (x, y, r, angle) => [x + r * cos(angle), y + r * sin(angle)];
  const radius = (x, y) => Math.hypot(max(x, W - x), max(y, H - y));
  function solid(points, color) {
    c.beginPath();
    for (const [x, y] of points) c.lineTo(x, y);
    c.closePath();
    c.fillStyle = color;
    c.fill();
  }
  function stitched(path, ink, width = 26) {
    stroke(path, "#46251857", width + 13);
    stroke(path, "#743c21", width + 6);
    stroke(path, gold, width + 3);
    stroke(path, ink, width - 5);
    c.setLineDash([7, 7]);
    stroke(path, cream, 2);
    c.setLineDash([]);
  }
  function flower(x, y, size, angle) {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.fillStyle = "#fffae4";
    for (let i = 0; i < 5; i++) {
      c.rotate(tau / 5);
      c.beginPath();
      c.ellipse(0, size * .54, size * .33, size * .58, 0, 0, tau);
      c.fill();
    }
    c.fillStyle = "#ffb326";
    c.beginPath();
    c.arc(0, 0, size * .39, 0, tau);
    c.fill();
    c.restore();
  }
  function garland(path) {
    stroke(path, "#51301554", 24);
    stroke(path, "#428048", 17);
    stroke(path, "#bedd62", 9);
    path.forEach(([x, y], i) => {
      if (i % 4 === 1 || !deco) flower(x, y, (11 + 8 * rnd(i)) * a, i + 4 * t);
      else deco(x, y, i % 3 ? 0 : 2, i * 2.74 + t * 3.3, 42 + rnd(i) * 37, min(1, 2 * a));
    });
  }
  // 两侧展开的布幕、山径、对开书页都以中轴作镜像，裁切点始终从上到下排列。
  function part(offset, paint) {
    const edge = sign => sample(32, u => [W / 2 + sign * max(0, offset(u)), H * u]);
    const left = edge(-1), right = edge(1);
    clip([...left, ...right.slice().reverse()]);
    paint(left, -1);
    paint(right, 1);
  }
  // 起伏的边缘从上或从下扫过全屏。
  function sweep(height, bottom = false) {
    const path = sample(36, u => [W * u, height(u)]);
    const base = bottom ? H : 0;
    clip([[0, base], ...path, [W, base]]);
    return path;
  }

  switch (mode) {
    case "breeze": {
      if (variant === 1) {
        // 垂藤从树冠落下，花朵随藤蔓摆动。
        const y = -162 + 1284 * p;
        const edge = sweep(u => y + 90 * sin(PI * u) + 27 * sin(4 * PI * u + t * 3));
        garland(edge);
        for (let i = 2; i < 36; i += 5) {
          const [x, top] = edge[i];
          const length = 45 + rnd(i) * 43, dx = 19 * sin(i + t * 6);
          stroke([[x, top], [x + .4 * dx, top + length * .67], [x + dx, top + length]], "#517538", 3);
          flower(x + dx, top + length, 14 * a, t * 3);
        }
      } else {
        // 旋开的花冠，外围有一圈先行的金粉。
        const edge = sample(48, u => polar(270, 470, p * (688 + 86 * cos(u * tau * 6)), u * tau + 1.15 * t));
        clip(edge);
        garland(edge);
        edge.forEach(([x, y], i) => {
          if (i % 3 === 0) sparkle(x + 30 * sin(i), y + 34 * cos(i), 12 * a);
        });
      }
      break;
    }
    case "meadow": {
      if (variant === 1) {
        // 三重草坡，近景小草比远景走得快。
        const bank = sample(40, u => [W + 146 - (W + 292) * p + 85 * sin(u * 11 - t * 3), H * u]);
        clip([[W, 0], ...bank, [W, H]]);
        stroke(bank, "#e2fa96ac", 61);
        stroke(bank, "#80b448", 30);
        garland(bank);
      } else {
        // 小径从脚下延伸到地平线。
        part(u => (W / 2 + 80) * p + (u - .5) * 283 * a, path => garland(path));
        for (let i = 0; i < 6; i++) {
          const u = cl(t * 1.8 - i * .16);
          alpha(sin(PI * u), () => paw(270 + (i % 2 ? 29 : -29), 854 - i * 133,
            1.18 - .09 * i, i % 2 ? .18 : -.18, cream));
        }
      }
      break;
    }
    case "trail": {
      if (variant === 1) {
        // 左右木轴摊开路线，虚线随爪印逐段延伸。
        part(() => 319 * p, path => {
          stroke(path, "#65381f", 31);
          stroke(path, "#bd7942", 26);
          stroke(path, "#f0c887", 14);
          stroke(path, "#fff4cc", 4);
          for (const index of [4, 28]) seal(...path[index], 19, pine);
        });
        const route = sample(26, u => [270 + 91 * sin(u * 10 + .6), 852 - u * 730]);
        alpha(a, () => {
          c.setLineDash([8, 10]);
          stroke(route.slice(0, 2 + Math.floor(t * 26)), "#864628", 4);
          c.setLineDash([]);
          for (let i = 0; i < t * 26; i += 5) {
            paw(...route[i], .9, .64 * cos(i / 2.6), cream);
            paw(...route[i], .74, .64 * cos(i / 2.6), pine);
          }
        });
      } else {
        // 手风琴式折叠地图，邻近的折面相互错开。
        const zig = sample(6, (u, i) => [u * W, -95 + p * (H + 190) + (i % 2 ? 74 : -74) * a]);
        clip([[0, 0], ...zig, [W, 0]]);
        stitched(zig, "#eac885", 38);
        for (let i = 1; i < 6; i++) {
          const [x, y] = zig[i];
          alpha(.36 * a, () => {
            fill(grad(c.createLinearGradient(x - 26, 0, x + 26, 0), [
              [0, "#51352200"], [.48, "#643619a6"], [.5, "#fff6ce"], [1, "#fff6ce00"],
            ]), x - 26, 0, 52, max(0, y - 15));
          });
          if (i % 2) seal(x, y, 24, pine);
        }
      }
      break;
    }
    case "compass":
    case "chime": {
      const [x, y] = center, r = (radius(x, y) + 36) * (.25 * t + .75 * p);
      if (mode === "compass" && variant === 1) {
        const edge = sample(16, (u, i) => polar(x, y, r * (i % 2 ? 1 : i % 4 ? 1.36 : 1.67), tau * u + .5 * (p - 1)));
        clip(edge);
        trim(edge, "#93d2ac");
        for (let i = 0; i < 16; i += 2) {
          const [xx, yy] = edge[i];
          line(xx, yy, x + .72 * (xx - x), y + .72 * (yy - y), pine, 4);
          sparkle(xx, yy, 14 * a);
        }
      } else if (mode === "compass") {
        const octagon = sample(8, u => polar(x, y, r * 1.09, tau * u - PI * .375 * p));
        clip(octagon);
        stitched(octagon, pine, 22);
        alpha(a, () => {
          const angle = -PI * 1.15 + p * PI;
          for (const sign of [-1, 1]) {
            const tip = polar(x, y, min(109, r * .76) * sign, angle);
            solid([polar(x, y, 13, angle + PI / 2), tip, polar(x, y, 13, angle - PI / 2)],
              sign > 0 ? rust : cream);
          }
          seal(x, y, 18, pine);
        });
      } else if (variant === 1) {
        // 铃口的波纹与中心同源，按下的位置就是第一圈圆心。
        const wave = sample(72, u => polar(x, y, r * (1.075 + .063 * sin(12 * u * tau - 6 * t)), u * tau));
        clip(wave);
        trim(wave, gold);
        ring(x, y, .71 * r, 4, cream, a);
        wave.forEach(([xx, yy], i) => { if (i % 6 === 2) sparkle(xx, yy, a * 15); });
      } else {
        const band = sign => sample(32, u => [
          W * u, y + sign * p * (max(y, H - y) + 55) + a * 36 * sin(u * tau * 1.5 - 7 * t),
        ]);
        const upper = band(-1), lower = band(1);
        clip([...upper, ...lower.slice().reverse()]);
        for (const path of [upper, lower]) {
          trim(path, gold);
          path.forEach(([xx, yy], i) => {
            if (i % 4 === 0) sparkle(xx, yy, a * 16);
          });
        }
        ring(x, y, r * .52, 5, cream, a);
      }
      break;
    }
    case "gift": {
      if (variant === 1) {
        const star = sample(10, (u, i) => polar(270, 465, p * (i % 2 ? 630 : 1100), u * tau + p * 1.4));
        clip(star);
        stroke(star, "#d87ed799", 48);
        trim(star, gold);
        floaters(29, "#fff7d1");
      } else {
        // 礼盒丝带从交点向四角解开。
        const w = 314 * p, h = 533 * p;
        const l = 270 - w, r = 270 + w, top = 480 - h, bottom = 480 + h;
        clip([[l, 0], [r, 0], [r, top], [W, top], [W, bottom], [r, bottom],
          [r, H], [l, H], [l, bottom], [0, bottom], [0, top], [l, top]]);
        for (const x of [l, r]) for (const y of [top, bottom]) {
          stitched([[x, y < 480 ? 0 : H], [x, y], [x < 270 ? 0 : W, y]], "#b13760");
          sparkle(x, y, a * 25);
        }
        alpha(a, () => seal(270, 480, 44, "#8d3963"));
      }
      break;
    }
    case "page": {
      if (variant === 1) {
        // 从右下角翻起，斜边压着一条带金扣的书签。
        const d = W + H + 140 - p * (W + H + 280);
        const path = [[d, 0], [d - H, H]];
        clip([[W, 0], ...path, [W, H]]);
        stroke(path, "#58290757", 117 * a + 1);
        stroke(path, "#a96b37", 93 * a + 1);
        stroke(path, "#f9d297", 88 * a + 1);
        stroke(path, "#fff2ce", 68 * a + 1);
        stroke(path, "#e5ac68", 2);
        const x = d * W / (W + H), y = d - x;
        solid([[x - 14, y], [x + 14, y], [x + 14, y + 94], [x, y + 78], [x - 14, y + 94]], rust);
        seal(x, y, 22, pine);
      } else {
        part(u => 361 * p - 48 * a * sin(PI * u), (path, sign) => {
          stroke(path, "#55260255", 60);
          stroke(path, "#a76733", 35);
          stroke(path, "#fff1c2", 30);
          stroke(path.map(([x, y]) => [x + sign * 9, y]), "#d19d56", 3);
          paw(...path[16], .56, sign * .24, "#ae6932");
        });
      }
      break;
    }
    case "doors": {
      if (variant === 1) {
        const y = H + 145 - p * (H + 240);
        const arch = sweep(u => y - 102 * sin(PI * u), true);
        stroke(arch, "#5e3925", 50);
        stroke(arch, "#99522f", 43);
        trim(arch, gold);
        for (let i = 2; i < 36; i += 4) {
          const [x, yy] = arch[i];
          line(x, yy - 19, x, yy + 17, "#683821", 4);
          sparkle(x, yy + 19, 11 * a);
        }
        seal(...arch[18], 32, "#9f4733");
      } else {
        // 钥匙孔的圆顶与下方梯形在细颈相接。
        const r = 764 * p, cx = 270, cy = 403;
        const edge = sample(42, u => polar(cx, cy, r, PI * (.65 + u * 1.7)));
        const path = [[cx - r * .93, cy + r * 2.15], ...edge, [cx + r * .93, cy + r * 2.15]];
        clip(path);
        stroke([...path, path[0]], "#47231d9c", 36);
        trim([...path, path[0]], "#fec155");
        for (const pt of [edge[0], edge[21], edge[42]]) sparkle(...pt, 21 * a);
      }
      break;
    }
    case "charge": {
      if (variant === 1) {
        const y = H + 259 - p * (H + 412);
        const path = [[0, y], [270, y - 164], [W, y]];
        clip([[0, H], ...path, [W, H]]);
        stitched(path, "#9f251f", 93);
        stroke(path.map(([x, yy]) => [x, yy + 82]), gold, 7);
        seal(270, y - 128, 53, pine);
        for (let i = 0; i < 15; i++) {
          const x = W * rnd(i + 55);
          const yy = y + 20 + 170 * rnd(i);
          line(x, yy, x, yy + a * 136, "#ffedb9b0", 3 + 3 * rnd(i));
        }
      } else {
        // 两把短剑交错格挡，刃口与两条打开的战旗同步。
        const edge = sign => [0, H].map(y => [270 + (480 - y) * .41 + sign * 545 * p, y]);
        const left = edge(-1), right = edge(1);
        clip([...left, ...right.slice().reverse()]);
        for (const points of [left, right]) stitched(points, rust, 39);
        for (const sign of [-1, 1]) {
          c.save();
          c.translate(270 + sign * 445 * (.5 - p), 480);
          c.rotate(sign * (.54 + .53 * p));
          c.globalAlpha = min(1, a * 2);
          const blade = [[-12, 63], [-11, -82], [0, -120], [11, -82], [12, 63]];
          solid(blade, "#faffff");
          solid([[0, -117], [11, -82], [12, 63], [0, 63]], "#a6c7d1");
          stroke(blade, "#64341f", 4);
          line(0, 60, 0, 107, "#623121", 16);
          line(-29, 64, 29, 64, "#7d401c", 17);
          line(-29, 64, 29, 64, gold, 10);
          c.restore();
        }
        sparkle(270, 480, 39 * a ** 8);
      }
      break;
    }
    case "reel": {
      if (variant === 1) {
        const y = H + 80 - (H + 160) * p;
        sweep(() => y, true);
        fill("#133c46", 0, y - 47, W, 94);
        for (const yy of [y - 37, y + 37]) {
          c.setLineDash([12, 8]);
          c.lineDashOffset = 80 * t;
          line(0, yy, W, yy, cream, 4);
          c.setLineDash([]);
        }
        for (let i = -1; i < 8; i++) {
          const x = i * 96 - (p * 288 % 96);
          fill("#33716d", x, y - 24, 89, 48);
          paw(x + 44, y + 4, .85, -PI / 2, gold);
        }
      } else {
        const r = 591 * p;
        style.clipPath = `ellipse(${r / 5.4}% ${r / 9.6}% at 50% 50%)`;
        ring(270, 480, r, 33, pine, 1);
        for (let i = 0; i < 48; i++) {
          const angle = i * tau / 48 - PI * p;
          line(...polar(270, 480, r, angle), ...polar(270, 480, r + (i % 4 ? 5 : 12), angle), cream, 3);
        }
        const angle = -tau * t;
        const arc = sample(36, u => polar(270, 480, 75, angle - 4.6 * u));
        alpha(a, () => {
          stroke(arc, "#16515c", 17);
          stroke(arc, gold, 10);
          const tip = angle - 4.6;
          solid([polar(270, 480, 49, tip), polar(270, 480, 102, tip), polar(270, 480, 84, tip - .5)], gold);
        });
      }
      break;
    }
    case "awning": {
      if (variant === 1) {
        part(u => 370 * p + 92 * a * sin(PI * u), (path, sign) => {
          stroke(path, "#873b21", 89);
          for (let i = 0; i < 8; i++) {
            c.lineCap = "butt";
            stroke(path.slice(i * 4, i * 4 + 5), i % 2 ? "#ffe5ae" : "#d55336", 84);
          }
          const hem = path.map(([x, y]) => [x - sign * 36, y]);
          trim(hem, gold);
          seal(...path[16], 32, pine);
        });
      } else {
        const edge = [];
        for (let i = 0; i < 6; i++) {
          const x = i * 90, v = ease(1.33 * t - i * .066), y = -94 + (H + 188) * v;
          const flag = [[x, y - 36], [x + 45, y], [x + 90, y - 36]];
          edge.push(...flag);
          solid([[x, y - 136], [x + 90, y - 136], ...flag.slice().reverse()], i % 2 ? pine : rust);
          trim(flag, gold);
          paw(x + 45, y - 50, .85, 0, cream);
          sparkle(x + 45, y + 9, 11 * a);
        }
        clip([[0, 0], ...edge, [W, 0]]);
      }
      break;
    }
    case "sunrise":
    case "dusk": {
      const day = mode === "sunrise";
      if (variant === 1) {
        const y = day ? H + 148 - p * (H + 296) : -145 + p * (H + 290);
        const x = day ? 270 : 140 + 260 * p;
        const clouds = sweep(u => y + (day ? 1 : -1) * (27 * cos(10 * PI * u) - 44 * sin(PI * u)), day);
        stroke(clouds, day ? "#fff6c4aa" : "#3b365686", 65);
        stroke(clouds, day ? "#ffcc61" : "#a9acd8", 9);
        glow(x, y, 154, day ? "#ffcb5a" : "#c2b9ff", a);
        if (day) {
          for (let i = 0; i < 20; i++) {
            const ang = tau * i / 20 + t * .6;
            line(...polar(x, y, 51, ang), ...polar(x, y, 77 + i % 2 * 21, ang), cream, 6);
          }
          seal(x, y, 43, "#c87522");
        } else {
          c.beginPath();
          c.arc(x, y, 42, .35 * PI, 1.65 * PI);
          c.quadraticCurveTo(x - 44, y, x + 19, y + 37);
          c.fillStyle = cream;
          c.fill();
          floaters(12);
        }
      } else if (day) {
        const wreath = sample(64, u => polar(270, 183, (p ** .78) * (902 + 49 * cos(u * 8 * tau)), u * tau));
        clip(wreath);
        stroke(wreath, "#ffd96b96", 35);
        stroke(wreath, cream, 6);
        wreath.forEach(([x, y], i) => {
          if (i % 2 === 0) sparkle(x, y, (i % 4 ? 9 : 18) * a);
        });
      } else {
        // 暮色水面和缓缓升起的灯火。
        style.opacity = String(ease(t * 1.29));
        alpha(.38 * a, () => fill("#243e68"));
        for (let i = 0; i < 10; i++) {
          const x = W * rnd(i + 9), y = H * rnd(i + 21) - t * 180 + 95;
          glow(x, y, 63, "#ffcc80", a * .9);
          alpha(a, () => {
            fill(gold, x - 7, y - 10, 14, 19);
            fill(cream, x - 4, y - 6, 8, 14);
            for (let j = 0; j < 3; j++) {
              const w = (13 + j * 11) * a;
              line(x - w, y + 16 + j * 8, x + w, y + 16 + j * 8, "#ffeead94", 2);
            }
          });
        }
      }
      break;
    }
    case "prize": {
      if (variant === 1) {
        // 三排窗格从中间亮起，保持连线和角色位置不变。
        const right = [];
        for (let i = 0; i < 3; i++) {
          const x = -30 + (W + 60) * ease(1.3 * t - (i === 1 ? 0 : .3));
          const edge = [[x, i * 320], [x, (i + 1) * 320]];
          right.push(...edge);
          stroke(edge, "#ffcf7380", 50);
          stroke(edge, cream, 5);
          for (let j = 0; j < 5; j++) sparkle(x, i * 320 + j * 67 + 26, 15 * a);
        }
        clip([[0, 0], ...right, [0, H]]);
      } else {
        const y = -175 + (H + 260) * p;
        const envelope = [[0, y], [270, y + 122], [W, y]];
        clip([[0, 0], ...envelope, [W, 0]]);
        stitched(envelope, "#fee4ab", 39);
        seal(270, y + 122, 35, rust);
        floaters(16, cream, 525, 382);
      }
      break;
    }
    case "focus": {
      if (variant === 1) {
        const r = 777 * (.35 * out(t) + .65 * p);
        style.clipPath = `ellipse(${r / 5.4}% ${r / 9.6}% at 72% 36%)`;
        ring(389, 346, r, 31, "#fff0ac", .56 * a);
        ring(389, 346, r * .8, 4, gold, a);
        sparkle(389, 346, a * 24);
      } else {
        const w = 455 * p, d = 154 * a;
        const path = [[389 - w, 0], [389 + w, 0], [389 + w + d, H], [389 - w - d, H]];
        clip(path);
        stroke([path[0], path[3]], "#fff2ae94", 28);
        stroke([path[1], path[2]], "#fff2ae94", 28);
        floaters(14);
      }
      break;
    }
    case "fireworks":
    case "victory": {
      const boss = mode === "fireworks";
      if (variant === 1) {
        // 首领战放三簇彗星，普通胜利只在两侧喷出金星。
        const origins = boss ? [[136, 280], [398, 330], [270, 188]] : [[0, 415], [W, 415]];
        origins.forEach(([x, y], n) => {
          const u = cl((t - (boss ? n * .225 : .05)) / (boss ? .54 : .86));
          if (u === 0 || u === 1) return;
          const ink = [gold, "#9affee", "#ffc2dc"][n];
          for (let j = 0; j < 19; j++) {
            const angle = boss ? tau * j / 19 : -PI * (.14 + n * .52 + rnd(j) * .33);
            const reach = (boss ? 238 : 530) * (.57 + .43 * rnd(j + 4));
            const at = v => [
              x + reach * cos(angle) * out(v),
              y + reach * sin(angle) * out(v) + (boss ? 177 : 409) * v * v,
            ];
            const tip = at(u);
            alpha(.62 * sin(PI * u), () => line(...at(max(0, u - .075)), ...tip, ink, 3));
            sparkle(...tip, 12 * sin(PI * u), 1, ink);
          }
        });
      } else if (boss) {
        // 两圈彩色花火沿螺线错开，在战报两侧散开。
        for (let j = 0; j < 76; j++) {
          const u = cl(t * 1.65 - j * .0085);
          if (!u || u === 1) continue;
          const angle = u * 2.8 + j * .37 + PI * (j % 2);
          const [x, y] = polar(270, 212 + 389 * u * u, (175 + rnd(j) * 168) * out(u), angle);
          if (j % 4 === 0) flower(x, y, 13 * sin(PI * u), angle * 2);
          else sparkle(x, y, 12 * sin(PI * u), 1, j % 2 ? "#affff0" : "#ffc6ea");
        }
      } else {
        for (let i = 0; i < 32; i++) {
          const u = cl(t * 1.54 - rnd(i + 8) * .54);
          const x = (i % 2 ? W - 49 : 49) + 51 * sin(6 * u + i);
          const y = 916 - u * (628 + rnd(i) * 328);
          if (i % 3) sparkle(x, y, 14 * sin(PI * u));
          else alpha(.85 * sin(PI * u), () => paw(x, y, .65, .33 * sin(i + t * 4), gold));
        }
      }
      break;
    }
  }
}


// ui/route.js
// 同一张插画上的重绘不翻页。摇铃演出、回放和选关各自有独立的画面标识。
const pages = {
  cover: "vCover", home: "vHub", map: "vMap", path: "vPath",
  inn: "vBell", roll: "vResult", camp: "vCamp", book: "vBook",
  shop: "vShop", event: "vEvent", battle: "vBattle",
  win: "report", fail: "vLoss", end: "vEnd",
};
const Flow = (() => {
  function route(from, to) {
    const cut = (type, ms, sound = "", back = false) => ({ type, ms, sound, back });
    if (!from || from === to) return cut("still", 0);
    if (to === "vReplay" || from === "vReplay")
      return to === "vReplay" ? cut("reel", 395, "rewind") : cut("reel", 260, "back", true);
    if (to === "vBattle") return cut("charge", 540, "march");
    if (to === "report") return cut("sunrise", 390);
    if (to === "vLoss") return cut("dusk", 460);
    if (to === "vSpecial") return cut("gift", 435, "special");
    if (to === "vIntro") return cut("focus", from === "vBell" ? 170 : 255);
    if (to === "vWink") return cut("chime", 340, "latches");
    if (to === "vResult") return cut("prize", 320);
    if (to === "vEnd") return cut("page", 440, "book");
    if (to === "vCover") return cut("breeze", 360, "breeze", true);
    if (to === "vBook") return cut("page", 370, "book");
    if (from === "vBook") return cut("page", 270, "close", true);
    if (to === "vBell") return cut("chime", 360, "string");
    if (from === "vBell") return cut("chime", 265, "back", true);
    if (to === "vShop") return cut("awning", 350, "coins");
    if (from === "vShop") return cut("awning", 260, "cloth", true);
    if (to === "vEvent") return cut("doors", 405, "portal");
    if (from === "vEvent") return cut("doors", 290, "meadow", true);
    if (from === "vPath" && to === "vMap") return cut("compass", 385, "walk");
    if (from === "vMap" && to === "vPath") return cut("compass", 275, "back", true);
    if (to === "vCamp") return cut("meadow", 330, "meadow");
    if (from === "vCamp") return cut("meadow", 255, "back", true);
    if (to === "vMap" || to === "vPath") return cut("trail", 390, "walk");
    if (from === "vPath" || from === "vMap") return cut("trail", 295, "back", true);
    if (from === "vCover") return cut("breeze", 510, "breeze");
    if (to === "vHub") return cut("breeze", 365, "home", true);
    return cut("focus", 235, "tab");
  }
  return { route };
})();


// ui/media.js
// 加载声音和画面资源，协调页面绘制、音乐、导航和转场。
// 兼容旧版静音开关。两个滑杆的默认位置对应原有混音增益。
const audioLevel = (music) => music
  ? db.musicLevel ?? (db.mutedMusic ? 0 : 70)
  : db.fxLevel ?? (db.mutedFx ? 0 : 80);
const musicGain = (meta) => meta.gain * 0.83 * audioLevel(true) / 70;

// 出发音效和摇铃演出各用独立的一组候选，换轮时避开上一条。
const departureTracks = SOUNDS.map((s) => s.id).filter((id) => id.startsWith("walk"));
const departurePicker = (rand) => shuffledPicker(departureTracks, rand);
function shuffledPicker(items, rand = Math.random) {
  let remaining = new Set();
  let previous;
  return () => {
    if (!remaining.size) remaining = new Set(items);
    const choices = [...remaining].filter((id) => items.length === 1 || id !== previous);
    previous = choices[Math.floor(rand() * choices.length)];
    remaining.delete(previous);
    return previous;
  };
}

// 从本场上阵伙伴中按人抽取。同种伙伴同场使用不同的欢呼，不消耗旅程随机数。
function victoryCheers(game, rand = Math.random) {
  const team = field(game);
  const max = Math.min(team.length, 5);
  const count = max <= 3 ? max : 3 + Math.floor(rand() * (max - 2));
  const takes = new Map();
  const draw = (pool) => pool.splice(Math.floor(rand() * pool.length), 1)[0];
  return seq(count).map(() => {
    const { s } = draw(team);
    if (!takes.has(s)) takes.set(s, [1, 2, 3, 4, 5]);
    return "cheer_" + s + "_" + draw(takes.get(s));
  });
}

// 离线包的音轨和故事书插图共用本地脚本入口，按索引读取单个文件。
async function offlineData(group, key) {
  const index = offlineMedia[group][key];
  if (!Number.isInteger(index)) throw new Error("离线包缺少素材 " + key);
  const script = document.createElement("script");
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      const fail = () => reject(new Error("无法读取离线素材 " + key));
      timer = setTimeout(fail, 20000);
      script.src = group + "/" + index + ".js";
      script.provide = resolve;
      script.onerror = fail;
      document.head.append(script);
    });
  } finally {
    clearTimeout(timer);
    script.remove();
  }
}

// Decode on demand and let one context handle concurrent cues on mobile.
const Mixer = (/* 创建音频管理器。参数：无。返回：音频接口。 */ () => {
  const nextDeparture = departurePicker();
  const table = new Map(SOUNDS.map(/* 生成音轨键值对。参数：s。返回：编号与配置组成的数组。 */ (s) => [s.id, s])),
    samples = new Map(),
    last = new Map();
  let ac,
    bus,
    musicBus,
    current,
    wanted = "cave",
    unlocked = false;
  const frequent = new Set([
    "tap",
    "tab",
    "back",
    "cancel",
    "close",
    "leaf",
    "unleaf",
    "pickup",
    "place",
    "swap",
    "undo",
    "error",
    "coin",
  ]);
  let variation = 0;
  let impactVariation = 0;
  const recent = { weapon: [], skill: [], impact: [] };
  // Bound decoded PCM memory even when the player visits all ten routes.
  const recentMusic = new Set();
  const musicPositions = new Map();
  // 提示音和高品质揭晓短暂让配乐退后，音量滑杆仍然独立可调。
  function makeRoom(id, at) {
    if (!current?.node.loop) return;
    const warning = id === "warn" || id === "boss";
    const reveal = ["rare", "epic", "legend", "dream", "special", "clear"].includes(id);
    if (!warning && !reveal) return;
    const gain = musicBus.gain;
    gain.cancelScheduledValues(at);
    gain.setTargetAtTime(warning ? .56 : .69, at, .032);
    gain.setTargetAtTime(1, at + (warning ? .32 : .62), .21);
  }
  /** 加载并缓存音频。参数：id（音轨编号）。返回：音频加载Promise。 */
  function load(id) {
    if (table.get(id)?.loop) {
      recentMusic.delete(id);
      recentMusic.add(id);
      if (recentMusic.size > 2) {
        const oldest = recentMusic.values().next().value;
        samples.delete(oldest);
        recentMusic.delete(oldest);
      }
    }
    if (!samples.has(id))
      samples.set(
        id,
        (typeof offlineMedia === "undefined"
          ? fetch("music/" + id + ".mp3", { priority: table.get(id)?.loop ? "low" : "auto" })
          : offlineData("music", id).then(data => fetch(data)))
          .then(/* 处理异步结果。参数：r。返回：响应二进制数据的 Promise。 */ (r) => {
            if (r.ok === false) throw new Error("Missing sound " + id);
            return r.arrayBuffer();
          })
          .then(/* 处理异步结果。参数：a。返回：解码后音频的 Promise。 */ (a) => ac.decodeAudioData(a))
          .catch(/* 清理加载失败的缓存并重新抛出异常。参数：err（加载异常）。返回：无。 */ (err) => {
            samples.delete(id);
            throw err;
          }),
      );
    return samples.get(id);
  }
  /** 提前加载一组音效。参数：ids（音轨编号列表）。返回：无。 */
  function preload(ids) {
    if (!ac || !unlocked || !audioLevel(false) || !db.volume) return;
    for (let id of new Set(ids)) if (table.has(id)) load(id).catch(/* 忽略加载异常。参数：无。返回：无。 */ () => {});
  }
  let chorus;
  function stopCheers() {
    if (!chorus) return;
    const t = ac.currentTime;
    chorus.output.gain.setTargetAtTime(0, t, .012);
    for (const node of chorus.nodes) node.stop(t + .06);
    chorus = null;
  }
  function adjustCheers() {
    if (!chorus) return;
    if (!db.volume || !audioLevel(false)) return stopCheers();
    chorus.output.gain.setTargetAtTime(audioLevel(false) / 80, ac.currentTime, .015);
  }
  // 用同一音频时钟排好领喊和应和，提前离开战报时一并取消。
  async function celebrate(ids) {
    stopCheers();
    if (!ids.length || !ac || !unlocked || !db.volume || !audioLevel(false) || document.hidden) return;
    const group = chorus = { output: ac.createGain(), nodes: [] };
    const buffers = await Promise.all(ids.map((id) => load(id).catch(() => null)));
    if (chorus !== group || mode !== "win" || document.hidden || !db.volume || !audioLevel(false)) return;
    group.output.gain.value = audioLevel(false) / 80;
    group.output.connect(bus);
    const start = ac.currentTime + .13;
    buffers.forEach((buffer, i) => {
      if (!buffer) return;
      const node = ac.createBufferSource(), gain = ac.createGain();
      node.buffer = buffer;
      gain.gain.value = table.get(ids[i]).gain * (i ? .85 : 1);
      node.connect(gain);
      if (ac.createStereoPanner) {
        const pan = ac.createStereoPanner();
        pan.pan.value = [0, -.45, .45, -.23, .23][i];
        gain.connect(pan);
        pan.connect(group.output);
      } else gain.connect(group.output);
      group.nodes.push(node);
      node.start(start + [0, .28, .52, .77, .99][i]);
    });
  }
  /** 异步播放音频。参数：id（音轨编号）、music（是否背景音乐）。返回：完成播放调度的Promise。 */
  async function play(id, music = false) {
    if (
      !db.volume ||
      !unlocked ||
      !ac ||
      document.hidden ||
      !audioLevel(music)
    )
      return;
    let meta = table.get(id);
    if (!meta) return;
    let time = performance.now();
    const impact = meta.impactPriority != null;
    const group = impact ? "impact" : id.startsWith("atk_") ? "weapon" : id.startsWith("fx_") ? "skill" : "";
    const gap = impact ? 42 : group === "skill" ? 56 : group ? 87 : id === "hit" ? 175 : 110;
    if (!music && time - (last.get(id) ?? -500) < gap) return;
    // Keep quick taps from stacking even when the player changes controls.
    const light = !music && frequent.has(id);
    if (light) {
      if (time - (last.get("ui") ?? -500) < 78) return;
      last.set("ui", time);
    }
    let layer = 0;
    if (group) {
      recent[group] = recent[group].filter(
        /* 筛选时间窗内的记录。参数：x。返回：是否匹配。 */
        (x) => time - x < (group === "skill" ? 65 : 75),
      );
      // 75 毫秒内最多两次冲击。为破盾、暴击和首领招式留一次重音。
      if (impact) layer = recent.impact.length;
      if (recent[group].length >= (meta.impactPriority === 4 ? 3 : 2)) return;
      recent[group].push(time);
    }
    last.set(id, time);
    // 保留 walk 的统一点击优先级和防连点间隔，只在允许播放时抽选。
    if (id === "walk") {
      id = nextDeparture();
      meta = table.get(id);
    }
    try {
      const buffer = await load(id);
      if (
        document.hidden ||
        !db.volume ||
        !audioLevel(music) ||
        (music && (wanted !== id || current?.id === id)) ||
        (!music &&
          (performance.now() - time > (impact ? 120 : light ? 150 : group ? 200 : 520) ||
            (light && time !== last.get("ui")) ||
            ((group || id === "hit") && mode !== "battle")))
      )
        return;
      let node = ac.createBufferSource(),
        gain = ac.createGain(),
        at = ac.currentTime;
      node.buffer = buffer;
      if ((impact || group === "weapon") && node.playbackRate)
        node.playbackRate.value = [1, .96, 1.035, .98, 1.055][impactVariation++ % 5];
      if (light && node.playbackRate)
        node.playbackRate.value = [1, 0.988, 1.009, 0.995, 1.013][
          variation++ % 5
        ];
      node.loop = music && meta.loop;
      node.connect(gain);
      gain.connect(music ? musicBus : bus);
      if (!music) makeRoom(id, at);
      const duck =
        performance.now() - (last.get("warn") ?? -999) < 250 ? 0.55 : 1;
      // 同一时间窗内保留命中重音，削减多把武器和多段施法叠加的响度。
      const busy = group && !impact && Object.values(recent).reduce(
        (n, times) => n + times.filter(stamp => time - stamp < 75).length, 0,
      ) >= 4;
      const mix = group
        ? (db.speed > 1 ? 0.82 : 1) * duck * (layer ? .74 : 1) *
          (busy ? .72 : 1)
        : id === "hit"
          ? .58 * duck
          : 1;
      if (music) {
        const fade = node.loop ? .64 : .21;
        stop(fade);
        const offset = musicPositions.get(id) || 0;
        current = { id, gain, node, started: at, offset };
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(musicGain(meta), at + fade);
        if (!node.loop) node.onended = () => {
          if (current?.node !== node || wanted !== id) return;
          current = null;
          Mixer.music(musicFor(mode));
        };
        node.start(at, offset);
        return;
      } else gain.gain.value = meta.gain * mix * audioLevel(false) / 80;
      // 将撞点和原有武器起音稍微错开，避免同时触发的峰值相加。
      if (impact) node.start(at + .008 + layer * .012);
      else node.start();
    } catch (err) {
      samples.delete(id);
    }
  }
  /** 在指定秒数内淡出当前配乐。 */
  function stop(fade = .12) {
    if (!current) return;
    const { id, gain, node, offset, started } = current;
    current = null;
    const t = ac.currentTime;
    // 短暂切换地图、整备、旅店时记下乐句位置。胜利曲和登录引子每次从头开始。
    if (node.loop && id !== "cave")
      musicPositions.set(id, (offset + t - started) % node.buffer.duration);
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(gain.gain.value, t);
    gain.gain.linearRampToValueAtTime(0, t + fade);
    node.stop(t + fade + .03);
  }
  /** 根据静音设置切换配乐。参数：id（音轨编号）。返回：无。 */
  function music(id = wanted) {
    wanted = id;
    if (!db.volume || !audioLevel(true)) {
      if (!table.get(id)?.loop) wanted = musicFor(mode);
      return stop();
    }
    if (current?.id !== id) play(id, true);
  }
  /** 拖动时平滑调整正在播放的音乐，无需重新播放。 */
  function adjustMusic() {
    if (!current || !db.volume || !audioLevel(true)) return music();
    const gain = current.gain.gain;
    gain.cancelScheduledValues(ac.currentTime);
    gain.setTargetAtTime(musicGain(table.get(current.id)), ac.currentTime, 0.025);
  }
  /** 在用户交互后启用音频。参数：无。返回：无。 */
  function unlock(event) {
    try {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (!bus) {
        bus = ac.createDynamicsCompressor();
        bus.threshold.value = -9;
        bus.ratio.value = 4;
        if (bus.knee) bus.knee.value = 8;
        bus.attack.value = .009;
        bus.release.value = .19;
        bus.connect(ac.destination);
        musicBus = ac.createGain();
        musicBus.connect(bus);
      }
      if (ac.state !== "running") ac.resume().catch(/* 忽略播放异常。参数：无。返回：无。 */ () => {});
      if (!unlocked || !current) {
        if (!unlocked) {
          unlocked = true;
          preload([
            "tap",
            "back",
            "tab",
            "cancel",
            "close",
            "book",
            ...departureTracks,
            "string",
            "pickup",
            "place",
            "swap",
          ]);
        }
        // 第一次点击就出发时，避免下载即将切走的整首封面配乐。
        if (mode !== "cover" || !event?.target?.closest?.(".titleButton")) music();
      }
    } catch {}
  }
  for (let type of ["pointerdown", "touchend", "keydown"])
    document.addEventListener(type, unlock, { passive: true, capture: true });
  document.addEventListener("visibilitychange", /* 处理页面可见性。参数：无。返回：无。 */ () => {
    if (!ac) return;
    if (document.hidden) {
      stopCheers();
      ac.suspend().catch(/* 忽略音频异常。参数：无。返回：无。 */ () => {});
    }
    else {
      ac.resume().catch(/* 忽略音频异常。参数：无。返回：无。 */ () => {});
      music();
    }
  });
  function combat(cues) {
    // 同一帧内先处理高优先级的落点，保留模拟和回放中的原始事件顺序。
    const priority = (id) => table.get(id)?.impactPriority ?? -1;
    for (const cue of [...cues].sort((a, b) => priority(b) - priority(a))) sound(cue);
  }
  // 在铃舌触碰铃壁的那一帧触发。两个相近的基频产生拍音，高次泛音衰减更快。
  function bellTone(pitch, strength) {
    if (!unlocked || !ac?.createOscillator || !bus || !db.volume || document.hidden) return;
    const volume = strength * audioLevel(false) / 80;
    if (!volume) return;
    const at = ac.currentTime;
    for (const [ratio, level, decay] of [
      [1, .33, .31], [1.004, .164, .27], [2.034, .095, .14],
      [2.735, .061, .11], [3.88, .04, .059], [5.18, .017, .042], [.504, .06, .16],
    ]) {
      const tone = ac.createOscillator(), amp = ac.createGain();
      tone.frequency.value = pitch * ratio;
      amp.gain.setValueAtTime(0, at);
      amp.gain.linearRampToValueAtTime(level * volume, at + .003);
      amp.gain.setTargetAtTime(0, at + .003, decay);
      tone.connect(amp);
      amp.connect(bus);
      tone.start(at);
      tone.stop(at + decay * 6);
    }
  }
  // 入镜掠声与触击低音共用音效总线。静音、切后台和音量设置同样生效。
  function accent(shot, wind) {
    if (!unlocked || !ac?.createOscillator || !bus || !db.volume || document.hidden) return;
    const volume = audioLevel(false) / 80 * (shot.last ? 1.15 : shot.boss ? .92 : .66);
    if (!volume) return;
    const at = ac.currentTime, life = wind ? .24 : shot.last ? .42 : .25;
    for (const [hz, gain] of wind ? [[shot.last ? 58 : 115, .053]] : [[128, .14], [71, .18], [255, .044]]) {
      const tone = ac.createOscillator(), amp = ac.createGain();
      if (wind) tone.type = "triangle";
      tone.frequency.setValueAtTime(hz, at);
      tone.frequency.exponentialRampToValueAtTime(wind ? 276 : Math.max(27, hz * .37), at + (wind ? .19 : .13));
      amp.gain.setValueAtTime(0, at);
      amp.gain.linearRampToValueAtTime(volume * gain, at + (wind ? .12 : .004));
      amp.gain.exponentialRampToValueAtTime(.0001, at + life);
      tone.connect(amp);
      amp.connect(bus);
      tone.start(at);
      tone.stop(at + life);
    }
  }
  return { music, adjustMusic, play, unlock, preload, combat, celebrate, stopCheers, adjustCheers, bellTone, accent };
})();
// An action may close a sheet, commit a result and switch pages in one click.
// Choose just one cue. Background loops and later combat events are independent.
let clickCue = null, returning = false;
/** 播放或暂存点击音效。参数：id（音效编号）。返回：直接播放时的Promise，否则为undefined。 */
function sound(id) {
  if (!clickCue) return Mixer.play(id);
  const rank = [
    "merge",
    "promote",
    "coin",
    "undo",
    "swap",
    "error",
    "victory",
    "clear",
    "reward",
    "rare",
    "epic",
    "legend",
    "dream",
    "blank",
    "special",
    "walk",
    "book",
    "string",
  ].includes(id)
    ? 4
    : ["tap", "tab", "close", "back"].includes(id)
      ? 1
      : 2;
  if (rank > clickCue.rank) clickCue = { id, rank };
}
/** 执行交互并协调点击音效。参数：element（触发元素）、action（动作回调）。返回：无。 */
function withClickSound(element, action) {
  const label =
    element.getAttribute("aria-label") || element.textContent.trim();
  const effect = [
    [/图标|技能|天赋|主动|被动/, "magic"],
    [/职业|转职/, "job"],
    [/回放|重试/, "rewind"],
    [/查看连线|概率|记录|名册|图鉴|履历|详情|旅途留念/, "leaf"],
    [/摇铃|特殊召唤|下一次召唤|免费召唤/, "string"],
    [/商人|商店|金币|购买|道具|行囊/, "cloth"],
    [/悬赏|敌情|战报/, "poster"],
    [/伙伴|队伍|上阵|备战/, "pickup"],
    [/关|地图|驿道|前往/, "place"],
    [/改名|输入/, "leaf"],
  ].find(/* 查找匹配标签的音效。参数：[re]。返回：是否匹配。 */ ([re]) => re.test(label))?.[1];
  clickCue =
    label === "取消"
      ? { id: "cancel", rank: 3 }
      : label.startsWith("返回")
        ? { id: "back", rank: 1 }
        : effect
          ? { id: effect, rank: 1.5 }
          : { id: "tap", rank: 0 };
  returning = /^(返回|取消|合上)/.test(label);
  try {
    action();
  } finally {
    returning = false;
    const id = clickCue.id;
    clickCue = null;
    if (id) Mixer.play(id);
  }
}
// 预载、画布和页面使用同一资源地址。失败后允许下一次进入场景时重试。
const cachedImage = Artwork.get;
const artUrl = (key) => "art/" + key + ".webp";
const picture = (key) => cachedImage(artUrl(key));
/** 生成独立插图。参数：k（资源键）、h（高度）、alt（替代文字）、cls（样式类）。返回：HTML 字符串。 */
function art(k, h, alt = "", cls = "") {
  return `<img class="sprite ${cls}" src="art/${k}.webp" alt="${alt}" draggable="false" style="height:${h}">`;
}
// 天赋的「独特」和道具的「传奇」同属第三档。伙伴另有五档品质。
const talentTier = (id) => talentTiers.indexOf(TAL[id].q);
const rarityFrame = (tier) => "rarityFrame " + ["common", "rare", "legendary", "dream"][tier];

// 道具卡片已有品质边框时，插画不再重复加框。
function itemIcon(id, h, framed = true) {
  const item = ITEM[id];
  return art("g" + id, h, item.name, framed ? rarityFrame(item.q) : "");
}
// 技能与天赋共用手绘墨圈。图片中心的横、纵坐标及边长均为墨圈直径的百分比。
function inkRing(cls, h, passive, [x, y, size = 69], image) {
  return `<span class="skillRing ${cls}"${passive ? " data-passive" : ""} style="height:${h};--skill-x:${x}%;--skill-y:${y}%">
    ${image(size + "%")}
    <svg viewBox="0 0 100 100" aria-hidden="true"><use href="#skillBrush"/></svg>
  </span>`;
}
// 按 t 编号记录可见图案的居中位置和尺寸，给斜向突出的剑尖和羽翼留白。
const talentIconLayout = {
  1: [51, 50, 77], 2: [51, 50, 62], 3: [51, 50, 61], 4: [51, 49, 71], 5: [51, 48, 75], 6: [51, 48, 76],
  7: [51, 50, 78], 8: [51, 51, 62], 9: [51, 50, 57], 10: [50, 49, 67], 11: [50, 48, 74], 12: [51, 48, 74],
  13: [51, 50, 79], 14: [51, 51, 63], 15: [51, 51, 56], 16: [50, 49, 67], 17: [51, 48, 74], 18: [51, 49, 74],
  19: [51, 50, 78], 20: [50, 51, 66], 21: [50, 51, 57], 22: [50, 49, 67], 23: [51, 48, 74], 24: [51, 49, 71],
  25: [50, 50, 73], 26: [51, 51, 60], 27: [51, 50, 65], 28: [50, 50, 70], 29: [51, 48, 74], 30: [51, 49, 75],
  31: [51, 50, 78], 32: [51, 51, 62], 33: [51, 50, 58], 34: [51, 49, 74], 35: [51, 48, 74], 36: [51, 50, 68],
  37: [51, 50, 77], 38: [51, 51, 59], 39: [51, 51, 59], 40: [51, 49, 72], 41: [51, 48, 74], 42: [51, 49, 75],
  43: [51, 50, 78], 44: [51, 50, 62], 45: [51, 51, 61], 46: [50, 49, 68], 47: [51, 47, 74], 48: [51, 48, 74],
  49: [51, 50, 78], 50: [51, 50, 61], 51: [51, 51, 55], 52: [51, 49, 69], 53: [51, 48, 74], 54: [51, 48, 73],
  55: [51, 50, 78], 56: [51, 50, 60], 57: [51, 51, 60], 58: [51, 49, 69], 59: [51, 48, 74], 60: [51, 49, 75],
  61: [50, 49, 74], 62: [52, 50, 60], 63: [50, 49, 65], 64: [51, 50, 72], 65: [51, 50, 63], 66: [51, 49, 72],
  67: [51, 50, 74], 68: [51, 50, 65], 69: [51, 47, 73], 70: [51, 49, 71], 71: [51, 51, 63], 72: [51, 48, 65],
  73: [51, 50, 73], 74: [51, 51, 63], 75: [51, 49, 69], 76: [51, 50, 64], 77: [51, 50, 62], 78: [51, 48, 71],
  79: [51, 49, 70], 80: [51, 51, 60], 81: [51, 49, 73], 82: [51, 50, 69], 83: [51, 50, 60], 84: [51, 49, 70],
  85: [51, 50, 69], 86: [51, 49, 61], 87: [51, 49, 73], 88: [51, 50, 68], 89: [51, 49, 59], 90: [51, 49, 73],
  91: [51, 50, 64], 92: [51, 49, 73], 93: [51, 50, 65], 94: [51, 49, 64], 95: [53, 49, 74], 96: [51, 50, 68],
  97: [51, 49, 64], 98: [51, 50, 74], 99: [51, 49, 68], 100: [50, 51, 74], 101: [51, 51, 64], 102: [51, 49, 73],
  103: [51, 49, 65], 104: [49, 48, 82], 105: [48, 47, 82], 106: [49, 46, 73], 107: [51, 47, 82], 108: [53, 46, 79],
  109: [52, 49, 82], 110: [51, 49, 79], 111: [50, 50, 81], 112: [51, 50, 75], 113: [53, 49, 78], 114: [50, 49, 71],
  115: [52, 49, 66], 116: [51, 48, 79], 117: [52, 50, 73], 118: [52, 50, 71], 119: [49, 50, 77], 120: [51, 53, 76],
  121: [53, 52, 82], 122: [52, 52, 70], 123: [53, 53, 72],
};
function talentIcon(id, h) {
  return inkRing(rarityFrame(talentTier(id)), h, true, talentIconLayout[id],
    size => art("t" + id, size, TAL[id].name, "spellArt"));
}
function animalTalentIcon(s, h, secondary) {
  return inkRing(secondary ? "animalTrait secondary" : "animalTrait", h, true, [51, 50, 63],
    size => draw("front", s, size, "spellArt"));
}
function rarityRow(tier, icon, title, desc, extra = "") {
  return `<div class="pair ${rarityFrame(tier)}">${icon}<div><b>${title}</b><small>${desc}</small>${extra}</div></div>`;
}
// 状态来源、奇遇和摇铃结果里的短名称也沿用品质色。
const rarityLabel = (tier, text) => `<b class="rarityLabel ${rarityFrame(tier)}">${esc(text)}</b>`;
const itemLabel = (id) => rarityLabel(ITEM[id].q, ITEM[id].name);
const talentLabel = (id) => rarityLabel(talentTier(id), TAL[id].name);
const newLooks = new Set("P3 S1 S2 S3 F3 R2 R3 M3 H1 H3".split(" "));
/** 场景原画保留在一转页。整备、资料和战斗共用对应阶段的透明立绘。 */
function portrait(p) {
  if (p.path && POOL[p.s]?.includes(p.path[0])) {
    const rank = tier(p);
    if (rank === 1 && newLooks.has(p.path)) return "story/" + p.s + p.path;
    return "heroes/" + p.s + p.path + "-" + rank;
  }
  const alternate = p.base && p.base[0] === ["P", "F", "S", "W", "H", "M", "H"][p.s];
  return "p" + (p.s + (alternate ? 8 : 0));
}
/** 旧存档中已入场的敌人沿用原图。 */
function enemyPicture(m, k, variant = false) {
  if (k[0] !== "E") return k[0].toLowerCase() + m + "-" + k[1];
  if (variant) return "foes/" + m + "-" + k;
  return "e" + (Number(m) === 1 ? "" : m + "-") + Number(k.slice(1));
}
const mob = (k, h, m = g?.map || 1, variant = false) =>
  art(enemyPicture(m, k, variant), h, "", "avatar");
/** 生成背景图。参数：key（资源键）。返回：HTML 字符串。 */
const backArt = (key) =>
  `<img class="backArt" alt="" draggable="false" src="art/${key}.webp">`;
/** 结合用户和系统偏好判断动态效果。参数：无。返回：是否减少动画。 */
const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
const reduce = () => db.reduced || motionPreference.matches;
/** 生成地图环境粒子。参数：n（地图编号）。返回：HTML 字符串。 */
function air(n = g?.map || 1) {
  return `<div aria-hidden="true" class="air weather${n}">${seq(16)
    .map(
      /* 生成环境粒子。参数：i。返回：HTML 字符串。 */
      (i) =>
        `<i style="left:${(i * 31) % 102}%;--d:${5 + (i % 7)}s;animation-delay:-${(i * 2.774) % 11}s;--size:${1 + (i % 4) * 0.43}cqw"></i>`,
    )
    .join("")}</div>`;
}
let leaves = picture("leaves");
let returnToCamp = false;
/** 匹配页面配乐。参数：screen（页面标识）。返回：音轨编号。 */
function musicFor(screen) {
  if (screen === "cover") return "cave";
  if (screen === "path") return "trail" + trialMap;
  if (screen === "battle") return "map" + (b?.map || g.map);
  if (screen === "camp") return "camp";
  return db.night ? "innNight" : "inn";
}
/** 切换页面并更新画面和声音。参数：screen（页面标识）、celebrating（是否庆祝）。返回：无。 */
function paint(screen, celebrating = false) {
  cancelArtwork();
  let prev = mode;
  mode = screen || g?.phase || "home";
  if (prev === "win" && mode !== "win") Mixer.stopCheers();
  if (prev === "roll") stopLineShow();
  if (prev !== mode && ["shop", "event", "book", "inn"].includes(mode))
    returnToCamp = prev === "camp" && !awaitingFirstRoll();
  cancelAnimationFrame(raf);
  clearTimeout(gate);
  anim = 0;
  if (prev !== mode) {
    if (mode === "camp") campPage = 0;
    $("#toast").className = "";
    $("#toast").textContent = "";
  }
  const finale = celebrating && mode === "win";
  const chief = finale && isBoss(g.clear);
  const to = mode === "battle" && replaying ? "vReplay" : pages[mode];
  view.inert = false;
  actions = [];
  touch = null;
  game.classList.toggle("still", !!reduce());
  const render = {
    cover,
    home,
    map: maps,
    path: routePage,
    inn,
    roll: drawResult,
    book: album,
    camp,
    shop,
    event: eventPage,
    battle: arena,
    win: summary,
    fail: summary,
    end: ending,
  };
  if (mode === "battle" && !replaying) {
    g.battle ??= battle(g);
    b = g.battle;
  }
  let mounted;
  const html = render[mode](fn => { mounted = fn; });
  keep = actions.length;
  save();
  presentMarkup(html, (install, waited) => {
    Transition.scene(to, finale ? (chief ? "fireworks" : "victory") : "", waited);
    view.className = mode;
    install(view);
    mounted?.();
    if (mode === "cover") mountCover();
    if (mode === "home") mountInn();
    if (mode === "inn") BellStage.rest();
    if (mode === "roll") mountLineShow();
    if (mode === "path") bindRoad();
    if (mode === "map") bindPostcardSwipe($(".postcard"), flipPostcard);
    Mixer.music(finale ? (chief ? "bossWin" : "victory") : musicFor(mode));
    if (mode === "inn") Mixer.preload(["summon", "special", "latches", "pop"]);
    if (mode === "battle") startArena();
    if (prev !== mode || mode === "map" || mode === "cover") warmNextScene();
    if (mode === "home" && !storage) note("当前浏览器无法存档，请保持本页开启");
  }, mode);
  // 与整备页共用一次素材加载，兼顾召唤结束和从旅店提前整备两条路径。
  if (mode === "camp" && g.last?.slotAdded) showCampExpansion();
}
/** 导航到指定页面。参数：where（目标页）。返回：无。 */
function visit(where) {
  g.phase = where;
  paint();
}
/** 按旅程状态返回上页。参数：无。返回：无。 */
function previousPage() {
  if (
    returnToCamp &&
    g &&
    !g.farewell &&
    ["shop", "event", "book", "inn"].includes(mode)
  ) {
    if (mode === "shop" && flags(g, 93))
      return chooseSpecies(2, /* 确认物种并清除撤销。参数：ss。返回：无。 */ (ss) => {
        g.undo = null;
        g.room = ss;
        visit("camp");
      });
    return visit("camp");
  }
  hub();
}
/** 处理返回旅店及未完成选择。参数：无。返回：无。 */
function hub() {
  if (g?.singleStage) return leaveChallenge();
  if (g?.farewell)
    return g.special
      ? modal(
          "特殊召唤",
          "<p>离开后将跳过本次特殊召唤。</p>" +
            btn("结束旅程", /* 完成旅程。参数：无。返回：无。 */ () => settle(true)),
        )
      : settle(true);
  if (mode === "shop" && flags(g, 93))
    return chooseSpecies(2, /* 确认物种并清除撤销。参数：ss。返回：无。 */ (ss) => {
      g.undo = null;
      g.room = ss;
      visit("home");
    });
  if (g && !["win", "fail", "battle", "end"].includes(g.phase))
    g.phase = "home";
  paint("home");
}
/** 生成定位按钮。参数：html（内容）、fn（点击回调）、label（标签）、x（横坐标）、y（纵坐标）、w（宽）、h（高）、cls（样式类）、extra（附加属性）。返回：HTML 字符串。 */
function positioned(html, fn, label, x, y, w, h, cls = "", extra = "") {
  return btn(
    html,
    fn,
    "spot " + cls,
    label,
    `style="left:${x}%;top:${y}%;width:${w}%;height:${h}%" ${extra}`,
  );
}
/** 生成返回按钮。参数：fn（返回回调）。返回：HTML 字符串。 */
function dismiss(fn = hub) {
  return btn("‹", fn, "goBack", "返回");
}


// ui/transitions.js
// 每种动效独立洗牌。往返算一次抽取，单程归途也会轮换，刷新页面后重新抽。
function transitionPicker(random = Math.random) {
  const decks = new Map(), outbound = new Map();
  return (type, from, to, back = false) => {
    const previous = outbound.get(type);
    if (back && previous && previous.from === to && previous.to === from) {
      outbound.delete(type);
      return previous.variant;
    }
    if (!decks.has(type)) decks.set(type, shuffledPicker([0, 1, 2], random));
    const variant = decks.get(type)();
    if (from && to && !back) outbound.set(type, { from, to, variant });
    return variant;
  };
}
const nextTransition = transitionPicker();

// 画面和弹层各自只保留一个离场副本。逻辑、动作表和存档仍同步切换，不等待动效。
const Transition = (() => {
  const canvas = $("#transition");
  const context = canvas.getContext("2d");
  const motion = new Set();
  let current, sceneFrame, past, oldPanel;
  const centers = new Map();
  const soft = "cubic-bezier(.2,.74,.28,1)";
  const spring = "cubic-bezier(.18,.86,.28,1.15)";

  function play(node, frames, duration, easing = soft, delay = 0) {
    if (!node?.animate || reduce()) return;
    const animation = node.animate(frames, { duration, easing, delay, fill: "backwards" });
    if (!animation) return;
    motion.add(animation);
    animation.onfinish = animation.oncancel = () => motion.delete(animation);
    return animation;
  }

  // 保留实际的画布、滚动位置和立绘。离场层排在活动节点之后，不参与导航或点击。
  function archive(host, name) {
    const box = document.createElement("div");
    box.className = name;
    box.inert = true;
    box.setAttribute("aria-hidden", "true");
    host.append(box);
    return box;
  }
  function transfer(from, to) {
    while (from.firstChild) {
      if (to.moveBefore) to.moveBefore(from.firstChild, null);
      else to.append(from.firstChild);
    }
  }
  function finishPage() {
    past?.remove();
    past = null;
    view.style.clipPath = "";
    view.style.opacity = "";
  }
  function stopScene() {
    cancelAnimationFrame(sceneFrame);
    finishPage();
    canvas.style.opacity = "";
    context?.clearRect(0, 0, canvas.width, canvas.height);
  }
  function stopPanel() {
    oldPanel?.remove();
    oldPanel = null;
  }
  function stop() {
    stopScene();
    stopPanel();
    for (const item of motion) item.cancel();
    motion.clear();
  }

  // 从点中的地图或铃铛位置展开。返回地图时沿原锚点收拢。
  function anchor(f) {
    const middle = [270, 427];
    if (f.back) return centers.get(f.type) || middle;
    const source = f.type === "compass" ? view.querySelector(".regionChoice")
      : f.type === "chime" ? view.querySelector(".bellTarget") : null;
    if (!source) {
      centers.delete(f.type);
      return middle;
    }
    const r = source.getBoundingClientRect(), area = view.getBoundingClientRect();
    if (!area.width || !area.height) return middle;
    const x = (r.left + r.width / 2 - area.left) * 540 / area.width;
    const y = (r.top + r.height / 2 - area.top) * 960 / area.height;
    const center = [x, y];
    centers.set(f.type, center);
    return center;
  }
  function accent(type) {
    const lift = { translate: ["0 18px", "0 0"], opacity: [0, 1] };
    if (type === "prize") play(view.querySelector(".peekBanner"), lift, 265, spring, 55);
    if (type === "sunrise" || type === "dusk") {
      play(view.querySelector(".ledger"), lift, 245, soft, 120);
      if (type === "sunrise")
        play(view.querySelector(".scoreHeading"), { scale: [1.25, .96, 1], opacity: [0, 1, 1] }, 255, soft, 90);
    }
  }

  function scene(to, celebration = "", skipReveal = false) {
    const from = current;
    current = to;
    const lodge = from === to && to === "vHub" ? view.querySelector(".innPainting")?.dataset?.lodge : null;
    const movingInn = lodge != null && +lodge !== departureLodge();
    const f = movingInn ? { type: "breeze", ms: 335 } : Flow.route(from, to);
    if (f.sound) sound(f.sound);
    if (!f.ms && !skipReveal) return panel("");
    // 玩家在柜台入场途中就摇铃时，沿用正在播放的入场转场。
    if (!skipReveal && from === "vBell" && to === "vIntro" && past && !layer.firstChild) return;
    stop();
    if ((skipReveal && !celebration) || reduce() || !view.firstChild || !context) {
      layer.innerHTML = "";
      return;
    }

    // 已从加载页进入时不再闪回旧画面，胜利礼花仍从战报出现时开始播放。
    const finale = celebration ? nextTransition(celebration) : 0;
    let page, mask, variant, center;
    if (skipReveal) layer.innerHTML = "";
    else {
      variant = nextTransition(f.type, from, to, f.back);
      center = anchor(f);
      past = archive(game, "pastPage" + (f.back ? " returning" : ""));
      page = archive(past, view.className);
      page.id = "pastView";
      transfer(view, page);
      transfer(layer, past);
      mask = f.back ? past : view;
      if (!f.back) view.style.opacity = "0";
    }
    const duration = celebration === "fireworks" ? 3080 : celebration ? 1660 : f.ms;
    let start;
    function frame(now) {
      if (reduce() || document.hidden) return stopScene();
      if (start == null) {
        start = now;
        if (!skipReveal && ["compass", "chime", "doors", "breeze", "meadow"].includes(f.type)) {
          const zoom = f.type === "compass" ? 1.12 : 1.045;
          play(f.back ? view : page, {
            scale: f.back ? [zoom, 1] : [1, zoom],
            transformOrigin: Array(2).fill(`${center[0] / 5.4}% ${center[1] / 9.6}%`),
          }, f.ms);
        }
        accent(f.type);
      }
      const elapsed = now - start;
      context.clearRect(0, 0, canvas.width, canvas.height);
      // 木轴、金扣等从画面中间出现的边饰短暂淡入淡出。胜利礼花沿用自己的时长。
      canvas.style.opacity = elapsed < duration
        ? String(Math.min(1, elapsed / 48, (duration - elapsed) / 56)) : "";
      if (!skipReveal && elapsed < f.ms) {
        const t = elapsed / f.ms;
        TailFX.reveal(context, mask.style, f.type, f.back ? 1 - t : t, center, leaves, variant);
      } else if (past) finishPage();
      // 礼花只覆盖新战报，不延长旧战场的生命周期。
      if (celebration && elapsed < duration)
        TailFX.celebrate(context, celebration, elapsed / duration, finale);
      if (elapsed < duration) sceneFrame = requestAnimationFrame(frame);
    }
    sceneFrame = requestAnimationFrame(frame);
  }

  // 弹层用自己的候选组。把本次入场关键帧留给关闭操作，无需从按钮文字推断样式。
  const entryFrames = new WeakMap();
  function panelEntry(node, old, sign) {
    const book = node.matches(".catalog,.storyReader,.stageJournal");
    const type = book ? "booklet" : node.matches(".bountyFolio,.roadPoster") ? "bounty"
      : node.matches(".jobFolio,.profileFolio,.fusionPreview") ? "portrait"
      : old || node.matches(".folio") ? "sheet" : "popup";
    const v = nextTransition(type);
    const turn = keyframes => ({ transform: [keyframes, "none"] });
    const open = inset => ({ clipPath: [inset, "inset(0 0 0 0)"] });
    let frames, ms, easing = soft;
    if (book) {
      ms = old ? 235 : 315;
      frames = [
        turn(`perspective(760px) rotateY(${sign * -24}deg) translateX(${sign * 8}%)`),
        turn(`translateY(8%) rotate(${sign * 5}deg) scale(.94)`),
        open(sign > 0 ? "inset(0 98% 0 0)" : "inset(0 0 0 98%)"),
      ][v];
      frames.transformOrigin = Array(2).fill(sign < 0 ? "95% 50%" : "5% 50%");
    } else if (type === "bounty") {
      ms = 305;
      frames = [open("inset(0 0 100%)"), open("inset(50% 0 50%)"),
        turn("translateY(-15%) scale(.91) rotate(-4deg)")][v];
      if (v === 2) easing = spring;
    } else if (type === "portrait") {
      ms = 240;
      frames = [turn("scale(1.06)"), turn(`translateX(${sign * 12}%)`), open("inset(8% 0 92%)")][v];
      const figure = node.querySelector(".jobScene,.fusPal");
      play(figure, [
        { translate: [`${sign * 14}% 3%`, "0 0"], opacity: [0, 1] },
        { scale: [.77, 1], rotate: [`${sign * -7}deg`, "0deg"] },
        { translate: ["0 16%", "0 0"], opacity: [.2, 1] },
      ][v], 285, spring);
    } else if (type === "sheet") {
      ms = 210;
      frames = [turn(`translateX(${sign * 15}%) scale(.98)`), turn(`translateY(${sign * 10}%)`),
        turn(`perspective(720px) rotateY(${sign * -18}deg) scale(.95)`)][v];
    } else {
      ms = 230;
      easing = spring;
      frames = [turn("translateY(6%) scale(.91)"), turn("rotate(-5deg) scale(.84)"),
        turn("perspective(640px) rotateX(-21deg) translateY(-5%)")][v];
    }
    entryFrames.set(node, frames);
    play(node, frames, ms, easing);
  }

  // 弹层之间按导航方向切换。合上最后一层时反向播放它的入场动作。
  function panel(html, cue = "", extras = []) {
    if (!html && !layer.innerHTML) return;
    const back = returning || cue === "unleaf";
    if (!html) return swapPanel(host => { host.innerHTML = ""; }, back);
    presentMarkup(html, (install, waited) => swapPanel(install, back, waited), "", extras);
  }
  function swapPanel(install, back, waited = false) {
    stopPanel();
    const old = layer.firstElementChild;
    const sheet = old?.firstElementChild;
    if (old && !waited && !reduce() && old.animate) {
      oldPanel = archive(game, "pastPanel");
      transfer(layer, oldPanel);
    }
    install(layer);
    const veil = layer.firstElementChild;
    if (reduce() || (!veil && !oldPanel)) return;
    const next = veil?.firstElementChild;
    const book = ".catalog,.storyReader";
    const sign = back ? -1 : 1;
    const same = next && sheet && next.className === sheet.className &&
      next.getAttribute("aria-label") === sheet.getAttribute("aria-label");
    if (same && !next.matches(book)) {
      // 同一表单内的拖放、选择和刷新不重播入场。仅替换的内容轻移。
      stopPanel();
      const content = next.querySelector(".jobScene,.reviewSheet .sheetbody,.formationCards,.grid4");
      if (entryFrames.has(sheet)) entryFrames.set(next, entryFrames.get(sheet));
      if (content) shift(content, sign);
      return;
    }
    if (oldPanel) {
      const departing = oldPanel;
      // 职业页和技能页共用墨迹滤镜，交叠期间只保留一份同名定义。
      for (const filter of departing.querySelectorAll("#jobPaint, #jobRough"))
        if (next?.querySelector("#" + filter.id)) filter.remove();
      const away = sheet.matches(book)
        ? `perspective(650px) rotateY(${sign * 16}deg) translateX(${-sign * 9}%)`
        : next ? `translateX(${-sign * 9}%) scale(.97)` : "translateY(4%) scale(.94)";
      const ms = next ? 160 : 175;
      const entry = entryFrames.get(sheet);
      if (entry && !next) {
        const reverse = Object.fromEntries(Object.entries(entry).map(([k, values]) => [k, values.slice().reverse()]));
        play(sheet, reverse, ms, "ease-in");
      } else play(sheet, { transform: ["none", away] }, ms);
      const fade = play(departing, { opacity: [1, 0] }, ms, "ease-in");
      if (fade) fade.addEventListener("finish", () => {
        if (oldPanel === departing) stopPanel();
      });
      else stopPanel();
    }
    if (!next) return;
    play(veil, { opacity: [0, 1] }, old ? 135 : 155);
    panelEntry(next, old, sign);
  }
  function shift(node, direction = 1) {
    if (!node?.animate || reduce()) return;
    const variation = nextTransition("tab");
    play(node, [
      { translate: [`${direction * 12}px 0`, "0 0"], opacity: [.52, 1] },
      { translate: [`0 ${direction * 9}px`, "0 0"], opacity: [.46, 1] },
      { scale: [.965, 1], opacity: [.42, 1] },
    ][variation], 160);
  }
  return { scene, panel, shift, stop };
})();

function syncMotion() {
  game.classList.toggle("still", !!reduce());
  if (loading) return;
  if (reduce()) Transition.stop();
  else if (mode === "home") mountInn();
  if (mode === "roll" && !anim) mountLineShow();
}
motionPreference.addEventListener?.("change", syncMotion);


// ui/outlines.js
// 背景原画中的物件没有独立透明贴图。轮廓按 450 × 800 标注，随原画一起拉伸。
// 放在对应按钮后面，沿用按钮的悬停、按下状态，不改变点击范围。
function sceneOutline(path, height = 800) {
  return `<svg class="sceneOutline" viewBox="0 0 450 ${height}" preserveAspectRatio="none" aria-hidden="true"><path d="${path}"/></svg>`;
}

// 转职页的墨迹和选中框。纸框本身来自 story/job。
const jobInk = `<svg width="0" height="0" aria-hidden="true" style="position:absolute">
  <defs>
    <filter id="jobPaint" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency=".22 .32" numOctaves="2" result="grain"/>
      <feDisplacementMap in="SourceGraphic" in2="grain" scale="2.4" xChannelSelector="R" yChannelSelector="B" result="brush"/>
      <feColorMatrix in="grain" values="0 0 0 0 0  0 .48 0 0 .09  0 .3 0 0 .07  0 -3 0 0 2.87"/>
      <feComposite in2="brush" operator="in"/>
    </filter>
    <filter id="jobRough" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency=".24" numOctaves="2" result="grain"/>
      <feDisplacementMap in="SourceGraphic" in2="grain" scale="5" xChannelSelector="R" yChannelSelector="B"/>
    </filter>
  </defs>
</svg>`;

const jobCheck = `<svg class="jobCheck" viewBox="0 0 160 160" preserveAspectRatio="none" aria-hidden="true">
  <g fill="none" stroke="#ff9a00" stroke-linecap="round" stroke-linejoin="round">
    <g filter="url(#jobRough)">
      <path stroke-width="5.5" d="M40 5Q4 5 4 38L3 123Q2 157 38 156L127 157Q157 154 157 121L156 36Q157 7 124 5Q89 2 40 5Z"/>
      <path stroke="#ffbd19" stroke-width="2.5" d="M118 1L34 2Q-1 6 1 46M8 30Q7 91 6 124Q9 154 38 152M19 155Q84 161 132 159Q160 156 160 119L159 42M155 71L153 33Q153 8 122 9"/>
      <path stroke="#fff3a6" stroke-width="1.8" stroke-dasharray="2 7 4 14" d="M40 4L120 5Q157 5 158 37L157 126Q156 157 121 157H38Q2 157 3 119V38Q3 5 40 4Z"/>
    </g>
    <path stroke="white" stroke-width="15" d="M123 7L134 18L155 -9"/>
    <path stroke-width="9" d="M123 7L134 18L155 -9" filter="url(#jobRough)"/>
  </g>
</svg>`;


// ui/rewards.js
// 管理操作快照与撤销，检查领奖条件并发放奖励。
/** 普通和特殊召唤之间切换时保留打开概率页的入口。 */
function odds(sp = false, current = true, back = close) {
  const lodge = g?.lodge ?? db.lodge;
  let w = weights(current && g ? g : { items: [], lodge }, sp, !g?.free);
  modal(
    INNS[lodge],
    `<p>当前旅店 · ${sp ? "特殊召唤" : "普通召唤"}单格概率</p><div class="grid4">${w.map(
      /* 生成物种概率。参数：n、i。返回：HTML 字符串。 */
      (n, i) => `<div>${draw("front", i, "13cqw")}<b>${SPEC[i]}</b><small>${(n * 100).toFixed(2)}%</small></div>`).join("")}</div>
 <p>卡皮巴拉能替代同一条线上的任一常规动物。同类多线只计一位，计算九窗内原生格及参与连线的万能格，至少两条线再加等级。</p>
 ${!sp && current && g ? [91, 111, 138].filter((id) => flags(g, id))
   .map(itemInfo).join("") : ""}
 <p>${sp ? "3 格普通，4 格稀有，5 格传奇，6 格起梦幻。" : "3 格普通，4 格稀有，5 格史诗，6 格传奇，7 格起梦幻。"}九格同类含万能可获得八位梦幻伙伴。</p>` +
      line(
        lite(sp ? "看普通召唤" : "看特殊召唤", () => odds(!sp, current, back)),
        btn("知道了", close),
      ),
    back,
  );
}
/** 保存操作前的撤销快照。参数：无。返回：无。 */
function snapshot() {
  g.undo = {
    run: copy({
      ...g,
      undo: null,
      battle: g.phase === "win" ? g.battle : null,
    }),
    dex: copy(db.dex),
    found: copy(db.found),
  };
}
/** 恢复最近一次可撤销操作。参数：无。返回：无。 */
function undo() {
  if (!g.undo) return note("暂时没有可撤销的操作");
  sound("undo");
  db.dex = g.undo.dex;
  db.found = albumProgress(g.undo.found);
  g = g.undo.run;
  paint();
  note("已撤销上一步");
}
/** 保存修改并显示反馈。参数：msg（提示文本）。返回：无。 */
function commit(msg) {
  if (g.formation && !activeFormation(g)) {
    g.formation = null;
    msg = (msg ? msg + "\n" : "") + "上阵条件不足，阵型已解除";
  }
  memorize();
  paint();
  // 合成和奇遇的提示等转职页关闭后再显示，避免遮住技能说明。
  showGrowth(() => {
    if (msg) note(msg);
  });
}
/** 在快照保护下执行变更。参数：fn（修改回调）、msg（提示文本）。返回：无。 */
function mutate(fn, msg) {
  snapshot();
  fn();
  commit(msg);
}
/** 格式化召唤提示。参数：msg（消息）。返回：HTML 字符串。 */
function announce(msg) {
  let s = esc(msg)
    .replaceAll("普通" + "盘", "普通召唤")
    .replaceAll("特殊" + "盘", "特殊召唤");
  return `<p class="soft">${s}</p>`;
}
/** 展示九宫格结算依据。参数：r（召唤记录）、back（返回回调）。返回：无。 */
function explain(r, back = close) {
  let lines = [
    "上排",
    "中排",
    "下排",
    "左列",
    "中列",
    "右列",
    "左上斜线",
    "右上斜线",
  ];
  modal(
    "本次摇铃",
    `<div class="miniGrid">${r.board.map(
      /* 生成格子标记。参数：s、i。返回：HTML 字符串。 */
      (s, i) => `<div class="${r.lines.flat().includes(i) ? "good" : ""}">${draw("front", s, "11cqw")}</div>`).join("")}</div><p>${r.jackpot ? "九窗同心 · 八位梦幻伙伴" : r.lines.length ? r.lines.map(
        /* 生成连线样式。参数：l。返回：HTML 字符串。 */
        (l) => lines[LINES.findIndex(
          /* 定位相同连线。参数：row。返回：是否匹配。 */
          (row) => row.join() == l.join())] || itemLabel(111) + "补线").join("、") : "未形成连线。三次普通召唤都落空且首领赠铃也未命中时，可选保底。"}</p>${r.got.map(
            /* 生成奖励说明。参数：p、i。返回：HTML 字符串。 */
            (p, i) => `<p>${sn(p)}　${Q[p.q]} · ${role(p)} Lv.${p.lv}　${r.awards[i].item ? itemLabel(r.awards[i].item) + "赠礼" : r.awards[i].k + " 格"}</p>`).join("")}` +
      btn("知道了", back),
    back,
  );
}
/** 汇总奖励状态。参数：无。返回：奖励状态对象。 */
function rewardState() {
  if (!db.shortProtection) {
    if (db.until > Date.now()) db.until = Math.max(0, db.until - 30000);
    db.shortProtection = true;
  }
  return db;
}
const itemAds = {
  bossGift: { title: "大首领赠礼", watch: "看广告获取全部", direct: "直接获取全部", benefit: "领取全部 3 件赠礼" },
  shop: { title: "旅行商人", watch: "看广告白嫖一个", direct: "直接领免单", benefit: "本店下一次购买免费" },
};
function adLabel(kind) {
  const left = Math.ceil((rewardState().until - Date.now()) / 1000);
  const offer = itemAds[kind];
  if (offer) return left > 0 ? offer.direct + " · " + left + "秒" : offer.watch;
  return left > 0 ? "保护中 · " + left + "秒" : "模拟激励";
}
/** 生成领奖按钮。参数：kind（奖励类型）、title（按钮标题）、cls（按钮样式）。返回：HTML 字符串。 */
function rewardBtn(kind, title, cls = "light bonus") {
  return btn(
    title +
      '<small class="adtime" data-label="' +
      kind +
      '">' +
      adLabel(kind) +
      "</small>",
    /* 申请奖励。参数：无。返回：无。 */
    () => reward(kind),
    cls,
  );
}
function itemAdButton(kind, cls, back = close) {
  const source = kind === "shop" ? g.stock : g.last;
  return btn(adLabel(kind), () => {
    if (source !== (kind === "shop" ? g.stock : g.last)) return;
    // 倒计时每秒更新。点击瞬间刚过期时只更新文案，等玩家再次同意。
    const button = game.querySelector(`button[data-label="${kind}"]`);
    if (button?.textContent.startsWith(itemAds[kind].direct) && rewardState().until <= Date.now()) {
      button.textContent = adLabel(kind);
      return;
    }
    reward(kind, back);
  }, "paint itemAd adtime " + cls, "", `data-label="${kind}"`);
}

// 测试版播放本地旅店广告，也保留其他激励入口的模拟完播操作。
function showItemAd(offer, confirm, back) {
  let active = true;
  function finish(completed) {
    if (!active) return;
    active = false;
    if (completed) confirm();
    else back();
  }
  const cancel = () => finish(false);
  modal(
    "模拟激励 · " + offer.title,
    `<div class="adScene">${art("inn1", "100%", INNS[1])}
      <div><h3>${INNS[1]}</h3>想遇见更多小狗？下次从这里出发吧！</div>
    </div><progress class="adProgress" aria-label="广告播放进度" max="5000" value="0"></progress>
    <p class="center">${offer.benefit}，30 秒内免广告</p>` +
      line(lite("取消", cancel), btn("模拟完播", () => finish(true))),
    cancel,
  );
  afterArtwork(() => {
    const progress = layer.querySelector(".adProgress");
    const picture = layer.querySelector(".adScene img");
    let last = performance.now();
    function play(now) {
      if (!active || !layer.contains(progress)) return;
      // 只累计前台播放时间，切到后台再回来不能直接完播。
      if (!document.hidden) progress.value += clamp(now - last, 0, 100);
      last = now;
      if (!reduce()) picture.style.objectPosition = `center ${10 + 65 * progress.position}%`;
      if (progress.position === 1) return finish(true);
      requestAnimationFrame(play);
    }
    requestAnimationFrame(play);
  });
}
// 卡皮巴拉的约定。两种领取状态共用同一张便笺，确认时由 reward 再次校验资格。
const luckyPortrait = "summon/lucky-capybara";
function showLuckyOffer(direct, skip, confirm) {
  const message = direct ? "保护期内免广告，直接领取" : "看完广告，就能再摇一次";
  const label = direct ? "直接领取" : "观看广告";
  const mark = direct ? svg("check")
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 4a1 1 0 0 1 1.6-.8l12 8a1 1 0 0 1 0 1.6l-12 8A1 1 0 0 1 7 20Z"/></svg>';
  const flower = `<svg viewBox="0 0 24 24" aria-hidden="true">
    ${seq(5).map(i => `<ellipse cx="12" cy="6.2" rx="4.15" ry="5.95" fill="#7e95d3" transform="rotate(${i * 72} 12 12)"/>`).join("")}
    <circle cx="12" cy="12" r="3" fill="#ffce54"/></svg>`;
  sound("tab");
  view.inert = true;
  actions.length = keep;
  Transition.panel(`<div class="veil luckyVeil">
    <section class="luckyOffer" role="dialog" aria-modal="true" aria-label="保底召唤">
      <header>${btn(svg("close"), skip, "luckyClose", "返回上一级")}</header>
      <div class="luckyNote">
        <h2>${flower}保底召唤${flower}</h2>
        <p>“放心，这次<b>一定能连线</b>！”<small>${message}</small></p>
        <div class="luckyActions">
          ${btn("去整备", skip, "luckySkip")}
          ${btn(`<span>${mark}</span>${label}`, confirm, "luckyClaim", label)}
        </div>
      </div>
      ${art(luckyPortrait, "auto", "摇铃的卡皮巴拉", "luckyMascot")}
    </section>
  </div>`);
}

/** 启动激励流程。取消赠礼广告时恢复原先选中的卡片。 */
function reward(kind, back = close) {
  if (!eligible(kind)) return;
  const lucky = kind === "lucky";
  const { last, stock, board } = g;
  const direct = rewardState().until > Date.now();
  // 结果页会主动询问，即使免广告也要等玩家确认才摇铃。
  if (direct && (!lucky || mode === "inn")) return give(kind);
  function confirm() {
    if (!eligible(kind) || (lucky && g.board !== board) ||
        (kind === "bossGift" && g.last !== last) || (kind === "shop" && g.stock !== stock)) return;
    // 保护在弹窗期间到期时，重新询问，不能把直接领取当作同意看广告。
    if (direct && rewardState().until <= Date.now()) return reward(kind);
    if (!direct) rewardState().until = Date.now() + 30000;
    give(kind);
  }
  if (itemAds[kind]) return showItemAd(itemAds[kind], confirm, back);
  if (lucky) {
    function skip() {
      if (g.board === board && eligible("lucky")) afterSummons();
    }
    return showLuckyOffer(direct, skip, confirm);
  }
  const text = {
    retry: `保留队伍，重新布阵，再战同一批敌人。本局还可重试 ${retriesLeft()} 次，机会用完后再战败将自动结束旅程。`,
    double: "再领 " + (g.ending?.base || 0) + " 片纪念叶。",
  };
  modal(
    "模拟激励 · " +
      { retry: "再战一次", double: "旅途留念" }[kind],
    `<div class="center">${icon(7, "23cqw")}</div><p>${text[kind]}</p><p>测试版不播放商业广告。模拟完播后 30 秒内，有资格的奖励可以直接领取。</p>` +
      line(kind === "retry" ? lite("结束旅程", declineRetry) : lite("取消", close), btn("模拟完播", confirm)),
  );
}
/** 正式旅程的广告重试全程共享，跨关、进入无尽和读档均不补充。 */
const retryLimit = 2;
const retriesLeft = () => Math.max(0, retryLimit - (g.retries ?? 0));
function defeatAction() {
  if (g.singleStage) return "leave";
  if (g.reportOnly) return "report";
  if (finalEndless()) return "free";
  return retriesLeft() ? "reward" : "end";
}
function declineRetry() {
  if (eligible("retry")) settle(false);
}
/** 检查奖励领取条件。参数：k（奖励类型）。返回：是否可领取。 */
function eligible(k) {
  if (k === "bossGift") return mode === "win" && !g.singleStage && !g.reportOnly &&
    g.clear > 0 && g.clear % 10 === 0 && pendingBossItems(g)?.length === 3 && !g.last.bossAll;
  if (k === "shop") return mode === "shop" && g.pending === "shop" && !g.singleStage &&
    !g.reportOnly && !g.shopGift && g.stock?.some(Boolean);
  return k === "lucky"
    ? g.lucky && ["inn", "roll"].includes(mode) && !nextRoll(g)
    : k === "retry"
      ? mode === "fail" && g.phase === "fail" && defeatAction() === "reward"
      : k === "double" && mode === "end" && !g.ending.doubled;
}
/** 战败不改变战前队伍。最后一境的无尽重试不消耗普通旅程的重试次数。 */
function retryBattle() {
  if (mode !== "fail" || g.phase !== "fail") return;
  const action = defeatAction();
  if (action === "reward") g.retries = (g.retries ?? 0) + 1;
  else if (action !== "free") return;
  g.testFail = false;
  g.battle = g.replay = g.retreat = null;
  g.lucky = false;
  g.undo = null;
  b = null;
  visit("camp");
  note("战前队伍已恢复，可重新布阵");
}
/** 再次校验并发放奖励。参数：k（奖励类型）。返回：无。 */
function give(k) {
  if (!eligible(k)) return;
  if (k === "bossGift") {
    g.last.bossAll = true;
    save();
    return showBossItem();
  }
  if (k === "shop") {
    g.shopGift = "ready";
    g.undo = null;
    return paint();
  }
  close();
  if (k === "lucky") return ring(true);
  if (k === "retry") return retryBattle();
  g.ending.doubled = true;
  db.leaves += g.ending.base;
  const record = db.journal.find((r) => r.uid === (g.ending.uid || g.uid));
  if (record) record.doubled = true;
  paint();
  note("纪念叶已到账");
}
setInterval(/* 更新奖励控件。参数：无。返回：无。 */ () => {
  document.querySelectorAll(".adtime").forEach(/* 刷新奖励倒计时。参数：o。返回：无。 */ (o) => {
    o.textContent = adLabel(o.dataset.label);
  });
}, 1000);


// ui/roster.js
// 管理整备、上阵、背包、伙伴详情和转职界面。
/** 敌情签只画首波。首领战突出悬赏目标，普通敌人的造型和实战一致。 */
function campScout() {
  const { seed } = encounter(g), waves = battleWaves(g);
  const chief = bossCode(g);
  const foes = chief ? mob(chief, "100%") : waves[0].map((k, slot) =>
    mob(k, "100%", g.map, enemyVariant(seed, 1, waves[0], slot)),
  ).join("");
  const title = world(g).name + " · 第 " + g.stage + " 关";
  const summary = chief ? world(g).monsters[chief].name : waves.length + " 波敌人";
  const more = chief ? "看悬赏" : "查敌情";
  return btn(
    `<span class="scoutParty" aria-hidden="true">${foes}</span>
     <span class="scoutText"><b>${title}</b><span>${summary}<em>${more}</em></span></span>`,
    () => intel(), "scout" + (chief ? " chiefScout" : ""), [title, summary, more].join("，"),
  );
}

/** 星座在独立坐标系中闪烁，光边和立绘始终共用转职后的同一张图。 */
function campStarlight(look) {
  return `<span class="dreamGlow" aria-hidden="true">
    <span class="starfield" style="--portrait:url(${artUrl(look)})"><i></i></span>
    <svg viewBox="0 0 118 100">
      <path d="M93 18 104 8 114 17 107 30" fill="none" stroke="#b77920" stroke-width=".65"/>
      <g transform="translate(104 8)"><use href="#campStar"/></g>
      <g transform="translate(93 18) scale(.48)"><use href="#campStar"/></g>
      <g transform="translate(114 17) scale(.41)"><use href="#campStar"/></g>
      <g transform="translate(107 30) scale(.62)"><use href="#campStar"/></g>
      <g transform="translate(14 68) scale(.72)"><use href="#campStar"/></g>
      <g transform="translate(22 33) scale(.45)"><use href="#campStar"/></g>
      <g class="campComet"><use href="#campStar" x="106" y="50"/></g>
    </svg>
  </span>`;
}

/** 站位坐标仅用于草地。备战席按横坐标排成一行，翻页不改存档或出战顺序。 */
function campToken(p) {
  const ready = canUp(p);
  const name = p.name || SPEC[p.s];
  const long = Array.from(name).length >= 4 || p.lv >= 100;
  const look = portrait(p);
  const position = p.on
    ? `style="left:${p.x * 100}%;top:${p.y * 100}%;z-index:${3 + Math.floor(p.y * 20)}"`
    : "";
  return `<button class="pal ${p.on ? "deployed" : "waiting"}"
      data-quality="${p.q}"
      aria-label="${esc(name)} Lv.${p.lv} ${Q[p.q]}${ready ? " 可转职" : ""}" ${position} data-pal="${p.id}">
    <span class="avatar">
      ${p.q === 4 ? campStarlight(look) : ""}
      ${art(look, "100%", esc(name))}
    </span>
    ${ready ? '<span class="promotionFlag">可转职</span>' : ""}
    <span class="name${long ? " wideName" : ""}"><b>${p.lv}</b><span>${esc(name)}</span></span>
  </button>`;
}

// 空备战席和合成品质徽章共用爪印，颜色跟随各自的文字。
const pawPrint = `<svg viewBox="8 9 24 24" aria-hidden="true" fill="currentColor">
  <ellipse cx="11" cy="18" rx="2.6" ry="3.5" transform="rotate(-24 11 18)"/>
  <ellipse cx="16.5" cy="13" rx="2.7" ry="3.8"/>
  <ellipse cx="23.5" cy="13" rx="2.7" ry="3.8"/>
  <ellipse cx="29" cy="18" rx="2.6" ry="3.5" transform="rotate(24 29 18)"/>
  <path d="M12 25Q20 12 28 25C31 33 23 29 20 29S9 33 12 25"/>
</svg>`;

// 取营地原画中间的格纹，沿同一条轮廓裁出布面、包边和针脚。布面不参与伙伴翻页。
const picnicEdge = "M28 4 Q77 1 172 5 T325 4 Q338 4 338 14 L349 100 Q351 114 336 112 Q260 114 179 111 T17 112 Q0 114 2 100 L15 14 Q17 4 28 4Z";
const picnicMat = `<svg class="picnicMat" aria-hidden="true" viewBox="0 0 351 116" preserveAspectRatio="none">
  <defs>
    <clipPath id="campCloth"><path d="${picnicEdge}"/></clipPath>
    <linearGradient id="clothLight" x1="0" y1="0" x2="0" y2="1">
      <stop stop-color="#fffbe0" stop-opacity=".42"/>
      <stop offset=".15" stop-color="white" stop-opacity=".08"/>
      <stop offset=".85" stop-color="#fff6a9" stop-opacity=".05"/>
      <stop offset="1" stop-color="#be6316" stop-opacity=".22"/>
    </linearGradient>
  </defs>
  <path d="${picnicEdge}" transform="translate(0 2)" fill="#b67934"/>
  <image href="assets/camp.webp" x="-76.5" y="-584" width="504" height="900"
    preserveAspectRatio="none" clip-path="url(#campCloth)"/>
  <path d="${picnicEdge}" fill="url(#clothLight)" stroke="#fff8d2" stroke-width="1.5"/>
  <path d="${picnicEdge}" transform="translate(5 5) scale(.9715 .914)" fill="none"
    stroke="#d98137" stroke-opacity=".86" stroke-dasharray="4 4" stroke-linecap="round" stroke-width="1.55"/>
</svg>`;

const dragHand = `<svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="#76401b"
    stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round">
  <path d="M10 3l-4 4m4-4 4 4m-4-4v12" stroke="#0a7358" stroke-width="2.6"/>
  <path d="M14 28c-1-3-3-4-6-7-3-4 0-6 3-4l3 2V9c0-4 5-4 5 0v5q2-3 4 0 3-1 4 2 4 0 2 6l-2 6Z" fill="#fff8da"/>
  <path d="M14 27h13v3H14Z" fill="#e9a93d"/>
</svg>`;

// 备战临时超员只改变当前页和整备入口，开战仍由 beginFight 检查整队。
let campPage = 0;
function campBench(wait, summon) {
  const last = Math.max(0, Math.ceil(wait.length / BENCH_LIMIT) - 1);
  campPage = Math.min(campPage, last);
  const start = campPage * BENCH_LIMIT;
  const page = wait.slice(start, start + BENCH_LIMIT);
  const arrow = (step) => {
    const next = campPage + step;
    return btn(svg("chevron"), next < 0 || next > last ? null : () => {
      campPage = next;
      paint();
      afterArtwork(() => Transition.shift(view.querySelector("#blanket"), step));
    }, step < 0 ? "benchPrev" : "benchNext", step < 0 ? "上一页备战伙伴" : "下一页备战伙伴");
  };
  const paging = last ? `<div class="benchPages">${arrow(-1)}<small>${campPage + 1}/${last + 1} 页</small>${arrow(1)}</div>` : "";
  const bell = summon || g.lucky ? btn(icon(8, "7cqw") + (summon ? "摇铃" : "保底"), openBell, "bellLink") : "";
  const tip = campTip(wait, summon);
  const count = `${wait.length}/${BENCH_LIMIT}`;
  const empty = `<span class="empty" aria-hidden="true">${pawPrint}</span>`.repeat(BENCH_LIMIT - page.length);
  return `<div class="benchHead${last ? " overLimit" : ""}">
      <div class="benchHint${tip.length > 11 ? " detailed" : ""}">
        ${last || bell ? "" : dragHand}<span class="campHelp" aria-live="polite">${tip}</span>
      </div>
      ${paging}${bell}
    </div>
    <div class="benchRow" role="group" aria-label="备战 ${count}">
      <div class="reserveTag" aria-hidden="true">备战<b>${count}</b></div>
      ${picnicMat}
      <div id="blanket" class="region">${page.map(campToken).join("")}${empty}</div>
    </div>`;
}

function campTip(wait, summon) {
  if (wait.length > BENCH_LIMIT) return `超出 ${wait.length - BENCH_LIMIT} 名`;
  if (g.guide && g.stage === 5 && summon) {
    const dog = g.team.find((p) => p.id === 1 && p.on);
    if (dog && wait.some((p) => p.s === 0) && !dog.path)
      return "把备战狗拖给战士，试试转职盾卫";
    if (dog?.path && wait.some((p) => p.base === "H0"))
      return "把稀有牧师拖给" + role(dog) + "，传授治疗";
  }
  if (g.guide && g.stage === 3 && wait.length === 1 && wait[0].base === "R0")
    return "把备战弓手拖给队里的弓手，升级技能";
  if (!wait.length) return "拖动伙伴到这里备战";
  if (wait.some((p) => capable(g, p))) return "拖到草地上阵，拖给伙伴预览合成";
  return "拖给上阵伙伴可预览合成";
}

// 优先在队伍中间提示一处空地。拥挤时仍可自由拖放，不遮住其他伙伴。
function campVacancy(team, wait) {
  const available = wait.filter(p => capable(g, p));
  if (!available.length) return "";
  const spot = [[.5, .5], [.18, .5], [.82, .5], [.5, .25], [.5, .75],
    [.18, .25], [.82, .25], [.18, .75], [.82, .75]].find(([x, y]) =>
    team.every(p => Math.abs(p.x - x) >= .245 || Math.abs(p.y - y) >= .245));
  if (!spot) return "";
  const [x, y] = spot;
  const deploy = p => mutate(() => place(p, true, x, y));
  return btn("<span>+</span><b>上阵</b>", () => available.length === 1
    ? deploy(available[0]) : modal("选择上阵伙伴", roster(available, deploy)),
    "campVacancy", "空位上阵", `style="left:${x * 100}%;top:${y * 100}%"`);
}

function showCampExpansion() {
  const welcome = g.clear === 10;
  if (welcome) showFormationWelcome();
  // 画面和弹层挂载后才保存已读状态，加载中断时仍可看到提示。
  afterArtwork(() => {
    delete g.last.slotAdded;
    save();
    if (welcome) layer.querySelector(".formationContinue").focus?.({ preventScroll: true });
    else note("可编入队员最大数量增加1");
  });
}

function camp() {
  const team = field(g), wait = bench(g).sort((a, b) => a.x - b.x);
  const summon = nextRoll(g);
  const below = summon ? "继续召唤"
    : g.pending === "event" ? "旅途奇遇"
    : team.some(canUp) ? "选择一转"
    : wait.length > BENCH_LIMIT ? "整理备战"
    : "开始战斗";
  const extra = g.pending === "shop"
    ? btn(art("merchant", "8cqw") + "商人", () => visit("shop"), "merchantLink", "旅行商人")
    : g.pending === "event"
      ? btn(art("g125", "8cqw") + "奇遇", () => visit("event"), "merchantLink")
      : "";
  const density = team.length >= 8 ? " fullParty" : team.length >= 5 ? " compact" : "";
  const plus = team.some(p => p.s === 7) ? `<span class="campExtra">${art("p7", "6cqw", "卡皮巴拉")}+1</span>` : "";
  return `${air()}
    <div class="campMeadow" aria-hidden="true"></div>
    <div class="campHead">
      ${btn(svg("back"), hub, "campBack", g.singleStage ? "返回选关" : "返回旅店")}
      <h2>${innTile("maple")}${g.singleStage ? "单关整备" : "行前整备"}</h2>
      ${btn(menuGear, menu, "campMenu", "菜单")}
    </div>
    <div class="campBrief">
      ${campScout()}
      ${btn(icon(10, "10cqw") + "<span>行囊" + topGold() + "</span>", bag, "campBag" + (g.gold >= 1000 ? " long" : ""), "行囊，金币 " + g.gold)}
    </div>
    <div class="campTactics">
      <div class="fieldtag">${icon(2, "9cqw")}上阵 ${regular(g).length}/${g.max}${plus}</div>
      ${extra}${formationEntry()}
    </div>
    <div id="grass" class="region${density}">${team.map(campToken).join("")}${campVacancy(team, wait)}</div>
    ${campBench(wait, summon)}
    <div class="campFoot">
      ${btn(icon(9, "8.1cqw") + "<span>队伍</span>", teamList, "teamTool")}
      ${btn(below + innTile("green") + innTile("shield") + svg("chevron"), summon ? openBell : go, "campAction")}
      ${btn(svg("undo") + "<span>撤销</span>", g.undo ? undo : null, "undoTool", "撤销")}
    </div>`;
}

/** 共用原有的上阵、合成预览与回店确认，选择前不改队伍。 */
function organizeBench() {
  const wait = bench(g).sort((a, b) => a.x - b.x);
  const choose = p => {
    const combine = () => modal("选择保留的伙伴",
      "<p>使用 " + sn(p) + " 作为合成素材</p>" +
        roster(g.team.filter(other => other !== p), other => fusion(other, p, combine)),
      () => choose(p));
    modal("整理备战", `<div class="center">${hero(p, "21cqw")}<p>${sn(p)} · ${role(p)}　Lv.${p.lv}</p></div>` +
      stack((capable(g, p) ? btn("上阵", () => toggle(p)) : "") +
        lite("选择合成对象", combine) + lite("送回旅店", () => sendHome(p, () => choose(p)))),
      organizeBench);
  };
  modal("整理备战", `<p>备战 ${wait.length}/${BENCH_LIMIT}，还需腾出 ${wait.length - BENCH_LIMIT} 个位置。请选择要${wait.some(p => capable(g, p)) ? "上阵、" : ""}合成或回店的伙伴。</p>` +
    roster(wait, choose));
}
/** 检查召唤、事件和上阵条件后继续旅程。参数：无。返回：无。 */
function go() {
  if (remindSummons()) return;
  if (g.atSummit) return afterSummons();
  if (g.pending === "event") return visit("event");
  let p = field(g).find(canUp);
  if (p) return promote(p);
  if (bench(g).length > BENCH_LIMIT) return organizeBench();
  if (!regular(g).length) return note("至少上阵一名常规伙伴");
  beginFight();
}
/** 从队伍页挑选一名备战伙伴，确认后才回店。 */
function chooseBenchHome() {
  modal("选择一名备战伙伴回店", roster(bench(g), (p) => sendHome(p, chooseBenchHome)), teamList);
}
/** 批量回店只由队伍页发起，开战时所有备战伙伴自动随行。 */
function sendBenchHome() {
  const list = bench(g);
  const sum = list.reduce((n, p, i) => n + backPay(g, p, !i && !g.returnUsed), 0);
  ask(
    "送回旅店",
    `${list.map(sn).join("、")} 共 ${list.length} 名备战伙伴将离开队伍，获得 ${sum} 金币。此操作可以整体撤销。`,
    "确认回店",
    () => mutate(() => list.forEach(p => backInn(g, p)), "伙伴已回店，金币 +" + sum),
    teamList,
  );
}
/** 生成可交互的伙伴列表。参数：arr（伙伴数组）、f（选择回调）。返回：HTML 字符串。 */
function roster(arr, f) {
  return stack(
    arr
      .map(/* 生成伙伴按钮。参数：p。返回：HTML 字符串。 */ (p) =>
        btn(
          hero(p, "12cqw") +
            `<span>${sn(p)} · ${role(p)} <small>${Q[p.q]}　Lv.${p.lv}　${canUp(p) ? "可转职" : p.on ? "上阵" : "备战"}</small></span>`,
          /* 选择伙伴。参数：无。返回：选择回调的结果。 */
          () => f(p),
          "member",
        ),
      )
      .join(""),
  );
}
/** 查看队伍名单。参数：无。返回：无。 */
function teamList() {
  const wait = bench(g);
  modal(
    "同行队伍",
    roster([...field(g), ...wait], /* 查看伙伴详情。参数：p。返回：无。 */ (p) => detail(p, teamList)) +
      (wait.length > 1 ? lite("选择一名备战伙伴回店", chooseBenchHome) : "") +
      (wait.length ? lite("备战伙伴全部回店", sendBenchHome) : "") +
      lite("本局履历", /* 查看旅程记录。参数：无。返回：无。 */ () => historyView(g, teamList)),
  );
}
/** 打开背包。参数：无。返回：无。 */
function bag() {
  const retry = {
    leave: "单关挑战",
    free: "无尽模式 · 可无限重试",
    reward: `本局还可重试 ${retriesLeft()} 次`,
    end: "本局重试机会已用完",
  }[defeatAction()];
  modal(
    "旅行行囊 · " + g.items.length + " / " + BAG_LIMIT,
    `<p>${gold(g.gold)}　金币　${retry}</p>` +
      (g.items.length
        ? g.items.map(/* 生成道具说明。参数：n。返回：HTML 字符串。 */ (n) => itemInfo(n)).join("")
        : "<p>行囊还是空的。可以在商店或奇遇中获得道具。战胜大首领后，三件赠礼可以免费选一件，也可以看广告全部领取。</p>") +
      btn("收好", close),
  );
}
const chanceText = value => statusNumber(value * 100) + "%";
const attacksPerSecond = (cd, rate = 0) => statusNumber(20 / attackTicks(cd, rate));
/** 图鉴按阶段起始等级展示基础属性。 */
function jobStatsLine(id, rank) {
  const lv = [1, 10, 30, 50][rank];
  const s = jobStats(id, rank);
  const base = levelStats(s, lv);
  return `<div class="jobStats"><b>Lv.${lv} 基础</b>
    <span>攻速 ${attacksPerSecond(s.cd)}次/秒</span>
    <span>生命 ${base.max}</span><span>攻击 ${base.power}</span>
    <span>护甲 ${base.arm}</span><span>魔抗 ${base.mr}</span>
    <span>普攻 ${s.dist}格</span><span>暴击 ${chanceText(s.crit)}</span>
    <span>闪避 ${chanceText(s.dodge)}</span><span>移速 ${s.walk}格/秒</span></div>`;
}
/** 伙伴页与转职便签共用属性图标和单位。便签每行三项，使用短标签。 */
function statRows(s, rate, compact = false) {
  const rows = [
    ["生命", s.max, "heart"],
    ["攻击", s.power, "sword"],
    ["护甲", s.arm, "shield"],
    ["魔抗", s.mr, "gem"],
    [compact ? "暴击" : "暴击率", chanceText(s.baseCrit), "star"],
    [compact ? "闪避" : "闪避率", chanceText(s.dodge), "wing"],
    ["射程", s.dist + " 格", "aim"],
    [compact ? "攻速" : "攻击速度", attacksPerSecond(s.cd, rate) + "<small> 次/秒</small>", "haste"],
    ["移速", statusNumber(s.walk) + "<small> 格/秒</small>", "wind"],
  ];
  return rows.map(([label, value, icon]) =>
    `<div class="${icon}">${svg(icon)}${label}<b>${value}</b></div>`).join("");
}
/** 整备值含动物天赋、常驻道具和有效阵型，临时效果在战场上结算。 */
function profileStats(p) {
  const s = stats(p, g);
  return `<section class="palStats"><h3>属性</h3>${statRows(s, s.speed + racialRate(p, 2))}</section>`;
}
/** 两个动物天赋各自打开详情，主副天赋沿用不同颜色的墨圈。 */
function profileTalents(p) {
  const traits = animalTalents(p).map((s, i) => btn(
    animalTalentIcon(s, "100%", i) + "<span>原生天赋</span>", () => animalDetail(s, p),
    "palTrait", "原生天赋 · " + RACIAL[s].name, 'aria-haspopup="dialog"',
  ));
  const random = btn(
    talentIcon(p.tal, "100%") + "<span>随机天赋</span>", () => talentDetail(p.tal),
    "palRandom", "随机天赋 · " + TAL[p.tal].name, 'aria-haspopup="dialog"',
  );
  return `<section class="palTalents">
    <h3>天赋</h3>
    <div class="talentGrid">${traits.join("")}${random}</div>
  </section>`;
}
/** 详情页共用转职绘本的墨迹、草地和标题。 */
function detailPainting(title) {
  return backArt("story/profile") + jobInk +
    `<div class="detailTitle" style="--letters:${title.length}">
      <div class="inkHeadline">${title}</div>
    </div>`;
}
/** 在一转绘本中查看当前职业、属性、天赋和技能。 */
function detail(p, back = close) {
  $("#toast").className = "";
  const rank = tier(p),
    nameClass = Array.from(p.name).length > 7 ? "editName longName" : "editName",
    picture = portrait(p),
    refresh = () => detail(p, back);
  const next = canUp(p)
    ? btn("选择一转", () => promote(p, false, refresh), "paint promoteNow")
    : rank === 3 ? "已三转" : "下次转职 Lv." + [10, 30, 50][rank];
  modal(
    "伙伴详情",
    detailPainting(role(p)) +
    `<img class="jobScene" src="art/${picture}.webp" alt="${SPEC[p.s]} · ${role(p)}" draggable="false">
    <div class="palIdentity">
      <div class="palName">
        ${btn(sn(p) + svg("pen"), () => rename(p, refresh), nameClass, "改名")}
        <b>Lv.${p.lv}</b>
        <span class="q${p.q}">${Q[p.q]} · ${["未转职", "一转", "二转", "三转"][rank]}</span>
      </div>
      <div class="palGrowth">
        经验 ${p.xp}/100
        <progress max="100" value="${p.xp}" aria-label="经验"></progress>
        ${next}
      </div>
    </div>
    <div class="palPanels">
      ${profileStats(p)}
      ${profileTalents(p)}
      ${skillButtons(p)}
    </div>`,
    back,
    "folio profileFolio",
  );
}
/** 显示已计入梦幻倍率的数值，分别标出动物天赋的来源。 */
function animalTalentRows(p) {
  return animalTalents(p).map((s, i) =>
    `<div class="pair">${animalTalentIcon(s, "10cqw", i)}<span>
      <b>${i ? "副天赋" : "主天赋"} · ${SPEC[s]}</b>
      <small>${racialText(s, p)}</small></span></div>`).join("");
}
// 纯增益、诅咒、隐身和嘲讽没有可供回响的即时伤害、治疗或护盾记录。
function echoSkills(p) {
  return p.skills.filter(({ id }) => SK[id].type.startsWith("主动") &&
    !["W2", "S3", "H2", "K1", "K2"].includes(id)).map(({ id }) => SK[id].name);
}
function talentInfo(id) {
  const { q, name, desc } = TAL[id];
  return rarityRow(talentTier(id), talentIcon(id, "12cqw"), q + " · " + name, desc);
}
/** 打开伙伴改名面板。参数：p（伙伴）。返回：无。 */
function rename(p, back) {
  modal(
    "给伙伴起名",
    `<div class="center">${hero(p, "23cqw")}<p>初名 · ${esc(p.initial)}</p><input id="rename" value="${esc(p.name)}" maxlength="24" placeholder="输入 1～12 个字"></div>` +
      line(
        lite("恢复初名", /* 读取改名输入。参数：无。返回：赋入值。 */ () => ($("#rename").value = p.initial)),
        btn("保存", /* 验证并保存姓名。参数：无。返回：无。 */ () => {
          let name = $("#rename").value.trim();
          if (!name || Array.from(name).length > 12)
            return note("请输入 1～12 个字");
          p.name = name;
          g.undo = null;
          save();
          paint();
          back();
        }),
      ),
    back,
  );
}
/** 确认送回旅店。参数：p（伙伴）。返回：无。 */
function sendHome(p, back) {
  if (!canLose(g, p)) return note("请至少留一名常规伙伴上阵");
  let n = backPay(g, p);
  ask(
    "回到" + INNS[g.lodge],
    `<div class="center">${hero(p, "25cqw")}</div>${sn(p)} 将离开队伍，留下这段旅程的记录。金币 +${n}。`,
    "确认回店",
    /* 确认送回。参数：无。返回：无。 */
    () => mutate(/* 执行送回。参数：无。返回：是否送回。 */ () => backInn(g, p), "旅店见，" + p.name + "！ 金币 +" + n),
    back,
  );
}
/** 切换上阵状态。参数：p（伙伴）。返回：无。 */
function toggle(p, back = close) {
  if (p.on && !canLose(g, p)) return note("请保留一名常规伙伴上阵");
  if (!p.on && !capable(g, p))
    return modal(
      "上阵位置已满",
      "<p>选择一名队员，与 " +
        sn(p) +
        " 交换。</p>" +
        roster(
          field(g).filter(/* 筛选相同站位类型。参数：z。返回：是否匹配。 */ (z) => (z.s === 7) === (p.s === 7)),
          /* 交换伙伴。参数：z。返回：无。 */
          (z) => swap(z, p),
        ),
      back,
    );
  mutate(/* 调整上阵位置。参数：无。返回：无。 */ () => {
    if (p.on) positionBench(g, p);
    else place(p, true, 0.5, 0.6);
  });
}
/** 交换伙伴位置。参数：a（第一名伙伴）、b（第二名伙伴）。返回：无。 */
function swap(a, b) {
  if (a.on !== b.on && (a.s === 7) !== (b.s === 7))
    return note("卡皮巴拉使用独立位置，请先移到空地");
  mutate(/* 执行位置交换。参数：无。返回：无。 */ () => {
    sound("swap");
    [a.on, b.on] = [b.on, a.on];
    [a.x, b.x] = [b.x, a.x];
    [a.y, b.y] = [b.y, a.y];
  }, "已交换位置");
}
/** 在指定区域寻找合适位置。参数：p（伙伴）、on（是否上阵）、x（横坐标）、y（纵坐标）。返回：无。 */
function place(p, on, x, y) {
  p.on = on;
  let sx = on ? 0.13 : 0.14,
    sy = on ? 0.24 : 0.3;
  let others = g.team.filter(/* 筛选同区域其他伙伴。参数：z。返回：是否匹配。 */ (z) => z.on === on && z !== p),
    best,
    score = -1e3;
  for (let i = 0; i < 200; i++) {
    let a = clamp(x + Math.cos(i * 2.4) * 0.035 * Math.sqrt(i), sx, 1 - sx),
      b = clamp(y + Math.sin(i * 2.4) * 0.038 * Math.sqrt(i), sy, 1 - sy);
    let d = Math.min(
        ...others.map(/* 计算位置间距。参数：v。返回：加权距离。 */ (v) =>
          Math.hypot(v.x - a, (v.y - b) * (on ? 0.8 : 0.42)),
        ),
        1,
      ),
      cost = Math.min(d, on ? 0.222 : 0.174) * 5 - Math.hypot(x - a, y - b);
    if (cost > score) {
      score = cost;
      best = [a, b];
    }
    if (d > (on ? 0.222 : 0.174)) break;
  }
  [p.x, p.y] = best;
}

/** 根据职业和技能选择图标。参数：id（技能编号）、h（高度）。返回：HTML 字符串。 */
function skillArt(id, h) {
  return art(
    (SK[id].texts ? "skills/" : "jobs/") + id,
    h,
    SK[id].name,
    id.endsWith("p") ? "spellArt passiveArt" : "spellArt",
  );
}
// 内圈中心约在 (51, 50)，按去底、裁边后的可见轮廓校正留白，斜向长兵器另给尖端留空。
const skillIconLayout = {
  W0: [50, 49, 62], P0: [51, 50], S0: [52, 49, 60], F0: [52, 50],
  R0: [51, 51, 63], M0: [48, 50], H0: [52, 49], K0: [51, 49, 66],
  W1: [50, 50, 64], W2: [52, 51], W3: [51, 51, 63],
  W1p: [49, 48], W2p: [50, 48], W3p: [51, 48, 66],
  P1: [51, 48], P2: [51, 51, 61], P3: [52, 50, 60],
  P1p: [51, 49], P2p: [51, 51], P3p: [51, 51],
  S1: [51, 50, 64], S2: [50, 51], S3: [50, 51],
  S1p: [51, 51], S2p: [51, 50], S3p: [50, 50, 63],
  F1: [52, 50], F2: [53, 51, 67], F3: [51, 51],
  F1p: [51, 54, 62], F2p: [53, 51], F3p: [52, 49],
  R1: [51, 51], R2: [53, 51, 68], R3: [52, 50, 59],
  R1p: [51, 50], R2p: [51, 48], R3p: [54, 49, 63],
  M1: [52, 50, 58], M2: [50, 51], M3: [52, 50],
  M1p: [52, 50], M2p: [51, 51], M3p: [54, 52],
  H1: [51, 51], H2: [51, 50], H3: [52, 53],
  H1p: [52, 51, 66], H2p: [52, 50], H3p: [51, 53],
  K1: [52, 54], K2: [53, 52], K1p: [52, 53], K2p: [52, 52],
};
/** 小图标共用手绘圆框，技能详情的大图保留原画。 */
function skillIcon(id, h) {
  // 按合成时的分类给被动和常驻光环加底，基础技能也适用。
  return inkRing(skillTypes[id], h, !SK[id].type.startsWith("主动"), skillIconLayout[id],
    size => skillArt(id, size));
}
/** 生成职业或技能徽章。参数：id（编号）、h（高度）。返回：HTML 字符串。 */
function badge(id, h) {
  const branch = id.split("-")[0];
  if (branch.endsWith("p")) return skillIcon(branch, h);
  return art("jobs/" + id, h);
}
const initialRoute = {
  "0W": "W2",
  "1S": "S3",
  "2S": "S1",
  "3F": "F1",
  "4M": "M2",
  "5M": "M3",
  "6P": "P2",
  "7K": "K1",
};
/** 一转可预览路线，二、三转只标出同一路线的当前阶段。 */
function jobCards(p, id, rank, choose) {
  const cards = rank === 1
    ? pathOptions(p).map(k => ({ key: k, name: SK[k].job, current: k === id }))
    : [SK[id].job, SK[id].up, SK[id].final].map((name, i) => ({
        key: i ? id + "-" + (i + 1) : id, name, current: i + 1 === rank,
      }));
  const contents = cards.map(({ key, name, current }) => {
    const cls = "pathCard" + (current ? " chosen" : "");
    const body = badge(key, "17cqw") +
      `<span style="--letters:${name.length}">${name}</span>` +
      (current ? jobCheck : "");
    if (rank === 1)
      return btn(body, () => choose(key), cls, name, `aria-pressed="${current}"`);
    return `<div class="${cls}"${current ? ' aria-current="step"' : ""}>${body}</div>`;
  });
  return `<div class="pathCards${cards.length === 2 ? " twin" : ""}">${contents.join("")}</div>`;
}

// 转职会换掉原本的回春，仍保留其他栏位的治疗与支援技。只作提示，不拦截选择。
function needsBardSupport(p) {
  const supports = ({id}) => ["H0", "H1", "H1p", "H3", "P0", "P1", "P2"].includes(id);
  return !p.skills.slice(1).some(supports) &&
    !field(g).some(ally => ally.id !== p.id && skillList(ally).some(supports));
}
/** 左栏被动，右栏主动。整栏点按可查看对应阶段的技能详情。 */
function jobNote(p, id, rank) {
  const equipped = skillList(p);
  const columns = [id + "p", id].map(key => {
    const skill = SK[key];
    const passive = key.endsWith("p");
    const type = passive ? "被动" : "主动";
    const level = rank === 1 ? (passive ? 1 : p.skills[0].lv) : equipped.find(s => s.id === key)?.lv;
    const note = key === "H2p" && rank === 1 && needsBardSupport(p) ? " · 配治疗"
      : !level ? " · 未携带" : level > 1 ? " · 1级效果" : "";
    const description = type + (level ? " Lv." + level : "") + note + " · " + skill.texts[rank - 1];
    // 每行可放九个全角字。两句都能放下时在逗号后换行，避免拆开词语。
    const brief = skill.briefs[rank - 1].replace(/^([^，]{1,8}，)([^，]{1,9})$/, "$1<br>$2");
    return btn(
      `<span class="jobSkillHead">
        ${skillIcon(key, "min(11.5cqw, 6.5cqh)")}
        <span><em>${type}${note}</em><b style="--letters:${skill.name.length}">${skill.name}</b></span>
       </span>
       <span class="jobBrief">${brief}</span>`,
      () => skillDetail(key, level || 1, rank),
      "jobEffect",
      skill.name + " · 查看技能详情",
      `aria-description="${esc(description)}" aria-haspopup="dialog"`,
    );
  });
  return columns.join("");
}

/** 转职预览只按当前等级和所选阶段计算，不带入整备加成。 */
function jobBase(id, rank, lv, name) {
  const s = jobStats(id, rank);
  const base = { ...s, ...levelStats(s, lv), baseCrit: s.crit };
  return `<h3>${name} <span>Lv.${lv}</span></h3>${statRows(base, 0, true)}`;
}

/** 三次转职共用同一张手绘底图、纸框和确认按钮。 */
function jobPage(p, id, rank, options, panel = "jobSkills") {
  const { confirm, back = null } = options;
  // 页签切换只翻便签。更换职业时沿用当前页签，重新进入转职时默认看技能。
  const choose = key => jobPage(p, key, rank, options, panel);
  const tabs = [
    ["jobSkills", "职业技能", "book"],
    ["jobStats", "基础属性", "bars"],
  ];
  function select(key) {
    if (panel === key) return;
    panel = key;
    sound("tab");
    for (const [name] of tabs) {
      layer.querySelector(`[aria-controls="${name}"]`).setAttribute("aria-pressed", String(panel === name));
      layer.querySelector("#" + name).hidden = panel !== name;
    }
  }
  const buttons = tabs.map(([name, label, icon]) =>
    btn(svg(icon) + label, () => select(name), "jobTab", label,
      `aria-controls="${name}" aria-pressed="${panel === name}"`)).join("");
  const title = SK[p.base].job + ["", "一转", "二转", "三转"][rank];
  const key = p.s + id[0];
  // 初始路线有带标题的整幅原画。其他路线和进阶页把对应立绘放回同一片草地。
  const original = rank === 1 && initialRoute[key] === id;
  const form = { ...p, path: id, lv: [0, 10, 30, 50][rank] };
  const scene = original ? "story/" + key : portrait(form);
  const painting = (original ? "" : backArt("story/profile")) + backArt("story/job") +
    `<img class="jobScene${original ? " original" : ""}" src="${artUrl(scene)}" alt="${SPEC[p.s]} · ${role(form)}" draggable="false">` +
    (original ? "" : jobHeading(p, rank, title));
  modal(
    title,
    painting + jobInk +
      (rank === 1 ? "" : `<span class="jobOwner" style="--letters:${[...p.name].length + 4}">${esc(p.name)} · Lv.${p.lv}</span>`) +
      jobCards(p, id, rank, choose) +
      `<div class="jobTabs" role="group" aria-label="职业信息">${buttons}</div>
       <div id="jobSkills" class="pathInfo"${panel === "jobSkills" ? "" : " hidden"}>${jobNote(p, id, rank)}</div>
       <section id="jobStats" class="palStats jobBase"${panel === "jobStats" ? "" : " hidden"}>${jobBase(id, rank, p.lv, role(form))}</section>` +
      btn("", () => confirm(id), "artConfirm", "确认转职") +
      sceneOutline("M50 738Q55 691 108 692H321L354 700Q375 679 376 710Q402 717 403 744L371 760Q359 778 319 779H102Q53 777 50 738Z"),
    back,
    "folio jobFolio" + (rank === 1 ? "" : " growthFolio"),
    layer.innerHTML ? "tab" : rank === 1 ? "job" : "promote",
  );
}

/** 一转选择路线。合成后直接转职时沿用合成前的撤销快照。 */
function promote(p, fromFusion = false, back = close, id) {
  id = id || initialRoute[p.s + p.base[0]] || pathOptions(p)[0];
  jobPage(p, id, 1, {
    back,
    confirm(id) {
      if (unit(g, p.id) !== p || !canUp(p)) return;
      if (!fromFusion) snapshot();
      if (!advance(p, id)) return;
      queueGrowth(p, 1);
      sound("promote");
      commit(tier(p) === 1 ? p.name + " 成为" + SK[id].job : "");
    },
  });
}

/** 一转标题是手绘图。保留职业名和「转」，用原画「一」的笔画拼出二、三。 */
function jobHeading(p, rank, title) {
  const job = p.base[0];
  // 弓箭手、牧师没有独立的一转标题图，分别借用五字和四字的版式。
  const template = { R: "P", H: "M" }[job] || job;
  const src = artUrl("story/title-" + template);

  // 标题原画为 810 × 162。按「一」的左右边界裁切，避开相邻字和下划线。
  const [left, right, height] = { P: [448, 532, 39], K: [465, 539, 33] }[template] || [417, 507, 39];
  const width = right - left;
  const stroke = (y, scale) =>
    `<svg x="${left + width * (1 - scale) / 2}" y="${y}" width="${width * scale}" height="33"
       viewBox="${left} 64 ${width} ${height}" preserveAspectRatio="none"><use href="#jobLettering"/></svg>`;
  const numeral = rank === 1 ? stroke(66, 1)
    : rank === 2 ? stroke(39, .76) + stroke(93, 1)
      : stroke(23, .83) + stroke(59, .65) + stroke(95, 1);
  // 没有手绘职业名时，用游戏内的毛笔字体加上纸纹。
  const name = template === job
    ? `<use href="#jobLettering" clip-path="url(#jobName)"/>`
    : `<filter id="jobBrush" color-interpolation-filters="sRGB">
         <feTurbulence type="fractalNoise" baseFrequency=".10 .15" numOctaves="2" result="grain"/>
         <feDisplacementMap in="SourceGraphic" in2="grain" scale="6" xChannelSelector="R" yChannelSelector="B" result="edges"/>
         <feColorMatrix in="grain" values="0 0 0 0 0  0 .54 0 0 .11  0 .4 0 0 .06  0 -4 0 0 3.48"/>
         <feComposite in2="edges" operator="in"/>
       </filter>
       <text x="178" y="119" textLength="${left - 184}" lengthAdjust="spacingAndGlyphs" filter="url(#jobBrush)">${SK[p.base].job}</text>`;
  return `<svg class="jobTop" viewBox="0 0 810 162" preserveAspectRatio="none" role="img" aria-label="${title}">
    <defs>
      <image id="jobLettering" href="${src}" width="810" height="162"/>
      <clipPath id="jobName"><rect x="165" y="15" width="${left - 165}" height="147"/></clipPath>
      <clipPath id="jobSuffix"><rect x="${right}" y="15" width="${653 - right}" height="147"/></clipPath>
      <clipPath id="jobArrow"><rect width="110" height="110"/></clipPath>
      <clipPath id="jobRays"><path d="M110 48H176V145H110Z M654 37H709V138H654Z"/></clipPath>
      <filter id="jobGreen" color-interpolation-filters="sRGB">
        <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  -1.8 0 -1.6 1.9 0"/>
        <feGaussianBlur stdDeviation=".85"/>
      </filter>
      <filter id="jobGold" color-interpolation-filters="sRGB">
        <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 -3 2.45 0"/>
      </filter>
    </defs>
    <use href="#jobLettering" clip-path="url(#jobRays)" filter="url(#jobGold)"/>
    <g filter="url(#jobGreen)">
      ${rank === 1 ? '<use href="#jobLettering" clip-path="url(#jobArrow)"/>' : ""}
      ${name}${numeral}<use href="#jobLettering" clip-path="url(#jobSuffix)"/>
    </g>
  </svg>`;
}

/** 只记录新达成的阶段。一次合成跨过两个门槛时，二转和三转各展示一页。 */
function queueGrowth(p, before) {
  for (let rank = Math.max(2, before + 1); rank <= tier(p); rank++)
    (g.growth ??= []).push({ id: p.id, rank });
}

/** 逐页确认后才移除记录。查看技能、读档均回到当前页，不再执行转职。 */
function showGrowth(done) {
  const entry = g.growth?.[0];
  if (!entry) return done?.();
  const p = unit(g, entry.id ?? entry); // 旧版战后成长记录只保存了伙伴编号。
  function next() {
    if (g?.growth?.[0] !== entry) return;
    g.growth.shift();
    if (!g.growth.length) delete g.growth;
    save();
    if (g.growth) return showGrowth(done);
    close();
    done?.();
  }
  if (!p || tier(p) < (entry.rank ?? 2)) return next();
  $("#toast").className = "";
  actions.length = keep;
  const rank = entry.rank ?? tier(p);
  jobPage(p, p.path, rank, { confirm: next });
}


// ui/formations.js
// 战斗中只显示简述，整备、图鉴和暂停页保留完整的触发条件和数值。
function formationEffect({ effect: e }, enemy = false, { brief = false } = {}) {
  const parts = [];
  const describe = (full, short) => parts.push(brief ? short : full);
  const member = enemy ? "敌人" : "伙伴", target = enemy ? "我方单位" : "敌人";
  for (const [key, label] of Object.entries({
    hp: brief ? "生命" : "生命上限", power: "攻击", rate: "攻速", walk: "移速",
  })) {
    if (e[key]) parts.push(label + "+" + e[key] + "%");
  }
  if (e.crit) describe(`暴击率增加${e.crit}个百分点`, `暴击率+${e.crit}%`);
  if (e.defense) describe(`护甲和魔抗各增加${e.defense}点`, `双防+${e.defense}`);
  if (e.cooldown) describe(`主动技能冷却缩短${e.cooldown}%`, `主动技能冷却-${e.cooldown}%`);
  if (e.shield) {
    const when = e.perWave ? "每波开始时" : "开战时";
    describe(`${when}每人获得自身生命上限${e.shield}%的护盾，持续${e.duration}秒`,
      `${e.perWave ? "每波" : "开场"}获得${e.shield}%生命护盾`);
  }
  if (e.execute)
    describe(`对生命低于50%的${target}造成的伤害提高${e.execute}%`, `对不足半血者增伤${e.execute}%`);
  if (e.heal)
    describe(`每${e.interval}秒，生命比例最低的${e.targets}人各回复自身生命上限的${e.heal}%`,
      `每${e.interval}秒治疗${e.targets}人`);
  if (e.bolt)
    describe(`每${e.interval}秒，攻击最高的${member}对离自己最近的${e.targets}个${target}各造成自身攻击${e.bolt}%的法伤`,
      `每${e.interval}秒雷击${e.targets}个目标`);
  if (e.rescue)
    describe(`每场首位受到致命伤的${member}免死，生命恢复至${e.rescue}%。其余${member}各回复自身生命上限的${e.rally}%`,
      "首次免死并全队回血");
  if (e.reach) describe(`远程${member}的普攻射程增加${e.reach}格`, `远程普攻射程+${e.reach}格`);
  if (e.firstDodge) describe(`每名${member}必定闪避本场首次直接攻击`, "每人闪避首次直接攻击");
  if (e.follow)
    describe(`${member}普攻每命中${e.every}次，对该目标追加自身攻击${e.follow}%的物伤`,
      `普攻每命中${e.every}次追加${e.follow}%物伤`);
  if (e.reflect)
    describe(`受到直接攻击后若存活，对攻击者造成相当于本次损失生命${e.reflect}%的法伤`,
      `直接受击后反弹损失生命的${e.reflect}%`);
  if (e.cleanse)
    describe(`每${e.interval}秒，每人解除最多${e.cleanse}项异常。成功解除后免疫异常${e.immunity}秒`,
      `每${e.interval}秒净化，成功后免疫异常${e.immunity}秒`);
  if (e.stun)
    describe(`${member}普攻每命中${e.every}次，击晕目标${e.stun}秒` +
      (enemy ? "" : `。对小首领持续${e.stun / 2}秒，对大首领持续${e.stun / 4}秒`),
      `普攻每命中${e.every}次，击晕目标${e.stun}秒`);
  if (e.drain)
    describe(`直接攻击命中后，攻击者回复${target}本次损失生命的${e.drain}%`, `直接攻击吸血${e.drain}%`);
  if (e.repeat)
    describe(`主动技能的${enemy ? "即时" : "首段"}效果在${e.delay}秒后再生效一次，伤害和护盾强度为${e.repeat}%，治疗强度为${healingPercent(e.repeat)}%`,
      `重复伤害和护盾${e.repeat}%，治疗${healingPercent(e.repeat)}%`);
  if (e.shred)
    describe(`每次直接命中使目标的护甲和魔抗各降低${e.shred}%，最多叠${e.stacks}层。本次攻击就能受益`,
      `直接命中降低${e.shred}%双防，最多${e.stacks}层`);
  if (e.ignite)
    describe(`全队对同一目标每累计${e.ignite}次直接命中，最后命中者对目标及其周围${e.radius}格内的${target}各造成自身攻击${e.blast}%的法伤`,
      `同一目标每被直接命中${e.ignite}次就爆炸`);
  if (e.relay)
    describe(`每次治疗后，生命比例最低的另外${e.targets}名伤员各回复实际治疗量的${e.relay}%。额外治疗不会再次触发`,
      `另有${e.targets}名伤员各获得${e.relay}%治疗量`);
  if (e.casters)
    describe(`每有${e.casters}名不同的${member}施放主动技能，全队主动技能立即冷却完毕。每场最多${e.resets}次`,
      `${e.casters}人施法后重置全队冷却，每场${e.resets}次`);
  return parts.join("，");
}

// 图鉴只展示上阵条件，实际编队仍在整备页选择。
function formationGuide(form) {
  const needs = Object.entries(form.need).map(([key, n]) => {
    switch (key) {
      case "species": return n + " 种动物";
      case "jobs": return n + " 种基础职业";
      case "same": return n + " 只同种动物";
      case "splitSpecies": return "同一种动物中至少有 2 种基础职业";
      case "pairedSpecies": return n + " 种动物各至少 2 只";
      case "pairedJobs": return n + " 种基础职业各至少 2 人";
      default: return SPEC[key] ? SPEC[key] + " × " + n : SK[key].job + " × " + n;
    }
  });
  const stages = { 5: "15～19 关", 6: "20～24 关", 7: "25～29 关", 8: "30 关及以后" };
  const bossForm = bigBossFormations.get(form.id);
  return `<h4>上阵条件 · 至少 ${form.size} 人</h4>
    <div class="guideNote guideNeeds">${needs.map((need) => `<span>${need}</span>`).join("")}</div>
    <h4>阵型效果</h4><p>${formationEffect(form)}</p>
    <p class="soft">以上条件均为最低要求。职业按基础职业计算，卡皮巴拉也算一人。全队只能启用一种阵型。</p>
    <h4>敌方出现关卡</h4><p>第 ${stages[form.size]}，敌方可随机抽到此阵型，无需满足上阵条件。</p>` +
    (bossForm ? `<h4>大首领战的敌方效果</h4><p>${formationEffect(bossForm, true)}</p>` : "");
}

// 第十关扩编的是常规席位。卡皮巴拉有独立位置，但会计入阵型人数。
function showFormationWelcome() {
  const lineup = regular(g).sort((a, b) => a.y - b.y || a.x - b.x);
  const seats = seq(g.max - 1).map(i => {
    const p = lineup[i];
    return p ? `<i data-species="${p.s}">${art("p" + p.s, "auto")}</i>` : `<i>${pawPrint}</i>`;
  });
  const hint = field(g).length < 5
    ? "多了一个位置，凑齐 <b>5 人</b> 试试吧！"
    : "多了一个位置，点「阵型」试试吧！";
  const flower = `<svg class="welcomeFlower" aria-hidden="true" viewBox="0 0 50 50">
    <g stroke="#cd9138" stroke-width="1.5" fill="#fffdf3">
      ${seq(6).map(i => `<ellipse transform="rotate(${i * 60} 25 25)" cx="25" cy="14" rx="8" ry="12"/>`).join("")}
    </g>
    <circle cx="25" cy="25" r="10" fill="#ffa927" stroke="#ab6527" stroke-width="1.4"/>
    <ellipse cx="23" cy="22" rx="5" ry="3" fill="#ffe985"/></svg>`;
  const stars = [[16,17,4.1], [24,5,2.6], [78,11,4.5], [85,21,2.55]].map(([x, y, size]) =>
    `<svg class="welcomeStar" aria-hidden="true" style="left:${x}%;top:${y}%;width:${size}cqw" viewBox="0 0 30 30">
      <path d="M15 1Q17 13 28 15Q17 17 15 29Q13 17 2 15Q13 13 15 1Z"/></svg>`);
  const card = `<span class="formationWelcome">
    ${art(luckyPortrait, "auto", "", "welcomeMascot")}${stars.join("")}
    <span class="welcomeLetter">
      ${flower}${flower}
      <strong>现在可以选择<em>阵型</em></strong>
      <span class="welcomeHint">${hint}</span>
      <span class="welcomeSeats" aria-hidden="true">${seats.join("")}<i>+1</i></span>
    </span>
    <span class="welcomeTap">轻触任意位置继续</span>
  </span>`;
  function dismiss() {
    close();
    // 避免连点报喜卡片时按到下方的开战按钮。
    gateClick = performance.now() + 200;
    view.querySelector(".formationLink").focus?.({ preventScroll: true });
  }
  view.inert = true;
  Transition.panel(`<div class="veil formationVeil" role="dialog" aria-modal="true" aria-label="现在可以选择阵型">
    <header>${btn(card, dismiss, "formationContinue")}</header>
  </div>`);
}

function formationEntry() {
  const counts = formationCounts(g);
  const active = activeFormation(g, counts);
  const ready = FORMATIONS.filter((f) => formationReady(f, counts));
  const status = active ? active.name : ready.length ? ready.length + "可选" : "5人起";
  return btn(
    art("g103", "10cqw") + "阵型<span>" + status + "</span>",
    () => formationPanel(active?.size || ready.at(-1)?.size || 5),
    "formationLink" + (ready.length ? " ready" : ""),
    "阵型，" + status,
  );
}

function chooseFormation(form) {
  if (mode !== "camp" || !formationReady(form, formationCounts(g)))
    return note("上阵条件不足");
  const remove = g.formation === form.id;
  mutate(
    () => (g.formation = remove ? null : form.id),
    (remove ? "已解除" : "已启用") + form.name,
  );
}

function formationPanel(size) {
  actions.length = keep;
  $("#toast").className = "";
  const counts = formationCounts(g);
  const active = activeFormation(g, counts);
  const labels = {
    species: "动物种类", jobs: "职业种类", same: "同种动物",
    splitSpecies: "有至少2种职业的动物", pairedJobs: "至少2人的职业", pairedSpecies: "至少2只的动物",
  };
  const tabs = [5, 6, 7, 8].map((n) => {
    const total = FORMATIONS.filter((f) => f.size === n && formationReady(f, counts)).length;
    const info = n > counts.size ? "差" + (n - counts.size) + "人" : total + "可选";
    return btn(
      `<b>${n} 人</b><span>${info}</span>`,
      () => formationPanel(n),
      "formationTab" + (total ? " ready" : ""),
      `${n}人阵型，${info}`,
      `aria-pressed="${size === n}"`,
    );
  });
  const priority = (f) => f === active ? 2 : Number(formationReady(f, counts));
  const group = FORMATIONS.filter((f) => f.size === size);
  group.sort((a, b) => priority(b) - priority(a));
  const cards = group.map((form) => {
    const ready = formationReady(form, counts);
    const selected = form === active;
    const status = selected ? svg("check") + "已启用" : ready ? "可选" : "未达成";
    const needs = Object.entries(form.need).map(([key, n]) => {
      const label = labels[key] || SPEC[key] || SK[key].job;
      const have = counts[key] || 0;
      return `<span class="${have < n ? "short" : ""}">${label} ${have}/${n}</span>`;
    });
    return btn(
      art("skills/" + form.icon, "12cqw") +
        `<span class="formationText"><span class="formationTitle"><b>${form.name}</b><span>${status}</span></span>
          <span class="formationNeed">${needs.join("")}</span>
          <span>${formationEffect(form)}</span></span>`,
      ready ? () => chooseFormation(form) : null,
      "formationCard",
      "",
      `aria-pressed="${selected}" data-formation="${form.id}"`,
    );
  });
  modal(
    "队伍阵型" + (active ? " · " + active.name : ""),
    `<div class="formationTotals">上阵 ${counts.size} 人　·　${counts.species} 种动物　·　${counts.jobs} 种基础职业</div>
     <div class="formationTabs">${tabs.join("")}</div>
     <div class="formationHint">${counts.size < size
       ? "至少上阵 " + size + " 人，还差 " + (size - counts.size) + " 人"
       : active ? "再点金色阵型可解除" : "全队只能启用一种"} · 滑动查看全部${group.length}种</div>
     <div class="formationCards" tabindex="0" aria-label="${size}人阵型列表">${cards.join("")}</div>`,
    close,
    "formationSheet",
  );
}


// ui/fusion.js
// 展示合成方案，处理技能拖换、预览和合成确认。
function fusionQuality(before, after) {
  const previous = before === after ? "" : `<span class="q${before}">${Q[before]}</span>${svg("forward")}`;
  const label = before === after ? `品质保持${Q[after]}` : `品质从${Q[before]}提升到${Q[after]}`;
  return `<div class="reviewTitle" role="img" aria-label="${label}">${previous}<span class="q${after}">${pawPrint}${Q[after]}</span></div>`;
}

// A private draft survives inspection and cancellation of the preview.
// Never store an unconfirmed arrangement in the journey or undo snapshot.
/** 创建合成草稿并展示编辑页。参数：a（主伙伴）、c（素材伙伴）、back（返回回调）。返回：无。 */
function fusion(a, c, back = close) {
  if (a === c || !canLose(g, c)) return note("请保留一名常规伙伴上阵");
  const initial = fusionRows(a, c);
  let draft = copy(initial);
  const base = fuseBase(g, a, c);
  const capacity = base.q + nativeCount(a);

  const pair = [a, c]
    .map(
      /* 生成合成伙伴卡。参数：z、i。返回：HTML 字符串。 */
      (z, i) =>
        `<div class="fusPal ${i ? "material" : ""}">${hero(z, "100%")}<div class="fusName">
          <b>${esc(z.name)}</b><span class="q${z.q}">${Q[z.q]}</span><span>Lv.${z.lv}</span>
        </div></div>`,
    )
    .join("");
  let finished = false,
    revision = 0;
  /** 在副本上试放，保证高亮与实际交换、升级和拆分遵守同一套规则。 */
  function previewDrop(from, to) {
    if (!from || !to || from.row === to.row) return;
    if (from.group !== to.group) return { err: "天赋和技能不能互换" };
    if (from.group === "trait") return { kind: "talent" };
    const [up, down] = from.row ? [to, from] : [from, to];
    const rows = copy(draft.rows);
    const err = swapFusionSkill(a, c, rows, up.i, down.i);
    if (err) return { err };
    const kind = rows[0][up.i].length === 2 ? "upgrade"
      : draft.rows[0][up.i].length === 2 ? "split"
      : to.skill ? "swap" : "place";
    return { kind, rows, upper: up.i };
  }
  /** 两个拖动方向都检查交换后进入保留栏的新技能。 */
  function meleeWarning(move) {
    if (move.kind !== "place" && move.kind !== "swap") return;
    const id = sourceSkill(a, c, move.rows[0][move.upper][0])?.id;
    if (!id || !SK[id].type.startsWith("主动") || a.skills.some(s => s.id === id)) return;
    const attack = range(base), cast = +skillRange(id, skillTier(base, id));
    if (attack >= 3 && cast < 3) return { name: SK[id].name, attack, cast };
  }
  /** 仅在松手后询问，确认前不写入草稿。 */
  function choose(move) {
    if (!move) return;
    if (move.err) return note(move.err);
    const warning = meleeWarning(move);
    if (!warning) return applyMove(move);
    const { name, attack, cast } = warning;
    const token = revision;
    const dialog = skillDialog("skillEffects", "学习" + name, "学习提示", `
      <div class="effectPaper">
        <div class="detailTitle"><h3 class="inkHeadline">${name}</h3></div>
        <div class="effectStage">普攻射程 ${attack} 格 · 技能射程 ${cast} 格</div>
        <div class="effectBody"><p class="fusWarning">此技能为近战技能，远距离时无法施放，是否继续学习？</p></div>
        <form method="dialog" class="row">
          <button class="light" value="cancel">否</button>
          <button class="paint" value="learn">是</button>
        </form>
      </div>`);
    dialog.addEventListener("close", () => {
      if (dialog.returnValue === "learn" && !finished && token === revision) applyMove(move);
    });
  }
  function applyMove(move) {
    if (move.kind === "talent") draft.talent = !draft.talent;
    else draft.rows = move.rows;
    if (move.kind === "upgrade") {
      sound("level");
      return edit(move.upper);
    }
    sound("swap");
    edit();
  }
  /** 只在草稿上方打开小窗，关闭后不重建合成页。 */
  function inspect(cell) {
    if (cell.skill) skillDetail(cell.skill.id, cell.skill.lv, cell.rank);
    else if (cell.tal) talentDetail(cell.tal);
  }
  /** 展开合成草稿。参数：无。返回：两排格子数据。 */
  function cells() {
    /** 提取随机天赋信息。参数：who（伙伴）。返回：天赋展示数据。 */
    const random = (who) => ({
      title: TAL[who.tal].name,
      tal: who.tal,
      img: talentIcon(who.tal, "100%"),
    });
    const traits = [
      [random(draft.talent ? c : a)],
      [random(draft.talent ? a : c)],
    ];
    return draft.rows.map(/* 生成技能与天赋行。参数：row、r。返回：两侧格子数据。 */ (row, r) => {
      const left = traits[r].map(/* 生成带行号的格子。参数：value、i。返回：附加位置的槽位对象。 */ (value, i) => ({
        ...value,
        row: r,
        group: "trait",
        i,
        key: r + "t" + i,
        tag: "随机天赋",
        changed: !r && draft.talent,
      }));
      const right = row
        .slice(0, Math.max(capacity, skillList(c).length))
        .map(/* 生成技能槽数据。参数：tokens、i。返回：技能展示对象。 */ (tokens, i) => {
          const parts = tokens.map(/* 读取来源技能。参数：n。返回：技能记录。 */ (n) => sourceSkill(a, c, n));
          const total = parts.reduce(/* 累加。参数：sum、s。返回：技能等级总和。 */ (sum, s) => sum + s.lv, 0);
          const skill = parts.length && {
            id: parts[0].id,
            lv: Math.min(total, 5),
          };
          const changed = !r && tokens.some(/* 检查素材引用。参数：n。返回：是否匹配。 */ (n) => n >= 6);
          return {
            row: r,
            group: "skill",
            i,
            key: r + "s" + i,
            skill,
            changed,
            rank: skill ? skillTier(r ? c : base, skill.id) : 1,
            locked: !r && ((!a.path && i === 0) || i >= capacity),
            tag: !r
              ? parts.length === 2
                ? "升级技能"
                : changed
                  ? "新增技能"
                  : "保留技能"
              : "未保留技能",
            title: skill
              ? (SK[skill.id].type.startsWith("主动") ? "主动" : "被动") +
                " · " +
                SK[skill.id].name +
                " Lv." +
                skill.lv
              : "",
            img: skill ? skillIcon(skill.id, "100%") : "",
          };
        });
      return { left, right };
    });
  }
  /** 生成技能或天赋槽。参数：cell（格子）、preview（是否预览）。返回：HTML 字符串。 */
  function slot(cell, preview = false) {
    const { key, tag, title, img, skill, locked, changed, row, i } = cell;
    const mark = locked ? '<i class="fuseLock" aria-hidden="true"></i>' : "";
    const typeHint =
      !row && a.path && cell.group === "skill" && i < 2
        ? '<i class="slotType">' + (i ? "被" : "主") + "</i>"
        : "";
    const badgeText = skill ? "<b>" + skill.lv + "</b>" : "";
    const gain = changed
      ? "<em>" + (tag === "升级技能" ? "升" : "新") + "</em>"
      : "";
    const unavailable = !row && cell.group === "skill" && i >= capacity;
    const name = skill ? SK[skill.id].name : cell.tal ? title : unavailable ? "未解锁" : "空位";
    const caption = `<span class="fusCaption" style="--letters:${name.length}">${name}</span>`;
    const label =
      (row ? "素材" : tag === "保留技能" ? "" : "保留") +
      (cell.tal ? TAL[cell.tal].q : "") +
      tag +
      " " +
      (title || (unavailable ? "未解锁" : "空位"));
    return btn(
      (img || "") + badgeText + mark + gain + typeHint + caption,
      preview && !img ? null : () => inspect(cell),
      "fusSlot" +
        (!img ? " vacant" : "") +
        (changed ? " selectedSkill" : "") +
        (unavailable ? " sealed" : ""),
      label,
      preview ? 'data-review="' + key + '"' : 'data-fuse="' + key + '"',
    );
  }
  /** 编辑和确认都展示合成结果，保留者职业与实际预览共用同一份数据。 */
  function heading(p) {
    const job = role(p);
    const leveled = a.lv !== p.lv;
    const levelLabel = leveled ? `等级从${a.lv}级提升到${p.lv}级` : `等级保持${p.lv}级`;
    const compact = leveled && p.lv >= 100 && a.q !== p.q && job.length >= 3;
    return `<div class="fusField">${backArt("story/fuse")}${pair}</div>
      <div class="fusGrowth${compact ? " compact" : ""}">
        <div class="fusJob" style="--letters:${job.length}">${badge(idOf(p), "7.4cqw")}${job}</div>
        <div class="fusLevel" role="img" aria-label="${levelLabel}">
          Lv.${a.lv}${leveled ? svg("forward") + "<b>" + p.lv + "</b>" : ""}
        </div>
        ${fusionQuality(a.q, p.q)}
      </div>`;
  }
  /** 只还原当前两名伙伴的草稿，不触碰整备页的撤销记录。 */
  function resetDraft() {
    if (finished) return;
    draft = copy(initial);
    edit();
  }
  /** 用拖放的规则试合并，满级和已合并的技能保持原状。 */
  function matchingSkills(rows) {
    const merged = copy(draft.rows);
    const upgrades = [];
    for (const donor of rows[1].right) {
      if (!donor.skill) continue;
      const target = rows[0].right.find(cell => cell.skill?.id === donor.skill.id);
      if (target && !swapFusionSkill(a, c, merged, target.i, donor.i)) upgrades.push(target.i);
    }
    if (!upgrades.length) return "";
    const token = revision;
    return btn(svg("merge") + "合并同名", () => {
      if (finished || revision !== token) return;
      draft.rows = merged;
      sound("level");
      edit(upgrades[0], upgrades.length);
    }, "fusMatch", "合并同名技能");
  }
  /** 重绘合成编辑页，合并同名技能时显示草稿中的新等级。 */
  function edit(upgradedSlot, count = 1) {
    if (finished) return;
    revision++;
    actions.length = keep;

    const rows = cells();
    // 同名升级后两个技能来源仍只占一个保留格。
    const used = rows[0].right.filter((cell) => cell.skill).length;
    const upgraded = rows[0].right[upgradedSlot]?.skill;
    const changed = draft.talent || draft.rows.some((row, r) =>
      row.some((parts, i) => parts.length !== initial.rows[r][i].length || parts[0] !== initial.rows[r][i][0]));
    const hint = count > 1 ? `已合并${count}项技能 · 拖回下排可拆分`
      : upgraded ? SK[upgraded.id].name + " 已合并至 Lv." + upgraded.lv + " · 拖回下排可拆分"
      : "轻点查看详情 · 长按拖到另一排";
    const reset = changed ? btn(svg("undo") + "重置", resetDraft, "fusReset", "重置本次调整") : "";
    const grid = rows.map(({ left, right }, i) =>
      `<div class="fuseLine ${i ? "supply" : "chosen"}">
        <strong>${i ? "素材" : "保留"}</strong>
        <div class="fusTalent">${left.map(v => slot(v)).join("")}</div>
        <div class="fusSkills"${!i && used >= capacity ? " data-full-skills" : ""}>${right.map(v => slot(v)).join("")}</div>
      </div>`).join("");
    const swap = canLose(g, a)
      ? btn(
          svg("exchange"),
          /* 交换双方身份时，按新的保留者重新计算栏位。 */
          () => {
            sound("swap");
            finished = true;
            fusion(c, a, back);
          },
          "fusSwap",
          "互换保留与素材",
        )
      : "";
    modal(
      "伙伴合成",
      heading(base) +
        swap +
        `<div class="fuseBoard">
          <div class="fuseLine fuseCaps"><span>天赋</span>
            <span>技能 <b class="skillCount" aria-live="polite">${used}/${capacity}</b></span>
            ${matchingSkills(rows)}
          </div>
          ${grid}
        </div><div class="fusTip"><div class="fusHint" aria-live="polite">${hint}</div>${reset}</div>` +
        btn("", showPreview, "artConfirm", "预览合成") +
        sceneOutline("M69 746Q73 704 119 704H324Q367 707 370 744Q369 785 322 787H115Q69 784 69 746Z"),
      /* 关闭合成面板。参数：无。返回：无。 */
      () => {
        finished = true;
        back();
      },
      "folio fusFolio",
      "tab",
    );
    afterArtwork(() => bindFusionDrag(
      rows.flatMap(/* 展开条目。参数：r。返回：两侧槽位。 */ (r) => [...r.left, ...r.right]),
      previewDrop,
      choose,
    ));
  }
  /** 校验草稿并打开确认预览。参数：无。返回：无。 */
  function showPreview() {
    if (finished) return;
    const token = ++revision;
    const r = plan(g, a, c, draft);
    if (r.err) {
      edit();
      return note(r.err);
    }
    const p = r.p,
      [top, bottom] = cells();
    const newTrait = p.sub !== a.sub;
    const lost = [...bottom.left, ...bottom.right].filter(/* 筛选含图标项。参数：v。返回：是否匹配。 */ (v) => v.img);
    const overflow = r.overflow.reduce(/* 累加。参数：sum、v。返回：数量合计。 */ (sum, v) => sum + v.amount, 0);
    actions.length = keep;
    /** 汇总有图标的槽位。参数：list（槽位列表）。返回：HTML 字符串。 */
    const icons = (list) =>
      list
        .filter(/* 筛选含图标项。参数：v。返回：是否匹配。 */ (v) => v.img)
        .map(/* 生成预览槽位。参数：v。返回：HTML字符串。 */ (v) => slot(v, true))
        .join("");
    const duplicate = p.tal === 123 && field(g).some((z) => z !== a && z !== c && z.tal === 123);
    const warnings = [];
    if (overflow) warnings.push("技能最高5级，溢出" + overflow + "级");
    if (duplicate) warnings.push("风铃大合奏重复上阵也只触发一次");
    const details = `<div class="fusReview">
      <div class="reviewLine"><strong>随机天赋</strong>${icons(top.left)}${dreamNotice(a, c, p)}</div>
      <div class="reviewLine"><strong>最终技能</strong><div class="fusReviewed">${icons(top.right)}</div></div>
      <div class="reviewLine notKept"><strong>不保留</strong><div class="fusReviewed">${icons(lost) || "无"}</div></div>
      </div><div class="fusOutcome">
        <span><b>${esc(a.name)}</b> 留队，<b>${esc(c.name)}</b> 回到旅店</span>
        ${warnings.length ? `<div class="fusAlert">${warnings.join(" · ")}</div>` : ""}
      </div>`;
    /** 取消当前合成选择。参数：无。返回：无。 */
    const cancel = () => {
      if (token === revision) edit();
    };
    /** 提交合成并处理后续转职。参数：无。返回：无。 */
    function confirm() {
      if (
        finished ||
        token !== revision ||
        unit(g, a.id) !== a ||
        unit(g, c.id) !== c
      )
        return;
      const previous = g.undo, rank = tier(a);
      snapshot();
      if (!merge(g, a.id, c.id, draft)) {
        g.undo = previous;
        return note("无法合成，请重新选择伙伴");
      }
      finished = true;
      const merged = unit(g, a.id);
      queueGrowth(merged, rank);
      sound("merge");
      const success = "合成成功 · " + merged.name + " Lv." + merged.lv;
      commit(newTrait
        ? success + "\n双动物天赋 · " + animalTalents(merged).map((s) => RACIAL[s].name).join(" ＋ ")
        : canUp(merged) ? "" : success);
      if (canUp(merged)) promote(merged, true);
    }
    modal(
      "确认合成",
      heading(p) +
        details +
        '<div class="confirmPair">' +
        lite("取消", cancel, "取消") +
        btn("确认合成", confirm, "paint", "确认") +
        "</div>",
      cancel,
      "folio fusFolio fusionPreview",
      "tab",
    );
  }
  edit();
}

/** 对比实际预览结果，避免单独推算是否获得副天赋。 */
function dreamNotice(a, c, p) {
  if (c.q !== 4) return "";
  const message = p.sub === a.sub
    ? "同种动物天赋不叠加"
    : "额外获得动物天赋 · " + RACIAL[p.sub].name +
      (a.sub != null ? "（替换原副天赋）" : "");
  return btn(
    animalTalentIcon(c.s, "8cqw", c.s === p.sub) + message,
    () => animalDetail(c.s, p),
    "dreamTrait",
    message,
  );
}

// Mouse, touch and pen share one hold timer. Cancelling an early swipe
// suppresses the synthetic click, without turning that swipe into a drag.
/** 鼠标、触屏和键盘共用落点提示。每次拿起时只试放一次，移动时只更新指向的格子。 */
function bindFusionDrag(cells, previewDrop, drop) {
  const board = layer.querySelector(".fuseBoard");
  const hint = layer.querySelector(".fusHint");
  const idleHint = hint.textContent;
  const moves = new Map();
  const instructions = {
    upgrade: "金框升级",
    place: "绿框放入",
    talent: "绿框交换天赋",
    swap: "可交换技能",
  };
  const landingHint = {
    upgrade: "松手合并升级",
    place: "松手放入空栏",
    split: "松手拆分技能",
    talent: "松手交换天赋",
    swap: "松手交换技能",
  };
  let drag, keyboard, landing, pickupHint;
  /** 按按钮标识查找槽位。参数：button（按钮）。返回：槽位或undefined。 */
  const data = (button) => cells.find(
    /* 查找对应按钮的格子。参数：v。返回：是否匹配。 */
    (v) => v.key === button?.dataset.fuse);
  function pickup(el) {
    const from = data(el);
    const kinds = new Set();
    for (const button of board.querySelectorAll("[data-fuse]")) {
      const to = data(button);
      const move = previewDrop(from, to);
      if (!move) continue;
      // 两排都能接收拖放，只有保留区显示落点标记。
      moves.set(button, move);
      if (!move.err) {
        if (to.row === 0) button.dataset.drop = move.kind;
        kinds.add(move.kind);
      }
    }
    el.classList.add("held");
    sound("pickup");
    if (!kinds.size) pickupHint = "另一排没有可用栏位";
    else if (from.row) pickupHint = [...kinds].map(kind => instructions[kind]).join(" · ");
    else if (kinds.has("split")) pickupHint = "拖到下排空栏拆分技能";
    else if (kinds.has("talent")) pickupHint = "拖到下排天赋上交换";
    else pickupHint = "拖到素材区调整技能";
    hint.textContent = pickupHint;
  }
  function release(el, target) {
    const move = moves.get(target);
    for (const button of moves.keys()) delete button.dataset.drop;
    moves.clear();
    landing?.classList.remove("landing");
    landing = null;
    el.classList.remove("moving", "held");
    el.style.translate = "";
    hint.textContent = idleHint;
    if (!target || target === el) return sound("cancel");
    // 满格时仍可把技能放到已有图标上替换或升级。空白间距和锁定空格共用提示。
    const from = data(el);
    $("#toast").className = "";
    if (from.row === 1 && from.group === "skill" && !data(target)?.skill &&
        target.closest("[data-full-skills]"))
      return note("技能数量已达上限，可替换现有技能");
    drop(move);
  }
  board.addEventListener("contextmenu", /* 阻止默认行为。参数：e。返回：无。 */ (e) => e.preventDefault());
  board.addEventListener("keydown", /* 定位交互格子。参数：e。返回：无。 */ (e) => {
    const el = e.target.closest("[data-fuse]");
    if (e.key === "Escape" && keyboard) {
      e.preventDefault();
      e.stopPropagation();
      release(keyboard);
      keyboard = null;
      return;
    }
    if (!el || e.key !== " ") return;
    e.preventDefault();
    if (drag || e.repeat) return;
    if (!keyboard) {
      if (!data(el)?.img) return;
      keyboard = el;
      pickup(el);
    } else {
      release(keyboard, el);
      keyboard = null;
    }
  });
  board.addEventListener("pointerdown", /* 开始拖动。参数：event。返回：无。 */ (event) => {
    const el = event.target.closest("[data-fuse]");
    if (drag || !event.isPrimary || event.button > 0 || !el || !data(el)?.img)
      return;
    if (keyboard) {
      release(keyboard);
      keyboard = null;
    }
    const state = (drag = {
      el,
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    });
    el.setPointerCapture(event.pointerId);
    state.timer = setTimeout(/* 检查长按状态。参数：无。返回：无。 */ () => {
      if (drag !== state || !el.isConnected || state.cancelled) return;
      state.held = true;
      pickup(el);
    }, 250);
  });
  /** 查找指针下的目标。参数：e（指针事件）。返回：目标元素或空值。 */
  const target = (e) =>
    document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-fuse], [data-full-skills]");
  board.addEventListener("pointermove", /* 更新拖动位置。参数：e。返回：无。 */ (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (!drag.held) {
      if (Math.hypot(dx, dy) > 10) drag.cancelled = true;
      return;
    }
    drag.el.classList.add("moving");
    const dest = target(e);
    const kind = moves.get(dest)?.kind;
    const next = kind ? dest : null;
    if (next !== landing) {
      landing?.classList.remove("landing");
      landing = next;
      if (landing?.dataset.drop) landing.classList.add("landing");
      hint.textContent = kind ? landingHint[kind] : pickupHint;
    }
    drag.el.style.translate = dx + "px " + dy + "px";
  });
  /** 结束拖动并处理放置。参数：e（指针事件）。返回：无。 */
  function finish(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const { el, timer, held, cancelled } = drag;
    clearTimeout(timer);
    drag = null;
    if (!held && !cancelled) return;
    gateClick = performance.now() + 180;
    if (held) release(el, e.type === "pointerup" ? target(e) : null);
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
    board.addEventListener(type, finish);
}


// ui/market.js
// 展示商店、道具和奇遇选项，处理玩家选择。
// 召唤只比较普通盘。使用临时行囊，预览和换物确认都不修改旅程或随机流。
function itemHint(n, replace, choice) {
  if (!g?.team) return "";
  const party = field(g);
  const removed = Array.isArray(replace) ? replace : [replace];
  const items = g.items.filter(id => !removed.includes(id) && id !== n);
  if ((n === 91 && items.includes(111)) || (n === 111 && items.includes(91)))
    return "两件同带 · 补线伙伴初始等级加4，保留免费补摇与原有保底资格";
  if (n === 107) return "当前常规空位 " + (g.max - regular(g).length) + " 个";
  if (n === 109) {
    const full = party.filter((p) => p.q < 2).length, half = party.filter((p) => p.q === 2).length;
    return `当前上阵 · 全额${full}人 · 半额${half}人 · 无加成${party.length - full - half}人`;
  }
  if (n === 117) {
    const { count, bonus } = ensembleBonus(g);
    return `当前上阵${count}种 · 攻击和攻速各提高${bonus}%`;
  }
  if (n === 119)
    return "当前可回响 " + party.filter((p) => echoSkills(p).length).length + " 人 · 原目标倒下可改选";
  if (((n === 18 && items.includes(102)) || (n === 102 && items.includes(18))) &&
      party.some((p) => p.base === "H0"))
    return "两件同带 · 牧师在场时快递壶的基础回复为攻击的19%，再计算治疗加成";
  if (n === 102) return party.some((p) => p.base === "H0") ? "已有牧师上阵" : "当前缺少牧师";
  const group = choice || (n >= 61 && n <= 88 && (n - 61) % 3 === 0 ? GROUPS[(n - 61) / 3]
    : n === 92 || n === 112 ? [7] : n === 93 ? g.room : n === 113 && g.star != null ? [g.star] : null);
  if (group?.length) {
    const before = weights({ ...g, items });
    const after = weights({ ...g, items: [...items, n],
      room: n === 93 ? group : g.room, star: n === 113 ? group[0] : g.star });
    const pct = (x) => +(x * 100).toFixed(2) + "%";
    return "普通单格 · " + group.map((s) => SPEC[s] + pct(before[s]) + " → " + pct(after[s])).join("、");
  }
  if (n <= 54 || [62, 65, 68, 71, 74, 77, 80, 83, 86, 89, 122, 123].includes(n))
    return "当前适用 " + party.filter((p) => itemApplies(n, p, g, party)).length + " 人";
  return "";
}

/** 显示道具详情。参数：n（道具编号）。返回：HTML 字符串。 */
function itemInfo(n, replace) {
  const { q, name, desc } = ITEM[n];
  const chosen = n === 93 ? g?.room : n === 113 && g?.star != null ? [g.star] : null;
  const selection = chosen?.length ? "<small>已选 · " + chosen.map((s) => SPEC[s]).join("、") + "</small>" : "";
  const hint = itemHint(n, replace);
  return rarityRow(q, itemIcon(n, "12cqw", false), IQ[q] + " · " + name, desc,
    selection + (hint ? "<small>" + hint + "</small>" : ""));
}
/** 打开物种多选面板。参数：count（需要数量）、done（完成回调）、selected（已选物种）。返回：无。 */
function chooseSpecies(count, done, selected = [], back = close, replace) {
  const id = count === 2 ? 93 : 113;
  const hint = selected.length === count ? itemHint(id, replace, selected) : "";
  modal(
    ITEM[id].name + " · 选取 " + count + " 种动物",
    `<div class="grid4">${seq(7)
      .map(/* 生成物种按钮。参数：i。返回：HTML 字符串。 */ (i) =>
        btn(
          draw("front", i, "14cqw") + SPEC[i],
          /* 切换选中状态。参数：无。返回：无。 */
          () => {
            let s = selected.filter(/* 筛选非当前物种。参数：v。返回：是否匹配。 */ (v) => v !== i);
            if (s.length === selected.length)
              s = [...s.slice(1 - count || s.length), i];
            chooseSpecies(count, done, s, back, replace);
          },
          "choice " + (selected.includes(i) ? "active" : ""),
          SPEC[i],
        ),
      )
      .join("")}</div>` +
      (hint ? "<p>" + hint + "</p>" : "") +
      btn("确定", selected.length === count ? /* 提交物种。参数：无。返回：完成回调的结果。 */ () => done(selected) : null),
    back,
  );
}

/** 处理道具领取和替换。参数：id（道具编号）、done（完成回调）、back（返回回调）。返回：无。 */
function selectItem(id, done, back = close, ending = "") {
  chooseItems([id], (discard, targets) => {
    if (discard.includes(id)) return back();
    const ss = targets[id] || [];
    if (!done(discard[0], ss[0])) return note("无法放进行囊，请重新选择");
    g.undo = null;
    if (id === 93) g.room = ss;
    sound("coin");
    commit((ending ? ending + "\n" : "") + "收下了" + ITEM[id].name);
  }, back);
}

// 新旧道具一起选，只有确认保留的道具才需要指定动物。返回时保留丢弃选择。
function chooseItems(incoming, done, back) {
  const pool = [...g.items, ...incoming];
  const excess = pool.length - BAG_LIMIT;
  let discard = [];
  function collect() {
    const special = incoming.filter(id => !discard.includes(id) && itemSpeciesCount(id));
    function assign(i, targets, previous) {
      if (i === special.length) return done(discard, targets);
      const id = special[i];
      function pick(selected) {
        chooseSpecies(itemSpeciesCount(id), species =>
          assign(i + 1, { ...targets, [id]: species }, () => pick(species)),
          selected, previous, discard);
      }
      pick([]);
    }
    assign(0, {}, excess > 0 ? show : back);
  }
  if (excess <= 0) return collect();

  function show(focus = incoming[0]) {
    actions.length = keep;
    const cards = pool.map(id => {
      const { name, desc, q } = ITEM[id];
      const selected = discard.includes(id);
      function toggle() {
        if (selected) discard = discard.filter(n => n !== id);
        else if (excess === 1) discard = [id];
        else if (discard.length < excess) discard = [...discard, id];
        else note("请先取消一件已选道具");
        show(id);
      }
      return btn(
        itemIcon(id, "13cqw", false) + `<span>${name}</span>` +
          (incoming.includes(id) ? "<b>新</b>" : "") + (selected ? "<em>丢弃</em>" : ""),
        toggle, "discardItem " + rarityFrame(q), "丢弃" + name,
        `aria-pressed="${selected}" aria-description="${incoming.includes(id) ? "新道具，" : ""}${IQ[q]}，${esc(desc)}" style="--letters:${name.length}"`,
      );
    }).join("");
    const cancelBuy = mode === "shop" && discard.includes(incoming[0]);
    modal(
      `行囊已满 · 请选择 ${excess} 件丢弃`,
      `<div class="discardGrid">${cards}</div>` +
        `<div class="discardInfo">${itemInfo(focus)}</div>` +
        line(lite("取消", back), btn(cancelBuy ? "取消购买" : `确认丢弃 ${discard.length}/${excess}`,
          discard.length === excess ? collect : null)),
      back, "discardSheet",
    );
  }
  show();
}

/** 组装商店页面。参数：无。返回：HTML 字符串。 */
function shop() {
  /** 生成货位按钮。参数：i（货位下标）。返回：HTML 字符串。 */
  function goods(i) {
    const n = g.stock[i],
      cls = "displayItem slot" + i;
    if (!n)
      return btn(
        "<strong>" + (i < g.stock.length ? "已售出" : "暂无商品") + "</strong>",
        null,
        cls + " soldItem",
      );
    const { q, name } = ITEM[n], cost = purchasePrice(g, n);
    return btn(
      itemIcon(n, "22.5cqw") +
        '<strong style="--letters:' +
        name.length +
        '">' +
        name +
        '</strong><span class="askPrice">' +
        (cost ? gold(cost) : `<s>${PRICE[q]}</s>免费`) +
        "</span>",
      /* 确认购买。参数：无。返回：无。 */
      () =>
        ask("购买道具", itemInfo(n), cost ? gold(cost) + " 购买" : "免费领取", /* 根据余额处理购买。参数：无。返回：无。 */ () =>
          g.gold < cost
            ? note("金币不足")
            : selectItem(n,
              /* 提交购买。参数：replace、star。返回：是否购买。 */
              (replace, star) => purchase(g, i, replace, star)),
        ),
      cls,
      IQ[q] + " · " + name + " · " + (cost ? cost + " 金币" : "免费"),
    );
  }
  /** 刷新货架，沿用原有的费用、刷新券和次数限制。 */
  const refresh = () => {
    if (!restock(g)) return note("金币不足");
    sound("coins");
    paint();
  };
  const available = g.refresh < 3;
  const cost = refreshCost(g);
  return (
    backArt("story/merchant") +
    btn("", previousPage, "stallBack", "返回上一级") +
    sceneOutline("M46 8L21 8L6 24L24 40L29 33L23 27L47 25Z") +
    btn(
      gold(g.gold),
      bag,
      "stallGold",
      "金币 " + g.gold + " · 行囊 " + g.items.length + "/" + BAG_LIMIT,
    ) +
    (g.shopGift === "ready" ? '<strong class="stallOffer" role="status">下一次购买免费</strong>'
      : eligible("shop") ? itemAdButton("shop", "stallOffer") : "") +
    seq(4).map(goods).join("") +
    btn("", hub, "stallLeave", "离开摊位") +
    sceneOutline("M111 756Q114 719 153 721L299 722C341 726 342 783 298 788L142 788Q111 785 111 756Z") +
    btn(
      (available ? (cost ? "刷新 " + gold(cost) : "免费刷新") : "已达上限") +
        "<small>" +
        g.refresh +
        "/3 · 券 " +
        g.tickets +
        "</small>",
      available ? refresh : null,
      "stallRefresh",
      (available ? (cost ? "刷新 " + cost + " 金币" : "免费刷新") : "刷新已达上限") +
        ` · 已刷新 ${g.refresh}/3 · 刷新券 ${g.tickets}`,
    ) +
    btn(
      icon(10, "6.4cqw") + "<small>行囊 " + g.items.length + "/" + BAG_LIMIT + "</small>",
      bag,
      "stallBag",
      "行囊",
    )
  );
}
/** 组装奇遇页面。参数：无。返回：HTML 字符串。 */
function eventPage() {
  const event = world(g).events[g.event];
  const painting = g.map === 1
    ? '<span class="innPlaque">' + INNS[g.lodge] + "</span>"
    : `<img class="talePainting" src="art/story/tale${g.map}.webp" alt="${world(g).name}">`;
  const buttons = event.choices.map((choice, i) => {
    const o = eventOffer(g, i);
    const why = g.gold < o.cost ? `还差${o.cost - g.gold}金币` : "";
    const label = [choice.action, o.summary, why].filter(Boolean).join(" · ");
    return btn(
      `<span>${esc(choice.action)}</span><small>${o.goods ? rarityLabel(o.item, o.summary) : esc(o.summary)}</small>` +
        (why ? `<small>${why}</small>` : ""),
      why ? null : () => resolveOffer(i, o),
      "taleOption opt" + i,
      label,
    ) + sceneOutline(i === 0
      ? "M30 580Q34 537 84 536H377Q424 540 421 584Q418 623 376 622H76Q31 618 30 580Z"
      : "M32 675Q37 634 83 634H383Q429 637 425 681Q420 718 379 718H77Q33 715 32 675Z");
  }).join("");
  return (
    backArt("story/event") + painting +
    `<h2 class="taleTitle" style="--sz:${Math.min(10, 53 / event.name.length)}cqw">${esc(event.name)}</h2>
     <div class="taleQuestion">${esc(event.story)}</div>` +
    btn("", previousPage, "taleBack", "返回上一级") +
    sceneOutline("M10 48L15 20Q17 6 33 14L73 11Q91 10 86 28L80 60Q78 71 61 65L17 69Q0 66 10 48Z") +
    buttons +
    `<div class="taleFin">${gold(g.gold)}　${world(g).name} · 旅途奇遇</div>`
  );
}
/** 结算奇遇选项。参数：right（是否右侧）、o（分支方案）。返回：无。 */
function resolveOffer(right, o) {
  /** 处理奇遇赠礼目标。参数：p（伙伴）。返回：无。 */
  function pickGift(p) {
    if (!o.goods) {
      const before = g.team.map(p => [p, tier(p)]);
      if (triggerEvent(g, right, p?.id)) {
        for (const [member, rank] of before) queueGrowth(member, rank);
        sound("reward");
        commit(o.ending + "\n" + o.summary);
      }
      return;
    }
    modal(
      o.cost ? "选择道具 · 花" + o.cost + "金币" : "选择道具",
      stack(
        o.goods
          .map(/* 生成礼物按钮。参数：n。返回：HTML 字符串。 */ (n) =>
            btn(
              itemInfo(n),
              /* 选择礼物。参数：无。返回：无。 */
              () => selectItem(
                n,
                replace => triggerEvent(g, right, p?.id, n, replace),
                close,
                o.ending,
              ),
              "itemChoice",
            ),
          )
          .join(""),
      ),
    );
  }
  if (o.targets) modal("选择伙伴", "<p>" + esc(o.summary) + "</p>" + roster(o.targets, pickGift));
  else pickGift();
}


// ui/innBench.js
// 头部绕衣领转动，手脚和小道具各有独立支点。绝对坐标与 PLACES 的 450 × 800 标注一致。
const innSeats = (() => {
  const dog = [0, ["laugh", 86, 466,
    "M47 435Q37 422 45 407L67 416L77 414Q78 384 98 400L104 415L116 427Q140 449 110 465Q90 460 58 471L43 463Z"],
    ["kick", 98, 552, "M82 552Q91 539 108 547L119 570Q150 570 122 598Q105 611 91 581Z"]];
  const bunny = [2, ["sniff", 219, 479,
    "M194 441Q136 430 148 416Q156 404 201 427Q163 389 198 398Q215 404 223 432Q258 441 240 470L225 481L190 478Q179 454 194 441Z"],
    ["kick", 229, 530, "M211 538Q219 519 238 527L249 534Q263 544 248 560Q233 574 224 553Z"]];
  const fox = [4, ["tilt", 341, 484,
    "M305 445L278 439Q254 443 275 424Q282 387 330 405L341 418Q396 388 388 438L374 452Q372 481 347 484L315 491L303 485Q260 491 281 461Z"],
    ["wave", 382, 469, "M377 457L391 451L412 439Q424 437 412 453Q414 461 403 461L388 475Z"]];
  const orange = ["fruit", 205, 415, "M191 414Q183 404 195 398L181 393L198 394Q209 381 218 389L207 396Q226 394 216 411Z"];
  const harbor = [
    [1, ["tilt", 85, 473, "M44 434L39 400L76 407L100 387L118 409Q161 429 127 469L99 469L80 479Q30 480 35 453Z"],
      ["tail", 52, 528, "M44 535L25 522Q0 532 2 495Q12 456 55 478L62 501Z"]],
    [7, ["doze", 214, 469, "M174 437Q161 412 190 414L223 409Q251 399 260 426Q268 463 232 473L190 466L172 469Z"], orange],
    [5, ["laugh", 339, 472, "M297 449L269 449L291 431L295 422L278 424Q293 389 311 397Q329 394 329 411Q366 404 374 446Q379 476 340 474L319 484Q282 495 284 463Z"],
      ["wave", 389, 472, "M381 469L387 451L373 425Q388 421 402 445Q421 440 418 469L406 462Q406 481 389 481Z"]],
  ];
  const redWolf = ["laugh", 217, 468,
    "M185 452Q149 474 165 443L141 453L160 423L134 421L166 410L151 406Q184 381 209 410L220 418L222 405L243 423L255 439Q273 443 249 465L234 473L207 461L172 480Z"];
  const campfire = [
    dog,
    [3, redWolf, ["wave", 258, 488, "M255 483L271 441L268 427L287 432L283 447L276 446L266 493Z"]],
    [6, ["tilt", 346, 481, "M298 439Q295 417 329 421Q339 402 355 418Q382 412 392 437Q431 481 392 484L379 471L355 482L327 478L307 461Z"],
      ["toast", 316, 513, "M282 496L302 485L306 477L338 478L339 516L304 517L293 524Z"]],
  ];
  const library = [
    [2, ["sniff", 107, 485, "M79 446Q14 434 26 418Q36 404 77 425Q49 391 79 398Q102 402 111 434Q148 436 140 466L124 482L89 490Q68 480 79 446Z"],
      ["kick", 109, 539, "M97 547Q104 525 129 538L141 555Q127 589 111 578Z"]],
    [4, ["tilt", 229, 489, "M173 458L155 440Q132 440 151 425Q161 385 218 417Q290 400 262 456Q264 483 234 491L194 489Q131 484 173 458Z"],
      ["read", 242, 530, "M211 480L245 489L284 473L284 521L242 537L211 526Z"]],
    [5, ["laugh", 330, 484, "M285 445L270 445L281 429L275 424Q291 395 315 407L329 429Q362 418 369 456Q367 492 330 484Q293 506 286 480L293 461Z"],
      ["wave", 373, 478, "M359 473L373 455Q363 428 391 441Q405 454 385 462L375 488Z"]],
  ];
  const bridge = [
    [1, ["tilt", 93, 484, "M47 450L37 417L88 422L104 402L117 421Q166 440 130 478L104 484L61 493Z"],
      ["tail", 54, 541, "M44 549Q24 538 31 505L12 507Q17 456 53 477L64 501Z"]],
    [5, ["laugh", 217, 475, "M169 450L152 458L160 430L153 427Q172 388 193 402L201 416Q240 409 259 436Q276 468 241 479L206 477Q187 499 167 477Z"],
      ["toast", 245, 514, "M217 510L220 492L240 490L250 481Q290 476 277 505L266 515Z"]],
    [7, ["doze", 335, 471, "M294 445Q279 421 301 426L333 421L358 417Q387 420 376 460L362 473L320 469L289 475Z"],
      ["toast", 355, 503, "M331 495L344 483L348 473L371 472L388 489L383 509L345 511Z"]],
  ];
  const teaHouse = [
    [0, ["laugh", 85, 450, "M49 422L44 390L72 398L83 378L100 384L108 404Q152 427 115 451Q94 447 54 456L43 439Z"],
      ["toast", 139, 474, "M120 451L152 451L155 475L130 479L122 470Z"]],
    [6, ["tilt", 219, 460, "M167 428Q163 400 181 394L209 395Q224 383 238 397Q269 402 263 421L251 434L260 450L234 458L200 461L171 473L155 452Z"],
      ["toast", 265, 480, "M247 458L279 455L287 478L267 488L248 481Z"]],
    [7, ["doze", 339, 464, "M305 435Q288 415 316 414L363 409Q393 414 384 448L365 467L336 460L301 466Z"],
      ["toast", 392, 477, "M370 476L381 454L403 454L412 471L408 487L382 484Z"]],
  ];
  const forge = [
    [0, dog[1], ["kick", 100, 560, "M83 566Q96 542 112 559L123 578Q145 586 120 614Q97 625 87 591Z"]],
    [3, redWolf, ["read", 261, 512, "M240 478L246 454L264 445L250 438Q271 415 297 451L302 486L277 509L258 519L246 514Z"]],
    [6, ["tilt", 352, 485, "M306 439Q300 417 346 420Q356 404 373 424Q408 421 411 454L420 483L404 492L385 479L360 486L326 483Z"],
      ["kick", 332, 565, "M310 552Q333 538 354 557L355 589Q340 610 321 591Z"]],
  ];
  const stargazers = [
    [1, ["tilt", 97, 489, "M41 450L39 420L74 427L113 404L125 432Q172 461 119 485L85 491L48 499Z"],
      ["read", 111, 517, "M106 481L156 472L142 521L103 530Z"]],
    [7, ["doze", 222, 479, "M181 449Q162 426 190 433L235 426Q266 420 262 460L248 484L206 477L180 482Z"],
      ["fruit", 216, 427, "M200 429Q195 414 211 410L205 405L219 407L235 402L223 412Q234 413 228 427Z"]],
    [5, ["laugh", 346, 485, "M306 453Q298 420 335 414Q378 407 393 449Q422 478 383 492L367 485L326 487L302 475Z"],
      ["kick", 338, 546, "M318 535Q332 528 348 544L339 579Q322 600 315 581Z"]],
  ];
  const kites = [
    [5, ["laugh", 96, 479, "M52 448L29 455L46 427L35 429Q52 382 87 405L97 418Q134 411 138 457Q136 483 100 481Q79 500 52 483Z"],
      ["wave", 150, 477, "M141 471L144 456L136 433L147 432L153 441L162 431L175 435L159 457L159 482Z"]],
    bunny,
    [1, ["tilt", 350, 483, "M318 446L323 411L352 428L392 414L400 447L406 474L382 489L352 481L320 484Q293 466 318 446Z"],
      ["tail", 390, 524, "M388 500Q426 454 436 508L419 501Q423 541 391 542Z"]],
  ];
  const picnic = [dog, bunny, fox];
  return [picnic, picnic, harbor, picnic, campfire, library, bridge, teaHouse, forge, stargazers, kites];
})();

// 从左到右，每位伙伴各有一句招呼，下一位接话。
const innChats = [
  [["准备好啦？", "随时出发！"], ["走哪条路？", "跟我来！"], ["往那边走！", "汪！出发！"]],
  [["刚出炉的！", "好香呀！"], ["去看风车？", "我带路！"], ["还有面包吗？", "给你留了！"]],
  [["找到港口啦", "先歇会儿…"], ["橘子别掉呀", "我接得住！"], ["坐船去吗？", "我看地图！"]],
  [["谁的信呀？", "是给你的！"], ["一起寄信吧", "我来贴邮票"], ["信鸽回来啦", "汪！接信！"]],
  [["烤好了吗？", "再等一小会"], ["尝尝棉花糖", "趁热吃！"], ["围炉暖暖？", "这就来！"]],
  [["讲个故事吧", "从前呀…"], ["猜猜结局？", "找到宝藏！"], ["还想听吗？", "再讲一页！"]],
  [["过桥去吗？", "我先探路！"], ["香蕉分一半", "谢谢啦"], ["桥在晃呢", "抓紧我！"]],
  [["茶泡好啦", "闻到啦！"], ["竹叶真香", "再来一杯"], ["慢慢喝呀", "好烫好烫！"]],
  [["新盾结实吗？", "让我瞧瞧！"], ["头盔合适吗？", "威风极了！"], ["轮到谁啦？", "我！我！"]],
  [["信上说什么？", "今晚有流星"], ["许个愿吧", "香蕉吃不完"], ["月亮睡了吗？", "嘘，还没呢"]],
  [["风来啦！", "我放线！"], ["再高一点？", "慢慢松手！"], ["飞过屋顶啦", "追上去！"]],
];

function benchButtons(lodge) {
  return innSeats[lodge].map(([s], i) => {
    const [x, y] = PLACES[lodge].faces[i];
    return positioned("", () => greetBench(lodge, i), "和" + SPEC[s] + "打招呼",
      x / 4.5, y / 8, 24, 12, "benchFriend", `data-friend="${i}"`);
  }).join("") + '<div class="innTalk" aria-live="polite"></div>';
}

// 主动回应的两次转角和抬起幅度。空闲动作继续在内层画布上播放。
const benchGestures = {
  laugh: [-6, 5, -4], sniff: [7, -5, -2], tilt: [-7, 4, -2],
  doze: [5, -6, 3], kick: [-13, 8, -4], wave: [12, -10, -4],
  tail: [14, -10, -3], fruit: [-13, 9, -11], read: [-6, 5, -6], toast: [-5, 3, -10],
};

/** 回应只作用于当前画面的关节和气泡，连续轻触可直接打断上一轮招呼。 */
function greetBench(scene, i) {
  const next = (i + 1) % 3, talk = view.querySelector(".innTalk");
  const lines = innChats[scene][i];
  const voice = (seat) => sound("cheer_" + innSeats[scene][seat][0] + "_" + (1 + Math.floor(Math.random() * 5)));
  voice(i);
  if (reduce()) {
    note(lines.join("　"));
    return;
  }
  // 接话声跟随第二个气泡。离开或连点时移除旧气泡，无需保留定时器。
  talk.onanimationstart = (event) => {
    if (event.target === talk.lastElementChild && !view.inert && !reduce()) voice(next);
  };
  talk.innerHTML = [i, next].map((seat, k) => {
    const left = view.querySelector(`[data-friend="${seat}"]`).style.left;
    return `<span style="left:${left}">${lines[k]}</span>`;
  }).join("");
  const pose = (r, y) => `translateY(${y}%) rotate(${r}deg)`;
  for (const joint of view.querySelectorAll(".innJoint[data-seat]")) {
    for (const a of joint.getAnimations()) a.cancel();
    const seat = +joint.dataset.seat;
    const responding = seat === i || seat === next;
    const [a, b, lift] = responding ? benchGestures[joint.dataset.motion] : [3 * Math.sign(i - seat), 0, -1];
    joint.animate([
      { transform: "none" },
      { transform: pose(a, lift) },
      { transform: pose(b, -lift * .26) },
      { transform: pose(a * .68, lift * .62) },
      { transform: "none" },
    ], { duration: responding ? 960 : 720, delay: seat === i ? 0 : seat === next ? 640 : 250, easing: "ease-in-out" });
  }
}


// ui/innMotion.js
// 新版旅店与集市共用 450 × 800 原画坐标，挂签不会改变房屋或伙伴的位置。
const roofFlag = ["pennant", 136, 91, "M136 85Q153 78 175 91L154 91L166 98L136 101Z"];
const innDecor = [
  [roofFlag],
  [["mill", 270, 112,
    "M262 105L215 47L253 29L269 101L332 44L354 78L281 114L335 178L299 198L267 124L259 159L235 140L257 117Z"]],
  [["lantern", 255, 121, "M255 121L266 144L256 163L245 145Z"]],
  [["soar", 375, 78, "M345 43L369 67L392 64L396 72L411 86L384 94L380 86L358 102L344 90L366 89L350 73Z"]],
  [["flame", 298, 372, "M285 371L292 352L296 361L301 349L305 359L310 371Z"]],
  [roofFlag, ["soar", 379, 77, "M344 56L384 39L392 59L411 69L406 90L389 90L393 106L365 116L344 100L355 90L364 79L346 72Z"]],
  [["vine", 113, 21, "M92 22L130 18L126 71L117 59L109 82L102 55L90 68Z"]],
  [["lantern", 131, 246, "M131 247Q98 273 129 288L128 312L135 312L134 288Q163 275 131 247Z"],
    ["lantern", 291, 253, "M291 253Q266 275 289 291L288 311L294 311L294 291Q317 279 291 253Z"]],
  [["pennant", 78, 67, "M78 60Q94 56 108 69L129 72L109 79L78 76Z"],
    ["pennant", 242, 119, "M242 111Q259 108 279 128L261 130L242 124Z"]],
  [roofFlag],
  [roofFlag, ["soar", 383, 70, "M371 42L405 29L417 60L386 72L362 98L337 94L367 72L344 74L356 65L384 67Z"]],
];

// 用完整的右上叶片围绕轮轴拼装风车，遮挡处由屋檐裁切。
function millRotor(image) {
  const rotor = document.createElement("canvas");
  rotor.width = rotor.height = 400;
  const c = rotor.getContext("2d");
  c.setTransform(2, 0, 0, 2, 200, 200);
  for (let i = 0; i < 4; i++) {
    c.save();
    c.clip(new Path2D("M0 0L9 -7L61 -69L85 -34L11 0Z"));
    c.drawImage(image, -270, -112, 450, 800);
    c.restore();
    c.rotate(Math.PI / 2);
  }
  c.beginPath();
  c.arc(0, 0, 10, 0, 2 * Math.PI);
  c.clip();
  c.drawImage(image, -270, -112, 450, 800);
  return rotor;
}

// 封面与旅店共用。按各自原画的标注尺寸裁切，保持原图分辨率，离线运行也不读取像素。
function paintedPiece(image, [kind, ax, ay, d], width, height, k = 1, dx = 0, dy = 0) {
  const sx = image.naturalWidth / width, sy = image.naturalHeight / height;
  const points = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)];
  const xs = points.map((p) => (dx + k * p[1]) * sx);
  const ys = points.map((p) => (dy + k * p[2]) * sy);
  const x = Math.floor(Math.min(...xs)) - 3, y = Math.floor(Math.min(...ys)) - 3;
  const w = Math.ceil(Math.max(...xs)) - x + 3, h = Math.ceil(Math.max(...ys)) - y + 3;
  const shape = new Path2D(d);
  const piece = document.createElement("span");
  piece.className = kind;
  piece.style.cssText = `left:${x / image.naturalWidth * 100}%;top:${y / image.naturalHeight * 100}%;width:${w / image.naturalWidth * 100}%;height:${h / image.naturalHeight * 100}%;transform-origin:${((dx + ax * k) * sx - x) / w * 100}% ${((dy + ay * k) * sy - y) / h * 100}%`;
  const part = document.createElement("canvas");
  part.width = w;
  part.height = h;
  const c = part.getContext("2d");
  c.setTransform(sx * k, 0, 0, sy * k, dx * sx - x, dy * sy - y);
  c.lineJoin = "round";
  c.lineWidth = 2;
  c.fill(shape);
  c.stroke(shape);
  c.globalCompositeOperation = "source-in";
  c.resetTransform();
  c.drawImage(image, -x, -y);
  piece.append(part);
  return { piece, part, x, y, w, h };
}

function innPiece(image, layer, spec, seat, dy) {
  const cut = paintedPiece(image, spec, 450, 800, 1, 0, dy);
  const { piece } = cut, kind = spec[0];
  piece.className = "innJoint " + kind;
  if (seat != null) {
    piece.dataset.seat = seat;
    piece.dataset.motion = kind;
  }
  if (kind === "mill") {
    piece.style.cssText = "left:37.778%;top:1.5%;width:44.444%;height:25%;transform-origin:center";
    piece.replaceChildren(millRotor(image));
  }
  layer.append(piece);
  return cut;
}

// 沿轮廓向内延伸相邻的底色，给摆动中的耳朵、脚尖等留出空间，避免原来的轮廓重影。
function paintedBackdrop(image, pieces, regions = pieces) {
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const c = canvas.getContext("2d");
  c.drawImage(image, 0, 0);
  c.globalCompositeOperation = "destination-out";
  for (const { part, x, y } of pieces) c.drawImage(part, x, y);
  c.globalCompositeOperation = "destination-over";
  // 从细到粗逐级补色，让轮廓内侧平滑过渡，不复制整块相邻纹理。
  const patch = document.createElement("canvas");
  for (const { x, y, w, h } of regions) {
    const pad = 14, width = w + pad * 2, height = h + pad * 2;
    const p = patch.getContext("2d");
    for (let step = 4; step <= Math.min(width, height, 128); step *= 2) {
      patch.width = Math.ceil(width / step);
      patch.height = Math.ceil(height / step);
      p.imageSmoothingQuality = "high";
      p.drawImage(canvas, x - pad, y - pad, width, height, 0, 0, patch.width, patch.height);
      c.drawImage(patch, x - pad, y - pad, width, height);
      c.drawImage(patch, x - pad, y - pad, width, height);
    }
  }
  c.drawImage(image, 0, 0);
  return canvas;
}

function innStage(image, lodge) {
  if (!image.isConnected || !image.naturalWidth) return;
  const layer = document.createElement("div");
  layer.className = "innMotion";
  layer.setAttribute("aria-hidden", "true");
  const parts = [];
  const add = (spec, seat, dy = 0) => parts.push(innPiece(image, layer, spec, seat, dy));
  const { bell } = PLACES[lodge];
  add(["clapper", 77, 212,
    "M71 214L84 214L85 225Q110 213 114 237L109 246L121 270L111 265L111 278L117 306Q118 318 86 321Q75 333 65 320Q27 318 37 299L44 275L40 269L31 274L42 248Q26 226 55 223L72 227Z"],
    null, bell[1] - 326);
  for (const deco of innDecor[lodge]) add(deco);
  innSeats[lodge].forEach(([, head, prop], seat) => {
    add(head, seat);
    add(prop, seat);
  });
  layer.prepend(paintedBackdrop(image, parts));
  layer.insertAdjacentHTML("beforeend", innLights(lodge));
  image.after(layer);
}

// 设置缩略图只显示原画。切换昼夜后按新图重建动画，已离开的页面不会再装配。
function mountInn() {
  const host = view.querySelector(".innPainting");
  if (!host?.dataset || reduce()) return;
  const image = host.querySelector(".innScene > .backArt");
  const start = () => {
    if (!reduce() && !image.nextElementSibling?.classList.contains("innMotion"))
      innStage(image, +host.dataset.lodge);
  };
  if (image.complete) start();
  else image.addEventListener("load", start, { once: true });
}

/** 灯火与环境细节在画布上方、夜色滤层下方，与按钮分开。 */
function innLights(lodge) {
  const lights = [];
  function dot(type, x, y, size) {
    lights.push(`<i class="${type}" style="left:${x / 4.5}%;top:${y / 8}%;width:${size / 4.5}%;animation-delay:-${(lights.length * .73).toFixed(2)}s"></i>`);
  }
  const { bell, door } = PLACES[lodge];
  lights.push('<span class="innButterfly"></span>');
  for (const x of [131, 189, lodge === 7 ? 291 : lodge === 3 ? 268 : 257])
    dot("lampGlow", x, door[1] - 30, 49);
  dot("innGleam", 81, bell[1] - 85, 15);
  if ([0, 2, 3, 4, 6, 9, 10].includes(lodge)) {
    for (let i = 0; i < 3; i++) dot("woodSmoke", 195, lodge === 2 || lodge === 3 ? 110 : 134, 21);
  }
  if (lodge === 4 || lodge === 8) {
    for (let i = 0; i < 5; i++) dot("ember", (lodge === 4 ? 292 : 200) + i * 3, lodge === 4 ? 367 : 333, 3);
  }
  if ([0, 4, 5, 6, 8, 9, 10].includes(lodge)) {
    for (let i = 0; i < 3; i++) dot("cascade", 405 + i * 4, 229, 1.6);
  }
  if (lodge === 9 || lodge === 5)
    for (let i = 0; i < 5; i++) dot("innGleam", 333 + 20 * i, 30 + (i * 37) % 63, 11);
  if (lodge === 7) for (const x of [139, 265, 394]) dot("teaSteam", x, 449, 14);
  return lights.join("");
}


// ui/coverMotion.js
// 按 title.webp 的 765 × 1359 坐标标注。八位伙伴留在原画上，只裁出标题、按钮和环境细节。
const coverDetails = [
  ["brushLetter", 130, 256, "M75 117Q186 54 225 89L211 141L191 145L207 155L200 188L220 199L229 197L245 222Q239 278 173 274L145 266L143 245L102 261L96 235L73 277L19 279L31 207L50 210L93 151L70 142Z"],
  ["brushLetter", 287, 232, "M222 142L239 123L258 123Q314 88 340 115L331 168L345 177L350 210Q312 257 250 233L234 205L229 168Z"],
  ["brushLetter", 405, 237, "M335 110L351 90L369 97Q434 61 456 98L448 146L435 151L451 168L448 242L359 245L355 162L339 153Z"],
  ["brushLetter", 512, 235, "M453 145L462 119L509 111L519 132L538 101L557 110L557 127L594 143L589 174L576 175L578 205L596 215L587 247L571 255L555 245L487 244L479 239L450 247Z"],
  ["brushLetter", 665, 247, "M592 122L613 119Q734 49 735 162Q738 252 703 264L665 259L634 248L598 248L589 194Z"],
  ["goldTail", 530, 256, "M534 249L529 264Q472 301 392 284Q312 279 272 348Q210 353 208 299Q254 208 392 252Q454 280 498 252Z"],
  ["goldBell", 539, 251, "M521 265Q533 230 558 240Q571 252 553 266Q591 327 515 322Q462 302 521 265Z"],
  ["ringLines", 577, 279, "M572 262L606 255L608 299L590 312L569 294Z"],
  ["audioWave", 714, 49, "M723 23L747 18L749 78L723 82L730 49Z"],
  ["audioWave", 714, 49, "M715 32Q741 50 714 72L711 60L714 51Z"],
  ["canopy", 257, 9, "M209 27L236 1L332 -4L394 47L364 72L338 60L323 104L274 95L256 120L235 98L216 105L198 74L211 50Z"],
  ["treetop", 506, 1, "M385 -5L685 -5L641 47L581 39L552 52L509 30L473 77L416 41Z"],
  ["leftBranch", 48, 398, "M37 374L97 293L86 274L140 257L203 283L218 337L187 343L152 332L107 353L66 407Z"],
  ["vineTip", 591, 318, "M572 326L606 305L597 380L583 424L566 402Z"],
  ["vineTip", 534, 349, "M521 355L546 340L538 407L520 428Z"],
  ["caveEyes", 652, 422, "M610 410L648 418L694 399L684 432L639 442L619 435Z"],
  ["bellsLeft", 96, 573, "M77 463L162 475L191 525L163 543L144 563L113 549L106 579L91 574Z"],
  ["bellsLeft", 0, 1152, "M-5 1112L24 1068L57 1051L85 1051L127 1106L84 1135L74 1165L-5 1169Z"],
  ["bellsRight", 764, 1259, "M677 1198L718 1172L767 1158L769 1270L710 1259L699 1229L676 1218Z"],
  ["bellsLeft", 0, 1346, "M-3 1264L77 1252L134 1300L118 1353L45 1364L-3 1364Z"],
  ["startPaint", 367, 1236, "M82 1239Q87 1149 242 1159L517 1159L601 1174L628 1198L634 1248L641 1260L588 1316L178 1315L109 1298Z"],
  ["startBell", 611, 1193, "M580 1211L603 1198Q607 1169 626 1174Q638 1178 625 1197Q644 1197 651 1212Q682 1236 626 1252Q594 1258 604 1231L607 1209L582 1221Z"],
];

function coverAtmosphere() {
  const lights = ['<i class="forestSun"></i>', '<i class="forestRay"></i>'];
  function dot(kind, x, y, size) {
    lights.push(`<i class="${kind}" style="left:${x / 7.65}%;top:${y / 13.59}%;width:${size / 7.65}%;animation-delay:-${(lights.length * .79).toFixed(2)}s"></i>`);
  }
  for (const [x, y] of [[593, 489], [615, 510], [737, 455], [532, 281], [627, 1210], [140, 1228], [534, 1284]])
    dot("trailSpark", x, y, 24);
  for (const [x, y] of [[28, 567], [181, 559], [27, 734], [589, 464], [697, 563], [720, 677], [703, 852], [199, 884], [368, 1105], [51, 1130], [698, 1232]])
    dot("forestMote", x, y, 30);
  return lights.join("");
}

// 用相邻的绿色笔触补出按钮被铃铛遮住的部分。
function paintBehindBell(image, { part, x, y }) {
  const c = part.getContext("2d");
  const sx = image.naturalWidth / 765, sy = image.naturalHeight / 1359;
  c.save();
  c.globalCompositeOperation = "source-atop";
  c.setTransform(sx, 0, 0, sy, -x, -y);
  c.clip(new Path2D("M577 1209L604 1178L641 1194L647 1236L622 1258L599 1249L596 1220L578 1225Z"));
  c.drawImage(image, 513 * sx, 1191 * sy, 55 * sx, 77 * sy, 577, 1178, 71, 81);
  c.restore();
}

function mountCover() {
  const image = view.querySelector(".backArt");
  if (!image || reduce()) return;
  function start() {
    if (!image.isConnected || !image.naturalWidth || reduce()) return;
    const stage = document.createElement("div");
    stage.className = "coverMotion";
    stage.setAttribute("aria-hidden", "true");
    const cuts = coverDetails.map((spec, i) => {
      const cut = paintedPiece(image, spec, 765, 1359);
      if (spec[0] === "startPaint") paintBehindBell(image, cut);
      cut.piece.style.setProperty("--index", i);
      stage.append(cut.piece);
      return cut;
    });
    stage.prepend(paintedBackdrop(image, cuts, [{ x: 0, y: 0, w: image.naturalWidth, h: image.naturalHeight }]));
    stage.insertAdjacentHTML("beforeend", coverAtmosphere());
    image.after(stage);
  }
  if (image.complete) start();
  else image.addEventListener("load", start, { once: true });
}

// 只重置外层的点击回应，内层画布照常播放待机动作。
function coverGesture(target, frames, duration, delay = 0) {
  if (!target || reduce()) return;
  for (const a of target.getAnimations()) a.cancel();
  target.animate(frames, { duration, delay, easing: "ease-in-out" });
}

function ringCover() {
  sound("string");
  if (reduce()) return note("叮铃铃！");
  view.querySelectorAll(".brushLetter").forEach((part, i) => {
    coverGesture(part, { transform: ["none", "translateY(-7%) rotate(-3deg)", "none"] }, 520, 80 * i);
  });
  for (const part of view.querySelectorAll(".goldBell,.startBell")) {
    coverGesture(part, { transform: [0, -23, 18, -14, 8, -4, 0].map((a) => `rotate(${a}deg)`) }, 1050);
  }
}

function coverTouches() {
  const hit = ([x, y, w, h], label, fn) =>
    positioned("", fn, label, x / 7.65, y / 13.59, w / 7.65, h / 13.59, "coverTouch");
  return hit([381, 227, 709, 213], "轻摇标题铃铛", ringCover) +
    hit([651, 422, 105, 80], "惊动洞里的眼睛", () => {
      sound("magic");
      if (reduce()) return note("洞里的眼睛眨了眨……");
      coverGesture(view.querySelector(".caveEyes"), {
        transform: ["none", "scale(1.2)", "scaleY(.03)", "scaleY(.03)", "translateX(-12%)", "none"],
      }, 1360);
    });
}



// ui/hub.js
// 组织封面、地图选择、旅程启动、菜单和关卡情报界面。
// 门口与选关页显示下一次出发的旅店。已有队伍时，本局仍用 g.lodge 计算召唤。
function departureLodge(run = g, data = db) {
  return data.nextLodge ?? run?.lodge ?? data.lodge;
}
/** 生成记录标识。参数：无。返回：标识字符串。 */
const uid = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
/** 抽取旅程种子。参数：无。返回：32位无符号整数。 */
const seedValue = () => crypto.getRandomValues(new Uint32Array(1))[0];
/** 组合地图与关卡信息。参数：无。返回：位置标题。 */
const locationTitle = () => world(g).name + " · " + g.stage + " 关";
/** 最后一境通关后，正式队伍会一直留在无尽模式，直到玩家确认重置。 */
function finalEndless() {
  return g?.map === WORLDS.length - 1 && g.stage > 30 && !g.singleStage && !g.ending;
}
// 开局召唤尚未使用时，可以先选地图和旅店，不必结束一支空队伍。
function awaitingFirstRoll() {
  return g && !g.ending && !g.team.length && nextRoll(g) === "first";
}
/** 新旅程只沿用出发地图和旅店，队伍、道具和召唤均按开局初始化。 */
function startJourney(map, lodge, { seed = seedValue(), keepOtherProgress = false } = {}) {
  if (g && !keepOtherProgress) db.progress[g.map] = 0;
  db.progress[map] = 0;
  db.lodge = lodge;
  delete db.nextLodge;
  trialPreview = null;
  trialMap = map;
  trialStage = 1;
  b = null;
  replaying = false;
  g = baseGame(seed, false, map, lodge);
  g.uid = uid();
}
/** 生成封面。参数：无。返回：HTML 字符串。 */
function cover() {
  return (
    backArt("title") +
    air(1) +
    positioned(
      "<span>开始冒险</span>",
      /* 恢复旅程或进入大厅。参数：无。返回：无。 */
      () => {
        // 旧版返回旅店时会清空 g，只剩最近一局的结算记录。
        const last = db.journal[0];
        if (!g && last?.base != null && WORLDS[last.map] && db.progress[last.map] == null) {
          db.progress[last.map] = 0;
          startJourney(restartMap(last), db.lodge);
        }
        if (g?.readStory && g.story) return readAtInn();
        if (g?.phase === "fail") return resolveDefeat();
        if (g?.atSummit && ["home", "camp"].includes(g.phase) && !nextRoll(g)) return afterSummons();
        if (g?.growth?.length && ["camp", "home"].includes(g.phase) && !nextRoll(g)) {
          paint();
          return showGrowth();
        }
        if (
          g &&
          (["win", "battle", "end"].includes(g.phase) ||
            (g.phase === "roll" && !nextRoll(g)))
        )
          paint();
        else hub();
      },
      "开始冒险",
      48.5,
      90.9,
      85,
      15,
      "titleButton",
    ) +
    positioned(
      db.volume ? "" : "×",
      /* 切换声音。参数：无。返回：无。 */
      () => {
        db.volume = !db.volume;
        const button = view.querySelector(".mute");
        button.textContent = db.volume ? "" : "×";
        button.setAttribute("aria-label", "声音" + (db.volume ? "开" : "关"));
        button.setAttribute("aria-pressed", String(db.volume));
        Mixer.unlock();
        Mixer.adjustMusic();
        save();
      },
      "声音" + (db.volume ? "开" : "关"),
      92,
      4.4,
      16,
      9,
      "mute",
      `aria-pressed="${db.volume}"`,
    ) +
    sceneOutline("M394 26L407 14L418 14V45L405 39H394ZM423 18Q432 28 423 40M431 14Q442 28 431 44") +
    coverTouches() +
    '<span class="coverVersion">v0.4</span>'
  );
}
/** 提示未用召唤机会。参数：无。返回：是否拦截操作。 */
function remindSummons() {
  if (!g || !nextRoll(g)) return false;
  ask("摇铃召唤", "还有召唤次数没有使用哦", "确认", /* 打开摇铃。参数：无。返回：无。 */ () => openBell());
  return true;
}
/** 从旅店直接进入本局所在的长卷。 */
function openMaps() {
  enterRoad(g?.map ?? 1);
}
// 同一张透明图集里的像素边界。按钮的形状和文字独立于旅店昼夜原画。
const innTiles = {
  bell: [27, 80, 281, 351],
  journal: [610, 83, 317, 355],
  shield: [930, 85, 309, 336],
  compass: [302, 75, 309, 352],
  green: [632, 485, 606, 195],
  walnut: [13, 742, 605, 194],
  maple: [632, 742, 606, 194],
  ribbon: [12, 992, 604, 207],
};
function innTile(name) {
  const [x, y, w, h] = innTiles[name];
  const side = 1254;
  const size = (n) => 100 * side / n + "%";
  const offset = (p, n) => 100 * p / (side - n) + "%";
  return `<i aria-hidden="true" class="innTile ${name}" style="background-size:${size(w)} ${size(h)};background-position:${offset(x,w)} ${offset(y,h)}"></i>`;
}

const menuGear = '<svg viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M13 1h6l1 4 3 1.5 3.5-2 3.5 4-2.7 3.4.6 3 3.6 2-.9 5-4.3.3-2 2.6.4 4-5 2-2.5-3.4h-3L11 31l-4.5-2.4.5-4.1-2-2.7-4.1-.4L.4 16l3.6-1.8.7-2.9-2.2-3.4 3.7-3.8 3.3 2.4 2.8-1.4ZM21.8 16a5.8 5.8 0 1 0-11.6 0 5.8 5.8 0 1 0 11.6 0"/></svg>';
function innBar() {
  const stage = g && (finalEndless() ? "无尽 · " : "") + "第" + g.stage + "关";
  return `<div class="hubTop${g ? "" : " beforeJourney"}">` +
    (g ? btn(svg("flag") + stage, () => intel(), "intelLink" + (stage.length > 5 ? " long" : ""),
      locationTitle() + " · 查看敌情") +
      btn(gold(g.gold), bag, "purse" + (g.gold >= 1000 ? " long" : ""), "查看行囊") : "") +
    btn(innTile("journal") + "纪念册", () => paint("book"), "bookSign", "纪念册") +
    btn(menuGear, menu, "innMenu", "菜单") + "</div>";
}

// 集市只添加靠右的两块挂签。草帽鼬奔袭者沿用手绘画像，其他首领用当前遭遇的立绘。
function innPendants(chief, task) {
  const sign = (label, illustration, tile, cls, fn) => btn(
    '<span class="pendantArt">' + illustration + '</span><span class="pendantName">' +
    innTile(tile) + label + "</span>", fn, "innPendant " + cls, label);
  let html = "";
  if (chief) {
    const portrait = g.map === 1 && chief === "S1" ? "" :
      '<span class="noticePortrait">' + art(enemyPicture(g.map, chief), "100%") + "</span>";
    html += sign("首领悬赏", art("poster", "100%") + "<span>悬赏</span>" + portrait,
      "maple", "fairNotice", () => intel());
  }
  if (task === "shop")
    html += sign("旅行商人", art("merchant", "100%"), "walnut", "fairShop", () => visit("shop"));
  return html;
}

/** 普通关、首领关和集市共用一套旅店入口。 */
function home() {
  const lodge = departureLodge(), chief = g && bossCode(g);
  const ready = g && (nextRoll(g) || g.lucky);
  const { bell, door, bench } = PLACES[lodge];
  /** 处理场景空白处操作。参数：无。返回：无。 */
  let blank = () => {
    if (awaitingFirstRoll() || !remindSummons()) openMaps();
  };
  const name = INNS[lodge];
  const prepare = g?.team.length ? () => visit("camp") : g ? openBell : blank;
  return (
    `<div class="innPainting" data-lodge="${lodge}">` + innArtwork(lodge, db.night) + "</div>" +
    air(lodge || 1) +
    (g?.retired.length
      ? `<div class="visitor" style="left:${door[0] / 4.5}%;top:${door[1] / 8}%">` +
        hero(g.retired.at(-1), "13cqw") + "</div>"
      : "") +
    innBar() +
    btn(innTile("maple") + "<span>" + name + '</span><span class="changeInn">' +
      svg("exchange") + "更换旅店</span>", lodgePicker, "innName", name + "，更换旅店") +
    positioned(
      '<svg class="ringLines" viewBox="0 0 164 40" aria-hidden="true"><path d="M23 4q4 15 19 20M19 16q5 13 18 16M134 4q-4 15-19 20M138 16q-5 13-18 16"/></svg>' +
      innTile("ribbon") + "<span>摇铃召唤</span>", g ? openBell : blank,
      "摇铃召唤", bell[0] / 4.5, (bell[1] - 24) / 8, 36.45, 21.625, "bellTarget" + (ready ? " glint" : ""),
    ) +
    positioned(
      g?.team.length ? '<span class="benchTag">' + innTile("walnut") + innTile("shield") + "伙伴整备</span>" : "",
      prepare, "伙伴整备", bench[0] / 4.5, (bench[1] - 32) / 8, 64, 16, "benchSpot",
    ) +
    benchButtons(lodge) +
    btn(innTile("green") + innTile("compass") + "出发去冒险" +
      '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="m6 6 10 10L6 26M18 6l10 10-10 10"/></svg>',
      blank, "roadSign", "出发去冒险") +
    innPendants(chief, g?.pending) +
    (g?.pending === "event"
      ? positioned("<i>!</i><span>奇遇</span>", () => visit("event"), "旅途奇遇",
        (door[0] + 8) / 4.5, door[1] / 8, 17.5, 14, "eventDoor")
      : "")
  );
}
/** 处理摇铃入口和前置选择。参数：无。返回：无。 */
function openBell() {
  if (!g) return openMaps();
  if (g.newStar)
    return chooseSpecies(1, /* 确认物种。参数：[s]。返回：无。 */ ([s]) => {
      g.newStar = false;
      g.undo = null;
      g.star = s;
      visit("inn");
    });
  visit("inn");
}
/** 启动新旅程，覆盖当前存档前需确认。 */
function launch(confirmed = false) {
  const chosenLodge = departureLodge();
  if (routeKind(trialStage) === "locked") return note("请先通过上一关");
  if (!unlockedInn(db, chosenLodge))
    return note("该旅店尚未解锁");
  if (awaitingFirstRoll() && trialMap === g.map && chosenLodge === g.lodge) return openBell();
  if (db.g && !awaitingFirstRoll() && !confirmed && !finalEndless())
    return ask(
      "开始新旅程",
      "本次旅程将结束，队伍和关卡进度将重置。已解锁的地图、旅店和纪念册会保留。",
      "重新出发",
      /* 确认启动旅程。参数：无。返回：无。 */
      () => launch(true),
    );
  if (g?.clear >= 30) return settle(true, { map: trialMap, lodge: chosenLodge });
  startJourney(trialMap, chosenLodge, { seed: previewSeed() });
  visit("inn");
}
/** 从单关挑战返回标题前恢复旅程。 */
function restoreJourney() {
  trialPreview = null;
  g = db.g;
  trialMap = g?.map ?? 1;
  trialStage = journeyStage();
  replaying = false;
  b = null;
}
/** 只重开最远已解锁的地图，不结算当前旅程。 */
function resetProgress() {
  const run = g, map = lastUnlockedMap();
  const pending = WORLDS[map + 1] && pendingUnlock(map + 1);
  ask(
    "重置进度",
    `从「${WORLDS[map].name}」第 1 关重新出发，获得一次三人开局召唤。` +
      "<br>队伍、行囊和金币将恢复到开局状态。保留所有解锁内容和其他地图进度，本局不结算奖励。" +
      (pending ? `<br><b>重置后需重新通关才能解锁「${WORLDS[map + 1].name}」。</b>` : ""),
    "确认重置",
    () => {
      if (g !== run) return;
      // 首通印章和旅店已开放，但未结算的下一境仍须保持锁定。
      if (pending) db.deferredUnlock = map + 1;
      startJourney(map, departureLodge(), { keepOtherProgress: true });
      visit("inn");
    },
    moreMenu,
  );
}
/** 显示玩法说明。参数：无。返回：无。 */
function howTo() {
  modal(
    "旅人手札",
    "<p>点「出发去冒险」进入选关，点顶部境名切换地图，点右侧「快速选关」打开手账。点首领旗帜查看悬赏。左右轻摇门铃或点一下。开局赠送三名伙伴。胜利后领取三次普通召唤，九窗全部探头后轻触任意位置继续。首领关再送一次特殊召唤。每十关战胜大首领，可免费选一件赠礼或看广告领取全部三件。行囊超过 8 件时，从新旧道具中选出多余的道具丢弃。普通召唤和本关的特殊召唤都没连线时，可以看广告获得一次保底召唤，也可以直接去整备。没有剩余召唤时，轻触结果页进入整备。</p><p>点长椅上动物的脸和它们打招呼，点「伙伴整备」或座板进入整备。在整备页点伙伴查看详情。拖到空地调整站位，两名上阵伙伴可拖动换位。近战靠前，远程和治疗在后。</p><p>将备战伙伴拖给主体，点双箭头可互换两位伙伴。点图标看详情，长按技能或随机天赋即可跨排拖动。只有保留区会高亮，金框表示可升级，绿色加号表示可放入。异种梦幻素材自动传下动物天赋，点「预览合成」，核对变化再确认。只有上排会保留。取消不会消耗伙伴。合成成功后达到 10 级才选择一转。每 100 经验升级，30、50 级沿原方向强化。</p><p>普通关、小首领和大首领胜利分别获得 2、5、9 金币。伙伴回店可额外获得金币，合成不返还金币。战斗自动进行，每战后伙伴恢复。红色区域预告危险，留意敌人动作调整下一战的站位。</p><p>每五关有首领。在旅店看悬赏、拜访商人或参加奇遇。旅行商人每站可看一次广告，本店下一次购买免费。刷新和重进不会重置免单。旅途中能撤销上一次非随机整备。</p>" +
      `<p>普通关战斗满 45 秒、首领关满 75 秒仍未分出胜负，就会进入加时。${overtimeRule}</p>` +
      `<p>每局可看广告重新整备 ${retryLimit} 次。放弃重试，或用完机会后再次战败，队伍全部重置，赠送一次三人开局召唤，从已解锁的最后一张地图第 1 关重新出发。撤退也算战败。</p>` +
      "<p>打赢第 30 关首领后，可以带原队伍继续无尽，等结束旅程时再解锁下一张地图。</p>" +
      "<p>最后一张地图通关后自动进入无尽模式。战败或撤退后可在原关卡反复挑战。想领取奖励并重新出发，在「菜单 → 更多」中选择「结算无尽旅程」。</p>" +
      "<p>在「菜单 → 更多」中选择「重置进度」，可清空队伍和行囊，获得一次三人开局召唤，从最远已解锁地图的第 1 关重新出发。已解锁内容和其他地图进度保留，本局不结算奖励。</p>" +
      `<p>只有上阵伙伴参加战斗。备战席最多保留 ${BENCH_LIMIT} 名伙伴到下一关。召唤后可以暂时超出上限。点野餐布上的箭头翻页，开战前点「整理备战」选择伙伴上阵、合成或回店。想送走所有备战伙伴，可在「队伍」里点「备战伙伴全部回店」并确认。</p>` +
      "<p>整备时点「阵型」。至少上阵 5 人后，按动物和基础职业搭配，点亮色阵型即可启用。卡皮巴拉也算一人。只可选一种，扩编后仍可用低人数阵型。换人后不再满足条件会自动解除。</p>" +
      btn("知道了", close),
    moreMenu,
  );
}
/** 展示敌情或首领悬赏。参数：back（返回回调）。返回：无。 */
function intel(back = close) {
  const chief = bossCode(g);
  if (chief) return bounty(chief, back);
  waveList(back);
}
// 春雨阵会改变永久增益，灵光阵和天雷阵会改变技能周期。预览不能消耗开战抽签。
function previewEnemyFormation(game = g) {
  return drawEnemyFormation({ ...game, rng: { ...game.rng } });
}
/** 列出关卡波次。参数：back（返回回调）。返回：无。 */
function waveList(back) {
  const { seed } = encounter(g);
  const waves = battleWaves(g);
  const formation = previewEnemyFormation();
  const preview = { stage: g.stage, map: g.map, balanceVersion: BALANCE_VERSION, enemyFormation: formation };
  modal(
    "沿途敌情",
    `<h3>${locationTitle()}</h3>` +
      `<p>${waves.length} 波 · 共 ${waves.flat().length} 名敌人${isBoss(g.stage) ? "（含首领，不含技能召唤）" : ""}</p>` +
      (waves.length > 1 ? "<small>首波立即进场。提前清场后，下一波最迟 0.6 秒后进场。</small>" : "") +
      (formation ? `<small>面板已计入${formation.name}，永久增益另算。</small>` : "") +
      (g.stage > 30 ? "<small>无尽模式 · 每名敌人额外获得 2 项永久增益。</small>" : "") +
      (coveredWaves(g.stage) ? "<small>每波前排各掩护一名远程，护盾为受护者生命上限的25%，持续3.5秒。刺客与潜伏者不提供掩护。</small>" : "") +
      waves
        .map(
          /* 生成波次标题和敌人列表。参数：wave、i。返回：HTML字符串。 */
          (wave, i) =>
            `<h4>第 ${i + 1} 波 · ${wave.length} 名</h4>` +
            (i ? `<small>距上一波进场最多 ${waveDelay(g.stage, i) / 20} 秒</small>` : "") +
            (lightEscort({ ...preview, wave: i + 1 }) ? `<small>轻装援兵 · 生命和攻击按常规数值的 ${ESCORT_PERCENT}% 计算，再计入阵型。</small>` : "") +
            (openingPair(g.stage,i+1,wave) ? `<small>${openingPairs[g.stage].tip}</small>` : "") +
            wave.map((k, slot) => enemyCard(g.map, k, battleTrick(g.stage, seed, i + 1, wave, slot),
              enemyOpening(g.stage, seed, i + 1, wave, slot, k, formation),
              { ...preview, wave: i + 1,
                region:slot === regionalSlot(g.map,g.stage,seed,i+1,wave) } ))
              .join(""),
        )
        .join("") +
      btn("收起", back),
    back,
  );
}
/** 图鉴列出所有候选战技，敌情与战斗暂停页显示每个单位实际抽到的战技。 */
function enemyAbilities(map, code, trick, region, used) {
  const role = TROOPS[code], skills = trick ? [trick] : role.pool;
  const boss = bossArts[code], passive = bossPassives[code];
  const row = (kind, [name, detail]) =>
    `<small><b>${kind} · ${name}</b>　${detail}</small>`;
  return '<div class="foeMoves">' +
    ((region || (!trick && regionTricks[map]?.[0] === code)) ?
      row(trick ? (used ? "已用首招" : "地域首招") : "第11～29关普通波次可替换首招", regionTricks[map].slice(1)) : "") +
    (boss ? bossSkills(map, code).map((s) => row("招式", s)).join("") : "") +
    (passive ? row("被动", passive) : "") +
    (signatureGift[code] ? row("专属", [statusSigns[signatureGift[code]][0], signatureRules[code]]) : "") +
    (!trick ? `<b>随机战技 · ${skills.length} 选 1</b>` : "") +
    skills.map((s) => row(trick ? "本场" : "战技", [s, TRICKS[s]])).join("") +
    "</div>";
}
// 配置和图鉴保留基础秒数。只替换周期与提前首轮，不缩短护盾、控制等持续时间。
function enemyTimingText(text, b) {
  const seconds = (n) => enemyCooldown(b, Number(n) * 20) / 20;
  return text.replace(/每(\d+)秒/g, (_, n) => `每${seconds(n)}秒`)
    .replace(/(\d+)秒一次/g, (_, n) => `${seconds(n)}秒一次`)
    .replace("。第21关起首轮提前至第3秒", b.stage >= 21 ? `。首轮在第${seconds(3)}秒` : "");
}
function enemyCard(m, k, trick, opening, preview) {
  let stats = "", speed = 0;
  if (preview) {
    const {stage, region} = preview;
    const panel = enemyPanel(preview, k);
    speed = panel.speed;
    stats = `<small>生命 ${panel.max} · 攻击 ${panel.power} · 护甲 ${panel.arm} · 魔抗 ${panel.mr}</small>` +
      `<small>战技冷却 ${trickCooldown(preview, panel.boss) / 20}秒` +
      (panel.boss ? ` · 交替招式冷却 ${artCooldown(preview) / 20}秒` : "") + "</small>";
    if (stage === 25 && k.startsWith("S")) stats += "<small>首次周期技提前2秒</small>";
    if (region) {
      const [,name,desc] = regionTricks[m];
      stats += `<small>首招 · ${name}（提前0.5秒就绪，预警0.8秒） · ${desc}。之后使用${trick}</small>`;
    }
  }
  const e = WORLDS[m].monsters[k], role = TROOPS[k];
  const show = trick ? enemyAbilities(m, k, trick) : "";
  const gifts = opening?.gifts || [];
  const details = gifts.length ? `<details class="signPool">
    <summary>永久增益 ×${gifts.length} · ${gifts.map((k) => statusSigns[k][0]).join("、")}</summary>
    ${gifts.map((key) => signRow(key, ENEMY_GIFT_POWER * 100, "", true, k)).join("")}</details>` : "";
  const name = opening?.variant ? e.variant : e.name;
  return `<section class="foeCard"><div class="pair">${mob(k, "17cqw", m, opening?.variant)}<div><b>${opening?.elite ? "精英 · " : ""}${name}</b>
    <small>${role.aim} · ${role.tactic} · 基础攻速 ${attacksPerSecond(role.cd, speed)}次/秒</small></div></div>${stats}${details}<small>${preview ? enemyTimingText(e.desc, preview) : e.desc}</small>
    ${e.area === "无" ? "" : `<small>场地 · ${e.area}</small>`}${show}</section>`;
}

// The original hand-lettered page depicts one specific encounter. All other
// notices use the same paper with the current monster, tell and formation.
const battleTips = {
  S1: ["向最远的伙伴冲锋。", "后排错开站位，避开直线。", "lane"],
  S2: ["举起护盾，持续4秒。", "集中火力，尽快破盾。", "focus"],
  S3: ["跳到最远的伙伴身旁。", "留人护住后排，分开站位。", "jump"],
  S4: ["回复生命上限的5%。", "留好控制，打断治疗。", "focus"],
  S5: ["召来1名斥候，最多3次。", "先清随从，别让后排被围。", "adds"],
  B1: ["冲向伙伴最密集处。", "前后排错开，趁停顿反击。", "lane"],
  B2: ["召来2名投石手，最多3次。", "每5秒震击，远程别靠近。", "adds"],
  B3: ["瞄准最远两人。", "分散站位，首领生命低于50%时避开正面。", "split"],
};
/** 绘制战术站位示意。参数：kind（战术类型）。返回：SVG标记。 */
function formation(kind) {
  /** 绘制友方标记。参数：x（横坐标）、y（纵坐标）。返回：SVG标记。 */
  const ally = (x, y) =>
    '<circle cx="' +
    x +
    '" cy="' +
    y +
    '" r="9" fill="#aed949" stroke="#376b1e" stroke-width="2.7"/>';
  /** 绘制敌方标记。参数：x（横坐标）、y（纵坐标）。返回：SVG标记。 */
  const foe = (x, y) =>
    '<circle cx="' +
    x +
    '" cy="' +
    y +
    '" r="11" fill="#ce4923" stroke="#a62912" stroke-width="2"/>';
  /** 绘制方向箭头。参数：x（横坐标）、y（纵坐标）、end（终点横坐标）。返回：SVG标记。 */
  const arrow = (x, y, end) =>
    '<path d="M' +
    x +
    " " +
    y +
    "H" +
    end +
    'm-14 -9 14 9-14 9" stroke="#d9491c" stroke-linejoin="round" stroke-linecap="round" fill="none" stroke-width="5"/>';
  /** 绘制危险区。参数：x（横坐标）、y（纵坐标）。返回：SVG标记。 */
  const danger = (x, y) =>
    '<circle cx="' +
    x +
    '" cy="' +
    y +
    '" r="19" fill="#ea67352e" stroke="#c3471a" stroke-width="2" stroke-dasharray="5 3"/>';
  const diagrams = {
    lane: foe(40, 35) + arrow(59, 35, 284) + ally(157, 13) + ally(197, 57),
    jump:
      foe(50, 35) +
      '<path d="M65 29Q156 -11 241 29" fill="none" stroke="#ce4923" stroke-width="4" stroke-dasharray="6 4"/>' +
      danger(248, 35) +
      ally(248, 35) +
      ally(205, 54),
    focus:
      ally(75, 16) +
      ally(75, 54) +
      arrow(95, 16, 165) +
      arrow(95, 54, 165) +
      foe(188, 35),
    adds:
      ally(64, 35) +
      arrow(85, 35, 154) +
      foe(177, 17) +
      foe(177, 53) +
      danger(244, 35) +
      foe(244, 35),
    split:
      foe(160, 35) +
      danger(60, 24) +
      ally(60, 24) +
      danger(260, 46) +
      ally(260, 46),
  };
  return (
    '<svg class="formation" viewBox="0 0 320 70" aria-hidden="true">' +
    diagrams[kind] +
    "</svg>"
  );
}
/** 路线预览和整备悬赏共用同一份数值与应对建议。 */
function bountyTips(code, stage, enemyFormation = null) {
  const preview = { stage, balanceVersion: BALANCE_VERSION, enemyFormation };
  const [normalAction, tip, kind] = battleTips[code];
  const action = code === "S5" && summonLimit(stage, code) === 1
    ? `每${PERIOD[code]}秒召来1名斥候，限1次。`
    : `每${PERIOD[code]}秒` + (code === "S2" ? `获得生命上限${giantShieldPercent(stage)}%的护盾，持续4秒。` : normalAction);
  return { action: enemyTimingText(action, preview), tip: enemyTimingText(tip, preview), kind };
}
/** 展示首领悬赏和战术提示。参数：code（首领编码）、back（返回回调）。返回：无。 */
function bounty(code, back) {
  const foe = world(g).monsters[code];
  const { action, tip, kind } = bountyTips(code, g.stage, previewEnemyFormation());
  const original = g.map === 1 && code === "S1" && g.stage === 5;
  const page = original
    ? backArt("story/rush")
    : backArt("story/bounty") +
      '<div class="wantedArt">' +
      art(enemyPicture(g.map, code), "100%", foe.name) +
      "</div>" +
      '<h3 class="wantedName" style="--letters:' +
      foe.name.length +
      '">' +
      foe.name +
      "</h3>" +
      '<div class="wantedMove"><span>→</span><b>' +
      Omen[code] +
      "</b></div>" +
      '<div class="wantedTip">' +
      action +
      "<br>" +
      tip +
      "</div>" +
      formation(kind);
  modal(
    "悬赏 · " + foe.name + " · " + Omen[code],
    page +
      btn(
        "敌情",
        /* 查看波次。参数：无。返回：无。 */
        () => waveList(/* 返回悬赏。参数：无。返回：无。 */ () => bounty(code, back)),
        "wantedIntel",
        "查看首领和随从",
      ) +
      btn(
        "",
        /* 根据页面返回。参数：无。返回：无。 */
        () => (mode === "camp" ? close() : visit("camp")),
        "artConfirm",
        "去整备",
      ) + sceneOutline("M105 735Q106 700 154 700H288Q334 700 335 735Q334 771 293 772H145Q105 770 105 735Z"),
    /* 恢复上页。参数：无。返回：无。 */
    back,
    "folio bountyFolio",
  );
}


// ui/lodgePicker.js
// 明信片展示无道具、无事件加成的普通召唤分布，与实抽共用权重计算。
function lodgeSummary(i, current) {
  const group = INN_GROUP[i];
  const rates = weights({ lodge: i, items: [] });
  const percent = s => +(rates[s] * 100).toFixed(2) + "%";
  const names = group.map(s => SPEC[s]).join("、");
  const label = !group.length ? "普通动物单格各" :
    group.length === 1 ? names + " · 单格基础概率" : names + "单格各";
  const other = group.length
    ? "其余普通动物各" + (group.length === 1 ? "约 " : " ") + percent(rates.findIndex((_, s) => !group.includes(s)))
    : "普通召唤基础概率";
  const stamps = group.length ? group.map(s => art("p" + s, "100%")).join("") : innTile("bell");
  return `<div class="lodgeSummary" aria-live="polite">
    <h3>${INNS[i]}${current ? '<span>' + svg("check") + '当前</span>' : ""}</h3>
    <div class="lodgeRate">${label} <b>${percent(group[0] ?? 0)}</b></div>
    <small>${other} · 卡皮巴拉 ${percent(7)}</small>
    <div class="lodgeStamp" aria-hidden="true">${stamps}</div>
  </div>`;
}

function lodgeCondition(i) {
  if (i === 1) return "通过青草驿道第 10 关";
  if (i <= 7) return "通关" + WORLDS[i - 1].name;
  return "发现" + ["战士", "法师", "弓手"][i - 8] + "全部三条路线";
}

// 三个入口共用确认操作。保留已有队伍的出发记录和召唤分布。
function chooseLodge(i) {
  if (!unlockedInn(db, i)) return;
  const changed = i !== departureLodge();
  if (changed) {
    sound(i % 2 ? "moon" : "meadow");
    delete db.nextLodge;
    if (!g || awaitingFirstRoll()) {
      db.lodge = i;
      if (g) g.lodge = i;
    } else if (i !== g.lodge) db.nextLodge = i;
  }
  paint("home");
  if (changed && db.nextLodge != null)
    note("新旅程从" + INNS[i] + "出发，本局召唤仍在" + INNS[g.lodge]);
}

// 手指按住时只更新预览。保留纸页和缩略图节点，松手后才重新排列首尾。
function bindLodgeStrip(paper, flip, step, moved, preview) {
  const track = paper.querySelector(".lodgeTrack");
  const visible = 5, buffer = (INNS.length - visible) / 2;
  const stride = () => paper.clientWidth / visible;
  let drag, wheel, offset = 0, candidate = 0;
  function slide(dx) {
    const width = stride();
    offset = Math.sign(dx) * Math.min(buffer * width, Math.abs(dx));
    track.style.translate = offset ? -offset + "px" : "";
    // 短划也能翻一格，长拖则按经过的缩略图数切换。
    const distance = Math.abs(offset) / width;
    const next = distance < .35 ? 0 : Math.sign(offset) * Math.max(1, Math.round(distance));
    if (next !== candidate) {
      candidate = next;
      preview(next);
    }
  }
  function snap(dx) {
    if (dx && !reduce()) track.animate({ translate: [dx + "px", "0px"] }, { duration: 165, easing: "ease-out" });
  }
  function settleStrip(cancel = false) {
    if (!cancel && candidate) return flip(candidate, offset);
    const dx = -offset;
    slide(0);
    snap(dx);
  }
  snap(step * stride() - moved);
  paper.addEventListener("pointerdown", e => {
    if (!e.isPrimary || e.button !== 0 || e.target.closest(".lodgeChoose")) return;
    clearTimeout(wheel);
    if (offset) slide(0);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    // 锁标、勾选标和缩略图共用按钮。其余区域由纸页捕获，换图时不会丢失触点。
    (e.target.closest(".lodgeThumb") || paper).setPointerCapture(e.pointerId);
  });
  function move(e) {
    if (drag?.id !== e.pointerId) return;
    const dx = drag.x - e.clientX, dy = drag.y - e.clientY;
    if (!drag.active && Math.abs(dx) < Math.max(6, Math.abs(dy))) return;
    drag.active = true;
    slide(dx);
  }
  function end(e) {
    if (drag?.id !== e.pointerId) return;
    // 快速划动时，最后一段位移可能只在抬手事件里出现。
    if (e.type === "pointerup") move(e);
    const { active } = drag;
    drag = null;
    if (!active) return;
    gateClick = performance.now() + 100;
    settleStrip(e.type !== "pointerup");
  }
  paper.addEventListener("pointermove", move);
  paper.addEventListener("pointerup", end);
  paper.addEventListener("pointercancel", end);
  paper.addEventListener("lostpointercapture", end);
  paper.addEventListener("wheel", e => {
    if (drag || !e.deltaX || Math.abs(e.deltaX) < Math.abs(e.deltaY)) return;
    e.preventDefault();
    slide(offset + e.deltaX);
    clearTimeout(wheel);
    wheel = setTimeout(() => {
      if (layer.contains(paper)) settleStrip();
    }, 110);
  }, { passive: false });
}

function lodgePicker() {
  const chosen = departureLodge(), count = INNS.length, middle = Math.floor(count / 2);
  // 预先绑定确认操作，拖过同一家店时复用，不在移动事件中反复注册按钮。
  actions.length = keep;
  const choices = INNS.map((name, j) => unlockedInn(db, j)
    ? btn(innTile("green") + (j === chosen ? "保留当前旅店" : "选用" + name), () => chooseLodge(j), "lodgeChoose")
    : '<div class="lodgeLocked">' + svg("lock") + lodgeCondition(j) + '后解锁</div>');
  const base = actions.length;
  function show(i, step = 0, moved = 0) {
    actions.length = base;
    const at = n => (i + count + n) % count;
    const flip = (n, dx = 0) => show(at(n), n, dx);
    // 预览项始终在中央，首尾也能连续向两个方向滑动。
    const strip = INNS.map((_, k) => {
      const j = at(k - middle);
      const locked = !unlockedInn(db, j);
      const state = locked ? "，未解锁" : j === chosen ? "，当前旅店" : "";
      const mark = locked ? svg("lock") : j === chosen ? svg("check") : "";
      return btn(
        `<i style="background-position:${100 * j / (count - 1)}% center"></i>` + mark,
        () => { if (i !== j) flip(k - middle); },
        "lodgeThumb" + (locked ? " locked" : ""), "预览" + INNS[j] + state,
        `aria-pressed="${i === j}" tabindex="${i === j ? 0 : -1}"`,
      );
    }).join("");
    modal("选择出发旅店", `
      <div class="lodgeLandscape">
        ${innArtwork(i, db.night)}
        ${btn(svg("chevron"), () => flip(-1), "postTurn postPrev", "上一家旅店")}
        ${btn(svg("chevron"), () => flip(1), "postTurn postNext", "下一家旅店")}
      </div>
      <span class="lodgeIndex">${i + 1} / ${count}</span>
      <div class="lodgePaper">
        ${lodgeSummary(i, i === chosen)}
        <div class="lodgeStrip" style="--thumb-width:${count * 100}%"><div class="lodgeTrack">${strip}</div></div>
        ${choices[i]}
      </div>`, close, "lodgeSheet");

    afterArtwork(bind);
    function bind() {
      const sheet = layer.querySelector(".lodgeSheet");
      const paper = sheet.querySelector(".lodgePaper");
      const track = paper.querySelector(".lodgeTrack");
      let selected = track.querySelector('[aria-pressed="true"]');
      selected.focus?.({ preventScroll: true });
      bindLodgeStrip(paper, flip, step, moved, n => {
        const j = at(n);
        selected.setAttribute("aria-pressed", "false");
        selected = track.children[middle + n];
        selected.setAttribute("aria-pressed", "true");
        // 拖动时保持触点和上一幅完整画面，松手后由整张纸页统一等待素材。
        const landscape = innArtKey(j, db.night);
        const keys = [landscape, ...INN_GROUP[j].map(s => "p" + s)];
        if (keys.some(key => !Artwork.ready(artUrl(key)))) {
          warmArtwork(keys);
          return;
        }
        sheet.querySelector(".innScene").outerHTML = innArtwork(j, db.night);
        sheet.querySelector(".lodgeIndex").textContent = (j + 1) + " / " + count;
        paper.querySelector(".lodgeSummary").outerHTML = lodgeSummary(j, j === chosen);
        paper.querySelector(".lodgeChoose, .lodgeLocked").outerHTML = choices[j];
      });
      bindPostcardSwipe(sheet.querySelector(".lodgeLandscape"), flip);
      sheet.addEventListener("keydown", e => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        flip(e.key === "ArrowLeft" ? -1 : 1);
      });
      if (step && !moved) Transition.shift(sheet.querySelector(".innScene"), Math.sign(step));
    }
  }
  show(chosen);
}


// ui/settings.js
// 集市与平日共用全幅场景。风铃旅店使用独立夜景，夜读室的原画已有月亮。
const innArtKey = (lodge, night) => "inn" + lodge + (!lodge && night ? "Night" : "");
function innArtwork(lodge, night) {
  const shade = night && lodge
    ? '<div class="moonlight"></div>' + (lodge === 9 ? "" : '<i class="crescent"></i>')
    : "";
  return '<div class="innScene' + (night ? ' atNight' : '') + '">' +
    backArt(innArtKey(lodge, night)) + shade + '</div>';
}

/** 两页共用绘本底图、声音总开关和底部的收起按钮。 */
function settingsPage(title, content, done, back, cls = "") {
  modal(
    title,
    backArt("story/settings") +
      btn(svg("sound"), () => {
        db.volume = !db.volume;
        syncSoundMaster();
        Mixer.music();
        Mixer.adjustCheers();
        save();
      }, "soundMaster", "声音总开关", `aria-pressed="${db.volume}"`) +
      content + btn(done, close, "paint settingsDone"),
    back,
    `folio settingsFolio ${cls}`.trimEnd(),
  );
}
function syncSoundMaster() {
  layer.querySelector(".soundMaster").setAttribute("aria-pressed", String(db.volume));
}
function settingSwitch(key, title) {
  // 旧存档未记录震动开关时，默认开启。
  const enabled = () => key === "shake" ? db.shake !== false : !!db[key];
  return btn(
    `<span>${title}</span><i class="paperSwitch" aria-hidden="true"></i>`,
    () => {
      db[key] = !enabled();
      layer.querySelector("." + key + "Row").setAttribute("aria-checked", String(enabled()));
      if (key === "reduced") syncMotion();
      save();
    },
    "settingRow " + key + "Row", title, `role="switch" aria-checked="${enabled()}"`,
  );
}

/** 打开绘本设置首页，关闭时回到原来的页面。 */
function menu() {
  actions.length = keep;
  const lodge = departureLodge();
  const volume = (music, title) => {
    const level = audioLevel(music);
    return `<label class="settingRow ${music ? "musicRow" : "effectsRow"}">
      <span>${title}</span>
      <span class="volumeRail" style="--level:${level}%">
        <i class="volumeTrack"></i><i class="volumeKnob"></i>
        <input type="range" aria-label="${title}" min="0" max="100" value="${level}">
      </span></label>`;
  };
  const card = (night, title) => btn(
    `<span class="innPreview">${innArtwork(lodge, night)}</span>
     <span class="timeCaption">${title}</span><i aria-hidden="true">${svg("check")}</i>`,
    () => {
      if (!!db.night === night) return;
      db.night = night;
      for (const id of ["day", "night"])
        layer.querySelector("." + id + "Card").setAttribute("aria-pressed", String((id === "night") === night));
      if (mode === "home") {
        view.querySelector(".innPainting").innerHTML = innArtwork(lodge, night);
        mountInn();
        Transition.shift(view.querySelector(".innPainting"), night ? 1 : -1);
        Mixer.music(musicFor(mode));
      }
      save();
      sound(night ? "moon" : "meadow");
    },
    "settingCard " + (night ? "nightCard" : "dayCard"), title, `aria-pressed="${!!db.night === night}"`,
  );
  settingsPage(
    "冒险设置",
    btn("更多", moreMenu, "settingsMore") +
      volume(true, "背景音乐") + volume(false, "战斗音效") +
      settingSwitch("reduced", "减少动态") +
      settingSwitch("shake", "受击震动") +
      '<h3 class="settingsSubtitle">切换白天/黑夜</h3>' +
      '<div class="settingCards">' + card(false, "白天") + card(true, "黑夜") + "</div>",
    "完成",
    close,
  );
  afterArtwork(bindVolumeControls);
}
function bindVolumeControls() {
  for (const music of [true, false]) {
    const range = layer.querySelector(music ? ".musicRow input" : ".effectsRow input");
    range.addEventListener("input", () => {
      const value = range.valueAsNumber;
      db[music ? "musicLevel" : "fxLevel"] = value;
      db[music ? "mutedMusic" : "mutedFx"] = !value;
      range.parentElement.style.setProperty("--level", value + "%");
      if (value && !db.volume) {
        db.volume = true;
        syncSoundMaster();
        Mixer.music();
      }
      if (music) Mixer.adjustMusic();
      else Mixer.adjustCheers();
    });
    range.addEventListener("change", () => {
      save();
      if (!music) sound("pickup");
    });
  }
}

/** 单关挑战不覆盖正式旅程，最后一境无尽模式保留结算入口。 */
function journeyButtons() {
  if (g?.singleStage) return lite("返回选关", hub);
  if (g?.reportOnly || g?.ending) return "";
  const settlement = finalEndless() ? lite("结算无尽旅程", () => settle(true, { back: moreMenu })) : "";
  return settlement + lite("重置进度", resetProgress);
}

/** 战前偏好、玩法查询和旅程管理。 */
function moreMenu() {
  actions.length = keep;
  const status = !storage ? "无法存档，请保持页面开启"
    : g?.singleStage ? "单关挑战不覆盖原旅程" : "进度自动保存在此浏览器";
  const card = (title, picture, action) =>
    btn(title + art(picture, "65%"), action, "settingCard guideCard", title);
  settingsPage(
    "更多设置",
    btn("回标题", () => {
      if (g?.singleStage) restoreJourney();
      paint("cover");
    }, "settingsMore") +
      cameraButton(false) + speedButton(false) +
      '<h3 class="settingsSubtitle">旅人指南</h3>' +
      '<div class="settingCards">' +
        card("玩法说明", "g113", howTo) +
        card("召唤概率", "g111", () => odds(false, true, moreMenu)) +
      '</div><div class="journeyNote"><small>' + status +
        (g ? " · 旅程编号 " + esc(g.seed) : "") +
      "</small>" + journeyButtons() + "</div>",
    "继续",
    menu,
    "moreFolio",
  );
}


// ui/path.js
// 绘制关卡路线，处理定位和选关。
// 草地前五关取原画上方 941 × 1346 的风景区。其余路标按各境 440 × 3504 路线定位。
const firstMeadow = [
  [430, 1164],
  [753, 1006],
  [443, 730],
  [262, 562],
  [681, 428],
];

// 旧档只有历史最高关卡。收队后从零计算本局进度，永久解锁仍看 records。
function stageProgress(map) {
  return db.progress[map] ?? db.records[map] ?? 0;
}
/** 首通后等整局结算再开放下一境。单关临时队伍也要看原旅程。 */
function pendingUnlock(map) {
  const run = db.g;
  return run?.map === map - 1 && run.firstClear && run.clear >= 30 && !run.ending;
}
function mapUnlocked(map) {
  return !!WORLDS[map] && (map === 1 ||
    (db.records[map - 1] >= 30 && db.deferredUnlock !== map && !pendingUnlock(map)));
}
function lastUnlockedMap() {
  return WORLDS.findLastIndex((_, i) => mapUnlocked(i));
}
/** 默认定位到下一关，通关全境后停在第 30 关。 */
function journeyStage() {
  return Math.min(30, stageProgress(trialMap) + 1);
}
/** 判断关卡入口类型。参数：n（关卡号）。返回：入口类型标识。 */
function routeKind(n) {
  if (!Number.isInteger(n) || n < 1 || n > 30 || !mapUnlocked(trialMap)) return "locked";
  if (n > journeyStage()) return "locked";
  if (n === 1 && (!g || awaitingFirstRoll())) return "new";
  return g?.map === trialMap && g.stage === n ? "continue" : "single";
}
/** 生成关卡说明。参数：n（关卡号）。返回：标签文本。 */
function stageLabel(n) {
  return (
    "第 " +
    n +
    " 关 · " +
    (isBoss(n) ? "首领战" : [1, 2, 2, 3][(n - 1) % 5] + " 波交锋")
  );
}
/** 当前旅程可能落后于单关记录，默认回到本局而非历史最高点。 */
function currentStop() {
  return g?.map === trialMap && g.stage <= 30 ? g.stage : journeyStage();
}
function enterRoad(map) {
  if (!mapUnlocked(map)) return note("地图尚未解锁");
  if (map !== trialMap) trialPreview = null;
  trialMap = map;
  trialStage = currentStop();
  paint("path");
}
function launchLabel(n) {
  const kind = routeKind(n);
  if (kind === "locked") return "尚未解锁";
  if (kind === "new") return "出发冒险";
  if (kind === "continue") return "继续冒险";
  return n <= stageProgress(trialMap) ? "单关重温" : "挑战此关";
}
function stageButton(n, [x, y], inset = false) {
  const boss = isBoss(n), locked = routeKind(n) === "locked",
    done = stageProgress(trialMap) >= n, here = n === currentStop();
  const left = (100 * x) / (inset ? 941 : 440),
    top = (100 * y) / (inset ? 1346 : 3504);
  const classes = [
    "waypoint", boss && "chief", inset && "printed", left > 79 && "reverseFlag",
    locked ? "locked" : done && "cleared",
  ].filter(Boolean).join(" ");
  const seal = locked || done ? '<i class="seal">' + svg(locked ? "lock" : "check") + "</i>" : "";
  // 遇到折返较近的下一关，把提示牌收在伙伴脚边，避开上方的路标。
  let guide = "";
  if (here && !(g?.map === trialMap && g.stage > 30)) {
    const next = ROUTES[trialMap][n - (trialMap === 1 ? 5 : 0)];
    const right = left < 42;
    const compact = !inset && (next
      ? y - next[1] < 155 && Math.abs(next[0] - x - (right ? 96 : -96)) < 94
      : g && g.map !== trialMap);
    const caption = done && g?.map !== trialMap ? "已通关" : "当前关卡";
    guide = `<span class="wayGuide${right ? " onRight" : ""}${compact ? " compact" : ""}" aria-hidden="true">
      <span>${caption}</span>${art("p0", "100%")}</span>`;
  } else if (n % 10 === 0) {
    guide = art(enemyPicture(trialMap, roadChief(n)), "100%", "", "chiefPortrait" + (left < 42 ? " onRight" : ""));
  }
  return btn(
    `<span class="stageDigit${n > 9 ? " twoDigits" : ""}">${n}</span>` + seal + guide,
    locked && !boss ? null : () => inspectStage(n),
    classes, "第" + n + "关" + (boss ? "，查看首领悬赏" : "") +
      (locked ? "，已锁定，请先通过第" + (n - 1) + "关" : done ? "，已通过" : ""),
    `data-stage="${n}" aria-pressed="${n === trialStage}" style="left:${left}%;top:${top}%"`,
  );
}
/** 组装路线页面。 */
function routePage() {
  if (routeKind(trialStage) === "locked") trialStage = journeyStage();
  const meadow = trialMap === 1, start = meadow ? 6 : 1;
  const intro = meadow
    ? '<div class="meadowStart">' +
      firstMeadow.map((p, i) => stageButton(i + 1, p, true)).join("") + "</div>"
    : "";
  const road = ROUTES[trialMap].map((p, i) => stageButton(start + i, p)).join("");
  const title = WORLDS[trialMap].name;
  const resume = g && (g.stage > 30 || g.map !== trialMap)
    ? btn((g.stage > 30 ? "无尽" : "继续") + " · " + locationTitle(), resumeJourney, "liveJourney")
    : "";
  return `<div id="mapScroll" tabindex="0" aria-label="${title}，上下滑动选择第一至第三十关">
    <div class="roadRoll ${meadow ? "withMeadow" : ""}">
      ${intro}
      <div class="paintedRoad"><img alt="" src="art/road${trialMap}.webp" draggable="false">${road}</div>
    </div>
  </div>
  ${air(trialMap)}
  <div class="roadTop">
    ${btn(svg("back"), hub, "roadRound", "返回旅店")}
    ${btn(regionTitle(trialMap) + " · " + title + svg("chevron"), () => showPostcard(trialMap),
      "regionChoice", "切换地图，当前为" + title)}
    ${btn(svg("locate"), () => selectStage(currentStop(), true), "roadRound", "定位当前关卡")}
  </div>
  ${resume}
  ${btn(svg("grid") + "<b>快速选关</b><span>" + stageProgress(trialMap) + " / 30</span>",
    stageJournal, "quickStages", "快速选关，已通过 " + stageProgress(trialMap) + " 关")}
  <div class="pathDock">
    <div>${btn(stageLabel(trialStage), () => locateStage(trialStage, true),
      "selectedStage", "定位已选关卡", 'aria-live="polite"')}${routeLodge()}</div>
    ${btn(launchLabel(trialStage), startStage, "startStage routeAction")}
  </div>`;
}
/** 选中关卡。参数：n（关卡号）。返回：无。 */
function selectStage(n, center = false) {
  if (routeKind(n) === "locked") return;
  const previous = $('.waypoint[aria-pressed="true"]');
  previous?.setAttribute("aria-pressed", "false");
  trialStage = n;
  const current = $('[data-stage="' + n + '"]');
  current.setAttribute("aria-pressed", "true");
  $(".selectedStage").textContent = stageLabel(n);
  $(".startStage").textContent = launchLabel(n);
  const frame = $("#mapScroll").getBoundingClientRect();
  const pos = current.getBoundingClientRect();
  if (
    center || pos.top < frame.top + frame.height * 0.19 ||
    pos.bottom > frame.top + frame.height * 0.84
  )
    locateStage(n, true);
}
/** 滚动定位到指定关卡。参数：n（关卡号）、animate（是否使用动画）。返回：无。 */
function locateStage(n, animate = false) {
  const scroll = $("#mapScroll"),
    node = $('[data-stage="' + n + '"]');
  const frame = scroll.getBoundingClientRect();
  const pos = node.getBoundingClientRect();
  const target =
    n === 1 || (trialMap === 1 && n <= 5)
      ? scroll.scrollHeight
      : n === 30
        ? 0
        : scroll.scrollTop +
          pos.top +
          pos.height / 2 -
          frame.top -
          frame.height * 0.48;
  scroll.scrollTo({
    top: target,
    behavior: animate && !reduce() ? "smooth" : "instant",
  });
}
/** 绑定路线滚动和拖动操作。 */
function bindRoad() {
  const scroll = $("#mapScroll");
  locateStage(trialStage);
  if (trialMap === 1) {
    const sync = () => scroll.classList.toggle(
      "atInn", scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop <= 1,
    );
    sync();
    scroll.addEventListener("scroll", sync, { passive: true });
  }
  // Use native momentum for touch. Pointer capture begins only after a real
  // desktop drag, so clicking and dragging the same crest don't conflict.
  let drag = null;
  scroll.addEventListener("pointerdown", /* 开始拖动。参数：e。返回：无。 */ (e) => {
    if (e.pointerType === "mouse" && e.button === 0)
      drag = { y: e.clientY, top: scroll.scrollTop, id: e.pointerId };
  });
  scroll.addEventListener("pointermove", /* 滚动路线。参数：e。返回：无。 */ (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!(e.buttons & 1)) {
      drag = null;
      return;
    }
    const dy = drag.y - e.clientY;
    if (!drag.active) {
      if (Math.abs(dy) < 5) return;
      drag.active = true;
      scroll.setPointerCapture(e.pointerId);
    }
    scroll.scrollTop = drag.top + dy;
  });
  /** 结束路线拖动。参数：e（指针事件）。返回：无。 */
  const end = (e) => {
    if (e.pointerId !== drag?.id) return;
    if (drag.active) gateClick = performance.now() + 100;
    drag = null;
  };
  scroll.addEventListener("pointerup", end);
  scroll.addEventListener("pointercancel", end);
  scroll.addEventListener("lostpointercapture", end);
}
/** 按入口类型启动所选关卡。参数：无。返回：无。 */
function startStage() {
  const how = routeKind(trialStage);
  if (how === "locked") return note("请先通过上一关");
  if (how === "new") return launch();
  if (g && (["battle", "win", "fail", "end"].includes(g.phase) || nextRoll(g)))
    return resumeJourney();
  // 单关整备使用队伍副本，调整站位或合成伙伴不会改动原旅程。
  if (how === "single") g = challengeParty();
  visit("camp");
}
/** 继续存档时保留未结算的战斗和待领取的召唤。 */
function resumeJourney() {
  if (["battle", "win", "fail", "end"].includes(g.phase)) return paint();
  if (nextRoll(g)) return openBell();
  visit("camp");
}
/** 保留伙伴、站位、阵型和加成，不带入原旅程的待办事件、战报或随机进度。 */
function challengeParty() {
  const chosenLodge = departureLodge();
  // 旅程已结束、只有历史记录时，仍能用适级队伍重打已解锁的关卡。
  if (!g) {
    const party = stageParty(trialMap, trialStage, chosenLodge, previewSeed());
    party.singleStage = true;
    return party;
  }
  return {
    ...baseGame(previewSeed(), false, trialMap, chosenLodge),
    stage: trialStage,
    clear: trialStage - 1,
    singleStage: true,
    left: 0,
    team: copy(g.team),
    no: g.no,
    gold: g.gold,
    max: g.max,
    formation: g.formation,
    items: [...g.items],
    room: g.room?.slice(),
    boon: { ...g.boon },
  };
}
/** 离开单关，胜利时选中紧接着的关卡。 */
function leaveChallenge() {
  if (!g?.singleStage) return;
  trialMap = g.map;
  trialStage = Math.min(30, g.stage + Number(g.phase === "win"));
  g = db.g;
  b = null;
  replaying = false;
  paint("path");
}


// ui/destinations.js
// 明信片只记录正在浏览的地图，确认选择前保留原路线、所选关卡和出发旅店。
let postcardMap = 1;
const regionTitle = (m) => "第" + "〇一二三四五六七八九十"[m] + "境";
const routeMeter = (m) =>
  `<span class="routeMeter"><i style="width:${stageProgress(m) / 30 * 100}%"></i></span>`;
function routeLodge() {
  const name = INNS[departureLodge()];
  return btn(art("g5", "1.7em") + name + svg("chevron"), lodgePicker,
    "routeLodge", "选择出发旅店，当前为" + name);
}
function showPostcard(m) {
  postcardMap = m;
  paint("map");
}
function flipPostcard(step) {
  const count = WORLDS.length - 1;
  showPostcard(1 + (postcardMap - 1 + count + step) % count);
  afterArtwork(() => Transition.shift($(".vista"), step));
}
function mapCondition(m) {
  return pendingUnlock(m) ? "结束无尽后解锁" : "通关" + WORLDS[m - 1].name + "并结束旅程后解锁";
}
function mapAtlas() {
  modal("十境总览", '<div class="mapAtlas">' + WORLDS.slice(1).map(({name}, i) => {
    const m = i + 1, cleared = db.records[m] >= 30;
    return btn(
      art("view" + m, "100%") + `<b>${name}</b>` +
        (cleared ? '<span class="mapClearSeal" aria-hidden="true">已通关</span>' :
          !mapUnlocked(m) ? svg("lock") : ""),
      () => showPostcard(m), "mapbtn", regionTitle(m) + " " + name +
        (cleared ? "，已通关" : !mapUnlocked(m) ? "，未解锁" : ""),
      `aria-pressed="${postcardMap === m}"`);
  }).join("") + "</div>", close, "atlasSheet");
}
/** 每次只加载当前明信片的大图，十境缩略图用于总览。 */
function maps() {
  const m = postcardMap, title = WORLDS[m].name, open = mapUnlocked(m);
  const artScene = m === 1
    ? art("p2", "30%", "", "rabbit") + art("p4", "32%", "", "fox") + art("p0", "43%", "", "dog")
    : backArt("story/tale" + m);
  const dots = WORLDS.slice(1).map((w, i) => btn(
    "<i></i>", () => showPostcard(i + 1), "postDot", regionTitle(i + 1) + " " + w.name,
    `aria-pressed="${m === i + 1}"`)).join("");
  const launchNew = () => {
    if (!mapUnlocked(m)) return;
    // 先切到目标路线，取消重开时也能继续选关。
    enterRoad(m);
    launch();
  };
  return `<div class="postcard">
    <div class="vista">${artScene}</div>
    <div class="roadTop">
      ${btn(svg("back"), () => paint("path"), "roadRound", "返回选关")}
      <h2>选择地图</h2>
      ${btn(svg("atlas"), mapAtlas, "roadRound", "十境总览")}
    </div>
    ${btn(svg("chevron"), () => flipPostcard(-1), "postTurn postPrev", "上一境")}
    ${btn(svg("chevron"), () => flipPostcard(1), "postTurn postNext", "下一境")}
    <section class="cardPaper">
      <div class="regionNo">${regionTitle(m)}</div>
      <h2 aria-live="polite">${title}</h2>
      <span class="postmark">${pawPrint}${db.records[m] >= 30 ? "已通关" : "尾巴冒险团"}</span>
      ${open ? `<div class="postProgress">${routeMeter(m)}${stageProgress(m)} / 30 关</div>`
        : `<div class="postProgress">${svg("lock")}${mapCondition(m)}</div>`}
      <div class="postDots">${dots}</div>
      <div class="postActions">${open
        ? btn("新旅程", launchNew, "journeyAgain", "开始新旅程") +
          btn("进入路线" + svg("chevron"), () => enterRoad(m), "routeAction", "进入" + title)
        : btn("返回" + WORLDS[trialMap].name, () => paint("path"), "routeAction")}</div>
      ${routeLodge()}
    </section>
  </div>`;
}
function bindPostcardSwipe(panel, flip) {
  // 明信片整页翻动。阻止单指惯性滑动吞掉翻页后的第一次点击，双指仍可缩放。
  panel.addEventListener("touchmove", (e) => {
    if (e.touches.length === 1 && e.cancelable) e.preventDefault();
  }, { passive: false });
  let drag;
  panel.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
  });
  panel.addEventListener("pointercancel", () => { drag = null; });
  panel.addEventListener("pointerup", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag = null;
    if (Math.abs(dx) < Math.max(32, panel.clientWidth * .1) || Math.abs(dx) <= Math.abs(dy)) return;
    gateClick = performance.now() + 200;
    flip(dx < 0 ? 1 : -1);
  });
}


// ui/routeDetails.js
// 历史单关另建队伍。用预览时的种子生成遭遇，避免点进整备时小首领变了。
let trialPreview = null;
function previewSeed() {
  const seed = trialPreview?.map === trialMap ? trialPreview.seed : seedValue();
  trialPreview = null;
  return seed;
}
function roadEncounter(n) {
  if (g?.map === trialMap && g.stage <= 30 && (g.stage === n || routeKind(n) === "locked"))
    return { ...g, stage: n };
  if (trialPreview?.map !== trialMap)
    trialPreview = baseGame(seedValue(), false, trialMap, departureLodge());
  return { ...trialPreview, stage: n };
}
function roadChief(n) {
  return n % 10 === 0 ? "B" + n / 10 : bossCode(roadEncounter(n));
}
function inspectStage(n, fromJournal = false) {
  if (routeKind(n) !== "locked") selectStage(n, fromJournal);
  if (isBoss(n)) return roadPoster(n, fromJournal ? stageJournal : close);
  if (fromJournal) stageJournal();
}
/** 单关重温和继续本局都走原有整备入口，关卡锁定由 routeKind 统一判断。 */
function stageJournal() {
  actions.length = keep;
  const name = WORLDS[trialMap].name;
  const cells = seq(30).map((i) => {
    const n = i + 1, locked = routeKind(n) === "locked", done = stageProgress(trialMap) >= n;
    const boss = isBoss(n), big = n % 10 === 0;
    const emblem = big ? mob(roadChief(n), "100%", trialMap) : "";
    const current = n === currentStop();
    const mark = current ? pawPrint : done ? svg("check") : locked && boss ? svg("lock") : "";
    return btn(emblem + "<b>" + n + "</b>" + (boss && !big ? svg("crown") : "") +
      (mark ? `<i class="${current ? "currentMark" : ""}">${mark}</i>` : ""),
      locked && !boss ? null : () => inspectStage(n, true),
      "journalCell" + (locked ? " locked" : done ? " passed" : "") + (big ? " major" : ""),
      "第" + n + "关" + (boss ? "，查看首领悬赏" : "") +
        (locked ? "，未解锁" : done ? "，已通过" : "，已解锁"),
      `data-cell="${n}" aria-pressed="${trialStage === n}"`);
  }).join("");
  modal("快速选关",
    `<div class="journalView">${art("view" + trialMap, "100%")}
       <h3>${name}</h3>${art("p1", "115%", "", "journalCat")}</div>
     <div class="journalProgress">${pawPrint}已通过 ${stageProgress(trialMap)} / 30 关 ${routeMeter(trialMap)}</div>
     <div class="journalGrid">${cells}</div>
     <div class="journalKey"><span>${svg("check")}已通过</span><span>${svg("crown")}小首领</span>
       <span>${svg("lock")}待解锁</span></div>
     <div class="journalFoot"><b>第 ${trialStage} 关</b>
       ${btn(launchLabel(trialStage), startStage, "routeAction")}</div>`,
    close, "stageJournal");
}
/** 切换悬赏只翻看情报。点明确标有关号的按钮才挑战相应首领。 */
function roadPoster(n, back) {
  actions.length = keep;
  const code = roadChief(n), big = n % 10 === 0;
  const foe = WORLDS[trialMap].monsters[code];
  const locked = routeKind(n) === "locked";
  // 未解锁关卡还不能确定阵型。已开放的单关和继续旅程使用下一场的实际周期。
  const enemyFormation = locked ? null : previewEnemyFormation(roadEncounter(n));
  const { action, tip } = bountyTips(code, n, enemyFormation);
  const tabs = (big ? [10, 20, 30] : [5, 15, 25]).map((stage) =>
    btn(mob(roadChief(stage), "9.4cqw", trialMap) + stage + " 关",
      () => roadPoster(stage, back), "chiefTab", "查看第" + stage + "关悬赏",
      `aria-pressed="${stage === n}"`)).join("");
  modal((big ? "大" : "小") + "首领悬赏",
    `<div class="noticeArt" style="--land:url(art/view${trialMap}.webp)">
       ${mob(code, "100%", trialMap)}<span>第 ${n} 关</span></div>
     <h3>${foe.name}</h3><div class="noticeTips"><b>${action}</b><br>${tip}</div>
     <div class="chiefTabs">${tabs}</div>
     ${locked ? `<div class="chiefLock">${svg("lock")}通过第 ${n - 1} 关后解锁</div>`
       : btn(launchLabel(n) + " · 第 " + n + " 关", () => {
           selectStage(n);
           startStage();
         }, "routeAction")}`,
    back, "roadPoster");
}


// ui/statusFx.js
// 战场与说明页共用 24 × 24 的笔画。圆形为增益，尖角六边形为减益。
const statusPaths = {
  crane: "M2 7L10 10L14 3L16 9L22 6L14 17L7 20L9 14ZM10 10L14 17",
  mirror: "M3 7L12 3L21 7V18L12 21L3 18ZM3 7L12 11L21 7M12 11V20M8 8L16 5",
  rewind: "M10 5L3 12L10 19ZM21 5L14 12L21 19Z",
  reach: "M3 12H21M6 7L2 12L6 17M18 7L22 12L18 17M12 5V19",
  echo: "M8 20V10A6 6 0 0 1 20 10V20L17 17L14 20L11 17ZM12 10V11M16 10V11M3 9V18",
  comet: "M10 12L19 3M14 15L21 8M4 10L11 3M3 16A5 5 0 1 0 13 16A5 5 0 1 0 3 16",
  bell: "M4 15L6 12V9A6 6 0 0 1 18 9V12L20 15ZM9 19Q12 23 15 19M12 2V3",
  duet: "M4 8Q12 -1 20 8M2 13Q12 2 22 13M7 15L12 11L17 15L12 21Z",
  seed: "M12 21V10M12 17Q5 17 4 13Q11 12 12 17M12 13Q16 9 20 12Q18 16 12 15M5 6L12 10L19 6M8 3L12 10L16 3",
  twins: "M8 2L10 7L15 9L10 11L8 16L6 11L1 9L6 7ZM17 11L19 15L22 16L19 18L17 22L15 18L12 16L15 15Z",
  fuse: "M4 14A7 7 0 1 0 18 14A7 7 0 1 0 4 14M8 13L10 11M13 7L17 3M20 3L21 4M20 8H22",
  recoil: "M3 12H18M13 7L19 12L13 17M5 7L3 4M5 17L3 20M20 5L22 3M20 19L22 21",
  magnet: "M4 4H9V13A3 3 0 0 0 15 13V4H20V13A8 8 0 0 1 4 13ZM4 9H9M15 9H20",
  leash: "M3 4H15V9H3ZM6 10L12 19H19M12 10L6 19H3V15M19 19Q23 12 18 10",
  candy: "M6 12A6 6 0 1 0 18 12A6 6 0 1 0 6 12M6 12L2 8V16ZM18 12L22 8V16ZM10 16L14 8",
  hive: "M12 3L21 8V16L12 21L3 16V8ZM4 9H20M4 15H20",
  compass: "M3 12A9 9 0 1 0 21 12A9 9 0 1 0 3 12ZM8 16L10 10L16 8L14 14Z",
  reverse: "M3 12Q5 1 18 6L21 9M21 3V9H15M21 12Q19 23 6 18L3 15M3 21V15H9",
  island: "M2 17Q12 7 22 17M6 21H18M12 13L13 6M6 8Q11 0 18 8M10 3L13 6L18 3",
  knell: "M5 4H19M4 20H20M7 4V20M17 4V20M7 13L12 9L17 13M10 15L12 17L14 15",
  blade: "M5 19L18 6M8 16L8 12L16 4L21 3L20 8L12 16ZM4 12L12 20",
  guard: "M12 3L20 6Q20 17 12 21Q4 17 4 6ZM12 7V16M8 11H16",
  haste: "M7 4L15 12L7 20M14 4L22 12L14 20",
  wind: "M3 8H16C21 8 20 2 16 4M2 12H20M5 16H13C19 16 16 23 13 20",
  star: "M12 2L15 9L22 12L15 15L12 22L9 15L2 12L9 9Z",
  wing: "M4 20Q4 5 21 4L18 10L12 12L16 13L12 17ZM4 20L9 14",
  ward: "M12 3L21 8V16L12 21L3 16V8ZM8 12L11 15L16 9",
  drop: "M12 2Q5 11 5 14A7 7 0 0 0 19 14Q19 10 12 2ZM9 14Q9 17 12 17",
  plus: "M9 3H15V9H21V15H15V21H9V15H3V9H9Z",
  arrow: "M3 21L20 4M11 4H20V13M4 11L4 20H13",
  clock: "M4 4H20M4 20H20M6 4Q6 10 12 12Q18 10 18 4M6 20Q6 14 12 12Q18 14 18 20",
  down: "M12 3V19M4 12L12 20L20 12M4 5L7 8M20 5L17 8",
  broken: "M10 4L4 6Q4 15 10 20M15 4L20 6Q20 16 14 20M14 4L9 12H15L10 20",
  lag: "M4 5L12 12L20 5M4 13L12 20L20 13",
  anchor: "M12 9V21M4 14Q12 27 20 14M3 17V13H7M21 17V13H17M9 6A3 3 0 1 0 15 6A3 3 0 1 0 9 6",
  target: "M5 12A7 7 0 1 0 19 12A7 7 0 1 0 5 12M12 2V8M12 16V22M2 12H8M16 12H22",
  blind: "M2 12Q12 -1 22 12Q12 25 2 12M4 20L20 4",
  crack: "M4 4L10 10L4 12L12 21L13 15L20 17L15 11L21 5L11 7Z",
  blunt: "M3 20L9 14M4 10L14 20M10 14L8 8L14 9L13 4H20V10L15 15",
  skull: "M8 20V17C-1 13 4 3 12 3C20 3 25 13 16 17V20ZM8 11L9 12M16 11L15 12M12 17V20",
  wilt: "M12 21V13Q12 3 4 5L3 11L9 9M12 16Q14 9 21 9Q21 17 12 16M18 3V5",
  link: "M8 10L5 13A4 4 0 0 0 11 19L14 16M10 8L13 5A4 4 0 0 1 19 11L16 14M8 16L16 8",
  spiral: "M13 12C15 8 8 7 8 12C8 18 18 19 19 12C20 1 3 1 3 12Q3 20 13 21",
  lock: "M5 10H19V21H5ZM8 10V7A4 4 0 0 1 16 7V10M12 14V17",
  mute: "M3 9H6L12 4V20L6 15H3ZM16 9L22 15M16 15L22 9",
  shout: "M12 3L21 7V16L12 21L3 16V7ZM12 7V12M12 16V16.5",
  moon: "M18 18A9 9 0 1 1 9 3Q8 16 20 16Z",
  ice: "M12 2V22M3 7L21 17M3 17L21 7M9 4L12 7L15 4M9 20L12 17L15 20",
  flame: "M10 21C1 17 6 11 7 8L10 12Q14 9 12 2Q25 15 14 21L12 16Z",
  heart: "M12 20L4 12C-1 5 8 1 12 7C16 1 25 5 20 12Z",
  note: "M9 17V6L20 3V14M9 17A3 3 0 1 0 3 17A3 3 0 1 0 9 17M20 14A3 3 0 1 0 14 14A3 3 0 1 0 20 14",
  flag: "M5 21V4Q10 2 15 5L21 4V14Q16 16 11 13H5",
  sun: "M7 12A5 5 0 1 0 17 12A5 5 0 1 0 7 12M12 2V4M12 20V22M2 12H4M20 12H22M5 5L6 6M18 18L19 19M5 19L6 18M18 6L19 5",
  bolt: "M14 2L4 14H11L10 22L20 9H13Z",
  vial: "M8 3H16M10 3V9L4 18Q3 21 7 21H17Q21 21 20 18L14 9V3M8 14H16",
  tracks: "M4 7Q4 2 8 3Q12 4 10 11H5ZM6 15H10M14 12Q14 7 18 8Q22 9 20 16H15ZM16 20H20",
  split: "M3 3H9V8M21 3H15V8M3 21H9V16M21 21H15V16M9 12H15",
  frost: "M4 4L20 20M4 20L20 4M3 10V4H9M15 4H21V10M21 14V20H15M9 20H3V14",
  eye: "M2 12Q12 -1 22 12Q12 25 2 12ZM9 12A3 3 0 1 0 15 12A3 3 0 1 0 9 12",
};
// 参数 q 使用百分数，和技能表中的显示单位一致。
const statusNumber = (n) => +n.toFixed(2);
const statusSigns = {
  giftCrane: ["纸鹤", "crane", (q) => "普攻命中后，为生命比例最低的友军提供相当于自身攻击" + q + "%的护盾，持续2秒"],
  giftMirror: ["镜匣", "mirror", (q, permanent, enemy) =>
    (enemy ? "受到直接攻击时，储存所损失生命的" : "受到直接攻击时，储存本次伤害的") + q + "%，下次普攻命中时" +
    (permanent ? "追加法伤，最多为当前攻击力的" + statusNumber(ENEMY_MIRROR_CAP * 100) + "%，释放后清空" : "全部化为追加法伤") + (enemy ? "" : "。伤害包括损失的生命和护盾实际抵挡的部分")],
  giftRewind: ["回溯", "rewind", (q, permanent, enemy, b) => (permanent ? "每" + GIFT_CYCLE / 20 + "秒比较一次生命值，" : "记下当前生命，到期时") + "回复这段时间净损失生命的" + healingPercent(2*q, b) + "%"],
  giftReach: ["长臂", "reach", (q) => "普攻距离延长" + statusNumber(q/20) + "格，技能范围不变"],
  giftEcho: ["留影", "echo", (q) => "普攻命中0.4秒后，残影追击造成攻击" + q + "%的法伤。目标倒下则追击离它最近的敌人"],
  giftComet: ["星步", "comet", (q) => "每主动移动1.5格，就向最近的敌人发射星弹，造成自身攻击" + statusNumber(q*1.5) + "%的法伤"],
  giftBell: ["净铃", "bell", (q, permanent, enemy, b) => "每秒解除自身1项异常，并回复自身攻击" + healingPercent(q, b) + "%的生命。若没有可解除的异常，改为对最近的敌人造成自身攻击" + statusNumber(q/2) + "%的法伤"],
  giftRelay: ["合奏", "duet", (q) => "施放主动技能后，攻击最高的队友追击离施法者最近的敌人，造成自身攻击" + statusNumber(2*q) + "%的法伤。独自作战时由自己追击"],
  giftSeed: ["蒲公英", "seed", (q, permanent) => (permanent ? "每" + GIFT_CYCLE / 20 + "秒" : "到期时") + "送给最近的队友1项随机增益，强度" + q + "%，持续2秒。独自作战时送给自己。不会抽到蒲公英"],
  giftTwins: ["孪星", "twins", (q) => "每次实际回复生命时，向最近的敌人发射星弹，造成实际回复量" + q + "%的法伤"],
  hexFuse: ["焰种", "fuse", (q) => "到期或倒下时引爆，对自身和2格内至多两名同伴造成施法者攻击" + statusNumber(2*q) + "%的法伤"],
  hexRecoil: ["走火", "recoil", (q) => "普攻命中后误伤3格内最近的同伴，造成自身攻击" + q + "%的法伤。附近无同伴则反噬自身"],
  hexMagnet: ["磁心", "magnet", (q) => "每秒吸引3格内最近两名同伴靠近至多1格，各受施法者攻击" + statusNumber(q/2) + "%的法伤。首领不移动"],
  hexLeash: ["牵线", "leash", (q) => "首次离开初始位置达到2格时被拉回并受到施法者攻击" + statusNumber(2*q) + "%的法伤，首领只受伤害"],
  hexCandy: ["糖罐", "candy", (q, permanent, enemy, b) => "连续两次直接命中来自不同伙伴时，后一次攻击者回复施法者攻击" + healingPercent(q, b) + "%的生命"],
  hexHive: ["蜂巢", "hive", (q) => "每受到3次直接命中，蜂群追加施法者攻击" + statusNumber(2*q) + "%的法伤"],
  hexCompass: ["迷途", "compass", (q) => "选敌范围比普攻射程远" + statusNumber(q/20) + "格，优先追击范围内最远的目标。被嘲讽时仍优先攻击嘲讽者"],
  hexReverse: ["逆转", "reverse", (q, permanent, enemy, b) => "下次普攻改为给攻击目标回复自身攻击" + healingPercent(q, b) + "%的生命，随后消失"],
  hexLonely: ["孤岛", "island", (q) => "每秒检查一次，2格内没有同伴时受到施法者攻击" + statusNumber(2*q) + "%的法伤"],
  hexKnell: ["丧钟", "knell", (q) => "同伴倒下时受到施法者攻击" + statusNumber(2*q) + "%的法伤，每0.5秒至多一次"],
  giftPower: ["强攻", "blade", (q) => "攻击提高" + q + "%"],
  giftGuard: ["铁壁", "guard", (q) => "护甲和魔抗各增加" + q + "点"],
  giftRate: ["迅击", "haste", (q) => "攻速提高" + q + "%"],
  giftStride: ["疾行", "wind", (q) => "移速提高" + q + "%"],
  giftCrit: ["会心", "star", (q) => "直接攻击暴击率增加" + q + "个百分点"],
  giftDodge: ["轻盈", "wing", (q) => "闪避率增加" + statusNumber(q / 2) + "个百分点"],
  giftWard: ["坚韧", "ward", (q) => "减伤增加" + q + "个百分点"],
  giftDrain: ["汲取", "drop", (q, permanent, enemy, b) => "直接攻击命中后，自身回复目标本次损失生命的" + healingPercent(q, b) + "%"],
  giftRegen: ["新生", "plus", (q, permanent, enemy, b) => "每秒回复最大生命的" + giftRegenPercent(q, permanent, b) + "%"],
  giftPierce: ["穿透", "arrow", (q) => "无视目标" + statusNumber(Math.min(80, q * 2)) + "%的护甲和魔抗"],
  giftTempo: ["蓄能", "clock", (q) => "主动技能冷却恢复速度提高" + q + "%"],
  hexPower: ["衰弱", "down", (q) => "攻击降低" + q + "%"],
  hexGuard: ["破甲", "broken", (q) => "护甲和魔抗各减少" + q + "点"],
  hexRate: ["迟缓", "lag", (q) => "攻速降低" + q + "%"],
  hexSnare: ["泥足", "anchor", (q) => "移速降低" + q + "%"],
  hexFlaw: ["破绽", "target", (q) => "受到直接攻击时，被暴击的概率增加" + q + "个百分点"],
  hexBlind: ["失准", "blind", (q) => "直接攻击被闪避的概率增加" + statusNumber(q / 2) + "个百分点"],
  hexVulnerable: ["易伤", "crack", (q) => "受到的伤害提高" + q + "%"],
  hexBlunt: ["钝刃", "blunt", (q) => "普攻伤害降低" + q + "%"],
  hexDecay: ["蚀心", "skull", (q) => "每秒受到施法者攻击力" + q + "%的法伤"],
  hexWither: ["枯萎", "wilt", (q) => "获得的治疗和新护盾降低" + statusNumber(Math.min(80, q * 2)) + "%"],
  hexLink: ["传导", "link", (q) => "受到直接攻击后，3格内最近的同伴受到相当于本次损失生命" + q + "%的法伤"],
  stun: ["眩晕", "spiral", "无法移动、普攻或施法"],
  cc: ["禁锢", "lock", "无法移动"],
  mute: ["沉默", "mute", "无法施放技能"],
  taunt: ["嘲讽", "shout", "优先攻击嘲讽者"],
  dark: ["暗幕", "moon", "受到的治疗降低25%"],
  slow: ["减速", "tracks", "移动速度降低"],
  iceShard: ["冰棱", "frost", "攻速降低10%。同时受到冻僵时，只计算冻僵"],
  spores: ["腐孢", "wilt", "受到的治疗降低15%。有暗幕或腐朽时，腐孢不生效"],
  frostGuard: ["霜封", "frost", "下一次招式的伤害降低8%，预警时间不变"],
  frail: ["冻僵", "frost", "攻速降低20%"],
  mist: ["迷雾", "wind", "攻速降低15%"],
  rot: ["腐朽", "wilt", "受到的治疗降低35%"],
  weak: ["虚弱", "down", "攻击降低"],
  exposed: ["暴露", "split", "受到的伤害提高"],
  shred: ["蚀魔", "broken", "魔抗降低20点"],
  chill: ["寒意", "ice", "攻速降低"],
  poison: ["中毒", "vial", "每秒受到毒素法伤"],
  burn: ["灼烧", "flame", "每秒受到火焰法伤"],
  marked: ["群猎", "eye", "其他拥有群猎的伙伴直接命中时，伤害提高"],
  airborne: ["击飞", "wing", "被摔到空中"],
  dusk: ["薄暮", "moon", "薄暮光环降低移速"],
  iron: ["护甲扣", "guard", "双防各增加35点"],
  roarGuard: ["战吼", "guard", (q) => q ? "护甲和魔抗各增加" + q + "点" : "嘲讽被抵抗时，自身双防提高4秒"],
  combo: ["连击", "haste", "攻速提高"],
  immune: ["免疫", "ward", "免疫控制和异常"],
  chorus: ["赞歌", "note", "伤害和双防提高，治疗量与护盾量不变"],
  frenzy: ["狂热", "flame", "直接伤害提高25%"],
  chase: ["顺风", "wind", "攻速和移速各提高40%"],
  horn: ["号角", "note", "攻速提高15%"],
  bondEnd: ["分担", "link", "由伙伴分担直接伤害"],
  evade: ["闪避", "wing", "闪避率增加15个百分点"],
  stealth: ["隐身", "moon", "暂时无法被选为目标"],
  hidden: ["潜伏", "moon", "潜行至后排"],
  shield: ["护盾", "guard", "优先抵消受到的伤害"],
  ambush: ["伏击", "blade", "下次普攻追加伤害"],
  flank: ["侧翼", "wind", "沿侧翼快速接近后排"],
  prayer: ["祈祷", "heart", "每秒回复生命"],
  lucky: ["悠然", "heart", "受到的伤害降低"],
  oath: ["守誓", "ward", "护盾挡下直接攻击后立即反击，光环还会降低其他队友的承伤"],
  judgment: ["裁决", "blade", "裁决光环提高伤害"],
  focus: ["众矢", "guard", "被瞄准时双防提高"],
  sun: ["暖阳", "sun", "暖阳光环提高攻速"],
  steady: ["安定", "ward", "异常持续时间缩短"],
  banner: ["护旗", "flag", "护甲增加15点"],
  lamp: ["问诊", "flame", ITEM[102].desc],
  bamboo: ["竹林", "ward", "低于半血时，受到的伤害降低9%"],
  bath: ["柚子汤", "drop", ITEM[112].desc],
  wall: ["护身", "ward", (q) => q ? `减伤增加${q}个百分点` : "减少受到的伤害"],
  retinue: ["众志成城", "guard", bossPassives.B2[1]],
  daybreak: ["破晓", "sun", bossPassives.B3[1]],
  edge: ["磨爪", "blade", (q) => q ? `攻击提高${q}%` : "提高攻击"],
  feather: ["轻羽", "wing", (q) => q ? `攻速提高${q}%` : "提高攻速"],
  stone: ["岩衣", "guard", (q) => q ? `护甲和魔抗各增加${q}点` : "提高护甲和魔抗"],
  spring: ["甘泉", "plus", (q) => q ? `受到的治疗提高${q}%` : "提高受到的治疗量"],
  ember: ["火星", "star", (q) => q ? `暴击率增加${q}个百分点` : "提高暴击率"],
  breeze: ["轻步", "wind", (q) => q ? `移速提高${q}%` : "提高移速"],
  drum: ["鼓点", "note", (q) => q ? `攻速提高${q}%（${q / 4}/6层）` : TAL[112].desc],
  veil: ["云团", "moon", TAL[96].desc],
  plank: ["圆盾", "guard", ITEM[100].desc],
  alarm: ["早铃", "clock", ITEM[104].desc],
};
const negativeSigns = new Set([...impairments, "poison", "burn", "marked", "airborne", "dusk"]);
const timedSigns = [
  ...impairments, ...giftPool, "poison", "burn", "airborne", "iron", "roarGuard", "combo",
  "immune", "chorus", "frenzy", "chase", "horn", "bondEnd", "evade", "stealth", "hidden",
];
/** 查出单位真实携带的状态。施法后摇、冷却、天赋触发记录不当作状态展示。 */
function activeSigns(b, u) {
  if (!alive(u)) return [];
  const keys = timedSigns.filter((k) => u[k] > b.t);
  if (guard(u)) keys.push("shield");
  if (u.ambush) keys.push("ambush");
  if (u.flank) keys.push("flank");
  if (u.marked > b.t && b.units.some((z) => alive(z) && z.id !== u.mark && bonus(z, 3)))
    keys.push("marked");
  if (u.tal === 96 && b.t < veilDuration) keys.push("veil");
  if (!u.enemy) {
    if (b.jobs.some((j) => j.kind === "prayer" && j.v === u.id)) keys.push("prayer");
    if (flags(b, 100) && u.dist < 3 && u.taken < 6) keys.push("plank");
    if (flags(b, 104) && !u.hasCast) keys.push("alarm");
  }
  return keys.concat(u.auras || []);
}

// 所有图标只按增减益分底色。文字和光效仍保留各自的主题色。
const signBackground = (key) => negativeSigns.has(key) ? "#843dc5" : "#de6000";
const signColors = {
  gift: ["#196b59", "#72f6bb"], hex: ["#96394c", "#ff8873"],
  ice: ["#275a97", "#72e1ff"], venom: ["#64508e", "#e5a2ff"],
  fire: ["#b6381f", "#ffab45"], gold: ["#94601e", "#ffda61"],
  sky: ["#236480", "#83e6ff"],
};
function signTheme(key) {
  if (["giftReach", "giftComet", "giftEcho", "giftRewind"].includes(key)) return signColors.sky;
  if (["giftBell", "giftRelay", "giftTwins"].includes(key)) return signColors.gold;
  if (["hexFuse", "hexHive", "hexRecoil"].includes(key)) return signColors.fire;
  if (["hexMagnet", "hexLeash", "hexLonely"].includes(key)) return signColors.ice;
  if (["hexReverse", "hexKnell", "hexCompass"].includes(key)) return signColors.venom;
  if (["burn", "taunt", "hexVulnerable", "hexPower", "hexBlunt"].includes(key)) return signColors.fire;
  if (["chill", "frail", "slow", "hexSnare", "cc"].includes(key)) return signColors.ice;
  if (["stun", "mute", "dark", "mist", "rot", "poison", "hexDecay", "hexLink", "hexBlind", "hexWither", "dusk"].includes(key)) return signColors.venom;
  if (["giftStride", "giftRate", "giftDodge", "giftTempo", "stealth", "chase", "immune"].includes(key)) return signColors.sky;
  if (["giftPower", "giftCrit", "giftPierce", "sun", "shield", "frenzy", "iron"].includes(key)) return signColors.gold;
  return negativeSigns.has(key) ? signColors.hex : signColors.gift;
}
const signShape = (key) => negativeSigns.has(key)
  ? "M12 -3L26 3V17L12 28L-2 17V3Z"
  : "M-3 12A15 15 0 1 0 27 12A15 15 0 1 0 -3 12";
function signIcon(key) {
  const [, icon] = statusSigns[key];
  return `<svg class="signIcon" viewBox="-5 -5 34 35" aria-hidden="true"><path d="${signShape(key)}" fill="${signBackground(key)}"/>
    <path d="${statusPaths[icon]}" stroke="#fffbe1" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
function signDescription(key, q = 0, permanent = false, enemy = permanent, b) {
  const describe = statusSigns[key][2];
  return typeof describe === "function" ? describe(statusNumber(q), permanent, enemy, b) : describe;
}
const signatureRules = {
  S1: "每主动移动1.5格发射1颗星弹。错开站位，避免奔袭贯穿多人。",
  S2: "巨盾吸收的直接伤害为镜匣蓄力。尽快击碎巨盾可清空蓄力。",
  S3: "普攻命中0.4秒后，残影追加首领攻击15%的法伤。注意保护后排。",
  S4: "首领和随从实际回复生命时，都能向最近的伙伴发射星弹，造成实际回复量15%的法伤。可打断治疗或施加枯萎。",
  S5: "每5秒送出1项强度15%的随机增益，持续2秒，优先给召来的斥候。尽快清理随从。",
  B1: "破阵冲锋沿途最多发射3颗星弹，每颗造成首领攻击22.5%的法伤。前后排应错开站位。",
  B2: "首领施法后，攻击最高的随从追击，造成自身攻击30%的法伤。清除随从可阻止追击。",
  B3: "每5秒回复本周期净损失生命的27%。半血破晓后停止回溯。",
};
function signRow(key, q, duration = "", permanent = false, code = "", b) {
  let description = signDescription(key, q, permanent, permanent || !!code, b);
  if (signatureGift[code] === key && permanent) {
    if (code === "S2") description = "巨盾吸收直接伤害的15%化为下次普攻追加法伤，最多为自身攻击的75%，巨盾消失时清空";
    if (code === "B2") description = "施法后攻击最高的随从追击，造成其攻击30%的法伤，独自作战时无效";
    if (code === "S5") description = "每5秒转赠一项15%随机增益，持续2秒，优先给召来的斥候，其次最近同伴，独自作战时给自己";
    if (code === "B3" && (!b || b.balanceVersion >= 8)) description = signatureRules.B3;
  }
  if (code === "E30" && key === "giftMirror" && !permanent)
    description += "，每次最多为自身攻击的50%";
  return `<div class="signRow">${signIcon(key)}
    <b style="color:${signTheme(key)[0]}">${statusSigns[key][0]}</b><span>${description}</span>${duration}</div>`;
}
function poolStrength(id, lv, tier) {
  const d = SK[id.slice(0, 2)].tuning[Math.max(0, tier - 1)];
  return buff(lv) * (id === "H2p" ? d.p : id === "M3" ? d.effect : d.a);
}
function signPoolTable(pool, name, q) {
  return `<details class="signPool">
    <summary>随机${name} · ${pool.length} 种</summary>
    <small>同名效果只保留较强的一项，强度相同时刷新持续时间。</small>
    ${pool.map((k) => signRow(k, q)).join("")}
    <small>暴击率上限 ${chanceText(HIT_CAPS.crit)}，闪避率上限 ${chanceText(HIT_CAPS.dodge)}，减伤上限 65%。</small></details>`;
}
/** 图鉴、技能便签和效果小窗共用候选状态及抽取规则。 */
function skillPools(id, rank = 1) {
  const tips = {
    K1: "首份祝福根据职业抽取。盾卫和圣骑士系可获得镜匣、铁壁或坚韧。牧师和吉祥物系可获得蓄能、纸鹤或合奏。法师系可获得蓄能、合奏或穿透。其他职业可获得迅击、会心或留影。",
    K2: rank===3 ? "仅剩1名敌人时，先从衰弱、迟缓、失准、钝刃和逆转中抽1项，再从破甲、破绽、易伤和枯萎中抽1项。" : "敌人密集时更容易抽到传导、磁心或焰种。敌人落单时更容易抽到孤岛。擅长治疗或加盾的敌人更容易受到枯萎。只有1名敌人且没有援军时，不会抽到传导、磁心或丧钟。",
    M3: rank >= 2 ? "全员满血时只攻击。只有1名敌人且没有援军时，不会抽到传导、磁心或丧钟。" : "全员满血时若抽到治疗，只会附加镜匣、留影、合奏、强攻或迅击。只有1名敌人且没有援军时，不会抽到传导、磁心或丧钟。",
  };
  const pools = [];
  if (["K1", "H2p", "M3"].includes(id)) pools.push([giftPool, "增益"]);
  if (["K2", "M3"].includes(id)) pools.push([hexPool, "减益"]);
  return { pools, tip: tips[id] };
}
function poolDetails(id, lv, tier) {
  const { pools, tip } = skillPools(id, tier);
  if (!pools.length) return "";
  const q = poolStrength(id, lv, tier);
  return (tip ? "<small>" + tip + "</small>" : "") +
    pools.map(([pool, name]) => signPoolTable(pool, name, q)).join("");
}
// 常规状态的数值沿用战场说明。补充典型来源，方便从图标追溯到技能、天赋和道具。
const signSources = {
  stun: "震地阵、魔剑士的冰冻剑", cc: "敌方战技「绊索」「缠根」",
  taunt: "盾卫的震地战吼", dark: "敌方战技「灯咒」、月影戏院的暗幕",
  slow: "霜法师的冰风暴、敌方战技「缓击」", frail: "敌方战技「冰锥」、落雪松原的雪阵",
  iceShard: "落雪松原的霜术士", spores: "萤火菌林的毒瓶师", frostGuard: "三转霜法师的冰风暴",
  rot: "萤火菌林的首领招式", exposed: "敌方战技「标记」「雷印」",
  chill: "霜法师的被动「寒意」", poison: "毒刀的淬毒、敌方战技「毒雾」",
  burn: "焰术师的引燃、敌方战技「火油」", marked: "狼的动物天赋「群猎」",
  airborne: "摔跤手的远掷摔", dusk: "暮雾使的薄暮光环",
  iron: talentLabel(98) + " · " + TAL[98].desc, combo: "连拳手的疾风三连",
  roarGuard: "盾卫的震地战吼，多个敌人抵抗时不叠加",
  immune: "清泉阵净化成功后生效，持续 2 秒", chorus: "吟游者的英雄赞歌",
  frenzy: [62, 65, 80, 89].map(talentLabel).join(" "),
  chase: talentLabel(100) + " · " + TAL[100].desc,
  horn: "敌方战技「鼓舞」", stealth: "忍者的遁影", hidden: "潜伏兵种入场后绕至后排",
  shield: "圣骑士的守誓、壁垒阵、铁甲阵和山海阵",
  ambush: "忍者的遁影", flank: "忍者的侧翼疾行", prayer: "圣职者的春潮祷告",
  lucky: "吉祥物的慢悠悠", oath: "誓约骑士的守誓光环", judgment: "裁决骑士的裁决光环",
  focus: "盾卫的众矢之盾", sun: "暖阳使的暖阳光环", steady: "卡皮巴拉的动物天赋「情绪稳定」",
  banner: "敌方旗手周围 2 格内的友军", retinue: "第二位大首领的被动「众志成城」",
  daybreak: "第三位大首领的被动「破晓」",
  bamboo: itemLabel(40), lamp: itemLabel(102), bath: itemLabel(112), plank: itemLabel(100), alarm: itemLabel(104),
  veil: talentLabel(96), drum: talentLabel(112),
  ...Object.fromEntries(["wall", "edge", "feather", "stone", "spring", "ember", "breeze"].map((key) =>
    [key, Object.entries(talentBonuses).filter(([, entry]) => entry[1][key])
      .map(([id]) => talentLabel(id)).join(" ") + "等天赋，数值随天赋变化。"])),
};
function signGuide(key) {
  const harmful = negativeSigns.has(key);
  const random = giftPool.includes(key) || hexPool.includes(key);
  const cleanse = harmful
    ? `<p class="guideNote">${impairments.includes(key) ? "可以通过净化解除。" : "常规净化无法解除此状态。"}</p>`
    : "";
  if (!random) {
    const source = signSources[key];
    return `<h4>状态效果</h4><p>${signDescription(key)}</p>` +
      (source ? `<h4>常见来源</h4><p>${source}</p>` : "") + cleanse;
  }
  // 随机状态没有统一强度。取实际的一转技能为例，另列敌方永久版的结算方式。
  const skill = harmful ? "K2" : "K1";
  const q = poolStrength(skill, 1, 1);
  const sources = harmful ? [SK.K2.name, SK.M3.name] : [SK.K1.name, SK.H2.passive.name, SK.M3.name];
  const fixed = {
    giftRate: "回旋斩", giftMirror: "震地战吼、同心誓、镜卫、巨盾长", giftRewind: "同心誓、终幕首领",
    giftDrain: "黑暗之剑、双斧手", giftPierce: "贯虹气功波", giftTwins: "春潮祷告、灯塔师",
    giftBell: "双生圣盾", giftRelay: "英雄赞歌、围攻首领", giftSeed: "驯兽员",
    giftGuard: "持盾兵", giftCrane: "机修师", giftComet: "奔袭者、冲锋首领",
    giftTempo: "战鼓手", giftEcho: "号手、夜行客", giftRegen: "游医",
    hexFlaw: "箭雨、破盾兵", hexHive: "疾风三连", hexLonely: "远掷摔",
    hexLink: "逐星贯日、闪电剑、引雷师的雷印", hexBlunt: "冰风暴", hexBlind: "遁影",
    hexWither: "三叶飞刀、毒瓶师", hexFuse: "火焰剑、流星雨、炮手", hexRate: "冰冻剑、霜术士",
    hexLeash: "缚网手", hexRecoil: "提灯使",
  }[key];
  const permanent = harmful ? "" :
    `<h4>敌方永久增益</h4><p>${signDescription(key, ENEMY_GIFT_POWER * 100, true)}</p>`;
  return `<h4>效果示例 · ${SK[skill].name} Lv.1</h4>
    <p class="soft">一转　·　状态持续 ${SK[skill].tuning[0].secs} 秒　·　强度 ${q}%</p>
    <p>${signDescription(key, q)}</p>
    <p class="guideNote">实际强度和时长由来源决定。同名效果保留较强的一项，强度相同时刷新持续时间。</p>
    <h4>随机施加该状态的技能</h4><p>${sources.join("、")}</p>` +
    (fixed ? "<h4>指定来源</h4><p>" + fixed + "</p>" : "") +
    (harmful ? "" : "<h4>随机天赋</h4>" + talentInfo(119)) + permanent + cleanse;
}

/** 暂停时查看所有状态，包括画布上轮换显示的图标。 */
function statusReport(b) {
  const sides = [false, true].map((enemy) => {
    const rows = by(b.units.filter((u) => u.enemy === enemy && alive(u)), (u) => u.x)
      .map((u) => {
        const keys = activeSigns(b, u);
        // 没有临时增益时也可核对合成伙伴带入战斗的两个动物天赋。
        const traits = enemy ? enemyAbilities(b.map, u.code, u.trick, u.region, u.regionUsed)
          : u.sub != null ? animalTalentRows(u) : "";
        if (!keys.length && !traits) return "";
        const who = enemy ? mob(u.code, "8cqw", b.map, u.variant) : hero(u, "8cqw");
        return `<h4>${who} ${u.elite ? "精英 · " : ""}${esc(u.name)}</h4>` + traits + keys.map((k) => {
          const end = k === "shield" ? Math.max(...u.sh.map((s) => s.end)) :
            k === "veil" ? veilDuration : k === "prayer" ? Math.max(...b.jobs.filter((j) =>
              j.kind === "prayer" && j.v === u.id).map((j) => j.at)) : u[k];
          const time = end === PERMANENT ? "<em>永久</em>" :
            end === conditionalEnd(b) && k === "giftGuard" && u.code === "E02" ? "<em>有盾时</em>" :
            end === conditionalEnd(b) && k === "giftDrain" && u.code === "E17" ? "<em>半血以下</em>" :
            end > b.t && (timedSigns.includes(k) || ["shield", "prayer", "veil", "marked"].includes(k))
            ? `<em>${(Math.ceil((end - b.t) / 2) / 10).toFixed(1)}秒</em>` : "";
          const progress = k === "giftMirror" ? "待释放 " + Math.floor(mirrorReleasePower(u)) :
            k === "hexHive" ? "命中 " + u.hiveHits + "/3" :
            k === "giftRewind" ? "记录生命 " + u.rewindHp :
            k === "giftComet" ? "已走 " + u.cometDistance.toFixed(1) + "/1.5 格" : "";
          const info = progress ? `<span class="signProgress">${progress}<br>${time}</span>` : time;
          const value = k === "drum" ? Math.min(6, u.hits) * 4 :
            k === "roarGuard" ? u.roarGuardBy :
            talentStatsFor(b, u.tal)?.[k] ?? (u[k + "By"] || 0) * 100;
          return signRow(k, value, info, end === PERMANENT, u.code, b);
        }).join("");
      }).join("");
    return rows ? "<h3>" + (enemy ? "敌人" : "伙伴") + "</h3>" + rows : "";
  }).join("");
  return sides ? '<div class="signList"><small>橘色圆形为增益，紫色尖角为减益。金边表示本场永久增益，金冠标记精英。按站位从左到右排列。</small>' +
    sides + "</div>" : "<p>场上暂时没有增益或减益。</p>";
}

// 动画只读战斗时钟。每局单独缓存图形和首次出现的时间，暂停时不推进。
function statusRenderer(c, calm, layout) {
  const shapes = new Map(), seen = new WeakMap();
  function path(d) {
    if (!shapes.has(d)) shapes.set(d, new Path2D(d));
    return shapes.get(d);
  }
  function track(b, u) {
    const old = seen.get(u);
    if (old?.tick === b.t) return old.effects;
    const effects = activeSigns(b, u).map((key) => {
      const prior = old?.effects.find((s) => s.key === key);
      const start = u.time?.[key] ?? prior?.start ?? b.t;
      const quiet = u.auras?.includes(key) || ["marked", "alarm", "plank", "veil"].includes(key);
      const [label, icon] = statusSigns[key], [, light] = signTheme(key);
      return { key, start, quiet, label, icon, background: signBackground(key), light,
        permanent: u[key] === PERMANENT, harm: negativeSigns.has(key) };
    });
    effects.sort((a, z) => Number(a.quiet) - Number(z.quiet) || z.start - a.start);
    seen.set(u, { tick: b.t, effects });
    return effects;
  }

  // 每种状态的图案同时用于生效瞬间的粒子和持续徽记。
  function glyph(s, x, y, scale) {
    c.save();
    c.translate(x, y);
    c.scale(scale, scale);
    c.translate(-12, -12);
    c.lineWidth = 2.7;
    c.strokeStyle = "#fffce6";
    c.stroke(path(statusPaths[s.icon]));
    c.restore();
  }
  function badge(s, x, y, named, age) {
    c.save();
    c.translate(x, y);
    const pop = (s.quiet ? 0.8 : 1) *
      (calm ? 1 : 1 + 0.14 * Math.sin(Math.PI * Math.min(1, age / 7)));
    c.scale(pop, pop);
    if (named) {
      c.beginPath();
      (c.roundRect || c.rect).call(c, -15, -17, 38 + s.label.length * 25, 35, 16);
      c.fillStyle = s.background;
      c.fill();
      c.lineWidth = 3;
      c.strokeStyle = "#fff4cf";
      c.stroke();
      c.fillStyle = "#fffce6";
      c.font = "bold 25px TrailKai, KaiTi, serif";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(s.label, 18 + s.label.length * 12.5, 1);
    }
    c.translate(-12, -12);
    const shape = path(signShape(s.key));
    c.lineWidth = 5;
    c.strokeStyle = "#54301d";
    c.stroke(shape);
    c.fillStyle = s.background;
    c.fill(shape);
    c.lineWidth = 3;
    c.strokeStyle = s.permanent ? "#ffcf38" : named ? s.light : "#fff4cf";
    c.stroke(shape);
    glyph(s, 12, 12, 1);
    c.restore();
  }
  // 每项状态占一段足下光环。群体施法时，每个单位只播放一组飞散图案。
  function orbit(s, a, arc, w, age, leading) {
    const p = Math.min(1, age / 14), burst = calm ? 0 : (1 - p) ** 2;
    const r = w * (0.4 + (s.harm ? 0.19 : -0.18) * burst);
    c.globalAlpha = s.quiet ? 0.36 + burst * 0.55 : 0.88;
    c.lineWidth = 4 + 5 * burst;
    c.strokeStyle = s.light;
    c.beginPath();
    c.ellipse(0, 0, r, r * 0.29, 0, a, a + arc * 0.86);
    c.stroke();
    const x = r * Math.cos(a), y = r * 0.29 * Math.sin(a);
    c.fillStyle = "#fffadc";
    c.beginPath();
    c.moveTo(x - 5, y);
    c.lineTo(x, y - (s.harm ? 2 : 8));
    c.lineTo(x + 5, y);
    c.lineTo(x, y + (s.harm ? 8 : 2));
    c.fill();
    if (!burst || s.quiet || !leading) return;
    c.globalAlpha = 1 - p;
    c.lineWidth = 5;
    // 风系沿弧线滑过，防护类向身侧合拢，恢复与侵蚀沿相反方向升降。
    const sweep = ["haste", "wing", "wind", "clock", "spiral", "note",
      "rewind", "echo", "comet", "duet", "twins", "compass", "reverse"].includes(s.icon);
    const fixed = ["guard", "ward", "broken", "lock", "target",
      "mirror", "reach", "magnet", "leash", "hive", "island"].includes(s.icon);
    for (const side of [-1, 1]) {
      const phase = (s.harm ? 1 - p : p) * Math.PI;
      const x = side * w * (sweep ? 0.48 * Math.cos(phase) : fixed ? 0.34 + 0.27 * burst : 0.43);
      const y = -w * (sweep ? 0.5 + side * 0.45 * Math.sin(phase) : fixed ? 0.45 : phase / Math.PI);
      c.beginPath();
      c.moveTo(x + side * (fixed ? 18 : -7), y + (fixed ? 0 : s.harm ? -24 : 24));
      c.lineTo(x, y);
      c.stroke();
      c.beginPath();
      c.arc(x, y, 12, 0, 7);
      c.fillStyle = s.background;
      c.fill();
      glyph(s, x, y, 0.78);
    }
  }
  function draw(b, u, t, x, y, w) {
    const list = track(b, u);
    if (!list.length) return;
    const field = layout ?? battleLayout(b);
    c.save();
    c.lineJoin = c.lineCap = "round";
    if (u.hexLeash > t && u.leashPoint) {
      const point = u.leashPoint;
      const ax = point.x * 100, ay = field.y(point.y);
      c.save();
      c.strokeStyle = "#4475ae";
      c.lineWidth = 4 * battleScale;
      c.beginPath();
      c.ellipse(ax, ay, 16 * battleScale, 7 * battleScale, 0, 0, 7);
      c.stroke();
      c.setLineDash([7, 7]);
      c.beginPath();
      c.moveTo(ax, ay);
      c.lineTo(x, y);
      c.stroke();
      c.restore();
    }
    c.translate(x, y);
    c.save();
    c.scale(battleScale, battleScale);
    const arc = 2 * Math.PI / list.length;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      orbit(s, i * arc + (calm ? 0 : t * 0.09 + u.id), arc, w / battleScale, t - s.start, i === 0);
    }
    c.globalAlpha = 1;
    if (u.hexHive > t) {
      for (let i = 0; i < 3; i++) {
        c.fillStyle = i < u.hiveHits ? "#ffcd40" : "#68362d";
        c.strokeStyle = "#fff5ca";
        c.lineWidth = 2;
        c.beginPath();
        c.arc((i - 1) * 13, 15, 5, 0, 7);
        c.fill();
        c.stroke();
      }
    }
    if (u.giftMirror > t && u.mirrorCharge >= 1) {
      c.font = "bold 22px TrailInk, TrailKai, KaiTi, serif";
      c.textAlign = "center";
      c.strokeStyle = "#165363";
      c.lineWidth = 5;
      c.fillStyle = "#dcfffa";
      const stored = String(Math.floor(mirrorReleasePower(u)));
      c.strokeText(stored, 0, 21);
      c.fillText(stored, 0, 21);
    }
    c.restore();
    // 名称与图标共用一行，不遮住血条。首领在画面顶端时放到脚下。
    const top = y - w - (guard(u) ? 70 : 58);
    const row = top < field.header + 30 ? 31 * battleScale : top - y;
    const first = list[0];
    // 同时登场的永久增益并排展示，最多五项。新施加的短时状态仍优先显示名称。
    let width;
    const capacity = u.enemy ? Math.max(2, list.filter((s) => s.permanent).length) : 2;
    if (!first.quiet && t - first.start < 16 && !(first.permanent && list[1]?.permanent)) {
      width = (42 + first.label.length * 25) * (calm ? 1 : 1.14);
      badge(first, -3 - 12.5 * first.label.length, row, true, t - first.start);
    } else {
      // 常驻光环只占一个位置，短时状态优先。全部状态仍可从暂停面板查看。
      const firstAura = list.findIndex((s) => s.quiet);
      const total = firstAura <= 0 ? list.length : firstAura;
      const count = first.quiet ? 1 : Math.min(capacity, total);
      width = (count - 1) * 35 + 40;
      const start = calm || total <= count ? 0 : Math.floor(t / 26) % total;
      for (let i = 0; i < count; i++) {
        const s = list[(start + i) % total];
        badge(s, (i - (count - 1) / 2) * 35, row, false, t - s.start);
      }
    }
    c.restore();
    return { w: width, h: 43, y: y + row };
  }
  // 额外触发时沿弧线显示对应徽记。减少动态效果时只在落点短暂显示。
  draw.trail = (key, x, y, xx, yy, p) => {
    const [, light] = signTheme(key);
    const travel = Math.hypot(xx - x, yy - y) > 15;
    const at = (q) => [
      x + (xx - x) * q,
      y + (yy - y) * q - Math.sin(q * Math.PI) * (travel ? 56 : 18),
    ];
    const q = calm ? 1 : Math.min(1, p * 1.45);
    const [cx, cy] = at(q);
    c.save();
    c.lineCap = c.lineJoin = "round";
    if (travel && !calm) {
      c.beginPath();
      for (let i = 6; i >= 0; i--) c.lineTo(...at(Math.max(0, q - i * 0.045)));
      c.lineWidth = 7;
      c.strokeStyle = light;
      c.stroke();
      c.lineWidth = 2;
      c.strokeStyle = "#fffbd1";
      c.stroke();
    }
    c.translate(cx, cy);
    c.fillStyle = signBackground(key);
    c.strokeStyle = light;
    c.lineWidth = 3;
    c.beginPath();
    c.arc(0, 0, 15, 0, 7);
    c.fill();
    c.stroke();
    glyph({ icon: statusSigns[key][1] }, 0, 0, 1);
    c.restore();
  };
  return draw;
}


// ui/skillEffects.js
/** 只换算会随技能等级成长的参数，保留触发门槛、人数和固定状态强度。 */
function currentSkillText(id, lv, rank) {
  const skill = SK[id];
  const route = id.slice(0, 2);
  const amount = n => statusNumber(n * boost(lv));
  const strength = n => statusNumber(n * buff(lv));
  if (!skill.template) {
    // 基础技能表只有末项百分比是技能倍率，回春和守誓前面的 85% 是触发门槛。
    return skill.desc.replace(/(\d+)%(?!.*%)/, (_, n) => (id === "K0" ? strength(n) : amount(n)) + "%");
  }
  const d = SK[route].tuning[rank - 1];
  return skill.template.replace(/\{(\w+)\}/g, (_, field) => {
    const value = d[field];
    switch (field) {
      case "p": return statusNumber(value * passiveScale(route, lv));
      case "a": return ["H2", "K1", "K2"].includes(id) ? strength(value) : amount(value);
      case "heal": case "burn": case "brace": return amount(value);
      case "haste": case "defense": case "effect": return strength(value);
      case "secs": return id === "W2" ? tauntSeconds(value, lv) : value;
      case "chance": return value.replace(d.p + "%", strength(d.p) + "%");
      case "feature":
        return id === "P2" && d.splitHeal
          ? value.replace(d.splitHeal + "%", amount(d.splitHeal) + "%").replace(d.splitShield + "%", amount(d.splitShield) + "%")
          : value;
      case "extra": return d.rescue ? value.replace(d.rescue + "%", amount(d.rescue) + "%") : value;
      default: return value;
    }
  });
}

// 战吼在战场上以每秒 20 步取整。
const tauntSeconds = (seconds, lv) => Math.round(20 * seconds * buff(lv)) / 20;

// 展示技能本身的数值。图标、状态名和指定强度的换算沿用战斗图例。
function skillSign(key, seconds, trigger, effect) {
  const kind = negativeSigns.has(key) ? "减益" : "增益";
  const time = typeof seconds === "number" ? seconds + " 秒" : seconds;
  const text = typeof effect === "string" ? effect : signDescription(key, effect);
  return `<section class="effectRow">
    <h4>${signIcon(key)}${statusSigns[key][0]}<span>${kind} · ${time}</span></h4>
    <p>${trigger}${text}。</p>
  </section>`;
}

// 没有附加状态的伤害、治疗和联动技能只解释自身机制，不为它们添加战场标记。
function skillMechanic(title, text) {
  return `<section class="effectRow"><h4>${title}</h4><p>${text}。</p></section>`;
}

function skillEffectRows(id, lv, rank) {
  const d = SK[id.slice(0, 2)].tuning?.[rank - 1];
  const feature = id.endsWith("p") ? d?.trait : d?.feature;
  const extra = feature ? skillMechanic(rank === 3 ? "三转特性" : "二转特性", feature.slice(1)) : "";
  let trigger = "";
  if (id === "P1" || id === "H3")
    trigger = skillMechanic("施放条件", "射程内有友军生命低于96%，或该友军与敌人的距离小于敌人普攻射程加1.5格");
  if (["H2", "K1", "M3"].includes(id))
    trigger = skillMechanic("施放条件", "射程内有敌人时才能施放");
  return trigger + baseSkillEffects(id, lv, rank) + extra;
}

function baseSkillEffects(id, lv, rank) {
  const d = SK[id.slice(0, 2)].tuning?.[rank - 1];
  const amount = n => statusNumber(n * boost(lv));
  const strength = n => statusNumber(n * buff(lv));
  const shieldInfo = (n, seconds, target, extra = "") =>
    skillSign("shield", seconds, target,
      `获得施法者攻击${amount(n)}%的护盾${extra}。同名护盾只保留较高值，护盾总量最多为受盾者生命上限的65%`);
  const dot = (key, n, trigger, extra = "") =>
    skillSign(key, 3, trigger, `每秒受到施法者攻击${amount(n)}%的法伤，共3次。重复施加会重置次数，下次伤害时间不变${extra}`);
  switch (id) {
    case "W0": return skillMechanic("扇形物伤", `正面120度内最多命中3人，每人受到攻击${amount(145)}%的物伤。各自按护甲减伤`);
    case "S0": return skillMechanic("单体物伤", `对范围内生命上限最低的敌人造成攻击${amount(185)}%的物伤。选敌时只看生命上限`);
    case "F0": return skillMechanic("追加物伤", `普攻每命中3次，对第3次的目标追加攻击${amount(100)}%的物伤。一次普攻只计一次`);
    case "R0": return skillMechanic("连射物伤", `每箭造成攻击${amount(95)}%的物伤，两箭合计${amount(190)}%。首箭击败目标后取消第二箭`);
    case "M0": return skillMechanic("范围法伤", `落点周围1.5格内最多命中4人，每人受到攻击${amount(160)}%的法伤。各自按魔抗减伤`);
    case "H0": return skillMechanic("单体治疗", `为范围内生命比例最低且低于85%的友军回复施法者攻击${amount(145)}%的生命。回复量不超过已损失的生命`);
    case "W1p": return skillMechanic("剑气物伤", `普攻每命中3次放出剑气。${d.reach}格内沿途每名敌人受到攻击${amount(d.p)}%的物伤`);
    case "W3p": return skillMechanic("双相伤害", `普攻分为攻击${amount(d.p / 2)}%的物伤和${amount(d.p / 2)}%的法伤。物伤受护甲影响，法伤受魔抗影响`);
    case "P3p": return skillMechanic("追加法伤", `普攻命中后，额外造成攻击${amount(d.p)}%的法伤。追加伤害按目标魔抗减伤`);
    case "F1p": return skillMechanic("追加物伤", `普攻每命中3次，对第3次的目标追加攻击${amount(d.p)}%的物伤。主动技能的三拳不计入普攻次数`);
    case "R1p": return skillMechanic("分裂箭", `普攻命中后最多另发${d.n - 1}支副箭，每支造成攻击${amount(d.p)}%的物伤。副箭可被路径上其他敌人挡下`);
    case "R2p": return skillMechanic("贯穿物伤", `主目标身后宽${d.width}格的箭路上，最多再命中${d.n}人。每人受到攻击${amount(d.p)}%的物伤`);
    case "R3p": return skillMechanic("弹射物伤", `每次从上一个目标周围4格内选择下一名敌人，最多再命中${d.n}人，每次造成攻击${amount(d.p)}%的物伤。同一支箭不会弹回已命中的目标`);
    case "H1p": return skillMechanic("普攻治疗", `普攻命中后，随机一名受伤友军回复施法者攻击${amount(d.p)}%的生命。全员满血时不触发`);
    case "K1": case "K2": case "H2p": case "M3": return skillRandomEffects(id, lv, rank);
    case "P0": return shieldInfo(190, 4, "射程内生命低于85%或被至少2名敌人锁定的友军中，生命比例最低者");
    case "K0": return skillSign("lucky", "光环", "自己和2.5格内的队友", `受到的伤害降低${strength(6)}%，同名只取最高值`);
    case "W1": return skillSign("giftRate", 3, "一次旋斩命中至少3人时，自身", 20);
    case "W2":
      return skillSign("taunt", tauntSeconds(d.secs, lv), `${d.radius}格内的敌人`, "优先攻击施法者。小首领持续时间减半，大首领免疫") +
        skillSign("roarGuard", 4, "有敌人抵抗嘲讽时，", `自身${signDescription("roarGuard", strength(d.defense))}。多人抵抗也只生效一次`) +
        skillSign("giftMirror", 3, "施法后自身获得镜匣。", d.mirror);
    case "W2p": return skillSign("focus", "被锁定时", "每有1名敌人锁定自己，", `护甲和魔抗各增加${strength(d.p)}点。敌人转移目标后失去这份加成`);
    case "W3":
      return dot("burn", d.burn, "火焰剑命中后，") +
        skillSign("hexFuse", 3, "火焰剑命中主目标后，", 12) +
        skillSign("stun", d.secs, "冰冻剑冻结主目标，", "使其无法移动、普攻或施法。小首领持续时间减半，大首领的冻结时间缩短至25%") +
        skillSign("hexRate", 3, "冰冻剑命中主目标后，", 12) +
        skillSign("hexLink", 3, "闪电剑命中主目标后，", 12);
    case "P1":
      return shieldInfo(d.a, d.secs, rank >= 2 ? `自己和${d.n}名队友（优先选择被集火者）各` : `自己和生命比例最低的${d.n}名队友各`) +
        skillSign("giftMirror", d.secs, "获得护盾后，", d.mirror) +
        skillSign("giftRewind", 3, "仅对受盾的队友生效。", 10);
    case "P1p":
      return skillSign("oath", "光环", `${d.reach}格内的其他友军`,
        `受到的伤害降低${strength(d.p)}%。自身和范围内的友军用盾挡下直接攻击且存活时，反击造成实际抵挡量${d.counter}%的法伤。同类反击只取最高值`);
    case "P2": return skillMechanic("驱散增益", "命中后，最多从两名敌人身上各移除一项临时祝福或号角。护盾、光环和永久增益都会保留");
    case "P2p": return skillSign("judgment", "光环", `${d.reach}格内的其他友军`, `伤害提高${strength(d.p)}%，可与赞歌相加。治疗量和护盾量不变`);
    case "P3": return skillSign("giftDrain", 3, "献血后立即生效。", signDescription("giftDrain", 15) + "。本次挥剑也能回血") +
      skillMechanic("单挑首领", `结算时仅有一名可见敌人且为首领，命中后额外回复实际献血量的${d.refund}%。受治疗修正影响`);
    case "S1": return skillMechanic("选择目标", "根据敌人剩余的生命、护盾和护甲，优先选择最容易击败的敌人") +
      skillMechanic("减益增伤", "刺击时统计目标身上的减益种类，包括中毒、灼烧、击飞、薄暮和可触发群猎的标记。每种使本次伤害提高6%，最多提高18%");
    case "S1p": return skillMechanic("伤害提高", `目标生命低于50%时，对其造成的伤害提高${strength(d.p)}%。生命正好一半时不生效`);
    case "S2":
      return dot("poison", d.burn, "飞刀命中后，", "。3把飞刀的毒伤可以叠加") +
        skillSign("hexWither", 3, "命中已中毒的敌人时，", 10);
    case "S2p": return dot("poison", d.p, "普攻命中后，");
    case "S3":
      return skillSign("stealth", 1, "解除敌人锁定后，", "自身不会被敌人选中，仍可能受到范围伤害") +
        skillSign("ambush", "下次普攻", "普攻命中后，", `追加自身攻击${amount(d.a)}%的物伤`) +
        skillSign("hexBlind", 3, "伏击命中后，", 15);
    case "S3p": return skillSign("flank", "开局", "沿侧翼接近最后排敌人时，", `以正常移速的${strength(d.p)}倍移动。接近到1.2格内或开局满2.75秒后结束`);
    case "F1":
      return skillSign("combo", d.secs, "出拳时，", `自身攻速提高${strength(d.haste)}%`) +
        skillSign("hexHive", 3, "首拳命中后，", signDescription("hexHive", 10) + "。首拳也计入这3次命中");
    case "F2":
      return skillSign("airborne", 0.5, "命中后，", `将目标向外摔出${d.reach}格，碰到边界时停止。首领无法被摔出`) +
        skillSign("hexLonely", 3, "目标被摔出后，", 15) +
        shieldInfo(d.brace, 3, "命中未倒下的首领时，自身");
    case "F2p": return skillMechanic("伤害提高", `目标生命高于50%时，对其造成的伤害提高${strength(d.p)}%。生命正好一半时不生效`);
    case "F3": return skillSign("giftPierce", rank === 3 ? "自己2秒或两人各1秒" : 2, "施法时自身有盾，", signDescription("giftPierce", 10) + "。本次气功波也享受穿透");
    case "F3p": return shieldInfo(d.p, 4, "普攻每命中3次，自身");
    case "R1": return skillSign("hexFlaw", 3, "箭雨命中后，目标", 10);
    case "R2":
      return skillMechanic("优先选敌", "每箭优先从射程内已有蜂巢或暴露的敌人中选择。乱射本身不施加这两种减益") +
        skillSign("hexHive", "已有状态", "", "每受到3次直接命中，蜂群追加法伤。每支命中的箭都计数，伤害由施加蜂巢的技能决定") +
        skillSign("exposed", "已有状态", "", "受到的伤害提高，幅度由施加暴露的技能决定");
    case "R3": return skillSign("hexLink", 3, "只对首箭命中的第1名敌人生效。", 10);
    case "M1":
      return dot("burn", d.burn, "流星命中后，") +
        skillSign("hexFuse", 2, "第二波最多给一名已灼烧的敌人附加焰种。", 12);
    case "M1p": return dot("burn", d.p, "普攻命中后，");
    case "M2":
      return skillSign("slow", d.secs, "命中后，", `目标移速降低${d.slow}%。可与降低攻速的寒意同时生效`) +
        skillSign("hexBlunt", 3, "命中已有寒意的敌人时，", 15);
    case "M2p": return skillSign("chill", 3, "普攻命中后，", `目标攻速降低${strength(d.p)}%。再次命中刷新时间，减速幅度取最高值`);
    case "M3p": return skillMechanic("缩短冷却", "普攻命中后，所有正在冷却的主动技能各减少0.5秒" +
      (d.p ? `，有${strength(d.p)}%概率再减少0.5秒` : ""));
    case "H1":
      return skillSign("prayer", "共4次", `生命比例最低的${d.n}名友军`, `立即受到治疗，之后每秒再治疗1次，持续3秒。每次各回复施法者攻击${amount(d.a)}%的生命`) +
        skillSign("giftTwins", 4, "首次治疗前，生命比例最低的友军获得孪星。", 10);
    case "H2":
      return skillSign("chorus", d.secs, `范围内攻击最高的${d.n}名友军`, `伤害提高${strength(d.a)}%，护甲和魔抗各增加${strength(d.defense)}点。治疗量和护盾量不变`) +
        skillSign("giftRelay", 4, "受益者中除施法者外攻击最高的队友获得合奏。", 10);
    case "H3":
      return shieldInfo(d.a, d.secs, rank >= 2 ? "优先为没有护盾的2名友军加盾，每人" : "优先为受伤或近战的2名友军加盾，每人",
        d.rescue ? `。其余友军中，若有人生命低于70%且没有双生圣盾，给其中生命比例最低者补上施法者攻击${amount(d.rescue)}%的护盾` : "") +
        skillSign("giftBell", 2, "获得护盾的人中，生命比例最低者获得净铃。", 12);
    case "H3p": return skillMechanic("施盾治疗", `受盾者按本次实际获得的盾值回复${strength(d.p)}%的生命。未生效的护盾无法触发治疗`);
    case "K1p": return skillSign("sun", "光环", "自身及全体队友", `攻速提高${strength(d.p)}%，同名只取最高值`);
    case "K2p": return skillSign("dusk", "光环", "全体敌人", `移速降低${strength(d.p)}%，同名只取最高值`);
  }
}

// 命运双面两张表分开翻看，切换时从表头开始读。
function skillRandomEffects(id, lv, rank) {
  const { pools, tip } = skillPools(id, rank);
  const q = poolStrength(id, lv, rank);
  const seconds = id === "H2p" ? 3 : SK[id].tuning[rank - 1].secs;
  return randomEffectRows(pools, tip, q, seconds);
}

function randomEffectRows(pools, tip, q, seconds) {
  const choices = pools.map(([pool, name], i) => {
    const label = `随机${name} · ${pool.length}种`;
    return pools.length === 1 ? `<span>${label}</span>`
      : `<button aria-pressed="${!i}">${label}</button>`;
  });
  return `<div class="effectChoices">${choices.join("")}</div>` +
    pools.map(([pool], i) => `<div class="effectPool"${i ? " hidden" : ""}>
      <p>强度 ${statusNumber(q)}% · 持续 ${seconds} 秒</p>
      ${tip ? `<small>${tip}</small>` : ""}
      <small>同名效果只保留较强的一项，强度相同时刷新持续时间。</small>
      ${pool.map(key => signRow(key, q)).join("")}
    </div>`).join("");
}

// 两层原生弹窗只覆盖当前页面，逐层关闭时由浏览器还原焦点。
function skillDialog(cls, title, label, content) {
  const dialog = document.createElement("dialog");
  dialog.className = cls;
  dialog.setAttribute("aria-label", title);
  dialog.innerHTML = (layer.querySelector("#jobPaint") ? "" : jobInk) +
    `<form method="dialog"><button class="effectClose" aria-label="关闭${label}">${svg("close")}</button></form>` + content;
  layer.append(dialog);
  dialog.onclick = e => {
    if (e.target === dialog) dialog.close();
  };
  dialog.onclose = () => {
    dialog.remove();
    sound("close");
  };
  sound("tab");
  whenArtwork(loadingUI ? markupArtwork(dialog) : [], () => {
    dialog.showModal();
    Transition.shift(dialog);
  });
  return dialog;
}

function showEffectDetails(name, subtitle, rows) {
  const dialog = skillDialog("skillEffects", name + " · 详细效果", "详细效果", `
    <div class="effectPaper">
      <div class="detailTitle"><h3 class="inkHeadline">${name}</h3></div>
      <div class="effectStage">${subtitle}</div>
      <div class="effectBody">${rows}</div>
      <span class="effectMore" aria-hidden="true"></span>
    </div>`);
  const body = dialog.querySelector(".effectBody");
  const tabs = body.querySelectorAll(".effectChoices button");
  const lists = body.querySelectorAll(".effectPool");
  function scrollHint() {
    body.classList.toggle("moreBelow", body.scrollHeight > body.clientHeight + body.scrollTop + 1);
  }
  body.onscroll = scrollHint;
  tabs.forEach((tab, i) => {
    tab.onclick = () => {
      tabs.forEach((button, index) => {
        button.setAttribute("aria-pressed", String(index === i));
        lists[index].hidden = index !== i;
      });
      body.scrollTop = 0;
      scrollHint();
    };
  });
  afterArtwork(() => {
    if (body.scrollHeight > body.clientHeight) body.tabIndex = 0;
    scrollHint();
  });
}


// ui/talentDetails.js
// 伙伴图鉴中的说明行可点按，战斗报告仍可直接阅读。
function talentButton(content, open, cls) {
  return btn(content + svg("back"), open, cls + " talentButton", "", 'aria-haspopup="dialog"');
}

function talentDetail(id, known) {
  const { name, desc, q } = TAL[id];
  const state = known == null ? "" : `<span>${known ? "已点亮" : "未点亮"}</span>`;
  abilityCard({
    name, kind: "天赋", source: "随机天赋", scene: "randomTalent", portrait: art("t" + id, "100%", name),
    facts: `<b>随机天赋</b><span>${rarityLabel(talentTier(id), q)}</span><span>自动触发</span>${state}`,
    text: desc, pools: talentPoolDetails(id), subtitle: q + " · 随机天赋",
    effects: () => talentEffectRows(id),
  });
}

const animalRules = [
  ["伤害分担", "多个分担效果同时生效时，只取分担比例最高的一项"],
  ["闪避判定", `持续伤害和反伤无法闪避。计入所有加成后，闪避率上限为${chanceText(HIT_CAPS.dodge)}`],
  ["攻击速度", "加快普通攻击，主动技能的冷却时间保持不变"],
  ["追击判定", "每次直接命中都会更新标记。连续攻击同一敌人时，需要队友再次命中才能触发群猎"],
  ["技能冷却", "每次施放主动技能时计算冷却，普通攻击间隔保持不变"],
  ["模仿首段", "按模仿者的攻击力计算，最多复制首段中对存活目标生效的前3次伤害、治疗或护盾。模仿不会再次触发模仿"],
  ["伤害减免", "护甲或魔抗结算后再计算减伤。各项减伤合计上限为65%"],
  ["光环范围", "多个光环重叠时，只取缩短时间最多的一项"],
];

function animalDetail(s, p) {
  const name = RACIAL[s].name;
  const role = !p ? "动物天赋" : p.s === s ? "主天赋" : "副天赋";
  const text = racialEffect(s, p);
  const source = SPEC[s] + " · " + role;
  const strength = p && bonus(p, s) > 1 ? "梦幻加成" : "基础数值";
  abilityCard({
    name, kind: "天赋", source, scene: "animalTalent", portrait: art("p" + s, "100%", SPEC[s]),
    facts: `<b>${SPEC[s]}</b><span>${role}</span><span>${strength}</span>`,
    text, subtitle: source,
    effects: () => skillMechanic(animalRules[s][0], text + "。" + animalRules[s][1]) +
      skillMechanic("天赋传承", "梦幻伙伴的主天赋效果为基础值的1.5倍。合成时，若梦幻素材与主体是不同动物，可将素材的主天赋传为副天赋。副天赋按基础值生效，同种天赋不叠加"),
  });
}

// 「故事翻新篇」的便签和详细效果共用随机增益的强度和候选表。
const storyGift = { id: 119, strength: 24, seconds: 6 };
function talentPoolDetails(id) {
  return id === storyGift.id ? signPoolTable(giftPool, "增益", storyGift.strength) : "";
}

// 条件型天赋直接读取战斗使用的属性键和数值。
const talentStatTips = {
  wall: "护甲或魔抗结算后再计算减伤，各项减伤合计上限为65%",
  stone: "护甲抵御物理伤害，魔抗抵御法术伤害",
  edge: "以自身攻击力为基础的伤害、治疗和护盾也会随之提高",
  feather: "缩短普攻间隔，主动技能的冷却时间保持不变",
  breeze: "提高战场上的移动速度，攻击间隔保持不变",
  spring: "只影响自己收到的治疗，实际回复量不超过已损失的生命",
  ember: `直接攻击可以暴击，暴击率上限为${chanceText(HIT_CAPS.crit)}`,
};

// 同类触发共用结算说明。具体目标、数值和冷却沿用天赋表中的原文。
const talentRules = [
  [[1, 4, 12, 19, 46, 47, 61, 64, 66, 67, 68, 70, 71, 72, 73, 74, 76, 79, 82, 85, 86, 87, 88, 91, 94, 96, 98, 101, 103, 108, 111, 114, 118, 120, 121], "护盾", "先抵挡伤害，再扣除生命。同名护盾保留较高值，护盾总量最多为受盾者生命上限的65%"],
  [[8, 63, 64, 66, 69, 72, 74, 75, 78, 81, 82, 84, 85, 87, 90, 91, 93, 94, 96, 98, 99, 105, 107, 109, 111, 116, 120, 121, 123], "生命回复", "回复量受目标的治疗加成和减益影响，最多补满生命"],
  [[64, 72, 73, 74, 75, 81, 90, 91, 94, 96, 99, 101, 107, 111, 123], "净化", "只解除当前可净化的异常。净化后仍可能再次受到异常影响"],
  [[62, 65, 80, 89], "狂热", "直接伤害提高25%，持续伤害不受这项加成影响"],
  [[62, 65, 68, 70, 74, 77, 80, 89, 104, 117, 123], "同名增益", "同名增益保留强度较高的一项，强度相同时刷新持续时间"],
  [[62, 71, 80, 83, 95, 110, 115, 118], "追加物伤", "每个目标分别按护甲结算。追加攻击不计入普攻命中次数"],
  [[...Object.keys(openingStrikes).map(Number), 86, 92, 97, 106, 113, 122], "追加法伤", "每个目标分别按魔抗结算。追加攻击不计入普攻命中次数"],
  [[86, 110, 115], "减速", "只降低移速。再次施加减速时保留较高的幅度和较晚的结束时间"],
  [[76, 77, 78, 95, 106, 112, 113, 118, 122], "命中计数", "一次普攻命中只计1次。反伤、溅射、重复的技能效果和天赋追击不计入次数"],
  [[82, 83, 84, 97, 102], "施法判定", "只有成功施放的主动技能才计数。重复的技能效果和模仿不计入次数"],
  [[96], "距离判定", "以命中时攻击者到自己的距离为准。开战后的前12秒，距离不超过2格时直接伤害降低15%，超过2格时降低35%"],
  [[97, 100, 102, 115, 117, 121], "剩余冷却", "只影响正在冷却的主动技能，无法留到下次施放"],
  [[98], "控制免疫", "生命低于60%触发回血和护盾后，仍可抵挡首次控制"],
  [[101], "归队", "每场战斗最多触发一次。等待归队期间，即使没有其他伙伴在场也不会立即判负"],
  [[112], "鼓点", "每层提高4%攻速，叠满6层时共提高24%。下一场战斗重新计数"],
];

function talentEffectRows(id) {
  const { q, desc } = TAL[id];
  const tier = talentTier(id);
  const stats = talentBonuses[id]?.[1] || {};
  let rows;
  if (id === storyGift.id) {
    rows = randomEffectRows([[giftPool, "增益"]], desc + "。两人分别抽取增益，独自作战时只对自己生效。",
      storyGift.strength, storyGift.seconds);
  } else {
    rows = skillMechanic("触发与效果", desc);
    rows += Object.keys(stats).map(key =>
      skillSign(key, "条件生效时", "", talentStatTips[key])
    ).join("");
    rows += talentRules
      .filter(([ids]) => ids.includes(id))
      .map(([, title, text]) => skillMechanic(title, text)).join("");
  }
  return rows + skillMechanic("获得方式",
    `所有动物都能抽到。新伙伴有${talentWeights[tier]}%的概率获得${q}天赋，该档共${talentPools[tier].length}项，抽中每项的概率相同`);
}


// ui/album.js
// 展示图鉴、技能详情、伙伴档案和旅程记录。
/** 伙伴资料中的技能按本职、继承顺序排列。 */
function skillButtons(p) {
  const skills = skillList(p),
    capacity = p.q + nativeCount(p),
    few = skills.length <= 2;
  const buttons = skills.map(({ id, lv }) => {
    const skill = SK[id],
      type = skill.type.split(" ")[0];
    return btn(
      skillIcon(id, "100%") +
        (few ? `<em style="--letters:${skill.name.length}">${skill.name}</em>` : "") +
        `<span>${type} · ${lv}级</span>`,
      () => skillDetail(id, lv, skillTier(p, id)),
      "skillIcon",
      `${type} · ${skill.name} Lv.${lv}`,
      'aria-haspopup="dialog"',
    );
  });
  return `<section class="palSkills">
    <h3>技能 <span>${skills.length}/${capacity}</span></h3>
    <div class="skillGrid${few ? " few" : ""}">${buttons.join("")}</div>
    ${!p.path && skills.length === capacity ? '<div class="skillHint">基础技能固定</div>' : ""}
  </section>`;
}
/** 只显示入口传入的生效阶段，本职和继承技能沿用各自的等级。 */
function skillDetail(k, lv, rank = 1) {
  const s = SK[k];
  const job = [s.job, s.up, s.final][rank - 1];
  const stage = s.texts ? ["一转", "二转", "三转"][rank - 1] : "基础";
  const trigger = s.type.startsWith("主动") ? "射程 " + skillRange(k, rank) + " 格" : "自动触发";
  abilityCard({
    name: s.name, kind: "技能", source: job, scene: skillTypes[k], portrait: skillArt(k, "100%"),
    facts: `<b>${job}</b><span>${s.type}</span><span>${trigger}</span><b>Lv.${lv}</b>`,
    text: currentSkillText(k, lv, rank), limit: s.texts ? "" : s.note,
    pools: poolDetails(k, lv, rank), subtitle: `${stage} · Lv.${lv}`,
    effects: () => skillEffectRows(k, lv, rank),
  });
}
/** 技能和天赋共用插图、说明便签、详细效果及逐层关闭行为。 */
function abilityCard({ name, kind, source, scene, portrait, facts, text, limit, pools, subtitle, effects }) {
  const dialog = skillDialog("skillWindow", source + " · " + name, kind + "详情", `
    <div class="skillCard ${scene}" style="--letters:${name.length}">
      <div class="skillHero">
        <div class="detailTitle"><h2 class="inkHeadline">${name}</h2></div>
        <div class="skillPortrait">${portrait}</div>
        <div class="skillFacts">${facts}</div>
      </div>
      <div class="skillRead">
        <button class="skillNote" aria-haspopup="dialog">
          <span class="skillDesc">${text}</span>
          ${limit ? `<span class="skillLimit">${limit}</span>` : ""}
          <span class="effectLink">详细效果${svg("back")}</span>
        </button>
        ${pools ? `<div class="skillPools">${pools}</div>` : ""}
      </div>
    </div>`);
  dialog.querySelector(".skillNote").onclick = () => showEffectDetails(name, subtitle, effects());
}
/** 查看历史旅程。参数：run（旅程记录）、back（返回回调）。返回：无。 */
function historyView(run, back = close) {
  const list = (run.team || []).filter(/* 筛选有效职业。参数：p。返回：是否匹配。 */ (p) => p && p.base && SK[idOf(p)]);
  modal(
    "冒险足迹",
    `<h3>${WORLDS[run.map || 1]?.name || "青草驿道"} · ${run.clear || 0} 关</h3>
    <p>${esc(run.date || run.when || "")}　${INNS[run.lodge] || ""}　击败 ${run.kills || 0} 次</p>` +
      (run.story ? btn("翻开《" + esc(run.story.title) + "》",
        () => openStory(run.story, () => historyView(run, back)), "paint storyLink") : "") +
      list
        .map(/* 生成伙伴资料。参数：p。返回：展示内容。 */ (p) =>
          typeof p === "object"
            ? `<div class="pair">${hero(p, "13cqw")}<div>${sn(p)} · ${role(p)}${p.on === false ? " · 备战" : ""}<small>Lv.${p.lv}　击败 ${p.kills}　伤害 ${p.dmg}</small></div></div>`
            : announce(p),
        )
        .join("") +
      (run.rare || [])
        .map(
          /* 生成图鉴网格。参数：c。返回：HTML字符串。 */
          (c) =>
            '<div class="miniGrid">' +
            c.map(
              /* 生成物种卡片。参数：s。返回：HTML 字符串。 */
              (s) => "<div>" + hero({ s }, "7cqw") + "</div>").join("") +
            "</div>",
        )
        .join("") +
      (run.log || []).map(announce).join("") +
      btn("合上", back),
    back,
  );
}
const albumTitles = [
  "伙伴图鉴",
  "冒险足迹",
  "道具图鉴",
  "怪物图鉴",
  "天赋图鉴",
  "职业图鉴",
  "阵型图鉴",
  "增益图鉴",
  "减益图鉴",
];
const albumKinds = ["", "", "items", "monsters", "talents", "jobs", "formations", "buffs", "debuffs"];
const albumArt = ["p0", "g94", "g96", "e1", "g109", "jobs/P0", "g103", "skills/K1", "skills/K2"];

/** 组装纪念册首页。参数：无。返回：HTML 字符串。 */
function album() {
  return (
    backArt("paper") +
    air([1, 3, 6, 10][db.motif || 0]) +
    dismiss(previousPage) +
    '<h2 class="albumTitle">纪念册</h2>' +
    positioned(
      leaf(db.leaves),
      decorate,
      "纪念册装饰",
      73,
      8.5,
      22,
      6,
      "deco",
    ) +
    // 按行排列入口，保留各图鉴的原有分类编号。
    '<div class="albumGrid">' + [1, 0, 5, 3, 2, 4, 6, 7, 8].map((i) =>
      btn(art(albumArt[i], "100%") + "<span>" + albumTitles[i] + "</span>",
        () => catalog(i), "bookTab", albumTitles[i]),
    ).join("") + "</div>"
  );
}
const jobKeys = Object.keys(JOB_STATS);
const pageSize = 9;
const formationIndex = new Map(FORMATIONS.map((form) => [form.id, form]));
const signIds = Object.keys(statusSigns);
const catalogIds = [
  seq(8),
  null,
  itemPools.flat(),
  WORLDS.slice(1).flatMap(/* 展开条目。参数：m、i。返回：地图怪物键列表。 */ (m, i) =>
    Object.keys(m.monsters).map(/* 生成怪物复合键。参数：k。返回：地图号与怪物编码的组合。 */ (k) => i + 1 + "/" + k),
  ),
  talentPools.flat(),
  jobKeys,
  [...formationIndex.keys()],
  signIds.filter((key) => !negativeSigns.has(key)),
  signIds.filter((key) => negativeSigns.has(key)),
];
// 分区筛选与卡片副标题共用名称，0 始终代表全部。
const catalogFilters = {
  2: {
    title: "按道具品质查看", labels: ["全部品质", ...IQ],
    group: (id) => ITEM[id].q + 1,
  },
  3: {
    title: "按地图查看", labels: ["全部地图", ...WORLDS.slice(1).map((world) => world.name)],
    group: (id) => +id.split("/")[0],
  },
  4: {
    title: "按天赋品质查看", labels: ["全部品质", ...talentTiers],
    group: (id) => talentTier(id) + 1,
  },
  6: {
    title: "按人数查看", labels: ["全部人数", "5人阵", "6人阵", "7人阵", "8人阵"],
    group: (id) => formationIndex.get(id).size - 4,
  },
  7: {
    title: "按增益类型查看", labels: ["全部增益", "随机增益", "常规增益"],
    group: (id) => giftPool.includes(id) ? 1 : 2,
  },
  8: {
    title: "按减益类型查看", labels: ["全部减益", "随机减益", "常规减益"],
    group: (id) => hexPool.includes(id) ? 1 : 2,
  },
};
function catalogKnown(section, id) {
  if (section === 0) return !!db.dex[id];
  return section === 1 || db.found[albumKinds[section]].includes(id);
}
/** 绘制天赋图标。参数：index（天赋下标）、size（尺寸）。返回：HTML 字符串。 */
function talentImage(index, size) {
  return `<span class="talentArt" aria-hidden="true" style="width:${size};background-position:${(index % 5) * 25}% ${Math.floor(index / 5) * 25}%"></span>`;
}
/** 解析图鉴条目。参数：section（分区）、id（条目标识）。返回：解锁状态、名称和展示资料。 */
function catalogEntry(section, id) {
  const known = catalogKnown(section, id);
  let name,
    caption = "",
    image,
    description = "";
  switch (section) {
    case 0:
      name = SPEC[id];
      /** 生成伙伴头像。参数：h（高度）。返回：HTML 字符串。 */
      image = (h) => hero({ s: id }, h);
      break;
    case 1: {
      const m = WORLDS[id.map || 1] || WORLDS[1];
      name = m.name;
      caption = id.story ? "故事书" : "第 " + (id.clear || 0) + " 关";
      const leader = (id.team || [])
        .filter(/* 筛选在场伙伴。参数：p。返回：是否匹配。 */ (p) => p?.base && p.on)
        .sort(/* 按伤害降序比较。参数：a、b。返回：排序差值。 */ (a, b) => b.dmg - a.dmg)[0];
      const record = db.journal.indexOf(id) + 1;
      /** 生成旅程缩略图。参数：h（高度）。返回：HTML 字符串。 */
      image = (h) =>
        art("view" + (id.map || 1), h, "", "tripPicture") +
        (leader
          ? '<span class="leadPal">' + hero(leader, "100%") + "</span>"
          : "") +
        '<span class="tripNo">' +
        String(record).padStart(2, "0") +
        "</span>";
      break;
    }
    case 2: {
      let item = ITEM[id];
      name = item.name;
      caption = IQ[item.q];
      /** 生成道具图标。参数：h（高度）。返回：HTML 字符串。 */
      image = (h, framed) => itemIcon(id, h, framed);
      description = `<p>${item.desc}</p><h4>获取方式</h4><p>旅行商人 · ${gold(PRICE[item.q])}${item.q < 3 ? "、奇遇" : ""}${item.q > 0 ? "、大首领赠礼" : ""}</p>`;
      break;
    }
    case 3: {
      let [map, key] = id.split("/"),
        w = WORLDS[map],
        e = w.monsters[key];
      name = e.variant || e.name;
      caption = w.name;
      /** 生成怪物头像。参数：h（高度）。返回：HTML 字符串。 */
      image = (h) => mob(key, h, +map, !!e.variant);
      description =
        (e.variant ? `<div class="pair">${mob(key, "14cqw", +map)}<span>同兵种 · ${e.name}</span></div>` : "") +
        `<h4>${e.kind} · ${TROOPS[key].aim} · ${TROOPS[key].tactic}</h4><p>${e.desc}</p>` +
        enemyAbilities(+map, key) +
        (e.area && e.area !== "无"
          ? "<h4>首领场地</h4><p>" + e.area + "</p>"
          : "") +
        `<p class="soft">生命系数 ×${e.hp}　攻击系数 ×${e.atk}<br>基础攻速 ${attacksPerSecond(TROOPS[key].cd)}次/秒</p>`;
      break;
    }
    case 4: {
      let talent = TAL[id];
      name = talent.name;
      /** 生成天赋插图。参数：h（高度）。返回：HTML 字符串。 */
      image = (h) => talentIcon(id, h);
      caption = talent.q;
      break;
    }
    case 5: {
      const [key, level] = id.split("-"),
        skill = SK[key],
        stage = level ? +level : skill.up ? 1 : 0;
      name = [skill.job, skill.job, skill.up, skill.final][stage];
      caption = ["基础", "一转", "二转", "三转"][stage];
      /** 生成职业徽章。参数：h（高度）。返回：HTML 字符串。 */
      image = (h) => badge(id, h);
      description =
        jobStatsLine(key, stage) +
        (stage
          ? `<p>${SK[key[0] + "0"].job} → ${skill.job} → ${skill.up} → ${skill.final}</p>
         <p>${skill.ai}</p><p class="soft">弱点 · ${skill.weak}</p>`
          : "") +
        (skill.passive
          ? `<h4>${skill.passive.name} · 被动</h4><p>${skill.passive.texts[stage - 1]}</p>`
          : "") +
        `<h4>${skill.name} · ${skill.type}</h4><p>技能射程 · ${skillRange(key, stage)}${key === "F0" ? "" : " 格"}</p><p>${skill.texts?.[stage - 1] || skill.desc}</p>` +
        (!skill.passive && skill.note ? `<p class="soft">${skill.note}</p>` : "") +
        (skill.up
          ? (stage < 2 ? `<h4>30 级 · ${skill.up}</h4><p>${skill.next}</p>` : "") +
            (stage < 3 ? `<h4>50 级 · ${skill.final}</h4><p>${skill.last}</p>` : "") +
            "<small>二转和三转强化只对本职技能生效。</small>"
          : "") +
        poolDetails(key === "H2" ? "H2p" : key, 1, stage);
      break;
    }
    case 6: {
      const form = formationIndex.get(id);
      name = form.name;
      caption = form.size + "人阵";
      image = (h) => art("skills/" + form.icon, h, "", "formationArt");
      description = formationGuide(form);
      break;
    }
    case 7:
    case 8: {
      const filter = catalogFilters[section];
      name = statusSigns[id][0];
      caption = filter.labels[filter.group(id)];
      image = () => signIcon(id);
      description = signGuide(id);
      break;
    }
  }
  return { known, name, caption, image, description };
}
/** 打开图鉴详情。参数：section（分区）、id（条目标识）、entry（条目数据）、back（返回回调）。返回：无。 */
function catalogDetail(section, id, entry, back) {
  if (section === 0) return partnerPage(id, back);
  if (section === 1) return historyView(id, back);
  if (section === 4) return talentDetail(id, entry.known);
  const { known, name, caption, image, description } = entry;
  modal(
    name,
    `<div class="specimen">${image(section === 6 ? "24cqw" : "32cqw")}
      <p>${caption} · ${known ? "已点亮" : "未点亮"}</p></div>` +
      description +
      btn("返回图鉴", back),
    back,
    "dexDetail",
  );
}
/** 在翻页和详情返回时保留当前分区的筛选条件。 */
function catalog(section, index = 0, cue = "", group = 0) {
  const options = catalogFilters[section];
  const byRarity = section === 2 || section === 4;
  const all = section === 1 ? db.journal : catalogIds[section];
  const ids = group && options ? all.filter((id) => options.group(id) === group) : all;
  const total = Math.max(1, Math.ceil(ids.length / pageSize));
  index = clamp(index, 0, total - 1);
  /** 返回当前图鉴页。参数：无。返回：无。 */
  const back = () => catalog(section, index, "unleaf", group);
  /** 创建翻页动作。参数：i（目标页索引）。返回：切换页面的回调。 */
  const go = (i) => /* 翻到目标页。参数：无。返回：无。 */ () =>
    catalog(section, i, i < index ? "unleaf" : "leaf", group);
  // 翻页时保留纪念册首页的入口，释放上一页的动作。
  actions.length = keep;
  const entries = ids.slice(index * pageSize, (index + 1) * pageSize);
  const tiles = entries.map(/* 生成图鉴卡片。参数：id、i。返回：HTML 字符串。 */ (id, i) => {
    const entry = catalogEntry(section, id);
    const { known, name, caption, image } = entry;
    const state =
      section === 1
        ? esc(id.date || id.when || "旅程记录")
        : known
          ? "已点亮"
          : "未点亮";
    const text = name.length > 5 ? "longName" : "";
    return btn(
      `<span class="thumbPic">${image("100%", false)}</span>
       <span class="thumbName ${text}" style="--letters:${name.length}">${name}</span>
       ${
         section === 1
           ? "<small>" + caption + " · " + state + "</small>"
           : section >= 2
             ? "<small>" + caption + "</small>"
             : ""
       }
       ${known && section !== 1 ? '<i class="seal">' + svg("check") + "</i>" : ""}`,
      /* 打开条目。参数：无。返回：无。 */
      () => catalogDetail(section, id, entry, back),
      "thumb" + (known ? " known" : "") + (byRarity ? " " + rarityFrame(options.group(id) - 1) : ""),
      [name, caption, state].filter(Boolean).join("，"),
      `data-slot="${index * pageSize + i}"`,
    );
  });
  if (tiles.length) {
    while (tiles.length < pageSize)
      tiles.push(
        '<div class="emptySlot" aria-hidden="true">' +
          talentImage(22, "8cqw") +
          "</div>",
      );
  }
  const count =
    section === 1
      ? "旅程 " + ids.length + " / 30"
      : "已点亮 " + ids.filter((id) => catalogKnown(section, id)).length + " / " + ids.length;
  const filter = options ? btn(
    options.labels[group] + ' <i aria-hidden="true"></i>',
    () => modal(options.title, stack(options.labels.map((label, i) =>
      btn((i === group ? "✓ " : "") + label, () => catalog(section, 0, "leaf", i),
        byRarity && i ? "gradeFilter " + rarityFrame(i - 1) : "light"),
    ).join("")), back),
    "mapFilter", options.title,
  ) : "";
  modal(
    albumTitles[section],
    `<div class="dexInfo"><span>${count}</span>${filter}</div>
     <div class="dexGrid section${section}">${tiles.join("") || '<div class="noTrips">' + talentImage(24, "30cqw") + "<h3>等待第一次旅程</h3><p>结束冒险后，同行的伙伴和故事会留在这里。</p></div>"}</div>
     <div class="turnPage">${btn("上一页", index ? go(index - 1) : null, "light")}
     <span aria-live="polite">${index + 1} / ${total}</span>
     ${btn("下一页", index + 1 < total ? go(index + 1) : null, "light")}</div>`,
    close,
    "catalog",
    cue,
  );
  // Mirror the header's back mark on the painted paper, including its accessible name.
  afterArtwork(() => bindCatalog(index, total, go));
}
function bindCatalog(index, total, go) {
  const panel = $(".catalog");
  const exit = panel.querySelector?.("header button");
  if (exit) exit.setAttribute("aria-label", "返回纪念册");
  const grid = $(".dexGrid");
  let origin;
  grid.addEventListener("pointerdown", /* 记录滑动起点。参数：e。返回：无。 */ (e) => {
    if (e.isPrimary && e.button === 0) origin = { x: e.clientX, y: e.clientY };
  });
  grid.addEventListener("pointercancel", /* 取消滑动。参数：无。返回：无。 */ () => {
    origin = null;
  });
  grid.addEventListener("pointerup", /* 结束滑动并翻页。参数：e。返回：无。 */ (e) => {
    if (!origin || !e.isPrimary) return;
    const dx = e.clientX - origin.x,
      dy = e.clientY - origin.y;
    origin = null;
    if (Math.abs(dx) < 40 || Math.abs(dx) < 1.4 * Math.abs(dy)) return;
    const next = index + (dx < 0 ? 1 : -1);
    gateClick = performance.now() + 220;
    if (next >= 0 && next < total) go(next)();
  });
}

/** 展示物种档案。参数：s（物种编号）、back（返回回调）。返回：无。 */
function partnerPage(s, back) {
  let a = db.dex[s],
    list = [...POOL[s]].map(/* 生成初始职业。参数：c。返回：物种与基础职业对象。 */ (c) => ({ s, base: c + "0" }));
  if (s === 7) list.push({ s, base: "K0", path: "K2" });
  modal(
    SPEC[s] + " · 伙伴图鉴",
    `<div class="row">${list.map(
      /* 生成伙伴展示块。参数：p。返回：HTML 字符串。 */
      (p) => '<div class="center">' + hero(p, "24cqw") + "<small>" + (p.s === 7 ? (p.path ? "暮雾使" : "暖阳使") : role(p)) + "</small></div>").join("")}</div>` +
      talentButton(racialText(s), () => animalDetail(s), "pair") +
      (a
        ? "<p>初遇 · " +
          (WORLDS[a.map]?.name || "青草驿道") +
          " 第 " +
          (a.first || 1) +
          " 关<br>最高品质 · " +
          Q[a.q] +
          "</p><p>已发现路线 · " +
          (a.paths
            .map(/* 读取职业名称。参数：k。返回：名称或undefined。 */ (k) => SK[k]?.job)
            .filter(Boolean)
            .join("、") || "等待一转") +
          "</p>" +
          stack(
            '<h4>掌握过的技能</h4><div class="wrap">' +
              a.skills
                .filter(/* 筛选有配置的技能。参数：k。返回：是否匹配。 */ (k) => SK[k])
                .map(/* 生成技能按钮。参数：k。返回：HTML 字符串。 */ (k) =>
                  btn(
                    skillIcon(k, "12cqw"),
                    /* 打开技能详情。参数：无。返回：无。 */
                    () => skillDetail(k, 1),
                    "skillIcon",
                    SK[k].name,
                    'aria-haspopup="dialog"',
                  ),
                )
                .join("") +
              "</div>",
          )
        : "<p>等待下次相遇</p>") +
      btn("返回", back),
    back,
  );
}
const motifs = ["晨露", "秋叶", "萤火", "星雪"];
/** 打开纪念册装饰选择。参数：无。返回：无。 */
function decorate() {
  modal(
    "纪念册装饰",
    `<p>已收集 ${leaf(db.leaves)}　装饰只改变纪念册飘落的花叶。</p>` +
      stack(
        motifs
          .map(/* 生成装饰选项。参数：title、i。返回：HTML 字符串。 */ (title, i) => {
            let price = i * 4,
              owned = !i || db.motifs?.includes(i);
            return btn(
              title +
                ((db.motif || 0) === i
                  ? " · 使用中"
                  : owned
                    ? " · 已收藏"
                    : " · " + leaf(price)),
              /* 选择装饰。参数：无。返回：无。 */
              () => {
                if (!owned && db.leaves < price) return note("纪念叶不足");
                if (!owned)
                  return ask(
                    "收藏" + title,
                    "花费 " + price + " 片纪念叶，永久解锁。",
                    "收藏",
                    /* 扣除叶子并解锁。参数：无。返回：无。 */
                    () => {
                      db.leaves -= price;
                      (db.motifs ??= []).push(i);
                      db.motif = i;
                      paint("book");
                    },
                    decorate,
                  );
                db.motif = i;
                paint("book");
              },
              "light",
            );
          })
          .join(""),
      ),
  );
}


// ui/bellPartners.js
// 伙伴使用同一套关节坐标。每一行是时间（秒）、握柄 x/y、铃身角、头部角（度）、
// 下蹲高度、表情、向前伸出的倍率。末尾有音高的三帧同时驱动铃舌、声波和开窗。
const BellPartners = (() => {
  const orders = [
    [4, 3, 5, 0, 2, 6, 8, 1, 7], [6, 3, 0, 1, 4, 7, 8, 5, 2],
    [8, 7, 6, 3, 4, 5, 2, 1, 0], [1, 8, 3, 5, 6, 2, 7, 0, 4],
    [0, 2, 6, 8, 4, 1, 3, 5, 7],
  ];
  function motion(title, index, frames, rest = [375, 213, -10, 0, 0, 0, 1]) {
    const strikes = frames.filter(f => f[8]);
    const hits = strikes.map(f => f[0]);
    const end = hits[2];
    return {
      title, index, hits, order: orders[index], freq: strikes.map(f => f[8]),
      go: end + .19, span: .64,
      frames: [[0, ...rest], ...frames, [end + .55, ...rest]],
    };
  }
  // 待机时让开斗笠和长耳。猴子的头靠近铃柄，手腕再往外收一点。
  const raised = (title, index, frames) => motion(title, index, frames, [388, 232, -10, 0, 0, 0, 1]);
  const monkeyMotion = (title, index, frames) => motion(title, index, frames, [410, 232, -6, 0, 0, 0, 1]);
  const cast = {
    panda: [
      // 前两响在肩旁轻叩，第三响随身体作揖，压低铃口。
      raised("青竹三叩", 0, [
        [.20, 402, 168, -4, -6, 0, 0, .95],
        [.46, 380, 269, -16, 8, 30, 1, 1, 988],
        [.72, 410, 188, 4, -4, 0, 0, .97],
        [.97, 416, 302, 12, 12, 53, 1, 1.03, 1175],
        [1.27, 383, 156, -8, -9, 0, 0, .94],
        [1.62, 352, 393, -13, 18, 112, 1, 1.08, 784],
      ]),
      raised("左右摇摆", 1, [
        [.20, 416, 235, 8, 7, 12, 0, 1],
        [.50, 305, 185, -38, -16, 0, 2, .98, 1047],
        [.77, 383, 333, -4, 0, 53, 1, 1.04],
        [1.04, 457, 188, 23, 16, 0, 0, 1, 880],
        [1.30, 412, 310, 8, 4, 40, 1, 1.02],
        [1.62, 347, 166, -27, -13, 0, 2, 1.12, 1319],
      ]),
      raised("午睡惊醒", 2, [
        [.33, 410, 324, 9, 14, 64, 1, .96, 880],
        [.59, 391, 293, -3, 7, 36, 1, .94],
        [.96, 360, 446, -17, 22, 171, 1, .83, 659],
        [1.27, 364, 463, -14, 24, 188, 1, .82],
        [1.50, 375, 115, -18, -16, 0, 0, 1.17, 1760],
        [1.68, 400, 228, 6, 3, 23, 2, 1],
      ]),
      raised("竹海听风", 3, [
        [.21, 434, 320, 15, 13, 52, 0, .98],
        [.48, 375, 366, -17, 5, 70, 1, 1, 784],
        [.76, 302, 226, -36, -12, 0, 1, .95],
        [1.02, 372, 112, -9, -19, 0, 0, .94, 1175],
        [1.26, 453, 174, 23, 2, 6, 0, 1],
        [1.56, 411, 326, 29, 13, 53, 2, 1.12, 1568],
      ]),
      raised("春笋破土", 4, [
        [.22, 361, 293, -19, 7, 41, 0, .95],
        [.60, 344, 490, -17, 8, 314, 1, .76, 659],
        [.84, 368, 399, 0, 0, 202, 0, .88],
        [1.04, 417, 465, 18, 14, 267, 1, .83, 988],
        [1.24, 405, 383, 6, 7, 136, 0, .94],
        [1.47, 327, 138, -22, -12, 0, 2, 1.30, 1319],
      ]),
    ],
    rabbit: [
      raised("长耳听风", 0, [
        [.15, 419, 187, 5, 5, 5, 0, .97],
        [.36, 319, 198, -23, -15, 22, 2, .95, 1760],
        [.65, 334, 215, -17, -12, 24, 0, .96],
        [.91, 460, 229, 22, 15, 32, 1, 1, 1976],
        [1.12, 418, 264, 11, 7, 48, 0, .98],
        [1.35, 362, 143, -16, -6, 0, 2, 1.12, 2349],
      ]),
      // 落地压低手腕，起跳时铃铛逐次升高。
      raised("三跳登高", 1, [
        [.18, 367, 378, -6, 10, 129, 1, .87],
        [.37, 396, 248, 10, -4, 37, 0, .98, 1568],
        [.57, 399, 343, 2, 9, 103, 1, .95],
        [.79, 338, 174, -24, -9, 6, 0, 1.02, 1976],
        [1.02, 354, 354, -8, 12, 126, 1, .91],
        [1.30, 400, 103, 6, -13, 0, 2, 1.14, 2637],
      ]),
      raised("满弓飞星", 2, [
        [.19, 372, 296, -17, 5, 42, 0, 1],
        [.42, 439, 217, 14, 8, 31, 2, .92, 1661],
        [.71, 387, 163, -2, -6, 0, 0, .84, 2093],
        [1.02, 437, 160, 18, -12, 12, 2, .74],
        [1.20, 441, 174, 16, -9, 19, 2, .76],
        [1.36, 312, 201, -9, -5, 0, 0, 1.49, 2489],
      ]),
      raised("月牙跳步", 3, [
        [.19, 352, 300, -12, 11, 65, 1, .85],
        [.40, 316, 139, -29, -12, 0, 0, .94, 1480],
        [.65, 380, 303, -13, 4, 51, 0, .98],
        [.87, 437, 361, 16, 16, 98, 1, 1.05, 1976],
        [1.08, 454, 210, 29, 5, 30, 0, 1],
        [1.32, 412, 114, 12, -13, 0, 2, 1.05, 2217],
      ]),
      raised("探头送喜", 4, [
        [.17, 383, 256, 0, 6, 31, 1, .97],
        [.33, 349, 173, -19, -4, 0, 2, 1.05, 2217],
        [.52, 431, 265, 17, 16, 59, 0, .92, 1760],
        [.83, 373, 510, -6, 8, 360, 1, .76],
        [1.03, 340, 472, -17, -6, 284, 0, .8],
        [1.26, 373, 160, -12, -10, 0, 0, 1.22, 2637],
        [1.42, 399, 237, 8, 4, 26, 1, 1],
      ]),
    ],
    monkey: [
      monkeyMotion("卷尾抢拍", 0, [
        [.13, 446, 233, 9, 10, 17, 1, 1],
        [.28, 327, 193, -27, -10, 0, 0, .98, 1976],
        [.49, 459, 239, 20, 11, 26, 2, .99, 1568],
        [.72, 400, 286, -3, 5, 55, 1, .9],
        [.96, 452, 263, 19, 17, 62, 0, .88],
        [1.17, 352, 160, -20, -13, 0, 2, 1.18, 2349],
      ]),
      monkeyMotion("藤桥荡铃", 1, [
        [.16, 378, 151, -6, -3, 0, 1, .97],
        [.39, 302, 204, -33, -16, 11, 0, .95, 1319],
        [.63, 366, 397, -9, 6, 101, 2, 1],
        [.91, 460, 290, 29, 12, 35, 1, 1, 1760],
        [1.15, 406, 384, 8, 12, 87, 2, .99],
        [1.44, 293, 162, -33, -17, 0, 0, 1.06, 2093],
      ]),
      monkeyMotion("虚晃一招", 2, [
        [.19, 329, 232, -25, -8, 0, 0, 1.12],
        [.42, 432, 160, 15, 6, 16, 1, .82, 1480],
        [.60, 347, 275, -17, -4, 39, 1, 1.16],
        [.83, 439, 327, 23, 14, 114, 2, .84, 1175],
        [1.09, 416, 359, 19, 16, 135, 0, .78],
        [1.29, 337, 208, -6, -12, 0, 1, 1.49, 2349],
      ]),
      monkeyMotion("螺旋追星", 3, [
        [.20, 440, 218, 15, 9, 16, 1, 1],
        [.43, 415, 336, 23, 13, 82, 2, .98, 1175],
        [.66, 317, 287, -22, -7, 52, 1, 1],
        [.91, 354, 118, -22, -15, 0, 0, 1.08, 1760],
        [1.09, 444, 194, 15, 6, 5, 1, .87],
        [1.26, 400, 278, 16, 12, 38, 2, .96],
        [1.48, 352, 201, -13, -9, 0, 0, 1.20, 2217],
      ]),
      monkeyMotion("树梢接桃", 4, [
        [.22, 387, 305, 4, 12, 80, 2, .97],
        [.43, 427, 121, 12, -13, 0, 1, .93, 1760],
        [.68, 394, 246, -6, 7, 35, 2, 1],
        [.92, 344, 110, -28, -17, 0, 1, .95, 2217],
        [1.13, 402, 203, 4, 7, 22, 0, 1.02],
        [1.42, 377, 401, -12, 20, 124, 2, 1.03, 1319],
      ]),
    ],
    wolf: [
      // 收拳时缩短前景，直拳向镜头伸出。第三拳在换气后加重。
      motion("疾风连拳", 1, [
        [.14, 420, 179, 6, -5, 14, 1, .85],
        [.31, 360, 246, -19, -8, 26, 0, 1.18, 1319],
        [.45, 432, 224, -1, 2, 2, 1, .88],
        [.62, 459, 252, 14, 5, 18, 0, 1.17, 1480],
        [.89, 429, 187, 9, -3, 34, 1, .82],
        [1.13, 359, 229, -10, -11, 2, 0, 1.44, 1976],
      ]),
      motion("潜身挑铃", 2, [
        [.19, 407, 202, 11, 4, 28, 1, .96],
        [.48, 357, 371, -28, 8, 133, 1, .97, 988],
        [.78, 445, 455, 14, -1, 254, 2, .85, 1175],
        [.96, 430, 485, -2, -5, 282, 1, .86],
        [1.32, 317, 108, -34, -16, 0, 0, 1.02, 1976],
        [1.48, 372, 158, -13, -7, 19, 2, 1],
      ]),
      motion("回旋扫铃", 4, [
        [.24, 329, 211, -30, -9, 8, 1, .95],
        [.52, 451, 299, 23, 6, 33, 0, 1, 1568],
        [.75, 415, 330, 31, 4, 39, 1, 1.12],
        [1.04, 310, 230, -42, -13, 14, 2, 1.03, 1175],
        [1.26, 379, 119, -14, -6, 0, 1, .89],
        [1.59, 461, 248, 22, 5, 11, 0, 1.06, 1760],
      ]),
      motion("仰天长啸", 3, [
        [.21, 403, 244, 9, 4, 22, 1, .91],
        [.45, 354, 295, -31, 5, 45, 1, 1, 1109],
        [.75, 436, 232, 16, -8, 14, 0, .96, 1397],
        [1.08, 418, 196, -4, -19, 1, 2, .92],
        [1.43, 389, 183, -12, -20, 0, 2, .94],
        [1.74, 330, 126, -28, -13, 3, 0, 1.06, 2217],
      ]),
      motion("擂台重击", 0, [
        [.23, 401, 146, 8, -7, 0, 1, .88],
        [.49, 381, 385, -19, 7, 55, 0, 1.07, 1480],
        [.70, 376, 166, -10, -7, 0, 1, .97],
        [.94, 428, 383, 17, 10, 58, 0, 1.07, 1319],
        [1.29, 363, 101, -7, -14, 0, 1, .93],
        [1.57, 391, 357, -11, 6, 65, 2, 1.16, 988],
        [1.71, 358, 275, -17, 2, 35, 0, 1.09],
      ]),
    ],
    cat: [
      motion("踮爪轻敲", 1, [
        [.15, 382, 247, 8, 5, 18, 1, 1],
        [.32, 333, 188, -31, -10, 0, 1, 1, 1760],
        [.55, 419, 200, 21, 9, 9, 2, .95, 1976],
        [.79, 415, 305, 2, 15, 54, 1, .9],
        [1.1, 302, 132, -39, -13, 0, 0, 1.08, 2349],
      ]),
      motion("弯月回旋", 0, [
        [.24, 406, 287, 14, 10, 23, 1, .92],
        [.50, 320, 151, -35, -10, 0, 1, 1, 1568],
        [.74, 365, 126, -3, 2, 0, 1, .85],
        [.99, 418, 235, 28, 11, 17, 2, .92, 2093],
        [1.23, 354, 326, -7, 3, 28, 1, 1.05],
        [1.52, 293, 205, -36, -11, 2, 0, 1.14, 1976],
      ]),
      motion("藏猫突袭", 2, [
        [.18, 399, 254, 22, 10, 35, 1, 1],
        [.48, 319, 487, -44, -11, 332, 2, .93, 1319],
        [.71, 410, 475, 22, 6, 350, 1, .88, 1568],
        [.87, 409, 525, 0, 8, 397, 1, .9],
        [1.22, 292, 157, -33, -12, 0, 0, 1.19, 2349],
      ]),
      motion("追逐流星", 3, [
        [.19, 379, 276, -9, 6, 24, 1, 1],
        [.46, 419, 127, 22, 12, 0, 1, .94, 2093],
        [.83, 297, 278, -41, -15, 38, 2, 1, 1760],
        [1.06, 430, 241, 6, 9, 16, 1, .91],
        [1.33, 361, 109, -19, -8, 0, 0, 1, 2637],
      ]),
      motion("眨眼献月", 4, [
        [.22, 377, 213, 8, 8, 1, 1, 1],
        [.43, 326, 247, -33, -9, 24, 2, 1, 1480],
        [.74, 432, 157, 23, 12, 0, 1, .84, 1760],
        [1.03, 417, 178, -2, 14, 17, 1, .85],
        [1.36, 280, 237, -4, -12, 4, 0, 1.62, 2217],
      ]),
    ],
    fox: [
      motion("魔帽行礼", 2, [
        [.26, 394, 153, 10, -7, 0, 1, .93],
        [.57, 339, 310, -29, 18, 75, 0, 1, 1397],
        [.90, 421, 242, 16, 8, 34, 1, 1, 1661],
        [1.27, 312, 150, -37, -10, 0, 2, 1.02, 2093],
      ]),
      motion("星芒法阵", 3, [
        [.28, 368, 128, 1, -9, 0, 1, .9],
        [.51, 404, 303, -12, 10, 24, 2, .94, 1568],
        [.74, 354, 187, 28, 3, 8, 1, .91],
        [.96, 409, 185, -11, -8, 0, 1, .9, 1976],
        [1.22, 353, 311, 23, 7, 24, 0, .94],
        [1.51, 342, 113, -9, -11, 0, 2, 1.04, 2349],
      ]),
      motion("萤火引路", 1, [
        [.20, 335, 209, -22, -8, 0, 1, 1],
        [.42, 417, 174, 18, 7, 6, 1, .86, 1760],
        [.83, 325, 236, -29, -8, 18, 2, 1, 1661],
        [1.13, 404, 295, 9, 7, 36, 1, 1.06],
        [1.47, 351, 321, 26, -5, 30, 0, 1.17, 1319],
      ]),
      motion("流星俯冲", 4, [
        [.20, 407, 265, 19, 7, 32, 0, .96],
        [.57, 323, 114, -35, -12, 0, 1, .91, 2217],
        [.83, 418, 123, 20, 8, 0, 1, .89, 1976],
        [1.09, 395, 134, -8, -2, 0, 1, .86],
        [1.40, 321, 350, -20, 11, 70, 0, 1.22, 1175],
      ]),
      motion("星门咏唱", 0, [
        [.27, 373, 295, -6, 9, 40, 0, .93],
        [.58, 332, 244, -30, -11, 16, 0, .94, 1175],
        [1.02, 429, 182, 27, 13, 0, 1, .88, 1480],
        [1.38, 389, 119, -10, 4, 0, 1, .93],
        [1.78, 335, 222, -13, -9, 3, 2, 1.36, 1760],
      ]),
    ],
    capybara: [
      motion("悠哉慢摇", 0, [
        [.32, 405, 227, 7, 8, 4, 2, 1],
        [.68, 329, 233, -32, -10, 13, 0, 1, 1047],
        [1.23, 415, 249, 23, 11, 23, 2, 1, 988],
        [1.80, 325, 205, -33, -11, 0, 0, 1, 1175],
      ]),
      motion("橘子蹦蹦", 1, [
        [.19, 382, 270, 3, 7, 30, 2, 1],
        [.39, 329, 166, -31, -7, 0, 1, 1, 1175],
        [.62, 390, 273, -4, 8, 38, 2, 1],
        [.85, 414, 154, 24, 4, 0, 1, .96, 1397],
        [1.12, 391, 288, 7, 9, 49, 2, 1],
        [1.38, 314, 144, -35, -7, 0, 0, 1.06, 1760],
      ]),
      motion("温泉浮沉", 4, [
        [.24, 399, 272, 13, 7, 51, 2, 1],
        [.55, 326, 390, -33, -8, 196, 0, .98, 988],
        [.88, 399, 357, 1, 2, 146, 2, 1],
        [1.16, 421, 385, 24, 9, 186, 0, .95, 1175],
        [1.65, 330, 179, -27, -6, 0, 1, 1.08, 1568],
      ]),
      motion("八字划桨", 3, [
        [.22, 359, 254, -3, 5, 10, 2, 1],
        [.49, 333, 300, -28, -7, 31, 0, 1, 1109],
        [.80, 411, 204, 10, 5, 10, 1, .91],
        [1.05, 407, 147, 29, 8, 0, 1, .9, 1320],
        [1.27, 310, 205, 3, 4, 10, 2, 1],
        [1.59, 354, 306, -18, -10, 26, 0, 1.12, 1109],
      ]),
      motion("瞌睡惊醒", 2, [
        [.19, 400, 242, 10, 7, 20, 2, 1],
        [.41, 356, 270, -22, 12, 40, 0, 1, 1047],
        [.70, 410, 313, 16, 15, 62, 2, .95, 932],
        [1.22, 397, 376, 5, 19, 103, 0, .94],
        [1.49, 299, 136, -36, -10, 0, 1, 1.1, 1865],
      ]),
    ],
  };

  const rad = Math.PI / 180;
  // 同向穿过中间点，换向时速度先降到零，避免手腕过冲。
  function sample(frames, t) {
    let k = 1;
    while (k < frames.length - 1 && frames[k][0] < t) k++;
    const a = frames[k - 1], b = frames[k], dt = b[0] - a[0];
    const u = Math.min(1, Math.max(0, (t - a[0]) / dt)), v = 1 - u;
    function slope(j, channel) {
      if (!j || j === frames.length - 1) return 0;
      const x = frames[j - 1], y = frames[j], z = frames[j + 1];
      const l = (y[channel] - x[channel]) / (y[0] - x[0]);
      const r = (z[channel] - y[channel]) / (z[0] - y[0]);
      return l * r <= 0 ? 0 : 2 * l * r / (l + r);
    }
    const value = i => a[i] + (b[i] - a[i]) * u * u * (1 + 2 * v)
      + u * v * dt * (v * slope(k - 1, i) - u * slope(k, i));
    return { x: value(1), y: value(2), angle: value(3), tilt: value(4),
      dip: value(5), face: u < .5 ? a[6] : b[6], scale: value(7) };
  }

  function pose(style, t, drag = 0) {
    const f = sample(style.frames, t);
    let recoil = 0, clink = 0;
    for (const [n, hit] of style.hits.entries()) {
      const elapsed = t - hit;
      if (elapsed < -.25) continue;
      const sign = n === 1 ? 1 : -1;
      if (elapsed < 0) {
        clink += sign * Math.exp(-((elapsed / .06) ** 2));
        continue;
      }
      recoil += sign * Math.sin(31 * elapsed) * Math.exp(-11 * elapsed);
      clink += sign * Math.cos(19 * elapsed) * Math.exp(-9 * elapsed);
    }
    // 握柄右摆时手腕稍向左收，给钟口留出屏幕边距。
    const turn = (f.angle - 21 * drag + 6 * recoil) * rad;
    const scale = f.scale;
    const radius = rigs[style.actor]?.radius ?? 77;
    const right = (radius * Math.cos(turn) - 217 * Math.sin(turn)) * scale;
    return {
      bx: Math.min(f.x - 39 * drag, 536 - right), by: f.y,
      turn, scale, tilt: (f.tilt + 5 * drag - 3 * recoil) * rad,
      clink: .96 * clink - .32 * turn + .4 * drag,
      dip: f.dip, expression: f.face,
    };
  }

  // 每张透明图集上排是三帧表情。下排按肩关节、手腕和铃口定位。
  // body 和 head 为源矩形及在 540×960 场景中的目标矩形。
  const rigs = {
    panda: {
      body: [14, 481, 610, 506, -5, 351, 376, 312],
      head: [5, 6, 502, 424, -8, 132, 352, 297], stride: 512,
      neck: [176, 385], nodLimit: 15,
      arm: [629, 488, 235, 479], joints: [762, 893, 735, 573],
      shoulder: [270, 447], width: .5,
      bell: [1163, 437, 340, 557], grip: [1322, 564], rim: 944, radius: 96,
    },
    rabbit: {
      body: [30, 408, 666, 600, 0, 327, 377, 338],
      head: [40, 14, 478, 388, 85, 227, 258, 210], stride: 493,
      neck: [196, 411], nodLimit: 12,
      arm: [702, 471, 192, 504], joints: [798, 906, 774, 544],
      shoulder: [277, 455], width: .49,
      bell: [1167, 406, 338, 576], grip: [1327, 544], rim: 927, radius: 97,
    },
    monkey: {
      body: [21, 497, 584, 507, 34, 371, 353, 297], bodyAngle: .045,
      // 红领巾上沿是三张表情共用的转轴，位置在躯干的局部坐标系内。
      head: [17, 4, 497, 455, 33, 122, 334, 306], stride: 501,
      neck: [228, 411], nodLimit: 5,
      arm: [640, 507, 167, 490], joints: [719, 927, 730, 581],
      shoulder: [281, 453], width: .56,
      bell: [1150, 457, 333, 552], grip: [1308, 587], rim: 958, radius: 98,
    },
    wolf: {
      body: [24, 438, 594, 532, 32, 343, 364, 325],
      neck: [220, 343], nodLimit: 8, leanFactor: .07,
      head: [28, 0, 478, 396, 56, 125, 316, 262], stride: 480,
      arm: [620, 469, 158, 455], joints: [694, 879, 676, 494],
      bell: [1171, 401, 335, 576], grip: [1330, 549], rim: 926,
    },
    cat: {
      body: [54, 453, 685, 552, -2, 367, 371, 299],
      head: [32, 0, 484, 436, 1, 113, 344, 315], stride: 497,
      arm: [796, 500, 210, 483], joints: [881, 901, 920, 543],
      bell: [1076, 437, 353, 566], grip: [1240, 559], rim: 949,
    },
    fox: {
      body: [23, 451, 728, 530, -11, 379, 399, 290],
      head: [17, 0, 488, 402, -39, 100, 400, 330], stride: 497,
      arm: [788, 457, 240, 500], joints: [876, 892, 954, 515],
      bell: [1103, 410, 354, 579], grip: [1283, 542], rim: 929,
    },
    capybara: {
      body: [9, 418, 689, 589, -17, 362, 396, 309],
      head: [29, 0, 485, 411, 14, 176, 312, 273], stride: 494,
      arm: [709, 443, 208, 525], joints: [812, 896, 833, 497],
      bell: [1176, 402, 317, 572], grip: [1326, 539], rim: 924,
    },
  };

  // 颈部支点随躯干转动。头和发扣都绕同一个支点旋转。
  const defaultNeck = [172, 369];
  function headPosition(p, { neck = defaultNeck, nodLimit = 24, leanFactor = .18, bodyAngle = 0 } = {}) {
    const [neckX, neckY] = neck;
    const lean = bodyAngle + p.tilt * leanFactor;
    const pivotY = neckY + Math.min(nodLimit, p.dip * .7);
    const drop = Math.max(0, p.dip - 38);
    const x = neckX - 105, y = pivotY - 653;
    return {
      x: 105 + x * Math.cos(lean) - y * Math.sin(lean),
      y: 653 + drop + x * Math.sin(lean) + y * Math.cos(lean),
      angle: lean + p.tilt, lean, drop, pivotY,
    };
  }

  // 橘子在世界坐标内飞行。起落点取自对应帧的头顶，腾空后不再跟着脑袋晃动。
  function crown(head) {
    const { x, y, angle } = head;
    return [x - 36 * Math.cos(angle) + 148 * Math.sin(angle),
      y - 36 * Math.sin(angle) - 148 * Math.cos(angle)];
  }
  function orange(ctx, image, style, t, head) {
    let [x, y] = crown(head);
    let turn = head.angle;
    for (const [i, hit] of style.hits.entries()) {
      const high = style.index === 1 || (style.index === 2 && i === 2);
      const height = high ? 52 + 19 * i : 7 + 3 * i;
      const start = hit - .065, duration = Math.sqrt(height / 345);
      const u = (t - start) / duration;
      if (u <= 0 || u >= 1) continue;
      const from = headPosition(pose(style, start));
      const to = headPosition(pose(style, start + duration));
      const [ax, ay] = crown(from), [bx, by] = crown(to);
      x = ax + u * (bx - ax);
      y = Math.min(y, ay + u * (by - ay) - height * 4 * u * (1 - u));
      turn = from.angle + u * (to.angle - from.angle) + .004 * height * Math.sin(Math.PI * u);
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-.13 + turn);
    ctx.drawImage(image, 918, 546, 245, 251, -85, -115, 140, 130);
    ctx.restore();
  }

  // 发扣固定在耳后。发梢滞后于转头和起落，每次出拳后短暂回摆。
  function ponytail(ctx, image, style, t, head) {
    const past = headPosition(pose(style, Math.max(0, t - .115)), rigs.wolf);
    let swing = (past.angle - head.angle) * .75 + (head.y - past.y) * .002;
    for (const hit of style.hits) {
      const age = t - hit;
      if (age > 0) swing += .26 * Math.sin(22 * age) * Math.exp(-7 * age);
    }
    ctx.save();
    ctx.translate(head.x, head.y);
    ctx.rotate(head.angle);
    ctx.translate(-67, -181);
    ctx.rotate(-.24 + swing);
    ctx.drawImage(image, 778, 400, 382, 579, -156, -85, 190, 295);
    ctx.restore();
  }

  // 颈后接赤色鬃毛，颈前沿衣领收拢。低头时下颌阴影跟随头部下移。
  function wolfNeck(ctx, image, { pivotY, angle }) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(164, pivotY - 36);
    ctx.lineTo(278, pivotY - 36);
    ctx.quadraticCurveTo(262, 342, 271, 355);
    ctx.lineTo(267, 352);
    ctx.quadraticCurveTo(268, 363, 276, 372);
    ctx.strokeStyle = "#702e1599";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.lineTo(282, 380);
    ctx.lineTo(260, 374);
    ctx.lineTo(265, 382);
    ctx.lineTo(233, 372);
    ctx.lineTo(238, 381);
    ctx.quadraticCurveTo(207, 365, 178, 359);
    ctx.lineTo(187, 353);
    ctx.lineTo(167, 358);
    ctx.lineTo(177, 345);
    ctx.lineTo(163, 351);
    ctx.lineTo(174, 334);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(image, 143, 193, 168, 110, 129, 284, 159, 104);
    const shade = ctx.createLinearGradient(185, pivotY - 3, 200 - 48 * angle, 377);
    shade.addColorStop(0, "#5b2111dd");
    shade.addColorStop(.64, "#b4612b57");
    shade.addColorStop(1, "#bc652600");
    ctx.fillStyle = shade;
    ctx.fill();
    ctx.restore();
  }

  function clipCounter(ctx, drop) {
    ctx.beginPath();
    ctx.rect(0, 0, 540, 660 - Math.min(22, drop));
    ctx.clip();
  }

  // 用上一瞬的头部姿势和余振带动叶尖、耳朵和尾巴。直接按演出时间取样，
  // 帧率变化、拖动回位和后台恢复都不需要保存上一帧。
  function follow(style, t, p) {
    const past = sample(style.frames, Math.max(0, t - .085));
    let spring = 0;
    for (const hit of style.hits) {
      const age = t - hit;
      if (age > 0) spring += Math.sin(age * 22) * Math.exp(-age * 6);
    }
    return { lag: past.tilt * rad - p.tilt, fall: (p.dip - past.dip) / 100, spring };
  }

  function ears(ctx, image, { lag, fall, spring }, tilt) {
    // 两只耳根随头转，耳尖略错拍，落下时向外打开。
    for (const far of [true, false]) {
      const spread = .20 * spring + .07 * Math.tanh(fall);
      ctx.save();
      ctx.translate(far ? 216 : 167, far ? 263 : 282);
      ctx.rotate((far ? -.66 : -1.07) - tilt * .78 + lag * .55 + .17 * fall + (far ? spread : -spread));
      ctx.drawImage(image, 896, 434, 262, 541, -53, far ? -199 : -185, 98, far ? 214 : 200);
      ctx.restore();
    }
  }

  function bamboo(ctx, image, { lag, fall, spring }, expression) {
    ctx.save();
    ctx.translate(239, expression === 2 ? 332 : 326);
    ctx.rotate(.14 + lag + .34 * spring - .18 * fall);
    ctx.drawImage(image, 876, 636, 262, 194, -3, -14, 87, 64);
    ctx.restore();
  }

  function tail(ctx, image, { lag, fall, spring }, tilt) {
    ctx.save();
    ctx.translate(101, 588);
    ctx.rotate(-.37 - .66 * tilt + .42 * spring + .35 * lag + .15 * fall);
    ctx.drawImage(image, 849, 520, 280, 460, -48, -175, 112, 184);
    ctx.restore();
  }

  // 肩和握铃点确定两段手臂的中线。收手时肘部向外弯，伸直时两段重合衔接。
  function bentArm(ctx, image, rig, p, sx, sy) {
    const dx = p.bx - sx, dy = p.by - sy;
    const length = Math.hypot(dx, dy);
    const bend = Math.sqrt(Math.max(0, 143 ** 2 - length ** 2 / 4)) * .63 / Math.max(1, length);
    const ex = sx + dx / 2 - dy * bend;
    const ey = sy + dy / 2 + dx * bend;
    const [ax, ay, wx, wy] = rig.joints;
    const [x, y, w, h] = rig.arm;
    // 两段共用圆头。上臂开口藏入肩下，前臂开口藏在上臂内侧。
    function segment(x0, y0, x1, y1, width) {
      ctx.save();
      ctx.translate(x0, y0);
      ctx.rotate(Math.atan2(x0 - x1, y1 - y0));
      ctx.scale(width, Math.hypot(x1 - x0, y1 - y0) / Math.hypot(wx - ax, ay - wy));
      ctx.rotate(Math.atan2(ax - wx, ay - wy));
      ctx.drawImage(image, x, y, w, h, x - wx, y - wy, w, h);
      ctx.restore();
    }
    segment(p.bx, p.by, ex, ey, rig.width * (.93 + .32 * (p.scale - 1)));
    segment(ex, ey, sx, sy, rig.width);
  }

  function draw(ctx, image, style, t, p) {
    const rig = rigs[style.actor];
    const neck = rig.neck ?? defaultNeck;
    const head = headPosition(p, rig);
    const { lean, drop } = head;
    const extra = rig.shoulder && follow(style, t, p);
    ctx.save();
    clipCounter(ctx, drop);
    // 投影固定在柜台上。袖子的上端藏在握铃爪下，另一端在披风后。
    ctx.save();
    ctx.translate(184, 645);
    ctx.scale(1, .085);
    const shadow = ctx.createRadialGradient(0, 0, 12, 0, 0, 212);
    shadow.addColorStop(0, '#4f1d00b3');
    shadow.addColorStop(1, '#4f1d0000');
    ctx.fillStyle = shadow;
    ctx.fillRect(-212, -212, 424, 424);
    ctx.restore();
    if (rig.shoulder) {
      const [x, y] = rig.shoulder;
      bentArm(ctx, image, rig, p, x + (653 - y) * lean, y + drop + (x - 105) * lean);
    } else {
      const sx = 288 + 160 * lean, sy = 478 + drop;
      const arm = Math.atan2(p.bx - sx, sy - p.by);
      const length = Math.hypot(p.bx - sx, sy - p.by);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(arm);
      const [ax, ay, wx, wy] = rig.joints;
      ctx.scale(.54 + .09 * (p.scale - 1), length / Math.hypot(wx - ax, ay - wy));
      ctx.rotate(-Math.atan2(wx - ax, ay - wy));
      ctx.drawImage(image, ...rig.arm, rig.arm[0] - ax, rig.arm[1] - ay, rig.arm[2], rig.arm[3]);
      ctx.restore();
    }
    if (style.actor === "wolf") ponytail(ctx, image, style, t, head);
    ctx.save();
    ctx.translate(105, 653 + drop);
    ctx.rotate(lean);
    ctx.translate(-105, -653);
    if (style.actor === "monkey") tail(ctx, image, extra, p.tilt);
    if (style.actor === "wolf") ctx.drawImage(image, 30, 198, 261, 186, 79, 263, 166, 120);
    ctx.drawImage(image, ...rig.body);
    if (style.actor === "wolf") wolfNeck(ctx, image, head);
    ctx.restore();
    // 狼的长吻位于蝴蝶结前方。铃铛下摆可以越过柜台。
    if (style.actor === "wolf") {
      ctx.restore();
      drawBell(ctx, image, rig, p);
      ctx.save();
      clipCounter(ctx, drop);
    }
    ctx.save();
    ctx.translate(head.x, head.y);
    ctx.rotate(head.angle);
    ctx.translate(-neck[0], -neck[1]);
    const [x, ...rect] = rig.head;
    if (style.actor === "rabbit") ears(ctx, image, extra, p.tilt);
    ctx.drawImage(image, x + p.expression * rig.stride, ...rect);
    if (style.actor === "panda") bamboo(ctx, image, extra, p.expression);
    ctx.restore();
    if (style.actor === "capybara") orange(ctx, image, style, t, head);
    ctx.restore();
    if (style.actor !== "wolf") drawBell(ctx, image, rig, p);
  }

  function drawBell(ctx, image, rig, p) {
    ctx.save();
    ctx.translate(p.bx, p.by);
    ctx.rotate(p.turn);
    const [gx, gy] = rig.grip;
    const s = 218 * p.scale / (rig.rim - gy);
    ctx.scale(s, s);
    ctx.drawImage(image, ...rig.bell, rig.bell[0] - gx, rig.bell[1] - gy,
      rig.bell[2], rig.bell[3]);
    ctx.restore();
  }
  return { cast, pose, draw };
})();


// ui/bellStage.js
// 摇铃伙伴共用舞台、铃声和开窗时间轴，时间单位为秒。
const BellStage = (() => {
  const choices = [
    { title: "歪头三摇", hits: [0.42, 0.76, 1.1], go: 1.27, span: 0.64,
      order: [0, 1, 2, 3, 4, 5, 6, 7, 8], freq: [1480, 1472, 1486] },
    { title: "蹦蹦爪印", hits: [0.54, 0.98, 1.42], go: 1.49, span: 0.66,
      order: [6, 7, 8, 5, 4, 3, 0, 1, 2], freq: [1319, 1480, 1570] },
    { title: "眨眼送福", hits: [0.32, 0.55, 1.32], go: 1.36, span: 0.6,
      order: [4, 1, 3, 5, 7, 0, 2, 6, 8], freq: [1661, 1670, 1319] },
    { title: "星光圆舞", hits: [0.44, 0.93, 1.42], go: 1.53, span: 0.75,
      order: [0, 1, 2, 5, 8, 7, 6, 3, 4], freq: [1175, 1480, 1760] },
    { title: "抛铃接招", hits: [0.3, 0.57, 1.66], go: 1.78, span: 0.49,
      order: [0, 8, 2, 6, 1, 7, 3, 5, 4], freq: [1568, 1576, 1976] },
  ];
  // 先抽角色，再从它自己的五套动作里抽。视觉随机流与旅程存档隔离。
  function picker(rand) {
    const actors = { husky: choices, ...BellPartners.cast };
    const pickActor = shuffledPicker(Object.keys(actors), rand);
    const pools = {};
    for (const [actor, motions] of Object.entries(actors)) {
      pools[actor] = shuffledPicker(motions.map((motion, index) => ({
        ...motion, actor, index: motion.index ?? index,
      })), rand);
    }
    return () => pools[pickActor()]();
  }
  const dogParts = ["body", "arm", "heads", "toss"];
  const artKeys = actor => actor === "husky"
    ? dogParts.map(key => "husky/" + key) : ["bell/" + actor];
  let pics, staged;
  const ready = () => pics && Object.values(pics).every(image => image.naturalWidth);
  function prepare(style) {
    staged = style;
    pics = { back: picture("husky/back") };
    if (style.actor === "husky") {
      for (const key of dogParts) pics[key] = picture("husky/" + key);
    } else pics.sheet = picture("bell/" + style.actor);
  }
  function scene(style) {
    return backArt("husky/back") +
      `<canvas class="bellActor" data-actor="${style.actor}" width="540" height="960" aria-hidden="true"></canvas>`;
  }

  // 在柜台上单击和横向拖铃共用这一帧。
  function drag(amount) {
    const canvas = $("#view.inn .bellActor");
    if (!canvas || !ready()) return;
    const ctx = canvas.getContext("2d");
    if (ctx) render(ctx, staged.actor === "husky" ? { ...staged, index: 0 } : staged, 0, amount);
  }
  function rest() {
    prepare(nextBellMotion);
    drag(0);
  }

  function play(style, speed, current, reveal) {
    style = { ...style, curtain: nextTransition("portal") };
    prepare(style);
    view.innerHTML = scene(style);
    const canvas = $(".bellActor");
    const ctx = canvas?.getContext("2d");
    if (!ctx) return reveal();
    canvas.setAttribute("data-motion", style.title);
    let time = 0, last = 0, strike = 0, opened = false;
    function frame(now) {
      if (!current() || !canvas.isConnected) return;
      if (reduce()) return opened ? canvas.remove() : reveal();
      if (document.hidden) {
        last = 0;
        raf = requestAnimationFrame(frame);
        return;
      }
      if (last) time += Math.min(now - last, 70) / (1000 * speed);
      last = now;
      while (strike < style.hits.length && time >= style.hits[strike]) {
        Mixer.bellTone(style.freq[strike], strike === 1 ? .8 : 1);
        strike++;
      }
      // 将九窗放到画布下方，用透明区域逐步揭开本次真实的召唤结果。
      if (!opened && time >= style.go) {
        opened = true;
        reveal(canvas);
      }
      if (time >= style.go + 1.45) return canvas.remove();
      render(ctx, style, time);
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
  }

  // 以下绘制坐标以 540 × 960 的竖屏为基准。
  const W = 540,
    H = 960,
    TAU = Math.PI * 2,
    PI = Math.PI;
  const {
    sin,
    cos,
    exp,
    abs,
    atan2,
    hypot
  } = Math;
  const sat = x => Math.max(0, Math.min(1, x)),
    smooth = x => sat(x) ** 2 * (3 - 2 * sat(x)),
    span = (t, a, b) => smooth((t - a) / (b - a));
  const mix = (a, b, p) => a + (b - a) * p;
  const bump = (t, center, r) => Math.exp(-(((t - center) / r) ** 2));

  function keys(t, pts) {
    for (let i = 1; i < pts.length; i++) {
      let [a, v] = pts[i - 1],
        [b, u] = pts[i];
      if (t <= b) return mix(v, u, span(t, a, b));
    }
    return pts.at(-1)[1];
  }
  const rand = k => {
    const v = Math.sin(k * 12.153 + 17.6) * 8725.302;
    return v - Math.floor(v);
  };
  let c;

  function sprite(key, crop, x, y, w, h) {
    c.drawImage(pics[key], ...crop, x, y, w, h);
  }

  function disk(x, y, r, f) {
    c.fillStyle = f;
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fill();
  }

  function glow(x, y, r, color, amount = 1) {
    if (r <= 0 || amount <= 0) return;
    c.save();
    c.globalAlpha *= sat(amount);
    const grad = c.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, color);
    grad.addColorStop(1, color.slice(0, 7) + '00');
    c.fillStyle = grad;
    c.fillRect(x - r, y - r, 2 * r, 2 * r);
    c.restore();
  }

  function star(x, y, r, theta, f) {
    c.save();
    c.translate(x, y);
    c.rotate(theta);
    c.fillStyle = f;
    c.beginPath();
    c.moveTo(0, -r);
    for (let a = 0; a < 4; a++) {
      c.quadraticCurveTo(r * .09, -r * .09, r, 0);
      c.rotate(PI / 2);
    }
    c.fill();
    c.restore();
  }

  function paw(x, y, r, a, paint) {
    c.save();
    c.translate(x, y);
    c.rotate(a);
    c.scale(r, r);
    c.beginPath();
    c.moveTo(-.62, .5);
    c.bezierCurveTo(-.61, .22, -.24, -.16, 0, -.16);
    c.bezierCurveTo(.24, -.16, .61, .22, .62, .5);
    c.bezierCurveTo(.58, .96, .23, .63, 0, .63);
    c.bezierCurveTo(-.23, .63, -.58, .96, -.62, .5);
    for (let j = 0; j < 4; j++) {
      const x = (j - 1.5) * .46;
      c.moveTo(x + .18, abs(x) < .4 ? -.59 : -.27);
      c.ellipse(x, abs(x) < .4 ? -.59 : -.27, .187, .26, x * .78, 0, TAU);
    }
    c.restore();
    if (paint) {
      c.fillStyle = paint;
      c.fill();
    }
  }

  function point(x, y, ang, len) {
    return [x - sin(ang) * len, y + cos(ang) * len];
  }
  // 算出每个关节的位置。抛铃时手爪、铃身沿各自的轨迹运动。

  function pose(i, t) {
    const hits = choices[i].hits;
    const w = hits.reduce((s, v, j) => s + (j === 1 ? -1 : 1) * bump(t, v, .107), 0);
    const sway = keys(t, [[0, 0], [hits[0] - .16, -.48], [hits[0], 1], [hits[1], -1], [hits[2], 1], [hits[2] + .27, -.26], [hits[2] + .5, 0]]);
    let move = sway,
      tilt = .048 * sin(4 * t),
      bounce = 0,
      dx = 0,
      lean = 0;
    let expression = t < .15 ? 0 : 1,
      scale = 1,
      arm = 0,
      armLift = 0,
      throwing = false,
      flight = 0,
      below = 0;
    let turn = -.18 - .32 * sway;
    const pulse = hits.reduce((s, v) => s + bump(t, v + .035, .087), 0);
    if (i === 0) {
      tilt += -.17 * sway;
      lean = -.038 * sway;
      dx = -7 * sway;
      bounce = -5 * pulse;
      if (t > .58 && t < .71) expression = 2;
      if (t > 1.12) expression = 3;
    } else if (i === 1) {
      below = 1 - span(t, .04, .44);
      bounce = hits.reduce((s, h, j) => {
        const u = sat((t - h + .18) / .36);
        return s - 4 * u * (1 - u) * (29 + j * 13) + 13 * bump(t, h - .2, .05);
      }, 0);
      bounce += 46;
      tilt += .13 * move;
      dx = 10 * move;
      lean = .033 * move;
      if (t < .35) expression = 4;else if (pulse > .55) expression = 5;else if (bounce > 0) expression = 2;
      armLift = 8 - 18 * pulse;
    } else if (i === 2) {
      const push = span(t, .96, 1.44);
      move = keys(t, [[0, 0], [.14, -.28], [.32, 1], [.55, -1], [.84, .1], [1.07, -.65], [1.33, 1], [1.53, 0]]);
      tilt += .19 * span(t, .55, .82) - .35 * push;
      turn = -.15 - .34 * move + .26 * push;
      if (t > .62 && t < 1.15) expression = 3;
      if (t >= 1.15) expression = 2;
      arm = -79 * push;
      scale = 1 + .96 * push;
      armLift = 52 * push;
      dx = -16 * push;
      lean = .053 * move;
    } else if (i === 3) {
      let q = (t - .44) * PI / .49,
        f = span(t, .03, .29);
      move = cos(q) * f;
      turn = -.19 - .49 * move;
      arm = -13 - 12 * sin(q) * f;
      armLift = 60 * sin(q) * f + 14 * cos(q) * f;
      tilt = .12 * sin(q) - .11 * move;
      lean = .055 * sin(q);
      dx = -9 + 7 * sin(q);
      expression = t < .35 ? 0 : t < .83 ? 4 : t < 1.2 ? 2 : 1;
    } else {
      let q = sat((t - .8) / .86);
      throwing = q > 0 && q < 1;
      flight = q;
      move = keys(t, [[0, 0], [.12, -.32], [.30, 1], [.57, -1], [.76, -.21], [.88, 0], [1.47, 0], [1.66, 1], [1.89, -.2]]);
      turn = -.18 - .29 * move;
      armLift = 64 * bump(t, .67, .09) - 31 * bump(t, .84, .065) + 82 * sin(q * PI) + 52 * bump(t, 1.73, .075);
      arm = 28 * sin(q * PI) - 12;
      tilt = -.17 * sin(q * PI) + .09 * move;
      bounce = 15 * bump(t, .66, .1) - 16 * bump(t, .87, .07) + 9 * bump(t, 1.7, .1);
      expression = throwing ? 4 : t > 1.66 ? 2 : t < .24 ? 0 : 1;
    }
    let baseX = 109 + dx,
      baseY = 652 + bounce + below * 328;
    let sx = baseX + 153 * cos(lean) + 153 * sin(lean),
      sy = baseY - 153 * cos(lean) + 153 * sin(lean);
    let x = 376 - 31 * move + dx * .68 + arm,
      y = 213 - 6 * move + bounce + below * 328 + armLift;
    let bx = x,
      by = y;
    if (throwing) {
      let u = flight;
      const rotation = TAU * u;
      const a = -.13 + rotation - .34 * u;
      scale = 1 - .235 * sin(PI * u);
      bx = mix(384, 374, u) + sin(a) * 91 * scale;
      by = mix(291, 314, u) - 4 * u * (1 - u) * 141 - cos(a) * 91 * scale;
      turn = a;
    }
    let clink = -.81 * w - .18 * sin(t * 14) * exp(-2 * (t % 1));
    return {
      x,
      y,
      sx,
      sy,
      baseX,
      baseY,
      tilt,
      lean,
      turn,
      scale,
      expression,
      bx,
      by,
      throwing,
      clink,
      below
    };
  }

  function drawPuppy(p) {
    const {
      x,
      y,
      sx,
      sy,
      baseX,
      baseY,
      lean,
      tilt,
      expression,
      throwing,
      bx,
      by,
      turn,
      scale
    } = p;
    const s = .298;
    c.save();
    c.beginPath();
    c.rect(0, 0, W, 658);
    c.clip();
    c.save();
    c.translate(270, 646);
    c.scale(1, .07);
    glow(-70, 0, 198, '#54200a', .65);
    c.restore();
    // 根据肩膀和手腕坐标确定袖子的角度与长度。
    const a = atan2(x - sx, sy - y) - .161,
      armScale = hypot(x - sx, y - sy) / 663;
    c.save();
    c.translate(sx, sy);
    c.rotate(a);
    sprite('arm', [25, 83, 438, 888], -170 * armScale, -742 * armScale, 438 * armScale, 888 * armScale);
    c.restore();
    c.save();
    c.translate(baseX, baseY);
    c.rotate(lean);
    c.scale(s, s);
    c.drawImage(pics.body, -388, -1124);
    c.restore();
    // 头部以颈部为轴，六个表情各占一格。
    c.save();
    c.translate(baseX + 53 + 203 * sin(lean), baseY - 228 + 53 * sin(lean));
    c.rotate(tilt + lean);
    const cols = [4, 516, 1027],
      top = expression < 3 ? 0 : 512;
    const ww = expression === 5 ? 340 : 337;
    sprite('heads', [cols[expression % 3], top, 508, 504], -ww * .5, -313, ww, ww * 504 / 508);
    c.restore();
    c.restore();
    c.save();
    if (p.below > 0) {
      c.beginPath();
      c.rect(0, 0, W, 658);
      c.clip();
    }
    if (throwing) {
      c.save();
      c.translate(x, y);
      c.rotate(.28);
      sprite('toss', [50, 35, 802, 810], -60, -68, 120, 121);
      c.restore();
    }
    c.save();
    c.translate(bx, by);
    c.rotate(turn);
    c.scale(scale, scale);
    if (throwing) sprite('toss', [1120, 32, 420, 821], -38, -76, 76, 149);else sprite('arm', [517, 168, 383, 565], -53.5, -80.4, 107.2, 158.2);
    sprite('arm', [924, 245, 579, 635], -94, 41, 190, 208.4);
    c.restore();
    c.restore();
  }

  function drawClapper({ bx, by, turn, scale, clink, below }) {
    c.save();
    if (below > 0) {
      c.beginPath();
      c.rect(0, 0, W, 658);
      c.clip();
    }
    c.translate(bx, by);
    c.rotate(turn);
    c.scale(scale, scale);
    c.translate(0, 221);
    c.rotate(clink);
    c.fillStyle = '#673008';
    c.fillRect(-4, -3, 8, 31);
    c.fillStyle = '#ffc035';
    c.fillRect(-2, -3, 3, 31);
    const grad = c.createRadialGradient(-5, 24, 1, 0, 32, 17);
    ['#fffde2', '#ffdb61', '#e99205', '#883807', '#ffcf5a'].forEach((f, j) => grad.addColorStop([0, .25, .58, .9, 1][j], f));
    disk(0, 31, 16, grad);
    disk(-5, 24, 3, '#fff9d7');
    c.restore();
  }

  // 伙伴各自的铃花，随三次撞铃散开。
  function charm(actor, x, y, size, angle) {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.scale(size, size);
    c.strokeStyle = "#fffbcf";
    c.lineWidth = .10;
    c.fillStyle = "#ffe365";
    c.beginPath();
    if (actor === "cat") {
      c.arc(0, 0, 1, .34 * PI, 1.66 * PI);
      c.bezierCurveTo(-.66, -.74, -.66, .74, cos(.34 * PI), sin(.34 * PI));
    } else if (actor === "fox") {
      for (let j = 0; j < 10; j++) {
        const a = j * PI / 5, r = j % 2 ? .48 : 1;
        c.lineTo(r * sin(a), -r * cos(a));
      }
    } else if (actor === "panda") {
      c.fillStyle = "#a6e454";
      c.moveTo(-1, .65);
      c.quadraticCurveTo(-.66, -.42, 1.14, -.79);
      c.quadraticCurveTo(.80, .47, -1, .65);
      c.moveTo(-1, .65);
      c.lineTo(.6, -.43);
    } else if (actor === "rabbit") {
      c.fillStyle = "#ffda52";
      for (let j = 0; j < 4; j++) {
        c.moveTo(0, 0);
        c.bezierCurveTo(-1.18, -1.35, 1.18, -1.35, 0, 0);
        c.rotate(PI / 2);
      }
    } else if (actor === "monkey") {
      c.fillStyle = "#ff866e";
      c.moveTo(0, .91);
      c.bezierCurveTo(-1.21, .62, -1.04, -.92, 0, -.5);
      c.bezierCurveTo(1.03, -.92, 1.24, .55, 0, .91);
      c.fill();
      c.stroke();
      c.fillStyle = "#b3de4b";
      c.beginPath();
      c.ellipse(-.25, -.77, .51, .23, .47, 0, TAU);
    } else if (actor === "wolf") {
      c.fillStyle = "#ff982e";
      for (let j = -1; j <= 1; j++) {
        const x = j * .48, h = 1 - .25 * abs(j);
        c.moveTo(x - .55, h);
        c.quadraticCurveTo(x + .15, 0, x + .55, -h);
        c.quadraticCurveTo(x + .58, 0, x - .55, h);
      }
    } else {
      c.fillStyle = "#91c3ff";
      for (let j = 0; j < 5; j++) {
        c.moveTo(0, 0);
        c.bezierCurveTo(-.95, -1.24, .95, -1.24, 0, 0);
        c.rotate(TAU / 5);
      }
    }
    c.closePath();
    c.fill();
    c.stroke();
    if (actor === "capybara") disk(0, 0, .28, "#ffdc50");
    if (actor === "rabbit") disk(0, 0, .23, "#fffbe4");
    c.restore();
  }

  // 重击的波纹留在落点，连拳的光线向画面边缘放射。
  function wolfImpact(style, hit, u) {
    const q = BellPartners.pose(style, hit);
    const [x, y] = point(q.bx, q.by, q.turn, 227 * q.scale);
    c.save();
    c.translate(x, style.index === 0 ? 642 : y - 82);
    c.shadowBlur = 9;
    c.shadowColor = "#ff5a16";
    c.strokeStyle = "#fff5a5";
    if (style.index === 0) {
      for (let j = 0; j < 2; j++) {
        const radius = (50 + 270 * u) * (1 - .32 * j);
        c.lineWidth = 5 - j * 3;
        c.beginPath();
        c.ellipse(0, 0, radius, radius * .17, 0, 0, TAU);
        c.stroke();
      }
    } else {
      c.fillStyle = "#fff5a5";
      for (let j = 0; j < 14; j++) {
        c.rotate(TAU / 14);
        if (j >= 6 && j <= 8) continue; // 为狼的眼睛和口鼻留白。
        const r = 128 + u * 195 + 52 * rand(j);
        const tip = r + 116 * (1 - u);
        c.beginPath();
        c.moveTo(r, 0);
        c.lineTo(tip, 4);
        c.lineTo(tip, -4);
        c.fill();
      }
    }
    c.restore();
  }

  const charmLight = {
    panda: "#a5ff78", rabbit: "#ffbf77", monkey: "#ff9168", fox: "#ce81ff", wolf: "#ff7226",
  };
  // 风里飘过竹叶，飞星随满弓放出，桃子落在最后一响的铃口。
  function partnerFlourish({ actor, index, hits }, t) {
    if (actor === "panda" && index === 3) {
      for (let j = 0; j < 15; j++) {
        const u = (t - j * .077) / 1.15;
        if (u <= 0 || u >= 1) continue;
        const x = 590 - 655 * u;
        const y = 108 + 493 * rand(j + 18) + 64 * sin(5 * u + j);
        c.globalAlpha = sin(PI * u) * (y > 200 && y < 420 && x < 310 ? .24 : .91);
        charm(actor, x, y, 10 + 9 * rand(j), u * 5 + j);
      }
    }
    if (actor === "rabbit" && index === 2) {
      const u = (t - hits[2] + .075) / .46;
      if (u <= 0 || u >= 1) return;
      c.globalAlpha = sin(PI * u);
      for (let j = -2; j <= 2; j++) {
        const x = 370 + j * (35 + u * 145), y = 560 + 374 * u - 36 * j * j;
        c.strokeStyle = "#fff8b7";
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(x - j * 28, y - 74);
        c.lineTo(x, y);
        c.stroke();
        glow(x, y, 40, "#ffae48");
        star(x, y, 19, u * PI, "#fffde1");
      }
    }
    if (actor === "monkey" && index === 4) {
      const u = (t - hits[1]) / (hits[2] - hits[1]);
      if (u < 0 || u >= 1) return;
      const x = 495 - 68 * u, y = 110 + 497 * u * u;
      c.globalAlpha = Math.min(1, u * 6, (1 - u) * 8);
      glow(x, y, 58, "#ffb447");
      charm(actor, x, y, 27, u * TAU);
    }
  }

  function bellSparkles(style, t, p) {
    const { actor, index: i } = style;
    c.save();
    const [x, y] = point(p.bx, p.by, p.turn, 227 * p.scale);
    if (p.below > .08) {
      c.restore();
      return;
    }
    const wolfTrail = actor === "wolf" && (i === 4 || (i === 2 && t > style.hits[1]));
    if ((i === 3 || p.throwing || (actor === "cat" && i === 0) || wolfTrail) && t > 0) {
      c.save();
      c.lineCap = "round";
      let previous;
      for (let j = 16; j >= 0; j--) {
        let at = t - j * .019;
        if (at < 0 || p.throwing && at < .8) continue;
        const q = actor === "husky" ? pose(i, at) : BellPartners.pose(style, at),
          [xx, yy] = point(q.bx, q.by, q.turn, q.scale * 211);
        const a = 1 - j / 17;
        c.globalAlpha = a;
        glow(xx, yy, 28, actor === "cat" ? "#63ffe6" : wolfTrail ? "#ff8b2b" : "#ffe96d", .8);
        if (j % 3 === 0) star(xx, yy, 10 * a + 2, t * 3 + j, '#fff9ba');
        if (previous) {
          c.lineWidth = 4 * a;
          c.strokeStyle = "#ffffdb";
          c.beginPath();
          c.moveTo(xx, yy);
          c.lineTo(...previous);
          c.stroke();
        }
        previous = [xx, yy];
      }
      c.restore();
    }
    for (const [n, hit] of style.hits.entries()) {
      const u = (t - hit + .038) / .39;
      if (u < 0 || u >= 1) continue;
      c.save();
      c.globalAlpha = (1 - u) ** .83;
      c.lineCap = 'round';
      if (actor === "wolf" && i <= 1) wolfImpact(style, hit, u);
      glow(x, y, 115, '#ffd844', actor === "husky" ? .78 : .54);
      c.save();
      c.translate(x, y);
      c.rotate(p.turn);
      for (let r of [0, 1]) {
        c.strokeStyle = r ? "#fffbd4" : "#ffdf46";
        c.lineWidth = r ? 4 : 7;
        c.shadowBlur = 7;
        c.shadowColor = '#ffae29';
        c.beginPath();
        c.ellipse(0, -6, 83 * p.scale + r * 16 + u * 50, 24 + u * 33 + r * 14, .03, .17 * PI + .18 * u, .86 * PI - .12 * u);
        c.stroke();
      }
      c.restore();
      for (let j = 0; j < 10; j++) {
        let a = TAU * rand(j + 21 * n),
          d = 39 + u * (75 + 35 * rand(j + 12));
        let xx = x + cos(a) * d,
          yy = y + sin(a) * d * .82;
        if (actor !== "husky" && j % 4 === 0) {
          glow(xx, yy, 34, charmLight[actor] || "#76fff0", .86);
          charm(actor, xx, yy, 12 + 9 * u, .5 * sin(a + t * 3));
        } else {
          glow(xx, yy, 17, '#ffe53a', .8);
          star(xx, yy, 4 + rand(27 + j) * 11, a + t * 2, '#fffdcc');
        }
      }
      c.restore();
    }
    if (actor === "panda" || actor === "rabbit" || actor === "monkey") {
      partnerFlourish(style, t);
      c.globalAlpha = 1;
    }
    if (actor === "capybara" && i === 4) {
      for (let j = 0; j < 18; j++) {
        const age = (t - j * .074) / 1.18;
        if (age <= 0 || age >= 1) continue;
        const xx = 25 + 480 * rand(47 + j) + 20 * sin(age * 7 + j);
        const yy = 666 - age * (275 + 230 * rand(29 + j));
        const r = 9 + 24 * rand(71 + j);
        c.save();
        c.globalAlpha = sin(PI * age);
        disk(xx, yy, r, "#a0edff29");
        c.strokeStyle = "#d1faff";
        c.lineWidth = 1.6;
        c.stroke();
        disk(xx - r * .4, yy - r * .55, r * .16, "#ffffff");
        c.restore();
      }
    }
    if (actor === "fox" && i === 3 && t >= .28) {
      const u = span(t, .28, 1.51);
      c.save();
      c.translate(282, 550);
      c.scale(1, .52);
      c.globalAlpha = .85 * span(t, .28, .52);
      c.rotate(-.28 + .42 * u);
      c.lineWidth = 4;
      c.strokeStyle = "#fff2a3";
      c.shadowBlur = 10;
      c.shadowColor = "#eb8bff";
      c.beginPath();
      c.arc(0, 0, 181, -PI / 2, TAU * u - PI / 2);
      c.stroke();
      c.beginPath();
      const vertex = j => [171 * sin(TAU * j * .4), -171 * cos(TAU * j * .4)];
      for (let j = 0; j < 5; j++) {
        const v = sat(5 * u - j);
        if (!v) break;
        const [ax, ay] = vertex(j), [bx, by] = vertex(j + 1);
        c.moveTo(ax, ay);
        c.lineTo(mix(ax, bx, v), mix(ay, by, v));
      }
      c.stroke();
      c.restore();
    }
    if (i === 1 && (actor === "husky" || actor === "cat" || actor === "rabbit")) {
      for (let j = 0; j < 4; j++) {
        const age = t - .4 - j * .25;
        if (age < 0 || age > 1.5) continue;
        const a = span(age, 0, .16) * span(1.55 - age, 0, .4);
        const xx = 450 - 78 * j,
          yy = 572 + 42 * j + sin(j * 3) * 28;
        c.save();
        c.globalAlpha = a;
        glow(xx, yy, 53, '#ffb93b');
        paw(xx, yy, 31 * (.75 + .35 * a), j % 2 ? .06 : -.69, '#ffed8a');
        c.strokeStyle = '#fffde3';
        c.lineWidth = 2.4;
        c.stroke();
        c.restore();
      }
    }
    if (i === 2 && actor === "husky" && t > .65 && t < 1.16) {
      const q = (t - .65) / .51;
      glow(116, 284, 53, '#fff878', sin(PI * q));
      star(113, 284, 24 * sin(PI * q), .4 + q * 3, '#fff8c9');
    }
    c.restore();
  }
  // 圆形声波、爪印、菱光、五角星和自上而下的彩带。

  function portal(i, u, curtain) {
    const q = smooth(u);
    c.beginPath();
    // 给每位摇铃伙伴另配花瓣和斜拉帷幕，只替换揭晓轮廓，保留各自的开窗次序。
    if (curtain === 1) {
      for (let n = 0; n < 88; n++) {
        const theta = n * TAU / 88;
        const r = q * (715 + 110 * cos((5 + i) * theta));
        c.lineTo(270 + r * cos(theta + q), 480 + r * sin(theta + q));
      }
      c.closePath();
      return;
    }
    if (curtain === 2) {
      const slope = (i % 2 ? -1 : 1) * (85 + i * 17);
      const width = q * 444;
      c.moveTo(270 + slope - width, -4);
      c.lineTo(270 + slope + width, -4);
      c.lineTo(270 - slope + width, 964);
      c.lineTo(270 - slope - width, 964);
      c.closePath();
      return;
    }
    if (i === 0) {
      c.arc(407, 397, 770 * q, 0, TAU);
    }
    if (i === 1) paw(265, 593, 1940 * q, -.2);
    if (i === 2) {
      let r = q * 952;
      c.moveTo(325, 370 - r);
      c.lineTo(325 + r, 370);
      c.lineTo(325, 370 + r);
      c.lineTo(325 - r, 370);
      c.closePath();
    }
    if (i === 3) {
      const r = 1250 * q;
      c.save();
      c.translate(270, 445);
      c.rotate(q * PI / 2);
      for (let n = 0; n < 10; n++) {
        const a = n * PI / 5 - PI / 2;
        const d = n % 2 === 0 ? r : .53 * r;
        c.lineTo(d * cos(a), d * sin(a));
      }
      c.closePath();
      c.restore();
    }
    if (i === 4) {
      let y = -176 + q * 1310;
      c.moveTo(-15, -230);
      c.lineTo(558, -230);
      c.lineTo(558, y);
      c.quadraticCurveTo(340, y + 176, 150, y + 16);
      c.quadraticCurveTo(72, y - 45, -15, y + 25);
      c.closePath();
    }
  }

  function render(ctx, sel, t, drag = 0) {
    c = ctx;
    const i = sel.index, dog = sel.actor === "husky";
    const u = sat((t - sel.go) / sel.span);
    c.clearRect(0, 0, c.canvas.width, c.canvas.height);
    if (u < 1) {
      c.drawImage(pics.back, 0, 0, W, H);
      if (i === 3 && t > 0) {
        c.fillStyle = 'rgba(25,21,85,' + (.62 * span(t, 0, .55)) + ')';
        c.fillRect(0, 0, W, H);
        if (sel.actor === "wolf") {
          c.save();
          c.globalAlpha = span(t, .24, .92);
          c.translate(425, 96 - 24 * span(t, .24, sel.hits[2]));
          glow(0, 0, 120, "#ffdf88", .94);
          disk(0, 0, 48, "#ffedab");
          disk(-4, -4, 43, "#fffbd6");
          disk(13, 21, 9, "#fff1c2");
          disk(25, 9, 5, "#fff1c2");
          star(-34, -31, 13, .1, "#ffffff");
          c.restore();
        }
        for (let j = 1; j < 43; j++) {
          const x = rand(j + 9) * W,
            y = rand(j + 200) * H;
          glow(x, y, 24, '#d5c3ff', .36);
          star(x, y, 2 + 5 * abs(sin(t * 5 + j)), .14 * t, '#fffdda');
        }
      }
      for (let n = 0; n < 20; n++) {
        const x = rand(n + 2) * W + 14 * sin(3 * t + n),
          y = (rand(n + 56) * 1170 - 40 * t + 1170) % 1170;
        glow(x, y, 12, '#ffed93', .84);
        disk(x, y, 1.85, '#fff4bd');
      }
      const p = dog ? pose(i, t) : BellPartners.pose(sel, t, drag);
      if (dog && drag) {
        p.turn -= .52 * drag;
        p.tilt += .09 * drag;
        p.clink += .4 * drag;
      }
      if (dog) drawPuppy(p);
      else BellPartners.draw(c, pics.sheet, sel, t, p);
      drawClapper(p);
      bellSparkles(sel, t, p);
    }
    if (u > 0) {
      if (u < 1) {
        c.save();
        portal(i, u, sel.curtain);
        c.globalCompositeOperation = "destination-out";
        c.fillStyle = "#000";
        c.fill();
        c.restore();
        c.save();
        portal(i, u, sel.curtain);
        // 沿不同伙伴的揭窗轮廓绣一条金边，针脚随铃声向前跑。
        c.lineJoin = "round";
        c.strokeStyle = i === 3 ? "#603f87" : "#995023";
        c.lineWidth = 21;
        c.stroke();
        c.strokeStyle = i === 3 ? "#e0acff" : "#ffc557";
        c.lineWidth = 17;
        c.stroke();
        c.lineWidth = 8;
        c.strokeStyle = "#fff4bb";
        c.stroke();
        c.setLineDash([9, 12]);
        c.lineDashOffset = -u * 112;
        c.lineWidth = 4;
        c.strokeStyle = "#fff";
        c.stroke();
        c.restore();
      }
      c.save();
      for (let j = 0; j < 39; j++) {
        let q = (t - sel.go - rand(j) * .29) / 1.16;
        if (q <= 0 || q >= 1) continue;
        let a = rand(j + 103) * TAU,
          d = rand(j * 4 + 50) * 410 + 165;
        let x = 270 + d * q * cos(a),
          y = 420 + d * q * sin(a) + 219 * q * q - 36;
        if (i === 4) {
          x = rand(j + 201) * 540;
          y = -75 + (rand(j + 42) * 340 + 730) * q;
        }
        c.globalAlpha = sin(PI * q) * .98;
        let r = 5 + rand(j + 3) * 10;
        glow(x, y, r * 1.85, '#ffb717', .8);
        if (i === 1 && j % 3 === 1) paw(x, y, r * 1.6, a, '#fff5a3');else if (i === 4 && j % 2 === 0) {
          c.save();
          c.translate(x, y);
          c.rotate(j + q * 8);
          c.fillStyle = j % 4 ? '#ff4733' : '#ffc330';
          c.fillRect(-5, -10, 10, 20);
          c.restore();
        } else star(x, y, r, q * 4, '#fff9c2');
      }
      c.restore();
    }
  }

  return { scene, rest, drag, picker, play, artKeys };
})();


// ui/summonScenes.js
// 三排窗心取自各自原画。揭窗、伙伴和连线使用相同坐标。
const SummonScenes = (() => {
  const houses = {
    original: { name: "原版房屋",   art: "windows",       rows: [24.2, 49.4, 74.3] },
    grove:    { name: "橡树屋",     art: "summon/grove",  rows: [24.75, 49.75, 74.7] },
    tide:     { name: "珊瑚宫",     art: "summon/tide",   rows: [24.85, 50, 75.45] },
    maple:    { name: "红枫阁",     art: "summon/maple",  rows: [24.75, 50.3, 75.9] },
    frost:    { name: "雪松木屋",   art: "summon/frost",  rows: [24.8, 49.9, 74.9] },
    astral:   { name: "星月观星台", art: "summon/astral", rows: [24.8, 49.8, 74.8] },
  };
  const ids = Object.keys(houses);
  const festival = "summon/maple-gift";
  // 所有召唤等概率独立选房，允许连续相同。预加载只查看下一张，不影响旅程随机数。
  const pick = (random = Math.random) => ids[Math.floor(random() * ids.length)];
  let next = pick();
  function take() {
    const id = next;
    next = pick();
    return id;
  }
  function upcoming(kind) {
    const art = houses[next].art;
    return kind === "boss" ? [festival, art] : [art];
  }
  // 旧存档没有房屋标记，继续显示原版九窗。
  const idOf = r => Object.hasOwn(houses, r.house) ? r.house : "original";
  const wall = r => houses[idOf(r)].art;
  const rows = r => houses[idOf(r)].rows;

  function room(r, contents) {
    return `<div class="summonHouse" data-house="${idOf(r)}" style="--facade:url(${artUrl(wall(r))})">${contents}</div>`;
  }

  function intro() {
    const motes = seq(20).map(i =>
      `<i style="--x:${(i * 47 + 3) % 100}%;--y:${(i * 31 + 8) % 96}%;--phase:-${(i * 131) % 1950}ms;--size:${1 + (i % 5) * .6}cqw"></i>`
    ).join("");
    return `<div class="specialIntro" data-intro="fox">
      <div class="giftPainting" style="background-image:url(${artUrl(festival)})"></div>
      <div class="giftAura" aria-hidden="true"></div>
      <div class="giftMotes" aria-hidden="true">${motes}</div>
      <div class="giftRibbon">
        <span>首领赠礼 · 狐灯夜祭</span>
        <strong>特殊召唤</strong>
        <small>额外一次 · 五格传奇，六格起梦幻</small>
      </div>
    </div>`;
  }
  return { houses, pick, take, upcoming, wall, rows, room, intro };
})();


// ui/bell.js
// 处理旅店摇铃召唤、结果存档和九扇窗的揭晓动画。
const pickBellMotion = BellStage.picker();
// 预取和待机使用同一位伙伴；只有真正播放时才推进动作池。
let nextBellMotion = pickBellMotion();
// 使用待机画面的伙伴和当前可用次数。重绘界面不重抽伙伴，也不推进旅程随机数。
const bellGreetings = {
  husky: {
    name: "哈士奇",
    first: "汪！三位新伙伴，跟我来！",
    normal: "听！我的尾巴也在打拍子！",
    boss: "首领的礼物！我闻到啦！",
    free: "汪！这次可以免费摇！",
    lucky: "再摇一次，这回一定有人来！",
    done: "伙伴们在营地等你啦！",
  },
  cat: {
    name: "橘猫",
    first: "喵，给三位新朋友留好座啦。",
    normal: "嘘，窗后有小爪子在动呢。",
    boss: "首领的礼物！盒子能给我吗？",
    free: "再免费摇一次？喵，我来！",
    lucky: "这次一定连线，拉爪为定！",
    done: "喵，我去背包里打个盹。",
  },
  panda: {
    name: "熊猫",
    first: "三位新客，三杯竹叶茶。",
    normal: "不着急，喝口热茶再摇铃。",
    boss: "狐灯亮了，该上好茶了。",
    free: "茶能续，铃也能再摇一回。",
    lucky: "留的这张椅子，准有人坐。",
    done: "笋包趁热吃，一路平安。",
  },
  rabbit: {
    name: "兔子",
    first: "叮咚！三封入队信到啦！",
    normal: "耳朵竖好，听听哪扇窗先响！",
    boss: "首领的急件，跟着狐灯来啦！",
    free: "等等，信里说还能免费摇！",
    lucky: "挂号信一封，保证送到！",
    done: "我先蹦回营地报个信！",
  },
  monkey: {
    name: "猴子",
    first: "树梢挤一挤，还能坐三位！",
    normal: "你摇铃，我用尾巴打拍子！",
    boss: "嘿，首领的礼物我可没偷看！",
    free: "再来一回！这把算我请！",
    lucky: "拿桃子担保，这回准能连上！",
    done: "收工啦！我先荡回营地！",
  },
  fox: {
    name: "魔法狐",
    first: "三颗星，带来三位旅伴。",
    normal: "念出愿望，让铃声替你传话。",
    boss: "首领的赠礼，藏在星光里。",
    free: "帽子里还藏着一次免费召唤！",
    lucky: "这一次，星星一定会连成线。",
    done: "星光收好，下一站见！",
  },
  wolf: {
    name: "赤狼",
    first: "三位新兵，列队出发！",
    normal: "站稳了！听我一声铃响！",
    boss: "赢来的赠礼，收下吧！",
    free: "还有一回！再练一招！",
    lucky: "这回必定连线，看我的！",
    done: "系紧护腕，整队出发！",
  },
  capybara: {
    name: "卡皮巴拉",
    first: "三位新朋友，先分个橘子吧。",
    normal: "慢慢摇，别惊动头顶的橘子。",
    boss: "首领送的呀？泡完温泉再拆。",
    free: "睡醒一看，还能免费摇一次。",
    lucky: "放心摇吧，这次一定连得上。",
    done: "橘子带上了，慢慢走吧。",
  },
};

/** 生成旅店召唤界面。参数：无。返回：HTML 字符串。 */
function inn() {
  const r = nextRoll(g);
  const state = r || (g.lucky ? "lucky" : "done");
  const speaker = bellGreetings[nextBellMotion.actor];
  const title = {
    first: "初次集结 · 三位伙伴",
    boss: "特殊召唤 · 额外一次",
    normal: "普通召唤 · 余 " + g.left + " 次",
    free: "普通召唤 · 免费一次",
  }[r] || "本轮召唤结束";
  const primary = r
    ? btn("摇铃召唤", () => ring(), "bellAction")
    : g.lucky
      ? rewardBtn("lucky", "保底召唤", "bellAction")
      : btn("前往整备", afterSummons, "bellAction");
  const history = g.board
    ? btn(innTile("journal") + "<span>上次结果</span>", () => explain(g.board), "bellHistory")
    : btn(svg("home") + "<span>回到旅店</span>", hub, "bellHome");

  return (
    BellStage.scene(nextBellMotion) +
    btn(svg("back"), previousPage, "goBack", "返回") +
    (r ? positioned("", () => ring(), "摇铃", 73, 35, 48, 42, "", 'id="bell"') : "") +
    '<div class="bellTools">' +
      btn('<i aria-hidden="true"></i><span>召唤概率</span>', () => odds(r === "boss"), "bellOdds") +
      history +
    '</div>' +
    `<section class="bellChat">
      <div class="bellName">${pawPrint}${speaker.name}</div>
      <div class="bellWords"><h3>${title}</h3><p>${speaker[state]}</p></div>
      <i class="bellTracks" aria-hidden="true">${pawPrint}${pawPrint}</i>
      ${primary}
    </section>`
  );
}
const rewardCues = ["reward", "rare", "epic", "legend", "dream"];
/** 查找本轮最高品质。参数：r（召唤记录）。返回：最高品质，无伙伴为-1。 */
const bestQuality = (r) => Math.max(-1, ...r.got.map(/* 读取伙伴品质。参数：p。返回：品质下标。 */ (p) => p.q));
/** 生成星尘装饰。参数：n（粒子数）。返回：HTML 字符串。 */
function stardust(n) {
  return (
    '<div class="starField" aria-hidden="true">' +
    seq(n)
      .map(
        /* 生成星尘标记。参数：i。返回：HTML 字符串。 */
        (i) =>
          `<i style="left:${4 + ((i * 37) % 92)}%;top:${6 + ((i * 29) % 83)}%;--size:${1.5 + (i % 4) * 0.73}cqw;animation-delay:${-i * 0.173}s"></i>`,
      )
      .join("") +
    "</div>"
  );
}
/** 展示召唤奖励插画。参数：r（召唤记录）。返回：HTML 字符串。 */
function rewardArt(r) {
  const q = bestQuality(r);
  if (q < 0) return "";
  const count = [0, 7, 13, 21, 30][q];
  const rays = q >= 2 ? '<div class="giftRays"></div>' : "";
  const crown =
    q >= 3
      ? '<svg class="crest" viewBox="0 0 96 48" aria-hidden="true"><path d="M8 10L30 24 48 3 66 24 88 10 79 38H17Z M17 44H79" fill="#ffda5d" stroke="#fff4c0" stroke-width="4" stroke-linejoin="round"/><path fill="#d76421" d="M48 14l7 10-7 10-7-10Z"/></svg>'
      : "";
  const halo = q > 0 ? '<i class="halo"></i>' : "";
  const confetti =
    q === 4
      ? '<div class="confetti">' +
        seq(18)
          .map(
            /* 生成奖励装饰。参数：i。返回：HTML 字符串。 */
            (i) =>
              `<i style="left:${(i * 37) % 99}%;animation-delay:${-i * 0.32}s;--h:${(i * 41) % 360}"></i>`,
          )
          .join("") +
        "</div>"
      : "";
  return `<div class="ceremony rank${q}">${rays}${halo}${stardust(count)}${confetti}<div class="rarityTitle">${crown}${r.jackpot ? "九窗同心 · 八位梦幻" : Q[q] + "伙伴"}</div></div>`;
}
/** 列出本轮伙伴名称。参数：r（召唤记录）。返回：HTML 字符串。 */
function revealNames(r) {
  if (r.jackpot) return "<div>九窗同心 · 八位梦幻伙伴</div>";
  return r.got
    .map(
      /* 生成伙伴名称。参数：p。返回：HTML字符串。 */
      (p) =>
        `<span class="rarityName">${sn(p)} · ${role(p)} <b class="q${p.q}">${Q[p.q]}</b></span>`,
    )
    .join("");
}

/** 特殊召唤先播狐灯夜祭。入场期间不扣次数，也不生成伙伴。 */
function ring(bonus = false) {
  if (anim || !["inn", "roll"].includes(mode)) return;
  clearTimeout(gate);

  if (g.newStar && nextRoll(g) === "normal" && !bonus) {
    return chooseSpecies(1, /* 应用选中物种。参数：[s]。返回：无。 */ ([s]) => {
      g.newStar = false;
      g.star = s;
      g.undo = null;
      close();
      ring();
    });
  }
  if (bonus || nextRoll(g) !== "boss") return drawSummon(bonus);

  const run = g;
  stopLineShow();
  anim = 1;
  view.inert = false;
  if (clickCue) clickCue.id = "";
  presentMarkup(SummonScenes.intro(), (install, waited) => {
    Transition.scene("vSpecial", "", waited);
    view.className = "sequence";
    install(view);
    gate = setTimeout(afterFestival, reduce() ? 950 : 1610);
  }, "sequence");
  function afterFestival() {
    if (g !== run || !anim || nextRoll(g) !== "boss") return;
    if (document.hidden) {
      gate = setTimeout(afterFestival, 220);
      return;
    }
    drawSummon(false);
  }
}

/** 抽取后先保存房屋和盘面，再摇铃揭窗。中断揭晓不会重抽。 */
function drawSummon(bonus) {
  const old = g.phase;
  g.phase = "inn";
  const r = roll(g, bonus);
  if (!r) {
    g.phase = old;
    return;
  }
  stopLineShow();
  r.house = SummonScenes.take();
  g.phase = "roll";
  g.lucky = !!g.lucky;
  memorize();
  save();
  anim = 1;
  view.inert = false;
  const style = reduce() ? null : nextBellMotion;
  if (style) nextBellMotion = pickBellMotion();
  const speed = style ? 1 : 0.025;
  // 交给三次实际摇铃发声，避免点击声和铃声叠在一起。
  if (style && clickCue) clickCue.id = "";
  const special = r.kind === "boss",
    q = bestQuality(r);
  const cue = q < 0 ? "blank" : rewardCues[q];
  Mixer.preload([cue, "portal"]);
  // 用已经保存的盘面计算实际素材。重试只重放这次演出，不再抽取伙伴或扣次。
  const keys = boardArt(r);
  if (style) keys.push(...bellArt(style.actor));
  const run = g;
  const current = () => g === run && anim && g.board === r;
  /** 摇铃画布在最上层，遮罩下只显示已结算的九扇窗。 */
  function openWindows(canvas) {
    if (!current()) return;
    if (document.hidden) {
      gate = setTimeout(openWindows, 220);
      return;
    }
    // 正常演出由伙伴画布自身揭窗。画布不可用时仍有独立的铃光揭幕。
    Transition.scene("vWink", "", !!canvas);
    view.className = "sequence";
    const beats = windowBeats(speed, Math.random, canvas ? style : null);
    view.innerHTML = windows(r, beats, special ? '<b class="giftTag">特殊召唤</b>' : "");
    if (canvas) view.append(canvas);
    gate = setTimeout(/* 检查旅程并推进揭晓。参数：无。返回：无。 */ () => {
      if (!current()) return;
      if (document.hidden) {
        gate = setTimeout(openWindows, 220);
        return;
      }
      sound("pop");
      gate = setTimeout(/* 检查旅程并结束动画。参数：无。返回：无。 */ () => {
        if (!current()) return;
        paint("roll");
        sound(cue);
      }, beats.end - beats.pop);
    }, beats.pop);
  }
  whenArtwork(keys.map(artUrl), waited => {
    if (!current()) return;
    if (nextRoll(g)) warmArtwork(nextSummonArt());
    // 最后一盘的保底提示等揭窗开始再预取，不抢占本次演出素材。
    else if (g.lucky) warmArtwork([luckyPortrait]);
    if (!style) return openWindows();
    Transition.scene("vIntro", "", waited);
    view.className = "sequence";
    BellStage.play(style, speed, current, openWindows);
  });
}

// Animation randomness never advances the saved board / combat streams.
/** 摇铃时按对应动作的顺序揭窗，其他演出仍可随机揭窗。 */
function windowBeats(speed, rand = Math.random, style = null) {
  const picks = seq(9),
    cells = [];
  let start = style ? style.span * 580 : 55,
    peek = 0,
    end = 0,
    pop = Infinity;
  for (let step = 0; step < 9; step++) {
    const i = style ? style.order[step] : picks.splice(Math.floor(rand() * picks.length), 1)[0];
    const hinge = 220 + rand() * 400;
    peek = Math.max(start + hinge + 25, peek + 75 + rand() * 80);
    // 留出探头、回应和收势的时间，九格仍然交错演出。
    const duration = 820 + rand() * 200;
    cells[i] = [start, hinge, peek, duration].map(
      /* 计算缩放后时长。参数：x。返回：取整后的毫秒数。 */
      (x) => Math.round(x * speed));
    pop = Math.min(pop, cells[i][2]);
    end = Math.max(end, cells[i][2] + cells[i][3]);
    start += 95 + rand() * 84;
  }
  return { cells, end: end + Math.round(25 * speed), pop };
}

// 动作名对应同名样式和点缀图案。抽取仅作用于本轮揭窗，不写入召唤记录。
const greetingMarks = {
  hop: "M12 1Q13 10 21 11Q13 12 12 21Q11 12 3 11Q11 10 12 1M25 15L27 20 32 22 27 24 25 29 23 24 18 22 23 20Z",
  peek: "M5 6Q8 1 11 6L14 19Q13 22 10 19ZM19 15L24 7Q30 5 29 12L21 18Q18 19 19 15",
  hide: "M16 29C-12 10 8 -3 16 9C24 -3 44 10 16 29Z",
  bow: "M4 8Q5 19 16 24M12 5Q14 13 21 16",
  wave: "M5 7Q16 9 17 21M13 2Q26 6 27 17",
};
/** 每盘五种招呼都亮相，同种动物用完自己的五种动作才可重复。 */
function windowGreetings(board, rand = Math.random) {
  const moves = Object.keys(greetingMarks);
  const shown = new Set(), bySpecies = new Map();
  return board.map((s) => {
    if (!bySpecies.get(s)?.size) bySpecies.set(s, new Set(moves));
    const pool = bySpecies.get(s);
    const fresh = [...pool].filter((move) => !shown.has(move));
    const choices = fresh.length ? fresh : [...pool];
    const move = choices[Math.floor(rand() * choices.length)];
    pool.delete(move);
    shown.add(move);
    if (shown.size === moves.length) shown.clear();
    return move;
  });
}

/** 两层共用同一张立绘，按物种沿衣领或握柄裁开，让头部或随身物件单独活动。 */
function greetingArt(s, move) {
  const part = move === "hop" || move === "wave" ? "prop" : "head";
  return (
    `<span class="windowGuest animal${s} ${part} ${move}">` +
    art("p" + s, "auto", SPEC[s], "body") +
    art("p" + s, "auto", "", "joint") +
    `</span><svg class="greetingMark ${move}" viewBox="0 0 32 32" aria-hidden="true"><path d="${greetingMarks[move]}"/></svg>`
  );
}

// 先按获奖物种找对应的实际品质。卡皮巴拉可参与多组，交叉的窗只演一次最高品质。
function lineRanks(r) {
  return r.lines.map(line => {
    if (r.jackpot) return 4;
    const s = line.map(i => r.board[i]).find(s => s !== 7) ?? 7;
    const i = r.awards?.findIndex(a => a.s === s && a.lines > 0) ?? -1;
    // 同物种的竿钓赠礼不占连线。升品道具生效后的品质只记录在 got 上。
    if (i >= 0) return r.got?.[i]?.q ?? r.awards[i].q;
    return r.got?.find(p => p.s === s)?.q ?? 0;
  });
}

// 每次召唤只抽一次动作。同一结果重新绘制时沿用原搭配，不消耗旅程随机数。
const linePlans = new WeakMap();
function linePlan(r) {
  if (linePlans.has(r)) return linePlans.get(r);
  const ranks = lineRanks(r);
  const motions = LineActors.pickMotions(r.board, r.lines);
  const cells = r.board.map(() => null);
  r.lines.forEach((line, j) => {
    const q = ranks[j];
    for (const i of line) {
      if (!cells[i] || q > cells[i].q)
        cells[i] = { q, light: LineLights.selected[q], motion: motions[i], phase: i * .11 };
    }
  });
  const plan = { ranks, cells };
  linePlans.set(r, plan);
  return plan;
}
let linePlayback;
function stopLineShow() {
  linePlayback?.stop();
  linePlayback = null;
}
function mountLineShow() {
  stopLineShow();
  linePlayback = LineShow.mount(view, { still: reduce() });
}

/** 揭窗期间保持原招呼，结算后只在命中窗里播放持续动作。 */
function windows(r, beats, title = "") {
  const portrait = s => art("p" + s, "115%", SPEC[s]);
  const rows = SummonScenes.rows(r);
  if (!beats) return SummonScenes.room(r, title + LineShow.result(r.board, r.lines, linePlan(r), portrait, rows));
  const moves = !reduce() && windowGreetings(r.board);
  const cells = r.board.map((s,i) => {
    const [delay, hinge, peek, rise] = beats.cells[i];
    const animal = moves ? greetingArt(s, moves[i]) : portrait(s);
    return `<div class="window opening" style="${LineShow.position(i, rows)};--delay:${delay}ms;--time:${hinge}ms;--peek:${peek}ms;--rise:${rise}ms">${animal}<i></i><i></i></div>`;
  }).join("");
  return SummonScenes.room(r, title + cells);
}
/** 组装召唤结果页。参数：无。返回：HTML 字符串。 */
function drawResult(onMount) {
  const r = g.board,
    again = nextRoll(g),
    offer = !again && g.lucky;
  const label = {
    first: "初次集结",
    boss: "特殊召唤",
    normal: "普通召唤",
    free: "免费召唤",
    lucky: "保底召唤",
  }[r.kind];
  const next = {
    normal: "下一次召唤 · 余 " + g.left + " 次",
    boss: "首领赠礼 · 特殊召唤",
    free: "免费召唤",
  }[again] || (offer ? "保底召唤" : g.farewell ? "旅途留念" : "前往整备");
  /** 普通、首领赠礼和道具赠摇全部揭晓后，才询问是否领取保底。 */
  function advanceBoard() {
    if (mode !== "roll" || g.board !== r || anim || layer.innerHTML) return;
    if (again) return ring();
    if (offer) return reward("lucky");
    afterSummons();
  }
  // 留出查看结果的时间，也允许轻触提前打开。切页或下次摇铃会清除计时。
  if (offer) onMount(() => { gate = setTimeout(advanceBoard, 1200); });
  const title = r.got.length
    ? rewardArt(r)
    : '<b class="giftTag">' + label + " · 未连线</b>";
  const receipt = r.got.length
    ? r.jackpot
      ? "九窗同心 · 八位梦幻"
      : r.got
          .map(
            /* 生成带品质的名字。参数：p。返回：HTML字符串。 */
            (p) =>
              '<b class="q' +
              p.q +
              '">' +
              esc(p.name) +
              " · " +
              Q[p.q] +
              "</b>",
          )
          .join("　")
    : offer
      ? "还有一次保底召唤机会"
      : "风铃轻响，等下一位伙伴";
  return (
    windows(r, null, title) +
    '<div class="peekBanner"><span>' +
    label +
    (r.lines.length ? " · " + r.lines.length + "条连线" : "") +
    (r.awards?.some((z) => z.item === 138) ? " · " + itemLabel(138) + "赠礼" : "") +
    "</span><div>" +
    receipt +
    "</div></div>" +
    positioned(
      "<span>轻触任意位置 · " + next + "</span>",
      advanceBoard,
      next,
      50,
      50,
      100,
      100,
      "proceed",
    ) +
    (!again
      ? '<div class="lastBoard">' +
        lite("查看连线", /* 解释本盘。参数：无。返回：无。 */ () => explain(r)) +
        "</div>"
      : "")
  );
}


// ui/scenery.js
// 战斗环境只读取地图、关卡与旅程编号，绝不推进战斗或旅程的随机流。
function battleScenery(c, { map, stage, limit }, seed) {
  const { sin, cos, PI } = Math, tau = 2 * PI;
  const rng = { air: seed ^ (map << 23) ^ Math.imul(stage, 0x9e3779b1) };
  const random = () => rnd(rng, "air");
  const wind = random() < 0.5 ? -1 : 1;
  // 提前排好短时景象，重放和续战直接按模拟时间采样，无需保存粒子或另开计时器。
  const events = [];
  // 开场先让队伍进场，首个景象在第 1～2 秒出现，之后每隔 6～10 秒出现一次。
  for (let start = 1 + random(); start < limit / 20; start += 6 + random() * 4) {
    events.push({
      start, duration: 3.2 + random() * 1.6,
      side: random() < 0.5 ? -1 : 1,
      y: 360 + random() * 910, count: 3 + Math.floor(random() * 4),
    });
  }

  // 每张图的常驻粒子数、平均周期（秒）、单粒绘制和偶发景象。
  const [count, period, drift, scene] = {
    1: [16, 12, leaf, butterflies],
    2: [32, 1.8, rain, mist],
    3: [31, 5, sand, tumbleweed],
    4: [41, 10, snow, flurry],
    5: [14, 8, bubble, steam],
    6: [23, 7, firefly, spores],
    7: [15, 6, shard, prism],
    8: [12, 10, feather, gulls],
    9: [17, 10, petal, spotlight],
    10: [22, 4, starlight, meteors],
  }[map];
  const motes = seq(count).map((i) => ({
    i, originX: random() * 900, originY: random() * 1110,
    size: 0.55 + random() * 0.7, angle: random() * tau,
    offset: (i + random()) / count, speed: (0.75 + random() * 0.55) / period,
  }));

  function oval(x, y, w, h, color, angle = 0) {
    c.beginPath();
    c.ellipse(x, y, w, h, angle, 0, tau);
    c.fillStyle = color;
    c.fill();
  }
  const lights = new Map();
  function glow(x, y, w, h, color) {
    if (!lights.has(color)) {
      const light = c.createRadialGradient(0, 0, 0, 0, 0, 1);
      light.addColorStop(0, color);
      light.addColorStop(1, color.slice(0, 7) + "00");
      lights.set(color, light);
    }
    c.save();
    c.translate(x, y);
    c.scale(w, h);
    c.fillStyle = lights.get(color);
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  }
  function glint(x, y, size, color) {
    glow(x, y, size * 2.5, size * 2.5, color);
    c.fillStyle = "#fffef1";
    c.beginPath();
    c.moveTo(x, y - size * 1.4);
    c.quadraticCurveTo(x + size * 0.1, y, x + size, y);
    c.quadraticCurveTo(x + size * 0.1, y, x, y + size * 1.4);
    c.quadraticCurveTo(x - size * 0.1, y, x - size, y);
    c.quadraticCurveTo(x - size * 0.1, y, x, y - size * 1.4);
    c.fill();
  }

  // 青草驿道 · 复用转场的手绘叶片，蝶群随风穿过草地。
  function leaf({ x, angle, size, i }, p) {
    c.translate(x + wind * (p - 0.5) * 350 + sin(15 * p + angle) * 65, 130 + 1390 * p);
    if (i % 3 === 0 || !leaves.naturalWidth) return glint(0, 0, size * 9, "#ffbe25");
    const w = leaves.naturalWidth / 2, h = leaves.naturalHeight / 2;
    c.rotate(angle + 5 * p + sin(16 * p) * 0.9);
    c.scale(size, size * (0.65 + 0.34 * sin(angle + p * 22)));
    c.drawImage(leaves, i % 7 ? 0 : w, i % 7 && i % 2 ? h : 0, w, h, -28, -28, 56, 56);
  }
  function butterflies({ y, count }, p) {
    for (let i = 0; i < count; i++) {
      const a = 12 * p + i * 2;
      c.save();
      c.translate(1200 * p - i * 51, y + sin(a) * 55 - p * 140 + i * 29);
      c.rotate(0.55 + 0.45 * cos(a));
      c.scale(0.24 + 0.76 * Math.abs(sin(p * 54 + i)), 1);
      for (const side of [-1, 1]) {
        oval(side * 12, -6, 12, 8, "#36557f", -side * 0.55);
        oval(side * 12, -7, 9, 6, i % 2 ? "#5de4ff" : "#a69bff", -side * 0.55);
        oval(side * 8, 6, 7, 6, "#5784da", side * 0.5);
        oval(side * 16, -10, 3, 2, "#fffce0");
      }
      oval(0, 0, 2.3, 10, "#443650");
      c.restore();
    }
  }

  // 雾铃湿地 · 每滴雨在自己的落点激起两圈扁平水纹。
  function rain({ x, y, size, i }, p, surge) {
    c.globalAlpha *= i % 2 ? surge : 0.83;
    c.translate(x, y);
    c.lineWidth = 3;
    if (p < 0.46) {
      const h = (0.46 - p) * 1040;
      c.strokeStyle = "#3489b3d6";
      c.beginPath();
      c.moveTo(h * 0.18, -h);
      c.lineTo(h * 0.18 + 7, -h - 39);
      c.stroke();
    } else {
      const u = (p - 0.46) / 0.54, r = (1 - (1 - u) ** 2) * 62 * size;
      c.globalAlpha *= 1 - u * u;
      oval(0, 0, r, r * 0.26, "#54bfd867");
      c.strokeStyle = "#408f9e";
      c.stroke();
      oval(0, -2, r * 0.69, r * 0.18, "#ffffff28");
      c.strokeStyle = "#f4ffff";
      c.stroke();
      if (u < 0.35) {
        const h = sin(u / 0.35 * PI) * 22;
        oval(-r * 0.48, -h, 3, 5, "#efffff");
        oval(r * 0.37, -h * 0.7, 2, 4, "#efffff");
      }
    }
  }
  function mist({ y }, p) {
    for (let i = 0; i < 4; i++)
      glow(900 * p + i * 180 - 280, y + sin(i * 4 + p * 5) * 94, 450, 90, "#e5ffffb0");
  }

  // 赤砂峡谷 · 贴地沙粒、扬尘和随风翻滚的枯枝。
  function sand({ y, angle, size, i }, p) {
    const x = (wind > 0 ? p : 1 - p) * 1140 - 120;
    y += 25 * sin(p * 12 + angle);
    if (i % 5 === 0) {
      glow(x, y, 280, 67 * size, "#d778326e");
      c.beginPath();
      c.moveTo(x - 145, y + 16);
      c.quadraticCurveTo(x, y - 26, x + 130, y - 3);
      c.quadraticCurveTo(x, y - 12, x - 145, y + 16);
      c.fillStyle = "#fff5bb9e";
      c.fill();
    } else {
      oval(x, y, size * 13, size * 3.2, "#b76a24ac", 0.1 * cos(angle + p * 12));
      oval(x - 18, y + 10, 5 * size, 2.2, "#fff9bc");
    }
  }
  function tumbleweed({ y, count }, p) {
    const x = 1100 * p - 100, lift = 63 * Math.abs(sin(p * PI * count));
    glow(x - 85, y, 250, 60, "#d98536ad");
    oval(x, y, 46 - lift / 3, 8, "#93482042");
    c.translate(x, y - 39 - lift);
    c.rotate(x / 44);
    for (let i = 0; i < 14; i++) {
      c.rotate(2.4);
      c.strokeStyle = i % 2 ? "#b26329" : "#d59747";
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(-25, 11 * sin(i));
      c.quadraticCurveTo(9, 37 * cos(i), 33 + (i % 3) * 5, -8);
      c.moveTo(20, 7);
      c.lineTo(27, -14);
      c.moveTo(30, 0);
      c.lineTo(43, 9);
      c.stroke();
    }
  }

  // 落雪松原 · 远处雪粒，近处缓慢自转的六瓣冰晶。
  function snow({ x, size, angle, i }, p) {
    c.translate(x + wind * (p - 0.5) * 220 + 48 * sin(angle + p * 11), 95 + 1450 * p);
    if (i % 4) {
      oval(0, 0, size * 5, size * 5, "#ffffff");
      c.strokeStyle = "#71ade68c";
      c.lineWidth = 1.8;
      c.stroke();
      return;
    }
    c.rotate(angle + p * 4);
    c.scale(size, size);
    c.beginPath();
    for (let j = 0; j < 6; j++) {
      c.rotate(PI / 3);
      c.moveTo(0, 0);
      c.lineTo(0, 17);
      c.moveTo(-5, 13);
      c.lineTo(0, 9);
      c.lineTo(5, 13);
    }
    c.strokeStyle = "#67aaddbc";
    c.lineWidth = 4;
    c.stroke();
    c.strokeStyle = "#ffffff";
    c.lineWidth = 2;
    c.stroke();
  }
  function flurry({ y }, p) {
    const x = 1450 * p - 220;
    for (let i = 0; i < 24; i++) {
      const dx = x - i * 18, dy = y + 80 * sin(i * 0.23 + p * 12) + 44 * sin(i * 7);
      if (i % 6 === 0) glow(dx, dy, 226, 80, "#99d2ff80");
      oval(dx, dy, 6 + i % 6, 4, "#ffffff", cos(i * 0.23 + p * 12) * -0.5);
    }
  }

  // 齿轮港口 · 海风带来泡沫，码头两侧的机器间歇排汽。
  function bubble({ x, size, angle, i }, p) {
    c.translate(x + 42 * sin(p * 12 + angle), 1520 - 1310 * p);
    if (i % 3 === 0) return glint(0, 0, size * 11, "#ffb740");
    const r = size * (10 + p * 9);
    oval(0, 0, r, r, "#86dff84d");
    c.strokeStyle = "#629fc7a6";
    c.lineWidth = 2;
    c.stroke();
    oval(-r * 0.38, -r * 0.44, r * 0.35, r * 0.18, "#ffffff", -0.65);
    oval(r * 0.46, r * 0.52, r * 0.2, r * 0.12, "#fffeaa", -0.7);
  }
  function steam({ count }, p) {
    for (let i = 0; i < count * 3; i++) {
      const u = (p - i * 0.024) * 1.6;
      if (u <= 0 || u >= 1) continue;
      const x = 58 + u * (280 + 160 * sin(i * 5)), y = 1410 - (440 + 95 * cos(i)) * u;
      const r = 32 + 92 * u;
      c.save();
      c.globalAlpha *= sin(PI * u) * 0.45;
      glow(x, y, r * 1.6, r * 1.6, "#fffefa");
      glow(x - r * 0.4, y + r * 0.4, r, r, "#c2ebffbc");
      c.restore();
    }
  }

  // 萤火菌林 · 忽明忽暗的萤火，菌伞旁一簇簇升腾的孢子。
  function firefly({ x, y, size, angle, i }, p) {
    x += 58 * sin(p * 11 + angle);
    y += 46 * cos(p * 17 + angle) - 160 * p;
    const r = size * (4.5 + 2 * sin(p * 19 + angle));
    glow(x, y, 6 * r, 6 * r, i % 2 ? "#00c084" : "#ffab00");
    if (i % 3 === 0) {
      const wing = 0.7 + 0.5 * sin(142 * p + angle);
      oval(x - 6, y - 9, 9, 4, "#f5ffcee8", wing);
      oval(x + 6, y - 9, 9, 4, "#f5ffcee8", -wing);
      oval(x, y - 6, 4, 6, "#725537");
    }
    oval(x, y, r, r, i % 2 ? "#cefff5" : "#ffffbd");
  }
  function spores({ count }, p) {
    glow(70, 1390, 228, 156, "#6ffff4b8");
    for (let i = 0; i < count * 4; i++) {
      const u = p - i * 0.012;
      if (u <= 0) continue;
      const x = 60 + u * (340 + 195 * sin(i * 7)) + 44 * sin(13 * u + i);
      const y = 1390 - u * (670 + 240 * cos(i * 3));
      const r = 3 + i % 7;
      glow(x, y, r * 4, r * 4, "#31e8fa");
      oval(x, y, r, r, "#e8ffff");
    }
  }

  // 回声矿坑 · 晶片翻动时露出不同的切面，晶簇偶尔折射出光束。
  function shard({ x, y, angle, size, i }, p) {
    c.translate(x + sin(angle + p * 6) * 22, y + 200 - 420 * p);
    c.rotate(sin(angle + p * 7) * 0.7);
    c.scale(size * (0.65 + 0.35 * cos(p * 14 + angle)), size);
    c.beginPath();
    c.moveTo(0, -21);
    c.lineTo(-12, -3);
    c.lineTo(0, 18);
    c.lineTo(12, -3);
    c.closePath();
    c.fillStyle = i % 2 ? "#9869dccc" : "#3eaed1cc";
    c.fill();
    c.strokeStyle = "#fff9ff";
    c.lineWidth = 2;
    c.stroke();
    c.beginPath();
    c.moveTo(0, -21);
    c.lineTo(12, -3);
    c.lineTo(0, 18);
    c.fillStyle = "#ffffff91";
    c.fill();
    if (p > 0.35 && p < 0.65) glint(0, -16, 17 * sin((p - 0.35) * PI / 0.3), "#fff9ec");
  }
  function beam(x, y, endX, endY, width, from, to) {
    const light = c.createLinearGradient(x, y, endX, endY);
    light.addColorStop(0, from);
    light.addColorStop(1, to);
    c.save();
    c.fillStyle = light;
    c.globalAlpha *= 0.24;
    // 用几层宽度不同的半透明光束柔化边缘，避免与场地预警混淆。
    for (let i = 0; i < 4; i++) {
      const w = width * (0.65 + i * 0.22);
      c.beginPath();
      c.moveTo(x - 5 - i * 5, y);
      c.lineTo(endX - w, endY);
      c.lineTo(endX + w, endY);
      c.lineTo(x + 5 + i * 5, y);
      c.fill();
    }
    c.restore();
  }
  function prism({ count }, p) {
    for (let i = 0; i < count; i++) {
      const x = 72 + (i + 1) * 141 + 174 * sin(p * 4 + i * 0.38);
      beam(46, 1380, x, 490, 89, i % 2 ? "#ba7affac" : "#59eaffad", "#ffffff00");
    }
    glint(46, 1380, 46, "#ad81ff");
    glint(136, 1460, 24, "#54cfff");
  }

  // 云帆群岛 · 白羽飘落，海鸟掠过时在地面投下淡淡的影子。
  function feather({ x, angle, size }, p) {
    c.translate(x + 100 * sin(p * 11 + angle), 110 + 1370 * p);
    c.rotate(0.8 + sin(angle + p * 11) * 1.2);
    c.scale(size * (0.76 + 0.24 * cos(angle + p * 18)), size);
    c.beginPath();
    c.moveTo(0, 20);
    c.quadraticCurveTo(-23, 1, 9, -31);
    c.quadraticCurveTo(18, -14, 5, -2);
    c.lineTo(13, -6);
    c.quadraticCurveTo(10, 14, 0, 20);
    c.fillStyle = "#ffffff";
    c.fill();
    c.strokeStyle = "#7eb4d2bc";
    c.lineWidth = 2;
    c.stroke();
    c.beginPath();
    c.moveTo(-5, 28);
    c.quadraticCurveTo(-2, 9, 6, -18);
    c.stroke();
  }
  function gulls({ count, y }, p) {
    for (let i = 0; i < count; i++) {
      const x = p * 1430 - 60 - 78 * i;
      const h = 190 + 35 * sin(i * 5 + p * 6) + 17 * i;
      const wing = 17 * sin(p * 30 + i);
      function wings(top) {
        c.beginPath();
        c.moveTo(x - 35, top + wing);
        c.quadraticCurveTo(x - 12, top - 13, x, top + 4);
        c.quadraticCurveTo(x + 12, top - 13, x + 35, top + wing);
      }
      wings(h);
      c.lineWidth = 7;
      c.strokeStyle = "#447493c9";
      c.stroke();
      c.strokeStyle = "#fffef1";
      c.lineWidth = 3.5;
      c.stroke();
      wings(h + y * 0.7);
      c.strokeStyle = "#4b597534";
      c.lineWidth = 10;
      c.stroke();
    }
  }

  // 月影戏院 · 绯红花瓣和交错扫过舞台的冷暖追光。
  function petal({ x, size, angle, i }, p) {
    c.translate(x + 84 * sin(p * 14 + angle) + wind * (p - 0.5) * 200, 120 + 1350 * p);
    c.rotate(p * 10 + angle);
    c.scale(size, size * (0.68 + 0.32 * cos(p * 23 + angle)));
    c.beginPath();
    c.moveTo(-15, 4);
    c.bezierCurveTo(-4, -19, 18, -17, 14, -2);
    c.bezierCurveTo(8, 14, 0, 7, -15, 4);
    c.fillStyle = i % 2 ? "#c52c66" : "#ee6096";
    c.fill();
    c.strokeStyle = "#ffb3c4";
    c.lineWidth = 2;
    c.stroke();
  }
  function spotlight({ y }, p) {
    const x = 470 - 330 * cos(p * PI);
    beam(820, 95, 900 - x, 1160, 172, "#a888ff00", "#bcb3ffa6");
    oval(900 - x, 1160, 172, 51, "#dedaff65");
    glow(900 - x, 1160, 236, 85, "#e0dbffd9");
    beam(80, 95, x, y, 158, "#ffdb8400", "#fff8c8bb");
    oval(x, y, 158, 42, "#fff4b56d");
    glow(x, y, 208, 87, "#fff9dc");
  }

  // 晨星山巅 · 金色星芒和在远景中依次划过的流星。
  function starlight({ x, y, i, size, angle }, p) {
    const pulse = sin(p * PI);
    glint(x + 22 * sin(angle + p * 5), y - p * 210, 18 * size * pulse,
      i % 3 ? "#ffa229e0" : "#c387ffeb");
  }
  function meteors({ count, y }, p) {
    for (let i = 0; i < count; i++) {
      const u = (p - i * 0.1) * 2;
      if (u <= 0 || u >= 1) continue;
      c.save();
      c.globalAlpha = sin(PI * u);
      c.translate(960 - 970 * u + sin(i * 9) * 180, 80 + y * 0.15 + 350 * u + 68 * sin(i * 5));
      c.rotate(-0.35);
      const tail = c.createLinearGradient(0, 0, 340, 0);
      tail.addColorStop(0, "#fffefc");
      tail.addColorStop(0.32, i % 2 ? "#f4b4ffdb" : "#ffb540de");
      tail.addColorStop(1, "#fffdeb00");
      c.fillStyle = tail;
      c.beginPath();
      c.moveTo(0, -8);
      c.lineTo(340, 0);
      c.lineTo(0, 8);
      c.fill();
      glint(0, 0, 23, "#ffbd4d");
      c.restore();
    }
  }

  return (tick) => {
    const time = tick / 20;
    const event = events.find((e) => e.start <= time && time < e.start + e.duration);
    const phase = event ? (time - event.start) / event.duration : 0;
    c.save();
    c.lineCap = "round";
    c.lineJoin = "round";
    const surge = sin(PI * phase);
    if (event) {
      c.save();
      c.globalAlpha = Math.min(1, surge * 2);
      if ((map === 3 ? wind : event.side) < 0) {
        c.translate(900, 0);
        c.scale(-1, 1);
      }
      scene(event, phase);
      c.restore();
    }
    for (const m of motes) {
      // 每轮更换起点。由周期数直接推算，从中途恢复时也无需补帧。
      const age = m.offset + m.speed * time, cycle = Math.floor(age), p = age - cycle;
      m.x = (m.originX + cycle * 557) % 900;
      m.y = 290 + (m.originY + cycle * 461) % 1110;
      c.save();
      c.globalAlpha = Math.min(0.85, 5 * p, 5 * (1 - p));
      drift(m, p, surge);
      c.restore();
    }
    c.restore();
  };
}


// ui/battleMotion.js
// 战斗立绘的朝向、步态、关节动作与受力。所有时间均由战斗步数决定。
// 立绘原有 1.25 倍的基准，战斗内的立绘和特效共用额外的缩放。
const battleScale = 1.2;
const battleHeight = (u) => 1.25 * battleScale * (u.big ? 186 : u.boss ? 162 : u.enemy ? 99 : 103);

// 首领出生在第 1.05 行，给头顶的血条和阵型提示留空，最下方第 12 行保持原位。
// 只换算显示坐标，落点、预警、镜头和立绘均使用同一格距。
function battleLayout(b, imageOf) {
  const boss = b.units.find((u) => u.boss);
  const header = (boss ? 220 : 136) + (b.enemyFormation ? 70 : 0);
  const top = boss ? header + battleHeight(boss) - 50 : 296;
  const row = (1424 - top) / 12;
  const y = (v) => top + v * row;
  const center = (v, u) => y(v) - (u ? battleHeight(u) * 0.48 : 66 * battleScale);
  // 靠边时，立绘和附着特效一起向内收。场地坐标和穿出画面的射线保留原位。
  function actorX(px, u) {
    if (!u) return px;
    const h = battleHeight(u);
    if (px >= h * 0.7 && px <= 900 - h * 0.7) return px;
    const image = imageOf?.(u);
    const margin = image?.naturalHeight ? h * 0.5 * image.naturalWidth / image.naturalHeight : h / 2;
    return clamp(px, margin, 900 - margin);
  }
  return { header, top, row, y, center, actorX };
}

// 受击在刀锋或弹道抵达时出现。持续伤害没有飞行时间。
function contactTime(z) {
  if (!["hit", "crit", "shatter", "block"].includes(z.k) ||
      z.damage === "dot" || z.damage === "status") return z.t;
  return z.t + (Math.hypot(z.dx - z.x, z.dy - z.y) > 2.45 ? 1.8 : 0.9);
}

// 不同骨架共享战斗时钟，步幅、落地时间和出手惯性各自独立。
function battleRig(u, map) {
  const code = u.code, job = u.job?.[0];
  const motion = u.enemy && u.variant && WORLDS[map].monsters[code].variantMotion;
  const floating = motion === "floating" || (u.enemy && ["1B3", "2B3", "4B3", "6B2", "6B3", "7B3", "8B3"].includes(map + code));
  const wheels = motion === "wheels" || (u.enemy && ["5B1", "7B1"].includes(map + code));
  const leftFacing = u.variant
    ? ["E01", "E05", "E06", "E04", "E07", "E12", "E20", "E21", "E22"]
    : ["E01", "E02"];
  const heavy = u.big || (u.enemy ? ["S2", "E02", "E13", "E23", "E29"].includes(code) : job === "P" || u.s === 3);
  const quick = u.enemy ? ["S3", "E04", "E06", "E11", "E26"].includes(code) : job === "S" || job === "F";
  const style = u.enemy
    ? TROOPS[code].magic ? "staff" : code === "E28" ? "disc"
      : ["E03", "E08"].includes(code) ? "stone" : u.dist >= 3 ? "bow"
      : ["S1", "E16", "E18"].includes(code) ? "spear" : quick ? "knife" : heavy ? "smash" : "sword"
    : job === "R" ? "bow" : "MHK".includes(job) ? "staff" : job === "F" ? "fist"
      : job === "S" ? "knife" : job === "P" ? "smash" : "sword";
  return {
    style, heavy, floating, wheels,
    tempo: floating ? 0.3 : heavy ? 0.46 : quick ? 0.87 : 0.67,
    // 青草驿道部分原画朝左，按实际出场的那套立绘校准。
    mirror: map === 1 && leftFacing.includes(code) ? -1 : 1,
    arm: !u.big && !floating && !wheels && !(u.enemy && map === 5 && !u.variant),
    enemy: u.enemy,
  };
}

function actionStyle(rig, z) {
  if (!z || z.kind === "attack") return rig.style;
  if (rig.enemy) {
    if (["凿击", "盾推", "震地", "quake", "碎石", "盾墙反震"].includes(z.skill)) return "smash";
    if (["贯穿", "回马枪", "B1", "S1", "剪锋"].includes(z.skill)) return "spear";
    if (["旋斩", "回旋", "追刃", "穿身", "S3"].includes(z.skill)) return "knife";
  }
  if (!rig.enemy && z.skill === "W2") return "smash";
  if (!rig.enemy && z.skill === "S3") return "knife";
  if (z.kind === "support") return "prayer";
  if (["W3", "P2", "P3", "W0", "W1"].includes(z.skill)) return "sword";
  if (["W2", "F2", "B1", "S3", "震地", "凿击", "盾推", "quake"].includes(z.skill)) return "smash";
  if (["绊索", "拖钩", "贯穿", "急袭"].includes(z.skill)) return "spear";
  if (z.skill === "回旋" || z.skill === "S2") return "disc";
  if (z.skill === "S1" || z.skill === "侧闪") return "knife";
  if (z.kind === "magic") return "staff";
  if (z.skill[0] === "F") return "fist";
  if (z.skill[0] === "R") return "bow";
  return rig.style;
}

function battleMotion(b, calm, layout = battleLayout(b)) {
  const rigs = new Map(), previous = new Map(), actions = new Map(), hurts = new Map(),
    windups = new Map(), throws = new Map(), chips = new Map(), pulls = new Map();
  const sat = (n) => clamp(n, 0, 1);
  const ease = (n) => 1 - (1 - sat(n)) ** 3;
  function beforeStep() {
    for (const u of b.units) {
      let p = previous.get(u.id);
      if (!p) previous.set(u.id, p = {});
      p.x = u.x;
      p.y = u.y;
    }
  }
  function read(t) {
    actions.clear();
    hurts.clear();
    windups.clear();
    throws.clear();
    pulls.clear();
    chips.clear();
    for (const w of b.warnings)
      if (w.code !== "path" && !windups.has(w.id)) windups.set(w.id, w);
    for (const z of b.fx) {
      if (z.k === "pose" && z.pull && t - z.t < 9) pulls.set(z.target, z);
      if (z.k === "pose") {
        // 首领预警结算当步也可能接上普攻，优先播出已经蓄力的招式。
        const current = actions.get(z.source);
        if (!current || current.t !== z.t || z.kind !== "attack") actions.set(z.source, z);
      }
      if (z.k === "toss") throws.set(z.target, z);
      if (!calm && z.hpBefore != null && t - z.t < 10 && !chips.has(z.source))
        chips.set(z.source, z);
      if (["hit", "crit", "miss", "block"].includes(z.k) && t >= contactTime(z)) {
        const old = hurts.get(z.source);
        if (!old || old.t < z.t || (old.weight || 0) <= (z.weight || 0)) hurts.set(z.source, z);
      }
    }
  }
  function sample(u, t) {
    let rig = rigs.get(u.id);
    if (!rig) rigs.set(u.id, rig = battleRig(u, b.map));
    const h = battleHeight(u), z = actions.get(u.id), hit = hurts.get(u.id), w = windups.get(u.id),
      v = fetchU(b, u.casting?.v ?? u.target), old = previous.get(u.id), aliveNow = alive(u);
    const age = z ? t - z.t : 30, since = hit ? t - contactTime(hit) : 30;
    const style = actionStyle(rig, z);
    const shooting = ["bow", "stone", "disc"].includes(style);
    const magic = style === "staff" || style === "prayer";
    const facing = z && age < 6 && z.dx !== z.x ? z.dx - z.x : (w?.z.x ?? v?.x ?? u.x) - u.x;
    const face = Math.abs(facing) > 0.04 ? Math.sign(facing) : u.enemy ? -1 : 1;
    let x = u.x * 100, y = layout.y(u.y);
    if (old && gap(old, u) < 0.6) {
      const f = 1 - sat(t - b.t);
      x -= (u.x - old.x) * 100 * f;
      y -= (u.y - old.y) * layout.row * f;
    }
    const fall = aliveNow ? 0 : sat((t - visibleDeath(b,u)) / 9);
    const out = { x, y, h, rig, face, fall, style, z, age, charge: 0, stride: 0, rise: 0,
      lean: 0, arm: 0, kick: 0, flash: 0, recoil: 0, lift: 0, reach: 0, gait: 0, draw: 0 };
    if (calm) return out;
    const chip = chips.get(u.id);
    if (chip) {
      const life = ratio(u);
      out.chip = life + Math.max(0, chip.hpBefore - life) * (1 - sat((t - chip.t - 3) / 7));
    }
    const cast = u.casting;
    const charge = cast ? sat((t - (cast.start ?? cast.end - 3) + 1) / (cast.end - (cast.start ?? cast.end - 3) + 1))
      : w ? sat(1 - (w.due - t) / Math.max(1, w.due - (w.start ?? w.due - 20))) : 0;
    const active = aliveNow && !(u.stun > t || u.hidden > t);
    const moving = active && u.moving && age > 3 && !charge;
    const phase = t * rig.tempo + u.id * 2.41;
    const retreat = old && (u.x - old.x) * face < -0.01;
    const stride = moving && !rig.floating && !rig.wheels ? Math.sin(phase) * (retreat ? -1 : 1) : 0;
    const bob = Math.abs(stride), rest = active ? Math.sin(t * 0.22 + u.id) : 0;
    const crouch = active && !moving && !charge && v && !z && u.atkAt - t < 3 &&
      u.atkAt >= t && gap(u, v) <= u.dist + 0.1 ? sat(1 - (u.atkAt - t) / 3) : 0;
    // 压步、触点短停、回收。只让出手关节停在触点，持续施法和战斗计时照常推进。
    const snap = z?.kind === "follow" ? 0.65 : rig.heavy ? 1.75 : 1.25;
    const hold = rig.heavy ? 1.4 : 0.82;
    const strike = ease(age / snap) * (1 - ease((age - snap - hold) / (magic ? 8 : rig.heavy ? 6 : 5)));
    const load = Math.max(charge, crouch * 0.6, (1 - ease(age / snap)) * (magic ? 1 : 0.72));
    const dx = (z?.dx - z?.x) * 100 || 0, dy = (z?.dy - z?.y) * layout.row || 0;
    const reach = Math.hypot(dx, dy), nx = reach ? dx / reach : face, ny = reach ? dy / reach : 0;
    const thrust = shooting ? -0.075 : magic ? 0.035 : style === "knife" ? 0.37
      : style === "spear" ? 0.29 : style === "smash" ? 0.16 : 0.22;
    const drive = (reach ? Math.min(h, reach * 0.88) : h * 0.22) * thrust * strike;
    out.x += nx * drive - face * load * h * 0.055;
    out.y += ny * drive * 0.8;
    if (z && age < 5 && (["S1", "B1", "穿身", "侧闪", "急袭"].includes(z.skill) || (u.enemy && z.skill === "S3")) &&
        gap(z, u) > 0.55) {
      const f = ease(age / 4);
      out.x = z.x * 100 + (out.x - z.x * 100) * f;
      out.y = layout.y(z.y) * (1 - f) + out.y * f;
      out.lift = (z.skill === "S3" ? 90 : 24) * 4 * f * (1 - f);
    }
    const toss = throws.get(u.id);
    if (u.airborne > t) {
      const f = sat(1 - (u.airborne - t) / 10);
      out.lift += 104 * 4 * f * (1 - f);
      if (toss) {
        out.x = out.x * f + toss.x * 100 * (1 - f);
        out.y = out.y * f + layout.y(toss.y) * (1 - f);
      }
    }
    if (rig.floating) out.lift += 20 + Math.sin(phase) * 9;
    // 目标的真实站位已经结算，画面上让它在钩爪接触后才随链条收回。
    const hook = pulls.get(u.id);
    if (hook && !fall && gap({ x: hook.dx, y: hook.dy }, hook.pull) > 0.3) {
      const q = sat((t - hook.t - 2.2) / 6.8);
      out.x += (hook.dx - hook.pull.x) * 100 * (1 - q);
      out.y += (hook.dy - hook.pull.y) * layout.row * (1 - q);
      out.lift += h * 0.14 * Math.sin(q * Math.PI);
    }
    out.charge = charge;
    out.draw = shooting ? load : 0;
    out.gait = phase;
    out.stride = stride;
    out.reach = strike;
    out.kick = strike * (shooting || magic ? 0.1 : 0.28) - load * 0.19;
    out.lean = (moving ? (retreat ? -0.1 : 0.10) : 0) + stride * 0.045 + rest * 0.018 - load * 0.19 +
      strike * (shooting ? -0.16 : magic ? 0.12 : style === "smash" ? 0.43 : 0.30);
    out.arm = -stride * 0.13 - load * 0.21 + strike * (magic ? -0.16 : shooting ? -0.1 : 0.2);
    out.rise = h * (bob * (rig.heavy ? 0.04 : 0.078) + rest * 0.012 - load * 0.035 +
      (magic ? 0.10 : style === "smash" ? -0.045 : 0.025) * strike);
    if (u.enemy && z && age < 12) {
      const q = age / 12;
      if (z.skill === "旋斩" || z.skill === "回旋") {
        out.lean += Math.sin(q * Math.PI * 2) * 0.26;
        out.arm += Math.sin(q * Math.PI) * 0.29;
        out.lift += Math.sin(q * Math.PI) * h * 0.15;
      } else if (z.skill === "拖钩") {
        out.lean -= Math.sin(Math.PI * sat((age - 2) / 10)) * 0.32;
      } else if (z.skill === "凿击" || z.skill === "震地" || z.skill === "quake") {
        out.lift += h * 0.23 * Math.sin(Math.PI * sat(age / 3.5));
      }
    }
    if (hit && since >= 0 && since < 8) {
      const dodge = hit.k === "miss";
      const force = dodge ? 1.1 : (hit.weight || 0.85) * (hit.blocked ? 0.46 : 1) * (rig.heavy ? 0.72 : 1);
      const impulse = force * (0.35 + 0.65 * ease(since / 0.95)) *
        (1 - ease((since - 1.4) / 6)) * Math.cos(Math.max(0, since - 1.4) * 0.5);
      const angle = Math.atan2((hit.y - hit.dy) * layout.row, (hit.x - hit.dx) * 100);
      const push = gap(hit, { x: hit.dx, y: hit.dy }) < 0.01 ? -face : Math.cos(angle);
      out.recoil = impulse;
      out.x += (dodge ? -face * 34 : push * 19) * impulse;
      out.y += (dodge ? 10 : Math.sin(angle) * 16) * impulse;
      out.rise += Math.max(0, impulse) * (dodge ? 16 : 8);
      out.lean += (dodge ? -0.38 : -0.23) * impulse;
      out.arm -= 0.12 * impulse;
      out.flash = dodge ? 0 : sat(1 - since / 3.6) * force;
    }
    if (fall) {
      out.rise += h * (0.13 * Math.sin(fall * Math.PI) - fall * fall * 0.32);
      out.lean -= fall * 1.24;
    }
    return out;
  }
  return { beforeStep, read, sample };
}

// 以胯部为支点分开双脚和上身，前臂随肩摆动。各部位用原始像素刚性转动，
// 接缝留在靴口和袖口内侧。长袍、轮式、飞行首领保留完整下摆或底盘。
function drawFighter(c, image, pose, alpha, calm) {
  const { rig, face, h, stride, arm, kick, lean, flash } = pose;
  // 特写虚化层使用缓存画布，正常立绘使用解码后的原图。
  const iw = image.naturalWidth || image.width, ih = image.naturalHeight || image.height;
  const w = h * iw / ih;
  const staticBody = calm || rig.wheels || rig.floating || pose.fall > 0;
  const legs = !staticBody && (Math.abs(stride) + Math.abs(kick) > 0.025);
  const sleeve = !staticBody && rig.arm && Math.abs(arm) > 0.045;
  c.save();
  c.translate(pose.x, pose.y - pose.lift - pose.rise);
  c.scale(face, 1);
  c.globalAlpha = alpha;
  function section(left, top, right, bottom) {
    const width = right - left, height = bottom - top;
    const sx = rig.mirror === -1 ? 1 - right : left;
    c.save();
    c.scale(rig.mirror, 1);
    c.drawImage(image, sx * iw, top * ih, width * iw, height * ih,
      (sx - 0.5) * w, (top - 1) * h, width * w, height * h);
    if (flash > 0.08) {
      c.globalCompositeOperation = "lighter";
      c.globalAlpha = alpha * Math.min(0.88, 0.8 * flash);
      c.drawImage(image, sx * iw, top * ih, width * iw, height * ih,
        (sx - 0.5) * w, (top - 1) * h, width * w, height * h);
    }
    c.restore();
  }
  if (legs) {
    for (const side of [-1, 1]) {
      const hip = side * w * 0.17, swing = stride * side;
      c.save();
      c.translate(hip, -h * (0.195 + 0.052 * Math.max(0, swing)));
      c.rotate(-0.51 * swing - side * kick + lean * 0.18);
      c.translate(-hip, h * 0.195);
      section(side === 1 ? 0.5 : 0, 0.768, side === 1 ? 1 : 0.5, 1);
      c.restore();
    }
  }
  c.translate(0, -0.21 * h);
  c.rotate(lean);
  c.translate(0, 0.21 * h);
  const hem = legs ? 0.854 : 1;
  if (sleeve) {
    const shoulder = w * 0.205, elbow = -h * 0.48;
    c.save();
    c.translate(shoulder, elbow);
    c.rotate(arm);
    c.translate(-shoulder, -elbow);
    section(0.67, 0.265, 1, 0.754);
    c.restore();
    // 用身体遮住上臂根部，保留帽檐与衣摆。
    c.save();
    c.beginPath();
    c.moveTo(-w, -h);
    c.lineTo(w, -h);
    c.lineTo(w, -0.64 * h);
    c.lineTo(0.25 * w, -0.64 * h);
    c.lineTo(0.25 * w, -0.32 * h);
    c.lineTo(w, -0.32 * h);
    c.lineTo(w, 0);
    c.lineTo(-w, 0);
    c.closePath();
    c.clip();
    section(0, 0, 1, hem);
    c.restore();
  } else section(0, 0, 1, hem);
  c.restore();
}


// ui/skillArt.js
// 透明图集每行三格，每格 384px。轨迹、落点和碎片只取决于战斗帧，在暂停、回放和倍速下保持同步。
const magicArt = {
  flame: 0, ice: 1, void: 2, spiral: 3, glacier: 4, eruption: 5, phoenix: 6, dragon: 7, wings: 8,
  comet: 9, arrow: 10, orb: 11, sword: 12, guard: 13, lotus: 14, spark: 15, shatter: 16, shock: 17,
  star: 18, rune: 19, bloom: 20, wind: 21, eclipse: 22, rubble: 23, tiger: 24, briar: 25, melody: 26,
  wolf: 27, bulwark: 28, raven: 29, gate: 30, pact: 31, oracle: 32, corona: 33, asteroid: 34, banner: 35,
  cleave: 36, talons: 37, lance: 38, hook: 39, disc: 40, fracture: 41, gaze: 42, basalt: 43, hammer: 44,
  icicle: 45, volt: 46, lantern: 47, miasma: 48, roots: 49, tide: 50, bat: 51, storm: 52, stag: 53,
};
const effectSheets = ["souls", "arcana", "relics", "omens", "arsenal", "hexes"].map(k => "effects/" + k);
function battleSkillArt(c, calm) {
  const assets = effectSheets.map(picture);
  const tau = Math.PI * 2;
  const sat = (v) => Math.min(1, Math.max(0, v));
  const out = (v) => 1 - (1 - sat(v)) ** 3;
  const pulse = (v) => sat(6 * v) * sat((1 - v) * 2);
  const noise = (v) => {
    const n = Math.sin(v * 73.41 + 31.17) * 13677.124;
    return n - Math.floor(n);
  };
  function tile(key, x, y, w, alpha = 1, angle = 0, h = w, flip = 1) {
    const n = magicArt[key], sheet = assets[Math.floor(n / 9)];
    if (alpha < 0.01 || w <= 0 || h <= 0 || !sheet?.naturalWidth) return;
    c.save();
    c.globalAlpha *= sat(alpha);
    c.translate(x, y);
    if (angle) c.rotate(angle);
    if (flip < 0) c.scale(-1, 1);
    c.drawImage(sheet, (n % 3) * 384, (Math.floor(n / 3) % 3) * 384, 384, 384, -w / 2, -h / 2, w, h);
    c.restore();
  }
  function halo(x, y, r, color, a, ratio = 1) {
    if (a < 0.01 || r <= 0) return;
    c.save();
    c.translate(x, y);
    c.scale(1, ratio);
    c.globalAlpha *= sat(a);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, color);
    g.addColorStop(0.42, color + "80");
    g.addColorStop(1, color + "00");
    c.fillStyle = g;
    c.fillRect(-r, -r, 2 * r, 2 * r);
    c.restore();
  }
  // 四角高光。细长主轴和短副轴共用粒子朝向，尾端逐渐收窄。
  function glint(x, y, r, color, angle = 0, thin = 1) {
    if (r < 0.5) return;
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.scale(r, r * thin);
    c.beginPath();
    c.moveTo(1, 0);
    c.quadraticCurveTo(0.06, 0.04, 0, 0.76);
    c.quadraticCurveTo(-0.06, 0.04, -1, 0);
    c.quadraticCurveTo(-0.06, -0.04, 0, -0.76);
    c.quadraticCurveTo(0.06, -0.04, 1, 0);
    c.fillStyle = color;
    c.fill();
    c.restore();
  }
  function flash(x, y, r, ink, f, angle = 0) {
    if (f <= 0 || r <= 0 || calm) return;
    const size = r * Math.sqrt(sat(f));
    halo(x, y, size, ink[1], f * 0.8);
    halo(x, y, size * 0.57, ink[2], f);
    glint(x, y, size * 1.53, "#fffefa", angle, 0.21);
    glint(x, y, size * 0.48, "#ffffff", angle + 1.2);
  }
  // 高速碎片受阻力和重力影响。先沿切线拉长，再变为小颗余烬。
  function scatter(x, y, p, r, ink, count, seed, gravity = 0.54, axis = 0, spread = tau) {
    if (calm || p < 0 || p >= 1) return;
    c.save();
    const fly = 1 - (1 - p) ** 2;
    for (let i = 0; i < count; i++) {
      const a = axis + spread * (noise(i + seed) - 0.5);
      const speed = 0.29 + noise(i * 3 + seed + 84) * 0.92;
      const vx = Math.cos(a) * speed, vy = Math.sin(a) * speed;
      const dx = x + vx * r * fly, dy = y + (vy * fly + gravity * p * p) * r;
      const h = r * (0.02 + noise(i + 43) * 0.049) * (1 - p ** 1.8);
      if (i % 3) {
        const angle = Math.atan2(vy * (1 - p) + gravity * p, vx * (1 - p));
        const l = h * (0.32 + 1.8 * (1 - p) ** 3);
        c.save();
        c.translate(dx, dy);
        c.rotate(angle);
        c.fillStyle = i % 2 ? ink[2] : ink[1];
        c.beginPath();
        c.moveTo(-l, 0);
        c.lineTo(l * 0.49, -h * 0.18);
        c.lineTo(l, 0);
        c.lineTo(l * 0.44, h * 0.17);
        c.fill();
        c.restore();
      } else glint(dx, dy, h * (0.8 + Math.sin(17 * p + i) * 0.42), i % 2 ? "#ffffff" : ink[2], p + i);
    }
    c.restore();
  }
  // 光带沿曲线采样。外缘保留元素色，内侧的窄亮线从尾端渐亮。
  function ribbon(sample, end, length, width, ink, alpha) {
    if (calm || alpha <= 0 || width <= 0) return;
    const tail = sample(end - length), head = sample(end);
    const g = c.createLinearGradient(tail[0], tail[1], head[0], head[1]);
    g.addColorStop(0, ink[0] + "00");
    g.addColorStop(0.45, ink[1] + "96");
    g.addColorStop(0.86, ink[2]);
    g.addColorStop(1, "#ffffff");
    c.save();
    c.globalAlpha *= sat(alpha);
    c.beginPath();
    c.moveTo(...tail);
    for (let i = 1; i <= 18; i++) c.lineTo(...sample(end - length * (1 - i / 18)));
    c.strokeStyle = g;
    c.lineWidth = width;
    c.stroke();
    c.lineWidth = width * 0.23;
    c.globalCompositeOperation = "lighter";
    c.stroke();
    c.restore();
  }
  function orbit(x, y, radius, phase, tilt, ink, strength, width = 5) {
    const path = (a) => [x + Math.cos(a) * radius, y + Math.sin(a) * radius * tilt];
    ribbon(path, phase, 2.68, width, ink, strength);
    if (!calm) glint(...path(phase), 16 * sat(strength), ink[2], phase, 0.55);
  }
  function seal(x, y, diameter, ink, a, p, tilt = 0.43) {
    const key = ink === battleInks.river || ink === battleInks.leaf || ink === battleInks.toxin ? "bloom"
      : ink === battleInks.frost || ink === battleInks.dusk ? "rune" : "star";
    c.save();
    c.translate(x, y);
    c.scale(1, tilt);
    if (!calm) c.rotate(p);
    tile(key, 0, 0, diameter, a, 0, diameter * 1.19);
    c.restore();
  }
  return { assets, tau, sat, out, pulse, noise, tile, halo, glint, flash, scatter, ribbon, orbit, seal };
}


// ui/enemyEffects.js
// 敌方的施法、预警和落点均按战斗步数采样。S1、S2、S3 与伙伴职业同名，
// 只在确定是敌方动作后使用这张表，不能仅凭技能编号替换伙伴的演出。
const enemyCrests = {
  急袭: "wolf", 标记: "gaze", 架盾: "bulwark", 盾推: "bulwark", 碎石: "basalt", 缓击: "icicle",
  侧闪: "raven", 鼓舞: "banner", 授旗: "banner", 追刃: "talons", 净泉: "tide", 回春: "stag",
  火油: "eruption", 绊索: "hook", 破甲: "fracture", 凿击: "hammer", 震地: "hammer", 雷弧: "volt",
  汲能: "bat", 贯穿: "lance", 旋斩: "cleave", 拖钩: "hook", 连射: "lance", 毒雾: "miasma",
  冰锥: "icicle", 雷印: "storm", 缠根: "roots", 灯咒: "lantern", 回旋: "disc",
  S1: "lance", S2: "bulwark", S3: "raven", S4: "stag", S5: "gate",
  B1: "wolf", B2: "gate", B3: "oracle", sweep: "raven", quake: "hammer", 破晓: "corona",
  回马枪: "lance", 盾墙反震: "bulwark", 影缚钉: "raven", 引灯渡火: "lantern", 合围猎哨: "wolf",
  剪锋: "wolf", 铁索围城: "hook", 日蚀光环: "oracle",
  疾风叶刃: "wind", 雾铃汲水: "tide", 双生流沙: "basalt", 霜脊冰棱: "dragon", 磁轨弹射: "storm",
  腐花绽放: "miasma", 碎晶回响: "glacier", 逆风眼: "wind", 独幕聚光: "corona", 星轨二重奏: "asteroid",
  E08: "basalt", 掘地: "basalt", 穿身: "talons", 医治: "stag", 号角: "banner",
};
const enemyTints = {
  S1: "flame", S2: "amber", S3: "dusk", S4: "leaf", S5: "flame", B1: "flame", B2: "amber",
  B3: "dusk", sweep: "dusk", quake: "amber", 破晓: "sun", 架盾: "amber", 授旗: "amber", 鼓舞: "sun",
  缓击: "frost", 侧闪: "dusk", 标记: "rose", 拖钩: "river", 汲能: "rose", 医治: "leaf", 号角: "amber",
};
function enemyEffects(c, b, calm, art, layout = battleLayout(b)) {
  const { tau, out, sat, pulse, tile, halo, glint, flash, orbit, ribbon, scatter } = art;
  const pi = Math.PI;
  // 特效使用局部坐标，取景边界仍以画布像素指定。
  const frameLimit = (v, min, max) => clamp(v, min / battleScale, max / battleScale);
  const pigment = (k) => battleInks[enemyTints[k] || skillInk[k]] || battleInks.flame;
  const support = new Set(["S2", "S4", "S5", "B2"]);
  const fields = ["", "wind", "tide", "spiral", "glacier", "storm", "miasma", "shatter", "wind", "lantern", "asteroid"];
  const seal = (x, y, r, p, a) => {
    c.save();
    c.translate(x, y);
    c.scale(1, 0.44);
    tile("pact", 0, 0, r * 2.15, a, calm ? 0 : p);
    c.restore();
  };

  // 和 inline 使用同一格坐标系，再投到战场。直线的首尾容差也计入预警。
  function warning(w, t) {
    const start = w.start ?? w.due - 20;
    const p = calm ? 0.65 : sat((t - start) / Math.max(1, w.due - start));
    const aid = support.has(w.code);
    const ink = aid ? battleInks.sun : battleInks.flame;
    const hot = aid ? "#ffdb68" : "#ff6641", deep = aid ? "#854413" : "#9c1033";
    const len = Math.hypot(w.z.x - w.a.x, w.z.y - w.a.y) * 100;
    c.save();
    c.translate(0, layout.top);
    c.scale(1, layout.row / 100);
    if (w.width && len >= 0.1) {
      const half = 50 * w.width, span = len + 20;
      c.translate(100 * w.a.x, 100 * w.a.y);
      c.rotate(Math.atan2(w.z.y - w.a.y, w.z.x - w.a.x));
      c.translate(-5, 0);
      const g = c.createLinearGradient(0, -half, 0, half);
      for (const [q, color] of [[0, deep], [0.12, hot], [0.5, deep + "93"], [0.88, hot], [1, deep]])
        g.addColorStop(q, color);
      c.globalAlpha = 0.49 + 0.26 * p;
      c.fillStyle = g;
      c.fillRect(0, -half, span, 2 * half);
      c.globalAlpha = 1;
      c.strokeStyle = deep;
      c.lineWidth = 3;
      c.strokeRect(0, -half, span, 2 * half);
      c.beginPath();
      c.rect(0, -half, span, half * 2);
      c.clip();
      c.fillStyle = "#ffe8ab35";
      c.fillRect(0, -half, span * p, 2 * half);
      for (const side of [-1, 1]) {
        const y = (half - 4) * side;
        ribbon((s) => [s * span, y], p, Math.min(p, 0.49), 7, ink, 1);
      }
      const h = Math.min(24, half * 0.55);
      for (let x = -76 + 114 * p; x < span; x += 96) {
        c.beginPath();
        c.moveTo(x, -h);
        c.lineTo(x + h * 1.44, 0);
        c.lineTo(x, h);
        c.lineTo(x + h * 0.76, 0);
        c.fillStyle = "#fff0cd";
        c.fill();
      }
    } else {
      const outer = w.width ? w.width * 50 : 100 * w.r, inner = 100 * (w.inner || 0);
      c.translate(100 * w.z.x, 100 * w.z.y);
      c.beginPath();
      c.arc(0, 0, outer, 0, tau);
      if (inner) {
        c.moveTo(inner, 0);
        c.arc(0, 0, inner, 0, tau);
      }
      c.clip("evenodd");
      const g = c.createRadialGradient(0, 0, inner, 0, 0, outer);
      g.addColorStop(0, inner ? deep : hot + "59");
      g.addColorStop(0.17, hot + "84");
      g.addColorStop(0.78, deep + "72");
      g.addColorStop(1, hot);
      c.globalAlpha = 0.58 + 0.34 * p;
      c.fillStyle = g;
      c.fillRect(-outer, -outer, outer * 2, outer * 2);
      tile(aid ? "star" : "pact", 0, 0, outer * 2.02, 0.37, -p * 0.61);
      c.globalAlpha = 1;
      c.strokeStyle = deep;
      c.lineWidth = 8;
      c.stroke();
      const r = outer - 7;
      c.beginPath();
      c.arc(0, 0, r, -pi / 2, tau * p - pi / 2);
      c.strokeStyle = "#fff2bc";
      c.lineWidth = 5;
      c.stroke();
      if (!calm) glint(r * Math.sin(tau * p), -r * Math.cos(tau * p), 21, "#fffecd", p * tau);
    }
    c.restore();
  }

  // 召援减伤使用实际层数。半血破晓与冲锋铁衣各保留一处小型持续标志。
  function passive(u, pose, t) {
    if (!u.big) return;
    const { x, y, h } = pose;
    const phase = calm ? 0 : t * 0.053;
    if (u.code === "B2") {
      const count = Math.min(3, Math.round((u.reduction || 0) / 0.05));
      for (let i = 0; i < count; i++) {
        const a = phase + tau * i / count;
        tile("bulwark", x + Math.cos(a) * h * 0.57, y - h * (0.21 + Math.sin(a) * 0.14), h * 0.33, 0.92, 0.23 * Math.cos(a));
      }
    } else if (u.code === "B3" && u.dawn) {
      tile("corona", x, y - h * 0.77, h * 1.12, 0.69, -phase * 0.29);
    } else if (u.code === "B1" && u.sh?.some((z) => z.name === bossPassives.B1[0] && z.n > 0)) {
      tile("bulwark", x - pose.face * h * 0.35, y - h * 0.43, h * 0.96, 0.82);
    }
  }
  function channel(u, pose, t) {
    const { x, y, h, charge, age, z } = pose;
    const warning = charge && b.warnings.find((w) => w.id === u.id && w.code !== "path");
    const k = warning ? warning.code : z?.skill;
    const f = charge || 1 - age / 15;
    const ink = pigment(k);
    const r = h * (0.65 + 0.21 * (1 - f)), a = sat(f * 1.85);
    halo(x, y, r * 1.32, ink[0], a * 0.62, 0.44);
    seal(x, y, r, -t * 0.081, a);
    if (u.elite || u.boss) orbit(x, y, r, t * 0.27, 0.44, ink, a, 6);
    if (!charge) return;
    const width = h * (0.47 + out(f) * 0.54);
    const sy = y - h * (1.05 + 0.36 * f);
    halo(x, sy, width * 0.68, "#260623", f * 0.82);
    tile(enemyCrests[k] || "gaze", x, sy, width, a, 0, width, pose.face);
    for (let i = 0; i < 5; i++) {
      const angle = tau * i / 5 + f * 3.4;
      const d = width * (1.05 - 0.9 * f);
      glint(x + Math.cos(angle) * d, sy + Math.sin(angle) * d, (11 + f * 5) * battleScale, ink[2], angle);
    }
    flash(x, sy, width * 0.49, ink, sat(4 * f - 3));
  }
  // 主招式的大型幻象在预警和单位后层。线段终点允许在屏幕外，演出中心仍留在场内。
  function apparition(z, u, x, y, xx, yy, p, ink) {
    const k = z.skill, key = enemyCrests[k];
    if (!key) return;
    const a = pulse(p), f = out(p * 1.54), dir = xx === x ? -1 : Math.sign(xx - x);
    const w = (u.big ? 392 : u.boss ? 306 : 203) * (0.71 + 0.29 * out(p * 3));
    const high = Math.max(292 / battleScale, y - w * 0.37 - 64 * p);
    const tx = frameLimit(xx, 115, 785), ty = frameLimit(yy, 360, 1220);
    if (key === "wolf" || key === "dragon") {
      // 本体有倾角，留出鼻尖与飞散颗粒的宽度。冰龙沿射线俯冲到场内的中段。
      const reach = key === "dragon" ? 0.62 : 0.88;
      const margin = w * 0.54 + 12;
      const px = clamp(x - dir * 92 * (1 - f) + (tx - x) * reach * f, margin, 900 / battleScale - margin);
      const py = frameLimit(y + (ty - y) * f * (key === "dragon" ? 0.23 : 0.64) - w * 0.38 -
        78 * Math.sin(pi * p), 302, 1250);
      halo(px, py, w * 0.69, "#1b0c2c", a * 0.76);
      tile(key, px, py, w, a, dir * (p - 0.28) * 0.6, w, dir);
      scatter(px - dir * 97, py, p, 134, ink, 14, z.t, -0.69, dir === 1 ? pi : 0, 2);
    } else if (key === "oracle" || k === "破晓") {
      const dawn = k === "破晓";
      tile(dawn ? "corona" : "eclipse", x, high, w * 1.13, a, -p * 1.63);
      tile(dawn ? "wings" : "raven", x, high + 34, w * 1.52, a * 0.87);
      if (!dawn) tile("oracle", x, high, w * 0.72, a);
      flash(x, high, w * 0.38, ink, pulse((p - 0.15) * 2.6), -0.13);
    } else if (k === "铁索围城") {
      tile("pact", x, high, w * 0.94, a, -p * 2.5);
      tile("bulwark", x, high - 29, w * 0.66, a);
    } else if (key === "gate") {
      tile("gate", x, high + 66, w, a);
      tile("pact", x, high + 47, w * 0.71, a, -p * 4.6);
      scatter(x, high + 59, p, w * 0.62, ink, 21, z.t, -0.62);
    } else if (key === "hammer" || key === "storm" || key === "asteroid" || key === "lance") {
      tile(key === "hammer" ? "bulwark" : key === "lance" ? "wolf" : "raven", x, high, w, a * 0.91, 0, w, dir);
    } else {
      const turn = key === "wind" || key === "cleave" || key === "disc" || key === "corona";
      tile(key, x, high, w, a, turn ? p * 5.9 : 0, w, dir);
      scatter(x, high, p, w * 0.61, ink, 14, z.t, -0.55);
    }
  }
  // 链头始终顺着张力方向。链节在钩爪后收起，钩尖靠近目标时迸出火花。
  function chain(x, y, angle, dist, size, glow) {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    const stop = Math.max(0, dist - size * 0.32);
    for (let i = 0; i < stop; i += 18) {
      c.beginPath();
      c.ellipse(i, 0, 12, (i / 18) % 2 ? 3.4 : 6.8, 0, 0, tau);
      c.strokeStyle = "#392337";
      c.lineWidth = 7;
      c.stroke();
      c.strokeStyle = "#ffc67a";
      c.lineWidth = 3.6;
      c.stroke();
    }
    halo(dist, 0, size * 0.52, "#d64414", 0.56);
    tile("hook", dist, 0, size);
    flash(dist + size * 0.34, 0, 42, battleInks.amber, glow, 0.75);
    c.restore();
  }
  // 弹道取发招当步的起止点。拖钩先射出再卷回，飞轮在两次伤害之间保留在落点。
  function shot(sprite, x, y, xx, yy, p, ink, w, bend = 0, spin = 0) {
    if (p < 0 || p >= 1) return;
    const q = calm ? 0.87 : sat(p * 2.8);
    const dx = xx - x, dy = yy - y, d = Math.hypot(dx, dy) || 1;
    const path = (v) => {
      const arc = 4 * bend * v * (1 - v) / d;
      return [x + dx * v - dy * arc, y + dy * v + dx * arc];
    };
    const [tx, ty] = path(q);
    const angle = Math.atan2(dy, dx) + Math.atan2(bend * 4 * (1 - 2 * q), d);
    const stationary = ["disc", "bat", "basalt", "wind", "talons", "tide"].includes(sprite);
    const shift = stationary ? 0 : w * 0.31;
    const a = sat((1 - p) * 1.88);
    ribbon(path, q, Math.min(q, a), w * 0.085, ink, a);
    tile(sprite, tx - shift * Math.cos(angle), ty - shift * Math.sin(angle), w, a,
      (stationary ? 0 : angle) + (calm ? 0 : spin * p));
    flash(tx, ty, w * 0.28, ink, pulse(p * 1.4), angle);
  }
  function smash(x, y, p, r, ink, seed) {
    const hit = sat((p - 0.16) * 1.85);
    const drop = sat(p * 6) ** 2;
    tile("hammer", x, y - r * (1.27 - 0.92 * drop), r, 1 - hit, 0.86 * (1 - drop) - hit * 0.31);
    if (!hit) return;
    tile("basalt", x, y - r * 0.13, r * (0.47 + out(hit * 3) * 0.66), pulse(hit), 0, r * 0.68);
    flash(x, y, r * 0.57, ink, (1 - hit) ** 3, -0.1);
    scatter(x, y, hit, r * 0.78, ink, 14, seed, 0.86, -pi / 2, 3.2);
  }
  // 普攻使用短促弹道，保留大面积幻象给真正的战技和预警招式。
  const weapons = {
    E03: ["basalt", "amber"], E08: ["comet", "flame"], E12: ["volt", "dusk"],
    E19: ["lance", "flame"], E20: ["miasma", "toxin"], E21: ["icicle", "frost"],
    E22: ["volt", "frost"], E27: ["orb", "dusk"], E28: ["disc", "flame"],
  };
  function attack(u, x, y, xx, yy, p) {
    const weapon = weapons[u.code];
    if (!weapon) return false;
    const [sprite, tint] = weapon;
    const arc = sprite === "basalt" || sprite === "comet";
    const spin = sprite === "disc" || sprite === "basalt";
    shot(sprite, x, y, xx, yy, calm ? 0.35 : p * 1.76, battleInks[tint], spin ? 86 : 126,
      arc ? -62 : spin ? 23 : 0, spin ? 5 : 0);
    return true;
  }
  function cast(z, u, x, y, xx, yy, p, ink) {
    const k = z.skill, a = pulse(p), f = out(p * 3);
    const dir = Math.atan2(yy - y, xx - x), d = Math.hypot(xx - x, yy - y);
    const scale = u.big ? 1.4 : u.boss ? 1.23 : u.elite ? 1.14 : 1;
    const size = 148 * scale;
    switch (k) {
      case "急袭":
      case "穿身":
      case "侧闪": {
        const side = k === "侧闪";
        shot(side ? "talons" : "lance", x, y, xx, yy, p * 1.66, ink, size * 1.18, side ? -48 : 0);
        tile(side ? "raven" : "cleave", xx, yy, size * 1.43, pulse(p * 1.72), side ? 0 : dir + 1.7 + f * 2.1);
        break;
      }
      case "追刃":
      case "破甲":
        tile(k === "追刃" ? "talons" : "fracture", xx, yy, size * (0.65 + f * 0.62), pulse(p * 1.58), -0.42 + f * 0.39);
        scatter(xx, yy, p, size * 0.85, ink, 11, z.t, 0.71, dir, 3.4);
        break;
      case "标记":
        tile("gaze", xx, yy - 29 - p * 39, size * (1.42 - f * 0.64), a);
        flash(xx, yy - 56, 53, ink, pulse((p - 0.18) * 2));
        break;
      case "盾推":
        tile("bulwark", x + (xx - x) * f, y + (yy - y) * f, size, pulse(p * 1.64), 0.21 * Math.sin(dir));
        tile("talons", xx, yy, size, pulse((p - 0.08) * 1.67), dir);
        break;
      case "凿击":
      case "震地":
      case "quake":
        smash(k === "凿击" ? xx : x, (k === "凿击" ? yy : y) + 46, p, size * (k === "凿击" ? 1.2 : 1.55), ink, z.t);
        break;
      case "碎石":
      case "E08":
        shot("basalt", x, y, xx, yy, p * 1.9, ink, 108, -109, 5.5);
        tile("basalt", xx, yy + 23, 257, pulse((p - 0.14) * 1.58));
        break;
      case "架盾":
      case "授旗":
      case "鼓舞":
      case "号角":
        if (k !== "架盾") tile("banner", x + size * 0.29, y - 99 + (1 - f) * 86, size * 1.13, a, 0.09 * Math.sin(p * tau));
        if (k === "架盾" && d > 18) shot("lance", x, y, xx, yy, p * 1.52, ink, 98, -38);
        break;
      case "净泉":
      case "回春":
      case "医治":
        if (k !== "净泉" && !u.boss) tile("stag", x, y - size * 0.64, size * 1.24, a, 0, size * 1.24, xx < x ? -1 : 1);
        if (d > 18) shot("tide", x, y, xx, yy, p * 1.37, ink, 109, -56);
        break;
      case "绊索":
      case "拖钩": {
        const hook = k === "拖钩";
        const end = z.pull ? sat(gap(z, z.pull) / Math.max(0.01, Math.hypot(z.dx - z.x, z.dy - z.y))) : 1;
        const q = sat(p / 0.11) * (1 - (1 - end) * sat((p - 0.11) / 0.34)) *
          (hook ? sat(1 - (p - 0.45) * 4) : 1);
        if (p < 0.74 && d > 1) {
          c.save();
          c.globalAlpha *= sat((0.74 - p) * 4);
          chain(x, y, dir, q * d, 114, pulse((p - 0.1) * 5));
          c.restore();
        }
        if (!hook) tile("roots", xx, yy + 21, size * 1.16, pulse((p - 0.11) * 1.15));
        break;
      }
      case "冰锥":
      case "缓击":
        shot("icicle", x, y, xx, yy, p * 2.4, ink, k === "冰锥" ? 196 : 116);
        tile(k === "冰锥" ? "glacier" : "shatter", xx, yy + 32, size * 1.07, pulse((p - 0.1) * 1.4));
        break;
      case "汲能":
        tile("bat", xx, yy - 51 - f * 56, size * 1.18, pulse(p * 1.63));
        for (let side = -1; side <= 1; side++) {
          const phase = (p - 0.09 - 0.052 * (side + 1)) * 1.28;
          if (phase < 0 || phase >= 1) continue;
          const path = (v) => [xx + v * (x - xx) + Math.sin(v * pi) * side * 44,
            yy + v * (y - yy) + Math.sin(v * pi) * (side * 72 - 30)];
          ribbon(path, phase, Math.min(phase, 0.58), 13, ink, a);
          flash(...path(phase), 27, ink, a);
        }
        break;
      case "雷印":
        tile("storm", xx, yy - 87, size * 1.67, pulse(p * 1.74));
        tile("oracle", xx, yy - 63, 103, pulse((p - 0.21) * 1.36));
        break;
      case "灯咒":
      case "引灯渡火":
        tile("lantern", xx + Math.sin(p * 5) * 14, yy - 158 + f * 73, size, a, (1 - p) * 0.36 * Math.sin(8 * p));
        tile(k === "灯咒" ? "shock" : "eruption", xx, yy + 11, size * 1.25, pulse((p - 0.13) * 1.64));
        break;
      case "火油":
      case "毒雾":
        shot(k === "火油" ? "comet" : "orb", x, y, xx, yy, p * 1.95, ink, 137, -74);
        break;
      case "掘地":
        for (let i = 0; i < 5; i++) {
          const q = i / 4, s = (p - q * 0.32) * 1.8;
          tile("rubble", x + (xx - x) * q, y + (yy - y) * q + 55, 118, pulse(s));
        }
        tile("basalt", xx, yy + 15, 178, pulse((p - 0.24) * 1.34));
        break;
      case "S3":
      case "影缚钉":
        tile("talons", xx, yy, 247, pulse(p * 1.87), dir - 0.43);
        tile("cleave", xx, yy, 245, pulse((p - 0.09) * 1.63), dir + pi + f);
        break;
      case "B1":
        tile("talons", frameLimit(xx, 86, 814), frameLimit(yy, 230, 1365), 253, pulse((p - 0.1) * 1.57), dir);
        break;
      case "S4":
        tile("tide", x, y + 40, 239, a, p * 0.42);
        break;
      case "S2":
      case "盾墙反震":
        tile("bulwark", x, y + 26, 199, a * 0.74);
        break;
      case "B3":
      case "星轨二重奏":
        shot("asteroid", xx - 147, yy - 333, xx, yy, p * 1.98, ink, 259);
        tile("shock", xx, yy + 21, 247, pulse((p - 0.11) * 1.62));
        break;
    }
  }
  // 只替换有独立表现的弹道。护盾、治疗和受伤事件仍由各自的实际受益者播放。
  function line(z, x, y, xx, yy, p, ink) {
    const k = z.skill, kind = z.k;
    if (kind === "throw" && k === "回旋") {
      const back = z.source == null && z.target != null;
      const q = back ? sat(p * 1.8) : out(p * 2.7);
      const path = (v) => [x + (xx - x) * v, y + (yy - y) * v + (back ? 1 : -1) * Math.sin(v * pi) * 38];
      ribbon(path, q, Math.min(q, 0.65), 11, ink, 0.91);
      tile("disc", ...path(q), 138, 1, p * 9);
      return true;
    }
    if (k === "拖钩" || k === "绊索" || k === "缓击" || k === "冰锥" || k === "雷印" || k === "灯咒" || k === "汲能") return true;
    if (k === "连射" || k === "追刃") {
      const offset = k === "连射" && z.len !== 8 ? 0.16 : 0;
      shot(k === "追刃" ? "cleave" : "lance", x, y, xx, yy, p - offset, ink, 151, offset ? 36 : -33);
      return true;
    }
    if (kind === "bolt" && (k === "雷弧" || k === "磁轨弹射" || k === "path")) {
      const q = p - (z.jump || 0) * 0.069;
      if (q < 0) return true;
      const angle = Math.atan2(yy - y, xx - x), d = Math.hypot(xx - x, yy - y);
      const n = Math.max(1, Math.ceil(d / 280));
      for (let i = 0; i < n; i++) {
        const s = (i + 0.5) / n;
        tile("volt", x + (xx - x) * s, y + (yy - y) * s, d / n + 49, sat((0.79 - q) * 2),
          angle, 197 + 48 * Math.sin(q * 27 + i), 1);
      }
      tile("shock", xx, yy, 181, pulse(q * 1.36));
      flash(xx, yy, 77, ink, sat(1 - 2.4 * q), angle);
      return true;
    }
    if (kind === "blade" || kind === "pierce" || k === "霜脊冰棱" || k === "星轨二重奏") {
      const sign = k === "path" ? fields[b.map] : enemyCrests[k];
      if (!sign) return false;
      const shotKey = k === "剪锋" || k === "sweep" ? "cleave" : k === "B1" ? "wolf" :
        k === "霜脊冰棱" || k === "碎晶回响" || k === "path" && b.map === 7 ? "icicle" : sign;
      const d = Math.hypot(xx - x, yy - y);
      const count = Math.min(7, Math.floor(d / 158));
      const q = sat(p * 2.63);
      const direction = Math.atan2(yy - y, xx - x);
      const path = (v) => [x + (xx - x) * v, y + (yy - y) * v];
      ribbon(path, q, Math.min(q, 0.73), k === "B1" ? 44 : 19, ink, 1);
      if (shotKey === "cleave") {
        // 两翼的锋线相交，刃头扫过后，仅余两道弯曲的细尾迹。
        const side = x > xx ? -1 : 1;
        for (const n of [1, 2]) {
          const streak = (v) => {
            const offset = side * (n === 1 ? 28 : -15) * Math.sin(v * pi);
            return [x + (xx - x) * v - Math.sin(direction) * offset,
              y + (yy - y) * v + Math.cos(direction) * offset];
          };
          ribbon(streak, q, Math.min(q, 0.68), 9 / n, battleInks.rose, 0.95);
          const tip = sat(q - (n - 1) * 0.115);
          tile("cleave", ...streak(tip), n === 1 ? 253 : 168, n === 1 ? 1 : 0.56,
            direction + pi + side * (p - 0.3) * 1.7);
        }
        if (!calm) {
          const step = sat(p / 0.53);
          scatter(...path(step), step, 122, ink, 9, z.t, 0.29, direction + pi, 1.75);
        }
        return true;
      }
      for (let i = 0; i < count; i++) {
        const step = (i + 0.45) / count;
        const a = pulse((p - step * 0.29) * 1.61);
        if (shotKey === "wolf") tile("talons", ...path(step), 159, a, direction);
        else if (shotKey === "icicle") {
          tile("glacier", ...path(step), 166, a, direction + pi / 2);
          tile("shatter", ...path(step), 137, a, direction);
        }
        else if (shotKey === "wind")
          tile(shotKey, ...path(step), 159, a, direction + pi + p * 3);
        else glint(...path(step), 55 * a, ink[2], direction + 0.36, 0.46);
      }
      tile(shotKey, ...path(q), k === "B1" ? 298 : 207, 1, direction + (shotKey === "wind" ? pi : 0));
      return true;
    }
    return false;
  }
  function field(key, r, p, ink, seed) {
    const a = pulse(p);
    if (key === "asteroid") {
      shot(key, 154, -366, 0, 0, p * 1.7, ink, r * 2.31);
      tile("shock", 0, 0, 2.27 * r, pulse((p - 0.11) * 1.41));
    } else if (key === "miasma") {
      for (let i = 0; i < 3; i++) {
        const phi = i * 2.094 + p;
        tile(key, r * 0.38 * Math.cos(phi), r * 0.21 * Math.sin(phi) - 36 * p, r * 1.39, 0.78 * a, i * 1.6 + p * 0.61);
      }
    } else if (key === "lantern") {
      tile("oracle", 0, -r * 0.5, 1.46 * r, a);
      tile(key, 0, -r * 0.79, r, a, 0.16 * Math.sin(p * tau));
    } else {
      tile(key, 0, -r * 0.26, r * (1.04 + out(p * 2) * 0.96), a, key === "wind" ? p * tau : 0);
    }
    scatter(0, 0, p, r, ink, 10, seed, -0.37);
  }
  function zone(z, t) {
    const r = z.r * 100, phase = calm ? 0 : (t - z.start) * 0.084;
    const water = b.map === 2, ink = water ? battleInks.river : battleInks.toxin;
    c.save();
    c.translate(z.z.x * 100, layout.y(z.z.y));
    c.scale(1, layout.row / 100);
    c.beginPath();
    c.arc(0, 0, r, 0, tau);
    c.clip();
    c.fillStyle = ink[0] + "56";
    c.fill();
    tile(water ? "tide" : "miasma", 0, 0, 2.25 * r, 0.62, phase * 0.31);
    orbit(0, 0, r * 0.94, phase, 1, ink, 0.8);
    c.restore();
  }
  function area(z, from, p, ink) {
    const k = z.skill, a = pulse(p);
    const r = typeof z.text === "number" ? 100 * z.text / battleScale : 82;
    if (k === "path" && z.k === "ring") {
      field(fields[b.map], r, p, ink, z.t);
    } else if (z.k === "roar" && k === "铁索围城") {
      const pull = out(p * 1.63);
      tile("rubble", 0, 0, r * 2, a);
      tile("pact", 0, 0, r * 2.1, a * 0.76, p * 0.43, r * 1.87);
      for (let i = 0; i < 6; i++) {
        const angle = (i + 0.5) * tau / 6;
        const end = r * (0.57 + 0.39 * pull);
        chain(Math.cos(angle) * end, Math.sin(angle) * end, angle + pi,
          end - r * (0.51 - 0.18 * pull), 128, pulse((p - 0.29) * 3.4));
      }
      scatter(0, 0, (p - 0.25) * 1.33, r * 0.84, ink, 16, z.t, -0.32);
    } else if (k === "掘地" && z.k === "ring") {
      tile("rubble", 0, 0, 228, a);
    } else if (k === "援军" && z.k === "mist") {
      tile("pact", 0, 49, 181, a, p * 4.7, 84);
      scatter(0, 54, p, 131, battleInks.flame, 12, z.t, -0.92);
    } else if (z.k === "hymn" && (from?.enemy || k === "鼓舞" || k === "号角")) {
      const dawn = from?.dawn && from.code === "B3";
      if (k === "战旗") tile("banner", 36, -143, 185, a, -0.12);
      if (dawn) tile("corona", 0, -r * 0.42, 2.33 * r, a, p * 1.56);
      else seal(0, 0, r, p, a * 0.84);
      for (let i = 0; i < 2; i++) orbit(0, 0, r * out(p * 1.82), p * 5 + i * pi, 0.78, ink, a, 10);
      scatter(0, 0, p, r, ink, 14, z.t, -0.72);
    } else if (z.k === "annulus") {
      const gap = z.inner * 100 / battleScale;
      c.scale(1, layout.row / 100);
      c.beginPath();
      c.arc(0, 0, r, 0, tau);
      c.moveTo(gap, 0);
      c.arc(0, 0, gap, 0, tau);
      c.clip("evenodd");
      const wind = k === "逆风眼";
      const radius = wind ? r - (r - gap) * p : gap + (r - gap) * out(p);
      const g = c.createRadialGradient(0, 0, gap, 0, 0, r);
      g.addColorStop(0, ink[2]);
      g.addColorStop(0.07, ink[0] + "ab");
      g.addColorStop(0.87, ink[1] + "62");
      g.addColorStop(1, ink[2]);
      c.fillStyle = g;
      c.fillRect(-r, -r, 2 * r, 2 * r);
      if (!wind) tile("pact", 0, 0, r * 2.16, 0.79, -p);
      for (let i = 0; i < 5; i++) {
        const phase = tau * i / 5 + p * (wind ? 3.1 : 1.1);
        tile(wind ? "wind" : "asteroid", Math.cos(phase) * radius, Math.sin(phase) * radius,
          r * 0.69, a, phase + (wind ? pi : 1.57));
        orbit(0, 0, radius, phase, 1, ink, a, 7);
      }
    } else if (z.k === "mist" && k === "雾铃汲水") {
      field("tide", r, p, ink, z.t);
    } else if (z.k === "whirl" && k === "旋斩") {
      const w = r * (1.18 + 0.85 * out(p * 2.88));
      tile("disc", 0, 0, w, a * 0.82, p * 7.58);
      tile("cleave", 0, 0, w, a, -p * 7.28);
      scatter(0, 0, p, r * 1.18, ink, 14, z.t, -0.26);
    } else if (z.k === "curse" && k === "灯咒") {
      tile("lantern", 0, -97 - 43 * p, 128, a);
      scatter(0, -48, p, 76, battleInks.dusk, 7, z.t, -0.87);
    } else if (z.k === "roar" && k === "重锤") {
      smash(0, 0, p, 164, battleInks.amber, z.t);
    } else if (z.k === "shield" && from?.enemy) {
      tile("bulwark", 0, 18 - p * 42, from.boss ? 154 : 129, a);
      if (k === "授旗") tile("banner", 49, -72, 113, a);
      orbit(0, 28, r, p * tau, 0.44, ink, a);
    } else if (z.k === "heal" && from?.enemy) {
      tile(k === "汲能" ? "bat" : "tide", 0, 43 - p * 34, 135, a);
      scatter(0, 39, p, 95, k === "汲能" ? battleInks.rose : battleInks.leaf, 9, z.t, -0.84);
    } else if (z.k === "poison" && (k === "毒雾" || k === "腐花绽放" || k === "缠根")) {
      field(k === "缠根" ? "roots" : "miasma", r, p, ink, z.t);
    } else if (z.k === "snare" && k === "缠根") {
      tile("roots", 0, -42, 143, a);
    } else if (z.k === "burn" && (k === "E15" || k === "火油")) {
      tile("spiral", 0, 43, r * 1.84, a, 0.27);
      field("eruption", r, p, ink, z.t);
    } else if (z.k === "starfall" && (k === "E08" || k === "B3")) {
      const stone = k === "E08";
      tile(stone ? "rubble" : "pact", 0, 56, r * 2.16, a, stone ? 0 : p, r * 1.45);
      if (!stone) tile("shock", 0, 0, r * 2.16, a);
      scatter(0, 0, p, r * 1.14, ink, 17, z.t, 0.67, -pi / 2, 3.71);
    } else return false;
    return true;
  }
  return { warning, zone, passive, channel, apparition, attack, cast, line, area };
}


// ui/battleEffects.js
// 战斗特效按地面、行动、命中分层。只读战斗快照，不消耗游戏随机数。
// 色板依次为暗边、主体、亮部。用暖白描边保持深浅地图上的对比度。
const battleInks = {
  amber: ["#a83914", "#ff9c24", "#ffe575"],
  flame: ["#9b1f25", "#ff5425", "#ffcb3f"],
  sun: ["#a05c13", "#ffc13a", "#fff699"],
  frost: ["#145bb8", "#4fd8ff", "#c5ffff"],
  river: ["#126c8f", "#27ddc7", "#b1ffef"],
  dusk: ["#59259f", "#b369ff", "#ffc2ff"],
  rose: ["#9e1f5b", "#ff618b", "#ffd2c6"],
  leaf: ["#216047", "#47d67a", "#deff8a"],
  toxin: ["#386328", "#a3cf28", "#f2fe74"],
};
const skillInk = {
  W0: "amber", W1: "amber", W2: "flame", W3: "dusk", P0: "sun", P1: "sun", P2: "sun", P3: "dusk",
  S0: "rose", S1: "rose", S2: "toxin", S3: "dusk", F0: "amber", F1: "amber", F2: "flame", F3: "river",
  R0: "sun", R1: "amber", R2: "river", R3: "frost", M0: "dusk", M1: "flame", M2: "frost", M3: "dusk",
  H0: "leaf", H1: "river", H2: "sun", H3: "frost", K0: "river", K1: "sun", K2: "dusk",
  火油: "flame", 毒雾: "toxin", 冰锥: "frost", 雷弧: "frost", 雷印: "dusk", 缠根: "leaf",
  汲能: "rose", 净泉: "river", 回春: "leaf", 灯咒: "dusk", 旋斩: "flame", 震地: "flame",
  疾风叶刃: "leaf", 雾铃汲水: "river", 双生流沙: "amber", 霜脊冰棱: "frost", 磁轨弹射: "dusk",
  腐花绽放: "toxin", 碎晶回响: "frost", 逆风眼: "river", 独幕聚光: "sun", 星轨二重奏: "dusk",
  回马枪: "amber", 盾墙反震: "sun", 影缚钉: "dusk", 引灯渡火: "flame", 合围猎哨: "rose",
  剪锋: "flame", 铁索围城: "amber", 日蚀光环: "dusk",
};
const effectInk = {
  heal: "leaf", grace: "leaf", shield: "sun", oath: "sun", shatter: "sun", block: "sun",
  burn: "flame", poison: "toxin", venom: "toxin", frost: "frost", bolt: "frost", blade: "amber",
  spark: "dusk", curse: "dusk", bless: "sun", night: "dusk", dawn: "sun", hymn: "leaf", mist: "dusk",
  meteor: "flame", snow: "frost", roar: "flame", wave: "river", annulus: "rose",
};
function combatInk(z, enemy) {
  if (z.element) return z.element === "火焰剑" ? battleInks.flame : z.element === "冰冻剑" ? battleInks.frost : battleInks.dusk;
  if (z.blocked || z.k === "shatter" || z.k === "shield" || z.k === "block") return battleInks.sun;
  if (z.k === "heal" || z.k === "grace") return battleInks.leaf;
  if (enemy && enemyTints[z.skill]) return battleInks[enemyTints[z.skill]];
  if (z.k === "bolt" && skillInk[z.skill] && z.skill !== "雷弧") return battleInks[skillInk[z.skill]];
  if (z.k === "burn" || z.k === "poison" || z.k === "frost" || z.k === "bolt") return battleInks[effectInk[z.k]];
  if (!enemy && skillInk[z.skill]) return battleInks[skillInk[z.skill]];
  if (z.kind === "support") return battleInks.leaf;
  return battleInks[skillInk[z.skill] || effectInk[z.k] ||
    (z.damage === "magic" || z.kind === "magic" ? "dusk" : enemy ? "flame" : "amber")];
}

function battleEffects(c, b, calm, signs, art = battleSkillArt(c, calm), layout = battleLayout(b)) {
  const { assets, tau, sat, out, pulse, noise, tile, halo, glint, flash, scatter, ribbon, orbit, seal } = art;
  const foe = enemyEffects(c, b, calm, art, layout);
  // 在立绘的局部尺寸下绘制特效。起止点先除以缩放比，保证弹道不会越过目标。
  const fxX = (x, u) => layout.actorX(x * 100, u) / battleScale;
  const fxY = (y, u) => layout.center(y, u) / battleScale;
  const pi = Math.PI;
  const lines = new Set(["arrow", "slash", "spark", "grace", "oath", "wave", "pierce", "blade", "venom", "throw", "bolt"]);
  const hits = new Set(["crit", "hit", "shatter", "block"]);
  const groundEffects = new Set(["annulus", "ring", "roar", "hymn", "snare"]);
  const warm = (ink) => ink === battleInks.amber || ink === battleInks.flame || ink === battleInks.sun;
  const edge = (ink) => warm(ink) ? "flame" : ink === battleInks.frost ? "ice"
    : ink === battleInks.leaf || ink === battleInks.toxin || ink === battleInks.river ? "wind" : "void";
  const burst = (ink) => warm(ink) ? "spark" : edge(ink) === "void" ? "shock" : "shatter";
  let lead, busy;
  // 大招的背景光与召唤物位于单位及危险区下方。同帧按等阶、先后顺序选出唯一主角。
  function stage(t, chosen) {
    lead = null;
    busy = b.fx.length > 34;
    if (calm) return;
    let casts = 0;
    for (const z of b.fx) {
      if (z.k !== "pose" || z.kind === "attack" || z.kind === "follow" || t < z.t || t >= z.t + z.len) continue;
      casts++;
      if (!lead || z.rank > lead.rank || (z.rank === lead.rank && z.t < lead.t)) lead = z;
    }
    busy ||= casts >= 3;
    if (chosen) {
      const focal = b.fx.find(z => z.k === "pose" && z.t === chosen.t && z.source === chosen.u && z.skill === chosen.skill);
      if (focal) lead = focal;
      else if (lead && lead.source !== chosen.u) lead = null;
    }
    if (!lead || lead.rank < 2) return;
    const z = lead, u = fetchU(b, z.source), ink = combatInk(z, u?.enemy);
    const p = (t - z.t) / z.len, high = z.rank >= 3;
    const v = fetchU(b, z.target);
    const x = fxX(z.x, u), y = fxY(z.y, u);
    const xx = fxX(z.dx, v), yy = fxY(z.dy, v);
    const cx = x * battleScale * 0.45 + clamp(xx * battleScale, 0, 900) * 0.55;
    const cy = y * battleScale * 0.45 + clamp(yy * battleScale, 240, 1424) * 0.55;
    const a = pulse(p);
    c.save();
    const g = c.createRadialGradient(cx, cy, 22, cx, cy, 625);
    g.addColorStop(0, ink[0] + "50");
    g.addColorStop(0.56, warm(ink) ? "#341321d4" : "#080a31de");
    g.addColorStop(1, "#0c0b2bf2");
    c.fillStyle = g;
    c.globalAlpha = a * (chosen ? 0.18 : high ? 0.46 : 0.27);
    c.fillRect(0, 0, 900, 1560);
    c.globalAlpha = 1;
    halo(cx, cy, 425, ink[1], a * 0.26, 0.7);
    c.scale(battleScale, battleScale);
    if (u?.enemy) foe.apparition(z, u, x, y, xx, yy, p, ink);
    else if (high) apparition(z, x, y, xx, yy, p, ink);
    c.restore();
  }
  function apparition(z, x, y, xx, yy, p, ink) {
    const dir = xx < x ? -1 : 1, k = z.skill, a = pulse(p);
    const frost = k === "M2", flame = k === "W1" || k === "M1";
    const beast = k === "W2" || k === "F1" || k === "F2" || k === "F3";
    if (flame || frost || beast) {
      // 凤凰绕身升空，冰龙沿抛物线俯冲，拳魂在接触瞬间向前扑出。
      const key = frost ? "dragon" : beast ? "tiger" : "phoenix";
      const size = (beast ? 286 : 362) * (0.66 + 0.34 * out(p * 3));
      const fly = out(p * 1.04);
      const dest = k === "W1" || k === "W2" ? x + dir * 125 : xx;
      const px = (x - dir * 126) * (1 - fly) + dest * fly;
      const py = y + (yy - y) * fly - (beast ? 85 : 126) - Math.sin(pi * p) * (beast ? 48 : 82);
      const tilt = dir * ((frost ? 0.18 : -0.32) + p * (frost ? 0.69 : -0.36));
      halo(px, py, size * 0.74, "#1e1235", a * 0.77);
      tile(key, px, py, size, a, tilt, size, dir);
      scatter(px - dir * 60, py, p, 155, ink, busy ? 8 : 17, z.t, -0.62, dir > 0 ? pi : 0, 2.2);
    } else if ((z.kind === "support" && k !== "K2") || k === "P2" || k === "R1" || k === "R3") {
      const w = 300 + 132 * out(p * 3);
      if (k !== "H2") seal(x, y - 62, w * 0.82, ink, a * 0.7, p, 1);
      tile("wings", x, y - 66 - p * 72, w, a, 0, w * 0.82);
      for (let i = -2; i <= 2; i++) {
        const dx = i * 66;
        halo(x + dx, y - 163, 18 + 15 * noise(i), ink[2], a * 0.37, 9);
      }
    } else {
      const r = 244 + 64 * out(p * 4);
      tile("eclipse", x, y - 145 - p * 56, r, a, p * 1.7, r * 1.13);
      orbit(x, y - 145 - p * 56, r * 0.45, -p * 8, 0.82, ink, a, 7);
    }
  }
  function barrier(pose, t) {
    const { x, y, h, lift } = pose, r = h * 0.57 / battleScale;
    c.save();
    c.translate(x, y - lift - h * 0.43);
    c.scale(battleScale, battleScale);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, "#ffe99d00");
    g.addColorStop(0.76, "#ffbd2425");
    g.addColorStop(0.94, "#ffb53280");
    g.addColorStop(0.975, "#fffbb3ea");
    g.addColorStop(1, "#ffb32900");
    c.fillStyle = g;
    c.fillRect(-r, -r, r * 2, r * 2);
    orbit(0, 0, r * 0.965, t * 0.08 + x, 1, battleInks.sun, 0.93, 2);
    c.restore();
  }
  function ground(u, pose, t) {
    if (u.enemy) foe.passive(u, pose, t);
    if (calm) return;
    const { x, y, h, stride, gait, rig, charge, age, z } = pose;
    if (u.moving && (stride || rig.wheels || rig.floating)) {
      const f = (gait / pi) % 1;
      for (let i = 1; i <= (rig.heavy ? 5 : 3); i++) {
        const dx = x - pose.face * (f * i * 0.12 + 0.14) * h, dy = y - (5 + (i % 3) * f * 12) * battleScale;
        if (rig.floating) glint(dx, dy - 10 * battleScale, 7 * (1 - f) * battleScale, "#ffed97");
        else halo(dx, dy, (rig.heavy ? 24 : 15) * battleScale, "#fff2cb", 0.64 * (1 - f), 0.68);
      }
    }
    if (pose.draw && rig.style === "bow") {
      const tx = x + pose.face * h * 0.32;
      c.save();
      c.beginPath();
      c.moveTo(tx, y - h * 0.82);
      c.lineTo(tx - pose.face * h * (0.09 + pose.draw * 0.39), y - h * 0.54);
      c.lineTo(tx, y - h * 0.26);
      c.lineWidth = 2 * battleScale;
      c.strokeStyle = "#fff6ca";
      c.stroke();
      flash(tx, y - h * 0.54, 18 * battleScale, battleInks.sun, pose.draw);
      c.restore();
    }
    if (!charge && (!z || z.kind === "attack" || z.kind === "follow" || age >= 15)) return;
    if (u.enemy) return foe.channel(u, pose, t);
    const grade = charge ? Math.max(1, rank(u, u.casting?.id)) : z.rank;
    const ink = charge ? battleInks[skillInk[u.casting?.id]] || battleInks.sun : combatInk(z, false);
    const f = charge || 1 - age / 15, a = sat(f * 1.65);
    const size = h * (0.85 + 0.29 * grade + 0.5 * (1 - f));
    halo(x, y, size * 0.59, ink[0], a * 0.76, 0.4);
    seal(x, y, size, ink, a, t * 0.085);
    if (grade > 1) orbit(x, y, size * 0.5, -t * 0.36, 0.39, ink, a);
    if (charge) {
      for (let i = 0; i < grade + 2; i++) {
        const phase = i * tau / (grade + 2) + charge * 2.8;
        glint(x + Math.cos(phase) * h * (1 - f), y - h * (0.6 + Math.sin(phase) * (1 - f) * 0.8), 12 * a * battleScale, ink[2], phase);
      }
      flash(x + pose.face * h * 0.24, y - h * 0.62, 0.42 * h, ink, f);
    }
  }
  // 光束核心以垂直于射线的方向衰减，即使终点超出屏幕，起点仍有清晰的出膛高光。
  function ray(kind, pos, p, ink, grade) {
    const wave = kind === "wave";
    const w = (wave ? 48 : 12) + grade * 5;
    const light = c.createLinearGradient(0, -w, 0, w);
    for (const [stop, color] of [[0, ink[0] + "00"], [0.28, ink[1] + "b0"], [0.46, ink[2]],
      [0.5, "#ffffff"], [0.54, ink[2]], [0.72, ink[1] + "b0"], [1, ink[0] + "00"]]) light.addColorStop(stop, color);
    c.fillStyle = light;
    c.fillRect(0, -w, pos, w * 2);
    const n = Math.max(1, Math.ceil(pos / 212));
    for (let i = 0; i < n; i++) {
      const path = (v) => [(i + v) * pos / n, Math.sin(tau * v - p * 21) * w * (0.54 + grade * 0.05)];
      ribbon(path, 1, 1, 6, ink, 0.86);
      if (grade > 1) ribbon((v) => [path(v)[0], -path(v)[1]], 1, 1, 3, ink, 0.97);
      if (wave) tile("arrow", (i + (p * 3 % 1)) * pos / n, 0, 226, 0.76);
    }
    if (wave) {
      tile("shatter", 27, 0, 194, 0.87);
      flash(27, 0, 97, ink, 1 - p);
    }
    if (kind === "blade") tile(edge(ink), pos, 0, 174, 0.9, pi);
    else tile(wave ? "shatter" : "arrow", pos - 56, 0, 224, 1);
    flash(pos, 0, 75, ink, 1 - p, 0);
  }
  // 局部坐标的正 X 轴指向目标。命中后弹头消失，拖尾继续收向接触点。
  function trace(kind, x, y, xx, yy, p, ink, grade, seed, swing = 1, arc = 0) {
    const len = Math.hypot(xx - x, yy - y);
    const q = calm ? 1 : sat(p * (grade ? 4.5 : 4.9));
    const fade = calm ? 0.68 : sat((0.8 - p) * 2);
    if (fade <= 0) return;
    c.save();
    c.translate(x, y);
    c.rotate(Math.atan2(yy - y, xx - x));
    c.globalAlpha *= fade;
    if (kind === "bolt") {
      const count = 2 + Math.ceil(len / 40);
      const step = len / count;
      c.beginPath();
      c.moveTo(0, 0);
      for (let i = 1; i < count; i++) {
        const y = 44 * (noise(seed + i * 11 + (calm ? 0 : Math.floor(p * 8))) - 0.5);
        c.lineTo(i * step, y);
        if (!calm && i % 3 === 0) {
          c.lineTo(i * step + 19, y * 1.6);
          c.lineTo(i * step + 39, y * 3.2);
          c.moveTo(i * step, y);
        }
      }
      c.lineTo(len, 0);
      c.strokeStyle = ink[1] + "90";
      c.lineWidth = 12;
      c.stroke();
      c.strokeStyle = "#f8ffff";
      c.lineWidth = 3.2;
      c.stroke();
      tile("shock", len, 0, 126 + 26 * grade, 0.9);
    } else if (["sword", "knife", "slash", "smash", "fist", "spear", "staff"].includes(kind)) {
      c.scale(1, swing);
      const size = (kind === "knife" ? 124 : kind === "smash" ? 206 : 166) + 26 * grade;
      const f = calm ? 0.5 : out(p * 1.8);
      if (kind === "spear" || kind === "fist" || kind === "smash") {
        const pos = Math.max(len, 55) * out(q);
        ribbon((v) => [v * pos, 0], 1, 1, kind === "spear" ? 7 : 24, ink, 0.98);
        tile(kind === "smash" ? "eruption" : "spark", pos, 0, size, 0.94, kind === "smash" ? 1.1 : 0.3);
        flash(pos, 0, size * 0.33, ink, 1 - f, 0);
      } else {
        const cx = Math.min(len, 44) + 16 * grade;
        tile(edge(ink), cx + 26 * f, 0, size, 0.98, pi + (f - 0.45) * 1.95);
        if (grade >= 2) tile(edge(ink), cx + 26, 0, size * 0.84, sat(p * 5), pi - f * 1.84 + 0.76, size, 1);
        if (grade === 3) tile("spark", len, 0, size * 1.2, pulse(p * 1.5), -0.24);
      }
    } else if (kind === "blade" || kind === "wave" || kind === "pierce") {
      ray(kind, len * q, calm ? 0.5 : p, ink, grade);
      if (kind === "blade" && !calm && (ink === battleInks.frost || ink === battleInks.leaf)) {
        for (let i = 0; i < 5; i++) {
          const f = sat(p * 2.1 - i * 0.081);
          tile(ink === battleInks.frost ? "glacier" : "wind", (i + 0.5) * len / 5, 0, 159, pulse(f), pi * f);
        }
      }
    } else {
      const heal = kind === "grace" || kind === "oath";
      const arch = kind === "stone" || kind === "throw" || heal ? Math.min(112, len * 0.24) : arc;
      const path = (v) => [len * v, -4 * arch * v * (1 - v)];
      const [tx, ty] = path(q);
      const a = Math.atan2(4 * arch * (2 * q - 1), len);
      const key = kind === "arrow" ? "arrow" : kind === "stone" ? "comet" : kind === "throw" ? "star"
        : heal ? "bloom" : kind === "venom" ? "wind" : "orb";
      const size = (heal ? 54 : key === "star" || key === "wind" ? 86 : 139) + grade * 15;
      const trail = sat(q - Math.max(0, p - 0.15) * 1.55);
      ribbon(path, q, trail, 6 + 2 * grade, ink, 0.9);
      if (grade > 1) ribbon((v) => [v * len, path(v)[1] + Math.sin(v * tau + p * 8) * 18], q, trail, 3, ink, 0.8);
      const shift = ["arrow", "comet", "orb"].includes(key) ? 0.33 * size : 0;
      tile(key, tx - Math.cos(a) * shift, ty - Math.sin(a) * shift, size, sat((0.47 - p) * 5),
        a + (shift || calm ? 0 : p * 10));
      flash(tx, ty, size * 0.24, ink, 1 - p, a);
    }
    c.restore();
  }
  function gesture(z, u, x, y, xx, yy, p, ink) {
    if (!u || z.kind === "follow") return;
    const { skill: k, rank: grade } = z;
    if (z.kind === "attack") {
      if (!z.weapon) return;
      if (u.enemy && foe.attack(u, x, y, xx, yy, p)) return;
      const style = battleRig(u, b.map).style;
      const kind = style === "stone" ? "stone" : style === "disc" ? "throw"
        : z.weapon === "slash" ? style : z.weapon;
      trace(kind, x, y, xx, yy, p, z.weapon === "spark" ? battleInks.dusk : ink, 0, z.t, z.swing);
      return;
    }
    const r = u.big ? 124 : 72;
    const a = pulse(p);
    if (u.enemy) foe.cast(z, u, x, y, xx, yy, calm ? 0.3 : p, ink);
    else if (k === "F0") trace("fist", x, y, xx, yy, p * 1.8, ink, 2, z.t);
    else if (k === "K1" || k === "K2" || k === "M3") {
      const light = k === "K1" || (k === "M3" && z.kind === "support");
      const tx = light ? x : xx, ty = (light ? y : yy) - 79 - (calm ? 0 : p * 55);
      tile(light ? "star" : "eclipse", tx, ty, 96 + 43 * grade, a, calm ? 0 : p * 3);
      if (grade > 1) tile(light ? "melody" : "briar", tx, ty + 60, 204, a);
    } else if (k === "S2" || k === "S3") {
      tile(k === "S2" ? "briar" : "eclipse", x, y, 112 + 41 * grade, 0.73 * a, calm ? 0 : -p);
    } else if (k === "H1") {
      tile("lotus", xx, yy + 46, 155 + 46 * grade, a);
    } else if (k === "P1" || k === "H3") {
      tile("guard", x, y - 38, 104 + grade * 32, a);
    }
    if (calm) return;
    const f = 1 - sat(p * 2.6);
    flash(x + (xx < x ? -1 : 1) * 36, y, r * 0.79, ink, f, -0.14);
    if (grade >= 2) {
      orbit(x, y + 52 - 111 * p, r * 1.32, p * 11, 0.34, ink, a, 6);
      if (grade === 3) orbit(x, y + 40 - 136 * p, r * 1.53, pi + p * 11, 0.29, ink, a, 4);
    }
    scatter(x, y, p, r * 1.9, ink, (busy ? 2 : 4) * grade, z.t, -0.9);
  }
  function iceField(r, p, ink, grade, seed) {
    const a = pulse(p), h = Math.min(192, r * 0.84);
    halo(0, 18, r * 1.12, "#103a93", 0.75 * a, 0.78);
    if (grade > 1) seal(0, 53, r * 1.91, ink, a * 0.72, -p, 0.53);
    const count = calm ? 1 : 2 * grade + 1;
    // 从中心向两翼依次破土，晶簇底部固定。落点保持可见，碎冰在主体退场后继续飞出。
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? -1 : 1, n = Math.ceil(i / 2);
      const f = calm ? 0.55 : sat((p - n * 0.083) * 1.42);
      if (!f || f >= 1) continue;
      const x = side * n * r * 0.68 / grade;
      const y = 53 - n * 18 + 21 * noise(i + seed);
      const size = h * (i ? 0.57 + 0.51 * noise(i + seed * 2) : 1.23);
      const grow = out(f * 3.1), alpha = pulse(f);
      const lift = size * (1 - grow) * 0.88;
      c.save();
      c.beginPath();
      c.rect(x - size, y - 2 * size, size * 2, 2 * size);
      c.clip();
      tile("glacier", x, y - size * 0.42 + lift, size * 1.12, alpha * (i ? 0.94 : 0.84),
        0.12 * side * n, size, side);
      c.restore();
      flash(x, y - 14, size * 0.48, ink, (1 - f) ** 4, -0.12);
    }
  }
  function blizzard(r, p, ink, grade, seed) {
    const a = pulse(p);
    const h = Math.min(84, r * 0.42) * out(p * 3.2);
    tile("glacier", 0, 84 - h * 0.42, h * 1.55, a, 0, h);
    if (calm) return;
    for (let i = 0; i < (busy ? 8 : 14 + grade * 4); i++) {
      const phase = i * 2.4 + p * 4;
      const size = (5 + 13 * noise(i + seed)) * a;
      const x = Math.cos(phase) * r * (0.52 + noise(i) * 0.46);
      const y = 37 + Math.sin(phase) * r * 0.37 - r * noise(i + 22) * p;
      glint(x, y, size, i % 2 ? "#ecffff" : "#7be7ff", phase * 0.43);
    }
    for (let j = 0; j < grade; j++) {
      const f = p * 9 + j * 2.3;
      orbit(0, 48 - j * 52 - p * 73, r * (0.78 + 0.07 * j), f, 0.35, ink, a * 0.79, 6 - j);
    }
    scatter(0, 25, p, r * 0.95, ink, busy ? 8 : 20, seed, 0.47, -pi / 2, 3.5);
  }
  function barrage(kind, r, p, ink, grade, seed) {
    const stars = kind === "starfall", arrows = kind === "volley";
    const n = calm ? 1 : (arrows ? 5 : 2) + grade * (busy ? 1 : 2);
    if (grade > 1) seal(0, 45, r * 1.9, ink, pulse(p) * 0.61, p, 0.67);
    for (let i = 0; i < n; i++) {
      const f = calm ? 0.51 : sat((p - i * 0.51 / n) * 1.85);
      if (f <= 0 || f >= 1) continue;
      const dx = !i ? 0 : r * 0.82 * Math.cos(i * 2.4 + seed) * Math.sqrt(i / n);
      const dy = 52 + (!i ? 0 : r * 0.59 * Math.sin(i * 2.4 + seed) * Math.sqrt(i / n));
      const angle = stars ? 1.42 : arrows ? 1.89 : 2.13, size = i ? 148 + 52 * noise(i) : 242;
      const q = sat(f / 0.39);
      c.save();
      c.translate(dx, dy);
      if (q < 1) {
        c.save();
        c.rotate(angle);
        const distance = (1 - q * q) * (i ? 211 : 306);
        tile(arrows ? "arrow" : stars ? "orb" : "comet", -distance - size * 0.31, 0, size, sat(f * 10));
        ribbon((v) => [-distance - size * (1 - v), 0], 1, 1, 7, ink, sat(f * 8));
        c.restore();
      } else {
        const age = (f - 0.39) / 0.61;
        const w = (arrows ? 0.66 : 1) * size * (0.55 + out(age * 2) * 0.59);
        if (!stars && !arrows) tile("rubble", 0, 0, size, 1 - age);
        tile(arrows ? "spark" : stars ? "shock" : "eruption", 0, arrows ? 0 : -0.36 * w, w, 1 - age * age, arrows ? angle : 0);
        flash(0, 0, size * 0.39, ink, (1 - age) ** 3);
        if (!busy && !arrows) scatter(0, 0, age, w * 0.59, ink, 7, seed + i, 0.75, -pi / 2, pi);
      }
      c.restore();
    }
  }
  function whirl(r, p, ink, grade, seed, rear) {
    const a = pulse(p), f = calm ? 0.6 : out(p * 2.4);
    const size = r * (0.98 + f * 1.02);
    if (rear) {
      halo(0, 10, size * 0.64, "#922108", a * 0.74, 0.68);
      if (!calm && grade > 1) {
        tile("flame", 0, 0, size, a * 0.9, p * 8.6, size * 0.93);
        if (grade === 3) tile("spiral", 0, -p * 97, size * 0.81, a * 0.73, -0.2 + p * 0.6, size * 0.77, -1);
      }
    }
    // 同一条火环按景深分两次绘制，后弧绕过角色背后，前弧扫过脚边。
    c.save();
    c.beginPath();
    c.rect(-size, rear ? 19 - size : 19, 2 * size, size);
    c.clip();
    tile("spiral", 0, 8, size, 0.96, 0.22 + (calm ? 0 : 0.11 * Math.sin(p * tau * 1.5)), size * 0.96);
    c.restore();
    if (calm || rear) return;
    for (let j = 0; j < grade; j++) {
      const phase = p * (9.4 + grade) + j * tau / grade;
      const radius = size * (0.49 - j * 0.045);
      const cx = Math.cos(phase) * radius, cy = Math.sin(phase) * radius * 0.56;
      orbit(0, 8, radius, phase, 0.56, ink, a, 4 + 3 * grade);
      if (grade > 1) {
        const heading = Math.atan2(0.56 * Math.cos(phase), -Math.sin(phase));
        tile("comet", cx, cy, 121 + 31 * grade, a, heading);
        flash(cx, cy, 29, ink, a, heading);
      }
    }
    scatter(0, 5, p, r * 1.15, ink, busy ? 10 : 18 + grade * 4, seed, -0.52);
  }
  function fan(kind, r, p, ink, grade, dx, dy) {
    const f = calm ? 0.5 : out(p * 1.57);
    const angle = Math.atan2(dy, dx);
    if (kind !== "bladeFan") {
      const tx = Math.cos(angle) * r * 0.68, ty = Math.sin(angle) * r * 0.68;
      const dark = kind === "night", w = Math.min(320, 1.47 * r);
      const drop = calm ? 0 : (1 - sat(p * 3.4) ** 2) * w * 0.53;
      tile(dark ? "eclipse" : "sword", tx, ty - w * 0.22 - drop, w, 0.98, dark ? -f * pi : 0);
      if (p > 0.26) {
        tile(dark ? "briar" : "rubble", tx, ty + 40, w, pulse((p - 0.26) * 1.5));
        flash(tx, ty + 40, w * 0.47, ink, sat(1 - (p - 0.26) * 3.1), -0.17);
      }
    }
    c.rotate(angle);
    const size = r * (1 + 0.65 * f);
    tile(edge(ink), r * 0.23, 0, size, 0.94, pi + (f - 0.59) * 1.73);
    if (grade > 1) tile(edge(ink), r * 0.28, 0, size * 0.88, pulse(p), pi - (f - 0.63) * 2.24);
    if (grade === 3) {
      tile(burst(ink), r * 0.82, 0, r * 1.3, pulse(p));
      orbit(0, 0, r, (f - 0.6) * 2.1, 1, ink, pulse(p), 11);
    }
    scatter(0, 0, p, r, ink, 9, 2, 0.16, 0, 1.85);
  }
  function area(z, p, ink, dx, dy) {
    const kind = z.k, grade = z.rank || 1, a = pulse(p), f = calm ? 1 : out(p * 1.59);
    // 数值半径来自技能判定，保留格数，落下的箭、冰晶等细节随立绘放大。
    const r = typeof z.text === "number" ? z.text * 98 / battleScale : kind === "ring" ? 140 : 78;
    if (kind === "whirl") return whirl(r, p, ink, grade, z.t);
    if (kind === "snow") return blizzard(r, p, ink, grade, z.t);
    if (kind === "meteor" || kind === "starfall" || kind === "volley") return barrage(kind, r, p, ink, grade, z.t);
    if (kind === "bladeFan" || kind === "dawn" || kind === "night") return fan(kind, r, p, ink, grade, dx, dy);
    if (kind === "hymn") {
      seal(0, 0, r * 2.07, ink, a * 0.69, -p * 1.5, 0.64);
      tile("melody", 0, -r * 0.58 * f, r * 1.76, a, -0.3 + f * 0.4);
      orbit(0, 0, r * f, p * 8, 0.73, ink, a, 9);
      scatter(0, 0, p, r, ink, 10, z.t, -0.75);
    } else if (kind === "roar" && z.skill === "影缚钉") {
      tile("briar", 0, -36, r * 1.87, a);
      tile("shock", 0, -22, r * 1.64, 1 - f);
    } else if (kind === "roar" && z.skill === "合围猎哨") {
      seal(0, 0, 2 * r, ink, a, p * 3, 0.73);
      tile("wolf", 0, -r * 0.91, 1.63 * r, a);
    } else if (kind === "roar" || kind === "ring") {
      if (kind === "roar") {
        tile("rubble", 0, 0, r * 2 * f, 0.92);
        const key = z.skill === "双生流沙" ? "spiral" : z.skill === "盾墙反震" ? "bulwark" : "eruption";
        tile(key, 0, -r * 0.38, r * 1.28, z.skill === "W2" ? 0.43 * pulse(p * 2.9) : 0.72 * pulse(p * 1.6));
      } else seal(0, 0, r * 2.16 * f, ink, a, -p, 0.91);
      for (let i = 0; i <= grade; i++) orbit(0, 0, r * f, i * tau / (1 + grade) + p * 5, 0.77, ink, a, 9);
      scatter(0, 0, p, r * 1.15, ink, busy ? 8 : 22, z.t, 0.26);
    } else if (kind === "mist" && z.skill === "独幕聚光") {
      halo(0, -212, r * 0.71, "#fffed5", a * 0.78, 3.5);
      seal(0, 56, r * 2, ink, a, p * 2);
      tile("star", 0, -222, r * 1.12, a, -p);
      scatter(0, 60, p, r * 1.1, ink, 17, z.t, -1.23);
    } else if (kind === "snare" || kind === "mist" || kind === "poison" || kind === "burn" || kind === "frost") {
      const key = { snare: "briar", mist: "void", poison: "wind", burn: "eruption", frost: "glacier" }[kind];
      const accent = { 磁轨弹射: "shock", 引灯渡火: "eruption" }[z.skill];
      if (kind === "mist" && z.skill === "S1") {
        for (let i = -1; i <= 1; i++) ribbon((v) => [dx * v, dy * v + i * Math.sin(v * pi) * 49], f, f, 14, ink, a);
      }
      halo(0, 0, r * 1.34, ink[0], 0.46 * a);
      tile(accent || key, 0, kind === "snare" ? -41 : 19 - f * 20, r * (1.1 + 0.89 * f), a,
        !accent && (kind === "mist" || kind === "poison") ? f * 2.2 : 0);
      scatter(0, 20, p, r, ink, 7, z.t, -0.69);
    } else if (kind === "down" || kind === "miss") {
      if (kind === "down") tile("spark", 0, 0, 144, a * 0.6);
      else tile("wind", 0, 0, 109, a * 0.7, -f);
      scatter(0, 0, p, kind === "down" ? 114 : 56, ink, 11, z.t, 0.82);
    } else {
      const key = { heal: "lotus", shield: "guard", curse: "eclipse", bless: "star" }[kind] || burst(ink);
      const y = (kind === "heal" ? 53 : 0) - 35 * f;
      halo(0, y, 88, ink[1], 0.51 * a);
      if (z.skill !== "H1" || kind !== "heal") {
        const size = kind === "curse" || kind === "bless" ? 78 : 97 + 17 * grade;
        tile(key, 0, y, size, a, kind === "bless" ? f : 0);
      }
      if (grade >= 2) orbit(0, 19 - f * 63, 84, 7 * p, 0.31, ink, a);
      scatter(0, 45, p, 91, ink, busy ? 5 : 11, z.t, -0.73);
    }
  }
  function impact(z, p, ink, victim) {
    const weight = z.weight || 1, broken = z.k === "shatter", crit = z.k === "crit";
    const f = calm ? 0.25 : sat(p * (broken ? 1.09 : 1.55));
    if (f >= 1) return;
    const radius = 74 * weight, angle = Math.atan2((z.y - z.dy) * layout.row, (z.x - z.dx) * 100);
    const fade = 1 - f * f;
    if (broken) {
      tile(victim?.enemy ? "fracture" : "shatter", 0, 0, 190, fade, angle);
      scatter(0, 0, f, 121, battleInks.sun, 17, z.t, 0.94);
      return;
    }
    if (z.blocked || z.k === "block") {
      tile(victim?.enemy ? "bulwark" : "guard", -39 * Math.cos(angle), -39 * Math.sin(angle), 139, fade);
      flash(-38 * Math.cos(angle), -38 * Math.sin(angle), 49, ink, fade, angle + pi / 2);
      return;
    }
    const size = radius * (1.34 + out(f * 3) * 0.81);
    const hit = burst(ink);
    const bias = hit === "spark" ? size * 0.16 : 0;
    c.rotate(angle);
    tile(hit, bias, 0, size, fade * fade, 0.23);
    if (weight <= 0.4) return;
    flash(0, 0, radius * 0.87, ink, (1 - f) ** 4, -0.39);
    if (crit) {
      tile("spark", 0, 0, size * 1.57, fade, pi * 0.88);
      flash(0, 0, radius, ink, (1 - f) ** 2, 0.38);
    }
    scatter(0, 0, f, radius * 1.24, ink, crit ? 13 : busy ? 4 : 8, z.t, 0.5, 0, 4);
  }
  // 地面法阵、碎石和高大的冰柱不会遮住预警与立绘。
  const floor = new Set(["roar", "ring", "hymn", "annulus"]);
  const underfoot = (z) => floor.has(z.k) || (typeof z.text === "number" &&
    (z.k === "poison" || z.k === "burn" || z.k === "mist" || z.k === "starfall" && z.skill === "B3"));
  function behind(t) {
    for (const z of b.fx) {
      if (underfoot(z) || z.k === "snow" || z.k === "whirl") draw(z, t, true);
    }
  }
  function draw(z, t, rear = false) {
    if (!rear && underfoot(z)) return;
    const start = calm ? z.t : contactTime(z);
    const p = (t - start) / (z.t + z.len - start);
    if (p < 0 || p >= 1 || z.k === "cast" || z.k === "toss") return;
    const from = fetchU(b, z.source), to = fetchU(b, z.target), hit = hits.has(z.k);
    const ink = combatInk(z, hit ? to?.enemy : from?.enemy);
    const x = fxX(z.x, from), y = fxY(z.y, from);
    const xx = fxX(z.dx, to), yy = fxY(z.dy, to);
    c.save();
    c.scale(battleScale, battleScale);
    const secondary = busy && lead && z.skill && z.skill !== lead.skill;
    const spinning = z.k === "throw" && z.skill === "回旋" && z.source != null;
    c.globalAlpha = (spinning ? 1 : sat((1 - p) * 2.27)) * (calm ? 0.65 : secondary && !hit ? 0.66 : 1);
    c.lineCap = c.lineJoin = "round";
    if (z.k === "sign") signs.trail(z.sign, x, y, xx, yy, p);
    else if (z.k === "pose") gesture(z, from, x, y, xx, yy, p, ink);
    else if (lines.has(z.k)) {
      const type = z.k !== "slash" ? z.k : z.skill === "F1" ? "fist" :
        z.skill === "F2" ? "smash" : z.skill === "S0" || z.skill === "S1" ? "knife" : "slash";
      if (!foe.line(z, x, y, xx, yy, calm ? 0.31 : p, ink))
        trace(type, x, y, xx, yy, p, ink, z.rank || 1, z.t, z.t % 2 ? 1 : -1,
          z.k === "venom" && z.skill === "S2" ? (z.len - 9) * 42 : 0);
    } else {
      c.translate(x, groundEffects.has(z.k) ? layout.y(z.y) / battleScale : y);
      if (z.k === "whirl" && z.skill === "旋斩") {
        if (rear) foe.area(z, from, calm ? 0.4 : p, ink);
        else {
          c.beginPath();
          const r = z.text / battleScale;
          c.rect(-r * 132, 22, r * 264, r * 137);
          c.clip();
          tile("cleave", 0, 25, r * 193, pulse(p), calm ? 0 : p * 7, r * 120);
        }
      } else if (rear && (z.k === "snow" || z.k === "whirl")) {
        const render = z.k === "whirl" ? whirl : iceField;
        render(z.text * 98 / battleScale, calm ? 0.4 : p, ink, z.rank || 1, z.t, true);
      } else if (hit) impact(z, p, ink, from);
      else if (!foe.area(z, from, calm ? 0.4 : p, ink)) area(z, calm ? 0.4 : p, ink, xx - x, yy - y);
    }
    c.restore();
  }
  return { assets, stage, behind, warning: foe.warning, zone: foe.zone, ground, barrier, draw };
}


// ui/battleCamera.js
const BattleCamera = (() => {
  // 镜头只消费战斗副本的事件。时间均为模拟步，镜头时间线不回写任何单位数据。
  const fit = (x) => clamp(x, 0, 1);
  const ramp = (x) => ((x = fit(x)), x * x * (3 - 2 * x));
  const mixAt = (a, b, k) => a + (b - a) * k;
  const profiles = {
    W: "sword",
    P: "guard",
    S: "dash",
    F: "punch",
    R: "arrow",
    M: "magic",
    H: "pray",
    K: "bless",
  };
  function lensStyle(p, u) {
    const k = p.skill;
    if (!u.enemy)
      return (
        {
          W2: "hammer",
          W3: "sword",
          P2: "sword",
          P3: "sword",
          S2: "arrow",
          W1: "sword",
          F2: "throw",
          F3: "ray",
          R3: "ray",
          K2: "magic",
        }[k] ||
        profiles[(k || u.job)[0]] ||
        "sword"
      );
    if (u.boss && p.kind !== "attack") {
      const specific = {
        S1: "charge",
        S2: "guard",
        S3: "leap",
        S4: "pray",
        S5: "bless",
        B1: "charge",
        B2: "bless",
        B3: "starfall",
        剪锋: "sword",
        铁索围城: "chains",
        日蚀光环: "eclipse",
        逆风眼: "eclipse",
        霜脊冰棱: "ice",
        磁轨弹射: "ray",
        盾墙反震: "hammer",
        独幕聚光: "spot",
        双生流沙: "blast",
        疾风叶刃: "ray",
        回马枪: "charge",
        星轨二重奏: "ray",
        碎晶回响: "blast",
        雾铃汲水: "blast",
        引灯渡火: "magic",
        合围猎哨: "bless",
        影缚钉: "spot",
        腐花绽放: "blast",
      };
      if (specific[k]) return specific[k];
    }
    if (p.kind === "support") return "bless";
    if (["拖钩", "绊索"].includes(k)) return "hook";
    if (["震地", "凿击", "quake", "盾推", "碎石"].includes(k)) return "hammer";
    if (["急袭", "穿身", "追刃", "侧闪", "掘地"].includes(k)) return "dash";
    if (["旋斩", "sweep", "回旋"].includes(k)) return "sword";
    if (p.kind === "magic" || TROOPS[u.code]?.magic) return "magic";
    return u.dist >= 3 ? "arrow" : "sword";
  }
  // 分帧预演，不在打开战场时同步阻塞长战斗。只截取从存档或复盘起点开始的事件。
  function* scout(seed, stop = Infinity, clip = false) {
    const b = copy(seed),
      start = b.t;
    const cues = [],
      impacts = [],
      candidates = [],
      warnings = [...b.warnings],
      poses = [],
      centers = [];
    const dodge = new Map();
    let finish;
    const at = (id) => fetchU(b, id);
    const layout = battleLayout(b);
    const worldPoint = (x, y, u) => ({
      x: u ? layout.actorX(x * 100, u) : clamp(x * 100, 24, 876),
      y: clamp(layout.center(y, u), 170, 1400),
      h: u ? battleHeight(u) : 0,
    });
    function center() {
      const party = b.units.filter(alive);
      if (!party.length) return { ...(centers.at(-1) || { x: 450, y: 780 }), t: b.t };
      const mean = (k) => party.reduce((n, u) => n + u[k], 0) / party.length;
      return { t: b.t, ...worldPoint(mean("x"), mean("y")) };
    }
    centers.push(center());
    while (!b.result && b.t < stop) {
      if ((b.t - start) % 12 === 0 && b.t > start) yield;
      const alerts = b.warnings.slice();
      step(b);
      const t = b.t,
        fx = b.fx.filter((z) => z.t === t),
        flat = fx.filter((z) => z.k === "pose");
      const hits = fx.filter(
        (z) => ["hit", "crit", "block", "shatter"].includes(z.k) && !["dot", "status"].includes(z.damage),
      );
      const falls = fx.filter((z) => z.k === "down"),
        major = falls.find((z) => at(z.source)?.boss);
      const broken = alerts.find((w) => w.due > t && !b.warnings.includes(w) && at(w.id)?.hp > 0);
      const fresh = b.warnings.filter((w) => w.start === t);
      if (fresh.length) {
        warnings.push(...fresh);
        cues.push({ at: t, id: "warn" });
      }
      for (const w of alerts)
        if (w.due > t && !b.warnings.includes(w)) {
          // 此处更新的预警和单位只属于这次预演。
          w.cut = t;
        }
      for (const z of fx)
        if (z.k === "miss") {
          dodge.set(z.source, t);
          cues.push({ at: t, id: "dodge" });
        }
      if ((t - start) % 6 === 0) centers.push(center());
      const shot = (p, hit, why = "") => {
        const u = at(p.source);
        if (!u) return;
        const victim = at(hit?.source ?? p.target);
        const active = p.kind !== "attack" && p.kind !== "follow";
        const style = lensStyle(p, u),
          boss = !!(u.boss && active);
        const a = worldPoint(p.x ?? u.x, p.y ?? u.y, u),
          d = worldPoint(hit?.x ?? p.dx ?? u.x, hit?.y ?? p.dy ?? u.y, victim);
        if (["chains", "eclipse", "ice", "ray", "charge", "blast", "leap", "hook", "spot"].includes(style))
          Object.assign(d, worldPoint(p.dx ?? u.x, p.dy ?? u.y, at(p.target)));
        const rank = clamp(p.rank || 1, 1, 3),
          last = why === "finish",
          extra = !!why;
        const grade = last ? 5 : boss && u.big ? 5 : boss ? 4 : extra ? 3 : active ? rank + 1 : 2;
        const priority = last
          ? 120
          : boss
            ? u.big
              ? 94
              : 86
            : why === "break" || why === "interrupt" || why === "revive" || why === "counter"
              ? 76
              : active
                ? u.elite
                  ? 59
                  : rank * 14 + 17
                : why
                  ? 49
                  : 23;
        const locked = ["ice", "ray", "blast", "starfall", "eclipse"].includes(style);
        const trigger = hit ? contactTime(hit) : t + (p.kind === "support" ? 1.4 : 1.05);
        const name = why
          ? {
              finish: "终结一击",
              break: "破盾",
              parry: "格挡",
              interrupt: "打断施法",
              counter: "闪避反击",
              revive: "绝境反杀",
              clash: "交锋",
              crit: "暴击",
            }[why]
          : (u.enemy ? Omen[p.skill] || p.skill : SK[p.skill]?.name) || "出手";
        const shot = {
          u: u.id,
          v: victim?.id,
          t,
          at: trigger,
          a,
          d,
          rank,
          grade,
          priority,
          style,
          boss,
          last,
          why,
          name,
          enemy: u.enemy,
          skill: p.skill,
          kind: p.kind,
          real: !!hit,
          wide: locked,
          ink: combatInk(p, u.enemy),
        };
        candidates.push(shot);
        return shot;
      };
      const paired = (p) =>
        hits
          .filter((z) => z.target === p.source && (!p.skill || !z.skill || z.skill === p.skill))
          .sort(
            (a, b) =>
              Number(b.source === p.target) - Number(a.source === p.target) || Number(b.text) - Number(a.text),
          )[0];
      for (const p of flat) {
        const u = at(p.source);
        if (!u) continue;
        const hit = paired(p);
        if (p.kind !== "attack" && p.kind !== "follow") {
          const e = shot(p, hit);
          poses.push(e);
          if (e.boss || e.rank >= 2) cues.push({ at: Math.max(0, t - 3.7), id: "wind", e });
        }
      }
      // 连拳和连弩沿用一条跟镜，只把最后一次真实命中提升为重音。
      for (const p of flat.filter((q) => q.kind === "follow" && ["F1", "F0", "R2", "R0"].includes(q.skill))) {
        const parent = poses.findLast((q) => q.u === p.source && q.skill === p.skill && t - q.t <= 12);
        const h = paired(p);
        if (parent && h) {
          parent.before ??= parent.at;
          parent.at = contactTime(h);
          parent.real = true;
          parent.v = h.source;
          parent.d = worldPoint(h.x, h.y, at(h.source));
        }
      }
      function associated(h) {
        return (
          flat.find((z) => z.source === h.target && z.skill === h.skill) ||
          flat.find((z) => z.source === h.target && z.target === h.source) ||
          flat.find((z) => z.source === h.target) || {
            source: h.target,
            target: h.source,
            x: h.dx,
            y: h.dy,
            dx: h.x,
            dy: h.y,
            kind: h.skill ? "physical" : "attack",
            skill: h.skill,
            rank: h.rank,
          }
        );
      }
      for (const h of hits) {
        const u = at(h.target),
          v = at(h.source);
        if (!v || !u) continue;
        const p = associated(h),
          style = lensStyle(p, u),
          skill = p.kind !== "attack" && p.kind !== "follow";
        const counter = t - (dodge.get(u.id) ?? -100) <= 9;
        // 双方在很短的间隔内真实互击，才切到交锋构图。
        const cross =
          gap(u, v) < 2.2 &&
          (flat.some((z) => z.source === v.id && z.target === u.id) ||
            impacts.slice(-12).some((z) => z.u === v.id && z.v === u.id && t - z.z.t <= 2));
        const kill = falls.some((f) => f.source === v.id);
        const why =
          h.k === "shatter"
            ? "break"
            : broken?.id === v.id
              ? "interrupt"
              : counter
                ? "counter"
                : kill && ratio(u) < 0.25
                  ? "revive"
                  : h.k === "block" || (h.blocked && u.boss)
                    ? "parry"
                    : cross
                      ? "clash"
                      : h.k === "crit"
                        ? "crit"
                        : "";
        if (why) {
          const q = shot(p, h, why);
          if (cross || ["counter", "parry", "break", "interrupt"].includes(why)) {
            q.duel = gap(u, v) < 2.45;
            // 远距离破盾保留完整弹道，不进入近身交锋。
            q.priority = Math.max(q.priority, why === "parry" ? 48 : 61);
          }
        }
        const power =
          u.boss && skill
            ? 4
            : why === "break" || h.k === "crit"
              ? 3
              : skill
                ? (p.rank || 1) + 0.3
                : h.blocked
                  ? 1.25
                  : h.weight || 1;
        const hold =
          u.boss && skill
            ? 118
            : why === "break" || h.k === "crit"
              ? 92
              : skill
                ? [0, 35, 65, 100][p.rank || 1]
                : style === "arrow" || style === "magic"
                  ? 20
                  : style === "dash" || style === "punch"
                    ? 32
                    : style === "hammer" || u.big
                      ? 76
                      : 48;
        impacts.push({ at: contactTime(h), u: u.id, v: v.id, style, power, hold, z: h });
      }
      for (const f of falls) {
        const h = fx.findLast((h) => h.source === f.source && ["hit", "crit"].includes(h.k));
        cues.push({ at: h ? contactTime(h) : t, id: "down" });
      }
      if (major) {
        const h = fx.findLast(
          (h) =>
            h.source === major.source &&
            ["hit", "crit"].includes(h.k) &&
            h.damage !== "status" &&
            h.damage !== "dot",
        );
        if (h && at(h.target) && !at(h.target).enemy) {
          finish = shot(associated(h), h, "finish");
          finish.v = major.source;
          finish.d = worldPoint(major.x, major.y, at(major.source));
          finish.third = finish.rank === 3 && finish.kind !== "attack";
        }
      }
      // 音效按实际接触时刻排入同一播放时钟，预热、弹道和接触分离。
      for (const id of b.audio || []) {
        const impact = id.startsWith("impact_");
        const match = hits.find((h) =>
          id === "impact_break"
            ? h.k === "shatter"
            : id === "impact_crit"
              ? h.k === "crit"
              : id === "impact_guard"
                ? h.blocked || h.k === "block"
                : id === "impact_quake" || id === "impact_nova"
                  ? at(h.target)?.boss
                  : ["impact_shade", "impact_stone", "impact_claw", "impact_storm", "impact_crush"].includes(id)
                    ? at(h.target)?.enemy
                    : id === "impact_arrow"
                      ? h.arrow
                      : !at(h.target)?.enemy,
        );
        cues.push({ at: impact && (match || hits[0]) ? contactTime(match || hits[0]) : t, id });
      }
    }
    if (finish) finish.win = b.result === "win" && b.t <= finish.t + 1;
    const end = b.t + (b.result ? (clip ? 25 : finish?.win ? 18 : 11) : 0);
    // 每个时间段只选一组主体，先给首领终结、关键打断和高阶技能留足空间。
    const sorted = candidates
      .filter((e) => e.at >= start - 2 && e.t <= end)
      .sort((a, b) => b.priority - a.priority || a.at - b.at);
    const choose = (kind) => {
      const list = [];
      for (const e of sorted) {
        if (kind === 1 && e.priority < 30) continue;
        const lead = e.last ? 8 : e.boss ? 10 : e.duel ? 5 : e.grade >= 4 ? 7 : e.why ? 3.5 : 4;
        const tail = e.last ? 17 : e.boss ? 10 : e.duel ? 8 : e.grade >= 4 ? 9 : e.why ? 5 : 7;
        // 贯穿预警必须全程可见。预警前先给首领一个蓄力镜头，再退回全景。
        const warning =
          e.boss && ["ice", "ray", "charge"].includes(e.style)
            ? warnings.find((w) => w.id === e.u && w.code === e.skill && w.due === e.t && w.width && !w.cut)
            : null;
        const intro = warning && warning.start >= start + 6 ? warning.start : 0;
        const left = intro ? intro - 8 : (e.before ?? e.at) - lead,
          right = e.at + tail;
        const margin = e.boss ? 1 : kind === 2 ? 2 : e.why === "crit" ? 12 : 6;
        if (list.some((q) => left < q.end + margin && right > q.begin - margin)) continue;
        const beats =
          e.before == null
            ? []
            : impacts
                .filter((h) => h.u === e.u && h.at >= e.before && h.at <= e.at && h.z.skill === e.skill)
                .sort((a, b) => a.at - b.at);
        list.push({ ...e, begin: left, end: right, intro, beats });
      }
      return list.sort((a, b) => a.at - b.at);
    };
    const sheets = [[], choose(1), choose(2)];
    if (finish) cues.push({ at: finish.at - 4, id: "wind", e: finish });
    const punches = impacts.sort((a, b) => a.at - b.at || b.power - a.power);
    return {
      start,
      end,
      finish,
      impacts: punches,
      warnings,
      sheets,
      cues: cues.sort((a, b) => a.at - b.at),
      result: b.result,
      finalTick: b.t,
      row: layout.row,
      centers,
    };
  }

  // 可逆的放映时间表。顿帧只停下可见动作，下一步仍按原有 50 ms 结算。
  function timeTrack(reel, mode, fast) {
    const shots = reel.sheets[mode],
      keys = [{ t: reel.start, ms: 0 }];
    let clock = 0,
      t = reel.start;
    const add = (to, speed = 1) => {
      const target = clamp(to, t, reel.end);
      if (target > t) {
        clock += ((target - t) * 50) / speed;
        t = target;
        keys.push({ t, ms: clock });
      }
    };
    for (const e of shots) {
      if (e.at < reel.start || e.at > reel.end || (fast && !e.last && e.grade < 5)) continue;
      if ((e.grade < 3 && !e.real) || e.at > reel.end - 0.5) continue;
      const slow = e.last || e.grade >= 4 || e.duel || (e.grade === 3 && mode === 2 && !e.why);
      const windup = e.last ? 4 : slow ? 2.4 : 0;
      // 先短暂蓄势，最后一段加速靠近。真正接触才停顿。
      if (slow && !fast) {
        add(e.at - windup - 2);
        add(e.at - windup, mode === 2 ? 0.78 : 0.9);
        add(e.at - 1, 1.32);
      } else add(e.at - windup);
      add(e.at, fast ? 0.95 : e.last ? 0.64 : slow ? (mode === 2 ? 0.58 : 0.77) : 1);
      if (e.real || e.last) {
        const ms = e.last ? 165 : e.boss ? 116 : e.duel ? 108 : e.why ? 84 : [0, 35, 65, 100][e.rank];
        clock += ms * (fast ? 0.52 : mode === 1 && !e.last ? 0.73 : 1);
        keys.push({ t, ms: clock });
      }
      add(e.at + (e.last ? 7 : slow ? 2.2 : 1), fast ? 1 : e.last ? 0.57 : slow ? (mode === 2 ? 0.7 : 0.86) : 1);
    }
    add(reel.end);
    function lookup(value, key, out) {
      let a = 0,
        b = keys.length - 1;
      if (value >= keys[b][key]) return keys[b][out];
      while (b - a > 1) {
        const m = (a + b) >> 1;
        if (keys[m][key] <= value) a = m;
        else b = m;
      }
      const x = keys[a],
        y = keys[b];
      return mixAt(x[out], y[out], fit((value - x[key]) / Math.max(0.00001, y[key] - x[key])));
    }
    return { duration: clock, toTick: (ms) => lookup(ms, "ms", "t"), toClock: (t) => lookup(t, "t", "ms"), keys };
  }

  // 所有构图在 900 × 1560 世界坐标中计算。标签、播放控件与预警标题留在屏幕空间。
  function frameLens(reel, t, mode, speed, shake) {
    // 预演尚未生成镜头表时按原始战场坐标绘制静帧。
    if (!reel) return {
      mode: 0, zoom: 1, x: 0, y: 0, roll: 0, tint: 0, mask: 0, recent: [],
      X: x => x, Y: y => y,
    };
    const cinema = mode === 2,
      fast = speed > 1;
    const centerIndex = Math.max(0, Math.floor((t - reel.start) / 6));
    const e = reel.sheets[mode].find((x) => t >= x.begin && t <= x.end);
    const closeTo = (a, b, f) => ({ x: mixAt(a.x, b.x, f), y: mixAt(a.y, b.y, f) });
    const a = reel.centers[Math.min(reel.centers.length - 1, centerIndex)];
    const next = reel.centers[Math.min(reel.centers.length - 1, centerIndex + 1)];
    const group = closeTo(a, next, ramp((t - a.t) / 6));
    const idle = mode && !fast ? 0.033 * ramp((t - reel.start) / 12) * ramp((reel.end - t) / 10) : 0;
    let zoom = 1 + idle,
      cx = 450 + (group.x - 450) * idle,
      cy = 780 + (group.y - 780) * idle;
    let tint = 0,
      mask = 0,
      focus = group,
      ix = 0,
      iy = 0,
      amount = 0,
      lead = 0,
      age = -100,
      extra = 0;
    const on = e && (!fast || e.grade >= 4 || e.last);
    let safe = 0;
    for (const w of reel.warnings) {
      const until = w.cut ?? w.due;
      if (t < w.start - 5 || t > until + 5) continue;
      const wide = w.inner || w.width || w.r >= 2.5 || w.code === "path" || w.code === "B3";
      // 结算后未触发的攻击已取消，立即释放预警构图，留出终结一击。
      const fade =
        reel.result && until >= reel.finalTick ? 1 - ramp((t - reel.finalTick) / 1.7) : ramp((until + 4 - t) / 4);
      const protect = ramp((t - w.start + 5) / 5) * fade;
      safe = Math.max(safe, protect * (wide ? 1 : w.code === "S3" ? 0.08 : 0.38));
    }
    if (on) {
      const { style: s, at } = e;
      age = t - at;
      const part = ramp((t - e.begin) / (at - e.begin)),
        follow = ramp((age + 3.1) / 4.1);
      const release = ramp((e.end - t) / (e.end - at - (e.last ? 4 : 1.4)));
      const peak = Math.exp(-((age - 0.24) ** 2) / 1.64);
      const visibility = ramp((t - reel.start) / 4) * ramp((reel.end - t) / 3);
      amount = part * release * visibility;
      lead = ramp((t - e.begin) / Math.min(4, at - e.begin)) * release * visibility;
      if (e.intro) {
        extra = ramp((t - e.begin) / 3.8) * ramp((e.intro - t) / 4.2) * visibility;
        lead *= 0.46 + 0.54 * Math.max(extra, ramp((age + 11) / 9));
      }
      let factor = e.last
        ? 0.73
        : e.boss
          ? e.grade === 5
            ? 0.51
            : 0.45
          : e.duel
            ? 0.59
            : e.why
              ? 0.23
              : [0, 0.11, 0.24, 0.48][e.rank];
      factor *= (cinema ? 1 : 0.82) * (fast ? 0.44 : 1);
      let aim = 0.19 + 0.49 * follow;
      let push = 0.76 + 0.24 * peak;
      let dy = 0,
        dx = 0;
      const sign = e.d.x < e.a.x ? -1 : 1;
      switch (s) {
        case "sword":
          dx = sign * (follow - 0.45) * 118;
          break;
        case "guard":
          aim = 0.28;
          push = 0.8 - 0.35 * peak;
          break;
        case "dash":
        case "charge":
          aim = 0.12 + 0.78 * ramp((age + 2.4) / 2.6);
          push = 0.55 + 0.45 * peak;
          break;
        case "punch":
          push = 0.78 + 0.15 * Math.sin(age * 2.1) + 0.16 * peak;
          break;
        case "throw":
          dy = -115 * ramp((age + 1.7) / 3.4);
          aim = 0.5;
          break;
        case "arrow":
          aim = 0.07 + 0.84 * ramp((age + 2.5) / 3.7);
          push = 0.72 + 0.23 * peak;
          break;
        case "magic":
        case "blast":
          push = 1 - 0.56 * ramp((age + 0.9) / 1.9);
          dy = -70 * (1 - follow);
          break;
        case "pray":
          aim = 0.48;
          dy = -74 * part;
          push = 0.68 - 0.33 * follow;
          break;
        case "bless":
          push = 0.47 * (1 - follow);
          aim = 0.18;
          break;
        case "leap":
          aim = 0.12 + 0.83 * ramp((age + 3.1) / 3.5);
          dy = -105 * Math.sin(Math.PI * follow);
          push = 0.62 + 0.38 * peak;
          break;
        case "hook":
          aim = 0.16 + 0.74 * ramp((age + 2) / 3.3) - 0.7 * ramp((age - 1) / 5);
          break;
        case "chains":
          aim = 0.97;
          push = 0.14 + 0.86 * ramp((age + 3) / 4.6);
          break;
        case "eclipse":
          push = 0;
          aim = 0;
          break;
        case "ray":
        case "ice":
          aim = 0.09 + 0.57 * follow;
          push = 0.52 * (1 - ramp((age + 4) / 3.6));
          break;
        case "starfall":
          aim = 0.8;
          dy = -180 * (1 - follow);
          push = 0.3;
          break;
        case "spot":
          aim = 0.91;
          push = 0.86 + 0.14 * peak;
          break;
        case "hammer":
          dy = -88 * (1 - follow) + 36 * peak;
          break;
      }
      if (e.last) {
        push = 0.86 + 0.14 * peak;
        aim = 0.12 + 0.77 * ramp((age + 3.6) / 3.8);
        dy = -46 * (1 - follow);
      }
      if (e.duel) {
        // 交锋时从出手方滑向交点，落点后随受击方向回弹，再让两人回到同一构图。
        const snap = ramp((age + 2.5) / 2.55),
          recoil = ramp((age - 0.35) / 2.5);
        aim = 0.28 + 0.37 * snap - 0.15 * recoil;
        dx = sign * (32 * snap - 49 * recoil) * release;
        dy = -30 * (1 - snap);
        push = 0.84 + 0.19 * peak - 0.18 * recoil;
      } else if (e.why && !e.last) aim = 0.52;
      if (e.before && age < 0) {
        const beat = e.beats.findLast((h) => h.at <= t);
        push *= 0.77 + (beat ? 0.16 * Math.exp(-(t - beat.at) * 1.4) : 0);
        aim = 0.37 + 0.25 * ramp((t - e.before + 1) / (e.at - e.before + 1));
      }
      focus = closeTo(e.a, e.d, aim);
      focus.x += dx;
      focus.y += dy;
      const forced = e.wide && !e.last && age >= -3;
      zoom = 1 + idle * (1 - lead) + factor * amount * push;
      if (forced) zoom = 1 + idle * (1 - lead);
      // 距离较远时同时保留出手者和被击者，转移焦点时限制移动量。
      if (extra > 0) {
        focus = e.a;
        zoom = 1 + extra * (cinema ? 0.245 : 0.155) * (fast ? 0.38 : 1);
      }
      const pan = fit((zoom - 1) * 1.84) * (cinema ? 1 : 0.9);
      cx = mixAt(cx, focus.x, pan);
      cy = mixAt(cy, focus.y, pan);
      if (!extra && (e.last || e.duel || (e.real && !e.wide))) {
        // 双主体取景，给双方头顶和武器留出边界。
        const pad = (p) => Math.max(86 * battleScale, p.h * 0.55);
        const left = Math.min(e.a.x - pad(e.a), e.d.x - pad(e.d)),
          right = Math.max(e.a.x + pad(e.a), e.d.x + pad(e.d));
        const top = Math.min(e.a.y - pad(e.a), e.d.y - pad(e.d)) - 41,
          bottom = Math.max(e.a.y + pad(e.a), e.d.y + pad(e.d)) + 18;
        zoom = Math.max(1, Math.min(zoom, 900 / (right - left), 1172 / (bottom - top)));
        cx = clamp(cx, right - 450 / zoom, left + 450 / zoom);
        cy = clamp(cy, bottom - 634 / zoom, top + 538 / zoom);
      }
      tint =
        lead *
        (e.last
          ? 0.65
          : e.boss
            ? e.grade === 5
              ? 0.5
              : 0.37
            : e.duel
              ? 0.51
              : e.why
                ? 0.2
                : [0, 0.1, 0.24, 0.4][e.rank]);
      if (!cinema) tint *= 0.86;
      if (fast) tint *= 0.65;
      mask = lead * (e.last ? 1 : e.duel ? 0.76 : e.grade >= 4 ? 0.67 : 0) * (cinema ? 1 : 0.72);
    }
    if (safe > 0) {
      zoom = 1 + (zoom - 1) * (1 - safe);
      tint *= 1 - 0.7 * safe;
      mask *= 1 - safe;
    }
    // 用二分定位接触窗口，长关卡不会每帧重扫整场伤害。
    const hits = reel.impacts;
    let lo = 0,
      hi = hits.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (hits[mid].at <= t - 5) lo = mid + 1;
      else hi = mid;
    }
    const recent = [];
    while (lo < hits.length && hits[lo].at <= t + 0.0001) recent.push(hits[lo++]);
    const best = recent.reduce(
      (a, x) => (!a || x.power * (1 - (t - x.at) / 5) ** 2 > a.power * (1 - (t - a.at) / 5) ** 2 ? x : a),
      null,
    );
    if (mode && shake && best) {
      const f = t - best.at,
        z = best.z;
      const heavy = on && Math.abs(age) < 4.8 && best.u === e.u;
      const w =
        (heavy && e.last ? 23 : Math.min(16, 2.4 + best.power * 3.2)) *
        (1 - f / 5) ** 2 *
        (fast ? 0.6 : 1) *
        (cinema ? 1 : 0.78);
      const style = heavy ? e.style : best.style;
      let dir = Math.atan2((z.y - z.dy) * reel.row, (z.x - z.dx) * 100);
      if (["hammer", "leap", "starfall", "blast"].includes(style)) dir = Math.PI / 2;
      if (style === "throw") dir = -Math.PI / 2;
      if (style === "sword") dir = z.x < z.dx ? Math.PI : 0;
      const phase = Math.cos(f * 2.45),
        side = 0.31 * Math.sin(f * 3.6);
      ix = w * (Math.cos(dir) * phase - Math.sin(dir) * side);
      iy = w * (Math.sin(dir) * phase + Math.cos(dir) * side);
      if (style === "guard") {
        ix *= -1;
        iy *= -1;
      }
      if (heavy && e.before) {
        const accent = age < 0 ? 0.53 : 1.55;
        ix *= accent;
        iy *= accent;
      }
      if (style === "magic" && !safe) zoom = 1 + (zoom - 1) * (1 - 0.22 * Math.exp(-f));
    }
    const mx = (zoom - 1) * 450,
      my = (zoom - 1) * 780;
    let x = clamp((450 - cx) * zoom, -mx, mx),
      y = clamp((780 - cy) * zoom, -my, my);
    // 近身交锋轻微倾斜地平线，预警和高速播放时保持水平。
    const roll =
      on && !fast && (e.duel || e.last)
        ? Math.sign(e.d.x - e.a.x || 1) *
          (0.015 - 0.044 * ramp((age + 1.7) / 2.2)) *
          amount *
          (1 - safe) *
          (cinema ? 1 : 0.55)
        : 0;
    const cs = Math.cos(roll),
      sn = Math.sin(roll);
    const dx = Math.max(0, mx + 8 - 780 * Math.abs(sn)),
      dy = Math.max(0, my + 8 - 450 * Math.abs(sn));
    x = clamp(x, -dx, dx);
    y = clamp(y, -dy, dy);
    // 预警位置、命中位置和地面始终共用一个矩阵，锁定安全圈时取消振幅。
    const steady = 1 - safe;
    x += ix * steady;
    y += iy * steady;
    return {
      zoom,
      x,
      y,
      roll,
      lead,
      age,
      mode,
      focus,
      tint,
      mask,
      amount,
      active: on ? e : null,
      best,
      recent,
      safe,
      X: (px, py) => 450 + ((px - 450) * cs - (py - 780) * sn) * zoom + x,
      Y: (py, px) => 780 + ((px - 450) * sn + (py - 780) * cs) * zoom + y,
    };
  }

  // 普攻只停对应角色，其他单位与环境保持运动。大招的停顿已经计入时间表。
  function jointClock(lens, u, t, speed) {
    if (!lens.mode) return t;
    const hit = lens.recent.findLast(
      (h) =>
        (h.u === u.id || h.v === u.id) &&
        !(lens.active && lens.active.u === h.u && Math.abs(lens.active.at - h.at) < 0.25),
    );
    if (!hit) return t;
    const span = (hit.hold / 50) * (speed > 1 ? 0.48 : 1),
      age = t - hit.at;
    if (age < 0 || age > span + 2.5) return t;
    return hit.at + Math.max(0, age - span) + span * ramp((age - span) / 2.5);
  }

  return { scout, timeTrack, frameLens, jointClock, fit, ramp };
})();


// ui/battleHud.js
// 单位头顶与首领栏共用爪印和笔刷，长度以 900 宽的战斗画布为准。
function drawHealthGauge(c, x, y, length, hp, enemy, shield = 0, chip = 0, top = false) {
  const left = -length / 2, right = length / 2;
  function dot(x, y, r, ink) {
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = ink;
    c.fill();
  }
  function line(x, y, endX, endY, ink, width) {
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(endX, endY);
    c.strokeStyle = ink;
    c.lineWidth = width;
    c.stroke();
  }
  // 保持笔锋宽度固定，低血量时将向左的飞白收在爪印下。
  function brush(end, h, ink, dy = 0) {
    c.beginPath();
    c.moveTo(left, dy - 0.86 * h);
    c.lineTo((left + end) / 2, dy - 1.04 * h);
    for (const [dx, k] of brushTip) c.lineTo(Math.max(left, end + dx), dy + k * h);
    c.lineTo(left, dy + h);
    c.closePath();
    c.fillStyle = ink;
    c.fill();
  }
  c.save();
  c.translate(x, y);
  c.lineCap = c.lineJoin = "round";
  c.save();
  c.rotate(top ? -0.009 : -0.039);
  brush(right + 3, 12.5, "#fff1ce", 0.4);
  brush(right + 2, 10.9, "#33202a");
  const edge = (ratio) => left + 12 + (length - 10) * clamp(ratio, 0, 1);
  if (chip > hp) brush(edge(chip) - 1, 7.6, "#ffeab1");
  if (hp > 0) {
    const end = Math.max(left + 18, edge(hp));
    brush(end - 1, 7.6, enemy ? "#e6311b" : "#0b986c");
    brush(end - 1, 4.6, enemy ? "#ff7041" : "#73db44", -2.4);
    line(left + 5, -4.9, end - 5, -5.2, enemy ? "#ffed99" : "#ebff97", 1.7);
    line(left + 4, 10.4, end - 4, 9.3, enemy ? "#b52d18" : "#217a45", 1.6);
  }
  dot(right + 10, -9, 1.9, "#381f23");
  dot(right + 13, -12, 1.23, "#381f23");
  dot(right + 5, 10, 1.32, "#381f23");
  c.restore();

  c.save();
  c.translate(left + 3, 0);
  c.rotate(-0.15);
  dot(0, 0, 17, "#452414");
  dot(0, 0, 14.5, "#fff9d8");
  dot(0, 0, 12.4, enemy ? "#a82b26" : "#126a4f");
  c.fillStyle = "#fff6cb";
  for (const [a, b, angle] of [[-7, -3, -0.48], [-2.8, -6.6, -0.22], [2.7, -6.6, 0.22], [7, -3, 0.43]]) {
    c.beginPath();
    c.ellipse(a, b, 1.92, 2.78, angle, 0, Math.PI * 2);
    c.fill();
  }
  c.beginPath();
  c.moveTo(0, -2.2);
  c.bezierCurveTo(3.9, -2.2, 8.5, 4.4, 5.9, 6.7);
  c.bezierCurveTo(3.9, 9, 1.5, 6.6, 0, 6.8);
  c.bezierCurveTo(-1.5, 6.6, -3.9, 9, -5.9, 6.7);
  c.bezierCurveTo(-8.5, 4.4, -3.9, -2.2, 0, -2.2);
  c.fill();
  c.restore();
  if (shield > 0) {
    const start = left + 16, width = Math.max(6, (length - 20) * Math.min(1, shield));
    c.beginPath();
    (c.roundRect || c.rect).call(c, start, -20, width, 6.6, 3.3);
    c.fillStyle = "#ffcc39";
    c.fill();
    c.strokeStyle = "#68391b";
    c.lineWidth = 2.2;
    c.stroke();
    line(start + 3, -18.6, start + width - 3, -18.6, "#fff9b6", 1.4);
  }
  c.restore();
}
const brushTip = [
  [-12, -0.97], [6, -0.92], [-2, -0.73], [7, -0.65], [-3, -0.27], [8, -0.33],
  [-2, -0.11], [-6, 0.02], [6, 0.065], [-5, 0.26], [0, 0.48], [-10, 0.66],
  [5, 0.89], [-12, 0.85], [-22, 0.98],
];

// 在屏幕坐标排版。已画出的血条、状态、面部和技能牌优先占位。
// 只比较两条斜带在相交区间内的高度，允许拖尾和描边在连击时相叠。
function positionBattleLabel(label, x, y, occupied, header, previous, elapsed) {
  const { w, h, slope = 0, number, cast } = label;
  const margin = w / 2 + (number ? 13 : 9), half = (h + Math.abs(slope) * w) / 2;
  const top = header + half + 3, bottom = 1440 - half;
  x = clamp(x, margin, 900 - margin);
  y = clamp(y, top, bottom);
  const prior = previous && elapsed >= 0 && elapsed < 4 ? previous : null;
  if (prior && !elapsed) {
    label.x = prior.x;
    label.baseY = prior.baseY;
    return;
  }
  const oldX = prior?.x ?? x, oldY = prior ? prior.baseY - (label.rise || 0) * elapsed : y;
  let best = Infinity;
  function consider(cx, cy) {
    if (cx < margin || cx > 900 - margin || cy < top || cy > bottom) return;
    // 减少动态时已让开的数字保持原位，避免反复往同一个命中点聚拢。
    let cost = prior && number && label.rise === 0 ? 0 : (cx - x) ** 2 + (cy - y) ** 2;
    if (prior) cost += (number ? 5 : 1.5) * ((cx - oldX) ** 2 + (cy - oldY) ** 2);
    if (cost >= best) return;
    for (const r of occupied) {
      const dx = cx - r.x, overlap = (w + r.w) / 2 - Math.abs(dx);
      if (overlap <= 0) continue;
      const left = Math.max(cx - w/2, r.x - r.w/2), right = Math.min(cx + w/2, r.x + r.w/2);
      const mid = (left + right) / 2, tilt = r.slope || 0;
      const gap = Math.abs(cy - r.baseY + slope * (mid - cx) - tilt * (mid - r.x));
      const height = (h + r.h + Math.abs(slope - tilt) * (right - left)) / 2;
      const depth = Math.min(overlap / Math.min(w, r.w), (height - gap) / Math.min(h, r.h));
      if (depth <= 0) continue;
      if (r.pending) {
        // 技能牌出现前已在移动的数字只影响初始选位，不压过血条与头像。
        cost += 18000 * depth * depth;
      } else if (number && r.number) {
        // 同一受击者的连击可压住上一组边缘，仍留出数字及正负号的空间。
        const allowance = label.source === r.source ? 0.13 : 0.07;
        cost += 360 * depth + 1150000 * Math.max(0, depth - allowance) ** 2;
      } else {
        cost += (r.face ? 130000 : 520000) * depth;
      }
      if (cost >= best) return;
    }
    best = cost;
    label.x = cx;
    label.baseY = cy;
  }
  // 数值出现后只在本帧能到达的位置内择优。绕开正在移动的邻字，
  // 避免向远处的空位插值时反而从另一组数字中间穿过。
  if (number && prior) {
    const radius = elapsed * 22;
    consider(clamp(oldX, margin, 900 - margin), clamp(oldY, top, bottom));
    consider(prior.x, clamp(prior.baseY, top, bottom));
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      consider(prior.x + radius * Math.cos(angle), clamp(prior.baseY + radius * Math.sin(angle), top, bottom));
    }
    return;
  }
  consider(x, y);
  if (prior) {
    consider(oldX, oldY);
    if (best > 0) {
      // 细调一小步就能避开的遮挡，不挪到远处的空位。
      for (const delta of [-8, 8]) {
        consider(oldX + delta, oldY);
        consider(oldX, oldY + delta);
      }
    }
  }
  if (best > 0) {
    const dx = cast ? 32 : Math.max(26, w / 2);
    const dy = cast ? 22 : h * 0.46;
    // 由近及远向四周试探。数值斜向错位，尽量让连续命中排在一起。
    for (let row = 0; row <= 12; row++) {
      if ((row * dy) ** 2 > best * (1 + slope * slope)) break;
      for (let col = 0; col <= 18; col++) {
        const side = col % 2 ? (col+1)/2 : -col/2;
        if ((side * dx) ** 2 > best) break;
        const px = x + side * dx;
        const offset = number ? Math.max(top - y, slope * (px - x)) : 0;
        consider(px, y - row * dy + offset);
        if (row) consider(px, y + row * dy + offset);
      }
    }
  }
  if (prior) {
    // 移动的血条或新出现的状态不能让已有飘字突然跳到另一行。
    const dx = label.x - prior.x, dy = label.baseY - prior.baseY;
    const step = Math.min(1, elapsed * (cast ? 38 : 22) / Math.max(1, Math.hypot(dx, dy)));
    label.x = clamp(prior.x + dx * step, margin, 900 - margin);
    label.baseY = clamp(prior.baseY + dy * step, top, bottom);
  }
}


// ui/battleLabels.js
// 技能牌和飘字按 900 宽的屏幕坐标绘制，不跟随战斗镜头缩放。
const castInks = {
  physical: { light: "#ffba6e", mid: "#fc492a", hot: "#ff7652", main: "#b72117", deep: "#5c1215" },
  magic: { light: "#b2f5ff", mid: "#269aff", hot: "#4ad4ff", main: "#1557bd", deep: "#142e69" },
  support: { light: "#fff7b0", mid: "#ffc226", hot: "#ffe576", main: "#c57508", deep: "#754006" },
};
const numberStyles = {
  hit:  { sign: "-", scale: 0.96, top: "#ffffff", face: "#fffdf8", edge: "#c5e6f4", flash: "#e8fcff", line: "#80dcff", color: "#409ecd", ink: "#130f1b" },
  crit: { sign: "-", scale: 1.34, top: "#ffe596", face: "#ff5633", edge: "#fa1e22", flash: "#fff39b", line: "#ffb623", color: "#ff421a", ink: "#240e18" },
  heal: { sign: "+", scale: 0.94, top: "#ffffe1", face: "#ffdd3d", edge: "#ffad17", flash: "#fffccc", line: "#ffed48", color: "#eb9e0a", ink: "#2f1c14" },
};

function combatLabel(z) {
  const value = z.text;
  if (z.k === "cast") {
    const scale = 0.72 * (z.enemy ? 0.77 : value.length <= 3 ? 0.92 : value === SK.H1.name ? 0.815 : 0.86);
    const span = 65 + Math.min(6, value.length) * 55;
    return { value, cast: true, ink: castInks[z.skillType] || castInks.support, enemy: z.enemy,
      scale, span, w: (span + 177) * scale, h: 112 * scale, slope: -0.15 };
  }
  // 仅对纯数值补符号，保留“归队”“分担”等文字及护盾的独立样式。
  const numeric = /^[+-]?\d+$/.test(value);
  if (numeric && numberStyles[z.k]) {
    const ink = numberStyles[z.k], digits = value.replace(/^[+-]/, "");
    const width = digits.length * 21 - (digits.match(/1/g) || []).length * 4;
    const scale = ink.scale, span = Math.min(width, 132 / scale - 13);
    return { value: ink.sign + digits, number: true, ink, scale, span,
      w: (span + 32) * scale, h: 43 * scale, slope: -0.21 };
  }
  if (numeric && z.k === "shield")
    return { value: "+" + value.replace(/^[+-]/, ""), fill: "#1475ed", outline: "#fff", size: 35 };
  const colors = { heal: "#208852", shield: "#2a739f", miss: "#356e40" };
  return { value, fill: colors[z.k] || "#50346e", size: 28 };
}

// 取景点为立绘宽高的比例。长耳、武器及偏身姿势会使脸部偏离原图中心。
function castPortrait(key) {
  const crops = {
    "heroes/2R1-1": [0.54, 0.316, 150], "heroes/5M1-1": [0.574, 0.293, 159],
    "story/4H1": [0.537, 0.269, 155], "heroes/0W2-1": [0.607, 0.273, 160],
    "heroes/3F2-1": [0.722, 0.268, 161], "foes/1-E25": [0.642, 0.374, 149],
    "foes/1-E26": [0.576, 0.404, 163], e26: [0.611, 0.322, 159],
  };
  if (crops[key]) return crops[key];
  const species = /^(?:heroes|story)\/(\d)/.exec(key)?.[1] ?? (/^p\d+$/.test(key) ? Number(key.slice(1)) % 8 : -1);
  if (species < 0) return [0.53, 0.36, 125];
  const x = [0.56, 0.54, 0.53, 0.62, 0.54, 0.51, 0.55, 0.48][species];
  const y = [0.28, 0.28, 0.36, 0.32, 0.31, 0.33, 0.28, 0.30][species];
  return [x, y, 148];
}

function battleLabels(c, calm) {
  const dark = "#130f12", cache = new Map();
  const unit = t => clamp(t, 0, 1);
  const ease = t => 1 - (1 - unit(t)) ** 3;
  // 固定笔锋纹理，不消耗战斗随机数。
  function noise(i) {
    const n = Math.sin(i * 173.2 + 317.8) * 44428.9;
    return n - Math.floor(n);
  }
  function ramp(ctx, x, y, xx, yy, first, mid, last) {
    const g = ctx.createLinearGradient(x, y, xx, yy);
    g.addColorStop(0, first);
    g.addColorStop(0.45, mid);
    g.addColorStop(1, last);
    return g;
  }
  function ink(ctx, points, fill, edge, width) {
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
    ctx.closePath();
    if (edge) {
      ctx.strokeStyle = edge;
      ctx.lineWidth = width;
      ctx.stroke();
    }
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
  }
  function glint(x, y, h, w, color) {
    ink(c, [x, y-h, x+w*.22, y-h*.19, x+w, y, x+w*.22, y+h*.19,
      x, y+h, x-w*.22, y+h*.19, x-w, y, x-w*.22, y-h*.19], color);
  }
  // 按可见笔画居中。数字统一字宽，长技能名只在超出牌面时压缩。
  function lettering(ctx, value, x, width, fill, edge, line, cast) {
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.lineJoin = "round";
    ctx.font = cast ? "60px TrailInk, TrailKai, KaiTi, serif" : "48px Bangers, TrailKai, sans-serif";
    if (!cast) ctx.letterSpacing = "1.25px";
    const m = ctx.measureText(value);
    const left = m.actualBoundingBoxLeft ?? m.width / 2, right = m.actualBoundingBoxRight ?? m.width / 2;
    const dx = (left - right) / 2, dy = ((m.actualBoundingBoxAscent ?? 38) - (m.actualBoundingBoxDescent ?? 7)) / 2;
    const ratio = width / Math.max(1, left + right);
    ctx.translate(x, cast ? -1 : 0);
    ctx.scale(cast ? Math.min(1, ratio) : ratio, 1);
    ctx.strokeStyle = edge;
    ctx.lineWidth = line;
    ctx.strokeText(value, dx, dy);
    ctx.fillStyle = fill;
    ctx.fillText(value, dx, dy);
    ctx.strokeStyle = fill;
    ctx.lineWidth = cast ? 1.2 : 0.4;
    ctx.strokeText(value, dx, dy);
    ctx.restore();
  }
  function portraitCut(ctx, key, image, p) {
    ctx.save();
    ctx.translate(-40, -1);
    ink(ctx, [-74,48,-55,11,-73,21,-45,-28,-69,-24,-33,-45,58,-46,32,44], dark);
    ink(ctx, [-79,52,-46,-31,0,-36,-34,44], p.mid);
    ink(ctx, [-88,48,-48,-38,-65,27], p.hot);
    ink(ctx, [-71,47,-62,32,-70,35,-45,-47,65,-48,27,43], dark, dark, 3.6);
    const cut = [-67,43,-57,30,-63,29,-42,-43,59,-44,20,39];
    ink(ctx, cut, ramp(ctx, -45,-37,26,44, p.main,p.mid,p.deep), ramp(ctx, 0,-40,0,40, p.hot,p.light,p.mid), 3);
    ctx.save();
    ctx.clip();
    for (let j = 0; j < 21; j++) {
      const y = noise(11*j+2)*95-39;
      ink(ctx, [-81,y,64,y-19,-66,y+4], j % 3 ? "#ffefb745" : p.main);
    }
    if (image?.naturalWidth) {
      const [cx, cy, h] = castPortrait(key), w = h * image.naturalWidth / image.naturalHeight;
      ctx.rotate(0.068);
      ctx.imageSmoothingQuality = "high";
      ctx.shadowColor = "#190709e6";
      ctx.shadowBlur = 4;
      ctx.drawImage(image, -w*cx, -h*cy, w, h);
    }
    ctx.restore();
    ink(ctx, [-67,42,34,36,-43,48,-80,54], dark);
    ink(ctx, [-75,49,-24,40,83,36,-55,51], p.mid);
    ink(ctx, [-68,48,20,37,-34,46], p.light);
    ink(ctx, [-72,44,-57,9,-54,15], p.light);
    ink(ctx, [12,47,55,-52,79,-53,37,37], dark);
    for (let j = 0; j < 3; j++) {
      const x = 39 + j * 10;
      ink(ctx, [x-25,44-j*7,x+13,-30,x+34,-55+j*6,x-6,19], p.mid);
      ink(ctx, [x-26,45-j*7,x+12,-28,x+17,-30], p.light);
    }
    ctx.restore();
  }
  // 同一场战斗中重复施放只合成一次。头像直接取自该单位当前使用的立绘。
  function card(label, key) {
    const { value, span, ink: p } = label, id = [key, value, p.main].join("/");
    if (cache.has(id)) return cache.get(id);
    const image = key && picture(key);
    const tile = document.createElement("canvas");
    tile.width = span + 208;
    tile.height = 148;
    const ctx = tile.getContext("2d"), l = -span / 2, r = span / 2;
    ctx.translate(tile.width / 2 + 40, tile.height / 2);
    ink(ctx, [l-8,24,l+9,-40,l+40,-35,r+42,-54,r+19,-39,r+38,-44,r-6,-19,r+23,0,r-14,18,l-12,52,l+5,36,l-38,46], p.deep);
    ink(ctx, [l-24,35,l+3,-22,l+84,-26,r+53,-55,r+21,-30,r+7,-27,r-16,11,l+28,51,l+46,41,l-36,55], p.mid);
    ink(ctx, [l-5,-31,r-37,-40,r-22,-35,r+25,-37,r+5,-18,r+16,-23,r-5,-8,r+1,13,r-32,21,r+15,25,r-35,30,r-88,32,l-11,39,l+9,26,l-30,30,l-1,7,l-15,6,l+2,-10,l-22,-17,l+9,-19], dark);
    for (let i = 0; i < 89; i++) {
      const s = i % 2 ? 1 : -1;
      const x = (span-28)*(.52-noise(i+33)), y = s*(22+noise(7*i)*19)-x*.048;
      const len = (4+53*noise(i*21+6))*(x>0 ? 1 : -1), dy = (.6+noise(i+1)*3)*s;
      ink(ctx, [x,y-dy,x+len,y-len*.116,x-.32*len,y+dy], Math.abs(y)>30 && i%3===2 ? p.mid : i%9 ? dark : p.hot);
    }
    for (let j = 0; j < 210; j++) {
      ctx.fillStyle = j % 3 ? "#07030a32" : "#fff2b82e";
      ctx.fillRect(l+4+noise(j+8)*(span-12), -28+noise(j+621)*58, .5+noise(j*77)*2, 1+noise(j*14));
    }
    ink(ctx, [l-3,42,r+32,19,r-31,33], p.mid);
    ink(ctx, [l+4,42,r-13,25,l+29,44], p.light);
    ink(ctx, [l-14,-34,r+33,-50,r-5,-43], p.hot);
    for (let j = 0; j < 22; j++) {
      const x = j%2 ? l-5-noise(j+97)*30 : r+10+noise(j+11)*28, y = (noise(j+234)-.64)*91;
      ink(ctx, [x,y,x+5*noise(j+92),y-7,x+1,y+4], j%3 ? dark : p.mid);
    }
    ctx.save();
    ctx.translate(l, 0);
    portraitCut(ctx, key, image, p);
    ctx.restore();
    ctx.transform(1, 0, -0.11, 1, 0, 0);
    lettering(ctx, value, 6, span-45, ramp(ctx, 0,-22,0,35, "#fffdf1","#fffaf1",p.light), dark, 6, true);
    if (image?.naturalWidth) cache.set(id, tile);
    return tile;
  }
  function drawCard(label, t, key) {
    const tile = card(label, key), p = label.ink;
    const enter = 1 - ease(t / 0.115), exit = unit((t - 0.73) / 0.27) ** 2;
    const scale = label.scale * (1 + 0.055 * Math.sin(Math.PI * unit(t / 0.255)));
    c.globalAlpha *= unit(t / 0.055) * (1 - exit);
    c.scale(scale, scale);
    c.translate((label.enemy ? -1 : 1) * (13 * exit - 37 * enter), 10 * enter - 20 * exit);
    c.rotate(-0.095);
    c.drawImage(tile, -tile.width / 2, -tile.height / 2);
    if (t >= 0.39) return;
    const q = ease(t / 0.32);
    c.save();
    c.translate(40 - label.span / 2 + (label.span + 39) * q, 13 - 32 * q);
    c.rotate(-0.61);
    c.globalAlpha *= 1 - q;
    glint(0, 0, 30, 139, "#fffbe3");
    c.restore();
    c.globalAlpha *= unit((0.39 - t) * 4) * unit(t * 13);
    for (let j = 0; j < 12; j++) {
      const k = ease(t * 1.65) * (0.4 + noise(j+5)*0.65);
      const x = 31 + label.span / 2 + (24+66*noise(j+31))*k, dy = 85*(noise(j+76)-0.5)*k;
      ink(c, [x,dy-19,x-13*(1-k),dy*.87-16.5,x-34*(1-k),dy*.6-19], j%2 ? p.hot : p.light);
    }
  }
  function drawNumber(label, t) {
    const { value, span, ink: p } = label, digits = value.slice(1);
    const enter = 1 - ease(t / 0.19), end = unit((t - 0.7) / 0.3);
    const pop = 1 - 0.16 * enter + 0.12 * Math.sin(Math.PI * unit(t / 0.27)) - end * end * 0.08;
    c.globalAlpha *= (1 - end * end) * (1 - 0.44 * enter);
    c.scale(label.scale, label.scale);
    c.translate(-14 * enter, 8 * enter);
    c.scale(pop, pop);
    c.rotate(-0.21 - 0.16 * enter);
    c.transform(1, 0, -0.095, 1, 0, 0);
    const l = -span / 2 - 13, r = span / 2 + 13;
    const flash = 1 - ease(t / 0.36), taper = flash * 28 + end * 10;
    for (let j = 0; j < 3; j++) {
      const y = -6 + j * 9, x = l + 11, len = [17, 33, 24][j] + taper;
      ink(c, [x-len,y+1,x+15,y-3,x+9,y+4], p.ink);
      ink(c, [x-len+3,y+1,x+9,y-1,x+5,y+2], j === 1 ? p.line : p.flash);
    }
    ink(c, [l-15-taper,25,l+14,18,r+13,17,r-9,21,l-9,26], p.ink);
    ink(c, [l-16-taper,24,r+9,17,r-10,20], p.line);
    ink(c, [l+6,27,r-7,21,r-20,24], p.color);
    c.save();
    c.translate(-2.4, 3.2);
    lettering(c, digits, 12, span, p.color, p.ink, 7.3, false);
    c.restore();
    lettering(c, digits, 12, span, ramp(c, 0,-19,0,19, p.top,p.face,p.edge), p.ink, 6.4, false);
    // 正负号独立绘制，避免压缩长数字时一起变窄。
    c.save();
    c.translate(l+6, 0);
    c.lineJoin = "round";
    const sign = p.sign === "+" ? [-4,-12,4,-12,4,-4,12,-4,12,4,4,4,4,12,-4,12,-4,4,-12,4,-12,-4,-4,-4]
      : [-11,-4,10,-4,10,4,-11,4];
    ink(c, sign, p === numberStyles.crit ? p.line : p.face, p.ink, 5);
    c.restore();
    if (p !== numberStyles.hit) {
      glint(r+5, -17, 10, 6, p.ink);
      glint(r+5, -17, 7, 4, p.flash);
    }
    if (flash > 0) {
      c.globalAlpha *= flash;
      ink(c, [l-26,21,r+18,-21,r-6,-3], p.flash);
      glint(r+10, -17, 13, 22, p.flash);
    }
  }
  return (label, progress, key) => {
    c.save();
    c.translate(label.x, label.baseY);
    const t = calm ? 0.5 : progress;
    if (calm) c.globalAlpha *= unit((1 - progress) * 4);
    if (label.cast) drawCard(label, t, key);
    else drawNumber(label, t);
    c.restore();
  };
}


// ui/battlePainter.js
// 镜头只作用在世界层。立绘、光效、飘字与界面分别合成。
function visibleDeath(b, u) {
  if (u.died == null) return Infinity;
  const z = b.fx.findLast((e) => e.t === u.died && e.source === u.id && ["hit", "crit"].includes(e.k));
  return z ? contactTime(z) : u.died;
}
function shownHP(b, u, t) {
  const hit = b.fx.find((e) => e.source === u.id && e.hpBefore != null && t < contactTime(e));
  return hit?.hpBefore ?? ratio(u);
}
function waveArt(map, waves, seed) {
  // 只预载本场实际出阵的立绘。两类召唤首领还会交替叫出新旧造型的援兵。
  const artKeys = new Set();
  waves.forEach((wave, i) =>
    wave.forEach((k, slot) => {
      const variant = enemyVariant(seed, i + 1, wave, slot);
      artKeys.add(enemyPicture(map, k, variant));
      if (k === "S5" || k === "B2") {
        const add = k === "S5" ? "E01" : "E03";
        artKeys.add(enemyPicture(map, add));
        artKeys.add(enemyPicture(map, add, true));
      }
    }),
  );
  return artKeys;
}
const actorPicture = (fight, u) => u.enemy ? enemyPicture(fight.map, u.code, u.variant) : portrait(u);
function battleArt(fight) {
  const keys = waveArt(fight.map, fight.waves, fight.trickSeed ?? fight.stage);
  for (const u of fight.units) keys.add(actorPicture(fight, u));
  return [...keys, "map" + fight.map, ...effectSheets, "leaves"];
}
function screenPainter(canvas, b, g, calm) {
  const { fit, ramp, jointClock } = BattleCamera;
  const c = canvas.getContext("2d");
  const drawScenery = calm ? null : battleScenery(c, b, g.seed);
  const actorArt = u => actorPicture(b, u);
  const layout = battleLayout(b, (u) => picture(actorArt(u)));
  const drawSigns = statusRenderer(c, calm, layout),
    motion = battleMotion(b, calm, layout);
  const art = battleSkillArt(c, calm),
    effects = battleEffects(c, b, calm, drawSigns, art, layout);
  let lens, tick, speed;
  const X = (v) => v.x * 100,
    /** 换算战场纵坐标。参数：v（位置）。返回：画布纵坐标。 */
    Y = (v) => layout.y(v.y);
  const font = (size) => size + "px TrailKai, KaiTi, serif";
  const text = (s, x, y, color, size = 28, outline = "#fff7dc") => {
    c.save();
    c.textAlign = "center";
    c.font = font(size);
    c.strokeStyle = outline;
    c.lineWidth = size >= 48 ? 10 : 7;
    c.lineJoin = "round";
    if (outline === "#fff") {
      c.shadowColor = "#40230688";
      c.shadowBlur = 5;
      c.shadowOffsetY = 2;
    }
    c.strokeText(s, x, y);
    c.shadowColor = "transparent";
    c.fillStyle = color;
    c.fillText(s, x, y);
    c.restore();
  };
  const drawLabel = battleLabels(c, calm);

  /** 绘制战斗单位。参数：u（单位）、t（当前时间）。返回：无。 */
  function actor(u, t) {
    if (!u.hp && (!u.died || t >= visibleDeath(b, u) + 9)) {
      if (u.revive) text("归队 " + Math.ceil((u.revive - t) / 20), X(u), Y(u), "#009575");
      return;
    }
    const pose = poseUnit(u, t);
    const w = pose.h;
    const image = picture(actorArt(u));
    const x = (pose.x = layout.actorX(pose.x, u));
    const y = pose.y - pose.lift;
    const alpha = (1 - pose.fall) * (u.hidden > t || u.stealth > t ? 0.33 : 1);
    c.save();
    c.globalAlpha = alpha;
    c.fillStyle = "#5534144d";
    c.beginPath();
    c.ellipse(x, pose.y + 1, w * (0.37 - Math.min(0.15, pose.lift / 600)), 0.073 * w, 0, 0, 7);
    c.fill();
    c.restore();
    if (alive(u)) effects.ground(u, pose, t);
    if (activeClip && (activeClip.event.target === u.id || activeClip.event.source === u.id)) {
      c.save();
      c.beginPath();
      c.ellipse(x, pose.y, w * 0.5, w * 0.16, 0, 0, 2 * Math.PI);
      c.lineWidth = 11 * battleScale;
      c.strokeStyle = "#fff9d7";
      c.stroke();
      c.lineWidth = 6 * battleScale;
      c.strokeStyle = u.enemy ? "#ce482d" : "#007b62";
      c.stroke();
      c.restore();
    }
    if (guard(u) > 0) effects.barrier(pose, t);
    if (image.naturalWidth) fighter(u, image, pose, alpha);
    else text(u.name, x, y - w * 0.4, "#733318", 20);
    if (alive(u) || t < visibleDeath(b, u)) hud.push([u, pose]);
  }
  // 血条和状态最后绘制，避免被多人同时施放的范围效果遮住。
  const hud = [], occupied = [];
  function healthBar(u, pose, t) {
    const rawX = lens.X(pose.x, pose.y - pose.lift);
    if (rawX < 0 || rawX > canvas.width) return;
    const len = u.boss ? 182 : 111;
    const x = clamp(rawX, len / 2 + (u.elite ? 45 : 16), canvas.width - len / 2 - 16);
    const h = lens.Y(pose.y - pose.lift, pose.x) - pose.h * lens.zoom - 20;
    drawHealthGauge(c, x, h, len, shownHP(b, u, t), u.enemy, guard(u) / u.max, pose.chip);
    // 飘字先避开血条、爪印和金冠，再与其他飘字错开。
    const crown = u.elite ? 30 : 0;
    occupied.push({ owner: u.id, x: x - crown / 2, baseY: h - 2, w: len + 30 + crown, h: 40 });
    if (u.elite) {
      // 金冠紧贴血条，不占用轮换状态图标的位置。
      c.save();
      c.translate(x - len / 2 - 28, h);
      c.lineJoin = "round";
      c.lineWidth = 4;
      c.strokeStyle = "#773916";
      c.fillStyle = "#ffcf38";
      c.beginPath();
      c.moveTo(-10, 9);
      c.lineTo(-14, -9);
      c.lineTo(-5, -3);
      c.lineTo(0, -14);
      c.lineTo(5, -3);
      c.lineTo(14, -9);
      c.lineTo(10, 9);
      c.closePath();
      c.stroke();
      c.fill();
      c.fillStyle = "#fff5cc";
      c.fillRect(-7, 3, 14, 3);
      c.restore();
    }
  }

  // 技能牌跟随实际施法姿势。数字从命中点升起，避免冲刺后追着受击者跑。
  const positions = new WeakMap();
  function floatingText(z, t, pending) {
    const label = combatLabel(z), u = fetchU(b, z.source);
    const pose = label.cast && hud.find(([actor]) => actor === u)?.[1];
    const origin = pose ? pose.x : layout.actorX(X(z), u);
    const foot = pose ? pose.y - pose.lift : Y(z);
    const screenX = lens.X(origin, foot);
    if (screenX < -30 || screenX > 930) return;
    const height = (pose ? pose.h : u ? battleHeight(u) : 132 * battleScale) * lens.zoom;
    const head = lens.Y(foot, origin) - height;
    const start = contactTime(z), age = t - start;
    const progress = clamp(age / Math.max(1, z.t + z.len - start), 0, 1);
    const header = b.warnings.length ? 295 + (b.enemyFormation ? 70 : 0) : layout.header;
    let x = screenX, y = head;
    c.save();
    if (label.cast) {
      for (const r of occupied) {
        if (r.owner === z.source && r.baseY < head) y = Math.min(y, r.baseY - r.h / 2);
      }
      y -= label.h / 2 + 11;
    } else {
      if (!label.number) {
        c.font = font(label.size);
        label.w = c.measureText(label.value).width + 14;
        label.h = label.size + 7;
      }
      const side = label.ink?.sign === "-" ? 1 : -1;
      label.rise = calm ? 0 : label.number ? 7 : 4.5;
      x += side * Math.min(height * 0.4, 84);
      y -= 71 + label.rise * age;
    }
    const event = z.original || z, prior = positions.get(event);
    label.source = z.source;
    const blockers = label.cast && !prior && pending.length ? occupied.concat(pending) : occupied;
    positionBattleLabel(label, x, y, blockers, header, prior, prior ? t - prior.t : 0);
    positions.set(event, { x: label.x, baseY: label.baseY, w: label.w, h: label.h, slope: label.slope, pending: label.number, t });
    occupied.push(label);
    c.globalAlpha = textAlpha(z);
    if (label.cast || label.number) {
      drawLabel(label, progress, label.cast && u && actorArt(u));
    } else {
      c.globalAlpha *= clamp((1 - progress) * 2, 0, 1);
      text(label.value, label.x, label.baseY + label.size * 0.35, label.fill, label.size, label.outline);
    }
    c.restore();
  }

  const back = picture("map" + b.map);
  const washed = new WeakMap();
  function soften(image, background = false) {
    if (!washed.has(image)) {
      const result = document.createElement("canvas");
      const scale = Math.min(1, (background ? 650 : 300) / image.naturalHeight);
      const w = (result.width = Math.round(image.naturalWidth * scale));
      const h = (result.height = Math.round(image.naturalHeight * scale));
      const ctx = result.getContext("2d");
      ctx.filter = background ? "blur(2px) saturate(.68)" : "saturate(.45) brightness(.78) blur(1px)";
      ctx.drawImage(image, 0, 0, w, h);
      washed.set(image, result);
    }
    return washed.get(image);
  }
  function poseUnit(u, t) {
    const f = jointClock(lens, u, t, speed);
    const pose = motion.sample(u, f),
      e = lens.active;
    if (e?.duel && !lens.safe && alive(u) && (u.id === e.u || u.id === e.v)) {
      // 在立绘动作允许的范围内拉开肩距，近身斜向相交时仍看清双方。
      const dir = Math.sign(e.d.x - e.a.x || 1);
      const span = Math.abs(e.d.x - e.a.x);
      const offset = fit((166 - span / battleScale) / 130) * lens.lead * battleScale;
      const load = ramp((lens.age + 4) / 2) * (1 - ramp((lens.age + 2) / 1.8));
      const kick = ramp((lens.age + 0.15) / 1.5) * (1 - ramp((lens.age - 1.5) / 4));
      if (u.id === e.u) {
        pose.x -= dir * offset * (31 + 16 * load);
        pose.lean -= load * 0.12;
        pose.arm -= load * 0.23;
      } else {
        pose.x += dir * offset * (12 + 21 * kick);
        pose.lean -= kick * 0.13;
        pose.lift += kick * (pose.rig.heavy ? 4 : 13);
      }
    }
    if (e?.last && e.v === u.id && lens.age >= 0 && !alive(u)) {
      const p = ramp(lens.age / 8.6);
      pose.fall = p;
      pose.x += Math.sign(e.d.x - e.a.x || 1) * 58 * p;
      pose.lift += 55 * Math.sin(Math.PI * p);
      pose.lean -= p * 0.33;
    }
    if (e?.last && u.id === e.u && lens.age > 0 && lens.age < 5) {
      const f = 1 - ramp(lens.age / 5);
      pose.arm += f * 0.27;
      pose.lean += f * 0.1;
    }
    if (lens.mode && b.result === "win" && alive(u) && !u.enemy) {
      const p = fit((t - b.t - 8 - 0.4 * (u.id % 4)) / 8);
      pose.lift += Math.sin(Math.PI * p) * 27;
      pose.arm -= ramp(p * 2) * 0.78;
      pose.lean -= ramp(p * 2) * 0.12;
    }
    return pose;
  }
  const featured = (id) => !lens.active || [lens.active.u, lens.active.v].includes(id);
  function fighter(u, image, pose, alpha) {
    const fade = featured(u.id) ? 0 : lens.tint;
    if (lens.active?.last && !featured(u.id)) alpha *= 1 - 0.54 * lens.lead;
    if (fade > 0.12) {
      const w = fit((fade - 0.12) / 0.23);
      if (w < 0.99) drawFighter(c, image, pose, alpha * (1 - w), calm);
      drawFighter(c, soften(image), pose, alpha * w * (1 - 0.37 * fade), calm);
    } else drawFighter(c, image, pose, alpha * (1 - 0.65 * fade), calm);
  }
  function textAlpha(z) {
    const e = lens.active;
    if (!e) return 1;
    if (e.last) {
      if (z.source === e.v && z.target === e.u && z.t === e.t) return 1;
      return Math.max(0, 1 - 1.7 * lens.lead);
    }
    if (z.k === "cast" && z.source === e.u && hasTitle(e) && z.t === e.t) return 0;
    if (z.target === e.u || z.source === e.u || z.k === "shatter") return 1;
    if (e.duel && lens.lead > 0.6 && !featured(z.source) && !featured(z.target)) return 1 - lens.lead;
    return Math.max(0.16, 1 - lens.tint * 2.2);
  }
  function cleanWords() {
    const out = [],
      slots = new Map();
    for (const z of b.fx) {
      if (typeof z.text !== "string" || !z.text || textAlpha(z) < 0.05 || tick < contactTime(z)) continue;
      if (["crit", "hit"].includes(z.k) && /^\d+$/.test(z.text)) {
        // 各目标只合并同一个攻击者、同一命中步的同类数值。
        const key = [z.source, z.target, z.k, contactTime(z)].join("/");
        if (slots.has(key)) {
          const i = slots.get(key),
            prev = out[i];
          out[i] = { ...prev, original: prev.original || prev, text: String(+prev.text + +z.text) };
          continue;
        }
        slots.set(key, out.length);
      }
      out.push(z);
    }
    // 先给技能牌留位，再排提示和数字。新伤害绘制在较早的数字之上。
    const layer = z => z.k === "cast" ? 0 : ["crit", "hit", "heal"].includes(z.k) ? 2 : 1;
    return out.sort((a, b) => layer(a) - layer(b) || contactTime(a) - contactTime(b));
  }
  function lighting() {
    const e = lens.active;
    if (!e || !lens.tint) return;
    const warm = e.last || e.style === "chains",
      ice = e.style === "ice";
    const wash = c.createRadialGradient(lens.focus.x, lens.focus.y, 35, lens.focus.x, lens.focus.y, 650);
    wash.addColorStop(0, ice ? "#2478d535" : warm ? "#ffbb5929" : "#9298d92d");
    wash.addColorStop(0.49, ice ? "#03366cce" : warm ? "#491c32bb" : "#142042bf");
    wash.addColorStop(1, e.style === "eclipse" ? "#1a022fff" : "#0b1028fa");
    const contact = e.real && lens.age >= 0 && lens.age < 2 && lens.safe < 0.1;
    c.save();
    c.globalAlpha = fit(lens.tint + (contact ? 0.21 * (1 - lens.age / 2) ** 2 : 0));
    c.fillStyle = wash;
    c.fillRect(-50, -50, 1000, 1660);
    c.restore();
  }
  function accent(drift) {
    const e = lens.active;
    if (!e || calm) return;
    const age = lens.age,
      ink = e.last ? battleInks.sun : e.ink,
      x = e.d.x,
      y = e.d.y;
    const angle = Math.atan2(y - e.a.y, x - e.a.x);
    const boost = e.last ? 1 : e.boss ? 0.66 : e.why ? 0.47 : 0.36;
    if (e.style === "eclipse" && age < 0) {
      const w = fit((age + 10) / 9);
      art.halo(e.a.x, e.a.y, 335 * battleScale, "#5628ad", 0.32 * w);
    }
    if (e.last && age < 0) {
      const q = fit(1 + age / 7);
      art.halo(e.a.x, e.a.y, 188 * battleScale, "#ffbc53", q * 0.47);
      art.orbit(e.a.x, e.a.y, (170 - 80 * q) * battleScale, q * 4, 0.75, ink, q, 9 * battleScale);
    }
    if (age >= 0 && age < 11 && (e.real || e.last)) {
      const f = fit((age + 0.13 + drift * 0.5) / 10);
      const pow = boost * (1 - f) ** 2;
      c.save();
      c.translate(x, y);
      c.scale(battleScale, battleScale);
      c.rotate(angle);
      c.globalCompositeOperation = "lighter";
      if (e.last) {
        const edge = ink[2];
        for (let i = 0; i < 34; i++) {
          const a = art.noise(e.t + 31 * i) * Math.PI * 2,
            r = 76 + art.noise(3 * i + 71) * 190 + f * 230;
          const len = (0.28 + art.noise(i * 4 + 17)) * (1 - f) * r;
          c.save();
          c.rotate(a);
          c.globalAlpha = pow * (i % 3 ? 0.55 : 0.95);
          c.beginPath();
          c.moveTo(r * 0.57, 0);
          c.lineTo(r + len, 0);
          c.lineTo(r, 1 + art.noise(i) * 5.5);
          c.fillStyle = i % 3 ? ink[1] : edge;
          c.fill();
          c.restore();
        }
        art.tile("cleave", 0, -4, 302 + f * 330, pow * 0.56, -0.63, 144 + f * 141);
        if (e.third && e.skill !== "R1")
          art.tile("wings", 0, -45, 345 + f * 280, pow * 0.65, -angle, 260 + f * 210);
        art.scatter(0, 0, f, 296, ink, 27, e.t, 0.42, 0, 6.28);
      }
      if (e.style === "leap" || e.style === "hammer" || e.style === "chains") {
        c.save();
        c.rotate(-angle);
        art.scatter(0, 56, f, 169, battleInks.amber, 13, e.t, 0.71, -1.57, 3);
        art.tile("rubble", 0, 51, 286, pow, -0.16, 154);
        c.restore();
      }
      art.flash(0, 0, (e.last ? 109 : 62) * boost, ink, fit(1 - f * 2.2), -0.17);
      c.restore();
    }
  }
  // 把真实交锋双方的立绘带进题签，预警期间让出整块视野。
  function hasTitle(e) {
    return (
      !calm &&
      (!b.warnings.length || b.result) &&
      (e.last || (speed <= 1 && (e.boss || e.duel || e.grade >= 4 || (e.beats.length > 1 && lens.mode === 2))))
    );
  }
  function ribbon() {
    const e = lens.active;
    if (!e || !hasTitle(e)) return;
    const u = fetchU(b, e.u),
      v = e.duel && fetchU(b, e.v);
    if (!u || lens.age > 5.6) return;
    const enter = ramp((tick - e.begin) / 2.8),
      exit = ramp((lens.age - 2.7) / 2.9);
    const alpha = enter * (1 - exit) * ramp((lens.age + 11) / 3);
    if (alpha < 0.01) return;
    const mirror = u.enemy ? -1 : 1,
      ink = e.last ? battleInks.sun : e.ink;
    const lo = Math.min(e.a.y, e.d.y),
      hi = Math.max(e.a.y, e.d.y);
    const y = lo > 560 ? (b.enemyFormation ? 385 : 321) : hi < 1110 ? 1260 : (lo + hi) / 2;
    occupied.push({ x: 450, baseY: y, w: 900, h: 140 });
    const pulse = Math.exp(-Math.max(lens.age, 0) * 1.4) * (lens.age >= 0 ? 1 : 0);
    function wedge(points, color) {
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(points[0], points[1]);
      for (let k = 2; k < points.length; k += 2) c.lineTo(points[k], points[k + 1]);
      c.closePath();
      c.fill();
    }
    function portraitStrip(subject, side, rival) {
      const image = picture(actorArt(subject));
      const tint = rival ? combatInk({}, subject.enemy) : ink;
      const width = rival ? 335 : v ? 648 : 702;
      c.save();
      c.translate(side === 1 ? 0 : 900, 0);
      c.scale(side, 1);
      c.translate(-175 * (1 - enter) - 124 * exit, 0);
      c.transform(1, -0.037, 0, 1, 0, 5);
      const g = c.createLinearGradient(0, 0, width, 0);
      g.addColorStop(0, tint[0]);
      g.addColorStop(0.38, "#171929");
      g.addColorStop(0.84, "#131825");
      g.addColorStop(1, "#20172a05");
      wedge([0, -60, width + 41, -55, width - 14, -46, width - 75, 45, width - 8, 56, 0, 66], g);
      wedge([0, -65, width + 52, -58, 164, -51, 0, -51], tint[2]);
      wedge([0, 60, width - 6, 52, 224, 67, 0, 68], tint[1]);
      wedge([28, 76, 450, 59, 210, 75], tint[2]);
      c.save();
      c.beginPath();
      c.moveTo(-5, -54);
      c.lineTo(285, -54);
      c.lineTo(198, 62);
      c.lineTo(-5, 62);
      c.clip();
      c.fillStyle = tint[0];
      c.fillRect(0, -60, 290, 135);
      for (let i = 0; i < 12; i++) {
        const x = art.noise(i + e.t) * 340 - 55,
          a = art.noise(128 + i) * 120 - 53;
        wedge([x, a, x + 160, a - 5, x + 15, a + 2], tint[1] + "a6");
      }
      if (image.naturalWidth) {
        const size = 257 + enter * 18 + 8 * pulse,
          w = (size * image.naturalWidth) / image.naturalHeight;
        c.translate(111 + enter * 8 - 7 * exit, -size * 0.325);
        c.scale(battleRig(subject, b.map).mirror, 1);
        c.drawImage(image, -w / 2, 0, w, size);
      }
      c.restore();
      wedge([209, 65, 293, -72, 224, 59], tint[2]);
      wedge([222, 73, 308, -64, 244, 48], tint[1]);
      c.restore();
    }
    c.save();
    c.translate(0, y);
    c.globalAlpha = alpha;
    if (v) portraitStrip(v, -mirror, true);
    portraitStrip(u, mirror, false);
    const tag = e.last ? "终结一击" : e.duel ? "交锋" : e.boss ? "首领技" : ["", "一转", "二转", "三转"][e.rank];
    const title = e.last ? SK[e.skill]?.name || "决胜一击" : e.why === "clash" ? "近身对决" : e.name;
    c.translate(450 - mirror * ((v ? 1 : 9) + 130 * (1 - enter) + 104 * exit), -9);
    c.rotate(-0.037 * mirror);
    c.textAlign = "center";
    c.lineJoin = "round";
    c.strokeStyle = "#100e1b";
    const caption = (str, y, sz, color) => {
      c.font = "bold " + sz + "px TrailKai, KaiTi, serif";
      c.lineWidth = 5;
      c.strokeText(str, 0, y, 315);
      c.fillStyle = color;
      c.fillText(str, 0, y, 315);
    };
    caption(tag + " · " + u.name, -14, 26, ink[2]);
    caption(title, 39, 49 + 3 * pulse, "#fff7d9");
    if (e.beats.length > 1) {
      const count = e.beats.length;
      for (let i = 0; i < count; i++) {
        const x = (i - (count - 1) / 2) * 36,
          lit = e.beats[i].at <= tick;
        wedge([x - 12, 51, x + 16, 51, x + 7, 64, x - 21, 64], lit ? "#fff8b2" : "#524354");
      }
    }
    c.restore();
  }
  // 速度线沿冲击点放射。只画外缘，让主体、武器和命中数字保持清晰。
  function speedLines(drift) {
    const e = lens.active;
    if (!e || !e.real || speed > 1 || e.grade < 3 || lens.safe > 0.05 || (e.wide && !e.last)) return;
    const age = lens.age;
    if (age < -2.8 || age > 3.5) return;
    const p = age < 0 ? ramp(1 + age / 2.8) : 1 - ramp(age / 3.5);
    const power = p * (e.last ? 0.95 : e.duel ? 0.72 : 0.54) * (lens.mode === 1 ? 0.75 : 1);
    const ink = e.last ? battleInks.sun : e.ink;
    const x = lens.X(e.d.x, e.d.y),
      y = lens.Y(e.d.y, e.d.x);
    c.save();
    c.translate(x, y);
    for (let i = 0; i < 54; i++) {
      const a = ((i + art.noise(i + e.t) * 0.85) * Math.PI * 2) / 54;
      const ax = Math.cos(a),
        ay = Math.sin(a);
      const edge = Math.min((ax > 0 ? 900 - x : -x) / ax, (ay > 0 ? 1560 - y : -y) / ay);
      if (edge < 229 || !Number.isFinite(edge)) continue;
      const f = art.noise(419 + i);
      const r = Math.max(167 * battleScale, edge * (1 - (0.26 + 0.35 * f) * p + 0.07 * drift));
      const w = 2 + 12 * art.noise(36 + i);
      c.globalAlpha = power * (0.22 + 0.57 * f);
      c.fillStyle = i % 5 === 0 ? ink[2] : i % 3 === 0 ? ink[1] : "#120c1e";
      c.beginPath();
      c.moveTo(ax * r, ay * r);
      c.lineTo(ax * (edge + 35) - ay * w, ay * (edge + 35) + ax * w);
      c.lineTo(ax * (edge + 35) + ay * w, ay * (edge + 35) - ax * w);
      c.fill();
    }
    c.restore();
  }
  function paint(t, cam, rate, drift = 0) {
    tick = t;
    lens = cam;
    speed = rate;
    motion.read(t);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.save();
    c.translate(450 + lens.x, 780 + lens.y);
    c.rotate(lens.roll);
    c.scale(lens.zoom, lens.zoom);
    c.translate(-450, -780);
    c.fillStyle = "#182238";
    c.fillRect(-40, -40, 980, 1640);
    if (back.naturalWidth) {
      c.drawImage(back, -24, -24, 948, 1608);
      if (lens.tint > 0.14) {
        c.save();
        c.globalAlpha = fit((lens.tint - 0.14) * 2.8);
        c.drawImage(soften(back, true), -24, -24, 948, 1608);
        c.restore();
      }
    }
    drawScenery?.(t + drift * 0.24);
    lighting();
    effects.stage(t, lens.active);
    const ending = lens.active?.last,
      clear = !!b.result;
    if (!ending || lens.age < 2) effects.behind(t);
    if (!clear) {
      for (const z of b.zones || []) effects.zone(z, t);
      for (const w of b.warnings) effects.warning(w, t);
    }
    for (const j of b.jobs) if (j.kind === "trap") text("◎", X(j.p), Y(j.p), "#3e8854", 44 * battleScale);
    hud.length = occupied.length = 0;
    const e = lens.active,
      duel = e?.duel && lens.lead > 0.48 && !b.warnings.length;
    for (const u of by(b.units, (x) => x.y + (duel && featured(x.id) ? 20 : 0))) actor(u, t);
    const impacts = new Set();
    for (const z of b.fx) {
      const contact = ["hit", "crit", "block", "shatter"].includes(z.k);
      const source = contact ? z.target : z.source;
      if (duel && !featured(source) && !featured(z.target) && !contact) continue;
      if (ending && lens.lead > 0.35 && source !== e.u && (!e.skill || z.skill !== e.skill)) continue;
      if (ending && lens.age > 7) continue;
      if (contact) {
        const key = [z.source, z.target, z.k, contactTime(z)].join("/");
        if (impacts.has(key)) continue;
        impacts.add(key);
      }
      effects.draw(z, t);
    }
    accent(drift);
    for (const [u, p] of hud)
      if (alive(u) && !clear) {
        if (duel || (e && e.grade >= 4 && lens.lead > 0.65 && !featured(u.id))) continue;
        const signs = drawSigns(b, u, t, p.x, p.y - p.lift, p.h);
        if (signs) occupied.push({
          owner: u.id, x: lens.X(p.x, signs.y), baseY: lens.Y(signs.y, p.x),
          w: signs.w * lens.zoom, h: signs.h * lens.zoom,
        });
      }
    c.restore();
    speedLines(drift);
    const shade = lens.mask;
    if (shade) {
      c.fillStyle = "rgba(9,13,32," + 0.82 * shade + ")";
      c.fillRect(0, 0, 900, 52 * shade);
      c.fillRect(0, 1560 - 52 * shade, 900, 52 * shade);
    }
    for (const [u, p] of hud) {
      if (clear && b.result === "win") continue;
      c.save();
      c.globalAlpha = featured(u.id) ? 1 : Math.max(0.28, 1 - lens.tint * 1.65);
      const faceY = p.y - p.lift - p.h * 0.65;
      occupied.push({ face: true, x: lens.X(p.x, faceY), baseY: lens.Y(faceY, p.x),
        w: p.h * lens.zoom * 0.6, h: p.h * lens.zoom * 0.68 });
      if (lens.Y(p.y - p.lift - p.h, p.x) > layout.header + 21) healthBar(u, p, t);
      c.restore();
    }
    ribbon();
    if (!clear || t - b.t < 8) {
      const words = cleanWords();
      const pending = words.map(z => positions.get(z.original || z)).filter(r => r?.pending && t - r.t < 2);
      for (const z of words) floatingText(z, t, pending);
    }
    // 阵型和首领血条会各占一行，预警名始终显示在它们下方。
    if (b.warnings.length && !clear) {
      const names = b.warnings.map(({ art, code }) =>
        art ? code : code === "path" ? FIELD_NAMES[b.map] : Omen[code] || "警戒",
      );
      text([...new Set(names)].slice(0, 3).join(" · "), 450, b.enemyFormation ? 334 : 264, "#ad311d", 34);
    }
    if (clear && t - b.t > 6) {
      c.save();
      c.globalAlpha = ramp((t - b.t - 6) / 5);
      const win = b.result === "win";
      if (win && !calm) {
        for (let i = 0; i < 32; i++) {
          const f = fit((t - b.t - 5 - art.noise(i) * 6) / 13);
          const x = 450 + Math.cos(i * 2.4) * f * 490,
            y = 310 + Math.sin(i * 2.4) * f * 280 + f * f * 92;
          art.glint(x, y, 6 + art.noise(i) * 14, "#ffec99", f * 4);
        }
      }
      text(win ? "胜 利" : "惜 败", 450, 308, win ? "#fff3a5" : "#f1ebda", 88, "#633317");
      c.restore();
    }
  }
  return { paint, beforeStep: motion.beforeStep };
}


// ui/arena.js
// 控制开战、绘制、暂停、重放和战斗结束后的界面流程。
/** 检查待办事项并初始化战斗和重放快照。参数：无。返回：无。 */
function beginFight() {
  if (remindSummons()) return;
  if (g.pending === "event") return visit("event");
  // 召唤和整备期间可以临时超员，开战前检查整张备战名单，保留撤销和本轮奖励。
  if (bench(g).length > BENCH_LIMIT) {
    if (mode !== "camp") visit("camp");
    return note(`超出备战上限，最多保留 ${BENCH_LIMIT} 名伙伴`);
  }
  g.undo = null;
  g.pending = null;
  g.lucky = false;
  g.phase = "battle";
  g.testFail = false;
  g.retreat = null;
  g.battle = battle(g);
  g.replay = copy(g.battle);
  replaying = false;
  pause = false;
  memorize();
  paint();
}
// 片段进度只存在于播放器里，退出后仍是原来的结算战报和战斗速度。
let activeClip = null;
function replayMoment(event, index, scroll) {
  replay({ event, index, scroll, speed: 1, stop: event.t + 32 });
}
function replay(clip = null) {
  if (!g.replay) return;
  activeClip = clip;
  replaying = true;
  pause = false;
  b = copy(g.replay);
  if (clip) {
    // 快进时只跑模拟，不播放声画、不发现图鉴、不结算奖励。
    const start = Math.max(0, clip.event.t - 60);
    while (b.t < start && !b.result) step(b);
  }
  if (g.retreat != null && b.t >= g.retreat) b.result = "fail";
  paint("battle");
}
/** 结束回放或结算战斗。只有首次胜利才播放本场预选的欢呼。 */
function endFight(cheers) {
  if (mode !== "battle") return;
  cancelAnimationFrame(raf);
  pause = false;
  if (replaying) {
    const clip = activeClip;
    activeClip = null;
    replaying = false;
    b = g.battle;
    paint();
    if (clip) reviewPanel(0, false, clip.scroll, clip.index);
    return;
  }
  for (let u of b.units) if (u.enemy) found("monsters", g.map + "/" + u.code);
  let celebrate = false;
  if (b.result === "win") {
    if (win(g, b.units)) {
      celebrate = true;
      if (g.stage === 30) {
        // 首通无尽时直接重置过进度，重新通关后再按原流程解锁下一境。
        const deferred = db.deferredUnlock === g.map + 1;
        g.firstClear = deferred || !(db.records[g.map] >= 30);
        if (deferred) delete db.deferredUnlock;
      }
      // 单关没有整局结算，首次通关全境时直接记入首通奖励。
      if (g.singleStage && g.firstClear) db.leaves += 4;
      const cleared = Math.min(g.stage, 30);
      db.progress[g.map] = Math.max(stageProgress(g.map), cleared);
      db.records[g.map] = Math.max(db.records[g.map] || 0, cleared);
      db.best = Math.max(db.best, g.stage);
      memorize();
    }
  } else {
    g.phase = "fail";
    return resolveDefeat(true);
  }
  paint(undefined, celebrate);
  if (celebrate) afterArtwork(() => Mixer.celebrate(cheers ?? victoryCheers(g)));
}
/** 战败和读档共用同一判断，重试耗尽时直接建立下一局存档。 */
function resolveDefeat(playSound = false) {
  if (defeatAction() === "end") return settle(false);
  if (playSound) sound("defeat");
  paint();
}
const cameraNames = ["稳定", "动态", "演出"];
const cameraMode = () => reduce() ? 0 : [0, 1, 2].includes(db.cameraMode) ? db.cameraMode : 1;
const battleChoice = (title, value, locked = false) =>
  `<span>${title}</span><span class="battleChoice">${value}${svg(locked ? "lock" : "exchange")}</span>`;
function cameraButton(inBattle) {
  const label = () => cameraNames[cameraMode()];
  const title = () => reduce() ? "减少动态已开启，使用稳定镜头" : "切换战斗镜头，当前为" + label();
  const select = () => {
    db.cameraMode = (cameraMode() + 1) % cameraNames.length;
    save();
    const button = $("#cameraMode");
    button.querySelector(".cameraLabel").textContent = label();
    button.setAttribute("aria-label", title());
  };
  const value = `<span class="cameraLabel">${label()}</span>`;
  const content = inBattle ? svg("aim") + value : battleChoice("战斗镜头", value, reduce());
  return btn(content, reduce() ? null : select, inBattle ? "cameraMode" : "settingRow cameraRow", title(), 'id="cameraMode"');
}
/** 设置页和战斗栏共用倍速，复盘片段只改变自己的播放速度。 */
function speedButton(inBattle) {
  const playback = inBattle && activeClip ? activeClip : db;
  const label = () => playback.speed + (inBattle ? "×" : " 倍");
  const title = () => inBattle ? "切换战斗速度" : "切换战斗速度，当前为" + label();
  const select = () => {
    playback.speed = battleSpeeds[(battleSpeeds.indexOf(playback.speed) + 1) % battleSpeeds.length];
    const button = $("#speed");
    button.querySelector(".speedLabel").textContent = label();
    button.setAttribute("aria-label", title());
    if (playback === db) save();
  };
  const value = `<span class="speedLabel">${label()}</span>`;
  return btn(inBattle ? value : battleChoice("战斗速度", value),
    select, inBattle ? "arc" : "settingRow speedRow", title(), 'id="speed"');
}
const overtimeRule = `加时每满 ${OVERTIME_SECONDS} 秒，双方全体的最终伤害增加 ${OVERTIME_PERCENT}%，可叠加。`;
function battleClockLabel(state, replay) {
  if (hasOvertime(state) && state.t >= state.limit) {
    const seconds = Math.floor((state.t - state.limit) / 20);
    const bonus = overtimePercent(state);
    const label = bonus ? `加时 ${seconds}s · 双方伤害 +${bonus}%`
      : `加时 · ${OVERTIME_SECONDS - seconds}s 后双方伤害 +${OVERTIME_PERCENT}%`;
    return (replay ? "回放 · " : "") + label;
  }
  return (state.formation ? state.formation.name + " · " : "") +
    (replay ? "战斗回放" : "自动战斗") + "　" + Math.max(0, Math.ceil((state.limit - state.t) / 20)) + " s";
}
/** 组装战斗画布和控制栏。参数：无。返回：HTML 字符串。 */
function arena() {
  pause = false;
  const footer = activeClip
    ? `<div class="clipFooter"><div><strong id="count"></strong>
        <span>${esc(describeMoment(g.battle, activeClip.event).title)}</span></div>
        ${btn(svg("back") + "返回复盘", endFight, "clipBack", "返回复盘")}</div>`
    : `<div class="fightBottom">${icon(4, "1.2em")}<strong id="count">${battleClockLabel(b, replaying)}</strong>${icon(4, "1.2em")}</div>`;
  return (
    backArt("map" + g.map) +
    `<div class="battleHead"><h2>${replaying ? "回放" : isBoss(g.stage) ? "首领战" : "第 " + g.stage + " 关"}</h2><div id="waves"></div>${
      cameraButton(true) + speedButton(true) + arc(svg("pause"), pauseArena, "暂停")
    }</div>
 <div class="battleNotices">${b.enemyFormation
    ? `<div class="enemyFormation" role="group" aria-label="敌方阵型"><strong>${b.enemyFormation.name}</strong><span>${formationEffect(b.enemyFormation, true, { brief: true })}</span></div>`
    : ""}<div id="bossBar"></div></div>
 <canvas id="stage" width="900" height="1560" aria-label="实时自动战斗"></canvas>` + footer
  );
}
/** 切换战斗暂停状态。参数：无。返回：无。 */
function pauseArena() {
  if (mode !== "battle" || !b || b.result) return;
  pause = true;
  save();
  const timing = b.t >= b.limit
    ? `当前双方最终伤害 +${overtimePercent(b)}%`
    : `本场战斗满 ${b.limit / 20} 秒后进入加时`;
  modal(
    replaying ? "回放暂停" : "战斗暂停",
    `<p>${locationTitle()} · 第 ${b.wave} 波 · ${momentTime(b.t)}</p>` +
      (hasOvertime(b) ? `<p>${timing}。${overtimeRule}</p>` : "") +
      (b.formation ? `<p>我方阵型 · ${b.formation.name}　${formationEffect(b.formation)}</p>` : "") +
      (b.enemyFormation ? `<p>敌方阵型 · ${b.enemyFormation.name}　${formationEffect(b.enemyFormation, true)}</p>` : "") +
      stack(
        btn("继续", /* 继续战斗。参数：无。返回：无。 */ () => {
          pause = false;
          close();
        }) +
          lite("场上状态", () => modal("场上状态", statusReport(b), pauseArena)) +
          lite("当前战报", currentReport) +
          (replaying
            ? lite("退出回放", endFight)
            : lite("撤退", /* 请求撤退确认。参数：无。返回：无。 */ () =>
                ask(
                  "确认撤退",
                  {
                    leave: "撤退将结束本次单关挑战，不会影响原旅程和通关记录。",
                    free: "撤退后保留队伍和无尽进度，可以重新整备，再战本关。",
                    reward: `撤退视为战败。本局还可重试 ${retriesLeft()} 次，也可以结束旅程。`,
                    end: "重试机会已用完。撤退将结束旅程，重置队伍并赠送一次开局召唤。",
                  }[defeatAction()],
                  "撤退",
                  /* 确认战败。参数：无。返回：无。 */
                  () => {
                    b.result = "fail";
                    g.retreat = b.t;
                    endFight();
                  },
                  pauseArena,
                ),
              )),
      ),
    null,
  );
}
function currentReport() {
  actions.length = keep;
  const team = b.units.filter((u) => !u.enemy);
  modal("当前战报", lite("双方数据", () => reviewPanel(1)) + charts(team, currentReport), pauseArena);
}
// 首领登场时根据名称剩余空间分配画布，随后只在显示血量变化时重绘。
function bossGauge(bar) {
  let current, canvas, lastHP;
  return (boss, hp) => {
    if (current !== boss) {
      current = boss;
      lastHP = null;
      bar.innerHTML = `<span>${esc(boss.name)}</span><canvas height="45" role="meter" aria-label="首领生命" aria-valuemin="0" aria-valuemax="100"></canvas>`;
      canvas = bar.querySelector("canvas");
      const bounds = canvas.getBoundingClientRect();
      canvas.width = Math.round(45 * bounds.width / bounds.height);
    }
    if (hp === lastHP) return;
    lastHP = hp;
    const c = canvas.getContext("2d");
    c.clearRect(0, 0, canvas.width, canvas.height);
    drawHealthGauge(c, canvas.width / 2, canvas.height / 2, canvas.width - 38, hp, true, 0, 0, true);
    canvas.setAttribute("aria-valuenow", Math.round(hp * 100));
  };
}

/** 启动战斗绘制与时间步循环。参数：无。返回：无。 */
function startArena() {
  discoverBattle(b);
  Mixer.preload([
    "warn",
    "dodge",
    "down",
    ...SOUNDS.filter((s) => s.impactPriority != null).map((s) => s.id),
    ...live(b, false).flatMap(/* 展开条目。参数：u。返回：攻击与技能音效列表。 */ (u) => [
      attackCue(u),
      ...skillList(u).map(/* 生成技能音效键。参数：k。返回：音效资源名。 */ (k) => "fx_" + k.id.slice(0, 2)),
    ]),
  ]);
  const calm = reduce();
  const renderer = screenPainter($("#stage"), b, g, calm);
  const updateBoss = bossGauge($("#bossBar"));
  const stop = Math.min(activeClip?.stop ?? Infinity, replaying ? g.retreat ?? Infinity : Infinity);
  // 长战斗分段预演，避免开场时一直等待加时分出胜负。只有撤退和复盘片段会提前停止播放。
  const scout = () => BattleCamera.scout(b, Math.min(stop, b.t + 75 * 20), !!activeClip);
  let plan = scout();
  const opened = performance.now();
  let last = opened, lastSave = b.t, frozen = false, settled = false, cheers;
  let staged = false;
  let reel, timeline, elapsed = 0, tick = b.t, speed, style, cueIndex = 0;

  // 副本只提供取景和时机。正式战斗及重放仍由原来的 step 逐步推进。
  function advanceTick() {
    renderer.beforeStep();
    step(b);
    discoverBattle(b);
    if (replaying && g.retreat != null && b.t >= g.retreat) b.result = "fail";
    if (!replaying && b.t - lastSave >= 35) {
      lastSave = b.t;
      save();
    }
  }
  function playSounds(from, lens) {
    const e = lens.active, due = [];
    let wind = false;
    while (cueIndex < reel.cues.length && reel.cues[cueIndex].at <= tick) {
      const cue = reel.cues[cueIndex++];
      if (cue.id !== "wind") due.push(cue.id);
      else if (e && e.u === cue.e.u && e.t === cue.e.t && e.skill === cue.e.skill) wind = true;
    }
    if (due.length) Mixer.combat(due);
    if (wind && tick < e.at) Mixer.accent(e, true);
    if (e?.real && e.grade >= 3 && from < e.at && e.at <= tick) Mixer.accent(e, false);
  }
  function frame(now) {
    if (mode !== "battle") return;
    const again = () => { raf = requestAnimationFrame(frame); };
    let delta = clamp(now - last, 0, 200);
    last = now;
    if (!reel) {
      const until = performance.now() + 8;
      do {
        const part = plan.next();
        if (part.done) { reel = part.value; break; }
      } while (performance.now() < until);
    }
    if (!timeline) {
      // 预演可能需要多帧，第一帧直接绘制队伍。战旗掠过时不推进模拟和时钟。
      if (!reel || (!calm && now < opened + 600)) {
        if (!staged) {
          const rate = activeClip?.speed ?? db.speed;
          renderer.paint(tick, BattleCamera.frameLens(reel, tick, 0, rate, false), rate);
          staged = true;
        }
        return again();
      }
      delta = 0;
      if (isBoss(g.stage) && !b.t) sound("boss");
    }
    const nextSpeed = activeClip?.speed ?? db.speed, nextStyle = calm ? 0 : cameraMode();
    // 切换时把当前模拟时刻映射到新时间表，不重播音效，也不跳过已排定的动作。
    if (!timeline || nextSpeed !== speed || nextStyle !== style) {
      style = nextStyle;
      speed = nextSpeed;
      timeline = BattleCamera.timeTrack(reel, style, speed > 1);
      elapsed = timeline.toClock(tick);
      frozen = false;
    }
    const hold = pause && !b.result && document.fonts?.status !== "loading";
    if (hold && frozen) return again();
    frozen = hold;
    if (!pause || b.result) {
      elapsed = Math.min(timeline.duration, elapsed + delta * speed);
      const next = timeline.toTick(elapsed);
      while (b.t < Math.floor(next) && !b.result && b.t < stop) advanceTick();
      if (activeClip && b.t >= activeClip.stop && !b.result) return endFight();
      if (b.result && !settled) {
        settled = true;
        if (!replaying && b.result === "win") {
          cheers = victoryCheers(g);
          Mixer.preload(cheers);
        }
        save();
      }
      if (elapsed >= timeline.duration && b.result) return endFight(cheers);
    }
    const from = tick;
    tick = Math.max(tick, timeline.toTick(elapsed));
    const lens = BattleCamera.frameLens(reel, tick, style, speed, !calm && db.shake !== false);
    if (!pause) playSounds(from, lens);
    const drift = clamp((timeline.toClock(tick) - elapsed) / 180, 0, 1);
    renderer.paint(tick, lens, speed, drift);
    if (activeClip) {
      const at = activeClip.event.t;
      $("#count").textContent = momentTime(b.t) + " · " + (b.t < at ? "事件在 " + momentTime(at) : "关键时刻");
    }
    const waves = b.wave + " / " + b.waves.length + " 波";
    if ($("#waves").textContent !== waves) $("#waves").textContent = waves;
    if (!activeClip) {
      const label = battleClockLabel(b, replaying);
      if ($("#count").textContent !== label) $("#count").textContent = label;
    }
    const boss = b.units.find(u => u.boss);
    if (boss) updateBoss(boss, shownHP(b, boss, tick));
    if (!b.result && b.t === reel.finalTick && b.t < stop) {
      plan = scout();
      reel = timeline = null;
      cueIndex = 0;
    }
    again();
  }
  raf = requestAnimationFrame(frame);
}



// ui/story.js
// 故事书与本局战场相互独立。界面、系统分享和长图下载共用一份定稿。
function storyText(book) {
  return [
    "《" + book.title + "》",
    "尾巴冒险团 · " + WORLDS[book.map].name + "　" + book.date,
    book.introduction,
    "终战合照 · " + book.team.map((p) => p.name).join("、"),
    ...book.passages.map((p) => p.text),
    ...book.scenes.map((s) => `第 ${s.stage} 关 · ${momentTime(s.t)}　${s.text}`),
    "击败 " + book.kills + " 名敌人　写于" + INNS[book.lodge],
  ].join("\n\n");
}

function downloadStory(blob, name) {
  const link = document.createElement("a");
  link.download = name;
  link.href = URL.createObjectURL(blob);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

function openStory(book, back = close, arrival = false) {
  actions.length = keep;
  view.inert = true;
  sound("book");
  const text = storyText(book);
  const fileName = "尾巴冒险团-" + book.title.replace(/[\\/:*?"<>|]/g, "-");
  let image;
  const savePage = () => {
    if (image) downloadStory(image, fileName + ".png");
    else downloadStory(new Blob([text], { type: "text/plain;charset=utf-8" }), fileName + ".txt");
  };
  const sharePage = async () => {
    try {
      if (navigator.share) {
        if (image && typeof File === "function") {
          const files = [new File([image], fileName + ".png", { type: "image/png" })];
          if (navigator.canShare?.({ files })) return await navigator.share({ title: book.title, files });
        }
        return await navigator.share({ title: book.title, text });
      }
      if (image && navigator.clipboard?.write && typeof ClipboardItem === "function") {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": image })]);
        return note("已复制故事长图，可以粘贴给朋友");
      }
      await navigator.clipboard.writeText(text);
      note("已复制故事文字，可以粘贴给朋友");
    } catch (error) {
      if (error.name === "AbortError") return;
      note("当前浏览器无法直接分享，已为你下载故事");
      savePage();
    }
  };
  const saveIcon = "M12 3V15M6 10L12 16L18 10M4 16V21H20V16";
  const shareIcon = "M8 11L16 6M8 13L16 18M8 12A3 3 0 1 0 2 12A3 3 0 1 0 8 12M22 5A3 3 0 1 0 16 5A3 3 0 1 0 22 5M22 19A3 3 0 1 0 16 19A3 3 0 1 0 22 19";
  const tool = (path, label, action, cls) => btn(
    `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg><span>${label}</span>`,
    action, cls, "", "disabled",
  );
  const heading = !storage ? "请保存故事长图" : arrival ? "新故事已入册" : "旅程故事书";
  const artwork = storyArtwork(book);
  Transition.panel(`<div class="storyVeil"><section role="dialog" aria-modal="true" aria-label="旅程故事书" class="storyReader">
    <header>${svg("flag")}<h2>${heading}</h2><span>${esc(book.date)}</span></header>
    <div class="storyScroll" tabindex="0" aria-label="上下滑动阅读故事">
      <article>${esc(text)}</article>
      <canvas role="img" aria-label="${esc(text)}" hidden></canvas>
    </div>
    <footer>${tool(saveIcon, "保存长图", savePage, "saveStory")}${tool(shareIcon, "分享", sharePage, "shareStory")}
      ${btn(arrival ? "继续召唤" : "合上故事书", back, "closeStory")}</footer>
  </section></div>`, "", artwork.files);
  // 阅读前绘好长图，PNG 导出留在后台，浏览器不支持导出时仍可保存文字。
  afterArtwork(async () => {
    const reader = $(".storyReader");
    reader.querySelector(".storyScroll").focus?.({ preventScroll: true });
    const canvas = reader.querySelector("canvas");
    try {
      illustrateStory(canvas, book, artwork);
      reader.querySelector("article").hidden = true;
      canvas.hidden = false;
      image = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    } catch {
      // 本地直接打开未打包的 dist 时，浏览器可能限制画布导出。
    }
    if (!reader.isConnected) return;
    if (!image) reader.querySelector(".saveStory span").textContent = "保存文字";
    reader.querySelector(".saveStory").disabled = false;
    reader.querySelector(".shareStory").disabled = false;
  });
}


// ui/storyIllustration.js
// 离线包仅按需加载这本书用到的内嵌原图，避免 file:// 下跨源画布无法导出。
async function offlineStoryPicture(key) {
  const img = new Image();
  img.src = await offlineData("story-art", key);
  await img.decode();
  return img;
}

// 以完整词组排数字，避免行首标点。每篇按实际字宽量高，兼容自定义名字和系统字体。
function storyLines(c, text, width) {
  const lines = [];
  let line = "";
  for (const word of text.match(/[\d,]+(?:\.\d+)?|[a-zA-Z]+|./gu) || []) {
    if (line && c.measureText(line + word).width > width && !/^[，。！？、」]/.test(word)) {
      lines.push(line.trim());
      line = "";
    }
    line += word;
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}

function storyArtwork(book) {
  const { map, passages, scenes, team } = book;
  const artKey = (p) => p.enemy ? enemyPicture(map, p.code) : portrait(p);
  const actors = team.concat(passages.map((p) => p.actor), scenes.flatMap((s) => [s.from, s.to]));
  const keys = new Set(["map" + map, "road" + map, ...actors.map(artKey)]);
  if (map === 1) keys.add("meadow");
  const images = {};
  const files = Array.from(keys, key => typeof offlineMedia === "undefined"
    ? artUrl(key)
    : async () => { images[key] = await offlineStoryPicture(key); });
  return { files, artKey, images, keys };
}

function illustrateStory(canvas, book, artwork) {
  const { map, passages, scenes, team } = book;
  const { images, artKey, keys } = artwork;
  for (const key of keys) images[key] ??= picture(key);
  const c = canvas.getContext("2d");
  const font = (size, brush = false) => size + "px " + (brush ? "TrailInk, " : "") + "TrailKai, KaiTi, serif";
  const ink = "#164f40", rust = "#a34425", brown = "#573723", gold = "#bc8746", paper = "#fff8e4";
  c.font = font(42);
  const intro = storyLines(c, book.introduction, 798);
  const stories = passages.map((p) => storyLines(c, p.text, 614));
  c.font = font(40);
  const moments = scenes.map((s) => storyLines(c, s.text, 584));
  const storyHeight = (lines) => 102 + lines.length * 63;
  const sceneHeight = (lines) => 322 + lines.length * 58;
  const sectionY = 812 + intro.length * 64 + stories.reduce((n, lines) => n + storyHeight(lines), 0);
  const galleryH = Math.max(774, moments.reduce((n, lines) => n + sceneHeight(lines), 0));
  canvas.width = 960;
  canvas.height = sectionY + 106 + galleryH + 224;
  const H = canvas.height;
  c.lineJoin = "round";
  c.textBaseline = "middle";
  c.imageSmoothingQuality = "high";
  function write(text, x, y, size, color, width, align = "center", brush = false, edge = 0) {
    c.font = font(size, brush);
    c.textAlign = align;
    c.fillStyle = color;
    if (edge) {
      c.strokeStyle = paper;
      c.lineWidth = edge;
      c.strokeText(text, x, y, width);
    }
    c.strokeStyle = color;
    c.lineWidth = size * .023;
    c.strokeText(text, x, y, width);
    c.fillText(text, x, y, width);
  }
  function rect(x, y, w, h, r, fill, stroke, line = 3) {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = line; c.stroke(); }
  }
  function oval(x, y, w, h, color) {
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(x, y, w, h, 0, 0, 2 * Math.PI);
    c.fill();
  }
  function spark(x, y, size, color) {
    c.beginPath();
    c.moveTo(x, y - size);
    c.quadraticCurveTo(x, y, x + size * .75, y);
    c.quadraticCurveTo(x, y, x, y + size);
    c.quadraticCurveTo(x, y, x - size * .75, y);
    c.quadraticCurveTo(x, y, x, y - size);
    c.fillStyle = color;
    c.fill();
  }
  function actor(p, x, bottom, maxW, maxH, flip = false) {
    const img = images[artKey(p)];
    const scale = Math.min(maxW / img.width, maxH / img.height);
    const w = img.width * scale, h = img.height * scale;
    oval(x, bottom, w * .41, h * .051, "#60371844");
    c.save();
    c.translate(x, bottom);
    if (flip) c.scale(-1, 1);
    c.shadowColor = "#fff6d5";
    c.shadowBlur = 10;
    c.drawImage(img, -w / 2, -h, w, h);
    c.restore();
  }
  const shade = c.createLinearGradient(0, 0, 960, 0);
  for (const [stop, color] of [[0,"#e6c084"],[.035,"#f8e9c7"],[.13,paper],[.6,"#fffbee"],[.92,paper],[1,"#f3dba7"]])
    shade.addColorStop(stop, color);
  rect(0, 0, 960, H, 0, shade);
  const landscape = images["map" + map];
  c.save();
  c.beginPath();
  c.rect(0, 0, 960, 745);
  c.clip();
  c.drawImage(landscape, 0, 0, 960, 1705);
  const fade = c.createLinearGradient(0, 0, 0, 745);
  for (const [stop,color] of [[0,"#fff5d7bf"],[.3,"#fff8e444"],[.67,"#fff8e400"],[.84,"#fff8e4a1"],[1,paper]])
    fade.addColorStop(stop,color);
  c.fillStyle = fade;
  c.fillRect(0, 0, 960, 745);
  c.restore();
  const blend = c.createLinearGradient(0, 729, 0, 857);
  blend.addColorStop(0, paper);
  blend.addColorStop(1, "#fff8e400");
  c.fillStyle = blend;
  c.fillRect(0, 745, 960, 112);

  // 扉页合照按终战阵容分两排，不混入下一轮召唤。
  const backCount = team.length > 4 ? Math.ceil(team.length / 2) : 0;
  function row(list, y, width, size) {
    const spacing = Math.min(width / list.length, size);
    list.forEach((p, i) => {
      const offset = i - (list.length - 1) / 2;
      actor(p, 480 + spacing * offset, y - 6 * offset ** 2, spacing * 1.19, size, offset > 0);
    });
  }
  if (backCount) row(team.slice(0, backCount), 473, 820, 238);
  row(team.slice(backCount), 638, 796, backCount ? 250 : 346);
  for (const [x,y,r] of [[90,290,30],[159,247,16],[816,288,20],[852,564,24],[126,615,18],[795,633,14]]) {
    spark(x, y, r + 6, "#fffde9");
    spark(x, y, r, "#ffbe37");
  }
  rect(249, 40, 462, 66, 32, ink, "#f4cb77", 4);
  write("尾巴冒险团  ·  旅程故事书", 480, 74, 35, "#ffedbe", 410);
  c.save();
  c.shadowColor = "#57381888";
  c.shadowOffsetY = 5;
  c.shadowBlur = 8;
  // 书名和章节标题用马善政，缺字与正文共用霞鹜文楷。
  write(book.title, 480, 179, 88, "#153e30", 833, "center", true, 18);
  c.restore();
  write(WORLDS[map].name + "   ·   终战合照   ·   " + team.length + " 位伙伴", 480, 711, 38, rust, 797, "center", false, 7);
  let y = 800;
  intro.forEach((line) => { write(line, 72, y, 42, brown, 830, "left"); y += 64; });
  y += 13;
  stories.forEach((lines, i) => {
    const { actor: p, label } = passages[i];
    const center = y + 32 + lines.length * 31;
    oval(149, center, 92, 92, "#deb377");
    oval(149, center, 87, 87, paper);
    oval(149, center, 81, 81, i ? "#f9dfb2" : "#d5e4c5");
    actor(p, 149, center + 81, 192, 190);
    write(label, 274, y + 20, 46, ink, 430, "left", true);
    lines.forEach((line, j) => write(line, 274, y + 89 + j * 63, 42, brown, 638, "left"));
    y += storyHeight(lines);
  });
  for (const x of [68, 647]) rect(x, sectionY + 18, 245, 3, 1, gold);
  for (const x of [329, 631]) spark(x, sectionY + 20, 22, gold);
  write("沿途拾光", 480, sectionY + 22, 57, ink, 252, "center", true);

  // 地图沿用选关坐标。青草驿道的前五站在单独的草地画卷上。
  const top = sectionY + 97, height = galleryH - 12;
  const roadH = map === 1 ? height * .832 : height;
  c.save();
  rect(57, top, 184, height, 86, null, "#b78443", 8);
  c.clip();
  c.drawImage(images["road" + map], 57, top, 184, roadH);
  const points = ROUTES[map].map(([a, b]) => [57 + 184 * a / 440, top + roadH * b / 3504]);
  if (map === 1) {
    c.drawImage(images.meadow, 57, top + roadH, 184, height - roadH);
    points.unshift(...firstMeadow.map(([a, b]) => [57 + 184 * a / 941, top + roadH + (height - roadH) * b / 1672]));
  }
  points.forEach(([x, y], i) => {
    const n = i + 1, marker = n === 1 || isBoss(n);
    const r = marker ? 25 : 8;
    oval(x, y, r + 4, r + 4, paper);
    oval(x, y, r, r, n === 30 ? rust : ink);
    if (marker) write(String(n), x, y, 32, "white", 44);
  });
  c.restore();

  // 用当关路段、当时立绘及时间戳重绘战斗插页，不保留整段回放。
  y = top;
  const single = scenes.length === 1;
  moments.forEach((lines, i) => {
    const s = scenes[i], hit = s.kind === "down", two = s.from.id !== s.to.id;
    const sceneH = single ? 408 : 238, mid = y + sceneH / 2;
    const land = map === 1 && s.stage <= 5 ? images.meadow : images["road" + map];
    const [, pointY] = points[s.stage - 1];
    const sy = land === images.meadow ? (pointY - top - roadH) / (height - roadH) : (pointY - top) / roadH;
    const crop = land.width * sceneH / 610;
    c.save();
    rect(289, y + 12, 610, sceneH, 20, "#f7e29c", gold, 5);
    c.clip();
    c.drawImage(land, 0, clamp(sy * land.height - crop / 2, 0, land.height - crop), land.width, crop, 289, y + 12, 610, sceneH);
    const haze = c.createLinearGradient(0,y,0,y + sceneH + 12);
    haze.addColorStop(0, "#1d372947");
    haze.addColorStop(.52, "#ffefc964");
    haze.addColorStop(1, "#fff5cbf2");
    c.fillStyle = haze;
    c.fillRect(289,y,610,sceneH + 12);
    const bottom = y + sceneH - 6;
    actor(s.from, two ? 446 : 594, bottom, 244, sceneH - 48);
    if (two) actor(s.to, 748, bottom - 8, 243, sceneH - 26, true);
    const sx = two ? 594 : 760;
    if (hit) {
      for (const [dx,dy,sz] of [[0,0,68],[44,-49,24],[-32,60,20]]) {
        spark(sx + dx, mid + dy, sz + 6, "#e18827");
        spark(sx + dx, mid + dy, sz, "#ffffca");
      }
    } else {
      rect(sx - 16, mid - 35, 32, 92, 6, "#19875a", paper, 6);
      rect(sx - 46, mid - 5, 92, 32, 6, "#19875a", paper, 6);
      rect(sx - 12, mid - 29, 24, 77, 3, "#19875a");
    }
    c.restore();
    rect(272, y - 6, 330, 56, 14, s.stage === 30 ? rust : ink, paper, 4);
    write("第 " + s.stage + " 关   ·   " + momentTime(s.t), 437, y + 23, 34, paper, 295);
    lines.forEach((line, j) => write(line, 290, y + sceneH + 62 + j * 58, 40, brown, 624, "left"));
    y += sceneHeight(lines);
  });
  write("全队击败 " + storyAmount(book.kills) + " 名敌人", 412, H - 145, 44, ink, 650);
  write(INNS[book.lodge] + "   ·   " + book.date, 412, H - 79, 36, brown, 670);
  c.save();
  c.translate(799, H - 119);
  c.rotate(-.17);
  rect(-75, -75, 150, 150, 75, null, "#be5a38", 5);
  rect(-66, -66, 132, 132, 66, null, "#be5a38", 2);
  oval(0, -12, 25, 16, "#be5a38");
  for (const x of [-30,-10,10,30]) oval(x, -42 + Math.abs(x) * .42, 7, 10, "#be5a38");
  write("通关", 0, 30, 35, "#be5a38", 98);
  c.restore();
  rect(20, 20, 920, H - 40, 22, null, "#ac733ca6", 3);
}


// ui/reportSources.js
// 双方共用同一份战场结算。先按来源汇总，再展开对应的施予者或对象。
function reportSourceName(source) {
  return source.split("/").map(key => {
    if (/^I\d+$/.test(key)) return "道具·" + (ITEM[+key.slice(1)]?.name || key);
    if (/^T\d+$/.test(key)) return "天赋·" + (TAL[+key.slice(1)]?.name || key);
    if (SK[key]?.name) return SK[key].name;
    if (key === "oath") return "守誓光环反击";
    return statusSigns[key]?.[0] || key;
  }).join(" · ");
}

function reportSum(rows, key) {
  return rows.reduce((sum, r) => sum + (r[key] || 0), 0);
}

function sourceFacts(row, kind) {
  const facts = [];
  const add = (label, value) => { if (value) facts.push(label + " " + value); };
  if (kind === "damage") {
    for (const key of ["physical","magic","dot","status"]) add(damageNames[key], row[key]);
    add("命中", row.hits);
    add("暴击", row.crits);
    add("被闪避", row.misses);
    add("其中踏雪阵", row.snow);
    add("击败", row.kills);
    for (const [key, delta] of Object.entries(row.damageMods || {}))
      if (delta) facts.push(reportSourceName(key) + " " + (delta > 0 && key !== "基础伤害" ? "+" : "") + delta);
  } else if (kind === "taken") {
    add("闪避", row.misses);
    add("其中踏雪阵", row.snow);
    add("扣血", row.loss);
    add("盾挡", row.absorbed);
    add("倒下", row.kills);
  } else if (kind === "healed") {
    add("结算次数", row.heals);
    facts.push("基础 " + (row.base || 0));
    for (const [key, delta] of Object.entries(row.mods || {}))
      if (delta) facts.push(reportSourceName(key) + " " + (delta > 0 ? "+" : "") + delta);
    facts.push("应治 " + (row.adjusted || 0), "实疗 " + (row.healed || 0), "溢出 " + (row.overflow || 0));
  } else if (kind === "blocked") {
    add("施盾次数", row.shields);
    add("未生效次数", row.denied);
    add("同名弱盾未生效", row.discarded);
    add("施加盾值", row.granted);
    add("枯萎削减", row.weakened);
    add("超出盾值上限", row.capped);
    add("覆盖旧盾", row.replaced);
    add("转入盾值", row.transferred);
    facts.push("实际抵挡 " + (row.blocked || 0));
  } else if (kind === "saved") {
    add("免死次数", row.saves);
    add("免死回填", row.rescued);
    add("复活次数", row.revives);
    add("复活回填", row.revived);
  } else if (kind === "paid") add("献血消耗", row.paid);
  else if (kind === "shared") add("分担伤害", row.shared);
  return facts.join("　");
}

function sourceSection(state, u, title, rows, kind, incoming = false) {
  const groups = new Map();
  const amount = r => kind === "saved" ? (r.rescued || 0) + (r.revived || 0) : r[kind] || 0;
  const related = {damage:"misses", taken:"misses", healed:"heals", blocked:"shields", saved:"saves"};
  let total = 0;
  for (const r of rows) {
    if (!amount(r) && !r[related[kind]] && !(kind === "damage" && r.kills) &&
        !(kind === "blocked" && (r.transferred || r.denied))) continue;
    if (!groups.has(r.source)) groups.set(r.source, {source:r.source, value:0, entries:[]});
    const group = groups.get(r.source);
    group.entries.push(r);
    group.value += amount(r);
    total += amount(r);
  }
  if (!groups.size) return "";
  const body = [...groups.values()].sort((a,c) => c.value - a.value).map(group => {
    const lines = group.entries.sort((a,c) => amount(c) - amount(a)).map(r => {
      const z = fetchU(state, incoming ? r.from : r.to);
      const who = !z ? "未知单位" : z.id === u.id ? "自身" : z.enemy ? enemyIdentity(z) : z.name + " · " + role(z);
      return `<div class="sourceLine"><span>${esc(who)}</span><b>${amount(r)}</b>
        <small>${esc(sourceFacts(r,kind))}</small></div>`;
    }).join("");
    return `<details class="sourceGroup"><summary><span>${esc(reportSourceName(group.source))}</span>
      <strong>${group.value}</strong></summary>${lines}</details>`;
  }).join("");
  return `<details class="sourceSection"><summary><span>${title}</span><strong>${total}</strong></summary>${body}</details>`;
}

function reportSources(state, u) {
  if (!state?.sources) return "<small>旧战报未记录逐项来源。</small>";
  const all = Object.values(state.sources);
  const out = all.filter(r => r.from === u.id), received = all.filter(r => r.to === u.id);
  const castList = Object.entries(u.casts || {});
  const casts = castList.length ? `<details class="sourceSection"><summary><span>主动施法</span>
    <strong>${castList.reduce((sum, [,n]) => sum+n,0)} 次</strong></summary>` +
    castList.map(([id,n]) => `<div class="sourceLine"><span>${esc(reportSourceName(id))}</span><b>${n} 次</b></div>`).join("") +
    "</details>" : "";
  const blocks = [
    sourceSection(state,u,"输出来源",out,"damage"),
    sourceSection(state,u,"承伤来源",received,"taken",true),
    sourceSection(state,u,"治疗来源",out,"healed"),
    sourceSection(state,u,"护盾抵挡来源",out,"blocked"),
    sourceSection(state,u,"收到治疗",received,"healed",true),
    sourceSection(state,u,"受到护盾保护",received,"blocked",true),
    sourceSection(state,u,"免死与复活回填",received,"saved",true),
    sourceSection(state,u,"献血消耗",out,"paid"),
    sourceSection(state,u,"替队友分担",out,"shared"),
    casts,
  ].join("");
  if (!blocks) return "<small>本场尚无已结算的来源。</small>";
  return `<section class="reportSources"><h3>数值来源</h3>
    <small>点开分类，再点来源查看对象与数值。收到的治疗和护盾仅供核对，不重复计入贡献。</small>
    ${blocks}</section>`;
}


// ui/summary.js
// 展示战报和成长结果，衔接下一关或结算整段旅程。
const reportInks = [
  "#197364",
  "#e88b2b",
  "#905398",
  "#bd5143",
  "#3778b3",
  "#a3a62f",
  "#af6854",
  "#bf549a",
  "#548449",
];
const supportTotal = (u) => (u.healing || 0) + (u.shielding || 0);

/** 结算、暂停和复盘共用单位明细，敌人按出场顺序区分同名个体。 */
function battleDetails(u, back = close) {
  const p = !u.enemy && unit(g, u.id);
  const level = u.enemy ? (u.boss ? "首领" : u.elite ? "精英" : "敌方") + " · " + momentTime(u.spawn || 0) + "入场" :
    "Lv." + u.lv + (u.lv === p.lv ? "" : " → Lv." + p.lv);
  const title = u.enemy ? esc(enemyIdentity(u)) : sn(p) + " · " + fighterLabel(u);
  const d = u.damageByType;
  const state = mode === "battle" ? b : g.battle;
  const entries = state?.sources && Object.values(state.sources).filter(r => r.from === u.id);
  const row = (label, value, total = false) =>
    `<div${total ? ' class="statTotal"' : ""}><dt>${label}</dt><dd>${value ?? "—"}</dd></div>`;
  modal(
    "战斗明细",
    `<div class="pair">${fighterArt(u, "15cqw")}<div>${title}<small>${level}　击败 ${u.kills || 0}</small></div></div>` +
      '<dl class="battleStats">' +
      row("造成伤害", u.dmg, true) +
      row("物理伤害", d?.physical) +
      row("魔法伤害", d?.magic) +
      row("持续伤害", d?.dot) +
      row("异常伤害", d?.status) +
      row("承受伤害", u.received || 0, true) +
      (u.absorbed == null ? "" : row("生命损失", u.received - u.absorbed) + row("自身护盾抵挡", u.absorbed)) +
      row("治疗与护盾", supportTotal(u), true) +
      row("有效治疗", u.healing || 0) +
      row("有效护盾", u.shielding) +
      (entries ? row("溢出治疗", reportSum(entries, "overflow")) +
        row("免死回填", reportSum(entries, "rescued")) +
        row("复活回填", reportSum(entries, "revived")) : "") +
      "</dl>" +
      (d ? reportSources(state, u) : "") +
      (d
        ? "<small>中毒、灼烧和蚀心计入持续伤害。守誓反击、镜匣、焰种等状态触发的伤害，以及易伤、" + itemLabel(106) + "和" + itemLabel(133) + "带来的额外伤害，计入异常伤害。承伤包含自身护盾抵挡量，有效护盾按实际抵挡量计给施盾者。溢出和免死、复活回填不计入治疗与护盾合计。</small>"
        : "<small>旧战报未记录伤害分类和有效护盾，合计仅含有效治疗。</small>"),
    back,
  );
}

/** 各图按贡献降序排列，伙伴颜色始终对应原队伍位置。 */
function charts(team, back = close) {
  return [
    ["造成伤害", (u) => u.dmg],
    ["承受伤害", (u) => u.received],
    ["有效治疗与护盾", supportTotal],
  ]
    .map(([name, value]) => {
      const rows = team
        .map((p, i) => ({ p, color: reportInks[i], amount: Math.round(value(p) || 0) }))
        .sort((a, b) => b.amount - a.amount);
      const sum = rows.reduce((total, r) => total + r.amount, 0);
      let remaining = sum ? 100 : 0;
      for (const r of rows) {
        r.ratio = sum ? (100 * r.amount) / sum : 0;
        r.percent = Math.floor(r.ratio);
        remaining -= r.percent;
      }
      // 按小数余量补齐整数百分比，不改变显示顺序。
      const remainder = (r) => r.ratio - r.percent;
      const order = [...rows].sort((a, b) => remainder(b) - remainder(a));
      for (const r of order.slice(0, remaining)) r.percent++;
      const bar = rows
        .map((r) => `<i style="background:${r.color};width:${r.ratio}%"></i>`)
        .join("");
      const keys = rows
        .map(({ p, color, percent, amount }) =>
          btn(
            hero(p, "6.6cqw") + `<span style="border-top:3px solid ${color}">${percent}%</span>`,
            () => battleDetails(p, back),
            "keyItem",
            `${p.name} ${name} ${amount}，查看战斗明细`,
          ),
        )
        .join("");
      return `<section class="chart"><div><b>${name}</b><span>${sum}</span></div><div class="bar">${bar}</div><div class="keyRow">${keys}</div></section>`;
    })
    .join("");
}
function bossItemRow(choices) {
  const icons = choices.map(id => itemIcon(id, "8.5cqw", false)).join("");
  const label = g.last.bossAll ? "待领取 ×" + choices.length
    : choices.length === 3 ? "道具三选一" : "待领取";
  return btn(
    `<strong>大首领赠礼</strong>${icons}<span>${label}</span>` + svg("back"),
    showBossItem, "bossItem", "大首领赠礼 · " + label,
  );
}

// 全领资格随战报保存，整批确认前不修改行囊。
function showBossItem(selected) {
  const choices = pendingBossItems(g);
  if (!choices) return;
  const last = g.last, all = last.bossAll, full = g.items.length >= BAG_LIMIT;
  const back = all ? () => paint() : () => showBossItem(selected);
  function confirm() {
    if (g?.last !== last || last.bossAll !== all || mode !== "win") return;
    const gifts = all ? choices : [selected];
    chooseItems(gifts, (discard, targets) => {
      if (g?.last !== last || mode !== "win" || !resolveBossGifts(g, gifts, discard, targets)) return;
      const kept = gifts.filter(id => !discard.includes(id));
      if (kept.length) {
        memorize();
        sound("reward");
      }
      finishLevel();
      if (all && kept.length && mode === "inn") afterArtwork(() => note(`已收下 ${kept.length} 件首领赠礼`));
    }, back);
  }
  view.inert = true;
  actions.length = keep;
  if (all) return confirm();

  const cards = choices.map(id => {
    const { q, name, desc } = ITEM[id];
    return btn(
      `<span class="giftArt">${itemIcon(id, "100%", false)}<b>${IQ[q]}</b></span>` +
        `<span class="giftText"><strong>${name}</strong>${desc}</span>` +
        `<span class="giftCheck">${svg("check")}</span>`,
      () => showBossItem(id), "giftCard " + rarityFrame(q), "选择" + name,
      `aria-pressed="${id === selected}" aria-description="${IQ[q]}，${esc(desc)}"`,
    );
  }).join("");
  const offer = eligible("bossGift");
  const swaps = g.items.length + choices.length - BAG_LIMIT;
  const prompt = choices.length === 3 ? "免费三选一" : "收下这件赠礼";
  const action = full ? "下一步" : itemSpeciesCount(selected) ? "选择动物" : "确认领取";
  Transition.panel(`<div class="veil"><section class="bossGifts" role="dialog" aria-modal="true" aria-label="大首领赠礼">
    <header><h2 class="scoreHeading">大首领赠礼</h2>${positioned("返回", close, "返回战报", 22, 93, 33, 10, "scoreAction")}</header>
    <div class="giftList"><h3>${prompt}</h3><div class="giftCards">${cards}</div>
      <div class="giftFooter">
        <div><div class="giftBag">${icon(10, "1.45em")} 行囊 ${g.items.length} / ${BAG_LIMIT}${full && !offer ? " · 已满" : ""}</div>
          ${offer && swaps > 0 ? `<small>全领需丢弃 ${swaps} 件</small>` : ""}</div>
        ${offer ? itemAdButton("bossGift", "giftAll", back) : ""}
      </div>
    </div>
    ${positioned(action, selected ? confirm : null, action, 67, 93, 54, 10, "scoreAction")}
  </section></div>`);
  if (selected) afterArtwork(() => layer.querySelector('[aria-pressed="true"]').focus?.());
}

/** 组装战报页面。参数：无。返回：HTML 字符串。 */
function summary() {
  let ok = g.phase === "win",
    a = g.battle,
    team = a.units.filter(/* 筛选友方单位。参数：u。返回：是否匹配。 */ (u) => !u.enemy);
  let members = team
    .map(/* 生成成长记录。参数：u。返回：HTML字符串。 */ (u) => {
      let v = unit(g, u.id),
        lv = ok && !g.singleStage ? g.last.levels[u.id] : v.lv;
      return btn(
        `<strong>${lv === v.lv ? "Lv." + lv : lv + "→" + v.lv}</strong>${hero(v, "11cqw")}`,
        () => battleDetails(u),
        "lvUp",
        v.name + " 等级 " + lv + " 到 " + v.lv + "，查看战斗明细",
      );
    })
    .join("");
  const gift = ok && !g.singleStage && isBoss(g.clear);
  const choices = gift && pendingBossItems(g);
  const action = !ok && defeatAction();
  let claim, end;
  if (g.singleStage) {
    claim = "返回选关";
    end = leaveChallenge;
  } else if (ok) {
    claim = choices ? "领取首领赠礼"
      : g.stage === 30 && a.result === "win" ? "回旅店看故事" : gift ? "获得特殊召唤" : "获得召唤机会x3";
    end = finishLevel;
  } else if (action === "report") {
    claim = "返回结算";
    end = () => {
      g = db.g;
      b = null;
      paint();
    };
  } else {
    claim = action === "free" ? "重新整备" : "结束旅程";
    end = action === "free" ? retryBattle : declineRetry;
  }
  const retryInfo = action === "free"
    ? "<small>无尽模式 · 保留队伍，可在本关继续挑战</small>"
    : eligible("retry") ? rewardBtn("retry", `重新整备 · ${retriesLeft()} 次`) +
        `<small>结束旅程将重置队伍，赠送开局召唤<br>从「${WORLDS[restartMap(g)].name}」第 1 关重新出发</small>` : "";
  const result = !ok
    ? g.retreat != null ? "已撤退" : battleTimedOut(a) ? "时间到了" : "暂时失利"
    : !g.singleStage
      ? gold("+" + g.last.gold) + "　经验 +" + g.last.xp + (gift ? "　特殊召唤 ×1" : "")
      : g.stage < 30 ? "第 " + (g.stage + 1) + " 关已开放"
      : g.firstClear ? "全境首通 · 纪念叶 +4" : "本境已通关";
  return (
    backArt("score") +
    air() +
    (ok
      ? '<h2 class="scoreHeading">战斗胜利</h2>'
      : `<h2 class="loss">${result}</h2>`) +
    `<div class="ledger"><div class="meta">${locationTitle()}　${momentTime(a.t)}</div>
 ${ok ? `<div class="winnings">${result}</div>` : ""}${choices ? bossItemRow(choices) : ""}${reviewEntry(a)}
 <div class="levelRow ${team.length > 6 ? (team.length === 9 ? "many nine" : "many") : ""}">${members}</div>${charts(team)}${retryInfo}</div>` +
    positioned("回放", replay, "回放", 22, 93, 33, 10, "scoreAction") +
    positioned(
      gift ? '<span class="prism">' + claim + "</span>" : claim,
      end,
      claim,
      67,
      93,
      54,
      10,
      ok ? "scoreAction claimSummons" : "scoreAction",
    )
  );
}
/** 结算胜利并保留全部召唤次数，等玩家在柜台摇铃。参数：无。返回：无。 */
function finishLevel() {
  if (g.phase !== "win") return;
  if (pendingBossItems(g)) return showBossItem();
  for (const p of field(g))
    queueGrowth(p, tier({ ...p, lv: g.last.levels[p.id] }));
  if (g.clear === 30 && !g.singleStage) {
    g.atSummit = true;
    if (g.battle?.result === "win") {
      // 旧版存档可能刚好停在第 30 关战报。先取终战快照，再清空战场和抽取新伙伴。
      recordChapter(g, g.battle.units);
      g.story = makeStory(g);
      g.story.date = new Date().toLocaleDateString("zh-CN");
      g.readStory = true;
      delete g.chronicle;
      archiveJourney();
    }
  }
  toNext(g);
  g.retreat = null;
  if (g.readStory) return readAtInn();
  continueSummons();
}
function readAtInn() {
  visit("home");
  openStory(g.story, () => {
    if (!g.readStory) return;
    delete g.readStory;
    continueSummons();
  }, true);
}
function continueSummons() {
  visit("inn");
  // 领奖和摇铃按钮位置重叠，防止快速连点领奖时误触首抽。
  gateClick = performance.now() + 200;
}
/** 处理召唤后的成长与旅程分支。参数：无。返回：无。 */
function afterSummons() {
  if (!g || nextRoll(g)) return;
  if (g.growth?.length) return showGrowth(afterSummons);
  const enterEndless = g.atSummit && finalEndless();
  if (enterEndless) g.atSummit = false;
  if (g.farewell && !finalEndless()) return settle(true);
  visit("camp");
  if (enterEndless) note("已进入无尽模式 · 第 31 关");
  if (g.atSummit) {
    const next = WORLDS[g.map + 1];
    const destination = g.firstClear ? `解锁「${next.name}」` : `回到「${next.name}」`;
    return modal(
      "抵达终点",
      `<p>「${world(g).name}」已通关！</p>` +
        "<p>继续无尽会保留队伍，从第 31 关出发。每名敌人额外获得 2 项永久增益。</p>" +
        `<p>结束旅程后${destination}，重置队伍，从第 1 关重新出发，赠送一次开局召唤。</p>` +
        stack(
          btn("继续无尽", /* 处理峰顶选择。参数：无。返回：无。 */ () => {
            g.atSummit = false;
            save();
            close();
          }) +
            lite("结束旅程", () => settle(true)),
        ),
      null,
    );
  }
}
// 第三十关先入册，即使从无尽直接开启新旅程也不丢书。正式收队时更新同一条足迹。
function archiveJourney(base) {
  g.uid ||= uid();
  const record = {
    date: new Date().toLocaleDateString("zh-CN"),
    uid: g.uid,
    map: g.map,
    lodge: g.lodge,
    rare: g.best.map((x) => x.board),
    clear: g.clear,
    kills: g.kills,
    team: copy(g.team),
    log: g.log.slice(-120),
    story: g.story,
    base,
  };
  db.journal = [record, ...db.journal.filter((r) => r.uid !== g.uid)].slice(0, 30);
}
/** 战败从最远已解锁地图出发，包含首通后本次收队才开放的下一境。 */
function restartMap(run) {
  const map = run.clear >= 30 && WORLDS[run.map + 1] ? run.map + 1 : run.map;
  if (run.phase !== "fail") return map;
  return Math.max(map, lastUnlockedMap());
}
/** 最后一境的无尽存档在确认重置之前不发放结算奖励，也不替换队伍。 */
function settle(ok, { map = restartMap(g), lodge = departureLodge(), back = close } = {}) {
  if (g.ending) return paint("end");
  if (g.singleStage || g.reportOnly || awaitingFirstRoll()) return;
  if (finalEndless()) {
    const run = g;
    return ask(
      "重置无尽旅程",
      `当前已到达「${world(g).name}」第 ${g.stage} 关。确认后将重置队伍和进度，从「${WORLDS[map].name}」第 1 关重新出发，赠送一次开局召唤。本局战绩会保留在纪念册中。`,
      "确认重置",
      () => {
        if (g === run) finishJourney(ok, map, lodge);
      },
      back,
    );
  }
  finishJourney(ok, map, lodge);
}
/** 结算页通过旅程编号读取旧队伍，新旅程从保存时就只带一次开局召唤。 */
function finishJourney(ok, map, lodge) {
  const complete = g.clear >= 30;
  const base = 2 + Math.floor(g.clear / 5) + (g.firstClear ? 4 : 0) + g.leaf;
  if (complete) db.records[g.map] = 30;
  db.leaves += base;
  memorize();
  archiveJourney(base);
  const result = {
    uid: g.uid, base, doubled: false, ok: ok || complete,
    unlocked: complete && g.firstClear && WORLDS[g.map + 1] ? g.map + 1 : null,
  };
  if (g.phase === "fail") {
    result.losses = (g.retries ?? 0) + 1;
    // 用完重试后再战败直接收队。战场只保留到离开结算页，队伍从足迹读取。
    if (!retriesLeft() && g.battle) {
      const { seed, stage, battle, replay, retreat } = g;
      result.report = { seed, stage, battle, replay, retreat };
    }
  }
  startJourney(map, lodge);
  g.ending = result;
  sound(result.losses > retryLimit ? "defeat" : result.ok ? "clear" : "rest");
  visit("end");
}
/** 旧存档的结算页仍把已结束的旅程放在 g 中。 */
function endingRecord() {
  return g.ending.uid ? db.journal.find((r) => r.uid === g.ending.uid) : g;
}
/** 生成旅程结局页。参数：无。返回：HTML 字符串。 */
function ending() {
  const r = g.ending, run = endingRecord();
  const team = field(run);
  const map = r.uid ? g.map : restartMap(run);
  const unlock = r.unlocked ? `已解锁「${WORLDS[r.unlocked].name}」` : "本局足迹已收入纪念册";
  const reset = r.report || r.losses > retryLimit ? "重试机会已用完，队伍已重置" : r.losses ? "已放弃重试，队伍已重置" : "";
  return (
    backArt("map" + run.map) +
    air(run.map) +
    `<article class="page endPage"><h2>${r.ok ? "凯旋归来" : "旅途留念"}</h2><p>${world(run).name} · 走过 ${run.clear} 关</p><div class="parade">${team
      .map((p) => hero(p, team.length > 4 ? "14cqw" : "16cqw"))
      .join("")}</div>
 <p>击败 ${run.kills}　纪念叶 ${leaf(r.base * (r.doubled ? 2 : 1))}</p>
 <p>${unlock}${reset ? `<small>${reset}</small>` : ""}<small>${WORLDS[map].name} · 第 1 关 · 开局召唤 ×1</small></p>
 ${stack(
   (!r.doubled ? rewardBtn("double", "双倍纪念叶") : "") +
     (r.report ? lite("查看最后一战", () => {
       g = { ...run, ...r.report, phase: "fail", reportOnly: true };
       paint();
     }) : "") +
     (run.story ? lite("翻开故事书", () => openStory(run.story)) : "") +
     lite("本局足迹", () => historyView(run)) +
     btn("返回旅店", () => {
       if (g.ending !== r) return;
       if (!r.uid) startJourney(map, run.lodge);
       delete g.ending;
       visit("home");
     }),
 )}</article>`
  );
}


// ui/review.js
// 复盘读取结算时的战斗单位，避免用升级后的职业或后来移动过的站位推断当时的情况。
const momentTime = (t) => (t / 20).toFixed(t % 2 ? 2 : 1) + " 秒";
const fighterLabel = (u) => u.enemy ? u.name : SPEC[u.s] + role(u);
const fighterArt = (u, size) => u.enemy ? mob(u.code, size, g.map, u.variant) : hero(u, size);
const damageNames = { physical: "物理伤害", magic: "魔法伤害", dot: "持续伤害", status: "异常伤害" };

// 结算只展示关键节点。普通小怪保留首次和最后一次击倒，伙伴倒地、精英、首领与救场完整保留。
function reviewMoments(state) {
  const all = state.moments || [];
  const kills = all.filter((e) => e.kind === "down" && fetchU(state, e.target)?.enemy);
  const events = all.filter((e) => {
    if (e.kind === "overtime") return true;
    const v = fetchU(state, e.target);
    return v && (e.kind !== "down" || !v.enemy || v.boss || v.elite || e === kills[0] || e === kills.at(-1));
  });
  const last = { t: state.t, wave: state.wave };
  if (g.retreat != null) events.push({ ...last, kind: "retreat" });
  else if (battleTimedOut(state) && state.result !== "win") events.push({ ...last, kind: "timeout" });
  else if (!events.length) events.push({ ...last, kind: "end" });
  return events;
}

function describeMoment(state, e) {
  const v = fetchU(state, e.target), u = fetchU(state, e.source);
  if (e.kind === "overtime") return { tag: "加时", title: "战斗进入加时", detail: overtimeRule };
  if (e.kind === "timeout") {
    const left = state.units.filter((z) => z.enemy && alive(z));
    const total = left.reduce((sum, z) => sum + z.hp, 0);
    return { tag: "超时", title: "战斗时间耗尽",
      detail: `场上还有 ${left.length} 名敌人，共剩 ${total} 点生命。`,
      tip: left.length > 1 ? "试试用范围技能清理小怪，为最后一波留出时间。" : "试试增加单体输出，优先提升主攻伙伴的技能等级。" };
  }
  if (e.kind === "retreat") return { tag: "撤退", title: "队伍主动撤退", detail: "可以在双方数据中查看撤退前的表现。" };
  if (!v) return { tag: "结束", title: "战斗结束", detail: "这份战报没有记录更早的关键事件。" };
  const who = fighterLabel(v), from = fighterLabel(u);
  if (e.kind === "heal") return {
    tag: v.enemy ? "敌方治疗" : "紧急治疗",
    title: u === v ? `${who} 回复了 ${e.amount} 点生命` : `${from} 为${who}回复 ${e.amount} 点生命`,
    detail: `${who} 的生命从 ${e.hp} 回升至 ${e.hp + e.amount}，上限 ${v.max}。`,
    tip: v.enemy && u !== v ? `试试让突进伙伴靠近${from}所在的一侧，打乱治疗节奏。` : "",
  };
  if (e.kind === "save" || e.kind === "revive") {
    const back = e.kind === "revive";
    return { tag: back ? "复活" : "免死", title: back ? who + " 重新归队" : `${e.reason} 救下了${who}`,
      detail: `此时生命为 ${e.hp} / ${v.max}。` };
  }
  const damage = (e.crit ? "暴击" : "") + (damageNames[e.type] || "伤害");
  const before = `命中前剩余 ${e.hp} 点生命` + (e.shield ? `和 ${e.shield} 点护盾` : "") + "。";
  if (v.enemy) return {
    tag: v.boss ? "首领倒下" : v.elite ? "击败精英" : "击败敌人",
    title: `${from} 击败了${who}`,
    detail: `${who}受到${damage}，${before}`,
  };
  const fall = { tag: "伙伴倒下", title: `${who}被敌方${from}击倒`, detail: damage + "，" + before };
  const defender = fetchU(state, e.guardId);
  if (e.shared) {
    fall.title = who + " 在分担伤害时倒下";
    fall.detail = `伤害来自${from}。${before}`;
    fall.tip = "试试为分担伤害的伙伴增加生命或护盾，留意它与被保护者的距离。";
  } else if (defender) {
    const dist = e.distance.toFixed(1);
    const value = +dist > e.radius ? `相距 ${dist} 格，超出` : "的距离略超出";
    fall.detail = `${fighterLabel(defender)}与${from}${value}战吼的 ${e.radius} 格嘲讽范围。`;
    fall.tip = `试试把${role(defender)}放在${role(v)}附近，靠近敌人切入的一侧。`;
  } else if (e.type === "dot") {
    fall.tip = "试试让治疗伙伴靠近持续掉血的队友，及时补回生命。";
  } else if (e.focus > 1) {
    fall.detail = `有 ${e.focus} 名敌人同时锁定${who}。${before}`;
    fall.tip = front(v) ? "试试让另一名前排分守侧翼，分散敌人的火力。" : "试试让前排挡在这名伙伴和敌人之间，避免被集火。";
  } else if (v.dist >= 3) {
    fall.tip = u.dist < 3 ? "试试把这名远程伙伴向队伍内侧移动，让前排守住侧翼。" : "试试将远程伙伴分开站位，并让治疗或护盾技能覆盖后排。";
  } else {
    fall.tip = e.type === "magic" ? "试试给这名伙伴补充魔抗，或让提供护盾的伙伴靠近。" :
      e.type === "physical" ? "试试提升这名伙伴的护甲，或让另一名前排分担压力。" : "试试让治疗伙伴靠近交战位置，缩短支援距离。";
  }
  return fall;
}

function reviewEntry(state) {
  const events = reviewMoments(state);
  const lead = g.phase === "win" || g.retreat != null || battleTimedOut(state) ? events.at(-1) :
    events.find((e) => e.kind === "down" && !fetchU(state, e.target).enemy) || events[0];
  const info = describeMoment(state, lead);
  const headline = `<span>${momentTime(lead.t)}</span> ${esc(info.title)}`;
  const preview = g.replay && !["end", "retreat"].includes(lead.kind)
    ? btn(headline + "<i>▶</i>", () => replayMoment(lead, events.indexOf(lead)), "reviewJump", "回放 " + momentTime(lead.t) + " " + info.title)
    : "";
  return `<section class="reviewEntry">
    <div>${btn(svg("flag") + "冒险复盘", () => reviewPanel(), "openReview", "冒险复盘")}
      ${btn(svg("sword") + "双方数据", () => reviewPanel(1), "openStats", "双方数据")}</div>
    ${preview}${info.tip && g.phase !== "win" ? `<p>${lead.guardId != null ? esc(info.detail) : ""}${esc(info.tip)}</p>` : ""}
  </section>`;
}

function momentList(state, selected) {
  const hint = g.replay ? "点击事件，从事发前 3 秒开始回放" : "本场未保存开场快照，仍可查看事件详情";
  const cards = reviewMoments(state).map((e, i) => {
    const info = describeMoment(state, e), target = fetchU(state, e.target);
    const pic = target ? fighterArt(target, "11cqw") : svg("flag");
    const identity = target ? (target.enemy ? enemyIdentity(target) : target.name) : "";
    const play = g.replay ? () => replayMoment(e, i, $(".reviewSheet .sheetbody").scrollTop) : null;
    const body = `<span class="momentMeta">${momentTime(e.t)} · 第 ${e.wave} 波 <b>${info.tag}</b>${play ? "<i>▶ 回放</i>" : ""}</span>
      <span class="momentTitle">${pic}<strong>${esc(info.title)}<small>${esc(identity)}</small></strong></span>
      <span class="momentFact">${esc(info.detail)}</span>
      ${info.tip ? `<span class="momentTip"><b>建议</b>${esc(info.tip)}</span>` : ""}`;
    const cls = "momentRow" + (e.kind === "down" && !target.enemy ? " lost" : "") + (i === selected ? " selected" : "");
    return play ? btn(body, play, cls, "回放 " + momentTime(e.t) + " " + info.title, `data-tick="${e.t}"`) :
      `<div class="${cls}">${body}</div>`;
  });
  return `<div class="reviewHint">${hint}</div>` + cards.join("");
}

// 同一指标的两边共用刻度，成员条以当前阵营总量为分母。零值保留，旧战报缺失的护盾单独注明。
const reviewMetrics = [
  ["输出", "sword", (u) => u.dmg || 0],
  ["承伤", "shield", (u) => u.received || 0],
  ["治疗与护盾", "heart", supportTotal],
];
function comparison(state, tab, enemy) {
  const sides = [false, true].map((side) => state.units.filter((u) => u.enemy === side));
  const total = (team, get) => team.reduce((sum, u) => sum + get(u), 0);
  const meter = (amount, scale) => `<span class="reviewTrack"><i style="width:${scale ? amount * 100 / scale : 0}%"></i></span>`;
  const pairs = reviewMetrics.map(([name, icon, get], i) => {
    const sums = sides.map((team) => total(team, get));
    const peak = Math.max(...sums);
    const bars = sums.map((n, j) => `<span class="sideBar ${j ? "foes" : ""}"><b>${j ? "敌" : "我"}</b>${meter(n, peak)}<strong>${n}</strong></span>`).join("");
    return btn(`<span class="metricName">${svg(icon)}${name}</span><span>${bars}</span>`,
      () => reviewPanel(i + 1, enemy), "metricPair", name, `aria-pressed="${i + 1 === tab}"`);
  }).join("");
  const [name, , get] = reviewMetrics[tab - 1], team = sides[+enemy], sum = total(team, get);
  const sideButtons = ["我方", "敌方"].map((side, i) => btn(side + " · " + sides[i].length,
    () => reviewPanel(tab, !!i), "rankSide", side, `aria-pressed="${!!i === enemy}"`)).join("");
  const list = team.slice().sort((a, b) => get(b) - get(a)).map((u) => {
    const value = get(u), pct = sum ? (100 * value / sum).toFixed(1) : "0";
    const label = u.enemy ? enemyIdentity(u) : u.name + " · " + role(u);
    const parts = tab === 3 ? `<small>治疗 ${u.healing || 0}　护盾 ${u.shielding ?? "—"}</small>` : "";
    return btn(fighterArt(u, "10cqw") +
      `<span class="rankLabel"><b>${esc(label)}</b>${meter(value, sum)}${parts}</span>
      <span class="rankValue">${value}<small>${pct}%</small></span><i>›</i>`,
      () => {
        const top = $(".reviewSheet .sheetbody").scrollTop;
        battleDetails(u, () => reviewPanel(tab, enemy, top));
      }, "rankFighter", `${label} ${name} ${value}，查看战斗明细`);
  }).join("");
  const old = sides.some((side) => side.some((u) => u.shielding == null));
  const note = old ? "旧战报中缺失的护盾未计入合计。" : [
    "", "输出按命中结算，分担和破盾会影响实际承伤。",
    "承伤包含实际损失的生命和护盾抵挡的伤害。",
    "治疗按实际回复量计算，护盾只计实际抵挡量。",
  ][tab];
  const split = tab === 3 ? sides.map((side, i) => {
    const ids = new Set(side.map(u => u.id));
    const rows = state.sources && Object.values(state.sources).filter(r => ids.has(r.from));
    const extra = rows ? `<div>溢出 ${reportSum(rows,"overflow")}　免死回填 ${reportSum(rows,"rescued")}　复活回填 ${reportSum(rows,"revived")}</div>` : "";
    return `<div>${i ? "敌方" : "我方"}　治疗 ${total(side, (u) => u.healing || 0)}　护盾 ${side.some((u) => u.shielding == null) ? "—" : total(side, (u) => u.shielding)}</div>` + extra;
  }).join("") : "";
  return `<div class="reviewHint">选择条形图查看排名，点击成员查看数值来源</div>${pairs}
    <div class="reviewHint">${split}${note}</div>
    <div class="rankHeading"><strong>${name}排名</strong>${sideButtons}</div>
    <div class="rankList ${enemy ? "foes" : ""}">${list}</div>`;
}

function enemyIdentity(u) {
  return u.name + " · " + (u.reinforcement ? "援军" : u.wave ? "第" + u.wave + "波" : "敌方") + " #" + (u.id - 1000);
}

// tab 0 显示事件，其余编号与三项指标的顺序一致。战斗暂停时只开放实时统计。
function reviewPanel(tab = 0, enemy = false, scroll, selected = -1) {
  actions.length = keep;
  const during = mode === "battle", state = during ? b : g.battle;
  const tabs = during ? "" : '<div class="reviewTabs">' + ["关键事件", "双方数据"].map((name, i) =>
    btn(name, () => reviewPanel(i), "reviewTab", name, `aria-pressed="${!!tab === !!i}"`)).join("") + "</div>";
  modal(during ? "双方数据" : "冒险复盘",
    tabs + (tab ? comparison(state, tab, enemy) : momentList(state, selected)),
    during ? currentReport : close, "reviewSheet");
  afterArtwork(() => positionReview(scroll, selected));
}
function positionReview(scroll, selected) {
  const sheet = $(".reviewSheet .sheetbody");
  sheet.scrollTop = scroll ?? 0;
  if (scroll == null && selected > 0)
    sheet.querySelector(".momentRow.selected")?.scrollIntoView?.({ block: "center" });
}


// ui/loading.js
// 启动只等待封面。其余图片由当前画面决定，下一步最可能用到的排在预取队首。
const loadingUI = window.gameBoot;
const connection = window.navigator?.connection;
const liteLoading = connection?.saveData || ["slow-2g", "2g"].includes(connection?.effectiveType);
const campBackgrounds = ["assets/camp.webp", "assets/camp-road.webp"];
const bellArt = actor => ["husky/back", ...BellStage.artKeys(actor)];
const nextSummonArt = (run = g) => [
  ...bellArt(nextBellMotion.actor),
  ...SummonScenes.upcoming(run && nextRoll(run)),
  ...seq(8).map(s => "p" + s),
];
const boardArt = r => [SummonScenes.wall(r), ...new Set(r.board.map(s => "p" + s))];

// 不创建战场，不推进存档中的随机数。回放和读档以实际战场为准。
function encounterArt(run) {
  const fight = run.phase === "battle" && run.battle;
  if (fight) return battleArt(fight);
  return waveArt(run.map, battleWaves(run), encounter(run).seed);
}

function openingAssets(data, lite = false) {
  const essential = [artUrl("title"), artUrl("leaves"), "assets/wide.webp"];
  if (lite) return { essential, warm: [] };
  const run = data.g;
  const next = [innArtKey(departureLodge(run, data), data.night)];
  const files = ["assets/inn-ui.webp"];
  if (run) {
    const chief = bossCode(run);
    if (chief) next.push("poster", enemyPicture(run.map, chief));
    if (run.pending === "shop") next.push("merchant");
    if (run.retired.length) next.push(portrait(run.retired.at(-1)));
    files.push("assets/icons.webp");
    if (run.phase === "battle" && run.battle) next.unshift(...battleArt(run.battle));
    if (["win", "fail"].includes(run.phase)) next.unshift("score", ...run.team.map(portrait));
    if (run.phase === "roll" && run.board) next.unshift(...boardArt(run.board));
  }
  return { essential, warm: [...new Set([...next.map(artUrl), ...files])] };
}

// 最多两条低优先级请求。切页替换待取队列，前台加载期间不再派发新预取。
let pendingArt = new Set();
let warming = 0;
let loading = null;
function pumpArtwork() {
  while (!loading && warming < 2 && pendingArt.size) {
    const url = pendingArt.values().next().value;
    pendingArt.delete(url);
    if (Artwork.has(url)) continue;
    warming++;
    Artwork.load(url, true).catch(() => {}).finally(() => {
      warming--;
      pumpArtwork();
    });
  }
}
function warmArtwork(keys, files = []) {
  if (liteLoading) return;
  pendingArt = new Set([...keys.map(artUrl), ...files, ...pendingArt]);
  pumpArtwork();
}
function warmNextScene() {
  if (liteLoading) return;
  pendingArt.clear();
  if (mode === "cover") warmArtwork([], openingAssets(db).warm);
  if (mode === "home") {
    const map = g?.map || 1;
    const road = ["road" + map, ...(map === 1 ? ["meadow"] : []), "paper", "shield", "flag", "p0", "g5",
      ...[1, 2, 3].map(n => enemyPicture(map, "B" + n))];
    const next = g && nextRoll(g) ? nextSummonArt() : [];
    if (g?.pending === "shop") next.push("story/merchant");
    if (g?.pending === "event") next.push("story/event", ...(map === 1 ? [] : ["story/tale" + map]));
    if (g?.team.length) next.push(...g.team.map(portrait));
    warmArtwork(next, [...(g?.team.length ? campBackgrounds : []), ...road.map(artUrl),
      "assets/brush.webp", "assets/icons.webp", ...albumArt.map(artUrl), artUrl("story/settings")]);
  }
  if (mode === "map") {
    const count = WORLDS.length - 1;
    const adjacent = [postcardMap % count + 1, (postcardMap + count - 2) % count + 1];
    warmArtwork(adjacent.flatMap(m => m === 1 ? ["p0", "p2", "p4"] : ["story/tale" + m]));
  }
  if (mode === "path" || mode === "inn" || (mode === "roll" && nextRoll(g)) || mode === "win")
    warmArtwork([], ["assets/bellDice.svg", ...nextSummonArt().map(artUrl)]);
  if (mode === "roll" && !nextRoll(g))
    warmArtwork([...g.team.map(portrait), ...encounterArt(g)], [
      ...campBackgrounds, "assets/icons.webp", "assets/boss.webp", "assets/brush.webp", "assets/inn-ui.webp",
    ]);
  if (mode === "camp")
    warmArtwork(["map" + g.map, ...encounterArt(g), ...effectSheets, "story/profile"]);
  if (mode === "battle") warmArtwork(["score"]);
}

// 同一次操作可能同时切换整页并打开弹层。合并资源后按调用顺序挂载，重试只重新加载缺图。
function afterArtwork(fn) {
  if (loading) loading.mount.push(fn);
  else fn(false);
}
function cancelArtwork() {
  if (!loading) return;
  loading = null;
  loadingUI.hide();
}
function whenArtwork(files, mount) {
  if (!loadingUI) return mount(false);
  const needed = [...new Set(files)].filter(file => typeof file === "function" || !Artwork.ready(file));
  if (!loading && !needed.length) return mount(false);
  if (!loading) {
    const batch = loading = { files: new Set(), done: 0, mount: [] };
    loadingUI.show(reduce());
    // 等同步的页面、弹层和绑定函数登记完再统计总数。
    queueMicrotask(() => loadBatch(batch));
  }
  for (const file of needed) loading.files.add(file);
  loading.mount.push(mount);
}
async function loadBatch(batch) {
  if (loading !== batch) return;
  const report = () => loadingUI.progress(
    Math.floor(100 * batch.done / (batch.done + batch.files.size)), "正在集结伙伴");
  report();
  while (batch.files.size) {
    const results = await Promise.allSettled([...batch.files].map(async file => {
      // 离线故事书用内嵌脚本提供原图，其它场景共用图片缓存。
      if (typeof file === "function") await file();
      else await Artwork.load(file);
      if (loading !== batch) return;
      batch.files.delete(file);
      batch.done++;
      report();
    }));
    if (loading !== batch) return;
    const failed = results.find(result => result.status === "rejected");
    if (failed) {
      console.warn("场景素材加载失败", failed.reason);
      loadingUI.retry(() => loadBatch(batch));
      return;
    }
  }
  loading = null;
  loadingUI.hide();
  for (const mount of batch.mount) mount(true);
  pumpArtwork();
}

// 在惰性模板内匹配真实标签和 CSS（含伪元素），不提前触发浏览器下载，也不重复执行渲染逻辑。
function markupArtwork(root) {
  const files = new Set();
  for (const node of root.querySelectorAll("img[src], image[href], [style*='url(']")) {
    const src = node.getAttribute("src") || node.getAttribute("href");
    if (src && !src.startsWith("#")) files.add(src);
    for (const match of (node.getAttribute("style") || "").matchAll(/url\(\s*["']?((?:art|assets)\/[^)"'\s]+)/g))
      files.add(match[1]);
  }
  for (const [url, selector] of Object.entries(styleArtwork))
    if (!Artwork.ready(url) && root.querySelector(selector)) files.add(url);
  return files;
}
function presentMarkup(html, mount, page = "", extras = []) {
  // 保留直接嵌入脚本、不带网页加载界面的入口。
  if (!loadingUI) return mount(host => { host.innerHTML = html; }, false);
  const template = document.createElement("template");
  const target = page ? 'id="view" class="' + page + '"' : 'id="layer"';
  template.innerHTML = '<div id="game"><div ' + target + '>' + html + '</div></div>';
  const root = template.content;
  const files = markupArtwork(root);
  for (const file of extras) files.add(file);
  if (page === "battle") for (const key of battleArt(b)) files.add(artUrl(key));
  if (page === "inn") for (const key of bellArt(nextBellMotion.actor)) files.add(artUrl(key));
  const content = root.firstElementChild.firstElementChild;
  whenArtwork(files, waited => mount(host => host.replaceChildren(...content.childNodes), waited));
}

// 字体超时后使用系统候补字体。图片失败交由加载画面的重试按钮处理。
async function optionalLoad(task) {
  let timer;
  try {
    await Promise.race([task, new Promise(resolve => { timer = setTimeout(resolve, 12000); })]);
  } catch {
    // 浏览器仍可使用系统字体。
  } finally {
    clearTimeout(timer);
  }
}

async function startGame(progress) {
  const { essential } = openingAssets(db, true);
  $("#loading").classList.toggle("still", !!reduce());
  const tasks = [
    ...essential.map(url => Artwork.load(url)),
    optionalLoad(document.fonts?.load("20px TrailKai")),
    optionalLoad(document.fonts?.load("48px TrailInk", "开始冒险")),
    optionalLoad(document.fonts?.load("44px Bangers", "-12")),
  ];
  let done = 0;
  progress(20, "出发去冒险");
  await Promise.all(tasks.map(task => task.then(() => {
    progress(20 + Math.floor(79 * ++done / tasks.length), "出发去冒险");
  })));
  leaves = picture("leaves");
  paint("cover");
}


// ui/input.js
// 绑定点击、拖放和键盘事件，处理页面隐藏时的暂停存档并启动封面。
/** 预览与松手共用落点判断。移动指针时只读队伍，不生成合成或撤销快照。 */
function campDrop(p, x, y) {
  const target = document.elementFromPoint(x, y)?.closest("button, .region");
  if (!target) return;
  if (target.dataset.pal) {
    const other = unit(g, target.dataset.pal);
    if (!p.on) return { target, hint: "松手预览合成 · 保留" + role(other), apply: () => fusion(other, p) };
    const hint = !other.on && (p.s === 7) !== (other.s === 7)
      ? "卡皮巴拉使用独立位置" : "松手与" + role(other) + "交换位置";
    return { target, hint, apply: () => swap(p, other) };
  }
  if (target.id !== "grass" && target.id !== "blanket") return;
  const on = target.id === "grass";
  // 单人备战时无需重排，拖回原区不应覆盖上一次可撤销的操作。
  if (!on && !p.on && bench(g).length === 1) return;
  if (on && !p.on && !capable(g, p))
    return { target, hint: "上阵已满 · 松手选择替换伙伴", apply: () => toggle(p) };
  if (!on && p.on && !canLose(g, p)) {
    const hint = "至少保留一名常规伙伴上阵";
    return { target, hint, apply: () => note(hint) };
  }
  const hint = on === p.on ? "松手调整站位" : on ? "松手让伙伴上阵" : "松手移到备战席";
  return {
    target, hint,
    apply() {
      const r = target.getBoundingClientRect();
      sound("place");
      mutate(() => place(p, on, (x - r.left) / r.width, (y - r.top) / r.height));
    },
  };
}

game.addEventListener("pointerdown", /* 记录按下状态。参数：e。返回：无。 */ (e) => {
  if (!e.isPrimary || layer.innerHTML || e.button > 0) return;
  let el = e.target.closest("[data-pal],#bell");
  if (!el || anim) return;
  touch = {
    id: e.pointerId,
    x: e.clientX,
    y: e.clientY,
    el,
    w: el.getBoundingClientRect().width,
    bell: el.id === "bell",
    pid: +el.dataset.pal,
  };
  el.setPointerCapture(e.pointerId);
});
game.addEventListener("pointermove", /* 跟踪指针移动。参数：e。返回：无。 */ (e) => {
  let t = touch;
  if (!t || e.pointerId !== t.id) return;
  let x = e.clientX - t.x,
    y = e.clientY - t.y;
  if (!t.moved && Math.hypot(x, y) > 6) {
    t.moved = true;
    if (!t.bell) {
      sound("pickup");
      t.el.classList.add("drag");
      t.help = $(".campHelp");
      t.tip = t.help.textContent;
    }
  }
  if (!t.moved) return;
  if (t.bell) {
    BellStage.drag(clamp(2 * x / t.w, -1, 1));
    return;
  }
  const drop = campDrop(unit(g, t.pid), e.clientX, e.clientY);
  if (t.target !== drop?.target || !t.hint) {
    t.target?.classList.remove("dropTarget");
    t.target = drop?.target;
    t.target?.classList.add("dropTarget");
    t.hint = drop?.hint || "松手取消移动";
    t.help.textContent = t.hint;
  }
  t.el.style.translate = x + "px " + y + "px";
});
/** 完成本次指针交互。参数：e（指针事件）。返回：无。 */
function finishTouch(e) {
  let t = touch;
  if (!t || t.id !== e.pointerId) return;
  touch = null;
  let drop;
  if (t.help) {
    if (e.type !== "pointercancel")
      drop = campDrop(unit(g, t.pid), e.clientX, e.clientY);
    t.target?.classList.remove("dropTarget");
    t.help.textContent = t.tip;
    t.el.classList.remove("drag");
    t.el.style.translate = "";
  }
  if (t.bell && t.moved) BellStage.drag(0);
  if (e.type === "pointercancel") {
    sound("cancel");
    return;
  }
  if (!t.moved) return;
  gateClick = performance.now() + 240;
  let x = Math.abs(e.clientX - t.x),
    y = Math.abs(e.clientY - t.y);
  if (t.bell) {
    if (x >= t.w * 0.35 && x > y) ring();
    return;
  }
  drop?.apply();
}
let gateClick = 0;
game.addEventListener("pointerup", finishTouch);
game.addEventListener("pointercancel", finishTouch);
game.addEventListener("click", /* 分派点击动作。参数：e。返回：无。 */ (e) => {
  if (e.detail && performance.now() < gateClick) return;
  let el = e.target.closest("button");
  if (layer.innerHTML && !layer.contains(e.target)) return;
  if (anim && !e.target.closest(".skip")) return;
  if (el?.dataset.do != null) {
    if (el.disabled) return;
    let fn = actions[+el.dataset.do];
    if (fn) withClickSound(el, fn);
    return;
  }
  if (e.target.closest("input:not([type=range])")) sound("leaf");
  if (layer.innerHTML || mode !== "camp") return;
  if (el?.dataset.pal) {
    let p = unit(g, el.dataset.pal);
    if (p) withClickSound(el, () => detail(p));
  }
});
document.addEventListener("visibilitychange", /* 隐藏时暂停存档。参数：无。返回：无。 */ () => {
  if (document.hidden) {
    Transition.stop();
    if (mode === "battle" && !pause) afterArtwork(pauseArena);
    save();
  }
});
window.addEventListener("pagehide", save);
document.addEventListener("keydown", /* 处理退出键。参数：e。返回：无。 */ (e) => {
  // 原生小窗自行处理退出键，不同时退回伙伴页。
  if (!game.inert && e.key === "Escape" && !layer.querySelector("dialog[open]")) {
    if (layer.innerHTML) layer.querySelector("header button")?.click();
    else if (mode === "map") paint("path");
    else if (mode === "battle") pauseArena();
    else if (mode === "camp") paint();
  }
});

// 网页入口等待样式、脚本及首批资源就绪。单独运行脚本时保留原有入口。
if (window.gameBoot) window.gameBoot.start = startGame;
else paint("cover");

})();
