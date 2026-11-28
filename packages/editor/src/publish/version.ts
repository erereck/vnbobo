/**
 * Versão do conteúdo FORA da história de desfazer (E13; FORMATO §10.4, docs/EDITOR.md §8.7).
 *
 * O Publicar sobe `project.contentVersion` quando um save de jogador cita o que saiu do jogo. Isso não é
 * uma edição do usuário: é um fato sobre o que já foi ao ar. Como comando (uma entrada da história), o 1º
 * Ctrl+Z depois de publicar desfazia, em silêncio, a VERSÃO em vez da última edição do usuário — e a
 * publicação seguinte saía com a versão menor que a do site (os `saveFixups` são por versão: ela só pode
 * subir). Aqui a versão muda no documento e em TODA entrada de desfazer/refazer que a traria de volta
 * (nenhum Ctrl+Z/Ctrl+Y devolve a versão velha), como a troca de ID do Salvar como (`rebaseProjectId`).
 *
 * O documento GRAVADO continua com a versão do disco e nenhum ponto da história passa a ser o gravado
 * (`cleanId` = -1, que `topId` nunca devolve): fica sujo até a gravação seguinte (o Publicar grava logo).
 *
 * Pela ação do store que muda o documento FORA da história (`rebaseOutsideHistory`, entregue pela V02 da F5 —
 * pedido E13 (9); antes era um contorno pelo `setState` do zustand). Com uma TRANSAÇÃO aberta (as prévias
 * guardam o documento de antes), cai no comando `bumpContentVersion` (uma entrada; raro: o Publicar
 * descarrega o pendente antes).
 */
import type { Patch } from 'immer';
import { bumpContentVersion } from '../doc/commands/project.ts';
import type { EditorStore } from '../doc/store.ts';

const versionOf = (v: unknown): number => (typeof v === 'number' ? v : 0);

/** O mesmo patch sem trazer de volta uma versão MENOR que `version` (`project.contentVersion`, `project`, documento). */
export function raisePatch(p: Patch, version: number): Patch {
  const [a, b] = p.path;
  if (p.path.length === 2 && a === 'project' && b === 'contentVersion') {
    // "remove" (versão que não existia) ou um valor menor: passa a ser a versão nova
    if (p.op === 'remove' || versionOf(p.value) < version) return { op: 'replace', path: p.path, value: version };
    return p;
  }
  const v = p.value as { contentVersion?: unknown; project?: { contentVersion?: unknown } } | undefined;
  if (p.path.length === 1 && a === 'project' && v && typeof v === 'object' && versionOf(v.contentVersion) < version)
    return { ...p, value: { ...v, contentVersion: version } };
  if (p.path.length === 0 && v?.project && versionOf(v.project.contentVersion) < version)
    return { ...p, value: { ...v, project: { ...v.project, contentVersion: version } } };
  return p;
}

/**
 * Sobe a versão do conteúdo do documento aberto para `version` sem entrar na história. `false` = sem
 * documento ou a versão já é essa (ou maior).
 */
export function raiseContentVersion(store: EditorStore, version: number): boolean {
  const st = store.getState();
  if (!st.doc || versionOf(st.doc.project.contentVersion) >= version) return false;
  if (st.inTransaction()) {
    // raro (o Publicar descarrega o pendente antes): como comando, uma entrada por passo
    let ok = false;
    while (versionOf(store.getState().doc?.project.contentVersion) < version) {
      if (!store.getState().dispatch(bumpContentVersion, {})) break;
      ok = true;
    }
    return ok;
  }
  return st.rebaseOutsideHistory(
    (doc) => ({ ...doc, project: { ...doc.project, contentVersion: version } }),
    (p) => raisePatch(p, version),
  );
}
