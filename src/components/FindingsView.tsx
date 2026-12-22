import { useState } from 'react';
import { CheckCircle2, FileText, RefreshCw, ShieldAlert } from 'lucide-react';
import type { Finding, FindingStatus, TrafficSnapshot } from '../types.ts';

interface FindingsViewProps {
  findings: Finding[];
  traffic: TrafficSnapshot[];
  onUpdateFinding: (id: number, patch: Partial<Finding>) => Promise<void>;
  onRetestFinding: (id: number, notes: string) => Promise<void>;
}

const SEVERITY_BADGE: Record<string, string> = {
  critical: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  high: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
  medium: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  low: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
};

const STATUS_OPTIONS: FindingStatus[] = [
  'pending',
  'in_progress',
  'confirmed',
  'fixed',
  'resolved',
  'false_positive',
  'risk_accepted',
];

export function FindingsView({
  findings,
  traffic,
  onUpdateFinding,
  onRetestFinding,
}: FindingsViewProps) {
  const [selectedId, setSelectedId] = useState<number>(findings[0]?.id ?? 0);
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [retestNote, setRetestNote] = useState<string>('');
  const [retesting, setRetesting] = useState<boolean>(false);

  const filtered = findings.filter(
    (f) => severityFilter === 'all' || f.severity === severityFilter
  );
  const selected = filtered.find((f) => f.id === selectedId) ?? filtered[0] ?? null;

  const boundSnapshots = selected
    ? selected.traffic_snapshot_ids
        .map((id) => traffic.find((t) => t.id === id))
        .filter((t): t is TrafficSnapshot => Boolean(t))
    : [];

  async function handleRetest() {
    if (!selected) return;
    setRetesting(true);
    try {
      await onRetestFinding(selected.id, retestNote);
      setRetestNote('');
    } finally {
      setRetesting(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left List */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 lg:col-span-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-rose-400" />
            <h2 className="text-sm font-semibold text-zinc-100">
              Verified Findings ({filtered.length})
            </h2>
          </div>
          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            className="rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-200"
          >
            <option value="all">All Severities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>

        <div className="space-y-2">
          {filtered.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setSelectedId(f.id)}
              className={`w-full rounded-md border p-3 text-left transition ${
                selected?.id === f.id
                  ? 'border-violet-500 bg-violet-950/20'
                  : 'border-zinc-800 bg-zinc-950/60 hover:border-zinc-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                    SEVERITY_BADGE[f.severity] ?? 'bg-zinc-800 text-zinc-300'
                  }`}
                >
                  {f.severity}
                </span>
                <div className="flex items-center gap-1.5 font-mono text-[10px]">
                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-zinc-300">
                    POE L{f.poe_level}
                  </span>
                  <span
                    className={
                      f.verification_status === 'verified'
                        ? 'text-emerald-400'
                        : 'text-amber-400'
                    }
                  >
                    {f.verification_status}
                  </span>
                </div>
              </div>
              <div className="mt-1.5 text-sm font-medium text-zinc-100">{f.name}</div>
              <div className="mt-1 flex items-center justify-between font-mono text-[11px] text-zinc-500">
                <span className="truncate">{f.vulnclass}</span>
                <span className="uppercase">{f.status}</span>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Right Detail + HTTP Receipts */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 lg:col-span-7">
        {!selected ? (
          <div className="py-12 text-center text-sm text-zinc-500">Select a finding to inspect evidence.</div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-800 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded border px-2 py-0.5 font-mono text-xs uppercase ${
                      SEVERITY_BADGE[selected.severity]
                    }`}
                  >
                    {selected.severity}
                  </span>
                  <span className="font-mono text-xs text-zinc-400">
                    FINDING #{selected.id} · {selected.vulnclass}
                  </span>
                </div>
                <h3 className="mt-1.5 text-base font-semibold text-zinc-100">{selected.name}</h3>
              </div>

              <div className="flex items-center gap-2">
                <label className="text-xs text-zinc-400">Disposition</label>
                <select
                  value={selected.status}
                  onChange={(e) =>
                    onUpdateFinding(selected.id, { status: e.target.value as FindingStatus })
                  }
                  className="rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-100"
                >
                  {STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-zinc-800 bg-zinc-950/70 p-3 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Verification (POE Level {selected.poe_level})
                </div>
                <p className="mt-1 text-zinc-300">{selected.verification_note}</p>
                <p className="mt-1.5 text-zinc-500">
                  Confidence rationale: {selected.confidence_rationale}
                </p>
              </div>
              <div className="rounded-md border border-zinc-800 bg-zinc-950/70 p-3 text-xs">
                <div className="font-semibold text-zinc-200">Counterevidence Tested</div>
                <p className="mt-1 text-zinc-400">{selected.counterevidence || 'None recorded.'}</p>
                <p className="mt-1.5 font-mono text-[11px] text-zinc-500">
                  Worker: {selected.worker} · Assets: [{selected.asset_ids.join(', ')}]
                </p>
              </div>
            </div>

            {/* Summary & Report */}
            <div className="rounded-md border border-zinc-800 bg-zinc-950/60 p-3">
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                <FileText className="h-3.5 w-3.5 text-violet-400" />
                Report & Verbatim Evidence Quote
              </div>
              <p className="text-xs text-zinc-300">{selected.summary}</p>
              <pre className="mt-2 whitespace-pre-wrap rounded bg-zinc-900 p-2.5 font-mono text-[11px] text-zinc-300">
                {selected.report || selected.evidence}
              </pre>
            </div>

            {/* Bound HTTP Traffic Receipts */}
            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">
                Bound HTTP Traffic Receipts ({boundSnapshots.length})
              </h4>
              {boundSnapshots.map((snap) => (
                <div
                  key={snap.id}
                  className="mb-3 rounded-md border border-zinc-800 bg-zinc-950 p-3"
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="text-violet-300">
                      {snap.method} {snap.url}
                    </span>
                    <span className="text-zinc-500">
                      {snap.id} · HTTP {snap.status} · sha256:{snap.resp_hash}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 xl:grid-cols-2">
                    <pre className="max-h-48 overflow-auto rounded bg-zinc-900/90 p-2 font-mono text-[11px] text-sky-200">
                      {snap.req_head}
                      {snap.req_body ? `\n\n${snap.req_body}` : ''}
                    </pre>
                    <pre className="max-h-48 overflow-auto rounded bg-zinc-900/90 p-2 font-mono text-[11px] text-emerald-200">
                      {snap.resp_head}
                      {snap.resp_body ? `\n\n${snap.resp_body}` : ''}
                    </pre>
                  </div>
                </div>
              ))}
            </div>

            {/* Retest Loop */}
            <div className="rounded-md border border-zinc-800 bg-zinc-950/60 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-zinc-200">
                  Vulnerability Retest History ({selected.retests.length})
                </h4>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={retestNote}
                    onChange={(e) => setRetestNote(e.target.value)}
                    placeholder="Build / patch note..."
                    className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100 placeholder:text-zinc-500"
                  />
                  <button
                    type="button"
                    disabled={retesting}
                    onClick={handleRetest}
                    className="inline-flex items-center gap-1 rounded bg-violet-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-violet-500 disabled:opacity-50"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Run Retest
                  </button>
                </div>
              </div>
              {selected.retests.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  {selected.retests.map((rt) => (
                    <div
                      key={rt.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded bg-zinc-900/80 px-2.5 py-1.5 text-xs"
                    >
                      <span className="text-zinc-300">{rt.summary}</span>
                      <span
                        className={`font-mono text-[11px] uppercase ${
                          rt.verdict === 'fixed' ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {rt.verdict || rt.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
