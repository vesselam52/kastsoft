import{t as e}from"./share.Dra0pMHb.js";import{r as t,t as n}from"./products.CWzbuiu-.js";import{n as r,t as i}from"./render.Ymn6IbLO.js";import{a,n as o,o as s,r as c,s as l}from"./lang.CPdG4mnu.js";import{t as u}from"./types.D8Lrx1lm.js";import{n as d,r as f}from"./ref.D4R1S9Zw.js";import{a as p}from"./supabase.D2HrAXtq.js";import{i as m}from"./site.DaIX0fyP.js";import{a as h,c as g,i as _,o as v,r as y,s as b,t as x}from"./store.CMyZnnyp.js";var S=a(),C=document.getElementById(`detail`).dataset.slug||new URLSearchParams(location.search).get(`u`)||``,w=document.getElementById(`detail`),T=p();function E(e){if(!e)return``;let t=e.match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/);return t?`https://www.youtube-nocookie.com/embed/${t[1]}`:``}n(C).then(async({product:n})=>{if(!n){w.innerHTML=`<p class="muted">${o(l(`product.notFound`))}</p>`;return}let a=u(n.title,S);document.title=`${a} · KastSoft`;let[p,h,C,O,k]=await Promise.all([f(n.gumroad_url),y(),x(),Promise.resolve(null),m()]),A=s(p),j=h[n.slug],M=E(n.video_url),N=e=>/^https?:/.test(e)?e:`/kastsoft/`.replace(/\/$/,``)+`/`+e.replace(/^\//,``),P=(n.screenshots||[]).map(e=>s(N(e))).filter(Boolean),F=n.video_url&&/\.mp4$/i.test(n.video_url)?s(N(n.video_url.replace(`{lang}`,S))):``,I=s(n.play_url),L=s(n.demo_url),R=k.campaigns.find(e=>(e.product_slugs??[]).includes(n.slug)),z=e=>e&&(e[S]||e.tr||e.en)||``,B=[];if(T){let{data:e}=await T.from(`coupons`).select(`code,percent,product_slugs,ends_at`).eq(`active`,!0).eq(`show_on_site`,!0);B=(e??[]).filter(e=>(!e.product_slugs?.length||e.product_slugs.includes(n.slug))&&(!e.ends_at||new Date(e.ends_at)>new Date))}w.innerHTML=`
      ${R?`<div class="campaign" style="margin:0 0 1.5rem">${R.badge?`<span class="c-badge">${o(R.badge)}</span>`:``}
        <div class="c-text"><b>${o(z(R.title))}</b><span>${o(z(R.text))}</span></div>
        ${R.ends_at?`<div class="countdown" data-end="${o(R.ends_at)}"></div>`:``}</div>`:``}
      <div class="pd">
        <div class="pd-media">${r(n,S,`cover pd-cover`)}</div>
        <aside class="card pd-buy">
          ${i(n)}${j?.best?`<span class="badge badge-accent best">🔥 ${o(l(`store.best`))}</span>`:``}
          <h1>${o(a)}</h1>
          ${j?.reviews?`<a href="#reviews" class="link-plain">${_(j)}</a>`:``}
          <p class="muted">${o(u(n.short,S))}</p>
          <div class="pd-price">${o(t(n,S,l(`product.free`)))}</div>
          ${A?`<a class="btn btn-primary btn-block" href="${o(A)}" target="_blank" rel="noopener" data-buy>${o(l(`product.buy`))}</a>`:``}
          
          ${B.map(e=>`<div class="coupon">🏷️ ${o(l(`store.coupon`).replace(`{p}`,String(e.percent??``)))} <code>${o(e.code)}</code>
            ${A?`<a class="link" href="${o(g(A,e.code))}" target="_blank" rel="noopener">${o(l(`store.useCode`))} →</a>`:``}</div>`).join(``)}
          ${I?`<a class="btn btn-block" href="${o(c(`${S}/play/?p=${encodeURIComponent(n.slug)}`))}" style="margin-top:.6rem">▶ ${o(l(`product.playNow`))}</a>`:``}
          ${L?`<a class="btn btn-ghost btn-block" href="${o(L)}" target="_blank" rel="noopener" style="margin-top:.6rem">${o(l(`product.demo`))}</a>`:``}
          <div style="margin-top:.6rem">${e(location.href,a+` · KastSoft`,`btn btn-ghost btn-block`)}</div>
          <button class="fav-btn" id="fav" aria-pressed="${C.has(n.slug)}" style="margin-top:.8rem">${C.has(n.slug)?`♥`:`♡`} ${o(l(`store.fav`))}</button>
          <p class="muted small" style="margin-top:1rem">🔒 ${o(l(`product.secure`))}</p>
          ${d()?`<p class="small" style="color:var(--ok)">${o(l(`product.refNote`))}</p>`:``}
          ${n.platforms?.length?`<p class="small"><span class="muted">${o(l(`product.platforms`))}:</span> ${n.platforms.map(o).join(`, `)}</p>`:``}
          ${j?.sold?`<p class="small muted">🛒 ${o(l(`store.sold`).replace(`{n}`,String(j.sold)))}</p>`:``}
        </aside>
      </div>
      <div class="pd-body">
        <h2>${o(l(`product.about`))}</h2>
        <div class="pd-desc">${o(u(n.description,S)).replace(/\n/g,`<br>`)}</div>
        ${F?`<h2>${o(l(`product.video`))}</h2><div class="pd-video"><video src="${o(F)}" controls playsinline preload="metadata"${P[0]?` poster="${o(P[0])}"`:``}></video></div>`:``}
        ${M?`<h2>${o(l(`product.video`))}</h2><div class="pd-video"><iframe src="${M}" title="${o(a)}" allow="accelerometer; encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe></div>`:``}
        ${P.length?`<h2>${o(l(`product.screenshots`))}</h2><div class="pd-shots">${P.map(e=>`<a href="${o(e)}" target="_blank" rel="noopener"><img src="${o(e)}" alt="" loading="lazy"></a>`).join(``)}</div>`:``}
        <h2 id="reviews">${o(l(`store.reviews`))}</h2>
        <div id="rv"><p class="muted">${o(l(`common.loading`))}</p></div>
      </div>`,v(w),document.getElementById(`fav`).addEventListener(`click`,async e=>{let t=e.currentTarget,r=await b(n.slug);r===null?location.href=c(`${S}/login/`):(t.setAttribute(`aria-pressed`,String(r)),t.innerHTML=`${r?`♥`:`♡`} ${o(l(`store.fav`))}`)}),D(n.slug)});async function D(e){let t=document.getElementById(`rv`);if(!T){t.innerHTML=``;return}let[{data:n},{data:{session:r}}]=await Promise.all([T.rpc(`product_reviews`,{slug:e}),T.auth.getSession()]),i=n??[],a=i.find(e=>e.mine),s=``;if(!r)s=`<p class="muted"><a class="link" href="${c(`${S}/login/`)}">${o(l(`nav.login`))}</a> · ${o(l(`store.reviewLogin`))}</p>`;else{let{data:t}=await T.rpc(`has_purchased`,{slug:e});s=t?`
        <form id="rv-form" class="card" style="margin-bottom:1rem">
          <label class="muted small">${o(l(a?`store.editReview`:`store.writeReview`))}</label>
          <div class="star-pick" role="radiogroup">${[5,4,3,2,1].map(e=>`<label><input type="radio" name="rating" value="${e}" ${a?.rating===e?`checked`:``} required><span>★</span></label>`).join(``)}</div>
          <textarea name="body" maxlength="2000" rows="3" placeholder="${o(l(`store.reviewPh`))}">${o(a?.body??``)}</textarea>
          <div style="display:flex;gap:.5rem;margin-top:.6rem"><button class="btn btn-primary btn-sm">${o(l(`admin.save`))}</button>
          ${a?`<button type="button" class="btn btn-ghost btn-sm" id="rv-del">${o(l(`store.deleteReview`))}</button>`:``}</div>
        </form>`:`<p class="notice">${o(l(`store.reviewBuyers`))}</p>`}t.innerHTML=s+(i.length?i.map(e=>`<div class="review card">
        <div class="rv-head">${h(e.rating)} <b>${o(e.display_name)}</b>${e.verified?` <span class="tick">✔</span>`:``}
          <span class="muted small">${new Date(e.created_at).toLocaleDateString(S)}</span></div>
        ${e.body?`<p>${o(e.body)}</p>`:``}
        ${e.reply?`<div class="rv-reply"><b>KastSoft:</b> ${o(e.reply)}</div>`:``}</div>`).join(``):`<p class="muted">${o(l(`store.noReviews`))}</p>`);let u=document.getElementById(`rv-form`);u?.addEventListener(`submit`,async t=>{t.preventDefault();let n=new FormData(u),r={product_slug:e,rating:Number(n.get(`rating`)),body:String(n.get(`body`)||``).trim()||null},{error:i}=a?await T.from(`reviews`).update({rating:r.rating,body:r.body}).eq(`id`,a.id):await T.from(`reviews`).insert(r);i?alert(l(`common.error`)):D(e)}),document.getElementById(`rv-del`)?.addEventListener(`click`,async()=>{confirm(l(`store.deleteReview`)+`?`)&&(await T.from(`reviews`).delete().eq(`id`,a.id),D(e))})}