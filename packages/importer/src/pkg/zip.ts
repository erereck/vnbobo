/**
 * Leitor de ZIP — entrada NODE. O leitor (puro) está em `zip-core.ts` (núcleo do Worker, F7/I1) e é reexportado
 * aqui: quem importa `pkg/zip.ts` (testes, `@vnbobo/assets`) continua com a mesma API, mais `fileByteSource`.
 *
 * Implementado pelo arquiteto (infraestrutura compartilhada pelos agentes do importador); cedido à I1 na F7.
 */
import { open } from 'node:fs/promises';
import type { ByteSource } from './zip-core.ts';

export * from './zip-core.ts';

/** Arquivo em disco, somente leitura (os originais NUNCA são modificados). */
export async function fileByteSource(path: string): Promise<ByteSource> {
  const fh = await open(path, 'r');
  const { size } = await fh.stat();
  return {
    size,
    async read(offset, length) {
      const buf = new Uint8Array(length);
      let done = 0;
      while (done < length) {
        const { bytesRead } = await fh.read(buf, done, length - done, offset + done);
        if (bytesRead === 0) throw new Error(`Leitura além do fim (${offset + done}/${size})`);
        done += bytesRead;
      }
      return buf;
    },
    close: () => fh.close(),
  };
}
