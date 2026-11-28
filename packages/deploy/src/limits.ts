/**
 * `@vnbobo/deploy/limits` — limites das hospedagens num lugar só (PLANO_F7 §0 "Limites externos", F7_DESENHO §4–§8).
 * PURO (`tsconfig.src.json`): o editor (navegador) e a CLI importam daqui.
 *
 * Os limites MUDAM com o tempo: quem usa um número confere na fonte e atualiza `checkedAt`. Unidades: como a página
 * da hospedagem escreve; quando ela diz só "MB"/"GB", aqui vale a base 1000 (a MENOR das duas leituras — recusa um
 * pouco antes, nunca depois).
 *
 * Primeira versão: S0 (arquiteto da F7, 17/10/2026), só os DADOS. D1 (17/10/2026): `checkTargetLimits` (a conferência
 * de um site contra os limites de um alvo, aviso a partir de `LIMIT_WARN_FRACTION`, usada pelo `planDeploy` e pelo
 * pacote do itch.io), `formatSize` e o passo a passo do itch.io (`ITCH_GUIDE`). W15 (G8 do PLANO_F7 §2.2, arquiteto do
 * editor da F7): o passo a passo "Colocar na internet" ARRASTANDO a pasta (`HOSTS`, `checkHosts`, `recommendedHost`,
 * `siteStats`, `formatBytes` — E13, antes em `editor/src/publish/limits.ts`) mora aqui também, com a data da conferência
 * dele (`DRAG_HOSTS_CHECKED_AT`): os limites das hospedagens ficam num lugar só.
 */
import type { PlanWarning, SiteFile, TargetKind } from './types.ts';

export type { SiteFile } from './types.ts';

export const MB = 1000 * 1000;
export const MIB = 1024 * 1024;
export const GB = 1000 * MB;

/** Data em que os números abaixo foram conferidos nas páginas oficiais (PLANO_F7 §0). */
export const LIMITS_CHECKED_AT = '2026-10-17';

/** Perto do limite a partir de 90 % (F7_DESENHO §4: "aviso do ./limits a 90 %"). */
export const LIMIT_WARN_FRACTION = 0.9;

/** Limites que mudam o desenho de um alvo. Ausente = sem limite conhecido. */
export interface TargetLimits {
  readonly kind: TargetKind;
  /** Arquivos por implantação/pacote. */
  readonly maxFiles?: number;
  /** Bytes de UM arquivo (recusa antes de enviar). */
  readonly maxFileBytes?: number;
  /** Bytes do site/implantação inteira (enviados ou descompactados, conforme a hospedagem). */
  readonly maxTotalBytes?: number;
  /** Bytes de um envio (push) inteiro. */
  readonly maxPushBytes?: number;
  /** Caracteres do caminho de um arquivo. */
  readonly maxPathLength?: number;
  /** Dois caminhos que só diferem em maiúsculas/minúsculas são recusados. */
  readonly caseInsensitiveNames?: boolean;
  /** Exige `index.html` na raiz do pacote. */
  readonly requiresRootIndex?: boolean;
  /** O que o número significa e o que fazer quando estoura (pt-BR, para a tela). */
  readonly notes: readonly string[];
  readonly sources: readonly string[];
  readonly checkedAt: string;
}

