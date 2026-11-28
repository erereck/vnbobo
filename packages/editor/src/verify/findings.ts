/**
 * Achados do Verificar Jogo para a INTERFACE (E13) — PURO. Junta o que o verificador do build
 * (`verifyProject`) e a integridade do projeto dizem, em grupos por código com título e explicação
 * em pt-BR sem jargão (o painel é para quem não programa — DECISOES #12), cada achado com o slide e
 * o objeto (o clique leva até eles).
 *
 * Diferenças em relação ao `vnbobo verify`:
 * - **link quebrado é AVISO** (docs/EDITOR.md §8.3 e PLANO_F4 E13): o verificador do build marca
 *   `flow.deadLink` como erro, mas no editor um link que perdeu o destino (slide excluído enquanto
 *   carregava, arquivo mexido por fora) não impede salvar nem publicar — no jogo publicado a ação é
 *   ignorada (o Publicar a tira da versão publicada e avisa; `publish/sanitize.ts`);
 * - **referências a objetos que não existem** (mostrar/ocultar/trocar texto de um objeto apagado)
 *   vêm da integridade (`danglingSeverity: 'warning'`): o verificador não as lista;
 * - o "slide inexistente" da integridade DENTRO de um slide é o mesmo achado do `flow.deadLink` (não
 *   repete); fora dos slides (redirecionamentos, capa) fica como aviso do projeto.
 */
import type { Issue, ObjectId, SlideId } from '@vnbobo/format';
import type { UnreachableCause, VerifyCode, VerifyIssue } from '@vnbobo/verify';
import { CONDITION_OPS } from '../actions/condition.ts';
import type { EngineResult } from './protocol.ts';

export type FindingLevel = 'error' | 'warning' | 'info';

/** Códigos do painel: os do verificador + os da integridade + os links relativos (`relative.ts`). */
export type FindingCode = VerifyCode | 'ref.object' | 'project.structure' | 'project.notice' | 'links.relative';

export interface Finding {
  /** Estável dentro de uma verificação (`<código>#<n>`). */
  readonly id: string;
  readonly code: FindingCode;
  readonly level: FindingLevel;
  /** O achado em pt-BR para quem não programa (`friendlyMessage` do texto do verificador/integridade). */
  readonly message: string;
  readonly slide?: SlideId;
  readonly object?: ObjectId;
  /**
   * F5 (P03; W9, pedido 1 da P03): os OUTROS slides em que o mesmo achado aparece (objeto herdado, do layout,
   * mesmo personagem) — o verificador agrupa por CAUSA e cita uma vez, no slide onde a correção é feita.
   */
  readonly alsoIn?: readonly SlideId[];
}

/** "Aparece também em mais N slides…" para o item do painel (vazio sem `alsoIn`). */
export function alsoInNote(alsoIn: readonly SlideId[] | undefined): string {
  const n = alsoIn?.length ?? 0;
  if (!n) return '';
  return n === 1
    ? ' Aparece também em mais 1 slide: corrigir aqui corrige os dois.'
    : ` Aparece também em mais ${n.toLocaleString('pt-BR')} slides: corrigir aqui corrige todos.`;
}

export interface FindingGroup {
  readonly code: FindingCode;
  readonly level: FindingLevel;
  readonly title: string;
  readonly help: string;
  readonly items: readonly Finding[];
}

export interface FindingCounts {
  readonly errors: number;
  readonly warnings: number;
  readonly infos: number;
}

