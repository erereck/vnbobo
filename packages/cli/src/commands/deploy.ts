/**
 * `vnbobo deploy <projeto> [--target <id>] [--yes]` — publicar com 1 clique pela linha de comando (F7 B1 marco 2;
 * PLANO_F7 "B1"; F7_DESENHO §2–§5, §10). O MESMO `@vnbobo/deploy` do editor (D1): build com o endereço e o "Esconder
 * dos buscadores" do alvo (`publishTarget`) → PLANO (o resumo, com o DESTINO real lido da hospedagem) → confirmação →
 * envio → "No ar ✓" → `last` gravado no `publish.json` (e a cópia do `build.json` publicado no cache do build, que a
 * RETENÇÃO da próxima reconstrução usa).
 *
 * Segurança (PLANO_F7 §1, regras 2–4; F7_DESENHO §5, §19):
 *   - NUNCA `--token` na linha de comando: o token vem de `VNBOBO_<HOST>_TOKEN` (`TOKEN_ENV` — lido UMA vez e APAGADO do
 *     ambiente antes de qualquer trabalho, registrado no redator na hora) ou do cofre do Windows (DPAPI), que só abre no
 *     modo INTERATIVO e sem a variável;
 *   - sem `--yes`: mostra o resumo e pergunta s/N SÓ com terminal interativo — sem TTY e sem `--yes`, recusa antes de
 *     construir ou falar com a hospedagem; "n" (ou Enter) não envia nada; destino com conteúdo que não é de um site do
 *     VNbobo = digitar o nome do repositório/script/projeto;
 *   - com `--yes` (CI): o token TEM de vir da variável e o cofre não é aberto; destino "de fora" é recusado (confirme uma
 *     vez sem `--yes`);
 *   - toda linha que sai passa pelo redator; os filhos do caminho (o `vite build` do player e a PowerShell do cofre)
 *     recebem ambiente explícito e mínimo (`playerBuildEnv`; `powershellEnv` do D1) — e a variável já saiu do ambiente;
 *   - nenhuma rede aqui: só o transporte do `@vnbobo/deploy` fala com as hospedagens (contrato "sem rede" do D1).
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import {
  DeployError,
  HOST_OF_KIND,
  createCredentialStore,
  createLiveClient,
  createRedactor,
  createTransport,
  driverFor,
  memoryStore,
  publishedCopyRelPath,
  serializePublishFile,
  validatePublishFile,
  type CredentialStore,
  type DeployContext,
  type DeployDriver,
  type DeployEvent,
  type DeployPlan,
  type DeployTarget,
  type HostId,
  type PlanInput,
  type PlanSummary,
  type PublishedRecord,
  type Redactor,
} from '@vnbobo/deploy';
import { formatSize } from '@vnbobo/deploy/limits';
import { PUBLISH_CONFIG, readPublishSettings } from '../config.ts';
import { vnboboPaths, projectDir } from '../paths.ts';
import type { CliCommand } from '../index.ts';
import type { CliIO, CommandRun } from '../types.ts';
import { buildSite, printBuildError, type BuildOptions, type BuildResult } from './build.ts';

/** Variável do token de cada hospedagem (uso em CI com `--yes`; nunca `--token`). */
export const TOKEN_ENV: Readonly<Record<HostId, string>> = {
  github: 'VNBOBO_GITHUB_TOKEN',
  cloudflare: 'VNBOBO_CLOUDFLARE_TOKEN',
  vercel: 'VNBOBO_VERCEL_TOKEN',
};

/**
 * Variável ANTIGA do token (W19: o projeto se chamava Novelo) — lida quando a nova não existe e apagada do ambiente
 * do mesmo jeito.
 */
export const LEGACY_TOKEN_ENV: Readonly<Record<HostId, string>> = {
  github: 'NOVELO_GITHUB_TOKEN',
  cloudflare: 'NOVELO_CLOUDFLARE_TOKEN',
  vercel: 'NOVELO_VERCEL_TOKEN',
};