export const TARGET_LIMITS: Readonly<Record<TargetKind, TargetLimits>> = {
  'github-pages': {
    kind: 'github-pages',
    maxFileBytes: 100 * MB,
    maxTotalBytes: 1 * GB,
    maxPushBytes: 2 * GB,
    notes: [
      'Site publicado de até 1 GB; repositório recomendado de até 1 GB.',
      'Arquivo de até 100 MB (o git recusa acima disso).',
      'GitHub Pages grátis só em repositório PÚBLICO.',
    ],
    sources: [
      'https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits',
      'https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api',
    ],
    checkedAt: LIMITS_CHECKED_AT,
  },
  'cloudflare-workers': {
    kind: 'cloudflare-workers',
    maxFiles: 20_000,
    maxFileBytes: 25 * MIB,
    notes: [
      'Workers com arquivos estáticos: até 20.000 arquivos e 25 MiB por arquivo.',
      'O endereço é <nome>.<subdomínio>.workers.dev (o subdomínio é criado uma vez no painel).',
    ],
    sources: [
      'https://developers.cloudflare.com/workers/static-assets/direct-upload/',
      'https://developers.cloudflare.com/pages/platform/limits/',
    ],
    checkedAt: LIMITS_CHECKED_AT,
  },
  vercel: {
    kind: 'vercel',
    maxFiles: 15_000,
    maxTotalBytes: 100 * MB,
    notes: [
      'Plano Hobby: até 100 MB de arquivos enviados por implantação (sites maiores: GitHub Pages ou Cloudflare).',
      'O token da Vercel vale para a conta inteira.',
    ],
    sources: ['https://vercel.com/docs/limits'],
    checkedAt: LIMITS_CHECKED_AT,
  },
  'itch-zip': {
    kind: 'itch-zip',
    maxFiles: 1000,
    maxTotalBytes: 500 * MB,
    maxFileBytes: 200 * MB,
    maxPathLength: 240,
    caseInsensitiveNames: true,
    requiresRootIndex: true,
    notes: [
      'Zip com até 1.000 arquivos, 500 MB descompactado e 200 MB por arquivo.',
      'Caminho de até 240 caracteres; nomes distintos mesmo sem diferenciar maiúsculas; index.html na raiz.',
    ],
    sources: ['https://itch.io/docs/creators/html5'],
    checkedAt: LIMITS_CHECKED_AT,
  },
  zip: {
    kind: 'zip',
    notes: ['Arquivo .zip para enviar à mão (sem limite próprio).'],
    sources: [],
    checkedAt: LIMITS_CHECKED_AT,
  },
};

/** Limites de REQUISIÇÕES (não de tamanho) que mudam o desenho do envio (PLANO_F7 §0, §6). */
export const RATE_LIMITS = {
  github: {
    /** Limite secundário: requisições que CRIAM conteúdo (a API de blobs gastaria 1 por arquivo — por isso o git). */
    contentCreatingPerMinute: 80,
    contentCreatingPerHour: 500,
    /** Com token pessoal. */
    requestsPerHour: 5000,
    /** Modo "a partir de branch": limite SUAVE. */
    pagesBuildsPerHour: 10,
    /** A implantação do Pages estoura em 10 min. */
    pagesDeployTimeoutMs: 10 * 60_000,
    /** Banda (suave). */
    pagesBandwidthPerMonthBytes: 100 * GB,
  },
  vercel: {
    deploymentsPerDay: 100,
    fileUploadsPerDay: 5000,
  },
  cloudflare: {
    /** O `jwt` da sessão de envio de estáticos vale 1 h (F7_DESENHO §6). */
    uploadSessionTtlMs: 60 * 60_000,
  },
} as const;

/** "12,3 MB" (base 1000, como as páginas das hospedagens; pt-BR). */
export function formatSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'] as const;
  let v = bytes / 1000;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  const digits = v >= 100 ? 0 : 1;
  return `${v.toFixed(digits).replace('.', ',')} ${units[i]}`;
}

/** Resultado da conferência: avisos (perto do limite) e RECUSAS (passou do limite: nada é enviado). */
export interface LimitCheck {
  readonly warnings: readonly PlanWarning[];
  /** Frases pt-BR do que passou do limite; vazio = pode enviar. */
  readonly refusals: readonly string[];
}

export interface LimitCheckOptions {
  /** Bytes de UM envio (o pack do git), quando o alvo tem `maxPushBytes`. */
  readonly pushBytes?: number;
}

