/**
 * Formulários de ARQUIVO (E02): Novo projeto, Salvar como, Informações e Tela de Título. Os mesmos
 * componentes aparecem nas páginas do Backstage (Arquivo) e nas janelas abertas por atalho/comando
 * (F12, Jogo › Tela de Título). Informações e Tela de Título mudam o projeto pelos comandos de
 * projeto do E01 (`setProjectInfo`, `setPlayerSettings`) — desfazer como qualquer edição.
 */
import {
  Button,
  Card,
  Checkbox,
  Field,
  Input,
  makeStyles,
  Radio,
  RadioGroup,
  SpinButton,
  Text,
  Textarea,
  tokens,
} from '@fluentui/react-components';
import { useEffect, useMemo, useRef, useState, type FocusEvent, type MouseEvent } from 'react';
import type { Project } from '@vnbobo/format';
import { setPlayerSettings, setProjectInfo } from '../../doc/commands/project.ts';
import { step } from '../../doc/transaction.ts';
import { orderedSlideIds, placeOf } from '../../doc/model.ts';
import { listDevProjects, type DevProjectInfo } from '../../io/dev-source.ts';
import { canPickDirectory, pickDirectory } from '../../io/directory-source.ts';
import { TEMPLATES, projectSlug, type TemplateInfo } from '../../io/templates.ts';
import { ioView } from '../../io/view.ts';
import { useScreenplayStatus } from '../../screenplay/generated.ts';
import { GENERATED_MIGRATING_TEXT } from '../../screenplay/protocol.ts';
import { useEditor, useEditorEnv } from '../env.tsx';
import { hasServer } from '../host.ts';
import { uiConcludeMigration, uiNewProject, uiSaveAs } from './actions.ts';

const useStyles = makeStyles({
  col: { display: 'flex', flexDirection: 'column', gap: '12px', maxWidth: '640px' },
  row: { display: 'flex', gap: '12px', flexWrap: 'wrap' },
  card: { width: '260px', cursor: 'pointer' },
  picked: { outline: `2px solid ${tokens.colorBrandStroke1}` },
  muted: { color: tokens.colorNeutralForeground3 },
  actions: { display: 'flex', gap: '8px', justifyContent: 'flex-end' },
  preview: {
    height: '90px',
    borderRadius: '4px',
    display: 'flex',
    alignItems: 'flex-end',
    padding: '8px',
    boxSizing: 'border-box',
    color: '#FFFFFF',
    fontWeight: tokens.fontWeightSemibold,
  },
});

const PREVIEW: Record<TemplateInfo['id'], string> = {
  'em-branco': 'linear-gradient(#FFFFFF, #F3F3F3)',
  'novela-visual': 'linear-gradient(135deg, #2B2D5C, #7A4F9A)',
};

/**
 * Chegar ao campo (clique ou Tab) SELECIONA o texto todo, como o "Nome do arquivo" do Office: digitar troca o nome
 * sugerido. Antes o clique punha o cursor no fim e o novato ficava com "Minha novelaMinha Novela" (verificador da
 * W7). O `mouseup` do clique que deu o foco desfaria a seleção: ele é segurado (só esse).
 */
export function useSelectAllOnFocus(): {
  onMouseDown: (e: MouseEvent<HTMLInputElement>) => void;
  onFocus: (e: FocusEvent<HTMLInputElement>) => void;
  onMouseUp: (e: MouseEvent<HTMLInputElement>) => void;
} {
  /** O botão apertado agora é o que vai dar o foco ao campo (o clique seguinte, com o foco já nele, põe o cursor). */
  const focusing = useRef(false);
  return {
    onMouseDown: (e) => {
      focusing.current = e.currentTarget.ownerDocument.activeElement !== e.currentTarget;
    },
    onFocus: (e) => e.currentTarget.select(),
    onMouseUp: (e) => {
      if (focusing.current) e.preventDefault();
      focusing.current = false;
    },
  };
}

