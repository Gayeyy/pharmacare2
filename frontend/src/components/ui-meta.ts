// ui.tsx'ten ayrılan paylaşılan meta veriler — React bileşeni içermez:
// şiddet (major / moderate / minor) etiket/renk bilgisi ve saat dilimi meta'sı.
// (Fast refresh yalnız bileşen dosyalarında çalışır; sabitler buradan okunur.)

import { Info, Moon, Siren, Sun, Sunrise, Sunset, TriangleAlert } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { InteractionSeverity } from "../types";
import { TIMES_OF_DAY } from "../types";

// ---------------------------------------------------------------------------
// Şiddet (MAJOR / MODERATE / MINOR): etiket, ikon, rozet ve kart stilleri —
// tek kaynak (MedicationList, DrugDetailModal, özet metni buradan okur).
// Kullanıcıya görünen ad tek ve Türkçe: Ciddi / Önemli / Bilgi. Katalogdaki
// İngilizce düzey kodları (major …) arayüz metnine girmez.
// ---------------------------------------------------------------------------

export const SEVERITY_META: Record<
  InteractionSeverity,
  {
    label: string;
    icon: LucideIcon;
    /** Rozet zemini (etiket pill'leri). */
    badge: string;
    /** İlaç adı çipi. */
    chip: string;
    /** Etkileşim kartı çerçevesi/zemini (tam çerçeve — yan şerit yok). */
    card: string;
    /** Düz metin etiketi (özet raporu gibi ikonsuz yerler için). */
    textLabel: string;
  }
> = {
  major: {
    label: "Ciddi",
    icon: Siren,
    badge: "bg-danger text-white",
    chip: "bg-card text-danger ring-danger/40",
    card: "border border-danger/30 bg-danger-soft text-danger",
    textLabel: "Ciddi",
  },
  moderate: {
    label: "Önemli",
    icon: TriangleAlert,
    badge: "bg-warning text-white",
    chip: "bg-card text-warning ring-warning/40",
    card: "border border-warning/30 bg-warning-soft text-warning",
    textLabel: "Önemli",
  },
  minor: {
    label: "Bilgi",
    icon: Info,
    badge: "bg-body text-white",
    chip: "bg-card text-body ring-line-strong",
    card: "border border-line bg-subtle text-body",
    textLabel: "Bilgi",
  },
};

/** Şiddet sırası: uyarı kartları ekranda en olandan en hafife doğru listelenir. */
const SEVERITY_ORDER: Record<string, number> = { major: 0, moderate: 1, minor: 2 };

/**
 * Uyarı sayımı — tek tanım (ana ekran, kontrol ekranı ve paylaşılabilir özet
 * buradan okur). Uyarı yalnız "Ciddi" ve "Önemli" düzeyindedir; "Bilgi"
 * düzeyi (bilinen önemli bir etkileşim yoktur) uyarı sayılmaz.
 */
export function countWarnings(list: readonly { severity: string }[]) {
  let major = 0;
  let moderate = 0;
  let minor = 0;
  for (const item of list) {
    if (item.severity === "major") major += 1;
    else if (item.severity === "moderate") moderate += 1;
    else minor += 1;
  }
  return { major, moderate, minor, total: major + moderate };
}

/** Çiftleri uyarı düzeyine göre sıralar: Ciddi → Önemli → Bilgi. */
export function sortBySeverity<T extends { severity: string }>(list: readonly T[]): T[] {
  return [...list].sort(
    (a, b) => (SEVERITY_ORDER[a.severity] ?? 1) - (SEVERITY_ORDER[b.severity] ?? 1),
  );
}

/** Bilinmeyen seviye için güvenli varsayılan. */
export function severityMeta(severity: string) {
  return SEVERITY_META[
    (severity as InteractionSeverity) in SEVERITY_META
      ? (severity as InteractionSeverity)
      : "moderate"
  ];
}

// ---------------------------------------------------------------------------
// Saat dilimleri (Sabah/Öğle/Akşam/Gece): ikon + saat aralığı — tek kaynak.
// ---------------------------------------------------------------------------

export const TIME_SLOT_META: {
  time: (typeof TIMES_OF_DAY)[number];
  icon: LucideIcon;
  range: string;
}[] = [
  { time: "Sabah", icon: Sunrise, range: "06:00–11:59" },
  { time: "Öğle", icon: Sun, range: "12:00–16:59" },
  { time: "Akşam", icon: Sunset, range: "17:00–21:59" },
  { time: "Gece", icon: Moon, range: "22:00–05:59" },
];

/** Saat dilimi adından meta; bilinmeyen ad için Sabah meta'sı döner. */
export function timeSlotMeta(time: string) {
  return TIME_SLOT_META.find((slot) => slot.time === time) ?? TIME_SLOT_META[0];
}
