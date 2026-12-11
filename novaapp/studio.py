"""Sosyal medya stüdyosu: yapay zekâ paylaşım görselinin tarifini (başlık, renkler, şablon),
paylaşım açıklamasını ve etiketleri hazırlar; arayüz (web/studio.js) görseli çizer.
Haftalık içerik planı da çıkarır."""

import json
import re

SYSTEM = (
    "Sen NOVA'nın sosyal medya tasarımcısı ve metin yazarısın. İstenen paylaşım için çarpıcı bir görsel tasarım "
    "tarifi ve paylaşım metni hazırlarsın. YALNIZCA geçerli JSON döndür; açıklama ya da markdown yazma.\n"
    'Biçim: {"headline": "görseldeki ana başlık (en fazla 7 kelime)", "sub": "kısa alt metin (en fazla 18 kelime, '
    'yoksa boş)", "cta": "eylem çağrısı, ör. Hemen sipariş ver (en fazla 4 kelime, yoksa boş)", "badge": "küçük '
    'etiket, ör. YENİ, %20 İNDİRİM (yoksa boş)", "emoji": "başlığa uyan tek emoji ya da boş", "template": '
    '"gradient | bold | minimal | split | quote | sale", "palette": {"bg": "#rrggbb", "bg2": "#rrggbb", '
    '"accent": "#rrggbb", "text": "#rrggbb"}, "caption": "paylaşım açıklaması: 2-5 kısa cümle, doğal ve samimi, '
    'uygun yerlerde emoji, sonunda eylem çağrısı", "hashtags": ["8-15 etiket, # olmadan, Türkçe ve konuya özel"]}\n'
    "Kurallar: Kullanıcı Türkçe yazdıysa Türkçe yaz. Konuya ve markanın havasına uyan, birbiriyle uyumlu, okunaklı "
    "renkler seç (yazı ile arka plan arasında güçlü kontrast). Kampanya/indirim için sale, söz/alıntı için quote, "
    "ürün tanıtımı için split ya da bold, duyuru için gradient, şık ve sakin işler için minimal seç. "
    "Gerçek olmayan fiyat, tarih, telefon ya da iddia uydurma; kullanıcı vermediyse yazma."
)

PLAN_SYSTEM = (
    "Sen NOVA'nın sosyal medya stratejistisin. Verilen konu ya da marka için 7 günlük, uygulanabilir bir içerik planı "
    "hazırlarsın. YALNIZCA geçerli JSON döndür.\n"
    'Biçim: {"title": "plan başlığı", "days": [{"day": "Pazartesi", "format": "post | story | reels | youtube", '
    '"idea": "paylaşım fikri, 1-2 cümle", "headline": "görsel başlığı önerisi (en fazla 7 kelime)", '
    '"time": "önerilen saat, ör. 19:30"}]}\n'
    "Kurallar: Günleri çeşitlendir (tanıtım, eğitici, kamera arkası, soru/etkileşim, müşteri yorumu isteği, kampanya, "
    "eğlence). Türkiye'de etkileşimin yüksek olduğu saatleri öner. Gerçek olmayan fiyat ya da iddia uydurma."
)

FORMATS = ("post", "tall", "story", "thumb")

_VERB = r"(?:tasarla|tasarım yap|hazırla|oluştur|yap|çiz|üret)\w*"
_KIND = (r"(?:sosyal medya |instagram |insta |facebook |linkedin |x |twitter |tiktok )?"
         r"(?:paylaşım\w*|gönderi\w*|post\w*|hikaye\w*|hikâye\w*|story|afiş\w*|görsel\w*|tasarım\w*|"
         r"youtube kapağ\w*|kapak (?:resmi|görseli)\w*|reklam görsel\w*)")
