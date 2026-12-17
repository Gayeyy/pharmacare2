// İlaç okut görünümü (kutuyu kamerayla tanıma):
//   - Dosya yükleme (sürükle-bırak / kamera ile çekim) -> /scan -> sonuç kartı.
//   - Canlı kamera: getUserMedia({ facingMode: "environment" }) önizlemesi,
//     üzerinde ince hedef çerçevesi; kare yakalarken GRİ TONLAMA + KONTRAST
//     ARTIRMA ön işlemi uygulanır (OCR doğruluğu için).
//   - "Otomatik tarama (3 sn)": yüksek güvenli GERÇEK OCR eşleşmesi yakalanınca
//     durur; eşleşmeyen turlar sessizce atlanır.
//   - Durumlar net: kamera izni reddedildi (ne yapılacağı yazılı), tarama
//     sürüyor (ilerleme), sonuç kartı (yöntem + güven rozeti, "Sesli oku" /
//     "İlaçlarıma ekle"), eşleşme yok ("Kutuyu okuyamadım. Işığı artırıp
//     etiketi düz gösterin." + "Doğru ilacı seç" arama listesi).
//   - Tarama başarısız / sunucuya ulaşılamadı: rastgele ilaç gösterilmez;
//     no_match uyarısı + elle seçim alanı gösterilir.
//   - "Doğru ilacı seç": katalogda sunucu araması (fetchDrugs(q, limit)) ile
//     çalışır; yalnız TAM eşleşme Enter ile seçilebilir, aksi halde kullanıcı
//     listeden açıkça tıklar — tek harfle otomatik ilaç seçilmez.
//   - Temel katalog ilaçları (basic: true): kartta "Bu ilacın ayrıntılı
//     bilgisi yok" + "Resmî prospektüs" paneli (LiveDrugPanel) gösterilir.
//   - Bileşen kapanınca / sekme arka plana alınca kamera serbest bırakılır.

import { useCallback, useEffect, useRef, useState } from "react";
import type { DragEvent, FormEvent } from "react";
import {
  Camera,
  CameraOff,
  CircleCheck,
  CircleStop,
  FileImage,
  Info,
  LoaderCircle,
  Plus,
  RectangleHorizontal,
  ScanLine,
  TriangleAlert,
  Volume2,
} from "lucide-react";
import { fetchDrugs, makeManualScan, makeUnreachableScan, scanImage } from "../api";
import { useApp } from "../context/AppContext";
import { CARD, MethodBadge } from "./ui";
import ExpiryPanel from "./ExpiryPanel";
import LiveDrugPanel from "./LiveDrugPanel";
import type { Drug } from "../types";

/** Otomatik taramanın kabul ettiği en düşük OCR güven skoru (%). */
const AUTO_SCAN_CONFIDENCE = 70;
/** Otomatik tarama frekansı (ms). */
const AUTO_SCAN_INTERVAL_MS = 3000;
/** Canvas ön işleminde kontrast katsayısı (metalik yansımaları bastırır). */
const FRAME_CONTRAST = 1.35;
/** "Doğru ilacı seç" aramasında gösterilecek en fazla aday sayısı. */
const MANUAL_SEARCH_LIMIT = 8;
/** Arama gecikmesi (ms) — her tuşta istek atılmasın. */
const SEARCH_DEBOUNCE_MS = 300;

// Bu dosyaya özgü yerel ilkeller (ui.tsx'te karşılığı yok):
/** İkincil çerçeveli eylem: beyaz zemin + ince çerçeve + mürekkep metin + yeşil ikon. */
const BTN_SECONDARY =
  "inline-flex items-center justify-center gap-2 rounded-[10px] border border-[#d8d4cb] " +
  "bg-white text-[#15191c] transition-colors hover:bg-[#f1efea]";
/** Sessiz eylem: çerçevesiz yeşil metin + yeşil ikon. */
const BTN_QUIET =
  "inline-flex items-center gap-1.5 rounded-[10px] px-2 py-1.5 text-sm font-semibold " +
  "text-[#0b5540] transition-colors hover:bg-[#e6f1ec]";

