/**
 * Contrato de extensão (F8_DESENHO §3.1; ROTEIRO.md §12) — o teste do marco B da F8.03a: uma diretiva falsa e um
 * atributo falso registrados de FORA do núcleo (como a vitrine, F8.03d, fará) compilam; a colisão de nomes dá erro;
 * `breakSlide` gera o slide a mais com a transição pedida; `hideBoxFor`, `addEffect`, `addAction` e os resolvedores.
 */
import { describe, expect, it } from 'vitest';
import {
  compileScreenplay,
  createRegistry,
  ExtensionError,
  formatDiagnostic,
  parseArgs,
  positionalArgs,
  type CompileContext,
  type DirectiveRegistry,
} from '../src/index.ts';
import { engineRegistry, freshEngineRegistry } from '../src/directives/index.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const ALIASES = ['fundo_a', 'ana_neutra', 'ana_sorriso', 'efeito_x'];

/** Uma extensão "de fora": `@desliza COD vaga` (quebra o quadro e anda com Morph) e o atributo `brilho=` no `@fx`. */
function registerFake(reg: DirectiveRegistry, log: string[]): void {
  reg.registerDirective({
    name: 'desliza',
    owner: 'teste',
    parse: (args, at) => positionalArgs(parseArgs(args, at).tokens).map((t) => t.value),
    compile(ctx: CompileContext, node) {
      const [code, slot] = node as string[];
      const id = ctx.stage.characterIdentity(code as string);
      const item = ctx.stage.get(id);
      const s = ctx.resolve.slot(slot as string);
      if (!item || !s) return ctx.error(`@desliza: ${code} ou ${slot} não existe`);
      ctx.breakSlide({ transition: { type: 'morph', ms: 900, msSource: 'explicit' } });
      ctx.stage.update(id, { slot: slot as string, box: { ...item.box, x: s.x - item.box.w / 2 } });
      log.push(`desliza ${code} ${slot} @${ctx.at.line}`);
    },
  });
  reg.registerAttribute({
    on: 'fx',
    key: 'brilho',
    owner: 'teste',
    compile(ctx, value) {
      if (!ctx.target) return ctx.error('brilho= sem alvo');
      ctx.addEffect({
        identity: ctx.target,
        primitives: [{ primitiva: 'fade', de: 1, para: Number(value), ms: 200 }],
        intensity: 'flash',
      });
      ctx.addAction({ do: 'setFlag', name: 'vista.brilho', value: 'true' });
      log.push(`brilho ${value} em ${ctx.target}`);
    },
  });
}

