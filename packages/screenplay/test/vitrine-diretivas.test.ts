/**
 * Vitrine (F8.03d; `docs/ROTEIRO_VITRINE.md`): as diretivas, uma por teste, com os critérios do `docs/PLANO_F8.md`
 * (F8.03d) medidos no projeto compilado — `@move` pelo Morph sem esmaecer; `@camera` sem borda; `@alvo` com alvo
 * ≥ 44 px no celular, teclado, volta à cena e contador "N de M"; `@multidao`/`@enxame` determinísticos; `@lampejo`
 * sem galeria e sem parar o Auto; `@luz`/`@foco` abaixo dos personagens; `@quadro` que acompanha a variável; todo
 * efeito de tremor/flash/movimento com `intensity`; nenhum `flipH` sem pedido; todo slide válido no formato. Roteiros
 * SINTÉTICOS (ANA, CAIO, `fundo_a`…); nada de jogo.
 */
import { interpolate, type Action, type ExprValue, type SceneObject, type Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  compileScreenplay,
  formatDiagnostic,
  type CompileInput,
  type CompileResult,
  type ScreenplayCatalog,
} from '../src/index.ts';
import { compileVitrine } from '../src/directives/vitrine/compile.ts';
import { createRegistry } from '../src/extension.ts';
import { cameraBox, VITRINE_CONFIG } from '../src/directives/vitrine/index.ts';
import { conformidadeInput, errorsOf, fakeSha, formatProblems, miniInput } from './support.ts';

const ALIASES = [
  'fundo_a',
  'fundo_b',
  'tela_a',
  'ana_neutra',
  'caio_neutra',
  'catavento_a',
  'catavento_b',
  'vagalume_a',
  'tabuleta_a',
  'tabuleta_b',
];

/** Compila com a vitrine; o fundo `fundo_a` tem as regiões `canoa` e `moinho` (px da imagem 1920×1080). */
function vit(text: string, extra: Partial<CompileInput> = {}): CompileResult {
  const input = miniInput({ 'a.vnr': text }, { aliases: ALIASES });
  const imagens = { ...(input.catalog?.imagens ?? {}) } as Record<string, Record<string, unknown>>;
  imagens['fundo_a'] = { ...imagens['fundo_a'], regioes: { canoa: [100, 200, 60, 80], moinho: [1200, 300, 300, 200] } };
  const catalog = { ...input.catalog, imagens } as ScreenplayCatalog;
  return compileVitrine({ ...input, catalog, ...extra });
}

const ok = (r: CompileResult): CompileResult => {
  expect(errorsOf(r).map(formatDiagnostic)).toEqual([]);
  expect(formatProblems(r.project, r.sections)).toEqual([]);
  return r;
};

const slidesOf = (r: CompileResult): Slide[] => r.sections.flatMap((s) => s.slides);
const byId = (r: CompileResult): Map<string, Slide> => new Map(slidesOf(r).map((s) => [s.id, s]));

/** Os objetos (com filhos de grupo) de todos os slides. */
function allObjects(r: CompileResult): SceneObject[] {
  const out: SceneObject[] = [];
  const walk = (l: readonly SceneObject[]): void => {
    for (const o of l) {
      out.push(o);
      if (o.kind === 'group') walk(o.children);
    }
  };
  for (const s of slidesOf(r)) walk(s.objects);
  return out;
}

/** Visibilidade efetiva de um objeto num slide (próprio, ou herdado com a sobrescrita do slide). */
function visibleIn(r: CompileResult, slide: Slide, id: string): boolean {
  const own = slide.objects.find((o) => o.id === id);
  if (own) return !own.hidden;
  const ov = slide.overrides?.[id];
  if (ov?.hidden !== undefined) return !ov.hidden;
  const parent = slide.inherits ? byId(r).get(slide.inherits.from) : undefined;
  return parent ? visibleIn(r, parent, id) : false;
}

const effectsOf = (s: Slide | undefined) => (s?.timeline?.main ?? []).flatMap((g) => g.effects);

const ANA = '@entra ANA expr=neutra em=esquerda';

