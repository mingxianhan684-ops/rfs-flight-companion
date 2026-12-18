import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { initAuthUI } from './auth.js';
import { initLive } from './live.js';
import { initChat } from './chat.js';
import { MapService } from './map.js';

const statusBox = document.getElementById('statusBox');

if (!window.SUPABASE_URL || !window.SUPABASE_ANON_KEY) {
  if (statusBox) statusBox.textContent = 'Missing Supabase configuration.';
  throw new Error('Set SUPABASE_URL and SUPABASE_ANON_KEY in js/config.js');
}

const supabase = createClient(
  window.SUPABASE_URL,
  window.SUPABASE_ANON_KEY,
  { auth: { persistSession: true, autoRefreshToken: true } }
);

const mapService = new MapService();

try {
  mapService.init();
} catch (error) {
  if (statusBox) statusBox.textContent = `Map unavailable: ${error.message}`;
  console.error(error);
}

initAuthUI(supabase);
initLive({
  supabase,
  mapService,
  heartbeatSec: Number(window.LIVE_HEARTBEAT_SEC) || 15
});
initChat(supabase);

const versionEl = document.getElementById('appVersion');
if (versionEl) versionEl.textContent = `v${window.APP_VERSION || '1.1.0-beta.0'}`;

const clockEl = document.getElementById('utcClock');
if (clockEl) {
  const updateClock = () => {
    clockEl.textContent = `UTC ${new Date().toISOString().slice(11, 19)}`;
  };
  updateClock();
  setInterval(updateClock, 1000);
}

// Static UI labels only. This is a language toggle, not machine translation.
const translations = {
  en: {
    appTitle: 'RFS Flight Companion',
    searchTitle: 'Search active flights',
    searchPlaceholder: 'Callsign, registration, flight number, or ICAO',
    shareTitle: 'Share a flight',
    callsign: 'Callsign',
    flightNumber: 'Flight number',
    registration: 'Registration',
    aircraft: 'Aircraft',
    departure: 'Departure ICAO',
    arrival: 'Arrival ICAO',
    publicNotice: 'I understand that an active flight and its shared position appear on the shared map.',
    gpsNotice: 'Share this device’s GPS position (not RFS simulator telemetry).',
    startSharing: 'Start sharing',
    finishFlight: 'Finish flight',
    resumeGps: 'Resume device GPS',
    liveTitle: 'Live flights',
    fitFlights: 'Fit map',
    chatTitle: 'Community chat',
    chatPlaceholder: 'Write a message…',
    send: 'Send',
    mapNote: 'Markers show reported positions. Device GPS is not RFS simulator telemetry.'
  },
  zh: {
    appTitle: 'RFS 飞行伴侣',
    searchTitle: '搜索活动航班',
    searchPlaceholder: '呼号、注册号、航班号或 ICAO 代码',
    shareTitle: '共享航班',
    callsign: '呼号',
    flightNumber: '航班号',
    registration: '注册号',
    aircraft: '机型',
    departure: '出发机场 ICAO',
    arrival: '到达机场 ICAO',
    publicNotice: '我了解：活动航班及其共享位置会显示在共享地图上。',
    gpsNotice: '共享此设备的 GPS 位置（不是 RFS 模拟器遥测）。',
    startSharing: '开始共享',
    finishFlight: '结束航班',
    resumeGps: '恢复设备 GPS',
    liveTitle: '实时航班',
    fitFlights: '缩放至航班',
    chatTitle: '社区聊天室',
    chatPlaceholder: '输入消息…',
    send: '发送',
    mapNote: '标记显示已报告的位置。设备 GPS 不是 RFS 模拟器遥测。'
  }
};

function applyLanguage(language) {
  const dictionary = translations[language];
  if (!dictionary) return;

  document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
  window.appLang = language;

  document.querySelectorAll('[data-i18n]').forEach((element) => {
    const value = dictionary[element.dataset.i18n];
    if (value) element.textContent = value;
  });

  document.querySelectorAll('[data-i18n-placeholder]').forEach((element) => {
    const value = dictionary[element.dataset.i18nPlaceholder];
    if (value) element.placeholder = value;
  });

  const button = document.getElementById('langBtn');
  if (button) button.textContent = language === 'en' ? '中文' : 'English';

  try {
    localStorage.setItem('rfs-lang', language);
  } catch {
    // Storage may be disabled; the current page still works.
  }
}

let initialLanguage = 'en';
try {
  const saved = localStorage.getItem('rfs-lang');
  if (saved === 'en' || saved === 'zh') {
    initialLanguage = saved;
  } else if (window.DEFAULT_LANG === 'auto') {
    initialLanguage = navigator.language?.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  } else if (window.DEFAULT_LANG === 'zh' || window.DEFAULT_LANG === 'en') {
    initialLanguage = window.DEFAULT_LANG;
  }
} catch {
  initialLanguage = navigator.language?.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

applyLanguage(initialLanguage);

document.getElementById('langBtn')?.addEventListener('click', () => {
  applyLanguage(window.appLang === 'en' ? 'zh' : 'en');
});
