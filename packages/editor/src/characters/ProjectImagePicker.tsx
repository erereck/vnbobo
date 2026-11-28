/**
 * **Usar imagem do projeto** (dono: V04 — PLANO_F5 V04): escolher uma imagem que JÁ está no projeto (os
 * retratos e sprites de um jogo importado) para uma célula do personagem — nenhum arquivo é importado. As
 * imagens do slide ATUAL vêm primeiro (quem está numa fala acha o retrato dela ali); filtro pelo nome do
 * arquivo; miniaturas preguiçosas (o SUB tem centenas).
 *
 * W19 (autor-05): com `importable`, **Do computador…** traz um arquivo para o projeto ali mesmo (Adicionar mídia — um
 * desfazer) e o escolhe — o "Imagem do item…" do Inventário num projeto novo só listava "Nenhuma imagem." e o OK
 * ficava desabilitado (era preciso cancelar, perdendo os itens digitados, e inserir a imagem num slide).
 */
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Input,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { ArrowUploadRegular } from '@fluentui/react-icons/svg/arrow-upload';
import type { AssetId } from '@vnbobo/format';
import { useMemo, useState } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { addAssets } from '../doc/commands/assets.ts';
import { objectImage } from '../doc/commands/characters.ts';
import { walkObjects } from '../doc/slide-view.ts';
import { dispatchWithMedia, IMAGE_ACCEPT, pickFiles, readMediaFile } from '../insert/files.ts';
import { imageSrc } from './state.ts';

const useStyles = makeStyles({
  surface: { width: '760px', maxWidth: 'calc(100vw - 32px)' },
  group: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3, margin: '8px 0 4px' },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))',
    gap: '6px',
  },
  scroll: { maxHeight: '56vh', overflowY: 'auto', paddingRight: '4px' },
  item: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '2px',
    padding: '4px',
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground1,
    cursor: 'pointer',
    minHeight: '44px',
    fontSize: tokens.fontSizeBase100,
    ':hover': { backgroundColor: tokens.colorNeutralBackground1Hover },
  },
  img: { width: '88px', height: '72px', objectFit: 'contain' },
  name: { maxWidth: '96px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  muted: { color: tokens.colorNeutralForeground3 },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
});

export interface ProjectImagePickerProps {
  /** Título ("Imagem de Ana — ep2 · bravo"). */
  title: string;
  onPick(asset: AssetId): void;
  onClose(): void;
  /** W19 (autor-05): mostra **Do computador…** (o arquivo entra no projeto e é escolhido). */
  importable?: boolean;
}

export function ProjectImagePicker({ title, onPick, onClose, importable }: ProjectImagePickerProps) {
  const env = useEditorEnv();
  const styles = useStyles();
  const assets = useEditor((s) => s.doc?.project.assets);
  const doc = useEditor((s) => s.doc);
  const slide = useEditor((s) => s.selection.slide);
  const [filter, setFilter] = useState('');
  const images = useMemo(
    () =>
      Object.entries(assets ?? {})
        .filter(([, a]) => a.kind === 'image')
        .map(([id, a]) => ({ id, name: a.originalName ?? id, w: a.w, h: a.h }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true })),
    [assets],
  );
  const here = useMemo(() => {
    const out = new Set<string>();
    if (doc && slide && doc.slides[slide]) {
      walkObjects(doc, slide, (o) => {
        const a = objectImage(o);
        if (a) out.add(a);
      });
    }
    return out;
  }, [doc, slide]);
  const importFile = async (): Promise<void> => {
    const [file] = await pickFiles(IMAGE_ACCEPT, false);
    if (!file) return;
    try {
      const m = await readMediaFile(file, 'image');
      dispatchWithMedia(env, [m], addAssets, { entries: { [m.id]: m.entry } });
      // mesmo hash = o mesmo arquivo que já estava: escolhe o que está no projeto
      if (env.store.getState().doc?.project.assets[m.id]) onPick(m.id);
    } catch (e) {
      env.store.getState().notify('error', e instanceof Error ? e.message : String(e));
    }
  };
  const q = filter.trim().toLowerCase();
  const match = images.filter((i) => !q || i.name.toLowerCase().includes(q) || i.id.includes(q));
  const first = match.filter((i) => here.has(i.id));
  const rest = match.filter((i) => !here.has(i.id));
  const tile = (i: (typeof images)[number]) => {
    const src = imageSrc(env, i.id, 88);
    return (
      <button
        key={i.id}
        type="button"
        className={styles.item}
        data-project-image={i.id}
        aria-label={`${i.name}${i.w && i.h ? ` (${i.w} × ${i.h})` : ''}`}
        onClick={() => onPick(i.id)}
      >
        {src ? <img className={styles.img} src={src} alt="" loading="lazy" draggable={false} /> : null}
        <span className={styles.name}>{i.name}</span>
        {i.w && i.h ? <span className={styles.muted}>{`${i.w} × ${i.h}`}</span> : null}
      </button>
    );
  };
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : onClose())}>
      <DialogSurface className={styles.surface} aria-label="Usar imagem do projeto" data-testid="project-image-picker">
        <DialogBody>
          <DialogTitle>{title}</DialogTitle>
          <DialogContent>
            <Input
              className={styles.coarse}
              placeholder="Filtrar pelo nome do arquivo"
              aria-label="Filtrar imagens"
              value={filter}
              onChange={(_, d) => setFilter(d.value)}
            />
            <div className={styles.scroll}>
              {first.length ? (
                <>
                  <div className={styles.group}>Neste slide</div>
                  <div className={styles.grid}>{first.map(tile)}</div>
                </>
              ) : null}
              <div className={styles.group}>{first.length ? 'Todas as outras' : 'Imagens do projeto'}</div>
              {rest.length ? (
                <div className={styles.grid}>{rest.map(tile)}</div>
              ) : (
                <span className={styles.muted}>
                  {importable ? 'Nenhuma imagem no projeto ainda: use "Do computador…".' : 'Nenhuma imagem.'}
                </span>
              )}
            </div>
          </DialogContent>
          <DialogActions>
            {importable ? (
              <Button
                className={styles.coarse}
                appearance="primary"
                icon={<ArrowUploadRegular />}
                data-testid="project-image-import"
                onClick={() => void importFile()}
              >
                Do computador…
              </Button>
            ) : null}
            <Button className={styles.coarse} onClick={onClose}>
              Cancelar
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