/**
 * Canvas'taki video karesine gri tonlama + kontrast artırma uygular.
 * Metalik blister ve parlak kutu yüzeylerindeki renkli yansımaları bastırarak
 * metnin-zeminin ayrışmasını netleştirir (OCR doğruluğunu artırır).
 */
function preprocessFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  for (let i = 0; i < data.length; i += 4) {
    // BT.601 luma ile gri tonlama
    const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    // 128 ekseninde kontrast artırma
    const boosted = (gray - 128) * FRAME_CONTRAST + 128;
    const value = boosted < 0 ? 0 : boosted > 255 ? 255 : boosted;
    data[i] = value;
    data[i + 1] = value;
    data[i + 2] = value;
  }
  ctx.putImageData(imageData, 0, 0);
}

export default function CameraScanner() {
  const {
    lastScan: result,
    handleScanResult,
    addMedication,
    speaking,
    handleSpeak,
    handleStopSpeaking,
    setScanExpiry,
  } = useApp();

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [autoScan, setAutoScan] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [autoNote, setAutoNote] = useState<string | null>(null);

  // "Doğru ilacı seç" arama durumu (sunucu araması + açık seçim listesi)
  const [manualName, setManualName] = useState("");
  const [manualOptions, setManualOptions] = useState<Drug[]>([]);
  const [manualSearching, setManualSearching] = useState(false);
  const [manualError, setManualError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  /** Aynı anda birden fazla otomatik tarama isteği gitmesin diye kilit. */
  const scanInFlightRef = useRef(false);
  /** Arama isteklerinin sıra numarası — geç dönen eski yanıt ezmesin. */
  const searchSeqRef = useRef(0);

  // Önizleme URL'ini temizle
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  // ------------------------------------------------------------------
  // Canlı kamera yaşam döngüsü
  // ------------------------------------------------------------------

  /** Tüm video track'lerini durdurup <video> bağlantısını keser. */
  const releaseCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const stopCamera = useCallback(() => {
    releaseCamera();
    setCameraOn(false);
    setAutoScan(false);
    setAutoNote(null);
  }, [releaseCamera]);

  const openCamera = useCallback(async () => {
    setCameraError(null);
    setAutoNote(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        "Tarayıcınız canlı kamerayı desteklemiyor (genellikle HTTPS ya da localhost gerekir). " +
          "Aşağıdaki fotoğraf yükleme alanıyla taramaya devam edebilirsiniz.",
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      streamRef.current = stream;
      setCameraOn(true);
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") {
        setCameraError(
          "Kamera izni reddedildi. Tarayıcının adres çubuğundaki kamera simgesinden izin verip " +
            "tekrar deneyin ya da aşağıdaki alandan ilaç kutusu fotoğrafı yükleyerek devam edin.",
        );
      } else if (
        name === "NotFoundError" ||
        name === "OverconstrainedError" ||
        name === "NotReadableError"
      ) {
        setCameraError(
          "Kameranıza ulaşılamadı. Cihazda bağlı bir kamera olmayabilir ya da başka bir uygulama " +
            "kullanıyor olabilir. Fotoğraf yükleyerek taramaya devam edebilirsiniz.",
        );
      } else {
        setCameraError(
          "Kamera açılırken beklenmeyen bir sorun oluştu. Fotoğraf yükleyerek taramaya devam edebilirsiniz.",
        );
      }
    }
  }, []);

  // Kamera açılınca akışı <video> elemanına bağla
  useEffect(() => {
    if (cameraOn && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => {
        // otomatik oynatma engellenirse kullanıcı manuel başlatabilir; sessizce yoksay
      });
    }
  }, [cameraOn]);

  // Bileşen kaldırıldığında (görünüm değişimi) VEYA tarayıcı sekmesi arka plana
  // alındığında kamerayı kapat — track'leri serbest bırak.
  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden) stopCamera();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      releaseCamera();
    };
  }, [stopCamera, releaseCamera]);

  // ------------------------------------------------------------------
  // Kare yakalama + tarama
  // ------------------------------------------------------------------

  /**
   * O anki video karesini gizli canvas'a çizip GRİ TONLAMA + KONTRAST ön
   * işlemi uygulayarak JPEG File olarak döndürür.
   */
  const captureFrame = useCallback(async (): Promise<File | null> => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0) return null;

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    // Metalik blister/kutu yansımalarını azaltan ön işlem (best effort:
    // başarısız olursa ham kare ile devam edilir)
    try {
      preprocessFrame(ctx, canvas.width, canvas.height);
    } catch {
      /* getImageData desteklenmiyorsa ham kare kullanılır */
    }

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.9),
    );
    if (!blob) return null;
    return new File([blob], `kamera_${Date.now()}.jpg`, { type: "image/jpeg" });
  }, []);

  /**
   * Dosya (yükleme veya çekilen kare) -> /scan. İstek hata verirse yanlış bir
   * ilaç fallback'i basılmaz; "ilaç okunamadı / sunucuya ulaşılamadı"
   * uyarısı + elle seçim alanı gösterilir.
   */
  const handleFile = useCallback(
    async (file: File) => {
      setLoading(true);
      setPreviewUrl(URL.createObjectURL(file));
      try {
        handleScanResult(await scanImage(file));
      } catch {
        handleScanResult(makeUnreachableScan());
      } finally {
        setLoading(false);
      }
    },
    [handleScanResult],
  );

  /** "Fotoğraf çek ve tara": anlık kareyi mevcut /scan akışından geçirir. */
  const handleCapture = useCallback(async () => {
    const file = await captureFrame();
    if (!file) {
      setCameraError("Kamera görüntüsü henüz hazır değil. Bir saniye bekleyip tekrar deneyin.");
      return;
    }
    setCameraError(null);
    await handleFile(file);
  }, [captureFrame, handleFile]);

  /**
   * Otomatik tarama adımı: kare yakala -> /scan; yüksek güvenli gerçek OCR
   * eşleşmesi yakalanırsa otomatik taramayı durdur, sonucu göster ve sesli oku.
   * Eşleşmeyen turlar (no_match dahil) sessizce atlanır, tarama devam eder.
   */
  const runAutoScanTick = useCallback(async () => {
    if (scanInFlightRef.current) return; // önceki istek sürüyor — bu turu atla
    scanInFlightRef.current = true;
    try {
      const file = await captureFrame();
      if (!file) return; // kare henüz hazır değil — sonraki turda tekrar dene
      const response = await scanImage(file);
      if (
        response.found &&
        response.method === "ocr" &&
        response.confidence >= AUTO_SCAN_CONFIDENCE
      ) {
        setAutoScan(false);
        setAutoNote(
          `Yüksek güvenli eşleşme yakalandı: ${response.drug?.brand ?? "bilinmeyen"} (%${response.confidence}) — otomatik tarama durduruldu.`,
        );
        handleScanResult(response);
        handleSpeak(response.tts_summary); // mevcut sesli okuma akışını tetikle
      }
      // Düşük güvenli / eşleşmeyen turlar: sessizce devam et.
    } catch {
      // Sunucu bu turda yanıt vermedi — sessizce atla, sonraki turda tekrar dene.
    } finally {
      scanInFlightRef.current = false;
    }
  }, [captureFrame, handleScanResult, handleSpeak]);

  // Otomatik tarama açıkken 3 saniyede bir adımı tetikle
  useEffect(() => {
    if (!autoScan) return;
    const timer = window.setInterval(() => void runAutoScanTick(), AUTO_SCAN_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [autoScan, runAutoScanTick]);

  const toggleAutoScan = () => {
    setAutoScan((value) => !value);
    setAutoNote(null);
    setCameraError(null);
  };

  // ------------------------------------------------------------------
  // "Doğru ilacı seç" — sunucu araması + açık seçim (otomatik seçim yok)
  // ------------------------------------------------------------------

  // Arama metni değişince sunucuda ara (debounce ile); tek harf dahil hiçbir
  // girişte ilaç otomatik seçilmez — sonuçlar yalnız aday listesi olarak basılır.
  useEffect(() => {
    const query = manualName.trim();
    const seq = ++searchSeqRef.current;
    if (query.length === 0) {
      // oxlint-disable-next-line react/set-state-in-effect -- debounce zamanlayıcısı + katalog ağ isteği (fetchDrugs) ile dış senkron; boş sorguda aday listesi sıfırlanır
      setManualOptions([]);
      setManualSearching(false);
      return;
    }
    setManualSearching(true);
    const timer = window.setTimeout(() => {
      fetchDrugs(query, MANUAL_SEARCH_LIMIT)
        .then((drugs) => {
          if (searchSeqRef.current !== seq) return; // eski yanıt — yoksay
          setManualOptions(drugs.slice(0, MANUAL_SEARCH_LIMIT));
          setManualSearching(false);
        })
        .catch(() => {
          if (searchSeqRef.current !== seq) return;
          setManualOptions([]);
          setManualSearching(false);
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [manualName]);

  /** Kullanıcının listeden açıkça tıkladığı ilacı onaylanmış seçim yapar. */
  const confirmManualDrug = useCallback(
    (drug: Drug) => {
      setManualError(null);
      setManualName("");
      setManualOptions([]);
      const manualResult = makeManualScan(drug);
      handleScanResult(manualResult);
      if (manualResult.tts_summary) handleSpeak(manualResult.tts_summary);
    },
    [handleScanResult, handleSpeak],
  );

  /**
   * Enter / Onayla: yalnızca arama metniyle BİREBİR eşleşen tek bir katalog
   * kaydı varsa seçilir; aksi halde listeden açık tıklama beklenir.
   */
  const handleManualSubmit = useCallback(
    (event?: FormEvent) => {
      event?.preventDefault();
      const query = manualName.trim();
      if (!query) {
        setManualError("Lütfen önce bir ilaç adı veya etken madde girin.");
        return;
      }
      const q = query.toLocaleLowerCase("tr-TR");
      const exact = manualOptions.filter(
        (d) =>
          d.brand.toLocaleLowerCase("tr-TR") === q ||
          d.active_ingredient.toLocaleLowerCase("tr-TR") === q,
      );
      if (exact.length === 1) {
        confirmManualDrug(exact[0]);
        return;
      }
      setManualError(
        manualOptions.length > 0
          ? "Birden fazla aday var — doğru ilacı aşağıdaki listeden tıklayarak seçin."
          : `"${query}" için katalogda eşleşme bulunamadı. İlaç adını tam yazmayı deneyin.`,
      );
    },
    [manualName, manualOptions, confirmManualDrug],
  );

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    const file = event.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  };

  const preventDefault = (event: DragEvent<HTMLLabelElement>) => event.preventDefault();

  const drug: Drug | null = result ? result.drug : null;
  /** Sonuç kartı görünürken birincil eylem "İlaçlarıma ekle" olur; çekim ikincile düşer. */
  const capturePrimary = cameraOn && !drug;

  return (
    <div className="space-y-5">
      {/* Masaüstünde iki bölme: solda kamera/yükleme, sağda sonuç.
          Sayfa başlığı üst çubuktadır ("İlaç okut"); burada ikinci başlık yok.
          Burası form DEĞİLDIR: sonuç kartındaki son kullanma tarihi formu
          (ExpiryPanel) için form içinde form yapılır, "Kontrol et" düğmesi
          sayfayı yeniden yükletip okutma sonucunu kaybettirirdi. */}
      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        {/* Sol kolon: kamera ve tarama denetimleri + yükleme alanı */}
        <div className="space-y-4 lg:col-start-1 lg:row-start-1">
          <div className={`${CARD} p-4 sm:p-5`}>
          <div className="flex flex-wrap items-center gap-2">
            {cameraOn ? (
              <button
                type="button"
                onClick={stopCamera}
                className={`${BTN_SECONDARY} h-12 px-4 text-sm font-semibold`}
              >
                <CameraOff className="size-5 text-[#0f6b4f]" aria-hidden="true" />
                Kamerayı kapat
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void openCamera()}
                className="inline-flex h-12 items-center justify-center gap-2 rounded-[10px] bg-[#0f6b4f]
                  px-5 text-base font-semibold text-white transition-colors hover:bg-[#0b5540]"
              >
                <Camera className="size-5" aria-hidden="true" />
                Kamerayı aç
              </button>
            )}
            <button
              type="button"
              onClick={toggleAutoScan}
              aria-pressed={autoScan}
              disabled={!cameraOn}
              aria-describedby={!cameraOn ? "autoscan-hint" : undefined}
              title={!cameraOn ? "Otomatik tarama için önce kamerayı açın" : undefined}
              className={`inline-flex h-12 items-center gap-2 rounded-[10px] px-4 text-sm font-semibold transition-colors
                disabled:cursor-not-allowed disabled:opacity-40 ${
                  autoScan
                    ? "bg-[#e6f1ec] text-[#0b5540] ring-1 ring-[#8fbcab]"
                    : `${BTN_SECONDARY}`
                }`}
            >
              {autoScan ? (
                <CircleStop className="size-5 text-[#0b5540]" aria-hidden="true" />
              ) : (
                <RectangleHorizontal className="size-5 text-[#0f6b4f]" aria-hidden="true" />
              )}
              {autoScan ? "Otomatik taramayı durdur" : "Otomatik tarama (3 sn)"}
            </button>
          </div>

          {/* Devre dışı düğme neden kapalı? Gerekçe görünür yazılır. */}
          {!cameraOn && (
            <p id="autoscan-hint" className="mt-2 text-xs text-[#646b73]">
              Otomatik tarama için önce kamerayı açın.
            </p>
          )}

          {/* Kamera hatası / izin uyarısı — dosya yükleme alanı yine de çalışır */}
          {cameraError && (
            <p
              role="alert"
              className="mt-3 flex items-start gap-2 rounded-xl border border-[#ebd5ac] bg-[#fbf0dc] p-3.5 text-sm font-semibold text-[#6e4000]"
            >
              <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
              {cameraError}
            </p>
          )}

          {/* Canlı önizleme + hedef çerçevesi + önizleme altı eylemler */}
          {cameraOn && (
            <div className="mt-3 space-y-3">
              <div className="relative overflow-hidden rounded-xl bg-[#15191c]">
                <video
                  ref={videoRef}
                  playsInline
                  autoPlay
                  muted
                  className="max-h-[24rem] w-full object-contain"
                />
                {/* Hedef çerçevesi: SVG ile çizilmiş kesikli alan + köşe kulpları */}
                <svg
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-8 inset-y-10 h-[calc(100%-5rem)] w-[calc(100%-6rem)] sm:inset-x-12 sm:inset-y-12"
                  viewBox="0 0 400 220"
                  preserveAspectRatio="none"
                >
                  <rect
                    x="1"
                    y="1"
                    width="398"
                    height="218"
                    rx="12"
                    fill="none"
                    stroke="#e6f1ec"
                    strokeOpacity="0.7"
                    strokeWidth="2"
                    strokeDasharray="6 6"
                  />
                  {[
                    "M2 34 V10 Q2 2 10 2 H34",
                    "M366 2 H390 Q398 2 398 10 V34",
                    "M398 186 V210 Q398 218 390 218 H366",
                    "M34 218 H10 Q2 218 2 210 V186",
                  ].map((d) => (
                    <path key={d} d={d} fill="none" stroke="#e6f1ec" strokeWidth="4" strokeLinecap="round" />
                  ))}
                </svg>
                <p className="absolute inset-x-0 bottom-2.5 text-center text-xs font-bold text-white">
                  İlaç kutusunu çerçeveye hizalayın
                </p>
              </div>

              {/* Çekim: sonuç kartı varken birincil eylem "İlaçlarıma ekle"ye geçer */}
              <button
                type="button"
                onClick={() => void handleCapture()}
                disabled={loading}
                className={`inline-flex h-12 items-center justify-center gap-2 rounded-[10px] px-5 text-base font-semibold
                  transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    capturePrimary
                      ? "bg-[#0f6b4f] text-white hover:bg-[#0b5540]"
                      : `${BTN_SECONDARY}`
                  }`}
              >
                {loading ? (
                  <LoaderCircle className="size-5 animate-spin" aria-hidden="true" />
                ) : (
                  <Camera
                    className={`size-5 ${capturePrimary ? "" : "text-[#0f6b4f]"}`}
                    aria-hidden="true"
                  />
                )}
                {loading ? "Taranıyor…" : "Fotoğraf çek ve tara"}
              </button>

              <p
                role="status"
                aria-live="polite"
                className={`text-xs ${autoScan ? "font-semibold text-[#3b4148]" : "text-[#646b73]"}`}
              >
                {autoScan
                  ? "Otomatik tarama aktif — her 3 saniyede bir kare kontrol ediliyor; yüksek güvenli eşleşme yakalanınca otomatik durur."
                  : "İsterseniz fotoğraf çekerek hemen tarayın veya otomatik taramayı açın."}
              </p>

              {autoNote && (
                <p
                  role="status"
                  className="flex items-center gap-2 rounded-[10px] bg-[#e6f1ec] px-3 py-2 text-sm font-semibold text-[#0b5540]"
                >
                  <CircleCheck className="size-4 shrink-0" aria-hidden="true" />
                  {autoNote}
                </p>
              )}
            </div>
          )}
        </div>

          {/* Dosya yükleme alanı: kesikli yeşil çerçeve, açık yeşil zemin */}
          <label
            htmlFor="scan-file"
            onDragOver={preventDefault}
            onDrop={handleDrop}
            className="flex cursor-pointer flex-col items-center justify-center gap-2.5 rounded-xl
              border border-dashed border-[#9fc3b4] bg-[#f2f8f5] p-7 text-center transition-colors
              hover:border-[#0f6b4f] hover:bg-[#e6f1ec]"
          >
            <span
              aria-hidden="true"
              className="grid size-10 place-items-center rounded-full bg-[#e6f1ec]"
            >
              <FileImage className="size-5 text-[#0b5540]" />
            </span>
            <span className="text-base font-semibold text-[#15191c]">
              İlaç kutusu fotoğrafı seç veya sürükle
            </span>
            <span className="text-sm text-[#646b73]">
              Kamera ile çek veya galeriden yükle (JPG / PNG)
            </span>
            <input
              id="scan-file"
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = ""; // aynı dosya tekrar seçilebilsin
                if (file) void handleFile(file);
              }}
            />
          </label>

          {previewUrl && (
            <img
              src={previewUrl}
              alt="Yüklenen ilaç kutusu görselinin önizlemesi"
              className="mx-auto max-h-56 rounded-xl ring-1 ring-[#e4e1da]"
            />
          )}

          {loading && (
            <p
              role="status"
              className="inline-flex items-center gap-2 text-sm font-semibold text-[#0b5540]"
            >
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              Görsel analiz ediliyor…
            </p>
          )}
        </div>

        {/* Sağ kolon: tarama sonucu / eşleşme yok / boş durum */}
        <div className="space-y-4 lg:col-start-2 lg:row-start-1">
          {!loading && !result && (
            <div className={`${CARD} flex flex-col items-center gap-3 p-8 text-center`}>
              <span
                aria-hidden="true"
                className="grid size-10 place-items-center rounded-full bg-[#e6f1ec]"
              >
                <ScanLine className="size-5 text-[#0b5540]" />
              </span>
              <p className="text-sm text-[#3b4148]">
                Tarama sonucu burada görünür. Kamerayı açın ya da kutunun fotoğrafını
                yükleyin.
              </p>
            </div>
          )}

        {/* Eşleşme bulunamadı: sakin kehribar uyarı + "Doğru ilacı seç" */}
        {result && result.drug === null && (
          <article
            role="alert"
            aria-live="assertive"
            className="space-y-4 rounded-xl border border-[#ebd5ac] bg-[#fbf0dc] p-5"
          >
            <MethodBadge method={result.method} confidence={result.confidence} />

            <div>
              <h3 className="text-lg font-bold text-[#6e4000]">Kutuyu okuyamadım</h3>
              <p className="mt-1 text-sm text-[#6e4000]">
                Işığı artırıp etiketi düz gösterin; fotoğrafla tekrar deneyin.
              </p>
              <p className="mt-1 text-sm text-[#6e4000]">{result.note}</p>
            </div>

            {result.suggestions && result.suggestions.length > 0 && (
              <p className="text-xs font-semibold text-[#6e4000]">
                En yakın adaylar: {result.suggestions.join(", ")}
              </p>
            )}

            {/* "Doğru ilacı seç" — sunucu araması + listeden açık seçim */}
            <div className="rounded-xl border border-[#e4e1da] bg-white p-4">
              <label htmlFor="manual-drug" className="block text-sm font-bold text-[#3b4148]">
                Doğru ilacı seç
              </label>
              <p className="mt-0.5 text-xs text-[#646b73]">
                Katalogda arayın; doğru ilacı aşağıdaki listeden tıklayarak seçin.
                Yalnız birebir eşleşmede onayla düğmesi çalışır.
              </p>

              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <input
                  id="manual-drug"
                  value={manualName}
                  onChange={(event) => {
                    setManualName(event.target.value);
                    setManualError(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") handleManualSubmit();
                  }}
                  placeholder="İlaç adı veya etken madde (örn. Parol, parasetamol)"
                  className="h-12 min-w-0 flex-1 rounded-[10px] border border-[#d8d4cb] bg-white px-4 text-base
                    text-[#15191c] placeholder:text-[#646b73] focus:outline-none focus:ring-2
                    focus:ring-[#0f6b4f]"
                />
                <button
                  type="button"
                  onClick={() => handleManualSubmit()}
                  className={`${BTN_SECONDARY} h-12 shrink-0 px-5 text-base font-semibold`}
                >
                  <CircleCheck className="size-5 text-[#0f6b4f]" aria-hidden="true" />
                  Onayla
                </button>
              </div>

              {/* Aday listesi: yalnız sunucu aramasından gelen sonuçlar */}
              {manualSearching && (
                <p
                  role="status"
                  className="mt-2 inline-flex items-center gap-2 text-sm font-semibold text-[#3b4148]"
                >
                  <LoaderCircle className="size-4 animate-spin text-[#0f6b4f]" aria-hidden="true" />
                  Katalogda aranıyor…
                </p>
              )}
              {!manualSearching && manualOptions.length > 0 && (
                <ul className="mt-3 divide-y divide-[#eeece7]" aria-label="Katalog adayları">
                  {manualOptions.map((option) => (
                    <li key={`${option.brand}-${option.barcode ?? option.atc ?? "x"}`}>
                      <button
                        type="button"
                        onClick={() => confirmManualDrug(option)}
                        className="flex w-full items-center justify-between gap-2 rounded-[10px]
                          px-2 py-2.5 text-left transition-colors hover:bg-[#e6f1ec]"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold text-[#15191c]">
                            {option.brand}
                          </span>
                          <span className="block truncate text-xs text-[#646b73]">
                            {option.active_ingredient}
                          </span>
                        </span>
                        {option.basic && (
                          <span className="shrink-0 rounded-full bg-[#fbf0dc] px-2 py-0.5 text-[11px] font-bold text-[#8a5200] ring-1 ring-[#ebd5ac]">
                            Ayrıntılı bilgi yok
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {!manualSearching && manualName.trim() && manualOptions.length === 0 && (
                <p role="status" className="mt-2 text-sm text-[#3b4148]">
                  "{manualName.trim()}" ile eşleşen katalog kaydı bulunamadı.
                </p>
              )}

              {manualError && (
                <p role="alert" className="mt-2 text-sm font-semibold text-[#b3261e]">
                  {manualError}
                </p>
              )}
            </div>
          </article>
        )}

        {/* Sonuç kartı */}
        {drug && (
          <article
            aria-live="polite"
            className={`${CARD} space-y-4 p-5`}
          >
            {/* Tarama modu rozeti: gerçek OCR mi, dosya adı mı, manuel mi? */}
            <MethodBadge method={result?.method ?? "demo"} confidence={result?.confidence ?? 0} />

            <header>
              <h3 className="text-2xl font-bold text-[#15191c]">{drug.brand}</h3>
              <p className="mt-1 text-base text-[#3b4148]">
                Etken madde: <strong className="font-semibold text-[#15191c]">{drug.active_ingredient}</strong>
              </p>
              <p className="text-sm text-[#646b73]">{drug.category}</p>
              {drug.suspended && (
                <p className="mt-2 flex items-center gap-2 text-sm font-bold text-[#b3261e]">
                  <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
                  Bu ilacın ruhsatı askıya alınmış görünüyor (TİTCK kaydı).
                </p>
              )}
            </header>

            {drug.basic ? (
              /* Temel katalog kaydı: kullanım/yan etki verisi yok — resmî
                 prospektüs canlı çekimi kullanıcıya bırakılır. */
              <>
                <ExpiryPanel
                  expiryDate={result?.expiry_date}
                  expiryStatusValue={result?.expiry_status}
                  expiryNote={result?.expiry_note}
                  onSetExpiry={setScanExpiry}
                />
                <LiveDrugPanel query={drug.brand} />
              </>
            ) : (
              <>
                <section aria-label="Kullanım">
                  <h4 className="text-base font-bold text-[#15191c]">Kullanım</h4>
                  <p className="mt-1 text-sm leading-relaxed text-[#3b4148]">{drug.usage}</p>
                </section>

                <section aria-label="Olası yan etkiler">
                  <h4 className="text-base font-bold text-[#15191c]">Olası yan etkiler</h4>
                  <ul className="mt-1.5 list-inside list-disc space-y-1 text-sm text-[#3b4148]">
                    {drug.side_effects.map((effect) => (
                      <li key={effect}>{effect}</li>
                    ))}
                  </ul>
                </section>

                {/* SKT (Son Kullanma Tarihi): backend OCR'undan veya manuel girişten. */}
                <ExpiryPanel
                  expiryDate={result?.expiry_date}
                  expiryStatusValue={result?.expiry_status}
                  expiryNote={result?.expiry_note}
                  onSetExpiry={setScanExpiry}
                />

                <p className="flex items-start gap-2 text-sm text-[#646b73]">
                  <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  {result?.note}
                </p>
              </>
            )}

            <div className="flex flex-wrap gap-3 border-t border-[#eeece7] pt-4">
              {speaking ? (
                <button
                  type="button"
                  onClick={handleStopSpeaking}
                  className={`${BTN_SECONDARY} h-12 px-5 text-base font-semibold`}
                >
                  <CircleStop className="size-5 text-[#0f6b4f]" aria-hidden="true" />
                  Durdur
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!result?.tts_summary}
                  onClick={() => result && handleSpeak(result.tts_summary)}
                  className={`${BTN_QUIET} h-12 px-3 text-base disabled:cursor-not-allowed disabled:opacity-40`}
                >
                  <Volume2 className="size-5" aria-hidden="true" />
                  Sesli oku
                </button>
              )}

              <button
                type="button"
                onClick={() => addMedication(drug.brand)}
                aria-label={`${drug.brand} ilacını listeme ekle`}
                className="inline-flex h-12 items-center justify-center gap-2 rounded-[10px] bg-[#0f6b4f]
                  px-5 text-base font-semibold text-white transition-colors hover:bg-[#0b5540]"
              >
                <Plus className="size-5" aria-hidden="true" />
                İlaçlarıma ekle
              </button>
            </div>
          </article>
        )}
        </div>
      </div>
    </div>
  );
}
