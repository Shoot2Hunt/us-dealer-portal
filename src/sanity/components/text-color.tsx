"use client";

import type { BlockAnnotationProps } from "sanity";
import { isHexColor } from "@/lib/rich-text";

/** Colored text in Studio's page editor, shown in its color. */
export function TextColorAnnotation(props: BlockAnnotationProps) {
  const color = (props.value as { color?: unknown }).color;
  return <span style={isHexColor(color) ? { color } : undefined}>{props.renderDefault(props)}</span>;
}
