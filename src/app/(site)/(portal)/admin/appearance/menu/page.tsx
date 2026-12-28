import { requireCapability } from "@/lib/auth/session";
import { footerSettings, headerSettings } from "@/lib/admin-data/content-defs";
import { linkablePages } from "@/lib/admin-data/content-records";
import { getSettingsForStudio } from "@/lib/admin-data/server";
import { PageHead } from "../../_ui/page-head";
import { RecordForm } from "../../_ui/record-form";

export const metadata = { title: "Menu · Admin" };

const TABS = [
  { label: "Header", href: "/admin/appearance/menu" },
  { label: "Footer", href: "/admin/appearance/menu?tab=footer" },
];

/** The header and the footer: a tab each, saved separately. */
export default async function MenuPage({ searchParams }: PageProps<"/admin/appearance/menu">) {
  const [, sp] = await Promise.all([requireCapability("content.edit"), searchParams]);
  const footer = sp.tab === "footer";
  return (
    <div className="space-y-5">
      <PageHead title="Menu">{footer ? "The links and text at the bottom of every page." : "The menu at the top of every page, and the bars above and below it."}</PageHead>
      <nav aria-label="Header or footer" className="flex max-w-4xl border-b border-line">
        {TABS.map((t, i) => {
          const active = (i === 1) === footer;
          return (
            // Not a <Link>: a full page load lets the browser warn about unsaved changes.
            <a key={t.href} href={t.href} aria-current={active ? "page" : undefined} className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${active ? "border-accent text-accent" : "border-transparent text-muted hover:text-current"}`}>{t.label}</a>
          );
        })}
      </nav>
      {footer ? (
        <RecordForm key="footer" collection="footerSettings" initial={await getSettingsForStudio(footerSettings)} />
      ) : (
        <HeaderForm key="header" />
      )}
    </div>
  );
}

async function HeaderForm() {
  const [initial, pages] = await Promise.all([getSettingsForStudio(headerSettings), linkablePages()]);
  return <RecordForm collection="headerSettings" initial={initial} pages={pages} />;
}
