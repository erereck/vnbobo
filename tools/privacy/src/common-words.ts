/**
 * Palavras COMUNS (pt-BR e inglês, sem acento e em minúsculas): servem para não confundir frase feita, papel genérico
 * ("Mãe", "Doutor") ou vocabulário de código/PowerPoint com conteúdo dos jogos. Não é segredo nenhum: são palavras
 * do dicionário. Usos:
 * - frase do jogo só entra se tiver `minContentWords` palavras FORA desta lista (`contentWords`);
 * - nome de falante de UMA palavra que está aqui não é procurado (papel genérico, não pessoa);
 * - nome estrutural (classe B) de uma palavra que está aqui não é "distintivo".
 */

const PT_STOP = `a o as os um uma uns umas de do da dos das em no na nos nas num numa por pelo pela pelos pelas para pra pro
pros com sem sob sobre entre ate apos ante e ou mas nem que se como quando onde porque pois porem entao ja nao sim mais
menos muito muita muitos muitas pouco pouca tudo todo toda todos todas nada algo alguem ninguem cada outro outra outros
outras mesmo mesma este esta estes estas esse essa esses essas aquele aquela aqueles aquelas isto isso aquilo eu tu ele
ela vos eles elas voce voces me te lhe lhes meu minha meus minhas teu tua teus tuas seu sua seus suas nosso nossa nossos
nossas dele dela deles delas ser sou es eh era eram foi fui fomos foram sao seja estar estou estamos estao estava estive
esteve ter tenho tem temos tinha tinham teve tive ha haver havia vai vou vamos vao ir indo fazer faz fiz fez fazendo feito
pode posso podem poder podia quer quero queria aqui ali la ai agora depois antes ainda tambem so bem mal assim tipo ne ta
to oi ola ok hein ah oh uh hm hmm opa ei psiu qual quais quem cujo cuja quanto quanta quantos quantas ao aos pelo sera
seria vez vezes coisa coisas dia dias hoje ontem amanha sempre nunca talvez dizer disse diz falar fala falou ver vi viu
olha olhe sabe sei saber acho achou vem venha vir veio dar deu da dou ficar fica ficou fique passar passa passou deixa
deixar deixe vai voltar volta voltou sair sai saiu entrar entra entrou pegar pega pegou usar usa usou tempo jeito parte
lado coisa favor obrigado obrigada desculpa desculpe tchau valeu legal certo certa claro hora horas aqui`;

const EN_STOP = `the a an of to in on at for with from by and or not no yes is are was were be been being it its this that
these those you i we they he she him her them my your our their as if then else do does did done have has had will would
can could should shall may might must all any some none each every other another same such only just also very more most
less least here there now when where why how what which who whom whose than too so up down out over under again once
about into onto off via per new old get got set let use used using make made see seen go goes went gone come came take
took give gave keep kept show shown`;

const CODE_WORDS = `const let var function return import export from type interface true false null undefined void new class
extends implements async await string number boolean object array record map set list item items value values key keys
index length name names id ids text texts slide slides shape shapes group groups chapter chapters capitulo capitulos
section sections project projects asset assets image images audio video font fonts color colour click hover next prev
previous goto jump action actions rule rules macro macros module modules profile profiles param params test tests spec
describe expect file files path paths dir folder data table tables variable variables label labels title titles note
notes kind role roles target targets source sources entry entries default config option options state states event events
error errors warning warnings report reports format formats player editor runtime render importer build site page pages
button buttons menu menus input output true layer layers scene scenes stage frame frames timeline effect effects
transition transitions animation animations trigger triggers sequence sequences hidden visible show hide start end stop
play pause resume save load reset open close back forward left right top bottom center width height size x y w h dx dy
dialogue dialog speaker narration narracao fala falas balao nome battle batalha shop loja deck card cards carta cartas enemy
player music musica money dinheiro life vida health score pontos level nivel map mapa maze labirinto bird heli surgery
cirurgia cursor choice choices escolha escolhas confirm yes sim cancel cancelar ok inventory inventario item store
parse json async current number find abs icon first last run string round random spawn dest key keys vba macro sld dlg
launcher novo nova jogo jogos salvar carregar conferir confere verificar verifica pesquisar pesquisa direita esquerda cima
baixo frente tras vitoria derrota confirmar tocando tocar bloqueio bloquear alternar comprar vender escolher gerenciar
pausar despausar abrir fechar mostrar esconder ocultar iniciar terminar acabar ganhar perder pular avancar voltar
musicas sons som efeito tela telas botao proximo anterior inicio fim final abertura creditos opcoes config ajuda
morreu morto vivo invalido valido setar timer contador pontuacao recompensa preco carteira tempo relogio
sprite sprites asset assets artes arte imagem fundo fundos personagem personagens cenario cenarios backup backups`;

