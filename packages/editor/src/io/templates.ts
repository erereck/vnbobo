/**
 * Modelos do "Novo projeto" (`packages/editor/templates/`, SINTÉTICOS e MIT — `templates/generate.ts`),
 * embutidos no build: "Em branco" e "Novela visual" (docs/EDITOR.md §12.0 item 4).
 */
import {
  forEachObject,
  newUlid,
  serializeDocument,
  slugify,
  uniqueSlug,
  type Project,
  type SectionFile,
} from '@vnbobo/format';
import { EDITOR_META_FILE, type EditorMeta } from './migration.ts';

const RAW = import.meta.glob<string>('../../templates/*/**/*.json', { eager: true, query: '?raw', import: 'default' });

export interface TemplateInfo {
  id: 'em-branco' | 'novela-visual';
  title: string;
  description: string;
}

export const TEMPLATES: readonly TemplateInfo[] = [
  { id: 'em-branco', title: 'Em branco', description: 'Um capítulo com um slide vazio.' },
  {
    id: 'novela-visual',
    title: 'Novela visual',
    description: 'Abertura, falas prontas (caixa, nome, ▶ e texto letra a letra), uma escolha e dois personagens.',
  },
];

/** Arquivos do modelo (caminho relativo → texto). */
export function templateFiles(id: TemplateInfo['id']): Record<string, string> {
  const prefix = `../../templates/${id}/`;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(RAW)) if (k.startsWith(prefix)) out[k.slice(prefix.length)] = v;
  if (!out['project.json']) throw new Error(`Modelo inexistente: ${id}`);
  return out;
}

/** Nome de pasta (slug) livre a partir do título. */
export function projectSlug(title: string, taken: Iterable<string> = []): string {
  // `slugify` devolve "x" quando não sobra letra nem número ("!!!", só espaços): aqui vira "projeto"
  const slug = slugify(title);
  return uniqueSlug(slug === 'x' && !/x/i.test(title) ? 'projeto' : slug, new Set(taken));
}

export interface NewProjectOptions {
  /** Título do jogo (Arquivo › Informações). */
  title: string;
  /** Nome da pasta/ID do projeto (slug). */
  id: string;
  newUlid?: () => string;
}

/**
 * Os arquivos de um projeto NOVO a partir de um modelo: `project.json` com o ID e o título, as
 * seções e o `editor.json` (`owned` — projeto do editor, nunca "em migração").
 */
export function newProjectFiles(template: TemplateInfo['id'], opts: NewProjectOptions): Record<string, string> {
  const files = templateFiles(template);
  const project = JSON.parse(files['project.json'] as string) as Project;
  const placeholder = project.title;
  project.id = opts.id;
  project.title = opts.title.trim() || project.title;
  files['project.json'] = serializeDocument(project);
  for (const [path, text] of Object.entries(files)) {
    if (!path.startsWith('chapters/')) continue;
    const section = JSON.parse(text) as SectionFile;
    // o título desenhado na abertura do modelo acompanha o nome do jogo
    for (const slide of section.slides)
      forEachObject(slide.objects, (o) => {
        for (const p of (o.kind === 'shape' && o.text?.paragraphs) || [])
          for (const r of p.runs) if (r.text === placeholder) r.text = project.title;
      });
    // bytes CANÔNICOS (no repositório os modelos estão formatados pelo Prettier)
    files[path] = serializeDocument(section);
  }
  const meta: EditorMeta = {
    editedBy: 'novelo-editor',
    version: 1,
    uid: (opts.newUlid ?? (() => newUlid()))(),
    state: 'owned',
  };
  files[EDITOR_META_FILE] = serializeDocument(meta);
  return files;
}