/** Título e explicação de cada código (pt-BR, para quem não programa). Ordem = ordem no painel. */
export const FINDING_TEXT: Readonly<Record<FindingCode, { title: string; help: string }>> = {
  'project.structure': {
    title: 'Erros no projeto',
    help: 'Problemas que impedem salvar e publicar (ID repetido, seção que não bate com o arquivo…).',
  },
  'font.unlicensed': {
    title: 'Fontes que não podem ir para a internet',
    help: 'Fonte da Microsoft/Monotype ou sem licença livre. Troque por uma fonte livre (Página Inicial › Substituir Fonte).',
  },
  'privacy.localPath': {
    title: 'Pastas do seu computador nos dados',
    help: 'Um texto ou propriedade guarda o caminho de uma pasta deste computador; publicar mostraria esse caminho.',
  },
  'asset.missing': {
    title: 'Imagens ou sons faltando',
    help: 'O jogo usa um arquivo que não está mais no projeto.',
  },
  // W19 (fechamento; pedido 1 do grupo pipeline): antes ia para "Outros avisos do projeto" (integridade)
  'asset.unsupportedFormat': {
    title: 'Imagens, sons ou vídeos que o navegador não mostra',
    help: 'Na internet eles não aparecem (a imagem fica vazia, o vídeo só com a imagem parada, o som mudo). Troque por PNG, MP3 ou MP4.',
  },
  'flow.deadLink': {
    title: 'Links quebrados',
    help: 'Um botão ou ação leva a um slide (ou capítulo) que não existe mais — no jogo ele não faz nada. Escolha outro destino (Link…) ou apague a ação. Publicar continua possível: a versão publicada ignora o link.',
  },
  'ref.object': {
    title: 'Ações com objeto que não existe mais',
    help: 'Mostrar, ocultar ou trocar o texto de um objeto apagado: no jogo não acontece nada.',
  },
  'flow.deadEnd': {
    title: 'Becos sem saída',
    help: 'O jogador chega a este slide e não tem como sair (só pela pausa).',
  },
  'flow.unreachable': {
    title: 'Slides que o jogador nunca alcança',
    help: 'Nenhum caminho do jogo leva até eles (rascunho? link esquecido?). Ocultos sem caminho aparecem como informação.',
  },
  'flow.callWithoutReturn': {
    title: 'Chamada sem volta',
    help: 'Uma parte aberta com "Chamar" pode terminar sem "Voltar".',
  },
  'flow.navInOnExit': {
    title: 'Navegação ao sair do slide',
    help: '"Ir para" dentro de "Ao Sair do Slide" é ignorado no jogo.',
  },
  'flow.incomplete': {
    title: 'Verificação incompleta',
    help: 'O jogo tem caminhos demais para conferir até o fim; slides alcançáveis e becos podem estar faltando.',
  },
  'expr.crossSlideBase': {
    title: 'Condição que olha um objeto de outro slide',
    help: 'A condição depende de um objeto de outro slide que começa oculto ou tem texto: no jogo ela usa o valor padrão.',
  },
  'expr.unknownRef': {
    title: 'Condição com objeto ou slide que não existe',
    help: 'A condição cita um objeto que não está em nenhum slide, ou um slide que não existe mais (um slide que não existe nunca foi visitado: "visitou o slide" fica sempre falsa).',
  },
  // W17 (codigo-05): o código nasce no verificador no fechamento da W17 e o texto entra junto
  'expr.typeMismatch': {
    title: 'Comparações com valor de outro tipo',
    help: 'A condição compara uma variável com um valor de outro tipo (um Número com um texto entre aspas, por exemplo): no jogo "é igual a" nunca vale. Troque o valor por um do tipo da variável (o tipo aparece em Jogo › Variáveis).',
  },
  'touch.smallTarget': {
    title: 'Botões pequenos para o dedo',
    help: 'Menores que 44 px no celular e sem espaço livre em volta para o toque ser ampliado.',
  },
  'text.overflowRisk': {
    title: 'Texto que pode não caber',
    help: 'Com a fonte livre usada na internet, o texto pode passar da caixa. Confira em "Ver como celular".',
  },
  'privacy.metadata': {
    title: 'E-mail nos dados do projeto',
    help: 'Um e-mail aparece nos dados; publicar o deixaria visível.',
  },
  'project.notice': {
    title: 'Outros avisos do projeto',
    help: 'Redirecionamentos, capa ou módulos que apontam para algo que não existe.',
  },
  'flow.inertNav': {
    title: 'Botões que não recebem o toque',
    help: 'Num slide de fala ("tocar em qualquer lugar"), tocar neste botão avança a fala em vez de seguir o link dele. Marque o botão em Jogo › Recebe Toque.',
  },
  'flow.navShadowed': {
    title: 'Navegação que nunca acontece',
    help: 'Na mesma lista de ações há outra navegação depois desta, e a última sempre vence.',
  },
  'flow.hiddenOnlyByNext': {
    title: 'Ocultos alcançados só por "Próximo"',
    help: 'Um slide oculto que só se alcança pelo "Próximo" de outro oculto.',
  },
  // F5 (camada de VN): os códigos nascem no verificador (P03) e o texto entra junto
  // (docs/CONTRATO_MUDANCAS.md, "Pedidos da W8": ADIADO para a P03)
  'vn.worldOnLayoutSlot': {
    title: 'Ação que mexe na caixa de fala para sempre',
    help: 'Mostrar, ocultar, mover ou trocar o texto de um objeto do layout de fala vale em todas as falas seguintes até o fim do capítulo, por cima da fala. Para mudar só uma fala, mude o objeto nela (Aplicar a: Só nesta fala).',
  },
  'vn.worldPoseVsOverride': {
    title: 'Mover pelo jogo anula os passos de movimento',
    help: 'Uma ação "Mover" de um objeto vale depois das poses que os passos de movimento dão a ele e desfaz essas poses. Mova pelos passos (arrastando no slide) ou tire a ação.',
  },
  'vn.portraitMissing': {
    title: 'Retrato vazio',
    help: 'O layout tem lugar para o retrato de quem fala, mas o personagem não tem imagem para esta expressão. Dê um ícone ou as imagens das expressões em Jogo › Personagens.',
  },
  'vn.balloonNoAnchor': {
    title: 'Balão que não aponta para ninguém',
    help: 'A fala usa um layout de balão, mas não diz de quem é o balão: ele fica parado no lugar do modelo. Escolha de quem é a fala no Painel de Fala.',
  },
  'vn.chainNearLimit': {
    title: 'Falas encadeadas perto do limite',
    help: 'Uma sequência de slides vinculados um no outro (página de narração ou conversa, passos de movimento, falas depois de um passo) tem quase 64 ligações. Antes de chegar ao limite, desvincule um slide do meio (Desvincular só a herança mantém o layout e a fala). Começar uma página nova não encurta a sequência.',
  },
  'vn.overrideNoop': {
    title: 'Mudanças iguais ao que já vem de cima',
    help: 'Um slide vinculado guarda uma mudança igual ao que ele já herda: não muda nada. Restaurar herança limpa.',
  },
  'vn.layoutUnused': {
    title: 'Layouts de jogo sem uso',
    help: 'Nenhum slide usa este layout. Se não for usar, pode apagar em Layouts de Jogo.',
  },
  'vn.characterUnused': {
    title: 'Personagens que não aparecem',
    help: 'Nenhuma fala usa este personagem e as imagens dele não aparecem em nenhum slide.',
  },
  // F6 (L03): os códigos nascem no verificador e o texto entra junto (PLANO_F6 §3, matriz: L03)
  'logic.varUndeclared': {
    title: 'Condições com variável que não existe',
    help: 'Uma condição, rótulo ou barra usa um nome de variável que não está em Jogo › Variáveis (erro de digitação? variável apagada?). No jogo ela não funciona: crie a variável ou corrija o nome.',
  },
  'logic.hudOnEnterWrites': {
    title: 'HUD que muda o jogo ao aparecer',
    help: '"Ao Entrar no Slide" do HUD do capítulo roda toda vez que o HUD aparece, inclusive ao carregar um jogo salvo: mudar variável, dar item, salvar ou ir para outro slide ali repete a mudança. Use o valor inicial da variável (Jogo › Variáveis).',
  },
  'flow.tapAnywhereMenu': {
    title: 'Slides de fala que viraram menu',
    help: 'O slide avança "Ao tocar em qualquer lugar" e tem dois ou mais botões que levam a lugares diferentes (ou escolhas): tocar fora dos botões avança sem o jogador escolher. Desligue "Ao tocar em qualquer lugar" (Transições › Avançar Slide).',
  },
  'logic.conditionConstant': {
    title: 'Condições que nunca mudam',
    help: 'A condição só depende de valores fixos ou de variáveis que nada muda: é sempre verdadeira ou sempre falsa. Um "Mostrar na sequência só quando…" sempre falso esconde o slide; um "Só deixar avançar quando…" sempre falso trava o jogo.',
  },
  'logic.watchSelfTrigger': {
    title: 'Regras que disparam a si mesmas',
    help: 'A regra observa uma variável e muda essa mesma variável sem condição: ela dispara de novo, em cadeia, até o jogo parar a repetição. Ponha uma condição na regra ou mude outra variável.',
  },
  'logic.hudCoversUi': {
    title: 'HUD por cima de botões',
    help: 'Um botão do HUD do capítulo fica em cima de um botão, escolha ou campo de um slide (ou de um minigame que mostra o HUD): o toque vai para o HUD. Mova o botão do HUD (Jogo › HUD do Capítulo).',
  },
  'logic.itemUnknown': {
    title: 'Itens que não estão na tabela',
    help: '"Dar item", "Tirar item" ou "tem o item" usa um item que não está na tabela de itens da mochila: a imagem dele não aparece no inventário. Escolha o item na lista.',
  },
  'anim.clickGroupInDialogue': {
    title: 'Animações "Ao Clicar" que nunca começam',
    help: 'Num slide de fala o toque avança a fala e não dispara animações "Ao Clicar". Mude o início para "Com o Anterior" ou "Após o Anterior" (Animações) ou ligue "Após" em Transições › Avançar Slide.',
  },
  'anim.triggerNotUi': {
    title: 'Gatilhos que avançam o slide',
    help: 'Num slide que avança "Ao tocar em qualquer lugar", o objeto do Gatilho (Animações › Gatilho › Ao Clicar em) precisa de "Recebe Toque" (Jogo › Recebe Toque): sem ele, tocar no objeto avança o slide e a animação nunca toca.',
  },
  'logic.imageExprAssets': {
    title: 'Imagens calculadas sem lista conhecida',
    help: '"Trocar imagem conforme…" usa uma conta da qual não dá para saber quais imagens podem aparecer: o site publicado leva todas as imagens do projeto. Use imagens fixas ou uma coluna de imagens de uma tabela (Jogo › Dados).',
  },
  'logic.meterRange': {
    title: 'Barras que nunca enchem',
    help: 'A barra tem o máximo menor ou igual ao mínimo.',
  },
  'logic.tableType': {
    title: 'Dados fora do tipo da coluna',
    help: 'Uma célula de tabela (Jogo › Dados) tem um valor de outro tipo que o da coluna (texto onde devia ter número, por exemplo).',
  },
  'text.smallOnPhone': {
    title: 'Texto pequeno no celular',
    help: 'Num celular deitado o slide fica com uns dois terços do tamanho: um texto de 14 pt vira uns 9 px, difícil de ler (o mínimo confortável é 12 px, uns 18 pt). Confira em "Ver como celular".',
  },
  'logic.varNeverWritten': {
    title: 'Variáveis que nada muda',
    help: 'A variável é usada em condições, rótulos ou barras, mas nenhuma ação, campo ou minigame muda o valor dela: vale sempre o valor inicial.',
  },
  'logic.varNeverRead': {
    title: 'Variáveis que nada usa',
    help: 'Ações mudam a variável, mas nenhuma condição, rótulo, barra ou regra usa o valor dela.',
  },
  'logic.linkIntoConditional': {
    title: 'Links para slides com condição de sequência',
    help: 'O slide tem "Mostrar na sequência só quando…", mas um link leva direto a ele: o link entra mesmo com a condição falsa (a condição só vale para o "Próximo slide").',
  },
  'logic.hudIgnoredField': {
    title: 'Configurações que o HUD ignora',
    help: 'O slide do HUD tem avanço, minigame, desafio, escolhas, temporizadores ou regras: no HUD isso não vale (ele só mostra o placar, a vida e os botões).',
  },
  'script.opaque': {
    title: 'Scripts que o Verificar não lê',
    help: 'O minigame ou a macro é um script: o Verificar não enxerga o que o código lê ou muda, e conta com todos os resultados dele.',
  },
  // W17 (codigo-06): o código nasce no verificador no fechamento da W17 e o texto entra junto
  'script.varUndeclared': {
    title: 'Scripts que gravam variável que não existe',
    help: 'Um script muda uma variável que não está em Jogo › Variáveis: o valor vale enquanto se joga, mas não vai para o jogo salvo e some ao carregar. Crie a variável (Jogo › Variáveis) ou corrija o nome no script.',
  },
  // --- F8.16: os avisos novos do Verificar (as entradas são da F8.16) -------------------------------------------
  'flow.inescapableLoop': {
    title: 'Laços sem saída',
    help: 'Alguns slides levam só uns aos outros: depois da primeira volta, nenhuma escolha nem botão sai dali e o jogador fica preso. Acontece quando um menu fica só num dos ramos de um "se/senão" — ponha o menu em todos os ramos (ou num slide próprio) ou dê uma saída ao laço.',
  },
  'asset.distorted': {
    title: 'Imagens esticadas',
    help: 'A caixa da imagem não tem a proporção do arquivo: ela aparece achatada ou esticada. Ajuste a caixa (arraste segurando Shift) ou recorte a imagem. Em jogo importado do PowerPoint, a imagem já era assim no original.',
  },
  'object.underDialogue': {
    title: 'Objetos escondidos sob a caixa de fala',
    help: 'Mais da metade do objeto fica embaixo da caixa de fala (no tamanho de texto normal e no maior): o jogador quase não o vê. Suba o objeto ou ponha-o numa camada acima.',
  },
  'vn.inheritsUnreached': {
    title: 'Palco herdado de um slide fora do caminho',
    help: 'O slide copia o palco (personagens, cenário) de um slide que não leva até ele: o jogador chega aqui por outro caminho e vê pessoas ou objetos que não estavam na cena. Corte a herança (Desvincular) ou herde de um slide do caminho.',
  },
  'expr.passageOutside': {
    title: 'Condições de passagem lidas fora da cena',
    help: '"Aqui", "vezes" e "escolhido" só valem dentro da seção do slide citado, e a variável de seção só vale dentro da sua seção: fora dela a condição é sempre falsa (ou o valor inicial). Mova a condição para a seção certa ou use "visitado".',
  },
  'expr.exclusiveVisited': {
    title: 'Ecos de escolha que podem mentir',
    help: 'As condições perguntam se o jogador "visitou" cada destino do mesmo menu. Se ele voltar ao menu e escolher outro, os dois ficam visitados e as duas frases valem. Use "escolhido" (a última escolha do menu) ou trate o caso "os dois".',
  },
  'content.intensity': {
    title: 'Tremores e flashes por cena',
    help: 'Quantos tremores e flashes cada cena tem, por minuto de leitura, e quais caem com uma tela cheia aberta. Ajuda a dosar a intensidade; quem joga pode desligá-los nas Configurações.',
  },
  'asset.branchOnly': {
    title: 'Telas cheias que só aparecem num ramo',
    help: 'Estas ilustrações só aparecem depois de uma escolha (citada): quem escolhe outra coisa nunca as vê. Confira se é isso mesmo (e a galeria, se houver).',
  },
  'content.sensitive': {
    title: 'Imagens marcadas como sensíveis',
    help: 'Com a opção "Reduzir conteúdo sensível" ligada, cada uma troca pela alternativa (ou some, sem alternativa); o texto não muda. Se o projeto não declara essa opção do jogo, a troca nunca acontece.',
  },
  'chapter.endsAtTitle': {
    title: 'Capítulos que terminam na tela de título',
    help: 'O fim do capítulo volta à tela de título e o próximo capítulo só abre pela tela Capítulos. Em "Renomear Capítulo › Ao terminar este capítulo", escolha "Seguir para o próximo capítulo".',
  },
  'links.relative': {
    title: 'Links "Próximo/Anterior" de hubs e menus',
    help: 'Botões de menus, hubs e salas que levam ao slide seguinte ou anterior pela ORDEM dos slides ("voltar ao hub" com "Slide anterior", por exemplo): inserir ou mover slides muda o destino deles sem aviso. "Converter em links fixos" troca cada um por "Ir para" o slide de agora — depois disso, inserir slides no meio não muda mais para onde eles levam (um Ctrl+Z desfaz). Os "Próximo slide" das sequências comuns ficam como estão: um slide inserido no meio da sequência entra nela.',
  },
};

