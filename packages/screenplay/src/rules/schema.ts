/**
 * `regras.json` (F8_DESENHO §3.11; especificação `docs/ROTEIRO_REGRAS.md`): os tipos e a leitura conferida. Uma regra
 * mal escrita nunca é ignorada em silêncio: vira violação `regras.dados` (erro) com o caminho dela no arquivo. Puro.
 */
import { freeIdentifiers, tryParseExpr, type ExprAst } from '@vnbobo/format';
import { aliasMatcher, foldedTermMatcher, foldText, type AliasMatcher } from './match.ts';

export type RuleSeverity = 'erro' | 'aviso';
/** Severidade de uma verificação sempre ligada (`verificacoes`): `desligada` a desliga. */
export type CheckSetting = RuleSeverity | 'desligada';

interface RuleBase {
  readonly motivo?: string;
  readonly severidade?: RuleSeverity;
}

/** Imagens que só podem aparecer entre duas cenas (inclusive), na ordem do `roteiro.json`. */
export interface WindowRule extends RuleBase {
  readonly imagens: readonly string[];
  readonly desde?: string | null;
  readonly ate?: string | null;
  /** Condição extra (a janela só vale quando ela é verdadeira — ex. `modo == 'presente'`). */
  readonly quando?: string;
}

/** Máquina de um estado narrativo: valor inicial e as transições, cada uma numa cena. */
export interface StateMachineRule {
  readonly inicial: string;
  readonly transicoes?: readonly { readonly em: string; readonly para: string }[];
  readonly severidade?: RuleSeverity;
}

export interface ProhibitionRule extends RuleBase {
  readonly quando: string;
  readonly imagens: readonly string[];
}

/** Inserto (objeto de imagem) que duplica um objeto que a imagem do dono já mostra (mesma etiqueta, mesmo valor). */
export interface InsertRule extends RuleBase {
  readonly proibido_sobre: string;
}

/** Termo do TEXTO proibido quando a condição vale (ou fora da janela `desde`/`ate`). */
export interface TermRule extends RuleBase {
  readonly termo: string;
  readonly quando?: string;
  readonly desde?: string | null;
  readonly ate?: string | null;
}

/** Momento da história por cena × a etiqueta de luz das imagens. */
export interface MomentRule {
  /** Etiqueta das imagens (padrão `luz`). */
  readonly etiqueta?: string;
  /** cena → momento (o valor da etiqueta, ou um nome de momento traduzido por `luz`). */
  readonly cenas: Readonly<Record<string, string>>;
  /** momento → valor esperado da etiqueta (sem ele: o próprio momento, se for um valor da etiqueta no catálogo). */
  readonly luz?: Readonly<Record<string, string>>;
  readonly severidade?: RuleSeverity;
  readonly motivo?: string;
}

/** Quadros que só aparecem nesta ordem. */
export interface SequenceRule extends RuleBase {
  readonly imagens: readonly string[];
}

/** Linha do figurino (relatório + aviso da troca sem marca entre cenas vizinhas). */
export interface CostumeRule {
  /** Etiqueta do figurino nas imagens dos personagens (padrão `figurino`). */
  readonly etiqueta?: string;
  /** cena → personagens com troca marcada (`true` = todos), além de `@meta troca=…` na própria cena. */
  readonly trocas?: Readonly<Record<string, readonly string[] | true>>;
}

/** `regras.json` (§3.11). Chaves desconhecidas = erro `regras.dados` (um erro de digitação desligaria uma regra). */
export interface ContinuityRules {
  readonly formato?: string;
  readonly janelas?: readonly WindowRule[];
  readonly estado?: Readonly<Record<string, StateMachineRule>>;
  readonly proibicoes?: readonly ProhibitionRule[];
  readonly insertos?: readonly InsertRule[];
  readonly sem_espelhar?: readonly string[];
  readonly termos?: readonly TermRule[];
  readonly momento?: MomentRule;
  readonly sequencias?: readonly SequenceRule[];
  readonly figurino?: CostumeRule;
  /** As verificações que não precisam de dado: `mesma_pessoa`, `rosto_coberto`, `figurino`. */
  readonly verificacoes?: Readonly<Partial<Record<CheckName, CheckSetting>>>;
  readonly [key: string]: unknown;
}