describe('contrato de extensão', () => {
  it('diretiva e atributo registrados de fora compilam; breakSlide gera o slide a mais com a transição', () => {
    const reg = createRegistry();
    const log: string[] = [];
    registerFake(reg, log);
    const r = compileScreenplay({
      ...miniInput(
        {
          'a.vnr': [
            '@cena a',
            '@fundo fundo_a',
            '@entra ANA expr=neutra em=esquerda',
            '> um',
            '@fx efeito_x em=50%,50% como=luz brilho=0.5',
            '@desliza ANA direita',
            '> dois',
          ].join('\n'),
        },
        { aliases: ALIASES },
      ),
      registry: reg,
    });
    expect(errorsOf(r).map(formatDiagnostic)).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    expect(log).toEqual(['brilho 0.5 em fx:luz', 'desliza ANA direita @6']);
    const slides = r.sections.flatMap((s) => s.slides);
    expect(slides.length).toBe(3); // "um", a quebra (o @fx pendente) e "dois"
    const [, quebra, dois] = slides;
    expect(quebra?.line).toBeUndefined();
    expect(quebra?.advance).toEqual({ onClick: false, afterMs: 0 });
    expect(quebra?.timeline?.main[0]?.effects.length).toBe(1); // o efeito do atributo
    expect((quebra?.timeline?.main[0]?.effects[0] as { intensity?: string }).intensity).toBe('flash');
    expect(quebra?.onEnter).toEqual([{ do: 'setFlag', name: 'vista.brilho', value: 'true' }]);
    expect(dois?.transition).toEqual({ type: 'morph', ms: 900, msSource: 'explicit' });
    const ana = (n: number): number | undefined => r.frames[n]?.images.find((i) => i.character === 'ANA')?.box?.x;
    expect(ana(2)).toBeGreaterThan(ana(0) as number); // andou para a direita no slide depois da quebra
  });

  it('sem nada pendente, breakSlide não cria slide vazio (o quadro corrente já é o do slide anterior)', () => {
    const reg = createRegistry();
    registerFake(reg, []);
    const r = compileScreenplay({
      ...miniInput(
        { 'a.vnr': '@cena a\n@fundo fundo_a\n@entra ANA expr=neutra em=esquerda\n> um\n@desliza ANA direita\n> dois' },
        { aliases: ALIASES },
      ),
      registry: reg,
    });
    expect(errorsOf(r)).toEqual([]);
    expect(r.sections.flatMap((s) => s.slides).length).toBe(2);
  });

  it('colisão: nome do núcleo, nome repetido e atributo do núcleo são recusados no registro', () => {
    const reg = createRegistry();
    registerFake(reg, []);
    expect(() => reg.registerDirective({ name: 'entra', parse: () => null, compile: () => undefined })).toThrow(
      ExtensionError,
    );
    expect(() => reg.registerDirective({ name: 'desliza', parse: () => null, compile: () => undefined })).toThrow(
      /já foi registrada por teste/,
    );
    expect(() => reg.registerAttribute({ on: 'fx', key: 'como', compile: () => undefined })).toThrow(/é do núcleo/);
    expect(() => reg.registerAttribute({ on: 'fx', key: 'brilho', compile: () => undefined })).toThrow(
      /já foi registrado por teste/,
    );
    expect(() => reg.registerAttribute({ on: 'cena', key: 'x', compile: () => undefined })).toThrow(
      /não aceita extensão/,
    );
    expect(() => reg.registerDirective({ name: 'Mai', parse: () => null, compile: () => undefined })).toThrow(
      /inválido/,
    );
  });

  it('diretiva e atributo desconhecidos: erro com a lista dos conhecidos (núcleo + registrados)', () => {
    const reg = createRegistry();
    registerFake(reg, []);
    const r = compileScreenplay({
      ...miniInput(
        { 'a.vnr': '@cena a\n@fundo fundo_a efeito=chuva\n@voa ANA\n> um\n@escolha\n  * Sim -> #s icone=x\n#s\n> s' },
        { aliases: ALIASES },
      ),
      registry: reg,
    });
    const msgs = errorsOf(r).map(formatDiagnostic);
    expect(
      msgs.some((m) =>
        /a\.vnr:3:1: erro \[roteiro\.diretiva\] diretiva desconhecida @voa \(conhecidas: .*entra.*desliza/.test(m),
      ),
    ).toBe(true);
    expect(
      msgs.some((m) =>
        /a\.vnr:2:16: erro \[roteiro\.atributo\] atributo desconhecido em @fundo: efeito= \(conhecidos: transicao, cor\)/.test(
          m,
        ),
      ),
    ).toBe(true);
    expect(msgs.some((m) => /atributo desconhecido na opção: icone=/.test(m))).toBe(true);
  });

  it('hideBoxFor e os resolvedores do contexto (região nomeada no palco, âncora, dados do palco)', () => {
    const reg = createRegistry();
    const seen: unknown[] = [];
    reg.registerDirective({
      name: 'sonda',
      parse: () => null,
      compile(ctx) {
        seen.push(
          ctx.resolve.region('fundo_r', 'porta'),
          ctx.resolve.anchor('fundo_r', 'sol'),
          ctx.resolve.stageData('cartoes'),
          ctx.resolve.stageSize,
        );
        ctx.hideBoxFor(600);
      },
    });
    const input = miniInput({ 'a.vnr': '@cena a\n@fundo fundo_r\n@sonda\n> um' }, { aliases: [] });
    const r = compileScreenplay({
      ...input,
      catalog: {
        imagens: {
          fundo_r: {
            arquivo: 'f.png',
            sha256: 'a'.repeat(64),
            largura: 1920,
            altura: 1080,
            regioes: { porta: [960, 540, 192, 108] },
            ancoras: { sol: [100, 50] },
          },
        },
      },
      stage: [{ cartoes: { titulo: { fonte: 'Arimo' } } }],
      registry: reg,
    });
    expect(errorsOf(r)).toEqual([]);
    expect(seen).toEqual([
      { x: 480, y: 270, w: 96, h: 54 },
      { x: 100, y: 50 },
      { titulo: { fonte: 'Arimo' } },
      { w: 960, h: 540 },
    ]);
    const slide = r.sections[0]?.slides[0];
    const fx = slide?.timeline?.main[0]?.effects ?? [];
    expect(fx.length).toBeGreaterThan(0);
    expect(
      fx.every((e) => e.delay === 600 && 'object' in e.target && String(e.target.object).startsWith('layout:')),
    ).toBe(true);
  });

  it('o registro da engine junta o núcleo e as extensões (src/directives/index.ts)', () => {
    expect(engineRegistry()).toBe(engineRegistry());
    const fresh = freshEngineRegistry();
    expect(fresh).not.toBe(engineRegistry());
    expect(fresh.knownDirectives()).toContain('entra');
  });
});
