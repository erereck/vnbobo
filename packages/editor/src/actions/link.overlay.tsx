/**
 * Janela **Link** (Inserir › Links › Link, Ctrl+K, e "Link…"/"Editar Link…" no botão direito; dono:
 * E11 — docs/EDITOR.md §11.1). Imita o "Inserir Hiperlink › Colocar neste Documento" do PowerPoint,
 * que foi como o amigo fez o JANTAR inteiro: Primeiro / Último / Próximo / Anterior + a LISTA de
 * slides com miniatura, número e NOME (o `SlidePicker` do E04, com busca pelo texto do slide).
 *
 * Grava a MESMA `on.click` da 1ª aba das Configurações de Ação (`setLink`), com as regras do `ui` e
 * do menu (§11.4) no mesmo comando. Com TEXTO selecionado na edição no lugar, o link é do TRECHO
 * (`RunStyleChange` `link` pela sessão do E09), com as MESMAS regras (`textLinkRules`) antes. Modal
 * pelo store (`openModal`): Ctrl+D/Delete não mexem no slide por trás; Esc fecha sempre.
 */
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  makeStyles,
  MessageBar,
  MessageBarBody,
  tokens,
} from '@fluentui/react-components';
import type { Action, ObjectId, SlideId, TextLink } from '@vnbobo/format';
import { useEffect, useState } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import type { OverlayDef } from '../app/extensions.tsx';
import {
  hasOtherNavigation,
  linkTargetOf,
  setLink,
  textLinkFor,
  textLinkRules,
  type LinkTarget,
} from '../doc/commands/actions.ts';
import { step } from '../doc/transaction.ts';
import type { EditorDoc } from '../doc/model.ts';
import { readObject, viewSlide } from '../doc/slide-view.ts';
import { conditionPhrase } from '../logic/phrases.ts';
import { activeTextSession } from '../text/active.ts';
import { SlidePicker, type PickTarget } from '../thumbnails/SlidePicker.tsx';
import { slidePhrase } from './context.ts';
import { actionsExt, closeOnEscape, openLinkDialog, type LinkDialogState } from './view.ts';

const useStyles = makeStyles({
  surface: { width: '620px', maxWidth: 'calc(100vw - 32px)' },
  form: { display: 'flex', flexDirection: 'column', gap: '10px' },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  label: { fontWeight: tokens.fontWeightSemibold },
});

/** Destino do seletor → destino do Link (e de volta). */
export function linkTargetFromPick(p: PickTarget): LinkTarget {
  return p.kind === 'slide' ? { kind: 'slide', slide: p.slide } : { kind: p.kind };
}

export function pickFromLinkTarget(t: LinkTarget | null): PickTarget | null {
  if (!t) return null;
  if (t.kind === 'slide') return { kind: 'slide', slide: t.slide };
  if (t.kind === 'call' || t.kind === 'endShow') return null;
  return { kind: t.kind };
}

/** Listas de clique em jogo: a do trecho em edição ou a de cada objeto. */
function clickLists(doc: EditorDoc, state: LinkDialogState, textLink: TextLink | null): (Action[] | undefined)[] {
  if (state.text) return [textLink?.click];
  return state.ids.map((id) => readObject(doc, state.slide, id)?.on?.click as Action[] | undefined);
}

/** Link atual dos objetos (o comum a todos) ou do texto em edição. */
export function currentLink(doc: EditorDoc, state: LinkDialogState, textLink: TextLink | null): LinkTarget | null {
  const targets = clickLists(doc, state, textLink).map(linkTargetOf);
  const first = targets[0] ?? null;
  return targets.every((t) => JSON.stringify(t) === JSON.stringify(first)) ? first : null;
}

/**
 * F6 (L06): os slides com "Mostrar na sequência só quando…" (a cópia `Section.conditional` do projeto — vale também
 * para seções não carregadas), na ordem do projeto: o slide e a condição.
 */
export function conditionalSlides(doc: EditorDoc): { slide: SlideId; cond: string }[] {
  const out: { slide: SlideId; cond: string }[] = [];
  for (const c of doc.project.chapters)
    for (const s of c.sections)
      for (const id of s.slides) {
        const cond = s.conditional?.[id];
        if (cond !== undefined) out.push({ slide: id, cond });
      }
  return out;
}

/**
 * F6 (L06 — F6_DESENHO §D2.2, §D5.7): a janela Link MARCA os slides com condição de sequência — o link (navegação
 * EXPLÍCITA) entra mesmo com a condição falsa; o aviso aparece quando o slide escolhido tem a condição, e a dica lista
 * os slides com condição do projeto.
 */
function ConditionalNote({ doc, pick }: { doc: EditorDoc; pick: PickTarget | null }) {
  const styles = useStyles();
  const all = conditionalSlides(doc);
  if (!all.length) return null;
  const here = pick?.kind === 'slide' ? all.find((x) => x.slide === pick.slide) : undefined;
  if (here)
    return (
      <MessageBar intent="warning" data-testid="link-conditional">
        <MessageBarBody>
          Este slide tem condição ("Mostrar na sequência só quando {conditionPhrase(here.cond, doc)}") — o link entra
          mesmo assim, mesmo com a condição falsa.
        </MessageBarBody>
      </MessageBar>
    );
  const names = all.slice(0, 4).map((x) => slidePhrase(doc, x.slide));
  return (
    <span className={styles.hint} data-testid="link-conditional-list">
      ↷ Slides com condição de sequência (o link entra mesmo assim): {names.join(', ')}
      {all.length > 4 ? ` e mais ${all.length - 4}` : ''}.
    </span>
  );
}

