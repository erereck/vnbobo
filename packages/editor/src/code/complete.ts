/**
 * AUTOCOMPLETAR do Editor de Scripts (dono: L10 — PLANO_F6 L10; F6_DESENHO §D7.3), puro e síncrono (meta: lista em
 * ≤ 50 ms — critério (d)): o que vale no cursor, pelo texto ANTES dele (fichas de `scan.ts`):
 *
 * - depois de `ctx.` / `api.` / `ctx.input.` / `ctx.rand.` / `ctx.vars.` / `ctx.ui.` / `ctx.audio.` / `ctx.go.` → os
 *   membros da API (`api.generated.ts`, com a documentação pt-BR na dica); `api.` = só a `ScriptApi`;
 * - depois de `<objeto>.` (qualquer outro nome) → os membros do `ObjectApi` (`heli.x`, `.visible`, `.clone(…)`);
 * - dentro das aspas de `obj('…')`/`find('…')`/`all('…')` → os NOMES dos objetos dos slides que usam o módulo (ou do
 *   slide selecionado); `vars.get('…')`/`vars.set('…')` → as variáveis do projeto; `table('…')` → as tabelas;
 *   `audio.music('…')` → as faixas; `pressed('…')`/`held('…')` → as ações de entrada; `go.end('…')` → os resultados;
 * - uma palavra do VBA (`GotoSlide`, `Shapes`, `Visible`, `Wait`, `GetKeyPressed`…) → o membro certo, com a nota da
 *   tabela "Do VBA para o VNbobo" (`vba.ts`).
 */
import { forEachObject, type ModuleId, type SlideId } from '@vnbobo/format';
import type { EditorDoc } from '../doc/model.ts';
import { viewSlide } from '../doc/slide-view.ts';
import {
  AUDIO_DOCS,
  CONTEXT_DOCS,
  GO_DOCS,
  INPUT_DOCS,
  OBJECT_DOCS,
  RAND_DOCS,
  SCRIPT_API_KEYS,
  UI_DOCS,
  VARS_DOCS,
  type ApiDoc,
} from './api.generated.ts';
import { scriptModules } from './exports.ts';
import { tokenize, type Token } from './scan.ts';
import { VBA_BRIDGE } from './vba.ts';

export interface CompletionItem {
  /** O que aparece e o que entra (sem `apply`). */
  readonly label: string;
  /** `property`/`method`/`variable`/`constant`/`keyword`/`text` (os ícones do CodeMirror). */
  readonly type: 'property' | 'method' | 'variable' | 'constant' | 'keyword' | 'text';
  /** Assinatura curta à direita. */
  readonly detail?: string;
  /** Documentação pt-BR (a dica). */
  readonly info?: string;
  /** Texto que entra no lugar do que foi digitado (padrão: `label`). */
  readonly apply?: string;
  /** Prioridade (maior primeiro). */
  readonly boost?: number;
}

export interface CompletionResult {
  /** Início do trecho que a escolha substitui. */
  readonly from: number;
  readonly options: readonly CompletionItem[];
  /** O contexto reconhecido (testes, diagnóstico). */
  readonly context: string;
}

/** O que o autocompletar sabe do projeto (nomes). */
export interface ProjectNames {
  readonly objects: readonly string[];
  readonly variables: readonly string[];
  readonly tables: readonly string[];
  readonly tracks: readonly string[];
  readonly actions: readonly string[];
  readonly outcomes: readonly string[];
}

const BASE_ACTIONS = ['up', 'down', 'left', 'right', 'confirm', 'cancel'];

/** Slides que usam um módulo (minigame do slide, desafio, ou "Executar macro:"/"Iniciar minigame" numa ação). */
export function slidesUsingModule(doc: EditorDoc, module: ModuleId): SlideId[] {
  const out: SlideId[] = [];
  const needle = JSON.stringify(module);
  for (const [id, s] of Object.entries(doc.slides)) {
    if (!s) continue;
    if (s.module?.module === module || s.challenge?.module === module) {
      out.push(id);
      continue;
    }
    // ação com `"module":"<id>"` (runScript/startModule/challenge) — barato: só se o texto cita o ID
    const json = JSON.stringify(s);
    if (json.includes(`"module":${needle}`)) out.push(id);
  }
  return out;
}