/** Qualquer `VNBOBO_<ALGO>_TOKEN` (ou o antigo `NOVELO_<ALGO>_TOKEN`) também sai do ambiente (nunca chega a um filho). */
const ANY_TOKEN_ENV_RE = /^(VNBOBO|NOVELO)_[A-Z0-9]+_TOKEN$/i;

/**
 * Lê os tokens das variáveis UMA vez e os APAGA do ambiente (`process.env` por padrão) — chamada antes de qualquer
 * trabalho. Cada valor entra no redator na hora. Variável vazia = sem token (e também sai).
 */
export function takeTokensFromEnv(
  env: Record<string, string | undefined>,
  redactor: Redactor,
): Partial<Record<HostId, string>> {
  const out: Partial<Record<HostId, string>> = {};
  for (const [host, name] of Object.entries(TOKEN_ENV) as [HostId, string][]) {
    const legacy = LEGACY_TOKEN_ENV[host];
    const value = (env[name] ?? env[legacy])?.trim();
    delete env[name];
    delete env[legacy];
    if (value) {
      redactor.add(value);
      out[host] = value;
    }
  }
  for (const k of Object.keys(env))
    if (ANY_TOKEN_ENV_RE.test(k)) {
      const value = env[k]?.trim();
      delete env[k];
      if (value) redactor.add(value);
    }
  return out;
}

/** Saída do terminal SEMPRE redigida (defesa a mais: o `@vnbobo/deploy` já redige o que devolve). */
export function redactedIO(io: CliIO, redactor: Redactor): CliIO {
  return { out: (l) => io.out(redactor.redact(l)), err: (l) => io.err(redactor.redact(l)) };
}

/** Nome do destino no resumo (o `HOST_LABEL` do D1 tem artigo — "O GitHub" — para as frases de erro). */
const DESTINATION_LABEL: Readonly<Record<DeployTarget['kind'], string>> = {
  'github-pages': 'GitHub Pages',
  'cloudflare-workers': 'Cloudflare (Workers)',
  vercel: 'Vercel',
  'itch-zip': 'itch.io',
  zip: '.zip',
};

/** O resumo do plano em pt-BR — TODOS os campos que a janela do editor mostra (F7_DESENHO §3), DESTINO primeiro. */
export function planSummaryLines(s: PlanSummary): string[] {
  const d = s.destination;
  const where =
    d.host === 'local'
      ? `${d.kind === 'itch-zip' ? 'pacote para o itch.io' : 'arquivo .zip'} em ${d.outFile ?? '?'}`
      : [
          DESTINATION_LABEL[d.kind],
          d.login || d.accountId
            ? `conta ${[d.login, d.accountId && d.login ? `(${d.accountId})` : d.accountId].filter(Boolean).join(' ')}`
            : null,
          d.owner && d.repo ? `repositório ${d.owner}/${d.repo}${d.branch ? ` (branch ${d.branch})` : ''}` : null,
          d.script ? `script ${d.script}` : null,
          d.project ? `projeto ${d.project}` : null,
        ]
          .filter((x): x is string => Boolean(x))
          .join(' · ');
  const lines = [`DESTINO: ${where}`];
  if (s.siteUrl) lines.push(`Endereço: ${s.siteUrl}`);
  if (s.visibility)
    lines.push(
      `Visibilidade: ${s.visibility === 'public' ? 'PÚBLICO — qualquer pessoa com o link joga' : 'privado (o site pode ser público mesmo assim)'}`,
    );
  lines.push(`Buscadores: ${s.hideFromSearch ? 'escondido (noindex)' : 'VISÍVEL (pode aparecer no Google)'}`);
  if (s.history)
    lines.push(
      `Histórico do repositório: ${s.history === 'current-only' ? 'só a versão atual' : 'todas as publicações'}`,
    );
  lines.push(
    `Arquivos: ${s.files.new} novo(s), ${s.files.changed} alterado(s), ${s.files.removed} removido(s), ${s.files.kept} igual(is)`,
  );
  lines.push(
    d.host === 'local'
      ? `Tamanho: ${formatSize(s.bytesTotal)}`
      : `Na rede: ${formatSize(s.bytesOnWire)} · site: ${formatSize(s.bytesTotal)}`,
  );
  if (s.foreign.files)
    lines.push(
      `ATENÇÃO: o destino tem ${s.foreign.files} arquivo(s) que não são de um site do VNbobo — serão substituídos`,
    );
  for (const w of s.warnings) lines.push(`aviso: ${w.message}`);
  if (s.excluded.length) lines.push(`Fica fora do envio: ${s.excluded.join(', ')}`);
  return lines;
}

