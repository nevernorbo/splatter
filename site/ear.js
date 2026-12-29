// The only JavaScript of our own. A browser gives WebAssembly no microphone and no background thread, so this file moves
// sound from the microphone to tinyasr and its answers to Blood. What they mean and what to show is decided in app/.
// The same file runs in four places: the page (the hook at the bottom), a worker, that worker's helpers and the audio thread.

const SAVED = 'speech-models'

// ---- Audio thread: the microphone's own sample rate to 16 kHz, in pieces of 40 ms. ----
if (globalThis.registerProcessor) {
  registerProcessor('ear', class extends AudioWorkletProcessor {
    step = sampleRate / 16000
    at = 0; sum = 0; count = 0; out = new Float32Array(640); n = 0
    process([[sound]]) {
      if (!sound) return true
      // The average of the samples that fall into each new one. This also removes most of what 16 kHz can't hold.
      for (const x of sound) {
        this.sum += x; this.count++; this.at++
        if (this.at < this.step) continue
        this.at -= this.step
        this.out[this.n++] = this.sum / this.count
        this.sum = this.count = 0
        if (this.n === 640) { this.port.postMessage(this.out, [this.out.buffer]); this.out = new Float32Array(640); this.n = 0 }
      }
      return true
    }
  })
}

// ---- Worker: tinyasr, and its helpers, which each take a share of the sums on another processor core. ----
else if (!globalThis.document) {
  const NAME_STRENGTH = 3
  // Checks before a thread goes to sleep. The next step usually comes within microseconds.
  const SPIN = 2000
  // Seconds of delay after which we ask for less work, and after which we skip ahead. The first seconds don't count.
  const LATE = 2.5, LOST = 6, SETTLE = 5
  let lib, ram, helpers = 0, models = 0, loaded = '', session = 0, run = 0, download, waiting = null
  let lang = '', names = '', thrifty = 0, skipping = false, readyAt = 0

  const now = () => performance.now() / 1000
  const today = () => (performance.timeOrigin + performance.now()) / 1000
  const memory = () => new Uint8Array(ram.buffer)
  const put = bytes => { const p = lib.tinyasr_alloc(bytes.length); memory().set(bytes, p); return [p, bytes.length] }
  const text = s => put(new TextEncoder().encode(s + '\0'))
  const free = (...parts) => parts.forEach(([p, n]) => lib.tinyasr_dealloc(p, n))
  const read = p => { const m = memory(); return new TextDecoder().decode(m.slice(p, m.indexOf(0, p))) }
  const tell = (event, data = '') => postMessage([run, event, data])
  const words = p => { const json = read(p); if (json !== '[]') tell('words', json) }

  // Calls `make` with room for an error message. tinyasr answers 0 when it fails.
  const made = make => {
    const error = put(new Uint8Array(512)), p = make(error[0], 512), why = read(error[0])
    free(error)
    if (!p) throw new Error(why)
    return p
  }

  // What the threads share about the current step.
  const STEP = 0, SHARES = 1, NEXT = 2, DONE = 3, TASK = 4, CONTEXT = 5
  const work = (board, run) => { for (let i; (i = Atomics.add(board, NEXT, 1)) < board[SHARES];) run(board[TASK], board[CONTEXT], i) }

  const help = ({ module, memory, board, stack, local }) => {
    const { exports } = new WebAssembly.Instance(module, { env: { memory, now, parallel_for() { throw new Error('a step inside a step') } } })
    exports.__stack_pointer.value = stack
    exports.__wasm_init_tls(local)
    postMessage('up')
    for (let seen = 0;;) {
      for (let i = 0; Atomics.load(board, STEP) === seen; i++) if (i > SPIN) Atomics.wait(board, STEP, seen)
      seen = Atomics.load(board, STEP)
      work(board, exports.tinyasr_web_task)
      Atomics.add(board, DONE, 1)
      Atomics.notify(board, DONE)
    }
  }

  // The engine on several cores, or an error when the browser doesn't allow that.
  const together = async (bytes, count) => {
    const memory = new WebAssembly.Memory({ initial: 1024, maximum: 16384, shared: true })
    const board = new Int32Array(new SharedArrayBuffer(64))
    const module = await WebAssembly.compile(bytes)
    const parallel_for = (shares, task, context) => {
      board[SHARES] = shares; board[TASK] = task; board[CONTEXT] = context
      Atomics.store(board, NEXT, 0); Atomics.store(board, DONE, 0)
      Atomics.add(board, STEP, 1); Atomics.notify(board, STEP)
      work(board, exports.tinyasr_web_task)
      for (let i = 0, done; (done = Atomics.load(board, DONE)) < count; i++) if (i > SPIN) Atomics.wait(board, DONE, done, 1)
    }
    const { exports } = await WebAssembly.instantiate(module, { env: { memory, now, parallel_for } })
    const team = Array.from({ length: count }, () => new Worker(import.meta.url, { type: 'module' }))
    let clock
    try {
      await Promise.race([
        Promise.all(team.map(helper => new Promise((up, failed) => {
          helper.onmessage = up
          helper.onerror = failed
          const stack = exports.tinyasr_alloc(1 << 20) + (1 << 20), local = exports.tinyasr_alloc(exports.__tls_size.value)
          helper.postMessage(['help', { module, memory, board, stack, local }])
        }))),
        new Promise((_, late) => { clock = setTimeout(late, 10000, new Error('the helpers did not start')) }),
      ])
    } catch (e) {
      team.forEach(helper => helper.terminate())
      throw e
    } finally { clearTimeout(clock) }
    ram = memory; helpers = count
    return exports
  }

  // Not every browser can run the faster builds, so this takes the first one that works here.
  const engine = async urls => {
    const count = globalThis.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) - 1 : 0
    for (const url of urls) {
      const shared = url.includes('-mt')
      if (shared && !count) continue
      const reply = await fetch(url)
      if (!reply.ok) throw new Error(`${url}: ${reply.status}`)
      const bytes = await reply.arrayBuffer()
      if (!WebAssembly.validate(bytes)) continue
      if (shared) {
        try { return await together(bytes, count) } catch (e) { console.warn('Using one core.', e); continue }
      }
      const { exports } = (await WebAssembly.instantiate(bytes, { env: { now } })).instance
      ram = exports.memory
      return exports
    }
    throw new Error('no engine for this browser')
  }

  // A model file: the saved copy, or downloaded, checked and saved.
  const file = async (url, sha, progress) => {
    const store = await caches.open(SAVED).catch(() => null)
    let packed = await (await store?.match(url))?.blob()
    if (!packed) {
      const reply = await fetch(url, { signal: download.signal })
      if (!reply.ok) throw new Error(`${url}: ${reply.status}`)
      const parts = []
      let got = 0
      for (let reader = reply.body.getReader(), part; !(part = await reader.read()).done;) {
        parts.push(part.value); got += part.value.length; progress?.(got)
      }
      packed = new Blob(parts)
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await packed.arrayBuffer()))
      if ([...hash].map(b => b.toString(16).padStart(2, '0')).join('') !== sha) throw new Error(`${url} arrived damaged`)
      // Without room to save it, it still works this time.
      await store?.put(url, new Response(packed)).catch(() => {})
    }
    return new Uint8Array(await new Response(packed.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
  }

  const setNames = () => {
    const n = text(names)
    lib.tinyasr_session_set_context(session, n[0], 0, 0, NAME_STRENGTH)
    free(n)
  }
  const open = () => {
    const l = text(lang)
    try { session = made((e, n) => lib.tinyasr_session_new(models, l[0], lib.tinyasr_clock(), 0, thrifty, e, n)) } finally { free(l) }
    setNames()
  }
  const close = () => {
    if (!session) return
    words(lib.tinyasr_session_finish(session))
    lib.tinyasr_session_free(session)
    session = 0
  }
  const end = () => { download?.abort(); waiting = null; close() }

  // A slow device falls behind. First we ask tinyasr for fewer second thoughts, and if that isn't enough we skip to now.
  const hear = (sound, at) => {
    const late = today() - at
    if (skipping && late > .3) return
    skipping = false
    if (late > LATE && now() - readyAt > SETTLE) {
      if (!thrifty) { thrifty = 1; close(); open(); readyAt = now() }
      else if (late > LOST) { skipping = true; close(); open(); tell('behind'); return }
    }
    const s = put(new Uint8Array(sound.buffer))
    words(lib.tinyasr_session_push(session, s[0], sound.length))
    free(s)
  }

  const start = async ({ id, model, modelSha, vad, vadSha, engines, ...order }) => {
    end()
    run = id; ({ lang, names } = order); skipping = false
    download = new AbortController()
    let stage = 'download'
    try {
      lib ||= await engine(engines)
      if (loaded !== model) {
        let shown = 0
        const asr = await file(model, modelSha, got => { if (id === run && got - shown > 2e5) { shown = got; tell('progress', got) } })
        const pause = await file(vad, vadSha)
        if (id !== run || download.signal.aborted) return
        tell('saved', model)
        // From here it takes less than a second, so keep what is said meanwhile.
        waiting = []
        stage = 'engine'
        if (models) lib.tinyasr_free(models)
        models = 0; loaded = ''
        const a = put(asr), v = put(pause)
        try { models = made((e, n) => lib.tinyasr_load(...a, ...v, e, n)) } finally { free(a, v) }
        if (helpers) lib.tinyasr_set_parallel_for(models, lib.tinyasr_web_parallel_for(), 0, helpers + 1)
        loaded = model
      }
      if (id !== run || download.signal.aborted) return
      open()
      readyAt = now()
      tell('ready')
      const early = waiting ?? []
      waiting = null
      early.forEach(piece => hear(...piece))
    } catch (e) {
      if (id !== run || download.signal.aborted) return
      console.error(e)
      tell('failed', stage)
    }
  }

  onmessage = ({ data: [event, data, at] }) => {
    if (event === 'help') help(data)
    else if (event === 'start') start(data)
    else if (event === 'stop') { end(); tell('stopped') }
    else if (event === 'names') { names = data; if (session) setNames() }
    else if (session) hear(data, at)
    else waiting?.push([data, at])
  }
}

