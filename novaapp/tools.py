"""Günlük araçlar: hesap makinesi, yazı tura / zar / sayı, odak (pomodoro), rutinler, eşya hafızası,
gece modu, Windows ayar sayfaları, ekran parlaklığı ve panodaki metin.

Sesli asistanlarda en çok kullanılan özelliklerden NOVA'da eksik olanlar (hava, müzik, zamanlayıcı,
hatırlatıcı, haber zaten vardı)."""

import datetime as dt
import json
import logging
import math
import random
import re
import subprocess
import sys

log = logging.getLogger("nova.tools")


# ======================= hesap makinesi =======================
_OPS = [(r"\bartı\b", "+"), (r"\beksi\b", "-"), (r"\b(çarpı|kere|x)\b", "*"), (r"\bbölü\b", "/"),
        (r"\b(üssü|üzeri)\b", "**"), (r"×", "*"), (r"÷", "/")]


def _num_tr(s: str) -> str:
    """'1.250,5' → '1250.5'; '3,5' → '3.5'"""
    s = s.strip()
    if re.fullmatch(r"\d{1,3}(\.\d{3})+(,\d+)?", s):
        s = s.replace(".", "")
    return s.replace(",", ".")


def _fmt(v: float) -> str:
    if abs(v - round(v)) < 1e-9 and abs(v) < 1e15:
        s = f"{int(round(v)):,}".replace(",", ".")
    else:
        s = f"{v:,.4f}".rstrip("0").rstrip(".").replace(",", "X").replace(".", ",").replace("X", ".")
    return s


def calc(n: str):
    """'12 çarpı 7 kaç', '200'ün yüzde 18'i', '144'ün karekökü', '2 üssü 10' → yanıt; değilse None."""
    t = re.sub(r"\b(kaç eder|kaç yapar|kaçtır|kaç|nedir|ne eder|hesapla|sonucu|eşittir|=)\b", " ", n).strip(" ?.")
    m = re.fullmatch(r"(\d[\d.,]*)'?\w* yüzde (\d[\d.,]*)'?\w*", t) or re.fullmatch(r"yüzde (\d[\d.,]*)'?\w* (\d[\d.,]*)'?\w*", t)
    if m:
        a, b = float(_num_tr(m.group(1))), float(_num_tr(m.group(2)))
        base, pct = (a, b) if t.startswith(m.group(1)) and not t.startswith("yüzde") else (b, a)
        return f"{_fmt(base)} sayısının yüzde {_fmt(pct)}'i {_fmt(base * pct / 100)} eder."
    m = re.fullmatch(r"(?:karekök\w* )?(\d[\d.,]*)'?\w* karekök\w*|karekök\w* (\d[\d.,]*)", t)
    if m:
        x = float(_num_tr(m.group(1) or m.group(2)))
        return f"{_fmt(x)} sayısının karekökü {_fmt(math.sqrt(x))}."
    if not re.search(r"\d", t) or not re.search(r"\b(artı|eksi|çarpı|kere|bölü|üssü|üzeri)\b|[+\-*/×÷]", t):
        return None
    expr = t
    for pat, op in _OPS:
        expr = re.sub(pat, f" {op} ", expr)
    expr = re.sub(r"\d[\d.,]*", lambda m: _num_tr(m.group(0)), expr)
    if not re.fullmatch(r"[\d.\s+\-*/()]+", expr) or "***" in expr:
        return None
    try:
        v = eval(compile(expr, "<hesap>", "eval"), {"__builtins__": {}}, {})  # yalnızca sayı ve işleç
    except ZeroDivisionError:
        return "Sıfıra bölünemez."
    except Exception:
        return None
    if not isinstance(v, (int, float)) or abs(v) > 1e18:
        return None
    return f"Sonuç {_fmt(float(v))}."


# ======================= şans =======================
def chance(n: str):
    if re.search(r"yazı( mı)? tura|para at", n):
        return random.choice(["Yazı geldi.", "Tura geldi."])
    m = re.search(r"(\d+)?\s*zar at", n)
    if m:
        k = min(int(m.group(1) or 1), 6)
        rolls = [random.randint(1, 6) for _ in range(k)]
        return f"Zar: {rolls[0]}." if k == 1 else f"Zarlar: {', '.join(map(str, rolls))}. Toplam {sum(rolls)}."
    m = re.search(r"(\d+) (?:ile|ve) (\d+) arası\w* (?:bir )?sayı (tut|seç|söyle|ver)", n)
    if m:
        a, b = sorted((int(m.group(1)), int(m.group(2))))
        return f"{random.randint(a, b)}."
    if re.search(r"(rastgele|bir) sayı (tut|seç|söyle)", n):
        return f"{random.randint(1, 100)}."
    return None


