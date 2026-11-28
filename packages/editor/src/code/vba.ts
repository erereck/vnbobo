/**
 * **Do VBA para o VNbobo** (dono: L10 — F6_DESENHO §D7.9): as chamadas que o Erick mais usa no VBA dos jogos
 * (contagens de `local/analise/relatorios/vba_libs.md` §4 — só os NOMES das funções da biblioteca dele, nenhum código
 * dos jogos) e o equivalente no VNbobo. A mesma tabela serve à Ajuda da API (a seção "Do VBA para o VNbobo"), ao
 * autocompletar (digitar `GotoSlide` sugere `ctx.go.end`) e aos lints (`lint.ts` cita a linha certa). Puro.
 */

export interface VbaBridge {
  /** Chamadas do VBA (como o Erick escreve). */
  readonly vba: readonly string[];
  /** Quantas vezes aparecem no código dos jogos (soma das da linha; 0 = sem contagem). */
  readonly uses: number;
  /** O equivalente no VNbobo. */
  readonly vnbobo: string;
  /** Nota curta. */
  readonly note?: string;
  /** O que o autocompletar insere ao escolher o sinônimo (ausente = nada a inserir). */
  readonly insert?: string;
  /** Script NÃO pode fazer isto (navegar): o lint acusa erro com esta explicação. */
  readonly forbidden?: boolean;
}

/** A explicação de por que scripts não navegam, com o conserto. */
export const NAVIGATION_FIX =
  'scripts não navegam: termine com ctx.go.end("saida") e ligue "saida" a um slide em Minigame deste slide ' +
  '(numa macro, grave uma variável e use Se/Senão na lista de ações)';

export const VBA_BRIDGE: readonly VbaBridge[] = [
  {
    vba: ['GoToSlide', 'GotoSlide', 'GoToNext', 'GoToPrev'],
    uses: 91,
    vnbobo: 'no script, NÃO: ctx.go.end("saida") e ligue "saida" no Minigame deste slide; numa ação: Ir para / Próximo',
    note: 'scripts não navegam (o verificador e o Mapa veem todo destino)',
    insert: "ctx.go.end('saida')",
    forbidden: true,
  },
  {
    vba: ['CurrentSlide', 'SlideShowWindow', 'ActivePresentation'],
    uses: 74,
    vnbobo: 'desnecessário: o script só vê o slide atual (ctx.obj / ctx.find / ctx.all); "onde estou" = uma variável',
    note: 'IDs estáveis, não números de slide',
    insert: "ctx.obj('Nome')",
    forbidden: true,
  },
  {
    vba: ['LastViewedSlide'],
    uses: 0,
    vnbobo: 'a ação Voltar (Último exibido) na lista de ações',
    forbidden: true,
  },
  {
    vba: ['RefreshSld', 'GetSlideShow'],
    uses: 35,
    vnbobo: 'desnecessário: o desenho é automático a cada quadro',
  },
  {
    vba: ['DeltaTime'],
    uses: 34,
    vnbobo: 'o dt de tick(dt) (segundos)',
    note: 'relógio do jogo: a pausa congela',
    insert: 'dt',
  },
  {
    vba: ['Wait', 'ClearInterval', 'ClearIntervals', 'SetInterval'],
    uses: 18,
    vnbobo: 'ctx.after(s, fn) / ctx.every(s, fn) → handle.cancel(); numa ação: Esperar, temporizador',
    note: 'atrelados ao minigame, cancelados na saída',
    insert: 'ctx.after(1, () => {})',
  },
  {
    vba: ['GetKeyPressed', 'GetKey'],
    uses: 52,
    vnbobo:
      "ctx.input.pressed('confirm') / ctx.input.held('up') — por AÇÃO, não por tecla; toque por ctx.controls({…})",
    note: 'o celular não tem teclado',
    insert: "ctx.input.pressed('confirm')",
  },
  {
    vba: ['vbKeyU'],
    uses: 7,
    vnbobo: 'devWin() (o "Vencer minigame" do modo dev)',
    insert: 'devWin() {}',
  },
  {
    vba: ['GetCursorX', 'GetCursorY', 'CursorOnShape'],
    uses: 33,
    vnbobo: 'ctx.input.pointer(), ctx.input.tapped(obj)',
    note: 'coordenadas do palco',
    insert: 'ctx.input.pointer()',
  },
  {
    vba: ['SetCursorPosition'],
    uses: 8,
    vnbobo: 'não existe na web: mova o OBJETO (obj.x / obj.y, obj.moveTo)',
  },
  { vba: ['InCollision'], uses: 5, vnbobo: 'ctx.overlaps(a, b)', insert: 'ctx.overlaps(a, b)' },
  {
    vba: ['ShapeExists', 'ShapeExists2'],
    uses: 38,
    vnbobo: "ctx.find('Nome') (null se não existir)",
    note: 'ctx.obj lança, com a mensagem pt-BR',
    insert: "ctx.find('Nome')",
  },
  {
    vba: ['Shapes(', '.Visible', '.Left', '.Top', '.TextFrame.TextRange.Text'],
    uses: 0,
    vnbobo: "ctx.obj('X').visible, .x / .y, .text",
    note: 'posição na VISÃO (pt do palco)',
    insert: "ctx.obj('Nome')",
  },
  { vba: ['CSS', 'ChangeText'], uses: 22, vnbobo: 'obj.text = …', insert: 'obj.text = ' },
  {
    vba: ['RandomInt', 'Choice', 'Rnd'],
    uses: 22,
    vnbobo: 'ctx.rand.int(a, b), ctx.rand.pick([…])',
    note: 'com semente (save e replay); Math.random = aviso',
    insert: 'ctx.rand.int(1, 6)',
  },
  {
    vba: ['LoadJson', 'SaveJSON', 'ReadFile', 'WriteFile'],
    uses: 48,
    vnbobo: "ctx.vars.get/set (vai no save) e ctx.table('id') (dados fixos)",
    note: 'sem arquivos',
    insert: "ctx.vars.get('Nome')",
  },
  {
    vba: ['RunMacro'],
    uses: 13,
    vnbobo: 'chame a função (import relativo em scripts/) ou use a ação Executar macro:',
  },
  {
    vba: ['MsgBox', 'Avisar'],
    uses: 0,
    vnbobo: 'await ctx.ui.message(t) / ctx.ui.toast(t)',
    insert: "await ctx.ui.message('')",
  },
  { vba: ['InputBox'], uses: 0, vnbobo: 'await ctx.ui.prompt(t, { numeric })', insert: "await ctx.ui.prompt('')" },
  {
    vba: ['PlayMusic', 'PlaySound'],
    uses: 0,
    vnbobo: 'ctx.audio.music(id), ctx.audio.sfx(id)',
    insert: "ctx.audio.sfx('')",
  },
];

/** Normaliza um nome do VBA para comparar (sem caixa, sem o `(`/`.` das bordas). */
export function vbaKey(name: string): string {
  return name.replace(/^\.|\($/g, '').toLowerCase();
}

/** A linha da tabela de um nome do VBA (sem diferenciar maiúsculas), ou `null`. */
export function bridgeOf(name: string): VbaBridge | null {
  const k = vbaKey(name);
  return VBA_BRIDGE.find((b) => b.vba.some((v) => vbaKey(v) === k)) ?? null;
}
