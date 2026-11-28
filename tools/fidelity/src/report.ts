/**
 * Relatório HTML AUTOCONTIDO da checagem de sanidade (abre offline, `file://`): dados num
 * `<script type="application/json">`, CSS e JS embutidos, imagens por caminho relativo (capturas
 * e diferenças na pasta do relatório; renders do PowerPoint em `local/renders/`). Piores
 * primeiro; filtros por capítulo, categoria, severidade, camada e texto; captura × PowerPoint
 * lado a lado ou sobrepostos (opacidade), máscara de diferença e as caixas dos achados.
 */
import { SANITY_CODES, type SanityReport } from './types.ts';

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** JSON seguro dentro de `<script>`. */
const jsonScript = (v: unknown): string => JSON.stringify(v).replace(/</g, '\\u003c');

const CSS = `
:root{--bg:#f7f7f5;--fg:#1d1d1b;--muted:#6b6b66;--card:#fff;--line:#deded8;--erro:#c62828;--aviso:#b26a00;--info:#4a6c8c;--ok:#2e7d32;--chip:#efefea;--accent:#3355aa}
@media (prefers-color-scheme:dark){:root{--bg:#141413;--fg:#e9e9e4;--muted:#a0a09a;--card:#1f1f1d;--line:#34342f;--erro:#ef6a6a;--aviso:#f0a83a;--info:#8fb3d6;--ok:#7bc47f;--chip:#2a2a27;--accent:#8fa8ff}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
header{padding:20px 24px 8px}h1{margin:0 0 4px;font-size:22px}h2{font-size:17px;margin:22px 0 8px}
.muted{color:var(--muted)}.wrap{padding:0 24px 40px}
.kpis{display:flex;flex-wrap:wrap;gap:10px;margin:12px 0}.kpi{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:8px 12px;min-width:120px}
.kpi b{display:block;font-size:20px}.erro{color:var(--erro)}.aviso{color:var(--aviso)}.info{color:var(--info)}.ok{color:var(--ok)}
table{display:block;max-width:100%;overflow-x:auto;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:8px;overflow:hidden;font-size:13px}
th,td{padding:5px 9px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}th{font-weight:600;background:var(--chip)}
td.n{text-align:right;font-variant-numeric:tabular-nums}
details{margin:8px 0}summary{cursor:pointer;font-weight:600}
.bar{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--line);padding:10px 24px;display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.bar label{display:inline-flex;gap:4px;align-items:center}.bar select,.bar input[type=search]{background:var(--card);color:var(--fg);border:1px solid var(--line);border-radius:6px;padding:4px 6px}
.cards{display:grid;gap:14px;margin-top:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px}
.card h3{margin:0;font-size:15px;display:flex;flex-wrap:wrap;gap:8px;align-items:baseline}
.chip{background:var(--chip);border-radius:999px;padding:1px 8px;font-size:12px}
.imgs{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:8px;margin:10px 0}
.pane{position:relative;aspect-ratio:16/9;background:#000;border-radius:6px;overflow:hidden}
.pane img{position:absolute;inset:0;width:100%;height:100%;object-fit:fill}
.pane .lbl{position:absolute;left:6px;top:6px;background:#000a;color:#fff;font-size:11px;padding:1px 6px;border-radius:4px;z-index:3}
.pane img.mask{image-rendering:pixelated;opacity:.55;mix-blend-mode:normal}
.box{position:absolute;border:2px solid var(--erro);z-index:2;pointer-events:none}.box.aviso{border-color:var(--aviso)}.box.info{border-color:var(--info);border-style:dashed}
.tools{display:flex;gap:10px;align-items:center;font-size:12px;flex-wrap:wrap}
ul.f{margin:6px 0 0;padding-left:18px}ul.f li{margin:2px 0;overflow-wrap:anywhere}.code{font-family:ui-monospace,Consolas,monospace;font-size:12px}
.more{margin:16px 0;text-align:center}button{background:var(--card);color:var(--fg);border:1px solid var(--line);border-radius:6px;padding:6px 14px;cursor:pointer}
.legend td:first-child{white-space:nowrap}
.feat{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:10px 12px;margin:8px 0}
.crops{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}.crops figure{margin:0}.crops img{max-height:140px;max-width:260px;border:1px solid var(--line);border-radius:4px;background:#000}
.crops figcaption{font-size:11px;color:var(--muted)}
@media (max-width:600px){header,.wrap,.bar{padding-left:12px;padding-right:12px}}
`;

