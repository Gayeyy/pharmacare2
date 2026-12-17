// Backend API sözleşmesiyle (docs/api-contract.md) paylaşılan + uygulama
// state TypeScript tipleri. Alan adları sözleşmedekiyle birebir aynıdır.

/** Tek ilaç kaydı (zengin katalog; yalnız temel katalogdakilerde alanlar boş). */
export interface Drug {
  brand: string;
  active_ingredient: string;
  category: string;
  usage: string;
  side_effects: string[];
  interacts_with: string[];
  // Yalnız temel katalogdan (drugs_tr.json) gelen ilaçlarda dolar:
  /** true: ayrıntılı kullanım/yan etki/etkileşim verisi yok (temel katalog). */
  basic?: true;
  barcode?: string;
  atc?: string;
  registrant?: string;
  suspended?: boolean;
}

/** GET /live-drug yanıtındaki tek prospektüs kaydı (TİTCK KÜB/KT). */
export interface LiveDrugResult {
  name: string;
  active_ingredient: string;
  firm: string;
  kub_date: string;
  kt_date: string;
  kub_pdf_url: string;
  kt_pdf_url: string;
}

/** GET /live-drug yanıtı — her zaman HTTP 200; ok alanı başarıyı gösterir. */
export interface LiveDrugResponse {
  ok: boolean;
  results: LiveDrugResult[];
  cached?: boolean;
  /** unavailable | not_found | rate_limited | invalid */
  error?: string;
  /** error doluyken kullanıcıya gösterilecek Türkçe mesaj. */
  message?: string;
}

export interface ScanResponse {
  found: boolean;
  method: "ocr" | "filename" | "demo" | "no_match" | "manual";
  confidence: number;
  note: string;
  /** Eşleşme bulunamadığında null — arayüz manuel seçim alanı gösterir. */
  drug: Drug | null;
  tts_summary: string;
  /** method === "no_match" iken: OCR metnine göre en yakın katalog adayları. */
  suggestions?: string[];
  /**
   * Son Kullanma Tarihi (SKT): backend OCR'undan tespit edildiyse "YYYY-MM-DD";
   * bulunamadıysa null — arayüz isteğe bağlı manuel SKT giriş alanı gösterir.
   */
  expiry_date?: string | null;
  /** SKT durumu: expired = geçmiş, soon = 30 gün içinde, ok = geçerli. */
  expiry_status?: ExpiryStatus;
  /** SKT durumunun Türkçe açıklaması (arayüz + sesli özet). */
  expiry_note?: string;
}

/** Etkileşim düzeyi: major (Ciddi) / moderate (Önemli) / minor (Bilgi).
 *  Uyarı yalnız major ve moderate'tir (bkz. ui-meta.countWarnings). */
export type InteractionSeverity = "major" | "moderate" | "minor";

export interface Interaction {
  drug_a: string;
  drug_b: string;
  ingredient_a: string;
  ingredient_b: string;
  severity: InteractionSeverity;
  message: string;
  tts_message: string;
}

/** SKT durum değerleri; "unknown" = tarih okunamadı / ayrıştırılamadı. */
export type ExpiryStatus = "expired" | "soon" | "ok" | "unknown";

/** Özet raporuna giren SKT bilgisi (son taranan ilaç + tarih + durum). */
export interface ExpiryInfo {
  drugName: string;
  date: string;
  status: ExpiryStatus;
}

export interface InteractionsResponse {
  has_interaction: boolean;
  has_warning: boolean;
  checked_count: number;
  drugs: string[];
  interactions: Interaction[];
  tts_warning: string;
  /** Zengin katalogla kontrol edilebilen ilaç sayısı (sözleşme: ek alan). */
  rich_checked?: number;
  /** Etkileşim verisi olmayan (yalnız temel katalogda bulunan) ilaç adları. */
  uncovered?: string[];
}

/** GET /nearby-pharmacies yanıtı: tek bir eczane kaydı */
export interface Pharmacy {
  name: string;
  district: string;
  address: string;
  lat: number;
  lon: number;
  phone: string;
  /** "09:00–22:00" veya "7/24" */
  hours: string;
  is_24h: boolean;
  /** true/false = açılış saati ayrıştırılabiliyor; null = bilinmiyor. */
  open_now: boolean | null;
  /** Kısa Türkçe durum notu ("Şu an açık · Kapanış 22:00" gibi). */
  status_note: string;
  /** Konum verildiyse kuş uçuşu mesafe (km); yoksa null. */
  distance_km: number | null;
}

