const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function setupPage(error?: string): string {
  return shell(`<p>יצירת המשתמש הראשון</p><form method="post" action="/setup">
    <label for="c">קוד הקמה</label><input id="c" name="code" autocomplete="off" autocapitalize="none" dir="ltr" required>
    <label for="u">שם משתמש</label><input id="u" name="username" autocomplete="username" autocapitalize="none" dir="ltr" required>
    <label for="p">סיסמה, 12 תווים לפחות</label><input id="p" name="password" type="password" autocomplete="new-password" minlength="12" dir="ltr" required>
    ${error ? `<p class="err" role="alert">${esc(error)}</p>` : ''}<button>יצירה</button></form>`);
}

export function loginPage(o: { pending?: string; host?: string; error?: string; fatal?: string }): string {
  const form = o.fatal ? `<p class="err" role="alert">${esc(o.fatal)}</p>` : `
    ${o.pending ? `<p>אחרי הכניסה, <bdi>${esc(o.host ?? '')}</bdi> יוכל לעדכן את הסטטוס שלך. רק אם ההתחלה הייתה אצלך.</p>` : ''}
    <form method="post" action="${o.pending ? '/oauth/login' : '/login'}">
      ${o.pending ? `<input type="hidden" name="pending" value="${esc(o.pending)}">` : ''}
      <label for="u">שם משתמש</label><input id="u" name="username" autocomplete="username" autocapitalize="none" dir="ltr" required>
      <label for="p">סיסמה</label><input id="p" name="password" type="password" autocomplete="current-password" dir="ltr" required>
      ${o.error ? `<p class="err" role="alert">${esc(o.error)}</p>` : ''}
      <button>${o.pending ? 'כניסה וחיבור' : 'כניסה'}</button>
    </form>`;
  return shell(form);
}

function shell(body: string): string {
  return `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mini-Me</title><link rel="icon" href="/icon.svg"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="stylesheet" href="/style.css"><main class="login"><h1><bdi>Mini-Me</bdi></h1>${body}</main></html>`;
}
