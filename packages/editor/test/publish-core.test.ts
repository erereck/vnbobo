// @vitest-environment node
/**
 * Publicar (E13) sem servidor: (1) a versão PUBLICADA perde só as ações que apontam para o nada (o jogo
 * publicado se comporta como o runtime trataria — ação falha e é ignorada) e passa na integridade
 * ESTRITA do build, sem mexer no original; (2) o site é conferido contra os limites das hospedagens de
 * arrastar a pasta (número de arquivos, tamanho de cada arquivo, total), com os sites reais medidos
 * (`local/dist`, `skipIf`); (3) a versão do conteúdo sobe só quando sai algo que um save cita.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkProjectIntegrity, validateProject, validateSectionFile, type SectionFile } from '@vnbobo/format';
import { checkHosts, formatBytes, HOSTS, MIB, recommendedHost, siteStats, type SiteFile } from '@vnbobo/deploy/limits';
import { bumpContentVersion } from '../src/doc/commands/project.ts';
import { setSlideNotes } from '../src/doc/commands/slides.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { neutralizeDanglingRefs } from '../src/publish/sanitize.ts';
import { contentIdsOf, savesImpact } from '../src/publish/saves.ts';
import { raiseContentVersion, raisePatch } from '../src/publish/version.ts';
import { syntheticDoc, syntheticProject } from './doc-fixture.ts';
import { REPO_ROOT, seqUlid } from './support.ts';

/** O projeto sintético com referências penduradas de todos os tipos que a integridade conhece. */
function dangling() {
  const { project, sections } = syntheticProject();
  const p = JSON.parse(JSON.stringify(project)) as Record<string, unknown>;
  const secs = JSON.parse(JSON.stringify(sections)) as SectionFile[];
  const slide = (id: string) =>
    secs.flatMap((s) => s.slides).find((s) => s.id === id) as unknown as Record<string, unknown>;
  const obj = (sid: string, oid: string) =>
    (slide(sid)['objects'] as Record<string, unknown>[]).find((o) => o['id'] === oid) as Record<string, unknown>;
  obj('b.s1', 'b.s1/2')['on'] = {
    click: [
      { do: 'setVar', name: 'money', op: 'add', value: '1' },
      { do: 'goto', slide: 'a.s901' },
    ],
  };
  slide('a.s4')['onEnter'] = [
    { do: 'show', targets: ['a.s1/99', 'a.s1/11'] },
    { do: 'hide', targets: ['a.s1/98'] },
    { do: 'setText', target: 'a.s1/97', text: 'x' },
    { do: 'randomGoto', slides: ['a.s5', 'a.s902', 'a.s6'], weights: [1, 5, 2] },
    { do: 'if', cond: 'money > 0', then: [{ do: 'call', slide: 'a.s903' }], else: [{ do: 'goto', slide: 'a.s5' }] },
    { do: 'startModule', module: 'quiz', checkpoint: 'a.s904', onWin: [{ do: 'next' }] },
  ];
  slide('a.s10')['module'] = { module: 'quiz', checkpoint: 'a.s905' };
  p['redirects'] = { slides: { 'a.s906': 'a.s907', 'a.s908': 'a.s5' }, objects: { 'a.s1/50': 'a.s1/51' } };
  p['cover'] = { slide: 'a.s909' };
  return { project: p, sections: secs };
}

