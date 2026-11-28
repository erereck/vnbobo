/**
 * Simulação PURA de uma sala do labirinto (sem objetos, sem hospedeiro): o "ponto quente" (a ponta do
 * pino `Local`, o cursor do VBA) anda pela sala e a simulação devolve EVENTOS que o `index.ts` liga aos
 * objetos e aos resultados. Dono: G2.
 *
 * Regras (VBA `Labirinto`/`Labirinto2`, com a correção do toque — DECISOES #8):
 * - cada movimento é VARRIDO em passos de `stepPt` (rules `sweepPoints`): o 1º ponto fora do caminho
 *   volta o avatar ao INÍCIO (`reset`) e encerra o movimento (o VBA teleportava o cursor ao `$ActTp`);
 * - passar por uma chave `%` pega (`key`; o VBA pedia clique em cima — aqui encostar basta);
 * - passar por um encontro ARMADO (`*`) dispara a batalha (`encounter`, com o ponto exato: a volta da
 *   batalha põe o avatar ali) e encerra o movimento;
 * - portal/saída: ENTRAR na caixa deixa ao alcance (`reach`, o módulo destaca); SOLTAR o dedo/botão
 *   ou tocar com ele ao alcance entra (`release` → `portal`/`exit`) — o clique do VBA;
 * - o que já contém o ponto quando ele CHEGA (início, volta da batalha, teleporte) fica bloqueado até
 *   o ponto sair: chegar pelo `$2` em cima do portal de volta não te manda de volta, e nascer em cima
 *   de um encontro não dispara batalha.
 */
import type { Rect } from '@vnbobo/format';
import { contains, type Point } from '../kit/collide.ts';
import { onPath, sweepPoints } from './rules.ts';

export interface MazePortal {
  /** Nome do objeto (`"826.1"`) — vira o resultado `portal-826_1` (`outcomeName`). */
  name: string;
  room: number;
  spawn: number;
  box: Rect;
}

export interface MazeItem {
  id: string;
  box: Rect;
}

/** Sala já lida dos objetos (caixas em pt do palco). */
export interface MazeLayout {
  /** Caixas seguras VISÍVEIS (inclui o caminho final quando aberto). */
  safe: Rect[];
  portals: MazePortal[];
  /** Saídas (`TP FINAL`, `Porta`). */
  exits: MazeItem[];
  /** Chaves ainda no chão. */
  keys: MazeItem[];
  /** Encontros ARMADOS nesta visita. */
  encounters: MazeItem[];
}

export type MazeEvent =
  | { type: 'reset'; at: Point }
  | { type: 'key'; id: string }
  | { type: 'encounter'; id: string; at: Point }
  | { type: 'reach'; target: string; on: boolean }
  | { type: 'portal'; portal: MazePortal }
  | { type: 'exit'; id: string };

const portalKey = (p: MazePortal): string => `portal:${p.name}@${p.box.x},${p.box.y}`;
const exitKey = (e: MazeItem): string => `exit:${e.id}`;

export class MazeSim {
  /** Ponto quente atual (pt do palco). */
  pos: Point;
  /** Início da sala (para onde `reset` volta). */
  start: Point;
  private readonly stepPt: number;
  private safe: Rect[];
  private readonly portals: MazePortal[];
  private readonly exits: MazeItem[];
  private keys: MazeItem[];
  private encounters: MazeItem[];
  /** Portais/saídas ao alcance (entraram na caixa vindo de fora). */
  private readonly inReach = new Set<string>();
  /** Caixas que já continham o ponto quando ele chegou (bloqueadas até ele sair). */
  private readonly blocked = new Set<string>();

  constructor(layout: MazeLayout, opts: { start: Point; pos?: Point; stepPt?: number }) {
    this.safe = [...layout.safe];
    this.portals = [...layout.portals];
    this.exits = [...layout.exits];
    this.keys = [...layout.keys];
    this.encounters = [...layout.encounters];
    this.start = { ...opts.start };
    this.pos = { ...(opts.pos ?? opts.start) };
    this.stepPt = opts.stepPt ?? 4;
    this.arrive(this.pos);
  }

  /** O ponto está no caminho agora? */
  onPath(p: Point = this.pos): boolean {
    return onPath(p, this.safe);
  }

  /** Troca as caixas seguras (o caminho final apareceu). */
  setSafe(safe: readonly Rect[]): void {
    this.safe = [...safe];
  }

