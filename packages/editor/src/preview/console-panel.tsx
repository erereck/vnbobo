/**
 * O painel **Console** (dono: L10 — PLANO_F6 L10 (i); F6_DESENHO §D7.4): a lista do registro da prévia
 * (`preview/console.ts`) e a linha de EXPRESSÃO da linguagem do formato. O lugar de cada entrada é clicável: o
 * arquivo:linha abre o Editor de Scripts na linha; o slide/ação seleciona o slide no editor. Aparece embaixo no
 * Editor de Scripts e solto (Desenvolvedor › Console), também por cima da prévia.
 */
import { Button, Input, makeStyles, tokens, ToggleButton } from '@fluentui/react-components';
import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import type { LogSource } from '@vnbobo/runtime';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { placeOf } from '../doc/model.ts';
import { openScripts, patchCodeExt } from '../code/view.ts';
import {
  clearConsole,
  consoleEntries,
  pushConsole,
  runConsoleLine,
  sourceText,
  subscribeConsole,
  type ConsoleEntry,
} from './console.ts';
import { usePreviewGame } from './current-game.ts';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    minHeight: 0,
    backgroundColor: '#1e1e1e',
    color: '#e6e6e6',
  },
  bar: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    padding: '2px 6px',
    borderBottom: '1px solid #333',
    flexShrink: 0,
  },
  barBtn: { color: '#e6e6e6', minWidth: '44px', minHeight: '32px', '@media (pointer: coarse)': { minHeight: '44px' } },
  list: {
    flexGrow: 1,
    minHeight: 0,
    overflowY: 'auto',
    fontFamily: "'Cascadia Mono', 'Consolas', 'DejaVu Sans Mono', ui-monospace, monospace",
    fontSize: '12px',
    padding: '4px 8px',
  },
  row: {
    display: 'flex',
    gap: '8px',
    alignItems: 'baseline',
    padding: '1px 0',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  },
  where: {
    marginLeft: 'auto',
    flexShrink: 0,
    color: '#7fb3ff',
    textDecorationLine: 'underline',
    cursor: 'pointer',
    background: 'none',
    border: 'none',
    font: 'inherit',
    padding: '0 2px',
  },
  input: {
    flexShrink: 0,
    borderTop: '1px solid #333',
    padding: '4px 6px',
    display: 'flex',
    gap: '6px',
    alignItems: 'center',
  },
  prompt: { color: '#9cdcfe', fontFamily: 'monospace' },
  empty: { color: '#9a9a9a', padding: '6px 0' },
});

const COLORS: Readonly<Record<ConsoleEntry['level'], string>> = {
  debug: '#9a9a9a',
  log: '#e6e6e6',
  info: '#b5cea8',
  warn: '#ffd166',
  error: '#ff8a80',
  trigger: '#c5a5ff',
  input: '#9cdcfe',
  result: '#ffffff',
};

const MARK: Readonly<Record<ConsoleEntry['level'], string>> = {
  debug: '·',
  log: '·',
  info: 'ℹ',
  warn: '⚠',
  error: '✖',
  trigger: '⚡',
  input: '›',
  result: '←',
};

export function useConsoleEntries(): readonly ConsoleEntry[] {
  return useSyncExternalStore(subscribeConsole, consoleEntries, consoleEntries);
}

export interface ConsolePanelProps {
  /** Mostra o botão "Fechar" (o Console solto). */
  readonly onClose?: () => void;
  /** Minimizado (só a barra) — o Console solto. */
  readonly minimized?: boolean;
  readonly onMinimize?: (min: boolean) => void;
}

