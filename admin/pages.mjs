import { formatEventDate, formatEventPrice, isUpcoming } from '../event-data.js';

const escapedCharacters = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => escapedCharacters[character]);

function page(title, contents, { signedIn = false, installable = true } = {}) {
  return `<!doctype html>
<html lang="ka">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>${title} · ბაბუს გარგარი</title>
  ${installable ? `<meta name="theme-color" content="#fff9ed">
  <link rel="manifest" href="/manifest-admin.webmanifest">
  <link rel="icon" href="/icons/icon-192.png" type="image/png">
  <script defer src="/pwa-admin.js"></script>` : ''}
  <link rel="stylesheet" href="/fonts/fonts.css">
  <link rel="stylesheet" href="/admin/style.css">
</head>
<body>
  <header>
    <a href="/admin">ბაბუს გარგარი</a>
    ${signedIn ? '<form method="post" action="/admin/logout"><button class="quiet">გასვლა</button></form>' : ''}
  </header>
  <main>
    <h1>${title}</h1>
    ${contents}
  </main>
</body>
</html>`;
}

export function loginPage(error = '') {
  return page('ადმინისტრატორის შესვლა', `
    <form class="panel editor" method="post" action="/admin/login">
      ${error ? `<p class="notice error" role="alert">${escape(error)}</p>` : ''}
      <label>პაროლი
        <input type="password" name="password" autocomplete="current-password" maxlength="256" required>
      </label>
      <button>შესვლა</button>
    </form>`);
}

function eventAction(id, action) {
  return `/admin/events/${action}?${new URLSearchParams({ id })}`;
}

function eventForm(values, { action, revision, requireDate, requireRegistration, label }) {
  const dateRequired = requireDate ? 'required' : '';
  const registrationRequired = requireRegistration ? 'required' : '';
  return `<form class="editor" method="post" action="${escape(action)}">
          ${revision
            ? `<input type="hidden" name="revision" value="${escape(revision)}">`
            : `<input type="hidden" name="id" value="${escape(values.id)}">`}
          <label>სათაური
            <input name="title" maxlength="120" value="${escape(values.title)}" required>
          </label>
          <label>აღწერა
            <textarea name="description" maxlength="1500" rows="4" required>${escape(values.description)}</textarea>
          </label>
          <label>თარიღი და დრო (თბილისის დროით)
            <input type="datetime-local" name="startsAt" value="${escape(values.startsAt)}" ${dateRequired}>
          </label>
          <div class="fields">
            <label>ფასი (₾)
              <input type="number" name="price" inputmode="decimal" min="0" max="99999.99" step="0.01" value="${escape(values.price)}" ${registrationRequired}>
            </label>
            <label>ადგილების რაოდენობა
              <input type="number" name="capacity" inputmode="numeric" min="1" max="9999" step="1" value="${escape(values.capacity)}" ${registrationRequired}>
            </label>
          </div>
          <label>Google Forms-ის სარეგისტრაციო ბმული
            <input type="url" name="formUrl" placeholder="https://forms.gle/…" maxlength="2048" value="${escape(values.formUrl)}" ${registrationRequired}>
          </label>
          <p class="hint">${revision
            ? 'მომავალი ღონისძიებისთვის შეავსეთ ფასი, ადგილების რაოდენობა და სარეგისტრაციო ბმული.'
            : 'ფორმაში სავალდებულო ველებად დაამატეთ სახელი, ელფოსტა და ტელეფონი. მიეცით ნებისმიერ მსურველს ფორმის შევსების უფლება.'}</p>
          <div class="actions">
            <button>${label}</button>
            ${revision ? '<a class="action quiet" href="/admin">გაუქმება</a>' : ''}
          </div>
        </form>`;
}