/** Algum objeto (ou o trecho) tem navegação condicional que a janela não mostra (fica na lista)? */
export function linkHasOtherNavigation(doc: EditorDoc, state: LinkDialogState, textLink: TextLink | null): boolean {
  return clickLists(doc, state, textLink).some(hasOtherNavigation);
}

/**
 * Aplica o Link (ou o tira, com `null`): nos objetos, UM comando com as regras; no texto, as regras
 * (`textLinkRules`: o `ui` da forma e o slide que vira menu — §11.4 regras 1 e 6) e o link do trecho pela
 * sessão do E09 num commit só — UMA entrada (o Pedido 2 do E11, feito na V03 pelos passos `before` do
 * `applyRunChange`). Se o trecho não mudou (mesmo link, sessão sem seleção), as regras não entram.
 */
export function applyLink(
  env: ReturnType<typeof useEditorEnv>,
  state: LinkDialogState,
  target: LinkTarget | null,
): boolean {
  const st = env.store.getState();
  if (!state.text) return st.dispatch(setLink, { slide: state.slide, ids: state.ids, target });
  const session = activeTextSession(env.store);
  const id = state.ids[0] as ObjectId | undefined;
  if (!session || !id || !st.doc) return false;
  const link = textLinkFor(target, session.formatState().link);
  // as regras (o `ui` da forma, o slide que vira menu) e o link do trecho num commit só: UMA entrada (pedido
  // E11 (2), feito na V03 — antes eram duas); sem mudança no trecho, as regras também não entram
  const before = target ? [step(textLinkRules, { slide: state.slide, id, target })] : [];
  session.applyRunChange({ kind: 'link', link }, target ? 'Link' : 'Remover Link', undefined, before);
  session.focus();
  return true;
}

function LinkDialog({ state }: { state: LinkDialogState }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  useEffect(() => env.store.getState().openModal('actions.link'), [env]);
  const close = (): void => {
    openLinkDialog(env.store, null);
    if (state.text) activeTextSession(env.store)?.focus();
  };
  const [{ initial, other }] = useState(() => {
    const textLink = state.text ? (activeTextSession(env.store)?.formatState().link ?? null) : null;
    return doc
      ? { initial: currentLink(doc, state, textLink), other: linkHasOtherNavigation(doc, state, textLink) }
      : { initial: null, other: false };
  });
  const [pick, setPick] = useState<PickTarget | null>(() => pickFromLinkTarget(initial));
  if (!doc || !viewSlide(doc, state.slide)) return null;
  const relative = pick && (pick.kind === 'next' || pick.kind === 'prev');
  const submit = (p: PickTarget | null = pick): void => {
    if (!p) return;
    applyLink(env, state, linkTargetFromPick(p));
    openLinkDialog(env.store, null);
  };
  const remove = (): void => {
    applyLink(env, state, null);
    openLinkDialog(env.store, null);
  };
  const what = state.text
    ? 'no texto selecionado'
    : state.ids.length > 1
      ? `nos ${state.ids.length} objetos`
      : 'no objeto';
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : close())}>
      <DialogSurface
        className={styles.surface}
        aria-label="Link"
        data-testid="link-dialog"
        onKeyDown={closeOnEscape(close)}
      >
        <DialogBody>
          <DialogTitle>{initial ? 'Editar Link' : 'Link'}</DialogTitle>
          <DialogContent className={styles.form}>
            <span className={styles.label}>Colocar neste documento — ao tocar/clicar {what}, ir para:</span>
            {other ? (
              <MessageBar intent="info" data-testid="link-other-nav">
                <MessageBarBody>
                  {state.text ? 'Este trecho' : state.ids.length > 1 ? 'Um destes objetos' : 'Este objeto'} também tem
                  navegação com condição ("Quando…" ou dentro de "Se…"): ela fica como está na lista de ações
                  (Configurações de Ação). O Link troca só o destino sem condição.
                </MessageBarBody>
              </MessageBar>
            ) : null}
            <SlidePicker
              value={pick}
              onChange={setPick}
              onPick={(t) => submit(t)}
              relative={['first', 'last', 'next', 'prev']}
              height={320}
              autoFocus
              label="Destino do link"
            />
            <ConditionalNote doc={doc} pick={pick} />
            {relative ? (
              <MessageBar intent="info">
                <MessageBarBody>
                  "{pick.kind === 'next' ? 'Próximo slide' : 'Slide anterior'}" é RELATIVO: muda se você inserir ou
                  mover slides. Para voltar ao hub use "Último slide exibido" (Configurações de Ação) ou escolha o slide
                  na lista.
                </MessageBarBody>
              </MessageBar>
            ) : (
              <span className={styles.hint}>
                O slide escolhido na lista fica ligado pelo NOME/ID: inserir slides não muda o destino.
              </span>
            )}
          </DialogContent>
          <DialogActions>
            {initial ? (
              <Button onClick={remove} data-testid="link-remove">
                Remover Link
              </Button>
            ) : null}
            <Button appearance="primary" disabled={!pick} onClick={() => submit()} data-testid="link-ok">
              OK
            </Button>
            <Button onClick={close}>Cancelar</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

function LinkOverlay() {
  const state = useEditor((s) => actionsExt(s.view).link);
  return state ? <LinkDialog key={`${state.slide}|${state.ids.join(',')}|${state.text}`} state={state} /> : null;
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: 'actions.link', order: 45, component: LinkOverlay }];
