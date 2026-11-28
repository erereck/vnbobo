/**
 * **Imagens por arco e expressão** de um personagem (dono: V04 — PLANO_F5 V04): a GRADE arco × expressão
 * (`imageGrid`) — linhas = arcos ("Sem arco" primeiro), colunas = expressões ("Padrão" primeiro; a célula
 * Sem arco × Padrão é o ÍCONE). Cada célula: miniatura e um menu (arquivo do computador, imagem do projeto,
 * tirar). **Importar imagens…** lê vários arquivos de uma vez e cada um vai para a célula do NOME
 * (`arco_expressão.png` → `arco/expressão`; o nome do personagem sozinho = o padrão) — UMA entrada.
 * Arcos/expressões novos começam vazios (estado da janela); renomear acompanha as falas
 * (`renameCharacterImages`); tirar uma linha/coluna tira as imagens dela numa entrada.
 */
import {
  Button,
  Input,
  makeStyles,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  tokens,
  Tooltip,
} from '@fluentui/react-components';
import { AddRegular } from '@fluentui/react-icons/svg/add';
import { ArrowUploadRegular } from '@fluentui/react-icons/svg/arrow-upload';
import { DismissRegular } from '@fluentui/react-icons/svg/dismiss';
import { EditRegular } from '@fluentui/react-icons/svg/edit';
import { ImageRegular } from '@fluentui/react-icons/svg/image';
import type { AssetId, Character } from '@vnbobo/format';
import { useRef, useState } from 'react';
import { useEditorEnv } from '../app/env.tsx';
import {
  gridKey,
  imageGrid,
  keyFromFileName,
  normalizeKeyPart,
  renameCharacterImages,
  setCharacterImages,
} from '../doc/commands/characters.ts';
import { setCharacterIcon } from '../doc/commands/speech.ts';
import { dispatchWithMedia, IMAGE_ACCEPT, pickFiles, readMediaFile, type MediaFile } from '../insert/files.ts';
import { ProjectImagePicker } from './ProjectImagePicker.tsx';
import { imageSrc } from './state.ts';

const useStyles = makeStyles({
  box: { display: 'flex', flexDirection: 'column', gap: '8px' },
  bar: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  scroll: { overflowX: 'auto', maxWidth: '100%' },
  table: { borderCollapse: 'separate', borderSpacing: '4px' },
  th: {
    fontSize: tokens.fontSizeBase200,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground2,
    textAlign: 'center',
    whiteSpace: 'nowrap',
    padding: '0 2px',
  },
  rowHead: { textAlign: 'right' },
  head: { display: 'inline-flex', alignItems: 'center', gap: '2px' },
  // o botão pequeno só de ícone do Fluent prende a LARGURA em 24 px (`maxWidth`): no toque, as três medidas
  tiny: {
    minWidth: '24px',
    width: '24px',
    height: '24px',
    padding: '0',
    '@media (pointer: coarse)': { width: '44px', minWidth: '44px', maxWidth: '44px', height: '44px' },
  },
  cell: {
    width: '68px',
    height: '68px',
    padding: '2px',
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground1,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    ':hover': { backgroundColor: tokens.colorNeutralBackground1Hover },
  },
  empty: {
    borderTopStyle: 'dashed',
    borderRightStyle: 'dashed',
    borderBottomStyle: 'dashed',
    borderLeftStyle: 'dashed',
    color: tokens.colorNeutralForeground3,
  },
  img: { maxWidth: '62px', maxHeight: '62px', objectFit: 'contain' },
  add: { display: 'flex', gap: '4px', alignItems: 'center' },
  addInput: { width: '150px', '@media (pointer: coarse)': { minHeight: '44px' } },
  renameInput: { width: '110px', '@media (pointer: coarse)': { minHeight: '44px' } },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
});

const ROW_NONE = 'Sem arco';
const COL_NONE = 'Padrão';

interface Picking {
  arc: string | null;
  expression: string | null;
}

function cellName(c: Character, arc: string | null, expression: string | null): string {
  if (!arc && !expression) return `Padrão de ${c.name} (ícone)`;
  if (arc && !expression) return `${c.name} — ${arc} (padrão do arco)`;
  if (!arc) return `${c.name} — ${expression}`;
  return `${c.name} — ${arc} · ${expression}`;
}

