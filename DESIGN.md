---
name: PharmaCare
description: Sesli ilaç takip asistanı — sakin zemin üzerinde tek yeşil vurgu, gerçek veri ve anlaşılır düzey adları
colors:
  ink: "#15191C"
  body: "#3B4148"
  muted: "#646B73"
  accent: "#0F6B4F"
  accent-strong: "#0B5540"
  accent-soft: "#E6F1EC"
  canvas: "#F7F6F3"
  card: "#FFFFFF"
  subtle: "#F1EFEA"
  border: "#E4E1DA"
  border-strong: "#D8D4CB"
  danger: "#B3261E"
  danger-soft: "#FBEAE8"
  warning: "#8A5200"
  warning-soft: "#FBF0DC"
  info-soft: "#EDEEEF"
typography:
  display:
    fontFamily: "Hanken Grotesk Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.9rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "Hanken Grotesk Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Hanken Grotesk Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.111rem"
    fontWeight: 700
    lineHeight: 1.4
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Hanken Grotesk Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "Hanken Grotesk Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.778rem"
    fontWeight: 600
    lineHeight: 1.4
rounded:
  panel: "12px"
  control: "10px"
  pill: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "20px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.card}"
    rounded: "{rounded.control}"
    height: "48px"
    padding: "0 24px"
  button-primary-hover:
    backgroundColor: "{colors.accent-strong}"
  button-secondary:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "48px"
    padding: "0 20px"
  button-quiet:
    textColor: "{colors.accent-strong}"
    rounded: "{rounded.control}"
    padding: "8px 8px"
  panel:
    backgroundColor: "{colors.card}"
    rounded: "{rounded.panel}"
    padding: "20px"
  panel-accent:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.card}"
    rounded: "{rounded.panel}"
    padding: "16px"
  input:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "12px"
  chip-stat:
    backgroundColor: "{colors.info-soft}"
    textColor: "{colors.body}"
    rounded: "{rounded.control}"
    padding: "8px 14px"
  badge:
    rounded: "{rounded.pill}"
    padding: "4px 10px"
  nav-item-active:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.accent-strong}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "44px"
---

# Design System: PharmaCare

## Overview

**Creative North Star: "Eczane tezgâhındaki sakin uzman"**

PharmaCare, bir hastanın ya da yakınının elinden tutan sakin bir takip aracıdır: ılık kırık beyaz zemin üzerinde tek bir koyu yeşil, beyaz paneller, ince çerçeveler. Süs yok; renk yalnız bir şey söylediğinde görünür — birincil eylem, etkin gezinme, "alındı" durumu ve uyarı düzeyleri. Ekranın en güçlü renk bloğu, kullanıcının bir sonraki dozunu taşıyan koyu yeşil panodur; her şey ona hizmet eder.

Sözün kendisi ürünün parçasıdır. Bilinmeyen şey "bilinmiyor" der, hiçbir eczane "nöbetçi" denenmez, etkileşim düzeyleri kullanıcıya "Ciddi / Önemli / Bilgi" diye Türkçe söylenir. Hedef kullanıcıya (beş ilaç kullanan, presbiyopili, sesi yazıdan çok kullanan kişi) göre: 18 px gövde, 44 px dokunma hedefi, her durum renk + ikon + metinle birlikte.

