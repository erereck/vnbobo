// @vitest-environment node
/**
 * L08 — (l) Pesquisar comandos com as PALAVRAS DO USUÁRIO (PLANO_F6 §1.2: "placar", "vida", "mochila", "inventário",
 * "todas as telas", "cronômetro" acham os comandos da L08 entre os 3 primeiros) e o HUD de exemplo do modelo "Novela
 * visual" (DESLIGADO por decisão da L11 — o placar por cima de toda fala e o "Pontos" do exemplo como 1ª variável
 * confundem o novato; com a guarda em `accept` ele é válido pelo padrão e recusado só por `{ f6: 'refuse' }`; o modelo
 * em disco = o gerador, com ou sem o HUD conforme a constante).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  checkProjectIntegrity,
  ENGINE_ACCEPT,
  validateProject,
  validateSectionFile,
  type Project,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { newComponentCommandId } from '../src/commands-ui/components.commands.ts';
import { NOVELA_VISUAL_HUD, withExampleHud } from '../src/hud/example.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { buildSearchIndex, searchEntries } from '../src/ribbon/search.ts';
import { novelaVisual } from '../templates/projects.ts';
import { REPO_ROOT } from './support.ts';

describe('(l) Pesquisar comandos: as palavras do usuário acham a L08 entre os 3 primeiros', () => {
  // o índice e a ordem da caixa "Pesquisar comandos" (comandos + controles da faixa), com a guia Desenvolvedor DESLIGADA
  const index = buildSearchIndex(createRegistry(), createControlRegistry());
  const top3 = (q: string): string[] => searchEntries(index, q, 3, { developer: false }).map((e) => e.id);
  it.each([
    ['placar', 'game.hud'],
    ['pontos', 'game.hud'],
    ['vida', newComponentCommandId('meter')],
    ['barra', newComponentCommandId('meter')],
    ['energia', newComponentCommandId('meter')],
    ['mochila', newComponentCommandId('inventory')],
    ['inventário', newComponentCommandId('inventory')],
    ['itens', newComponentCommandId('inventory')],
    ['todas as telas', 'game.hud'],
    ['todos os slides', 'game.hud'],
    ['aparecer sempre', 'game.hud'],
    ['cronômetro', newComponentCommandId('timer')],
    ['tempo', newComponentCommandId('timer')],
    ['qte', newComponentCommandId('timer')],
    ['loja', newComponentCommandId('shop')],
  ])('"%s" → %s', (q, id) => {
    expect(top3(q), q).toContain(id);
  });
});

describe('o HUD de exemplo do "Novela visual"', () => {
  it('DESLIGADO (L11); ligado é válido com a guarda aceita E com o padrão, recusado só por { f6: "refuse" }; o disco = o gerador', () => {
    expect(NOVELA_VISUAL_HUD).toBe(false);
    const t = withExampleHud(novelaVisual());
    const ch = t.project.chapters[0]!;
    expect(ch.hud?.slide).toBeTruthy();
    expect(t.project.variables.map((v) => v.name)).toEqual(expect.arrayContaining(['Pontos', 'Energia']));
    const hud = t.sections.flatMap((s) => s.slides).find((s) => s.id === ch.hud!.slide)!;
    expect(hud).toMatchObject({ kind: 'system', hidden: true, background: { type: 'none' } });
    expect(hud.objects.map((o) => o.component?.type)).toEqual(['counter', 'meter']);
    expect(validateProject(t.project, ENGINE_ACCEPT).ok).toBe(true);
    for (const s of t.sections) expect(validateSectionFile(s, ENGINE_ACCEPT).ok, s.section).toBe(true);
    expect(checkProjectIntegrity(t.project, t.sections).filter((i) => i.severity === 'error')).toEqual([]);
    // a guarda ligada de propósito (quem não joga a lógica) recusa; o PADRÃO aceita desde a L11
    expect(validateProject(t.project, { f6: 'refuse' }).ok).toBe(false);
    expect(validateProject(t.project).ok).toBe(true);
    // o modelo gravado segue a constante (o gerador rodou com ela)
    const disk = JSON.parse(
      readFileSync(join(REPO_ROOT, 'packages', 'editor', 'templates', 'novela-visual', 'project.json'), 'utf8'),
    ) as Project;
    expect(disk.chapters.some((c) => c.hud)).toBe(NOVELA_VISUAL_HUD);
    expect(disk.variables.some((v) => v.name === 'Pontos')).toBe(NOVELA_VISUAL_HUD);
  });
});
