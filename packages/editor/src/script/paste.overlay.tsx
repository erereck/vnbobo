/**
 * Janela do COLAR do Modo Roteiro (dono: V03 — docs/PLANO_F5.md V03): o texto colado (do Word, do Docs, do
 * WhatsApp ou de um roteiro — `parse.ts`) vira N falas VINCULADAS logo depois da fala atual, numa entrada de
 * desfazer. ANTES de aplicar a janela mostra quantas falas, as linhas de sistema descartadas, uma prévia e — o
 * que precisa de decisão — cada NOME DESCONHECIDO ("criar personagem" / "é o personagem…" / "não é nome —
 * narração") e, havendo travessões sem nome, se são do último falante ou narração. Aberta pelo colar numa linha
 * em edição ou pelo botão "Colar roteiro…" (aí a pessoa cola no campo da janela). MODAL enquanto aberta.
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
  Radio,
  RadioGroup,
  Textarea,
  tokens,
} from '@fluentui/react-components';
import type { LineFit, SlideId } from '@vnbobo/format';
import { useEffect, useMemo, useState } from 'react';
import type { OverlayDef } from '../app/extensions.tsx';
import { useEditor, useEditorEnv, type EditorEnv } from '../app/env.tsx';
import { setLineFits } from '../doc/commands/speech.ts';
import { orderedSlideIds } from '../doc/model.ts';
import { CHARACTER_PALETTE } from '../speech/characters.overlay.tsx';
import { browserMeasurer, paginateLines, type FitMeasurer, type PaginateResult } from '../speech/fit.ts';
import { anyNvl, gestureKey, overflowWarning } from '../speech/refit.ts';
import { askMigrationFirst } from '../speech/state.ts';
import { parseScript, runsText, type ScriptParse } from './parse.ts';
import { lineIsEmpty, pasteSteps } from './paste.ts';
import { planPaste, unknownNames, type DashChoice, type NameChoice } from './plan.ts';
import { openPaste, PASTE_MODAL, requestScriptEdit, scriptExt, type PendingPaste } from './state.ts';

/** Falas mostradas na prévia. */
const PREVIEW_LINES = 8;

const useStyles = makeStyles({
  form: { display: 'flex', flexDirection: 'column', gap: '10px' },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  preview: {
    fontSize: tokens.fontSizeBase200,
    backgroundColor: tokens.colorNeutralBackground3,
    borderRadius: tokens.borderRadiusMedium,
    padding: '6px 8px',
    maxHeight: '160px',
    overflowY: 'auto',
    whiteSpace: 'pre-wrap',
  },
  names: {
    display: 'grid',
    gridTemplateColumns: 'minmax(120px, max-content) 1fr',
    gap: '6px 10px',
    alignItems: 'center',
  },
  sample: { fontSize: tokens.fontSizeBase100, color: tokens.colorNeutralForeground3 },
  wide: { width: '640px', maxWidth: 'calc(100vw - 32px)' },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
});

/** Valor do seletor de um nome desconhecido. */
function choiceValue(c: NameChoice): string {
  return c.kind === 'character' ? `character:${c.id}` : c.kind;
}

function parseChoice(v: string): NameChoice {
  if (v.startsWith('character:')) return { kind: 'character', id: v.slice('character:'.length) };
  return v === 'narration' ? { kind: 'narration' } : { kind: 'create' };
}

/** Os slides que o colar criou (os que não existiam antes), na ordem da faixa. */
function createdSince(env: EditorEnv, before: ReadonlySet<SlideId>): SlideId[] {
  const doc = env.store.getState().doc;
  if (!doc) return [];
  return orderedSlideIds(doc.project).filter((id) => !before.has(id));
}

/**
 * Aplica o colar (uma entrada): o lote + o ajuste MEDIDO de cada fala nova e, numa cena NVL, as páginas novas (mesma
 * entrada pela coalescência — `fit.ts` `paginateLines`); quem nem o mínimo resolve, o aviso com os slides.
 */