/** Linha de um evento do envio (já redigido pelo `@vnbobo/deploy`); `progress` é mostrado a cada 25 %. */
function eventPrinter(io: CliIO): (e: DeployEvent) => void {
  let lastQuarter = -1;
  return (e) => {
    switch (e.type) {
      case 'step':
        io.out(e.message);
        return;
      case 'progress': {
        const q = e.total > 0 ? Math.floor((e.sent / e.total) * 4) : 4;
        if (q > lastQuarter) {
          lastQuarter = q;
          io.out(`  ${Math.min(100, q * 25)} % (${formatSize(e.sent)} de ${formatSize(e.total)})`);
        }
        return;
      }
      case 'log':
        io.out(`  ${e.message}`);
        return;
      case 'done':
        io.out(
          e.live
            ? `No ar ✓ ${e.siteUrl ?? ''}`.trimEnd()
            : `Enviado — a hospedagem ainda está montando o site; confira em alguns minutos${e.siteUrl ? `: ${e.siteUrl}` : ''}`,
        );
        return;
      case 'failed':
        io.err(`Erro: ${e.message}`);
        io.err(`  O que fazer: ${e.whatToDo}`);
        return;
    }
  };
}

/** Grava o `last` do alvo no `publish.json` (relido e validado de novo agora; gravação atômica). `null` = ok. */
export function savePublishedRecord(dir: string, targetId: string, last: PublishedRecord): string | null {
  const file = join(dir, PUBLISH_CONFIG.file);
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return 'o publish.json não pôde ser relido: o registro desta publicação não foi gravado nele';
  }
  const v = validatePublishFile(json);
  if (!v.ok) return 'o publish.json mudou e ficou inválido: o registro desta publicação não foi gravado nele';
  if (!v.value.targets.some((t) => t.id === targetId))
    return 'o alvo saiu do publish.json durante a publicação: o registro não foi gravado';
  const next = { ...v.value, targets: v.value.targets.map((t) => (t.id === targetId ? { ...t, last } : t)) };
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, serializePublishFile(next));
    renameSync(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    return `o registro desta publicação não foi gravado no publish.json (${(e as Error).message})`;
  }
  return null;
}

/** "s", "sim", "y", "yes" (sem diferenciar maiúsculas) = sim; o resto (inclusive Enter) = não. */
export const isYes = (answer: string): boolean => /^(s|sim|y|yes)$/i.test(answer.trim());

export interface DeployCommandOptions {
  /** Alvo do `publish.json` (padrão: o `default`). */
  target?: string;
  /** Publicar sem perguntar (CI): o token TEM de vir de `VNBOBO_<HOST>_TOKEN`; o cofre não é aberto. */
  yes?: boolean;
  /** Opções do build (testes: `paths`, `playerDist`, `now`, `cacheDir`). */
  build?: Omit<BuildOptions, 'publishTarget' | 'log'>;
  /** Ambiente de onde os tokens SAEM (padrão: `process.env`). */
  env?: Record<string, string | undefined>;
  /** Terminal interativo? Padrão: a entrada e a saída padrão são TTY. */
  isTTY?: boolean;
  /** Pergunta no terminal (testes: TTY falso). Padrão: `readline`. */
  ask?: (question: string) => Promise<string>;
  /** Cofre do PC (modo interativo sem a variável). Padrão: `createCredentialStore` (DPAPI do Windows). */
  openVault?: (redactor: Redactor) => CredentialStore;
  /** Dependências do `@vnbobo/deploy` (testes: `testDeployContext` com as hospedagens FALSAS em 127.0.0.1). */
  context?: Partial<DeployContext>;
  /** Pacotes locais (itch.io/.zip): arquivo de saída (padrão do D1: ao lado da pasta do site). */
  outFile?: string;
}

