export type AssetType = 'root_domain' | 'subdomain' | 'ip' | 'service' | 'app' | 'endpoint';

export interface Company {
  id: number;
  name: string;
  nkey: string;
  scope_rules: Array<{
    kind: 'domain' | 'ip' | 'cidr' | 'icp' | 'keyword';
    raw: string;
    approved_by_operator: boolean;
  }>;
  created_at: string;
}

export interface Asset {
  id: number;
  type: AssetType;
  company_id: number | null;
  company_source: 'explicit' | 'scope';
  task_ids: number[];
  domain?: string;
  root_domain?: string;
  ip?: string;
  port?: number;
  url?: string;
  method?: string;
  service_type?: 'http' | 'other';
  service_name?: string;
  status_code?: number;
  page_title?: string;
  technologies: string[];
  tested: boolean;
  linked_intents: number;
  linked_findings: number;
  last_seen: string;
}

export type ExplorationNodeKind = 'begin' | 'goal' | 'intent' | 'fact' | 'finding' | 'hint' | 'digest';

export interface ExplorationNode {
  id: number;
  exploration_id: number;
  kind: ExplorationNodeKind;
  title: string;
  summary: string;
  priority: number;
  state: string;
  origin: string;
  owner: string;
  asset_ids: number[];
  created_at: string;
  updated_at: string;
}

export interface ExplorationEdge {
  src_id: number;
  dst_id: number;
  rel: 'spawns' | 'derived_from' | 'yields' | 'proves' | 'covers';
}

export interface TaskActivity {
  id: number;
  exploration_id: number;
  node_id: number | null;
  worker: string;
  kind: 'plan' | 'tool_use' | 'tool_result' | 'gate' | 'result';
  tool?: string;
  is_error: boolean;
  summary: string;
  detail: string;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  created_at: string;
}

export type TaskStatus = 'created' | 'running' | 'paused' | 'done' | 'failed' | 'timeout';

export interface Task {
  id: number;
  name: string;
  description: string;
  goal: string;
  exploration_id: number;
  status: TaskStatus;
  paused: boolean;
  company_id: number | null;
  llm_profile_ids: number[];
  active_llm_profile_id: number | null;
  llm_rotate: boolean;
  target_gate: boolean;
  turbo: boolean;
  coverage_enabled: boolean;
  round_no: number;
  budget_tokens: number;
  used_tokens: number;
  budget_turns: number;
  used_turns: number;
  noise_profile: 'passthrough' | 'quiet' | 'balanced' | 'aggressive';
  created_at: string;
  updated_at: string;
}

export type FindingSeverity = 'critical' | 'high' | 'medium' | 'low';
export type FindingStatus =
  | 'pending'
  | 'in_progress'
  | 'confirmed'
  | 'resolved'
  | 'fixed'
  | 'false_positive'
  | 'ignored'
  | 'duplicate'
  | 'risk_accepted';

export type VerificationStatus = 'verified' | 'unverified' | 'blocked' | 'not_assessed' | 'false_positive';

export interface TrafficSnapshot {
  id: string;
  source_traffic_id: string;
  captured_at: string;
  url: string;
  method: string;
  status: number;
  content_type: string;
  req_head: string;
  req_body: string;
  resp_head: string;
  resp_body: string;
  req_hash: string;
  resp_hash: string;
  task_id: number | null;
  source: 'mitm_proxy' | 'extension' | 'replay';
}

export interface FindingRetest {
  id: number;
  finding_id: number;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'stopped';
  verdict: '' | 'reproduced' | 'fixed' | 'inconclusive';
  notes: string;
  summary: string;
  created_at: string;
  finished_at?: string;
}

export interface Finding {
  id: number;
  task_id: number | null;
  node_id: number | null;
  vulnclass: string;
  name: string;
  severity: FindingSeverity;
  summary: string;
  evidence: string;
  worker: string;
  asset_ids: number[];
  status: FindingStatus;
  report_state: 'none' | 'submitted' | 'accepted' | 'rejected' | 'duplicate';
  poe_level: 0 | 1 | 2 | 3;
  verification_status: VerificationStatus;
  verification_note: string;
  counterevidence: string;
  confidence_rationale: string;
  report: string;
  traffic_snapshot_ids: string[];
  retests: FindingRetest[];
  created_at: string;
}

export interface InterceptRule {
  id: number;
  name: string;
  enabled: boolean;
  priority: number;
  match_target: 'tool_name' | 'tool_input';
  match_type: 'string' | 'regex' | 'argv';
  pattern: string;
  action: 'allow' | 'deny' | 'ask';
  message: string;
  timeout_enabled: boolean;
  timeout_seconds: number;
  timeout_action: 'deny' | 'allow';
  created_at: string;
}

export interface InterceptRequest {
  id: number;
  rule_id: number | null;
  task_id: number | null;
  agent_name: string;
  tool_name: string;
  tool_input: Record<string, unknown>;
  target_key: string | null;
  status: 'pending' | 'allowed' | 'denied' | 'timeout';
  decision_source: 'rule' | 'model' | 'human' | 'turbo' | 'system' | '';
  decided_by: '' | 'human' | 'rule' | 'model' | 'system' | 'turbo';
  reason: string;
  decided_at: string | null;
  created_at: string;
}

export interface LLMProfile {
  id: number;
  name: string;
  format: 'gemini' | 'openai' | 'anthropic' | 'openai-responses' | 'ollama' | 'bedrock-gateway';
  base_url: string;
  model: string;
  api_key_hint: string;
  context_window_k: number;
  thinking_type: '' | 'enabled' | 'disabled';
  reasoning_effort: '' | 'low' | 'medium' | 'high' | 'max';
  is_default: boolean;
  priority: number;
  pool_exclude: boolean;
  streaming: boolean;
  health: {
    status: 'healthy' | 'cooldown';
    fails: number;
    trips: number;
    last_error: string;
  };
  created_at: string;
}

export interface ServerLogEntry {
  id: number;
  created_at: string;
  level: 'info' | 'warn' | 'error';
  tag: string;
  text: string;
}
