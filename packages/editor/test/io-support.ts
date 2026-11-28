/**
 * Apoio dos testes de PERSISTÊNCIA (E02): variantes SINTÉTICAS da fixture `minimal` (nunca conteúdo
 * real dos jogos) e fontes de projeto sobre o mesmo mapa de arquivos.
 */
import { serializeDocument, type Project, type SectionFile } from '@vnbobo/format';
import type { ProjectFs } from '../src/io/fs.ts';
import { createMemorySource } from '../src/io/memory-source.ts';
import type { ProjectSource } from '../src/io/source.ts';
import { fixtureProject } from './support.ts';

/** A fixture com DUAS seções (main = s256, s257; fim = s258 oculto, s259), em bytes canônicos. */
export function twoSectionFiles(extra: (p: Project) => void = () => undefined): Record<string, string> {
  const { project, sections } = fixtureProject();
  const all = sections[0]!.slides;
  const main: SectionFile = { format: 'novelo/1', chapter: 'demo', section: 'main', slides: all.slice(0, 2) };
  const fim: SectionFile = { format: 'novelo/1', chapter: 'demo', section: 'fim', slides: all.slice(2) };
  project.chapters[0]!.sections = [
    { id: 'main', title: 'Principal', file: 'chapters/demo/main.json', slides: main.slides.map((s) => s.id) },
    {
      id: 'fim',
      title: 'Fim',
      file: 'chapters/demo/fim.json',
      slides: fim.slides.map((s) => s.id),
      hidden: fim.slides.filter((s) => s.hidden).map((s) => s.id),
    },
  ];
  extra(project);
  return {
    'project.json': serializeDocument(project),
    'chapters/demo/main.json': serializeDocument(main),
    'chapters/demo/fim.json': serializeDocument(fim),
  };
}

/**
 * Fonte "pasta" (kind `directory`) sobre um `ProjectFs` — o mesmo caminho de leitura/gravação da
 * pasta do computador, sem o navegador.
 */
export function fsSource(fs: ProjectFs, key = 'teste', kind: ProjectSource['kind'] = 'directory'): ProjectSource {
  const dec = new TextDecoder();
  return {
    kind,
    key: `test:${key}`,
    label: key,
    async readJson(path) {
      const d = await fs.read(path);
      if (!d) throw new Error(`Arquivo não encontrado: ${path}`);
      return JSON.parse(dec.decode(d)) as unknown;
    },
    imageUrl: (ref) => `test://${ref.asset}`,
    mediaUrl: (a) => `test://${a}`,
    fontCssUrl: () => null,
    fs,
    writer: null,
  };
}

/** Fonte em memória sobre `files` (o mesmo objeto: o "disco" que o teste confere). */
export function memSource(files: Record<string, string>, key = 'mem'): ReturnType<typeof createMemorySource> {
  return createMemorySource({ key, label: key, files });
}

/** Espera os microtasks/timers pendentes. */
export const tick = (ms = 0): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** `ProjectFs` sobre uma pasta do DISCO (só nos testes; no app é o servidor ou a FS Access). */
export async function diskFs(dir: string): Promise<ProjectFs> {
  const fsp = await import('node:fs/promises');
  const { join } = await import('node:path');
  const p = (rel: string): string => join(dir, ...rel.split('/'));
  return {
    async read(rel) {
      try {
        return new Uint8Array(await fsp.readFile(p(rel)));
      } catch {
        return null;
      }
    },
    async write(rel, data) {
      await fsp.mkdir(join(p(rel), '..'), { recursive: true });
      await fsp.writeFile(p(rel), data);
    },
    async move(a, b) {
      await fsp.rename(p(a), p(b));
    },
    async remove(rel) {
      await fsp.rm(p(rel), { force: true });
    },
  };
}
