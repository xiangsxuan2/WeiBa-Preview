// 绘制召唤连线聚光灯和伙伴动作。由 tools/build.py 自动生成，请勿直接修改。
'use strict';

// ui/artwork.js
// 游戏和连线预览共用。预取、页面和画布对同一地址只发起一次请求和解码。
const Artwork = (() => {
  const images = new Map();
  const decoded = new WeakSet();
  const tasks = new WeakMap();
  function forget(url, image) {
    if (images.get(url) === image) images.delete(url);
  }
  function get(url, priority = "auto") {
    let image = images.get(url);
    if (!image) {
      image = new Image();
      images.set(url, image);
      image.fetchPriority = priority;
      image.onerror = () => forget(url, image);
      image.src = url;
    } else if (priority === "high" && !image.complete) image.fetchPriority = "high";
    return image;
  }
  const ready = url => decoded.has(images.get(url));

  function load(url, background = false) {
    const image = get(url, background ? "low" : "high");
    if (tasks.has(image)) return tasks.get(image);
    let timer;
    const task = new Promise((resolve, reject) => {
      const fail = () => reject(new Error("图片加载失败或超时 " + url));
      timer = setTimeout(fail, 20000);
      if (image.decode) image.decode().then(resolve, fail);
      else if (image.complete) image.naturalWidth ? resolve() : fail();
      else {
        image.addEventListener("load", resolve, { once: true });
        image.addEventListener("error", fail, { once: true });
      }
    }).then(() => {
      if (!image.naturalWidth) throw new Error("图片为空 " + url);
      decoded.add(image);
      return image;
    }).catch(error => {
      forget(url, image);
      throw error;
    }).finally(() => clearTimeout(timer));
    tasks.set(image, task);
    return task;
  }
  return { get, ready, load, has: url => images.has(url) };
})();


