// --- base.js ---
;(()=>{
const $=s=>document.querySelector(s), all=s=>Array.from(document.querySelectorAll(s))
const en=document.documentElement.lang==='en', t=(zh,eng)=>en?eng:zh
const header=$('#mast'), menu=$('.menu'), dialog=$('#search'), input=$('#search input'), hits=$('.hits')
const paths=all('[data-dark]'), logoLink=$('.lang')
logoLink?.addEventListener('click',()=>{logoLink.search=location.search;logoLink.hash=location.hash})
let darkRanges=[],ticking=false,measureRaf=0,lastRaised=null,lastNight=null
function paint(){
  ticking=false
  const y=scrollY,raised=y>8
  const yTop=y+52,yBot=y+72
  const night=darkRanges.some(b=>b[0]<=yBot&&b[1]>=yTop)
  if(raised!==lastRaised){lastRaised=raised;header.classList.toggle('raised',raised)}
  if(night!==lastNight){lastNight=night;header.classList.toggle('night',night)}
}
function measureHeader(){
  measureRaf=0
  const y=scrollY
  darkRanges=paths.map(el=>{const r=el.getBoundingClientRect();return [r.top+y,r.bottom+y]})
  paint()
}
function schedule(){if(!ticking){ticking=true;requestAnimationFrame(paint)}}
function scheduleMeasure(){if(!measureRaf)measureRaf=requestAnimationFrame(measureHeader)}
addEventListener('scroll',schedule,{passive:true})
addEventListener('resize',scheduleMeasure)
addEventListener('pageshow',measureHeader)
if(paths.length&&window.ResizeObserver){
  const ro=new ResizeObserver(scheduleMeasure)
  const mainEl=$('#main-content')||document.body
  ro.observe(mainEl)
}
measureHeader()

// Route-split subpage CSS pre-warmer + Safari/Firefox hover prefetch fallback
;(()=>{
  const conn=navigator.connection
  if(conn?.saveData||/2g/.test(conn?.effectiveType||''))return
  const nativeSpec=Boolean(window.HTMLScriptElement&&HTMLScriptElement.supports&&HTMLScriptElement.supports('speculationrules'))
  const seenDocs=new Set(),seenCss=new Set()
  const skipDoc=/^\/(api|auth)\/|\.(xml|ics|json|md)(?:$|\?)|\/tokenrank\/user\//i
  const toolSegs=new Set(['tools','submit','mcp','whenreset','tokenrank','calculator','compare','errors','reports','templates','privacy','terms'])
  const prewarmCss=href=>{
    if(seenCss.has(href)||document.querySelector(`link[href="${href}"]`))return
    seenCss.add(href)
    const l=document.createElement('link')
    l.rel='prefetch';l.as='style';l.href=href;document.head.appendChild(l)
  }
  const warmRoute=a=>{
    if(!a||a.target==='_blank'||a.hasAttribute('download')||a.hasAttribute('data-no-prefetch'))return
    let u
    try{u=new URL(a.href,location.href)}catch{return}
    if(u.origin!==location.origin)return
    const clean=u.pathname.replace(/^\/en(?=\/|$)/,'')||'/'
    const seg=clean.replace(/^\/+|\/+$/g,'').split('/')[0]||''
    if(seg==='articles'||seg==='topics'||seg==='tools')prewarmCss('/assets/v2-articles.min.css?v=7')
    if(toolSegs.has(seg)){prewarmCss('/assets/v2-tools.min.css?v=6');prewarmCss('/assets/subpages-legacy.min.css?v=6')}
    else if((seg==='events'&&clean!=='/events/')||seg==='recordings')prewarmCss('/assets/subpages-legacy.min.css?v=6')
    if(nativeSpec||seenDocs.size>=16||(u.pathname===location.pathname&&u.search===location.search)||skipDoc.test(u.pathname))return
    const key=u.pathname+u.search
    if(seenDocs.has(key))return
    seenDocs.add(key)
    const l=document.createElement('link')
    l.rel='prefetch';l.href=key;document.head.appendChild(l)
  }
  let hoverTimer=0
  document.addEventListener('pointerover',e=>{
    const a=e.target instanceof Element?e.target.closest('a[href]'):null
    clearTimeout(hoverTimer)
    if(a)hoverTimer=setTimeout(()=>warmRoute(a),65)
  },{passive:true})
  document.addEventListener('pointerdown',e=>{
    const a=e.target instanceof Element?e.target.closest('a[href]'):null
    if(a)warmRoute(a)
  },{passive:true})
})()
function toggle(open){menu.setAttribute('aria-expanded',String(open));header.classList.toggle('expanded',open)}
menu&&(menu.onclick=()=>toggle(!header.classList.contains('expanded')))
document.addEventListener('click',e=>{if(menu&&!menu.contains(e.target))toggle(false)})
let results=[],cursor=-1,loaded=false
function filter(){
  const words=input.value.toLowerCase().trim().split(/\s+/)
  const matches=results.filter(item=>words.every(w=>item.index.includes(w)))
  if(words[0])matches.sort((a,b)=>Number(b.title.toLowerCase().includes(words[0]))-Number(a.title.toLowerCase().includes(words[0])))
  hits.replaceChildren()
  hits.scrollTop=0
  cursor=-1
  for(const {url,title} of matches.slice(0,60)){
    const link=document.createElement('a'), label=document.createElement('small')
    link.href=url;link.textContent=title
    label.textContent=url;link.append(label);hits.append(link)
  }
  if(!hits.children.length)hits.innerHTML='<p>'+t('没有找到相关内容','No matches')+'</p>'
}
async function find(){
  if(!dialog.open)dialog.showModal()
  input.value='';input.focus()
  if(!loaded){
    hits.innerHTML='<p>…</p>'
    try{
      results=(await (await fetch(t('/search.json','/en/search.json'))).json()).map(item=>({...item,index:Object.values(item).join(' ').toLowerCase()}))
      loaded=true
    }catch{hits.innerHTML='<p>'+t('无法加载索引，请重试','Could not load the index. Try again.')+'</p>';return}
  }
  filter()
}
input.oninput=filter
input.addEventListener('keydown',e=>{
  const links=hits.querySelectorAll('a')
  if(!links.length)return
  if(e.key==='Enter'){links[Math.max(cursor,0)].click();return}
  if(!['ArrowDown','ArrowUp'].includes(e.key))return
  e.preventDefault()
  links[cursor]?.classList.remove('chosen')
  cursor=(cursor+(e.key==='ArrowDown'?1:-1)+links.length)%links.length
  links[cursor].classList.add('chosen');links[cursor].scrollIntoView({block:'nearest'})
})
$('.finder')&&($('.finder').onclick=find)
dialog&&(dialog.onclick=e=>{if(e.target===dialog||e.target.closest('[data-close]'))dialog.close()})
addEventListener('keydown',e=>{
  if(e.key==='Escape'){toggle(false);if(dialog.open){e.preventDefault();dialog.close()}}
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();find()}
})
let timer
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-copy]')
  if(!b)return
  const toast=$('#toast')
  try{
    await navigator.clipboard.writeText(b.dataset.copy)
    toast.textContent=t('已复制到剪贴板','Copied to clipboard')
  }catch{window.prompt(t('复制内容','Copy text'),b.dataset.copy);return}
  toast.classList.add('on');clearTimeout(timer);timer=setTimeout(()=>toast.classList.remove('on'),1800)
})

})();
// --- archive.js ---
;(()=>{
const archive = document.querySelector('[data-archive]')
if (archive) {
  const choices = [...archive.querySelectorAll('[data-archive-view]')]
  const picker = archive.querySelector('[data-archive-select]')
  const searchInput = archive.querySelector('[data-archive-search]')
  const countBadge = archive.querySelector('[data-archive-count]')
  const countUnit = archive.querySelector('[data-archive-unit]')
  const grid = archive.querySelector('.archive-grid, .archive-directory')
  const headings = grid.querySelectorAll('.archive-heading')
  const groupedOrder = [...grid.children]
  const chronological = [...grid.querySelectorAll('.session-tile')]
    .sort((a, b) => b.querySelector('time').dateTime.localeCompare(a.querySelector('time').dateTime))
  let grouped = true
  const en = document.documentElement.lang.startsWith('en')
  const items = [...archive.querySelectorAll('.archive-item')].map(el => ({
    el,
    hay: [el.dataset.filter, en ? decodeURI(el.dataset.search || '') : el.dataset.search, el.textContent].join(' ').toLowerCase()
  }))
  const field = picker.dataset.archiveSelect
  const initial = archive.dataset.archive
  const hasView = (item,view) => item.el.dataset.views.split(' ').includes(view)
  const matches = (item,filter) => !filter || item.el.dataset.filter.split(' ').includes(filter)
  const matchesQuery = (item,words) => !words.length || words.every(w => item.hay.includes(w))
  const first = archive.querySelector('h1').textContent
  const setFilters = (view,filter,save) => {
    if (!choices.some(b=>b.dataset.archiveView===view)) view=initial
    if (!items.some(item=>hasView(item,view)&&matches(item,filter))) filter=''
    const qRaw = searchInput ? searchInput.value.trim() : ''
    const words = qRaw ? qRaw.toLowerCase().split(/\s+/) : []
    for (const b of choices) b.setAttribute('aria-pressed', String(b.dataset.archiveView===view))
    for (const option of picker.options) {
      option.disabled=!!option.value && !items.some(item=>hasView(item,view)&&matches(item,option.value))
    }
    picker.value=filter
    archive.dataset.archive=view
    const showGroups = view === 'all' && !filter && !words.length
    // Keep the tab order chronological while the editorial sections are hidden.
    if (headings.length && grouped !== showGroups) {
      grid.prepend(...(showGroups ? groupedOrder : chronological))
      grouped = showGroups
    }
    for (const heading of headings) heading.hidden = !showGroups
    let visibleCount = 0
    for (const item of items) {
      item.el.hidden=!hasView(item,view)||!matches(item,filter)||!matchesQuery(item,words)
      if (!item.el.hidden) visibleCount++
    }
    if (countBadge) countBadge.textContent = String(visibleCount)
    if (countUnit) countUnit.textContent = view === 'gallery' ? countUnit.dataset.gallery : countUnit.dataset.events
    archive.querySelector('.archive-empty').hidden = visibleCount > 0
    if (initial!=='all') {
      archive.querySelector('h1').textContent=view===initial ? first : choices.find(b=>b.dataset.archiveView===view).textContent
      archive.querySelector('.page-head p').hidden=view!==initial
    }
    if (save) {
      const address=new URL(location.href)
      for (const [key,value] of [['view',view===initial?'':view],[field,filter],['q',qRaw]]) {
        if (value) address.searchParams.set(key,value)
        else address.searchParams.delete(key)
      }
      history.replaceState(null,'',address)
    }
  }
  const restore = () => {
    const params=new URLSearchParams(location.search)
    if (searchInput) searchInput.value = params.get('q') || ''
    setFilters(params.get('view')||initial,params.get(field)||'',false)
  }
  choices.forEach(button=>button.addEventListener('click',()=>setFilters(button.dataset.archiveView,picker.value,true)))
  picker.addEventListener('change',()=>setFilters(archive.dataset.archive,picker.value,true))
  searchInput?.addEventListener('input',()=>setFilters(archive.dataset.archive,picker.value,true))
  archive.querySelector('[data-clear]').addEventListener('click',()=>{if(searchInput)searchInput.value='';setFilters('all','',true)})
  window.addEventListener('popstate',restore)
  restore()

  const dialog=archive.querySelector('.archive-lightbox')
  if (dialog) {
    const photos=[...archive.querySelectorAll('.archive-photo')]
    let current
    const show = card => {
      current=card
      const img=card.querySelector('img')
      const preview=dialog.querySelector('img')||new Image()
      if (!preview.isConnected) dialog.querySelector('figure').prepend(preview)
      preview.src=img.src
      preview.alt=img.alt
      dialog.querySelector('figcaption').textContent=card.querySelector('.session-meta').textContent+' · '+card.querySelector('strong').textContent
      if (!dialog.open) dialog.showModal()
    }
    const step = offset => {
      const visible=photos.filter(card=>!card.hidden)
      if (visible.length) show(visible[(visible.indexOf(current)+offset+visible.length)%visible.length])
    }
    dialog.querySelectorAll('[data-step]').forEach(b=>b.addEventListener('click',()=>step(Number(b.dataset.step))))
    dialog.querySelector('[data-close]').addEventListener('click',()=>dialog.close())
    dialog.addEventListener('click',e=>{if (e.target===dialog) dialog.close()})
    dialog.addEventListener('keydown',e=>{
      if (e.key==='ArrowLeft') step(-1)
      if (e.key==='ArrowRight') step(1)
    })
    photos.forEach(card=>card.addEventListener('click',()=>show(card)))
  }
}

})();
// --- writing.js ---
;(()=>{
const archive = document.querySelector('.wr-archive')
if (archive) {
  const search = archive.querySelector('input')
  const list = [...archive.querySelectorAll('.wr-row')].map(row=>({
    row, words:(row.dataset.words+' '+row.textContent).toLowerCase()
  }))
  const fields = { domain:[...archive.querySelectorAll('[data-domain]')], genre:[...archive.querySelectorAll('[data-genre]')] }
  const count = archive.querySelector('.wr-results b')
  const editions = archive.querySelector('.wr-editions')
  const empty = archive.querySelector('.wr-empty')
  const language = archive.querySelector('.wr-switch')
  const params = new URLSearchParams(location.search)
  const filters = {}
  for (const [key,buttons] of Object.entries(fields)) {
    filters[key]=buttons.some(b=>b.dataset[key]===params.get(key)) ? params.get(key) : ''
    for(const b of buttons) b.onclick=()=>{ filters[key]=b.dataset[key]; render() }
  }
  search.value=params.get('q') || ''
  function render() {
    const terms = search.value.toLowerCase().trim().split(/\s+/)
    let total = 0, originals = 0
    for(const {row,words} of list) {
      row.hidden=!!((filters.domain && filters.domain!==row.dataset.field) ||
        (filters.genre && filters.genre!==row.dataset.format) || !terms.every(w=>words.includes(w)))
      if(!row.hidden) {
        total++
        originals+=Number(row.dataset.editions)
      }
    }
    for (const [key,buttons] of Object.entries(fields)) {
      for(const b of buttons) b.setAttribute('aria-pressed', String(b.dataset[key]===filters[key]))
    }
    count.textContent=total
    editions.textContent=originals
    empty.hidden=total>0
    for(const [key,value] of Object.entries({...filters,q:search.value.trim()})) {
      if(value) params.set(key,value)
      else params.delete(key)
    }
    const query=params.size?'?'+params:''
    language.search=query
    if(location.search!==query) history.replaceState(null,'',location.pathname+query+location.hash)
  }
  search.addEventListener('input',render)
  empty.querySelector('button').onclick=()=>{
    filters.domain=filters.genre=search.value=''
    render()
    search.focus()
  }
  render()
}

const article=document.querySelector('.wr-article')
if(article) {
  const prose=article.querySelector('.wr-text')
  const indicators=document.querySelectorAll('.wr-progress span,.wr-mast-progress')
  const contents=document.querySelector('.wr-toc nav')
  const items=contents ? [...contents.querySelectorAll('a')] : []
  const headings=items.map(a=>{
    const raw=a.hash.slice(1)
    if(!raw) return null
    try{ return document.getElementById(decodeURIComponent(raw)) || document.getElementById(raw) }
    catch{ return document.getElementById(raw) }
  })
  let frame=0,measureFrame=0,active=-1,proseBottom=0,headingTops=[],lastPermille=-1
  function measureArticle(){
    measureFrame=0
    if(!prose)return
    const y=scrollY
    proseBottom=y+prose.getBoundingClientRect().bottom
    headingTops=headings.map(h=>h?y+h.getBoundingClientRect().top:Infinity)
    draw()
  }
  function draw(){
    frame=0
    if(!prose) return
    const end=Math.max(1,proseBottom-innerHeight+100)
    const ratio=Math.max(0,Math.min(1,scrollY/end))
    const permille=Math.round(ratio*1000)
    if(permille!==lastPermille){
      lastPermille=permille
      for(const indicator of indicators) indicator.style.transform='scaleX('+ratio+')'
    }
    if(!contents || !items.length) return
    const threshold=scrollY+innerHeight*.28
    let i=headingTops.findLastIndex(top=>top<=threshold)
    if(ratio>=1) i=headings.length-1
    if(active===i) return
    items[active]?.removeAttribute('aria-current')
    active=i
    const current=items[active]
    if(!current) return
    current.setAttribute('aria-current','location')
    const top=current.offsetTop-contents.offsetTop
    if(top<contents.scrollTop || top+current.offsetHeight>contents.scrollTop+contents.clientHeight) {
      contents.scrollTop=top-contents.clientHeight/3
    }
  }
  function schedule(){ if(!frame) frame=requestAnimationFrame(draw) }
  function scheduleMeasure(){ if(!measureFrame) measureFrame=requestAnimationFrame(measureArticle) }
  addEventListener('scroll',schedule,{passive:true})
  addEventListener('resize',scheduleMeasure)
  addEventListener('pageshow',measureArticle)
  if(prose&&window.ResizeObserver) new ResizeObserver(scheduleMeasure).observe(prose)
  measureArticle()
}

})();
// --- lab.js ---
;(()=>{
const english = document.documentElement.lang.startsWith('en')
const t = (zh,en) => english ? en : zh
const local = t('zh-CN','en-GB')
const number = n => n.toLocaleString(local,{maximumFractionDigits:2})
const cash = n => n.toLocaleString('en-US',{style:'currency',currency:'USD'})
const display = ms => new Date(ms).toLocaleString(local,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hour12:false})
const duration = ms => {
  const seconds = Math.max(0,Math.ceil(ms/1000))
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(v=>String(v).padStart(2,'0')).join(':')
}

const localTime = new Intl.DateTimeFormat(local,{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})
const localZone = new Intl.DateTimeFormat(local,{timeZoneName:'short'})
const pacificDay = new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',dateStyle:'short'})
let nextMidnight = 0
const timeUpdates = []

// Find the next Pacific calendar boundary using the browser's time-zone database.
function pacificMidnight(now) {
  if (now < nextMidnight) return nextMidnight
  let lo = now, hi = now + 26*3600000
  const day = pacificDay.format(now)
  while (hi-lo>1) {
    const mid = Math.floor((lo+hi)/2)
    if (pacificDay.format(mid)===day) lo=mid
    else hi=mid
  }
  nextMidnight = hi
  return nextMidnight
}

document.querySelectorAll('[data-lab-clock]').forEach(clock=>{
  const current = clock.querySelector('[data-clock-local]')
  const zone = clock.querySelector('[data-clock-zone]')
  const countdown = clock.querySelector('[data-clock-pacific]')
  const boundary = clock.querySelector('[data-clock-boundary]')
  timeUpdates.push(now=>{
    const next = pacificMidnight(now)
    current.textContent = localTime.format(now)
    current.dateTime = new Date(now).toISOString()
    zone.textContent = localZone.formatToParts(now).find(part=>part.type==='timeZoneName')?.value || ''
    countdown.textContent = duration(next-now)
    countdown.dateTime = 'PT'+Math.ceil((next-now)/1000)+'S'
    boundary.textContent = display(next)+' · '+t('本地重置','local reset')
  })
})

const meter = (kind,value,label) => `<div class="lab-meter ${kind}" role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(value)}" style="--progress:${value}%"><span></span></div>`

function costResult(v) {
  if (v.output+v.cache>100) return t('输出与缓存读的合计占比不能超过 100%。','Output and cache read shares cannot exceed 100% in total.')
  const volume = v.days*v.daily
  const full = volume*((100-v.output)*v.input+v.output*v.out)/100
  const cost = volume*((100-v.output-v.cache)*v.input+v.output*v.out+v.cache*v.read)/100
  const savings = full-cost
  const percent = full ? savings/full*100 : 0
  const bills = [
    [t('订阅套餐','Subscription'),v.plan,t('固定月费','Fixed monthly fee')],
    [number(v.cache)+t('% 缓存读','% cached'),cost,t('缓存命中时按量计费','Metered with cache reads')],
    [t('无缓存裸跑','Uncached'),full,t('全部输入按原价计费','Full input rate')],
  ]
  const progressLabel = t('相对无缓存账单节省比例','Savings against the uncached bill')
  const savingsLabel = savings < -1e-8
    ? t('较无缓存多付','Extra vs. uncached')+' '+cash(Math.abs(savings))
    : t('较无缓存节省','Saved vs. uncached')+' '+cash(Math.max(0,savings))+' · '+number(Math.max(0,percent))+'%'
  return `<div class="lab-bills">${bills.map(([title, amount, hint])=>`<div class="lab-bill">
    <span>${title}</span><strong>${cash(amount)}</strong><small>${hint}</small>
  </div>`).join('')}</div><div class="lab-savings"><strong>${savingsLabel}</strong>
    ${meter('lab-savings-meter',Math.max(0,Math.min(100,percent)),progressLabel)}
    <small>${t('缓存按量与订阅月费之差','Cached usage minus subscription')} ${cash(cost-v.plan)}</small>
  </div>`
}

document.querySelectorAll('[data-lab]').forEach(panel=>{
  const kind = panel.dataset.lab
  const output = panel.querySelector('output')
  const fields = [...panel.querySelectorAll('input,select')]
  const midnight = kind==='midnight'
  for (const el of fields.filter(x=>x.type==='datetime-local')) {
    const offset = el.name==='reset'? 4*86400000 : -2*3600000
    const d = new Date(Date.now()+offset)
    if (!el.value) el.value = new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16)
  }
  const show = (primary,details,extra='') => {
    output.innerHTML = `<div class="lab-result"><strong>${primary}</strong><span>${details}</span>${extra}</div>`
  }
  const render = (now=Date.now()) => {
    if (fields.some(x=>!x.validity.valid)) {
      output.textContent=t('请检查上方输入值。','Check the values above.')
      return
    }
    const v = Object.fromEntries(fields.map(x=>[x.name,x.type==='datetime-local' ? +new Date(x.value) : +x.value]))
    if (kind==='hours'||midnight) {
      const end = midnight ? pacificMidnight(now) : v.start+3600000*v.hours
      const passed = midnight ? 0 : Math.min(100,Math.max(0,(now-v.start)/(end-v.start)*100))
      const progress = midnight ? '' : `<div class="lab-window-progress">
        <small>${t('窗口已过去','Window elapsed')} ${Math.round(passed)}%</small>
        ${meter('lab-window-meter',passed,t('会话窗口进度','Session window progress'))}
      </div>`
      const when = end<=now ? t('该窗口已结束','Window ended') : t('剩余 ','Remaining ')+duration(end-now)
      show(display(end),t('本地恢复时间','Local reset time')+' · '+when,progress)
    }
    if (kind==='budget') {
      const days = Math.ceil((v.reset-now)/86400000)
      if (days<=0 || v.limit<v.used) {
        output.textContent=t('请填写未来的重置时间，已用量不能超过总量。','Enter a future reset time and usage within your allowance.')
        return
      }
      const remaining = v.limit-v.used
      show(number(remaining/days)+t(' / 天',' / day'),t('剩余 ','Remaining ')+number(remaining)+t('，按 ',' over ')+days+t(' 天分配。',' days.'))
    }
    if (kind==='cost') output.innerHTML=costResult(v)
    if (kind==='usage') {
      const net = v.total-v.read-v.writes
      if (net<0) {
        output.textContent=t('缓存读写量之和超出了总量。','Cache reads and writes exceed the total.')
        return
      }
      show(number(net)+t(' 净 Token',' net tokens'),t('缓存读占总量 ','Cache read share ')+number(v.total?v.read/v.total*100:0)+'%')
    }
  }
  const chips = [...panel.parentElement.querySelectorAll('[data-model]')]
  const selectModel = panel.querySelector('[name=model]')
  const updateRates = () => {
    selectModel.value.split(',').forEach((v,i)=>{
      const key = ['input','read','out'][i]
      panel.querySelector('[name="'+key+'"]').value = v
    })
    for (const chip of chips) chip.setAttribute('aria-pressed',String(+chip.dataset.model===selectModel.selectedIndex))
  }
  for (const chip of chips) chip.addEventListener('click',()=>{
    selectModel.selectedIndex = Number(chip.dataset.model)
    updateRates()
    render()
  })
  panel.addEventListener('input',e=>{
    if (e.target===selectModel) updateRates()
    render()
  })
  render()
  if (midnight||kind==='hours') {
    output.setAttribute('aria-live','off')
    timeUpdates.push(render)
  }
})

