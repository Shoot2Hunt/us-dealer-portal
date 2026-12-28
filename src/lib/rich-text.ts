/** How page text looks, in the portal (components/page-content.tsx) and in the admin's text editor. */
export const RICH_TEXT =
  "space-y-3 leading-relaxed [&_a]:text-accent [&_a]:underline [&_h1]:mt-6 [&_h1]:text-2xl [&_h1]:font-semibold [&_h2]:mt-6 [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:mt-5 [&_h3]:text-lg [&_h3]:font-semibold [&_h4]:mt-4 [&_h4]:font-semibold [&_blockquote]:border-l-4 [&_blockquote]:border-line [&_blockquote]:pl-4 [&_blockquote]:text-muted [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6";

export const isHexColor = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

/**
 * Colored text (the "textColor" annotation). In dark mode, colors too dark to read on the dark page
 * are lightened, keeping their hue. Links and other marks inside take the color too.
 */
export const textColorProps = (color: unknown) =>
  isHexColor(color)
    ? {
        className: "[color:var(--text-color)] dark:[color:oklch(from_var(--text-color)_max(l,0.72)_c_h)] [&_*]:text-inherit!",
        style: { "--text-color": color } as React.CSSProperties,
      }
    : {};