const ORDER = Object.keys(FINDING_TEXT) as FindingCode[];
const LEVEL_RANK: Record<FindingLevel, number> = { error: 0, warning: 1, info: 2 };

const levelOf = (code: FindingCode, severity: VerifyIssue['severity']): FindingLevel => {
  // link quebrado do usuário = aviso no editor (não impede salvar nem publicar)
  if (code === 'flow.deadLink') return 'warning';
  return severity === 'error' ? 'error' : severity === 'warn' ? 'warning' : 'info';
};

/**
 * Slide e objeto citados no `path` da integridade (`slide <id> <onde> (<objeto>)`, `slide <id>.timeline`,
 * `slide <id> <objeto>`). IDs de slide têm pontos (`ep3.s2680`): o sufixo `.<campo>` sai até achar um
 * slide que existe.
 */
export function placeOfIntegrityPath(
  path: string,
  hasSlide: (id: string) => boolean,
): { slide?: SlideId; object?: ObjectId } {
  if (!path.startsWith('slide ')) return {};
  const rest = path.slice('slide '.length);
  const [first = '', second] = rest.split(' ');
  let slide = first;
  while (slide && !hasSlide(slide)) {
    const dot = slide.lastIndexOf('.');
    slide = dot > 0 ? slide.slice(0, dot) : '';
  }
  if (!slide) return {};
  const paren = /\(([^()\s]+)\)$/.exec(rest)?.[1];
  const object = paren ?? (second && second.startsWith(`${slide}/`) ? second : undefined);
  return { slide, ...(object ? { object } : {}) };
}

const OBJECT_REF = /^(objeto inexistente|objeto de mídia inexistente|nenhum objeto com identidade)/;

/** Onde a ação está (`ActionSite.where` do formato) → pt-BR, com o vocabulário da interface. */
const WHERE: readonly (readonly [RegExp, string])[] = [
  [/visibleWhen/, 'na condição de aparecer do objeto'],
  [/^object\.click/, 'ao tocar/clicar no objeto'],
  [/^object\.hover/, 'ao passar o dedo/mouse'],
  [/link/, 'no link do texto'],
  [/^slide\.onEnter/, 'em "Ao Entrar no Slide"'],
  [/^slide\.onExit/, 'em "Ao Sair do Slide"'],
  [/^advance/, 'ao tocar na fala'],
  [/^(module|challenge)/, 'no resultado do minigame/desafio'],
  [/onSubmit/, 'no campo de texto'],
  [/^(slide\.)?input\./, 'numa tecla do slide'],
  [/choice/, 'numa escolha'],
];

const whereText = (where: string | undefined): string | undefined =>
  where === undefined ? undefined : WHERE.find(([re]) => re.test(where))?.[1];

/** Nome de um slide para a mensagem ("Episódio 1 · Slide 12 · Parque"); `undefined` = mostra o ID. */
export type SlideNamer = (id: string) => string | undefined;

const noNames: SlideNamer = () => undefined;

/** IDs de slide numa lista do verificador ("a.s1, a.s2 e mais 3") → os nomes. */
function slideList(list: string, name: SlideNamer): string {
  return list.replace(/[A-Za-z0-9_-]+\.[A-Za-z0-9_.-]*[A-Za-z0-9_-]/g, (id) => name(id) ?? id);
}

/** Uma navegação do verificador (`goto ep1.s12`, `next → ep1.s13`…) com os nomes da interface. */
export function navText(desc: string, name: SlideNamer = noNames): string {
  const [head = '', ...rest] = desc.trim().split(' → ');
  const dest = rest.length ? ` (${slideList(rest.join(' → '), name)})` : '';
  const [verb = '', arg] = head.split(' ');
  const to = arg ? (name(arg) ?? arg) : '?';
  switch (verb) {
    case 'goto':
      return `"Ir para: ${to}"`;
    case 'call':
      return `"Ir e voltar: ${to}"`;
    case 'next':
      return `"Próximo slide"${dest}`;
    case 'prev':
      return `"Slide anterior"${dest}`;
    case 'first':
      return '"Primeiro slide"';
    case 'last':
      return '"Último slide"';
    case 'lastViewed':
      return '"Último slide exibido"';
    case 'return':
      return '"Voltar" (de um "Ir e voltar")';
    case 'endShow':
      return '"Finalizar apresentação"';
    case 'gameOver':
      return '"Fim de jogo"';
    case 'newGame':
      return '"Novo jogo"';
    case 'startChapter':
      return arg ? `"Começar o capítulo ${arg}"` : '"Começar o capítulo"';
    case 'randomGoto':
      return '"Ir para um slide sorteado"';
    default:
      return 'uma navegação';
  }
}

