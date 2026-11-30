/**
 * W20: baixar bytes gerados no navegador (o .zip do projeto, o site do jogo) por um `<a download>` com URL `blob:` — a
 * mesma via nos dois modos (o Edge salva em Downloads como qualquer download).
 */
export function downloadBytes(data: Uint8Array | Blob, name: string, type = 'application/zip'): void {
  const blob = data instanceof Blob ? data : new Blob([data as BlobPart], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // a URL fica um pouco (o navegador começa o download depois do clique)
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
