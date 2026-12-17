// js/chat.js
export function initChat() {
  const sb = window.sb;

  const box = document.getElementById('chatBox');
  const input = document.getElementById('chatInput');
  const sendBtn = document.getElementById('chatSendBtn');

  const renderMsgs = (rows) => {
    if (!box) return;
    box.innerHTML = rows.map(r => {
      const t = (r.created_at || '').replace('T',' ').slice(0,19);
      const who = r.display_name || r.user_id?.slice(0, 6) || 'user';
      const msg = (r.message || '').replace(/</g,'&lt;');
      return `<div class="chatRow"><span class="muted">${t}</span> <strong>${who}</strong>: ${msg}</div>`;
    }).join('');
    box.scrollTop = box.scrollHeight;
  };

  async function loadLatest() {
    const { data, error } = await sb
      .from('chat_messages')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(30);

    if (error) {
      console.warn(error);
      return;
    }
    renderMsgs((data || []).reverse());
  }

  async function send() {
    try {
      const { data: u } = await sb.auth.getUser();
      if (!u?.user) throw new Error('Not signed in.');
      if (!input || !input.value.trim()) return;

      const payload = {
        user_id: u.user.id,
        message: input.value.trim()
      };

      const { error } = await sb.from('chat_messages').insert(payload);
      if (error) throw error;

      input.value = '';
      await loadLatest();
    } catch (e) {
      alert(e.message || String(e));
    }
  }

  if (sendBtn) sendBtn.addEventListener('click', send);
  if (input) input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') send();
  });

  loadLatest();
  setInterval(loadLatest, 5000);
}
