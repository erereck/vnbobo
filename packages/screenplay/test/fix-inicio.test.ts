/**
 * F8.03a-fix, rodada 3 — (a) o começo CONDICIONAL de capítulo: uma cena que começa o capítulo com `@se` (ou `->`)
 * antes da 1ª caixa ganha um slide de ENTRADA invisível que decide (na v0.2 o começo era sempre o 1º slide, com o aviso
 * `roteiro.inicioCondicional`); (b) PE04: o início do jogo (`Project.start`) = o `inicio` do `roteiro.json` ou o começo
 * do 1º capítulo `story` — nunca um `launcher` da frente. Roteiros SINTÉTICOS (ANA, mirante e gruta inventados).
 */
import {
  checkProjectIntegrity,
  serializeDocument,
  type Action,
  type Project,
  type Slide,
  type VariableDef,
} from '@vnbobo/format';
import { verifyProject } from '@vnbobo/verify';
import { describe, expect, it } from 'vitest';
import { compileScreenplay, type CompileResult, type ScreenplayConfig } from '../src/index.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const ALIASES = ['fundo_a'];
const VARS = (luneta: boolean): VariableDef[] => [
  { name: 'luneta', type: 'boolean', initial: luneta, scope: 'series' },
];

const ABERTURA = `@cena abertura
@fundo fundo_a
@var rondas += 1
@se luneta
> ANA lembra do mirante.
@senao
> ANA chega ao mirante.
@fim
> Fim da abertura.
`;
const GRUTA = `@cena gruta
@fundo fundo_a
@se luneta
> ANA acha a gruta.
@fim
> A gruta fica para trás.
`;

const slidesOf = (r: CompileResult): Slide[] => r.sections.flatMap((s) => s.slides);
const textOf = (s: Slide | undefined): string => s?.line?.runs.map((x) => x.text).join('') ?? '';
const byText = (r: CompileResult, text: string): Slide => slidesOf(r).find((s) => textOf(s) === text) as Slide;
const byId = (r: CompileResult, id: string): Slide => slidesOf(r).find((s) => s.id === id) as Slide;
const isEntry = (s: Slide): boolean => /\(entrada\)$/.test(s.name ?? '');
const valid = (r: CompileResult): void => {
  expect(errorsOf(r)).toEqual([]);
  expect(formatProblems(r.project, r.sections)).toEqual([]);
};
const codes = (r: CompileResult): string[] => r.diagnostics.map((d) => d.code);

/** Os destinos `goto` de uma lista de ações, com o caminho (`then`/`else`). */
function gotos(acts: readonly Action[] | undefined, path = ''): string[] {
  const out: string[] = [];
  for (const a of acts ?? []) {
    if (a.do === 'goto') out.push(`${path}${a.slide}`);
    else if (a.do === 'if') out.push(...gotos(a.then, `${path}then:`), ...gotos(a.else, `${path}else:`));
  }
  return out;
}

const config = (extra: Partial<ScreenplayConfig> = {}, luneta = false): ScreenplayConfig => ({
  variaveis: VARS(luneta),
  capitulos: [
    { id: 'cap1', cenas: ['abertura.vnr'] },
    { id: 'cap2', cenas: ['gruta.vnr'] },
  ],
  ...extra,
});

const compile = (cfg: ScreenplayConfig, scenes: Record<string, string> = {}): CompileResult =>
  compileScreenplay(
    miniInput({ 'abertura.vnr': ABERTURA, 'gruta.vnr': GRUTA, ...scenes }, { aliases: ALIASES, config: cfg }),
  );

