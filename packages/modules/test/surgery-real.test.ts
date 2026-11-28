/**
 * CIRURGIA contra os slides REAIS do Salve (G6; pulado sem `local/` — CLAUDE.md #2/#3: nada daqui vira
 * fixture). Acha os slides pelo módulo (`module`/`challenge.module` cuja declaração é `builtin:surgery`),
 * não por posição. Confere: objetos exigidos (`Cursor`, opções só `#0`/`#1` com ao menos uma certa, a
 * barra `Morte`, cada `&N` com o seu `*N` oculto), a barra animada no MESMO tempo do módulo, o `config`
 * e os `params` do perfil, o fluxo do desafio, nenhum obstáculo passando no início do cursor, e o BOT no
 * falso vencendo TODOS dentro do tempo (e o jogador parado morrendo por tempo em 5 s).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { transitionDurationMs, type Action, type JsonObject, type SectionFile, type Slide } from '@vnbobo/format';
import { effectNaturalDuration } from '@vnbobo/runtime/core';
import { describe, expect, it } from 'vitest';
import { builtinName, overlaps, readConfig } from '../src/index.ts';
import { SURGERY_DEFAULTS } from '../src/surgery/config.ts';
import { MODULE } from '../src/surgery/index.ts';
import { lastOverlapped, obstacleAt, surgeryRules } from '../src/surgery/sim.ts';
import { startFakeModule } from '../src/testing/index.ts';
import { playBot, worldOf } from './surgery-support.ts';
import { LOCAL_PROJECTS, hasLocalProject, readLocalProject } from './support/real.ts';

const PROJECT = 'salve';
const has = hasLocalProject(PROJECT);
const FRAME = 1 / 60;

interface SurgerySlide {
  slide: Slide;
  config: JsonObject;
  ref: { params?: JsonObject; onWin?: Action[]; onLose?: Action[] };
}

function surgerySlides(): { list: SurgerySlide[]; allIds: Set<string> } {
  const p = readLocalProject(PROJECT);
  const decls = new Map((p.modules ?? []).map((d) => [d.id, d]));
  const allIds = new Set(p.chapters.flatMap((c) => c.sections.flatMap((s) => s.slides)));
  const list: SurgerySlide[] = [];
  for (const ch of p.chapters)
    for (const s of ch.sections) {
      const sec = JSON.parse(readFileSync(join(LOCAL_PROJECTS, PROJECT, s.file), 'utf8')) as SectionFile;
      for (const slide of sec.slides) {
        const ref = slide.module ?? slide.challenge;
        const id = slide.module?.module ?? slide.challenge?.module;
        const decl = id ? decls.get(id) : undefined;
        if (!ref || !decl || builtinName(decl.entry) !== 'surgery') continue;
        list.push({ slide, config: decl.config ?? {}, ref });
      }
    }
  return { list, allIds };
}

type AnyObj = Slide['objects'][number];
function flat(slide: Slide): AnyObj[] {
  const out: AnyObj[] = [];
  const walk = (l: readonly AnyObj[]): void => {
    for (const o of l) {
      out.push(o);
      if (o.kind === 'group') walk(o.children);
    }
  };
  walk(slide.objects);
  return out;
}

describe.skipIf(!has)('surgery contra os slides REAIS (salve)', () => {
  const { list, allIds } = has ? surgerySlides() : { list: [], allIds: new Set<string>() };
  const cfg = readConfig(list[0]?.config ?? {}, SURGERY_DEFAULTS).config;

  it('há cirurgias; config do perfil lida sem avisos (o `crash` da variante original vira `ignore` com aviso)', () => {
    expect(list.length).toBeGreaterThanOrEqual(13);
    for (const s of list) {
      const fixed = readConfig(s.config, SURGERY_DEFAULTS);
      expect(fixed.warnings, s.slide.id).toEqual([]);
      const warns: string[] = [];
      expect(
        surgeryRules(fixed.config, s.ref.params ?? {}, (m) => warns.push(m)),
        s.slide.id,
      ).toEqual(surgeryRules(SURGERY_DEFAULTS));
      expect(warns, s.slide.id).toEqual([]);
      const orig = readConfig({ ...s.config, variant: 'original' }, SURGERY_DEFAULTS).config;
      const origWarns: string[] = [];
      expect(surgeryRules(orig, {}, (m) => origWarns.push(m)).confirmWithoutSelection).toBe('ignore');
      // enquanto o perfil gravar o `crash` (pedido à G8 tirar), o módulo avisa no log; depois, nada
      const crash = JSON.stringify(s.config).includes('"crash"');
      expect(
        origWarns.some((m) => m.includes('"crash"')),
        s.slide.id,
      ).toBe(crash);
    }
  });

  it('todos têm Cursor, opções só #0/#1 (ao menos uma #1; o 754 tem só ela), a barra Morte e cada &N com o seu *N oculto', () => {
    for (const s of list) {
      const objs = flat(s.slide);
      const names = objs.map((o) => o.name);
      expect(
        names.filter((n) => n === cfg.names.cursor),
        s.slide.id,
      ).toHaveLength(1);
      expect(
        names.filter((n) => n === cfg.names.timer),
        s.slide.id,
      ).toHaveLength(1);
      const options = names.filter((n) => n.startsWith('#'));
      expect(options.length, s.slide.id).toBeGreaterThanOrEqual(1); // o 754 (s1004) tem só a certa + obstáculo
      for (const n of options) expect([cfg.names.right, cfg.names.wrong], `${s.slide.id}: ${n}`).toContain(n);
      expect(options, s.slide.id).toContain(cfg.names.right);
      for (const o of objs.filter((x) => x.name.startsWith(cfg.names.obstaclePrefix))) {
        const marker = objs.find((x) => x.name === `${cfg.names.obstacleStartPrefix}${o.name.slice(1)}`);
        expect(marker, `${s.slide.id}: ${o.name}`).toBeDefined();
        expect(marker?.hidden, `${s.slide.id}: ${o.name}`).toBe(true);
      }
    }
  });

  it('estado SALVO das opções (pedido à G8): fundo preto ou a CERTA em azul — o VBA pintava todas de preto ao começar', () => {
    // `Core.Gameplay` (vba.txt 3100) pinta TODAS as `#` de preto antes do laço; o arquivo guardou a certa em
    // azul (a última seleção de quem testou). A API não pinta preenchimento → a G8 normaliza no perfil.
    // Este teste fixa o que o módulo assume do arquivo (só esses dois estados) e registra quantas faltam.
    const blue: string[] = [];
    for (const s of list) {
      let perSlide = 0;
      for (const o of flat(s.slide)) {
        if (o.name !== cfg.names.right && o.name !== cfg.names.wrong) continue;
        const fill = (o as { fill?: { type: string; color?: string } }).fill;
        const rgb = fill?.type === 'solid' ? fill.color?.slice(0, 7).toUpperCase() : undefined;
        expect(['#000000', cfg.selectedColor.toUpperCase()], `${s.slide.id}: ${o.name} ${rgb}`).toContain(rgb);
        if (rgb === cfg.selectedColor.toUpperCase()) {
          expect(o.name, `${s.slide.id}: azul numa errada`).toBe(cfg.names.right);
          blue.push(s.slide.id);
          perSlide++;
        }
      }
      expect(perSlide, s.slide.id).toBeLessThanOrEqual(1);
    }
    console.info(`[G6] cirurgias com a certa salva em AZUL (normalizar na G8): ${blue.length}/${list.length}`);
  });

  it('estado SALVO da seta (pedido 7 à G8): fora de 459/459 só EM CIMA da certa — aparece assim na transição de entrada', () => {
    // `Core.Gameplay` (vba.txt 3117–3118) põe o `Cursor` em 459/459 antes do laço; o arquivo guardou a seta onde
    // quem testou a deixou. O módulo só começa DEPOIS da transição de entrada (`afterEnter` do runtime): no
    // esmaecer, a seta aparece na posição SALVA e pula para 459/459 quando o módulo começa. A API não tem como
    // agir antes → a G8 normaliza a pose no perfil. Este teste fixa o que se sabe do arquivo (fora do início,
    // sempre encostada numa `#1`; no s706 também numa `#0`) e registra quantas faltam e em quantas a transição
    // mostra a seta.
    const away: string[] = [];
    const onRight: string[] = [];
    const alsoWrong: string[] = [];
    const withFade: string[] = [];
    const startOnOption: string[] = [];
    for (const s of list) {
      const objs = flat(s.slide);
      const c = objs.find((o) => o.name === cfg.names.cursor);
      expect(c, s.slide.id).toBeDefined();
      if (!c) continue;
      const box = { x: c.x, y: c.y, w: c.w, h: c.h };
      const start = { ...box, x: cfg.cursorStart.x, y: cfg.cursorStart.y };
      const opts = objs.filter((o) => o.name === cfg.names.right || o.name === cfg.names.wrong);
      const over = (r: typeof box, name: string): boolean => opts.some((o) => o.name === name && overlaps(r, o));
      if (over(start, cfg.names.right) || over(start, cfg.names.wrong)) startOnOption.push(s.slide.id);
      if (Math.abs(c.x - cfg.cursorStart.x) < 0.5 && Math.abs(c.y - cfg.cursorStart.y) < 0.5) continue;
      away.push(s.slide.id);
      expect(over(box, cfg.names.right), `${s.slide.id}: seta salva fora do início e fora da certa`).toBe(true);
      onRight.push(s.slide.id);
      if (over(box, cfg.names.wrong)) alsoWrong.push(s.slide.id);
      const ms = s.slide.transition ? transitionDurationMs(s.slide.transition) : 0;
      if (ms > 0) withFade.push(s.slide.id);
    }
    // 459/459 só cai numa opção no 442 (s697, a certa — "já começa em cima", mantido; DECISOES #19)
    expect(startOnOption.length).toBeLessThanOrEqual(1);
    console.info(
      `[G6] cirurgias com a seta SALVA fora de 459/459 (normalizar na G8 — pedido 7): ${away.length}/${list.length}; ` +
        `em cima da certa ${onRight.length} (também numa errada: ${alsoWrong.join(', ') || 'nenhuma'}); ` +
        `com transição de entrada (a seta aparece ali antes do módulo) ` +
        `${withFade.length}; 459/459 em cima de uma opção: ${startOnOption.join(', ') || 'nenhuma'}`,
    );
  });

  it('a barra Morte encolhe pela animação do slide no MESMO tempo do módulo (saída de 5 s, começando junto)', () => {
    for (const s of list) {
      const bar = flat(s.slide).find((o) => o.name === cfg.names.timer);
      const params = s.ref.params ?? {};
      const limit = surgeryRules(cfg, params).timeLimitMs;
      expect(limit, s.slide.id).toBe(5000);
      const first = s.slide.timeline?.main[0];
      expect(first?.trigger, s.slide.id).toBe('auto');
      const fx = first?.effects.find((e) => e.target.object === bar?.id);
      expect(fx, `${s.slide.id}: efeito da barra`).toBeDefined();
      expect(fx?.class, s.slide.id).toBe('exit');
      expect(fx?.delay, s.slide.id).toBe(0);
      expect(effectNaturalDuration(fx?.behaviors ?? []), s.slide.id).toBe(limit);
    }
  });

  it('fluxo do desafio: vitória segue, derrota vai para um slide que existe; módulo declarado no slide', () => {
    for (const s of list) {
      expect(s.ref.onWin?.length, `${s.slide.id}: onWin`).toBeGreaterThan(0);
      const lose = s.ref.onLose ?? [];
      expect(lose.length, `${s.slide.id}: onLose`).toBeGreaterThan(0);
      for (const a of lose) if (a.do === 'goto') expect(allIds.has(a.slide), `${s.slide.id} → ${a.slide}`).toBe(true);
      expect(s.slide.kind, s.slide.id).toBe('minigame');
    }
  });

  it('nenhum obstáculo começa (nem passa) em cima do cursor; o cursor não começa numa opção ERRADA', () => {
    let obstacles = 0;
    for (const s of list) {
      const w = worldOf({ slide: s.slide }, cfg);
      const rules = surgeryRules(cfg, s.ref.params ?? {});
      const start = w.cursor;
      const at0 = lastOverlapped(w.options, start);
      expect(at0 < 0 || w.options[at0]?.right, `${s.slide.id}: começa numa errada`).toBeTruthy();
      for (const o of w.obstacles) {
        obstacles++;
        expect(overlaps(o.box, start), `${s.slide.id}: obstáculo no início`).toBe(false);
        // varredura inteira (dois sentidos, 2 s): nunca encosta no cursor parado no início
        for (let t = 0; t <= 2; t += FRAME) {
          const p = obstacleAt(o, t, rules);
          expect(overlaps({ ...o.box, x: p.x }, start), `${s.slide.id}: obstáculo passa no início (t=${t})`).toBe(
            false,
          );
        }
      }
    }
    expect(obstacles).toBeGreaterThanOrEqual(3);
  });

  it('o falso monta TODAS (cursor em 459/459, obstáculos no *N, direcional na tela, 0 erros)', () => {
    for (const s of list) {
      const host = startFakeModule(MODULE.module, { slide: s.slide, config: s.config, params: s.ref.params ?? {} });
      expect(host.errors, s.slide.id).toEqual([]);
      expect(host.state(cfg.names.cursor), s.slide.id).toMatchObject({ x: 459, y: 459 });
      expect(host.controls?.opts.layout, s.slide.id).toBe('dpad');
      for (const o of host.ctx.all(/^&/)) {
        const m = host.state(`*${o.name.slice(1)}`);
        expect([host.state(o).x, host.state(o).y, m.visible], `${s.slide.id}: ${o.name}`).toEqual([m.x, m.y, false]);
      }
      host.dispose();
    }
  });

  it('BOT no falso vai até a #1 e confirma dentro do tempo em TODAS; parado morre por tempo em 5,0 s', () => {
    for (const s of list) {
      const opts = { config: s.config, params: s.ref.params ?? {} };
      const r = playBot({ slide: s.slide }, opts);
      expect(r.errors, s.slide.id).toEqual([]);
      expect([s.slide.id, r.planned, r.outcome], s.slide.id).toEqual([s.slide.id, true, 'win']);
      expect(r.time, s.slide.id).toBeLessThan(4.8);
      const idle = startFakeModule(MODULE.module, { slide: s.slide, ...opts });
      idle.runUntil(() => idle.ended, 6);
      expect(idle.outcome, s.slide.id).toBe('lose');
      expect(
        idle.logs.some((l) => l.includes('morte (timeout)')),
        s.slide.id,
      ).toBe(true);
      expect(Math.abs(idle.time - 5), s.slide.id).toBeLessThanOrEqual(FRAME + 1e-9);
    }
  }, 60_000);
});
