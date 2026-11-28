// @vitest-environment happy-dom
/**
 * PE14 (F8, depois do fechamento) — `aoTerminar: "proximo"` no RUNTIME de verdade (`createGame` sob o happy-dom, com o
 * apoio dos testes `dom-*` do runtime): o fim do cap1 leva ao começo do cap2 sem passar pela tela de título; o cap1
 * fica concluído (o `unlockWhen: completed("cap1")` do cap2 abre na tela Capítulos); o Continuar (o save mais novo)
 * abre o cap2; a REVISITA do cap1 (F8.09) segue encadeada como revisita (nada gravado) e, no fim do último capítulo
 * (`endShow`), volta a quem abriu com a partida intacta. Roteiro SINTÉTICO de 3 capítulos + 1 launcher.
 */
import { compileExpr, isTruthy, type Project, type SaveData, type Slide } from '@vnbobo/format';
import { createProfileEvalContext, resolvingSlideSource } from '@vnbobo/runtime';
import { compileScreenplay, type ScreenplayConfig } from '@vnbobo/screenplay';
import { afterEach, describe, expect, it } from 'vitest';
import { makeGame, memorySource, until, type TestGame } from '../../runtime/test/dom-support.ts';
import { miniInput } from '../../screenplay/test/support.ts';

const SCENES: Record<string, string> = {
  'um.vnr': '@cena um\n@fundo fundo_a\n> Um começa.\n> Um termina.\n',
  'dois.vnr': '@cena dois\n@fundo fundo_a\n> Dois começa.\n> Dois termina.\n',
  'tres.vnr':
    '@cena tres\n@fundo fundo_a\n@se luz\n> Tres com luz.\n@senao\n> Tres no escuro.\n@fim\n> Tres termina.\n',
  'extra.vnr': '@cena extra\n@fundo fundo_a\n> Extra inventado.\n',
};
const CONFIG: ScreenplayConfig = {
  aoTerminar: 'proximo',
  variaveis: [{ name: 'luz', type: 'boolean', initial: false, scope: 'series' }],
  capitulos: [
    { id: 'cap1', cenas: ['um.vnr'] },
    { id: 'extras', tipo: 'launcher', cenas: ['extra.vnr'] },
    { id: 'cap2', cenas: ['dois.vnr'], unlockWhen: 'completed("cap1")' },
    { id: 'cap3', cenas: ['tres.vnr'], unlockWhen: 'completed("cap2")' },
  ],
};

function compiled(): { project: Project; slides: Slide[] } {
  const r = compileScreenplay(miniInput(SCENES, { aliases: ['fundo_a'], config: CONFIG }));
  expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  const project = JSON.parse(JSON.stringify(r.project)) as Project;
  project.player.autosave = true;
  return { project, slides: r.sections.flatMap((s) => s.slides) };
}

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

async function game(): Promise<{ g: TestGame; project: Project; text: Map<string, string> }> {
  const { project, slides } = compiled();
  // a fonte que devolve os slides RESOLVIDOS (herança da F5), como a do player e a do `vnbobo caminhos`
  const g = await makeGame({ project, slides, extra: { slides: resolvingSlideSource(memorySource(slides), project) } });
  games.push(g);
  const text = new Map(slides.map((s) => [s.line?.runs.map((x) => x.text).join('') ?? '', s.id]));
  return { g, project, text };
}

const say = (g: TestGame, slides: Map<string, string>): string =>
  [...slides].find(([, id]) => id === g.game.slide?.id)?.[0] ?? '';

/** Toca até a fala `want` (o jogo pode passar por slides invisíveis, como a entrada do cap3). */
async function tapTo(g: TestGame, text: Map<string, string>, want: string): Promise<void> {
  const id = text.get(want);
  for (let i = 0; i < 20 && g.game.slide?.id !== id; i++) {
    const before = g.game.slide?.id;
    g.game.tap();
    await until(g, () => g.game.slide?.id !== before || g.game.slide === null, 3000).catch(() => undefined);
  }
  expect(say(g, text)).toBe(want);
}

/** Toca até o jogo sair (o 1º toque pode só completar a fala). */
async function tapOut(g: TestGame): Promise<void> {
  for (let i = 0; i < 5 && g.game.slide !== null; i++) {
    g.game.tap();
    await until(g, () => g.game.slide === null, 1000).catch(() => undefined);
  }
  expect(g.game.slide).toBeNull();
}

