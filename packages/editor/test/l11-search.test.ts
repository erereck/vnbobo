// @vitest-environment happy-dom
/**
 * L11 (g) — Pesquisar comandos com as PALAVRAS DO USUÁRIO: o teste é GERADO da tabela do PLANO_F6 §1.2 (lida do
 * próprio documento, não copiada): cada palavra de cada linha acha o(s) comando(s) da linha entre os 3 primeiros da
 * caixa "Pesquisar comandos" (o mesmo índice e a mesma ordem da faixa — `buildSearchIndex`/`searchEntries`). Com a guia
 * Desenvolvedor DESLIGADA, como o amigo usa; a linha "código, script, macro, VBA" vale com ela LIGADA (o Erick) — e,
 * desligada, o Editor de Scripts NÃO aparece no lugar do Teclado de senha.
 *
 * Os nomes da tabela (coluna "Entre os 3 primeiros") → o ID do comando: `NAME_TO_IDS` abaixo — um nome da tabela sem
 * ID aqui FALHA o teste (a tabela não pode crescer sem o teste acompanhar).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { newComponentCommandId } from '../src/commands-ui/components.commands.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { buildSearchIndex, searchEntries } from '../src/ribbon/search.ts';
import { REPO_ROOT } from './support.ts';

/** Nome do comando na coluna da tabela (sem o "…" final e as aspas) → IDs aceitos (qualquer um deles serve). */
const NAME_TO_IDS: Readonly<Record<string, readonly string[]>> = {
  'HUD do Capítulo (placar, vida, mochila)': ['game.hud'],
  'HUD do Capítulo': ['game.hud'],
  'Componentes › Contador': [newComponentCommandId('counter')],
  'Componentes › Barra': [newComponentCommandId('meter')],
  'Componentes › Inventário': [newComponentCommandId('inventory')],
  'Componentes › Temporizador': [newComponentCommandId('timer')],
  // "Avançar após N s para…" mora no modo Slide das Configurações de Ação: SÓ o comando que abre o lugar dele (o
  // Temporizador é a outra coluna da mesma linha — aceitá-lo aqui deixava a linha passar sem conferir o lugar)
  'Avançar após (Transições/Configurações de Ação)': ['game.slideRules'],
  'Componentes › Teclado de senha': [newComponentCommandId('keypad')],
  'Componentes › Ponto de save': [newComponentCommandId('savepoint')],
  'Regras do Slide': ['game.slideRules'],
  'Regras do Capítulo': ['game.chapterRules'],
  'Componentes › Game over / Tentar de novo': [newComponentCommandId('gameover')],
  'Mostrar na sequência só quando': ['slide.showWhen'],
  'Ocultar Slide': ['slide.toggleHidden'],
  'Mapa do Jogo': ['view.map'],
  'Minigame deste slide': ['game.slideModule'],
  'Editor de Scripts (só com a guia Desenvolvedor ligada)': ['dev.scripts'],
};

interface Row {
  words: string[];
  names: string[];
  developer: boolean;
}

/** A tabela "O usuário digita | Entre os 3 primeiros" do PLANO_F6 §1.2. */
function vocabularyTable(): Row[] {
  const plan = readFileSync(join(REPO_ROOT, 'docs', 'PLANO_F6.md'), 'utf8');
  const start = plan.indexOf('### 1.2 Vocabulário');
  const end = plan.indexOf('\n## ', start);
  const lines = plan.slice(start, end).split('\n');
  const rows: Row[] = [];
  for (const line of lines) {
    const m = /^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*$/.exec(line);
    if (!m || /^-+$/.test(m[1]!.replace(/\s/g, '')) || m[1] === 'O usuário digita') continue;
    const names = m[2]!
      .split(';')
      .map((n) => n.trim().replace(/…/g, '').trim())
      .filter(Boolean);
    rows.push({
      words: m[1]!.split(',').map((w) => w.trim()),
      names,
      developer: names.some((n) => n.includes('Desenvolvedor ligada')),
    });
  }
  return rows;
}

const ROWS = vocabularyTable();
const index = buildSearchIndex(createRegistry(), createControlRegistry());
const top3 = (q: string, developer: boolean): string[] => searchEntries(index, q, 3, { developer }).map((e) => e.id);

describe('L11 (g) — Pesquisar comandos pela tabela do PLANO_F6 §1.2', () => {
  it('a tabela foi lida (13 linhas) e cada nome tem ID conhecido', () => {
    expect(ROWS.length).toBe(13);
    for (const r of ROWS) for (const n of r.names) expect(NAME_TO_IDS[n], `nome sem ID no teste: "${n}"`).toBeTruthy();
  });

  const cases = ROWS.flatMap((r) => r.words.flatMap((w) => r.names.map((n) => [w, n, r.developer] as const)));
  it.each(cases)('"%s" → %s entre os 3 primeiros', (word, name, developer) => {
    const ids = NAME_TO_IDS[name] ?? [];
    const top = top3(word, developer);
    expect(
      ids.some((id) => top.includes(id)),
      `"${word}" (Desenvolvedor ${developer ? 'ligada' : 'desligada'}): ${top.join(', ')} — esperado ${ids.join(' ou ')}`,
    ).toBe(true);
  });

  it('com a guia Desenvolvedor DESLIGADA, nenhuma palavra do amigo mostra o Editor de Scripts antes dos comandos dele', () => {
    for (const r of ROWS.filter((x) => !x.developer))
      for (const w of r.words) expect(top3(w, false), w).not.toContain('dev.scripts');
  });
});
