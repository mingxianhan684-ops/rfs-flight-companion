// js/app.js
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// ① 第一件事：初始化 sb，挂到 window
window.sb = createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true }
});

// ② 功能初始化（放在 async 函数里，确保 sb 已经挂好）
async function main() {
  // 动态 import，避免 hoisting 问题
  const { initAuthUI } = await import('./auth.js');
  const { initLive }   = await import('./live.js');
  const { initChat }   = await import('./chat.js');

  startUtcClock();
  initLang();
  initMap();
  initAuthUI();
  initLive();
  initChat();

  document.getElementById('appVersion').textContent =
    window.APP_VERSION ? `v${window.APP_VERSION}` : '';
}

function startUtcClock() {
  const el = document.getElementById('utcClock');
  if (!el) return;
  const tick = () => {
    el.textContent = 'UTC ' + new Date().toISOString().replace('T',' ').slice(0,19);
  };
  tick();
  setInterval(tick, 1000);
}

function initLang() {
  const btn = document.getElementById('langBtn');
  if (!btn) return;
  window.appLang = 'en';
  btn.addEventListener('click', () => {
    window.appLang = window.appLang === 'en' ? 'zh' : 'en';
    btn.textContent = window.appLang === 'en' ? 'EN/中文' : '中文/EN';
  });
}

function initMap() {
  const tryInit = () => {
    if (!window.maplibregl) { setTimeout(tryInit, 100); return; }
    window.map = new window.maplibregl.Map({
      container: 'map',
      style: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
      center: [120, 30],
      zoom: 3
    });
  };
  tryInit();
}

main();
