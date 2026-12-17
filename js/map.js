// ============================================================
//  map.js — 地图模块 (Leaflet + OpenStreetMap)
// ============================================================

const MapService = {
  map: null,
  routeLayer: null,
  markerLayer: null,

  /**
   * 初始化地图
   */
  init() {
    if (this.map) return;

    this.map = L.map('map', {
      center: [30, 100],
      zoom: 4,
      zoomControl: true,
      attributionControl: false
    });

    // 深色底图
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '© OSM © CARTO',
      subdomains: 'abcd',
      maxZoom: 19
    }).addTo(this.map);

    this.routeLayer  = L.layerGroup().addTo(this.map);
    this.markerLayer = L.layerGroup().addTo(this.map);
  },

  /**
   * 绘制航线
   * @param {Array} nodes - 航路点节点数组
   */
  drawRoute(nodes) {
    if (!this.map) this.init();

    this.routeLayer.clearLayers();
    this.markerLayer.clearLayers();

    if (!nodes || nodes.length < 2) return;

    const validNodes = nodes.filter(n =>
      n.lat !== undefined && n.lon !== undefined &&
      !isNaN(n.lat) && !isNaN(n.lon)
    );

    if (validNodes.length < 2) return;

    // 大圆弧线（蓝色）
    const latlngs = validNodes.map(n => [n.lat, n.lon]);
    L.polyline(latlngs, {
      color: '#3b82f6',
      weight: 2.5,
      opacity: 0.9,
      dashArray: null
    }).addTo(this.routeLayer);

    // 绘制所有节点
    validNodes.forEach((node, i) => {
      const isFirst  = i === 0;
      const isLast   = i === validNodes.length - 1;
      const isAirport = node.type === 'APT' || isFirst || isLast;

      let marker;
      if (isFirst) {
        // 出发机场 — 绿色飞机图标
        marker = L.circleMarker([node.lat, node.lon], {
          radius: 10, fillColor: '#22c55e', color: '#fff',
          weight: 2, fillOpacity: 1
        }).addTo(this.markerLayer);
      } else if (isLast) {
        // 到达机场 — 红色图标
        marker = L.circleMarker([node.lat, node.lon], {
          radius: 10, fillColor: '#ef4444', color: '#fff',
          weight: 2, fillOpacity: 1
        }).addTo(this.markerLayer);
      } else {
        // 途经航路点 — 小蓝点
        marker = L.circleMarker([node.lat, node.lon], {
          radius: isAirport ? 6 : 4,
          fillColor: isAirport ? '#f97316' : '#60a5fa',
          color: '#fff',
          weight: 1.5,
          fillOpacity: 0.9
        }).addTo(this.markerLayer);
      }

      // 弹窗
      if (marker) {
        const typeLabel = { APT:'机场', VOR:'VOR台', NDB:'NDB台', FIX:'定位点' };
        marker.bindPopup(`
          <strong>${node.ident}</strong><br>
          类型: ${typeLabel[node.type] || node.type}<br>
          坐标: ${node.lat.toFixed(4)}°, ${node.lon.toFixed(4)}°
          ${node.alt ? `<br>高度: ${node.alt} ft` : ''}
        `);
      }
    });

    // 自动缩放到航线范围
    const bounds = L.latLngBounds(latlngs);
    this.map.fitBounds(bounds, { padding: [30, 30], maxZoom: 8 });
  },

  /**
   * 重置地图
   */
  reset() {
    if (this.routeLayer)  this.routeLayer.clearLayers();
    if (this.markerLayer) this.markerLayer.clearLayers();
  }
};
