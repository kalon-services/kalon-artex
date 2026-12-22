import { useMemo, useState } from 'react';
import {
  Activity,
  GitBranch,
  Pause,
  Play,
  RefreshCw,
  Shield,
  ShieldAlert,
  Sparkles,
  Zap,
} from 'lucide-react';
import type {
  Asset,
  ExplorationEdge,
  ExplorationNode,
  Task,
  TaskActivity,
} from '../types.ts';

interface DualGraphViewProps {
  task: Task;
  nodes: ExplorationNode[];
  edges: ExplorationEdge[];
  assets: Asset[];
  activities: TaskActivity[];
  busy: boolean;
  onSimulateStep: () => void;
  onToggleTaskField: (patch: Partial<Task>) => void;
}

const NODE_COLORS: Record<string, { border: string; bg: string; badge: string }> = {
  begin: { border: 'border-zinc-700', bg: 'bg-zinc-900', badge: 'text-zinc-400' },
  goal: { border: 'border-violet-500/70', bg: 'bg-violet-950/30', badge: 'text-violet-300' },
  intent: { border: 'border-sky-500/60', bg: 'bg-sky-950/25', badge: 'text-sky-300' },
  fact: { border: 'border-emerald-500/50', bg: 'bg-emerald-950/20', badge: 'text-emerald-300' },
  finding: { border: 'border-rose-500/70', bg: 'bg-rose-950/30', badge: 'text-rose-300' },
  hint: { border: 'border-amber-500/60', bg: 'bg-amber-950/20', badge: 'text-amber-300' },
  digest: { border: 'border-zinc-600', bg: 'bg-zinc-900', badge: 'text-zinc-300' },
};