describe('versão publicada sem os links quebrados', () => {
  it('tira só o que aponta para o nada, mantém o resto e passa na integridade ESTRITA do build', () => {
    const { project, sections } = dangling();
    const input = sections.map((s) => ({ file: `chapters/${s.chapter}/${s.section}.json`, data: s }));
    const before = JSON.stringify({ project, sections });
    const r = neutralizeDanglingRefs(project, input);
    // o original não muda
    expect(JSON.stringify({ project, sections })).toBe(before);
    const what = r.items.map((i) => `${i.slide ?? '-'}|${i.object ?? '-'}|${i.what}|${i.target}`).sort();
    expect(what).toEqual(
      [
        'b.s1|b.s1/2|goto|a.s901',
        'a.s4|-|show|a.s1/99',
        'a.s4|-|hide|a.s1/98',
        'a.s4|-|setText|a.s1/97',
        'a.s4|-|randomGoto|a.s902',
        'a.s4|-|call|a.s903',
        'a.s4|-|startModule.checkpoint|a.s904',
        'a.s10|-|module.checkpoint|a.s905',
        '-|-|redirects.slides|a.s907',
        '-|-|redirects.objects|a.s1/51',
        '-|-|cover.slide|a.s909',
      ].sort(),
    );
    // o que sobrou
    const out = sections.map((s) => (r.sections.get(`chapters/${s.chapter}/${s.section}.json`) ?? s) as SectionFile);
    const s4 = out.flatMap((s) => s.slides).find((s) => s.id === 'a.s4')!;
    expect(s4.onEnter).toEqual([
      { do: 'show', targets: ['a.s1/11'] },
      { do: 'randomGoto', slides: ['a.s5', 'a.s6'], weights: [1, 2] },
      { do: 'if', cond: 'money > 0', then: [], else: [{ do: 'goto', slide: 'a.s5' }] },
      { do: 'startModule', module: 'quiz', onWin: [{ do: 'next' }] },
    ]);
    const b1 = out.flatMap((s) => s.slides).find((s) => s.id === 'b.s1')!;
    expect(b1.objects[0]!.on?.click).toEqual([{ do: 'setVar', name: 'money', op: 'add', value: '1' }]);
    // só os arquivos que mudaram são reescritos
    expect([...r.sections.keys()].sort()).toEqual([
      'chapters/a/extra.json',
      'chapters/a/inicio.json',
      'chapters/b/principal.json',
    ]);
    const proj = r.project as Record<string, unknown>;
    expect(proj['redirects']).toEqual({ slides: { 'a.s908': 'a.s5' }, objects: {} });
    expect(proj['cover']).toEqual({});
    // válido e SEM referência pendurada na integridade estrita (a do `vnbobo build`)
    const pv = validateProject(proj);
    expect(pv.ok, JSON.stringify(pv.ok ? [] : pv.errors)).toBe(true);
    for (const s of out) expect(validateSectionFile(s).ok).toBe(true);
    const strict = checkProjectIntegrity(pv.ok ? pv.value : (proj as never), out).filter((i) => i.severity === 'error');
    expect(strict).toEqual([]);
  });

  it('projeto sem nada pendurado: nenhuma cópia', () => {
    const { project, sections } = syntheticProject();
    const r = neutralizeDanglingRefs(
      project,
      sections.map((s) => ({ file: `${s.chapter}/${s.section}`, data: s })),
    );
    expect(r).toEqual({ project: null, sections: new Map(), items: [] });
  });
});

const f = (path: string, size: number): SiteFile => ({ path, size });

