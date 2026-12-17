// last-check.ts testleri: son etkileşim kontrolü ilaç listesi değişmediyse
// geri yüklenir, değiştiyse yüklenmez (yanlış liste için eski karar gösterilmez).

import { beforeEach, describe, expect, it } from "vitest";
import { pickRestorableCheck, readStoredCheck, writeStoredCheck } from "../last-check";
import type { InteractionsResponse, MedicationItem } from "../types";

function meds(...names: string[]): MedicationItem[] {
  return names.map((name) => ({ name, timeOfDay: "Sabah", takenDates: [] }));
}

function result(...drugs: string[]): InteractionsResponse {
  return {
    has_interaction: false,
    has_warning: false,
    checked_count: drugs.length,
    drugs,
    interactions: [],
    tts_warning: "",
  };
}

describe("pickRestorableCheck", () => {
  it("liste aynıysa sonucu döndürür (sıra ve Türkçe karakter farkı önemsizdir)", () => {
    const saved = result("Parol", "Coraspin");
    expect(pickRestorableCheck(saved, meds("CoraSpın", "parol"))).toBe(saved);
  });

  it("liste değiştiyse null döner", () => {
    const saved = result("Parol", "Coraspin");
    expect(pickRestorableCheck(saved, meds("Parol", "Coraspin", "Zyrtec"))).toBeNull();
    expect(pickRestorableCheck(saved, meds("Parol"))).toBeNull();
    expect(pickRestorableCheck(saved, meds("Parol", "Nurofen"))).toBeNull();
  });

  it("boş liste ya da bozuk kayıt için null döner", () => {
    expect(pickRestorableCheck(result(), [])).toBeNull();
    expect(pickRestorableCheck(null, meds("Parol"))).toBeNull();
    expect(
      pickRestorableCheck({ ...result("Parol"), interactions: "bozuk" as never }, meds("Parol")),
    ).toBeNull();
  });
});

describe("saklama hesaba özeldir", () => {
  beforeEach(() => window.localStorage.clear());

  it("aynı hesap okur, başka hesap ve misafir okuyamaz", () => {
    writeStoredCheck("Demo Kullanıcı", result("Parol", "Coraspin"));
    expect(readStoredCheck("Demo Kullanıcı", meds("Parol", "Coraspin"))).not.toBeNull();
    expect(readStoredCheck("Başka Hesap", meds("Parol", "Coraspin"))).toBeNull();
    expect(readStoredCheck(null, meds("Parol", "Coraspin"))).toBeNull();
  });

  it("null yazmak kaydı siler", () => {
    writeStoredCheck("Demo Kullanıcı", result("Parol"));
    writeStoredCheck("Demo Kullanıcı", null);
    expect(readStoredCheck("Demo Kullanıcı", meds("Parol"))).toBeNull();
  });
});
