// js/app.js
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3';

// 1) 初始化 Supabase：只做一次，放到 window 上
if (!window.SUPABASE_URL || !window.SUPABASE_ANON_KEY) {
  throw new Error('Missing SUPABASE_URL / SUPABASE_ANON_KEY in js/config.js');
}

window.sb = createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true }
});

// 2) 导入功能模块（不再 import sb）
import { initAuthUI } from './auth.js';
import { initLive } from './live.js';
import { initChat } from './chat.js';

// 3) UTC Clock
function startUtcClock() {
  const el = document.getElementById('utcClock');
  if (!el) return;

  const tick = () => {
    const d = new Date();
    // iOS Safari 兼容：toISOString 稳
    const iso = d.toISOString().replace('T', ' ').slice(0, 19);
    el.textContent = `UTC ${iso}`;
  };
  tick();
  setInterval(tick, 1000);
}

// 4) 简单语言按钮（先做最小可用：只切换标识；翻译文件后面再接）
function initLang() {
  const btn = document.getElementById('langBtn');
  if (!btn) return;

  window.appLang = window.appLang || 'en';
  const render = () => {
    btn.textContent = window.appLang === 'en' ? 'EN/中文' : '中文/EN';
    document.documentElement.lang = window.appLang === 'en' ? 'en' : 'zh';
  };

  btn.addEventListener('click', () => {
    window.appLang = window.appLang === 'en' ? 'zh' : 'en';
    render();
  });

  render();
}

// 5) Map init（最小：能显示底图即可）
function initMap() {
  const mapDiv = document.getElementById('map');
  if (!mapDiv) return;

  const waitForMapLibre = async () => {
    for (let i = 0; i < 50; i++) {
      if (window.maplibregl) return true;
      await new Promise(r => setTimeout(r, 50));
    }
    return false;
  };

  waitForMapLibre().then(ok => {
    if (!ok) {
      console.warn('MapLibre not loaded.');
      return;
    }
    const map = new window.maplibregl.Map({
      container: 'map',
      style: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
      center: [120, 30],
      zoom: 3
    });

    window.map = map;
  });
}

function setVersion() {
  const el = document.getElementById('appVersion');
  if (el) el.textContent = window.APP_VERSION ? `v${window.APP_VERSION}` : '';
}

function setStatus(msg) {
  const el = document.getElementById('statusBox');
  if (el) el.textContent = msg;
}

(async function main() {
  setVersion();
  startUtcClock();
  initLang();
  initMap();

  setStatus('Loading…');

  initAuthUI();
  initLive();
  initChat();

  setStatus('Ready.');
})();
