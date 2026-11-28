/**
 * Formatar › **Lógica** (dono: L06 — PLANO_F6 L06; F6_DESENHO §D5.3), a seção da guia "Tamanho e Propriedades" do
 * painel Formatar (ponto de extensão `FORMAT_SECTIONS`):
 *
 * - **Visível quando…** e **Habilitado quando…** (com o aviso fixo "desabilitado = tocar não faz nada — para avisar o
 *   jogador, use Se/Senão com uma mensagem"), pelo construtor de condição (`ConditionField`: sem condição = "Sempre"
 *   + **Definir…**; só o valor digitado) e **Testar agora**;
 * - **Trocar imagem conforme…** (só imagens): o item N de uma lista com tabela de itens (o Inventário), ou uma
 *   expressão que dá a imagem.
 *
 * Vários objetos selecionados (inclusive "Selecionar Semelhantes em Todos os Slides" do E06) = UMA entrada
 * (`setObjectConditions` com todos os alvos). Caminho de referência: PLANO_F6 Anexo A.3 (≤ 10 cliques, só o "3").
 */
import { makeStyles, tokens } from '@fluentui/react-components';
import { tableRows, type ObjectId, type SlideId, type TableDef } from '@vnbobo/format';
import { useEffect } from 'react';
import { exprProblem } from '../actions/condition.ts';
import { NumberField, PendingText, SelectField, useFieldStyles } from '../actions/fields.tsx';
import { similarTargets } from '../clipboard/state.ts';
import { setObjectConditions, type ObjectTargets } from '../doc/commands/logic.ts';
import type { EditorDoc } from '../doc/model.ts';
import { loadTables } from '../io/doc-files.ts';
import type { FormatSectionContext, FormatSectionDef, FormatSectionProps } from '../panes/format/ext.ts';
import { ConditionField } from './ConditionField.tsx';

const useStyles = makeStyles({
  col: { display: 'flex', flexDirection: 'column', gap: '8px' },
  warn: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  mixed: { fontSize: tokens.fontSizeBase200, color: tokens.colorPaletteDarkOrangeForeground1 },
});

/** Os alvos: os SEMELHANTES em todos os slides (conjunto ativo com a seleção dentro dele) ou a seleção. */
export function logicTargets(ctx: FormatSectionContext): ObjectTargets[] {
  const ids = ctx.objects.map((o) => o.id);
  const all = similarTargets(ctx.env);
  if (all && all.length > 1 && ids.length) {
    const here = all.find((t) => t.slide === ctx.slideId);
    if (here && ids.every((id) => here.ids.includes(id))) return all;
  }
  return [{ slide: ctx.slideId, ids }];
}

type Key = 'visibleWhen' | 'enabledWhen' | 'imageExpr';

/** O valor comum aos objetos (`mixed` = diferentes). */
function common(ctx: FormatSectionContext, key: Key): { value: string | undefined; mixed: boolean } {
  const vals = ctx.objects.map((o) => (o as unknown as Record<string, string | undefined>)[key]);
  const first = vals[0];
  return { value: first, mixed: vals.some((v) => v !== first) };
}

function dispatch(ctx: FormatSectionContext, patch: Partial<Record<Key, string | null>>, coalesceKey?: string): void {
  const targets = logicTargets(ctx);
  ctx.env.store
    .getState()
    .dispatch(
      setObjectConditions,
      { targets, ...patch },
      coalesceKey ? { coalesceKey: `${coalesceKey}:${targets.map((t) => t.ids.join(',')).join('|')}` } : undefined,
    );
}

/** "Trocar imagem conforme…": o item N de uma lista com tabela de itens (a coluna de imagem). */
interface ItemImage {
  list: string;
  table: string;
  column: string;
  /** Posição 1..N (a expressão usa N−1). */
  position: number;
}

/** As listas com tabela de itens e uma coluna de imagem (as opções do "item N da lista"). */
function imageLists(doc: EditorDoc): { list: string; table: string; column: string }[] {
  const out: { list: string; table: string; column: string }[] = [];
  for (const v of doc.project.variables) {
    if (v.type !== 'list' || !v.itemTable) continue;
    const def = doc.project.tables.find((t) => t.id === v.itemTable);
    const column = def ? imageColumn(doc, def) : null;
    if (column) out.push({ list: v.name, table: v.itemTable, column });
  }
  return out;
}

function imageColumn(doc: EditorDoc, def: TableDef): string | null {
  const typed = def.columns?.find((c) => c.type === 'asset')?.name;
  if (typed) return typed;
  const data = doc.data[def.id];
  if (data === undefined) return null;
  const rows = tableRows(def, data);
  const field = ['imagem', 'image', 'img', 'icone', 'icon'].find((f) =>
    rows.some((r) => typeof r.row[f] === 'string' && /^[0-9a-f]{16}$/.test(r.row[f] as string)),
  );
  return field ?? null;
}

/** A expressão do "item N da lista" (`table("itens", at(Itens, 0), "imagem")`). */
export function itemImageExpr(x: ItemImage): string {
  return `table(${JSON.stringify(x.table)}, at(${x.list}, ${x.position - 1}), ${JSON.stringify(x.column)})`;
}

/** O "item N da lista" de uma expressão gravada, ou `null`. */
export function parseItemImage(expr: string): ItemImage | null {
  const m = /^table\("([^"\\]+)",\s*at\(([A-Za-z_][A-Za-z0-9_]*),\s*(\d+)\),\s*"([^"\\]+)"\)$/.exec(expr.trim());
  return m ? { table: m[1] as string, list: m[2] as string, position: Number(m[3]) + 1, column: m[4] as string } : null;
}

