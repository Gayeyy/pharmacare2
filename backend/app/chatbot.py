"""
PharmaCare Sohbet Asistanı (chatbot) motoru.

Akış:
    1. Kullanıcının sorusu Türkçe anahtar kelimelerle niyet bazında
       sınıflandırılır (etkileşim kontrolü, kullanım / aç-tok / beslenme,
       yan etki, genel bilgi, selamlama, ilaç listesi...).
    2. Yerel ilaç kataloğu (drug_data.DRUGS) ve etkileşim kural motoru
       (drug_data.find_interactions) ile kural tabanlı Türkçe yanıt üretilir.
       Bu yerel yanıt, yapay zekâya "referans bilgi" olarak verilir.
    3. allow_external True ise ücretsiz LLM zinciri (llm_chain) denir:
       groq → openrouter → zai → cloudflare → sambanova → custom →
       pollinations; hiçbiri yanıt vermezse yerel yanıt sorunsuz döner.
       allow_external False/eksikse hiçbir dış çağrı yapılmaz.
    4. Üretilen her yanıt bilgilendirme amaçlı olduğunu ve hekim / eczacı
       danışması gerektiğini açıkça belirtir.
"""

import logging
import re

from . import llm_chain
from .drug_data import (
    DRUGS,
    interaction_report,
    normalize_name,
    resolve_drug_key,
)

logger = logging.getLogger(__name__)

# Her yanıtın sonuna eklenen sabit uyarı. Metinlerde emoji kullanılmaz: yanıtlar
# hem ekranda okunur hem sesli okunur.
DISCLAIMER = (
    "Bu yanıt yalnızca bilgilendirme amaçlıdır; teşhis ve tedavi için "
    "doktorunuza veya eczacınıza danışın."
)

# Arayüzdeki hızlı soru önerileri
SUGGESTIONS = [
    "İlaçlarımda etkileşim var mı?",
    "Taranan ilacı nasıl kullanmalıyım?",
    "Taranan ilacı yemekle alsam sorun olur mu?",
    "Taranan ilacın yan etkileri neler?",
]

# Niyet tespiti için anahtar kelimeler (normalize edilmiş halleriyle:
# ç->c, ğ->g, ı->i, ö->o, ş->s, ü->u)
_GREETING_WORDS = ("merhaba", "selam", "gunaydin", "iyi gunler", "nasilsin", "naber")
# Açık etkileşim soruları: her zaman etkileşim niyetine gider (ayrıca mesajda
# iki+ ilaç adının geçmesi de etkileşim niyeti sayılır — routing bölümünde).
_EXPLICIT_INTERACTION_WORDS = (
    "etkilesim",
    "cakisa",
    "cakisir",
    "zararli",
    "ayni anda",
)
# "Birlikte alsam ne olur / sakıncası var mı" gibi YUMUŞAK ifadeler bağlama göre
# yönlendirilir: çok ilaçlı listede etkileşim kontrolü, tek ilaç bağlamında ise
# yemekle/besinle alma (food) niyetine gider.
_SOFT_TAKE_TOGETHER_WORDS = (
    "birlikte al",
    "birlikte ic",
    "birlikte kullan",
    "sakincasi",
)
_USAGE_WORDS = (
    "nasil kullan",
    "nasil al",
    "ne zaman al",
    "ne zaman icilir",
    "kac mg",
    "kac tane",
    "doz",
    "kullanim",
)
# Yemekle / besinle alma soruları ("yemekle aldım sorun olur mu", "tok içtim",
# "aç içtim", "sütle içilir mi", "alkolle kullanılır mı"...). Bu niyet, kullanım
# sorusundan AYRI ele alınır: yanıtın ilk cümlesi doğrudan besin sorusunun
# cevabıdır (bkz. _food_reply).
_FOOD_WORDS = (
    "yemekle",
    "yemek",
    "tok",
    "ac karnina",
    "ac ictim",
    "ac mi al",
    "ac mi ic",
    "sut",
    "yogurt",
    "peynir",
    "kahve",
    "cay",
    "greyfurt",
    "alkol",
    "besin",
)
# "toksik"/"zehirle" soruları yan etki niyetine gitsin ("tok" besin lafının
# "toksik" kelimesine yanlış eşleşmesi zincir sırasıyla engellenir; ayrıca
# "doz aşımı sorun olur mu" gibi sorular kullanım niyeti tarafından önce yakalanır)
_SIDE_EFFECT_WORDS = ("yan etki", "yan etkisi", "zararlari", "toksik", "zehirl")
_INFO_WORDS = ("ne icin", "ne ise yarar", "neden kullan", "etken madde", "nedir", "hakkinda")
_MY_DRUGS_WORDS = ("ilaclarim", "listem", "kullandigim ilaclar")


