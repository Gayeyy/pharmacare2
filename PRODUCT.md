# Product

<!-- impeccable:product-schema 1 -->

Kaynaklar: `docs/superpowers/specs/2026-12-05-pharmacare-guncelleme-design.md` (onaylı tasarım
kararları), `docs/api-contract.md`, mevcut kod. Doğrudan doğrulanmamış bilgiler "(çıkarsama)"
olarak işaretli. Görsel dünya buraya yazılmaz; o `DESIGN.md`'nin işidir.

## Platform

web

## Users

- **Birincil kullanıcı:** düzenli ilaç kullanan kişi ve onun adına ilaç takibi yapan yakını.
  Elinde ilaç kutusu ya da ilaç listesi var; işi ilacı tanımak, doz planını izlemek, birlikte
  alınmayacak ilaçları öğrenmek, gerekirse ilacı bulabileceği eczaneye ulaşmak.
- **Yaşlı ve görme zorluğu çeken kullanıcı** (çıkarsama: sesli okuma, "büyük yazı" modu ve
  posterdeki hedef kitleden). Arayüz onlar için de omurgayı kurmalı: ses, büyük yazı, yüksek kontrast.
- **Değerlendirici** (çıkarsama): projenin bir bitirme projesi olarak canlı gösterimini izleyen
  jüri. Kalabalık bir ekran yerine doğru akan, anlaşılır bir demo görür.

## Product Purpose

İlaç kutusunu okutunca ilacı tanır; gün içinde hangi ilacın hangi saatte alınacağını gösterir;
ilaçlar arası bilinen etkileşimleri uyarır; sorulanı katalog ve prospektüs bilgisiyle yanıtlar;
yakındaki eczaneleri listeler. Başarı: kullanıcı bir ilacı doğru tanır, dozunu kaçırmaz,
riskli ikiliyi kullanmadan önce görür.

## Positioning

Türkiye'de satılan ilaçların tam kataloğu ve resmî prospektüs erişimi tek arayüzde:

- TİTCK Ruhsatlı Ürünler Listesi'nden üretilen 23 binin üzerinde ürün (`backend/data/drugs_tr.json`).
- Yerelde ayrıntısı olmayan ilaç için TİTCK prospektüs portalından canlı arama; KÜB ve KT PDF
  bağlantıları verilir.
- OpenStreetMap verisiyle İstanbul genelinde 5.048 eczane.
- Uydurma sonuç yok: bilinmeyen şey arayüzde "bilinmiyor" olarak görünür.

## Operating Context

- Arayüz dili Türkçe; ilaç bilgisi kaynakları Türkiye'dir (TİTCK, İstanbul Eczacı Odası).
- Kullanım anları: eldeki kutuyu kamerayla okutma, günde birkaç kez açıp bakma, eller meşgulken
  sesli dinleme.
- Sunucu yerelde çalışır (FastAPI). Dış hizmetler: TİTCK portali ve sıfır maliyetli yapay zekâ
  sağlayıcıları; biri yanıt vermezse sıradakine geçilir.
- Sıfır bütçe kısıtı: ücretli abonelik, model ya da veri dosyası indirimi, zorunlu API anahtarı yok.
  Uygulama anahtar olmadan da çalışır.

## Capabilities and Constraints

**Yetenekler**

- Okutma: Tesseract OCR ile kutudan ilaç adı ve son kullanma tarihi okunur, katalogda eşlenir;
  eşleşmezse kullanıcı katalogdan kendisi seçer.
- İlaç listesi ve saat planı: sabah / öğle / akşam / gece dilimleri, alındı işaretleme, hatırlatıcı.
- Etkileşim kontrolü: zengin katalogda verisi olan ilaçlar için bilinen çiftler; verisi olmayanlar
  için "kontrol edilemedi" denir.
- Sohbet asistanı: yerel kural yanıtı; kullanıcı onay verirse dış model aynı yanıtı referans alarak
  yazar. Kaynak her yanıtta görünür.
