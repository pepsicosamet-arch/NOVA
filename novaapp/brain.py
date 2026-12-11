"""NOVA'nın beyni: Google Gemini, OpenAI ChatGPT ya da kendi yapay zekan (OpenAI uyumlu API).

Yalnızca REST kullanılır; ek SDK gerekmez. Görsel (ekran) anlama da desteklenir.
"""

import base64
import json
import datetime as dt
import logging
import re
import time
from collections import deque

import requests

GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
GEMINI_STREAM_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse"
OPENAI_URL = "https://api.openai.com/v1/chat/completions"
TIMEOUT = 60
MAX_TURNS = 12
NAMES = {"gemini": "Gemini", "openai": "ChatGPT", "custom": "Kendi yapay zekan"}

log = logging.getLogger("nova.brain")

DAYS = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"]
MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz",
          "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"]


class BrainError(Exception):
    pass


class ModelGone(Exception):
    """Google eski modeli kapattı; hata mesajında yeni model önerildi."""

    def __init__(self, new_model):
        super().__init__(new_model)
        self.new_model = new_model


DEFAULT_GEMINI = "gemini-3.8-flash"

# Kota dolunca sırayla denenen yedek modeller. Google'ın ücretsiz kotası her model için ayrıdır:
# biri dolunca diğeriyle konuşmaya devam edilir. Var olmayan model bir gün boyunca atlanır.
GEMINI_FALLBACKS = ["gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite",
                    "gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-flash-latest",
                    "gemini-flash-lite-latest"]
# Konuşmayı yazıya çevirmek için önce hafif (lite) modeller: sohbet kotasını yemesinler
GEMINI_STT = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-2.5-flash-lite",
              "gemini-flash-lite-latest"]

# (anahtar, model) -> bu saate kadar deneme. Uygulama açık kaldıkça hatırlanır.
_COOL: dict = {}
_BAD_KEYS: set = set()
_NO_THINK_CFG: set = set()          # thinkingConfig'i kabul etmeyen modeller

# Bağlantıyı açık tut: her soruda yeniden TLS el sıkışması yapılmasın (her istekte ~0,2-0,5 sn kazanç)
_HTTP = requests.Session()

# "minimal" düşünmeyi destekleyen modeller; diğer 3.x+ modellerde en düşük seviye "low"
_MINIMAL_THINK = ("gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3-flash", "gemini-3.1-flash-lite")


def _thinking(model: str):
    """Sesli asistan için hız önemli: modelin düşünme süresini en aza indir."""
    if model in _NO_THINK_CFG:
        return None
    if "2.5-flash" in model:
        return {"thinkingBudget": 0}
    if model.startswith(_MINIMAL_THINK) or "lite" in model:
        return {"thinkingLevel": "minimal"}
    if re.match(r"gemini-(\d+)", model) and int(re.match(r"gemini-(\d+)", model).group(1)) >= 3:
        return {"thinkingLevel": "low"}
    if "latest" in model:
        return {"thinkingLevel": "low"}
    return None


# Yalnızca güncel bilgi gerektiren sorularda Google'da ara (arama yanıtı 1-3 sn geciktirir)
_FRESH = re.compile(
    r"\b(bugün|bu ?gün|dün|yarın|şu an|şimdi|son dakika|güncel|en son|son \w+|haber\w*|gündem|"
    r"fiyat\w*|kaç para|kaç lira|döviz|dolar|euro|avro|altın|borsa|bitcoin|maç\w*|skor\w*|kazandı|kim kazan\w*|seçim\w*|"
    r"puan durumu|lig\w*|hava durumu|deprem\w*|vizyon\w*|çıktı mı|ne zaman çık\w*|yeni çıkan|"
    r"20[2-9]\d|kimdir|kim oldu|başkan\w*|bakan\w*|ceo|vefat|öldü mü|yaşıyor mu|açık mı|"
    r"search|latest|today|news|price)\b", re.I)


def needs_search(text: str) -> bool:
    return bool(_FRESH.search(text or ""))


def keep_warm():
    """Gemini bağlantısını arada bir tazele; ilk soru da hızlı gitsin."""
    try:
        _HTTP.head("https://generativelanguage.googleapis.com/", timeout=4)
    except Exception:
        pass


