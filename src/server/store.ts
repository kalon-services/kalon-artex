import crypto from 'node:crypto';
import type {
  Asset,
  Company,
  ExplorationEdge,
  ExplorationNode,
  Finding,
  FindingRetest,
  FindingStatus,
  InterceptRequest,
  InterceptRule,
  LLMProfile,
  ServerLogEntry,
  Task,
  TaskActivity,
  TrafficSnapshot,
} from '../types.ts';
import type { GeminiTriageResult, PlannerRoundPlan } from './gemini.ts';

// MOCKED — in-memory data store replacing PostgreSQL (db/schema.sql) for AI Studio runtime.
// Data resets when the container restarts.

const nowIso = (offsetMinutes = 0) =>
  new Date(Date.now() + offsetMinutes * 60_000).toISOString();

const sha256Short = (input: string) =>
  crypto.createHash('sha256').update(input).digest('hex').slice(0, 16);

export class ArtexStore {
  companies = new Map<number, Company>();
  assets = new Map<number, Asset>();
  tasks = new Map<number, Task>();
  nodes = new Map<number, ExplorationNode>();
  edges: ExplorationEdge[] = [];
  activities: TaskActivity[] = [];
  findings = new Map<number, Finding>();
  traffic = new Map<string, TrafficSnapshot>();
  interceptRules = new Map<number, InterceptRule>();
  interceptRequests = new Map<number, InterceptRequest>();
  llmProfiles = new Map<number, LLMProfile>();
  logs: ServerLogEntry[] = [];

  private nextId = {
    company: 10,
    asset: 100,
    task: 10,
    node: 200,
    activity: 500,
    finding: 50,
    retest: 20,
    rule: 30,
    intercept: 80,
    profile: 10,
    log: 100,
  };

  constructor() {
    this.seed();
  }