/** Destinos do toque de um slide de fala (`flow.inertNav`): slides, `endShow`, `@lastViewed`, `dynamic:…`. */
function tapText(list: string, name: SlideNamer): string {
  if (list === 'nenhum destino') return 'lugar nenhum';
  return list
    .split(/, | e mais /)
    .flatMap((k) => {
      if (/^\d+$/.test(k)) return [];
      if (k === 'endShow') return ['o fim da apresentação'];
      if (k.startsWith('@')) return ['o último slide exibido'];
      if (k.startsWith('dynamic:')) return ['um destino variável'];
      return [name(k) ?? k];
    })
    .join(', ');
}

/** "38.4" → "38,4 pt" (número em pt-BR). */
const pt = (n: string): string => `${n.replace('.', ',')} pt`;

/** Integridade do projeto → pt-BR (estrutura e avisos fora dos slides). */
const INTEGRITY_TEXT: readonly (readonly [RegExp, (m: RegExpExecArray) => string])[] = [
  [/^arquivo da seção (\S+) não foi fornecido/, (m) => `A seção ${m[1]} do projeto não foi encontrada.`],
  [/^ordem\/conjunto de slides difere/, () => 'A lista de slides de uma seção não bate com o arquivo dela.'],
  [/^lista de ocultos difere/, () => 'A lista de slides ocultos de uma seção não bate com o arquivo dela.'],
  [/^slide duplicado: (\S+)/, (m) => `Dois slides com o mesmo identificador (${m[1]}).`],
  [/^objeto duplicado: (\S+)/, (m) => `Dois objetos com o mesmo identificador (${m[1]}).`],
  [/^arquivo de seção (\S+) não está declarado/, (m) => `Há um arquivo de seção que o projeto não usa (${m[1]}).`],
  [/^slide inicial inexistente/, () => 'O jogo começa num slide que não existe mais.'],
  [/^slide inicial do capítulo inexistente/, () => 'Um capítulo começa num slide que não existe mais.'],
  [/^slide de pausa inexistente/, () => 'A tela de pausa de um capítulo não existe mais.'],
  [/^slide de pausa \S+ está em outro capítulo/, () => 'A tela de pausa de um capítulo está em outro capítulo.'],
  [/^capítulo inexistente: (\S+)/, (m) => `Cita um capítulo que não existe (${m[1]}).`],
  [/^alias "([^"]+)" colide/, (m) => `O nome antigo "${m[1]}" de uma variável renomeada é igual ao de outra variável.`],
  [/^slide inexistente: (\S+)/, (m) => `Aponta para um slide que não existe mais (${m[1]}).`],
  [/^objeto inexistente: (\S+)/, (m) => `Aponta para um objeto que não existe mais (${m[1]}).`],
  [/^variável não declarada: (\S+)/, (m) => `Usa a variável "${m[1]}", que não existe (Jogo › Variáveis).`],
  [/^(capa: )?asset inexistente/, () => 'Usa uma imagem ou um som que não está mais no projeto.'],
  [/^\S+ não é mídia/, () => 'Uma ação de vídeo/som aponta para um objeto que não é vídeo nem som.'],
  [/^faixa inexistente: (\S+)/, (m) => `Usa uma música que não existe mais (${m[1]}).`],
  [/^faixa (\S+): asset inexistente/, (m) => `O arquivo da música ${m[1]} não está mais no projeto.`],
  [/^módulo não declarado: (\S+)/, (m) => `Usa um minigame que o projeto não tem (${m[1]}).`],
  [/^alvo de efeito fora do slide/, () => 'Uma animação aponta para um objeto que não está neste slide.'],
  [/^gatilho fora do slide/, () => 'Uma animação começa pelo toque num objeto que não está neste slide.'],
  [/^zona de início fora do slide/, () => 'A área de início do toque aponta para um objeto que não está neste slide.'],
  [/^item de escolha fora do slide/, () => 'Uma escolha aponta para um objeto que não está neste slide.'],
  [/^capa: o asset \S+ não é imagem/, () => 'A capa (Jogo › Tela de Título) não é uma imagem.'],
  [
    /^redireciona um slide que existe: (\S+)/,
    (m) => `Um redirecionamento de saves sai de um slide que ainda existe (${m[1]}).`,
  ],
  [
    /^redireciona um objeto que existe: (\S+)/,
    (m) => `Um redirecionamento de saves sai de um objeto que ainda existe (${m[1]}).`,
  ],
  [
    /^before \(\d+\) > contentVersion/,
    () => 'Uma correção de saves foi marcada para uma versão do conteúdo que ainda não existe.',
  ],
];

/** Parte do projeto pelo caminho da integridade (`$.redirects…`) — para os achados fora dos slides. */
const PROJECT_PART: readonly (readonly [RegExp, string])[] = [
  [/^\$\.redirects/, 'redirecionamentos de saves'],
  [/^\$\.cover/, 'capa'],
  [/^\$\.tracks/, 'músicas'],
  [/^\$\.variables/, 'variáveis'],
  [/^\$\.chapters/, 'capítulos'],
  [/^\$\.start/, 'início do jogo'],
  [/^\$\.saveFixups/, 'correções de saves'],
  [/^\$\.layouts/, 'layouts'],
];

/** Texto da integridade para o painel; `path` dá a parte do projeto quando o achado não é de um slide. */
export function integrityText(message: string, path = ''): string {
  const part = path.startsWith('slide ') ? undefined : PROJECT_PART.find(([p]) => p.test(path))?.[1];
  for (const [re, text] of INTEGRITY_TEXT) {
    const m = re.exec(message);
    if (!m) continue;
    const t = text(m);
    // a frase que já diz a parte ("Um redirecionamento de saves…", "A capa…") não repete
    const says = part !== undefined && t.toLowerCase().includes(part.slice(0, 6));
    return part && !says ? `${t.replace(/\.$/, '')} (${part}).` : t;
  }
  return `Problema nos dados do projeto${part ? ` (${part})` : ''}: ${message}.`;
}

/**
 * O achado em pt-BR para quem não programa, POR CÓDIGO, com o vocabulário da interface ("Recebe Toque",
 * "Ao Sair do Slide", "Ir para"), sem nome de campo do JSON nem referência a documento interno. Mensagem
 * que não bate com o molde conhecido = a frase geral do código (nunca o texto cru do verificador).
 * `name` troca IDs de slide pelos nomes que o painel mostra.
 */
