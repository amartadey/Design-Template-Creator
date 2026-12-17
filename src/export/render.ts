// Generates the client-facing presentation: HTML, CSS and JS as strings.
import type { Hotspot, HotspotTarget, Page, Project, Settings, Sticky, Variant } from '../types';
import { VARIANTS } from '../types';
import { esc, formatDate, safeUrl } from '../lib/util';
import { assignRanges, placeHotspot, regions } from './layout';

export interface TileOut { src: string; y: number; h: number }
export interface VariantOut { w: number; h: number; bg: string; tiles: TileOut[]; sticky: Sticky; hotspots: Hotspot[] }
export interface PageOut {
  page: Page;
  /** File name in multi-page modes (index.html, about.php…). */
  file: string;
  variants: Partial<Record<Variant, VariantOut>>;
  thumb?: string;
  rev: number;
  updatedAt: number;
  note: string;
}
export type Mode = 'mpa' | 'php' | 'spa';
export interface Site {
  project: Project;
  pages: PageOut[];
  mode: Mode;
  /** File of the cover/overview page, or null when the cover is off. */
  overviewFile: string | null;
  logo?: string;
  pwHash?: string;
}

const pct = (n: number) => `${+n.toFixed(4)}%`;
const OVERVIEW = 'overview';

const hrefOf = (s: Site, po: PageOut) => (s.mode === 'spa' ? `#/${po.page.slug}` : po.file);
const overviewHref = (s: Site) => (s.overviewFile ? (s.mode === 'spa' ? `#/${OVERVIEW}` : s.overviewFile) : null);

function targetHref(s: Site, t: HotspotTarget): { href: string; external: boolean; label: string } | null {
  if (t.kind === 'url') {
    const href = safeUrl(t.url);
    return href ? { href, external: true, label: href } : null;
  }
  const po = s.pages.find((p) => p.page.id === t.pageId);
  return po ? { href: hrefOf(s, po), external: false, label: `Go to ${po.page.name}` } : null;
}

function variantHtml(s: Site, po: PageOut, v: VariantOut, cls: string, eager: boolean) {
  const o = s.project.settings.output;
  const dw = o.fullWidth ? 0 : Math.round(o.retina ? v.w / 2 : v.w);
  const regs = regions(v.h, v.sticky);
  const spots = regs.map(() => [] as string[]);
  for (const hs of v.hotspots) {
    const t = targetHref(s, hs.target);
    if (!t) continue;
    const r = placeHotspot(hs, v.h, regs);
    spots[r.region].push(
      `<a class="hs" href="${esc(t.href)}"${t.external ? ' target="_blank" rel="noopener"' : ''} aria-label="${esc(t.label)}" style="left:${pct(r.left)};top:${pct(r.top)};width:${pct(r.width)};height:${pct(r.height)}"></a>`,
    );
  }
  let first = true;
  const body = regs
    .map((r, i) => {
      const imgs = v.tiles
        .filter((t) => t.y < r.y + r.h && t.y + t.h > r.y)
        .map((t) => {
          const alt = first ? esc(po.page.alt || po.page.name) : '';
          const load = first && eager ? 'fetchpriority="high"' : 'loading="lazy"';
          first = false;
          return `<img src="${esc(t.src)}" alt="${alt}" ${load} decoding="async" style="top:${pct(((t.y - r.y) / r.h) * 100)};height:${pct((t.h / r.h) * 100)}">`;
        })
        .join('');
      const pin = r.pin ? ` pin-${r.pin[0]}` : '';
      return `<div class="rg${pin}" style="aspect-ratio:${v.w}/${r.h}">${imgs}${spots[i].join('')}</div>`;
    })
    .join('\n');
  return `<div class="vr ${cls}" style="background:${esc(v.bg)}"><div class="frame"${dw ? ` style="max-width:${dw}px"` : ''}>\n${body}\n</div></div>`;
}