const defaultAsk = async (question: string): Promise<string> => {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
};

/** Mostra um erro do `@vnbobo/deploy` (mensagem + o que fazer, já redigidos). `true` = tratado. */
export function printDeployError(io: CliIO, e: unknown, extraHint?: string): boolean {
  if (!(e instanceof DeployError)) return false;
  io.err(`Erro: ${e.message}`);
  io.err(`  O que fazer: ${e.whatToDo}${extraHint ? ` ${extraHint}` : ''}`);
  return true;
}

/** Cópia do `build.json` PUBLICADO deste alvo (gravada pelo D1 no "No ar ✓"), se houver neste PC. */
function publishedBuildJson(cacheDir: string, projectId: string, targetId: string): Uint8Array | undefined {
  const f = join(cacheDir, ...publishedCopyRelPath(projectId, targetId).split('/'));
  try {
    return existsSync(f) ? new Uint8Array(readFileSync(f)) : undefined;
  } catch {
    return undefined;
  }
}

/** Corpo do `vnbobo deploy` (testável). Devolve o código de saída: 0 publicado; 1 erro, recusa ou cancelado. */
export async function deployCommand(id: string, rawIO: CliIO, opts: DeployCommandOptions = {}): Promise<number> {
  // 1. ANTES de tudo: os tokens saem do ambiente (e entram no redator)
  const redactor = opts.context?.redactor ?? createRedactor();
  const tokens = takeTokensFromEnv(opts.env ?? process.env, redactor);
  const io = redactedIO(rawIO, redactor);
  const paths = opts.build?.paths ?? vnboboPaths();
  const dir = projectDir(id, paths);
  if (!existsSync(join(dir, 'project.json'))) {
    io.err(`Erro: projeto não encontrado: ${id} (local/projects/${id}/project.json)`);
    return 1;
  }

  // 2. o publish.json VALIDADO e o alvo
  const settings = readPublishSettings(dir, opts.target);
  const file = settings.file;
  if (!file) {
    io.err(
      'Erro: sem um publish.json válido na pasta do projeto — configure o destino pelo Publicar do editor (ou crie o arquivo; ver PUBLICAR.md).',
    );
    for (const n of settings.notes) io.err(`  ${n}`);
    return 1;
  }
  const targetId = opts.target ?? file.default;
  const target: DeployTarget | undefined = file.targets.find((t) => t.id === targetId);
  if (!target) {
    io.err(
      targetId
        ? `Erro: o alvo ${/^[a-z0-9][a-z0-9_-]{0,31}$/.test(targetId) ? `"${targetId}"` : '(id inválido)'} não existe no publish.json.`
        : 'Erro: o publish.json não tem alvo padrão ("default") — escolha com --target <id>.',
    );
    io.err(`  Alvos: ${file.targets.map((t) => `${t.id} (${t.kind})`).join(', ') || 'nenhum'}`);
    return 1;
  }
  const host = HOST_OF_KIND[target.kind];
  const isTTY = opts.isTTY ?? Boolean(process.stdin.isTTY && process.stdout.isTTY);

  // 3. guardas de modo — ANTES de construir ou falar com a hospedagem
  if (!opts.yes && !isTTY) {
    io.err('Erro: sem terminal interativo para confirmar — nada foi publicado.');
    io.err(
      `  Para publicar sem perguntar (CI): --yes${host ? ` com o token em ${TOKEN_ENV[host]}` : ''}. Nunca passe o token na linha de comando.`,
    );
    return 1;
  }
  if (opts.yes && host && !tokens[host]) {
    io.err(`Erro: com --yes o token vem da variável ${TOKEN_ENV[host]} (o cofre não é aberto) — nada foi publicado.`);
    io.err('  Defina a variável só para este comando (nunca passe o token na linha de comando) ou rode sem --yes.');
    return 1;
  }

  // 4. o site, com o endereço e os buscadores DESTE alvo
  io.out(`Gerando o site para o alvo "${target.id}" (${target.kind})…`);
  let built: BuildResult;
  try {
    built = await buildSite(id, { ...opts.build, paths, publishTarget: target.id, log: (m) => io.out(`  ${m}`) });
  } catch (e) {
    if (printBuildError(io, e)) return 1;
    throw e;
  }
  io.out(
    `Site: ${built.weights.files} arquivos, ${formatSize(built.weights.site)}${built.retained.files.length ? ` (${built.retained.files.length} pedaço(s) da versão publicada mantidos)` : ''}`,
  );

  // 5. credenciais: variável (memória) > cofre (só interativo); pacotes locais não precisam
  const ctxBase = opts.context ?? {};
  let credentials: CredentialStore = ctxBase.credentials ?? memoryStore(redactor);
  const token = host ? tokens[host] : undefined;
  if (host && !token) credentials = (opts.openVault ?? ((r) => createCredentialStore({ redactor: r })))(redactor);
  const ctx: DeployContext = {
    transport: (h) => createTransport(h, { redactor }),
    live: createLiveClient(),
    ...ctxBase,
    log: (m) => {
      ctxBase.log?.(m);
      io.out(`  ${m}`);
    },
    credentials,
    redactor,
  };
  const driver = driverFor(target.kind) as DeployDriver;
  const hint = host ? `(Ou defina ${TOKEN_ENV[host]} só para este comando.)` : undefined;
  // o `commit` emite `failed` (já mostrado) e depois lança o mesmo erro: não mostrar duas vezes
  let failedShown = false;
  try {
    if (host && token) {
      if (!driver.connect) throw new Error(`motorista sem conexão: ${target.kind}`);
      const t = target as Extract<DeployTarget, { account: unknown }>;
      const meta = await driver.connect(
        {
          token,
          ...('owner' in t ? { owner: t.owner, repo: t.repo } : {}),
          ...(t.account.startsWith('cloudflare:') ? { accountId: t.account.slice('cloudflare:'.length) } : {}),
        },
        ctx,
      );
      if (meta.account !== t.account) {
        if (meta.account.toLowerCase() !== t.account.toLowerCase()) {
          io.err(
            `Erro: o token da variável é da conta ${meta.account}, mas o alvo "${target.id}" publica em ${t.account} — nada foi publicado.`,
          );
          return 1;
        }
        // mesma conta com outra caixa (o GitHub não diferencia): o cofre da MEMÓRIA guarda também pela do arquivo
        await credentials.save(t.account, token, { ...meta, account: t.account });
      }
      io.out(
        `Conta: ${meta.login} (token …${meta.last4})${meta.problems.length ? ` — ${meta.problems.join(' ')}` : ''}`,
      );
    }

    // 6. o PLANO (o destino real vem da hospedagem)
    const input: PlanInput = {
      target,
      projectId: built.manifest.projectId,
      siteDir: built.outDir,
      hideFromSearch: built.hideFromSearch,
      cacheDir: built.cacheDir,
      ...(opts.outFile ? { outFile: opts.outFile } : {}),
    };
    const published = publishedBuildJson(built.cacheDir, built.manifest.projectId, target.id);
    const planInput: PlanInput = published ? { ...input, publishedBuildJson: published } : input;
    io.out('Conferindo o destino…');
    const plan: DeployPlan = await driver.plan(planInput, ctx);
    io.out('');
    for (const l of planSummaryLines(plan.summary)) io.out(l);
    io.out('');

    // 7. a confirmação
    const foreign = plan.summary.foreign;
    if (opts.yes) {
      if (foreign.needsTypedConfirm) {
        io.err(
          `Erro: o destino já tem conteúdo que não é de um site do VNbobo — com --yes isso é recusado. Rode uma vez sem --yes e digite "${foreign.confirmName ?? ''}" para confirmar.`,
        );
        return 1;
      }
      io.out('--yes: publicando sem perguntar.');
    } else {
      const ask = opts.ask ?? defaultAsk;
      const name = foreign.confirmName ?? '';
      const ok = foreign.needsTypedConfirm
        ? name !== '' && (await ask(`Para substituir, digite "${name}" (outra coisa cancela): `)).trim() === name
        : isYes(await ask('Publicar agora? [s/N] '));
      if (!ok) {
        io.out('Cancelado: nada foi enviado.');
        return 1;
      }
    }

    // 8. o envio
    const print = eventPrinter(io);
    const result = await driver.commit(plan, planInput, ctx, (e) => {
      if (e.type === 'failed') failedShown = true;
      print(e);
    });
    if (result.output)
      io.out(
        `Arquivo: ${result.output.file} (${fmtFiles(result.output.files)}, ${formatSize(result.output.bytes)}; sha256 ${sha256File(result.output.file)})`,
      );
    const note = savePublishedRecord(dir, target.id, result.last);
    if (note) io.out(`nota: ${note}`);
    return 0;
  } catch (e) {
    if (e instanceof DeployError && failedShown) return 1;
    if (printDeployError(io, e, hint)) return 1;
    throw e;
  }
}

