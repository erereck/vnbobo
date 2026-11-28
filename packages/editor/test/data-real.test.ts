// @vitest-environment node
/**
 * F6 — L05 (a) e (e) com o SUB TESTE() de VERDADE (cópia em pasta temporária; `skipIf` sem `local/`): as 4 tabelas
 * vindas dos `.lab` abrem com as contagens certas (66 × 4, 17 × 3, 5 × 2, 10 × 1) e, sem edição, ficam byte a byte
 * iguais (a gravação canônica reproduz o arquivo; nada a gravar); as 11 variáveis aparecem com os usos = os do
 * percurso da L00 MAIS os dos minigames da engine que as leem pela configuração (correção final: Vida, maze_keys e
 * maze_used tinham 0 e "podiam ser excluídas"); renomear a tabela da loja troca os usos literais (a config da loja E o
 * padrão do deck) numa entrada. Nenhum dado do jogo vai para o repositório: só números no log.
 */
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  forEachExprSite,
  freeIdentifiers,
  parseTemplate,
  serializeDocument,
  tryParseExpr,
  type ExprSite,
  type JsonValue,
  type Project,
  type SectionFile,
} from '@vnbobo/format';
import { afterAll, describe, expect, it } from 'vitest';
import { refCatalog, tableSize, tableView } from '../src/data/model.ts';
import { tableUses } from '../src/data/uses.ts';
import { runCommand } from '../src/doc/command.ts';
import { moduleVarUses } from '../src/data/module-vars.ts';
import { renameTable, setCells } from '../src/doc/commands/data.ts';
import {
  deleteVariable,
  renameVariable,
  usePlace,
  variableUseCounts,
  variableUses,
} from '../src/doc/commands/variables.ts';
import { changedSince, createDoc, hydrateData, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { LOCAL_PROJECTS, seqUlid } from './support.ts';

const SUB = join(LOCAL_PROJECTS, 'subteste');
const has = existsSync(join(SUB, 'project.json')) && existsSync(join(SUB, 'data'));
const tmp = has ? mkdtempSync(join(tmpdir(), 'vnbobo-l05-sub-')) : '';
afterAll(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

/** Cópia dos JSON (o importador de outro agente pode regravar `local/projects` no meio). */
function subDoc(): { doc: EditorDoc; files: Record<string, string> } {
  const dir = join(tmp, 'sub');
  if (!existsSync(dir)) {
    for (const name of ['project.json', 'chapters', 'data'])
      cpSync(join(SUB, name), join(dir, name), { recursive: true });
  }
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const sections: SectionFile[] = [];
  for (const ch of project.chapters)
    for (const s of ch.sections) sections.push(JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile);
  const files: Record<string, string> = {};
  const data: Record<string, JsonValue> = {};
  for (const t of project.tables) {
    files[t.id] = readFileSync(join(dir, t.file), 'utf8');
    data[t.id] = JSON.parse(files[t.id]!) as JsonValue;
  }
  return { doc: hydrateData(createDoc(project, sections), data), files };
}

const ctx = () => ({ selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 });

describe.skipIf(!has)('SUB TESTE() de verdade (cópia)', () => {
  it('(a) as 4 tabelas: contagens do censo, gravação canônica = o arquivo, nada a gravar sem edição', () => {
    const { doc, files } = subDoc();
    const sizes: Record<string, string> = {};
    for (const t of doc.project.tables) {
      const v = tableView(t, doc.data[t.id], refCatalog(doc.project));
      expect(v.problem).toBeUndefined();
      const s = tableSize(v);
      sizes[t.id] = `${s.rows} × ${s.fields} (${v.shape}${v.keyField ? `, chave ${v.keyField}` : ''})`;
      // byte a byte: o que a gravação escreveria = o arquivo de hoje
      expect(serializeDocument(doc.data[t.id])).toBe(files[t.id]);
    }
    console.log(`[L05] SUB — tabelas: ${JSON.stringify(sizes)}`);
    expect(Object.fromEntries(Object.entries(sizes).map(([k, v]) => [k, v.split(' (')[0]]))).toEqual({
      cartas: '66 × 4',
      inimigos: '17 × 3',
      loja: '5 × 2',
      tipos: '10 × 1',
    });
    // as colunas de imagem são reconhecidas (miniaturas na grade) sem `columns` no arquivo
    const cartas = tableView(doc.project.tables[0]!, doc.data['cartas'], refCatalog(doc.project));
    expect(cartas.columns.find((c) => c.name === 'image')?.type).toBe('asset');
    // editar e desfazer = nada a gravar (a mesma referência volta)
    const r = runCommand(doc, setCells, { table: 'loja', cells: [{ row: 0, column: 'price', value: 1 }] }, ctx());
    expect(changedSince(doc, r.doc).data).toEqual(['loja']);
    expect(changedSince(doc, doc).data).toBeUndefined();
  });

  it('(a) as 11 variáveis com os usos = os do percurso da L00 (forEachExprSite) + os dos minigames da engine', () => {
    const { doc } = subDoc();
    expect(doc.project.variables).toHaveLength(11);
    const t0 = performance.now();
    const counts = variableUseCounts(doc);
    const cold = performance.now() - t0;
    const t1 = performance.now();
    variableUseCounts(doc);
    const warm = performance.now() - t1;
    // contagem independente: o analisador do formato sobre o mesmo percurso, agrupada como a grade mostra
    const names = new Set(doc.project.variables.map((v) => v.name));
    const independent = new Map<string, Set<string>>([...names].map((n) => [n, new Set<string>()]));
    const visit = (holder: string) => (src: string, kind: 'expr' | 'template' | 'varName', site: ExprSite) => {
      if (site.copy || site.access === 'definition' || site.access === 'alias') return;
      const exprs =
        kind === 'varName'
          ? null
          : kind === 'expr'
            ? [src]
            : (() => {
                try {
                  return parseTemplate(src).flatMap((p) => ('source' in p ? [p.source] : []));
                } catch {
                  return [];
                }
              })();
      const ids =
        exprs === null
          ? [src]
          : exprs.flatMap((e) => {
              const r = tryParseExpr(e);
              return r.ok ? freeIdentifiers(r.ast) : [];
            });
      for (const id of ids)
        independent
          .get(id)
          ?.add(
            `${holder} ${site.layoutId ?? site.chapterId ?? ''} ${site.objectId ?? ''} ${usePlace(site.where)}${site.where === 'saveFixups.variable' ? Math.random() : ''}`,
          );
    };
    forEachExprSite({ ...doc.project, variables: [] }, visit(''));
    for (const s of Object.values(doc.slides)) forEachExprSite(s, visit(s.id));
    // os minigames da engine que leem a variável pelo nome da configuração (escrito ou PADRÃO) — contagem própria
    const byModules = new Map<string, number>();
    for (const u of moduleVarUses(doc.project)) byModules.set(u.variable, (byModules.get(u.variable) ?? 0) + 1);
    const table: Record<string, string> = {};
    for (const v of doc.project.variables) {
      const exprs = independent.get(v.name)!.size;
      const mods = byModules.get(v.name) ?? 0;
      table[v.name] = mods ? `${exprs}+${mods}` : String(exprs);
      expect([v.name, counts.get(v.name)]).toEqual([v.name, exprs + mods]);
      expect(variableUses(doc, v.name)).toHaveLength(counts.get(v.name)!);
    }
    // o percurso de expressões = o da L00 (os números do critério (a)); o "+N" são os minigames
    expect(table).toEqual({
      Dinheiro: '21+2',
      Vida: '0+1',
      CasaAbandonada: '2',
      cards: '10+3',
      ep3_TextBox1: '2',
      ep3_TextBox2: '3',
      maze_spawn: '1+1',
      maze_keys: '0+1',
      maze_used: '0+1',
      maze_return: '23+1',
      maze_dest: '38',
    });
    console.log(
      `[L05] SUB — usos por variável (expressões+minigames): ${JSON.stringify(table)}; contar (2.473 slides): frio ` +
        `${cold.toFixed(0)} ms, com memória ${warm.toFixed(1)} ms`,
    );
  });

  it('as variáveis dos minigames: excluir Vida/maze_keys é recusado; renomear Dinheiro troca a config da Loja e do Deck', () => {
    const { doc } = subDoc();
    for (const name of ['Vida', 'maze_keys', 'maze_used']) {
      let refused = '';
      try {
        runCommand(doc, deleteVariable, { name }, ctx());
      } catch (e) {
        refused = (e as Error).message;
      }
      expect([name, refused]).toEqual([name, expect.stringMatching(/configuração do minigame/)]);
    }
    const r = runCommand(doc, renameVariable, { from: 'Dinheiro', to: 'Moedas' }, ctx());
    const shop = r.doc.project.modules!.find((m) => m.entry === 'builtin:shop')!;
    const deck = r.doc.project.modules!.find((m) => m.entry === 'builtin:deck')!;
    expect(shop.config?.['money']).toBe('Moedas');
    expect(deck.config?.['money']).toBe('Moedas'); // era o padrão: agora escrito
    expect(variableUses(r.doc, 'Dinheiro')).toEqual([]);
    expect(variableUseCounts(r.doc).get('Moedas')).toBe(23);
    console.log(`[L05] SUB — renomear Dinheiro → Moedas: ${r.messages.join(' | ')}`);
  });

  it('(e) renomear a "loja": a config da loja, o PADRÃO do deck e os table(…) numa entrada; lista o que não deu', () => {
    const { doc } = subDoc();
    const before = tableUses(doc, 'loja');
    const t0 = performance.now();
    const r = runCommand(doc, renameTable, { from: 'loja', to: 'precos' }, ctx());
    const ms = performance.now() - t0;
    const after = tableUses(r.doc, 'precos');
    expect(after.uses.length).toBe(before.uses.length);
    expect(tableUses(r.doc, 'loja').uses).toEqual([]);
    const shop = r.doc.project.modules!.find((m) => m.entry === 'builtin:shop')!;
    const deck = r.doc.project.modules!.find((m) => m.entry === 'builtin:deck')!;
    expect(shop.config?.['table']).toBe('precos');
    expect(deck.config?.['shopTable']).toBe('precos');
    console.log(
      `[L05] SUB — renomear "loja": ${before.uses.length} usos (${before.uses.map((u) => u.kind).join(', ')}), ` +
        `${before.unsure.length} "pode citar"; ${ms.toFixed(0)} ms; avisos: ${r.messages.join(' | ')}`,
    );
  });
});
