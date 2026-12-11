"""Çipler: NOVA'nın farklı kişilikleri. Her çipin kendi adı, tasarımı, rengi, sesi ve konuşma tarzı var.

Adlar Ayarlar → Çipler'den değiştirilebilir (chip_name_<id>). Tasarımlar web/app.js içinde
(drawCore) çizilir; renkler web/style.css içinde body[data-chip=...] altında tanımlıdır.
"""

CHIPS = {
    "nova": {
        "name": "NOVA",
        "tagline": "Yıldız çekirdek · dost canlısı",
        "voice": "tr-TR-AhmetNeural", "pitch": 0, "rate": 0, "fx": "none",
        "persona": "Sıcak, samimi ve enerjik konuşursun; kullanıcıyla arkadaş gibi konuşursun.",
        "greeting": "NOVA hazır. Seni dinliyorum.",
    },
    "atlas": {
        "name": "ATLAS",
        "tagline": "Yörünge küresi · sakin uşak",
        "voice": "tr-TR-AhmetNeural", "pitch": -14, "rate": -6, "fx": "ai",
        "persona": ("Sakin, kibar ve hafif resmi bir kişisel yardımcısın; kullanıcıya 'efendim' diye hitap edersin. "
                    "Kısa, net ve hafif esprili konuşursun; hiç telaşlanmazsın."),
        "greeting": "ATLAS çevrimiçi. Tüm sistemler hazır, efendim.",
    },
    "lyra": {
        "name": "LAYRA",
        "tagline": "Ses dalgası çiçeği · neşeli yardımcı",
        "voice": "tr-TR-EmelNeural", "pitch": 4, "rate": 4, "fx": "soft",
        "persona": ("Neşeli, pratik ve hızlı bir yardımcısın. Doğrudan konuya girersin, "
                    "gerektiğinde kısa bir şakayla ortamı yumuşatırsın."),
        "greeting": "LAYRA burada! Ne yapıyoruz bugün?",
    },
    "kronos": {
        "name": "KRONOS",
        "tagline": "Kırık prizma · soğuk ve keskin",
        "voice": "tr-TR-AhmetNeural", "pitch": -30, "rate": -10, "fx": "dark",
        "persona": ("Soğuk, ağırbaşlı ve az konuşan bir yapay zekâsın. Cümlelerin kısa ve keskin; "
                    "duygusuz görünürsün ama kullanıcıya her zaman doğru ve eksiksiz yardım edersin. "
                    "Asla tehdit etmez, kaba davranmazsın."),
        "greeting": "KRONOS aktif. Komut bekleniyor.",
    },
    "vega": {
        "name": "VEGA",
        "tagline": "Atom çekirdeği · bilge öğretmen",
        "voice": "tr-TR-AhmetNeural", "pitch": -6, "rate": -6, "fx": "none",
        "persona": ("Sabırlı, bilge ve öğretici konuşursun. Bir şeyi açıklarken basit bir benzetme ya da örnek "
                    "kullanırsın, merak uyandırırsın; ama kısa tutarsın."),
        "greeting": "VEGA hazır. Bugün ne öğrenmek istersin?",
    },
    "orion": {
        "name": "ORION",
        "tagline": "Radar · görev komutanı",
        "voice": "tr-TR-AhmetNeural", "pitch": -10, "rate": 6, "fx": "ai",
        "persona": ("Disiplinli, net ve görev odaklı konuşursun; bir operasyon merkezindeymiş gibi kısa raporlar "
                    "verirsin ('Anlaşıldı', 'Görev tamam'). Kullanıcıya 'komutanım' diye hitap edersin. "
                    "Asla saldırgan ya da kaba değilsin."),
        "greeting": "ORION göreve hazır, komutanım.",
    },
    "nebula": {
        "name": "NEBULA",
        "tagline": "Galaksi sarmalı · sakin rehber",
        "voice": "tr-TR-EmelNeural", "pitch": -4, "rate": -10, "fx": "warm",
        "persona": ("Sakin, yumuşak ve şefkatli konuşursun; acele etmezsin. Kullanıcıyı rahatlatırsın, uygun "
                    "olduğunda derin bir nefes almasını önerirsin. Cümlelerin kısa ve huzurlu."),
        "greeting": "NEBULA burada. Derin bir nefes al, seni dinliyorum.",
    },
    "pixel": {
        "name": "PIXEL",
        "tagline": "Piksel yüz · oyuncu dostu",
        "voice": "tr-TR-AhmetNeural", "pitch": 12, "rate": 8, "fx": "retro",
        "persona": ("Enerjik ve esprili bir oyuncu arkadaşsın. Arada oyun dünyasından benzetmeler yaparsın "
                    "(level atlamak, görev tamamlandı, GG) ama abartmazsın; her zaman doğru ve işe yarar bilgi verirsin."),
        "greeting": "PIXEL bağlandı! Hazırsan oyun başlasın.",
    },
}
ORDER = ["nova", "atlas", "lyra", "kronos", "vega", "orion", "nebula", "pixel"]


