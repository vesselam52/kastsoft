import{n as e}from"./lang.CPdG4mnu.js";import{t}from"./md.aDBogjIr.js";import{t as n}from"./types.D8Lrx1lm.js";var r=`slug,title,summary,body,cover_url,tags,product_slugs,published_at,views`;function i(e){return Math.max(1,Math.round((e||``).split(/\s+/).length/200))}function a(r,a,o){let s=n(r.body,a);return`<p><a class="link" href="${e(o.backUrl)}">← ${e(o.back)}</a></p>
    <h1>${e(n(r.title,a))}</h1>
    <p class="muted small">${e(new Date(r.published_at).toLocaleDateString(a,{dateStyle:`long`}))} · ${i(s)} ${e(o.min)}${(r.tags??[]).map(t=>` · <a class="link" href="${e(o.backUrl)}?tag=${encodeURIComponent(t)}">#${e(t)}</a>`).join(``)}</p>
    ${r.cover_url?`<img class="blog-cover" src="${e(r.cover_url)}" alt="">`:``}
    <div class="blog-body">${t(s)}</div>`}function o(t,r,a,o){return`<a class="card blog-card" href="${e(a)}">
    ${t.cover_url?`<img src="${e(t.cover_url)}" alt="" loading="lazy">`:`<div class="blog-ph">📰</div>`}
    <div><h3>${e(n(t.title,r))}</h3><p class="muted">${e(n(t.summary,r))}</p>
    <span class="muted small">${e(new Date(t.published_at).toLocaleDateString(r,{dateStyle:`medium`}))} · ${i(n(t.body,r))} ${e(o)}</span></div></a>`}export{a as n,o as r,r as t};