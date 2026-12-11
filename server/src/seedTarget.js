// Decides whether `npm run seed` may touch the database in DATABASE_URL. Pure: no database, no printing.
// The result only ever contains the database name and host, never the user, password or the rest of the URL.

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']; // URL keeps the brackets around an IPv6 host

// Returns { allowed, target, message }. target reads: database "name" on host (absent if the URL cannot be parsed).
export function checkSeedTarget(databaseUrl, allowRemote) {
  let url;
  let database;
  try {
    url = new URL(databaseUrl);
    database = decodeURIComponent(url.pathname.slice(1)); // throws on a malformed % escape
  } catch {
    return { allowed: false, message: 'DATABASE_URL is missing or not a valid URL.' }; // never echo the value
  }
  // pg lets these query parameters override the host in the URL, so the check above would be checking the wrong server.
  if (url.searchParams.has('host') || url.searchParams.has('hostaddr')) {
    return { allowed: false, message: 'DATABASE_URL has a host or hostaddr parameter, which could point at another server.' };
  }
  if (!url.hostname) return { allowed: false, message: 'DATABASE_URL has no host.' };
  const target = `database "${database}" on ${url.hostname}`;
  // Only an exact 1 confirms: a typo must not unlock a remote reset.
  if (!LOCAL_HOSTS.includes(url.hostname) && allowRemote !== '1') {
    return { allowed: false, target, message: 'Refusing to seed a remote database. Set SEED_ALLOW_REMOTE=1 to confirm.' };
  }
  return { allowed: true, target };
}