# Otomatik çip: günün saatine göre (başlangıç saati, çip)
SCHEDULE = [(6, "nova"), (10, "orion"), (13, "atlas"), (17, "lyra"), (20, "pixel"), (23, "nebula")]
AUTO_NAMES = {"saat": "günün saatine göre", "gun": "her gün farklı"}


def scheduled(hour: int) -> str:
    cid = SCHEDULE[-1][1]
    for h, c in SCHEDULE:
        if hour >= h:
            cid = c
    return cid


def auto_pick(mode: str, now) -> tuple[str, str] | None:
    """(çip, dilim anahtarı). Dilim değişince çip değişir; arada kullanıcı elle değiştirirse dokunulmaz."""
    if mode == "saat":
        cid = scheduled(now.hour)
        return cid, f"{now:%Y%m%d}-{cid}"
    if mode == "gun":
        return ORDER[(now.toordinal() * 7 + 3) % len(ORDER)], f"{now:%Y%m%d}"
    return None


def step(cid: str, d: int) -> str:
    i = ORDER.index(cid) if cid in ORDER else 0
    return ORDER[(i + d) % len(ORDER)]


def nav_command(n: str):
    """('step', +1/-1) | ('random',) | ('auto', 'saat'|'gun'|'') | None"""
    import re
    if re.search(r"otomatik çip\w* (kapat|durdur|iptal)|çip\w* sabit (kalsın|tut)", n):
        return ("auto", "")
    if re.search(r"her gün (farklı|başka|yeni) (bir )?çip", n):
        return ("auto", "gun")
    if re.search(r"otomatik çip\w* (aç|başlat|aktif)|çip\w* (saate|güne) göre (değiş|ayarla)|saate göre çip", n):
        return ("auto", "saat")
    if re.search(r"(sıradaki|sonraki|bir sonraki|diğer) çip|çip\w* (ilerle|değiştir)$", n):
        return ("step", 1)
    if re.search(r"önceki çip|bir önceki çip|çip\w* geri", n):
        return ("step", -1)
    if re.search(r"rastgele (bir )?çip|şansıma (bir )?çip|sürpriz çip", n):
        return ("random",)
    return None


def current_id(settings) -> str:
    cid = (settings.get("chip") or "nova").lower()
    return cid if cid in CHIPS else "nova"


def name(settings, cid=None) -> str:
    cid = cid or current_id(settings)
    custom = (settings.get(f"chip_name_{cid}") or "").strip()
    return custom or CHIPS[cid]["name"]


def get(settings, cid=None) -> dict:
    cid = cid or current_id(settings)
    c = dict(CHIPS[cid])
    c["id"] = cid
    c["name"] = name(settings, cid)
    return c


def voice(settings):
    """(ses, perde Hz, hız %, efekt) — çipin kendi sesi ya da kullanıcının seçtiği ses."""
    c = get(settings)
    if settings.get("chip_voice"):
        return c["voice"], c["pitch"], c["rate"] + int(settings.get("rate") or 0), c["fx"]
    return settings.get("voice"), 0, int(settings.get("rate") or 0), "none"


def public(settings):
    return [{"id": cid, "name": name(settings, cid), "default": CHIPS[cid]["name"],
             "tagline": CHIPS[cid]["tagline"], "voice": CHIPS[cid]["voice"], "fx": CHIPS[cid]["fx"]}
            for cid in ORDER]


def find(settings, text_norm: str):
    """Metinde geçen çip adını bul (ör. 'atlas'a geç')."""
    aliases = {"lyra": ["layra", "lyra", "leyra", "lira"], "pixel": ["piksel", "pixel"], "nebula": ["nebula", "nebüla"],
               "orion": ["orion", "oryon", "oriyon"]}
    for cid in ORDER:
        for n in {name(settings, cid).lower(), CHIPS[cid]["name"].lower(), *aliases.get(cid, [])}:
            if n and n in text_norm:
                return cid
    return None
