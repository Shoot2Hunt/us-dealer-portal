import type { Page } from "@/sanity/content";
import { PageContent, preparePage } from "@/components/page-content";

/** A Studio page (text editor or HTML & CSS), shared by /p/<slug> and the Studio preview. */
export function ContentPage({ raw, admin, supportEmail, preview = false }: { raw: Page; admin: boolean; supportEmail?: string; preview?: boolean }) {
  const page = preparePage(raw);
  // Opens this page's document in Studio, whichever list it sits in.
  const editHref = `/studio/intent/edit/id=${encodeURIComponent(raw.id.replace(/^drafts\./, ""))};type=page/`;
  const editButton = (
    <a href={editHref} target="_blank" rel="noopener noreferrer" className="btn-ghost inline-flex shrink-0 items-center gap-1.5 text-sm">
      <span className="icon-[lucide--pencil] h-4 w-4" aria-hidden="true" /> Edit page
    </a>
  );
  // In a preview the Studio tab is already open, so no edit button.
  const showEdit = admin && !preview;
  // HTML pages get the full width so their own layout has room; text pages stay readable-width.
  const width = page.kind === "html" ? "max-w-7xl" : "max-w-3xl";

  return (
    <article className={`mx-auto ${width} space-y-4`}>
      {(page.showTitle || !page.filled) ? (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{raw.title || "Untitled page"}</h1>
          {showEdit && page.filled && editButton}
        </div>
      ) : (
        showEdit && <div className="flex justify-end">{editButton}</div>
      )}

      {page.filled ? (
        <PageContent page={page} />
      ) : admin ? (
        <div className="card flex flex-col items-center gap-3 border-dashed py-12 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-accent-soft text-accent">
            <span className="icon-[lucide--file-pen-line] h-7 w-7" aria-hidden="true" />
          </span>
          <p className="font-display text-lg font-semibold">This page is empty</p>
          <p className="max-w-sm text-sm text-muted">
            {preview
              ? "Add content in Studio, then reload this tab to see it."
              : <>Dealers see a &ldquo;nothing here yet&rdquo; message until you add content. Changes show here within about 30 seconds of publishing.</>}
          </p>
          {!preview && (
            <a href={editHref} target="_blank" rel="noopener noreferrer" className="btn-accent mt-1 inline-flex items-center gap-1.5">
              <span className="icon-[lucide--pencil] h-4 w-4" aria-hidden="true" /> Add content in Studio
            </a>
          )}
        </div>
      ) : (
        <p className="rounded-md bg-panel px-4 py-3 text-muted">
          Nothing here yet. Check back soon.
          {supportEmail && (
            <>
              {" "}Questions? Email <a href={`mailto:${supportEmail}`} className="text-accent underline">{supportEmail}</a>.
            </>
          )}
        </p>
      )}
    </article>
  );
}
