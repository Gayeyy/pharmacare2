// SKT (Son Kullanma Tarihi) yardımcıları — backend'deki detect_expiry ile aynı
// kuralları frontend tarafında uygular:
//   - parseExpiryInput: manuel girişteki tarih metnini ISO "YYYY-MM-DD"'ye
//     çevirir. Kabul edilen biçimler:
//         MM/YY (ör. 08/26) · MM/YYYY veya MM.YYYY (ör. 08/2026)
//         DD.MM.YYYY (ör. 31.12.2026) · YYYY-MM-DD (ör. 2026-12-31)
//     Gün içermeyen biçimlerde ayın SON GÜNÜ kabul edilir (o ay geçerli).
//   - expiryStatus: tarihe göre "expired" (geçmiş) / "soon" (30 gün içinde) /
//     "ok" (geçerli) / "unknown" (ayrıştırılamadı — asla "ok" varsayılmaz)
//     döndürür.
//   - formatExpiryTr: ISO tarihi "31.12.2026" biçiminde gösterir.
// Geçersiz girişte parseExpiryInput null döner — tahmin üretilmez.

import type { ExpiryStatus } from "./types";

/** Ayın gün sayısı (artık yıl dahil). */
function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

/** Yıl/ay/gün değerlerinden ISO tarih üretir; geçersizse null döner. */
function buildIso(year: number, month: number, day: number): string | null {
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return null;
  }
  if (year < 2000 || year > 2099 || month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  const iso = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  // Gerçekten ayrıştırılabilir mi doğrula (ör. 2027-02-30 → null)
  const check = new Date(iso);
  if (Number.isNaN(check.getTime())) return null;
  return iso;
}

/** Ayın son gününün ISO tarihi (gün bilgisi verilmeyen SKT biçimleri için). */
function endOfMonthIso(year: number, month: number): string | null {
  return buildIso(year, month, daysInMonth(year, month));
}

/**
 * Manuel SKT girişini ISO tarihe çevirir.
 * MM/YY biçiminde 2 haneli yıl 2000'li kabul edilir (26 -> 2026).
 */
export function parseExpiryInput(input: string): string | null {
  const raw = input.trim().replace(/\s+/g, "");
  if (!raw) return null;

  // YYYY-MM-DD / YYYY.MM.DD / YYYY/MM/DD
  let m = raw.match(/^(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return buildIso(Number(m[1]), Number(m[2]), Number(m[3]));

  // DD.MM.YYYY / DD/MM/YYYY
  m = raw.match(/^(\d{1,2})[./](\d{1,2})[./](20\d{2})$/);
  if (m) return buildIso(Number(m[3]), Number(m[2]), Number(m[1]));

  // MM/YYYY / MM.YYYY
  m = raw.match(/^(\d{1,2})[./](20\d{2})$/);
  if (m) return endOfMonthIso(Number(m[2]), Number(m[1]));

  // MM/YY (ör. 08/26)
  m = raw.match(/^(\d{1,2})\/(\d{2})$/);
  if (m) return endOfMonthIso(2000 + Number(m[2]), Number(m[1]));

  return null;
}

/** ISO tarihe göre SKT durumunu hesaplar (bugün = tarayıcı saati). */
export function expiryStatus(isoDate: string): ExpiryStatus {
  // Katı ayrıştırma: yalnız "YYYY-MM-DD" ve gerçekten var olan tarih kabul
  // edilir. V8 "2027-02-30" gibi girdileri sessizce yuvarladığı için Date
  // parse'ına güvenilmez; bileşen bazlı doğrulama yapılır.
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "unknown";
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12) return "unknown";
  if (day < 1 || day > daysInMonth(year, month)) return "unknown";
  const end = new Date(year, month - 1, day, 23, 59, 59);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (end < today) return "expired";
  const in30Days = new Date(today);
  in30Days.setDate(in30Days.getDate() + 30);
  in30Days.setHours(23, 59, 59);
  return end <= in30Days ? "soon" : "ok";
}

/** ISO ("2026-12-31") tarihi Türkçe "31.12.2026" biçiminde gösterir. */
export function formatExpiryTr(isoDate: string): string {
  const [y, m, d] = isoDate.split("-");
  if (!y || !m || !d) return isoDate;
  return `${d}.${m}.${y}`;
}

/** Duruma göre kullanılan Türkçe uyarı metinleri. */
export const EXPIRY_NOTES: Record<ExpiryStatus, string> = {
  expired:
    "Bu ilacın son kullanma tarihi GEÇMİŞ. Kullanmayın; eczacınıza danışarak imha edin.",
  soon:
    "Son kullanma tarihi 30 gün içinde sona eriyor — yeni kutu temin etmeyi planlayın.",
  ok: "Son kullanma tarihi geçerli.",
  unknown: "Son kullanma tarihi okunamadı; kutu üzerindeki tarihi elle girebilirsiniz.",
};

/** Giriş kutusu için örnek biçim ipucu. */
export const EXPIRY_PLACEHOLDER = "ör. 08/26, 08.2026, 31.12.2026";
