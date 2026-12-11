/* NOVA arayüzü — Samet Şahin */
(() => {
"use strict";
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const LABELS = {
  idle: ["Beklemede", "Mikrofon kapalı · yazabilirsin"],
  listening: ["Dinliyor", "Dinliyorum"],
  hearing: ["Duyuyor", "Anlıyorum"],
  thinking: ["Düşünüyor", "Düşünüyorum"],
  speaking: ["Konuşuyor", "Konuşuyorum"],
  sleeping: ["Uyku modu", "Uyandırmak için “Nova uyan”"],
};
const DAYS = ["Pazar","Pazartesi","Salı","Çarşamba","Perşembe","Cuma","Cumartesi"];
const MONTHS = ["Ocak","Şubat","Mart","Nisan","Mayıs","Haziran","Temmuz","Ağustos","Eylül","Ekim","Kasım","Aralık"];

let api = null;
let info = null;
let state = "idle";
let micLevel = 0, outLevel = 0;

/* ================= köprü ================= */
function whenReady() {
  return new Promise(res => {
    if (location.search.includes("demo")) return setTimeout(() => res(demoApi()), 200);
    const token = (location.hash.match(/t=([\w-]+)/) || [])[1] || "";
    // Python'daki fonksiyonları çağırmak için köprü: api.ad(...) → POST /api/ad
    const bridge = new Proxy({}, {
      get: (_, name) => name === "then" ? undefined : (...args) => fetch("/api/" + String(name), {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Nova-Token": token },
        body: JSON.stringify(args),
      }).then(r => r.json()).catch(e => { console.error(e); return null; }),
    });
    // Python'dan gelen olaylar (otomatik yeniden bağlanır)
    const es = new EventSource("/events?t=" + encodeURIComponent(token));
    es.onmessage = m => { try { window.novaEvent(JSON.parse(m.data)); } catch (e) { console.error(e); } };
    es.onopen = () => { if (api) $("#statusText").textContent = LABELS[state][0]; };
    es.onerror = () => { $("#statusText").textContent = "Bağlantı bekleniyor"; };
    window.addEventListener("error", e => bridge.log_js(e.message + " @" + e.filename + ":" + e.lineno));
    res(bridge);
  });
}

/* ================= saat ================= */
function tickClock() {
  const d = new Date();
  $("#clock").textContent = d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  $("#date").textContent = `${d.getDate()} ${MONTHS[d.getMonth()]} ${DAYS[d.getDay()]}`;
}
tickClock(); setInterval(tickClock, 5000);

/* ================= durum ================= */
function setState(s, label) {
  state = s;
  document.body.dataset.state = s;
  if (holo) holo.setState(s);
  const [chip, core] = LABELS[s] || LABELS.idle;
  $("#statusText").textContent = chip;
  $("#coreLabel").textContent = label || core;
}
function setMic(on) {
  $("#btnMic").classList.toggle("on", !!on);
  $("#fListen").textContent = on ? "Sürekli" : "Kapalı";
}

/* ================= sohbet ================= */
function addMsg(who, text) {
  const t = $("#transcript");
  const el = document.createElement("div");
  el.className = "msg " + who;
  el.textContent = text;
  t.appendChild(el);
  while (t.children.length > 40) t.firstChild.remove();
  t.scrollTop = t.scrollHeight;
}
let toastTimer;
function toast(text, kind) {
  const el = $("#toast");
  el.textContent = text;
  el.className = "toast show " + (kind || "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.className = "toast " + (kind || ""), 4200);
}

/* ================= ses çalma ================= */
let actx = null, analyser = null, master = null, current = null, levelBuf = null;
function audioCtx() {
  if (!actx) {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    analyser = actx.createAnalyser();
    analyser.fftSize = 512;
    levelBuf = new Uint8Array(analyser.fftSize);
    master = actx.createGain(); analyser.connect(master); master.connect(actx.destination);
  }
  if (actx.state === "suspended") actx.resume();
  return actx;
}
/* Python cümle cümle ses gönderir; burada sırayla çalınır. */
let speechQueue = [], playing = false, finalSeen = true;
function finishAll() { current = null; playing = false; outLevel = 0; api && api.speech_done(); }
function chunkEnded() {
  current = null; playing = false;
  if (speechQueue.length) playNext();
  else if (finalSeen) finishAll();
}
function stopAudio() {
  speechQueue = []; finalSeen = true;
  if (current) { try { current.pause(); } catch (e) {} current = null; }
  if (window.speechSynthesis) speechSynthesis.cancel();
  playing = false; outLevel = 0;
}
function speak(ev) {
  if (ev.first) stopAudio();
  finalSeen = ev.final !== false;
  speechQueue.push(ev);
  if (!playing) playNext();
}
function playNext() {
  const ev = speechQueue.shift();
  if (!ev) return;
  playing = true;
  const vol = typeof ev.vol === "number" ? ev.vol : 1;
  if (master) master.gain.value = vol;
  if (ev.audio) {
    const plain = () => {                      // yedek: düz <audio> ile çal
      const a = new Audio("data:audio/mpeg;base64," + ev.audio); a.volume = vol;
      current = { pause: () => { a.onended = null; a.pause(); } };
      a.onended = chunkEnded; a.onerror = chunkEnded;
      a.play().catch(() => { toast("Sesi duymak için pencereye bir kez tıkla."); chunkEnded(); });
    };
    const ctx = audioCtx();
    if (ctx.state !== "running") { plain(); return; }
    const bytes = Uint8Array.from(atob(ev.audio), ch => ch.charCodeAt(0));
    ctx.decodeAudioData(bytes.buffer).then(buf => {
      if (!playing) return;                    // bu arada durduruldu
      const src = ctx.createBufferSource();
      src.buffer = buf; connectFx(ctx, src, ev.fx);
      src.onended = chunkEnded;
      current = { analysed: true, pause: () => { src.onended = null; try { src.stop(); } catch (e) {} } };
      src.start();
    }).catch(plain);
    return;
  }
  if (window.speechSynthesis) {               // yedek: Windows'un kendi sesi
    const u = new SpeechSynthesisUtterance(ev.text); u.volume = vol;
    u.lang = ev.lang || "tr-TR";
    u.onend = chunkEnded; u.onerror = chunkEnded;
    current = { pause: () => { u.onend = null; speechSynthesis.cancel(); } };
    speechSynthesis.speak(u);
    return;
  }
  chunkEnded();
}
/* Çip ses efektleri: "ai" (yapay zekâ tınısı), "soft" (parlak), "dark" (metalik, karanlık),
   "warm" (yumuşak, hafif yankılı), "retro" (8-bit oyun konsolu) */
function connectFx(ctx, src, fx) {
  if (!fx || fx === "none") { src.connect(analyser); return; }
  const out = ctx.createGain(); out.connect(analyser);
  const dry = ctx.createGain(); dry.gain.value = fx === "dark" ? .75 : .9;
  const delay = (ms, gain, from = src) => {
    const d = ctx.createDelay(.1); d.delayTime.value = ms / 1000;
    const g = ctx.createGain(); g.gain.value = gain;
    from.connect(d); d.connect(g); g.connect(out); return d;
  };
  if (fx === "ai") {
    const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 110;
    const pk = ctx.createBiquadFilter(); pk.type = "peaking"; pk.frequency.value = 2600; pk.Q.value = 1.2; pk.gain.value = 4;
    src.connect(hp); hp.connect(pk); pk.connect(dry); dry.connect(out);
    delay(14, .28, pk); delay(31, .14, pk);           // hafif "dijital" çift ses
  } else if (fx === "soft") {
    const hs = ctx.createBiquadFilter(); hs.type = "highshelf"; hs.frequency.value = 4500; hs.gain.value = 4;
    src.connect(hs); hs.connect(dry); dry.connect(out);
    delay(9, .16, hs);
  } else if (fx === "dark") {
    const ws = ctx.createWaveShaper(); const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * 2.4) * .9; }
    ws.curve = curve; ws.oversample = "2x";
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 3800;
    const ring = ctx.createGain(); const osc = ctx.createOscillator(); osc.frequency.value = 38; osc.type = "sine";
    const depth = ctx.createGain(); depth.gain.value = .35; osc.connect(depth); depth.connect(ring.gain); osc.start();
    src.connect(ws); ws.connect(lp); lp.connect(dry); dry.connect(out);
    lp.connect(ring); ring.connect(out);                // metalik titreşim
    delay(22, .3, lp); delay(47, .18, lp);
    src.addEventListener("ended", () => { try { osc.stop(); } catch (e) {} });
  } else if (fx === "warm") {
    const ls = ctx.createBiquadFilter(); ls.type = "lowshelf"; ls.frequency.value = 220; ls.gain.value = 3;
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 5200;
    src.connect(ls); ls.connect(lp); lp.connect(dry); dry.connect(out);
    delay(38, .2, lp); delay(76, .11, lp);             // yumuşak oda yankısı
  } else if (fx === "retro") {
    const ws = ctx.createWaveShaper(); const curve = new Float32Array(2048);
    for (let i = 0; i < 2048; i++) { const x = i / 1024 - 1; curve[i] = Math.round(x * 10) / 10; }
    ws.curve = curve;                                   // bit kırpma: oyun konsolu tınısı
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 1700; bp.Q.value = .55;
    src.connect(ws); ws.connect(bp); bp.connect(dry); dry.connect(out);
    delay(16, .18, bp);
  } else { src.connect(analyser); }
}
function readOutLevel() {
  if (!analyser || !current || !current.analysed) return outLevel * 0.85;
  analyser.getByteTimeDomainData(levelBuf);
  let sum = 0;
  for (const v of levelBuf) { const x = (v - 128) / 128; sum += x * x; }
  return Math.min(1, Math.sqrt(sum / levelBuf.length) * 3.2);
}
document.addEventListener("pointerdown", () => audioCtx(), { once: true });

/* ================= Python olayları ================= */
window.novaEvent = ev => {
  switch (ev.type) {
    case "state": setState(ev.state, ev.label); setMic(ev.mic); $("#btnSleep").classList.toggle("on", !ev.awake); break;
    case "level": micLevel = ev.value; break;
    case "user": addMsg("user", ev.text); break;
    case "nova": addMsg("nova", ev.text); break;
    case "speak": speak(ev); break;
    case "speak_end": finalSeen = true; if (!playing && !speechQueue.length) finishAll(); break;
    case "stop_audio": stopAudio(); break;
    case "clear": $("#transcript").innerHTML = ""; break;
    case "toast": toast(ev.text, ev.kind); break;
    case "needs_setup": openDrawer("settings"); $("#setupNotice").hidden = false; break;
    case "stats": showStats(ev); break;
    case "timers": timers = ev.items || []; renderTimers(); break;
    case "alarm": toast("⏰ " + ev.text); chime(); break;
    case "panel": showPanel(ev); break;
    case "calendar": calEvents = ev.events || []; if (ev.focus) calSelect(ev.focus); renderCal(); break;
    case "rates": showRates(ev); break;
    case "update": showUpdate(ev); break;
    case "chip": applyChip(ev.chip, ev.chips); break;
    case "msg_preview": showMsgPreview(ev); break;
    case "camera":
      if (ev.action === "open") camOpen();
      else if (ev.action === "close") camStop();
      else if (ev.action === "photo") camPhoto();
      else if (ev.action === "ask") camAsk(ev.question);
      break;
    case "msg_sent": toast((ev.ok ? "✓ " : "✕ ") + (PLAT_NAME[ev.platform] || "") + (ev.to ? " · " + ev.to : "")); break;
    case "news_show": showBulletin(ev); break;
    case "model3d": model3dEvent(ev); break;
    case "studio": studioEvent(ev); break;
    case "holo": holoEvent(ev); break;
    case "news_focus": bulletinFocus(ev.index); break;
    case "update_progress": $("#updProg").textContent = "%" + ev.value; break;
  }
};
function bar(id, v) { $("#" + id + "V").textContent = v == null ? "--" : v + "%"; $("#" + id + "B").style.width = (v || 0) + "%"; }
function showStats(s) {
  bar("cpu", s.cpu); bar("ram", s.ram);
  if (s.battery == null) $("#batRow").hidden = true;
  else { bar("bat", s.battery); if (s.plugged) $("#batV").textContent = s.battery + "% ⚡"; }
}

/* ================= zamanlayıcılar ================= */
let timers = [];
function fmtLeft(ms) {
  const t = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
  return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0");
}
function renderTimers() {
  const box = $("#timers");
  const badge = $("#timerBadge");
  badge.hidden = !timers.length; badge.textContent = timers.length;
  const b2 = $("#timerBadge2"); if (b2) { b2.hidden = !timers.length; b2.textContent = timers.length; }
  box.innerHTML = timers.length ? "" : '<li class="empty">Kurulu zamanlayıcı yok.</li>';
  for (const t of timers) {
    const li = document.createElement("li");
    li.innerHTML = '<span class="tl"></span><b class="tv"></b><button class="x" title="İptal">×</button>';
    li.querySelector(".tl").textContent = t.label || "Zamanlayıcı";
    li.querySelector(".tv").dataset.end = t.end;
    li.querySelector(".x").onclick = () => api.cancel_timer(t.id);
    box.appendChild(li);
  }
  tickTimers();
}
function tickTimers() {
  $$("#timers .tv").forEach(el => el.textContent = fmtLeft(+el.dataset.end - Date.now()));
}
setInterval(tickTimers, 1000);
function chime() {
  try {
    const ctx = audioCtx(), now = ctx.currentTime;
    [880, 1175, 1568].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f; o.type = "sine";
      g.gain.setValueAtTime(0, now + i * .18);
      g.gain.linearRampToValueAtTime(.18, now + i * .18 + .02);
      g.gain.exponentialRampToValueAtTime(.001, now + i * .18 + .5);
      o.connect(g).connect(ctx.destination); o.start(now + i * .18); o.stop(now + i * .18 + .55);
    });
  } catch (e) {}
}