describe('F8.03a-fix rodada 3 — começo condicional de capítulo', () => {
  it('a cena que começa o capítulo com @se ganha a ENTRADA que decide: start do capítulo, sem objetos nem toque', () => {
    const r = compile(config());
    valid(r);
    expect(codes(r)).not.toContain('roteiro.inicioCondicional');
    const cap1 = r.project.chapters.find((c) => c.id === 'cap1');
    const entry = byId(r, cap1?.start as string);
    expect(isEntry(entry)).toBe(true);
    expect(entry.name).toBe('abertura (entrada)');
    expect(entry.objects).toEqual([]);
    expect(entry.advance).toEqual({ onClick: false });
    expect(entry.line).toBeUndefined();
    // as ações de ANTES do `@se` (o `@var`) vão na entrada, depois o `if` que decide
    const acts = entry.onEnter ?? [];
    expect(acts.at(-1)?.do).toBe('if');
    expect(acts.length).toBe(2);
    const yes = byText(r, 'ANA lembra do mirante.');
    const no = byText(r, 'ANA chega ao mirante.');
    expect(gotos(acts)).toEqual([`then:${yes.id}`, `else:${no.id}`]);
    // é o 1º slide da seção; a caixa do ramo verdadeiro NÃO tem mais o `@var` (ele vale uma vez, na entrada)
    expect(r.sections[0]?.slides[0]?.id).toBe(entry.id);
    expect(yes.onEnter ?? []).toEqual([]);
    // o capítulo 2 também (gruta começa com @se sem @senao): o falso vai direto à caixa depois do @fim
    const cap2 = r.project.chapters.find((c) => c.id === 'cap2');
    const e2 = byId(r, cap2?.start as string);
    expect(isEntry(e2)).toBe(true);
    expect(gotos(e2.onEnter)).toEqual([
      `then:${byText(r, 'ANA acha a gruta.').id}`,
      `else:${byText(r, 'A gruta fica para trás.').id}`,
    ]);
  });

  it('o Verificar não acusa nada na entrada (nenhum achado com o ID dela) e o relatório da cena a inclui', () => {
    const r = compile(config());
    const entries = slidesOf(r).filter(isEntry);
    expect(entries).toHaveLength(2);
    const findings = verifyProject(r.project, r.sections).issues;
    expect(findings.filter((i) => i.severity === 'error').map((i) => i.code)).toEqual([]);
    // a lógica do roteiro sintético (a `luneta` que nada escreve, a `rondas` que nada lê) é dele, não da entrada: o que
    // conta é nenhum achado de fluxo/slide/objeto com o ID da entrada
    const onEntry = findings.filter(
      (f) => !f.code.startsWith('logic.') && entries.some((e) => JSON.stringify(f).includes(e.id)),
    );
    expect(onEntry).toEqual([]);
    expect(findings.filter((f) => f.code.startsWith('flow.')).map((f) => f.code)).toEqual([]);
    expect(r.scenes.find((s) => s.id === 'abertura')?.slides[0]).toBe(entries[0]?.id);
    // a entrada não é quadro das regras (não é caixa nem passo de palco)
    expect(r.frames.some((f) => entries.some((e) => e.id === f.slide))).toBe(false);
  });

  it('quem SALTA para a cena resolve o fluxo direto (não passa pela entrada); cena do meio do capítulo: sem entrada', () => {
    const r = compile(
      { ...config(), capitulos: [{ id: 'cap1', cenas: ['passarela.vnr', 'gruta.vnr'] }] },
      { 'passarela.vnr': '@cena passarela\n@fundo fundo_a\n> ANA cruza a passarela.\n-> gruta\n' },
    );
    valid(r);
    expect(slidesOf(r).filter(isEntry)).toEqual([]);
    const passarela = byText(r, 'ANA cruza a passarela.');
    const acts = passarela.advance?.tapActions ?? [];
    expect(acts[0]?.do).toBe('if');
    expect(r.project.chapters[0]?.start).toBe(passarela.id);
  });

  it('roteiro sem @se no começo: mesmos bytes que sem a rodada 3 (nenhuma entrada) e recompilar = mesmos bytes', () => {
    const plain = { 'abertura.vnr': '@cena abertura\n@fundo fundo_a\n> ANA olha o mirante.\n' };
    const cfg: ScreenplayConfig = { capitulos: [{ id: 'cap1', cenas: ['abertura.vnr'] }] };
    const a = compileScreenplay(miniInput(plain, { aliases: ALIASES, config: cfg }));
    expect(slidesOf(a).filter(isEntry)).toEqual([]);
    expect(a.project.start).toBe(slidesOf(a)[0]?.id);
    const r1 = compile(config());
    const r2 = compile(config());
    expect(serializeDocument(r2.project)).toBe(serializeDocument(r1.project));
    expect(r2.sections.map((s) => serializeDocument(s))).toEqual(r1.sections.map((s) => serializeDocument(s)));
  });

  it('ID da entrada TRAVADO (passos "@entrada"); some quando uma caixa vem antes do @se → redirect para a cena', () => {
    const a = compile(config());
    const entryId = a.project.chapters[0]?.start as string;
    expect(a.locks['abertura']?.passos['@entrada']).toBe(entryId);
    // mudar o texto de uma caixa não muda a entrada
    const b = compileScreenplay(
      miniInput(
        { 'abertura.vnr': ABERTURA.replace('chega ao mirante', 'sobe ao mirante'), 'gruta.vnr': GRUTA },
        { aliases: ALIASES, config: config(), extra: { locks: a.locks } },
      ),
    );
    expect(b.project.chapters[0]?.start).toBe(entryId);
    // uma caixa antes do @se: sem entrada; o ID antigo vira redirect (um save nele não se perde)
    const c = compileScreenplay(
      miniInput(
        { 'abertura.vnr': ABERTURA.replace('@se luneta', '> ANA respira.\n@se luneta'), 'gruta.vnr': GRUTA },
        { aliases: ALIASES, config: config(), extra: { locks: a.locks } },
      ),
    );
    valid(c);
    expect(slidesOf(c).some((s) => s.id === entryId)).toBe(false);
    expect(c.project.redirects?.slides?.[entryId]).toBe(c.project.chapters[0]?.start);
  });

  it('entrada → caixa → entrada (locks encadeados): a entrada volta viva, sem redirect de slide vivo nem aviso', () => {
    const lockedCompile = (abertura: string, locks: CompileResult['locks']): CompileResult =>
      compileScreenplay(
        miniInput(
          { 'abertura.vnr': abertura, 'gruta.vnr': GRUTA },
          { aliases: ALIASES, config: config(), extra: { locks } },
        ),
      );
    const a = compile(config());
    const entryId = a.project.chapters[0]?.start as string;
    const b = lockedCompile(ABERTURA.replace('@se luneta', '> ANA respira.\n@se luneta'), a.locks);
    const breath = byText(b, 'ANA respira.').id;
    const c = lockedCompile(ABERTURA, b.locks);
    valid(c);
    expect(c.project.chapters[0]?.start).toBe(entryId);
    const live = new Set(slidesOf(c).map((s) => s.id));
    const slides = c.project.redirects?.slides ?? {};
    expect(Object.keys(slides).filter((id) => live.has(id))).toEqual([]);
    expect(c.locks['abertura']?.redirects[entryId]).toBeUndefined();
    // a caixa que sumiu do começo volta para a ENTRADA (que decide), não para o ramo "sim"
    expect(slides[breath]).toBe(entryId);
    expect(checkProjectIntegrity(c.project, c.sections)).toEqual([]);
  });
});