// ui/lineActors.js
// 连线后的循环动作。各关节分别绕颈、手腕、耳根等支点转动，坐标来自 414px 高的伙伴原画。
const LineActors = (() => {
  const tau = Math.PI * 2;
  const wave = (t) => Math.sin(t * tau);
  // 一次发力占一个周期的 2r，首尾相接时仍有完整的回落。
  function beat(t, center, r = .1) {
    const d = Math.abs(t - center - Math.round(t - center));
    return d < r ? .5 + .5 * Math.cos(Math.PI * d / r) : 0;
  }
  function jump(t, center, r) {
    const d = (t - center - Math.round(t - center)) / r;
    return Math.abs(d) < 1 ? d * d - 1 : .28 * beat(t, center + Math.sign(d) * (r + .047), .047);
  }

  // 每套返回 [左右、升降、躯干倾角、头部转角、道具转角、附属关节转角]，角度单位为度。
  const motions = [
    [
      ["举剑欢呼", 2.45, t => {
        const a = beat(t, .27, .18), b = beat(t, .59, .13);
        return [6*a, -16*a-8*b, 3*a, -8*a-4*b, 23*a+15*b-5, 11*wave(3*t)];
      }],
      ["摇尾踏步", 1.85, t => [12*wave(t), -9*wave(2*t), 4*wave(t), -7*wave(t+.12), 9*wave(2*t-.1), 21*wave(3*t)]],
      ["歪头听铃", 3.4, t => {
        const a = beat(t,.32,.26)-beat(t,.75,.19);
        return [8*a, 5*wave(t), 2*a, 13*a, -7*a, 6*wave(4*t)+10*a];
      }],
      ["护盾冲锋", 2.35, t => {
        const a = beat(t,.2,.16), b = beat(t,.39,.15)+.65*beat(t,.65);
        return [17*b-12*a, 14*a-4*b, 6*b-3*a, -8*b, 20*a-13*b, 12*b];
      }],
      ["双跳敬礼", 2, t => {
        const y = jump(t,.28,.15)+.65*jump(t,.68,.12);
        return [-9*wave(t), 28*y, -5*wave(t), 6*y, -24*y, 16*wave(2*t-.15)];
      }],
    ],
    [
      ["尾巴画圈", 2.7, t => [8*wave(t), 8*wave(t+.25), 3*wave(t), -6*wave(t-.1), 21*wave(t-.2), 6*wave(2*t)]],
      ["竖耳侦听", 3.1, t => {
        const a = beat(t,.42,.32), twitch = beat(t,.33,.06)+beat(t,.5,.07);
        return [9*a, -11*a, 2*a, -11*a, -13*a, -18*twitch];
      }],
      ["蹲伏飞扑", 2.55, t => {
        const a = beat(t,.25,.21), b = beat(t,.59,.21);
        return [-14*a+19*b, 27*a+26*jump(t,.56,.17), 6*b-4*a, -8*a+6*b, -18*a+16*b, 12*a];
      }],
      ["轻步回望", 3.2, t => {
        const a = wave(t), b = beat(t,.72,.23);
        return [18*a, 7*wave(2*t), 3*a, 10*b-6*a, 13*wave(2*t+.18), -11*b];
      }],
      ["猫爪碎步", 1.68, t => {
        const a = wave(t);
        return [8*a, 13*jump(2*t,.5,.24), 6*a, -6*wave(t-.1), -12*wave(2*t), 12*beat(2*t,.79)];
      }],
    ],
    [
      ["长耳轻颤", 2.3, t => {
        const a = beat(t,.31)+beat(t,.54)+.5*beat(t,.77);
        return [4*wave(t), -8*a, 1, -4*a, 5*wave(t), 18*a-5];
      }],
      ["举弓瞄准", 3.05, t => {
        const a = beat(t,.5,.38), b = beat(t,.71,.08);
        return [-12*a-8*b, -12*a, -3*a, 8*a-6*b, -13*a+12*b, 9*a-9*b];
      }],
      ["三连兔跳", 2.48, t => {
        const a = jump(t,.2,.1)+.7*jump(t,.48,.09)+1.4*jump(t,.8,.13);
        return [10*wave(t), 19*a, 3*wave(t), 4*a, -8*a, 12*wave(3*t-.12)];
      }],
      ["侧耳寻声", 3.35, t => {
        const a = beat(t,.28,.24)-beat(t,.72,.19);
        return [11*a, 6*wave(2*t), 3*a, 9*a, -6*a, -13*a];
      }],
      ["探身致谢", 2.85, t => {
        const a = beat(t,.39,.24)+.5*beat(t,.76,.13);
        return [7*a, 24*a, 4*a, 13*a, 10*a, -15*beat(t,.5,.22)];
      }],
    ],
    [
      ["仰天长啸", 3.6, t => {
        const a = beat(t,.51,.37);
        return [-9*a, 10*beat(t,.14)-15*a, -4*a, -16*a, -24*a, 15*a+5*wave(4*t)];
      }],
      ["疾风连拳", 2.02, t => {
        const a = beat(t,.24)+beat(t,.47)+1.3*beat(t,.74,.14);
        return [9*a-8, -7*a, 5*a, -4*a, -30*a+6, -12*wave(3*t)];
      }],
      ["甩鬃回首", 2.54, t => {
        const a = wave(t)*beat(t,.5,.46);
        return [-14*a, -7*wave(2*t), -8*a, 11*a, 13*a, 27*wave(t-.12)];
      }],
      ["蓄力猛冲", 2.8, t => {
        const a = beat(t,.26,.22), b = beat(t,.52,.14);
        return [-19*a+16*b, 24*a-14*b, 7*b, -7*a+4*b, 16*a-38*b, 14*a-19*b];
      }],
      ["擂台步", 1.72, t => [16*wave(t), 14*jump(2*t,.5,.25), 4*wave(t), -5*wave(t), 13*wave(2*t)-10, 14*wave(2*t-.18)]],
    ],
    [
      ["星杖点灯", 2.5, t => {
        const a = beat(t,.28,.15)+.7*beat(t,.57);
        return [-13*a, -12*a, -2*a, -6*a, -18*a+3, 11*wave(2*t)];
      }],
      ["魔法圆舞", 3.2, t => [16*wave(t), 13*wave(t+.25), 6*wave(t), 7*wave(t-.23), -14*wave(t+.15), 15*wave(t-.16)]],
      ["摇帽偷笑", 2.64, t => {
        const a = beat(t,.48,.37), b = wave(4*t)*a;
        return [8*a, 9*b, 3*a, 11*a+4*b, -5*b, 8*wave(3*t)];
      }],
      ["拂尾施法", 3.05, t => {
        const a = beat(t,.3,.23), b = beat(t,.64,.17);
        return [-15*a+7*b, 12*a-11*b, -4*a, 8*a-9*b, -14*a+8*b, 23*a-14*b];
      }],
      ["浮空许愿", 3.8, t => {
        const a = beat(t,.54,.4);
        return [7*wave(t), -28*a, -3*a, -9*a, -9*a+3*wave(3*t), 14*wave(t-.19)];
      }],
    ],
    [
      ["弹弓招手", 2.16, t => {
        const a = beat(t,.48,.46);
        return [-10*a, -10*a, -3*a, 6*a, 22*a*wave(3*t), 11*wave(2*t)];
      }],
      ["左右腾挪", 1.95, t => [23*wave(t), 19*jump(2*t,.5,.24), 6*wave(t), -8*wave(t), 12*wave(t-.2), -15*wave(2*t)]],
      ["卷尾倒数", 2.92, t => {
        const a = beat(t,.22)+beat(t,.47)+beat(t,.72);
        return [-5*a, 12*a, 2, 7*a, 8*a, 23*wave(3*t-.11)];
      }],
      ["拉弓放弹", 2.75, t => {
        const a = beat(t,.42,.34), b = beat(t,.67,.12);
        return [-20*a+7*b, 6*a-13*b, -3*a+5*b, 6*a, -20*a+25*b, 14*a-14*b];
      }],
      ["踏云高跳", 2.44, t => {
        const y = jump(t,.51,.23);
        return [13*wave(t), 34*y, -7*wave(t), 7*y, 19*y, -19*y];
      }],
    ],
    [
      ["嚼嚼竹叶", 2.35, t => {
        const a = wave(3*t)*beat(t,.48,.49);
        return [4*wave(t), -6*a, 1, 4*a-3, 4*wave(t), 16*a];
      }],
      ["挥锤庆祝", 2.76, t => {
        const a = beat(t,.34,.23), b = beat(t,.6,.13);
        return [14*a-9*b, -12*a+15*b, 5*a-4*b, -6*a+7*b, 24*a-17*b, 8*wave(2*t)];
      }],
      ["斗笠点头", 3, t => {
        const a = beat(t,.33,.2)+.65*beat(t,.67,.13);
        return [6*a, 16*a, 2*a, 12*a-3, -8*a, -14*a];
      }],
      ["醉步摇摆", 3.32, t => [17*wave(t), 10*wave(2*t+.12), 7*wave(t), -9*wave(t-.14), 16*wave(t+.08), 10*wave(2*t)]],
      ["落地震锤", 2.6, t => {
        const y = jump(t,.42,.18), b = beat(t,.66,.11);
        return [6*wave(t), 29*y+13*b, 4*y, -7*b, -18*y-21*b, 18*b];
      }],
    ],
    [
      ["柑橘平衡", 3.5, t => [12*wave(t), -6*wave(2*t), 4*wave(t), -8*wave(t-.09), 5*wave(t), 17*wave(t-.24)]],
      ["风铃三响", 2.7, t => {
        const a = beat(t,.43,.43);
        return [-8*a, -9*a, -2*a, -6*a, 26*wave(3*t)*a, 7*wave(t)];
      }],
      ["温泉瞌睡", 4.25, t => {
        const a = beat(t,.48,.39), b = beat(t,.8,.11);
        return [6*a, 27*a-9*b, 3*a, 11*a-7*b, 10*a-15*b, -14*a+16*b];
      }],
      ["泡泡弹跳", 3.16, t => {
        const y = jump(t,.3,.15)+.62*jump(t,.7,.12);
        return [5*wave(t), 22*y, 3*wave(t), 5*y, 12*wave(2*t), -18*y];
      }],
      ["浴衣小礼", 3.42, t => {
        const a = beat(t,.38,.24)-.48*beat(t,.72,.17);
        return [12*a, 11*a, 6*a, 7*a, -21*a, -10*a];
      }],
    ],
  ];

  // [支点 x、y，轮廓]。依次取头、道具和附属关节。耳朵、鬃毛、竹叶和柑橘跟随头部。
  const rigs = [
    [[177,171,"M72 0H315V176L267 172Q250 185 219 174Q175 160 145 177L119 178L84 162L72 119Z"],
      [132,248,"M0 65H68L81 154L101 204L112 202L121 223L123 231Q143 247 125 266L134 287L107 295L97 274Q83 273 78 242L64 247L56 227L73 219L0 109Z"],
      [104,332,"M0 258L52 261Q97 250 103 302L94 318L100 320L100 343L97 354L97 359L91 372L74 380L0 389Z"]],
    [[182,179,"M27 0H327V174L253 190Q200 161 140 183L120 194L104 185L83 167L65 151L50 141Z"],
      [95,307,"M0 144L58 149Q100 171 98 204L88 238L74 261Q73 287 101 298L92 321L86 328Q56 329 29 303L0 301Z"],
      [94,82,"M31 4H133V51Q108 66 70 116H30Z"]],
    [[175,202,"M85 118L154 61L239 70L266 140L251 190L232 204Q180 189 121 207L104 192L94 172Z"],
      [269,253,"M257 77H302V270L280 274L259 266L260 231L270 213L277 178L255 136L250 121Z"],
      [146,103,"M0 0H193V93Q151 89 112 123L0 106Z"]],
    [[183,176,"M0 0H323V203L237 191L184 168L133 188L91 236L73 213L0 185Z"],
      [273,260,"M264 237L278 208H323V292L277 284L257 277Z"],
      [137,63,"M0 0H177L151 46L124 54L94 105L69 113L64 164H0Z"]],
    [[194,184,"M0 0H307L303 70L270 72L285 95L270 131L255 187L216 187Q171 175 120 201L0 204Z"],
      [272,223,"M308 0H358V153L313 168L292 241L275 270L236 412L212 414L253 256L270 218L284 132L270 130L285 95L270 72L303 70Z"],
      [118,289,"M0 205H100L141 259L77 328L115 364L102 369L0 372Z"]],
    [[169,182,"M0 0H248L247 70L273 137L236 173L196 183L146 178L110 199L55 199L0 186Z"],
      [291,155,"M250 36H337V156L309 196L276 197L279 167L279 132Z"],
      [110,321,"M0 195H105L104 281L118 313L124 335L0 355Z"]],
    [[200,165,"M0 0H367V167L269 171Q175 147 120 172L0 161Z"],
      [150,264,"M0 162L84 162L130 187L137 232L156 248L153 278L123 275L91 301L0 310Z"],
      [255,112,"M251 105L291 112L326 86H367V166H296L297 123L251 114Z"]],
    [[162,177,"M0 0H248L261 113L208 193L147 177L73 172L0 183Z"],
      [302,146,"M285 142L311 135H376V266H266L264 180Z"],
      [136,63,"M58 0H193V56L103 74L63 53Z"]],
  ];

  // 关节下方补回被原画遮挡的衣料和毛发。后两列是取样位置相对切口的偏移。
  const overlaps = [
    [["M121 182L137 147H251L248 186ZM112 208L128 232L153 235L148 265L127 278L84 259ZM93 322L117 335L113 362L94 356Z"],
      ["M51 201H88L91 243L60 251Z",-37,6], ["M86 190H108L116 224L91 227Z",25,-1]],
    [["M125 188L132 153L240 156L241 190ZM68 273L93 238L102 312L74 330L41 313Z"]],
    [["M121 209L137 180L227 181L222 214ZM255 239L280 242L275 272L245 274Z"],
      ["M244 248L273 239L279 267L256 268Z"]],
    [["M98 203L123 162L209 146L240 190L249 209L185 239ZM246 226L271 230L290 254L277 274L249 276Z"]],
    [["M143 219L151 164H224L241 200ZM94 318L133 265L158 318L117 365L81 348ZM244 207L285 204L279 243L242 256Z"],
      ["M257 245L287 256L295 318L258 386L214 365Z",-27,-6]],
    [["M136 194L140 148L215 150L235 182L213 198ZM254 168L295 137L301 171L275 191Z"]],
    [["M126 175L135 134L256 130L272 181ZM115 200L134 183L169 227L184 288L128 304L107 290Z"]],
    [["M77 177L77 138L221 140L211 192L156 203ZM275 140L308 124L321 149L284 192Z"]],
  ];
  const headOverlap = [
    "", "M65 104L98 58L130 52L115 109Z", "M110 119L123 83L175 80L181 133Z",
    "M94 65L127 40L162 56L135 99Z", "", "",
    "M246 105L289 110L295 124L241 115Z", "M110 82L113 49L162 42L166 76Z",
  ];
  const cache = new Map();
  function parts(s, image) {
    if (cache.has(s)) return cache.get(s);
    const [head, prop, extra] = rigs[s].map(([x,y,d]) => ({ x, y, path: new Path2D(d) }));
    // 只在首次见到物种时分层。切口沿围巾、袖口留一点压边，避免重复描边。
    function layer(mask, cuts) {
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const c = canvas.getContext("2d");
      if (mask) {
        c.lineWidth = 3;
        c.fill(mask.path);
        c.stroke(mask.path);
        c.globalCompositeOperation = "source-in";
      }
      c.drawImage(image, 0, 0);
      c.globalCompositeOperation = "destination-out";
      for (const cut of cuts) c.fill(cut.path);
      if (!mask || (mask === head && headOverlap[s])) {
        c.globalCompositeOperation = "destination-over";
        const patches = mask ? [[headOverlap[s]]] : overlaps[s];
        for (const [shape,dx=0,dy=0] of patches) {
          c.save();
          c.clip(new Path2D(shape));
          c.drawImage(image,-dx,-dy);
          c.restore();
        }
      }
      return canvas;
    }
    const layers = {
      body: layer(null, [head, prop, extra]),
      head: layer(head, [prop, extra]),
      prop: layer(prop, []),
      extra: layer(extra, [prop]),
    };
    cache.set(s, layers);
    return layers;
  }
  function draw(c, image, s, index, time, still) {
    const [, seconds, pose] = motions[s][index];
    const t = time / seconds % 1;
    const [x,y,lean,tilt,turn,follow] = still ? [0,0,0,0,0,0] : pose(t);
    const [head, prop, extra] = rigs[s];
    const art = !still && parts(s, image);
    function rotate([ax,ay], angle) {
      c.translate(ax,ay);
      c.rotate(angle * Math.PI/180);
      c.translate(-ax,-ay);
    }
    function joint(part, pivot, angle) {
      c.save();
      rotate(pivot, angle);
      c.drawImage(art[part], 0, 0);
      c.restore();
    }
    c.save();
    c.translate(90, 32);
    const scale = Math.min(.62, 208 / image.naturalWidth);
    c.scale(scale, scale);
    c.translate(-image.naturalWidth/2 + x, y + (still ? 0 : 3*wave(t*2)));
    if (still) {
      c.drawImage(image,0,0);
      c.restore();
      return;
    }
    // 两拍之间保留细小的重心变化，附属关节略迟于躯干回正。
    rotate([image.naturalWidth/2, 284], lean + 1.2*wave(t));
    if (!headOverlap[s]) joint("extra", extra, follow);
    c.drawImage(art.body, 0, 0);
    c.save();
    rotate(head, tilt + 1.7*wave(t-.16));
    c.drawImage(art.head, 0, 0);
    if (headOverlap[s]) joint("extra", extra, follow);
    c.restore();
    joint("prop", prop, turn + 1.8*wave(2*t-.14));
    c.restore();
  }
  // 先中心，再四角，最后四边。角格至多避开中心和另外三角，边格至多避开
  // 同行同列的四格。即使八线全中，五套动作中也总有可抽的一套。
  function pickMotions(board, lines, rand = Math.random) {
    const picked = board.map(() => null);
    for (const i of [4, 0, 2, 6, 8, 1, 3, 5, 7]) {
      const through = lines.filter(line => line.includes(i));
      if (!through.length) continue;
      const used = new Set(through.flat().map(j => picked[j]));
      const choices = motions[board[i]].map((_, m) => m).filter(m => !used.has(m));
      picked[i] = choices[Math.floor(rand() * choices.length)];
    }
    return picked;
  }
  return { motions, pickMotions, draw };
})();


