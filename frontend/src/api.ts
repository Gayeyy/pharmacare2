// PharmaCare backend API istemcisi.
//   - API adresi VITE_API_URL ortam değişkeninden gelir (varsayılan
//     http://127.0.0.1:8000); sabit adres kodda ya da hata metinlerinde yazmaz.
//   - Tüm isteklerde 15 sn zaman aşımı (AbortController) vardır.
//   - Ortak hata sınıfı ApiError: ağ hatasında `network: true` taşır; arayüz
//     "veri sunucusuna ulaşılamadı" bilgisini buradan gösterir.

import type {
  AuthResponse,
  ChatResponse,
  ChatStatus,
  Drug,
  HealthResponse,
  InteractionsResponse,
  LiveDrugResponse,
  MedicationItem,
  MeResponse,
  PharmaciesResponse,
  ScanResponse,
} from "./types";

/** Backend adresi: VITE_API_URL ile değiştirilebilir (frontend/.env). */
export const API_URL: string = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000";

/** Tüm isteklere uygulanan zaman aşımı (ms). */
const REQUEST_TIMEOUT_MS = 15000;

/** Sunucuya ulaşılamadığında (ağ hatası / zaman aşımı) gösterilen mesaj. */
export const SERVER_UNREACHABLE_MESSAGE =
  "Veri sunucusuna ulaşılamadı. Sunucunun çalıştığından emin olup tekrar deneyin.";

/**
 * Ortak API hatası: HTTP durumu ya da ağ hatası.
 * `network === true` iken sorun sunucuya ulaşamamaktır (zaman aşımı dahil).
 */
export class ApiError extends Error {
  readonly network: boolean;
  readonly status: number | null;

  constructor(message: string, options?: { network?: boolean; status?: number }) {
    super(message);
    this.name = "ApiError";
    this.network = options?.network ?? false;
    this.status = options?.status ?? null;
  }
}

/** Backend'in {"detail": "..."} biçimindeki hata mesajını çıkarır. */
async function detailFromResponse(response: Response): Promise<string | null> {
  try {
    const data = (await response.json()) as { detail?: unknown };
    if (typeof data?.detail === "string" && data.detail) return data.detail;
  } catch {
    /* gövde JSON değilse yoksay */
  }
  return null;
}

/**
 * Tek istek noktası: zaman aşımı + ortak hata sınıflandırması.
 * Ağ hatası / zaman aşımı -> ApiError(network: true, SERVER_UNREACHABLE_MESSAGE).
 */
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, { ...init, signal: controller.signal });
  } catch {
    // AbortError (zaman aşımı) ya da TypeError (bağlantı kurulamadı)
    throw new ApiError(SERVER_UNREACHABLE_MESSAGE, { network: true });
  } finally {
    window.clearTimeout(timer);
  }
  if (!response.ok) {
    const detail = await detailFromResponse(response);
    throw new ApiError(
      detail ?? `İstek başarısız oldu (HTTP ${response.status}).`,
      { status: response.status },
    );
  }
  return (await response.json()) as T;
}

// ---------------------------------------------------------------------------
// Sağlık / durum uçları
// ---------------------------------------------------------------------------

/** GET /health — arayüz açılışta "veri sunucusu bağlı değil" bandı için. */
export async function fetchHealth(): Promise<HealthResponse> {
  return request<HealthResponse>("/health");
}

/** GET /chat/status — dış yapay zekâ onayı gerekli mi? */
export async function fetchChatStatus(): Promise<ChatStatus> {
  return request<ChatStatus>("/chat/status");
}

// ---------------------------------------------------------------------------
// İlaç kataloğu
// ---------------------------------------------------------------------------

/**
 * GET /drugs — katalogda arama. q yoksa zengin katalogdan ilk limit kayıt;
 * q varsa önce zengin, sonra temel katalogda arar (zengin kayıtlar önce).
 */
export async function fetchDrugs(q?: string, limit?: number): Promise<Drug[]> {
  const params = new URLSearchParams();
  if (q && q.trim()) params.set("q", q.trim());
  if (typeof limit === "number") params.set("limit", String(limit));
  const qs = params.toString();
  const data = await request<{ count?: number; drugs?: Drug[] }>(
    `/drugs${qs ? `?${qs}` : ""}`,
  );
  return data.drugs ?? [];
}

