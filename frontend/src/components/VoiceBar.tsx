// Kompakt sesli çubuk: eski büyük "Sesli Asistan" panelinin işlevleri tek
// satırda — Özeti oku (son tarama), Uyarıyı oku, İlaçlarımı oku, Tekrar,
// Durdur ve Sesli komut ("ilaçlarımı oku" / "etkileşim kontrol et").
// Sakin şerit: yumuşak yeşil zeminde beyaz, ince çerçeveli hap düğmeler;
// "Sesli komut" dolu yeşil. Kullanılamaz düğmeler %45 saydam — renkli
// "uyarı" görünümü yok. Durum ipucu tek kısa satırdır; konuşma durumu
// AppContext'ten gelir.

import { useRef, useState } from "react";
import { CircleStop, ListChecks, Mic, Repeat, Siren, Volume2 } from "lucide-react";
import { createRecognition } from "../speech";
import type { SpeechRecognitionLike } from "../speech";
import { useApp } from "../context/AppContext";
import { ACCENT_SOLID } from "./ui";

export default function VoiceBar() {
  const {
    speaking,
    handleSpeak,
    handleStopSpeaking,
    lastSpoken,
    lastScan,
    interactions,
    handleVoiceCommand,
  } = useApp();

  const [listening, setListening] = useState(false);
  // Durum satırı boşken gizlidir; bir sonuç/hata olunca her boyutta görünür.
  // Başlangıçta ipucu yazısı yok: şerit tek satır kalır, komut adları düğmenin
  // açıklamasındadır.
  const [status, setStatus] = useState("");
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const repeat = () => {
    if (lastSpoken) {
      handleSpeak(lastSpoken);
    } else {
      setStatus("Henüz okunan bir metin yok.");
    }
  };

  const toggleListening = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const recognition = createRecognition();
    if (!recognition) {
      setStatus("Bu tarayıcı sesli komut tanımayı desteklemiyor (Chrome deneyin).");
      return;
    }
    recognition.onresult = (event) => {
      const transcript = String(event.results[0][0].transcript ?? "").toLocaleLowerCase("tr-TR");
      if (transcript.includes("ilaç") || transcript.includes("liste") || transcript.includes("oku")) {
        handleVoiceCommand("read-medications");
        setStatus(`Komut: "${transcript}" — ilaç listesi okunuyor.`);
      } else if (transcript.includes("etkileşim") || transcript.includes("kontrol")) {
        handleVoiceCommand("check-interactions");
        setStatus(`Komut: "${transcript}" — etkileşim kontrolü başladı.`);
      } else {
        setStatus(`Komut anlaşılamadı: "${transcript}".`);
      }
    };
    recognition.onend = () => setListening(false);
    recognition.onerror = () => {
      setListening(false);
      setStatus("Sesli komut dinlemede hata oluştu.");
    };
    recognitionRef.current = recognition;
    recognition.start();
    setListening(true);
    setStatus('Dinliyorum… "İlaçlarımı oku" ya da "Etkileşim kontrol et" deyin.');
  };

  // Beyaz, ince çerçeveli hap düğme: kullanılamazken %45 saydam
  const btn =
    "inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-card px-3.5 " +
    "py-1.5 text-sm font-semibold text-body transition-colors hover:bg-subtle " +
    "disabled:cursor-not-allowed disabled:opacity-45";

  return (
    // Üst çubuğun altında tam genişlikte ince şerit. Dar ekranda düğme satırı
    // yatay kayar; sıra mobil önceliğe göredir (İlaçlarımı oku, Sesli komut,
    // Durdur önce görünür; Özet / Uyarı kaydırınca gelir). Durum satırı bir
    // sonuç olunca görünür.
    <section aria-label="Sesli okuma" className="border-b border-line bg-accent-soft px-4 py-2 lg:px-8">
      <div className="mx-auto flex max-w-[1320px] flex-col gap-1 lg:flex-row lg:items-center lg:gap-4">
        <div className="pc-no-scrollbar flex min-w-0 flex-1 flex-nowrap gap-1.5 overflow-x-auto lg:flex-wrap lg:overflow-x-visible">
          <button
            type="button"
            disabled={!lastScan?.tts_summary}
            onClick={() => lastScan && handleSpeak(lastScan.tts_summary)}
            className={`${btn} shrink-0 whitespace-nowrap order-5 lg:order-none`}
            title="Son tarama özetini sesli oku"
          >
            <Volume2 className="size-4 text-accent-strong" aria-hidden="true" />
            Özeti oku
          </button>
          <button
            type="button"
            disabled={!interactions?.tts_warning}
            onClick={() => interactions && handleSpeak(interactions.tts_warning)}
            className={`${btn} shrink-0 whitespace-nowrap order-6 lg:order-none`}
            title="Etkileşim uyarısını sesli oku"
          >
            <Siren className="size-4 text-accent-strong" aria-hidden="true" />
            Uyarıyı oku
          </button>
          <button
            type="button"
            onClick={() => handleVoiceCommand("read-medications")}
            className={`${btn} shrink-0 whitespace-nowrap order-1 lg:order-none`}
            title="İlaç listesini sesli oku"
          >
            <ListChecks className="size-4 text-accent-strong" aria-hidden="true" />
            İlaçlarımı oku
          </button>
          <button
            type="button"
            onClick={repeat}
            className={`${btn} shrink-0 whitespace-nowrap order-4 lg:order-none`}
            title="Son okunan metni tekrar oku"
          >
            <Repeat className="size-4 text-accent-strong" aria-hidden="true" />
            Tekrar
          </button>
          <button
            type="button"
            onClick={handleStopSpeaking}
            disabled={!speaking}
            className={`${btn} shrink-0 whitespace-nowrap order-3 lg:order-none`}
            title="Sesli okumayı durdur"
          >
            <CircleStop className="size-4 text-accent-strong" aria-hidden="true" />
            Durdur
          </button>
          <button
            type="button"
            onClick={toggleListening}
            aria-pressed={listening}
            title='Sesli komut: "İlaçlarımı oku" ya da "Etkileşim kontrol et"'
            aria-describedby="voicebar-status"
            className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap order-2 lg:order-none
              rounded-full px-3.5 py-1.5 text-sm font-semibold text-white transition-colors
              ${ACCENT_SOLID} ${
                listening ? "ring-2 ring-accent-strong ring-offset-1 ring-offset-accent-soft" : ""
              }`}
          >
            <Mic className="size-4" aria-hidden="true" />
            {listening ? "Dinlemeyi durdur" : "Sesli komut"}
          </button>
        </div>
        {/* Durum: ekran okuyucuya her zaman duyurulur; metin doluysa görünür.
            Sesli komut desteklenmiyorsa / anlaşılmadıysa kullanıcı bunu görmeli. */}
        <p
          id="voicebar-status"
          role="status"
          aria-live="polite"
          className={`pc-num min-w-0 text-xs font-semibold text-body lg:w-72 lg:flex-none lg:text-right ${
            status ? "px-1 pb-0.5" : "sr-only"
          }`}
        >
          {speaking ? "Sesli okuma sürüyor · " : ""}
          {status}
        </p>
      </div>
    </section>
  );
}
