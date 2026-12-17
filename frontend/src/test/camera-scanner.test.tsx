// CameraScanner regresyon testi: sonuç kartındaki son kullanma tarihi formu
// (ExpiryPanel) başka bir formun İÇİNDE KALMAMALIDIR. Dış sarmalayıcı form
// "Kontrol et" düğmesinin sayfayı yeniden yükletip okutma sonucunu
// kaybettirmişti (React: "<form> cannot be a descendant of <form>").
// Bileşen kamera açmadan, örnek bir okutma sonucuyla (manuel seçim) test
// edilir; ExpiryPanel'in bilinmeyen SKT durumu manuel giriş formunu basar.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, waitFor } from "@testing-library/react";
import CameraScanner from "../components/CameraScanner";
import { HEALTH_RESPONSE, latestContext, renderInApp } from "./helpers";
import { DEMO_DRUG, fetchHealth, makeManualScan } from "../api";

vi.mock("../api", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchHealth: vi.fn(),
  fetchDrugs: vi.fn(async () => []),
  scanImage: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(fetchHealth).mockResolvedValue(HEALTH_RESPONSE);
});

describe("CameraScanner iç içe form yasğı", () => {
  it("sonuç kartındaki SKT formu başka bir formun içinde değil", async () => {
    const { container } = renderInApp(<CameraScanner />);
    await waitFor(() => expect(latestContext.current).not.toBeNull());

    // Manuel seçim sonucu: ExpiryPanel "unknown" durumuyla manuel form basar.
    await act(async () => {
      latestContext.current?.handleScanResult(makeManualScan(DEMO_DRUG));
    });
    await waitFor(() =>
      expect(latestContext.current?.lastScan?.drug?.brand).toBe(DEMO_DRUG.brand),
    );

    const forms = container.querySelectorAll("form");
    // SKT formu sahnededir (sonuç kartı basıldı)...
    expect(forms.length).toBeGreaterThanOrEqual(1);
    // ...ama hiçbir form başka bir formun içinde değildir.
    expect(container.querySelectorAll("form form")).toHaveLength(0);
  });
});
