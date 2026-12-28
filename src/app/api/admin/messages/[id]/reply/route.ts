import { NextResponse, type NextRequest } from "next/server";
import { authorize, guard } from "@/lib/admin-data/route-helpers";
import { replyToMessage } from "@/lib/contact-replies";

/** POST { subject, message, resolve } → email an answer to the person who sent this contact message. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize("contactMessages");
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Send { subject, message, resolve }" }, { status: 400 });
  return guard("contact reply", async () => {
    const r = await replyToMessage(auth.user, id, body);
    return r.ok ? NextResponse.json({ message: r.message }) : NextResponse.json({ error: r.error, errors: r.errors }, { status: r.status });
  });
}
