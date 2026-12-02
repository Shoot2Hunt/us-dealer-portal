/**
 * The card processing fee (Studio → Payment settings → Card fee %). Charged on top of what
 * a card pays toward an order, per brand. Plain math with no server imports, so checkout
 * shows exactly what the server charges.
 */
export function cardFeeCents(amountCents: number, percent: number): number {
  if (!(percent > 0) || !(amountCents > 0)) return 0;
  return Math.round((amountCents * percent) / 100);
}

/** e.g. 3.5 → "3.5%" */
export const feeLabel = (percent: number) => `${Number(percent.toFixed(2))}%`;
