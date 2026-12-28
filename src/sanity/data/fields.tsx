"use client";

import { useRef, useState } from "react";
import { Box, Button, Card, Checkbox, Flex, Grid, Radio, Select, Stack, Switch, Text, TextArea, TextInput } from "@sanity/ui";
import { useClient } from "sanity";
import { AddIcon } from "@sanity/icons/Add";
import { CloseIcon } from "@sanity/icons/Close";
import { TrashIcon } from "@sanity/icons/Trash";
import { UploadIcon } from "@sanity/icons/Upload";
import { isSecretMarker, type Field, type Values } from "../../lib/admin-data/defs";
import { DealerPricePreview, ProductPicker } from "../components/product-pricing";

/**
 * One form field for the Studio data panes, drawn from its definition in
 * src/lib/admin-data/defs.ts. Looks like Studio's own inputs (@sanity/ui).
 */

type Props = {
  field: Field;
  value: unknown;
  /** The whole record, for fields that depend on others (product picker, price preview). */
  values: Values;
  onChange: (value: unknown) => void;
  /** Change several fields at once (the product picker). */
  onPatch: (patch: Values) => void;
  error?: string;
};

const pad = (n: number) => String(n).padStart(2, "0");
/** ISO → the value a datetime-local input wants (the admin's own time zone). */
function toLocalInput(iso: unknown): string {
  if (typeof iso !== "string" || !iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const fromLocalInput = (s: string) => (s ? new Date(s).toISOString() : null);

const STYLES = `
.dp-field input[type="datetime-local"], .dp-field input[type="date"] { color-scheme: light dark; }
`;
export const FieldStyles = () => <style>{STYLES}</style>;

function Heading({ field, error }: { field: Field; error?: string }) {
  return (
    <Stack gap={2}>
      <Text size={1} weight="semibold">
        {field.title}
        {field.required && <span aria-hidden="true"> *</span>}
      </Text>
      {field.description && <Text size={1} muted>{field.description}</Text>}
      {error && <Text size={1} style={{ color: "var(--card-badge-critical-fg-color, #c00)" }}>{error}</Text>}
    </Stack>
  );
}

export function FieldInput(props: Props) {
  const { field, value, values, onChange, onPatch, error } = props;
  const tone = error ? "critical" : undefined;
  const ro = field.readOnly;

  switch (field.type) {
    case "productPicker":
      return <ProductPicker values={values} onChange={onPatch} error={error} />;

    case "boolean":
      return (
        <Flex gap={3} align="flex-start">
          <Box paddingTop={1}>
            <Switch checked={value === true} disabled={ro} onChange={(e) => onChange(e.currentTarget.checked)} />
          </Box>
          <Box flex={1}>
            <Heading field={field} error={error} />
          </Box>
        </Flex>
      );

    case "string":
      return (
        <Stack gap={3}>
          <Heading field={field} error={error} />
          <TextInput
            value={typeof value === "string" ? value : ""}
            readOnly={ro}
            customValidity={error}
            placeholder={field.placeholder}
            maxLength={field.max ? field.max + 10 : undefined}
            onChange={(e) => onChange(e.currentTarget.value)}
          />
        </Stack>
      );

    case "secret":
      return (
        <Stack gap={3}>
          <Heading field={field} error={error} />
          <SecretInput value={value} readOnly={ro} error={error} onChange={onChange} />
        </Stack>
      );

    case "text":
      return (
        <Stack gap={3}>
          <Heading field={field} error={error} />
          <TextArea value={typeof value === "string" ? value : ""} readOnly={ro} rows={field.rows ?? 3} customValidity={error} onChange={(e) => onChange(e.currentTarget.value)} />
        </Stack>
      );

    case "number":
      return (
        <Stack gap={3}>
          <Heading field={field} error={error} />
          <NumberInput value={value} readOnly={ro} error={error} step={field.integer ? 1 : "any"} onChange={onChange} />
          {field.ui === "dealerPrice" && <DealerPricePreview values={values} />}
        </Stack>
      );

    case "datetime":
      return (
        <Stack gap={3} className="dp-field">
          <Heading field={field} error={error} />
          {ro ? (
            <Text size={1}>{typeof value === "string" ? new Date(value).toLocaleString() : "—"}</Text>
          ) : (
            <Flex gap={2}>
              <Box flex={1}>
                <TextInput type="datetime-local" value={toLocalInput(value)} customValidity={error} onChange={(e) => onChange(fromLocalInput(e.currentTarget.value))} />
              </Box>
              {typeof value === "string" && <Button type="button" mode="bleed" icon={CloseIcon} title="Clear" aria-label="Clear" onClick={() => onChange(null)} />}
            </Flex>
          )}
        </Stack>
      );

    case "date":
      return (
        <Stack gap={3} className="dp-field">
          <Heading field={field} error={error} />
          {ro ? (
            <Text size={1}>{typeof value === "string" ? new Date(`${value}T00:00:00`).toLocaleDateString() : "—"}</Text>
          ) : (
            <Flex gap={2}>
              <Box flex={1}>
                <TextInput type="date" value={typeof value === "string" ? value : ""} customValidity={error} onChange={(e) => onChange(e.currentTarget.value || null)} />
              </Box>
              {typeof value === "string" && <Button type="button" mode="bleed" icon={CloseIcon} title="Clear" aria-label="Clear" onClick={() => onChange(null)} />}
            </Flex>
          )}
        </Stack>
      );

    case "select": {
      const current = field.options.findIndex((o) => o.value === value);
      if (field.radio) {
        return (
          <Stack gap={3}>
            <Heading field={field} error={error} />
            <Stack gap={2}>
              {field.options.map((o) => (
                <Flex key={String(o.value)} as="label" gap={2} align="center" style={{ cursor: ro ? "default" : "pointer" }}>
                  <Radio checked={o.value === value} disabled={ro} onChange={() => onChange(o.value)} name={field.name} />
                  <Text size={1}>{o.title}</Text>
                </Flex>
              ))}
            </Stack>
          </Stack>
        );
      }
      return (
        <Stack gap={3}>
          <Heading field={field} error={error} />
          <Select value={current < 0 ? "" : String(current)} disabled={ro} customValidity={error} onChange={(e) => onChange(e.currentTarget.value === "" ? null : field.options[Number(e.currentTarget.value)]?.value ?? null)}>
            {!field.required && <option value="">—</option>}
            {field.options.map((o, i) => (
              <option key={String(o.value)} value={String(i)}>{o.title}</option>
            ))}
          </Select>
        </Stack>
      );
    }

    case "multi": {
      const set = new Set(Array.isArray(value) ? (value as string[]) : []);
      const toggle = (v: string) => {
        const next = new Set(set);
        if (next.has(v)) next.delete(v);
        else next.add(v);
        // Keep the options' order.
        onChange(field.options.map((o) => String(o.value)).filter((x) => next.has(x)));
      };
      return (
        <Stack gap={3}>
          <Heading field={field} error={error} />
          <Grid gridTemplateColumns={field.options.length > 8 ? [4, 6, 8] : [1, 2]} gap={2}>
            {field.options.map((o) => (
              <Flex key={String(o.value)} as="label" gap={2} align="center" style={{ cursor: ro ? "default" : "pointer" }}>
                <Checkbox checked={set.has(String(o.value))} disabled={ro} onChange={() => toggle(String(o.value))} />
                <Text size={1}>{o.title}</Text>
              </Flex>
            ))}
          </Grid>
        </Stack>
      );
    }

    case "tags":
      return <TagsInput {...props} field={field} tone={tone} />;

    case "image":
      return <ImageInput {...props} />;

    // Only used by content that Studio edits with its own forms.
    case "custom":
      return null;

    case "rows":
      return <RowsInput {...props} field={field} />;
  }
}

/**
 * A key or password (defs.ts "secret"). The server never sends a saved one back, only
 * { secretSaved }: leaving that untouched keeps it, typing replaces it, Remove clears it (null).
 */
function SecretInput({ value, onChange, readOnly, error }: { value: unknown; onChange: (v: unknown) => void; readOnly?: boolean; error?: string }) {
  // The latest marker from the server (it changes after a save), so Cancel / "Keep the saved key" can put it back.
  const [initial, setInitial] = useState(() => (isSecretMarker(value) ? value : { secretSaved: false }));
  if (isSecretMarker(value) && value.secretSaved !== initial.secretSaved) setInitial(value);
  const editing = typeof value === "string";

  if (initial.secretSaved && !editing) {
    const removing = value === null;
    return (
      <Flex gap={2} align="center" wrap="wrap">
        <Text size={1} muted>{removing ? "Will be removed when you save." : "Saved. Hidden for security."}</Text>
        {!readOnly &&
          (removing ? (
            <Button type="button" mode="ghost" text="Keep the saved key" onClick={() => onChange(initial)} />
          ) : (
            <>
              <Button type="button" mode="ghost" text="Replace" onClick={() => onChange("")} />
              <Button type="button" mode="ghost" tone="critical" icon={TrashIcon} text="Remove" onClick={() => onChange(null)} />
            </>
          ))}
      </Flex>
    );
  }
  return (
    <Flex gap={2} align="center">
      <Box flex={1}>
        <TextInput
          type="password"
          autoComplete="off"
          value={editing ? value : ""}
          readOnly={readOnly}
          customValidity={error}
          placeholder={initial.secretSaved ? "Paste the new key" : "Paste the key"}
          onChange={(e) => onChange(e.currentTarget.value)}
        />
      </Box>
      {initial.secretSaved && <Button type="button" mode="ghost" text="Cancel" onClick={() => onChange(initial)} />}
    </Flex>
  );
}

/** A number box that lets the admin type freely ("1.", "") and only commits numbers. */
function NumberInput({ value, onChange, readOnly, error, step }: { value: unknown; onChange: (v: unknown) => void; readOnly?: boolean; error?: string; step: number | "any" }) {
  const [text, setText] = useState(typeof value === "number" ? String(value) : "");
  const [last, setLast] = useState(value);
  // The value changed from outside (reload, duplicate): show it.
  if (value !== last) {
    setLast(value);
    if (Number(text) !== value) setText(typeof value === "number" ? String(value) : "");
  }
  return (
    <TextInput
      inputMode="decimal"
      type="number"
      step={step}
      value={text}
      readOnly={readOnly}
      customValidity={error}
      onChange={(e) => {
        const t = e.currentTarget.value;
        setText(t);
        const n = t.trim() === "" ? null : Number(t);
        const next = n === null || Number.isFinite(n) ? n : value;
        setLast(next);
        onChange(next);
      }}
    />
  );
}

function TagsInput({ field, value, onChange, error, tone }: Props & { field: Extract<Field, { type: "tags" }>; tone?: "critical" }) {
  const tags = Array.isArray(value) ? (value as string[]) : [];
  const [draft, setDraft] = useState("");
  const add = () => {
    const parts = draft.split(/[,\n]/).map((x) => (field.lower || field.email ? x.trim().toLowerCase() : x.trim())).filter(Boolean);
    if (parts.length) onChange([...new Set([...tags, ...parts])]);
    setDraft("");
  };
  return (
    <Stack gap={3}>
      <Heading field={field} error={error} />
      {tags.length > 0 && (
        <Flex gap={1} wrap="wrap">
          {tags.map((t) => (
            <Card key={t} radius={2} paddingLeft={2} tone={tone ?? "primary"} border>
              <Flex align="center" gap={1}>
                <Text size={1}>{t}</Text>
                {!field.readOnly && <Button type="button" mode="bleed" fontSize={0} padding={2} icon={CloseIcon} aria-label={`Remove ${t}`} onClick={() => onChange(tags.filter((x) => x !== t))} />}
              </Flex>
            </Card>
          ))}
        </Flex>
      )}
      {!field.readOnly && (
        <Flex gap={2}>
          <Box flex={1}>
            <TextInput
              value={draft}
              placeholder="Type and press Enter (commas add several)"
              onChange={(e) => setDraft(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  add();
                }
              }}
              onBlur={add}
            />
          </Box>
          <Button type="button" mode="ghost" icon={AddIcon} text="Add" onClick={add} disabled={!draft.trim()} />
        </Flex>
      )}
    </Stack>
  );
}

/**
 * Promotion banners: uploaded to Sanity's image CDN (they're shown to dealers anyway, and
 * Sanity serves resized copies). Only the URL is kept in Postgres.
 */
function ImageInput({ field, value, onChange, error }: Props) {
  const client = useClient({ apiVersion: "2026-11-01" });
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setUploadError(null);
    try {
      const asset = await client.assets.upload("image", file, { filename: file.name });
      onChange(asset.url);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack gap={3}>
      <Heading field={field} error={error ?? uploadError ?? undefined} />
      {typeof value === "string" && value && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`${value}?w=600&fit=max&auto=format`} alt="" style={{ maxWidth: "100%", maxHeight: 220, objectFit: "contain", borderRadius: 4, alignSelf: "flex-start" }} />
      )}
      <Flex gap={2}>
        <Button type="button" mode="ghost" icon={UploadIcon} text={busy ? "Uploading…" : value ? "Replace image" : "Upload image"} loading={busy} disabled={busy} onClick={() => input.current?.click()} />
        {typeof value === "string" && value && <Button type="button" mode="bleed" tone="critical" icon={TrashIcon} text="Remove" onClick={() => onChange(null)} />}
      </Flex>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (f) void upload(f);
        }}
      />
    </Stack>
  );
}

