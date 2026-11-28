/**
 * Áudio do build (W8): parâmetros, escolha original × AAC, duração apresentada do MP4, procura do ffmpeg e o
 * `buildAssets` de verdade com o ffmpeg do `ffmpeg-static` (pulado sem ele). Tudo sintético: tons gerados aqui e
 * MP3 feitos pelo próprio ffmpeg a partir deles.
 */
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AssetEntry, Project, SectionFile } from '@vnbobo/format';
import { parseBuffer } from 'music-metadata';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  FFMPEG_ENV,
  FFMPEG_STATIC_MISSING,
  LEGACY_FFMPEG_ENV,
  audioEncodeParams,
  chooseAudioOutput,
  ffmpegArgs,
  ffmpegEnv,
  ffmpegStaticPath,
  findFfmpeg,
  mp4PresentationMs,
  resetFfmpegLookup,
} from '../src/audio.ts';
import { buildAssets } from '../src/build.ts';
import { ASSET_PIPELINE_DEFAULTS } from '../src/config.ts';
import { sniff } from '../src/sniff.ts';
import { assetEntry, slide, syntheticProject } from './helpers.ts';

/** WAV PCM 16 bits com um tom (e um pouco de ruído determinístico, para o codificador ter trabalho). */
function toneWav(seconds: number, sampleRate: number, channels: number, hz = 440): Uint8Array {
  const frames = Math.round(seconds * sampleRate);
  const data = frames * channels * 2;
  const b = new Uint8Array(44 + data);
  const dv = new DataView(b.buffer);
  const ascii = (o: number, s: string): void => b.set(new TextEncoder().encode(s), o);
  ascii(0, 'RIFF');
  dv.setUint32(4, 36 + data, true);
  ascii(8, 'WAVEfmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, channels, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * channels * 2, true);
  dv.setUint16(32, channels * 2, true);
  dv.setUint16(34, 16, true);
  ascii(36, 'data');
  dv.setUint32(40, data, true);
  let seed = 12345;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      seed = (seed * 1103515245 + 12345) >>> 0;
      const noise = ((seed >>> 16) / 65536 - 0.5) * 0.05;
      const v = 0.4 * Math.sin((2 * Math.PI * hz * (c + 1) * i) / sampleRate) + noise;
      dv.setInt16(44 + (i * channels + c) * 2, Math.round(v * 32767), true);
    }
  }
  return b;
}

describe('ambiente do processo do ffmpeg (F7 B1 5: explícito e mínimo)', () => {
  // um valor marcado (sem o formato de um token de verdade: a varredura de privacidade recusa segredo no repositório)
  const canary = 'CANARIO-W15-ambiente-do-ffmpeg-nao-passa';
  const loaded = {
    SystemRoot: 'C:\\Windows',
    TEMP: 'C:\\Temp\\x',
    TMP: 'C:\\Temp\\x',
    PATH: 'C:\\Ferramentas;C:\\Windows\\System32',
    VNBOBO_GITHUB_TOKEN: canary,
    GITHUB_TOKEN: canary,
    NODE_OPTIONS: '--require x.cjs',
    USERPROFILE: 'C:\\Users\\fulano',
    TMPDIR: '/tmp/x',
    HOME: '/home/fulano',
  };

  it('Windows: só SystemRoot/windir, o PATH do sistema e as pastas temporárias', () => {
    expect(ffmpegEnv(loaded, 'win32')).toEqual({
      SystemRoot: 'C:\\Windows',
      windir: 'C:\\Windows',
      PATH: 'C:\\Windows\\System32;C:\\Windows',
      TEMP: 'C:\\Temp\\x',
      TMP: 'C:\\Temp\\x',
    });
    expect(ffmpegEnv({}, 'win32')).toEqual({
      SystemRoot: 'C:\\Windows',
      windir: 'C:\\Windows',
      PATH: 'C:\\Windows\\System32;C:\\Windows',
    });
  });

  it('fora do Windows: PATH padrão e TMPDIR; nunca o token, o NODE_OPTIONS nem a pasta do usuário', () => {
    expect(ffmpegEnv(loaded, 'linux')).toEqual({ PATH: '/usr/local/bin:/usr/bin:/bin', TMPDIR: '/tmp/x' });
    for (const p of ['win32', 'linux', 'darwin'] as const) {
      const text = JSON.stringify(ffmpegEnv(loaded, p));
      expect(text).not.toContain(canary);
      expect(text).not.toContain('NODE_OPTIONS');
      expect(text).not.toContain('fulano');
    }
  });

  it('o padrão lê o ambiente do processo sem levar o resto dele', () => {
    const key = 'VNBOBO_W15_CANARIO_FFMPEG';
    process.env[key] = canary;
    try {
      expect(JSON.stringify(ffmpegEnv())).not.toContain(canary);
    } finally {
      delete process.env[key];
    }
  });
});

