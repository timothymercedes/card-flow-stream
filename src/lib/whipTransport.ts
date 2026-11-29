/** Owner-side SDP exchange. Never forward a publishing URL, upstream body or network exception. */
export async function exchangeWhipOffer(
  publishingUrl: string,
  offer: string | undefined,
  transport: typeof fetch = fetch,
) {
  try {
    const publish = new URL(publishingUrl);
    if (publish.protocol !== 'https:' || publish.username || publish.password) throw new Error('invalid');
    const response = await transport(publishingUrl, {
      method: 'POST', headers: { 'Content-Type': 'application/sdp' },
      ...(offer === undefined ? {} : { body: offer }),
      redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
    });
    if (!response.ok) throw new Error('refused');
    const location = response.headers.get('location');
    const resource = location ? new URL(location, publishingUrl) : null;
    if (resource && (resource.origin !== publish.origin || resource.username || resource.password)) throw new Error('invalid');
    return { resourceUrl: resource?.href ?? null, answer: await response.text() };
  } catch { throw new Error('Could not connect the broadcast. Please retry.'); }
}