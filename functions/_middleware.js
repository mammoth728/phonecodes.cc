export async function onRequest(context) {
  const url = new URL(context.request.url);
  const host = url.hostname.toLowerCase();
  if (
    (host === 'areacodesgg.pages.dev' || host === 'www.phonecodes.cc') &&
    (context.request.method === 'GET' || context.request.method === 'HEAD') &&
    !url.pathname.startsWith('/api/') &&
    !url.searchParams.has('stay')
  ) {
    url.protocol = 'https:';
    url.hostname = 'phonecodes.cc';
    return Response.redirect(url.toString(), 301);
  }
  return context.next();
}
