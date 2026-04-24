"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { tokenize, type Tok } from "./tokenize";

export type RealtimeStatus = "idle" | "starting" | "recording" | "error";

export type RealtimeStats = {
  partials: number;
  completed: number;
  failures: number;
};

const REALTIME_WS_URL =
  "wss://api.openai.com/v1/realtime?intent=transcription";

// Reconcile a new "total utterance text so far" against what we've already
// appended. Realtime delta events carry the *incremental* text for the
// in-flight utterance, and on `.completed` we get the full, possibly-corrected
// transcript for that same utterance. We want to emit only the tokens that
// are net-new since what we last emitted for this utterance.
function diffAppend(prevEmitted: string, fullSoFar: string): string {
  if (!fullSoFar) return "";
  if (!prevEmitted) return fullSoFar;
  if (fullSoFar.startsWith(prevEmitted)) {
    return fullSoFar.slice(prevEmitted.length);
  }
  // Small correction to the tail of the previous emission — safest fallback
  // is to emit the whole text; the matcher's fuzzy + never-backward rules
  // will absorb minor duplication without jumping the cursor.
  return fullSoFar;
}

function int16ToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(
      null,
      Array.from(bytes.subarray(i, i + CHUNK)) as number[]
    );
  }
  return btoa(bin);
}

/**
 * Streams microphone audio to OpenAI's Realtime transcription API over a
 * WebSocket and exposes an incrementally-growing list of recognized word
 * tokens. Token stream shape mirrors `useTranscription` so the consumer
 * barely changes.
 *
 * Init failure (token mint fails, WS can't open, no mic permission) is
 * reported via `fatal`, letting the caller fall back to the chunked path.
 */
