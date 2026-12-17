// ============================================================
//  app.js — 主控制器
//  整合所有模块，处理用户交互
// ============================================================

// ---- 状态 ----
const State = {
  currentPlan: null,
  depWx: null,
  arrWx: null,
  weatherTimer: null
};

// ---- DOM 快捷引用 ----
const $ = id => document.getElementById(id);

// ============================================================
//  初始化
// ============================================================
document.addEventListener('DOMContentLoaded', () => {

  // 启动 UTC 时钟
  updateClock();
  setInterval(updateClock, 1000);

  // 渲染热门航线（默认中国）
  renderPopularRoutes('CN');

  // 绑定所有事件
  bindEvents();

  // 显示欢迎提示
  showBanner('info', '👋', '欢迎！输入 ICAO 代码开始规划你的 RFS 航线');
});

// ============================================================
//  事件绑定
// ============================================================
function bindEvents() {

  // 规划按钮
  $('planBtn').addEventListener('click', onPlanClick);

  // 清除按钮
  $('clearBtn').addEventListener('click', onClearClick);

  // 交换按钮
  $('swapBtn').addEventListener('click', () => {
    const dep = $('depInput').value;
    const arr = $('arrInput').value;
    $('depInput').value = arr;
    $('arrInput').value = dep;
  });

  // 刷新天气
  $('refreshWeatherBtn').addEventListener('click', async () => {
    if (!State.depWx && !State.arrWx) return;
    const dep = $('depInput').value.trim().toUpperCase();
    const arr = $('arrInput').value.trim().toUpperCase();
    await refreshWeather(dep, arr);
  });

  // 复制简报
  $('copyBriefBtn').addEventListener('click', () => {
    const text = $('briefText').textContent;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => {
        $('copyBriefBtn').textContent = '✅ 已复制';
        setTimeout(() => { $('copyBriefBtn').textContent = '📋 复制'; }, 2000);
      });
    }
  });

  // 热门航线标签切换
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      renderPopularRoutes(tab.dataset.region);
    });
  });

  // 输入框自动大写
  ['depInput', 'arrInput'].forEach(id => {
    $(id).addEventListener('input', e => {
      e.target.value = e.target.value.toUpperCase();
    });
    $(id).addEventListener('keydown', e => {
      if (e.key === 'Enter') onPlanClick();
    });
  });

  // 底部导航栏
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      scrollToTab(btn.dataset.tab);
    });
  });
}

// ============================================================
//  主规划流程
// ============================================================
async function onPlanClick() {
  const dep = $('depInput').value.trim().toUpperCase();
  const arr = $('arrInput').value.trim().toUpperCase();
  const fl  = parseInt($('cruiseFL').value);
  const ac  = $('aircraftType').value;

  // 验证
  if (dep.length < 3 || arr.length < 3) {
    showBanner('warning', '⚠️', '请输入有效的 ICAO 代码（4位字母，如 ZBAA）');
    return;
  }
  if (dep === arr) {
    showBanner('warning', '⚠️', '出发地和目的地不能相同');
    return;
  }

  // 显示加载
  $('planBtn').disabled = true;
  $('planBtn').textContent = '⏳ 规划中…';
  $('planLoader').style.display = 'flex';
  $('routeStatus').textContent = '规划中…';
  $('routeStatus').className = 'badge yellow';

  // 隐藏旧结果
  hideResults();
  showBanner('info', '🔄', `正在规划 ${dep} → ${arr} 的航线并获取天气数据…`);

  try {
    // ① 并行执行: 航线规划 + 天气获取
    const [plan, { dep: depWx, arr: arrWx }] = await Promise.all([
      RouteService.planRoute(dep, arr, fl),
      WeatherService.getBothMetar(dep, arr)
    ]);

    State.currentPlan = plan;
    State.depWx = depWx;
    State.arrWx = arrWx;

    // ② 获取节点
    const nodes = plan.route?.nodes || [];
    const distNm = plan.distance || RouteService._haversine(
      nodes[0]?.lat || 0, nodes[0]?.lon || 0,
      nodes[nodes.length-1]?.lat || 0,
      nodes[nodes.length-1]?.lon || 0
    );

    // ③ 计算油耗
    const fuelData = RouteService.calcFuel(distNm, ac, fl);

    // ④ 航线字串
    const routeStr = RouteService.buildRouteString(nodes, dep, arr, fl);

    // ⑤ 渲染地图
    $('mapCard').style.display = 'block';
    MapService.init();
    MapService.drawRoute(nodes);

    // ⑥ 渲染航线信息
    renderInfo(dep, arr, fuelData, routeStr, plan._source);

    // ⑦ 渲染天气
    $('weatherCard').style.display = 'block';
    WeatherService.renderWeather(depWx, 'dep');
    WeatherService.renderWeather(arrWx, 'arr');

    // ⑧ 评估风险
    const risk = WeatherService.assessRisk(depWx, arrWx);
    showBanner(risk.cssClass, risk.icon, risk.msg);

    // ⑨ 渲染航路点列表
    renderWaypointTable(nodes);

    // ⑩ 生成飞行简报
    renderBriefing(dep, arr, fuelData, routeStr, risk, nodes, depWx, arrWx);

    // ⑪ 更新状态
    $('routeStatus').textContent = '已规划';
    $('routeStatus').className = 'badge green';

    // ⑫ 启动天气自动刷新（每 5 分钟）
    clearInterval(State.weatherTimer);
    State.weatherTimer = setInterval(() => refreshWeather(dep, arr), 300000);

  } catch (err) {
    console.error('规划失败:', err);
    showBanner('danger', '🔴', `规划出错: ${err.message}`);
    $('routeStatus').textContent = '错误';
    $('routeStatus').className = 'badge red';
  } finally {
    $('planBtn').disabled = false;
    $('planBtn').textContent = '🔍 规划航线';
    $('planLoader').style.display = 'none';
  }
}