  private seed() {
    // 1. Companies & Scope
    const acme: Company = {
      id: 1,
      name: 'meridian financial group',
      nkey: 'meridian-financial-group',
      scope_rules: [
        { kind: 'domain', raw: '*.meridianfin.example', approved_by_operator: true },
        { kind: 'cidr', raw: '198.51.100.0/24', approved_by_operator: true },
        { kind: 'domain', raw: 'api.meridianfin.example', approved_by_operator: true },
      ],
      created_at: nowIso(-1440),
    };
    const helios: Company = {
      id: 2,
      name: 'helios cloud labs',
      nkey: 'helios-cloud-labs',
      scope_rules: [
        { kind: 'domain', raw: '*.helioslabs.example', approved_by_operator: true },
        { kind: 'ip', raw: '203.0.113.42', approved_by_operator: true },
      ],
      created_at: nowIso(-720),
    };
    this.companies.set(acme.id, acme);
    this.companies.set(helios.id, helios);

    // 2. LLM Profiles
    const profiles: LLMProfile[] = [
      {
        id: 1,
        name: 'gemini-helium-primary',
        format: 'gemini',
        base_url: 'https://generativelanguage.googleapis.com',
        model: 'gemini-helium',
        api_key_hint: 'server-managed',
        context_window_k: 1000,
        thinking_type: 'enabled',
        reasoning_effort: 'medium',
        is_default: true,
        priority: 120,
        pool_exclude: false,
        streaming: true,
        health: { status: 'healthy', fails: 0, trips: 0, last_error: '' },
        created_at: nowIso(-2100),
      },
      {
        id: 2,
        name: 'claude-sonnet-failover',
        format: 'anthropic',
        base_url: 'https://api.anthropic.com',
        model: 'claude-sonnet-4-20250514',
        api_key_hint: 'sk-ant-***9f2a',
        context_window_k: 200,
        thinking_type: 'enabled',
        reasoning_effort: 'high',
        is_default: false,
        priority: 90,
        pool_exclude: false,
        streaming: true,
        health: { status: 'healthy', fails: 0, trips: 0, last_error: '' },
        created_at: nowIso(-2000),
      },
      {
        id: 3,
        name: 'openai-gpt4o-worker',
        format: 'openai-responses',
        base_url: 'https://api.openai.com/v1',
        model: 'gpt-4.1',
        api_key_hint: 'sk-proj-***4c1d',
        context_window_k: 128,
        thinking_type: '',
        reasoning_effort: 'medium',
        is_default: false,
        priority: 80,
        pool_exclude: false,
        streaming: true,
        health: { status: 'healthy', fails: 0, trips: 0, last_error: '' },
        created_at: nowIso(-1800),
      },
      {
        id: 4,
        name: 'local-ollama-qwen',
        format: 'ollama',
        base_url: 'http://127.0.0.1:11434/v1',
        model: 'qwen2.5-coder:32b',
        api_key_hint: '(keyless)',
        context_window_k: 64,
        thinking_type: 'disabled',
        reasoning_effort: '',
        is_default: false,
        priority: 40,
        pool_exclude: true,
        streaming: true,
        health: { status: 'healthy', fails: 0, trips: 0, last_error: '' },
        created_at: nowIso(-1200),
      },
    ];
    for (const p of profiles) this.llmProfiles.set(p.id, p);

    // 3. Shared Asset Graph
    const seedAssets: Asset[] = [
      {
        id: 1,
        type: 'root_domain',
        company_id: 1,
        company_source: 'scope',
        task_ids: [1],
        domain: 'meridianfin.example',
        root_domain: 'meridianfin.example',
        technologies: ['cloudflare'],
        tested: true,
        linked_intents: 1,
        linked_findings: 0,
        last_seen: nowIso(-45),
      },
      {
        id: 2,
        type: 'subdomain',
        company_id: 1,
        company_source: 'scope',
        task_ids: [1],
        domain: 'api.meridianfin.example',
        root_domain: 'meridianfin.example',
        ip: '198.51.100.14',
        technologies: ['nginx', 'go', 'jwt'],
        tested: true,
        linked_intents: 3,
        linked_findings: 2,
        last_seen: nowIso(-20),
      },
      {
        id: 3,
        type: 'subdomain',
        company_id: 1,
        company_source: 'scope',
        task_ids: [1],
        domain: 'portal.meridianfin.example',
        root_domain: 'meridianfin.example',
        ip: '198.51.100.18',
        technologies: ['next.js', 'oauth2'],
        tested: true,
        linked_intents: 2,
        linked_findings: 1,
        last_seen: nowIso(-15),
      },
      {
        id: 4,
        type: 'service',
        company_id: 1,
        company_source: 'scope',
        task_ids: [1],
        domain: 'api.meridianfin.example',
        ip: '198.51.100.14',
        port: 443,
        url: 'https://api.meridianfin.example',
        service_type: 'http',
        service_name: 'https',
        status_code: 200,
        page_title: 'meridian partner api v2',
        technologies: ['go', 'chi', 'postgresql'],
        tested: true,
        linked_intents: 2,
        linked_findings: 2,
        last_seen: nowIso(-10),
      },
      {
        id: 5,
        type: 'endpoint',
        company_id: 1,
        company_source: 'scope',
        task_ids: [1],
        domain: 'api.meridianfin.example',
        url: 'https://api.meridianfin.example/v2/invoices/export',
        method: 'post',
        status_code: 200,
        technologies: ['wkhtmltopdf', 'rest'],
        tested: true,
        linked_intents: 1,
        linked_findings: 1,
        last_seen: nowIso(-8),
      },
      {
        id: 6,
        type: 'endpoint',
        company_id: 1,
        company_source: 'scope',
        task_ids: [1],
        domain: 'api.meridianfin.example',
        url: 'https://api.meridianfin.example/v2/accounts/{id}/statements',
        method: 'get',
        status_code: 200,
        technologies: ['jwt', 'rest'],
        tested: true,
        linked_intents: 1,
        linked_findings: 1,
        last_seen: nowIso(-6),
      },
      {
        id: 7,
        type: 'endpoint',
        company_id: 1,
        company_source: 'scope',
        task_ids: [1],
        domain: 'portal.meridianfin.example',
        url: 'https://portal.meridianfin.example/api/webhooks/test',
        method: 'post',
        status_code: 403,
        technologies: ['next.js', 'webhook'],
        tested: false,
        linked_intents: 0,
        linked_findings: 0,
        last_seen: nowIso(-12),
      },
      {
        id: 8,
        type: 'subdomain',
        company_id: 1,
        company_source: 'scope',
        task_ids: [1],
        domain: 'staging-billing.meridianfin.example',
        root_domain: 'meridianfin.example',
        ip: '198.51.100.27',
        technologies: ['envoy', 'graphql'],
        tested: false,
        linked_intents: 0,
        linked_findings: 0,
        last_seen: nowIso(-18),
      },
      {
        id: 9,
        type: 'service',
        company_id: 2,
        company_source: 'scope',
        task_ids: [2],
        domain: 'auth.helioslabs.example',
        ip: '203.0.113.42',
        port: 443,
        url: 'https://auth.helioslabs.example',
        service_type: 'http',
        service_name: 'https',
        status_code: 200,
        page_title: 'helios sso gateway',
        technologies: ['keycloak', 'oidc'],
        tested: true,
        linked_intents: 2,
        linked_findings: 1,
        last_seen: nowIso(-120),
      },
    ];
    for (const a of seedAssets) this.assets.set(a.id, a);

    // 4. Tasks
    const task1: Task = {
      id: 1,
      name: 'meridian q4 external api & portal pentest',
      description: 'assess meridian partner api v2 and customer portal for authorisation bypass, ssrf, and injection chains.',
      goal: 'identify exploitable authentication, tenant-isolation, or server-side request forgery vulnerabilities on *.meridianfin.example with full http traffic receipts.',
      exploration_id: 1,
      status: 'running',
      paused: false,
      company_id: 1,
      llm_profile_ids: [1, 2],
      active_llm_profile_id: 1,
      llm_rotate: true,
      target_gate: true,
      turbo: false,
      coverage_enabled: true,
      round_no: 4,
      budget_tokens: 500000,
      used_tokens: 148200,
      budget_turns: 80,
      used_turns: 23,
      noise_profile: 'balanced',
      created_at: nowIso(-90),
      updated_at: nowIso(-2),
    };
    const task2: Task = {
      id: 2,
      name: 'helios sso token verification audit',
      description: 'verify oidc redirect uri validation and token exchange hardening on auth.helioslabs.example.',
      goal: 'test oauth2/oidc callback validation and session fixation protections across helios sso gateway.',
      exploration_id: 2,
      status: 'done',
      paused: false,
      company_id: 2,
      llm_profile_ids: [1],
      active_llm_profile_id: 1,
      llm_rotate: false,
      target_gate: true,
      turbo: false,
      coverage_enabled: true,
      round_no: 6,
      budget_tokens: 300000,
      used_tokens: 112450,
      budget_turns: 50,
      used_turns: 19,
      noise_profile: 'quiet',
      created_at: nowIso(-360),
      updated_at: nowIso(-110),
    };
    this.tasks.set(task1.id, task1);
    this.tasks.set(task2.id, task2);

    // 5. Exploration Graph for Task 1
    const seedNodes: ExplorationNode[] = [
      {
        id: 101,
        exploration_id: 1,
        kind: 'begin',
        title: 'engagement bootstrap',
        summary: 'seeded scope *.meridianfin.example (target gate on, noise=balanced, multi-llm rotation on)',
        priority: 100,
        state: 'open',
        origin: 'system',
        owner: 'planner',
        asset_ids: [1],
        created_at: nowIso(-90),
        updated_at: nowIso(-90),
      },
      {
        id: 102,
        exploration_id: 1,
        kind: 'goal',
        title: 'prove tenant isolation & ssrf posture on partner api v2',
        summary: 'verify object-level authorisation across account statements and inspect pdf/webhook export handlers.',
        priority: 95,
        state: 'open',
        origin: 'goals',
        owner: 'planner',
        asset_ids: [2, 4],
        created_at: nowIso(-88),
        updated_at: nowIso(-15),
      },
      {
        id: 103,
        exploration_id: 1,
        kind: 'intent',
        title: 'enumerate api v2 endpoints & auth headers',
        summary: 'crawl openapi hints, inspect jwt claims, and map authenticated routes on api.meridianfin.example.',
        priority: 90,
        state: 'done',
        origin: 'planner',
        owner: 'worker-1',
        asset_ids: [2, 4],
        created_at: nowIso(-85),
        updated_at: nowIso(-65),
      },
      {
        id: 104,
        exploration_id: 1,
        kind: 'fact',
        title: 'jwt uses tenant_id claim but /v2/accounts/{id}/statements accepts numeric ids',
        summary: 'observed http 200 for sequential account ids with x-partner-token scoped to tenant 4012.',
        priority: 85,
        state: 'confirmed',
        origin: 'worker-1',
        owner: 'worker-1',
        asset_ids: [6],
        created_at: nowIso(-62),
        updated_at: nowIso(-62),
      },
      {
        id: 105,
        exploration_id: 1,
        kind: 'intent',
        title: 'test cross-tenant bola on /v2/accounts/{id}/statements',
        summary: 'replay authenticated statement request with foreign account_id=4019 via recording mitm proxy.',
        priority: 92,
        state: 'done',
        origin: 'planner',
        owner: 'worker-2',
        asset_ids: [6],
        created_at: nowIso(-58),
        updated_at: nowIso(-44),
      },
      {
        id: 106,
        exploration_id: 1,
        kind: 'finding',
        title: 'broken object level authorisation on account statements api',
        summary: 'cross-tenant read of financial statement json confirmed with poe level 3 http traffic receipt.',
        priority: 100,
        state: 'confirmed',
        origin: 'worker-2',
        owner: 'worker-2',
        asset_ids: [6, 4],
        created_at: nowIso(-43),
        updated_at: nowIso(-43),
      },
      {
        id: 107,
        exploration_id: 1,
        kind: 'intent',
        title: 'probe html-to-pdf renderer on /v2/invoices/export for ssrf',
        summary: 'submit invoice template referencing internal metadata & loopback callback to verify egress isolation.',
        priority: 88,
        state: 'done',
        origin: 'planner',
        owner: 'worker-1',
        asset_ids: [5],
        created_at: nowIso(-35),
        updated_at: nowIso(-18),
      },
      {
        id: 108,
        exploration_id: 1,
        kind: 'finding',
        title: 'server-side request forgery via invoice pdf export renderer',
        summary: 'wkhtmltopdf fetches arbitrary internal urls embedded in logo_url and embeds response content in pdf.',
        priority: 98,
        state: 'confirmed',
        origin: 'worker-1',
        owner: 'worker-1',
        asset_ids: [5, 4],
        created_at: nowIso(-17),
        updated_at: nowIso(-17),
      },
      {
        id: 109,
        exploration_id: 1,
        kind: 'intent',
        title: 'audit webhook test endpoint on portal.meridianfin.example',
        summary: 'waiting on operator target approval to probe staging-billing & portal webhook handler.',
        priority: 75,
        state: 'running',
        origin: 'planner',
        owner: 'worker-2',
        asset_ids: [3, 7],
        created_at: nowIso(-10),
        updated_at: nowIso(-3),
      },
      {
        id: 110,
        exploration_id: 1,
        kind: 'hint',
        title: 'untested subdomain: staging-billing.meridianfin.example',
        summary: 'coverage ledger detected graphql introspection candidate not yet covered by any intent.',
        priority: 70,
        state: 'active',
        origin: 'coverage',
        owner: 'planner',
        asset_ids: [8],
        created_at: nowIso(-6),
        updated_at: nowIso(-6),
      },
      // Task 2 minimal graph
      {
        id: 120,
        exploration_id: 2,
        kind: 'goal',
        title: 'audit oidc redirect_uri & callback handling',
        summary: 'goal met: open redirect chained to authorisation code leakage documented and verified.',
        priority: 95,
        state: 'met',
        origin: 'goals',
        owner: 'planner',
        asset_ids: [9],
        created_at: nowIso(-355),
        updated_at: nowIso(-115),
      },
      {
        id: 121,
        exploration_id: 2,
        kind: 'finding',
        title: 'wildcard subdomain match bypass in oidc redirect_uri',
        summary: 'prefix validation allowed redirect_uri=https://auth.helioslabs.example.attacker.test',
        priority: 90,
        state: 'confirmed',
        origin: 'worker-1',
        owner: 'worker-1',
        asset_ids: [9],
        created_at: nowIso(-140),
        updated_at: nowIso(-120),
      },
    ];
    for (const n of seedNodes) this.nodes.set(n.id, n);

    this.edges = [
      { src_id: 101, dst_id: 102, rel: 'spawns' },
      { src_id: 102, dst_id: 103, rel: 'spawns' },
      { src_id: 103, dst_id: 104, rel: 'yields' },
      { src_id: 104, dst_id: 105, rel: 'derived_from' },
      { src_id: 105, dst_id: 106, rel: 'proves' },
      { src_id: 102, dst_id: 107, rel: 'spawns' },
      { src_id: 107, dst_id: 108, rel: 'proves' },
      { src_id: 102, dst_id: 109, rel: 'spawns' },
      { src_id: 110, dst_id: 109, rel: 'derived_from' },
      { src_id: 120, dst_id: 121, rel: 'proves' },
    ];

    // 6. Traffic Evidence Snapshots (MITM Proxy + Extension)
    const snap1Req = `get /v2/accounts/4019/statements?period=2026-q3 http/1.1\nhost: api.meridianfin.example\nauthorization: bearer eyjhbgcioijsuzi1niisinr5cci6ikpxvcj9.tenant4012\nx-artex-trace: intent-105\naccept: application/json`;
    const snap1Resp = `http/1.1 200 ok\ncontent-type: application/json\nx-request-id: req_94a2b81f\ncache-control: no-store`;
    const snap1Body = JSON.stringify(
      {
        account_id: 4019,
        tenant_name: 'northstar logistics ltd',
        iban_masked: 'gb82 **** **** **** 0130 00',
        closing_balance_gbp: 418920.55,
        exported_by_claim: 'tenant_4012',
      },
      null,
      2
    );

    const snap2Req = `post /v2/invoices/export http/1.1\nhost: api.meridianfin.example\nauthorization: bearer eyjhbgcioijsuzi1niisinr5cci6ikpxvcj9.tenant4012\ncontent-type: application/json`;
    const snap2ReqBody = JSON.stringify(
      {
        invoice_id: 'inv-2026-8841',
        format: 'pdf',
        logo_url: 'http://169.254.169.254/latest/meta-data/iam/security-credentials/',
      },
      null,
      2
    );
    const snap2Resp = `http/1.1 200 ok\ncontent-type: application/pdf\nx-renderer: wkhtmltopdf 0.12.6\ncontent-length: 48210`;
    const snap2Body = `%pdf-1.4\n% [extracted text stream by artex verifier]\nmeridian-prod-worker-role\n{"code":"success","type":"aws-hmac","accesskeyid":"asia***redacted***"}`;

    const snap3Req = `get /realms/helios/protocol/openid-connect/auth?client_id=portal&redirect_uri=https://auth.helioslabs.example.evil.test/cb&response_type=code http/1.1\nhost: auth.helioslabs.example\naccept: text/html`;
    const snap3Resp = `http/1.1 302 found\nlocation: https://auth.helioslabs.example.evil.test/cb?code=4d9f1a8c2e7b\nset-cookie: keycloak_session=helios/8a91c; httponly; secure`;

    const snapshots: TrafficSnapshot[] = [
      {
        id: 'snap_bola_4019',
        source_traffic_id: 'tr_000841',
        captured_at: nowIso(-44),
        url: 'https://api.meridianfin.example/v2/accounts/4019/statements?period=2026-q3',
        method: 'get',
        status: 200,
        content_type: 'application/json',
        req_head: snap1Req,
        req_body: '',
        resp_head: snap1Resp,
        resp_body: snap1Body,
        req_hash: sha256Short(snap1Req),
        resp_hash: sha256Short(snap1Resp + snap1Body),
        task_id: 1,
        source: 'mitm_proxy',
      },
      {
        id: 'snap_ssrf_pdf',
        source_traffic_id: 'tr_000869',
        captured_at: nowIso(-18),
        url: 'https://api.meridianfin.example/v2/invoices/export',
        method: 'post',
        status: 200,
        content_type: 'application/pdf',
        req_head: snap2Req,
        req_body: snap2ReqBody,
        resp_head: snap2Resp,
        resp_body: snap2Body,
        req_hash: sha256Short(snap2Req + snap2ReqBody),
        resp_hash: sha256Short(snap2Resp + snap2Body),
        task_id: 1,
        source: 'mitm_proxy',
      },
      {
        id: 'snap_oidc_redir',
        source_traffic_id: 'tr_000412',
        captured_at: nowIso(-141),
        url: 'https://auth.helioslabs.example/realms/helios/protocol/openid-connect/auth',
        method: 'get',
        status: 302,
        content_type: 'text/html',
        req_head: snap3Req,
        req_body: '',
        resp_head: snap3Resp,
        resp_body: '',
        req_hash: sha256Short(snap3Req),
        resp_hash: sha256Short(snap3Resp),
        task_id: 2,
        source: 'extension',
      },
    ];
    for (const s of snapshots) this.traffic.set(s.id, s);

    // 7. Findings with Evidence Bindings & Retests
    const seedFindings: Finding[] = [
      {
        id: 1,
        task_id: 1,
        node_id: 106,
        vulnclass: 'cwe-639: broken object level authorisation (idor)',
        name: 'cross-tenant account statement disclosure via numeric account id',
        severity: 'critical',
        summary:
          'authenticated users scoped to tenant_id=4012 can read arbitrary financial statements belonging to other tenants by substituting the numeric {id} path parameter on get /v2/accounts/{id}/statements.',
        evidence:
          'response body verbatim quote: `"account_id": 4019, "tenant_name": "northstar logistics ltd", "exported_by_claim": "tenant_4012"`',
        worker: 'worker-2',
        asset_ids: [6, 4],
        status: 'confirmed',
        report_state: 'submitted',
        poe_level: 3,
        verification_status: 'verified',
        verification_note: 'machine-verified against bound snapshot snap_bola_4019 (gzip decoded, verbatim quote matched).',
        counterevidence: 'tested invalid/negative ids (-1, 0) which returned 404; uuid format was rejected with 400.',
        confidence_rationale: 'direct http 200 return of distinct tenant personal data and financial balances under an unprivileged jwt.',
        report: `## summary\nget \`/v2/accounts/{id}/statements\` verifies jwt authenticity but fails to enforce ownership between the caller's \`tenant_id\` claim and the requested \`account_id\`.\n\n## reproduction\n1. authenticate as tenant \`4012\`.\n2. issue \`get /v2/accounts/4019/statements?period=2026-q3\`.\n3. observe http 200 containing northstar logistics ltd balance records.\n\n## remediation\nscope all statement queries with \`where id = $1 and tenant_id = $2\` derived strictly from the signed jwt claim.`,
        traffic_snapshot_ids: ['snap_bola_4019'],
        retests: [
          {
            id: 1,
            finding_id: 1,
            status: 'completed',
            verdict: 'reproduced',
            notes: 'replayed against staging hotfix build #418',
            summary: 'endpoint still returned http 200 for account_id=4019.',
            created_at: nowIso(-25),
            finished_at: nowIso(-24),
          },
        ],
        created_at: nowIso(-43),
      },
      {
        id: 2,
        task_id: 1,
        node_id: 108,
        vulnclass: 'cwe-918: server-side request forgery (ssrf)',
        name: 'ssrf to cloud instance metadata via invoice pdf export',
        severity: 'high',
        summary:
          'post /v2/invoices/export passes caller-supplied logo_url directly into wkhtmltopdf without egress filtering or imdsv2 enforcement, exposing iam role metadata inside the rendered pdf.',
        evidence:
          'pdf text stream contained `meridian-prod-worker-role` and `aws-hmac` metadata response from 169.254.169.254.',
        worker: 'worker-1',
        asset_ids: [5, 4],
        status: 'in_progress',
        report_state: 'none',
        poe_level: 3,
        verification_status: 'verified',
        verification_note: 'bound to snap_ssrf_pdf; response hash pinned and redacted at rest.',
        counterevidence: 'file:///etc/passwd was blocked by wkhtmltopdf --disable-local-file-access.',
        confidence_rationale: 'observed live http fetch to link-local metadata endpoint reflected in returned pdf stream.',
        report: `## summary\nthe invoice export service renders user-provided \`logo_url\` references server-side using \`wkhtmltopdf 0.12.6\`.\n\n## remediation\nenforce imdsv2 (hop limit 1), resolve dns with pinned egress validation rejecting rfc1918/link-local ranges, and allowlist static asset origins.`,
        traffic_snapshot_ids: ['snap_ssrf_pdf'],
        retests: [],
        created_at: nowIso(-17),
      },
      {
        id: 3,
        task_id: 2,
        node_id: 121,
        vulnclass: 'cwe-601: oauth2 redirect uri validation bypass',
        name: 'oidc authorisation code leakage via prefix redirect match',
        severity: 'medium',
        summary:
          'helios sso gateway validates redirect_uri with an unanchored prefix check, permitting subdomains like auth.helioslabs.example.evil.test to receive valid authorisation codes.',
        evidence: 'http 302 location header redirected with `?code=4d9f1a8c2e7b` to attacker-controlled suffix.',
        worker: 'worker-1',
        asset_ids: [9],
        status: 'fixed',
        report_state: 'accepted',
        poe_level: 2,
        verification_status: 'verified',
        verification_note: 'verified from browser extension capture snap_oidc_redir.',
        counterevidence: 'arbitrary third-party origins without the prefix were rejected with invalid_redirect_uri.',
        confidence_rationale: '302 redirect issued live authorisation code to external domain.',
        report: `## summary\nexact string comparison was replaced with a prefix match in client configuration.\n\n## remediation\nconfigure exact redirect_uri entries in keycloak client settings and enforce pkce (s256).`,
        traffic_snapshot_ids: ['snap_oidc_redir'],
        retests: [
          {
            id: 2,
            finding_id: 3,
            status: 'completed',
            verdict: 'fixed',
            notes: 'verified after keycloak client allowlist update',
            summary: 'sso gateway now returns 400 invalid_redirect_uri.',
            created_at: nowIso(-115),
            finished_at: nowIso(-114),
          },
        ],
        created_at: nowIso(-140),
      },
    ];
    for (const f of seedFindings) this.findings.set(f.id, f);

    // 8. Interception Rules & Pending Requests (PreToolUse Gate)
    const rules: InterceptRule[] = [
      {
        id: 1,
        name: 'require operator approval for active sqlmap runs',
        enabled: true,
        priority: 100,
        match_target: 'tool_input',
        match_type: 'argv',
        pattern: '["sqlmap"]',
        action: 'ask',
        message: 'high-noise active exploitation tool requires human sign-off',
        timeout_enabled: true,
        timeout_seconds: 120,
        timeout_action: 'deny',
        created_at: nowIso(-1000),
      },
      {
        id: 2,
        name: 'deny destructive filesystem mutations',
        enabled: true,
        priority: 200,
        match_target: 'tool_input',
        match_type: 'regex',
        pattern: '\\b(rm\\s+-rf|mkfs|dd\\s+if=)\\b',
        action: 'deny',
        message: 'blocked destructive shell command by global policy',
        timeout_enabled: false,
        timeout_seconds: 0,
        timeout_action: 'deny',
        created_at: nowIso(-1000),
      },
      {
        id: 3,
        name: 'allow passive httpx fingerprinting',
        enabled: true,
        priority: 50,
        match_target: 'tool_input',
        match_type: 'argv',
        pattern: '["httpx","-silent"]',
        action: 'allow',
        message: 'low-noise passive probing pre-approved',
        timeout_enabled: false,
        timeout_seconds: 0,
        timeout_action: 'deny',
        created_at: nowIso(-900),
      },
    ];
    for (const r of rules) this.interceptRules.set(r.id, r);

    const requests: InterceptRequest[] = [
      {
        id: 1,
        rule_id: null,
        task_id: 1,
        agent_name: 'worker-2',
        tool_name: 'webfetch',
        tool_input: {
          url: 'https://staging-billing.meridianfin.example/graphql',
          method: 'post',
          resolved_ips: ['198.51.100.27'],
        },
        target_key: 'staging-billing.meridianfin.example:443',
        status: 'pending',
        decision_source: '',
        decided_by: '',
        reason: 'target gate: first outbound probe to staging-billing.meridianfin.example:443 (pinned ip 198.51.100.27)',
        decided_at: null,
        created_at: nowIso(-3),
      },
      {
        id: 2,
        rule_id: 1,
        task_id: 1,
        agent_name: 'worker-1',
        tool_name: 'bash',
        tool_input: {
          command: 'sqlmap -u "https://portal.meridianfin.example/api/webhooks/test" --batch --level=2 --risk=1',
          argv_prefix: ['sqlmap'],
        },
        target_key: null,
        status: 'pending',
        decision_source: '',
        decided_by: '',
        reason: 'matched argv rule #1: high-noise active exploitation tool requires human sign-off',
        decided_at: null,
        created_at: nowIso(-1),
      },
      {
        id: 3,
        rule_id: 3,
        task_id: 1,
        agent_name: 'worker-1',
        tool_name: 'bash',
        tool_input: {
          command: 'httpx -silent -title -tech-detect -u https://api.meridianfin.example',
          argv_prefix: ['httpx', '-silent'],
        },
        target_key: null,
        status: 'allowed',
        decision_source: 'rule',
        decided_by: 'rule',
        reason: 'matched argv rule #3: low-noise passive probing pre-approved',
        decided_at: nowIso(-80),
        created_at: nowIso(-80),
      },
      {
        id: 4,
        rule_id: null,
        task_id: 1,
        agent_name: 'worker-2',
        tool_name: 'http_request',
        tool_input: {
          url: 'https://api.meridianfin.example/v2/accounts/4019/statements',
          resolved_ips: ['198.51.100.14'],
        },
        target_key: 'api.meridianfin.example:443',
        status: 'allowed',
        decision_source: 'human',
        decided_by: 'human',
        reason: 'operator pinned api.meridianfin.example:443 -> [198.51.100.14]',
        decided_at: nowIso(-55),
        created_at: nowIso(-56),
      },
    ];
    for (const req of requests) this.interceptRequests.set(req.id, req);

    // 9. Activity Log for Task 1
    this.activities = [
      {
        id: 1,
        exploration_id: 1,
        node_id: 103,
        worker: 'planner',
        kind: 'plan',
        is_error: false,
        summary: 'round 1: dispatched api enumeration intent against api.meridianfin.example',
        detail: 'coverage denominator: 8 in-scope assets. selected claude-sonnet-primary (rotation active).',
        input_tokens: 18400,
        output_tokens: 1120,
        cache_read_tokens: 12000,
        created_at: nowIso(-85),
      },
      {
        id: 2,
        exploration_id: 1,
        node_id: 105,
        worker: 'worker-2',
        kind: 'tool_use',
        tool: 'http_request',
        is_error: false,
        summary: 'get https://api.meridianfin.example/v2/accounts/4019/statements (200 ok)',
        detail: 'proxied via recording mitm (:8788). captured snapshot snap_bola_4019.',
        input_tokens: 24100,
        output_tokens: 1850,
        cache_read_tokens: 16200,
        created_at: nowIso(-44),
      },
      {
        id: 3,
        exploration_id: 1,
        node_id: 106,
        worker: 'worker-2',
        kind: 'result',
        tool: 'record_finding',
        is_error: false,
        summary: 'recorded critical finding #1 (bola) with poe level 3 traffic binding',
        detail: 'linked assets [6, 4] and evidence snapshot snap_bola_4019.',
        input_tokens: 19200,
        output_tokens: 2340,
        cache_read_tokens: 14100,
        created_at: nowIso(-43),
      },
      {
        id: 4,
        exploration_id: 1,
        node_id: 108,
        worker: 'worker-1',
        kind: 'result',
        tool: 'record_finding',
        is_error: false,
        summary: 'recorded high finding #2 (ssrf via wkhtmltopdf) with poe level 3 binding',
        detail: 'linked assets [5, 4] and evidence snapshot snap_ssrf_pdf.',
        input_tokens: 31400,
        output_tokens: 2680,
        cache_read_tokens: 22000,
        created_at: nowIso(-17),
      },
      {
        id: 5,
        exploration_id: 1,
        node_id: 109,
        worker: 'worker-2',
        kind: 'gate',
        tool: 'webfetch',
        is_error: false,
        summary: 'paused at target gate awaiting approval for staging-billing.meridianfin.example:443',
        detail: 'created intercept_pending #1; dialler pin ready on 198.51.100.27.',
        input_tokens: 8900,
        output_tokens: 540,
        cache_read_tokens: 6100,
        created_at: nowIso(-3),
      },
    ];

    // 10. Server Logs
    this.logs = [
      {
        id: 1,
        created_at: nowIso(-91),
        level: 'info',
        tag: 'config',
        text: 'artex node.js runtime booted on 0.0.0.0:3000 (in-memory store active; postgresql mocked)',
      },
      {
        id: 2,
        created_at: nowIso(-90),
        level: 'info',
        tag: 'engine',
        text: 'started planner + 2 worker loops for task #1 (primary: gemini-helium-primary via server-side gemini api)',
      },
      {
        id: 3,
        created_at: nowIso(-44),
        level: 'info',
        tag: 'evidence',
        text: 'archived traffic snapshot snap_bola_4019 (sha256 verified) and bound to finding #1',
      },
      {
        id: 4,
        created_at: nowIso(-17),
        level: 'info',
        tag: 'evidence',
        text: 'archived traffic snapshot snap_ssrf_pdf and bound to finding #2',
      },
      {
        id: 5,
        created_at: nowIso(-3),
        level: 'warn',
        tag: 'intercept',
        text: 'pending human decision for intercept #1 (target staging-billing.meridianfin.example:443) and #2 (argv ["sqlmap"])',
      },
    ];
  }