// ui/lineLights.js
// 单扇窗以 180 × 240 为绘制坐标。背光、人物和前景分层，强光避开眼睛。
const LineLights = (() => {
  const { sin, cos, PI, abs } = Math, tau = PI * 2;
  const names = [
    ["晨曦微尘", "林间斜阳", "萤火小径"],
    ["潮汐月光", "冰晶双辉", "流星夜雨"],
    ["星轨法阵", "紫藤花雨", "弦月蝶影"],
    ["辉日金轮", "王冠礼赞", "烈焰飞羽"],
    ["极光绸缎", "心愿泡泡", "繁星花冠"],
  ];
  // 普通到梦幻的正式灯效。其他款式保留在预览页供对比。
  const selected = [1, 2, 1, 0, 2];
  // 窗框、深底、散射光、灯芯、点缀色
  const colors = [
    ["#e59d50","#6e3721","#ffae51","#fff7d3","#ffe785"],
    ["#22aaff","#102d74","#16bafa","#e4feff","#77fff2"],
    ["#af58ff","#361356","#a251fa","#fff1ff","#ff8de7"],
    ["#ff9616","#902105","#ff8500","#fffbd3","#ffe23c"],
    ["#ff599f","#732688","#ff62ac","#fffbec","#62fff9"],
  ];
  const spectrum = ["#fe83cb","#ffb493","#ffef89","#78ffe7","#7bdcff","#da92ff"];
  const frac = x => x - Math.floor(x);
  const noise = i => frac(sin(12.9898*i + 34) * 43758.5453);
  const palettes = new Map();
  function disk(c,x,y,r,color) {
    c.beginPath();
    c.arc(x,y,r,0,tau);
    c.fillStyle = color;
    c.fill();
  }
  function glow(c,x,y,r,color,opacity = 1) {
    // 小光斑共享渐变贴图，九窗同亮时也不用逐粒生成渐变。
    if (!palettes.has(color)) {
      const tile = document.createElement("canvas");
      tile.width = tile.height = 96;
      const g = tile.getContext("2d"), fill = g.createRadialGradient(48,48,0,48,48,48);
      fill.addColorStop(0,color);
      fill.addColorStop(.32,color+"99");
      fill.addColorStop(1,color+"00");
      g.fillStyle = fill;
      g.fillRect(0,0,96,96);
      palettes.set(color,tile);
    }
    c.save();
    c.globalAlpha *= opacity;
    c.drawImage(palettes.get(color),x-r,y-r,2*r,2*r);
    c.restore();
  }
  function star(c,x,y,r,color,turn = 0) {
    c.save();
    c.translate(x,y);
    c.rotate(turn);
    c.beginPath();
    c.moveTo(0,-r);
    for (let i = 0; i < 4; i++) {
      c.quadraticCurveTo(r*.115,-r*.115,r,0);
      c.rotate(PI/2);
    }
    c.fillStyle = color;
    c.fill();
    c.restore();
  }
  function line(c,color,width = 1) {
    c.lineWidth = width;
    c.strokeStyle = color;
    c.stroke();
  }
  function ring(c,x,y,w,h,color,angle = 0) {
    c.beginPath();
    c.ellipse(x,y,w,h,angle,0,tau);
    line(c,color,1.35);
  }
  // 光柱由灯口向落点放宽，边缘另叠一圈半透明散射。
  function beam(c,x,end,w,color,alpha,top = 0) {
    c.save();
    c.globalAlpha *= alpha;
    const fill = c.createLinearGradient(x,top,x,205);
    fill.addColorStop(0,color);
    fill.addColorStop(.38,color+"72");
    fill.addColorStop(1,color+"00");
    c.fillStyle = fill;
    for (const k of [1,1.28]) {
      c.beginPath();
      c.moveTo(x-w*.24*k,top);
      c.lineTo(x+w*.24*k,top);
      c.lineTo(end+w*k,211);
      c.lineTo(end-w*k,211);
      c.fill();
      c.globalAlpha *= .3;
    }
    c.restore();
  }
  function rays(c,t,count,color,arc) {
    c.save();
    c.translate(90,107);
    c.rotate(t);
    for (let j = 0; j < count; j++) {
      c.rotate(tau/count);
      c.fillStyle = Array.isArray(color) ? color[j%color.length]+"b0" : color;
      c.beginPath();
      c.moveTo(0,0);
      c.lineTo(-arc,-200);
      c.lineTo(arc,-200);
      c.fill();
    }
    c.restore();
  }
  function moon(c,x,y,r) {
    glow(c,x,y,2.2*r,"#fff8cc",.84);
    c.beginPath();
    c.arc(x,y,r,-.45*PI,PI*.31,true);
    c.bezierCurveTo(x-r*.58,y+r*.85,x-r*.78,y-r*.69,x+r*.16,y-r*.99);
    c.fillStyle = "#fffbd5";
    c.fill();
  }
  function crown(c,t) {
    c.save();
    c.translate(90,24+3*sin(3*t));
    glow(c,0,0,40,"#ffde30");
    c.beginPath();
    c.moveTo(-18,9);
    c.lineTo(-24,-8);
    c.lineTo(-10,0);
    c.lineTo(0,-14);
    c.lineTo(10,0);
    c.lineTo(24,-8);
    c.lineTo(18,9);
    c.closePath();
    c.fillStyle = "#ffac09";
    c.fill();
    line(c,"#ffffdc",2.4);
    for (let j=-1; j<=1; j++) disk(c,j*24,j?-8:-14,2.4,"#ffffdd");
    star(c,0,1,7,"#fffde2");
    c.restore();
  }
  function backdrop(c,q,v,t) {
    const [,dark,light,core,accent] = colors[q];
    const a = sin(1.5*t), b = sin(2*t);
    const fill = c.createLinearGradient(0,0,0,240);
    fill.addColorStop(0,light);
    fill.addColorStop(.42,dark);
    fill.addColorStop(1,light);
    c.fillStyle = fill;
    c.fillRect(0,0,180,240);
    glow(c,90,115,120,light);
    switch (3*q+v) {
      case 0: // 窄顶灯
        beam(c,90+12*a,90-28*a,88,core,.96);
        break;
      case 1:
        for (let j=0; j<4; j++) beam(c,76+j*24, -64+j*57+14*a, j%2?38:11,core,.9);
        break;
      case 2:
        beam(c,104,42+53*a,70,accent,.84);
        for (let j=0; j<10; j++) {
          const x = 90+75*sin(t+j*.66), y = 218-202*frac(t*.16+j/10);
          glow(c,x,y,19,"#f9ff5e");
          disk(c,x,y,2.7,core);
        }
        break;
      case 3:
        beam(c,90,90+30*a,126,"#77fffe",.92);
        for (let j=0; j<7; j++) {
          c.beginPath();
          for (let x=-5; x<190; x+=5) c.lineTo(x,32+j*30+9*sin(x*.045+t*2+j)+7*cos(t-x*.03));
          line(c,"#afffff99",3);
          line(c,"#efffff90");
        }
        break;
      case 4:
        beam(c,45,170+20*a,46,core,1);
        beam(c,135,10-20*a,46,core,1);
        for (let j=-1; j<=1; j++) {
          c.save();
          c.translate(90+j*55,25+abs(j)*30+4*b);
          c.rotate(.35*t+j);
          for (let i=0; i<6; i++) {
            c.rotate(PI/3);
            c.beginPath();
            c.moveTo(0,0); c.lineTo(0,17);
            c.moveTo(-5,7); c.lineTo(0,11); c.lineTo(5,7);
            line(c,core,2);
          }
          c.restore();
        }
        break;
      case 5:
        beam(c,142,18+38*a,80,core,.85);
        rays(c,-.54+.06*a,12,"#99deff38",9);
        break;
      case 6:
        beam(c,90,90,115,core,.91);
        rays(c,.24*t,8,"#ffbffc68",25);
        for (let r of [80,86,94]) ring(c,90,107,r,r,"#ffdfffdd");
        for (let j=0; j<12; j++) {
          const angle = j*PI/6+t*.49;
          star(c,90+86*sin(angle),107+86*cos(angle),j%3?5:11,core,-angle);
        }
        break;
      case 7:
        for (let j=0; j<8; j++) beam(c,22+j*19,12+j*22+31*sin(t+j),18,j%2?core:accent,.83);
        break;
      case 8:
        beam(c,65,142+19*a,77,core,.88);
        moon(c,69,34+5*b,23);
        star(c,80,27+4*b,9,core,t);
        break;
      case 9:
        rays(c,.32*t,16,"#fff781cc",17);
        glow(c,90,100,101,accent);
        ring(c,90,104,81,81,core);
        beam(c,90,90,100,core,.92);
        break;
      case 10:
        for (let j=-2; j<=2; j++) beam(c,90+j*24,90+j*54+9*a,j?20:55,core,.92);
        crown(c,t);
        break;
      case 11:
        for (let j of [-1,1]) {
          beam(c,90+j*30,90+j*70,64,accent,1);
          for (let k=0; k<9; k++) {
            const u = frac(k/9+t*.66);
            glow(c,90+j*(71+10*sin(k+t)),240-174*u,42-21*u,k%2?accent:"#ff5416",1-u*.66);
          }
        }
        break;
      case 12:
        for (let j=0; j<18; j++) {
          const x = 14+j*9+14*sin(j*.46+t*2);
          beam(c,x,x+48*sin(t+.21*j),26,spectrum[Math.floor(j/3)],.82);
        }
        break;
      case 13:
        for (let j of [-1,1]) beam(c,90+j*32,90-j*(45+39*a),75,j>0?accent:"#ffb6cc",.88);
        glow(c,90,55,80,"#ffcff6");
        break;
      case 14:
        rays(c,t*.24,18,spectrum,27);
        for (let j=0; j<12; j++) {
          let a = j*PI/6+t*.45;
          ring(c,90+47*sin(a),107+47*cos(a),18,48,core,-a);
          star(c,90+93*sin(a),107+93*cos(a),9,core,a);
        }
        beam(c,90,90,85,core,.98);
        break;
    }
    glow(c,90,12,52,core,.48);
  }

  function mote(c,id,x,y,r,a,color,core) {
    c.save();
    c.translate(x,y);
    c.scale(r,r);
    c.fillStyle = color;
    if (id === 3 || id === 13) {
      disk(c,0,0,1,color+"45");
      c.beginPath(); c.arc(0,0,1,0,tau); line(c,core,.12);
      disk(c,-.36,-.48,.16,"#ffffff");
    }
    if (id === 13) {
      c.beginPath();
      c.moveTo(0,.6);
      c.bezierCurveTo(-1.35,-.26,-.5,-1,0,-.38);
      c.bezierCurveTo(.5,-1,1.35,-.26,0,.6);
      c.fillStyle = "#fff6f6";
      c.fill();
    } else if (id === 1 || id === 11) {
      c.rotate(a);
      c.beginPath();
      c.moveTo(0,-1.3);
      c.bezierCurveTo(-.86,-.4,-.7,.75,0,1);
      c.bezierCurveTo(.55,.37,.43,-.55,0,-1.3);
      c.fill();
      c.beginPath();
      c.moveTo(.18,-.81);
      c.quadraticCurveTo(-.15,.2,0,1.22);
      line(c,core,.12);
    } else if (id === 7) {
      c.rotate(a);
      for (let i=0; i<5; i++) {
        c.rotate(tau/5);
        c.beginPath();
        c.ellipse(0,.58,.33,.53,0,0,tau);
        c.fill();
      }
      disk(c,0,0,.26,"#fffc9c");
    } else if (id === 8) {
      c.rotate(.63*sin(a));
      c.scale(.36+.64*abs(sin(a*3)),1);
      for (let side of [-1,1]) {
        c.beginPath();
        c.ellipse(side*.55,-.45,.5,.85,side*.67,0,tau);
        c.ellipse(side*.4,.47,.35,.54,-side*.67,0,tau);
        c.fill();
        line(c,core,.09);
      }
    } else if (id === 4 || id === 10 || id === 14) {
      c.rotate(.42*sin(a));
      c.beginPath();
      c.moveTo(0,-1.4); c.lineTo(.64,0); c.lineTo(0,1.4); c.lineTo(-.64,0);
      c.closePath();
      c.fill();
      line(c,core,.15);
      c.beginPath();
      c.lineTo(0,-1.4); c.lineTo(-.64,0); c.lineTo(.14,.17);
      c.fillStyle = core;
      c.fill();
    } else if (id !== 3) star(c,0,0,1,core,a*.22);
    c.restore();
  }

  function foreground(c,q,v,t) {
    const id = q*3+v, [,dark,light,core,accent] = colors[q];
    const sweep = sin(t*1.65);
    // 在角色上方保留可读的光束，但在眼睛高度之前淡出。
    c.save();
    glow(c,90,2,37,core,.85);
    c.scale(1,.8);
    if (v === 1) {
      beam(c,53,157+18*sweep,41,core,.57);
      beam(c,127,23-18*sweep,41,core,.57);
    } else {
      beam(c,90+9*sweep,90+(v===2?76:25)*sweep,67,core,.71);
    }
    c.restore();
    const edge = c.createLinearGradient(0,0,0,240);
    edge.addColorStop(0,light+"42");
    edge.addColorStop(.33,light+"00");
    edge.addColorStop(.78,dark+"00");
    edge.addColorStop(1,dark+"96");
    c.fillStyle = edge;
    c.fillRect(0,0,180,240);
    if ([2,3,6,9,12].includes(id)) {
      const angle = .09*sin(t*2), y = 213+4*sin(t*3);
      ring(c,90,y,106,17,core+"ab",angle);
      ring(c,90,y+4,108,20,accent+"a9",angle);
      const x = 90+95*sin(t*2), yy = y+17*cos(t*2)+angle*(x-90);
      glow(c,x,yy,19,accent);
      star(c,x,yy,8,core);
    }
    if ([1,4,7,8,10,11,13,14].includes(id)) {
      c.save();
      c.translate(90,236);
      c.scale(1,.16);
      glow(c,0,0,110,accent,.72+.2*sin(t*3));
      c.restore();
    }
    if (id === 5) {
      for (let j=0; j<5; j++) {
        const u = frac(t*.69+j*.2), x = 204-230*u, y = 184*u+(j%3)*74-54;
        const trail = c.createLinearGradient(x,y,x+50,y-61);
        trail.addColorStop(0,core); trail.addColorStop(1,accent+"00");
        c.beginPath();
        c.moveTo(x,y); c.lineTo(x+50,y-61);
        line(c,trail,2);
        star(c,x,y,8,core,.63);
      }
    }
    const count = [8,11,13,16,18][q];
    for (let i=0; i<count; i++) {
      const u = frac(noise(i+7)+t*(.21+.24*noise(i+13)));
      const fall = [1,4,7,10,14].includes(id);
      const y = 235*(fall ? u : 1-u);
      const x0 = 7+noise(i+65)*21+9*sin(7*u+i);
      const x = i%2 ? x0 : 180-x0;
      const r = (3+6*noise(i+19))*sin(PI*u);
      if (r < .3) continue;
      const color = q===4 ? spectrum[i%6] : i%3 ? accent : core;
      glow(c,x,y,r*2.6,color,.56);
      if (i%3 === 2 || id === 5) disk(c,x,y,r*.35,core);
      else mote(c,id,x,y,r*(id===8 || id===13 ? 1.43:1),t*2+i,color,core);
    }
    for (let i=0; i<4+q; i++) {
      const a = i*3.8+t*2, x = 90+76*sin(a), y = 97+84*cos(a);
      if (y>60 && x>26 && x<154) continue;
      star(c,x,y,4+3*sin(3*a),core,t*.52);
    }
  }
  return { names, selected, colors, backdrop, foreground };
})();


