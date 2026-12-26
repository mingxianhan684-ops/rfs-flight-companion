const EARTH_RADIUS_NM = 3440.065;
const ROUTE_SOURCE_ID = "skydelta-direct-preview-source";
const ROUTE_LAYER_ID = "skydelta-direct-preview-line";
const mapsWithStyleRestore = new WeakSet();

function byId(id) {
  return document.getElementById(id);
}

function normalizeIcao(value) {
  return String(value || "").trim().toUpperCase();
}

function asFiniteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function errorText(error) {
  if (error && typeof error.message === "string") return error.message;
  return String(error || "未知错误");
}

function setText(element, value) {
  if (element) element.textContent = value;
}

function normalizeLongitude(lon) {
  return ((lon + 540) % 360) - 180;
}

function toVector(latitude, longitude) {
  const lat = latitude * Math.PI / 180;
  const lon = longitude * Math.PI / 180;
  const cosLat = Math.cos(lat);

  return [
    cosLat * Math.cos(lon),
    cosLat * Math.sin(lon),
    Math.sin(lat),
  ];
}

function centralAngleRadians(a, b) {
  const lat1 = a.latitude * Math.PI / 180;
  const lat2 = b.latitude * Math.PI / 180;
  const dLat = lat2 - lat1;
  const dLon = (b.longitude - a.longitude) * Math.PI / 180;

  const haversine =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;

  return 2 * Math.asin(Math.min(1, Math.sqrt(haversine)));
}

function greatCircleSamples(departure, arrival, count = 128) {
  const start = toVector(departure.latitude, departure.longitude);
  const end = toVector(arrival.latitude, arrival.longitude);

  const dot = Math.max(
    -1,
    Math.min(1, start[0] * end[0] + start[1] * end[1] + start[2] * end[2]),
  );
  const angle = Math.acos(dot);

  if (Math.PI - angle < 1e-7) {
    throw new Error(
      "这两个坐标接近对跖点，最短大圆方向不唯一；当前版本拒绝自动选方向。",
    );
  }

  if (angle < 1e-10) {
    return [
      [departure.longitude, departure.latitude],
      [arrival.longitude, arrival.latitude],
    ];
  }

  const sinAngle = Math.sin(angle);
  const points = [];

  for (let i = 0; i <= count; i += 1) {
    const t = i / count;
    const leftWeight = Math.sin((1 - t) * angle) / sinAngle;
    const rightWeight = Math.sin(t * angle) / sinAngle;

    let x = leftWeight * start[0] + rightWeight * end[0];
    let y = leftWeight * start[1] + rightWeight * end[1];
    let z = leftWeight * start[2] + rightWeight * end[2];

    const length = Math.hypot(x, y, z);
    x /= length;
    y /= length;
    z /= length;

    const latitude = Math.asin(z) * 180 / Math.PI;
    const longitude = normalizeLongitude(Math.atan2(y, x) * 180 / Math.PI);

    points.push([longitude, latitude]);
  }

  return points;
}

function splitAtAntimeridian(points) {
  if (!Array.isArray(points) || points.length < 2) {
    throw new Error("无法生成大圆预览线。");
  }

  const lines = [];
  let currentLine = [points[0]];

  for (let i = 1; i < points.length; i += 1) {
    const previous = points[i - 1];
    const point = points[i];
    const rawDelta = point[0] - previous[0];

    if (rawDelta < -180) {
      const unwrappedLon = point[0] + 360;
      const fraction = (180 - previous[0]) / (unwrappedLon - previous[0]);
      const crossingLat = previous[1] + fraction * (point[1] - previous[1]);

      currentLine.push([180, crossingLat]);
      lines.push(currentLine);
      currentLine = [[-180, crossingLat], point];
    } else if (rawDelta > 180) {
      const unwrappedLon = point[0] - 360;
      const fraction = (-180 - previous[0]) / (unwrappedLon - previous[0]);
      const crossingLat = previous[1] + fraction * (point[1] - previous[1]);

      currentLine.push([-180, crossingLat]);
      lines.push(currentLine);
      currentLine = [[180, crossingLat], point];
    } else {
      currentLine.push(point);
    }
  }

  lines.push(currentLine);
  return lines.filter((line) => line.length >= 2);
}

