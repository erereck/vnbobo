// @vitest-environment node
/**
 * F6 — L05 (d): "mudar um preço na tabela da loja com a prévia aberta → a loja da prévia mostra o preço novo sem
 * gravar (fonte em memória)". A fonte de slides da prévia é da L01 (`src/preview/doc-source.ts`) e hoje lê as tabelas
 * do DISCO: a mudança não salva não aparece, e uma tabela NOVA ainda não salva dá 404. PEDIDO à L01 (seção L05 do
 * CONTRACT do editor) com o trecho exato; enquanto isso a janela Dados avisa ("a prévia ainda joga com os Dados
 * SALVOS") — `previewUsesDocData` pergunta à própria fonte. Este arquivo prova o aviso hoje e, assim que o pedido
 * entrar, o comportamento pedido (o 2º caso deixa de ser pulado sozinho).
 */
import type { Project } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { previewUsesDocData } from '../src/data/preview-data.ts';
import { runCommand } from '../src/doc/command.ts';
import { setCells, createTable } from '../src/doc/commands/data.ts';
import { createDoc, hydrateData } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { createDocSlideSource } from '../src/preview/doc-source.ts';
import { syntheticProject } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

const live = await previewUsesDocData();

function lojaDoc() {
  const { project, sections } = syntheticProject();
  project.tables = [{ id: 'loja', file: 'data/loja.json', key: 'name' }];
  return hydrateData(createDoc(project as Project, sections), { loja: [{ name: 'Maçã', price: 500 }] });
}
const ctx = () => ({ selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 });

describe('a prévia e as tabelas em memória (L05 d)', () => {
  it('a pergunta à fonte da prévia responde (o aviso da janela Dados depende dela)', () => {
    expect(typeof live).toBe('boolean');
    console.log(
      `[L05] a prévia joga com as tabelas em memória? ${live ? 'SIM (pedido à L01 aplicado)' : 'NÃO — pedido à L01 pendente; a janela Dados avisa'}`,
    );
  });

  it.skipIf(!live)(
    'com o pedido: o preço novo NÃO SALVO e a tabela nova chegam à prévia (sem ler o disco)',
    async () => {
      let doc = lojaDoc();
      doc = runCommand(doc, setCells, { table: 'loja', cells: [{ row: 0, column: 'price', value: 777 }] }, ctx()).doc;
      doc = runCommand(doc, createTable, { id: 'nova', value: { a: { b: 1 } } }, ctx()).doc;
      const reads: string[] = [];
      const src = createDocSlideSource(doc, async (path) => {
        reads.push(path);
        throw new Error(`não devia ler ${path}`);
      });
      expect(await src.table('loja')).toEqual([{ name: 'Maçã', price: 777 }]);
      expect(await src.table('nova')).toEqual({ a: { b: 1 } });
      expect(reads.filter((r) => r.startsWith('data/'))).toEqual([]);
    },
  );
});
