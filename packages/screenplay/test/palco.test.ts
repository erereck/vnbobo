/**
 * Semântica do palco (ROTEIRO.md §6 = F8_DESENHO §3.3, normativa: um teste por regra), posição pela arte útil
 * (§3.4), proporção, espelhar e tremor. Roteiros mínimos inventados, em memória.
 */
import type { SceneObject, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  catalogAccess,
  compileScreenplay,
  formatDiagnostic,
  placeCharacter,
  artBox,
  eyeLineY,
  type CompileResult,
  type ScreenplayCatalog,
} from '../src/index.ts';
import { errorsOf, fakeSha, formatProblems, miniInput, parseAll } from './support.ts';

const ALIASES = ['fundo_a', 'fundo_b', 'ana_neutra', 'ana_sorriso', 'caio_serio', 'tela_um', 'efeito_x'];

function compile(text: string, extra: Record<string, string> = {}): CompileResult {
  const r = compileScreenplay(miniInput({ 'a.vnr': text, ...extra }, { aliases: ALIASES }));
  return r;
}
const slidesOf = (r: CompileResult): Slide[] => r.sections.flatMap((s) => s.slides);
const text = (s: Slide): string => s.line?.runs.map((x) => x.text).join('') ?? '';
/** Nomes visíveis no slide (base + sobrescritas `hidden`). */
function visible(r: CompileResult, s: Slide): string[] {
  const all = new Map(slidesOf(r).map((x) => [x.id, x]));
  let base = s;
  const chain = [s];
  while (base.inherits) {
    base = all.get(base.inherits.from) as Slide;
    chain.unshift(base);
  }
  const state = new Map<string, { name: string; hidden: boolean }>();
  const visit = (objs: readonly SceneObject[]): void => {
    for (const o of objs) {
      if (o.kind === 'group') visit(o.children);
      else state.set(o.id, { name: o.name, hidden: !!o.hidden });
    }
  };
  visit(base.objects);
  for (const c of chain.slice(1)) {
    for (const id of c.removed ?? []) state.delete(id);
    for (const [id, ov] of Object.entries(c.overrides ?? {})) {
      const cur = state.get(id);
      if (cur && ov.hidden !== undefined) cur.hidden = ov.hidden;
    }
  }
  return [...state.values()]
    .filter((v) => !v.hidden)
    .map((v) => v.name)
    .sort();
}
const ok = (r: CompileResult): void => {
  expect(errorsOf(r).map(formatDiagnostic)).toEqual([]);
  expect(formatProblems(r.project, r.sections)).toEqual([]);
};

