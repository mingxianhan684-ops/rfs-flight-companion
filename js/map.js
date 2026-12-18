export class MapService {
  constructor() {
    this.map = null;
    this.flights = [];
    this.loaded = false;
    this.sourceId = 'active-flights';
    this.layerId = 'active-flight-points';
  }

  init() {
    if (this.map) return this.map;

    if (!window.maplibregl) {
      throw new Error('MapLibre GL JS did not load.');
    }

    this.map = new window.maplibregl.Map({
      container: 'map',
      style: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
      center: [0, 20],
      zoom: 2,
      attributionControl: true
    });

    this.map.addControl(
      new window.maplibregl.NavigationControl({ showCompass: true }),
      'top-right'
    );

    this.map.on('load', () => {
      this.loaded = true;

      this.map.addSource(this.sourceId, {
        type: 'geojson',
        data: this._geoJson()
      });

      this.map.addLayer({
        id: this.layerId,
        type: 'circle',
        source: this.sourceId,
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, 5, 8, 9],
          'circle-color': [
            'match',
            ['get', 'position_source'],
            'device', '#22c55e',
            'manual', '#eab308',
            '#3b82f6'
          ],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 1.5,
          'circle-opacity': 0.95
        }
      });

      this.map.on('click', this.layerId, (event) => this._showPopup(event));
      this.map.on('mouseenter', this.layerId, () => {
        this.map.getCanvas().style.cursor = 'pointer';
      });
      this.map.on('mouseleave', this.layerId, () => {
        this.map.getCanvas().style.cursor = '';
      });

      this.setFlights(this.flights);
    });

    this.map.on('error', (event) => console.warn('MapLibre error:', event.error || event));

    document.getElementById('fitFlightsBtn')?.addEventListener('click', () => {
      if (!this.fitFlights()) {
        const status = document.getElementById('statusBox');
        if (status) status.textContent = 'No reported flight positions to fit.';
      }
    });

    return this.map;
  }

  setFlights(flights) {
    this.flights = Array.isArray(flights) ? flights : [];

    const source = this.map?.getSource(this.sourceId);
    if (source) source.setData(this._geoJson());
  }

  fitFlights() {
    if (!this.map || !this.loaded) return false;

    const points = this.flights
      .filter((flight) => this._hasPosition(flight))
      .map((flight) => [Number(flight.lon), Number(flight.lat)]);

    if (!points.length) return false;

    if (points.length === 1) {
      this.map.flyTo({ center: points[0], zoom: 5 });
      return true;
    }

    const longitudes = points.map(([lon]) => lon);
    const latitudes = points.map(([, lat]) => lat);

    this.map.fitBounds(
      [
        [Math.min(...longitudes), Math.min(...latitudes)],
        [Math.max(...longitudes), Math.max(...latitudes)]
      ],
      { padding: 50, maxZoom: 5 }
    );

    return true;
  }

  _hasPosition(flight) {
    if (flight.lat == null || flight.lon == null) return false;
    const lat = Number(flight.lat);
    const lon = Number(flight.lon);

    return Number.isFinite(lat) && Number.isFinite(lon) &&
      lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
  }

  _geoJson() {
    const features = this.flights
      .filter((flight) => this._hasPosition(flight))
      .map((flight) => ({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [Number(flight.lon), Number(flight.lat)]
        },
        properties: {
          callsign: flight.callsign || '',
          flight_number: flight.flight_number || '',
          registration: flight.registration || '',
          aircraft_type: flight.aircraft_type || '',
          dep_icao: flight.dep_icao || '',
          arr_icao: flight.arr_icao || '',
          position_source: flight.position_source || ''
        }
      }));

    return { type: 'FeatureCollection', features };
  }

  _showPopup(event) {
    const properties = event.features?.[0]?.properties;
    if (!properties) return;

    // Use textContent rather than interpolating database data into HTML.
    const content = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent =
      properties.callsign ||
      properties.flight_number ||
      properties.registration ||
      'Active flight';
    content.append(title);

    const rows = [
      ['Route', `${properties.dep_icao || '—'} → ${properties.arr_icao || '—'}`],
      ['Aircraft', properties.aircraft_type || '—'],
      [
        'Position source',
        properties.position_source === 'device'
          ? 'Device GPS — not RFS telemetry'
          : properties.position_source || 'Reported position'
      ]
    ];

    for (const [label, value] of rows) {
      const row = document.createElement('p');
      row.textContent = `${label}: ${value}`;
      content.append(row);
    }

    new window.maplibregl.Popup({ closeButton: true })
      .setLngLat(event.lngLat)
      .setDOMContent(content)
      .addTo(this.map);
  }
}
