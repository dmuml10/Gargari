import { spawnSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { eventDateInput, googleFormUrl, isUpcoming } from '../event-data.js';
import { adminPage, deleteEventPage, editEventPage, errorPage, loginPage } from './pages.mjs';
import { createEventStore } from './store.mjs';

const installService = process.argv[2] === '--install-service';
const projectDirectory = new URL('../', import.meta.url);
const config = installService
  ? parseEnv(await readFile(new URL('.env', projectDirectory), 'utf8'))
  : process.env;

const {
  GARGARI_ADMIN_PASSWORD: password,
  GARGARI_GITHUB_REPOSITORY: repository,
  GARGARI_GITHUB_TOKEN: token,
  GARGARI_GITHUB_BRANCH: branch = 'main',
  GARGARI_PORT = '8084',
  GARGARI_ADMIN_ORIGIN: externalOrigin
} = config;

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

function runCommand(command, args, input) {
  const result = spawnSync(command, args, {
    input,
    stdio: input === undefined ? 'inherit' : ['pipe', 'ignore', 'inherit']
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${[command, ...args].join(' ')} failed.`);
}

function installSystemdService() {
  if (process.platform !== 'linux' || process.getuid() === 0) {
    throw new Error('Run the installer on your Ubuntu server as the regular user who owns the site files.');
  }
  const workingDirectory = fileURLToPath(projectDirectory);
  if (/[\r\n]/.test(workingDirectory + process.execPath)) {
    throw new Error('The project directory and Node.js path must fit on one line.');
  }
  const unit = `[Unit]
Description=Gargari website

[Service]
Type=exec
User=${process.getuid()}
WorkingDirectory=${workingDirectory.replaceAll('%', '%%')}
ExecStart=${JSON.stringify(process.execPath.replaceAll('%', '%%'))} --env-file=.env admin/server.mjs
Restart=on-failure
RestartSec=5s

[Install]
WantedBy=multi-user.target
`;

  runCommand('systemctl', ['show', '--property=Version', '--value']);
  runCommand('sudo', ['tee', '/etc/systemd/system/gargari.service'], unit);
  runCommand('sudo', ['systemctl', 'daemon-reload']);
  runCommand('sudo', ['systemctl', 'enable', 'gargari.service']);
  runCommand('sudo', ['systemctl', 'restart', 'gargari.service']);
  runCommand('sudo', ['systemctl', 'status', 'gargari.service', '--no-pager']);
}

if (installService) {
  installSystemdService();
  process.exit(0);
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
  '/manifest.webmanifest': ['../manifest.webmanifest', 'application/manifest+json; charset=utf-8'],
  '/sw.js': ['../sw.js', 'text/javascript; charset=utf-8'],
  '/manifest-admin.webmanifest': ['./manifest.webmanifest', 'application/manifest+json; charset=utf-8'],
  '/pwa-admin.js': ['./pwa.js', 'text/javascript; charset=utf-8'],
  '/sw-admin.js': ['./sw.js', 'text/javascript; charset=utf-8'],
  '/icons/icon-192.png': ['../icons/icon-192.png', 'image/png'],
  '/icons/icon-512.png': ['../icons/icon-512.png', 'image/png'],
  '/icons/maskable-512.png': ['../icons/maskable-512.png', 'image/png'],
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

function valuesFrom(form) {
  return Object.fromEntries(
    ['id', 'title', 'description', 'startsAt', 'price', 'capacity', 'formUrl'].map(key =>
      [key, (form.get(key) || '').trim()])
  );
}

function eventFrom(values, existing) {
  const { id, title, description, price, capacity } = values;
  if (!title || title.length > 120 || !description || description.length > 1500) {
    throw new RequestError(422, 'შეიყვანეთ სათაური და აღწერა მითითებული სიგრძის ფარგლებში.');
  }

  const event = { ...existing, id: existing?.id ?? id, title, description };
  if (!existing || values.startsAt !== eventDateInput(existing.startsAt)) {
    const localDate = new Date(`${values.startsAt}:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(values.startsAt) ||
        !Number.isFinite(localDate.getTime()) || localDate.toISOString().slice(0, 16) !== values.startsAt) {
      throw new RequestError(422, 'მიუთითეთ თარიღი და დრო თბილისის დროით.');
    }
    event.startsAt = `${values.startsAt}:00+04:00`;
    delete event.archived;
    const duration = Date.parse(existing?.endsAt) - Date.parse(existing?.startsAt);
    if (duration > 0) event.endsAt = new Date(Date.parse(event.startsAt) + duration).toISOString();
    else delete event.endsAt;
  }

  const upcoming = isUpcoming(event, Date.now());
  if (!existing && !upcoming) {
    throw new RequestError(422, 'მიუთითეთ მომავალი თარიღი და დრო თბილისის დროით.');
  }
  if ((upcoming || price) && !/^\d{1,5}(?:\.\d{1,2})?$/.test(price)) {
    throw new RequestError(422, 'მიუთითეთ ფასი (0–99 999,99 ₾).');
  }
  if ((upcoming || capacity) && !/^[1-9]\d{0,3}$/.test(capacity)) {
    throw new RequestError(422, 'მიუთითეთ ადგილების რაოდენობა (1–9 999).');
  }
  const formUrl = googleFormUrl(values.formUrl);
  if ((upcoming || values.formUrl) && !formUrl) {
    throw new RequestError(422, 'ჩასვით Google Forms-ის ფორმის შევსების ბმული.');
  }
  if (price) event.price = Number(price);
  else delete event.price;
  if (capacity) event.capacity = Number(capacity);
  else delete event.capacity;
  if (formUrl) event.formUrl = formUrl;
  else delete event.formUrl;
  return event;
}

function eventRevision(event) {
  return createHash('sha256').update(JSON.stringify(event)).digest('hex');
}

async function handleEventAction(request, response, id, deleting) {
  const missing = 'ღონისძიება ვერ მოიძებნა.';
  if (!id) return respond(response, 404, errorPage(missing));
  if (request.method === 'GET') {
    const event = (await store.list()).find(candidate => candidate.id === id);
    if (!event) return respond(response, 404, errorPage(missing));
    const revision = eventRevision(event);
    const body = deleting
      ? deleteEventPage(event, revision)
      : editEventPage(event, { ...event, startsAt: eventDateInput(event.startsAt) }, revision);
    return respond(response, 200, body);
  }

  const form = await readForm(request);
  const revision = form.get('revision');
  const values = valuesFrom(form);
  let event;
  try {
    await store.change(deleting ? 'Delete workshop event' : 'Update workshop event', (events) => {
      const index = events.findIndex(candidate => candidate.id === id);
      event = events[index];
      if (!event) {
        if (deleting) return null;
        throw new RequestError(404, missing);
      }

      const currentRevision = eventRevision(event);
      const updated = deleting ? null : eventFrom(values, event);
      if (updated && eventRevision(updated) === currentRevision) return null;
      if (currentRevision !== revision) {
        throw new RequestError(409, 'ღონისძიება უკვე შეიცვალა. გახსენით ხელახლა და გადაამოწმეთ მონაცემები.');
      }
      return deleting ? events.toSpliced(index, 1) : events.with(index, updated);
    });
    return redirect(response, deleting ? '/admin?deleted=1' : '/admin?saved=1');
  } catch (error) {
    if (error instanceof RequestError && error.status !== 422) {
      return respond(response, error.status, errorPage(error.message));
    }
    if (!(error instanceof RequestError)) console.error('Could not change event:', error.message);
    const message = error instanceof RequestError ? error.message
      : 'ცვლილება ვერ შესრულდა. სცადეთ ხელახლა.';
    const status = error instanceof RequestError ? error.status : 502;
    if (!event) return respond(response, status, errorPage(message));
    const body = deleting
      ? deleteEventPage(event, revision, message)
      : editEventPage(event, values, revision, message);
    return respond(response, status, body);
  }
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

  if (path === '/admin' || path.startsWith('/admin/')) {
    response.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'self'; font-src 'self'; script-src 'self'; manifest-src 'self'; worker-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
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
    return showAdmin(response, {
      saved: url.searchParams.get('saved') === '1',
      deleted: url.searchParams.get('deleted') === '1'
    });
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
  if ((method === 'GET' || method === 'POST') && (path === '/admin/events/edit' || path === '/admin/events/delete')) {
    if (!authenticated) return respond(response, 401, loginPage('ღონისძიების სამართავად შედით ანგარიშში.'));
    return handleEventAction(request, response, url.searchParams.get('id'), path === '/admin/events/delete');
  }
  if (method === 'POST' && path === '/admin/events') {
    if (!authenticated) return respond(response, 401, loginPage('ღონისძიების დასამატებლად შედით ანგარიშში.'));
    const values = valuesFrom(await readForm(request));
    if (!/^[a-f0-9-]{36}$/.test(values.id)) values.id = randomUUID();
    try {
      const event = eventFrom(values);
      await store.change('Publish workshop event', (events) =>
        events.some(existing => existing.id === event.id) ? null : [...events, event]);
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
