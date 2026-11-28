/**
 * Janela **Criar layout a partir da seleção** (V05 — docs/PLANO_F5.md): mostra o que a seleção vira ANTES de
 * criar (as vagas pelo papel, com a cor de quem fala; a máquina de escrever e as entradas tiradas da
 * timeline; as animações que ficam de fora), o nome e onde aplicar — só criar, este slide, ou a SEQUÊNCIA
 * (este e os vizinhos com a mesma caixa). Cada opção diz QUANTOS slides mudam pelo MESMO plano do comando
 * (`layoutApplyPlan`): a base passa junto com as falas vinculadas que herdam a caixa dela, e os que ficam como
 * estão são contados com o motivo. UMA entrada de desfazer. Modal enquanto aberta.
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
  Field,
  Input,
  makeStyles,
  Radio,
  RadioGroup,
  tokens,
} from '@fluentui/react-components';
import { useEffect, useMemo, useState } from 'react';
import type { OverlayDef } from '../app/extensions.tsx';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import {
  layoutApplyPlan,
  layoutFromSelection,
  newLayoutId,
  planLayoutFromSelection,
  roleName,
  type LayoutApplyPlan,
} from '../doc/commands/layouts.ts';
import { isFullyLoaded, placeOf, type EditorDoc } from '../doc/model.ts';
import { matchPreset } from '../animation/presets.ts';
import { fromSelectionView, openFromSelection, openMaster, type FromSelectionView } from './state.ts';

const useStyles = makeStyles({
  form: { display: 'flex', flexDirection: 'column', gap: '10px' },
  list: { margin: 0, paddingLeft: '18px' },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  wide: { width: '560px', maxWidth: 'calc(100vw - 32px)' },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
});

const TINTS = { fill: 'no preenchimento', line: 'no contorno', text: 'no texto' } as const;

function FromSelectionDialog({ view }: { view: FromSelectionView }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const [name, setName] = useState('Fala');
  const [apply, setApply] = useState<'none' | 'slide' | 'sequence'>('sequence');
  const [openAfter, setOpenAfter] = useState(true);
  useEffect(() => env.store.getState().openModal('layouts.fromSelection'), [env]);
  const plan = useMemo(() => (doc ? planLayoutFromSelection(doc, view.slide, view.ids) : null), [doc, view]);
  // o MESMO plano do comando: a janela e a barra dizem o mesmo número (as falas vinculadas mudam junto)
  const one = useMemo(() => (doc ? layoutApplyPlan(doc, view.slide, view.ids, 'slide') : null), [doc, view]);
  const sequence = useMemo(() => (doc ? layoutApplyPlan(doc, view.slide, view.ids, 'sequence') : null), [doc, view]);
  const close = (): void => openFromSelection(env.store, null);
  if (!doc || !plan || !one || !sequence) return null;
  const chosen = apply === 'slide' ? one : apply === 'sequence' ? sequence : null;
  const loading = !isFullyLoaded(doc);
  const tw = plan.typewriter;
  const twLabel = tw
    ? `${tw.custom ? (matchPreset({ ...tw.custom, target: { object: 'x' }, start: 'with', delay: 0 })?.preset.label ?? 'efeito') : 'Aparecer'} por letra, ${tw.letterMs} ms entre letras`
    : 'nenhuma (o texto aparece inteiro)';
  const ok = plan.slots.some((s) => s.role === 'dialogue');
  const confirm = (): void => {
    const id = newLayoutId(doc.project, name || 'fala');
    const done = env.store.getState().dispatch(layoutFromSelection, {
      slide: view.slide,
      ids: view.ids,
      id,
      name: name.trim() || 'Fala',
      apply,
    });
    // fechar esta janela e abrir o Slide Mestre DEPOIS da frase do alcance da V02 (microtarefa do
    // `link/reach-watch.ts`, posta pelo dispatch): ela entra na MESMA mensagem do gesto. Fechar/abrir janela é
    // um `set` do store (o efeito do modal também) e fecharia o gesto antes — a barra, que mostra só a última,
    // trocaria o resultado do comando ("Aplicado a N slides…") pela frase
    queueMicrotask(() => {
      close();
      if (done && openAfter) openMaster(env.store, { layout: id });
    });
  };
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : close())}>
      <DialogSurface className={styles.wide} aria-label="Criar layout a partir da seleção">
        <DialogBody>
          <DialogTitle>Criar layout a partir da seleção</DialogTitle>
          <DialogContent className={styles.form}>
            {ok ? (
              <>
                <span>Os objetos selecionados viram um layout de jogo:</span>
                <ul className={styles.list} data-plan-slots={plan.slots.map((s) => s.role).join(' ')}>
                  {plan.slots.map((s) => (
                    <li key={`${s.role}${s.object}`}>
                      {roleName(s.role)}
                      {s.tint ? ` — recebe a cor de quem fala ${TINTS[s.tint]}` : ''}
                    </li>
                  ))}
                  {plan.decor.length ? (
                    <li>{`${plan.decor.length === 1 ? '1 objeto' : `${plan.decor.length} objetos`} sem papel (decoração)`}</li>
                  ) : null}
                </ul>
                <span>{`Máquina de escrever: ${twLabel}.`}</span>
                {plan.entrances ? (
                  <span>{`${plan.entrances === 1 ? '1 entrada animada' : `${plan.entrances} entradas animadas`} (tocam a cada fala).`}</span>
                ) : null}
                {plan.skippedEffects ? (
                  <span className={styles.hint}>
                    {`${plan.skippedEffects === 1 ? '1 animação desses objetos não é' : `${plan.skippedEffects} animações desses objetos não são`} de entrada e não ${plan.skippedEffects === 1 ? 'entra' : 'entram'} no layout.`}
                  </span>
                ) : null}
                {plan.split ? (
                  <span className={styles.hint}>
                    A caixa de fala tem fundo e contorno: vira duas peças no layout (a Caixa e o Texto).
                  </span>
                ) : null}
                <Field label="Nome do layout">
                  <Input value={name} onChange={(_, d) => setName(d.value)} className={styles.coarse} />
                </Field>
                <RadioGroup value={apply} onChange={(_, d) => setApply(d.value as typeof apply)} aria-label="Aplicar">
                  <Radio value="none" label="Só criar o layout" className={styles.coarse} />
                  <Radio
                    value="slide"
                    label={`Aplicar a este slide${reach(one, true)}`}
                    className={styles.coarse}
                    data-apply-count={one.slides.length}
                  />
                  <Radio
                    value="sequence"
                    label={`Aplicar à sequência: este e os vizinhos com a mesma caixa${reach(sequence, false)}`}
                    className={styles.coarse}
                    data-apply-count={sequence.slides.length}
                  />
                </RadioGroup>
                {chosen?.skipped.length ? (
                  <span className={styles.hint} data-apply-skipped={chosen.skipped.length}>
                    {skippedText(doc, chosen)}
                  </span>
                ) : null}
                {loading && chosen ? (
                  <span className={styles.hint}>
                    Espere o projeto terminar de carregar para aplicar (falas de seções ainda não lidas podem herdar
                    destes slides).
                  </span>
                ) : null}
                <span className={styles.hint}>
                  Ao aplicar, a caixa, o nome e o ▶ saem dos slides e a fala de cada um vai para o layout (o mesmo
                  palco) — também a das falas vinculadas que herdam a caixa deles, cada uma com a sua. Uma entrada de
                  desfazer.
                </span>
                <Checkbox
                  checked={openAfter}
                  onChange={(_, d) => setOpenAfter(!!d.checked)}
                  label="Abrir o Slide Mestre depois"
                />
              </>
            ) : (
              <span>Selecione também a caixa de fala (uma forma com texto).</span>
            )}
          </DialogContent>
          <DialogActions>
            <Button
              appearance="primary"
              className={styles.coarse}
              disabled={!ok}
              onClick={confirm}
              data-testid="from-selection-create"
            >
              Criar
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

/** O alcance de uma opção (PLANO_F5 regra 7): quantos slides mudam, e quantos deles são falas vinculadas. */
function reach(p: LayoutApplyPlan, single: boolean): string {
  const n = p.slides.length;
  if (!n) return ' (fica como está)';
  if (single && n === 1) return '';
  const linked = p.linked
    ? `, ${p.linked === 1 ? '1 fala vinculada que herda' : `${p.linked} falas vinculadas que herdam`} a caixa`
    : '';
  return ` (${n === 1 ? '1 slide' : `${n} slides`}${linked})`;
}

/** Os que ficam como estão (os 2 primeiros com o motivo). */
function skippedText(doc: EditorDoc, p: LayoutApplyPlan): string {
  const k = p.skipped.length;
  const first = p.skipped
    .slice(0, 2)
    .map((x) => `slide ${placeOf(doc.project, x.slide)?.number ?? x.slide}: ${x.why}`)
    .join('; ');
  return `${k === 1 ? '1 slide fica como está' : `${k} slides ficam como estão`} — ${first}${k > 2 ? '…' : ''}.`;
}

function FromSelectionOverlay() {
  const view = useEditor((s) => fromSelectionView(s.view));
  return view ? <FromSelectionDialog view={view} /> : null;
}

export const OVERLAYS: readonly OverlayDef[] = [
  { id: 'layouts.fromSelection', order: 41, component: FromSelectionOverlay },
];
