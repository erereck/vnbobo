/**
 * G14 (PLANO_F7 §2.2, trecho F — F7 L1 4; aplicado pelo arquiteto da F6 de plantão na W13 onda 2): o `alt` que é só o
 * NOME de um arquivo de mídia (o PowerPoint grava o nome da imagem inserida como descrição) não vai para o site
 * publicado — nem nos pedaços (`publishReplacer`) nem nos objetos dos LAYOUTS (`publishedProject`, que moram no
 * `project.json`). Uma descrição de verdade fica. Projeto SINTÉTICO (a fixture `vn` do formato).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Project, SceneObject } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { publishReplacer, publishedProject } from '../src/commands/build.ts';
import { PUBLISH_CONFIG } from '../src/config.ts';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const vnProject = (): Project =>
  JSON.parse(readFileSync(join(ROOT, 'packages', 'format', 'fixtures', 'vn', 'project.json'), 'utf8')) as Project;

const image = (id: string, alt: string): SceneObject =>
  ({ id, kind: 'image', x: 0, y: 0, w: 10, h: 10, image: { asset: 'a1' }, alt }) as unknown as SceneObject;

describe('G14 — `alt` com nome de arquivo de mídia fora do site publicado', () => {
  it('a regra: nomes de mídia saem; descrições ficam', () => {
    for (const name of ['imagem3.png', 'Foto 1.JPG', ' som.mp3 ', 'video.webm', 'desenho.emf'])
      expect(PUBLISH_CONFIG.altFileName.test(name.trim()), name).toBe(true);
    for (const text of ['Porta do quarto', 'png', 'Mapa do tesouro.', 'arquivo.txt'])
      expect(PUBLISH_CONFIG.altFileName.test(text.trim()), text).toBe(false);
  });

  it('pedaços (`publishReplacer`): `alt: "imagem3.png"` sai, `alt: "Porta do quarto"` fica; o resto do objeto igual', () => {
    const slide = {
      id: 'cena.s1',
      objects: [image('cena.s1/1', 'imagem3.png'), image('cena.s1/2', 'Porta do quarto')],
    };
    const out = JSON.parse(JSON.stringify(slide, publishReplacer)) as { objects: Record<string, unknown>[] };
    expect(out.objects[0]).not.toHaveProperty('alt');
    expect(out.objects[0]).toMatchObject({ id: 'cena.s1/1', kind: 'image', image: { asset: 'a1' } });
    expect(out.objects[1]?.['alt']).toBe('Porta do quarto');
    // uma chave `alt` FORA de um objeto (ex.: um valor qualquer) não é tocada
    expect(JSON.parse(JSON.stringify({ meta: { alt: 'x.png' } }, publishReplacer))).toEqual({ meta: { alt: 'x.png' } });
  });

  it('`publishedProject`: o mesmo nos objetos dos LAYOUTS; o projeto (local) continua completo', () => {
    const project = vnProject();
    const layout = project.layouts?.[0];
    expect(layout).toBeDefined();
    layout!.objects = [
      ...(layout!.objects ?? []),
      image('layout:x/9', 'Retrato.PNG'),
      image('layout:x/10', 'Ana sorrindo'),
    ];
    const pub = publishedProject(project);
    const objs = pub.layouts?.[0]?.objects ?? [];
    expect(objs.find((o) => o.id === 'layout:x/9')).not.toHaveProperty('alt');
    expect(objs.find((o) => o.id === 'layout:x/10')?.alt).toBe('Ana sorrindo');
    expect(layout!.objects.find((o) => o.id === 'layout:x/9')?.alt).toBe('Retrato.PNG');
  });
});