const unlocked = (profile: Parameters<typeof createProfileEvalContext>[0], project: Project): string[] => {
  const ctx = createProfileEvalContext(profile);
  return project.chapters
    .filter((c) => c.kind !== 'launcher' && (!c.unlockWhen || isTruthy(compileExpr(c.unlockWhen).evaluate(ctx))))
    .map((c) => c.id);
};

describe('PE14 — aoTerminar "proximo" no runtime', { timeout: 120_000 }, () => {
  it('o fim do cap1 vai ao começo do cap2 (sem tela de título); cap1 concluído; Continuar e Capítulos coerentes', async () => {
    const { g, project, text } = await game();
    await g.game.start();
    await until(g, () => g.game.slide?.id === text.get('Um começa.'));
    await tapTo(g, text, 'Um termina.');
    const halts = g.events.filter((e) => e.type === 'halt').length;
    await tapTo(g, text, 'Dois começa.');
    expect(g.events.filter((e) => e.type === 'halt').length).toBe(halts); // nunca passou pela tela de título
    expect(g.game.state.chapterId).toBe('cap2');
    expect(g.game.state.returnTo).toBeUndefined(); // o goto não grava returnTo (o startChapter gravaria)
    await g.game.flush();
    const profile = await g.storage.profile();
    expect(profile.completedChapters).toEqual(['cap1']);
    expect(unlocked(profile, project)).toEqual(['cap1', 'cap2']); // a tela Capítulos: cap2 aberto, cap3 travado
    // o Continuar do título = o save mais novo = o cap2 onde o jogador está
    const latest = (await g.storage.latest()) as SaveData;
    expect(latest.chapterId).toBe('cap2');
    expect(latest.slideId).toBe(text.get('Dois começa.'));
    // pedido do PE14 (plantão, depois do fechamento): o automático do cap1 CONCLUÍDO saiu — a tela Capítulos não
    // oferece "Continuar" num capítulo concluído (como o endShow do fim já fazia)
    expect(await g.storage.latest({ chapter: 'cap1' })).toBeNull();
    // cap2 → começo do cap3 = a ENTRADA (o @se decide: luz falsa → "no escuro")
    await tapTo(g, text, 'Dois termina.');
    await tapTo(g, text, 'Tres no escuro.');
    await tapTo(g, text, 'Tres termina.');
    await g.game.flush();
    expect((await g.storage.profile()).completedChapters).toEqual(['cap1', 'cap2']);
    // o último capítulo: o fim de sempre (tela de título)
    await tapOut(g);
    await g.game.flush();
    const end = await g.storage.profile();
    expect(end.completedChapters).toEqual(['cap1', 'cap2', 'cap3']);
    expect(unlocked(end, project)).toEqual(['cap1', 'cap2', 'cap3']);
  });

  it('revisita do cap1 (F8.09): segue encadeada COMO revisita (nada gravado) e no fim volta a quem abriu, partida intacta', async () => {
    const { g, text } = await game();
    // a campanha no cap2
    await g.game.start();
    await tapTo(g, text, 'Um termina.');
    await tapTo(g, text, 'Dois começa.');
    await g.game.flush();
    const latestBefore = await g.storage.latest();
    const slotsBefore = (await g.storage.list()).map((s) => `${s.slot}@${s.slideId}`);
    await g.game.halt('title');
    // Capítulos › Revisitar o cap1, do título
    await g.game.start({ chapter: { id: 'cap1', mode: 'replay' as 'start' } });
    await until(g, () => g.game.slide?.id === text.get('Um começa.'));
    expect(g.game.replayState?.()).toEqual({ active: true, chapter: 'cap1', opener: null });
    await tapTo(g, text, 'Um termina.');
    await tapTo(g, text, 'Dois começa.');
    expect(g.game.replayState?.().active).toBe(true); // a navegação comum continua na revisita
    await tapTo(g, text, 'Tres termina.');
    expect(g.game.replayState?.().active).toBe(true);
    await tapOut(g); // o endShow do último: volta a quem abriu (a tela de título)
    expect(g.game.replayState?.().active).toBe(false);
    await g.game.flush();
    expect((await g.storage.list()).map((s) => `${s.slot}@${s.slideId}`)).toEqual(slotsBefore);
    expect(await g.storage.latest()).toEqual(latestBefore);
  });
});
