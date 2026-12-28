"use client";

import { useCallback, useRef, useState } from "react";
import { defineAnnotation, defineDecorator, defineSchema, defineTextBlock, EditorProvider, PortableTextEditable, useEditor, useEditorSelector, type PortableTextBlock } from "@portabletext/editor";
import { EventListenerPlugin, NodePlugin } from "@portabletext/editor/plugins";
import { getActiveAnnotations, getActiveStyle, getFocusTextBlock, isActiveDecorator, isActiveListItem, isSelectionCollapsed } from "@portabletext/editor/selectors";
import { isTextLink, TEXT_MARKS, TEXT_STYLES } from "@/lib/admin-data/content-defs";
import { isHexColor, RICH_TEXT, textColorProps } from "@/lib/rich-text";
import { ColorPopup } from "./color-popup";

/** The page text editor. Saves Portable Text, the same format Studio's editor writes. */

const schemaDefinition = defineSchema({
  styles: TEXT_STYLES.map((name) => ({ name })),
  decorators: TEXT_MARKS.map((name) => ({ name })),
  lists: [{ name: "bullet" }, { name: "number" }],
  annotations: [{ name: "link", fields: [{ name: "href", type: "string" }] }, { name: "textColor", fields: [{ name: "color", type: "string" }] }],
});

const mark = (type: string, Tag: "strong" | "em" | "u" | "s" | "code") => defineDecorator({ type, render: ({ children }) => <Tag>{children}</Tag> });
const nodes = [
  defineTextBlock({
    type: "block",
    render: ({ attributes, children, node }) => {
      const { style = "normal", listItem, level = 1 } = node as { style?: string; listItem?: string; level?: number };
      if (listItem) {
        return (
          <div
            {...attributes}
            style={{
              display: "list-item", marginBlock: "0.25rem 0", marginLeft: `${level * 1.5}rem`, listStyleType: listItem === "number" ? "decimal" : "disc",
              // Every list starts again at 1: bullets don't count towards the numbers after them.
              ...(listItem === "number" ? {} : { counterSet: "list-item 0", counterIncrement: "list-item 0" }),
            }}
          >
            {children}
          </div>
        );
      }
      const Tag = (/^h[1-6]$|^blockquote$/.test(style) ? style : "p") as "p";
      return <Tag {...attributes} style={{ counterSet: "list-item 0" }}>{children}</Tag>;
    },
  }),
  mark("strong", "strong"), mark("em", "em"), mark("underline", "u"), mark("strike-through", "s"), mark("code", "code"),
  // Not a real link: clicking it should place the cursor.
  defineAnnotation({ type: "link", render: ({ annotation, children }) => <span className="text-accent underline" title={String(annotation.href ?? "")}>{children}</span> }),
  defineAnnotation({ type: "textColor", render: ({ annotation, children }) => <span {...textColorProps(annotation.color)}>{children}</span> }),
];

const STYLE_NAMES: Record<string, string> = { normal: "Paragraph", h1: "Heading 1", h2: "Heading 2", h3: "Heading 3", h4: "Heading 4", h5: "Heading 5", h6: "Heading 6", blockquote: "Quote" };

export function RichText({ value, onChange, labelledBy, invalid }: { value: unknown; onChange: (v: unknown) => void; labelledBy: string; invalid: boolean }) {
  // Read once: from here the editor has the text, and reports every change.
  const [initialValue] = useState(() => (Array.isArray(value) && value.length ? (value as PortableTextBlock[]) : undefined));
  return (
    <EditorProvider initialConfig={{ schemaDefinition, initialValue }}>
      <NodePlugin nodes={nodes} />
      <Report onChange={onChange} />
      <div className={`rounded border bg-surface ${invalid ? "border-red-500" : "border-line"}`}>
        <Toolbar />
        <PortableTextEditable
          aria-labelledby={labelledBy}
          className={`${RICH_TEXT} min-h-72 px-4 py-3 outline-none`}
          renderPlaceholder={() => <span className="text-muted">Start writing…</span>}
        />
      </div>
    </EditorProvider>
  );
}

/**
 * Passes on every change right away. The editor's own "mutation" event waits for a pause in
 * typing, so saving straight after an edit would miss it.
 */
function Report({ onChange }: { onChange: (v: unknown) => void }) {
  const editor = useEditor();
  const waiting = useRef(false);
  const report = () => {
    waiting.current = false;
    onChange(editor.getSnapshot().context.value);
  };
  return (
    <EventListenerPlugin
      on={(e) => {
        // One edit can be several patches: report once they're all in.
        if (e.type !== "patch" || waiting.current) return;
        waiting.current = true;
        queueMicrotask(report);
      }}
    />
  );
}