/** GET /nearby-pharmacies yanıtı (pharmacy_data.py) */
export interface PharmaciesResponse {
  count: number;
  /** Eşleşen toplam eczane sayısı (count yalnız gösterilen satır sayısıdır). */
  total?: number;
  pharmacies: Pharmacy[];
  source: string;
  /** Zorunlu atıf satırı: "© OpenStreetMap katkıları, ODbL 1.0 — ...". */
  attribution: string;
  /** İstanbul Eczacı Odası nöbetçi listesi sayfası bağlantısı. */
  duty_list_url: string;
  /** Kataloğun üretilme tarihi ("2026-12-05"). */
  generated_at?: string;
}

/** GET /health yanıtı — arayüz açılışta sunucu durumunu buradan anlar. */
export interface HealthResponse {
  status: string;
  catalog: {
    rich: number;
    basic: number;
    basic_generated_at: string;
  };
  pharmacies: {
    count: number;
    generated_at: string;
  };
  ocr: {
    tesseract: boolean;
  };
  llm: {
    external_enabled: boolean;
    providers: { name: string; enabled: boolean }[];
  };
}

/** GET /chat/status yanıtı — dış servis onayı gerekli mi? */
export interface ChatStatus {
  external_enabled: boolean;
  consent_required: boolean;
  providers: { name: string; enabled: boolean; model?: string | null }[];
}

/** POST /auth/register ve /auth/login yanıtı: oturum sahibi kullanıcı */
export interface AuthUser {
  id: number;
  name: string;
  email: string;
}

/** POST /auth/register|/auth/login ortak yanıtı (auth.py) */
export interface AuthResponse {
  ok: boolean;
  user: AuthUser;
  /** İmzalı Bearer token — /user/state çağrılarında kullanılır. */
  token: string;
}

/** GET /auth/me yanıtı (token doğrulama + güncel profil) */
export interface MeResponse {
  ok: boolean;
  user: AuthUser;
}

/** POST /chat yanıtı (chatbot.py) */
export interface ChatResponse {
  reply: string;
  intent: string;
  /** Sağlayıcı adı ya da "local" (katalog yanıtı). */
  source: string;
  /** Sağlayıcının model adı; yerel yanıt için null. */
  model: string | null;
  suggestions: string[];
  disclaimer: string;
}

/** Son işlemler listesindeki tek kayıt (oturumluk, AppContext'te tutulur). */
export interface ActivityEntry {
  id: number;
  /** "14:50" biçiminde saat damgası */
  time: string;
  /** Kısa işlem açıklaması */
  text: string;
}

/** Sohbet penceresindeki tek mesaj */
export interface ChatMessage {
  /** Liste anahtarı için kararlı kimlik (index kullanılmaz). */
  id: number;
  role: "user" | "assistant";
  text: string;
  /** true ise mesaj kartı hata olarak stillenir. */
  error?: boolean;
  /** Yanıtın kaynağı: sağlayıcı adı ya da "local". */
  source?: string;
  /** Yanıtın üretildiği model adı (yerel yanıtta null). */
  model?: string | null;
}

// ---------------------------------------------------------------------------
// Uygulama state'i
// ---------------------------------------------------------------------------

/** Ana görünümler (responsive navigasyon) — Sohbet Asistanı yüzen widget'tır */
export type ViewId = "overview" | "scan" | "calendar" | "interactions" | "pharmacies";

/** Kullanım zamanı seçenekleri */
export const TIMES_OF_DAY = ["Sabah", "Öğle", "Akşam", "Gece"] as const;

/** İlaç listesindeki tek kayıt */
export interface MedicationItem {
  name: string;
  /** Kullanım zamanı (ör. Sabah / Akşam) */
  timeOfDay: (typeof TIMES_OF_DAY)[number];
  /** Alındı olarak işaretlenen günler ("YYYY-MM-DD" anahtarları) */
  takenDates: string[];
}