describe('limites das hospedagens ("Colocar na internet")', () => {
  it('site pequeno cabe em todas; Cloudflare recomendado', () => {
    const files = [f('index.html', 2_000), f('game/project.json', 50_000), f('game/media/a.webp', 300_000)];
    const checks = checkHosts(files);
    expect(checks.map((c) => `${c.host.id}:${c.status}`)).toEqual([
      'cloudflare:ok',
      'netlify:ok',
      'vercel:ok',
      'github:ok',
    ]);
    expect(recommendedHost(checks)?.host.id).toBe('cloudflare');
    expect(siteStats(files)).toEqual({ files: 3, bytes: 352_000, largest: [files[2], files[1], files[0]] });
  });

  it('arquivos demais, arquivo grande demais, total acima do recomendado — cada um diz o porquê', () => {
    const many = Array.from({ length: 1200 }, (_, i) => f(`game/media/${i}.webp`, 10_000));
    const big = f('game/media/musica.wav', 30 * MIB);
    const checks = checkHosts([...many, big]);
    const by = Object.fromEntries(checks.map((c) => [c.host.id, c]));
    expect(by['cloudflare']!.status).toBe('over');
    expect(by['cloudflare']!.problems.join(' ')).toMatch(/1\.201 arquivos — o limite é 1\.000/);
    expect(by['cloudflare']!.problems.join(' ')).toMatch(/1 arquivo passa de 25 MiB: game\/media\/musica\.wav/);
    expect(by['netlify']!.status).toBe('warn'); // recomendação, não recusa
    expect(by['netlify']!.problems.join(' ')).toMatch(/pode travar/);
    expect(by['github']!.status).toBe('over'); // 25 MiB por arquivo pelo site
    expect(by['github']!.problems.join(' ')).toMatch(/13 envios de até 100/);
    expect(by['vercel']!.status).toBe('ok'); // sem limites publicados
    expect(recommendedHost(checks)?.host.id).toBe('vercel');
  });

  it('perto do limite (≥ 90 %) avisa', () => {
    const files = Array.from({ length: 950 }, (_, i) => f(`x/${i}.json`, 100));
    const cf = checkHosts(files).find((c) => c.host.id === 'cloudflare')!;
    expect(cf.status).toBe('warn');
    expect(cf.problems[0]).toMatch(/perto do limite de 1\.000/);
    // a Netlify (sem ressalva para 95 KB) vem antes de uma que está perto do limite
    expect(recommendedHost(checkHosts(files))?.host.id).toBe('netlify');
  });

  it('formatBytes em pt-BR', () => {
    expect(formatBytes(999)).toBe('999 B');
    expect(formatBytes(830_000)).toBe('830 KB');
    expect(formatBytes(174_205_409)).toBe('174,2 MB');
    expect(formatBytes(1_500_000_000)).toBe('1,5 GB');
  });

  it('Netlify Drop: aceita a pasta OU o .zip e manda entrar ANTES (sem conta o link fica com senha)', () => {
    const netlify = HOSTS.find((h) => h.id === 'netlify')!;
    expect(netlify.acceptsZip).toBe(true);
    expect(netlify.steps[0]).toMatch(/ANTES de arrastar/);
    expect(netlify.steps[0]).toMatch(/senha temporária/);
    expect(netlify.steps.join(' ')).not.toMatch(/descompacte/);
  });

  it('todo host tem passo a passo e endereço', () => {
    for (const h of HOSTS) {
      expect(h.steps.length, h.id).toBeGreaterThanOrEqual(3);
      expect(h.url, h.id).toMatch(/^https:\/\//);
    }
  });

  const DIST = join(REPO_ROOT, 'local', 'dist');
  const listDist = (dir: string, rel = '', out: SiteFile[] = []): SiteFile[] => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === '.git') continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) listDist(join(dir, e.name), r, out);
      else out.push(f(r, statSync(join(dir, e.name)).size));
    }
    return out;
  };

  it.skipIf(!existsSync(join(DIST, 'subteste', 'index.html')))(
    'sites reais (local/dist): números e a conferência com cada hospedagem (registro)',
    () => {
      for (const id of ['subteste', 'jantar', 'salve']) {
        if (!existsSync(join(DIST, id, 'index.html'))) continue;
        const files = listDist(join(DIST, id));
        const st = siteStats(files);
        const checks = checkHosts(files);
        console.log(
          `[E13] local/dist/${id}: ${st.files} arquivos, ${formatBytes(st.bytes)}, maior ${st.largest[0]?.path} ` +
            `(${formatBytes(st.largest[0]?.size ?? 0)}) → ${checks.map((c) => `${c.host.id}:${c.status}`).join(' ')}; ` +
            `recomendado ${recommendedHost(checks)?.host.id}`,
        );
        // nenhum arquivo dos 3 jogos passa de 25 MiB (o maior é um mp3 de ~5 MB)
        expect(st.largest[0]!.size).toBeLessThan(25 * MIB);
        expect(checks.find((c) => c.host.id === 'cloudflare')!.status).not.toBe('over');
      }
    },
  );
});

describe('versão do conteúdo (saves dos jogadores)', () => {
  const ids = (cv: number, slides: string[], objects: string[], vars: string[]) => ({
    contentVersion: cv,
    slides: new Set(slides),
    objects: new Set(objects),
    variables: new Set(vars),
  });

  it('sem site publicado: nada a fazer', () => {
    expect(savesImpact(null, ids(1, ['a'], [], []))).toMatchObject({ published: false, needsBump: false });
  });

  it('slide, objeto ou variável que saiu = afeta; sobe UMA vez (já subiu → não sobe de novo)', () => {
    const pub = ids(2, ['a.s1', 'a.s2'], ['a.s1/1', 'a.s2/1'], ['money', 'cards']);
    const same = savesImpact(
      pub,
      ids(2, ['a.s1', 'a.s2', 'a.s3'], ['a.s1/1', 'a.s2/1', 'a.s3/1'], ['money', 'cards', 'x']),
    );
    expect(same).toMatchObject({ affectsSaves: false, needsBump: false });
    const gone = savesImpact(pub, ids(2, ['a.s1'], ['a.s1/1'], ['money']));
    expect(gone).toMatchObject({
      affectsSaves: true,
      needsBump: true,
      removedSlides: 1,
      removedObjects: 1,
      removedVariables: ['cards'],
      sample: { slides: ['a.s2'], objects: ['a.s2/1'] },
    });
    expect(gone.targetVersion).toBe(3);
    expect(savesImpact(pub, ids(3, ['a.s1'], ['a.s1/1'], ['money']))).toMatchObject({
      affectsSaves: true,
      targetVersion: 3,
      needsBump: false,
    });
  });

  it('a versão NUNCA regride: projeto abaixo da do site volta à do site (ou à do site + 1 se afeta saves)', () => {
    const pub = ids(3, ['a.s1', 'a.s2'], ['a.s1/1'], ['money']);
    // gravação velha (versão 1) sem nada saindo: volta à 3
    expect(savesImpact(pub, ids(1, ['a.s1', 'a.s2'], ['a.s1/1'], ['money']))).toMatchObject({
      affectsSaves: false,
      targetVersion: 3,
      needsBump: true,
    });
    // e saindo um slide: 4 (a do site + 1)
    expect(savesImpact(pub, ids(1, ['a.s1'], ['a.s1/1'], ['money']))).toMatchObject({
      affectsSaves: true,
      targetVersion: 4,
      needsBump: true,
    });
    // já acima: fica
    expect(savesImpact(pub, ids(5, ['a.s1'], [], []))).toMatchObject({ targetVersion: 5, needsBump: false });
    expect(savesImpact(null, ids(2, [], [], []))).toMatchObject({ targetVersion: 2, needsBump: false });
  });

  it('IDs a partir do JSON publicado (pedaços com a lista de slides) e do projeto', () => {
    const { project, sections } = syntheticProject();
    const c = contentIdsOf(project, sections);
    expect(c.contentVersion).toBe(1);
    expect(c.slides.has('a.s1') && c.slides.has('b.s3')).toBe(true);
    expect(c.objects.has('a.s1/21')).toBe(true); // filho de grupo aninhado
    expect([...c.variables]).toEqual(['money']);
    // pedaço publicado = SectionFile só com os slides do pedaço (ou a lista)
    const chunked = contentIdsOf(project, [sections[0]!.slides, { slides: sections[1]!.slides }]);
    expect(chunked.slides.size).toBe(sections[0]!.slides.length + sections[1]!.slides.length);
  });
});

