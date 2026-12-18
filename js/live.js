export function initLive({ supabase, mapService, heartbeatSec = 15 }) {
  const flightForm = document.getElementById('flightForm');
  const startButton = document.getElementById('startFlightBtn');
  const finishButton = document.getElementById('arriveBtn');
  const resumeButton = document.getElementById('resumeLocationBtn');
  const gpsCheckbox = document.getElementById('shareDeviceLocation');
  const searchInput = document.getElementById('searchInput');
  const flightsElement = document.getElementById('liveFlights');
  const countElement = document.getElementById('liveCount');
  const statusElement = document.getElementById('statusBox');

  let activeFlights = [];
  let currentFlight = null;
  let currentUserId = null;
  let busy = false;
  let gpsWatchId = null;
  let lastGpsWrite = 0;

  function setStatus(message, isError = false) {
    if (!statusElement) return;
    statusElement.textContent = message;
    statusElement.dataset.state = isError ? 'error' : 'info';
  }

  function updateButtons() {
    if (startButton) startButton.disabled = busy || Boolean(currentFlight);
    if (finishButton) finishButton.disabled = busy || !currentFlight;
    if (resumeButton) resumeButton.hidden = !currentFlight;
  }

  function makeFlightRow(flight) {
    const item = document.createElement('article');
    item.className = 'flight-row';
    item.setAttribute('role', 'listitem');

    const title = document.createElement('strong');
    title.className = 'flight-title';
    title.textContent =
      flight.callsign ||
      flight.flight_number ||
      flight.registration ||
      'Active flight';

    const route = document.createElement('div');
    route.className = 'flight-route';
    route.textContent = `${flight.dep_icao || '—'} → ${flight.arr_icao || '—'}`;

    const details = document.createElement('div');
    details.className = 'flight-meta';

    const hasPosition = flight.lat != null && flight.lon != null;
    const positionLabel = hasPosition
      ? (flight.position_source === 'device'
          ? 'Device GPS (not RFS telemetry)'
          : 'Reported position')
      : 'No reported position';

    details.textContent = [
      flight.aircraft_type || 'Aircraft not set',
      positionLabel
    ].join(' · ');

    item.append(title, route, details);
    return item;
  }

  function renderFlights() {
    if (!flightsElement) return;

    const query = (searchInput?.value || '').trim().toUpperCase();
    const shown = activeFlights.filter((flight) => {
      const searchable = [
        flight.callsign,
        flight.flight_number,
        flight.registration,
        flight.dep_icao,
        flight.arr_icao
      ].join(' ').toUpperCase();

      return !query || searchable.includes(query);
    });

    if (countElement) countElement.textContent = String(shown.length);

    if (!shown.length) {
      const empty = document.createElement('p');
      empty.className = 'empty-state';
      empty.textContent = query
        ? 'No active flights match that search.'
        : 'No active flights currently.';
      flightsElement.replaceChildren(empty);
    } else {
      flightsElement.replaceChildren(...shown.map(makeFlightRow));
    }

    // Search filters both the list and the map.
    mapService?.setFlights(shown);
  }

  async function loadFlights() {
    const { data, error } = await supabase
      .from('flights')
      .select(
        'id,callsign,flight_number,registration,aircraft_type,' +
        'dep_icao,arr_icao,status,lat,lon,position_source,started_at,updated_at'
      )
      .eq('status', 'airborne')
      .order('started_at', { ascending: false })
      .limit(500);

    if (error) {
      setStatus(`Live flights unavailable: ${error.message}`, true);
      console.warn(error);
      return;
    }

    activeFlights = data || [];
    renderFlights();
  }

  async function restoreCurrentFlight(userId) {
    currentUserId = userId;

    // Retain an in-memory flight on sign-out so this tab does not allow
    // another start; finishing still requires the owner to sign in again.
    if (!userId) {
      stopDeviceGps();
      updateButtons();
      return;
    }

    const { data, error } = await supabase
      .from('flights')
      .select('id,user_id,started_at')
      .eq('user_id', userId)
      .eq('status', 'airborne')
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      setStatus(`Could not restore your active flight: ${error.message}`, true);
      console.warn(error);
      return;
    }

    currentFlight = data || null;
    updateButtons();
  }

  async function requireUser() {
    const { data, error } = await supabase.auth.getUser();
    if (error) throw error;
    if (!data?.user) throw new Error('Sign in before sharing a flight.');
    return data.user;
  }

  function stopDeviceGps() {
    if (gpsWatchId !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(gpsWatchId);
    }
    gpsWatchId = null;
  }

  function startDeviceGps(flightId, userId) {
    if (!navigator.geolocation) {
      setStatus('This browser does not provide device GPS.', true);
      return;
    }

    stopDeviceGps();
    lastGpsWrite = 0;

    try {
      gpsWatchId = navigator.geolocation.watchPosition(
        async (position) => {
          const now = Date.now();
          if (now - lastGpsWrite < heartbeatSec * 1000) return;

          // Ignore extremely inaccurate readings rather than showing a misleading marker.
          if (position.coords.accuracy > 5000) return;

          lastGpsWrite = now;

          const { error } = await supabase
            .from('flights')
            .update({
              lat: position.coords.latitude,
              lon: position.coords.longitude,
              position_accuracy_m: position.coords.accuracy,
              position_source: 'device',
              updated_at: new Date().toISOString()
            })
            .eq('id', flightId)
            .eq('user_id', userId)
            .eq('status', 'airborne');

          if (error) {
            setStatus(`Device position update failed: ${error.message}`, true);
            stopDeviceGps();
          }
        },
        (error) => {
          setStatus(`Device GPS unavailable: ${error.message}`, true);
          stopDeviceGps();
        },
        { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 }
      );

      setStatus('Device GPS sharing is on. This is not RFS simulator telemetry.');
    } catch (error) {
      setStatus(`Could not start device GPS: ${error.message}`, true);
    }
  }

  flightForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!flightForm.reportValidity() || busy) return;

    const callsign = document.getElementById('callsignInput').value.trim();
    const flightNumber = document.getElementById('flightNumberInput').value.trim();
    const registration = document.getElementById('registrationInput').value.trim();
    const aircraftType = document.getElementById('aircraftTypeInput').value.trim();
    const depIcao = document.getElementById('depIcaoInput').value.trim().toUpperCase();
    const arrIcao = document.getElementById('arrIcaoInput').value.trim().toUpperCase();

    if (!/^[A-Z0-9]{4}$/.test(depIcao) || !/^[A-Z0-9]{4}$/.test(arrIcao)) {
      setStatus('Enter four-character departure and arrival ICAO codes.', true);
      return;
    }
    if (depIcao === arrIcao) {
      setStatus('Departure and arrival airports must be different.', true);
      return;
    }

    busy = true;
    updateButtons();

    try {
      if (currentFlight) throw new Error('Finish your current flight before starting another.');

      const user = await requireUser();
      const payload = {
        user_id: user.id,
        callsign,
        flight_number: flightNumber || null,
        registration: registration || null,
        aircraft_type: aircraftType || null,
        dep_icao: depIcao,
        arr_icao: arrIcao,
        status: 'airborne',
        started_at: new Date().toISOString()
      };

      const { data, error } = await supabase
        .from('flights')
        .insert(payload)
        .select('id,user_id,started_at')
        .single();

      if (error) throw error;

      currentFlight = data;
      setStatus(`Flight sharing started. Flight ID: ${data.id}`);

      if (gpsCheckbox?.checked) {
        startDeviceGps(data.id, user.id);
      }

      await loadFlights();
    } catch (error) {
      setStatus(error.message || String(error), true);
    } finally {
      busy = false;
      updateButtons();
    }
  });

  finishButton?.addEventListener('click', async () => {
    if (busy || !currentFlight) return;

    busy = true;
    updateButtons();

    try {
      const user = await requireUser();

      const { data, error } = await supabase
        .from('flights')
        .update({
          status: 'arrived',
          ended_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
        .eq('id', currentFlight.id)
        .eq('user_id', user.id)
        .eq('status', 'airborne')
        .select('id')
        .maybeSingle();

      if (error) throw error;
      if (!data) throw new Error('Flight not found or already finished.');

      stopDeviceGps();
      currentFlight = null;
      setStatus('Flight finished.');
      await loadFlights();
    } catch (error) {
      setStatus(error.message || String(error), true);
    } finally {
      busy = false;
      updateButtons();
    }
  });

  resumeButton?.addEventListener('click', () => {
    if (!currentFlight) return;
    if (!gpsCheckbox?.checked) {
      setStatus('Enable the device GPS checkbox before resuming GPS.', true);
      return;
    }
    startDeviceGps(currentFlight.id, currentFlight.user_id);
  });

  gpsCheckbox?.addEventListener('change', () => {
    if (!gpsCheckbox.checked && gpsWatchId !== null) {
      stopDeviceGps();
      setStatus('Device GPS sharing paused.');
    }
  });

  searchInput?.addEventListener('input', renderFlights);

  const channel = supabase
    .channel('rfs-live-flights')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'flights' },
      () => {
        void loadFlights();
        if (currentUserId) void restoreCurrentFlight(currentUserId);
      }
    )
    .subscribe();

  void loadFlights();

  supabase.auth.getSession().then(({ data, error }) => {
    if (error) console.warn('Session lookup failed:', error);
    void restoreCurrentFlight(data?.session?.user?.id || null);
  });

  supabase.auth.onAuthStateChange((_event, session) => {
    const userId = session?.user?.id || null;
    if (!userId) stopDeviceGps();
    void restoreCurrentFlight(userId);
  });

  setInterval(() => {
    if (document.visibilityState === 'visible') void loadFlights();
  }, 30000);

  return () => {
    stopDeviceGps();
    void supabase.removeChannel(channel);
  };
}
