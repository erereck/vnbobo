/**
 * Travamento de IDs (F8_DESENHO §3.5; ROTEIRO.md §8) — critério BLOQUEANTE da F8.03a: mudar o texto de 500 falas
 * sorteadas mantém 100 % dos IDs; inserir 50 cria exatamente 50; apagar 20 cria 20 redirects (acumulados com os de
 * antes); a âncora `^k` segura o ID de uma fala movida; passos e itens de escolha sobrevivem a edições vizinhas; o ID
 * provisório é o mesmo que a integração grava. Roteiro sintético gerado por código.
 */
import { describe, expect, it } from 'vitest';
import {
  alignBoxes,
  collapseRedirects,
  compileScreenplay,
  provisionalId,
  readLock,
  type CompileResult,
  type SceneIdLock,
  type ScreenplaySource,
} from '../src/index.ts';
import { generateScreenplay, seeded, type GeneratedScreenplay } from './gen.ts';
import { errorsOf, miniInput, parseAll } from './support.ts';

const BOX_RE = /^(?:> |[A-Z][A-Z0-9_]*(?: \([^)]*\))?: )/;

function compileGen(
  g: GeneratedScreenplay,
  sources: readonly ScreenplaySource[],
  locks?: Readonly<Record<string, SceneIdLock>>,
): CompileResult {
  const { scenes } = parseAll(sources);
  return compileScreenplay({ scenes, config: g.config, cast: g.cast, catalog: g.catalog, ...(locks ? { locks } : {}) });
}

/** As linhas de caixa de todas as cenas: [índice da fonte, índice da linha]. */
function boxLines(sources: readonly ScreenplaySource[]): [number, number][] {
  const out: [number, number][] = [];
  sources.forEach((s, i) =>
    s.text.split('\n').forEach((l, j) => {
      if (BOX_RE.test(l)) out.push([i, j]);
    }),
  );
  return out;
}

function sample<T>(xs: readonly T[], n: number, rnd: () => number): T[] {
  const copy = [...xs];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy.slice(0, n);
}

function edit(sources: readonly ScreenplaySource[], fn: (lines: string[][]) => void): ScreenplaySource[] {
  const lines = sources.map((s) => s.text.split('\n'));
  fn(lines);
  return sources.map((s, i) => ({ name: s.name, text: (lines[i] as string[]).join('\n') }));
}

/** IDs dos slides de caixa, por cena, na ordem. */
const boxIds = (r: CompileResult): Map<string, string[]> =>
  new Map(Object.entries(r.locks).map(([scene, l]) => [scene, l.caixas.map((b) => b.id)]));

