/**
 * Destinos da publicação com 1 clique — PURO (navegador): nomes na interface, montar um alvo do `publish.json` a partir
 * do que a pessoa escreveu, os endereços do GitHub com o formulário PREENCHIDO, validade do token ("vence em N dias") e
 * as linhas do resumo da confirmação (o DESTINO primeiro — F7_DESENHO §3).
 *
 * As regras do `publish.json` (regex, `siteUrl`) são as do `@vnbobo/deploy` (`publish-file.ts`, puro): uma fonte só.
 * O servidor valida de novo ao gravar.
 */
import {
  DEPLOY_CONFIG,
  CLOUDFLARE_SCRIPT_RE,
  DOMAIN_RE,
  GITHUB_OWNER_RE,
  GITHUB_REPO_RE,
  TARGET_ID_RE,
  VERCEL_PROJECT_RE,
  formatSize,
  type AccountKey,
  type CredentialMeta,
  type DeployTarget,
  type HostId,
  type PlanSummary,
  type PublishFile,
  type TargetKind,
} from '@vnbobo/deploy/browser';
import { FOLDER_DESTINATION, type DeploySettings } from './protocol.ts';

export { formatSize };

/** Um destino do menu "Publicar em…" (a ordem do menu do plano). */
export interface DestinationChoice {
  readonly id: TargetKind | typeof FOLDER_DESTINATION;
  /** "No GitHub Pages", "Arquivo .zip"… */
  readonly label: string;
  /** Uma frase do que acontece. */
  readonly hint: string;
}

/** As dicas cabem numa linha do menu (telas de notebook: o menu inteiro na janela). */
export const DESTINATIONS: readonly DestinationChoice[] = [
  {
    id: 'github-pages',
    label: 'No GitHub Pages',
    hint: 'Grátis; o repositório fica PÚBLICO. <usuário>.github.io/<jogo>',
  },
  {
    id: 'cloudflare-workers',
    label: 'No Cloudflare',
    hint: 'Grátis, sem repositório. <jogo>.<seu-subdomínio>.workers.dev',
  },
  { id: 'vercel', label: 'Na Vercel', hint: 'Grátis até 100 MB por site. <jogo>.vercel.app' },
  {
    id: 'itch-zip',
    label: 'Pacote para o itch.io',
    hint: 'O .zip conferido com as regras do itch.io, para enviar lá.',
  },
  { id: 'zip', label: 'Arquivo .zip', hint: 'O site num .zip para mandar ou subir onde quiser.' },
  { id: FOLDER_DESTINATION, label: 'Só gerar a pasta', hint: 'O site numa pasta deste computador (nada sai daqui).' },
];

/** Nome curto do destino ("GitHub Pages", "Cloudflare"…). */
export const KIND_LABEL: Readonly<Record<TargetKind, string>> = {
  'github-pages': 'GitHub Pages',
  'cloudflare-workers': 'Cloudflare',
  vercel: 'Vercel',
  'itch-zip': 'Pacote para o itch.io',
  zip: 'Arquivo .zip',
};

export const HOST_LABEL: Readonly<Record<HostId, string>> = {
  github: 'GitHub',
  cloudflare: 'Cloudflare',
  vercel: 'Vercel',
};

/** Hospedagem de cada tipo com conta (itch e .zip são locais). */
export const HOST_OF: Readonly<Partial<Record<TargetKind, HostId>>> = {
  'github-pages': 'github',
  'cloudflare-workers': 'cloudflare',
  vercel: 'vercel',
};

/** Id padrão de cada tipo de alvo no `publish.json` (um por tipo; nomes curtos do desenho). */
export const TARGET_ID: Readonly<Record<TargetKind, string>> = {
  'github-pages': 'gh',
  'cloudflare-workers': 'cf',
  vercel: 'vc',
  'itch-zip': 'itch',
  zip: 'zip',
};

/** A branch que o VNbobo usa quando nada foi escolhido — não aparece no resumo (jargão para quem não programa). */
export const DEFAULT_BRANCH = 'main';

/** Endereço padrão do GitHub Pages (`<dono>.github.io/<repo>/`, ou o domínio próprio). = `defaultPagesUrl` do D1. */
export function pagesUrl(owner: string, repo: string, cname?: string | null): string {
  if (cname) return `https://${cname}/`;
  const host = `${owner.toLowerCase()}.github.io`;
  return repo.toLowerCase() === host ? `https://${host}/` : `https://${host}/${repo}/`;
}