def _reset_time() -> float:
    """Gemini'nin günlük ücretsiz kotası Pasifik saatiyle gece yarısı (≈ 08:00 UTC) yenilenir."""
    n = dt.datetime.now(dt.timezone.utc)
    r = n.replace(hour=8, minute=0, second=0, microsecond=0)
    if r <= n:
        r += dt.timedelta(days=1)
    return r.timestamp()


def _quota_info(r):
    """429 yanıtından kotanın türünü (dakikalık / günlük) ve bekleme süresini çıkar."""
    try:
        err = r.json().get("error", {}) or {}
    except ValueError:
        err = {}
    delay, per_day = None, False
    for d in err.get("details") or []:
        kind = d.get("@type", "")
        if kind.endswith("RetryInfo"):
            m = re.match(r"([\d.]+)s", str(d.get("retryDelay", "")))
            if m:
                delay = float(m.group(1))
        elif kind.endswith("QuotaFailure"):
            for v in d.get("violations") or []:
                q = (str(v.get("quotaId", "")) + str(v.get("quotaMetric", ""))).lower()
                if "perday" in q or "per_day" in q:
                    per_day = True
    if per_day:
        return "day", None
    return "minute", (delay if delay is not None else 30.0)


def turkish_now():
    n = dt.datetime.now()
    return f"{n.day} {MONTHS[n.month - 1]} {n.year} {DAYS[n.weekday()]}, saat {n:%H:%M}"


def speakable(text: str) -> str:
    """Markdown işaretlerini temizler; seslendirmeye uygun düz metin."""
    t = re.sub(r"```.*?```", " ", text or "", flags=re.S)
    t = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", t)
    t = re.sub(r"<think>.*?</think>", " ", t, flags=re.S)        # bazı yerel modellerin düşünce bloğu
    t = re.sub(r"[*_#`>|]+", "", t)
    t = re.sub(r"^\s*[-•]\s+", "", t, flags=re.M)
    t = re.sub(r"[ \t]+", " ", t)
    t = re.sub(r"\s+\n", "\n", t)
    return t.strip()


