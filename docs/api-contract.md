# PharmaCare API Sözleşmesi (güncelleme)

- **Tarih:** 2026-12-05
- **Tasarım belgesi:** `docs/superpowers/specs/2026-12-05-pharmacare-guncelleme-design.md`
- **Kime:** backend ve frontend'i paralel yazan iki çalışma. Bu belge iki tarafın ortak sözleşmesidir; buradaki alan adları değiştirilmemelidir. Değişiklik gerekirse önce bu belge güncellenir.

## Genel

- Backend: FastAPI, varsayılan `http://127.0.0.1:8000`. Tüm yanıtlar JSON.
- Frontend API adresi: `VITE_API_URL` ortam değişkeni (varsayılan `http://127.0.0.1:8000`). Koddan ya da hata mesajlarından sabit adres yazılmaz.
- Hata biçimi: uygun HTTP durum kodu + `{"detail": "<Türkçe mesaj>"}`. Aşağıda "her zaman 200" denilen uçlar hariç.
- CORS: yalnız frontend adresine izin (`CORS_ORIGINS`, varsayılan `http://localhost:5173,http://127.0.0.1:5173`).
- Sunucuya ulaşılamadığında (ağ hatası) frontend her yerde açıkça "veri sunucusu bağlı değil" gösterir.

## Veri dosyaları (backend/data)

### `drugs_tr.json` — temel katalog (TİTCK Ruhsatlı Ürünler Listesi'nden üretilir)

```json
{
  "meta": {
    "source": "TİTCK Ruhsatlı Ürünler Listesi",
    "source_url": "<indirilen xlsx adresi>",
    "generated_at": "2026-12-05",
    "count": 23303
  },
  "drugs": [
    {
      "barcode": "8699xxxxxxxxxx",
      "name": "PAROL 500 MG TABLET",
      "active_ingredient": "PARASETAMOL",
      "atc": "N02BE01",
      "registrant": "ATABAY KİMYA SAN. VE TİC. A.Ş.",
      "license_no": "2023/123",
      "suspended": false
    }
  ]
}
```

### `pharmacies_istanbul.json` — İstanbul eczaneleri (OpenStreetMap)

```json
{
  "meta": {
    "source": "OpenStreetMap (Overpass API)",
    "license": "ODbL 1.0",
    "attribution": "© OpenStreetMap katkıları, ODbL 1.0 — https://www.openstreetmap.org/copyright",
    "generated_at": "2026-12-05",
    "count": 5048
  },
  "pharmacies": [
    {
      "osm_id": 1234567890,
      "name": "Örnek Eczanesi",
      "phone": "+90 212 000 00 00",
      "street": "Cadde adı",
      "housenumber": "12",
      "district": "Kadıköy",
      "lat": 41.0,
      "lon": 29.0,
      "opening_hours": "Mo-Sa 09:00-19:00",
      "dispensing": true,
      "wheelchair": null
    }
  ]
}
```

Eksik alanlar `""` ya da `null`. Ayrıca `address` (tek satır birleşik adres) alanı her kayıtta üretilir; boş olabilir.

### `drugs_cache.json` — zengin katalog (mevcut, değişmez)

## Ortak tipler

```ts
interface Drug {
  brand: string;
  active_ingredient: string;
  category: string;
  usage: string;
  side_effects: string[];
  interacts_with: string[];
  // yalnız temel katalogda olan ilaçlarda:
  basic?: true;
  barcode?: string;
  atc?: string;
  registrant?: string;
  suspended?: boolean;
}

interface Pharmacy {
  name: string;
  district: string;
  address: string;
  lat: number;
  lon: number;
  phone: string;
  hours: string;            // "09:00–22:00", "7/24" ya da ""
  is_24h: boolean;
  open_now: boolean | null; // null = bilinmiyor
  status_note: string;      // "Şu an açık · Kapanış 22:00" / "Açılış saati bilinmiyor"
  distance_km: number | null;
}
```

## Uçlar

### `GET /health` (yeni)

Amaç: arayüz açılışta sunucunun durumunu gösterir; sunucu yoksa "veri sunucusu bağlı değil" bandı çıkar.