describe('@move — anda pelo Morph', () => {
  it('slide seguinte com transição Morph, o MESMO objeto (identidade) noutro lugar e 0 esmaecer no plano', () => {
    const r = ok(vit(['@cena a', '@fundo fundo_a', ANA, '> um', '@move ANA direita 900', '> dois'].join('\n')));
    const [um, dois] = slidesOf(r);
    expect(slidesOf(r).length).toBe(2);
    expect(dois?.transition).toEqual({ type: 'morph', ms: 900, msSource: 'explicit' });
    const ana = um?.objects.find((o) => o.identity === 'pers:ANA') as SceneObject;
    expect(ana).toBeDefined();
    expect(dois?.overrides?.[ana.id]?.x).toBeGreaterThan(ana.x); // andou para a direita, mesmo objeto
    // nenhum objeto esmaece no plano do Morph (nem efeito algum)
    expect(effectsOf(dois)).toEqual([]);
  });

  it('o @move mantém o dy= da entrada (PE08) e não espelha sem pedido', () => {
    const r = ok(vit(['@cena a', '@fundo fundo_a', `${ANA} dy=40`, '> um', '@move ANA direita', '> dois'].join('\n')));
    const plain = ok(vit(['@cena a', '@fundo fundo_a', ANA, '> um', '@move ANA direita', '> dois'].join('\n')));
    const y = (x: CompileResult): number => slidesOf(x)[0]?.objects.find((o) => o.identity === 'pers:ANA')?.y as number;
    expect(y(r) - y(plain)).toBeCloseTo(40, 6);
    // depois do @move, a caixa nova continua 40 pt abaixo: o override só muda x
    const ana = slidesOf(r)[0]?.objects.find((o) => o.identity === 'pers:ANA') as SceneObject;
    expect(slidesOf(r)[1]?.overrides?.[ana.id]?.y).toBeUndefined();
    expect(allObjects(r).filter((o) => o.flipH).length).toBe(0);
  });

  it('destino desconhecido e item fora do palco = erro com a posição', () => {
    const r = vit(['@cena a', '@fundo fundo_a', ANA, '@move ANA longe', '@move CAIO direita', '> um'].join('\n'));
    const msgs = errorsOf(r).map(formatDiagnostic);
    expect(msgs.some((m) => /a\.vnr:4:\d+: .*vaga desconhecida "longe"/.test(m))).toBe(true);
    expect(msgs.some((m) => /a\.vnr:5:\d+: .*"CAIO" não está no palco/.test(m))).toBe(true);
  });
});

