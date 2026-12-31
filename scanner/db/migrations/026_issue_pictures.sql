-- Pictures attached to an issue filed from the app (#287). GitHub has no upload address for the
-- server's token, so the picture is kept here, served at /api/issue-pictures/<id>, and shown in the
-- issue by that address. Only a signed-in user can add one, and they are public like the issue.
CREATE TABLE IF NOT EXISTS issue_pictures (
  id         text PRIMARY KEY,
  type       text NOT NULL CHECK (type IN ('image/webp', 'image/jpeg', 'image/png')),
  data       bytea NOT NULL,
  issue      integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