/* =====================================================================
   PANELLER: haberler, takvim, zamanlayıcı, harita, notlar, hava, piyasa
   ===================================================================== */
const TR_MONTHS = MONTHS, TR_DOW = ["Pzt","Sal","Çar","Per","Cum","Cmt","Paz"];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let activeTab = "news";
function selectTab(name) {
  if (name === "news" || name === "map") name = "calendar";   // haberler ve harita sağ panelde değil
  activeTab = name;
  try { localStorage.setItem("nova.tab", name); } catch (e) {}
  $$(".tabs button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
  $$(".pane").forEach(p => p.classList.toggle("active", p.dataset.pane === name));
  if (name === "news" && !newsLoaded[newsCat]) loadNews(newsCat);
  if (name === "calendar") renderCal();
  if (name === "notes") loadNotes();
  if (name === "map") initMap();
  if (name === "phone") loadPhone();
  if (name !== "camera" && camStream) camStop();
  $$("#menubar [data-menu]").forEach(b => b.classList.toggle("on", b.dataset.menu === name));
}
$$(".tabs button").forEach(b => b.onclick = () => selectTab(b.dataset.tab));
$("#btnDock").onclick = () => document.body.classList.toggle("dock-open");
function showPanel(ev) {
  if (ev.name === "news") { openBrief(ev.category || "gundem"); return; }
  if (ev.name === "map") { openMap(ev.place); return; }
  document.body.classList.add("dock-open");
  if (ev.name === "news" && ev.category) { newsCat = ev.category; newsLoaded[newsCat] = false; }
  if (ev.name === "calendar" && ev.focus) calSelect(ev.focus);
  selectTab(ev.name);
  if (ev.name === "map" && ev.place) setTimeout(() => mapShow(ev.place), 150);
}
function ago(ts) {
  if (!ts) return "";
  const m = Math.round((Date.now() / 1000 - ts) / 60);
  if (m < 1) return "şimdi"; if (m < 60) return m + " dk önce";
  const h = Math.round(m / 60); if (h < 24) return h + " sa önce";
  return Math.round(h / 24) + " gün önce";
}

/* ---------- haberler ---------- */
let newsCat = "gundem"; const newsLoaded = {};
async function loadNews(cat) {
  newsCat = cat;
  $$("#newsCats button").forEach(b => b.classList.toggle("on", b.dataset.cat === cat));
  const list = $("#newsList");
  list.innerHTML = '<li class="empty">Yükleniyor…</li>';
  const d = await api.get_news(cat);
  if (!d || !d.items || !d.items.length) { list.innerHTML = '<li class="empty">Haberlere şu an ulaşılamadı. İnternet bağlantını kontrol et.</li>'; return; }
  newsLoaded[cat] = true;
  list.innerHTML = "";
  for (const n of d.items) {
    const li = document.createElement("li");
    li.className = "item"; li.title = n.desc || "";
    li.innerHTML = (n.img ? `<img src="${esc(n.img)}" alt="" loading="lazy" onerror="this.remove()">` : "") +
      `<span><span class="nt">${esc(n.title)}</span><span class="nm">${esc(n.source)} · ${esc(ago(n.ts))}</span></span>`;
    li.onclick = () => api.open_url(n.link);
    list.appendChild(li);
  }
}
$$("#newsCats button").forEach(b => b.onclick = () => loadNews(b.dataset.cat));
$("#newsRefresh").onclick = () => loadNews(newsCat);
$("#newsRead").onclick = () => { audioCtx(); api.read_news(newsCat); };
$("#newsShow").onclick = async () => {
  const d = await api.get_news(newsCat);
  if (d && d.items && d.items.length) showBulletin({ category: newsCat, name: d.name, items: d.items.slice(0, 12) });
};

/* ---------- haber bülteni (ekranda büyük sunum) ---------- */
let bl = { items: [], i: 0, cat: "gundem", reading: false, timer: null };
const BL_STEP = 9000;
function showBulletin(ev) {
  closeMap(); closeModel(); closeStudio(); closeHolo();
  bl.items = ev.items || []; bl.cat = ev.category || "gundem"; bl.i = 0; bl.reading = false;
  if (!bl.items.length) return;
  $("#blName").textContent = ev.name || "Gündem";
  $$("#blCats button").forEach(b => b.classList.toggle("on", b.dataset.cat === bl.cat));
  const list = $("#blList"); list.innerHTML = "";
  bl.items.slice(0, 6).forEach((n, k) => {
    const li = document.createElement("li");
    li.innerHTML = `<span class="n">${String(k + 1).padStart(2, "0")}</span><span><span class="t"></span><span class="s"></span></span>`;
    li.querySelector(".t").textContent = n.title;
    li.querySelector(".s").textContent = `${n.source} · ${ago(n.ts)}`;
    li.onclick = () => { bl.reading = false; blShow(k); };
    list.appendChild(li);
  });
  document.body.classList.add("bulletin-on");
  blShow(0);
}
function blShow(k) {
  if (!bl.items.length) return;
  bl.i = (k + bl.items.length) % bl.items.length;
  const n = bl.items[bl.i];
  $("#blTitle").textContent = n.title;
  $("#blDesc").textContent = n.desc || "";
  $("#blMeta").textContent = `${n.source} · ${ago(n.ts)}`;
  $("#blMark").textContent = n.img ? "" : (n.source || "").toUpperCase();
  const img = $("#blImg");
  img.querySelectorAll(".kb").forEach(e => e.remove());
  if (n.img) { const kb = document.createElement("div"); kb.className = "kb"; kb.style.backgroundImage = `url("${n.img.replace(/"/g, "%22")}")`; img.prepend(kb); }
  let num = $("#blHero .bl-num"); if (!num) { num = document.createElement("span"); num.className = "bl-num"; $("#blHero").appendChild(num); }
  num.textContent = String(bl.i + 1).padStart(2, "0");
  const hero = $("#blHero"); hero.classList.remove("swap"); void hero.offsetWidth; hero.classList.add("swap");
  $$("#blList li").forEach((li, j) => li.classList.toggle("on", j === bl.i));
  const prog = $("#blProg");
  prog.classList.remove("run"); prog.style.width = "0";
  clearTimeout(bl.timer);
  if (!bl.reading) {                            // okunmuyorsa kendiliğinden ilerle
    requestAnimationFrame(() => { prog.style.transitionDuration = BL_STEP + "ms"; prog.classList.add("run"); prog.style.width = "100%"; });
    bl.timer = setTimeout(() => blShow(bl.i + 1), BL_STEP);
  }
}
function bulletinFocus(idx) {
  if (idx < 0) { bl.reading = false; blShow(bl.i); return; }
  if (!document.body.classList.contains("bulletin-on")) return;
  bl.reading = true; blShow(idx);
}
function closeBulletin() { document.body.classList.remove("bulletin-on"); clearTimeout(bl.timer); }
$("#blClose").onclick = closeBulletin;
$("#blPrev").onclick = () => { bl.reading = false; blShow(bl.i - 1); };
$("#blNext").onclick = () => { bl.reading = false; blShow(bl.i + 1); };
$("#blRead").onclick = () => { audioCtx(); api.read_news(bl.cat); };
$("#blDaily").onclick = () => { audioCtx(); api.daily_bulletin(); };
$("#blHero").onclick = e => {
  const sh = e.target.closest("[data-share]");
  const n = bl.items[bl.i]; if (!n) return;
  if (sh) { e.stopPropagation(); api.share(sh.dataset.share, n.title, n.link); return; }
  api.open_url(n.link);
};
async function openBrief(cat = "gundem") {
  const d = await api.get_news(cat);
  if (d && d.items && d.items.length) showBulletin({ category: cat, name: d.name, items: d.items.slice(0, 12) });
  else toast("Haberlere şu an ulaşılamadı.");
}
$$("#blCats button").forEach(b => b.onclick = () => { bl.reading = false; openBrief(b.dataset.cat); });

/* ---------- üst menü ---------- */
$$("#menubar [data-menu]").forEach(b => b.onclick = () => {
  const m = b.dataset.menu;
  if (m === "holo") { closeModel(); closeStudio(); document.body.classList.contains("holo-on") ? closeHolo() : openHolo(); return; }
  closeHolo();
  if (m === "model3d") { closeStudio(); document.body.classList.contains("model-on") ? closeModel() : openModel(); return; }
  if (m === "studio") { closeModel(); document.body.classList.contains("studio-on") ? closeStudio() : openStudio(); return; }
  closeModel(); closeStudio();
  if (m === "map") { document.body.classList.contains("map-on") ? closeMap() : openMap(); return; }
  closeMap();
  if (m === "brief") { document.body.classList.contains("bulletin-on") && bl.cat === "gundem" ? closeBulletin() : openBrief("gundem"); return; }
  closeBulletin();
  document.body.classList.add("dock-open");
  selectTab(m);
});

/* ---------- 3D modelleme ---------- */
let v3d = null, m3dSpec = null;
const v3dReady = () => new Promise(r => window.Nova3D ? r() : addEventListener("nova3d-ready", r, { once: true }));
function m3dMsg(t, busy) { const el = $("#m3dMsg"); el.hidden = !t; if (t) el.textContent = t; document.body.classList.toggle("m3d-busy", !!busy); }
async function openModel() {
  closeMap(); closeBulletin(); closeStudio(); closeHolo();
  document.body.classList.add("model-on");
  $$("#menubar [data-menu]").forEach(b => b.classList.toggle("on", b.dataset.menu === "model3d"));
  await v3dReady();
  if (!v3d) {
    try {
      v3d = Nova3D.createViewer($("#m3d"), { accent: getComputedStyle(document.body).getPropertyValue("--acc").trim() || "#46a0ff" });
      $("#m3dRotate").classList.toggle("on", v3d.autoRotate);
    } catch (e) { console.error(e); m3dMsg("Bu bilgisayarda 3D görüntüleme (WebGL) açılamadı."); }
  }
  setTimeout(() => v3d && v3d.resize(), 320);
}
function closeModel() {
  if (!document.body.classList.contains("model-on")) return;
  document.body.classList.remove("model-on");
  $$('#menubar [data-menu="model3d"]').forEach(b => b.classList.remove("on"));
}
async function model3dEvent(ev) {
  if (ev.action === "close") return closeModel();
  if (ev.action === "save") return saveModel("glb");
  await openModel();
  if (ev.action === "busy") m3dMsg(`“${ev.prompt}” modelleniyor… Bu birkaç saniye sürebilir.`, true);
  else if (ev.action === "error") m3dMsg(m3dSpec ? "" : "Model oluşturulamadı. Bir daha dene ya da daha basit tarif et.");
  else if (ev.action === "show" && v3d) {
    m3dSpec = ev.spec; v3d.show(ev.spec); m3dMsg("");
    $("#m3dName").textContent = `${ev.spec.name} · ${ev.spec.parts.length} parça`;
  }
}
async function saveModel(fmt) {
  if (!v3d || !m3dSpec) return toast("Önce bir model oluştur.");
  try { const f = await v3d.export(fmt); const r = await api.save_model(f.name, f.b64, f.ext); toast("✓ Kaydedildi: " + (r && r.path || f.name + "." + f.ext)); }
  catch (e) { toast("Kaydedilemedi: " + (e.message || e), "error"); }
}
$("#m3dForm").onsubmit = e => { e.preventDefault(); const q = e.target.q.value.trim(); if (q) { api.model3d(q, false); e.target.q.value = ""; } };
$("#m3dEdit").onclick = () => { const f = $("#m3dForm"), q = f.q.value.trim(); if (!q) return toast("Ne değişsin? Örneğin: rengini kırmızı yap"); if (!m3dSpec) return toast("Önce bir model oluştur."); api.model3d(q, true); f.q.value = ""; };
$("#m3dClose").onclick = closeModel;
$("#m3dRotate").onclick = () => v3d && $("#m3dRotate").classList.toggle("on", v3d.setAutoRotate(!v3d.autoRotate));
$("#m3dReset").onclick = () => v3d && v3d.reset();
$("#m3dGlb").onclick = () => saveModel("glb");
$("#m3dObj").onclick = () => saveModel("obj");
$("#m3dStl").onclick = () => saveModel("stl");

/* ---------- sosyal medya stüdyosu ---------- */
const st = { design: null, fmt: "post", photo: null, plan: null, video: null };
function stMsg(t, busy) { const el = $("#stMsg"); el.hidden = !t; if (t) el.textContent = t; document.body.classList.toggle("st-busy", !!busy); }
function openStudio() {
  closeMap(); closeBulletin(); closeModel(); closeHolo();
  document.body.classList.add("studio-on");
  $$("#menubar [data-menu]").forEach(b => b.classList.toggle("on", b.dataset.menu === "studio"));
  stTplChips();
  if (!st.design) stMsg($("#stMsg").textContent || "Sesle söyle ya da yukarıya yaz.");
}
function stTplChips() {
  const map = NovaStudio.templatesFor(st.fmt), key = Object.keys(map).join();
  if ($("#stTpl").dataset.key !== key) {
    $("#stTpl").dataset.key = key;
    $("#stTpl").innerHTML = Object.entries(map).map(([k, v]) => `<button data-tpl="${k}">${v}</button>`).join("");
    $$("#stTpl button").forEach(b => b.onclick = () => { if (!st.design) return toast("Önce bir tasarım oluştur."); st.design.template = b.dataset.tpl; stDraw(true); });
  }
  $("#stInfoBox").hidden = st.fmt !== "card";
}
function closeStudio() {
  if (!document.body.classList.contains("studio-on")) return;
  document.body.classList.remove("studio-on");
  $$('#menubar [data-menu="studio"]').forEach(b => b.classList.remove("on"));
}
function stFill() {
  const d = st.design; if (!d) return;
  $("#stHead").value = d.headline || ""; $("#stSub").value = d.sub || ""; $("#stCta").value = d.cta || "";
  $("#stBadge").value = d.badge || ""; $("#stEmoji").value = d.emoji || ""; $("#stHandle").value = d.handle ? "@" + d.handle : "";
  $("#stBg").value = d.palette.bg; $("#stBg2").value = d.palette.bg2; $("#stAcc").value = d.palette.accent;
  $("#stInfo").value = (d.info || []).join("\n");
  $("#stCaption").value = (d.caption || "") + (d.hashtags && d.hashtags.length ? "\n\n" + d.hashtags.map(h => "#" + h).join(" ") : "");
  $("#stFmt").value = st.fmt;
}
let stSyncT = 0;
function stDraw(sync) {
  if (!st.design) return;
  stTplChips();
  NovaStudio.render($("#stCanvas"), st.design, st.fmt, st.photo);
  $$("#stTpl button").forEach(b => b.classList.toggle("on", b.dataset.tpl === st.design.template));
  if (sync) { clearTimeout(stSyncT); stSyncT = setTimeout(() => api.studio_sync(st.design, st.fmt), 600); }
}
async function studioEvent(ev) {
  if (ev.action === "save") return stSave();
  if (ev.action === "saveall") return stSaveAll();
  openStudio();
  if (ev.action === "busy") stMsg(`“${ev.prompt}” hazırlanıyor… Bu birkaç saniye sürebilir.`, true);
  else if (ev.action === "error") stMsg(st.design ? "" : "Hazırlanamadı. Bir daha dene ya da biraz daha açık tarif et.");
  else if (ev.action === "show") {
    const d = NovaStudio.parse(JSON.stringify(ev.design));
    d.handle = (st.design && st.design.handle) || ev.handle || "";
    st.design = d; st.fmt = ev.fmt || st.fmt; stMsg(""); stFill(); stDraw(false);
  } else if (ev.action === "video") {
    let v; try { v = NovaStudio.parseVideo(JSON.stringify(ev.video)); } catch (e) { return stMsg("Senaryo okunamadı."); }
    st.video = v; stMsg(st.design ? "" : "Senaryo yan tarafta. Kapak görseli için konuyu yazıp Tasarla'ya bas.");
    $("#stVideoBox").hidden = false; $("#stVideoTitle").textContent = "🎬 " + v.title; $("#stVideo").textContent = NovaStudio.videoText(v);
    $("#stVideoBox").scrollIntoView({ behavior: "smooth", block: "nearest" });
  } else if (ev.action === "replies") {
    let r; try { r = NovaStudio.parseReplies(JSON.stringify(ev.replies)); } catch (e) { return stMsg("Cevaplar okunamadı."); }
    stMsg(st.design ? "" : "Cevap önerileri yan tarafta. Birine tıklarsan kopyalanır.");
    if (ev.comment && !$("#stComment").value) $("#stComment").value = ev.comment;
    $("#stReplies").innerHTML = r.replies.map((x, i) => `<div class="st-reply" data-i="${i}" title="Kopyalamak için tıkla"><small>${esc(x.tone)}</small>${esc(x.text)}</div>`).join("");
    $$("#stReplies .st-reply").forEach(el => el.onclick = () => stCopyText(r.replies[+el.dataset.i].text));
    $("#stReplies").scrollIntoView({ behavior: "smooth", block: "nearest" });
  } else if (ev.action === "plan") {
    stMsg(st.design ? "" : "Plandan bir güne tıkla, o günün tasarımını hazırlayayım.");
    const p = ev.plan; st.plan = p; $("#stPlanBox").hidden = false; $("#stPlanTitle").textContent = p.title || "İçerik planı";
    $("#stPlan").innerHTML = p.days.map((x, i) => `<li data-i="${i}"><strong>${esc(x.day || "")}${x.time ? " · " + esc(x.time) : ""}</strong> — ${esc(x.headline || "")}<em>${esc(x.format || "")} · ${esc(x.idea || "")}</em></li>`).join("");
    $$("#stPlan li").forEach(li => li.onclick = () => {
      const x = p.days[+li.dataset.i], fmt = /story|reels/.test(x.format) ? "story" : /youtube/.test(x.format) ? "thumb" : "post";
      api.studio_design(`${x.headline || ""}. ${x.idea || ""}`, fmt, false);
    });
  }
}
async function stCopyText(t) { try { await navigator.clipboard.writeText(t); } catch (e) { const a = document.createElement("textarea"); a.value = t; document.body.appendChild(a); a.select(); document.execCommand("copy"); a.remove(); } toast("✓ Kopyalandı"); }
async function stSaveAll() {
  if (!st.design) return toast("Önce bir tasarım oluştur.");
  const c = document.createElement("canvas"), items = [];
  const add = (tag, fmt, opts) => { NovaStudio.render(c, st.design, fmt, st.photo, opts || {}); items.push({ tag, b64: c.toDataURL("image/png").split(",")[1] }); };
  if (st.fmt === "logo") { add("logo", "logo"); add("seffaf-koyu", "logo", { transparent: true, ink: "#111318" }); add("seffaf-acik", "logo", { transparent: true, ink: "#ffffff" }); }
  else if (st.fmt === "card") add("kartvizit", "card");
  else NovaStudio.SOCIAL.forEach(f => add(f, f));
  const r = await api.save_images(st.design.headline || "tasarim", items);
  toast(`✓ ${items.length} görsel kaydedildi: ${(r && r.folder) || "Resimler\\NOVA Tasarımlar"}`);
}
async function stSave() {
  if (!st.design) return toast("Önce bir tasarım oluştur.");
  stDraw(false);
  const b64 = $("#stCanvas").toDataURL("image/png").split(",")[1];
  const r = await api.save_image(st.design.headline || "tasarim", b64);
  toast("✓ Kaydedildi: " + (r && r.path || "Resimler\\NOVA Tasarımlar"));
}
const stBind = (id, fn) => $(id).addEventListener("input", () => { if (st.design) { fn($(id).value); stDraw(true); } });
stBind("#stHead", v => st.design.headline = v); stBind("#stSub", v => st.design.sub = v);
stBind("#stCta", v => st.design.cta = v); stBind("#stBadge", v => st.design.badge = v);
stBind("#stEmoji", v => st.design.emoji = v); stBind("#stHandle", v => st.design.handle = v.replace(/^@/, ""));
stBind("#stBg", v => { st.design.palette.bg = v; st.design.palette.text = undefined; }); stBind("#stBg2", v => st.design.palette.bg2 = v);
stBind("#stAcc", v => { st.design.palette.accent = v; });
$("#stFmt").onchange = e => { st.fmt = e.target.value; stTplChips(); stDraw(true); };
stBind("#stInfo", v => st.design.info = v.split("\n").map(x => x.trim()).filter(Boolean).slice(0, 6));
$("#stSaveAll").onclick = stSaveAll;
$("#stVideoBtn").onclick = () => { const q = $("#stForm").q.value.trim(); api.studio_video(q || (st.design && st.design.headline) || ""); $("#stForm").q.value = ""; };
$("#stReplyBtn").onclick = () => { const q = $("#stComment").value.trim(); if (!q) return toast("Önce gelen yorumu yapıştır."); api.studio_reply(q); };
$("#stVidCopy").onclick = () => st.video && stCopyText(NovaStudio.videoText(st.video));
$("#stVidSrt").onclick = async () => { if (!st.video) return; const r = await api.save_text(st.video.title, NovaStudio.srt(st.video), "srt"); toast("✓ Altyazı kaydedildi: " + (r && r.path || "")); };
$("#stVidTxt").onclick = async () => { if (!st.video) return; const r = await api.save_text(st.video.title, NovaStudio.videoText(st.video), "txt"); toast("✓ Kaydedildi: " + (r && r.path || "")); };
$("#stPhoto").onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  const img = new Image(); img.onload = () => { st.photo = img; stDraw(false); }; img.src = URL.createObjectURL(f);
};
$("#stNoPhoto").onclick = () => { st.photo = null; $("#stPhoto").value = ""; stDraw(false); };
$("#stCopy").onclick = async () => { try { await navigator.clipboard.writeText($("#stCaption").value); toast("✓ Metin kopyalandı"); } catch (e) { $("#stCaption").select(); document.execCommand("copy"); toast("✓ Metin kopyalandı"); } };
$("#stSave").onclick = stSave;
$("#stForm").onsubmit = e => { e.preventDefault(); const q = e.target.q.value.trim(); if (!q) return toast("Ne paylaşacaksın?"); api.studio_design(q, $("#stFmt").value, false); e.target.q.value = ""; };
$("#stEdit").onclick = () => { const q = $("#stForm").q.value.trim(); if (!q) return toast("Ne değişsin? Örneğin: daha koyu renkler, başlığı kısalt"); if (!st.design) return toast("Önce bir tasarım oluştur."); api.studio_design(q, st.fmt, true); $("#stForm").q.value = ""; };
$("#stPlanBtn").onclick = () => { const q = $("#stForm").q.value.trim(); api.studio_plan(q); $("#stForm").q.value = ""; };
$("#stClose").onclick = closeStudio;

