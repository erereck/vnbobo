/**
 * Comandos do DOCUMENTO da guia Desenvolvedor (dono: L10 — PLANO_F6 L10; F6_DESENHO §D7.2/§D7.9). Cada um = UMA
 * entrada de desfazer; o texto dos scripts vai para `EditorDoc.files` (gravado pela rota `fs/` no Salvar, como as
 * tabelas) e o `ModuleDecl` para o `project.json`. Num importado "em migração", script e módulo são mudança
 * ESTRUTURAL (o Salvar pergunta "Concluir migração" — regra 7 do PLANO_F6).
 *
 * - `code.newScript` — **Novo Script ▾**: grava o molde em `scripts/<nome>.ts` e, para um Minigame ou uma Função, o
 *   `ModuleDecl` (`id` = o nome; o mesmo critério do empacotador — `templates.ts`).
 * - `code.useOnSlide` — **Usar neste slide**: cria no slide as PEÇAS que o molde procura e não existem (formas
 *   comuns com o nome certo — o 1º F5 nunca é um minigame pulado) e liga o módulo ao slide (`Slide.module`: o mesmo
 *   `ModuleRef` do Minigame deste slide da L06; o mesmo módulo = nada muda; TROCAR o minigame mantém os destinos de
 *   Se vencer / Se perder / Checkpoint).
 * - `code.reloadFromDisk` — o script mudou FORA do editor (VS Code) e a cópia daqui estava limpa: entra o texto do
 *   disco (desfazível).
 * - `code.rewriteMacro` — **Reescrever em script…**: acrescenta a função `<macro>(api)` em `scripts/macros.ts` com o
 *   VBA da macro como COMENTÁRIO (o VBA fica no projeto do autor, nunca em `packages/`) e o módulo `macros`.
 *
 * PURO (sem DOM). Fora de `src/doc/commands/` (dono: L10): o teste de contrato próprio é `test/code-commands.test.ts`.
 */
import type { Draft } from 'immer';
import type { ModuleDecl, ModuleRef, ShapeObject, SlideId, TextBody } from '@vnbobo/format';
import { CommandError, defineCommand, requireLoaded } from '../doc/command.ts';
import { emptyTextBoxBody, insertShape } from '../doc/commands/insert.ts';
import { isScriptPath, MAX_SCRIPT_BYTES, scriptText, type EditorDoc } from '../doc/model.ts';
import { patchObject, rawSlide, walkObjects } from '../doc/slide-view.ts';
import { MINIGAME_PIECES, scriptNameProblem, titleFromName, type MinigamePiece } from './templates.ts';

type DraftDoc = Draft<EditorDoc>;
const encoder = new TextEncoder();

function putText(draft: DraftDoc, path: string, text: string): void {
  if (!isScriptPath(path)) throw new CommandError(`"${path}" não é um caminho de script (scripts/…/nome.ts).`);
  const normalized = scriptText(text);
  if (encoder.encode(normalized).length > MAX_SCRIPT_BYTES)
    throw new CommandError('Script grande demais (máximo 1 MB): divida em arquivos menores dentro de scripts/.');
  draft.files[path] = normalized;
}

/** IDs de módulo e nomes de arquivo (sem extensão) que já existem — o nome de um script novo não pode repetir. */
export function takenScriptNames(doc: Pick<EditorDoc, 'project' | 'files'>, onDisk: readonly string[] = []): string[] {
  const names = new Set<string>();
  for (const m of doc.project.modules ?? []) names.add(m.id);
  for (const p of [...Object.keys(doc.files), ...onDisk]) {
    const base = p.split('/').pop() ?? p;
    names.add(base.replace(/\.(d\.ts|ts|js|mjs)$/, ''));
  }
  return [...names];
}

export interface NewScriptArgs {
  /** Nome (vira o arquivo `scripts/<nome>.ts` e o ID do módulo). */
  name: string;
  /** Texto do molde. */
  text: string;
  /** Grava o `ModuleDecl` (Minigame / Função) — o Vazio não. */
  module: boolean;
  /** Arquivos de `scripts/` no disco ainda não lidos (para o nome não repetir). */
  onDisk?: readonly string[];
}

