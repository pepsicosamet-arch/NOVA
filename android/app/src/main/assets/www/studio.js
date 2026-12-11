/* NOVA Sosyal Medya Stüdyosu — Samet Şahin
   Yapay zekânın hazırladığı tasarım tarifini (başlık, alt metin, renkler, şablon) canvas'a çizer.
   Masaüstü ve Android aynı dosyayı kullanır. Dış kütüphane gerekmez. */
(function () {
  "use strict";

  const FORMATS = {
    post:  { w: 1080, h: 1080, name: "Instagram gönderisi (1:1)" },
    tall:  { w: 1080, h: 1350, name: "Instagram dikey (4:5)" },
    story: { w: 1080, h: 1920, name: "Hikâye / Reels kapağı (9:16)" },
    thumb: { w: 1280, h: 720,  name: "YouTube kapağı (16:9)" },
  };
  const TEMPLATES = {
    gradient: "Renk geçişli",
    bold: "Güçlü başlık",
    minimal: "Sade",
    split: "İkiye bölünmüş",
    quote: "Alıntı / söz",
    sale: "Kampanya / indirim",
  };
  const FONT = '"Inter", "Segoe UI", Roboto, "Helvetica Neue", Arial, "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  const SERIF = 'Georgia, "Times New Roman", "Noto Serif", serif';

  const hex = (c, d) => (/^#[0-9a-f]{6}$/i.test(c || "") ? c : d);
  function rgba(c, a) { const n = parseInt(c.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
  function lum(c) { const n = parseInt(c.slice(1), 16); const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(n >> 16) + .7152 * f((n >> 8) & 255) + .0722 * f(n & 255); }
  const readable = (bg) => (lum(bg) > .45 ? "#111318" : "#ffffff");

  /* Metni verilen kutuya sığacak en büyük yazı boyutuyla satırlara böl */
  function fit(ctx, text, maxW, maxH, big, small, weight, family, lh = 1.12) {
    text = String(text || "").trim();
    if (!text) return { lines: [], size: small, height: 0 };
    for (let size = big; size >= small; size -= 2) {
      ctx.font = `${weight} ${size}px ${family}`;
      const words = text.split(/\s+/), lines = [];
      let cur = "";
      for (const w of words) {
        const t = cur ? cur + " " + w : w;
        if (ctx.measureText(t).width <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; }
      }
      if (cur) lines.push(cur);
      const tooWide = lines.some(l => ctx.measureText(l).width > maxW);
      const height = lines.length * size * lh;
      if (height <= maxH && !tooWide) return { lines, size, height };
    }
    ctx.font = `${weight} ${small}px ${family}`;
    const lines = [], words = text.split(/\s+/); let cur = "";
    for (const w of words) { const t = cur ? cur + " " + w : w; if (ctx.measureText(t).width <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; } }
    if (cur) lines.push(cur);
    const max = Math.max(1, Math.floor(maxH / (small * lh)));
    if (lines.length > max) { lines.length = max; lines[max - 1] = lines[max - 1].replace(/\s*\S*$/, "") + "…"; }
    return { lines, size: small, height: lines.length * small * lh };
  }
  function drawLines(ctx, f, x, y, align, color, weight, family, lh = 1.12, shadow) {
    ctx.font = `${weight} ${f.size}px ${family}`;
    ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = "top";
    if (shadow) { ctx.shadowColor = shadow; ctx.shadowBlur = f.size * .35; ctx.shadowOffsetY = f.size * .06; }
    f.lines.forEach((l, i) => ctx.fillText(l, x, y + i * f.size * lh));
    ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    return y + f.height;
  }
  function pill(ctx, text, x, y, size, bg, fg, align = "left") {
    if (!text) return 0;
    ctx.font = `800 ${size}px ${FONT}`;
    const w = ctx.measureText(text).width + size * 1.6, h = size * 1.9;
    const x0 = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
    ctx.fillStyle = bg; round(ctx, x0, y, w, h, h / 2); ctx.fill();
    ctx.fillStyle = fg; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(text, x0 + w / 2, y + h / 2 + size * .04);
    return h;
  }
  function round(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function cover(ctx, img, x, y, w, h) {
    const r = Math.max(w / img.width, h / img.height), iw = img.width * r, ih = img.height * r;
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih); ctx.restore();
  }
  // Basit, tekrarlanabilir rastgelelik: aynı tasarım hep aynı süslemelerle çizilsin
  function rng(seed) { let s = 0; for (const ch of String(seed)) s = (s * 31 + ch.charCodeAt(0)) | 0; return () => { s = (s * 1664525 + 1013904223) | 0; return ((s >>> 0) % 10000) / 10000; }; }

  function render(canvas, design, fmt = "post", photo = null) {
    const F = FORMATS[fmt] || FORMATS.post, W = F.w, H = F.h;
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d");
    const d = design || {}, P = d.palette || {};
    const tpl = TEMPLATES[d.template] ? d.template : "gradient";
    const bg = hex(P.bg, "#101a3a"), bg2 = hex(P.bg2, "#3a1d6e"), acc = hex(P.accent, "#5fe3ff");
    let txt = hex(P.text, readable(bg));
    const S = Math.min(W, H) / 1080, pad = Math.round(80 * S * (fmt === "thumb" ? .9 : 1));
    const R = rng((d.headline || "") + tpl);
    const handle = d.handle ? "@" + String(d.handle).replace(/^@/, "") : "";
    const head = d.emoji ? `${d.headline || ""} ${d.emoji}`.trim() : (d.headline || "");
    const wide = W > H;

    // ---------- arka plan ----------
    const grad = (a, b) => { const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, a); g.addColorStop(1, b); return g; };
    if (tpl === "minimal") { ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H); }
    else if (tpl === "split" && !wide) {
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    } else { ctx.fillStyle = grad(bg, bg2); ctx.fillRect(0, 0, W, H); }

    if (photo && tpl !== "split") {
      cover(ctx, photo, 0, 0, W, H);
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, "rgba(0,0,0,.25)"); g.addColorStop(.45, "rgba(0,0,0,.35)"); g.addColorStop(1, "rgba(0,0,0,.82)");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      txt = "#ffffff";
    } else if (tpl === "gradient" || tpl === "sale" || tpl === "bold") {
      // dekor: yumuşak ışık lekeleri ve halkalar
      for (let i = 0; i < 4; i++) {
        const x = R() * W, y = R() * H, r = (180 + R() * 380) * S;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, rgba(acc, .35)); g.addColorStop(1, rgba(acc, 0));
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      }
      ctx.strokeStyle = rgba(acc, .22); ctx.lineWidth = 3 * S;
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(W * (.75 + R() * .3), H * (R() * .35), (120 + i * 90) * S, 0, Math.PI * 2); ctx.stroke(); }
    }

    // ---------- şablonlar ----------
    const maxW = W - pad * 2;
    if (tpl === "split") {
      const top = wide ? 0 : Math.round(H * (fmt === "story" ? .5 : fmt === "tall" ? .44 : .38)), leftW = wide ? Math.round(W * .5) : W;
      if (photo) cover(ctx, photo, 0, 0, leftW, wide ? H : top);
      else {
        ctx.fillStyle = grad(acc, bg2); ctx.fillRect(0, 0, leftW, wide ? H : top);
        ctx.fillStyle = rgba("#ffffff", .9); ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.font = `${Math.round(260 * S)}px ${FONT}`; ctx.fillText(d.emoji || "✦", leftW / 2, (wide ? H : top) / 2);
      }
      const x = wide ? leftW + pad : pad, w = wide ? W - leftW - pad * 2 : maxW;
      let y = wide ? pad * 1.3 : top + pad * .8;
      const tc = readable(bg);
      y += pill(ctx, d.badge, x, y, 30 * S, acc, readable(acc)) + (d.badge ? 26 * S : 0);
      const room = H - y - pad * 1.2 - (d.cta ? 90 * S : 0);
      const fh = fit(ctx, d.headline, w, wide ? H * .45 : room * .5, 110 * S, 40 * S, 850, FONT, 1.05);
      y = drawLines(ctx, fh, x, y, "left", tc, 850, FONT, 1.05) + 24 * S;
      const fs = fit(ctx, d.sub, w, wide ? H * .25 : Math.max(30 * S, room - fh.height - 24 * S), 44 * S, 24 * S, 500, FONT, 1.3);
      y = drawLines(ctx, fs, x, y, "left", rgba(tc === "#ffffff" ? "#ffffff" : "#111318", .78), 500, FONT, 1.3) + 30 * S;
      pill(ctx, d.cta, x, y, 32 * S, acc, readable(acc));
      if (handle) { ctx.font = `600 ${26 * S}px ${FONT}`; ctx.fillStyle = rgba(tc === "#ffffff" ? "#ffffff" : "#111318", .6); ctx.textAlign = "right"; ctx.textBaseline = "bottom"; ctx.fillText(handle, W - pad, H - pad * .6); }
      return canvas;
    }

    if (tpl === "quote") {
      ctx.fillStyle = rgba(acc, photo ? .9 : .8); ctx.font = `900 ${Math.round(320 * S)}px ${SERIF}`;
      ctx.textAlign = "left"; ctx.textBaseline = "top"; ctx.fillText("“", pad - 10 * S, pad * (wide ? .2 : .6));
      const fh = fit(ctx, d.headline, maxW, H * (wide ? .5 : .45), 96 * S, 40 * S, "italic 700", SERIF, 1.2);
      let y = (H - fh.height) / 2 - 20 * S;
      y = drawLines(ctx, fh, pad, y, "left", txt, "italic 700", SERIF, 1.2, photo ? "rgba(0,0,0,.4)" : null) + 40 * S;
      ctx.fillStyle = acc; ctx.fillRect(pad, y, 90 * S, 8 * S); y += 34 * S;
      const fs = fit(ctx, d.sub || handle, maxW, H * .1, 40 * S, 26 * S, 600, FONT, 1.25);
      drawLines(ctx, fs, pad, y, "left", rgba(txt === "#ffffff" ? "#ffffff" : "#111318", .8), 600, FONT, 1.25);
      if (handle && d.sub) { ctx.font = `600 ${26 * S}px ${FONT}`; ctx.fillStyle = rgba(txt === "#ffffff" ? "#ffffff" : "#111318", .55); ctx.textAlign = "right"; ctx.textBaseline = "bottom"; ctx.fillText(handle, W - pad, H - pad * .6); }
      return canvas;
    }

    if (tpl === "minimal") {
      const ink = readable(bg);
      ctx.strokeStyle = rgba(ink === "#ffffff" ? "#ffffff" : "#111318", .25); ctx.lineWidth = 3 * S;
      ctx.strokeRect(pad * .55, pad * .55, W - pad * 1.1, H - pad * 1.1);
      if (photo) { const ph = H * (wide ? .0 : .38); if (ph) cover(ctx, photo, pad * .55, pad * .55, W - pad * 1.1, ph); }
      const fh = fit(ctx, head, maxW * .9, H * .34, 104 * S, 40 * S, 300, SERIF, 1.1);
      const fs = fit(ctx, d.sub, maxW * .8, H * .14, 40 * S, 24 * S, 400, FONT, 1.35);
      const block = fh.height + 40 * S + fs.height + (d.cta ? 110 * S : 0);
      let y = photo && !wide ? H * .38 + pad * 1.1 : (H - block) / 2;
      if (d.badge) { ctx.font = `700 ${24 * S}px ${FONT}`; ctx.fillStyle = acc; ctx.textAlign = "center"; ctx.textBaseline = "bottom"; ctx.fillText(d.badge.toLocaleUpperCase("tr-TR").split("").join(" "), W / 2, y - 26 * S); }
      y = drawLines(ctx, fh, W / 2, y, "center", ink, 300, SERIF, 1.1) + 40 * S;
      y = drawLines(ctx, fs, W / 2, y, "center", rgba(ink === "#ffffff" ? "#ffffff" : "#111318", .7), 400, FONT, 1.35) + 46 * S;
      if (d.cta) { ctx.font = `700 ${28 * S}px ${FONT}`; ctx.fillStyle = acc; ctx.textAlign = "center"; ctx.textBaseline = "top"; ctx.fillText(d.cta + "  →", W / 2, y); }
      if (handle) { ctx.font = `500 ${24 * S}px ${FONT}`; ctx.fillStyle = rgba(ink === "#ffffff" ? "#ffffff" : "#111318", .5); ctx.textAlign = "center"; ctx.textBaseline = "bottom"; ctx.fillText(handle, W / 2, H - pad * .85); }
      return canvas;
    }

    if (tpl === "sale") {
      // büyük indirim rozeti + başlık
      const sq = !wide && H / W < 1.4;
      const cx = wide ? W * .78 : W / 2, cy = wide ? H / 2 : H * (sq ? .24 : .3), r = (wide ? 230 : sq ? 190 : 250) * S;
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(-.12);
      ctx.fillStyle = acc; ctx.beginPath();
      for (let i = 0; i < 48; i++) { const a = i / 48 * Math.PI * 2, rr = i % 2 ? r * .9 : r; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      ctx.closePath(); ctx.fill();
      const bt = d.badge || "%";
      const fb = fit(ctx, bt, r * 1.45, r * 1.1, 170 * S, 40 * S, 900, FONT, 1);
      ctx.translate(0, -fb.height / 2); drawLines(ctx, fb, 0, 0, "center", readable(acc), 900, FONT, 1);
      ctx.restore();
      const x = wide ? pad : W / 2, al = wide ? "left" : "center", w = wide ? W * .5 : maxW;
      let y = wide ? H * .2 : cy + r + 40 * S;
      const room = H - y - pad - (d.cta ? 100 * S : 0) - (handle ? 30 * S : 0);
      const fh = fit(ctx, head, w, wide ? H * .4 : room * .55, 120 * S, 42 * S, 900, FONT, 1.02);
      y = drawLines(ctx, fh, x, y, al, txt, 900, FONT, 1.02, "rgba(0,0,0,.25)") + 24 * S;
      const fs = fit(ctx, d.sub, w, wide ? H * .2 : Math.max(30 * S, room - fh.height - 24 * S), 44 * S, 24 * S, 500, FONT, 1.3);
      y = drawLines(ctx, fs, x, y, al, rgba(txt === "#ffffff" ? "#ffffff" : "#111318", .85), 500, FONT, 1.3) + 34 * S;
      pill(ctx, d.cta, x, y, 36 * S, "#ffffff", "#111318", al);
      if (handle) { ctx.font = `700 ${26 * S}px ${FONT}`; ctx.fillStyle = rgba(txt === "#ffffff" ? "#ffffff" : "#111318", .7); ctx.textAlign = "center"; ctx.textBaseline = "bottom"; ctx.fillText(handle, W / 2, H - pad * .5); }
      return canvas;
    }

    if (tpl === "bold") {
      ctx.fillStyle = acc; ctx.fillRect(pad, pad, 16 * S, wide ? H - pad * 2 : H * .4);
      const x = pad + 50 * S, w = maxW - 50 * S;
      let y = pad;
      y += pill(ctx, d.badge, x, y, 30 * S, acc, readable(acc)) + (d.badge ? 30 * S : 0);
      const fh = fit(ctx, String(head).toLocaleUpperCase("tr-TR"), w, H * (wide ? .55 : .5), 150 * S, 52 * S, 900, FONT, .98);
      y = drawLines(ctx, fh, x, y, "left", txt, 900, FONT, .98, photo ? "rgba(0,0,0,.45)" : null) + 34 * S;
      const fs = fit(ctx, d.sub, w * .9, H * .16, 46 * S, 26 * S, 500, FONT, 1.3);
      y = drawLines(ctx, fs, x, y, "left", rgba(txt === "#ffffff" ? "#ffffff" : "#111318", .85), 500, FONT, 1.3) + 40 * S;
      pill(ctx, d.cta, x, Math.max(y, Math.min(H - pad - 80 * S, y)), 34 * S, acc, readable(acc));
      if (handle) { ctx.font = `700 ${28 * S}px ${FONT}`; ctx.fillStyle = rgba(txt === "#ffffff" ? "#ffffff" : "#111318", .7); ctx.textAlign = "right"; ctx.textBaseline = "bottom"; ctx.fillText(handle, W - pad, H - pad * .6); }
      return canvas;
    }

    // gradient (varsayılan): ortalanmış
    const fh = fit(ctx, head, maxW, H * (wide ? .42 : .36), 128 * S, 46 * S, 850, FONT, 1.04);
    const fs = fit(ctx, d.sub, maxW * .88, H * .16, 46 * S, 26 * S, 500, FONT, 1.3);
    const block = (d.badge ? 90 * S : 0) + fh.height + 36 * S + fs.height + (d.cta ? 130 * S : 0);
    let y = Math.max(pad, (H - block) / 2 - (photo ? -H * .12 : 0));
    if (d.badge) y += pill(ctx, d.badge, W / 2, y, 30 * S, acc, readable(acc), "center") + 32 * S;
    y = drawLines(ctx, fh, W / 2, y, "center", txt, 850, FONT, 1.04, "rgba(0,0,0,.3)") + 36 * S;
    y = drawLines(ctx, fs, W / 2, y, "center", rgba(txt === "#ffffff" ? "#ffffff" : "#111318", .85), 500, FONT, 1.3) + 50 * S;
    pill(ctx, d.cta, W / 2, y, 36 * S, acc, readable(acc), "center");
    if (handle) { ctx.font = `700 ${28 * S}px ${FONT}`; ctx.fillStyle = rgba(txt === "#ffffff" ? "#ffffff" : "#111318", .7); ctx.textAlign = "center"; ctx.textBaseline = "bottom"; ctx.fillText(handle, W / 2, H - pad * .55); }
    return canvas;
  }

  /* Yapay zekâ için talimat (Python tarafında da aynısı var) */
  const SYSTEM =
    "Sen NOVA'nın sosyal medya tasarımcısı ve metin yazarısın. İstenen paylaşım için çarpıcı bir görsel tasarım tarifi ve paylaşım metni hazırlarsın. " +
    "YALNIZCA geçerli JSON döndür; açıklama ya da markdown yazma.\n" +
    'Biçim: {"headline": "görseldeki ana başlık (en fazla 7 kelime)", "sub": "kısa alt metin (en fazla 18 kelime, yoksa boş)", ' +
    '"cta": "eylem çağrısı, ör. Hemen sipariş ver (en fazla 4 kelime, yoksa boş)", "badge": "küçük etiket, ör. YENİ, %20 İNDİRİM (yoksa boş)", ' +
    '"emoji": "başlığa uyan tek emoji ya da boş", "template": "gradient | bold | minimal | split | quote | sale", ' +
    '"palette": {"bg": "#rrggbb", "bg2": "#rrggbb", "accent": "#rrggbb", "text": "#rrggbb"}, ' +
    '"caption": "paylaşım açıklaması: 2-5 kısa cümle, doğal ve samimi, uygun yerlerde emoji, sonunda eylem çağrısı", ' +
    '"hashtags": ["8-15 etiket, # olmadan, Türkçe ve konuya özel"]}\n' +
    "Kurallar: Kullanıcı Türkçe yazdıysa Türkçe yaz. Konuya ve markanın havasına uyan, birbiriyle uyumlu, okunaklı renkler seç (yazı ile arka plan arasında güçlü kontrast). " +
    "Kampanya/indirim için sale, söz/alıntı için quote, ürün tanıtımı için split ya da bold, duyuru için gradient, şık ve sakin işler için minimal seç. " +
    "Gerçek olmayan fiyat, tarih, telefon ya da iddia uydurma; kullanıcı vermediyse yazma.";

  function parse(text) {
    let t = String(text || "").trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
    const a = t.indexOf("{"), b = t.lastIndexOf("}"); if (a < 0 || b <= a) throw new Error("JSON yok");
    const r = JSON.parse(t.slice(a, b + 1)), P = r.palette || {};
    const s = (v, n) => String(v || "").replace(/\s+/g, " ").trim().slice(0, n);
    return {
      headline: s(r.headline, 90) || "NOVA", sub: s(r.sub, 200), cta: s(r.cta, 40), badge: s(r.badge, 24), emoji: s(r.emoji, 8),
      template: TEMPLATES[r.template] ? r.template : "gradient",
      palette: { bg: hex(P.bg, "#101a3a"), bg2: hex(P.bg2, "#3a1d6e"), accent: hex(P.accent, "#5fe3ff"), text: hex(P.text, "") || undefined },
      caption: String(r.caption || "").trim().slice(0, 2000),
      hashtags: (Array.isArray(r.hashtags) ? r.hashtags : String(r.hashtags || "").split(/[\s,]+/)).map(h => String(h).replace(/^#+/, "").replace(/\s+/g, "")).filter(Boolean).slice(0, 20),
    };
  }

  /* "instagram için zeytinyağı paylaşımı tasarla", "yeni ürün için hikaye hazırla", "youtube kapağı yap: …" */
  function command(n) {
    n = String(n || "").replace(/\s+/g, " ").trim();
    let fmt = /hikaye|hikâye|story|reels/.test(n) ? "story" : /youtube|kapak|thumbnail/.test(n) ? "thumb" : /dikey/.test(n) ? "tall" : "post";
    if (/(içerik|paylaşım) plan\p{L}* (hazırla|yap|oluştur|çıkar)|(haftalık|aylık|7 günlük) (içerik|paylaşım) plan/u.test(n)) {
      const m = n.match(/^(?:bana |bir )*(.+?)\s+(?:için|hakkında)\s+(?:bir\s+)?(?:haftalık\s+|aylık\s+)?(?:içerik|paylaşım)/) || n.match(/plan\p{L}*\s*[:,]\s*(.+)$/u);
      return ["plan", m ? m[1].replace(/^(haftalık|aylık)\s+/, "") : ""];
    }
    const verbs = "(?:tasarla|tasarım yap|hazırla|oluştur|yap|çiz|üret)\\p{L}*";
    const kinds = "(?:sosyal medya |instagram |insta |facebook |linkedin |x |twitter |tiktok )?(?:paylaşım\\p{L}*|gönderi\\p{L}*|post\\p{L}*|hikaye\\p{L}*|hikâye\\p{L}*|story|afiş\\p{L}*|görsel\\p{L}*|tasarım\\p{L}*|youtube kapağ\\p{L}*|kapak (?:resmi|görseli)\\p{L}*|reklam görsel\\p{L}*)";
    let m = n.match(new RegExp(`^(?:bana |bir )*(.+?)\\s+(?:için|hakkında|konulu)\\s+(?:bir\\s+)?${kinds}\\s+${verbs}$`, "u"))
      || n.match(new RegExp(`^(?:bana |bir )*${kinds}\\s+${verbs}\\s*[:,]?\\s+(.+)$`, "u"))
      || n.match(new RegExp(`^(?:bana |bir )*(.+?)\\s+${kinds}\\s+${verbs}$`, "u"));
    if (m && m[1] && m[1].length >= 2) return ["design", m[1].replace(/^(bana|bir)\s+/, ""), fmt];
    m = n.match(/^(?:tasarımı|tasarımda|tasarıma|görseli|paylaşımı)\s+(.+)$/);
    if (m && !/(kaydet|kapat|indir|sil)/.test(m[1])) return ["edit", m[1], null];
    return null;
  }

  window.NovaStudio = { FORMATS, TEMPLATES, SYSTEM, render, parse, command };
})();
