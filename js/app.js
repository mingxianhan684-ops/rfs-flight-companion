// ============================================================
//  app.js — Main Controller
//  Ties together: auth, map, planner, weather, live, chat
// ============================================================
import { sb }                        from './supabase.js'
import { signUp, signIn, signOut,
         getProfile, updateProfile,
         onAuthChange }              from './auth.js'
import { initMap, upsertFlight,
         removeFlight, drawPlannedRoute,
         flyTo }                     from './map.js'
import { getBothMetar, assessRisk,
         renderWeather }             from './weather.js'
import { planRoute, calcFuel,
         routeString, haversineNm }  from './planner.js'
import { startBroadcast, stopBroadcast,
         bootstrapLiveMap }          from './live.js'
import { loadHistory, sendMessage,
         subscribe, renderMsg }      from './chat.js'

// ── i18n ──────────────────────────────────────────
let LANG  = navigator.language.startsWith('zh') ? 'zh' : 'en'
let STR   = {}

async function loadLang(lang) {
  const r = await fetch(`locales/${lang}.json`)
  STR = await r.json()
  LANG = lang
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const k = el.dataset.i18n
    if (STR[k]) el.textContent = STR[k]
  })
  document.querySelectorAll('[data-i18n-ph]').forEach(el => {
    const k = el.dataset.i18nPh
    if (STR[k]) el.placeholder = STR[k]
  })
}
const t = k => STR[k] || k

// ── State ──────────────────────────────────────────
const State = {
  user:        null,
  profile:     null,
  currentPlan: null,
  activeFlight:null,
  wxTimer:     null,
  chatUnsub:   null
}

// ── Boot ───────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  await loadLang(LANG)
  startClock()
  initMap('map')
  bootstrapLiveMap(onLiveUpdate)
  renderPopular('CN')
  bindAll()

  onAuthChange(async session => {
    State.user = session?.user ?? null
    State.profile = State.user ? await getProfile() : null
    refreshAuthUI()
    if (State.user) loadMyFlights()
  })
})

// ── UTC Clock ──────────────────────────────────────
function startClock() {
  const el = document.getElementById('utcClock')
  const tick = () => {
    const n = new Date()
    el.textContent = `UTC ${pad(n.getUTCHours())}:${pad(n.getUTCMinutes())}:${pad(n.getUTCSeconds())}`
  }
  tick(); setInterval(tick, 1000)
}

// ── Page navigation ───────────────────────────────
function goPage(id) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'))
  document.getElementById(`page-${id}`).classList.add('active')
  document.querySelectorAll('.nav-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === id)
  })
  if (id === 'chat') initChat()
}

// ── Bind all events ────────────────────────────────
function bindAll() {

  // Nav
  document.querySelectorAll('.nav-btn').forEach(btn =>
    btn.addEventListener('click', () => goPage(btn.dataset.tab)))

  // Lang toggle
  document.getElementById('langBtn').addEventListener('click', async () => {
    await loadLang(LANG === 'zh' ? 'en' : 'zh')
    document.getElementById('langBtn').textContent = LANG === 'zh' ? 'EN' : '中文'
  })

  // Auth modal open
  document.getElementById('authTopBtn').addEventListener('click', () => {
    if (State.user) { goPage('me'); return }
    openAuthModal()
  })

  // Auth modal close (click backdrop)
  document.getElementById('authModal').addEventListener('click', e => {
    if (e.target === e.currentTarget) closeAuthModal()
  })

  // Auth form toggle
  document.getElementById('authToggle').addEventListener('click', toggleAuthMode)

  // Auth submit
  document.getElementById('authSubmitBtn').addEventListener('click', handleAuth)

  // Planner
  document.getElementById('swapBtn').addEventListener('click', swapAirports)
  document.getElementById('planBtn').addEventListener('click', onPlanClick)
  document.getElementById('clearPlanBtn').addEventListener('click', clearPlan)
  document.getElementById('departBtn').addEventListener('click', onDepart)
  document.getElementById('arriveBtn').addEventListener('click', onArrive)
  document.getElementById('copyBriefBtn').addEventListener('click', copyBrief)

  // Input auto-uppercase
  ;['depInput','arrInput'].forEach(id => {
    const el = document.getElementById(id)
    el.addEventListener('input', e => { e.target.value = e.target.value.toUpperCase() })
    el.addEventListener('keydown', e => { if(e.key==='Enter') onPlanClick() })
  })

  // Popular route tabs
  document.querySelectorAll('.tab-btn').forEach(btn =>
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'))
      btn.classList.add('active')
      renderPopular(btn.dataset.region)
    }))

  // Search
  document.getElementById('searchBtn').addEventListener('click', doSearch)
  document.getElementById('searchInput').addEventListener('keydown', e => {
    if(e.key==='Enter') doSearch()
  })
  document.getElementById('searchInput').addEventListener('input', e => {
    if(!e.target.value.trim()) closeSearchResults()
  })

  // Chat
  document.getElementById('chatSendBtn').addEventListener('click', onChatSend)
  document.getElementById('chatText').addEventListener('keydown', e => {
    if(e.key==='Enter' && !e.shiftKey){ e.preventDefault(); onChatSend() }
  })

  // Me page
  document.getElementById('signOutBtn').addEventListener('click', async () => {
    stopBroadcast()
    await signOut()
  })
  document.getElementById('saveCallsignBtn').addEventListener('click', async () => {
    const cs = document.getElementById('callsignInput').value.trim().toUpperCase()
    if(!cs) return
    await updateProfile({ callsign: cs })
    State.profile = await getProfile()
    refreshAuthUI()
    showToast(t('saved') || 'Saved ✓')
  })
}

