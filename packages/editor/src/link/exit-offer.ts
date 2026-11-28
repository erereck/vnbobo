/**
 * "Animações da base não herdam" (FORMATO §5.3.1): o palco herdado é o ESTADO GRAVADO, então um objeto
 * que a timeline do slide de cima faz SAIR continua no palco da fala nova. Depois de uma Nova Fala ou de
 * um Novo passo de movimento que herda do slide em que o autor estava, a barra OFERECE tirá-lo (PLANO_F5
 * V02: "a Nova Fala oferece removê-lo") — botão da mensagem = o comando `link.removeExited` ("Daqui em
 * diante" a partir da fala nova).
 *
 * PURO: compara o documento de antes × depois da entrada da história.
 */
import type { ObjectId, SlideId } from '@vnbobo/format';
import type { EditorDoc } from '../doc/model.ts';
import { rawSlide, walkObjects } from '../doc/slide-view.ts';

export interface ExitOffer {
  /** A fala nova. */
  readonly slide: SlideId;
  /** Os objetos que saem com animação no slide de cima e continuam no palco da fala nova. */
  readonly ids: readonly ObjectId[];
}

/**
 * A oferta para a entrada que acabou de criar `slide` (o selecionado depois) herdando de `from` (o
 * selecionado antes). `null` = não é um slide novo que herda do de antes, ou nada sai no de cima.
 */
export function exitOffer(
  before: EditorDoc,
  after: EditorDoc,
  slide: SlideId | null,
  from: SlideId | null,
): ExitOffer | null {
  if (!slide || !from || before.slides[slide] || !after.slides[slide]) return null;
  if (rawSlide(after, slide)?.inherits?.from !== from) return null;
  const src = rawSlide(after, from);
  const exits = new Set<ObjectId>();
  for (const g of src?.timeline?.main ?? [])
    for (const e of g.effects) if (e.class === 'exit') exits.add(e.target.object);
  if (!exits.size) return null;
  const ids: ObjectId[] = [];
  walkObjects(after, slide, (o) => {
    if (exits.has(o.id)) ids.push(o.id);
  });
  return ids.length ? { slide, ids } : null;
}

/** A frase da barra (pt-BR), com os nomes como aparecem no Painel de Seleção. */
export function exitOfferText(doc: EditorDoc, offer: ExitOffer): string {
  const names: string[] = [];
  walkObjects(doc, offer.slide, (o) => {
    if (offer.ids.includes(o.id)) names.push(`"${o.name || o.id}"`);
  });
  const one = names.length === 1;
  return `No slide de cima, ${names.join(', ')} ${one ? 'sai' : 'saem'} com uma animação, mas ${one ? 'continua' : 'continuam'} no palco deste (animações não herdam).`;
}