/** Arquivo › Novo: modelo + nome; cria nos Projetos locais (servidor) ou numa pasta do computador. */
export function NewProjectForm({ onDone, fetcher }: { onDone?: () => void; fetcher?: typeof fetch }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const [template, setTemplate] = useState<TemplateInfo['id']>('novela-visual');
  const [title, setTitle] = useState('Minha novela');
  const [server, setServer] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const selectAll = useSelectAllOnFocus();
  useEffect(() => {
    let alive = true;
    void listDevProjects(fetcher).then((p) => alive && setServer(p.length > 0 || typeof location !== 'undefined'));
    return () => {
      alive = false;
    };
  }, [fetcher]);
  // W20: no editor como site o projeto fica NESTE NAVEGADOR (o padrão) ou numa pasta do computador
  const site = !hasServer();
  const create = async (where: 'server' | 'folder' | 'browser'): Promise<void> => {
    setBusy(true);
    try {
      if (await uiNewProject(env, template, title, where, fetcher)) onDone?.();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={styles.col} data-testid="new-project">
      <div className={styles.row}>
        {TEMPLATES.map((t) => (
          <Card
            key={t.id}
            className={`${styles.card} ${template === t.id ? styles.picked : ''}`}
            onClick={() => setTemplate(t.id)}
            role="radio"
            aria-checked={template === t.id}
            aria-label={t.title}
            data-testid={`template-${t.id}`}
          >
            <div
              className={styles.preview}
              style={{ background: PREVIEW[t.id], color: t.id === 'em-branco' ? '#444' : '#FFF' }}
            >
              {t.title}
            </div>
            <Text size={200} className={styles.muted}>
              {t.description}
            </Text>
          </Card>
        ))}
      </div>
      <Field label="Nome do jogo">
        <Input value={title} onChange={(_, d) => setTitle(d.value)} aria-label="Nome do jogo" {...selectAll} />
      </Field>
      <div className={styles.actions}>
        {canPickDirectory() ? (
          <Button disabled={busy || !title.trim()} onClick={() => void create('folder')} data-testid="create-in-folder">
            {site ? 'Numa pasta do computador…' : 'Criar numa pasta do computador…'}
          </Button>
        ) : null}
        <Button
          appearance="primary"
          disabled={busy || !title.trim() || (!site && server === false)}
          onClick={() => void create(site ? 'browser' : 'server')}
          data-testid="create-project"
        >
          {site ? 'Criar neste navegador' : 'Criar'}
        </Button>
      </div>
      <Text size={200} className={styles.muted}>
        {typeof __VNBOBO_SITE__ !== 'undefined' && __VNBOBO_SITE__ === true
          ? 'Fica guardado neste navegador (Arquivo › Abrir › Projetos neste navegador). Use Exportar projeto (.zip) para ter uma cópia.'
          : server === false
            ? 'Sem o servidor do VNbobo: crie numa pasta do computador.'
            : `Fica nos Projetos locais, na pasta "${projectSlug(title)}".`}
      </Text>
    </div>
  );
}

/** Arquivo › Salvar como (F12): copia a pasta inteira e passa a editar a cópia. */
export function SaveAsForm({ onDone, fetcher }: { onDone?: () => void; fetcher?: typeof fetch }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const current = useEditor((s) => s.doc?.project.id ?? 'projeto');
  const [name, setName] = useState(`${current}-copia`);
  const [taken, setTaken] = useState<DevProjectInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void listDevProjects(fetcher).then((p) => alive && setTaken(p));
    return () => {
      alive = false;
    };
  }, [fetcher]);
  const id = projectSlug(
    name,
    taken.filter((p) => p.root === 'local').map((p) => p.id),
  );
  const site = !hasServer();
  const run = async (where: 'server' | 'folder' | 'browser'): Promise<void> => {
    setBusy(true);
    try {
      let r;
      if (where === 'browser') {
        setProgress('Copiando…');
        r = await uiSaveAs(env, { kind: 'browser', id: projectSlug(name), title: name.trim() });
      } else if (where === 'server') r = await uiSaveAs(env, { kind: 'server', id, ...(fetcher ? { fetcher } : {}) });
      else {
        const handle = await pickDirectory('novelo-salvar-como');
        if (!handle) return;
        setProgress('Copiando…');
        r = await uiSaveAs(env, { kind: 'folder', handle, id: projectSlug(name) });
      }
      if (r.status === 'saved' || r.status === 'nothing') onDone?.();
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };
  return (
    <div className={styles.col} data-testid="save-as">
      <Field
        label="Nome da cópia"
        hint={
          site
            ? 'A cópia leva tudo, inclusive imagens e sons.'
            : `Pasta: ${id} · a cópia leva tudo, inclusive imagens e sons.`
        }
      >
        <Input value={name} onChange={(_, d) => setName(d.value)} aria-label="Nome da cópia" />
      </Field>
      <div className={styles.actions}>
        {canPickDirectory() ? (
          <Button disabled={busy} onClick={() => void run('folder')}>
            Numa pasta do computador…
          </Button>
        ) : null}
        <Button
          appearance="primary"
          disabled={busy || !name.trim()}
          onClick={() => void run(site ? 'browser' : 'server')}
          data-testid="save-as-run"
        >
          {site ? 'Salvar neste navegador' : 'Salvar nos Projetos locais'}
        </Button>
      </div>
      {progress ? <Text size={200}>{progress}</Text> : null}
    </div>
  );
}