const PPT_WORDS = `retangulo retangulos elipse imagem imagens grupo grupos caixa caixas texto textos seta setas triangulo
isosceles conector forma formas espaco reservado titulo subtitulo conteudo botao botoes estrela linha linhas oval quadrado
circulo rectangle picture textbox arrow triangle connector placeholder content star line lines oval square circle freeform
graphic graphics smartart chart diagram rect ellipse diamond parallelogram trapezoid pentagon hexagon heptagon octagon
decagon dodecagon plaque teardrop chevron pie wedge donut heart sun moon cloud wave plus frame corner bevel cube can arc
chord ribbon funnel gear bracket brace callout seal scroll smiley lightning bolt`;

/** Papéis e substantivos genéricos que aparecem como "falante" (não são nomes de pessoas). */
const ROLE_WORDS = `mae pai filho filha irmao irma avo tio tia doutor doutora medico medica enfermeira enfermeiro chefe policial
policia seguranca militar soldado guarda menina menino crianca criancas mulher homem velho velha moco moca senhor senhora
lojista atirador vizinha vizinho professor professora mestre aluno aluna rei rainha princesa principe cavaleiro
narrador narradora sistema voz vozes todos todas alguem npc gato cachorro monstro inimigo inimigos chefao taxista
motorista cliente vendedor vendedora atendente garcom garconete juiz juiza vilao heroi heroina robo alien fantasma zumbi
feminina feminino masculina masculino misteriosa misterioso desconhecido desconhecida`;

function words(block: string): string[] {
  return block.split(/\s+/).filter(Boolean);
}

/** Todas as palavras comuns (sem acento, minúsculas). */
export const COMMON_WORDS: ReadonlySet<string> = new Set([
  ...words(PT_STOP),
  ...words(EN_STOP),
  ...words(CODE_WORDS),
  ...words(PPT_WORDS),
  ...words(ROLE_WORDS),
]);

/** Só as palavras "vazias" (artigos, preposições…): para contar palavras de conteúdo numa frase. */
export const STOP_WORDS: ReadonlySet<string> = new Set([...words(PT_STOP), ...words(EN_STOP)]);

/** Palavras-chave do VBA (identificadores do VBA que são isto não entram na classe B). */
export const VBA_KEYWORDS: ReadonlySet<string> = new Set(
  words(`sub function end dim as public private global const type static byval byref optional paramarray call set let
  if then else elseif select case do loop while wend for each next to step exit goto on error resume with new nothing
  integer long single double string boolean variant object date currency byte true false and or not mod is like me
  redim preserve option explicit base compare text binary attribute vb_name declare lib alias ptrsafe longptr debug print
  activepresentation slideshowwindows slideshowwindow view slides shapes range application msgbox inputbox cstr clng cint
  cdbl val len mid left right trim ucase lcase instr replace split join array ubound lbound rnd randomize int fix abs
  sgn sqr timer now doevents chr asc isnumeric isempty isnull typename format`),
);

/** Uma palavra (já normalizada) é comum? */
export const isCommonWord = (w: string): boolean => COMMON_WORDS.has(w);

/**
 * Palavras de CONTEÚDO de uma frase normalizada: só letras, ≥ 3, fora das comuns (vazias, código, PowerPoint, papéis).
 * "loja de cartas" e "voltar ao menu inicial" têm 0 e 1 — frase de interface, não conteúdo; IDs como "ep3 s2730 16"
 * têm 0 (não são só letras).
 */
export function contentWords(ws: readonly string[]): number {
  let n = 0;
  for (const w of ws) if (w.length >= 3 && /^[a-z]+$/.test(w) && !COMMON_WORDS.has(w)) n++;
  return n;
}
