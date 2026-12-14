import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { googleFormUrl } from '../event-data.js';
import { adminPage, errorPage, loginPage } from './pages.mjs';
import { createEventStore } from './store.mjs';

const {
  GARGARI_ADMIN_PASSWORD: password,
  GARGARI_GITHUB_REPOSITORY: repository,
  GARGARI_GITHUB_TOKEN: token,
  GARGARI_GITHUB_BRANCH: branch = 'main',
  GARGARI_PORT = '8080',
  GARGARI_ADMIN_ORIGIN: externalOrigin
} = process.env;

if (!password || password.length < 12 || password.length > 256) {
  throw new Error('Set GARGARI_ADMIN_PASSWORD to a password of 12–256 characters.');
}
if ((repository || token) && (!/^[\w.-]+\/[\w.-]+$/.test(repository || '') || !token || !branch.trim())) {
  throw new Error('Set GARGARI_GITHUB_REPOSITORY (owner/repo), GARGARI_GITHUB_TOKEN, and a publishing branch.');
}

const port = Number(GARGARI_PORT);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid GARGARI_PORT.');
const localOrigin = `http://127.0.0.1:${port}`;
const adminOrigin = new URL(externalOrigin || localOrigin);
if (externalOrigin && (adminOrigin.protocol !== 'https:' || adminOrigin.origin !== externalOrigin)) {
  throw new Error('GARGARI_ADMIN_ORIGIN must be an HTTPS origin without a path or trailing slash.');
}

const store = createEventStore(repository, branch, token);
const passwordDigest = createHash('sha256').update(password).digest();
const sessions = new Map();
const sessionSeconds = 8 * 60 * 60;
let failedLogins = 0;
let loginWindowEnds = 0;

const html = 'text/html; charset=utf-8';
const json = 'application/json; charset=utf-8';
const files = {
  '/': ['../index.html', html],
  '/index.html': ['../index.html', html],
  '/events.js': ['../events.js', 'text/javascript; charset=utf-8'],
  '/event-data.js': ['../event-data.js', 'text/javascript; charset=utf-8'],
  '/fonts/fonts.css': ['../fonts/fonts.css', 'text/css; charset=utf-8'],
  '/fonts/noto-sans-georgian.ttf': ['../fonts/noto-sans-georgian.ttf', 'font/ttf'],
  '/admin/style.css': ['./style.css', 'text/css; charset=utf-8']
};

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function respond(response, status, body, type = html) {
  response.writeHead(status, { 'Content-Type': type });
  response.end(body);
}

function redirect(response, location) {
  response.writeHead(303, { Location: location });
  response.end();
}

function sessionCookie(id, maxAge) {
  const secure = adminOrigin.protocol === 'https:' ? '; Secure' : '';
  return `gargari_session=${id}; Path=/admin; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${secure}`;
}

