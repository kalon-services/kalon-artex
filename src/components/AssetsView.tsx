import { useState } from 'react';
import { Globe, Plus, Trash2 } from 'lucide-react';
import type { Asset, AssetType, Company } from '../types.ts';

interface AssetsViewProps {
  companies: Company[];
  assets: Asset[];
  onCreateAsset: (input: {
    type: AssetType;
    domain?: string;
    url?: string;
    method?: string;
    ip?: string;
    company_id: number;
    technologies: string[];
  }) => Promise<void>;
  onDeleteAsset: (id: number) => Promise<void>;
}

export function AssetsView({
  companies,
  assets,
  onCreateAsset,
  onDeleteAsset,
}: AssetsViewProps) {
  const [type, setType] = useState<AssetType>('endpoint');
  const [target, setTarget] = useState('');
  const [method, setMethod] = useState('GET');
  const [companyId, setCompanyId] = useState<number>(companies[0]?.id ?? 1);
  const [techs, setTechs] = useState('');
  const [filterType, setFilterType] = useState<string>('all');

  const filtered = assets.filter((a) => filterType === 'all' || a.type === filterType);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!target.trim()) return;
    await onCreateAsset({
      type,
      url: type === 'endpoint' || type === 'service' ? target.trim() : undefined,
      domain: type === 'root_domain' || type === 'subdomain' ? target.trim() : undefined,
      ip: type === 'ip' ? target.trim() : undefined,
      method: type === 'endpoint' ? method : undefined,
      company_id: companyId,
      technologies: techs
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    });
    setTarget('');
    setTechs('');
  }

  return (
    <div className="space-y-4">
      {/* Companies & Scope */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {companies.map((c) => {
          const companyAssets = assets.filter((a) => a.company_id === c.id);
          const tested = companyAssets.filter((a) => a.tested).length;
          return (
            <div
              key={c.id}
              className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-zinc-100">{c.name}</h3>
                <span className="font-mono text-xs text-emerald-400">
                  {tested}/{companyAssets.length} tested
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {c.scope_rules.map((r, i) => (
                  <span
                    key={i}
                    className="rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-300"
                  >
                    {r.kind}: {r.raw}
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Add Asset Form */}
      <form
        onSubmit={handleSubmit}
        className="grid grid-cols-1 gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 sm:grid-cols-12"
      >
        <select
          value={type}
          onChange={(e) => setType(e.target.value as AssetType)}
          className="rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 sm:col-span-2"
        >
          <option value="root_domain">root_domain</option>
          <option value="subdomain">subdomain</option>
          <option value="ip">ip</option>
          <option value="service">service</option>
          <option value="endpoint">endpoint</option>
        </select>
        {type === 'endpoint' && (
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value)}
            className="rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 font-mono text-xs text-zinc-100 sm:col-span-1"
          >
            <option value="GET">get</option>
            <option value="POST">post</option>
            <option value="PUT">put</option>
            <option value="DELETE">delete</option>
          </select>
        )}
        <input
          type="text"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          placeholder={
            type === 'endpoint' || type === 'service'
              ? 'https://api.meridianfin.example/v2/health'
              : type === 'ip'
                ? '198.51.100.40'
                : 'sub.meridianfin.example'
          }
          className={`rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-zinc-100 ${
            type === 'endpoint' ? 'sm:col-span-4' : 'sm:col-span-5'
          }`}
        />
        <select
          value={companyId}
          onChange={(e) => setCompanyId(Number(e.target.value))}
          className="rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 sm:col-span-2"
        >
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={techs}
          onChange={(e) => setTechs(e.target.value)}
          placeholder="tech (comma-separated)"
          className="rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 sm:col-span-2"
        />
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1 rounded bg-violet-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-500 sm:col-span-1"
        >
          <Plus className="h-3.5 w-3.5" />
          add
        </button>
      </form>

      {/* Asset Table */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-zinc-100">
              shared asset graph ({filtered.length})
            </h2>
          </div>
          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            className="rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-200"
          >
            <option value="all">all types</option>
            <option value="root_domain">root_domain</option>
            <option value="subdomain">subdomain</option>
            <option value="ip">ip</option>
            <option value="service">service</option>
            <option value="endpoint">endpoint</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800 font-mono text-[11px] text-zinc-500">
              <tr>
                <th className="py-2 pr-3">id</th>
                <th className="py-2 pr-3">type</th>
                <th className="py-2 pr-3">asset</th>
                <th className="py-2 pr-3">coverage</th>
                <th className="py-2 pr-3">technologies</th>
                <th className="py-2 pr-3 text-right">links</th>
                <th className="py-2 text-right"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {filtered.map((a) => (
                <tr key={a.id} className="hover:bg-zinc-950/50">
                  <td className="py-2.5 pr-3 font-mono text-zinc-500">#{a.id}</td>
                  <td className="py-2.5 pr-3 font-mono text-violet-300">{a.type}</td>
                  <td className="py-2.5 pr-3 font-mono text-zinc-200">
                    {a.method ? `${a.method.toLowerCase()} ` : ''}
                    {a.url || a.domain || a.ip}
                  </td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                        a.tested
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {a.tested ? 'tested' : 'untested'}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3">
                    <div className="flex flex-wrap gap-1">
                      {a.technologies.map((t) => (
                        <span
                          key={t}
                          className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono text-zinc-400">
                    {a.linked_intents}i / {a.linked_findings}f
                  </td>
                  <td className="py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => onDeleteAsset(a.id)}
                      className="text-zinc-500 hover:text-rose-400"
                      title="delete asset"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
