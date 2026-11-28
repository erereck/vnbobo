/**
 * BIRD contra os slides REAIS do SUB (G4; pulado sem `local/` — CLAUDE.md #2/#3: nada daqui vai para
 * fixture). Lê o projeto IMPORTADO na hora (outros agentes reimportam): o slide do desafio `bird`, a
 * declaração do módulo e os slides 574–577/619–623 (DECISOES #18c). Critérios: `docs/PLANO_F2.md` §G4.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SectionFile, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { BIRD_DEFAULTS } from '../src/bird/config.ts';
import { MODULE, birdLayout } from '../src/bird/index.ts';
import { pairGap, pairRects } from '../src/bird/sim.ts';
import { readConfig } from '../src/index.ts';
import { startFakeModule } from '../src/testing/index.ts';
import { playBot } from './bird-support.ts';
import { LOCAL_PROJECTS, hasLocalProject, localModuleDecl, readLocalProject } from './support/real.ts';

const HAS = hasLocalProject('subteste');
/**
 * Leitura dos 44 MB de seções do SUB: UMA vez por arquivo de teste (na 1ª chamada). Com dezenas de agentes
 * rodando ao mesmo tempo, ler tudo de novo a cada teste estourava os 5 s padrão do vitest (medido 13/10:
 * 5,7 s num teste que só confere o `challenge`) — daí o cache e o tempo explícito dos testes que leem.
 */
const READ_MS = 120_000;
let cachedBirdSlides: Slide[] | null = null;
const sectionCache = new Map<string, SectionFile>();

function section(file: string): SectionFile {
  let sec = sectionCache.get(file);
  if (!sec) {
    sec = JSON.parse(readFileSync(join(LOCAL_PROJECTS, 'subteste', file), 'utf8')) as SectionFile;
    sectionCache.set(file, sec);
  }
  return sec;
}

/** Slides que rodam o Bird (`module` ou `challenge.module` = o ID declarado com `builtin:bird`). */
function birdSlides(): Slide[] {
  if (cachedBirdSlides) return cachedBirdSlides;
  const p = readLocalProject('subteste');
  const ids = new Set((p.modules ?? []).filter((m) => m.entry === 'builtin:bird').map((m) => m.id));
  const out: Slide[] = [];
  for (const ch of p.chapters)
    for (const s of ch.sections)
      for (const slide of section(s.file).slides) {
        const m = slide.module?.module ?? slide.challenge?.module;
        if (m && ids.has(m)) out.push(slide);
      }
  cachedBirdSlides = out;
  return out;
}

/** Slide do ep2 pela POSIÇÃO 1-based contando ocultos (a numeração do VBA), pelo mesmo cache de seções. */
function ep2Slide(pos: number): Slide {
  const ch = readLocalProject('subteste').chapters.find((c) => c.id === 'ep2');
  const ent = ch?.sections.flatMap((s) => s.slides.map((id) => ({ id, file: s.file })))[pos - 1];
  const slide = ent ? section(ent.file).slides.find((s) => s.id === ent.id) : undefined;
  if (!slide) throw new Error(`ep2 #${pos} não existe no projeto importado`);
  return slide;
}

function realConfig(): Record<string, never> {
  return (localModuleDecl('subteste', 'bird')?.config ?? {}) as Record<string, never>;
}

