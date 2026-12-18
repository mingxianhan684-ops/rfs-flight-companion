export function initChat(supabase) {
  const box = document.getElementById('chatBox');
  const form = document.getElementById('chatForm');
  const input = document.getElementById('chatInput');
  const sendButton = document.getElementById('chatSendBtn');
  const status = document.getElementById('chatStatus');

  function setStatus(message, isError = false) {
    if (!status) return;
    status.textContent = message;
    status.dataset.state = isError ? 'error' : 'info';
  }

  function makeMessage(row) {
    const wrapper = document.createElement('div');
    wrapper.className = 'chat-row';

    const time = document.createElement('time');
    if (row.created_at) time.dateTime = row.created_at;

    const parsedDate = row.created_at ? new Date(row.created_at) : null;
    time.textContent = parsedDate && !Number.isNaN(parsedDate.getTime())
      ? `${parsedDate.toISOString().slice(11, 16)}Z`
      : '';

    const author = document.createElement('strong');
    author.textContent = row.user_id
      ? `Pilot ${String(row.user_id).slice(0, 6)}`
      : 'Pilot';

    const message = document.createElement('span');
    message.textContent = row.message || '';

    wrapper.append(time, author, message);
    return wrapper;
  }

  async function loadLatest() {
    if (!box) return;

    const { data, error } = await supabase
      .from('chat_messages')
      .select('id,user_id,message,created_at')
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      setStatus(`Chat unavailable: ${error.message}`, true);
      console.warn(error);
      return;
    }

    const messages = (data || []).reverse().map(makeMessage);
    box.replaceChildren(...messages);
    box.scrollTop = box.scrollHeight;
  }

  form?.addEventListener('submit', async (event) => {
    event.preventDefault();

    const message = input?.value.trim();
    if (!message) return;
    if (message.length > 500) {
      setStatus('Messages are limited to 500 characters.', true);
      return;
    }

    if (sendButton) sendButton.disabled = true;

    try {
      const { data, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!data?.user) throw new Error('Sign in to send a message.');

      const { error } = await supabase
        .from('chat_messages')
        .insert({ user_id: data.user.id, message });

      if (error) throw error;

      input.value = '';
      setStatus('');
      await loadLatest();
    } catch (error) {
      setStatus(error.message || String(error), true);
    } finally {
      if (sendButton) sendButton.disabled = false;
    }
  });

  const channel = supabase
    .channel('rfs-chat-messages')
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'chat_messages' },
      () => void loadLatest()
    )
    .subscribe();

  void loadLatest();

  setInterval(() => {
    if (document.visibilityState === 'visible') void loadLatest();
  }, 30000);

  return () => void supabase.removeChannel(channel);
}