/** A list of small objects (shipping restrictions): each row is a card with its own fields. */
function RowsInput({ field, value, onChange, error }: Props & { field: Extract<Field, { type: "rows" }> }) {
  const rows = Array.isArray(value) ? (value as Values[]) : [];
  const set = (i: number, patch: Values) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <Stack gap={3}>
      <Heading field={field} error={error} />
      {rows.map((row, i) => (
        <Card key={i} padding={3} radius={2} border>
          <Stack gap={4}>
            <Flex align="center" gap={2}>
              <Box flex={1}>
                <Text size={1} weight="semibold">{field.itemTitle(row)}</Text>
              </Box>
              <Button type="button" mode="bleed" tone="critical" icon={TrashIcon} aria-label="Remove" title="Remove" onClick={() => onChange(rows.filter((_, j) => j !== i))} />
            </Flex>
            {field.fields.map((sub) => (
              <FieldInput key={sub.name} field={sub} value={row[sub.name]} values={row} onChange={(v) => set(i, { [sub.name]: v })} onPatch={(p) => set(i, p)} />
            ))}
          </Stack>
        </Card>
      ))}
      <Box>
        <Button type="button" mode="ghost" icon={AddIcon} text="Add" onClick={() => onChange([...rows, Object.fromEntries(field.fields.map((f) => [f.name, f.type === "multi" ? [] : null]))])} />
      </Box>
    </Stack>
  );
}