// ── Auth ────────────────────────────────────────────
let authMode = 'login'   // 'login' | 'register'

function openAuthModal() {
  authMode = 'login'
  updateAuthForm()
  document.getElementById('authModal').classList.add('open')
}
function closeAuthModal() {
  document.getElementById('authModal').classList.remove('open')
  document.getElementById('authErr').textContent = ''
}
function toggleAuthMode() {
  authMode = authMode === 'login' ? 'register' : 'login'
  updateAuthForm()
}
function updateAuthForm() {
  const isReg = authMode === 'register'
  document.getElementById('authTitle').textContent     = t(isReg ? 'register_title' : 'login_title')
  document.getElementById('authSubmitBtn').textContent = t(isReg ? 'btn_register' : 'btn_login')
  document.getElementById('authToggle').textContent    = isReg
    ? (LANG==='zh' ? '已有账号？登录' : 'Already have an account? Sign in')
    : (LANG==='zh' ? '没有账号？注册' : "Don't have an account? Register")
  document.getElementById('nameRow').style.display = isReg ? 'block' : 'none'
  document.getElementById('authErr').textContent = ''
}
async function handleAuth() {
  const email = document.getElementById('authEmail').value.trim()
  const pass  = document.getElementById('authPass').value
  const name  = document.getElementById('authName').value.trim()
  const errEl = document.getElementById('authErr')
  if(!email || !pass) { errEl.textContent = LANG==='zh' ? '请填写邮箱和密码' : 'Email and password required'; return }
  document.getElementById('authSubmitBtn').textContent = '…'
  try {
    if(authMode === 'register') {
      if(!name) { errEl.textContent = LANG==='zh'?'请填写名称':'Name required'; return }
      await signUp(email, pass, name)
      errEl.style.color = 'var(--green)'
      errEl.textContent = LANG==='zh' ? '注册成功！请查看邮箱验证链接' : 'Registered! Check your email to confirm.'
    } else {
      await signIn(email, pass)
      closeAuthModal()
    }
  } catch(e) {
    errEl.style.color = 'var(--red)'
    errEl.textContent = e.message
  } finally {
    updateAuthForm()
  }
}
function refreshAuthUI() {
  const btn = document.getElementById('authTopBtn')
  if(State.profile) {
    btn.textContent = State.profile.display_name.slice(0,10)
    // Me page
    document.getElementById('profileName').textContent  = State.profile.display_name
    document.getElementById('profileCall').textContent  = State.profile.callsign || '—'
    document.getElementById('profileTier').textContent  = State.profile.tier === 'pro' ? '⭐ Airline Pro' : 'Standard Free'
    document.getElementById('profileTier').className    = `ptier ${State.profile.tier}`
    document.getElementById('callsignInput').value      = State.profile.callsign || ''
    document.getElementById('avatarEmoji').textContent  = State.profile.display_name[0].toUpperCase()
  } else {
    btn.textContent = t('btn_login') || 'Sign In'
  }
}