function pageBody(s: Site, po: PageOut, eager: boolean) {
  const available = VARIANTS.filter((v) => po.variants[v]);
  const ranges = assignRanges(available);
  const single = ranges.size === 1;
  const parts = [...ranges].map(([v, rs]) => variantHtml(s, po, po.variants[v]!, rs.map((r) => `r-${r}`).join(' '), eager && single));
  if (!parts.length) parts.push(`<p class="empty">No design uploaded for ${esc(po.page.name)} yet.</p>`);
  const o = s.project.settings.output;
  if (o.revisionBadge) parts.push(`<div class="badge">v${po.rev} · Updated ${formatDate(po.updatedAt)}</div>`);
  return parts.join('\n');
}

type Active = (key: string) => string;

function navHtml(s: Site, active: Active) {
  const m = s.project.settings.menu;
  const groups: { name: string; pages: PageOut[] }[] = [];
  for (const po of s.pages) {
    if (po.page.hidden) continue;
    const g = po.page.group.trim();
    const existing = g ? groups.find((x) => x.name === g) : undefined;
    if (existing) existing.pages.push(po);
    else groups.push({ name: g, pages: [po] });
  }
  const link = (po: PageOut) => `<li><a href="${esc(hrefOf(s, po))}"${active(po.page.slug)}>${esc(po.page.name)}</a></li>`;
  const items = groups
    .map((g) =>
      g.name
        ? `<li class="grp"><button type="button" aria-haspopup="true">${esc(g.name)}<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 4l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></button><ul>${g.pages.map(link).join('')}</ul></li>`
        : g.pages.map(link).join(''),
    )
    .join('');
  const ov = overviewHref(s);
  const icon = (d: string) => `<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const tools = [
    ov ? `<a href="${esc(ov)}" data-ov title="All pages (G)" aria-label="All pages"${active(OVERVIEW)}>${icon('M2.5 2.5h4v4h-4zM9.5 2.5h4v4h-4zM2.5 9.5h4v4h-4zM9.5 9.5h4v4h-4z')}</a>` : '',
    m.pager
      ? `<a data-prev aria-label="Previous page" aria-disabled="true">${icon('M10 3L5 8l5 5')}</a><span class="cnt" data-count></span><a data-next aria-label="Next page" aria-disabled="true">${icon('M6 3l5 5-5 5')}</a>`
      : '',
  ].join('');
  const cls = ['nav', `nav-${m.position}`, `st-${m.style}`, m.glass ? 'glass' : ''].filter(Boolean).join(' ');
  return `<header class="${cls}" id="dtc-nav">
<button type="button" class="burger" aria-label="Menu" aria-expanded="false">${icon('M2.5 4.5h11M2.5 8h11M2.5 11.5h11')}</button>
<ul class="menu">${items}</ul>
${tools ? `<div class="tools">${tools}</div>` : ''}
</header>`;
}

function coverHtml(s: Site) {
  const p = s.project;
  const updated = s.pages.filter((po) => po.rev > 1 || po.note);
  const latest = Math.max(p.updatedAt, ...s.pages.map((po) => po.updatedAt));
  return `<main class="cover" id="top">
${s.logo ? `<img class="cv-logo" src="${esc(s.logo)}" alt="${esc(p.client || p.name)}">` : ''}
${p.client ? `<p class="cv-client">${esc(p.client)}</p>` : ''}
<h1>${esc(p.name)}</h1>
<p class="cv-meta">${s.pages.length} page${s.pages.length === 1 ? '' : 's'}, last updated ${formatDate(latest)}${p.designer ? `. Designed by ${esc(p.designer)}` : ''}</p>
${
  updated.length
    ? `<section class="cv-new"><h2>What changed</h2><ul>${updated
        .map((po) => `<li><a href="${esc(hrefOf(s, po))}">${esc(po.page.name)}</a> is on version ${po.rev}${po.note ? `: ${esc(po.note)}` : ''}</li>`)
        .join('')}</ul></section>`
    : ''
}
<ul class="cv-grid">${s.pages
    .map(
      (po) =>
        `<li><a href="${esc(hrefOf(s, po))}">${po.thumb ? `<img src="${esc(po.thumb)}" alt="" loading="lazy" decoding="async">` : '<div class="cv-ph"></div>'}<span>${esc(po.page.name)}<small>v${po.rev}</small></span></a></li>`,
    )
    .join('')}</ul>
</main>`;
}

function gateHtml(s: Site) {
  if (!s.pwHash) return '';
  const who = s.project.designer ? esc(s.project.designer) : 'your designer';
  return `<div id="dtc-gate"><form><label for="dtc-pw">Enter the password to view ${esc(s.project.name)}</label><input id="dtc-pw" type="password" autocomplete="current-password" required><button>View designs</button><p hidden>That password is not right. Check it with ${who} and try again.</p></form></div>`;
}

function fontHref(font: string) {
  return `https://fonts.googleapis.com/css2?family=${font.trim().replace(/ /g, '+')}:wght@400;700&display=swap`;
}

