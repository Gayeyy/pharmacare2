// Doz durumu ve uyarı sayımı testleri: "saati geçti" kararı ile "uyarı"
// tanımı tek kaynaktan gelir (date.isSlotPast, ui-meta.countWarnings).
// İki gerçek hatanın regresyonu:
//   1) bu geceki dozun öğleden sonra "Gecikti" gösterilmesi,
//   2) "bilinen önemli etkileşim yoktur" kaydının uyarı sayılması.

import { describe, expect, it } from "vitest";
import { isSlotPast } from "../date";
import { countWarnings, sortBySeverity } from "../components/ui-meta";
import { buildShareableSummary } from "../summary";
import type { Interaction, InteractionSeverity } from "../types";

/** Minimal etkileşim kaydı (düzey + ilaç çifti). */
function pair(severity: InteractionSeverity, a: string, b: string): Interaction {
  return {
    drug_a: a,
    drug_b: b,
    ingredient_a: a.toLowerCase(),
    ingredient_b: b.toLowerCase(),
    severity,
    message: "örnek mesaj",
    tts_message: "",
  };
}

describe("isSlotPast", () => {
  it("bugünün Gece dozu hiçbir saatte gecikmiş sayılmaz", () => {
    // Gece 22:00'de başlar; 00:00–05:59 arasında dilim hâlâ sürmektedir.
    for (const hour of [0, 3, 6, 8, 12, 18, 21, 23]) {
      expect(isSlotPast("Gece", hour)).toBe(false);
    }
  });

  it("Sabah / Öğle / Akşam dilimi bitince geçer", () => {
    expect(isSlotPast("Sabah", 8)).toBe(false);
    expect(isSlotPast("Sabah", 12)).toBe(true);
    expect(isSlotPast("Öğle", 16)).toBe(false);
    expect(isSlotPast("Öğle", 17)).toBe(true);
    expect(isSlotPast("Akşam", 21)).toBe(false);
    expect(isSlotPast("Akşam", 22)).toBe(true);
  });
});

describe("countWarnings", () => {
  it("'Bilgi' düzeyi uyarı sayılmaz", () => {
    expect(countWarnings([pair("minor", "Parol", "Zyrtec")])).toEqual({
      major: 0,
      moderate: 0,
      minor: 1,
      total: 0,
    });
  });

  it("'Ciddi' ve 'Önemli' uyarı sayılır, 'Bilgi' ayrı tutulur", () => {
    expect(
      countWarnings([
        pair("major", "Coraspin", "Coumadin"),
        pair("moderate", "Parol", "Coumadin"),
        pair("minor", "Parol", "Zyrtec"),
      ]),
    ).toEqual({ major: 1, moderate: 1, minor: 1, total: 2 });
  });
});

describe("sortBySeverity", () => {
  it("kartları Ciddi → Önemli → Bilgi sırasına dizer", () => {
    const sorted = sortBySeverity([
      pair("minor", "A", "B"),
      pair("moderate", "C", "D"),
      pair("major", "E", "F"),
    ]);
    expect(sorted.map((i) => i.severity)).toEqual(["major", "moderate", "minor"]);
  });
});

describe("paylaşılabilir özet", () => {
  it("yalnız Bilgi kaydı varken uyarı başlığı sayı taşımaz", () => {
    const text = buildShareableSummary([], {
      has_interaction: true,
      has_warning: false,
      checked_count: 2,
      drugs: ["Parol", "Zyrtec"],
      interactions: [pair("minor", "Parol", "Zyrtec")],
      tts_warning: "",
    });
    expect(text).toContain("ETKİLEŞİM UYARILARI\n");
    expect(text).not.toContain("ETKİLEŞİM UYARILARI (");
    expect(text).toContain("[Bilgi] Parol + Zyrtec");
  });

  it("uyarı düzeyindeki kayıtlar başlıkta sayılır ve Türkçe adla yazılır", () => {
    const text = buildShareableSummary([], {
      has_interaction: true,
      has_warning: true,
      checked_count: 2,
      drugs: ["Parol", "Coumadin"],
      interactions: [pair("moderate", "Parol", "Coumadin")],
      tts_warning: "",
    });
    expect(text).toContain("ETKİLEŞİM UYARILARI (1)");
    expect(text).toContain("[Önemli] Parol + Coumadin");
  });
});
