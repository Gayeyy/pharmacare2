// expiry.ts testleri: ayrıştırılamayan tarih asla "ok" sayılmaz.

import { describe, expect, it } from "vitest";
import { EXPIRY_NOTES, expiryStatus, formatExpiryTr, parseExpiryInput } from "../expiry";

/** Bugüne göre ISO tarih üretir (gün ofsetiyle). */
function isoFromToday(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

describe("expiryStatus", () => {
  it("ayrıştırılamayan tarih 'unknown' döner — asla 'ok' değil", () => {
    // 30 Şubat diye bir gün yok: JS Date geçersiz tarih üretir.
    expect(expiryStatus("2027-02-30")).toBe("unknown");
    expect(expiryStatus("geçersiz")).toBe("unknown");
    expect(expiryStatus("")).toBe("unknown");
  });

  it("geçmiş tarih 'expired' döner", () => {
    expect(expiryStatus(isoFromToday(-10))).toBe("expired");
  });

  it("30 gün içindeki tarih 'soon' döner", () => {
    expect(expiryStatus(isoFromToday(10))).toBe("soon");
  });

  it("uzak tarih 'ok' döner", () => {
    expect(expiryStatus(isoFromToday(60))).toBe("ok");
  });
});

describe("parseExpiryInput", () => {
  it("kabul edilen biçimleri ISO'ya çevirir", () => {
    expect(parseExpiryInput("08/26")).toBe("2026-08-31"); // ayın son günü
    expect(parseExpiryInput("08.2026")).toBe("2026-08-31");
    expect(parseExpiryInput("31.12.2026")).toBe("2026-12-31");
    expect(parseExpiryInput("2026-12-31")).toBe("2026-12-31");
  });

  it("geçersiz girişte null döner — tahmin üretilmez", () => {
    expect(parseExpiryInput("abc")).toBeNull();
    expect(parseExpiryInput("32.13.2026")).toBeNull();
    expect(parseExpiryInput("2027-02-30")).toBeNull();
  });
});

describe("metin yardımcıları", () => {
  it("formatExpiryTr Türkçe biçim verir", () => {
    expect(formatExpiryTr("2026-12-31")).toBe("31.12.2026");
  });

  it("her durum için Türkçe not vardır (unknown dahil)", () => {
    for (const status of ["expired", "soon", "ok", "unknown"] as const) {
      expect(EXPIRY_NOTES[status].length).toBeGreaterThan(5);
    }
    expect(EXPIRY_NOTES.unknown).toContain("okunamadı");
  });
});
