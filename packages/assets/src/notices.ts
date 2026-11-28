/**
 * AVISOS DE LICENÇA do que o VNbobo DISTRIBUI (W15, AC1 — achado de privacidade: o pacote portátil e os sites levavam
 * código de terceiros sem o aviso que as licenças MIT/BSD/Apache/LGPL exigem). Gera, no BUILD, um texto com a licença
 * de cada pacote de terceiros que entrou num bundle — lido do `node_modules` (o `LICENSE`/`COPYING`/`NOTICE` do pacote
 * e, quando o pacote só diz a licença no `README.md`, a seção "Licensing" dele — caso do `@img/sharp-*`, cuja tabela é
 * o único lugar com as licenças das bibliotecas da libvips).
 *
 * - `noticesPlugin` (Vite): junta os módulos de TODOS os chunks (os Workers também, pelo plugin de `worker.plugins`) e
 *   grava o arquivo no build — o editor (`app/web/THIRD_PARTY.txt`) e o player (`LICENSES.txt`, que vai na raiz de
 *   todo site publicado).
 * - `packageNotices` + `renderNotices`: o lançador portátil monta o `app/THIRD_PARTY.txt` do servidor e do que vai em
 *   `app/node_modules` (`launcher/package.ts`).
 *
 * W16 (fechamento): mora no `@vnbobo/assets` (entrada `@vnbobo/assets/notices`, a peça de BUILD da mídia) — antes em
 * `tools/privacy/src/notices.ts`, importado por caminho relativo pelos `vite.config.ts` do player e do editor e pelo
 * lançador portátil (o subcaminho `@vnbobo/privacy/notices` fecharia o ciclo player → privacy → cli → player). Desenho:
 * `packages/assets/CONTRACT.md`, "W16 — D: desenho". O `tools/privacy/src/notices.ts` só reexporta.
 *
 * Determinístico (sem data), em texto puro para o Bloco de Notas. Pacotes do workspace (`@vnbobo/*`, resolvidos para
 * `packages/…`) não entram: são o próprio VNbobo (MIT, o `LICENSE` do repositório). Node puro (sem DOM).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

export interface PackageNotice {
  name: string;
  version: string;
  /** O campo `license` do `package.json` (ou "(não declarada)"). */
  license: string;
  /** Textos de licença do pacote, na ordem: arquivos de licença e, sem eles ou além deles, a seção do README. */
  texts: { file: string; text: string }[];
}

/** Arquivos de licença de um pacote: LICENSE, LICENCE, COPYING, NOTICE, COPYRIGHT (com ou sem extensão/sufixo). */
export const LICENSE_FILE_RE = /^(licen[cs]e|copying|notice|copyright)([.\-_][^/\\]*)?$/i;

/**
 * Pasta do pacote de terceiros (`…/node_modules/<nome>` ou `…/node_modules/@escopo/<nome>`) de um módulo empacotado;
 * `null` = não é de `node_modules` (o próprio VNbobo, módulo virtual). Aceita `\0` e `?query` dos ids do Vite.
 */
