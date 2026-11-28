/**
 * Checagens de INTEGRIDADE entre arquivos (o validador estrutural olha um JSON por vez):
 * IDs únicos, seções ↔ arquivos, referências de slides, objetos, assets, faixas, variáveis,
 * capítulos, pausa, redirecionamentos e correções de save.
 *
 * IDs são OPACOS (FORMATO §3): o prefixo NÃO precisa bater com o capítulo/slide onde a coisa
 * está (um objeto colado em outro slide mantém o ID). Só a UNICIDADE é exigida.
 *
 * Não é o verificador de FLUXO (alcançabilidade, becos sem saída): isso é `@vnbobo/verify`.
 *
 * F5 (FORMATO §5.3): as referências LOCAIS de um slide (timeline, gatilhos, escolhas, zona de
 * toque) são conferidas contra o slide RESOLVIDO (objetos herdados e do layout contam) e a âncora
 * do balão contra o PALCO (aviso do resolvedor); a cadeia de herança é conferida (base existe, sem
 * ciclos, até `INHERITANCE_MAX_DEPTH`); layouts (vagas, entradas) e personagens uma vez cada (não
 * por slide que os usa); uma ação de mundo pelo ID da LINHAGEM (`aliases`) de uma cópia
 * desvinculada vale, mesmo que o original não exista mais.
 *
 * F6 (FORMATO §5.9): `Section.conditional` = exatamente os `showWhen` dos slides da seção (como `hidden`);
 * `Chapter.hud.slide` existe, não é o `pauseSlide` (erro) e deveria ser oculto e `kind: 'system'` (aviso);
 * `Watch.vars` declaradas; IDs de temporizadores/regras únicos no dono; ações das Regras do Capítulo
 * conferidas como as dos slides; `VariableDef.itemTable` aponta tabela existente (só em lista); com os
 * dados das tabelas (`IntegrityOptions.tables`), colunas `slide`/`asset`/`track` apontam para o que
 * existe (aviso).
 *
 * F7 (W15): AVISOS de `AssetEntry.derivedFrom` órfão/a si mesmo/em ciclo (`derivationIssues`, FORMATO §6.3) e de ID de
 * módulo de SCRIPT que não serve de nome de arquivo ou que repete ignorando maiúsculas (`scriptModuleIdIssues`,
 * FORMATO §5.9.6 — a CLI recusa o build com a mesma frase).
 *
 * F8 (S0 marco 1; FORMATO §4.4): `titleSlide` existe (erro) e é de capítulo `launcher` (aviso `title.notLauncher`);
 * variável `scope: 'section'` com a seção no capítulo; retrato explícito da fala e alternativa de imagem sensível são
 * imagens; imagens do tema existem e são imagens; contraste do tema (aviso `theme.lowContrast`); famílias do tema
 * (aviso `theme.font`, com `IntegrityOptions.fontFamilies`); `startChapter.at` existe e é do capítulo, `set` só com
 * variáveis declaradas e valores do tipo. Os problemas novos com código levam `Issue.code` (`INTEGRITY_CODES`).
 */
import { derivationIssues } from '../derivation.ts';
import { createSlideResolver, hasF5Fields, inheritanceChain, type ResolveIssue } from '../resolve.ts';
import { scriptModuleIdIssues } from '../script-modules.ts';
import { themeAssetIds, themeContrastIssues, themeUnknownFonts, valueFitsVariableType } from '../settings.ts';
import type { Action, ObjectRef } from '../types/actions.ts';
import type { AssetId, ChapterId, JsonValue, ObjectId, SlideId, TableId } from '../types/common.ts';
import type { SceneObject } from '../types/objects.ts';
import type { AssetEntry, Project, SectionFile, TableDef } from '../types/project.ts';
import type { Slide, Watch } from '../types/slide.ts';
import {
  collectAssetIds,
  collectLayoutAssetIds,
  forEachAction,
  forEachChapterAction,
  forEachLayoutAction,
  forEachObject,
} from '../walk.ts';
import type { Issue } from './schema.ts';

/** Severidade, na integridade, de cada problema não fatal do resolvedor. */
const RESOLVE_ISSUE_SEVERITY: Readonly<Record<ResolveIssue['code'], 'dangling' | Issue['severity']>> = {
  'layout.missing': 'dangling',
  'override.orphan': 'warning',
  'override.notApplicable': 'warning',
  'removed.orphan': 'warning',
  'speaker.missing': 'warning',
  'anchor.missing': 'warning',
  'line.noPlace': 'warning',
  // a vaga sem texto modelo NO LAYOUT é conferida uma vez por layout (não em cada slide que o usa)
  'slot.noText': 'warning',
  // … mas uma sobrescrita da cadeia que tira o texto do modelo é deste slide
  'slot.textRemoved': 'warning',
};