function doc(o: { s: Site; title: string; desc?: string; page: string; body: string; nav: string; css: string; js: string; head?: string }) {
  const { s } = o;
  const st = s.project.settings;
  const cls = [st.menu.hideChrome ? 'nochrome' : ''].filter(Boolean).join(' ');
  return `<!DOCTYPE html>
<html lang="en"${cls ? ` class="${cls}"` : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(o.title)}</title>
${o.desc ? `<meta name="description" content="${esc(o.desc)}">\n` : ''}${st.output.noindex ? '<meta name="robots" content="noindex, nofollow">\n' : ''}${s.logo ? `<link rel="icon" href="${esc(s.logo)}">\n` : ''}<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${fontHref(st.font)}">
${o.css}
${s.pwHash ? `<script>try{if(sessionStorage.getItem('dtc-ok')!=='${s.pwHash}')document.documentElement.classList.add('locked')}catch(e){document.documentElement.classList.add('locked')}</script>\n` : ''}${o.head ?? ''}</head>
<body data-page="${esc(o.page)}">
${gateHtml(s)}${o.nav}
${o.body}
${st.menu.backToTop ? '<a class="totop" href="#top" aria-label="Back to top"><svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13V3M3.5 7.5L8 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></a>' : ''}
${o.js}
</body>
</html>
`;
}

const titleOf = (s: Site, po: PageOut) => `${po.page.title || po.page.name} | ${s.project.name}`;

export interface Assets {
  /** `<link>`/`<style>` tag and `<script>` tag to place in every document. */
  css: string;
  js: string;
}

/** One document per page (+ cover). Returns file name → HTML. */
export function renderMultiPage(s: Site, a: Assets): Record<string, string> {
  const files: Record<string, string> = {};
  const php = s.mode === 'php';
  if (php && s.pages.some((po) => !/^[a-z0-9-]+$/.test(po.page.slug))) throw new Error('A page file name has characters PHP cannot use. Rename it with letters, numbers and dashes.');
  const active: Active = php
    ? (key) => `<?= $page === '${key}' ? ' aria-current="page"' : '' ?>`
    : () => '';
  const navFor = (key: string) =>
    php ? `<?php include __DIR__ . '/inc/nav.php'; ?>` : navHtml(s, (k) => (k === key ? ' aria-current="page"' : ''));
  const wrap = (key: string, html: string) =>
    php ? `<?php $page = '${key}'; header('Cache-Control: no-cache'); ?>\n${html}` : html;
  if (php) files['inc/nav.php'] = navHtml(s, active) + '\n';
  s.pages.forEach((po, i) => {
    files[po.file] = wrap(
      po.page.slug,
      doc({
        s,
        title: titleOf(s, po),
        desc: po.page.metaDesc,
        page: po.page.slug,
        nav: navFor(po.page.slug),
        body: `<main id="top">\n${pageBody(s, po, i === 0 || po.page.isHome)}\n</main>`,
        ...a,
      }),
    );
  });
  if (s.overviewFile) {
    files[s.overviewFile] = wrap(OVERVIEW, doc({ s, title: s.project.name, page: OVERVIEW, nav: navFor(OVERVIEW), body: coverHtml(s), ...a }));
  }
  return files;
}

/** Every page in one document with hash routing. */
export function renderSinglePage(s: Site, a: Assets): string {
  const sections = s.pages.map((po) => `<section class="pg" data-page="${esc(po.page.slug)}" hidden>\n${pageBody(s, po, false)}\n</section>`);
  if (s.overviewFile) sections.unshift(`<section class="pg" data-page="${OVERVIEW}" hidden>\n${coverHtml(s)}\n</section>`);
  return doc({ s, title: s.project.name, page: '', nav: navHtml(s, () => ''), body: `<div id="top"></div>\n${sections.join('\n')}`, ...a });
}

