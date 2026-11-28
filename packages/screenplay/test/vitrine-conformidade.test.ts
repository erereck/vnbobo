/**
 * Conformidade da vitrine (F8.03d): cada exemplo `// exemplo: <nome>` do `docs/ROTEIRO_VITRINE.md` compila (com o
 * catálogo SINTÉTICO abaixo) com 0 erro, valida no formato e dá o RESUMO esperado — slide a slide: tipo, transição,
 * menu, efeitos (classe e intensidade) e os objetos da vitrine. O documento e o teste andam juntos: mudar um exemplo
 * sem atualizar o esperado falha aqui. Nada de jogo.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SceneObject, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { formatDiagnostic, type CompileResult, type ScreenplayCatalog } from '../src/index.ts';
import { compileVitrine } from '../src/directives/vitrine/compile.ts';
import { errorsOf, fakeSha, formatProblems, parseAll } from './support.ts';

const DOC = join(import.meta.dirname, '..', '..', '..', 'docs', 'ROTEIRO_VITRINE.md');

/** Os exemplos do documento: blocos ```vnr que começam com `// exemplo: <nome>`. */
function examples(): Map<string, string> {
  const md = readFileSync(DOC, 'utf8').replace(/\r\n/g, '\n');
  const out = new Map<string, string>();
  for (const m of md.matchAll(/```vnr\n([\s\S]*?)```/g)) {
    const body = m[1] as string;
    const name = /^\/\/ exemplo: ([a-z0-9-]+)/.exec(body)?.[1];
    if (name) out.set(name, body);
  }
  return out;
}

const BACKGROUNDS = ['fundo_parque', 'fundo_praia', 'fundo_rua', 'tela_aquarela', 'ilustracao_praia'];
const SPRITES = [
  'ana_neutra',
  'caio_neutra',
  'lia_neutra',
  'catavento_a',
  'catavento_b',
  'vagalume_a',
  'tabuleta_vermelha',
  'tabuleta_verde',
];

function catalog(): ScreenplayCatalog {
  const imagens: Record<string, unknown> = {};
  for (const a of BACKGROUNDS)
    imagens[a] = { arquivo: `img/${a}.png`, sha256: fakeSha(a), largura: 1920, altura: 1080, alfa: false };
  for (const a of SPRITES)
    imagens[a] = {
      arquivo: `img/${a}.png`,
      sha256: fakeSha(a),
      largura: 800,
      altura: 1000,
      alfa: true,
      arteUtil: [200, 100, 400, 900],
    };
  (imagens['fundo_parque'] as Record<string, unknown>)['regioes'] = {
    chafariz: [700, 500, 260, 220],
    balanco: [1300, 700, 300, 120],
  };
  return { formato: 'catalogo/0', imagens } as ScreenplayCatalog;
}

function compileExample(text: string): CompileResult {
  const { scenes, diagnostics } = parseAll([{ name: 'exemplo.vnr', text }]);
  expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  return compileVitrine({ scenes, catalog: catalog() });
}

/** Resumo de um slide: tipo, transição, menu, efeitos e os objetos da vitrine (próprios). */
function digest(r: CompileResult): string[] {
  const slides: Slide[] = r.sections.flatMap((s) => s.slides);
  const walk = (l: readonly SceneObject[], out: SceneObject[] = []): SceneObject[] => {
    for (const o of l) {
      out.push(o);
      if (o.kind === 'group') walk(o.children, out);
    }
    return out;
  };
  return slides.map((s) => {
    const parts: string[] = [s.kind === 'cutscene' ? 'passo' : s.line ? 'caixa' : 'slide'];
    if (s.transition)
      parts.push(
        `tr=${s.transition.type}${s.transition.dir ? `:${s.transition.dir}` : ''}${s.transition.throughBlack ? ':preto' : ''}${s.transition.morph ? `:${s.transition.morph}` : ''}`,
      );
    if (s.choices) parts.push(`menu=${s.choices.items.length}`);
    const fx = (s.timeline?.main ?? [])
      .flatMap((g) => g.effects)
      .map((e) => `${e.class}${e.intensity ? `/${e.intensity}` : ''}${e.iterate ? `/${e.iterate.type}` : ''}`);
    if (fx.length) parts.push(`fx=${fx.join(',')}`);
    const vit = walk(s.objects)
      .filter((o) => o.identity?.startsWith('vitrine-') || o.kind === 'control' || o.kind === 'hotspot')
      .map(
        (o) =>
          `${o.kind}${(o as { fill?: { type: string } }).fill ? `:${(o as { fill: { type: string } }).fill.type}` : ''}`,
      );
    if (vit.length) parts.push(`obj=${vit.join(',')}`);
    return parts.join(' ');
  });
}

