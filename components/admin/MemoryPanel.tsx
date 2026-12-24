"use client";

import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { useLanguage } from "@/components/LanguageProvider";

const TABLES = ["tsundere_sessions", "tsundere_backups", "command_log"];
const PAGE_SIZES = [25, 50, 100, 500, 1000];
type Row = Record<string, string | null>;
type Data = { columns: string[]; rows: Row[]; total: number; pageSize: number; pk: string };
const btn = "rounded-full border border-ag-line px-4 py-1.5 text-xs hover:border-ag-pink hover:text-ag-pink disabled:opacity-40";

export function MemoryPanel({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { t } = useLanguage();
  const a = t.admin;
  const [bots, setBots] = useState<{ id: string; label: string }[]>([]);
  const [botId, setBotId] = useState("");
  const [table, setTable] = useState(TABLES[0]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
  const [data, setData] = useState<Data | null>(null);
  const [row, setRow] = useState<Row | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [version, setVersion] = useState(0); // naik setelah impor supaya tabel dimuat ulang

  const [selected, setSelected] = useState<string[]>([]);

  // Sidebar detail: Esc menutup, halaman di belakang tidak ikut scroll.
  useEffect(() => {
    if (!row) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setRow(null);
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [row]);

  useEffect(() => {
    fetch("/api/stats", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        const list = d.bots ?? [];
        setBots(list);
        setBotId(list[0]?.id ?? "");
      })
      .catch(() => {});
  }, []);

  const query = (extra: Record<string, string>) => "/api/memory?" + new URLSearchParams({ botId, ...extra });

  async function get(extra: Record<string, string>) {
    setError("");
    const r = await fetch(query(extra), { cache: "no-store" });
    if (r.status === 401) onUnauthorized();
    const d = await r.json();
    if (!r.ok) throw new Error(d.error);
    return d;
  }

  useEffect(() => {
    let live = true;
    setData(null);
    setRow(null);
    setSelected([]);
    get({ table, page: String(page), pageSize: String(pageSize) })
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e.message || a.errLoad));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [botId, table, page, pageSize, version]);

  async function importSql(file: File) {
    setNotice(null);
    if (!/\.sql$/i.test(file.name)) return setNotice({ ok: false, text: a.memImportType });
    if (file.size > 4 * 1024 * 1024) return setNotice({ ok: false, text: a.memImportSize });
    const label = bots.find((b) => b.id === botId)?.label ?? botId;
    if (!window.confirm(`${a.memImportConfirm}\n\n${file.name} → ${label}`)) return;
    setBusy(true);
    try {
      const r = await fetch(query({}), { method: "POST", headers: { "Content-Type": "application/sql" }, body: file });
      if (r.status === 401) onUnauthorized();
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setNotice({ ok: true, text: a.memImportDone });
      setPage(1);
      setVersion((v) => v + 1);
    } catch (e) {
      setNotice({ ok: false, text: (e instanceof Error && e.message) || a.memImportFail });
    } finally {
      setBusy(false);
    }
  }

  const keys = data ? data.rows.map((r) => r[data.pk]).filter((k): k is string => !!k) : [];
  const allSelected = keys.length > 0 && keys.every((k) => selected.includes(k));

  async function deleteSelected() {
    setNotice(null);
    const label = bots.find((b) => b.id === botId)?.label ?? botId;
    if (!window.confirm(`${a.memDeleteConfirm}\n\n${selected.length} × ${table} → ${label}`)) return;
    setBusy(true);
    try {
      // API menerima maksimal 500 baris per permintaan, jadi dikirim bertahap.
      for (let i = 0; i < selected.length; i += 500) {
        const r = await fetch(query({}), {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ table, keys: selected.slice(i, i + 500) }),
        });
        if (r.status === 401) onUnauthorized();
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
      }
      setNotice({ ok: true, text: a.memDeleteDone });
      // Kalau seluruh baris di halaman terakhir terhapus, mundur satu halaman.
      if (allSelected && page > 1 && page >= pages) setPage(page - 1);
      else setVersion((v) => v + 1);
    } catch (e) {
      setNotice({ ok: false, text: (e instanceof Error && e.message) || a.memDeleteFail });
      setVersion((v) => v + 1); // sebagian batch mungkin sudah terhapus
    } finally {
      setBusy(false);
    }
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <section className="pb-20 pt-28 lg:pt-32">
      <div className="shell">
        <h1 className="display-h text-[clamp(2rem,5.4vw,3.75rem)]">{a.navMemory}</h1>
        <div className="mt-8 flex flex-wrap items-center gap-2">
          {bots.length > 1 && (
            <select aria-label="Bot" className={btn + " bg-ag-ink"} value={botId} onChange={(e) => { setBotId(e.target.value); setPage(1); setNotice(null); }} disabled={busy}>
              {bots.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
            </select>
          )}
          {TABLES.map((n) => (
            <button key={n} type="button" aria-pressed={n === table} className={btn + (n === table ? " border-ag-pink text-ag-pink" : "")} disabled={busy} onClick={() => { setTable(n); setPage(1); setNotice(null); }}>
              {n}
            </button>
          ))}
          <label className={btn + " ml-auto cursor-pointer focus-within:border-ag-pink" + (busy || !botId ? " pointer-events-none opacity-40" : "")}>
            {busy ? a.memImporting : a.memImport}
            <input
              type="file"
              accept=".sql"
              className="sr-only"
              disabled={busy || !botId}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = ""; // file yang sama bisa dipilih lagi
                if (file) importSql(file);
              }}
            />
          </label>
          <a className={btn} href={query({ download: "1" })} download="backup.sql">{a.memDownload}</a>
        </div>

        {notice && (
          <p role={notice.ok ? "status" : "alert"} className={"mt-4 text-sm " + (notice.ok ? "text-ag-muted" : "text-ag-pink")}>{notice.text}</p>
        )}

        {error ? (
          <p role="alert" className="mt-8 text-sm text-ag-pink">{error}</p>
        ) : !data ? (
          <p role="status" className="mt-8 text-sm text-ag-muted">{a.loading}</p>
        ) : (
          <>
            <div className="mt-6 flex flex-wrap items-center gap-3 text-xs text-ag-muted">
            {selected.length > 0 && (
              <button type="button" className={btn + " border-ag-pink text-ag-pink"} disabled={busy} onClick={deleteSelected}>
                {busy ? a.loading : `${a.memDelete} (${selected.length})`}
              </button>
            )}
              <label className="ml-auto flex items-center gap-2">
                {a.memPerPage}
                <select className={btn + " bg-ag-ink text-ag-muted"} value={pageSize} disabled={busy} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}>
                  {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            </div>
            <div className="mt-6 overflow-x-auto rounded-[6px] border border-ag-line">
              <table className="w-full whitespace-nowrap text-left text-xs">
                <thead className="text-ag-muted">
                  <tr>
                    <th className="w-10 p-3">
                      <input type="checkbox" aria-label={a.memSelectAll} className="accent-ag-pink" checked={allSelected} disabled={busy || !keys.length} onChange={() => setSelected(allSelected ? [] : keys)} />
                    </th>
                    <th className="p-3" />
                    {data.columns.map((c) => <th key={c} className="p-3">{c}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <tr key={r[data.pk]} className="border-t border-ag-line">
                      <td className="p-3">
                        <input
                          type="checkbox"
                          aria-label={`${a.memSelect} ${r[data.pk]}`}
                          className="accent-ag-pink"
                          disabled={busy || !r[data.pk]}
                          checked={selected.includes(r[data.pk] ?? "")}
                          onChange={(e) => {
                            const k = r[data.pk] ?? "";
                            setSelected((s) => (e.target.checked ? [...s, k] : s.filter((x) => x !== k)));
                          }}
                        />
                      </td>
                      <td className="p-3">
                        <button type="button" className={btn} onClick={() => get({ table, key: r[data.pk] ?? "" }).then((d) => setRow(d.row)).catch((e) => setError(e.message))}>
                          {a.detail}
                        </button>
                      </td>
                      {data.columns.map((c) => <td key={c} className="max-w-[260px] truncate p-3">{r[c] ?? "NULL"}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex items-center gap-3 text-xs text-ag-muted">
              <button type="button" className={btn} disabled={page <= 1} onClick={() => setPage(page - 1)}>←</button>
              {page} / {pages} ({data.total})
              <button type="button" className={btn} disabled={page >= pages} onClick={() => setPage(page + 1)}>→</button>
            </div>
          </>
        )}
      </div>

      {/* Detail baris: sidebar di kanan */}
      <AnimatePresence>
        {row && (
          <div className="fixed inset-0 z-[60]">
            <motion.button type="button" aria-label={a.close} tabIndex={-1} onClick={() => setRow(null)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="absolute inset-0 cursor-default bg-black/60 backdrop-blur-sm" />
            <motion.aside role="dialog" aria-modal="true" aria-label={a.detail} initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }} transition={{ duration: 0.25, ease: "easeOut" }} className="absolute inset-y-0 right-0 flex w-full max-w-xl flex-col border-l border-ag-line bg-ag-ink">
              <div className="flex items-center gap-3 border-b border-ag-line px-5 py-3">
                <h2 className="text-[12px] font-extrabold uppercase tracking-[0.12em]">{a.detail} · {table}</h2>
                <button type="button" autoFocus aria-label={a.close} onClick={() => setRow(null)} className="-mr-2 ml-auto flex size-10 items-center justify-center">
                  <X className="size-5" aria-hidden />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto px-5 pb-10">
                {Object.entries(row).map(([k, v]) => (
                  <div key={k} className="mt-5">
                    <p className="text-[11px] font-semibold text-ag-muted">{k}</p>
                    <pre className="mt-1 whitespace-pre-wrap break-words text-xs">{v ?? "NULL"}</pre>
                  </div>
                ))}
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </section>
  );
}
