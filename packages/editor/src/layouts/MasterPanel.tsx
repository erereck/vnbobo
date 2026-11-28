/**
 * PROPRIEDADES do Slide Mestre (V05 — docs/PLANO_F5.md): o layout (nome, comportamento, quantas falas o
 * usam), os objetos dele com o PAPEL (a lista com os selos — o Painel de Seleção do Slide Mestre), o objeto
 * selecionado (papel, cor de quem fala, lado, posição e tamanho, preenchimento, contorno, texto modelo), a
 * máquina de escrever (velocidade, aparecer/esmaecer ou um efeito da biblioteca por letra, atraso), as
 * ENTRADAS (objeto, efeito, depois do começo/do texto, atraso) e as mensagens do chat (área, espaço).
 *
 * Cada escolha = um comando de `doc/commands/layouts.ts` (uma entrada de desfazer; só o `project.json`
 * muda). Campos digitados seguem a EDIÇÃO PENDENTE (`PendingInput` do Formatar: ~500 ms ocioso, Enter,
 * sair do campo, `flushPending`). Alvos ≥ 44 px com toque.
 */
import {
  Badge,
  Button,
  Dropdown,
  makeStyles,
  mergeClasses,
  Option,
  Switch,
  ToggleButton,
  tokens,
} from '@fluentui/react-components';
import { AddRegular } from '@fluentui/react-icons/svg/add';
import { DeleteRegular } from '@fluentui/react-icons/svg/delete';
import { WEB_FONTS } from '@vnbobo/fonts';
import type {
  Color,
  LayoutBehavior,
  LayoutDef,
  LayoutEntrance,
  LayoutSlot,
  LayoutSlotRole,
  LayoutTypewriter,
  ObjectId,
  Paragraph,
  RunStyle,
  SceneObject,
  TextBody,
} from '@vnbobo/format';
import { Fragment, type ReactNode } from 'react';
import { useEditorEnv } from '../app/env.tsx';
import type { DocCommand } from '../doc/command.ts';
import {
  insertLayoutObject,
  patchLayoutObject,
  removeLayoutObjects,
  renameLayout,
  roleName,
  setLayoutBehavior,
  setLayoutChat,
  setLayoutEntrances,
  setLayoutSlot,
  setLayoutTypewriter,
  slidesShowing,
  type LayoutPart,
} from '../doc/commands/layouts.ts';
import type { EditorDoc } from '../doc/model.ts';
import { ColorField, numText, parseNumber, PendingInput } from '../panes/format/ui.tsx';
import {
  defaultDurOf,
  directionsOf,
  effectFor,
  ENTRANCE_CHOICES,
  letterModeOf,
  readEffect,
  withLetterMode,
  type LetterMode,
} from './effects.ts';
import { BEHAVIOR_LABELS } from './layouts.ribbon.tsx';

const PT_PER_CM = 72 / 2.54;

const useStyles = makeStyles({
  panel: {
    width: '340px',
    flexShrink: 0,
    overflowY: 'auto',
    borderLeft: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground1,
    fontSize: tokens.fontSizeBase200,
  },
  section: { padding: '8px 10px', borderBottom: `1px solid ${tokens.colorNeutralStroke2}` },
  title: { fontWeight: tokens.fontWeightSemibold, margin: '0 0 6px', fontSize: tokens.fontSizeBase300 },
  row: { display: 'flex', alignItems: 'center', gap: '6px', minHeight: '28px', flexWrap: 'wrap' },
  label: { width: '108px', flexShrink: 0, color: tokens.colorNeutralForeground2 },
  hint: { color: tokens.colorNeutralForeground3 },
  list: { display: 'flex', flexDirection: 'column', gap: '2px', margin: '4px 0' },
  obj: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    justifyContent: 'flex-start',
    minHeight: '26px',
    fontWeight: tokens.fontWeightRegular,
    '@media (pointer: coarse)': { minHeight: '44px' },
  },
  objActive: { backgroundColor: tokens.colorBrandBackground2 },
  name: { flex: 1, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  dropdown: { minWidth: '150px', '@media (pointer: coarse)': { minHeight: '44px' } },
  small: { minWidth: '110px' },
  entrance: {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    padding: '6px',
    margin: '4px 0',
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground2,
  },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px', minWidth: '44px' } },
});