/** Nome sugerido para o repositório/script/projeto a partir do id do projeto (minúsculas, `-`). */
export function suggestedName(projectId: string): string {
  const s = projectId
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return s || 'meu-jogo';
}

/** "1. Criar o repositório": `github.com/new` com nome, descrição e "Public" preenchidos (a pessoa cria). */
export function githubNewRepoUrl(name: string, title: string): string {
  const q = new URLSearchParams({ name, description: title.slice(0, 300), visibility: 'public' });
  return `https://github.com/new?${q.toString()}`;
}

/** Validade sugerida do token (dias) — o formulário aceita de 1 a 366. */
export const TOKEN_DAYS = 90;

/**
 * "2. Criar o token": o formulário do token FINE-GRAINED preenchido por URL — nome (≤ 40), descrição, dono, validade,
 * Contents e Pages: write (conferido na documentação "Pre-filling fine-grained personal access token details using URL
 * parameters", 19/10/2026). A escolha do repositório NÃO é preenchível: o passo diz "Only select repositories".
 */
export function githubTokenUrl(owner: string, repo: string): string {
  const name = `VNbobo - ${repo}`.slice(0, 40);
  const q = new URLSearchParams({
    name,
    description: `Publicar o jogo ${repo} pelo VNbobo (só este repositório).`,
    target_name: owner,
    expires_in: String(TOKEN_DAYS),
    contents: 'write',
    pages: 'write',
  });
  return `https://github.com/settings/personal-access-tokens/new?${q.toString()}`;
}

/** Onde criar o token em cada hospedagem (Cloudflare e Vercel não preenchem por URL). */
export const TOKEN_PAGE: Readonly<Record<'cloudflare' | 'vercel', string>> = {
  cloudflare: 'https://dash.cloudflare.com/profile/api-tokens',
  vercel: 'https://vercel.com/account/settings/tokens',
};

/** Texto do que o token alcança — dito na tela (PLANO_F7, D2). */
export const TOKEN_SCOPE_TEXT: Readonly<Record<HostId, string>> = {
  github:
    'O token vale só para o repositório escolhido (Repository access › Only select repositories), com Contents e Pages: Read and write.',
  cloudflare:
    'Permissão pedida: Workers Scripts: Edit — ela vale para a conta inteira na Cloudflare (todos os seus Workers).',
  vercel: 'Este token vale para a sua conta inteira na Vercel (todos os seus projetos).',
};

/** Validade de uma conta: dias que faltam e se já é hora de avisar (14 dias). */
export function expiryOf(
  meta: Pick<CredentialMeta, 'expiresAt'>,
  now: number,
): { readonly days: number | null; readonly warn: boolean; readonly expired: boolean; readonly text: string } {
  if (!meta.expiresAt) return { days: null, warn: false, expired: false, text: 'sem data de validade informada' };
  const t = Date.parse(meta.expiresAt);
  if (Number.isNaN(t)) return { days: null, warn: false, expired: false, text: 'validade desconhecida' };
  const days = Math.ceil((t - now) / 86_400_000);
  const date = new Date(t).toLocaleDateString('pt-BR');
  if (days <= 0) return { days, warn: true, expired: true, text: `venceu em ${date} — crie um token novo` };
  return {
    days,
    warn: days <= DEPLOY_CONFIG.tokenExpiryWarnDays,
    expired: false,
    text: `vence em ${days} ${days === 1 ? 'dia' : 'dias'} (${date})`,
  };
}

/** A conta de um alvo nesta máquina (GitHub sem diferenciar maiúsculas). */
export function accountFor(target: DeployTarget, accounts: readonly CredentialMeta[]): CredentialMeta | null {
  if (!('account' in target)) return null;
  const want = target.account.toLowerCase();
  return accounts.find((a) => a.account.toLowerCase() === want) ?? null;
}

/** Destino lembrado do projeto: o `default` do `publish.json`, ou "Só gerar a pasta". */
export function rememberedDestination(settings: DeploySettings | null): string {
  const file = settings?.file;
  if (file?.default && file.targets.some((t) => t.id === file.default)) return file.default;
  return FOLDER_DESTINATION;
}

/** Um alvo do `publish.json` está pronto NESTE PC? (Conta com token no cofre daqui, quando precisa.) */
export function targetReady(target: DeployTarget, settings: DeploySettings): boolean {
  return !HOST_OF[target.kind] || accountFor(target, settings.accounts) !== null;
}