function validCoordinate(value) {
  return Array.isArray(value) &&
    value.length >= 2 &&
    Number.isFinite(Number(value[0])) &&
    Number.isFinite(Number(value[1])) &&
    Number(value[0]) >= -180 &&
    Number(value[0]) <= 180 &&
    Number(value[1]) >= -90 &&
    Number(value[1]) <= 90;
}

function formatUtcTime(value) {
  if (value === null || value === undefined || value === "") return null;

  let date;

  if (typeof value === "number" || /^\d{9,13}$/.test(String(value))) {
    let number = Number(value);
    if (!Number.isFinite(number)) return null;
    if (number < 1e12) number *= 1000;
    date = new Date(number);
  } else {
    date = new Date(value);
  }

  if (!Number.isFinite(date.getTime())) return null;

  return `${new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(date)} UTC`;
}

function recordField(record, keys) {
  if (!record || typeof record !== "object") return null;

  for (const key of keys) {
    const value = record[key];
    if (value !== null && value !== undefined && value !== "") return value;
  }

  return null;
}

function rawWeatherText(record, keys) {
  if (typeof record === "string") return record;

  const raw = recordField(record, keys);
  if (typeof raw === "string") return raw;

  try {
    return JSON.stringify(record, null, 2);
  } catch {
    return String(record);
  }
}

function appendTextElement(parent, tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text;
  parent.append(element);
  return element;
}

function providerErrorText(result) {
  if (result?.httpStatus) {
    return `天气提供方返回 HTTP ${result.httpStatus}。`;
  }
  return result?.error || "天气提供方请求失败。";
}

async function waitForMapStyle(map) {
  if (!map) throw new Error("没有传入现有 MapLibre 地图实例。");

  if (typeof map.isStyleLoaded === "function" && map.isStyleLoaded()) return;

  await new Promise((resolve, reject) => {
    let finished = false;

    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve();
    };

    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      reject(new Error("地图样式未能加载。请检查 MapLibre、style.json 和地图瓦片请求。"));
    }, 20000);

    if (typeof map.once === "function") {
      map.once("load", finish);
      map.once("style.load", finish);
    } else {
      clearTimeout(timer);
      reject(new Error("传入的对象不是可用的 MapLibre 地图实例。"));
    }
  });
}

function routeFeatureCollection(route) {
  const routeFeature = route.geojson.features.find(
    (feature) => feature.properties?.kind === "direct_preview",
  );

  if (!routeFeature) throw new Error("直连预览 GeoJSON 中缺少线段。");

  return {
    type: "FeatureCollection",
    features: [routeFeature],
  };
}

function fitMapToRoute(map, route) {
  if (typeof map.fitBounds !== "function") return;

  const startLon = route.departure.longitude;
  const unwrapped = route.samples.map(([lon, lat]) => {
    let adjusted = lon;

    while (adjusted - startLon > 180) adjusted -= 360;
    while (adjusted - startLon < -180) adjusted += 360;

    return [adjusted, lat];
  });

  const longitudes = unwrapped.map(([lon]) => lon);
  const latitudes = unwrapped.map(([, lat]) => lat);

  let west = Math.min(...longitudes);
  let east = Math.max(...longitudes);
  let south = Math.min(...latitudes);
  let north = Math.max(...latitudes);

  if (east - west < 0.1) {
    west -= 0.05;
    east += 0.05;
  }
  if (north - south < 0.1) {
    south -= 0.05;
    north += 0.05;
  }

  let leftPadding = 40;
  try {
    const width = map.getContainer()?.clientWidth || window.innerWidth;
    if (width > 700) leftPadding = 390;
  } catch {
    // Retain the conservative fallback padding.
  }

  map.fitBounds(
    [[west, south], [east, north]],
    {
      padding: { top: 60, right: 45, bottom: 60, left: leftPadding },
      maxZoom: 6,
      duration: 600,
    },
  );
}

