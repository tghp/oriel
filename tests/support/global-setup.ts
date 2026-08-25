import { execSync } from 'node:child_process';
import { BASE_URL, CACHED_URL, QUERY_INSENSITIVE_URL } from './urls';

// A rendered fixture page proves the whole chain: nginx → php-fpm → WP
// installed → plugin active → fixture mu-plugin registering forms.
//
// Every vhost is probed, not just the uncached one: a stack left running from
// before a vhost was added answers on the old ports quite happily, and the
// specs for the new one would fail with a bare connection-refused instead of
// triggering the recreate that fixes it.
// Each probe is a URL plus a marker its body must contain.
const PROBES = [
  ...[BASE_URL, CACHED_URL, QUERY_INSENSITIVE_URL].map(
    (base) => [`${base}/kitchen-sink/`, 'oriel-form-kitchen_sink'] as const,
  ),
  // Fixture pages are created by the bootstrap step, so a stack left running
  // from before a page was added 404s on it — same reasoning as the vhosts.
  [`${BASE_URL}/two-forms/`, 'oriel-form-security_min'],
] as const;

async function renders([url, marker]: readonly [
  string,
  string,
]): Promise<boolean> {
  try {
    const res = await fetch(url, { redirect: 'manual' });
    if (res.status !== 200) {
      return false;
    }
    const body = await res.text();
    return body.includes(marker);
  } catch {
    return false;
  }
}

async function stackIsReady(): Promise<boolean> {
  const results = await Promise.all(PROBES.map(renders));

  return results.every(Boolean);
}

export default async function globalSetup(): Promise<void> {
  if (await stackIsReady()) {
    return;
  }

  console.log('Oriel E2E stack not reachable — running `npm run env:up`...');
  execSync('npm run env:up', { cwd: __dirname + '/..', stdio: 'inherit' });

  if (!(await stackIsReady())) {
    throw new Error(
      'Stack came up but not every fixture page rendered its form ' +
        `(probed ${PROBES.map(([url]) => url).join(', ')}). Check ` +
        '`docker compose -f docker/docker-compose.yml logs` and that the ' +
        'fixture mu-plugin is mounted.',
    );
  }
}