/** O que a pessoa preencheu para montar um alvo. */
export interface TargetForm {
  readonly kind: TargetKind;
  readonly account?: string;
  readonly owner?: string;
  readonly repo?: string;
  readonly branch?: string;
  /** Domínio próprio (GitHub Pages). */
  readonly cname?: string;
  readonly history?: 'current-only' | 'keep';
  readonly script?: string;
  readonly project?: string;
  /** itch.io: página do jogo (só para o link). */
  readonly page?: string;
}

/** Monta o alvo do `publish.json` (ou diz o que falta, em pt-BR). */
export function buildTarget(form: TargetForm): { target: DeployTarget } | { error: string } {
  const id = TARGET_ID[form.kind];
  if (!TARGET_ID_RE.test(id)) return { error: 'Destino inválido.' };
  switch (form.kind) {
    case 'github-pages': {
      const owner = form.owner?.trim() ?? '';
      const repo = form.repo?.trim() ?? '';
      if (!GITHUB_OWNER_RE.test(owner)) return { error: 'Escreva o seu usuário (ou organização) do GitHub.' };
      if (!GITHUB_REPO_RE.test(repo)) return { error: 'Escreva o nome do repositório (letras, números, - e _).' };
      const cname = form.cname?.trim().toLowerCase() || null;
      if (cname && !DOMAIN_RE.test(cname))
        return { error: 'O domínio próprio parece errado (ex.: jogos.exemplo.com).' };
      const account = (form.account ?? `github:${owner}/${repo}`) as AccountKey;
      return {
        target: {
          id,
          kind: 'github-pages',
          account,
          owner,
          repo,
          branch: form.branch?.trim() || DEFAULT_BRANCH,
          mode: 'branch',
          history: form.history ?? 'current-only',
          siteUrl: pagesUrl(owner, repo, cname),
          cname,
        },
      };
    }
    case 'cloudflare-workers': {
      const script = form.script?.trim() ?? '';
      if (!form.account?.startsWith('cloudflare:')) return { error: 'Conecte a conta da Cloudflare primeiro.' };
      if (!CLOUDFLARE_SCRIPT_RE.test(script))
        return { error: 'Escreva o nome do site (letras minúsculas, números e -).' };
      return { target: { id, kind: 'cloudflare-workers', account: form.account as AccountKey, script } };
    }
    case 'vercel': {
      const project = form.project?.trim() ?? '';
      if (!form.account?.startsWith('vercel:')) return { error: 'Conecte a conta da Vercel primeiro.' };
      if (!VERCEL_PROJECT_RE.test(project))
        return { error: 'Escreva o nome do projeto (letras minúsculas, números, - e .).' };
      return { target: { id, kind: 'vercel', account: form.account as AccountKey, project } };
    }
    case 'itch-zip': {
      const page = form.page?.trim();
      if (page && !/^https:\/\/[A-Za-z0-9-]+\.itch\.io\/[A-Za-z0-9_-]+\/?$/.test(page))
        return { error: 'A página do jogo no itch.io parece errada (ex.: https://voce.itch.io/meu-jogo).' };
      return { target: { id, kind: 'itch-zip', ...(page ? { page } : {}) } };
    }
    case 'zip':
      return { target: { id, kind: 'zip' } };
  }
}

/** O `publish.json` com o alvo trocado/acrescentado e (opcional) como destino lembrado. */
export function withTarget(file: PublishFile | null, target: DeployTarget, makeDefault: boolean): PublishFile {
  const base: PublishFile = file ?? { version: 1, hideFromSearch: true, targets: [] };
  const old = base.targets.find((t) => t.id === target.id);
  // o registro do que foi ao ar só vale se o alvo é o MESMO (mesmo tipo e lugar); o servidor confere de novo
  const same = old && JSON.stringify({ ...old, last: undefined }) === JSON.stringify({ ...target, last: undefined });
  const next = same && old?.last ? { ...target, last: old.last } : target;
  const targets = old ? base.targets.map((t) => (t.id === target.id ? next : t)) : [...base.targets, next];
  return { ...base, targets, ...(makeDefault ? { default: target.id } : {}) };
}

/** O `publish.json` com o destino lembrado trocado ("Só gerar a pasta" = sem `default`). */
export function withDefault(file: PublishFile, destination: string): PublishFile {
  const { default: _old, ...rest } = file;
  return destination === FOLDER_DESTINATION ? rest : { ...rest, default: destination };
}

/** O `publish.json` com o "Esconder dos buscadores". */
export function withHideFromSearch(file: PublishFile | null, hide: boolean): PublishFile {
  return { ...(file ?? { version: 1, targets: [] }), hideFromSearch: hide };
}

