/**
 * Faixa de IMAGENS de um personagem (dono: V04): um botão com a miniatura por imagem (padrão, expressões,
 * arcos), a atual marcada — UM clique troca. Usada pela Pose ▾ e pela Expressão da fala do Formatar
 * (`panes/format/pose.tsx`), pela janela **Expressão da fala…** (`expression.overlay.tsx`) e oferecida ao Painel
 * de Fala (V03). Com mais de um arco, as imagens vêm em LINHAS por arco (o nome do arco na frente), e o botão diz
 * só a expressão — "bravo" do ep1 e do ep2 não se confundem. Alvos de 44 px no toque.
 */
import { makeStyles, mergeClasses, tokens, Tooltip } from '@fluentui/react-components';
import type { Character } from '@vnbobo/format';
import { useEditorEnv } from '../app/env.tsx';
import { characterImages, imageLabel, type CharacterImage } from '../doc/commands/characters.ts';
import { imageSrc } from './state.ts';

const useStyles = makeStyles({
  strip: { display: 'flex', flexWrap: 'wrap', gap: '4px' },
  rows: { display: 'flex', flexDirection: 'column', gap: '4px' },
  row: { display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' },
  arc: {
    width: '100%',
    fontSize: tokens.fontSizeBase100,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground3,
  },
  item: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '2px',
    width: '56px',
    padding: '2px',
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground1,
    cursor: 'pointer',
    fontSize: tokens.fontSizeBase100,
    color: tokens.colorNeutralForeground2,
    ':hover': { backgroundColor: tokens.colorNeutralBackground1Hover },
    '@media (pointer: coarse)': { minHeight: '44px', minWidth: '44px' },
  },
  on: {
    border: `2px solid ${tokens.colorBrandStroke1}`,
    backgroundColor: tokens.colorBrandBackground2,
    color: tokens.colorNeutralForeground1,
  },
  img: { width: '44px', height: '44px', objectFit: 'contain' },
  label: { maxWidth: '52px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
});

export interface ExpressionStripProps {
  character: Character;
  /** Chaves marcadas (`null` = o padrão). */
  current: readonly (string | null)[];
  onPick(key: string | null): void;
  /** Só estas imagens (padrão: todas). */
  keys?: readonly (string | null)[];
  /** Rótulo do grupo (leitor de tela). */
  label?: string;
}

/** As imagens em grupos por arco (o padrão e as sem arco primeiro). */
function byArc(images: readonly CharacterImage[]): [string | null, CharacterImage[]][] {
  const out = new Map<string | null, CharacterImage[]>();
  for (const i of images) {
    const k = i.key === null ? null : i.arc;
    out.set(k, [...(out.get(k) ?? []), i]);
  }
  return [...out.entries()];
}

export function ExpressionStrip({ character, current, onPick, keys, label }: ExpressionStripProps) {
  const env = useEditorEnv();
  const styles = useStyles();
  const all = characterImages(character);
  const shown: CharacterImage[] = keys ? all.filter((i) => keys.includes(i.key)) : all;
  const groups = byArc(shown);
  const grouped = groups.some(([arc]) => arc !== null);
  const button = (img: CharacterImage) => {
    const on = current.includes(img.key);
    const name = imageLabel(img);
    const src = imageSrc(env, img.asset, 44);
    const short =
      img.key === null
        ? 'Padrão'
        : grouped && img.arc
          ? (img.expression ?? 'padrão')
          : (img.expression ?? img.arc ?? img.key);
    return (
      <Tooltip key={img.key ?? ''} content={name} relationship="label" withArrow>
        <button
          type="button"
          className={mergeClasses(styles.item, on && styles.on)}
          aria-pressed={on}
          data-pose={img.key ?? ''}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(img.key)}
        >
          {src ? <img className={styles.img} src={src} alt="" draggable={false} /> : null}
          <span className={styles.label}>{short}</span>
        </button>
      </Tooltip>
    );
  };
  if (!grouped) {
    return (
      <div className={styles.strip} role="group" aria-label={label ?? `Imagens de ${character.name}`}>
        {shown.map(button)}
      </div>
    );
  }
  return (
    <div className={styles.rows} role="group" aria-label={label ?? `Imagens de ${character.name}`}>
      {groups.map(([arc, list]) => (
        <div key={arc ?? ''} className={styles.row} role="group" aria-label={arc === null ? 'Sem arco' : `Arco ${arc}`}>
          <span className={styles.arc}>{arc === null ? 'Sem arco' : arc}</span>
          {list.map(button)}
        </div>
      ))}
    </div>
  );
}
