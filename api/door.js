// The door, asked directly: POST /api/door says whether a password opens it.
//
// Until 8.12.2026 nothing asked. The gate stored whatever was typed and let the
// person in, and the first real call found out: a wrong password surfaced only
// after they had written their first answer (Ran, on QA). This is the check the
// other functions make before doing anything else, with nothing behind it, so
// the gate can ask before it lets anyone through.
//
// It reads no body and answers with the verdict alone. It gives away nothing the
// other functions do not: each of them already answers 401 to a wrong password.
// Stateless like the rest (principle 6). Only a refusal is logged, as the proxy
// logs its own, and the line never holds the password that was tried. An entry
// that succeeds leaves no line at all: who came in, and when, is activity, and
// activity is kept nowhere (Ran, 10.10.2026).

export default function handler(req, res) {
  const rid = Math.random().toString(36).slice(2, 10);
  res.setHeader('x-request-id', rid);
  // A verdict is about one password at one moment; nothing may replay it.
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed', rid });
    return;
  }

  const appPassword = process.env.APP_PASSWORD;
  if (appPassword && req.headers['x-app-password'] !== appPassword) {
    console.log(JSON.stringify({ rid, event: 'rejected', status: 401, reason: 'bad_app_password', at: 'door' }));
    res.status(401).json({ error: 'Unauthorized', rid });
    return;
  }

  // Also the answer where no password is set: that door is open to anyone.
  res.status(200).json({ ok: true, rid });
}
