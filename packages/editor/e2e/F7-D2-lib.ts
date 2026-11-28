/**
 * Apoio dos roteiros da D2 (F7 — PUBLICAR COM 1 CLIQUE NO EDITOR) no MICROSOFT EDGE: `e2e/F7-D2-publish.ts` (build de
 * produção do editor no repositório) e `e2e/F7-D2-portable.ts` (pacote portátil montado, sem Node no PATH, sem Git).
 *
 * - `startFakeHosts`: as hospedagens FALSAS do `@vnbobo/deploy/testing` em `127.0.0.1` (GitHub REST + remoto git + o
 *   site "no ar") e as variáveis do MODO DE TESTE do servidor do editor (`VNBOBO_TEST`, `VNBOBO_DEPLOY_TEST_HOSTS`,
 *   `VNBOBO_DEPLOY_TEST_VAULT` — `dev/deploy-route.ts`): nenhum agente publica de verdade nem usa token real (PLANO_F7
 *   regra 2); o token é o CANÁRIO sintético;
 * - `linkAssetsCache`: o cache do build (`local/.cache/assets`: variantes de imagem e música convertida) por LINKS
 *   FÍSICOS numa pasta temporária — o build fica "quente" sem que a cópia publicada (`published/`) e o cache de pedaços
 *   (`sections/`) do roteiro caiam no cache de verdade;
 * - `configureGitHub` / `publishTwoClicks` / `waitLive`: os passos pela INTERFACE (rótulos visíveis), com os cliques
 *   contados dentro da página (`installCounter` do E14);
 * - `scanBrowserForCanary`: DOM, valores dos campos, `localStorage`, `sessionStorage`, IndexedDB e cookies da página;
 * - `watchSecretFields`: registra se algum `input[type=password]` ou `<form>` em volta do campo do token aparecer em
 *   QUALQUER momento (observador na página);
 * - `gitBlobSha`: o hash de blob do git (o mesmo do `@vnbobo/deploy`) para comparar o site local com o repositório.
 *
 * Dono: D2 (F7).
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, linkSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Locator, Page } from 'playwright-core';
import {
  CANARY_TOKEN,
  fakeGitHub,
  fakeGitRemote,
  fakeLiveSite,
  findCanary,
  hasGit,
  type FakeGitHub,
  type FakeGitRemote,
  type FakeHost,
} from '@vnbobo/deploy/testing';
import { actionCount } from './E14-lib.ts';
import { INTERNAL_TEXT, outDirFor } from './support.ts';

export const D2_OUT = outDirFor('F7-D2');
export const OWNER = 'fulano-teste';

// ---------------------------------------------------------------------------------------------------------------------
// Relatório
// ---------------------------------------------------------------------------------------------------------------------

export interface Check {
  readonly name: string;
  readonly ok: boolean;
  readonly detail?: string;
}

export class D2Report {
  readonly checks: Check[] = [];
  readonly data: Record<string, unknown> = {};
  readonly startedAt = new Date().toISOString();
  private readonly t0 = performance.now();
  readonly name: string;
  constructor(name: string) {
    this.name = name;
  }
  check(ok: boolean, name: string, detail?: unknown): boolean {
    const d = detail === undefined ? undefined : typeof detail === 'string' ? detail : JSON.stringify(detail);
    this.checks.push({ name, ok, ...(d !== undefined ? { detail: d.slice(0, 3000) } : {}) });
    console.log(`${ok ? 'ok    ' : 'FALHOU'} ${name}${d && !ok ? ` — ${d.slice(0, 600)}` : ''}`);
    return ok;
  }
  set(key: string, value: unknown): void {
    this.data[key] = value;
  }
  get ok(): boolean {
    return this.checks.every((c) => c.ok);
  }
  write(): string {
    const path = join(D2_OUT, `${this.name}-${this.startedAt.slice(0, 19).replace(/[:T]/g, '-')}.json`);
    const failed = this.checks.filter((c) => !c.ok);
    writeFileSync(
      path,
      `${JSON.stringify(
        {
          name: this.name,
          startedAt: this.startedAt,
          wallMs: Math.round(performance.now() - this.t0),
          ok: failed.length === 0,
          passed: this.checks.length - failed.length,
          total: this.checks.length,
          checks: this.checks,
          data: this.data,
        },
        null,
        2,
      )}\n`,
    );
    return path;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Hospedagens falsas + o modo de teste do servidor
// ---------------------------------------------------------------------------------------------------------------------

export interface FakeHosts {
  readonly github: FakeGitHub;
  readonly git: FakeGitRemote;
  readonly live: FakeHost;
  readonly owner: string;
  readonly repo: string;
  /** Endereço PÚBLICO do site (o que o editor mostra e lembra). */
  readonly siteUrl: string;
  /** Variáveis do modo de teste para o servidor do editor (no MESMO processo ou num filho). */
  readonly env: Readonly<Record<string, string>>;
  close(): Promise<void>;
}