describe('@camera — passeio sem borda', () => {
  const STAGE = { w: 960, h: 540 };
  /** A caixa no tempo t (escala pelo centro + movimento do centro, os dois lineares no mesmo tempo). */
  const at = (a: { x: number; y: number; w: number; h: number }, b: typeof a, t: number): typeof a => {
    const s = 1 + (b.w / a.w - 1) * t;
    const cx = a.x + a.w / 2 + (b.x + b.w / 2 - (a.x + a.w / 2)) * t;
    const cy = a.y + a.h / 2 + (b.y + b.h / 2 - (a.y + a.h / 2)) * t;
    return { x: cx - (a.w * s) / 2, y: cy - (a.h * s) / 2, w: a.w * s, h: a.h * s };
  };
  const covers = (b: { x: number; y: number; w: number; h: number }): boolean =>
    b.x <= 1e-6 && b.y <= 1e-6 && b.x + b.w >= STAGE.w - 1e-6 && b.y + b.h >= STAGE.h - 1e-6;

  it('a caixa final cobre o palco e TODO quadro intermediário também (amostragem das 4 bordas, 101 tempos)', () => {
    const full = { x: 0, y: 0, ...STAGE };
    // regiões nos cantos e no meio: a posição é empurrada para dentro quando o centro não cabe
    for (const r of [
      { x: 0, y: 0, w: 200, h: 100 },
      { x: 860, y: 480, w: 100, h: 60 },
      { x: 400, y: 200, w: 300, h: 160 },
      { x: 0, y: 300, w: 960, h: 240 },
    ]) {
      const b = cameraBox(full, r, STAGE);
      expect(covers(b)).toBe(true);
      for (let k = 0; k <= 100; k++) expect(covers(at(full, b, k / 100))).toBe(true);
      // e de volta (o "volta")
      for (let k = 0; k <= 100; k++) expect(covers(at(b, full, k / 100))).toBe(true);
    }
  });

  it('compila para animScale + animMotion com intensity motion num passo próprio; depois a imagem FICA enquadrada', () => {
    const r = ok(
      vit(
        [
          '@cena a',
          '@tela tela_a',
          '> antes',
          '@camera tela_a ate=40%,30%,30%,20% 3000 curva=suave',
          '> perto',
          '@camera tela_a volta 1500',
          '> longe',
        ].join('\n'),
      ),
    );
    const s = slidesOf(r);
    expect(s.length).toBe(5); // antes, passo da câmera, perto, passo da volta, longe
    const passo = s[1] as Slide;
    expect(passo.line).toBeUndefined();
    expect(passo.advance).toEqual({ onClick: false, afterMs: 0 });
    const fx = effectsOf(passo);
    expect(fx.length).toBe(1);
    expect(fx[0]?.intensity).toBe('motion');
    expect(fx[0]?.behaviors.map((b) => b.type)).toEqual(['animScale', 'animMotion']);
    expect(fx[0]?.behaviors.every((b) => b.dur === 3000 && b.accel === 0.3 && b.decel === 0.3)).toBe(true);
    const tela = s[0]?.objects.find((o) => o.identity === 'tela:tela_a') as SceneObject;
    const perto = s[2]?.overrides?.[tela.id] as { x: number; y: number; w: number; h: number };
    expect(perto.w).toBeGreaterThan(960);
    expect(covers({ x: perto.x, y: perto.y, w: perto.w, h: perto.h })).toBe(true);
    // a escala do efeito leva a caixa do palco à caixa final
    const scale = (fx[0]?.behaviors[0] as { to: [number, number] }).to[0];
    expect(scale).toBeCloseTo(perto.w / 960, 5);
    // o "volta" devolve a caixa original (sem sobrescrita de caixa no último slide)
    const longe = s[4]?.overrides?.[tela.id];
    expect(longe?.w ?? 960).toBe(960);
  });

  it('região degenerada (l% ou a% < 1%) ou passando de 100% = erro com a posição, sem efeito gerado', () => {
    for (const [ate, re] of [
      ['10%,10%,0%,0%', /pelo menos 1%/],
      ['10%,10%,0.5%,20%', /pelo menos 1%/],
      ['80%,80%,40%,40%', /passa de 100%/],
      ['-5%,0%,50%,50%', /negativos/],
    ] as const) {
      const r = vit(['@cena a', '@tela tela_a', '> antes', `@camera tela_a ate=${ate}`, '> perto'].join('\n'));
      const msgs = errorsOf(r).map(formatDiagnostic);
      expect(msgs).toHaveLength(1);
      expect(msgs[0]).toMatch(/a\.vnr:4:\d+: /);
      expect(msgs[0]).toContain(`ate=${ate}: `);
      expect(msgs[0]).toMatch(re);
    }
  });

  it('o fundo de @fundo não é item: erro com a sugestão', () => {
    const r = vit(['@cena a', '@fundo fundo_a', '@camera fundo_a ate=0%,0%,50%,50%', '> um'].join('\n'));
    expect(errorsOf(r).map((d) => d.message)).toEqual([expect.stringMatching(/use @tela/)]);
  });
});