_DESIGN = [
    re.compile(rf"^(?:bana |bir )*(.+?)\s+(?:için|hakkında|konulu)\s+(?:bir\s+)?{_KIND}\s+{_VERB}$"),
    re.compile(rf"^(?:bana |bir )*{_KIND}\s+{_VERB}\s*[:,]?\s+(.+)$"),
    re.compile(rf"^(?:bana |bir )*(.+?)\s+{_KIND}\s+{_VERB}$"),
]
_PLAN = re.compile(r"(içerik|paylaşım) plan\w* (hazırla|yap|oluştur|çıkar)|(haftalık|aylık|7 günlük) (içerik|paylaşım) plan")
_PLAN_TOPIC = re.compile(r"^(?:bana |bir )*(.+?)\s+(?:için|hakkında)\s+(?:bir\s+)?(?:haftalık\s+|aylık\s+)?(?:içerik|paylaşım)")
_EDIT = re.compile(r"^(?:tasarımı|tasarımda|tasarıma|görseli|paylaşımı)\s+(.+)$")


def fmt_of(n: str) -> str:
    if re.search(r"hikaye|hikâye|story|reels", n):
        return "story"
    if re.search(r"youtube|kapak|thumbnail", n):
        return "thumb"
    if "dikey" in n:
        return "tall"
    return "post"


def command(n: str):
    """('design', konu, format) | ('edit', istek, None) | ('plan', konu, None) | ('save',) | None"""
    n = re.sub(r"\s+", " ", n or "").strip(" .!?")
    if re.search(r"^(tasarımı|görseli|paylaşımı) (kaydet|indir)", n):
        return ("save",)
    if _PLAN.search(n):
        m = _PLAN_TOPIC.match(n)
        return ("plan", re.sub(r"^(haftalık|aylık)\s+", "", m.group(1)) if m else "", None)
    for r in _DESIGN:
        m = r.match(n)
        if m and len(m.group(1)) >= 2:
            return ("design", re.sub(r"^(bana|bir)\s+", "", m.group(1)), fmt_of(n))
    m = _EDIT.match(n)
    if m and not re.search(r"(kaydet|kapat|indir|sil)", m.group(1)):
        return ("edit", m.group(1), None)
    return None


def prompt_design(topic: str, fmt: str) -> str:
    where = {"story": "Instagram hikâyesi / Reels kapağı (dikey 9:16)", "thumb": "YouTube kapak görseli (16:9, kısa ve "
             "çok dikkat çekici başlık)", "tall": "Instagram dikey gönderi (4:5)"}.get(fmt, "Instagram gönderisi (kare)")
    return f"Paylaşım türü: {where}.\nKonu: {topic}"


def prompt_edit(design: dict, instruction: str) -> str:
    return ("Mevcut tasarım:\n" + json.dumps(design, ensure_ascii=False) +
            f"\n\nİstek: {instruction}\n\nGüncellenmiş tasarımın TAMAMINI aynı JSON biçiminde döndür.")


def prompt_plan(topic: str) -> str:
    return f"Konu / marka: {topic or 'kişisel marka, teknoloji ve günlük paylaşımlar'}. 7 günlük içerik planı hazırla."


def parse_json(text: str) -> dict:
    t = re.sub(r"^```(?:json)?\s*|\s*```$", "", (text or "").strip())
    a, b = t.find("{"), t.rfind("}")
    if a < 0 or b <= a:
        raise ValueError("JSON bulunamadı")
    data = json.loads(t[a:b + 1])
    if not isinstance(data, dict):
        raise ValueError("Beklenmeyen yanıt")
    return data


def check_design(d: dict) -> dict:
    if not str(d.get("headline") or "").strip():
        raise ValueError("Başlık yok")
    return d


def check_plan(d: dict) -> dict:
    days = [x for x in (d.get("days") or []) if isinstance(x, dict) and x.get("idea")][:7]
    if not days:
        raise ValueError("Plan boş")
    return {"title": str(d.get("title") or "Haftalık içerik planı")[:80], "days": days}
