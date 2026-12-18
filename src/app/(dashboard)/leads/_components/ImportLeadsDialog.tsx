"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  Loader2,
  Upload,
  XCircle,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import api from "@/lib/axios";
import { notify } from "@/lib/notify";
import { downloadFile } from "@/lib/download";
import { apiErrorMessage, cn } from "@/lib/utils";

type RowStatus = "ok" | "error" | "duplicate";
interface PreviewRow {
  row: number;
  values: Record<string, string>;
  status: RowStatus;
  errors: string[];
  duplicateOf?: string;
  assignedToName?: string;
}
interface Preview {
  summary: { total: number; ok: number; errors: number; duplicates: number };
  rows: PreviewRow[];
}

const STATUS: Record<RowStatus, { label: string; icon: typeof CheckCircle2; tone: string }> = {
  ok: { label: "Ready", icon: CheckCircle2, tone: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" },
  error: { label: "Error", icon: XCircle, tone: "bg-rose-500/10 text-rose-700 dark:text-rose-300" },
  duplicate: { label: "Already exists", icon: Copy, tone: "bg-amber-500/10 text-amber-800 dark:text-amber-300" },
};

const form = (file: File) => {
  const f = new FormData();
  f.append("file", file);
  return f;
};

/**
 * Import old leads from Excel (Admin / MSP TL):
 * 1. download the template  2. upload → every row checked (nothing saved)  3. import the good rows.
 * Good rows land in the assignee's Assigned Leads → To Call. Problem rows can be downloaded
 * with the reason, fixed and uploaded again.
 */
export function ImportLeadsDialog({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [checking, setChecking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<RowStatus | "all">("all");

  const reset = () => {
    setFile(null);
    setPreview(null);
    setError(null);
    setFilter("all");
  };

  const check = async (f: File) => {
    setFile(f);
    setPreview(null);
    setError(null);
    setChecking(true);
    try {
      const { data } = await api.post("/leads/import/preview", form(f), {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setPreview(data.data);
      setFilter(data.data.summary.ok === data.data.summary.total ? "all" : data.data.summary.errors ? "error" : "all");
    } catch (err) {
      setError(apiErrorMessage(err, "Couldn't read the file"));
    } finally {
      setChecking(false);
    }
  };

  const doImport = async () => {
    if (!file || !preview) return;
    setImporting(true);
    setError(null);
    try {
      const { data } = await api.post("/leads/import", form(file), { headers: { "Content-Type": "multipart/form-data" } });
      const { imported, skipped } = data.data as { imported: number; skipped: number };
      notify.action(
        `${imported} lead${imported === 1 ? "" : "s"} imported`,
        `They're in the assigned people's To Call list${skipped ? ` · ${skipped} row${skipped === 1 ? "" : "s"} skipped` : ""}.`,
        { label: "View leads", onClick: () => router.push("/leads?stage=call") }
      );
      onImported();
      reset();
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err, "Couldn't import the leads"));
    } finally {
      setImporting(false);
    }
  };

  const downloadProblems = async () => {
    if (!file) return;
    await notify
      .promise(
        async () => {
          const { data } = await api.post("/leads/import/errors", form(file), {
            headers: { "Content-Type": "multipart/form-data" },
            responseType: "blob",
          });
          const href = URL.createObjectURL(data as Blob);
          const a = document.createElement("a");
          a.href = href;
          a.download = "lead-import-problems.xlsx";
          a.click();
          URL.revokeObjectURL(href);
        },
        { loading: "Preparing the problem rows…", success: "Downloaded lead-import-problems.xlsx", error: "Couldn't download" }
      )
      .catch(() => undefined);
  };

  const rows = preview?.rows.filter((r) => filter === "all" || r.status === filter) ?? [];
  const s = preview?.summary;

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v && !importing) {
          reset();
          onClose();
        }
      }}
    >
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 p-0 sm:max-w-4xl">
        <DialogHeader className="border-b border-border px-6 pt-5 pb-4">
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="size-5 text-emerald-600" />
            Import leads from Excel
          </DialogTitle>
          <DialogDescription>
            For your existing customers. Each good row becomes a lead assigned to the person in &quot;Assigned to&quot;
            — it lands in their <b>Assigned Leads → To Call</b> list. Nothing is saved until you press Import.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* steps 1 + 2 */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-border p-4">
              <p className="text-sm font-semibold">1. Get the template</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Blue columns are required: company, contact, phone, email, billing address, assigned to. GSTIN is optional for now. A grey
                sample row shows how to fill it (it&apos;s never imported). Category and Products accept only the values on
                the &quot;Allowed values&quot; sheet — capitals don&apos;t matter.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => downloadFile("/leads/import/template", "lead-import-template.xlsx")}
              >
                <Download className="size-4" />
                Download template
              </Button>
            </div>
            <div className="rounded-xl border border-dashed border-border p-4">
              <p className="text-sm font-semibold">2. Upload the filled file</p>
              <p className="mt-1 text-xs text-muted-foreground">
                .xlsx, up to 1,000 leads. Every row is checked first — you see what will be imported.
              </p>
              <input
                ref={input}
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void check(f);
                }}
              />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" disabled={checking || importing} onClick={() => input.current?.click()}>
                  {checking ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
                  {file ? "Choose another file" : "Choose Excel file"}
                </Button>
                {file && <span className="truncate text-xs text-muted-foreground">{file.name}</span>}
              </div>
            </div>
          </div>

          {error && (
            <p className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              {error}
            </p>
          )}

          {/* step 3: preview */}
          {preview && s && (
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">3. Check and import</p>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {(
                    [
                      ["all", `All ${s.total}`, "bg-muted text-foreground"],
                      ["ok", `Ready ${s.ok}`, STATUS.ok.tone],
                      ["error", `Errors ${s.errors}`, STATUS.error.tone],
                      ["duplicate", `Already exist ${s.duplicates}`, STATUS.duplicate.tone],
                    ] as [RowStatus | "all", string, string][]
                  ).map(([v, label, tone]) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setFilter(v)}
                      className={cn(
                        "rounded-full px-2.5 py-1 font-medium transition",
                        tone,
                        filter === v ? "ring-2 ring-[#3B82F6]/50" : "opacity-80 hover:opacity-100"
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full min-w-[720px] text-sm">
                  <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <tr className="divide-x divide-border">
                      <th className="w-14 px-3 py-2 font-medium">Row</th>
                      <th className="px-3 py-2 font-medium">Company</th>
                      <th className="px-3 py-2 font-medium">Assigned to</th>
                      <th className="w-32 px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">What to fix</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {rows.map((r) => {
                      const st = STATUS[r.status];
                      const Icon = st.icon;
                      return (
                        <tr key={r.row} className="divide-x divide-border align-top">
                          <td className="px-3 py-2 tabular-nums text-muted-foreground">{r.row}</td>
                          <td className="px-3 py-2">
                            <p className="font-medium">{r.values.companyName || "—"}</p>
                            <p className="text-xs text-muted-foreground">
                              {[r.values.contactPerson, r.values.phone].filter(Boolean).join(" · ")}
                            </p>
                          </td>
                          <td className="px-3 py-2 text-sm">{r.assignedToName ?? r.values.assignedTo ?? "—"}</td>
                          <td className="px-3 py-2">
                            <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium", st.tone)}>
                              <Icon className="size-3.5" />
                              {st.label}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-xs">
                            {r.status === "ok" ? (
                              <span className="text-muted-foreground">—</span>
                            ) : r.status === "duplicate" ? (
                              <span>Matches {r.duplicateOf} (same GSTIN, phone or email) — skipped</span>
                            ) : (
                              <ul className="list-disc space-y-0.5 pl-4 text-rose-700 dark:text-rose-300">
                                {r.errors.map((e, i) => (
                                  <li key={i}>{e}</li>
                                ))}
                              </ul>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {rows.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-3 py-6 text-center text-sm text-muted-foreground">
                          No rows here.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>

        <DialogFooter className="m-0 flex flex-wrap items-center gap-2 border-t border-border bg-muted/30 px-6 py-3 sm:justify-between">
          <div>
            {preview && s && s.errors + s.duplicates > 0 && (
              <Button type="button" variant="ghost" size="sm" onClick={downloadProblems}>
                <Download className="size-4" />
                Download {s.errors + s.duplicates} problem row{s.errors + s.duplicates === 1 ? "" : "s"} (.xlsx)
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={importing}
              onClick={() => {
                reset();
                onClose();
              }}
            >
              Cancel
            </Button>
            <Button type="button" disabled={!preview || !s?.ok || importing || checking} onClick={doImport}>
              {importing ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
              {s?.ok ? `Import ${s.ok} lead${s.ok === 1 ? "" : "s"}` : "Import"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
