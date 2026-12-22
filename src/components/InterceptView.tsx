import { useState } from 'react';
import { Check, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import type { InterceptRequest, InterceptRule } from '../types.ts';

interface InterceptViewProps {
  pending: InterceptRequest[];
  history: InterceptRequest[];
  rules: InterceptRule[];
  onDecide: (id: number, decision: 'allowed' | 'denied') => Promise<void>;
  onCreateRule: (input: {
    name: string;
    match_type: 'string' | 'regex' | 'argv';
    pattern: string;
    action: 'allow' | 'deny' | 'ask';
    message: string;
  }) => Promise<void>;
  onToggleRule: (id: number, enabled: boolean) => Promise<void>;
  onDeleteRule: (id: number) => Promise<void>;
}

export function InterceptView({
  pending,
  history,
  rules,
  onDecide,
  onCreateRule,
  onToggleRule,
  onDeleteRule,
}: InterceptViewProps) {
  const [name, setName] = useState('');
  const [matchType, setMatchType] = useState<'argv' | 'regex' | 'string'>('argv');
  const [pattern, setPattern] = useState('["nuclei"]');
  const [action, setAction] = useState<'allow' | 'deny' | 'ask'>('ask');
  const [message, setMessage] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !pattern.trim()) return;
    await onCreateRule({ name, match_type: matchType, pattern, action, message });
    setName('');
    setMessage('');
  }

  return (
    <div className="space-y-4">
      {/* Pending Queue */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-zinc-100">
              Pending Interception Approvals ({pending.length})
            </h2>
          </div>
          <span className="font-mono text-xs text-zinc-500">PreToolUse & Target Gate</span>
        </div>

        {pending.length === 0 ? (
          <div className="rounded border border-zinc-800 bg-zinc-950/60 py-6 text-center text-xs text-zinc-500">
            No pending approvals. Workers are clear to continue within approved scope.
          </div>
        ) : (
          <div className="space-y-2.5">
            {pending.map((req) => (
              <div
                key={req.id}
                className="rounded-md border border-amber-500/40 bg-amber-950/15 p-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                      <span className="text-amber-300">INTERCEPT #{req.id}</span>
                      <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-zinc-200">
                        {req.agent_name}
                      </span>
                      <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-violet-300">
                        {req.tool_name}
                      </span>
                      {req.target_key && (
                        <span className="text-sky-300">target: {req.target_key}</span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-200">{req.reason}</p>
                    <pre className="mt-1.5 max-w-2xl overflow-x-auto rounded bg-zinc-950 p-2 font-mono text-[11px] text-zinc-300">
                      {JSON.stringify(req.tool_input, null, 2)}
                    </pre>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onDecide(req.id, 'allowed')}
                      className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => onDecide(req.id, 'denied')}
                      className="inline-flex items-center gap-1 rounded bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-500"
                    >
                      <X className="h-3.5 w-3.5" />
                      Deny
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Rules & Audit History */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 lg:col-span-7">
          <h3 className="mb-3 text-sm font-semibold text-zinc-100">
            Interception Rules (argv prefix / regex / string)
          </h3>

          <form onSubmit={handleSubmit} className="mb-4 grid grid-cols-1 gap-2 rounded-md border border-zinc-800 bg-zinc-950/70 p-3 sm:grid-cols-12">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Rule name"
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 sm:col-span-4"
            />
            <select
              value={matchType}
              onChange={(e) => setMatchType(e.target.value as 'argv' | 'regex' | 'string')}
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 sm:col-span-2"
            >
              <option value="argv">argv</option>
              <option value="regex">regex</option>
              <option value="string">string</option>
            </select>
            <input
              type="text"
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
              placeholder='["git","push"]'
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 font-mono text-xs text-zinc-100 sm:col-span-4"
            />
            <select
              value={action}
              onChange={(e) => setAction(e.target.value as 'allow' | 'deny' | 'ask')}
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 sm:col-span-2"
            >
              <option value="ask">ask</option>
              <option value="allow">allow</option>
              <option value="deny">deny</option>
            </select>
            <input
              type="text"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Policy rationale message (optional)"
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 sm:col-span-9"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 rounded bg-violet-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-500 sm:col-span-3"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Rule
            </button>
          </form>

          <div className="space-y-2">
            {rules.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-3 rounded-md border border-zinc-800 bg-zinc-950/60 p-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                        r.action === 'allow'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : r.action === 'deny'
                            ? 'bg-rose-500/15 text-rose-300'
                            : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {r.action}
                    </span>
                    <span className="font-mono text-[10px] text-zinc-400">{r.match_type}</span>
                    <span className="font-medium text-zinc-100">{r.name}</span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-violet-300">{r.pattern}</div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onToggleRule(r.id, !r.enabled)}
                    className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                      r.enabled
                        ? 'border-emerald-500/40 text-emerald-300'
                        : 'border-zinc-700 text-zinc-500'
                    }`}
                  >
                    {r.enabled ? 'ENABLED' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteRule(r.id)}
                    className="text-zinc-500 hover:text-rose-400"
                    title="Delete rule"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 lg:col-span-5">
          <h3 className="mb-3 text-sm font-semibold text-zinc-100">Decision Audit History</h3>
          <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
            {history.map((item) => (
              <div
                key={item.id}
                className="rounded-md border border-zinc-800 bg-zinc-950/60 p-2.5 text-xs"
              >
                <div className="flex items-center justify-between font-mono text-[10px]">
                  <span className="text-zinc-400">
                    #{item.id} · {item.tool_name} ({item.agent_name})
                  </span>
                  <span
                    className={
                      item.status === 'allowed'
                        ? 'text-emerald-400'
                        : item.status === 'denied'
                          ? 'text-rose-400'
                          : 'text-amber-400'
                    }
                  >
                    {item.status.toUpperCase()}
                    {item.decided_by ? ` (${item.decided_by})` : ''}
                  </span>
                </div>
                <p className="mt-1 text-zinc-300">{item.reason}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
