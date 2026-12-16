import { notFound } from "next/navigation";
import { getPage, getSiteSettings } from "@/sanity/content";
import { isAdmin, requireSignedIn } from "@/lib/auth/session";
import { ContentPage } from "@/components/content-page";

/** Pages admins write in the Studio (text editor or HTML & CSS): terms, FAQ, shipping policy… */
export default async function ContentPageRoute({ params }: PageProps<"/p/[slug]">) {
  const { slug } = await params;
  const [raw, user, s] = await Promise.all([getPage(slug), requireSignedIn(), getSiteSettings()]);
  if (!raw) notFound();
  return <ContentPage raw={raw} admin={isAdmin(user)} supportEmail={s.supportEmail} />;
}