describe('@alvo — pontos clicáveis', () => {
  const ROTEIRO = [
    '@cena a',
    '@fundo fundo_a',
    ANA,
    '#menu',
    '@alvo fundo_a:canoa -> #canoa rotulo="Canoa"',
    '@alvo 70%,40%,3%,3% -> #moinho',
    '@alvo sair -> #fim rotulo="Ir embora"',
    '@alvo contador',
    '> Onde procurar?',
    '#canoa',
    '> A canoa balança.',
    '-> #menu',
    '#moinho',
    '> O moinho gira devagar.',
    '-> #menu',
    '#fim',
    '> Fim.',
  ].join('\n');

  it('hotspots com aro, ≥ 66 pt (44 px no celular 800×360), no menu do slide da pergunta; toque não avança', () => {
    const r = ok(vit(ROTEIRO));
    const s = slidesOf(r);
    const menu = s.find((x) => x.choices) as Slide;
    expect(menu).toBeDefined();
    expect(menu.line?.runs.map((x) => x.text).join('')).toBe('Onde procurar?');
    expect(menu.advance).toEqual({ onClick: false });
    expect(menu.choices?.items.length).toBe(3);
    const objs = new Map(allObjects(r).map((o) => [o.id, o]));
    const items = menu.choices?.items.map((id) => objs.get(id) as SceneObject) ?? [];
    // celular deitado 800×360: o palco 16:9 cabe na ALTURA (360 px para 540 pt)
    const pxPerPt = 360 / 540;
    for (const o of items) {
      expect(o.w * pxPerPt).toBeGreaterThanOrEqual(44 - 1e-9);
      expect(o.h * pxPerPt).toBeGreaterThanOrEqual(44 - 1e-9);
      expect(o.ui).toBe(true);
      expect(o.on?.click?.some((a) => a.do === 'goto')).toBe(true);
    }
    const [canoa, moinho, sair] = items as [SceneObject, SceneObject, SceneObject];
    expect(canoa.kind).toBe('shape');
    expect((canoa as { hit?: string }).hit).toBe('bounds'); // toque em toda a área (o aro é só contorno)
    expect((canoa as { fill?: unknown }).fill).toEqual({ type: 'none' });
    expect(canoa.name).toBe('Canoa');
    // a região "canoa" do fundo (px 100,200,60,80 na imagem de 1920) → pt do palco, crescida em volta do centro
    expect({ x: canoa.x, y: canoa.y, w: canoa.w, h: canoa.h }).toEqual({ x: 32, y: 87, w: 66, h: 66 });
    expect(moinho.w).toBe(VITRINE_CONFIG.minTargetPt);
    expect(sair.kind).toBe('shape');
    expect(JSON.stringify(sair)).toContain('Ir embora'); // a saída é um botão VISÍVEL
  });

  it('teclado: as choices listam os pontos na ordem do roteiro e a saída por último', () => {
    const r = ok(vit(ROTEIRO));
    const menu = slidesOf(r).find((x) => x.choices) as Slide;
    const objs = new Map(allObjects(r).map((o) => [o.id, o]));
    expect(menu.choices?.items.map((id) => objs.get(id)?.name)).toEqual(['Canoa', 'Ponto 2', 'Ir embora']);
    expect(menu.choices?.wrap).toBe(true);
  });

  it('volta à cena: de cada ponto o caminho chega de novo ao slide do menu; fora dele os pontos ficam escondidos', () => {
    const r = ok(vit(ROTEIRO));
    const ids = byId(r);
    const s = slidesOf(r);
    const menu = s.find((x) => x.choices) as Slide;
    const objs = new Map(allObjects(r).map((o) => [o.id, o]));
    const nextOf = (sl: Slide): string | undefined => {
      const acts: readonly Action[] = sl.advance.tapActions ?? [];
      const g = [...acts].reverse().find((a) => a.do === 'goto') as { slide: string } | undefined;
      if (g) return g.slide;
      if (acts.some((a) => a.do === 'next')) return s[s.indexOf(sl) + 1]?.id;
      return undefined;
    };
    const [canoa, moinho] = (menu.choices?.items ?? []).map((id) => objs.get(id) as SceneObject);
    for (const ponto of [canoa, moinho]) {
      const target = (ponto?.on?.click?.find((a) => a.do === 'goto') as { slide: string }).slide;
      let cur: string | undefined = target;
      let steps = 0;
      while (cur && cur !== menu.id && steps++ < 10) cur = nextOf(ids.get(cur) as Slide);
      expect(cur).toBe(menu.id);
    }
    // nos outros slides, todo objeto de ponto está escondido (sobrescrita ou próprio)
    const pointIds = new Set(menu.choices?.items ?? []);
    for (const sl of s) for (const id of pointIds) expect(visibleIn(r, sl, id)).toBe(sl === menu);
  });

  it('o contador "N de M" conta os pontos vistos (avaliado pelo formato, como o runtime)', () => {
    const r = ok(vit(ROTEIRO));
    const counter = allObjects(r).find((o) => o.kind === 'control') as SceneObject & {
      control: { type: string; text: string };
    };
    expect(counter.control.type).toBe('label');
    const menu = slidesOf(r).find((x) => x.choices) as Slide;
    const objs = new Map(allObjects(r).map((o) => [o.id, o]));
    const targets = (menu.choices?.items ?? [])
      .slice(0, 2)
      .map((id) => (objs.get(id)?.on?.click?.find((a) => a.do === 'goto') as { slide: string }).slide);
    const render = (seen: string[]): string =>
      interpolate(counter.control.text, {
        get: () => undefined,
        functions: { visited: (id: ExprValue) => seen.includes(id as string) },
      });
    expect(render([])).toBe('0 de 2');
    expect(render([targets[0] as string])).toBe('1 de 2');
    expect(render([targets[1] as string])).toBe('1 de 2');
    expect(render(targets as string[])).toBe('2 de 2');
  });

  it('região em % fora do palco, negativa ou menor que 1% = erro com a posição', () => {
    for (const [reg, re] of [
      ['90%,90%,30%,30%', /passa de 100%/],
      ['-5%,10%,10%,10%', /negativos/],
      ['10%,10%,0%,10%', /pelo menos 1%/],
    ] as const) {
      const r = vit(['@cena a', '@fundo fundo_a', `@alvo ${reg} -> #b`, '> q', '#b', '> b'].join('\n'));
      const msgs = errorsOf(r).map(formatDiagnostic);
      expect(msgs).toHaveLength(1);
      expect(msgs[0]).toMatch(/a\.vnr:3:\d+: /);
      expect(msgs[0]).toMatch(re);
    }
  });

  it('dois alvos do mesmo menu sobrepostos = aviso vitrine.alvo; separados = nenhum aviso', () => {
    const run = (reg: string): CompileResult =>
      vit(['@cena a', '@fundo fundo_a', `@alvo ${reg} -> #b`, '@alvo sair -> #b', '> q', '#b', '> b'].join('\n'));
    const junto = ok(run('0%,0%,1%,1%'));
    expect(junto.diagnostics.filter((d) => d.code === 'vitrine.alvo').map((d) => d.message)).toEqual([
      expect.stringMatching(/se sobrepõem/),
    ]);
    const longe = ok(run('60%,40%,10%,10%'));
    expect(longe.diagnostics.filter((d) => d.code === 'vitrine.alvo')).toEqual([]);
  });

  it('aro=nao vira hotspot puro; região de imagem fora do palco = erro', () => {
    const r = ok(
      vit(['@cena a', '@fundo fundo_a', '@alvo 10%,10%,20%,20% -> #b aro=nao', '> q', '#b', '> b'].join('\n')),
    );
    const menu = slidesOf(r).find((x) => x.choices) as Slide;
    const objs = new Map(allObjects(r).map((o) => [o.id, o]));
    expect(objs.get(menu.choices?.items[0] as string)?.kind).toBe('hotspot');
    const bad = vit(['@cena a', '@fundo fundo_b', '@alvo fundo_a:canoa -> #b', '> q', '#b', '> b'].join('\n'));
    expect(errorsOf(bad).map((d) => d.message)).toEqual([expect.stringMatching(/não está no palco/)]);
  });
});