// ── Planner ────────────────────────────────────────
async function onPlanClick() {
  const dep = document.getElementById('depInput').value.trim().toUpperCase()
  const arr = document.getElementById('arrInput').value.trim().toUpperCase()
  const fl  = parseInt(document.getElementById('cruiseFL').value)
  const ac  = document.getElementById('aircraftType').value
  if(dep.length < 3 || arr.length < 3) { showToast(LANG==='zh'?'请输入有效的ICAO代码':'Enter valid ICAO codes'); return }
  if(dep === arr) { showToast(LANG==='zh'?'出发和到达不能相同':'Dep and Arr cannot be the same'); return }

  setBusy(true)
  hideSection('planResults')
  showBanner('info','🔄', LANG==='zh' ? `正在规划 ${dep} → ${arr}…` : `Planning ${dep} → ${arr}…`)

  try {
    const [plan, { dep:depWx, arr:arrWx }] = await Promise.all([
      planRoute(dep, arr),
      getBothMetar(dep, arr)
    ])

    State.currentPlan = { plan, dep, arr, fl, ac, depWx, arrWx }

    const nodes   = plan.route?.nodes || []
    const totalNm = nodes.length >= 2
      ? nodes.reduce((s,n,i) => i===0 ? 0 : s + haversineNm(nodes[i-1], n), 0)
      : plan.distance || 0
    const fuel    = calcFuel(totalNm, ac, fl)
    const rs      = routeString(nodes, dep, arr)

    // Map
    drawPlannedRoute(nodes)

    // Info grid
    document.getElementById('infoGrid').innerHTML = `
      <div class="info-item"><div class="info-label">🛫 ${t('dep_label')||'Departure'}</div><div class="info-value blue">${dep}</div></div>
      <div class="info-item"><div class="info-label">🛬 ${t('arr_label')||'Arrival'}</div><div class="info-value blue">${arr}</div></div>
      <div class="info-item"><div class="info-label">📏 Distance</div><div class="info-value">${fuel.distance.toLocaleString()} NM</div></div>
      <div class="info-item"><div class="info-label">⏱ Time</div><div class="info-value green">${fuel.time}</div></div>
      <div class="info-item"><div class="info-label">✈️ Aircraft</div><div class="info-value">${fuel.aircraft}</div></div>
      <div class="info-item"><div class="info-label">🏔 Cruise</div><div class="info-value yellow">FL${fuel.fl}</div></div>
      <div class="info-item"><div class="info-label">⛽ Trip Fuel</div><div class="info-value">${fuel.trip.toLocaleString()} kg</div></div>
      <div class="info-item"><div class="info-label">⛽ Total Fuel</div><div class="info-value orange">${fuel.total.toLocaleString()} kg</div></div>
      <div class="info-item"><div class="info-label">👥 Pax</div><div class="info-value">${fuel.pax}</div></div>
      <div class="info-item"><div class="info-label">🚀 Speed</div><div class="info-value">${fuel.speed} kts</div></div>
      <div class="info-item full">
        <div class="info-label">📋 Route String ${plan._source === 'flightplandb' ? '✅ Real Route' : '📐 Great Circle'}</div>
        <div class="info-value">${rs}</div>
      </div>
    `

    // Weather
    renderWeather(depWx,'dep'); renderWeather(arrWx,'arr')
    const risk = assessRisk(depWx, arrWx)
    showBanner(risk.cls, risk.icon, risk.msg)

    // Waypoints table
    renderWptTable(nodes)

    // Briefing
    renderBriefing(dep, arr, fuel, rs, risk, nodes, depWx, arrWx)

    // Show results
    showSection('planResults')

    // Auto-refresh weather every 5 min
    clearInterval(State.wxTimer)
    State.wxTimer = setInterval(async () => {
      const { dep:dw, arr:aw } = await getBothMetar(dep, arr)
      renderWeather(dw,'dep'); renderWeather(aw,'arr')
      const r2 = assessRisk(dw,aw)
      showBanner(r2.cls,r2.icon,r2.msg)
    }, 300_000)

  } catch(e) {
    showBanner('danger','🔴', e.message)
  } finally {
    setBusy(false)
  }
}

function swapAirports() {
  const d = document.getElementById('depInput'), a = document.getElementById('arrInput')
  ;[d.value, a.value] = [a.value, d.value]
}

function clearPlan() {
  State.currentPlan = null; State.activeFlight = null
  clearInterval(State.wxTimer)
  stopBroadcast()
  hideSection('planResults')
  document.getElementById('depInput').value = ''
  document.getElementById('arrInput').value = ''
  document.getElementById('weatherBanner').style.display = 'none'
  document.getElementById('flightActionBar').classList.remove('show')
}

