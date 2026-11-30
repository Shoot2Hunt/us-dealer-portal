"use client";

import type { InputProps } from "sanity";

/**
 * Studio's normal text box, made for code: monospace, no spellcheck, and Tab indents
 * (two spaces) instead of jumping to the next field. Shift+Tab still moves to the previous field.
 */
export function CodeInput(props: InputProps) {
  return (
    <div
      className="code-input"
      // No red squiggles under code.
      onFocusCapture={(e) => {
        if (e.target instanceof HTMLTextAreaElement) e.target.spellcheck = false;
      }}
      onKeyDown={(e) => {
        const el = e.target as HTMLElement;
        if (e.key !== "Tab" || e.shiftKey || el.tagName !== "TEXTAREA") return;
        e.preventDefault();
        // insertText keeps undo history and fires the input event Studio listens to.
        document.execCommand("insertText", false, "  ");
      }}
    >
      <style>{`.code-input textarea { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace !important; font-size: 13px !important; line-height: 1.5 !important; tab-size: 2; white-space: pre; overflow-x: auto; }`}</style>
      {props.renderDefault(props)}
    </div>
  );
}