# ---------------------------------------------------------------------------
# Yardımcılar
# ---------------------------------------------------------------------------

def _find_drug_mentions(m: str) -> list:
    """Normalize edilmiş metinde geçen katalog ilaçlarının anahtarlarını bulur.

    Önce marka adlarına bakılır (daha keskin); marka yakalanamazsa etken
    maddeler denenir (ör. 'doksisiklin' -> Tetradox).
    """
    brand_hits: list[str] = []
    ingredient_hits: list[str] = []
    for key, drug in DRUGS.items():
        if normalize_name(drug["brand"]) in m:
            brand_hits.append(key)
    if not brand_hits:
        for key, drug in DRUGS.items():
            for part in drug["active_ingredient"].split("+"):
                if part.strip() and normalize_name(part) in m:
                    ingredient_hits.append(key)
                    break
    return brand_hits or ingredient_hits


def _catalog_names(limit: int = 10) -> str:
    """Katalogdaki ilaç adlarını virgüllü metin olarak döndürür."""
    names = [drug["brand"] for drug in DRUGS.values()]
    if len(names) <= limit:
        return ", ".join(names)
    return ", ".join(names[:limit]) + " ve diğerleri"


def _scanned_drug_record(scanned_drug) -> dict | None:
    """scanned_drug sözlüğünden katalog kaydını çözmeye çalışır.

    Katalogda karşılığı varsa tam kayıt (etkileşim listeleriyle birlikte)
    kullanılır; yoksa ham sözlük drug şemasına benzetilerek döndürülür.
    """
    if not isinstance(scanned_drug, dict):
        return None
    brand = str(scanned_drug.get("brand") or "").strip()
    if not brand:
        return None
    key = resolve_drug_key(brand)
    if key:
        return DRUGS[key]
    return {
        "brand": brand,
        "active_ingredient": str(scanned_drug.get("active_ingredient") or "Bilinmiyor"),
        "category": str(scanned_drug.get("category") or ""),
        "usage": str(scanned_drug.get("usage") or "Kullanım bilgisi bulunamadı."),
        "side_effects": list(scanned_drug.get("side_effects") or []),
        "interacts_with": list(scanned_drug.get("interacts_with") or []),
    }


# ---------------------------------------------------------------------------
# Kural tabanlı yanıt üreticiler (yerel)
# ---------------------------------------------------------------------------

def _greeting_reply(current_drugs: list) -> str:
    reply = (
        "Merhaba, ben PharmaCare asistanıyım. İlaçlarınız hakkında bilgi "
        "verebilir, etkileşim risklerini kontrol edebilir ve taranan ilacın "
        "kullanımını açıklayabilirim."
    )
    if current_drugs:
        reply += f" Şu anda {len(current_drugs)} ilaç kullanıyorsunuz."
    reply += " Size nasıl yardımcı olabilirim?"
    return reply