class Brain:
    def __init__(self, settings):
        self.s = settings
        self.history = []  # [(role, text)] role: "user" | "assistant"

    # ---------- ortak ----------
    def system_prompt(self):
        from . import chips, memory
        chip = chips.get(self.s)
        name = self.s.get("user_name") or ""
        who = f"Kullanıcının adı {name}. " if name else ""
        return (
            f"Senin adın {chip['name']}. Samet Şahin'in geliştirdiği NOVA uygulamasındaki kişisel, sesli bir "
            f"masaüstü asistanısın. {chip['persona']} "
            "Seni kim yaptı diye sorulursa 'Beni Samet Şahin geliştirdi' de. "
            f"{who}Şu an: {turkish_now()}. "
            f"{memory.prompt_block(self.s)}"
            "Yanıtların sesli okunacak: kısa, doğal ve sıcak konuş; genelde 1-3 cümle. "
            "Kullanıcı ayrıntı isterse daha uzun anlatabilirsin. "
            "Madde işareti, başlık, emoji ya da markdown kullanma. "
            "Kullanıcı hangi dilde konuşursa o dilde yanıt ver, varsayılan Türkçe. "
            "Uygulama/site açma, ses, müzik, hava durumu, zamanlayıcı, not ve ekran görüntüsü gibi "
            "bilgisayar komutlarını NOVA kendisi uygular; senden yalnızca sohbet ve bilgi isteniyor."
        )

    def reset(self):
        self.history.clear()

    def available(self):
        """Kullanılabilir beyinler; seçili olan önce."""
        have = []
        if self._gemini_keys():
            have.append("gemini")
        if self.s.get("openai_key"):
            have.append("openai")
        # Kendi yapay zekan: seçiliyse önce; seçili değilse yerel sunucu (Ollama) yedek olarak denenir
        url = (self.s.get("custom_url") or "").strip()
        if url and self.s.get("custom_model") and (self.s.get("provider") == "custom" or _is_local(url)):
            have.append("custom")
        chosen = self.s.get("provider")
        return sorted(have, key=lambda p: p != chosen)

    def ready(self):
        return bool(self.available())

    def ask(self, text: str, image_png: bytes | None = None) -> str:
        return "".join(self.ask_stream(text, image_png)).strip() or "Bunu yanıtlayamadım, bir daha söyler misin?"

    def ask_stream(self, text: str, image_png: bytes | None = None, **opts):
        """Yanıtı parça parça verir: Gemini yazdıkça NOVA konuşmaya başlayabilsin.
        Bir beyin hiç yanıt veremezse sıradakine geçilir (yanıt başladıktan sonra geçilmez).
        opts: system (özel talimat), history (geçmişi kullan), remember (geçmişe ekle),
        search (Google araması: None = otomatik), max_tokens, json (yalnızca JSON üret)."""
        remember = opts.get("remember", True)
        order = self.available()
        if not order:
            raise BrainError("Beyin ayarlanmamış. Ayarlar'dan Gemini, ChatGPT ya da kendi yapay zekanı bağla.")
        errors = []
        for p in order:
            try:
                if p == "gemini":
                    pieces = self._gemini_stream(text, image_png, opts)
                    first = next(pieces, None)                 # ilk parça gelene kadar hatalar burada çıkar
                    if first is None:
                        raise BrainError("Gemini boş yanıt döndü.")
                    stream = _chain(first, pieces)
                elif p == "openai":
                    stream = iter([self._chat(OPENAI_URL, self.s.get("openai_key"),
                                              self.s.get("openai_model") or "gpt-4o-mini", text, image_png, "ChatGPT", opts)])
                else:
                    url = self.s.get("custom_url").rstrip("/") + "/chat/completions"
                    stream = iter([self._chat(url, self.s.get("custom_key"), self.s.get("custom_model"),
                                              text, image_png, "Kendi yapay zekan", opts)])
            except BrainError as e:
                log.warning("%s çalışmadı: %s", NAMES[p], e)
                errors.append(e)
                continue
            full = []
            try:
                for piece in stream:
                    full.append(piece)
                    yield piece
            finally:
                reply = speakable("".join(full))
                if reply and remember:
                    self.history.append(("user", text if image_png is None else f"[ekran görüntüsü] {text}"))
                    self.history.append(("assistant", reply))
                    self.history = self.history[-MAX_TURNS * 2:]
            return
        raise errors[0]

    # ---------- Gemini ----------
    def _gemini_keys(self):
        """Birden fazla anahtar virgülle ayrılarak girilebilir (farklı Google hesaplarından = ayrı kota)."""
        return [k for k in re.split(r"[\s,;]+", self.s.get("gemini_key") or "") if k]

    def _gemini_models(self, first=()):
        chosen = self.s.get("gemini_model") or DEFAULT_GEMINI
        out = []
        for m in [*first, chosen, *GEMINI_FALLBACKS]:
            if m and m not in out:
                out.append(m)
        return out

    def generate(self, prompt: str, **opts) -> str:
        """Sohbet geçmişine dokunmadan tek seferlik üretim (bülten, 3D model)."""
        opts.setdefault("remember", False)
        opts.setdefault("history", False)
        opts.setdefault("search", False)
        return "".join(self.ask_stream(prompt, None, **opts)).strip()

    def _gemini_body(self, text, image_png=None, opts=None):
        opts = opts or {}
        contents = [{"role": "user" if r == "user" else "model", "parts": [{"text": t}]}
                    for r, t in (self.history if opts.get("history", True) else [])]
        parts = [{"text": text}]
        if image_png:
            parts.append({"inline_data": {"mime_type": "image/png", "data": base64.b64encode(image_png).decode()}})
        contents.append({"role": "user", "parts": parts})
        body = {
            "systemInstruction": {"parts": [{"text": opts.get("system") or self.system_prompt()}]},
            "contents": contents,
            "generationConfig": {"temperature": opts.get("temperature", 0.7),
                                 "maxOutputTokens": opts.get("max_tokens", 900)},
        }
        if opts.get("json"):
            body["generationConfig"]["responseMimeType"] = "application/json"
        search = opts.get("search")
        if search is None:
            search = not image_png and needs_search(text)
        search = bool(search) and bool(self.s.get("web_search")) and not image_png
        return body, search

    def _gemini_stream(self, text, image_png=None, opts=None):
        """Gemini yanıtını yazıldıkça (SSE akışı) parça parça verir."""
        body, search = self._gemini_body(text, image_png, opts)
        r = self._gemini_run(body, self._gemini_models(), search, stream=True)
        got = False
        try:
            r.encoding = "utf-8"
            for line in r.iter_lines(decode_unicode=True):
                if not line or not line.startswith("data:"):
                    continue
                try:
                    d = json.loads(line[5:].strip())
                except ValueError:
                    continue
                for c in d.get("candidates") or []:
                    for part in (c.get("content") or {}).get("parts") or []:
                        if part.get("text") and not part.get("thought"):
                            got = True
                            yield part["text"]
                if not got and (d.get("promptFeedback") or {}).get("blockReason"):
                    raise BrainError("Gemini bu isteğe yanıt vermedi.")
        except requests.RequestException:
            if not got:
                raise BrainError("Gemini'nin yanıtı yarıda kesildi. Bir daha sorar mısın?")
        finally:
            r.close()

    def _gemini(self, text, image_png=None):
        body, search = self._gemini_body(text, image_png)
        data = self._gemini_run(body, self._gemini_models(), search)
        try:
            parts = data["candidates"][0]["content"]["parts"]
            return "".join(p.get("text", "") for p in parts).strip()
        except (KeyError, IndexError):
            reason = (data.get("promptFeedback") or {}).get("blockReason")
            raise BrainError("Gemini bu isteğe yanıt vermedi." if reason else "Gemini boş yanıt döndü.")

    def _gemini_run(self, body, models, search=False, stream=False):
        """Modelleri ve anahtarları sırayla dener. Kotası dolan (anahtar, model) çifti, kota
        yenilenene kadar atlanır; böylece her soruda dolu modele boşuna istek gitmez."""
        keys = [k for k in self._gemini_keys() if k not in _BAD_KEYS]
        if not keys:
            raise BrainError("Gemini API anahtarı geçersiz görünüyor. Ayarlar'dan kontrol eder misin?")
        chosen = self.s.get("gemini_model") or DEFAULT_GEMINI
        waits, saw_quota, saw_404 = [], False, False
        models = list(models)
        i = 0
        while i < len(models):
            model = models[i]
            i += 1
            for key in keys:
                if key in _BAD_KEYS:
                    continue
                until = _COOL.get((key, model), 0)
                if until > time.time():
                    waits.append(until)
                    continue
                for attempt in range(3):
                    b = dict(body)
                    gc = dict(body.get("generationConfig") or {})
                    gc.pop("thinkingConfig", None)
                    think = _thinking(model)
                    if think:
                        gc["thinkingConfig"] = think                    # hız için: az düşün
                    b["generationConfig"] = gc
                    if search and time.time() > getattr(self, "no_search_until", 0):
                        b["tools"] = [{"google_search": {}}]
                    try:
                        r = _HTTP.post((GEMINI_STREAM_URL if stream else GEMINI_URL).format(model=model),
                                       json=b, timeout=TIMEOUT, headers={"x-goog-api-key": key}, stream=stream)
                    except requests.RequestException:
                        raise BrainError("İnternete ulaşamadım. Bağlantını kontrol eder misin?")
                    if r.status_code == 200:
                        if model != chosen:
                            log.info("Gemini: %s yerine %s modeli yanıt verdi", chosen, model)
                        return r if stream else r.json()
                    if r.status_code == 400 and "thinkingConfig" in gc and re.search(r"think", r.text, re.I):
                        log.info("%s düşünme ayarını kabul etmedi; ayarsız deneniyor", model)
                        _NO_THINK_CFG.add(model)
                        continue
                    if "tools" in b and r.status_code in (400, 429):
                        # Google Arama aracının ayrı (ve düşük) kotası var: 1 saat aramasız çalış
                        log.warning("Gemini %s (arama aracıyla); aramasız deneniyor", r.status_code)
                        self.no_search_until = time.time() + 3600
                        search = False
                        continue
                    if r.status_code == 429:
                        saw_quota = True
                        kind, delay = _quota_info(r)
                        if kind == "minute" and delay <= 6 and attempt == 0:
                            time.sleep(delay + 0.3)                     # dakikalık sınır: kısa bekle, tekrar dene
                            continue
                        until = time.time() + delay if kind == "minute" else _reset_time()
                        _COOL[(key, model)] = until
                        waits.append(until)
                        log.warning("Gemini kotası (%s, %s): %s anahtarıyla %s atlanıyor", kind, model,
                                    key[-4:], dt.datetime.fromtimestamp(until).strftime("%H:%M"))
                        break
                    if r.status_code == 404:
                        saw_404 = True
                        m = re.search(r"use models/([\w.\-]+)", r.text)
                        if m and m.group(1) != model:
                            if model == chosen:                         # eski model kapatıldı → önerilene geç
                                log.warning("Gemini modeli %s kapatılmış, %s modeline geçiliyor", model, m.group(1))
                                self.s.update({"gemini_model": m.group(1)})
                            models.insert(i, m.group(1))
                        for k in keys:                                  # bu model yok: bir gün atla
                            _COOL[(k, model)] = time.time() + 86400
                        break
                    if r.status_code in (401, 403) or (r.status_code == 400 and re.search(r"API[_ ]?key", r.text, re.I)):
                        log.warning("Gemini anahtarı ...%s geçersiz: %s", key[-4:], r.text[:300])
                        _BAD_KEYS.add(key)
                        break
                    if r.status_code >= 500 and attempt < 2:
                        time.sleep(1.0 * (attempt + 1))                 # Google yoğun: kısa bekle
                        continue
                    log.warning("Gemini %s: %s", r.status_code, r.text[:1500])
                    raise BrainError(_http_message("Gemini", r))
        if not [k for k in keys if k not in _BAD_KEYS]:
            raise BrainError("Gemini API anahtarı geçersiz görünüyor. Ayarlar'dan kontrol eder misin?")
        if waits or saw_quota:
            soonest = min(waits) if waits else time.time() + 60
            left = soonest - time.time()
            if left <= 90:
                raise BrainError(f"Gemini'ye kısa sürede çok soru gitti. Yaklaşık {max(5, int(left))} saniye "
                                 "sonra yine hazırım.")
            saat = dt.datetime.fromtimestamp(soonest).strftime("%H:%M")
            raise BrainError(f"Gemini'nin bugünkü ücretsiz kotası doldu, saat {saat} civarında yenilenir. "
                             "Beklemek istemezsen Ayarlar'a başka bir Google hesabından ikinci bir Gemini "
                             "anahtarı ekleyebilir ya da ChatGPT veya Kendi YZ'm seçeneğini kullanabilirsin.")
        if saw_404:
            raise BrainError("Gemini modeli bulunamadı. Ayarlar'dan model adını değiştir.")
        raise BrainError("Gemini isteği başarısız oldu.")

    # ---------- OpenAI ve OpenAI uyumlu (kendi yapay zekan) ----------
    def _chat(self, url, key, model, text, image_png, name, opts=None):
        opts = opts or {}
        msgs = [{"role": "system", "content": opts.get("system") or self.system_prompt()}]
        if opts.get("history", True):
            msgs += [{"role": r, "content": t} for r, t in self.history]
        if image_png:
            data_url = "data:image/png;base64," + base64.b64encode(image_png).decode()
            msgs.append({"role": "user", "content": [{"type": "text", "text": text},
                                                     {"type": "image_url", "image_url": {"url": data_url}}]})
        else:
            msgs.append({"role": "user", "content": text})
        body = {"model": model, "messages": msgs}
        if url == OPENAI_URL:
            body["max_completion_tokens"] = opts.get("max_tokens", 900)
            if opts.get("json"):
                body["response_format"] = {"type": "json_object"}
        headers = {"Authorization": f"Bearer {key}"} if key else {}
        try:
            r = requests.post(url, json=body, timeout=(4, 120) if url != OPENAI_URL else TIMEOUT, headers=headers)
            if r.status_code == 404 and url != OPENAI_URL:
                better = self._ollama_pick(model)     # model adı yanlışsa kurulu olanı bul
                if better and better != model:
                    log.info("Yerel model %s yerine %s kullanılıyor", model, better)
                    self.s.update({"custom_model": better})
                    body["model"] = better
                    r = requests.post(url, json=body, timeout=(4, 120), headers=headers)
        except requests.RequestException:
            if url == OPENAI_URL:
                raise BrainError("İnternete ulaşamadım. Bağlantını kontrol eder misin?")
            raise BrainError(f"{name} sunucusuna ulaşamadım ({self.s.get('custom_url')}). Ollama açık mı?")
        if r.status_code != 200:
            log.warning("%s %s: %s", name, r.status_code, r.text[:300])
            raise BrainError(_http_message(name, r))
        try:
            return (r.json()["choices"][0]["message"]["content"] or "").strip()
        except (KeyError, IndexError, ValueError):
            raise BrainError(f"{name} boş yanıt döndü.")

    def _ollama_pick(self, wanted):
        """Ollama'da kurulu modellerden istenene en yakınını seç."""
        base = re.sub(r"/v1/?$", "", (self.s.get("custom_url") or "").rstrip("/"))
        try:
            names = [m["name"] for m in requests.get(base + "/api/tags", timeout=4).json().get("models", [])]
        except Exception:
            return None
        if not names:
            return None
        root = (wanted or "").split(":")[0]
        return next((n for n in names if n == wanted), None) or \
            next((n for n in names if n.split(":")[0] == root), None) or names[0]

    # ---------- konuşmayı yazıya çevirme (yedekler) ----------
    def transcribe(self, wav_bytes: bytes) -> str:
        """Ücretsiz Google tanıma çalışmazsa yedek. Hafif modeller kullanılır ve dakikada en fazla
        birkaç istek gönderilir: ortam gürültüsü sohbet kotasını tüketmesin."""
        if not self._gemini_keys():
            return ""
        if len(wav_bytes) < 16000 * 2 * 0.7:                          # 0,7 saniyeden kısa ses: konuşma değil
            return ""
        now = time.time()
        q = self.__dict__.setdefault("_stt_times", deque())
        while q and now - q[0] > 60:
            q.popleft()
        if len(q) >= 6:
            return ""
        q.append(now)
        body = {"contents": [{"role": "user", "parts": [
            {"text": "Bu ses kaydındaki konuşmayı olduğu gibi yazıya dök. Yalnızca metni yaz. "
                     "Anlaşılır konuşma yoksa hiçbir şey yazma."},
            {"inline_data": {"mime_type": "audio/wav", "data": base64.b64encode(wav_bytes).decode()}},
        ]}], "generationConfig": {"temperature": 0}}
        try:
            data = self._gemini_run(body, self._gemini_models(first=GEMINI_STT))
            parts = data["candidates"][0]["content"]["parts"]
            return "".join(p.get("text", "") for p in parts).strip()
        except Exception as e:
            log.info("Gemini ile yazıya çevirme olmadı: %s", e)
            return ""

    def transcribe_openai(self, wav_bytes: bytes) -> str:
        key = self.s.get("openai_key")
        if not key:
            return ""
        lang = (self.s.get("language") or "tr-TR").split("-")[0]
        r = requests.post("https://api.openai.com/v1/audio/transcriptions", timeout=TIMEOUT,
                          headers={"Authorization": f"Bearer {key}"},
                          files={"file": ("ses.wav", wav_bytes, "audio/wav")},
                          data={"model": "whisper-1", "language": lang})
        if r.status_code != 200:
            return ""
        return (r.json().get("text") or "").strip()

    def transcribers(self):
        order = [self.transcribe, self.transcribe_openai]
        return order[::-1] if self.s.get("provider") == "openai" else order


def _chain(first, rest):
    yield first
    yield from rest


def _is_local(url: str) -> bool:
    return bool(re.match(r"https?://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(/|$)", url))


def _http_message(name, r):
    if r.status_code in (401, 403):
        return f"{name} API anahtarı geçersiz görünüyor. Ayarlar'dan kontrol eder misin?"
    if r.status_code == 429:
        if re.search(r"per.?day|insufficient_quota|exceeded your current quota.*plan", r.text, re.I | re.S) \
                and "minute" not in r.text.lower():
            return (f"{name} anahtarının kotası doldu. Kota yenilenene kadar Ayarlar'dan başka bir "
                    "yapay zekâ seçebilirsin.")
        return f"{name} kısa sürede çok soru aldı. Birkaç saniye sonra tekrar dene."
    if r.status_code == 404:
        return f"{name} modeli bulunamadı. Ayarlar'dan model adını değiştir."
    if r.status_code >= 500:
        return f"{name} şu an yanıt veremiyor (sunucu hatası). Biraz sonra tekrar dene."
    return f"{name} hata verdi (kod {r.status_code})."
