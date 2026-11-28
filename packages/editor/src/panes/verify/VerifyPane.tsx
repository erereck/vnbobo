/**
 * Painel **Verificar Jogo** (E13; docs/EDITOR.md §3.5 e §8.7): os achados do verificador do build
 * (no Worker — `verify/runner.ts`) por GRUPO, do mais grave ao informativo, cada um com título e
 * explicação sem jargão; o clique num achado leva ao slide e seleciona o objeto (`goToFinding`).
 * "Links 'Próximo/Anterior' fora das falas" tem o botão **Converter em links fixos** (um desfazer).
 * Quando o jogo muda depois da verificação, o painel avisa e oferece verificar de novo (a F4 não
 * verifica em segundo plano — F6).
 */
import { Button, makeStyles, ProgressBar, Spinner, tokens } from '@fluentui/react-components';
import { ChevronDownRegular } from '@fluentui/react-icons/svg/chevron-down';
import { ChevronRightRegular } from '@fluentui/react-icons/svg/chevron-right';
import { ErrorCircleRegular } from '@fluentui/react-icons/svg/error-circle';
import { InfoRegular } from '@fluentui/react-icons/svg/info';
import { WarningRegular } from '@fluentui/react-icons/svg/warning';
import type { ObjectId, SlideId } from '@vnbobo/format';
import { useMemo, useState } from 'react';
import { useEditor, useEditorEnv, useUiRegistries } from '../../app/env.tsx';
import { pinRelativeLinks } from '../../doc/commands/verify.ts';
import type { EditorDoc } from '../../doc/model.ts';
import {
  alsoInNote,
  FINDING_TEXT,
  groupFindings,
  type FindingGroup,
  type FindingLevel,
} from '../../verify/findings.ts';
import { goToFinding, placeText } from '../../verify/navigate.ts';
import type { LooseLink } from '../../verify/relative.ts';
import { runVerify, verifyView } from '../../verify/state.ts';

/** Itens mostrados por grupo antes do "Mostrar mais". */
const PAGE = 50;

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', gap: '8px', padding: '8px 10px 16px' },
  bar: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
  summary: { fontSize: tokens.fontSizeBase300 },
  muted: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
  stale: {
    padding: '6px 8px',
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorPaletteYellowBackground1,
    fontSize: tokens.fontSizeBase200,
  },
  group: { borderTop: `1px solid ${tokens.colorNeutralStroke2}`, paddingTop: '4px' },
  groupHead: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    width: '100%',
    minHeight: '32px',
    justifyContent: 'flex-start',
    fontWeight: tokens.fontWeightSemibold,
    textAlign: 'left',
  },
  count: { marginLeft: 'auto', color: tokens.colorNeutralForeground3, fontWeight: tokens.fontWeightRegular },
  help: { margin: '2px 0 6px 26px', fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground2 },
  list: { listStyle: 'none', margin: 0, padding: '0 0 0 20px', display: 'flex', flexDirection: 'column', gap: '2px' },
  item: {
    display: 'block',
    width: '100%',
    textAlign: 'left',
    padding: '4px 6px',
    minHeight: '32px',
    border: 'none',
    background: 'none',
    borderRadius: tokens.borderRadiusMedium,
    cursor: 'pointer',
    font: 'inherit',
    ':hover': { backgroundColor: tokens.colorNeutralBackground1Hover },
    ':focus-visible': { outline: `2px solid ${tokens.colorStrokeFocus2}` },
  },
  itemTitle: { fontSize: tokens.fontSizeBase200, fontWeight: tokens.fontWeightSemibold },
  itemText: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground2, wordBreak: 'break-word' },
  error: { color: tokens.colorPaletteRedForeground1 },
  warning: { color: tokens.colorPaletteDarkOrangeForeground1 },
  info: { color: tokens.colorPaletteBlueForeground2 },
});

function LevelIcon({ level }: { level: FindingLevel }) {
  const styles = useStyles();
  if (level === 'error') return <ErrorCircleRegular className={styles.error} fontSize={18} aria-label="erro" />;
  if (level === 'warning') return <WarningRegular className={styles.warning} fontSize={18} aria-label="aviso" />;
  return <InfoRegular className={styles.info} fontSize={18} aria-label="informação" />;
}