describe('estabilidade de IDs no roteiro sintético grande (~10 mil falas)', { timeout: 120_000 }, () => {
  const g = generateScreenplay({ seed: 11 });
  const r0 = compileGen(g, g.sources);
  const locks0 = r0.locks;
  const ids0 = boxIds(r0);
  const total = [...ids0.values()].reduce((n, l) => n + l.length, 0);

  it('a base compila sem erro', () => {
    expect(errorsOf(r0)).toEqual([]);
    expect(total).toBe(g.boxes);
  });

  it('mudar o texto de 500 falas sorteadas mantém 100 % dos IDs', () => {
    const rnd = seeded(500);
    const chosen = sample(boxLines(g.sources), 500, rnd);
    const edited = edit(g.sources, (lines) => {
      for (const [i, j] of chosen) {
        const l = (lines[i] as string[])[j] as string;
        const cut = l.startsWith('> ') ? 2 : l.indexOf(': ') + 2; // só o TEXTO da caixa muda
        const head = l.slice(0, cut);
        const body = l.slice(cut);
        (lines[i] as string[])[j] =
          head + (rnd() < 0.5 ? `${body} E mais um detalhe.` : body.replace(/[a-zà-ú]+/, 'outra'));
      }
    });
    const r = compileGen(g, edited, locks0);
    expect(errorsOf(r)).toEqual([]);
    expect(boxIds(r)).toEqual(ids0);
    expect(r.newIds.filter((n) => n.kind === 'caixa')).toEqual([]);
    expect(r.project.redirects).toBeUndefined();
  });

  it('inserir 50 falas cria exatamente 50 IDs novos e mantém os outros', () => {
    const rnd = seeded(50);
    const chosen = sample(boxLines(g.sources), 50, rnd).sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    const edited = edit(g.sources, (lines) => {
      for (const [i, j] of chosen) (lines[i] as string[]).splice(j + 1, 0, `> Uma frase nova número ${i}-${j}.`);
    });
    const r = compileGen(g, edited, locks0);
    expect(errorsOf(r)).toEqual([]);
    const fresh = r.newIds.filter((n) => n.kind === 'caixa');
    expect(fresh.length).toBe(50);
    const ids = boxIds(r);
    for (const [scene, old] of ids0) {
      const now = ids.get(scene) ?? [];
      expect(now.filter((id) => old.includes(id))).toEqual(old); // todos os antigos, na mesma ordem
    }
  });

  it('apagar 20 cria 20 redirects para a vizinha; os de gerações anteriores continuam (acumulados)', () => {
    const rnd = seeded(20);
    const del = (src: readonly ScreenplaySource[], n: number): ScreenplaySource[] => {
      const chosen = sample(boxLines(src), n, rnd).sort((a, b) => a[0] - b[0] || b[1] - a[1]);
      return edit(src, (lines) => {
        for (const [i, j] of chosen) (lines[i] as string[]).splice(j, 1);
      });
    };
    const once = del(g.sources, 20);
    const r1 = compileGen(g, once, locks0);
    expect(errorsOf(r1)).toEqual([]);
    const red1 = r1.project.redirects?.slides ?? {};
    expect(Object.keys(red1).length).toBe(20);
    const all1 = new Set(r1.sections.flatMap((s) => s.slides.map((x) => x.id)));
    for (const [from, to] of Object.entries(red1)) {
      expect(all1.has(from)).toBe(false);
      expect(all1.has(to)).toBe(true);
    }
    // integra (o travamento da 1ª geração) e apaga mais 20: 40 redirects, os 20 antigos iguais
    const twice = del(once, 20);
    const r2 = compileGen(g, twice, r1.locks);
    const red2 = r2.project.redirects?.slides ?? {};
    expect(Object.keys(red2).length).toBe(40);
    const all2 = new Set(r2.sections.flatMap((s) => s.slides.map((x) => x.id)));
    for (const [from, to] of Object.entries(red1))
      expect(red2[from] === to || !all2.has(red1[from] as string)).toBe(true);
    for (const to of Object.values(red2)) expect(all2.has(to)).toBe(true); // cadeias colapsadas
  });

  it('recompilar sem mudança = os mesmos IDs e nenhum novo', () => {
    const r = compileGen(g, g.sources, locks0);
    expect(boxIds(r)).toEqual(ids0);
    expect(r.newIds).toEqual([]);
  });
});

