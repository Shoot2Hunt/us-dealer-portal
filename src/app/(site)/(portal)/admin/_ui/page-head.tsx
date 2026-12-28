import Link from "next/link";

/** An admin page's title with its "Add new" button beside it, and a line about the page. */
export function PageHead({ title, addHref, addLabel = "Add new", back, children }: { title: string; addHref?: string; addLabel?: string; back?: { href: string; label: string }; children?: React.ReactNode }) {
  return (
    <div>
      {back && (
        <Link href={back.href} className="mb-1 inline-flex items-center gap-1 text-sm text-accent hover:underline">
          <span className="icon-[lucide--arrow-left] h-4 w-4" aria-hidden="true" /> {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {addHref && (
          <Link href={addHref} className="rounded border border-accent bg-surface px-2.5 py-1 text-sm font-medium text-accent transition-colors hover:bg-accent hover:text-white">
            {addLabel}
          </Link>
        )}
      </div>
      {children && <p className="mt-1 max-w-3xl text-sm text-muted">{children}</p>}
    </div>
  );
}

/** A titled box, like WordPress's. `more`: a link at the right of the title. */
export function Box({ title, description, more, children, className = "" }: { title?: string; description?: string; more?: { href: string; label: string }; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded border border-line bg-surface ${className}`}>
      {title && (
        <div className="flex items-baseline justify-between gap-3 border-b border-line px-4 py-2.5 text-sm">
          <h2 className="font-semibold">{title}</h2>
          {more && <Link href={more.href} className="shrink-0 text-accent hover:underline">{more.label}</Link>}
        </div>
      )}
      <div className="space-y-5 p-4">
        {description && <p className="text-sm text-muted">{description}</p>}
        {children}
      </div>
    </section>
  );
}
