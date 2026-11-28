/**
 * CIRURGIA do Salve (`Core.Gameplay`): cursor conduzido pelo direcional (no toque, direcional virtual —
 * DECISOES #8: `showControls(ctx, 'dpadConfirm')`; no PC, setas/WASD), passar por cima de uma opção a
 * seleciona (destaque `highlight(selectedColor)`, a mesma linguagem visual das escolhas), confirmar
 * (Enter/Espaço/Z/E, botão OK, CLIQUE do mouse — o `vbKeyLButton` do `Confirmar`) na certa (`#1`)
 * vence; na errada, tempo esgotado ou obstáculo `&N` = morte → `go.lose()` (o perfil leva ao slide de
 * morte e de lá ao checkpoint). O mouse NÃO move o cursor (como no original) e o toque no palco não
 * confirma (só o OK do direcional — evita confirmar sem querer no celular). Dono: G6 (`docs/PLANO_F2.md`).
 *
 * Simulação em `sim.ts` (pura); aqui só a ligação com os objetos do slide, pelo NOME (`config.names`):
 * `Cursor` (exigido), opções `#1`/`#0` (exigida ao menos uma `#1`), obstáculos `&N` com o marcador
 * `*N` (posição inicial; fica oculto) e a barra `Morte` — que o módulo NÃO toca: ela encolhe pela
 * animação de saída de 5 s do próprio slide (DECISOES #19: a mesma animação, no mesmo objeto), no mesmo
 * relógio de jogo que o tempo do módulo (os dois começam na entrada do slide; a pausa congela os dois).
 * No fim (vitória, morte ou saída do slide) a seta some (`exit`): a pose desfeita pelo hospedeiro a mostraria
 * na posição SALVA (em cima da resposta certa) durante a transição de saída.
 */
import type { ModuleContext, ObjectApi } from '@vnbobo/runtime/core';
import { configFor } from '../kit/config.ts';
import { defineGame, type GameController } from '../kit/define.ts';
import { ACTION, showControls } from '../kit/input.ts';
import { MissingObjectsError, requireObjects } from '../kit/sprites.ts';
import type { BuiltinModule } from '../types.ts';
import { SURGERY_DEFAULTS, type SurgeryConfig } from './config.ts';
import {
  createSurgery,
  selectRight,
  stepSurgery,
  surgeryRules,
  type SurgeryOption,
  type SurgerySetup,
  type SurgeryWorld,
} from './sim.ts';