/** O esperado de cada exemplo (revisado à mão contra o documento). */
const EXPECTED: Record<string, string[]> = {
  // a fala da pergunta vira o menu dos 2 pontos + a saída; o contador é um control; os destinos, caixas comuns
  alvo: ['caixa menu=3 obj=shape:none,shape:none,shape:solid,control', 'caixa', 'caixa', 'caixa'],
  // a fala seguinte ao @move entra pelo Morph, sem efeito nenhum
  move: ['caixa', 'caixa tr=morph'],
  // cada passeio é um passo automático com UM efeito de movimento; as falas depois ficam no enquadramento
  camera: ['caixa', 'passo fx=emph/motion', 'caixa', 'passo fx=emph/motion', 'caixa'],
  anima: ['caixa', 'caixa fx=emph/motion'],
  // 1ª luz entra com a fala; a troca é um passo (sai a velha, entra a nova); foco entra com a fala; os "fim", passos
  luz: [
    'caixa fx=entr obj=shape:solid,shape:solid,shape:gradient',
    'passo fx=entr,exit',
    'caixa',
    'caixa fx=entr',
    'passo fx=exit',
    'passo fx=exit',
    'caixa',
  ],
  // o lampejo (imagem + vinheta) é um passo automático com os 2 efeitos de flash
  lampejo: ['caixa obj=image,shape:gradient', 'passo fx=exit/flash,exit/flash', 'caixa'],
  quadro: ['caixa obj=control,control', 'caixa', 'caixa'],
  troca: ['caixa', 'caixa tr=dissolve'],
  transicao: ['caixa fx=entr', 'caixa tr=push:l fx=entr/letter', 'caixa tr=fade:preto'],
  menu: ['caixa menu=2', 'caixa', 'caixa', 'caixa'],
  // o cartão é um passo; a multidão (6), o carimbo, o recorte e o enxame (12) ficam no slide-base do trecho
  extras: [
    'passo fx=exit,exit,exit obj=image,image,image,image,image,image,shape:solid,image,image,image,image,image,image,image,image,image,image,image,image,shape:solid,shape:none,shape:none',
    'caixa fx=entr/motion,entr,entr,entr',
    'caixa',
  ],
};

describe('exemplos do ROTEIRO_VITRINE.md', () => {
  const ex = examples();

  it('o documento tem os exemplos das diretivas obrigatórias e dos pedidos', () => {
    expect([...ex.keys()].sort()).toEqual(
      ['alvo', 'anima', 'camera', 'extras', 'lampejo', 'luz', 'menu', 'move', 'quadro', 'transicao', 'troca'].sort(),
    );
  });

  for (const [name, text] of examples())
    it(`exemplo "${name}" compila igual ao esperado e valida`, () => {
      const r = compileExample(text);
      expect(errorsOf(r).map(formatDiagnostic)).toEqual([]);
      expect(r.diagnostics.filter((d) => d.severity === 'warning').map(formatDiagnostic)).toEqual([]);
      expect(formatProblems(r.project, r.sections)).toEqual([]);
      if (process.env['VNBOBO_VITRINE_RESUMO']) console.log(name, JSON.stringify(digest(r), null, 1));
      expect(digest(r)).toEqual(EXPECTED[name]);
      // determinismo: recompilar = mesmos bytes
      expect(JSON.stringify(compileExample(text).sections)).toBe(JSON.stringify(r.sections));
    });
});