describe.skipIf(!HAS)('bird: slides reais do SUB', () => {
  it(
    'o desafio do ep2 (573) roda o bird e tem os objetos e a geometria do VBA',
    () => {
      const slides = birdSlides();
      expect(slides.length).toBeGreaterThanOrEqual(1);
      for (const slide of slides) {
        const host = startFakeModule(MODULE.module, { slide, config: realConfig(), seed: 1 });
        const { layout, objects } = birdLayout(host.ctx, BIRD_DEFAULTS);
        expect(objects.hitbox, `${slide.id}: Coll`).not.toBeNull();
        expect(objects.score, `${slide.id}: Pontos`).not.toBeNull();
        expect(objects.death, `${slide.id}: 4`).not.toBeNull();
        // o placar É o botão de pausa do slide (`CLICK MACRO Pause`): o dedo em cima dele não guia (`pauseGuardPt`)
        expect(objects.pause?.id, `${slide.id}: pausa`).toBe(objects.score?.id);
        const pauseObj = slide.objects.find((x) => x.id === objects.pause?.id);
        expect(pauseObj?.on?.click?.map((a) => a.do)).toEqual(['pause']);
        // `Coll.Top = Bird.Top + (Bird.Height - Coll.Height)`: a caixa do slide já está presa embaixo
        expect(layout.hitbox.dy).toBeCloseTo(layout.sub.h - layout.hitbox.h, 2);
        // o molde nasce FORA da tela, à direita (`.Left = Ad.Shapes("Cano").Left`)
        expect(layout.pipe.x).toBeGreaterThanOrEqual(layout.stage.w);
        // nos dois extremos do sorteio, o vão fica no palco, cabe a caixa e a moeda está dentro dele
        const [a, b] = BIRD_DEFAULTS.topRange as [number, number];
        for (const top of [a, b]) {
          const gap = pairGap({ x: 0, y: top }, layout);
          const coin = pairRects({ x: 0, y: top }, layout).coin;
          expect(gap.top).toBeGreaterThanOrEqual(0);
          expect(gap.bottom).toBeLessThanOrEqual(layout.stage.h);
          expect(gap.bottom - gap.top).toBeGreaterThan(layout.hitbox.h);
          expect(coin.y).toBeGreaterThanOrEqual(gap.top);
          expect(coin.y + coin.h).toBeLessThanOrEqual(gap.bottom);
        }
        // com o submarino INTEIRO no palco, a caixa de colisão cabe nos vãos dos dois extremos
        const lo = layout.hitbox.dy;
        const hi = layout.stage.h - layout.sub.h + layout.hitbox.dy;
        for (const top of [a, b]) {
          const gap = pairGap({ x: 0, y: top }, layout);
          expect(Math.max(lo, gap.top) <= Math.min(hi, gap.bottom - layout.hitbox.h), `topo ${top}`).toBe(true);
        }
        // começa como o SetarBird: placar "0" (o arquivo foi salvo com "30") e o overlay oculto
        expect(host.state(objects.score as never).text).toBe('0');
        expect(host.state(objects.death as never).visible).toBe(false);
        host.dispose();
      }
    },
    READ_MS,
  );

  it(
    'o desafio aplica o resultado pelas ações (vitória segue, derrota vai ao game over, checkpoint antes)',
    () => {
      for (const slide of birdSlides()) {
        const ch = slide.challenge;
        expect(ch?.onWin?.length, `${slide.id}: onWin`).toBeGreaterThan(0);
        expect(ch?.onLose?.length, `${slide.id}: onLose`).toBeGreaterThan(0);
        expect(ch?.checkpoint, `${slide.id}: checkpoint`).toBeDefined();
      }
    },
    READ_MS,
  );

  it(
    'config do perfil: só chaves conhecidas, com o tipo certo (nenhum aviso), e os números do VBA',
    () => {
      const r = readConfig(realConfig(), BIRD_DEFAULTS);
      expect(r.warnings).toEqual([]);
      expect(r.config.goal).toBe(30);
      expect(r.config.spawnEveryS).toBe(2.25);
      expect(r.config.speed).toBe(150);
    },
    READ_MS,
  );

  it(
    'bot no falso vence o slide REAL em 100/100 sementes (dedo a 400 pt/s); parado perde',
    () => {
      const [slide] = birdSlides();
      if (!slide) throw new Error('sem slide do bird');
      const probe = startFakeModule(MODULE.module, { slide, seed: 1 });
      const { layout } = birdLayout(probe.ctx, BIRD_DEFAULTS);
      probe.dispose();
      for (let seed = 1; seed <= 100; seed++) {
        const host = startFakeModule(MODULE.module, { slide, config: realConfig(), seed });
        playBot(host, layout, { touch: true, maxSpeed: 400, step: 1 / 30 });
        expect(host.outcome, `semente ${seed}`).toBe('win');
        expect(host.state('Pontos').text).toBe('30');
        expect(host.errors).toEqual([]);
      }
      const idle = startFakeModule(MODULE.module, { slide, config: realConfig(), seed: 1 });
      idle.pointer(900, layout.sub.y + layout.sub.h / 2, false, false);
      expect(idle.runUntil(() => idle.state('4').visible, 120, 1 / 30)).toBe(true);
    },
    READ_MS,
  );

  it(
    'DECISOES #18c: tocar no submarino dos slides 574–577 e 619–623 não tem ação (não reinicia o Bird)',
    () => {
      for (const pos of [574, 575, 576, 577, 619, 620, 621, 622, 623]) {
        const slide = ep2Slide(pos);
        const subs = slide.objects.filter((o) => o.name === 'Sub');
        expect(subs.length, `ep2 #${pos}: Sub`).toBe(1);
        for (const s of subs) expect(s.on?.click, `ep2 #${pos} (${slide.id})`).toBeUndefined();
      }
      // e o 572 continua começando o Bird pelo submarino (o `SetarBird` de verdade)
      const start = ep2Slide(572);
      const go = start.objects.find((o) => o.name === 'Sub')?.on?.click?.[0];
      expect(go).toMatchObject({ do: 'goto', slide: birdSlides()[0]?.id });
    },
    READ_MS,
  );
});
