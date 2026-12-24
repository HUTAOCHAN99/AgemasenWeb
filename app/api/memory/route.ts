// Proxy admin ke /memory dan /backup di bot. Body diteruskan sebagai stream
// supaya backup besar tidak ditampung dulu di server web.
import auth from "../../../lib/auth.js";
import bots from "../../../lib/bots.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!auth.isAuthed({ headers: { cookie: request.headers.get("cookie") ?? "" } })) {
    return Response.json({ error: "Belum login." }, { status: 401 });
  }
  const q = new URL(request.url).searchParams;
  const picked = bots.pickBot(q.get("botId"));
  if (!picked.bot) return Response.json({ error: picked.error }, { status: picked.code });
  q.set("botId", picked.bot.id);
  const download = q.has("download");
  try {
    const r = await bots.botFetch(picked.bot, `${download ? "/backup" : "/memory"}?${q}`, {
      signal: AbortSignal.timeout(download ? 55000 : 10000),
    });
    if (!r.ok) return Response.json({ error: `Bot membalas ${r.status}.` }, { status: 502 });
    const headers = new Headers({ "Cache-Control": "no-store" });
    for (const h of ["content-type", "content-disposition"]) {
      const v = r.headers.get(h);
      if (v) headers.set(h, v);
    }
    return new Response(r.body, { headers });
  } catch {
    return Response.json({ error: "Bot tidak bisa dihubungi." }, { status: 502 });
  }
}