export interface SurgeryObjects {
  cursor: ObjectApi;
  /** Na mesma ordem de `setup.options` (a ordem do slide). */
  options: ObjectApi[];
  /** Na mesma ordem de `setup.obstacles`. */
  obstacles: ObjectApi[];
  /** Marcadores `*N` encontrados (escondidos na partida). */
  markers: ObjectApi[];
  timer: ObjectApi | null;
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Lê a geometria do slide (caixas BASE, antes de o módulo mexer) e os objetos. Lança
 * `MissingObjectsError` sem `Cursor` ou sem opção certa. `warn` recebe o que falta mas não impede.
 */
export function readSurgerySetup(
  ctx: ModuleContext,
  cfg: SurgeryConfig,
  warn: (message: string) => void = () => undefined,
): { setup: SurgerySetup; objects: SurgeryObjects } {
  const n = cfg.names;
  const cur = requireObjects(ctx, 'surgery', [n.cursor])[n.cursor] as ObjectApi;
  const options = ctx.all(new RegExp(`^(?:${escapeRe(n.right)}|${escapeRe(n.wrong)})$`));
  const opts: SurgeryOption[] = options.map((o) => ({ box: o.bounds(), right: o.name === n.right }));
  if (!opts.some((o) => o.right)) throw new MissingObjectsError('surgery', [n.right]);
  const obstacles: ObjectApi[] = [];
  const markers: ObjectApi[] = [];
  const obs: SurgerySetup['obstacles'][number][] = [];
  for (const o of ctx.all(new RegExp(`^${escapeRe(n.obstaclePrefix)}`))) {
    const markerName = n.obstacleStartPrefix + o.name.slice(n.obstaclePrefix.length);
    const marker = ctx.find(markerName);
    if (!marker) warn(`surgery: obstáculo "${o.name}" sem o marcador "${markerName}" (começa onde está)`);
    else markers.push(marker);
    const b = o.bounds();
    const start = marker ? marker.bounds() : b;
    obstacles.push(o);
    obs.push({ box: { x: start.x, y: start.y, w: b.w, h: b.h }, dir0: o.text.trim() === '>' ? 1 : -1 });
  }
  const timer = ctx.find(n.timer);
  if (!timer) warn(`surgery: o slide não tem a barra "${n.timer}" (segue sem)`);
  const cb = cur.bounds();
  return {
    setup: {
      stage: { ...ctx.stage },
      cursor: { x: cfg.cursorStart.x, y: cfg.cursorStart.y, w: cb.w, h: cb.h },
      options: opts,
      obstacles: obs,
    },
    objects: { cursor: cur, options, obstacles, markers, timer },
  };
}

/** Clique do MOUSE neste quadro (o toque no palco não confirma — só o OK do direcional). */
function mouseClicked(ctx: ModuleContext): boolean {
  return ctx.input.taps().length > 0 && ctx.input.pointer()?.touch !== true;
}

function createSurgeryRun(ctx: ModuleContext): GameController {
  const { config: cfg, variant } = configFor(ctx, SURGERY_DEFAULTS);
  const warn = (m: string): void => ctx.log(m);
  const rules = surgeryRules(cfg, ctx.params, warn);
  const { setup, objects: o } = readSurgerySetup(ctx, cfg, warn);
  if (variant === 'original') ctx.log('surgery: variante original (a cirurgia não tem diferença de balanceamento)');
  let world: SurgeryWorld = createSurgery(setup);

  // estado inicial (o começo do `Core.Gameplay`): cursor em 459,459; obstáculos no `*N`; marcadores ocultos
  for (const m of o.markers) m.visible = false;
  o.obstacles.forEach((obj, i) => {
    const b = world.obstacles[i]?.box;
    if (!b) return;
    obj.x = b.x;
    obj.y = b.y;
  });
  let shownX = Number.NaN;
  let shownY = Number.NaN;
  let shownSel = -1;
  const render = (): void => {
    if (world.cursor.x !== shownX) o.cursor.x = shownX = world.cursor.x;
    if (world.cursor.y !== shownY) o.cursor.y = shownY = world.cursor.y;
    world.obstacles.forEach((ob, i) => {
      const obj = o.obstacles[i];
      if (obj && obj.x !== ob.box.x) obj.x = ob.box.x;
    });
    if (world.selected !== shownSel) {
      o.options[shownSel]?.highlight(null);
      o.options[world.selected]?.highlight(cfg.selectedColor);
      shownSel = world.selected;
    }
  };
  render();
  showControls(ctx, 'dpadConfirm');
  let hinted = false;
  ctx.log(
    `surgery: começou (${world.options.length} opções, ${world.obstacles.length} obstáculos, ${rules.timeLimitMs} ms)`,
  );

  return {
    tick(dt) {
      const ignoredBefore = world.ignoredConfirms;
      world = stepSurgery(
        world,
        {
          dx: ctx.input.axis('horizontal'),
          dy: ctx.input.axis('vertical'),
          confirm: ctx.input.pressed(ACTION.confirm) || mouseClicked(ctx),
        },
        dt,
        rules,
      );
      render();
      if (world.ignoredConfirms > ignoredBefore && !hinted) {
        hinted = true;
        if (cfg.noSelectionHint) ctx.ui.toast(cfg.noSelectionHint);
      }
      if (world.outcome === 'win') {
        ctx.log(`surgery: certa em ${world.t.toFixed(3)} s`);
        ctx.go.win();
      } else if (world.outcome === 'lose') {
        ctx.log(`surgery: morte (${world.cause ?? '?'}) em ${world.t.toFixed(3)} s`);
        ctx.go.lose();
      }
    },
    devWin() {
      world = selectRight(world);
      render();
    },
    exit() {
      // Fim (resultado ou slide saindo): a SETA some. O hospedeiro desfaz a pose na limpeza, ANTES da transição
      // de saída (esmaecer de 0,25–1 s), e a seta voltaria para a posição SALVA no arquivo — em cima da CERTA
      // nas 13 cirurgias (medido no Edge: 388 pt de salto, ~1 s na tela ao morrer na errada). A visibilidade não
      // é desfeita (cada entrada no slide monta a cena de novo). Pedido 6 (arquiteto): manter a pose até o slide
      // sair; com ele, este esconder pode sair.
      o.cursor.visible = false;
    },
  };
}

export const MODULE: BuiltinModule = {
  name: 'surgery',
  title: 'Cirurgia',
  // `ready` (13/10/2026): critérios da G6 medidos no falso (13 cirurgias reais) e no Edge (Android 800×360
  // com toques reais no direcional + PC teclado/mouse) — `packages/modules/CONTRACT.md` § G6.
  status: 'ready',
  owner: 'G6',
  module: defineGame({ id: 'surgery', title: 'Cirurgia', create: createSurgeryRun }),
};