async function onDepart() {
  if(!State.user) { openAuthModal(); return }
  if(!State.currentPlan) return
  const { plan, dep, arr, fl, ac, depWx, arrWx } = State.currentPlan
  const nodes = plan.route?.nodes || []

  // Save to DB
  const { data: flight, error } = await sb.from('flights').insert({
    user_id:      State.user.id,
    callsign:     State.profile?.callsign || State.profile?.display_name || 'RFS001',
    registration: document.getElementById('regInput')?.value || 'N/A',
    dep_icao:     dep,
    arr_icao:     arr,
    route_string: routeString(nodes,dep,arr),
    cruise_fl:    fl,
    pax:          calcFuel(plan.distance||100, ac, fl).pax,
    status:       'active',
    dep_time:     new Date().toISOString(),
    is_public:    true,
    route_geojson: {
      type:'LineString',
      coordinates: nodes.filter(n=>n.lat!=null).map(n=>[n.lon,n.lat])
    }
  }).select().single()

  if(error) { showToast('Error: '+error.message); return }

  State.activeFlight = flight
  startBroadcast(flight, nodes)
  document.getElementById('departBtn').style.display = 'none'
  document.getElementById('arriveBtn').style.display = 'flex'
  showToast(LANG==='zh' ? '起飞成功 ✈️ 已出现在全球地图上' : 'Departed ✈️ — Live on the global map!')
  loadMyFlights()
}

async function onArrive() {
  if(!State.activeFlight) return
  stopBroadcast()
  await sb.from('flights').update({
    status:'completed',
    arr_time: new Date().toISOString()
  }).eq('id', State.activeFlight.id)
  removeFlight(State.activeFlight.id)
  State.activeFlight = null
  document.getElementById('arriveBtn').style.display = 'none'
  document.getElementById('departBtn').style.display = 'flex'
  showToast(LANG==='zh' ? '已落地 🛬 飞行完成' : 'Landed 🛬 — Flight complete!')
  loadMyFlights()
}

// ── Render helpers ─────────────────────────────────
function renderWptTable(nodes) {
  const tbody = document.getElementById('wptBody')
  tbody.innerHTML = nodes.map((n,i)=>`
    <tr>
      <td>${i+1}</td>
      <td><span class="wpt-ident">${n.ident||'—'}</span></td>
      <td><span class="wpt-type ${n.type||'FIX'}">${n.type||'FIX'}</span></td>
      <td>${n.lat!=null?n.lat.toFixed(4)+'°':'—'}</td>
      <td>${n.lon!=null?n.lon.toFixed(4)+'°':'—'}</td>
      <td>${n.alt?n.alt.toLocaleString()+' ft':'—'}</td>
    </tr>`).join('')
  document.getElementById('wptCount').textContent = nodes.length
}

function renderBriefing(dep,arr,fuel,rs,risk,nodes,depWx,arrWx) {
  const utc = new Date().toUTCString()
  document.getElementById('briefPre').textContent = `
╔══════════════════════════════════════════╗
║       RFS FLIGHT COMPANION — BRIEFING    ║
╚══════════════════════════════════════════╝

Generated : ${utc}

─── FLIGHT ─────────────────────────────────
Departure : ${dep}
Arrival   : ${arr}
Aircraft  : ${fuel.aircraft}
Cruise    : FL${fuel.fl} / ${fuel.speed} kts

─── PERFORMANCE ────────────────────────────
Distance  : ${fuel.distance.toLocaleString()} NM
Est. Time : ${fuel.time}
Passengers: ${fuel.pax}

─── FUEL (kg) ──────────────────────────────
Trip      : ${fuel.trip.toLocaleString()}
Cont (5%) : ${fuel.cont.toLocaleString()}
Alternate : ${fuel.altn.toLocaleString()}
Reserve   : ${fuel.resv.toLocaleString()}
TOTAL     : ${fuel.total.toLocaleString()}

─── ROUTE ──────────────────────────────────
${rs}

─── DEPARTURE WX ───────────────────────────
${depWx?.rawOb || 'N/A'}

─── ARRIVAL WX ─────────────────────────────
${arrWx?.rawOb || 'N/A'}

─── RISK ASSESSMENT ────────────────────────
${risk.icon} ${risk.msg}

─── WAYPOINTS (first 15) ───────────────────
${nodes.slice(0,15).map((n,i)=>`  ${String(i+1).padStart(3,' ')}. ${(n.ident||'???').padEnd(6)} [${n.type||'FIX'}]`).join('\n')}
${nodes.length>15?`  ... and ${nodes.length-15} more`:''}

─── PILOT CHECKLIST ────────────────────────
☐ DEP weather checked
☐ ARR weather checked
☐ Fuel sufficient
☐ Route clear
☐ Alternate nominated

══════════════════════════════════════════
   RFS Flight Companion | Simulation Only
══════════════════════════════════════════`.trim()
}

