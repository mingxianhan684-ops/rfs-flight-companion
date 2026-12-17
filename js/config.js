// js/config.js
// 全局配置：必须是 window.*，不要用 const/let（否则 module 看不到）

window.SUPABASE_URL = 'https://gkxrobzjwwenezxxptnd.supabase.co';
window.SUPABASE_ANON_KEY = 'sb_publishable_pZXahdGzAib3Z-IcHUXAQA_msaHxqr9';

// 版本号随便写，方便你在页面角落显示/排查缓存
window.APP_VERSION = '1.0.0-beta.0';

// 语言默认：auto / en / zh
window.DEFAULT_LANG = 'auto';

// Live 心跳（秒）
window.LIVE_HEARTBEAT_SEC = 15;