describe('@multidao / @enxame — determinísticos', () => {
  const crowd = (seed: number): string =>
    [
      '@cena a',
      '@fundo fundo_a',
      `@multidao catavento_a,catavento_b area=0%,50%,100%,30% n=12 semente=${seed} como=gaivotas`,
      `@enxame vagalume_a area=0%,0%,100%,40% n=30 semente=${seed} como=vagalumes`,
      ANA,
      '> um',
      '@anima gaivotas desloca=0%,-2% 400 repetir=2 vaivem=sim',
      '> dois',
      '@multidao gaivotas fim',
      '> tres',
    ].join('\n');

  it('mesma semente = mesmos bytes; outra semente = outra disposição', () => {
    const a = JSON.stringify(ok(vit(crowd(42))).sections);
    const b = JSON.stringify(ok(vit(crowd(42))).sections);
    const c = JSON.stringify(ok(vit(crowd(7))).sections);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    const boxes = (r: CompileResult): string[] =>
      allObjects(r)
        .filter((o) => o.identity?.startsWith('vitrine-multidao'))
        .map((o) => `${o.x},${o.y},${o.w},${o.h}`);
    expect(boxes(vit(crowd(42)))).not.toEqual(boxes(vit(crowd(7))));
  });

  it('perspectiva (mais embaixo = maior), camadas certas, um nome para animar e tirar', () => {
    const r = ok(vit(crowd(42)));
    const s = slidesOf(r);
    const gaivotas = allObjects(r).filter((o) => o.identity?.startsWith('vitrine-multidao'));
    expect(gaivotas.length).toBe(12);
    const sorted = [...gaivotas].sort((p, q) => p.y + p.h - (q.y + q.h));
    for (let k = 1; k < sorted.length; k++)
      expect((sorted[k] as SceneObject).h).toBeGreaterThanOrEqual((sorted[k - 1] as SceneObject).h - 1e-6);
    expect(allObjects(r).filter((o) => o.identity?.startsWith('vitrine-enxame')).length).toBe(30);
    // a multidão fica abaixo de ANA no slide-base (ordem dos objetos = ordem de desenho)
    const base = s[0] as Slide;
    const idx = (pred: (o: SceneObject) => boolean): number => base.objects.findIndex(pred);
    expect(idx((o) => !!o.identity?.startsWith('vitrine-multidao'))).toBeLessThan(
      idx((o) => o.identity === 'pers:ANA'),
    );
    // @anima no grupo: um efeito por figurante, marcado motion
    expect(effectsOf(s[1]).filter((e) => e.intensity === 'motion').length).toBe(12);
    // @multidao gaivotas fim: escondidos no 3º slide
    const gid = new Set(gaivotas.map((o) => o.id));
    expect([...gid].filter((id) => visibleIn(r, s[2] as Slide, id)).length).toBe(0);
    expect([...gid].filter((id) => visibleIn(r, s[1] as Slide, id)).length).toBe(12);
  });
});

