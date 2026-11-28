/**
 * Comandos do VERIFICAR JOGO (E13). Hoje um só: **Converter links relativos em fixos** — o botão
 * "Converter em links fixos" do grupo "Links 'Próximo/Anterior' fora das falas" do painel Verificar
 * (docs/EDITOR.md §8.7: "O Verificar ganha 'Converter links relativos de hubs' com um clique").
 *
 * Cada `next`/`prev` explícito vira `goto` para o destino que ele tem AGORA (`resolveSequential` no
 * documento de antes do comando), numa entrada só da história. O `fixRelativeLinks` do E01 não serve
 * aqui: ele fixa o destino ANTIGO de um aviso e pula, de propósito, o link que já leva ao destino
 * pedido — exatamente o caso de todos estes (pedido ao arquiteto no CONTRACT, seção E13). A troca da
 * ação reaproveita `fixedRelativeLinks` (mesma busca por ordinal + lugar, mesmos patches de chave de
 * topo). Link que não existe mais, que mudou de lugar ou que não tem destino (o `prev` do 1º slide,
 * o `next` do último) fica como está; nenhum convertido = recusa.
 */
import { resolveSequential, type ObjectId, type SlideId } from '@vnbobo/format';
import { baseDoc, CommandError, defineCommand, type ContractSamples } from '../command.ts';
import { docIndex } from '../model.ts';
import { fixedRelativeLinks, type RelativeLinkFix, type RelativeNav } from '../refs.ts';
import { patchObject, viewSlide, type ObjectPatch } from '../slide-view.ts';

export interface PinnedLink {
  readonly slide: SlideId;
  /** Ordinal de `relativeLinksOf` (e o lugar, para não converter outro link no lugar deste). */
  readonly ordinal: number;
  readonly nav: RelativeNav;
  readonly where?: string;
  readonly objectId?: ObjectId;
}

export interface PinRelativeLinksArgs {
  readonly links: readonly PinnedLink[];
}

export const pinRelativeLinks = defineCommand<PinRelativeLinksArgs>({
  id: 'verify.pinRelativeLinks',
  label: (a) => (a.links.length > 1 ? 'Converter links em fixos' : 'Converter link em fixo'),
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const index = docIndex(base.project);
    const bySlide = new Map<SlideId, RelativeLinkFix[]>();
    for (const l of args.links) {
      const to = index.location.has(l.slide) ? resolveSequential(index, l.slide, l.nav) : null;
      if (!to) continue;
      const list = bySlide.get(l.slide) ?? [];
      list.push({
        slide: l.slide,
        ordinal: l.ordinal,
        nav: l.nav,
        to,
        ...(l.where !== undefined ? { where: l.where } : {}),
        ...(l.objectId !== undefined ? { objectId: l.objectId } : {}),
      });
      bySlide.set(l.slide, list);
    }
    let count = 0;
    for (const [sid, fixes] of bySlide) {
      const view = viewSlide(base, sid);
      if (!view) continue;
      const fixed = fixedRelativeLinks(view, fixes);
      if (!fixed) continue;
      count += fixed.count;
      for (const [oid, keys] of fixed.objects) patchObject(draft, sid, oid, keys as ObjectPatch);
      const slide = draft.slides[sid] as unknown as Record<string, unknown>;
      for (const [k, v] of Object.entries(fixed.slide)) slide[k] = v;
    }
    if (!count) throw new CommandError('Os links mudaram desde a verificação: nada para converter.');
    const missed = args.links.length - count;
    if (missed > 0)
      ctx.warn(
        `${missed} ${missed === 1 ? 'link mudou' : 'links mudaram'} desde a verificação e ${missed === 1 ? 'ficou' : 'ficaram'} como ${missed === 1 ? 'estava' : 'estavam'} — verifique de novo.`,
      );
  },
});

export const CONTRACT_SAMPLES: ContractSamples = {
  // o `next` do botão do 2º slide do projeto sintético (leva ao 4º: o 3º é oculto)
  'verify.pinRelativeLinks': (f) => [{ links: [{ slide: f.otherSlide, ordinal: 0, nav: 'next' }] }],
};
