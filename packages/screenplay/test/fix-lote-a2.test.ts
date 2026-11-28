/**
 * ROTEIRO v0.4, lote A (metade 2): PE15 (`@layout balao ancora=` com a instância de um `@objeto`/`@fx`), PE18
 * (`@escolha faixa=topo,base[,largura][,alinhamento]`) e PE20 (`palco*.json > bustos > esfumar`: borda suave nos
 * bustos). Roteiros SINTÉTICOS (cenas, nomes e textos inventados), em memória.
 */
import { resolveSlide, type ImageObject, type SceneObject, type Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { parseMenuBand } from '../src/directives/vitrine/attributes.ts';
import { compileScreenplay, formatDiagnostic, type CompileInput, type CompileResult } from '../src/index.ts';
import type { StageConfig } from '../src/types.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const ALIASES = ['fundo_a', 'ana_neutra', 'caio_serio', 'figurante', 'efeito_x', 'ana_corpo'];
const input = (text: string, stage?: StageConfig[]): CompileInput => {
  const i = miniInput({ 'a.vnr': text }, { aliases: ALIASES, ...(stage ? { extra: { stage } } : {}) });
  // `ana_corpo`: PNG com margem transparente embaixo (corpo inteiro, não é busto)
  const imgs = (i.catalog as { imagens: Record<string, Record<string, unknown>> }).imagens;
  imgs['ana_corpo'] = { ...imgs['ana_corpo'], arteUtil: [200, 100, 400, 800] };
  return i;
};
const compile = (text: string, stage?: StageConfig[]): CompileResult => compileScreenplay(input(text, stage));
const lines = (...l: string[]): string => ['@cena a', '@fundo fundo_a', ...l].join('\n');
const slidesOf = (r: CompileResult): Slide[] => r.sections.flatMap((s) => s.slides);
const codes = (r: CompileResult, code: string): string[] =>
  r.diagnostics.filter((d) => d.code === code).map((d) => `${d.severity}@${d.at?.line ?? '?'}`);
const ok = (r: CompileResult): void => {
  expect(errorsOf(r).map(formatDiagnostic)).toEqual([]);
  expect(formatProblems(r.project, r.sections)).toEqual([]);
};
const optionBoxes = (r: CompileResult): { x: number; y: number; w: number; h: number }[] => {
  const menu = slidesOf(r).find((s) => (s.choices?.items.length ?? 0) > 0) as Slide;
  return (menu.choices?.items ?? []).map((id) => {
    const o = menu.objects.find((x) => x.id === id) as SceneObject;
    return { x: o.x, y: o.y, w: o.w, h: o.h };
  });
};
const MENU = [
  '> Para onde?',
  '',
  '  * Praia -> #p',
  '  * Canoa -> #c',
  '#p',
  '> Praia.',
  '@junta',
  '#c',
  '> Canoa.',
  '@junta',
  '> Fim.',
];
const menuScene = (attrs: string): string => {
  const m = [...MENU];
  m[1] = `@escolha ${attrs}`.trim();
  return lines(...m);
};

describe('ROTEIRO v0.4 — lote A, metade 2', { timeout: 60_000 }, () => {
  it('PE15: ancora= aceita o como= de um @objeto imagem (o balão aponta para a caixa dele)', () => {
    const r = compile(
      lines('@objeto imagem figurante em=80%,50%,8%,36% como=fig', '@layout balao ancora=fig', 'CAIO: Olá!'),
    );
    ok(r);
    expect(codes(r, 'roteiro.balao')).toEqual([]);
    const slide = slidesOf(r)[0] as Slide;
    const fig = slide.objects.find((o) => o.name === 'fig') as SceneObject;
    expect(slide.line?.anchor).toBe(fig.id);
    // o formato põe o balão em cima da caixa da âncora (a ponta no alto dela)
    const all = new Map(slidesOf(r).map((s) => [s.id, s]));
    const res = resolveSlide(
      { stage: r.project.stage, characters: r.project.characters, layouts: r.project.layouts },
      slide.id,
      (id) => all.get(id),
    );
    const dialogue = res.slide.objects.find((o) => o.kind === 'shape' && o.text?.role === 'dialogue') as SceneObject;
    expect(dialogue.y + dialogue.h).toBeLessThanOrEqual(fig.y);
    expect(Math.abs(dialogue.x + dialogue.w / 2 - (fig.x + fig.w / 2))).toBeLessThan(dialogue.w / 2);
  });

  it('PE15: ancora= com o como= de @fx e @objeto texto; o personagem de mesmo nome vence; ausente = aviso', () => {
    const fx = compile(lines('@fx efeito_x em=30%,40% como=brilho', '@layout balao ancora=brilho', 'CAIO: Oi.'));
    ok(fx);
    const s0 = slidesOf(fx)[0] as Slide;
    expect(s0.line?.anchor).toBe(s0.objects.find((o) => o.name === 'brilho')?.id);
    const tx = compile(
      lines('@objeto texto "Placa" em=50%,60%,20%,8% como=placa', '@layout balao ancora=placa', 'CAIO: Oi.'),
    );
    ok(tx);
    const s1 = slidesOf(tx)[0] as Slide;
    expect(s1.line?.anchor).toBe(s1.objects.find((o) => o.name === 'placa')?.id);
    const pers = compile(lines('@entra CAIO expr=serio em=centro', '@layout balao ancora=CAIO', 'CAIO: Oi.'));
    ok(pers);
    const s2 = slidesOf(pers)[0] as Slide;
    expect(s2.line?.anchor).toBe(s2.objects.find((o) => o.tags?.includes('personagem'))?.id);
    const none = compile(lines('@layout balao ancora=ninguem', 'CAIO: Oi.'));
    expect(codes(none, 'roteiro.balao')).toEqual(['warning@4']);
    expect((slidesOf(none)[0] as Slide).line?.anchor).toBeUndefined();
  });

  it('PE18: faixa= põe as opções na faixa pedida (só neste menu)', () => {
    const base = optionBoxes(compile(menuScene('')));
    const r = compile(menuScene('faixa=10%,40%'));
    ok(r);
    const b = optionBoxes(r);
    // a pilha se centra na faixa 54–216 pt (10 %–40 % de 540)
    const mid = ((b[0] as { y: number }).y + ((b[1] as { y: number; h: number }).y + (b[1] as { h: number }).h)) / 2;
    expect(mid).toBeCloseTo(135, 3);
    expect(b.map((x) => [x.x, x.w])).toEqual(base.map((x) => [x.x, x.w])); // largura e alinhamento: os do padrão
    const r2 = compile(menuScene('faixa=10%,40%,30%,direita'));
    ok(r2);
    const b2 = optionBoxes(r2)[0] as { x: number; w: number };
    expect(b2.w).toBeCloseTo(288, 3);
    expect(b2.x + b2.w).toBeCloseTo(960 - 38.4, 3);
  });

  it('PE18: faixa= vence posicao= (em qualquer ordem, com aviso) e a chave menu do palco', () => {
    const only = optionBoxes(compile(menuScene('faixa=5%,30%,40%,esquerda')));
    for (const attrs of ['posicao=baixo faixa=5%,30%,40%,esquerda', 'faixa=5%,30%,40%,esquerda posicao=baixo']) {
      const r = compile(menuScene(attrs));
      expect(errorsOf(r)).toEqual([]);
      expect(r.diagnostics.some((d) => d.severity === 'warning' && d.message.includes('faixa= na mesma linha'))).toBe(
        true,
      );
      expect(optionBoxes(r)).toEqual(only);
    }
    const stage: StageConfig[] = [{ menu: { topo: 0.5, base: 0.7, largura: 0.5, alinhamento: 'direita' } }];
    const withStage = compile(menuScene('faixa=5%,30%'), stage);
    ok(withStage);
    const ws = optionBoxes(withStage);
    // topo/base da linha; largura e alinhamento do palco (o campo omitido fica o do palco)
    expect((ws[0] as { w: number }).w).toBeCloseTo(480, 3);
    const mid = ((ws[0] as { y: number }).y + ((ws[1] as { y: number; h: number }).y + (ws[1] as { h: number }).h)) / 2;
    expect(mid).toBeCloseTo(0.175 * 540, 3);
  });

  it('PE18: faixa= inválida é erro; sem faixa= o menu sai igual (mesmos bytes)', () => {
    for (const bad of [
      'faixa=40%',
      'faixa=50%,20%',
      'faixa=10%,140%',
      'faixa=a,b',
      'faixa=10%,40%,0%',
      'faixa=1,2,3,4',
    ])
      expect(errorsOf(compile(menuScene(bad))).map((d) => `${d.code} ${d.message.slice(0, 6)}`)).toEqual([
        'roteiro.extensao faixa=',
      ]);
    expect(parseMenuBand('10%,40%,60%,centro', { w: 960, h: 540 })).toEqual({
      top: 0.1,
      bottom: 0.4,
      width: 0.6,
      align: 'centro',
    });
    // sem %: ≤ 1 = fração, > 1 = pt (como a chave menu)
    expect(parseMenuBand('0.1,270,480', { w: 960, h: 540 })).toEqual({ top: 0.1, bottom: 0.5, width: 0.5 });
    // sem faixa=: as caixas das opções do padrão (as mesmas de antes da v0.4, medidas no compilador da v0.3)
    expect(optionBoxes(compile(menuScene('')))).toEqual([
      { x: 192, y: 142, w: 576, h: 52 },
      { x: 192, y: 206, w: 576, h: 52 },
    ]);
  });

  it('PE20: bustos.esfumar põe softEdge nos bustos (arte útil cortada embaixo), não no corpo inteiro', () => {
    const text = lines(
      '@entra ANA expr=neutra em=esquerda',
      '@entra CAIO expr=serio em=direita',
      '@objeto imagem figurante em=50%,50% como=fig',
      '> um.',
      '@clique',
    );
    const plain = compile(text);
    const soft = compile(text, [{ bustos: { esfumar: 20 } }]);
    ok(soft);
    const imgs = (r: CompileResult): ImageObject[] =>
      (slidesOf(r)[0] as Slide).objects.filter((o): o is ImageObject => o.kind === 'image');
    expect(imgs(plain).every((o) => o.effects === undefined)).toBe(true);
    const chars = imgs(soft).filter((o) => o.tags?.includes('personagem'));
    expect(chars.length).toBe(2);
    expect(chars.map((o) => o.effects)).toEqual([{ softEdge: { radius: 20 } }, { softEdge: { radius: 20 } }]);
    // objeto (não personagem) fica como está
    expect(imgs(soft).find((o) => o.name === 'fig')?.effects).toBeUndefined();
    // `true` = o padrão (24 pt num palco de 540)
    const def = compile(lines('@entra ANA expr=neutra em=esquerda', '> um.'), [{ bustos: { esfumar: true } }]);
    ok(def);
    const ana = (slidesOf(def)[0] as Slide).objects.find((o) => o.tags?.includes('personagem')) as ImageObject;
    expect(ana.effects).toEqual({ softEdge: { radius: 24 } });
  });

  it('PE20: corpo inteiro não esfuma; sem a chave (ou esfumar=false) os bytes são os de antes; inválido = aviso', () => {
    const r = compile(lines('@entra ANA expr=corpo em=esquerda', '> um.'), [{ bustos: { esfumar: 20 } }]);
    ok(r);
    const ana = (slidesOf(r)[0] as Slide).objects.find((o) => o.tags?.includes('personagem')) as ImageObject;
    expect(ana).toBeDefined();
    expect(ana.effects).toBeUndefined();
    const text = lines('@entra ANA expr=neutra em=esquerda', '> um.', '@espera 500');
    const ref = JSON.stringify(compile(text).sections);
    expect(JSON.stringify(compile(text, [{ bustos: { esfumar: false } }]).sections)).toBe(ref);
    const zero = compile(text, [{ bustos: { esfumar: 0 } }]);
    expect(JSON.stringify(zero.sections)).toBe(ref);
    expect(codes(zero, 'dados.palco')).toEqual([]);
    const bad = compile(text, [{ bustos: { esfumar: 'muito' } }]);
    expect(JSON.stringify(bad.sections)).toBe(ref);
    expect(bad.diagnostics.some((d) => d.code === 'dados.palco' && d.severity === 'warning')).toBe(true);
  });
});
