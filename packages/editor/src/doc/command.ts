/**
 * Comandos do documento (docs/EDITOR.md §4.2). TODA mudança do projeto passa por aqui:
 * faixa de opções, atalhos, menus, painéis, arrastar no palco e a futura API de scripts do
 * editor chamam os MESMOS comandos — por isso desfazer, autosave e gravação funcionam igual em
 * todo lugar.
 *
 * Um comando é uma função sobre o RASCUNHO do Immer: muta o rascunho, o Immer devolve o
 * documento novo + patches (refazer) + patches inversos (desfazer). Regras:
 * - puro e determinístico: IDs novos vêm de `ctx.newUlid()`, o relógio de `ctx.now`;
 * - recusa com `CommandError` (mensagem pt-BR) — nada é aplicado;
 * - não mexe em seção não carregada (`requireLoaded`);
 * - mantém as invariantes do formato que o validador/integridade conferem (`Section.hidden`
 *   = `Slide.hidden`, IDs únicos, referências internas do slide);
 * - objetos SÓ por `slide-view.ts` (`readObject`/`patchObject`/`insertObjects`/
 *   `reorderObjectsIn`/`removeObjectsIn` — preparo da F5, docs/EDITOR.md §4.6);
 * - avisa o que o usuário precisa saber (efeito colateral, pausa removida…) com `ctx.warn` — a
 *   barra de mensagens mostra SÓ se o comando foi aplicado;
 * - devolve a seleção depois do comando (opcional).
 */
import { isDraft, original, produceWithPatches, enablePatches, type Draft, type Patch } from 'immer';
import type { ObjectId, SlideId, TableId } from '@vnbobo/format';
import { followChapterEnds } from './chapter-ends.ts';
import { isScriptPath, locateSlide, placeOf, type EditorDoc } from './model.ts';
import type { Selection } from './selection.ts';

enablePatches();

export class CommandError extends Error {
  override name = 'CommandError';
}

export interface CommandContext {
  /** Seleção no momento do comando. */
  readonly selection: Selection;
  /** ULID novo (slides/objetos criados no editor — FORMATO §3). Injetável nos testes. */
  newUlid(): string;
  /** Relógio (ms). */
  readonly now: number;
}

/** O que o comando recebe: o contexto + o canal de avisos. */
export interface ApplyContext extends CommandContext {
  /** Aviso pt-BR para a barra de mensagens, mostrado só se o comando for aplicado. */
  warn(text: string): void;
  /**
   * CONFIRMAÇÃO pt-BR ("Layout … criado", "Criadas as peças…"): vai para a mesma mensagem, mas sozinha sai com o
   * ícone de INFORMAÇÃO (junto de um `warn`, a mensagem continua aviso). W17 (erick-11).
   */
  info(text: string): void;
}

export interface DocCommand<A> {
  /** ID estável (`slide.duplicate`), usado em testes, logs e na coalescência. */
  readonly id: string;
  /** Rótulo pt-BR da entrada da história, com os nomes do PowerPoint ("Duplicar Slide"). */
  readonly label: string | ((args: A) => string);
  apply(draft: Draft<EditorDoc>, args: A, ctx: ApplyContext): Selection | void;
}

export interface CommandResult {
  doc: EditorDoc;
  patches: Patch[];
  inverse: Patch[];
  /** Seleção devolvida pelo comando (null = manter/normalizar a atual). */
  selection: Selection | null;
  /** Avisos e confirmações do comando (`ctx.warn`/`ctx.info`), na ordem. */
  messages: string[];
  /** Os textos de `messages` que são CONFIRMAÇÃO (`ctx.info`) — o resto é aviso. */
  notes: string[];
}

/**
 * Objetos do projeto SINTÉTICO do teste de contrato (`test/doc-contract.test.ts`): um slide com
 * um GRUPO girado e espelhado (forma com texto, imagem, áudio, área de toque, rótulo de variável
 * e um grupo aninhado com uma forma) + uma forma de topo, e um 2º slide.
 */
export interface ContractFixture {
  readonly slide: SlideId;
  /** Outro slide do mesmo capítulo (destino de links, alvo de mover). */
  readonly otherSlide: SlideId;
  readonly chapter: string;
  readonly section: string;
  readonly group: ObjectId;
  readonly shape: ObjectId;
  readonly image: ObjectId;
  readonly media: ObjectId;
  readonly hotspot: ObjectId;
  readonly control: ObjectId;
  readonly nested: ObjectId;
  readonly nestedChild: ObjectId;
  /** Forma de topo (fora do grupo). */
  readonly top: ObjectId;
  /** Imagem do projeto (`AssetId`). */
  readonly asset: string;
}