async function readForm(request) {
  const mime = request.headers['content-type']?.split(';')[0];
  if (mime !== 'application/x-www-form-urlencoded') {
    throw new RequestError(415, 'ფორმის ფორმატი არასწორია.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 32_768) {
      request.resume();
      throw new RequestError(413, 'ფორმა ზედმეტად დიდია.');
    }
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

function eventFrom(values) {
  const { id, title, description, price, capacity } = values;
  if (!title || title.length > 120 || !description || description.length > 1500) {
    throw new RequestError(422, 'შეიყვანეთ სათაური და აღწერა მითითებული სიგრძის ფარგლებში.');
  }
  const startsAt = `${values.startsAt}:00+04:00`;
  const localDate = new Date(`${values.startsAt}:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(values.startsAt) ||
      !Number.isFinite(localDate.getTime()) || localDate.toISOString().slice(0, 16) !== values.startsAt ||
      Date.parse(startsAt) <= Date.now()) {
    throw new RequestError(422, 'მიუთითეთ მომავალი თარიღი და დრო თბილისის დროით.');
  }
  if (!/^\d{1,5}(?:\.\d{1,2})?$/.test(price) || !/^[1-9]\d{0,3}$/.test(capacity)) {
    throw new RequestError(422, 'მიუთითეთ ფასი (0–99 999,99 ₾) და ადგილების რაოდენობა (1–9 999).');
  }
  const formUrl = googleFormUrl(values.formUrl);
  if (!formUrl) throw new RequestError(422, 'ჩასვით Google Forms-ის ფორმის შევსების ბმული.');
  return { id, title, description, startsAt, price: Number(price), capacity: Number(capacity), formUrl };
}

async function showAdmin(response, { status = 200, values = { id: randomUUID() }, ...options } = {}) {
  let events = [];
  let listError = false;
  try {
    events = await store.list();
  } catch (error) {
    console.error('Could not load events:', error.message);
    listError = true;
  }
  respond(response, status, adminPage(events, values, { ...options, listError, isRemote: Boolean(repository) }));
}

async function handle(request, response) {
  const url = new URL(request.url, localOrigin);
  const path = url.pathname;
  const method = request.method;
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Cache-Control', 'no-store');
  if (request.headers.host !== adminOrigin.host) {
    return respond(response, 403, errorPage('ჰოსტი არ ემთხვევა სერვერის მისამართს.'));
  }

  if (path.startsWith('/admin')) {
    response.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'self'; font-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  }
  if (method === 'GET' && Object.hasOwn(files, path)) {
    const [file, type] = files[path];
    return respond(response, 200, await readFile(new URL(file, import.meta.url)), type);
  }
  if (method === 'GET' && path === '/events.json') {
    return respond(response, 200, JSON.stringify(await store.list()), json);
  }
  if (method === 'GET' && /^\/photos\/[a-z0-9-]+\.(?:jpe?g|png)$/i.test(path)) {
    try {
      const photo = await readFile(new URL(`..${path}`, import.meta.url));
      return respond(response, 200, photo, path.endsWith('.png') ? 'image/png' : 'image/jpeg');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  const now = Date.now();
  const sessionId = /(?:^|;\s*)gargari_session=([0-9a-f]{64})(?:;|$)/.exec(request.headers.cookie || '')?.[1];
  for (const [id, expires] of sessions) {
    if (expires <= now) sessions.delete(id);
  }
  const authenticated = sessions.has(sessionId);

  if (method === 'GET' && (path === '/admin' || path === '/admin/')) {
    if (!authenticated) return respond(response, 200, loginPage());
    return showAdmin(response, { saved: url.searchParams.get('saved') === '1' });
  }
  if (method === 'POST' && path.startsWith('/admin/') && request.headers.origin !== adminOrigin.origin) {
    return respond(response, 403, errorPage('ფორმა ადმინისტრირების გვერდიდან გააგზავნეთ.'));
  }
  if (method === 'POST' && path === '/admin/login') {
    const form = await readForm(request);
    const loginTime = Date.now();
    if (loginWindowEnds <= loginTime) {
      failedLogins = 0;
      loginWindowEnds = loginTime + 60_000;
    }
    if (failedLogins >= 6) {
      response.setHeader('Retry-After', Math.ceil((loginWindowEnds - loginTime) / 1000));
      return respond(response, 429, loginPage('სცადეთ შესვლა ერთ წუთში.'));
    }
    const candidate = createHash('sha256').update(form.get('password') || '').digest();
    if (!timingSafeEqual(candidate, passwordDigest)) {
      failedLogins += 1;
      return respond(response, 401, loginPage('პაროლი არასწორია.'));
    }
    failedLogins = 0;
    sessions.delete(sessionId);
    if (sessions.size >= 20) sessions.delete(sessions.keys().next().value);
    const id = randomBytes(32).toString('hex');
    sessions.set(id, Date.now() + sessionSeconds * 1000);
    response.setHeader('Set-Cookie', sessionCookie(id, sessionSeconds));
    return redirect(response, '/admin');
  }
  if (method === 'POST' && path === '/admin/logout') {
    sessions.delete(sessionId);
    response.setHeader('Set-Cookie', sessionCookie('', 0));
    return redirect(response, '/admin');
  }
  if (method === 'POST' && path === '/admin/events') {
    if (!authenticated) return respond(response, 401, loginPage('ღონისძიების დასამატებლად შედით ანგარიშში.'));
    const form = await readForm(request);
    const values = Object.fromEntries(
      ['id', 'title', 'description', 'startsAt', 'price', 'capacity', 'formUrl'].map(key =>
        [key, (form.get(key) || '').trim()])
    );
    if (!/^[a-f0-9-]{36}$/.test(values.id)) values.id = randomUUID();
    try {
      await store.add(eventFrom(values));
    } catch (error) {
      if (error instanceof RequestError) {
        return showAdmin(response, { status: error.status, values, error: error.message });
      }
      console.error('Could not save event:', error.message);
      return showAdmin(response, { status: 502, values, error: 'ღონისძიების შენახვა ვერ მოხერხდა. სცადეთ ხელახლა.' });
    }
    return redirect(response, '/admin?saved=1');
  }
  return respond(response, 404, errorPage('გვერდი ვერ მოიძებნა.'));
}

const server = createServer({ requestTimeout: 30_000 }, (request, response) => {
  handle(request, response).catch((error) => {
    if (error instanceof RequestError) return respond(response, error.status, errorPage(error.message));
    console.error('Request failed:', error.message);
    return respond(response, 500, errorPage('მოთხოვნის შესრულება ვერ მოხერხდა.'));
  });
});
server.listen(port, '127.0.0.1', () => console.log(`Gargari admin: ${adminOrigin.origin}/admin`));
