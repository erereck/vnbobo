/**
 * F8.03a-fix — pedidos 1 e 2 da F8.03d: o gancho de pós-compilação do contrato de extensão (`registerFinalizer`) e a
 * vitrine ligada no registro da engine (`compileScreenplay` sem registro = núcleo + vitrine + o pós-passo dela).
 * Roteiros SINTÉTICOS.
 */
import { describe, expect, it } from 'vitest';
import { compileVitrine } from '../src/directives/vitrine/compile.ts';
import { compileScreenplay, createRegistry, ExtensionError, type CompileResult } from '../src/index.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const ALIASES = ['fundo_a', 'ana_neutra', 'caio_neutro'];
const PLAIN = `@cena parque
@fundo fundo_a
> Um banco vazio.
ANA: Cheguei.
`;
const VITRINE = `@cena a
@fundo fundo_a
@alvo 10%,10%,20%,20% -> #b rotulo="Mirante"
> Onde?
#b
> No mirante.
`;
const bytes = (r: CompileResult): string => JSON.stringify([r.project, r.sections]);

describe('F8.03a-fix — gancho de pós-compilação (registerFinalizer)', () => {
  it('cria a sessão uma vez, as diretivas a leem por data[key] e o finalizador recebe a MESMA sessão', () => {
    const reg = createRegistry();
    let created = 0;
    const seen: unknown[] = [];
    reg.registerDirective({
      name: 'marca',
      parse: () => ({}),
      compile(ctx) {
        const s = ctx.resolve.data('teste') as { n: number };
        s.n += 1;
        seen.push(s);
      },
    });
    reg.registerFinalizer({
      owner: 'teste',
      key: 'teste',
      create: () => (created++, { n: 0 }),
      finalize(result, { session, stage }) {
        seen.push(session);
        expect(Array.isArray(stage)).toBe(true);
        return {
          ...result,
          implicitVariables: [...result.implicitVariables, `marcas:${(session as { n: number }).n}`],
        };
      },
    });
    const text = '@cena parque\n@fundo fundo_a\n@marca\n> Um.\n@marca\n> Dois.\n';
    const r = compileScreenplay(miniInput({ 'parque.vnr': text }, { aliases: ALIASES, extra: { registry: reg } }));
    expect(errorsOf(r)).toEqual([]);
    expect(created).toBe(1);
    expect(seen).toHaveLength(3);
    expect(new Set(seen).size).toBe(1);
    expect(r.implicitVariables).toContain('marcas:2');
  });

  it('a sessão de quem chamou (data[key]) é usada sem criar outra; chave repetida = erro do registro', () => {
    const reg = createRegistry();
    let created = 0;
    const mine = { n: 41 };
    let got: unknown;
    reg.registerFinalizer({
      key: 'teste',
      create: () => (created++, {}),
      finalize: (r, { session }) => ((got = session), r),
    });
    compileScreenplay(
      miniInput({ 'parque.vnr': PLAIN }, { aliases: ALIASES, extra: { registry: reg, data: { teste: mine } } }),
    );
    expect(created).toBe(0);
    expect(got).toBe(mine);
    expect(() =>
      reg.registerFinalizer({ owner: 'outro', key: 'teste', create: () => ({}), finalize: (r) => r }),
    ).toThrow(ExtensionError);
  });

  it('sem finalizador: os mesmos bytes de antes (registro vazio = núcleo puro)', () => {
    const a = compileScreenplay(
      miniInput({ 'parque.vnr': PLAIN }, { aliases: ALIASES, extra: { registry: createRegistry() } }),
    );
    const b = compileScreenplay(
      miniInput({ 'parque.vnr': PLAIN }, { aliases: ALIASES, extra: { registry: createRegistry() } }),
    );
    expect(bytes(a)).toBe(bytes(b));
  });
});

describe('F8.03a-fix — vitrine ligada no registro da engine (pedidos 1 e 2 da F8.03d)', () => {
  it('compileScreenplay sem registro compila @alvo (antes: "diretiva desconhecida") e sai igual ao compileVitrine', () => {
    const input = miniInput({ 'a.vnr': VITRINE }, { aliases: ALIASES });
    const core = compileScreenplay(input);
    expect(errorsOf(core)).toEqual([]);
    expect(formatProblems(core.project, core.sections)).toEqual([]);
    // o pós-passo rodou UMA vez: o compileVitrine (que finaliza de novo a mesma sessão) dá os mesmos bytes
    expect(bytes(compileVitrine(input))).toBe(bytes(core));
    // recompilar = mesmos bytes (a sessão é nova a cada compilação)
    expect(bytes(compileScreenplay(input))).toBe(bytes(core));
    // o ponto clicável saiu como objeto com ação (não como diretiva ignorada)
    expect(JSON.stringify(core.sections)).toContain('Mirante');
  });

  it('roteiro SEM vitrine: o registro da engine dá os mesmos bytes do núcleo puro', () => {
    const input = miniInput({ 'parque.vnr': PLAIN }, { aliases: ALIASES });
    const engine = compileScreenplay(input);
    const core = compileScreenplay({ ...input, registry: createRegistry() });
    expect(bytes(engine)).toBe(bytes(core));
  });
});