// ============================================================
//  渲染函数
// ============================================================

function renderInfo(dep, arr, fuel, routeStr, source) {
  const sourceTag = source === 'flightplandb'
    ? '✅ 真实社区航线'
    : '📐 大圆航线';

  $('infoGrid').innerHTML = `
    <div class="info-item">
      <div class="info-label">🛫 出发</div>
      <div class="info-value blue">${dep}</div>
    </div>
    <div class="info-item">
      <div class="info-label">🛬 到达</div>
      <div class="info-value blue">${arr}</div>
    </div>
    <div class="info-item">
      <div class="info-label">📏 航程距离</div>
      <div class="info-value">${fuel.distance_nm.toLocaleString()} NM</div>
    </div>
    <div class="info-item">
      <div class="info-label">⏱️ 预计飞行时间</div>
      <div class="info-value green">${fuel.time_str}</div>
    </div>
    <div class="info-item">
      <div class="info-label">✈️ 机型</div>
      <div class="info-value">${fuel.aircraft}</div>
    </div>
    <div class="info-item">
      <div class="info-label">🏔️ 巡航高度</div>
      <div class="info-value yellow">FL${fuel.cruise_fl}</div>
    </div>
    <div class="info-item">
      <div class="info-label">⛽ 航段燃油</div>
      <div class="info-value">${fuel.trip_fuel_kg.toLocaleString()} kg</div>
    </div>
    <div class="info-item">
      <div class="info-label">⛽ 总需燃油</div>
      <div class="info-value orange">${fuel.total_fuel_kg.toLocaleString()} kg</div>
    </div>
    <div class="info-item">
      <div class="info-label">👥 客位数</div>
      <div class="info-value">${fuel.pax} 人</div>
    </div>
    <div class="info-item">
      <div class="info-label">🚀 巡航速度</div>
      <div class="info-value">${fuel.speed_kts} kts</div>
    </div>
    <div class="info-item full">
      <div class="info-label">📋 航线字串 (${sourceTag})</div>
      <div class="info-value">${routeStr}</div>
    </div>
  `;
  $('infoCard').style.display = 'block';
}