const splitAuthors = (s: string): string[] =>
  s
    .split(/[,;\n]/)
    .map((a) => a.trim())
    .filter(Boolean);

/** O que está digitado no formulário de Informações (ainda não aplicado). */
interface InfoValues {
  title: string;
  authors: string;
  version: string;
  description: string;
  speed: number;
  slots: number;
  tap: boolean;
  story: boolean;
}

function infoValuesOf(project: Project | null): InfoValues {
  return {
    title: project?.title ?? '',
    authors: (project?.authors ?? []).join(', '),
    version: project?.version ?? '',
    description: project?.description ?? '',
    speed: project?.player.typewriterSpeed ?? 1,
    slots: project?.player.saveSlots ?? 3,
    tap: project?.player.dialogueTapAdvance ?? true,
    story: project?.player.storyMode ?? false,
  };
}

/**
 * Rascunho do formulário de Informações por JANELA (a chave é o pedido da janela): "Concluir migração"
 * põe a pergunta no topo e só a janela de cima fica montada — a de Informações sai da árvore e volta
 * remontada; sem isto, o que a pessoa digitou voltava aos valores do documento (medido no Edge).
 */
const infoDrafts = new WeakMap<object, InfoValues>();

/**
 * Arquivo › Informações: título, autores, versão, descrição, configurações do jogador, estado.
 * `draftKey`: o que foi digitado sobrevive à janela sair da árvore e voltar (ver `infoDrafts`).
 */