  addLog(level: ServerLogEntry['level'], tag: string, text: string) {
    const entry: ServerLogEntry = {
      id: ++this.nextId.log,
      created_at: nowIso(),
      level,
      tag,
      text: text.toLowerCase(),
    };
    this.logs.unshift(entry);
    if (this.logs.length > 200) this.logs.pop();
    return entry;
  }

  createTask(input: {
    name: string;
    description: string;
    goal: string;
    company_id?: number | null;
    llm_profile_ids?: number[];
    llm_rotate?: boolean;
    target_gate?: boolean;
    turbo?: boolean;
    noise_profile?: Task['noise_profile'];
  }): Task {
    const id = ++this.nextId.task;
    const profileIds = input.llm_profile_ids?.length ? input.llm_profile_ids : [1];
    const task: Task = {
      id,
      name: (input.name.trim() || `assessment task #${id}`).toLowerCase(),
      description: (input.description.trim() || input.goal.trim()).toLowerCase(),
      goal: input.goal.trim().toLowerCase(),
      exploration_id: id,
      status: 'running',
      paused: false,
      company_id: input.company_id ?? null,
      llm_profile_ids: profileIds,
      active_llm_profile_id: profileIds[0] ?? null,
      llm_rotate: Boolean(input.llm_rotate),
      target_gate: input.target_gate ?? true,
      turbo: Boolean(input.turbo),
      coverage_enabled: true,
      round_no: 1,
      budget_tokens: 400000,
      used_tokens: 4200,
      budget_turns: 60,
      used_turns: 1,
      noise_profile: input.noise_profile ?? 'balanced',
      created_at: nowIso(),
      updated_at: nowIso(),
    };
    this.tasks.set(id, task);

    // Seed initial begin + goal nodes
    const beginId = ++this.nextId.node;
    const goalId = ++this.nextId.node;
    this.nodes.set(beginId, {
      id: beginId,
      exploration_id: id,
      kind: 'begin',
      title: 'engagement bootstrap',
      summary: `initialised task #${id} (target_gate=${task.target_gate}, turbo=${task.turbo})`,
      priority: 100,
      state: 'open',
      origin: 'system',
      owner: 'planner',
      asset_ids: [],
      created_at: nowIso(),
      updated_at: nowIso(),
    });
    this.nodes.set(goalId, {
      id: goalId,
      exploration_id: id,
      kind: 'goal',
      title: task.goal.slice(0, 96),
      summary: task.goal,
      priority: 95,
      state: 'open',
      origin: 'goals',
      owner: 'planner',
      asset_ids: [],
      created_at: nowIso(),
      updated_at: nowIso(),
    });
    this.edges.push({ src_id: beginId, dst_id: goalId, rel: 'spawns' });
    this.activities.unshift({
      id: ++this.nextId.activity,
      exploration_id: id,
      node_id: goalId,
      worker: 'planner',
      kind: 'plan',
      is_error: false,
      summary: `goal decomposition complete for "${task.name}"`,
      detail: task.goal,
      input_tokens: 3100,
      output_tokens: 1100,
      cache_read_tokens: 0,
      created_at: nowIso(),
    });
    this.addLog('info', 'engine', `created and started task #${id}: ${task.name}`);
    return task;
  }