**Key Characteristics:**
- Tek vurgu yeşili (#0F6B4F), üç iş için: birincil eylem, etkin gezinme, tamamlanma durumu
- Beyaz panel + 1 px çerçeve + 12 px yarıçap; gölge yalnız yüzen katmanlarda
- Durum hiçbir zaman yalnız renkle taşınmaz (ikon + metin her zaman yanında)
- Gerçek veri: tahmin yok, uydurma yok; eksik veri açıkça söylenir
- Masaüstü öncelikli iki bölme yerleşimi; mobil buna uyarak tek sütuna iner

## Colors

Sıcak nötr zemin üzerinde tek, doygun yeşil; durum renkleri (tehlike, dikkat) yalnız anlamı olduğunda sahnede.

### Primary
- **Koyu Yeşil** (#0F6B4F): Birincil eylem düğmeleri, "Sıradaki doz" panosu, etkin gezinme zemini, zaman çizgisi rayı. Beyaz metinle ~6,4:1.
- **Yeşilin Koyu Ucu** (#0B5540): Hover ve etkin durum; yeşil zemin üstünde metin (#E6F1EC üstünde).
- **Yeşilin Açık Tonu** (#E6F1EC): Seçim ve rozet zemini, sesli çubuk şeridi, boş durum ikon dairesi.

### Neutral
- **Mürekkep** (#15191C): Başlıklar ve birincil metin.
- **Gövde** (#3B4148): Açıklama metinleri (beyaz üstünde ~10:1).
- **Üst Veri** (#646B73): Yalnız üst veri — zaman damgası, saat aralığı, ipucu satırı. Gövde metni bu renkle yazılmaz.
- **Uygulama Zemini** (#F7F6F3): Ilık kırık beyaz; paneller bunun üstünde beyazla ayrılır.
- **Panel Zemini** (#FFFFFF): Kart ve satır zemini.
- **Panel İçi Zemin** (#F1EFEA): Satır içi ikincil alan, "Bilgi" kartı zemini.
- **Çerçeve** (#E4E1DA): Panel çerçevesi, ayraç çizgisi.
- **Güçlü Çerçeve** (#D8D4CB): İkincil düğme ve girdi çerçevesi.

### Semantic
- **Tehlike** (#B3261E, açık tonu #FBEAE8): Yalnız "Ciddi" düzeyindeki etkileşim ve gerçek hata.
- **Dikkat** (#8A5200, açık tonu #FBF0DC): "Önemli" düzeyi, gecikmiş doz, "dikkat gerektiren" çipler.
- **Bilgi Zemini** (#EDEEEF): Nötr rozetler, "verisi yok" kartları, istatistik çipleri.

### Named Rules
**The Tek Vurgu Kuralı.** Yeşil yalnız üç işte kullanılır: birincil eylem, etkin gezinme, tamamlanma. Süs için yeşil yok.

**The Kırmızı Yalnız Tehlike Kuralı.** Kırmızı yalnız "Ciddi" düzeyinde ve gerçek hatalarda görünür. Dikkat kehribardır; düzeyi bilinmeyen kayıtlar için kırmızı iddia edilmez.

**The Renk Yetmez Kuralı.** Hiçbir durum yalnız renkle taşınmaz; ikon ve metin etiketi her zaman yanındadır.

## Typography

**Display Font:** Hanken Grotesk Variable (sistem yığını yedeği: `ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial`)
**Body Font:** Hanken Grotesk Variable (aynı yığın)
**Label Font:** Hanken Grotesk Variable (aynı yığın; tablo rakamları için `font-variant-numeric: tabular-nums`)

**Character:** Tek, geniş ağırlık aralıklı değişken sans; başlıklar 700 ve sıkı harf aralığıyla kendini taşır, gövde 400 ile okunur. Uygulamayla paketlenir (CDN yok), latin-ext ile Türkçe tam destekli.

### Hierarchy
Kök yazı boyutu 18 px (telefonda 16 px; "Büyük yazı" modunda 24 px / telefonda 21 px). Tüm boyutlar rem tabanlıdır.

- **Display** (700, 1.9rem ≈ 34.2px / 1.2): Yalnız selamlama "Merhaba, Ad" — ana ekran.
- **Headline** (700, 1.5rem = 27px / 1.25): Sayfa başlığı (üst çubukta tek yer). Bölüm başlığıyla arasındaki ölçek adımı en az 1.25'tir.
- **Title** (700, 1.111rem ≈ 20px / 1.4): Bölüm başlığı, kart başlığı, "Sıradaki doz" ilaç adı.
- **Body** (400, 1rem = 18px / 1.55): Açıklama metinleri, etkileşim mesajı, sohbet balonu, boş durum cümlesi. Satır uzunluğu 65–75 karakteri geçmez.
- **Label** (600, 0.778rem ≈ 14px / 1.4): Form etiketi, düğme metni, üst veri. Rozetler 0.611rem (11 px) ve 700. Hiçbir işlevsel metin 11 px'in altına inmez.

### Named Rules
**The Seksen Yüzde Kuralı.** Bir ekranın en büyük yazısı yalnız selamlamadır; sayfa başlığı ondan küçüktür. İki başlık aynı boyutta yarışmaz.

**The Tablo Rakamı Kuralı.** Saat, doz sayısı, mesafe ve yüzde daima tablo rakamlarıyla yazılır.

## Layout

Masaüstü (1440×900 birincil, 1280×800 ikincil) solda 248 px sabit gezinme sütunu, sağda içerik. İçerik en çok 1320 px genişlikte ve kenarlarda 32 px nefes alır; ortalanmış tek dar sütun yasaktır. `lg` (1024 px) altında gezinme alta yüzen çubuğa iner, içerik tek sütuna döner ve kenar boşluğu 16 px olur.

- **Genel bakış:** sol geniş sütun (karşılama → eylem satırı → bugünün dozları → hızlı ekleme → son işlemler), sağ 360 px sütun (son okutulan → yakın eczaneler → etkileşim özeti).
- **Hatırlatmalar:** gün şeridi + 7 sütunlu saat-dilimi tablosu (yatay kaydırılabilir).
- **Etkileşim kontrolü:** sol ~62 % ilaç listesi, sağ ~38 % bugün özeti + kontrol paneli.
- **Yakındaki eczaneler:** sol ~58 % liste, sağ ~42 % seçili eczane ayrıntısı (yapışkan).
- **İlaç okut:** solda kamera/yükleme, sağda sonuç.
- **Sohbet:** sağa yaslanmış 400 px panel; mobilde tam ekran.
- **Üst çubuk:** masaüstünde 64 px tek satır (başlık, hesap, Asistan, AA); telefonda iki satır (başlık / düğmeler).
- **Sesli çubuk:** her ekranda üst çubuğun altında tek satırlık şerit; dar ekranda yatay kayar, öncelik sırası mobilde "İlaçlarımı oku → Sesli komut → Durdur".

Boşluk ritmi 4 px tabanlıdır: yakın grup 8 px, kart içi 20–24 px, bölüm arası 20–24 px. Başlığın üstünde altındakinden daha çok boşluk vardır.

## Elevation & Depth

Sayfadaki paneller düz ve gölgesizdir; derinlik 1 px çerçeve ve zemin farkıyla (kırık beyaz üstünde beyaz) bildirilir. Gölge yalnız yüzen katmanlarda kullanılır — kullanıcı arayüzün "üstünde" duran şeyler.

### Shadow Vocabulary
- **Açılır pencere** (`box-shadow: 0 24px 60px -12px rgba(21,25,28,0.45)` + `rgba(21,25,28,0.55)` karartma): İlaç ayrıntısı gibi kalıcı diyaloglar.
- **Yüzen çubuk** (`box-shadow: 0 12px 32px -12px rgba(21,25,28,0.28)`): Mobil alt gezinme çubuğu.
- **Yüzen panel**: Sohbet paneli; açılır pencereyle aynı aile, daha hafif.

### Named Rules
**The Yükseklik Bir Kez Kuralı.** Gölge yalnız yüzen katmanda. Sayfa içinde iç içe gölge yok; yükseklik bir kez bildirilir.

## Shapes

Form dili yumuşak ama net: paneller 12 px, denetimler 10 px yarıçap. Hap (9999 px) biçimi yalnız rozetlerde ve sesli çubuk düğmelerinde. İç içe çerçeveli kutu yok — gruplama yakınlık ve ince çizgiyle yapılır; kart içinde kart yerine, kart içinde 1 px ayraç ya da ton farkı kullanılır.

**The Tam Çerçeve Kuralı.** Uyarı kartları tam çerçeveye sahiptir; tek kenara renkli şerit (sol bar) kullanılmaz. Uyarının ne olduğunu ikon ve etiket söyler.

## Components

### Buttons
- **Shape:** 10 px yarıçap; yükseklik 48 px (birincil eylem) ya da 44 px (yoğun üst çubuk/satır içi).
- **Primary:** Yeşil zemin, beyaz metin, 600 ağırlık, yatay 20–24 px dolgu. Ekran başına tek.
- **Hover / Focus:** Zemin koyu uca döner (#0B5540); klavye odağında 3 px yeşil halka + 2 px boşluk.
- **Secondary:** Beyaz zemin, 1 px güçlü çerçeve, mürekkep metin, YEŞİL ikon. Hiçbir eylem düğmesi düz gri değildir.
- **Quiet:** Çerçevesiz yeşil metin + yeşil ikon ("Harita", "Sesli oku", ".txt indir").
- **Disabled:** %40 saydam; neden kapalı olduğu gerekçelendirilir (ör. "Otomatik tarama için önce kamerayı açın").

### Chips
- **İstatistik çipi:** 10 px yarıçap, tonlu zemin; etiket 12 px 600 + değer 16 px 700 tablo rakamı. Tonlar: yeşil (ilaç sayısı, alınan), kehribar (gecikme), kırmızı (yalnız ciddi uyarı), nötr (bilgi).
- **Seçim çipi:** Beyaz + 1 px çerçeve; seçiliyken yeşil zemin beyaz metin. Dokunma hedefi en az 44 px.

### Cards / Containers
- **Corner Style:** 12 px.
- **Background:** Beyaz; "Sıradaki doz" panosu koyu yeşil.
- **Shadow Strategy:** Yok (bkz. Elevation).
- **Border:** 1 px #E4E1DA.
- **Internal Padding:** 20 px (telefon) / 24 px (masaüstü).

### Inputs / Fields
- **Style:** Beyaz zemin, 1 px çerçeve, 10 px yarıçap, 48 px yükseklik, 18 px metin.
- **Focus:** 2 px yeşil halka.
- **Error:** Kehribar/kırmızı tonlu kart; metin sorunun adını ve çözümünü söyler.

### Navigation
- **Masaüstü:** 248 px soldaki sütun; öğe 44 px yükseklik, 10 px yarıçap. Etkin: yeşil soft zemin + koyu yeşil metin + yeşil ikon. Pasif: gövde metni + üst veri rengi ikon.
- **Mobil:** Altta yüzen beş sütunlu çubuk (uzun etiketlere ağırlıklı genişlik); etiketler en az 11 px. Ortada yükseltilmiş 64 px yeşil daire "İlaç okut".

### Etkileşim kartı (signature)
Ciddi / Önemli / Bilgi düzeyi için tam çerçeveli kart: sol üstte düzey ikonu, ilaç çifti çipleri, sağda düzey rozeti; altında mesaj (18 px) ve etken maddeler (üst veri). Uyarı sayımı tek tanımdan gelir: yalnız Ciddi ve Önemli uyarıdır.

### Zaman çizgisi (signature)
Dikey 2 px yeşil ray üzerinde saat dilimi istasyonları; her doz çizgiye asılı 44 px yuvarlak alındı düğmesi. Alınan: dolu yeşil + onay; geçen dilimin alınmamışı: kehribar çerçeve + saat ikonu + "Bu dilim geçti, alınmadı"; gelmemiş: yeşil çerçeve, boş.

## Do's and Don'ts

### Do:
- **Do** her ekranı tek birincil eylemle kur; ikincil eylemler çerçeveli, sessiz eylemler çerçevesiz olsun.
- **Do** boş durumu tek cümle + tek eylemle kur: 40 px yeşil soft daire içinde yeşil ikon.
- **Do** eksik veriyi adıyla yaz: "Açılış saati bilinmiyor", "Etkileşim verisi yok".
- **Do** etiketleri cümle büyük harfiyle yaz ("İlaç kutusu okut", "Yol tarifi").
- **Do** sayı, saat ve mesafeyi tablo rakamlarıyla göster.

### Don't:
- **Don't** emoji, gradyan, cam/blur, parlayan halka ya da süs animasyonu kullan.
- **Don't** düzey kodlarını (MAJOR / MODERATE / MINOR) kullanıcıya göster; Türkçe düzey adlarını kullan.
- **Don't** hiçbir eczaneyi "nöbetçi" diye etiketle ve rastgele sonuçla listeyi doldurma.
- **Don't** kırmızıyı dikkat ya da bilgi için kullan.
- **Don't** aynı boyutlu ikonlu kart ızgarasını sayfa iskeleti yap; bilgi liste ve ince çizgiyle aksın.
- **Don't** başlıkların yanına süs ikon kutusu ekle (yalnız ana ekran bölüm başlığında, en çok dört yerde).
