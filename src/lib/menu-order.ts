/**
 * Moving items in the header menu: one flat list where a `nested` item sits in the dropdown of
 * the nearest top-level item above it. A top-level item always moves with its dropdown.
 */
type Item = { nested?: unknown };
const isNested = (r: Item | undefined) => r?.nested === true;

/** How many rows move together from here: the item, and its dropdown if it's a top-level one. */
export function blockSize(rows: Item[], at: number): number {
  let end = at + 1;
  if (!isNested(rows[at])) while (isNested(rows[end])) end++;
  return end - at;
}

/** Move the item at `from` so it lands before the row now at `to` (rows.length: the end). */
export function moveBlock<T extends Item>(rows: T[], from: number, to: number): T[] {
  const size = blockSize(rows, from);
  // A top-level item never lands inside another one's dropdown.
  if (!isNested(rows[from])) while (isNested(rows[to])) to++;
  if (to >= from && to <= from + size) return rows;
  const block = rows.slice(from, from + size);
  const rest = [...rows.slice(0, from), ...rows.slice(from + size)];
  const at = to > from ? to - size : to;
  const out = [...rest.slice(0, at), ...block, ...rest.slice(at)];
  // Nothing above the first item for it to sit under.
  return isNested(out[0]) ? [{ ...out[0]!, nested: false }, ...out.slice(1)] : out;
}

/** One step up or down; the same list when it's already at that end. */
export function stepBlock<T extends Item>(rows: T[], at: number, by: -1 | 1): T[] {
  if (by === 1) {
    const next = at + blockSize(rows, at);
    return next >= rows.length ? rows : moveBlock(rows, at, next + (isNested(rows[at]) ? 1 : blockSize(rows, next)));
  }
  let to = at - 1;
  if (!isNested(rows[at])) while (to > 0 && isNested(rows[to])) to--;
  // An item in the first dropdown can't go above the item it's under.
  return to < 0 || (isNested(rows[at]) && to === 0) ? rows : moveBlock(rows, at, to);
}
