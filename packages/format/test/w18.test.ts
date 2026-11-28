/**
 * W18 (2ª caça a bugs pelo uso real — conserto do grupo pipeline, 23/10/2026). Dados SINTÉTICOS (fixture `vn`).
 *
 * - celular-06: o ▶ da vaga `advance` (o "toque para continuar" da Caixa padrão) aparecia — e ganhava o "aparecer" no
 *   fim da máquina de escrever — também na fala que virou MENU (Escolhas: o toque é das escolhas; ou sem
 *   `tapAnywhere`), onde tocar nele não fazia nada. Agora a vaga some onde o toque não avança (`tapAdvances`); o
 *   minigame fica com o ▶ (o toque volta a avançar quando ele termina sem navegar — W17; o momento é do runtime).
 *   Correção final: a regra passa a ser a EFETIVA do projeto (`ResolveContext.player`: "Tocar na tela avança a
 *   fala" e o quiosque), a mesma do runtime e do verificador.
 */
import { describe, expect, it } from 'vitest';
import {
  createSlideResolver,
  findObject,
  resolveSlide,
  tapAdvances,
  unlinkSlide,
  type Effect,
  type Project,
  type ResolvedSlide,
  type SceneObject,
  type SectionFile,
  type Slide,
  type SlideLookup,
} from '../src/index.ts';
import { loadVn } from './fixture.ts';

/**
 * A vaga `advance` do layout `fala` da fixture (máquina de escrever 25 ms, esmaecer). Na fixture ela é um BOTÃO (`ui` +
 * clique `next`); a "Caixa padrão" do editor desenha o ▶ SEM ação — o caso do achado. `vn()` tira a ação
 * (`button: true` a mantém).
 */
const ARROW = 'layout:fala/6';

function vn(
  edit?: (s1: Slide, slides: Map<string, Slide>) => void,
  opts: { button?: boolean } = {},
): {
  project: Project;
  lookup: SlideLookup;
} {
  const { project, section } = loadVn() as { project: Project; section: SectionFile };
  const arrow = project.layouts?.[0]?.objects?.find((o) => o.id === ARROW);
  if (!arrow) throw new Error('fixture sem a vaga advance');
  if (!opts.button) {
    delete arrow.on;
    delete arrow.ui;
  }
  const slides = new Map(section.slides.map((s) => [s.id, s] as const));
  edit?.(slides.get('cena.s1') as Slide, slides);
  return { project, lookup: (id) => slides.get(id) };
}

const obj = (r: ResolvedSlide, id: string): SceneObject => {
  const f = findObject(r.slide.objects, id);
  if (!f) throw new Error(`objeto ${id} não está no resolvido`);
  return f.object;
};
const effects = (r: ResolvedSlide): Effect[] => r.slide.timeline?.main.flatMap((g) => g.effects) ?? [];
const arrowEffects = (r: ResolvedSlide): Effect[] => effects(r).filter((e) => e.target.object === ARROW);
/** O ▶ está no resolvido e visível no fim do texto (sem `hidden`, com o "aparecer" do layout). */
const arrowShown = (r: ResolvedSlide): boolean => obj(r, ARROW).hidden !== true && arrowEffects(r).length === 1;