# ======================= odak (pomodoro) =======================
def focus(n: str):
    """('focus', dakika) | None"""
    if not re.search(r"pomodoro|odak (modu|süresi|zamanı)|odaklanmam lazım|çalışma (modu|seansı)", n):
        return None
    if re.search(r"(kapat|bitir|durdur|iptal)", n):
        return ("focus", 0)
    m = re.search(r"(\d+) dakika", n)
    return ("focus", max(5, min(120, int(m.group(1)))) if m else 25)


# ======================= gece modu =======================
NIGHT = (22, 7)


def night_active(settings, now=None) -> bool:
    if not settings.get("night_mode"):
        return False
    h = (now or dt.datetime.now()).hour
    return h >= NIGHT[0] or h < NIGHT[1]


def night_command(n: str):
    if re.search(r"(gece|fısıltı|sessiz) mod\w* (kapat|devre dışı|iptal)", n):
        return False
    if re.search(r"(gece|fısıltı) mod\w* (aç|başlat|aktif|etkinleştir)|fısıltı modu$|gece modu$|fısıldayarak konuş", n):
        return True
    return None


# ======================= Windows ayarları ve parlaklık =======================
SETTINGS_PAGES = {
    "bluetooth": "ms-settings:bluetooth", "wifi": "ms-settings:network-wifi", "wi-fi": "ms-settings:network-wifi",
    "kablosuz": "ms-settings:network-wifi", "internet": "ms-settings:network-status", "ekran": "ms-settings:display",
    "ses": "ms-settings:sound", "bildirim": "ms-settings:notifications", "güç": "ms-settings:powersleep",
    "pil": "ms-settings:batterysaver", "uygulama": "ms-settings:appsfeatures", "güncelleme": "ms-settings:windowsupdate",
    "windows güncelleme": "ms-settings:windowsupdate", "arka plan": "ms-settings:personalization-background",
    "duvar kağıdı": "ms-settings:personalization-background", "tema": "ms-settings:themes",
    "odak": "ms-settings:quiethours", "rahatsız etme": "ms-settings:quiethours", "mikrofon": "ms-settings:privacy-microphone",
    "kamera": "ms-settings:privacy-webcam", "yazıcı": "ms-settings:printers", "fare": "ms-settings:mousetouchpad",
    "klavye": "ms-settings:typing", "dil": "ms-settings:regionlanguage", "saat": "ms-settings:dateandtime",
    "depolama": "ms-settings:storagesense", "gece ışığı": "ms-settings:nightlight", "hotspot": "ms-settings:network-mobilehotspot",
}


def settings_page(n: str):
    m = re.search(r"(.+?) ayar(lar)?\w* (aç|göster)", n)
    if not m:
        return None
    key = re.sub(r"^(windows |bilgisayar\w* )", "", m.group(1)).strip()
    for k in sorted(SETTINGS_PAGES, key=len, reverse=True):
        if key.endswith(k) or key == k:
            return SETTINGS_PAGES[k], k
    return None


def open_settings_page(uri: str) -> bool:
    try:
        if sys.platform.startswith("win"):
            import os
            os.startfile(uri)  # noqa: S606
            return True
    except Exception as e:
        log.warning("Ayar sayfası açılamadı: %s", e)
    return False


def brightness_command(n: str):
    """('set', yüzde) | ('up',) | ('down',) | None"""
    if not re.search(r"parlaklı\w*|ekranı (karart|aydınlat)", n):
        return None
    m = re.search(r"(?:yüzde |%)(\d{1,3})", n) or re.search(r"(\d{1,3})", n)
    if m:
        return ("set", max(0, min(100, int(m.group(1)))))
    if re.search(r"artır|arttır|yükselt|aç|aydınlat|fazla", n):
        return ("up",)
    if re.search(r"azalt|düşür|kıs|karart|az", n):
        return ("down",)
    return None


def _ps(cmd: str, timeout=8) -> str:
    flags = 0x08000000 if sys.platform.startswith("win") else 0  # CREATE_NO_WINDOW
    r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", cmd], capture_output=True,
                       text=True, timeout=timeout, creationflags=flags)
    return (r.stdout or "").strip()


def get_brightness():
    try:
        out = _ps("(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness).CurrentBrightness")
        return int(out.splitlines()[0]) if out else None
    except Exception:
        return None


