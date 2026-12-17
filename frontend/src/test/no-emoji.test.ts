// Kullanıcıya görünen metinlerde emoji / unicode ikon yasak.
// lucide-react vektör ikonları dışında hiçbir emoji kod noktası kaynakta
// yer almaz. Aralıklar: U+1F000-U+1FAFF (emoji), U+2600-U+27BF (sembol/
// dingbat ikonlar), varyasyon seçici U+FE0F, U+2B00-U+2BFF (ok/yön ikonları).

import { describe, expect, it } from "vitest";

// Vite modül grafiği üzerinden src dosyalarına erişir (node:fs gerekmez).
const sources = import.meta.glob<string>("./**/*.{ts,tsx}", {
  eager: true,
  query: "?raw",
  import: "default",
});

// Varyasyon seçici U+FE0F birleşik karakterdir; karakter sınıfı içinde yanlış
// okunabilir (no-misleading-character-class). Anlamı değiştirmeden ayrık
// alternatif olarak yazılır: her iki biçim de aynı kod noktalarını eşler.
const EMOJI_PATTERN = new RegExp(
  "[\\u{1F000}-\\u{1FAFF}\\u{2600}-\\u{27BF}\\u{2B00}-\\u{2BFF}\\u{1F1E6}-\\u{1F1FF}]|\\u{FE0F}",
  "gu",
);

describe("emoji yasağı", () => {
  it("src içinde hiçbir dosyada emoji kod noktası geçmez", () => {
    const offenders: string[] = [];
    for (const [file, content] of Object.entries(sources)) {
      const matches = content.match(EMOJI_PATTERN);
      if (matches) {
        offenders.push(`${file}: ${[...new Set(matches)].join(" ")}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
