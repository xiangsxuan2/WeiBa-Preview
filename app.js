// 启动游戏界面，处理输入、存档、页面切换和声画表现。由 tools/build.py 自动生成，请勿直接修改。
'use strict';
(()=>{

// ui/base.js
// 初始化界面状态，读写本地存档，提供弹窗、提示和图鉴记录工具。
const $ = (q) => document.querySelector(q),
  game = $("#game"),
  view = $("#view"),
  layer = $("#layer"),
  key = "tail.stage3.v1";
let db = {
    lodge: 0,
    records: {},
    found: { jobs: [], monsters: [], talents: [], items: [] },
    volume: true,
    fast: false,
    speed: 1,
    leaves: 0,
    journal: [],
    dex: {},
    best: 0,
    g: null,
    until: 0,
  },
  storage = true;
try {
  const raw = localStorage.getItem(key);
  if (raw) Object.assign(db, JSON.parse(raw));
  else {
    const prior = JSON.parse(localStorage.getItem("tail.a1.5") || "null");
    if (prior) {
      for (let k of ["volume", "speed", "fast", "leaves", "dex", "journal"])
        if (k in prior) db[k] = prior[k];
      db.records[1] = Math.min(5, prior.best || 0);
    }
  }
} catch {
  storage = false;
}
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
  selected = null,
  alarm,
  anim = 0,
  gate = 0,
  ctx,
  clock = 0,
  runId = 0,
  optGuide = false,
  draftSeed = "",
  actions = [],
  keep = 0,
  bagPick = null;
const esc = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const cache = {};
let lab = false,
  replaying = false,
  trialMap = 1,
  trialStage = 1;
function save() {
  if (!lab) db.g = g;
  try {
    localStorage.setItem(key, JSON.stringify(db));
  } catch {
    if (storage) note("此浏览器无法存档，请保持页面开启");
    storage = false;
  }
}
function note(msg) {
  if (/不足|无法|请输入|不能|至少|已满/.test(msg)) sound("error");
  let o = $("#toast");
  o.textContent = msg;
  o.className = "on";
  clearTimeout(alarm);
  alarm = setTimeout(() => (o.className = ""), 2250);
}
function draw(k, i, h = "1em", other = "") {
  let a = ATLAS[k][i],
    [x, y, X, Y] = a.bounds,
    w = X - x,
    H = Y - y;
  let clip = a.frame
    .map(([a, b]) => `${(100 * a) / 1536}% ${(100 * b) / 1024}%`)
    .join(",");
  return `<span aria-hidden="true" class="art ${other}" style="height:${h};aspect-ratio:${w}/${H}"><i style="width:${153600 / w}%;height:${102400 / H}%;left:${(-x * 100) / w}%;top:${(-y * 100) / H}%;background-image:url(assets/${k}.webp);clip-path:polygon(${clip})"></i></span>`;
}
const icon = (n, h) => draw(n > 7 ? "boss" : "icons", n > 7 ? n - 3 : n, h),
  hero = (p, h) => art(portrait(p), h, esc(p.name || SPEC[p.s]), "avatar"),
  gold = (n) => `${icon(0, "1.22em")} ${n}`,
  leaf = (n) => `${icon(4, "1.3em")} ${n}`;
const sn = (p) => `<b class="q${p.q}">${esc(p.name)}</b>`;
function cb(fn) {
  return actions.push(fn) - 1;
}
const btn = (html, fn, cls = "paint", label = "", ext = "") =>
  `<button class="${cls}" ${label ? 'aria-label="' + esc(label) + '"' : ""} ${fn ? 'data-do="' + cb(fn) + '"' : "disabled"} ${ext}>${html}</button>`;
const lite = (h, f, l) => btn(h, f, "light", l),
  arc = (h, f, l) => btn(h, f, "arc", l),
  line = (...x) => '<div class="row">' + x.join("") + "</div>",
  stack = (x) => '<div class="stack">' + x + "</div>";
const inputSvg = {
  back: "M10 4L2 12L10 20 M3 12H22",
  exchange: "M3 8H21L16 3 M21 16H3L8 21",
  close: "M6 6L18 18 M18 6L6 18",
  undo: "M10 4L3 10L10 16 M4 10H14A6 6 0 0 1 14 22",
  menu: "M4 6H20M4 12H17M4 18H20",
  home: "M3 11L12 3L21 11M5 10V21H10V14H14V21H19V10",
  pause: "M8 5V19 M16 5V19",
  pen: "M5 14L16 3L21 8L10 19L3 21Z M13 6L18 11",
  check: "M3 12L9 19L21 5",
  sound: "M3 9H7L13 4V20L7 15H3ZM17 9Q20 12 17 15M20 6Q25 12 20 18",
};
function svg(id) {
  return `<svg class="svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="${id === "pause" ? 4 : 2.6}" aria-hidden="true"><path d="${inputSvg[id]}"/></svg>`;
}
function close() {
  if (layer.innerHTML) sound("close");
  layer.innerHTML = "";
  view.inert = false;
  actions.length = keep;
}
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
  layer.innerHTML = `<div class="veil"><section role="dialog" aria-modal="true" aria-label="${esc(title)}" class="sheet ${cls}"><header><h2>${title}</h2>${back ? arc(svg("back"), back, "返回上一级") : ""}</header><div class="sheetbody">${content}</div></section></div>`;
}
const ask = (t, desc, action, fn, back = close) =>
  modal(
    t,
    `<div class="desc">${desc}</div>` +
      line(lite("取消", back), btn(action, fn)),
    back,
  );
function topGold() {
  return `<span class="coin">${gold(g.gold)}</span>`;
}
function found(group, id) {
  if (!lab && !db.found[group].includes(id)) db.found[group].push(id);
}
function discover(p) {
  if (lab) return;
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
  skillList(p).forEach((k) => {
    if (!a.skills.includes(k.id)) a.skills.push(k.id);
  });
  db.dex[p.s] = a;
}
function memorize() {
  if (g && !lab) {
    g.team.forEach(discover);
    g.items.forEach((id) => found("items", id));
  }
}


// ui/fx.js
// 在画布上按动画进度合成竖屏转场特效。
// Shared, deterministic 9:16 compositor for the review movie and the review booklet.
const TailFX = (() => {
  const W = 540,
    H = 960,
    PI = Math.PI,
    TAU = PI * 2,
    { sin, cos, abs, min, max, pow, sqrt } = Math;
  const cl = (u) => min(1, max(0, u)),
    ease = (u) => ((u = cl(u)), u * u * (3 - 2 * u)),
    out = (u) => 1 - (1 - cl(u)) ** 3;
  function rnd(j) {
    const z = sin(j * 436.875 + 7.4) * 4523.452;
    return z - Math.floor(z);
  }
  function grad(g, colors) {
    colors.forEach(([p, c]) => g.addColorStop(p, c));
    return g;
  }
  function draw(c, old, next, f, t, leaves, reduce = false) {
    t = cl(t);
    c.save();
    c.scale(c.canvas.width / W, c.canvas.height / H);
    const p = ease(t),
      a = sin(t * PI),
      dir = f.back ? -1 : 1,
      mode = reduce ? "quiet" : f.type;
    function full(im, alpha = 1, x = 0, y = 0) {
      c.globalAlpha = cl(alpha);
      c.drawImage(im, x, y, W, H);
      c.globalAlpha = 1;
    }
    function fill(col, x = 0, y = 0, w = W, h = H) {
      c.fillStyle = col;
      c.fillRect(x, y, w, h);
    }
    function alpha(v, fn) {
      c.save();
      c.globalAlpha = cl(v);
      fn();
      c.restore();
    }
    function slice(fn, paint) {
      c.save();
      c.beginPath();
      fn();
      c.clip();
      paint();
      c.restore();
    }
    function line(x, y, u, v, col, l = 2) {
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(u, v);
      c.lineWidth = l;
      c.strokeStyle = col;
      c.stroke();
    }
    function glow(x, y, r, col = "#fff7b5", v = 0.6) {
      if (r <= 0 || v <= 0) return;
      const g = grad(c.createRadialGradient(x, y, 0, x, y, r), [
        [0, col],
        [0.25, col + "b5"],
        [1, col + "00"],
      ]);
      alpha(v, () => fill(g, x - r, y - r, 2 * r, 2 * r));
    }
    function sparkle(x, y, r, v = 1, col = "#fffacc") {
      if (v < 0.01 || r < 0.6) return;
      glow(x, y, r * 2.4, "#ffce58", 0.38 * v);
      alpha(v, () => {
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
    function ring(x, y, r, l, col, v) {
      if (r <= 1 || v <= 0) return;
      alpha(v, () => {
        c.strokeStyle = col;
        c.lineWidth = l;
        c.beginPath();
        c.arc(x, y, r, 0, TAU);
        c.stroke();
      });
    }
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
    if (t <= 0) {
      full(old);
      c.restore();
      return;
    }
    if (t >= 1) {
      full(next);
      c.restore();
      return;
    }
    switch (mode) {
      case "leaves":
      case "meadow": {
        let sm = mode === "meadow",
          u = cl(t * 1.34 - 0.16),
          n = sm ? 17 : 38;
        const X = (q, y) =>
          -306 + 1140 * q + 95 * sin(q * PI + y * 0.005) + y * 0.11;
        const wind = (v) => (dir === 1 ? X(t, v) : W - X(t, v));
        full(old);
        slice(
          () => {
            c.moveTo(dir === 1 ? -1 : W + 1, -2);
            for (let z = -2; z < H + 28; z += 14) c.lineTo(wind(z), z);
            c.lineTo(dir === 1 ? -1 : W + 1, H + 2);
            c.closePath();
          },
          () => full(next),
        );
        for (let z = -10; z < H + 60; z += 42) {
          glow(wind(z), z, 96, "#fffad3", a * 0.72);
          glow(wind(z), z, 140, "#ffe289", a * 0.23);
        }
        for (let j = 0; j < n; j++) {
          let key = j + 7,
            y = ((j + 0.5) * (H + 90)) / n - 40,
            q = cl(t * 1.28 - rnd(key) * 0.28),
            dx = X(q, y),
            sz = 37 + pow(rnd(key * 1.711), 1.6) * (sm ? 94 : 144),
            x = dir < 0 ? W - dx : dx;
          y += sin(q * 6.4 + j) * 25 + (1 - q) * 105 - 52;
          if (sz > 120) glow(x, y, sz * 0.61, "#fffbd9", 0.36 * a);
          deco(
            x,
            y,
            j % 11 === 6 ? 3 : j % 5 === 0 ? 1 : (j % 2) * 2,
            dir * (4 * q + rnd(j) * 6),
            sz * (0.69 + 0.31 * sin(q * PI)),
            cl(sin(q * PI) * 1.6) * (0.69 + sz / 800),
          );
        }
        floaters(sm ? 10 : 26);
        break;
      }
      case "page": {
        full(next);
        const q = f.back ? 1 - p : p,
          d = sin(PI * q),
          edge = W * (1 - q),
          th = 132 * d;
        const xx = (y) =>
          edge - (y / H - 0.5) * d * 112 - sin((y / H) * PI) * d * 24;
        const page = f.back ? next : old;
        if (f.back) full(old);
        function curve(offset = 0) {
          c.moveTo(xx(0) + offset, -1);
          c.bezierCurveTo(
            edge + 9 * d + offset,
            H * 0.35,
            edge - 53 * d + offset,
            H * 0.7,
            xx(H) + offset,
            H + 1,
          );
        }
        slice(
          () => {
            curve();
            c.lineTo(-1, H + 1);
            c.lineTo(-1, -1);
            c.closePath();
          },
          () => full(page),
        );
        c.save();
        c.translate(edge + 56 * d, 0);
        c.transform(1, 0, (-112 * d) / H, 1, 0, 0);
        let edgeShadow = grad(
          c.createLinearGradient(-th * 0.95, 0, th * 0.59, 0),
          [
            [0, "#74402100"],
            [0.46, "#68321027"],
            [0.63, "#421a008e"],
            [1, "#44260e00"],
          ],
        );
        alpha(cl(d * 3), () => fill(edgeShadow, -th - 0.5, 0, th * 1.72, H));
        const paper = grad(c.createLinearGradient(-th * 1.43, 0, 0, 0), [
          [0, "#bd7a3e"],
          [0.22, "#e6b56d"],
          [0.46, "#fff0cc"],
          [0.73, "#fff9e4"],
          [0.89, "#fff3c4"],
          [1, "#d49751"],
        ]);
        c.beginPath();
        c.moveTo(-th * 0.41, -1);
        c.quadraticCurveTo(-th * 0.79, H * 0.5, -th * 1.48, H + 1);
        c.lineTo(0, H + 1);
        c.quadraticCurveTo(-d * 48, H * 0.55, 0, -1);
        c.fillStyle = paper;
        c.fill();
        if (d > 0.075) {
          c.lineWidth = 1.7;
          c.strokeStyle = "#91582e6e";
          c.stroke();
          alpha(0.23 * d, () => {
            line(-th * 0.25, 0, -th * 0.84, H, "#a3773d", 1.4);
            paw(-th * 0.51, H * 0.515, 0.93 * d, -0.28, "#c49a5d");
          });
        }
        c.restore();
        break;
      }
      case "chime":
      case "sun": {
        let x = W * 0.5,
          y = mode === "sun" ? H * 0.42 : H * 0.466;
        const u = ease((t - 0.105) * 1.28),
          r = 660 * u;
        full(old);
        glow(x, y, 150 + a * 140, "#fffac9", 0.64 * a);
        slice(
          () => c.arc(x, y, r, 0, TAU),
          () => full(next),
        );
        for (let j = 3; j >= 0; j--)
          ring(
            x,
            y,
            r,
            j * [0, 12, 14, 23][j] + 3,
            ["#fffcea", "#ffd86e", "#ffc335", "#ffe87d"][j],
            a * [1, 0.52, 0.27, 0.17][j],
          );
        ring(x, y, r * 0.84, 2.2, "#fff7c4", 0.86 * a);
        for (let j = 0; j < 25; j++) {
          let tau = (j * TAU) / 25 + 0.36 * t,
            rr = r * (0.86 + 0.23 * rnd(j));
          sparkle(
            x + cos(tau) * rr,
            y + sin(tau) * rr,
            (4 + 9 * rnd(j + 72)) * a,
            a,
          );
        }
        if (mode === "sun") floaters(25);
        break;
      }
      case "shutters":
      case "peek": {
        full(old);
        full(next, ease((t - 0.43) / 0.57));
        const ys = [127, 365, 604],
          bottoms = [333, 574, 823],
          xs = [91, 270, 450];
        for (let j = 0; j < 9; j++) {
          let i = j % 3,
            k = Math.floor(j / 3),
            x = xs[i],
            y = ys[k],
            h = bottoms[k] - y,
            w = 161;
          let q = cl(1.86 * t - (k * 0.32 + i * 0.095));
          if (q <= 0) continue;
          let m = ease(q);
          c.save();
          c.beginPath();
          c.moveTo(x - w * 0.5, y + h);
          c.lineTo(x - w * 0.5, y + 87);
          c.bezierCurveTo(
            x - w * 0.5,
            y - 21,
            x + w * 0.5,
            y - 21,
            x + w * 0.5,
            y + 87,
          );
          c.lineTo(x + w * 0.5, y + h);
          c.closePath();
          c.clip();
          if (mode === "shutters") {
            let wi = w * 0.51 * m;
            slice(
              () => {
                c.rect(x - wi, y, wi * 2, h);
              },
              () => {
                full(next);
                glow(x, y + h * 0.32, 129, "#ffefad", sin(q * PI) * 0.54);
              },
            );
            for (let d of [-1, 1]) {
              let g = grad(
                c.createLinearGradient(x + d * wi, 0, x + d * (wi + 22), 0),
                [
                  [0, "#431400a4"],
                  [1, "#47230000"],
                ],
              );
              alpha(sin(PI * q), () => fill(g, x + d * wi, y, d * 22, h));
            }
          } else {
            const off = (1 - out(q)) * 73 - sin(Math.PI * q) * 5;
            full(next, ease(3 * q), 0, off);
            glow(x, bottoms[k] - 4, 83, "#ffea8c", sin(PI * q) * 0.52);
          }
          c.restore();
        }
        if (mode === "peek") {
          glow(cl(t * 2.7 - 1.71) * W, 574, 74, "#fff2aa", cl((t - 0.6) * 3));
          floaters(12, "#fff7b4", 512, 92, 0.85);
        }
        break;
      }
      case "portal": {
        let half = 298 * ease((t - 0.085) / 0.83),
          cx = 270,
          dl = cx - half,
          dr = cx + half;
        full(next);
        for (let s of [-1, 1]) {
          let xx = s < 0 ? dl : dr;
          slice(
            () => c.rect(xx, 0, s * W, H),
            () => full(old, 1, s * half, 0),
          );
          let g = grad(
            c.createLinearGradient(xx - s * 38, 0, xx + s * 124, 0),
            [
              [0, "#ffda5800"],
              [0.22, "#fffde3"],
              [0.3, "#ffed99"],
              [0.59, "#ffc15577"],
              [1, "#ffbb2900"],
            ],
          );
          alpha(Math.min(1, 1.6 * a), () =>
            fill(g, xx - s * 38, 0, s * 162, H),
          );
          for (let j = 0; j < 15; j++)
            sparkle(
              xx + s * (rnd(j) * 92 - 47),
              rnd(j * 3 + 1) * H - 66 * t,
              3 + rnd(41 + j) * 8,
              a,
            );
        }
        glow(270, 393, 462, "#fff7be", 0.55 * sin(PI * out(t)));
        floaters(21);
        break;
      }
      case "result": {
        full(old);
        full(next, ease((t - 0.62) / 0.38));
        const dy = 188 * (1 - out(t)) - sin(PI * t) * 14;
        slice(
          () => c.rect(0, H * 0.605 + dy, W, H * 0.41),
          () => full(next, ease(t * 2.3), 0, dy),
        );
        glow(W * 0.5, 615 + dy, 244, "#ffe398", 0.49 * a);
        floaters(25, "#fffaa9", 554, 333);
        break;
      }
      case "cut":
      case "banner": {
        const banner = mode === "banner",
          r = banner ? 1 : dir;
        full(old);
        const span = banner ? 174 : 97;
        let edge = -410 + (W + 820) * ease(t),
          slant = r * (banner ? 0.32 : 0.49);
        const at = (y) => edge - (y - H / 2) * slant;
        slice(
          () => {
            c.moveTo(-2, -2);
            c.lineTo(at(0), -2);
            c.lineTo(at(H), H + 2);
            c.lineTo(-2, H + 2);
            c.closePath();
          },
          () => full(next),
        );
        c.save();
        c.transform(1, 0, -slant, 1, at(0), 0);
        let pal = banner
          ? [
              [0, "#822d1500"],
              [0.12, "#a62f19"],
              [0.39, "#c23d24"],
              [0.44, "#df5533"],
              [0.61, "#a93323"],
              [0.91, "#c84a24"],
              [1, "#f7cf6900"],
            ]
          : [
              [0, "#fce3ff00"],
              [0.3, r === 1 ? "#9e52f8ba" : "#ff93218a"],
              [0.48, r === 1 ? "#e7d8ff" : "#fff3ca"],
              [0.515, "#ffffff"],
              [0.677, r === 1 ? "#d89de3b2" : "#ffc970aa"],
              [1, "#fffdf900"],
            ];
        const g = grad(c.createLinearGradient(-span, 0, span, 0), pal);
        fill(g, -span, -1, span * 2, H + 2);
        if (banner) {
          for (let d of [-125, -118, 123, 114])
            line(d, -5, d, H + 5, "#f5ce69", 3.5);
          for (let i = 0; i < 4; i++)
            paw(-1, i * 306 + 30 + p * 114, 1.95, -0.02, "#ffd473");
        } else {
          line(0, 0, 0, H, "#fffbea", 4.1);
          line(-span * 0.43, 0, -span * 0.43, H, "#fff4dda0", 1.2);
        }
        c.restore();
        for (let i = 0; i < 22; i++) {
          let yy = rnd(i + 139) * H;
          {
            sparkle(at(yy) - 173 + rnd(i) * 212, yy, 4 + 9 * rnd(i * 7), a);
          }
        }
        break;
      }
      case "awning":
      case "scroll": {
        const down = !f.back;
        let y = -80 + (H + 166) * (down ? p : 1 - p);
        full(down ? old : next);
        slice(
          () => c.rect(0, 0, W, y),
          () => full(down ? next : old),
        );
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
        if (mode === "awning") {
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
          line(0, -51, W, -51, "#773b19", 9);
          line(0, -50, W, -50, "#efa747", 4);
          line(0, -30, W, -30, "#fff3c99f", 3);
        } else {
          const g = grad(c.createLinearGradient(0, -55, 0, 35), [
            [0, "#85432000"],
            [0.14, "#9a5d3388"],
            [0.2, "#b48347"],
            [0.26, "#ffe3a3"],
            [0.45, "#fff3cc"],
            [0.74, "#eabc76"],
            [0.82, "#966036"],
            [1, "#692c0d00"],
          ]);
          fill(g, 0, -55, W, 90);
          line(0, -29, W, -29, "#9c611e7a", 1);
          paw(270, -10, 0.59, 0, "#ab643f9c");
        }
        c.restore();
        break;
      }

      case "route": {
        full(old);
        full(next, ease(t * 1.45));
        let dots = [
          [160, 800, -0.48],
          [202, 729, 0.21],
          [278, 681, 0.5],
          [350, 619, 0.36],
          [341, 514, -0.38],
          [244, 451, -0.56],
          [181, 375, -0.17],
          [211, 300, 0.48],
          [306, 253, 0.36],
          [359, 181, 0.27],
        ];
        if (f.back) dots = dots.slice().reverse();
        for (let j = 0; j < 10; j++) {
          let [x, y, r] = dots[j],
            u = cl((t - j * 0.066) / 0.38),
            v = sin(PI * u);
          if (v <= 0.01) continue;
          glow(x, y, 68, "#fff4c0", v * 0.87);
          alpha(v, () => {
            paw(
              x + (j % 2 ? 8 : -8),
              y,
              1.1 * out(u * 4),
              r + (f.back ? PI : 0),
              "#fff7d7",
            );
            paw(
              x + (j % 2 ? 8 : -8),
              y,
              0.94 * out(u * 4),
              r + (f.back ? PI : 0),
              "#975023",
            );
          });
        }
        break;
      }
      case "fireworks": {
        const colors = [
          "#ffe36b",
          "#94fff1",
          "#ff8ab8",
          "#ffad4c",
          "#e0aaff",
          "#f7ffff",
        ];
        // Twin confetti cannons. The two volleys have separate ballistic arcs.
        for (let i = 0; i < 142; i++) {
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
          for (let i = 0; i < 58; i++) {
            const theta = (i * TAU) / 58 + j,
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
        full(old);
        full(next, ease((t - 0.1) * 1.9), 0, 26 * (1 - out(t * 1.38)));
        glow(W / 2, 176, 592, "#ffdf86", 0.75 * sin(PI * cl(t * 1.62)));
        floaters(22, "#fffcd5", 14, 365);
        for (let i = 0; i < 47; i++) {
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
      case "strike": {
        full(old);
        full(next, ease((t - 0.085) * 3.2));
        const u = cl((t - 0.19) * 1.25),
          v = (1 - u) ** 2 * cl(u * 8),
          x = 270,
          y = 430;
        glow(x, y, 96 + u * 152, "#ffe771", v * 1.45);
        glow(x, y, 65 + u * 45, "#fffffd", v * 2.04);
        ring(x, y, out(u) * 151, 7 * (1 - u) + 1, "#fffaca", v * 1.28);
        for (let j = 0; j < 23; j++) {
          let ang = rnd(j + 34) * TAU,
            r = (53 + rnd(j + 84) * 135) * out(u),
            x0 = x + r * cos(ang),
            y0 = y + r * sin(ang) + 47 * u * u;
          alpha(v * 1.75, () =>
            line(
              x0,
              y0,
              x + 0.76 * r * cos(ang),
              y + 0.76 * r * sin(ang) + 33 * u * u,
              j % 2 ? "#ffcb30" : "#fffacd",
              3.5 * (1 - u),
            ),
          );
          sparkle(x0, y0, (1 - u) * 9, v);
        }
        break;
      }
      case "rewind": {
        full(old);
        full(next, ease((t - 0.17) * 2.1));
        alpha(0.33 * a, () => fill("#603f16"));
        for (let j = 0; j < 3; j++) {
          let u = cl(1.49 * t - j * 0.235),
            x = 534 - 436 * u,
            y = 480,
            sz = 70;
          alpha(0.89 * sin(PI * u), () => {
            c.shadowColor = "#7c310c";
            c.shadowBlur = 18;
            c.fillStyle = "#fff4d6";
            c.beginPath();
            c.moveTo(x, y);
            c.lineTo(x + sz, y - sz * 0.79);
            c.lineTo(x + sz, y + sz * 0.79);
            c.closePath();
            c.fill();
          });
          alpha(a * 0.36, () =>
            line(
              x - 70,
              y + 90 + j * 14,
              x + 93,
              y + 90 + j * 14,
              "#fff0b1",
              2,
            ),
          );
        }
        break;
      }
      case "twilight": {
        full(old);
        full(next, ease((t - 0.22) * 1.9));
        alpha(0.56 * a * a, () => fill(f.back ? "#ac5a47" : "#253260"));
        for (let j = 0; j < 45; j++) {
          let x = rnd(j + 126) * W + sin(4 * t + j) * 28,
            y = rnd(j + 104) * H - 130 * t + 64;
          glow(
            x,
            y,
            19 + 28 * rnd(j),
            f.back ? "#ffda91" : "#a5ffec",
            rnd(61 + j) * a * 0.65,
          );
          sparkle(x, y, (3 + 12 * rnd(j)) * a, a);
        }
        break;
      }
      case "sheet":
      case "return": {
        full(old);
        full(
          next,
          ease((t - 0.13) * 1.47),
          0,
          (mode === "sheet" ? 40 : -28) * (1 - out(t)),
        );
        alpha(0.27 * a * a, () => fill("#fff1c2"));
        break;
      }
      default:
        full(old);
        full(next, p);
    }
    c.restore();
  }
  return { draw };
})();
if (typeof module !== "undefined") module.exports = TailFX;


// ui/route.js
// 根据来源页面、目标页面和方向选择转场效果、时长和音效。
const Flow = (() => {
  const book = new Set([
    "vBook",
    "story",
    "items",
    "monsters",
    "talents",
    "skills",
    "balance",
    "motion",
    "eq0",
    "eq1",
    "eq2",
    "eq3",
    "rHero",
    "wHero",
  ]);
  const jobs = new Set(["shield", "j1", "j2", "j3", "j4", "j5", "j6", "j7"]);
  const inns = new Set(["vHub", "vLate", "vMoon"]);
  const cp = (type, ms, sound, label, back = false, vol = 1) => ({
    type,
    ms,
    sound,
    label,
    back,
    vol,
  });
  function route(a, b, dir = 0) {
    if (!a || a === b) return cp("quiet", 0, "", "");
    if (a === "vReady" && b === "vBattle")
      return cp("strike", 360, "hit", "枪尖撞盾");
    if (a === "vReplay" && b === "report")
      return cp("return", 320, "back", "回到战报", true);
    if (b === "vReplay") return cp("rewind", 535, "rewind", "倒带回放");
    if (b === "report") return cp("quiet", 0, "", "战报");
    if (b === "vLoss") return cp("twilight", 560, "rest", "余晖渐落", true);
    if (b === "vReady") return cp("banner", 640, "march", "战旗掠过");
    if (a === "vIntro" && b === "vWink")
      return cp("shutters", 550, "latches", "木窗依次打开");
    if (a === "vWink" && b === "vWindows")
      return cp("peek", 440, "pop", "伙伴探头");
    if (b === "vSpecial") return cp("chime", 740, "special", "首领赠礼");
    if (a === "vSpecial" && b === "vWink")
      return cp("shutters", 550, "latches", "特殊揭窗");
    if (b === "vIntro") return cp("chime", 620, "summon", "铃声扩散");
    if (b === "vScene") return cp("portal", 710, "portal", "推门现身");
    if (b === "vResult") return cp("result", 460, "", "奖励展开");
    if (b === "vBell") return cp("chime", 420, "string", "门铃三响");
    if (b === "vCover" || (a === "vCover" && inns.has(b)))
      return cp("leaves", 680, "breeze", "林间风起", b === "vCover");
    if (b === "vShop" || (a === "vShop" && inns.has(b)))
      return cp(
        "awning",
        b === "vShop" ? 450 : 320,
        b === "vShop" ? "coins" : "cloth",
        b === "vShop" ? "摊篷落下" : "摊篷收起",
        b !== "vShop",
      );
    if (b === "vBounty" || (a === "vBounty" && inns.has(b)))
      return cp(
        "scroll",
        b === "vBounty" ? 445 : 308,
        b === "vBounty" ? "poster" : "close",
        "悬赏卷轴",
        b !== "vBounty",
      );
    if (b === "vMap" || (a === "vMap" && inns.has(b)))
      return cp(
        "route",
        b === "vMap" ? 500 : 355,
        b === "vMap" ? "walk" : "close",
        "队伍开拔",
        b !== "vMap",
      );
    if (b === "vBook" && !book.has(a))
      return cp("page", 480, "book", "翻开纪念册");
    if (inns.has(b) && book.has(a))
      return cp("page", 360, "close", "合上纪念册", true);
    if (b === "rHero" || b === "j2") return cp("cut", 440, "knife", "双匕掠影");
    if (b === "wHero") return cp("cut", 515, "steel", "长剑落肩", true);
    if (jobs.has(b)) return cp("sun", 435, "job", "一转徽光");
    if (book.has(b))
      return cp(
        "page",
        book.has(a) ? 330 : 365,
        dir < 0 || b === "vBook" ? "unleaf" : "leaf",
        "轻翻书页",
        dir < 0 || b === "vBook",
      );
    if (b === "vSettings") return cp("sheet", 255, "tab", "纸签展开");
    if (b === "vMoon" || (a === "vMoon" && inns.has(b)))
      return cp("twilight", 600, "moon", "星火换景", b !== "vMoon");
    if (a === "vSettings") return cp("return", 240, "back", "收起设置", true);
    if (b === "vSkillDetail" || b === "vFuse2")
      return cp("sheet", 280, "tab", b === "vFuse2" ? "徽记相合" : "展开档案");
    if (b === "vCamp")
      return jobs.has(a)
        ? cp("sun", 375, "job", "金光归队")
        : cp("meadow", 380, "meadow", "草叶拂过");
    if (inns.has(b))
      return a === "report" || a === "vLoss" || a === "vEvent"
        ? cp("leaves", 520, "home", "林风归途", true)
        : cp("return", 295, "back", "回到旅店", true);
    if (b === "vEvent") return cp("meadow", 395, "meadow", "信鸽捎信", true);
    return cp(
      "quiet",
      245,
      dir < 0 ? "back" : "tab",
      "柔和换页",
      dir < 0,
      0.78,
    );
  }
  return { route };
})();


// ui/media.js
// 加载声音和画面资源，协调页面绘制、音乐、导航和转场。
// Decode on demand and let one context handle concurrent cues on mobile.
const Mixer = (() => {
  const table = new Map(SOUNDS.map((s) => [s.id, s])),
    samples = new Map(),
    last = new Map();
  let ac,
    bus,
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
  const recent = { weapon: [], skill: [] };
  // Bound decoded PCM memory even when the player visits all ten routes.
  const recentMusic = new Set();
  function load(id) {
    if (table.get(id)?.loop) {
      recentMusic.delete(id);
      recentMusic.add(id);
      if (recentMusic.size > 3) {
        const oldest = recentMusic.values().next().value;
        samples.delete(oldest);
        recentMusic.delete(oldest);
      }
    }
    if (!samples.has(id))
      samples.set(
        id,
        fetch("music/" + id + ".mp3")
          .then((r) => {
            if (r.ok === false) throw new Error("Missing sound " + id);
            return r.arrayBuffer();
          })
          .then((a) => ac.decodeAudioData(a))
          .catch((err) => {
            samples.delete(id);
            throw err;
          }),
      );
    return samples.get(id);
  }
  function preload(ids) {
    if (!ac || !unlocked || db.mutedFx || !db.volume) return;
    for (let id of new Set(ids)) if (table.has(id)) load(id).catch(() => {});
  }
  async function play(id, music = false) {
    if (
      !db.volume ||
      !unlocked ||
      !ac ||
      document.hidden ||
      (music && db.mutedMusic) ||
      (!music && db.mutedFx)
    )
      return;
    let meta = table.get(id);
    if (!meta) return;
    let time = performance.now();
    const group = id.startsWith("atk_")
      ? "weapon"
      : id.startsWith("fx_")
        ? "skill"
        : "";
    const gap = group === "skill" ? 56 : group ? 87 : id === "hit" ? 175 : 110;
    if (!music && time - (last.get(id) ?? -500) < gap) return;
    // Keep quick taps from stacking even when the player changes controls.
    const light = !music && frequent.has(id);
    if (light) {
      if (time - (last.get("ui") ?? -500) < 78) return;
      last.set("ui", time);
    }
    if (group) {
      recent[group] = recent[group].filter(
        (x) => time - x < (group === "skill" ? 65 : 75),
      );
      if (recent[group].length >= 2) return;
      recent[group].push(time);
    }
    last.set(id, time);
    try {
      const buffer = await load(id);
      if (
        document.hidden ||
        !db.volume ||
        (music && (wanted !== id || db.mutedMusic || current?.id === id)) ||
        (!music &&
          (db.mutedFx ||
            performance.now() - time > (light ? 150 : group ? 200 : 520) ||
            (light && time !== last.get("ui")) ||
            ((group || id === "hit") && mode !== "battle")))
      )
        return;
      let node = ac.createBufferSource(),
        gain = ac.createGain(),
        at = ac.currentTime;
      node.buffer = buffer;
      if (light && node.playbackRate)
        node.playbackRate.value = [1, 0.988, 1.009, 0.995, 1.013][
          variation++ % 5
        ];
      node.loop = music && meta.loop;
      node.connect(gain);
      gain.connect(bus);
      const duck =
        performance.now() - (last.get("warn") ?? -999) < 250 ? 0.55 : 1;
      const mix = group
        ? (db.speed === 2 ? 0.82 : 1) * duck
        : id === "hit"
          ? 0.16 * duck
          : 1;
      gain.gain.value = meta.gain * (music ? 0.83 : mix);
      if (music) {
        stop();
        current = { id, gain, node };
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(meta.gain * 0.83, at + 0.4);
      }
      node.start();
    } catch (err) {
      samples.delete(id);
    }
  }
  function stop() {
    if (!current) return;
    const { gain, node } = current;
    current = null;
    const t = ac.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(gain.gain.value, t);
    gain.gain.linearRampToValueAtTime(0, t + 0.36);
    node.stop(t + 0.4);
  }
  function music(id = wanted) {
    wanted = id;
    if (!db.volume || db.mutedMusic) return stop();
    if (current?.id !== id) play(id, true);
  }
  function unlock() {
    try {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (!bus) {
        bus = ac.createDynamicsCompressor();
        bus.threshold.value = -12;
        bus.ratio.value = 5;
        bus.attack.value = 0.006;
        bus.release.value = 0.16;
        bus.connect(ac.destination);
      }
      if (ac.state !== "running") ac.resume().catch(() => {});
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
            "walk",
            "string",
            "pickup",
            "place",
            "swap",
          ]);
        }
        music();
      }
    } catch {}
  }
  for (let type of ["pointerdown", "touchend", "keydown"])
    document.addEventListener(type, unlock, { passive: true, capture: true });
  document.addEventListener("visibilitychange", () => {
    if (!ac) return;
    if (document.hidden) ac.suspend().catch(() => {});
    else {
      ac.resume().catch(() => {});
      music();
    }
  });
  return { music, play, unlock, preload };
})();
// An action may close a sheet, commit a result and switch pages in one click.
// Choose just one cue. Background loops and later combat events are independent.
let clickCue = null;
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
  ].find(([re]) => re.test(label))?.[1];
  clickCue =
    label === "取消"
      ? { id: "cancel", rank: 3 }
      : label.startsWith("返回")
        ? { id: "back", rank: 1 }
        : effect
          ? { id: effect, rank: 1.5 }
          : { id: "tap", rank: 0 };
  try {
    action();
  } finally {
    const id = clickCue.id;
    clickCue = null;
    Mixer.play(id);
  }
}
function picture(key) {
  if (!cache[key]) {
    let image = (cache[key] = new Image());
    image.src = "art/" + key + ".webp";
  }
  return cache[key];
}
function art(k, h, alt = "", cls = "") {
  return `<img class="sprite ${cls}" src="art/${k}.webp" alt="${alt}" draggable="false" style="height:${h}">`;
}
const newLooks = new Set("P3 S1 S2 S3 F3 R2 R3 M3 H1 H3".split(" "));
const portrait = (p) =>
  newLooks.has(p.path) && POOL[p.s]?.includes(p.path[0])
    ? "story/" + p.s + p.path
    : "p" +
      (p.s +
        ((
          p.s === 7
            ? p.path === "K2"
            : p.base && p.base[0] === ["P", "F", "S", "W", "H", "M", "H"][p.s]
        )
          ? 8
          : 0));
const enemyPicture = (m, k) =>
  k[0] === "B"
    ? "b" + m + "-" + k[1]
    : k[0] === "E"
      ? "e" + (Number(m) === 1 ? "" : m + "-") + Number(k.slice(1))
      : "s" + m + "-" + k[1];
const mob = (k, h, m = g?.map || 1) => art(enemyPicture(m, k), h, "", "avatar");
const backArt = (key) =>
  `<img class="backArt" alt="" draggable="false" src="art/${key}.webp">`;
const reduce = () =>
  db.reduced || matchMedia("(prefers-reduced-motion: reduce)").matches;
function air(n = g?.map || 1) {
  return `<div aria-hidden="true" class="air weather${n}">${seq(16)
    .map(
      (i) =>
        `<i style="left:${(i * 31) % 102}%;--d:${5 + (i % 7)}s;animation-delay:-${(i * 2.774) % 11}s;--size:${1 + (i % 4) * 0.43}cqw"></i>`,
    )
    .join("")}</div>`;
}
let lastPage,
  transitionId = 0;
const pages = {
  cover: "vCover",
  home: "vHub",
  inn: "vBell",
  map: "vMap",
  path: "vMap",
  book: "vBook",
  camp: "vCamp",
  shop: "vShop",
  event: "vEvent",
  battle: "vReady",
  win: "report",
  fail: "vLoss",
  end: "vResult",
  summon: "vIntro",
  peek: "vWink",
  walk: "vScene",
  roll: "vResult",
};
const blank = document.createElement("canvas"),
  leaves = picture("leaves");
function transition(to, force) {
  let canvas = $("#transition"),
    c = canvas.getContext("2d"),
    id = ++transitionId;
  const f = force || Flow.route(lastPage, to);
  lastPage = to;
  c.clearRect(0, 0, 540, 960);
  if (f.sound) sound(f.sound);
  if (!f.ms || reduce()) return;
  const start = performance.now(),
    duration = f.ms * (db.fast ? 0.55 : 1);
  const frame = (now) => {
    if (id !== transitionId) return;
    c.clearRect(0, 0, 540, 960);
    let p = Math.min(1, (now - start) / duration);
    if (p < 1) {
      TailFX.draw(c, blank, blank, f, p, leaves.naturalWidth ? leaves : null);
      requestAnimationFrame(frame);
    }
  };
  requestAnimationFrame(frame);
}
let returnToCamp = false;
function musicFor(screen) {
  if (screen === "cover") return "cave";
  if (screen === "path") return "trail" + trialMap;
  if (screen === "battle") return "map" + (b?.map || g.map);
  if (screen === "camp") return "camp";
  return "inn";
}
function paint(screen, celebrating = false) {
  let prev = mode;
  mode = screen || g?.phase || "home";
  if (prev !== mode && ["shop", "event", "book", "inn"].includes(mode))
    returnToCamp = prev === "camp";
  cancelAnimationFrame(raf);
  clearTimeout(gate);
  anim = 0;
  if (prev !== mode) {
    $("#toast").className = "";
    $("#toast").textContent = "";
  }
  view.inert = false;
  layer.innerHTML = "";
  actions = [];
  touch = null;
  selected = null;
  view.className = mode;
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
  if (mode === "battle" && !replaying) b = g.battle || battle(g);
  view.innerHTML = render[mode]();
  keep = actions.length;
  if (mode === "path") bindRoad();
  if (mode === "map") $(".maplist").scrollTop = mapScrollPosition;
  if (prev !== mode && !reduce())
    view.animate(
      [
        { opacity: 0.52, transform: "scale(1.025)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 260, easing: "ease-out" },
    );
  const finale = celebrating && mode === "win";
  const chief = finale && isBoss(g.clear);
  const effect = finale
    ? {
        type: chief ? "fireworks" : "victory",
        ms: chief ? 4550 : 2350,
        sound: "",
      }
    : null;
  transition(mode === "battle" && replaying ? "vReplay" : pages[mode], effect);
  Mixer.music(finale ? (chief ? "bossWin" : "victory") : musicFor(mode));
  if (mode === "inn") Mixer.preload(["summon", "special", "latches", "pop"]);
  if (mode === "battle") startArena();
  if (mode === "home" && !storage) note("当前浏览器无法存档，请保持本页开启");
  save();
}
function visit(where) {
  g.phase = where;
  paint();
}
function previousPage() {
  if (
    returnToCamp &&
    g &&
    !g.farewell &&
    ["shop", "event", "book", "inn"].includes(mode)
  ) {
    if (mode === "shop" && flags(g, 93))
      return chooseSpecies(2, (ss) => {
        g.undo = null;
        g.room = ss;
        visit("camp");
      });
    return visit("camp");
  }
  hub();
}
function hub() {
  if (g?.farewell)
    return g.special
      ? modal(
          "特殊召唤",
          "<p>离开后将跳过本次特殊召唤。</p>" +
            btn("结束旅程", () => settle(true)),
        )
      : settle(true);
  if (mode === "shop" && flags(g, 93))
    return chooseSpecies(2, (ss) => {
      g.undo = null;
      g.room = ss;
      visit("home");
    });
  if (g && !["win", "fail", "battle", "end"].includes(g.phase))
    g.phase = "home";
  paint("home");
}
function positioned(html, fn, label, x, y, w, h, cls = "", extra = "") {
  return btn(
    html,
    fn,
    "spot " + cls,
    label,
    `style="left:${x}%;top:${y}%;width:${w}%;height:${h}%" ${extra}`,
  );
}
function dismiss(fn = hub) {
  return btn("‹", fn, "goBack", "返回");
}
function titleBar(title, fn = hub, right = "") {
  return `<div class="toprow">${dismiss(fn)}<h2>${title}</h2>${right || "<span></span>"}</div>`;
}


// ui/rewards.js
// 管理操作快照与撤销，检查领奖条件并发放奖励。
function odds(sp = false, current = true) {
  const lodge = g?.lodge ?? (lab ? chosenLodge : db.lodge);
  let w = weights(current && g ? g : { items: [], lodge }, sp, !g?.free);
  modal(
    INNS[lodge],
    `<p>当前旅店 · ${sp ? "特殊召唤" : "普通召唤"}单格概率</p><div class="grid4">${w.map((n, i) => `<div>${draw("front", i, "13cqw")}<b>${SPEC[i]}</b><small>${(n * 100).toFixed(2)}%</small></div>`).join("")}</div>
 <p>卡皮巴拉能替代同一条线上的任一常规动物。同类多线只收一位，计算九窗内原生格及参与连线的万能格，至少两条线再加等级。</p>
 <p>${sp ? "3 格普通，4 格稀有，5 格传奇，6 格起梦幻。" : "3 格普通，4 格稀有，5 格史诗，6 格传奇，7 格起梦幻。"}九格同类含万能可获得八位梦幻伙伴。</p>` +
      line(
        lite(sp ? "看普通召唤" : "看特殊召唤", () => odds(!sp, current)),
        btn("知道了", close),
      ),
  );
}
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
function undo() {
  if (!g.undo) return note("暂时没有可撤销的操作");
  sound("undo");
  db.dex = g.undo.dex;
  db.found = g.undo.found;
  g = g.undo.run;
  paint();
  note("已撤销上一步");
}
function commit(msg) {
  memorize();
  paint();
  if (msg) note(msg);
}
function mutate(fn, msg) {
  snapshot();
  fn();
  commit(msg);
}
function announce(msg) {
  let s = esc(msg)
    .replaceAll("普通" + "盘", "普通召唤")
    .replaceAll("特殊" + "盘", "特殊召唤");
  return `<p class="soft">${s}</p>`;
}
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
    `<div class="miniGrid">${r.board.map((s, i) => `<div class="${r.lines.flat().includes(i) ? "good" : ""}">${draw("front", s, "11cqw")}</div>`).join("")}</div><p>${r.jackpot ? "九窗同心 · 八位梦幻伙伴" : r.lines.length ? r.lines.map((l) => lines[LINES.findIndex((row) => row.join() == l.join())] || "第三扇窗补线").join("、") : "未形成连线。三次普通召唤都落空且首领赠铃也未命中时，可选保底。"}</p>${r.got.map((p, i) => `<p>${sn(p)}　${Q[p.q]} · ${role(p)} Lv.${p.lv}　${r.awards[i].k} 格</p>`).join("")}` +
      btn("知道了", back),
    back,
  );
}
// Do not let a trial impression unlock campaign rewards.
function rewardState() {
  const obj = lab ? g : db;
  if (!obj.shortProtection) {
    if (obj.until > Date.now()) obj.until = Math.max(0, obj.until - 30000);
    obj.shortProtection = true;
  }
  return obj;
}
function rewardBtn(kind, title) {
  let left = Math.ceil((rewardState().until - Date.now()) / 1000);
  return btn(
    title +
      '<small class="adtime" data-label="' +
      kind +
      '">' +
      (left > 0 ? "保护中 · " + left + "秒" : "模拟激励") +
      "</small>",
    () => reward(kind),
    "light bonus",
  );
}
function reward(kind) {
  if (!eligible(kind)) return;
  if (rewardState().until > Date.now()) return give(kind);
  if (db.noad) return note("暂无可播放内容，资格保留，可直接继续");
  let text = {
    lucky: "额外摇一次，保证自然连线。",
    retry: "重排队伍，再战同一批敌人。",
    double: "再领 " + (g.ending?.base || 0) + " 片纪念叶。",
  };
  modal(
    "模拟激励 · " +
      { lucky: "保底召唤", retry: "再战一次", double: "旅途留念" }[kind],
    `<div class="center">${icon(7, "23cqw")}</div><p>${text[kind]}</p><p>测试版不播放商业广告。模拟完播后 30 秒内，有资格的奖励可以直接领取。</p>` +
      line(
        lite("取消", close),
        btn("模拟完播", () => {
          if (!eligible(kind)) return;
          rewardState().until = Date.now() + 30000;
          give(kind);
        }),
      ),
  );
}
function eligible(k) {
  return k === "lucky"
    ? g.lucky && ["inn", "roll"].includes(mode) && !nextRoll(g)
    : k === "retry"
      ? mode === "fail" && g.retries < 2
      : mode === "end" && !g.ending.doubled;
}
function give(k) {
  if (!eligible(k)) return;
  close();
  if (k === "lucky") return ring(true);
  if (k === "retry") {
    g.retries++;
    g.phase = "camp";
    g.testFail = false;
    g.battle = null;
    g.lucky = false;
    g.undo = null;
    b = null;
    paint();
    note("战前队伍已恢复，可重新布阵");
    return;
  }
  g.ending.doubled = true;
  if (!lab) db.leaves += g.ending.base;
  let record = db.journal.find((r) => r.uid === g.uid);
  if (record && !lab) record.doubled = true;
  paint();
  note("纪念叶已到账");
}
setInterval(() => {
  document.querySelectorAll(".adtime").forEach((o) => {
    let t = Math.ceil((rewardState().until - Date.now()) / 1000);
    o.textContent = t > 0 ? "保护中 · " + t + "秒" : "模拟激励";
  });
}, 1000);


// ui/roster.js
// 管理整备、上阵、背包、伙伴详情和转职界面。
function camp() {
  let urgent = field(g).find(canUp),
    wait = bench(g),
    done = !nextRoll(g);
  // Keep the interaction area larger than the painted sprite on a full team.
  const busy = field(g).length >= 6;
  let token = (p) =>
    `<button class="pal ${p.on ? "deployed" : "waiting"} ${(p.on ? busy : wait.length > 3) ? "compact" : ""}" aria-label="${esc(p.name)} ${role(p)} Lv.${p.lv}" style="left:${p.x * 100}%;top:${p.y * 100}%;z-index:${3 + Math.floor(p.y * 20)}" data-pal="${p.id}">${hero(p, "100%")}<span class="name q${p.q}">${canUp(p) ? "可转职" : role(p)}<span class="inlineLevel"> ${p.lv}</span></span><small class="badgeLevel">${p.lv}</small></button>`;
  let tip = wait.length
    ? "把备战伙伴拖给队员，预览合成"
    : "拖动自由布阵 · 再点看详情";
  if (done && regular(g).length < g.max && wait.some((p) => p.s !== 7))
    tip = "新位置已解锁，拖一位伙伴到草地上";
  else if (g.guide && g.stage === 5 && !done) {
    let dog = g.team.find((p) => p.id === 1 && p.on);
    if (dog && wait.some((p) => p.s === 0) && !dog.path)
      tip = "把备战狗拖给战士，试试转职盾卫";
    else if (dog?.path && wait.some((p) => p.base === "H0"))
      tip = "把稀有牧师拖给" + role(dog) + "，传授治疗";
  } else if (
    g.guide &&
    g.stage === 3 &&
    wait.length === 1 &&
    wait[0].base === "R0"
  )
    tip = "把备战弓手拖给队里的弓手，升级技能";
  let below = nextRoll(g)
    ? "开始冒险"
    : g.pending === "event"
      ? "旅途奇遇"
      : urgent
        ? "选择一转"
        : wait.length
          ? "安排伙伴"
          : "开始战斗";
  const extra =
    g.pending === "shop"
      ? btn(
          art("merchant", "10cqw") + "旅行商人",
          () => visit("shop"),
          "merchantLink",
        )
      : g.pending === "event"
        ? btn("奇遇", () => visit("event"), "merchantLink chanceLink")
        : "";
  const ringReady = !!nextRoll(g) || g.lucky;
  return `${air()}<div class="campHead">${arc(svg("back"), hub, "返回旅店")}<h2 class="letter">行前整备</h2>${topGold()}${arc(svg("menu"), menu, "菜单")}</div>
 <div class="scout">${btn("第 " + g.stage + " 关 · " + (bossCode(g) ? world(g).monsters[bossCode(g)].name : encounter(g).waves.length + " 波　查看敌情"), () => intel(), bossCode(g) ? "tag red" : "tag")}</div>
 <div class="fieldtag">上阵 ${regular(g).length}/${g.max}${field(g).some((p) => p.s === 7) ? " + 1" : ""}</div>
 <div id="grass" class="region ${field(g).length > 7 ? "fullParty" : ""}">${field(g).map(token).join("")}</div>
 <div class="campHelp" id="advice">${tip}</div>
 ${extra}<div class="reserveTag">备战 ${wait.length}</div><div id="blanket" class="region ${wait.length > 3 ? "crowd" : ""}">${wait.map(token).join("")}${!wait.length ? '<span class="empty">拖到这里休息</span>' : ""}</div>
 <div class="campFoot">${btn(icon(10, "8cqw") + "行囊", bag, "tool") + btn(icon(9, "8cqw") + "队伍", teamList, "tool") + btn(below, go, "paint") + (ringReady ? btn(icon(8, "8cqw") + (g.lucky && !nextRoll(g) ? "保底" : "摇铃"), openBell, "tool") : "") + btn(svg("undo") + "撤销", g.undo ? undo : null, "tool undoTool", "撤销")}</div>`;
}
function go() {
  if (remindSummons()) return;
  if (g.atSummit) return afterSummons();
  if (g.pending === "event") return visit("event");
  let p = field(g).find(canUp);
  if (p) return promote(p);
  if (!regular(g).length) return note("至少上阵一名常规伙伴");
  if (bench(g).length) return arrange();
  beginFight();
}
function arrange() {
  modal(
    "安排备战伙伴",
    "<p>出发前，请将备战伙伴上阵、合成或送回旅店。</p>" +
      roster(bench(g), (p) => detail(p, arrange)) +
      line(
        lite("自行安排", close),
        btn("全部回店", () => {
          let list = bench(g),
            sum =
              list.reduce((n, v) => n + PAY[v.q], 0) +
              (flags(g, 96) && !g.returnUsed ? 2 : 0);
          ask(
            "送回旅店",
            list.map(sn).join("、") +
              " 回店，获得 " +
              sum +
              " 金币。此操作可以整体撤销。",
            "确认回店",
            () =>
              mutate(
                () => list.forEach((v) => backInn(g, v)),
                "伙伴已回店，金币 +" + sum,
              ),
            arrange,
          );
        }),
      ),
  );
}
function roster(arr, f) {
  return stack(
    arr
      .map((p) =>
        btn(
          hero(p, "12cqw") +
            `<span>${sn(p)} · ${role(p)} <small>${Q[p.q]}　Lv.${p.lv}　${canUp(p) ? "可转职" : p.on ? "上阵" : "备战"}</small></span>`,
          () => f(p),
          "member",
        ),
      )
      .join(""),
  );
}
function teamList() {
  modal(
    "同行队伍",
    roster([...field(g), ...bench(g)], (p) => detail(p, teamList)) +
      lite("本局履历", () => historyView(g, teamList)),
  );
}
function bag() {
  modal(
    "旅行行囊 · " + g.items.length + " / 8",
    `<p>${gold(g.gold)}　金币　${g.retries} / 2 次重试已使用</p>` +
      (g.items.length
        ? g.items.map((n) => itemInfo(n)).join("")
        : "<p>行囊还是空的。旅店门口的奇遇和旅行商人能找到道具。</p>") +
      btn("收好", close),
  );
}
function detail(p, back = close) {
  let s = stats(p, g);
  if (!layer.innerHTML && ["p10", "p11"].includes(portrait(p)))
    transition(portrait(p) === "p10" ? "rHero" : "wHero");
  modal(
    "伙伴详情",
    `<div class="profile">${hero(p, "26cqw")}<div><h3>${sn(p)} ${arc(svg("pen"), () => rename(p), "改名")}</h3>${Q[p.q]} · ${role(p)} · Lv.${p.lv}<small>经验 ${p.xp}/100　编号 ${p.id}<br>${tier(p) === 3 ? "已三转" : "下次转职 · Lv." + [10, 30, 50][tier(p)]}</small></div></div>
 ${stack(
   (canUp(p) ? btn("选择一转", () => promote(p)) : "") +
     line(
       btn("合成", () => targetPage(p), "paint"),
       lite(p.on ? "备战" : "上阵", () => toggle(p)),
       lite("回店", () => sendHome(p)),
     ),
 )}
 <p class="values">生命 ${s.max}　攻击 ${s.power}　护甲 ${s.arm}　魔抗 ${s.mr}</p>
 <h4>技能 ${skillList(p).length}/${p.q + nativeCount(p)}　·　${p.path ? "主动与被动可换" : "基础技能固定"}</h4>${skillButtons(p)}${p.skills.length <= p.q ? "<small>还有 " + (p.q + 1 - p.skills.length) + " 个继承栏</small>" : ""}
 <h4>天赋</h4><p>${RACIAL[p.s]}${p.q === 4 ? "（数值 ×1.5）" : ""}${p.sub != null ? "<br>" + RACIAL[p.sub] : ""}</p><p>${TAL[p.tal].name} · ${TAL[p.tal].desc}</p>
 <h4>旅程</h4>${p.log.map(announce).join("")}`,
    back,
  );
}
function rename(p) {
  let back = () => detail(p);
  modal(
    "给伙伴起名",
    `<div class="center">${hero(p, "23cqw")}<p>初名 · ${esc(p.initial)}</p><input id="rename" value="${esc(p.name)}" maxlength="24" placeholder="输入 1～12 个字"></div>` +
      line(
        lite("恢复初名", () => ($("#rename").value = p.initial)),
        btn("保存", () => {
          let name = $("#rename").value.trim();
          if (!name || Array.from(name).length > 12)
            return note("请输入 1～12 个字");
          p.name = name;
          g.undo = null;
          save();
          paint();
          detail(p);
        }),
      ),
    back,
  );
}
function sendHome(p) {
  if (!canLose(g, p)) return note("请至少留一名常规伙伴上阵");
  let n = backPay(g, p);
  ask(
    "回到" + INNS[g.lodge],
    `<div class="center">${hero(p, "25cqw")}</div>${sn(p)} 将离开队伍，留下这段旅程的记录。金币 +${n}。`,
    "确认回店",
    () => mutate(() => backInn(g, p), "旅店见，" + p.name + "！ 金币 +" + n),
    () => detail(p),
  );
}
function targetPage(p) {
  let a = g.team.filter((z) => z.id !== p.id && (p.on ? canLose(g, z) : true));
  if (!a.length) return note("还没有可用于合成的伙伴");
  modal(
    p.on ? "选择传授者" : "选择接收者",
    `<p>${sn(p)} ${p.on ? "将保留身份与职业，请选择一位传授者。" : "将传授技能后回店，请选择保留的伙伴。"}</p>` +
      roster(a, (z) =>
        p.on
          ? fusion(p, z, () => targetPage(p))
          : fusion(z, p, () => targetPage(p)),
      ),
    () => detail(p),
  );
}
function toggle(p) {
  if (p.on && !canLose(g, p)) return note("请保留一名常规伙伴上阵");
  if (!p.on && !capable(g, p))
    return modal(
      "上阵位置已满",
      "<p>选择一名队员，与 " +
        sn(p) +
        " 交换。</p>" +
        roster(
          field(g).filter((z) => (z.s === 7) === (p.s === 7)),
          (z) => swap(z, p),
        ),
      () => detail(p),
    );
  mutate(() => {
    if (p.on) positionBench(g, p);
    else place(p, true, 0.5, 0.6);
  });
}
function swap(a, b) {
  if (a.on !== b.on && (a.s === 7) !== (b.s === 7))
    return note("卡皮巴拉使用独立位置，请先移到空地");
  mutate(() => {
    sound("swap");
    [a.on, b.on] = [b.on, a.on];
    [a.x, b.x] = [b.x, a.x];
    [a.y, b.y] = [b.y, a.y];
  }, "已交换位置");
}
function place(p, on, x, y) {
  p.on = on;
  let sx = on ? 0.13 : 0.14,
    sy = on ? 0.24 : 0.3;
  let others = g.team.filter((z) => z.on === on && z !== p),
    best,
    score = -1e3;
  for (let i = 0; i < 200; i++) {
    let a = clamp(x + Math.cos(i * 2.4) * 0.035 * Math.sqrt(i), sx, 1 - sx),
      b = clamp(y + Math.sin(i * 2.4) * 0.038 * Math.sqrt(i), sy, 1 - sy);
    let d = Math.min(
        ...others.map((v) =>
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

function skillArt(id, h) {
  if (!SK[id]?.texts) return art("jobs/" + id, h);
  return art(
    "skills/" + id,
    h,
    SK[id].name,
    "spellArt " + (id.endsWith("p") ? "passiveArt" : "activeArt"),
  );
}
function badge(id, h) {
  const branch = id.split("-")[0];
  if (branch.endsWith("p")) return skillArt(branch, h);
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
function jobPainting(p, id, title) {
  const key = p.s === 7 && id === "K1" ? "7K" : p.s + id;
  if (key === "7K")
    return (
      '<img class="jobScene original" src="art/story/' +
      key +
      '.webp" alt="' +
      title +
      '">'
    );
  const head = "RH".includes(p.base[0])
    ? '<div class="inkHeadline">' + title + "</div>"
    : '<img class="jobTop" src="art/story/title-' +
      p.base[0] +
      '.webp" alt="' +
      title +
      '">';
  return (
    '<img class="jobScene' +
    (newLooks.has(id) ? " newLook" : "") +
    '" src="art/story/' +
    key +
    '.webp" alt="' +
    SPEC[p.s] +
    " · " +
    SK[id].job +
    '">' +
    head
  );
}
function promote(p, done, back = close, id) {
  if (!layer.innerHTML)
    transition(
      p.base === "W0" && p.s === 3
        ? "wHero"
        : p.base === "S0"
          ? "j2"
          : p.base === "W0"
            ? "shield"
            : "j1",
    );
  const options = pathOptions(p),
    key = p.s + p.base[0],
    preferred = initialRoute[key];
  id = id || preferred || options[0];
  const s = SK[id],
    title = SK[p.base].job + "一转";
  const refresh = () => promote(p, done, back, id);
  const cards = options
    .map((k) =>
      btn(
        badge(k, "16cqw") + "<span>" + SK[k].job + "</span>",
        () => promote(p, done, back, k),
        "pathCard" + (id === k ? " chosen" : ""),
        SK[k].job,
        'aria-pressed="' + (k === id) + '"',
      ),
    )
    .join("");
  const info =
    '<div class="pathInfo dualPreview">' +
    [id, id + "p"]
      .map((key, i) =>
        btn(
          skillArt(key, "10cqw") +
            "<b>" +
            (i ? "被动" : "主动") +
            " · " +
            SK[key].name +
            "</b>",
          () => skillDetail(key, i ? 1 : p.skills[0].lv, refresh, 1),
          "previewHalf",
          SK[key].name + " · 查看技能详情",
        ),
      )
      .join("") +
    "<span>" +
    s.ai +
    "</span></div>";
  modal(
    title,
    backArt("story/job") +
      jobPainting(p, id, title) +
      '<div class="pathCards' +
      (options.length === 2 ? " twin" : "") +
      '">' +
      cards +
      "</div>" +
      info +
      btn(
        "",
        () => {
          if (done) return done(id);
          if (!canUp(p)) return;
          snapshot();
          advance(p, id);
          sound("promote");
          commit(p.name + " 成为" + s.job);
        },
        "artConfirm",
        "确认转职",
      ),
    back,
    "folio jobFolio",
    layer.innerHTML ? "tab" : "job",
  );
}


// ui/fusion.js
// 展示合成方案，处理技能拖换、预览和合成确认。
// A private draft survives inspection and cancellation of the preview.
// Never store an unconfirmed arrangement in the journey or undo snapshot.
function fusion(a, c, back = close) {
  if (a === c || !canLose(g, c)) return note("请保留一名常规伙伴上阵");
  const draft = fusionRows(a, c);
  const capacity = Math.max(a.q, c.q) + nativeCount(a);

  const pair = [a, c]
    .map(
      (z, i) =>
        `<div class="fusPal ${i ? "material" : ""}">${hero(z, "100%")}<span>${esc(z.name)} · ${Q[z.q]}</span></div>`,
    )
    .join("");
  let finished = false,
    revision = 0;
  function choose(from, to) {
    if (!from || !to || from.row === to.row) return;
    const [up, down] = from.row ? [to, from] : [from, to];
    if (up.group !== down.group) return note("天赋和技能不能互换");
    if (up.group === "trait") {
      draft.talent = !draft.talent;
    } else {
      const error = swapFusionSkill(a, c, draft.rows, up.i, down.i);
      if (error) return note(error);
    }
    sound("swap");
    edit();
  }
  function inspect(cell, again) {
    if (cell.skill)
      return skillDetail(cell.skill.id, cell.skill.lv, again, cell.rank);
    modal(
      cell.title,
      '<div class="center">' +
        cell.img +
        "</div><p>" +
        cell.desc +
        "</p>" +
        btn("返回", again),
      again,
    );
  }
  function tap(cell) {
    if (cell.img) inspect(cell, edit);
  }
  function cells() {
    const random = (who) => ({
      title: TAL[who.tal].name,
      desc: TAL[who.tal].desc,
      img: art("t" + who.tal, "100%"),
    });
    const traits = [
      [random(draft.talent ? c : a)],
      [random(draft.talent ? a : c)],
    ];
    return draft.rows.map((row, r) => {
      const left = traits[r].map((value, i) => ({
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
        .map((tokens, i) => {
          const parts = tokens.map((n) => sourceSkill(a, c, n));
          const total = parts.reduce((sum, s) => sum + s.lv, 0);
          const skill = parts.length && {
            id: parts[0].id,
            lv: Math.min(total, 5),
          };
          const changed = !r && tokens.some((n) => n >= 6);
          return {
            row: r,
            group: "skill",
            i,
            key: r + "s" + i,
            skill,
            changed,
            rank: skill ? skillTier(r ? c : fuseBase(g, a, c), skill.id) : 1,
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
            img: skill ? skillArt(skill.id, "100%") : "",
          };
        });
      return { left, right };
    });
  }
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
    const label =
      (row ? "素材" : tag === "保留技能" ? "" : "保留") +
      tag +
      " " +
      (title || (unavailable ? "未解锁" : "空位"));
    return btn(
      (img || "") + badgeText + mark + gain + typeHint,
      preview
        ? img
          ? () => inspect(cell, showPreview)
          : null
        : () => tap(cell),
      "fusSlot" +
        (!img ? " vacant" : "") +
        (changed ? " selectedSkill" : "") +
        (unavailable ? " sealed" : ""),
      label,
      preview ? 'data-review="' + key + '"' : 'data-fuse="' + key + '"',
    );
  }
  function heading(p) {
    return (
      backArt("story/fuse") +
      pair +
      `<div class="fusLevel">${badge(idOf(p), "9cqw")}<b>${role(p)}</b> Lv.${a.lv} <i>→</i> ${p.lv}</div>`
    );
  }
  function edit() {
    if (finished) return;
    revision++;
    actions.length = keep;

    const rows = cells();
    const grid = rows
      .map(
        (
          { left, right },
          i,
        ) => `<div class="fuseLine ${i ? "supply" : "chosen"}">
      <strong>${i ? "素材" : "保留"}</strong>
      <div>${left.map((v) => slot(v)).join("")}</div><div>${right.map((v) => slot(v)).join("")}</div></div>`,
      )
      .join("");
    const swap = canLose(g, a)
      ? btn(
          svg("exchange"),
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
      heading(fuseBase(g, a, c)) +
        swap +
        '<div class="fuseBoard"><div class="fuseLine fuseCaps"><span></span><span>天赋</span><span>技能</span></div>' +
        grid +
        '</div><div class="fusHint" aria-live="polite">点按看详情 · 长按拖动 · 只保留上排</div>' +
        btn("", showPreview, "artConfirm", "预览合成"),
      () => {
        finished = true;
        back();
      },
      "folio fusFolio",
      "tab",
    );
    bindFusionDrag(
      rows.flatMap((r) => [...r.left, ...r.right]),
      (from, to) => {
        choose(from, to);
      },
    );
  }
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
    const lost = [...bottom.left, ...bottom.right].filter((v) => v.img);
    const overflow = r.overflow.reduce((sum, v) => sum + v.amount, 0);
    actions.length = keep;
    const icons = (list) =>
      list
        .filter((v) => v.img)
        .map((v) => slot(v, true))
        .join("");
    const details = `<div class="fusReview">
      <div class="reviewTitle">合成预览　${Q[a.q]} → ${Q[p.q]}</div>
      <div class="reviewLine"><strong>保留天赋</strong>${icons(top.left)}${dreamNotice(a, c)}</div>
      <div class="reviewLine"><strong>最终技能</strong>${icons(top.right)}</div>
      <div class="reviewLine notKept"><strong>不保留</strong>${icons(lost) || "无"}</div>
      </div><div class="fusHint">${overflow ? "溢出" + overflow + "级 · " : ""}素材回店 · 点图标查看详情</div>`;
    const cancel = () => {
      if (token === revision) edit();
    };
    function confirm() {
      if (
        finished ||
        token !== revision ||
        unit(g, a.id) !== a ||
        unit(g, c.id) !== c
      )
        return;
      const previous = g.undo;
      snapshot();
      if (!merge(g, a.id, c.id, draft)) {
        g.undo = previous;
        return note("无法合成，请重新选择伙伴");
      }
      finished = true;
      const merged = unit(g, a.id);
      sound("merge");
      commit();
      if (canUp(merged)) {
        promote(merged, (id) => {
          if (unit(g, a.id) !== merged || !advance(merged, id)) return;
          sound("promote");
          commit(merged.name + " 成为" + role(merged));
        });
      } else note("合成成功 · " + merged.name + " Lv." + merged.lv);
    }
    modal(
      "合成预览",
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

function dreamNotice(a, c) {
  if (c.q !== 4) return "";
  const name = RACIAL[c.s].split(" · ")[0];
  let message =
    a.s === c.s || a.sub === c.s
      ? "同种动物天赋不叠加"
      : "额外获得动物天赋 · " +
        name +
        (a.sub != null ? "（替换原副天赋）" : "");
  return btn(
    draw("front", c.s, "8cqw") + message,
    () => note(RACIAL[c.s]),
    "dreamTrait",
    message,
  );
}

// Mouse, touch and pen share one hold timer. Cancelling an early swipe
// suppresses the synthetic click, without turning that swipe into a drag.
function bindFusionDrag(cells, drop) {
  const board = layer.querySelector(".fuseBoard");
  const data = (button) => cells.find((v) => v.key === button?.dataset.fuse);
  let drag, keyboard;
  board.addEventListener("contextmenu", (e) => e.preventDefault());
  board.addEventListener("keydown", (e) => {
    const el = e.target.closest("[data-fuse]");
    if (!el || e.key !== " " || e.repeat) return;
    e.preventDefault();
    if (!keyboard) {
      if (!data(el)?.img) return;
      keyboard = el;
      el.classList.add("held");
      sound("pickup");
    } else {
      keyboard.classList.remove("held");
      drop(data(keyboard), data(el));
      keyboard = null;
    }
  });
  board.addEventListener("pointerdown", (event) => {
    const el = event.target.closest("[data-fuse]");
    if (drag || !event.isPrimary || event.button > 0 || !el || !data(el)?.img)
      return;
    const state = (drag = {
      el,
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    });
    el.setPointerCapture(event.pointerId);
    state.timer = setTimeout(() => {
      if (drag !== state || !el.isConnected || state.cancelled) return;
      state.held = true;
      el.classList.add("held");
      sound("pickup");
      board.parentElement.querySelector(".fusHint").textContent =
        "拖到另一排的同类格子松开";
    }, 320);
  });
  const target = (e) =>
    document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-fuse]");
  board.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (!drag.held) {
      if (Math.hypot(dx, dy) > 10) drag.cancelled = true;
      return;
    }
    drag.el.classList.add("moving");
    drag.el.style.translate = dx + "px " + dy + "px";
    board.querySelector(".landing")?.classList.remove("landing");
    target(e)?.classList.add("landing");
  });
  function finish(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const { el, timer, held, cancelled } = drag;
    clearTimeout(timer);
    drag = null;
    if (!held && !cancelled) return;
    gateClick = performance.now() + 180;
    const dest = held && e.type === "pointerup" ? target(e) : null;
    el.classList.remove("moving", "held");
    el.style.translate = "";
    board.querySelector(".landing")?.classList.remove("landing");
    board.parentElement.querySelector(".fusHint").textContent =
      "点按看详情 · 长按拖动 · 只保留上排";
    if (dest && dest !== el) drop(data(el), data(dest));
    else if (held) sound("cancel");
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
    board.addEventListener(type, finish);
}


// ui/market.js
// 展示商店、道具和奇遇选项，处理玩家选择。
function itemInfo(n) {
  return `<div class="pair">${itemIcon(n, "12cqw")}<div><b class="q${[0, 1, 3, 4][ITEM[n].q]}">${IQ[ITEM[n].q]} · ${ITEM[n].name}</b><small>${ITEM[n].desc}</small></div></div>`;
}
function chooseSpecies(count, done, selected = []) {
  modal(
    "选取 " + count + " 种动物",
    `<div class="grid4">${seq(7)
      .map((i) =>
        btn(
          draw("front", i, "14cqw") + SPEC[i],
          () => {
            let s = selected.filter((v) => v !== i);
            if (s.length === selected.length)
              s = [...s.slice(1 - count || s.length), i];
            chooseSpecies(count, done, s);
          },
          "choice " + (selected.includes(i) ? "active" : ""),
        ),
      )
      .join("")}</div>` +
      btn("确定", selected.length === count ? () => done(selected) : null),
  );
}

function itemIcon(n, h) {
  return art("g" + n, h, ITEM[n].name);
}
function selectItem(id, done, back = close) {
  function collect(replace) {
    function finish(ss = []) {
      g.undo = null;
      if (!done(replace, ss[0])) return note("无法放进行囊，请重新选择");
      if (id === 93) g.room = ss;
      sound(lab && mode !== "shop" ? "pickup" : "coin");
      commit("收下了" + ITEM[id].name);
    }
    if (id === 113 || id === 93)
      return chooseSpecies(id === 93 ? 2 : 1, finish);
    finish();
  }
  if (g.items.length < 8) return collect();
  modal(
    "行囊已满 · 替换一件",
    itemInfo(id) +
      "<h4>选择要放下的道具</h4>" +
      stack(
        g.items
          .map((n) =>
            btn(
              itemInfo(n),
              () =>
                ask(
                  "换下" + ITEM[n].name,
                  "得到" + ITEM[id].name + "，原道具效果消失。",
                  "替换",
                  () => collect(n),
                  () => selectItem(id, done, back),
                ),
              "option",
            ),
          )
          .join(""),
      ),
    back,
  );
}
function shop() {
  function goods(i) {
    const n = g.stock[i],
      cls = "displayItem slot" + i;
    if (!n)
      return btn(
        "<strong>" + (i < g.stock.length ? "已售出" : "暂无商品") + "</strong>",
        null,
        cls + " soldItem",
      );
    const { q, name } = ITEM[n],
      cost = PRICE[q];
    return btn(
      itemIcon(n, "22.5cqw") +
        '<strong style="--letters:' +
        name.length +
        '">' +
        name +
        '</strong><span class="askPrice">' +
        gold(cost) +
        "</span>",
      () =>
        ask("购买道具", itemInfo(n), gold(cost) + " 购买", () =>
          g.gold < cost
            ? note("金币不足")
            : selectItem(n, (replace, star) => purchase(g, i, replace, star)),
        ),
      cls,
      name + " · " + cost + " 金币",
    );
  }
  const exchange = () => {
    if (!restock(g)) return note("金币不足");
    sound("coins");
    paint();
  };
  return (
    backArt("story/merchant") +
    btn("", previousPage, "stallBack", "返回上一级") +
    btn(
      gold(g.gold),
      bag,
      "stallGold",
      "金币 " + g.gold + " · 行囊 " + g.items.length + "/8",
    ) +
    '<div class="stallInn">' +
    archName(INNS[g.lodge]) +
    "</div>" +
    seq(4).map(goods).join("") +
    btn("", hub, "stallLeave", "离开摊位") +
    btn(
      (g.refresh < 3
        ? "换货 " + (refreshCost(g) ? gold(refreshCost(g)) : "免费")
        : "已换完") +
        "<small>" +
        g.refresh +
        "/3 · 券 " +
        g.tickets +
        "</small>",
      g.refresh < 3 ? exchange : null,
      "stallRefresh",
      "换货 " +
        refreshCost(g) +
        " 金币 · 已换 " +
        g.refresh +
        "/3 · 刷新券 " +
        g.tickets,
    ) +
    btn(
      icon(10, "6.4cqw") + "<small>行囊 " + g.items.length + "/8</small>",
      bag,
      "stallBag",
      "行囊",
    )
  );
}
function eventPage() {
  const e = world(g).events[g.event],
    original = g.map === 1 && g.event === 0 && !g.lodge,
    [subject, sub] = e[0].split("·"),
    title = g.event === 0 ? subject : sub || subject;
  const top = original
    ? ""
    : (g.map === 1
        ? '<span class="innPlaque">' + INNS[g.lodge] + "</span>"
        : '<img class="talePainting" src="art/story/tale' +
          g.map +
          '.webp" alt="' +
          subject +
          '">') +
      '<h2 class="taleTitle" style="--sz:' +
      Math.min(11, 53 / title.length) +
      'cqw">' +
      title +
      '</h2><div class="taleQuestion">' +
      e[1] +
      "</div>";
  const buttons = [0, 1]
    .map((i) => {
      const o = eventOffer(g, i),
        why =
          g.gold < o.cost
            ? "金币不足"
            : o.targets && !o.targets.length
              ? "暂无合适伙伴"
              : "";
      const text = e[2 + i];
      return btn(
        original
          ? ""
          : '<span style="--sz:' +
              Math.min(
                8.4,
                text.length > 12
                  ? Math.min(5.6, 148 / text.length)
                  : 77 / text.length,
              ) +
              'cqw">' +
              text +
              "</span>" +
              (why ? "<small>" + why + "</small>" : ""),
        why ? null : () => resolveOffer(i, o),
        "taleOption opt" + i,
        text + (why ? " · " + why : ""),
      );
    })
    .join("");
  return (
    backArt(original ? "story/pigeon" : "story/event") +
    top +
    btn("", previousPage, "taleBack", "返回上一级") +
    buttons +
    (original
      ? ""
      : '<div class="taleFin">' +
        gold(g.gold) +
        "　" +
        subject +
        " · " +
        world(g).name +
        "</div>")
  );
}
function resolveOffer(right, o) {
  function pickGift(p) {
    if (!o.goods) {
      if (triggerEvent(g, right, p?.id)) {
        g.undo = null;
        sound("reward");
        commit("奇遇已记入本局履历");
      }
      return;
    }
    modal(
      "选择礼物",
      stack(
        o.goods
          .map((n) =>
            btn(
              itemInfo(n),
              () =>
                selectItem(n, (replace) =>
                  triggerEvent(g, right, p?.id, n, replace),
                ),
              "option",
            ),
          )
          .join(""),
      ),
    );
  }
  if (o.targets) modal("选择伙伴", roster(o.targets, pickGift));
  else pickGift();
}


// ui/hub.js
// 组织封面、地图选择、旅程启动、菜单和关卡情报界面。
let mapScrollPosition = 0,
  browsingTest = false,
  chosenLodge = 0;
const uid = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const seedValue = () => crypto.getRandomValues(new Uint32Array(1))[0];
const locationTitle = () => world(g).name + " · " + g.stage + " 关";
function cover() {
  return (
    backArt("title") +
    air(1) +
    positioned(
      "开始冒险",
      () => {
        if (
          g &&
          (["win", "battle", "fail", "end"].includes(g.phase) ||
            (g.phase === "roll" && !nextRoll(g)))
        )
          paint();
        else if (g && nextRoll(g)) remindSummons();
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
      () => {
        db.volume = !db.volume;
        paint("cover");
        Mixer.unlock();
      },
      "声音" + (db.volume ? "开" : "关"),
      92,
      4.4,
      16,
      9,
      "mute",
    )
  );
}
// Enter the hotel first, before committing to a test destination or team.
function testLobby() {
  if (!lab) chosenLodge = g?.lodge ?? db.lodge;
  lab = true;
  browsingTest = true;
  g = null;
  paint("home");
}
function remindSummons() {
  if (!g || !nextRoll(g)) return false;
  ask("摇铃召唤", "还有召唤次数没有使用哦", "确认", () => openBell());
  return true;
}
function openMaps(test = false) {
  browsingTest = test;
  mapScrollPosition = 0;
  if (!lab || g) chosenLodge = g?.lodge ?? db.lodge;
  paint("map");
}
function archName(name) {
  return (
    '<span class="archName">' +
    [...name]
      .map((c, i) => {
        const x = (2 * i) / (name.length - 1) - 1;
        return (
          '<span style="transform:translateY(' +
          x * x * 0.23 +
          "em) rotate(" +
          x * 13 +
          'deg)">' +
          c +
          "</span>"
        );
      })
      .join("") +
    "</span>"
  );
}
function home() {
  let lodge = g?.lodge ?? (lab ? chosenLodge : db.lodge),
    chief = g && bossCode(g),
    fair = chief && g.pending === "shop",
    marks = fair
      ? { ...PLACES[lodge], book: [44, 91], sign: [82, 35], bell: [15, 24] }
      : PLACES[lodge],
    bell = !!g && (nextRoll(g) || g.lucky),
    task = g?.pending;
  let sign = (part, label, fn, w, h, cls, html = label) =>
    positioned(
      !lodge && part !== "bell" ? "" : html,
      fn,
      label,
      ...marks[part],
      w,
      h,
      cls,
    );
  let place = () =>
    lodgePicker(lab, lodge, (i) => {
      if (lab) {
        chosenLodge = i;
        if (g) {
          g.lodge = i;
          g.undo = null;
        }
        sound("meadow");
        paint("home");
        return;
      }
      if (g && remindSummons()) return;
      if (g) {
        chosenLodge = i;
        browsingTest = lab;
        paint("map");
        note("新旅程将从" + INNS[i] + "出发");
      } else {
        db.lodge = i;
        paint("home");
      }
    });
  let blank = () => {
    if (!remindSummons()) openMaps(lab);
  };
  return (
    (fair
      ? backArt("story/fair") +
        (lodge
          ? '<div class="fairRoof">' + backArt("inn" + lodge) + "</div>"
          : "")
      : backArt(lodge ? "inn" + lodge : "story/windInn")) +
    air(lodge || 1) +
    (g?.retired.length
      ? '<div class="visitor">' + hero(g.retired.at(-1), "13cqw") + "</div>"
      : "") +
    sign("name", INNS[lodge], place, 33, 8, "innName", archName(INNS[lodge])) +
    sign("sign", "出发去冒险", blank, 33, 10, "roadSign") +
    sign(
      "book",
      "纪念册",
      () => paint("book"),
      fair ? 32 : 46,
      fair ? 12 : 15,
      fair ? "fairBook" : "bookSign",
      fair ? "" : "纪念册",
    ) +
    sign(
      "bell",
      "摇铃召唤",
      g ? openBell : blank,
      28,
      19,
      "bellTarget " + (bell ? "glint" : ""),
      bell ? "摇铃" : "",
    ) +
    positioned(
      "",
      g ? () => (g.team.length ? visit("camp") : openBell()) : blank,
      "伙伴整备",
      49,
      fair ? 76 : 55,
      74,
      fair ? 16 : 22,
      "benchSpot",
    ) +
    `<div class="hubTop ${!lodge && !fair ? "windTop" : ""}">${arc(svg("back"), lab ? leaveTrial : () => paint("cover"), lab ? "退出测试" : "返回标题")}${g ? btn("第" + g.stage + "关", () => intel(), "crumb intelLink", locationTitle() + " · 查看敌情") + btn(gold(g.gold), bag, "crumb purse", "查看行囊") : ""}${!lab || g ? btn(lab ? "演练工具" : "自由测试", lab ? trialTools : testLobby, "crumb test") : ""}${arc(lodge || fair ? svg("menu") : "", menu, "菜单")}</div>` +
    (chief
      ? positioned(
          fair
            ? g.map === 1 && chief === "S1"
              ? ""
              : '<span class="noticePortrait">' +
                art(enemyPicture(g.map, chief), "100%") +
                "</span>"
            : art("poster", "100%") + "<strong>悬赏</strong>",
          () => intel(),
          "首领悬赏",
          ...(fair
            ? [79, 54, 34, 25, "fairNotice"]
            : [83, 45, 27, 15, "stall posterSign"]),
        )
      : "") +
    (task === "shop"
      ? positioned(
          fair ? "" : art("merchant", "100%") + "<span>旅行商人</span>",
          () => visit("shop"),
          "旅行商人",
          ...(fair ? [26, 54, 50, 25, "fairShop"] : [17, 44, 34, 16, "stall"]),
        )
      : "") +
    (task === "event"
      ? positioned(
          "<i>!</i><span>奇遇</span>",
          () => visit("event"),
          "旅途奇遇",
          marks.door[0],
          marks.door[1],
          31,
          15,
          "eventDoor",
        )
      : "")
  );
}
function openBell() {
  if (!g) return openMaps(false);
  if (g.newStar)
    return chooseSpecies(1, ([s]) => {
      g.newStar = false;
      g.undo = null;
      g.star = s;
      visit("inn");
    });
  visit("inn");
}
function lodgePicker(all, chosen, done, back = close) {
  let conditions = [
    "常驻",
    "第一境第 10 关",
    ...seq(6).map((i) => "通关" + WORLDS[i + 1].name),
    "战士三路线",
    "法师三路线",
    "弓手三路线",
  ];
  modal(
    "选择出发旅店",
    stack(
      INNS.map((n, i) => {
        let ok = all || unlockedInn(db, i);
        return btn(
          art("inn" + i, "17cqw") +
            `<div>${chosen === i ? "✓ " : ""}${n}<small>${!ok ? "解锁 · " + conditions[i] : i ? INN_GROUP[i].map((s) => SPEC[s]).join("、") + "单格 " + (i < 8 ? "20.4%" : "18%") : "普通动物各 13.2%"}</small></div>`,
          ok
            ? () => {
                sound(i % 2 ? "moon" : "meadow");
                done(i);
              }
            : null,
          "member lodge",
        );
      }).join(""),
    ),
    back,
  );
}
function maps() {
  return (
    backArt("map" + (g?.map || 1)) +
    air() +
    titleBar(browsingTest ? "自由测试" : "出发去冒险") +
    `<article class="page pageMap">${line(
      lite(INNS[chosenLodge] + " ›", () =>
        lodgePicker(browsingTest, chosenLodge, (i) => {
          chosenLodge = i;
          paint("map");
        }),
      ),
      lite(
        browsingTest ? "切回旅程" : "自由测试",
        browsingTest ? leaveTrial : testLobby,
      ),
    )}
 ${browsingTest ? "<small>任选一关演练，退出后恢复旅程。</small>" : g && !lab ? btn("继续 · " + locationTitle(), hub) : "<small>每境 30 关，上下滑动选关。</small>"}
 <div class="maplist">${WORLDS.slice(1)
   .map((m, i) => {
     let open = browsingTest || !i || db.records[i] >= 30;
     return btn(
       `<span>${i + 1}　${m.name}<small>${open ? (browsingTest ? "任选关卡" : (db.records[i + 1] || 0) + " / 30 关") : "通关上一境解锁"}</small></span>` +
         mob("B3", "13cqw", i + 1),
       open
         ? () => {
             trialMap = i + 1;
             mapScrollPosition = $(".maplist").scrollTop;
             trialStage =
               !browsingTest && !lab && g?.map === trialMap && g.stage <= 30
                 ? g.stage
                 : 1;
             paint("path");
           }
         : null,
       "mapbtn",
       "第" + (i + 1) + "境 " + m.name,
       `style="--land:url(art/view${i + 1}.webp)"`,
     );
   })
   .join("")}</div></article>`
  );
}
function setTestSeed() {
  modal(
    "固定测试编号",
    '<p>输入 1 到 4294967295 的整数，清空则随机。相同地图、旅店与队伍类型可复现同一场遭遇。</p><input id="rename" type="text" inputmode="numeric" maxlength="10" value="' +
      draftSeed +
      '">' +
      btn("确定", () => {
        let v = $("#rename").value.trim();
        if (v && (!/^\d+$/.test(v) || +v < 1 || +v > 4294967295))
          return note("请输入有效测试编号");
        draftSeed = v;
        trialSetup();
      }),
    trialSetup,
  );
}
function launch(test, legend = false, confirmed = false) {
  if (!test && chosenLodge && !unlockedInn(db, chosenLodge))
    return note("该旅店尚未解锁");
  if (!test && db.g && !confirmed)
    return ask(
      "开始新旅程",
      "当前队伍将告别本次旅程，纪念册与解锁进度保留。",
      "重新出发",
      () => launch(false, false, true),
    );
  lab = test;
  if (test)
    g = trialGame(
      trialMap,
      trialStage,
      chosenLodge,
      +draftSeed || seedValue(),
      legend,
    );
  else {
    db.lodge = chosenLodge;
    g = baseGame(seedValue(), false, trialMap, chosenLodge);
    g.phase = "inn";
  }
  // Enter a boss trial at the same pre-battle fair as a normal journey.
  if (test && isBoss(g.stage)) {
    g.pending = "shop";
    g.refresh = 0;
    shopRoll(g);
  }
  g.uid = uid();
  paint();
}
function leaveTrial() {
  lab = false;
  browsingTest = false;
  g = db.g;
  replaying = false;
  b = null;
  if (g && ["battle", "win", "fail", "end"].includes(g.phase)) paint();
  else hub();
}
function menu() {
  const toggle = (key, label, inverse = false) =>
    lite(label + " · " + (!!db[key] !== inverse ? "开" : "关"), () => {
      db[key] = !db[key];
      game.classList.toggle("still", !!reduce());
      Mixer.music();
      save();
      menu();
    });
  modal(
    "旅途小记",
    stack(
      (g
        ? line(lite("旅店", hub), lite("队伍", teamList), lite("行囊", bag))
        : "") +
        line(
          toggle("volume", "声音"),
          toggle("mutedMusic", "音乐", true),
          toggle("mutedFx", "音效", true),
        ) +
        line(toggle("fast", "快速摇铃"), toggle("reduced", "减弱动态")) +
        toggle("noad", "模拟无广告库存") +
        line(
          lite("玩法", howTo),
          lite("召唤概率", () => odds()),
          lite("纪念册", () => paint("book")),
        ) +
        (lab
          ? line(
              btn(
                g ? "演练工具" : "选择关卡",
                g ? trialTools : () => openMaps(true),
              ),
              lite("退出测试", leaveTrial),
            )
          : g
            ? lite("结束本次旅程", () =>
                ask(
                  "收拾行囊",
                  "记录当前经历，结束本局。",
                  "结束旅程",
                  () => settle(false),
                  menu,
                ),
              )
            : "") +
        line(
          lite("回标题", () => {
            if (lab) {
              g = db.g;
              lab = false;
            }
            paint("cover");
          }),
          btn("继续", close),
        ),
    ) +
      "<small>第三阶段 · 进度保存在此浏览器。" +
      (g ? "旅程编号 " + g.seed : "") +
      "</small>",
  );
}
function howTo() {
  modal(
    "旅人手札",
    "<p>点路牌选地图，左右轻摇门铃或点一下。开局赠送三名伙伴。胜利后领取三次普通召唤，九窗全部探头后轻触任意位置继续，最后一次轻触进入整备。首领关在第三次普通召唤后再送一次特殊召唤。没有连线也能继续。</p><p>长椅进入整备。把伙伴拖到草地任意位置。点一下选中，再点一下查看。近战靠前，远程和治疗在后。</p><p>将备战伙伴拖给主体，点双箭头可互换两位伙伴。点图标看详情，长按拖动随机天赋和主动或被动技能到上排。异种梦幻素材自动传下动物天赋，点「预览合成」，核对变化再确认。只有上排会保留。取消不会消耗伙伴。合成成功后达到 10 级才选择一转。每 100 经验升级，30、50 级沿原方向强化。</p><p>主动送回旅店才有金币，备战区清空后出发。战斗自动进行，每战后伙伴恢复。红色区域预告危险，留意敌人动作调整下一战的站位。</p><p>每五关有首领。在旅店看悬赏、拜访商人或参加奇遇。旅途中能撤销上一次非随机整备。自由测试不会改写旅程。</p>" +
      btn("知道了", close),
    menu,
  );
}
function intel(back = close) {
  const chief = bossCode(g);
  if (chief) return bounty(chief, back);
  waveList(back);
}
function waveList(back) {
  const waves = encounter(g).waves;
  modal(
    "沿途敌情",
    `<h3>${locationTitle()}</h3>` +
      waves
        .map(
          (wave, i) =>
            `<h4>第 ${i + 1} 波</h4>` +
            [...new Set(wave)]
              .sort()
              .map((k) =>
                enemyCard(g.map, k, wave.filter((c) => c === k).length),
              )
              .join(""),
        )
        .join("") +
      btn("收起", back),
    back,
  );
}
function enemyCard(m, k, n = 1) {
  let e = WORLDS[m].monsters[k];
  return `<div class="pair">${mob(k, "17cqw", m)}<div><b>${e.name}${n > 1 ? " ×" + n : ""}</b><small>${e.desc}　${e.area}</small></div></div>`;
}

// The original hand-lettered page depicts one specific encounter. All other
// notices use the same paper with the current monster, tell and formation.
const battleTips = {
  S1: ["向最远的伙伴冲锋。", "后排错开站位，避开直线。", "lane"],
  S2: ["举起护盾，持续4秒。", "集中火力，尽快破盾。", "focus"],
  S3: ["跳到最远的伙伴身旁。", "留人护住后排，分开站位。", "jump"],
  S4: ["恢复自身6%的生命。", "留好控制，打断治疗。", "focus"],
  S5: ["召来一名斥候。", "先清随从，别让后排被围。", "adds"],
  B1: ["冲向伙伴最密集处。", "前后排错开，趁停顿反击。", "lane"],
  B2: ["召来两名投石手。", "每5秒震击，远程别靠近。", "adds"],
  B3: ["瞄准最远两人。", "分散两翼，半血后避开正面。", "split"],
};
function formation(kind) {
  const ally = (x, y) =>
    '<circle cx="' +
    x +
    '" cy="' +
    y +
    '" r="9" fill="#aed949" stroke="#376b1e" stroke-width="2.7"/>';
  const foe = (x, y) =>
    '<circle cx="' +
    x +
    '" cy="' +
    y +
    '" r="11" fill="#ce4923" stroke="#a62912" stroke-width="2"/>';
  const arrow = (x, y, end) =>
    '<path d="M' +
    x +
    " " +
    y +
    "H" +
    end +
    'm-14 -9 14 9-14 9" stroke="#d9491c" stroke-linejoin="round" stroke-linecap="round" fill="none" stroke-width="5"/>';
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
function bounty(code, back) {
  const foe = world(g).monsters[code];
  const [action, tip, kind] = battleTips[code];
  const original = g.map === 1 && code === "S1";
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
      '<div class="wantedTip">每' +
      PERIOD[code] +
      "秒" +
      action +
      "<br>" +
      tip +
      "</div>" +
      formation(kind);
  transition("vBounty");
  modal(
    "悬赏 · " + foe.name + " · " + Omen[code],
    page +
      btn(
        "敌情",
        () => waveList(() => bounty(code, back)),
        "wantedIntel",
        "查看首领和随从",
      ) +
      btn(
        "",
        () => (mode === "camp" ? close() : visit("camp")),
        "artConfirm",
        "去整备",
      ),
    () => {
      lastPage = pages[mode];
      back();
    },
    "folio bountyFolio",
  );
}


// ui/path.js
// 绘制关卡路线，处理定位、选关和演练设置。
// The meadow panorama is the original five-stop illustration. All other points
// are measured on each world's own 440 × 3504 road painting, bottom to top.
const firstMeadow = [
  [430, 1164],
  [753, 1006],
  [443, 730],
  [262, 562],
  [681, 428],
];

function routeKind(n) {
  if (browsingTest) return "test";
  if (n === 1) return "new";
  if (!lab && g?.map === trialMap && g.stage === n) return "continue";
  return "practice";
}
function stageLabel(n) {
  return (
    "第 " +
    n +
    " 关 · " +
    (isBoss(n) ? "首领战" : [1, 2, 2, 3][(n - 1) % 5] + " 波交锋")
  );
}
function launchLabel(n) {
  return {
    new: "前往挑战",
    continue: "继续冒险",
    test: "前往挑战",
    practice: "演练此关",
  }[routeKind(n)];
}
function stageButton(n, [x, y], inset = false) {
  const boss = isBoss(n),
    done = (db.records[trialMap] || 0) >= n;
  const left = (100 * x) / (inset ? 941 : 440),
    top = (100 * y) / (inset ? 1672 : 3504);
  const classes = [
    "waypoint",
    boss ? "chief" : "",
    inset ? "printed" : "",
    left > 79 ? "reverseFlag" : "",
    done ? "cleared" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const seal = done ? '<i class="seal">' + svg("check") + "</i>" : "";
  return btn(
    `<span class="stageDigit${n > 9 ? " twoDigits" : ""}">${n}</span>` + seal,
    () => selectStage(n),
    classes,
    "第" + n + "关" + (boss ? "，首领战" : "") + (done ? "，已通过" : ""),
    `data-stage="${n}" aria-pressed="${n === trialStage}" style="left:${left}%;top:${top}%"`,
  );
}
function routePage() {
  const meadow = trialMap === 1,
    start = meadow ? 6 : 1;
  const intro = meadow
    ? '<div class="meadowStart">' +
      firstMeadow.map((p, i) => stageButton(i + 1, p, true)).join("") +
      "</div>"
    : "";
  const road = ROUTES[trialMap]
    .map((p, i) => stageButton(start + i, p))
    .join("");
  const title = WORLDS[trialMap].name;
  return `<div id="mapScroll" tabindex="0" aria-label="${title}，上下滑动选择第一至第三十关">
    <div class="roadRoll ${meadow ? "withMeadow" : ""}">
      ${intro}
      <div class="paintedRoad"><img alt="" src="art/road${trialMap}.webp" draggable="false">${road}</div>
    </div>
  </div>
  ${air(trialMap)}
  <div class="pathHeading">
    ${btn("", () => paint("map"), "mapReturn", "返回地图列表")}
    <h2>${title}</h2>
    ${btn("<span></span><b>30</b>", jumpRoad, "roadJump", "前往第30关")}
  </div>
  <div class="pathDock">
    ${btn(stageLabel(trialStage), () => locateStage(trialStage, true), "selectedStage", "定位已选关卡", 'aria-live="polite"')}
    ${btn(launchLabel(trialStage), startStage, "startStage")}
  </div>`;
}
function selectStage(n) {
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
    pos.top < frame.top + frame.height * 0.141 ||
    pos.bottom > frame.top + frame.height * 0.805
  )
    locateStage(n, true);
}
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
function jumpRoad() {
  // A shortcut to either end. Scrolling alone never changes the launch target.
  locateStage($("#mapScroll").scrollTop < 8 ? 1 : 30, true);
}
function bindRoad() {
  const scroll = $("#mapScroll"),
    jump = $(".roadJump");
  const sync = () => {
    const last = scroll.scrollTop < 8;
    if (trialMap === 1)
      scroll.classList.toggle(
        "atInn",
        scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop <= 1,
      );
    jump.classList.toggle("descending", last);
    jump.querySelector("b").textContent = last ? "1" : "30";
    jump.setAttribute("aria-label", last ? "前往第1关" : "前往第30关");
  };
  locateStage(trialStage);
  sync();
  scroll.addEventListener("scroll", sync, { passive: true });
  // Use native momentum for touch. Pointer capture begins only after a real
  // desktop drag, so clicking and dragging the same crest don't conflict.
  let drag = null;
  scroll.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button === 0)
      drag = { y: e.clientY, top: scroll.scrollTop, id: e.pointerId };
  });
  scroll.addEventListener("pointermove", (e) => {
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
  const end = (e) => {
    if (e.pointerId !== drag?.id) return;
    if (drag.active) gateClick = performance.now() + 100;
    drag = null;
  };
  scroll.addEventListener("pointerup", end);
  scroll.addEventListener("pointercancel", end);
  scroll.addEventListener("lostpointercapture", end);
}
function startStage() {
  const how = routeKind(trialStage);
  if (how === "new") return launch(false);
  if (how === "continue") return hub();
  trialSetup();
}
function trialSetup() {
  const n = trialStage,
    m = WORLDS[trialMap];
  actions.length = keep;
  const boss =
    n % 10 === 0
      ? enemyCard(trialMap, "B" + n / 10)
      : isBoss(n)
        ? "<p>小首领与两位随从</p>"
        : "";
  modal(
    "自由测试",
    `<h3>${m.name} · ${stageLabel(n)}</h3>${boss}
    <p>${INNS[chosenLodge]} · 演练使用独立队伍，不会改变旅程进度。</p>` +
      stack(
        lite("编号 · " + (draftSeed || "随机"), setTestSeed) +
          btn("适级队伍", () => launch(true)) +
          lite("满编三转", () => launch(true, true)),
      ),
  );
}


// ui/album.js
// 展示图鉴、技能详情、伙伴档案和旅程记录。
function skillButtons(p) {
  return (
    '<div class="wrap">' +
    skillList(p)
      .map((s, i) =>
        btn(
          skillArt(s.id, "14cqw") +
            "<small>" +
            (SK[s.id].type.startsWith("主动") ? "主动" : "被动") +
            "</small>" +
            "<small>Lv." +
            s.lv +
            "</small>",
          () => skillDetail(s.id, s.lv, () => detail(p), skillTier(p, s.id)),
          "mini skillIcon",
          SK[s.id].name,
        ),
      )
      .join("") +
    "</div>"
  );
}
function skillDetail(k, lv, back, t = 1) {
  let s = SK[k];
  modal(
    s.job + " · " + s.name,
    `<div class="profile">${skillArt(k, "25cqw")}<b>${s.type}　Lv.${lv}<small>${s.type.startsWith("主动") ? "射程 · " + s.range + "格" : "自动触发"}</small></b></div>
 <p>${s.texts ? "一转 · " : ""}${s.desc}</p><p class="soft">${s.note}</p>
 ${s.up ? `<h4>${s.up} · 30 级${t >= 2 ? "" : "（本职）"}</h4><p>${s.texts?.[1] || s.next}</p><h4>${s.final} · 50 级${t >= 3 ? "" : "（本职）"}</h4><p>${s.texts?.[2] || s.last}</p>` : ""}<small>以上为技能 Lv.1 基准，同名合并最高五级。每级伤害、治疗与护盾量加15%，增益类强度加8%。继承只取一转效果。</small>` +
      btn("返回", back),
    back,
  );
}
function historyView(run, back = close) {
  let list = (run.team || []).filter((p) => p && p.base && SK[idOf(p)]);
  modal(
    "冒险足迹",
    `<h3>${WORLDS[run.map || 1]?.name || "青草驿道"} · ${run.clear || 0} 关</h3>
    <p>${esc(run.date || run.when || "")}　${INNS[run.lodge] || ""}　击败 ${run.kills || 0} 次</p>` +
      list
        .map((p) =>
          typeof p === "object"
            ? `<div class="pair">${hero(p, "13cqw")}<div>${sn(p)} · ${role(p)}<small>Lv.${p.lv}　击败 ${p.kills}　伤害 ${p.dmg}</small></div></div>`
            : announce(p),
        )
        .join("") +
      (run.rare || [])
        .map(
          (c) =>
            '<div class="miniGrid">' +
            c.map((s) => "<div>" + hero({ s }, "7cqw") + "</div>").join("") +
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
];
const albumKinds = ["", "", "items", "monsters", "talents", "jobs"];

function album() {
  return (
    backArt("bookcase") +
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
    albumTitles
      .map((name, i) =>
        positioned(
          "<span>" + name + "</span>",
          () => catalog(i),
          name,
          i % 2 ? 72 : 28,
          [33.2, 57.7, 81.6][i >> 1],
          43,
          22,
          "bookTab",
        ),
      )
      .join("")
  );
}
const jobKeys = Object.keys(SK).flatMap((k) =>
  SK[k].up ? [k, k + "-2", k + "-3"] : [k],
);
const pageSize = 9;
const catalogIds = [
  seq(8),
  null,
  seq(120).map((i) => i + 1),
  WORLDS.slice(1).flatMap((m, i) =>
    Object.keys(m.monsters).map((k) => i + 1 + "/" + k),
  ),
  seq(103).map((i) => i + 1),
  jobKeys,
];
function talentImage(index, size) {
  return `<span class="talentArt" aria-hidden="true" style="width:${size};background-position:${(index % 5) * 25}% ${Math.floor(index / 5) * 25}%"></span>`;
}
function catalogEntry(section, id) {
  const known =
    section === 0
      ? !!db.dex[id]
      : section === 1 || db.found[albumKinds[section]].includes(id);
  let name,
    caption = "",
    image,
    description = "";
  switch (section) {
    case 0:
      name = SPEC[id];
      image = (h) => hero({ s: id }, h);
      break;
    case 1: {
      const m = WORLDS[id.map || 1] || WORLDS[1];
      name = m.name;
      caption = "第 " + (id.clear || 0) + " 关";
      const leader = (id.team || [])
        .filter((p) => p?.base && p.on)
        .sort((a, b) => b.dmg - a.dmg)[0];
      const record = db.journal.indexOf(id) + 1;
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
      image = (h) => itemIcon(id, h);
      description = `<p>${item.desc}</p><h4>旅行商人</h4><p>售价 ${gold(PRICE[item.q])}</p>`;
      break;
    }
    case 3: {
      let [map, key] = id.split("/"),
        w = WORLDS[map],
        e = w.monsters[key];
      name = e.name;
      caption = w.name;
      image = (h) => mob(key, h, +map);
      description =
        `<h4>${e.kind} · 行动方式</h4><p>${e.desc}</p>` +
        (e.area && e.area !== "无"
          ? "<h4>首领场地</h4><p>" + e.area + "</p>"
          : "") +
        `<p class="soft">生命系数 ×${e.hp}　攻击系数 ×${e.atk}</p>`;
      break;
    }
    case 4: {
      let talent = TAL[id];
      name = talent.name;
      image = (h) => art("t" + id, h, talent.name);
      caption = talent.q;
      description = "<h4>天赋效果</h4><p>" + talent.desc + "</p>";
      break;
    }
    case 5: {
      const [key, level] = id.split("-"),
        skill = SK[key],
        stage = level ? +level : skill.up ? 1 : 0;
      name = [skill.job, skill.job, skill.up, skill.final][stage];
      caption = ["基础", "一转", "二转", "三转"][stage];
      image = (h) => badge(id, h);
      description =
        (stage
          ? `<p>${SK[key[0] + "0"].job} → ${skill.job} → ${skill.up} → ${skill.final}</p>
         <p>${skill.ai}</p><p class="soft">弱点 · ${skill.weak}</p>`
          : "") +
        (skill.passive
          ? `<h4>${skill.passive.name} · 被动</h4><p>${skill.passive.texts[stage - 1]}</p>`
          : "") +
        `<h4>${skill.name} · ${skill.type}</h4><p>射程 · ${skill.range}</p><p>${skill.texts?.[stage - 1] || skill.desc}</p><p class="soft">${skill.note}</p>` +
        (skill.up
          ? `<h4>30 级 · ${skill.up}</h4><p>${skill.next}</p>
          <h4>50 级 · ${skill.final}</h4><p>${skill.last}</p>
          <small>二转和三转强化只对本职技能生效。</small>`
          : "");
      break;
    }
  }
  return { known, name, caption, image, description };
}
function catalogDetail(section, id, entry, back) {
  if (section === 0) return partnerPage(id, back);
  if (section === 1) return historyView(id, back);
  const { known, name, caption, image, description } = entry;
  modal(
    name,
    `<div class="specimen">${image("32cqw")}
      <p>${caption} · ${known ? "已点亮" : "未点亮"}</p></div>` +
      description +
      btn("返回图鉴", back),
    back,
    "dexDetail",
  );
}
function catalog(section, index = 0, cue = "", map = 0) {
  const ids =
    section === 1
      ? db.journal
      : section === 3 && map
        ? catalogIds[3].filter((id) => id.startsWith(map + "/"))
        : catalogIds[section];
  const total = Math.max(1, Math.ceil(ids.length / pageSize));
  index = clamp(index, 0, total - 1);
  const back = () => catalog(section, index, "unleaf", map);
  const go = (i) => () =>
    catalog(section, i, i < index ? "unleaf" : "leaf", map);
  // Discard closures for the previous sheet while retaining the album's six tabs.
  actions.length = keep;
  const entries = ids.slice(index * pageSize, (index + 1) * pageSize);
  const tiles = entries.map((id, i) => {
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
      `<span class="thumbPic">${image("100%")}</span>
       <span class="thumbName ${text}">${name}</span>
       ${
         section === 1
           ? "<small>" + caption + " · " + state + "</small>"
           : section === 3 || section === 5
             ? "<small>" + caption + "</small>"
             : ""
       }
       ${known && section !== 1 ? '<i class="seal">' + svg("check") + "</i>" : ""}`,
      () => catalogDetail(section, id, entry, back),
      "thumb" + (known ? " known" : ""),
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
      : "已点亮 " +
        (section === 0
          ? ids.filter((id) => db.dex[id]).length
          : map
            ? ids.filter((id) => db.found.monsters.includes(id)).length
            : db.found[albumKinds[section]].length) +
        " / " +
        ids.length;
  const filter =
    section === 3
      ? btn(
          (map ? WORLDS[map].name : "全部地图") + ' <i aria-hidden="true"></i>',
          () =>
            modal(
              "按地图查看",
              stack(
                [0, ...seq(10).map((i) => i + 1)]
                  .map((i) =>
                    lite(
                      (i === map ? "✓ " : "") +
                        (i ? WORLDS[i].name : "全部地图"),
                      () => catalog(section, 0, "leaf", i),
                    ),
                  )
                  .join(""),
              ),
              back,
            ),
          "mapFilter",
          "按地图查看",
        )
      : "";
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
  const panel = $(".catalog");
  const exit = panel.querySelector?.("header button");
  if (exit) exit.setAttribute("aria-label", "返回纪念册");
  const grid = $(".dexGrid");
  let origin;
  grid.addEventListener("pointerdown", (e) => {
    if (e.isPrimary && e.button === 0) origin = { x: e.clientX, y: e.clientY };
  });
  grid.addEventListener("pointercancel", () => {
    origin = null;
  });
  grid.addEventListener("pointerup", (e) => {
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

function partnerPage(s, back) {
  let a = db.dex[s],
    list = [...POOL[s]].map((c) => ({ s, base: c + "0" }));
  if (s === 7) list.push({ s, base: "K0", path: "K2" });
  modal(
    SPEC[s] + " · 伙伴图鉴",
    `<div class="row">${list.map((p) => '<div class="center">' + hero(p, "24cqw") + "<small>" + (p.s === 7 ? (p.path ? "暮雾使" : "暖阳使") : role(p)) + "</small></div>").join("")}</div><p>${RACIAL[s]}</p>` +
      (a
        ? "<p>初遇 · " +
          (WORLDS[a.map]?.name || "青草驿道") +
          " 第 " +
          (a.first || 1) +
          " 关<br>最高品质 · " +
          Q[a.q] +
          "</p><p>已发现路线 · " +
          (a.paths
            .map((k) => SK[k]?.job)
            .filter(Boolean)
            .join("、") || "等待一转") +
          "</p>" +
          stack(
            '<h4>掌握过的技能</h4><div class="wrap">' +
              a.skills
                .filter((k) => SK[k])
                .map((k) =>
                  btn(
                    skillArt(k, "12cqw"),
                    () => skillDetail(k, 1, () => partnerPage(s, back)),
                    "mini",
                    SK[k].name,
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
function decorate() {
  if (lab) return note("请退出自由测试后再收藏装饰");
  modal(
    "纪念册装饰",
    `<p>已收集 ${leaf(db.leaves)}　装饰只改变纪念册飘落的花叶。</p>` +
      stack(
        motifs
          .map((title, i) => {
            let price = i * 4,
              owned = !i || db.motifs?.includes(i);
            return btn(
              title +
                ((db.motif || 0) === i
                  ? " · 使用中"
                  : owned
                    ? " · 已收藏"
                    : " · " + leaf(price)),
              () => {
                if (!owned && db.leaves < price) return note("纪念叶不足");
                if (!owned)
                  return ask(
                    "收藏" + title,
                    "花费 " + price + " 片纪念叶，永久解锁。",
                    "收藏",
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


// ui/lab.js
// 提供演练中的伙伴招募、选择和调整工具。
// Sandbox commands only modify the detached expedition.
function trialTools() {
  if (!lab) return;
  modal(
    "演练工具",
    stack(
      "<small>仅在本次自由测试生效，离开时恢复旅程。</small>" +
        line(
          btn("切换关卡", () => openMaps(true)),
          lite("退出测试", leaveTrial),
        ) +
        line(
          lite("添加道具", () =>
            selectLab(
              "道具",
              seq(120).map((i) => i + 1),
              itemInfo,
              (n) => selectItem(n, (rep, s) => acquire(g, n, rep, s)),
            ),
          ),
          lite("添加伙伴", () => trialRecruit()),
        ) +
        line(
          lite("指定奇遇", () =>
            selectLab(
              "奇遇",
              seq(10),
              (n) => world(g).events[n][0],
              (n) => {
                g.events = [];
                prepareEvent(g);
                g.event = n;
                g.events = [n];
                visit("event");
              },
            ),
          ),
          lite("旅行商人", () => {
            g.gold += 100;
            g.refresh = 0;
            g.pending = "shop";
            shopRoll(g);
            visit("shop");
          }),
        ) +
        line(
          lite("三次摇铃", () => {
            g.round = [];
            g.left = 3;
            g.wins = 0;
            g.spHit = false;
            g.firstRare = false;
            g.lucky = false;
            g.free = false;
            g.special = false;
            visit("inn");
          }),
          lite("特殊召唤", () => {
            g.round = [];
            g.lucky = g.free = g.spHit = false;
            g.special = true;
            g.left = 0;
            visit("inn");
          }),
        ) +
        "<h4>调整职业、技能、等级或天赋</h4>" +
        roster(g.team, trialHero),
    ),
  );
}
function selectLab(name, arr, describe, pickOne, back = trialTools) {
  modal(
    name,
    stack(
      arr.map((k) => btn(describe(k), () => pickOne(k), "option")).join(""),
    ),
    back,
  );
}
function trialRecruit() {
  let jobs = POOL.flatMap((v, s) => [...v].map((k) => ({ s, base: k + "0" })));
  selectLab(
    "添加伙伴",
    jobs,
    (p) => hero(p, "13cqw") + SPEC[p.s] + " · " + SK[p.base].job,
    (p) => {
      makeHero(g, p.s, 4, 10, p.base, "演练招募");
      g.undo = null;
      visit("camp");
    },
  );
}
function trialHero(p) {
  const apply = (fn) => {
    if (lab) {
      g.undo = null;
      fn();
      visit("camp");
    }
  };
  modal(
    esc(p.name) + " · " + role(p),
    stack(
      line(
        ...[1, 10, 30, 50, 100].map((l) =>
          btn(
            "Lv." + l,
            () =>
              apply(() => {
                p.lv = l;
                if (l < 10) {
                  p.path = null;
                  p.skills = [{ id: p.base, lv: 1 }];
                }
              }),
            "mini",
          ),
        ),
      ) +
        line(
          ...pathOptions(p).map((k) =>
            lite(SK[k].job, () =>
              apply(() => {
                p.path = null;
                p.lv = Math.max(10, p.lv);
                p.skills = [{ id: p.base, lv: 1 }];
                advance(p, k);
              }),
            ),
          ),
        ) +
        line(
          lite("加技能", () =>
            selectLab(
              "学习技能",
              Object.keys(SK).flatMap((k) =>
                SK[k].passive ? [k, k + "p"] : [k],
              ),
              (k) =>
                skillArt(k, "12cqw") +
                (SK[k].type.startsWith("主动") ? "主动 · " : "被动 · ") +
                SK[k].name,
              (k) =>
                apply(() => {
                  p.q = 4;
                  if (k === passiveId(p)) {
                    p.passiveLv = 5;
                    return;
                  }
                  let s = p.skills.find((x) => x.id === k);
                  if (s) s.lv = 5;
                  else {
                    if (p.skills.length === 5) p.skills.pop();
                    p.skills.push({ id: k, lv: 5 });
                  }
                }),
            ),
          ),
          lite("清空继承", () => apply(() => (p.skills.length = 1))),
        ) +
        lite("选择天赋", () =>
          selectLab(
            "天赋",
            seq(103).map((i) => i + 1),
            (n) => TAL[n].name + " · " + TAL[n].desc,
            (n) => apply(() => (p.tal = n)),
          ),
        ),
    ),
    trialTools,
  );
}


// ui/bell.js
// 处理旅店摇铃召唤、结果存档和九扇窗的揭晓动画。
function inn() {
  let r = nextRoll(g),
    title =
      {
        first: "初次集结 · 三位伙伴",
        boss: "特殊召唤 · 额外一次",
        normal: "普通召唤 · 余 " + g.left + " 次",
        free: "普通召唤 · 免费一次",
      }[r] || "本轮召唤结束";
  return (
    backArt("ring") +
    air() +
    dismiss(previousPage) +
    positioned(
      "",
      r ? () => ring() : null,
      "摇铃",
      50,
      32,
      64,
      49,
      "hanging",
      'id="bell"',
    ) +
    `<div class="rollBar"><h3>${title}</h3>${r ? btn("摇铃召唤", () => ring()) : g.lucky ? rewardBtn("lucky", "保底召唤") : btn("进入整备", afterSummons)}${line(
      lite("召唤概率", () => odds(r === "boss")),
      lite(
        g.board ? "上次结果" : "回到旅店",
        g.board ? () => explain(g.board) : hub,
      ),
    )}</div>`
  );
}
const rewardCues = ["reward", "rare", "epic", "legend", "dream"];
const bestQuality = (r) => Math.max(-1, ...r.got.map((p) => p.q));
function stardust(n) {
  return (
    '<div class="starField" aria-hidden="true">' +
    seq(n)
      .map(
        (i) =>
          `<i style="left:${4 + ((i * 37) % 92)}%;top:${6 + ((i * 29) % 83)}%;--size:${1.5 + (i % 4) * 0.73}cqw;animation-delay:${-i * 0.173}s"></i>`,
      )
      .join("") +
    "</div>"
  );
}
function specialTitle() {
  return (
    backArt("ring") +
    '<div class="specialIntro"><div class="giftRays"></div>' +
    stardust(24) +
    '<div class="giftRibbon"><span>首领赠礼</span><strong>特殊召唤</strong><small>额外一次 · 五格传奇，六格起梦幻</small></div></div>'
  );
}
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
            (i) =>
              `<i style="left:${(i * 37) % 99}%;animation-delay:${-i * 0.32}s;--h:${(i * 41) % 360}"></i>`,
          )
          .join("") +
        "</div>"
      : "";
  return `<div class="ceremony rank${q}">${rays}${halo}${stardust(count)}${confetti}<div class="rarityTitle">${crown}${r.jackpot ? "九窗同心 · 八位梦幻" : Q[q] + "伙伴"}</div></div>`;
}
function revealNames(r) {
  if (r.jackpot) return "<div>九窗同心 · 八位梦幻伙伴</div>";
  return r.got
    .map(
      (p) =>
        `<span class="rarityName">${sn(p)} · ${role(p)} <b class="q${p.q}">${Q[p.q]}</b></span>`,
    )
    .join("");
}

// The roll is committed before any frames. An interrupted reveal never rerolls.
function ring(bonus = false) {
  if (anim || !["inn", "roll"].includes(mode)) return;
  clearTimeout(gate);

  if (g.newStar && nextRoll(g) === "normal" && !bonus) {
    return chooseSpecies(1, ([s]) => {
      g.newStar = false;
      g.star = s;
      g.undo = null;
      close();
      ring();
    });
  }
  let old = g.phase;
  g.phase = "inn";
  let r = roll(g, bonus);
  if (!r) {
    g.phase = old;
    return;
  }
  g.phase = "roll";
  g.lucky = !!g.lucky;
  memorize();
  save();
  anim = 1;
  view.className = "sequence";
  view.inert = false;
  layer.innerHTML = "";
  let speed = reduce() ? 0.025 : db.fast ? 0.35 : 1;
  const special = r.kind === "boss",
    q = bestQuality(r);
  const cue = q < 0 ? "blank" : rewardCues[q];
  Mixer.preload([cue, "portal"]);
  const run = g;
  function openWindows() {
    if (g !== run || !anim || g.board !== r) return;
    if (document.hidden) {
      gate = setTimeout(openWindows, 220);
      return;
    }
    transition("vWink");
    const beats = windowBeats(speed);
    view.innerHTML =
      backArt("windows") +
      (special ? '<b class="giftTag">特殊召唤</b>' : "") +
      windows(r, beats);
    gate = setTimeout(() => {
      if (g !== run || !anim || g.board !== r) return;
      if (document.hidden) {
        gate = setTimeout(openWindows, 220);
        return;
      }
      sound("pop");
      gate = setTimeout(() => {
        if (g !== run || !anim || g.board !== r) return;
        paint("roll");
        sound(cue);
      }, beats.end - beats.pop);
    }, beats.pop);
  }
  if (special) {
    view.innerHTML = specialTitle();
    transition("vSpecial");
  } else {
    view.innerHTML = backArt("ring") + air();
    transition("vIntro");
  }
  gate = setTimeout(
    openWindows,
    special ? (db.fast || reduce() ? 950 : 1610) : 430 * speed,
  );
}

// Animation randomness never advances the saved board / combat streams.
function windowBeats(speed, rand = Math.random) {
  const picks = seq(9),
    cells = [];
  let start = 55,
    peek = 0,
    end = 0,
    pop = Infinity;
  while (picks.length) {
    const i = picks.splice(Math.floor(rand() * picks.length), 1)[0];
    const hinge = 220 + rand() * 400;
    peek = Math.max(start + hinge + 25, peek + 75 + rand() * 80);
    const duration = 350 + rand() * 340;
    cells[i] = [start, hinge, peek, duration].map((x) => Math.round(x * speed));
    pop = Math.min(pop, cells[i][2]);
    end = Math.max(end, cells[i][2] + cells[i][3]);
    start += 95 + rand() * 84;
  }
  return { cells, end: end + Math.round(25 * speed), pop };
}
function windows(r, beats) {
  const hit = new Set(r.lines.flat());
  const x = (i) => [18, 50, 82][i % 3],
    y = (i) => [24.2, 49.4, 74.3][Math.floor(i / 3)];
  const lit = !beats && hit.size;
  const panes = r.board
    .map((s, i) => {
      const [delay, hinge, peek, rise] = beats?.cells[i] || [0, 0, 0, 0];
      return `<div class="window ${beats ? "opening" : "opened"} ${lit ? (hit.has(i) ? "spotlit" : "shaded") : ""}" style="left:${x(i)}%;top:${y(i)}%;--delay:${delay}ms;--time:${hinge}ms;--peek:${peek}ms;--rise:${rise}ms">${art("p" + s, "115%", SPEC[s])}${beats ? "<i></i><i></i>" : ""}</div>`;
    })
    .join("");
  const beams = lit
    ? '<svg class="links" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' +
      r.lines
        .map(
          (line) =>
            '<polyline points="' +
            line.map((i) => x(i) + "," + y(i)).join(" ") +
            '"/>',
        )
        .join("") +
      "</svg>"
    : "";
  return panes + beams;
}
function drawResult() {
  const r = g.board,
    again = nextRoll(g);
  const label = {
    first: "初次集结",
    boss: "特殊召唤",
    normal: "普通召唤",
    free: "免费召唤",
    lucky: "保底召唤",
  }[r.kind];
  const next =
    again === "boss"
      ? "首领赠礼 · 特殊召唤"
      : again === "free"
        ? "免费召唤"
        : again
          ? "下一次召唤 · 余 " + g.left + " 次"
          : g.farewell
            ? "旅途留念"
            : "进入整备";
  function advanceBoard() {
    if (mode !== "roll" || g.board !== r || anim) return;
    if (again) ring();
    else afterSummons();
  }
  const title = r.got.length
    ? rewardArt(r)
    : '<b class="giftTag">' + label + " · 未连线</b>";
  const receipt = r.got.length
    ? r.jackpot
      ? "九窗同心 · 八位梦幻"
      : r.got
          .map(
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
    : g.lucky
      ? "整备时可选保底召唤"
      : "风铃轻响，等下一位伙伴";
  return (
    backArt("windows") +
    title +
    windows(r) +
    '<div class="peekBanner"><span>' +
    label +
    (r.lines.length ? " · " + r.lines.length + "条连线" : "") +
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
        lite("查看连线", () => explain(r)) +
        (g.lucky ? lite("保底召唤", () => reward("lucky")) : "") +
        "</div>"
      : "")
  );
}


// ui/arena.js
// 控制开战、绘制、暂停、重放和战斗结束后的界面流程。
function beginFight() {
  if (remindSummons()) return;
  if (g.pending === "event") return visit("event");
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
function replay() {
  if (!g.replay) return;
  replaying = true;
  pause = false;
  b = copy(g.replay);
  paint("battle");
}
function endFight() {
  if (mode !== "battle") return;
  cancelAnimationFrame(raf);
  pause = false;
  if (replaying) {
    replaying = false;
    b = g.battle;
    paint();
    return;
  }
  for (let u of b.units) if (u.enemy) found("monsters", g.map + "/" + u.code);
  let celebrate = false;
  if (b.result === "win") {
    if (win(g, b.units)) {
      celebrate = true;
      if (!lab) {
        if (g.stage === 30) g.firstClear = !(db.records[g.map] >= 30);
        db.records[g.map] = Math.max(
          db.records[g.map] || 0,
          Math.min(g.stage, 30),
        );
        db.best = Math.max(db.best, g.stage);
      }
      memorize();
    }
  } else {
    g.phase = "fail";
    sound("defeat");
  }
  paint(undefined, celebrate);
}
function arena() {
  pause = false;
  return (
    backArt("map" + g.map) +
    air() +
    `<div class="battleHead"><h2>${replaying ? "回放" : isBoss(g.stage) ? "首领战" : "第 " + g.stage + " 关"}</h2><div id="waves"></div>${
      btn(
        db.speed + "×",
        () => {
          db.speed = db.speed === 2 ? 1 : 2;
          $("#speed").textContent = db.speed + "×";
          save();
        },
        "arc",
        "切换战斗速度",
        'id="speed"',
      ) + arc(svg("pause"), pauseArena, "暂停")
    }</div>
 <div id="bossBar"></div><canvas id="stage" width="900" height="1560" aria-label="实时自动战斗"></canvas><div class="fightBottom">${icon(4, "1.2em")}<strong id="count">自动战斗</strong>${icon(4, "1.2em")}</div>`
  );
}
function pauseArena() {
  if (mode !== "battle" || !b || b.result) return;
  pause = true;
  save();
  modal(
    replaying ? "回放暂停" : "战斗暂停",
    `<p>${locationTitle()} · 第 ${b.wave} 波 · ${(b.t / 20).toFixed(1)} 秒</p>` +
      stack(
        btn("继续", () => {
          pause = false;
          close();
        }) +
          lite("当前战报", () =>
            modal(
              "当前战报",
              charts(b.units.filter((x) => !x.enemy)),
              pauseArena,
            ),
          ) +
          (replaying
            ? lite("退出回放", endFight)
            : lite("撤退", () =>
                ask(
                  "确认撤退",
                  "撤退后可以选择重新整备或结束旅程。",
                  "撤退",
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
function startArena() {
  Mixer.preload([
    "warn",
    "dodge",
    "down",
    "hit",
    ...live(b, false).flatMap((u) => [
      attackCue(u),
      ...skillList(u).map((k) => "fx_" + k.id.slice(0, 2)),
    ]),
  ]);
  const canvas = $("#stage"),
    c = canvas.getContext("2d"),
    calm = reduce();
  let last = performance.now(),
    acc = 0,
    doneAt = 0,
    shake = 0,
    started = false;
  const X = (v) => v.x * 100,
    Y = (v) => 296 + v.y * 94,
    pt = (v) => [X(v), Y(v)];
  const text = (s, x, y, color, size = 28) => {
    c.save();
    c.textAlign = "center";
    c.font = size + "px TailBrush, KaiTi, serif";
    c.strokeStyle = "#fff7dc";
    c.lineWidth = 7;
    c.lineJoin = "round";
    c.strokeText(s, x, y);
    c.fillStyle = color;
    c.fillText(s, x, y);
    c.restore();
  };
  const assets = [
    ...b.units.filter((u) => !u.enemy).map((p) => picture(portrait(p))),
    ...[...new Set([...b.waves.flat(), "E01"])].map((k) =>
      picture(enemyPicture(b.map, k)),
    ),
  ];
  const readyBy = last + 1900;
  let lastSave = b.t;
  function warn(w, t) {
    let [x, y] = pt(w.a),
      [xx, yy] = pt(w.z),
      k = w.code;
    c.save();
    c.fillStyle =
      "rgba(236,65,31," +
      (0.16 + 0.24 * clamp(1 - (w.due - t) / 20, 0, 1)) +
      ")";
    c.strokeStyle = "#c54423";
    c.lineWidth = 5;
    c.setLineDash([10, 9]);
    if (w.width) {
      c.translate(x, y);
      c.rotate(Math.atan2(yy - y, xx - x));
      let len = Math.hypot(xx - x, yy - y),
        h = w.width * 48;
      c.fillRect(0, -h, len, 2 * h);
      c.strokeRect(0, -h, len, 2 * h);
      c.setLineDash([]);
      c.strokeStyle = "#fff3c4";
      c.lineWidth = 10;
      for (let i = 70; i < len; i += 106) {
        c.beginPath();
        c.moveTo(i, -22);
        c.lineTo(i + 26, 0);
        c.lineTo(i, 22);
        c.stroke();
      }
    } else if (w.r) {
      c.beginPath();
      c.arc(xx, yy, w.r * 96, 0, 7);
      c.fill();
      c.stroke();
    }
    c.restore();
    if (w === b.warnings[0])
      text(
        k === "path" ? FIELD_NAMES[b.map] : Omen[k] || "警戒",
        450,
        264,
        "#ad311d",
        34,
      );
  }
  function actor(u, t) {
    let x = X(u),
      y = Y(u),
      w = 1.25 * (u.big ? 186 : u.boss ? 162 : u.enemy ? 99 : 103),
      enemy = u.enemy,
      v = fetchU(b, u.target),
      flip = v && v.x < u.x ? -1 : 1;
    let fall = u.hp ? 0 : clamp((t - u.died) / 9, 0, 1);
    if (!u.hp && (!u.died || fall >= 1)) {
      if (u.revive)
        text("归队 " + Math.ceil((u.revive - t) / 20), x, y, "#009575");
      return;
    }
    let a = t - (u.strike ?? -20),
      run = u.moving ? Math.sin(t * 0.8 + u.id) : 0,
      breathe = calm ? 0 : Math.sin(t * 0.22 + u.id);
    let lunge = a < 6 ? Math.sin((a * Math.PI) / 6) : 0,
      hitFlash = Math.max(0, 1 - (t - (u.lastHit ?? -20)) / 4);
    if (!calm && v) {
      x += lunge * (X(v) - x) * 0.19 - hitFlash * flip * 11;
      y += lunge * (Y(v) - y) * 0.12;
    }
    x = clamp(x, w * 0.51, 900 - w * 0.51);
    if (u.airborne > t && !calm)
      y -= 70 * Math.sin((Math.PI * (u.airborne - t)) / 10);
    c.fillStyle = "#62471141";
    c.beginPath();
    c.ellipse(x, y + 1, 0.37 * w, 0.073 * w, 0, 0, 7);
    c.fill();
    if (guard(u) > 0) {
      c.fillStyle = "rgba(255,230,93,.27)";
      c.strokeStyle = "#ffa326";
      c.lineWidth = 4;
      c.beginPath();
      c.arc(x, y - w * 0.43, w * 0.57, 0, 7);
      c.fill();
      c.stroke();
    }
    let image = picture(enemy ? enemyPicture(b.map, u.code) : portrait(u));
    if (image.naturalWidth) {
      c.save();
      c.translate(x, y - (calm ? 0 : Math.abs(run) * 9));
      c.scale(flip, 1);
      c.rotate(
        calm
          ? 0
          : run * 0.11 +
              lunge * 0.32 -
              hitFlash * 0.17 +
              fall * 1.2 +
              (u.casting ? -0.17 : 0),
      );
      c.globalAlpha = (1 - fall) * (u.hidden > t || u.stealth > t ? 0.33 : 1);
      let h = w * (1 + 0.024 * breathe + (calm ? 0 : lunge * 0.08)),
        width = (h * image.naturalWidth) / image.naturalHeight;
      c.drawImage(image, -width / 2, -h, width, h);
      if (hitFlash > 0.25 && !calm) {
        c.globalCompositeOperation = "lighter";
        c.globalAlpha = 0.64 * hitFlash;
        c.drawImage(image, -width / 2, -h, width, h);
      }
      c.restore();
    } else text(u.name, x, y - 40, "#733318", 20);
    if (fall) return;
    let len = u.boss ? 140 : 76,
      h = y - w - 18;
    c.fillStyle = "#583d25";
    c.beginPath();
    (c.roundRect || c.rect).call(c, x - len / 2 - 3, h - 3, len + 6, 16, 7);
    c.fill();
    c.fillStyle = enemy ? "#fc5e40" : "#a2e853";
    c.fillRect(x - len / 2, h, len * ratio(u), 10);
    if (guard(u)) {
      c.fillStyle = "#ffce48";
      c.fillRect(x - len / 2, h - 6, (len * guard(u)) / u.max, 5);
    }
  }

  function spell(z, x, y, xx, yy, p) {
    const tint = {
      wave: "#39dfef",
      pierce: "#80fcbe",
      blade: "#ffcb47",
      venom: "#98c93c",
      bolt: "#72ccff",
      throw: "#ff9e56",
      dawn: "#ffd461",
      night: "#b96cee",
      whirl: "#ffb036",
      roar: "#e26436",
      hymn: "#4cc786",
      meteor: "#ff642c",
      snow: "#5fd2ff",
      volley: "#ffc042",
      mist: "#9960d1",
      curse: "#984ac0",
      bless: "#ffcd32",
      poison: "#83ca42",
      burn: "#f6421c",
      frost: "#66dfff",
      heal: "#6adca5",
      shield: "#ffbd56",
    }[z.k];
    if (!tint || p < 0) return false;
    const area = typeof z.text === "number",
      radius = area ? z.text * 97 : 78;
    c.save();
    c.translate(x, y);
    c.lineCap = "round";
    c.lineJoin = "round";
    c.lineWidth = 6;
    c.strokeStyle = tint;
    if (["wave", "pierce", "blade", "bolt", "venom", "throw"].includes(z.k)) {
      c.rotate(Math.atan2(yy - y, xx - x));
      const length = Math.hypot(xx - x, yy - y),
        h = z.k === "wave" ? 49 : z.k === "blade" ? 33 : 17;
      let head = length * Math.min(p * 2.4, 1),
        tail = Math.max(head - 410, 0);
      const beam = c.createLinearGradient(tail, 0, head, 0);
      beam.addColorStop(0, tint + "00");
      beam.addColorStop(0.75, tint + "bb");
      beam.addColorStop(1, "#fffdda");
      c.strokeStyle = beam;
      c.lineWidth = h;
      c.beginPath();
      c.moveTo(tail, 0);
      if (z.k === "bolt")
        for (let j = 1; j < 12; j++)
          c.lineTo(tail + ((head - tail) * j) / 12, Math.sin(j * 22.9) * 22);
      c.lineTo(head, 0);
      c.stroke();
      c.lineWidth = h * 0.25;
      c.strokeStyle = "#fffad4";
      c.stroke();
      c.beginPath();
      c.arc(head - h * 1.3, 0, 1.8 * h, -1.17, 1.17);
      c.stroke();
    } else {
      const r = radius * (calm ? 0.92 : 1 - Math.pow(1 - p, 3)),
        arc = ["dawn", "night"].includes(z.k);
      const grad = c.createRadialGradient(0, 0, 0, 0, 0, Math.max(1, r));
      grad.addColorStop(0, "#fffbda55");
      grad.addColorStop(0.76, tint + "12");
      grad.addColorStop(1, tint + "6c");
      if (arc) c.rotate(Math.atan2(yy - y, xx - x));
      c.beginPath();
      if (arc) c.moveTo(0, 0);
      c.arc(0, 0, r, arc ? -1.04 : 0, arc ? 1.04 : Math.PI * 2);
      c.fillStyle = grad;
      c.fill();
      c.stroke();
      if (!calm) {
        const rain = ["meteor", "snow", "volley"].includes(z.k);
        for (let i = 0; i < (area ? 16 : 7); i++) {
          c.save();
          const a = arc
            ? -0.98 + (1.96 * i) / 15
            : i * 2.39996 + z.t * 0.15 + p;
          const dist = r * (0.48 + (i % 5) * 0.13);
          c.translate(Math.cos(a) * dist, Math.sin(a) * dist);
          c.fillStyle = i % 2 ? tint : "#fffcd9";
          c.strokeStyle = c.fillStyle;
          if (rain) {
            c.rotate(0.29);
            c.translate(0, -210 * (1 - p));
            c.beginPath();
            c.moveTo(0, 0);
            c.lineTo(0, z.k === "snow" ? -9 : -81);
            c.lineWidth = z.k === "meteor" ? 12 : 5;
            c.stroke();
            c.beginPath();
            c.arc(0, 0, z.k === "meteor" ? 13 : 6, 0, 7);
            c.fill();
          } else {
            c.rotate(a + Math.PI / 2);
            c.beginPath();
            c.moveTo(-5, 0);
            c.lineTo(0, -18);
            c.lineTo(5, 0);
            c.lineTo(0, 18);
            c.fill();
          }
          c.restore();
        }
      }
    }
    c.restore();
    return area || !z.text;
  }

  function particle(z, t) {
    let x = X(z),
      y = Y(z) - 74,
      xx = z.dx * 100,
      yy = z.dy * 94 + 225,
      p = (t - z.t) / z.len;
    c.save();
    c.globalAlpha = clamp((1 - p) * 2, 0, 1);
    if (spell(z, x, y, xx, yy, p)) {
      c.restore();
      return;
    }
    if (["spark", "slash", "arrow"].includes(z.k)) {
      c.translate(x + (xx - x) * p, y + (yy - y) * p);
      c.rotate(Math.atan2(yy - y, xx - x));
      c.scale(1.46, 1.46);
      c.strokeStyle = z.k === "spark" ? "#b968e8" : "#d58521";
      c.lineWidth = 10;
      c.lineCap = "round";
      c.beginPath();
      if (z.k === "slash") c.arc(-30, 0, 52, -1.2, 1.2);
      else {
        c.moveTo(-41, 0);
        c.lineTo(0, 0);
        c.lineTo(-14, 9);
        c.moveTo(0, 0);
        c.lineTo(-14, -9);
      }
      c.stroke();
      c.lineWidth = 5;
      c.strokeStyle = "#fff8d5";
      c.stroke();
    } else if (z.k === "ring") {
      c.strokeStyle = "#f68a12";
      c.lineWidth = 12;
      c.beginPath();
      c.ellipse(x, y + 54, p * 206, p * 123, 0, 0, 7);
      c.stroke();
    } else if (z.text) {
      let colors = {
        heal: "#208852",
        shield: "#2a739f",
        miss: "#356e40",
        crit: "#bc341d",
        hit: "#754730",
        cast: "#8b4118",
      };
      text(
        z.text,
        clamp(x + (z.k === "cast" ? 0 : z.k === "hit" ? 32 : -25), 65, 835),
        y - (z.k === "cast" ? 99 : 62) - p * 65,
        colors[z.k] || "#50346e",
        z.k === "crit" ? 42 : z.k === "cast" ? 30 : 28,
      );
    }
    c.restore();
  }
  function impact(z, t) {
    let p = (t - z.t) / 7;
    if (calm || p >= 1 || p < 0) return;
    c.save();
    c.translate(X(z), Y(z) - 65);
    c.scale(1.5, 1.5);
    c.globalAlpha = 1 - p;
    for (let i = 0; i < 8; i++) {
      c.rotate(0.7854);
      c.fillStyle = i % 2 ? "#ffac31" : "#fffade";
      c.beginPath();
      c.moveTo(5 + p * 27, 1);
      c.lineTo(28 + p * (i % 2 ? 37 : 55), -2);
      c.lineTo(19 + p * 28, 7);
      c.fill();
    }
    c.restore();
  }
  function advanceTick() {
    let prior = b.warnings.length;
    step(b);
    if (b.warnings.length > prior) sound("warn");
    for (const cue of b.audio || []) sound(cue);
    if (b.units.some((u) => u.died === b.t)) {
      shake = 6;
      sound("down");
    }
    for (let z of b.fx)
      if (z.t === b.t) {
        if (z.k === "crit" || z.k === "ring") shake = 7;
        if (z.k === "miss") sound("dodge");
      }
    if (replaying && g.retreat != null && b.t >= g.retreat) b.result = "fail";
    if (!replaying && b.t - lastSave >= 35) {
      lastSave = b.t;
      save();
    }
  }
  function frame(now) {
    if (mode !== "battle") return;
    let delta = Math.min(now - last, 350);
    last = now;
    if (
      !started &&
      ((assets.some((i) => !i.complete) && now < readyBy) ||
        (now < readyBy - 1300 && !calm))
    ) {
      raf = requestAnimationFrame(frame);
      return;
    }
    if (!started) {
      started = true;
      if (isBoss(g.stage)) sound("boss");
    }
    if (!pause && !b.result) {
      acc += delta * db.speed;
      while (acc >= 50 && !b.result) {
        acc -= 50;
        advanceTick();
      }
    }
    if (b.result) {
      if (!doneAt) {
        doneAt = now;
        save();
      }
      if (now - doneAt > 520) {
        endFight();
        return;
      }
    }
    let t = b.t + (pause || b.result ? 0 : acc / 50);
    c.clearRect(0, 0, 900, 1560);
    c.save();
    if (!calm && !pause && shake > 0.3) {
      c.translate(Math.sin(t * 7) * shake, Math.cos(t * 6) * shake * 0.7);
      shake *= 0.8;
    }
    for (let zone of b.zones || []) {
      c.fillStyle = b.map === 2 ? "#1174ae4d" : "#93659b52";
      c.beginPath();
      c.arc(X(zone.z), Y(zone.z), zone.r * 96, 0, 7);
      c.fill();
    }
    for (let w of b.warnings) warn(w, t);
    for (let j of b.jobs.filter((x) => x.kind === "trap"))
      text("◎", X(j.p), Y(j.p), "#3e8854", 44);
    for (let u of by(b.units, (a) => a.y)) actor(u, t);
    for (let z of b.fx) {
      if (z.k === "crit" || z.k === "hit") impact(z, t);
      particle(z, t);
    }
    c.restore();
    if (!$("#waves").textContent || b.t % 4 === 0 || b.result) {
      $("#waves").textContent = b.wave + " / " + b.waves.length + " 波";
      $("#count").textContent =
        (replaying ? "战斗回放" : "自动战斗") +
        "　" +
        Math.max(0, Math.ceil((b.limit - b.t) / 20)) +
        " s";
      let boss = b.units.find((u) => u.boss);
      if (boss)
        $("#bossBar").innerHTML =
          `<span>${boss.name}</span><i><b style="width:${ratio(boss) * 100}%"></b></i>`;
    }
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
}


// ui/summary.js
// 展示战报和成长结果，衔接下一关或结算整段旅程。
const inks = [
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
function charts(team) {
  return [
    ["dmg", "造成伤害"],
    ["received", "承受伤害"],
    ["healing", "有效治疗"],
  ]
    .map(([k, name]) => {
      let n = team.map((z) => Math.round(z[k] || 0)),
        sum = n.reduce((a, c) => a + c, 0),
        ratios = n.map((x) => (sum ? (100 * x) / sum : 0));
      let percent = ratios.map(Math.floor);
      if (sum)
        by(seq(team.length), (i) => percent[i] - ratios[i])
          .slice(0, 100 - percent.reduce((a, c) => a + c, 0))
          .forEach((i) => percent[i]++);
      return `<section class="chart"><div><b>${name}</b><span>${sum}</span></div><div class="bar">${ratios.map((r, i) => `<i style="background:${inks[i]};width:${r}%"></i>`).join("")}</div><div class="keyRow">${team.map((p, i) => btn(hero(p, "6.6cqw") + `<span style="border-top:3px solid ${inks[i]}">${percent[i]}%</span>`, () => note(p.name + " · " + name + " " + n[i]), "keyItem", p.name + " " + name + n[i])).join("")}</div></section>`;
    })
    .join("");
}
function summary() {
  let ok = g.phase === "win",
    a = g.battle,
    team = a.units.filter((u) => !u.enemy);
  let members = team
    .map((u) => {
      let v = unit(g, u.id),
        lv = ok ? g.last.levels[u.id] : v.lv;
      return btn(
        `<strong>${lv === v.lv ? "Lv." + lv : lv + "→" + v.lv}</strong>${hero(v, "11cqw")}`,
        () => note(v.name + " · " + role(v) + "　Lv." + lv + " → Lv." + v.lv),
        "lvUp",
        v.name + " 等级 " + lv + " 到 " + v.lv,
      );
    })
    .join("");
  const gift = ok && isBoss(g.clear);
  const claim = gift ? "获得特殊召唤" : ok ? "获得召唤机会x3" : "结束旅程";
  let end = () => (ok ? finishLevel() : settle(false));
  return (
    backArt("score") +
    air() +
    (ok
      ? '<h2 class="scoreHeading">战斗胜利</h2>'
      : '<h2 class="loss">暂时失利</h2>') +
    `<div class="ledger"><div class="meta">${locationTitle()}　${(a.t / 20).toFixed(1)} 秒</div>
 <div class="winnings">${ok ? gold("+" + g.last.gold) + "　经验 +" + g.last.xp + (isBoss(g.clear) ? "　特殊召唤 ×1" : "") : a.t >= a.limit ? "时间到了 · 试试加强输出" : "队伍失利 · 试试调整队形"}</div>
 <div class="levelRow ${team.length > 6 ? (team.length === 9 ? "many nine" : "many") : ""}">${members}</div>${charts(team)}${!ok && g.retries < 2 ? rewardBtn("retry", "重新整备 · " + (2 - g.retries) + " 次") : ""}</div>` +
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
function finishLevel() {
  if (g.phase !== "win") return;
  const upgrades = field(g).filter(
    (p) => tier(p) > 1 && tier(p) > tier({ ...p, lv: g.last.levels[p.id] }),
  );
  if (upgrades.length) g.growth = upgrades.map((p) => p.id);
  if (g.clear === 30) g.atSummit = true;
  toNext(g);
  g.retreat = null;
  g.phase = "inn";
  paint();
  // The draw itself saves immediately. Further taps cannot re-claim this victory.
  ring();
}
function afterSummons() {
  if (!g || nextRoll(g)) return;
  if (g.farewell) return settle(true);
  visit("camp");
  if (g.atSummit) {
    return modal(
      "抵达终点",
      `<p>${world(g).name} 已通关。本轮伙伴已加入，可带队继续无尽或结束旅程。</p>` +
        stack(
          btn("继续无尽", () => {
            g.atSummit = false;
            save();
            close();
            showGrowth();
          }) +
            lite("结束旅程", () => {
              g.atSummit = false;
              settle(true);
            }),
        ),
      null,
    );
  }
  showGrowth();
}
function showGrowth() {
  const ups = (g.growth || []).map((id) => unit(g, id)).filter(Boolean);
  if (!ups.length) return;
  delete g.growth;
  save();
  sound("level");
  modal(
    "旅途成长",
    ups
      .map(
        (p) =>
          '<div class="pair">' +
          hero(p, "19cqw") +
          "<div>" +
          sn(p) +
          " · " +
          role(p) +
          "<small>" +
          (tier(p) === 3 ? skillOf(p).last : skillOf(p).next) +
          "</small></div></div>",
      )
      .join("") + btn("继续整备", close),
  );
}
function settle(ok) {
  if (g.ending) return paint("end");
  let base = 2 + Math.floor(g.clear / 5) + (g.firstClear ? 4 : 0) + g.leaf;
  g.ending = { base, doubled: false, ok: ok || g.clear >= 30 };
  g.phase = "end";
  g.undo = null;
  g.battle = null;
  g.replay = null;
  g.farewell = false;
  if (!lab) {
    db.leaves += base;
    memorize();
    db.journal.unshift({
      date: new Date().toLocaleDateString("zh-CN"),
      uid: g.uid,
      map: g.map,
      lodge: g.lodge,
      rare: g.best.map((x) => x.board),
      clear: g.clear,
      kills: g.kills,
      team: copy(g.team),
      log: g.log.slice(-120),
      base,
    });
    db.journal = db.journal.slice(0, 30);
  }
  sound(g.ending.ok ? "clear" : "rest");
  paint();
}
function ending() {
  let r = g.ending;
  return (
    backArt("map" + g.map) +
    air() +
    `<article class="page endPage"><h2>${r.ok ? "凯旋归来" : "旅途留念"}</h2><p>${world(g).name} · 走过 ${g.clear} 关</p><div class="parade">${field(
      g,
    )
      .map((p) => hero(p, "16cqw"))
      .join("")}</div>
 <p>击败 ${g.kills}　纪念叶 ${leaf(r.base * (r.doubled ? 2 : 1))}</p>${lab ? "<p>演练结束，旅程进度保持不变。</p>" : "<p>故事已收入纪念册。</p>"}
 ${stack(
   (!r.doubled ? rewardBtn("double", "双倍纪念叶") : "") +
     lite("本局足迹", () => historyView(g)) +
     btn(lab ? "退出测试" : "返回旅店", () => {
       if (lab) return leaveTrial();
       g = null;
       b = null;
       hub();
     }),
 )}</article>`
  );
}


// ui/input.js
// 绑定点击、拖放和键盘事件，处理页面隐藏时的暂停存档并启动封面。
function tapPal(p) {
  let z = selected && unit(g, selected);
  if (!z) {
    sound("pickup");
    selected = p.id;
    document.querySelector('[data-pal="' + p.id + '"]').classList.add("picked");
    $("#advice").innerHTML = esc(p.name) + " · 点空地移动，点这里看详情";
    $("#advice").classList.add("hot");
    return;
  }
  if (p === z) {
    detail(p);
    return;
  }
  if (z.on && p.on) return swap(z, p);
  if (!z.on && p.on) return fusion(p, z);
  if (z.on && !p.on) return swap(z, p);
  fusion(p, z);
}
function dropPal(p, x, y, drag) {
  let top = document.elementFromPoint(x, y),
    other = top?.closest("[data-pal]");
  if (other && +other.dataset.pal !== p.id) {
    let v = unit(g, other.dataset.pal);
    if (p.on && v.on) swap(v, p);
    else if (p.on && !v.on) swap(p, v);
    else fusion(v, p);
    return;
  }
  for (let key of ["grass", "blanket"]) {
    let el = document.getElementById(key),
      r = el.getBoundingClientRect();
    if (y < r.top || y > r.bottom || x < r.left || x > r.right) continue;
    let on = key === "grass";
    if (on && !p.on && !capable(g, p)) {
      toggle(p);
      return;
    }
    if (!on && p.on && !canLose(g, p)) return note("至少保留一名常规伙伴");
    sound("place");
    mutate(() => place(p, on, (x - r.left) / r.width, (y - r.top) / r.height));
    return;
  }
  if (!drag) paint();
}
game.addEventListener("pointerdown", (e) => {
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
game.addEventListener("pointermove", (e) => {
  let t = touch;
  if (!t || e.pointerId !== t.id) return;
  let x = e.clientX - t.x,
    y = e.clientY - t.y;
  if (!t.moved && Math.hypot(x, y) > 6) {
    t.moved = true;
    if (!t.bell) sound("pickup");
  }
  if (!t.moved) return;
  if (t.bell) {
    t.el.style.rotate = clamp((-x / t.w) * 50, -27, 27) + "deg";
    return;
  }
  t.el.classList.add("drag");
  t.el.style.translate = x + "px " + y + "px";
});
function finishTouch(e) {
  let t = touch;
  if (!t || t.id !== e.pointerId) return;
  touch = null;
  t.el.classList.remove("drag");
  t.el.style.translate = "";
  t.el.style.rotate = "";
  if (e.type === "pointercancel") {
    sound("cancel");
    return;
  }
  if (!t.moved) return;
  gateClick = performance.now() + 240;
  let x = Math.abs(e.clientX - t.x),
    y = Math.abs(e.clientY - t.y);
  if (t.bell) {
    if (
      x >=
        (t.el.querySelector(".art")?.getBoundingClientRect().width || t.w) *
          0.35 &&
      x > y
    )
      ring();
    return;
  }
  let p = unit(g, t.pid);
  t.el.style.pointerEvents = "none";
  dropPal(p, e.clientX, e.clientY, true);
  t.el.style.pointerEvents = "";
}
let gateClick = 0;
game.addEventListener("pointerup", finishTouch);
game.addEventListener("pointercancel", finishTouch);
game.addEventListener("click", (e) => {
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
  if (e.target.closest("input")) sound("leaf");
  if (layer.innerHTML || mode !== "camp") return;
  if (el?.dataset.pal) {
    let p = unit(g, el.dataset.pal);
    if (p) withClickSound(el, () => tapPal(p));
    return;
  }
  if (selected) {
    let p = unit(g, selected);
    if (e.target.closest("#advice"))
      withClickSound(e.target.closest("#advice"), () => detail(p));
    else dropPal(p, e.clientX, e.clientY, false);
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    if (mode === "battle" && !pause) pauseArena();
    save();
  }
});
window.addEventListener("pagehide", save);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (layer.innerHTML) layer.querySelector("header button")?.click();
    else if (mode === "battle") pauseArena();
    else if (mode === "camp") paint();
  }
});

paint("cover");

})();
