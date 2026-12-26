/** Sends alerts to ntfy ("ntfy:topic") or Expo tokens. Throws if nothing could be delivered. */
export async function sendPush(messages, tokens, accessToken, fetchFn = fetch) {
  let accepted = 0;
  const errors = [];
  const post = async (url, body, headers = {}) => {
    const res = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`Push HTTP ${res.status}`);
    return res;
  };

  for (const topic of tokens.filter((t) => t.startsWith('ntfy:')).map((t) => t.slice(5))) {
    for (const m of messages) {
      await post('https://ntfy.sh/', {
        topic,
        title: m.title,
        message: m.body,
        priority: m.priority === 'high' ? 5 : 3,
        ...(m.data?.url ? { click: m.data.url } : {}),
      });
      accepted++;
    }
  }

  const all = tokens
    .filter((t) => !t.startsWith('ntfy:'))
    .flatMap((to) => messages.map((m) => ({ ...m, to, sound: 'default' })));
  for (let i = 0; i < all.length; i += 100) {
    const res = await post('https://exp.host/--/api/v2/push/send', all.slice(i, i + 100),
      accessToken ? { Authorization: `Bearer ${accessToken}` } : {});
    for (const ticket of (await res.json()).data ?? []) {
      if (ticket.status === 'ok') accepted++;
      else errors.push(ticket.details?.error ?? ticket.message);
    }
  }
  if (errors.length) console.warn('Push errors:', [...new Set(errors)].join(', '));
  if (tokens.length && messages.length && !accepted) throw new Error('no push was accepted');
  return accepted;
}
