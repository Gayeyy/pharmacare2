// Tarih yardımcıları — yerel saat dilimi, "YYYY-MM-DD" anahtarları.

/** Türkçe kısa gün adları (Pazartesi bazlı hafta için). */
export const WEEKDAYS_TR = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"] as const;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Date -> "YYYY-MM-DD" (yerel saat dilimi). */
export function dateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Bugünün anahtarı. */
export function todayKey(): string {
  return dateKey(new Date());
}

/** n gün sonrası/öncesine ait yeni Date. */
export function addDays(base: Date, n: number): Date {
  const d = new Date(base);
  d.setDate(d.getDate() + n);
  return d;
}

/** Verilen tarihi iç haftanın Pazartesi'sine çevirir. */
export function mondayOfWeek(base: Date): Date {
  const d = new Date(base);
  const shift = (d.getDay() + 6) % 7; // Pzt=0 ... Paz=6
  d.setDate(d.getDate() - shift);
  return d;
}

/** "12 Mar" gibi kısa Türkçe görüntüleme metni. */
export function formatDayShort(d: Date): string {
  return d.toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
}

/** "28 Kasım 2026 Cumartesi" gibi uzun görüntüleme metni. */
export function formatDayLong(d: Date): string {
  return d.toLocaleDateString("tr-TR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** Saate göre Türkçe selamlama: Günaydın / İyi günler / İyi akşamlar. */
export function greetingTr(now: Date = new Date()): string {
  const hour = now.getHours();
  if (hour >= 6 && hour < 12) return "Günaydın";
  if (hour >= 12 && hour < 18) return "İyi günler";
  return "İyi akşamlar";
}

/**
 * Bir saat diliminin BUGÜNKÜ dozunun artık "saati geçti" olup olmadığı.
 * Tek kaynak: ana ekran zaman çizgisi, Haftalık plan ve İlaçlarım buradan okur.
 *
 * Gece dilimi (22:00–05:59) takvim günü değişince kapandığı için bugünün Gece
 * dozu hiçbir zaman gecikmiş sayılmaz: o doz bu akşam 22:00'de başlar. Dün
 * gece alınmayan doz, geçmiş günün hücresinde "alınmadı" olarak kalır.
 */
export function isSlotPast(timeOfDay: string, hour: number): boolean {
  if (timeOfDay === "Sabah") return hour >= 12;
  if (timeOfDay === "Öğle") return hour >= 17;
  if (timeOfDay === "Akşam") return hour >= 22;
  return false; // Gece
}

/** Adın ilk sözcüğü ("Ayşe Yılmaz" -> "Ayşe"); boşsa boş döner. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "";
}