export function packageDirOf(moduleId: string): string | null {
  const id = moduleId
    .replace(/^\0+/, '')
    .replace(/[?#].*$/, '')
    .replace(/\\/g, '/');
  const i = id.lastIndexOf('/node_modules/');
  if (i < 0) return null;
  const rest = id.slice(i + '/node_modules/'.length).split('/');
  const n = rest[0]?.startsWith('@') ? 2 : 1;
  if (rest.length <= n || rest.slice(0, n).some((p) => !p)) return null;
  return `${id.slice(0, i)}/node_modules/${rest.slice(0, n).join('/')}`;
}

/** A seção "Licensing"/"License" de um README (até o próximo título do mesmo nível ou maior), ou `null`. */
export function readmeLicenseSection(readme: string): string | null {
  const lines = readme.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((l) => /^#{1,6}\s+licen[cs](e|es|ing)\b/i.test(l));
  if (start < 0) return null;
  const level = /^(#+)/.exec(lines[start] as string)?.[1]?.length ?? 1;
  let end = lines.length;
  for (let k = start + 1; k < lines.length; k++) {
    const m = /^(#+)\s/.exec(lines[k] as string);
    if (m && (m[1] as string).length <= level) {
      end = k;
      break;
    }
  }
  const text = lines
    .slice(start + 1, end)
    .join('\n')
    .trim();
  return text ? text : null;
}

function licenseOf(pkg: { license?: unknown; licenses?: unknown }): string {
  if (typeof pkg.license === 'string' && pkg.license) return pkg.license;
  if (pkg.license && typeof pkg.license === 'object' && typeof (pkg.license as { type?: unknown }).type === 'string')
    return (pkg.license as { type: string }).type;
  if (Array.isArray(pkg.licenses))
    return (
      pkg.licenses
        .map((l: { type?: unknown }) => (typeof l?.type === 'string' ? l.type : ''))
        .filter(Boolean)
        .join(' OR ') || '(não declarada)'
    );
  return '(não declarada)';
}

/** Lê o aviso de um pacote instalado (pasta com `package.json`). */
export function readPackageNotice(dir: string): PackageNotice {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    name?: string;
    version?: string;
    license?: unknown;
    licenses?: unknown;
  };
  const texts: PackageNotice['texts'] = [];
  const names = readdirSync(dir).sort((a, b) => a.localeCompare(b));
  for (const f of names) {
    if (!LICENSE_FILE_RE.test(f)) continue;
    const p = join(dir, f);
    if (!statSync(p).isFile()) continue;
    texts.push({ file: f, text: readFileSync(p, 'utf8').replace(/\r\n/g, '\n').trim() });
  }
  // README com a seção de licença: entra quando o pacote não traz arquivo de licença OU quando ela cita bibliotecas
  // de terceiros (a tabela da libvips no `@img/sharp-*`)
  const readme = names.find((f) => /^readme(\.md|\.markdown|\.txt)?$/i.test(f));
  if (readme) {
    const section = readmeLicenseSection(readFileSync(join(dir, readme), 'utf8'));
    if (section && (texts.length === 0 || /third[- ]party|LGPL|GPL/i.test(section)))
      texts.push({ file: `${readme} (seção de licença)`, text: section });
  }
  return { name: pkg.name ?? dir, version: pkg.version ?? '?', license: licenseOf(pkg), texts };
}

/** Os pacotes (pastas únicas) por trás de uma lista de ids de módulo, já lidos e em ordem de nome. */
export function packageNotices(moduleIds: Iterable<string>, extraDirs: Iterable<string> = []): PackageNotice[] {
  const dirs = new Set<string>();
  for (const id of moduleIds) {
    const d = packageDirOf(id);
    if (d) dirs.add(d);
  }
  for (const d of extraDirs) dirs.add(d.replace(/\\/g, '/'));
  const out = new Map<string, PackageNotice>();
  for (const d of dirs) {
    if (!existsSync(join(d, 'package.json'))) continue;
    const n = readPackageNotice(d);
    out.set(`${n.name}@${n.version}`, n);
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

const RULE = '='.repeat(78);

/**
 * O texto de licença sem a 1ª linha quando ela é só o nome do pacote (os ~70 `@fluentui/*` abrem o MIT com o próprio
 * nome; o resto — copyright e licença — é igual): os iguais se juntam sob UM título que lista todos os nomes.
 */
export function licenseBody(name: string, text: string): string {
  const lines = text.split('\n');
  const first = lines.findIndex((l) => l.trim() !== '');
  if (first >= 0 && (lines[first] as string).trim() === name)
    return lines
      .slice(first + 1)
      .join('\n')
      .trim();
  return text;
}

export interface RenderNoticesOptions {
  /** Linhas do começo (o que é o arquivo, de onde vem). */
  header: readonly string[];
  /** Textos que vão antes dos pacotes (ex.: a licença do próprio VNbobo, a LGPL). */
  before?: readonly { heading: string; text: string }[];
  /** Textos que vão depois dos pacotes. */
  after?: readonly { heading: string; text: string }[];
}

/**
 * O texto do arquivo: o cabeçalho, a lista dos pacotes (nome, versão, licença) e cada texto de licença UMA vez (pacotes
 * com os mesmos textos — os ~80 do Fluent UI, os do Workbox — juntos sob um título).
 */
export function renderNotices(packages: readonly PackageNotice[], opts: RenderNoticesOptions): string {
  const lines: string[] = [...opts.header, ''];
  for (const b of opts.before ?? []) lines.push(RULE, b.heading, RULE, '', b.text.trim(), '');
  if (packages.length) {
    lines.push(RULE, `Pacotes de terceiros incluídos (${packages.length})`, RULE, '');
    for (const p of packages) lines.push(`- ${p.name} ${p.version} (${p.license})`);
    lines.push('');
  }
  const groups = new Map<string, PackageNotice[]>();
  const bare: PackageNotice[] = [];
  for (const p of packages) {
    if (!p.texts.length) {
      bare.push(p);
      continue;
    }
    const key = p.texts.map((t) => licenseBody(p.name, t.text)).join('\n\u0000\n');
    const list = groups.get(key) ?? [];
    list.push(p);
    groups.set(key, list);
  }
  for (const list of groups.values()) {
    const first = list[0] as PackageNotice;
    const names = list.map((p) => `${p.name} ${p.version}`);
    lines.push(RULE, `${names.join(', ')} — ${first.license}`, RULE, '');
    for (const t of first.texts) {
      if (first.texts.length > 1) lines.push(`--- ${t.file} ---`, '');
      lines.push(licenseBody(first.name, t.text), '');
    }
  }
  if (bare.length) {
    lines.push(
      RULE,
      'Sem arquivo de licença no pacote (vale a licença declarada no package.json dele)',
      RULE,
      '',
      ...bare.map((p) => `- ${p.name} ${p.version} (${p.license})`),
      '',
    );
  }
  for (const a of opts.after ?? []) lines.push(RULE, a.heading, RULE, '', a.text.trim(), '');
  return `${lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd()}\n`;
}

/** Pasta de um pacote instalado, procurando `node_modules` a partir de `from` para cima. */
export function installedPackageDir(name: string, from: string): string | null {
  let dir = from;
  for (;;) {
    const cand = join(dir, 'node_modules', ...name.split('/'));
    if (existsSync(join(cand, 'package.json'))) return cand;
    const up = join(dir, '..');
    if (up === dir) return null;
    dir = up;
  }
}

export interface NoticesPluginOptions {
  /** Nome do arquivo no build (na raiz da saída). */
  fileName: string;
  header: readonly string[];
  before?: RenderNoticesOptions['before'];
  /** Pacotes que entram mesmo sem aparecer no grafo do Vite (ex.: o Workbox do service worker gerado à parte). */
  extraPackages?: readonly string[];
  /** De onde procurar os `extraPackages` (padrão: a raiz do Vite). */
  resolveFrom?: string;
}

/** Junta em `into` os ids dos módulos de todos os chunks de um bundle. */
export function collectBundleModules(bundle: Record<string, unknown>, into: Set<string>): void {
  for (const out of Object.values(bundle)) {
    const chunk = out as { type?: string; moduleIds?: readonly string[]; modules?: Record<string, unknown> };
    if (chunk.type !== 'chunk') continue;
    for (const id of chunk.moduleIds ?? Object.keys(chunk.modules ?? {})) into.add(id);
  }
}

/**
 * Plugin do Vite que só JUNTA os módulos do build em `into` (não grava nada): o servidor do pacote portátil, cujo aviso
 * o `launcher/package.ts` monta depois, junto com o que vai em `app/node_modules` e o `node.exe`.
 */
export function collectModulesPlugin(into: Set<string>): Plugin {
  return {
    name: 'vnbobo:collect-modules',
    apply: 'build',
    generateBundle(_o, bundle) {
      collectBundleModules(bundle as unknown as Record<string, unknown>, into);
    },
  };
}

/**
 * Plugin do Vite: `main` grava o arquivo no build (com os módulos de todos os chunks); `worker()` vai em
 * `worker.plugins` e junta os módulos dos Workers no MESMO conjunto (o Worker termina antes do `generateBundle` do
 * principal). Só no `build` (o servidor de desenvolvimento não grava nada).
 */
export function noticesPlugin(opts: NoticesPluginOptions): { main: Plugin; worker: () => Plugin } {
  const modules = new Set<string>();
  let root = process.cwd();
  const collect = (bundle: Record<string, unknown>): void => collectBundleModules(bundle, modules);
  const main: Plugin = {
    name: 'vnbobo:third-party-notices',
    apply: 'build',
    configResolved(c) {
      root = c.root;
    },
    generateBundle(_o, bundle) {
      collect(bundle as unknown as Record<string, unknown>);
      const extra = (opts.extraPackages ?? [])
        .map((n) => installedPackageDir(n, opts.resolveFrom ?? root))
        .filter((d): d is string => d !== null);
      const text = renderNotices(packageNotices(modules, extra), {
        header: opts.header,
        ...(opts.before ? { before: opts.before } : {}),
      });
      this.emitFile({ type: 'asset', fileName: opts.fileName, source: text });
    },
  };
  const worker = (): Plugin => ({
    name: 'vnbobo:third-party-notices-worker',
    apply: 'build',
    generateBundle(_o, bundle) {
      collect(bundle as unknown as Record<string, unknown>);
    },
  });
  return { main, worker };
}
