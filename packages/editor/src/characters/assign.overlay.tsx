/**
 * Janela **Falante…** (dono: V04 — PLANO_F5 V04: "trocar o falante de 10 falas selecionadas = 1 entrada"):
 * para as falas selecionadas na faixa, um botão por personagem (com a cor e o Ctrl+N) e **Narração (sem
 * falante)** — UM clique troca o falante de todas numa entrada (`assignSpeaker`: nas falas com layout só
 * `line.speaker` muda; nome, cor, retrato e lado vêm do personagem). Aberta pelo menu das miniaturas. O rótulo
 * Ctrl+N vale em toda fala (desde a V03 o Falante da fala troca também numa fala com layout — W9, pedido 3 da
 * V03). O ajuste das falas (`line.fit`) é refeito na MESMA entrada: no inline/NVL o nome entra na vaga da fala
 * (W9, pedido 6 da V03 — `dispatchRefitting`).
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
  tokens,
} from '@fluentui/react-components';
import type { Character, CharacterId } from '@vnbobo/format';
import { useEffect } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import type { OverlayDef } from '../app/extensions.tsx';
import { assignSpeaker } from '../doc/commands/characters.ts';
import { dispatchRefitting } from '../speech/refit.ts';
import { charactersExt, imageSrc, openAssign } from './state.ts';

const NO_CHARACTERS: readonly Character[] = Object.freeze([]);
/** ID da janela (modal pelo store). */
const ASSIGN_MODAL = 'character.assign';

const useStyles = makeStyles({
  surface: { width: '520px', maxWidth: 'calc(100vw - 32px)' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '6px' },
  who: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    justifyContent: 'flex-start',
    minHeight: '44px',
  },
  dot: {
    width: '14px',
    height: '14px',
    borderRadius: '50%',
    flexShrink: 0,
    border: `1px solid ${tokens.colorNeutralStroke1}`,
  },
  img: { width: '28px', height: '28px', objectFit: 'contain' },
  key: { marginLeft: 'auto', fontSize: tokens.fontSizeBase100, color: tokens.colorNeutralForeground3 },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
});

function AssignDialog({ slides }: { slides: readonly string[] }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const characters = useEditor((s) => s.doc?.project.characters ?? NO_CHARACTERS);
  useEffect(() => env.store.getState().openModal(ASSIGN_MODAL), [env]);
  const close = (): void => openAssign(env.store, null);
  const pick = (character: CharacterId | null): void => {
    const st = env.store.getState();
    st.flushPending();
    // o nome entra no texto MOSTRADO do inline/NVL: o ajuste das falas é medido de novo na MESMA entrada
    dispatchRefitting(env, assignSpeaker, { slides, character }, slides);
    close();
  };
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : close())}>
      <DialogSurface className={styles.surface} aria-label="Falante" data-testid="assign-speaker">
        <DialogBody>
          <DialogTitle>
            {slides.length === 1 ? 'Quem fala nesta fala?' : `Quem fala nas ${slides.length} falas selecionadas?`}
          </DialogTitle>
          <DialogContent>
            <div className={styles.grid}>
              {characters.map((c, i) => {
                const src = c.icon ? imageSrc(env, c.icon, 28) : null;
                return (
                  <Button key={c.id} className={styles.who} data-assign={c.id} onClick={() => pick(c.id)}>
                    <span className={styles.dot} style={{ backgroundColor: c.color ?? 'transparent' }} />
                    {src ? <img className={styles.img} src={src} alt="" /> : null}
                    <span>{c.name}</span>
                    {i < 9 ? <span className={styles.key}>{`Ctrl+${i + 1}`}</span> : null}
                  </Button>
                );
              })}
              <Button className={styles.who} data-assign="" onClick={() => pick(null)}>
                Narração (sem falante)
              </Button>
            </div>
            <p className={styles.hint}>
              Nas falas com layout de jogo, o nome, a cor, o retrato e o lado vêm do personagem sozinhos.
            </p>
          </DialogContent>
          <DialogActions>
            <Button className={styles.coarse} data-testid="assign-cancel" onClick={close}>
              Cancelar
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

function AssignOverlay() {
  const slides = useEditor((s) => (s.doc ? charactersExt(s.view).assign : undefined));
  return slides?.length ? <AssignDialog slides={slides} /> : null;
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: ASSIGN_MODAL, order: 46, component: AssignOverlay }];
