// Gizli demo modu senaryoları (fuar sunumu için) — yalnızca URL'de ?demo=1
// iken üst barda görünür; normal kullanımda hiçbir iz bırakmaz.
//   1) "Güvenli Tarama": üzerinde "PAROL" yazan örnek görseli gerçek /scan
//      akışından geçirir. Sunucu yanıt vermezse DEMO etiketli örnek ilaç
//      bilgisi gösterilir (demo modunda açıkça etiketlendiği için dürüsttür;
//      normal modda rastgele ilaç asla gösterilmez).
//   2) "Kritik Etkileşim": listeye Coraspin + Nurofen ekleyip etkileşim
//      kontrolünü tetikler.

import { useState } from "react";
import { FlaskConical, Siren, LoaderCircle } from "lucide-react";
import { DEMO_DRUG, makeDemoScan, scanImage } from "../api";
import type { ScanResponse } from "../types";
import { PillButton } from "./ui";
import { useApp } from "../context/AppContext";

/** Üzerinde "PAROL" yazan örnek ilaç kutusu görseli üretir. */
async function createDemoImage(): Promise<File | null> {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 520;
    canvas.height = 220;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#111111";
    ctx.font = "bold 88px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("PAROL", canvas.width / 2, canvas.height / 2);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
    if (!blob) return null;
    return new File([blob], "parol_demo.png", { type: "image/png" });
  } catch {
    return null;
  }
}

export default function DemoScenarios() {
  const { handleScanResult, triggerInteractionCheck, setView, addMedication, handleSpeak } =
    useApp();
  const [busy, setBusy] = useState(false);

  const runSafeScan = async () => {
    setBusy(true);
    try {
      // Örnek görseli gerçek /scan akışından geçir; sunucu yoksa demo etiketli
      // yerel örnek ilaç gösterilir (rastgele ilaç seçilmez).
      let response: ScanResponse | null = null;
      const file = await createDemoImage();
      if (file) {
        try {
          response = await scanImage(file);
        } catch {
          response = null; // sunucuya ulaşılamadı
        }
      }
      if (!response) {
        response = makeDemoScan(
          DEMO_DRUG,
          "Demo modu: sunucuya ulaşılamadı; örnek (demo) ilaç bilgisi gösteriliyor.",
        );
      }
      handleScanResult(response);
      handleSpeak(response.tts_summary); // tek tıkla: kart + sesli özet
    } finally {
      setBusy(false);
    }
  };

  // Kritik etkileşim demosu: Coraspin + Nurofen, kontrol tetikleme + sayfa geçişi.
  const runCritical = () => {
    addMedication("Coraspin");
    addMedication("Nurofen");
    triggerInteractionCheck();
    setView("interactions");
  };

  return (
    <div
      aria-label="Demo modu senaryoları"
      className="flex flex-wrap items-center justify-end gap-2"
    >
      <span className="rounded-full bg-[#fbf2e2] px-2.5 py-1 text-xs font-extrabold text-[#6e4000] ring-1 ring-[#ebd5ac]">
        DEMO MODU
      </span>
      <PillButton
        onClick={() => void runSafeScan()}
        disabled={busy}
        className="inline-flex items-center gap-1.5 bg-[#0f6b4f] text-white hover:bg-[#0b5540]"
      >
        {busy ? (
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
        ) : (
          <FlaskConical className="size-4" aria-hidden="true" />
        )}
        Güvenli Tarama
      </PillButton>

      <PillButton
        onClick={runCritical}
        className="inline-flex items-center gap-1.5 bg-[#b3261e] text-white hover:bg-[#911e17]"
      >
        <Siren className="size-4" aria-hidden="true" />
        Kritik Etkileşim
      </PillButton>
    </div>
  );
}