/* ---------- hologram ---------- */
var holo = null;
let holoClockT = 0;
const holoReady = () => new Promise(r => window.NovaHolo ? r() : addEventListener("novaholo-ready", r, { once: true }));
function holoInfo() {
  const d = new Date(), w = ($("#wxCity") && $("#wxCity").textContent.replace("—", "").trim()) || "";
  const temp = [($("#wxTemp") && $("#wxTemp").textContent.replace("--°", "").trim()) || "", ($("#wxDesc") && !/Yükleniyor/.test($("#wxDesc").textContent) && $("#wxDesc").textContent.trim()) || ""].filter(Boolean).join(" · ");
  holo && holo.setInfo([d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }), d.toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long" }), [w, temp].filter(Boolean).join(" ")]);
}
function holoSeg(id, attr, val) { $$(`#${id} button`).forEach(b => b.classList.toggle("on", b.dataset[attr] === val)); }
async function openHolo(opts = {}) {
  closeMap(); closeBulletin(); closeModel(); closeStudio();
  document.body.classList.add("holo-on");
  $$("#menubar [data-menu]").forEach(b => b.classList.toggle("on", b.dataset.menu === "holo"));
  await holoReady();
  if (!holo) {
    try { holo = NovaHolo.createHologram($("#holo")); holo.setState(state); }
    catch (e) { console.error(e); $("#holoTip").textContent = "Bu bilgisayarda 3D görüntüleme (WebGL) açılamadı."; return; }
  }
  if (opts.mode) { holo.setMode(opts.mode); holoSeg("holoMode", "mode", holo.mode); }
  if (opts.content) {
    const ok = holo.setContent(opts.content, opts.spec || (typeof m3dSpec !== "undefined" ? m3dSpec : null));
    if (!ok) toast("Önce bir 3D model oluştur (3D sekmesi)."); else holoSeg("holoContent", "c", holo.content);
  }
  holoInfo(); clearInterval(holoClockT); holoClockT = setInterval(holoInfo, 15000);
  setTimeout(() => holo && holo.resize(), 320);
}
function closeHolo() {
  if (!document.body.classList.contains("holo-on")) return;
  document.body.classList.remove("holo-on"); clearInterval(holoClockT);
  if (document.fullscreenElement === $("#holoview")) document.exitFullscreen().catch(() => {});
  $$('#menubar [data-menu="holo"]').forEach(b => b.classList.remove("on"));
}
function holoUI(on) { document.body.classList.toggle("holo-ui", !!on); }
async function holoEvent(ev) {
  if (ev.action === "close") return closeHolo();
  if (ev.action === "ui") { holoUI(ev.on); if (info && info.settings) info.settings.holo_ui = !!ev.on; return; }
  if (ev.action === "mirror") { await openHolo(); $("#holoMirror").classList.toggle("on", holo.setMirror(!holo.mirror)); return; }
  await openHolo({ mode: ev.mode, content: ev.content, spec: ev.spec });
}
$$("#holoMode button").forEach(b => b.onclick = () => { if (!holo) return; holo.setMode(b.dataset.mode); holoSeg("holoMode", "mode", holo.mode); });
$$("#holoContent button").forEach(b => b.onclick = () => {
  if (!holo) return;
  if (!holo.setContent(b.dataset.c, typeof m3dSpec !== "undefined" ? m3dSpec : null)) return toast("Önce 3D sekmesinden bir model oluştur.");
  holoSeg("holoContent", "c", holo.content); holoInfo();
});
$("#holoColor").oninput = e => holo && holo.setColor(e.target.value);
$("#holoMirror").onclick = () => holo && $("#holoMirror").classList.toggle("on", holo.setMirror(!holo.mirror));
$("#holoFull").onclick = () => { const v = $("#holoview"); (document.fullscreenElement ? document.exitFullscreen() : v.requestFullscreen()).catch(() => {}); setTimeout(() => holo && holo.resize(), 300); };
$("#holoClose").onclick = closeHolo;