interface ItemProps {
  doc: EditorDoc;
  slide?: SlideId;
  object?: ObjectId;
  text: string;
  onGo(slide: SlideId, object?: ObjectId): void;
}

function Item({ doc, slide, object, text, onGo }: ItemProps) {
  const styles = useStyles();
  if (!slide)
    return (
      <li>
        <div className={styles.item} style={{ cursor: 'default' }}>
          <div className={styles.itemText}>{text}</div>
        </div>
      </li>
    );
  return (
    <li>
      <button
        type="button"
        className={styles.item}
        data-testid="verify-item"
        data-slide={slide}
        {...(object ? { 'data-object': object } : {})}
        onClick={() => onGo(slide, object)}
        title="Ir até o slide (e selecionar o objeto)"
      >
        <div className={styles.itemTitle}>{placeText(doc, slide)}</div>
        <div className={styles.itemText}>{text}</div>
      </button>
    </li>
  );
}

interface GroupItem {
  key: string;
  slide?: SlideId;
  object?: ObjectId;
  text: string;
}

interface GroupProps {
  group: Pick<FindingGroup, 'code' | 'level' | 'title' | 'help'>;
  items: readonly GroupItem[];
  doc: EditorDoc;
  open: boolean;
  onToggle(): void;
  onGo(slide: SlideId, object?: ObjectId): void;
  action?: React.ReactNode;
}

