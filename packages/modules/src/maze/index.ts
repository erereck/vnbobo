/**
 * LABIRINTO com avatar arrastado (DECISOES #8: volta ao início se sair do caminho), portais, chaves e
 * encontros aleatórios → batalha e volta (DECISOES #18d: com opção de reduzir encontros). Dono: G2
 * (`docs/PLANO_F2.md`; contrato com o perfil na seção G2 do `CONTRACT.md`).
 *
 * Um slide = uma sala; o módulo roda em cada sala e NÃO navega. Resultados:
 * - `win` = saiu pela saída (`TP FINAL`/`Porta`) — também o `devWin` e o PULAR do cartão;
 * - `portal-<N>_<M>` (portal `"N.M"`, `outcomeName`) = entrou no portal de OUTRA sala (o módulo já gravou
 *   `vars.spawn = M`); o perfil leva à sala `N` (`goto`);
 * - `encounter-<batalha>` = encontro (o módulo já gravou o encontro usado e o ponto de volta); o perfil
 *   CHAMA a batalha (`call`), cuja vitória faz `return` — o módulo, ao recomeçar na sala, põe o avatar
 *   onde ele estava.
 *
 * Toque/mouse: o arrasto começa no avatar (ou logo abaixo do pino) e é RELATIVO (o avatar não salta).
 * Soltar o dedo/botão com um portal/saída ao alcance (destacado) entra. Teclas de `config.resetActions`
 * (`confirm` = Espaço/Enter/E/Z — o Espaço do VBA — e `cancel` = Backspace/X) = volta ao início. No PC,
 * opção `mouseFollow` = seguir o mouse sem botão (como o original). No TOQUE, corredores mais finos que `touchMinPathPt` engordam no eixo fino (ajuda para o dedo; mouse exato).
 * No TOQUE, um salto do dedo maior que `touchJumpPt` num quadro é OUTRO dedo (um 2º dedo encostado durante o
 * arrasto): o avatar fica onde está e o arrasto recomeça num novo toque (não volta ao início, não salta).
 */
import type { JsonValue } from '@vnbobo/format';
import type { ObjectApi } from '@vnbobo/runtime/core';
import { center, type Point } from '../kit/collide.ts';
import { configFor } from '../kit/config.ts';
import { defineGame } from '../kit/define.ts';
import { createDrag } from '../kit/input.ts';
import { chance } from '../kit/rng.ts';
import { MissingObjectsError, requireObjects } from '../kit/sprites.ts';
import type { BuiltinModule } from '../types.ts';
import { MAZE_DEFAULTS } from './config.ts';
import { itemOf, readMazeParams, readRoom, safeBoxes, spawnPoint } from './room.ts';
import {
  armChance,
  avatarPlacement,
  grabZone,
  outcomeName,
  pickBattle,
  positiveInt,
  readReturnPoint,
  stringList,
  thicken,
  writeReturnPoint,
} from './rules.ts';
import { MazeSim, reachKeyOfExit, reachKeyOfPortal, type MazeEvent } from './sim.ts';

