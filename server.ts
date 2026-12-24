import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { store } from './src/server/store.ts';
import {
  DEFAULT_GEMINI_MODEL,
  GeminiApiError,
  generateReportWithGemini,
  runGeminiPlannerRound,
  triageFindingWithGemini,
} from './src/server/gemini.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // =========================================================================
  // Core ARTEX REST API (/api/*) — migrated from Go net/http handlers
  // =========================================================================

  app.get('/api/health', (_req, res) => {
    const pendingApprovals = Array.from(store.interceptRequests.values()).filter(
      (r) => r.status === 'pending'
    ).length;
    const runningTasks = Array.from(store.tasks.values()).filter(
      (t) => t.status === 'running'
    ).length;
    res.json({
      status: 'ok',
      version: '0.7.1-node',
      storage: 'in-memory',
      gemini_model: store.getActiveGeminiModel() || DEFAULT_GEMINI_MODEL,
      running_tasks: runningTasks,
      pending_approvals: pendingApprovals,
      assets_count: store.assets.size,
      findings_count: store.findings.size,
    });
  });

  // --- Tasks & Dual-Graph Exploration ---
  app.get('/api/tasks', (_req, res) => {
    const tasks = Array.from(store.tasks.values()).sort((a, b) => b.id - a.id);
    res.json({ tasks });
  });

  app.post('/api/tasks', (req, res) => {
    const { name, description, goal, company_id, llm_profile_ids, llm_rotate, target_gate, turbo, noise_profile } =
      req.body ?? {};
    if (!goal || typeof goal !== 'string' || !goal.trim()) {
      res.status(400).json({ error: 'goal is required' });
      return;
    }
    const task = store.createTask({
      name: typeof name === 'string' ? name : '',
      description: typeof description === 'string' ? description : '',
      goal,
      company_id: typeof company_id === 'number' ? company_id : 1,
      llm_profile_ids: Array.isArray(llm_profile_ids) ? llm_profile_ids : [1, 2],
      llm_rotate: Boolean(llm_rotate),
      target_gate: target_gate !== undefined ? Boolean(target_gate) : true,
      turbo: Boolean(turbo),
      noise_profile,
    });
    res.status(201).json(task);
  });

  app.get('/api/tasks/:id', (req, res) => {
    const task = store.tasks.get(Number(req.params.id));
    if (!task) {
      res.status(404).json({ error: 'task not found' });
      return;
    }
    res.json(task);
  });

  app.patch('/api/tasks/:id', (req, res) => {
    const task = store.tasks.get(Number(req.params.id));
    if (!task) {
      res.status(404).json({ error: 'task not found' });
      return;
    }
    const { status, paused, target_gate, turbo, llm_rotate, noise_profile } = req.body ?? {};
    if (status) task.status = status;
    if (typeof paused === 'boolean') {
      task.paused = paused;
      task.status = paused ? 'paused' : 'running';
    }
    if (typeof target_gate === 'boolean') {
      task.target_gate = target_gate;
      store.addLog('info', 'gate', `task #${task.id} target_gate set to ${target_gate}`);
    }
    if (typeof turbo === 'boolean') {
      task.turbo = turbo;
      store.addLog('warn', 'turbo', `task #${task.id} turbo mode set to ${turbo}`);
    }
    if (typeof llm_rotate === 'boolean') task.llm_rotate = llm_rotate;
    if (noise_profile) task.noise_profile = noise_profile;
    task.updated_at = new Date().toISOString();
    res.json(task);
  });

  app.put('/api/tasks/:id/llm', (req, res) => {
    const task = store.tasks.get(Number(req.params.id));
    if (!task) {
      res.status(404).json({ error: 'task not found' });
      return;
    }
    const { llm_profile_ids, llm_rotate } = req.body ?? {};
    if (Array.isArray(llm_profile_ids) && llm_profile_ids.length > 0) {
      task.llm_profile_ids = llm_profile_ids.map(Number);
      task.active_llm_profile_id = task.llm_profile_ids[0];
    }
    if (typeof llm_rotate === 'boolean') {
      task.llm_rotate = llm_rotate;
    }
    task.updated_at = new Date().toISOString();
    res.json(task);
  });

  app.delete('/api/tasks/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!store.tasks.has(id)) {
      res.status(404).json({ error: 'task not found' });
      return;
    }
    store.tasks.delete(id);
    store.addLog('info', 'engine', `deleted task #${id}`);
    res.json({ ok: true });
  });

  app.get('/api/tasks/:id/graph', (req, res) => {
    const task = store.tasks.get(Number(req.params.id));
    if (!task) {
      res.status(404).json({ error: 'task not found' });
      return;
    }
    const nodes = Array.from(store.nodes.values()).filter(
      (n) => n.exploration_id === task.exploration_id
    );
    const nodeIds = new Set(nodes.map((n) => n.id));
    const edges = store.edges.filter((e) => nodeIds.has(e.src_id) && nodeIds.has(e.dst_id));
    const assets = Array.from(store.assets.values()).filter(
      (a) => !task.company_id || a.company_id === task.company_id || a.task_ids.includes(task.id)
    );
    const activities = store.activities.filter((a) => a.exploration_id === task.exploration_id);
    res.json({ task, nodes, edges, assets, activities });
  });

  app.post('/api/tasks/:id/simulate-step', async (req, res) => {
    const taskId = Number(req.params.id);
    const ctx = store.getTaskContext(taskId);
    if (!ctx) {
      res.status(404).json({ error: 'task not found' });
      return;
    }
    try {
      const plan = await runGeminiPlannerRound({
        task: ctx.task,
        nodes: ctx.nodes,
        assets: ctx.assets,
        findings: ctx.findings,
        model: store.getActiveGeminiModel(taskId),
      });
      const result = store.applyGeminiPlannerRound(taskId, plan);
      res.json(result);
    } catch (err) {
      const apiErr = err instanceof GeminiApiError ? err : new GeminiApiError(502, String(err));
      store.addLog('error', 'gemini', `planner round failed for task #${taskId}: ${apiErr.message}`);
      res.status(apiErr.status).json({ error: apiErr.message, code: apiErr.code });
    }
  });

  // --- Companies & Assets ---
  app.get('/api/companies', (_req, res) => {
    res.json({ companies: Array.from(store.companies.values()) });
  });

  app.get('/api/assets', (req, res) => {
    const typeFilter = typeof req.query.type === 'string' ? req.query.type : '';
    const companyFilter = req.query.company_id ? Number(req.query.company_id) : null;
    let assets = Array.from(store.assets.values());
    if (typeFilter) assets = assets.filter((a) => a.type === typeFilter);
    if (companyFilter) assets = assets.filter((a) => a.company_id === companyFilter);
    res.json({ assets });
  });

  app.post('/api/assets', (req, res) => {
    const { type, domain, ip, port, url, method, company_id, technologies } = req.body ?? {};
    if (!type) {
      res.status(400).json({ error: 'type is required' });
      return;
    }
    const asset = store.createAsset({
      type,
      domain,
      ip,
      port: port ? Number(port) : undefined,
      url,
      method,
      company_id: company_id ? Number(company_id) : 1,
      technologies: Array.isArray(technologies) ? technologies : [],
    });
    res.status(201).json(asset);
  });

  app.delete('/api/assets/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!store.assets.has(id)) {
      res.status(404).json({ error: 'asset not found' });
      return;
    }
    store.assets.delete(id);
    res.json({ ok: true });
  });

  // --- Findings & Traffic Evidence ---
  app.get('/api/findings', (req, res) => {
    const severity = typeof req.query.severity === 'string' ? req.query.severity : '';
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    let findings = Array.from(store.findings.values()).sort((a, b) => b.id - a.id);
    if (severity) findings = findings.filter((f) => f.severity === severity);
    if (status) findings = findings.filter((f) => f.status === status);
    res.json({ findings });
  });

  app.get('/api/findings/:id', (req, res) => {
    const finding = store.findings.get(Number(req.params.id));
    if (!finding) {
      res.status(404).json({ error: 'finding not found' });
      return;
    }
    const snapshots = finding.traffic_snapshot_ids
      .map((sid) => store.traffic.get(sid))
      .filter(Boolean);
    res.json({ finding, snapshots });
  });

  app.patch('/api/findings/:id', (req, res) => {
    const updated = store.updateFinding(Number(req.params.id), req.body ?? {});
    if (!updated) {
      res.status(404).json({ error: 'finding not found' });
      return;
    }
    res.json(updated);
  });

  app.post('/api/findings/:id/triage', async (req, res) => {
    const findingId = Number(req.params.id);
    const ctx = store.getFindingContext(findingId);
    if (!ctx) {
      res.status(404).json({ error: 'finding not found' });
      return;
    }
    try {
      const triage = await triageFindingWithGemini({
        finding: ctx.finding,
        snapshots: ctx.snapshots,
        assets: ctx.assets,
        operatorNotes: typeof req.body?.notes === 'string' ? req.body.notes : '',
        mode: 'triage',
        model: store.getActiveGeminiModel(ctx.finding.task_id),
      });
      const result = store.applyGeminiTriage(findingId, triage, undefined, false);
      res.json(result);
    } catch (err) {
      const apiErr = err instanceof GeminiApiError ? err : new GeminiApiError(502, String(err));
      store.addLog('error', 'gemini', `triage failed for finding #${findingId}: ${apiErr.message}`);
      res.status(apiErr.status).json({ error: apiErr.message, code: apiErr.code });
    }
  });

  app.post('/api/findings/:id/report', async (req, res) => {
    const findingId = Number(req.params.id);
    const ctx = store.getFindingContext(findingId);
    if (!ctx) {
      res.status(404).json({ error: 'finding not found' });
      return;
    }
    try {
      const generated = await generateReportWithGemini({
        finding: ctx.finding,
        snapshots: ctx.snapshots,
        assets: ctx.assets,
        model: store.getActiveGeminiModel(ctx.finding.task_id),
      });
      const totalTokens = generated.usage.inputTokens + generated.usage.outputTokens;
      const updated = store.applyGeminiReport(findingId, generated.report, generated.model, totalTokens);
      res.json({ finding: updated, model: generated.model });
    } catch (err) {
      const apiErr = err instanceof GeminiApiError ? err : new GeminiApiError(502, String(err));
      store.addLog('error', 'gemini', `report generation failed for finding #${findingId}: ${apiErr.message}`);
      res.status(apiErr.status).json({ error: apiErr.message, code: apiErr.code });
    }
  });

  app.post('/api/findings/:id/retest', async (req, res) => {
    const findingId = Number(req.params.id);
    const ctx = store.getFindingContext(findingId);
    if (!ctx) {
      res.status(404).json({ error: 'finding not found' });
      return;
    }
    const notes = typeof req.body?.notes === 'string' ? req.body.notes : '';
    try {
      const triage = await triageFindingWithGemini({
        finding: ctx.finding,
        snapshots: ctx.snapshots,
        assets: ctx.assets,
        operatorNotes: notes,
        mode: 'retest',
        model: store.getActiveGeminiModel(ctx.finding.task_id),
      });
      const result = store.applyGeminiTriage(findingId, triage, notes, true);
      res.status(201).json(result);
    } catch (err) {
      const apiErr = err instanceof GeminiApiError ? err : new GeminiApiError(502, String(err));
      store.addLog('error', 'gemini', `retest failed for finding #${findingId}: ${apiErr.message}`);
      res.status(apiErr.status).json({ error: apiErr.message, code: apiErr.code });
    }
  });

  // --- Interception Approvals & Rules ---
  app.get('/api/intercept/pending', (_req, res) => {
    const pending = Array.from(store.interceptRequests.values())
      .filter((r) => r.status === 'pending')
      .sort((a, b) => b.id - a.id);
    res.json({ requests: pending });
  });

  app.get('/api/intercept/history', (_req, res) => {
    const history = Array.from(store.interceptRequests.values()).sort((a, b) => b.id - a.id);
    res.json({ history });
  });

  app.post('/api/intercept/pending/:id/decide', (req, res) => {
    const { decision, reason } = req.body ?? {};
    if (decision !== 'allowed' && decision !== 'denied') {
      res.status(400).json({ error: 'decision must be allowed or denied' });
      return;
    }
    const updated = store.decideIntercept(Number(req.params.id), decision, reason);
    if (!updated) {
      res.status(404).json({ error: 'intercept request not found' });
      return;
    }
    res.json(updated);
  });

  app.get('/api/intercept/rules', (_req, res) => {
    const rules = Array.from(store.interceptRules.values()).sort((a, b) => b.priority - a.priority);
    res.json({ rules });
  });

  app.post('/api/intercept/rules', (req, res) => {
    const { name, match_target, match_type, pattern, action, message, priority } = req.body ?? {};
    if (!name || !pattern || !match_type || !action) {
      res.status(400).json({ error: 'name, match_type, pattern, and action are required' });
      return;
    }
    const rule = store.createInterceptRule({
      name,
      enabled: true,
      priority: Number(priority || 50),
      match_target: match_target || 'tool_input',
      match_type,
      pattern,
      action,
      message: message || '',
      timeout_enabled: true,
      timeout_seconds: 60,
      timeout_action: 'deny',
    });
    res.status(201).json(rule);
  });

  app.patch('/api/intercept/rules/:id', (req, res) => {
    const rule = store.interceptRules.get(Number(req.params.id));
    if (!rule) {
      res.status(404).json({ error: 'rule not found' });
      return;
    }
    if (typeof req.body?.enabled === 'boolean') rule.enabled = req.body.enabled;
    res.json(rule);
  });

  app.delete('/api/intercept/rules/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!store.interceptRules.has(id)) {
      res.status(404).json({ error: 'rule not found' });
      return;
    }
    store.interceptRules.delete(id);
    res.json({ ok: true });
  });

  // --- Traffic Recording & Replay ---
  app.get('/api/traffic', (_req, res) => {
    const entries = Array.from(store.traffic.values()).sort((a, b) =>
      b.captured_at.localeCompare(a.captured_at)
    );
    res.json({ entries });
  });

  app.post('/api/traffic/:id/replay', (req, res) => {
    const replayed = store.replayTraffic(req.params.id);
    if (!replayed) {
      res.status(404).json({ error: 'traffic snapshot not found' });
      return;
    }
    res.status(201).json(replayed);
  });

  // --- LLM Profiles & Backend Logs ---
  app.get('/api/llm/profiles', (_req, res) => {
    const profiles = Array.from(store.llmProfiles.values()).sort((a, b) => b.priority - a.priority);
    res.json({ profiles });
  });

  app.post('/api/llm/profiles', (req, res) => {
    const { name, format, base_url, model, api_key, context_window_k, is_default, priority } =
      req.body ?? {};
    if (!name || !format || !model) {
      res.status(400).json({ error: 'name, format, and model are required' });
      return;
    }
    const hint =
      format === 'gemini'
        ? 'server-managed'
        : format === 'ollama'
          ? '(keyless)'
          : typeof api_key === 'string' && api_key.length > 6
            ? `${api_key.slice(0, 4)}***${api_key.slice(-4)}`
            : 'configured';
    const profile = store.createLLMProfile({
      name,
      format,
      base_url: base_url || (format === 'gemini' ? 'https://generativelanguage.googleapis.com' : ''),
      model,
      api_key_hint: hint,
      context_window_k: Number(context_window_k || 128),
      thinking_type: '',
      reasoning_effort: '',
      is_default: Boolean(is_default),
      priority: Number(priority || 50),
      pool_exclude: false,
      streaming: true,
    });
    res.status(201).json(profile);
  });

  app.delete('/api/llm/profiles/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!store.llmProfiles.has(id)) {
      res.status(404).json({ error: 'profile not found' });
      return;
    }
    store.llmProfiles.delete(id);
    res.json({ ok: true });
  });

  app.get('/api/logs', (_req, res) => {
    res.json({ logs: store.logs });
  });

  // Stub remaining unmigrated Go API routes
  app.use('/api', (_req, res) => {
    res.status(501).json({ error: 'not yet migrated' });
  });

  // =========================================================================
  // Frontend Serving (Vite dev middleware or built dist/)
  // =========================================================================
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    // HMR/WebSockets are disabled in this environment; serve a WebSocket-free
    // /@vite/client shim so CSS injection works without failed WS reconnect errors.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
export class ErrorOverlay extends HTMLElement {}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptDeps() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) { return url; }
export function updateStyle(id, content) {
  let style = document.querySelector(\`style[data-vite-dev-id="\${id}"]\`);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = document.querySelector(\`style[data-vite-dev-id="\${id}"]\`);
  if (style) style.remove();
}
`);
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`[ARTEX] Node.js server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[ARTEX] Failed to start server:', err);
  process.exit(1);
});
