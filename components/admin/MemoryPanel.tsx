"use client";

import { useEffect, useState } from "react";
import { useLanguage } from "@/components/LanguageProvider";

const TABLES = ["tsundere_sessions", "tsundere_backups", "command_log"];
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
  const [data, setData] = useState<Data | null>(null);
  const [row, setRow] = useState<Row | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [version, setVersion] = useState(0); // naik setelah impor supaya tabel dimuat ulang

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
    get({ table, page: String(page) })
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e.message || a.errLoad));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [botId, table, page, version]);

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
            <button key={n} type="button" aria-pressed={n === table} className={btn + (n === table ? " border-ag-pink text-ag-pink" : "")} onClick={() => { setTable(n); setPage(1); }}>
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
            <div className="mt-6 overflow-x-auto rounded-[6px] border border-ag-line">
              <table className="w-full whitespace-nowrap text-left text-xs">
                <thead className="text-ag-muted">
                  <tr>
                    <th className="p-3" />
                    {data.columns.map((c) => <th key={c} className="p-3">{c}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <tr key={r[data.pk]} className="border-t border-ag-line">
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

        {row && (
          <div className="mt-6 rounded-[6px] border border-ag-line p-4">
            <button type="button" className={btn} onClick={() => setRow(null)}>{a.close}</button>
            {Object.entries(row).map(([k, v]) => (
              <div key={k} className="mt-4">
                <p className="text-[11px] font-semibold text-ag-muted">{k}</p>
                <pre className="mt-1 max-h-80 overflow-auto whitespace-pre-wrap break-words text-xs">{v ?? "NULL"}</pre>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