describe('@lampejo — lembrança', () => {
  const MARCA = { marcarVistos: { tela: 'galeria.{alias}' } };
  it('não muda flag de galeria, não para o Auto (passo automático), sépia + vinheta, intensity flash', () => {
    const r = ok(
      vit(['@cena a', '@fundo fundo_a', ANA, '> um', '@lampejo tela_a 1500', '> dois'].join('\n'), {
        config: MARCA,
      }),
    );
    const s = slidesOf(r);
    expect(s.length).toBe(3);
    const passo = s[1] as Slide;
    expect(passo.advance).toEqual({ onClick: false, afterMs: 0 }); // segue sozinho: o Auto não para
    expect((passo as { autoStop?: boolean }).autoStop).toBeUndefined();
    expect(JSON.stringify(r.sections)).not.toContain('galeria.');
    const fx = effectsOf(passo);
    expect(fx.length).toBe(2);
    expect(fx.every((e) => e.intensity === 'flash' && e.class === 'exit')).toBe(true);
    const img = allObjects(r).find((o) => o.identity?.startsWith('vitrine-lampejo:')) as SceneObject & {
      image: { colorOps?: unknown[] };
    };
    expect(img.image.colorOps).toEqual([{ op: 'duotone', dark: '#2B1D10', light: '#F3E6C8' }]);
    const veil = allObjects(r).find((o) => o.identity?.startsWith('vitrine-lampejo-vinheta')) as {
      fill?: { type: string };
    };
    expect(veil.fill?.type).toBe('gradient');
    // depois do passo, o lampejo some (escondido no slide seguinte)
    const ids = new Set(
      allObjects(r)
        .filter((o) => o.identity?.startsWith('vitrine-lampejo'))
        .map((o) => o.id),
    );
    for (const id of ids) expect(visibleIn(r, s[2] as Slide, id)).toBe(false);
    // controle: @tela marca a galeria (o lampejo é que não marca)
    const tela = ok(vit(['@cena a', '@tela tela_a', '> um'].join('\n'), { config: MARCA }));
    expect(JSON.stringify(tela.sections)).toContain('galeria.tela_a');
  });
});