describe('semântica do palco — ROTEIRO.md §6 (uma regra, um teste)', () => {
  it('1. um quadro por slide: as diretivas entre duas caixas valem juntas na caixa seguinte, em qualquer ordem; duas transições = a última, com aviso', () => {
    const a = compile(
      '@cena a\n@fundo fundo_a\n> um\n@entra ANA expr=neutra em=esquerda\n@entra CAIO expr=serio em=direita\n> dois',
    );
    const b = compile(
      '@cena a\n@fundo fundo_a\n> um\n@entra CAIO expr=serio em=direita\n@entra ANA expr=neutra em=esquerda\n> dois',
    );
    ok(a);
    ok(b);
    const frame = (r: CompileResult): string[] =>
      (r.frames[1]?.images ?? []).map((i) => `${i.alias}@${i.layer}`).sort();
    expect(frame(a)).toEqual(frame(b));
    expect(visible(a, slidesOf(a)[1] as Slide)).toEqual(['ANA', 'CAIO']);
    expect(slidesOf(a).length).toBe(2);
    const t = compile('@cena a\n@fundo fundo_a transicao=esmaecer 300\n@fundo fundo_b transicao=empurrar 700\n> um');
    expect(slidesOf(t)[0]?.transition).toMatchObject({ type: 'push', ms: 700 });
    expect(t.diagnostics.some((d) => d.code === 'roteiro.transicao' && d.severity === 'warning')).toBe(true);
  });

  it('2. passo sem caixa: @espera e @clique viram slide sem fala; o que MOSTRA algo no fim vira respiro; só saídas, nada', () => {
    const r = compile('@cena a\n@fundo fundo_a\n> um\n@espera 800\n@clique\n@entra ANA expr=neutra em=centro');
    ok(r);
    const s = slidesOf(r);
    expect(s.map((x) => [x.kind, x.line ? 'fala' : 'sem'])).toEqual([
      ['dialogue', 'fala'],
      ['cutscene', 'sem'],
      ['cutscene', 'sem'],
      ['cutscene', 'sem'],
    ]);
    expect(s[1]?.advance).toEqual({ onClick: false, afterMs: 800 });
    expect(s[2]?.advance.tapAnywhere).toBe(true);
    expect(visible(r, s[3] as Slide)).toEqual(['ANA']); // o respiro mostra a entrada
    const only = compile('@cena a\n@fundo fundo_a\n@entra ANA expr=neutra em=centro\n> um\n@sai ANA');
    ok(only);
    expect(slidesOf(only).length).toBe(1);
    expect(only.diagnostics.some((d) => d.code === 'roteiro.semEfeito')).toBe(true);
  });

  it('3. escolha: a pergunta tem o palco de antes do menu, as pendências antes dele valem nela, cada ramo começa nele', () => {
    const r = compile(
      [
        '@cena a',
        '@fundo fundo_a',
        '@entra ANA expr=neutra em=esquerda',
        'ANA: Para onde?',
        '@entra CAIO expr=serio em=direita',
        '@escolha',
        '  * X -> #x',
        '  * Y -> #y',
        '#x',
        '@sai ANA',
        '> sem ana',
        '@junta',
        '#y',
        '> com os dois',
        '@junta',
      ].join('\n'),
    );
    ok(r);
    const s = slidesOf(r);
    const menu = s.find((x) => x.choices) as Slide;
    expect(text(menu)).toBe(''); // pendência antes do menu = slide próprio (sem caixa)
    expect(visible(r, menu)).toEqual(['ANA', 'CAIO']);
    expect(visible(r, s.find((x) => text(x) === 'sem ana') as Slide)).toEqual(['CAIO']);
    expect(visible(r, s.find((x) => text(x) === 'com os dois') as Slide)).toEqual(['ANA', 'CAIO']);
    // sem pendência, o menu fica sobre a última caixa
    const sobre = compile('@cena a\n@fundo fundo_a\nANA: Para onde?\n@escolha\n  * X -> #x\n#x\n> x');
    expect(slidesOf(sobre)[0]?.choices?.items.length).toBe(1);
    expect(text(slidesOf(sobre)[0] as Slide)).toBe('Para onde?');
  });

  it('4. condicional: cada ramo começa com o palco de antes; ramo que só muda o palco = aviso e não vale fora dele', () => {
    const r = compile(
      [
        '@cena a',
        '@fundo fundo_a',
        '@entra ANA expr=neutra em=esquerda',
        '> antes',
        '@se x > 0',
        '@entra CAIO expr=serio em=direita',
        '> então',
        '@senao',
        '> senão',
        '@fim',
        '> depois',
      ].join('\n'),
      {},
    );
    // x não declarada: erro esperado aqui só da variável — declaro pelo roteiro.json abaixo
    const errs = errorsOf(r).map((d) => d.code);
    expect(errs.every((c) => c === 'roteiro.variavel')).toBe(true);
    const s = slidesOf(r);
    expect(visible(r, s.find((x) => text(x) === 'então') as Slide)).toEqual(['ANA', 'CAIO']);
    expect(visible(r, s.find((x) => text(x) === 'senão') as Slide)).toEqual(['ANA']);
    expect(visible(r, s.find((x) => text(x) === 'depois') as Slide)).toEqual(['ANA']);
    const so = compile(
      '@cena a\n@fundo fundo_a\n> antes\n@var x = 1\n@se x > 0\n@entra CAIO expr=serio em=direita\n@fim\n> depois',
    );
    ok(so);
    expect(so.diagnostics.some((d) => d.code === 'roteiro.ramoSoPalco' && d.severity === 'warning')).toBe(true);
    expect(visible(so, slidesOf(so).at(-1) as Slide)).toEqual([]);
  });

  it('5. junção: o palco volta ao de antes; @junta manter fica o do ramo e confere as identidades (erro com as diferenças)', () => {
    const base = ['@cena a', '@fundo fundo_a', 'ANA: Qual?', '@escolha', '  * X -> #x', '  * Y -> #y'];
    const volta = compile(
      [...base, '#x', '@entra CAIO expr=serio em=direita', '> x', '@junta', '#y', '> y', '@junta', '> fim'].join('\n'),
    );
    ok(volta);
    expect(visible(volta, slidesOf(volta).at(-1) as Slide)).toEqual([]);
    const manter = compile(
      [
        ...base,
        '#x',
        '@entra CAIO expr=serio em=direita',
        '> x',
        '@junta manter',
        '#y',
        '@entra CAIO expr=serio em=esquerda',
        '> y',
        '@junta manter',
        '> fim',
      ].join('\n'),
    );
    ok(manter);
    expect(visible(manter, slidesOf(manter).at(-1) as Slide)).toEqual(['CAIO']);
    const diferente = compile(
      [
        ...base,
        '#x',
        '@entra CAIO expr=serio em=direita',
        '> x',
        '@junta manter',
        '#y',
        '@entra ANA expr=neutra em=esquerda',
        '> y',
        '@junta manter',
        '> fim',
      ].join('\n'),
    );
    const e = errorsOf(diferente).find((d) => d.code === 'roteiro.junta');
    expect(e?.message).toMatch(/#x tem CAIO que #y não tem; #y tem ANA que #x não tem/);
    expect(e?.at).toMatchObject({ file: 'a.vnr', line: 4 });
  });

  it('5b. @fim manter (v0.1): depois do @se fica o palco dos ramos, conferido como no @junta manter', () => {
    const se = (entao: string[], senao: string[] | null, fim: string): CompileResult =>
      compile(
        [
          '@cena a',
          '@var n = 0',
          '@fundo fundo_a',
          '> um',
          '@se n == 1',
          ...entao,
          ...(senao ? ['@senao', ...senao] : []),
          fim,
          '> depois',
          '@sai cometa',
          '> fim',
        ].join('\n'),
      );
    const fx = (y: number): string => `@fx efeito_x como=cometa em=50%,${y}%`;
    const manter = se([fx(40), '> dois'], [fx(60), '> três'], '@fim manter');
    ok(manter);
    const after = slidesOf(manter).find((s) => text(s) === 'depois') as Slide;
    expect(visible(manter, after)).toContain('cometa');
    // o "resto" vem do ramo "então" (a posição difere: aviso informativo)
    expect(manter.diagnostics.some((d) => d.code === 'roteiro.fimManter' && d.severity === 'info')).toBe(true);
    // sem manter: o palco volta ao de antes do bloco (a regra 5 de sempre) e o @sai não acha o cometa
    const volta = se([fx(40), '> dois'], [fx(40), '> três'], '@fim');
    expect(errorsOf(volta).map((d) => d.message)).toEqual(['@sai cometa: não está no palco']);
    // ramos com identidades diferentes (o "senão" ausente = o palco de antes): erro com as diferenças, na linha do @fim
    const diferente = se([fx(40), '> dois'], null, '@fim manter');
    const e = errorsOf(diferente).find((d) => d.code === 'roteiro.fimManter');
    expect(e?.message).toMatch(/o ramo então tem cometa que o ramo senão \(ausente: o palco de antes do @se\) não tem/);
    expect(e?.at).toMatchObject({ file: 'a.vnr', line: 8 });
    // outro argumento no @fim = AVISO (a v0 aceitava e ignorava; a v0.x não recusa um arquivo que a v0 aceitava) e o
    // bloco fecha como o @fim de sempre
    const outroSrc = '@cena a\n@var n = 0\n> um\n@se n == 1\n> dois\n@fim sempre\n> três';
    const outro = compile(outroSrc);
    ok(outro);
    const w = parseAll([{ name: 'a.vnr', text: outroSrc }]).diagnostics.find((d) => d.code === 'sintaxe.argumento');
    expect(w?.severity).toBe('warning');
    expect(w?.message).toMatch(/@fim só aceita "manter": "sempre" foi ignorado/);
    expect(w?.at).toMatchObject({ file: 'a.vnr', line: 6 });
    expect(slidesOf(outro).map(text)).toEqual(['um', 'dois', 'três']);
  });

  it('6. rótulo com palco=limpo corta a herança: palco vazio e um slide-base novo', () => {
    const r = compile(
      '@cena a\n@fundo fundo_a\n@entra ANA expr=neutra em=centro\n> um\n-> #fim\n#fim palco=limpo\n@fundo fundo_b\n> dois\n> três',
    );
    ok(r);
    const s = slidesOf(r);
    const dois = s.find((x) => text(x) === 'dois') as Slide;
    expect(dois.inherits).toBeUndefined();
    expect(visible(r, dois)).toEqual([]);
    expect((s.find((x) => text(x) === 'três') as Slide).inherits?.from).toBe(dois.id);
    const sem = compile('@cena a\n@fundo fundo_a\n@entra ANA expr=neutra em=centro\n> um\n-> #fim\n#fim\n> dois');
    expect(visible(sem, slidesOf(sem)[1] as Slide)).toEqual(['ANA']); // herda o anterior na ordem do arquivo
  });

  it('7. herança × caminho: o pai da herança sai da ordem do arquivo, nunca do caminho (nenhuma expressão no palco)', () => {
    const r = compile(
      [
        '@cena a',
        '@fundo fundo_a',
        '> um',
        '@var v = 1',
        '@se v == 1',
        '-> #c',
        '@fim',
        '@entra ANA expr=neutra em=centro',
        '> dois',
        '#c',
        '> três',
      ].join('\n'),
    );
    ok(r);
    const s = slidesOf(r);
    const tres = s.find((x) => text(x) === 'três') as Slide;
    // chega por salto de "um" (sem ANA) ou na sequência de "dois" (com ANA): o palco é o da ordem do arquivo
    expect(visible(r, tres)).toEqual(['ANA']);
    expect(tres.inherits?.from).toBe(s[0]?.id);
    for (const x of s) expect(JSON.stringify(x.overrides ?? {})).not.toMatch(/when|cond/i);
  });
});

describe('posição pela arte útil e pela linha dos olhos (F8_DESENHO §3.4)', () => {
  const catalog = (olhos: boolean): ScreenplayCatalog => ({
    formato: 'catalogo/0',
    imagens: {
      // a mesma arte (300×700) com margens diferentes ao redor
      estreita: {
        arquivo: 'a.png',
        sha256: fakeSha('a'),
        largura: 400,
        altura: 800,
        alfa: true,
        arteUtil: [50, 60, 300, 700],
        ...(olhos ? { olhos: 200 } : {}),
      },
      larga: {
        arquivo: 'b.png',
        sha256: fakeSha('b'),
        largura: 1000,
        altura: 1200,
        alfa: true,
        arteUtil: [420, 300, 300, 700],
        ...(olhos ? { olhos: 440 } : {}),
      },
    },
  });
  for (const calibrated of [true, false])
    it(`a mesma arte com margens diferentes sai do mesmo tamanho e na mesma linha dos olhos (${calibrated ? 'calibrada' : 'padrão'})`, () => {
      const c = catalogAccess(catalog(calibrated));
      const slot = { x: 480, olhos: 150, alturaUtil: 400 };
      const a = c.get('estreita');
      const b = c.get('larga');
      if (!a || !b) throw new Error('catálogo');
      const ba = placeCharacter(a, slot);
      const bb = placeCharacter(b, slot);
      const arta = artBox(a, ba);
      const artb = artBox(b, bb);
      expect(Math.abs(arta.w - artb.w)).toBeLessThanOrEqual(1);
      expect(Math.abs(arta.h - artb.h)).toBeLessThanOrEqual(1);
      expect(Math.abs(arta.x - artb.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(eyeLineY(a, ba) - eyeLineY(b, bb))).toBeLessThanOrEqual(1);
      expect(Math.abs(eyeLineY(a, ba) - 150)).toBeLessThanOrEqual(1);
      expect(Math.abs(arta.h - 400)).toBeLessThanOrEqual(1);
      expect(ba.w).not.toBeCloseTo(bb.w); // as caixas do PNG são diferentes
    });

  it('no projeto: trocar de expressão com margens diferentes não "pula" (arte útil e olhos iguais)', () => {
    const r = compileScreenplay({
      ...miniInput(
        { 'a.vnr': '@cena a\n@fundo fundo_a\n@entra ANA expr=estreita em=centro\n> um\n@expr ANA larga\n> dois' },
        { aliases: ['fundo_a'] },
      ),
      catalog: {
        formato: 'catalogo/0',
        imagens: {
          ...catalog(true).imagens,
          fundo_a: { arquivo: 'f.png', sha256: fakeSha('f'), largura: 1920, altura: 1080 },
        },
      },
    });
    ok(r);
    const [f1, f2] = r.frames;
    const a1 = f1?.images.find((i) => i.character === 'ANA');
    const a2 = f2?.images.find((i) => i.character === 'ANA');
    expect(Math.abs((a1?.eyes ?? 0) - (a2?.eyes ?? 9))).toBeLessThanOrEqual(1);
    expect(Math.abs((a1?.art?.h ?? 0) - (a2?.art?.h ?? 9))).toBeLessThanOrEqual(1);
  });
});

describe('proporção, espelhar, camadas e tremor', () => {
  it('uma dimensão tira a outra do arquivo; as duas fora da proporção = aviso', () => {
    const r = compile('@cena a\n@fundo fundo_a\n@objeto imagem ana_neutra em=50%,50% larg=20% como=p\n> um');
    ok(r);
    const o = slidesOf(r)[0]?.objects.find((x) => x.name === 'p') as SceneObject;
    expect(o.w / o.h).toBeCloseTo(800 / 1000, 3);
    const d = compile('@cena a\n@fundo fundo_a\n@objeto imagem ana_neutra em=50%,50%,20%,20% como=p\n> um');
    expect(d.diagnostics.some((x) => x.code === 'roteiro.proporcao' && x.severity === 'warning')).toBe(true);
  });

  it('espelhar: só quando pedido (no @entra ou na vaga)', () => {
    const sem = compile('@cena a\n@fundo fundo_a\n@entra ANA expr=neutra em=esquerda\n> um');
    expect(JSON.stringify(sem.sections)).not.toMatch(/flipH/);
    const com = compile('@cena a\n@fundo fundo_a\n@entra ANA expr=neutra em=esquerda espelhar\n> um');
    ok(com);
    expect(
      slidesOf(com)[0]
        ?.objects.filter((o) => o.flipH)
        .map((o) => o.name),
    ).toEqual(['ANA']);
    expect(com.frames[0]?.images.find((i) => i.character === 'ANA')?.flipH).toBe(true);
  });

  it('camada=: um efeito "de cenário" atrás dos personagens', () => {
    const r = compile(
      '@cena a\n@fundo fundo_a\n@entra ANA expr=neutra em=esquerda\n@fx efeito_x em=30%,40% camada=cenario como=nevoa\n> um',
    );
    ok(r);
    const names = slidesOf(r)[0]?.objects.map((o) => o.name) ?? [];
    expect(names.indexOf('nevoa')).toBeLessThan(names.indexOf('ANA'));
  });

  it('tremor com a tela cheia aberta: a tela está DENTRO do grupo que treme', () => {
    const r = compile('@cena a\n@fundo fundo_a\n@tela tela_um\n@tremor forte\n> treme');
    ok(r);
    const group = slidesOf(r)[0]?.objects[0] as Extract<SceneObject, { kind: 'group' }>;
    expect(group.kind).toBe('group');
    expect(group.children.map((c) => c.name)).toEqual(['Fundo fundo_a', 'Tela tela_um']);
    expect(group.x).toBeLessThan(0);
    // a amplitude nunca passa da sangria (não aparece faixa vazia na borda)
    const eff = slidesOf(r)[0]?.timeline?.main[0]?.effects[0];
    const xs = (eff?.behaviors[0] as { keyframes: { value: string }[] }).keyframes.map((k) =>
      Math.abs(Number(k.value.replace(/^#ppt_x/, '') || 0)),
    );
    expect(Math.max(...xs)).toBeLessThanOrEqual(0.03);
  });

  // correção final da F8.03a (achado do verificador): a tela cheia ficava com 960×540 exatos dentro do grupo e o pico
  // do tremor abria uma faixa na borda (preta sem @fundo; o fundo ao lado da ilustração com ele)
  it('tremor: a tela cheia (com ou sem @fundo) ganha a MESMA sangria do fundo; o que não cobre o palco fica igual', () => {
    for (const src of [
      '@cena a\n@tela tela_um\n> uma\n@tremor forte\n> treme',
      '@cena a\n@fundo fundo_a\n@tela tela_um\n@tremor forte\n> treme',
    ]) {
      const r = compile(src);
      ok(r);
      const group = slidesOf(r)[0]?.objects[0] as Extract<SceneObject, { kind: 'group' }>;
      expect(group.kind).toBe('group');
      const tela = group.children.find((c) => c.name === 'Tela tela_um') as SceneObject;
      const fundo = group.children.find((c) => c.name === 'Fundo fundo_a');
      // coordenadas dos filhos = do grupo; o grupo começa em -3 % → a tela começa na origem do grupo
      expect(tela.x).toBeCloseTo(0, 6);
      expect(tela.y).toBeCloseTo(0, 6);
      expect(tela.w).toBeCloseTo(group.w, 6);
      expect(tela.h).toBeCloseTo(group.h, 6);
      expect(tela.w / tela.h).toBeCloseTo(960 / 540, 6);
      if (fundo) expect([fundo.x, fundo.y, fundo.w, fundo.h]).toEqual([tela.x, tela.y, tela.w, tela.h]);
    }
    const parcial = compile(
      '@cena a\n@fundo fundo_a\n@objeto imagem ana_neutra em=50%,50% larg=20% como=p\n@tremor forte\n> treme',
    );
    ok(parcial);
    const g = slidesOf(parcial)[0]?.objects[0] as Extract<SceneObject, { kind: 'group' }>;
    const p = g.children.find((c) => c.name === 'p') as SceneObject;
    expect(p.w).toBeCloseTo(960 * 0.2, 3);
  });
});