export function ConsolePanel(props: ConsolePanelProps) {
  const styles = useStyles();
  const env = useEditorEnv();
  const entries = useConsoleEntries();
  const game = usePreviewGame();
  const variables = useEditor((s) => s.doc?.project.variables);
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [line, setLine] = useState('');
  const history = useRef<string[]>([]);
  const histAt = useRef(-1);
  const listRef = useRef<HTMLDivElement>(null);
  const shown = useMemo(
    () => (errorsOnly ? entries.filter((e) => e.level === 'error' || e.level === 'warn') : entries),
    [entries, errorsOnly],
  );

  // rola para o fim quando chega entrada nova (se já estava no fim)
  const atEnd = useRef(true);
  const onScroll = (): void => {
    const el = listRef.current;
    if (el) atEnd.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 8;
  };
  const lastId = shown[shown.length - 1]?.id;
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && atEnd.current) el.scrollTop = el.scrollHeight;
  }, [lastId]);

  const goTo = (s: LogSource): void => {
    const store = env.store;
    if ('script' in s) {
      if (store.getState().view.preview !== null) patchCodeExt(store, { dock: true });
      openScripts(store, s.script, s.line);
      return;
    }
    const doc = store.getState().doc;
    if (s.slide && doc && placeOf(doc.project, s.slide)) {
      if (store.getState().view.preview === null)
        store.getState().select({ slide: s.slide, slides: [s.slide], objects: [] });
    }
  };

  const run = (): void => {
    const text = line.trim();
    if (!text) return;
    history.current = [...history.current.filter((h) => h !== text), text].slice(-50);
    histAt.current = -1;
    for (const e of runConsoleLine(
      game,
      text,
      (variables ?? []).map((v) => ({ name: v.name, type: v.type })),
    ))
      pushConsole(e);
    setLine('');
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') {
      e.preventDefault();
      run();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const h = history.current;
      if (!h.length) return;
      e.preventDefault();
      const i = histAt.current < 0 ? h.length : histAt.current;
      const next = e.key === 'ArrowUp' ? Math.max(0, i - 1) : Math.min(h.length, i + 1);
      histAt.current = next;
      setLine(next >= h.length ? '' : (h[next] ?? ''));
    }
  };

  return (
    <div className={styles.root} data-testid="code-console">
      <div className={styles.bar}>
        <strong style={{ fontSize: '12px', marginRight: '8px' }}>Console</strong>
        <ToggleButton
          size="small"
          appearance="transparent"
          className={styles.barBtn}
          checked={errorsOnly}
          onClick={() => setErrorsOnly(!errorsOnly)}
        >
          Só erros e avisos
        </ToggleButton>
        <Button size="small" appearance="transparent" className={styles.barBtn} onClick={() => clearConsole()}>
          Limpar
        </Button>
        <span style={{ flexGrow: 1 }} />
        <span style={{ fontSize: '11px', color: game ? '#9be29b' : '#9a9a9a' }}>
          {game ? 'prévia aberta' : 'sem prévia (F5 para jogar)'}
        </span>
        {props.onMinimize ? (
          <Button
            size="small"
            appearance="transparent"
            className={styles.barBtn}
            onClick={() => props.onMinimize?.(!props.minimized)}
          >
            {props.minimized ? 'Restaurar' : 'Minimizar'}
          </Button>
        ) : null}
        {props.onClose ? (
          <Button size="small" appearance="transparent" className={styles.barBtn} onClick={props.onClose}>
            Fechar
          </Button>
        ) : null}
      </div>
      <div ref={listRef} className={styles.list} onScroll={onScroll} role="log" aria-label="Registro do Console">
        {shown.length === 0 ? (
          <div className={styles.empty}>
            Nada ainda. O ctx.log dos scripts, os erros do jogo e os disparos das regras aparecem aqui durante a prévia.
          </div>
        ) : null}
        {shown.map((e) => {
          const where = sourceText(e.source);
          return (
            <div key={e.id} className={styles.row} style={{ color: COLORS[e.level] }} data-level={e.level}>
              <span aria-hidden="true">{MARK[e.level]}</span>
              <span>{e.text}</span>
              {where && e.source ? (
                <button type="button" className={styles.where} title="Ir para o lugar" onClick={() => goTo(e.source!)}>
                  {where}
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className={styles.input}>
        <span className={styles.prompt} aria-hidden="true">
          ›
        </span>
        <Input
          appearance="underline"
          style={{ flexGrow: 1, fontFamily: 'monospace', color: tokens.colorNeutralForeground1 }}
          value={line}
          onChange={(_, d) => setLine(d.value)}
          onKeyDown={onKey}
          placeholder={'Expressão do jogo (Placar + 1, has(Itens, "chave")) ou Placar = 5'}
          aria-label="Expressão do Console"
          data-testid="code-console-input"
        />
        <Button size="small" onClick={run} className={styles.barBtn}>
          Avaliar
        </Button>
      </div>
    </div>
  );
}

export default ConsolePanel;