/** Uma linha do resumo: rótulo + valor, e se é de atenção. */
export interface SummaryLine {
  readonly label: string;
  readonly value: string;
  readonly strong?: boolean;
  /** Os nomes por trás de um valor resumido (ex.: quais arquivos ficam fora) — num "Detalhes" fechado. */
  readonly details?: readonly string[];
}

/**
 * O DESTINO numa frase ("GitHub Pages · conta fulano · repositório fulano/jogo"); a branch só quando NÃO é a padrão
 * ("… (branch gh-pages)").
 */
export function destinationText(s: PlanSummary): string {
  const d = s.destination;
  if (d.host === 'local') return `${KIND_LABEL[d.kind]}${d.outFile ? ` em ${d.outFile}` : ''}`;
  const branch = d.branch && d.branch !== DEFAULT_BRANCH ? ` (branch ${d.branch})` : '';
  return [
    KIND_LABEL[d.kind],
    d.login || d.accountId ? `conta ${d.login ?? d.accountId}` : null,
    d.owner && d.repo ? `repositório ${d.owner}/${d.repo}${branch}` : null,
    d.script ? `site ${d.script}` : null,
    d.project ? `projeto ${d.project}` : null,
  ]
    .filter((x): x is string => Boolean(x))
    .join(' · ');
}

/**
 * As linhas da janela de confirmação — os campos do resumo (F7_DESENHO §3), o DESTINO primeiro. Os avisos da
 * hospedagem (repositório PÚBLICO, "o repositório guarda só esta versão", direitos, site público com repositório
 * privado, limites, token da conta inteira…) vêm do `@vnbobo/deploy` em `summary.warnings` e aparecem logo abaixo.
 */
export function summaryLines(s: PlanSummary): SummaryLine[] {
  const local = s.destination.host === 'local';
  const lines: SummaryLine[] = [{ label: 'Destino', value: destinationText(s), strong: true }];
  if (s.siteUrl) lines.push({ label: 'Endereço', value: s.siteUrl });
  if (!local)
    lines.push({
      label: 'Esconder dos buscadores',
      value: s.hideFromSearch ? 'ligado (o site não aparece no Google)' : 'DESLIGADO (o site pode aparecer no Google)',
    });
  lines.push({
    label: 'Arquivos',
    value: `${s.files.new} novo(s), ${s.files.changed} alterado(s), ${s.files.removed} removido(s), ${s.files.kept} igual(is)`,
  });
  lines.push(
    local
      ? { label: 'Tamanho', value: formatSize(s.bytesTotal) }
      : { label: 'Na rede', value: `${formatSize(s.bytesOnWire)} (o site inteiro: ${formatSize(s.bytesTotal)})` },
  );
  if (s.foreign.files)
    lines.push({
      label: 'Atenção',
      value: `o destino tem ${s.foreign.files} arquivo(s) que não são de um jogo do VNbobo — serão substituídos`,
      strong: true,
    });
  if (s.excluded.length) lines.push(excludedLine(s, local));
  return lines;
}

/**
 * "Fica fora do envio" em palavras ("3 arquivos de instruções e configuração que o GitHub Pages não usa"); os nomes
 * (`.github/workflows/deploy.yml`, `PUBLICAR.md`…) só nos detalhes.
 */
function excludedLine(s: PlanSummary, local: boolean): SummaryLine {
  const n = s.excluded.length;
  const files = `${n.toLocaleString('pt-BR')} ${n === 1 ? 'arquivo' : 'arquivos'}`;
  const host: Readonly<Record<TargetKind, string>> = {
    'github-pages': 'o GitHub Pages',
    'cloudflare-workers': 'a Cloudflare',
    vercel: 'a Vercel',
    'itch-zip': 'o itch.io',
    zip: 'o .zip',
  };
  const value = local
    ? `${files} que o pacote não precisa levar`
    : `${files} de instruções e configuração que ${host[s.destination.kind]} não usa`;
  return { label: 'Fica fora do envio', value, details: [...s.excluded] };
}

/** A publicação mais recente NA INTERNET (com endereço) do `publish.json` — `null` = nunca publicado. */
export function latestPublished(
  file: PublishFile | null,
): { target: DeployTarget; siteUrl: string; at: string } | null {
  let best: { target: DeployTarget; siteUrl: string; at: string } | null = null;
  for (const t of file?.targets ?? []) {
    if (!t.last || !t.siteUrl || t.kind === 'zip' || t.kind === 'itch-zip') continue;
    if (!best || Date.parse(t.last.at) > Date.parse(best.at)) best = { target: t, siteUrl: t.siteUrl, at: t.last.at };
  }
  return best;
}
