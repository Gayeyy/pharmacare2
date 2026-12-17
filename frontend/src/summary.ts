// Paylaşılabilir ilaç / etkileşim özeti yardımcıları:
//   - buildShareableSummary: ilaç listesini, aktif etkileşim uyarılarını, gün
//     içi planı ve günlük doz ilerlemesini tek bir düzenli metne dönüştürür
//     ("Özeti Kopyala" butonunun içeriği).
//   - buildSummaryHtml: aynı içeriği "Yazdır / Kaydet" için sade, yazıcı dostu
//     HTML sayfasına çevirir.
//   - copyTextToClipboard: metni panoya kopyalar (Clipboard API + eski
//     execCommand yedeği).
//   - printSummary: yeni sekmede yazdırma penceresi açar; tarayıcı pop-up
//     engellediyse false döner.

import { todayKey } from "./date";
import { formatExpiryTr } from "./expiry";
import { countWarnings, TIME_SLOT_META, severityMeta } from "./components/ui-meta";
import type { ExpiryInfo, InteractionsResponse, MedicationItem } from "./types";

const DISCLAIMER_TEXT =
  "Bu özet bilgilendirme amaçlıdır; teşhis ve tedavi için doktorunuza veya eczacınıza danışın.";

interface Section {
  title: string;
  lines: string[];
}

/** Özetin bölümlerini kurar; hem metin hem HTML sürümü bu yapıdan üretilir. */
function buildSections(
  medications: MedicationItem[],
  interactions: InteractionsResponse | null,
  expiry?: ExpiryInfo | null,
): Section[] {
  const today = todayKey();
  const takenCount = medications.filter((m) => m.takenDates.includes(today)).length;

  const listSection: Section = {
    title: `İLAÇ LİSTEM${medications.length > 0 ? ` (${medications.length} ilaç)` : ""}`,
    lines: medications.length
      ? medications.map((m) => `• ${m.name} — ${m.timeOfDay}`)
      : ["• İlaç listeniz şu anda boş."],
  };

  // Uyarı sayımı tek tanımdan gelir (ui-meta.countWarnings): yalnız Ciddi ve
  // Önemli uyarıdır; Bilgi düzeyi ayrı, uyarı sayılmayan kayıttır.
  const warnings = countWarnings(interactions?.interactions ?? []);
  const warningRows = (interactions?.interactions ?? []).filter(
    (i) => i.severity === "major" || i.severity === "moderate",
  );
  const infoRows = (interactions?.interactions ?? []).filter(
    (i) => i.severity !== "major" && i.severity !== "moderate",
  );

  let interactionLines: string[];
  if (!interactions) {
    interactionLines = ["• Henüz etkileşim kontrolü yapılmadı."];
  } else if (interactions.interactions.length === 0 && (interactions.uncovered?.length ?? 0) === 0) {
    interactionLines = [
      `• Bilinen etkileşim bulunamadı (${interactions.checked_count} ilaç kontrol edildi).`,
    ];
  } else if (warnings.total === 0 && infoRows.length === 0) {
    interactionLines = [
      // uncovered dolu: asla "etkileşim yok" denmez.
      `• Kontrol edilebilen ${interactions.checked_count} ilaç arasında bilinen etkileşim bulunamadı; ancak şu ilaçların etkileşim verisi yok: ${(interactions.uncovered ?? []).join(", ")}.`,
    ];
  } else {
    interactionLines = [
      ...warningRows.map(
        (i) => `• [${severityMeta(i.severity).textLabel}] ${i.drug_a} + ${i.drug_b} — ${i.message}`,
      ),
      ...infoRows.map(
        (i) => `• [Bilgi] ${i.drug_a} + ${i.drug_b} — ${i.message}`,
      ),
    ];
  }
  if (interactions && interactions.interactions.length > 0 && interactions.uncovered?.length) {
    interactionLines.push(
      `• Not: Şu ilaçların etkileşim verisi yok, kontrol edilemedi: ${interactions.uncovered.join(", ")}.`,
    );
  }
  const interactionSection: Section = {
    title: `ETKİLEŞİM UYARILARI${warnings.total > 0 ? ` (${warnings.total})` : ""}`,
    lines: interactionLines,
  };

  // SKT bölümü: yalnızca son taranan ilaç için SKT bilgisi varsa eklenir.
  const expirySection: Section | null = expiry
    ? {
        title: "SON KULLANMA TARİHİ (SKT)",
        lines: [
          expiry.status === "expired"
            ? `• ${expiry.drugName}: SKT GEÇMİŞ (${formatExpiryTr(expiry.date)}) — bu ilacı KULLANMAYIN; eczacınıza danışarak imha edin.`
            : expiry.status === "soon"
              ? `• ${expiry.drugName}: SKT yaklaşıyor (${formatExpiryTr(expiry.date)}) — 30 gün içinde sona eriyor.`
              : `• ${expiry.drugName}: SKT ${formatExpiryTr(expiry.date)} — geçerli.`,
        ],
      }
    : null;

  const planSection: Section = {
    title: "GÜN İÇİ PLANIM",
    lines: TIME_SLOT_META.map((slot) => {
      const names = medications.filter((m) => m.timeOfDay === slot.time).map((m) => m.name);
      return `${slot.time} (${slot.range}): ${
        names.length > 0 ? names.join(", ") : "—"
      }`;
    }),
  };

  const dosePct =
    medications.length > 0 ? Math.round((takenCount / medications.length) * 100) : null;
  const doseSection: Section = {
    title: "BUGÜN ALINAN DOZ",
    lines: [
      medications.length > 0
        ? `${takenCount} / ${medications.length} tamamlandı${dosePct !== null ? ` (%${dosePct})` : ""}`
        : "—",
    ],
  };

  const sections = [listSection, interactionSection];
  if (expirySection) sections.push(expirySection);
  sections.push(planSection, doseSection);
  return sections;
}

