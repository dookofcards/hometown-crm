// Wave (waveapps.com) public GraphQL API, authenticated with a Full Access token
// from developer.waveapps.com (entered in Settings, stored in data/wave.json).
import { loadWave } from '../config.js';

const ENDPOINT = 'https://gql.waveapps.com/graphql/public';

export async function gql(query, variables = {}, token = loadWave()?.token) {
  if (!token) throw new Error('Wave is not connected. Connect it in Settings.');
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { throw new Error(`Wave API ${res.status}: ${text.slice(0, 200)}`); }
  if (res.status === 401) throw new Error('Wave rejected the token (expired or revoked). Make a new one and reconnect Wave in Settings.');
  if (body.errors?.length) throw new Error(`Wave API: ${body.errors.map((e) => e.message).join('; ')}`);
  return body.data;
}
