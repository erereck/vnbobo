/**
 * `vnbobo roteiro` (F8.03a, marco C) — integração e concorrência (F8_DESENHO §3.5; ROTEIRO.md §8): sem `--integrar` o
 * travamento é SÓ LEITURA (duas gerações ao mesmo tempo, com escopos e saídas diferentes, não gravam nada na pasta do
 * roteiro); com `--integrar`, a trava `.roteiro.lock` (uma 2ª integração ESPERA — processo de verdade —, prazo
 * esgotado = mensagem, trava de PID morto retomada com aviso); duas integrações de escopos diferentes ao mesmo tempo não
 * perdem entrada e gravam os MESMOS IDs que a geração provisória mostrou; e um save feito antes de regenerar carrega
 * depois (`restoreSave` do runtime, puro) no slide certo. Roteiro SINTÉTICO numa pasta temporária fora do repositório.
 */
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildProjectIndex, type Project, type SaveData, type SectionFile } from '@vnbobo/format';
import { enterSlide, newGameState, restoreSave, snapshotSave } from '@vnbobo/runtime/core';
import type { SceneIdLock } from '@vnbobo/screenplay';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { main } from '../src/index.ts';
import { writeAtomic } from '../src/screenplay/generate.ts';
import { acquireFolderLock, LOCK_FILE } from '../src/screenplay/lock.ts';
import { capture, conformidadeWorld, tempRoot } from './roteiro-mundo.ts';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const BIN = join(REPO_ROOT, 'packages', 'cli', 'src', 'bin.ts');

async function roteiro(args: string[]): Promise<{ code: number; text: string }> {
  const io = capture();
  const code = await main(['roteiro', ...args], io);
  return { code, text: io.text() };
}

interface Proc {
  code: number | null;
  out: string;
}

/** O comando num PROCESSO de verdade (`node packages/cli/src/bin.ts roteiro …`). */
function spawnRoteiro(args: string[], agent: string, onOut?: (text: string) => void): Promise<Proc> {
  return new Promise((done) => {
    const child = spawn(process.execPath, [BIN, 'roteiro', ...args], {
      cwd: REPO_ROOT,
      env: { ...process.env, VNBOBO_AGENTE: agent },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    const take = (d: Buffer): void => {
      out += d.toString();
      onOut?.(out);
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.on('close', (code) => done({ code, out }));
  });
}

/** Os travamentos da pasta do roteiro (relativo → conteúdo). */
function locksIn(folder: string): Record<string, SceneIdLock> {
  const out: Record<string, SceneIdLock> = {};
  const walk = (abs: string, rel: string): void => {
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(join(abs, e.name), r);
      else if (e.name.endsWith('.ids.json'))
        out[r] = JSON.parse(readFileSync(join(abs, e.name), 'utf8')) as SceneIdLock;
    }
  };
  walk(folder, '');
  return out;
}

const clearLocks = (folder: string): void => {
  for (const rel of Object.keys(locksIn(folder))) rmSync(join(folder, rel));
};

/** Caixas (falas e narrações) de um `.vnr`: o que o travamento guarda, na ordem. */
const BOX_RE = /^\s*(>|[A-Z][A-Z0-9_]*\s*(\([^)]*\))?\s*(\[[^\]]*\])?\s*:)/;
const boxLines = (text: string): number[] =>
  text
    .split(/\r?\n/)
    .map((l, i) => (BOX_RE.test(l) ? i : -1))
    .filter((i) => i >= 0);

function projectAt(dir: string): { project: Project; sections: SectionFile[] } {
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const sections = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  return { project, sections };
}

/** Todos os IDs de um projeto gerado (slides, objetos, itens de escolha). */
function allIds(dir: string): Set<string> {
  const { sections } = projectAt(dir);
  const out = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v === 'string') {
      if (/^[a-z0-9_]+\.s[0-9A-Z]{26}(\/[0-9A-Z]{26})?$/i.test(v)) out.add(v);
      return;
    }
    if (Array.isArray(v)) for (const x of v) walk(x);
    else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x);
  };
  walk(sections);
  return out;
}

