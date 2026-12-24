import { GoogleGenAI } from '@google/genai';
import type {
  Asset,
  ExplorationNode,
  Finding,
  FindingRetest,
  FindingSeverity,
  FindingStatus,
  Task,
  TrafficSnapshot,
  VerificationStatus,
} from '../types.ts';

export const DEFAULT_GEMINI_MODEL = 'gemini-helium';

const ALLOWED_GEMINI_MODELS = new Set([
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-argon',
  'gemini-4-carbon',
]);

export class GeminiApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, message: string, code = 'gemini_error') {
    super(message.toLowerCase());
    this.name = 'GeminiApiError';
    this.status = status;
    this.code = code;
  }
}

let cachedClient: GoogleGenAI | null = null;
let cachedKey: string | undefined;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiApiError(
      503,
      'gemini api key is not configured. please select or check your api key in settings > secrets.',
      'missing_api_key'
    );
  }
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedKey = apiKey;
  }
  return cachedClient;
}

export function resolveGeminiModel(requested?: string | null): string {
  const clean = requested?.trim();
  if (clean && ALLOWED_GEMINI_MODELS.has(clean)) {
    return clean;
  }
  return DEFAULT_GEMINI_MODEL;
}

interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
}

function extractUsage(interaction: unknown): TokenUsage {
  const raw = interaction as {
    usage?: {
      total_input_tokens?: number;
      total_output_tokens?: number;
      total_cached_tokens?: number;
      input_tokens?: number;
      output_tokens?: number;
    };
  };
  const u = raw?.usage;
  return {
    inputTokens: Number(u?.total_input_tokens ?? u?.input_tokens ?? 0),
    outputTokens: Number(u?.total_output_tokens ?? u?.output_tokens ?? 0),
    cachedTokens: Number(u?.total_cached_tokens ?? 0),
  };
}

function mapGeminiError(err: unknown): GeminiApiError {
  if (err instanceof GeminiApiError) return err;
  const e = err as { status?: number; statusCode?: number; message?: string; code?: string };
  const status = Number(e?.status ?? e?.statusCode ?? 0);
  const rawMessage = String(e?.message ?? err ?? 'unknown gemini api error');
  const lower = rawMessage.toLowerCase();

  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('api key not valid')
  ) {
    return new GeminiApiError(
      403,
      'gemini api rejected the api key (permission denied or invalid key). please check your key in settings > secrets.',
      'api_key_invalid'
    );
  }
  if (status === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return new GeminiApiError(
      429,
      'gemini api rate limit or quota exceeded. wait a moment or check your billing-enabled key in settings > secrets.',
      'resource_exhausted'
    );
  }
  if (status === 404 || lower.includes('not_found')) {
    return new GeminiApiError(
      404,
      `gemini model was not found (${rawMessage}). verify the configured model name.`,
      'model_not_found'
    );
  }
  return new GeminiApiError(
    status >= 400 && status < 600 ? status : 502,
    `gemini api request failed: ${rawMessage}`,
    'upstream_error'
  );
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const mapped = mapGeminiError(err);
      const retryable = mapped.status === 429 || mapped.status === 500 || mapped.status === 503;
      if (!retryable || attempt === maxAttempts) {
        throw mapped;
      }
      const delayMs = 400 * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw mapGeminiError(lastErr);
}

const SYSTEM_STYLE =
  'you are the artex autonomous penetration testing reasoning engine. always respond in concise, technically rigorous lowercase british english (e.g. authorisation, initialised, behaviour, colour, analyse). never invent fake exploit claims as verified proof without concrete http evidence; clearly distinguish hypotheses from verified findings.';

