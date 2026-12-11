/* NOVA Android — Samet Şahin
   Arayüz + komutlar + beyin (Gemini). Telefonun yetenekleri window.Native köprüsünden gelir
   (MainActivity.java). Tarayıcıda açılırsa köprü yoktur; o zaman tarayıcı API'lerine düşer. */
"use strict";
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const N = window.Native || null;
const REPO = "pepsicosamet-arch/NOVA";
const tr = s => (s || "").toLocaleLowerCase("tr-TR");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ================= ayarlar ================= */
const DEF = { gemini_key: "", gemini_model: "gemini-2.5-flash", user_name: "", city: "İstanbul", chip: "nova",
  handsfree: true, show_caption: false, keep_awake: false, pc_first: true, pc_base: "", pc_token: "",
  tuya_key: "", tuya_secret: "", tuya_region: "eu", tuya_device: "",
  holo_ui: false, chip_auto: "", routines: {}, bulletin_sections: "gundem,yerel,ekonomi,dunya,spor", bulletin_length: "orta", provider: "gemini", openai_key: "", openai_model: "gpt-4o-mini", custom_url: "", custom_key: "", custom_model: "", memories: [] };
const S = (() => { let o = {}; try { o = JSON.parse(localStorage.getItem("nova") || "{}"); } catch (e) {} return Object.assign({}, DEF, o); })();
if (!S.v2) { S.handsfree = true; S.v2 = true; try { localStorage.setItem("nova", JSON.stringify(S)); } catch (e) {} }
function save(patch) { Object.assign(S, patch || {}); try { localStorage.setItem("nova", JSON.stringify(S)); } catch (e) {} }
const store = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || "null"); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } };

/* ================= köprü ================= */
const pending = {}; let seq = 0;
function webFetch(url, method, headers, body) {
  return fetch(url, { method, headers, body: body || undefined }).then(async r => ({ status: r.status, body: await r.text() })).catch(e => ({ status: 0, body: String(e) }));
}
function nativeHttp(url, method, headers, body) {
  return new Promise(res => {
    const id = "h" + (++seq); pending[id] = res;
    N.http(id, method, url, JSON.stringify(headers), body || "");
    setTimeout(() => { if (pending[id]) { delete pending[id]; res({ status: 0, body: "zaman aşımı" }); } }, 150000);
  });
}
async function http(url, { method = "GET", headers = {}, body = "" } = {}) {
  if (!N) return webFetch(url, method, headers, body);
  let r = await nativeHttp(url, method, headers, body);
  if (r.status === 0) {                       // telefonun ağ katmanı başarısızsa WebView üzerinden dene
    const w = await webFetch(url, method, headers, body);
    if (w.status) return w;
    r.body = (r.body || "") + " | " + (w.body || "");
  }
  return r;
}
async function getJSON(url, opt) { const r = await http(url, opt); try { return { status: r.status, data: JSON.parse(r.body) }; } catch (e) { return { status: r.status, data: null, text: r.body }; } }
const openUrl = u => N ? N.openUrl(u) : window.open(u, "_blank");
function toast(t, ms = 2600) { const el = $("#toast"); el.textContent = t; el.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("show"), ms); }

window.__native = (type, data) => {
  switch (type) {
    case "http": { const o = JSON.parse(data); const f = pending[o.id]; if (f) { delete pending[o.id]; f(o); } break; }
    case "listen_start": setState("listening"); break;
    case "hearing": setState("hearing"); break;
    case "rms": micLevel = Math.max(micLevel, Math.min(1, Math.max(0, (parseFloat(data) + 2) / 11))); break;
    case "partial": $("#partial").textContent = data; break;
    case "listen_end": if (state === "listening" || state === "hearing") setState("thinking"); break;
    case "heard": $("#partial").textContent = ""; listen.dialogShown = false; netFails = 0; if (data) handle(data, true); else { setState("idle"); keepListening(400); } break;
    case "listen_error": onListenError(data); break;
    case "speak_done": onSpeakDone(data); break;
    case "mic_permission": if (data !== "1") toast("Mikrofon izni olmadan seni duyamam."); else keepListening(500); break;
    case "shared_text": go("home"); handle(data, false); break;
    case "app_pause": appHidden = true; clearTimeout(listenTimer); if (state === "listening" || state === "hearing") { N && N.stopListen(); setState("idle"); } break;
    case "app_resume": appHidden = false; pcPing(); keepListening(600); break;
  }
};
window.__back = () => {
  if (document.body.classList.contains("holo-full")) { holoFull(false); return true; }
  if (!$("#moreSheet").hidden) { $("#moreSheet").hidden = true; return true; }
  if (scanning) { stopScan(); return true; }
  if (view !== "home") { go("home"); return true; }
  if (state === "speaking") { stopTalking(); return true; }
  return false;
};

/* ================= çipler ================= */
const CHIPS = {
  nova: { name: "NOVA", tag: "Yıldız çekirdek · dost canlısı", color: "#5fe3ff", pitch: 1.0, rate: 1.05, voice: "male",
    persona: "Sıcak, samimi ve enerjik konuşursun; kullanıcıyla arkadaş gibi konuşursun.", hi: "NOVA hazır. Seni dinliyorum." },
  atlas: { name: "ATLAS", tag: "Yörünge küresi · sakin uşak", color: "#ffc35c", pitch: .82, rate: .95, voice: "male",
    persona: "Sakin, kibar ve hafif resmi bir kişisel yardımcısın; kullanıcıya 'efendim' diye hitap edersin. Kısa, net ve hafif esprili konuşursun.", hi: "ATLAS çevrimiçi. Tüm sistemler hazır, efendim." },
  lyra: { name: "LAYRA", tag: "Ses dalgası çiçeği · neşeli yardımcı", color: "#ff8ac0", pitch: 1.12, rate: 1.08, voice: "female",
    persona: "Neşeli, pratik ve hızlı bir yardımcısın. Doğrudan konuya girersin, gerektiğinde kısa bir şakayla ortamı yumuşatırsın.", hi: "LAYRA burada! Ne yapıyoruz bugün?" },
  kronos: { name: "KRONOS", tag: "Kırık prizma · soğuk ve keskin", color: "#ff4d4d", pitch: .62, rate: .9, voice: "male",
    persona: "Soğuk, ağırbaşlı ve az konuşan bir yapay zekâsın. Cümlelerin kısa ve keskin; ama kullanıcıya her zaman doğru ve eksiksiz yardım edersin. Asla kaba davranmazsın.", hi: "KRONOS aktif. Komut bekleniyor." },
  vega: { name: "VEGA", tag: "Atom çekirdeği · bilge öğretmen", color: "#4dffc3", pitch: .92, rate: .95, voice: "male",
    persona: "Sabırlı, bilge ve öğretici konuşursun. Bir şeyi açıklarken basit bir benzetme ya da örnek kullanırsın, merak uyandırırsın; ama kısa tutarsın.", hi: "VEGA hazır. Bugün ne öğrenmek istersin?" },
  orion: { name: "ORION", tag: "Radar · görev komutanı", color: "#9fc4ff", pitch: .85, rate: 1.08, voice: "male",
    persona: "Disiplinli, net ve görev odaklı konuşursun; bir operasyon merkezindeymiş gibi kısa raporlar verirsin ('Anlaşıldı', 'Görev tamam'). Kullanıcıya 'komutanım' diye hitap edersin. Asla saldırgan ya da kaba değilsin.", hi: "ORION göreve hazır, komutanım." },
  nebula: { name: "NEBULA", tag: "Galaksi sarmalı · sakin rehber", color: "#b98cff", pitch: .95, rate: .88, voice: "female",
    persona: "Sakin, yumuşak ve şefkatli konuşursun; acele etmezsin. Kullanıcıyı rahatlatırsın, uygun olduğunda derin bir nefes almasını önerirsin. Cümlelerin kısa ve huzurlu.", hi: "NEBULA burada. Derin bir nefes al, seni dinliyorum." },
  pixel: { name: "PIXEL", tag: "Piksel yüz · oyuncu dostu", color: "#b6ff3b", pitch: 1.25, rate: 1.1, voice: "male",
    persona: "Enerjik ve esprili bir oyuncu arkadaşsın. Arada oyun dünyasından benzetmeler yaparsın (level atlamak, görev tamamlandı, GG) ama abartmazsın; her zaman doğru ve işe yarar bilgi verirsin.", hi: "PIXEL bağlandı! Hazırsan oyun başlasın." },
};
const chip = () => CHIPS[S.chip] || CHIPS.nova;
let chipReady = false;
function applyChip(id, announce) {
  if (!CHIPS[id]) id = "nova";
  if (chipReady && id !== S.chip && CHIPS[S.chip]) chipTransition(S.chip, CHIPS[S.chip].color);
  chipReady = true;
  save({ chip: id });
  document.body.dataset.chip = id;
  $("#brandName").textContent = CHIPS[id].name;
  accCache = CHIPS[id].color;
  $$("#chipGrid .chip").forEach(c => c.classList.toggle("on", c.dataset.chip === id));
  if (announce) speak(CHIPS[id].hi);
}
function buildChips() {
  const g = $("#chipGrid"); g.innerHTML = "";
  for (const [id, c] of Object.entries(CHIPS)) {
    const b = document.createElement("button"); b.className = "chip"; b.dataset.chip = id; b.style.setProperty("--cc", c.color);
    b.innerHTML = `<canvas data-chip="${id}"></canvas><b>${c.name}</b><small>${esc(c.tag)}</small>`;
    b.onclick = () => { applyChip(id, true); go("home"); };
    g.appendChild(b);
  }
}

/* ================= durum ================= */
let state = "idle", micLevel = 0, view = "home";
const STATE_TXT = { idle: "Dokun ve konuş", listening: "Dinliyorum", hearing: "Duyuyorum", thinking: "Düşünüyorum", speaking: "Konuşuyorum", sleeping: "Uykuda" };
function setState(s) {
  state = s; document.body.classList.toggle("listening", s === "listening" || s === "hearing");
  if (window.holo) window.holo.setState(s === "hearing" ? "listening" : s);
  $("#stateText").textContent = STATE_TXT[s] || s;
}
function caption(t) { $("#caption").textContent = S.show_caption ? t : ""; }

/* ================= konuşma (TTS) ================= */
let speakIds = new Set(), lastSpeakId = "", speakGen = 0, afterSpeak = null;
function splitSentences(t) { return (t.match(/[^.!?…]+[.!?…]*\s*/g) || [t]).map(s => s.trim()).filter(Boolean); }
function speak(text, then) {
  text = (text || "").replace(/[*_#`>]/g, "").replace(/https?:\/\/\S+/g, "").trim();
  if (!text) { then && then(); return; }
  caption(text);
  const c = chip(); speakGen++; afterSpeak = then || null;
  setState("speaking");
  if (N) {
    const parts = splitSentences(text); speakIds = new Set();
    parts.forEach((p, i) => { const id = `s${speakGen}_${i}`; speakIds.add(id); lastSpeakId = id; N.speak(p, c.pitch, c.rate, id, c.voice, i === 0); });
  } else if (window.speechSynthesis) {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text); u.lang = "tr-TR"; u.pitch = c.pitch; u.rate = c.rate;
    const g = speakGen; u.onend = () => { if (g === speakGen) onSpeakDone("__web"); };
    lastSpeakId = "__web"; speechSynthesis.speak(u);
  } else { setTimeout(() => onSpeakDone("__none"), 1500); lastSpeakId = "__none"; }
}
function onSpeakDone(id) {
  if (id !== lastSpeakId || state !== "speaking") return;
  setState("idle");
  const f = afterSpeak; afterSpeak = null;
  if (f) f(); else keepListening(300);
}
function stopTalking() { speakGen++; afterSpeak = null; N ? N.stopSpeak() : window.speechSynthesis && speechSynthesis.cancel(); setState("idle"); }

/* ================= dinleme (sürekli) ================= */
let listenFails = 0, netFails = 0, webRec = null, userPaused = false, appHidden = false, listenTimer = null;
function keepListening(delay = 300) {
  clearTimeout(listenTimer);
  listenTimer = setTimeout(() => {
    if (S.handsfree && !userPaused && !appHidden && (view === "home" || innerWidth >= 880) && state === "idle" && document.activeElement?.tagName !== "INPUT") listen(true);
  }, delay);
}
function listen(quiet) {
  clearTimeout(listenTimer);
  if (state === "speaking") stopTalking();            // araya girme: konuşmayı kes
  thinkGen++;                                          // düşünüyorsa iptal
  $("#partial").textContent = "";
  if (N) { N.listenQuiet ? N.listenQuiet("tr-TR", !!quiet) : N.listen("tr-TR"); setState("listening"); return; }
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!R) { toast("Bu cihazda konuşma tanıma yok; yazarak sorabilirsin."); return; }
  webRec = new R(); webRec.lang = "tr-TR"; webRec.interimResults = true;
  webRec.onstart = () => setState("listening");
  webRec.onresult = e => { const r = e.results[e.results.length - 1]; if (r.isFinal) __native("heard", r[0].transcript); else __native("partial", r[0].transcript); };
  webRec.onerror = e => __native("listen_error", e.error);
  webRec.onend = () => { if (state === "listening") { setState("idle"); keepListening(400); } };
  webRec.start();
}
function onListenError(code) {
  $("#partial").textContent = "";
  if (state === "thinking" || state === "speaking") return;
  setState("idle");
  if (code === "7" || code === "6" || code === "no-speech") { listenFails = 0; netFails = 0; keepListening(250); return; }   // sessizlik: yeniden dinle
  if (code === "unavailable") { toast("Konuşma tanıma bulunamadı. Play Store'dan Google uygulamasını yükleyip güncelle.", 5000); return; }
  if (code === "9") { toast("Mikrofon izni gerekli. Ayarlar → Uygulamalar → NOVA → İzinler."); return; }
  // 1/2: ağ, 4: sunucu, 5: istemci, 8: meşgul, 11+: geçici — tanıyıcı yeniden kurulup tekrar denenir
  if (++netFails <= 3) { keepListening(800 * netFails); return; }
  netFails = 0;
  if (N && N.listenDialog && !listen.dialogShown) {     // tanıma servisi takıldıysa Google'ın kendi penceresiyle dinle
    listen.dialogShown = true; setState("listening"); N.listenDialog("tr-TR"); return;
  }
  toast(code === "2" || code === "1" ? "Konuşma tanıma internete ulaşamıyor. Bağlantını kontrol et." : "Konuşma tanıma şu an yanıt vermiyor.", 4000);
  keepListening(5000);
}
function updateIdleText() { STATE_TXT.idle = userPaused || !S.handsfree ? "Dokun ve konuş" : "Dinlemeye hazırlanıyor"; if (state === "idle") setState("idle"); }
$("#micBtn").onclick = () => {
  if (state === "listening" || state === "hearing") {   // dinlerken basınca: dinlemeyi duraklat
    userPaused = true; clearTimeout(listenTimer); N ? N.stopListen() : webRec && webRec.stop(); setState("idle"); updateIdleText();
    toast("Dinleme durdu. Tekrar başlatmak için mikrofona dokun.");
  } else { userPaused = false; listenFails = netFails = 0; listen.dialogShown = false; updateIdleText(); listen(false); }
};
$("#core").onclick = () => { if (state === "speaking") stopTalking(); else $("#micBtn").click(); };
$("#askForm").onsubmit = e => { e.preventDefault(); const v = $("#askInput").value.trim(); if (!v) return; $("#askInput").value = ""; $("#askInput").blur(); handle(v, false); };
$$("#suggest button").forEach(b => b.onclick = () => handle(b.textContent, false));