describe('versão do conteúdo FORA da história de desfazer (raiseContentVersion)', () => {
  it('Ctrl+Z/Ctrl+Y depois de subir desfazem as edições do usuário, nunca a versão', () => {
    const store = createEditorStore({ newUlid: seqUlid() });
    store.getState().open(syntheticDoc(), 'sintético');
    const st = () => store.getState();
    // uma subida antiga como COMANDO (como o Publicar fazia) + uma edição do usuário
    expect(st().dispatch(bumpContentVersion, {})).toBe(true); // 1 → 2
    expect(st().dispatch(setSlideNotes, { slide: 'a.s2', notes: 'editado' })).toBe(true);
    st().markSaved();
    const past = st().history.past.length;
    expect(raiseContentVersion(store, 4)).toBe(true);
    expect(st().doc!.project.contentVersion).toBe(4);
    expect(st().history.past).toHaveLength(past); // nenhuma entrada nova
    expect(st().isDirty()).toBe(true); // precisa gravar (o Publicar grava logo)
    st().markSaved();
    expect(st().undoLabel()).not.toBe('Nova versão do conteúdo');
    // desfaz a edição: a versão fica
    expect(st().undo()).toBe(true);
    expect(st().doc!.slides['a.s2']!.notes ?? '').not.toBe('editado');
    expect(st().doc!.project.contentVersion).toBe(4);
    // desfaz até o começo (inclusive a subida antiga por comando): a versão continua 4
    while (st().undo());
    expect(st().doc!.project.contentVersion).toBe(4);
    while (st().redo());
    expect(st().doc!.project.contentVersion).toBe(4);
    expect(st().doc!.slides['a.s2']!.notes).toBe('editado');
    expect(st().isDirty()).toBe(false); // de volta ao gravado
    // já está nessa versão (ou acima): nada
    expect(raiseContentVersion(store, 3)).toBe(false);
  });

  it('patches que trariam a versão de volta passam a manter a nova (valor, "remove", projeto inteiro)', () => {
    expect(raisePatch({ op: 'replace', path: ['project', 'contentVersion'], value: 1 }, 3)).toEqual({
      op: 'replace',
      path: ['project', 'contentVersion'],
      value: 3,
    });
    expect(raisePatch({ op: 'remove', path: ['project', 'contentVersion'] }, 3)).toEqual({
      op: 'replace',
      path: ['project', 'contentVersion'],
      value: 3,
    });
    expect(raisePatch({ op: 'replace', path: ['project'], value: { id: 'x', contentVersion: 2 } }, 3)).toEqual({
      op: 'replace',
      path: ['project'],
      value: { id: 'x', contentVersion: 3 },
    });
    const same = { op: 'replace' as const, path: ['project', 'title'], value: 'T' };
    expect(raisePatch(same, 3)).toBe(same);
    const higher = { op: 'replace' as const, path: ['project', 'contentVersion'], value: 7 };
    expect(raisePatch(higher, 3)).toBe(higher);
  });
});
