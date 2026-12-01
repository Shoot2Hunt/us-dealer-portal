/**
 * Shown while a portal page is loading (the loading.tsx files under (portal)). It fades in
 * after a short delay, so fast pages never flash it: only slow ones show the loader.
 * No JavaScript: it's streamed instantly and replaced as soon as the page is ready.
 */
export function PageLoading({ label = "Loading…", rows = 4 }: { label?: string; rows?: number }) {
  return (
    <div role="status" aria-live="polite" className="animate-[fade-in_0.25s_ease-out_0.3s_both]">
      {/* Thin progress bar along the top of the window. */}
      <div className="fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden bg-accent/15" aria-hidden="true">
        <div className="h-full w-1/3 animate-[sync-slide_1.1s_ease-in-out_infinite] bg-accent" />
      </div>

      <div className="flex items-center gap-2.5 py-2 text-sm text-muted">
        <span className="icon-[lucide--loader-circle] h-5 w-5 animate-spin text-accent" aria-hidden="true" />
        {label}
      </div>

      {/* A rough outline of a page, so the layout doesn't jump when content arrives. */}
      <div className="mt-4 space-y-4" aria-hidden="true">
        <div className="h-7 w-56 animate-pulse rounded-md bg-line/70" />
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="card space-y-3">
            <div className="h-4 w-1/3 animate-pulse rounded bg-line/70" />
            <div className="h-3 w-2/3 animate-pulse rounded bg-line/50" />
            <div className="h-3 w-1/2 animate-pulse rounded bg-line/50" />
          </div>
        ))}
      </div>
    </div>
  );
}
