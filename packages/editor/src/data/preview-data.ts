/**
 * A prévia (F5) já joga com as tabelas EM MEMÓRIA (`EditorDoc.data`) ou ainda lê os Dados do disco? (F6, L05 (d)).
 * A fonte de slides da prévia (`preview/doc-source.ts`, da L01) lê as tabelas pela fonte do projeto; enquanto o
 * pedido de ler `doc.data` primeiro não for aplicado, uma mudança não gravada nos Dados não aparece na prévia — a
 * janela Dados avisa ("salve para ver na prévia"). A pergunta é feita à PRÓPRIA fonte da prévia (um projeto de uma
 * tabela só, sem disco): quando o pedido entrar, o aviso some sozinho.
 */
import type { Project } from '@vnbobo/format';
import type { EditorDoc } from '../doc/model.ts';
import { createDocSlideSource } from '../preview/doc-source.ts';

let answer: Promise<boolean> | null = null;

/** A prévia joga com as tabelas não gravadas? (perguntado uma vez por sessão). */
export function previewUsesDocData(): Promise<boolean> {
  answer ??= (async () => {
    try {
      const project = {
        format: 'novelo/1',
        id: 'probe',
        title: 'probe',
        chapters: [],
        tables: [{ id: 'probe', file: 'data/probe.json' }],
        tracks: [],
        characters: [],
        layouts: [],
        variables: [],
        assets: {},
      } as unknown as Project;
      const doc = { project, slides: {}, loaded: {}, data: { probe: 42 }, files: {} } as unknown as EditorDoc;
      return (await createDocSlideSource(doc, null).table('probe')) === 42;
    } catch {
      return false;
    }
  })();
  return answer;
}
