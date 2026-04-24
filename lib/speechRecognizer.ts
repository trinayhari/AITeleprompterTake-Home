export type SpeechResultCallback = (params: {
  /** Text that transitioned to "final" during this event (a delta). */
  finalDelta: string;
  /** Current interim (in-flight utterance) text since the last final. */
  interim: string;
}) => void;

export type SpeechErrorCallback = (err: { error: string; message?: string }) => void;

export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

/**
 * Thin wrapper around the Web Speech API's continuous SpeechRecognition.
 *
 * Design notes:
 *   - `continuous = true` + `interimResults = true` gives us ~100ms latency
 *     interim partials plus committed finals on natural pauses.
 *   - Chrome auto-stops after a silence / timeout window. We restart in
 *     `onend` if the caller is still listening.
 *   - For each `onresult` event we only iterate from `e.resultIndex` onwards,
 *     which represents the currently-in-flight utterance. Any results before
 *     that are already committed history.
 */
export class SpeechRecognizer {
  private recognition: SpeechRecognition | null = null;
  private onResult: SpeechResultCallback | null = null;
  private onError: SpeechErrorCallback | null = null;
  private shouldListen = false;
  private lang: string;

  constructor(lang: string = "en-US") {
    this.lang = lang;
  }

  static isSupported = isSpeechRecognitionSupported;

  setLanguage(lang: string): void {
    this.lang = lang;
    if (this.recognition) this.recognition.lang = lang;
  }

  setOnResult(cb: SpeechResultCallback | null): void {
    this.onResult = cb;
  }

  setOnError(cb: SpeechErrorCallback | null): void {
    this.onError = cb;
  }

  start(): void {
    if (this.shouldListen) return;
    const Ctor = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Ctor) {
      this.onError?.({
        error: "not-supported",
        message: "Web Speech API not available (requires Chrome/Edge).",
      });
      return;
    }

    const rec = new Ctor();
    rec.lang = this.lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (e) => {
      let finalDelta = "";
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const result = e.results[i];
        const transcript = result[0]?.transcript ?? "";
        if (result.isFinal) {
          finalDelta += transcript;
        } else {
          interim += transcript;
        }
      }
      this.onResult?.({ finalDelta, interim });
    };

    rec.onerror = (e) => {
      // "no-speech" and "aborted" fire routinely during long sessions; we
      // surface them but don't treat them as fatal. The onend handler will
      // restart if we still want to listen.
      this.onError?.({ error: e.error, message: e.message });
    };

    rec.onend = () => {
      if (!this.shouldListen) return;
      // Small delay avoids a tight restart loop if the browser is throttling.
      setTimeout(() => {
        if (this.shouldListen && this.recognition === rec) {
          try {
            rec.start();
          } catch {
            // Chrome throws if started too quickly after stop; onend will
            // fire again and we'll retry.
          }
        }
      }, 100);
    };

    this.recognition = rec;
    this.shouldListen = true;
    try {
      rec.start();
    } catch (e) {
      this.onError?.({
        error: "start-failed",
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }

  stop(): void {
    this.shouldListen = false;
    const rec = this.recognition;
    this.recognition = null;
    if (rec) {
      try {
        rec.stop();
      } catch {
        // no-op
      }
    }
  }
}