/** Kopyalanabilir tek parça düz metin özeti üretir. */
export function buildShareableSummary(
  medications: MedicationItem[],
  interactions: InteractionsResponse | null,
  expiry?: ExpiryInfo | null,
): string {
  const parts: string[] = [
    "PharmaCare — İlaç ve Etkileşim Özeti",
    `${new Date().toLocaleString("tr-TR")}`,
  ];
  for (const section of buildSections(medications, interactions, expiry)) {
    parts.push("");
    parts.push(section.title);
    parts.push(...section.lines);
  }
  parts.push("");
  parts.push(DISCLAIMER_TEXT);
  return parts.join("\n");
}

/** "Yazdır / Kaydet" için sade, yazıcı dostu HTML sayfası üretir. */
export function buildSummaryHtml(
  medications: MedicationItem[],
  interactions: InteractionsResponse | null,
  expiry?: ExpiryInfo | null,
): string {
  const escape = (value: string) =>
    value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const body = buildSections(medications, interactions, expiry)
    .map(
      (section) =>
        `<section><h2>${escape(section.title)}</h2><ul>` +
        section.lines.map((line) => `<li>${escape(line)}</li>`).join("") +
        "</ul></section>",
    )
    .join("");
  return [
    "<!doctype html>",
    '<html lang="tr"><head><meta charset="utf-8" />',
    "<title>PharmaCare — İlaç ve Etkileşim Özeti</title>",
    "<style>",
    "body{font-family:'Segoe UI',Arial,sans-serif;color:#1e293b;margin:32px;line-height:1.55;}",
    "h1{color:#15191c;margin:0 0 4px;font-size:22px;}",
    ".date{color:#64748b;font-size:13px;margin-bottom:20px;}",
    "h2{color:#1e93a8;font-size:15px;margin:20px 0 8px;border-bottom:2px solid #dceaf8;",
    "padding-bottom:4px;letter-spacing:.4px;}",
    "ul{margin:0;padding-left:18px;}li{margin:4px 0;font-size:13px;}",
    "footer{margin-top:28px;padding-top:12px;border-top:1px solid #e2e8f0;color:#64748b;",
    "font-size:12px;}",
    "@media print{body{margin:12mm;}}",
    "</style></head><body>",
    "<h1>PharmaCare — İlaç ve Etkileşim Özeti</h1>",
    `<p class="date">${new Date().toLocaleString("tr-TR")}</p>`,
    body,
    `<footer>${DISCLAIMER_TEXT}</footer>`,
    "</body></html>",
  ].join("");
}

/** Metni panoya kopyalar; başarısız olursa eski execCommand yöntemini dener. */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Clipboard API kullanılamadı — eski yöntemi dene
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/**
 * HTML içeriğini yeni sekmede yazdırma penceresine açar. Tarayıcı pop-up
 * engellediyse false döner (arayüz kullanıcıyı bilgilendirir).
 */
export function printSummary(html: string): boolean {
  const win = window.open("", "_blank", "width=720,height=920");
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  window.setTimeout(() => {
    win.focus();
    win.print();
  }, 250);
  return true;
}

/** Metni .txt dosyası olarak indirir (hekim/eczacı ile paylaşım için). */
export function downloadTextFile(filename: string, text: string): void {
  // Başta BOM (U+FEFF): Windows Notepad gibi editörlerin dosyayı UTF-8 olarak
  // tanımasını ve Türkçe karakterleri doğru göstermesini sağlar.
  const blob = new Blob([`﻿${text}`], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
