/**
 * Palco com o MESMO @vnbobo/render do player (happy-dom): montar, trocar sem acumular raízes,
 * pedido superado é descartado, `dispose` limpa.
 */
import { describe, expect, it } from 'vitest';
import { createSlideHost } from '../src/canvas/host.ts';
import { fixtureDoc } from './support.ts';

const assets = { imageUrl: () => 'data:,', mediaUrl: () => 'data:,' };

describe('createSlideHost', () => {
  it('monta o slide e troca pelo próximo sem deixar a raiz antiga', async () => {
    const doc = fixtureDoc();
    const el = document.createElement('div');
    document.body.appendChild(el);
    const host = createSlideHost(el, { project: doc.project, assets, mode: 'editor' }, { readyTimeoutMs: 50 });
    const v1 = await host.show(doc.slides['demo.s256']!);
    expect(v1?.root.dataset['nvSlide']).toBe('demo.s256');
    expect(v1?.get('demo.s256/3')).toBeTruthy();
    expect(v1?.root.style.opacity).toBe('');
    const v2 = await host.show(doc.slides['demo.s257']!);
    expect(el.querySelectorAll('.nv-slide')).toHaveLength(1);
    expect(v2?.objects.size).toBe(4); // caixa, grupo, seta, forma livre
    host.dispose();
    expect(el.querySelectorAll('.nv-slide')).toHaveLength(0);
    el.remove();
  });

  it('pedido superado por outro mais novo é descartado', async () => {
    const doc = fixtureDoc();
    const el = document.createElement('div');
    const host = createSlideHost(el, { project: doc.project, assets, mode: 'editor' }, { readyTimeoutMs: 30 });
    const a = host.show(doc.slides['demo.s256']!);
    const b = host.show(doc.slides['demo.s259']!);
    expect(await a).toBeNull();
    expect((await b)?.slide.id).toBe('demo.s259');
    expect(el.querySelectorAll('.nv-slide')).toHaveLength(1);
    host.dispose();
  });
});
