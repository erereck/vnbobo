/**
 * CIRURGIA do Salve — testes da G6 (dona deste arquivo): a simulação PURA (`sim.ts`), o planejador do
 * bot (`bot.ts`) e a ligação com os objetos (`index.ts`) no hospedeiro FALSO, com slides SINTÉTICOS.
 * Os slides reais ficam em `surgery-real.test.ts` (`skipIf`). Critérios: `docs/PLANO_F2.md` §G6.
 */
import { describe, expect, it } from 'vitest';
import { modulesForProject, readConfig, seededRand } from '../src/index.ts';
import { onRightOption, planSurgery } from '../src/surgery/bot.ts';
import { SURGERY_DEFAULTS } from '../src/surgery/config.ts';
import { MODULE } from '../src/surgery/index.ts';
import {
  createSurgery,
  noSelectionRule,
  obstacleAt,
  selectRight,
  stepSurgery,
  surgeryRules,
  timeLeft,
  type SurgeryInput,
  type SurgeryRules,
  type SurgerySetup,
  type SurgeryWorld,
} from '../src/surgery/sim.ts';
import { startFakeModule } from '../src/testing/index.ts';
import { ONE_OBSTACLE, playBot, randomObjects, rulesFor, syntheticObjects, worldOf } from './surgery-support.ts';

const FRAME = 1 / 60;
const RULES: SurgeryRules = surgeryRules(SURGERY_DEFAULTS);
const IDLE: SurgeryInput = { dx: 0, dy: 0, confirm: false };

/** Mundo sintético puro: cursor 40×48 em (459, 459), certa em cima à esquerda, erradas à direita/embaixo. */
function setup(extra: Partial<SurgerySetup> = {}): SurgerySetup {
  return {
    stage: { w: 960, h: 540 },
    cursor: { x: 459, y: 459, w: 40, h: 48 },
    options: [
      { box: { x: 60, y: 100, w: 260, h: 60 }, right: true },
      { box: { x: 640, y: 100, w: 260, h: 60 }, right: false },
      { box: { x: 60, y: 380, w: 260, h: 60 }, right: false },
    ],
    obstacles: [],
    ...extra,
  };
}

/** Avança `seconds` com a mesma entrada (confirm só no 1º quadro, se pedido). */
function run(w: SurgeryWorld, input: SurgeryInput, seconds: number, rules = RULES, dt = FRAME): SurgeryWorld {
  let cur = w;
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n && cur.outcome === 'playing'; i++)
    cur = stepSurgery(cur, i === 0 ? input : { ...input, confirm: false }, dt, rules);
  return cur;
}