const fmtFiles = (n: number): string => `${n.toLocaleString('pt-BR')} arquivo(s)`;

/** sha256 (hex) de um arquivo (o pacote gerado — conferir com o do D1). */
export function sha256File(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

export const DEPLOY_USAGE =
  'vnbobo deploy <projeto> [--target <id>] [--yes]\n' +
  '  publica no alvo do publish.json (padrão: o "default"): mostra o resumo com o DESTINO e pergunta s/N\n' +
  '  --target  outro alvo do publish.json (gh, cf, vc, itch, zip…)\n' +
  '  --yes     sem perguntar (CI): o token vem de VNBOBO_GITHUB_TOKEN / VNBOBO_CLOUDFLARE_TOKEN / VNBOBO_VERCEL_TOKEN\n' +
  '            (nunca na linha de comando); sem --yes, só com terminal interativo (o cofre do Windows guarda o token)';

export const run: CommandRun = async (positionals, values, io) => {
  const [id, ...extra] = positionals;
  if (!id || extra.length) {
    io.err(`Uso: ${DEPLOY_USAGE}`);
    return 2;
  }
  return deployCommand(id, io, {
    ...(typeof values['target'] === 'string' && values['target'] ? { target: values['target'] } : {}),
    ...(values['yes'] === true ? { yes: true } : {}),
  });
};

/**
 * Descritor do comando para o despachante (`cli/src/index.ts` é do arquiteto — PEDIDO: incluir em `COMMANDS`). Até
 * lá: `node packages/cli/src/commands/deploy.ts <projeto> [--target <id>] [--yes]`.
 */
export const DEPLOY_COMMAND: CliCommand = {
  name: 'deploy',
  summary: 'publica o site no alvo do publish.json (GitHub Pages, Cloudflare, Vercel, itch.io, .zip)',
  usage: DEPLOY_USAGE,
  options: { target: { type: 'string' }, yes: { type: 'boolean' } },
  run,
};

if (import.meta.main) {
  // contorno até o registro no despachante; import DINÂMICO (sem ciclo de módulos com o `index.ts`)
  const cli = await import('../index.ts');
  process.exitCode = await cli.main(['deploy', ...process.argv.slice(2)], cli.consoleIO, [DEPLOY_COMMAND]);
}