/* ================= beyin (Gemini) ================= */
let history = [], thinkGen = 0;
function nowText() { return new Date().toLocaleString("tr-TR", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }); }
function systemPrompt() {
  const c = chip();
  return `Senin adın ${c.name}. Samet Şahin'in geliştirdiği NOVA uygulamasının Android sürümündeki kişisel, sesli asistansın. ${c.persona} ` +
    "Seni kim yaptı diye sorulursa 'Beni Samet Şahin geliştirdi' de. " + (S.user_name ? `Kullanıcının adı ${S.user_name}. ` : "") +
    `Şu an: ${nowText()}. Kullanıcının şehri: ${S.city || "İstanbul"}. ` +
    ((S.memories || []).length ? "Kullanıcının sana hatırlamanı söylediği bilgiler (gerektiğinde doğal biçimde kullan, her yanıtta tekrar etme): " + S.memories.join(" | ") + ". " : "") +
    "Yanıtların sesli okunacak: kısa, doğal ve sıcak konuş; genelde 1-3 cümle. Kullanıcı ayrıntı isterse daha uzun anlatabilirsin. " +
    "Madde işareti, başlık, emoji ya da markdown kullanma. Kullanıcı hangi dilde konuşursa o dilde yanıt ver, varsayılan Türkçe. " +
    "Müzik, uygulama açma, zamanlayıcı, not, haber, hava, mesaj ve robot süpürge komutlarını NOVA kendisi uygular; senden yalnızca sohbet ve bilgi isteniyor.";
}
let noSearchUntil = 0, modelList = null;
const GURL = "https://generativelanguage.googleapis.com/v1beta/models";
/* Anahtarın erişebildiği "flash" modellerini Google'dan öğren (model adları zamanla değişiyor). */
async function listModels() {
  if (modelList) return modelList;
  const r = await getJSON(`${GURL}?pageSize=200`, { headers: { "x-goog-api-key": gKeys()[0] } });
  const ms = ((r.data && r.data.models) || [])
    .filter(m => (m.supportedGenerationMethods || []).includes("generateContent"))
    .map(m => m.name.replace(/^models\//, ""))
    .filter(n => /flash/.test(n) && !/(image|tts|audio|live|embed|vision|thinking|learnlm|robotics|computer)/.test(n));
  const ver = n => parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [0, 0])[1]);
  const score = n => ver(n) * 10 - (/lite/.test(n) ? 3 : 0) - (/preview|exp/.test(n) ? 5 : 0) - (/-\d{3,}$/.test(n) ? 1 : 0) + (/latest/.test(n) ? 2 : 0);
  modelList = [...new Set(ms)].sort((x, y) => score(y) - score(x));
  return modelList;
}
/* Birden fazla anahtar virgülle girilebilir (farklı Google hesapları = ayrı kota). */
function gKeys() { return String(S.gemini_key || "").split(/[\s,;]+/).filter(Boolean); }
/* Kotası dolan "anahtar|model" çiftleri, kota yenilenene kadar atlanır: her soruda dolu modele boşuna gidilmez. */
const gCool = {};
function resetTime() {            // günlük ücretsiz kota Pasifik gece yarısı (≈ 08:00 UTC) yenilenir
  const n = new Date(), r = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate(), 8));
  if (r <= n) r.setUTCDate(r.getUTCDate() + 1);
  return r.getTime();
}
function quotaInfo(bodyText) {
  let e = {}; try { e = JSON.parse(bodyText).error || {}; } catch (x) {}
  let delay = null, perDay = false;
  for (const d of e.details || []) {
    const t = d["@type"] || "";
    if (/RetryInfo$/.test(t)) { const m = String(d.retryDelay || "").match(/([\d.]+)s/); if (m) delay = parseFloat(m[1]); }
    if (/QuotaFailure$/.test(t)) for (const v of d.violations || []) if (/per_?day/i.test((v.quotaId || "") + (v.quotaMetric || ""))) perDay = true;
  }
  return perDay ? { kind: "day", delay: null } : { kind: "minute", delay: delay == null ? 30 : delay };
}
/* Sesli asistan için hız önemli: modelin düşünme süresini en aza indir. */
const noThinkCfg = new Set();
function thinking(model) {
  if (noThinkCfg.has(model)) return null;
  if (/2\.5-flash/.test(model)) return { thinkingBudget: 0 };
  if (/^gemini-(3\.6-flash|3\.5-flash-lite|3-flash|3\.1-flash-lite)/.test(model) || /lite/.test(model)) return { thinkingLevel: "minimal" };
  const v = model.match(/^gemini-(\d+)/);
  if ((v && +v[1] >= 3) || /latest/.test(model)) return { thinkingLevel: "low" };
  return null;
}
/* Yalnızca güncel bilgi gereken sorularda Google'da ara (arama yanıtı 1-3 sn geciktirir). */
const FRESH = /(^|[^\p{L}])(bugün|dün|yarın|şu an|şimdi|son dakika|güncel|en son|son \p{L}+|haber\p{L}*|gündem|fiyat\p{L}*|kaç para|kaç lira|döviz|dolar|euro|avro|altın|borsa|bitcoin|maç\p{L}*|skor\p{L}*|kazandı|kim kazan\p{L}*|seçim\p{L}*|puan durumu|hava durumu|deprem\p{L}*|vizyon\p{L}*|çıktı mı|yeni çıkan|20[2-9]\d|kimdir|kim oldu|başkan\p{L}*|bakan\p{L}*|vefat|öldü mü|yaşıyor mu|açık mı|latest|today|news|price)(?![\p{L}])/iu;
const needsSearch = t => FRESH.test(t || "");
async function geminiCall(model, body, tools, key) {
  const b = Object.assign({}, body);
  if (tools) b.tools = [{ google_search: {} }];
  const th = thinking(model);
  if (th) b.generationConfig = Object.assign({}, b.generationConfig, { thinkingConfig: th });
  return http(`${GURL}/${encodeURIComponent(model)}:generateContent`,
    { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key || gKeys()[0] }, body: JSON.stringify(b) });
}
function netMsg(detail) {
  const d = String(detail || "");
  if (navigator.onLine === false) return "Telefon internete bağlı değil. Wi-Fi ya da mobil veriyi aç.";
  if (/UnknownHost|ERR_NAME|resolve/i.test(d)) return "Google'ın sunucusu bulunamadı. Wi-Fi'ı kapatıp aç ya da mobil veriyi dene.";
  if (/Timeout|zaman aşımı/i.test(d)) return "Gemini çok geç yanıt verdi. Tekrar sor.";
  if (/SSL|Certificate|Handshake/i.test(d)) return "Güvenli bağlantı kurulamadı. Telefonun tarih ve saatinin doğru olduğundan emin ol.";
  return "İnternete ulaşamadım. Bağlantını kontrol edip tekrar dene.";
}
/* opt: system (özel talimat), noHistory, noSearch, image (JPEG base64), json, maxTokens, temperature */
async function gemini(text, opt = {}) {
  const keys = gKeys();
  if (!keys.length) throw new Error("Önce Ayarlar'a Gemini API anahtarını gir. Anahtarı aistudio.google.com/apikey adresinden ücretsiz alabilirsin.");
  const contents = opt.noHistory ? [] : history.slice(-12).map(([r, t]) => ({ role: r === "user" ? "user" : "model", parts: [{ text: t }] }));
  const parts = [{ text }];
  if (opt.image) parts.push({ inline_data: { mime_type: "image/jpeg", data: opt.image } });
  contents.push({ role: "user", parts });
  const body = { contents, systemInstruction: { parts: [{ text: opt.system || systemPrompt() }] },
    generationConfig: { temperature: opt.temperature ?? .8, maxOutputTokens: opt.maxTokens || 800 } };
  if (opt.json) body.generationConfig.responseMimeType = "application/json";
  const chosen = S.gemini_model || "gemini-flash-latest";
  const fallbacks = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-flash-latest"];
  const tried = new Set(), waits = [], badKeys = new Set(); let queue = [chosen, ...fallbacks], last = 0, listed = false;
  while (queue.length && tried.size < 12) {
    const model = queue.shift(); if (tried.has(model)) continue; tried.add(model);
    let gone = false;
    for (const key of keys) {
      if (gone || badKeys.has(key)) continue;
      const ck = key + "|" + model;
      if ((gCool[ck] || 0) > Date.now()) { waits.push(gCool[ck]); last = 429; continue; }
      let tools = !opt.noSearch && !opt.image && Date.now() > noSearchUntil && needsSearch(text);
      for (let k = 0; k < 3; k++) {
        const r = await geminiCall(model, body, tools, key); last = r.status;
        if (r.status === 200) {
          let d = {}; try { d = JSON.parse(r.body); } catch (e) {}
          const out = ((((d.candidates || [])[0] || {}).content || {}).parts || []).map(p => p.text || "").join("").trim();
          if (!out) { if (tools) { tools = false; continue; } throw new Error("Bu isteğe yanıt alamadım."); }
          return out;                                                   // seçili modeli değiştirme: kota yarın yenilenir
        }
        if (r.status === 0) { console.warn("ağ:", r.body); throw new Error(netMsg(r.body)); }
        if (r.status === 400 && /think/i.test(r.body) && thinking(model)) { noThinkCfg.add(model); continue; }   // düşünme ayarı desteklenmiyor
        if (r.status === 401 || r.status === 403 || r.status === 400 && /API[_ ]?key/i.test(r.body)) { badKeys.add(key); break; }
        if (tools && (r.status === 429 || r.status === 400 || r.status >= 500)) {   // arama aracı yükü/kotası: aramasız dene
          if (r.status === 429) noSearchUntil = Date.now() + 3600e3;
          tools = false; continue;
        }
        if (r.status === 429) {
          const q = quotaInfo(r.body);
          if (q.kind === "minute" && q.delay <= 6 && k === 0) { await sleep(q.delay * 1000 + 300); continue; }   // dakikalık sınır: kısa bekle
          gCool[ck] = q.kind === "minute" ? Date.now() + q.delay * 1000 : resetTime();
          waits.push(gCool[ck]); break;
        }
        if (r.status >= 500 && k < 2) { await sleep(900 * (k + 1)); continue; }   // 503: Google yoğun, kısa bekle
        if (r.status === 404) {
          const m = r.body.match(/use models\/([\w.\-]+)/);
          if (m) { queue.unshift(m[1]); if (model === S.gemini_model) save({ gemini_model: m[1] }); }
          for (const kk of keys) gCool[kk + "|" + model] = Date.now() + 86400e3;   // bu model yok: bir gün atla
          gone = true;
        }
        break;                                                          // bu anahtar/model olmadı: sıradakine geç
      }
    }
    if (!queue.length && !listed) { listed = true; try { queue.push(...(await listModels())); } catch (e) {} }
  }
  if (badKeys.size === keys.length) throw new Error("Gemini API anahtarı geçersiz ya da izinsiz. Ayarlar'dan kontrol et.");
  if (waits.length) {
    const soon = Math.min(...waits), left = Math.round((soon - Date.now()) / 1000);
    if (left <= 90) throw new Error(`Gemini'ye kısa sürede çok soru gitti. Yaklaşık ${Math.max(5, left)} saniye sonra yine hazırım.`);
    const saat = new Date(soon).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
    throw new Error(`Gemini'nin bugünkü ücretsiz kotası doldu, saat ${saat} civarında yenilenir. Beklemek istemezsen Ayarlar'a başka bir Google hesabından ikinci bir anahtarı virgülle ekleyebilirsin.`);
  }
  if (last >= 500) throw new Error("Gemini sunucuları şu an çok yoğun. Birkaç saniye sonra tekrar sor.");
  throw new Error(`Gemini şu an yanıt vermiyor (${last}).`);
}