describe('W18 celular-06 — o ▶ da vaga advance só onde tocar avança', () => {
  it('controle: fala comum (tapAnywhere) — ▶ visível e "aparece" no fim do texto', () => {
    const { project, lookup } = vn();
    const r = resolveSlide(project, 'cena.s1', lookup);
    expect(arrowShown(r)).toBe(true);
    expect(arrowEffects(r)[0]).toMatchObject({ class: 'entr', delay: 7 * 25 + 250 });
  });

  it('fala com Escolhas (o componente do editor desliga o tapAnywhere) — o ▶ some, sem efeito', () => {
    const { project, lookup } = vn((s1) => {
      s1.advance = { onClick: false, tapActions: [{ do: 'next' }] };
      s1.choices = { items: ['cena.s1/2', 'cena.s1/3'] };
    });
    const r = resolveSlide(project, 'cena.s1', lookup);
    expect(obj(r, ARROW).hidden).toBe(true);
    expect(arrowEffects(r)).toEqual([]);
    // o resto da fala continua: texto, nome e a máquina de escrever
    expect(obj(r, 'layout:fala/2').hidden).toBeUndefined();
    expect(effects(r).some((e) => e.target.object === 'layout:fala/2' && e.iterate?.type === 'letter')).toBe(true);
  });

  it('Escolhas COM tapAnywhere: o toque é das escolhas (nunca roda tapActions) — o ▶ some', () => {
    const { project, lookup } = vn((s1) => {
      s1.choices = { items: ['cena.s1/2'] };
    });
    expect(lookup('cena.s1')?.advance.tapAnywhere).toBe(true);
    const r = resolveSlide(project, 'cena.s1', lookup);
    expect(obj(r, ARROW).hidden).toBe(true);
    expect(arrowEffects(r)).toEqual([]);
  });

  it('menu de 2 botões (sem tapAnywhere nem onClick) — o ▶ some', () => {
    const { project, lookup } = vn((s1) => {
      s1.advance = { onClick: false };
    });
    expect(arrowShown(resolveSlide(project, 'cena.s1', lookup))).toBe(false);
    expect(obj(resolveSlide(project, 'cena.s1', lookup), ARROW).hidden).toBe(true);
  });

  it('sem tapAnywhere mas com onClick (fora do quiosque o clique genérico avança) — o ▶ fica', () => {
    const { project, lookup } = vn((s1) => {
      s1.advance = { onClick: true };
    });
    // a fixture é quiosque (o padrão); "fora do quiosque" = `kiosk: false` (o quiosque está na correção final, abaixo)
    project.player.kiosk = false;
    expect(arrowShown(resolveSlide(project, 'cena.s1', lookup))).toBe(true);
  });

  it('▶ que é BOTÃO (ação de clique própria) fica mesmo na fala com Escolhas', () => {
    const { project, lookup } = vn(
      (s1) => {
        s1.advance = { onClick: false };
        s1.choices = { items: ['cena.s1/2'] };
      },
      { button: true },
    );
    expect(arrowShown(resolveSlide(project, 'cena.s1', lookup))).toBe(true);
  });

  it('minigame (module) numa fala tapAnywhere: no RESOLVIDO o ▶ fica — o toque volta a avançar quando ele termina (W17); esconder enquanto ele segura o toque é do runtime', () => {
    const { project, lookup } = vn((s1) => {
      s1.module = { module: 'tiro', onWin: [{ do: 'next' }], onLose: [{ do: 'next' }] };
    });
    expect(arrowShown(resolveSlide(project, 'cena.s1', lookup))).toBe(true);
  });

  it('advance e choices NÃO herdam: a fala vinculada à base que virou menu continua com o ▶', () => {
    const { project, lookup } = vn((s1) => {
      s1.advance = { onClick: false };
      s1.choices = { items: ['cena.s1/2'] };
    });
    expect(obj(resolveSlide(project, 'cena.s1', lookup), ARROW).hidden).toBe(true);
    // cena.s2 herda de cena.s1 (tapAnywhere próprio, sem escolhas)
    expect(arrowShown(resolveSlide(project, 'cena.s2', lookup))).toBe(true);
  });

  it('tapAdvances: a regra do toque do formato (Advance, ChoiceMenu)', () => {
    const items = { items: ['x'] };
    expect(tapAdvances({ advance: { onClick: false, tapAnywhere: true } })).toBe(true);
    expect(tapAdvances({ advance: { onClick: false, tapAnywhere: true }, choices: items })).toBe(false);
    expect(tapAdvances({ advance: { onClick: false } })).toBe(false);
    expect(tapAdvances({ advance: { onClick: false, tapAnywhere: false } })).toBe(false);
    expect(tapAdvances({ advance: { onClick: false }, choices: items })).toBe(false);
    expect(tapAdvances({ advance: { onClick: true } })).toBe(true);
    expect(tapAdvances({ advance: { onClick: true }, choices: items })).toBe(true); // o onClick navega fora do quiosque
  });
});

