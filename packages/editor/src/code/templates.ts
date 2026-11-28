/**
 * **Novo Script ▾** (dono: L10 — PLANO_F6 L10; F6_DESENHO §D7.2): os moldes que o editor grava em `scripts/` e as
 * regras do NOME de um script novo.
 *
 * - **Minigame (módulo)**: uma fábrica que RODA NUM SLIDE VAZIO depois do "Usar neste slide" (que cria as peças que
 *   faltam — `MINIGAME_PIECES`, formas comuns com nome): ↑ ↓ movem o Jogador, Fogo atira; sobreviver = vitória, um
 *   inimigo que encosta ou passa = derrota (DECISOES #8: ↑ ↓ | Fogo no celular). O 1º F5 do Erick nunca é um minigame
 *   pulado em silêncio: sem uma peça, o Console mostra `objeto "Jogador" não existe neste slide`.
 * - **Função para "Executar macro"**: uma exportação nomeada com 2 parâmetros (número e texto) — o formulário de
 *   argumentos da L06 mostra os campos pelos tipos.
 * - **Vazio**: um arquivo para código compartilhado (importado por outro script).
 *
 * O NOME vira o ID do módulo e o arquivo (`scripts/<nome>.ts`, `game/scripts/<nome>.js` no site): a regra é a do
 * empacotador (`SCRIPT_MODULE_ID_RE`, nome reservado do Windows e únicos sem diferenciar maiúsculas — o
 * `checkScriptModuleIds` da `@vnbobo/cli/site`, que roda no servidor; `test/code-templates.test.ts` confere que as
 * duas leituras concordam). Puro.
 */

/** Tipos de script do "Novo Script ▾". */
export type ScriptKind = 'minigame' | 'macro' | 'empty';

export const SCRIPT_KINDS: readonly { kind: ScriptKind; label: string; tip: string }[] = [
  {
    kind: 'minigame',
    label: 'Minigame (módulo)',
    tip: 'Um minigame com ↑ ↓ e Fogo que roda num slide vazio; ligue em "Minigame deste slide".',
  },
  {
    kind: 'macro',
    label: 'Função para "Executar macro"',
    tip: 'Uma função chamada por uma ação "Executar macro:" (com 2 argumentos de exemplo).',
  },
  { kind: 'empty', label: 'Vazio', tip: 'Um arquivo para código seu, importado por outros scripts.' },
];

/** O mesmo padrão do `SCRIPT_MODULE_ID_RE` do empacotador (`@vnbobo/cli`). */
export const SCRIPT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

/** Problema do nome de um script novo (pt-BR), ou `null`. `taken` = IDs de módulo e nomes de arquivo que existem. */
export function scriptNameProblem(name: string, taken: readonly string[]): string | null {
  const n = name.trim();
  if (!n) return 'Dê um nome ao script.';
  if (!SCRIPT_ID_RE.test(n))
    return 'Use só letras sem acento, números, "-" e "_" (até 64), começando por letra ou número — o nome vira arquivo.';
  if (RESERVED.test(n)) return `"${n}" é um nome reservado do Windows — escolha outro.`;
  const lower = n.toLowerCase();
  if (taken.some((t) => t.toLowerCase() === lower))
    return `Já existe um script ou minigame "${n}" (maiúsculas e minúsculas não contam) — escolha outro nome.`;
  return null;
}

/** Título legível a partir do nome (`desvie_e_atire` → "Desvie e atire"). */
export function titleFromName(name: string): string {
  const t = name.replace(/[-_]+/g, ' ').trim();
  return t ? t[0]!.toUpperCase() + t.slice(1) : name;
}

/** Caminho do arquivo de um script novo. */
export function scriptPathFor(name: string): string {
  return `scripts/${name.trim()}.ts`;
}

/** Uma peça que o "Usar neste slide" cria quando o slide não tem um objeto com o nome. */
export interface MinigamePiece {
  readonly name: string;
  readonly geometry: 'rect' | 'ellipse' | 'roundRect';
  readonly box: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  readonly color: string;
  /** Caixa de texto (sem preenchimento) com este texto inicial. */
  readonly text?: string;
}

/** As peças do molde de minigame (formas comuns: o autor troca o desenho à vontade). */
export const MINIGAME_PIECES: readonly MinigamePiece[] = [
  { name: 'Jogador', geometry: 'ellipse', box: { x: 72, y: 240, w: 96, h: 56 }, color: '#2B7CD3' },
  { name: 'Inimigo', geometry: 'rect', box: { x: 840, y: 60, w: 64, h: 48 }, color: '#C0392B' },
  { name: 'Tiro', geometry: 'roundRect', box: { x: 840, y: 20, w: 28, h: 10 }, color: '#F4B400' },
  { name: 'Tempo', geometry: 'rect', box: { x: 400, y: 12, w: 160, h: 40 }, color: '#000000', text: '20 s' },
];

/** Os nomes que o molde de minigame procura com `ctx.obj` (obrigatórios). */
export const MINIGAME_REQUIRED = ['Jogador', 'Inimigo', 'Tiro'] as const;