if (timeUpdates.length) {
  const tick = () => {
    if (document.hidden) return
    const now = Date.now()
    timeUpdates.forEach(update=>update(now))
  }
  addEventListener('pageshow',tick)
  document.addEventListener('visibilitychange',tick)
  tick()
  setInterval(tick,1000)
}


const directory = document.querySelector('.tools-page')
if(directory) {
  const search = directory.querySelector('.tools-search input')
  const buttons = [...directory.querySelectorAll('.tools-filters button')]
  const empty = directory.querySelector('.tools-empty')
  const params = new URLSearchParams(location.search)
  const toCardEntry = card => {
    const details = card.querySelector('details')
    const heading = [card.dataset.label,card.dataset.search,card.querySelector('.tool-main').textContent,card.querySelector('small')?.textContent].filter(Boolean).join(' ').toLowerCase()
    return {card, details, heading, index:heading+' '+(details?.textContent.toLowerCase() || '')}
  }
  const cards = [...directory.querySelectorAll('.tool-card')].map(toCardEntry)
  let category = buttons.find(b=>!b.hidden&&b.dataset.category===params.get('category'))?.dataset.category || 'all'
  search.value = params.get('q') || ''
  function filterTools() {
    const terms = search.value.toLowerCase().trim().split(/\s+/)
    const matches = text => terms.every(term=>text.includes(term))
    let count = 0
    for (const {card,details,heading,index} of cards) {
      card.hidden = (category!=='all' && category!==card.dataset.category) || !matches(index)
      if (!card.hidden) count++
      // Make a matching subpage immediately reachable even when the parent name differs.
      if (details) details.open = !card.hidden && !matches(heading)
    }
    empty.hidden = count>0
    for (const b of buttons) b.setAttribute('aria-pressed',String(b.dataset.category===category))
    if (category==='all') params.delete('category')
    else params.set('category',category)
    if (search.value.trim()) params.set('q',search.value.trim())
    else params.delete('q')
    const next = params.size ? '?'+params : ''
    if (location.search!==next) history.replaceState(null,'',location.pathname+next+location.hash)
  }
  for (const b of buttons) b.addEventListener('click',()=>{
    category=b.dataset.category
    filterTools()
  })
  search.addEventListener('input',filterTools)
  empty.querySelector('button').addEventListener('click',()=>{
    category='all'
    search.value=''
    filterTools()
    search.focus()
  })
  filterTools()

  // Progressive background refresh from edge-cached /tools/catalog.json so /tools/ stays 100% static HTML
  const syncCommunityTools = async () => {
    const makersGrid = directory.querySelector('[data-makers-grid]')
    if (!makersGrid) return
    try {
      const res = await fetch('/tools/catalog.json')
      if (!res.ok) return
      const payload = await res.json()
      const list = Array.isArray(payload?.communityTools) ? payload.communityTools : []
      if (!list.length) return
      const catBtn = directory.querySelector('.tools-filters [data-category="3"]')
      const seen = new Set([...makersGrid.querySelectorAll('[data-tool-slug]')].map(el => el.dataset.toolSlug))
      const pricingMap = {
        open_source: ['开源免费', 'Open source'],
        free: ['免费', 'Free'],
        freemium: ['有免费层', 'Freemium'],
        paid: ['付费', 'Paid'],
        beta: ['公测中', 'Beta'],
      }
      const localClean = v => (english && /[\u4e00-\u9fff]/.test(v || '') ? '' : String(v || '').trim())
      const codeIcon = '<span class="tool-icon" data-symbol="code" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/></svg></span>'
      let added = false
      for (const item of list) {
        if (!item?.slug || seen.has(item.slug)) continue
        seen.add(item.slug)
        const pText = item.pricing ? (pricingMap[item.pricing]?.[english ? 1 : 0] || '') : ''
        const nStars = typeof item.githubStars === 'number' && item.githubStars > 0 ? item.githubStars : 0
        const stars = nStars ? (nStars >= 1000 ? `${(nStars / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(nStars)) : ''
        const alts = (Array.isArray(item.alternatives) ? item.alternatives : []).map(localClean).filter(Boolean)
        const plats = (Array.isArray(item.platforms) ? item.platforms : []).map(localClean).filter(Boolean)
        const article = document.createElement('article')
        article.className = 'tool-card'
        article.dataset.toolSlug = item.slug
        article.dataset.category = '3'
        article.dataset.label = t('社区推荐工具', 'Community tools')
        article.dataset.search = [item.category, item.pricing, pText, localClean(item.license), localClean(item.language), ...alts, ...plats, localClean(item.differentiation)].filter(Boolean).join(' ')
        const mainLink = document.createElement('a')
        mainLink.className = 'tool-main'
        mainLink.href = (english ? '/en/tools/' : '/tools/') + encodeURIComponent(item.slug) + '/'
        const h3 = document.createElement('h3')
        h3.innerHTML = codeIcon
        h3.append(' ' + (localClean(item.name) || item.slug).replace(/[.。]+$/, ''))
        const p = document.createElement('p')
        p.textContent = english ? (localClean(item.taglineEn) || localClean(item.tagline) || 'View this community tool') : String(item.tagline || '')
        mainLink.append(h3, p)
        const foot = document.createElement('div')
        foot.className = 'maker-card-foot'
        const small = document.createElement('small')
        small.textContent = alts.length ? t(`可替代 ${alts.slice(0, 2).join(' / ')}`, `Alt to ${alts.slice(0, 2).join(' / ')}`) : t('社区精选推荐', 'Community pick')
        const meta = document.createElement('div')
        meta.className = 'maker-card-meta'
        if (item.featured) { const s = document.createElement('span'); s.className = 'maker-tag is-pick'; s.textContent = t('精选', 'Pick'); meta.append(s) }
        if (pText) { const s = document.createElement('span'); s.className = 'maker-tag'; s.textContent = pText; meta.append(s) }
        if (stars) { const s = document.createElement('span'); s.className = 'maker-tag'; s.textContent = `★ ${stars}`; meta.append(s) }
        foot.append(small, meta)
        article.append(mainLink, foot)
        makersGrid.append(article)
        cards.push(toCardEntry(article))
        added = true
      }
      makersGrid.hidden = false
      if (catBtn) catBtn.hidden = false
      if (new URLSearchParams(location.search).get('category') === '3' && category === 'all') {
        category = '3'
        added = true
      }
      if (added) filterTools()
    } catch {}
  }
  const idle = window.requestIdleCallback || (fn => setTimeout(fn, 180))
  idle(syncCommunityTools)
}

document.querySelectorAll('[data-lab-filterable]').forEach(group=>{
  const query = group.querySelector('.lab-query')
  const empty = group.querySelector('.lab-empty')
  const rows = [...group.querySelectorAll('[data-lab-filter-row]')]
  const buttons = [...group.querySelectorAll('[data-lab-filter]')]
  let selected = 'all'
  const refresh = () => {
    const terms = (query?.value||'').trim().toLowerCase().split(/\s+/)
    for (const row of rows) {
      const text = row.textContent.toLowerCase()
      row.hidden = selected!=='all' && selected!==row.dataset.labFilterRow || !terms.every(term=>text.includes(term))
    }
    if (empty) empty.hidden = rows.some(row=>!row.hidden)
  }
  query?.addEventListener('input',refresh)
  for (const button of buttons) button.addEventListener('click',()=>{
    selected = button.dataset.labFilter
    for (const peer of buttons) peer.setAttribute('aria-pressed',String(button===peer))
    refresh()
  })
})

document.querySelectorAll('.lab-client-tabs').forEach(list=>{
  const tabs = [...list.querySelectorAll('[role=tab]')]
  const activate = chosen => {
    for (const tab of tabs) {
      const selected = tab===chosen
      tab.setAttribute('aria-selected',String(selected))
      tab.tabIndex = selected ? 0 : -1
      document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected
    }
  }
  tabs.forEach(tab=>tab.addEventListener('click',()=>activate(tab)))
  list.addEventListener('keydown',event=>{
    const i = tabs.indexOf(document.activeElement)
    if (i<0) return
    const choices = {
      ArrowRight:(i+1)%tabs.length,
      ArrowLeft:(i-1+tabs.length)%tabs.length,
      Home:0,
      End:tabs.length-1,
    }
    if (!Object.hasOwn(choices,event.key)) return
    event.preventDefault()
    const selected = tabs[choices[event.key]]
    activate(selected)
    selected.focus()
  })

  })

const submitForm = document.querySelector('[data-submit-tool]')
if (submitForm) {
  const recipient = submitForm.dataset.recipient || 'a342332978@gmail.com'
  const feedback = submitForm.querySelector('.submit-feedback')
  const copyBtn = submitForm.querySelector('[data-submit-copy]')
  const emailInput = submitForm.querySelector('[name="email"]')
  const emailReq = submitForm.querySelector('[data-email-req]')
  const emailOpt = submitForm.querySelector('[data-email-opt]')
  const roleInputs = [...submitForm.querySelectorAll('input[name="submitterRole"]')]
  const syncRole = () => {
    const role = submitForm.querySelector('input[name="submitterRole"]:checked')?.value || 'maker'
    const isUser = role === 'user'
    if (emailInput) emailInput.required = !isUser
    if (emailReq) emailReq.hidden = isUser
    if (emailOpt) emailOpt.hidden = !isUser
  }
  roleInputs.forEach(input => input.addEventListener('change', syncRole))
  syncRole()

  const showStatus = (message, kind='info') => {
    feedback.hidden = false
    feedback.dataset.kind = kind
    feedback.textContent = message
  }
  const collect = () => {
    const fd = new FormData(submitForm)
    const submitterRole = String(fd.get('submitterRole') || 'maker').trim() === 'user' ? 'user' : 'maker'
    const data = {
      submitterRole,
      name: String(fd.get('name') || '').trim(),
      url: String(fd.get('url') || '').trim(),
      repoUrl: String(fd.get('repoUrl') || '').trim(),
      tagline: String(fd.get('tagline') || '').trim(),
      taglineEn: String(fd.get('taglineEn') || '').trim(),
      category: String(fd.get('category') || '').trim(),
      categoryLabel: submitForm.querySelector('[name="category"]')?.selectedOptions?.[0]?.textContent?.trim() || '',
      pricing: String(fd.get('pricing') || '').trim(),
      pricingLabel: submitForm.querySelector('[name="pricing"]')?.selectedOptions?.[0]?.textContent?.trim() || '',
      differentiation: String(fd.get('differentiation') || '').trim(),
      alternatives: String(fd.get('alternatives') || '').trim(),
      platforms: String(fd.get('platforms') || '').trim(),
      installCommand: String(fd.get('installCommand') || '').trim(),
      communityPerk: String(fd.get('communityPerk') || '').trim(),
      email: String(fd.get('email') || '').trim(),
      notes: String(fd.get('notes') || '').trim(),
    }
    if (!data.name) return { error: t('请填写产品或工具名称。','Please enter the tool or project name.'), field: 'name' }
    if (!data.url || !/^https?:\/\/.+\..+/.test(data.url)) return { error: t('请填写以 https:// 开头的有效官网链接。','Please enter a valid website URL starting with https://.'), field: 'url' }
    if (data.repoUrl && !/^https?:\/\/.+\..+/.test(data.repoUrl)) return { error: t('开源仓库链接请以 https:// 开头。','Repository URL must start with https://.'), field: 'repoUrl' }
    if (!data.category) return { error: t('请选择一个工具分类。','Please choose a category.'), field: 'category' }
    if (!data.pricing) return { error: t('请选择开源或定价模式。','Please select an access or pricing model.'), field: 'pricing' }
    if (!data.tagline) return { error: t('请填写一句话介绍。','Please add a one-line description.'), field: 'tagline' }
    if (!data.differentiation) return { error: t('请说明它相比同类方案的核心差异或适用场景。','Please describe what sets it apart or where it shines.'), field: 'differentiation' }
    if (submitterRole === 'maker' && (!data.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email))) {
      return { error: t('开发者自荐请填写有效的联系邮箱。','Please enter a valid contact email for maker submissions.'), field: 'email' }
    }
    if (submitterRole === 'user' && data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
      return { error: t('请填写有效的联系邮箱或留空。','Please enter a valid contact email or leave it blank.'), field: 'email' }
    }
    return { data }
  }
  const buildEmail = d => {
    const subject = t(`[T Salon 工具提交] ${d.name}`, `[T Salon Tool Submission] ${d.name}`)
    const lines = [
      t('【T Salon 开发者工具提交】','[T Salon Developer Tool Submission]'),
      '',
      `${t('提交身份','Role')}: ${d.submitterRole === 'user' ? t('用户推荐','User recommendation') : t('开发者/维护者','Maker / maintainer')}`,
      `${t('工具名称','Tool Name')}: ${d.name}`,
      `${t('官网链接','Official URL')}: ${d.url}`,
      ...(d.repoUrl ? [`${t('开源仓库','Repository')}: ${d.repoUrl}`] : []),
      `${t('工具分类','Category')}: ${d.categoryLabel || d.category}`,
      `${t('开源 / 定价','Access / Pricing')}: ${d.pricingLabel || d.pricing}`,
      `${t('一句话介绍','One-line Description')}: ${d.tagline}`,
      ...(d.taglineEn ? [`${t('英文简介','English Summary')}: ${d.taglineEn}`] : []),
      `${t('核心差异与场景','Differentiation & Use Case')}: ${d.differentiation}`,
      ...(d.alternatives ? [`${t('可替代 / 对标','Alternatives')}: ${d.alternatives}`] : []),
      ...(d.platforms ? [`${t('运行平台','Platforms')}: ${d.platforms}`] : []),
      ...(d.installCommand ? [`${t('安装命令 / MCP','Install / MCP')}: ${d.installCommand}`] : []),
      ...(d.communityPerk ? [`${t('社区福利','Reader Perk')}: ${d.communityPerk}`] : []),
      ...(d.email ? [`${t('联系邮箱','Contact Email')}: ${d.email}`] : []),
      ...(d.notes ? ['', `${t('补充说明','Additional Notes')}:`, d.notes] : []),
      '',
      `${t('提交来源','Submitted from')}: ${location.href}`
    ]
    return { subject, body: lines.join('\n') }
  }
  const submitBtn = submitForm.querySelector('button[type="submit"]')
  let submitting = false
  submitForm.addEventListener('submit', async event => {
    event.preventDefault()
    if (submitting) return
    const res = collect()
    if (res.error) {
      showStatus(res.error, 'error')
      submitForm.querySelector(`[name="${res.field}"]`)?.focus()
      return
    }
    const { subject, body } = buildEmail(res.data)
    const endpoint = submitForm.dataset.endpoint
    if (endpoint) {
      submitting = true
      const prevLabel = submitBtn?.textContent
      if (submitBtn) {
        submitBtn.disabled = true
        submitBtn.textContent = t('正在提交…', 'Submitting…')
      }
      try {
        const r = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...res.data,
            locale: english ? 'en' : 'zh',
            website: String(new FormData(submitForm).get('website') || '')
          })
        })
        const payload = await r.json().catch(() => ({}))
        if (r.ok && payload.ok) {
          showStatus(payload.message || t('已收到你的工具提交并进入人工精选审核队列，通过后将自动生成中英文双语档案页。','Submission received and queued for editorial review. Approved tools receive a bilingual profile page.'), 'ok')
          submitForm.reset()
          syncRole()
          return
        }
        if (r.status === 400 || r.status === 422 || r.status === 429) {
          showStatus(payload.error || t('提交失败，请检查内容后重试。','Could not submit. Please check your details and try again.'), 'error')
          return
        }
      } catch {}
      finally {
        submitting = false
        if (submitBtn) {
          submitBtn.disabled = false
          if (prevLabel) submitBtn.textContent = prevLabel
        }
      }
    }
    const mailto = `mailto:${recipient}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    submitForm.dataset.lastMailto = mailto
    showStatus(t(`已生成发往 ${recipient} 的提交邮件，正在打开你的邮件客户端；如果未自动弹出，可点击右侧「复制邮件正文」手动发送。`,`Prepared your submission email to ${recipient}. If your email app did not open automatically, click "Copy email text" to send it from webmail.`), 'ok')
    location.href = mailto
  })
  copyBtn?.addEventListener('click', async () => {
    const res = collect()
    if (res.error) {
      showStatus(res.error, 'error')
      submitForm.querySelector(`[name="${res.field}"]`)?.focus()
      return
    }
    const { subject, body } = buildEmail(res.data)
    const fullText = `${t('收件人','To')}: ${recipient}\n${t('主题','Subject')}: ${subject}\n\n${body}`
    try {
      await navigator.clipboard.writeText(fullText)
      showStatus(t(`已复制完整邮件内容（收件人：${recipient}），可直接粘贴到任意邮箱发送。`,`Copied the complete submission email (To: ${recipient}). Paste it into any webmail client to send.`), 'ok')
    } catch {
      window.prompt(t('复制提交内容','Copy submission text'), fullText)
    }
  })
}

})();
// --- home.js ---
;(()=>{
if(!document.querySelector('#hero'))return
const $=s=>document.querySelector(s), all=s=>Array.from(document.querySelectorAll(s))
const motion=matchMedia('(prefers-reduced-motion: reduce)'), compact=matchMedia('(max-width:800px)')
const en=document.documentElement.lang==='en'
const peers=all('.peer'), quotes=all('.questions>div'), scenes=all('.scene'), pictures=all('.painting')
const stage=$('.peer-stage'), rail=$('.peers')
const cohortSize=Number(stage.dataset.cohortSize)||7
const cohortCount=Math.max(1,Math.ceil(peers.length/cohortSize))
const cohorts=Array.from({length:cohortCount},(_,c)=>peers.filter(p=>Number(p.dataset.cohort)===c))
let activeCohort=0, selected='', hovered=false, inView=true, timer=0, swapTimer=0

// Deterministic periodic cohort rotation (rotates featured speakers every 3 days, UTC+8)
// Optional ?cohort=0|1|2 override allows quick previewing of each batch.
function scheduledCohort(){
  const override=new URLSearchParams(location.search).get('cohort')
  if(override!==null && /^\d+$/.test(override)) return Number(override)%cohortCount
  const beijingDay=Math.floor((Date.now()+8*3600000)/86400000)
  return Math.floor(beijingDay/3)%cohortCount
}
function pressed(list,index){list.forEach((el,i)=>el.setAttribute('aria-pressed',String(i===index)))}
function choosePeer(slug){
  if(slug===selected)return
  selected=slug
  peers.forEach(el=>el.dataset.selected=String(el.dataset.peer===slug))
  quotes.forEach(q=>q.hidden=q.dataset.question!==slug)
}
function applyCohort(index,pickIndex=1){
  activeCohort=(index+cohortCount)%cohortCount
  stage.dataset.activeCohort=String(activeCohort)
  peers.forEach(p=>p.hidden=Number(p.dataset.cohort)!==activeCohort)
  const batch=cohorts[activeCohort]
  const target=batch[Math.min(pickIndex,batch.length-1)]||batch[0]
  if(target)choosePeer(target.dataset.peer)
}
function rotateCohort(nextIndex){
  clearTimeout(swapTimer)
  if(motion.matches){applyCohort(nextIndex,0);return}
  rail.classList.add('is-swapping')
  swapTimer=setTimeout(()=>{
    applyCohort(nextIndex,0)
    requestAnimationFrame(()=>rail.classList.remove('is-swapping'))
  },240)
}
function stepVoice(){
  const batch=cohorts[activeCohort]
  if(!batch.length)return
  const idx=batch.findIndex(p=>p.dataset.peer===selected)
  if(idx<0||idx>=batch.length-1) rotateCohort(activeCohort+1)
  else choosePeer(batch[idx+1].dataset.peer)
}
function syncCycle(){
  clearInterval(timer)
  if(motion.matches||hovered||!inView)return
  timer=setInterval(stepVoice,4800)
}

applyCohort(scheduledCohort(),1)
stage.addEventListener('pointerenter',()=>{hovered=true;syncCycle()})
stage.addEventListener('pointerleave',()=>{hovered=false;syncCycle()})
stage.addEventListener('focusin',event=>{
  hovered=true;syncCycle()
  const peer=event.target.closest('.peer')
  if(peer)choosePeer(peer.dataset.peer)
})
stage.addEventListener('focusout',()=>{
  setTimeout(()=>{
    if(!stage.contains(document.activeElement)){hovered=false;syncCycle()}
  },0)
})
rail.addEventListener('pointerover',event=>{
  const peer=event.target.closest('.peer')
  if(peer&&event.pointerType==='mouse')choosePeer(peer.dataset.peer)
})
rail.addEventListener('click',event=>{
  const peer=event.target.closest('.peer')
  if(peer)choosePeer(peer.dataset.peer)
})
rail.addEventListener('keydown',event=>{
  const batch=cohorts[activeCohort]
  const index=batch.indexOf(event.target)
  if(index<0||(event.key!=='ArrowRight'&&event.key!=='ArrowLeft'))return
  event.preventDefault()
  const step=event.key==='ArrowRight'?1:-1
  batch[(index+step+batch.length)%batch.length].focus()
})
motion.addEventListener('change',syncCycle)
const galleryObserver=new IntersectionObserver(([entry])=>{
  inView=entry.isIntersecting
  stage.dataset.inView=String(inView)
  syncCycle()
})
galleryObserver.observe(stage)
syncCycle()

function show(name,i){
  all('[data-panel="'+name+'"]').forEach((p,j)=>p.hidden=i!==j)
  pressed(all('[data-switch="'+name+'"]'),i)
}
all('[data-switch]').forEach(b=>b.onclick=()=>{
  const group=b.dataset.switch,i=[...b.parentElement.children].indexOf(b)
  show(group,i)
  if(group==='paper')show('essay',i)
})
all('[data-log]').forEach((b,i)=>b.onclick=()=>{
  const end=b.getAttribute('aria-pressed')==='true'?i-1:i
  all('[data-log]').forEach((x,j)=>{x.setAttribute('aria-pressed',String(j<=end));x.querySelector('i').textContent=j<=end?'✓':'○'})
})
const slider=$('.paper [type=range]')
slider.oninput=()=>{
  const minutes=300-slider.value
  $('#hours').textContent=(en?'Left  ':'剩余  ')+Math.floor(minutes/60)+' h '+minutes%60+' min'
  all('.slices i').forEach((s,i)=>{
    const p=Math.max(0,Math.min(100,(slider.value-i*60)*100/60))
    s.style.background='linear-gradient(90deg,#1d1f23 '+p+'%,#fff8 '+p+'%)'
  })
}
slider.oninput()
all('[data-wave]').forEach(b=>b.onclick=()=>b.setAttribute('aria-pressed',String(!b.parentElement.classList.toggle('paused'))))
let picture=-1
function arrange(){
  pictures.forEach((p,i)=>{
    const host=compact.matches?scenes[i].querySelector('.mobile-art'):$('.paintings')
    if(p.parentNode!==host)host.append(p)
  })
  picture=-1
}
function chooseScene(i){
  if(i===picture)return
  picture=i
  pictures.forEach((p,j)=>{
    p.classList.toggle('active',i===j||compact.matches)
    p.inert=i!==j&&!compact.matches
  })
  $('.art-nav span').textContent='0'+(i+1)+' / 03'
}
all('.art-nav button').forEach((b,i)=>b.onclick=()=>{
  const scene=scenes[(picture+(i?1:2))%3]
  scene.scrollIntoView({block:'center',behavior:motion.matches?'instant':'smooth'})
})
const reelObserver=new IntersectionObserver(entries=>{
  for(const {target,intersectionRatio} of entries){
    if(intersectionRatio<.35)continue
    reelObserver.unobserve(target)
    if(!motion.matches)target.classList.add('is-rolling')
  }
},{threshold:.35})
all('.stat').forEach(stat=>reelObserver.observe(stat))
let ticking=false,sceneMeasureRaf=0,sceneTops=[]
function measureScenes(){
  sceneMeasureRaf=0
  const y=scrollY
  sceneTops=scenes.map(s=>s.getBoundingClientRect().top+y)
  frame()
}
function frame(){
  ticking=false
  const focusY=scrollY+innerHeight/2+36
  chooseScene(sceneTops.reduce((i,top,j)=>top<=focusY?j:i,0))
}
function request(){if(!ticking){ticking=true;requestAnimationFrame(frame)}}
function requestMeasure(){if(!sceneMeasureRaf)sceneMeasureRaf=requestAnimationFrame(measureScenes)}
arrange();measureScenes()
compact.addEventListener('change',()=>{arrange();requestMeasure()})
addEventListener('scroll',request,{passive:true})
addEventListener('resize',requestMeasure)
addEventListener('load',measureScenes)
if(window.ResizeObserver){
  const grid=$('.story-grid')
  if(grid)new ResizeObserver(requestMeasure).observe(grid)
}

})();
// --- glider.js ---
;(()=>{
// T-Glider follows the whitespace in document coordinates. Only the projection is fixed.
const layer=document.querySelector('.glider-layer')
if(!layer)return
const badge=layer.querySelector('#t-glider'), canvas=layer.querySelector('canvas')
const enabled=matchMedia('(min-width:1024px) and (prefers-reduced-motion:no-preference)')
const clamp=x=>Math.min(1,Math.max(0,x))
const smooth=x=>x*x*(3-2*x)
const box=selector=>{
  const {top,bottom,left,right}=document.querySelector(selector).getBoundingClientRect()
  return {top:top+scrollY,bottom:bottom+scrollY,left,right}
}
const PALETTE=Array.from({length:101},(_,p)=>{
  const l=p/100
  return 'rgb('+[10,11,13].map(n=>Math.round(n+(255-n)*l)).join(',')+')'
})
let keys, night, fade, ctx, raf=0, measureRaf=0, last=0, position=0, tail=[], painted=false, lastLightPct=-1, lastResting=null, lastCw=0, lastCh=0
function measure(){
  measureRaf=0
  if(!enabled.matches)return
  const h=innerHeight, w=document.documentElement.clientWidth, mid=w/2
  const hero=box('.peer-stage'), heading=box('.story-head h2'), intro=box('.story-head p')
  const first=box('#scene-0>div'), chat=box('#scene-1>div'), events=box('#scene-2>div')
  const grid=box('.story-grid'), easel=box('.easel'), matrix=box('.matrix'), tools=box('.shelf h2')
  const decade=box('.decade h2'), stats=box('.stats'), partners=box('.partners>div'), invite=box('.invitation h2')
  night=box('.theatre')
  fade=box('.fade-out')
  const edge=grid.left/2, right=w-edge, aisle=(first.right+easel.left)/2
  const drift=Math.min(26,edge-28)
  const end=document.documentElement.scrollHeight-h
  keys=[]
  // Each key names both a spot on the page and when it should pass through the viewport.
  function key(x,y,view=.55){
    keys.push({x,y,s:y-view*h})
  }
  function sweep(from,to,top,bottom,span=.28){
    key(from,top+33,.57+span/2)
    key(to,bottom-33,.57-span/2)
  }
  keys.push({x:mid,y:Math.max(hero.bottom+38,h-56),s:0})
  key(right,heading.top-38,.72)
  sweep(right,edge,intro.bottom,Math.min(grid.top+50,first.top),.32)
  key(edge+drift,(first.top+first.bottom)/2,.42)
  sweep(edge,aisle,first.bottom,chat.top)
  key(aisle,(chat.top+chat.bottom)/2,.44)
  sweep(aisle,edge,chat.bottom,events.top)
  key(edge+drift,(events.top+events.bottom)/2,.46)
  sweep(edge,right,grid.bottom,night.top,.36)
  key(right-drift,night.top+100,.47)
  key(right+drift,box('.cast').bottom,.60)
  key(right-drift,matrix.top,.52)
  sweep(right,edge,matrix.bottom,tools.top,.36)
  key(edge+drift,box('.shelf-grid').bottom,.45)
  key(edge-drift,fade.top,.60)
  key(edge+drift,fade.bottom,.53)
  sweep(edge,right,decade.bottom,stats.top,.36)
  key(right,stats.bottom,.36)
  key(right-drift,box('.timeline').bottom,.62)
  key(right+drift,partners.top,.5)
  // Turn below the last row of logos, then descend vertically to the invitation.
  const land=invite.top-58
  const turn=partners.bottom+96
  const landingHeight=Math.min(h*.43,340)
  const arrival=Math.min(end,land-landingHeight)
  const approach=Math.min(arrival-250,partners.bottom-h*.65)
  keys.push({x:right,y:partners.bottom+34,s:approach},
    {x:mid,y:turn,s:arrival-126},{x:mid,y:land,s:arrival})
  // Keep the final approach clear of the mast when the footer uses more of a short viewport.
  const mastClearance=document.querySelector('#mast').getBoundingClientRect().bottom+32
  if(land-end<mastClearance){
    const edgeScroll=arrival+Math.min(104,(land-arrival-mastClearance)*.62)
    const rest=Math.min(box('#foot').top-30,end+landingHeight)
    keys.push({x:right,y:land,s:edgeScroll},{x:right,y:rest,s:end})
  }
  for(let i=1;i<keys.length;i++)keys[i].s=Math.max(keys[i-1].s+1,keys[i].s)
  const scale=Math.min(devicePixelRatio,2)
  const cw=Math.round(w*scale), ch=Math.round(h*scale)
  const widthChanged=!ctx||cw!==lastCw
  if(!ctx||cw!==lastCw||ch!==lastCh){
    lastCw=cw;lastCh=ch
    canvas.width=cw
    canvas.height=ch
    ctx=canvas.getContext('2d')
    ctx.setTransform(scale,0,0,scale,0,0)
    painted=false
  }
  if(widthChanged){tail=[];position=scrollY}
  queue()
}
function point(s){
  let j=1
  while(j<keys.length-1&&keys[j].s<s)j++
  const a=keys[j-1],b=keys[j],t=clamp((s-a.s)/(b.s-a.s))
  // Cubic Bezier segments with vertical tangents. Wide crossings bend into each gutter.
  const bend=Math.abs(b.x-a.x)>160 ? .86 : 1/3
  const u=3*(1-t)*t*((1-t)*bend+t*(1-bend))+t*t*t
  return {x:a.x+(b.x-a.x)*smooth(t),y:a.y+(b.y-a.y)*u}
}
function polarity(y){
  return smooth(clamp((y-night.top+24)/48))*smooth(clamp((fade.top+(fade.bottom-fade.top)*.54-y)/64+.5))
}
function drawTrail(time){
  // Keep a short motion history. Resampling by distance keeps dots evenly spaced at any frame rate.
  while(tail.length>1&&time-tail[0].time>460)tail.shift()
  if(painted)ctx.clearRect(0,0,canvas.width,canvas.height)
  painted=false
  if(tail.length<2)return
  let distance=0,next=25,lastFillIdx=-1
  for(let i=tail.length-1;i>0&&next<345;i--){
    const a=tail[i],b=tail[i-1], dx=b.x-a.x,dy=b.y-a.y, length=Math.hypot(dx,dy)
    if(!length)continue
    for(;next<=distance+length&&next<345;next+=7){
      const k=(next-distance)/length
      const x=a.x+dx*k,y=a.y+dy*k,age=time-a.time+(a.time-b.time)*k
      const energy=(1-smooth(clamp(age/460)))*(1-next/360)
      if(y-scrollY<94||y-scrollY>innerHeight+20||energy<.025)continue
      const fillIdx=Math.round(polarity(y)*100)
      if(fillIdx!==lastFillIdx){lastFillIdx=fillIdx;ctx.fillStyle=PALETTE[fillIdx]}
      for(let row=-2;row<=2;row++){
        const weight=1-Math.abs(row)*.22
        const offset=row*(5+3*(1-energy))
        ctx.globalAlpha=energy*weight*.84
        ctx.beginPath()
        ctx.arc(x-dy/length*offset,y-scrollY+dx/length*offset,2.35*weight*Math.sqrt(energy),0,Math.PI*2)
        ctx.fill()
      }
      painted=true
    }
    distance+=length
  }
  ctx.globalAlpha=1
}
function frame(time){
  raf=0
  const dt=Math.min(65,Math.max(1,time-last));last=time
  const before=position
  const delta=scrollY-position
  // Ease out the lag as we return to the hero, before the viewport edge catches the badge.
  const lag=Math.min(innerHeight*.11,scrollY*.68+12)
  position=scrollY-Math.sign(delta)*Math.min(lag,Math.abs(delta)*Math.exp(-dt/80))
  if(Math.abs(scrollY-position)<.1)position=scrollY
  const p=point(position)
  const rest=1-clamp(position/95)
  const top=p.y-scrollY
  const lightPct=Math.round(polarity(p.y)*100)
  badge.style.transform='translate3d('+(p.x-20)+'px,'+(top-20)+'px,0)'
  if(lightPct!==lastLightPct){
    lastLightPct=lightPct
    badge.style.setProperty('--stone','color-mix(in srgb,#0a0b0d,white '+lightPct+'%)')
    badge.style.setProperty('--glyph','color-mix(in srgb,white,#0a0b0d '+lightPct+'%)')
  }
  // Follow the actual curve between frames even when the wheel delivers a large delta.
  if(Math.abs(position-before)>innerHeight*.65)tail=[]
  else if(position!==before){
    const steps=Math.ceil(Math.abs(position-before)/4)
    for(let i=1;i<=steps;i++)tail.push({...point(before+(position-before)*i/steps),time:time-dt*(1-i/steps)})
  }
  drawTrail(time)
  const moving=position!==scrollY||tail.length>1
  const isResting=rest>.05&&!moving
  if(isResting!==lastResting){
    lastResting=isResting
    badge.classList.toggle('resting',isResting)
  }
  if(moving)queue()
}
function queue(){if(!raf&&enabled.matches)raf=requestAnimationFrame(frame)}
function scheduleMeasure(){if(!measureRaf&&enabled.matches)measureRaf=requestAnimationFrame(measure)}
const observer=new ResizeObserver(scheduleMeasure)
function toggle(){
  layer.hidden=!enabled.matches
  cancelAnimationFrame(raf);raf=0
  cancelAnimationFrame(measureRaf);measureRaf=0
  observer.disconnect()
  if(enabled.matches){
    observer.observe(document.querySelector('main'))
    observer.observe(document.querySelector('#foot'))
    measure()
  }else{
    canvas.width=canvas.height=0;lastCw=lastCh=0;lastLightPct=-1
    tail=[]
  }
}
enabled.addEventListener('change',toggle)
addEventListener('resize',scheduleMeasure)
addEventListener('pageshow',measure)
addEventListener('scroll',queue,{passive:true})
toggle()

})();