/**
 * Confere os arquivos que vão ficar no alvo contra `TARGET_LIMITS[kind]`: arquivos, bytes por arquivo, total, envio,
 * caminho, nomes que só diferem em maiúsculas e `index.html` na raiz. Aviso a partir de `LIMIT_WARN_FRACTION`.
 */
export function checkTargetLimits(
  kind: TargetKind,
  files: readonly { readonly path: string; readonly size: number }[],
  options: LimitCheckOptions = {},
): LimitCheck {
  const lim = TARGET_LIMITS[kind];
  const warnings: PlanWarning[] = [];
  const refusals: string[] = [];
  const near = (code: 'limit.near', message: string): void => void warnings.push({ code, message });
  const name = (
    {
      'github-pages': 'o GitHub Pages',
      'cloudflare-workers': 'a Cloudflare',
      vercel: 'a Vercel (plano grátis)',
      'itch-zip': 'o itch.io',
      zip: 'o .zip',
    } as const
  )[kind];
  const total = files.reduce((s, f) => s + f.size, 0);
  const measure = (value: number, max: number | undefined, over: string, close: string): void => {
    if (max === undefined) return;
    if (value > max) refusals.push(over);
    else if (value >= max * LIMIT_WARN_FRACTION) near('limit.near', close);
  };
  measure(
    files.length,
    lim.maxFiles,
    `O site tem ${files.length} arquivos e ${name} aceita até ${lim.maxFiles}.`,
    `O site tem ${files.length} arquivos, perto do limite de ${lim.maxFiles} d${name.slice(1)}.`,
  );
  measure(
    total,
    lim.maxTotalBytes,
    `O site tem ${formatSize(total)} e ${name} aceita até ${formatSize(lim.maxTotalBytes ?? 0)}.`,
    `O site tem ${formatSize(total)}, perto do limite de ${formatSize(lim.maxTotalBytes ?? 0)} d${name.slice(1)}.`,
  );
  if (options.pushBytes !== undefined)
    measure(
      options.pushBytes,
      lim.maxPushBytes,
      `O envio tem ${formatSize(options.pushBytes)} e ${name} aceita até ${formatSize(lim.maxPushBytes ?? 0)} por envio.`,
      `O envio tem ${formatSize(options.pushBytes)}, perto do limite de ${formatSize(lim.maxPushBytes ?? 0)} por envio.`,
    );
  if (lim.maxFileBytes !== undefined) {
    const big = files.filter((f) => f.size > (lim.maxFileBytes ?? Infinity));
    for (const f of big.slice(0, 5))
      refusals.push(
        `O arquivo ${f.path} tem ${formatSize(f.size)} e ${name} aceita até ${formatSize(lim.maxFileBytes)} por arquivo.`,
      );
    if (big.length > 5) refusals.push(`… e mais ${big.length - 5} arquivos grandes demais.`);
  }
  if (lim.maxPathLength !== undefined) {
    const long = files.filter((f) => f.path.length > (lim.maxPathLength ?? Infinity));
    for (const f of long.slice(0, 5))
      refusals.push(`O caminho ${f.path} tem ${f.path.length} caracteres e ${name} aceita até ${lim.maxPathLength}.`);
  }
  if (lim.caseInsensitiveNames) {
    const seen = new Map<string, string>();
    for (const f of files) {
      const k = f.path.toLowerCase();
      const other = seen.get(k);
      if (other !== undefined)
        refusals.push(`${other} e ${f.path} só diferem em maiúsculas — ${name} trata como o mesmo arquivo.`);
      else seen.set(k, f.path);
    }
  }
  if (lim.requiresRootIndex && !files.some((f) => f.path === 'index.html'))
    refusals.push(`Falta o index.html na raiz — ${name} precisa dele para abrir o jogo.`);
  return { warnings, refusals };
}