export interface PlannerRoundPlan {
  intent_title: string;
  intent_summary: string;
  target_asset_id: number | null;
  discovered_endpoint?: {
    url: string;
    method: string;
    technologies: string[];
  } | null;
  worker: string;
  tool: string;
  fact_title: string;
  fact_summary: string;
  probe: {
    method: string;
    path: string;
    req_headers: string;
    req_body: string;
    resp_status: number;
    resp_summary: string;
  };
  candidate_finding?: {
    should_create: boolean;
    vulnclass: string;
    name: string;
    severity: FindingSeverity;
    summary: string;
    evidence: string;
    confidence_rationale: string;
    counterevidence: string;
  };
  usage: TokenUsage;
  model: string;
}

export async function runGeminiPlannerRound(params: {
  task: Task;
  nodes: ExplorationNode[];
  assets: Asset[];
  findings: Finding[];
  model?: string | null;
}): Promise<PlannerRoundPlan> {
  const ai = getGeminiClient();
  const model = resolveGeminiModel(params.model);

  const contextPayload = {
    task: {
      id: params.task.id,
      name: params.task.name,
      goal: params.task.goal,
      round_no: params.task.round_no + 1,
      noise_profile: params.task.noise_profile,
      target_gate: params.task.target_gate,
    },
    recent_nodes: params.nodes.slice(-10).map((n) => ({
      id: n.id,
      kind: n.kind,
      title: n.title,
      summary: n.summary,
      state: n.state,
      asset_ids: n.asset_ids,
    })),
    assets: params.assets.slice(0, 20).map((a) => ({
      id: a.id,
      type: a.type,
      url: a.url,
      domain: a.domain,
      method: a.method,
      tested: a.tested,
      technologies: a.technologies,
      linked_intents: a.linked_intents,
      linked_findings: a.linked_findings,
    })),
    existing_findings: params.findings.slice(0, 10).map((f) => ({
      id: f.id,
      vulnclass: f.vulnclass,
      name: f.name,
      severity: f.severity,
      verification_status: f.verification_status,
    })),
  };

  const schema = {
    type: 'object',
    properties: {
      intent_title: { type: 'string', description: 'short title for the next penetration testing intent' },
      intent_summary: { type: 'string', description: 'concise technical hypothesis and plan for this round' },
      target_asset_id: {
        type: 'integer',
        description: 'id of an existing asset from the list to target, or 0 if proposing a new endpoint',
      },
      discovered_endpoint_url: {
        type: 'string',
        description: 'full url if proposing a newly discovered endpoint, otherwise empty string',
      },
      discovered_endpoint_method: {
        type: 'string',
        description: 'http method (get, post, put, patch, delete) if proposing a new endpoint',
      },
      discovered_endpoint_tech: {
        type: 'array',
        items: { type: 'string' },
        description: 'technologies for a newly discovered endpoint',
      },
      worker: { type: 'string', description: 'worker identifier such as worker-1 or worker-2' },
      tool: { type: 'string', description: 'tool name such as http_request, auth_probe, or graphql_introspect' },
      fact_title: { type: 'string', description: 'short title for the observed fact or telemetry from this round' },
      fact_summary: { type: 'string', description: 'concise summary of what the probe revealed and next step' },
      probe_method: { type: 'string', description: 'http method used for the planned probe' },
      probe_path: { type: 'string', description: 'request path starting with /' },
      probe_req_headers: { type: 'string', description: 'extra http request headers separated by newlines' },
      probe_req_body: { type: 'string', description: 'optional request body or empty string' },
      probe_resp_status: { type: 'integer', description: 'expected or observed http status code (e.g. 200, 401, 403)' },
      probe_resp_summary: { type: 'string', description: 'concise summary of response behaviour' },
      create_candidate_finding: {
        type: 'boolean',
        description: 'true only if this round uncovers a concrete new candidate vulnerability not already in existing_findings',
      },
      finding_vulnclass: { type: 'string', description: 'cwe/owasp class e.g. idor/bola, ssrf, auth-bypass' },
      finding_name: { type: 'string', description: 'concise title for candidate finding' },
      finding_severity: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] },
      finding_summary: { type: 'string', description: 'technical summary of candidate finding' },
      finding_evidence: { type: 'string', description: 'concrete signal or indicator to verify' },
      finding_confidence_rationale: { type: 'string', description: 'why this candidate merits verification' },
      finding_counterevidence: { type: 'string', description: 'control check or counterevidence to test' },
    },
    required: [
      'intent_title',
      'intent_summary',
      'target_asset_id',
      'discovered_endpoint_url',
      'discovered_endpoint_method',
      'discovered_endpoint_tech',
      'worker',
      'tool',
      'fact_title',
      'fact_summary',
      'probe_method',
      'probe_path',
      'probe_req_headers',
      'probe_req_body',
      'probe_resp_status',
      'probe_resp_summary',
      'create_candidate_finding',
      'finding_vulnclass',
      'finding_name',
      'finding_severity',
      'finding_summary',
      'finding_evidence',
      'finding_confidence_rationale',
      'finding_counterevidence',
    ],
  };

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model,
      system_instruction: `${SYSTEM_STYLE} plan the next single penetration testing round for the given engagement. prioritise untested assets first, avoid duplicating existing intents or findings, and output valid json matching the schema.`,
      input: `plan round ${params.task.round_no + 1} for this engagement context:\n${JSON.stringify(contextPayload, null, 2)}`,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
      store: false,
    })
  );

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new GeminiApiError(502, 'gemini returned an empty planner response.', 'empty_response');
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new GeminiApiError(502, 'gemini returned malformed json for planner round.', 'invalid_json');
  }

  const targetIdNum = Number(parsed.target_asset_id || 0);
  const validTargetId = params.assets.some((a) => a.id === targetIdNum) ? targetIdNum : null;
  const discoveredUrl = String(parsed.discovered_endpoint_url || '').trim();

  return {
    intent_title: String(parsed.intent_title || `round ${params.task.round_no + 1} probe`).toLowerCase(),
    intent_summary: String(parsed.intent_summary || '').toLowerCase(),
    target_asset_id: validTargetId,
    discovered_endpoint:
      !validTargetId && discoveredUrl
        ? {
            url: discoveredUrl.toLowerCase(),
            method: String(parsed.discovered_endpoint_method || 'get').toLowerCase(),
            technologies: Array.isArray(parsed.discovered_endpoint_tech)
              ? parsed.discovered_endpoint_tech.map((t) => String(t).toLowerCase())
              : ['http'],
          }
        : null,
    worker: String(parsed.worker || 'worker-1').toLowerCase(),
    tool: String(parsed.tool || 'http_request').toLowerCase(),
    fact_title: String(parsed.fact_title || 'round observation').toLowerCase(),
    fact_summary: String(parsed.fact_summary || '').toLowerCase(),
    probe: {
      method: String(parsed.probe_method || 'get').toLowerCase(),
      path: String(parsed.probe_path || '/').startsWith('/')
        ? String(parsed.probe_path)
        : `/${String(parsed.probe_path || '')}`,
      req_headers: String(parsed.probe_req_headers || 'accept: application/json').toLowerCase(),
      req_body: String(parsed.probe_req_body || ''),
      resp_status: Number(parsed.probe_resp_status || 200),
      resp_summary: String(parsed.probe_resp_summary || 'probe analysis completed').toLowerCase(),
    },
    candidate_finding: parsed.create_candidate_finding
      ? {
          should_create: true,
          vulnclass: String(parsed.finding_vulnclass || 'authorisation-anomaly').toLowerCase(),
          name: String(parsed.finding_name || 'candidate security issue').toLowerCase(),
          severity: (['critical', 'high', 'medium', 'low'].includes(String(parsed.finding_severity))
            ? String(parsed.finding_severity)
            : 'medium') as FindingSeverity,
          summary: String(parsed.finding_summary || '').toLowerCase(),
          evidence: String(parsed.finding_evidence || '').toLowerCase(),
          confidence_rationale: String(parsed.finding_confidence_rationale || '').toLowerCase(),
          counterevidence: String(parsed.finding_counterevidence || '').toLowerCase(),
        }
      : undefined,
    usage: extractUsage(interaction),
    model,
  };
}