const JS = `
const D=JSON.parse(document.getElementById('data').textContent);
const CODES=D.codes;const SEV={erro:0,aviso:1,info:2};
const $=(s,r=document)=>r.querySelector(s);
const el=(t,a={},...c)=>{const e=document.createElement(t);for(const[k,v]of Object.entries(a)){if(k==='class')e.className=v;else if(k==='text')e.textContent=v;else e.setAttribute(k,v)}for(const x of c)if(x!=null)e.append(x);return e};
const pct=v=>v==null?'—':(v*100).toFixed(2)+' %';
const state={chapter:'',sev:{erro:true,aviso:true,info:false},cat:'',layer:'',q:'',only:true,sort:'score',shown:0};
function sevOf(s){let m=3;for(const f of s.findings)if(state.sev[f.severity])m=Math.min(m,SEV[f.severity]);return m}
function visibleFindings(s){return s.findings.filter(f=>state.sev[f.severity]&&(!state.cat||f.category===state.cat)&&(!state.layer||f.layer===state.layer))}
function filtered(){const q=state.q.trim().toLowerCase();let L=D.slides.filter(s=>{if(state.chapter&&s.chapter!==state.chapter)return false;const vf=visibleFindings(s);if(state.only&&!vf.length)return false;if(q&&!(s.slideId.toLowerCase().includes(q)||vf.some(f=>(f.objectId||'').toLowerCase().includes(q)||f.message.toLowerCase().includes(q)||f.code.includes(q))))return false;return true});
if(state.sort==='pixel')L.sort((a,b)=>((b.pixels||{}).diffLow||0)-((a.pixels||{}).diffLow||0));else if(state.sort==='game')L.sort((a,b)=>a.chapter.localeCompare(b.chapter)||a.index-b.index);else L.sort((a,b)=>b.score-a.score);return L}
function boxDiv(f){const b=f.box;if(!b)return null;const W=D.stage.w,H=D.stage.h;const d=el('div',{class:'box '+f.severity,title:f.code+': '+f.message});d.style.left=(b.x/W*100)+'%';d.style.top=(b.y/H*100)+'%';d.style.width=Math.max(.4,b.w/W*100)+'%';d.style.height=Math.max(.4,b.h/H*100)+'%';return d}
function card(s){const vf=visibleFindings(s);const c=el('div',{class:'card',id:'s-'+s.slideId});
const h=el('h3',{},el('span',{class:'code',text:s.slideId}),el('span',{class:'chip',text:s.chapter+' / '+s.section}),el('span',{class:'chip',text:'pos. '+s.index}));
if(s.hidden)h.append(el('span',{class:'chip',text:'oculto'}));
if(s.pixels)h.append(el('span',{class:'chip',title:'métrica oficial (640×360) / tolerante (160×90)',text:'pixels '+pct(s.pixels.diff)+' / '+pct(s.pixels.diffLow)}));
if(s.effects&&s.effects.total)h.append(el('span',{class:'chip',text:'efeitos sondados '+s.effects.probed+'/'+s.effects.total}));
const n={erro:0,aviso:0,info:0};for(const f of s.findings)n[f.severity]++;
h.append(el('span',{class:'chip'},el('span',{class:'erro',text:n.erro+' erro'}),' · ',el('span',{class:'aviso',text:n.aviso+' aviso'}),' · ',el('span',{class:'info',text:n.info+' info'})));
c.append(h);
const imgs=el('div',{class:'imgs'});
const shot=el('div',{class:'pane'},el('span',{class:'lbl',text:'VNbobo'}));
if(s.shot)shot.append(el('img',{src:s.shot,loading:'lazy',alt:'captura'}));
for(const f of vf){const b=boxDiv(f);if(b)shot.append(b)}
const ref=el('div',{class:'pane'},el('span',{class:'lbl',text:'PowerPoint'}));
if(s.render)ref.append(el('img',{src:s.render,loading:'lazy',alt:'render'}));
imgs.append(shot,ref);c.append(imgs);
const tools=el('div',{class:'tools'});
if(s.render&&s.shot){const ov=el('input',{type:'range',min:'0',max:'100',value:'0',title:'sobrepor o PowerPoint na captura'});const top=el('img',{src:s.render,alt:'',loading:'lazy'});top.style.opacity='0';top.style.zIndex='1';shot.append(top);ov.oninput=()=>{top.style.opacity=ov.value/100};tools.append(el('label',{},'sobrepor PowerPoint ',ov))}
if(s.diffImage){const cb=el('input',{type:'checkbox'});const m=el('img',{src:s.diffImage,class:'mask',alt:'',loading:'lazy'});m.style.display='none';m.style.zIndex='1';shot.append(m);cb.onchange=()=>{m.style.display=cb.checked?'':'none'};tools.append(el('label',{},cb,' diferença (160×90)'))}
if(s.known&&s.known.length)tools.append(el('span',{class:'muted',text:'aproximações conhecidas: '+s.known.map(k=>k.code+(k.count>1?' ×'+k.count:'')).join(', ')}));
c.append(tools);
if(vf.length){const ul=el('ul',{class:'f'});vf.sort((a,b)=>SEV[a.severity]-SEV[b.severity]);for(const f of vf){ul.append(el('li',{},el('b',{class:f.severity,text:f.severity}),' ',el('span',{class:'code',text:f.code}),' ',el('span',{class:'muted',text:'['+f.layer+']'}),' ',f.message))}c.append(ul)}
return c}
function render(reset){const L=filtered();const box=$('#cards');if(reset){box.textContent='';state.shown=0}const next=L.slice(state.shown,state.shown+60);for(const s of next)box.append(card(s));state.shown+=next.length;$('#count').textContent=L.length+' slide(s)';$('#more').style.display=state.shown<L.length?'':'none'}
function setup(){const ch=$('#f-chapter');for(const c of D.chapters)ch.append(el('option',{value:c,text:c}));const cat=$('#f-cat');for(const c of D.categories)cat.append(el('option',{value:c,text:c}));const ly=$('#f-layer');for(const c of D.layers)ly.append(el('option',{value:c,text:c}));
ch.onchange=()=>{state.chapter=ch.value;render(true)};cat.onchange=()=>{state.cat=cat.value;render(true)};ly.onchange=()=>{state.layer=ly.value;render(true)};
for(const s of ['erro','aviso','info']){const cb=$('#f-'+s);cb.checked=state.sev[s];cb.onchange=()=>{state.sev[s]=cb.checked;render(true)}}
const only=$('#f-only');only.checked=state.only;only.onchange=()=>{state.only=only.checked;render(true)};
const so=$('#f-sort');so.onchange=()=>{state.sort=so.value;render(true)};
let t=0;$('#f-q').oninput=e=>{clearTimeout(t);t=setTimeout(()=>{state.q=e.target.value;render(true)},200)};
$('#more').onclick=()=>render(false);
document.querySelectorAll('[data-code]').forEach(a=>a.addEventListener('click',e=>{e.preventDefault();state.q=a.dataset.code;$('#f-q').value=a.dataset.code;state.sev={erro:true,aviso:true,info:true};for(const s of ['erro','aviso','info'])$('#f-'+s).checked=true;render(true);$('#cards').scrollIntoView()}));
render(true)}
setup();
`;

