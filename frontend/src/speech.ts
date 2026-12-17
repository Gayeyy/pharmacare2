// Web Speech API yardımcıları: sesli okuma (TTS) + sesli komut tanıma.
// Tanıma; kompakt sesli çubuğun "Sesli komut" düğmesi tarafından kullanılır
// ("ilaçlarımı oku" / "etkileşim kontrol et").

/** Tarayıcı sesli okuma (speechSynthesis) destekliyor mu? */
export function speechSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

/** Metni Türkçe ("tr-TR") sesli okur. Başarı durumunda true döner. */
export function speak(text: string, onEnd?: () => void): boolean {
  if (!speechSupported() || !text.trim()) return false;
  const synth = window.speechSynthesis;
  synth.cancel(); // önceki konuşmayı kes (yeniden okuma / durdurma davranışı için)

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "tr-TR";
  utterance.rate = 0.95; // anlaşılır, biraz yavaş tempo

  // Türkçe ses varsa onu tercih et
  const trVoice = synth.getVoices().find((v) => v.lang.toLowerCase().startsWith("tr"));
  if (trVoice) utterance.voice = trVoice;

  if (onEnd) utterance.addEventListener("end", onEnd);
  synth.speak(utterance);
  return true;
}

/** Sesli okumayı durdurur. */
export function stopSpeaking(): void {
  if (speechSupported()) window.speechSynthesis.cancel();
}


// ---------------------------------------------------------------------------
// SpeechRecognition (sesli komut) — TS yerleşik tip içermediği için minimal
// arayüz tanımları kullanılır.
// ---------------------------------------------------------------------------

export interface SpeechAlternativeLike {
  readonly transcript: string;
}
export interface SpeechResultLike {
  readonly length: number;
  readonly [index: number]: SpeechAlternativeLike;
}
export interface SpeechResultListLike {
  readonly length: number;
  readonly [index: number]: SpeechResultLike;
}
export interface SpeechRecognitionEventLike {
  readonly results: SpeechResultListLike;
}
export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: unknown) => void) | null;
  start(): void;
  stop(): void;
}

type RecognitionCtor = new () => SpeechRecognitionLike;

/** Tarayıcı sesli komut tanımayı destekliyor mu? */
export function recognitionSupported(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition ?? w.webkitSpeechRecognition);
}

/** Türkçe tanıma için yapılandırılmış SpeechRecognition örneği döndürür. */
export function createRecognition(): SpeechRecognitionLike | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Ctor) return null;

  const recognition = new Ctor();
  recognition.lang = "tr-TR";
  recognition.continuous = false;
  recognition.interimResults = false;
  return recognition;
}
