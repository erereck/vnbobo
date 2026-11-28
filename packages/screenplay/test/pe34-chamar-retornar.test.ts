/**
 * PE34 (ROTEIRO v0.6): telas de consulta abertas por `call` e fechadas por `return`. `acao=chamar:<alvo>` = o fluxo do
 * `ir:` com o `goto` final trocado por `call` (as ações e os `@se` do caminho, iguais); `acao=retornar` = `return`
 * sem `fallback`; `retornar:titulo` / `retornar:<alvo>` = a reserva (`else`) para quando a pilha está vazia. Repro
 * SINTÉTICO: um launcher `tela#a` → `chamar:indice#i`; `indice` ↔ `pagina2` por `ir:`; Voltar = `retornar`.
 */
import type { Action, SceneObject, Slide } from '@vnbobo/format';
import { verifyProject } from '@vnbobo/verify';
import { describe, expect, it } from 'vitest';
import { gotoToCall, parseReturn, parseTargetRaw } from '../src/button-actions.ts';
import { compileScreenplay, type CompileResult, type ScreenplayConfig } from '../src/index.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const SCENES = (voltar: string, ver = 'chamar:indice#i'): Record<string, string> => ({
  'um.vnr': '@cena um\n@fundo fundo_a\n> Um começa.\n> Um termina.\n',
  'tela.vnr': `@cena tela\n@fundo fundo_a\n#a\n@flag viu\n@botao "Ver" em=50%,50%,30%,12% acao=${ver} como=ver\n@clique botoes\n`,
  'indice.vnr': `@cena indice\n@fundo fundo_a\n#i\n@objeto texto "Índice" em=10%,10%,80%,20% como=titulo_i\n@botao "Página 2" em=30%,60%,30%,12% acao=ir:pagina2 como=p2\n@botao "Voltar" em=70%,60%,30%,12% acao=${voltar} como=voltar\n@clique botoes\n`,
  'pagina2.vnr':
    '@cena pagina2\n@fundo fundo_a\n@objeto texto "Página 2" em=10%,10%,80%,20% como=titulo_p\n@botao "Índice" em=50%,60%,30%,12% acao=ir:indice#i como=indice\n@clique botoes\n',
});
const CONFIG: ScreenplayConfig = {
  variaveis: [{ name: 'viu', type: 'boolean', initial: false, scope: 'series' }],
  capitulos: [
    { id: 'cap1', cenas: ['um.vnr'] },
    { id: 'extras', tipo: 'launcher', cenas: ['tela.vnr', 'indice.vnr', 'pagina2.vnr'] },
  ],
};
const compile = (voltar: string, ver?: string): CompileResult =>
  compileScreenplay(miniInput(SCENES(voltar, ver), { aliases: ['fundo_a'], config: CONFIG }));

const objects = (s: Slide): SceneObject[] => s.objects;
const clickOf = (r: CompileResult, name: string): Action[] => {
  for (const sec of r.sections)
    for (const s of sec.slides) {
      const o = objects(s).find((x) => x.name === name);
      if (o?.on?.click) return o.on.click as Action[];
    }
  throw new Error(`botão ${name}`);
};
const firstOf = (r: CompileResult, scene: string): string =>
  r.sections.find((s) => s.section === scene)?.slides[0]?.id ?? '?';
const callIssues = (r: CompileResult): string[] =>
  verifyProject(r.project, r.sections)
    .issues.filter((i) => i.code === 'flow.callWithoutReturn')
    .map((i) => i.message);

describe('PE34 — chamar e retornar', () => {
  it('repro: chamar = call com as ações do caminho; retornar = return sem fallback; 0 erro; nenhum callWithoutReturn', () => {
    const r = compile('retornar');
    expect(errorsOf(r)).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    expect(clickOf(r, 'ver')).toEqual([{ do: 'call', slide: firstOf(r, 'indice') }]);
    expect(clickOf(r, 'voltar')).toEqual([{ do: 'return', fallback: 'none' }]);
    expect(clickOf(r, 'p2')).toEqual([{ do: 'goto', slide: firstOf(r, 'pagina2') }]);
    expect(callIssues(r)).toEqual([]);
  });

  it('chamar atravessa ações e @se do caminho iguais ao ir:', () => {
    const scenes = SCENES('retornar', 'chamar:#ponte');
    // a ponte: um trecho sem caixa depois da tela (rótulo, ação e @se até o salto)
    scenes['tela.vnr'] += '#ponte\n@flag passou\n@se viu\n-> indice#i\n@fim\n-> pagina2\n';
    const cfg: ScreenplayConfig = {
      ...CONFIG,
      variaveis: [...(CONFIG.variaveis ?? []), { name: 'passou', type: 'boolean', initial: false, scope: 'series' }],
      capitulos: [
        { id: 'cap1', cenas: ['um.vnr'] },
        { id: 'extras', tipo: 'launcher', cenas: ['tela.vnr', 'indice.vnr', 'pagina2.vnr'] },
      ],
    };
    const r = compileScreenplay(miniInput(scenes, { aliases: ['fundo_a'], config: cfg }));
    expect(errorsOf(r)).toEqual([]);
    const i = firstOf(r, 'indice');
    const p = firstOf(r, 'pagina2');
    expect(clickOf(r, 'ver')).toEqual([
      { do: 'setFlag', name: 'passou', value: 'true' },
      { do: 'if', cond: 'viu', then: [{ do: 'call', slide: i }], else: [{ do: 'call', slide: p }] },
    ]);
  });

  it('retornar:titulo e retornar:<alvo> = a reserva no else', () => {
    const t = compile('retornar:titulo');
    expect(errorsOf(t)).toEqual([]);
    expect(formatProblems(t.project, t.sections)).toEqual([]);
    expect(clickOf(t, 'voltar')).toEqual([{ do: 'return', fallback: 'none', else: [{ do: 'menu', menu: 'title' }] }]);
    const a = compile('retornar:tela#a');
    expect(errorsOf(a)).toEqual([]);
    expect(formatProblems(a.project, a.sections)).toEqual([]);
    expect(clickOf(a, 'voltar')).toEqual([
      // o @flag de #a é o prelúdio (onEnter) do 1º slide de tela: o else só salta
      { do: 'return', fallback: 'none', else: [{ do: 'goto', slide: firstOf(a, 'tela') }] },
    ]);
  });

  it('alvo desconhecido = erro roteiro.alvo como no ir:', () => {
    const r = compile('retornar', 'chamar:nada#x');
    expect(errorsOf(r).map((d) => d.code)).toEqual(['roteiro.alvo']);
    const s = compile('retornar:nada');
    expect(errorsOf(s).map((d) => d.code)).toEqual(['roteiro.alvo']);
  });

  it('funções puras', () => {
    expect(parseReturn('retornar')).toBe('');
    expect(parseReturn('retornar:titulo')).toBe('titulo');
    expect(parseReturn('voltar')).toBeNull();
    expect(parseTargetRaw('#r')).toEqual({ label: 'r' });
    expect(parseTargetRaw('CENA#r')).toEqual({ scene: 'CENA', label: 'r' });
    expect(parseTargetRaw('CENA')).toEqual({ scene: 'CENA' });
    expect(gotoToCall([{ do: 'endShow' }])).toBeNull();
    expect(gotoToCall([])).toBeNull();
  });
});
