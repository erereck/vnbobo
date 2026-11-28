/**
 * O HELI DE ACEITAÇÃO como script (PLANO_F6 L10 (e) / L11 (d); F6_DESENHO §D7.7) — SINTÉTICO: formas com nome
 * ("Heli", "Inimigo", "Tiro", "Tempo"), nada dos jogos. Fábrica (estado por execução), ↑ ↓ | Fogo pelo kit
 * (`showControls`, DECISOES #8), inimigos por `createSpawner`, contagem por `Countdown`/`countdownText`; vence por
 * tempo, perde por inimigo que encosta ou passa. Uma função de "Executar macro:" com 2 parâmetros.
 */
export const HELI_SCRIPT = `// Heli (sintético): ↑ ↓ movem o Heli, Fogo atira; sobreviva para vencer.
import type { ModuleContext, ObjectApi, ScriptApi } from 'vnbobo';
import {
  axis,
  Cooldown,
  Countdown,
  countdownText,
  createSpawner,
  keepInside,
  showControls,
  type Spawner,
} from 'vnbobo/kit';

const VELOCIDADE = 240;
const VELOCIDADE_INIMIGO = 170;
const VELOCIDADE_TIRO = 520;
const NOVO_INIMIGO_A_CADA = 1.2;
const DURACAO = 20;
const RECARGA = 0.25;

interface Estado {
  heli: ObjectApi;
  inimigos: Spawner;
  tiros: Spawner;
  tempo: Countdown;
  arma: Cooldown;
  desenhaTempo: (() => void) | null;
  pontos: number;
}

function preparar(ctx: ModuleContext): Estado {
  const heli = ctx.obj('Heli');
  const molde = ctx.obj('Inimigo');
  const tiro = ctx.obj('Tiro');
  molde.visible = false;
  tiro.visible = false;
  const tempo = new Countdown(DURACAO);
  const placa = ctx.find('Tempo');
  return {
    heli,
    inimigos: createSpawner(ctx, molde, 'inimigo'),
    tiros: createSpawner(ctx, tiro, 'tiro'),
    tempo,
    arma: new Cooldown(RECARGA),
    desenhaTempo: placa ? countdownText(placa, tempo, (s) => \`\${s} s\`) : null,
    pontos: 0,
  };
}

function moverHeli(ctx: ModuleContext, s: Estado, dt: number): void {
  s.heli.y += axis(ctx, 'vertical') * VELOCIDADE * dt;
  keepInside(s.heli, { x: 0, y: 0, w: ctx.stage.w, h: ctx.stage.h });
}

function atirar(ctx: ModuleContext, s: Estado): void {
  if (!ctx.input.held('confirm') && !ctx.input.pressed('confirm')) return;
  if (!s.arma.trigger()) return;
  const t = s.tiros.spawn({ x: s.heli.x + s.heli.w, y: s.heli.y + s.heli.h / 2 });
  t.visible = true;
}

function criarInimigo(ctx: ModuleContext, s: Estado): void {
  const faixa = ctx.rand.int(0, 3);
  const y = ((ctx.stage.h - 60) / 3) * faixa + 10;
  const i = s.inimigos.spawn({ x: ctx.stage.w, y });
  i.visible = true;
}

function moverTiros(ctx: ModuleContext, s: Estado, dt: number): void {
  for (const t of [...s.tiros.items]) {
    t.x += VELOCIDADE_TIRO * dt;
    const alvo = s.inimigos.items.find((i) => ctx.overlaps(t, i));
    if (alvo) {
      s.inimigos.remove(alvo);
      s.tiros.remove(t);
      s.pontos++;
      continue;
    }
    if (t.x > ctx.stage.w) s.tiros.remove(t);
  }
}

function moverInimigos(ctx: ModuleContext, s: Estado, dt: number): 'perdeu' | null {
  for (const i of s.inimigos.items) {
    i.x -= VELOCIDADE_INIMIGO * dt;
    if (ctx.overlaps(i, s.heli)) return 'perdeu';
    if (i.x + i.w < 0) return 'perdeu';
  }
  return null;
}

export default function heli(ctx: ModuleContext) {
  const s = preparar(ctx);
  showControls(ctx, 'upDownFire');
  const timer = ctx.every(NOVO_INIMIGO_A_CADA, () => criarInimigo(ctx, s));
  ctx.log('Heli começou', { duracao: DURACAO });
  return {
    tick(dt: number) {
      moverHeli(ctx, s, dt);
      atirar(ctx, s);
      moverTiros(ctx, s, dt);
      if (moverInimigos(ctx, s, dt) === 'perdeu') {
        timer.cancel();
        ctx.vars.set('Pontos', s.pontos);
        ctx.go.lose();
        return;
      }
      s.arma.update(dt);
      s.tempo.update(dt);
      s.desenhaTempo?.();
      if (s.tempo.done) {
        ctx.vars.set('Pontos', s.pontos);
        ctx.go.win();
      }
    },
    exit() {
      timer.cancel();
    },
    devWin() {
      ctx.go.win();
    },
  };
}

/** "Executar macro:" — soma pontos ao placar do projeto. */
export function bonus(api: ScriptApi, pontos: number, motivo: string): void {
  const atual = Number(api.vars.get('Placar') ?? 0);
  api.vars.set('Placar', atual + pontos);
  api.ui.toast(\`\${motivo}: +\${pontos}\`);
  api.log('bonus', pontos, motivo);
}
`;
