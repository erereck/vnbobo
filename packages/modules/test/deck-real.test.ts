/**
 * DECK + LOJA contra os slides de PAUSA reais do SUB TESTE() (G1; pulado sem `local/` — nada dos jogos
 * aqui: os nomes vêm dos arquivos importados na hora do teste).
 *
 * Os 3 `pauseSlide` (ep1, ep2, ep3) têm o que o módulo `deck` usa (miniaturas, cartas completas, painel com
 * "Sim"/"Cancelar", loja `Compra1..5` com `Valor`, botões pelo texto); toda carta da loja existe na tabela de
 * cartas; e no falso, sobre cada slide real: miniaturas do deck inicial → gerenciar → apagar → loja →
 * comprar (dinheiro e deck mudam, a miniatura nova aparece), sem erro.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SectionFile, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { readCardTable, readShop } from '../src/battle/cards.ts';
import { DECK_DEFAULTS } from '../src/deck/config.ts';
import { MODULE } from '../src/deck/index.ts';
import { startFakeModule, type FakeHost } from '../src/testing/index.ts';
import {
  LOCAL_PROJECTS,
  hasLocalProject,
  localInitialVars,
  localModuleDecl,
  readLocalProject,
  readLocalTables,
} from './support/real.ts';

const HAS = hasLocalProject('subteste');

function pauseSlides(): { chapter: string; slide: Slide }[] {
  const p = readLocalProject('subteste');
  const out: { chapter: string; slide: Slide }[] = [];
  for (const ch of p.chapters) {
    if (!ch.pauseSlide) continue;
    for (const s of ch.sections) {
      if (!s.slides.includes(ch.pauseSlide)) continue;
      const sec = JSON.parse(readFileSync(join(LOCAL_PROJECTS, 'subteste', s.file), 'utf8')) as SectionFile;
      const slide = sec.slides.find((x) => x.id === ch.pauseSlide);
      if (slide) out.push({ chapter: ch.id, slide });
    }
  }
  return out;
}

const visibleThumbs = (h: FakeHost): number =>
  Array.from({ length: DECK_DEFAULTS.max }, (_, i) => h.ctx.find(`${DECK_DEFAULTS.names.thumb}${i + 1}`)).filter(
    (o) => o?.visible,
  ).length;

describe.skipIf(!HAS)('deck + loja (G1) — slides de pausa reais do SUB', () => {
  it('os 3 pauseSlide têm o que o módulo usa; a loja só tem cartas da tabela', () => {
    const tables = readLocalTables('subteste');
    const cards = readCardTable(tables['cartas'] ?? null);
    const shop = readShop(tables['loja'] ?? null);
    expect(shop.length).toBe(5);
    for (const item of shop) expect(cards.has(item.name), item.name).toBe(true);
    const list = pauseSlides();
    expect(list.map((p) => p.chapter)).toEqual(['ep1', 'ep2', 'ep3']);
    const nm = DECK_DEFAULTS.names;
    for (const { slide } of list) {
      const names = new Set<string>();
      const texts = new Set<string>();
      const walk = (
        objs: readonly { name: string; children?: unknown[]; text?: { paragraphs: { runs: { text: string }[] }[] } }[],
      ): void => {
        for (const o of objs) {
          names.add(o.name);
          const t = o.text?.paragraphs
            .map((p) => p.runs.map((r) => r.text).join(''))
            .join('\n')
            .trim();
          if (t) texts.add(t);
          if (Array.isArray(o.children)) walk(o.children as typeof objs);
        }
      };
      walk(slide.objects as never);
      for (let i = 1; i <= DECK_DEFAULTS.max; i++) {
        expect(names.has(`${nm.thumb}${i}`), `${slide.id}: Carta${i}`).toBe(true);
        expect(names.has(`${nm.thumb}${i}${nm.fullSuffix}`), `${slide.id}: Carta${i}b`).toBe(true);
      }
      for (const n of [nm.dim, nm.back, nm.panel, nm.notice, nm.money, 'SairLoja', 'OpacoLoja', 'Valor'])
        expect(names.has(n), `${slide.id}: ${n}`).toBe(true);
      for (let i = 1; i <= 5; i++) expect(names.has(`Compra${i}`), `${slide.id}: Compra${i}`).toBe(true);
      // os botões do módulo e os do player que concorrem com eles na ampliação do toque (achados pelo TEXTO)
      for (const t of Object.values(DECK_DEFAULTS.buttons).flat())
        expect(texts.has(t), `${slide.id}: botão "${t}"`).toBe(true);
    }
  }, 60_000);

  it('no falso, sobre cada pauseSlide real: miniaturas → gerenciar → apagar → loja → comprar, sem erro', () => {
    const tables = readLocalTables('subteste');
    const vars = localInitialVars('subteste');
    const decl = localModuleDecl('subteste', 'deck');
    const cheapest = readShop(tables['loja'] ?? null).sort((a, b) => a.price - b.price)[0];
    expect(cheapest).toBeDefined();
    for (const { slide } of pauseSlides()) {
      const deck0 = vars['cards'] as string[];
      const h = startFakeModule(MODULE.module, {
        slide,
        config: decl?.config ?? {},
        tables,
        vars: { ...vars, Dinheiro: 1000 },
      });
      h.frame();
      expect(visibleThumbs(h), slide.id).toBe(deck0.length);
      expect(h.ctx.obj('Dinheiros').text).toBe('1000 C');
      const byText = (t: string) => h.ctx.all().find((o) => o.text.trim() === t)!;
      // gerenciar → painel na 1ª carta → Sim (o deck inicial tem mais de 1 carta)
      h.tapObject(byText('Gerenciar Cartas'), true);
      h.frame();
      expect(h.ctx.obj('Carta1b').visible).toBe(true);
      const p0 = { x: h.ctx.obj('Painel').x, y: h.ctx.obj('Painel').y };
      h.tapObject('Carta1b', true);
      h.frame();
      const panel = h.ctx.obj('Painel');
      expect(panel.visible).toBe(true);
      const sim = panel.children().find((c) => c.text.trim() === 'Sim')!;
      const b = sim.bounds();
      // o painel andou até a carta: toca no lugar VISÍVEL do botão
      h.tap(b.x + b.w / 2 + (panel.x - p0.x), b.y + b.h / 2 + (panel.y - p0.y), true);
      h.frame();
      expect(h.vars['cards'], slide.id).toEqual(deck0.length > 1 ? deck0.slice(1) : deck0);
      h.tapAction('cancel');
      h.frame();
      // loja → compra a mais barata
      h.tapObject(byText('Loja de Cartas'), true);
      h.frame();
      expect(h.ctx.obj('Compra1').visible).toBe(true);
      const slot = [1, 2, 3, 4, 5].find(
        (i) =>
          h.ctx
            .obj(`Compra${i}`)
            .children()
            .find((c) => c.name === 'Nome')?.text === cheapest?.name,
      );
      expect(slot, slide.id).toBeDefined();
      h.tapObject(`Compra${slot}`, true);
      h.frame();
      const after = h.vars['cards'] as string[];
      const already = (deck0.length > 1 ? deck0.slice(1) : deck0).includes(cheapest?.name ?? '');
      expect(h.vars['Dinheiro'], slide.id).toBe(1000 - (cheapest?.price ?? 0));
      expect(after.includes(cheapest?.name ?? ''), slide.id).toBe(true);
      expect(visibleThumbs(h), slide.id).toBe(after.length);
      expect(h.ctx.obj('Dinheiros').text).toBe(`${1000 - (cheapest?.price ?? 0)} C`);
      if (!already) expect(after.at(-1)).toBe(cheapest?.name);
      expect(h.errors, slide.id).toEqual([]);
      h.dispose();
    }
    // lê os slides do disco: folga para a máquina carregada por outros agentes (o padrão de 5 s não basta)
  }, 60_000);
});
