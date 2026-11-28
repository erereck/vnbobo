/**
 * `vnbobo caminhos` (F8.13b, fase 2 — COM as funções de passagem da F8.14): o mesmo roteiro SINTÉTICO da fase 1
 * (ANA, CAIO; um bazar, um parque e uma represa — nada de jogo), agora com o laço de ordem livre escrito com
 * `aqui(…)` (`here`) e um eco com `escolhido(…)` (`chosen`). Os mesmos critérios da fase 1 (cobertura 100 %, ecos com
 * a origem, mesmos alvos, `roteiros.json` reproduz, eco plantado errado, mais curto/mais longo) e a 2ª passagem pela
 * cena refletindo SÓ a passagem atual (o laço volta a mostrar as 5 opções; `escolhido` vale a escolha nova).
 *
 * Por que há dois ecos: `escolhido`/`aqui`/`vezes` são DESTA PASSAGEM PELA SEÇÃO (FORMATO §10.5) — numa outra cena (outra
 * seção) `escolhido(#menu)` vale `null`. O eco "2 cenas depois" segue pela variável; o eco com `escolhido` fica na mesma
 * cena, 2 caixas depois do menu. O "eco plantado errado" com `escolhido` numa cena seguinte (que sempre lê `null`) é o
 * engano típico e também aparece na transcrição.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { Project, SectionFile } from '@vnbobo/format';
import { compileScreenplay, parseScreenplay, type ScreenplayConfig } from '@vnbobo/screenplay';
import { main } from '../src/index.ts';
import { explorePaths, recordedPaths, type PathsReport, type TranscriptEntry } from '../src/review/paths/explore.ts';
import { PATHS_FILES } from '../src/review/paths/write.ts';

const LOOP = ['peteca', 'bilboque', 'ioio', 'carrinho', 'domino'] as const;
const LOOP_LABELS = ['A peteca.', 'O bilboquê.', 'O ioiô.', 'O carrinho.', 'O dominó.'];
const HUB = 'O que eu olho agora?';
/**
 * O roteiro ainda não traduz o RÓTULO de uma opção para o ID dela (`escolhido(#menu) == "…"` compara com o ID opaco
 * do item — pedido ao dono do `screenplay`, ver CONTRACT): o teste escreve um marcador e troca pelo ID compilado.
 */
const MARK = { caminhao: '@@op-caminhao@@', veleiro: '@@op-veleiro@@' } as const;