/**
 * F8: os problemas da integridade que têm CÓDIGO estável (`Issue.code`) — título e ajuda no editor/verificador. Todos
 * avisos: o projeto continua válido.
 */
export const INTEGRITY_CODES = {
  'title.notLauncher': {
    severity: 'warning',
    title: 'Título desenhado fora de um capítulo de menu',
    help: 'O slide do título desenhado (Project.titleSlide) deveria morar num capítulo "launcher" (sem autosave, fora do Continuar).',
  },
  'theme.font': {
    severity: 'warning',
    title: 'Fonte do tema que o VNbobo não publica',
    help: 'Use uma família livre do VNbobo (@vnbobo/fonts) ou uma fonte própria do projeto (fonts.faces).',
  },
  'theme.lowContrast': {
    severity: 'warning',
    title: 'Pouco contraste no tema',
    help: 'Um par texto/superfície do tema tem contraste abaixo de 4,5:1 (WCAG AA): o texto fica difícil de ler.',
  },
} as const satisfies Record<string, { severity: Issue['severity']; title: string; help: string }>;

/** Código de um problema da integridade com código estável. */
export type IntegrityCode = keyof typeof INTEGRITY_CODES;

export interface IntegrityOptions {
  /** Severidade para referência a slide/objeto inexistente. Padrão `error`. */
  danglingSeverity?: Issue['severity'];
  /**
   * F8 (F8.05): as famílias que o VNbobo publica (`@vnbobo/fonts`). Com ela, uma família do tema que não está aqui nem
   * em `Project.fonts.faces` é aviso `theme.font`. Ausente = não conferido (o formato não depende das fontes).
   */
  fontFamilies?: Iterable<string>;
  /**
   * F6 — conteúdo de `data/<id>.json` das tabelas já carregadas (por `TableDef.id`). Com ele, as colunas
   * tipadas `slide`/`asset`/`track` (`TableDef.columns`) são conferidas (aviso). Tabela ausente aqui = não
   * conferida (o editor carrega as tabelas sob demanda).
   */
  tables?: Readonly<Record<TableId, JsonValue>>;
}

/**
 * W19 (PPTX-03/12): o asset é um formato que o NAVEGADOR mostra (`image`) ou toca (`media`: áudio/vídeo)? Os
 * outros (WMF/EMF, JPEG XR, WMV/ASF, AVI, MIDI… — `kind: 'other'` pelo conteúdo) não são publicados pelo build.
 */
export function isWebAsset(entry: Pick<AssetEntry, 'kind'>, use: 'image' | 'media'): boolean {
  return use === 'image' ? entry.kind === 'image' : entry.kind === 'audio' || entry.kind === 'video';
}

/**
 * Marca das mensagens de `webFormatIssue`/`webActionIssue` (reconhecer a frase). W19 (fechamento): a integridade não
 * as emite mais (é o `asset.unsupportedFormat` do verificador); fica exportada para quem já a usava.
 */
export const WEB_FORMAT_ISSUE_RE = /num formato que o navegador não (?:mostra|toca)/;

/**
 * W19 (PPTX-03/12): a frase do aviso de um objeto de imagem/mídia cujo asset EXISTE mas não é de navegador (o pôster
 * de uma mídia conta como imagem); `null` = nada a dizer. Asset inexistente é outro aviso (`asset inexistente`).
 */
export function webFormatIssue(o: SceneObject, assets: Readonly<Record<AssetId, AssetEntry>>): string | null {
  const name = o.name ? `«${o.name}»` : o.id;
  if (o.kind === 'image') {
    const e = assets[o.image.asset];
    if (e && !isWebAsset(e, 'image'))
      return `imagem ${name} (arquivo "${e.originalName}", ${e.mime}) num formato que o navegador não mostra: no site publicado o lugar fica vazio — troque por uma PNG`;
  }
  if (o.kind === 'media') {
    const e = assets[o.media.asset];
    const what = o.media.type === 'video' ? 'vídeo' : 'som';
    if (e && !isWebAsset(e, 'media'))
      return `${what} ${name} (arquivo "${e.originalName}", ${e.mime}) num formato que o navegador não toca: no site publicado ${o.poster ? 'aparece só a imagem parada' : 'ele não aparece nem toca'} — troque por um ${o.media.type === 'video' ? 'MP4' : 'MP3'}`;
    const p = o.poster ? assets[o.poster.asset] : undefined;
    if (p && !isWebAsset(p, 'image'))
      return `imagem parada de ${name} (arquivo "${p.originalName}", ${p.mime}) num formato que o navegador não mostra: no site publicado ela não aparece — troque por uma PNG`;
  }
  return null;
}

