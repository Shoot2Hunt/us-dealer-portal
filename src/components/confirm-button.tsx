"use client";

import { useConfirm, type ConfirmOptions } from "@/components/confirm-dialog";

/**
 * A submit button that asks "Are you sure?" first, in the portal's own pop-up (useConfirm).
 * Works inside any server-action form, and keeps the button's own formAction, name and value.
 * `confirm` is the question, or the full pop-up options (details, button label, red for danger).
 */
export function ConfirmButton({ confirm: ask, children, ...props }: React.ComponentProps<"button"> & { confirm: string | ConfirmOptions }) {
  const [confirm, confirmDialog] = useConfirm();
  return (
    <>
      <button
        {...props}
        onClick={async (e) => {
          props.onClick?.(e);
          if (e.defaultPrevented) return;
          e.preventDefault();
          const button = e.currentTarget;
          const opts = typeof ask === "string" ? { title: ask } : ask;
          if (!(await confirm({ confirmLabel: "Yes, continue", ...opts }))) return;
          // Submits with this button as the submitter, so its formAction/name/value still apply.
          // (requestSubmit doesn't fire this click handler again, so it won't re-ask.)
          button.form?.requestSubmit(button);
        }}
      >
        {children}
      </button>
      {confirmDialog}
    </>
  );
}