/** **Novo Script ▾**: o arquivo + (opcional) o módulo, numa entrada. */
export const newScript = defineCommand<NewScriptArgs>({
  id: 'code.newScript',
  label: 'Novo Script',
  apply(draft, args) {
    const name = args.name.trim();
    const problem = scriptNameProblem(name, takenScriptNames(draft as unknown as EditorDoc, args.onDisk ?? []));
    if (problem) throw new CommandError(problem);
    const path = `scripts/${name}.ts`;
    if (path in draft.files) throw new CommandError(`Já existe ${path}.`);
    putText(draft, path, args.text);
    if (args.module) {
      const decl: ModuleDecl = { id: name, entry: path, title: titleFromName(name) };
      if (!draft.project.modules) draft.project.modules = [];
      draft.project.modules.push(decl);
    }
  },
});

export interface UseOnSlideArgs {
  slide: SlideId;
  module: string;
  /** Peças que o molde procura (padrão: as do Minigame — `MINIGAME_PIECES`). Só as que faltam são criadas. */
  pieces?: readonly MinigamePiece[];
}

/** Os nomes dos objetos de um slide (visto: os herdados contam). */
export function slideObjectNames(doc: DraftDoc | EditorDoc, slide: SlideId): Set<string> {
  const names = new Set<string>();
  walkObjects(doc, slide, (o) => void names.add(o.name));
  return names;
}

function pieceText(text: string): TextBody {
  const body = emptyTextBoxBody();
  const p0 = body.paragraphs[0]!;
  return {
    ...body,
    anchor: 'ctr',
    paragraphs: [{ ...p0, align: 'ctr', runs: [{ ...p0.endStyle!, color: '#FFFFFF', size: 20, text }] }],
  };
}

/** **Usar neste slide**: as peças que faltam + o módulo ligado ao slide (Minigame deste slide), numa entrada. */
export const useScriptOnSlide = defineCommand<UseOnSlideArgs>({
  id: 'code.useOnSlide',
  label: 'Usar Minigame neste Slide',
  apply(draft, args, ctx) {
    requireLoaded(draft, args.slide);
    if (String(args.slide).startsWith('layout:'))
      throw new CommandError('Escolha um slide do jogo (o Slide Mestre não tem minigame).');
    const decl = (draft.project.modules ?? []).find((m) => m.id === args.module);
    if (!decl) throw new CommandError(`O minigame "${args.module}" não está no projeto.`);
    const names = slideObjectNames(draft, args.slide);
    const created: string[] = [];
    for (const piece of args.pieces ?? MINIGAME_PIECES) {
      if (names.has(piece.name)) continue;
      const sel = insertShape.apply(
        draft,
        {
          slide: args.slide,
          geometry: { preset: piece.geometry },
          box: piece.box,
          style: piece.text !== undefined ? 'textbox' : 'shape',
          ...(piece.text !== undefined ? { text: pieceText(piece.text) } : {}),
        },
        ctx,
      );
      const id = sel?.objects?.[0];
      if (!id) continue;
      // a caixa de texto do tempo também ganha fundo (texto branco legível em qualquer slide)
      const patch: Partial<ShapeObject> = { name: piece.name, fill: { type: 'solid', color: piece.color } };
      patchObject(draft, args.slide, id, patch);
      names.add(piece.name);
      created.push(piece.name);
    }
    const s = draft.slides[args.slide];
    if (!s || !rawSlide(draft as unknown as EditorDoc, args.slide))
      throw new CommandError('O slide não foi encontrado.');
    if (s.module?.module !== args.module) {
      // TROCAR o minigame do slide mantém os destinos (Se vencer / Se perder / Checkpoint); os resultados com nome e
      // os parâmetros eram do minigame anterior e saem
      const prev = s.module;
      const next: ModuleRef = { module: args.module };
      if (prev?.onWin?.length) next.onWin = JSON.parse(JSON.stringify(prev.onWin)) as NonNullable<ModuleRef['onWin']>;
      if (prev?.onLose?.length)
        next.onLose = JSON.parse(JSON.stringify(prev.onLose)) as NonNullable<ModuleRef['onLose']>;
      if (prev?.checkpoint !== undefined) next.checkpoint = prev.checkpoint;
      s.module = next as Draft<ModuleRef>;
    }
    if (created.length)
      ctx.info(`Criadas as peças que o minigame procura: ${created.join(', ')} (troque o desenho à vontade).`);
    return { slide: args.slide, slides: [args.slide], objects: [] };
  },
});

