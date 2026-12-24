import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Cpu,
  GitBranch,
  Globe,
  Network,
  Plus,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { DualGraphView } from './components/DualGraphView.tsx';
import { FindingsView } from './components/FindingsView.tsx';
import { InterceptView } from './components/InterceptView.tsx';
import { AssetsView } from './components/AssetsView.tsx';
import { SystemView, TrafficView } from './components/TrafficAndSystemView.tsx';
import type {
  Asset,
  AssetType,
  Company,
  ExplorationEdge,
  ExplorationNode,
  Finding,
  InterceptRequest,
  InterceptRule,
  LLMProfile,
  ServerLogEntry,
  Task,
  TaskActivity,
  TrafficSnapshot,
} from './types.ts';

type TabKey = 'tasks' | 'findings' | 'assets' | 'intercept' | 'traffic' | 'system';

interface TaskGraphPayload {
  task: Task;
  nodes: ExplorationNode[];
  edges: ExplorationEdge[];
  assets: Asset[];
  activities: TaskActivity[];
}

export function App() {
  const [tab, setTab] = useState<TabKey>('tasks');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<number>(1);
  const [taskGraph, setTaskGraph] = useState<TaskGraphPayload | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [pendingIntercepts, setPendingIntercepts] = useState<InterceptRequest[]>([]);
  const [interceptHistory, setInterceptHistory] = useState<InterceptRequest[]>([]);
  const [interceptRules, setInterceptRules] = useState<InterceptRule[]>([]);
  const [traffic, setTraffic] = useState<TrafficSnapshot[]>([]);
  const [profiles, setProfiles] = useState<LLMProfile[]>([]);
  const [logs, setLogs] = useState<ServerLogEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // New Task Form
  const [showNewTask, setShowNewTask] = useState(false);
  const [newTaskName, setNewTaskName] = useState('');
  const [newTaskGoal, setNewTaskGoal] = useState('');
  const [newTaskRotate, setNewTaskRotate] = useState(true);

  const loadAll = useCallback(async (activeTaskId?: number) => {
    const [
      tasksRes,
      companiesRes,
      assetsRes,
      findingsRes,
      pendingRes,
      historyRes,
      rulesRes,
      trafficRes,
      profilesRes,
      logsRes,
    ] = await Promise.all([
      fetch('/api/tasks').then((r) => r.json()),
      fetch('/api/companies').then((r) => r.json()),
      fetch('/api/assets').then((r) => r.json()),
      fetch('/api/findings').then((r) => r.json()),
      fetch('/api/intercept/pending').then((r) => r.json()),
      fetch('/api/intercept/history').then((r) => r.json()),
      fetch('/api/intercept/rules').then((r) => r.json()),
      fetch('/api/traffic').then((r) => r.json()),
      fetch('/api/llm/profiles').then((r) => r.json()),
      fetch('/api/logs').then((r) => r.json()),
    ]);

    const taskList: Task[] = tasksRes.tasks ?? [];
    setTasks(taskList);
    setCompanies(companiesRes.companies ?? []);
    setAssets(assetsRes.assets ?? []);
    setFindings(findingsRes.findings ?? []);
    setPendingIntercepts(pendingRes.requests ?? []);
    setInterceptHistory(historyRes.history ?? []);
    setInterceptRules(rulesRes.rules ?? []);
    setTraffic(trafficRes.entries ?? []);
    setProfiles(profilesRes.profiles ?? []);
    setLogs(logsRes.logs ?? []);

    const targetId = activeTaskId ?? selectedTaskId ?? taskList[0]?.id;
    if (targetId && taskList.some((t) => t.id === targetId)) {
      const graphData = await fetch(`/api/tasks/${targetId}/graph`).then((r) => r.json());
      setTaskGraph(graphData);
    } else if (taskList[0]) {
      setSelectedTaskId(taskList[0].id);
      const graphData = await fetch(`/api/tasks/${taskList[0].id}/graph`).then((r) => r.json());
      setTaskGraph(graphData);
    }
  }, [selectedTaskId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleSelectTask(id: number) {
    setSelectedTaskId(id);
    const graphData = await fetch(`/api/tasks/${id}/graph`).then((r) => r.json());
    setTaskGraph(graphData);
  }

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    if (!newTaskGoal.trim()) return;
    setBusy(true);
    try {
      const created: Task = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newTaskName,
          goal: newTaskGoal,
          llm_rotate: newTaskRotate,
          company_id: companies[0]?.id ?? 1,
        }),
      }).then((r) => r.json());
      setNewTaskName('');
      setNewTaskGoal('');
      setShowNewTask(false);
      setSelectedTaskId(created.id);
      await loadAll(created.id);
    } finally {
      setBusy(false);
    }
  }

  async function postJson(url: string, body?: unknown) {
    setErrorBanner(null);
    const res = await fetch(url, {
      method: 'POST',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg =
        typeof data?.error === 'string' && data.error
          ? data.error
          : `request failed with http ${res.status}`;
      setErrorBanner(msg);
      throw new Error(msg);
    }
    return data;
  }

  async function handleSimulateStep() {
    if (!taskGraph) return;
    setBusy(true);
    try {
      await postJson(`/api/tasks/${taskGraph.task.id}/simulate-step`);
      await loadAll(taskGraph.task.id);
    } catch {
      await loadAll(taskGraph.task.id);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleTaskField(patch: Partial<Task>) {
    if (!taskGraph) return;
    await fetch(`/api/tasks/${taskGraph.task.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    await loadAll(taskGraph.task.id);
  }

  async function handleUpdateFinding(id: number, patch: Partial<Finding>) {
    await fetch(`/api/findings/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    await loadAll();
  }

  async function handleTriageFinding(id: number) {
    try {
      await postJson(`/api/findings/${id}/triage`);
    } finally {
      await loadAll();
    }
  }

  async function handleGenerateReport(id: number) {
    try {
      await postJson(`/api/findings/${id}/report`);
    } finally {
      await loadAll();
    }
  }

  async function handleRetestFinding(id: number, notes: string) {
    try {
      await postJson(`/api/findings/${id}/retest`, { notes });
    } finally {
      await loadAll();
    }
  }

  async function handleDecideIntercept(id: number, decision: 'allowed' | 'denied') {
    await fetch(`/api/intercept/pending/${id}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision }),
    });
    await loadAll();
  }

  async function handleCreateRule(input: {
    name: string;
    match_type: 'string' | 'regex' | 'argv';
    pattern: string;
    action: 'allow' | 'deny' | 'ask';
    message: string;
  }) {
    await fetch('/api/intercept/rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    await loadAll();
  }

  async function handleToggleRule(id: number, enabled: boolean) {
    await fetch(`/api/intercept/rules/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    await loadAll();
  }

  async function handleDeleteRule(id: number) {
    await fetch(`/api/intercept/rules/${id}`, { method: 'DELETE' });
    await loadAll();
  }

  async function handleCreateAsset(input: {
    type: AssetType;
    domain?: string;
    url?: string;
    method?: string;
    ip?: string;
    company_id: number;
    technologies: string[];
  }) {
    await fetch('/api/assets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    await loadAll();
  }

  async function handleDeleteAsset(id: number) {
    await fetch(`/api/assets/${id}`, { method: 'DELETE' });
    await loadAll();
  }

  async function handleReplayTraffic(id: string) {
    await fetch(`/api/traffic/${id}/replay`, { method: 'POST' });
    await loadAll();
  }

  async function handleCreateProfile(input: {
    name: string;
    format: LLMProfile['format'];
    base_url: string;
    model: string;
    priority: number;
  }) {
    await fetch('/api/llm/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    await loadAll();
  }

  async function handleDeleteProfile(id: number) {
    await fetch(`/api/llm/profiles/${id}`, { method: 'DELETE' });
    await loadAll();
  }

  const navItems: Array<{ key: TabKey; label: string; icon: typeof GitBranch; badge?: number }> = [
    { key: 'tasks', label: 'tasks & graphs', icon: GitBranch, badge: tasks.length },
    { key: 'findings', label: 'findings', icon: ShieldAlert, badge: findings.length },
    { key: 'assets', label: 'assets', icon: Globe, badge: assets.length },
    {
      key: 'intercept',
      label: 'interception',
      icon: ShieldCheck,
      badge: pendingIntercepts.length || undefined,
    },
    { key: 'traffic', label: 'traffic', icon: Network, badge: traffic.length },
    { key: 'system', label: 'llm & logs', icon: Cpu },
  ];

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      {/* Top Navigation */}
      <header className="sticky top-0 z-20 border-b border-zinc-800 bg-zinc-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-violet-600 font-mono text-sm font-bold text-white">
              ax
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-bold tracking-wide text-white">artex</span>
                <span className="rounded border border-violet-500/30 bg-violet-500/10 px-1.5 py-0.5 font-mono text-[10px] text-violet-300">
                  v0.7.1
                </span>
              </div>
              <p className="text-[11px] text-zinc-400">
                autonomous penetration testing that keeps its receipts
              </p>
            </div>
          </div>

          <nav className="flex flex-wrap items-center gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? 'bg-violet-600/20 text-violet-200 border border-violet-500/40'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200 border border-transparent'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                  {item.badge !== undefined && (
                    <span
                      className={`rounded px-1.5 py-0.2 font-mono text-[10px] ${
                        item.key === 'intercept' && pendingIntercepts.length > 0
                          ? 'bg-amber-500/25 text-amber-300'
                          : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 py-5">
        {errorBanner && (
          <div className="mb-4 flex items-start justify-between gap-3 rounded-lg border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-xs text-rose-200">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="text-rose-300 hover:text-white"
              aria-label="dismiss error"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {tab === 'tasks' && (
          <div className="space-y-4">
            {/* Task Selector & New Task Drawer */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {tasks.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleSelectTask(t.id)}
                    className={`rounded-md border px-3 py-1.5 text-xs transition ${
                      selectedTaskId === t.id
                        ? 'border-violet-500 bg-violet-950/30 text-white'
                        : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                    }`}
                  >
                    <span className="mr-1.5 font-mono text-[10px] text-zinc-500">#{t.id}</span>
                    {t.name}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setShowNewTask((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
              >
                <Plus className="h-3.5 w-3.5" />
                new task
              </button>
            </div>

            {showNewTask && (
              <form
                onSubmit={handleCreateTask}
                className="grid grid-cols-1 gap-2.5 rounded-lg border border-violet-500/40 bg-zinc-900/80 p-4 sm:grid-cols-12"
              >
                <input
                  type="text"
                  value={newTaskName}
                  onChange={(e) => setNewTaskName(e.target.value)}
                  placeholder="task title (e.g. staging graphql authorisation audit)"
                  className="rounded border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 sm:col-span-4"
                />
                <input
                  type="text"
                  value={newTaskGoal}
                  onChange={(e) => setNewTaskGoal(e.target.value)}
                  placeholder="assessment goal & scope..."
                  className="rounded border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 sm:col-span-5"
                />
                <label className="flex items-center gap-2 text-xs text-zinc-300 sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={newTaskRotate}
                    onChange={(e) => setNewTaskRotate(e.target.checked)}
                    className="accent-violet-500"
                  />
                  llm rotation
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded bg-violet-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-500 disabled:opacity-50 sm:col-span-1"
                >
                  create
                </button>
              </form>
            )}

            {taskGraph && (
              <DualGraphView
                task={taskGraph.task}
                nodes={taskGraph.nodes}
                edges={taskGraph.edges}
                assets={taskGraph.assets}
                activities={taskGraph.activities}
                busy={busy}
                onSimulateStep={handleSimulateStep}
                onToggleTaskField={handleToggleTaskField}
              />
            )}
          </div>
        )}

        {tab === 'findings' && (
          <FindingsView
            findings={findings}
            traffic={traffic}
            onUpdateFinding={handleUpdateFinding}
            onTriageFinding={handleTriageFinding}
            onGenerateReport={handleGenerateReport}
            onRetestFinding={handleRetestFinding}
          />
        )}

        {tab === 'assets' && (
          <AssetsView
            companies={companies}
            assets={assets}
            onCreateAsset={handleCreateAsset}
            onDeleteAsset={handleDeleteAsset}
          />
        )}

        {tab === 'intercept' && (
          <InterceptView
            pending={pendingIntercepts}
            history={interceptHistory}
            rules={interceptRules}
            onDecide={handleDecideIntercept}
            onCreateRule={handleCreateRule}
            onToggleRule={handleToggleRule}
            onDeleteRule={handleDeleteRule}
          />
        )}

        {tab === 'traffic' && (
          <TrafficView entries={traffic} onReplay={handleReplayTraffic} />
        )}

        {tab === 'system' && (
          <SystemView
            profiles={profiles}
            logs={logs}
            onCreateProfile={handleCreateProfile}
            onDeleteProfile={handleDeleteProfile}
          />
        )}
      </main>
    </div>
  );
}