function renderWaypointTable(nodes) {
  if (!nodes || nodes.length === 0) return;
  const tbody = $('wptTableBody');
  tbody.innerHTML = '';

  nodes.forEach((node, i) => {
    const lat = node.lat !== undefined ? node.lat.toFixed(4) : '—';
    const lon = node.lon !== undefined ? node.lon.toFixed(4) : '—';
    const alt = node.alt ? `${node.alt.toLocaleString()} ft` : '—';
    const typeClass = node.type || 'FIX';

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${i + 1}</td>
      <td><span class="wpt-ident">${node.ident || '—'}</span></td>
      <td><span class="wpt-type ${typeClass}">${typeClass}</span></td>
      <td>${lat}°</td>
      <td>${lon}°</td>
      <td>${alt}</td>
    `;
    tbody.appendChild(tr);
  });

  $('wptCount').textContent = `${nodes.length} 个点`;
  $('wptCard').style.display = 'block';
}

function renderBriefing(dep, arr, fuel, routeStr, risk, nodes, depWx, arrWx) {
  const now = new Date();
  const utcStr = now.toUTCString().replace('GMT', 'UTC');
  const wptList = nodes.slice(0, 20).map((n, i) =>
    `  ${String(i+1).padStart(3,' ')}. ${(n.ident||'???').padEnd(6,' ')} [${n.type||'FIX'}]`
  ).join('\n');

  const brief = `
╔══════════════════════════════════════════════════════╗
║           RFS FLIGHT COMPANION — 飞行前简报            ║
╚══════════════════════════════════════════════════════╝

生成时间: ${utcStr}

━━━━━━━━━━━━ 航班信息 ━━━━━━━━━━━━
出发机场  : ${dep}
到达机场  : ${arr}
机型      : ${fuel.aircraft}
巡航高度  : FL${fuel.cruise_fl}
巡航速度  : ${fuel.speed_kts} kts

━━━━━━━━━━━━ 航程数据 ━━━━━━━━━━━━
总距离    : ${fuel.distance_nm.toLocaleString()} NM
预计时间  : ${fuel.time_str}
航路点数  : ${nodes.length} 个

━━━━━━━━━━━━ 航线字串 ━━━━━━━━━━━━
${routeStr}

━━━━━━━━━━━━ 燃油计划 ━━━━━━━━━━━━
航段燃油  : ${fuel.trip_fuel_kg.toLocaleString()} kg
应急燃油  : ${fuel.cont_fuel_kg.toLocaleString()} kg (5%)
备降燃油  : ${fuel.altn_fuel_kg.toLocaleString()} kg
最终储备  : ${fuel.resv_fuel_kg.toLocaleString()} kg
总需燃油  : ${fuel.total_fuel_kg.toLocaleString()} kg

━━━━━━━━━━━━ 出发机场天气 ━━━━━━━━
${depWx ? depWx.rawOb || '无数据' : '无法获取'}

━━━━━━━━━━━━ 到达机场天气 ━━━━━━━━
${arrWx ? arrWx.rawOb || '无数据' : '无法获取'}

━━━━━━━━━━━━ 天气风险评估 ━━━━━━━━
${risk.icon} ${risk.msg}

━━━━━━━━━━━━ 主要航路点 ━━━━━━━━━━
${wptList}
${nodes.length > 20 ? `  ... 及其他 ${nodes.length - 20} 个点` : ''}

━━━━━━━━━━━━ 飞行员确认 ━━━━━━━━━━
□ 已检查出发机场天气
□ 已检查到达机场天气
□ 已确认燃油量充足
□ 已确认航线无冲突
□ 已设置备降机场

════════════════════════════════════════
   RFS Flight Companion | 模拟仅供娱乐
════════════════════════════════════════
`.trim();

  $('briefText').textContent = brief;
  $('briefCard').style.display = 'block';
}

// ============================================================
//  天气刷新
// ============================================================
async function refreshWeather(dep, arr) {
  const { dep: depWx, arr: arrWx } = await WeatherService.getBothMetar(dep, arr);
  State.depWx = depWx;
  State.arrWx = arrWx;
  WeatherService.renderWeather(depWx, 'dep');
  WeatherService.renderWeather(arrWx, 'arr');
  const risk = WeatherService.assessRisk(depWx, arrWx);
  showBanner(risk.cssClass, risk.icon, `[${new Date().toUTCString().slice(17,22)} UTC] ${risk.msg}`);
}

// ============================================================
//  热门航线
// ============================================================
function renderPopularRoutes(region) {
  const routes = RouteService.POPULAR_ROUTES[region] || [];
  const grid = $('popularGrid');
  grid.innerHTML = '';

  routes.forEach(r => {
    const item = document.createElement('div');
    item.className = 'popular-item';
    item.innerHTML = `
      <div class="popular-route">${r.dep} → ${r.arr}</div>
      <div class="popular-name">${r.name}</div>
      <div class="popular-name" style="margin-top:4px;color:#3b82f6;">~${r.dist.toLocaleString()} NM</div>
    `;
    item.addEventListener('click', () => {
      $('depInput').value = r.dep;
      $('arrInput').value = r.arr;
      onPlanClick();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    grid.appendChild(item);
  });
}

// ============================================================
//  工具函数
// ============================================================

function showBanner(cssClass, icon, text) {
  const banner = $('weatherBanner');
  banner.className = `weather-banner ${cssClass}`;
  $('bannerIcon').textContent = icon;
  $('bannerText').textContent = text;
  banner.style.display = 'flex';
}

function hideResults() {
  ['mapCard','infoCard','weatherCard','wptCard','briefCard'].forEach(id => {
    $(id).style.display = 'none';
  });
  MapService.reset?.();
}

function onClearClick() {
  $('depInput').value = '';
  $('arrInput').value = '';
  State.currentPlan = null;
  State.depWx = null;
  State.arrWx = null;
  clearInterval(State.weatherTimer);
  hideResults();
  $('routeStatus').textContent = '待规划';
  $('routeStatus').className = 'badge';
  $('weatherBanner').style.display = 'none';
}

function updateClock() {
  const now = new Date();
  const h = String(now.getUTCHours()).padStart(2,'0');
  const m = String(now.getUTCMinutes()).padStart(2,'0');
  const s = String(now.getUTCSeconds()).padStart(2,'0');
  $('utcClock').textContent = `UTC ${h}:${m}:${s}`;
}

function scrollToTab(tab) {
  const map = {
    planner:   'plannerCard',
    weather:   'weatherCard',
    waypoints: 'wptCard',
    briefing:  'briefCard'
  };
  const el = $(map[tab]);
  if (el && el.style.display !== 'none') {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
