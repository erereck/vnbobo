/**
 * W15 (F7, fechamento — o formato reaberto pelo T1, 21/10/2026): um caso por campo/regra aditiva. Tudo OPCIONAL e
 * compatível (sem `novelo/2`, nenhum dado gravado antes fica inválido). Dados SINTÉTICOS.
 *
 * - G4: `BuildManifest.projectSha256` + `sha256Hex` puro (= `node:crypto`);
 * - G13: `AssetEntry.derivedFrom` (validador, integridade, regra de uso `withDerivationSources`) e `clrChange.tolerance`;
 * - L07 3: `left(s, n)` e `slice(x, a, b?)` na linguagem de expressões (o ⌫ do Teclado de senha);
 * - L04-A 4: o nome dos módulos de SCRIPT (`scriptModuleIdIssues`: as frases da CLI; a integridade só AVISA).
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_ARITY,
  checkExpr,
  checkProjectIntegrity,
  derivationIssues,
  derivationSource,
  evalExpr,
  contextFromRecord,
  isScriptModuleEntry,
  scriptModuleIdIssues,
  scriptModuleIdProblem,
  sha256Hex,
  validateBuildManifest,
  validateProject,
  validateSectionFile,
  withDerivationSources,
  type AssetEntry,
  type BuildManifest,
  type Issue,
  type Project,
  type SectionFile,
} from '../src/index.ts';
import { loadMinimal } from './fixture.ts';

const nodeSha = (s: string | Uint8Array): string => createHash('sha256').update(s).digest('hex');

function minimalManifest(extra: Partial<BuildManifest> = {}): BuildManifest {
  return {
    format: 'novelo-build/1',
    projectId: 'minimal',
    builtAt: '2026-10-21T12:00:00.000Z',
    engineVersion: '0.0.0',
    images: {},
    media: {},
    fontsCss: 'fonts/fonts.css',
    sections: { 'demo/main': ['chapters/demo/main.0.0123abcd.json'] },
    chunkSlides: 50,
    tables: {},
    totalBytes: 1,
    ...extra,
  };
}

const warningsOf = (issues: Issue[], path: RegExp): string[] =>
  issues.filter((i) => path.test(i.path)).map((i) => `${i.severity}: ${i.message}`);

describe('G4 — BuildManifest.projectSha256 e sha256Hex puro', () => {
  it('sha256Hex = node:crypto (vetores conhecidos, blocos de borda, UTF-8)', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    // 55, 56, 63, 64, 65 bytes (um ou dois blocos de preenchimento) e um texto grande com acentos e emoji
    for (const n of [55, 56, 63, 64, 65, 119, 120, 1000]) expect(sha256Hex('x'.repeat(n))).toBe(nodeSha('x'.repeat(n)));
    const text = JSON.stringify({
      título: 'Ação — "fala" ☕ 🎮',
      linhas: Array.from({ length: 2000 }, (_, i) => `ç${i}`),
    });
    expect(sha256Hex(text)).toBe(nodeSha(text));
    const bytes = new Uint8Array(70_001).map((_, i) => (i * 31) & 0xff);
    expect(sha256Hex(bytes)).toBe(nodeSha(bytes));
  });

  it('o validador aceita o campo (64 hex minúsculos) e o manifesto sem ele; recusa outro formato', () => {
    expect(validateBuildManifest(minimalManifest()).ok).toBe(true);
    const ok = validateBuildManifest(minimalManifest({ projectSha256: nodeSha('{}') }));
    expect(ok.ok).toBe(true);
    expect(ok.ok && ok.warnings).toEqual([]);
    for (const bad of ['ABC', nodeSha('{}').toUpperCase(), nodeSha('{}').slice(1), `${nodeSha('{}')}0`]) {
      const r = validateBuildManifest(minimalManifest({ projectSha256: bad }));
      expect(r.ok, bad).toBe(false);
    }
  });
});

describe('G13 — AssetEntry.derivedFrom e a regra de uso', () => {
  const entry = (extra: Partial<AssetEntry> = {}): AssetEntry => ({
    kind: 'image',
    mime: 'image/png',
    file: 'assets/aaaaaaaaaaaaaaaa.png',
    bytes: 10,
    originalName: 'x.png',
    origin: [],
    ...extra,
  });

  it('validador: aceita os 3 `op` (com e sem `at`), recusa `op` desconhecido e `asset` que não é ID', () => {
    const { project } = loadMinimal() as { project: Project };
    const src = Object.keys(project.assets)[0] as string;
    for (const op of ['removeBackground', 'transparentColor', 'replace'] as const) {
      const p = structuredClone(project);
      p.assets['d4d4d4d4d4d4d4d4'] = entry({ derivedFrom: { asset: src, op, at: '2026-10-21T12:00:00Z' } });
      p.assets['e5e5e5e5e5e5e5e5'] = entry({ derivedFrom: { asset: src, op } });
      const r = validateProject(p);
      expect(r.ok, op).toBe(true);
      expect(r.ok && r.warnings, op).toEqual([]);
    }
    const bad = structuredClone(project) as unknown as { assets: Record<string, unknown> };
    bad.assets['d4d4d4d4d4d4d4d4'] = entry({ derivedFrom: { asset: src, op: 'blur' as 'replace' } });
    expect(validateProject(bad).ok).toBe(false);
    bad.assets['d4d4d4d4d4d4d4d4'] = entry({ derivedFrom: { asset: 'foto.png', op: 'replace' } });
    expect(validateProject(bad).ok).toBe(false);
  });

  it('regra de USO: a origem de uma derivada usada conta como usada (transitiva, sem laço num ciclo)', () => {
    const assets: Record<string, AssetEntry> = {
      a: entry(),
      b: entry({ derivedFrom: { asset: 'a', op: 'removeBackground' } }),
      c: entry({ derivedFrom: { asset: 'b', op: 'replace' } }),
      x: entry({ derivedFrom: { asset: 'y', op: 'replace' } }),
      y: entry({ derivedFrom: { asset: 'x', op: 'replace' } }),
      z: entry(),
    };
    expect([...withDerivationSources(new Set(['c']), assets)].sort()).toEqual(['a', 'b', 'c']);
    expect([...withDerivationSources(new Set(['x']), assets)].sort()).toEqual(['x', 'y']);
    expect([...withDerivationSources(new Set(['z']), assets)]).toEqual(['z']);
    // origem fora do manifesto entra (quem chama filtra pelas chaves) e não é seguida
    expect([
      ...withDerivationSources(new Set(['o']), { o: entry({ derivedFrom: { asset: 'fora', op: 'replace' } }) }),
    ]).toEqual(['o', 'fora']);
    const used = new Set(['c']);
    expect(withDerivationSources(used, assets)).toBe(used);
    expect(derivationSource(assets['b'])).toBe('a');
    expect(derivationSource(assets['a'])).toBeNull();
    expect(derivationSource(undefined)).toBeNull();
  });

  it('integridade: AVISA de derivedFrom órfão, a si mesmo e em ciclo (nunca erro); válido = nada', () => {
    const { project, section } = loadMinimal() as { project: Project; section: SectionFile };
    const src = Object.keys(project.assets)[0] as string;
    const p = structuredClone(project);
    p.assets['d4d4d4d4d4d4d4d4'] = entry({ derivedFrom: { asset: src, op: 'removeBackground' } });
    expect(warningsOf(checkProjectIntegrity(p, [section]), /derivedFrom/)).toEqual([]);
    p.assets['e5e5e5e5e5e5e5e5'] = entry({ derivedFrom: { asset: 'f6f6f6f6f6f6f6f6', op: 'replace' } });
    p.assets['a1a1a1a1a1a1a1a1'] = entry({ derivedFrom: { asset: 'a1a1a1a1a1a1a1a1', op: 'replace' } });
    p.assets['b2b2b2b2b2b2b2b2'] = entry({ derivedFrom: { asset: 'c3c3c3c3c3c3c3c3', op: 'replace' } });
    p.assets['c3c3c3c3c3c3c3c3'] = entry({ derivedFrom: { asset: 'b2b2b2b2b2b2b2b2', op: 'replace' } });
    const w = warningsOf(checkProjectIntegrity(p, [section]), /derivedFrom/);
    expect(w).toHaveLength(4);
    expect(w.every((m) => m.startsWith('warning: '))).toBe(true);
    expect(w.join('\n')).toMatch(/não está no projeto: f6f6f6f6f6f6f6f6/);
    expect(w.join('\n')).toMatch(/de si mesma/);
    expect(w.filter((m) => /ciclo/.test(m))).toHaveLength(2);
    expect(
      derivationIssues(p.assets)
        .map((d) => d.asset)
        .sort(),
    ).toEqual(['a1a1a1a1a1a1a1a1', 'b2b2b2b2b2b2b2b2', 'c3c3c3c3c3c3c3c3', 'e5e5e5e5e5e5e5e5']);
  });

  it('clrChange.tolerance: 0..1 opcional; fora disso recusa; sem o campo = o de antes', () => {
    const { section } = loadMinimal() as { section: SectionFile };
    // a imagem da fixture ganha a operação de cor
    const withOp = (op: object): unknown => {
      const s = structuredClone(section) as unknown as { slides: { objects: Record<string, unknown>[] }[] };
      const img = s.slides.flatMap((x) => x.objects).find((o) => o['kind'] === 'image') as {
        image: Record<string, unknown>;
      };
      img.image['colorOps'] = [op];
      return s;
    };
    for (const t of [0, 0.06, 1]) {
      const r = validateSectionFile(withOp({ op: 'clrChange', from: '#FFFFFF', to: '#FFFFFF00', tolerance: t }));
      expect(r.ok, String(t)).toBe(true);
      expect(r.ok && r.warnings, String(t)).toEqual([]);
    }
    expect(validateSectionFile(withOp({ op: 'clrChange', from: '#FFFFFF', to: '#FFFFFF00' })).ok).toBe(true);
    for (const t of [-0.1, 1.5, '0.1'])
      expect(validateSectionFile(withOp({ op: 'clrChange', from: '#FFFFFF', to: '#FFFFFF00', tolerance: t })).ok).toBe(
        false,
      );
  });
});

describe('L07 3 — left() e slice() (o ⌫ do Teclado de senha)', () => {
  const ev = (src: string, vars: Record<string, string | number | (string | number)[]> = {}): unknown =>
    evalExpr(src, contextFromRecord(vars));

  it('o ⌫: `left(v, len(v) - 1)` e `slice(v, 0, -1)` tiram o último; no vazio continuam vazios', () => {
    expect(ev('left(v, len(v) - 1)', { v: '1234' })).toBe('123');
    expect(ev('left(v, len(v) - 1)', { v: '' })).toBe('');
    expect(ev('slice(v, 0, -1)', { v: '1234' })).toBe('123');
    expect(ev('slice(v, 0, -1)', { v: '' })).toBe('');
  });

  it('semântica: n ≤ 0 = vazio, n maior que o texto = tudo, frações truncadas; slice com negativos; listas', () => {
    expect(ev('left("abc", 0)')).toBe('');
    expect(ev('left("abc", -2)')).toBe('');
    expect(ev('left("abc", 10)')).toBe('abc');
    expect(ev('left("abcdef", 2.9)')).toBe('ab');
    expect(ev('slice("abcdef", 2)')).toBe('cdef');
    expect(ev('slice("abcdef", -2)')).toBe('ef');
    expect(ev('slice("abcdef", 1, 3)')).toBe('bc');
    expect(ev('left(l, 2)', { l: [1, 2, 3] })).toEqual([1, 2]);
    expect(ev('slice(l, -1)', { l: [1, 2, 3] })).toEqual([3]);
    expect(() => ev('left(5, 1)')).toThrow(/left: esperado texto ou lista/);
    expect(() => ev('slice("a", "b")')).toThrow(/slice: esperado número/);
  });

  it('o validador conhece as duas (aridade) em todos os contextos, inclusive `trigger` e `anim`', () => {
    expect(BUILTIN_ARITY['left']).toEqual([2, 2]);
    expect(BUILTIN_ARITY['slice']).toEqual([2, 3]);
    for (const ctx of ['game', 'trigger', 'profile', 'anim'] as const) {
      expect(checkExpr('left("ab", 1) == "a"', ctx), ctx).toBeNull();
      expect(checkExpr('slice("ab", 0, -1) == "a"', ctx), ctx).toBeNull();
    }
    expect(checkExpr('left("ab")', 'game')).toMatch(/left: esperado 2 argumento/);
    expect(checkExpr('slice("ab", 0, 1, 2)', 'game')).toMatch(/slice: esperado 2\.\.3 argumento/);
  });
});

describe('L04-A 4 — o nome dos módulos de SCRIPT (a regra é UMA: a CLI recusa, a integridade avisa)', () => {
  it('as frases da CLI (`checkScriptModuleIds`/`checkEntry`), e `builtin:` fora', () => {
    expect(scriptModuleIdProblem('heli')).toBeNull();
    expect(scriptModuleIdProblem('Minigame_1-b')).toBeNull();
    expect(scriptModuleIdProblem('../../fora')).toMatch(
      /vira nome de arquivo \(game\/scripts\/<id>\.js\) — use só letras/,
    );
    expect(scriptModuleIdProblem('NUL')).toMatch(/"NUL" é um nome reservado do Windows/);
    expect(scriptModuleIdProblem('com1')).toMatch(/nome reservado do Windows/);
    expect(scriptModuleIdProblem('a'.repeat(65))).toMatch(/até 64/);
    expect(isScriptModuleEntry('scripts\\heli.ts')).toBe(true);
    expect(isScriptModuleEntry('builtin:counter')).toBe(false);
    const issues = scriptModuleIdIssues([
      { id: 'Heli', entry: 'scripts/heli.ts' },
      { id: 'heli', entry: 'scripts/main.ts' },
      { id: 'a', entry: 'scripts/a.ts' },
      { id: 'a', entry: 'scripts/b.ts' },
      { id: 'A', entry: 'builtin:counter' },
      { id: 'con', entry: 'scripts/c.ts' },
    ]);
    expect(issues.map((i) => i.index)).toEqual([1, 3, 5]);
    expect(issues[0]?.message).toMatch(/"Heli" e "heli": os IDs só diferem em maiúsculas\/minúsculas/);
    expect(issues[1]?.message).toMatch(/"a" aparece duas vezes/);
    expect(issues[2]?.message).toMatch(/nome reservado do Windows/);
  });

  it('a integridade AVISA (nunca erro: o projeto continua abrindo no editor para renomear)', () => {
    const { project, section } = loadMinimal() as { project: Project; section: SectionFile };
    const p = structuredClone(project);
    p.modules = [
      ...(p.modules ?? []),
      { id: 'Heli', entry: 'scripts/heli.ts' },
      { id: 'heli', entry: 'scripts/heli2.ts' },
      { id: 'nul', entry: 'scripts/x.ts' },
    ];
    const issues = checkProjectIntegrity(p, [section]).filter((i) => /^\$\.modules/.test(i.path));
    expect(issues.map((i) => i.severity)).toEqual(['warning', 'warning']);
    expect(issues.map((i) => i.path)).toEqual([
      `$.modules[${(project.modules ?? []).length + 1}].id`,
      `$.modules[${(project.modules ?? []).length + 2}].id`,
    ]);
    expect(validateProject(p).ok).toBe(true);
  });
});
