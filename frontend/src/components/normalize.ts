// Türkçe metin karşılaştırma yardımcısı — DrugDetailModal'dan ayrıldı: React
// bileşeni içermeyen modüller (testler dahil) JSX yükü olmadan import eder.

/** Türkçe karakterleri sadeleştirip küçük harfe çevirir (isim karşılaştırma). */
export function normalizeTrHelper(text: string): string {
  return text
    .toLocaleLowerCase("tr-TR")
    .replace(/̇/g, "") // "İ" küçük harf artifact'ı (birleşik nokta)
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ş/g, "s")
    .replace(/ü/g, "u");
}
