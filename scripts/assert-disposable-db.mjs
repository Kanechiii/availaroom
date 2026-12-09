// Never print the connection URI or credentials. This guard is run before
// both the bootstrap and the multi-connection fixture. A Docker port forward
// still has a loopback URI even when the server itself has a bridge address.
try {
  const raw = process.env.AVAILAROOM_TEST_DATABASE_URL ?? "";
  const url = new URL(raw);
  if (!["postgresql:", "postgres:"].includes(url.protocol)
      || !["127.0.0.1", "[::1]"].includes(url.hostname)
      || url.pathname !== "/availaroom_auth_test" || url.search || url.hash
      || process.env.PGHOSTADDR || process.env.PGSERVICE) throw new Error();
} catch {
  console.error("Refusing DB tests: use an explicit loopback PostgreSQL URI for availaroom_auth_test with no connection overrides.");
  process.exit(1);
}