```json
{
  "status": "ok",
  "catalog": { "rich": 411, "basic": 23303, "basic_generated_at": "2026-12-05" },
  "pharmacies": { "count": 5048, "generated_at": "2026-12-05" },
  "ocr": { "tesseract": true },
  "llm": { "external_enabled": true, "providers": [{ "name": "pollinations", "enabled": true }] }
}
```

### `GET /drugs`

Parametreler: `q` (isteğe bağlı), `limit` (varsayılan 50, en çok 50).

- `q` yok: zengin katalogdan ilk `limit` kayıt.
- `q` var: önce zengin katalogda (ad, sonra etkin madde; Türkçe büyük/küçük harf ve I/İ duyarsız), sonra temel katalogda (ad, etkin madde, barkod). Zengin kayıtlar önce gelir.

Yanıt: `{ "count": 12, "drugs": Drug[] }`

Not: temel katalogdan gelen kayıtlarda `basic: true` olur; `usage` boş string, `side_effects` ve `interacts_with` boş dizidir.

### `GET /live-drug?q=<sorgu>` (yeni)

TİTCK prospektüs portalından canlı arama. Yalnız yerelde bulunamayan ya da ayrıntısı olmayan ilaçlar için çağrılır.

- Hız sınırı: istemci başına dakikada 2 istek. Aynı sorgu 24 saat önbelleklenir.
- **Her zaman HTTP 200.**

```json
{
  "ok": true,
  "results": [
    {
      "name": "CORASPIN 100 MG ENTERİK KAPLI TABLET",
      "active_ingredient": "ASETİLSALİSİLİK ASİT",
      "firm": "BAYER TÜRK KİMYA SAN. LTD. ŞTİ.",
      "kub_date": "25/09/2026",
      "kt_date": "25/09/2026",
      "kub_pdf_url": "https://www.titck.gov.tr/storage/Archive/.../....pdf",
      "kt_pdf_url": "https://www.titck.gov.tr/storage/Archive/.../....pdf"
    }
  ],
  "cached": false
}
```

```json
{ "ok": false, "results": [], "error": "unavailable", "message": "Prospektüs hizmetine şu an erişilemiyor. Lütfen daha sonra tekrar deneyin." }
```

`error`: `unavailable` (portala ulaşılamadı) | `not_found` (sonuç yok) | `rate_limited` | `invalid` (sorgu geçersiz).

### `POST /check-interactions`

İstek: `{ "drugs": ["Parol", "Coraspin"] }`

Yanıt — mevcut alanlar aynen korunur, iki alan eklenir:

```json
{
  "has_interaction": false,
  "has_warning": false,
  "checked_count": 3,
  "drugs": ["Parol", "Coraspin", "X İlaçı"],
  "interactions": [],
  "tts_warning": "...",
  "rich_checked": 2,
  "uncovered": ["X İlaçı"]
}
```

- `uncovered`: etkileşim verisi olmayan (yalnız temel katalogda bulunan ya da çözülemeyen) ilaç adları.
- `interactions` boş ama `uncovered` dolu ise arayüz "bu ilaçların etkileşim verisi yok" der; "etkileşim yok" demez.

### `POST /chat`

İstek:

```json
{
  "message": "Parol'ü günde kaç kez alabilirim?",
  "current_drugs": ["Parol"],
  "scanned_drug": null,
  "allow_external": true
}
```

- `allow_external` yok ya da `false`: yalnız yerel katalog yanıtı; hiçbir dış çağrı yapılmaz.

Yanıt — **her zaman HTTP 200**:

```json
{
  "reply": "...",
  "intent": "usage",
  "source": "groq",
  "model": "qwen/qwen3.8-27b",
  "suggestions": ["..."],
  "disclaimer": "..."
}
```

- `source`: `groq` | `openrouter` | `zai` | `cloudflare` | `sambanova` | `custom` | `pollinations` | `local`.
- `model`: sağlayıcının model adı; `local` için `null`.
- Yerel niyet sınıflandırma ve katalog yanıtı korunur; dış model yalnız yerel yanıtı "referans bilgi" alarak yanıtı yazar.

### `GET /chat/status` (yeni)

Amaç: arayüz, dış servise göndermeden önce onay sorup sormayacağını bilir.

