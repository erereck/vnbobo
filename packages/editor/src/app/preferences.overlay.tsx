/**
 * Arquivo › **Opções** (como as "Opções do PowerPoint", E03): Geral (unidades de medida),
 * Personalizar Faixa de Opções (guia Desenvolvedor), Teclado (atalhos do PowerPoint em português
 * ou em inglês — docs/EDITOR.md §3.6) e as seções de outras tarefas (`*.options.tsx`). Janela
 * MODAL (`openModal`): os atalhos do documento param enquanto ela está aberta. OK aplica e guarda no
 * navegador (preferências POR PESSOA, nunca no projeto); Cancelar descarta.
 *
 * Abre pelo comando `file.options` (Pesquisar, KeyTips, o Backstage do E02:
 * `useUiCommands().run('file.options', env)`).
 */
import {
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  makeStyles,
  Radio,
  RadioGroup,
  tokens,
} from '@fluentui/react-components';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardProfile } from '../doc/store.ts';
import { useEditor, useEditorEnv } from './env.tsx';
import { optionSectionDefs, type OptionSectionDef, type OverlayDef } from './extensions.tsx';
import {
  chooseKeyboardProfile,
  OPTIONS_EXT,
  savePrefs,
  UNIT_LABELS,
  UNITS_EXT,
  unitsOf,
  type LengthUnit,
} from './preferences.ts';

const useStyles = makeStyles({
  surface: { maxWidth: '640px', width: '640px' },
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    padding: '8px 0',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  heading: { fontWeight: tokens.fontWeightSemibold, fontSize: tokens.fontSizeBase300, margin: '4px 0' },
  hint: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200, marginLeft: '28px' },
});

/** Texto dos dois perfis (o que muda, para a pessoa reconhecer o PowerPoint dela). */
export const PROFILE_TEXT: Readonly<Record<KeyboardProfile, { label: string; hint: string }>> = {
  pt: {
    label: 'Atalhos do PowerPoint em português',
    hint: 'Ctrl+N negrito, Ctrl+S sublinhado, Ctrl+B salvar, Ctrl+T selecionar tudo, Ctrl+L localizar, Ctrl+U substituir.',
  },
  en: {
    label: 'Atalhos do PowerPoint em inglês',
    hint: 'Ctrl+B negrito, Ctrl+U sublinhado, Ctrl+S salvar, Ctrl+A selecionar tudo, Ctrl+F localizar, Ctrl+H substituir.',
  },
};

/**
 * A janela. `sections` = as seções das tarefas (padrão: as de `*.options.tsx`; os testes passam as
 * suas).
 */
export function OptionsDialog({ sections: given }: { sections?: readonly OptionSectionDef[] }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const open = useEditor((s) => s.view.ext[OPTIONS_EXT] === true);
  const [profile, setProfile] = useState<KeyboardProfile>(() => env.store.getState().view.keyboardProfile);
  const [developer, setDeveloper] = useState(() => env.store.getState().view.developer);
  const [units, setUnits] = useState<LengthUnit>(() => unitsOf(env.store.getState().view));
  const commits = useRef(new Set<() => void>());
  const sections = useMemo(() => given ?? optionSectionDefs(), [given]);
  // registro do "o que fazer no OK" das seções (`OPTION_SECTIONS`): ESTÁVEL e com cancelamento —
  // `useEffect(() => onCommit(fn), [])` registra e, ao desmontar (ou no StrictMode), desfaz
  const onCommit = useCallback((fn: () => void): (() => void) => {
    commits.current.add(fn);
    return () => void commits.current.delete(fn);
  }, []);

  // ao abrir: o rascunho começa do estado atual; enquanto aberta, é MODAL para os atalhos. A lista
  // de commits é limpa ao FECHAR (OK, Cancelar, Esc), nunca ao abrir: os efeitos das seções (filhas)
  // rodam ANTES deste — limpar aqui jogava fora o que elas tinham acabado de registrar
  useEffect(() => {
    if (!open) return;
    const v = env.store.getState().view;
    setProfile(v.keyboardProfile);
    setDeveloper(v.developer);
    setUnits(unitsOf(v));
    const release = env.store.getState().openModal('options');
    return () => {
      release();
      commits.current.clear();
    };
  }, [open, env.store]);

  if (!open) return null;
  const close = (): void => env.store.getState().setViewExt(OPTIONS_EXT, undefined);
  const ok = (): void => {
    const st = env.store.getState();
    if (profile !== st.view.keyboardProfile) chooseKeyboardProfile(env.store, profile);
    if (developer !== st.view.developer) st.setView({ developer });
    if (units !== unitsOf(st.view)) st.setViewExt(UNITS_EXT, units);
    savePrefs({ developer, units });
    for (const fn of commits.current) fn();
    close();
  };

  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : close())}>
      <DialogSurface className={styles.surface} data-testid="options-dialog">
        <DialogBody>
          <DialogTitle>Opções do VNbobo</DialogTitle>
          <DialogContent>
            <section className={styles.section} aria-label="Geral">
              <div className={styles.heading}>Geral</div>
              <RadioGroup
                value={units}
                onChange={(_, d) => setUnits(d.value as LengthUnit)}
                aria-label="Mostrar medidas em"
                layout="horizontal"
              >
                {(Object.keys(UNIT_LABELS) as LengthUnit[]).map((u) => (
                  <Radio key={u} value={u} label={UNIT_LABELS[u]} />
                ))}
              </RadioGroup>
              <span className={styles.hint}>
                Tamanho e posição no Formatar e nas dicas (o projeto guarda em pontos).
              </span>
            </section>
            <section className={styles.section} aria-label="Personalizar Faixa de Opções">
              <div className={styles.heading}>Personalizar Faixa de Opções</div>
              <Checkbox
                checked={developer}
                onChange={(_, d) => setDeveloper(d.checked === true)}
                label="Desenvolvedor (JSON do Objeto e, depois, scripts)"
              />
            </section>
            <section className={styles.section} aria-label="Teclado">
              <div className={styles.heading}>Teclado</div>
              <RadioGroup
                value={profile}
                onChange={(_, d) => setProfile(d.value as KeyboardProfile)}
                aria-label="Atalhos de teclado"
              >
                {(['pt', 'en'] as const).map((p) => (
                  <div key={p}>
                    <Radio value={p} label={PROFILE_TEXT[p].label} />
                    <div className={styles.hint}>{PROFILE_TEXT[p].hint}</div>
                  </div>
                ))}
              </RadioGroup>
            </section>
            {sections.map(({ id, title, component: Section }) => (
              <section key={id} className={styles.section} aria-label={title}>
                <div className={styles.heading}>{title}</div>
                <Section onCommit={onCommit} />
              </section>
            ))}
          </DialogContent>
          <DialogActions>
            <Button appearance="primary" onClick={ok}>
              OK
            </Button>
            <Button onClick={close}>Cancelar</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: 'options', order: 50, component: OptionsDialog }];
