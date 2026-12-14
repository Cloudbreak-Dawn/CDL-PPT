/**
 * measure_page.js — 在浏览器里跑的那一半（唯一源）
 *
 * 用法（playwright MCP browser_evaluate 的 function 参数）：
 *   async () => (await import('/路径/measure_page.js')).default()
 *
 * 返回：每页一个对象（结构见 measure_deck.mjs 头部注释）。
 * 注意：slidehtml 一次只显示一页，非当前页 display:none → 必须逐页驱动翻页再量。
 */
export default async function measureDeck() {
  const TRANSPARENT = /rgba?\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0?\s*\)|transparent/;
  const TITLE = '.slide-title, .page-title, .quote-big, .display, .h1, .h2, h1, h2';
  const slides = Array.from(document.querySelectorAll('.slide'));
  const hasGo = typeof window.go === 'function';

  const directText = (n) => Array.from(n.childNodes).some((c) => c.nodeType === 3 && c.textContent.trim());
  const label = (n) => {
    const cls = n.className && typeof n.className === 'string'
      ? '.' + n.className.split(/\s+/).filter(Boolean).join('.')
      : n.tagName.toLowerCase();
    const t = (n.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 36);
    return t ? cls + ' "' + t + '"' : cls;
  };

  const meaningful = (slide, n) => {
    const sr = slide.getBoundingClientRect();
    const area = sr.width * sr.height;
    const r = n.getBoundingClientRect();
    const cs = getComputedStyle(n);
    if (r.width < 6 || r.height < 6) return false;
    if (n === slide) return false;
    if (n.classList.contains('nav-arrows') || n.id === 'navDots' || n.classList.contains('slide-counter')) return false;
    if (cs.position === 'fixed' && !slide.contains(n)) return false;
    if (cs.position === 'absolute' && r.width * r.height >= area * 0.82) return false;
    const isText = directText(n);
    const isMedia = ['IMG', 'CANVAS', 'SVG'].includes(n.tagName);
    const isRule = n.tagName === 'HR' || (r.height <= 4 && (
      parseFloat(cs.borderTopWidth) >= 1 ||
      parseFloat(cs.borderBottomWidth) >= 1 ||
      !TRANSPARENT.test(cs.backgroundColor)));
    const hasFill = !TRANSPARENT.test(cs.backgroundColor) && r.width * r.height >= 1600 &&
      !['MAIN', 'SECTION', 'BODY'].includes(n.tagName);
    return isText || isMedia || isRule || hasFill;
  };

  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  // 页脚/页码是刻意贴底的，不能拿它判「压到导航区」，否则每页都误报
  const FOOTER = '.foot, .footer, footer, .page-foot, .page-footer, .page-num, .slide-footer, .slide-counter';

  const measureOne = (el, i) => {
    const sr = el.getBoundingClientRect();
    const H = el.clientHeight || sr.height;
    const W = el.clientWidth || sr.width;
    const nodes = Array.from(el.querySelectorAll('*')).filter((n) => meaningful(el, n));

    let top = Infinity, bottom = -Infinity, topNode = null, bottomNode = null;
    let bottomNoFooter = -Infinity;
    for (const n of nodes) {
      const r = n.getBoundingClientRect();
      const t = r.top - sr.top, b = r.bottom - sr.top;
      if (t < top) { top = t; topNode = n; }
      if (b > bottom) { bottom = b; bottomNode = n; }
      if (!n.matches(FOOTER) && !n.closest(FOOTER) && b > bottomNoFooter) bottomNoFooter = b;
    }
    if (!nodes.length) { top = 0; bottom = 0; bottomNoFooter = 0; }
    if (bottomNoFooter === -Infinity) bottomNoFooter = bottom;

    const gaps = [];
    for (const t of Array.from(el.querySelectorAll(TITLE)).filter((n) => (n.textContent || '').trim())) {
      const tr = t.getBoundingClientRect();
      const minGap = t.matches('h3, .h3, .step-title, .card-title') ? 14 : 32;
      let best = null, bestGap = Infinity;
      for (const n of nodes) {
        if (n === t || t.contains(n) || n.contains(t)) continue;
        const nr = n.getBoundingClientRect();
        // 装饰线不算「下一块内容」：标题下面的细分割线是设计的一部分，
        // 拿它量间距会每页都误报（踩过：11 页全报 8px）。
        if (nr.height <= 6 || n.tagName === 'HR' || /(^|[-_])(rule|line|divider|bar)([-_]|$)/.test(n.className || '')) continue;
        const gap = nr.top - tr.bottom;
        if (gap < -2) continue;
        const overlap = Math.max(0, Math.min(tr.right, nr.right) - Math.max(tr.left, nr.left));
        if (overlap / Math.min(tr.width, nr.width) < 0.12 && gap < 96) continue;
        if (gap < bestGap) { bestGap = gap; best = n; }
      }
      if (best && bestGap < minGap) {
        gaps.push({ title: label(t), next: label(best), gap: Math.round(bestGap), minGap });
      }
    }

    return {
      page: i + 1,
      layout: el.dataset.layout || '',
      theme: el.dataset.theme || '',
      visible: el.offsetWidth > 0,
      width: W,
      height: H,
      scrollOverflow: Math.max(0, Math.round(el.scrollHeight - H)),
      top: Math.round(top),
      bottom: Math.round(bottom),
      bottomNoFooter: Math.round(bottomNoFooter),
      bottomGap: Math.max(0, Math.round(H - bottom)),
      activeRatio: Number((H ? (bottom - top) / H : 0).toFixed(2)),
      topOverflow: Math.max(0, Math.round(-top)),
      bottomOverflow: Math.max(0, Math.round(bottom - H)),
      navSafe: Math.round(H * 0.93),
      topNode: topNode ? label(topNode) : '',
      bottomNode: bottomNode ? label(bottomNode) : '',
      titleGaps: gaps,
    };
  };

  const orig = slides.findIndex((s) => s.classList.contains('active'));
  const rows = [];
  for (let i = 0; i < slides.length; i++) {
    if (hasGo) {
      try { window.go(i); } catch (e) { /* 页面自己的 go 有副作用不影响测量 */ }
    } else {
      slides.forEach((s) => s.classList.remove('active'));
      slides[i].classList.add('active');
    }
    await frame();
    rows.push(measureOne(slides[i], i));
  }
  if (orig >= 0 && hasGo) { try { window.go(orig); } catch (e) {} }
  return rows;
}