```json
{
  "external_enabled": true,
  "consent_required": true,
  "providers": [{ "name": "groq", "enabled": true, "model": "qwen/qwen3.8-27b" }]
}
```

- `external_enabled`: `LLM_DISABLED` kapalı ve en az bir kaynak etkin (Pollinations dahil).
- `consent_required`: `external_enabled` ile aynı.

### `GET /nearby-pharmacies`

Parametreler: `lat`, `lon` (ikisi birlikte), `query` (ad/adres), `district`, `limit` (varsayılan 20, en çok 50).

- Yalnız `pharmacies_istanbul.json` dosyasından okur; canlı sorgu yok.
- `lat`/`lon` varsa mesafeye göre sıralanır, `distance_km` dolar.
- `open_now`: yalnız `opening_hours` ayrıştırılabilenlerde `true`/`false`; diğerlerinde `null`.

Yanıt — **her zaman HTTP 200**:

```json
{
  "count": 20,
  "total": 467,
  "pharmacies": [ Pharmacy ],
  "source": "openstreetmap",
  "attribution": "© OpenStreetMap katkıları, ODbL 1.0 — https://www.openstreetmap.org/copyright",
  "duty_list_url": "https://www.istanbuleczaciodasi.org/nobetci-eczane/",
  "generated_at": "2026-12-05"
}
```

- `count`: dönen (gösterilen) satır sayısı. `total`: sorguya eşleşen toplam kayıt — arayüz
  "İlk 20 / 467" ve "Daha fazla göster" için kullanır; liste sessizce bitmez.
- `duty_list_url`: "Bugünün nöbetçi listesi" bağlantısı. Hiçbir eczane "nöbetçi" olarak etiketlenmez.

### Değişmeyen uçlar

`POST /scan`, `POST /auth/register`, `POST /auth/login`, `GET /auth/me`, `GET /user/state`, `PUT /user/state`.

`POST /scan` ek kural: dosya en fazla 8 MB ve yalnız görüntü türü; değilse HTTP 413/415 + `detail`.

### Kaldırılan uçlar

`POST /sync-drugs`, `GET /cache-status` (yerini `/health` aldı).

## Ortam değişkenleri

### Backend (`backend/.env`; örneği `backend/.env.example`)

| Değişken | Açıklama |
|---|---|
| `CORS_ORIGINS` | Virgülle ayrılmış izinli adresler |
| `GROQ_API_KEY` | Groq anahtarı (boşsa atlanır) |
| `OPENROUTER_API_KEY` | OpenRouter anahtarı (boşsa atlanır) |
| `ZAI_API_KEY` | Z.ai anahtarı (boşsa atlanır) |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Cloudflare Workers AI (boşsa atlanır) |
| `SAMBANOVA_API_KEY` | SambaNova anahtarı (boşsa atlanır) |
| `CUSTOM_LLM_BASE_URL`, `CUSTOM_LLM_API_KEY`, `CUSTOM_LLM_MODEL` | Herhangi bir OpenAI uyumlu uç |
| `LLM_PROVIDERS` | İsteğe bağlı sıra, örn. `groq,openrouter,pollinations` |
| `LLM_DISABLED` | `1` ise tüm dış çağrılar kapalı |
| `LLM_TIMEOUT_SECONDS` | Varsayılan `20` |

Anahtarlar koda yazılmaz; `.env` depoya girmez.

### Frontend (`frontend/.env`; örneği `frontend/.env.example`)

| Değişken | Açıklama |
|---|---|
| `VITE_API_URL` | Backend adresi; varsayılan `http://127.0.0.1:8000` |

## Geçiş kuralları (sadece backend)

Sıra: groq → openrouter → zai → cloudflare → sambanova → custom → pollinations → yerel yanıt. Anahtarı olmayan sağlayıcı atlanır.

Şu durumlarda sıradakine geçilir: HTTP 429, 401, 403, 402, 5xx, zaman aşımı, ağ hatası.

- 429 ya da 5xx alan kaynak 5 dakika atlanır; 401/403 alan kaynak oturum boyunca atlanır (bellek içinde).
- Pollinations: iki deneme arasında en az 45 saniye olmalı; değilse atlanır.
- Hiçbir dış kaynak yanıt vermezse kural tabanlı yerel yanıt döner (`source: "local"`).