function ImageExprField({ ctx }: { ctx: FormatSectionContext }) {
  const fs = useFieldStyles();
  const styles = useStyles();
  const { value, mixed } = common(ctx, 'imageExpr');
  const lists = imageLists(ctx.doc);
  const parsed = value !== undefined ? parseItemImage(value) : null;
  const mode = value === undefined ? 'none' : parsed ? 'item' : 'expr';
  // as tabelas de itens (sob demanda) — para achar a coluna de imagem de quem não tem `columns`
  useEffect(() => {
    const ids = ctx.doc.project.variables.flatMap((v) =>
      v.itemTable && ctx.doc.data[v.itemTable] === undefined ? [v.itemTable] : [],
    );
    if (ids.length) void loadTables(ctx.env.store, ids);
  }, [ctx.doc, ctx.env]);
  const set = (expr: string | null, k?: string): void => dispatch(ctx, { imageExpr: expr }, k);
  return (
    <div className={fs.col} data-field="logic.imageExpr">
      <div className={fs.row}>
        <span className={fs.label}>Trocar imagem conforme…</span>
        <SelectField
          label="Trocar imagem conforme"
          fieldKey="logic.imageExpr.mode"
          value={mode}
          options={[
            { value: 'none', label: 'Sempre esta imagem' },
            {
              value: 'item',
              label: lists.length ? 'O item N da mochila (lista)' : 'O item N da mochila (crie o Inventário antes)',
              disabled: !lists.length,
            },
            { value: 'expr', label: 'Expressão…' },
          ]}
          onChange={(m) => {
            if (m === 'none') set(null);
            else if (m === 'item' && lists[0]) set(itemImageExpr({ ...lists[0], position: 1 }));
            else if (m === 'expr') set(value ?? '""');
          }}
        />
      </div>
      {mixed ? (
        <span className={styles.mixed}>Os objetos selecionados estão diferentes: escolher vale para todos.</span>
      ) : null}
      {mode === 'item' && parsed ? (
        <div className={fs.row}>
          {lists.length > 1 ? (
            <SelectField
              label="Trocar imagem: lista"
              fieldKey="logic.imageExpr.list"
              value={parsed.list}
              options={lists.map((l) => ({ value: l.list, label: l.list }))}
              onChange={(list) => {
                const l = lists.find((x) => x.list === list);
                if (l) set(itemImageExpr({ ...l, position: parsed.position }));
              }}
            />
          ) : null}
          <span className={fs.hint}>posição</span>
          <NumberField
            label="Trocar imagem: posição na lista"
            fieldKey="logic.imageExpr.position"
            kind="int"
            value={parsed.position}
            onChange={(n) => set(itemImageExpr({ ...parsed, position: Math.max(1, Math.round(n)) }))}
          />
        </div>
      ) : null}
      {mode === 'expr' ? (
        <PendingText
          label="Trocar imagem: expressão"
          fieldKey="logic.imageExpr.expr"
          value={value ?? ''}
          validate={(t) => exprProblem(t, ctx.doc.project.variables)}
          onCommit={(t, k) => set(t, k)}
        />
      ) : null}
      <span className={fs.hint}>Sem imagem válida no jogo, fica a imagem do slide.</span>
    </div>
  );
}

function LogicSection({ ctx }: FormatSectionProps) {
  const styles = useStyles();
  const visible = common(ctx, 'visibleWhen');
  const enabled = common(ctx, 'enabledWhen');
  const images = ctx.objects.length > 0 && ctx.objects.every((o) => o.kind === 'image');
  const many = logicTargets(ctx).reduce((n, t) => n + t.ids.length, 0);
  const slide: SlideId = ctx.slideId;
  return (
    <div className={styles.col} data-format-logic>
      {many > 1 ? (
        <span className={styles.warn}>Vale para os {many} objetos selecionados (um Ctrl+Z desfaz).</span>
      ) : null}
      <ConditionField
        doc={ctx.doc}
        slide={slide}
        label="Visível quando"
        fieldKey="logic.visibleWhen"
        value={visible.mixed ? undefined : visible.value}
        optional
        emptyLabel={visible.mixed ? 'Vários valores' : 'Sempre'}
        defineButton
        testable
        onChange={(t, k) => dispatch(ctx, { visibleWhen: t ?? null }, k)}
      />
      <ConditionField
        doc={ctx.doc}
        slide={slide}
        label="Habilitado quando"
        fieldKey="logic.enabledWhen"
        value={enabled.mixed ? undefined : enabled.value}
        optional
        emptyLabel={enabled.mixed ? 'Vários valores' : 'Sempre'}
        defineButton
        testable
        onChange={(t, k) => dispatch(ctx, { enabledWhen: t ?? null }, k)}
      />
      <span className={styles.warn}>
        Desabilitado = tocar não faz nada. Para avisar o jogador (a porta trancada), use Se/Senão com uma mensagem nas
        Configurações de Ação.
      </span>
      {images ? <ImageExprField ctx={ctx} /> : null}
    </div>
  );
}

/** Os objetos selecionados têm condição? (o ƒ do palco e o selo do Painel de Seleção usam o mesmo campo). */
export const hasConditionKeys = (o: Record<string, unknown>): boolean =>
  o['visibleWhen'] !== undefined || o['enabledWhen'] !== undefined || o['imageExpr'] !== undefined;

export const FORMAT_SECTIONS: readonly FormatSectionDef[] = [
  {
    id: 'logic.conditions',
    order: 50,
    title: 'Lógica',
    tabs: ['size'],
    placement: 'start',
    when: (ctx) => !ctx.background && ctx.objects.length > 0,
    component: LogicSection,
  },
];

/** Para os testes: os IDs dos alvos (todos os slides). */
export function targetIds(targets: readonly ObjectTargets[]): ObjectId[] {
  return targets.flatMap((t) => [...t.ids]);
}