export interface GeminiTriageResult {
  severity: FindingSeverity;
  verification_status: VerificationStatus;
  poe_level: 0 | 1 | 2 | 3;
  recommended_status: FindingStatus;
  verification_note: string;
  confidence_rationale: string;
  counterevidence: string;
  retest_verdict: FindingRetest['verdict'];
  retest_summary: string;
  usage: TokenUsage;
  model: string;
}

export async function triageFindingWithGemini(params: {
  finding: Finding;
  snapshots: TrafficSnapshot[];
  assets: Asset[];
  operatorNotes?: string;
  mode: 'triage' | 'retest';
  model?: string | null;
}): Promise<GeminiTriageResult> {
  const ai = getGeminiClient();
  const model = resolveGeminiModel(params.model);

  const payload = {
    mode: params.mode,
    operator_notes: params.operatorNotes || '',
    finding: {
      id: params.finding.id,
      vulnclass: params.finding.vulnclass,
      name: params.finding.name,
      severity: params.finding.severity,
      status: params.finding.status,
      poe_level: params.finding.poe_level,
      verification_status: params.finding.verification_status,
      summary: params.finding.summary,
      evidence: params.finding.evidence,
      counterevidence: params.finding.counterevidence,
      confidence_rationale: params.finding.confidence_rationale,
      retests: params.finding.retests.slice(0, 5),
    },
    assets: params.assets.map((a) => ({
      id: a.id,
      type: a.type,
      url: a.url,
      domain: a.domain,
      technologies: a.technologies,
    })),
    http_receipts: params.snapshots.map((s) => ({
      id: s.id,
      method: s.method,
      url: s.url,
      status: s.status,
      req_hash: s.req_hash,
      resp_hash: s.resp_hash,
      req_head: s.req_head,
      req_body: s.req_body,
      resp_head: s.resp_head,
      resp_body: s.resp_body.slice(0, 1200),
    })),
  };

  const schema = {
    type: 'object',
    properties: {
      severity: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] },
      verification_status: {
        type: 'string',
        enum: ['verified', 'unverified', 'blocked', 'not_assessed', 'false_positive'],
      },
      poe_level: {
        type: 'integer',
        description: 'proof-of-exploitation level 0 to 3 (0=unproven, 1=indicator, 2=reproduced impact, 3=end-to-end cryptographically evidenced receipt)',
      },
      recommended_status: {
        type: 'string',
        enum: [
          'pending',
          'in_progress',
          'confirmed',
          'resolved',
          'fixed',
          'false_positive',
          'ignored',
          'duplicate',
          'risk_accepted',
        ],
      },
      verification_note: { type: 'string', description: 'concise technical verification rationale' },
      confidence_rationale: { type: 'string', description: 'why confidence is high, medium, or low based on receipts' },
      counterevidence: { type: 'string', description: 'key counterevidence checks evaluated or still required' },
      retest_verdict: { type: 'string', enum: ['reproduced', 'fixed', 'inconclusive'] },
      retest_summary: { type: 'string', description: 'one-sentence verdict summary referencing the operator notes and receipts' },
    },
    required: [
      'severity',
      'verification_status',
      'poe_level',
      'recommended_status',
      'verification_note',
      'confidence_rationale',
      'counterevidence',
      'retest_verdict',
      'retest_summary',
    ],
  };

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model,
      system_instruction: `${SYSTEM_STYLE} perform strict adversarial triage on this penetration testing finding and its bound http receipts. assess severity, proof-of-exploitation level (0-3), counterevidence, and retest verdict accurately from the evidence provided.`,
      input: `evaluate this finding (${params.mode} mode) and return structured json:\n${JSON.stringify(payload, null, 2)}`,
      generation_config: { thinking_level: 'medium' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
      store: false,
    })
  );

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new GeminiApiError(502, 'gemini returned an empty triage response.', 'empty_response');
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new GeminiApiError(502, 'gemini returned malformed json during triage.', 'invalid_json');
  }

  const poeNum = Math.max(0, Math.min(3, Math.round(Number(parsed.poe_level ?? params.finding.poe_level)))) as
    | 0
    | 1
    | 2
    | 3;

  return {
    severity: (['critical', 'high', 'medium', 'low'].includes(String(parsed.severity))
      ? String(parsed.severity)
      : params.finding.severity) as FindingSeverity,
    verification_status: (['verified', 'unverified', 'blocked', 'not_assessed', 'false_positive'].includes(
      String(parsed.verification_status)
    )
      ? String(parsed.verification_status)
      : params.finding.verification_status) as VerificationStatus,
    poe_level: poeNum,
    recommended_status: (['pending', 'in_progress', 'confirmed', 'resolved', 'fixed', 'false_positive', 'ignored', 'duplicate', 'risk_accepted'].includes(
      String(parsed.recommended_status)
    )
      ? String(parsed.recommended_status)
      : params.finding.status) as FindingStatus,
    verification_note: String(parsed.verification_note || params.finding.verification_note).toLowerCase(),
    confidence_rationale: String(parsed.confidence_rationale || params.finding.confidence_rationale).toLowerCase(),
    counterevidence: String(parsed.counterevidence || params.finding.counterevidence).toLowerCase(),
    retest_verdict: (['reproduced', 'fixed', 'inconclusive'].includes(String(parsed.retest_verdict))
      ? String(parsed.retest_verdict)
      : 'inconclusive') as FindingRetest['verdict'],
    retest_summary: String(parsed.retest_summary || 'gemini triage completed.').toLowerCase(),
    usage: extractUsage(interaction),
    model,
  };
}