  getActiveGeminiModel(taskId?: number | null): string | null {
    if (taskId) {
      const task = this.tasks.get(taskId);
      if (task?.active_llm_profile_id) {
        const active = this.llmProfiles.get(task.active_llm_profile_id);
        if (active && active.format === 'gemini') return active.model;
      }
    }
    const defaultGemini = Array.from(this.llmProfiles.values())
      .filter((p) => p.format === 'gemini' && !p.pool_exclude)
      .sort((a, b) => Number(b.is_default) - Number(a.is_default) || b.priority - a.priority)[0];
    return defaultGemini?.model ?? null;
  }

  getTaskContext(taskId: number) {
    const task = this.tasks.get(taskId);
    if (!task) return null;
    const nodes = Array.from(this.nodes.values()).filter(
      (n) => n.exploration_id === task.exploration_id
    );
    const assets = Array.from(this.assets.values()).filter(
      (a) => !task.company_id || a.company_id === task.company_id || a.task_ids.includes(task.id)
    );
    const findings = Array.from(this.findings.values()).filter(
      (f) => f.task_id === task.id || f.asset_ids.some((aid) => assets.some((a) => a.id === aid))
    );
    return { task, nodes, assets, findings };
  }

  applyGeminiPlannerRound(taskId: number, plan: PlannerRoundPlan) {
    const task = this.tasks.get(taskId);
    if (!task) return null;

    const totalTokens = plan.usage.inputTokens + plan.usage.outputTokens;
    task.round_no += 1;
    task.used_turns += 1;
    task.used_tokens = Math.min(task.budget_tokens, task.used_tokens + (totalTokens || 1800));
    task.updated_at = nowIso();
    if (task.status === 'created' || task.status === 'paused') {
      task.status = 'running';
      task.paused = false;
    }

    if (task.llm_rotate && task.llm_profile_ids.length > 1) {
      const idx = task.llm_profile_ids.indexOf(task.active_llm_profile_id ?? -1);
      task.active_llm_profile_id =
        task.llm_profile_ids[(idx + 1) % task.llm_profile_ids.length];
    }

    const taskNodes = Array.from(this.nodes.values()).filter(
      (n) => n.exploration_id === task.exploration_id
    );
    const goalNode = taskNodes.find((n) => n.kind === 'goal') ?? taskNodes[0];

    let targetAsset: Asset | undefined = plan.target_asset_id
      ? this.assets.get(plan.target_asset_id)
      : undefined;

    if (!targetAsset && plan.discovered_endpoint?.url) {
      const assetId = ++this.nextId.asset;
      let host = 'target.example';
      try {
        host = new URL(plan.discovered_endpoint.url).host;
      } catch {
        // fallback host
      }
      targetAsset = {
        id: assetId,
        type: 'endpoint',
        company_id: task.company_id,
        company_source: 'scope',
        task_ids: [task.id],
        domain: host,
        url: plan.discovered_endpoint.url,
        method: plan.discovered_endpoint.method || 'get',
        status_code: plan.probe.resp_status || 200,
        technologies: plan.discovered_endpoint.technologies,
        tested: true,
        linked_intents: 1,
        linked_findings: 0,
        last_seen: nowIso(),
      };
      this.assets.set(assetId, targetAsset);
    } else if (!targetAsset) {
      targetAsset = Array.from(this.assets.values()).find(
        (a) => (!task.company_id || a.company_id === task.company_id) && !a.tested
      ) ?? Array.from(this.assets.values()).find(
        (a) => !task.company_id || a.company_id === task.company_id
      );
    }

    if (targetAsset) {
      targetAsset.tested = true;
      targetAsset.linked_intents += 1;
      targetAsset.last_seen = nowIso();
      if (!targetAsset.task_ids.includes(task.id)) {
        targetAsset.task_ids.push(task.id);
      }
    }

    const intentId = ++this.nextId.node;
    const factId = ++this.nextId.node;
    const assetIds = targetAsset ? [targetAsset.id] : [];
    const targetLabel = targetAsset?.url || targetAsset?.domain || `task-${task.id}`;

    const intentNode: ExplorationNode = {
      id: intentId,
      exploration_id: task.exploration_id,
      kind: 'intent',
      title: plan.intent_title,
      summary: plan.intent_summary,
      priority: 85,
      state: 'done',
      origin: `gemini:${plan.model}`,
      owner: plan.worker,
      asset_ids: assetIds,
      created_at: nowIso(),
      updated_at: nowIso(),
    };

    const factNode: ExplorationNode = {
      id: factId,
      exploration_id: task.exploration_id,
      kind: 'fact',
      title: plan.fact_title,
      summary: plan.fact_summary,
      priority: 78,
      state: 'confirmed',
      origin: `gemini:${plan.model}`,
      owner: plan.worker,
      asset_ids: assetIds,
      created_at: nowIso(),
      updated_at: nowIso(),
    };

    this.nodes.set(intentId, intentNode);
    this.nodes.set(factId, factNode);
    if (goalNode) {
      this.edges.push({ src_id: goalNode.id, dst_id: intentId, rel: 'spawns' });
    }
    this.edges.push({ src_id: intentId, dst_id: factId, rel: 'yields' });

    // Record planned HTTP probe snapshot
    const snapId = `snap_g${task.id}_${task.round_no}_${Date.now().toString(36).slice(-4)}`;
    const baseProbeUrl = targetAsset?.url || `https://${targetAsset?.domain || 'target.example'}${plan.probe.path}`;
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(baseProbeUrl);
    } catch {
      parsedUrl = new URL(`https://target.example${plan.probe.path}`);
    }
    const probeMethod = plan.probe.method || 'get';
    const probePath = plan.probe.path || parsedUrl.pathname;
    const reqHead = `${probeMethod} ${probePath} http/1.1\nhost: ${parsedUrl.host}\nx-artex-round: ${task.round_no}\nx-artex-engine: ${plan.model}\n${plan.probe.req_headers}`;
    const respStatus = plan.probe.resp_status || 200;
    const respHead = `http/1.1 ${respStatus}\ncontent-type: application/json\nx-artex-planned-by: ${plan.model}`;
    const respBody = JSON.stringify(
      {
        engine: plan.model,
        worker: plan.worker,
        round: task.round_no,
        summary: plan.probe.resp_summary,
      },
      null,
      2
    );

