/**
 * `SlideSource` da prévia F5 (E12; docs/EDITOR.md §9): os slides vêm do DOCUMENTO EM MEMÓRIA — o
 * que está na tela do editor, inclusive o que ainda não foi gravado; nada é gravado nem copiado para
 * jogar. Seção ainda não carregada (o SUB hidrata 19 seções em segundo plano; F5 logo depois de
 * abrir) é lida da fonte do projeto, como a abertura leria: ela não tem edição nenhuma ainda. Tabelas
 * de dados (`project.tables`): a tabela LIDA no documento (`EditorDoc.data` — com o que ainda não foi gravado e as
 * tabelas novas; F6, L05 (d), W13 onda 1) vence o disco; a que o editor ainda não leu vem da fonte.
 *
 * F5 (V02; W9, pedido 3 da P01): a fonte de dentro entrega os slides CRUS (do documento ou da seção
 * lida) e o invólucro do runtime (`resolvingSlideSource`, o MESMO código do player) resolve — com o
 * `resolved` (a fala no evento de slide, `Game.resolved`: histórico e Auto da P02 na prévia) e, numa
 * cadeia que não fecha (base que falta, ciclo, profundidade), o `InheritanceError` chega ao jogo (o
 * aviso "Não foi possível carregar"), em vez de mostrar só os objetos próprios. O palco é o MESMO do
 * editor (o mesmo resolvedor do formato sobre o mesmo cru); slide sem F5 = a MESMA referência do
 * documento. Cada base que falta (`inheritanceChain().missing`) busca a seção dela. A leitura aceita os
 * campos da F5 e da F6 (`ENGINE_ACCEPT`): quem lê aqui resolve e joga.
 *
 * O documento é o INSTANTÂNEO de quando a prévia abriu: com a prévia aberta o documento não muda
 * (os atalhos só valem no escopo `preview` e a sobreposição cobre a janela).
 *
 * PURO (sem DOM): testável no Node.
 */
import { assertValidSectionFile, ENGINE_ACCEPT, type Slide, type SlideId } from '@vnbobo/format';
import { resolvingSlideSource, type ResolvingSlideSource, type SlideSource } from '@vnbobo/runtime';
import { findSection, placeOf, type EditorDoc } from '../doc/model.ts';

/** Lê e faz `JSON.parse` de um arquivo do projeto (`ProjectSource.readJson`). */
export type ReadJson = (path: string) => Promise<unknown>;

export interface DocSlideSource extends ResolvingSlideSource {
  /** Arquivos lidos da fonte (seções não carregadas e tabelas) — diagnóstico/testes. */
  readonly reads: readonly string[];
}

export function createDocSlideSource(doc: EditorDoc, read: ReadJson | null): DocSlideSource {
  const sections = new Map<string, Promise<Map<SlideId, Slide>>>();
  const tables = new Map<string, Promise<unknown>>();
  const reads: string[] = [];

  const sectionOf = (file: string): Promise<Map<SlideId, Slide>> => {
    let p = sections.get(file);
    if (!p) {
      if (!read) return Promise.reject(new Error(`seção ainda não carregada: ${file}`));
      reads.push(file);
      p = read(file).then((json) => {
        // F6 (L01): quem lê aqui joga o que a engine joga (`ENGINE_ACCEPT`)
        const slides = assertValidSectionFile(json, ENGINE_ACCEPT).slides;
        return new Map(slides.map((s) => [s.id, s]));
      });
      sections.set(file, p);
      p.catch(() => {
        if (sections.get(file) === p) sections.delete(file);
      });
    }
    return p;
  };

  const fileOf = (id: SlideId): string => {
    const place = placeOf(doc.project, id);
    const sec = place ? findSection(doc.project, place.chapter, place.section) : null;
    if (!sec) throw new Error(`slide fora do projeto: ${id}`);
    return sec.file;
  };

  /** Os slides CRUS: o do documento (com as edições não gravadas) ou o da seção lida da fonte. */
  const raw: SlideSource = {
    async get(id) {
      const s = doc.slides[id];
      if (s) return s;
      const file = fileOf(id);
      const got = (await sectionOf(file)).get(id);
      if (!got) throw new Error(`slide ${id} ausente em ${file}`);
      return got;
    },
    async prefetch(ids) {
      await Promise.all(
        ids.map(async (id) => {
          try {
            if (!doc.slides[id]) await sectionOf(fileOf(id));
          } catch {
            // fora do projeto ou leitura que falhou: ignora (o `get` avisa quando for o caso)
          }
        }),
      );
    },
    table(id) {
      // F6 (L05 d): a tabela LIDA no documento (com o que ainda não foi gravado e as tabelas novas) vence o disco
      if (id in doc.data) return Promise.resolve(doc.data[id]);
      let p = tables.get(id);
      if (!p) {
        const def = doc.project.tables.find((t) => t.id === id);
        if (!def) return Promise.reject(new Error(`tabela inexistente: ${id}`));
        if (!read) return Promise.reject(new Error(`tabela sem fonte: ${id}`));
        reads.push(def.file);
        p = read(def.file);
        tables.set(id, p);
        p.catch(() => {
          if (tables.get(id) === p) tables.delete(id);
        });
      }
      return p;
    },
  };

  return Object.assign(resolvingSlideSource(raw, doc.project), { reads });
}