/** Nome de linha/coluna com Renomear e Tirar. */
function Header({
  label,
  kind,
  pending,
  onRename,
  onRemove,
}: {
  label: string;
  kind: 'arc' | 'expression';
  pending: boolean;
  onRename(to: string): void;
  onRemove(): void;
}) {
  const styles = useStyles();
  const [editing, setEditing] = useState<string | null>(null);
  const what = kind === 'arc' ? 'arco' : 'expressão';
  if (editing !== null) {
    const done = (): void => {
      const v = editing;
      setEditing(null);
      if (v.trim() && v !== label) onRename(v);
    };
    return (
      <Input
        size="small"
        autoFocus
        className={styles.renameInput}
        aria-label={`Novo nome do ${what} ${label}`}
        value={editing}
        onChange={(_, d) => setEditing(d.value)}
        onBlur={done}
        onKeyDown={(e) => {
          if (e.key === 'Enter') done();
          if (e.key === 'Escape') {
            e.stopPropagation();
            setEditing(null);
          }
        }}
      />
    );
  }
  return (
    <span className={styles.head}>
      <span>{label}</span>
      {pending ? null : (
        <Tooltip content={`Renomear ${what} (as falas acompanham)`} relationship="label">
          <Button
            size="small"
            appearance="subtle"
            className={styles.tiny}
            icon={<EditRegular />}
            data-rename={`${kind}:${label}`}
            onClick={() => setEditing(label)}
          />
        </Tooltip>
      )}
      <Tooltip content={pending ? `Tirar ${what}` : `Tirar ${what} e as imagens dele`} relationship="label">
        <Button
          size="small"
          appearance="subtle"
          className={styles.tiny}
          icon={<DismissRegular />}
          data-remove={`${kind}:${label}`}
          onClick={onRemove}
        />
      </Tooltip>
    </span>
  );
}

