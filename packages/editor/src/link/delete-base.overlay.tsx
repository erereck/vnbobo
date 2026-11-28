/**
 * Janela **Excluir base de falas…** (V02 — PLANO_F5 "excluir base com dependentes", EDITOR §12.2 e §8.7):
 * excluir um slide de que outras falas herdam promove UMA delas (`promoteDependent`: a herdeira toma o lugar
 * da base com os MESMOS objetos; os saves que estavam na base abrem nela — `redirects.slides`), numa
 * entrada de desfazer. A janela mostra, para cada base, qual fala toma o lugar (padrão: a 1ª na faixa que
 * não remove nada — `pickHeir`) e deixa TROCAR; quando na escolhida um objeto que ela tinha removido
 * volta OCULTO e o mundo do jogo o alcança (`collectWorldTargets` — uma ação pode mostrá-lo), ela AVISA
 * e oferece outra fala ou Cancelar.
 *
 * Aberta por `openDeleteBase` (comando `link.deleteBase` do menu das miniaturas); enquanto aberta é MODAL.
 * Contorno até o arquiteto do editor ligar o Delete/Excluir Slide a ela (pedido no CONTRACT): o Delete de
 * sempre promove o padrão e avisa na barra quando um objeto do mundo volta oculto (Ctrl+Z desfaz).
 */
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Dropdown,
  Field,
  makeStyles,
  Option,
  tokens,
} from '@fluentui/react-components';
import type { ObjectId, SlideId } from '@vnbobo/format';
import { useEffect, useMemo, useState } from 'react';
import type { OverlayDef } from '../app/extensions.tsx';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { promotionPreview, type PromotionPreview } from '../doc/commands/link.ts';
import { deleteSlides } from '../doc/commands/slides.ts';
import { isFullyLoaded, orderedSlideIds, placeOf, type EditorDoc } from '../doc/model.ts';
import { readObject } from '../doc/slide-view.ts';
import type { EditorStore, ViewState } from '../doc/store.ts';

/** Área do `view.ext` da janela. */
export const DELETE_BASE_VIEW = 'linkDeleteBase';

interface DeleteBaseView {
  readonly ids: readonly SlideId[];
}

function deleteBaseView(view: Pick<ViewState, 'ext'>): DeleteBaseView | null {
  return (view.ext[DELETE_BASE_VIEW] as DeleteBaseView | null | undefined) ?? null;
}

/** Abre a janela para excluir `ids` (com as bases que têm falas dependentes); `null` fecha. */
export function openDeleteBase(store: EditorStore, ids: readonly SlideId[] | null): void {
  store
    .getState()
    .setViewExt(DELETE_BASE_VIEW, ids && ids.length ? ({ ids: [...ids] } satisfies DeleteBaseView) : null);
}

const useStyles = makeStyles({
  form: { display: 'flex', flexDirection: 'column', gap: '12px' },
  step: { display: 'flex', flexDirection: 'column', gap: '6px' },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  warn: {
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorPaletteDarkOrangeForeground1,
    backgroundColor: tokens.colorPaletteYellowBackground1,
    padding: '6px 8px',
    borderRadius: tokens.borderRadiusMedium,
  },
  wide: { width: '560px', maxWidth: 'calc(100vw - 32px)' },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
});

const num = (doc: EditorDoc, id: SlideId): string => {
  const n = placeOf(doc.project, id)?.number;
  return n !== undefined ? `slide ${n}` : id;
};

/** Os dependentes diretos que FICAM, na ordem da faixa (candidatos a herdeira). */
export function heirCandidates(doc: EditorDoc, step: PromotionPreview, ids: readonly SlideId[]): SlideId[] {
  const gone = new Set(ids);
  const pos = new Map(orderedSlideIds(doc.project).map((x, i) => [x, i] as const));
  return step.dependents.filter((d) => !gone.has(d)).sort((a, b) => (pos.get(a) ?? 0) - (pos.get(b) ?? 0));
}

/** Nomes dos objetos (para o aviso). */
function objectNames(doc: EditorDoc, slide: SlideId, ids: readonly ObjectId[]): string {
  return ids.map((id) => `"${readObject(doc, slide, id)?.name || id}"`).join(', ');
}