  /** Chaves ainda no chão / encontros ainda armados (cópias). */
  get remainingKeys(): readonly MazeItem[] {
    return this.keys;
  }
  get armedEncounters(): readonly MazeItem[] {
    return this.encounters;
  }

  /** Alvo (portal/saída) ao alcance agora, se houver. */
  reachable(): { portal?: MazePortal; exit?: MazeItem } | null {
    for (const p of this.portals) if (this.inReach.has(portalKey(p)) && contains(p.box, this.pos)) return { portal: p };
    for (const e of this.exits) if (this.inReach.has(exitKey(e)) && contains(e.box, this.pos)) return { exit: e };
    return null;
  }

  /**
   * Leva o ponto quente até `to`, varrendo. Para no 1º evento terminal (`reset`, `encounter`); os
   * outros (`key`, `reach`) vêm na ordem em que aconteceram.
   */
  move(to: Point): MazeEvent[] {
    const events: MazeEvent[] = [];
    if (to.x === this.pos.x && to.y === this.pos.y) return events;
    for (const q of sweepPoints(this.pos, to, this.stepPt)) {
      if (!onPath(q, this.safe)) {
        this.reset(events);
        return events;
      }
      this.pos = q;
      for (const k of [...this.keys])
        if (contains(k.box, q)) {
          this.keys = this.keys.filter((x) => x !== k);
          events.push({ type: 'key', id: k.id });
        }
      const enc = this.encounters.find((e) => contains(e.box, q) && !this.blocked.has(`enc:${e.id}`));
      if (enc) {
        this.encounters = this.encounters.filter((e) => e !== enc);
        this.updateReach(q, events);
        events.push({ type: 'encounter', id: enc.id, at: { ...q } });
        return events;
      }
      this.updateReach(q, events);
    }
    return events;
  }

  /** Soltou o dedo/botão (ou tocou): entra no portal/saída ao alcance, se houver. */
  release(): MazeEvent | null {
    const r = this.reachable();
    if (r?.portal) return { type: 'portal', portal: r.portal };
    if (r?.exit) return { type: 'exit', id: r.exit.id };
    return null;
  }

  /** Volta ao início (fora do caminho, ou o jogador pediu). */
  reset(events: MazeEvent[] = []): MazeEvent[] {
    this.clearReach(events);
    this.pos = { ...this.start };
    this.arrive(this.pos);
    events.push({ type: 'reset', at: { ...this.start } });
    return events;
  }

  /** Teleporte dentro da sala (portal para a própria sala): o ponto de chegada vira o novo início. */
  teleport(to: Point, events: MazeEvent[] = []): MazeEvent[] {
    this.clearReach(events);
    this.start = { ...to };
    this.pos = { ...to };
    this.arrive(this.pos);
    return events;
  }

  private arrive(p: Point): void {
    this.blocked.clear();
    for (const x of this.portals) if (contains(x.box, p)) this.blocked.add(portalKey(x));
    for (const e of this.exits) if (contains(e.box, p)) this.blocked.add(exitKey(e));
    for (const e of this.encounters) if (contains(e.box, p)) this.blocked.add(`enc:${e.id}`);
  }

  private clearReach(events: MazeEvent[]): void {
    for (const t of this.inReach) events.push({ type: 'reach', target: t, on: false });
    this.inReach.clear();
  }

  private updateReach(q: Point, events: MazeEvent[]): void {
    const visit = (key: string, box: Rect): void => {
      const inside = contains(box, q);
      if (!inside) {
        this.blocked.delete(key);
        if (this.inReach.delete(key)) events.push({ type: 'reach', target: key, on: false });
      } else if (!this.blocked.has(key) && !this.inReach.has(key)) {
        this.inReach.add(key);
        events.push({ type: 'reach', target: key, on: true });
      }
    };
    for (const p of this.portals) visit(portalKey(p), p.box);
    for (const e of this.exits) visit(exitKey(e), e.box);
    for (const e of this.encounters) if (!contains(e.box, q)) this.blocked.delete(`enc:${e.id}`);
  }
}

/** Chave estável de um alvo (portal/saída) para casar com `reach` (o `index.ts` destaca o objeto). */
export function reachKeyOfPortal(p: MazePortal): string {
  return portalKey(p);
}
export function reachKeyOfExit(e: MazeItem): string {
  return exitKey(e);
}
