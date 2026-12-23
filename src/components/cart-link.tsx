"use client";

import { useCart } from "./cart";

/** Header cart button. Opens the flyout; bumps when something lands in the cart. */
export function CartLink() {
  const { count, open, isOpen, bumpKey } = useCart();
  return (
    <button
      type="button"
      onClick={open}
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      aria-controls="cart-drawer"
      className="group header-icon"
    >
      {/* Re-keyed on every landing so the bump animation restarts. */}
      <span key={`bump-${bumpKey}`} data-cart-target className={`inline-flex ${bumpKey ? "animate-cart-bump" : ""}`}>
        <span className="icon-[lucide--shopping-cart] h-5 w-5 transition-transform duration-200 group-hover:-rotate-8" aria-hidden="true" />
      </span>
      <span className="sr-only">Cart, </span>
      {/* Always shown, 0 included. */}
      <span
        key={`count-${count}`}
        className="absolute right-0 top-0.5 flex h-4 min-w-4 animate-pop-in items-center justify-center rounded-xs bg-red-600 px-0.5 text-[10px] font-bold leading-none text-white"
      >
        {count > 999 ? "999+" : count}
        <span className="sr-only"> items</span>
      </span>
    </button>
  );
}
