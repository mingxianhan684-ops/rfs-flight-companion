// ============================================================
//  routes.js — 航线规划模块
//  数据源: FlightPlanDatabase API
//  文档: https://flightplandatabase.com/dev/api
// ============================================================

const RouteService = {

  FPD_BASE: 'https://api.flightplandatabase.com',

  // 机型数据库
  AIRCRAFT: {
    'B738': { name: 'Boeing 737-800',     speed: 450, fuel_kgh: 2600, pax: 189 },
    'A320': { name: 'Airbus A320',        speed: 450, fuel_kgh: 2400, pax: 180 },
    'B77W': { name: 'Boeing 777-300ER',   speed: 490, fuel_kgh: 7000, pax: 396 },
    'B789': { name: 'Boeing 787-9',       speed: 488, fuel_kgh: 5400, pax: 296 },
    'A359': { name: 'Airbus A350-900',    speed: 488, fuel_kgh: 5400, pax: 325 },
    'A388': { name: 'Airbus A380-800',    speed: 489, fuel_kgh: 10000, pax: 555 }
  },

  // 热门航线数据
  POPULAR_ROUTES: {
    CN: [
      { dep: 'ZBAA', arr: 'ZGGG', name: '北京 → 广州', dist: 1067 },
      { dep: 'ZBAA', arr: 'ZSPD', name: '北京 → 上海', dist: 668  },
      { dep: 'ZSPD', arr: 'VHHH', name: '上海 → 香港', dist: 673  },
      { dep: 'ZGGG', arr: 'ZSPD', name: '广州 → 上海', dist: 740  },
      { dep: 'ZBAA', arr: 'ZUCK', name: '北京 → 重庆', dist: 946  },
      { dep: 'ZSPD', arr: 'ZBAA', name: '上海 → 北京', dist: 668  }
    ],
    ASIA: [
      { dep: 'VHHH', arr: 'RJTT', name: '香港 → 东京', dist: 1810 },
      { dep: 'ZBAA', arr: 'RCTP', name: '北京 → 台北', dist: 965  },
      { dep: 'ZGGG', arr: 'WSSS', name: '广州 → 新加坡', dist: 1570 },
      { dep: 'VHHH', arr: 'WSSS', name: '香港 → 新加坡', dist: 1476 },
      { dep: 'ZBAA', arr: 'RKSI', name: '北京 → 首尔', dist: 579  },
      { dep: 'ZSPD', arr: 'RJBB', name: '上海 → 大阪', dist: 1032 }
    ],
    INT: [
      { dep: 'ZBAA', arr: 'KJFK', name: '北京 → 纽约', dist: 6837 },
      { dep: 'VHHH', arr: 'EGLL', name: '香港 → 伦敦', dist: 5986 },
      { dep: 'ZGGG', arr: 'KLAX', name: '广州 → 洛杉矶', dist: 6484 },
      { dep: 'ZSPD', arr: 'EDDF', name: '上海 → 法兰克福', dist: 5208 },
      { dep: 'VHHH', arr: 'YSSY', name: '香港 → 悉尼', dist: 4580 },
      { dep: 'ZBAA', arr: 'OMDB', name: '北京 → 迪拜', dist: 3630 }
    ]
  },

  /**
   * 从 FlightPlanDatabase 搜索航线
   * @param {string} dep - 出发机场 ICAO
   * @param {string} arr - 到达机场 ICAO
   * @returns {Promise<Array>}
   */
  async searchRoutes(dep, arr) {
    try {
      const url = `${this.FPD_BASE}/search/plans?fromICAO=${dep}&toICAO=${arr}&limit=5&sort=likes`;
      const resp = await fetch(url, {
        headers: { 'Accept': 'application/json' }
      });
      if (!resp.ok) return [];
      return await resp.json();
    } catch (err) {
      console.warn('航线搜索失败:', err.message);
      return [];
    }
  },

  /**
   * 获取航线详情（包含完整航路点）
   * @param {number} planId - 航线 ID
   * @returns {Promise<Object|null>}
   */
  async getRoutePlan(planId) {
    try {
      const resp = await fetch(`${this.FPD_BASE}/plan/${planId}`, {
        headers: { 'Accept': 'application/json' }
      });
      if (!resp.ok) return null;
      return await resp.json();
    } catch {
      return null;
    }
  },

  /**
   * 生成大圆航线（本地计算，无需 API）
   * 当 FlightPlanDB 无数据时的后备方案
   * @param {string} dep - 出发机场
   * @param {string} arr - 到达机场
   * @param {number} fl  - 巡航高度层
   * @returns {Object}
   */
  generateGreatCircle(dep, arr, fl = 350) {
    // 预设机场坐标（主要枢纽机场）
    const airports = {
      // 中国
      'ZBAA': { lat: 40.0799, lon: 116.6031, name: '北京首都' },
      'ZSPD': { lat: 31.1443, lon: 121.8083, name: '上海浦东' },
      'ZGGG': { lat: 23.3924, lon: 113.2988, name: '广州白云' },
      'ZUCK': { lat: 29.7192, lon: 106.6417, name: '重庆江北' },
      'ZUUU': { lat: 30.5785, lon: 103.9469, name: '成都双流' },
      'ZHCC': { lat: 34.5197, lon: 113.8408, name: '郑州新郑' },
      'ZSSS': { lat: 31.1983, lon: 121.3364, name: '上海虹桥' },
      'ZHHH': { lat: 30.7838, lon: 114.2081, name: '武汉天河' },
      // 香港/台湾
      'VHHH': { lat: 22.3080, lon: 113.9185, name: '香港国际' },
      'RCTP': { lat: 25.0777, lon: 121.2322, name: '台北桃园' },
      // 日韩
      'RJTT': { lat: 35.5494, lon: 139.7798, name: '东京羽田' },
      'RJAA': { lat: 35.7647, lon: 140.3864, name: '东京成田' },
      'RJBB': { lat: 34.4272, lon: 135.2440, name: '大阪关西' },
      'RKSI': { lat: 37.4602, lon: 126.4407, name: '首尔仁川' },
      // 东南亚
      'WSSS': { lat: 1.3644, lon: 103.9915,  name: '新加坡樟宜' },
      'VTBS': { lat: 13.6811, lon: 100.7470,  name: '曼谷素万那普' },
      'WMKK': { lat: 2.7456, lon: 101.7099,   name: '吉隆坡' },
      'WIII': { lat: -6.1256, lon: 106.6559,  name: '雅加达' },
      // 中东
      'OMDB': { lat: 25.2528, lon: 55.3644,   name: '迪拜国际' },
      'OEJN': { lat: 21.6796, lon: 39.1565,   name: '吉达' },
      'OTHH': { lat: 25.2731, lon: 51.6081,   name: '多哈' },
      // 欧洲
      'EGLL': { lat: 51.4775, lon: -0.4614,   name: '伦敦希思罗' },
      'LFPG': { lat: 49.0097, lon: 2.5478,    name: '巴黎戴高乐' },
      'EDDF': { lat: 50.0264, lon: 8.5431,    name: '法兰克福' },
      'LEMD': { lat: 40.4719, lon: -3.5626,   name: '马德里' },
      'LIRF': { lat: 41.8003, lon: 12.2389,   name: '罗马' },
      'EHAM': { lat: 52.3105, lon: 4.7683,    name: '阿姆斯特丹' },
      // 美洲
      'KJFK': { lat: 40.6398, lon: -73.7789,  name: '纽约肯尼迪' },
      'KLAX': { lat: 33.9425, lon: -118.4080, name: '洛杉矶' },
      'KORD': { lat: 41.9742, lon: -87.9073,  name: '芝加哥奥黑尔' },
      'KSFO': { lat: 37.6188, lon: -122.3750, name: '旧金山' },
      'KATL': { lat: 33.6407, lon: -84.4277,  name: '亚特兰大' },
      // 大洋洲
      'YSSY': { lat: -33.9461, lon: 151.1772, name: '悉尼' },
      'YMML': { lat: -37.6690, lon: 144.8410, name: '墨尔本' }
    };

    const depApt = airports[dep] || { lat: 0, lon: 0, name: dep };
    const arrApt = airports[arr] || { lat: 0, lon: 0, name: arr };

    // 计算大圆距离
    const dist = this._haversine(depApt.lat, depApt.lon, arrApt.lat, arrApt.lon);

    // 生成途经点（大圆插值）
    const numPoints = Math.max(3, Math.min(12, Math.round(dist / 300)));
    const waypoints = this._interpolateGreatCircle(
      depApt.lat, depApt.lon,
      arrApt.lat, arrApt.lon,
      numPoints
    );

    return {
      id: null,
      fromICAO: dep,
      toICAO: arr,
      fromName: depApt.name,
      toName: arrApt.name,
      distance: dist,
      cruiseAltitude: fl * 100,
      route: {
        nodes: [
          { ident: dep,  type: 'APT',  lat: depApt.lat, lon: depApt.lon },
          ...waypoints.map((p, i) => ({
            ident: `WPT${String(i+1).padStart(2,'0')}`,
            type: 'FIX',
            lat: p.lat,
            lon: p.lon
          })),
          { ident: arr, type: 'APT', lat: arrApt.lat, lon: arrApt.lon }
        ]
      },
      _source: 'great-circle'
    };
  },

  /**
   * 主规划函数 — 先尝试 FPD API，失败则用大圆
   */
  async planRoute(dep, arr, fl = 350) {
    dep = dep.toUpperCase().trim();
    arr = arr.toUpperCase().trim();

    // 1. 先尝试 FlightPlanDatabase
    const plans = await this.searchRoutes(dep, arr);
    if (plans && plans.length > 0) {
      const detail = await this.getRoutePlan(plans[0].id);
      if (detail && detail.route && detail.route.nodes) {
        detail._source = 'flightplandb';
        return detail;
      }
    }

    // 2. 后备：本地大圆计算
    return this.generateGreatCircle(dep, arr, fl);
  },

  /**
   * 计算油耗和预计时间
   */
  calcFuel(distNm, aircraftCode, fl) {
    const ac = this.AIRCRAFT[aircraftCode] || this.AIRCRAFT['B77W'];
    const speedKts = ac.speed;
    const timeHrs = distNm / speedKts;
    const fuelFlow = ac.fuel_kgh;

    return {
      aircraft:     ac.name,
      distance_nm:  Math.round(distNm),
      speed_kts:    speedKts,
      time_hrs:     timeHrs,
      time_str:     this._formatTime(timeHrs),
      trip_fuel_kg: Math.round(fuelFlow * timeHrs),
      cont_fuel_kg: Math.round(fuelFlow * timeHrs * 0.05),
      altn_fuel_kg: Math.round(fuelFlow * 0.5),
      resv_fuel_kg: Math.round(fuelFlow * 0.5),
      total_fuel_kg: Math.round(fuelFlow * timeHrs * 1.1 + fuelFlow * 1.0),
      cruise_fl:    fl,
      pax:          ac.pax
    };
  },

  /**
   * 生成 ICAO 标准航线字串
   */
  buildRouteString(nodes, dep, arr, fl) {
    if (!nodes || nodes.length === 0) return `${dep} DCT ${arr}`;
    const middle = nodes
      .filter(n => n.type !== 'APT')
      .map(n => n.ident)
      .join(' ');
    return `${dep} ${middle} ${arr}`.replace(/\s+/g, ' ').trim();
  },

  /* ---- 内部工具函数 ---- */

  _haversine(lat1, lon1, lat2, lon2) {
    const R = 3440.065;
    const dLat = this._deg2rad(lat2 - lat1);
    const dLon = this._deg2rad(lon2 - lon1);
    const a = Math.sin(dLat/2)**2 +
              Math.cos(this._deg2rad(lat1)) *
              Math.cos(this._deg2rad(lat2)) *
              Math.sin(dLon/2)**2;
    return 2 * R * Math.asin(Math.sqrt(a));
  },

  _deg2rad(d) { return d * Math.PI / 180; },

  _interpolateGreatCircle(lat1, lon1, lat2, lon2, n) {
    const points = [];
    for (let i = 1; i < n; i++) {
      const f = i / n;
      const d = 2 * Math.asin(Math.sqrt(
        Math.sin(this._deg2rad((lat2-lat1)*f/2))**2 +
        Math.cos(this._deg2rad(lat1)) *
        Math.cos(this._deg2rad(lat2)) *
        Math.sin(this._deg2rad((lon2-lon1)*f/2))**2
      ));
      if (d === 0) { points.push({ lat: lat1, lon: lon1 }); continue; }
      const A = Math.sin((1-f)*d)/Math.sin(d);
      const B = Math.sin(f*d)/Math.sin(d);
      const lat1r = this._deg2rad(lat1);
      const lon1r = this._deg2rad(lon1);
      const lat2r = this._deg2rad(lat2);
      const lon2r = this._deg2rad(lon2);
      const x = A*Math.cos(lat1r)*Math.cos(lon1r) + B*Math.cos(lat2r)*Math.cos(lon2r);
      const y = A*Math.cos(lat1r)*Math.sin(lon1r) + B*Math.cos(lat2r)*Math.sin(lon2r);
      const z = A*Math.sin(lat1r)                 + B*Math.sin(lat2r);
      points.push({
        lat: (Math.atan2(z, Math.sqrt(x**2+y**2)) * 180/Math.PI),
        lon: (Math.atan2(y, x) * 180/Math.PI)
      });
    }
    return points;
  },

  _formatTime(hrs) {
    const h = Math.floor(hrs);
    const m = Math.round((hrs - h) * 60);
    return `${h}h ${String(m).padStart(2,'0')}m`;
  }
};