/** Os nomes que o autocompletar oferece para um arquivo (`file`) com o slide selecionado (`slide`). */
export function projectNames(doc: EditorDoc, file: string | null, slide: SlideId | null): ProjectNames {
  const module = file ? scriptModules(doc).find((m) => m.entry === file)?.id : undefined;
  const slides = module ? slidesUsingModule(doc, module) : [];
  if (!slides.length && slide) slides.push(slide);
  const objects = new Set<string>();
  const outcomes = new Set<string>(['win', 'lose', 'skip']);
  for (const id of slides) {
    const s = viewSlide(doc, id);
    if (!s) continue;
    forEachObject(s.objects, (o) => {
      if (o.name) objects.add(o.name);
    });
    for (const o of Object.keys(s.module?.outcomes ?? {})) outcomes.add(o);
  }
  return {
    objects: [...objects].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    variables: doc.project.variables.map((v) => v.name),
    tables: doc.project.tables.map((t) => t.id),
    tracks: doc.project.tracks.map((t) => t.id),
    actions: [...new Set([...BASE_ACTIONS, ...Object.keys(doc.project.input?.bindings ?? {})])],
    outcomes: [...outcomes],
  };
}

const NAMESPACES: Readonly<Record<string, Readonly<Record<string, ApiDoc>>>> = {
  input: INPUT_DOCS,
  rand: RAND_DOCS,
  vars: VARS_DOCS,
  ui: UI_DOCS,
  audio: AUDIO_DOCS,
  go: GO_DOCS,
};

/** Receptores que NÃO são objetos do slide (o `.` depois deles não oferece o `ObjectApi`). */
const NOT_OBJECTS = new Set([
  'Math',
  'JSON',
  'console',
  'Object',
  'Array',
  'Number',
  'String',
  'Promise',
  'window',
  'document',
  'this',
  'super',
]);

