import { formatEventDate, formatEventPrice, googleFormUrl, isUpcoming } from './event-data.js';

const listings = document.querySelector('#listings');
const upcoming = document.querySelector('#upcoming');
const past = document.querySelector('#past');

let events = [];
let showUpcoming = true;
let loadState = 'loading';
let archiveTimer;

function eventEnd(event) {
  return Date.parse(event.endsAt || event.startsAt);
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function addDetail(list, label, value) {
  const entry = element('div');
  entry.append(element('dt', label), element('dd', value));
  list.append(entry);
}

function renderCard(event) {
  const card = element('article', '', 'event-card');
  if (/^photos\/[a-z0-9-]+\.(?:jpe?g|png)$/i.test(event.photo)) {
    const photo = new Image();
    photo.src = event.photo;
    photo.alt = event.alt || '';
    photo.loading = 'lazy';
    card.append(photo);
  }

  const starts = Date.parse(event.startsAt);
  if (Number.isFinite(starts)) {
    const time = element('time', formatEventDate(starts));
    time.dateTime = event.startsAt;
    card.append(time);
  }

  card.append(element('h3', event.title), element('p', event.description));
  const details = element('dl', '', 'event-details');
  if (Number.isFinite(event.price)) {
    addDetail(details, 'ფასი', formatEventPrice(event.price));
  }
  if (Number.isInteger(event.capacity)) {
    addDetail(details, 'ადგილების რაოდენობა', String(event.capacity));
  }
  if (details.childElementCount) card.append(details);

  const url = showUpcoming && googleFormUrl(event.formUrl);
  if (url) {
    const link = element('a', 'რეგისტრაცია', 'button primary');
    link.href = url;
    link.setAttribute('aria-label', `${event.title} — რეგისტრაცია`);
    link.addEventListener('click', (click) => {
      if (!isUpcoming(event, Date.now())) {
        click.preventDefault();
        renderEvents();
      }
    });
    card.append(link);
  }
  return card;
}

function renderEvents() {
  clearTimeout(archiveTimer);
  upcoming.setAttribute('aria-pressed', String(showUpcoming));
  past.setAttribute('aria-pressed', String(!showUpcoming));
  const now = Date.now();
  const shown = events
    .filter(event => isUpcoming(event, now) === showUpcoming)
    .sort((a, b) => {
      const difference = (Date.parse(a.startsAt) || 0) - (Date.parse(b.startsAt) || 0);
      return showUpcoming ? difference : -difference;
    });

  if (shown.length > 0) {
    listings.replaceChildren(...shown.map(renderCard));
    if (showUpcoming) {
      const nextEnd = Math.min(...shown.map(eventEnd));
      archiveTimer = setTimeout(renderEvents, Math.min(nextEnd - now, 2_147_483_647));
    }
    return;
  }

  let message = showUpcoming
    ? 'ამჟამად დაგეგმილი ღონისძიებები გამოქვეყნებული არ არის.'
    : 'არქივი ჯერ ცარიელია.';
  if (loadState === 'loading') message = 'ღონისძიებები იტვირთება…';
  if (loadState === 'error') message = 'ღონისძიებების ჩატვირთვა ვერ მოხერხდა. შეამოწმეთ ინტერნეტთან კავშირი და განაახლეთ გვერდი.';
  listings.replaceChildren(element('p', message, 'event-state'));
}

for (const tab of [upcoming, past]) {
  tab.addEventListener('click', () => {
    showUpcoming = tab === upcoming;
    renderEvents();
  });
}

renderEvents();
try {
  const response = await fetch('events.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error('Event data unavailable');
  const data = await response.json();
  if (!Array.isArray(data)) throw new TypeError('Expected an array of events');
  events = data.filter(event => event && typeof event.title === 'string');
  loadState = 'loaded';
} catch {
  loadState = 'error';
}
renderEvents();
