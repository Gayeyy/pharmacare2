# PharmaCare — İlaç Takip Asistanı

Bilgisayar mühendisliği bitirme projesi: ilaç kutusunu okutan, ilaç etkileşimini
kontrol eden, yakın eczaneleri gösteren ve Türkçe sohbet asistanı olan bir web
uygulaması.

- **Backend:** Python 3.12 + FastAPI (`backend/`)
- **Frontend:** React 19 + Vite + Tailwind v4 (`frontend/`)
- **Veri:** İlaç katalogu ve İstanbul eczaneleri depo içinde JSON olarak durur;
  internet olmadan da arama çalışır.

---

## 1. Gereksinimler

| Araç | Sürüm | Not |
|---|---|---|
| Python | **3.12 veya üstü** | `python --version` ile kontrol edin |
| Node.js | **20 veya üstü** | Frontend için |
| Tesseract OCR | 5.x | Kutu okutma (OCR) için |
| Git | herhangi | Depoyu klonlamak için |

Tesseract kurulumu (yalnızca "İlaç Kutusu Okut" özelliği için):

- **macOS (Homebrew):**
  ```bash
  brew install tesseract
  # Türkçe dil verisi (kurulu mu: tesseract --list-langs; "tur" yoksa):
  curl -L -o /tmp/tur.traineddata https://github.com/tesseract-ocr/tessdata_fast/raw/main/tur.traineddata
  cp /tmp/tur.traineddata "$(brew --prefix)/share/tessdata/tur.traineddata"
  ```
  İzin hatası alırsanız komutun başına `sudo` ekleyin.
- **Windows:** UB Mannheim derlemesi kurun: <https://github.com/UB-Mannheim/tesseract/wiki>
  (kurulumda **Turkish** dil paketini seçin). Kurulum yolunu (ör. `C:\Program Files\Tesseract-OCR`)
  PATH'e ekleyin.
- **Linux (Debian/Ubuntu):**
  ```bash
  sudo apt install tesseract-ocr tesseract-ocr-tur
  ```

## 2. Kurulum

Depoyu klonladıktan sonra iki klasör için ayrı kurulum yapılır.

### 2.1 Backend (Python)

```bash
# macOS / Linux
cd pharmacare/backend
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

# Windows (PowerShell)
cd pharmacare\backend
py -3.12 -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# Linux (apt'li dağıtımlar, python3.12 yerine)
python3 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt
```

Not: Linux'ta `python3.12` bulunamazsa `python3 --version` 3.12+ ise onu kullanın.

### 2.2 Ortam değişkenleri (`.env`)

```bash
# backend klasöründe:
cp .env.example .env   # Windows: copy .env.example .env
```

`.env` dosyasını açıp istediğiniz anahtarları doldurun. **Anahtar boş bırakılırsa
o kaynak atlanır; uygulama anahtarsız da çalışır** (sohbet o zaman katalog
yanıtı + Pollinations ile sınırlıdır). Anahtarları koda yazmayın; `.env` depoya
girmez.

### 2.3 Ücretsiz yapay zekâ anahtarları (isteğe bağlı ama önerilir)

Sohbet asistanı birden çok ücretsiz kaynaktan oluşan bir zincir kullanır; biri
dolarsa veya hata verirse sıradakine otomatik geçer. Önerilen iki kaynak da
ücretsizdir ve kredi kartı istemez:

1. **Groq** (günde 1.000 istek):
   1. <https://console.groq.com> adresine girip ücretsiz hesap açın.
   2. **API Keys** sayfasına gidin → **Create API Key**.
   3. Üretilen anahtarı `.env` içindeki `GROQ_API_KEY=` satırına yapıştırın.
2. **OpenRouter** (günde 50 istek; ücretsiz modeller):
   1. <https://openrouter.ai> adresine girip ücretsiz hesap açın.
   2. Sağ üst menüden **Keys** → **Create Key**.
   3. Anahtarı `.env` içindeki `OPENROUTER_API_KEY=` satırına yapıştırın.

