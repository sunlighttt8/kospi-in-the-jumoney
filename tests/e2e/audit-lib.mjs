// 화면 점검(접근성 · 배치): visual.mjs가 스크린샷을 찍을 때마다 같은 상태에서
// axe-core(WCAG 2.2 AA + 모범 사례) · 가로 넘침 · 잘린 글자 · 40px보다 작은 누르는 곳 · 12px보다 작은 글자를 모읍니다.
// 사용: KITC_AUDIT=1 node e2e/visual.mjs M /tmp/shots light  →  /tmp/shots/audit.json + 요약 출력
import fs from 'node:fs';
import { createRequire } from 'node:module';
const AXE = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const results = [];
const seen = new Set();

export function wrapAudit(p, who) {
  const orig = p.screenshot.bind(p);
  p.screenshot = async (o = {}) => {
    const name = (o.path || '').split('/').pop().replace(/\.png$/, '');
    const key = who + ':' + name.replace(/-full$/, '');
    if (!seen.has(key) && !o.fullPage) {
      seen.add(key);
      try { results.push({ who, name, ...(await audit(p)) }); } catch (e) { results.push({ who, name, error: String(e).slice(0, 300) }); }
    }
    return orig(o);
  };
}

async function audit(p) {
  const has = await p.evaluate(() => typeof window.axe !== 'undefined');
  if (!has) await p.evaluate(AXE);
  const axe = await p.evaluate(async () => {
    const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] }, resultTypes: ['violations', 'incomplete'] });
    const pick = v => ({ id: v.id, impact: v.impact, help: v.help, n: v.nodes.length, nodes: v.nodes.slice(0, 6).map(n => ({ t: n.target.join(' '), s: (n.failureSummary || '').split('\n').slice(1, 3).join(' | ').slice(0, 220), h: n.html.slice(0, 140) })) });
    return { v: r.violations.map(pick), inc: r.incomplete.filter(x => x.id === 'color-contrast').map(pick) };
  });
  const custom = await p.evaluate(() => {
    const vw = document.documentElement.clientWidth, out = { overflowX: document.documentElement.scrollWidth - vw, wide: [], clipped: [], small: [], tiny: [] };
    const vis = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity !== 0; };
    const desc = el => (el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : '') + (el.dataset && el.dataset.act ? `[${el.dataset.act}${el.dataset.arg ? '=' + el.dataset.arg : ''}]` : ''));
    const txt = el => (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    const scrollParent = el => { for (let a = el.parentElement; a; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return a; } return null; };
    const all = [...document.querySelectorAll('body *')];
    for (const el of all) {
      if (!vis(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.right > vw + 1 && !scrollParent(el) && getComputedStyle(el).position !== 'fixed') out.wide.push(desc(el) + ` right=${Math.round(r.right)}`);
      const cs = getComputedStyle(el);
      const hasText = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
      if (hasText) {
        if (!el.classList.contains('sr-only') && (cs.overflow === 'hidden' || cs.overflowX === 'hidden' || cs.textOverflow === 'ellipsis') && el.scrollWidth > el.clientWidth + 1) out.clipped.push(desc(el) + ` "${txt(el)}" ${el.scrollWidth}>${el.clientWidth}`);
        const fs = parseFloat(cs.fontSize);
        if (fs < 12) out.tiny.push(desc(el) + ` ${fs}px "${txt(el)}"`);
      }
      const interactive = el.matches('button, a[href], input, select, textarea, [role="button"], [role="switch"], [role="tab"], [data-act]');
      if (interactive && !el.closest('[aria-hidden="true"]') && !el.disabled && !el.classList.contains('co-link')) {
        if (r.width < 40 || r.height < 40) out.small.push(desc(el) + ` ${Math.round(r.width)}×${Math.round(r.height)} "${txt(el)}"`);
      }
    }
    for (const k of ['wide', 'clipped', 'small', 'tiny']) out[k] = [...new Set(out[k])].slice(0, 40);
    return out;
  });
  return { axe, custom };
}

export async function auditDone(OUT) {
  fs.writeFileSync(OUT + 'audit.json', JSON.stringify(results, null, 1));
  // 한 줄 요약
  const by = {};
  for (const r of results) for (const v of (r.axe ? r.axe.v : [])) { (by[v.id] = by[v.id] || { impact: v.impact, help: v.help, states: [], ex: v.nodes[0] }).states.push(r.name + '×' + v.n); }
  console.log('AXE violations:'); for (const [id, x] of Object.entries(by)) console.log(` - ${id} [${x.impact}] ${x.help} :: ${x.states.slice(0, 8).join(', ')}${x.states.length > 8 ? ' …' : ''}\n     e.g. ${x.ex.t} :: ${x.ex.s}`);
  const agg = k => { const m = {}; for (const r of results) for (const s of (r.custom ? r.custom[k] : [])) { const key = s.replace(/ right=\d+| \d+>\d+| \d+×\d+/, ''); (m[key] = m[key] || []).push(r.name); } return m; };
  for (const k of ['wide', 'clipped', 'small', 'tiny']) {
    const m = agg(k); const keys = Object.keys(m);
    console.log(`${k.toUpperCase()} (${keys.length}):`); keys.slice(0, 40).forEach(x => console.log('  ' + x + '  @' + m[x].slice(0, 3).join(',') + (m[x].length > 3 ? '…' : '')));
  }
  console.log('overflowX>0 states:', results.filter(r => r.custom && r.custom.overflowX > 0).map(r => r.name + ':' + r.custom.overflowX).join(', ') || 'none');
}
