/**
 * Comandos da guia DESENVOLVEDOR › Código (dono: L10 — PLANO_F6 L10; os IDs planejados pela L01, PLANO_F6 §3 — o
 * real substitui o planejado de mesmo ID):
 *
 * - **Editor de Scripts** (`dev.scripts`, **Alt+F11** como o Visual Basic do PowerPoint, nos dois perfis): abre/fecha
 *   a janela. Com a PRÉVIA aberta, o mesmo Alt+F11 encaixa a janela à direita, por cima do jogo (ouvinte da própria
 *   sobreposição — `code/code.overlay.tsx` —, sem um 2º comando no atalho) — salvar recarrega o script na prévia;
 * - **Novo Script** (`dev.newScript`): Minigame (módulo), Função para "Executar macro", Vazio;
 * - **Console** (`dev.console`): o registro da prévia e a linha de expressão (também por cima da prévia);
 * - **Reescrever em script…** (`dev.rewriteMacro`): sem lugar na faixa — a linha "Ignorada pelo jogo: <macro>" da
 *   lista de ações (L06, `actions/rewrite.ts`) registra o pedido e roda este comando: o esboço da função em
 *   `scripts/macros.ts` com o VBA como comentário, a linha trocada por "Executar macro: macros.<função>" e o Editor de
 *   Scripts aberto com a Referência VBA ao lado.
 *
 * Palavras do usuário (PLANO_F6 §1.2): "código, script, macro, VBA" → Editor de Scripts (só com a guia Desenvolvedor
 * ligada — a busca da L01 esconde os comandos da guia oculta).
 */
import type { RunScriptAction } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import { takeRewriteRequest } from '../actions/rewrite.ts';
import { macroFunctionName, MACROS_FILE, MACROS_MODULE, rewriteMacro } from '../code/doc-commands.ts';
import { vbaMacro } from '../code/client.ts';
import { isProjectTrusted, projectHasScripts, trustCreatedHere } from '../code/trust.ts';
import { closeScripts, codeExt, openNewScript, openScripts, toggleConsole } from '../code/view.ts';
import { devLocation } from '../io/dev-source.ts';
import { listScripts, loadScripts } from '../io/doc-files.ts';
import { placeOf } from '../doc/model.ts';
import { hasDoc, st } from './helpers.ts';
import { BracesIcon } from './icons.ts';
import type { UiCommand } from './registry.ts';

/** Pode criar/editar scripts aqui (projeto aberto e, se já tem scripts, com a confiança do navegador)? */
function canWrite(env: EditorEnv): boolean {
  const doc = st(env).doc;
  if (!doc) return false;
  return !projectHasScripts(doc) || isProjectTrusted(env.store);
}

/** **Reescrever em script…**: o pedido da lista de ações (L06) vira o esboço + a linha "Executar macro:". */
export async function runRewriteMacro(env: EditorEnv): Promise<boolean> {
  const req = takeRewriteRequest();
  const store = env.store;
  if (!req) {
    store
      .getState()
      .notify(
        'info',
        'Escolha uma linha "Ignorada pelo jogo" nas Configurações de Ação e use "Reescrever em script…".',
      );
    return false;
  }
  if (!canWrite(env)) {
    store.getState().notify('warning', 'Este projeto não tem a sua confiança: os scripts dele só podem ser lidos.');
    return false;
  }
  const doc = store.getState().doc;
  if (!doc) return false;
  const hadScripts = projectHasScripts(doc);
  // o arquivo das macros já existe no disco? Lê antes (o comando acrescenta, nunca sobrescreve sem ler)
  const disk = await listScripts(store);
  if (disk.includes(MACROS_FILE)) await loadScripts(store, [MACROS_FILE]);
  const loc = devLocation(env.source);
  const chapter = placeOf(doc.project, req.slide)?.chapter;
  const found = loc ? await vbaMacro(loc.root, loc.id, req.action.macro, chapter) : null;
  const ok = store.getState().dispatch(rewriteMacro, {
    macro: req.action.macro,
    vba: found?.text ?? null,
    where: found?.text ? `${found.file}, linha ${found.line}` : null,
  });
  const fn = macroFunctionName(req.action.macro);
  if (!ok && !(MACROS_FILE in (store.getState().doc?.files ?? {}))) return false;
  const action: RunScriptAction = { do: 'runScript', module: MACROS_MODULE, fn };
  req.replace(action);
  if (!hadScripts) trustCreatedHere(store);
  // o arquivo reescrito em foco; a Referência VBA (só leitura) aberta ao lado, como aba
  if (found?.text) openScripts(store, found.file);
  const text = store.getState().doc?.files[MACROS_FILE] ?? '';
  const line = text.split('\n').findIndex((l) => new RegExp(`function\\s+${fn}\\s*\\(`).test(l)) + 1;
  openScripts(store, MACROS_FILE, line || undefined);
  return true;
}

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'dev.scripts',
    label: 'Editor de Scripts',
    tip: 'Scripts e macros do projeto em JavaScript/TypeScript (Alt+F11, como o Visual Basic do PowerPoint).',
    icon: BracesIcon,
    keys: ['Alt+F11'],
    global: true,
    keywords: ['codigo', 'script', 'scripts', 'macro', 'macros', 'vba', 'javascript', 'typescript', 'programar'],
    enabled: hasDoc,
    checked: (env) => codeExt(st(env).view).open === true,
    run: (env) => {
      if (codeExt(st(env).view).open) closeScripts(env.store);
      else openScripts(env.store);
    },
  },
  {
    id: 'dev.newScript',
    label: 'Novo Script',
    // sem "minigame" na dica nem nas palavras (L01, §1.2): a palavra do amigo leva ao "Minigame deste slide" (L06),
    // nunca a uma guia escondida — os tipos (Minigame, Função, Vazio) estão na própria janela Novo Script
    tip: 'Cria um script ou macro na pasta scripts/ do projeto.',
    keywords: ['script', 'codigo', 'macro'],
    enabled: canWrite,
    run: (env) => openNewScript(env.store),
  },
  {
    id: 'dev.console',
    label: 'Console',
    tip: 'Mensagens e erros dos scripts e das regras na prévia; avalia uma expressão do jogo (Placar + 1, Placar = 5).',
    keywords: ['log', 'erro', 'erros', 'depurar', 'console', 'expressao'],
    enabled: hasDoc,
    checked: (env) => codeExt(st(env).view).console === true,
    run: (env) => toggleConsole(env.store),
  },
  {
    id: 'dev.rewriteMacro',
    label: 'Reescrever em script…',
    tip: 'Transforma uma macro do PowerPoint que o jogo ignora (VBA) num script do projeto, com o VBA como comentário.',
    keywords: ['vba', 'macro', 'reescrever', 'ignorada'],
    enabled: hasDoc,
    run: (env) => void runRewriteMacro(env),
  },
];
