export function initAuthUI(supabase) {
  const signInButton = document.getElementById('signInBtn');
  const signOutButton = document.getElementById('signOutBtn');
  const status = document.getElementById('authStatus');

  function render(session) {
    const signedIn = Boolean(session?.user);

    if (signInButton) signInButton.hidden = signedIn;
    if (signOutButton) signOutButton.hidden = !signedIn;

    if (status) {
      status.textContent = signedIn
        ? (session.user.email || 'Signed in')
        : 'Not signed in';
    }
  }

  async function loadSession() {
    const { data, error } = await supabase.auth.getSession();
    if (error) {
      if (status) status.textContent = `Auth unavailable: ${error.message}`;
      return;
    }
    render(data.session);
  }

  signInButton?.addEventListener('click', async () => {
    const email = window.prompt('Email address for a sign-in link:')?.trim();
    if (!email) return;

    signInButton.disabled = true;

    try {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: location.origin }
      });

      if (error) throw error;
      if (status) status.textContent = 'Sign-in link sent. Check your email.';
    } catch (error) {
      if (status) status.textContent = error.message || String(error);
    } finally {
      signInButton.disabled = false;
    }
  });

  signOutButton?.addEventListener('click', async () => {
    const { error } = await supabase.auth.signOut();
    if (error) {
      if (status) status.textContent = error.message;
    }
  });

  supabase.auth.onAuthStateChange((_event, session) => render(session));
  void loadSession();
}