function memberItems(docs: Readonly<Record<string, ApiDoc>>, only?: readonly string[]): CompletionItem[] {
  return Object.entries(docs)
    .filter(([k]) => !only || only.includes(k))
    .map(([name, d]) => {
      const method = /^\s*(?:readonly\s+)?[A-Za-z_$][\w$]*\??\s*[(<]/.test(d.decl);
      return {
        label: name,
        type: method ? ('method' as const) : ('property' as const),
        detail: d.decl.replace(/\s+/g, ' ').slice(name.length, name.length + 70),
        info: d.example ? `${d.doc}\nExemplo: ${d.example}` : d.doc,
      };
    });
}

function quoted(names: readonly string[], type: CompletionItem['type'], info: string): CompletionItem[] {
  return names.map((n) => ({ label: n, type, info }));
}

/** O que está ANTES do cursor numa linha: a palavra em digitação e o início dela. */
function wordBefore(text: string, pos: number): { word: string; from: number } {
  let i = pos;
  while (i > 0 && /[A-Za-z0-9_$À-￿]/.test(text[i - 1]!)) i--;
  return { word: text.slice(i, pos), from: i };
}

/** Itens de sinônimos do VBA para uma palavra (`GotoSlide` → `ctx.go.end('saida')`). */
function vbaItems(word: string): CompletionItem[] {
  const w = word.toLowerCase();
  if (w.length < 2) return [];
  const out: CompletionItem[] = [];
  for (const b of VBA_BRIDGE)
    for (const v of b.vba) {
      const key = v.replace(/^\.|\($/g, '');
      if (!key.toLowerCase().startsWith(w)) continue;
      out.push({
        label: key,
        type: 'keyword',
        detail: `VBA → ${b.insert ?? b.vnbobo}`.slice(0, 80),
        info: `${b.vba.join(', ')} (VBA) — no VNbobo: ${b.vnbobo}${b.note ? `. ${b.note}` : ''}`,
        apply: b.insert ?? key,
        boost: -1,
      });
      break;
    }
  // os membros da API que dizem ser o equivalente de uma palavra do VBA
  const groups: [string, Readonly<Record<string, ApiDoc>>][] = [
    ['ctx.', CONTEXT_DOCS],
    ['', OBJECT_DOCS],
    ['ctx.input.', INPUT_DOCS],
    ['ctx.rand.', RAND_DOCS],
    ['ctx.vars.', VARS_DOCS],
    ['ctx.ui.', UI_DOCS],
  ];
  for (const [prefix, docs] of groups)
    for (const [name, d] of Object.entries(docs))
      for (const v of d.vba ?? []) {
        const key =
          v
            .replace(/^\.|\($/g, '')
            .split('.')
            .pop() ?? v;
        if (!key.toLowerCase().startsWith(w) || out.some((o) => o.label === key)) continue;
        out.push({
          label: key,
          type: 'keyword',
          detail: `VBA → ${prefix}${name}`,
          info: `${v} (VBA) — no VNbobo: ${prefix}${name}. ${d.doc}`,
          apply: prefix ? `${prefix}${name}` : name,
          boost: -1,
        });
      }
  return out;
}

/** A chamada cujo 1º argumento (texto entre aspas) está sendo digitado: `obj(`, `vars.get(`… */
function stringArgContext(tokens: readonly Token[], pos: number, text: string): { call: string; from: number } | null {
  // a ficha de texto aberta que contém o cursor (o leitor fecha o texto na quebra de linha)
  const open = tokens.find((t) => (t.kind === 'string' || t.kind === 'template') && t.from < pos && pos <= t.to);
  if (!open) return null;
  const closed = open.to > open.from + 1 && text[open.to - 1] === text[open.from];
  if (closed && pos === open.to) return null;
  const k = tokens.indexOf(open);
  if (tokens[k - 1]?.text !== '(') return null;
  const name = tokens[k - 2];
  if (name?.kind !== 'name') return null;
  const recv = tokens[k - 3]?.text === '.' ? tokens[k - 4]?.text : undefined;
  return { call: recv ? `${recv}.${name.text}` : name.text, from: open.from + 1 };
}

/**
 * Sugestões no cursor `pos` do texto. `names` = o que o projeto tem (`projectNames`); `explicit` = pedido pelo
 * Ctrl+Espaço (sem ele, uma palavra solta só sugere com 2+ letras).
 */
export function completeAt(text: string, pos: number, names: ProjectNames, explicit = false): CompletionResult | null {
  // só o trecho até o cursor (as fichas depois não importam) — e no máximo as últimas ~4.000 letras
  const start = Math.max(0, text.lastIndexOf('\n', Math.max(0, pos - 4000)));
  const before = text.slice(start, pos);
  const tokens = tokenize(before).map((t) => ({ ...t, from: t.from + start, to: t.to + start }));
  const arg = stringArgContext(tokens, pos, text);
  if (arg) {
    const c = arg.call;
    const leaf = c.split('.').pop() ?? c;
    let options: CompletionItem[] = [];
    if (leaf === 'obj' || leaf === 'find' || leaf === 'all' || leaf === 'child' || leaf === 'createSpawner')
      options = quoted(names.objects, 'constant', 'Objeto do slide (nome do Painel de Seleção).');
    else if (c.endsWith('vars.get') || c.endsWith('vars.set'))
      options = quoted(names.variables, 'variable', 'Variável do projeto (Jogo › Variáveis).');
    else if (leaf === 'table') options = quoted(names.tables, 'constant', 'Tabela do projeto (Jogo › Dados).');
    else if (c.endsWith('audio.music') || leaf === 'music')
      options = quoted(names.tracks, 'constant', 'Faixa de música (Jogo › Músicas).');
    else if (leaf === 'pressed' || leaf === 'held')
      options = quoted(names.actions, 'constant', 'Ação de entrada (teclado e botões da tela).');
    else if (c.endsWith('go.end') || leaf === 'end')
      options = quoted(names.outcomes, 'constant', 'Resultado do minigame (ligue em Minigame deste slide).');
    return options.length ? { from: arg.from, options, context: `string:${c}` } : null;
  }
  const { word, from } = wordBefore(text, pos);
  const dot = text[from - 1] === '.';
  if (dot) {
    // receptor: a cadeia de nomes antes do ponto (`ctx.input`)
    let i = from - 1;
    const chain: string[] = [];
    while (i > 0 && text[i] === '.') {
      const w = wordBefore(text, i);
      if (!w.word) break;
      chain.unshift(w.word);
      i = w.from - 1;
      if (text[i] !== '.') break;
    }
    const recv = chain.join('.');
    const last = chain[chain.length - 1] ?? '';
    let options: CompletionItem[] | null = null;
    if (recv === 'ctx' || last === 'ctx') options = memberItems(CONTEXT_DOCS);
    else if (recv === 'api' || last === 'api') options = memberItems(CONTEXT_DOCS, SCRIPT_API_KEYS);
    else if (chain.length >= 2 && (chain[chain.length - 2] === 'ctx' || chain[chain.length - 2] === 'api')) {
      const ns = NAMESPACES[last];
      if (ns) options = memberItems(ns);
    } else if (last && !NOT_OBJECTS.has(last) && !/^[A-Z][A-Z_]+$/.test(last)) options = memberItems(OBJECT_DOCS);
    if (!options) return null;
    const w = word.toLowerCase();
    const filtered = w ? options.filter((o) => o.label.toLowerCase().startsWith(w)) : options;
    // um nome do VBA depois do ponto (`.Visible`, `.Left`) também acha o membro
    const extra = w.length >= 2 ? vbaItems(word).filter((o) => !o.apply?.includes('.')) : [];
    const all = [...filtered, ...extra.filter((e) => !filtered.some((f) => f.label === e.apply))];
    return all.length ? { from, options: all, context: `member:${recv}` } : null;
  }
  if (!explicit && word.length < 2) return null;
  const w = word.toLowerCase();
  const roots: CompletionItem[] = [
    { label: 'ctx', type: 'variable', info: 'O contexto do minigame (ModuleContext).' },
    { label: 'api', type: 'variable', info: 'A API de uma função de "Executar macro:" (ScriptApi).' },
  ];
  const top = roots.filter((o) => o.label.startsWith(w));
  const options = [...top, ...vbaItems(word)];
  return options.length ? { from, options, context: 'word' } : null;
}