/** Texto do molde de minigame. */
export function minigameTemplate(name: string): string {
  const title = titleFromName(name);
  return `// Minigame "${title}": ↑ ↓ movem o Jogador e Fogo atira. Sobreviva DURACAO segundos para VENCER; um Inimigo
// que encosta no Jogador ou passa por ele é DERROTA. Ligue os resultados em Jogo › Configurações de Ação ›
// Minigame deste slide (Se vencer / Se perder) — scripts não navegam.
// "Jogador", "Inimigo" e "Tiro" são formas do slide ("Usar neste slide" cria as que faltam): troque o desenho delas
// à vontade; "Tempo" (opcional) mostra a contagem.
import type { ModuleContext, ObjectApi } from 'vnbobo';

const VELOCIDADE = 260; // pt por segundo (↑ ↓)
const VELOCIDADE_INIMIGO = 180; // pt por segundo
const VELOCIDADE_TIRO = 520; // pt por segundo
const NOVO_INIMIGO_A_CADA = 1.4; // segundos
const DURACAO = 20; // segundos para vencer

export default function ${jsIdent(name)}(ctx: ModuleContext) {
  const jogador = ctx.obj('Jogador');
  const moldeInimigo = ctx.obj('Inimigo');
  const moldeTiro = ctx.obj('Tiro');
  const tempo = ctx.find('Tempo');
  moldeInimigo.visible = false;
  moldeTiro.visible = false;
  ctx.controls({ up: '↑', down: '↓', confirm: 'Fogo' }, { layout: 'split' });

  const inimigos: ObjectApi[] = [];
  const tiros: ObjectApi[] = [];
  ctx.every(NOVO_INIMIGO_A_CADA, () => {
    const y = ctx.rand.int(0, Math.max(0, Math.round(ctx.stage.h - moldeInimigo.h)));
    const inimigo = moldeInimigo.clone({ tag: 'inimigo', x: ctx.stage.w, y });
    inimigo.visible = true;
    inimigos.push(inimigo);
  });

  return {
    tick(dt: number) {
      const y = jogador.y + ctx.input.axis('vertical') * VELOCIDADE * dt;
      jogador.y = Math.max(0, Math.min(ctx.stage.h - jogador.h, y));
      if (ctx.input.pressed('confirm')) {
        const tiro = moldeTiro.clone({ tag: 'tiro', x: jogador.x + jogador.w, y: jogador.y + jogador.h / 2 });
        tiro.visible = true;
        tiros.push(tiro);
      }
      for (const tiro of [...tiros]) {
        tiro.x += VELOCIDADE_TIRO * dt;
        const alvo = inimigos.find((inimigo) => ctx.overlaps(tiro, inimigo));
        if (alvo) remover(inimigos, alvo);
        if (alvo || tiro.x > ctx.stage.w) remover(tiros, tiro);
      }
      for (const inimigo of inimigos) {
        inimigo.x -= VELOCIDADE_INIMIGO * dt;
        if (ctx.overlaps(inimigo, jogador) || inimigo.x + inimigo.w < 0) return ctx.go.lose();
      }
      const resta = Math.max(0, DURACAO - ctx.elapsed());
      if (tempo) tempo.text = \`\${Math.ceil(resta)} s\`;
      if (resta <= 0) ctx.go.win();
    },
    devWin() {
      ctx.go.win();
    },
  };
}

function remover(lista: ObjectApi[], o: ObjectApi): void {
  const i = lista.indexOf(o);
  if (i >= 0) lista.splice(i, 1);
  o.destroy();
}
`;
}

/** Texto do molde de função ("Executar macro:"). */
export function macroTemplate(name: string): string {
  const fn = jsIdent(name);
  return `// Funções para "Executar macro:" (Configurações de Ação). Cada função exportada aparece na lista como
// "${name}.<função>"; os parâmetros depois de \`api\` viram campos (número, texto, sim/não) — sem digitar JSON.
// Scripts NÃO navegam: para decidir o caminho, grave uma variável e use Se/Senão na lista de ações.
import type { ScriptApi } from 'vnbobo';

export function ${fn}(api: ScriptApi, quantidade: number, mensagem: string): void {
  api.ui.toast(\`\${mensagem} (\${quantidade})\`);
  api.log('${fn}', quantidade, mensagem);
  // Exemplo com uma variável do projeto (Jogo › Variáveis):
  // api.vars.set('Placar', Number(api.vars.get('Placar') ?? 0) + quantidade);
}
`;
}

/** Texto do molde vazio. */
export function emptyTemplate(name: string): string {
  return `// ${name}.ts — código seu. Outro script usa com: import { … } from './${name}.ts';
export {};
`;
}

/** O texto do molde de um tipo. */
export function templateFor(kind: ScriptKind, name: string): string {
  return kind === 'minigame' ? minigameTemplate(name) : kind === 'macro' ? macroTemplate(name) : emptyTemplate(name);
}

/** Identificador JS a partir do nome do script (`desvie-e-atire` → `desvie_e_atire`; começa por letra). */
export function jsIdent(name: string): string {
  const id = name.trim().replace(/[^A-Za-z0-9_$]/g, '_');
  return /^[A-Za-z_$]/.test(id) ? id : `_${id}`;
}