function DeleteBaseDialog({ ids }: { ids: readonly SlideId[] }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const [heirs, setHeirs] = useState<Record<SlideId, SlideId>>({});
  useEffect(() => env.store.getState().openModal('link.deleteBase'), [env]);
  const steps = useMemo(() => (doc ? promotionPreview(doc, ids, heirs) : []), [doc, ids, heirs]);
  const close = (): void => openDeleteBase(env.store, null);
  if (!doc) return null;
  const blocked = steps.some((s) => s.worldRevived.length > 0);
  const confirm = (): void => {
    const s = env.store.getState();
    const saved = s.savedDoc;
    const unsaved = saved ? ids.filter((id) => placeOf(saved.project, id) === null) : [];
    const chosen: Record<SlideId, SlideId> = {};
    for (const st of steps) chosen[st.base] = st.heir;
    close();
    s.dispatch(deleteSlides, {
      ids,
      unsaved,
      heirs: chosen,
      ...(isFullyLoaded(doc) ? { references: 'retarget' as const } : {}),
    });
  };
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : close())}>
      <DialogSurface className={styles.wide} aria-label="Excluir base de falas">
        <DialogBody>
          <DialogTitle>Excluir base de falas</DialogTitle>
          <DialogContent className={styles.form}>
            {steps.length ? null : <span>Nenhum dos slides escolhidos é base de falas que ficam.</span>}
            {steps.map((st) => {
              const options = heirCandidates(doc, st, ids);
              return (
                <div key={st.base} className={styles.step} data-delete-base={st.base}>
                  <span>
                    {`O ${num(doc, st.base)} é a base de ${options.length === 1 ? '1 fala' : `${options.length} falas`}: elas continuam com o MESMO palco — uma delas toma o lugar da base (com os mesmos objetos; um save que estava na base abre nela).`}
                  </span>
                  <Field label="Fala que toma o lugar da base">
                    <Dropdown
                      className={styles.coarse}
                      value={num(doc, st.heir)}
                      selectedOptions={[st.heir]}
                      onOptionSelect={(_, d) => {
                        const v = d.optionValue as SlideId | undefined;
                        if (v) setHeirs((h) => ({ ...h, [st.base]: v }));
                      }}
                      data-heir-for={st.base}
                    >
                      {options.map((o) => (
                        <Option key={o} value={o} text={num(doc, o)}>
                          {num(doc, o)}
                        </Option>
                      ))}
                    </Dropdown>
                  </Field>
                  {st.worldRevived.length ? (
                    <span className={styles.warn} role="alert" data-world-revived={st.worldRevived.join(' ')}>
                      {`No ${num(doc, st.heir)}, ${st.worldRevived.length === 1 ? 'um objeto que ele tinha removido volta' : `${st.worldRevived.length} objetos que ele tinha removido voltam`} OCULTO(S) — ${objectNames(doc, st.base, st.worldRevived)} — e uma ação do jogo pode mostrá-lo(s). Escolha outra fala ou cancele.`}
                    </span>
                  ) : st.revived.length ? (
                    <span className={styles.hint}>
                      {`No ${num(doc, st.heir)}, ${st.revived.length === 1 ? '1 objeto que ele tinha removido volta' : `${st.revived.length} objetos que ele tinha removido voltam`} oculto(s) (nenhuma ação do jogo os mostra).`}
                    </span>
                  ) : null}
                </div>
              );
            })}
            <span className={styles.hint}>Uma entrada de desfazer (Ctrl+Z desfaz tudo).</span>
          </DialogContent>
          <DialogActions>
            <Button
              appearance="primary"
              className={styles.coarse}
              onClick={confirm}
              disabled={!steps.length}
              data-testid="delete-base-confirm"
            >
              {blocked ? 'Excluir mesmo assim' : 'Excluir'}
            </Button>
            <Button className={styles.coarse} onClick={close}>
              Cancelar
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

function DeleteBaseOverlay() {
  const state = useEditor((s) => deleteBaseView(s.view));
  return state ? <DeleteBaseDialog ids={state.ids} /> : null;
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: 'link.deleteBase', order: 40, component: DeleteBaseOverlay }];