export function siteJsConfig(s: Site) {
  const st = s.project.settings;
  const home = s.pages.find((p) => p.page.isHome) ?? s.pages[0];
  const landing = s.overviewFile && st.output.coverAsLanding ? OVERVIEW : home?.page.slug;
  return {
    spa: s.mode === 'spa',
    home: landing ?? '',
    ov: overviewHref(s),
    ot: s.project.name,
    pw: s.pwHash ?? null,
    ah: st.menu.autoHide,
    keys: st.menu.keyboard,
    hints: st.output.hotspotHints,
    tr: st.output.transition,
    pages: s.pages.map((po) => ({ s: po.page.slug, h: hrefOf(s, po), t: titleOf(s, po), m: !po.page.hidden })),
  };
}

export function siteJs(cfg: ReturnType<typeof siteJsConfig>) {
  return `(()=>{const C=${JSON.stringify(cfg).replace(/</g, '\\u003c')};
const d=document,R=d.documentElement,nav=d.getElementById('dtc-nav'),reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
const seq=C.pages.filter(p=>p.m);let cur=C.spa?null:d.body.dataset.page;
const gate=d.getElementById('dtc-gate');
if(gate){const f=gate.querySelector('form');f.onsubmit=async e=>{e.preventDefault();const v=f.querySelector('input').value;const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v));const h=[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');if(h===C.pw){try{sessionStorage.setItem('dtc-ok',h)}catch(_){}R.classList.remove('locked')}else{f.querySelector('p').hidden=false}}}
function idx(){return seq.findIndex(p=>p.s===cur)}
function pager(){if(!nav)return;const i=idx();const set=(sel,p)=>{const a=nav.querySelector(sel);if(!a)return;if(p){a.href=p.h;a.title=p.t;a.removeAttribute('aria-disabled')}else{a.removeAttribute('href');a.setAttribute('aria-disabled','true')}};set('[data-prev]',i>0?seq[i-1]:null);set('[data-next]',i<0?seq[0]:seq[i+1]);const c=nav.querySelector('[data-count]');if(c)c.textContent=i<0?'':(i+1)+' / '+seq.length}
function show(slug,animate,notify){if(notify===undefined)notify=animate;const pg=d.querySelector('.pg[data-page="'+CSS.escape(slug||'')+'"]')||d.querySelector('.pg[data-page="'+CSS.escape(C.home)+'"]')||d.querySelector('.pg');if(!pg)return;
const run=()=>{d.querySelectorAll('.pg').forEach(s=>s.hidden=s!==pg);cur=pg.dataset.page;const p=C.pages.find(p=>p.s===cur);d.title=p?p.t:C.ot;
if(nav)nav.querySelectorAll('.menu a,[data-ov]').forEach(a=>a.getAttribute('href')==='#/'+cur?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
scrollTo(0,0);pager();if(notify)try{if(parent!==window)parent.postMessage({dtcPage:cur},'*')}catch(_){}};
if(animate&&d.startViewTransition&&C.tr!=='none'&&!reduce)d.startViewTransition(run);else run()}
function go(p){if(!p)return;if(C.spa){try{history.pushState(null,'',p.h)}catch(_){}show(p.s,true)}else location.href=p.h}
if(C.spa){d.addEventListener('click',e=>{const a=e.target.closest('a[href^="#/"]');if(!a)return;e.preventDefault();const s=a.getAttribute('href').slice(2);try{history.pushState(null,'','#/'+s)}catch(_){}show(s,true)});
addEventListener('popstate',()=>show(location.hash.slice(2),false,true));addEventListener('message',e=>{if(e.data&&e.data.dtcGo)show(e.data.dtcGo)});show(location.hash.slice(2)||C.home)}else pager();
if(nav){const b=nav.querySelector('.burger');b.onclick=()=>{const o=nav.classList.toggle('open');b.setAttribute('aria-expanded',o)};nav.addEventListener('click',e=>{if(e.target.closest('.menu a')){nav.classList.remove('open');b.setAttribute('aria-expanded','false')}})}
const tt=d.querySelector('.totop');if(tt)tt.onclick=e=>{e.preventDefault();scrollTo({top:0,behavior:reduce?'auto':'smooth'})};
let ly=scrollY;addEventListener('scroll',()=>{const y=scrollY;if(nav&&C.ah)nav.classList.toggle('hide',y>ly&&y>120&&!nav.matches(':hover,:focus-within')&&!nav.classList.contains('open'));if(tt)tt.classList.toggle('show',y>600);ly=y},{passive:true});
if(C.keys)addEventListener('keydown',e=>{if(e.metaKey||e.ctrlKey||e.altKey||e.target.closest('input,textarea,select'))return;const i=idx();
if(e.key==='ArrowRight')go(i<0?seq[0]:seq[i+1]);else if(e.key==='ArrowLeft')go(seq[i-1]);
else if(e.key==='g'&&C.ov){if(C.spa){try{history.pushState(null,'',C.ov)}catch(_){}show('overview',true)}else location.href=C.ov}
else if(e.key==='h')R.classList.toggle('nochrome');else if(e.key==='Escape'&&nav)nav.classList.remove('open')});
if(C.hints){let ft;d.addEventListener('click',e=>{if(e.target.closest('.rg')&&!e.target.closest('.hs')){R.classList.add('flash');clearTimeout(ft);ft=setTimeout(()=>R.classList.remove('flash'),700)}})}
})();
`;
}

