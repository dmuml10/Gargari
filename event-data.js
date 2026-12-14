const months = [
  'იანვარი', 'თებერვალი', 'მარტი', 'აპრილი', 'მაისი', 'ივნისი',
  'ივლისი', 'აგვისტო', 'სექტემბერი', 'ოქტომბერი', 'ნოემბერი', 'დეკემბერი'
];
const tbilisiTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Tbilisi', year: 'numeric', month: 'numeric', day: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

function dateParts(timestamp) {
  return Object.fromEntries(tbilisiTime.formatToParts(timestamp).map(({ type, value }) => [type, value]));
}

export function formatEventDate(timestamp) {
  const parts = dateParts(timestamp);
  return `${Number(parts.day)} ${months[Number(parts.month) - 1]}, ${parts.year} · ${parts.hour}:${parts.minute}`;
}

export function eventDateInput(startsAt) {
  const timestamp = Date.parse(startsAt);
  if (!Number.isFinite(timestamp)) return '';
  const { year, month, day, hour, minute } = dateParts(timestamp);
  const pad = value => value.padStart(2, '0');
  return `${year.padStart(4, '0')}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}`;
}

export function isUpcoming(event, now) {
  return !event.archived && Date.parse(event.endsAt || event.startsAt) > now;
}

export function formatEventPrice(price) {
  if (price === 0) return 'უფასო';
  const amount = Number.isInteger(price) ? String(price) : price.toFixed(2).replace('.', ',');
  return `${amount} ₾`;
}

export function googleFormUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;

  const shortLink = url.hostname === 'forms.gle' && /^\/[\w-]+\/?$/.test(url.pathname);
  const fullLink = url.hostname === 'docs.google.com' &&
    /^\/forms\/(?:u\/\d+\/)?d\/(?:e\/)?[\w-]+\/viewform\/?$/.test(url.pathname);
  return shortLink || fullLink ? url.href : null;
}
