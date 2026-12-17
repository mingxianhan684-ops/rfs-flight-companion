// js/auth.js
export function initAuthUI() {
  const sb = window.sb;

  const signInBtn = document.getElementById('signInBtn');
  const signOutBtn = document.getElementById('signOutBtn');

  const applyAuthUI = (session) => {
    const authed = !!session;
    if (signInBtn) signInBtn.style.display = authed ? 'none' : '';
    if (signOutBtn) signOutBtn.style.display = authed ? '' : 'none';
  };

  // 初始状态
  sb.auth.getSession().then(({ data }) => {
    applyAuthUI(data.session);
  });

  // 监听登录状态变化
  sb.auth.onAuthStateChange((_event, session) => {
    applyAuthUI(session);
  });

  if (signInBtn) {
    signInBtn.addEventListener('click', async () => {
      const email = prompt('Email:');
      if (!email) return;

      const { error } = await sb.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: location.href }
      });

      if (error) alert(error.message);
      else alert('Magic link sent. Check your email.');
    });
  }

  if (signOutBtn) {
    signOutBtn.addEventListener('click', async () => {
      const { error } = await sb.auth.signOut();
      if (error) alert(error.message);
    });
  }
}