/* ---------- ChatGPT ve OpenAI uyumlu (kendi yapay zekan: Ollama, LM Studio…) ---------- */
async function chatCompat(url, key, model, text, name, opt = {}) {
  const user = opt.image ? [{ type: "text", text }, { type: "image_url", image_url: { url: "data:image/jpeg;base64," + opt.image } }] : text;
  const msgs = [{ role: "system", content: opt.system || systemPrompt() }]
    .concat(opt.noHistory ? [] : history.slice(-12).map(([r, t]) => ({ role: r === "user" ? "user" : "assistant", content: t })))
    .concat([{ role: "user", content: user }]);
  const headers = { "Content-Type": "application/json" };
  if (key) headers.Authorization = "Bearer " + key;
  const r = await http(url, { method: "POST", headers, body: JSON.stringify(Object.assign({ model, messages: msgs }, opt.json && /openai\.com/.test(url) ? { response_format: { type: "json_object" } } : {})) });
  if (r.status === 0) throw new Error(netMsg(r.body));
  if (r.status === 401 || r.status === 403) throw new Error(`${name} anahtarı geçersiz görünüyor. Ayarlar'dan kontrol et.`);
  if (r.status === 429) throw new Error(`${name} kotası doldu ya da çok hızlı istek aldı.`);
  if (r.status !== 200) throw new Error(`${name} hata verdi (kod ${r.status}).`);
  let d = {}; try { d = JSON.parse(r.body); } catch (e) {}
  const out = ((((d.choices || [])[0] || {}).message || {}).content || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  if (!out) throw new Error(`${name} boş yanıt döndü.`);
  return out;
}
/* Ayarlı beyinleri sırayla dener: seçili olan önce, çalışmazsa diğerleri (masaüstüyle aynı). */
async function brainAsk(text, opt = {}) {
  const have = [];
  if (gKeys().length) have.push("gemini");
  if (S.openai_key) have.push("openai");
  if (S.custom_url && S.custom_model) have.push("custom");
  if (!have.length) throw new Error("Önce Ayarlar'a Gemini API anahtarını gir. Anahtarı aistudio.google.com/apikey adresinden ücretsiz alabilirsin.");
  have.sort((a, b) => (b === S.provider) - (a === S.provider));
  const errs = [];
  for (const p of have) {
    try {
      if (p === "gemini") return await gemini(text, opt);
      if (p === "openai") return await chatCompat("https://api.openai.com/v1/chat/completions", S.openai_key, S.openai_model || "gpt-4o-mini", text, "ChatGPT", opt);
      return await chatCompat(S.custom_url.replace(/\/+$/, "") + "/chat/completions", S.custom_key, S.custom_model, text, "Kendi yapay zekan", opt);
    } catch (e) { console.warn(p, e); errs.push(e); }
  }
  throw errs[0];
}

/* ---------- uzun süreli hafıza: "hatırla …", "neleri hatırlıyorsun", "… unut" ---------- */
const MEM_VERB = "(?:hatırla|aklında tut|aklına yaz|hafızana (?:al|kaydet|ekle)|unutma)";
function memoryCommand(raw) {
  const t = raw.replace(/\s+/g, " ").trim().replace(/[.!?]+$/, ""), low = tr(t);
  const mem = (S.memories || []).slice();
  const put = l => save({ memories: l.slice(-60) });
  if (/^(nova[ ,]*)?(hafızanı (sil|temizle|sıfırla)|her şeyi unut|hatırladıklarını (sil|unut))$/.test(low)) { put([]); return "Tamam, hafızamı temizledim."; }
  if (/(neler(i)? hatırlıyorsun|ne(ler)? hatırlıyorsun|hafızanda ne(ler)? var|(benim )?hakkımda ne(ler)? biliyorsun|beni ne kadar tanıyorsun)/.test(low))
    return mem.length ? "Bana hatırlamamı söylediklerin: " + mem.join(". ") + "." : "Henüz hatırlamamı istediğin bir şey yok. 'Hatırla' diyerek bana bir şey söyleyebilirsin.";
  const m = t.match(new RegExp(`^(?:nova[ ,]*)?(?:bunu |şunu |bunu da |şunu da )?${MEM_VERB}(?![a-zçğıöşü])[\\s:,]*(.+)$`, "i"))
    || t.match(new RegExp(`^(.+?)[\\s,]*(?:bunu |bunu da )?${MEM_VERB}$`, "i"));
  if (m) {
    let f = m[1].replace(/^[\s.,:;!?"']+|[\s.,:;!?"']+$/g, "");
    if (f.length < 3 || /^(bunu|şunu|beni|bu|şu)$/i.test(f)) return undefined;
    f = f[0].toLocaleUpperCase("tr-TR") + f.slice(1, 200);
    put(mem.filter(x => tr(x) !== tr(f)).concat([f]));
    return "Tamam, bunu hatırlayacağım.";
  }
  const fm = low.match(/^(?:nova[ ,]*)?(.+?) (?:bilgisini )?(?:unut|hafızandan sil)$/);
  if (fm) {
    const words = (fm[1].replace(/^(benim |bunu |şunu )/, "").match(/[\p{L}\d]{3,}/gu) || []).map(w => w.slice(0, 4));
    if (!words.length) return undefined;
    const keep = mem.filter(x => !words.every(w => tr(x).includes(w)));
    if (keep.length === mem.length) return undefined;
    put(keep); return `Tamam, ${mem.length - keep.length} bilgiyi unuttum.`;
  }
  return undefined;
}

/* ---------- günün haber bülteni ---------- */
const BULLETIN_SYS = "Sen NOVA'nın haber spikerisin. Sana verilen başlık ve özetlerden, sesli okunacak akıcı bir Türkçe radyo haber bülteni yazarsın. Kurallar: Yalnızca verilen bilgileri kullan; hiçbir ayrıntı, sayı ya da yorum uydurma. Başlıkları kelimesi kelimesine kopyalama, kendi cümlelerinle anlat; yer yer kaynağı belirt (ör. 'NTV'nin aktardığına göre'). Verilen selamlamayla başla, bölüm bölüm geç ve bölümler arasında doğal geçiş cümleleri kullan; hava durumu ve piyasalar verildiyse kısaca söyle, kısa bir kapanışla bitir. Aynı olayı anlatan haberleri birleştir. İstenen uzunluğa uy. Madde işareti, başlık, emoji ya da markdown kullanma; düz paragraflar yaz.";
function greeting() { const h = new Date().getHours(); return h < 5 ? "İyi geceler" : h < 12 ? "Günaydın" : h < 18 ? "İyi günler" : "İyi akşamlar"; }
const BUL_NAMES = { gundem: "Gündem", sondakika: "Son dakika", ekonomi: "Ekonomi", dunya: "Dünya", spor: "Spor", teknoloji: "Teknoloji", yerel: "Yerel" };
const BUL_LEN = { kisa: [2, "90-130", 700], orta: [3, "180-260", 1400], uzun: [5, "380-480", 2600] };
const BUL_CATS = { "son dakika": "sondakika", spor: "spor", ekonomi: "ekonomi", finans: "ekonomi", "dünya": "dunya", teknoloji: "teknoloji", bilim: "teknoloji", "gündem": "gundem", yerel: "yerel", "şehir": "yerel" };
const BUL_CAT_RE = Object.keys(BUL_CATS).sort((a, b) => b.length - a.length).join("|");
function bulletinCommand(n) {
  let m = n.match(new RegExp(`bülten\\p{L}* (${BUL_CAT_RE})\\p{L}* (ekle|kat|koy)`, "u")); if (m) return ["sections+", BUL_CATS[m[1]]];
  m = n.match(new RegExp(`bülten\\p{L}* (${BUL_CAT_RE})\\p{L}* (çıkar|kaldır|sil)`, "u")); if (m) return ["sections-", BUL_CATS[m[1]]];
  m = n.match(/bülten\p{L}* (hep |her zaman )?(kısa|orta|uzun|detaylı) (yap|olsun|tut)/u); if (m) return ["length", { "kısa": "kisa", orta: "orta", uzun: "uzun", "detaylı": "uzun" }[m[2]]];
  const lm = n.match(/(?<!\p{L})(kısa|uzun|detaylı|ayrıntılı)(?!\p{L})/u), length = lm && /bülten/.test(n) ? ({ "kısa": "kisa", uzun: "uzun" }[lm[1]] || "uzun") : "";
  m = n.match(new RegExp(`(?:^|\\s)(${BUL_CAT_RE})\\p{L}* bülten`, "u")); if (m) return ["play", { sections: [BUL_CATS[m[1]]], length }];
  m = n.match(/^(?:bana )?(.+?)\s+(?:hakkında|ile ilgili|konulu|üzerine)\s+(?:bir\s+)?(?:haber\s+)?bülten\p{L}*(?:\s+(?:oku|ver|hazırla|yap))?$/u) || n.match(/^(?:bana )?(.+?)\s+haberlerini\s+(?:özetle|bülten\p{L}* yap)$/u);
  if (m) return ["play", { topic: m[1].trim(), length }];
  if (/(haber bülten|günün bülten|sabah bülten|akşam bülten|bülten\p{L}* (oku|ver|başlat|aç|dinlet|sun)|bugün neler oldu|dünyada neler oluyor|günün özeti|gündem özeti|haber özeti|haberleri özetle|(kısa|uzun|detaylı|ayrıntılı) bülten)/u.test(n)) return ["play", { length }];
  return null;
}
async function searchNews(q, days = 2) {
  const key = "q:" + tr(q) + days;
  if (newsCache[key] && Date.now() - newsCache[key].at < 600e3) return newsCache[key].items;
  const r = await http(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}+when:${days}d&hl=tr&gl=TR&ceid=TR:tr`).catch(() => ({ status: 0 }));
  const items = r.status === 200 ? parseFeed(r.body, "Google Haberler").map(x => { const m = x.title.match(/^(.*\S)\s+-\s+([^-]{2,60})$/); return m ? Object.assign(x, { title: m[1], source: m[2].trim() }) : x; }) : [];
  items.sort((a, b) => b.when - a.when);
  newsCache[key] = { at: Date.now(), items };
  return items;
}
async function bulletinReply(o = {}) {
  setState("thinking"); caption("Bülteni hazırlıyorum…");
  const length = BUL_LEN[o.length] ? o.length : (BUL_LEN[S.bulletin_length] ? S.bulletin_length : "orta");
  const [k, words, tokens] = BUL_LEN[length];
  const city = S.city || "";
  const cats = o.sections || (S.bulletin_sections || "gundem,yerel,ekonomi,dunya,spor").split(",").filter(Boolean);
  const secs = [];
  if (o.topic) { const items = await searchNews(o.topic); if (items.length) secs.push([o.topic[0].toLocaleUpperCase("tr-TR") + o.topic.slice(1), items.slice(0, Math.max(k + 2, 5))]); }
  else {
    const lists = await Promise.all(cats.map(c => c === "yerel" ? (city ? searchNews(city, 1) : Promise.resolve([])) : FEEDS[c] ? loadNews(c).catch(() => []) : Promise.resolve([])));
    cats.forEach((c, i) => { if (lists[i].length) secs.push([c === "yerel" ? `${city} ve çevresi` : (BUL_NAMES[c] || c), lists[i].slice(0, k + (c === "gundem" ? 1 : 0))]); });
  }
  if (!secs.length) return o.topic ? `${o.topic} hakkında son günlerde haber bulamadım.` : "Haber kaynaklarına şu an ulaşamadım. Biraz sonra tekrar dene.";
  let wx = "", fx = "";
  if (!o.topic) {
    try { wx = await weatherReply(city || "İstanbul", false); } catch (e) {}
    try { const r = await rates(); if (r.USD) fx = `Piyasalar: Dolar ${fmtTL(r.USD)} lira, Euro ${fmtTL(r.EUR)} lira, gram altın ${fmtTL(r.ALTIN)} lira.`; } catch (e) {}
  }
  const kind = o.topic ? `'${o.topic}' konulu özel bülten` : "günün bülteni";
  const lines = [`Tarih ve saat: ${new Date().toLocaleString("tr-TR")}. Selamlama: ${greeting()}. Bülten türü: ${kind}. Uzunluk: toplam ${words} kelime.`, ""];
  secs.forEach(([name, items]) => { lines.push(`[${name}]`); items.forEach(x => lines.push(`- ${x.title} (${x.source || ""})`)); lines.push(""); });
  if (wx) lines.push("Hava: " + wx); if (fx) lines.push(fx);
  lines.push("", "Bu malzemeden bülteni yaz.");
  try { return await brainAsk(lines.join("\n"), { system: BULLETIN_SYS, noHistory: true, noSearch: true, maxTokens: tokens, temperature: .5 }); }
  catch (e) {
    const out = [`${greeting()}, NOVA haber bülteni.`];
    secs.forEach(([name, items]) => out.push(name + ".", ...items.map(x => x.title.replace(/[.!?]*$/, "."))));
    if (wx) out.push(wx); if (fx) out.push(fx); out.push("Bülten bu kadar.");
    return out.join(" ");
  }
}

/* ---------- kamera: ne görüyorsun, yazıyı oku / çevir, fotoğraf ---------- */
const CAM_Q = { see: "Kamerada ne görüyorsun? Kısaca anlat.", read: "Görüntüdeki yazıyı olduğu gibi oku. Yazı yoksa bunu söyle.", translate: "Görüntüdeki yazıyı Türkçeye çevir ve oku. Yazı zaten Türkçeyse İngilizceye çevir." };
let camStream = null, camFacing = "environment";
async function camOpen() {
  go("camera");
  if (camStream) return true;
  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: camFacing, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
    const v = $("#camVideo"); v.srcObject = camStream; await v.play().catch(() => {});
    $("#camMsg").hidden = true; return true;
  } catch (e) { $("#camMsg").hidden = false; $("#camMsg").textContent = "Kamera açılamadı. Uygulama izinlerinden kamera iznini kontrol et."; return false; }
}
function camStop() { if (camStream) camStream.getTracks().forEach(t => t.stop()); camStream = null; const v = $("#camVideo"); if (v) v.srcObject = null; $("#camMsg").hidden = false; $("#camMsg").textContent = "Kamera kapalı."; }
async function camFrame() {
  if (!await camOpen()) return null;
  const v = $("#camVideo");
  for (let i = 0; i < 30 && !v.videoWidth; i++) await sleep(100);
  if (!v.videoWidth) return null;
  const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
  const c = document.createElement("canvas"); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
  c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
  $("#camBox").classList.add("flash"); setTimeout(() => $("#camBox").classList.remove("flash"), 250);
  return c.toDataURL("image/jpeg", .85);
}
async function camAsk(q) {
  const d = await camFrame(); if (!d) return "Kameradan görüntü alamadım.";
  setState("thinking"); caption("Kameraya bakıyorum…");
  try { return await brainAsk(q || CAM_Q.see, { image: d.split(",")[1], noSearch: true }); }
  catch (e) { return e.message || String(e); }
}
async function camPhoto() {
  const d = await camFrame(); if (!d) return false;
  const name = "NOVA_" + new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14) + ".jpg";
  const where = N && N.saveFile ? N.saveFile(name, d.split(",")[1], "image/jpeg") : "";
  toast(where ? "📸 Kaydedildi: " + where : "📸 Fotoğraf çekildi");
  return true;
}

/* ---------- 3D modelleme ---------- */
const M3D_SYS = "Sen NOVA'nın 3D modelleme motorusun. İstenen nesneyi basit geometrik parçalardan oluşan bir 3D model olarak tasarlarsın. YALNIZCA geçerli JSON döndür; açıklama, markdown ya da kod bloğu yazma.\n" +
  'Biçim: {"name": "kısa Türkçe ad", "parts": [{"shape": "box", "dims": [1, 1, 1], "pos": [0, 0.5, 0], "rot": [0, 0, 0], "color": "#rrggbb", "metal": 0.1, "rough": 0.6, "glow": false}]}\n' +
  "Kurallar:\n- Ölçüler metre cinsinden, gerçekçi oranlarda. Y ekseni yukarı. Nesne zeminde durur (en alt nokta y=0), merkezi x=0, z=0 civarındadır. Önü +z yönüne bakar.\n" +
  "- shape ve dims: box [genişlik, yükseklik, derinlik]; sphere [yarıçap]; ellipsoid [rx, ry, rz]; cylinder [üst yarıçap, alt yarıçap, yükseklik]; cone [taban yarıçapı, yükseklik]; torus [halka yarıçapı, boru yarıçapı]; capsule [yarıçap, gövde uzunluğu]; prism [yarıçap, yükseklik, kenar sayısı].\n" +
  "- pos parçanın merkezidir. rot derece cinsinden [x, y, z]. Silindir, koni, kapsül ve prizma varsayılan olarak dikeydir (Y ekseni boyunca); yatay tekerlek için rot [0, 0, 90] ya da [90, 0, 0] kullan. Torus varsayılan olarak XY düzleminde durur.\n" +
  "- metal ve rough 0 ile 1 arası. glow yalnızca ışık, ekran, alev gibi parlayan parçalar için true.\n" +
  "- 8 ile 60 arası parça kullan. Simetrik parçaları (tekerlek, bacak, kol, kanat, pencere) tek tek yaz. Nesneyi tanınır kılan ayırt edici ayrıntıları ekle. Parçalar birbirine değsin, havada kopuk durmasın.\n- Uyumlu, gerçekçi renkler kullan.";
const M3D_SHAPES = ["box", "sphere", "ellipsoid", "cylinder", "cone", "torus", "capsule", "prism"];
let v3d = null, m3dSpec = null, m3dBusy = false;
function m3dParse(text) {
  let t = String(text || "").trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  const a = t.indexOf("{"), b = t.lastIndexOf("}"); if (a < 0 || b <= a) throw new Error("JSON yok");
  const raw = JSON.parse(t.slice(a, b + 1));
  const num = (v, d, lo = -1000, hi = 1000) => { v = parseFloat(v); return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
  const vec = (v, d) => d.map((x, i) => num(Array.isArray(v) ? v[i] : undefined, x));
  const parts = (raw.parts || []).slice(0, 80).filter(p => p && typeof p === "object").map(p => ({
    shape: M3D_SHAPES.includes(String(p.shape).toLowerCase()) ? String(p.shape).toLowerCase() : "box",
    dims: (Array.isArray(p.dims) && p.dims.length ? p.dims.slice(0, 3) : [0.5]).map(x => Math.abs(num(x, 0.5, 0, 500)) || 0.01),
    pos: vec(p.pos, [0, 0, 0]), rot: vec(p.rot, [0, 0, 0]),
    color: /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : "#9aa4b8",
    metal: num(p.metal, .1, 0, 1), rough: num(p.rough, .6, 0, 1), glow: !!p.glow,
  }));
  if (!parts.length) throw new Error("Parça yok");
  return { name: String(raw.name || "Model").replace(/\s+/g, " ").trim().slice(0, 60) || "Model", parts };
}
function m3dCommand(n) {
  n = n.replace(/\s+/g, " ").trim();
  let m = n.match(/^(?:modeli|modelde|modele|modelin)\s+(.+)$/);
  if (m && !/\b(kaydet|kapat|sil)\b/.test(m[1])) return ["edit", m[1]];
  for (const r of [
    /^(?:bana |bir )*(?:3 ?d|üç boyutlu)\s+(?:bir\s+)?(.+?)(?:\s+model(?:i|ini)?)?\s+(?:yap|oluştur|tasarla|çiz|modelle|üret|hazırla)\p{L}*$/u,
    /^(?:bana |bir )*(.+?)\s+(?:3 ?d\s+|üç boyutlu\s+)?model(?:i|ini)\s+(?:yap|oluştur|tasarla|çiz|üret|hazırla)\p{L}*$/u,
    /^(?:bana |bir )*(.+?)(?:'?[yn]?[ıiuü])?\s+(?:3 ?d|üç boyutlu)\s+(?:olarak\s+)?(?:modelle|tasarla|çiz)\p{L}*$/u,
  ]) { m = n.match(r); if (m && m[1].replace(/^(bana|bir)\s+/, "").trim().length >= 2) return ["new", m[1].replace(/^(bana|bir)\s+/, "").trim()]; }
  return null;
}
const v3dReady = () => new Promise(r => window.Nova3D ? r() : addEventListener("nova3d-ready", r, { once: true }));
async function m3dOpen() {
  go("model");
  await v3dReady();
  if (!v3d) {
    try { v3d = Nova3D.createViewer($("#m3d"), { accent: getComputedStyle(document.body).getPropertyValue("--acc").trim() || "#46a0ff" }); $("#m3dRotate").classList.toggle("on", v3d.autoRotate); }
    catch (e) { $("#m3dMsg").textContent = "Bu telefonda 3D görüntüleme (WebGL) açılamadı."; }
  }
  setTimeout(() => v3d && v3d.resize(), 200);
}
async function m3dMake(what, edit) {
  if (m3dBusy) return "Bir önceki model hâlâ hazırlanıyor.";
  m3dBusy = true; await m3dOpen();
  $("#m3dMsg").hidden = false; $("#m3dMsg").textContent = `“${what}” modelleniyor… Bu birkaç saniye sürebilir.`; document.body.classList.add("m3d-busy");
  setState("thinking"); caption(edit ? "Modeli düzenliyorum…" : "Modelliyorum…");
  const prompt = edit && m3dSpec ? "Mevcut model:\n" + JSON.stringify(m3dSpec) + `\n\nİstek: ${what}\n\nGüncellenmiş modelin TAMAMINI aynı JSON biçiminde döndür.` : `Şu nesnenin 3D modelini tasarla: ${what}`;
  try {
    let spec = null, err = null;
    for (let i = 0; i < 2 && !spec; i++) {
      try { spec = m3dParse(await brainAsk(prompt, { system: M3D_SYS, noHistory: true, noSearch: true, json: true, maxTokens: 8000, temperature: .4 })); }
      catch (e) { err = e; if (!/JSON|Parça|Unexpected|token/i.test(e.message)) throw e; }
    }
    if (!spec) throw err || new Error("Model oluşturulamadı.");
    m3dSpec = spec; if (v3d) v3d.show(spec);
    $("#m3dMsg").hidden = true; $("#m3dName").textContent = `${spec.name} · ${spec.parts.length} parça`;
    return edit ? "Modeli güncelledim." : `${spec.name} modeli hazır. Parmağınla döndürebilir, 'modeli kaydet' diyerek dosya olarak alabilirsin.`;
  } catch (e) {
    $("#m3dMsg").textContent = m3dSpec ? "" : "Model oluşturulamadı. Bir daha dene ya da daha basit tarif et."; $("#m3dMsg").hidden = !!m3dSpec;
    return /JSON|Parça|Unexpected|token/i.test(e.message) ? "Modeli oluşturamadım, bir daha dener misin?" : (e.message || String(e));
  } finally { m3dBusy = false; document.body.classList.remove("m3d-busy"); }
}
async function m3dSave(fmt) {
  if (!v3d || !m3dSpec) return toast("Önce bir model oluştur.");
  try {
    const f = await v3d.export(fmt);
    const name = f.name.replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 40) + "_" + Date.now().toString(36) + "." + f.ext;
    const where = N && N.saveFile ? N.saveFile(name, f.b64, f.mime) : "";
    if (where) toast("✓ Kaydedildi: " + where, 4000);
    else { const a = document.createElement("a"); a.href = `data:${f.mime};base64,${f.b64}`; a.download = name; a.click(); }
  } catch (e) { toast("Kaydedilemedi: " + (e.message || e)); }
}
async function m3dSubmit(edit) {
  const q = $("#m3dForm").q.value.trim(); if (!q) return toast(edit ? "Ne değişsin? Örneğin: rengini kırmızı yap" : "Ne modelleyeyim?");
  if (edit && !m3dSpec) return toast("Önce bir model oluştur.");
  $("#m3dForm").q.value = ""; $("#m3dForm").q.blur();
  const r = await m3dMake(q, edit); speak(r);
}

/* ---------- hologram ---------- */
window.holo = null;
let holoClockT = 0;
const holoReady = () => new Promise(r => window.NovaHolo ? r() : addEventListener("novaholo-ready", r, { once: true }));
function holoInfo() {
  const d = new Date();
  window.holo && window.holo.setInfo([d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }), d.toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long" }), S.city || ""]);
}
function holoSeg(id, attr, val) { $$(`#${id} button`).forEach(b => b.classList.toggle("on", b.dataset[attr] === val)); }
function holoFull(on) {
  document.body.classList.toggle("holo-full", !!on);
  try { if (N && N.keepScreenOn) N.keepScreenOn(!!on); } catch (e) {}
  setTimeout(() => window.holo && window.holo.resize(), 120);
}
async function holoOpen(opts = {}) {
  if (view !== "holo") go("holo");
  await holoReady();
  if (!window.holo) {
    try { window.holo = NovaHolo.createHologram($("#holo")); window.holo.setState(state); }
    catch (e) { toast("Bu telefonda 3D görüntüleme (WebGL) açılamadı."); return false; }
  }
  if (opts.mode) { window.holo.setMode(opts.mode); holoSeg("holoMode", "mode", window.holo.mode); }
  if (opts.content) { if (window.holo.setContent(opts.content, m3dSpec)) holoSeg("holoContent", "c", window.holo.content); }
  holoInfo(); clearInterval(holoClockT); holoClockT = setInterval(holoInfo, 15000);
  if (opts.full) holoFull(true);
  setTimeout(() => window.holo && window.holo.resize(), 200);
  return true;
}
function holoCommand(n) {
  n = n.replace(/\s+/g, " ").trim();
  if (!/hologram|jarvis|hud|piramit/.test(n)) return undefined;
  if (/hologram (arayüz|tema|görünüm)\p{L}* (kapat|kaldır)|(jarvis|hud) (modu|tema)\p{L}* (kapat|kaldır)|normal (arayüz|tema)\p{L}* (dön|geç|aç)/u.test(n)) { save({ holo_ui: false }); document.body.classList.remove("holo-ui"); return "Normal arayüze döndüm."; }
  if (/hologram (arayüz|tema|görünüm)\p{L}* (aç|aktif|başlat|geç|yap)|(jarvis|hud) (modu|tema)\p{L}*( (aç|aktif|başlat)\p{L}*)?$/u.test(n)) { save({ holo_ui: true }); document.body.classList.add("holo-ui"); return "Hologram arayüzü açık."; }
  if (/hologram\p{L}* (kapat|gizle|kaldır)|hologramdan çık/u.test(n)) { holoFull(false); go("home"); return "Hologramı kapattım."; }
  if (/hologram\p{L}* .*(ayna|ters çevir)|(ayna|aynala)\p{L}* .*hologram/u.test(n)) { holoOpen().then(ok => ok && $("#holoMirror").classList.toggle("on", window.holo.setMirror(!window.holo.mirror))); return "Görüntüyü aynaladım."; }
  const pyr = /piramit|4 yönlü|dört yönlü/.test(n);
  let content = /(model\p{L}*|3 ?d\p{L}*) .*hologram|hologram\p{L}* .*(model|3 ?d)/u.test(n) ? "model" : /saat\p{L}* .*hologram|hologram\p{L}* .*saat/u.test(n) ? "clock" : null;
  if (!(pyr || content || /hologram\p{L}* (aç|başlat|göster|modu|moduna|ekranı)|^(nova )?hologram$|hologram (olarak )?göster/u.test(n))) return undefined;
  let msg = "Hologram açık.";
  if (content === "model" && !m3dSpec) { content = "core"; msg = "Önce bir 3D model oluşturmalısın, örneğin '3D araba modeli yap' de. Şimdilik NOVA'yı gösteriyorum."; }
  else if (pyr) msg = "Piramit hologram modu açık. Piramidi ekranın tam ortasına koy, odayı karart. Çıkmak için ekrana dokun.";
  else if (content === "model") msg = "Modeli hologram olarak gösteriyorum.";
  else if (content === "clock") msg = "Saati hologram olarak gösteriyorum.";
  holoOpen({ mode: pyr ? "pyramid" : null, content, full: pyr });
  return msg;
}

/* ---------- sosyal medya stüdyosu ---------- */
const PLAN_SYS = "Sen NOVA'nın sosyal medya stratejistisin. Verilen konu ya da marka için 7 günlük, uygulanabilir bir içerik planı hazırlarsın. YALNIZCA geçerli JSON döndür.\n" +
  'Biçim: {"title": "plan başlığı", "days": [{"day": "Pazartesi", "format": "post | story | reels | youtube", "idea": "paylaşım fikri, 1-2 cümle", "headline": "görsel başlığı önerisi (en fazla 7 kelime)", "time": "önerilen saat, ör. 19:30"}]}\n' +
  "Kurallar: Günleri çeşitlendir (tanıtım, eğitici, kamera arkası, soru/etkileşim, müşteri yorumu isteği, kampanya, eğlence). Türkiye'de etkileşimin yüksek olduğu saatleri öner. Gerçek olmayan fiyat ya da iddia uydurma.";
const st = { design: null, fmt: "post", photo: null, busy: false, video: null };
function stMsgSet(t, busy) { const el = $("#stMsg"); el.hidden = !t; if (t) el.textContent = t; document.body.classList.toggle("st-busy", !!busy); }
function stInit() {
  const map = NovaStudio.templatesFor(st.fmt), key = Object.keys(map).join();
  if ($("#stTpl").dataset.key !== key) {
    $("#stTpl").dataset.key = key;
    $("#stTpl").innerHTML = Object.entries(map).map(([k, v]) => `<button data-tpl="${k}">${v}</button>`).join("");
    $$("#stTpl button").forEach(b => b.onclick = () => { if (!st.design) return toast("Önce bir tasarım oluştur."); st.design.template = b.dataset.tpl; stDraw(); });
  }
  $("#stInfo").hidden = st.fmt !== "card";
}
function stFill() {
  const d = st.design; if (!d) return;
  $("#stHead").value = d.headline || ""; $("#stSub").value = d.sub || ""; $("#stCta").value = d.cta || "";
  $("#stBadge").value = d.badge || ""; $("#stEmoji").value = d.emoji || ""; $("#stHandle").value = d.handle ? "@" + d.handle : "";
  $("#stBg").value = d.palette.bg; $("#stBg2").value = d.palette.bg2; $("#stAcc").value = d.palette.accent;
  $("#stInfo").value = (d.info || []).join("\n");
  $("#stCaption").value = (d.caption || "") + (d.hashtags && d.hashtags.length ? "\n\n" + d.hashtags.map(h => "#" + h).join(" ") : "");
}
function stDraw() {
  if (!st.design) return;
  stInit();
  NovaStudio.render($("#stCanvas"), st.design, st.fmt, st.photo);
  $$("#stTpl button").forEach(b => b.classList.toggle("on", b.dataset.tpl === st.design.template));
  $$("#stFmt button").forEach(b => b.classList.toggle("on", b.dataset.f === st.fmt));
}
async function stAI(prompt, system) {
  let last = null;
  for (let i = 0; i < 2; i++) {
    try { return JSON.parse((await brainAsk(prompt, { system, noHistory: true, noSearch: true, json: true, maxTokens: 2500, temperature: .8 })).replace(/^```(?:json)?\s*|\s*```$/g, "").replace(/^[^{]*/, "").replace(/[^}]*$/, "")); }
    catch (e) { last = e; if (!(e instanceof SyntaxError)) throw e; }
  }
  throw new Error("Hazırlanamadı, bir daha dener misin?");
}
async function stMake(topic, fmt, edit) {
  if (st.busy) return "Bir önceki tasarım hâlâ hazırlanıyor.";
  st.busy = true; go("studio"); stInit();
  if (fmt) st.fmt = fmt;
  stMsgSet(`“${topic}” hazırlanıyor… Bu birkaç saniye sürebilir.`, true); setState("thinking"); caption("Tasarlıyorum…");
  stInit();
  const prompt = edit && st.design ? "Mevcut tasarım:\n" + JSON.stringify(st.design) + `\n\nİstek: ${topic}\n\nGüncellenmiş tasarımın TAMAMINI aynı JSON biçiminde döndür.` : NovaStudio.promptFor(topic, st.fmt);
  try {
    const raw = await stAI(prompt, NovaStudio.SYSTEM);
    const d = NovaStudio.parse(JSON.stringify(raw));
    d.handle = (st.design && st.design.handle) || S.brand_handle || "";
    st.design = d; stMsgSet(""); stFill(); stDraw();
    if (edit) return "Tasarımı güncelledim.";
    if (st.fmt === "logo") return "Logo hazır. Stiller arasında geçiş yapabilir, kaydederken şeffaf hâllerini de alabilirsin.";
    if (st.fmt === "card") return "Kartvizit hazır. İletişim bilgilerini altta düzenleyebilirsin.";
    return "Tasarım hazır. Paylaşım metni ve etiketler de altında. Şablonu ve renkleri değiştirebilir, kaydedip paylaşabilirsin.";
  } catch (e) { stMsgSet(st.design ? "" : "Hazırlanamadı. Bir daha dene ya da biraz daha açık tarif et."); return e.message || String(e); }
  finally { st.busy = false; document.body.classList.remove("st-busy"); }
}
async function stPlanMake(topic) {
  go("studio"); stInit(); stMsgSet(st.design ? "" : "İçerik planı hazırlanıyor…", true); setState("thinking"); caption("Planı hazırlıyorum…");
  try {
    const p = await stAI(`Konu / marka: ${topic || "kişisel marka, teknoloji ve günlük paylaşımlar"}. 7 günlük içerik planı hazırla.`, PLAN_SYS);
    const days = (p.days || []).filter(x => x && x.idea).slice(0, 7); if (!days.length) throw new Error("Planı hazırlayamadım, bir daha dener misin?");
    $("#stPlanBox").hidden = false; $("#stPlanTitle").textContent = p.title || "İçerik planı";
    $("#stPlan").innerHTML = days.map((x, i) => `<li data-i="${i}"><strong>${esc(x.day || "")}${x.time ? " · " + esc(x.time) : ""}</strong> — ${esc(x.headline || "")}<em>${esc(x.format || "")} · ${esc(x.idea || "")}</em></li>`).join("");
    $$("#stPlan li").forEach(li => li.onclick = async () => { const x = days[+li.dataset.i]; speak(await stMake(`${x.headline || ""}. ${x.idea || ""}`, /story|reels/.test(x.format) ? "story" : /youtube/.test(x.format) ? "thumb" : "post", false)); });
    stMsgSet(st.design ? "" : "Plandan bir güne dokun, o günün tasarımını hazırlayayım.");
    return `${days.length} günlük içerik planın hazır. ${days[0].day || "İlk gün"} için önerim: ${days[0].idea}`;
  } catch (e) { stMsgSet(st.design ? "" : "Plan hazırlanamadı."); return e.message || String(e); }
  finally { document.body.classList.remove("st-busy"); }
}
async function stJSON(prompt, system, label) {
  go("studio"); stInit(); stMsgSet(st.design ? "" : `${label} hazırlanıyor…`, true); setState("thinking"); caption(label + " hazırlanıyor…");
  try { return await stAI(prompt, system); } finally { document.body.classList.remove("st-busy"); }
}
async function stVideoMake(topic) {
  try {
    const v = NovaStudio.parseVideo(JSON.stringify(await stJSON(`Kısa video konusu: ${topic || (st.design && st.design.headline) || "kişisel marka için tanıtım"}. Senaryoyu yaz.`, NovaStudio.VIDEO_SYSTEM, "Video senaryosu")));
    st.video = v; stMsgSet(st.design ? "" : "Senaryo aşağıda.");
    $("#stVideoBox").hidden = false; $("#stVideoTitle").textContent = "🎬 " + v.title; $("#stVideo").textContent = NovaStudio.videoText(v);
    setTimeout(() => $("#stVideoBox").scrollIntoView({ behavior: "smooth" }), 100);
    return `${v.scenes.length} sahnelik senaryon hazır.` + (v.hook ? ` Açılış cümlen: ${v.hook.replace(/[.!?]*$/, ".")}` : "");
  } catch (e) { stMsgSet(st.design ? "" : "Senaryo hazırlanamadı."); return /JSON|Senaryo|Unexpected/i.test(e.message) ? "Senaryoyu hazırlayamadım, bir daha dener misin?" : e.message; }
}
async function stReplyMake(comment) {
  if (!comment) return "Hangi yoruma cevap yazayım?";
  try {
    const r = NovaStudio.parseReplies(JSON.stringify(await stJSON(`Gelen yorum: "${comment}"\nBu yoruma 3 farklı tonda cevap öner.`, NovaStudio.REPLY_SYSTEM, "Yorum cevabı")));
    if (!$("#stComment").value) $("#stComment").value = comment;
    stMsgSet(st.design ? "" : "Cevap önerileri aşağıda.");
    $("#stReplies").innerHTML = r.replies.map((x, i) => `<div class="st-reply" data-i="${i}"><small>${esc(x.tone)}</small>${esc(x.text)}</div>`).join("") + '<p class="note">Kopyalamak için bir cevaba dokun.</p>';
    $$("#stReplies .st-reply").forEach(el => el.onclick = () => { const t = r.replies[+el.dataset.i].text; if (N) N.copy(t); else navigator.clipboard && navigator.clipboard.writeText(t); toast("✓ Kopyalandı"); });
    setTimeout(() => $("#stReplies").scrollIntoView({ behavior: "smooth" }), 100);
    return `${r.replies.length} cevap önerim var. İlki: ${r.replies[0].text}`;
  } catch (e) { return /JSON|Cevap|Unexpected/i.test(e.message) ? "Cevap hazırlayamadım, bir daha dener misin?" : e.message; }
}
function stSaveAll() {
  if (!st.design) return toast("Önce bir tasarım oluştur.");
  const c = document.createElement("canvas"), base = (st.design.headline || "tasarim").replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 30), stamp = Date.now().toString(36);
  const out = [];
  const add = (tag, fmt, opts) => { NovaStudio.render(c, st.design, fmt, st.photo, opts || {}); const w = N && N.saveFile ? N.saveFile(`${base}_${tag}_${stamp}.png`, c.toDataURL("image/png").split(",")[1], "image/png") : ""; if (w) out.push(w); };
  if (st.fmt === "logo") { add("logo", "logo"); add("seffaf-koyu", "logo", { transparent: true, ink: "#111318" }); add("seffaf-acik", "logo", { transparent: true, ink: "#ffffff" }); }
  else if (st.fmt === "card") add("kartvizit", "card");
  else NovaStudio.SOCIAL.forEach(f => add(f, f));
  toast(out.length ? `✓ ${out.length} görsel Resimler/NOVA klasörüne kaydedildi` : "Kaydedilemedi", 4000);
}
function stSave() {
  if (!st.design) return toast("Önce bir tasarım oluştur.");
  stDraw();
  const b64 = $("#stCanvas").toDataURL("image/png").split(",")[1];
  const name = (st.design.headline || "tasarim").replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 40) + "_" + Date.now().toString(36) + ".png";
  const where = N && N.saveFile ? N.saveFile(name, b64, "image/png") : "";
  if (where) toast("✓ Kaydedildi: " + where, 4000);
  else { const a = document.createElement("a"); a.href = "data:image/png;base64," + b64; a.download = name; a.click(); }
}

/* ---------- hesap makinesi ve şans ---------- */
function numTR(x) { x = x.trim(); if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(x)) x = x.replace(/\./g, ""); return x.replace(",", "."); }
function fmtN(v) { return Math.abs(v - Math.round(v)) < 1e-9 ? Math.round(v).toLocaleString("tr-TR") : v.toLocaleString("tr-TR", { maximumFractionDigits: 4 }); }
function calcTR(n) {
  let t = n.replace(/(?<!\p{L})(kaç eder|kaç yapar|kaçtır|kaç|nedir|ne eder|hesapla|sonucu|eşittir)(?!\p{L})|=/gu, " ").replace(/[?.]/g, "").trim();
  let m = t.match(/^(\d[\d.,]*)'?\p{L}* yüzde (\d[\d.,]*)'?\p{L}*$/u) || t.match(/^yüzde (\d[\d.,]*)'?\p{L}* (\d[\d.,]*)'?\p{L}*$/u);
  if (m) { let a = +numTR(m[1]), b = +numTR(m[2]); if (t.startsWith("yüzde")) [a, b] = [b, a]; return `${fmtN(a)} sayısının yüzde ${fmtN(b)}'i ${fmtN(a * b / 100)} eder.`; }
  m = t.match(/^(\d[\d.,]*)'?\p{L}* karekök\p{L}*$/u) || t.match(/^karekök\p{L}* (\d[\d.,]*)$/u);
  if (m) return `${fmtN(+numTR(m[1]))} sayısının karekökü ${fmtN(Math.sqrt(+numTR(m[1])))}.`;
  if (!/\d/.test(t) || !/(?<!\p{L})(artı|eksi|çarpı|kere|bölü|üssü)(?!\p{L})|[+\-*/×÷]/u.test(t)) return "";
  let e = t.replace(/(?<!\p{L})artı(?!\p{L})/gu, "+").replace(/(?<!\p{L})eksi(?!\p{L})/gu, "-").replace(/(?<!\p{L})(çarpı|kere)(?!\p{L})|×/gu, "*").replace(/(?<!\p{L})bölü(?!\p{L})|÷/gu, "/").replace(/(?<!\p{L})üssü(?!\p{L})/gu, "**").replace(/\d[\d.,]*/g, numTR);
  if (!/^[\d.\s+\-*/()]+$/.test(e) || /\*\*\*/.test(e)) return "";
  try { const v = Function(`"use strict"; return (${e});`)(); if (!isFinite(v)) return "Sıfıra bölünemez."; return `Sonuç ${fmtN(v)}.`; } catch (x) { return ""; }
}
function chanceTR(n) {
  if (/yazı( mı)? tura|para at/.test(n)) return Math.random() < .5 ? "Yazı geldi." : "Tura geldi.";
  let m = n.match(/(\d+)?\s*zar at/);
  if (m) { const k = Math.min(+(m[1] || 1), 6), r = Array.from({ length: k }, () => 1 + Math.floor(Math.random() * 6)); return k === 1 ? `Zar: ${r[0]}.` : `Zarlar: ${r.join(", ")}. Toplam ${r.reduce((a, b) => a + b, 0)}.`; }
  m = n.match(/(\d+) (?:ile|ve) (\d+) arası\p{L}* (?:bir )?sayı (tut|seç|söyle|ver)/u);
  if (m) { const [a, b] = [+m[1], +m[2]].sort((x, y) => x - y); return `${a + Math.floor(Math.random() * (b - a + 1))}.`; }
  if (/(rastgele|bir) sayı (tut|seç|söyle)/.test(n)) return `${1 + Math.floor(Math.random() * 100)}.`;
  return "";
}

/* ---------- eşya hafızası: "anahtarları çekmeceye koydum" / "anahtarlarım nerede" ---------- */
const ITEM_VERBS = { koydum: "koydun", "bıraktım": "bıraktın", "sakladım": "sakladın", "astım": "astın", "yerleştirdim": "yerleştirdin", "park ettim": "park ettin", "kaldırdım": "kaldırdın" };
const stem4 = w => { w = tr(w).replace(/['’].*$/, ""); return w.length > 4 ? w.slice(0, 4) : w; };
function itemCommand(raw) {
  const t = raw.replace(/\s+/g, " ").trim().replace(/[.!?]+$/, "");
  const w = t.match(/^(?:nova[ ,]*)?(.+?)\s+(?:nerede|nerde|nereye (?:koydum|bıraktım|sakladım|park ettim|kaldırdım))$/i);
  if (w) {
    const words = (w[1].match(/[\p{L}\d]+/gu) || []).filter(x => !/^(benim|bizim|acaba|şimdi)$/i.test(x)); if (!words.length) return "";
    const key = stem4(words[words.length - 1]);
    for (const x of (S.memories || []).slice().reverse()) {
      if (!x.startsWith("Eşya:")) continue;
      const p = x.slice(5).split("|").map(y => y.trim());
      if (p.length >= 3 && p[0].split(/\s+/).some(y => stem4(y) === key)) return `${p[0][0].toLocaleUpperCase("tr-TR") + p[0].slice(1)} ${p[1]} ${ITEM_VERBS[p[2]] || p[2]}${p[3] ? ` (${p[3]})` : ""}.`;
    }
    return "";
  }
  const m = t.match(/^(?:nova[ ,]*)?(.+?)\s+(\S+(?:\s+\S+){0,3}?(?:[ya]|[ye]|n[ae]|[dt][ae]|nda|nde|içine|üstüne|altına|yanına))\s+(koydum|bıraktım|sakladım|astım|yerleştirdim|park ettim|kaldırdım)$/i);
  if (!m || /^(bunu|şunu|onu)$/i.test(m[1])) return "";
  const item = m[1].trim(), key = stem4(item.split(/\s+/).pop());
  const d = new Date(), when = `${d.getDate()} ${["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"][d.getMonth()]}`;
  const mem = (S.memories || []).filter(x => !(x.startsWith("Eşya:") && stem4(x.slice(5).split("|")[0].trim().split(/\s+/).pop()) === key));
  mem.push(`Eşya: ${item} | ${m[2]} | ${m[3]} | ${when}`); save({ memories: mem.slice(-60) });
  return `Tamam, ${item[0].toLocaleLowerCase("tr-TR") + item.slice(1)} ${m[2]} ${ITEM_VERBS[m[3]] || m[3]}. Sorduğunda söylerim.`;
}

/* ---------- rutinler: tek cümleyle birden çok iş ---------- */
const ROUTINES = { "günaydın": ["hava durumu nasıl", "kısa bülten"], "iyi geceler": ["yarın hava nasıl"], "işe başlıyorum": ["odak modu 25 dakika"], "eve geldim": ["hava durumu nasıl", "kısa bülten"] };
let inRoutine = false;
async function routineCommand(n) {
  const all = Object.assign({}, ROUTINES, S.routines || {});
  let m = n.match(/^(?:yeni )?rutin (?:oluştur|ekle|kur|yap)\p{L}*\s*[:,]?\s*(.+?)\s+(?:dediğimde|deyince|dersem|dediğim zaman)\s+(.+)$/u);
  if (m) {
    const steps = m[2].split(/,\s*|\s+(?:ve|sonra|ardından)\s+/).map(x => x.trim()).filter(Boolean).slice(0, 8);
    save({ routines: Object.assign({}, S.routines || {}, { [m[1].trim()]: steps }) });
    return `Tamam. '${m[1].trim()}' dediğinde sırasıyla şunları yapacağım: ${steps.join(", ")}.`;
  }
  if (/rutin(ler)?(imi|i)? (söyle|listele|neler|göster)|hangi rutinler/.test(n)) return "Rutinlerin: " + Object.keys(all).join(", ") + ". Yeni rutin için 'rutin oluştur: eve geldim dediğimde müzik aç ve kısa bülten' de.";
  m = n.match(/^(.+?) rutin\p{L}* (sil|kaldır|iptal)\p{L}*$/u);
  if (m && S.routines && S.routines[m[1]]) { const r = Object.assign({}, S.routines); delete r[m[1]]; save({ routines: r }); return `'${m[1]}' rutinini sildim.`; }
  const key = n.replace(/^nova[ ,]*/, "").trim();
  const steps = all[key] || ((m = key.match(/^(.+?) rutin\p{L}* (çalıştır|başlat|yap)$/u)) && all[m[1]]);
  if (!steps) return undefined;
  if (inRoutine) return "Bir rutinin içinden başka bir rutin başlatamıyorum.";
  inRoutine = true;
  const out = [{ "günaydın": "Günaydın! Güne hazırlanalım.", "iyi geceler": "İyi geceler.", "işe başlıyorum": "Kolay gelsin.", "eve geldim": "Hoş geldin!" }[key] || `${key} rutini başlıyor.`];
  try { for (const st of steps) { const r = await command(st); if (typeof r === "string" && r) out.push(r); else if (r === undefined) out.push(await brainAsk(st).catch(e => e.message)); } }
  finally { inRoutine = false; }
  return out.join(" ");
}

/* ================= ana akış ================= */
async function handle(text, spoken) {
  text = (text || "").trim(); if (!text) { setState("idle"); return; }
  if (state === "speaking") stopTalking();
  const my = ++thinkGen;
  setState("thinking"); caption("");
  let reply;
  try { reply = await command(text); }
  catch (e) { reply = e.message || String(e); }
  if (reply === undefined || reply === null) {
    try { reply = await brainAsk(text); history.push(["user", text], ["model", reply]); history = history.slice(-20); }
    catch (e) { reply = e.message || String(e); }
  }
  if (my !== thinkGen) return;                          // kullanıcı araya girdi
  if (reply === "") { setState("idle"); keepListening(400); return; }
  speak(reply);
}

/* ================= komutlar ================= */
const NUMW = { "bir": 1, "iki": 2, "üç": 3, "dört": 4, "beş": 5, "altı": 6, "yedi": 7, "sekiz": 8, "dokuz": 9, "on": 10, "on beş": 15, "yirmi": 20, "yirmi beş": 25, "otuz": 30, "kırk": 40, "kırk beş": 45, "elli": 50, "altmış": 60, "doksan": 90, "yüz": 100 };
function wordsToDigits(n) { for (const w of Object.keys(NUMW).sort((a, b) => b.length - a.length)) n = n.replace(new RegExp(`(^|\\s)${w}(?=\\s|$)`, "g"), `$1${NUMW[w]}`); return n; }
const has = (n, re) => re.test(n);

async function command(raw) {
  let n = tr(raw).replace(/[.!?]+$/, "").replace(/\s+/g, " ").trim();
  if (/^(dur|sus|yeter|tamam yeter|kes|sessiz ol)$/.test(n)) { stopTalking(); return ""; }

  // çipler arası geçiş: sıradaki / önceki / rastgele / otomatik
  if (/otomatik çip\p{L}* (kapat|durdur|iptal)|çip\p{L}* sabit (kalsın|tut)/u.test(n)) { save({ chip_auto: "" }); return "Otomatik çip kapalı."; }
  if (/her gün (farklı|başka|yeni) (bir )?çip/.test(n)) { save({ chip_auto: "gun" }); chipAutoSlot = ""; chipAutoTick(); return "Tamam, her gün farklı bir çiple karşılayacağım."; }
  if (/otomatik çip\p{L}* (aç|başlat|aktif)|çip\p{L}* (saate|güne) göre|saate göre çip/u.test(n)) { save({ chip_auto: "saat" }); chipAutoSlot = ""; chipAutoTick(); return "Tamam, çip günün saatine göre değişecek: sabah NOVA, 10'da ORION, 13'te ATLAS, 17'de LAYRA, 20'de PIXEL, 23'te NEBULA."; }
  if (/(sıradaki|sonraki|bir sonraki|diğer) çip|çip\p{L}* (ilerle|değiştir)$|önceki çip|çip\p{L}* geri|rastgele (bir )?çip|şansıma (bir )?çip|sürpriz çip/u.test(n)) {
    const i = CHIP_ORDER.indexOf(S.chip), L = CHIP_ORDER.length;
    const id = /önceki|geri/.test(n) ? CHIP_ORDER[(i - 1 + L) % L] : /rastgele|şansıma|sürpriz/.test(n) ? CHIP_ORDER.filter(x => x !== S.chip)[Math.floor(Math.random() * (L - 1))] : CHIP_ORDER[(i + 1) % L];
    applyChip(id); return CHIPS[id].hi;
  }

  // çip değiştir
  let m = n.match(/(nova|atlas|layra|lyra|leyra|lira|kronos|vega|orion|oryon|nebula|pixel|piksel)('?(ya|ye|a|e|y[ae]))?\s*(geç|değiştir|ol|çipine)/);
  if (m) { const id = { layra: "lyra", leyra: "lyra", lira: "lyra", oryon: "orion", piksel: "pixel" }[m[1]] || m[1]; applyChip(id); return CHIPS[id].hi; }

  // açıkça bilgisayara
  const pcExplicit = /(bilgisayar(da|dan|ı|ım|ıma|a)?|pc'?(de|den|yi)?|laptop(ta|tan)?)\b/.test(n) && !/telefon/.test(n);
  if (pcExplicit && pc.ok) return pcSend(raw);

  // hafıza
  const mr = memoryCommand(raw); if (mr !== undefined) return mr;
  // eşya hafızası, rutinler, hesap, şans, odak
  const ir = itemCommand(raw); if (ir) return ir;
  const rr = await routineCommand(n); if (rr !== undefined) return rr;
  const cr = calcTR(n) || chanceTR(n); if (cr) return cr;
  const fm = n.match(/pomodoro|odak (modu|süresi|zamanı)|odaklanmam lazım|çalışma (modu|seansı)/);
  if (fm) {
    if (/(kapat|bitir|durdur|iptal)/.test(n)) { const k = timers.length; timers.length = 0; renderTimers(); return k ? "Odak modunu kapattım." : "Açık bir odak süresi yok."; }
    const mm = n.match(/(\d+) dakika/), min = mm ? Math.max(5, Math.min(120, +mm[1])) : 25;
    addTimer(min * 60, "Odak süresi bitti. Beş dakika mola ver; hazır olunca 'odak modu' de.");
    return `Odak modu başladı: ${min} dakika. Bitince haber vereceğim.`;
  }

  // sohbeti sıfırla
  if (/^(nova )?(sohbeti sıfırla|konuşmayı sıfırla|yeni sohbet)$/.test(n)) { history = []; return "Sohbeti sıfırladım."; }

  // haber bülteni (yapay zekâ ile özetlenmiş sesli bülten)
  const bc = bulletinCommand(n);
  if (bc) {
    if (bc[0] === "sections+" || bc[0] === "sections-") {
      const cur = (S.bulletin_sections || "gundem,yerel,ekonomi,dunya,spor").split(",").filter(x => x && x !== bc[1]).concat(bc[0] === "sections+" ? [bc[1]] : []);
      save({ bulletin_sections: cur.join(",") }); return "Tamam. Bülten bölümleri: " + (cur.map(c => BUL_NAMES[c] || c).join(", ") || "hiçbir bölüm") + ".";
    }
    if (bc[0] === "length") { save({ bulletin_length: bc[1] }); return { kisa: "Bundan sonra bültenler kısa olacak.", orta: "Bültenler orta uzunlukta olacak.", uzun: "Bundan sonra bültenler daha ayrıntılı olacak." }[bc[1]]; }
    return bulletinReply(bc[1]);
  }

  // kamera
  if (/kamera(yı|y[ıi])? (aç|başlat|göster)/.test(n)) { camOpen(); return "Kamerayı açtım."; }
  if (/kamera(yı|y[ıi])? kapat/.test(n)) { camStop(); go("home"); return "Kamerayı kapattım."; }
  if (/(fotoğraf|resim) çek/.test(n)) { const ok = await camPhoto(); return ok ? "" : "Fotoğraf çekemedim."; }
  if (/kamera(da|ya) (ne|bak)|kamera\p{L}* .*(yazı|metin|etiket|tabela)|kameradaki|kameraya tuttuğum|elimde ne var|beni görüyor musun/u.test(n)) {
    const q = /(yazı|metin|etiket|tabela)/.test(n) ? (/çevir/.test(n) ? CAM_Q.translate : CAM_Q.read) : raw;
    return camAsk(q);
  }

  // hologram
  const ho = holoCommand(n);
  if (ho) return ho;

  // sosyal medya stüdyosu
  if (/^(tasarımı|görseli|paylaşımı|logoyu|kartviziti) (kaydet|indir)/.test(n)) { stSave(); return "Tasarımı kaydediyorum."; }
  const stc = NovaStudio.command(n);
  if (stc && stc[0] === "saveall") { stSaveAll(); return "Tasarımı bütün formatlarda kaydediyorum."; }
  if (stc && stc[0] === "video") return stVideoMake(stc[1]);
  if (stc && stc[0] === "reply") return stReplyMake(stc[1]);
  if (stc && stc[0] === "plan") return stPlanMake(stc[1]);
  if (stc && (stc[0] === "design" || st.design)) return stMake(stc[1], stc[2], stc[0] === "edit");

  // 3D modelleme
  if (/^(3 ?d )?model(i|imi)? (kaydet|indir|dışa aktar)/.test(n)) { m3dSave("glb"); return "Modeli kaydediyorum."; }
  const m3 = m3dCommand(n);
  if (m3 && (m3[0] === "new" || m3dSpec)) return m3dMake(m3[1], m3[0] === "edit");

  // harita / yol tarifi
  m = raw.match(/^(.+?)['’]?(?:y?[ae]|n[ae])\s+(?:nasıl giderim|yol tarifi(?:\s+(?:ver|al|aç))?|navigasyon(?:u)? (?:başlat|aç))$/i)
    || raw.match(/^(?:yol tarifi|navigasyon)[:,]?\s+(.+)$/i);
  if (m) { openUrl("https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(m[1].trim())); return `${m[1].trim()} için yol tarifini açtım.`; }
  m = raw.match(/^(.+?)['’]?(?:y?[ıiuü]|n[ıiuü])?\s+haritada\s+(?:göster|aç|bul)$/i) || raw.match(/^haritada\s+(.+?)['’]?(?:y?[ıiuü])?\s+(?:göster|aç|bul)$/i);
  if (m) { openUrl("https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(m[1].trim())); return `${m[1].trim()} haritada açılıyor.`; }

  // saat / tarih
  if (/^saat kaç|saat kaç\b/.test(n)) return "Saat " + new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }) + ".";
  if (/(bugün (ayın kaçı|günlerden ne|hangi gün|ne günü)|tarih(i)? (ne|kaç))/.test(n)) return "Bugün " + new Date().toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) + ".";

  // robot süpürge
  const v = vacIntent(n);
  if (v && (tuyaReady() || pc.ok)) return vacuumDo(v[0], v[1], raw);

  // mesaj
  if (/(whatsapp|vatsap|watsap|wasap|telegram|mesaj)/.test(n) || /\b(yaz|gönder|mesaj at)$/.test(n) && /'?(y?[ae]|n[ae])\s/.test(n)) {
    const r = await message(raw, n); if (r !== undefined) return r;
  }

  // zamanlayıcı / hatırlatıcı
  const nd = wordsToDigits(n).replace(/(\d+) buçuk/, (_, x) => (parseInt(x) + .5).toString()).replace(/yarım saat/, "30 dakika");
  m = nd.match(/(\d+(?:[.,]\d+)?)\s*(saniye|sn|dakika|dk|saat)/);
  if (m && /(zamanlayıcı|sayaç|alarm|sonra|hatırlat|kur|geri say)/.test(nd)) {
    const k = { saniye: 1, sn: 1, dakika: 60, dk: 60, saat: 3600 }[m[2]];
    const sec = Math.round(parseFloat(m[1].replace(",", ".")) * k);
    const rm = raw.match(/sonra\s+(.+?)(\s+diye)?\s+hatırlat/i) || raw.match(/hatırlat(?:ıcı)?[:,]?\s+(.+)/i);
    addTimer(sec, rm ? rm[1] : "");
    return `Tamam, ${humanDur(sec)} sonra ${rm ? "hatırlatacağım" : "haber vereceğim"}.`;
  }
  if (/(zamanlayıcı|sayaç)(ları|ı)? (iptal|kapat|sil|durdur)/.test(n)) { timers.forEach(t => clearTimeout(t.h)); timers = []; renderTimers(); return "Zamanlayıcıları iptal ettim."; }
  if (/(kaç dakika kaldı|ne kadar kaldı|zamanlayıcı (ne durumda|kaç))/.test(n)) {
    if (!timers.length) return "Kurulu zamanlayıcı yok.";
    return "Kalan süre " + humanDur(Math.max(0, Math.round((timers[0].end - Date.now()) / 1000))) + ".";
  }

  // notlar
  m = raw.match(/^(?:not al|not et|bunu not al|şunu not al)[:,]?\s+(.+)/i) || raw.match(/^(.+?)\s+(?:diye )?not (?:al|et)$/i);
  if (m) { addNote(m[1]); return "Not aldım."; }
  if (/notlar(ımı|ı) (oku|söyle|göster)/.test(n)) { const ns = notes(); go("tools"); return ns.length ? "Notların: " + ns.slice(0, 5).map(x => x.text).join(". ") : "Hiç notun yok."; }

  // haberler
  if (/(haber|gündem|son dakika|manşet)/.test(n) && !/(kanal|izle|canlı)/.test(n)) {
    const cat = /son dakika/.test(n) ? "sondakika" : /dünya/.test(n) ? "dunya" : /ekonomi/.test(n) ? "ekonomi" : /spor/.test(n) ? "spor" : /teknoloji|bilim/.test(n) ? "teknoloji" : "gundem";
    const items = await loadNews(cat); if (!$(".layout").offsetWidth || innerWidth < 880) go("news");
    if (!items.length) return "Haberlere şu an ulaşamadım.";
    return "İşte öne çıkanlar. " + items.slice(0, 5).map(x => x.title.replace(/[.!?]*$/, ".")).join(" ");
  }

  // canlı tv
  const ch = tvFind(n);
  if (ch && /(aç|izle|canlı|kanal|yayın)/.test(n)) { openUrl(ch[4]); return `${ch[1]} canlı yayınını açıyorum.`; }

  // hava
  if (/(hava|yağmur|kar yağ|sıcaklık|derece|şemsiye)/.test(n) && !/(hava ?yolu|havale|havalimanı)/.test(n)) {
    const cm = raw.match(/([A-ZÇĞİÖŞÜa-zçğıöşü]+)['’]?(?:da|de|ta|te|daki|deki)\s+(?:yarın\s+)?hava/i);
    return weatherReply(cm ? cm[1] : S.city, /yarın/.test(n));
  }

  // döviz / altın
  if (/(dolar|euro|avro|sterlin|altın|döviz|kur)/.test(n) && /(kaç|ne kadar|fiyat|kuru|oldu|nedir)/.test(n)) return ratesReply(n);

  // deprem
  if (/deprem/.test(n)) return quakeReply(n);

  // namaz vakti
  if (/(ezan|namaz|iftar|sahur|imsak|vakti)/.test(n)) return prayerReply(n);

  // hesap
  m = n.replace(/x|×/g, "*").replace(/÷/g, "/").replace(/artı/g, "+").replace(/eksi/g, "-").replace(/çarpı/g, "*").replace(/bölü/g, "/")
    .match(/^(?:hesapla\s+)?([\d\s+\-*/().,]+?)\s*(?:kaç(?: eder)?|eder|=|\?)?$/);
  if (m && /\d\s*[+\-*/]\s*\d/.test(m[1])) { try { const r = Function(`"use strict";return (${m[1].replace(/,/g, ".")})`)(); if (isFinite(r)) return `${m[1].trim().replace(/\s*\*\s*/g, " çarpı ").replace(/\s*\/\s*/g, " bölü ").replace(/\s*\+\s*/g, " artı ").replace(/\s+-\s*/g, " eksi ")} eşittir ${(+r.toFixed(6)).toLocaleString("tr-TR")}.`; } catch (e) {} }

  // ses / medya
  if (/sesi (aç|yükselt|arttır|artır)/.test(n)) { N && [0, 1, 2].forEach(() => N.volume("up")); return ""; }
  if (/sesi (kıs|azalt|düşür)/.test(n)) { N && [0, 1, 2].forEach(() => N.volume("down")); return ""; }
  if (/sesi kapat|sessize al/.test(n)) { N && N.volume("mute"); return ""; }
  if (/(sonraki|diğer) (şarkı|parça)|şarkıyı (geç|değiştir)/.test(n)) { N && N.media("next"); return ""; }
  if (/önceki (şarkı|parça)/.test(n)) { N && N.media("prev"); return ""; }
  if (/(müziği|şarkıyı) (durdur|kapat)|müzik dur/.test(n)) { N && N.media("pause"); return ""; }
  if (/(müziğe|şarkıya) devam/.test(n)) { N && N.media("play"); return ""; }

  // müzik
  const music = musicIntent(n);
  if (music) return playMusic(music.q, music.src);

  // uygulama / site aç
  m = n.match(/^(.+?)\s+(?:uygulamasını\s+)?(?:aç|başlat)$/);
  if (m) {
    let name = m[1].replace(/['’].*$/, "").trim();
    if (/\.(com|net|org|tr)/.test(name)) { openUrl("https://" + name.replace(/^https?:\/\//, "")); return `${name} açılıyor.`; }
    if (N) {
      const cands = [name, name.replace(/(yı|yi|yu|yü|ı|i|u|ü|nı|ni)$/, ""), name.replace(/(ı|i|u|ü)$/, "")];
      for (const c of cands) { if (c.length < 2) continue; const got = N.openApp(c); if (got) return `${got} açılıyor.`; }
      return `${name} adında bir uygulama bulamadım.`;
    }
  }

  // ayarlar / hakkında / güncelleme
  if (/güncelleme(leri)? (denetle|kontrol)|güncelle(me)? var mı/.test(n)) { const u = await checkUpdate(true); return u ? `Yeni sürüm var: ${u.v}. İndirme ekranını açtım.` : "NOVA güncel."; }
  if (/(seni|bunu) (kim|kimler) (yaptı|geliştirdi|tasarladı)/.test(n)) { go("about"); return "Beni Samet Şahin geliştirdi."; }

  return undefined;  // beyne sor
}
function humanDur(s) { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return [h && `${h} saat`, m && `${m} dakika`, x && `${x} saniye`].filter(Boolean).join(" ") || "0 saniye"; }

/* ---------- müzik ---------- */
function musicIntent(n) {
  const src = /spotify/.test(n) ? "spotify" : /youtube|yutup|yotube/.test(n) ? "youtube" : null;
  const verb = /(^|\s)(çal|oynat|dinlet|dinle|aç)(\s|$)/.test(n);
  const word = /(şarkı|müzik|parça|albüm|şarkısı|türkü|playlist|çalma listesi)/.test(n) || /(^|\s)(çal|oynat|dinlet)(\s|$)/.test(n);
  if (!(src || word) || !verb) return null;
  let q = n.replace(/(spotify|youtube|yutup|yotube)('?(dan|den|da|de|ta|te))?/g, "")
    .replace(/(şarkısını|şarkıları|şarkısı|şarkı|müziği|müzik|parçasını|parça|albümünü|türküsü|playlist|çalma listesi)/g, "")
    .replace(/(^|\s)(bir|bana|biraz|lütfen|aç|çal|oynat|dinlet|dinle)(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
  if (!q && !src) return null;
  return { q, src: src || "youtube" };
}
async function playMusic(q, src) {
  q = q || "popüler türkçe şarkılar";
  if (src === "spotify") {
    if (N && N.hasApp("com.spotify.music")) openUrl("spotify:search:" + encodeURIComponent(q));
    else openUrl("https://open.spotify.com/search/" + encodeURIComponent(q));
    return `Spotify'da ${q} açıyorum.`;
  }
  const r = await http("https://www.youtube.com/results?search_query=" + encodeURIComponent(q), { headers: { Cookie: "CONSENT=YES+1" } });
  const id = (r.body.match(/"videoRenderer":\{"videoId":"([\w-]{11})"/) || r.body.match(/"videoId":"([\w-]{11})"/) || [])[1];
  if (id) openUrl(N && N.hasApp("com.google.android.youtube") ? "vnd.youtube:" + id : "https://www.youtube.com/watch?v=" + id);
  else openUrl("https://www.youtube.com/results?search_query=" + encodeURIComponent(q));
  return `${q.replace(/(^|\s)\S/g, s => s.toLocaleUpperCase("tr-TR"))} açılıyor.`;
}

/* ---------- mesaj ---------- */
async function message(raw, n) {
  const app = /telegram/.test(n) ? "telegram" : "whatsapp";
  if (pc.ok && S.pc_first) {                                   // bilgisayardaki NOVA otomatik gönderir
    const r = await pcSend(raw); return r;
  }
  let m = raw.match(/^(.+?)['’]?(?:y[ae]|n[ae]|[ae])\s+(?:whatsapp['’]?(?:tan|dan)\s+|telegram['’]?dan\s+)?(.+?)\s+(?:diye\s+)?(?:yaz|gönder|mesaj(?:ı)? (?:at|gönder)|de)$/i);
  const body = m ? m[2].replace(/^(whatsapp|telegram)['’]?\w*\s+/i, "") : raw.replace(/(whatsapp|telegram)['’]?\w*/ig, "").replace(/\b(mesaj|yaz|gönder|at)\b/ig, "").trim();
  const who = m ? m[1].replace(/^(whatsapp|telegram)['’]?\w*\s+/i, "") : "";
  if (!body) return undefined;
  const pkg = app === "telegram" ? "org.telegram.messenger" : (N && !N.hasApp("com.whatsapp") && N.hasApp("com.whatsapp.w4b") ? "com.whatsapp.w4b" : "com.whatsapp");
  if (N && !N.hasApp(pkg)) return `${app === "telegram" ? "Telegram" : "WhatsApp"} bu telefonda yüklü değil.`;
  N ? N.share(body, pkg) : navigator.share && navigator.share({ text: body });
  return who ? `${app === "telegram" ? "Telegram" : "WhatsApp"} açıldı. ${who} kişisini seçip gönder.` : "Mesaj hazır, kişiyi seçip gönder.";
}

/* ================= zamanlayıcılar & notlar ================= */
let timers = [];
function addTimer(sec, label) {
  const t = { id: Date.now() + Math.random(), end: Date.now() + sec * 1000, label: label || "", sec };
  t.h = setTimeout(() => fireTimer(t), sec * 1000);
  timers.push(t); timers.sort((a, b) => a.end - b.end); renderTimers();
  store("timers", timers.map(({ h, ...x }) => x));
}
function fireTimer(t) {
  timers = timers.filter(x => x !== t); renderTimers(); store("timers", timers.map(({ h, ...x }) => x));
  N && N.vibrate(900);
  speak(t.label ? `Hatırlatma: ${t.label}` : "Süre doldu!");
  toast(t.label ? "⏰ " + t.label : "⏰ Süre doldu", 6000);
}
function renderTimers() {
  const ul = $("#timerList");
  ul.innerHTML = timers.length ? "" : '<li class="empty" style="background:none;border:0">Kurulu zamanlayıcı yok.</li>';
  for (const t of timers) {
    const li = document.createElement("li");
    li.innerHTML = `<b data-end="${t.end}"></b><span>${esc(t.label || humanDur(t.sec))}</span><button aria-label="Sil">✕</button>`;
    li.querySelector("button").onclick = () => { clearTimeout(t.h); timers = timers.filter(x => x !== t); renderTimers(); store("timers", timers.map(({ h, ...x }) => x)); };
    ul.appendChild(li);
  }
  tick();
}
function tick() {
  for (const b of $$("#timerList b[data-end]")) { const s = Math.max(0, Math.round((+b.dataset.end - Date.now()) / 1000)); b.textContent = `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; }
  $("#tmNow").textContent = timers.length ? $("#timerList b")?.textContent || "" : "Yok";
}
setInterval(tick, 1000);
(store("timers") || []).forEach(t => { const left = Math.round((t.end - Date.now()) / 1000); if (left > 0) addTimer(left, t.label); });
$$("#tmQuick button").forEach(b => b.onclick = () => { addTimer(+b.dataset.m * 60, ""); toast(`${b.textContent} kuruldu`); });

const notes = () => store("notes") || [];
function addNote(text) { const ns = notes(); ns.unshift({ text: text.trim(), at: Date.now() }); store("notes", ns.slice(0, 200)); renderNotes(); }
function renderNotes() {
  const ul = $("#noteList"), ns = notes(); ul.innerHTML = ns.length ? "" : '<li class="empty" style="background:none;border:0">Henüz not yok. "Not al: süt al" diyebilirsin.</li>';
  ns.forEach((x, i) => {
    const li = document.createElement("li");
    li.innerHTML = `<span>${esc(x.text)}</span><button aria-label="Paylaş">⇪</button><button aria-label="Sil">✕</button>`;
    const [sh, del] = li.querySelectorAll("button");
    sh.onclick = () => N ? N.share(x.text, "") : navigator.share && navigator.share({ text: x.text });
    del.onclick = () => { const a = notes(); a.splice(i, 1); store("notes", a); renderNotes(); };
    ul.appendChild(li);
  });
}
$("#noteForm").onsubmit = e => { e.preventDefault(); const v = $("#noteInput").value.trim(); if (v) { addNote(v); $("#noteInput").value = ""; } };

/* ================= haberler ================= */
const FEEDS = {
  gundem: [["NTV", "https://www.ntv.com.tr/gundem.rss"], ["TRT Haber", "https://www.trthaber.com/manset_articles.rss"]],
  sondakika: [["TRT Haber", "https://www.trthaber.com/sondakika_articles.rss"], ["NTV", "https://www.ntv.com.tr/son-dakika.rss"]],
  dunya: [["BBC Türkçe", "https://feeds.bbci.co.uk/turkce/rss.xml"], ["NTV", "https://www.ntv.com.tr/dunya.rss"]],
  ekonomi: [["NTV", "https://www.ntv.com.tr/ekonomi.rss"], ["TRT Haber", "https://www.trthaber.com/ekonomi_articles.rss"]],
  spor: [["NTV Spor", "https://www.ntvspor.net/rss"], ["TRT Haber", "https://www.trthaber.com/spor_articles.rss"]],
  teknoloji: [["NTV", "https://www.ntv.com.tr/teknoloji.rss"], ["TRT Haber", "https://www.trthaber.com/bilim_teknoloji_articles.rss"]],
};
const newsCache = {}; let newsCat = "gundem", newsItems = [];
function parseFeed(xml, source) {
  const doc = new DOMParser().parseFromString(xml, "text/xml"), out = [];
  for (const it of [...doc.querySelectorAll("item, entry")].slice(0, 20)) {
    const g = sel => it.querySelector(sel)?.textContent?.trim() || "";
    const link = g("link") || it.querySelector("link")?.getAttribute("href") || "";
    const raw = g("description") || g("summary") || g("content");
    let img = it.querySelector("enclosure[type^=image], enclosure")?.getAttribute("url") || [...it.getElementsByTagName("*")].find(e => /thumbnail|content/i.test(e.localName) && e.getAttribute("url"))?.getAttribute("url") || ((raw.match(/<img[^>]+src="([^"]+)"/) || [])[1]) || "";
    const when = Date.parse(g("pubDate") || g("published") || g("updated")) || 0;
    const title = g("title").replace(/<[^>]+>/g, "");
    if (title) out.push({ title, link, img, when, source });
  }
  return out;
}
async function loadNews(cat) {
  if (newsCache[cat] && Date.now() - newsCache[cat].at < 600e3) return newsCache[cat].items;
  const lists = await Promise.all(FEEDS[cat].map(([s, u]) => http(u).then(r => r.status === 200 ? parseFeed(r.body, s) : []).catch(() => [])));
  const seen = new Set(), items = [];
  for (const x of lists.flat().sort((a, b) => b.when - a.when)) { const k = tr(x.title).slice(0, 50); if (!seen.has(k)) { seen.add(k); items.push(x); } }
  newsCache[cat] = { at: Date.now(), items };
  if (cat === newsCat) renderNews(items, $("#newsList"));
  if (cat === "gundem") renderNews(items.slice(0, 6), $("#todayNews"));
  return items;
}
function ago(t) { if (!t) return ""; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "şimdi" : m < 60 ? `${m} dk önce` : m < 1440 ? `${Math.round(m / 60)} sa önce` : `${Math.round(m / 1440)} gün önce`; }
function renderNews(items, ul) {
  if (!items.length) { ul.innerHTML = '<li class="empty">Haberlere ulaşılamadı.</li>'; return; }
  ul.innerHTML = "";
  for (const x of items) {
    const li = document.createElement("li"); li.className = "item";
    li.innerHTML = (x.img ? `<img loading="lazy" src="${esc(x.img)}" alt="">` : "") + `<div><b>${esc(x.title)}</b><small>${esc(x.source)} · ${ago(x.when)}</small></div>`;
    const im = li.querySelector("img"); if (im) im.onerror = () => im.remove();
    li.onclick = () => x.link && openUrl(x.link);
    ul.appendChild(li);
  }
}
$$("#newsTabs button").forEach(b => b.onclick = () => {
  $$("#newsTabs button").forEach(x => x.classList.toggle("on", x === b)); newsCat = b.dataset.c;
  $("#newsList").innerHTML = '<li class="empty">Yükleniyor…</li>'; loadNews(newsCat).then(i => renderNews(i, $("#newsList")));
});
$("#newsRead").onclick = async () => { const i = await loadNews(newsCat); speak(i.slice(0, 6).map(x => x.title.replace(/[.!?]*$/, ".")).join(" ")); };

/* ================= hava, döviz, deprem, namaz ================= */
const WMO = { 0: "açık", 1: "az bulutlu", 2: "parçalı bulutlu", 3: "kapalı", 45: "sisli", 48: "sisli", 51: "hafif çisentili", 53: "çisentili", 55: "çisentili", 61: "hafif yağmurlu", 63: "yağmurlu", 65: "şiddetli yağmurlu", 71: "hafif karlı", 73: "karlı", 75: "yoğun karlı", 80: "sağanak yağışlı", 81: "sağanak yağışlı", 82: "şiddetli sağanaklı", 95: "fırtınalı", 96: "dolulu fırtınalı", 99: "dolulu fırtınalı" };
const ICON = c => c === 0 ? "☀" : c <= 2 ? "⛅" : c === 3 ? "☁" : c < 50 ? "🌫" : c < 70 || c >= 80 && c < 90 ? "🌧" : c < 80 ? "🌨" : "⛈";
async function weather(city) {
  const g = await getJSON("https://geocoding-api.open-meteo.com/v1/search?count=1&language=tr&name=" + encodeURIComponent(city));
  const p = g.data && g.data.results && g.data.results[0]; if (!p) return null;
  const w = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${p.latitude}&longitude=${p.longitude}&current=temperature_2m,weather_code,wind_speed_10m,apparent_temperature&daily=temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max&timezone=auto&forecast_days=2`);
  return w.data ? { name: p.name, ...w.data } : null;
}
async function weatherReply(city, tomorrow) {
  const w = await weather(city || "İstanbul"); if (!w) return `${city} için hava durumuna ulaşamadım.`;
  if (tomorrow) { const d = w.daily; return `Yarın ${w.name}'da hava ${WMO[d.weather_code[1]] || "değişken"}, en yüksek ${Math.round(d.temperature_2m_max[1])}, en düşük ${Math.round(d.temperature_2m_min[1])} derece. Yağış ihtimali yüzde ${d.precipitation_probability_max[1] ?? 0}.`; }
  const c = w.current, d = w.daily;
  return `${w.name}'da şu an ${Math.round(c.temperature_2m)} derece, hava ${WMO[c.weather_code] || "değişken"}. Bugün en yüksek ${Math.round(d.temperature_2m_max[0])} derece` + (d.precipitation_probability_max[0] > 40 ? `, yağış ihtimali yüzde ${d.precipitation_probability_max[0]}, şemsiyeni al.` : ".");
}
async function rates() {
  const r = await getJSON("https://finans.truncgil.com/v4/today.json"); const j = r.data || {};
  const val = k => { const v = j[k] || {}; const s = v.Selling ?? v["Satış"] ?? v.Buying; return typeof s === "string" ? parseFloat(s.replace(/\./g, "").replace(",", ".")) : +s; };
  const o = {}; for (const [c, k] of [["USD", "USD"], ["EUR", "EUR"], ["GBP", "GBP"], ["ALTIN", "GRA"]]) { const x = val(k); if (isFinite(x)) o[c] = x; }
  return o;
}
const fmtTL = x => x.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
async function ratesReply(n) {
  const r = await rates(); if (!Object.keys(r).length) return "Döviz kurlarına şu an ulaşamadım.";
  const parts = [];
  if (/dolar/.test(n)) parts.push(`Dolar ${fmtTL(r.USD)} lira`);
  if (/euro|avro/.test(n)) parts.push(`Euro ${fmtTL(r.EUR)} lira`);
  if (/sterlin/.test(n)) parts.push(`Sterlin ${fmtTL(r.GBP)} lira`);
  if (/altın/.test(n)) parts.push(`Gram altın ${fmtTL(r.ALTIN)} lira`);
  if (!parts.length) parts.push(`Dolar ${fmtTL(r.USD)}`, `Euro ${fmtTL(r.EUR)}`, `gram altın ${fmtTL(r.ALTIN)} lira`);
  return parts.join(", ") + ".";
}
async function quakeReply(n) {
  const end = new Date(), start = new Date(end - 864e5), f = d => d.toISOString().slice(0, 19);
  const big = /büyük|4/.test(n);
  const r = await getJSON(`https://deprem.afad.gov.tr/apiv2/event/filter?start=${f(start)}&end=${f(end)}&orderby=timedesc&limit=50&minmag=${big ? 3.5 : 0}`);
  if (!Array.isArray(r.data)) return "Deprem bilgisine şu an ulaşamadım.";
  if (!r.data.length) return "Son 24 saatte kayda değer bir deprem yok.";
  const q = r.data.slice(0, 4).map(x => ({ mag: (+x.magnitude).toFixed(1), place: x.location || x.province || "", time: new Date(x.date.replace("Z", "") + "Z").toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }) }));
  return `En son deprem saat ${q[0].time}'da ${q[0].place} civarında, büyüklüğü ${q[0].mag}.` + (q.length > 1 ? " Öncekiler: " + q.slice(1).map(x => `${x.place} ${x.mag}`).join(", ") + "." : "");
}
async function prayerReply(n) {
  const r = await getJSON(`https://api.aladhan.com/v1/timingsByCity?country=Turkey&method=13&city=${encodeURIComponent(S.city || "İstanbul")}`);
  const t = r.data && r.data.data && r.data.data.timings; if (!t) return "Namaz vakitlerine şu an ulaşamadım.";
  const V = [["Fajr", "imsak"], ["Sunrise", "güneş"], ["Dhuhr", "öğle"], ["Asr", "ikindi"], ["Maghrib", "akşam"], ["Isha", "yatsı"]];
  for (const [en, name] of V) if (n.includes(name) || name === "akşam" && /iftar/.test(n) || name === "imsak" && /sahur/.test(n)) return `${S.city} için ${name} vakti ${t[en].slice(0, 5)}.`;
  const now = new Date().toTimeString().slice(0, 5);
  const next = V.find(([en]) => t[en].slice(0, 5) > now) || V[0];
  return `${S.city} için sıradaki vakit ${next[1]}, saat ${t[next[0]].slice(0, 5)}.`;
}

/* ================= canlı TV ================= */
const TV = [
  ["trt1", "TRT 1", "Ulusal", "#1f6feb", "https://www.tabii.com/tr/watch/live/trt1", ["trt 1", "trt bir", "trt1"]],
  ["atv", "ATV", "Ulusal", "#0aa5e8", "https://www.atv.com.tr/canli-yayin", ["atv", "a tv"]],
  ["show", "Show TV", "Ulusal", "#e3262f", "https://www.showtv.com.tr/canli-yayin", ["show tv", "şov tv", "show"]],
  ["star", "Star TV", "Ulusal", "#f2b705", "https://www.startv.com.tr/canli-yayin", ["star tv", "star"]],
  ["kanald", "Kanal D", "Ulusal", "#2b59c3", "https://www.kanald.com.tr/canli-yayin", ["kanal d", "kanal de"]],
  ["now", "NOW", "Ulusal", "#ff5a1f", "https://www.nowtv.com.tr/canli-yayin", ["now tv", "now", "fox tv"]],
  ["tv8", "TV8", "Ulusal", "#8a2be2", "https://www.tv8.com.tr/canli-yayin", ["tv8", "tv 8", "tv sekiz"]],
  ["kanal7", "Kanal 7", "Ulusal", "#c2185b", "https://www.kanal7.com/canli-izle", ["kanal 7", "kanal yedi"]],
  ["trthaber", "TRT Haber", "Haber", "#d32f2f", "https://www.tabii.com/tr/watch/live/trthaber", ["trt haber"]],
  ["ntv", "NTV", "Haber", "#0057b8", "https://www.ntv.com.tr/canli-yayin/ntv", ["ntv", "en tv"]],
  ["haberturk", "Habertürk", "Haber", "#b71c1c", "https://www.haberturk.com/canliyayin", ["habertürk", "haber türk"]],
  ["cnnturk", "CNN Türk", "Haber", "#cc0000", "https://www.cnnturk.com/canli-yayin", ["cnn türk", "cnn"]],
  ["ahaber", "A Haber", "Haber", "#e53935", "https://www.ahaber.com.tr/canli-yayin", ["a haber"]],
  ["halktv", "Halk TV", "Haber", "#e65100", "https://halktv.com.tr/canli-yayin", ["halk tv"]],
  ["sozcu", "Sözcü TV", "Haber", "#424242", "https://www.szctv.com.tr/canli-yayin-izle", ["sözcü tv", "sözcü"]],
  ["tv100", "tv100", "Haber", "#00897b", "https://www.tv100.com/canli-yayin", ["tv100", "tv 100", "tv yüz"]],
  ["trtspor", "TRT Spor", "Spor ve çocuk", "#2e7d32", "https://www.tabii.com/tr/watch/live/trtspor", ["trt spor"]],
  ["trtcocuk", "TRT Çocuk", "Spor ve çocuk", "#fb8c00", "https://www.tabii.com/tr/watch/live/trtcocuk", ["trt çocuk"]],
];
function tvFind(n) { let best = null; for (const c of TV) for (const a of c[5]) if (new RegExp(`(^|\\s)${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s|'|$)`).test(n) && (!best || a.length > best[1])) best = [c, a.length]; return best && best[0]; }
function buildTV() {
  const g = $("#tvGrid"); let grp = "";
  for (const c of TV) {
    if (c[2] !== grp) { grp = c[2]; const h = document.createElement("h3"); h.textContent = grp; g.appendChild(h); }
    const b = document.createElement("button"); b.style.setProperty("--c", c[3]); b.innerHTML = `${esc(c[1])}<small>canlı izle</small>`;
    b.onclick = () => openUrl(c[4]); g.appendChild(b);
  }
}

/* ================= robot süpürge (Şımart / Tuya bulutu) ================= */
const STATUS_TR = { standby: "beklemede", smart_clean: "temizlik yapıyor", smart: "temizlik yapıyor", cleaning: "temizlik yapıyor", zone_clean: "bölge temizliği yapıyor", part_clean: "nokta temizliği yapıyor", wall_clean: "kenar temizliği yapıyor", spiral: "spiral temizlik yapıyor", mop_clean: "paspas yapıyor", paused: "duraklatıldı", pause: "duraklatıldı", goto_charge: "şarja dönüyor", go_charging: "şarja dönüyor", charging: "şarj oluyor", charge_done: "şarjı dolu", chargecompleted: "şarjı dolu", sleep: "uykuda", fault: "arıza veriyor", dormant: "uykuda" };
const SUCTION_TR = { closed: "kapalı", gentle: "sessiz", quiet: "sessiz", normal: "normal", standard: "normal", strong: "güçlü", max: "maksimum", turbo: "maksimum" };
function vacIntent(n) {
  if (!/süpürge|robot|katya/.test(n)) return null;
  if (/şarj(a|ına)? (dön|git|gönder)|eve (dön|git|gönder)|istasyon(a|una) (dön|git)|üsse dön/.test(n)) return ["dock"];
  if (/durdur|duraklat|dur\b|bekle|kapat/.test(n)) return ["pause"];
  if (/nerede|bul\b|ses(ini)? (ver|çıkar)|öttür/.test(n)) return ["seek"];
  let m = n.match(/(sessiz|normal|güçlü|maksimum|en yüksek|en güçlü|tam güç|yüksek|düşük)/);
  if (m && /emiş|güç|mod|ayarla|yap|çek/.test(n)) return ["suction", { "en yüksek": "maksimum", "en güçlü": "maksimum", "tam güç": "maksimum", "yüksek": "güçlü", "düşük": "sessiz" }[m[1]] || m[1]];
  m = n.match(/(kenar|spiral|paspas|nokta)/); if (m && /mod|temizle|yap|başlat/.test(n)) return ["mode", m[1]];
  if (/şarj(ı)? kaç|pil(i)? kaç|batarya|ne durumda|durumu|ne yapıyor/.test(n)) return ["status"];
  if (/başlat|başla|çalıştır|süpür|temizle|temizliğe|çalış|(^|\s)aç(\s|$)/.test(n)) return ["start"];
  return null;
}
const TUYA_HOST = { eu: "https://openapi.tuyaeu.com", us: "https://openapi.tuyaus.com", cn: "https://openapi.tuyacn.com", in: "https://openapi.tuyain.com" };
let tuyaTok = null, vacFuncs = null;
const tuyaReady = () => N && S.tuya_key && S.tuya_secret && S.tuya_device;
async function tuya(method, path, bodyObj) {
  const key = S.tuya_key.trim(), secret = S.tuya_secret.trim(), base = TUYA_HOST[S.tuya_region] || TUYA_HOST.eu;
  const sign = (tok, body, p, m) => { const t = Date.now().toString(); const sts = `${m}\n${N.sha256(body)}\n\n${p}`; return { t, sign: N.hmacSha256(secret, key + (tok || "") + t + sts) }; };
  if (!tuyaTok || tuyaTok.exp < Date.now()) {
    const p = "/v1.0/token?grant_type=1", s = sign("", "", p, "GET");
    const r = await getJSON(base + p, { headers: { client_id: key, sign: s.sign, t: s.t, sign_method: "HMAC-SHA256" } });
    if (!r.data || !r.data.success) throw new Error(tuyaErr(r.data));
    tuyaTok = { v: r.data.result.access_token, exp: Date.now() + (r.data.result.expire_time - 60) * 1000 };
  }
  const body = bodyObj ? JSON.stringify(bodyObj) : "", s = sign(tuyaTok.v, body, path, method);
  const r = await getJSON(base + path, { method, body, headers: { client_id: key, access_token: tuyaTok.v, sign: s.sign, t: s.t, sign_method: "HMAC-SHA256", "Content-Type": "application/json" } });
  if (!r.data || !r.data.success) { if (r.data && /token/i.test(r.data.msg || "")) tuyaTok = null; throw new Error(tuyaErr(r.data)); }
  return r.data.result;
}
function tuyaErr(d) {
  const msg = d ? String(d.msg || d.code || "") : "yanıt yok", low = msg.toLowerCase();
  if (!d) return "Süpürgenin bulutuna ulaşamadım. İnterneti kontrol et.";
  if (/sign invalid|secret|1004/.test(low + d.code)) return "Süpürge bağlantısında Access ID ya da Secret hatalı.";
  if (/permission deny|1106/.test(low + d.code)) return "Bulut izin vermedi. Smart Life hesabının iot.tuya.com projesine bağlı olduğundan emin ol.";
  if (/expire|28841105/.test(low + d.code)) return "Tuya bulut deneme süresi dolmuş; iot.tuya.com'dan uzatman gerekiyor.";
  if (/device/.test(low) && /not exist|1007|2009/.test(low + d.code)) return "Bu cihaz kimliği hesabında bulunamadı.";
  return "Süpürge hatası: " + msg.slice(0, 120);
}
const dev = () => encodeURIComponent(S.tuya_device.trim());
async function vacFunctions() { if (!vacFuncs) { const r = await tuya("GET", `/v1.0/iot-03/devices/${dev()}/functions`); vacFuncs = {}; (r.functions || []).forEach(f => vacFuncs[f.code] = f); } return vacFuncs; }
async function vacEnum(code, ...prefer) { const f = (await vacFunctions())[code]; if (!f) return null; let rng = []; try { rng = JSON.parse(f.values || "{}").range || []; } catch (e) {} return prefer.find(p => rng.includes(p)) || rng[0] || null; }
const vacSend = cmds => tuya("POST", `/v1.0/iot-03/devices/${dev()}/commands`, { commands: cmds });
async function vacStatus() {
  const r = await tuya("GET", `/v1.0/iot-03/devices/${dev()}/status`); const st = {}; (r || []).forEach(x => st[x.code] = x.value);
  const bat = ["electricity_left", "battery_percentage", "residual_electricity", "battery"].map(k => st[k]).find(x => x != null);
  const raw = st.status || st.work_status || st.mode;
  const o = { battery: bat, status_tr: STATUS_TR[raw] || raw || "bilinmiyor", suction: st.suction };
  renderVac(o); return o;
}
async function vacuumDo(action, arg, raw) {
  if (!tuyaReady()) {
    if (pc.ok) return pcSend(raw);
    return "Süpürge için önce telefonu bilgisayardaki NOVA'ya bağla.";
  }
  const f = await vacFunctions();
  if (action === "status") { const s = await vacStatus(); return `Süpürge ${s.status_tr}` + (s.battery != null ? `, şarjı yüzde ${s.battery}.` : "."); }
  if (action === "start") {
    if (f.power_go) await vacSend([{ code: "power_go", value: true }]);
    else { const m = await vacEnum("mode", "smart", "auto", "random"); if (m) await vacSend([{ code: "mode", value: m }]); else if (f.switch_go) await vacSend([{ code: "switch_go", value: true }]); else throw new Error("Süpürge başlat komutunu desteklemiyor."); }
    setTimeout(() => vacStatus().catch(() => {}), 3000); return "Süpürge temizliğe başladı.";
  }
  if (action === "pause") {
    if (f.pause) await vacSend([{ code: "pause", value: true }]); else if (f.power_go) await vacSend([{ code: "power_go", value: false }]); else if (f.switch_go) await vacSend([{ code: "switch_go", value: false }]); else throw new Error("Süpürge durdurma komutunu desteklemiyor.");
    return "Süpürgeyi durdurdum.";
  }
  if (action === "dock") {
    if (f.switch_charge) await vacSend([{ code: "switch_charge", value: true }]);
    else { const m = await vacEnum("mode", "chargego", "charge", "goto_charge"); if (m && /charge/.test(m)) await vacSend([{ code: "mode", value: m }]); else throw new Error("Süpürge şarja dönme komutunu desteklemiyor."); }
    return "Süpürge şarj istasyonuna dönüyor.";
  }
  if (action === "seek") { if (!f.seek) throw new Error("Süpürgede beni bul sesi yok."); await vacSend([{ code: "seek", value: true }]); return "Süpürge ses çıkarıyor."; }
  if (action === "suction") {
    const want = { sessiz: ["gentle", "quiet", "closed"], normal: ["normal", "standard"], "güçlü": ["strong"], maksimum: ["max", "turbo", "strong"] }[arg] || ["normal"];
    const v = await vacEnum("suction", ...want); if (!v) throw new Error("Süpürgenin emiş gücü ayarlanamıyor.");
    await vacSend([{ code: "suction", value: v }]); return `Emiş gücü ${SUCTION_TR[v] || v}.`;
  }
  if (action === "mode") {
    const v = await vacEnum("mode", ...({ kenar: ["wall_follow", "edge"], spiral: ["spiral", "part"], paspas: ["mop"], nokta: ["part", "spot", "pose"] }[arg] || []));
    if (!v) throw new Error(`Süpürge ${arg} modunu desteklemiyor.`); await vacSend([{ code: "mode", value: v }]); return `${arg[0].toLocaleUpperCase("tr-TR") + arg.slice(1)} modu başladı.`;
  }
}
function renderVac() {}

/* ================= bilgisayar (masaüstü NOVA) ================= */
const pc = { ok: false, since: 0, timer: null };
function pcParse(text) {
  try { const u = new URL(text.trim()); const t = (u.hash.match(/t=([^&]+)/) || [])[1] || u.searchParams.get("t"); if (!t) return null; return { base: `${u.protocol}//${u.host}`, token: decodeURIComponent(t) }; }
  catch (e) { return null; }
}
async function pcConnect(info) {
  save({ pc_base: info.base, pc_token: info.token });
  const ok = await pcPing();
  toast(ok ? "Bilgisayara bağlandı ✓" : "Bilgisayara ulaşılamadı. Aynı Wi-Fi'da olduğunuzdan emin ol.", 4000);
  if (ok) N && N.vibrate(60);
}
async function pcPing() {
  if (!S.pc_base) { pcUI(false); return false; }
  const r = await getJSON(`${S.pc_base}/phone/api/feed?since=${pc.since}`, { headers: { "X-Nova-Token": S.pc_token } });
  const ok = r.status === 200 && r.data;
  pcUI(ok, ok && r.data.chip);
  if (ok) pcFeed(r.data.items || []);
  else if (r.status === 403) { toast("Bilgisayardaki anahtar değişmiş. QR kodu yeniden okut.", 4000); }
  return ok;
}
function pcUI(ok, name) {
  pc.ok = !!ok;
  $("#pcPill").classList.toggle("on", pc.ok);
  $("#pcStatus").classList.toggle("on", pc.ok);
  $("#pcStatus").innerHTML = pc.ok ? `<b>Bilgisayara bağlı ✓</b><span>${esc(name || "NOVA")} · ${esc(S.pc_base.replace(/^https?:\/\//, ""))}</span>` :
    S.pc_base ? `<b>Bilgisayara ulaşılamıyor</b><span>Bilgisayar açık mı, NOVA çalışıyor mu, aynı Wi-Fi'da mısınız?</span>` :
      `<b>Bilgisayar bağlı değil</b><span>Bilgisayardaki NOVA'da <b>Telefon</b> menüsünü aç ve QR kodu okut.</span>`;
  $("#pcTools").hidden = !S.pc_base;
}
function pcFeed(items) {
  const ul = $("#pcFeed");
  for (const it of items) {
    pc.since = Math.max(pc.since, it.id);
    const li = document.createElement("li"); li.className = it.who === "user" ? "me" : ""; li.textContent = it.text; ul.prepend(li);
    if (pc.wait && it.who === "nova") { const f = pc.wait; pc.wait = null; f(it.text); }
  }
  while (ul.children.length > 40) ul.lastChild.remove();
}
async function pcSend(text) {
  if (!S.pc_base) return "Önce bilgisayarı bağla: PC sekmesinden QR kodu okut.";
  await pcPing();                                         // eski yanıtları atla
  const r = await http(`${S.pc_base}/phone/api/send`, { method: "POST", headers: { "Content-Type": "application/json", "X-Nova-Token": S.pc_token }, body: JSON.stringify({ text }) });
  if (r.status !== 200) { pcUI(false); return "Bilgisayardaki NOVA'ya ulaşamadım."; }
  const reply = await new Promise(res => { pc.wait = res; const poll = async (k) => { if (!pc.wait) return; if (k > 14) { pc.wait = null; return res(""); } await pcPing(); setTimeout(() => poll(k + 1), 1000); }; setTimeout(() => poll(0), 700); });
  if (reply) { toast("🖥 " + reply, 5000); caption(reply); }
  return reply ? "" : "Bilgisayara ilettim.";                 // bilgisayar zaten sesli söylüyor
}
$("#pcPill").onclick = () => go("pc");
$("#pcForm").onsubmit = async e => { e.preventDefault(); const v = $("#pcInput").value.trim(); if (!v) return; $("#pcInput").value = ""; const r = await pcSend(v); if (r) toast(r); };
$$("[data-pc]").forEach(b => b.onclick = () => pcSend(b.dataset.pc));
$("#pcPaste").onclick = () => { const t = (N ? N.paste() : "") || prompt("Bilgisayardaki Telefon menüsündeki bağlantıyı yapıştır:") || ""; const i = pcParse(t); if (i) pcConnect(i); else toast("Geçerli bir NOVA bağlantısı bulunamadı."); };
$("#pcForget").onclick = () => { save({ pc_base: "", pc_token: "" }); pcUI(false); $("#pcFeed").innerHTML = ""; };
$("#pcClipOut").onclick = async () => { const t = N ? N.paste() : ""; if (!t) return toast("Telefon panosu boş."); const r = await http(`${S.pc_base}/phone/api/clip`, { method: "POST", headers: { "Content-Type": "application/json", "X-Nova-Token": S.pc_token }, body: JSON.stringify({ text: t }) }); toast(r.status === 200 ? "Bilgisayarın panosuna kopyalandı ✓" : "Gönderilemedi"); };
$("#pcClipIn").onclick = async () => { const r = await getJSON(`${S.pc_base}/phone/api/clip`, { headers: { "X-Nova-Token": S.pc_token } }); const t = r.data && r.data.text; if (t) { N && N.copy(t); toast("Telefona kopyalandı ✓"); } else toast("Bilgisayar panosu boş"); };
setInterval(() => { if (S.pc_base && (view === "pc" || !pc.ok && document.visibilityState === "visible")) pcPing(); }, view === "pc" ? 2500 : 15000);
setInterval(() => { if (S.pc_base && view === "pc") pcPing(); }, 2500);

/* QR okuma */
let scanning = false, scanStream = null;
$("#scanBtn").onclick = () => scanning ? stopScan() : startScan();
async function startScan() {
  try { scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }); }
  catch (e) { toast("Kamera açılamadı. Bağlantıyı yapıştırmayı dene."); return; }
  scanning = true; $("#scanBox").hidden = false; $("#scanBtn").textContent = "✕ Taramayı kapat";
  const v = $("#scanVideo"), c = $("#scanCanvas"), g = c.getContext("2d", { willReadFrequently: true });
  v.srcObject = scanStream; await v.play();
  const loop = () => {
    if (!scanning) return;
    if (v.videoWidth) {
      const w = 480, h = Math.round(v.videoHeight * w / v.videoWidth); c.width = w; c.height = h; g.drawImage(v, 0, 0, w, h);
      const code = window.jsQR && jsQR(g.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" });
      if (code && code.data) { const i = pcParse(code.data); if (i) { stopScan(); pcConnect(i); return; } }
    }
    requestAnimationFrame(loop);
  };
  loop();
}
function stopScan() { scanning = false; scanStream && scanStream.getTracks().forEach(t => t.stop()); scanStream = null; $("#scanBox").hidden = true; $("#scanBtn").textContent = "📷 QR kodu okut"; }

/* ================= gezinme ================= */
function go(v) {
  if (v === "more") { $("#moreSheet").hidden = false; return; }
  $("#moreSheet").hidden = true;
  if (scanning && v !== "pc") stopScan();
  view = v; document.body.dataset.view = v;
  if (v === "home") keepListening(400);
  $$("#nav button").forEach(b => b.classList.toggle("on", b.dataset.go === v || (b.dataset.go === "more" && ["chips", "tv", "settings", "about", "camera", "model", "studio", "holo"].includes(v))));
  $("#panels").scrollTop = 0;
  if (v === "news") loadNews(newsCat).then(i => renderNews(i, $("#newsList")));
  if (v === "pc") pcPing();
  if (v === "settings") fillSettings();
  if (v !== "camera" && camStream) camStop();
  if (v === "model") setTimeout(() => v3d && v3d.resize(), 200);
  if (v === "studio") stInit();
  if (v === "holo") holoOpen();
  if (v !== "holo") holoFull(false);
}
document.addEventListener("click", e => { const b = e.target.closest("[data-go]"); if (b) go(b.dataset.go); const u = e.target.closest("[data-url]"); if (u) openUrl(u.dataset.url); });
$("#moreSheet").onclick = e => { if (e.target.id === "moreSheet") $("#moreSheet").hidden = true; };
$("#brandBtn").onclick = () => go("chips");
$("#m3dForm").onsubmit = e => { e.preventDefault(); m3dSubmit(false); };
$$("#holoMode button").forEach(b => b.onclick = () => { if (!window.holo) return; window.holo.setMode(b.dataset.mode); holoSeg("holoMode", "mode", window.holo.mode); });
$$("#holoContent button").forEach(b => b.onclick = () => { if (!window.holo) return; if (!window.holo.setContent(b.dataset.c, m3dSpec)) return toast("Önce 3D Model ekranından bir model oluştur."); holoSeg("holoContent", "c", window.holo.content); holoInfo(); });
$("#holoFull").onclick = () => holoFull(true);
$("#holo").addEventListener("click", () => { if (document.body.classList.contains("holo-full")) holoFull(false); });
$("#holoMirror").onclick = () => window.holo && $("#holoMirror").classList.toggle("on", window.holo.setMirror(!window.holo.mirror));
$("#holoColor").oninput = e => window.holo && window.holo.setColor(e.target.value);
if (S.holo_ui) document.body.classList.add("holo-ui");
$("#stForm").onsubmit = async e => { e.preventDefault(); const q = e.target.q.value.trim(); if (!q) return toast("Ne paylaşacaksın?"); e.target.q.value = ""; e.target.q.blur(); speak(await stMake(q, st.fmt, false)); };
$("#stEdit").onclick = async () => { const q = $("#stForm").q.value.trim(); if (!q) return toast("Yukarıya ne değişsin yaz: ör. daha koyu renkler"); if (!st.design) return toast("Önce bir tasarım oluştur."); $("#stForm").q.value = ""; speak(await stMake(q, null, true)); };
$("#stPlanBtn").onclick = async () => { const q = $("#stForm").q.value.trim(); $("#stForm").q.value = ""; speak(await stPlanMake(q)); };
$$("#stFmt button").forEach(b => b.onclick = () => { st.fmt = b.dataset.f; $$("#stFmt button").forEach(x => x.classList.toggle("on", x === b)); stInit(); stDraw(); });
$("#stInfo").addEventListener("input", () => { if (st.design) { st.design.info = $("#stInfo").value.split("\n").map(x => x.trim()).filter(Boolean).slice(0, 6); stDraw(); } });
$("#stSaveAll").onclick = stSaveAll;
$("#stVideoBtn").onclick = async () => { const q = $("#stForm").q.value.trim(); $("#stForm").q.value = ""; speak(await stVideoMake(q)); };
$("#stReplyBtn").onclick = async () => { const q = $("#stComment").value.trim(); if (!q) return toast("Önce gelen yorumu yapıştır."); speak(await stReplyMake(q)); };
$("#stVidCopy").onclick = () => { if (!st.video) return; const t = NovaStudio.videoText(st.video); if (N) N.copy(t); else navigator.clipboard && navigator.clipboard.writeText(t); toast("✓ Kopyalandı"); };
$("#stVidSrt").onclick = () => { if (!st.video) return; const b64 = btoa(unescape(encodeURIComponent("\ufeff" + NovaStudio.srt(st.video)))); const w = N && N.saveFile ? N.saveFile(st.video.title.replace(/[^\p{L}\p{N} _-]/gu, "").slice(0, 30) + "_" + Date.now().toString(36) + ".srt", b64, "application/x-subrip") : ""; toast(w ? "✓ Altyazı kaydedildi: " + w : "Kaydedilemedi", 4000); };
const stBind = (id, fn) => $(id).addEventListener("input", () => { if (st.design) { fn($(id).value); stDraw(); } });
stBind("#stHead", v => st.design.headline = v); stBind("#stSub", v => st.design.sub = v);
stBind("#stCta", v => st.design.cta = v); stBind("#stBadge", v => st.design.badge = v);
stBind("#stEmoji", v => st.design.emoji = v); stBind("#stHandle", v => { st.design.handle = v.replace(/^@/, ""); save({ brand_handle: st.design.handle }); });
stBind("#stBg", v => { st.design.palette.bg = v; st.design.palette.text = undefined; }); stBind("#stBg2", v => st.design.palette.bg2 = v); stBind("#stAcc", v => st.design.palette.accent = v);
$("#stPhoto").onchange = e => { const f = e.target.files[0]; if (!f) return; const img = new Image(); img.onload = () => { st.photo = img; stDraw(); }; img.src = URL.createObjectURL(f); };
$("#stNoPhoto").onclick = () => { st.photo = null; $("#stPhoto").value = ""; stDraw(); };
$("#stCopy").onclick = () => { const t = $("#stCaption").value; if (N) N.copy(t); else navigator.clipboard && navigator.clipboard.writeText(t); toast("✓ Metin kopyalandı"); };
$("#stShare").onclick = () => { const t = $("#stCaption").value; if (N) N.share(t, ""); else navigator.share && navigator.share({ text: t }); };
$("#stSave").onclick = stSave;
$("#m3dEdit").onclick = () => m3dSubmit(true);
$("#m3dRotate").onclick = () => v3d && $("#m3dRotate").classList.toggle("on", v3d.setAutoRotate(!v3d.autoRotate));
$("#m3dGlb").onclick = () => m3dSave("glb"); $("#m3dObj").onclick = () => m3dSave("obj"); $("#m3dStl").onclick = () => m3dSave("stl");
$("#camAsk").onclick = async () => speak(await camAsk(CAM_Q.see));
$("#camRead").onclick = async () => speak(await camAsk(CAM_Q.read));
$("#camTr").onclick = async () => speak(await camAsk(CAM_Q.translate));
$("#camShot").onclick = () => camPhoto();
$("#camFlip").onclick = () => { camFacing = camFacing === "environment" ? "user" : "environment"; camStop(); camOpen(); };
$("#bulletinBtn") && ($("#bulletinBtn").onclick = () => handle("günün bülteni", false));

/* ================= ayarlar ================= */
function fillSettings() {
  const f = $("#setForm");
  for (const k of ["gemini_model", "user_name", "city", "openai_model", "custom_url", "custom_model"]) f[k].value = S[k] || "";
  f.provider.value = S.provider || "gemini";
  for (const k of ["openai_key", "custom_key"]) { f[k].value = ""; f[k].placeholder = S[k] ? "•••• kayıtlı (değiştirmek için yaz)" : (k === "openai_key" ? "sk-… (isteğe bağlı)" : "boş bırakılabilir"); }
  f.gemini_key.value = ""; f.gemini_key.placeholder = S.gemini_key ? "•••• kayıtlı (değiştirmek için yaz)" : "aistudio.google.com/apikey";
  for (const k of ["handsfree", "show_caption", "keep_awake", "pc_first"]) f[k].checked = !!S[k];
}
$("#setForm").onsubmit = e => {
  e.preventDefault(); const f = e.target;
  const p = { gemini_model: f.gemini_model.value.trim() || DEF.gemini_model, user_name: f.user_name.value.trim(), city: f.city.value.trim() || "İstanbul" };
  if (f.gemini_key.value.trim()) p.gemini_key = f.gemini_key.value.trim();
  p.provider = f.provider.value; p.openai_model = f.openai_model.value.trim() || "gpt-4o-mini";
  p.custom_url = f.custom_url.value.trim(); p.custom_model = f.custom_model.value.trim();
  for (const k of ["openai_key", "custom_key"]) if (f[k].value.trim()) p[k] = f[k].value.trim();
  for (const k of ["handsfree", "show_caption", "keep_awake", "pc_first"]) p[k] = f[k].checked;
  save(p); N && N.keepAwake(!!S.keep_awake); if (!S.show_caption) caption("");
  toast("Kaydedildi ✓"); fillSettings(); refreshToday(); updateIdleText();
};

/* ================= güncelleme ================= */
let updInfo = null;
const vnum = v => (v || "0").replace(/^v/, "").split(".").map(x => +x || 0).reduce((a, x, i) => a + x * [1e6, 1e3, 1][i], 0);
async function checkUpdate(manual) {
  const cur = N ? N.version() : "0";
  const r = await getJSON(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: "application/vnd.github+json" } });
  const d = r.data; if (!d || !d.tag_name) { if (manual) toast("Güncelleme bilgisine ulaşılamadı."); return null; }
  const apk = (d.assets || []).find(a => /\.apk$/i.test(a.name));
  if (apk && vnum(d.tag_name) > vnum(cur)) {
    updInfo = { v: d.tag_name.replace(/^v/, ""), url: apk.browser_download_url };
    $("#updBanner").hidden = false; $("#updBanner span").textContent = `Yeni NOVA sürümü: ${updInfo.v}`;
    if (manual) openUrl(updInfo.url);
    return updInfo;
  }
  if (manual) toast("NOVA güncel ✓");
  return null;
}
$("#updBtn").onclick = () => checkUpdate(true);
$("#updGo").onclick = () => { updInfo && openUrl(updInfo.url); $("#updBanner").hidden = true; toast("İndirilince dosyaya dokunup yükle.", 4000); };
$("#updX").onclick = () => $("#updBanner").hidden = true;

/* ================= bugün (tablet) ================= */
async function refreshToday() {
  const h = new Date().getHours();
  $("#hello").textContent = (h < 6 ? "İyi geceler" : h < 12 ? "Günaydın" : h < 18 ? "İyi günler" : "İyi akşamlar") + (S.user_name ? ", " + S.user_name : "");
  weather(S.city || "İstanbul").then(w => { if (!w) return; $("#wxNow").textContent = `${ICON(w.current.weather_code)} ${Math.round(w.current.temperature_2m)}°`; $("#wxSub").textContent = `${w.name} · ${WMO[w.current.weather_code] || ""}`; }).catch(() => {});
  rates().then(r => { if (r.USD) { $("#fxNow").textContent = `$ ${fmtTL(r.USD)}`; $("#fxSub").textContent = `€ ${fmtTL(r.EUR)} · altın ${fmtTL(r.ALTIN)}`; } }).catch(() => {});
  loadNews("gundem").catch(() => {});
}

/* ================= arka plan ve çekirdek animasyonu ================= */
const sky = $("#sky"), sg = sky.getContext("2d"); let stars = [];
function resizeSky() {
  const d = Math.min(devicePixelRatio || 1, 2); sky.width = innerWidth * d; sky.height = innerHeight * d; sg.setTransform(d, 0, 0, d, 0, 0);
  stars = Array.from({ length: Math.round(innerWidth * innerHeight / 9000) }, () => ({ x: Math.random() * innerWidth, y: Math.random() * innerHeight, r: Math.random() * 1.2 + .2, a: Math.random() * .6 + .2, v: Math.random() * .15 + .03, p: Math.random() * 6 }));
}
addEventListener("resize", resizeSky); resizeSky();
const core = $("#core"), g = core.getContext("2d");
const RAYS = 120, seeds = Array.from({ length: RAYS }, () => Math.random());
let t0 = performance.now(), smooth = 0, accCache = "#5fe3ff", frameN = 0;
function hexA(hex, a) { const m = hex.match(/^#?([0-9a-f]{6})$/i); if (!m) return hex; const n = parseInt(m[1], 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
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
function frame(now) {
  const t = (now - t0) / 1000; frameN++;
  sg.clearRect(0, 0, innerWidth, innerHeight);
  for (const s of stars) { s.y -= s.v; if (s.y < 0) { s.y = innerHeight; s.x = Math.random() * innerWidth; } sg.globalAlpha = s.a * (.6 + .4 * Math.sin(t * 1.3 + s.p)); sg.fillStyle = "#cfd8ff"; sg.beginPath(); sg.arc(s.x, s.y, s.r, 0, 6.283); sg.fill(); }
  sg.globalAlpha = 1;
  const dpr = Math.min(devicePixelRatio || 1, 2.5), size = core.clientWidth;
  if (size) {
    if (core.width !== Math.round(size * dpr)) core.width = core.height = Math.round(size * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, size, size);
    let target = 0;
    if (state === "speaking") target = .35 + .25 * Math.abs(Math.sin(t * 7.3)) + .15 * Math.abs(Math.sin(t * 13.1));
    else if (state === "listening" || state === "hearing") target = micLevel;
    else if (state === "thinking") target = .25 + .15 * Math.sin(t * 6);
    smooth += (target - smooth) * .22;
    drawChipCore(g, size / 2, size * .2, t, smooth, state === "idle" ? "listening" : state, accCache, 1, S.chip, now);
  }
  if (view === "chips" && frameN % 2 === 0) for (const cv of $$("#chipGrid canvas")) {
    const w = cv.clientWidth; if (!w) continue;
    if (cv.width !== Math.round(w * dpr)) cv.width = cv.height = Math.round(w * dpr);
    const pg = cv.getContext("2d"); pg.setTransform(dpr, 0, 0, dpr, 0, 0); pg.clearRect(0, 0, w, w);
    const id = cv.dataset.chip; DRAW[id](pg, w / 2, w * .2, t, .35 + .25 * Math.sin(t * 2.3 + id.length), "speaking", CHIPS[id].color, 1, true);
  }
  micLevel *= .9;
  requestAnimationFrame(frame);
}

/* ================= başlangıç ================= */
buildChips(); buildTV(); applyChip(S.chip); renderTimers(); renderNotes(); fillSettings();
/* otomatik çip: saat dilimi ya da gün değişince */
let chipAutoSlot = "";
function chipAutoTick() {
  const mode = S.chip_auto; if (!mode) return;
  const d = new Date(), day = `${d.getFullYear()}${d.getMonth()}${d.getDate()}`;
  let id;
  if (mode === "saat") { const sch = [[6, "nova"], [10, "orion"], [13, "atlas"], [17, "lyra"], [20, "pixel"], [23, "nebula"]]; id = sch[sch.length - 1][1]; for (const [h, c] of sch) if (d.getHours() >= h) id = c; }
  else { const ord = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(1970, 0, 1)) / 864e5) + 719163; id = CHIP_ORDER[(ord * 7 + 3) % CHIP_ORDER.length]; }
  const slot = day + id;
  if (slot === chipAutoSlot) return;
  chipAutoSlot = slot;
  if (id !== S.chip && state !== "speaking") { applyChip(id); toast("Otomatik çip: " + CHIPS[id].name); }
}
chipAutoTick(); setInterval(chipAutoTick, 30000);
$("#verText").textContent = $("#aboutVer").textContent = "NOVA " + (N ? N.version() : "web") + " · Android · Samet Şahin";
if (N && innerWidth >= 880) document.body.classList.add("tablet");
N && N.keepAwake(!!S.keep_awake);
requestAnimationFrame(frame);
refreshToday(); pcPing();
setTimeout(() => checkUpdate(false).catch(() => {}), 4000);
if (!S.gemini_key) setTimeout(() => toast("Sohbet için Ayarlar'a Gemini API anahtarını gir.", 5000), 1500);
updateIdleText();
setTimeout(() => keepListening(0), 1200);
N && N.ready();
