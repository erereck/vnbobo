/**
 * Publicar incrementa `contentVersion` quando houve mudança que AFETA SAVES (FORMATO §10.4, docs/EDITOR.md
 * §8.7; PLANO_F4 E13) — PURO. "Conhecido" pelos jogadores = o que está no site PUBLICADO da última vez:
 * os saves deles só citam slides, objetos (estado do mundo) e variáveis que existiam ali. Slide, objeto
 * ou variável publicado que não existe mais no projeto = saves afetados (o `restoreSave` aplica
 * `redirects`, `aliases` e os `saveFixups` com `before > save.contentVersion`). Sem site publicado ainda,
 * não há jogador com save: nada a fazer.
 *
 * A versão do conteúdo publicada só SOBE: projeto com versão menor que a do site (gravação velha, arquivo
 * mexido por fora) volta pelo menos à do site — `targetVersion`.
 */

/** O que um save pode citar, de um projeto (publicado ou atual). */
export interface ContentIds {
  readonly contentVersion: number;
  readonly slides: ReadonlySet<string>;
  readonly objects: ReadonlySet<string>;
  readonly variables: ReadonlySet<string>;
  /**
   * W17 (fechamento; codigo-03): o TIPO declarado de cada variável (`VariableDef.type`), quando o JSON traz. A troca
   * de tipo também afeta os saves: o `restoreSave` converte o valor salvo para o tipo novo (o que não converte volta
   * ao valor inicial).
   */
  readonly variableTypes?: ReadonlyMap<string, string>;
}

export interface SavesImpact {
  /** Há site publicado para comparar. */
  readonly published: boolean;
  readonly publishedVersion: number;
  readonly currentVersion: number;
  readonly removedSlides: number;
  readonly removedObjects: number;
  readonly removedVariables: readonly string[];
  /** W17 (fechamento; codigo-03): variáveis publicadas que continuam com o MESMO nome e mudaram de tipo. */
  readonly retypedVariables?: readonly string[];
  /** Algum save de jogador cita o que saiu (ou uma variável que mudou de tipo). */
  readonly affectsSaves: boolean;
  /**
   * Versão do conteúdo com que o projeto deve ir ao ar: a publicada + 1 quando um save cita o que saiu e o
   * projeto ainda não passou da publicada (sobe uma vez só); senão nunca menos que a publicada (não regride).
   */
  readonly targetVersion: number;
  /** `targetVersion` > a do projeto: o editor sobe a versão (fora da história de desfazer) antes do build. */
  readonly needsBump: boolean;
  /** Exemplos (para a mensagem): até 3 slides e 3 objetos que saíram. */
  readonly sample: { readonly slides: readonly string[]; readonly objects: readonly string[] };
}

type Json = Record<string, unknown>;
const isObj = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);

/**
 * IDs que um save pode citar, a partir dos JSON crus (`project.json` e as seções — inteiras ou em
 * pedaços publicados; tanto faz a ordem).
 */
export function contentIdsOf(project: unknown, sections: Iterable<unknown>): ContentIds {
  const slides = new Set<string>();
  const objects = new Set<string>();
  const variables = new Set<string>();
  const variableTypes = new Map<string, string>();
  const p = isObj(project) ? project : {};
  const walkObjects = (list: unknown): void => {
    if (!Array.isArray(list)) return;
    for (const o of list) {
      if (!isObj(o)) continue;
      if (typeof o['id'] === 'string') objects.add(o['id']);
      walkObjects(o['children']);
    }
  };
  for (const s of sections) {
    const list = isObj(s) ? s['slides'] : Array.isArray(s) ? s : undefined;
    if (!Array.isArray(list)) continue;
    for (const slide of list) {
      if (!isObj(slide)) continue;
      if (typeof slide['id'] === 'string') slides.add(slide['id']);
      walkObjects(slide['objects']);
    }
  }
  for (const v of Array.isArray(p['variables']) ? p['variables'] : []) {
    if (!isObj(v)) continue;
    if (typeof v['name'] === 'string') {
      variables.add(v['name']);
      if (typeof v['type'] === 'string') variableTypes.set(v['name'], v['type']);
    }
  }
  const cv = p['contentVersion'];
  return { contentVersion: typeof cv === 'number' ? cv : 0, slides, objects, variables, variableTypes };
}

/**
 * Compara o publicado com o atual. Variável renomeada (com `aliases`) também conta: o save tem o nome
 * velho e o `restoreSave` precisa da versão nova do conteúdo para os `saveFixups`.
 */
export function savesImpact(published: ContentIds | null, current: ContentIds): SavesImpact {
  if (!published)
    return {
      published: false,
      publishedVersion: 0,
      currentVersion: current.contentVersion,
      removedSlides: 0,
      removedObjects: 0,
      removedVariables: [],
      affectsSaves: false,
      targetVersion: current.contentVersion,
      needsBump: false,
      sample: { slides: [], objects: [] },
    };
  const gone = (from: ReadonlySet<string>, now: ReadonlySet<string>): string[] => {
    const out: string[] = [];
    for (const id of from) if (!now.has(id)) out.push(id);
    return out;
  };
  const slides = gone(published.slides, current.slides);
  const objects = gone(published.objects, current.objects);
  const variables = gone(published.variables, current.variables);
  // W17 (fechamento; codigo-03): o mesmo nome com OUTRO tipo (só quando os dois lados dizem o tipo)
  const retyped: string[] = [];
  for (const [name, type] of published.variableTypes ?? []) {
    const now = current.variableTypes?.get(name);
    if (now !== undefined && now !== type && current.variables.has(name)) retyped.push(name);
  }
  const affectsSaves = slides.length + objects.length + variables.length + retyped.length > 0;
  const cur = current.contentVersion;
  const pub = published.contentVersion;
  const targetVersion = affectsSaves && cur <= pub ? pub + 1 : Math.max(cur, pub);
  return {
    published: true,
    publishedVersion: pub,
    currentVersion: cur,
    removedSlides: slides.length,
    removedObjects: objects.length,
    removedVariables: variables,
    ...(retyped.length ? { retypedVariables: retyped } : {}),
    affectsSaves,
    targetVersion,
    needsBump: targetVersion > cur,
    sample: { slides: slides.slice(0, 3), objects: objects.slice(0, 3) },
  };
}

/**
 * O PORQUÊ da versão nova do conteúdo, para a nota do Publicar ("saíram 2 slide(s), variável(is) cards desde a última
 * publicação…"). W17 (fechamento; codigo-03): a variável que mudou de tipo entra na frase.
 */
export function savesWhyText(saves: SavesImpact): string {
  if (!saves.affectsSaves)
    return `o site publicado já está na versão ${saves.publishedVersion}, e a versão nunca volta`;
  const gone = [
    saves.removedSlides ? `${saves.removedSlides} slide(s)` : '',
    saves.removedObjects ? `${saves.removedObjects} objeto(s)` : '',
    saves.removedVariables.length ? `variável(is) ${saves.removedVariables.slice(0, 3).join(', ')}` : '',
  ]
    .filter(Boolean)
    .join(', ');
  const re = saves.retypedVariables ?? [];
  const retyped = re.length
    ? `${re.length === 1 ? 'a variável' : 'as variáveis'} ${re.slice(0, 3).join(', ')} ${re.length === 1 ? 'mudou' : 'mudaram'} de tipo (o save converte o valor; o que não converte volta ao valor inicial)`
    : '';
  const what = [gone ? `saíram ${gone}` : '', retyped].filter(Boolean).join('; ');
  return `${what} desde a última publicação (os saves dos jogadores continuam abrindo)`;
}