Diğer kaynaklar (Z.ai, Cloudflare Workers AI, SambaNova, kendi OpenAI uyumlu
uçunuz) için `.env.example` içindeki açıklamalara bakın. Hesap açma işlemi
yalnızca kullanıcı tarafından yapılabilir; uygulama asla hesap açmaz.

### 2.4 Frontend (React)

```bash
cd pharmacare/frontend
npm install
```

Frontend'e backend adresi bildirmek isterseniz `frontend/.env` dosyası
oluşturup `VITE_API_URL=http://127.0.0.1:8000` yazın (varsayılan zaten bu
adrestir; yazmasanız da olur).

## 3. Veri dosyalarını üretme (geliştirici adımı)

Depoda `backend/data/drugs_tr.json` ve `backend/data/pharmacies_istanbul.json`
hazır gelir; **normal kullanım için bu adımı atlayın**. Kataloğu güncellemek
isteyen geliştirici, backend sanal ortamı kurulu iken proje kökünden şunları
çalıştırır:

```bash
backend/.venv/bin/python scripts/build_drug_catalog.py     # TİTCK ruhsatlı ürünler (~23 bin kayıt)
backend/.venv/bin/python scripts/build_pharmacy_catalog.py # OpenStreetMap İstanbul eczaneleri (~5 bin kayıt)
```

- İlk betik TİTCK sayfasından en son haftalık Excel'i indirir (~3,5 MB) ve
  `backend/data/drugs_tr.json` üretir. TİTCK'ya en fazla birkaç istek atılır.
- İkinci betik Overpass API ile İstanbul'daki eczaneleri çeker ve
  `backend/data/pharmacies_istanbul.json` üretir. Veri © OpenStreetMap
  katkılarıdır (ODbL 1.0); uygulama bunu atıf satırıyla gösterir.

## 4. Çalıştırma

İki terminal açılır:

```bash
# Terminal 1 — backend (backend klasöründe, sanal ortam aktifken)
uvicorn app.main:app --port 8000
# veya: backend/.venv/bin/uvicorn app.main:app --port 8000

# Terminal 2 — frontend (frontend klasöründe)
npm run dev
```

- Arayüz: <http://localhost:5173>
- API: <http://127.0.0.1:8000> (uç listesi: <http://127.0.0.1:8000/docs>)
- Sağlık kontrolü: <http://127.0.0.1:8000/health>

## 5. Testler

Backend (ağa çıkmaz):

```bash
backend/.venv/bin/python -m pytest backend/tests -q
```

Zincir geçişi, katalog arama, etkileşim kapsamı, eczane yakınlığı, TİTCK ayrıştırma,
`/scan` sınırları ve giriş hız sınırı sahte yanıtlarla denenir.

Frontend:

```bash
cd frontend
npm test                                           # vitest (bileşen ve hesap testleri)
npx tsc --noEmit -p tsconfig.app.json              # tür denetimi
npm run lint                                       # oxlint
npm run build                                      # üretim derlemesi
```

Testler arasında kullanıcıya görünen metinde emoji kalmadığını doğrulayan bir tarama
(`src/test/no-emoji.test.ts`), okutma ekranında iç içe form bulunmadığını doğrulayan bir regresyon
testi (`src/test/camera-scanner.test.tsx`), dozun "saati geçti" sayılması ile uyarı sayımının tek
tanımdan geldiğini doğrulayan testler (`src/test/dose-status.test.ts`) ve son etkileşim kontrolünün
hesaba özgü kaydını doğrulayan testler (`src/test/last-check.test.ts`) vardır.

## 5.1 Demo hesabı

Sunucu ilk açıldığında örnek ilaç listesi ve planla yüklü bir demo hesabı oluşur:
`demo@pharmacare.app` / `Demo1234!`. Bilgiler normal kullanımda giriş ekranına yazılmaz; arayüzü
`?demo=1` ile açarsanız (ör. `http://localhost:5173/?demo=1`) not ve demo senaryo düğmileri görünür.