function copyBrief() {
  const text = document.getElementById('briefPre').textContent
  navigator.clipboard?.writeText(text).then(()=>showToast('Copied ✓'))
}

// ── Popular routes ─────────────────────────────────
const POPULAR = {
  CN:[
    {dep:'ZBAA',arr:'ZGGG',name:'Beijing → Guangzhou',dist:1067},
    {dep:'ZBAA',arr:'ZSPD',name:'Beijing → Shanghai',dist:668},
    {dep:'ZSPD',arr:'VHHH',name:'Shanghai → Hong Kong',dist:673},
    {dep:'ZGGG',arr:'ZSPD',name:'Guangzhou → Shanghai',dist:740},
    {dep:'ZBAA',arr:'ZUCK',name:'Beijing → Chongqing',dist:946},
    {dep:'ZSPD',arr:'ZBAA',name:'Shanghai → Beijing',dist:668},
  ],
  ASIA:[
    {dep:'VHHH',arr:'RJTT',name:'Hong Kong → Tokyo',dist:1810},
    {dep:'ZBAA',arr:'RCTP',name:'Beijing → Taipei',dist:965},
    {dep:'ZGGG',arr:'WSSS',name:'Guangzhou → Singapore',dist:1570},
    {dep:'VHHH',arr:'WSSS',name:'Hong Kong → Singapore',dist:1476},
    {dep:'ZBAA',arr:'RKSI',name:'Beijing → Seoul',dist:579},
    {dep:'ZSPD',arr:'RJBB',name:'Shanghai → Osaka',dist:1032},
  ],
  INT:[
    {dep:'ZBAA',arr:'KJFK',name:'Beijing → New York',dist:6837},
    {dep:'VHHH',arr:'EGLL',name:'Hong Kong → London',dist:5986},
    {dep:'ZGGG',arr:'KLAX',name:'Guangzhou → Los Angeles',dist:6484},
    {dep:'ZSPD',arr:'EDDF',name:'Shanghai → Frankfurt',dist:5208},
    {dep:'VHHH',arr:'YSSY',name:'Hong Kong → Sydney',dist:4580},
    {dep:'ZBAA',arr:'OMDB',name:'Beijing → Dubai',dist:3630},
  ]
}

function renderPopular(region) {
  const grid = document.getElementById('popGrid')
  grid.innerHTML = (POPULAR[region]||[]).map(r=>`
    <div class="pop-item" onclick="pickRoute('${r.dep}','${r.arr}')">
      <div class="pop-route">${r.dep} → ${r.arr}</div>
      <div class="pop-name">${r.name}</div>
      <div class="pop-dist">~${r.dist.toLocaleString()} NM</div>
    </div>`).join('')
}

window.pickRoute = (dep, arr) => {
  document.getElementById('depInput').value = dep
  document.getElementById('arrInput').value = arr
  goPage('plan')
  onPlanClick()
}

// ── Search ─────────────────────────────────────────
async function doSearch() {
  const q = document.getElementById('searchInput').value.trim().toUpperCase()
  if(!q) return

  const [wpts, flights] = await Promise.all([
    sb.from('waypoints').select('ident,name,wtype,lat,lon')
      .or(`ident.ilike.%${q}%,name.ilike.%${q}%`).limit(6),
    sb.from('flights').select('id,callsign,registration,dep_icao,arr_icao')
      .eq('status','active')
      .or(`callsign.ilike.%${q}%,registration.ilike.%${q}%`).limit(4)
  ])

  const all = [
    ...(flights.data||[]).map(f=>({
      ident:f.callsign, name:`${f.dep_icao}→${f.arr_icao} | ${f.registration||''}`,
      wtype:'FLT', lat:null, lon:null, id:f.id
    })),
    ...(wpts.data||[])
  ]

  renderSearchResults(all)
}

