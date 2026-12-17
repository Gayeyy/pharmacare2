# PharmaCare Güncelleme Tasarımı

- **Tarih:** 2026-12-05
- **Yer:** `DEL/pharmacare` (gerçek git deposu; GitHub: `Gayeyy/pharmacare`, dal `main`; 2026-12-05'te klonlandı)
- **Durum:** Kararlar bağlandı. Kullanıcı kalan kararları bu çalışmaya bıraktı ("her şeyi sen hallet"); aşağıda **[Tasarım kararı]** etiketli maddeler bu yetkiyle bağlanmıştır ve düzeltilmeye açıktır.

Bu belgede **[Kullanıcı kararı]** etiketi, kullanıcının sözle ya da seçenekle onayladığı şeyleri gösterir. **[Tasarım kararı]** etiketi, bu çalışmada doldurulan seçenekleri gösterir.

---

## 1. Amaç ve neden

PharmaCare, bir bilgisayar mühendisliği bitirme projesi: ilaç kutusunu okutan, ilaç takibi yapan, ilaç etkileşimi kontrol eden ve sesli asistanı olan bir web uygulaması. Uygulamanın çalışan bir ilk sürümü var (React 19 + Vite + Tailwind v4 arayüz; Python FastAPI backend).

Kullanıcının bu çalışmadan istediği dört şey **[Kullanıcı kararı]**:

1. **Her ilacın bilgisine ulaşmak.** Uygulama önce kendi verisinde arar; ilaç orada yoksa bir siteden çeker.
2. **Yakın eczaneleri bulmak.** Kullanıcının konumuna göre yakın eczaneleri sunar.
3. **Kolay arayüz.** Anlaması ve kullanması zorlanmadan olmalı.
4. **Yapay zekâ danışmanı.** Kullanıcı sorusunu yazar ya da söyler; chatbot danışman gibi yanıt verir.

İşin çıkışında uygulama GitHub'a atılacak, oradan başka bir bilgisayara kurulup geliştirilecek. Bütçe sıfır.

## 2. Kısıtlar

- **Sıfır bütçe.** Yalnızca ücretsiz kaynaklar.
- **İndirme yok** **[Kullanıcı kararı]**: kurulumda model ya da veri dosyası indirilmez. Dil modeli bu bilgisayarda yerel çalıştırılmaz. Kod bağımlılıkları (`npm install`, `pip install`) ve Tesseract programı kurulum adımı sayılır.
- **Her şey API ile** **[Kullanıcı kararı]**: yapay zekâ internet üzerinden ücretsiz API'lerle çağrılır.
- **Birden çok ücretsiz API kaynağı; biri biterse otomatik diğerine geçilsin** **[Kullanıcı kararı]**.
- **Veri projenin içinde JSON olarak durur** **[Kullanıcı kararı]**.
- **Eczane için canlı sorgu yok** **[Kullanıcı kararı]**: "tüm İstanbul'dakileri JSON'a alalım, ne varsa onları alıyoruz."
- **Taşınabilirlik:** GitHub'dan klonlayıp başka bir bilgisayarda çalıştırılabilmeli.
- **Mevcut teknoloji yığını korunur:** React 19, Vite, Tailwind v4, TypeScript; FastAPI. Router'sız `ViewId` tabanlı sayfa geçişi korunur.
- Aşağıdakiler bugün **doğrulanamadı** ve uygulama sırasında denenmelidir: sağlayıcıların Türkiye'den erişimi, ücretsiz modellerin Türkçe sohbet kalitesi, çoğu sağlayıcının veri kullanım politikası.

## 3. Hedefler

1. İlaç kataloğu Türkiye'de ruhsatlı tüm ilaçları kapsasın (resmî liste: 23.303 kayıt).
2. Katalogda ayrıntısı olmayan ilaç, TİTCK'nin resmî prospektüs portalından canlı getirilebilsin.
3. İstanbul'daki tüm kayıtlı eczaneler (5.048) uygulamada, internet olmadan, konuma göre listelenebilsin.
4. Sohbet, ücretsiz API zincirinden yanıt alsın; hiçbir kaynak yanıt veremesin bile olsa uygulama boş yanıt vermesin.
5. Ana ekran dört bölüme insin; ekranda rastgele ya da uydurma veri gerçek gibi gösterilmesin.
6. Proje temiz bir bilgisayarda, belgedeki adımlarla çalışsın.

## 4. Hedef değil ve anti-hedefler

- **Rastgele ya da uydurma veri gerçek gibi gösterilmez.** Rastgele ilaç gösteren son çare, rastgele "nöbetçi" seçimi, uydurma eczane listisi kalkar.
- Tanı, tedavi ya da doz **önerisi** verilmez; yalnızca resmî kaynak alıntısı ve hekime yönlendirme.
- Bu çalışmada **değişmez**: dozaj takvimi modeli (Sabah/Öğle/Akşam/Gece), hatırlatıcı işleyişi, üyelik sistemi, etkileşim kural tablosu, kimlik doğrulama akışı, PWA/çevrimdışı kurulum, çok dil.
- Gemini'in ücretsiz katmanı zincire **alınmaz** **[Tasarım kararı]**: şartları tıbbi tavsiye kullanımını yasaklıyor ve verileri eğitimde kullanıyor.

## 5. Düşünülen yaklaşımlar

### 5.1 Yapay zekâ

| Yaklaşım | Sonuç | Gerekçe |
|---|---|---|
| Yerel model (bu bilgisayarda) | Elenen seçenek | Kullanıcı kararı: başka bilgisayara taşınmayı zorlaştırıyor ve indirme gerektiriyor |
| Tek ücretsiz API | Elenen seçenek | Ücretsiz kaynaklar hızla kapanıyor (GitHub Models kapandı, Mistral'ın ücretsiz API'si kalktı); tek kaynak uygulamayı tek noktadan kırar |
| **Ücretsiz API zinciri + yerel yedek** | **Seçildi** [Kullanıcı kararı] | "Biri biterse otomatik diğerine geçsin" |

### 5.2 Veri

| Yaklaşım | Sonuç | Gerekçe |
|---|---|---|
| Kurulumda otomatik indirme | Elenen seçenek | Kullanıcı önce bunu seçti, sonra "indirme yok" dedi |
| **Depoda hazır JSON (+ ilaç için canlı yedek)** | **Seçildi** [Kullanıcı kararı] | Kuran kişi indirme yapmaz; arama anında çalışır |
| Tamamen canlı sorgu | Elenen seçenek | TİTCK'ye her aramada bağımlılık; güvenlik duvarı riski |

### 5.3 Nöbetçi eczane

| Yaklaşım | Sonuç | Gerekçe |
|---|---|---|
| Odanın sisteminden otomatik çekme | Elenen seçenek | İstanbul Eczacı Odası bot erişimini 403 ile engelliyor; yeniden kullanım izni yok |
| Yakın eczanelerden rastgele seçim | Elenen seçenek | Yanıltıcı: kullanıcı kapalı eczaneye gider |
| **Gerçek yakın eczaneler + odanın sayfasına bağlantı** | **Seçildi** [Kullanıcı kararı] | "doğru ve şahane" |

### 5.4 Arayüz

| Yaklaşım | Sonuç | Gerekçe |
|---|---|---|
| Sıfırdan yeni tasarım | Elenen seçenek | Kullanıcı mevcut ekranları sadeleştirmek istiyor |
| **Mevcut ekranları sadeleştir** | **Seçildi** [Kullanıcı kararı] | Ana ekran çizimi onaylı |

---

## 6. Tasarım

### 6.1 İlaç verisi

**İki katmanlı katalog.**

1. **Temel katalog — `drugs_tr.json`** (yeni): TİTCK "Ruhsatlı Ürünler Listesi"nden üretilir. Resmî liste, giriş gerektirmeden indirilebilen haftalık bir Excel (yaklaşık 3,5 MB, 23.303 satır). Sütunları: barkod, ürün adı, etkin madde, ATC kodu, ruhsat sahibi, ruhsat tarihi, ruhsat numarası, askıya alınma tarihi.
   - Kayıt alanları: `barcode, name, active_ingredient, atc, registrant, license_no, suspended`.
   - Dosya başlığında: kaynak, üretilme tarihi, kayıt sayısı.
2. **Zengin katalog — mevcut `drugs_cache.json`** (yaklaşık 411 kayıt): kullanım, yan etkiler, etkileşim listesi, ATC içerir. Olduğu gibi korunur.

**Arama sırası:** önce zengin katalog (aynı adla), sonra temel katalog (ad ya da etkin madde), sonra canlı çekme.

**Yalnız temel katalogda olan ilaçlar [Tasarım kararı]:** bu ilaçların kullanım, yan etki ve etkileşim verisi yoktur. Bu durumda:

- Etkileşim kontrolünde bu ilaçlar yanıtta "kontrol edilemeyen ilaçlar" listesinde döner. Arayüz "bu ilaçların etkileşim verisi yok" der; "etkileşim yok" demez.
- Sohbette yapay zekâya yalnız temel alanlar verilir (ad, etkin madde, ATC kodu, ruhsat sahibi). Yanıt, bu ilacın ayrıntılı bilgisinin bulunmadığını söyler ve resmî prospektüs bağlantısını gösterir. Sohbet sırasında canlı çekme otomatik yapılmaz.
- İlaç kartında "Resmî prospektüs" düğmesi canlı çekmeyi başlatır; sonuç önbelleğe alınır.

**Canlı çekme (yalnız yerelde bulunamadığında ya da ayrıntı istendiğinde):** TİTCK prospektüs portalının arama ucu. Doğrulandı: `POST https://www.titck.gov.tr/getkubktviewdatatable`; oturum çerezi ve sayfadan alınan `_token` gerekir. Dönen alanlar: ilaç adı, etkin madde, firma, KÜB onay tarihi, KT onay tarihi, KÜB PDF bağlantısı, KT PDF bağlantısı. "Parol" 9, "parasetamol" 269 kayıt döndürdü.

- Portalda güvenlik duvarı var ve otomatik erişimin koşulları bulunamadı. Bu yüzden: kullanıcı başına dakikada en fazla 2 canlı istek; sonuçlar önbelleğe alınır; hata durumunda tek yeniden deneme; sonra kullanıcıya "prospektüs hizmetine şu an erişilemiyor" denir. Bu sınırlama raporda açıkça yazılır.
- Portal barkod ve ATC döndürmez; bunlar yalnız temel katalogda var. Barkodla arama yalnız yerelde yapılır.
- Resmî prospektüs PDF'ine uygulama içinden **bağlantı** verilir; metin kopyalanmaz. PDF metnini çıkarıp sohbete bağlam olarak vermek **isteğe bağlı** genişletmedir.

**Kaldırılanlar:** ABD kaynaklı openFDA senkronu (`/sync-drugs`) ve arayüzdeki "katalog senkron" düğmesi. Doğrulandı: openFDA "Parol" için sonuç döndürmüyor.

**Üretici betikler** (geliştirici çalıştırır, çıktı depoya işlenir): `scripts/build_drug_catalog.py` (listeyi indirir, JSON üretir), `scripts/build_pharmacy_catalog.py`.

### 6.2 Eczane verisi

- **`pharmacies_istanbul.json`** (yeni): OpenStreetMap'ten, İstanbul'da 5.048 eczane. Kayıt alanları: `osm_id, name, phone, street, housenumber, district, lat, lon, opening_hours, dispensing, wheelchair`.
- Doluluk (doğrulandı): ad %98, telefon %86, adres %60, açılış saati %35. Eksik alanlar kartta gösterilmez; "açık/kapalı" yalnız açılış saati ayrıştırılabilenlerde yazılır, diğerlerinde "bilinmiyor".
- `/nearby-pharmacies` yalnız bu dosyadan okur; mesafe Haversine ile hesaplanır. Eski 29 uydurma kayıt silinir.
- **Atıf zorunlu:** liste altında "© OpenStreetMap katkıları, ODbL 1.0 — openstreetmap.org/copyright".
- **Nöbetçi:** hiçbir eczane "nöbetçi" olarak etiketlenmez. Ekranda "Bugünün nöbetçi listesi" bağlantısı İstanbul Eczacı Odası'nın nöbetçi sayfasını açar (`https://www.istanbuleczaciodasi.org.tr/nobetci-eczane/`). Odadan yazılı izin gelirse gerçek nöbetçi verisi aynı yere bağlanır.
- **Arama yarışı düzeltmesi:** ardışık aramalarda geç dönen eski yanıt yenisini ezmesin.

### 6.3 Sohbet: otomatik geçişli zincir

**Mimari:** backend'de tek bir OpenAI uyumlu istemci; her sağlayıcı yalnız adres, model ve anahtar farkıyla tanımlanır. Sağlayıcıların çoğunun aynı standart arayüzü desteklediği doğrulandı (Cloudflare için kendi REST ucu doğrulandı; OpenAI uyumluluğu doğrulanmadı — birlikte gelen adaptör gerekli olabilir).

**Sıra [Tasarım kararı]** (hangi anahtar varsa otomatik kurulur; anahtarı olmayan atlanır):

| Sıra | Sağlayıcı | Doğrulanmış ücretsiz limit | `.env` anahtarı |
|---|---|---|---|
| 1 | Groq | Günde 1.000 istek, dakikada 30 | `GROQ_API_KEY` |
| 2 | OpenRouter (`:free`) | Dakikada 20; günde 50 (10 kredi alındıysa 1.000) | `OPENROUTER_API_KEY` |
| 3 | Z.ai (GLM-4.7-Flash) | Yayımlanmamış | `ZAI_API_KEY` |
| 4 | Cloudflare Workers AI | Günde 10.000 nöron | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` |
| 5 | SambaNova | Günde 20 istek | `SAMBANOVA_API_KEY` |
| 6 | Özel uyumlu uç (ileride yerel model ya da başka sağlayıcı için) | — | `CUSTOM_LLM_BASE_URL`, `CUSTOM_LLM_API_KEY`, `CUSTOM_LLM_MODEL` |
| 7 | Pollinations (anahtarsız) | Günde 100 yanıt, istekler arasında 45 sn | — |
| Son | Kural tabanlı yerel yanıt (mevcut) | Sınırsız | — |

- Sıra `.env` içindeki `LLM_PROVIDERS` ile değiştirilebilir; `LLM_DISABLED=1` tüm dış çağrıları kapatır.
- **Hiç anahtar yokken [Tasarım kararı]:** uygulama anahtarsız da çalışır; zincir yalnız Pollinations ve yerel yanıttan oluşur. Anahtar sonradan `.env`'e eklendiğinde otomatik olarak zincire girer. Hesap açmak ve anahtar almak yalnız kullanıcı yapabilir; adımlar `README.md`'de yazar.

**Geçiş koşulları:** HTTP 429 (limit), 401/403 (anahtar), 402 (bakiye), 5xx (servis hatası), zaman aşımı (20 sn) ve ağ hatasında sıradaki kaynağa geçilir.

**Devre kesici:** limit ya da servis hatası veren kaynak 5 dakika atlanır; anahtarı geçersiz kaynak oturum boyunca atlanır (bellek içinde tutulur).

**Pollinations notu:** iki araştırma çelişiyor — biri bugün anahtarsız Türkçe yanıt aldı, diğerinde yeni belgelerde metin üretimi anahtarlı görünüyor. Son yedek olarak kalır; 45 saniyelik aralık kuralı yüzünden art arda denenmez.

**Yanıtın kaynağı her zaman katalogdur:**

- Mevcut niyet sınıflandırma ve kural tabanlı yerel yanıt korunur; yerel yanıt yapay zekâya "referans bilgi" olarak verilir (mevcut davranış).
- Sistem mesajı: yalnız verilen bilgilere dayan; bulamıyorsa söyle; hekime ya da eczacıya yönlendir; teşhis koyma.
- Backend yanıtı: `reply, intent, source, model, suggestions, disclaimer`. `source` sağlayıcı adı ya da `local`.
- Sohbet penceresinde yanıtın altında küçük bir satır: "Yanıt kaynağı: Groq · Qwen" ya da "Katalog yanıtı (internet gerekmez)".

**Gizlilik [Tasarım kararı]:** yapay zekâ açık başlar. İlk yapay zekâ yanıtından önce tek seferlik onay gösterilir: "Sorularınız ve ilaç listeniz dış servise gider." — Kabul et / Katalog yanıtıyla devam et. Tercih tarayıcıda saklanır ve sohbetteki bir anahtarla değiştirilebilir. Kapalıyken yalnız katalog yanıtı verilir. Anahtar yoksa ve tek dış kaynak Pollinations ise onay yine gösterilir. Demo senaryolarında gerçek kişi verisi kullanılmaz.

**Kaldırılanlar:** OpenAI ve Gemini'e giden sabit yollar.

### 6.4 Ana ekran ve gezinme

**Onaylı ana ekran [Kullanıcı kararı]:**

```
┌──────────────────────────────┐
│ Merhaba               Giriş  │
│                              │
│ ┌──────────────────────────┐ │
│ │     İlaç Kutusu Okut     │ │  en büyük düğme
│ └──────────────────────────┘ │
│ ┌───────────┐ ┌────────────┐ │
│ │   Sor     │ │   Eczane   │ │
│ └───────────┘ └────────────┘ │
│                              │
│ Bugünkü ilaçlarım            │
│  ☐ Parol         Sabah       │
│  ☐ Coraspin      Akşam       │
│                              │
│ Son okutulan: Parol        › │
│                              │
│ Yakın eczaneler            › │
│  Örnek Eczanesi    0,4 km    │
└──────────────────────────────┘
```

- "Sor" sohbet penceresini açar; "Eczane" en yakın eczaneleri; "İlaç Kutusu Okut" tarama ekranına götürür.
- Selamlamada kişi adı yok: "Merhaba" (misafir kullanıcıyı "Gaye" diye selamlayan sabit kalkar).
- Etkileşim uyarısı varsa ana ekranın üstünde tek uyarı şeridi gösterilir.
- Kayıt durumunda kullanıcı adı ve çıkış düğmesi üst barda kalır.

**Kalır:** alt çubuk (Genel Bakış, Hatırlatmalar, İlaç Tara, Etkileşim, Sesli), büyük yazı modu (üst barda "AA" düğmesine taşınır), sohbet penceresi, ilaç detay penceresi, giriş ekranı, Tarama / Hatırlatmalar / Etkileşim ekranları.

**Kalkar [Tasarım kararı]:** üstteki sesli asistan çubuğu (alt çubuktaki "Sesli" düğmesine iner), işlem geçmişi, özet kartları, saat dilimi blokları, katalogdan hızlı ekleme (Tara ve Etkileşim ekranlarında zaten var).

**Demo düğmeleri:** "Güvenli Tarama" ve "Kritik Etkileşim" ana ekrandan alınır; açıkça açılan gizli bir demo moduna taşınır. Nasıl açılacağı inşa edene bırakılmıştır (fuar sunumunda kullanılacak).

### 6.5 Doğruluk ve güven düzeltmeleri [Tasarım kararı]

| Sorun | Yer | Yapılacak |
|---|---|---|
| Tarama başarısızsa katalogdan **rastgele** ilaç gösteriliyor | `frontend/src/api.ts:106-126` | Kaldırılır; "ilaç okunamadı" + elle seçim gösterilir |
| "Doğru İlacı Seç" alanı etkin madde içinde geçen ilk ilacı seçiyor | `components/CameraScanner.tsx:314-319` | Tam eşleşme ya da listeden açık seçim; otomatik seçim yok |
| Okunamayan son kullanma tarihi "geçerli" sayılıyor | `src/expiry.ts:69` | "bilinmiyor" durumu döner |
| Sohbet yanıtları istemeden sesli okunuyor | `components/ChatAssistant.tsx:117` | Yalnız kullanıcı "Oku" düğmesine basınca |
| API adresi sabit ve 6 hata metnine yazılmış | `api.ts:15`, 5 bileşen | `VITE_API_URL` ortam değişkeni; hata metinlerinden adres kaldırılır |

**Sunucuya ulaşılamadığında [Tasarım kararı]:** arayüz her yerde açıkça "veri sunucusu bağlı değil" der ve ne yapılacağını gösterir. GitHub Pages'te yayınlanan arayüz de bu durumdadır; yayın kapatılmaz, aynı açıklayıcı bant orada görünür.

### 6.6 Erişilebilirlik [Tasarım kararı]

Hedef WCAG 2.2 AA düzeyi. Yapılacaklar:

- Açılır pencerelerde (ilaç detayı, sohbet, giriş) odak tuzağı, kapanınca odağı geri getirme, arka planı kaydırmaya kapatma.
- Sekme listelerinde (giriş ekranı, haftalık takvim) ok tuşlarıyla gezinme.
- Açık gri metinlerin kontrastını AA üstüne çıkar (yaklaşık 3:1 → en az 4,5:1).
- Sohbet yanıtları ekran okuyucusuna anons edilsin (canlı bölge).
- Emoji yerine tek renkli vektör ikonlar; ekran okuyucu için etiketler korunur.

### 6.7 Sağlam temel [Tasarım kararı]

- TypeScript `strict` modu açılır.
- Şiddet (MAJOR/MODERATE/MINOR) renk ve etiketleri, saat dilimi bilgisi ve düğme stilleri tek yerde toplanır (bugün 4, 3 ve 8 kopya).
- `App.tsx`'teki durum, bağlam (context) ile taşınır; Dashboard'a giden 14 prop azaltılır.
- Etkileşim ekranındaki "hızlı ekle" düğmeleri aramayla sınırlandırılır (23 bin ilaç düğme olarak basılmaz).
- İsteklerde zaman aşımı ve iptal.
- Şablon artıkları silinir: `App.css`, `assets/hero.png`, `assets/react.svg`, `assets/vite.svg`, `public/icons.svg`, Vite'nin varsayılan `frontend/README.md`'si.
- Test altyapısı eklenir (bileşen ve birim testleri; erişilebilirlik taraması).

### 6.8 Taşınabilir kurulum ve depo temizliği [Tasarım kararı]

- Kökte `README.md`: gereksinimler, kurulum (backend ve frontend), `.env` doldurma, anahtar alma adımları, JSON üretimi, sık karşılaşılan sorunlar. Windows, macOS ve Linux için ayrı satırlar.
- Kökte `.gitignore`: `.env`, `backend/data/secret.key`, `*.db`, `__pycache__`, `node_modules`, `dist`, sanal ortam.
- `secret.key` ve `pharmacare.db` depodan çıkarılır. İmza anahtarı yoksa ilk çalıştırmada otomatik üretilir.
- **Gönderme geçmişi korunur [Tasarım kararı]:** depo özel olduğu ve imza anahtarı yenilendiği için geçmiş sıfırlanmaz; dosyalar normal bir kayıtla kaldırılır.
- `.env.example`: değişken adları, açıklamalar, boş değerler.
- `requirements.txt` sürümleri sabitlenir; Python'ın en düşük sürümü kodda kullanılan sözdiziminden belirlenir ve README'ye yazılır (derlenmiş dosyalar Python 3.14 ile üretilmiş).
- OCR için gereken Tesseract programı bugün hiçbir yerde belgelenmemiş. Okutma özelliği bugünkü haliyle Tesseract ile kalır; programın kurulumu Windows, macOS ve Linux için `README.md`'ye yazılır **[Kullanıcı kararı]**.
- **GitHub'a gönderme:** yerel kopya gerçek depodur (`DEL/pharmacare`). Gönderme yalnız kullanıcı istediğinde yapılır.

### 6.9 Backend güvenlik düzeltmeleri [Tasarım kararı]

GitHub'a atılmadan önce yapılır:

- CORS herkese açık (`main.py:42-48`): yalnız arayüzün adresine izin.
- Kimliksiz `/sync-drugs` herhangi bir adrese istek atıyordu: uç kaldırılır (6.1).
- `/scan` dosya boyutu ve tür denetimi yok: en fazla 8 MB, yalnız görüntü.
- Girişte deneme sınırı yok: IP başına basit sayaç.
- Oturum belirteci `localStorage`'da duruyor: bu çalışmada değişmez, rapora risk olarak yazılır.

---

## 7. Doğrulama

İşin bittiğinde şunlar görünür biçimde doğru olmalı:

1. **Katalog:** temel katalogda 23.303 kayıt var; "Parol" ve "Coraspin" adıyla, bir de barkodla bulunuyor.
2. **Canlı çekme:** katalogda ayrıntısı olmayan bir ilaç arandığında portal'dan ad, etkin madde, firma ve prospektüs bağlantısı geliyor; portal erişilemezken uygulama "hizmete erişilemiyor" diyor ve boş kalmıyor.
3. **Eczane:** 5.048 kayıt yükleniyor; İstanbul'daki bir konumdan en yakın 10 eczane mesafe sırasıyla geliyor; atıf satırı ekranda; hiçbir kayıt "nöbetçi" değil; bağlantı odanın sayfasını açıyor.
4. **Zincir:** bir kaynak hata dönünce sıradakinden yanıt geliyor (gerçek anahtar yokken bu, sahte yanıtlarla test edilir); tüm kaynaklar kapalıyken katalog yanıtı geliyor; sohbet penceresinde doğru kaynak adı yazıyor.
5. **Ana ekran:** onaylı çizimdeki dört bölüm var; demo düğmeleri ve işlem geçmişi yok.
6. **Erişilebilirlik:** otomatik tarama hatası sıfır; klavye ile açılır pencerelerde odak kaçmıyor.
7. **Taşınabilirlik:** temiz bir klasöre klonlandıktan sonra README'deki adımlarla uygulama açılıyor.

---

## 8. İnşa edene bırakılanlar

- Dosya ve bileşen adları, klasör düzeni (belirtilenler dışında).
- JSON şemasının kesit alan adları ve üretici betiklerin iç yapısı.
- Durum yönetimi için bağlam yapısı; test araçlarının seçimi.
- TİTCK portalına istek ayrıntıları (belirteç yenileme, sütun parametreleri) ve önbellek yeri.
- Cloudflare adaptörünün biçimi.
- Demo modunun nasıl açıldığı.
- Açılış saati ayrıştırıcısının kapsamı.
- Türkçe kalite testinin soruları.

## 9. Kararlar ve kullanıcıya kalan işler

### Bağlanan kararlar

1. **İlaç okutma:** Tesseract kalır; kurulumu belgeye yazılır **[Kullanıcı kararı]**. Bilinen zayıflığı (küçük punto ve parlak kutularda yanılma) raporda belirtilir.
2. **Kod bağımlılıkları ve Tesseract** "indirme yok" kuralının dışındadır; kural yalnızca modeller ve veri dosyaları için geçerlidir.
3. **Yapay zekâ kaynakları ve anahtarlar:** zincir 6.3'teki sırayla kurulur. Hesap açmak kullanıcı adına yapılamaz; bu yüzden uygulama anahtar olmadan da çalışır, anahtar eklenince güçlenir.
4. **Sohbet gizlilik varsayılanı:** açık başlar, ilk kullanımda tek seferlik onay (6.3).
5. **Ayrıntısı olmayan ilaçlar:** "veri yok" açıkça söylenir (6.1).
6. **GitHub Pages:** açık kalır; sunucuya ulaşılamadığında açıklayıcı bant görünür (6.5).
7. **GitHub'a bağlama:** depo klonlandı, geçmiş korunur (6.8).

### Kullanıcıya kalan işler (istediği zaman)

- **Anahtar almak** (chatbot'un yapay zekâ kısmını güçlendirir): önerilen Groq ve OpenRouter; ikisi de kart istemiyor. Adımlar `README.md`'de olacak.
- **İstanbul Eczacı Odası'ndan yazılı izin** istemek (gerçek nöbetçi verisi için).
- **Demo bilgisayarında kaynakları prova etmek**: Türkiye'den erişim doğrulanmadı.
- **Demo gününden önce** API limitlerini kontrol etmek.