export function useRealtimeTranscription() {
  const [spokenTokens, setSpokenTokens] = useState<Tok[]>([]);
  const [status, setStatus] = useState<RealtimeStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [fatal, setFatal] = useState(false);
  const [stats, setStats] = useState<RealtimeStats>({
    partials: 0,
    completed: 0,
    failures: 0,
  });

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const stoppingRef = useRef(false);

  // Tracks in-progress utterance text per item_id so we only emit the new
  // tail of each delta (see diffAppend).
  const emittedPerItemRef = useRef<Map<string, string>>(new Map());

  const reset = useCallback(() => {
    setSpokenTokens([]);
    setStats({ partials: 0, completed: 0, failures: 0 });
    emittedPerItemRef.current.clear();
  }, []);

  const tearDown = useCallback(() => {
    stoppingRef.current = true;
    try {
      wsRef.current?.close();
    } catch {}
    wsRef.current = null;

    try {
      workletNodeRef.current?.disconnect();
    } catch {}
    workletNodeRef.current = null;

    try {
      sourceNodeRef.current?.disconnect();
    } catch {}
    sourceNodeRef.current = null;

    const ctx = audioCtxRef.current;
    if (ctx && ctx.state !== "closed") {
      ctx.close().catch(() => {});
    }
    audioCtxRef.current = null;

    const stream = streamRef.current;
    if (stream) for (const t of stream.getTracks()) t.stop();
    streamRef.current = null;
  }, []);

  const stop = useCallback(() => {
    tearDown();
    setStatus("idle");
  }, [tearDown]);

  const appendTokensFromText = useCallback((text: string) => {
    const toks = tokenize(text);
    if (toks.length === 0) return;
    setSpokenTokens((prev) => [...prev, ...toks]);
  }, []);

  const handleServerEvent = useCallback(
    (ev: MessageEvent) => {
      let msg: any;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      const type: string | undefined = msg?.type;
      if (!type) return;

      if (type === "conversation.item.input_audio_transcription.delta") {
        const itemId: string = msg.item_id ?? "_";
        const delta: string = msg.delta ?? "";
        if (!delta) return;
        const prev = emittedPerItemRef.current.get(itemId) ?? "";
        const next = prev + delta;
        emittedPerItemRef.current.set(itemId, next);
        appendTokensFromText(delta);
        setStats((s) => ({ ...s, partials: s.partials + 1 }));
        return;
      }

      if (type === "conversation.item.input_audio_transcription.completed") {
        const itemId: string = msg.item_id ?? "_";
        const transcript: string = msg.transcript ?? "";
        const prev = emittedPerItemRef.current.get(itemId) ?? "";
        const tail = diffAppend(prev, transcript);
        if (tail) appendTokensFromText(tail);
        emittedPerItemRef.current.delete(itemId);
        setStats((s) => ({ ...s, completed: s.completed + 1 }));
        return;
      }

      if (type === "error") {
        const m = msg?.error?.message || "Realtime error";
        setError(m);
        setStats((s) => ({ ...s, failures: s.failures + 1 }));
        return;
      }
    },
    [appendTokensFromText]
  );

  const start = useCallback(async () => {
    if (status === "recording" || status === "starting") return;
    setError(null);
    setFatal(false);
    setStatus("starting");
    stoppingRef.current = false;

    try {
      const sessionRes = await fetch("/api/realtime-session", {
        method: "POST",
      });
      if (!sessionRes.ok) {
        const detail = await sessionRes.text().catch(() => "");
        throw new Error(`session mint failed: ${sessionRes.status} ${detail}`);
      }
      const { token } = (await sessionRes.json()) as { token?: string };
      if (!token) throw new Error("missing ephemeral token");

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          // @ts-ignore chromium hint
          channelCount: 1,
        },
      });
      streamRef.current = stream;

      const AC: typeof AudioContext =
        // @ts-ignore safari prefix
        window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AC();
      audioCtxRef.current = ctx;
      await ctx.audioWorklet.addModule("/pcm16-worklet.js");

      const source = ctx.createMediaStreamSource(stream);
      sourceNodeRef.current = source;
      const worklet = new AudioWorkletNode(ctx, "pcm16-worklet", {
        processorOptions: { targetRate: 24000, frameMs: 100 },
      });
      workletNodeRef.current = worklet;

      const ws = new WebSocket(REALTIME_WS_URL, [
        "realtime",
        `openai-insecure-api-key.${token}`,
        "openai-beta.realtime-v1",
      ]);
      wsRef.current = ws;

      const wsOpen = new Promise<void>((resolve, reject) => {
        ws.onopen = () => resolve();
        ws.onerror = () => reject(new Error("WebSocket error during open"));
      });
      await wsOpen;

      ws.onmessage = handleServerEvent;
      ws.onclose = (ev) => {
        if (!stoppingRef.current) {
          setError((e) => e ?? `WS closed (${ev.code})`);
          setStatus((s) => (s === "recording" ? "error" : s));
        }
      };
      ws.onerror = () => {
        if (!stoppingRef.current) {
          setError((e) => e ?? "WebSocket error");
          setStatus("error");
        }
      };

      worklet.port.onmessage = (e: MessageEvent<ArrayBuffer>) => {
        if (stoppingRef.current) return;
        if (ws.readyState !== WebSocket.OPEN) return;
        const b64 = int16ToBase64(e.data);
        ws.send(
          JSON.stringify({ type: "input_audio_buffer.append", audio: b64 })
        );
      };

      source.connect(worklet);
      // Worklet does not need to play out — but some browsers skip processing
      // unless the node is connected to the destination. Route through a muted
      // GainNode to keep processing alive without audible feedback.
      const mute = ctx.createGain();
      mute.gain.value = 0;
      worklet.connect(mute);
      mute.connect(ctx.destination);

      setStatus("recording");
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      setError(err.message);
      setStatus("error");
      setFatal(true);
      tearDown();
    }
  }, [status, handleServerEvent, tearDown]);

  useEffect(() => {
    return () => {
      tearDown();
    };
  }, [tearDown]);

  return { spokenTokens, status, error, fatal, stats, start, stop, reset };
}