/** Passo a passo do itch.io (F7_DESENHO §8), mostrado com o pacote. */
export const ITCH_GUIDE: readonly string[] = [
  'No itch.io: Upload new project › Kind of project: HTML.',
  'Uploads: envie o arquivo .zip e marque "This file will be played in the browser".',
  'Embed options: Viewport 960 × 540 · Mobile friendly · Orientation: Landscape · Fullscreen button.',
  'Deixe desmarcado "Automatically start on page load".',
  'Dentro do itch.io o jogo roda num quadro de outro endereço: instalar como app não vale lá, e os saves ficam no navegador de cada jogador.',
];

// ---------------------------------------------------------------------------------------------------------------------
// "Colocar na internet" ARRASTANDO a pasta do site (E13; DECISOES #2 — site estático genérico). Veio de
// `editor/src/publish/limits.ts` na W15 (G8): o passo a passo da janela do Publicar ("Só gerar a pasta") e a
// conferência do site gerado contra os limites de cada hospedagem (número de arquivos, tamanho de cada arquivo, total).
//
// Conferidos nas páginas oficiais em 15/10/2026 (`DRAG_HOSTS_CHECKED_AT`; mudam com o tempo — quem mexer confere de
// novo e troca a data; a W15 só MUDOU o lugar, sem rede):
// - Cloudflare Pages, upload direto pelo painel: até 1.000 arquivos, 25 MiB por arquivo; aceita a pasta OU um .zip
//   (developers.cloudflare.com/pages/get-started/direct-upload).
// - Netlify Drop: "funciona melhor" com menos de 50 MB no total e arquivos de até 10 MB (acima disso o envio pode
//   travar — recomendação, não limite fixo; netlify.com/knowledge-base); aceita a pasta OU um .zip, e sem entrar na
//   conta o endereço fica protegido por senha temporária até ser reivindicado
//   (docs.netlify.com/start/quickstarts/netlify-drop-quickstart) — o passo a passo manda entrar ANTES de arrastar.
// - Vercel Drop (vercel.com/drop): aceita pasta ou .zip; a Vercel não publica limites.
// - GitHub (envio pelo site, para o GitHub Pages): até 100 arquivos por envio e 25 MiB por arquivo
//   (docs.github.com, "Adding a file to a repository"); site publicado de até 1 GB (limites do Pages).
// Medido em 13/10 (PLANO_F4 E13): `local/dist/jantar` = 532 arquivos/31 MB, `subteste` = 979/169 MB, `salve` = 174/13 MB.
// ---------------------------------------------------------------------------------------------------------------------

/** Data em que os limites das hospedagens de ARRASTAR a pasta (`HOSTS`) foram conferidos nas páginas oficiais. */
export const DRAG_HOSTS_CHECKED_AT = '2026-10-15';

/** Uma hospedagem onde se publica ARRASTANDO a pasta do site (ou o .zip). */
export interface HostInfo {
  readonly id: 'cloudflare' | 'netlify' | 'vercel' | 'github';
  readonly name: string;
  /** Onde começar. */
  readonly url: string;
  /** Endereço que o site ganha. */
  readonly address: string;
  /** Máximo de arquivos num envio (`perUpload`: pode mandar em vários envios). */
  readonly maxFiles?: number;
  readonly perUpload?: number;
  readonly maxFileBytes?: number;
  readonly maxTotalBytes?: number;
  /** Os limites são RECOMENDAÇÃO (o envio pode travar), não recusa. */
  readonly soft?: boolean;
  /** A hospedagem não publica limites (não é recomendada no lugar de uma que diz os seus). */
  readonly unpublished?: boolean;
  readonly acceptsZip: boolean;
  /** Passo a passo (pt-BR; nomes dos botões como aparecem no site, em inglês quando é o caso). */
  readonly steps: readonly string[];
  readonly note?: string;
  /** Data da conferência dos números acima (`DRAG_HOSTS_CHECKED_AT`). */
  readonly checkedAt: string;
}