async function drawRouteOnMap(map, route, markerState, restoreCallback) {
  await waitForMapStyle(map);

  const routeData = routeFeatureCollection(route);
  const source = map.getSource(ROUTE_SOURCE_ID);

  if (source) {
    source.setData(routeData);
  } else {
    map.addSource(ROUTE_SOURCE_ID, {
      type: "geojson",
      data: routeData,
    });
  }

  if (!map.getLayer(ROUTE_LAYER_ID)) {
    map.addLayer({
      id: ROUTE_LAYER_ID,
      type: "line",
      source: ROUTE_SOURCE_ID,
      paint: {
        "line-color": "#65d4f4",
        "line-width": 3,
        "line-opacity": 0.95,
        "line-dasharray": [2, 1.4],
      },
    });
  }

  for (const marker of markerState.markers) marker.remove();
  markerState.markers = [];

  const Marker = window.maplibregl?.Marker;
  if (typeof Marker === "function") {
    for (const airport of [route.departure, route.arrival]) {
      const element = document.createElement("div");
      element.className = "skydelta-planner-marker";
      element.textContent = airport.icao;
      element.title = airport.name || airport.icao;
      element.setAttribute("role", "img");
      element.setAttribute("aria-label", `${airport.icao}: ${airport.name || "airport"}`);

      const marker = new Marker({ element, anchor: "bottom" })
        .setLngLat([airport.longitude, airport.latitude])
        .addTo(map);

      markerState.markers.push(marker);
    }
  }

  fitMapToRoute(map, route);

  if (!mapsWithStyleRestore.has(map) && typeof map.on === "function") {
    mapsWithStyleRestore.add(map);
    map.on("style.load", restoreCallback);
  }
}

function makeRouteFromAirports(departure, arrival) {
  const angle = centralAngleRadians(departure, arrival);
  const samples = greatCircleSamples(departure, arrival);
  const lineCoordinates = splitAtAntimeridian(samples);

  const lineFeature = {
    type: "Feature",
    properties: {
      kind: "direct_preview",
      label: "DIRECT PREVIEW — NOT A NAVIGATION ROUTE",
    },
    geometry: {
      type: "MultiLineString",
      coordinates: lineCoordinates,
    },
  };

  const departureFeature = {
    type: "Feature",
    properties: {
      role: "departure",
      icao: departure.icao,
      name: departure.name,
    },
    geometry: {
      type: "Point",
      coordinates: [departure.longitude, departure.latitude],
    },
  };

  const arrivalFeature = {
    type: "Feature",
    properties: {
      role: "arrival",
      icao: arrival.icao,
      name: arrival.name,
    },
    geometry: {
      type: "Point",
      coordinates: [arrival.longitude, arrival.latitude],
    },
  };

  return {
    departure,
    arrival,
    distanceNm: angle * EARTH_RADIUS_NM,
    samples,
    geojson: {
      type: "FeatureCollection",
      features: [lineFeature, departureFeature, arrivalFeature],
    },
  };
}