/** HTML do relatório (uma página, offline). */
export function renderSanityHtml(report: SanityReport): string {
  const r = report.run;
  const t = report.totals;
  const seen = [...new Set(report.slides.map((s) => s.chapter))];
  const chapters = [
    ...(r.chapters ?? []).filter((c) => seen.includes(c)),
    ...seen.filter((c) => !(r.chapters ?? []).includes(c)),
  ];
  const categories = [...new Set(report.slides.flatMap((s) => s.findings.map((f) => f.category)))].sort();
  const layers = [...new Set(report.slides.flatMap((s) => s.findings.map((f) => f.layer)))].sort();
  const data = {
    stage: { w: 960, h: 540 },
    chapters,
    categories,
    layers,
    codes: SANITY_CODES,
    slides: report.slides,
  };
  const perChapter = chapters.map((c) => {
    const list = report.slides.filter((s) => s.chapter === c);
    const px = list.filter((s) => s.pixels);
    const n = { erro: 0, aviso: 0, info: 0 };
    for (const s of list) for (const f of s.findings) n[f.severity]++;
    const slidesErro = list.filter((s) => s.findings.some((f) => f.severity === 'erro')).length;
    const mean = px.length ? px.reduce((a, s) => a + (s.pixels?.diff ?? 0), 0) / px.length : null;
    const meanLow = px.length ? px.reduce((a, s) => a + (s.pixels?.diffLow ?? 0), 0) / px.length : null;
    const eff = list.reduce((a, s) => ({ p: a.p + (s.effects?.probed ?? 0), t: a.t + (s.effects?.total ?? 0) }), {
      p: 0,
      t: 0,
    });
    return `<tr><td>${esc(c)}</td><td class="n">${list.length}</td><td class="n erro">${n.erro}</td><td class="n aviso">${n.aviso}</td><td class="n info">${n.info}</td><td class="n">${slidesErro}</td><td class="n">${eff.p}/${eff.t}</td><td class="n">${mean === null ? '—' : `${(mean * 100).toFixed(2)} %`}</td><td class="n">${meanLow === null ? '—' : `${(meanLow * 100).toFixed(2)} %`}</td></tr>`;
  });
  const codeRows = Object.entries(SANITY_CODES)
    .map(([code, info]) => {
      const n = t.byCode[code] ?? 0;
      return `<tr><td class="code"><a href="#" data-code="${esc(code)}">${esc(code)}</a></td><td>${esc(info.category)}</td><td>${esc(info.layer)}</td><td class="${info.severity}">${info.severity}</td><td class="n">${n}</td><td>${esc(info.description)}</td></tr>`;
    })
    .join('');
  const trRows = report.transitions
    .map(
      (a) =>
        `<tr><td>${esc(a.type)}${a.dir ? ` ${esc(a.dir)}` : ''}${a.throughBlack ? ' (preto)' : ''}</td><td class="code">${esc(a.from)} → ${esc(a.to)}</td><td>${esc(a.expectedKind)} · ${a.expectedMs} ms</td><td>${esc(a.observedKind)} · ${a.observedMs === null ? '—' : `${Math.round(a.observedMs)} ms`}</td><td class="${a.ok ? 'ok' : a.observedKind === 'erro' ? 'aviso' : 'erro'}">${a.ok ? 'igual' : a.observedKind === 'erro' ? 'não observada' : 'DIFERENTE'}</td><td>${esc(a.note ?? '')}</td></tr>`,
    )
    .join('');
  const feats = report.features
    .map((f) => {
      const crops = (f.crops ?? [])
        .map(
          (c) =>
            `<figure><img src="${esc(c.ours)}" alt="VNbobo" loading="lazy">${c.ref ? `<img src="${esc(c.ref)}" alt="PowerPoint" loading="lazy">` : ''}<figcaption class="code">${esc(c.slideId)}${c.label ? ` — ${esc(c.label)}` : ''}</figcaption></figure>`,
        )
        .join('');
      const measures = Object.entries(f.measures)
        .map(([k, v]) => `${esc(k)}: <b>${esc(String(v))}</b>`)
        .join(' · ');
      const verdictClass =
        f.verdict === 'confirmado'
          ? 'ok'
          : f.verdict === 'divergente'
            ? 'erro'
            : f.verdict === 'aproximado'
              ? 'aviso'
              : 'info';
      return `<div class="feat"><div><b>${esc(f.title)}</b> — <span class="${verdictClass}">${esc(f.verdict)}</span> <span class="muted">(${f.occurrences.length} ocorrência(s))</span></div>${measures ? `<div class="muted">${measures}</div>` : ''}${f.notes.length ? `<ul class="f">${f.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}${crops ? `<div class="crops">${crops}</div>` : ''}</div>`;
    })
    .join('');
  const counts = new Map<string, number>();
  for (const f of report.features) counts.set(f.verdict, (counts.get(f.verdict) ?? 0) + 1);
  const verdictCounts = [...counts].map(([v, n]) => `${n} ${v}`).join(', ');
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sanidade ${esc(r.projectId)}</title><style>${CSS}</style></head><body>
<header><h1>Checagem de sanidade — ${esc(r.projectId)}</h1>
<div class="muted">${esc(r.generatedAt)} · modo ${esc(r.mode)} · player ${esc(r.player)} · ${r.slides} slide(s) (${r.captured} capturado(s), ${r.cached} do cache${r.failed ? `, ${r.failed} falha(s)` : ''}) · ${(r.durationMs / 1000).toFixed(1)} s</div>
<div class="muted">DECISOES #19: a régua é "mesma animação no mesmo objeto, no mesmo momento, mesma finalidade". Pixels só ordenam suspeitos; os achados vêm da estrutura (XML original × projeto), do DOM montado, da timeline executada e do console/rede.${r.noXml.length ? ` Sem XML original (camada de importação pulada): ${esc(r.noXml.join(', '))}.` : ''}${r.noRenders.length ? ` Sem renders do PowerPoint: ${esc(r.noRenders.join(', '))}.` : ''}</div>
<div class="kpis"><div class="kpi"><span class="muted">erros</span><b class="erro">${t.bySeverity.erro}</b></div><div class="kpi"><span class="muted">avisos</span><b class="aviso">${t.bySeverity.aviso}</b></div><div class="kpi"><span class="muted">info</span><b class="info">${t.bySeverity.info}</b></div><div class="kpi"><span class="muted">slides com erro/aviso</span><b>${t.slidesWithFindings}</b></div><div class="kpi"><span class="muted">diferença média (oficial)</span><b>${(report.summary.meanDiff * 100).toFixed(2)} %</b></div></div>
</header>
<div class="wrap">
<h2>Por capítulo</h2>
<table><tr><th>capítulo</th><th>slides</th><th>erro</th><th>aviso</th><th>info</th><th>slides com erro</th><th>efeitos sondados</th><th>diferença média</th><th>tolerante</th></tr>${perChapter.join('')}</table>
<details><summary>Códigos (clique para filtrar)</summary><table class="legend"><tr><th>código</th><th>categoria</th><th>camada</th><th>severidade</th><th>nº</th><th>o que é</th></tr>${codeRows}</table></details>
<details${report.transitions.some((a) => !a.ok && a.observedKind !== 'erro') ? ' open' : ''}><summary>Transições executadas no Edge (${report.transitions.length} amostra(s))</summary><table><tr><th>tipo</th><th>amostra</th><th>esperado</th><th>observado</th><th></th><th>nota</th></tr>${trRows}</table></details>
${feats ? `<details><summary>Conferências da onda 2 (PLANO_F0, T12): ${esc(verdictCounts)}</summary>${feats}</details>` : ''}
</div>
<div class="bar">
<label>capítulo <select id="f-chapter"><option value="">todos</option></select></label>
<label>categoria <select id="f-cat"><option value="">todas</option></select></label>
<label>camada <select id="f-layer"><option value="">todas</option></select></label>
<label><input type="checkbox" id="f-erro"> <span class="erro">erro</span></label>
<label><input type="checkbox" id="f-aviso"> <span class="aviso">aviso</span></label>
<label><input type="checkbox" id="f-info"> <span class="info">info</span></label>
<label><input type="checkbox" id="f-only"> só com achados</label>
<label>ordem <select id="f-sort"><option value="score">pior primeiro</option><option value="pixel">pixels (tolerante)</option><option value="game">ordem do jogo</option></select></label>
<input type="search" id="f-q" placeholder="slide, objeto, código…">
<span id="count" class="muted"></span>
</div>
<div class="wrap"><div id="cards" class="cards"></div><div class="more"><button id="more">mais</button></div></div>
<script type="application/json" id="data">${jsonScript(data)}</script>
<script>${JS}</script>
</body></html>
`;
}