export const HOSTS: readonly HostInfo[] = [
  {
    id: 'cloudflare',
    name: 'Cloudflare Pages (upload direto)',
    url: 'https://dash.cloudflare.com/',
    address: '<nome-do-projeto>.pages.dev',
    maxFiles: 1000,
    maxFileBytes: 25 * MIB,
    acceptsZip: true,
    steps: [
      'Entre em dash.cloudflare.com (a conta é grátis).',
      'Abra "Workers & Pages" › "Create application" › "Get started" › "Drag and drop your files".',
      'Dê um nome ao projeto (o endereço vira <nome>.pages.dev) e arraste a PASTA do site (ou o .zip exportado).',
      'Clique em "Deploy site". Para atualizar depois: no projeto, "Create deployment" e arraste a pasta nova.',
    ],
    checkedAt: DRAG_HOSTS_CHECKED_AT,
  },
  {
    id: 'netlify',
    name: 'Netlify Drop',
    url: 'https://app.netlify.com/drop',
    address: 'um endereço .netlify.app (crie uma conta para guardar o site)',
    maxFileBytes: 10 * MB,
    maxTotalBytes: 50 * MB,
    soft: true,
    acceptsZip: true,
    steps: [
      'Entre (ou crie a conta grátis) em app.netlify.com ANTES de arrastar: sem entrar, o endereço fica protegido por uma senha temporária até você reivindicar o site, e os amigos não conseguem abrir o link.',
      'Abra app.netlify.com/drop e arraste a PASTA do site (ou o .zip exportado) para a área indicada.',
      'O site sai num endereço .netlify.app. Se a sua equipe deixa os sites "privados por padrão", torne-o público nas configurações do projeto. Para atualizar: no projeto, "Deploys" e arraste a pasta nova.',
    ],
    checkedAt: DRAG_HOSTS_CHECKED_AT,
  },
  {
    id: 'vercel',
    name: 'Vercel Drop',
    url: 'https://vercel.com/drop',
    address: 'um endereço .vercel.app',
    unpublished: true,
    acceptsZip: true,
    steps: [
      'Abra vercel.com/drop (entre com uma conta grátis).',
      'Arraste a PASTA do site ou o .zip exportado.',
      'Confirme o envio; o site sai num endereço .vercel.app.',
    ],
    note: 'A Vercel não publica limites do Drop; pastas grandes demoram para enviar pelo navegador.',
    checkedAt: DRAG_HOSTS_CHECKED_AT,
  },
  {
    id: 'github',
    name: 'GitHub Pages (envio pelo site)',
    url: 'https://github.com/new',
    address: '<usuário>.github.io/<repositório>',
    perUpload: 100,
    maxFileBytes: 25 * MIB,
    maxTotalBytes: 1000 * MB,
    acceptsZip: false,
    steps: [
      'Crie um repositório no GitHub (github.com/new).',
      'Em "Add file" › "Upload files", arraste os arquivos do site (no máximo 100 de cada vez).',
      'Siga o arquivo PUBLICAR.md da pasta do site (Settings › Pages, o endereço e a prévia de link).',
    ],
    checkedAt: DRAG_HOSTS_CHECKED_AT,
  },
];

export interface SiteStats {
  readonly files: number;
  readonly bytes: number;
  /** Os maiores arquivos (até 5), do maior para o menor. */
  readonly largest: readonly SiteFile[];
}

export function siteStats(files: readonly SiteFile[]): SiteStats {
  let bytes = 0;
  for (const f of files) bytes += f.size;
  const largest = [...files].sort((a, b) => b.size - a.size).slice(0, 5);
  return { files: files.length, bytes, largest };
}

export type HostStatus = 'ok' | 'warn' | 'over';

export interface HostCheck {
  readonly host: HostInfo;
  /** `ok` = cabe; `warn` = cabe com ressalva (perto do limite, recomendação passada, vários envios); `over` = não cabe. */
  readonly status: HostStatus;
  /** Por que não cabe ou o que observar (pt-BR). */
  readonly problems: readonly string[];
}

const int = (n: number): string => Math.round(n).toLocaleString('pt-BR');