- Canlı prospektüs: TİTCK portalında arama, dakikada iki istek, 24 saat önbellek.
- Yakın eczane: konuma ya da semte göre mesafe sırasıyla liste; telefon, yol tarifi, harita.

**Kısıtlar (korunması gereken ürün gerçekleri)**

- Eczane "nöbetçi" bilgisi yoktur: hiçbir eczane nöbetçi olarak etiketlenmez, İstanbul Eczacı
  Odası'nın günlük nöbet listesine bağlantı verilir. Açık/kapalı durumu yalnız OpenStreetMap'te
  açılış saati olan eczaneler için hesaplanır; diğerlerinde "Açılış saati bilinmiyor".
- Rastgele ya da uydurma sonuç gösterilmez. Okunamayan tarama "okunamadı" der, rastgele ilaç üretmez.
- Teşhis konulmaz, tedavi ve doz önerilmez; her yanıt hekime ya da eczacıya yönlendirir.
- Etkileşim listesi boşsa ama bazı ilaçların verisi yoksa "etkileşim yok" denmez.
- API anahtarları koda yazılmaz; `.env` depoya girmez.

**Terminoloji:** "ilaç okut" (kutuyu kamerayla tanıma), "etkileşim kontrolü", "son kullanma tarihi
(SKT)", "prospektüs (KÜB / KT)", "zengin katalog" (ayrıntılı 411 ilaç) ve "temel katalog" (TİTCK listesi).

**Açık:** güncel nöbetçi listesi için İstanbul Eczacı Odası'ndan izin alınmadı.

## Brand Commitments

- Ad: **PharmaCare**. Dil: Türkçe, sade ve doğrudan; denetleyici metin yok.
- Sahibinin açık isteği: görünüm "profesyonel ve modern" olmalı; emoji, slogan ve üretken
  yapay zekâ görünümü ("AI slop") istenmiyor. Bu bir bağlayıcı kısıttır.

## Evidence on Hand

- `backend/data/drugs_tr.json`: TİTCK Ruhsatlı Ürünler Listesi, 23.301 kayıt.
- `backend/data/drugs_cache.json`: ayrıntılı 411 ilaç (kullanım, yan etki, etkileşim).
- `backend/data/pharmacies_istanbul.json`: OpenStreetMap, 5.048 eczane. ODbL 1.0 atfı zorunludur
  ve arayüzde görünür.
- Etkileşim kural tablosu: 32 bilinen çift.
- Demo hesabı: sunucu açılışında oluşur, örnek ilaç listesi ve plan yüklü gelir (`backend/app/auth.py`).

**Yok; uydurulmamalı:** kullanıcı yorumu, kullanım istatistiği, klinik iddia, güncel nöbetçi
listesi, eczane stok bilgisi.

## Product Principles

1. **Doğruluk önce.** Bilinmeyen "bilinmiyor" der; tahmin ve örnek veri gerçek gibi gösterilmez.
2. **Risk önce görünür.** Etkileşim uyarısı ve son kullanma tarihi diğer bilgilerden önce sıralanır
   ve sesli okunur.
3. **Görünüm değişir, işlev azalmaz.** Yeniden tasarımda çalışan her davranış korunur.
4. **Her yaş için okunur.** Sesli okuma, büyük yazı ve yüksek kontrast temel yetenektir, ek değil.
5. **Kaynağı görünen biliş.** Dış modelin yanıtı yerel katalog bilgisine dayanır ve kaynağı gösterilir.

## Accessibility & Inclusion

- Hedef WCAG 2.1 AA: gövde metninde 4,5:1 kontrast, klavye ile tüm akışlar, görünür odak halkası,
  ekran okuyucu için adlandırılmış denetimler, `prefers-reduced-motion` desteği.
- "Büyük yazı" modu üst çubukta tek düğmeyle açılır ve kalıcıdır.
- Kritik bilgiler (tarama sonucu, uyarı, eczane bilgisi) sesli okunabilir.