export interface MasterPanelProps {
  readonly doc: EditorDoc;
  readonly layout: LayoutDef;
  readonly selected: readonly ObjectId[];
  onSelect(ids: readonly ObjectId[]): void;
}

const ROLES: readonly (LayoutSlotRole | 'none')[] = ['none', 'dialogue', 'speaker', 'portrait', 'box', 'advance'];
const TINTS: readonly (NonNullable<LayoutSlot['tint']> | 'none')[] = ['none', 'fill', 'line', 'text'];
const TINT_LABEL = { none: 'Nenhuma', fill: 'No preenchimento', line: 'No contorno', text: 'No texto' } as const;
const SIDE_LABEL = { both: 'Os dois lados', left: 'Só à esquerda', right: 'Só à direita' } as const;
const BEHAVIORS: readonly LayoutBehavior[] = ['adv', 'nvl', 'chat', 'balloon', 'inline'];
const INSERTS: readonly [LayoutPart, string][] = [
  ['text', 'Texto da fala'],
  ['name', 'Nome'],
  ['box', 'Caixa'],
  ['portrait', 'Retrato'],
  ['advance', 'Avançar'],
  ['shape', 'Forma'],
];
const FONT_FAMILIES = Object.keys(WEB_FONTS).sort();

const cm = (pt: number): string => numText(pt / PT_PER_CM);
const parseCm = (t: string): number | null => {
  const v = parseNumber(t.replace(/cm/i, ''), -10000, 10000);
  return v === null ? null : Math.round(v * PT_PER_CM * 100) / 100;
};
const parseMs = (t: string): number | null => parseNumber(t.replace(/ms/i, ''), 0, 60000);
const parsePositiveMs = (t: string): number | null => {
  const v = parseMs(t);
  return v !== null && v > 0 ? v : null;
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <div className={styles.row}>
      <span className={styles.label}>{label}</span>
      {children}
    </div>
  );
}

const solidColor = (f: unknown): Color | null => {
  const x = f as { type?: string; color?: Color } | undefined;
  return x?.type === 'solid' ? (x.color ?? null) : null;
};

/** Estilo do 1º trecho de um corpo (o modelo da vaga). */
function firstStyle(body: TextBody | undefined): RunStyle | null {
  const p0 = body?.paragraphs[0];
  const r = p0?.runs[0];
  if (r) {
    const { text: _t, link: _l, field: _f, ...s } = r;
    return s;
  }
  return p0?.endStyle ?? null;
}

/** O corpo com o estilo trocado em TODOS os trechos (e estilos de fim). */
function restyle(body: TextBody, change: { [K in keyof RunStyle]?: RunStyle[K] | undefined }): TextBody {
  const fix = <T extends RunStyle>(s: T): T => {
    const out = { ...s, ...change } as T & Record<string, unknown>;
    for (const [k, v] of Object.entries(change)) if (v === undefined) delete out[k];
    return out;
  };
  return {
    ...body,
    paragraphs: body.paragraphs.map((p) => ({
      ...p,
      runs: p.runs.map((r) => fix(r)),
      ...(p.endStyle ? { endStyle: fix(p.endStyle) } : {}),
    })),
  };
}

function realign(body: TextBody, align: Paragraph['align']): TextBody {
  return {
    ...body,
    paragraphs: body.paragraphs.map((p) => {
      const { align: _a, ...rest } = p;
      return align && align !== 'l' ? { ...rest, align } : rest;
    }),
  };
}

