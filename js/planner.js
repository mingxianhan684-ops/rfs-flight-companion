const SOURCE_ID = "skydelta-route-preview-source";
const LINE_ID = "skydelta-route-preview-line";
const CIRCLE_ID = "skydelta-route-preview-airports";
const LABEL_ID = "skydelta-route-preview-labels";

const EMPTY_GEOJSON = {
  type: "FeatureCollection",
  features: [],
};

let airportDirectoryPromise;

function loadAirportDirectory() {
  if (!airportDirectoryPromise) {
    const url = new URL("../data/airports.json", import.meta.url);

    airportDirectoryPromise = fetch(url, { cache: "no-cache" })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`Airport index HTTP ${response.status}`);
        }

        const data = await response.json();
        if (!Array.isArray(data.airports)) {
          throw new Error("Airport index has no airports array.");
        }

        const byIcao = new Map(
          data.airports.map((airport) => [
            String(airport.icao || "").toUpperCase(),
            airport,
          ]),
        );

        return { data, byIcao };
      });
  }

  return airportDirectoryPromise;
}

function normalizeIcao(value) {
  return String(value || "").trim().toUpperCase();
}

function isValidIcao(value) {
  return /^[A-Z0-9]{4}$/.test(value);
}

function distanceNm(a, b) {
  const toRad = (degrees) => degrees * Math.PI / 180;
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;

  const centralAngle = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return centralAngle * 3440.065;
}

function greatCircleCoordinates(a, b) {
  const toRad = (degrees) => degrees * Math.PI / 180;
  const toDeg = (radians) => radians * 180 / Math.PI;

  const lat1 = toRad(a.lat);
  const lon1 = toRad(a.lon);
  const lat2 = toRad(b.lat);
  const lon2 = toRad(b.lon);

  const cosOmega =
    Math.sin(lat1) * Math.sin(lat2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.cos(lon2 - lon1);

  const omega = Math.acos(Math.max(-1, Math.min(1, cosOmega)));
  const segments = 96;

  if (omega < 1e-9) {
    return [[a.lon, a.lat], [b.lon, b.lat]];
  }

  const sinOmega = Math.sin(omega);

  // 对几乎完全对跖的点，最短路径不唯一；不猜一条弧。
  if (Math.abs(sinOmega) < 1e-9) {
    return [[a.lon, a.lat], [b.lon, b.lat]];
  }

  const coordinates = [];

  for (let i = 0; i <= segments; i += 1) {
    const fraction = i / segments;
    const scaleA = Math.sin((1 - fraction) * omega) / sinOmega;
    const scaleB = Math.sin(fraction * omega) / sinOmega;

    const x =
      scaleA * Math.cos(lat1) * Math.cos(lon1) +
      scaleB * Math.cos(lat2) * Math.cos(lon2);
    const y =
      scaleA * Math.cos(lat1) * Math.sin(lon1) +
      scaleB * Math.cos(lat2) * Math.sin(lon2);
    const z =
      scaleA * Math.sin(lat1) +
      scaleB * Math.sin(lat2);

    const lat = Math.atan2(z, Math.sqrt(x * x + y * y));
    const lon = Math.atan2(y, x);

    coordinates.push([toDeg(lon), toDeg(lat)]);
  }

  return coordinates;
}

function splitAtDateLine(coordinates) {
  if (coordinates.length < 2) return [coordinates];

  const lines = [[coordinates[0]]];

  for (let i = 1; i < coordinates.length; i += 1) {
    const a = coordinates[i - 1];
    const b = coordinates[i];
    const difference = b[0] - a[0];

    if (Math.abs(difference) <= 180) {
      lines[lines.length - 1].push(b);
      continue;
    }

    const unwrappedLon = difference > 180 ? b[0] - 360 : b[0] + 360;
    const boundary = a[0] >= 0 ? 180 : -180;
    const denominator = unwrappedLon - a[0];

    if (Math.abs(denominator) < 1e-9) {
      lines[lines.length - 1].push(b);
      continue;
    }

    const fraction = (boundary - a[0]) / denominator;
    const crossingLat = a[1] + (b[1] - a[1]) * fraction;
    const oppositeBoundary = boundary === 180 ? -180 : 180;

    lines[lines.length - 1].push([boundary, crossingLat]);
    lines.push([
      [oppositeBoundary, crossingLat],
      b,
    ]);
  }

  return lines.filter((line) => line.length >= 2);
}

function makePreviewGeoJSON(departure, arrival, directory) {
  const coordinates = greatCircleCoordinates(departure, arrival);
  const pieces = splitAtDateLine(coordinates);

  const geometry = pieces.length > 1
    ? { type: "MultiLineString", coordinates: pieces }
    : { type: "LineString", coordinates: pieces[0] };

  return {
    type: "FeatureCollection",
    metadata: {
      routeKind: "airport_to_airport_direct_preview",
      method: "great_circle",
      notOperationalRoute: true,
      airportDataSource: "OurAirports",
      airportIndexGeneratedAt: directory.generatedAt || null,
      navigationWaypoints: [],
    },
    features: [
      {
        type: "Feature",
        properties: {
          kind: "direct_preview",
          label: "DIRECT PREVIEW — NOT AN OPERATIONAL ROUTE",
        },
        geometry,
      },
      {
        type: "Feature",
        properties: {
          kind: "airport",
          role: "airport",
          airportRole: "departure",
          icao: departure.icao,
          name: departure.name || departure.icao,
        },
        geometry: {
          type: "Point",
          coordinates: [departure.lon, departure.lat],
        },
      },
      {
        type: "Feature",
        properties: {
          kind: "airport",
          role: "airport",
          airportRole: "arrival",
          icao: arrival.icao,
          name: arrival.name || arrival.icao,
        },
        geometry: {
          type: "Point",
          coordinates: [arrival.lon, arrival.lat],
        },
      },
    ],
  };
}

function waitForMap(map) {
  if (!map) {
    return Promise.reject(new Error("MapLibre map instance was not connected."));
  }

  if (
    (typeof map.isStyleLoaded === "function" && map.isStyleLoaded()) ||
    (typeof map.loaded === "function" && map.loaded())
  ) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    let settled = false;

    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      map.off?.("load", onLoad);

      if (error) reject(error);
      else resolve();
    };

    const onLoad = () => finish();
    const timer = setTimeout(() => {
      finish(
        new Error(
          "Map style did not finish loading. Check the browser Console and Network tab.",
        ),
      );
    }, 15000);

    map.once("load", onLoad);
  });
}