function scenes(opts: { chosenEcho?: keyof typeof MARK; represaChosen?: boolean } = {}): Record<string, string> {
  const chosenEcho = opts.chosenEcho ?? 'caminhao';
  return {
    'abertura.vnr': [
      '@cena abertura',
      '@fundo cor=#203040',
      '> O bazar abriu cedo.',
      '#mostruario',
      `@se ${LOOP.map((v) => `aqui(#${v})`).join(' and ')}`,
      '-> #fora',
      '@fim',
      `ANA: ${HUB}`,
      '@escolha tipo=interacao',
      ...LOOP.map((v, i) => `  * ${LOOP_LABELS[i]} -> #${v} se not aqui(#${v})`),
      '#peteca',
      '> A peteca voou alto.',
      '-> #mostruario',
      '#bilboque',
      '> O bilboquê acertou de primeira.',
      '-> #mostruario',
      '#ioio',
      '> O ioiô subiu e desceu.',
      '-> #mostruario',
      '#carrinho',
      '> O carrinho correu pelo chão.',
      '-> #mostruario',
      '#domino',
      '> As peças caíram em fila.',
      '-> #mostruario',
      '#fora',
      'CAIO: Leva o caminhão ou o veleiro?',
      '@escolha',
      '  * O caminhão. -> #caminhao {bazar_item = "caminhao"}',
      '  * O veleiro. -> #veleiro {bazar_item = "veleiro"}',
      '#caminhao',
      '> Caio empacotou o caminhão.',
      '@junta',
      '#veleiro',
      '> Caio empacotou o veleiro.',
      '@junta',
      '> Os dois saíram do bazar.',
      `@se escolhido(#fora) == "${MARK[chosenEcho]}"`,
      'CAIO: O caminhão não cabe na sacola.',
      '@senao',
      'CAIO: O veleiro cabe na sacola.',
      '@fim',
      '> A rua estava cheia.',
      '',
    ].join('\n'),
    'parque.vnr': [
      '@cena parque',
      '@fundo cor=#204020',
      '> O parque estava vazio.',
      '@escolha tipo=interacao pergunta="O baú está fechado."',
      '  * Abrir o baú. -> #bau',
      '#bau',
      '> O baú rangeu.',
      '@junta',
      'ANA: Cumprimentar o zelador?',
      '@escolha',
      '  * Acenar. -> #ola',
      '  * Assobiar. -> #ola',
      '#ola',
      '> O zelador acenou de volta.',
      '@junta',
      '',
    ].join('\n'),
    'represa.vnr': [
      '@cena represa',
      '@fundo cor=#402020',
      '> Chegaram à represa.',
      opts.represaChosen ? `@se escolhido(abertura#fora) == "${MARK.caminhao}"` : '@se bazar_item == "caminhao"',
      'ANA: O caminhão não anda na duna.',
      '@senao',
      'ANA: O veleiro vai boiar!',
      '@fim',
      '> Fim da visita.',
      'ANA: Voltamos ao bazar?',
      '@escolha',
      '  * Voltar ao bazar. -> abertura#mostruario se voltas == 0 {voltas = 1}',
      '  * Ir para casa. -> #casa',
      '#casa',
      '> Foram para casa.',
      '',
    ].join('\n'),
  };
}

const CONFIG = {
  projeto: { id: 'bazar', titulo: 'Bazar' },
  variaveis: [
    { name: 'bazar_item', type: 'string', initial: '', scope: 'series' },
    { name: 'voltas', type: 'number', initial: 0, scope: 'series' },
  ],
  capitulos: [{ id: 'cap1', titulo: 'Um', tipo: 'story', cenas: ['abertura.vnr', 'parque.vnr', 'represa.vnr'] }],
} as unknown as ScreenplayConfig;

/** Compila e troca os marcadores de `escolhido(…) == "…"` pelos IDs dos itens do menu do caminhão/veleiro. */
function compile(files: Record<string, string>): { project: Project; sections: SectionFile[] } {
  const parsed = Object.entries(files).map(([name, text]) => {
    const r = parseScreenplay({ name, text });
    if (!r.scene) throw new Error(JSON.stringify(r.diagnostics));
    return r.scene;
  });
  const c = compileScreenplay({ scenes: parsed, config: CONFIG });
  const errors = c.diagnostics.filter((d) => d.severity === 'error');
  if (errors.length) throw new Error(JSON.stringify(errors));
  // as funções de passagem existem no formato: nenhum aviso "ainda sem efeito"
  expect(c.diagnostics.map((d) => d.message).join('\n')).not.toMatch(/sem efeito/);
  let json = JSON.stringify(c.sections);
  const menu = c.sections
    .flatMap((s) => s.slides)
    .find((sl) => sl.choices && JSON.stringify(sl).includes('Leva o caminhão ou o veleiro?'));
  const [caminhao, veleiro] = menu?.choices?.items ?? [];
  if (!caminhao || !veleiro) throw new Error('menu do caminhão não achado');
  json = json.split(MARK.caminhao).join(caminhao).split(MARK.veleiro).join(veleiro);
  expect(json).toContain(`chosen(\\"${menu?.id}\\")`);
  expect(json).toContain('here(');
  return { project: c.project, sections: JSON.parse(json) as SectionFile[] };
}

const roots: string[] = [];
afterAll(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});

