/**
 * HELI contra o slide REAL importado (G3; pulado sem `local/` — CLAUDE.md #2/#3: nada daqui vira fixture).
 * Acha os slides pelo módulo (`module`/`challenge.module` cuja declaração é `builtin:heli`), não por
 * posição. Confere: objetos exigidos, geometria (boca no helicóptero, 5 faixas fora da tela à esquerda,
 * overlay de morte oculto), `config` do perfil lido sem avisos, o fluxo do desafio (checkpoint e
 * resultados) e o BOT do falso com a geometria de verdade (100/100 sementes) e o jogador parado (< 10 s).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Action, JsonObject, SectionFile, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { HELI_DEFAULTS } from '../src/heli/config.ts';
import { MODULE } from '../src/heli/index.ts';
import { builtinName, readConfig } from '../src/index.ts';
import { startFakeModule } from '../src/testing/index.ts';
import { layoutOf, playBot } from './heli-support.ts';
import { LOCAL_PROJECTS, hasLocalProject, readLocalProject } from './support/real.ts';

const PROJECT = 'subteste';
const has = hasLocalProject(PROJECT);

interface HeliSlide {
  slide: Slide;
  moduleId: string;
  config: JsonObject;
  ref: { onWin?: Action[]; onLose?: Action[]; checkpoint?: string };
  allIds: Set<string>;
}

function heliSlides(): HeliSlide[] {
  const p = readLocalProject(PROJECT);
  const decls = new Map((p.modules ?? []).map((d) => [d.id, d]));
  const allIds = new Set(p.chapters.flatMap((c) => c.sections.flatMap((s) => s.slides)));
  const out: HeliSlide[] = [];
  for (const ch of p.chapters)
    for (const s of ch.sections) {
      const sec = JSON.parse(readFileSync(join(LOCAL_PROJECTS, PROJECT, s.file), 'utf8')) as SectionFile;
      for (const slide of sec.slides) {
        const ref = slide.module ?? slide.challenge;
        const id = slide.module?.module ?? slide.challenge?.module;
        const decl = id ? decls.get(id) : undefined;
        if (!ref || !id || !decl || builtinName(decl.entry) !== 'heli') continue;
        out.push({ slide, moduleId: id, config: decl.config ?? {}, ref, allIds });
      }
    }
  return out;
}

describe.skipIf(!has)('heli contra o slide REAL (subteste)', () => {
  const list = has ? heliSlides() : [];

  it('há slide de Heli; config do perfil lida sem avisos; fluxo do desafio aponta para slides que existem', () => {
    expect(list.length).toBeGreaterThan(0);
    for (const h of list) {
      const r = readConfig(h.config, HELI_DEFAULTS);
      expect(r.warnings, h.slide.id).toEqual([]);
      expect(r.config.durationS).toBe(90);
      if (h.ref.checkpoint) expect(h.allIds.has(h.ref.checkpoint), h.slide.id).toBe(true);
      expect(h.ref.onWin?.length, `${h.slide.id}: onWin`).toBeGreaterThan(0);
      expect(h.ref.onLose?.length, `${h.slide.id}: onLose`).toBeGreaterThan(0);
    }
  });

  it('objetos exigidos e geometria: boca dentro do helicóptero, 5 faixas fora da tela à esquerda, overlay oculto', () => {
    for (const h of list) {
      const cfg = readConfig(h.config, HELI_DEFAULTS).config;
      const l = layoutOf({ slide: h.slide }, cfg);
      expect(l.lanes, h.slide.id).toHaveLength(5);
      for (const b of l.lanes) expect(b.x + b.w, h.slide.id).toBeLessThanOrEqual(0);
      // faixas de cima para baixo, sem se sobrepor
      for (let i = 1; i < 5; i++) expect(l.lanes[i]!.y).toBeGreaterThanOrEqual(l.lanes[i - 1]!.y + l.lanes[i - 1]!.h);
      expect(l.muzzle.dx).toBeGreaterThanOrEqual(0);
      expect(l.muzzle.dy).toBeGreaterThanOrEqual(0);
      expect(l.muzzle.dx).toBeLessThanOrEqual(l.heli.w);
      expect(l.muzzle.dy).toBeLessThanOrEqual(l.heli.h);
      const host = startFakeModule(MODULE.module, { slide: h.slide, config: h.config });
      expect(host.state(cfg.names.death).visible).toBe(false);
      expect(host.state(cfg.names.timer).text).toBe('90s');
      expect(host.state(cfg.names.heli).y).toBeCloseTo(cfg.heliStart.y, 6);
      expect(host.errors).toEqual([]);
      host.dispose();
    }
  });

  it('overlay de morte: sem ação própria, ou com a MESMA do onLose (até a G8 tirar — pedido G3 no CONTRACT)', () => {
    for (const h of list) {
      const death = h.slide.objects.find((o) => o.name === HELI_DEFAULTS.names.death);
      expect(death, h.slide.id).toBeDefined();
      const click = death?.on?.click;
      if (click?.length) expect(click, h.slide.id).toEqual(h.ref.onLose);
    }
  });

  it('bot com a geometria de verdade vence 100/100 sementes; parado perde em < 10 s', () => {
    for (const h of list) {
      const cfg = readConfig(h.config, HELI_DEFAULTS).config;
      const layout = layoutOf({ slide: h.slide }, cfg);
      const lost: string[] = [];
      let kills = 0;
      for (let seed = 1; seed <= 100; seed++) {
        const r = playBot(startFakeModule(MODULE.module, { slide: h.slide, config: h.config, seed }), layout, cfg);
        if (r.outcome !== 'win' || r.errors.length) lost.push(`${seed}: ${r.outcome} ${r.errors.join('; ')}`);
        kills += r.kills;
      }
      expect(lost, h.slide.id).toEqual([]);
      const idle = playBot(startFakeModule(MODULE.module, { slide: h.slide, config: h.config, seed: 1 }), layout, cfg, {
        idle: true,
      });
      expect(idle.outcome).toBe('lose');
      expect(idle.deathAt).toBeLessThan(10);
      console.info(
        `heli real ${h.slide.id}: bot 100/100 (média ${(kills / 100).toFixed(1)} abatidas); parado perde em ${idle.deathAt?.toFixed(2)} s`,
      );
    }
    // 8 s com a máquina livre; ~10× isso com ela dividida (o mesmo bot no `heli-bot.test.ts`: ~80 s no portão de 15/10 01:15)
  }, 300_000);
});