function Toolbar() {
  const editor = useEditor();
  const style = useEditorSelector(editor, getActiveStyle);
  const annotations = useEditorSelector(editor, getActiveAnnotations);
  const link = annotations.find((a) => a._type === "link");
  const picked = annotations.find((a) => a._type === "textColor")?.color;
  const color = isHexColor(picked) ? picked : undefined;
  const collapsed = useEditorSelector(editor, isSelectionCollapsed);
  const block = useEditorSelector(editor, getFocusTextBlock);
  const [href, setHref] = useState<string | null>(null);
  const [coloring, setColoring] = useState(false);
  const colorButton = useRef<HTMLButtonElement>(null);
  const closeColor = useCallback(() => setColoring(false), []);
  const bad = href !== null && href.trim() !== "" && !isTextLink(fix(href));
  const focus = () => editor.send({ type: "focus" });

  function applyLink() {
    const to = fix(href ?? "");
    if (!isTextLink(to)) return;
    if (link && block) editor.send({ type: "annotation.set", at: [{ _key: block.node._key }, "markDefs", { _key: link._key }], props: { href: to } });
    else editor.send({ type: "annotation.add", annotation: { name: "link", value: { href: to } } });
    setHref(null);
    focus();
  }

  /** Null goes back to the normal color. Adding replaces the color that was there. */
  function applyColor(c: string | null) {
    if (c) editor.send({ type: "annotation.add", annotation: { name: "textColor", value: { color: c } } });
    else editor.send({ type: "annotation.remove", annotation: { name: "textColor" } });
    setColoring(false);
    focus();
  }

  return (
    <div className="sticky top-0 z-10 rounded-t border-b border-line bg-panel px-2 py-1.5 lg:top-8">
      <div role="toolbar" aria-label="Text formatting" className="flex flex-wrap items-center gap-1">
        <select
          aria-label="Text style" className="input mr-1 w-auto py-1 text-sm" value={style ?? "normal"}
          onChange={(e) => {
            editor.send({ type: "style.toggle", style: e.target.value });
            focus();
          }}
        >
          {TEXT_STYLES.map((s) => <option key={s} value={s}>{STYLE_NAMES[s]}</option>)}
        </select>
        <Mark name="strong" label="Bold" icon="icon-[lucide--bold]" />
        <Mark name="em" label="Italic" icon="icon-[lucide--italic]" />
        <Mark name="underline" label="Underline" icon="icon-[lucide--underline]" />
        <Mark name="strike-through" label="Strikethrough" icon="icon-[lucide--strikethrough]" />
        <button
          ref={colorButton} type="button" title={!color && collapsed ? "Select some text to color it" : "Text color"} aria-label="Text color" aria-haspopup="dialog" aria-expanded={coloring} disabled={!coloring && !color && collapsed}
          className={`flex h-8 items-center gap-1.5 rounded px-2 text-sm disabled:opacity-50 ${coloring ? "bg-ink text-white" : "hover:bg-line"}`}
          // Keeps the text selected.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => { setColoring(!coloring); setHref(null); }}
        >
          {/* The text's color, or a rainbow when it has none. */}
          <span className="h-4 w-4 rounded-full border border-black/20 dark:border-white/30" style={{ background: color ?? "conic-gradient(#c62828, #e8a93a, #2e7d32, #1d5fbf, #7b3fa0, #c62828)" }} aria-hidden="true" />
          Color
        </button>
        <List name="bullet" label="Bulleted list" icon="icon-[lucide--list]" />
        <List name="number" label="Numbered list" icon="icon-[lucide--list-ordered]" />
        <Tool label={link ? "Edit link" : collapsed ? "Select some text to link it" : "Link"} icon="icon-[lucide--link]" on={Boolean(link)} disabled={!link && collapsed} onClick={() => { setHref(href === null ? String(link?.href ?? "") : null); setColoring(false); }} />
        {link && <Tool label="Remove link" icon="icon-[lucide--unlink]" onClick={() => editor.send({ type: "annotation.remove", annotation: { name: "link" } })} />}
        <span className="flex-1" />
        <Tool label="Undo" icon="icon-[lucide--undo-2]" onClick={() => editor.send({ type: "history.undo" })} />
        <Tool label="Redo" icon="icon-[lucide--redo-2]" onClick={() => editor.send({ type: "history.redo" })} />
      </div>
      {coloring && <ColorPopup value={color} anchor={colorButton} onApply={applyColor} onRemove={color ? () => applyColor(null) : undefined} onClose={closeColor} />}
      {href !== null && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            // Opened by the button just clicked.
            autoFocus className="input min-w-48 flex-1 py-1" aria-label="Link address" aria-invalid={bad} placeholder="https://…, /inventory, mailto:… or tel:…" value={href}
            onChange={(e) => setHref(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setHref(null);
              if (e.key !== "Enter") return;
              e.preventDefault();
              applyLink();
            }}
          />
          <button type="button" className="btn-ghost" disabled={!href.trim() || bad} onClick={applyLink}>Apply</button>
          <button type="button" className="text-sm text-muted hover:underline" onClick={() => setHref(null)}>Cancel</button>
          {bad && <span className="basis-full text-xs text-red-700">Start it with https://, mailto:, tel: or /</span>}
        </div>
      )}
    </div>
  );
}

/** "example.com" and "name@example.com" are what people type. */
function fix(raw: string): string {
  const s = raw.trim();
  if (/^[^\s@/:]+@[^\s@/:]+\.[a-z]{2,}$/i.test(s)) return `mailto:${s}`;
  return /^[\w-]+(\.[\w-]+)*\.[a-z]{2,}(\/\S*)?$/i.test(s) ? `https://${s}` : s;
}

function Tool({ label, icon, on, disabled, onClick }: { label: string; icon: string; on?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button" title={label} aria-label={label} aria-pressed={on} disabled={disabled}
      className={`flex h-8 w-8 items-center justify-center rounded disabled:opacity-30 ${on ? "bg-ink text-white" : "hover:bg-line"}`}
      // Keeps the text selected.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      <span className={`${icon} h-4 w-4`} aria-hidden="true" />
    </button>
  );
}

function Mark({ name, ...rest }: { name: string; label: string; icon: string }) {
  const editor = useEditor();
  const on = useEditorSelector(editor, isActiveDecorator(name));
  return <Tool {...rest} on={on} onClick={() => { editor.send({ type: "decorator.toggle", decorator: name }); editor.send({ type: "focus" }); }} />;
}

function List({ name, ...rest }: { name: string; label: string; icon: string }) {
  const editor = useEditor();
  const on = useEditorSelector(editor, isActiveListItem(name));
  return <Tool {...rest} on={on} onClick={() => { editor.send({ type: "list item.toggle", listItem: name }); editor.send({ type: "focus" }); }} />;
}