/**
 * W19 (fechamento; pedido 1 do grupo pipeline): a frase do aviso de uma AÇÃO "Tocar som…"/"Trocar imagem…" cujo asset
 * EXISTE mas não é de navegador (no site publicado a ação sai: sem som, sem troca); `null` = nada a dizer. Junto com
 * `webFormatIssue`, é o que o verificador avisa como `asset.unsupportedFormat` (`@vnbobo/verify`, `assets.ts`) — a
 * integridade NÃO avisa mais (era o contorno do 1º conserto).
 */
export function webActionIssue(a: Action, assets: Readonly<Record<AssetId, AssetEntry>>): string | null {
  const asset = a.do === 'sound' || a.do === 'setImage' ? a.asset : undefined;
  const entry = asset !== undefined ? assets[asset] : undefined;
  if (!entry || isWebAsset(entry, a.do === 'sound' ? 'media' : 'image')) return null;
  return a.do === 'sound'
    ? `som "${entry.originalName}" (${entry.mime}) num formato que o navegador não toca: no site publicado a ação fica sem som — troque por um MP3`
    : `imagem "${entry.originalName}" (${entry.mime}) num formato que o navegador não mostra: no site publicado a troca de imagem não acontece — troque por uma PNG`;
}

/**
 * F6 — as LINHAS de uma tabela, nas duas formas normativas do arquivo (FORMATO §5.9.7): objeto por chave
 * (`{ "<chave>": { "<campo>": valor } }`) ou lista de objetos com o campo `key` (`TableDef.key`, padrão
 * `"key"`). Linha que não é objeto fica de fora. Puro; serve ao verificador e ao editor.
 */
export function tableRows(
  table: Pick<TableDef, 'key'>,
  data: JsonValue,
): { key: string; row: Record<string, JsonValue> }[] {
  const out: { key: string; row: Record<string, JsonValue> }[] = [];
  const isRow = (v: unknown): v is Record<string, JsonValue> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);
  if (Array.isArray(data)) {
    const keyField = table.key ?? 'key';
    data.forEach((r, i) => {
      if (!isRow(r)) return;
      const k = r[keyField];
      out.push({ key: typeof k === 'string' || typeof k === 'number' ? String(k) : String(i), row: r });
    });
  } else if (isRow(data)) {
    for (const [key, r] of Object.entries(data)) if (isRow(r)) out.push({ key, row: r });
  }
  return out;
}

