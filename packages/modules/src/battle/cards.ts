/**
 * Dados e desenho das CARTAS (batalha, deck da pausa e loja — os três da G1). Puro sobre a API pública:
 * leitura das tabelas do projeto (`ctx.table`) em estruturas tipadas e o `nCarta`/`nCartinha` do
 * CartaCore (imagem, ícone de tipo, nome, descrição) num grupo de carta achado pelo nome.
 *
 * Tabelas (o importador grava a partir dos `.lab`): cartas = objeto por nome `{ Tipo, Poder, Desc, image }`;
 * inimigos = objeto por nome `{ hp, reward, deck[] }`; tipos = objeto por tipo `{ image }`; loja = lista
 * `[{ name, price }]` (ou `[nome, preço]`, a forma do `.lab`).
 */
import type { JsonObject, JsonValue } from '@vnbobo/format';
import type { ObjectApi } from '@vnbobo/runtime/core';
import { findDeep } from '../kit/sprites.ts';

export interface CardDef {
  name: string;
  type: string;
  power: number;
  desc: string;
  /** Asset da imagem (ou null se a tabela não tem). */
  image: string | null;
}

export type CardTable = ReadonlyMap<string, CardDef>;

export interface EnemyDef {
  name: string;
  hp: number;
  /** Recompensa (só para MOSTRAR no overlay: quem aplica é a ação do resultado — FORMATO §5.5). */
  reward: number;
  /** Deck (com repetidos: pesam mais no sorteio). */
  deck: string[];
}

export interface ShopItem {
  name: string;
  price: number;
}

const isObject = (v: JsonValue | undefined): v is JsonObject =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const num = (v: JsonValue | undefined): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
};

const str = (v: JsonValue | undefined): string | null => (typeof v === 'string' ? v : null);

/** Primeiro campo presente entre os nomes dados (o `.lab` usa `Tipo`/`Poder`/`Desc`). */
const field = (o: JsonObject, ...keys: string[]): JsonValue | undefined => {
  for (const k of keys) if (Object.hasOwn(o, k)) return o[k];
  return undefined;
};

/** Tabela de cartas → mapa por nome (linhas sem tipo ou poder numérico ficam de fora). */
export function readCardTable(raw: JsonValue): Map<string, CardDef> {
  const out = new Map<string, CardDef>();
  if (!isObject(raw)) return out;
  for (const [name, row] of Object.entries(raw)) {
    if (!isObject(row)) continue;
    const type = str(field(row, 'Tipo', 'type'));
    const power = num(field(row, 'Poder', 'power'));
    if (type === null || power === null) continue;
    out.set(name, {
      name,
      type,
      power,
      desc: str(field(row, 'Desc', 'desc')) ?? '',
      image: str(field(row, 'image')),
    });
  }
  return out;
}

/** Tabela de ícones de tipo → mapa tipo → asset. */
export function readTypeImages(raw: JsonValue): Map<string, string> {
  const out = new Map<string, string>();
  if (!isObject(raw)) return out;
  for (const [type, row] of Object.entries(raw)) {
    const img = isObject(row) ? str(row['image']) : str(row);
    if (img) out.set(type, img);
  }
  return out;
}

/** Inimigo pelo nome (`null` = não existe ou linha inválida). */
export function readEnemy(raw: JsonValue, name: string): EnemyDef | null {
  if (!isObject(raw) || !Object.hasOwn(raw, name)) return null;
  const row = raw[name];
  if (!isObject(row)) return null;
  const hp = num(row['hp']);
  const deckRaw = row['deck'];
  if (hp === null || hp <= 0 || !Array.isArray(deckRaw)) return null;
  const deck = deckRaw.filter((c): c is string => typeof c === 'string');
  return { name, hp, reward: num(row['reward']) ?? 0, deck };
}

/** Lista de nomes de uma variável de lista (o deck da série). Não-texto fica de fora. */
export function readDeck(value: JsonValue): string[] {
  return Array.isArray(value) ? value.filter((c): c is string => typeof c === 'string') : [];
}

/** Itens da loja, na ordem da tabela. */
export function readShop(raw: JsonValue): ShopItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ShopItem[] = [];
  for (const row of raw) {
    let name: string | null = null;
    let price: number | null = null;
    if (Array.isArray(row)) {
      name = str(row[0]);
      price = num(row[1]);
    } else if (isObject(row)) {
      name = str(row['name']);
      price = num(row['price']);
    }
    if (name !== null && price !== null) out.push({ name, price });
  }
  return out;
}

/**
 * Pinta um grupo de carta (`nCarta` / `nCartinha` do CartaCore): imagem, ícone do tipo, nome, descrição
 * e o nome escondido (`holder`: o texto de fonte 1 que o VBA lia no clique). Filhos que o grupo não
 * tem (a miniatura não tem nome/descrição) são ignorados.
 */
export function paintCard(group: ObjectApi, card: CardDef, types: ReadonlyMap<string, string>, holder?: string): void {
  const img = findDeep(group, 'Imagem');
  if (img && card.image) img.setImage(card.image);
  const icon = findDeep(group, 'Tipo');
  const typeImage = types.get(card.type);
  if (icon && typeImage) icon.setImage(typeImage);
  const nome = findDeep(group, 'Nome');
  if (nome) nome.text = card.name;
  const desc = findDeep(group, 'Desc');
  if (desc) desc.text = card.desc;
  if (holder) {
    const h = findDeep(group, holder);
    if (h) h.text = card.name;
  }
}