export function ImageGrid({ character: c }: { character: Character }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const st = () => env.store.getState();
  const [arcs, setArcs] = useState<string[]>([]);
  const [expressions, setExpressions] = useState<string[]>([]);
  const [newArc, setNewArc] = useState('');
  const [newExpression, setNewExpression] = useState('');
  const [picking, setPicking] = useState<Picking | null>(null);
  const root = useRef<HTMLDivElement | null>(null);
  const grid = imageGrid(c, { arcs, expressions });
  const realGrid = imageGrid(c);
  const rows: (string | null)[] = [null, ...grid.arcs];
  const cols: (string | null)[] = [null, ...grid.expressions];

  const fail = (e: unknown): void => st().notify('error', e instanceof Error ? e.message : String(e));
  /**
   * O foco volta à CÉLULA depois do seletor de imagem do projeto (escolhendo ou cancelando): o seletor abriu de um
   * item de menu que já não existe, e o foco cairia no `body` — Esc pararia de fechar a janela e quem usa o
   * teclado perderia o lugar. Depois do desmontar do seletor (e da devolução de foco dele).
   */
  const focusCell = (cell: Picking): void => {
    const key = gridKey(cell.arc, cell.expression) ?? '';
    const back = (): void => {
      for (const el of root.current?.querySelectorAll<HTMLElement>('[data-cell]') ?? []) {
        if (el.getAttribute('data-cell') === key) {
          el.focus();
          return;
        }
      }
    };
    requestAnimationFrame(() => requestAnimationFrame(back));
  };
  const closePicker = (): void => {
    const cell = picking;
    setPicking(null);
    if (cell) focusCell(cell);
  };
  const read = async (multiple: boolean): Promise<MediaFile[]> => {
    const files = await pickFiles(IMAGE_ACCEPT, multiple);
    const out: MediaFile[] = [];
    for (const f of files) {
      try {
        out.push(await readMediaFile(f, 'image'));
      } catch (e) {
        fail(e);
      }
    }
    return out;
  };
  /** Põe `asset` na célula (o padrão = o ícone, pelo comando do ícone: as imagens da Fala v0 acompanham). */
  const put = (cell: Picking, asset: AssetId | null, media?: MediaFile): void => {
    const key = gridKey(cell.arc, cell.expression);
    if (key === null) {
      const args = { id: c.id, icon: asset, ...(media ? { entry: media.entry } : {}) };
      if (media) dispatchWithMedia(env, [media], setCharacterIcon, args);
      else st().dispatch(setCharacterIcon, args);
      return;
    }
    const args = { id: c.id, set: { [key]: asset }, ...(media ? { entries: { [media.id]: media.entry } } : {}) };
    if (media) dispatchWithMedia(env, [media], setCharacterImages, args);
    else st().dispatch(setCharacterImages, args);
  };
  const fromFile = async (cell: Picking): Promise<void> => {
    const [m] = await read(false);
    if (m) put(cell, m.id, m);
  };
  const importMany = async (): Promise<void> => {
    const media = await read(true);
    if (!media.length) return;
    const set: Record<string, AssetId> = {};
    let icon: AssetId | undefined;
    const names: string[] = [];
    const twice: string[] = [];
    for (const m of media) {
      const key = keyFromFileName(m.entry.originalName ?? m.entry.file, c);
      if ((key === null && icon) || (key !== null && key in set)) twice.push(key ?? 'padrão');
      if (key === null) icon = m.id;
      else set[key] = m.id;
      names.push(key ?? 'padrão');
    }
    const ok = dispatchWithMedia(env, media, setCharacterImages, {
      id: c.id,
      set,
      ...(icon ? { icon } : {}),
      entries: Object.fromEntries(media.map((m) => [m.id, m.entry])),
    });
    if (ok) {
      const shown = names.slice(0, 6).join(', ') + (names.length > 6 ? `… (+${names.length - 6})` : '');
      st().notify(
        'info',
        `${media.length === 1 ? '1 imagem importada' : `${media.length} imagens importadas`}: ${shown} (Ctrl+Z desfaz).`,
      );
      if (twice.length) {
        st().notify(
          'warning',
          `Mais de um arquivo para a mesma imagem (${[...new Set(twice)].join(', ')}): ficou o último. Renomeie os arquivos como arco_expressão.png.`,
        );
      }
      setArcs([]);
      setExpressions([]);
    }
  };
  const removeLine = (kind: 'arc' | 'expression', name: string): void => {
    const pending = kind === 'arc' ? !realGrid.arcs.includes(name) : !realGrid.expressions.includes(name);
    if (kind === 'arc') setArcs((xs) => xs.filter((x) => x !== name));
    else setExpressions((xs) => xs.filter((x) => x !== name));
    if (pending) return;
    const set: Record<string, null> = {};
    for (const other of kind === 'arc' ? [null, ...grid.expressions] : [null, ...grid.arcs]) {
      const key = kind === 'arc' ? gridKey(name, other) : gridKey(other, name);
      if (key !== null && c.sprites?.[key]) set[key] = null;
    }
    if (Object.keys(set).length) st().dispatch(setCharacterImages, { id: c.id, set });
  };
  const rename = (kind: 'arc' | 'expression', from: string, to: string): void => {
    const pending = kind === 'arc' ? !realGrid.arcs.includes(from) : !realGrid.expressions.includes(from);
    const name = normalizeKeyPart(to);
    if (!name) return;
    if (pending) {
      const swap = (xs: string[]) => xs.map((x) => (x === from ? name : x));
      if (kind === 'arc') setArcs(swap);
      else setExpressions(swap);
      return;
    }
    st().dispatch(renameCharacterImages, { id: c.id, kind, from, to });
  };
  const addLine = (kind: 'arc' | 'expression'): void => {
    const name = normalizeKeyPart(kind === 'arc' ? newArc : newExpression);
    if (!name) return;
    if (kind === 'arc') {
      if (!grid.arcs.includes(name)) setArcs((xs) => [...xs, name]);
      setNewArc('');
    } else {
      if (!grid.expressions.includes(name)) setExpressions((xs) => [...xs, name]);
      setNewExpression('');
    }
  };

  const cell = (arc: string | null, expression: string | null) => {
    const asset = grid.cell(arc, expression);
    const name = cellName(c, arc, expression);
    const key = gridKey(arc, expression);
    const src = asset ? imageSrc(env, asset, 62) : null;
    return (
      <Menu>
        <MenuTrigger disableButtonEnhancement>
          <button
            type="button"
            className={asset ? styles.cell : `${styles.cell} ${styles.empty}`}
            aria-label={`${name}: ${asset ? 'com imagem' : 'vazia'}`}
            data-cell={key ?? ''}
            data-filled={asset ? 'true' : 'false'}
          >
            {src ? (
              <img className={styles.img} src={src} alt="" draggable={false} />
            ) : asset ? (
              <ImageRegular />
            ) : (
              <AddRegular />
            )}
          </button>
        </MenuTrigger>
        <MenuPopover>
          <MenuList>
            <MenuItem className={styles.coarse} onClick={() => void fromFile({ arc, expression })}>
              {asset ? 'Trocar por um arquivo…' : 'Escolher arquivo…'}
            </MenuItem>
            <MenuItem className={styles.coarse} data-menu="project" onClick={() => setPicking({ arc, expression })}>
              Usar imagem do projeto…
            </MenuItem>
            {asset ? (
              <MenuItem className={styles.coarse} onClick={() => put({ arc, expression }, null)}>
                Tirar imagem
              </MenuItem>
            ) : null}
          </MenuList>
        </MenuPopover>
      </Menu>
    );
  };

  return (
    <div className={styles.box} data-testid={`character-images-${c.id}`} ref={root}>
      <div className={styles.bar}>
        <Button
          size="small"
          icon={<ArrowUploadRegular />}
          className={styles.coarse}
          data-testid="character-import"
          onClick={() => void importMany()}
        >
          Importar imagens…
        </Button>
      </div>
      <span className={styles.hint}>
        Importe várias de uma vez: cada arquivo vai para a célula do nome — <b>arco_expressão.png</b> (ex.:
        ato1_feliz.png), só <b>expressão.png</b> (feliz.png) ou o nome do personagem para o padrão. Clique numa célula
        para escolher um arquivo ou uma imagem que já está no projeto.
      </span>
      <div className={styles.scroll}>
        <table className={styles.table} role="grid" aria-label={`Imagens de ${c.name} por arco e expressão`}>
          <thead>
            <tr>
              <th className={styles.th} />
              {cols.map((e) => (
                <th key={e ?? ''} className={styles.th} scope="col">
                  {e === null ? (
                    COL_NONE
                  ) : (
                    <Header
                      label={e}
                      kind="expression"
                      pending={!realGrid.expressions.includes(e)}
                      onRename={(to) => rename('expression', e, to)}
                      onRemove={() => removeLine('expression', e)}
                    />
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a ?? ''}>
                <th className={`${styles.th} ${styles.rowHead}`} scope="row">
                  {a === null ? (
                    ROW_NONE
                  ) : (
                    <Header
                      label={a}
                      kind="arc"
                      pending={!realGrid.arcs.includes(a)}
                      onRename={(to) => rename('arc', a, to)}
                      onRemove={() => removeLine('arc', a)}
                    />
                  )}
                </th>
                {cols.map((e) => (
                  <td key={e ?? ''}>{cell(a, e)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className={styles.bar}>
        <span className={styles.add}>
          <Input
            size="small"
            className={styles.addInput}
            placeholder="Nova expressão (ex.: bravo)"
            aria-label="Nova expressão"
            value={newExpression}
            onChange={(_, d) => setNewExpression(d.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addLine('expression');
            }}
          />
          <Button
            size="small"
            className={styles.coarse}
            data-testid="character-add-expression"
            onClick={() => addLine('expression')}
          >
            Adicionar coluna
          </Button>
        </span>
        <span className={styles.add}>
          <Input
            size="small"
            className={styles.addInput}
            placeholder="Novo arco (ex.: ato2)"
            aria-label="Novo arco"
            value={newArc}
            onChange={(_, d) => setNewArc(d.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addLine('arc');
            }}
          />
          <Button size="small" className={styles.coarse} data-testid="character-add-arc" onClick={() => addLine('arc')}>
            Adicionar linha
          </Button>
        </span>
      </div>
      {picking ? (
        <ProjectImagePicker
          title={`Usar imagem do projeto — ${cellName(c, picking.arc, picking.expression)}`}
          onClose={closePicker}
          onPick={(asset) => {
            put(picking, asset);
            closePicker();
          }}
        />
      ) : null}
    </div>
  );
}
