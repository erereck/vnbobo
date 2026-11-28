/**
 * W19 (PPTX-03): mídia que o NAVEGADOR não toca é reconhecida pelo conteúdo — ASF (WMV/WMA, o "filme antigo" do
 * PowerPoint 2003), AVI, MIDI e AIFF — com o mime certo (o importador avisa o formato pelo nome; o build diz o motivo)
 * e `kind: 'other'` (não é publicada). Antes: `null` → `application/octet-stream` sem nome de formato. Bytes
 * SINTÉTICOS (só as assinaturas).
 */
import { describe, expect, it } from 'vitest';
import { sniff } from '../src/sniff.ts';

const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));

describe('W19 sniff — mídia que o navegador não toca', () => {
  it('ASF (WMV/WMA), AVI, MIDI e AIFF/AIFC: mime e extensão do formato, kind other', () => {
    const asf = new Uint8Array([
      0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11, 0xa6, 0xd9, 0x00, 0xaa, 0x00, 0x62, 0xce, 0x6c, 1, 2, 3,
    ]);
    expect(sniff(asf)).toEqual({ mime: 'video/x-ms-asf', ext: 'asf', kind: 'other' });
    expect(sniff(new Uint8Array([...ascii('RIFF'), 0, 0, 0, 0, ...ascii('AVI LIST')]))).toEqual({
      mime: 'video/x-msvideo',
      ext: 'avi',
      kind: 'other',
    });
    expect(sniff(new Uint8Array([...ascii('MThd'), 0, 0, 0, 6, 0, 1]))).toEqual({
      mime: 'audio/midi',
      ext: 'mid',
      kind: 'other',
    });
    for (const t of ['AIFF', 'AIFC'])
      expect(sniff(new Uint8Array([...ascii('FORM'), 0, 0, 0, 0, ...ascii(t)]))).toEqual({
        mime: 'audio/aiff',
        ext: 'aif',
        kind: 'other',
      });
  });

  it('os que tocam continuam (controle): WAV, MP3, MP4/M4A, OGG', () => {
    expect(sniff(new Uint8Array([...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WAVE')]))?.kind).toBe('audio');
    expect(sniff(new Uint8Array([...ascii('ID3'), 3, 0]))?.kind).toBe('audio');
    expect(sniff(new Uint8Array([0, 0, 0, 0x18, ...ascii('ftypisom')]))?.kind).toBe('video');
    expect(sniff(new Uint8Array([0, 0, 0, 0x18, ...ascii('ftypM4A ')]))?.kind).toBe('audio');
    expect(sniff(new Uint8Array(ascii('OggS')))?.kind).toBe('audio');
    // uma ASF truncada (menos que o GUID) não é ASF
    expect(sniff(new Uint8Array([0x30, 0x26, 0xb2, 0x75]))).toBeNull();
  });
});