export function applyPaste(
  env: EditorEnv,
  paste: PendingPaste,
  parse: ScriptParse,
  choices: ReadonlyMap<string, NameChoice>,
  dash: DashChoice,
  /** Quem mede (padrão: o do navegador; os testes passam um falso). */
  measurer: FitMeasurer | null = null,
): boolean {
  const st = env.store.getState();
  const doc = st.doc;
  if (!doc || !parse.lines.length) return false;
  const previous = doc.slides[paste.after]?.line?.speaker ?? null;
  const plan = planPaste(parse, doc.project.characters, choices, { dash, palette: CHARACTER_PALETTE, previous });
  const fillFirst = lineIsEmpty(doc, paste.after);
  const steps = pasteSteps(doc, plan, { after: paste.after, fillFirst });
  const before = new Set(orderedSlideIds(doc.project));
  const key = gestureKey('paste');
  const ok = st.dispatchBatch(`Colar roteiro (${plan.lines.length} falas)`, steps, { coalesceKey: key });
  if (!ok) return false;
  // o ajuste da fala que não cabe (o "Reduzir o texto" por fala) e, numa cena NVL, as PÁGINAS NOVAS onde a página
  // encolheria o texto — na MESMA entrada
  const after = env.store.getState().doc;
  let measured: PaginateResult = { fits: {}, overflow: [], pages: [] };
  if (after) {
    const created = [...(fillFirst ? [paste.after] : []), ...createdSince(env, before)];
    const m = measurer ?? browserMeasurer(after, env.assets);
    try {
      measured = paginateLines(
        after,
        created.filter((id) => !!after.slides[id]?.line),
        m,
      );
    } finally {
      if (!measurer) m?.dispose();
    }
    const changed = Object.entries(measured.fits).filter(
      ([id, f]) => JSON.stringify(f ?? null) !== JSON.stringify(after.slides[id as SlideId]?.line?.fit ?? null),
    );
    if (changed.length || measured.pages.length) {
      env.store
        .getState()
        .dispatch(
          setLineFits,
          { fits: Object.fromEntries(changed) as Record<SlideId, LineFit | null>, pages: measured.pages },
          { coalesceKey: key },
        );
    }
  }
  const sys = parse.system.length;
  const pages = measured.pages.length;
  env.store
    .getState()
    .notify(
      'info',
      `Colado: ${plan.lines.length === 1 ? '1 fala' : `${plan.lines.length} falas`}${plan.create.length ? `, ${plan.create.length === 1 ? '1 personagem novo' : `${plan.create.length} personagens novos`}` : ''}${pages ? `, ${pages === 1 ? '1 página nova' : `${pages} páginas novas`} (a página cheia não encolhe o texto)` : ''}${sys ? ` (${sys === 1 ? '1 linha de sistema descartada' : `${sys} linhas de sistema descartadas`})` : ''}. Ctrl+Z desfaz tudo.`,
    );
  if (after && measured.overflow.length) {
    const doc = env.store.getState().doc ?? after;
    env.store.getState().notify('warning', overflowWarning(doc, measured.overflow, anyNvl(doc, measured.overflow)));
  }
  return true;
}

