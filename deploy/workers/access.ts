export async function bearerAccess(request: Request, token?: string) {
  const header = request.headers.get('authorization') ?? '';
  if (!token || token.length < 32 || token.length > 128 || header.length !== token.length + 7) return false;
  const encoder = new TextEncoder();
  const [expected, actual] = await Promise.all([`Bearer ${token}`, header].map(value =>
    crypto.subtle.digest('SHA-256', encoder.encode(value)).then(bytes => new Uint8Array(bytes))));
  return expected.reduce((difference, byte, index) => difference | (byte ^ actual[index]), 0) === 0;
}
