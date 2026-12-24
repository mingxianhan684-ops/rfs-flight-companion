import { MapService } from './map.js';

try {
  const mapService = new MapService();
  mapService.init();
  window.skyDeltaMapService = mapService;
  console.info('[SkyDelta] Map initialization requested.');
} catch (error) {
  window.skyDeltaMapInitError = error;
  console.error('[SkyDelta] Map initialization failed:', error);

  const status = document.getElementById('statusBox');
  if (status) {
    status.textContent =
      `Map initialization failed: ${error?.message || String(error)}`;
    status.dataset.state = 'error';
  }
}