function makeRouteFromSavedFlight(row) {
  if (!String(row.route || "").startsWith("DIRECT_PREVIEW:")) {
    throw new Error("这个分享链接不是当前版本支持的直连预览格式。");
  }

  let geojson = row.route_geojson;

  if (typeof geojson === "string") {
    try {
      geojson = JSON.parse(geojson);
    } catch {
      throw new Error("分享计划中的 GeoJSON 无法解析。");
    }
  }

  if (geojson?.type !== "FeatureCollection" || !Array.isArray(geojson.features)) {
    throw new Error("分享计划中没有有效的 GeoJSON FeatureCollection。");
  }

  const routeFeature = geojson.features.find(
    (feature) => feature?.properties?.kind === "direct_preview",
  );
  const departureFeature = geojson.features.find(
    (feature) => feature?.properties?.role === "departure",
  );
  const arrivalFeature = geojson.features.find(
    (feature) => feature?.properties?.role === "arrival",
  );

  if (
    !routeFeature ||
    routeFeature.geometry?.type !== "MultiLineString" ||
    !departureFeature ||
    !arrivalFeature ||
    !validCoordinate(departureFeature.geometry?.coordinates) ||
    !validCoordinate(arrivalFeature.geometry?.coordinates)
  ) {
    throw new Error("分享计划的机场点或直连预览线格式无效。");
  }

  const rawLines = routeFeature.geometry.coordinates;
  if (!Array.isArray(rawLines) || rawLines.length > 4) {
    throw new Error("分享计划中的线段数量无效。");
  }

  let coordinateCount = 0;
  const safeLines = rawLines.map((line) => {
    if (!Array.isArray(line) || line.length < 2) {
      throw new Error("分享计划中的线段坐标无效。");
    }

    const safeLine = line.map((coordinate) => {
      coordinateCount += 1;
      if (coordinateCount > 600 || !validCoordinate(coordinate)) {
        throw new Error("分享计划中的坐标数量或范围无效。");
      }
      return [Number(coordinate[0]), Number(coordinate[1])];
    });

    return safeLine;
  });

  const depCoordinates = departureFeature.geometry.coordinates;
  const arrCoordinates = arrivalFeature.geometry.coordinates;
  const departureCode = normalizeIcao(row.departure_icao);
  const arrivalCode = normalizeIcao(row.arrival_icao);

  if (
    normalizeIcao(departureFeature.properties?.icao) !== departureCode ||
    normalizeIcao(arrivalFeature.properties?.icao) !== arrivalCode
  ) {
    throw new Error("分享计划的机场代码与保存的机场代码不匹配。");
  }

  const departure = {
    icao: departureCode,
    name: String(departureFeature.properties?.name || departureCode),
    longitude: Number(depCoordinates[0]),
    latitude: Number(depCoordinates[1]),
  };

  const arrival = {
    icao: arrivalCode,
    name: String(arrivalFeature.properties?.name || arrivalCode),
    longitude: Number(arrCoordinates[0]),
    latitude: Number(arrCoordinates[1]),
  };

  const safeRouteFeature = {
    type: "Feature",
    properties: {
      kind: "direct_preview",
      label: "DIRECT PREVIEW — NOT A NAVIGATION ROUTE",
    },
    geometry: {
      type: "MultiLineString",
      coordinates: safeLines,
    },
  };

  const safeDepartureFeature = {
    type: "Feature",
    properties: {
      role: "departure",
      icao: departure.icao,
      name: departure.name,
    },
    geometry: {
      type: "Point",
      coordinates: [departure.longitude, departure.latitude],
    },
  };

  const safeArrivalFeature = {
    type: "Feature",
    properties: {
      role: "arrival",
      icao: arrival.icao,
      name: arrival.name,
    },
    geometry: {
      type: "Point",
      coordinates: [arrival.longitude, arrival.latitude],
    },
  };

  const samples = safeLines.flat();
  const angle = centralAngleRadians(departure, arrival);

  return {
    departure,
    arrival,
    distanceNm: angle * EARTH_RADIUS_NM,
    samples,
    geojson: {
      type: "FeatureCollection",
      features: [safeRouteFeature, safeDepartureFeature, safeArrivalFeature],
    },
  };
}

