/**
 * A folha de revisão em HTML (F8.13a): uma linha por caixa — falante, texto, origem — ao lado da miniatura do quadro
 * ativo e do resumo do palco, com filtros ("só caixas sobre tela cheia", "só falas fora do palco", falante, busca).
 * Autocontida (abre offline, sem rede); as miniaturas são caminhos RELATIVOS (`miniaturas/<chave>.jpg`) — nenhum
 * caminho do PC entra no HTML. Sem data: a mesma entrada dá os mesmos bytes.
 */
import type { StageSummary } from './stage.ts';

export interface SheetRow {
  n: number;
  slide: string;
  section: string;
  sectionTitle: string;
  sectionFile: string;
  inSection: number;
  speaker: string | null;
  speakerName: string;
  text: string;
  origin?: string;
  notes?: string;
  /** Miniatura relativa à pasta da folha (`null` = a captura falhou). */
  thumb: string | null;
  stage: StageSummary | null;
  errors: string[];
}

export interface SheetHeader {
  projectTitle: string;
  chapterId: string;
  chapterTitle: string;
  captured: number;
  cached: number;
  failed: number;
  /** Avisos mostrados no topo da folha. */
  warnings?: readonly string[];
}

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function stageLine(s: StageSummary | null): string {
  if (!s) return '<span class="bad">palco não lido</span>';
  const parts: string[] = [];
  if (s.fullscreen) parts.push(`<span class="chip full">tela cheia: ${esc(s.fullscreen)}</span>`);
  if (s.background) parts.push(`<span class="chip">fundo: ${esc(s.background)}</span>`);
  for (const c of s.characters)
    parts.push(
      `<span class="chip ${c.covered ? 'covered' : 'char'}">${esc(c.name)}${c.expression ? ` · ${esc(c.expression)}` : ''} · ${c.slot} (${c.xPct} %)${c.covered ? ' · sob a tela' : ''}</span>`,
    );
  for (const o of s.others) parts.push(`<span class="chip other">${esc(o)}</span>`);
  if (!parts.length) parts.push('<span class="muted">palco vazio</span>');
  return parts.join(' ');
}

function row(r: SheetRow): string {
  const full = r.stage?.fullscreen ? '1' : '0';
  const off = r.stage?.offstage ? '1' : '0';
  const who = r.speaker === null ? '(narração)' : r.speakerName;
  const thumb = r.thumb
    ? `<a href="${esc(r.thumb)}" target="_blank" rel="noopener"><img src="${esc(r.thumb)}" width="320" height="180" loading="lazy" alt="quadro da caixa ${r.n}"></a>`
    : '<div class="nothumb">sem miniatura</div>';
  const origin = [
    `${esc(r.sectionTitle !== r.section ? `${r.sectionTitle} (${r.section})` : r.section)} · caixa ${r.inSection}`,
    r.origin ? esc(r.origin) : '',
    `<code>${esc(r.slide)}</code>`,
  ]
    .filter(Boolean)
    .join(' · ');
  return `<article class="row" data-full="${full}" data-off="${off}" data-who="${esc(r.speaker ?? '')}">
<div class="thumb">${thumb}</div>
<div class="body"><div class="head"><span class="n">#${r.n}</span> <b class="who${r.speaker === null ? ' narr' : ''}">${esc(who)}</b>${r.stage?.offstage ? ' <span class="flag">fora do palco</span>' : ''}</div>
<p class="text">${esc(r.text)}</p>
<div class="stage">${stageLine(r.stage)}</div>
<div class="origin">${origin}</div>${r.notes ? `<div class="notes">${esc(r.notes)}</div>` : ''}${r.errors.length ? `<div class="bad">${r.errors.map(esc).join('<br>')}</div>` : ''}
</div></article>`;
}

