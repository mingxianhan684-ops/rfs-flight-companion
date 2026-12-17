// js/live.js
export function initLive() {
  const sb = window.sb;

  const departBtn = document.getElementById('departBtn');
  const arriveBtn = document.getElementById('arriveBtn');

  const setStatus = (msg) => {
    const el = document.getElementById('statusBox');
    if (el) el.textContent = msg;
  };

  async function requireUser() {
    const { data } = await sb.auth.getUser();
    if (!data?.user) throw new Error('Not signed in.');
    return data.user;
  }

  if (departBtn) {
    departBtn.addEventListener('click', async () => {
      try {
        const user = await requireUser();

        // 先用最少字段写入，保证不因 schema 变动挂掉
        const flight = {
          user_id: user.id,
          status: 'airborne',
          dep_icao: 'ZBAA',
          arr_icao: 'VHHH',
          // 可选字段（如果你表里有）
          started_at: new Date().toISOString()
        };

        const { data, error } = await sb
          .from('flights')
          .insert(flight)
          .select('*')
          .single();

        if (error) throw error;

        window.currentFlight = data;
        setStatus(`Departed. flight_id=${data.id}`);
      } catch (e) {
        alert(e.message || String(e));
      }
    });
  }

  if (arriveBtn) {
    arriveBtn.addEventListener('click', async () => {
      try {
        const user = await requireUser();
        const f = window.currentFlight;
        if (!f?.id) throw new Error('No active flight in this tab.');

        const { error } = await sb
          .from('flights')
          .update({ status: 'arrived', ended_at: new Date().toISOString() })
          .eq('id', f.id)
          .eq('user_id', user.id);

        if (error) throw error;

        setStatus(`Arrived. flight_id=${f.id}`);
        window.currentFlight = null;
      } catch (e) {
        alert(e.message || String(e));
      }
    });
  }
}