/**
 * GitHub REST + remoto git + site "no ar" FALSOS. `backend`: o `git http-backend` de verdade (quando há Git — o
 * repositório nu permite `git fsck`) ou o receptor em JS (o roteiro "sem Git").
 */
export async function startFakeHosts(opts: {
  repo: string;
  vaultDir: string;
  backend?: 'git-http-backend' | 'js';
  /** Consultas "montando" do Pages depois de cada envio (padrão 1 — a espera de 10 s de verdade). */
  buildPolls?: number;
}): Promise<FakeHosts> {
  const backend = opts.backend ?? (hasGit() ? 'git-http-backend' : 'js');
  const git = await fakeGitRemote({ backend, owner: OWNER, repo: opts.repo });
  const github = await fakeGitHub({
    git,
    buildPolls: opts.buildPolls ?? 1,
    tokenExpiresAt: new Date(Date.now() + 90 * 86_400_000).toISOString(),
  });
  const live = await fakeLiveSite({ from: git });
  const siteUrl = `https://${OWNER}.github.io/${opts.repo}/`;
  const env = {
    VNBOBO_TEST: '1',
    VNBOBO_DEPLOY_TEST_HOSTS: JSON.stringify({
      github: { 'api.github.com': github.url.replace(/\/$/, ''), 'github.com': git.url.replace(/\/$/, '') },
      live: { [siteUrl]: live.url.replace(/\/$/, '') },
    }),
    VNBOBO_DEPLOY_TEST_VAULT: opts.vaultDir,
  };
  return {
    github,
    git,
    live,
    owner: OWNER,
    repo: opts.repo,
    siteUrl,
    env,
    close: async () => {
      await Promise.all([github.close(), git.close(), live.close()]);
    },
  };
}

/**
 * Cache do build por LINKS FÍSICOS (`local/.cache/assets` → `<dest>`), sem `sections/`, `published/` e `tmp/` (do
 * roteiro). Os arquivos do cache são gravados por troca atômica (temporário + `rename`): uma gravação no destino troca
 * o link, nunca escreve no original.
 */
export function linkAssetsCache(from: string, dest: string): { files: number; ms: number } {
  const t0 = performance.now();
  let files = 0;
  const walk = (src: string, dst: string, top: boolean): void => {
    mkdirSync(dst, { recursive: true });
    for (const e of readdirSync(src, { withFileTypes: true })) {
      if (top && (e.name === 'sections' || e.name === 'published' || e.name === 'tmp')) continue;
      const s = join(src, e.name);
      const d = join(dst, e.name);
      if (e.isDirectory()) walk(s, d, false);
      else if (e.isFile() && !existsSync(d)) {
        linkSync(s, d);
        files++;
      }
    }
  };
  if (existsSync(from)) walk(from, dest, true);
  return { files, ms: Math.round(performance.now() - t0) };
}

/** Hash de blob do git (`blob <n>\0<bytes>`), o que o GitHub guarda de cada arquivo. */
export function gitBlobSha(bytes: Uint8Array): string {
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}

/** Arquivos do site (caminho → hash de blob), sem `.git`. */
export function siteBlobs(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (abs: string, rel: string): void => {
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      if (e.name === '.git') continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      const p = join(abs, e.name);
      if (e.isDirectory()) walk(p, r);
      else if (e.isFile()) out.set(r, gitBlobSha(readFileSync(p)));
    }
  };
  walk(dir, '');
  return out;
}

/**
 * Tira a árvore da cabeça do repositório falso para uma pasta (o que o GitHub Pages serviria) — com o Git: um
 * `checkout` só para a pasta (rápido); no receptor em JS: os objetos da memória.
 */