export function MasterPanel({ doc, layout, selected, onSelect }: MasterPanelProps) {
  const env = useEditorEnv();
  const styles = useStyles();
  const dispatch = <A,>(cmd: DocCommand<A>, args: A, coalesceKey?: string): boolean =>
    env.store.getState().dispatch(cmd, args, coalesceKey ? { coalesceKey } : undefined);
  const objects = layout.objects ?? [];
  const slots = layout.slots ?? [];
  const slotOf = (id: ObjectId): LayoutSlot | undefined => slots.find((s) => s.object === id);
  const one = selected.length === 1 ? objects.find((o) => o.id === selected[0]) : undefined;
  const users = slidesShowing(doc, layout.id).length;
  const behavior = layout.behavior ?? 'adv';
  const patch = (id: ObjectId, p: Record<string, unknown>, label: string, key?: string): void => {
    dispatch(patchLayoutObject, { layout: layout.id, id, patch: p, label }, key ? `${key}:${id}` : undefined);
  };

  return (
    <aside className={styles.panel} aria-label="Propriedades do layout" data-master-panel={layout.id}>
      <section className={styles.section}>
        <h3 className={styles.title}>Layout</h3>
        <Row label="Nome">
          <PendingInput
            env={env}
            label="Nome do layout"
            fieldKey={`layout.name:${layout.id}`}
            shown={layout.name}
            parse={(t) => (t.trim() ? t.trim() : null)}
            onCommit={(name, key) => dispatch(renameLayout, { layout: layout.id, name }, key)}
            width={190}
          />
        </Row>
        <Row label="Comportamento">
          <Dropdown
            className={styles.dropdown}
            aria-label="Comportamento"
            value={BEHAVIOR_LABELS[behavior]}
            selectedOptions={[behavior]}
            onOptionSelect={(_, d) => {
              const b = d.optionValue as LayoutBehavior | undefined;
              if (b) dispatch(setLayoutBehavior, { layout: layout.id, behavior: b });
            }}
            data-field="layout.behavior"
          >
            {BEHAVIORS.map((b) => (
              <Option key={b} value={b} text={BEHAVIOR_LABELS[b]}>
                {BEHAVIOR_LABELS[b]}
              </Option>
            ))}
          </Dropdown>
        </Row>
        <span className={styles.hint} data-layout-users={users}>
          {users === 0
            ? 'Nenhum slide usa este layout ainda.'
            : `Usado por ${users === 1 ? '1 slide' : `${users} slides`}: mudar aqui muda todos (Ctrl+Z desfaz).`}
        </span>
      </section>

      <section className={styles.section}>
        <h3 className={styles.title}>Objetos do layout</h3>
        <div
          className={styles.list}
          role="listbox"
          aria-label="Objetos do layout"
          aria-multiselectable
          data-master-objects
        >
          {[...objects].reverse().map((o) => {
            const s = slotOf(o.id);
            const active = selected.includes(o.id);
            return (
              <Button
                key={o.id}
                appearance="subtle"
                size="small"
                role="option"
                aria-selected={active}
                className={mergeClasses(styles.obj, active && styles.objActive)}
                onClick={(e) =>
                  onSelect(
                    e.shiftKey || e.ctrlKey
                      ? active
                        ? selected.filter((x) => x !== o.id)
                        : [...selected, o.id]
                      : [o.id],
                  )
                }
                data-master-object={o.id}
              >
                <span className={styles.name}>{o.name || o.id}</span>
                {s ? (
                  <Badge appearance="tint" color="brand" data-role-badge={s.role}>
                    {roleName(s.role)}
                  </Badge>
                ) : null}
              </Button>
            );
          })}
        </div>
        <div className={styles.row}>
          {INSERTS.map(([part, label]) => (
            <Button
              key={part}
              size="small"
              className={styles.coarse}
              icon={<AddRegular />}
              data-insert-part={part}
              onClick={() => {
                const before = new Set(objects.map((o) => o.id));
                if (!dispatch(insertLayoutObject, { layout: layout.id, part })) return;
                const now = env.store.getState().doc?.project.layouts?.find((l) => l.id === layout.id)?.objects ?? [];
                const added = now.find((o) => !before.has(o.id));
                if (added) onSelect([added.id]);
              }}
            >
              {label}
            </Button>
          ))}
          <Button
            size="small"
            className={styles.coarse}
            icon={<DeleteRegular />}
            disabled={!selected.length}
            onClick={() => {
              if (dispatch(removeLayoutObjects, { layout: layout.id, ids: selected })) onSelect([]);
            }}
            data-master-delete
          >
            Excluir
          </Button>
        </div>
      </section>

      {one ? <Fragment key={one.id}>{renderObject(one, slotOf(one.id))}</Fragment> : null}

      {renderTypewriter()}
      {renderEntrances()}
      {behavior === 'chat' ? renderChat() : null}
    </aside>
  );

  function renderObject(o: SceneObject, slot: LayoutSlot | undefined) {
    const role = slot?.role ?? 'none';
    const fill = 'fill' in o ? solidColor(o.fill) : null;
    const line = 'line' in o && o.line ? o.line : null;
    const text = o.kind === 'shape' ? o.text : undefined;
    const style = firstStyle(text);
    const setSlot = (
      r: LayoutSlotRole | 'none',
      extra: { tint?: LayoutSlot['tint'] | undefined; side?: LayoutSlot['side'] | undefined } | null = null,
    ): void => {
      dispatch(setLayoutSlot, {
        layout: layout.id,
        object: o.id,
        role: r === 'none' ? null : r,
        ...(extra && 'tint' in extra ? { tint: extra.tint ?? null } : {}),
        ...(extra && 'side' in extra ? { side: extra.side ?? null } : {}),
      });
    };
    const geom = (k: 'x' | 'y' | 'w' | 'h', label: string) => (
      <Row label={label}>
        <PendingInput
          env={env}
          label={label}
          fieldKey={`layout.${k}:${o.id}`}
          shown={cm(o[k])}
          parse={parseCm}
          onCommit={(v, key) =>
            patch(o.id, { [k]: k === 'w' || k === 'h' ? Math.max(0, v) : v }, 'Tamanho e posição', key)
          }
          width={80}
        />
        <span className={styles.hint}>cm</span>
      </Row>
    );
    return (
      <section className={styles.section} data-master-selected={o.id}>
        <h3 className={styles.title}>{`Objeto: ${o.name || o.id}`}</h3>
        <Row label="Papel">
          <Dropdown
            className={styles.dropdown}
            aria-label="Papel"
            value={role === 'none' ? 'Nenhum (decoração)' : roleName(role)}
            selectedOptions={[role]}
            onOptionSelect={(_, d) => setSlot((d.optionValue as LayoutSlotRole | 'none') ?? 'none')}
            data-field="layout.role"
          >
            {ROLES.map((r) => (
              <Option key={r} value={r} text={r === 'none' ? 'Nenhum (decoração)' : roleName(r)}>
                {r === 'none' ? 'Nenhum (decoração)' : roleName(r)}
              </Option>
            ))}
          </Dropdown>
        </Row>
        {slot ? (
          <>
            <Row label="Cor de quem fala">
              <Dropdown
                className={styles.dropdown}
                aria-label="Cor de quem fala"
                value={TINT_LABEL[slot.tint ?? 'none']}
                selectedOptions={[slot.tint ?? 'none']}
                onOptionSelect={(_, d) => {
                  const t = d.optionValue as (typeof TINTS)[number];
                  setSlot(slot.role, { tint: t === 'none' ? undefined : t });
                }}
                data-field="layout.tint"
              >
                {TINTS.map((t) => (
                  <Option key={t} value={t} text={TINT_LABEL[t]}>
                    {TINT_LABEL[t]}
                  </Option>
                ))}
              </Dropdown>
            </Row>
            <Row label="Lado">
              <Dropdown
                className={styles.dropdown}
                aria-label="Lado"
                value={SIDE_LABEL[slot.side ?? 'both']}
                selectedOptions={[slot.side ?? 'both']}
                onOptionSelect={(_, d) => {
                  const s = d.optionValue as 'both' | 'left' | 'right';
                  setSlot(slot.role, { side: s === 'both' ? undefined : s });
                }}
                data-field="layout.side"
              >
                {(['both', 'left', 'right'] as const).map((s) => (
                  <Option key={s} value={s} text={SIDE_LABEL[s]}>
                    {SIDE_LABEL[s]}
                  </Option>
                ))}
              </Dropdown>
            </Row>
          </>
        ) : null}
        <Row label="Nome do objeto">
          <PendingInput
            env={env}
            label="Nome do objeto"
            fieldKey={`layout.objname:${o.id}`}
            shown={o.name}
            parse={(t) => t.trim()}
            onCommit={(name, key) => patch(o.id, { name }, 'Renomear objeto', key)}
            width={170}
          />
        </Row>
        {geom('x', 'Horizontal')}
        {geom('y', 'Vertical')}
        {geom('w', 'Largura')}
        {geom('h', 'Altura')}
        {'fill' in o ? (
          <Row label="Preenchimento">
            <ColorField
              label="Preenchimento"
              value={fill}
              onChange={(c) => patch(o.id, { fill: { type: 'solid', color: c } }, 'Preenchimento')}
            />
            <Button
              size="small"
              className={styles.coarse}
              onClick={() =>
                patch(o.id, { fill: o.kind === 'shape' ? { type: 'none' } : undefined }, 'Sem preenchimento')
              }
            >
              Sem
            </Button>
          </Row>
        ) : null}
        {o.kind === 'shape' || o.kind === 'image' ? (
          <Row label="Contorno">
            <ColorField
              label="Contorno"
              value={line ? solidColor(line.fill) : null}
              onChange={(c) =>
                patch(o.id, { line: { ...(line ?? { width: 2 }), fill: { type: 'solid', color: c } } }, 'Contorno')
              }
            />
            <PendingInput
              env={env}
              label="Espessura do contorno"
              fieldKey={`layout.lineWidth:${o.id}`}
              shown={line ? numText(line.width) : ''}
              parse={(t) => parseNumber(t.replace(/pt/i, ''), 0, 100)}
              onCommit={(w, key) =>
                patch(
                  o.id,
                  { line: { ...(line ?? { fill: { type: 'solid', color: '#000000' } }), width: w } },
                  'Contorno',
                  key,
                )
              }
              width={56}
            />
            <span className={styles.hint}>pt</span>
            <Button
              size="small"
              className={styles.coarse}
              onClick={() => patch(o.id, { line: undefined }, 'Sem contorno')}
            >
              Sem
            </Button>
          </Row>
        ) : null}
        {text && style ? (
          <>
            <Row label="Fonte">
              <Dropdown
                className={styles.dropdown}
                aria-label="Fonte do texto modelo"
                value={style.font}
                selectedOptions={[style.font]}
                onOptionSelect={(_, d) => {
                  const f = d.optionValue;
                  if (f) patch(o.id, { text: restyle(text, { font: f }) }, 'Fonte');
                }}
                data-field="layout.font"
              >
                {(FONT_FAMILIES.includes(style.font) ? FONT_FAMILIES : [style.font, ...FONT_FAMILIES]).map((f) => (
                  <Option key={f} value={f} text={f}>
                    <span style={{ fontFamily: f }}>{f}</span>
                  </Option>
                ))}
              </Dropdown>
            </Row>
            <Row label="Tamanho">
              <PendingInput
                env={env}
                label="Tamanho da fonte"
                fieldKey={`layout.size:${o.id}`}
                shown={numText(style.size)}
                parse={(t) => parseNumber(t.replace(/pt/i, ''), 1, 400)}
                onCommit={(size, key) => patch(o.id, { text: restyle(text, { size }) }, 'Tamanho da fonte', key)}
                width={56}
              />
              <span className={styles.hint}>pt</span>
              <ColorField
                label="Cor do texto"
                value={style.color}
                onChange={(c) => patch(o.id, { text: restyle(text, { color: c }) }, 'Cor da fonte')}
              />
              <ToggleButton
                size="small"
                className={styles.coarse}
                checked={!!style.bold}
                aria-label="Negrito"
                onClick={() => patch(o.id, { text: restyle(text, { bold: style.bold ? undefined : true }) }, 'Negrito')}
              >
                N
              </ToggleButton>
              <ToggleButton
                size="small"
                className={styles.coarse}
                checked={!!style.italic}
                aria-label="Itálico"
                onClick={() =>
                  patch(o.id, { text: restyle(text, { italic: style.italic ? undefined : true }) }, 'Itálico')
                }
              >
                I
              </ToggleButton>
            </Row>
            <Row label="Alinhamento">
              {(['l', 'ctr', 'r'] as const).map((a) => (
                <ToggleButton
                  key={a}
                  size="small"
                  className={styles.coarse}
                  checked={(text.paragraphs[0]?.align ?? 'l') === a}
                  onClick={() => patch(o.id, { text: realign(text, a) }, 'Alinhamento')}
                >
                  {a === 'l' ? 'Esquerda' : a === 'ctr' ? 'Centro' : 'Direita'}
                </ToggleButton>
              ))}
            </Row>
            {role === 'dialogue' || role === 'speaker' ? (
              <span className={styles.hint}>
                O texto daqui é só o MODELO de estilo: cada fala mostra o texto dela com esta fonte, tamanho e cor.
              </span>
            ) : null}
          </>
        ) : null}
      </section>
    );
  }

  function renderTypewriter() {
    const tw = layout.typewriter;
    const set = (next: LayoutTypewriter | null, key?: string): void => {
      dispatch(setLayoutTypewriter, { layout: layout.id, typewriter: next }, key);
    };
    const mode: LetterMode | null = tw ? letterModeOf(tw) : null;
    const modeKey = mode === null ? '' : typeof mode === 'string' ? mode : mode.item;
    const modeLabel = (k: string): string =>
      k === 'appear'
        ? 'Aparecer'
        : k === 'fade'
          ? 'Esmaecer'
          : (ENTRANCE_CHOICES.find((c) => c.item === k)?.label ?? k);
    const dirs = mode && typeof mode !== 'string' ? directionsOf(mode.item) : [];
    return (
      <section className={styles.section} data-master-typewriter={tw ? 'on' : 'off'}>
        <h3 className={styles.title}>Máquina de escrever</h3>
        <Switch
          checked={!!tw}
          label={tw ? 'O texto aparece letra a letra' : 'O texto aparece inteiro'}
          onChange={(_, d) => set(d.checked ? { letterMs: 30 } : null)}
          data-field="layout.typewriter"
        />
        {tw && mode !== null ? (
          <>
            <Row label="Entre letras">
              <PendingInput
                env={env}
                label="Intervalo entre letras"
                fieldKey={`layout.letterMs:${layout.id}`}
                shown={numText(tw.letterMs)}
                parse={parsePositiveMs}
                onCommit={(v, key) => set({ ...tw, letterMs: v }, key)}
                width={64}
              />
              <span className={styles.hint}>ms (velocidade 1 do jogador)</span>
            </Row>
            <Row label="Efeito por letra">
              <Dropdown
                className={styles.dropdown}
                aria-label="Efeito por letra"
                value={modeLabel(modeKey)}
                selectedOptions={[modeKey]}
                onOptionSelect={(_, d) => {
                  const k = d.optionValue;
                  if (!k) return;
                  const next: LetterMode =
                    k === 'appear' || k === 'fade' ? k : { item: k, dur: defaultDurOf(k) === 0 ? 0 : 250 };
                  set(withLetterMode(tw, next));
                }}
                data-field="layout.letterEffect"
              >
                {[
                  'appear',
                  'fade',
                  ...ENTRANCE_CHOICES.map((c) => c.item).filter((i) => i !== 'entr.appear' && i !== 'entr.fade'),
                ].map((k) => (
                  <Option key={k} value={k} text={modeLabel(k)}>
                    {modeLabel(k)}
                  </Option>
                ))}
              </Dropdown>
            </Row>
            {mode === 'fade' ? (
              <Row label="Esmaecer">
                <PendingInput
                  env={env}
                  label="Duração do esmaecer"
                  fieldKey={`layout.fadeMs:${layout.id}`}
                  shown={numText(tw.fadeMs ?? 250)}
                  parse={parsePositiveMs}
                  onCommit={(v, key) => set({ ...tw, fadeMs: v }, key)}
                  width={64}
                />
                <span className={styles.hint}>ms por letra</span>
              </Row>
            ) : null}
            {typeof mode !== 'string' ? (
              <Row label="Duração">
                <PendingInput
                  env={env}
                  label="Duração do efeito por letra"
                  fieldKey={`layout.letterDur:${layout.id}`}
                  shown={numText(mode.dur)}
                  parse={parsePositiveMs}
                  onCommit={(v, key) => set(withLetterMode(tw, { ...mode, dur: v }), key)}
                  width={64}
                />
                <span className={styles.hint}>ms por letra (as letras se sobrepõem)</span>
              </Row>
            ) : null}
            {dirs.length && typeof mode !== 'string' ? (
              <Row label="Direção">
                <Dropdown
                  className={styles.dropdown}
                  aria-label="Direção do efeito por letra"
                  value={dirs.find((x) => x.subtype === mode.subtype)?.label ?? ''}
                  selectedOptions={[String(mode.subtype ?? '')]}
                  onOptionSelect={(_, d) => set(withLetterMode(tw, { ...mode, subtype: Number(d.optionValue) }))}
                >
                  {dirs.map((x) => (
                    <Option key={x.subtype} value={String(x.subtype)} text={x.label}>
                      {x.label}
                    </Option>
                  ))}
                </Dropdown>
              </Row>
            ) : null}
            <Row label="Atraso">
              <PendingInput
                env={env}
                label="Atraso da máquina de escrever"
                fieldKey={`layout.twDelay:${layout.id}`}
                shown={numText(tw.delayMs ?? 0)}
                parse={parseMs}
                onCommit={(v, key) => {
                  const { delayMs: _d, ...rest } = tw;
                  set(v ? { ...rest, delayMs: v } : rest, key);
                }}
                width={64}
              />
              <span className={styles.hint}>ms desde o começo</span>
            </Row>
          </>
        ) : null}
      </section>
    );
  }

  function renderEntrances() {
    const list = layout.entrances ?? [];
    const set = (next: readonly LayoutEntrance[], key?: string): void => {
      dispatch(setLayoutEntrances, { layout: layout.id, entrances: next }, key);
    };
    const nameOf = (id: ObjectId): string => objects.find((o) => o.id === id)?.name || id;
    const free = objects.filter((o) => !list.some((e) => e.object === o.id));
    const addFor = (selected.find((id) => free.some((o) => o.id === id)) ?? free[0]?.id) as ObjectId | undefined;
    return (
      <section className={styles.section} data-master-entrances={list.length}>
        <h3 className={styles.title}>Entradas a cada fala</h3>
        {list.length ? null : <span className={styles.hint}>Nenhuma: os objetos aparecem junto com a fala.</span>}
        {list.map((e, i) => {
          const r = readEffect(e.effect);
          const item = r?.item ?? 'entr.fade';
          const replace = (patchE: Partial<LayoutEntrance>, key?: string): void =>
            set(
              list.map((x, j) => (j === i ? ({ ...x, ...patchE } as LayoutEntrance) : x)),
              key,
            );
          const dirs = directionsOf(item);
          return (
            <div key={`${e.object}${i}`} className={styles.entrance} data-entrance={e.object}>
              <Row label="Objeto">
                <Dropdown
                  className={styles.dropdown}
                  aria-label="Objeto da entrada"
                  value={nameOf(e.object)}
                  selectedOptions={[e.object]}
                  onOptionSelect={(_, d) => d.optionValue && replace({ object: d.optionValue })}
                >
                  {objects
                    .filter((o) => o.id === e.object || !list.some((x) => x.object === o.id))
                    .map((o) => (
                      <Option key={o.id} value={o.id} text={o.name || o.id}>
                        {o.name || o.id}
                      </Option>
                    ))}
                </Dropdown>
              </Row>
              <Row label="Efeito">
                <Dropdown
                  className={styles.dropdown}
                  aria-label="Efeito da entrada"
                  value={r ? (ENTRANCE_CHOICES.find((c) => c.item === item)?.label ?? item) : 'Personalizada'}
                  selectedOptions={[item]}
                  onOptionSelect={(_, d) => {
                    const k = d.optionValue;
                    if (k) replace({ effect: effectFor(k, r?.dur || defaultDurOf(k)) });
                  }}
                >
                  {ENTRANCE_CHOICES.map((c) => (
                    <Option key={c.item} value={c.item} text={c.label}>
                      {c.label}
                    </Option>
                  ))}
                </Dropdown>
              </Row>
              {r && defaultDurOf(item) > 0 ? (
                <Row label="Duração">
                  <PendingInput
                    env={env}
                    label="Duração da entrada"
                    fieldKey={`layout.entDur:${layout.id}:${i}`}
                    shown={numText(r.dur)}
                    parse={parsePositiveMs}
                    onCommit={(v, key) => replace({ effect: effectFor(item, v, r.subtype) }, key)}
                    width={64}
                  />
                  <span className={styles.hint}>ms</span>
                </Row>
              ) : null}
              {dirs.length && r ? (
                <Row label="Direção">
                  <Dropdown
                    className={styles.dropdown}
                    aria-label="Direção da entrada"
                    value={dirs.find((x) => x.subtype === r.subtype)?.label ?? ''}
                    selectedOptions={[String(r.subtype ?? '')]}
                    onOptionSelect={(_, d) => replace({ effect: effectFor(item, r.dur, Number(d.optionValue)) })}
                  >
                    {dirs.map((x) => (
                      <Option key={x.subtype} value={String(x.subtype)} text={x.label}>
                        {x.label}
                      </Option>
                    ))}
                  </Dropdown>
                </Row>
              ) : null}
              <Row label="Começa">
                <Dropdown
                  className={styles.dropdown}
                  aria-label="Quando a entrada começa"
                  value={(e.after ?? 'start') === 'text' ? 'depois do texto' : 'com a fala'}
                  selectedOptions={[e.after ?? 'start']}
                  onOptionSelect={(_, d) => {
                    const { after: _a, ...rest } = e;
                    set(
                      list.map((x, j) =>
                        j === i ? (d.optionValue === 'text' ? { ...rest, after: 'text' } : rest) : x,
                      ),
                    );
                  }}
                >
                  <Option value="start" text="com a fala">
                    com a fala
                  </Option>
                  <Option value="text" text="depois do texto">
                    depois do texto
                  </Option>
                </Dropdown>
                <PendingInput
                  env={env}
                  label="Atraso da entrada"
                  fieldKey={`layout.entDelay:${layout.id}:${i}`}
                  shown={numText(e.delayMs ?? 0)}
                  parse={parseMs}
                  onCommit={(v, key) => {
                    const { delayMs: _d, ...rest } = e;
                    set(
                      list.map((x, j) => (j === i ? (v ? { ...rest, delayMs: v } : rest) : x)),
                      key,
                    );
                  }}
                  width={56}
                />
                <span className={styles.hint}>ms</span>
              </Row>
              <Button
                size="small"
                className={styles.coarse}
                icon={<DeleteRegular />}
                onClick={() => set(list.filter((_, j) => j !== i))}
              >
                Tirar entrada
              </Button>
            </div>
          );
        })}
        <Button
          size="small"
          className={styles.coarse}
          icon={<AddRegular />}
          disabled={!addFor}
          onClick={() => addFor && set([...list, { object: addFor, effect: effectFor('entr.fade', 500) }])}
          data-master-add-entrance
        >
          {addFor ? `Adicionar entrada (${nameOf(addFor)})` : 'Adicionar entrada'}
        </Button>
      </section>
    );
  }

  function renderChat() {
    const area = layout.area ?? { x: 0, y: 0, w: doc.project.stage.w, h: doc.project.stage.h };
    const field = (k: 'x' | 'y' | 'w' | 'h', label: string) => (
      <PendingInput
        env={env}
        label={label}
        fieldKey={`layout.area.${k}:${layout.id}`}
        shown={cm(area[k])}
        parse={parseCm}
        onCommit={(v, key) => dispatch(setLayoutChat, { layout: layout.id, area: { ...area, [k]: v } }, key)}
        width={60}
      />
    );
    return (
      <section className={styles.section} data-master-chat>
        <h3 className={styles.title}>Mensagens (chat)</h3>
        <Row label="Área (cm)">
          {field('x', 'Área: horizontal')}
          {field('y', 'Área: vertical')}
        </Row>
        <Row label="Tamanho (cm)">
          {field('w', 'Área: largura')}
          {field('h', 'Área: altura')}
        </Row>
        <Row label="Entre mensagens">
          <PendingInput
            env={env}
            label="Espaço entre mensagens"
            fieldKey={`layout.gap:${layout.id}`}
            shown={numText(layout.gap ?? 8)}
            parse={(t) => parseNumber(t.replace(/pt/i, ''), 0, 400)}
            onCommit={(v, key) => dispatch(setLayoutChat, { layout: layout.id, gap: v }, key)}
            width={56}
          />
          <span className={styles.hint}>pt</span>
        </Row>
        <Button
          size="small"
          className={styles.coarse}
          onClick={() => dispatch(setLayoutChat, { layout: layout.id, area: null })}
        >
          Usar o slide inteiro
        </Button>
      </section>
    );
  }
}