export const MODULE: BuiltinModule = {
  name: 'maze',
  title: 'Labirinto',
  status: 'ready',
  owner: 'G2',
  options: [
    {
      key: 'encounters',
      label: 'Menos encontros no labirinto',
      kind: 'toggle',
      on: 'reduced',
      help: 'Batalhas aleatórias dos labirintos aparecem menos; as fixas continuam.',
    },
  ],
  module: defineGame({
    id: 'maze',
    title: 'Labirinto',
    create(ctx) {
      const { config } = configFor(ctx, MAZE_DEFAULTS);
      const log = (m: string): void => ctx.log(`maze: ${m}`);
      const params = readMazeParams(ctx.params, log);
      const names = config.names;
      const v = config.vars;
      const req = requireObjects(ctx, 'maze', [names.avatar, names.pin]);
      const avatar = req[names.avatar] as ObjectApi;
      const pin = req[names.pin] as ObjectApi;
      const room = readRoom(ctx, names, new Set(params.ignore ?? []));
      if (!room.safe.length) throw new MissingObjectsError('maze', [names.safe]);
      if (!room.spawns.size) throw new MissingObjectsError('maze', [`${names.spawnPrefix}1`]);

      // --- chaves (estado da série: IDs das pegas) ---
      const taken = new Set(stringList(ctx.vars.get(v.keys)));
      for (const k of room.keys) if (taken.has(k.id)) k.visible = false;
      const keyTotal = params.keys ?? 0;
      const allKeys = (): boolean => keyTotal > 0 && taken.size >= keyTotal;
      if (allKeys()) for (const f of room.finals) f.visible = true;

      // --- volta da batalha (o ponto exato onde o encontro aconteceu) ---
      // Só vale um ponto de encontro DESTA sala que está entre os usados (o módulo grava os dois juntos). Um
      // ponto VELHO — batalha abandonada sem `return` (saiu para o título e recomeçou o capítulo, que zera
      // `used`) — não põe o avatar no lugar do encontro antigo numa entrada NOVA (no VBA, `VoltouDeBatalha` só
      // ligava em `RetornarLabirinto`); a entrada do labirinto também o apaga (bloco "Para a G8", itens 2–3).
      let used = stringList(ctx.vars.get(v.used));
      const ret = readReturnPoint(ctx.vars.get(v.returnPoint));
      const back = ret && used.includes(ret.id) && room.encounters.some((e) => e.id === ret.id) ? ret : null;
      if (ret) ctx.vars.set(v.returnPoint, []);

      // --- encontros: usados não armam; na sala sorteada (ep2) rearmam a cada visita nova ---
      const here = new Set(room.encounters.map((e) => e.id));
      if (!back && params.variant === 'random' && used.some((id) => here.has(id))) {
        used = used.filter((id) => !here.has(id));
        ctx.vars.set(v.used, used);
      }
      const battles = params.encounters ?? config.battles;
      const p = armChance(
        params.encounterChance ?? config.encounterChance,
        config.encounters === 'reduced',
        config.reducedEncounterChance,
      );
      let armed = room.encounters.filter((e) => e.visible && !used.includes(e.id) && chance(ctx.rand, p));
      if (armed.length && !battles.length) {
        log('sala com encontros, mas sem batalhas (params.encounters / config.battles): encontros desligados');
        armed = [];
      }

      // --- início e simulação ---
      const spawnN = params.spawn ?? (params.variant === 'random' ? 1 : (positiveInt(ctx.vars.get(v.spawn)) ?? 1));
      const start = spawnPoint(room, spawnN, log) as Point;
      /** Caixas seguras do ponteiro atual: exatas (mouse) ou com espessura mínima (toque). */
      let touchMode = false;
      const safeFor = (touch: boolean) =>
        touch && config.touchMinPathPt > 0
          ? safeBoxes(room).map((r) => thicken(r, config.touchMinPathPt))
          : safeBoxes(room);
      const sim = new MazeSim(
        {
          safe: safeFor(false),
          portals: room.portals.filter((x) => x.obj.visible).map((x) => x.portal),
          exits: room.exits.filter((o) => o.visible).map(itemOf),
          keys: room.keys.filter((o) => o.visible).map(itemOf),
          encounters: armed.map(itemOf),
        },
        { start, pos: back ? { x: back.x, y: back.y } : start, stepPt: config.sweepStepPt },
      );
      const targets = new Map<string, ObjectApi>();
      for (const x of room.portals) targets.set(reachKeyOfPortal(x.portal), x.obj);
      for (const o of room.exits) targets.set(reachKeyOfExit(itemOf(o)), o);
      const keyById = new Map(room.keys.map((k) => [k.id, k]));

      let placed: Point | null = null;
      const place = (): void => {
        const hot = sim.pos;
        if (placed && placed.x === hot.x && placed.y === hot.y) return;
        placed = { ...hot };
        const at = avatarPlacement(hot, pin, avatar);
        pin.x = at.pin.x;
        pin.y = at.pin.y;
        avatar.x = at.avatar.x;
        avatar.y = at.avatar.y;
      };
      place();

      const drag = createDrag(ctx, {
        startIn: () => grabZone(sim.pos, pin.bounds(), avatar.bounds(), config.grabMarginPt, config.handleBelowPt),
        hover: config.mouseFollow,
      });
      let grab: Point = { x: 0, y: 0 };
      /** Dedo/mouse no quadro anterior do arrasto (para o salto do toque — `config.touchJumpPt`). */
      let finger: Point = { x: 0, y: 0 };
      let wasActive = false;
      let done = false;

      const finish = (outcome: string): void => {
        if (done) return;
        done = true;
        ctx.go.end(outcome);
      };
      const stopDrag = (): void => {
        drag.cancel();
        wasActive = false;
      };
      const setVar = (name: string, value: JsonValue): void => ctx.vars.set(name, value);

      /** Liga os eventos da simulação aos objetos, variáveis e resultados. */
      const handle = (events: readonly MazeEvent[]): void => {
        for (const e of events) {
          if (done) return;
          switch (e.type) {
            case 'reset':
              stopDrag();
              break;
            case 'reach':
              targets.get(e.target)?.highlight(e.on ? config.reachColor : null);
              break;
            case 'key': {
              const k = keyById.get(e.id);
              if (k) k.visible = false;
              taken.add(e.id);
              setVar(v.keys, [...taken]);
              if (keyTotal > 0) {
                const n = Math.min(taken.size, keyTotal);
                ctx.ui.toast(
                  allKeys() ? `Chave ${n} de ${keyTotal}: o caminho final apareceu!` : `Chave ${n} de ${keyTotal}`,
                );
              }
              if (allKeys() && room.finals.some((f) => !f.visible)) {
                for (const f of room.finals) f.visible = true;
                sim.setSafe(safeFor(touchMode));
              }
              break;
            }
            case 'encounter': {
              used = [...used.filter((id) => id !== e.id), e.id];
              setVar(v.used, used);
              setVar(v.returnPoint, writeReturnPoint(e.id, e.at));
              finish(outcomeName('encounter', pickBattle(ctx.rand, battles, config.battleChoice)));
              return;
            }
            case 'portal': {
              const to = e.portal;
              if (params.room !== null && to.room === params.room) {
                // portal para a própria sala: teleporte (o VBA ia ao mesmo slide com `ActTp = M`)
                const pt = room.spawns.get(to.spawn);
                if (!pt) {
                  log(`portal ${to.name}: a sala não tem $${to.spawn}`);
                  break;
                }
                setVar(v.spawn, to.spawn);
                handle(sim.teleport(center(pt.bounds())));
                stopDrag();
                break;
              }
              setVar(v.spawn, to.spawn);
              finish(outcomeName('portal', to.name));
              return;
            }
            case 'exit':
              finish('win');
              return;
          }
        }
      };

      return {
        tick() {
          if (done) return;
          if (config.resetActions.some((a) => ctx.input.pressed(a))) {
            handle(sim.reset());
            place();
            return;
          }
          const st = drag.update();
          const jump =
            st.active &&
            wasActive &&
            st.touch &&
            config.touchJumpPt > 0 &&
            Math.hypot(st.x - finger.x, st.y - finger.y) > config.touchJumpPt;
          if (jump) {
            // OUTRO dedo (o runtime passou o gesto ao dedo mais novo sem soltar o anterior): não é arrasto — o
            // avatar fica onde está (sem salto, sem voltar ao início) e o arrasto recomeça num novo toque
            log('toque: salto do dedo (outro dedo?) — arrasto encerrado, o avatar fica onde está');
            stopDrag();
          } else if (st.active) {
            if (!wasActive) grab = { x: sim.pos.x - st.x, y: sim.pos.y - st.y };
            if (st.touch !== touchMode) {
              touchMode = st.touch;
              sim.setSafe(safeFor(touchMode));
            }
            wasActive = true;
            finger = { x: st.x, y: st.y };
            handle(sim.move({ x: st.x + grab.x, y: st.y + grab.y }));
          } else wasActive = false;
          if (!done && (st.ended || ctx.input.taps().length > 0)) {
            const act = sim.release();
            if (act) handle([act]);
          }
          if (!done) place();
        },
      };
    },
  }),
};