/** Grava o projeto compilado numa pasta temporária (fora do repositório). */
function writeProject(p: { project: Project; sections: SectionFile[] }): { root: string; dir: string } {
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-caminhos-f2-'));
  roots.push(root);
  const dir = join(root, 'projeto');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'project.json'), JSON.stringify(p.project, null, 2));
  const byFirst = new Map(p.sections.map((s) => [s.slides[0]?.id, s]));
  for (const ch of p.project.chapters)
    for (const sec of ch.sections) {
      const file = join(dir, sec.file);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(byFirst.get(sec.slides[0]), null, 2));
    }
  return { root, dir };
}

const echoesOf = (r: PathsReport): TranscriptEntry[] => r.paths.flatMap((p) => p.entries.filter((e) => e.echo));
const ALL_LABELS = [
  ...LOOP_LABELS,
  'O caminhão.',
  'O veleiro.',
  'Abrir o baú.',
  'Acenar.',
  'Assobiar.',
  'Voltar ao bazar.',
  'Ir para casa.',
].sort();

describe('vnbobo caminhos — fase 2 (o laço com aqui() e o eco com escolhido())', { timeout: 180_000 }, () => {
  const compiled = compile(scenes());
  let report: PathsReport;

  it('cobre 100 % das opções (lista conferida) e todos os caminhos chegam ao fim, iguais na reprodução', async () => {
    report = await explorePaths(compiled.project, compiled.sections, 'cap1');
    expect(report.coverage.options.map((o) => o.label).sort()).toEqual(ALL_LABELS);
    expect(report.coverage.total).toBe(12);
    expect(report.coverage.covered).toBe(12);
    expect(report.coverage.percent).toBe(100);
    expect(report.coverage.options.every((o) => o.covered)).toBe(true);
    expect(report.menus).toHaveLength(5);
    for (const p of report.paths) {
      expect(p.status, p.reason).toBe('fim');
      expect(p.end).toBe('endShow');
      expect(p.errors).toEqual([]);
      expect(p.replay.ok, p.replay.reason).toBe(true);
    }
  });

  it('o laço de aqui(): 5 → 1 opções na 1ª passagem e, na 2ª passagem pela cena, de novo 5 → 1 (só a passagem atual)', () => {
    const twice = report.paths.find((p) => p.choices.some((c) => c.label === 'Voltar ao bazar.'));
    expect(twice).toBeDefined();
    const hub = (twice?.entries ?? []).filter((e) => e.text === HUB);
    expect(hub.map((e) => e.shown?.length)).toEqual([5, 4, 3, 2, 1, 5, 4, 3, 2, 1]);
    expect(hub.map((e) => e.pass)).toEqual([1, 1, 1, 1, 1, 2, 2, 2, 2, 2]);
    expect(hub.map((e) => e.passVisit)).toEqual([1, 2, 3, 4, 5, 1, 2, 3, 4, 5]);
    expect(hub.map((e) => e.visit)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    // a 2ª passagem pelas outras cenas também é outra passagem; o menu da volta já não mostra "Voltar"
    const back = (twice?.entries ?? []).filter((e) => e.text === 'Voltamos ao bazar?');
    expect(back.map((e) => e.shown?.map((s) => s.label))).toEqual([
      ['Voltar ao bazar.', 'Ir para casa.'],
      ['Ir para casa.'],
    ]);
    // os caminhos sem a volta: uma passagem só, 5 voltas
    for (const p of report.paths.filter((x) => x !== twice))
      expect(p.entries.filter((e) => e.text === HUB).map((e) => e.shown?.length)).toEqual([5, 4, 3, 2, 1]);
  });

  it('marca os ecos (escolhido() e variável) com a escolha de origem — na 2ª passagem, a escolha NOVA', () => {
    const echoes = echoesOf(report).map((e) => [e.text, e.echo?.origin?.label, e.pass]);
    // cada fala de eco concorda com a escolha de origem (nada de eco mentindo)
    for (const [text, origin] of echoes) {
      const said = String(text);
      expect(said.includes('caminhão') ? 'O caminhão.' : 'O veleiro.', said).toBe(origin);
    }
    const texts = new Set(echoes.map((e) => e[0]));
    expect([...texts].sort()).toEqual(
      [
        'O caminhão não cabe na sacola.',
        'O veleiro cabe na sacola.',
        'O caminhão não anda na duna.',
        'O veleiro vai boiar!',
      ].sort(),
    );
    // no caminho com a volta, se as duas passagens escolheram diferente, o eco com escolhido() muda junto
    const twice = report.paths.find((p) => p.choices.some((c) => c.label === 'Voltar ao bazar.'));
    const picks = (twice?.choices ?? []).filter((c) => c.label === 'O caminhão.' || c.label === 'O veleiro.');
    const inScene = (twice?.entries ?? []).filter(
      (e) => e.echo && (e.text === 'O caminhão não cabe na sacola.' || e.text === 'O veleiro cabe na sacola.'),
    );
    // a exploração escolhe a OUTRA opção na 2ª passagem: o eco com escolhido() muda junto
    expect(picks.map((c) => c.label)).toEqual(['O caminhão.', 'O veleiro.']);
    expect(inScene.map((e) => e.echo?.origin?.label)).toEqual(['O caminhão.', 'O veleiro.']);
    expect(inScene.map((e) => e.text)).toEqual(['O caminhão não cabe na sacola.', 'O veleiro cabe na sacola.']);
    expect(inScene.map((e) => e.pass)).toEqual([1, 2]);
    expect(report.echoes.length).toBe(4);
  });

  it('lista os menus com 2 opções no mesmo alvo e dá o mais curto e o mais longo', () => {
    expect(report.menus.flatMap((m) => m.sameTarget.map((g) => g.labels))).toEqual([['Acenar.', 'Assobiar.']]);
    expect(report.shortest?.boxes).toBeGreaterThan(0);
    expect(report.longest?.boxes).toBeGreaterThanOrEqual(report.shortest?.boxes ?? Infinity);
    expect(report.longest?.readingMs).toBeGreaterThan(0);
    // o mais longo passa duas vezes pelo bazar: 2 × (5 do laço + 1 + 2 do parque) + 2 da represa = 18 escolhas
    expect(report.longest?.choices).toBe(18);
  });

  it('roteiros.json reproduz cada caminho do zero até o fim (mesma sequência)', async () => {
    const rec = recordedPaths(report);
    expect(rec.length).toBe(report.paths.length);
    const again = await explorePaths(compiled.project, compiled.sections, 'cap1', {
      recorded: JSON.parse(JSON.stringify(rec)) as typeof rec,
    });
    expect(again.paths.map((p) => p.status)).toEqual(rec.map(() => 'fim'));
    expect(again.paths.map((p) => p.entries.map((e) => e.slide))).toEqual(
      report.paths.map((p) => p.entries.map((e) => e.slide)),
    );
    expect(again.coverage.percent).toBe(100);
  });

  it('um eco plantado ERRADO com escolhido() (lê a opção errada) aparece na transcrição', async () => {
    const wrong = compile(scenes({ chosenEcho: 'veleiro' }));
    const r = await explorePaths(wrong.project, wrong.sections, 'cap1');
    const pairs = echoesOf(r).map((e) => [e.text, e.echo?.origin?.label]);
    expect(pairs).toContainEqual(['O caminhão não cabe na sacola.', 'O veleiro.']);
    expect(pairs).toContainEqual(['O veleiro cabe na sacola.', 'O caminhão.']);
  });

  it('escolhido() de um menu de OUTRA cena (vale null) aparece como eco contraditório', async () => {
    const wrong = compile(scenes({ represaChosen: true }));
    const r = await explorePaths(wrong.project, wrong.sections, 'cap1');
    for (const p of r.paths) expect(p.status, p.reason).toBe('fim');
    const pairs = echoesOf(r).map((e) => [e.text, e.echo?.origin?.label]);
    // quem levou o caminhão ouve a fala do veleiro: o `escolhido` da represa nunca vê o menu do bazar
    expect(pairs).toContainEqual(['O veleiro vai boiar!', 'O caminhão.']);
    expect(pairs.some(([t]) => t === 'O caminhão não anda na duna.')).toBe(false);
  });

  it('a CLI grava os 3 arquivos (passagem e voltas marcadas) sem caminho do PC; código 0', async () => {
    const { root, dir } = writeProject(compiled);
    const out = join(root, 'saida');
    const lines: string[] = [];
    const io = { out: (l: string) => lines.push(l), err: (l: string) => lines.push(l) };
    const code = await main(['caminhos', '--dir', dir, '--capitulo', 'cap1', '--out', out], io);
    expect(code, lines.join('\n')).toBe(0);
    expect(lines.join('\n')).toMatch(/opções cobertas 12\/12 \(100 %\)/);
    for (const f of Object.values(PATHS_FILES)) {
      expect(existsSync(join(out, f)), f).toBe(true);
      const text = readFileSync(join(out, f), 'utf8');
      for (const p of [root, root.replace(/\\/g, '/'), root.replace(/\\/g, '\\\\'), tmpdir()])
        expect(text.includes(p), `${f} cita ${p}`).toBe(false);
    }
    const md = readFileSync(join(out, PATHS_FILES.transcript), 'utf8');
    expect(md).toContain('passagem 2 pela seção');
    expect(md).toContain('repetida, volta 5');
    expect(md).not.toContain('repetida, volta 6');
    expect(md).toMatch(/ECO de "O (caminhão|veleiro)\." — se chosen\(/);
  });
});

/**
 * Correção final: 3 passagens pela mesma cena com um menu de 3 opções. Quando as opções do menu já estão todas
 * cobertas, a exploração ainda alterna a escolha entre as passagens do MESMO caminho (prefere a que ele não escolheu)
 * — sem mudar a cobertura —, e o eco com `escolhido()` acompanha a escolha de cada passagem.
 */
const GLAZE = ['Esmalte azul.', 'Esmalte verde.', 'Esmalte roxo.'];
const GLAZE_ECHO = ['ELI: O azul brilhou no forno.', 'ELI: O verde brilhou no forno.', 'ELI: O roxo brilhou no forno.'];
const GLAZE_MARK = ['@@esm0@@', '@@esm1@@'];
function kilnScenes(): Record<string, string> {
  return {
    'ateliê.vnr': [
      '@cena atelie',
      '@fundo cor=#302010',
      '> O ateliê cheirava a barro.',
      '#roda',
      'ELI: Que esmalte vai no vaso?',
      '@escolha',
      ...GLAZE.map((g, i) => `  * ${g} -> #e${i}`),
      ...GLAZE.flatMap((_, i) => [`#e${i}`, `> Pincelou a camada ${i + 1}.`, '@junta']),
      `@se escolhido(#roda) == "${GLAZE_MARK[0]}"`,
      GLAZE_ECHO[0],
      '@senao',
      `@se escolhido(#roda) == "${GLAZE_MARK[1]}"`,
      GLAZE_ECHO[1],
      '@senao',
      GLAZE_ECHO[2],
      '@fim',
      '@fim',
      '> O vaso esfriou.',
      '',
    ].join('\n'),
    'forno.vnr': [
      '@cena forno',
      '@fundo cor=#401010',
      '> A fornada acabou.',
      'ELI: Mais um vaso?',
      '@escolha',
      '  * Mais um vaso. -> atelie#roda se vasos < 2 {vasos = vasos + 1}',
      '  * Apagar o forno. -> #apaga',
      '#apaga',
      '> O forno apagou.',
      '',
    ].join('\n'),
  };
}
const KILN_CONFIG = {
  projeto: { id: 'forno', titulo: 'Forno' },
  variaveis: [{ name: 'vasos', type: 'number', initial: 0, scope: 'series' }],
  capitulos: [{ id: 'cap1', titulo: 'Um', tipo: 'story', cenas: ['ateliê.vnr', 'forno.vnr'] }],
} as unknown as ScreenplayConfig;

describe(
  'vnbobo caminhos — fase 2, 3 passagens com o menu já coberto (alterna a escolha)',
  { timeout: 180_000 },
  () => {
    it('cada passagem do mesmo caminho escolhe um esmalte diferente e o eco com escolhido() acompanha', async () => {
      const parsed = Object.entries(kilnScenes()).map(([name, text]) => {
        const r = parseScreenplay({ name, text });
        if (!r.scene) throw new Error(JSON.stringify(r.diagnostics));
        return r.scene;
      });
      const c = compileScreenplay({ scenes: parsed, config: KILN_CONFIG });
      expect(c.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      let json = JSON.stringify(c.sections);
      const menu = c.sections
        .flatMap((s) => s.slides)
        .find((sl) => sl.choices && JSON.stringify(sl).includes('Que esmalte vai no vaso?'));
      GLAZE_MARK.forEach((m, i) => (json = json.split(m).join(menu?.choices?.items[i] ?? '?')));
      const sections = JSON.parse(json) as SectionFile[];

      const r = await explorePaths(c.project, sections, 'cap1');
      expect(r.coverage.percent).toBe(100);
      for (const p of r.paths) {
        expect(p.status, p.reason).toBe('fim');
        expect(p.errors).toEqual([]);
        expect(p.replay.ok, p.replay.reason).toBe(true);
      }
      const long = r.paths.reduce((a, p) => (p.entries.length > a.entries.length ? p : a));
      const picks = long.choices.filter((ch) => GLAZE.includes(ch.label)).map((ch) => ch.label);
      expect(picks).toHaveLength(3);
      // nenhuma passagem repete o esmalte da anterior no mesmo caminho (antes: o mais longo repetia o mesmo 3 vezes)
      expect(new Set(picks).size).toBe(3);
      const echoes = long.entries
        .filter((e) => e.echo && GLAZE_ECHO.some((t) => t.endsWith(e.text ?? '\u0000')))
        .map((e) => [e.text, e.echo?.origin?.label, e.pass]);
      expect(echoes.map((e) => e[2])).toEqual([1, 2, 3]);
      for (const [text, origin] of echoes) expect(GLAZE_ECHO[GLAZE.indexOf(String(origin))]).toContain(String(text));
      expect(echoes.map((e) => e[1])).toEqual(picks);
      // a reprodução de roteiros.json dá a mesma sequência
      const rec = recordedPaths(r);
      const again = await explorePaths(c.project, sections, 'cap1', {
        recorded: JSON.parse(JSON.stringify(rec)) as typeof rec,
      });
      expect(again.paths.map((p) => p.entries.map((e) => e.slide))).toEqual(
        r.paths.map((p) => p.entries.map((e) => e.slide)),
      );
    });
  },
);

/**
 * Escala da fase 2: o capítulo sintético de ~1.000 caixas da fase 1 com o eco de cada cena escrito com
 * `escolhido(#lado)` (a função de passagem, avaliada pelo runtime a cada entrada) no lugar da variável.
 */
function bigChosenScreenplay(scenesN: number): {
  files: Record<string, string>;
  boxes: number;
  config: ScreenplayConfig;
} {
  const files: Record<string, string> = {};
  const names: string[] = [];
  let boxes = 0;
  for (let s = 0; s < scenesN; s++) {
    const id = `trecho${s + 1}`;
    const lines = [`@cena ${id}`, '@fundo cor=#203040'];
    const say = (who: string, t: string): void => {
      lines.push(who ? `${who}: ${t}` : `> ${t}`);
      boxes++;
    };
    for (let i = 0; i < 39; i++)
      say(i % 2 ? 'ANA' : 'CAIO', `Fala ${i + 1} do trecho ${s + 1}, com algumas palavras a mais.`);
    lines.push('#lado');
    say('ANA', 'Qual trilha?');
    lines.push('@escolha', '  * Para a esquerda. -> #esq', '  * Para a direita. -> #dir');
    lines.push('#esq');
    for (let i = 0; i < 10; i++) say('', `Esquerda ${i + 1}.`);
    lines.push('@junta', '#dir');
    for (let i = 0; i < 10; i++) say('', `Direita ${i + 1}.`);
    lines.push('@junta');
    for (let i = 0; i < 40; i++) say(i % 2 ? 'CAIO' : 'ANA', `Depois ${i + 1} do trecho ${s + 1}.`);
    lines.push(`@se escolhido(#lado) == "@@esq${s + 1}@@"`);
    say('ANA', 'Foi pela esquerda.');
    lines.push('@senao');
    say('ANA', 'Foi pela direita.');
    lines.push('@fim', '');
    files[`${id}.vnr`] = lines.join('\n');
    names.push(`${id}.vnr`);
  }
  const config = {
    projeto: { id: 'grande', titulo: 'Grande' },
    capitulos: [{ id: 'cap1', titulo: 'Um', tipo: 'story', cenas: names }],
  } as unknown as ScreenplayConfig;
  return { files, boxes, config };
}

describe('vnbobo caminhos — fase 2, escala (1.000 caixas com escolhido())', { timeout: 900_000 }, () => {
  it('planejar + reproduzir + transcrever ≤ 60 s de CPU (mediana de 3); ecos pela escolha da passagem', async () => {
    const big = bigChosenScreenplay(10);
    expect(big.boxes).toBeGreaterThanOrEqual(1_000);
    const parsed = Object.entries(big.files).map(([name, text]) => {
      const r = parseScreenplay({ name, text });
      if (!r.scene) throw new Error(JSON.stringify(r.diagnostics));
      return r.scene;
    });
    const c = compileScreenplay({ scenes: parsed, config: big.config });
    expect(c.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    let json = JSON.stringify(c.sections);
    c.sections.forEach((sec, s) => {
      const menu = sec.slides.find((sl) => sl.choices);
      json = json.split(`@@esq${s + 1}@@`).join(menu?.choices?.items[0] ?? '?');
    });
    expect(json).not.toContain('@@esq');
    const sections = JSON.parse(json) as SectionFile[];
    const cpuMs = (): number => {
      const u = process.threadCpuUsage();
      return (u.user + u.system) / 1000;
    };
    const runs: { wall: number; cpu: number; perPath: number }[] = [];
    let report: PathsReport | undefined;
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      const c0 = cpuMs();
      const r = await explorePaths(c.project, sections, 'cap1');
      runs.push({
        cpu: cpuMs() - c0,
        wall: performance.now() - t0,
        perPath: r.paths.reduce((n, p) => n + p.ms + p.replay.ms, 0) / (2 * r.paths.length),
      });
      expect(r.coverage.percent).toBe(100);
      expect(r.paths.every((p) => p.status === 'fim' && p.replay.ok)).toBe(true);
      report = r;
    }
    // cada eco concorda com a escolha de origem (escolhido() lido pelo runtime, não por cópia do avaliador)
    const echoes = report?.paths.flatMap((p) => p.entries.filter((e) => e.echo)) ?? [];
    expect(echoes.length).toBe(20);
    for (const e of echoes)
      expect(e.echo?.origin?.label).toBe(e.text.includes('esquerda') ? 'Para a esquerda.' : 'Para a direita.');
    const med = (xs: number[]): number => [...xs].sort((a, b) => a - b)[1] as number;
    const list = (k: 'cpu' | 'wall' | 'perPath'): string => runs.map((r) => r[k].toFixed(0)).join('/');
    console.log(
      `[caminhos-escala-f2] ${big.boxes} caixas; ${report?.paths.length} caminhos de ${report?.longest?.boxes} caixas; ` +
        `CPU ${list('cpu')} ms (mediana ${med(runs.map((r) => r.cpu)).toFixed(0)}); parede ${list('wall')} ms ` +
        `(mediana ${med(runs.map((r) => r.wall)).toFixed(0)}); por caminho (parede) ${list('perPath')} ms`,
    );
    expect(med(runs.map((r) => r.cpu))).toBeLessThanOrEqual(60_000);
  });
});