def _interaction_reply(drugs_to_check: list) -> str:
    if not drugs_to_check:
        return (
            "Etkileşim kontrolü için en az iki ilaç gerekir. İlaçlarınızı "
            "'Etkileşim Kontrolü' sayfasından ekleyebilir ya da bana şöyle "
            "yazabilirsiniz: 'Parol ve Coraspin birlikte alınır mı?'"
        )
    # Kapsam raporu: etkileşim verisi olmayan ilaçlar (uncovered) için
    # "etkileşim yok" denmez; kontrol edilemediği açıkça söylenir.
    report = interaction_report(drugs_to_check)
    resolved, interactions = report["resolved"], report["interactions"]
    names = ", ".join(label for label, _, _ in resolved)
    uncovered_note = ""
    if report["uncovered"]:
        uncovered_note = (
            "Şu ilaçların etkileşim verisi bulunmadığı için kontrol edilemedi: "
            + ", ".join(report["uncovered"]) + "."
        )
    if not interactions:
        return (
            f"Kontrol edilen ilaçlar: {names}. Aralarında bilinen tehlikeli bir "
            "etkileşim bulunamadı. Yine de birlikte kullanmaya başlamadan önce "
            "eczacınıza veya doktorunuza danışmanız önerilir."
            + (f" {uncovered_note}" if uncovered_note else "")
        )
    dangerous = [i for i in interactions if i["severity"] == "major"]
    moderate = [i for i in interactions if i["severity"] == "moderate"]
    minor = [i for i in interactions if i["severity"] == "minor"]
    lines = [f"Kontrol edilen ilaçlar: {names}."]
    # Uyarı sayımı arayüzle aynı tanımdır: yalnız "Ciddi" ve "Önemli" uyarıdır;
    # "Bilgi" düzeyi (bilinen önemli etkileşim yok) uyarı gibi sunulmaz.
    warning_count = len(dangerous) + len(moderate)
    if warning_count:
        lines.append(
            f"Dikkat: {warning_count} uyarı düzeyinde etkileşim bulundu "
            f"({len(dangerous)} ciddi, {len(moderate)} önemli"
            + (f"; ayrıca {len(minor)} bilgi kaydı" if minor else "")
            + "):"
        )
    else:
        lines.append(
            "Uyarı düzeyinde etkileşim bulunamadı. Bilgi amaçlı kayıtlar:"
        )
    for i in interactions:
        label = {"major": "Ciddi", "moderate": "Önemli", "minor": "Bilgi"}.get(
            i["severity"], "Önemli"
        )
        lines.append(f"{label}: {i['drug_a']} + {i['drug_b']}: {i['message']}")
    if uncovered_note:
        lines.append(uncovered_note)
    return "\n".join(lines)


def _food_note(drug) -> str | None:
    """Kullanım metnindeki aç-tok / süt-mineral / alkol / güneş uyarılarını özetler.

    Örn. Tetradox (doksisiklin) için süt, kalsiyum ve demirin emilimi bozulduğu
    uyarısı tek okunur cümlede vurgulanır; kullanıcı kolayca görür.
    """
    text = (drug.get("usage") or "").lower()
    if not text:
        return None

    # "Açken veya tokken alınabilir" gibi her iki durumun da uygun olduğu ilaçlar
    if ("açken" in text and "tok" in text) or "aç veya tok" in text:
        return (
            "Bu ilaç açken de tokken de alınabilir; yiyeceklerle birlikte "
            "olması şart değildir."
        )

    sentences = []
    if any(w in text for w in ("süt", "kalsiyum", "demir", "antasit")):
        sentences.append(
            "Süt, kalsiyum/demir içeren besinler ve antasitler bu ilacın emilimini "
            "azaltabilir; bu tür ürünlerle en az 2-3 saat arayla alın."
        )
    if "k vitamini" in text or "yeşil yapraklı" in text:
        sentences.append(
            "K vitamini içeren yeşil yapraklı besinlerde ani artış/azalış yapmayın; "
            "kan sulandırıcı etkinin dengesi bozulabilir."
        )
    if "aç karnına" in text or "açken" in text:
        sentences.append("Aç karnına alınması önerilir.")
    if "yemekle" in text or "tok" in text:
        sentences.append("Yemekle birlikte alınması mide rahatsızlığını azaltır.")
    if "güneş" in text:
        sentences.append("Tedavi süresince güneşten korunmanız önerilir.")
    if "alkol" in text:
        sentences.append("Alkol ile birlikte kullanmayın.")
    if not sentences:
        return None
    return " ".join(sentences)


