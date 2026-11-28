/**
 * F8.03a-fix — PE10: `@escolha` depois de um `@se/@senao/@fim` com uma caixa em cada ramo. O menu vai em TODA caixa
 * final de ramo que chega ao `@escolha` (recursivo nos condicionais aninhados; ramo que termina em `->` não recebe),
 * ou ganha slide próprio quando algum caminho chega sem caixa (ROTEIRO.md §5.1). O teste percorre o GRAFO do projeto
 * gerado: de todo slide, o fim da cena é alcançável (o laço sem saída do pedido não existe) e nenhuma caixa final de
 * ramo segue em silêncio para o destino da 1ª opção. Roteiros SINTÉTICOS (ANA, coreto inventado).
 */
import type { Action, SceneObject, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { compileScreenplay, type CompileResult } from '../src/index.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const ALIASES = ['fundo_a', 'ana_neutra'];
const compile = (text: string): CompileResult =>
  compileScreenplay(miniInput({ 'menu.vnr': text }, { aliases: ALIASES }));
const slidesOf = (r: CompileResult): Slide[] => r.sections.flatMap((s) => s.slides);
const textOf = (s: Slide): string => s.line?.runs.map((x) => x.text).join('') ?? '';

/** Destinos de um slide: toque, temporizadores, entrada e cliques das opções (`next` = o seguinte da lista). */
function successors(r: CompileResult, s: Slide): string[] {
  const order = slidesOf(r).map((x) => x.id);
  const out = new Set<string>();
  const visit = (acts: readonly Action[] | undefined): void => {
    for (const a of acts ?? []) {
      if (a.do === 'next') {
        const i = order.indexOf(s.id);
        if (order[i + 1]) out.add(order[i + 1] as string);
      } else if (a.do === 'goto') out.add(a.slide);
      else if (a.do === 'if') {
        visit(a.then);
        visit(a.else);
      }
    }
  };
  visit(s.advance?.tapActions);
  visit(s.onEnter);
  for (const t of s.timers ?? []) visit(t.actions);
  if (s.advance?.afterMs !== undefined && !s.advance.tapActions) visit([{ do: 'next' }]);
  const objs = (list: readonly SceneObject[]): void => {
    for (const o of list) {
      if (o.kind === 'group') objs(o.children);
      visit(o.on?.click);
    }
  };
  objs(s.objects);
  return [...out];
}

function reachable(r: CompileResult, from: string): Set<string> {
  const byId = new Map(slidesOf(r).map((s) => [s.id, s]));
  const seen = new Set<string>([from]);
  const stack = [from];
  while (stack.length) {
    const s = byId.get(stack.pop() as string);
    if (!s) continue;
    for (const n of successors(r, s))
      if (!seen.has(n)) {
        seen.add(n);
        stack.push(n);
      }
  }
  return seen;
}

/** De TODO slide, o slide do fim é alcançável (nenhum laço sem saída). */
function assertNoTrap(r: CompileResult, endText: string): void {
  const all = slidesOf(r);
  const end = all.find((s) => textOf(s) === endText);
  expect(end, `slide "${endText}"`).toBeDefined();
  const trapped = all.filter((s) => !reachable(r, s.id).has((end as Slide).id)).map((s) => textOf(s) || s.id);
  expect(trapped).toEqual([]);
}

const withChoices = (r: CompileResult): string[] =>
  slidesOf(r)
    .filter((s) => s.choices)
    .map((s) => textOf(s) || '(menu)');

const valid = (r: CompileResult): void => {
  expect(errorsOf(r)).toEqual([]);
  expect(formatProblems(r.project, r.sections)).toEqual([]);
};

const PEDIDO = `@cena menu
@fundo fundo_a
#menu
@se visto(#a)
> ANA já conhece o coreto.
@senao
> ANA chega ao coreto.
@fim
@escolha
  * Olhar o coreto. -> #a
  * Ir embora. -> #fim
#a
> O coreto está vazio.
-> #menu
#fim
> Fim.
`;

describe('F8.03a-fix — PE10: menu depois de @se/@senao/@fim', () => {
  it('o exemplo do pedido: o menu nas DUAS caixas finais, sem laço, mesmos itens, IDs de opção únicos', () => {
    const r = compile(PEDIDO);
    valid(r);
    expect(withChoices(r).sort()).toEqual(['ANA chega ao coreto.', 'ANA já conhece o coreto.']);
    // nenhum slide de menu a mais: o menu fica sobre as caixas (4 caixas = 4 slides); a cena COMEÇA o capítulo com
    // `@se`, então a rodada 3 põe na frente o slide de ENTRADA (sem texto) que decide o começo
    expect(slidesOf(r).map(textOf)).toEqual([
      '',
      'ANA já conhece o coreto.',
      'ANA chega ao coreto.',
      'O coreto está vazio.',
      'Fim.',
    ]);
    assertNoTrap(r, 'Fim.');
    const menus = slidesOf(r).filter((s) => s.choices);
    const items = menus.flatMap((s) => s.choices?.items ?? []);
    expect(new Set(items).size).toBe(items.length);
    // os mesmos itens (texto) e os mesmos destinos nos dois (o clique usa "next" ou "goto" conforme o slide de origem)
    const labels = (s: Slide): string[] =>
      (s.choices?.items ?? []).map((id) => {
        const o = s.objects.find((x) => x.id === id);
        return o?.kind === 'shape' ? (o.text?.paragraphs[0]?.runs.map((x) => x.text).join('') ?? '') : '';
      });
    expect(labels(menus[0] as Slide)).toEqual(['Olhar o coreto.', 'Ir embora.']);
    expect(labels(menus[1] as Slide)).toEqual(['Olhar o coreto.', 'Ir embora.']);
    expect(successors(r, menus[0] as Slide).sort()).toEqual(successors(r, menus[1] as Slide).sort());
    // nenhuma caixa com menu segue em silêncio (o toque é das opções)
    for (const m of menus) expect(m.advance?.tapActions).toBeUndefined();
  });

  it('sem pendência de palco antes do @se (o caso do laço medido no jogo): o menu nas duas, 0 slide preso', () => {
    const r = compile(PEDIDO.replace('@fundo fundo_a\n', '@fundo fundo_a\n> Na praça.\n'));
    valid(r);
    expect(withChoices(r).sort()).toEqual(['ANA chega ao coreto.', 'ANA já conhece o coreto.']);
    assertNoTrap(r, 'Fim.');
  });

  it('recompilar = mesmos bytes; os IDs das opções sobrevivem a uma edição de texto vizinha (travamento)', () => {
    const a = compile(PEDIDO);
    const b = compile(PEDIDO);
    expect(JSON.stringify(b.sections)).toBe(JSON.stringify(a.sections));
    const locks = a.locks;
    const edited = compileScreenplay(
      miniInput(
        { 'menu.vnr': PEDIDO.replace('ANA chega ao coreto.', 'ANA chega devagar ao coreto.') },
        {
          aliases: ALIASES,
          extra: { locks },
        },
      ),
    );
    expect(slidesOf(edited).map((s) => s.id)).toEqual(slidesOf(a).map((s) => s.id));
    const optIds = (r: CompileResult): string[] => slidesOf(r).flatMap((s) => s.choices?.items ?? []);
    expect(optIds(edited)).toEqual(optIds(a));
  });

  it('o contorno (o @escolha repetido dentro de cada ramo) compila com os mesmos slides e IDs de slide', () => {
    const contorno = PEDIDO.replace(
      '> ANA já conhece o coreto.\n',
      '> ANA já conhece o coreto.\n@escolha\n  * Olhar o coreto. -> #a\n  * Ir embora. -> #fim\n',
    );
    const r = compile(contorno);
    valid(r);
    const base = compile(PEDIDO);
    expect(slidesOf(r).map((s) => s.id)).toEqual(slidesOf(base).map((s) => s.id));
    expect(withChoices(r).sort()).toEqual(withChoices(base).sort());
    assertNoTrap(r, 'Fim.');
  });

  it('variante aninhada: o menu nas três caixas finais (recursivo)', () => {
    const r = compile(`@cena menu
@fundo fundo_a
#menu
@se visto(#a)
> Um.
@senao
@se visto(#b)
> Dois.
@senao
> Três.
@fim
@fim
@escolha
  * Ver A. -> #a
  * Ver B. -> #b
  * Sair. -> #fim
#a
> A.
-> #menu
#b
> B.
-> #menu
#fim
> Fim.
`);
    valid(r);
    expect(withChoices(r).sort()).toEqual(['Dois.', 'Três.', 'Um.']);
    expect(slidesOf(r)).toHaveLength(7); // 6 caixas + a entrada condicional do capítulo (rodada 3)
    assertNoTrap(r, 'Fim.');
  });

  it('variante com ramo terminando em "->": esse ramo não recebe o menu; os outros sim', () => {
    const r = compile(`@cena menu
@fundo fundo_a
#menu
@se visto(#a)
> Já vi.
-> #fim
@senao
> Primeira vez.
@fim
@escolha
  * Ver A. -> #a
  * Sair. -> #fim
#a
> A.
-> #menu
#fim
> Fim.
`);
    valid(r);
    expect(withChoices(r)).toEqual(['Primeira vez.']);
    assertNoTrap(r, 'Fim.');
  });

  it('variante com ramo sem caixa (e @se sem @senao): o menu ganha slide próprio, alcançado por todo caminho', () => {
    const semCaixa = compile(`@cena menu
@fundo fundo_a
#menu
> Antes.
@se visto(#a)
@var palpites += 1
@senao
> Primeira vez.
@fim
@escolha
  * Ver A. -> #a
  * Sair. -> #fim
#a
> A.
-> #menu
#fim
> Fim.
`);
    valid(semCaixa);
    expect(withChoices(semCaixa)).toEqual(['(menu)']);
    assertNoTrap(semCaixa, 'Fim.');
    const semSenao = compile(`@cena menu
@fundo fundo_a
#menu
> Antes.
@se visto(#a)
> Já vi.
@fim
@escolha
  * Ver A. -> #a
  * Sair. -> #fim
#a
> A.
-> #menu
#fim
> Fim.
`);
    valid(semSenao);
    expect(withChoices(semSenao)).toEqual(['(menu)']);
    assertNoTrap(semSenao, 'Fim.');
    // o caso comum não muda: caixa logo antes do @escolha = o menu sobre ela
    const comum = compile(`@cena menu
@fundo fundo_a
#menu
> Pergunta.
@escolha
  * Ver A. -> #a
  * Sair. -> #fim
#a
> A.
-> #menu
#fim
> Fim.
`);
    expect(withChoices(comum)).toEqual(['Pergunta.']);
    expect(slidesOf(comum)).toHaveLength(3);
  });

  it('junção de escolha antes do @escolha continua com slide próprio (ROTEIRO.md §5.1, sem mudança)', () => {
    const r = compile(`@cena menu
@fundo fundo_a
> Começo.
@escolha
  * Um. -> #um
  * Dois. -> #dois
#um
> Escolheu um.
@junta
#dois
> Escolheu dois.
@junta
@escolha
  * Ver A. -> #a
  * Sair. -> #fim
#a
> A.
-> #fim
#fim
> Fim.
`);
    valid(r);
    expect(withChoices(r)).toEqual(['Começo.', '(menu)']);
    assertNoTrap(r, 'Fim.');
  });
});