export function siteCss(st: Settings) {
  const c = st.colors;
  const m = st.menu;
  const tr = st.output.transition;
  return `:root{--p:${c.primary};--s:${c.secondary};--bg:${c.bg};--mt:${c.menuText};--fs:${m.fontSize}px;--font:'${st.font.replace(/'/g, '')}'}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:#1d1d1f;font-family:var(--font),system-ui,sans-serif}
[hidden]{display:none!important}
:focus-visible{outline:2px solid var(--p);outline-offset:2px}
.vr{display:none}
@media (min-width:1200px){.r-d{display:block}}
@media (min-width:768px) and (max-width:1199.98px){.r-t{display:block}}
@media (max-width:767.98px){.r-m{display:block}}
.frame{margin:0 auto;width:100%}
.rg{position:relative;overflow:hidden;width:100%}
.rg>img{position:absolute;left:0;width:100%;max-width:none;display:block}
.pin-t{position:sticky;top:0;z-index:5}
.pin-b{position:sticky;bottom:0;z-index:5}
.hs{position:absolute;z-index:2;border-radius:4px;transition:background-color .2s,box-shadow .2s}
.flash .hs{background:color-mix(in srgb,var(--p) 22%,transparent);box-shadow:0 0 0 2px var(--p)}
.empty{padding:160px 24px;text-align:center;color:#888}
.nav{position:fixed;z-index:50;display:flex;align-items:center;gap:4px;font-size:var(--fs);line-height:1.2;font-weight:500;color:var(--mt);background:#fff;box-shadow:0 8px 30px rgba(0,0,0,.12),0 0 0 1px rgba(0,0,0,.06);transition:transform .3s ease,opacity .3s ease;view-transition-name:dtc-nav}
.nav a,.nav button{display:inline-flex;align-items:center;gap:6px;color:inherit;text-decoration:none;font:inherit;background:none;border:0;cursor:pointer;padding:.6em .95em;border-radius:999px;white-space:nowrap}
.nav a:hover,.nav button:hover{background:rgba(0,0,0,.06)}
.glass{background:color-mix(in srgb,#fff 74%,transparent);-webkit-backdrop-filter:blur(14px) saturate(1.6);backdrop-filter:blur(14px) saturate(1.6)}
.nav-floating{top:14px;left:50%;transform:translateX(-50%);border-radius:999px;padding:5px;max-width:calc(100vw - 24px)}
.nav-floating.hide{transform:translate(-50%,-140%)}
.nav-top{top:0;left:0;right:0;padding:6px 16px;justify-content:center;box-shadow:0 1px 0 rgba(0,0,0,.08)}
.nav-top.hide{transform:translateY(-110%)}
.nav-bottom{bottom:0;left:0;right:0;padding:6px 16px;justify-content:center;box-shadow:0 -1px 0 rgba(0,0,0,.08)}
.nav-bottom.hide{transform:translateY(110%)}
.nav-side{top:50%;left:14px;transform:translateY(-50%);flex-direction:column;align-items:stretch;border-radius:18px;padding:6px}
.nav-side .menu{flex-direction:column;align-items:stretch}
.nav-side .tools{border:0;border-top:1px solid rgba(0,0,0,.1);padding:4px 0 0;justify-content:center}
.menu{display:flex;align-items:center;gap:2px;list-style:none;margin:0;padding:0}
.menu li{position:relative}
.st-pills .menu a[aria-current]{background:var(--p);color:#fff}
.st-underline .menu a{border-radius:0;box-shadow:inset 0 -2px 0 transparent}
.st-underline .menu a[aria-current]{box-shadow:inset 0 -2px 0 var(--p);color:var(--p);background:none}
.st-buttons .menu a{border-radius:8px;box-shadow:inset 0 0 0 1px rgba(0,0,0,.12)}
.st-buttons .menu a[aria-current]{background:var(--p);color:#fff;box-shadow:none}
.grp>ul{display:none;position:absolute;top:100%;left:0;list-style:none;margin:0;padding:6px;min-width:190px;background:#fff;border-radius:14px;box-shadow:0 12px 32px rgba(0,0,0,.16),0 0 0 1px rgba(0,0,0,.06)}
.grp>ul a{display:flex;border-radius:8px}
.grp:hover>ul,.grp:focus-within>ul{display:block}
.nav-bottom .grp>ul{top:auto;bottom:100%}
.nav-side .grp>ul{left:100%;top:0}
.tools{display:flex;align-items:center;gap:2px;padding-left:4px;margin-left:2px;border-left:1px solid rgba(0,0,0,.1)}
.tools a{padding:.6em}
.tools a[aria-current]{color:var(--p)}
.tools [aria-disabled=true]{opacity:.28;pointer-events:none}
.cnt{white-space:nowrap;font-variant-numeric:tabular-nums;opacity:.65;padding:0 2px;font-size:.92em}
.burger{display:none!important}
@media (max-width:767.98px){
.burger{display:inline-flex!important}
.nav .menu{display:none;position:absolute;top:calc(100% + 8px);left:0;flex-direction:column;align-items:stretch;min-width:230px;max-height:70vh;overflow:auto;padding:6px;background:#fff;border-radius:14px;box-shadow:0 12px 32px rgba(0,0,0,.16),0 0 0 1px rgba(0,0,0,.06)}
.nav.open .menu{display:flex}
.grp>ul{position:static;display:block;box-shadow:none;padding:0 0 0 12px;min-width:0}
.nav-side{top:auto;bottom:12px;left:12px;transform:none;flex-direction:row}
.nav-side.hide{transform:translateY(140%)}
.nav-side .tools{border-top:0;border-left:1px solid rgba(0,0,0,.1);padding:0 0 0 4px}
.nav-bottom .menu,.nav-side .menu{top:auto;bottom:calc(100% + 8px)}
.nav-top,.nav-bottom{justify-content:space-between}
}
.nochrome .nav,.nochrome .totop,.nochrome .badge{opacity:0;pointer-events:none}
.totop{position:fixed;right:16px;bottom:16px;z-index:40;display:grid;place-items:center;width:44px;height:44px;border-radius:50%;background:var(--p);color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.2);opacity:0;pointer-events:none;transition:opacity .25s}
.totop.show{opacity:1;pointer-events:auto}
.badge{position:fixed;left:12px;bottom:12px;z-index:40;padding:6px 10px;border-radius:999px;background:rgba(20,20,22,.74);color:#fff;font:500 11px/1 system-ui,sans-serif;pointer-events:none}
.nav-bottom~main .badge,.nav-bottom~.totop,.nav-bottom~.pg .badge{bottom:68px}
.cover{max-width:1180px;margin:0 auto;padding:120px 24px 96px}
.cv-logo{display:block;max-height:56px;width:auto;margin:0 0 36px}
.cv-client{margin:0 0 8px;color:var(--s);font-weight:700}
.cover h1{margin:0 0 14px;font-size:clamp(34px,5vw,58px);line-height:1.04;letter-spacing:-.02em}
.cv-meta{margin:0 0 44px;color:#6b6b70}
.cv-new{margin:0 0 48px;padding:18px 22px;border-radius:14px;background:color-mix(in srgb,var(--s) 9%,#fff)}
.cv-new h2{margin:0 0 8px;font-size:15px}
.cv-new ul{margin:0;padding-left:18px;line-height:1.7}
.cv-new a{color:inherit;font-weight:700}
.cv-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:30px 22px;margin:0;padding:0;list-style:none}
.cv-grid a{display:block;color:inherit;text-decoration:none}
.cv-grid img,.cv-ph{display:block;width:100%;aspect-ratio:16/10;object-fit:cover;object-position:top;border-radius:10px;background:#eee;box-shadow:0 0 0 1px rgba(0,0,0,.08),0 10px 26px rgba(0,0,0,.08);transition:transform .2s ease}
.cv-grid a:hover img{transform:translateY(-3px)}
.cv-grid span{display:flex;justify-content:space-between;gap:8px;margin-top:11px;font-weight:700;font-size:14px}
.cv-grid small{color:#8a8a90;font-weight:400}
#dtc-gate{display:none;position:fixed;inset:0;z-index:100;place-items:center;background:var(--bg)}
html.locked #dtc-gate{display:grid}
html.locked body>:not(#dtc-gate){display:none!important}
#dtc-gate form{display:grid;gap:10px;width:min(340px,90vw)}
#dtc-gate input{font:inherit;padding:12px 14px;border:1px solid #ccc;border-radius:10px}
#dtc-gate button{font:inherit;font-weight:700;padding:12px;border:0;border-radius:10px;background:var(--p);color:#fff;cursor:pointer}
#dtc-gate p{margin:0;color:#b42318;font-size:14px}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
${
  tr === 'none'
    ? ''
    : `@media (prefers-reduced-motion:no-preference){@view-transition{navigation:auto}${
        tr === 'slide'
          ? `::view-transition-old(root){animation:.32s ease both dtc-out}::view-transition-new(root){animation:.32s ease both dtc-in}@keyframes dtc-out{to{opacity:0;transform:translateX(-40px)}}@keyframes dtc-in{from{opacity:0;transform:translateX(40px)}}`
          : ''
      }}`
}
`;
}