/* ---------- mesajlaşma ---------- */
function showMsgPreview(ev) {
  const card = $("#msgCard");
  if (ev.hide) { card.hidden = true; return; }
  $("#mcPlat").textContent = (ev.platform_name || PLAT_NAME[ev.platform] || "").toUpperCase();
  $("#mcPlat").style.setProperty("--pc", PLAT_COLOR[ev.platform] || "var(--acc)");
  $("#mcTo").textContent = ev.to ? ev.to + " kişisine" : (ev.platform === "x" ? "Herkese açık gönderi" : "");
  $("#mcText").textContent = ev.text;
  card.hidden = false;
}
$("#mcYes").onclick = () => { $("#msgCard").hidden = true; api.msg_confirm(true); };
$("#mcNo").onclick = () => { $("#msgCard").hidden = true; api.msg_confirm(false); };

/* ---------- kamera ---------- */
let camStream = null, camMirror = true;
async function camStart(deviceId) {
  if (camStream) return true;
  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video: deviceId ? { deviceId: { exact: deviceId } } : { width: { ideal: 1280 } }, audio: false });
    const v = $("#camVideo"); v.srcObject = camStream; v.classList.toggle("mirror", camMirror);
    $("#camMsg").hidden = true; $("#camToggle").textContent = "■ Kamerayı kapat";
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "videoinput");
    const sel = $("#camSel"); sel.hidden = devs.length < 2; sel.innerHTML = "";
    devs.forEach((d, i) => sel.add(new Option(d.label || "Kamera " + (i + 1), d.deviceId)));
    return true;
  } catch (e) {
    $("#camMsg").hidden = false;
    $("#camMsg").textContent = e.name === "NotAllowedError" ? "Kamera izni verilmedi. Adres çubuğundaki kamera simgesinden izin ver." : "Kamera bulunamadı ya da başka bir uygulama kullanıyor.";
    return false;
  }
}
function camStop() {
  if (camStream) camStream.getTracks().forEach(t => t.stop());
  camStream = null; $("#camVideo").srcObject = null;
  $("#camMsg").hidden = false; $("#camMsg").textContent = "Kamera kapalı."; $("#camToggle").textContent = "▶ Kamerayı aç";
}
function camFrame() {
  const v = $("#camVideo"), c = $("#camCanvas");
  if (!v.videoWidth) return null;
  const w = Math.min(1280, v.videoWidth), h = Math.round(v.videoHeight * w / v.videoWidth);
  c.width = w; c.height = h;
  const g2 = c.getContext("2d");
  if (camMirror) { g2.translate(w, 0); g2.scale(-1, 1); }
  g2.drawImage(v, 0, 0, w, h);
  return c.toDataURL("image/png");
}
async function camOpen() { document.body.classList.add("dock-open"); selectTab("camera"); return camStart(); }
async function camPhoto() {
  if (!await camOpen()) return;
  await new Promise(r => setTimeout(r, camStream && $("#camVideo").videoWidth ? 50 : 1200));
  const d = camFrame(); if (!d) return toast("Görüntü alınamadı.");
  const f = $("#camFlash"); f.classList.add("on"); setTimeout(() => f.classList.remove("on"), 60);
  const r = await api.save_photo(d); toast(r && r.ok ? "📸 Kaydedildi: Resimler\\NOVA" : "Kaydedilemedi.");
}
async function camAsk(q) {
  if (!await camOpen()) return;
  await new Promise(r => setTimeout(r, $("#camVideo").videoWidth ? 50 : 1500));
  const d = camFrame(); if (!d) return toast("Görüntü alınamadı.");
  api.camera_vision(d, q || "");
}
$("#camToggle").onclick = () => camStream ? camStop() : camStart();
$("#camShot").onclick = camPhoto;
$("#camAsk").onclick = () => camAsk("");
$("#camRead").onclick = () => camAsk("Görüntüdeki yazıyı olduğu gibi oku. Yazı yoksa bunu söyle.");
$("#camTranslate").onclick = () => camAsk("Görüntüdeki yazıyı Türkçeye çevir ve oku. Yazı zaten Türkçeyse İngilizceye çevir.");
$("#camMirror").onclick = () => { camMirror = !camMirror; $("#camVideo").classList.toggle("mirror", camMirror); };
$("#camSel").onchange = e => { camStop(); camStart(e.target.value); };

/* ---------- telefon ---------- */
function showPhone(i) {
  if (!i) return;
  $("#phoneOn").checked = !!i.enabled;
  $("#qrBox").innerHTML = i.enabled && i.svg ? i.svg : '<p class="empty">Telefon bağlantısı kapalı. Açınca burada QR kod çıkar.</p>';
  $("#phoneUrl").textContent = i.enabled ? i.url.split("#")[0] : "";
}
async function loadPhone() { showPhone(await api.phone_info()); }
$("#phoneOn").onchange = async e => showPhone(await api.phone_toggle(e.target.checked));
$("#phoneReset").onclick = async () => { showPhone(await api.phone_reset()); toast("Yeni QR oluşturuldu; eski bağlantılar geçersiz."); };
$("#phoneLink").onclick = () => api.send_text("telefon bağlantısı uygulamasını aç");

/* ---------- canlı TV ---------- */
function renderTv(list) {
  const box = $("#tvGrid"); if (!box) return;
  box.innerHTML = "";
  const groups = [...new Set(list.map(c => c.group))];
  for (const g of groups) {
    const h = document.createElement("h3"); h.textContent = g; box.appendChild(h);
    const grid = document.createElement("div"); grid.className = "tv-grid";
    for (const c of list.filter(x => x.group === g)) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "tv-card"; b.style.setProperty("--tc", c.color);
      b.innerHTML = '<span class="tv-live">● CANLI</span><b></b>';
      b.querySelector("b").textContent = c.name;
      b.onclick = async () => { const r = await api.tv_open(c.id); toast(r && r.ok ? `📺 ${r.name} açılıyor` : "Kanal açılamadı.", r && r.ok ? "" : "error"); };
      grid.appendChild(b);
    }
    box.appendChild(grid);
  }
}

/* ---------- çipler ---------- */
let chipId = "nova", chipList = [];
const CHIP_COLORS = { nova: "#5fe3ff", atlas: "#ffc35c", lyra: "#ff8ac0", kronos: "#ff4d4d", vega: "#4dffc3", orion: "#9fc4ff", nebula: "#b98cff", pixel: "#b6ff3b" };
let chipReady = false;
function applyChip(chip, list) {
  if (!chip) return;
  if (chipReady && chip.id !== chipId) chipTransition(chipId, CHIP_COLORS[chipId] || accCache);
  chipReady = true;
  chipId = chip.id; if (list) chipList = list;
  document.body.dataset.chip = chip.id;
  $("#brandName").textContent = chip.name;
  document.title = chip.name;
  accFrame = 0;
  renderChips();
  if (info) showFacts();
}
function renderChips() {
  const box = $("#chipGrid"); if (!box) return;
  box.innerHTML = "";
  for (const c of chipList) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip-card" + (c.id === chipId ? " on" : "");
    b.style.setProperty("--cc", CHIP_COLORS[c.id] || "#9fb0d6");
    b.innerHTML = `<span class="on-badge">AKTİF</span><canvas data-chip="${c.id}"></canvas><b></b><small></small>`;
    b.querySelector("b").textContent = c.name;
    b.querySelector("small").textContent = c.tagline;
    b.onclick = async () => { audioCtx(); const r = await api.set_chip(c.id); if (r) applyChip(r.chip, r.chips); };
    box.appendChild(b);
  }
}

/* ---------- takvim ---------- */
let calEvents = [], calView = new Date(), calSel = isoDate(new Date());
function isoDate(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
function calSelect(iso) { calSel = iso; const [y, m] = iso.split("-").map(Number); calView = new Date(y, m - 1, 1); }
function renderCal() {
  const y = calView.getFullYear(), m = calView.getMonth();
  $("#calTitle").textContent = `${TR_MONTHS[m]} ${y}`;
  const grid = $("#calGrid"); grid.innerHTML = TR_DOW.map(d => `<span class="dow">${d}</span>`).join("");
  const first = new Date(y, m, 1), start = new Date(y, m, 1 - ((first.getDay() + 6) % 7));
  const today = isoDate(new Date()), has = new Set(calEvents.map(e => e.date));
  for (let i = 0; i < 42; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const iso = isoDate(d), b = document.createElement("button");
    b.textContent = d.getDate(); b.type = "button";
    b.className = [d.getMonth() !== m && "out", iso === today && "today", iso === calSel && "sel", has.has(iso) && "has"].filter(Boolean).join(" ");
    b.onclick = () => { calSel = iso; renderCal(); };
    grid.appendChild(b);
  }
  const [sy, sm, sd] = calSel.split("-").map(Number);
  const sdate = new Date(sy, sm - 1, sd);
  $("#calDayTitle").textContent = `${sd} ${TR_MONTHS[sm - 1]} ${DAYS[sdate.getDay()]}`;
  const list = $("#calEvents"), evs = calEvents.filter(e => e.date === calSel);
  list.innerHTML = evs.length ? "" : '<li class="empty">Bu gün için etkinlik yok.</li>';
  for (const e of evs) {
    const li = document.createElement("li");
    li.innerHTML = `<span class="tm">${esc(e.time || "—")}</span><span class="tt">${esc(e.title)}</span><button class="x" title="Sil">×</button>`;
    li.querySelector(".x").onclick = async () => { calEvents = await api.cal_delete(e.id); renderCal(); };
    list.appendChild(li);
  }
}
$("#calPrev").onclick = () => { calView = new Date(calView.getFullYear(), calView.getMonth() - 1, 1); renderCal(); };
$("#calNext").onclick = () => { calView = new Date(calView.getFullYear(), calView.getMonth() + 1, 1); renderCal(); };
$("#calToday").onclick = () => { calSelect(isoDate(new Date())); renderCal(); };
$("#calForm").onsubmit = async e => {
  e.preventDefault();
  const f = e.target;
  const r = await api.cal_add({ title: f.title.value, date: calSel, time: f.time.value, remind: +f.remind.value });
  if (r && r.ok) { calEvents = r.events; f.title.value = ""; f.time.value = ""; renderCal(); toast("Takvime eklendi."); }
};

/* ---------- zamanlayıcı formları ---------- */
$$("#quickTimers button").forEach(b => b.onclick = () => { audioCtx(); api.add_timer(+b.dataset.min * 60, ""); toast(b.textContent + " zamanlayıcı kuruldu."); });
$("#timerForm").onsubmit = e => {
  e.preventDefault(); audioCtx();
  const f = e.target, min = +f.min.value;
  if (!min) return;
  api.add_timer(min * 60, f.label.value); f.min.value = ""; f.label.value = "";
  toast("Hatırlatıcı kuruldu.");
};
$("#alarmForm").onsubmit = async e => {
  e.preventDefault(); audioCtx();
  const f = e.target;
  const msg = await api.add_alarm(f.time.value, f.label.value);
  f.label.value = ""; if (msg) toast(msg);
};

/* ---------- harita ---------- */
let map = null, mapMarker = null, mapPlace = null;
async function initMap() {
  if (map) { setTimeout(() => map.invalidateSize(), 60); return; }
  if (!window.L) { $("#map").innerHTML = '<p class="empty">Harita yüklenemedi. İnternet bağlantını kontrol et.</p>'; return; }
  $("#map").innerHTML = "";
  map = L.map("map", { zoomControl: true, attributionControl: true }).setView([39.0, 35.0], 5);
  setLayer(currentLayer);
  setTimeout(() => map.invalidateSize(), 60);
  if (!mapPlace && info && info.settings.city) { const p = await api.geocode(info.settings.city); if (p) mapShow(p, 11); }
}
const OSM = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const LAYERS = {
  dark: ["https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", { subdomains: "abcd", attribution: OSM + " · © CARTO" }],
  street: ["https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png", { subdomains: "abcd", attribution: OSM + " · © CARTO" }],
  sat: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { attribution: "Görüntü © Esri, Maxar, Earthstar Geographics" }],
};
let tileLayer = null, currentLayer = "dark";
try { currentLayer = localStorage.getItem("nova.layer") || "dark"; } catch (e) {}
function setLayer(name) {
  currentLayer = LAYERS[name] ? name : "dark";
  try { localStorage.setItem("nova.layer", currentLayer); } catch (e) {}
  $$("#mapLayers button").forEach(b => b.classList.toggle("on", b.dataset.layer === currentLayer));
  if (!map) return;
  if (tileLayer) tileLayer.remove();
  const [url, opt] = LAYERS[currentLayer];
  tileLayer = L.tileLayer(url, { maxZoom: 19, ...opt }).addTo(map);
}
$$("#mapLayers button").forEach(b => b.onclick = () => setLayer(b.dataset.layer));
function openMap(place) {
  closeBulletin(); closeModel(); closeStudio(); closeHolo();
  document.body.classList.add("map-on");
  $$("#menubar [data-menu]").forEach(b => b.classList.toggle("on", b.dataset.menu === "map"));
  initMap().then(() => { setTimeout(() => map && map.invalidateSize(), 320); if (place) mapShow(place); });
}
function closeMap() { document.body.classList.remove("map-on"); $$('#menubar [data-menu="map"]').forEach(b => b.classList.remove("on")); }
$("#mapClose").onclick = closeMap;
$("#mapLocate").onclick = () => {
  if (!navigator.geolocation) return toast("Konum alınamadı.");
  toast("Konumun alınıyor…");
  navigator.geolocation.getCurrentPosition(
    pos => mapShow({ lat: pos.coords.latitude, lon: pos.coords.longitude, name: "Konumun", label: "Şu an buradasın" }, 15),
    () => toast("Konum izni verilmedi ya da konum bulunamadı."), { timeout: 10000 });
};
$("#mapWalk").onclick = () => {
  if (!mapPlace) return toast("Önce bir yer ara.");
  api.open_url(`https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${mapPlace.lat},${mapPlace.lon}`);
};
$("#mapShare").onclick = () => {
  if (!mapPlace) return toast("Önce bir yer ara.");
  api.share("whatsapp", mapPlace.label || mapPlace.name, `https://www.google.com/maps?q=${mapPlace.lat},${mapPlace.lon}`);
};
function mapShow(p, zoom) {
  if (!map) { initMap().then(() => mapShow(p, zoom)); return; }
  mapPlace = p;
  map.setView([p.lat, p.lon], zoom || 13);
  if (mapMarker) mapMarker.remove();
  mapMarker = L.marker([p.lat, p.lon]).addTo(map).bindPopup(esc(p.label || p.name)).openPopup();
  $("#mapLabel").textContent = p.label || p.name;
}
$("#mapForm").onsubmit = async e => {
  e.preventDefault();
  const q = e.target.q.value.trim(); if (!q) return;
  const p = await api.geocode(q);
  if (p) mapShow(p); else toast(q + " bulunamadı.", "error");
};
$("#mapRoute").onclick = () => {
  if (!mapPlace) return toast("Önce bir yer ara.");
  api.open_url(`https://www.google.com/maps/dir/?api=1&destination=${mapPlace.lat},${mapPlace.lon}`);
};

