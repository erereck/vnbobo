/**
 * `planDeploy` PURO e as regras do site (F7_DESENHO §3, §10): novos/alterados/removidos/mantidos, o que vai na rede
 * (um por conteúdo), excluídos por alvo, limites, e a defesa: o plano NUNCA remove um arquivo citado pelo
 * `build.json` PUBLICADO (critério D1 (h): duas reconstruções locais sem publicar).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { limitRefusals, planDeploy, type PlanDeployInput } from '../src/plan.ts';
import { citedPaths, exclusionReason, parseBuildManifest, partitionForTarget, retainedPaths } from '../src/rules.ts';
import type { DeployTarget, HashedFile } from '../src/types.ts';

const PKG = join(import.meta.dirname, '..');
const target: DeployTarget = {
  id: 'gh',
  kind: 'github-pages',
  account: 'github:fulano/jogo',
  owner: 'fulano',
  repo: 'jogo',
  branch: 'main',
  mode: 'branch',
  history: 'current-only',
};
const f = (path: string, hash: string, size = 10): HashedFile => ({ path, hash, size });

function input(local: HashedFile[], remote: HashedFile[] | null, over: Partial<PlanDeployInput> = {}): PlanDeployInput {
  return {
    target,
    local: { files: local, excluded: [], digest: 'd' },
    remote: { head: remote ? 'cabeca' : null, files: remote },
    published: null,
    destination: { kind: 'github-pages', host: 'github' },
    siteUrl: 'https://fulano.github.io/jogo/',
    hideFromSearch: true,
    ...over,
  };
}

describe('planDeploy — diferença local × remoto', () => {
  it('novos, alterados, removidos, mantidos; transfer só do conteúdo que o alvo não tem', () => {
    const plan = planDeploy(
      input(
        [f('index.html', 'h1'), f('game/a.json', 'h2b'), f('game/novo.json', 'h3'), f('game/renomeado.json', 'h4')],
        [f('index.html', 'h1'), f('game/a.json', 'h2a'), f('game/velho.json', 'h5'), f('game/antes.json', 'h4')],
      ),
    );
    expect(plan.summary.files).toEqual({ new: 2, changed: 1, removed: 2, kept: 1 });
    expect(plan.upload.map((x) => x.path)).toEqual(['game/a.json', 'game/novo.json', 'game/renomeado.json']);
    // o renomeado tem o MESMO conteúdo de um arquivo do remoto: não viaja de novo
    expect(plan.transfer.map((x) => x.path)).toEqual(['game/a.json', 'game/novo.json']);
    expect(plan.summary.bytesOnWire).toBe(20);
    expect(plan.remove).toEqual(['game/antes.json', 'game/velho.json']);
    expect(plan.finalFiles.map((x) => x.path)).toEqual([
      'game/a.json',
      'game/novo.json',
      'game/renomeado.json',
      'index.html',
    ]);
    expect(plan.remoteHead).toBe('cabeca');
  });

  it('conteúdo repetido no próprio envio vai uma vez só; wireBytes/wireOverhead somam na rede', () => {
    const plan = planDeploy(
      input([f('a', 'x', 100), f('b', 'x', 100), f('c', 'y', 50)], null, {
        remote: { head: null, files: [] },
        wireBytes: (x) => x.size / 2,
        wireOverhead: 7,
      }),
    );
    expect(plan.transfer.map((x) => x.path)).toEqual(['a', 'c']);
    expect(plan.summary.bytesOnWire).toBe(50 + 25 + 7);
  });

  it('modo Cloudflare (a hospedagem não lista; diz o que FALTA): só o que falta viaja', () => {
    const plan = planDeploy(
      input([f('a', 'x'), f('b', 'y'), f('c', 'z')], null, { remote: { head: null, files: null, missing: ['y'] } }),
    );
    expect(plan.transfer.map((x) => x.path)).toEqual(['b']);
    expect(plan.summary.files).toEqual({ new: 1, changed: 0, removed: 0, kept: 2 });
  });

  it('preserve: o que o remoto deve manter (.github/** no GitHub) fica, sem contar como removido', () => {
    const plan = planDeploy(
      input([f('index.html', 'h1')], [f('index.html', 'h1'), f('.github/workflows/deploy.yml', 'w')], {
        remote: {
          head: 'c',
          files: [f('index.html', 'h1'), f('.github/workflows/deploy.yml', 'w')],
          preserve: (p) => p.startsWith('.github/'),
        },
      }),
    );
    expect(plan.remove).toEqual([]);
    expect(plan.finalFiles.map((x) => x.path)).toEqual(['.github/workflows/deploy.yml', 'index.html']);
  });

  it('limites: o que passa vira limit.over (o motorista recusa antes de enviar)', () => {
    const vercel: DeployTarget = { id: 'vc', kind: 'vercel', account: 'vercel:fulano', project: 'jogo' };
    const plan = planDeploy(
      input([f('index.html', 'h', 60_000_000), f('game/x.webp', 'i', 60_000_000)], [], { target: vercel }),
    );
    expect(limitRefusals(plan).join(' ')).toContain('O site tem 120 MB e a Vercel (plano grátis) aceita até 100 MB.');
  });
});

describe('planDeploy — a versão PUBLICADA nunca perde arquivo (F7_DESENHO §10; critério D1 (h))', () => {
  it('duas reconstruções locais sem publicar: os pedaços da versão no ar ficam; só sai o que nenhuma cita', () => {
    // no ar: versão A (pedaço p.0.aaaa); 1ª reconstrução local (B) não foi publicada; 2ª (C) é a que vai agora
    const remoteA = [
      f('index.html', 'i'),
      f('game/build.json', 'bjA'),
      f('game/chapters/c/p.0.aaaa1111.json', 'A0'),
      f('game/chapters/c/q.0.qqqq1111.json', 'Q0'),
      f('game/media/sobra.webp', 'S'),
    ];
    const publishedA = new Set(['game/chapters/c/p.0.aaaa1111.json', 'game/chapters/c/q.0.qqqq1111.json']);
    const localC = [
      f('index.html', 'i'),
      f('game/build.json', 'bjC'),
      f('game/chapters/c/p.0.cccc3333.json', 'C0'),
      f('game/chapters/c/q.0.qqqq1111.json', 'Q0'),
    ];
    const plan = planDeploy(input(localC, remoteA, { published: { cited: publishedA } }));
    expect(plan.protectedByPublished).toEqual(['game/chapters/c/p.0.aaaa1111.json']);
    expect(plan.remove).toEqual(['game/media/sobra.webp']);
    expect(plan.finalFiles.map((x) => x.path)).toContain('game/chapters/c/p.0.aaaa1111.json');
    // o pedaço da reconstrução B (nunca publicada) não está em lugar nenhum: nada a fazer com ele
    expect(plan.finalFiles.map((x) => x.path).some((p) => p.includes('bbbb'))).toBe(false);
  });

  it('citado pela publicada e ausente da listagem remota: usa a cópia baixada do site no ar; sem cópia, avisa', () => {
    const plan = planDeploy(
      input([f('game/build.json', 'novo')], null, {
        remote: { head: null, files: null, missing: [] },
        published: {
          cited: new Set(['game/chapters/x.0.json', 'game/chapters/y.0.json']),
          available: [f('game/chapters/x.0.json', 'X')],
        },
      }),
    );
    expect(plan.protectedByPublished).toEqual(['game/chapters/x.0.json']);
    expect(plan.summary.warnings.map((w) => w.code)).toContain('publishedMissing');
  });
});

describe('regras do site', () => {
  it('excluídos por alvo (kit, licenças no itch, retidos nos pacotes locais)', () => {
    const paths = [
      '.github/workflows/deploy.yml',
      'PUBLICAR.md',
      'vercel.json',
      '_headers',
      '.nojekyll',
      'CNAME',
      'game/fonts/LICENSE-x.txt',
      'game/retained.json',
      'game/chapters/c/velho.json',
      'game/chapters/c/atual.json',
      'index.html',
    ];
    const opts = {
      currentCited: new Set(['game/chapters/c/atual.json']),
      retained: new Set(['game/chapters/c/velho.json']),
    };
    const out = (kind: Parameters<typeof exclusionReason>[0]) =>
      paths.filter((p) => exclusionReason(kind, p, opts) === null);
    expect(out('github-pages')).toEqual([
      '_headers',
      '.nojekyll',
      'CNAME',
      'game/fonts/LICENSE-x.txt',
      'game/retained.json',
      'game/chapters/c/velho.json',
      'game/chapters/c/atual.json',
      'index.html',
    ]);
    expect(out('cloudflare-workers')).toEqual([
      '_headers',
      'game/fonts/LICENSE-x.txt',
      'game/retained.json',
      'game/chapters/c/velho.json',
      'game/chapters/c/atual.json',
      'index.html',
    ]);
    expect(out('vercel')).toEqual([
      'vercel.json',
      'game/fonts/LICENSE-x.txt',
      'game/retained.json',
      'game/chapters/c/velho.json',
      'game/chapters/c/atual.json',
      'index.html',
    ]);
    expect(out('itch-zip')).toEqual(['game/chapters/c/atual.json', 'index.html']);
    expect(out('zip')).toEqual([
      '.github/workflows/deploy.yml',
      'PUBLICAR.md',
      'vercel.json',
      '_headers',
      '.nojekyll',
      'CNAME',
      'game/fonts/LICENSE-x.txt',
      'game/chapters/c/atual.json',
      'index.html',
    ]);
    const part = partitionForTarget(
      'github-pages',
      paths.map((p) => ({ path: p, size: 1 })),
      { mode: 'workflow' },
    );
    expect(part.excluded.find((e) => e.path.startsWith('.github/'))?.reason).toMatch(/fica o do repositório/);
  });

  it('citedPaths: imagens, mídia, fonts.css, pedaços, tabelas e scripts — caminhos do site, sem "../"', () => {
    const m = parseBuildManifest(
      JSON.stringify({
        format: 'novelo-build/1',
        images: { a: { file: 'media/a.webp' }, b: { file: 'media/a.webp' } },
        media: { m: { file: 'media/m.m4a' } },
        fontsCss: 'fonts/fonts.css',
        sections: { 'c/s': ['chapters/c/s.0.json', '../fora.json'] },
        tables: { t: 'data/t.json' },
        scripts: { s: 'scripts/s.js' },
      }),
    );
    expect(m).not.toBeNull();
    expect([...citedPaths(m as NonNullable<typeof m>)].sort()).toEqual([
      'game/chapters/c/s.0.json',
      'game/data/t.json',
      'game/fonts/fonts.css',
      'game/media/a.webp',
      'game/media/m.m4a',
      'game/scripts/s.js',
    ]);
    expect(parseBuildManifest('{"format":"outro"}')).toBeNull();
    expect(parseBuildManifest('não é json')).toBeNull();
  });

  it('retainedPaths aceita { files }, { sections } e lista; lixo = vazio', () => {
    expect([...retainedPaths('{"files":["chapters/c/a.json","game/chapters/c/b.json"]}')]).toEqual([
      'game/chapters/c/a.json',
      'game/chapters/c/b.json',
    ]);
    expect([...retainedPaths('{"sections":{"c/s":["chapters/c/s.0.x.json"]}}')]).toEqual([
      'game/chapters/c/s.0.x.json',
    ]);
    expect([...retainedPaths('["chapters/z.json","../x"]')]).toEqual(['game/chapters/z.json']);
    expect(retainedPaths('{{').size).toBe(0);
    expect(retainedPaths(null).size).toBe(0);
  });
});

describe('pureza (candidatos ao tsconfig.src.json)', () => {
  it('plan.ts e rules.ts só importam módulos puros do pacote', () => {
    const pure = new Set(['./limits.ts', './rules.ts', './types.ts', './config.ts']);
    for (const file of ['src/plan.ts', 'src/rules.ts']) {
      const code = readFileSync(join(PKG, file), 'utf8');
      for (const m of code.matchAll(/from\s*['"]([^'"]+)['"]/g))
        expect(pure.has(m[1] ?? ''), `${file}: ${m[1]}`).toBe(true);
    }
  });
});