describe('parâmetros e regras (puros)', () => {
  const st = ASSET_PIPELINE_DEFAULTS;

  it('mono sai mono com metade da taxa; estéreo 96 kbps; acima de 48 kHz reamostra; sem leitura mantém', () => {
    expect(audioEncodeParams({ channels: 1, sampleRate: 22050 }, st)).toEqual({
      kbps: 48,
      channels: 1,
      sampleRate: null,
    });
    expect(audioEncodeParams({ channels: 2, sampleRate: 44100 }, st)).toEqual({
      kbps: 96,
      channels: 2,
      sampleRate: null,
    });
    expect(audioEncodeParams({ channels: 6, sampleRate: 96000 }, st)).toEqual({
      kbps: 96,
      channels: 2,
      sampleRate: 48000,
    });
    expect(audioEncodeParams({}, st)).toEqual({ kbps: 96, channels: null, sampleRate: null });
  });

  it('argumentos: AAC num M4A sem metadados, determinístico, moov no início', () => {
    const a = ffmpegArgs('in.wav', 'out.m4a', { kbps: 48, channels: 1, sampleRate: null });
    expect(a.join(' ')).toContain('-c:a aac -b:a 48k -ac 1 -map_metadata -1');
    expect(a.join(' ')).toContain('-fflags +bitexact -flags:a +bitexact -movflags +faststart -f ipod out.m4a');
    expect(a).not.toContain('-ar');
    expect(ffmpegArgs('i', 'o', { kbps: 96, channels: null, sampleRate: 48000 })).not.toContain('-ac');
  });

  it('original × AAC: formato que toca em todo lugar só troca se economizar 10 %; o resto troca sempre', () => {
    expect(chooseAudioOutput('audio/mpeg', 1000, 899, 0.1)).toBe('encoded');
    expect(chooseAudioOutput('audio/mpeg', 1000, 901, 0.1)).toBe('original');
    expect(chooseAudioOutput('audio/mpeg', 4000, 6000, 0.1)).toBe('original'); // MP3 de 32 kbps: o AAC sairia maior
    expect(chooseAudioOutput('audio/wav', 800_000, 60_000, 0.1)).toBe('encoded');
    expect(chooseAudioOutput('audio/ogg', 1000, 1500, 0.1)).toBe('encoded'); // OGG não toca em todo iPhone
  });

  it('duração apresentada do MP4: 1ª edição não vazia do elst (escala do mvhd); sem elst, o mdhd', () => {
    const box = (type: string, ...body: Uint8Array[]): Uint8Array => {
      const len = 8 + body.reduce((n, x) => n + x.length, 0);
      const out = new Uint8Array(len);
      const dv = new DataView(out.buffer);
      dv.setUint32(0, len);
      out.set(new TextEncoder().encode(type), 4);
      let o = 8;
      for (const x of body) {
        out.set(x, o);
        o += x.length;
      }
      return out;
    };
    const u32s = (...v: number[]): Uint8Array => {
      const out = new Uint8Array(v.length * 4);
      const dv = new DataView(out.buffer);
      v.forEach((x, i) => dv.setUint32(i * 4, x >>> 0));
      return out;
    };
    // mvhd v0: versão/flags, criação, modificação, escala 1000, duração
    const mvhd = box('mvhd', u32s(0, 0, 0, 1000, 99999), new Uint8Array(80));
    // mdhd v0: escala 44100, duração 44100 + 1024 (com o atraso do codificador)
    const mdhd = box('mdhd', u32s(0, 0, 0, 44100, 45124), new Uint8Array(4));
    // elst v0: 2 entradas — vazia (media_time −1) e a de verdade (1500 ms a partir da amostra 1024)
    const elst = box('elst', u32s(0, 2, 200, 0xffffffff, 0x00010000, 1500, 1024, 0x00010000));
    const withEdit = box('moov', mvhd, box('trak', box('edts', elst), box('mdia', mdhd)));
    const ftyp = box('ftyp', new TextEncoder().encode('M4A '), u32s(0));
    expect(mp4PresentationMs(new Uint8Array([...ftyp, ...withEdit]))).toBe(1500);
    const noEdit = box('moov', mvhd, box('trak', box('mdia', mdhd)));
    expect(mp4PresentationMs(noEdit)).toBeCloseTo((45124 / 44100) * 1000, 6);
    expect(mp4PresentationMs(new Uint8Array(16))).toBeNull();
  });
});