async function drawRoute(map, geojson, departure, arrival) {
  await waitForMap(map);

  let source = map.getSource(SOURCE_ID);

  if (!source) {
    map.addSource(SOURCE_ID, {
      type: "geojson",
      data: geojson,
    });
    source = map.getSource(SOURCE_ID);
  } else {
    source.setData(geojson);
  }

  if (!map.getLayer(LINE_ID)) {
    map.addLayer({
      id: LINE_ID,
      type: "line",
      source: SOURCE_ID,
      filter: ["==", ["get", "kind"], "direct_preview"],
      paint: {
        "line-color": "#55d7ff",
        "line-width": 3,
        "line-dasharray": [2, 1.4],
        "line-opacity": 0.95,
      },
    });
  }

  if (!map.getLayer(CIRCLE_ID)) {
    map.addLayer({
      id: CIRCLE_ID,
      type: "circle",
      source: SOURCE_ID,
      filter: ["==", ["get", "role"], "airport"],
      paint: {
        "circle-radius": 7,
        "circle-color": [
          "match",
          ["get", "airportRole"],
          "departure",
          "#55d7ff",
          "arrival",
          "#ffc857",
          "#ffffff",
        ],
        "circle-stroke-color": "#07111b",
        "circle-stroke-width": 2,
      },
    });
  }

  if (!map.getLayer(LABEL_ID)) {
    map.addLayer({
      id: LABEL_ID,
      type: "symbol",
      source: SOURCE_ID,
      filter: ["==", ["get", "role"], "airport"],
      layout: {
        "text-field": ["get", "icao"],
        "text-size": 12,
        "text-offset": [0, 1.3],
        "text-allow-overlap": true,
      },
      paint: {
        "text-color": "#ffffff",
        "text-halo-color": "#07111b",
        "text-halo-width": 1.5,
      },
    });
  }

  const deltaLon =
    ((arrival.lon - departure.lon + 540) % 360) - 180;
  const unwrappedArrivalLon = departure.lon + deltaLon;

  const west = Math.min(departure.lon, unwrappedArrivalLon);
  const east = Math.max(departure.lon, unwrappedArrivalLon);
  const south = Math.min(departure.lat, arrival.lat);
  const north = Math.max(departure.lat, arrival.lat);

  map.resize?.();
  map.fitBounds(
    [[west, south], [east, north]],
    {
      padding: 72,
      maxZoom: 8,
      duration: 700,
    },
  );
}

