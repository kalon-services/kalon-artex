import { useState } from 'react';
import { Cpu, Network, Plus, RotateCcw, Terminal, Trash2 } from 'lucide-react';
import type { LLMProfile, ServerLogEntry, TrafficSnapshot } from '../types.ts';

interface TrafficViewProps {
  entries: TrafficSnapshot[];
  onReplay: (id: string) => Promise<void>;
}

export function TrafficView({ entries, onReplay }: TrafficViewProps) {
  const [selectedId, setSelectedId] = useState<string>(entries[0]?.id ?? '');
  const [replaying, setReplaying] = useState(false);

  const selected = entries.find((e) => e.id === selectedId) ?? entries[0] ?? null;

  async function handleReplay() {
    if (!selected) return;
    setReplaying(true);
    try {
      await onReplay(selected.id);
    } finally {
      setReplaying(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 lg:col-span-5">
        <div className="mb-3 flex items-center gap-2">
          <Network className="h-4 w-4 text-sky-400" />
          <h2 className="text-sm font-semibold text-zinc-100">
            recording mitm proxy store ({entries.length})
          </h2>
        </div>
        <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
          {entries.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => setSelectedId(entry.id)}
              className={`w-full rounded-md border p-2.5 text-left transition ${
                selected?.id === entry.id
                  ? 'border-violet-500 bg-violet-950/20'
                  : 'border-zinc-800 bg-zinc-950/60 hover:border-zinc-700'
              }`}
            >
              <div className="flex items-center justify-between font-mono text-[11px]">
                <span className="font-semibold text-sky-300">{entry.method}</span>
                <div className="flex items-center gap-2">
                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300">
                    {entry.source}
                  </span>
                  <span
                    className={
                      entry.status < 300
                        ? 'text-emerald-400'
                        : entry.status < 400
                          ? 'text-amber-400'
                          : 'text-rose-400'
                    }
                  >
                    {entry.status}
                  </span>
                </div>
              </div>
              <div className="mt-1 truncate font-mono text-xs text-zinc-200">{entry.url}</div>
              <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-zinc-500">
                <span>{entry.id}</span>
                <span>{new Date(entry.captured_at).toLocaleTimeString('en-GB')}</span>
              </div>
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 lg:col-span-7">
        {!selected ? (
          <div className="py-12 text-center text-sm text-zinc-500">no captured traffic selected.</div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
              <div className="min-w-0">
                <div className="font-mono text-xs text-violet-300">
                  {selected.method} {selected.url}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-zinc-500">
                  {selected.id} · req:{selected.req_hash} · resp:{selected.resp_hash}
                </div>
              </div>
              <button
                type="button"
                disabled={replaying}
                onClick={handleReplay}
                className="inline-flex items-center gap-1.5 rounded bg-violet-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-500 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                replay request
              </button>
            </div>

            <div>
              <div className="mb-1 font-mono text-[11px] text-zinc-400">request</div>
              <pre className="max-h-56 overflow-auto rounded bg-zinc-950 p-3 font-mono text-[11px] text-sky-200">
                {selected.req_head}
                {selected.req_body ? `\n\n${selected.req_body}` : ''}
              </pre>
            </div>

            <div>
              <div className="mb-1 font-mono text-[11px] text-zinc-400">response</div>
              <pre className="max-h-64 overflow-auto rounded bg-zinc-950 p-3 font-mono text-[11px] text-emerald-200">
                {selected.resp_head}
                {selected.resp_body ? `\n\n${selected.resp_body}` : ''}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

interface SystemViewProps {
  profiles: LLMProfile[];
  logs: ServerLogEntry[];
  onCreateProfile: (input: {
    name: string;
    format: LLMProfile['format'];
    base_url: string;
    model: string;
    priority: number;
  }) => Promise<void>;
  onDeleteProfile: (id: number) => Promise<void>;
}

export function SystemView({
  profiles,
  logs,
  onCreateProfile,
  onDeleteProfile,
}: SystemViewProps) {
  const [name, setName] = useState('');
  const [format, setFormat] = useState<LLMProfile['format']>('gemini');
  const [baseUrl, setBaseUrl] = useState('https://generativelanguage.googleapis.com');
  const [model, setModel] = useState('gemini-helium');
  const [priority, setPriority] = useState(110);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !model.trim()) return;
    await onCreateProfile({ name, format, base_url: baseUrl, model, priority });
    setName('');
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
        <div className="mb-3 flex items-center gap-2">
          <Cpu className="h-4 w-4 text-violet-400" />
          <h2 className="text-sm font-semibold text-zinc-100">
            llm profiles & failover pool ({profiles.length})
          </h2>
        </div>

        <form
          onSubmit={handleSubmit}
          className="mb-4 grid grid-cols-1 gap-2 rounded-md border border-zinc-800 bg-zinc-950/70 p-3 sm:grid-cols-12"
        >
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="profile name"
            className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 sm:col-span-3"
          />
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value as LLMProfile['format'])}
            className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 sm:col-span-2"
          >
            <option value="gemini">gemini</option>
            <option value="anthropic">anthropic</option>
            <option value="openai">openai</option>
            <option value="openai-responses">openai-responses</option>
            <option value="ollama">ollama</option>
            <option value="bedrock-gateway">bedrock-gateway</option>
          </select>
          <input
            type="text"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="model id"
            className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 font-mono text-xs text-zinc-100 sm:col-span-3"
          />
          <input
            type="text"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="base url"
            className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 font-mono text-xs text-zinc-100 sm:col-span-2"
          />
          <input
            type="number"
            value={priority}
            onChange={(e) => setPriority(Number(e.target.value))}
            className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 font-mono text-xs text-zinc-100 sm:col-span-1"
            title="failover priority"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1 rounded bg-violet-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-500 sm:col-span-1"
          >
            <Plus className="h-3.5 w-3.5" />
            add
          </button>
        </form>

        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
          {profiles.map((p) => (
            <div
              key={p.id}
              className="rounded-md border border-zinc-800 bg-zinc-950/70 p-3 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-zinc-100">{p.name}</span>
                    {p.is_default && (
                      <span className="rounded bg-violet-500/20 px-1.5 py-0.5 font-mono text-[10px] text-violet-300">
                        default
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-zinc-400">
                    {p.format} · {p.model}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteProfile(p.id)}
                  className="text-zinc-500 hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-2 flex items-center justify-between font-mono text-[10px] text-zinc-500">
                <span>prio {p.priority} · {p.context_window_k}k ctx</span>
                <span className="text-emerald-400">{p.health.status}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Live Backend Logs */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
        <div className="mb-3 flex items-center gap-2">
          <Terminal className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-zinc-100">backend event log</h2>
        </div>
        <div className="max-h-72 overflow-y-auto rounded bg-zinc-950 p-3 font-mono text-[11px] space-y-1.5">
          {logs.map((entry) => (
            <div key={entry.id} className="flex gap-2">
              <span className="shrink-0 text-zinc-600">
                {new Date(entry.created_at).toLocaleTimeString('en-GB')}
              </span>
              <span
                className={`shrink-0 ${
                  entry.level === 'error'
                    ? 'text-rose-400'
                    : entry.level === 'warn'
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                }`}
              >
                [{entry.level}]
              </span>
              <span className="shrink-0 text-violet-400">[{entry.tag}]</span>
              <span className="text-zinc-300">{entry.text}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