export async function generateReportWithGemini(params: {
  finding: Finding;
  snapshots: TrafficSnapshot[];
  assets: Asset[];
  model?: string | null;
}): Promise<{ report: string; usage: TokenUsage; model: string }> {
  const ai = getGeminiClient();
  const model = resolveGeminiModel(params.model);

  const payload = {
    finding: {
      id: params.finding.id,
      vulnclass: params.finding.vulnclass,
      name: params.finding.name,
      severity: params.finding.severity,
      status: params.finding.status,
      poe_level: params.finding.poe_level,
      verification_status: params.finding.verification_status,
      verification_note: params.finding.verification_note,
      summary: params.finding.summary,
      evidence: params.finding.evidence,
      counterevidence: params.finding.counterevidence,
      confidence_rationale: params.finding.confidence_rationale,
    },
    assets: params.assets.map((a) => ({
      id: a.id,
      type: a.type,
      url: a.url,
      domain: a.domain,
      method: a.method,
      technologies: a.technologies,
    })),
    http_receipts: params.snapshots.map((s) => ({
      id: s.id,
      method: s.method,
      url: s.url,
      status: s.status,
      req_hash: s.req_hash,
      resp_hash: s.resp_hash,
      req_head: s.req_head,
      req_body: s.req_body,
      resp_head: s.resp_head,
      resp_body: s.resp_body.slice(0, 1200),
    })),
  };

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model,
      system_instruction: `${SYSTEM_STYLE} write a crisp, audit-ready markdown penetration testing report (under 350 words) in lowercase british english. include sections: ### summary, ### affected assets & receipts (cite exact snapshot ids and sha256 hashes provided), ### technical root cause & reproduction, ### business impact, and ### remediation.`,
      input: `generate the penetration test report for this finding:\n${JSON.stringify(payload, null, 2)}`,
      generation_config: { thinking_level: 'low' },
      store: false,
    })
  );

  const report = interaction.output_text?.trim().toLowerCase();
  if (!report) {
    throw new GeminiApiError(502, 'gemini returned an empty report.', 'empty_response');
  }

  return {
    report,
    usage: extractUsage(interaction),
    model,
  };
}