export function friendlyMessage(code: FindingCode, message: string, name: SlideNamer = noNames): string {
  // código que o painel não conhece (verificador mais novo que o editor): uma frase geral
  const known = (FINDING_TEXT as Partial<Record<string, { title: string }>>)[code];
  const generic = `${known?.title ?? 'Achado do verificador'}.`;
  switch (code) {
    case 'flow.deadLink': {
      const m = /^(slide|capítulo) inexistente: (\S+)(?: \((.*)\))?$/.exec(message);
      if (!m) return 'Leva a um slide que não existe mais.';
      const where = whereText(m[3]);
      return `Leva a ${m[1] === 'slide' ? 'um slide' : 'um capítulo'} que não existe (${m[2]})${where ? ` — ${where}` : ''}`;
    }
    case 'ref.object': {
      const m = /^(objeto|objeto de mídia) inexistente: (\S+)/.exec(message);
      if (m) return `${m[1] === 'objeto' ? 'Usa um objeto' : 'Toca uma mídia'} que não existe mais (${m[2]})`;
      const id = /^nenhum objeto com identidade "([^"]+)"/.exec(message);
      if (id) return `Cita o objeto "${id[1]}", que não existe em nenhum slide.`;
      return 'Usa um objeto que não existe mais.';
    }
    case 'flow.unreachable':
      return message.startsWith('slide oculto')
        ? 'Slide oculto que nenhum botão ou ação abre (rascunho?).'
        : 'Nenhum caminho a partir do começo do jogo chega a este slide.';
    case 'flow.deadEnd':
      return 'O jogador chega aqui e não tem como sair: nenhum botão, toque ou ação leva a outro slide (só a pausa).';
    case 'flow.hiddenOnlyByNext': {
      const from = /a partir de (.+?) \(/.exec(message)?.[1];
      return `Este slide oculto só aparece pelo "Próximo slide" de outro slide oculto${from ? ` (${slideList(from, name)})` : ''}: confira se os ocultos estão na ordem certa.`;
    }
    case 'flow.callWithoutReturn': {
      const a = /^\S+ é chamado \(call\) por (.+), mas a região chamada \((\d+) slide/.exec(message);
      if (a)
        return `Este trecho é aberto com "Ir e voltar" (por ${slideList(a[1] ?? '', name)}), mas nenhum dos ${a[2]} slides dele tem "Voltar": o jogo não volta para onde estava.`;
      const b = /a partir de (.+) \(início \S+\) chega a (\S+),/.exec(message);
      if (b)
        return `O trecho aberto com "Ir e voltar" (por ${slideList(b[1] ?? '', name)}) chega a ${slideList(b[2] ?? '', name)}, fora dele, sem passar por "Voltar".`;
      return 'Um trecho aberto com "Ir e voltar" pode terminar sem "Voltar".';
    }
    case 'flow.navInOnExit': {
      const nav = /^navegação "([^"]+)"/.exec(message)?.[1];
      return `${nav ? navText(nav, name) : 'Uma navegação'} em "Ao Sair do Slide" não acontece no jogo: ponha a navegação num botão ou em "Ao Entrar no Slide".`;
    }
    case 'flow.navShadowed': {
      const m = /^navegação "([^"]+)" \(([^)]*)\)/.exec(message);
      const where = whereText(m?.[2]);
      return `${m?.[1] ? navText(m[1], name) : 'Uma navegação'}${where ? ` (${where})` : ''} nunca acontece: outra navegação depois dela, na mesma lista de ações, sempre vence.`;
    }
    case 'flow.inertNav': {
      const m = /: ((?:"[^"]+"(?:, )?)+) nunca acontece \(o toque leva a (.+)\)/.exec(message);
      const lost = m?.[1] ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => navText(x[1] ?? '', name)).join(', ') : '';
      const tap = m?.[2] ? ` (tocar na fala leva a ${tapText(m[2], name)})` : '';
      if (/input\.confirm/.test(message))
        return `Neste slide de fala, Enter e Espaço avançam a fala: ${lost || 'a navegação da tecla'} nunca acontece${tap}.`;
      return `Neste slide de fala, tocar no botão avança a fala: ${lost || 'a navegação dele'} nunca acontece${tap}. Para o botão funcionar, ligue Jogo › Recebe Toque nele.`;
    }
    case 'flow.incomplete':
      return 'O jogo tem caminhos demais para conferir até o fim: a lista de slides que ninguém alcança e a de becos sem saída podem estar incompletas.';
    case 'expr.crossSlideBase':
    case 'expr.unknownRef': {
      // W17 (codigo-01): visited("<slide que não existe>") — "visitou o slide" no construtor de condições
      const v =
        /^visited\("([^"]*)"\) em (.+?)(?: do capítulo (\S+)(?: «([^»]*)»)?)?: não é slide do projeto(?: \(excluído; os saves vão para (\S+)\))?/.exec(
          message,
        );
      if (v) {
        const [, ref = '', site = '', chapterId, chapterTitle, to] = v;
        const where = logicWhere(site, chapterTitle ?? chapterId);
        const fix = to
          ? ` Ele foi excluído e os jogos salvos foram para ${name(to) ?? to}: troque a condição para esse slide.`
          : ' Escolha outro slide na condição.';
        return `A condição "visitou o slide ${ref}"${where ? ` (${where})` : ''} cita um slide que não existe: ela fica sempre falsa.${fix}`;
      }
      const m = /^(visible|textOf)\("([^"]*)"\) em ([^:]+): (.*)$/.exec(message);
      if (!m) return generic;
      const [, fn = '', ref = '', site = '', problem = ''] = m;
      const what = fn === 'visible' ? `A condição "${ref} está visível"` : `A condição que lê o texto de "${ref}"`;
      const where = whereText(site.split(' > ')[0]);
      const at = where ? ` (${where})` : '';
      if (code === 'expr.unknownRef') return `${what}${at} cita um objeto que não existe em nenhum slide.`;
      const fallback = fn === 'visible' ? 'que ele está visível' : 'que o texto dele é vazio';
      const why = /OCULTA/.test(problem)
        ? 'começa oculto'
        : /visibleWhen/.test(problem)
          ? 'só aparece com uma condição'
          : 'tem texto';
      const slide = /o objeto está em (\S+) e tem/.exec(problem)?.[1];
      const there = slide ? `de ${name(slide) ?? slide}` : 'que só existe em outros slides';
      return `${what}${at} olha um objeto ${there}, que ${why}: fora daquele slide o jogo considera sempre ${fallback}.`;
    }
    case 'expr.typeMismatch': {
      const m =
        /^comparação (\S+) (==|!=|<=|>=|<|>) (.+) em (.+?)(?: do capítulo (\S+)(?: «([^»]*)»)?)?: "[^"]+" é (número|texto|sim\/não) e .+ é (número|texto|sim\/não) — (.+)$/.exec(
          message,
        );
      if (!m) return generic;
      const [, v = '', op = '', lit = '', site = '', chapterId, chapterTitle, type = '', kind = '', what = ''] = m;
      const where = logicWhere(site, chapterTitle ?? chapterId);
      const opText = CONDITION_OP_TEXT[op] ?? op;
      const typeName = type === 'número' ? 'Número' : type === 'texto' ? 'Texto' : 'Sim/Não';
      const want =
        type === 'número' ? 'um número (sem aspas)' : type === 'sim/não' ? 'sim ou não' : 'um texto (entre aspas)';
      const effect = what.startsWith('nunca')
        ? 'ela nunca vale'
        : what.startsWith('é sempre')
          ? 'ela sempre vale'
          : 'o jogo não consegue comparar e a ação não roda';
      return `A condição "${v} ${opText} ${lit}"${where ? ` (${where})` : ''} compara a variável "${v}" (${typeName}) com ${kind === 'texto' ? 'um texto' : kind === 'número' ? 'um número' : 'um sim/não'}: ${effect}. Compare com ${want}.`;
    }
    case 'touch.smallTarget': {
      const m = /^(alvo de clique|campo de texto) de ([\d.,]+)×([\d.,]+) pt \(mínimo ([\d.,]+) pt\) (.*)$/.exec(
        message,
      );
      if (!m) return generic;
      const [, what = '', w = '', h = '', min = '', why = ''] = m;
      const because = /não amplia/.test(why)
        ? 'e o celular não aumenta campos de texto'
        : /desligada/.test(why)
          ? 'e a ampliação do toque está desligada'
          : 'e não há espaço livre em volta para o toque ser ampliado (encosta em outros objetos)';
      return `${what === 'campo de texto' ? 'Campo de texto' : 'Botão'} de ${w.replace('.', ',')}×${pt(h)}: menor que o mínimo de ${pt(min)} para o dedo, ${because}.`;
    }
    case 'text.overflowRisk': {
      const m =
        /^(texto|linha) estimad[ao] em (\d+) pt de (?:altura|largura) com a substituta \(cabia: (\d+) pt\) numa caixa de (\d+) pt(?: sem quebra)? — (.*)$/.exec(
          message,
        );
      if (!m) return generic;
      const [, kind = '', after = '', before = '', box = '', fonts = ''] = m;
      return kind === 'texto'
        ? `Com a fonte usada na internet (${fonts}) o texto fica com uns ${pt(after)} de altura numa caixa de ${pt(box)} (com a fonte original: ${pt(before)}).`
        : `Com a fonte usada na internet (${fonts}) uma linha fica com uns ${pt(after)} de largura numa caixa de ${pt(box)} sem quebra de linha (com a fonte original: ${pt(before)}).`;
    }
    case 'privacy.localPath': {
      const shown = /: "(.*)"$/.exec(message)?.[1];
      const quote = shown ? ` ("${shown}")` : '';
      return message.startsWith('caminho de pasta de usuário')
        ? `Os dados guardam o caminho de uma pasta deste computador${quote}; publicar mostraria esse caminho.`
        : `Os dados guardam o caminho de uma pasta${quote}; publicar mostraria esse caminho.`;
    }
    case 'privacy.metadata': {
      const shown = /: "(.*)"$/.exec(message)?.[1];
      return `Um e-mail aparece nos dados do projeto${shown ? ` ("${shown}")` : ''}; publicar o deixaria visível.`;
    }
    case 'font.unlicensed': {
      let m = /^"([^"]+)" é substituída por "([^"]+)", fonte proprietária/.exec(message);
      if (m)
        return `A fonte "${m[1]}" é trocada na internet por "${m[2]}", que é da Microsoft/Monotype e não pode ser publicada: escolha uma fonte livre em Página Inicial › Substituir Fonte.`;
      m = /^substituta "([^"]+)" \(de "([^"]+)"\)/.exec(message);
      if (m)
        return `A fonte "${m[1]}" (no lugar de "${m[2]}") não tem um arquivo livre conhecido para ir junto com o site.`;
      m = /^face própria "([^"]+)" é fonte proprietária/.exec(message);
      if (m) return `A fonte "${m[1]}" incluída no projeto é da Microsoft/Monotype e não pode ser publicada.`;
      m = /^face própria "([^"]+)" sem licença/.exec(message);
      if (m) return `A fonte "${m[1]}" incluída no projeto não diz qual é a licença dela.`;
      m = /^asset de fonte \S+ \(([^)]+)\)/.exec(message);
      if (m)
        return `O arquivo de fonte "${m[1]}" não tem licença livre declarada (as fontes embutidas do PowerPoint são da Microsoft/Monotype).`;
      return generic;
    }
    case 'asset.missing': {
      const file = /não existe na pasta do projeto: (\S+)/.exec(message)?.[1];
      if (file) return `O arquivo "${file.split('/').at(-1)}" não está mais na pasta do projeto.`;
      return 'Usa uma imagem ou um som que não está mais no projeto.';
    }
    case 'asset.unsupportedFormat': {
      // a frase do formato sem o tipo técnico ("image/emf"): "A imagem «Clip-art» (arquivo "x.emf") num formato…"
      const t = message
        .replace(/,\s*[a-z]+\/[\w.+-]+\)/g, ')')
        .replace(/\s*\([a-z]+\/[\w.+-]+\)/g, '')
        .replace(/ — troque/, '. Troque')
        .trim();
      if (!/navegador não (?:mostra|toca)/.test(t)) return generic;
      return `${t.charAt(0).toUpperCase()}${t.slice(1).replace(/\.?$/, '.')}`;
    }
    case 'project.structure':
    case 'project.notice':
      return integrityText(message);
    case 'links.relative':
      return generic;
    // F5 (camada de VN — P03)
    case 'vn.chainNearLimit': {
      const m = /com (\d+) de (\d+) saltos/.exec(message);
      if (!m) return generic;
      return `Esta sequência de slides vinculados tem ${m[1]} ligações, perto do limite de ${m[2]}: para continuar, desvincule um slide do meio (Desvincular só a herança mantém o layout e a fala). Começar uma página nova não encurta a sequência.`;
    }
    case 'vn.layoutUnused': {
      const m = /^layout «([^»]+)»/.exec(message);
      return m ? `Nenhum slide usa o layout «${m[1]}».` : generic;
    }
    case 'vn.characterUnused': {
      const m = /^personagem «([^»]+)»/.exec(message);
      return m ? `O personagem «${m[1]}» não tem fala e as imagens dele não aparecem em nenhum slide.` : generic;
    }
    case 'vn.portraitMissing': {
      const m = /^fala de «([^»]+)» \(\S+\)(?: \(expressão «([^»]+)»\))? sem imagem: .* do layout «([^»]+)»/.exec(
        message,
      );
      if (!m) return generic;
      const expr = m[2] ? ` para a expressão «${m[2]}»` : '';
      return `«${m[1]}» fala sem imagem${expr}: o retrato do layout «${m[3]}» fica vazio. Dê um ícone ou essa imagem em Jogo › Personagens.`;
    }
    case 'vn.balloonNoAnchor': {
      const layout = /\(layout «([^»]+)»\)/.exec(message)?.[1];
      return `O balão desta fala${layout ? ` (layout «${layout}»)` : ''} não aponta para ninguém e fica no lugar do modelo: escolha de quem é a fala no Painel de Fala.`;
    }
    case 'vn.overrideNoop': {
      const keys = /\(([^)]+)\): não muda nada/.exec(message)?.[1]?.split(', ') ?? [];
      const parts = [...new Set(keys.map((k) => OVERRIDE_TEXT[k]).filter((t) => t !== undefined))];
      const what = parts.length
        ? parts.length === 1
          ? parts[0]
          : `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}`
        : 'uma mudança';
      return `Este slide guarda ${what} de um objeto igual ao que já herda: não muda nada (Restaurar herança limpa).`;
    }
    case 'vn.worldOnLayoutSlot': {
      const m = /^ação de mundo «(\w+)» em .+ \(objeto do layout «([^»]+)»\)/.exec(message);
      if (!m) return generic;
      const verb = WORLD_VERB[m[1] ?? ''] ?? 'Uma ação';
      return `"${verb}" num objeto do layout «${m[2]}» vale em todas as falas seguintes até o fim do capítulo, por cima da fala: para mudar só uma fala, mude o objeto nela.`;
    }
    case 'vn.worldPoseVsOverride': {
      const m = /^setPos do mundo em (?:identidade "([^"]+)"|(\S+)) e pose/.exec(message);
      const target = m?.[1] ?? m?.[2];
      const list = /\(x\/y\) em (.+?): o mundo/.exec(message)?.[1];
      return `"Mover" ${target ? `do objeto "${target}"` : 'de um objeto'} desfaz os passos de movimento${list ? ` de ${slideList(list, name)}` : ''}: mova pelos passos (arrastando no slide) ou tire a ação.`;
    }
    // F6 (L03): a lógica sem código, o HUD e os scripts
    case 'flow.tapAnywhereMenu': {
      const choices = /com escolhas \((\d+)\)/.exec(message)?.[1];
      if (choices)
        return `Este slide avança "Ao tocar em qualquer lugar" e tem ${choices} escolhas: tocar fora delas avança sem o jogador escolher. Desligue "Ao tocar em qualquer lugar" (Transições › Avançar Slide).`;
      const m = /com (\d+) objetos que navegam para (\d+) destinos diferentes \((.+)\): tocar/.exec(message);
      if (!m) return generic;
      return `Este slide avança "Ao tocar em qualquer lugar" e tem ${m[1]} botões que levam a ${m[2]} lugares diferentes (${slideList(m[3] ?? '', name)}): tocar fora deles avança sem o jogador escolher. Desligue "Ao tocar em qualquer lugar" (Transições › Avançar Slide) para o slide virar um menu.`;
    }
    case 'anim.clickGroupInDialogue': {
      const n = Number(/^(\d+) grupos?/.exec(message)?.[1] ?? '0');
      const what = n > 1 ? `${n} grupos de animação "Ao Clicar"` : 'A animação "Ao Clicar"';
      return `${what} deste slide de fala nunca ${n > 1 ? 'começam' : 'começa'}: o toque avança a fala. Mude o início para "Com o Anterior" ou "Após o Anterior" (Animações) ou ligue "Após" em Transições › Avançar Slide.`;
    }
    case 'anim.triggerNotUi': {
      const obj = /^«(.*)» dispara/.exec(message)?.[1];
      return `Tocar em ${obj ? `"${obj}"` : 'o objeto do Gatilho'} avança o slide em vez de disparar a animação dele: este slide avança "Ao tocar em qualquer lugar". Selecione o objeto e ligue Jogo › Recebe Toque.`;
    }
    case 'text.smallOnPhone': {
      const m = /^(\d+) textos? com menos de (\d+) px .*o menor tem ([\d.]+) px — «(.*)»$/.exec(message);
      if (!m) return generic;
      const px = (m[3] ?? '').replace('.', ',');
      return `${m[1] === '1' ? 'Um texto fica' : `${m[1]} textos ficam`} com menos de ${m[2]} px num celular deitado (o menor: ${px} px — «${m[4]}»): aumente a fonte para ficar legível.`;
    }
    case 'logic.varUndeclared': {
      // o lugar pode ter `:`/`[id]` (temporizador, regra) e, na Regra do Capítulo, o capítulo (sem slide para abrir)
      const m = /^variável não declarada "([^"]+)" em (.+?)(?: do capítulo (\S+)(?: «([^»]*)»)?)?: "/.exec(message);
      if (!m) return generic;
      const where = logicWhere(m[2] ?? '', m[4] ?? m[3]);
      return `Usa a variável "${m[1]}", que não existe${where ? ` (${where})` : ''}: crie em Jogo › Variáveis ou corrija o nome.`;
    }
    case 'logic.varNeverWritten': {
      const v = /^variável "([^"]+)"/.exec(message)?.[1];
      const init = /valor inicial \((.*)\)$/.exec(message)?.[1];
      return v ? `A variável "${v}" é usada, mas nada muda o valor dela: ${initialText(init)}.` : generic;
    }
    case 'logic.varNeverRead': {
      const v = /^variável "([^"]+)"/.exec(message)?.[1];
      return v ? `A variável "${v}" é mudada, mas nenhuma condição, rótulo, barra ou regra usa o valor dela.` : generic;
    }
    case 'logic.conditionConstant': {
      const m =
        /^condição "(.*)" \(([^)]*)\)(?: do capítulo (\S+)(?: «([^»]*)»)?)? é sempre (verdadeira|falsa): (.*)$/.exec(
          message,
        );
      if (!m) return generic;
      const where = logicWhere(m[2] ?? '', m[4] ?? m[3]);
      const [why = '', after] = (m[6] ?? '').split(' — ');
      const deps = why.replace('que nada escreve', 'que nada muda');
      return `A condição "${m[1]}"${where ? ` (${where})` : ''} é sempre ${m[5]}: ${deps}${after ? ` — ${after}` : ''}.`;
    }
    case 'logic.watchSelfTrigger': {
      const vars = /observa (.+) e muda essa variável/.exec(message)?.[1];
      return `A regra observa ${vars ?? 'uma variável'} e muda essa mesma variável sem condição: ela dispara de novo, em cadeia, até o jogo parar a repetição. Ponha uma condição na regra ou mude outra variável.`;
    }
    case 'logic.hudCoversUi': {
      const n = /por cima de (\d+) slides?/.exec(message)?.[1];
      return `Este botão do HUD fica por cima de botões, escolhas ou campos${n ? ` em ${n === '1' ? '1 slide' : `${n} slides`}` : ''}: o toque vai para o HUD. Mova o botão do HUD (Jogo › HUD do Capítulo).`;
    }
    case 'logic.hudIgnoredField': {
      const f = /^slide do HUD com (.+): no HUD/.exec(message)?.[1];
      return f ? `O slide do HUD tem ${f}: no HUD isso não vale.` : generic;
    }
    case 'logic.hudOnEnterWrites': {
      const list = /muda o estado do jogo \((.+)\): roda/.exec(message)?.[1];
      const what = list
        ? [...new Set(list.split(/, | e mais \d+/).flatMap((a) => (a ? [hudActionText(a)] : [])))].join(', ')
        : '';
      return `"Ao Entrar no Slide" do HUD muda o jogo${what ? ` (${what})` : ''} e roda toda vez que o HUD aparece, inclusive ao carregar um jogo salvo: tire essas ações e use o valor inicial da variável (Jogo › Variáveis).`;
    }
    case 'logic.itemUnknown': {
      const m = /^item "([^"]*)" \(.*\) não está na tabela de itens "([^"]+)" da lista "([^"]+)"/.exec(message);
      return m
        ? `O item "${m[1]}" não está na tabela de itens "${m[2]}" da lista "${m[3]}": a imagem dele não aparece no inventário. Escolha o item na lista.`
        : generic;
    }
    case 'logic.linkIntoConditional': {
      const m = /^"\w+ (\S+)" \([^)]*\) entra no slide mesmo com "mostrar na sequência só quando (.*)" falsa$/.exec(
        message,
      );
      return m
        ? `Um link leva direto a ${name(m[1] ?? '') ?? m[1]}, que só aparece na sequência quando "${m[2]}": o link entra mesmo com a condição falsa.`
        : generic;
    }
    case 'logic.imageExprAssets':
      return '"Trocar imagem conforme…" calcula a imagem de um jeito que não dá para saber quais imagens podem aparecer: o site publicado leva todas as imagens do projeto.';
    case 'logic.meterRange': {
      const m = /máximo (\S+) menor ou igual ao mínimo (\S+):/.exec(message);
      return m ? `A barra tem máximo ${m[1]} e mínimo ${m[2]}: ela nunca enche.` : generic;
    }
    case 'logic.tableType': {
      const m = /^tabela "([^"]+)", coluna "([^"]+)" \(([^)]+)\): (\d+) célula/.exec(message);
      return m
        ? `Na tabela "${m[1]}", a coluna "${m[2]}" é de ${m[3]}, mas ${m[4] === '1' ? '1 célula tem' : `${m[4]} células têm`} outro tipo de valor (Jogo › Dados).`
        : generic;
    }
    case 'script.opaque': {
      const m = /^módulo de script "([^"]+)" \(([^)]+)\)/.exec(message);
      return m ? `"${m[1]}" é um script (${m[2]}): o Verificar não enxerga o que o código lê ou muda.` : generic;
    }
    // F8.16: a frase do verificador já é pt-BR e diz o caso (os slides, a escolha, a seção); só a primeira maiúscula
    case 'flow.inescapableLoop':
    case 'asset.distorted':
    case 'object.underDialogue':
    case 'vn.inheritsUnreached':
    case 'expr.passageOutside':
    case 'expr.exclusiveVisited':
    case 'content.intensity':
    case 'asset.branchOnly':
    case 'content.sensitive':
    case 'chapter.endsAtTitle':
      return message ? `${message.charAt(0).toUpperCase()}${message.slice(1).replace(/\.?$/, '.')}` : generic;
    case 'script.varUndeclared': {
      const v = /^variável "([^"]+)" gravada por script/.exec(message)?.[1];
      return v
        ? `Um script muda a variável "${v}", que não existe em Jogo › Variáveis: o valor vale enquanto se joga, mas some ao carregar um jogo salvo. Crie a variável ou corrija o nome no script.`
        : generic;
    }
  }
  return generic;
}