/* ---------- notlar ---------- */
function renderNotes(list) {
  const ul = $("#notesList");
  ul.innerHTML = list && list.length ? "" : '<li class="empty">Henüz not yok. Yaz ya da “Not al: …” de.</li>';
  (list || []).map((n, i) => [n, i]).reverse().forEach(([n, i]) => {
    const li = document.createElement("li");
    li.innerHTML = `<span class="tt">${esc(n.text)}<small>${esc(n.time)}</small></span><button class="x" title="Sil">×</button>`;
    li.querySelector(".x").onclick = async () => renderNotes(await api.note_delete(i));
    ul.appendChild(li);
  });
}
async function loadNotes() { renderNotes(await api.notes_list()); }
$("#noteForm").onsubmit = async e => {
  e.preventDefault();
  const t = e.target.text; if (!t.value.trim()) return;
  renderNotes(await api.note_add(t.value)); t.value = "";
};
$("#noteForm textarea").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#noteForm").requestSubmit(); } });

/* ---------- hava ve piyasa ---------- */
async function loadWeather() {
  const w = await api.get_weather();
  if (!w || !w.ok) { $("#wxDesc").textContent = (w && w.error) || "Ulaşılamadı"; return; }
  $("#wxCity").textContent = w.city; $("#wxIcon").textContent = w.icon;
  $("#wxTemp").textContent = w.temp + "°"; $("#wxDesc").textContent = w.desc;
  $("#wxMeta").textContent = `Hissedilen ${w.feels}° · Rüzgâr ${w.wind} km/s`;
  $("#wxDays").innerHTML = w.days.map(d => `<li title="${esc(d.desc)}${d.rain != null ? " · yağış %" + d.rain : ""}">${esc(d.day)}<span>${d.icon}</span><b>${d.max}°</b>${d.min}°</li>`).join("");
}
const fmtTL = v => v.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function showRates(r) {
  if (!r || !r.ok) { $("#fxGrid").innerHTML = '<span class="empty">Kurlara ulaşılamadı</span>'; return; }
  const names = { USD: "DOLAR", EUR: "EURO", GBP: "STERLİN", ALTIN: "GRAM ALTIN" };
  $("#fxGrid").innerHTML = Object.entries(r.rates).map(([k, v]) => `<div><dt>${names[k] || k}</dt><dd>₺${fmtTL(v)}</dd></div>`).join("");
  $("#fxTime").textContent = "· " + r.time;
}
async function loadRates() { showRates(await api.get_rates()); }

/* ---------- güncelleme ---------- */
let updInfo = null;
function showUpdate(u) {
  updInfo = u;
  const chip = $("#updateChip");
  chip.hidden = !(u && u.available);
  if (u && u.available) { $("#updVer").textContent = "v" + u.latest; $("#updProg").textContent = "Güncelle"; }
}
$("#updateChip").onclick = async () => {
  if (!updInfo) return;
  $("#updProg").textContent = "İndiriliyor…";
  const r = await api.install_update();
  if (!r || !r.ok) { toast((r && r.error) || "Güncelleme başlatılamadı", "error"); $("#updProg").textContent = "Güncelle"; }
};
$("#btnUpd").onclick = async () => {
  await api.save_settings(readForm());
  $("#updOut").textContent = "Denetleniyor…";
  const u = await api.check_update();
  if (!u || !u.ok) { $("#updOut").textContent = (u && u.error) || "Denetlenemedi"; return; }
  $("#updOut").textContent = u.available ? `Yeni sürüm: v${u.latest}` : (u.note || `NOVA güncel (v${u.current})`);
  showUpdate(u);
};

/* ================= çekmeceler ================= */
function openDrawer(id) {
  $$(".drawer").forEach(d => d.classList.toggle("open", d.id === id));
  document.body.classList.add("drawer-open");
  if (id === "settings") fillForm();
}
function closeDrawers() {
  $$(".drawer").forEach(d => d.classList.remove("open"));
  document.body.classList.remove("drawer-open");
  $("#askInput").focus();
}
$$("[data-open]").forEach(b => b.onclick = () => openDrawer(b.dataset.open));
$$("[data-close]").forEach(b => b.onclick = closeDrawers);

/* ================= ayarlar ================= */
const form = $("#setForm");
function fillForm() {
  const s = info.settings;
  for (const el of form.elements) {
    if (!el.name || !(el.name in s)) continue;
    if (el.type === "checkbox") el.checked = !!s[el.name];
    else if (el.type === "radio") el.checked = s[el.name] === el.value;
    else el.value = s[el.name];
  }
  showRanges();
  showProvider();
}
function showProvider() {
  const p = (form.querySelector("[name=provider]:checked") || {}).value || "gemini";
  $$("[data-prov]", form).forEach(el => el.hidden = !el.dataset.prov.split(" ").includes(p));
}
form.addEventListener("change", e => { if (e.target.name === "provider") showProvider(); });
function showRanges() {
  const r = +form.rate.value;
  $("#rateV").textContent = (r > 0 ? "+" : "") + r + "%";
  $("#sensV").textContent = (+form.sensitivity.value).toFixed(1) + "×";
}
form.addEventListener("input", showRanges);
function readForm() {
  const out = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === "checkbox") out[el.name] = el.checked;
    else if (el.type === "radio") { if (el.checked) out[el.name] = el.value; }
    else out[el.name] = el.value;
  }
  return out;
}
form.onsubmit = async e => {
  e.preventDefault();
  const r = await api.save_settings(readForm());
  info.settings = r.settings; info.ready = r.ready;
  if (r.about) { info.about = r.about; renderAbout(r.about); }
  document.body.classList.toggle("no-transcript", !info.settings.show_transcript); holoUI(info.settings.holo_ui);
  if (r.chips) { chipList = r.chips; const c = r.chips.find(x => x.id === chipId); if (c) applyChip({ ...c }, r.chips); }
  loadWeather();
  $("#setupNotice").hidden = r.ready;
  showFacts();
  toast("Ayarlar kaydedildi.");
  if (r.ready) closeDrawers();
};
$("#btnTest").onclick = async () => {
  const r0 = await api.save_settings(readForm());
  info.settings = r0.settings;
  $("#testOut").textContent = "Deneniyor…";
  const r = await api.test_brain();
  $("#testOut").textContent = (r.ok ? "✓ " : "✕ ") + r.text;
};
$$("[data-url]").forEach(a => a.onclick = () => api.open_url(a.dataset.url));

function showFacts() {
  const s = info.settings;
  $("#fBrain").textContent = s.provider === "openai" ? "ChatGPT · " + s.openai_model
    : s.provider === "custom" ? "Kendi YZ · " + s.custom_model : "Gemini · " + s.gemini_model;
  const v = (info.voices || []).find(v => v.id === s.voice);
  $("#fVoice").textContent = s.chip_voice ? ($("#brandName").textContent + " sesi") : (v ? v.name.split(" (")[0] : s.voice);
}

/* ================= hakkında ================= */
const SOCIAL_ICONS = {
  instagram: ["#ff5fa2", '<rect x="4" y="4" width="16" height="16" rx="5"/><circle cx="12" cy="12" r="3.6"/><circle cx="16.8" cy="7.2" r=".6" fill="currentColor"/>'],
  tiktok: ["#5fe3ff", '<path d="M14 4v10.5a3.5 3.5 0 1 1-3.5-3.5"/><path d="M14 4c.4 2.4 2 4 4.5 4.2"/>'],
  youtube: ["#ff6f61", '<rect x="3" y="6" width="18" height="12" rx="4"/><path d="M10.5 9.5v5l4.2-2.5z" fill="currentColor"/>'],
  github: ["#c9d1e6", '<path d="M8.5 8 4.5 12l4 4M15.5 8l4 4-4 4M13.2 6.5l-2.4 11"/>'],
};
function renderAbout(a) {
  $("#abApp").textContent = a.app;
  $("#abVer").textContent = "Sürüm " + a.version;
  $("#abMaker").textContent = a.maker;
  $("#abRole").textContent = a.role;
  $("#abBio").textContent = a.bio;
  $("#abHandle").textContent = a.handle;
  $("#abCopy").textContent = a.copyright;
  const box = $("#abSocials");
  box.innerHTML = "";
  for (const s of a.socials) {
    const [color, path] = SOCIAL_ICONS[s.id] || ["#9fb0d6", '<circle cx="12" cy="12" r="8"/>'];
    const b = document.createElement("button");
    b.type = "button"; b.className = "social"; b.style.setProperty("--sc", color);
    b.innerHTML = `<span class="si"><svg viewBox="0 0 24 24">${path}</svg></span><span><b></b><small></small></span><span class="go"></span>`;
    b.querySelector("b").textContent = s.name;
    b.querySelector("small").textContent = s.note;
    b.querySelector(".go").textContent = (s.user || a.handle) + " ↗";
    b.onclick = () => api.open_url(s.url);
    box.appendChild(b);
  }
}

/* ================= kontroller ================= */
$("#btnMic").onclick = async () => setMic(await api.toggle_mic());
$("#btnSleep").onclick = () => api.set_awake(state === "sleeping");
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else document.documentElement.requestFullscreen().catch(() => toast("Tam ekran için F11'e bas."));
}
$("#btnFull").onclick = toggleFullscreen;
$("#btnMin").onclick = () => api.minimize();
$("#btnBg").onclick = () => { toast("Arka plana geçiyorum, dinlemeye devam ediyorum."); setTimeout(() => api.hide(), 600); };
$("#btnQuit").onclick = () => { api.quit(); setTimeout(() => window.close(), 300); };
$("#core").onclick = () => { if (state === "speaking") api.stop_speaking(); };
$("#ask").onsubmit = e => {
  e.preventDefault();
  const v = $("#askInput").value.trim();
  if (!v) return;
  $("#askInput").value = "";
  audioCtx();
  api.send_text(v);
};
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && document.body.classList.contains("map-on")) { closeMap(); return; }
  if (e.key === "Escape" && document.body.classList.contains("bulletin-on")) { closeBulletin(); return; }
  if (e.key === "Escape") { if (document.body.classList.contains("drawer-open")) closeDrawers(); else api.stop_speaking(); }
  if (e.key === "F11") { e.preventDefault(); toggleFullscreen(); }
  if ((e.key || "").toLowerCase() === "m" && e.ctrlKey) { e.preventDefault(); $("#btnMic").click(); }
});

/* ================= yıldız gökyüzü ================= */
const sky = $("#sky"), sg = sky.getContext("2d");
let stars = [];
function resizeSky() {
  const dpr = devicePixelRatio || 1;
  sky.width = innerWidth * dpr; sky.height = innerHeight * dpr;
  sg.setTransform(dpr, 0, 0, dpr, 0, 0);
  stars = Array.from({ length: Math.round(innerWidth * innerHeight / 5200) }, () => ({
    x: Math.random() * innerWidth, y: Math.random() * innerHeight,
    r: Math.random() * 1.1 + .2, a: Math.random() * .6 + .15, p: Math.random() * 6.28, v: Math.random() * .06 + .01,
  }));
}
addEventListener("resize", resizeSky); resizeSky();