function clearRoute(map) {
  try {
    map?.getSource?.(SOURCE_ID)?.setData(EMPTY_GEOJSON);
  } catch {
    // Map/style may not exist yet.
  }
}

function formatUtc(value) {
  if (value === null || value === undefined || value === "") return "Not provided";

  let date;

  if (typeof value === "number") {
    date = new Date(value < 1e12 ? value * 1000 : value);
  } else if (/^\d{10,13}$/.test(String(value))) {
    const numeric = Number(value);
    date = new Date(numeric < 1e12 ? numeric * 1000 : numeric);
  } else {
    date = new Date(value);
  }

  if (Number.isNaN(date.getTime())) return String(value);
  return `${date.toISOString().replace("T", " ").replace("Z", "")} UTC`;
}

function appendText(parent, tag, text, className = "") {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text;
  parent.append(element);
  return element;
}

function addProductBlock(parent, title, product, kind) {
  const block = document.createElement("section");
  block.className = "weather-product";
  appendText(block, "h4", title);

  if (!product || product.status === "no_data") {
    appendText(block, "p", "No report returned for this airport.");
    parent.append(block);
    return;
  }

  if (product.status === "error") {
    appendText(
      block,
      "p",
      product.message || "Weather provider unavailable.",
    );
    parent.append(block);
    return;
  }

  if (kind === "metar") {
    appendText(block, "p", `Observation/report time: ${
      formatUtc(product.observedAt || product.reportTime)
    }`);

    if (product.flightCategory) {
      appendText(block, "p", `Flight category: ${product.flightCategory}`);
    }
  } else {
    appendText(block, "p", `TAF issued: ${formatUtc(product.issuedAt)}`);
    appendText(
      block,
      "p",
      `Valid from: ${formatUtc(product.validFrom)} · to: ${formatUtc(product.validTo)}`,
    );
  }

  if (product.raw) {
    appendText(block, "pre", product.raw, "weather-raw");
  } else {
    appendText(block, "p", "Report returned, but raw text was unavailable.");
  }

  parent.append(block);
}

function renderWeather(root, response, byIcao) {
  root.replaceChildren();

  const link = document.createElement("a");
  link.href = "https://aviationweather.gov/data/api/";
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "Source: Aviation Weather Center";
  root.append(link);

  appendText(
    root,
    "p",
    `Fetched by SkyDelta: ${formatUtc(response.fetchedAt)}. METAR is an observation; TAF is a forecast.`,
  );

  for (const item of response.airports || []) {
    const airport = byIcao.get(item.icao);
    const card = document.createElement("article");
    card.className = "weather-card";

    const label = airport
      ? `${item.icao} — ${airport.name}`
      : item.icao;

    appendText(card, "h3", label);
    addProductBlock(card, "METAR — observation", item.metar, "metar");
    addProductBlock(card, "TAF — forecast", item.taf, "taf");
    root.append(card);
  }
}

function parseGeoJSON(value) {
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }

  if (
    value &&
    value.type === "FeatureCollection" &&
    Array.isArray(value.features)
  ) {
    return value;
  }

  return null;
}

