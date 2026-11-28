/**
 * Painel LOCALIZAR / SUBSTITUIR (docs/EDITOR.md §3.3; painel de tarefas `find`): caixa de busca,
 * as opções com os nomes do PowerPoint em português ("Diferenciar maiúsculas de minúsculas",
 * "Localizar apenas palavras inteiras") e "Ignorar acentos" (só do VNbobo, desligada: sem ela a
 * busca respeita o acento, como o PowerPoint — "esta" não acha "está"), Localizar Próxima/Anterior
 * (Enter/Shift+Enter na caixa; F3/Shift+F3 em qualquer lugar), lista de ocorrências do projeto
 * INTEIRO (a busca do navegador não vê as miniaturas virtualizadas) — texto, nome de objeto,
 * anotações, nome de slide — e, no topo, a busca por NÚMERO ("ep2 705" = número atual; "ep2 #705"
 * = posição no .pptm). Substituir troca a ocorrência atual e vai para a próxima; Substituir Tudo
 * troca em todos os slides com UM comando (um Ctrl+Z).
 */
import { Button, Checkbox, Input, Link, makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { TaskPaneDef } from '../panes/TaskPane.tsx';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { placeOf } from '../doc/model.ts';
import { readObject } from '../doc/slide-view.ts';
import { findNext, goToHit, optionsOf, replaceAll, replaceCurrent } from './find.ts';
import { originNote, slideLabel } from './names.ts';
import {
  chapterOfSlide,
  numberHits,
  parseNumberQuery,
  REPLACEABLE_KINDS,
  searchDoc,
  type TextHit,
  type TextPartKind,
} from './text-index.ts';
import { findState, setFindState } from './view.ts';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    padding: '10px 12px',
    height: '100%',
    boxSizing: 'border-box',
  },
  row: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' },
  label: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground2 },
  status: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3, minHeight: '16px' },
  list: {
    flexGrow: 1,
    minHeight: '80px',
    overflowY: 'auto',
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
  },
  item: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1px',
    padding: '5px 8px',
    cursor: 'pointer',
    borderBottom: `1px solid ${tokens.colorNeutralStroke3}`,
    ':hover': { backgroundColor: tokens.colorNeutralBackground1Hover },
  },
  current: {
    backgroundColor: tokens.colorBrandBackground2,
    ':hover': { backgroundColor: tokens.colorBrandBackground2Hover },
  },
  where: {
    fontSize: tokens.fontSizeBase200,
    fontWeight: tokens.fontWeightSemibold,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  snippet: {
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground2,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  mark: { backgroundColor: '#FFE97F', color: tokens.colorNeutralForeground1, borderRadius: '2px' },
  more: { padding: '6px 8px', fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
});

/** Ocorrências mostradas na lista (a contagem é sempre a total). */
const LIST_LIMIT = 300;

const KIND_LABEL: Readonly<Record<TextPartKind, string>> = {
  text: 'texto',
  label: 'rótulo de variável',
  objectName: 'nome do objeto',
  notes: 'anotações',
  slideName: 'nome do slide',
};

export function FindPane() {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const active = useEditor((s) => s.selection.slide);
  const state = useEditor((s) => findState(s.view));
  const input = useRef<HTMLInputElement>(null);
  const [debounced, setDebounced] = useState(state.query);

  // Ctrl+F/Ctrl+H (de novo) põe o foco na caixa e seleciona o texto
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.focus();
    el.select();
  }, [state.focusTick]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(state.query), 120);
    return () => clearTimeout(t);
  }, [state.query]);

  const { matchCase, wholeWord, ignoreAccents } = state;
  const opts = useMemo(() => optionsOf({ matchCase, wholeWord, ignoreAccents }), [matchCase, wholeWord, ignoreAccents]);
  const result = useMemo(
    () => (doc && debounced ? searchDoc(doc, debounced, opts, LIST_LIMIT) : null),
    [doc, debounced, opts],
  );
  const numbers = useMemo(() => {
    if (!doc || !debounced) return [];
    const q = parseNumberQuery(doc.project, debounced);
    return q ? numberHits(doc, q, chapterOfSlide(doc, active)) : [];
  }, [doc, debounced, active]);
  const replaceable = useMemo(
    () =>
      doc && debounced && state.showReplace
        ? searchDoc(doc, debounced, { ...opts, kinds: REPLACEABLE_KINDS }, 0)
        : null,
    [doc, debounced, opts, state.showReplace],
  );

  if (!doc) return null;
  const set = (patch: Parameters<typeof setFindState>[1]): void => setFindState(env.store, patch);
  const multi = doc.project.chapters.length > 1;

  const onQueryKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    // W19 (autor-07): busca por número ("A Travessia 50") sem ocorrência de TEXTO: o Enter vai ao slide (antes dizia
    // "Não foi encontrado" com o slide listado logo abaixo)
    const go = numbers[0];
    if (!e.shiftKey && go && !result?.total) {
      env.store.getState().select({ slide: go.slide, slides: [go.slide], objects: [] });
      return;
    }
    findNext(env, e.shiftKey ? -1 : 1);
  };
  const onReplaceKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    replaceCurrent(env);
  };

  const chapterTitle = (id: string): string => doc.project.chapters.find((c) => c.id === id)?.title || id;
  const whereOf = (h: TextHit): string => {
    const p = placeOf(doc.project, h.slide);
    // W19 (autor-07): o TÍTULO do capítulo (o que a faixa de miniaturas e a barra de status mostram), não o ID
    const chapter = multi && p ? `${chapterTitle(p.chapter)} · ` : '';
    const objectName = h.object ? readObject(doc, h.slide, h.object)?.name : undefined;
    const what = h.kind === 'text' && objectName ? objectName : KIND_LABEL[h.kind];
    return `${chapter}Slide ${p?.number ?? '?'} · ${what}`;
  };
  const isCurrent = (h: TextHit): boolean =>
    !!state.current &&
    state.current.slide === h.slide &&
    state.current.part === h.part &&
    state.current.start === h.start;

  return (
    <div className={styles.root} data-testid="find-pane">
      <label className={styles.label} htmlFor="nv-find-query">
        Localizar:
      </label>
      <Input
        id="nv-find-query"
        input={{ ref: input }}
        value={state.query}
        placeholder="Texto, nome, anotação ou número (ep2 #705)"
        onChange={(_, d) => set({ query: d.value, current: null })}
        onKeyDown={onQueryKey}
      />
      <div className={styles.row}>
        <Checkbox
          label="Diferenciar maiúsculas de minúsculas"
          checked={state.matchCase}
          onChange={(_, d) => set({ matchCase: d.checked === true, current: null })}
        />
        <Checkbox
          label="Localizar apenas palavras inteiras"
          checked={state.wholeWord}
          onChange={(_, d) => set({ wholeWord: d.checked === true, current: null })}
        />
        <Checkbox
          label="Ignorar acentos"
          title={
            state.matchCase
              ? 'Com "Diferenciar maiúsculas de minúsculas" a comparação é exata.'
              : '"acao" acha "Ação". Vale também para o Substituir: confira a lista antes de Substituir Tudo.'
          }
          disabled={state.matchCase}
          checked={state.ignoreAccents && !state.matchCase}
          onChange={(_, d) => set({ ignoreAccents: d.checked === true, current: null })}
        />
      </div>
      <div className={styles.row}>
        <Button appearance="primary" disabled={!state.query} onClick={() => findNext(env, 1)}>
          Localizar Próxima
        </Button>
        <Button disabled={!state.query} onClick={() => findNext(env, -1)}>
          Anterior
        </Button>
        <Link as="button" onClick={() => set({ showReplace: !state.showReplace })}>
          {state.showReplace ? 'Ocultar Substituir' : 'Substituir…'}
        </Link>
      </div>
      {state.showReplace ? (
        <>
          <label className={styles.label} htmlFor="nv-find-replace">
            Substituir por:
          </label>
          <Input
            id="nv-find-replace"
            value={state.replacement}
            onChange={(_, d) => set({ replacement: d.value })}
            onKeyDown={onReplaceKey}
          />
          <div className={styles.row}>
            <Button disabled={!state.query} onClick={() => replaceCurrent(env)}>
              Substituir
            </Button>
            <Button disabled={!replaceable?.total} onClick={() => replaceAll(env)}>
              Substituir Tudo{replaceable?.total ? ` (${replaceable.total})` : ''}
            </Button>
          </div>
        </>
      ) : null}
      <div
        className={styles.status}
        aria-live="polite"
        data-testid="find-status"
        data-ms={result ? result.ms.toFixed(1) : undefined}
      >
        {result
          ? result.total
            ? `${result.total} ${result.total === 1 ? 'ocorrência' : 'ocorrências'} em ${result.slides} ${result.slides === 1 ? 'slide' : 'slides'}`
            : numbers.length
              ? ''
              : 'Nenhuma ocorrência.'
          : ''}
        {result?.unloaded ? ` (${result.unloaded} slides ainda carregando)` : ''}
      </div>
      <div className={styles.list} role="listbox" aria-label="Ocorrências">
        {numbers.map((n) => (
          <div
            key={`n:${n.slide}`}
            className={styles.item}
            role="option"
            aria-selected={active === n.slide}
            data-slide={n.slide}
            data-kind="number"
            onClick={() => {
              env.store.getState().select({ slide: n.slide, slides: [n.slide], objects: [] });
              set({ current: null });
            }}
          >
            <span className={styles.where}>
              {multi ? `${chapterTitle(n.chapter)} · ` : ''}Slide {n.number}
              {n.originalIndex !== undefined
                ? n.originalIndex !== n.number
                  ? ` (era ${n.originalIndex} no .pptm)`
                  : ' (mesma posição do .pptm)'
                : (originNote(doc, n.slide) ?? '')
                  ? ` (${originNote(doc, n.slide)})`
                  : ''}
            </span>
            <span className={styles.snippet}>{slideLabel(doc, n.slide, 80)}</span>
          </div>
        ))}
        {result?.hits.map((h) => (
          <div
            key={`${h.slide}:${h.part}:${h.start}`}
            className={mergeClasses(styles.item, isCurrent(h) && styles.current)}
            role="option"
            aria-selected={isCurrent(h)}
            data-slide={h.slide}
            onClick={() => goToHit(env, h)}
          >
            <span className={styles.where}>{whereOf(h)}</span>
            <span className={styles.snippet}>
              {h.snippet.slice(0, h.mark[0])}
              <mark className={styles.mark}>{h.snippet.slice(h.mark[0], h.mark[1])}</mark>
              {h.snippet.slice(h.mark[1])}
            </span>
          </div>
        ))}
        {result && result.total > result.hits.length ? (
          <div className={styles.more}>
            e mais {result.total - result.hits.length} — refine a busca ou use F3 para percorrer todas.
          </div>
        ) : null}
      </div>
    </div>
  );
}

export const FIND_PANE: TaskPaneDef = { id: 'find', title: 'Localizar', component: FindPane };
