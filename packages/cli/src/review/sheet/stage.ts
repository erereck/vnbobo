/**
 * "O que está no palco nesta caixa" (F8.13a): o resumo da folha de revisão a partir do que o player DESENHOU
 * (`pageProbe`) — fundo, tela cheia, personagens com expressão e vaga, outros objetos. Nada é deduzido do formato além
 * de dar NOME ao que foi desenhado:
 *
 * - personagem: a identidade `pers:<COD>` do gerador do roteiro, ou a imagem ser um sprite/ícone de `characters[]`
 *   (projetos do editor e importados), ou a etiqueta `personagem`;
 * - tela cheia: a identidade `tela:<alias>`, ou uma imagem cobrindo ≥ 90 % do palco que não é a de baixo de todas;
 * - fundo: a imagem de fundo do slide resolvido, ou a identidade `fundo:<alias>`, ou a imagem de tela inteira de baixo;
 * - um personagem pintado ABAIXO de uma tela cheia aberta está coberto (aparece como "sob a tela").
 *
 * Os objetos do layout (caixa de fala, nome, retrato, ▶) ficam de fora: a fala está na própria linha da folha.
 */
import type { Character, Project } from '@vnbobo/format';
import { SHEET_CONFIG } from './config.ts';
import { assetLabel, type SheetBox } from './model.ts';
import type { ProbeItem } from './page.ts';

export interface StageCharacter {
  /** ID do personagem no projeto (`null` = imagem com etiqueta de personagem sem cadastro). */
  id: string | null;
  name: string;
  /** Chave do sprite (`casual/sorriso`, `neutra`…), quando a imagem é um sprite cadastrado. */
  expression?: string;
  /** Vaga pelo centro: esquerda / centro / direita. */
  slot: 'esquerda' | 'centro' | 'direita';
  /** Centro x em % do palco. */
  xPct: number;
  /** Pintado abaixo de uma tela cheia aberta. */
  covered: boolean;
}

export interface StageSummary {
  background: string | null;
  fullscreen: string | null;
  characters: StageCharacter[];
  /** Outras imagens/objetos desenhados (nome). */
  others: string[];
  /** A caixa é falada por um personagem que NÃO está visível no palco. */
  offstage: boolean;
}

const prefixed = (identity: string | undefined, prefix: string): string | null =>
  identity?.startsWith(prefix) ? identity.slice(prefix.length) : null;

/** Quem é o personagem de um objeto desenhado. */
function characterOf(
  it: ProbeItem,
  chars: readonly Character[],
): { c: Character | null; code: string; expression?: string } | null {
  if (it.asset)
    for (const c of chars) {
      for (const [k, a] of Object.entries(c.sprites ?? {})) if (a === it.asset) return { c, code: c.id, expression: k };
      if (c.icon === it.asset) return { c, code: c.id };
    }
  const code = prefixed(it.identity, 'pers:');
  if (code !== null) {
    const low = code.toLowerCase();
    const c = chars.find((x) => x.id.toLowerCase() === low || x.name.toLowerCase() === low) ?? null;
    return { c, code };
  }
  if (it.tags?.includes('personagem')) return { c: null, code: it.name ?? it.id };
  return null;
}

export function summarizeStage(project: Project, box: SheetBox, items: readonly ProbeItem[]): StageSummary {
  const stage = project.stage;
  const area = stage.w * stage.h;
  const chars = project.characters;
  const own = items.filter((i) => !box.layoutObjects.has(i.id)).sort((a, b) => a.z - b.z);
  const covers = (i: ProbeItem): boolean => {
    const ix = Math.max(0, Math.min(i.x + i.w, stage.w) - Math.max(i.x, 0));
    const iy = Math.max(0, Math.min(i.y + i.h, stage.h) - Math.max(i.y, 0));
    return (ix * iy) / area >= SHEET_CONFIG.fullscreenCover;
  };
  let background: string | null = box.background ? assetLabel(project, box.background) : null;
  let fullscreen: { label: string; z: number } | null = null;
  const characters: { ch: StageCharacter; z: number }[] = [];
  const others: string[] = [];
  const fullImages = own.filter((i) => i.kind === 'image' && covers(i));
  const bottomFull = fullImages[0];
  for (const it of own) {
    if (it.kind === 'group') continue;
    const bgAlias = prefixed(it.identity, 'fundo:');
    if (bgAlias !== null) {
      background = bgAlias;
      continue;
    }
    const tela = prefixed(it.identity, 'tela:');
    const who = tela === null ? characterOf(it, chars) : null;
    if (who) {
      const cx = (it.x + it.w / 2) / stage.w;
      characters.push({
        z: it.z,
        ch: {
          id: who.c?.id ?? null,
          name: who.c?.name ?? who.code,
          ...(who.expression ? { expression: who.expression } : {}),
          slot: cx < SHEET_CONFIG.slotLeft ? 'esquerda' : cx > SHEET_CONFIG.slotRight ? 'direita' : 'centro',
          xPct: Math.round(cx * 100),
          covered: false,
        },
      });
      continue;
    }
    const label = it.asset ? assetLabel(project, it.asset) : (it.name ?? it.id);
    if (tela !== null) {
      fullscreen = { label: tela, z: it.z };
      continue;
    }
    if (it.kind === 'image' && covers(it)) {
      // a imagem de tela inteira de baixo, sem fundo de imagem no slide, É o fundo; acima de outra, é tela cheia
      if (it === bottomFull && !background) background = label;
      else fullscreen = { label, z: it.z };
      continue;
    }
    others.push(label);
  }
  const fs = fullscreen;
  for (const c of characters) if (fs && c.z < fs.z) c.ch.covered = true;
  const visible = characters.filter((c) => !c.ch.covered);
  const offstage = box.speaker !== null && !visible.some((c) => c.ch.id === box.speaker);
  return {
    background,
    fullscreen: fs?.label ?? null,
    characters: characters.map((c) => c.ch),
    others,
    offstage,
  };
}
