const translations = {
  en: {
    languageLabel: 'Language',
    notSignedIn: 'Not signed in',
    signIn: 'Sign in',
    signOut: 'Sign out',
    mapHeading: 'Live flight map',
    mapHelp: 'Map startup is independent of Supabase',
    sharingHeading: 'Flight sharing',
    sharingHelp: 'Create a flight record and share its current status.',
    callsignLabel: 'Callsign',
    callsignPlaceholder: 'Your callsign',
    flightNumberLabel: 'Flight number',
    flightNumberPlaceholder: 'Optional',
    registrationLabel: 'Registration',
    registrationPlaceholder: 'Aircraft registration',
    aircraftTypeLabel: 'Aircraft type',
    aircraftTypePlaceholder: 'Aircraft type',
    departureLabel: 'Departure ICAO',
    departurePlaceholder: 'e.g. ZBAA',
    arrivalLabel: 'Arrival ICAO',
    arrivalPlaceholder: 'e.g. VHHH',
    startSharing: 'Start sharing',
    finish: 'Finish',
    resumeGps: 'Resume GPS',
    shareGps: 'Share device GPS position',
    gpsNote: 'Device GPS is not RFS simulator telemetry.',
    liveHeading: 'Active flights',
    activeFlightsLabel: 'Count',
    searchLabel: 'Search active flights',
    searchPlaceholder: 'Callsign, registration, flight number or ICAO',
    loadingFlights: 'Loading flights…',
    chatHeading: 'Community chat',
    chatHelp: 'Sign in to send a message.',
    chatMessageLabel: 'Message',
    chatPlaceholder: 'Write a message',
    send: 'Send',
    footerNote: 'SkyDelta beta',
    missingSupabase:
      'Supabase is not configured. Map startup is independent; sign-in, live flights, and chat are disabled.'
  },

  zh: {
    languageLabel: '语言',
    notSignedIn: '尚未登录',
    signIn: '登录',
    signOut: '退出登录',
    mapHeading: '实时航班地图',
    mapHelp: '地图启动不依赖 Supabase',
    sharingHeading: '航班分享',
    sharingHelp: '创建航班记录并分享当前状态。',
    callsignLabel: '呼号',
    callsignPlaceholder: '输入你的呼号',
    flightNumberLabel: '航班号',
    flightNumberPlaceholder: '可选',
    registrationLabel: '飞机注册号',
    registrationPlaceholder: '飞机注册号',
    aircraftTypeLabel: '机型',
    aircraftTypePlaceholder: '输入机型',
    departureLabel: '出发机场 ICAO',
    departurePlaceholder: '例如 ZBAA',
    arrivalLabel: '到达机场 ICAO',
    arrivalPlaceholder: '例如 VHHH',
    startSharing: '开始分享',
    finish: '结束',
    resumeGps: '恢复 GPS',
    shareGps: '分享设备 GPS 位置',
    gpsNote: '设备 GPS 不是 RFS 模拟器遥测数据。',
    liveHeading: '正在飞行的航班',
    activeFlightsLabel: '数量',
    searchLabel: '搜索正在飞行的航班',
    searchPlaceholder: '呼号、注册号、航班号或 ICAO',
    loadingFlights: '正在加载航班…',
    chatHeading: '社区聊天',
    chatHelp: '登录后即可发送消息。',
    chatMessageLabel: '消息',
    chatPlaceholder: '输入消息',
    send: '发送',
    footerNote: 'SkyDelta 测试版',
    missingSupabase:
      '尚未配置 Supabase。地图仍会独立启动；登录、实时航班和聊天暂不可用。'
  }
};

const languageSelect = document.getElementById('languageSelect');
const statusElement = document.getElementById('statusBox');