export type CheckName = 'mesma_pessoa' | 'rosto_coberto' | 'figurino';

/** Severidade padrão de cada regra (`severidade` na entrada troca). */
export const RULE_DEFAULT_SEVERITY: Readonly<Record<RuleId, RuleSeverity>> = Object.freeze({
  janela: 'erro',
  estado: 'erro',
  proibicao: 'erro',
  inserto: 'aviso',
  espelho: 'erro',
  termo: 'aviso',
  momento: 'aviso',
  sequencia: 'erro',
  mesma_pessoa: 'erro',
  rosto_coberto: 'aviso',
  figurino: 'aviso',
  'regras.dados': 'erro',
});

export type RuleId =
  | 'janela'
  | 'estado'
  | 'proibicao'
  | 'inserto'
  | 'espelho'
  | 'termo'
  | 'momento'
  | 'sequencia'
  | 'mesma_pessoa'
  | 'rosto_coberto'
  | 'figurino'
  | 'regras.dados';

const TOP_KEYS = new Set([
  'formato',
  '_leia',
  'janelas',
  'estado',
  'proibicoes',
  'insertos',
  'sem_espelhar',
  'termos',
  'momento',
  'sequencias',
  'figurino',
  'verificacoes',
]);

/** As chaves conhecidas de cada forma aninhada (chave fora daqui = `regras.dados` erro, nunca ignorada). */
const ENTRY_KEYS = {
  janela: ['imagens', 'desde', 'ate', 'quando', 'motivo', 'severidade'],
  estado: ['inicial', 'transicoes', 'severidade'],
  transicao: ['em', 'para'],
  proibicao: ['quando', 'imagens', 'motivo', 'severidade'],
  inserto: ['proibido_sobre', 'motivo', 'severidade'],
  termo: ['termo', 'quando', 'desde', 'ate', 'motivo', 'severidade'],
  momento: ['etiqueta', 'cenas', 'luz', 'motivo', 'severidade'],
  sequencia: ['imagens', 'motivo', 'severidade'],
  figurino: ['etiqueta', 'trocas'],
} as const;