    this.traffic.set(snapId, {
      id: snapId,
      source_traffic_id: `tr_gem_${Date.now().toString().slice(-6)}`,
      captured_at: nowIso(),
      url: `${parsedUrl.origin}${probePath}`,
      method: probeMethod,
      status: respStatus,
      content_type: 'application/json',
      req_head: reqHead,
      req_body: plan.probe.req_body,
      resp_head: respHead,
      resp_body: respBody,
      req_hash: sha256Short(reqHead + plan.probe.req_body),
      resp_hash: sha256Short(respHead + respBody),
      task_id: task.id,
      source: 'mitm_proxy',
    });

    let createdFinding: Finding | null = null;
    if (plan.candidate_finding?.should_create && plan.candidate_finding.name) {
      const findingNodeId = ++this.nextId.node;
      const findingId = ++this.nextId.finding;
      const findingNode: ExplorationNode = {
        id: findingNodeId,
        exploration_id: task.exploration_id,
        kind: 'finding',
        title: `${plan.candidate_finding.severity}: ${plan.candidate_finding.name}`,
        summary: plan.candidate_finding.summary,
        priority: 92,
        state: 'open',
        origin: `gemini:${plan.model}`,
        owner: plan.worker,
        asset_ids: assetIds,
        created_at: nowIso(),
        updated_at: nowIso(),
      };
      this.nodes.set(findingNodeId, findingNode);
      this.edges.push({ src_id: factId, dst_id: findingNodeId, rel: 'proves' });

      createdFinding = {
        id: findingId,
        task_id: task.id,
        node_id: findingNodeId,
        vulnclass: plan.candidate_finding.vulnclass,
        name: plan.candidate_finding.name,
        severity: plan.candidate_finding.severity,
        summary: plan.candidate_finding.summary,
        evidence: plan.candidate_finding.evidence,
        worker: `${plan.worker} (${plan.model})`,
        asset_ids: assetIds,
        status: 'pending',
        report_state: 'none',
        poe_level: 1,
        verification_status: 'unverified',
        verification_note: `candidate surfaced by ${plan.model} in round ${task.round_no}; run gemini triage or operator verification to confirm.`,
        counterevidence: plan.candidate_finding.counterevidence,
        confidence_rationale: plan.candidate_finding.confidence_rationale,
        report: '',
        traffic_snapshot_ids: [snapId],
        retests: [],
        created_at: nowIso(),
      };
      this.findings.set(findingId, createdFinding);
      if (targetAsset) targetAsset.linked_findings += 1;
    }

