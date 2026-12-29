// Makes the page work without internet. The site builder fills in the two words in capitals. The speech models are saved by
// ear.js and aren't touched here.
const FILES = 'FILES'.split(' '), HERE = 'app-VERSION'

oninstall = e => e.waitUntil(caches.open(HERE).then(cache => cache.addAll(FILES.map(file => new Request(file, { cache: 'reload' })))))

// This runs once no open page uses the previous version any more.
onactivate = e => e.waitUntil(caches.keys().then(names =>
  Promise.all(names.filter(name => name.startsWith('app-') && name !== HERE).map(name => caches.delete(name)))))

const saved = async path => (await caches.open(HERE)).match(path)

// The newest page when the server answers in time, otherwise the saved one.
const page = async request => {
  const fresh = fetch(request)
  const late = new Promise((_, no) => setTimeout(no, 3000, new Error('too slow')))
  const reply = await Promise.race([fresh, late]).catch(() => null)
  return reply?.ok ? reply : await saved('/') ?? fresh
}

onfetch = e => {
  const { origin, pathname } = new URL(e.request.url)
  if (e.request.method !== 'GET' || origin !== location.origin) return
  if (pathname === '/') e.respondWith(page(e.request))
  else if (FILES.includes(pathname)) e.respondWith(saved(pathname).then(file => file ?? fetch(e.request)))
}