describe('surgery — simulação pura', () => {
  it('números do VBA nos padrões (Speed 200, MorSpd 200, Wait 1 e 5 s, 459/459, RGB(0,122,229))', () => {
    expect(SURGERY_DEFAULTS).toMatchObject({
      timeLimitMs: 5000,
      cursorSpeed: 200,
      obstacleSpeed: 200,
      obstacleFlipMs: 1000,
      confirmWithoutSelection: 'ignore',
      cursorStart: { x: 459, y: 459 },
      selectedColor: '#007AE5',
    });
  });

  it('cursor anda cursorSpeed por eixo (diagonal nos dois, teclas opostas se anulam) e fica preso no palco', () => {
    const w0 = createSurgery(setup());
    const r1 = run(w0, { dx: 1, dy: 0, confirm: false }, 1);
    expect(r1.cursor.x).toBeCloseTo(659, 6);
    expect(r1.cursor.y).toBe(459);
    const diag = run(w0, { dx: -1, dy: -1, confirm: false }, 0.5);
    expect(diag.cursor.x).toBeCloseTo(359, 6);
    expect(diag.cursor.y).toBeCloseTo(359, 6);
    expect(run(w0, { dx: 0, dy: 0, confirm: false }, 0.5).cursor).toEqual(w0.cursor);
    // preso: 4,9 s para a esquerda/baixo (antes do tempo acabar) → x = 0, y = 540 − h
    const stuck = run(w0, { dx: -1, dy: 1, confirm: false }, 4.9);
    expect(stuck.outcome).toBe('playing');
    expect(stuck.cursor.x).toBe(0);
    expect(stuck.cursor.y).toBe(540 - 48);
    const up = run(w0, { dx: 1, dy: -1, confirm: false }, 4.9);
    expect(up.cursor.x).toBe(960 - 40);
    expect(up.cursor.y).toBe(0);
  });

  it('passar por cima seleciona; a seleção PERSISTE ao sair; a última sobreposta (ordem do slide) vence', () => {
    let w = createSurgery(setup());
    expect(w.selected).toBe(-1);
    // sobe até a errada de baixo? não: vai para a esquerda na altura da errada B (y 380–440)
    w = { ...w, cursor: { ...w.cursor, x: 330, y: 400 } };
    w = stepSurgery(w, { dx: -1, dy: 0, confirm: false }, 0.1, RULES); // x 310 → entra em B (60..320)
    expect(w.selected).toBe(2);
    w = run(w, { dx: 1, dy: 0, confirm: false }, 0.5); // sai de cima
    expect(w.selected).toBe(2);
    // duas sobrepostas ao mesmo tempo: a última na ordem
    const two = createSurgery(
      setup({
        options: [
          { box: { x: 400, y: 440, w: 100, h: 40 }, right: true },
          { box: { x: 450, y: 470, w: 100, h: 40 }, right: false },
        ],
      }),
    );
    expect(stepSurgery(two, IDLE, FRAME, RULES).selected).toBe(1);
  });

  it('confirmar na #1 vence; na #0 morre', () => {
    const onRight = { ...createSurgery(setup()), cursor: { x: 100, y: 110, w: 40, h: 48 } };
    const win = stepSurgery(onRight, { dx: 0, dy: 0, confirm: true }, FRAME, RULES);
    expect([win.outcome, win.cause]).toEqual(['win', 'right']);
    const onWrong = { ...createSurgery(setup()), cursor: { x: 700, y: 110, w: 40, h: 48 } };
    const lose = stepSurgery(onWrong, { dx: 0, dy: 0, confirm: true }, FRAME, RULES);
    expect([lose.outcome, lose.cause]).toEqual(['lose', 'wrong']);
    // a seleção persistida vale mesmo longe da opção (como no VBA)
    const away = run(onRight, { dx: 1, dy: 1, confirm: false }, 1);
    expect(away.selected).toBe(0);
    expect(stepSurgery(away, { dx: 0, dy: 0, confirm: true }, FRAME, RULES).outcome).toBe('win');
  });

  it('confirmar SEM seleção não trava nem morre (índice −1 corrigido); `lose` opcional; `crash` vira `ignore`', () => {
    const w0 = createSurgery(setup());
    const w1 = stepSurgery(w0, { dx: 0, dy: 0, confirm: true }, FRAME, RULES);
    expect(w1.outcome).toBe('playing');
    expect(w1.ignoredConfirms).toBe(1);
    // depois disso o jogo segue normalmente (o laço do VBA morria aqui)
    expect(run(w1, { dx: 1, dy: 0, confirm: false }, 1).cursor.x).toBeCloseTo(459 + 200, 6);
    expect(noSelectionRule('ignore')).toEqual({ rule: 'ignore', warning: null });
    expect(noSelectionRule('lose')).toEqual({ rule: 'lose', warning: null });
    const crash = noSelectionRule('crash');
    expect(crash.rule).toBe('ignore');
    expect(crash.warning).toMatch(/crash.*DECISOES #10/);
    const lose = stepSurgery(w0, { dx: 0, dy: 0, confirm: true }, FRAME, { ...RULES, confirmWithoutSelection: 'lose' });
    expect([lose.outcome, lose.cause]).toEqual(['lose', 'noSelection']);
  });

  it('a variante `original` do perfil (`crash`) NÃO reproduz o travamento: lida como `ignore` com aviso', () => {
    const profile = {
      timeLimitMs: 5000,
      cursorSpeed: 200,
      obstacleSpeed: 200,
      obstacleFlipMs: 1000,
      confirmWithoutSelection: 'ignore',
      original: { confirmWithoutSelection: 'crash' },
    };
    const fixed = readConfig(profile, SURGERY_DEFAULTS);
    expect(fixed.warnings).toEqual([]);
    expect(surgeryRules(fixed.config).confirmWithoutSelection).toBe('ignore');
    const orig = readConfig({ ...profile, variant: 'original' }, SURGERY_DEFAULTS);
    expect(orig.config.confirmWithoutSelection).toBe('crash');
    const warnings: string[] = [];
    const rules = surgeryRules(orig.config, {}, (m) => warnings.push(m));
    expect(rules).toEqual(RULES);
    expect(warnings).toHaveLength(1);
  });

  it('tempo: morte em 5,0 s de JOGO (quadro 300 a 60 Hz; ±1 quadro com dt variável); `params.timeLimitMs` vale', () => {
    const w0 = createSurgery(setup());
    let w = w0;
    let frames = 0;
    while (w.outcome === 'playing') {
      w = stepSurgery(w, IDLE, FRAME, RULES);
      frames++;
    }
    expect([w.outcome, w.cause, frames]).toEqual(['lose', 'timeout', 300]);
    expect(w.t).toBeCloseTo(5, 9);
    expect(timeLeft(w, RULES)).toBe(0);
    // dt variável (sorteado com semente) — morre no 1º quadro com t ≥ 5 s
    for (const seed of [1, 2, 3, 4, 5]) {
      const r = seededRand(`dt-${seed}`);
      let v = w0;
      let lastT = 0;
      while (v.outcome === 'playing') {
        lastT = v.t;
        v = stepSurgery(v, IDLE, 1 / 90 + r.float() * (1 / 30 - 1 / 90), RULES);
      }
      expect(v.cause).toBe('timeout');
      expect(v.t).toBeGreaterThanOrEqual(5 - 1e-9);
      expect(lastT).toBeLessThan(5);
    }
    const quick = surgeryRules(SURGERY_DEFAULTS, { timeLimitMs: 2000 });
    expect(quick.timeLimitMs).toBe(2000);
    expect(run(w0, IDLE, 2.1, quick).cause).toBe('timeout');
    const bad: string[] = [];
    expect(surgeryRules(SURGERY_DEFAULTS, { timeLimitMs: -1 }, (m) => bad.push(m)).timeLimitMs).toBe(5000);
    expect(bad).toHaveLength(1);
  });

  it('obstáculo: vai-e-volta obstacleSpeed a partir do *N, na direção do texto, invertendo a cada obstacleFlipMs', () => {
    const right = { startX: 300, dir0: 1 as const };
    const left = { startX: 300, dir0: -1 as const };
    expect(obstacleAt(right, 0, RULES)).toEqual({ x: 300, dir: 1 });
    expect(obstacleAt(right, 0.5, RULES).x).toBeCloseTo(400, 9);
    expect(obstacleAt(right, 0.999, RULES)).toMatchObject({ dir: 1 });
    expect(obstacleAt(right, 1, RULES).x).toBeCloseTo(500, 9);
    expect(obstacleAt(right, 1.001, RULES).dir).toBe(-1);
    expect(obstacleAt(right, 1.5, RULES).x).toBeCloseTo(400, 9);
    expect(obstacleAt(right, 2, RULES)).toMatchObject({ dir: 1 });
    expect(obstacleAt(right, 2, RULES).x).toBeCloseTo(300, 9);
    expect(obstacleAt(right, 3, RULES).x).toBeCloseTo(500, 9);
    expect(obstacleAt(left, 0.5, RULES).x).toBeCloseTo(200, 9);
    expect(obstacleAt(left, 1.5, RULES).dir).toBe(1);
    // passo a passo a 60 Hz: a direção troca no quadro de t = 1,0 s (±1 quadro) e de novo em 2,0 s
    let w = createSurgery(setup({ obstacles: [{ box: { x: 300, y: 240, w: 56, h: 56 }, dir0: 1 }] }));
    const flips: number[] = [];
    let dir = 1;
    while (w.t < 3 - 1e-9) {
      w = stepSurgery(w, IDLE, FRAME, RULES);
      const d = w.obstacles[0]?.dir ?? 0;
      if (d !== dir) flips.push(w.t);
      dir = d;
    }
    expect(flips).toHaveLength(2);
    expect(Math.abs((flips[0] ?? 0) - 1)).toBeLessThanOrEqual(FRAME + 1e-9);
    expect(Math.abs((flips[1] ?? 0) - 2)).toBeLessThanOrEqual(FRAME + 1e-9);
  });

  it('encostar no obstáculo = morte (no quadro em que se sobrepõem; bordas encostadas não contam)', () => {
    const obs = [{ box: { x: 300, y: 240, w: 56, h: 56 }, dir0: 1 as const }];
    // cursor parado no caminho do obstáculo: x 420–460 → o obstáculo (300..356 → 500..556) chega em 420 em ~0,32 s
    let w = createSurgery(setup({ obstacles: obs, cursor: { x: 420, y: 250, w: 40, h: 48 } }));
    let t = 0;
    while (w.outcome === 'playing') {
      w = stepSurgery(w, IDLE, FRAME, RULES);
      t = w.t;
    }
    expect([w.outcome, w.cause]).toEqual(['lose', 'obstacle']);
    expect(t).toBeGreaterThan((420 - 356) / 200 - 1e-9);
    expect(t).toBeLessThanOrEqual((420 - 356) / 200 + FRAME + 1e-9);
    // encostado na borda, sem sobrepor: vivo
    const touching = createSurgery(setup({ obstacles: obs, cursor: { x: 356, y: 192, w: 40, h: 48 } }));
    expect(stepSurgery(touching, IDLE, 0, RULES).outcome).toBe('playing');
  });

  it('determinística e pura: a mesma sequência dá o mesmo mundo; o mundo anterior não muda; fim é final', () => {
    const r = seededRand('inputs');
    const inputs: SurgeryInput[] = Array.from({ length: 280 }, () => ({
      dx: r.int(-1, 1),
      dy: r.int(-1, 1),
      confirm: r.float() < 0.01,
    }));
    const s = setup({ obstacles: [{ box: { x: 300, y: 240, w: 56, h: 56 }, dir0: 1 }] });
    const go = (): SurgeryWorld[] => {
      const out: SurgeryWorld[] = [createSurgery(s)];
      for (const i of inputs) out.push(stepSurgery(out.at(-1) as SurgeryWorld, i, FRAME, RULES));
      return out;
    };
    const a = go();
    const b = go();
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const w0 = createSurgery(s);
    const copy = JSON.stringify(w0);
    stepSurgery(w0, { dx: 1, dy: 1, confirm: true }, 0.5, RULES);
    expect(JSON.stringify(w0)).toBe(copy);
    // invariantes em toda a sequência: cursor no palco; seleção nunca volta a -1
    let had = false;
    for (const w of a) {
      expect(w.cursor.x).toBeGreaterThanOrEqual(0);
      expect(w.cursor.y).toBeGreaterThanOrEqual(0);
      expect(w.cursor.x + w.cursor.w).toBeLessThanOrEqual(960);
      expect(w.cursor.y + w.cursor.h).toBeLessThanOrEqual(540);
      if (w.selected >= 0) had = true;
      else expect(had).toBe(false);
    }
    const done = { ...w0, outcome: 'win' as const };
    expect(stepSurgery(done, { dx: 1, dy: 0, confirm: true }, 1, RULES)).toBe(done);
  });

  it('modo dev: selectRight põe o cursor na certa e a seleciona', () => {
    const w = selectRight(createSurgery(setup()));
    expect(w.selected).toBe(0);
    expect(onRightOption(w)).toBe(true);
  });
});

describe('surgery — planejador do bot (puro)', () => {
  it('acha o caminho mais curto até a #1 desviando do obstáculo, dentro do tempo', () => {
    const { cfg, rules } = rulesFor();
    const world = worldOf({ objects: syntheticObjects({ obstacles: ONE_OBSTACLE }) }, cfg);
    const plan = planSurgery(world, rules);
    expect(plan).not.toBeNull();
    expect(plan?.target).toBe(0);
    expect(plan?.arriveAt).toBeLessThan(5 - 0.25 + 1e-9);
    // replay EXATO do plano na simulação (sem folga): não morre e termina em cima da certa
    let w = world;
    for (const mv of plan?.moves ?? []) w = stepSurgery(w, { ...mv, confirm: false }, plan?.dt ?? 0, rules);
    expect(w.outcome).toBe('playing');
    expect(stepSurgery(w, { dx: 0, dy: 0, confirm: true }, 0, rules).outcome).toBe('win');
  });

  it('sem saída (a certa inalcançável no tempo) → null', () => {
    const { rules } = rulesFor({}, { timeLimitMs: 500 });
    expect(planSurgery(createSurgery(setup()), rules)).toBeNull();
  });

  it('100 layouts SORTEADOS (semente): o bot vence todos no falso, nenhum erro; parado perde por tempo em 5 s', () => {
    const times: number[] = [];
    for (let seed = 1; seed <= 100; seed++) {
      const objects = randomObjects(seededRand(`layout-${seed}`));
      const r = playBot({ objects });
      expect(r.errors, `semente ${seed}`).toEqual([]);
      expect([seed, r.planned, r.outcome]).toEqual([seed, true, 'win']);
      expect(r.time).toBeLessThan(5);
      times.push(r.time);
      if (seed % 10 === 0) {
        const idle = startFakeModule(MODULE.module, { objects });
        idle.runUntil(() => idle.ended, 6);
        expect([seed, idle.outcome]).toEqual([seed, 'lose']);
        expect(Math.abs(idle.time - 5)).toBeLessThanOrEqual(FRAME + 1e-9);
      }
    }
    expect(Math.max(...times)).toBeLessThan(4.8);
  }, 30_000);
});

describe('surgery — módulo no hospedeiro FALSO (slide sintético)', () => {
  it('começo: cursor em 459/459, obstáculo no *N (marcador oculto), direcional + OK na tela, barra intacta', () => {
    const host = startFakeModule(MODULE.module, { objects: syntheticObjects({ obstacles: ONE_OBSTACLE }) });
    expect(host.errors).toEqual([]);
    expect(host.state('Cursor')).toMatchObject({ x: 459, y: 459 });
    expect(host.state('&1')).toMatchObject({ x: 300, y: 240, visible: true });
    expect(host.state('*1').visible).toBe(false);
    expect(host.controls).toEqual({
      spec: { up: '↑', down: '↓', left: '←', right: '→', confirm: 'OK' },
      opts: { layout: 'dpad' },
    });
    host.advance(1);
    expect(host.state('Morte')).toMatchObject({ visible: true, clip: null, x: 0, y: 0 });
    expect(host.state('&1').x).toBeCloseTo(500, 6);
  });

  it('teclado move; passar por cima destaca (azul) e o destaque fica; confirmar na certa → win', () => {
    const host = startFakeModule(MODULE.module, { objects: syntheticObjects() });
    host.press('left');
    host.press('up');
    host.runUntil(() => host.state('#1').highlight !== null, 4);
    expect(host.state('#1').highlight).toBe('#007AE5');
    host.release('left');
    host.release('up');
    host.press('right');
    host.advance(0.3);
    host.release('right');
    expect(host.state('#1').highlight).toBe('#007AE5');
    host.tapAction('confirm');
    host.frame();
    expect(host.outcome).toBe('win');
    // fim: o hospedeiro desfaz destaque e controles
    expect(host.controls).toBeNull();
  });

  it('a seleção troca o destaque (só uma opção destacada) e confirmar na errada → lose', () => {
    const host = startFakeModule(MODULE.module, { objects: syntheticObjects() });
    // sobe 50 pt (y 409–457, na altura da errada B: 60..320 × 380..440) e vai para a esquerda
    host.press('up');
    host.advance(0.25);
    host.release('up');
    host.press('left');
    host.runUntil(
      () => host.state('#1').highlight !== null || host.ctx.all('#0').some((o) => host.state(o).highlight),
      4,
    );
    host.release('left');
    const wrongB = host.ctx.all('#0')[1];
    expect(wrongB && host.state(wrongB).highlight).toBe('#007AE5');
    expect(host.state('#1').highlight).toBeNull();
    host.tapAction('confirm');
    host.frame();
    expect(host.outcome).toBe('lose');
  });

  it('parado: morre por tempo em 5,0 s de JOGO ±1 quadro, com o log da causa', () => {
    const host = startFakeModule(MODULE.module, { objects: syntheticObjects() });
    host.runUntil(() => host.ended, 6);
    expect(host.outcome).toBe('lose');
    expect(Math.abs(host.time - 5)).toBeLessThanOrEqual(FRAME + 1e-9);
    expect(host.logs.some((l) => l.includes('morte (timeout)'))).toBe(true);
  });

  it('confirmar sem seleção: segue jogando, avisa UMA vez; config `crash` vira aviso no log (sem travar)', () => {
    const host = startFakeModule(MODULE.module, {
      objects: syntheticObjects(),
      config: { confirmWithoutSelection: 'crash' },
    });
    expect(host.logs.some((l) => l.includes('"crash" não é suportado'))).toBe(true);
    host.tapAction('confirm');
    host.frame();
    host.tapAction('confirm');
    host.frame();
    expect(host.ended).toBe(false);
    expect(host.toasts).toEqual([SURGERY_DEFAULTS.noSelectionHint]);
    expect(host.errors).toEqual([]);
  });

  it('mouse NÃO move o cursor; CLIQUE do mouse confirma; toque no palco NÃO confirma', () => {
    const host = startFakeModule(MODULE.module, { objects: syntheticObjects() });
    for (let i = 0; i < 30; i++) {
      host.pointer(100 + i * 20, 120, false);
      host.frame();
    }
    expect(host.state('Cursor')).toMatchObject({ x: 459, y: 459 });
    // vai até a certa pelo teclado
    host.press('left');
    host.press('up');
    host.runUntil(() => host.state('#1').highlight !== null, 4);
    host.release('left');
    host.release('up');
    host.frame();
    host.tap(800, 300, true); // dedo no palco: nada
    host.frame();
    expect(host.ended).toBe(false);
    host.tap(800, 300, false); // clique do mouse em qualquer lugar = confirmar (o vbKeyLButton do VBA)
    host.frame();
    expect(host.outcome).toBe('win');
  });

  it('obstáculo encostando no cursor → lose', () => {
    // obstáculo que nasce andando para a esquerda na direção do cursor (459, 459)
    const objects = syntheticObjects({ obstacles: [{ name: '&7', x: 0, y: 455, text: '<', markerX: 600 }] });
    const host = startFakeModule(MODULE.module, { objects });
    host.runUntil(() => host.ended, 3);
    expect(host.outcome).toBe('lose');
    expect(host.logs.some((l) => l.includes('morte (obstacle)'))).toBe(true);
    expect(host.time).toBeCloseTo((600 - (459 + 40)) / 200, 1);
  });

  it('fim (certa, errada, tempo, slide saindo): a seta SOME — a pose desfeita a levaria à posição salva', () => {
    // o slide sintético salva a seta em (700, 300); o módulo a põe em 459/459 e o hospedeiro desfaz a pose no fim
    const ends: Array<[string, (h: ReturnType<typeof startFakeModule>) => void, string | null]> = [
      [
        'certa',
        (h) => {
          h.press('left');
          h.press('up');
          h.runUntil(() => h.state('#1').highlight !== null, 4);
          h.tapAction('confirm');
          h.frame();
        },
        'win',
      ],
      [
        'errada',
        (h) => {
          h.press('right');
          h.press('up');
          h.runUntil(() => h.ctx.all('#0').some((x) => h.state(x).highlight), 4);
          h.tapAction('confirm');
          h.frame();
        },
        'lose',
      ],
      ['tempo', (h) => h.runUntil(() => h.ended, 6), 'lose'],
      ['saindo', (h) => (h.advance(0.5), h.dispose()), null],
    ];
    for (const [label, play, outcome] of ends) {
      const host = startFakeModule(MODULE.module, { objects: syntheticObjects() });
      expect(host.state('Cursor').visible, label).toBe(true);
      play(host);
      expect(host.ended, label).toBe(true);
      expect(host.outcome, label).toBe(outcome);
      expect(host.state('Cursor'), label).toMatchObject({ visible: false, x: 700, y: 300 });
      expect(host.errors, label).toEqual([]);
    }
  });

  it('modo dev: vencer minigame → win com a certa destacada', () => {
    const host = startFakeModule(MODULE.module, { objects: syntheticObjects() });
    host.advance(0.2);
    host.devWin();
    expect(host.outcome).toBe('win');
  });

  it('a variante original (prefs) roda igual (só registra no log)', () => {
    const host = startFakeModule(MODULE.module, { objects: syntheticObjects(), config: { variant: 'original' } });
    expect(host.logs.some((l) => l.includes('variante original'))).toBe(true);
    host.runUntil(() => host.ended, 6);
    expect(host.outcome).toBe('lose');
  });

  it('slide sem Cursor ou sem #1 → MissingObjectsError (o jogo registra e PULA)', () => {
    const noCursor = syntheticObjects().filter((o) => o.name !== 'Cursor');
    expect(() => startFakeModule(MODULE.module, { objects: noCursor })).toThrow(/"Cursor"/);
    const lenient = startFakeModule(MODULE.module, { objects: noCursor, strict: false });
    expect(lenient.errors[0]).toMatch(/Cursor/);
    lenient.frame();
    expect(lenient.outcome).toBe('skip');
    const noRight = syntheticObjects().filter((o) => o.name !== '#1');
    expect(() => startFakeModule(MODULE.module, { objects: noRight })).toThrow(/"#1"/);
  });

  it('obstáculo sem *N começa onde está (aviso no log); `params.timeLimitMs` encurta o tempo', () => {
    const objects = [...syntheticObjects(), { name: '&3', x: 700, y: 20, w: 56, h: 56, text: '>' }];
    const host = startFakeModule(MODULE.module, { objects, params: { timeLimitMs: 1500 } });
    expect(host.logs.some((l) => l.includes('sem o marcador "*3"'))).toBe(true);
    expect(host.state('&3').x).toBe(700);
    host.runUntil(() => host.ended, 3);
    expect(host.outcome).toBe('lose');
    expect(Math.abs(host.time - 1.5)).toBeLessThanOrEqual(FRAME + 1e-9);
  });

  it('status e registro: ready (o player publicado registra), dono G6, builtin:surgery, sem opções', () => {
    expect(MODULE).toMatchObject({ name: 'surgery', owner: 'G6', status: 'ready' });
    expect(MODULE.module.id).toBe('surgery');
    // sem `ModuleOption`: a variante `original` não muda nada na cirurgia (nada a ligar nas Configurações)
    expect(MODULE.options ?? []).toEqual([]);
    const project = { modules: [{ id: 'cirurgia', entry: 'builtin:surgery' }] };
    expect(modulesForProject(project).map((m) => m.id)).toEqual(['cirurgia']);
  });
});
