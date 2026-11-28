/**
 * Desenvolvedor › **JSON do Objeto** (E03): o objeto selecionado (ou os objetos, ou o slide sem a
 * lista de objetos quando nada está selecionado) como o projeto GRAVA — somente leitura, para
 * quem programa conferir campos que a interface ainda não mostra. Lê pelo slide VISTO
 * (`viewSlide` — na F5, já resolvido). Textos enormes são cortados (o palco não trava).
 */
import { Button, makeStyles, tokens } from '@fluentui/react-components';
import { findObject } from '@vnbobo/format';
import { useMemo } from 'react';
import { useEditor } from '../../app/env.tsx';
import { viewSlide } from '../../doc/slide-view.ts';

/** Acima disto (caracteres) o JSON é cortado na tela (o "Copiar" leva o inteiro). */
export const INSPECTOR_MAX_CHARS = 200_000;

const useStyles = makeStyles({
  pane: { display: 'flex', flexDirection: 'column', height: '100%' },
  bar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
    padding: '4px 8px',
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground3,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  pre: {
    flexGrow: 1,
    margin: 0,
    padding: '8px',
    overflow: 'auto',
    fontFamily: 'Consolas, "Cascadia Mono", monospace',
    fontSize: '12px',
    lineHeight: '16px',
    whiteSpace: 'pre',
    userSelect: 'text',
  },
  empty: { padding: '12px', color: tokens.colorNeutralForeground3 },
});

/** O que o inspetor mostra: título + JSON. */
export function inspectorContent(
  slide: ReturnType<typeof viewSlide>,
  objects: readonly string[],
): { title: string; json: string } | null {
  if (!slide) return null;
  if (objects.length) {
    const found = objects.flatMap((id) => findObject(slide.objects, id)?.object ?? []);
    const value = found.length === 1 ? found[0] : found;
    return {
      title: found.length === 1 ? `Objeto ${found[0]?.id}` : `${found.length} objetos`,
      json: JSON.stringify(value, null, 2),
    };
  }
  const { objects: list, ...rest } = slide;
  return {
    title: `Slide ${slide.id} (${list.length} objetos; selecione um para ver)`,
    json: JSON.stringify(rest, null, 2),
  };
}

export function InspectorPane() {
  const styles = useStyles();
  const slide = useEditor((s) => viewSlide(s.doc, s.selection.slide));
  const objects = useEditor((s) => s.selection.objects);
  const content = useMemo(() => inspectorContent(slide, objects), [slide, objects]);
  if (!content) return <div className={styles.empty}>Nenhum slide.</div>;
  const cut = content.json.length > INSPECTOR_MAX_CHARS;
  const shown = cut ? `${content.json.slice(0, INSPECTOR_MAX_CHARS)}\n…` : content.json;
  return (
    <div className={styles.pane} data-testid="inspector-pane">
      <div className={styles.bar}>
        <span>
          {content.title}
          {cut ? ' — cortado na tela' : ''}
        </span>
        <Button
          size="small"
          appearance="subtle"
          onClick={() => void navigator.clipboard?.writeText(content.json).catch(() => undefined)}
        >
          Copiar
        </Button>
      </div>
      <pre className={styles.pre} aria-label="JSON (somente leitura)" tabIndex={0}>
        {shown}
      </pre>
    </div>
  );
}
