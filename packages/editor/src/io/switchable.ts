/**
 * Fonte TROCÁVEL: o objeto que a janela (App, E03) guarda como "a fonte do projeto aberto" — e de
 * onde saem as URLs de imagens do palco e das miniaturas (`assetResolverFor`) — continua o MESMO
 * quando o E02 abre outra pasta (Abrir pasta…, Novo projeto, Salvar como): só o ALVO muda.
 *
 * É o contorno enquanto a janela não oferece um "abrir esta fonte" para as outras áreas (pedido ao
 * E03 no CONTRACT): toda fonte que o App recebe passa por `createDevSource` (E02), que devolve uma
 * trocável. Para abrir outra pasta sem misturar nada:
 *   `stage(nova)` — LEITURAS (`readJson`, `fs`) já vão para a nova; URLs, rótulo e chave continuam os da
 *   atual (o palco ainda mostra o projeto antigo);
 *   `commit()` — no `beforeOpen`, quando o documento novo entra no store, tudo passa para a nova;
 *   `rollback()` — a abertura falhou/foi cancelada: volta como estava.
 */
import { sourceList, sourceReadText, type ProjectSource } from './source.ts';

export interface SwitchableSource extends ProjectSource {
  readonly switchable: true;
  /** Alvo atual (o projeto aberto). */
  readonly target: ProjectSource;
  /** De onde as LEITURAS vêm agora (o alvo em preparo, senão o atual). */
  readonly reading: ProjectSource;
  stage(next: ProjectSource): void;
  commit(): void;
  rollback(): void;
  /** Troca o alvo na hora (Salvar como: mesmo documento, outra pasta). */
  retarget(next: ProjectSource): void;
}

export function isSwitchable(s: ProjectSource | null | undefined): s is SwitchableSource {
  return !!s && (s as Partial<SwitchableSource>).switchable === true;
}

/** Embrulha uma fonte (uma trocável é devolvida como está). */
export function switchable(initial: ProjectSource): SwitchableSource {
  if (isSwitchable(initial)) return initial;
  let target = initial;
  let staged: ProjectSource | null = null;
  const reading = (): ProjectSource => staged ?? target;
  return {
    switchable: true,
    get target() {
      return target;
    },
    get reading() {
      return reading();
    },
    get kind() {
      return target.kind;
    },
    get label() {
      return target.label;
    },
    get key() {
      return target.key;
    },
    get fs() {
      return reading().fs;
    },
    get writer() {
      return reading().writer;
    },
    get readOnlyReason() {
      return reading().readOnlyReason;
    },
    readJson: (path) => reading().readJson(path),
    // F6 (L01): texto e listagem (scripts) pela fonte que LÊ — `sourceReadText`/`sourceList` caem no `fs`
    readText: (path) => sourceReadText(reading(), path),
    listFiles: async (dir) => (await sourceList(reading(), dir)) ?? [],
    imageUrl: (ref, displayPt, opts) => target.imageUrl(ref, displayPt, opts),
    mediaUrl: (asset) => target.mediaUrl(asset),
    fontCssUrl: () => target.fontCssUrl(),
    fontCssUrlFor: (families) => target.fontCssUrlFor?.(families) ?? null,
    dispose: () => target.dispose?.(),
    stage(next) {
      staged = next;
    },
    commit() {
      if (!staged || staged === target) return;
      const old = target;
      target = staged;
      staged = null;
      old.dispose?.();
    },
    rollback() {
      if (staged && staged !== target) staged.dispose?.();
      staged = null;
    },
    retarget(next) {
      if (next === target) return;
      const old = target;
      target = next;
      staged = null;
      old.dispose?.();
    },
  };
}