def _food_quote(usage: str) -> str | None:
    """Kullanım talimatındaki aç-tok / besinle ilgili cümleleri alıntılar.

    Talimat cümlelere ayrılır; besin anahtar kelimeleri içeren cümleler tek
    alıntı metni olarak birleştirilir. Hiçbiri yoksa None döner — bu durumda
    uydurma yapılmadan "kayıt yok" yanıtı verilir.
    """
    if not usage:
        return None
    keys = (
        "aç karnına",
        "açken",
        "aç veya tok",
        "tok",
        "yemek",
        "süt",
        "kalsiyum",
        "demir",
        "antasit",
        "magnezyum",
        "k vitamini",
        "yeşil yapraklı",
        "alkol",
        "greyfurt",
    )
    sentences = re.split(r"(?<=[.!?])\s+", usage)
    hits = [s.strip() for s in sentences if any(k in s.lower() for k in keys)]
    return " ".join(hits) if hits else None


def _food_reply(drug: dict | None, current_drugs: list | None = None) -> str:
    """'Yemekle / besinle alsam sorun olur mu?' sorusuna doğrudan yanıt verir.

    İlk cümle ilacın uzun tanıtımı değil, sorulan sorunun net cevabıdır:
      - Doksisiklin / Tetradox: yemek mide hassasiyetini azaltabilir; ancak
        süt, yoğurt, peynir (kalsiyum), demir ve magnezyum/antasit içeren
        ürünler emilimi düşürür — en az 2 saat ara gerekir.
      - Diğer ilaçlar: talimattaki aç-tok / besin ifadesi birebir alıntılanır.
      - Talimatta hiçbir kayıt yoksa uydurma yapılmadan "özel kayıt bulunmuyor"
        denir ve prospektüs / eczacı / doktor teyidi önerilir.
    """
    if not drug:
        if current_drugs:
            return (
                "Kullandığınız ilaçlar: "
                + ", ".join(current_drugs)
                + ". Hangisinin yemekle/besinle alınmasını soruyorsanız ilacın "
                "adını yazın (örn. 'Tetradox'u yemekle alsam sorun olur mu?')."
            )
        return (
            "Hangi ilacı aldığınızı belirtirseniz veya önce bir ilaç tarayıp/listeye "
            "eklerseniz daha net bilgi verebilirim. Örnek sorular: 'Tetradox'u "
            "yemekle alsam sorun olur mu?', 'Parol aç mı tok mı alınır?' "
            "Katalogdaki ilaçlar: "
            + _catalog_names()
        )

    brand = drug["brand"]
    ingredient = normalize_name(str(drug.get("active_ingredient") or ""))
    usage = str(drug.get("usage") or "")

    # 1) Doksisiklin / Tetradox: besin-emilim etkileşimi bilinen özel durum
    if "doksisiklin" in ingredient or normalize_name(brand) == "tetradox":
        return (
            f"{brand} yemekle birlikte alınabilir; yemek mide hassasiyetini "
            "azaltmaya yardımcı olabilir. Ancak süt, yoğurt, peynir gibi "
            "kalsiyum içeren besinler, demir preparatları ve magnezyum/antasit "
            "içeren ürünlerle birlikte alındığında emilimi belirgin şekilde "
            "düşebilir — bu tür ürünlerle arasında en az 2 saat olmalıdır."
        )

    # 2) Talimatta açık aç-tok / besin ifadesi varsa doğrudan alıntıla
    quote = _food_quote(usage)
    if quote:
        text = usage.lower()
        has_ac = "aç karnına" in text or "açken" in text
        has_tok = "tok" in text or "yemekle" in text
        has_mineral = any(
            k in text for k in ("süt", "kalsiyum", "demir", "antasit", "magnezyum")
        )
        if has_ac and has_tok:
            verdict = f"{brand} açken de tokken de alınabilir."
        elif has_ac:
            verdict = f"{brand} talimata göre aç karnına alınması öneriliyor."
        elif has_mineral:
            verdict = f"{brand} bazı besin ve ürünlerle emilim sorunu olabilir."
        elif has_tok:
            verdict = f"{brand} yemekle birlikte alınması öneriliyor."
        elif "k vitamini" in text or "yeşil yapraklı" in text:
            verdict = f"{brand} ile bazı besinlerde ani değişiklik yapılmamalı."
        elif "alkol" in text:
            verdict = f"{brand} alkolle birlikte kullanılmamalı."
        else:
            verdict = f"{brand} talimatında yemekle/besinle ilgili ifade geçiyor:"
        return f'{verdict}\nTalimattaki ilgili ifade: "{quote}"'

    # 3) Talimatta besinle ilgili kayıt yoksa: uydurma yapmadan dürüstçe bildir
    return (
        f"Katalogda {brand} için yemekle/besinlerle alınmasına dair özel bir "
        "kayıt bulunmuyor; bu konuda tahmin yürütmek istemem. İlacın "
        "prospektüsündeki kullanım talimatını okuyun ve kesin bilgi için "
        "eczacınıza veya doktorunuza danışın."
    )


