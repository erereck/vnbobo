/**
 * IDs criados pelo editor (FORMATO §3): slides `<capítulo>.s<ULID>`, objetos
 * `<slide>/<ULID>`. O prefixo é o espaço de nomes onde o ID NASCEU; IDs nunca mudam depois.
 * Copiar (Ctrl+D, colar) = IDs novos + referências internas acompanhando (`remapIds`).
 */
import {
  forEachObject,
  objectId as makeObjectId,
  remapIds,
  slideId as makeSlideId,
  type ChapterId,
  type ObjectId,
  type SceneObject,
  type Slide,
  type SlideId,
} from '@vnbobo/format';

export function newSlideId(chapter: ChapterId, newUlid: () => string): SlideId {
  return makeSlideId(chapter, newUlid());
}

export function newObjectId(slide: SlideId, newUlid: () => string): ObjectId {
  return makeObjectId(slide, newUlid());
}

/**
 * Cópia independente de um slide (Ctrl+D do PowerPoint): ID novo para o slide e para TODOS os
 * objetos (inclusive filhos de grupos); referências internas (efeitos, gatilhos, escolhas, zona
 * de toque, ações que apontam para o próprio slide/objetos) acompanham; referências a OUTROS
 * slides ficam iguais. Nomes e `identity` são copiados (o Morph casa por nome+conteúdo, como no
 * PowerPoint). `origin` do SLIDE sai (a cópia não é o slide N do .pptm); a dos objetos fica
 * (descreve de onde veio o conteúdo e guarda `origin.raw` para migrações).
 */
export function duplicateSlide(slide: Slide, newId: SlideId, newUlid: () => string): Slide {
  const objects = new Map<string, string>();
  forEachObject(slide.objects, (o) => objects.set(o.id, makeObjectId(newId, newUlid())));
  const copy = remapIds(slide, { slides: new Map([[slide.id, newId]]), objects });
  delete copy.origin;
  return copy;
}

/**
 * Cópias de objetos para o slide `target` (Ctrl+D/colar de objetos): IDs novos (com os filhos),
 * referências ENTRE os copiados acompanham. Devolve as cópias e o mapa antigo → novo.
 *
 * As cópias são INDEPENDENTES (como no PowerPoint): perdem a `identity` e a linhagem `aliases` da F5
 * (delas e dos filhos — FORMATO §5.3.5) — senão ações `{ identity }`, o estado do mundo gravado no ID
 * do original e o Morph atingiriam original e cópia ao mesmo tempo. `keepIdentity` só para mover entre
 * slides (recortar/colar do MESMO objeto: identidade e linhagem ficam).
 */
export function duplicateObjects(
  objects: readonly SceneObject[],
  target: SlideId,
  newUlid: () => string,
  opts: { keepIdentity?: boolean } = {},
): { copies: SceneObject[]; map: Map<ObjectId, ObjectId> } {
  const map = new Map<ObjectId, ObjectId>();
  forEachObject(objects, (o) => map.set(o.id, makeObjectId(target, newUlid())));
  const holder: Slide = {
    id: target,
    hidden: false,
    background: { type: 'none' },
    objects: [...objects],
    advance: { onClick: false },
  };
  const copies = remapIds(holder, { objects: map }).objects;
  if (!opts.keepIdentity) {
    forEachObject(copies, (o) => {
      delete o.identity;
      delete o.aliases;
    });
  }
  return { copies, map };
}

/** Todos os IDs de objeto de uma subárvore (o objeto e os filhos). */
export function subtreeIds(o: SceneObject): ObjectId[] {
  const out: ObjectId[] = [];
  forEachObject([o], (x) => out.push(x.id));
  return out;
}