function eventList(events, emptyMessage) {
  if (events.length === 0) return `<p class="hint">${emptyMessage}</p>`;
  const rows = events.map((event) => {
    const startsAt = Date.parse(event.startsAt);
    const details = [Number.isFinite(startsAt) ? formatEventDate(startsAt) : 'თარიღი მითითებული არ არის'];
    if (Number.isFinite(event.price)) details.push(formatEventPrice(event.price));
    if (Number.isInteger(event.capacity)) details.push(`ადგილები — ${event.capacity}`);
    return `<li>
      <strong>${escape(event.title)}</strong>
      <span>${escape(details.join(' · '))}</span>
      <div class="actions">
        <a class="action quiet" href="${escape(eventAction(event.id, 'edit'))}"
          aria-label="${escape(event.title)} — რედაქტირება">რედაქტირება</a>
        <a class="action danger-outline" href="${escape(eventAction(event.id, 'delete'))}"
          aria-label="${escape(event.title)} — წაშლა">წაშლა</a>
      </div>
    </li>`;
  });
  return `<ul class="event-list">${rows.join('')}</ul>`;
}

export function adminPage(events, values, { saved, deleted, error, listError, isRemote } = {}) {
  const now = Date.now();
  const ordered = [...events].sort((a, b) => (Date.parse(a.startsAt) || 0) - (Date.parse(b.startsAt) || 0));
  const upcoming = ordered.filter(event => isUpcoming(event, now));
  const past = ordered.filter(event => !isUpcoming(event, now)).reverse();
  const success = deleted ? 'ღონისძიება წაიშალა.' : isRemote
    ? 'ღონისძიება შენახულია.'
    : 'ღონისძიება შენახულია ადგილობრივ საიტზე.';

  return page('ღონისძიებების მართვა', `
    ${saved || deleted ? `<p class="notice" role="status">${success}${isRemote
      ? ' GitHub Pages-ზე ცვლილების ასახვას შესაძლოა რამდენიმე წუთი დასჭირდეს.'
      : ''}</p>` : ''}
    ${error ? `<p class="notice error" role="alert">${escape(error)}</p>` : ''}
    <div class="layout">
      <section class="panel">
        <h2>ღონისძიების დამატება</h2>
        ${eventForm(values, {
          action: '/admin/events',
          requireDate: true,
          requireRegistration: true,
          label: isRemote ? 'გამოქვეყნება' : 'ადგილობრივად შენახვა'
        })}
      </section>
      <div class="event-groups">
        ${listError ? '<p class="panel hint">ღონისძიებების ჩატვირთვა ვერ მოხერხდა.</p>' : `
          <section class="panel" aria-labelledby="upcoming-title">
            <h2 id="upcoming-title">მომავალი ღონისძიებები</h2>
            ${eventList(upcoming, 'მომავალი ღონისძიებები ჯერ არ არის.')}
          </section>
          <section class="panel" aria-labelledby="past-title">
            <h2 id="past-title">წარსული ღონისძიებები</h2>
            ${eventList(past, 'არქივი ჯერ ცარიელია.')}
          </section>`}
      </div>
    </div>`, { signedIn: true });
}

export function editEventPage(event, values, revision, error) {
  return page('ღონისძიების რედაქტირება', `
    ${error ? `<p class="notice error" role="alert">${escape(error)}</p>` : ''}
    <section class="panel event-editor">
      ${eventForm(values, {
        action: eventAction(event.id, 'edit'), revision,
        requireDate: Boolean(event.startsAt),
        requireRegistration: false,
        label: 'ცვლილებების შენახვა'
      })}
    </section>`, { signedIn: true });
}

export function deleteEventPage(event, revision, error) {
  return page('ღონისძიების წაშლა', `
    ${error ? `<p class="notice error" role="alert">${escape(error)}</p>` : ''}
    <section class="panel event-editor">
      <h2>${escape(event.title)}</h2>
      <p>ღონისძიება საჯარო საიტიდან წაიშლება.</p>
      <form class="actions confirm" method="post" action="${escape(eventAction(event.id, 'delete'))}">
        <input type="hidden" name="revision" value="${escape(revision)}">
        <a class="action quiet" href="/admin">გაუქმება</a>
        <button class="danger">წაშლის დადასტურება</button>
      </form>
    </section>`, { signedIn: true });
}

export function errorPage(message) {
  return page('მოთხოვნის შეცდომა', `<p class="notice error">${escape(message)}</p><a href="/admin">ადმინისტრირების გვერდზე დაბრუნება</a>`, { installable: false });
}
