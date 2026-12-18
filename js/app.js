// js/app.js
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// 第一步：立刻初始化，挂到 window
window.sb = createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true }
});

// 第二步：用 await import（动态导入不会被提升，确保 window.sb 已存在）
const { initAuthUI } = await import('./auth.js');
const { initLive }   = await import('./live.js');
const { initChat }   = await import('./chat.js');

// UTC 时钟
const clockEl = document.getElementById('utcClock');
if (clockEl) {
  const tick = () => {
    clockEl.textContent = 'UTC ' + new Date().toISOString().replace('T',' ').slice(0,19);
  };
  tick();
  setInterval(tick, 1000);
}

// 语言切换
const langBtn = document.getElementById('langBtn');
if (langBtn) {
  window.appLang = 'en';
  langBtn.addEventListener('click', () => {
    window.appLang = window.appLang === 'en' ? 'zh' : 'en';
    langBtn.textContent = window.appLang === 'en' ? 'EN/中文' : '中文/EN';
  });
}

// 地图
const tryMap = () => {
  if (!window.maplibregl) { setTimeout(tryMap, 100); return; }
  window.map = new window.maplibregl.Map({
    container: 'map',
    style: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
    center: [120, 30],
    zoom: 3
  });
};
tryMap();

// 版本号
const verEl = document.getElementById('appVersion');
if (verEl) verEl.textContent = window.APP_VERSION ? `v${window.APP_VERSION}` : '';

// 启动模块
initAuthUI();
initLive();
initChat();