export async function exportRemoteTree(git: FakeGitRemote, dir: string): Promise<number> {
  const head = await git.head();
  if (!head) throw new Error('repositório falso vazio');
  mkdirSync(dir, { recursive: true });
  if (git.bareDir) {
    const r = spawnSync('git', ['--git-dir', git.bareDir, '--work-tree', dir, 'checkout', '-f', head, '--', '.'], {
      encoding: 'utf8',
      windowsHide: true,
    });
    if (r.status !== 0) throw new Error(`git checkout: ${r.stderr}`);
    return (await git.listTree(head)).entries.filter((e) => e.type === 'blob').length;
  }
  let n = 0;
  for (const e of (await git.listTree(head)).entries) {
    if (e.type !== 'blob') continue;
    const o = await git.readObject(e.sha);
    if (!o) throw new Error(`objeto ausente: ${e.path}`);
    const p = join(dir, ...e.path.split('/'));
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, o.data);
    n++;
  }
  return n;
}

/** O que o modo "a partir de branch" do GitHub Pages NÃO envia (F7_DESENHO §4). */
export const isExcludedFromBranch = (path: string): boolean =>
  path.startsWith('.github/') || path === 'PUBLICAR.md' || path === 'vercel.json';

/** Árvore remota (blobs) da cabeça atual: caminho → hash. */
export async function remoteBlobs(git: FakeGitRemote): Promise<Map<string, string>> {
  const head = await git.head();
  const out = new Map<string, string>();
  if (!head) return out;
  for (const e of (await git.listTree(head)).entries) if (e.type === 'blob') out.set(e.path, e.sha);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Página: interface
// ---------------------------------------------------------------------------------------------------------------------

type Hook = { __vnboboEditor: { store: { getState(): { view: { ext: Record<string, unknown> } } } } };

/** O estado da janela do Publicar (só LEITURA, pelo gancho de teste). */
export interface PublishSnapshot {
  readonly phase: string | null;
  readonly destination: string | null;
  readonly plan: { planId: string; summary: Record<string, unknown> } | null;
  readonly result: { outDir: string; files: unknown[]; bytes: number; notes: string[] } | null;
  readonly outcome: { ok: boolean; siteUrl: string | null; live: boolean; at: string | null } | null;
  readonly failure: { code: string; message: string; whatToDo: string } | null;
}

export const publishState = (page: Page): Promise<PublishSnapshot> =>
  page.evaluate(() => {
    const v = ((window as unknown as Hook).__vnboboEditor.store.getState().view.ext['publish'] ?? {}) as Record<
      string,
      unknown
    >;
    return JSON.parse(
      JSON.stringify({
        phase: v['phase'] ?? null,
        destination: v['destination'] ?? null,
        plan: v['plan'] ?? null,
        result: v['result'] ?? null,
        outcome: v['outcome'] ?? null,
        failure: v['failure'] ?? null,
      }),
    ) as PublishSnapshot;
  });

/**
 * Espera a janela do Publicar numa das fases. Parou numa fase FINAL que não foi pedida (`failed`/`refused`) = erro na
 * hora com o motivo; no tempo esgotado, o erro diz a fase e a falha em que a janela ficou (W16: uma rodada da AC1 com a
 * máquina sem CPU esgotou os 10 min sem dizer onde estava).
 */
export async function waitPhase(page: Page, phases: readonly string[], timeoutMs = 600_000): Promise<string> {
  const where = async (): Promise<string> => {
    const s = await publishState(page).catch(() => null);
    return s
      ? `fase ${JSON.stringify(s.phase)}${s.failure ? ` — ${JSON.stringify(s.failure)}` : ''}`
      : 'janela fechada';
  };
  const h = await page
    .waitForFunction(
      (want) => {
        const el = document.querySelector('[data-testid="publish-dialog"]');
        const p = el?.getAttribute('data-phase') ?? null;
        if (p && want.includes(p)) return p;
        return p === 'failed' || p === 'refused' ? `!${p}` : null;
      },
      phases,
      { timeout: timeoutMs, polling: 100 },
    )
    .catch(async (e: unknown) => {
      throw new Error(`${(e as Error).message} — esperando ${phases.join('/')}; ${await where()}`);
    });
  const p = (await h.jsonValue()) as string;
  if (p.startsWith('!')) throw new Error(`o Publicar parou (esperando ${phases.join('/')}): ${await where()}`);
  return p;
}

/** Clique contado (o contador da página conta o `pointerdown`; aqui só o rótulo para o registro). */
export async function click(l: Locator, log: string[], label: string): Promise<void> {
  log.push(label);
  await l.click();
}

/** Pesquisar comandos (rótulo visível da faixa) → o comando pelo rótulo. */
export async function runBySearch(page: Page, query: string, label: string, log: string[]): Promise<void> {
  const box = page.getByRole('combobox', { name: 'Pesquisar comandos' });
  const option = page.getByRole('listbox', { name: 'Resultados da pesquisa' }).getByRole('option', { name: label });
  // a lista se refaz enquanto a pesquisa assenta (e fecha se o foco sair — ex.: uma janela que acabou de fechar):
  // até 3 tentativas, registrando os cliques de todas (são cliques da pessoa também)
  for (let attempt = 1; ; attempt++) {
    await click(box, log, 'Pesquisar comandos');
    await box.fill(query);
    await page.waitForTimeout(300);
    try {
      await option.first().waitFor({ timeout: 10_000 });
      log.push(label);
      await option.first().click({ timeout: 5_000 });
      return;
    } catch (e) {
      log.pop();
      if (attempt >= 3) throw e;
      await page.keyboard.press('Escape');
    }
  }
}

/** O botão Publicar da guia Jogo da faixa (abre a guia se preciso — registrado à parte). */
export async function ribbonPublish(page: Page, log: string[]): Promise<{ tabClicked: boolean }> {
  const tab = page.getByRole('tab', { name: 'Jogo' });
  let tabClicked = false;
  if ((await tab.getAttribute('aria-selected')) !== 'true') {
    await click(tab, log, 'guia Jogo');
    tabClicked = true;
  }
  const btn = page.getByTestId('ribbon').getByRole('button', { name: 'Publicar', exact: true });
  const target = (await btn.count()) ? btn.first() : page.locator('button[data-command="game.publish"]').first();
  await click(target, log, 'Publicar (faixa)');
  return { tabClicked };
}

/**
 * Configurar o destino GitHub Pages pela janela do Publicar (contado À PARTE do publicar): Pesquisar "publicar em" →
 * Publicar em… → Mudar destino → No GitHub Pages → usuário (o repositório vem sugerido pelo nome do projeto) → colar o
 * token → Conectar → Salvar destino → Fechar. Os botões que abrem o GitHub ("1. Criar o repositório", "2. Criar o
 * token") NÃO são clicados (abririam a internet) — o roteiro confere só os endereços deles.
 */
export async function configureGitHub(
  page: Page,
  opts: { owner: string; repo: string; token: string; onConnected?: () => Promise<void> },
): Promise<{ actions: number; labels: string[]; newRepoHref: string | null; ms: number; connectedText: string }> {
  const labels: string[] = [];
  const a0 = await actionCount(page);
  const t0 = performance.now();
  await runBySearch(page, 'publicar em', 'Publicar em…', labels);
  const dialog = page.getByTestId('publish-dialog');
  await dialog.waitFor();
  await click(dialog.getByRole('button', { name: 'Mudar destino' }), labels, 'Mudar destino');
  await click(page.getByRole('menuitem', { name: /^No GitHub Pages/ }), labels, 'No GitHub Pages');
  await page.getByTestId('deploy-setup').waitFor();
  const owner = dialog.getByLabel('Seu usuário (ou organização) no GitHub');
  await click(owner, labels, 'campo do usuário');
  await owner.fill(opts.owner);
  const repo = dialog.getByLabel('Repositório', { exact: true });
  const suggested = await repo.inputValue();
  if (suggested !== opts.repo) {
    await click(repo, labels, 'campo do repositório');
    await repo.fill(opts.repo);
  }
  // o endereço do botão "1. Criar o repositório" (o roteiro não abre a internet: lê o que a janela abriria)
  const newRepoHref = await page.evaluate(() => {
    const w = window as unknown as { open: (u: string) => unknown; __d2opened?: string[] };
    w.__d2opened = [];
    const real = w.open;
    w.open = (u: string) => {
      w.__d2opened!.push(u);
      return null;
    };
    (document.querySelector('[data-testid="deploy-gh-new-repo"]') as HTMLButtonElement | null)?.click();
    (document.querySelector('[data-testid="deploy-gh-new-token"]') as HTMLButtonElement | null)?.click();
    w.open = real;
    return w.__d2opened.join(' ');
  });
  const token = page.getByTestId('deploy-token');
  await click(token, labels, 'campo do token');
  await token.fill(opts.token);
  await click(dialog.getByRole('button', { name: 'Conectar' }), labels, 'Conectar');
  await page.getByTestId('deploy-connected').waitFor({ timeout: 60_000 });
  const connectedText = await page.getByTestId('deploy-connected').innerText();
  // fora da contagem (verificações do roteiro: "Limpar a área de transferência"…)
  const a = await actionCount(page);
  if (opts.onConnected) await opts.onConnected();
  const extra = (await actionCount(page)).n - a.n;
  await click(dialog.getByRole('button', { name: 'Salvar destino' }), labels, 'Salvar destino');
  await page.waitForFunction(
    () => document.querySelector('[data-testid="deploy-destination"]')?.getAttribute('data-destination') === 'gh',
    null,
    { timeout: 30_000 },
  );
  const ms = Math.round(performance.now() - t0);
  const a1 = await actionCount(page);
  return { actions: a1.n - a0.n - extra, labels, newRepoHref, ms, connectedText };
}

/**
 * O PUBLICAR com o destino já configurado: Publicar (faixa) → espera o RESUMO → Publicar agora → espera "No ar ✓".
 * Devolve os cliques (contador da página), os tempos e o resumo lido na janela.
 */
export async function publishTwoClicks(
  page: Page,
  onConfirm?: () => Promise<void>,
  /** "Publicar agora" com DUPLO clique (o 2º clique cai no mesmo lugar, já "Enviando…"). */
  opts: { dblclick?: boolean } = {},
): Promise<{
  actions: number;
  labels: string[];
  tabClicked: boolean;
  toConfirmMs: number;
  sendMs: number;
  totalMs: number;
  summaryText: string;
  /** O que se VÊ do resumo (`innerText`: os "Detalhes" fechados ficam de fora). */
  summaryVisible: string;
  /** O 2º clique caiu na janela (duplo clique): ela continuou aberta até o fim? */
  stayedOpen: boolean;
  warnings: string[];
  focusOnCancel: boolean;
  plan: PublishSnapshot['plan'];
  result: PublishSnapshot['result'];
  phase: string;
}> {
  const labels: string[] = [];
  const a0 = await actionCount(page);
  const t0 = performance.now();
  const { tabClicked } = await ribbonPublish(page, labels);
  const phase1 = await waitPhase(page, ['confirm', 'failed', 'refused', 'setup', 'done']);
  const toConfirmMs = Math.round(performance.now() - t0);
  if (phase1 !== 'confirm') {
    const s = await publishState(page);
    throw new Error(`o Publicar parou em "${phase1}": ${JSON.stringify(s.failure ?? s.result?.notes ?? null)}`);
  }
  const dialog = page.getByTestId('publish-dialog');
  const summaryText = (await page.getByTestId('deploy-summary').textContent()) ?? '';
  const summaryVisible = await page.getByTestId('deploy-summary').innerText();
  const warnings = (await page
    .getByTestId('deploy-warnings')
    .allTextContents()
    .catch(() => [])) as string[];
  await page.waitForTimeout(50);
  const focusOnCancel = await page.evaluate(
    () => (document.activeElement as HTMLElement | null)?.getAttribute('data-testid') === 'deploy-cancel',
  );
  const snap = await publishState(page);
  if (onConfirm) await onConfirm();
  const t1 = performance.now();
  const commitBtn = dialog.getByRole('button', { name: 'Publicar agora' });
  if (opts.dblclick) {
    labels.push('Publicar agora (duplo clique)');
    await commitBtn.dblclick();
  } else await click(commitBtn, labels, 'Publicar agora');
  // a janela tem de continuar aberta do envio ao "No ar ✓" (o 2º clique de um duplo clique não a fecha)
  const closedAt = page
    .getByTestId('publish-dialog')
    .waitFor({ state: 'detached', timeout: 600_000 })
    .then(() => true)
    .catch(() => false);
  const phase = await Promise.race([
    waitPhase(page, ['live', 'failed']),
    closedAt.then((closed) => (closed ? 'closed' : new Promise<string>(() => undefined))),
  ]);
  const sendMs = Math.round(performance.now() - t1);
  const a1 = await actionCount(page);
  return {
    actions: a1.n - a0.n,
    labels,
    tabClicked,
    toConfirmMs,
    sendMs,
    totalMs: toConfirmMs + sendMs,
    summaryText,
    summaryVisible,
    stayedOpen: phase !== 'closed',
    warnings,
    focusOnCancel,
    plan: snap.plan,
    result: snap.result,
    phase,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Canário e campos de segredo
// ---------------------------------------------------------------------------------------------------------------------

/** Registra, durante a vida da página, todo `input[type=password]` e todo `<form>` em volta do campo do token. */
export async function watchSecretFields(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __d2secret: string[] };
    w.__d2secret = [];
    const look = (): void => {
      if (document.querySelector('input[type="password"]')) w.__d2secret.push('input[type=password]');
      const t = document.querySelector('[data-testid="deploy-token"]');
      if (t?.closest('form')) w.__d2secret.push('<form> em volta do campo do token');
      if (t && (t as HTMLInputElement).type !== 'text')
        w.__d2secret.push(`campo do token type=${(t as HTMLInputElement).type}`);
    };
    const start = (): void => {
      new MutationObserver(look).observe(document.documentElement, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['type'],
      });
    };
    if (document.documentElement) start();
    else document.addEventListener('DOMContentLoaded', start);
  });
}