/**
 * F6 (L03): onde está a expressão (`where` do verificador) → pt-BR, com os nomes da interface. Os lugares com ID
 * vêm como `slide.timer[t1].when` (ou `slide.timer:t1.when`, verificador anterior à correção final); a Regra do
 * Capítulo não tem slide para o painel abrir: `chapter` (o nome, ou o ID) diz qual é.
 */
function logicWhere(where: string, chapter?: string): string | undefined {
  const w = where.split(' > ')[0] ?? where;
  if (/^slide\.timer[:[]/.test(w)) return 'num temporizador do slide';
  if (/^slide\.watch[:[]/.test(w)) return 'numa regra do slide';
  if (/^chapter\.watch[:[]/.test(w)) return `numa Regra do Capítulo${chapter ? ` «${chapter}»` : ''}`;
  if (w === 'slide.showWhen') return 'em "Mostrar na sequência só quando…"';
  if (w === 'advance.when') return 'em "Só deixar avançar quando…"';
  if (w === 'enabledWhen') return 'na condição de receber o toque';
  if (w === 'control.label') return 'num Rótulo de Variável';
  if (/^control\.meter/.test(w)) return 'numa barra';
  if (w === 'object.imageExpr') return 'em "Trocar imagem conforme…"';
  if (w === 'section.conditional') return 'em "Mostrar na sequência só quando…"';
  return whereText(w);
}

/** F6 (L03): ação do "Ao Entrar" do HUD (`logic.hudOnEnterWrites`) → o nome da interface. */
function hudActionText(a: string): string {
  const v = /^setVar (.+)$/.exec(a)?.[1];
  if (v) return `mudar a variável ${v}`;
  const fixed: Readonly<Record<string, string>> = {
    giveItem: 'dar item',
    removeItem: 'tirar item',
    prompt: 'perguntar',
    save: 'salvar',
    load: 'carregar',
    checkpoint: 'marcar checkpoint',
    setFlag: 'marcar conquista',
    completeChapter: 'marcar capítulo concluído',
  };
  return fixed[a] ?? 'ir para outro slide';
}

/**
 * F6 (L03): o valor inicial de `logic.varNeverWritten` (JSON no texto do verificador) em pt-BR — "a lista fica
 * sempre vazia" em vez de `[]`, "o texto fica sempre vazio" em vez de `""`.
 */
function initialText(json: string | undefined): string {
  let v: unknown;
  try {
    v = json === undefined ? undefined : JSON.parse(json);
  } catch {
    return 'vale sempre o valor inicial';
  }
  if (v === undefined) return 'vale sempre o valor inicial';
  if (v === null) return 'fica sempre sem valor';
  if (v === '') return 'o texto fica sempre vazio';
  if (Array.isArray(v)) {
    if (!v.length) return 'a lista fica sempre vazia';
    const items = v.map((x) => (typeof x === 'string' ? `"${x}"` : valueText(x)));
    return `a lista fica sempre com ${items.join(', ')}`;
  }
  return `vale sempre ${typeof v === 'string' ? `"${v}"` : valueText(v)}`;
}

function valueText(v: unknown): string {
  if (v === true) return 'verdadeiro';
  if (v === false) return 'falso';
  if (typeof v === 'number') return String(v).replace('.', ',');
  return v === null ? 'vazio' : typeof v === 'object' ? 'o valor inicial' : String(v);
}

/** Chaves de sobrescrita (`OVERRIDABLE_KEYS`) → o que o autor vê (F5, `vn.overrideNoop`). */
const OVERRIDE_TEXT: Readonly<Record<string, string>> = {
  x: 'a posição',
  y: 'a posição',
  w: 'o tamanho',
  h: 'o tamanho',
  rot: 'a rotação',
  flipH: 'o espelhamento',
  flipV: 'o espelhamento',
  hidden: 'a visibilidade',
  text: 'o texto',
  image: 'a imagem',
  fill: 'o preenchimento',
  line: 'o contorno',
};

/** Ações de mundo → os nomes da interface (F5, `vn.worldOnLayoutSlot`). */
/** W17 (codigo-05): o operador como o construtor de condições mostra ("é igual a", "é pelo menos"…). */
const CONDITION_OP_TEXT: Readonly<Record<string, string>> = Object.fromEntries(
  CONDITION_OPS.map((o) => [o.value, o.label] as const),
);

const WORLD_VERB: Readonly<Record<string, string>> = {
  show: 'Mostrar',
  hide: 'Ocultar',
  setText: 'Trocar texto',
  setImage: 'Trocar imagem',
  setPos: 'Mover',
};

/** Uma saída do slide da causa com os nomes da interface ("Finalizar apresentação" ao tocar na fala). */
function exitText(e: UnreachableCause['exits'][number], name: SlideNamer): string {
  const verb =
    e.via === 'tap' || e.via === 'auto'
      ? '"Próximo slide"'
      : e.via === 'retry'
        ? '"Tentar de novo"'
        : e.via === 'load'
          ? '"Carregar"'
          : e.via === 'menu'
            ? e.to === 'dynamic'
              ? 'o menu "Carregar"'
              : 'o menu do título'
            : navText(e.to !== 'endShow' && e.to !== 'dynamic' ? `${e.via} ${e.to}` : e.via, name);
  const where = whereText(e.site);
  return where ? `${verb} ${where}` : verb;
}

/** A frase do achado da causa: o que este slide faz e por que os seguintes nunca aparecem. */
export function unreachableCauseText(cause: UnreachableCause, name: SlideNamer = noNames): string {
  const n = cause.run.length;
  const next =
    n === 1
      ? `o slide seguinte (${name(cause.run[0] ?? '') ?? cause.run[0]})`
      : `os ${n.toLocaleString('pt-BR')} slides seguintes (${slideList(cause.run.slice(0, 3).join(', '), name)}${n > 3 ? ` e mais ${n - 3}` : ''})`;
  const exits = [...new Set(cause.exits.map((e) => exitText(e, name)))];
  const list = exits.length > 3 ? `${exits.slice(0, 3).join(', ')} e mais ${exits.length - 3}` : exits.join(', ');
  const fix =
    'Para o jogo seguir, troque a ação deste slide (por "Próximo slide", por exemplo) ou ligue um botão a eles.';
  switch (cause.kind) {
    case 'endsGame':
      return `Aqui o jogo termina (${list}) e nunca segue para ${next}. ${fix}`;
    case 'jumpsAway':
      return `Este slide sempre vai para ${slideList((cause.to ?? []).join(', '), name)} e nunca segue para ${next}. ${fix}`;
    case 'deadEnd':
      return `Este slide não tem saída e nunca segue para ${next}. ${fix}`;
    default:
      // `jumpsDynamic` (Tentar de novo, Continuar…) e um tipo que o verificador ganhe depois
      return `Este slide só vai para um lugar que o jogo decide na hora (${list}) e nunca segue para ${next}. ${fix}`;
  }
}

/** Achados de uma verificação, na ordem do painel (erros, avisos, informações). */
export function findingsFrom(
  result: EngineResult,
  hasSlide: (id: string) => boolean,
  name: SlideNamer = noNames,
): Finding[] {
  const out: Finding[] = [];
  const n = new Map<FindingCode, number>();
  const push = (f: Omit<Finding, 'id'>): void => {
    const k = (n.get(f.code) ?? 0) + 1;
    n.set(f.code, k);
    out.push({ id: `${f.code}#${k}`, ...f });
  };
  // W17 (erick-08): os inalcançáveis com a MESMA causa viram UM achado, no slide da causa (o lugar da correção)
  const causes = new Set<string>();
  for (const i of result.issues) {
    if (i.code === 'flow.unreachable' && i.cause) {
      const key = `${i.cause.chapter}|${i.cause.slideId}|${i.cause.run[0] ?? ''}`;
      if (causes.has(key)) continue;
      causes.add(key);
      push({
        code: i.code,
        level: levelOf(i.code, i.severity),
        message: unreachableCauseText(i.cause, name),
        slide: i.cause.slideId,
        alsoIn: i.cause.run,
      });
      continue;
    }
    push({
      code: i.code,
      level: levelOf(i.code, i.severity),
      message: friendlyMessage(i.code, i.message, name),
      ...(i.slideId ? { slide: i.slideId } : {}),
      ...(i.objectId ? { object: i.objectId } : {}),
      ...(i.alsoIn?.length ? { alsoIn: i.alsoIn } : {}),
    });
  }
  for (const i of result.integrity) {
    const f = fromIntegrity(i, hasSlide, name);
    if (f) push(f);
  }
  return out.sort(byPanelOrder);
}

/** Caminho da integridade de uma ação de Regra do Capítulo (`$.chapters[0].watches chapter.watch:cw1 > goto`). */
const CHAPTER_RULE_PATH = /^\$\.chapters\[\d+\]\.watches chapter\.watch:/;

/** Achado da integridade (`null` = não entra: o `flow.deadLink` do verificador já diz). */
function fromIntegrity(i: Issue, hasSlide: (id: string) => boolean, name: SlideNamer): Omit<Finding, 'id'> | null {
  const place = placeOfIntegrityPath(i.path, hasSlide);
  const where = { ...(place.slide ? { slide: place.slide } : {}), ...(place.object ? { object: place.object } : {}) };
  if (i.severity === 'error')
    return { code: 'project.structure', level: 'error', message: integrityText(i.message, i.path), ...where };
  if (OBJECT_REF.test(i.message))
    return { code: 'ref.object', level: 'warning', message: friendlyMessage('ref.object', i.message, name), ...where };
  // "slide inexistente" dentro de um slide = o mesmo `flow.deadLink` do verificador; numa Regra do Capítulo também
  // (F6: o verificador dá o `flow.deadLink` sem slide — Pedido 9a da L03, W13 onda 1)
  if (i.message.startsWith('slide inexistente') && (i.path.startsWith('slide ') || CHAPTER_RULE_PATH.test(i.path)))
    return null;
  return { code: 'project.notice', level: 'warning', message: integrityText(i.message, i.path), ...where };
}

function byPanelOrder(a: Finding, b: Finding): number {
  return LEVEL_RANK[a.level] - LEVEL_RANK[b.level] || ORDER.indexOf(a.code) - ORDER.indexOf(b.code);
}

/** Grupos por (código, nível), na ordem do painel. */
export function groupFindings(findings: readonly Finding[]): FindingGroup[] {
  const groups = new Map<string, { code: FindingCode; level: FindingLevel; items: Finding[] }>();
  for (const f of findings) {
    const key = `${f.level}|${f.code}`;
    const g = groups.get(key) ?? { code: f.code, level: f.level, items: [] };
    g.items.push(f);
    groups.set(key, g);
  }
  return [...groups.values()]
    .sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level] || ORDER.indexOf(a.code) - ORDER.indexOf(b.code))
    .map((g) => ({ ...g, ...FINDING_TEXT[g.code] }));
}

export function countFindings(findings: readonly Finding[]): FindingCounts {
  let errors = 0;
  let warnings = 0;
  let infos = 0;
  for (const f of findings) {
    if (f.level === 'error') errors++;
    else if (f.level === 'warning') warnings++;
    else infos++;
  }
  return { errors, warnings, infos };
}
