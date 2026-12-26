/** Sends messages through Expo's push service. Throws if nothing could be delivered. */
export async function sendPush(messages, tokens, accessToken, fetchFn = fetch) {
  const all = tokens.flatMap((to) => messages.map((m) => ({ ...m, to, sound: 'default' })));
  let accepted = 0;
  const errors = [];
  for (let i = 0; i < all.length; i += 100) {
    const res = await fetchFn('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(all.slice(i, i + 100)),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`Expo push HTTP ${res.status}`);
    for (const ticket of (await res.json()).data ?? []) {
      if (ticket.status === 'ok') accepted++;
      else errors.push(ticket.details?.error ?? ticket.message);
    }
  }
  if (errors.length) console.warn('Push errors:', [...new Set(errors)].join(', '));
  if (all.length && !accepted) throw new Error('no push was accepted');
  return accepted;
}