/** Distância de edição (curta: só para sugerir a chave certa). */
function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(
        (prev[j] as number) + 1,
        (cur[j - 1] as number) + 1,
        (prev[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    prev = cur;
  }
  return prev[b.length] as number;
}

/** A chave conhecida mais parecida (sem acento/caixa igual, ou até 2 edições), para a mensagem. */
function suggestKey(key: string, known: readonly string[]): string | null {
  const f = foldText(key).replace(/ /g, '_');
  const exact = known.find((k) => k === f);
  if (exact) return exact;
  let best: string | null = null;
  let bestD = 3;
  for (const k of known) {
    const d = editDistance(f, k);
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  }
  return best;
}

const unknownKeyMessage = (key: string, known: readonly string[]): string => {
  const hint = suggestKey(key, known);
  return `chave desconhecida "${key}"${hint ? ` (quis dizer "${hint}"?)` : ''} (conhecidas: ${known.join(', ')})`;
};

/** Uma condição já analisada. */
export interface RuleCondition {
  readonly source: string;
  readonly ast: ExprAst;
  readonly identifiers: readonly string[];
}

export interface NormWindow {
  readonly index: number;
  readonly images: AliasMatcher;
  readonly from: string | null;
  readonly to: string | null;
  readonly when: RuleCondition | null;
  readonly reason: string;
  readonly severity: RuleSeverity;
}
export interface NormMachine {
  readonly name: string;
  readonly initial: string;
  readonly transitions: readonly { readonly scene: string; readonly to: string }[];
  readonly severity: RuleSeverity;
}
export interface NormProhibition {
  readonly index: number;
  readonly images: AliasMatcher;
  readonly when: RuleCondition;
  readonly reason: string;
  readonly severity: RuleSeverity;
}
export interface NormInsert {
  readonly index: number;
  readonly tag: string;
  readonly reason: string;
  readonly severity: RuleSeverity;
}
export interface NormTerm {
  readonly index: number;
  readonly term: string;
  /** Testa um texto JÁ dobrado por `foldText`. */
  readonly test: (folded: string) => boolean;
  readonly when: RuleCondition | null;
  readonly from: string | null;
  readonly to: string | null;
  readonly reason: string;
  readonly severity: RuleSeverity;
}
export interface NormMoment {
  readonly tag: string;
  readonly scenes: Readonly<Record<string, string>>;
  readonly light: Readonly<Record<string, string>>;
  readonly reason: string;
  readonly severity: RuleSeverity;
}
export interface NormSequence {
  readonly index: number;
  readonly images: AliasMatcher;
  readonly reason: string;
  readonly severity: RuleSeverity;
}

export interface NormalizedRules {
  readonly windows: readonly NormWindow[];
  readonly machines: readonly NormMachine[];
  readonly prohibitions: readonly NormProhibition[];
  readonly inserts: readonly NormInsert[];
  readonly noMirror: AliasMatcher | null;
  readonly noMirrorSeverity: RuleSeverity;
  readonly terms: readonly NormTerm[];
  readonly moment: NormMoment | null;
  readonly sequences: readonly NormSequence[];
  readonly costumeTag: string;
  readonly costumeExplicit: boolean;
  readonly costumeMarks: Readonly<Record<string, readonly string[] | true>>;
  readonly checks: Readonly<Record<CheckName, CheckSetting>>;
  /** Todas as cenas citadas (para conferir contra a ordem). */
  readonly scenesCited: readonly { readonly scene: string; readonly path: string }[];
}

export interface RuleProblem {
  readonly path: string;
  readonly message: string;
  readonly severity: RuleSeverity;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isStrList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** Lê e confere o `regras.json`. Nunca lança: o que está mal vira problema (e a regra fica de fora). */
export function normalizeRules(raw: unknown): { rules: NormalizedRules; problems: RuleProblem[] } {
  const problems: RuleProblem[] = [];
  const bad = (path: string, message: string): void => {
    problems.push({ path, message, severity: 'erro' });
  };
  const r: Record<string, unknown> = isObj(raw) ? raw : {};
  if (!isObj(raw)) bad('', 'regras.json deve ser um objeto');
  for (const k of Object.keys(r)) if (!TOP_KEYS.has(k)) bad(k, unknownKeyMessage(k, [...TOP_KEYS]));
  /** Confere as chaves de uma forma aninhada: a desconhecida vira erro em `<caminho>.<chave>`. */
  const keys = (e: Record<string, unknown>, path: string, known: readonly string[]): void => {
    for (const k of Object.keys(e)) if (!known.includes(k)) bad(`${path}.${k}`, unknownKeyMessage(k, known));
  };
  /** Lista ou objeto vazio de 1º nível: erro (quase sempre um rascunho esquecido ou um erro de digitação). */
  const empty = (path: string): void => bad(path, `"${path}" está vazio (apague a chave ou preencha)`);
  const scenesCited: { scene: string; path: string }[] = [];
  const sev = (v: unknown, path: string, def: RuleSeverity): RuleSeverity => {
    if (v === undefined) return def;
    if (v === 'erro' || v === 'aviso') return v;
    bad(path, `severidade deve ser "erro" ou "aviso"`);
    return def;
  };
  const cond = (v: unknown, path: string): RuleCondition | null | false => {
    if (v === undefined) return null;
    if (typeof v !== 'string' || !v.trim()) {
      bad(path, 'condição deve ser um texto com uma expressão');
      return false;
    }
    const p = tryParseExpr(v);
    if (!p.ok) {
      bad(path, `expressão inválida: ${p.error.message}`);
      return false;
    }
    return { source: v, ast: p.ast, identifiers: freeIdentifiers(p.ast) };
  };
  const sceneRef = (v: unknown, path: string): string | null | false => {
    if (v === undefined || v === null) return null;
    if (typeof v !== 'string' || !v) {
      bad(path, 'cena deve ser o ID de uma cena (ou null)');
      return false;
    }
    scenesCited.push({ scene: v, path });
    return v;
  };
  const list = <T>(
    key: string,
    known: readonly string[],
    each: (e: Record<string, unknown>, path: string, i: number) => T | null,
  ): T[] => {
    const v = r[key];
    if (v === undefined) return [];
    if (!Array.isArray(v)) {
      bad(key, `"${key}" deve ser uma lista`);
      return [];
    }
    if (v.length === 0) empty(key);
    const out: T[] = [];
    v.forEach((e, i) => {
      const path = `${key}[${i}]`;
      if (!isObj(e)) bad(path, 'cada entrada deve ser um objeto');
      else {
        keys(e, path, known);
        const n = each(e, path, i);
        if (n) out.push(n);
      }
    });
    return out;
  };
  const motivo = (e: Record<string, unknown>, path: string, def: string): string => {
    if (e['motivo'] === undefined) return def;
    if (typeof e['motivo'] !== 'string') bad(`${path}.motivo`, 'motivo deve ser texto');
    return typeof e['motivo'] === 'string' ? e['motivo'] : def;
  };
  const images = (e: Record<string, unknown>, path: string): AliasMatcher | null => {
    if (!isStrList(e['imagens']) || e['imagens'].length === 0) {
      bad(`${path}.imagens`, 'imagens deve ser uma lista não vazia de aliases (aceita * e ?)');
      return null;
    }
    return aliasMatcher(e['imagens']);
  };

  const windows = list<NormWindow>('janelas', ENTRY_KEYS.janela, (e, path, index) => {
    const im = images(e, path);
    const from = sceneRef(e['desde'], `${path}.desde`);
    const to = sceneRef(e['ate'], `${path}.ate`);
    const when = cond(e['quando'], `${path}.quando`);
    if (!im || from === false || to === false || when === false) return null;
    if (from === null && to === null) {
      bad(path, 'janela sem "desde" nem "ate" (não restringe nada)');
      return null;
    }
    return {
      index,
      images: im,
      from,
      to,
      when,
      reason: motivo(e, path, 'imagem fora da janela'),
      severity: sev(e['severidade'], `${path}.severidade`, RULE_DEFAULT_SEVERITY.janela),
    };
  });

  const machines: NormMachine[] = [];
  if (r['estado'] !== undefined) {
    if (!isObj(r['estado'])) bad('estado', '"estado" deve ser um objeto: variável → { inicial, transicoes }');
    else {
      if (Object.keys(r['estado']).length === 0) empty('estado');
      for (const [name, m] of Object.entries(r['estado'])) {
        const path = `estado.${name}`;
        if (!isObj(m) || typeof m['inicial'] !== 'string') {
          bad(path, 'cada estado precisa de "inicial" (texto)');
          continue;
        }
        keys(m, path, ENTRY_KEYS.estado);
        const transitions: { scene: string; to: string }[] = [];
        const tr = m['transicoes'] ?? [];
        if (!Array.isArray(tr)) bad(`${path}.transicoes`, 'transicoes deve ser uma lista');
        else
          tr.forEach((t, i) => {
            const tp = `${path}.transicoes[${i}]`;
            if (!isObj(t) || typeof t['em'] !== 'string' || typeof t['para'] !== 'string')
              bad(tp, 'transição = { "em": <cena>, "para": <valor> }');
            else {
              keys(t, tp, ENTRY_KEYS.transicao);
              scenesCited.push({ scene: t['em'], path: `${tp}.em` });
              transitions.push({ scene: t['em'], to: t['para'] });
            }
          });
        machines.push({
          name,
          initial: m['inicial'],
          transitions,
          severity: sev(m['severidade'], `${path}.severidade`, RULE_DEFAULT_SEVERITY.estado),
        });
      }
    }
  }

  const prohibitions = list<NormProhibition>('proibicoes', ENTRY_KEYS.proibicao, (e, path, index) => {
    const im = images(e, path);
    const when = cond(e['quando'], `${path}.quando`);
    if (when === null) bad(`${path}.quando`, 'proibição sem "quando"');
    if (!im || !when) return null;
    return {
      index,
      images: im,
      when,
      reason: motivo(e, path, 'imagem proibida neste estado'),
      severity: sev(e['severidade'], `${path}.severidade`, RULE_DEFAULT_SEVERITY.proibicao),
    };
  });

  const inserts = list<NormInsert>('insertos', ENTRY_KEYS.inserto, (e, path, index) => {
    if (typeof e['proibido_sobre'] !== 'string' || !e['proibido_sobre']) {
      bad(`${path}.proibido_sobre`, 'proibido_sobre = o nome da etiqueta (ex. "segura")');
      return null;
    }
    return {
      index,
      tag: e['proibido_sobre'],
      reason: motivo(e, path, 'inserto duplica o objeto que a imagem já mostra'),
      severity: sev(e['severidade'], `${path}.severidade`, RULE_DEFAULT_SEVERITY.inserto),
    };
  });

  let noMirror: AliasMatcher | null = null;
  if (r['sem_espelhar'] !== undefined) {
    if (!isStrList(r['sem_espelhar'])) bad('sem_espelhar', 'sem_espelhar deve ser uma lista de aliases (aceita * e ?)');
    else {
      if (r['sem_espelhar'].length === 0) empty('sem_espelhar');
      noMirror = aliasMatcher(r['sem_espelhar']);
    }
  }

  const terms = list<NormTerm>('termos', ENTRY_KEYS.termo, (e, path, index) => {
    if (typeof e['termo'] !== 'string' || !e['termo'].trim()) {
      bad(`${path}.termo`, 'termo deve ser um texto');
      return null;
    }
    const when = cond(e['quando'], `${path}.quando`);
    const from = sceneRef(e['desde'], `${path}.desde`);
    const to = sceneRef(e['ate'], `${path}.ate`);
    if (when === false || from === false || to === false) return null;
    if (when === null && from === null && to === null) {
      bad(path, 'termo sem "quando" nem janela ("desde"/"ate")');
      return null;
    }
    return {
      index,
      term: e['termo'],
      test: foldedTermMatcher(e['termo']),
      when,
      from,
      to,
      reason: motivo(e, path, 'termo fora da janela'),
      severity: sev(e['severidade'], `${path}.severidade`, RULE_DEFAULT_SEVERITY.termo),
    };
  });

  let moment: NormMoment | null = null;
  if (r['momento'] !== undefined) {
    const m = r['momento'];
    if (!isObj(m) || !isObj(m['cenas']))
      bad('momento', 'momento = { "etiqueta"?, "cenas": { cena: momento }, "luz"? }');
    else {
      keys(m, 'momento', ENTRY_KEYS.momento);
      if (Object.keys(m['cenas']).length === 0) empty('momento.cenas');
      const scenes: Record<string, string> = {};
      for (const [s, v] of Object.entries(m['cenas'])) {
        if (typeof v !== 'string') bad(`momento.cenas.${s}`, 'o momento deve ser texto');
        else {
          scenes[s] = v;
          scenesCited.push({ scene: s, path: `momento.cenas.${s}` });
        }
      }
      const light: Record<string, string> = {};
      if (m['luz'] !== undefined) {
        if (!isObj(m['luz'])) bad('momento.luz', 'luz = { momento: valor da etiqueta }');
        else for (const [k, v] of Object.entries(m['luz'])) if (typeof v === 'string') light[k] = v;
      }
      if (m['etiqueta'] !== undefined && typeof m['etiqueta'] !== 'string')
        bad('momento.etiqueta', 'etiqueta deve ser texto');
      moment = {
        tag: typeof m['etiqueta'] === 'string' ? m['etiqueta'] : 'luz',
        scenes,
        light,
        reason: motivo(m, 'momento', 'a luz da imagem não combina com o momento da cena'),
        severity: sev(m['severidade'], 'momento.severidade', RULE_DEFAULT_SEVERITY.momento),
      };
    }
  }

  const sequences = list<NormSequence>('sequencias', ENTRY_KEYS.sequencia, (e, path, index) => {
    const im = images(e, path);
    if (!im) return null;
    if (im.patterns.length < 2) {
      bad(`${path}.imagens`, 'uma sequência precisa de pelo menos duas imagens');
      return null;
    }
    return {
      index,
      images: im,
      reason: motivo(e, path, 'quadros da sequência fora de ordem'),
      severity: sev(e['severidade'], `${path}.severidade`, RULE_DEFAULT_SEVERITY.sequencia),
    };
  });

  let costumeTag = 'figurino';
  let costumeMarks: Record<string, readonly string[] | true> = {};
  const costumeExplicit = r['figurino'] !== undefined;
  if (costumeExplicit) {
    const f = r['figurino'];
    if (!isObj(f)) bad('figurino', 'figurino = { "etiqueta"?, "trocas"? }');
    else {
      keys(f, 'figurino', ENTRY_KEYS.figurino);
      if (typeof f['etiqueta'] === 'string') costumeTag = f['etiqueta'];
      else if (f['etiqueta'] !== undefined) bad('figurino.etiqueta', 'etiqueta deve ser texto');
      if (f['trocas'] !== undefined) {
        if (!isObj(f['trocas'])) bad('figurino.trocas', 'trocas = { cena: [personagens] | true }');
        else
          for (const [s, v] of Object.entries(f['trocas'])) {
            if (v === true || isStrList(v)) costumeMarks = { ...costumeMarks, [s]: v };
            else bad(`figurino.trocas.${s}`, 'lista de códigos de personagem ou true');
            scenesCited.push({ scene: s, path: `figurino.trocas.${s}` });
          }
      }
    }
  }

  const checks: Record<CheckName, CheckSetting> = {
    mesma_pessoa: RULE_DEFAULT_SEVERITY.mesma_pessoa,
    rosto_coberto: RULE_DEFAULT_SEVERITY.rosto_coberto,
    figurino: RULE_DEFAULT_SEVERITY.figurino,
  };
  if (r['verificacoes'] !== undefined) {
    const v = r['verificacoes'];
    if (!isObj(v)) bad('verificacoes', 'verificacoes = { mesma_pessoa|rosto_coberto|figurino: erro|aviso|desligada }');
    else
      for (const [k, s] of Object.entries(v)) {
        if (!(k in checks))
          bad(`verificacoes.${k}`, `verificação desconhecida (conhecidas: ${Object.keys(checks).join(', ')})`);
        else if (s !== 'erro' && s !== 'aviso' && s !== 'desligada')
          bad(`verificacoes.${k}`, 'use "erro", "aviso" ou "desligada"');
        else checks[k as CheckName] = s;
      }
  }

  return {
    rules: {
      windows,
      machines,
      prohibitions,
      inserts,
      noMirror,
      noMirrorSeverity: RULE_DEFAULT_SEVERITY.espelho,
      terms,
      moment,
      sequences,
      costumeTag,
      costumeExplicit,
      costumeMarks,
      checks,
      scenesCited,
    },
    problems,
  };
}