def set_brightness(pct: int) -> bool:
    """Dizüstü ekranlarda çalışır; harici monitörler genelde bu yolu desteklemez."""
    try:
        _ps("(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods)"
            f" | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{{Timeout=1; Brightness={int(pct)}}}")
        return get_brightness() is not None
    except Exception as e:
        log.warning("Parlaklık ayarlanamadı: %s", e)
        return False


# ======================= pano =======================
def clipboard_text() -> str:
    if not sys.platform.startswith("win"):
        return ""
    try:
        import ctypes
        from ctypes import wintypes
        u32, k32 = ctypes.windll.user32, ctypes.windll.kernel32
        u32.GetClipboardData.restype = wintypes.HANDLE
        k32.GlobalLock.restype = ctypes.c_void_p
        k32.GlobalLock.argtypes = [wintypes.HANDLE]
        k32.GlobalUnlock.argtypes = [wintypes.HANDLE]
        if not u32.OpenClipboard(None):
            return ""
        try:
            h = u32.GetClipboardData(13)  # CF_UNICODETEXT
            if not h:
                return ""
            p = k32.GlobalLock(h)
            try:
                return ctypes.wstring_at(p) if p else ""
            finally:
                k32.GlobalUnlock(h)
        finally:
            u32.CloseClipboard()
    except Exception as e:
        log.warning("Pano okunamadı: %s", e)
        try:
            return _ps("Get-Clipboard -Raw", timeout=5)
        except Exception:
            return ""


def clipboard_command(n: str):
    """('read'|'summary'|'translate'|'explain', ) | None"""
    if not re.search(r"pano\w*|kopyaladığım|kopyaladığımı|seçtiğim metn", n):
        return None
    if re.search(r"özetle|özet", n):
        return "summary"
    if re.search(r"çevir|tercüme", n):
        return "translate"
    if re.search(r"açıkla|anlat|ne demek", n):
        return "explain"
    if re.search(r"oku|söyle|seslendir", n):
        return "read"
    return None


# ======================= rutinler =======================
BUILTIN_ROUTINES = {
    "günaydın": ["hava durumu nasıl", "bugün takvimimde neler var", "kısa bülten"],
    "iyi geceler": ["yarın takvimimde neler var", "gece modunu aç"],
    "işe başlıyorum": ["bugün takvimimde neler var", "odak modu 25 dakika"],
    "eve geldim": ["hava durumu nasıl", "kısa bülten"],
}
_ROUTINE_NEW = re.compile(r"^(?:yeni )?rutin (?:oluştur|ekle|kur|yap)\w*\s*[:,]?\s*(.+?)\s+(?:dediğimde|deyince|dersem|dediğim zaman)\s+(.+)$")
_ROUTINE_DEL = re.compile(r"^(.+?) rutin\w* (sil|kaldır|iptal)\w*$")


def routines(settings) -> dict:
    try:
        custom = json.loads(settings.get("routines") or "{}")
    except ValueError:
        custom = {}
    r = dict(BUILTIN_ROUTINES)
    r.update({k: v for k, v in custom.items() if isinstance(v, list)})
    return r


def routine_command(settings, n: str):
    """('run', ad, adımlar) | ('saved', ad, adımlar) | ('deleted', ad) | ('list', {..}) | None"""
    m = _ROUTINE_NEW.match(n)
    if m:
        trig = m.group(1).strip(" '\"")
        steps = [s.strip(" .") for s in re.split(r",\s*|\s+(?:ve|sonra|ardından)\s+", m.group(2)) if s.strip(" .")]
        if trig and steps:
            try:
                custom = json.loads(settings.get("routines") or "{}")
            except ValueError:
                custom = {}
            custom[trig] = steps[:8]
            settings.update({"routines": json.dumps(custom, ensure_ascii=False)})
            return ("saved", trig, steps[:8])
    if re.search(r"rutin(ler)?(imi|i)? (söyle|listele|neler|göster)|hangi rutinler", n):
        return ("list", routines(settings))
    m = _ROUTINE_DEL.match(n)
    if m:
        trig = m.group(1).strip()
        try:
            custom = json.loads(settings.get("routines") or "{}")
        except ValueError:
            custom = {}
        if trig in custom:
            del custom[trig]
            settings.update({"routines": json.dumps(custom, ensure_ascii=False)})
            return ("deleted", trig)
    key = re.sub(r"^(nova[ ,]*)", "", n).strip(" .!")
    r = routines(settings)
    if key in r:
        return ("run", key, r[key])
    m = re.match(r"^(.+?) rutin\w* (çalıştır|başlat|yap)$", key)
    if m and m.group(1) in r:
        return ("run", m.group(1), r[m.group(1)])
    return None