function renderSearchResults(items) {
  const box = document.getElementById('searchResults')
  if(!items.length) { box.innerHTML='<div class="search-item"><span class="search-name">No results</span></div>'; box.classList.add('open'); return }
  box.innerHTML = items.map(it=>`
    <div class="search-item" onclick="onSearchPick(${JSON.stringify(it).replace(/"/g,'&quot;')})">
      <span class="search-ident">${it.ident}</span>
      <span class="search-name">${it.name||''}</span>
      <span class="search-type ${it.wtype||'FIX'}">${it.wtype||'FIX'}</span>
    </div>`).join('')
  box.classList.add('open')
}

window.onSearchPick = it => {
  closeSearchResults()
  if(it.lat != null) flyTo(it.lat, it.lon)
  document.getElementById('searchInput').value = ''
}

function closeSearchResults() {
  document.getElementById('searchResults').classList.remove('open')
}

// ── Live map feed ──────────────────────────────────
let _flightCount = 0
function onLiveUpdate(data) {
  if(data.status === 'completed') { removeFlight(data.id); _flightCount = Math.max(0,_flightCount-1) }
  else { upsertFlight(data); _flightCount++ }
  document.getElementById('flightCount').textContent =
    LANG==='zh' ? `${_flightCount} 架注册航班在空中` : `${_flightCount} registered flight${_flightCount!==1?'s':''} airborne`
}

// ── Chat ───────────────────────────────────────────
let _chatInit = false
async function initChat() {
  if(_chatInit) return
  _chatInit = true
  const container = document.getElementById('chatMessages')
  const history   = await loadHistory('global')
  history.forEach(m => renderMsg(m, container, m.user_id === State.user?.id))

  State.chatUnsub = subscribe('global', msg => {
    renderMsg(msg, container, msg.user_id === State.user?.id)
  })
}

async function onChatSend() {
  if(!State.user) { openAuthModal(); return }
  const el = document.getElementById('chatText')
  const body = el.value.trim()
  if(!body) return
  el.value = ''
  try { await sendMessage(body, 'global') }
  catch(e) { showToast(e.message) }
}

// ── My flights (Me page) ───────────────────────────
async function loadMyFlights() {
  if(!State.user) return
  const { data } = await sb.from('flights')
    .select('id,callsign,dep_icao,arr_icao,status,dep_time,arr_time,cruise_fl')
    .eq('user_id', State.user.id)
    .order('created_at',{ascending:false})
    .limit(20)

  const list = document.getElementById('myFlightsList')
  if(!data?.length) { list.innerHTML = '<div style="color:var(--text3);text-align:center;padding:20px">No flights yet</div>'; return }
  list.innerHTML = data.map(f=>`
    <div class="flight-hist-item">
      <div>
        <div class="fh-route">${f.dep_icao} → ${f.arr_icao}</div>
        <div class="fh-meta">${f.callsign} · FL${f.cruise_fl} · ${f.dep_time ? new Date(f.dep_time).toLocaleDateString() : '—'}</div>
      </div>
      <span class="fh-status ${f.status}">${f.status}</span>
    </div>`).join('')
}

// ── Utilities ──────────────────────────────────────
function setBusy(on) {
  const btn = document.getElementById('planBtn')
  const ldr = document.getElementById('planLoader')
  btn.disabled = on
  btn.textContent = on ? '…' : (t('btn_plan')||'Plan Route')
  ldr.style.display = on ? 'flex' : 'none'
}

function showSection(id) { document.getElementById(id).style.display = 'block' }
function hideSection(id) { document.getElementById(id).style.display = 'none' }

function showBanner(cls, icon, msg) {
  const el = document.getElementById('weatherBanner')
  el.className = `wx-banner ${cls}`
  el.innerHTML = `<span class="wx-banner-icon">${icon}</span><span>${msg}</span>`
  el.style.display = 'flex'
}

let _toastTimer = null
function showToast(msg) {
  let el = document.getElementById('toast')
  if(!el) {
    el = document.createElement('div')
    el.id = 'toast'
    el.style.cssText = 'position:fixed;bottom:80px;left:50%;transform:translateX(-50%);background:#1e293b;color:#f1f5f9;padding:10px 20px;border-radius:20px;font-size:13px;z-index:9999;border:1px solid #2d3f5a;box-shadow:0 4px 16px rgba(0,0,0,.5);transition:opacity .3s;white-space:nowrap'
    document.body.appendChild(el)
  }
  el.textContent = msg
  el.style.opacity = '1'
  clearTimeout(_toastTimer)
  _toastTimer = setTimeout(() => { el.style.opacity = '0' }, 2500)
}

const pad = n => String(n).padStart(2,'0')