export function InfoForm({ onDone, draftKey }: { onDone?: () => void; draftKey?: object }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const project = useEditor((s) => s.doc?.project ?? null);
  const label = useEditor((s) => s.sourceLabel);
  const io = useEditor((s) => ioView(s));
  // F8.03c (pedido 2): o projeto GERADO do roteiro tem o seu próprio texto de "em migração"
  const generated = !!useScreenplayStatus()?.generated;
  const [values, setValues] = useState<InfoValues>(
    () => (draftKey ? infoDrafts.get(draftKey) : undefined) ?? infoValuesOf(project),
  );
  useEffect(() => {
    if (draftKey) infoDrafts.set(draftKey, values);
  }, [draftKey, values]);
  const field =
    <K extends keyof InfoValues>(key: K) =>
    (value: InfoValues[K]): void =>
      setValues((v) => ({ ...v, [key]: value }));
  const { title, authors, version, description, speed, slots, tap, story } = values;
  const setTitle = field('title');
  const setAuthors = field('authors');
  const setVersion = field('version');
  const setDescription = field('description');
  const setSpeed = field('speed');
  const setSlots = field('slots');
  const setTap = field('tap');
  const setStory = field('story');
  if (!project) return null;
  const apply = (): void => {
    // UMA entrada na história (um Ctrl+Z desfaz o formulário inteiro); recusado (título vazio,
    // valor fora da faixa) = a mensagem vai para a barra e o formulário fica aberto
    const before = env.store.getState().messages.at(-1);
    const ok = env.store.getState().dispatchBatch('Informações do projeto', [
      step(setProjectInfo, { title, authors: splitAuthors(authors), version, description }),
      step(setPlayerSettings, {
        typewriterSpeed: speed,
        saveSlots: slots,
        dialogueTapAdvance: tap,
        storyMode: story,
      }),
    ]);
    if (ok || env.store.getState().messages.at(-1) === before) onDone?.();
  };
  return (
    <div className={styles.col} data-testid="project-info">
      <Field label="Título">
        <Input value={title} onChange={(_, d) => setTitle(d.value)} aria-label="Título" />
      </Field>
      <Field label="Autores" hint="Separados por vírgula.">
        <Input value={authors} onChange={(_, d) => setAuthors(d.value)} aria-label="Autores" />
      </Field>
      <div className={styles.row}>
        <Field label="Versão">
          <Input value={version} onChange={(_, d) => setVersion(d.value)} aria-label="Versão" />
        </Field>
      </div>
      <Field label="Descrição (prévia do link)">
        <Textarea value={description} onChange={(_, d) => setDescription(d.value)} aria-label="Descrição" />
      </Field>
      <Text weight="semibold">Jogador</Text>
      <div className={styles.row}>
        <Field label="Velocidade do texto">
          <SpinButton
            value={speed}
            min={0.25}
            max={4}
            step={0.25}
            onChange={(_, d) => setSpeed(Number(d.value ?? d.displayValue) || speed)}
            aria-label="Velocidade do texto"
          />
        </Field>
        <Field label="Slots de save">
          <SpinButton
            value={slots}
            min={0}
            max={9}
            onChange={(_, d) => setSlots(Number(d.value ?? d.displayValue) || 0)}
            aria-label="Slots de save"
          />
        </Field>
      </div>
      <Checkbox checked={tap} onChange={(_, d) => setTap(!!d.checked)} label="Tocar na tela avança a fala" />
      <Checkbox
        checked={story}
        onChange={(_, d) => setStory(!!d.checked)}
        label="Modo história (minigames podem ser pulados)"
      />
      <Text size={200} className={styles.muted}>
        {label ? `Local: ${label}. ` : ''}
        {io.migrating && generated
          ? GENERATED_MIGRATING_TEXT
          : io.migrating
            ? 'Projeto importado "em migração": as correções sobrevivem a uma nova importação; slides novos ou excluídos pedem "Concluir migração".'
            : 'Projeto do editor.'}
      </Text>
      <div className={styles.actions}>
        {io.migrating ? <Button onClick={() => void uiConcludeMigration(env)}>Concluir migração</Button> : null}
        <Button appearance="primary" onClick={apply} data-testid="info-ok">
          OK
        </Button>
      </div>
    </div>
  );
}

/** Jogo › Tela de Título: o título e a capa (a tela é a NATIVA do jogador até `Project.titleSlide`). */
export function TitleScreenForm({ onDone }: { onDone?: () => void }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const project = useEditor((s) => s.doc?.project ?? null);
  const current = useEditor((s) => s.selection.slide);
  const [title, setTitle] = useState(project?.title ?? '');
  const [cover, setCover] = useState<string>(project?.cover?.slide ?? '');
  const slides = useMemo(() => (project ? orderedSlideIds(project).slice(0, 200) : []), [project]);
  if (!project) return null;
  const label = (id: string): string => {
    const p = placeOf(project, id);
    return p ? `${project.chapters[p.ci]?.title ?? p.chapter} — slide ${p.number}` : id;
  };
  const apply = (): void => {
    env.store.getState().dispatch(setProjectInfo, { title, cover: cover ? { slide: cover } : null });
    onDone?.();
  };
  return (
    <div className={styles.col} data-testid="title-screen">
      <Text className={styles.muted} size={200}>
        A tela de título do jogo mostra o título e os botões Continuar, Novo jogo, Capítulos e Carregar. A capa é a
        imagem da prévia do link.
      </Text>
      <Field label="Título do jogo">
        <Input value={title} onChange={(_, d) => setTitle(d.value)} aria-label="Título do jogo" />
      </Field>
      <Field label="Capa (prévia do link)">
        <RadioGroup
          value={cover ? 'slide' : 'auto'}
          onChange={(_, d) => setCover(d.value === 'slide' ? (current ?? slides[0] ?? '') : '')}
        >
          <Radio value="auto" label="Escolher sozinho (a primeira imagem do jogo)" />
          <Radio value="slide" label={`Um slide${cover ? `: ${label(cover)}` : ''}`} />
        </RadioGroup>
      </Field>
      <div className={styles.actions}>
        <Button appearance="primary" onClick={apply} data-testid="title-ok">
          OK
        </Button>
      </div>
    </div>
  );
}