describe('procura do ffmpeg (preguiçosa; nunca lança)', () => {
  const prev = process.env[FFMPEG_ENV];
  afterEach(() => {
    if (prev === undefined) delete process.env[FFMPEG_ENV];
    else process.env[FFMPEG_ENV] = prev;
    resetFfmpegLookup();
  });

  it('desligado pela opção, por VNBOBO_FFMPEG=off ou caminho inexistente → motivo sem o caminho', async () => {
    expect(await findFfmpeg(null)).toEqual({ ok: false, reason: 'conversão de áudio desligada no build' });
    process.env[FFMPEG_ENV] = 'off';
    expect(await findFfmpeg()).toMatchObject({ ok: false, reason: expect.stringMatching(/VNBOBO_FFMPEG=off/) });
    const missing = await findFfmpeg(join(tmpdir(), 'nao-existe', 'ffmpeg.exe'));
    expect(missing).toEqual({ ok: false, reason: 'binário do ffmpeg não encontrado (option)' });
  });

  it('W19: só a antiga NOVELO_FFMPEG=off → desligado, e o motivo cita a que a pessoa definiu', async () => {
    const prevLegacy = process.env[LEGACY_FFMPEG_ENV];
    try {
      delete process.env[FFMPEG_ENV];
      process.env[LEGACY_FFMPEG_ENV] = 'off';
      resetFfmpegLookup();
      expect(await findFfmpeg()).toEqual({ ok: false, reason: 'conversão de áudio desligada (NOVELO_FFMPEG=off)' });
      // as duas: vale a nova
      process.env[FFMPEG_ENV] = 'nao';
      expect(await findFfmpeg()).toEqual({ ok: false, reason: 'conversão de áudio desligada (VNBOBO_FFMPEG=nao)' });
    } finally {
      if (prevLegacy === undefined) delete process.env[LEGACY_FFMPEG_ENV];
      else process.env[LEGACY_FFMPEG_ENV] = prevLegacy;
    }
  });

  it('sem o pacote ffmpeg-static (código empacotado fora do repositório, como no pacote portátil) → motivo', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'vnbobo-sem-ffmpeg-'));
    try {
      // um módulo numa pasta sem node_modules acima (o app/server.mjs do pacote portátil descompactado)
      expect(ffmpegStaticPath(pathToFileURL(join(dir, 'server.mjs')).href)).toEqual({
        path: null,
        reason: FFMPEG_STATIC_MISSING,
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('caminho que é uma PASTA → motivo sem o caminho local (antes vinha `spawn <caminho> ENOENT`)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'vnbobo-ffmpeg-pasta-'));
    try {
      const viaOption = await findFfmpeg(dir);
      expect(viaOption).toEqual({ ok: false, reason: 'o caminho do ffmpeg (option) é uma pasta, não o programa' });
      process.env[FFMPEG_ENV] = dir;
      const viaEnv = await findFfmpeg();
      expect(viaEnv).toMatchObject({ ok: false });
      for (const r of [viaOption, viaEnv]) if (!r.ok) expect(r.reason).not.toContain(dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('um programa que não é o ffmpeg é recusado', async () => {
    // o próprio Node: roda, mas não responde "ffmpeg version"
    expect(await findFfmpeg(process.execPath)).toMatchObject({ ok: false });
  });
});

const lookup = await findFfmpeg();
const ffmpegPath = lookup.ok ? lookup.ffmpeg.path : '';

describe.skipIf(!lookup.ok)('buildAssets com o ffmpeg (ffmpeg-static)', () => {
  let root = '';
  let projectDir = '';
  let project: Project;
  let sections: SectionFile[];
  const ids = {
    bgm: 'aaa0000000000001', // WAV estéreo 44,1 kHz 3 s (faixa de música)
    sfx: 'aaa0000000000002', // WAV mono 22,05 kHz 1 s (mídia do slide com recorte)
    big: 'aaa0000000000003', // MP3 192 kbps estéreo com título no ID3 → AAC
    small: 'aaa0000000000004', // MP3 32 kbps mono → fica o original (o AAC sairia maior)
    bad: 'aaa0000000000005', // "MP3" corrompido → a conversão falha e o original vai
  };

  const mp3From = async (wav: Uint8Array, args: string[]): Promise<Uint8Array> => {
    const dir = await mkdtemp(join(tmpdir(), 'vnbobo-audio-src-'));
    try {
      await writeFile(join(dir, 'in.wav'), wav);
      const r = spawnSync(ffmpegPath, ['-v', 'error', '-y', '-i', join(dir, 'in.wav'), ...args, join(dir, 'out.mp3')]);
      expect(r.status).toBe(0);
      return new Uint8Array(await readFile(join(dir, 'out.mp3')));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  };

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'vnbobo-assets-audio-'));
    projectDir = join(root, 'proj');
    await mkdir(join(projectDir, 'assets'), { recursive: true });
    const files: Record<string, [Uint8Array, string, string]> = {
      [ids.bgm]: [toneWav(3, 44100, 2), 'wav', 'audio/wav'],
      [ids.sfx]: [toneWav(1, 22050, 1, 660), 'wav', 'audio/wav'],
      [ids.big]: [
        await mp3From(toneWav(3, 44100, 2, 330), [
          '-c:a',
          'libmp3lame',
          '-b:a',
          '192k',
          '-metadata',
          'title=SegredoDoAutor',
        ]),
        'mp3',
        'audio/mpeg',
      ],
      [ids.small]: [
        await mp3From(toneWav(2, 22050, 1), ['-c:a', 'libmp3lame', '-b:a', '32k', '-ac', '1']),
        'mp3',
        'audio/mpeg',
      ],
      [ids.bad]: [
        new Uint8Array([...new TextEncoder().encode('ID3'), 4, 0, 0, 0, 0, 0, 0, ...new Uint8Array(3000).fill(7)]),
        'mp3',
        'audio/mpeg',
      ],
    };
    const assets: Record<string, AssetEntry> = {};
    for (const [id, [bytes, ext, mime]] of Object.entries(files)) {
      await writeFile(join(projectDir, 'assets', `${id}.${ext}`), bytes);
      assets[id] = assetEntry(id, { kind: 'audio', mime, file: `assets/${id}.${ext}`, bytes: bytes.length });
    }
    const media = (n: number, asset: string, extra: object = {}): object => ({
      id: `c.s1/${n}`,
      name: `som ${n}`,
      kind: 'media',
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      media: { asset, type: 'audio', ...extra },
    });
    const s1 = slide('c.s1', [
      media(1, ids.sfx, { trimStartMs: 120, trimEndMs: 200, playAcrossSlides: 3 }),
      media(2, ids.big),
      media(3, ids.small),
      media(4, ids.bad),
    ] as never);
    ({ project, sections } = syntheticProject(assets, [s1]));
    project.tracks = [{ id: 'Tema', asset: ids.bgm, volume: 0.7 }] as never;
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('WAV/MP3 grande → AAC .m4a (mesma duração, mono fica mono, sem metadados); pequeno e corrompido como estão', async () => {
    const gameDir = join(root, 'game');
    const cacheDir = join(root, 'cache');
    const logs: string[] = [];
    const out = await buildAssets(project, sections, { projectDir, gameDir, cacheDir, log: (m) => logs.push(m) });

    for (const id of [ids.bgm, ids.sfx, ids.big]) {
      const f = out.media[id];
      expect(f?.mime).toBe('audio/mp4');
      expect(f?.file).toMatch(new RegExp(`^media/${id}\\.[0-9a-f]{8}\\.m4a$`));
      const bytes = new Uint8Array(await readFile(join(gameDir, f?.file ?? '')));
      expect(bytes.length).toBe(f?.bytes);
      expect(sniff(bytes)?.mime).toBe('audio/mp4');
      // moov ANTES do mdat (`faststart`: o navegador começa a tocar sem baixar o fim)
      const text = Buffer.from(bytes).toString('latin1');
      expect(text.indexOf('moov')).toBeLessThan(text.indexOf('mdat'));
      expect(text).not.toContain('SegredoDoAutor');
      expect(text).not.toMatch(/Lavf|Lavc/); // bitexact: sem a assinatura do codificador
    }
    // duração apresentada = a da origem (WAV: exata) — recorte e laço não andam
    const dur = async (id: string): Promise<number> =>
      mp4PresentationMs(new Uint8Array(await readFile(join(gameDir, out.media[id]?.file ?? '')))) ?? NaN;
    expect(Math.abs((await dur(ids.bgm)) - 3000)).toBeLessThanOrEqual(1);
    expect(Math.abs((await dur(ids.sfx)) - 1000)).toBeLessThanOrEqual(1);
    const sfxMeta = await parseBuffer(new Uint8Array(await readFile(join(gameDir, out.media[ids.sfx]?.file ?? ''))), {
      mimeType: 'audio/mp4',
    });
    expect(sfxMeta.format).toMatchObject({ numberOfChannels: 1, sampleRate: 22050, codec: 'MPEG-4/AAC' });
    const bgmMeta = await parseBuffer(new Uint8Array(await readFile(join(gameDir, out.media[ids.bgm]?.file ?? ''))), {
      mimeType: 'audio/mp4',
    });
    expect(bgmMeta.format).toMatchObject({ numberOfChannels: 2, sampleRate: 44100 });
    expect(out.media[ids.bgm]?.bytes ?? 0).toBeLessThan(project.assets[ids.bgm]!.bytes / 8);
    expect(out.media[ids.big]?.bytes ?? 0).toBeLessThan(project.assets[ids.big]!.bytes * 0.9);

    // MP3 de 32 kbps: o AAC sairia maior → fica o original, com o nome de sempre
    expect(out.media[ids.small]).toMatchObject({ file: `media/${ids.small}.mp3`, mime: 'audio/mpeg' });
    // corrompido: a conversão falha, o original é publicado e o relatório diz
    expect(out.media[ids.bad]).toMatchObject({ file: `media/${ids.bad}.mp3`, mime: 'audio/mpeg' });
    expect(out.report.audio).toMatchObject({
      ffmpeg: lookup.ok ? lookup.ffmpeg.version : null,
      files: 5,
      transcoded: 3,
      kept: 1,
      copied: 1,
      failed: 1,
      encoded: 4,
      fromCache: 0,
    });
    const notes = out.report.notes.join(' | ');
    expect(notes).toMatch(/áudio: 3 de 5 arquivo\(s\) em AAC 96 kbps \(\.m4a\)/);
    expect(notes).toMatch(/1 mantido\(s\) como está\(ão\): o AAC não economizaria 10 %/);
    expect(notes).toMatch(new RegExp(`1 conversão\\(ões\\) falhou\\(aram\\) e o original foi publicado: ${ids.bad}`));
    // sem caminho local (nem o do arquivo temporário que o ffmpeg cita no erro, nem o do binário)
    expect(notes).not.toContain(root);
    expect(notes).not.toContain(ffmpegPath);
    // o que o autor deve saber (o build leva às notas do Publicar): só a falha
    expect(out.report.audio.notices).toEqual([expect.stringMatching(/^áudio: 1 conversão\(ões\) falhou/)]);
    expect(out.report.skipped).toEqual([]);
    expect(out.report.mediaBytes).toBe(Object.values(out.media).reduce((n, f) => n + f.bytes, 0));
    expect(logs.at(-1)).toMatch(/áudio: 3 em AAC, 2 como está\(ão\), 0 do cache/);
    // game/media = exatamente o manifesto (nada de temporário do ffmpeg)
    expect((await readdir(join(gameDir, 'media'))).sort()).toEqual(
      Object.values(out.media)
        .map((f) => f.file.slice(6))
        .sort(),
    );

    // 2ª execução: tudo do cache, o mesmo manifesto
    const again = await buildAssets(project, sections, { projectDir, gameDir, cacheDir });
    expect(again.media).toEqual(out.media);
    expect(again.report.audio).toMatchObject({ transcoded: 3, kept: 1, failed: 1, encoded: 0, fromCache: 4 });
    expect(again.report.pruned).toEqual([]);

    // determinístico: outro cache (frio) dá os MESMOS arquivos (nomes com o hash do conteúdo)
    const fresh = await buildAssets(project, sections, {
      projectDir,
      gameDir: join(root, 'game-fresh'),
      cacheDir: join(root, 'cache-fresh'),
    });
    expect(fresh.media).toEqual(out.media);
  }, 60_000);

  it('sem ffmpeg (opção, VNBOBO_FFMPEG=off, binário ausente): tudo como está, nota com o motivo; o build segue', async () => {
    const gameDir = join(root, 'game-noff');
    const cacheDir = join(root, 'cache');
    const out = await buildAssets(project, sections, {
      projectDir,
      gameDir,
      cacheDir,
      ffmpeg: join(root, 'sem', 'ffmpeg'),
    });
    expect(out.media[ids.bgm]).toMatchObject({ file: `media/${ids.bgm}.wav`, mime: 'audio/wav' });
    expect(out.media[ids.big]).toMatchObject({ file: `media/${ids.big}.mp3`, mime: 'audio/mpeg' });
    expect(out.report.audio).toMatchObject({ ffmpeg: null, files: 5, copied: 5, transcoded: 0, encoded: 0 });
    expect(out.report.notes.join(' ')).toMatch(
      /áudio sem conversão — binário do ffmpeg não encontrado \(option\): 5 arquivo\(s\) publicado\(s\) como está\(ão\), .* \(2 WAV\)/,
    );
    expect(out.report.notes.join(' ')).not.toContain(root); // sem caminho local nas notas
    expect(out.report.audio.notices).toEqual([expect.stringMatching(/^áudio sem conversão — /)]);

    // o mesmo site construído DEPOIS com o ffmpeg: os WAV/MP3 velhos saem de game/media (peso morto)
    const withFf = await buildAssets(project, sections, { projectDir, gameDir, cacheDir });
    expect(withFf.report.pruned).toEqual(
      [`media/${ids.big}.mp3`, `media/${ids.bgm}.wav`, `media/${ids.sfx}.wav`].sort(),
    );
  }, 60_000);
});