/* ================= çekirdek ================= */
const core = $("#core"), g = core.getContext("2d");
const RAYS = 120;
const seeds = Array.from({ length: RAYS }, () => Math.random());
let t0 = performance.now(), smooth = 0;
function accent() { return getComputedStyle(document.body).getPropertyValue("--acc").trim() || "#5fe3ff"; }
function hexA(hex, a) {
  const m = hex.match(/^#?([0-9a-f]{6})$/i);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}
let accCache = "", accFrame = 0;

/* ======== çip tasarımları: her biri kendi çekirdeğini çizer ======== */
const DRAW = {
  /* NOVA — yıldız çekirdek */
  nova(g, c, R, t, lv, st, acc, br, mini) {
    const sleeping = st === "sleeping";
    g.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      const rr = R * (1.95 + i * .32), rot = t * (i % 2 ? -.06 : .09) * (sleeping ? .3 : 1);
      g.strokeStyle = hexA(acc, .10 + i * .03);
      g.setLineDash(i === 1 ? [2, 10] : i === 2 ? [40, 14, 4, 14] : []);
      g.beginPath(); g.arc(c, c, rr, rot, rot + 6.283); g.stroke();
    }
    g.setLineDash([]);
    if (!mini) {
      const tickR = R * 1.72;
      for (let i = 0; i < 72; i++) {
        const a = i / 72 * 6.283 + t * .05, long = i % 6 === 0;
        g.strokeStyle = hexA(acc, long ? .45 : .16); g.beginPath();
        g.moveTo(c + Math.cos(a) * tickR, c + Math.sin(a) * tickR);
        g.lineTo(c + Math.cos(a) * (tickR + (long ? 9 : 4)), c + Math.sin(a) * (tickR + (long ? 9 : 4))); g.stroke();
      }
    }
    if (st === "thinking") {
      g.lineWidth = 2.5; g.strokeStyle = hexA(acc, .85);
      for (let k = 0; k < 3; k++) { const a = t * 2.4 + k * 2.094; g.beginPath(); g.arc(c, c, R * 1.45, a, a + .7); g.stroke(); }
    }
    g.lineCap = "round";
    for (let i = 0; i < RAYS; i += mini ? 2 : 1) {
      const a = i / RAYS * 6.283, wob = Math.sin(t * 2.2 + seeds[i] * 12) * .5 + .5;
      const spike = i % 30 === 0 ? 1.8 : i % 10 === 0 ? 1.25 : 1;
      const len = (R * .12 + R * .55 * lv * (0.45 + wob * .9)) * spike * (sleeping ? .35 : 1), r0 = R * 1.08;
      g.strokeStyle = hexA(acc, (.25 + .6 * lv * wob) * br + .05); g.lineWidth = spike > 1.5 ? 2 : 1.2;
      g.beginPath(); g.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
      g.lineTo(c + Math.cos(a) * (r0 + len), c + Math.sin(a) * (r0 + len)); g.stroke();
    }
    glowAndOrb(g, c, R, lv, acc, br, sleeping);
    g.fillStyle = `rgba(255,255,255,${.55 * br})`;
    const f = R * (.86 + lv * .12) * (1.5 + lv * .8);
    g.beginPath(); g.moveTo(c, c - f); g.quadraticCurveTo(c, c, c + f, c); g.quadraticCurveTo(c, c, c, c + f);
    g.quadraticCurveTo(c, c, c - f, c); g.quadraticCurveTo(c, c, c, c - f); g.fill();
  },

  /* ATLAS — dönen tel kafes küre ve yörünge halkaları */
  atlas(g, c, R, t, lv, st, acc, br, mini) {
    const sleeping = st === "sleeping", sp = sleeping ? .25 : 1;
    // yörünge halkaları (parçalı yaylar)
    const rings = [[1.75, .35, 6], [2.05, -.22, 3], [2.35, .12, 9]];
    rings.forEach(([rr, speed, seg], k) => {
      g.lineWidth = k === 0 ? 2.2 : 1.2; g.strokeStyle = hexA(acc, (k === 0 ? .55 : .25) * br);
      for (let i = 0; i < seg; i++) {
        const a = t * speed * sp + i / seg * 6.283, len = 6.283 / seg * (k === 0 ? .55 : .7);
        g.beginPath(); g.arc(c, c, R * rr * (1 + lv * .05), a, a + len); g.stroke();
      }
    });
    // ekolayzır çubukları
    if (!mini || true) {
      const n = mini ? 48 : 96, r0 = R * 1.25;
      for (let i = 0; i < n; i++) {
        const a = i / n * 6.283 - t * .1 * sp;
        const h = R * (.04 + lv * .32 * (.5 + .5 * Math.sin(i * 1.7 + t * 6)));
        g.strokeStyle = hexA(acc, .35 + lv * .5); g.lineWidth = mini ? 1.4 : 2.2;
        g.beginPath(); g.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
        g.lineTo(c + Math.cos(a) * (r0 + h), c + Math.sin(a) * (r0 + h)); g.stroke();
      }
    }
    // tel kafes küre
    const r = R * (.95 + lv * .08), rot = t * .45 * sp;
    const bodyG = g.createRadialGradient(c - r * .3, c - r * .3, r * .1, c, c, r);
    bodyG.addColorStop(0, hexA(acc, .35 * br)); bodyG.addColorStop(1, hexA(acc, .04));
    g.fillStyle = bodyG; g.beginPath(); g.arc(c, c, r, 0, 6.283); g.fill();
    g.lineWidth = 1; g.strokeStyle = hexA(acc, .7 * br);
    for (let m = 0; m < 8; m++) {                   // boylamlar
      const ph = rot + m / 8 * Math.PI, rx = Math.abs(Math.cos(ph)) * r;
      g.globalAlpha = Math.sin(ph) > 0 ? 1 : .35;
      g.beginPath(); g.ellipse(c, c, Math.max(rx, .5), r, 0, 0, 6.283); g.stroke();
    }
    g.globalAlpha = 1;
    for (let l = -2; l <= 2; l++) {                 // enlemler
      const y = c + l * r / 3, w = Math.sqrt(Math.max(0, r * r - (l * r / 3) ** 2));
      g.beginPath(); g.ellipse(c, y, w, w * .22, 0, 0, 6.283); g.stroke();
    }
    g.strokeStyle = hexA(acc, .9 * br); g.lineWidth = 1.6; g.beginPath(); g.arc(c, c, r, 0, 6.283); g.stroke();
    // merkez ışık
    const glow = g.createRadialGradient(c, c, 0, c, c, R * (1.7 + lv));
    glow.addColorStop(0, hexA(acc, .35 * br)); glow.addColorStop(1, hexA(acc, 0));
    g.fillStyle = glow; g.beginPath(); g.arc(c, c, R * (1.7 + lv), 0, 6.283); g.fill();
    g.fillStyle = `rgba(255,248,230,${.9 * br})`; g.beginPath(); g.arc(c, c, R * (.08 + lv * .06), 0, 6.283); g.fill();
    if (st === "thinking") {
      g.strokeStyle = hexA(acc, .9); g.lineWidth = 3;
      const a = t * 3; g.beginPath(); g.arc(c, c, R * 1.5, a, a + 1.2); g.stroke();
      g.beginPath(); g.arc(c, c, R * 1.5, a + 3.14, a + 4.34); g.stroke();
    }
  },

  /* LYRA — ses dalgası çiçeği */
  lyra(g, c, R, t, lv, st, acc, br, mini) {
    const sleeping = st === "sleeping", sp = sleeping ? .3 : 1;
    // yayılan dalga halkaları
    for (let k = 0; k < 4; k++) {
      const ph = ((t * .35 * sp + k / 4) % 1), rr = R * (1.2 + ph * 1.4);
      g.strokeStyle = hexA(acc, (1 - ph) * .35 * br); g.lineWidth = 1.5;
      g.beginPath(); g.arc(c, c, rr, 0, 6.283); g.stroke();
    }
    // taç yapraklar: üst üste binen gül eğrileri
    const layers = [[5, .0, .55], [7, 1.3, .4], [9, 2.6, .28]];
    g.globalCompositeOperation = "lighter";
    layers.forEach(([k, off, alpha], li) => {
      g.beginPath();
      for (let i = 0; i <= 240; i++) {
        const a = i / 240 * 6.283;
        const amp = .22 + lv * .45 + (sleeping ? -.1 : 0);
        const rr = R * (1.0 + amp * Math.sin(k * a + t * (1.2 + li * .4) * sp + off));
        const x = c + Math.cos(a) * rr, y = c + Math.sin(a) * rr;
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.closePath();
      g.fillStyle = hexA(acc, alpha * .35 * br); g.fill();
      g.strokeStyle = hexA(acc, alpha * br); g.lineWidth = 1.3; g.stroke();
    });
    g.globalCompositeOperation = "source-over";
    // yumuşak çekirdek
    const r = R * (.42 + lv * .12);
    const body = g.createRadialGradient(c, c, 0, c, c, r * 2.2);
    body.addColorStop(0, `rgba(255,255,255,${.95 * br})`); body.addColorStop(.35, hexA(acc, .7 * br)); body.addColorStop(1, hexA(acc, 0));
    g.fillStyle = body; g.beginPath(); g.arc(c, c, r * 2.2, 0, 6.283); g.fill();
    if (st === "thinking") {
      for (let k = 0; k < 6; k++) {
        const a = t * 2 + k * 1.047; g.fillStyle = hexA(acc, .9);
        g.beginPath(); g.arc(c + Math.cos(a) * R * 1.55, c + Math.sin(a) * R * 1.55, 3.2, 0, 6.283); g.fill();
      }
    }
  },

  /* KRONOS — kırık prizma, keskin çokgenler */
  kronos(g, c, R, t, lv, st, acc, br, mini) {
    const sleeping = st === "sleeping", sp = sleeping ? .2 : 1;
    const poly = (n, r, rot, stroke, w, fill) => {
      g.beginPath();
      for (let i = 0; i <= n; i++) { const a = rot + i / n * 6.283; const x = c + Math.cos(a) * r, y = c + Math.sin(a) * r; i ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.closePath(); if (fill) { g.fillStyle = fill; g.fill(); } g.strokeStyle = stroke; g.lineWidth = w; g.stroke();
    };
    // dış altıgenler
    poly(6, R * 2.3, t * .08 * sp, hexA(acc, .18 * br), 1);
    poly(6, R * 2.05, -t * .12 * sp + .52, hexA(acc, .28 * br), 1.2);
    // testere dişli kenar
    const n = mini ? 36 : 72;
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const a = i / n * 6.283 + t * .2 * sp;
      const glitch = st === "speaking" ? (seeds[i % RAYS] - .5) * lv * .5 : 0;
      const rr = R * (i % 2 ? 1.35 : 1.6 + lv * .7 + glitch);
      const x = c + Math.cos(a) * rr, y = c + Math.sin(a) * rr; i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.closePath(); g.fillStyle = hexA(acc, .07 * br); g.fill(); g.strokeStyle = hexA(acc, .65 * br); g.lineWidth = 1.2; g.stroke();
    // iç üçgenler
    poly(3, R * (1.12 + lv * .1), t * .5 * sp, hexA(acc, .85 * br), 2);
    poly(3, R * (1.12 + lv * .1), -t * .5 * sp + Math.PI, hexA(acc, .5 * br), 1.4);
    // kırık prizma çekirdek
    const r = R * (.55 + lv * .12);
    const body = g.createLinearGradient(c - r, c - r, c + r, c + r);
    body.addColorStop(0, hexA(acc, .95 * br)); body.addColorStop(1, hexA(acc, .25 * br));
    g.beginPath(); g.moveTo(c, c - r); g.lineTo(c + r * .7, c); g.lineTo(c, c + r); g.lineTo(c - r * .7, c); g.closePath();
    g.fillStyle = body; g.fill();
    g.strokeStyle = `rgba(255,235,230,${.7 * br})`; g.lineWidth = 1;
    g.beginPath(); g.moveTo(c - r * .35, c - r * .5); g.lineTo(c + r * .1, c + r * .05); g.lineTo(c - r * .05, c + r * .6); g.stroke();
    g.beginPath(); g.moveTo(c + r * .1, c + r * .05); g.lineTo(c + r * .5, c - r * .15); g.stroke();
    const glow = g.createRadialGradient(c, c, 0, c, c, R * (1.6 + lv));
    glow.addColorStop(0, hexA(acc, .3 * br)); glow.addColorStop(1, hexA(acc, 0));
    g.fillStyle = glow; g.beginPath(); g.arc(c, c, R * (1.6 + lv), 0, 6.283); g.fill();
    if (st === "thinking") { const a = t * 4; g.strokeStyle = hexA(acc, .95); g.lineWidth = 2.5; poly(3, R * 1.8, a, hexA(acc, .9), 2.5); }
  },

  /* VEGA — atom: üç yörünge, dönen elektronlar, titreşen çekirdek */
  vega(g, c, R, t, lv, st, acc, br, mini) {
    const sp = st === "sleeping" ? .25 : 1, fast = st === "thinking" ? 2.4 : 1;
    const glow = g.createRadialGradient(c, c, 0, c, c, R * (1.9 + lv));
    glow.addColorStop(0, hexA(acc, .28 * br)); glow.addColorStop(1, hexA(acc, 0));
    g.fillStyle = glow; g.beginPath(); g.arc(c, c, R * (1.9 + lv), 0, 6.283); g.fill();
    const rx = R * (1.75 + lv * .18), ry = R * (.55 + lv * .06);
    for (let k = 0; k < 3; k++) {
      const rot = k * Math.PI / 3 + t * .06 * sp;
      g.strokeStyle = hexA(acc, .5 * br); g.lineWidth = mini ? 1 : 1.4;
      g.beginPath(); g.ellipse(c, c, rx, ry, rot, 0, 6.283); g.stroke();
      const cr = Math.cos(rot), sr = Math.sin(rot);
      for (let tr = 6; tr >= 0; tr--) {                     // elektron ve izi
        const a = (t - tr * .045) * (1.5 + k * .45) * sp * fast + k * 2.1;
        const x = Math.cos(a) * rx, y = Math.sin(a) * ry;
        const ex = c + x * cr - y * sr, ey = c + x * sr + y * cr;
        g.fillStyle = tr ? hexA(acc, (1 - tr / 7) * .45 * br) : `rgba(255,255,255,${.95 * br})`;
        g.beginPath(); g.arc(ex, ey, R * (tr ? .045 : .075) * (1 + lv * .4), 0, 6.283); g.fill();
      }
    }
    const nr = R * (.42 + lv * .14);
    for (let i = 0; i < 7; i++) {                            // çekirdek: proton/nötron kümesi
      const a = i / 7 * 6.283 + t * .4 * sp, d = i ? nr * .5 : 0;
      const jx = (seeds[i] - .5) * lv * R * .18, jy = (seeds[i + 7] - .5) * lv * R * .18;
      const x = c + Math.cos(a) * d + jx, y = c + Math.sin(a) * d + jy, r = nr * .48;
      const b = g.createRadialGradient(x - r * .3, y - r * .3, r * .1, x, y, r);
      b.addColorStop(0, `rgba(255,255,255,${.95 * br})`); b.addColorStop(1, hexA(acc, (i % 2 ? .75 : .5) * br));
      g.fillStyle = b; g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill();
    }
  },

  /* ORION — radar: dönen tarama, hedef noktaları, artı işareti */
  orion(g, c, R, t, lv, st, acc, br, mini) {
    const sp = st === "sleeping" ? .2 : 1, Rr = R * 2.1;
    g.lineWidth = 1;
    for (let k = 1; k <= 4; k++) { g.strokeStyle = hexA(acc, (k === 4 ? .5 : .2) * br); g.beginPath(); g.arc(c, c, Rr * k / 4, 0, 6.283); g.stroke(); }
    g.strokeStyle = hexA(acc, .18 * br);
    g.beginPath(); g.moveTo(c - Rr, c); g.lineTo(c + Rr, c); g.moveTo(c, c - Rr); g.lineTo(c, c + Rr); g.stroke();
    if (!mini) for (let i = 0; i < 60; i++) {
      const a = i / 60 * 6.283, l = i % 5 ? 5 : 11;
      g.strokeStyle = hexA(acc, (i % 5 ? .25 : .55) * br); g.beginPath();
      g.moveTo(c + Math.cos(a) * Rr, c + Math.sin(a) * Rr); g.lineTo(c + Math.cos(a) * (Rr + l), c + Math.sin(a) * (Rr + l)); g.stroke();
    }
    const sweep = t * (st === "thinking" ? 3.2 : 1.3) * sp;
    for (let i = 0; i < 28; i++) {                            // tarama ışını (iz bırakan dilim)
      const a0 = sweep - i * .035;
      g.fillStyle = hexA(acc, (1 - i / 28) * .32 * br);
      g.beginPath(); g.moveTo(c, c); g.arc(c, c, Rr, a0 - .035, a0); g.closePath(); g.fill();
    }
    g.strokeStyle = hexA(acc, .95 * br); g.lineWidth = 2;
    g.beginPath(); g.moveTo(c, c); g.lineTo(c + Math.cos(sweep) * Rr, c + Math.sin(sweep) * Rr); g.stroke();
    for (let i = 0; i < 6; i++) {                             // hedefler: ışın geçince parlar
      const a = seeds[i * 3] * 6.283, d = Rr * (.3 + seeds[i * 3 + 1] * .62);
      let diff = ((sweep - a) % 6.283 + 6.283) % 6.283;
      const f = Math.max(0, 1 - diff / 2.5);
      g.fillStyle = hexA(acc, (.12 + f * .88) * br);
      g.beginPath(); g.arc(c + Math.cos(a) * d, c + Math.sin(a) * d, R * (.05 + f * .05), 0, 6.283); g.fill();
    }
    const n = mini ? 32 : 64;                                 // ses halkası
    for (let i = 0; i < n; i++) {
      const a = i / n * 6.283, h = R * (.05 + lv * .35 * (.5 + .5 * Math.sin(i * 2.3 + t * 7)));
      g.strokeStyle = hexA(acc, .3 + lv * .6); g.lineWidth = mini ? 1.2 : 2;
      g.beginPath(); g.moveTo(c + Math.cos(a) * (Rr + 14), c + Math.sin(a) * (Rr + 14));
      g.lineTo(c + Math.cos(a) * (Rr + 14 + h), c + Math.sin(a) * (Rr + 14 + h)); g.stroke();
    }
    const r = R * (.38 + lv * .14);                           // merkez: elmas
    g.fillStyle = hexA(acc, .9 * br);
    g.beginPath(); g.moveTo(c, c - r); g.lineTo(c + r, c); g.lineTo(c, c + r); g.lineTo(c - r, c); g.closePath(); g.fill();
    g.strokeStyle = `rgba(255,255,255,${.8 * br})`; g.lineWidth = 1.5; g.beginPath(); g.arc(c, c, r * 1.45, 0, 6.283); g.stroke();
  },

  /* NEBULA — sarmal galaksi: yıldız tozu kolları ve parlak merkez */
  nebula(g, c, R, t, lv, st, acc, br, mini) {
    const sp = st === "sleeping" ? .25 : 1, fast = st === "thinking" ? 2.2 : 1;
    const haze = g.createRadialGradient(c, c, 0, c, c, R * 2.5);
    haze.addColorStop(0, hexA(acc, .32 * br)); haze.addColorStop(.5, hexA(acc, .08 * br)); haze.addColorStop(1, hexA(acc, 0));
    g.fillStyle = haze; g.beginPath(); g.arc(c, c, R * 2.5, 0, 6.283); g.fill();
    g.globalCompositeOperation = "lighter";
    const N = mini ? 160 : 340;
    for (let i = 0; i < N; i++) {
      const s1 = seeds[i % RAYS], s2 = seeds[(i * 7) % RAYS], d = i / N;
      const arm = i % 3, rr = R * (.18 + d * (2.05 + lv * .25));
      const a = arm * 2.094 + d * 4.6 + t * .22 * sp * fast * (1.5 - d) + (s1 - .5) * .45;
      const x = c + Math.cos(a) * rr + (s2 - .5) * R * .14, y = c + Math.sin(a) * rr * .82 + (s1 - .5) * R * .14;
      const tw = .6 + .4 * Math.sin(t * 3 + i);
      g.fillStyle = i % 5 ? hexA(acc, (1 - d * .7) * .9 * tw * br) : `rgba(255,255,255,${(1 - d * .7) * .95 * tw * br})`;
      const sz = (mini ? 1.2 : 1.7) + (1 - d) * 2 + lv * 1.6;
      g.fillRect(x - sz / 2, y - sz / 2, sz, sz);
    }
    g.globalCompositeOperation = "source-over";
    const r = R * (.5 + lv * .2);
    const core = g.createRadialGradient(c, c, 0, c, c, r);
    core.addColorStop(0, `rgba(255,255,255,${.95 * br})`); core.addColorStop(.4, hexA(acc, .7 * br)); core.addColorStop(1, hexA(acc, 0));
    g.fillStyle = core; g.beginPath(); g.ellipse(c, c, r, r * .82, 0, 0, 6.283); g.fill();
  },

  /* PIXEL — 8-bit piksel yüz: kare parçacıklar, göz kırpan gözler, piksel ekolayzır */
  pixel(g, c, R, t, lv, st, acc, br, mini) {
    const s = Math.max(2, Math.round(R * (mini ? .2 : .14)));
    const r0 = R * (1.1 + lv * .25);
    const n = Math.ceil(r0 / s) + 1;
    for (let gy = -n; gy <= n; gy++) for (let gx = -n; gx <= n; gx++) {       // piksel küre
      const x = gx * s, y = gy * s, d = Math.hypot(x + s / 2, y + s / 2);
      if (d > r0) continue;
      const fl = seeds[((gx + 40) * 7 + (gy + 40) * 13) % RAYS];
      const on = .35 + .65 * (1 - d / r0) + (Math.sin(t * 5 + fl * 20) * .15 * (st === "thinking" ? 2 : 1));
      g.fillStyle = hexA(acc, Math.max(.1, Math.min(1, on)) * br);
      g.fillRect(Math.round(c + x) + 1, Math.round(c + y) + 1, s - 2, s - 2);
    }
    const blink = (t % 4.2) < .14 || st === "sleeping";                         // yüz (ızgaraya hizalı)
    const cell = (gx, gy, w = 1, h = 1) => g.fillRect(Math.round(c + gx * s), Math.round(c + gy * s), w * s, h * s);
    g.fillStyle = "rgba(3,8,2,.92)";
    if (blink) { cell(-3, -1, 2, .5); cell(1, -1, 2, .5); }
    else { cell(-3, -2, 2, 2); cell(1, -2, 2, 2); }
    if (st === "speaking") cell(-2, 1, 4, 1 + Math.round(lv * 2));
    else { cell(-3, 1); cell(2, 1); cell(-2, 2, 4, 1); }
    const bars = mini ? 12 : 24;                                                // piksel ekolayzır
    for (let i = 0; i < bars; i++) {
      const a = i / bars * 6.283 + t * .15, k = 1 + Math.round(lv * 4 * (.5 + .5 * Math.sin(i * 1.9 + t * 8)));
      for (let j = 0; j < k; j++) {
        const rr = r0 + s * 1.2 + j * s * 1.1;
        g.fillStyle = hexA(acc, (j === k - 1 ? .95 : .55) * br);
        g.fillRect(Math.round(c + Math.cos(a) * rr - s / 2), Math.round(c + Math.sin(a) * rr - s / 2), s - 1, s - 1);
      }
    }
    if (st === "thinking") for (let k = 0; k < 4; k++) {
      const a = t * 3 + k * 1.571, rr = r0 + s * 7;
      g.fillStyle = hexA(acc, .95); g.fillRect(Math.round(c + Math.cos(a) * rr), Math.round(c + Math.sin(a) * rr), s, s);
    }
  },
};
/* ---------- çip geçişi: eski çekirdek dönerek içe çöker, ışık patlar, yeni çekirdek açılır ---------- */
const CHIP_FX = { from: null, fromAcc: "#ffffff", start: -1, dur: 1150 };
const CHIP_ORDER = ["nova", "atlas", "lyra", "kronos", "vega", "orion", "nebula", "pixel"];
function chipTransition(fromId, fromAcc) {
  CHIP_FX.from = fromId; CHIP_FX.fromAcc = fromAcc || "#ffffff"; CHIP_FX.start = performance.now();
  chipWhoosh();
}
function drawChipCore(g, c, R, t, lv, st, acc, br, id, now) {
  const draw = DRAW[id] || DRAW.nova;
  const p = CHIP_FX.start < 0 ? 1 : (now - CHIP_FX.start) / CHIP_FX.dur;
  if (p >= 1 || !CHIP_FX.from || !DRAW[CHIP_FX.from]) { draw(g, c, R, t, lv, st, acc, br); return; }
  const ease = x => 1 - Math.pow(1 - x, 3);
  if (p < .45) {
    const q = p / .45, s = 1 - ease(q) * .85;
    g.save(); g.globalAlpha = 1 - q * .55; g.translate(c, c); g.rotate(q * 1.8); g.scale(s, s); g.translate(-c, -c);
    DRAW[CHIP_FX.from](g, c, R, t, Math.min(1, lv + q * .7), st, CHIP_FX.fromAcc, br); g.restore();
  } else {
    const q = (p - .45) / .55, s = .12 + ease(q) * .88;
    g.save(); g.globalAlpha = Math.min(1, q * 1.7); g.translate(c, c); g.rotate((1 - ease(q)) * -1.4); g.scale(s, s); g.translate(-c, -c);
    draw(g, c, R, t, Math.min(1, lv + (1 - q) * .6), st, acc, br); g.restore();
  }
  const fl = Math.max(0, 1 - Math.abs(p - .45) / .16);                 // ortada beyaz flaş
  if (fl > 0) {
    const gr = g.createRadialGradient(c, c, 0, c, c, R * 1.8);
    gr.addColorStop(0, `rgba(255,255,255,${.95 * fl})`); gr.addColorStop(.4, hexA(acc, .5 * fl)); gr.addColorStop(1, hexA(acc, 0));
    g.fillStyle = gr; g.beginPath(); g.arc(c, c, R * 1.8, 0, 6.283); g.fill();
  }
  for (let k = 0; k < 3; k++) {                                           // yayılan şok halkaları
    const q = (p - .42 - k * .08) / .5; if (q <= 0 || q >= 1) continue;
    g.strokeStyle = hexA(k === 1 ? CHIP_FX.fromAcc : acc, (1 - q) * .85); g.lineWidth = 3.5 * (1 - q) + .5;
    g.beginPath(); g.arc(c, c, R * (.35 + ease(q) * 2.6), 0, 6.283); g.stroke();
  }
  if (p > .42 && p < .97) {                                               // parçacık patlaması
    const q = (p - .42) / .55;
    for (let i = 0; i < 48; i++) {
      const a = seeds[i] * 6.283, d = R * (.25 + ease(q) * (1.6 + seeds[(i + 48) % seeds.length] * 1.4));
      g.fillStyle = hexA(i % 3 ? acc : CHIP_FX.fromAcc, (1 - q) * .95);
      const z = 3.2 * (1 - q) + .8; g.fillRect(c + Math.cos(a) * d - z / 2, c + Math.sin(a) * d - z / 2, z, z);
    }
  }
}
/* Geçiş sesi: yükselip alçalan "vuuş" ve kısa bir çan */
function chipWhoosh() {
  try {
    const ac = chipWhoosh.ac || (chipWhoosh.ac = new (window.AudioContext || window.webkitAudioContext)());
    if (ac.state === "suspended") ac.resume();
    const now = ac.currentTime, len = .9;
    const buf = ac.createBuffer(1, Math.round(ac.sampleRate * len), ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource(); src.buffer = buf;
    const bp = ac.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(300, now); bp.frequency.exponentialRampToValueAtTime(2800, now + .42); bp.frequency.exponentialRampToValueAtTime(500, now + len);
    const gn = ac.createGain(); gn.gain.setValueAtTime(0, now); gn.gain.linearRampToValueAtTime(.16, now + .4); gn.gain.exponentialRampToValueAtTime(.001, now + len);
    src.connect(bp); bp.connect(gn); gn.connect(ac.destination); src.start(now); src.stop(now + len);
    const o = ac.createOscillator(), og = ac.createGain(); o.type = "sine";
    o.frequency.setValueAtTime(880, now + .5); o.frequency.exponentialRampToValueAtTime(1320, now + .75);
    og.gain.setValueAtTime(0, now + .5); og.gain.linearRampToValueAtTime(.08, now + .53); og.gain.exponentialRampToValueAtTime(.001, now + 1.2);
    o.connect(og); og.connect(ac.destination); o.start(now + .5); o.stop(now + 1.25);
  } catch (e) {}
}
function glowAndOrb(g, c, R, lv, acc, br, sleeping) {
  const glowR = R * (1.6 + lv * .5);
  const glow = g.createRadialGradient(c, c, R * .2, c, c, glowR);
  glow.addColorStop(0, hexA(acc, .55 * br)); glow.addColorStop(.5, hexA(acc, .12 * br)); glow.addColorStop(1, hexA(acc, 0));
  g.fillStyle = glow; g.beginPath(); g.arc(c, c, glowR, 0, 6.283); g.fill();
  const pr = R * (.86 + lv * .12);
  const body = g.createRadialGradient(c - pr * .3, c - pr * .35, pr * .1, c, c, pr);
  body.addColorStop(0, "#ffffff"); body.addColorStop(.35, hexA(acc, .95)); body.addColorStop(1, hexA(acc, .15));
  g.globalAlpha = sleeping ? .45 + .25 * br : 1;
  g.fillStyle = body; g.beginPath(); g.arc(c, c, pr, 0, 6.283); g.fill();
  g.globalAlpha = 1;
  g.strokeStyle = "rgba(255,255,255,.35)"; g.lineWidth = 1; g.beginPath(); g.arc(c, c, pr * 1.06, 0, 6.283); g.stroke();
}

function frame(now) {
  const t = (now - t0) / 1000;
  // gökyüzü
  sg.clearRect(0, 0, innerWidth, innerHeight);
  for (const s of stars) {
    s.y -= s.v; if (s.y < 0) { s.y = innerHeight; s.x = Math.random() * innerWidth; }
    sg.globalAlpha = s.a * (.6 + .4 * Math.sin(t * 1.3 + s.p));
    sg.fillStyle = "#cfd8ff";
    sg.beginPath(); sg.arc(s.x, s.y, s.r, 0, 6.283); sg.fill();
  }
  sg.globalAlpha = 1;

  // çekirdek boyutu
  const dpr = devicePixelRatio || 1;
  const size = core.clientWidth;
  if (core.width !== Math.round(size * dpr)) { core.width = core.height = Math.round(size * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, size, size);
  if (accFrame++ % 15 === 0) accCache = accent();
  const acc = accCache;
  const c = size / 2;
  const R = size * .2;

  let target = 0;
  if (state === "speaking") target = (outLevel = readOutLevel());
  else if (state === "listening" || state === "hearing") target = micLevel;
  else if (state === "thinking") target = .25 + .15 * Math.sin(t * 6);
  smooth += (target - smooth) * .22;
  const sleeping = state === "sleeping";
  const breathe = sleeping ? .5 + .5 * Math.sin(t * .9) : 1;

  drawChipCore(g, c, R, t, smooth, state, acc, breathe, chipId, now);

  // çip kartlarındaki küçük önizlemeler
  if (activeTab === "chips" && accFrame % 2 === 0) {
    for (const cv of $$("#chipGrid canvas")) {
      const w = cv.clientWidth; if (!w) continue;
      if (cv.width !== Math.round(w * dpr)) { cv.width = cv.height = Math.round(w * dpr); }
      const pg = cv.getContext("2d"); pg.setTransform(dpr, 0, 0, dpr, 0, 0); pg.clearRect(0, 0, w, w);
      const id = cv.dataset.chip, col = CHIP_COLORS[id];
      const lv = .35 + .25 * Math.sin(t * 2.3 + id.length);
      DRAW[id](pg, w / 2, w * .2, t, lv, "speaking", col, 1, true);
    }
  }

  micLevel *= .92;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* ================= başlat ================= */
whenReady().then(async a => {
  api = a;
  info = await api.init();
  $("#ver").textContent = "Kişisel asistan · v" + info.version;
  const sel = $("#voiceSel");
  sel.innerHTML = "";
  for (const v of info.voices) sel.add(new Option(v.name, v.id));
  renderAbout(info.about);
  applyChip(info.chip, info.chips);
  document.body.classList.toggle("no-transcript", !info.settings.show_transcript);
  holoUI(info.settings.holo_ui);
  showFacts();
  setMic(info.mic);
  setState(info.awake ? (info.mic ? "listening" : "idle") : "sleeping");
  if (!info.ready) $("#setupNotice").hidden = false;
  timers = info.timers || []; renderTimers();
  if (info.update) showUpdate(info.update);
  let tab = "calendar"; try { tab = localStorage.getItem("nova.tab") || "calendar"; } catch (e) {}
  selectTab(tab);
  calEvents = await api.cal_list() || []; renderCal();
  loadWeather(); loadRates();
  renderTv(info.tv || []);
  setInterval(loadWeather, 15 * 60 * 1000);
  setInterval(loadRates, 10 * 60 * 1000);
  setInterval(() => { if (activeTab === "news") loadNews(newsCat); }, 10 * 60 * 1000);
  $("#askInput").focus();
});

/* ================= tarayıcıda önizleme (?demo) ================= */
function demoApi() {
  const settings = { user_name: "Samet", provider: "gemini", custom_url: "http://localhost:11434/v1", custom_key: "", custom_model: "llama3.1",
    instagram_user: "xsametsahinx", tiktok_user: "xsametsahinx", youtube_user: "xsametsahinx", github_user: "pepsicosamet-arch", gemini_key: "", gemini_model: "gemini-3.8-flash",
    openai_key: "", openai_model: "gpt-4o-mini", web_search: true, voice: "tr-TR-AhmetNeural", rate: 0, speak: true,
    continuous: true, sensitivity: 1, language: "tr-TR", city: "İstanbul", fullscreen: true,
    wake_words: "nova, uyan", sleep_words: "uyu, uyku moduna geç, beklemeye geç" };
  const about = {"app":"NOVA","version":"1.3.0","maker":"Samet Şahin","role":"NOVA'yı tasarlayan ve geliştiren kişi","bio":"NOVA'yı sıfırdan tasarlayıp geliştirdim. Yeni özellikleri, geliştirme sürecini ve perde arkasını sosyal medya hesaplarımda paylaşıyorum.","handle":"@xsametsahinx","socials":[{"id":"instagram","name":"Instagram","url":"https://www.instagram.com/xsametsahinx/","note":"Yeni özellikler ve perde arkası"},{"id":"tiktok","name":"TikTok","url":"https://www.tiktok.com/@xsametsahinx","note":"Kısa videolar ve denemeler"},{"id":"youtube","name":"YouTube","url":"https://www.youtube.com/@xsametsahinx","note":"Uzun videolar ve anlatımlar"},{"id":"github","name":"GitHub","url":"https://github.com/xsametsahinx","note":"Projeler ve kaynak kod"}],"copyright":"© 2026 Samet Şahin. Tüm hakları saklıdır."};
  let mic = true;
  setInterval(() => { if (state === "listening") micLevel = Math.max(micLevel, Math.random() ** 3); }, 120);
  setTimeout(() => window.novaEvent({ type: "stats", cpu: 18, ram: 46, battery: 82, plugged: true }), 300);
  return {
    init: async () => ({ app: "NOVA", version: "1.3.0", about, settings, voices: [{ id: "tr-TR-AhmetNeural", name: "Ahmet (Türkçe, erkek)" }, { id: "tr-TR-EmelNeural", name: "Emel (Türkçe, kadın)" }], state: "listening", awake: true, mic, ready: true, timers: [{ id: 1, label: "Çay", end: Date.now() + 540000 }], update: { available: true, latest: "1.3.1" } }),
    send_text: async t => { addMsg("user", t); setState("thinking"); setTimeout(() => { addMsg("nova", "Bu bir önizleme. Gerçek uygulamada yanıtı Gemini ya da ChatGPT verir."); setState("listening"); }, 1200); },
    speech_done: async () => {}, stop_speaking: async () => {}, cancel_timer: async () => {},
    daily_bulletin: async () => {}, model3d: async () => {}, studio_design: async () => {}, studio_plan: async () => {}, studio_sync: async () => {},
    save_image: async () => ({ ok: true, path: "Resimler\\NOVA Tasarımlar" }), save_images: async (n, it) => ({ ok: true, folder: "Resimler\\NOVA Tasarımlar" }),
    save_text: async (n) => ({ ok: true, path: n }), studio_video: async () => {}, studio_reply: async () => {}, save_model: async (n, b, e) => ({ ok: true, path: n + "." + e }),
    contacts: async () => [], apps: async () => ({ whatsapp: true }), phone_info: async () => ({ enabled: false }), hide: async () => {}, msg_send: async () => ({ ok: true, text: "Demo" }), msg_confirm: async () => true, share: async () => true,
    toggle_mic: async () => (mic = !mic), set_awake: async a => setState(a ? "listening" : "sleeping"),
    save_settings: async v => ({ settings: Object.assign(settings, v), ready: true }),
    test_brain: async () => ({ ok: true, text: "Önizleme modu." }),
    open_url: async u => window.open(u, "_blank"), minimize: async () => {}, quit: async () => {}, log_js: async () => {},
    get_news: async c => ({ ok: true, items: [
      { title: "Merkez Bankası faiz kararını açıkladı", source: "NTV", ts: Date.now() / 1000 - 900, link: "#" },
      { title: "Yeni nesil yapay zekâ modelleri tanıtıldı", source: "TRT Haber", ts: Date.now() / 1000 - 3600, link: "#" },
      { title: "Meteoroloji'den Ege için sağanak uyarısı", source: "NTV", ts: Date.now() / 1000 - 7200, link: "#" },
      { title: "Milli takımın aday kadrosu belli oldu", source: "TRT Haber", ts: Date.now() / 1000 - 11000, link: "#" },
      { title: "Uzay teleskobundan yeni galaksi görüntüleri", source: "BBC Türkçe", ts: Date.now() / 1000 - 20000, link: "#" }] }),
    read_news: async () => true,
    get_weather: async () => ({ ok: true, city: "Manisa", temp: 17, feels: 15, desc: "Parçalı bulutlu", icon: "⛅", wind: 12,
      days: [["Bugün","⛅",19,9],["Çar","🌦",17,10],["Per","☀",21,8],["Cum","☀",22,9],["Cmt","🌧",16,11]].map(([day, icon, max, min]) => ({ day, icon, max, min })) }),
    get_rates: async () => ({ ok: true, time: "03:20", rates: { USD: 41.92, EUR: 48.35, GBP: 55.1, ALTIN: 5612.4 } }),
    geocode: async q => null,
    cal_list: async () => [{ id: "a", title: "Dişçi randevusu", date: isoDate(new Date()), time: "15:30" }, { id: "b", title: "Toplantı", date: isoDate(new Date(Date.now() + 2 * 864e5)), time: "09:00" }],
    cal_add: async e => ({ ok: true, events: [...calEvents, { ...e, id: String(Math.random()) }] }),
    cal_delete: async id => calEvents.filter(e => e.id !== id),
    add_timer: async () => true, add_alarm: async (t, l) => "Alarm kuruldu",
    notes_list: async () => [{ time: "03.11.2026 02:10", text: "Markete git" }], note_add: async t => [{ time: "", text: t }], note_delete: async () => [],
    check_update: async () => ({ ok: true, available: true, latest: "1.3.1", current: "1.3.0" }), install_update: async () => ({ ok: true }),
  };
}
})();