function Group({ group, items, doc, open, onToggle, onGo, action }: GroupProps) {
  const styles = useStyles();
  const [shown, setShown] = useState(PAGE);
  return (
    <section className={styles.group} data-testid={`verify-group-${group.code}`} aria-label={group.title}>
      <Button
        appearance="subtle"
        className={styles.groupHead}
        onClick={onToggle}
        aria-expanded={open}
        icon={open ? <ChevronDownRegular /> : <ChevronRightRegular />}
      >
        <LevelIcon level={group.level} />
        <span>{group.title}</span>
        <span className={styles.count}>{items.length}</span>
      </Button>
      {open ? (
        <>
          <div className={styles.help}>{group.help}</div>
          {action}
          <ul className={styles.list}>
            {items.slice(0, shown).map((it) => (
              <Item
                key={it.key}
                doc={doc}
                text={it.text}
                onGo={onGo}
                {...(it.slide ? { slide: it.slide } : {})}
                {...(it.object ? { object: it.object } : {})}
              />
            ))}
          </ul>
          {items.length > shown ? (
            <Button appearance="transparent" size="small" onClick={() => setShown((n) => n + PAGE * 4)}>
              Mostrar mais ({items.length - shown})
            </Button>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

const NAV: Record<LooseLink['nav'], string> = { next: '"Próximo slide"', prev: '"Slide anterior"' };

function seconds(ms: number): string {
  return `${(ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`;
}

export function VerifyPane() {
  const env = useEditorEnv();
  const styles = useStyles();
  const registries = useUiRegistries();
  const v = useEditor((s) => verifyView(s));
  const doc = useEditor((s) => s.doc);
  const groups = useMemo(() => groupFindings(v.findings), [v.findings]);
  // abertos: os grupos de erro e de aviso pequenos; o resto recolhido (o painel cabe na tela)
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const isOpen = (key: string, level: FindingLevel, count: number): boolean => {
    const byDefault = level === 'error' || (level === 'warning' && count <= 10);
    return toggled.has(key) ? !byDefault : byDefault;
  };
  const toggle = (key: string): void =>
    setToggled((cur) => {
      const next = new Set(cur);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const go = (slide: SlideId, object?: ObjectId): void => {
    if (!goToFinding(env, slide, object)) env.store.getState().notify('warning', 'Esse slide não existe mais.');
  };
  const running = v.status === 'running' || v.status === 'loading';
  const stale = v.status === 'done' && v.doc !== null && doc !== null && v.doc !== doc;
  const total = v.counts.errors + v.counts.warnings + v.counts.infos + (v.loose.length ? 1 : 0);

  const convert = (): void => {
    const st = env.store.getState();
    const ok = st.dispatch(pinRelativeLinks, {
      links: v.loose.map((l) => ({
        slide: l.slide,
        ordinal: l.ordinal,
        nav: l.nav,
        where: l.where,
        ...(l.objectId ? { objectId: l.objectId } : {}),
      })),
    });
    if (ok) {
      st.notify(
        'info',
        `${v.loose.length} ${v.loose.length === 1 ? 'link convertido' : 'links convertidos'} em "Ir para" o slide de agora (Ctrl+Z desfaz).`,
      );
      void runVerify(env, { openPane: false });
    }
  };

  return (
    <div className={styles.root} data-testid="verify-pane">
      <div className={styles.bar}>
        <Button
          appearance={v.status === 'done' && !stale ? 'secondary' : 'primary'}
          onClick={() => void runVerify(env)}
          disabled={running || !doc}
          data-testid="verify-run"
        >
          {v.status === 'idle' ? 'Verificar' : 'Verificar de novo'}
        </Button>
        {v.status === 'done' && registries?.commands.get('game.publish') ? (
          <Button appearance="subtle" onClick={() => void registries.commands.run('game.publish', env)}>
            Publicar…
          </Button>
        ) : null}
      </div>
      {v.status === 'idle' ? (
        <div className={styles.muted}>
          Confere o jogo inteiro como o site publicado vai ser conferido: links quebrados, slides que ninguém alcança,
          becos sem saída, botões pequenos para o dedo, fontes que não podem ir para a internet.
        </div>
      ) : null}
      {v.status === 'loading' ? (
        <div className={styles.muted}>
          <Spinner size="tiny" label="Esperando o projeto terminar de carregar…" />
        </div>
      ) : null}
      {v.status === 'running' ? (
        <div data-testid="verify-running">
          <Spinner size="tiny" label="Verificando…" />
          <ProgressBar value={v.progress} max={1} thickness="medium" />
        </div>
      ) : null}
      {v.status === 'failed' ? <div className={styles.error}>{v.message}</div> : null}
      {v.status === 'done' && doc ? (
        <>
          <div className={styles.summary} data-testid="verify-summary">
            {v.counts.errors === 0 && v.counts.warnings === 0
              ? 'Nenhum erro nem aviso.'
              : `${v.counts.errors} ${v.counts.errors === 1 ? 'erro' : 'erros'} · ${v.counts.warnings} ${v.counts.warnings === 1 ? 'aviso' : 'avisos'}`}
            {v.counts.infos ? ` · ${v.counts.infos} ${v.counts.infos === 1 ? 'informação' : 'informações'}` : ''}
            <div className={styles.muted}>
              {v.slides.toLocaleString('pt-BR')} slides verificados
              {v.stats ? ` em ${seconds(v.stats.ms)}` : ''}
              {v.missing ? ` · ${v.missing} de seções que não abriram ficaram de fora` : ''}
            </div>
          </div>
          {stale ? (
            <div className={styles.stale} data-testid="verify-stale">
              O jogo mudou desde esta verificação — os achados podem estar velhos. Clique em "Verificar de novo".
            </div>
          ) : null}
          {groups.map((g) => {
            const key = `${g.level}|${g.code}`;
            return (
              <Group
                key={key}
                group={g}
                doc={doc}
                open={isOpen(key, g.level, g.items.length)}
                onToggle={() => toggle(key)}
                onGo={go}
                items={g.items.map((f) => ({
                  key: f.id,
                  text: f.message + alsoInNote(f.alsoIn),
                  ...(f.slide ? { slide: f.slide } : {}),
                  ...(f.object ? { object: f.object } : {}),
                }))}
              />
            );
          })}
          {v.loose.length ? (
            <Group
              group={{ code: 'links.relative', level: 'info', ...FINDING_TEXT['links.relative'] }}
              doc={doc}
              open={isOpen('info|links.relative', 'info', v.loose.length)}
              onToggle={() => toggle('info|links.relative')}
              onGo={go}
              action={
                <Button
                  size="small"
                  appearance="primary"
                  style={{ margin: '0 0 6px 26px' }}
                  onClick={convert}
                  disabled={stale}
                  data-testid="verify-pin-links"
                >
                  Converter em links fixos
                </Button>
              }
              items={v.loose.map((l, i) => ({
                key: `loose#${i}`,
                slide: l.slide,
                ...(l.objectId ? { object: l.objectId } : {}),
                text: `${NAV[l.nav]} → ${placeText(doc, l.to)}`,
              }))}
            />
          ) : null}
          {total === 0 ? <div className={styles.muted}>Tudo certo para publicar.</div> : null}
        </>
      ) : null}
    </div>
  );
}
