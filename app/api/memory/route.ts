// Proxy admin ke /memory, /backup, /restore, dan /delete di bot. Body diteruskan sebagai stream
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
    const size = Number(q.get("pageSize"));
    if (!download && !q.has("key") && size > 0) return await getPage(picked.bot, q, Math.min(size, 1000));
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

// Bot bisa saja mengabaikan pageSize (mis. tetap 25 baris). Kalau begitu,
// beberapa halaman bot diambil lalu digabung jadi satu halaman sebesar `size`.
async function getPage(bot: object, q: URLSearchParams, size: number) {
  const start = (Math.max(1, Number(q.get("page")) || 1) - 1) * size;
  const load = async (page: number) => {
    const params = new URLSearchParams(q);
    params.set("page", String(page));
    const r = await bots.botFetch(bot, `/memory?${params}`, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`Bot membalas ${r.status}.`);
    return r.json();
  };

  const first = await load(1);
  const step: number = first.pageSize;
  if (!step) throw new Error("Balasan bot tidak valid.");
  const from = Math.floor(start / step) + 1;
  const to = Math.min(Math.ceil((start + size) / step), Math.ceil(first.total / step));
  const rows: Record<string, string | null>[] = [];
  // Maksimal 5 permintaan sekaligus supaya bot tidak kewalahan.
  for (let p = from; p <= to; p += 5) {
    const batch = Array.from({ length: Math.min(5, to - p + 1) }, (_, i) => (p + i === 1 ? first : load(p + i)));
    for (const d of await Promise.all(batch)) rows.push(...d.rows);
  }
  const offset = start - (from - 1) * step;
  return Response.json(
    { ...first, rows: rows.slice(offset, offset + size), pageSize: size },
    { headers: { "Cache-Control": "no-store" } },
  );
}

// Vercel menolak body di atas 4,5 MB.
const MAX_SQL = 4 * 1024 * 1024;

// Impor file .sql: body = isi file mentah, diteruskan ke POST /restore di bot.
export async function POST(request: Request) {
  const fail = (error: string, status: number) => Response.json({ error }, { status });
  if (!auth.isAuthed({ headers: { cookie: request.headers.get("cookie") ?? "" } })) {
    return fail("Belum login.", 401);
  }
  const picked = bots.pickBot(new URL(request.url).searchParams.get("botId"));
  if (!picked.bot) return fail(picked.error!, picked.code!);

  const sql = await request.arrayBuffer();
  if (!sql.byteLength) return fail("File kosong.", 400);
  if (sql.byteLength > MAX_SQL) return fail("File terlalu besar (maksimal 4 MB).", 413);

  try {
    const r = await bots.botFetch(picked.bot, `/restore?${new URLSearchParams({ botId: picked.bot.id })}`, {
      method: "POST",
      headers: { "Content-Type": "application/sql" },
      body: sql,
      signal: AbortSignal.timeout(55000),
    });
    if (r.status === 404) return fail("Bot belum mendukung impor (endpoint /restore belum ada).", 502);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return fail(d.error || `Bot membalas ${r.status}.`, 502);
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return fail("Bot tidak bisa dihubungi atau terlalu lama merespons.", 502);
  }
}

const TABLES = ["tsundere_sessions", "tsundere_backups", "command_log"];

// Hapus baris terpilih: body { table, keys: string[] }, diteruskan ke POST /delete di bot.
export async function DELETE(request: Request) {
  const fail = (error: string, status: number) => Response.json({ error }, { status });
  if (!auth.isAuthed({ headers: { cookie: request.headers.get("cookie") ?? "" } })) {
    return fail("Belum login.", 401);
  }
  const picked = bots.pickBot(new URL(request.url).searchParams.get("botId"));
  if (!picked.bot) return fail(picked.error!, picked.code!);

  const body = await request.json().catch(() => null);
  const table = body?.table;
  const keys = body?.keys;
  const valid =
    TABLES.includes(table) &&
    Array.isArray(keys) &&
    keys.length > 0 &&
    keys.length <= 500 &&
    keys.every((k) => typeof k === "string" && k !== "");
  if (!valid) return fail("Parameter tidak valid.", 400);

  try {
    const r = await bots.botFetch(picked.bot, `/delete?${new URLSearchParams({ botId: picked.bot.id })}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ table, keys }),
      signal: AbortSignal.timeout(15000),
    });
    if (r.status === 404) return fail("Bot belum mendukung hapus (endpoint /delete belum ada).", 502);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return fail(d.error || `Bot membalas ${r.status}.`, 502);
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return fail("Bot tidak bisa dihubungi.", 502);
  }
}