export function hostFiles(host: Settings['output']['host'], noindex: boolean, php: boolean): Record<string, string> {
  const robots = noindex ? 'X-Robots-Tag: noindex, nofollow' : '';
  const headers = `/images/*\n  Cache-Control: public, max-age=31536000, immutable\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n/*\n  X-Content-Type-Options: nosniff\n${robots ? `  ${robots}\n` : ''}`;
  const htaccess = `# Hashed file names change with every revision, so they can be cached forever.
Options -Indexes
<IfModule mod_headers.c>
  <FilesMatch "\\.(webp|jpe?g|png|gif|css|js)$">
    Header set Cache-Control "public, max-age=31536000, immutable"
  </FilesMatch>
  <FilesMatch "\\.(html|php)$">
    Header set Cache-Control "no-cache"
  </FilesMatch>
${noindex ? '  Header set X-Robots-Tag "noindex, nofollow"\n' : ''}</IfModule>
<IfModule mod_deflate.c>
  AddOutputFilterByType DEFLATE text/html text/css application/javascript
</IfModule>
`;
  const vercel = JSON.stringify(
    {
      headers: [
        { source: '/(images|assets)/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
        ...(noindex ? [{ source: '/(.*)', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] }] : []),
      ],
    },
    null,
    2,
  );
  const nginx = `# Paste inside your server { } block.
location ~* ^/(images|assets)/ {
  add_header Cache-Control "public, max-age=31536000, immutable";
}
location ~* \\.(html|php)$ {
  add_header Cache-Control "no-cache";
${noindex ? '  add_header X-Robots-Tag "noindex, nofollow";\n' : ''}}
`;
  if (php) return { '.htaccess': htaccess };
  const all: Record<string, Record<string, string>> = {
    cloudflare: { _headers: headers },
    netlify: { _headers: headers },
    vercel: { 'vercel.json': vercel },
    apache: { '.htaccess': htaccess },
    nginx: { 'nginx.conf.txt': nginx },
  };
  return host === 'all' ? Object.assign({}, ...Object.values(all)) : all[host];
}