export async function initRoutePlanner({ supabase, map } = {}) {
  const elements = {
    root: byId("route-planner"),
    previewForm: byId("route-preview-form"),
    departureInput: byId("departure-icao"),
    arrivalInput: byId("arrival-icao"),
    status: byId("planner-status"),
    summary: byId("planner-route-summary"),
    weather: byId("planner-weather"),
    saveForm: byId("planner-save-form"),
    callsign: byId("flight-callsign"),
    registration: byId("flight-registration"),
    cruiseFl: byId("flight-cruise-fl"),
    fuelKg: byId("flight-fuel-kg"),
    pax: byId("flight-pax"),
    isPublic: byId("flight-public"),
    saveStatus: byId("planner-save-status"),
    shareLink: byId("planner-share-link"),
  };

  if (!elements.root || !elements.previewForm) return;

  let airportIndex = new Map();
  let ambiguousIcaos = new Set();
  let currentRoute = null;
  const markerState = { markers: [] };

  // The existing database defaults is_public to true; force the UI default off.
  if (elements.isPublic) elements.isPublic.checked = false;

  function setStatus(message) {
    setText(elements.status, message);
  }

  function setSaveStatus(message) {
    setText(elements.saveStatus, message);
  }

  async function loadAirportIndex() {
    if (airportIndex.size > 0) return;

    const url = new URL("../data/airports.json", import.meta.url);
    const response = await fetch(url, { cache: "no-cache" });

    if (!response.ok) {
      throw new Error(`机场索引加载失败：HTTP ${response.status}。`);
    }

    const payload = await response.json();

    if (!Array.isArray(payload.airports)) {
      throw new Error("机场索引格式不正确；请重新运行机场索引生成脚本。");
    }

    airportIndex = new Map();

    for (const item of payload.airports) {
      const icao = normalizeIcao(item.icao);
      const latitude = asFiniteNumber(item.latitude);
      const longitude = asFiniteNumber(item.longitude);

      if (
        !/^[A-Z0-9]{4}$/.test(icao) ||
        latitude === null ||
        longitude === null ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180
      ) {
        continue;
      }

      airportIndex.set(icao, {
        icao,
        name: String(item.name || icao),
        municipality: String(item.municipality || ""),
        country: String(item.country || ""),
        type: String(item.type || ""),
        latitude,
        longitude,
      });
    }

    ambiguousIcaos = new Set(
      (payload.ambiguous_icaos || [])
        .map((item) => typeof item === "string" ? item : item?.icao)
        .map(normalizeIcao)
        .filter(Boolean),
    );
  }

  function lookupAirport(code) {
    if (ambiguousIcaos.has(code)) {
      throw new Error(
        `${code} 在数据源中有坐标冲突；当前代码拒绝自动挑选其中一个坐标。`,
      );
    }

    const airport = airportIndex.get(code);
    if (!airport) {
      throw new Error(
        `${code} 未在本地机场索引中找到。当前索引不是完整或权威的全球导航数据库。`,
      );
    }

    return airport;
  }

  function renderSummary(route) {
    const distanceNm = Math.round(route.distanceNm).toLocaleString("en-US");
    const distanceKm = Math.round(route.distanceNm * 1.852).toLocaleString("en-US");

    elements.summary.replaceChildren();
    elements.summary.hidden = false;

    appendTextElement(
      elements.summary,
      "p",
      "",
      `${route.departure.icao} ${route.departure.name} → ${route.arrival.icao} ${route.arrival.name}`,
    );
    appendTextElement(
      elements.summary,
      "p",
      "",
      `大圆直线预览距离：约 ${distanceNm} NM（${distanceKm} km）。这是预览距离，不是航路距离或运行数据。`,
    );
  }

  async function renderRoute(route) {
    currentRoute = route;
    renderSummary(route);
    elements.saveForm.hidden = false;

    if (!map) {
      setStatus("直连预览已计算，但当前页面没有传入现有地图实例，地图线尚未绘制。");
      return;
    }

    const restoreCallback = () => {
      if (!currentRoute) return;
      drawRouteOnMap(map, currentRoute, markerState, restoreCallback).catch((error) => {
        console.warn("SkyDelta route preview map restore failed:", error);
      });
    };

    try {
      await drawRouteOnMap(map, route, markerState, restoreCallback);
      setStatus("已绘制标注为直连预览的大圆线。它不是实际航路。");
    } catch (error) {
      setStatus(`坐标已计算，但地图绘制失败：${errorText(error)}`);
    }
  }

  function renderProviderBlock(parent, title, result, kind) {
    const block = document.createElement("div");
    block.className = "route-planner__weather-card";

    appendTextElement(block, "h4", "", title);

    if (!result || result.state === "error") {
      appendTextElement(block, "p", "", providerErrorText(result));
      parent.append(block);
      return;
    }

    if (result.state === "no_data" || !Array.isArray(result.records) || result.records.length === 0) {
      appendTextElement(
        block,
        "p",
        "",
        "天气提供方没有返回这类报告；这不代表天气状况良好。",
      );
      parent.append(block);
      return;
    }

    for (const record of result.records) {
      if (kind === "metar") {
        const observationTime = formatUtcTime(
          recordField(record, ["obsTime", "obs_time", "reportTime", "report_time", "observation_time"]),
        );

        appendTextElement(
          block,
          "p",
          "",
          `观测时间：${observationTime || "提供方未给出可识别的观测时间"}`,
        );
      } else {
        const issueTime = formatUtcTime(
          recordField(record, ["issueTime", "issue_time", "issue"]),
        );
        const validFrom = formatUtcTime(
          recordField(record, ["validTimeFrom", "valid_time_from", "validFrom"]),
        );
        const validTo = formatUtcTime(
          recordField(record, ["validTimeTo", "valid_time_to", "validTo"]),
        );

        appendTextElement(
          block,
          "p",
          "",
          `发布时间：${issueTime || "提供方未给出可识别的发布时间"}`,
        );
        appendTextElement(
          block,
          "p",
          "",
          `有效时间：${validFrom || "未提供"} — ${validTo || "未提供"}`,
        );
      }

      if (result.fetchedAt) {
        const fetchedAt = formatUtcTime(result.fetchedAt);
        if (fetchedAt) {
          appendTextElement(block, "p", "", `本次代理获取时间：${fetchedAt}`);
        }
      }

      const raw = kind === "metar"
        ? rawWeatherText(record, ["rawOb", "raw_ob", "rawMetar", "raw_metar", "metar"])
        : rawWeatherText(record, ["rawTAF", "rawTaf", "raw_taf", "taf"]);

      appendTextElement(block, "pre", "", String(raw || "提供方返回了记录，但没有可显示的原始报告文本。").slice(0, 5000));
    }

    parent.append(block);
  }

  function renderWeather(data, route) {
    elements.weather.replaceChildren();

    const heading = document.createElement("h3");
    heading.textContent = "机场天气";
    elements.weather.append(heading);

    const results = data?.airports || {};

    for (const airport of [route.departure, route.arrival]) {
      const card = document.createElement("article");
      card.className = "route-planner__weather-card";

      appendTextElement(
        card,
        "h3",
        "",
        `${airport.icao} — ${airport.name}`,
      );

      const airportResult = results[airport.icao];
      renderProviderBlock(card, "METAR", airportResult?.metar, "metar");
      renderProviderBlock(card, "TAF", airportResult?.taf, "taf");

      elements.weather.append(card);
    }
  }

  async function fetchWeather(route) {
    elements.weather.replaceChildren();
    appendTextElement(
      elements.weather,
      "p",
      "",
      "正在通过后端天气代理查询 METAR 和 TAF……",
    );

    if (!supabase?.functions?.invoke) {
      elements.weather.replaceChildren();
      appendTextElement(
        elements.weather,
        "p",
        "",
        "Supabase 客户端未连接；没有从浏览器直接请求天气提供方。",
      );
      return;
    }

    try {
      const { data, error } = await supabase.functions.invoke("aviation-weather", {
        body: {
          airports: [route.departure.icao, route.arrival.icao],
        },
      });

      if (error) throw error;

      if (!data || typeof data !== "object" || !data.airports) {
        throw new Error("天气代理返回的数据格式不符合预期。");
      }

      renderWeather(data, route);
    } catch (error) {
      elements.weather.replaceChildren();
      appendTextElement(
        elements.weather,
        "p",
        "",
        `天气查询失败：${errorText(error)}。这不是“天气正常”的结论。`,
      );
    }
  }

  function optionalNumber(element, { integer = false } = {}) {
    const value = String(element?.value || "").trim();
    if (!value) return null;

    const number = Number(value);
    if (!Number.isFinite(number) || number < 0) {
      throw new Error("燃油、乘客人数和巡航高度必须是大于或等于 0 的数字。");
    }
    if (integer && !Number.isInteger(number)) {
      throw new Error("乘客人数和巡航高度必须是整数。");
    }

    return number;
  }

  async function saveFlight(event) {
    event.preventDefault();
    setSaveStatus("");
    elements.shareLink.hidden = true;

    if (!currentRoute) {
      setSaveStatus("请先生成出发机场到达机场的直连预览。");
      return;
    }

    if (!supabase?.auth?.getUser || !supabase?.from) {
      setSaveStatus("Supabase 客户端未连接，无法保存。");
      return;
    }

    const callsign = String(elements.callsign.value || "").trim();
    if (!callsign) {
      setSaveStatus("请填写呼号。");
      return;
    }

    try {
      const fuelKg = optionalNumber(elements.fuelKg);
      const pax = optionalNumber(elements.pax, { integer: true });
      const cruiseFl = optionalNumber(elements.cruiseFl, { integer: true });

      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;

      const user = userData?.user;
      if (!user) {
        throw new Error("请先登录，再保存飞行计划。");
      }

      const isPublic = Boolean(elements.isPublic?.checked);

      const payload = {
        user_id: user.id,
        callsign,
        registration: String(elements.registration.value || "").trim() || null,
        departure_icao: currentRoute.departure.icao,
        arrival_icao: currentRoute.arrival.icao,
        route: `DIRECT_PREVIEW:${currentRoute.departure.icao}-${currentRoute.arrival.icao}`,
        cruise_fl: cruiseFl,
        fuel_kg: fuelKg,
        pax,
        route_geojson: currentRoute.geojson,
        // 明确覆盖数据库默认值：未勾选时明确写 false。
        is_public: isPublic,
        // 不传 status，让数据库保持默认 planned。
      };

      const { data, error } = await supabase
        .from("flights")
        .insert(payload)
        .select("id")
        .single();

      if (error) throw error;

      if (isPublic && data?.id !== undefined && data?.id !== null) {
        const shareUrl = new URL(window.location.href);
        shareUrl.searchParams.set("flight", String(data.id));

        elements.shareLink.href = shareUrl.toString();
        elements.shareLink.hidden = false;
        setSaveStatus("计划已保存并公开。持有链接的人可以查看这个直连预览。");
      } else {
        setSaveStatus("计划已保存为私有；没有生成公开分享链接。");
      }
    } catch (error) {
      setSaveStatus(`保存失败：${errorText(error)}`);
    }
  }

  async function loadPublicShare() {
    const flightId = new URLSearchParams(window.location.search).get("flight");
    if (!flightId) return;

    if (!/^\d+$/.test(flightId)) {
      setStatus("分享链接中的 flight ID 格式无效。");
      return;
    }

    if (!supabase?.from) {
      setStatus("无法加载分享计划：Supabase 客户端未连接。");
      return;
    }

    try {
      const { data, error } = await supabase
        .from("flights")
        .select("id,callsign,departure_icao,arrival_icao,route,route_geojson,is_public")
        .eq("id", flightId)
        .eq("is_public", true)
        .maybeSingle();

      if (error) throw error;
      if (!data) {
        throw new Error("计划不存在、已设为私有，或当前用户无权读取。");
      }

      const route = makeRouteFromSavedFlight(data);

      elements.departureInput.value = route.departure.icao;
      elements.arrivalInput.value = route.arrival.icao;

      await renderRoute(route);
      await fetchWeather(route);
    } catch (error) {
      setStatus(`无法加载公开计划：${errorText(error)}`);
    }
  }

  elements.previewForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    elements.previewForm.querySelector('button[type="submit"]').disabled = true;

    try {
      setStatus("正在查找机场坐标……");
      await loadAirportIndex();

      const departureCode = normalizeIcao(elements.departureInput.value);
      const arrivalCode = normalizeIcao(elements.arrivalInput.value);

      if (!/^[A-Z0-9]{4}$/.test(departureCode) || !/^[A-Z0-9]{4}$/.test(arrivalCode)) {
        throw new Error("出发和到达机场都必须是 4 位字母或数字 ICAO 代码。");
      }
      if (departureCode === arrivalCode) {
        throw new Error("出发机场和到达机场不能相同。");
      }

      const departure = lookupAirport(departureCode);
      const arrival = lookupAirport(arrivalCode);
      const route = makeRouteFromAirports(departure, arrival);

      await renderRoute(route);
      await fetchWeather(route);
    } catch (error) {
      setStatus(errorText(error));
    } finally {
      elements.previewForm.querySelector('button[type="submit"]').disabled = false;
    }
  });

  elements.saveForm.addEventListener("submit", saveFlight);

  setStatus("正在准备机场坐标索引……");

  try {
    await loadAirportIndex();
    setStatus("机场索引已加载。请输入出发和到达 ICAO 代码。");
  } catch (error) {
    setStatus(errorText(error));
  }

  await loadPublicShare();
}