function resolveLanguage(choice) {
  if (choice === 'zh') return 'zh';
  if (choice === 'en') return 'en';

  const browserLanguage =
    typeof navigator !== 'undefined' ? navigator.language || '' : '';

  return browserLanguage.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

function applyLanguage(choice) {
  const language = resolveLanguage(choice);
  const dictionary = translations[language];

  document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';

  document.querySelectorAll('[data-i18n]').forEach((element) => {
    const key = element.dataset.i18n;
    if (dictionary[key] !== undefined) {
      element.textContent = dictionary[key];
    }
  });

  document.querySelectorAll('[data-i18n-placeholder]').forEach((element) => {
    const key = element.dataset.i18nPlaceholder;
    if (dictionary[key] !== undefined) {
      element.setAttribute('placeholder', dictionary[key]);
    }
  });

  return language;
}

function readSavedLanguage() {
  try {
    const saved = localStorage.getItem('skydelta-language');
    if (saved === 'auto' || saved === 'en' || saved === 'zh') {
      return saved;
    }
  } catch (error) {
    console.warn('[SkyDelta] Could not read saved language preference:', error);
  }

  const configured = String(window.DEFAULT_LANG || 'auto');
  return configured === 'en' || configured === 'zh' ? configured : 'auto';
}

let currentLanguage = readSavedLanguage();

if (languageSelect) {
  languageSelect.value = currentLanguage;
}

currentLanguage = applyLanguage(currentLanguage);

languageSelect?.addEventListener('change', () => {
  currentLanguage = applyLanguage(languageSelect.value);

  try {
    localStorage.setItem('skydelta-language', languageSelect.value);
  } catch (error) {
    console.warn('[SkyDelta] Could not save language preference:', error);
  }
});

const versionElement = document.getElementById('appVersion');
if (versionElement && window.APP_VERSION) {
  versionElement.textContent = ` · ${window.APP_VERSION}`;
}

function setStatus(message, isError = false) {
  if (!statusElement) return;

  statusElement.textContent = message;
  statusElement.dataset.state = isError ? 'error' : 'info';
}
function initializeRoutePlannerOnExistingMap(supabase, mapService) {
  const map = mapService?.map;

  if (!map) {
    console.warn(
      '[SkyDelta] Route planner skipped: the existing MapLibre map is unavailable.'
    );
    return;
  }

  const startPlanner = async () => {
    try {
      const { initRoutePlanner } = await import('./planner.js');

      if (typeof initRoutePlanner !== 'function') {
        throw new Error('js/planner.js does not export initRoutePlanner().');
      }

      await initRoutePlanner({ supabase, map });
      console.info('[SkyDelta] Route planner initialized.');
    } catch (error) {
      console.error('[SkyDelta] Route planner initialization failed:', error);

      const plannerStatus = document.getElementById('planner-status');
      if (plannerStatus) {
        plannerStatus.textContent =
          `Route planner unavailable: ${error?.message || String(error)}`;
        plannerStatus.dataset.state = 'error';
      }
    }
  };

  // MapService.loaded is set by the existing map's "load" handler.
  // Wait for that handler so planner layers are added to the ready map style.
  if (mapService.loaded) {
    void startPlanner();
  } else {
    map.once('load', () => {
      void startPlanner();
    });
  }
}

async function startApplication() {
  let mapService = null;

  // Start the map before checking Supabase configuration.
  try {
    const { MapService } = await import('./map.js');

    mapService = new MapService();
    await mapService.init();

    window.skyDeltaMapService = mapService;
    console.info('[SkyDelta] Map initialization requested.');
  } catch (error) {
    window.skyDeltaMapInitError = error;
    console.error('[SkyDelta] Map initialization failed:', error);
    setStatus(
      `Map initialization failed: ${error?.message || String(error)}`,
      true
    );
  }

  const supabaseUrl = String(window.SUPABASE_URL || '').trim();
  const supabaseAnonKey = String(window.SUPABASE_ANON_KEY || '').trim();

  if (!supabaseUrl || !supabaseAnonKey) {
    console.warn(
      '[SkyDelta] Supabase configuration is missing; auth, live flights, and chat are disabled.'
    );

    // Do not replace a map initialization error with the Supabase notice.
    if (!window.skyDeltaMapInitError) {
      const message =
        currentLanguage === 'zh'
          ? translations.zh.missingSupabase
          : translations.en.missingSupabase;

      setStatus(message);
    }

    return;
  }

  try {
    const [
      supabaseModule,
      authModule,
      liveModule,
      chatModule
    ] = await Promise.all([
      import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm'),
      import('./auth.js'),
      import('./live.js'),
      import('./chat.js')
    ]);

    if (typeof supabaseModule.createClient !== 'function') {
      throw new Error('Supabase client library did not load correctly.');
    }

const supabase = supabaseModule.createClient(
  supabaseUrl,
  supabaseAnonKey
);
window.skyDeltaSupabase = supabase;

// 使用已经创建的 Supabase client 和 MapService 中的现有地图。
initializeRoutePlannerOnExistingMap(supabase, mapService);

const initializers = [
      ['auth', () => authModule.initAuthUI(supabase)],
      [
        'live flights',
        () =>
          liveModule.initLive({
            supabase,
            mapService,
            heartbeatSec: Number(window.LIVE_HEARTBEAT_SEC) || 15
          })
      ],
      ['chat', () => chatModule.initChat(supabase)]
    ];

    for (const [featureName, initialize] of initializers) {
      try {
        initialize();
      } catch (error) {
        console.error(
          `[SkyDelta] Could not initialize ${featureName}:`,
          error
        );
      }
    }

    console.info('[SkyDelta] Supabase features initialized.');
  } catch (error) {
    console.error('[SkyDelta] Supabase features failed to initialize:', error);
    setStatus(
      `Supabase features unavailable: ${error?.message || String(error)}`,
      true
    );
  }
}

void startApplication();