/**
 * GET /live-drug — TİTCK prospektüs portalından canlı arama.
 * Hata durumunda da HTTP 200 döner: ok=false + error + message (Türkçe).
 */
export async function fetchLiveDrug(q: string): Promise<LiveDrugResponse> {
  const params = new URLSearchParams({ q: q.trim() });
  return request<LiveDrugResponse>(`/live-drug?${params.toString()}`);
}

/** GET /live-drug hata durumunda gösterilecek mesaj (sözleşmedeki metin). */
export function liveDrugErrorMessage(response: LiveDrugResponse): string {
  return response.message || "Prospektüs hizmetine şu an erişilemiyor. Lütfen daha sonra tekrar deneyin.";
}

// ---------------------------------------------------------------------------
// Tarama (/scan)
// ---------------------------------------------------------------------------

/** Görseli FormData ile /scan endpoint'ine gönderir. */
export async function scanImage(file: File): Promise<ScanResponse> {
  const form = new FormData();
  form.append("file", file, file.name);
  return request<ScanResponse>("/scan", { method: "POST", body: form });
}

/**
 * Eşleşme bulunamadığında / sunucuya ulaşılamadığında kullanılan "no_match"
 * yanıtı: hiçbir ilaç uydurulmaz; arayüz elle seçim alanı gösterir.
 */
export function makeNoMatchScan(note: string, suggestions: string[] = []): ScanResponse {
  return {
    found: false,
    method: "no_match",
    confidence: 0,
    note,
    drug: null,
    tts_summary:
      "Görselden okunabilir bir ilaç adı çıkarılamadı veya katalogda eşleşme " +
      "bulunamadı. Lütfen doğru ilacı listeden seçip onaylayın.",
    suggestions,
    expiry_date: null,
    expiry_status: "unknown",
    expiry_note: "",
  };
}

/**
 * Sunucu taramaya yanıt vermeyince kullanılan yanıt: rastgele ilaç gösterilmez,
 * "ilaç okunamadı / sunucuya ulaşılamadı" mesajı + elle seçim yönlendirmesi.
 */
export function makeUnreachableScan(): ScanResponse {
  return makeNoMatchScan(
    `${SERVER_UNREACHABLE_MESSAGE} İlaç okunamadı; doğru ilacı aşağıdaki alandan seçebilirsiniz.`,
  );
}

/** Backend kapalıyken gösterilecek yerel demo ilaç (yalnızca demo modunda). */
export const DEMO_DRUG: Drug = {
  brand: "Parol",
  active_ingredient: "Parasetamol",
  category: "Ağrı kesici ve ateş düşürücü",
  usage:
    "Ağrı ve ateş için kullanılır. Gerekirse 6 saat arayla 500 mg alınır; günde en fazla 4 tablet kullanılır.",
  side_effects: ["Bulantı", "Karın ağrısı", "Nadiren alerjik döküntü", "Aşırı dozda karaciğer hasarı"],
  interacts_with: ["warfarin", "karbamazepin", "alkol"],
};

/** Demo modunda gösterilecek örnek tarama yanıtı (açıkça "demo" etiketli). */
export function makeDemoScan(drug: Drug, note: string): ScanResponse {
  return {
    found: false,
    method: "demo",
    confidence: 0,
    note,
    drug,
    tts_summary: `${drug.brand}. Etken maddesi ${drug.active_ingredient}. ${drug.usage} Olası yan etkileri: ${drug.side_effects.join(", ")}.`,
    expiry_date: null,
    expiry_status: "unknown",
    expiry_note: "",
  };
}

