"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Editor } from "@/components/Editor";
import { Teleprompter } from "@/components/Teleprompter";
import { tokenize } from "@/lib/tokenize";
import { computeTokenIndex } from "@/lib/scriptMatcher";
import { useSpeech } from "@/lib/useSpeech";

const DEFAULT_SCRIPT = `Once upon a time, in a small village tucked between silver mountains and whispering pines, there lived a curious fox named Pip. Every morning Pip set out with a question on her mind and a pocketful of acorns, hoping to trade a riddle for a story.`;

export default function Page() {
  const [script, setScript] = useState(DEFAULT_SCRIPT);
  const [mode, setMode] = useState<"edit" | "read">("edit");

  // Two indices: final (stable) and interim (volatile; updates as the
  // speaker is still forming a word). Scroll tracks the interim index.
  const [finalIndex, setFinalIndex] = useState(-1);
  const [interimIndex, setInterimIndex] = useState(-1);

  // Keep the latest values in a ref so our speech callback (which is
  // registered once) can read them without stale closure issues.
  const finalIndexRef = useRef(finalIndex);
  useEffect(() => {
    finalIndexRef.current = finalIndex;
  }, [finalIndex]);

  const scriptTokens = useMemo(() => tokenize(script), [script]);
  const scriptTokensRef = useRef(scriptTokens);
  useEffect(() => {
    scriptTokensRef.current = scriptTokens;
  }, [scriptTokens]);

  const handleResult = useCallback(
    ({ finalDelta, interim }: { finalDelta: string; interim: string }) => {
      const tokens = scriptTokensRef.current;
      const baseFinal = finalIndexRef.current;

      // Final deltas: advance the stable anchor.
      let newFinal = baseFinal;
      if (finalDelta.trim()) {
        newFinal = computeTokenIndex(finalDelta, tokens, baseFinal);
        if (newFinal !== baseFinal) setFinalIndex(newFinal);
      }

      // Interim: always re-measured from the (possibly just-updated) final
      // anchor so it can't drift.
      if (interim.trim()) {
        const newInterim = computeTokenIndex(interim, tokens, newFinal);
        setInterimIndex((prev) => Math.max(prev, newInterim));
      } else if (newFinal !== baseFinal) {
        // The interim just got absorbed into a final. Pull interim up so
        // the UI doesn't show a stale trailing highlight.
        setInterimIndex((prev) => Math.max(prev, newFinal));
      }
    },
    []
  );

  const { start, stop, status, error, supported, supportChecked } = useSpeech({
    onResult: handleResult,
  });

  const handleStart = useCallback(() => {
    if (scriptTokens.length === 0) return;
    setFinalIndex(-1);
    setInterimIndex(-1);
    finalIndexRef.current = -1;
    setMode("read");
    start();
  }, [scriptTokens.length, start]);

  const handleStop = useCallback(() => {
    stop();
    setMode("edit");
  }, [stop]);

  // Reset indices if the script is edited while not reading.
  useEffect(() => {
    if (mode === "edit") {
      setFinalIndex(-1);
      setInterimIndex(-1);
    }
  }, [script, mode]);

  // Auto-stop when the speaker has reached the end.
  useEffect(() => {
    if (
      mode === "read" &&
      scriptTokens.length > 0 &&
      finalIndex >= scriptTokens.length - 1
    ) {
      const t = setTimeout(() => handleStop(), 800);
      return () => clearTimeout(t);
    }
  }, [mode, finalIndex, scriptTokens.length, handleStop]);

  const statusLabel =
    status === "listening"
      ? "Listening"
      : status === "error"
      ? error || "Error"
      : "";
  const statusDetail =
    status === "listening"
      ? `${Math.max(0, finalIndex + 1)}/${scriptTokens.length} words`
      : undefined;

  return (
    <main className="mx-auto flex h-screen max-w-[1400px] flex-col p-6">
      <header className="mb-4 flex items-center justify-between">
        <h1 className="text-lg font-semibold tracking-tight">AI Teleprompter</h1>
        <p className="text-xs text-neutral-500">
          Web Speech API · interim + final · Levenshtein-prefix alignment
        </p>
      </header>

      {supportChecked && !supported && mode === "edit" ? (
        <div className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          This browser doesn&apos;t expose the Web Speech API. The teleprompter
          needs Chrome or Edge to listen to your speech.
        </div>
      ) : null}

      <div className="grid flex-1 grid-cols-1 gap-6 md:grid-cols-2">
        <Editor
          value={script}
          onChange={setScript}
          onStart={handleStart}
          canStart={
            scriptTokens.length > 0 &&
            mode === "edit" &&
            supportChecked &&
            supported
          }
        />
        {mode === "read" ? (
          <Teleprompter
            scriptTokens={scriptTokens}
            finalIndex={finalIndex}
            interimIndex={Math.max(interimIndex, finalIndex)}
            onStop={handleStop}
            status={statusLabel}
            statusDetail={statusDetail}
            errored={status === "error"}
          />
        ) : (
          <div className="flex h-full w-full flex-col">
            <div className="mb-3 text-center text-sm text-neutral-500">
              Read it back, script scrolls automatically
            </div>
            <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-neutral-300 bg-white/60 p-6 text-center text-neutral-400">
              <div>Hit &ldquo;Read back Script&rdquo; to start.</div>
              <div className="mt-2 text-xs">Microphone access required.</div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
