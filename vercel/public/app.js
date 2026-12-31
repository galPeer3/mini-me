const $ = (id) => document.getElementById(id);
const clock = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric' });
const rel = new Intl.RelativeTimeFormat('he', { numeric: 'auto' });

function ago(ms) {
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'ממש עכשיו';
  if (min === 1) return 'לפני דקה';
  if (min < 60) return rel.format(-min, 'minute');
  if (min < 120) return 'לפני שעה';
  if (min < 1440) return rel.format(-Math.floor(min / 60), 'hour');
  return rel.format(-Math.floor(min / 1440), 'day');
}

let layout;
function place(img, pos) {
  img.hidden = !pos;
  if (!pos) return;
  img.style.left = pos.x + '%';
  img.style.top = pos.y + '%';
  img.style.width = pos.w + '%';
  img.style.transform = `translate(-50%, -50%) rotate(${pos.rotate || 0}deg)`;
}

async function refresh() {
  try {
    layout ??= await (await fetch('/character/layout.json')).json();
    const res = await fetch('/api/status');
    if (res.status === 401) return location.assign('/login');
    if (!res.ok) throw new Error(res.status);
    const s = await res.json();
    const src = s.image ? '/live/' + s.image : '/character/' + s.pose;
    if ($('pose').getAttribute('src') !== src) $('pose').src = src;
    $('pose').alt = s.line;
    $('pose').hidden = false;
    document.body.dataset.pose = s.image ? 'live' : s.pose;
    place($('pilot_hat'), !s.image && s.pilotHat && layout[s.pose].pilot_hat);
    place($('mail_bag'), !s.image && s.mailBag && layout[s.pose].mail_bag);
    if ($('line').textContent !== s.line) $('line').textContent = s.line;
    const t = s.lastUpdateAt;
    const date = t && day.format(t) !== day.format(s.now) ? day.format(t) + ', ' : '';
    $('when').textContent = t ? `עדכון אחרון: ${date}${clock.format(t)} (${ago(s.now - t)})` : 'עוד לא הגיע עדכון';
  } catch {
    $('when').textContent = 'אין חיבור לשרת. מה שמוצג כאן אולי לא מעודכן';
  }
}
refresh();
setInterval(refresh, 3000);
document.addEventListener('visibilitychange', () => document.hidden || refresh());
