# Sourced, not run. Turns DATABASE_URL into the variables that psql, pg_dump and pg_restore read,
# so the password never shows in the list of running programs (#314):
#   . deploy/pg-env.sh && psql -c 'SELECT 1'
# Read with the same URL rules as the app: a password may hold @, : or / written as %40, %3A, %2F.
: "${DATABASE_URL:?DATABASE_URL is not set}"
pg_env="$(node -e '
  let out;
  try {
    const u = new URL(process.env.DATABASE_URL), q = u.searchParams, d = decodeURIComponent;
    if (!/^postgres(ql)?:$/.test(u.protocol)) throw 0;
    const ssl = q.get("sslmode");
    out = {
      PGHOST: q.get("host") || d(u.hostname).replace(/^\[|\]$/g, ""), PGPORT: q.get("port") || u.port, PGUSER: d(u.username), PGPASSWORD: d(u.password),
      PGDATABASE: d(u.pathname.slice(1)), PGSSLMODE: ssl === "no-verify" ? "require" : ssl, // no-verify is a word of the app only
      PGSSLROOTCERT: q.get("sslrootcert"), PGSSLCERT: q.get("sslcert"), PGSSLKEY: q.get("sslkey"),
    };
  } catch { console.error("DATABASE_URL is not a postgres:// address"); process.exit(1); } // says nothing of what it holds
  const quoted = (s) => "\x27" + s.replaceAll("\x27", "\x27\\\x27\x27") + "\x27";
  for (const [k, v] of Object.entries(out)) if (v) console.log("export " + k + "=" + quoted(v));
')" || exit 1
eval "$pg_env"
unset pg_env