export function checkProjectIntegrity(
  project: Project,
  sections: readonly SectionFile[],
  opts: IntegrityOptions = {},
): Issue[] {
  const issues: Issue[] = [];
  const dangling = opts.danglingSeverity ?? 'error';
  const add = (path: string, message: string, severity: Issue['severity'] = 'error'): void => {
    issues.push({ path, message, severity });
  };
  /** F8: problema com código estável (`INTEGRITY_CODES`). */
  const addCode = (code: IntegrityCode, path: string, message: string): void => {
    issues.push({ path, message, severity: INTEGRITY_CODES[code].severity, code });
  };

  // --- seções declaradas × arquivos -------------------------------------------------
  const files = new Map<string, SectionFile>();
  for (const f of sections) files.set(`${f.chapter}/${f.section}`, f);

  const slides = new Map<SlideId, Slide>();
  const slideChapter = new Map<SlideId, ChapterId>();
  const objects = new Map<ObjectId, { slide: SlideId | null; kind: string }>();
  // F5: IDs da LINHAGEM das cópias desvinculadas (`aliases`): uma ação de mundo pelo ID do original
  // continua valendo para a cópia, mesmo depois que o original deixou de existir
  const aliases = new Map<ObjectId, { slide: SlideId | null; kind: string }>();
  const identities = new Set<string>();
  const usedFiles = new Set<string>();

  project.chapters.forEach((ch, ci) => {
    ch.sections.forEach((sec, si) => {
      const path = `$.chapters[${ci}].sections[${si}]`;
      const key = `${ch.id}/${sec.id}`;
      const file = files.get(key);
      if (!file) return add(path, `arquivo da seção ${key} não foi fornecido (${sec.file})`);
      usedFiles.add(key);
      const ids = file.slides.map((s) => s.id);
      if (ids.length !== sec.slides.length || ids.some((id, i) => id !== sec.slides[i])) {
        add(`${path}.slides`, `ordem/conjunto de slides difere do arquivo ${sec.file}`);
      }
      const declaredHidden = new Set(sec.hidden ?? []);
      const actualHidden = new Set(file.slides.filter((s) => s.hidden).map((s) => s.id));
      if (declaredHidden.size !== actualHidden.size || [...actualHidden].some((id) => !declaredHidden.has(id))) {
        add(`${path}.hidden`, `lista de ocultos difere dos slides de ${sec.file}`);
      }
      // F6: a cópia `conditional` = exatamente os `showWhen` dos slides da seção (`syncSectionCopies`)
      const declaredCond = sec.conditional ?? {};
      const actualCond = new Map(
        file.slides.flatMap((s) => (s.showWhen !== undefined ? [[s.id, s.showWhen] as const] : [])),
      );
      const condKeys = Object.keys(declaredCond);
      if (condKeys.length !== actualCond.size || condKeys.some((id) => actualCond.get(id) !== declaredCond[id])) {
        add(`${path}.conditional`, `cópia de "mostrar na sequência só quando" difere dos slides de ${sec.file}`);
      }
      file.slides.forEach((s, k) => {
        const sp = `${sec.file}#slides[${k}]`;
        if (slides.has(s.id)) add(sp, `slide duplicado: ${s.id}`);
        slides.set(s.id, s);
        slideChapter.set(s.id, ch.id);
        forEachObject(s.objects, (o) => {
          if (objects.has(o.id)) add(`${sp}`, `objeto duplicado: ${o.id}`);
          objects.set(o.id, { slide: s.id, kind: o.kind });
          if (o.identity) identities.add(o.identity);
          for (const a of o.aliases ?? []) aliases.set(a, { slide: s.id, kind: o.kind });
        });
      });
    });
  });
  for (const key of files.keys())
    if (!usedFiles.has(key)) add('$', `arquivo de seção ${key} não está declarado no projeto`, 'warning');
  (project.layouts ?? []).forEach((l, li) =>
    forEachObject(l.objects ?? [], (o) => {
      if (objects.has(o.id)) add(`$.layouts[${li}]`, `objeto duplicado: ${o.id}`);
      objects.set(o.id, { slide: null, kind: o.kind });
      if (o.identity) identities.add(o.identity);
      for (const a of o.aliases ?? []) aliases.set(a, { slide: null, kind: o.kind });
    }),
  );

  // --- inícios, pausa, variáveis ------------------------------------------------------
  if (!slides.has(project.start)) add('$.start', `slide inicial inexistente: ${project.start}`);
  const chapters = new Set(project.chapters.map((c) => c.id));
  const chapterKind = new Map(project.chapters.map((c) => [c.id as string, c.kind ?? 'story']));
  project.chapters.forEach((ch, ci) => {
    if (!slides.has(ch.start)) add(`$.chapters[${ci}].start`, `slide inicial do capítulo inexistente: ${ch.start}`);
    if (ch.pauseSlide !== undefined) {
      if (!slides.has(ch.pauseSlide))
        add(`$.chapters[${ci}].pauseSlide`, `slide de pausa inexistente: ${ch.pauseSlide}`);
      else {
        // depois da F8 (PE35): uma pausa COMUM num capítulo `launcher` (a pausa desenhada de vários capítulos) não é
        // aviso; só a de outro capítulo de HISTÓRIA
        const owner = slideChapter.get(ch.pauseSlide);
        if (owner !== ch.id && chapterKind.get(owner ?? '') !== 'launcher')
          add(`$.chapters[${ci}].pauseSlide`, `slide de pausa ${ch.pauseSlide} está em outro capítulo`, 'warning');
      }
    }
    // F6: HUD do capítulo
    if (ch.hud !== undefined) {
      const hp = `$.chapters[${ci}].hud`;
      const hud = slides.get(ch.hud.slide);
      if (!hud) add(hp, `slide do HUD inexistente: ${ch.hud.slide}`);
      else {
        if (ch.hud.slide === ch.pauseSlide) add(hp, `o slide do HUD não pode ser o slide de pausa: ${ch.hud.slide}`);
        if (slideChapter.get(ch.hud.slide) !== ch.id)
          add(hp, `slide do HUD ${ch.hud.slide} está em outro capítulo`, 'warning');
        if (!hud.hidden) add(hp, `slide do HUD ${ch.hud.slide} não está oculto (a sequência entraria nele)`, 'warning');
        if (hud.kind !== 'system') add(hp, `slide do HUD ${ch.hud.slide} deveria ser kind "system"`, 'warning');
      }
    }
  });

  // F8 (F8.04): o título desenhado existe e mora num capítulo de menu (`launcher`)
  if (project.titleSlide !== undefined) {
    if (!slides.has(project.titleSlide))
      add('$.titleSlide', `slide do título desenhado inexistente: ${project.titleSlide}`, dangling);
    else {
      const owner = project.chapters.find((c) => c.id === slideChapter.get(project.titleSlide as SlideId));
      if (owner?.kind !== 'launcher')
        addCode(
          'title.notLauncher',
          '$.titleSlide',
          `o título desenhado ${project.titleSlide} está no capítulo ${owner?.id ?? '?'}, que não é "launcher" (o autosave e o Continuar o tratariam como história)`,
        );
    }
  }

  const vars = new Set(project.variables.map((v) => v.name));
  const varDefs = new Map(project.variables.map((v) => [v.name, v] as const));
  const tableIds = new Set(project.tables.map((t) => t.id));
  project.variables.forEach((v, vi) => {
    if (v.chapter !== undefined && !chapters.has(v.chapter))
      add(`$.variables[${vi}].chapter`, `capítulo inexistente: ${v.chapter}`);
    // F8 (F8.14): a seção dona de uma variável local da seção existe no capítulo dela
    if (v.scope === 'section' && v.section !== undefined) {
      const owner = project.chapters.find((c) => c.id === v.chapter);
      if (owner && !owner.sections.some((sec) => sec.id === v.section))
        add(`$.variables[${vi}].section`, `seção inexistente no capítulo ${owner.id}: ${v.section}`);
    }
    // F6: "os itens desta lista são as chaves da tabela X"
    if (v.itemTable !== undefined) {
      if (!tableIds.has(v.itemTable)) add(`$.variables[${vi}].itemTable`, `tabela inexistente: ${v.itemTable}`);
      if (v.type !== 'list') add(`$.variables[${vi}].itemTable`, `itemTable só vale em variável do tipo list`);
    }
    for (const a of v.aliases ?? [])
      if (vars.has(a)) add(`$.variables[${vi}].aliases`, `alias "${a}" colide com uma variável declarada`);
  });

  // --- referências -----------------------------------------------------------------
  const tracks = new Set(project.tracks.map((t) => t.id));
  const modules = new Set((project.modules ?? []).map((m) => m.id));
  const assets = project.assets;
  /** F8: o asset (que existe) é imagem? (inexistente é acusado por quem coleta os assets) */
  const checkImageKind = (path: string, id: AssetId, what: string): void => {
    const a = assets[id];
    if (a && a.kind !== 'image') add(path, `${what}: o asset ${id} não é imagem (${a.kind})`);
  };

  const checkSlideRef = (path: string, id: SlideId): void => {
    if (!slides.has(id)) add(path, `slide inexistente: ${id}`, dangling);
  };
  const checkObjRef = (path: string, ref: ObjectRef): void => {
    if (typeof ref === 'string') {
      if (!objects.has(ref) && !aliases.has(ref)) add(path, `objeto inexistente: ${ref}`, dangling);
    } else if (!identities.has(ref.identity)) add(path, `nenhum objeto com identidade "${ref.identity}"`, 'warning');
  };
  const checkVar = (path: string, name: string): void => {
    if (!vars.has(name)) add(path, `variável não declarada: ${name}`);
  };
  const checkChapter = (path: string, id: ChapterId): void => {
    if (!chapters.has(id)) add(path, `capítulo inexistente: ${id}`);
  };

  /** F6: IDs únicos entre as listas de um dono (temporizadores + regras) e `Watch.vars` declaradas. */
  const checkLogic = (
    path: string,
    lists: readonly (readonly { id: string }[] | undefined)[],
    watches: readonly Watch[] | undefined,
  ): void => {
    const seen = new Set<string>();
    for (const l of lists)
      for (const x of l ?? []) {
        if (seen.has(x.id)) add(path, `ID repetido entre as regras/temporizadores: ${x.id}`);
        seen.add(x.id);
      }
    for (const w of watches ?? []) for (const v of w.vars ?? []) checkVar(`${path} watch:${w.id}.vars`, v);
  };

  const checkAction = (path: string, a: Action): void => {
    switch (a.do) {
      case 'goto':
      case 'call':
        return checkSlideRef(path, a.slide);
      case 'gameOver':
        if (a.slide) checkSlideRef(path, a.slide);
        return;
      case 'randomGoto':
        return a.slides.forEach((s) => checkSlideRef(path, s));
      case 'show':
      case 'hide':
        return a.targets.forEach((t) => checkObjRef(path, t));
      case 'setText':
      case 'setImage':
      case 'setPos':
        checkObjRef(path, a.target);
        if (a.do === 'setImage' && a.asset && !assets[a.asset]) add(path, `asset inexistente: ${a.asset}`);
        return;
      case 'media': {
        const o = objects.get(a.target) ?? aliases.get(a.target);
        if (!o) add(path, `objeto de mídia inexistente: ${a.target}`, dangling);
        else if (o.kind !== 'media') add(path, `${a.target} não é mídia (${o.kind})`);
        return;
      }
      case 'music':
        if (a.track !== null && !tracks.has(a.track)) add(path, `faixa inexistente: ${a.track}`);
        return;
      case 'sound':
        if (a.asset && !assets[a.asset]) add(path, `asset inexistente: ${a.asset}`);
        return;
      case 'setVar':
        return checkVar(path, a.name);
      case 'giveItem':
      case 'removeItem':
        return checkVar(path, a.list);
      case 'prompt':
        return checkVar(path, a.variable);
      case 'newGame':
      case 'completeChapter':
        if (a.chapter) checkChapter(path, a.chapter);
        return;
      case 'startChapter': {
        checkChapter(path, a.chapter);
        // F8 (F8.09): a revisita começa num slide DO capítulo, com variáveis declaradas e do tipo
        if (a.at !== undefined) {
          if (!slides.has(a.at)) add(path, `slide inexistente: ${a.at}`, dangling);
          else if (slideChapter.get(a.at) !== a.chapter)
            add(path, `startChapter "at": o slide ${a.at} não é do capítulo ${a.chapter}`);
        }
        for (const [name, value] of Object.entries(a.set ?? {})) {
          const def = varDefs.get(name);
          if (!def) add(path, `startChapter "set": variável não declarada: ${name}`);
          else if (!valueFitsVariableType(def.type, value))
            add(path, `startChapter "set": o valor de "${name}" não combina com o tipo ${def.type}`);
        }
        return;
      }
      case 'startModule':
      case 'challenge':
        if (a.checkpoint) checkSlideRef(path, a.checkpoint);
        if (a.do === 'startModule' && !modules.has(a.module)) add(path, `módulo não declarado: ${a.module}`, 'warning');
        return;
      case 'runScript':
        if (!modules.has(a.module)) add(path, `módulo não declarado: ${a.module}`, 'warning');
        return;
      default:
        return;
    }
  };

  // W19 (fechamento; pedido 1 do grupo pipeline): o objeto ou a ação que cita um asset que EXISTE mas que o navegador
  // não mostra/toca (WMF/EMF, WMV, MIDI… — `kind: 'other'`) é aviso do VERIFICADOR (`asset.unsupportedFormat`, com
  // título e ajuda no painel — `webFormatIssue`/`webActionIssue` acima), não mais da integridade.

  // --- F5: personagens e layouts (uma vez cada) ---------------------------------------
  const characterIds = new Set<string>();
  project.characters.forEach((c, ci) => {
    const cp = `$.characters[${ci}]`;
    if (characterIds.has(c.id)) add(cp, `personagem duplicado: ${c.id}`);
    characterIds.add(c.id);
    for (const [key, asset] of [['icon', c.icon] as const, ...Object.entries(c.sprites ?? {})]) {
      if (asset === undefined) continue;
      const a = assets[asset];
      if (!a) add(cp, `personagem ${c.id} (${key}): asset inexistente ${asset}`);
      else if (a.kind !== 'image')
        add(cp, `personagem ${c.id} (${key}): o asset ${asset} não é imagem (${a.kind})`, 'warning');
    }
  });
  const layoutIds = new Set<string>();
  (project.layouts ?? []).forEach((l, li) => {
    const lp = `$.layouts[${li}]`;
    if (layoutIds.has(l.id)) add(lp, `layout duplicado: ${l.id}`);
    layoutIds.add(l.id);
    forEachLayoutAction(l, (a, site) => {
      checkAction(`${lp} ${site.where}${site.objectId ? ` (${site.objectId})` : ''}`, a);
    });
    for (const asset of collectLayoutAssetIds(l)) if (!assets[asset]) add(lp, `asset inexistente: ${asset}`);
    forEachObject(l.objects ?? [], (o) => {
      if (o.kind === 'image' && o.sensitive?.alt !== undefined)
        checkImageKind(`${lp} ${o.id}.sensitive.alt`, o.sensitive.alt, 'alternativa da imagem sensível');
    });
    const top = new Map((l.objects ?? []).map((o) => [o.id, o] as const));
    const all = new Map<ObjectId, SceneObject>();
    forEachObject(l.objects ?? [], (o) => all.set(o.id, o));
    (l.slots ?? []).forEach((slot, si) => {
      const sp = `${lp}.slots[${si}]`;
      const o = all.get(slot.object);
      if (!o) return add(sp, `vaga ${slot.role}: objeto inexistente no layout: ${slot.object}`);
      if (!top.has(o.id))
        return add(sp, `vaga ${slot.role}: o objeto tem de estar no TOPO do layout (fora de grupo): ${o.id}`);
      if (slot.role === 'dialogue' || slot.role === 'speaker') {
        if (o.kind !== 'shape') return add(sp, `vaga ${slot.role} precisa de uma forma com texto (veio ${o.kind})`);
        if (!o.text?.paragraphs[0]?.runs[0] && !o.text?.paragraphs[0]?.endStyle)
          add(sp, `vaga ${slot.role} sem texto modelo: a fala usa o estilo padrão`, 'warning');
      }
      if (slot.role === 'portrait' && o.kind !== 'image' && o.kind !== 'shape')
        add(sp, `vaga portrait precisa de imagem (ou forma) (veio ${o.kind})`);
      // depois da F8 (PE29): o encaixe só vale na vaga do retrato
      if (slot.fit !== undefined && slot.role !== 'portrait')
        add(sp, `vaga ${slot.role}: "fit" só vale na vaga portrait (ignorado)`, 'warning');
      if (slot.tint === 'line' && (o.kind === 'shape' || o.kind === 'image' || o.kind === 'media') && !o.line)
        add(sp, `tinta no contorno de um objeto sem contorno: ${o.id}`, 'warning');
    });
    const entered = new Set<ObjectId>();
    (l.entrances ?? []).forEach((e, ei) => {
      const ep = `${lp}.entrances[${ei}]`;
      if (!top.has(e.object)) add(ep, `entrada de objeto que não está no TOPO do layout: ${e.object}`);
      if (entered.has(e.object)) add(ep, `duas entradas para o mesmo objeto: ${e.object}`, 'warning');
      entered.add(e.object);
    });
  });

  const resolver = createSlideResolver((x) => slides.get(x));
  for (const [id, s] of slides) {
    const sp = `slide ${id}`;
    forEachAction(s, (a, site) => {
      const at = `${sp} ${site.where}${site.objectId ? ` (${site.objectId})` : ''}`;
      checkAction(at, a);
    });
    for (const asset of collectAssetIds(s)) if (!assets[asset]) add(sp, `asset inexistente: ${asset}`);
    if (s.bgm && !tracks.has(s.bgm.track)) add(`${sp}.bgm`, `faixa inexistente: ${s.bgm.track}`);
    const local = new Set<ObjectId>();
    forEachObject(s.objects, (o) => {
      local.add(o.id);
      if (o.kind === 'control' && o.control.type === 'textInput') checkVar(`${sp} ${o.id}`, o.control.variable);
      // F8 (F8.15): a alternativa de uma imagem sensível é imagem
      if (o.kind === 'image' && o.sensitive?.alt !== undefined)
        checkImageKind(`${sp} ${o.id}.sensitive.alt`, o.sensitive.alt, 'alternativa da imagem sensível');
    });
    // F8 (F8.03a): o retrato explícito da placa é imagem
    if (typeof s.line?.portrait === 'string') checkImageKind(`${sp}.line.portrait`, s.line.portrait, 'retrato da fala');
    // F5: cadeia de herança e referências locais contra o slide RESOLVIDO
    if (hasF5Fields(s)) {
      const chain = inheritanceChain(id, (x) => slides.get(x));
      let ok = true;
      if (chain.missing !== undefined) {
        ok = false;
        add(`${sp}.inherits`, `slide-base inexistente: ${chain.missing}`, dangling);
      } else if (chain.cycle) {
        ok = false;
        add(`${sp}.inherits`, `herança em ciclo: ${chain.ids.join(' → ')}`);
      } else if (chain.tooDeep) {
        ok = false;
        add(`${sp}.inherits`, `cadeia de herança com mais de ${chain.ids.length - 1} saltos`);
      }
      if (ok) {
        const r = resolver.resolve(project, id);
        forEachObject(r.slide.objects, (o) => local.add(o.id));
        for (const issue of r.issues) {
          if (issue.code === 'slot.noText') continue; // conferido uma vez, no layout
          const sev = RESOLVE_ISSUE_SEVERITY[issue.code];
          add(sp, issue.message, sev === 'dangling' ? dangling : sev);
        }
      }
    }
    const tl = s.timeline;
    if (tl) {
      const targets = [
        ...tl.main.flatMap((g) => g.effects),
        ...(tl.interactive ?? []).flatMap((q) => q.groups.flatMap((g) => g.effects)),
      ].flatMap((e) => [e.target.object, ...e.behaviors.flatMap((b) => (b.target ? [b.target.object] : []))]);
      for (const t of targets) if (!local.has(t)) add(`${sp}.timeline`, `alvo de efeito fora do slide: ${t}`);
      for (const q of tl.interactive ?? [])
        if (!local.has(q.trigger)) add(`${sp}.timeline`, `gatilho fora do slide: ${q.trigger}`);
    }
    const zone = s.touch?.startZone;
    const zoneIds = typeof zone === 'string' ? [zone] : Array.isArray(zone) ? zone : [];
    for (const z of zoneIds) if (!local.has(z)) add(`${sp}.touch`, `zona de início fora do slide: ${z}`);
    for (const item of s.choices?.items ?? [])
      if (!local.has(item)) add(`${sp}.choices`, `item de escolha fora do slide: ${item}`);
    for (const holder of [s.module, s.challenge])
      if (holder?.checkpoint) checkSlideRef(`${sp}.checkpoint`, holder.checkpoint);
    if (s.module && !modules.has(s.module.module))
      add(`${sp}.module`, `módulo não declarado: ${s.module.module}`, 'warning');
    // F6: regras e temporizadores do slide (as AÇÕES já passaram pelo `forEachAction` acima)
    checkLogic(sp, [s.timers, s.watches], s.watches);
  }

  // --- F6: Regras do Capítulo (uma vez por capítulo) ------------------------------------
  project.chapters.forEach((ch, ci) => {
    if (!ch.watches) return;
    const cp = `$.chapters[${ci}].watches`;
    checkLogic(cp, [ch.watches], ch.watches);
    forEachChapterAction(ch, (a, site) => checkAction(`${cp} ${site.where}`, a));
  });

  // --- F6: colunas tipadas das tabelas (com os dados, quando fornecidos) ------------------
  project.tables.forEach((t, ti) => {
    const data = opts.tables?.[t.id];
    if (!t.columns || data === undefined) return;
    const refCols = t.columns.filter((c) => c.type === 'slide' || c.type === 'asset' || c.type === 'track');
    if (!refCols.length) return;
    for (const { key, row } of tableRows(t, data))
      for (const c of refCols) {
        const v = row[c.name];
        if (v === undefined || v === null || v === '') continue;
        const tp = `$.tables[${ti}] (${t.id}) linha "${key}".${c.name}`;
        if (typeof v !== 'string') add(tp, `coluna ${c.type}: esperado texto, veio ${typeof v}`, 'warning');
        else if (c.type === 'slide' && !slides.has(v)) add(tp, `slide inexistente: ${v}`, 'warning');
        else if (c.type === 'asset' && !assets[v]) add(tp, `asset inexistente: ${v}`, 'warning');
        else if (c.type === 'track' && !tracks.has(v)) add(tp, `faixa inexistente: ${v}`, 'warning');
      }
  });

  // --- capa, faixas, redirecionamentos, correções -----------------------------------
  if (project.cover?.slide !== undefined) checkSlideRef('$.cover.slide', project.cover.slide);
  if (project.cover?.image !== undefined) {
    const a = assets[project.cover.image];
    if (!a) add('$.cover.image', `capa: asset inexistente ${project.cover.image}`);
    else if (a.kind !== 'image') add('$.cover.image', `capa: o asset ${project.cover.image} não é imagem (${a.kind})`);
  }
  // --- F8 (F8.05): tema do player ------------------------------------------------------
  const theme = project.player.theme;
  if (theme) {
    for (const id of themeAssetIds(theme)) {
      if (!assets[id]) add('$.player.theme.images', `tema: asset inexistente ${id}`);
      else checkImageKind('$.player.theme.images', id, 'tema');
    }
    for (const c of themeContrastIssues(theme))
      addCode(
        'theme.lowContrast',
        `$.player.theme.${c.palette}`,
        `tema: ${c.text} sobre ${c.surface} com contraste ${c.ratio}:1 (abaixo de 4,5:1)`,
      );
    if (opts.fontFamilies !== undefined)
      for (const f of themeUnknownFonts(theme, opts.fontFamilies, project.fonts.faces ?? []))
        addCode(
          'theme.font',
          `$.player.theme.fonts.${f.slot}`,
          `tema: a família "${f.family}" não é uma fonte livre do VNbobo nem uma fonte do projeto (fonts.faces)`,
        );
  }

  for (const t of project.tracks) if (!assets[t.asset]) add(`$.tracks`, `faixa ${t.id}: asset inexistente ${t.asset}`);
  for (const [from, to] of Object.entries(project.redirects?.slides ?? {})) {
    if (slides.has(from)) add('$.redirects.slides', `redireciona um slide que existe: ${from}`, 'warning');
    checkSlideRef('$.redirects.slides', to);
  }
  for (const [from, to] of Object.entries(project.redirects?.objects ?? {})) {
    if (objects.has(from)) add('$.redirects.objects', `redireciona um objeto que existe: ${from}`, 'warning');
    if (!objects.has(to)) add('$.redirects.objects', `objeto inexistente: ${to}`, dangling);
  }
  (project.saveFixups ?? []).forEach((f, fi) => {
    for (const op of f.ops) checkVar(`$.saveFixups[${fi}]`, op.variable);
    if (project.contentVersion !== undefined && f.before > project.contentVersion)
      add(`$.saveFixups[${fi}].before`, `before (${f.before}) > contentVersion (${project.contentVersion})`, 'warning');
  });

  // --- F7 (W15): imagens derivadas e nomes dos módulos de script (AVISOS) ----------------
  // `derivedFrom` órfão/a si mesmo/em ciclo (G13 — a derivada continua valendo sozinha; o Redefinir não volta)
  for (const d of derivationIssues(assets)) add(`$.assets.${d.asset}.derivedFrom`, d.message, 'warning');
  // o ID de um script vira `game/scripts/<id>.js`: a CLI RECUSA o build com a mesma frase (pedido 4 da L04-A)
  for (const m of scriptModuleIdIssues(project.modules ?? [])) add(`$.modules[${m.index}].id`, m.message, 'warning');
  return issues;
}
