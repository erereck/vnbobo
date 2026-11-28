/**
 * **Ajuda da API** do Editor de Scripts (dono: L10 — PLANO_F6 L10; F6_DESENHO §D7.2/§D7.9): os membros documentados
 * em pt-BR (`api.generated.ts` — a MESMA fonte do `.d.ts` e do autocompletar), com busca, exemplo e o botão de
 * INSERIR no cursor; e a seção **"Do VBA para o VNbobo"** (as chamadas que o Erick mais usa no VBA e o equivalente —
 * `vba.ts`). Também a lista clicável do contorno (§D7.8): funciona sem o autocompletar.
 */
import { Button, Input, makeStyles, tokens } from '@fluentui/react-components';
import { useMemo, useState } from 'react';
import { API_GROUPS, type ApiDoc } from './api.generated.ts';
import { NAVIGATION_FIX, VBA_BRIDGE } from './vba.ts';

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, fontSize: '12px' },
  search: { padding: '6px', flexShrink: 0 },
  list: { overflowY: 'auto', flexGrow: 1, minHeight: 0, padding: '0 6px 8px' },
  group: { marginTop: '10px', fontWeight: 600, fontSize: '12px', color: tokens.colorNeutralForeground2 },
  item: {
    display: 'block',
    width: '100%',
    textAlign: 'start',
    padding: '4px 6px',
    marginTop: '2px',
    border: '1px solid transparent',
    borderRadius: tokens.borderRadiusMedium,
    background: 'none',
    cursor: 'pointer',
    font: 'inherit',
    ':hover': {
      backgroundColor: tokens.colorNeutralBackground1Hover,
      border: `1px solid ${tokens.colorNeutralStroke2}`,
    },
    '@media (pointer: coarse)': { minHeight: '44px' },
  },
  decl: { fontFamily: "'Cascadia Mono', 'Consolas', ui-monospace, monospace", color: '#0b5394', fontSize: '12px' },
  doc: { color: tokens.colorNeutralForeground2, marginTop: '2px' },
  example: { fontFamily: 'monospace', color: '#38761d', marginTop: '2px', whiteSpace: 'pre-wrap' },
  vbaRow: { borderTop: `1px solid ${tokens.colorNeutralStroke2}`, padding: '6px 2px' },
  vbaName: { fontFamily: 'monospace', fontWeight: 600 },
  note: { color: tokens.colorNeutralForeground3, fontStyle: 'italic' },
});

function matches(q: string, ...texts: (string | undefined)[]): boolean {
  if (!q) return true;
  const n = q.toLowerCase();
  return texts.some((t) => t?.toLowerCase().includes(n));
}

export interface HelpPaneProps {
  /** Insere no cursor do editor (`null` = editor só leitura). */
  readonly onInsert: ((text: string) => void) | null;
}

export function HelpPane({ onInsert }: HelpPaneProps) {
  const styles = useStyles();
  const [q, setQ] = useState('');
  const groups = useMemo(
    () =>
      API_GROUPS.map((g) => ({
        ...g,
        items: Object.entries(g.members as Readonly<Record<string, ApiDoc>>).filter(([name, d]) =>
          matches(q, name, d.decl, d.doc, ...(d.vba ?? [])),
        ),
      })).filter((g) => g.items.length),
    [q],
  );
  const vba = useMemo(() => VBA_BRIDGE.filter((b) => matches(q, ...b.vba, b.vnbobo, b.note)), [q]);
  return (
    <div className={styles.root} data-testid="code-help">
      <div className={styles.search}>
        <Input
          size="small"
          style={{ width: '100%' }}
          placeholder="Procurar na API (ex.: obj, tocar, GotoSlide)"
          aria-label="Procurar na Ajuda da API"
          value={q}
          onChange={(_, d) => setQ(d.value)}
        />
      </div>
      <div className={styles.list}>
        {groups.map((g) => (
          <section key={g.id} aria-label={g.title}>
            <div className={styles.group}>{g.title}</div>
            {g.items.map(([name, d]) => (
              <button
                key={name}
                type="button"
                className={styles.item}
                title={onInsert ? `Inserir ${g.prefix}${name} no cursor` : d.doc}
                disabled={!onInsert}
                onClick={() => onInsert?.(`${g.prefix}${name}`)}
              >
                <div className={styles.decl}>
                  {g.prefix}
                  {d.decl}
                </div>
                <div className={styles.doc}>{d.doc}</div>
                {d.example ? <div className={styles.example}>{d.example}</div> : null}
              </button>
            ))}
          </section>
        ))}
        <section aria-label="Do VBA para o VNbobo">
          <div className={styles.group}>Do VBA para o VNbobo</div>
          <div className={styles.note} style={{ marginTop: '4px' }}>
            Scripts não navegam: {NAVIGATION_FIX}.
          </div>
          {vba.map((b) => (
            <div key={b.vba.join('|')} className={styles.vbaRow}>
              <div className={styles.vbaName}>
                {b.vba.join(', ')}
                {b.uses ? <span className={styles.note}> — {b.uses} usos nos jogos</span> : null}
              </div>
              <div>{b.vnbobo}</div>
              {b.note ? <div className={styles.note}>{b.note}</div> : null}
              {b.insert && onInsert ? (
                <Button size="small" appearance="subtle" onClick={() => onInsert(b.insert!)}>
                  Inserir {b.insert}
                </Button>
              ) : null}
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
