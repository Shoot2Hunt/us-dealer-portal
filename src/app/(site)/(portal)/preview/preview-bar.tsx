import { ReloadButton } from "./reload-button";

/** Above a page or blog post's preview: what this is, and the address it will have. */
export function PreviewBar({ path }: { path?: string }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <span className="icon-[lucide--eye] h-5 w-5 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1">
        <span className="font-semibold">Preview.</span> This includes changes that aren&apos;t published yet. Only people who
        can edit content can open this link. {path && <>Once published it&apos;s at <span className="font-mono">{path}</span>.</>}
      </p>
      <ReloadButton />
    </div>
  );
}