// ui/lineShow.js
// 结算页和独立预览共用同一套九窗布局、绘制与时钟，不读取或写入旅程状态。
const LineShow = (() => {
  const x = i => [18, 50, 82][i % 3];
  const y = (i, rows = [24.2, 49.4, 74.3]) => rows[Math.floor(i / 3)];
  const position = (i, rows) => `left:${x(i)}%;top:${y(i, rows)}%;--wx:${x(i)}cqw;--wy:${y(i, rows)}cqh`;
  const rim = q => `--rim:${LineLights.colors[q][0]};--core:${LineLights.colors[q][3]};--glow:${LineLights.colors[q][2]}`;
  function canvas(s, q, light, motion, phase = 0, size = 288) {
    return `<canvas class="lineActor" width="${size}" height="${size*4/3}" data-s="${s}" data-q="${q}" data-light="${light}" data-motion="${motion}" data-phase="${phase}" aria-hidden="true"></canvas>`;
  }
  function result(board, lines, plan, portrait, rows) {
    // 让连线从窗后穿过，避免虚线横穿伙伴脸部。
    const links = lines.length ? '<svg class="links" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' +
      lines.map((line,i) => `<polyline style="${rim(plan.ranks[i])}" points="${line.map(k => x(k)+","+y(k, rows)).join(" ")}"/>`).join("") +
      "</svg>" : "";
    return links + board.map((s,i) => {
      const cell = plan.cells[i];
      const style = position(i, rows) + (cell ? ";" + rim(cell.q) : "");
      const state = cell ? "spotlit" : lines.length ? "shaded" : "";
      const actor = cell ? canvas(s,cell.q,cell.light,cell.motion,cell.phase) : "";
      return `<div class="window opened ${state}" style="${style}">${portrait(s)}${actor}</div>`;
    }).join("");
  }

  // 同屏只用一个时钟。挂载前已经解码立绘，减少动态时仅画静帧。
  function mount(root, { paused = false, still = false, speed = 1 } = {}) {
    const nodes = Array.from(root.querySelectorAll?.(".lineActor") || []);
    if (!nodes.length) return;
    const panes = nodes.map(node => {
      const {s,q,light,motion,phase} = node.dataset;
      const image = Artwork.get("art/p" + s + ".webp");
      return {ctx: node.getContext("2d"), image, s:+s, q:+q, light:+light, motion:+motion, phase:+phase};
    });
    let now = 0, last = 0, frameId = 0, stopped = false;
    function paint() {
      for (const {ctx:c,image,s,q,light,motion,phase} of panes) {
        if (!c || !image.complete || !image.naturalWidth) continue;
        const t = now + phase;
        c.setTransform(c.canvas.width/180,0,0,c.canvas.height/240,0,0);
        // 动作对比栏单独展示全身，移开灯光便于看清关节和手持物件。
        if (light < 0) {
          c.clearRect(0,0,180,240);
          c.save();
          c.translate(20,2);
          c.scale(.78,.78);
          LineActors.draw(c,image,s,motion,t,still);
          c.restore();
          continue;
        }
        LineLights.backdrop(c,q,light,t);
        LineActors.draw(c,image,s,motion,t,still);
        LineLights.foreground(c,q,light,t);
      }
    }
    function frame(stamp) {
      if (stopped || !root.contains(nodes[0]) || !root.isConnected) return;
      if (!last || stamp-last >= 32) {
        if (last) now += Math.min(stamp-last,100)*speed/1000;
        last = stamp;
        paint();
      }
      if (!paused && !still) frameId = requestAnimationFrame(frame);
    }
    function refresh() {
      cancelAnimationFrame(frameId);
      last = 0;
      frame(performance.now());
    }
    refresh();
    return {
      pause(value) { paused = value; refresh(); },
      speed(value) { speed = value; },
      replay() { now = 0; refresh(); },
      stop() {
        stopped = true;
        cancelAnimationFrame(frameId);
      },
    };
  }
  return { position, rim, canvas, result, mount };
})();
