/**
 * L11 (d) — o HELI COMO SCRIPT (PLANO_F6 L11 (d); análise §4.5): o texto que o roteiro `e2e/L11-heli.ts` cola no
 * Editor de Scripts (Desenvolvedor › Novo Script › Minigame) e que `test/l11-heli.test.ts` joga no hospedeiro falso
 * (`@vnbobo/modules/testing`) com 100 sementes. SINTÉTICO: formas comuns ("Heli", "Inimigo", "Tiro", "Tempo"), nada
 * do Heli do SUB (que continua o da engine — pergunta 9). Só a API de `ctx` (sem `vnbobo/kit`: o arquivo é único e
 * passa também pela via `strip` do pacote portátil).
 *
 * Regras: 3 faixas; ↑ ↓ trocam a faixa do Heli, Fogo atira (recarga de `RECARGA` s); um inimigo nasce na borda
 * direita numa faixa sorteada (`ctx.rand`, a semente do jogo); sobreviver `DURACAO` s = VITÓRIA; um inimigo que
 * encosta no Heli ou PASSA por ele = DERROTA. O script não navega: Se vencer / Se perder ficam em "Minigame deste
 * slide".
 */

/** Nomes das formas que o script procura no slide (o roteiro cria o slide com elas). */
export const HELI_PIECES = ['Heli', 'Inimigo', 'Tiro', 'Tempo'] as const;

/** A constante da VELOCIDADE dos inimigos (o roteiro troca e salva com a prévia aberta). */
export const HELI_SPEED_LINE = 'const VELOCIDADE_INIMIGO = 150; // pt por segundo';

/** O texto do script (`scripts/heli.ts`). */
export const HELI_SOURCE = `// Heli: ↑ ↓ trocam a faixa do Heli e Fogo atira. Sobreviva DURACAO segundos para VENCER; um Inimigo que
// encosta no Heli ou passa por ele é DERROTA. Os resultados ficam em Jogo › Configurações de Ação ›
// Minigame deste slide (Se vencer / Se perder) — scripts não navegam.
// Formas do slide: "Heli", "Inimigo" (molde), "Tiro" (molde) e "Tempo" (opcional, mostra a contagem).
import type { ModuleContext, ObjectApi } from 'vnbobo';

const FAIXAS = [0.3, 0.55, 0.8]; // centro de cada faixa (fração da altura do palco)
const VELOCIDADE_HELI = 600; // pt por segundo, trocando de faixa
${HELI_SPEED_LINE}
const VELOCIDADE_TIRO = 720; // pt por segundo
const NOVO_INIMIGO_A_CADA = 1.1; // segundos
const RECARGA = 0.2; // segundos entre dois tiros
const DURACAO = 12; // segundos para vencer

export default function heli(ctx: ModuleContext) {
  const nave = ctx.obj('Heli');
  const moldeInimigo = ctx.obj('Inimigo');
  const moldeTiro = ctx.obj('Tiro');
  const tempo = ctx.find('Tempo');
  moldeInimigo.visible = false;
  moldeTiro.visible = false;
  ctx.controls({ up: '↑', down: '↓', confirm: 'Fogo' }, { layout: 'split' });
  ctx.log(\`Heli: inimigos a \${VELOCIDADE_INIMIGO} pt/s\`);

  const centro = (faixa: number): number => (FAIXAS[faixa] ?? 0.5) * ctx.stage.h;
  let faixa = 1;
  let recarga = 0;
  let acabou = false;
  nave.y = centro(faixa) - nave.h / 2;
  const inimigos: ObjectApi[] = [];
  const tiros: ObjectApi[] = [];

  function novoInimigo(): void {
    if (acabou) return;
    const f = ctx.rand.int(0, FAIXAS.length - 1);
    const inimigo = moldeInimigo.clone({ tag: 'inimigo', x: ctx.stage.w, y: centro(f) - moldeInimigo.h / 2 });
    inimigo.visible = true;
    inimigos.push(inimigo);
  }
  ctx.after(0.5, novoInimigo);
  ctx.every(NOVO_INIMIGO_A_CADA, novoInimigo);

  function fim(venceu: boolean, motivo: string): void {
    acabou = true;
    ctx.log(\`Heli: \${motivo}\`);
    if (venceu) ctx.go.win();
    else ctx.go.lose();
  }

  return {
    tick(dt: number) {
      if (acabou) return;
      // ↑ ↓: troca de faixa (a nave desliza até o centro dela)
      if (ctx.input.pressed('up')) faixa = Math.max(0, faixa - 1);
      if (ctx.input.pressed('down')) faixa = Math.min(FAIXAS.length - 1, faixa + 1);
      const alvo = centro(faixa) - nave.h / 2;
      const passo = VELOCIDADE_HELI * dt;
      nave.y = Math.abs(alvo - nave.y) <= passo ? alvo : nave.y + Math.sign(alvo - nave.y) * passo;

      // Fogo
      recarga = Math.max(0, recarga - dt);
      if (ctx.input.pressed('confirm') && recarga === 0) {
        recarga = RECARGA;
        const y = nave.y + nave.h / 2 - moldeTiro.h / 2;
        const tiro = moldeTiro.clone({ tag: 'tiro', x: nave.x + nave.w, y });
        tiro.visible = true;
        tiros.push(tiro);
      }
      for (const tiro of [...tiros]) {
        tiro.x += VELOCIDADE_TIRO * dt;
        const acertou = inimigos.find((inimigo) => ctx.overlaps(tiro, inimigo));
        if (acertou) remover(inimigos, acertou);
        if (acertou || tiro.x > ctx.stage.w) remover(tiros, tiro);
      }

      // inimigos: encostar ou passar = derrota
      for (const inimigo of inimigos) {
        inimigo.x -= VELOCIDADE_INIMIGO * dt;
        if (ctx.overlaps(inimigo, nave)) return fim(false, 'um inimigo bateu no Heli');
        if (inimigo.x + inimigo.w < nave.x) return fim(false, 'um inimigo passou');
      }

      const resta = Math.max(0, DURACAO - ctx.elapsed());
      if (tempo) tempo.text = \`\${Math.ceil(resta)} s\`;
      if (resta <= 0) fim(true, 'venceu por tempo');
    },
    devWin() {
      fim(true, 'vitória do modo dev');
    },
  };
}

function remover(lista: ObjectApi[], o: ObjectApi): void {
  const i = lista.indexOf(o);
  if (i >= 0) lista.splice(i, 1);
  o.destroy();
}
`;

/** As formas SINTÉTICAS do slide do Heli (pt do palco 960 × 540). */
export const HELI_SHAPES = [
  { name: 'Heli', geometry: 'ellipse', x: 80, y: 270, w: 96, h: 56, color: '#2B7CD3' },
  { name: 'Inimigo', geometry: 'rect', x: 860, y: 40, w: 64, h: 48, color: '#C0392B' },
  { name: 'Tiro', geometry: 'roundRect', x: 860, y: 20, w: 28, h: 10, color: '#F4B400' },
  { name: 'Tempo', geometry: 'rect', x: 400, y: 12, w: 160, h: 40, color: '#1F2A44', text: '12 s' },
] as const;