export function renderSheetHtml(h: SheetHeader, rows: readonly SheetRow[]): string {
  const speakers = [
    ...new Map(rows.filter((r) => r.speaker !== null).map((r) => [r.speaker as string, r.speakerName])).entries(),
  ].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
  const full = rows.filter((r) => r.stage?.fullscreen).length;
  const off = rows.filter((r) => r.stage?.offstage).length;
  const title = `Revisão · ${h.chapterTitle}`;
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<style>
:root{--bg:#f6f5f2;--fg:#1d1d1b;--muted:#6b6a66;--card:#fff;--line:#0000001a;--chip:#ecebe6;--full:#ffe2b8;--char:#d9ecff;--cov:#e6e6e6;--bad:#b3261e;--flag:#7a3db8}
@media (prefers-color-scheme:dark){:root{--bg:#151514;--fg:#e9e8e3;--muted:#9a9993;--card:#1f1f1d;--line:#ffffff1f;--chip:#2c2c29;--full:#5a3d12;--char:#17344f;--cov:#333;--bad:#ff8a80;--flag:#c79bff}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.45 system-ui,sans-serif}
header{position:sticky;top:0;z-index:2;background:var(--bg);border-bottom:1px solid var(--line);padding:12px 16px}
h1{font-size:18px;margin:0 0 4px}.sum{color:var(--muted);font-size:13px;margin:0 0 8px}
.filters{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center}
.filters label{display:inline-flex;align-items:center;gap:6px;min-height:44px;cursor:pointer}
.filters input[type=checkbox]{width:20px;height:20px}
.filters select,.filters input[type=search]{min-height:44px;font:inherit;padding:0 10px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:var(--fg)}
main{padding:12px 16px;display:flex;flex-direction:column;gap:10px}
.row{display:grid;grid-template-columns:320px 1fr;gap:14px;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px}
.row[hidden]{display:none}
.thumb img{display:block;width:320px;height:180px;object-fit:contain;background:#000;border-radius:6px}
.nothumb{width:320px;height:180px;display:grid;place-items:center;background:var(--chip);border-radius:6px;color:var(--bad)}
.head{font-size:13px;color:var(--muted)}.who{color:var(--fg);font-size:15px}.who.narr{font-style:italic;font-weight:500}
.text{margin:4px 0 8px;font-size:16px;white-space:pre-wrap}
.chip{display:inline-block;background:var(--chip);border-radius:999px;padding:2px 9px;margin:0 4px 4px 0;font-size:12.5px}
.chip.full{background:var(--full)}.chip.char{background:var(--char)}.chip.covered{background:var(--cov);text-decoration:line-through}
.origin,.notes{font-size:12px;color:var(--muted);margin-top:4px;overflow-wrap:anywhere}.muted{color:var(--muted)}
.flag{color:var(--flag);font-weight:600;font-size:12px}.bad{color:var(--bad);font-size:13px}
.empty{color:var(--muted);padding:24px 0}
@media (max-width:720px){.row{grid-template-columns:1fr}.thumb img,.nothumb{width:100%;height:auto;aspect-ratio:16/9}}
</style></head><body>
<header><h1>${esc(title)}</h1>
<p class="sum">${esc(h.projectTitle)} · capítulo <code>${esc(h.chapterId)}</code> · ${rows.length} caixa(s) · ${full} sobre tela cheia · ${off} fora do palco · miniaturas: ${h.captured} capturada(s), ${h.cached} do cache${h.failed ? `, <span class="bad">${h.failed} falharam</span>` : ''}</p>
${(h.warnings ?? []).map((w) => `<p class="bad warn">aviso: ${esc(w)}</p>`).join('')}<div class="filters">
<label><input type="checkbox" id="f-full"> só caixas sobre tela cheia</label>
<label><input type="checkbox" id="f-off"> só falas fora do palco</label>
<select id="f-who" aria-label="falante"><option value="*">todos os falantes</option><option value="">(narração)</option>${speakers.map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`).join('')}</select>
<input type="search" id="f-q" placeholder="buscar no texto" aria-label="buscar no texto">
<span id="f-count" class="sum"></span>
</div></header>
<main id="rows">
${rows.map(row).join('\n')}
<p class="empty" id="f-empty" hidden>nenhuma caixa com esses filtros</p>
</main>
<script>
(function(){
var rows=[].slice.call(document.querySelectorAll('.row'));
var full=document.getElementById('f-full'),off=document.getElementById('f-off'),who=document.getElementById('f-who'),q=document.getElementById('f-q');
function norm(s){return s.toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g,'');}
var texts=rows.map(function(r){return norm(r.querySelector('.text').textContent||'');});
function apply(){var n=0,qq=norm(q.value.trim());rows.forEach(function(r,i){var ok=(!full.checked||r.dataset.full==='1')&&(!off.checked||r.dataset.off==='1')&&(who.value==='*'||r.dataset.who===who.value)&&(!qq||texts[i].indexOf(qq)>=0);r.hidden=!ok;if(ok)n++;});
document.getElementById('f-count').textContent=n+' de '+rows.length;document.getElementById('f-empty').hidden=n>0;}
[full,off,who].forEach(function(e){e.addEventListener('change',apply);});q.addEventListener('input',apply);apply();
})();
</script>
</body></html>
`;
}