describe('F8.03a-fix rodada 3 — PE04: o início do jogo', () => {
  const startChapter = (p: Project): string | undefined =>
    p.chapters.find((c) => c.start === p.start || c.sections.some((s) => s.slides.includes(p.start)))?.id;

  it('um launcher na frente da lista não é o início: o 1º capítulo story é', () => {
    const r = compile({
      variaveis: VARS(false),
      capitulos: [
        { id: 'extra', tipo: 'launcher', cenas: ['gruta.vnr'] },
        { id: 'cap1', cenas: ['abertura.vnr'] },
      ],
    });
    valid(r);
    expect(r.project.start).toBe(r.project.chapters.find((c) => c.id === 'cap1')?.start);
    expect(codes(r)).not.toContain('roteiro.inicio');
  });

  it('sem launcher na frente: igual a antes (o começo do 1º capítulo)', () => {
    const r = compile(config());
    expect(r.project.start).toBe(r.project.chapters[0]?.start);
  });

  it('inicio = capítulo → o começo dele (com a entrada condicional); inicio = cena → o começo dela', () => {
    const r = compile(config({ inicio: 'cap2' }));
    valid(r);
    expect(startChapter(r.project)).toBe('cap2');
    expect(r.project.start).toBe(r.project.chapters[1]?.start);
    // cena do MEIO de um capítulo, começando com @se: ganha a entrada por ser o início do jogo
    const s = compile(
      { ...config(), capitulos: [{ id: 'cap1', cenas: ['abertura.vnr', 'gruta.vnr'] }], inicio: 'gruta' },
      {},
    );
    valid(s);
    const entry = byId(s, s.project.start);
    expect(entry.name).toBe('gruta (entrada)');
    expect(gotos(entry.onEnter)).toEqual([
      `then:${byText(s, 'ANA acha a gruta.').id}`,
      `else:${byText(s, 'A gruta fica para trás.').id}`,
    ]);
    // e quem chega à gruta pelo fluxo do capítulo não passa pela entrada
    const last = byText(s, 'Fim da abertura.');
    expect(gotos(last.advance?.tapActions).some((g) => g.endsWith(entry.id))).toBe(false);
  });

  it('nunca em silêncio: inicio desconhecido, num launcher, ou nenhum story = aviso roteiro.inicio', () => {
    const unknown = compile(config({ inicio: 'nada' }));
    expect(codes(unknown)).toContain('roteiro.inicio');
    expect(unknown.project.start).toBe(unknown.project.chapters[0]?.start);
    const launcher = compile({
      variaveis: VARS(false),
      inicio: 'extra',
      capitulos: [
        { id: 'cap1', cenas: ['abertura.vnr'] },
        { id: 'extra', tipo: 'launcher', cenas: ['gruta.vnr'] },
      ],
    });
    expect(launcher.diagnostics.find((d) => d.code === 'roteiro.inicio')?.message).toMatch(/launcher/);
    expect(launcher.project.start).toBe(launcher.project.chapters[1]?.start);
    const none = compile({
      variaveis: VARS(false),
      capitulos: [{ id: 'extra', tipo: 'launcher', cenas: ['gruta.vnr', 'abertura.vnr'] }],
    });
    expect(codes(none)).toContain('roteiro.inicio');
    expect(none.project.start).toBe(none.project.chapters[0]?.start);
    const bad = compile(config({ inicio: 7 as unknown as string }));
    expect(bad.diagnostics.find((d) => d.code === 'roteiro.inicio')?.message).toMatch(/inválido/);
  });
});