/** "1,2 MB", "830 KB" (base 1000, como o Explorador do Windows arredonda para o usuário — em pt-BR). */
export function formatBytes(n: number): string {
  if (n < 1000) return `${int(n)} B`;
  if (n < MB) return `${(n / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} KB`;
  if (n < 1000 * MB) return `${(n / MB).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
  return `${(n / (1000 * MB)).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} GB`;
}

const limitText = (bytes: number): string => (bytes % MIB === 0 ? `${bytes / MIB} MiB` : formatBytes(bytes));

/** Confere o site contra cada hospedagem do passo a passo (perto do limite a partir de `LIMIT_WARN_FRACTION`). */
export function checkHosts(files: readonly SiteFile[], hosts: readonly HostInfo[] = HOSTS): HostCheck[] {
  const stats = siteStats(files);
  return hosts.map((host) => {
    const problems: string[] = [];
    let status: HostStatus = 'ok';
    const worse = (s: HostStatus): void => {
      if (s === 'over' || (s === 'warn' && status === 'ok')) status = s;
    };
    const hard: HostStatus = host.soft ? 'warn' : 'over';
    if (host.maxFiles !== undefined) {
      if (stats.files > host.maxFiles) {
        worse(hard);
        problems.push(`${int(stats.files)} arquivos — o limite é ${int(host.maxFiles)}.`);
      } else if (stats.files >= host.maxFiles * LIMIT_WARN_FRACTION) {
        worse('warn');
        problems.push(`${int(stats.files)} arquivos — perto do limite de ${int(host.maxFiles)}.`);
      }
    }
    if (host.perUpload !== undefined && stats.files > host.perUpload) {
      worse('warn');
      const n = Math.ceil(stats.files / host.perUpload);
      problems.push(`${int(stats.files)} arquivos: ${n} envios de até ${host.perUpload} (ou use o GitHub Desktop).`);
    }
    if (host.maxFileBytes !== undefined) {
      const max = host.maxFileBytes;
      const big = files.filter((f) => f.size > max);
      if (big.length) {
        worse(hard);
        const list = big
          .slice(0, 3)
          .map((f) => `${f.path} (${formatBytes(f.size)})`)
          .join(', ');
        problems.push(
          `${big.length} ${big.length === 1 ? 'arquivo passa' : 'arquivos passam'} de ${limitText(max)}: ${list}${big.length > 3 ? '…' : ''}.`,
        );
      }
    }
    if (host.maxTotalBytes !== undefined) {
      if (stats.bytes > host.maxTotalBytes) {
        worse(hard);
        problems.push(
          `${formatBytes(stats.bytes)} no total — ${host.soft ? 'recomendado' : 'o limite é'} até ${formatBytes(host.maxTotalBytes)}.`,
        );
      } else if (stats.bytes >= host.maxTotalBytes * LIMIT_WARN_FRACTION) {
        worse('warn');
        problems.push(`${formatBytes(stats.bytes)} no total — perto de ${formatBytes(host.maxTotalBytes)}.`);
      }
    }
    if (host.soft && status !== 'ok') problems.push('Acima disso o envio pode travar no meio.');
    return { host, status, problems };
  });
}

/**
 * A hospedagem recomendada: a primeira (na ordem do passo a passo) com limites PUBLICADOS em que o site cabe sem
 * ressalva; senão a primeira com limites publicados em que cabe num envio só (perto do limite); senão qualquer uma em
 * que caiba. `null` = não cabe em nenhuma.
 */
export function recommendedHost(checks: readonly HostCheck[]): HostCheck | null {
  const known = checks.filter((c) => !c.host.unpublished);
  return (
    known.find((c) => c.status === 'ok') ??
    known.find((c) => c.status === 'warn' && !c.host.soft && c.host.perUpload === undefined) ??
    checks.find((c) => c.status === 'ok') ??
    checks.find((c) => c.status === 'warn') ??
    null
  );
}