describe('chaves, âncoras, provisórios', () => {
  const ALIASES = ['fundo_a', 'ana_neutra'];
  const compile = (text: string, locks?: Record<string, SceneIdLock>): CompileResult =>
    compileScreenplay(miniInput({ 'a.vnr': text }, { aliases: ALIASES, ...(locks ? { extra: { locks } } : {}) }));
  const ids = (r: CompileResult): string[] => r.locks['a']?.caixas.map((b) => b.id) ?? [];

  it('a âncora ^k mantém o ID de uma fala movida de lugar', () => {
    const a = compile('@cena a\n@fundo fundo_a\n> um\n> dois\n> três ^chave\n> quatro');
    const idChave = a.locks['a']?.caixas.find((b) => b.chave === '^chave')?.id;
    const b = compile('@cena a\n@fundo fundo_a\n> três, agora antes ^chave\n> um\n> dois\n> quatro', a.locks);
    expect(b.locks['a']?.caixas[0]?.id).toBe(idChave);
    expect(ids(b).slice(1)).toEqual(ids(a).filter((x) => x !== idChave));
  });

  it('passos sem caixa e itens de escolha sobrevivem a uma edição de texto vizinha', () => {
    const src = (t: string): string =>
      `@cena a\n@fundo fundo_a\n> ${t}\n@espera 500\n@clique\n> antes do menu\n@escolha\n  * Sim -> #s\n  * Não -> #n\n  * Talvez. -> fora\n#s\n> s\n@junta\n#n\n> n\n@junta\n`;
    const a = compile(src('primeira versão'), {});
    const b = compile(src('segunda versão, bem diferente'), a.locks);
    expect(b.locks['a']?.passos).toEqual(a.locks['a']?.passos);
    expect(b.locks['a']?.opcoes).toEqual(a.locks['a']?.opcoes);
    expect(Object.keys(a.locks['a']?.opcoes ?? {}).sort()).toEqual(['->#n', '->#s', 'txt:talvez#3']);
  });

  it('o ID provisório (sem --integrar) é o mesmo que a integração grava', () => {
    const a = compile('@cena a\n@fundo fundo_a\n> um\n> dois');
    const b = compile('@cena a\n@fundo fundo_a\n> um\n> novo\n> dois', a.locks); // travamento SÓ LEITURA
    const novo = b.newIds.find((n) => n.kind === 'caixa');
    const integrada = compile('@cena a\n@fundo fundo_a\n> um\n> novo\n> dois', a.locks);
    expect(integrada.locks['a']?.caixas[1]?.id).toBe(novo?.id);
    expect(novo?.id).toBe(`cap1.s${provisionalId('a', `caixa:${novo?.key}`)}`);
    expect(provisionalId('a', 'x')).toMatch(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/);
    expect(provisionalId('a', 'x')).toBe(provisionalId('a', 'x'));
    expect(provisionalId('a', 'x')).not.toBe(provisionalId('b', 'x'));
  });

  it('alinhamento: igual mantém, editada no mesmo lugar mantém, inserida é nova, apagada vira redirect', () => {
    const lock = [
      { chave: 'A|1', falante: 'A', hashTexto: '1', id: 'x1' },
      { chave: 'B|2', falante: 'B', hashTexto: '2', id: 'x2' },
      { chave: 'A|3', falante: 'A', hashTexto: '3', id: 'x3' },
      { chave: 'B|4', falante: 'B', hashTexto: '4', id: 'x4' },
    ];
    const al = alignBoxes(lock, [
      { speaker: 'A', hash: '1' },
      { speaker: 'B', hash: '2-editada' },
      { speaker: 'C', hash: 'nova' },
      { speaker: 'B', hash: '4' },
    ]);
    expect(al.ids).toEqual(['x1', 'x2', null, 'x4']);
    expect(al.deleted).toEqual([2]);
    expect(al.replacedBy).toEqual([-1, -1, 2, -1]); // o falante trocou no mesmo lugar: a nova substitui a apagada
  });

  // correção final da F8.03a (achado do verificador): num trecho alterado de tamanhos DIFERENTES, a inserida herdava o
  // ID (e o "já lido") da vizinha editada, pareada pelo falante — o Pular passava por texto novo não lido
  it('trecho alterado de tamanhos diferentes: ninguém herda (F8_DESENHO §3.5: 1:1 só no mesmo tamanho)', () => {
    const lock = ['1', '2', '3', '4'].map((h) => ({ chave: `|${h}`, falante: '', hashTexto: h, id: `x${h}` }));
    const ins = alignBoxes(
      lock,
      [{ hash: '1' }, { hash: 'nova' }, { hash: '2-editada' }, { hash: '3' }, { hash: '4' }].map((b) => ({
        speaker: '',
        ...b,
      })),
    );
    expect(ins.ids).toEqual(['x1', null, null, 'x3', 'x4']);
    expect(ins.deleted).toEqual([1]);
    expect(ins.replacedBy[1]).toBe(1); // a apagada cai na 1ª nova do trecho
    const del = alignBoxes(
      lock,
      [{ hash: '1' }, { hash: '3-editada' }, { hash: '4' }].map((b) => ({ speaker: '', ...b })),
    );
    expect(del.ids).toEqual(['x1', null, 'x4']);
    expect(del.deleted).toEqual([1, 2]);
    expect([del.replacedBy[1], del.replacedBy[2]]).toEqual([1, 1]);
  });

  it('pelo compilador: inserir antes de uma editada e apagar + editar a vizinha não passam ID adiante', () => {
    const base = compile('@cena a\n@fundo fundo_a\n> alfa\n> beta\n> gama\n> delta');
    const [alfa, beta, gama, delta] = ids(base);
    // editar sozinha (trecho do mesmo tamanho): mantém
    const edit1 = compile('@cena a\n@fundo fundo_a\n> alfa\n> beta editada\n> gama\n> delta', base.locks);
    expect(ids(edit1)).toEqual([alfa, beta, gama, delta]);
    expect(edit1.project.redirects).toBeUndefined();
    // inserir uma ANTES de editar "beta": a inserida e a editada ganham IDs novos; "beta" redireciona para a 1ª delas
    const ins = compile('@cena a\n@fundo fundo_a\n> alfa\n> nova\n> beta editada\n> gama\n> delta', base.locks);
    const insIds = ids(ins);
    expect([insIds[0], insIds[3], insIds[4]]).toEqual([alfa, gama, delta]);
    expect(insIds.slice(1, 3).some((x) => [alfa, beta, gama, delta].includes(x))).toBe(false);
    expect(ins.project.redirects?.slides).toEqual({ [beta as string]: insIds[1] });
    // apagar "beta" e editar "gama": a editada ganha ID novo; "beta" e "gama" redirecionam para ela (não para "delta")
    const del = compile('@cena a\n@fundo fundo_a\n> alfa\n> gama editada\n> delta', base.locks);
    const delIds = ids(del);
    expect([delIds[0], delIds[2]]).toEqual([alfa, delta]);
    expect([alfa, beta, gama, delta]).not.toContain(delIds[1]);
    expect(del.project.redirects?.slides).toEqual({ [beta as string]: delIds[1], [gama as string]: delIds[1] });
    // os redirects apontam para slides que existem
    const all = new Set(del.sections.flatMap((s) => s.slides.map((x) => x.id)));
    for (const to of Object.values(del.project.redirects?.slides ?? {})) expect(all.has(to)).toBe(true);
  });

  it('redirects: cadeias colapsam (a→b, b→c = a→c) e laços saem', () => {
    expect(collapseRedirects({ a: 'b', b: 'c', x: 'y', y: 'x' })).toEqual({ a: 'c', b: 'c' });
  });

  it('readLock confere a forma do <cena>.ids.json', () => {
    expect(readLock({ versao: 1, cena: 'b', caixas: [] }, 'a')).toMatch(/cena "b"/);
    expect(readLock({ versao: 9, cena: 'a' }, 'a')).toMatch(/versão/);
    const ok = readLock(
      {
        versao: 1,
        cena: 'a',
        caixas: [{ chave: 'k', falante: '', hashTexto: 'h', id: 'i' }, { lixo: 1 }],
        passos: { p: 'q', r: 2 },
      },
      'a',
    );
    expect(typeof ok).toBe('object');
    expect((ok as SceneIdLock).caixas.length).toBe(1);
    expect((ok as SceneIdLock).passos).toEqual({ p: 'q' });
  });
});