export const secretFieldHits = (page: Page): Promise<string[]> =>
  page.evaluate(() => [...new Set((window as unknown as { __d2secret?: string[] }).__d2secret ?? [])]);

/** Texto de tudo o que a página guarda: DOM, valores dos campos, `localStorage`, `sessionStorage`, IndexedDB. */
export async function browserStorageText(page: Page): Promise<{ text: string; parts: Record<string, number> }> {
  const r = await page.evaluate(async () => {
    const parts: Record<string, string> = {};
    parts['dom'] = document.documentElement.outerHTML;
    parts['inputs'] = [...document.querySelectorAll('input, textarea')]
      .map((i) => (i as HTMLInputElement).value)
      .join('\n');
    const dump = (s: Storage): string => {
      const out: string[] = [];
      for (let i = 0; i < s.length; i++) {
        const k = s.key(i) ?? '';
        out.push(`${k}=${s.getItem(k) ?? ''}`);
      }
      return out.join('\n');
    };
    parts['localStorage'] = dump(localStorage);
    parts['sessionStorage'] = dump(sessionStorage);
    const idb: string[] = [];
    const blobs: Blob[] = [];
    const replacer = (_k: string, v: unknown): unknown => {
      if (v instanceof Blob) {
        blobs.push(v);
        return `[blob ${v.size}]`;
      }
      if (v instanceof ArrayBuffer) return new TextDecoder('latin1').decode(new Uint8Array(v));
      if (ArrayBuffer.isView(v))
        return new TextDecoder('latin1').decode(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
      return v;
    };
    for (const info of await indexedDB.databases()) {
      if (!info.name) continue;
      const db = await new Promise<IDBDatabase | null>((ok) => {
        const rq = indexedDB.open(info.name as string);
        rq.onsuccess = () => ok(rq.result);
        rq.onerror = () => ok(null);
        rq.onupgradeneeded = () => {
          rq.transaction?.abort();
          ok(null);
        };
      });
      if (!db) continue;
      for (const name of [...db.objectStoreNames]) {
        const rows = await new Promise<unknown[]>((ok) => {
          try {
            const rq = db.transaction(name, 'readonly').objectStore(name).getAll();
            rq.onsuccess = () => ok(rq.result as unknown[]);
            rq.onerror = () => ok([]);
          } catch {
            ok([]);
          }
        });
        idb.push(`${info.name}/${name}: ${JSON.stringify(rows, replacer)}`);
      }
      db.close();
    }
    for (const b of blobs)
      if (b.size <= 8 * 1024 * 1024) idb.push(new TextDecoder('latin1').decode(await b.arrayBuffer()));
    parts['indexedDB'] = idb.join('\n');
    return parts;
  });
  const cookies = (await page.context().cookies()).map((c) => `${c.name}=${c.value}`).join('\n');
  const all = { ...r, cookies };
  return {
    text: Object.values(all).join('\n'),
    parts: Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v.length])),
  };
}

/** Ocorrências do canário (texto, base64, hex, URL…) num texto ou nos bytes. */
export const canaryHits = (x: string | Uint8Array): number => findCanary(x).length;

/** Texto interno (número de tarefa, caminho de documento) visível na janela. */
export const internalTextIn = (text: string): string[] => [
  ...new Set(text.match(new RegExp(INTERNAL_TEXT.source, 'g')) ?? []),
];

export { CANARY_TOKEN };

/** Tamanho de uma pasta (bytes, arquivos). */
export function dirSize(dir: string): { bytes: number; files: number } {
  let bytes = 0;
  let files = 0;
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) {
        bytes += statSync(p).size;
        files++;
      }
    }
  };
  if (existsSync(dir)) walk(dir);
  return { bytes, files };
}