/** O script mudou FORA do editor e a cópia daqui estava limpa: entra o texto do disco (desfazível). */
export const reloadScriptFromDisk = defineCommand<{ path: string; text: string }>({
  id: 'code.reloadFromDisk',
  label: 'Script alterado fora do editor',
  apply(draft, { path, text }) {
    if (draft.files[path] === scriptText(text)) return;
    putText(draft, path, text);
  },
});

/** Arquivo e módulo das macros reescritas. */
export const MACROS_MODULE = 'macros';
export const MACROS_FILE = `scripts/${MACROS_MODULE}.ts`;

/** Identificador JS de uma macro do VBA (`Module1.Abrir Porta` → `AbrirPorta`). */
export function macroFunctionName(macro: string): string {
  const last = macro.includes('.') ? macro.slice(macro.lastIndexOf('.') + 1) : macro;
  const id = last.replace(/[^A-Za-z0-9_$]/g, '');
  return /^[A-Za-z_$]/.test(id) ? id : `macro_${id || 'sem_nome'}`;
}

/** O esboço de uma macro reescrita (o VBA como comentário — nunca código que roda). */
export function macroStub(fn: string, macro: string, vba: string | null, where: string | null): string {
  const comment = vba
    ? vba
        .split(/\r\n|\r|\n/)
        .map((l) => `  // ${l.replace(/\*\//g, '* /')}`)
        .join('\n')
    : `  // (o VBA de "${macro}" não foi achado em import/vba/ — veja a Referência VBA)`;
  return (
    `\n/**\n * Reescrita da macro "${macro}" do PowerPoint${where ? ` (${where})` : ''}. O VBA original está abaixo como\n` +
    ' * comentário: reescreva em TypeScript com a api (Ajuda › "Do VBA para o VNbobo"). Scripts NÃO navegam — para\n' +
    ' * decidir o caminho, grave uma variável e use Se/Senão na lista de ações.\n */\n' +
    `export function ${fn}(api: ScriptApi): void {\n${comment}\n  api.log('${fn}: ainda não reescrita');\n}\n`
  );
}

const MACROS_HEADER =
  '// Macros do PowerPoint reescritas em script ("Reescrever em script…"). Cada função exportada aparece em\n' +
  '// "Executar macro:" como macros.<função>.\n' +
  "import type { ScriptApi } from 'vnbobo';\n";

export interface RewriteMacroArgs {
  macro: string;
  /** O `Sub … End Sub` achado na Referência VBA (ou `null`). */
  vba: string | null;
  /** Onde (arquivo VBA) — vai no comentário. */
  where: string | null;
}

/**
 * O esboço da função em `scripts/macros.ts` (cria o arquivo e o módulo `macros` se faltarem). Função com o mesmo nome
 * já existente = nada a criar (a linha só passa a chamá-la). Devolve nada; o nome da função é `macroFunctionName`.
 */
export const rewriteMacro = defineCommand<RewriteMacroArgs>({
  id: 'code.rewriteMacro',
  label: 'Reescrever em script',
  apply(draft, args) {
    const fn = macroFunctionName(args.macro);
    const decl = (draft.project.modules ?? []).find((m) => m.id === MACROS_MODULE);
    if (decl && decl.entry !== MACROS_FILE)
      throw new CommandError(`O módulo "${MACROS_MODULE}" já existe e aponta para ${decl.entry}: renomeie-o antes.`);
    const cur = draft.files[MACROS_FILE];
    const base = cur ?? MACROS_HEADER;
    const exists = new RegExp(`export\\s+(?:async\\s+)?function\\s+${fn}\\s*\\(`).test(base);
    if (!exists) putText(draft, MACROS_FILE, `${base}${macroStub(fn, args.macro, args.vba, args.where)}`);
    else if (cur === undefined) putText(draft, MACROS_FILE, base);
    if (!decl) {
      if (!draft.project.modules) draft.project.modules = [];
      draft.project.modules.push({ id: MACROS_MODULE, entry: MACROS_FILE, title: 'Macros reescritas' });
    }
  },
});