/**
 * Amostras de argumentos por ID de comando para o teste de contrato do slide visto (PLANO_F4
 * §1.10): cada arquivo `src/doc/commands/<área>.ts` exporta `CONTRACT_SAMPLES`; o teste roda
 * CADA comando exportado com as amostras sobre o projeto sintético e confere que só chaves de
 * TOPO de objeto ou listas INTEIRAS mudaram, que o resultado é válido, que nenhuma referência do
 * `project.json` ficou apontando para o que saiu e que desfazer volta igual. `'skip'` = o comando
 * não se aplica a esse projeto (explique no comentário). Reprova: comando sem amostra num arquivo
 * que exporta `CONTRACT_SAMPLES`; e, num arquivo que não exporta, comando que os argumentos
 * genéricos do teste não conseguem rodar — a não ser que esteja na lista de PENDENTES do teste
 * (`PENDING_SAMPLES`, com o pedido à tarefa dona).
 */
export type ContractSamples = Readonly<Record<string, ((f: ContractFixture) => readonly unknown[]) | 'skip'>>;

/** Define um comando (só ajuda a inferência de tipos). */
export function defineCommand<A>(cmd: DocCommand<A>): DocCommand<A> {
  return cmd;
}

export function commandLabel<A>(cmd: DocCommand<A>, args: A): string {
  return typeof cmd.label === 'function' ? cmd.label(args) : cmd.label;
}

/** Roda um comando sobre o documento (sem tocar em história/seleção — isso é do store). */
export function runCommand<A>(doc: EditorDoc, cmd: DocCommand<A>, args: A, ctx: CommandContext): CommandResult {
  let selection: Selection | null = null;
  const messages: string[] = [];
  const notes: string[] = [];
  const apply: ApplyContext = {
    selection: ctx.selection,
    newUlid: () => ctx.newUlid(),
    now: ctx.now,
    warn: (text) => void messages.push(text),
    info: (text) => {
      messages.push(text);
      notes.push(text);
    },
  };
  const [done, own, undo] = produceWithPatches(doc, (draft) => {
    selection = cmd.apply(draft, args, apply) ?? null;
  });
  let next = done;
  let patches = own;
  let inverse = undo;
  // W19 (autor-02, correção final): a ligação do fim do capítulo acompanha o último slide (Novo Slide, Nova Fala, Modo
  // Roteiro, colar, mover, ocultar, excluir…) — no MESMO comando, na mesma entrada de desfazer (`chapter-ends.ts`)
  const follow = followChapterEnds(doc, done);
  if (follow) {
    const [after, more, back] = produceWithPatches(done, follow.recipe);
    if (more.length) {
      next = after;
      patches = [...own, ...more];
      inverse = [...back, ...undo];
    }
    for (const m of follow.messages) if (!messages.includes(m)) messages.push(m);
  }
  return { doc: next, patches, inverse, selection, messages, notes };
}

/** O documento ANTES do comando (imutável e congelado: `placeOf`/memos valem para ele). */
export function baseDoc(draft: Draft<EditorDoc> | EditorDoc): EditorDoc {
  return (isDraft(draft) ? original(draft) : draft) as EditorDoc;
}

/**
 * Recusa o comando se o slide não existe ou a seção dele ainda não foi lida. Só slides de
 * seções CARREGADAS estão em `doc.slides`, então basta olhar lá; o lugar (para distinguir "não
 * existe" de "carregando") vem do documento ORIGINAL (memoizado) — procurar no rascunho
 * atravessaria os proxies do Immer de cada slide (O(n) por chamada).
 */
export function requireLoaded(draft: Draft<EditorDoc> | EditorDoc, id: SlideId): void {
  if (draft.slides[id]) return;
  const base = baseDoc(draft);
  const place = placeOf(base.project, id) ?? locateSlide(draft.project as EditorDoc['project'], id);
  if (!place) throw new CommandError(`O slide ${id} não existe.`);
  throw new CommandError('Esta seção ainda está carregando. Tente de novo em instantes.');
}

/**
 * F6: recusa o comando se a TABELA não existe ou ainda não foi lida (`EditorDoc.data` é sob demanda — quem mexe numa
 * tabela pede antes com `io/doc-files.ts` `loadTables`). Excluir/renomear uma tabela também exige a tabela lida:
 * sem isso a gravação não saberia apagar o arquivo antigo com segurança (`changedSince`).
 */
export function requireTable(draft: Draft<EditorDoc> | EditorDoc, id: TableId): void {
  if (!draft.project.tables.some((t) => t.id === id)) throw new CommandError(`A tabela ${id} não existe.`);
  if (!(id in draft.data)) throw new CommandError('Esta tabela ainda está carregando. Tente de novo em instantes.');
}

/**
 * F6: recusa o comando se o caminho não é de script (`scripts/…/<nome>.ts|.js|.mjs`) ou, com `loaded`, se o script
 * ainda não foi lido (editar exige o texto atual; criar um script novo não).
 */
export function requireScript(draft: Draft<EditorDoc> | EditorDoc, path: string, loaded = true): void {
  if (!isScriptPath(path))
    throw new CommandError(`"${path}" não é um caminho de script (use scripts/<nome>.ts ou .js).`);
  if (loaded && !(path in draft.files))
    throw new CommandError('Este script ainda está carregando. Tente de novo em instantes.');
}