export function DualGraphView({
  task,
  nodes,
  edges,
  assets,
  activities,
  busy,
  onSimulateStep,
  onToggleTaskField,
}: DualGraphViewProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<number | null>(
    nodes[nodes.length - 1]?.id ?? null
  );

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? nodes[0] ?? null,
    [nodes, selectedNodeId]
  );

  const testedCount = assets.filter((a) => a.tested).length;
  const coveragePct = assets.length > 0 ? Math.round((testedCount / assets.length) * 100) : 0;
  const budgetPct =
    task.budget_tokens > 0
      ? Math.min(100, Math.round((task.used_tokens / task.budget_tokens) * 100))
      : 0;

  const highlightedAssetIds = new Set(selectedNode?.asset_ids ?? []);

  return (
    <div className="space-y-4">
      {/* Task Control Bar */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-zinc-500">TASK #{task.id}</span>
              <span
                className={`rounded px-2 py-0.5 font-mono text-[11px] uppercase ${
                  task.status === 'running'
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : task.status === 'paused'
                      ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                      : 'bg-zinc-800 text-zinc-300 border border-zinc-700'
                }`}
              >
                {task.status}
              </span>
              <span className="font-mono text-xs text-zinc-400">
                Round {task.round_no} · Noise: {task.noise_profile}
              </span>
            </div>
            <h2 className="mt-1 text-lg font-semibold text-zinc-100">{task.name}</h2>
            <p className="mt-1 text-sm text-zinc-400">{task.goal}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onSimulateStep}
              className="inline-flex items-center gap-1.5 rounded-md bg-violet-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-500 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Run Planner Round
            </button>
            <button
              type="button"
              onClick={() => onToggleTaskField({ paused: !task.paused })}
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
            >
              {task.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              {task.paused ? 'Resume' : 'Pause'}
            </button>
          </div>
        </div>

        {/* Guardrails & Budgets Strip */}
        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-zinc-800 pt-3 sm:grid-cols-2 lg:grid-cols-4">
          <button
            type="button"
            onClick={() => onToggleTaskField({ target_gate: !task.target_gate })}
            className={`flex items-center justify-between rounded-md border px-3 py-2 text-left text-xs transition ${
              task.target_gate
                ? 'border-emerald-500/40 bg-emerald-950/20 text-emerald-200'
                : 'border-zinc-800 bg-zinc-950/60 text-zinc-400'
            }`}
          >
            <span className="flex items-center gap-2 font-medium">
              <Shield className="h-3.5 w-3.5" />
              Target Gate
            </span>
            <span className="font-mono uppercase">{task.target_gate ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleTaskField({ turbo: !task.turbo })}
            className={`flex items-center justify-between rounded-md border px-3 py-2 text-left text-xs transition ${
              task.turbo
                ? 'border-amber-500/50 bg-amber-950/25 text-amber-200'
                : 'border-zinc-800 bg-zinc-950/60 text-zinc-400'
            }`}
          >
            <span className="flex items-center gap-2 font-medium">
              <Zap className="h-3.5 w-3.5" />
              Turbo Mode
            </span>
            <span className="font-mono uppercase">{task.turbo ? 'AUTO' : 'HUMAN'}</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleTaskField({ llm_rotate: !task.llm_rotate })}
            className={`flex items-center justify-between rounded-md border px-3 py-2 text-left text-xs transition ${
              task.llm_rotate
                ? 'border-violet-500/40 bg-violet-950/25 text-violet-200'
                : 'border-zinc-800 bg-zinc-950/60 text-zinc-400'
            }`}
          >
            <span className="flex items-center gap-2 font-medium">
              <RefreshCw className="h-3.5 w-3.5" />
              Multi-LLM Rotation
            </span>
            <span className="font-mono uppercase">
              {task.llm_rotate ? `ON (#${task.active_llm_profile_id})` : 'FAILOVER'}
            </span>
          </button>

          <div className="rounded-md border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-xs">
            <div className="flex items-center justify-between text-zinc-400">
              <span>Token Budget</span>
              <span className="font-mono text-zinc-200">
                {(task.used_tokens / 1000).toFixed(1)}k / {(task.budget_tokens / 1000).toFixed(0)}k ({budgetPct}%)
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded bg-zinc-800">
              <div className="h-full bg-violet-500" style={{ width: `${budgetPct}%` }} />
            </div>
          </div>
        </div>
      </div>

      {/* Dual-Graph Split View: Exploration Graph <-> Asset Coverage Graph */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Exploration Graph */}
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 lg:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-violet-400" />
              <h3 className="text-sm font-semibold text-zinc-100">
                Exploration Graph ({nodes.length} nodes · {edges.length} edges)
              </h3>
            </div>
            <span className="font-mono text-[11px] text-zinc-500">
              spawns · yields · derived_from · proves
            </span>
          </div>

          <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
            {nodes.map((node) => {
              const style = NODE_COLORS[node.kind] ?? NODE_COLORS.digest;
              const isSelected = selectedNode?.id === node.id;
              const incoming = edges.filter((e) => e.dst_id === node.id);
              return (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => setSelectedNodeId(node.id)}
                  className={`w-full rounded-md border p-3 text-left transition ${style.border} ${style.bg} ${
                    isSelected ? 'ring-1 ring-violet-400' : 'hover:border-zinc-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`font-mono text-[11px] font-semibold uppercase ${style.badge}`}>
                        {node.kind}
                      </span>
                      <span className="font-mono text-[11px] text-zinc-500">#{node.id}</span>
                      {incoming.length > 0 && (
                        <span className="font-mono text-[10px] text-zinc-500">
                          ← {incoming.map((e) => `${e.rel} #${e.src_id}`).join(', ')}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[11px] text-zinc-400">
                      <span>{node.owner}</span>
                      <span className="rounded bg-zinc-950/70 px-1.5 py-0.5 text-[10px] uppercase">
                        {node.state}
                      </span>
                    </div>
                  </div>
                  <div className="mt-1 text-sm font-medium text-zinc-100">{node.title}</div>
                  <div className="mt-0.5 text-xs text-zinc-400">{node.summary}</div>
                  {node.asset_ids.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {node.asset_ids.map((aid) => (
                        <span
                          key={aid}
                          className="rounded border border-zinc-700/80 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-violet-300"
                        >
                          anchor → asset #{aid}
                        </span>
                      ))}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Linked Asset Graph & Coverage */}
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 lg:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-zinc-100">
                Asset Coverage Graph ({testedCount}/{assets.length} · {coveragePct}%)
              </h3>
            </div>
          </div>

          <div className="mb-3 h-1.5 w-full overflow-hidden rounded bg-zinc-800">
            <div className="h-full bg-emerald-500 transition-all" style={{ width: `${coveragePct}%` }} />
          </div>

          <div className="space-y-2 max-h-[430px] overflow-y-auto pr-1">
            {assets.map((asset) => {
              const anchored = highlightedAssetIds.has(asset.id);
              return (
                <div
                  key={asset.id}
                  className={`rounded-md border p-2.5 text-xs transition ${
                    anchored
                      ? 'border-violet-400 bg-violet-950/30'
                      : 'border-zinc-800 bg-zinc-950/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-[10px] uppercase text-zinc-400">
                        {asset.type}
                      </span>
                      <span className="font-mono text-[10px] text-zinc-500">#{asset.id}</span>
                      {anchored && (
                        <span className="rounded bg-violet-500/20 px-1.5 py-0.5 font-mono text-[10px] text-violet-300">
                          anchored
                        </span>
                      )}
                    </div>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                        asset.tested
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {asset.tested ? 'tested' : 'untested'}
                    </span>
                  </div>
                  <div className="mt-1 truncate font-mono text-xs text-zinc-200">
                    {asset.method ? `${asset.method} ` : ''}
                    {asset.url || asset.domain || asset.ip}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                    <span>
                      {asset.linked_intents} intents · {asset.linked_findings} findings
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {asset.technologies.slice(0, 3).map((tech) => (
                        <span
                          key={tech}
                          className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400"
                        >
                          {tech}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Per-Step Activity Trace */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
        <div className="mb-3 flex items-center gap-2">
          <Activity className="h-4 w-4 text-sky-400" />
          <h3 className="text-sm font-semibold text-zinc-100">
            Execution Activity & Worker Traces
          </h3>
        </div>
        <div className="divide-y divide-zinc-800/80">
          {activities.map((act) => (
            <div key={act.id} className="py-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                    {act.worker}
                  </span>
                  <span className="font-mono text-[10px] uppercase text-violet-400">{act.kind}</span>
                  {act.tool && (
                    <span className="font-mono text-[10px] text-sky-300">{act.tool}</span>
                  )}
                  <span className="font-medium text-zinc-200">{act.summary}</span>
                </div>
                <span className="font-mono text-[10px] text-zinc-500">
                  {act.input_tokens + act.output_tokens} tok ·{' '}
                  {new Date(act.created_at).toLocaleTimeString()}
                </span>
              </div>
              <p className="mt-1 pl-1 font-mono text-[11px] text-zinc-400">{act.detail}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