const lockIds = (l: SceneIdLock): string[] => [
  ...l.caixas.map((c) => c.id),
  ...Object.values(l.passos),
  ...Object.values(l.objetos),
  ...Object.values(l.opcoes),
];

describe('vnbobo roteiro — integração, trava e concorrência', { timeout: 240_000 }, () => {
  let root: string;
  let folder: string;
  let cache: string;
  const out = (tag: string): string => join(root, `projeto-${tag}`);
  beforeAll(async () => {
    root = tempRoot('integrar');
    ({ folder } = await conformidadeWorld(root));
    cache = join(root, 'cache');
    const c1 = await roteiro([folder, '--catalogar', join(folder, 'imagens'), '--cache', cache]);
    expect(c1.code, c1.text).toBe(0);
    const c2 = await roteiro([folder, '--catalogar', join(folder, 'sons'), '--cache', cache]);
    expect(c2.code, c2.text).toBe(0);
    for (const tag of ['a', 'b', 'provisorio']) {
      const r = await roteiro([folder, '--dir', out(tag), '--cache', cache]);
      expect(r.code, r.text).toBe(0);
    }
  }, 120_000);
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('sem --integrar: duas gerações ao MESMO tempo (escopos e saídas diferentes) não gravam travamento nem trava', async () => {
    const [a, b] = await Promise.all([
      spawnRoteiro([folder, '--dir', out('a'), '--cache', cache, '--cenas', 'parque'], 'autor-a'),
      spawnRoteiro([folder, '--dir', out('b'), '--cache', cache, '--capitulos', 'cap2'], 'autor-b'),
    ]);
    expect(a.code, a.out).toBe(0);
    expect(b.code, b.out).toBe(0);
    expect(a.out).toContain('(grave com --integrar)');
    expect(Object.keys(locksIn(folder))).toEqual([]);
    expect(existsSync(join(folder, LOCK_FILE))).toBe(false);
  });

  it('a trava: a 2ª integração (processo de verdade) ESPERA e grava depois; prazo esgotado = mensagem; PID morto = retomada com aviso', async () => {
    // segura a trava neste processo; o filho espera até ela sair
    const release = await acquireFolderLock(folder, { agent: 'teste-segurando' });
    let released = false;
    const free = (): void => {
      if (!released) {
        released = true;
        release();
      }
    };
    const safety = setTimeout(free, 60_000);
    const child = await spawnRoteiro(
      [folder, '--dir', out('trava'), '--cache', cache, '--integrar'],
      'autor-espera',
      (text) => {
        if (text.includes('Esperando outra integração terminar')) setTimeout(free, 500);
      },
    );
    clearTimeout(safety);
    free();
    expect(child.code, child.out).toBe(0);
    expect(child.out).toContain('Esperando outra integração terminar (agente teste-segurando');
    expect(child.out).toMatch(/Travamentos gravados: /);
    expect(Object.keys(locksIn(folder)).length).toBe(10);
    expect(existsSync(join(folder, LOCK_FILE))).toBe(false);
    // prazo esgotado: mensagem clara, nada gravado
    clearLocks(folder);
    const hold = await acquireFolderLock(folder, { agent: 'outro-autor' });
    const msgs: string[] = [];
    await expect(
      acquireFolderLock(folder, { agent: 'eu', waitMs: 300, pollMs: 50, log: (m) => msgs.push(m) }),
    ).rejects.toThrow(/outra integração está em andamento na pasta do roteiro \(\.roteiro\.lock\)/);
    expect(msgs.join('\n')).toContain('agente outro-autor');
    hold();
    // trava de um processo que MORREU: retomada com aviso
    const deadPid = 2_147_483_000; // nenhum processo tem este PID
    writeFileSync(
      join(folder, LOCK_FILE),
      JSON.stringify({ agente: 'sumiu', pid: deadPid, hora: '2026-10-25T10:00:00.000Z' }),
    );
    const logs: string[] = [];
    const again = await acquireFolderLock(folder, { agent: 'eu', waitMs: 300, log: (m) => logs.push(m) });
    expect(logs.join('\n')).toMatch(
      /trava \.roteiro\.lock de uma integração que não terminou \(agente sumiu, PID \d+.*\): retomada/,
    );
    again();
    expect(existsSync(join(folder, LOCK_FILE))).toBe(false);
  });

  it('duas integrações de escopos diferentes ao MESMO tempo: 0 entrada perdida e os IDs gravados = os provisórios mostrados antes', async () => {
    clearLocks(folder);
    const provisional = allIds(out('provisorio'));
    const [a, b] = await Promise.all([
      spawnRoteiro(
        [folder, '--dir', out('a'), '--cache', cache, '--integrar', '--cenas', 'abertura,parque'],
        'autor-a',
      ),
      spawnRoteiro([folder, '--dir', out('b'), '--cache', cache, '--integrar', '--capitulos', 'cap2'], 'autor-b'),
    ]);
    expect(a.code, a.out).toBe(0);
    expect(b.code, b.out).toBe(0);
    const locks = locksIn(folder);
    expect(Object.keys(locks).sort()).toEqual([
      'cap1/abertura.ids.json',
      'cap1/parque.ids.json',
      'cap2/estacao.ids.json',
      'cap2/lembranca.ids.json',
    ]);
    // depois, o resto (sem escopo): todas as cenas travadas
    const rest = await roteiro([folder, '--dir', out('a'), '--cache', cache, '--integrar']);
    expect(rest.code, rest.text).toBe(0);
    const all = locksIn(folder);
    expect(Object.keys(all).length).toBe(10);
    for (const [rel, lock] of Object.entries(all)) {
      const vnr = readFileSync(join(folder, rel.replace(/\.ids\.json$/, '.vnr')), 'utf8');
      expect(lock.caixas.length, rel).toBe(boxLines(vnr).length); // 0 entrada perdida
      if (rel in locks) expect(lock, rel).toEqual(locks[rel]); // a integração do resto não mexeu nas já gravadas
      for (const id of lockIds(lock)) expect(provisional.has(id), `${rel}: ${id}`).toBe(true); // provisório = gravado
    }
    // e o projeto integrado tem exatamente os IDs da geração provisória
    expect([...allIds(out('a'))].sort()).toEqual([...provisional].sort());
  });

  it('um save feito antes de regenerar carrega depois (restoreSave) e cai no slide certo: o da caixa apagada vai à vizinha', async () => {
    const dir = out('a');
    const before = projectAt(dir);
    const lockPath = join(folder, 'cap2', 'lembranca.ids.json');
    const lock0 = JSON.parse(readFileSync(lockPath, 'utf8')) as SceneIdLock;
    const gone = lock0.caixas[1]!.id; // a 2ª caixa da cena (vai ser apagada)
    const kept = lock0.caixas[2]!.id; // a 3ª (fica)
    const saveAt = (slide: string): SaveData => {
      const index = buildProjectIndex(before.project);
      const s = newGameState(before.project, { chapter: 'cap2', seed: 'teste' });
      enterSlide(s, slide, index, 'start');
      return snapshotSave(s, before.project, '1', new Date('2026-10-25T12:00:00.000Z'), 'current');
    };
    const saveGone = saveAt(gone);
    const saveKept = saveAt(kept);
    // apaga a 2ª caixa da cena e integra de novo
    const vnrPath = join(folder, 'cap2', 'lembranca.vnr');
    const text = readFileSync(vnrPath, 'utf8');
    const lines = text.split('\n');
    lines.splice(boxLines(text)[1] as number, 1);
    writeFileSync(vnrPath, lines.join('\n'));
    try {
      const r = await roteiro([folder, '--dir', dir, '--cache', cache, '--integrar']);
      expect(r.code, r.text).toBe(0);
      const after = projectAt(dir);
      const index = buildProjectIndex(after.project);
      const exists = new Set(after.sections.flatMap((s) => s.slides.map((x) => x.id)));
      expect(exists.has(gone)).toBe(false);
      const target = after.project.redirects?.slides?.[gone];
      expect(target && exists.has(target)).toBe(true);
      const lock1 = JSON.parse(readFileSync(lockPath, 'utf8')) as SceneIdLock;
      expect(lock1.redirects[gone]).toBe(target);
      expect(target).toBe(kept); // a vizinha de baixo (a caixa seguinte, que ficou)
      const rg = restoreSave(saveGone, after.project, index);
      expect(rg.state.slideId).toBe(target);
      expect(rg.state.chapterId).toBe('cap2');
      const rk = restoreSave(saveKept, after.project, index);
      expect(rk.state.slideId).toBe(kept); // ID estável: o mesmo slide
      expect(rk.relocated ?? false).toBe(false);
    } finally {
      writeFileSync(vnrPath, text);
    }
  });

  // correção final da F8.03a (achado do verificador): o <cena>.ids.json era gravado NO LUGAR; uma geração sem
  // --integrar (que não pega a trava) lendo ao mesmo tempo podia ver JSON truncado e falhar com "dados.travamento"
  it('o travamento é gravado de uma vez (temporário + renomeação): um leitor ao MESMO tempo nunca vê JSON pela metade', async () => {
    const p = join(root, 'atomico.ids.json');
    const LAST = 40;
    const big = (n: number): string =>
      `${JSON.stringify({ n, caixas: Array.from({ length: 20_000 }, (_, i) => ({ chave: `k${i}`, id: `id${n}-${i}` })) }, null, 2)}\n`;
    writeAtomic(p, big(0));
    // o leitor: OUTRO processo, lendo sem parar até ver a última versão (ou 60 s)
    const reader = [
      "const fs = require('node:fs');",
      'const p = process.argv[1];',
      'let reads = 0, bad = 0, missing = 0, last = -1;',
      'const end = Date.now() + 60000;',
      `while (Date.now() < end && last < ${LAST}) {`,
      '  let t;',
      '  try { t = fs.readFileSync(p, "utf8"); } catch (e) { missing++; continue; }',
      '  reads++;',
      '  try { last = JSON.parse(t).n; } catch { bad++; }',
      '}',
      'process.stdout.write(JSON.stringify({ reads, bad, missing, last }));',
    ].join('\n');
    const child = spawn(process.execPath, ['-e', reader, p], { stdio: ['ignore', 'pipe', 'pipe'] });
    let outText = '';
    child.stdout.on('data', (d: Buffer) => (outText += d.toString()));
    const done = new Promise<number | null>((r) => child.on('close', r));
    for (let n = 1; n <= LAST; n++) {
      writeAtomic(p, big(n));
      await new Promise((r) => setTimeout(r, 5));
    }
    expect(await done).toBe(0);
    const got = JSON.parse(outText) as { reads: number; bad: number; missing: number; last: number };
    expect(got.last).toBe(LAST);
    expect(got.reads).toBeGreaterThan(LAST);
    expect(got.bad, JSON.stringify(got)).toBe(0); // nenhum JSON pela metade
    expect(got.missing, JSON.stringify(got)).toBe(0); // e o arquivo nunca "sumiu" (= travamento vazio para quem lê)
    expect(readdirSync(root).filter((f) => f.includes('.tmp-'))).toEqual([]); // nenhum temporário sobrando
    expect((JSON.parse(readFileSync(p, 'utf8')) as { n: number }).n).toBe(LAST);
    // a integração de verdade também não deixa temporário na pasta do roteiro
    const left: string[] = [];
    const walk = (d: string): void => {
      for (const e of readdirSync(d, { withFileTypes: true }))
        if (e.isDirectory()) walk(join(d, e.name));
        else if (e.name.includes('.tmp-')) left.push(e.name);
    };
    walk(folder);
    expect(left).toEqual([]);
  });
});
