"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  SpeechRecognizer,
  isSpeechRecognitionSupported,
  type SpeechResultCallback,
} from "./speechRecognizer";

export type SpeechStatus = "idle" | "listening" | "error";

export type UseSpeechOptions = {
  lang?: string;
  /**
   * Called for every onresult event. `finalDelta` is the text that just
   * transitioned to final during this event (may be ""); `interim` is the
   * current in-flight utterance (may be "").
   */
  onResult: SpeechResultCallback;
};

/**
 * React hook that owns a single SpeechRecognizer instance for the lifetime
 * of the component. `start`/`stop` are stable callbacks. The latest
 * `onResult` callback is always used without recreating the recognizer.
 */
export function useSpeech({ lang = "en-US", onResult }: UseSpeechOptions) {
  const [status, setStatus] = useState<SpeechStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [supported, setSupported] = useState(false);
  const [supportChecked, setSupportChecked] = useState(false);

  const recRef = useRef<SpeechRecognizer | null>(null);
  const onResultRef = useRef<SpeechResultCallback>(onResult);
  useEffect(() => {
    onResultRef.current = onResult;
  }, [onResult]);

  useEffect(() => {
    setSupported(isSpeechRecognitionSupported());
    setSupportChecked(true);
  }, []);

  // Lazily construct the recognizer once on the client.
  const getRec = useCallback(() => {
    if (recRef.current) return recRef.current;
    const rec = new SpeechRecognizer(lang);
    rec.setOnResult((args) => onResultRef.current(args));
    rec.setOnError(({ error: code, message }) => {
      if (code === "no-speech" || code === "aborted") return;
      setError(message || code);
      setStatus("error");
    });
    recRef.current = rec;
    return rec;
  }, [lang]);

  const start = useCallback(() => {
    if (!supported) {
      setError("Web Speech API not available. Use Chrome or Edge.");
      setStatus("error");
      return;
    }
    setError(null);
    setStatus("listening");
    getRec().start();
  }, [getRec, supported]);

  const stop = useCallback(() => {
    if (recRef.current) recRef.current.stop();
    setStatus("idle");
  }, []);

  useEffect(() => {
    if (recRef.current) recRef.current.setLanguage(lang);
  }, [lang]);

  useEffect(() => {
    return () => {
      if (recRef.current) recRef.current.stop();
      recRef.current = null;
    };
  }, []);

  return { start, stop, status, error, supported, supportChecked };
}
