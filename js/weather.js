// ============================================================
//  weather.js — 天气数据模块
//  数据源: NOAA Aviation Weather Center (免费、无需Key)
//  API: https://aviationweather.gov/api/data/metar?ids=ZBAA&format=json
// ============================================================

const WeatherService = {

  // API 基础地址
  BASE_URL: 'https://aviationweather.gov/api/data',

  /**
   * 获取 METAR 数据
   * @param {string} icao - 机场 ICAO 代码
   * @returns {Promise<Object|null>}
   */
  async getMetar(icao) {
    if (!icao || icao.length < 3) return null;
    try {
      const url = `${this.BASE_URL}/metar?ids=${icao.toUpperCase()}&format=json&taf=false`;
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      return data && data.length > 0 ? data[0] : null;
    } catch (err) {
      console.warn(`METAR 获取失败 (${icao}):`, err.message);
      return null;
    }
  },

  /**
   * 同时获取两个机场的 METAR
   * @param {string} depIcao - 出发机场
   * @param {string} arrIcao - 到达机场
   * @returns {Promise<{dep, arr}>}
   */
  async getBothMetar(depIcao, arrIcao) {
    const [dep, arr] = await Promise.all([
      this.getMetar(depIcao),
      this.getMetar(arrIcao)
    ]);
    return { dep, arr };
  },

  /**
   * 获取 SIGMET（航路危险天气警告）
   * @returns {Promise<Array>}
   */
  async getSigmet() {
    try {
      const url = `${this.BASE_URL}/airsigmet?format=json`;
      const resp = await fetch(url);
      if (!resp.ok) return [];
      return await resp.json();
    } catch {
      return [];
    }
  },

  /**
   * 解析飞行类别 — 中文标签
   */
  parseFltCat(cat) {
    const map = {
      'VFR':  { label: 'VFR',  desc: '目视飞行', color: 'green'  },
      'MVFR': { label: 'MVFR', desc: '低标准目视', color: 'blue'  },
      'IFR':  { label: 'IFR',  desc: '仪表飞行', color: 'red'    },
      'LIFR': { label: 'LIFR', desc: '低标准仪表', color: 'purple'}
    };
    return map[cat] || { label: cat || '—', desc: '未知', color: 'gray' };
  },

  /**
   * 解析风向为文字方位
   */
  windDirText(deg) {
    if (deg === undefined || deg === null || deg === 'VRB') return '变向';
    const dirs = ['北','东北','东','东南','南','西南','西','西北'];
    return dirs[Math.round(deg / 45) % 8];
  },

  /**
   * 渲染天气到 DOM
   * @param {Object} wx - METAR 数据
   * @param {string} prefix - 'dep' 或 'arr'
   */
  renderWeather(wx, prefix) {
    const icaoEl    = document.getElementById(`${prefix}WxIcao`);
    const metarEl   = document.getElementById(`${prefix}Metar`);
    const detailsEl = document.getElementById(`${prefix}WxDetails`);
    const fltCatEl  = document.getElementById(`${prefix}FltCat`);

    if (!wx) {
      if (icaoEl)    icaoEl.textContent    = prefix === 'dep' ? '出发机场' : '到达机场';
      if (metarEl)   metarEl.textContent   = '⚠️ 无法获取天气数据（机场可能无 METAR 服务）';
      if (detailsEl) detailsEl.innerHTML   = '';
      if (fltCatEl)  fltCatEl.textContent  = '—';
      return;
    }

    const cat = this.parseFltCat(wx.fltCat);
    const windDir  = wx.wdir !== undefined ? wx.wdir : '—';
    const windSpd  = wx.wspd !== undefined ? wx.wspd : '—';
    const windGust = wx.wgst ? `阵风 ${wx.wgst}kt` : '';
    const temp     = wx.temp !== undefined ? `${wx.temp}°C` : '—';
    const dew      = wx.dewp !== undefined ? `${wx.dewp}°C` : '—';
    const vis      = wx.visib !== undefined ? `${wx.visib} SM` : '—';
    const ceil     = wx.ceil ? `${wx.ceil} ft` : '无云 (CAVOK)';
    const altim    = wx.altim !== undefined ? `${wx.altim.toFixed(0)} hPa` : '—';

    if (icaoEl)   icaoEl.textContent  = wx.icaoId || prefix.toUpperCase();
    if (metarEl)  metarEl.textContent = wx.rawOb  || '原始报文不可用';

    if (fltCatEl) {
      fltCatEl.textContent  = cat.label;
      fltCatEl.className    = `flt-cat ${cat.label}`;
    }

    if (detailsEl) {
      detailsEl.innerHTML = `
        <div class="wx-row">
          <span class="wx-key">🌬️ 风向风速</span>
          <span class="wx-val">${windDir}° / ${windSpd}kt ${windGust}</span>
        </div>
        <div class="wx-row">
          <span class="wx-key">👁️ 能见度</span>
          <span class="wx-val">${vis}</span>
        </div>
        <div class="wx-row">
          <span class="wx-key">☁️ 云底高</span>
          <span class="wx-val">${ceil}</span>
        </div>
        <div class="wx-row">
          <span class="wx-key">🌡️ 温/露点</span>
          <span class="wx-val">${temp} / ${dew}</span>
        </div>
        <div class="wx-row">
          <span class="wx-key">📊 气压</span>
          <span class="wx-val">${altim}</span>
        </div>
        <div class="wx-row">
          <span class="wx-key">📂 状态</span>
          <span class="wx-val">${cat.desc}</span>
        </div>
      `;
    }
  },

  /**
   * 综合评估飞行风险
   * @param {Object} depWx - 出发机场天气
   * @param {Object} arrWx - 到达机场天气
   * @returns {Object} - { level, icon, msg, cssClass }
   */
  assessRisk(depWx, arrWx) {
    let level = 0; // 0=OK, 1=注意, 2=警告, 3=危险
    const issues = [];

    [depWx, arrWx].forEach((wx, i) => {
      if (!wx) return;
      const loc = i === 0 ? '出发机场' : '到达机场';

      // 飞行类别检查
      if (wx.fltCat === 'LIFR') {
        level = Math.max(level, 3);
        issues.push(`${loc} LIFR — 能见度极差`);
      } else if (wx.fltCat === 'IFR') {
        level = Math.max(level, 2);
        issues.push(`${loc} IFR — 仪表飞行条件`);
      } else if (wx.fltCat === 'MVFR') {
        level = Math.max(level, 1);
        issues.push(`${loc} MVFR — 目视飞行条件偏低`);
      }

      // 大风检查
      if (wx.wgst && wx.wgst >= 40) {
        level = Math.max(level, 3);
        issues.push(`${loc} 极强阵风: ${wx.wgst}kt`);
      } else if (wx.wgst && wx.wgst >= 25) {
        level = Math.max(level, 2);
        issues.push(`${loc} 强阵风: ${wx.wgst}kt`);
      }

      // 雷暴检查
      const rawOb = (wx.rawOb || '').toUpperCase();
      if (rawOb.includes(' TS') || rawOb.includes('+TS') || rawOb.includes('TSRA')) {
        level = Math.max(level, 3);
        issues.push(`${loc} 存在雷暴 (TS) ⛈️`);
      }

      // 低能见度
      if (wx.visib !== undefined && wx.visib < 1) {
        level = Math.max(level, 2);
        issues.push(`${loc} 能见度 ${wx.visib} SM — 过低`);
      }
    });

    const levels = [
      { icon: '✅', msg: '天气良好 — 适合飞行', cssClass: 'ok' },
      { icon: '⚠️', msg: `请注意天气: ${issues.join(' | ')}`, cssClass: 'caution' },
      { icon: '🔶', msg: `天气警告: ${issues.join(' | ')}`, cssClass: 'warning' },
      { icon: '🔴', msg: `危险天气: ${issues.join(' | ')} — 建议延迟`, cssClass: 'danger' }
    ];

    return { level, ...levels[level] };
  }
};