def _usage_reply(drug: dict | None, current_drugs: list | None = None) -> str:
    """Kullanım / aç-tok bilgisini anlaşılır şekilde özetler.

    İlaç çözümlenemezse: kullanıcıda ilaç listesi varsa hangisini sorduğunu
    sorar; hiçbir bağlam yoksa ilaç adı yazmasını veya önce tarama/listeye
    ekleme yapmasını isteyen açıklayıcı yanıt döner.
    """
    if not drug:
        if current_drugs:
            return (
                "Kullandığınız ilaçlar: " + ", ".join(current_drugs) + ". Hangisinin "
                "kullanımını öğrenmek istediğinizi belirtirseniz (örn. 'Tetradox "
                "nasıl kullanılır?') net bilgi verebilirim."
            )
        return (
            "Hangi ilacı aldığınızı belirtirseniz veya önce bir ilaç tarayıp/listeye "
            "eklerseniz daha net bilgi verebilirim. Örnek sorular: 'Tetradox nasıl "
            "kullanılır?', 'Parol aç mı tok mu alınır?' Katalogdaki ilaçlar: "
            + _catalog_names()
        )
    lines = [
        f"{drug['brand']} ({drug['active_ingredient']}) şu şekilde kullanılır:",
        drug["usage"],
    ]
    note = _food_note(drug)
    if note:
        lines.append(note)
    return "\n".join(lines)


def _side_effects_reply(drug: dict | None) -> str:
    if not drug:
        return (
            "Hangi ilacın yan etkilerini öğrenmek istediğinizi anlayamadım. İlaç "
            "adını yazabilir (örn. 'Parol'un yan etkileri neler?') ya da 'İlaç "
            "Tara' sayfasından bir kutu tarayabilirsiniz. Katalogdaki ilaçlar: "
            + _catalog_names()
        )
    effects = ", ".join(drug["side_effects"]) if drug["side_effects"] else "kayıtlı yan etki bilgisi yok"
    return (
        f"{drug['brand']} ({drug['active_ingredient']}) olası yan etkileri: {effects}. "
        "Bu etkilerden biri şiddetliyse veya uzun sürüyorsa vakit kaybetmeden "
        "doktorunuza başvurun."
    )


def _info_reply(drug: dict | None) -> str:
    if not drug:
        return _fallback_reply()
    return (
        f"{drug['brand']}, {drug['category'] or 'katalogda kayıtlı'} sınıfında bir "
        f"ilaçtır. Etken maddesi: {drug['active_ingredient']}. {drug['usage']}"
    )


def _my_drugs_reply(current_drugs: list) -> str:
    if not current_drugs:
        return (
            "İlaç listeniz şu anda boş. 'Etkileşim Kontrolü' sayfasından veya "
            "'İlaç Tara' ile taranan ilacı ekleyerek listenizi oluşturabilirsiniz."
        )
    return (
        f"Kullanmakta olduğunuz ilaçlar: {', '.join(current_drugs)}. İsterseniz "
        "'İlaçlarımda etkileşim var mı?' diyerek aralarındaki etkileşimleri "
        "kontrol edebilirim."
    )


def _fallback_reply() -> str:
    return (
        "Sorunuzu tam olarak anlayamadım. Size şu konularda yardımcı olabilirim:\n"
        "• İlaçlarınız arasındaki etkileşimleri kontrol etme ('İlaçlarımda etkileşim var mı?')\n"
        "• Taranan ilacın kullanımını açıklama ('Taranan ilacı nasıl kullanmalıyım?')\n"
        "• Bir ilacın yan etkileri ve ne için kullanıldığı ('Parol nedir?')\n"
        f"Katalogdaki ilaçlar: {_catalog_names()}"
    )


# ---------------------------------------------------------------------------
# İsteğe bağlı LLM zinciri üzerinden zenginleştirme
# ---------------------------------------------------------------------------

