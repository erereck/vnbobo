/**
 * Caixa "Pesquisar" da barra de título (o "Diga-me" do Office) com LISTA SUSPENSA de resultados:
 * comandos E controles da faixa, com o atalho (no perfil de teclado em uso) e o lugar ("Página
 * Inicial › Fonte"); os planejados aparecem esmaecidos com "em breve" e não rodam. ↑/↓ escolhem,
 * Enter roda o escolhido (ou o 1º habilitado), Esc fecha/limpa, clique roda. Um CONTROLE é
 * "rodado" mostrando-o: a aba dele abre (com a faixa recolhida, POR CIMA do documento — a espiada
 * de `PEEK_EXT`) e ele recebe o foco.
 */
import { Input, makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useEditor, useEditorEnv, type EditorEnv } from '../app/env.tsx';
import { SearchIcon } from '../commands-ui/icons.ts';
import { pendingNote, type UiCommandRegistry } from '../commands-ui/registry.ts';
import { displayShortcut } from '../commands-ui/shortcuts.ts';
import type { RibbonControlRegistry } from './controls.ts';
import { findKeyTipTarget } from './KeyTips.tsx';
import { PEEK_EXT } from './Ribbon.tsx';
import { buildSearchIndex, searchEntries, type SearchEntry } from './search.ts';

const useStyles = makeStyles({
  wrap: { position: 'relative', width: '280px' },
  input: { width: '100%' },
  list: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    marginTop: '2px',
    maxHeight: '420px',
    overflowY: 'auto',
    zIndex: 1000,
    backgroundColor: '#FFFFFF',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    boxShadow: tokens.shadow16,
    padding: '4px 0',
  },
  option: {
    display: 'flex',
    flexDirection: 'column',
    padding: '4px 10px',
    cursor: 'pointer',
    fontSize: tokens.fontSizeBase200,
  },
  active: { backgroundColor: tokens.colorNeutralBackground1Hover },
  disabled: { color: tokens.colorNeutralForegroundDisabled, cursor: 'default' },
  line: { display: 'flex', justifyContent: 'space-between', gap: '8px' },
  muted: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase100 },
  empty: { padding: '6px 10px', color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
});

/** Habilitado agora? (planejado nunca; comando pelo registro; controle real sempre) */
function isRunnable(e: SearchEntry, registry: UiCommandRegistry, env: EditorEnv): boolean {
  if (e.pending) return false;
  if (e.kind === 'control') return true;
  const cmd = registry.get(e.id);
  return !!cmd && registry.isEnabled(cmd, env);
}

/** "Roda" um resultado: comando = roda; controle = abre a aba dele e foca o controle. */
export function runSearchEntry(
  e: SearchEntry,
  env: EditorEnv,
  registry: UiCommandRegistry,
  focusLater: (fn: () => void) => void = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn)),
): void {
  if (e.kind === 'command') {
    registry.run(e.id, env);
    return;
  }
  if (e.location) {
    // faixa recolhida: a aba aparece por cima (espiada), sem desrecolher a faixa de vez
    const st = env.store.getState();
    st.setView({ ribbonTab: e.location.tab });
    if (st.view.ribbonCollapsed) st.setViewExt(PEEK_EXT, true);
  }
  focusLater(() => {
    const el =
      findKeyTipTarget(document, `control:${e.id}`, ['body']) ??
      (e.location ? findKeyTipTarget(document, `group:${e.location.group}`, ['body']) : null);
    const focusable = el?.matches('button, input')
      ? el
      : el?.querySelector<HTMLElement>('input, [role="combobox"], button, [tabindex]:not([tabindex="-1"])');
    focusable?.focus();
  });
}

export function SearchBox({ registry, controls }: { registry: UiCommandRegistry; controls: RibbonControlRegistry }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const index = useMemo(() => buildSearchIndex(registry, controls), [registry, controls]);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const wrap = useRef<HTMLDivElement>(null);
  // F6: com a guia Desenvolvedor desligada, o que só mora nela vem depois do resto
  const developer = useEditor((s) => s.view.developer);
  const results = useMemo(() => searchEntries(index, query, 12, { developer }), [index, query, developer]);
  const showList = open && query.trim().length > 0;

  const close = (): void => {
    setOpen(false);
    setActive(-1);
  };
  const run = (e: SearchEntry | undefined): void => {
    if (!e) return;
    if (!isRunnable(e, registry, env)) {
      if (e.pending) env.store.getState().notify('info', `${e.label}: ${pendingNote(e)}.`);
      return;
    }
    setQuery('');
    close();
    wrap.current?.querySelector('input')?.blur();
    runSearchEntry(e, env, registry);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      if (!results.length) return;
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (i + step + results.length) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = results[active] ?? results.find((r) => isRunnable(r, registry, env));
      run(chosen);
    } else if (e.key === 'Escape') {
      if (showList) close();
      else setQuery('');
    }
  };

  const listId = 'vnbobo-command-search-list';
  return (
    <div ref={wrap} className={styles.wrap} data-keytip-id="search" data-testid="command-search">
      <Input
        className={styles.input}
        size="small"
        contentBefore={<SearchIcon />}
        placeholder="Pesquisar comandos"
        aria-label="Pesquisar comandos"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        {...(showList && results[active] ? { 'aria-activedescendant': `${listId}-${active}` } : {})}
        value={query}
        onChange={(_, d) => {
          setQuery(d.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(close, 150)}
        onKeyDown={onKeyDown}
      />
      {showList ? (
        <div className={styles.list} role="listbox" id={listId} aria-label="Resultados da pesquisa">
          {results.length === 0 ? (
            <div className={styles.empty}>Nenhum comando encontrado.</div>
          ) : (
            results.map((r, i) => {
              const runnable = isRunnable(r, registry, env);
              const cmd = r.kind === 'command' ? registry.get(r.id) : undefined;
              const key = cmd ? registry.keysOf(cmd)[0] : undefined;
              const where = r.location ? `${r.location.tabLabel} › ${r.location.groupLabel}` : '';
              return (
                <div
                  key={`${r.kind}:${r.id}`}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  aria-disabled={!runnable}
                  data-search-result={`${r.kind}:${r.id}`}
                  className={mergeClasses(styles.option, i === active && styles.active, !runnable && styles.disabled)}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => run(r)}
                >
                  <span className={styles.line}>
                    <span>
                      {r.label}
                      {r.pending ? ` (${pendingNote(r)})` : ''}
                    </span>
                    {key ? <span className={styles.muted}>{displayShortcut(key)}</span> : null}
                  </span>
                  {where ? <span className={styles.muted}>{where}</span> : null}
                </div>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}
