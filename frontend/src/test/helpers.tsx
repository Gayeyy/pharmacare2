// Bileşen testleri için ortak yardımcılar:
//   - renderInApp: bileşeni gerçek AppProvider ile sarar (mock API'lerle).
//   - latestContext: context değerini test için dışarı aktarır.
//   - expectNoAxeViolations: axe-core erişilebilirlik taraması.

import { useEffect } from "react";
import { expect } from "vitest";
import type { ReactNode } from "react";
import { render } from "@testing-library/react";
import AppProvider, { useApp } from "../context/AppContext";
import type { AppContextValue } from "../context/AppContext";

/** Sözleşmeye uygun örnek eczane kaydı. */
export function makePharmacy(overrides: Record<string, unknown> = {}) {
  return {
    name: "Örnek Eczanesi",
    district: "Kadıköy",
    address: "Örnek Cadde 12",
    lat: 41.0,
    lon: 29.0,
    phone: "+90 216 000 00 00",
    hours: "",
    is_24h: false,
    open_now: null,
    status_note: "Açılış saati bilinmiyor",
    distance_km: 0.4,
    ...overrides,
  };
}

export const PHARMACIES_RESPONSE = {
  count: 1,
  pharmacies: [makePharmacy()],
  source: "openstreetmap",
  attribution: "© OpenStreetMap katkıları, ODbL 1.0 — https://www.openstreetmap.org/copyright",
  duty_list_url: "https://www.istanbuleczaciodasi.org.tr/nobetci-eczane/",
  generated_at: "2026-12-05",
};

export const HEALTH_RESPONSE = {
  status: "ok",
  catalog: { rich: 411, basic: 23303, basic_generated_at: "2026-12-05" },
  pharmacies: { count: 5048, generated_at: "2026-12-05" },
  ocr: { tesseract: true },
  llm: { external_enabled: true, providers: [{ name: "pollinations", enabled: true }] },
};

/** En son yakalanan context değeri (test gövdesinde okunur). */
export const latestContext: { current: AppContextValue | null } = { current: null };

/** Context'i yakalayan boş bileşen. */
// oxlint-disable-next-line react/only-export-components -- test yardımcısı: fast refresh yalnız geliştirme sunucusunda anlamlı; bileşen, diğer yardımcılarla aynı test modülünde kalır
function ContextProbe() {
  const value = useApp();
  useEffect(() => {
    latestContext.current = value;
  });
  return null;
}

/** Bileşeni gerçek AppProvider ile render eder; context Probe ile yakalanır. */
export function renderInApp(ui: ReactNode) {
  const view = render(
    <AppProvider>
      <ContextProbe />
      {ui}
    </AppProvider>,
  );
  return view;
}

/** axe-core taraması: ihlal yok (yalnız wcag2a + wcag2aa). */
export async function expectNoAxeViolations(container: ParentNode) {
  const axe = (await import("axe-core")).default;
  const results = await axe.run(container, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] },
  });
  const summary = results.violations.map(
    (v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
  );
  expect(summary).toEqual([]);
}
