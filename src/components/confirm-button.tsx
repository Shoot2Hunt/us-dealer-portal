"use client";

/** A submit button that asks "Are you sure?" first. Works inside any server-action form. */
export function ConfirmButton({ confirm, children, ...props }: React.ComponentProps<"button"> & { confirm: string }) {
  return (
    <button
      {...props}
      onClick={(e) => {
        if (!window.confirm(confirm)) e.preventDefault();
        props.onClick?.(e);
      }}
    >
      {children}
    </button>
  );
}