// ---- Page: a blood-web hook. Blood sends commands with `Cmds.port`; answers go back as port events. ----
let run = 0, worker, mic, push

const hush = () => {
  mic?.stream?.getTracks().forEach(track => track.stop())
  mic?.audio.close()
  mic?.lock?.release()
  mic = null
}
const stayAwake = async () => {
  const mine = mic
  if (!mine || document.hidden) return
  // A phone pauses the microphone behind another app, or during a call.
  if (mine.audio.state !== 'running') mine.audio.resume().catch(() => {})
  const lock = await navigator.wakeLock?.request('screen').catch(() => null)
  if (mine === mic) mine.lock = lock; else lock?.release()
}

const listen = async order => {
  hush()
  const id = run = order.id
  const tell = (event, data = '') => { if (id === run) push(event, `${id}\n${data}`) }
  if (!navigator.mediaDevices || !globalThis.AudioWorkletNode) return tell('failed', 'browser')
  // Made during the click, or Safari keeps it silent.
  const mine = mic = { audio: new AudioContext() }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } })
    mine.stream = stream
    if (mine !== mic) return stream.getTracks().forEach(track => track.stop())
    stream.getTracks()[0].onended = () => { if (mine === mic) { hush(); worker?.postMessage(['stop']); tell('failed', 'lost') } }
    await mine.audio.audioWorklet.addModule(import.meta.url)
    if (mine !== mic) return
    if (!worker) {
      worker = new Worker(import.meta.url, { type: 'module' })
      worker.onmessage = ({ data: [from, event, data] }) => {
        if (from !== run) return
        if (event === 'failed') hush()
        push(event, `${from}\n${data}`)
      }
    }
    worker.postMessage(['start', order])
    const node = new AudioWorkletNode(mine.audio, 'ear')
    node.port.onmessage = ({ data }) => {
      if (mine !== mic) return
      let power = 0
      for (const x of data) power += x * x
      tell('level', Math.sqrt(power / data.length).toFixed(5))
      worker.postMessage(['sound', data, (performance.timeOrigin + performance.now()) / 1000], [data.buffer])
    }
    mine.audio.createMediaStreamSource(stream).connect(node)
    await mine.audio.resume()
    navigator.storage?.persist?.()
    stayAwake()
  } catch (e) {
    if (mine !== mic) return
    hush()
    console.error(e)
    tell('failed', e.name === 'NotAllowedError' ? 'denied' : 'microphone')
  }
}

export default {
  async mounted(_, ctx) {
    push = ctx.push
    document.addEventListener('visibilitychange', stayAwake)
    navigator.serviceWorker?.register('/sw.js').catch(e => console.warn(e))
    navigator.serviceWorker?.ready.then(() => push('offline', '0\n'))
    const saved = await globalThis.caches?.open(SAVED).then(store => store.keys()).catch(() => []) ?? []
    for (const { url } of saved) push('saved', `0\n${url}`)
  },
  onPort(_, command) {
    const [name, ...rest] = command.split('\n')
    if (name === 'start') {
      const [id, lang, model, modelSha, vad, vadSha, engines, names] = rest
      listen({ id: +id, lang, model, modelSha, vad, vadSha, engines: engines.split(' '), names })
    } else if (name === 'stop') { hush(); worker?.postMessage(['stop']) }
    else if (name === 'names') worker?.postMessage(['names', rest[0]])
  },
}
