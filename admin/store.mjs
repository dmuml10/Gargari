import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';

const localFile = new URL('../events.json', import.meta.url);
const maxBytes = 1_000_000;

function parseEvents(json) {
  const events = JSON.parse(json);
  if (!Array.isArray(events) || events.some(event => !event || typeof event.title !== 'string')) {
    throw new Error('Invalid events.json');
  }
  return events;
}

export function createEventStore(repository, branch, token) {
  const remoteFile = repository && new URL(`https://api.github.com/repos/${repository}/contents/events.json`);

  function github(url, options = {}) {
    return fetch(url, {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2026-03-10'
      }
    });
  }

  async function read() {
    if (!remoteFile) return { events: parseEvents(await readFile(localFile, 'utf8')) };
    const url = new URL(remoteFile);
    url.searchParams.set('ref', branch);
    const result = await github(url);
    if (!result.ok) throw new Error(`GitHub read returned ${result.status}`);
    const { sha, content, encoding } = await result.json();
    if (!sha || encoding !== 'base64') throw new Error('Invalid GitHub file response');
    return { sha, events: parseEvents(Buffer.from(content, 'base64').toString('utf8')) };
  }

  async function save(message, transform) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { events, sha } = await read();
      const updated = transform(events);
      if (updated === null) return;
      const json = JSON.stringify(updated, null, 2) + '\n';
      if (Buffer.byteLength(json) > maxBytes) throw new Error('Event file exceeds 1 MB');

      if (!remoteFile) {
        const pending = new URL(`../.events-${randomUUID()}.tmp`, import.meta.url);
        try {
          await writeFile(pending, json, { flag: 'wx' });
          await rename(pending, localFile);
        } finally {
          await rm(pending, { force: true });
        }
        return;
      }

      const result = await github(remoteFile, {
        method: 'PUT',
        body: JSON.stringify({
          message,
          branch,
          sha,
          content: Buffer.from(json).toString('base64')
        })
      });
      if (result.ok) return;
      if (result.status !== 409) throw new Error(`GitHub write returned ${result.status}`);
    }
    throw new Error('GitHub event file changed during publishing');
  }

  // Keep two form submissions from reading and replacing the same snapshot.
  let writes = Promise.resolve();
  return {
    list: async () => (await read()).events,
    change(message, transform) {
      const write = writes.then(() => save(message, transform));
      writes = write.catch(() => {});
      return write;
    }
  };
}