describe('@luz / @foco — abaixo dos personagens', () => {
  it('o véu fica sobre o fundo e abaixo dos personagens (ordem dos objetos); a troca é um passo com esmaecer', () => {
    const r = ok(
      vit(
        [
          '@cena a',
          '@fundo fundo_a',
          ANA,
          '@luz noite 1200',
          '> noite',
          '@luz entardecer',
          '> tarde',
          '@foco ANA forca=0.7',
          '> foco',
          '@luz fim',
          '@foco fim',
          '> fim',
        ].join('\n'),
      ),
    );
    const s = slidesOf(r);
    const base = s[0] as Slide;
    const ana = base.objects.findIndex((o) => o.identity === 'pers:ANA');
    const veils = base.objects.filter(
      (o) => o.identity?.startsWith('vitrine-luz') || o.identity?.startsWith('vitrine-foco'),
    );
    expect(veils.length).toBe(3);
    for (const v of veils) {
      expect(base.objects.indexOf(v)).toBeLessThan(ana);
      expect((v as { hit?: string }).hit).toBe('none'); // não pega o toque
      expect((v as { text?: unknown }).text).toBeUndefined();
    }
    expect((veils[0] as { fill: unknown }).fill).toEqual({ type: 'solid', color: '#0B164073' });
    expect((veils[2] as { fill: { type: string; kind: string } }).fill.kind).toBe('radial');
    expect(effectsOf(s[0]).some((e) => e.class === 'entr')).toBe(true); // a 1ª luz esmaece ao entrar
    // a troca de luz: passo automático com a velha saindo e a nova entrando
    const troca = s[1] as Slide;
    expect(troca.advance).toEqual({ onClick: false, afterMs: 0 });
    expect(
      effectsOf(troca)
        .map((e) => e.class)
        .sort(),
    ).toEqual(['entr', 'exit']);
  });
});

describe('@quadro / @medidor — controles', () => {
  it('o quadro é um control label com template que acompanha a variável (interpolado pelo formato)', () => {
    const r = ok(
      vit(
        [
          '@cena a',
          '@var pinhas = 0',
          '@fundo fundo_a',
          '@quadro pinhas "Pinhas: {pinhas} de 5"',
          '@medidor pinhas max=5 segmentos=5 rotulo="{pinhas}/5"',
          '> um',
          '@var pinhas += 1',
          '> dois',
          '@quadro pinhas fim',
          '> tres',
        ].join('\n'),
      ),
    );
    const ctl = allObjects(r).filter((o) => o.kind === 'control') as (SceneObject & {
      control: { type: string; text?: string; value?: string; max?: string; segments?: number; label?: string };
    })[];
    const label = ctl.find((c) => c.control.type === 'label');
    const meter = ctl.find((c) => c.control.type === 'meter');
    expect(label?.control.text).toBe('Pinhas: {pinhas} de 5');
    expect(meter?.control).toMatchObject({ value: 'pinhas', max: '5', segments: 5, label: '{pinhas}/5' });
    const at = (v: number): string =>
      interpolate(label?.control.text as string, { get: (n) => (n === 'pinhas' ? v : undefined) });
    expect(at(0)).toBe('Pinhas: 0 de 5');
    expect(at(3)).toBe('Pinhas: 3 de 5');
    // @quadro … fim: escondido no 3º slide
    const s = slidesOf(r);
    expect(visibleIn(r, s[1] as Slide, label?.id as string)).toBe(true);
    expect(visibleIn(r, s[2] as Slide, label?.id as string)).toBe(false);
  });

  it('variável com ponto vira o nome do formato; join() do S0 passa; visto() no quadro = erro claro', () => {
    const r = ok(
      vit(
        [
          '@cena a',
          '@var sacola.itens = []',
          '@fundo fundo_a',
          '@quadro m "Itens: {join(sacola.itens, \', \')}"',
          '> um',
        ].join('\n'),
      ),
    );
    const label = allObjects(r).find((o) => o.kind === 'control') as SceneObject & { control: { text: string } };
    expect(label.control.text).toBe("Itens: {join(sacola__itens, ', ')}");
    const bad = vit(['@cena a', '@fundo fundo_a', '@quadro v "{visto(#x)}"', '> um', '#x', '> x'].join('\n'));
    expect(errorsOf(bad).length).toBeGreaterThan(0);
  });
});

describe('@troca / @texto — a mesma instância', () => {
  it('troca a imagem e o texto sem recriar o objeto (sobrescrita), com a transição pedida', () => {
    const r = ok(
      vit(
        [
          '@cena a',
          '@fundo fundo_a',
          '@objeto imagem tabuleta_a em=40%,20% como=quadro',
          '@objeto texto "Entre" em=10%,10%,30%,10% como=mural',
          '> um',
          '@troca quadro tabuleta_b dissolver 500',
          '@texto mural "Aguarde"',
          '> dois',
        ].join('\n'),
      ),
    );
    const [um, dois] = slidesOf(r);
    const q = um?.objects.find((o) => o.identity === 'img:quadro') as SceneObject;
    const p = um?.objects.find((o) => o.identity === 'texto:mural') as SceneObject;
    expect(dois?.overrides?.[q.id]?.image?.asset).toBeDefined();
    expect(JSON.stringify(dois?.overrides?.[p.id]?.text)).toContain('Aguarde');
    expect(dois?.transition).toEqual({ type: 'dissolve', ms: 500, msSource: 'explicit' });
    expect(dois?.objects.length).toBe(0); // nada recriado
  });
});