/** "Doğru İlacı Seç" alanından gelen manuel seçim için tarama sonucu üretir. */
export function makeManualScan(drug: Drug): ScanResponse {
  const usagePart = drug.usage ? ` ${drug.usage}` : "";
  const effectsPart =
    drug.side_effects.length > 0 ? ` Olası yan etkileri: ${drug.side_effects.join(", ")}.` : "";
  return {
    found: true,
    method: "manual",
    confidence: 100,
    note: `Manuel seçim: ${drug.brand} katalog bilgileri gösteriliyor (otomatik tarama sonucu değil).`,
    drug,
    tts_summary:
      `${drug.brand}. Etken maddesi ${drug.active_ingredient}.${usagePart}${effectsPart}`,
    expiry_date: null,
    expiry_status: "unknown",
    expiry_note: "",
  };
}

// ---------------------------------------------------------------------------
// Etkileşim kontrolü (/check-interactions)
// ---------------------------------------------------------------------------

/** İlaç listesini /check-interactions endpoint'ine gönderir. */
export async function checkInteractions(drugs: string[]): Promise<InteractionsResponse> {
  return request<InteractionsResponse>("/check-interactions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ drugs }),
  });
}

// ---------------------------------------------------------------------------
// Sohbet (/chat)
// ---------------------------------------------------------------------------

/**
 * Sohbet asistanına mesaj gönderir (POST /chat). Bağlam olarak kullanıcının
 * mevcut ilaç listesi, son taranan ilaç ve dış servis izni gönderilir.
 * allowExternal=false iken yalnız katalog yanıtı üretilir (dış çağrı yok).
 */
export async function sendChatMessage(
  message: string,
  currentDrugs: string[],
  scannedDrug: Drug | null,
  allowExternal: boolean,
): Promise<ChatResponse> {
  return request<ChatResponse>("/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message,
      current_drugs: currentDrugs,
      scanned_drug: scannedDrug,
      allow_external: allowExternal,
    }),
  });
}

// ---------------------------------------------------------------------------
// Eczaneler (/nearby-pharmacies)
// ---------------------------------------------------------------------------

/**
 * Yakındaki eczaneleri getirir (GET /nearby-pharmacies). lat/lon verilirse
 * mesafeye göre sıralanır; query ad/semt/adres filtresi uygular; limit en
 * çok 50 olabilir (varsayılan 20).
 */
export async function fetchNearbyPharmacies(options?: {
  lat?: number;
  lon?: number;
  query?: string;
  limit?: number;
}): Promise<PharmaciesResponse> {
  const params = new URLSearchParams();
  if (typeof options?.lat === "number" && typeof options?.lon === "number") {
    params.set("lat", String(options.lat));
    params.set("lon", String(options.lon));
  }
  if (options?.query) params.set("query", options.query);
  if (typeof options?.limit === "number") params.set("limit", String(options.limit));
  const qs = params.toString();
  return request<PharmaciesResponse>(`/nearby-pharmacies${qs ? `?${qs}` : ""}`);
}

// ---------------------------------------------------------------------------
// Üyelik / oturum (/auth/*) ve kullanıcı verisi (/user/state)
// ---------------------------------------------------------------------------

/** Yeni üye kaydı (POST /auth/register). */
export async function registerUser(
  name: string,
  email: string,
  password: string,
): Promise<AuthResponse> {
  return request<AuthResponse>("/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, email, password }),
  });
}

/** Üye girişi (POST /auth/login) — demo hesap da buradan geçer. */
export async function loginUser(email: string, password: string): Promise<AuthResponse> {
  return request<AuthResponse>("/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
}

/** Token'ı doğrulayıp kullanıcı profilini getirir (GET /auth/me). */
export async function fetchMe(token: string): Promise<MeResponse> {
  return request<MeResponse>("/auth/me", {
    headers: { Authorization: `Bearer ${token}` },
  });
}

/** Kullanıcının hesaptaki ilaç listesini / doz planını getirir (GET /user/state). */
export async function fetchUserState(token: string): Promise<MedicationItem[]> {
  const data = await request<{ medications?: MedicationItem[] }>("/user/state", {
    headers: { Authorization: `Bearer ${token}` },
  });
  return data.medications ?? [];
}

/** İlaç listesini / doz planını hesaba kaydeder (PUT /user/state). */
export async function saveUserState(
  token: string,
  medications: MedicationItem[],
): Promise<boolean> {
  await request<unknown>("/user/state", {
    method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ medications }),
  });
  return true;
}
