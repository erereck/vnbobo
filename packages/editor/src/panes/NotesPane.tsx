/**
 * Anotações do slide (abaixo do palco, como no PowerPoint). Na F5 este lugar vira o Painel de
 * Fala (docs/EDITOR.md §12).
 *
 * Protocolo de edição pendente (docs/EDITOR.md §4.7): o texto digitado é despachado depois de
 * ~500 ms sem digitar, ao sair do campo e sempre que o store pede `flushPending` (Ctrl+Z, Ctrl+S,
 * F5, trocar de slide, sair da página) — nunca fica fora do documento. Digitação seguida no mesmo
 * slide vira UMA entrada da história (coalescência `notes:<slide>`).
 */
import { makeStyles, Textarea, tokens } from '@fluentui/react-components';
import type { SlideId } from '@vnbobo/format';
import { useEffect, useRef, useState } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { setSlideNotes } from '../doc/commands/slides.ts';

/** Espera sem digitar antes de despachar (ms). */
export const NOTES_IDLE_MS = 500;

const useStyles = makeStyles({
  pane: { height: '100%', display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF' },
  area: { flexGrow: 1, '& textarea': { maxHeight: 'none', height: '100%', fontSize: tokens.fontSizeBase300 } },
});

interface Pending {
  slide: SlideId;
  epoch: number;
  text: string;
}

export function NotesPane() {
  const env = useEditorEnv();
  const styles = useStyles();
  const slideId = useEditor((s) => s.selection.slide);
  const notes = useEditor((s) => (s.selection.slide ? (s.doc?.slides[s.selection.slide]?.notes ?? '') : ''));
  const loaded = useEditor((s) => (s.selection.slide ? !!s.doc?.slides[s.selection.slide] : false));
  const [text, setText] = useState(notes);
  const pending = useRef<Pending | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // texto vindo do documento (troca de slide, desfazer) — só quando não há digitação pendente
  useEffect(() => {
    if (!pending.current) setText(notes);
  }, [notes, slideId]);

  useEffect(() => {
    const store = env.store;
    const flush = (): void => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      const p = pending.current;
      pending.current = null;
      if (!p) return;
      const st = store.getState();
      // outra abertura (outro projeto) no meio: o texto era do documento anterior
      if (st.epoch !== p.epoch || !st.doc?.slides[p.slide]) return;
      st.dispatch(setSlideNotes, { slide: p.slide, notes: p.text }, { coalesceKey: `notes:${p.slide}` });
    };
    const unregister = store.getState().registerFlush(flush);
    return () => {
      flush();
      unregister();
    };
  }, [env.store]);

  const onChange = (value: string): void => {
    setText(value);
    if (!slideId) return;
    pending.current = { slide: slideId, epoch: env.store.getState().epoch, text: value };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => env.store.getState().flushPending(), NOTES_IDLE_MS);
  };

  return (
    <div className={styles.pane}>
      <Textarea
        className={styles.area}
        resize="none"
        appearance="filled-lighter"
        aria-label="Anotações"
        // W18 (pedido 4 do pipeline): as Anotações do slide não vão para o site publicado (o build tira `notes`)
        placeholder="Clique para adicionar anotações (só você vê: não vão para o site publicado)"
        title="Anotações do autor: só você vê — não vão para o site publicado."
        disabled={!loaded}
        value={text}
        onChange={(_, d) => onChange(d.value)}
        onBlur={() => env.store.getState().flushPending()}
      />
    </div>
  );
}