    this.activities.unshift({
      id: ++this.nextId.activity,
      exploration_id: task.exploration_id,
      node_id: factId,
      worker: plan.worker,
      kind: 'plan',
      tool: plan.tool,
      is_error: false,
      summary: `round ${task.round_no} (${plan.model}): ${plan.intent_title}`,
      detail: `${plan.fact_summary} · receipt ${snapId}${createdFinding ? ` · logged candidate finding #${createdFinding.id}` : ''}`,
      input_tokens: plan.usage.inputTokens,
      output_tokens: plan.usage.outputTokens,
      cache_read_tokens: plan.usage.cachedTokens,
      created_at: nowIso(),
    });

    if (task.turbo) {
      for (const req of this.interceptRequests.values()) {
        if (req.task_id === task.id && req.status === 'pending') {
          req.status = 'allowed';
          req.decision_source = 'turbo';
          req.decided_by = 'turbo';
          req.decided_at = nowIso();
          req.reason = `${req.reason} (auto-approved by task turbo mode)`;
        }
      }
    }

    this.addLog(
      'info',
      'gemini',
      `task #${task.id} round ${task.round_no} planned by ${plan.model} (${plan.worker} -> ${targetLabel}, ${totalTokens} tokens)`
    );
    return { task, intentNode, factNode, asset: targetAsset ?? null, snapshotId: snapId, finding: createdFinding };
  }

  decideIntercept(id: number, decision: 'allowed' | 'denied', reason?: string) {
    const req = this.interceptRequests.get(id);
    if (!req) return null;
    req.status = decision;
    req.decision_source = 'human';
    req.decided_by = 'human';
    req.decided_at = nowIso();
    if (reason) req.reason = reason.toLowerCase();
    this.addLog(
      'info',
      'intercept',
      `operator ${decision} intercept #${id} (${req.tool_name}${req.target_key ? ` -> ${req.target_key}` : ''})`
    );
    return req;
  }

  createInterceptRule(input: Omit<InterceptRule, 'id' | 'created_at'>): InterceptRule {
    const id = ++this.nextId.rule;
    const rule: InterceptRule = {
      ...input,
      name: input.name.toLowerCase(),
      message: input.message.toLowerCase(),
      id,
      created_at: nowIso(),
    };
    this.interceptRules.set(id, rule);
    this.addLog('info', 'intercept', `created ${rule.action} rule #${id} (${rule.match_type}: ${rule.pattern})`);
    return rule;
  }

  createAsset(input: Partial<Asset> & { type: Asset['type'] }): Asset {
    const id = ++this.nextId.asset;
    const asset: Asset = {
      id,
      type: input.type,
      company_id: input.company_id ?? 1,
      company_source: 'explicit',
      task_ids: input.task_ids ?? [],
      domain: input.domain?.toLowerCase(),
      root_domain: (input.root_domain ?? input.domain)?.toLowerCase(),
      ip: input.ip,
      port: input.port,
      url: input.url?.toLowerCase(),
      method: input.method?.toLowerCase(),
      service_type: input.service_type,
      service_name: input.service_name?.toLowerCase(),
      status_code: input.status_code,
      page_title: input.page_title?.toLowerCase(),
      technologies: (input.technologies ?? []).map((t) => t.toLowerCase()),
      tested: false,
      linked_intents: 0,
      linked_findings: 0,
      last_seen: nowIso(),
    };
    this.assets.set(id, asset);
    this.addLog('info', 'assets', `added ${asset.type} asset #${id} (${asset.url || asset.domain || asset.ip})`);
    return asset;
  }

  updateFinding(
    id: number,
    patch: Partial<Pick<Finding, 'status' | 'report_state' | 'verification_status' | 'verification_note' | 'report'>>
  ) {
    const finding = this.findings.get(id);
    if (!finding) return null;
    if (patch.status) finding.status = patch.status as FindingStatus;
    if (patch.report_state) finding.report_state = patch.report_state;
    if (patch.verification_status) finding.verification_status = patch.verification_status;
    if (patch.verification_note !== undefined) finding.verification_note = patch.verification_note.toLowerCase();
    if (patch.report !== undefined) finding.report = patch.report.toLowerCase();
    this.addLog('info', 'findings', `updated finding #${id} (status=${finding.status}, report=${finding.report_state})`);
    return finding;
  }

  getFindingContext(id: number) {
    const finding = this.findings.get(id);
    if (!finding) return null;
    const snapshots = finding.traffic_snapshot_ids
      .map((sid) => this.traffic.get(sid))
      .filter((s): s is TrafficSnapshot => Boolean(s));
    const assets = finding.asset_ids
      .map((aid) => this.assets.get(aid))
      .filter((a): a is Asset => Boolean(a));
    return { finding, snapshots, assets };
  }

  applyGeminiTriage(
    id: number,
    triage: GeminiTriageResult,
    operatorNotes?: string,
    recordRetest = false
  ) {
    const finding = this.findings.get(id);
    if (!finding) return null;

    finding.severity = triage.severity;
    finding.verification_status = triage.verification_status;
    finding.poe_level = triage.poe_level;
    finding.status = triage.recommended_status;
    finding.verification_note = triage.verification_note;
    finding.confidence_rationale = triage.confidence_rationale;
    finding.counterevidence = triage.counterevidence;

    let retest: FindingRetest | null = null;
    if (recordRetest) {
      const retestId = ++this.nextId.retest;
      retest = {
        id: retestId,
        finding_id: id,
        status: 'completed',
        verdict: triage.retest_verdict,
        notes: (operatorNotes || `gemini retest evaluation (${triage.model})`).toLowerCase(),
        summary: triage.retest_summary,
        created_at: nowIso(),
        finished_at: nowIso(),
      };
      finding.retests.unshift(retest);
    }

    const tokens = triage.usage.inputTokens + triage.usage.outputTokens;
    this.addLog(
      'info',
      'gemini',
      `${recordRetest ? 'retested' : 'triaged'} finding #${id} via ${triage.model} (severity=${finding.severity}, poe=l${finding.poe_level}, status=${finding.status}, ${tokens} tokens)`
    );
    return { finding, retest };
  }

  applyGeminiReport(id: number, report: string, model: string, tokens: number) {
    const finding = this.findings.get(id);
    if (!finding) return null;
    finding.report = report;
    if (finding.report_state === 'none') {
      finding.report_state = 'submitted';
    }
    this.addLog(
      'info',
      'gemini',
      `generated markdown report for finding #${id} via ${model} (${tokens} tokens)`
    );
    return finding;
  }

  replayTraffic(snapshotId: string) {
    const orig = this.traffic.get(snapshotId);
    if (!orig) return null;
    const replayId = `snap_replay_${Date.now().toString(36)}`;
    const copy: TrafficSnapshot = {
      ...orig,
      id: replayId,
      source_traffic_id: `tr_replay_${Date.now().toString().slice(-5)}`,
      captured_at: nowIso(),
      source: 'replay',
      resp_head: `${orig.resp_head}\nx-artex-replayed-from: ${orig.id}`,
    };
    this.traffic.set(replayId, copy);
    this.addLog('info', 'traffic', `replayed captured exchange ${snapshotId} -> ${replayId} (${orig.method} ${orig.url})`);
    return copy;
  }

  createLLMProfile(input: Omit<LLMProfile, 'id' | 'created_at' | 'health'>): LLMProfile {
    const id = ++this.nextId.profile;
    if (input.is_default) {
      for (const p of this.llmProfiles.values()) p.is_default = false;
    }
    const profile: LLMProfile = {
      ...input,
      name: input.name.toLowerCase(),
      id,
      health: { status: 'healthy', fails: 0, trips: 0, last_error: '' },
      created_at: nowIso(),
    };
    this.llmProfiles.set(id, profile);
    this.addLog('info', 'llm', `added llm profile "${profile.name}" (${profile.format} / ${profile.model})`);
    return profile;
  }
}

export const store = new ArtexStore();
