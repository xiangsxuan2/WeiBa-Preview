// 独立展示页只加载立绘和演出代码。这里固定命中格与品质，方便交叉对比全部组合。
(() => {
  if (typeof LineShow === "undefined") return previewFailed();
  const $ = id => document.getElementById(id);
  const types = ["普通","稀有","史诗","传奇","梦幻"];
  const species = ["狗","猫","兔子","狼","狐狸","猴子","熊猫","卡皮巴拉"];
  const paths = [[2,5,8],[3,4,5],[0,4,8],[2,4,6]];
  const directions = ["竖线","横线","左上至右下","右上至左下"];
  const preference = matchMedia("(prefers-reduced-motion: reduce)");
  const keys = {rarities: 1, lights: LineLights.selected[1], animals: 6, motions: [], paths: 0};
  const inks = ["#825321","#075b91","#78379f","#933e0a","#a82362"];
  const gem = q => `<svg class="gem" viewBox="0 0 28 30" aria-hidden="true">
    <path d="M14 1 26 10 22 23 14 29 5 23 2 10Z" fill="${LineLights.colors[q][0]}" stroke="${inks[q]}" stroke-width="1.3" stroke-linejoin="round"/>
    <path d="M2 10 14 1 26 10 18 12 10 12Z" fill="#fff" opacity=".52"/>
    <path d="M2 10 14 29 5 23ZM26 10 22 23 14 29 18 12Z" fill="#441733" opacity=".29"/>
    <path d="M14 1 18 12 14 29 10 12Z" fill="#fff" opacity=".36"/>
    <path d="M9 5Q10 10 15 10Q10 11 9 16Q8 11 3 10Q8 9 9 5Z" fill="white"/>
    </svg>`;
  const check = '<span class="check"><svg viewBox="0 0 20 20"><path d="M4 10l4 4 8-9" stroke="white" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
  let show, paused = preference.matches, speed = 1;
  function options(group, names, render) {
    $(group).innerHTML = names.map((label,i) =>
      `<button aria-label="${label}" aria-pressed="${group === "motions" ? keys.motions.includes(i) : i === keys[group]}">${render(label,i)}</button>`
    ).join("");
  }
  function controls() {
    const icon = paused ? "M6 3L21 12L6 21Z" : "M5 4H10V20H5ZM14 4H19V20H14Z";
    $("play").innerHTML = `<svg viewBox="0 0 24 24"><path fill="currentColor" d="${icon}"/></svg>${paused?"播放":"暂停"}`;
    document.body.classList.toggle("paused",paused);
    $("rate").textContent = speed+"×";
  }
  function render() {
    show?.stop();
    const {rarities:q,lights:v,animals:s,paths:p} = keys;
    const selected = document.activeElement, group = selected.parentElement?.id;
    const focus = selected.parentElement?.classList.contains("options") ? [...selected.parentElement.children].indexOf(selected) : -1;
    const board = [7,4,6,0,0,6,6,4,6];
    const line = paths[p];
    for (const i of line) board[i] = s;
    if (!keys.motions.length) {
      const picked = LineActors.pickMotions(board, [line]);
      keys.motions = line.map(i => picked[i]);
    }
    const cells = board.map((animal,i) => {
      if (line.includes(i)) {
        return {q, light:v, motion:keys.motions[line.indexOf(i)], phase:i*.11};
      }
      if (animal === s && (i!==6 || s!==6)) board[i] = (i+s+1)%8;
      return null;
    });
    $("windows").innerHTML = LineShow.result(board,[line],{ranks:[q],cells},a =>
      `<img class="sprite" style="height:115%" src="art/p${a}.webp" alt="${species[a]}">`);
    $("scene").style.cssText = LineShow.rim(q) + ";--ink:" + inks[q];
    $("rank").innerHTML = types[q]+"伙伴";
    const motions = LineActors.motions[s].map(row=>row[0]);
    $("caption").textContent = [species[s],LineLights.names[q][v]].join(" · ");
    options("rarities",types,(name,i)=>`<span style="--color:${inks[i]}">${gem(i)}${name}</span>`);
    options("lights",LineLights.names[q],(name,i)=>
      `<span class="frame" style="${LineShow.rim(q)}">${LineShow.canvas(s,q,i,keys.motions[0],0,216)}${i === LineLights.selected[q] ? '<span class="chosen">游戏选用</span>' : ""}${check}</span><span>${name}</span>`);
    options("animals",species,(name,i)=>
      `<span class="portrait"><img alt="" src="art/p${i}.webp"></span>${name}`);
    options("motions",motions,(name,i)=>{
      const slot = keys.motions.indexOf(i);
      const badge = slot < 0 ? "" : `<span class="check">${slot+1}</span>`;
      const phase = slot < 0 ? 0 : line[slot]*.11;
      return `<span class="figure">${LineShow.canvas(s,q,-1,i,phase,168)}${badge}</span><span>${name}</span>`;
    });
    options("paths",directions,(_,i)=>
      `<svg viewBox="0 0 30 30" aria-hidden="true">${Array.from({length:9},(_,j)=>`<circle cx="${5+10*(j%3)}" cy="${5+10*Math.floor(j/3)}" r="${paths[i].includes(j)?4:2.6}" fill="currentColor" opacity="${paths[i].includes(j)?1:.27}"/>`).join("")}</svg>`);
    if (focus>=0) $(group).children[focus].focus({preventScroll:true});
    show = LineShow.mount(document.querySelector("main"), {paused,speed});
    controls();
  }
  for (const id in keys) $(id).onclick = e => {
    const button = e.target.closest("button");
    if (!button) return;
    const i = [...$(id).children].indexOf(button);
    if (id === "motions") {
      // 点选动作放到连线首格，已在队列里的动作交换位置，始终保留三种动作。
      const slot = keys.motions.indexOf(i);
      if (slot > 0) keys.motions[slot] = keys.motions[0];
      keys.motions[0] = i;
    } else {
      keys[id] = i;
      if (id === "rarities") keys.lights = LineLights.selected[i];
      if (id === "animals") keys.motions = [];
    }
    render();
  };
  $("shuffle").onclick = () => {
    keys.motions = [];
    render();
  };
  $("play").onclick = () => { show.pause(paused = !paused); controls(); };
  $("replay").onclick = () => {
    show.replay();
    if (paused) $("play").click();
  };
  $("rate").onclick = () => {
    speed = speed===1 ? .5 : speed===.5 ? 1.5 : 1;
    show.speed(speed);
    controls();
  };
  for (const button of document.querySelectorAll("[data-tab]")) button.onclick = () => {
    for (const item of document.querySelectorAll("[data-tab]")) item.setAttribute("aria-pressed",item===button);
    document.body.classList.toggle("actions",button.dataset.tab==="actors");
  };
  preference.addEventListener("change", e => {
    if (e.matches && !paused) $("play").click();
  });
  // 所有选项只用这八张立绘。等背景、画布和头像同时就绪，之后切换无需再载入。
  const screen = $("previewLoading");
  const bar = screen.querySelector("progress"), retry = screen.querySelector("button");
  const files = ["assets/wide.webp", "art/paper.webp", "art/windows.webp", "assets/settingBell.svg",
    ...species.map((_, s) => "art/p" + s + ".webp")];
  async function start() {
    retry.hidden = true;
    screen.querySelector("span").textContent = "正在集结伙伴";
    bar.value = 0;
    bar.max = files.length;
    const results = await Promise.allSettled(files.map(async file => {
      await Artwork.load(file);
      bar.value++;
    }));
    if (results.some(result => result.status === "rejected")) {
      screen.querySelector("span").textContent = "加载失败，请检查网络";
      retry.hidden = false;
      return;
    }
    render();
    document.querySelector("main").inert = false;
    screen.remove();
  }
  retry.onclick = start;
  start();
})();