def _llm_answer(message: str, current_drugs: list, scanned: dict | None, local_reply: str):
    """Ücretsiz LLM zincirinden yanıt almaya çalışır (llm_chain).

    Yerel kural tabanlı yanıt modele "referans bilgi" olarak verilir; model
    yalnız bu bilgiyi temel alarak yanıtı yazar. Zincirde çalışan kaynak yoksa
    ya da hiçbiri yanıt vermezse (None, "local", None) döner.
    """
    if not llm_chain.external_enabled():
        return None, "local", None

    context_lines = []
    if current_drugs:
        context_lines.append("- Kullanıcının mevcut ilaçları: " + ", ".join(current_drugs))
    if scanned:
        context_lines.append(
            f"- Son taranan ilaç: {scanned['brand']} ({scanned['active_ingredient']})"
        )
    context = "\n".join(context_lines) if context_lines else "- Bağlam bilgisi yok."

    user_prompt = (
        f"Kullanıcının sorusu: {message}\n\n"
        f"Bağlam:\n{context}\n\n"
        "Kural tabanlı yerel yanıt (doğru kabul edilecek referans bilgi; "
        "yalnız buna dayan):\n"
        f"{local_reply}\n\n"
        "Bu soruya kısa ve anlaşılır bir Türkçe yanıt ver. Referans bilgi "
        "soruyu karşılamıyorsa bilemediğini söyle ve hekime ya da eczacıya "
        "yönlendir; tahmin yürütme."
    )

    text, source, model = llm_chain.answer(llm_chain.SYSTEM_PROMPT, user_prompt)
    if not (text or "").strip():
        # Zincirdeki hiçbir kaynak yanıt vermedi: yerel yanıt kullanılır.
        return None, "local", None
    return text, source, model


# ---------------------------------------------------------------------------
# Ana giriş noktası
# ---------------------------------------------------------------------------