/**
 * W18 — correção final do grupo pipeline (o verificador): a regra do ▶ ignorava as configurações do PROJETO. Com
 * "Tocar na tela avança a fala" desmarcado (`player.dialogueTapAdvance = false`) o runtime tira o `tapAnywhere` de
 * TODA fala (nem o toque nem o Enter avançam) e o ▶ continuava em toda fala; no quiosque (`player.kiosk`, o padrão) o
 * `onClick` não avança e o ▶ do slide só com `onClick` ficava. Agora `ResolveContext.player` (o `Project` traz) entra
 * na regra: a mesma do runtime (`tapAnywhere()` / clique no fundo) e do verificador (`tapAnywhereActive`).
 */
describe('W18 celular-06 (correção final) — o ▶ segue as regras do toque do projeto', () => {
  it('"Tocar na tela avança a fala" desmarcado: o ▶ some da fala comum (sem o "aparecer")', () => {
    const { project, lookup } = vn();
    project.player.dialogueTapAdvance = false;
    const r = resolveSlide(project, 'cena.s1', lookup);
    expect(obj(r, ARROW).hidden).toBe(true);
    expect(arrowEffects(r)).toEqual([]);
    // a fala continua: texto e máquina de escrever
    expect(effects(r).some((e) => e.target.object === 'layout:fala/2' && e.iterate?.type === 'letter')).toBe(true);
    // e em toda fala que herda (cena.s2 herda de cena.s1, com a mesma vaga)
    expect(obj(resolveSlide(project, 'cena.s2', lookup), ARROW).hidden).toBe(true);
  });

  it('controle: dialogueTapAdvance ligado (true ou ausente) — o ▶ fica', () => {
    const on = vn();
    on.project.player.dialogueTapAdvance = true;
    expect(arrowShown(resolveSlide(on.project, 'cena.s1', on.lookup))).toBe(true);
    const absent = vn();
    delete (absent.project.player as Partial<Project['player']>).dialogueTapAdvance;
    expect(arrowShown(resolveSlide(absent.project, 'cena.s1', absent.lookup))).toBe(true);
  });

  it('desmarcado, mas o ▶ é BOTÃO (clique próprio): fica — é ele que avança', () => {
    const { project, lookup } = vn(undefined, { button: true });
    project.player.dialogueTapAdvance = false;
    expect(arrowShown(resolveSlide(project, 'cena.s1', lookup))).toBe(true);
  });

  it('desmarcado com onClick: fora do quiosque o clique no fundo avança (▶ fica); no quiosque, some', () => {
    const { project, lookup } = vn((s1) => {
      s1.advance = { onClick: true, tapAnywhere: true, tapActions: [{ do: 'next' }] };
    });
    project.player.dialogueTapAdvance = false;
    project.player.kiosk = false;
    expect(arrowShown(resolveSlide(project, 'cena.s1', lookup))).toBe(true);
    project.player.kiosk = true;
    expect(obj(resolveSlide(project, 'cena.s1', lookup), ARROW).hidden).toBe(true);
  });

  it('quiosque: o ▶ da fala só com onClick some; o da fala de toque (tapAnywhere) fica', () => {
    const only = vn((s1) => {
      s1.advance = { onClick: true };
    });
    expect(only.project.player.kiosk).toBe(true); // o padrão
    const r = resolveSlide(only.project, 'cena.s1', only.lookup);
    expect(obj(r, ARROW).hidden).toBe(true);
    expect(arrowEffects(r)).toEqual([]);
    const tap = vn();
    expect(tap.project.player.kiosk).toBe(true);
    expect(arrowShown(resolveSlide(tap.project, 'cena.s1', tap.lookup))).toBe(true);
  });

  it('sem `player` no contexto (o palco do editor): vale só o que o slide diz', () => {
    const { project, lookup } = vn((s1) => {
      s1.advance = { onClick: true };
    });
    project.player.dialogueTapAdvance = false;
    const ctx = { stage: project.stage, characters: project.characters, layouts: project.layouts };
    expect(arrowShown(resolveSlide(ctx, 'cena.s1', lookup))).toBe(true);
    expect(arrowShown(resolveSlide(ctx, 'cena.s2', lookup))).toBe(true);
  });

  it('o cache do resolvedor acompanha as regras do toque (por valor)', () => {
    const { project, lookup } = vn();
    const resolver = createSlideResolver(lookup);
    expect(arrowShown(resolver.resolve(project, 'cena.s1'))).toBe(true);
    const off = { ...project, player: { ...project.player, dialogueTapAdvance: false } };
    expect(obj(resolver.resolve(off, 'cena.s1'), ARROW).hidden).toBe(true);
    // outro objeto com as MESMAS regras: o cache vale (mesmo resultado, por referência)
    const off2 = { ...off, player: { ...off.player } };
    expect(resolver.resolve(off2, 'cena.s1')).toBe(resolver.resolve(off, 'cena.s1'));
    expect(arrowShown(resolver.resolve(project, 'cena.s1'))).toBe(true);
  });

  it('Desvincular congela o palco do SLIDE: a configuração do jogo não vira ▶ oculto gravado', () => {
    const { project, lookup } = vn();
    project.player.dialogueTapAdvance = false;
    let n = 0;
    const u = unlinkSlide(project, 'cena.s1', lookup, { newObjectId: () => `cena.s1/U${n++}` });
    let copy: SceneObject | undefined;
    const walk = (list: readonly SceneObject[]): void => {
      for (const o of list) {
        if (o.aliases?.includes(ARROW)) copy = o;
        if (o.kind === 'group') walk(o.children);
      }
    };
    walk(u.slide.objects);
    expect(copy).toBeDefined();
    expect(copy?.hidden).not.toBe(true);
  });

  it('tapAdvances com as configurações: a regra efetiva do runtime', () => {
    const tap = { advance: { onClick: false, tapAnywhere: true } };
    const items = { items: ['x'] };
    expect(tapAdvances(tap, { dialogueTapAdvance: true, kiosk: true })).toBe(true);
    expect(tapAdvances(tap, {})).toBe(true);
    expect(tapAdvances(tap, { dialogueTapAdvance: false })).toBe(false);
    expect(tapAdvances(tap, { dialogueTapAdvance: false, kiosk: true })).toBe(false);
    expect(tapAdvances({ ...tap, choices: items }, { dialogueTapAdvance: true })).toBe(false);
    // tapAnywhere desligado pelo projeto: cai no clique genérico (fora do quiosque), como o runtime
    const both = { advance: { onClick: true, tapAnywhere: true } };
    expect(tapAdvances(both, { dialogueTapAdvance: false, kiosk: false })).toBe(true);
    expect(tapAdvances(both, { dialogueTapAdvance: false, kiosk: true })).toBe(false);
    expect(tapAdvances({ ...both, choices: items }, { dialogueTapAdvance: false, kiosk: false })).toBe(true);
    // só onClick
    expect(tapAdvances({ advance: { onClick: true } }, { kiosk: true })).toBe(false);
    expect(tapAdvances({ advance: { onClick: true } }, { kiosk: false })).toBe(true);
    expect(tapAdvances({ advance: { onClick: false } }, { kiosk: false, dialogueTapAdvance: true })).toBe(false);
  });
});