function airportLabel(airport) {
  const area = [airport.city, airport.country].filter(Boolean).join(", ");
  return area
    ? `${airport.icao} — ${airport.name} (${area})`
    : `${airport.icao} — ${airport.name}`;
}

export async function initRoutePlanner({ supabase, map }) {
  const $ = (id) => document.getElementById(id);

  const routeForm = $("route-form");
  const saveForm = $("save-flight-form");

  if (!routeForm || !saveForm) return;

  const departureInput = $("departure-icao");
  const arrivalInput = $("arrival-icao");
  const status = $("planner-status");
  const dataNote = $("airport-data-note");
  const summary = $("route-summary");
  const weatherRoot = $("weather-results");
  const weatherButton = $("refresh-weather");
  const saveButton = $("save-flight-button");
  const flightStatus = $("flight-status");
  const publicInput = $("flight-public");
  const sharePanel = $("share-panel");
  const shareUrl = $("share-url");
  const copyButton = $("copy-share-url");

  const state = {
    departure: null,
    arrival: null,
    geojson: null,
    routeReady: false,
    saving: false,
    savedId: null,
  };

  const browserWeatherCache = new Map();

  const setStatus = (message) => {
    status.textContent = message;
  };

  function updateSaveButton() {
    if (state.savedId) {
      saveButton.disabled = true;
      return;
    }

    saveButton.disabled = !state.routeReady || state.saving;
    saveButton.textContent = publicInput.checked
      ? "Save and share flight"
      : "Save private plan";
  }

  function invalidateRoute() {
    state.departure = null;
    state.arrival = null;
    state.geojson = null;
    state.routeReady = false;
    state.savedId = null;

    summary.hidden = true;
    summary.textContent = "";
    weatherRoot.replaceChildren();
    weatherButton.disabled = true;
    flightStatus.textContent = "";
    sharePanel.hidden = true;
    clearRoute(map);
    updateSaveButton();
  }

  for (const input of [departureInput, arrivalInput]) {
    input.addEventListener("input", invalidateRoute);
  }

  saveForm.addEventListener("input", () => {
    if (state.savedId) {
      state.savedId = null;
      sharePanel.hidden = true;
      flightStatus.textContent = "Edits are not saved yet.";
      updateSaveButton();
    }
  });

  publicInput.addEventListener("change", updateSaveButton);

  async function refreshWeather(force = false) {
    if (!state.departure || !state.arrival) return;

    if (!supabase?.functions?.invoke) {
      weatherRoot.replaceChildren();
      appendText(
        weatherRoot,
        "p",
        "Weather function is not connected to the Supabase client.",
      );
      return;
    }

    const codes = [
      state.departure.icao,
      state.arrival.icao,
    ].sort();

    const cacheKey = codes.join(",");
    const cached = browserWeatherCache.get(cacheKey);

    if (!force && cached && cached.expiresAt > Date.now()) {
      const directory = await loadAirportDirectory();
      renderWeather(weatherRoot, cached.data, directory.byIcao);
      return;
    }

    weatherButton.disabled = true;
    weatherRoot.replaceChildren();
    appendText(weatherRoot, "p", "Loading METAR and TAF…");

    try {
      const { data, error } = await supabase.functions.invoke(
        "aviation-weather",
        { body: { airports: codes } },
      );

      if (error) throw error;
      if (!data || !Array.isArray(data.airports)) {
        throw new Error("Weather function returned an invalid response.");
      }

      browserWeatherCache.set(cacheKey, {
        expiresAt: Date.now() + 60_000,
        data,
      });

      const directory = await loadAirportDirectory();
      renderWeather(weatherRoot, data, directory.byIcao);
    } catch (error) {
      weatherRoot.replaceChildren();
      appendText(
        weatherRoot,
        "p",
        `Weather unavailable: ${error?.message || "request failed"}`,
      );
    } finally {
      weatherButton.disabled = false;
    }
  }

  weatherButton.addEventListener("click", () => refreshWeather(true));

  routeForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    invalidateRoute();

    const departureCode = normalizeIcao(departureInput.value);
    const arrivalCode = normalizeIcao(arrivalInput.value);

    departureInput.value = departureCode;
    arrivalInput.value = arrivalCode;

    if (!isValidIcao(departureCode) || !isValidIcao(arrivalCode)) {
      setStatus("Enter two four-character ICAO codes.");
      return;
    }

    if (departureCode === arrivalCode) {
      setStatus("Departure and arrival must be different airports.");
      return;
    }

    setStatus("Looking up airport coordinates…");

    try {
      const directory = await loadAirportDirectory();
      const departure = directory.byIcao.get(departureCode);
      const arrival = directory.byIcao.get(arrivalCode);

      if (!departure || !arrival) {
        setStatus(
          "Airport not found in the current ICAO index. No coordinates or route were guessed.",
        );
        return;
      }

      state.departure = departure;
      state.arrival = arrival;
      state.geojson = makePreviewGeoJSON(
        departure,
        arrival,
        directory.data,
      );

      dataNote.textContent =
        `Coordinates: OurAirports. Index generated ${formatUtc(directory.data.generatedAt)}. ` +
        "Source data is not guaranteed accurate and is not for navigation.";

      summary.hidden = false;
      summary.textContent =
        `${airportLabel(departure)} → ${airportLabel(arrival)} · ` +
        `${Math.round(distanceNm(departure, arrival))} NM · ` +
        "direct preview only";

      weatherButton.disabled = false;

      try {
        await drawRoute(map, state.geojson, departure, arrival);
        state.routeReady = true;
        setStatus(
          "Preview drawn. This is not an airway route or an operational flight plan.",
        );
      } catch (error) {
        state.routeReady = false;
        console.error("[SkyDelta route map]", error);
        setStatus(
          `Airport coordinates found, but the map could not draw the route: ${
            error?.message || "map error"
          }`,
        );
      }

      updateSaveButton();
      await refreshWeather(false);
    } catch (error) {
      state.routeReady = false;
      updateSaveButton();
      setStatus(
        `Airport index unavailable: ${error?.message || "request failed"}`,
      );
    }
  });

  saveForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (!state.routeReady || !state.departure || !state.arrival) {
      flightStatus.textContent =
        "Draw a valid route preview before saving.";
      return;
    }

    if (!supabase?.auth?.getUser || !supabase?.from) {
      flightStatus.textContent = "Supabase client is not connected.";
      return;
    }

    if (state.saving || state.savedId) return;

    state.saving = true;
    updateSaveButton();
    flightStatus.textContent = "Saving…";

    try {
      const authResult = await supabase.auth.getUser();
      const user = authResult.data?.user;

      if (authResult.error || !user) {
        throw new Error("Sign in before saving a flight.");
      }

      const optionalNumber = (id, integer = false) => {
        const raw = $(id).value.trim();
        if (!raw) return null;

        const value = Number(raw);
        if (!Number.isFinite(value) || value < 0) {
          throw new Error(`Invalid value in ${id}.`);
        }
        if (integer && !Number.isInteger(value)) {
          throw new Error(`Enter a whole number in ${id}.`);
        }

        return value;
      };

      const isPublic = publicInput.checked;

      const row = {
        user_id: user.id,
        callsign: $("flight-callsign").value.trim(),
        registration:
          $("flight-registration").value.trim().toUpperCase() || null,
        departure_icao: state.departure.icao,
        arrival_icao: state.arrival.icao,
        route:
          `DIRECT_PREVIEW:${state.departure.icao}-${state.arrival.icao}`,
        cruise_fl: optionalNumber("flight-cruise-fl", true),
        fuel_kg: optionalNumber("flight-fuel-kg"),
        pax: optionalNumber("flight-pax", true),
        route_geojson: state.geojson,
        is_public: isPublic,
        // 不写 status：沿用现有数据库默认值 planned。
      };

      if (!row.callsign) {
        throw new Error("Callsign is required.");
      }

      const { data, error } = await supabase
        .from("flights")
        .insert(row)
        .select("id")
        .single();

      if (error) throw error;
      if (!data?.id) {
        throw new Error("Flight was saved but no flight ID was returned.");
      }

      state.savedId = data.id;
      flightStatus.textContent = isPublic
        ? `Saved as a planned flight. Sharing is enabled for authenticated users covered by the existing RLS policy.`
        : "Saved as a private planned flight.";

      sharePanel.hidden = !isPublic;

      if (isPublic) {
        const url = new URL(window.location.href);
        url.searchParams.set("flight", String(data.id));
        shareUrl.value = url.toString();
      }
    } catch (error) {
      flightStatus.textContent =
        `Save failed: ${error?.message || "request failed"}`;
    } finally {
      state.saving = false;
      updateSaveButton();
    }
  });

  copyButton.addEventListener("click", async () => {
    if (!shareUrl.value) return;

    try {
      await navigator.clipboard.writeText(shareUrl.value);
      flightStatus.textContent = "Share link copied.";
    } catch {
      shareUrl.focus();
      shareUrl.select();
      flightStatus.textContent =
        "Clipboard access unavailable. Select and copy the URL.";
    }
  });

  async function loadSharedFlight(id) {
    if (!/^\d+$/.test(id) || !supabase?.from) {
      flightStatus.textContent = "Invalid or inaccessible flight link.";
      return;
    }

    const directory = await loadAirportDirectory();

    const columns = [
      "id",
      "callsign",
      "registration",
      "departure_icao",
      "arrival_icao",
      "route",
      "status",
      "route_geojson",
      "is_public",
      "created_at",
    ].join(",");

    const { data, error } = await supabase
      .from("flights")
      .select(columns)
      .eq("id", id)
      .maybeSingle();

    if (error || !data) {
      flightStatus.textContent =
        "Flight not found or this account is not allowed to read it.";
      return;
    }

    const departureCode = normalizeIcao(data.departure_icao);
    const arrivalCode = normalizeIcao(data.arrival_icao);
    const departure = directory.byIcao.get(departureCode);
    const arrival = directory.byIcao.get(arrivalCode);

    if (!departure || !arrival) {
      flightStatus.textContent =
        "Airport is no longer present in this local index.";
      return;
    }

    const savedGeoJSON = parseGeoJSON(data.route_geojson);
    state.departure = departure;
    state.arrival = arrival;
    state.geojson = savedGeoJSON || makePreviewGeoJSON(
      departure,
      arrival,
      directory.data,
    );

    departureInput.value = departureCode;
    arrivalInput.value = arrivalCode;
    $("flight-callsign").value = data.callsign || "";
    $("flight-registration").value = data.registration || "";

    summary.hidden = false;
    summary.textContent =
      `${airportLabel(departure)} → ${airportLabel(arrival)} · ` +
      "saved flight plan";

    saveForm.hidden = true;

    try {
      await drawRoute(map, state.geojson, departure, arrival);
      state.routeReady = true;
      setStatus(
        "Saved route displayed. The map line remains a direct preview, not an operational route.",
      );
    } catch (error) {
      state.routeReady = false;
      setStatus(`Map could not draw this flight: ${error?.message || "map error"}`);
    }

    flightStatus.textContent = data.is_public
      ? `Viewing shared planned flight #${data.id}.`
      : `Viewing private planned flight #${data.id}.`;

    weatherButton.disabled = false;
    updateSaveButton();
    await refreshWeather(false);
  }

  try {
    const directory = await loadAirportDirectory();
    dataNote.textContent =
      `Coordinates: OurAirports. Index generated ${formatUtc(directory.data.generatedAt)}. ` +
      "Not guaranteed accurate; not for navigation.";
  } catch (error) {
    dataNote.textContent =
      `Airport index could not be loaded: ${error?.message || "request failed"}`;
  }

  const sharedFlightId = new URLSearchParams(window.location.search).get("flight");
  if (sharedFlightId) {
    await loadSharedFlight(sharedFlightId);
  }

  updateSaveButton();
}
