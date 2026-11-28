/**
 * QR do SITE PUBLICADO ("No ar ✓" e "Versão publicada" do Jogar no Celular): o MESMO `qrcode` do QR da rede local, em
 * SVG (sem canvas). O texto codificado é EXATAMENTE o endereço (o teste confere pela API do `qrcode`).
 */
import * as QRCode from 'qrcode';

/** Opções do QR (as do Jogar no Celular). */
export const QR_OPTIONS = { type: 'svg', margin: 1, errorCorrectionLevel: 'M' } as const;

/** SVG do QR de `text` como `data:` URL (para um `<img>`). */
export async function qrDataUrl(text: string): Promise<string> {
  const svg = await QRCode.toString(text, QR_OPTIONS);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