function PasteDialog({ paste }: { paste: PendingPaste }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const characters = useEditor((s) => s.doc?.project.characters ?? []);
  const [input, setInput] = useState<{ text: string; html?: string }>({
    text: paste.text,
    ...(paste.html ? { html: paste.html } : {}),
  });
  const [choices, setChoices] = useState<Map<string, NameChoice>>(new Map());
  const [dash, setDash] = useState<DashChoice>('previous');
  useEffect(() => env.store.getState().openModal(PASTE_MODAL), [env]);
  const parse = useMemo(() => parseScript({ ...input, names: characters.map((c) => c.name) }), [input, characters]);
  const unknown = useMemo(() => unknownNames(parse, characters), [parse, characters]);
  const dashes = parse.lines.filter((l) => l.format === 'dash').length;
  const close = (): void => openPaste(env.store, null);
  const apply = (): void => {
    const run = (): void => {
      close();
      if (applyPaste(env, paste, parse, choices, dash)) requestScriptEdit(env.store);
    };
    if (askMigrationFirst(env, 'colar as falas', run)) {
      close();
      return;
    }
    run();
  };
  const preview = parse.lines
    .slice(0, PREVIEW_LINES)
    .map(
      (l) =>
        `${l.name ?? (l.format === 'dash' ? '—' : 'Narração')}${l.expression ? ` (${l.expression})` : ''}: ${runsText(l.runs)}`,
    )
    .join('\n');
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && close()}>
      <DialogSurface className={styles.wide} data-testid="script-paste-dialog">
        <DialogBody>
          <DialogTitle>Colar roteiro</DialogTitle>
          <DialogContent className={styles.form}>
            {!paste.text ? (
              <Field label='Cole aqui o roteiro (Ctrl+V): Word, Docs, WhatsApp ou "Nome: fala"'>
                <Textarea
                  resize="vertical"
                  rows={6}
                  value={input.text}
                  data-testid="script-paste-input"
                  onChange={(_, d) => setInput({ text: d.value })}
                  onPaste={(e) => {
                    const html = e.clipboardData.getData('text/html');
                    const text = e.clipboardData.getData('text/plain');
                    if (!text) return;
                    e.preventDefault();
                    setInput({ text, ...(html ? { html } : {}) });
                  }}
                />
              </Field>
            ) : null}
            <span data-testid="script-paste-summary">
              {`${parse.lines.length === 1 ? '1 fala' : `${parse.lines.length} falas`} depois da fala atual`}
              {parse.system.length
                ? ` · ${parse.system.length === 1 ? '1 linha de sistema' : `${parse.system.length} linhas de sistema`} do WhatsApp descartada(s) (mídia oculta, mensagem apagada, entrou/saiu…)`
                : ''}
              {parse.from === 'html' ? ' · negrito/itálico/sublinhado/tachado do documento' : ''}
            </span>
            {preview ? <div className={styles.preview}>{preview}</div> : null}
            {unknown.length ? (
              <div className={styles.form}>
                <span>Estes nomes não são personagens do projeto. O que fazer com cada um?</span>
                <div className={styles.names}>
                  {unknown.map((u) => {
                    const c = choices.get(u.key) ?? { kind: 'create' };
                    return (
                      <Field key={u.key} label={`${u.name} (${u.count === 1 ? '1 fala' : `${u.count} falas`})`}>
                        <Dropdown
                          className={styles.coarse}
                          value={
                            c.kind === 'create'
                              ? 'Criar personagem'
                              : c.kind === 'narration'
                                ? 'Não é nome — narração'
                                : `É ${characters.find((x) => x.id === c.id)?.name ?? c.id}`
                          }
                          selectedOptions={[choiceValue(c)]}
                          data-testid={`script-name-${u.key}`}
                          onOptionSelect={(_, d) =>
                            setChoices((m) => new Map(m).set(u.key, parseChoice(d.optionValue ?? 'create')))
                          }
                        >
                          <Option value="create">Criar personagem</Option>
                          {characters.map((x) => (
                            <Option key={x.id} value={`character:${x.id}`}>{`É ${x.name}`}</Option>
                          ))}
                          <Option value="narration">Não é nome — narração</Option>
                        </Dropdown>
                        <span className={styles.sample}>{`"${u.sample.slice(0, 80)}"`}</span>
                      </Field>
                    );
                  })}
                </div>
              </div>
            ) : null}
            {dashes ? (
              <Field label={`${dashes === 1 ? '1 fala' : `${dashes} falas`} com travessão e sem nome:`}>
                <RadioGroup value={dash} onChange={(_, d) => setDash(d.value as DashChoice)}>
                  <Radio value="previous" label="são do último falante" />
                  <Radio value="narration" label="são narração" />
                </RadioGroup>
              </Field>
            ) : null}
            <span className={styles.hint}>Uma entrada de desfazer (Ctrl+Z desfaz o colar inteiro).</span>
          </DialogContent>
          <DialogActions>
            <Button
              appearance="primary"
              className={styles.coarse}
              disabled={!parse.lines.length}
              onClick={apply}
              data-testid="script-paste-apply"
            >
              {parse.lines.length
                ? `Colar ${parse.lines.length === 1 ? '1 fala' : `${parse.lines.length} falas`}`
                : 'Colar'}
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

function PasteOverlay() {
  const paste = useEditor((s) => scriptExt(s.view).paste ?? null);
  return paste ? <PasteDialog paste={paste} /> : null;
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: PASTE_MODAL, order: 42, component: PasteOverlay }];
