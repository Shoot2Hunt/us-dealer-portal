"use client";

import { useEffect, useRef, useState } from "react";
import { Box, Flex, Text } from "@sanity/ui";
import { useToast } from "@sanity/ui/toast";
import { set, useFormValue, type ObjectItemProps } from "sanity";
import { ChevronDownIcon } from "@sanity/icons/ChevronDown";
import { EnterRightIcon } from "@sanity/icons/EnterRight";
import { TransferIcon } from "@sanity/icons/Transfer";

/** How far a dropdown link is indented, and how far to drag the handle to nest/un-nest it. */
const INDENT = 32;
const THRESHOLD = 14;

type Row = { _key?: string; nested?: boolean; label?: string };

/** Wait this long after the last keystroke before confirming a title change. */
const SAVED_TOAST_DELAY = 800;

/**
 * "Saved" toast when a menu item's title is edited. Studio saves every edit to the draft by
 * itself; this just confirms it once typing pauses, and reminds that Publish makes it live.
 */
function useTitleSavedToast(label: string | undefined, key: string | undefined) {
  const toast = useToast();
  const previous = useRef(label);
  useEffect(() => {
    if (label === previous.current) return;
    const timer = setTimeout(() => {
      previous.current = label;
      toast.push({
        id: `menu-title-saved-${key}`, // one toast per item, replaced as they keep editing
        status: "success",
        title: "Menu item title saved",
        description: label?.trim() ? `"${label.trim()}" is saved as a draft. Publish to show it in the portal menu.` : "Saved as a draft. Add a title before publishing.",
        closable: true,
      });
    }, SAVED_TOAST_DELAY);
    return () => clearTimeout(timer);
  }, [label, key, toast]);
}

/**
 * A header menu row in Studio (Appearance > Header > Menu). Rows are reordered with Studio's own
 * drag handle; the arrow handle on the left is dragged sideways to nest the row in the dropdown
 * of the item above it (right) or take it back out (left), like Shopify's menu editor. Clicking
 * the handle or pressing the left/right arrow keys on it does the same, so it also works from the keyboard.
 */
export function MenuItemRow(props: ObjectItemProps) {
  const value = props.value as Row;
  const menu = (useFormValue([props.path[0]!]) as Row[] | undefined) ?? [];
  const index = menu.findIndex((m) => m._key === value._key);
  const nested = value.nested === true && index > 0;
  const canNest = index > 0;
  const isParent = !nested && menu[index + 1]?.nested === true;
  const disabled = Boolean(props.readOnly);
  useTitleSavedToast(value.label, value._key);

  // Pointer x where the sideways drag started (null when not dragging), and how far it has moved.
  const [startX, setStartX] = useState<number | null>(null);
  const [dx, setDx] = useState(0);

  const setNested = (next: boolean) => {
    if (disabled || next === nested || (next && !canNest)) return;
    props.inputProps.onChange(set(next, ["nested"]));
  };

  // While dragging, the row follows the pointer sideways, limited to the one indent step it can take.
  const offset = startX === null ? 0 : nested ? Math.min(0, Math.max(-INDENT, dx)) : canNest ? Math.max(0, Math.min(INDENT, dx)) : 0;
  const hint = !canNest
    ? "The first item can't go in a dropdown"
    : nested
      ? "Drag left (or press the left arrow key) to move out of the dropdown"
      : "Drag right (or press the right arrow key) to put this in the dropdown of the item above";

  return (
    <Flex
      align="center"
      gap={1}
      style={{ marginRight:10,
        marginLeft: (nested ? INDENT : 0) + offset, transition: startX === null ? "margin-left 150ms ease" : "none" }}
    >
        <button
          type="button"
          title={hint}
          aria-label={nested ? "Move out of the dropdown" : "Put in the dropdown of the item above"}
          disabled={disabled || !canNest}
          onPointerDown={(e) => {
            if (disabled || !canNest) return;
            // Keep Studio's row drag-and-drop from treating this as a reorder.
            e.stopPropagation();
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            setStartX(e.clientX);
            setDx(0);
          }}
          onPointerMove={(e) => {
            if (startX !== null) setDx(e.clientX - startX);
          }}
          onPointerUp={(e) => {
            if (startX === null) return;
            const moved = e.clientX - startX;
            setStartX(null);
            setDx(0);
            if (Math.abs(moved) < 4) setNested(!nested); // a click
            else if (moved > THRESHOLD) setNested(true);
            else if (moved < -THRESHOLD) setNested(false);
          }}
          onPointerCancel={() => {
            setStartX(null);
            setDx(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") {
              e.preventDefault();
              setNested(true);
            } else if (e.key === "ArrowLeft") {
              e.preventDefault();
              setNested(false);
            }
          }}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
            width: 24,
            height: 32,
            border: 0,
            borderRadius: 4,
            background: "transparent",
            color: "var(--card-muted-fg-color)",
            cursor: disabled || !canNest ? "not-allowed" : "ew-resize",
            opacity: disabled || !canNest ? 0.35 : 1,
            touchAction: "none",
            paddingLeft:30,
          }}
        >
          {/* Bent arrow for a dropdown link, left/right arrows for a top-level item */}
          <Text size={2} muted>{nested ? <EnterRightIcon aria-hidden="true" /> : <TransferIcon aria-hidden="true" />}</Text>
        </button>
      <Box flex={1} style={{ minWidth: 0 }}>
        {props.renderDefault(props)}
      </Box>
      {isParent && (
        <Text size={1} muted title="Has a dropdown">
          <ChevronDownIcon aria-hidden="true" />
        </Text>
      )}
    </Flex>
  );
}
