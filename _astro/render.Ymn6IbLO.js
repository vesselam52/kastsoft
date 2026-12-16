import{t as e}from"./rolldown-runtime.P3Pd_6ND.js";import{t}from"./types.D8Lrx1lm.js";import{n,o as r,r as i,s as a}from"./lang.CPdG4mnu.js";import{r as o}from"./products.CWzbuiu-.js";import{n as s,r as c}from"./site.DaIX0fyP.js";import{i as l}from"./store.CMyZnnyp.js";var u=e({repCard:()=>_}),d=[[`#ff5b45`,`#7b2ff7`],[`#3a7bd5`,`#00d2ff`],[`#f7971e`,`#ffd200`],[`#11998e`,`#38ef7d`],[`#c33764`,`#1d2671`]];function f(e,i,a=`cover`){let o=r(e.cover_url),s=t(e.title,i);if(o)return`<img class="${a}" src="${n(o)}" alt="${n(s)}" loading="lazy">`;let[c,l]=d[(e.slug.length+e.slug.charCodeAt(0))%d.length];return`<div class="cover-fallback" style="background:linear-gradient(135deg,${c},${l})" aria-hidden="true">${n(s.charAt(0))}</div>`}function p(e){let t=document.documentElement.lang,r=[`<span class="badge">${n(c(s(),e.category,t,a(`cat.`+e.category)))}</span>`];return(e.play_url||e.demo_url)&&r.push(`<span class="badge badge-accent">${n(a(`product.demo`))}</span>`),`<div class="badges">${r.join(``)}</div>`}function m(e,r,s){return`<a class="product-card" href="${i(`${r}/product/${encodeURIComponent(e.slug)}/`)}">
    ${f(e,r)}
    <div class="body">
      ${p(e)}${s?.best?`<span class="badge badge-accent best">🔥 ${n(a(`store.best`))}</span>`:``}
      <h3>${n(t(e.title,r))}</h3>
      ${l(s)}
      <p class="desc">${n(t(e.short,r))}</p>
      <div class="meta"><span class="price">${n(o(e,r,a(`product.free`)))}</span><span class="link">→</span></div>
    </div>
  </a>`}var h=[`🥇`,`🥈`,`🥉`],g={bronze:`🥉`,silver:`🥈`,gold:`🥇`};function _(e,t,o){let s=e.display_name||e.username,c=r(e.avatar_url)?`<img class="rc-av" src="${n(e.avatar_url)}" alt="" loading="lazy">`:`<span class="rc-av">${n(s.charAt(0).toUpperCase())}</span>`,l=``;if(e.commission!=null)try{l=new Intl.NumberFormat(o===`tr`?`tr-TR`:o,{style:`currency`,currency:e.currency||`USD`,maximumFractionDigits:0}).format(e.commission)}catch{l=String(e.commission)}return`<a class="rep-card card" href="${i(`${o}/t/?u=${encodeURIComponent(e.username)}`)}">
    <span class="rc-rank">${t<=3?h[t-1]:`#`+t}</span>${c}
    <b>${n(s)}${e.verified?` <span class="tick" title="✔">✔</span>`:``}</b>
    <span class="muted small">${g[e.level]??``} ${n(a(`rep.lvl.`+e.level))} · ${e.sales} ${n(a(`rep.board.sales`))}</span>
    ${l?`<span class="rc-earn">${n(l)}</span>`:``}
  </a>`}export{_ as a,u as i,f as n,m as r,p as t};