## 6. Sık karşılaşılan sorunlar

| Sorun | Çözüm |
|---|---|
| `python3.12: command not found` | Python 3.12+ kurun (macOS: `brew install python@3.12`, Windows: python.org, Linux: dağıtım paketi). |
| `tesseract is not installed` / OCR çalışmıyor | Yukarıdaki Tesseract kurulum adımlarını yapın; `tesseract --list-langs` çıktısında `tur` olduğundan emin olun. |
| Port 8000 dolu (`address already in use`) | Başka bir süreç 8000'i kullanıyor: `lsof -i :8000` ile bulun, kapatın ya da `--port 8001` ile başlatın (frontend'de `VITE_API_URL` güncellenmelidir). |
| Sohbet "katalog yanıtı" diyor, yapay zekâ yanıt vermiyor | `.env` içinde anahtar eksik ya da boş; 2.3 adımını yapın. `LLM_DISABLED=1` yazılmışsa kaldırın. `GET /chat/status` ile etkin kaynakları görün. |
| `/live-drug` "erişilemiyor" diyor | TİTCK prospektüs portalı geçici olarak erişilemez ya da dakikada 2 istek sınırı doldu; birkaç dakika bekleyin. |
| Eczane listesi boş geliyor | `backend/data/pharmacies_istanbul.json` yoksa 3. adımdaki betiği çalıştırın. |
| CORS hatası (tarayıcı konsolunda) | Backend `.env` içinde `CORS_ORIGINS` değerine frontend adresinizi ekleyin (varsayılan: 5173 portları). |
| `Found another Vite dev process for this project` | Aynı proje için arka planda çalışan başka bir `vite` var (Vite 8 kilidi). Çalışanı kapatın: `lsof -iTCP -sTCP:LISTEN \| grep vite`, ya da `npm run dev -- --bypass-lock`. |
| Etkileşim düzeyleri | Kullanıcıya görünen adlar tek ve Türkçedir: **Ciddi** (kırmızı) / **Önemli** (kehribar) / **Bilgi** (nötr). Uyarı yalnız Ciddi ve Önemli'dir; "bilinen önemli etkileşim yoktur" kaydı uyarı sayılmaz. |
| Windows'ta PowerShell betik çalıştırmıyor | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` çalıştırın, sonra `.venv\Scripts\Activate.ps1`. |
| Katalogda olmayan bir ilaç arıyorum, ayrıntı yok | Temel katalog yalnız kimlik bilgisi taşır; ayrıntı için ilaç kartındaki "Resmî prospektüs" düğmesi TİTCK'dan canlı çeker. |

## 7. Depo düzeni

```
backend/            FastAPI uygulaması
  app/              main.py, drug_data.py, pharmacy_data.py, chatbot.py,
                    llm_chain.py, titck_client.py, ocr_engine.py, auth.py
  data/             drugs_cache.json (zengin katalog), drugs_tr.json (temel
                    katalog), pharmacies_istanbul.json (eczaneler)
  tests/            pytest testleri
frontend/           React arayüzü
  src/components/   ekranlar (Dashboard, PharmacyFinder, MedicationList, MedSchedule,
                    CameraScanner, ChatAssistant, AuthView, ...)
  src/test/         vitest testleri
scripts/            Veri üretim betikleri (TİTCK, OpenStreetMap)
docs/               Tasarım belgeleri ve API sözleşmesi
PRODUCT.md          Ürün kaydı: kullanıcılar, amaç, kısıtlar (arayüz kararlarının kaynağı)
DESIGN.md           Görsel tasarım sistemi: renkler, yazı, yerleşim, bileşen kuralları
.impeccable/        Impeccable belirteç dosyası (design.json), ekran sözleşmeleri, eleştiri arşivi
```
