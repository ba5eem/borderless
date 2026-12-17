-- Custom MCP server addresses with a key or token in the query string (issue #123). Such a key
-- was stored and shown in plain text. Drop the query string, turn the server off and say why;
-- the key itself is never copied anywhere. Tokens belong in the browser's encrypted token field.
UPDATE mcp_providers
   SET url = split_part(url, '?', 1),
       enabled = false,
       last_status = 'error',
       last_error = 'A key or token was removed from the address. Save it as a token instead, then test the connection again.',
       updated_at = now()
 WHERE preset IS NULL
   AND url ~* '[?&]((x-?)?(api[-_]?)?(key|apikey|token|access[-_]?token|auth|authorization|secret|client[-_]?secret|password|passwd|pwd|pass|sig|signature|session|sessionid|jwt|bearer|credentials?|code)|[^&=#]*[-_](key|token|secret|password))(=|&|#|$)';