describe('@cartao / @carimbo / @recorte / @impacto', () => {
  it('compilam para texto, véu, recorte e a demora da caixa', () => {
    const r = ok(
      vit(
        [
          '@cena a',
          '@fundo fundo_a',
          '@cartao "Capitulo 1" sub="Domingo de manha" 2000',
          '@carimbo "OK" como=ok',
          '@recorte fundo_a regiao=moinho como=recorte1 em=60%,10%,30%,20%',
          '@impacto 500',
          '> um',
        ].join('\n'),
      ),
    );
    const objs = allObjects(r);
    const titulo = objs.find((o) => o.identity?.startsWith('vitrine-cartao-titulo')) as SceneObject & {
      text: { paragraphs: { runs: { font: string }[] }[] };
    };
    expect(titulo.text.paragraphs[0]?.runs[0]?.font).toBe('EB Garamond');
    const stamp = objs.find((o) => o.identity === 'vitrine-carimbo:a:ok') as SceneObject;
    expect(stamp.rot).toBe(-12);
    const det = objs.find((o) => o.identity === 'img:recorte1') as SceneObject & { image: { crop?: unknown } };
    expect(det.image.crop).toEqual({ l: 0.625, t: 0.277778, r: 0.21875, b: 0.537037 });
    const um = slidesOf(r).find((s) => s.line) as Slide;
    expect(effectsOf(um).some((e) => e.delay === 500)).toBe(true);
  });
});

describe('regras gerais', () => {
  const TODAS = [
    '@cena a',
    '@fundo fundo_a',
    ANA,
    '@luz noite',
    '@multidao catavento_a,catavento_b n=5 semente=3',
    '> um',
    '@move ANA centro',
    '@anima ANA rotacao=10 300 vaivem=sim',
    '> dois',
    '@tela tela_a',
    '@camera tela_a ate=10%,10%,40%,40%',
    '> tres',
    '@lampejo fundo_a',
    '@carimbo "OK"',
    '> quatro',
  ].join('\n');

  it('todo efeito de tremor/flash/movimento gerado pela vitrine tem intensity; nenhum flipH sem pedido', () => {
    const r = ok(vit(TODAS));
    const moving = new Set(['animMotion', 'animRot', 'animScale']);
    for (const s of slidesOf(r))
      for (const e of effectsOf(s)) {
        if (e.behaviors.some((b) => moving.has(b.type))) expect(e.intensity).toBe('motion');
      }
    expect(effectsOf(slidesOf(r).find((s) => effectsOf(s).some((e) => e.intensity === 'flash'))).length).toBe(2);
    expect(JSON.stringify(r.sections)).not.toContain('flipH');
  });

  it('recompilar = mesmos bytes; roteiro SEM vitrine sai igual ao do núcleo (nenhum campo inventado)', () => {
    expect(JSON.stringify(vit(TODAS).sections)).toBe(JSON.stringify(vit(TODAS).sections));
    const input = conformidadeInput();
    // o padrão da engine já liga a vitrine: o núcleo puro é um registro novo (createRegistry), sem plugin
    const core = compileScreenplay({ ...input, registry: createRegistry() });
    const pure = compileScreenplay({
      ...miniInput({ 'a.vnr': ['@cena a', '@move ZE direita', '> a'].join('\n') }),
      registry: createRegistry(),
    });
    expect(errorsOf(pure).map((d) => d.message)).toEqual([expect.stringMatching(/desconhecida/)]);
    const withVitrine = compileVitrine(input);
    expect(JSON.stringify(withVitrine.project)).toBe(JSON.stringify(core.project));
    expect(JSON.stringify(withVitrine.sections)).toBe(JSON.stringify(core.sections));
  });

  it('o SHA sintético do catálogo é o do apoio (nada de arquivo)', () => {
    expect(fakeSha('fundo_a')).toMatch(/^[0-9a-f]{64}$/);
  });
});