def _generate_response_impl(message, current_drugs=None, scanned_drug=None,
                            allow_external: bool = False) -> dict:
    """
    Türkçe soruya yanıt üretir. Yerel katalog + kural motoru her zaman bir
    yanıt hazırlar; allow_external True ise ücretsiz LLM zinciri bu yanıtı
    "referans bilgi" olarak alıp yanıtı yazar. Zincirdeki hiçbir kaynak
    çalışmazsa yerel yanıt döner.

    Parametreler:
        message        : Kullanıcının sorusu (str)
        current_drugs  : Kullanıcının mevcut ilaç listesi (list[str] | None)
        scanned_drug   : Son taranan ilaç kaydı (dict | None)
        allow_external : False/eksikse hiçbir dış çağrı yapılmaz (source=local)

    Dönen sözlük:
        reply       : Türkçe yanıt metni (uyarı cümlesi dahil)
        intent      : Tespit edilen niyet
        source      : "local" ya da etkin sağlayıcı adı
                      (groq|openrouter|zai|cloudflare|sambanova|custom|pollinations)
        model       : Sağlayıcının model adı; yerel yanıt için None
        suggestions : Arayüzdeki hızlı soru önerileri
        disclaimer  : Bilgilendirme uyarısının sabit metni
    """
    message = str(message or "").strip()
    current_drugs = [str(d).strip() for d in (current_drugs or []) if str(d).strip()]
    scanned = _scanned_drug_record(scanned_drug)

    m = normalize_name(message)
    mentioned = _find_drug_mentions(m) if m else []
    intent = "fallback"
    local_reply = _fallback_reply()

    # "Birlikte alsam ne olur / sakıncası var mı" tarzı yumuşak ifadeler birden
    # fazla ilaç bağlamı varsa etkileşim kontrolü, aksi hâlde besin/uygunluk
    # sorusu (food) olarak yorumlanır.
    soft_together = any(w in m for w in _SOFT_TAKE_TOGETHER_WORDS)
    multi_drug = len(mentioned) >= 2 or len(current_drugs) >= 2

    def pick_drug():
        if mentioned:
            return DRUGS[mentioned[0]]
        if scanned:
            return scanned
        # Listede tek ilaç varsa soru büyük olasılıkla onunla ilgili
        if len(current_drugs) == 1:
            key = resolve_drug_key(current_drugs[0])
            if key:
                return DRUGS[key]
        return None

    if not m:
        intent = "empty"
        local_reply = "Sorunuzu okuyamadım. Lütfen tekrar yazar mısınız?"
    elif (
        any(w in m for w in _GREETING_WORDS)
        and len(m) <= 30
        and not mentioned
    ):
        intent = "greeting"
        local_reply = _greeting_reply(current_drugs)
    elif (
        any(w in m for w in _EXPLICIT_INTERACTION_WORDS)
        or (soft_together and multi_drug)
    ):
        intent = "interaction"
        if len(mentioned) >= 2:
            drugs_to_check = [DRUGS[k]["brand"] for k in mentioned]
        elif mentioned and current_drugs:
            # Tek ilaç adı geçti ama listede başka ilaçlar da var: hepsini
            # birlikte kontrol et (ör. "Tetradox'u birlikte alsam ne olur?")
            drugs_to_check = [DRUGS[mentioned[0]]["brand"]] + list(current_drugs)
        else:
            drugs_to_check = list(current_drugs)
        # Aynı ilaç iki kez verilmesin (hem soruda hem listede geçiyorsa)
        seen_keys = set()
        unique_drugs = []
        for name in drugs_to_check:
            key = normalize_name(name)
            if key not in seen_keys:
                seen_keys.add(key)
                unique_drugs.append(name)
        local_reply = _interaction_reply(unique_drugs)
    elif any(w in m for w in _SIDE_EFFECT_WORDS):
        intent = "side_effects"
        local_reply = _side_effects_reply(pick_drug())
    elif any(w in m for w in _USAGE_WORDS):
        intent = "usage"
        local_reply = _usage_reply(pick_drug(), current_drugs)
    elif any(w in m for w in _FOOD_WORDS) or soft_together:
        intent = "food"
        local_reply = _food_reply(pick_drug(), current_drugs)
    elif any(w in m for w in _MY_DRUGS_WORDS):
        intent = "my_drugs"
        local_reply = _my_drugs_reply(current_drugs)
    elif mentioned or any(w in m for w in _INFO_WORDS):
        intent = "info"
        local_reply = _info_reply(pick_drug())

    llm_text, source, model = _llm_answer(message, current_drugs, scanned, local_reply) \
        if allow_external else (None, "local", None)
    reply = (llm_text or local_reply).strip()
    if not reply:  # her koşulda görünür bir yanıt garantile
        reply = _fallback_reply()
        source = "local"
        model = None
    if DISCLAIMER not in reply:
        reply = f"{reply}\n\n{DISCLAIMER}"

    return {
        "reply": reply,
        "intent": intent,
        "source": source,
        "model": model,
        "suggestions": SUGGESTIONS,
        "disclaimer": DISCLAIMER,
    }


def generate_response(message, current_drugs=None, scanned_drug=None,
                      allow_external: bool = False) -> dict:
    """
    Türkçe soruya yanıt üretir — her zaman geçerli bir yanıt sözlüğü döndürür.

    Yerel katalog + kural motoru her zaman bir yanıt hazırlar; allow_external
    True ise ücretsiz LLM zinciri denir, hiçbir kaynak yanıt vermezse yerel
    yanıt döner. Üretim sırasında hiçbir istisna (opsiyonel LLM çağrısı dâhil)
    boş/hatalı yanıt dönmesine yol açmaz: beklenmeyen bir hata olursa
    kullanıcının göreceği açıklayıcı bir yerel yanıt kartı üretilir.
    """
    try:
        return _generate_response_impl(message, current_drugs, scanned_drug, allow_external)
    except Exception:  # noqa: BLE001
        logger.exception("Sohbet yanıtı üretilirken beklenmeyen hata oluştu.")
        return {
            "reply": (
                "Üzgünüm, sorunuzu işlerken beklenmeyen bir sorun oluştu. Lütfen tekrar "
                "deneyin ya da sorunuzu daha basit bir şekilde yazın.\n\n" + DISCLAIMER
            ),
            "intent": "error",
            "source": "local",
            "model": None,
            "suggestions": SUGGESTIONS,
            "disclaimer": DISCLAIMER,
        }
