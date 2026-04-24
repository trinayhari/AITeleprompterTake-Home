"use client";

import { useId } from "react";

export type EditorProps = {
  value: string;
  onChange: (v: string) => void;
  onStart: () => void;
  canStart: boolean;
};

export function Editor({ value, onChange, onStart, canStart }: EditorProps) {
  const id = useId();
  return (
    <div className="flex h-full w-full flex-col">
      <div className="mb-3 text-center text-sm text-neutral-500">
        Writing your script
      </div>
      <div className="flex flex-1 flex-col rounded-xl border border-neutral-200 bg-white p-6 shadow-sm">
        <textarea
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Type your script here..."
          className="min-h-0 flex-1 resize-none rounded-lg border border-neutral-200 bg-neutral-50 p-4 text-base leading-relaxed text-neutral-800 outline-none focus:border-indigo-300 focus:ring-1 focus:ring-indigo-200"
        />
        <div className="mt-5 flex justify-center">
          <button
            type="button"
            onClick={onStart}
            disabled={!canStart}
            className="rounded-md bg-indigo-200 px-5 py-2 text-sm font-medium text-indigo-900 shadow hover:bg-indigo-300 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Read back Script
          </button>
        </div>
      </div>
    </div>
  );
}
