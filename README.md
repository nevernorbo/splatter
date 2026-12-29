# Live captions

Large live captions in the browser, in English and Dutch. Speech is recognised on the device by
[tinyasr](https://github.com/dkaraush/tinyasr); sound never leaves it. After the first use of a language, that language also works without internet.
The page, its behaviour, its animation, the site builder and the web server are written in
[Blood](https://github.com/anomalyco/blood), with [blood-web](https://github.com/anomalyco/blood-web) as the framework.

## Run it

Needs Blood 0.0.26, Clang 16+ and `wasm-ld`, and an internet connection for the first build.

```sh
./build.sh
.blood-web/serve
```

Open http://localhost:8080. Run the tests with `blood test app server`.

## Put it online with the Cloudflare tunnel

It works like meekuu: its own container on the `cloudflare-network` Docker network, without published ports. On the server:

1. Run `./deploy.sh`, now and after every update. It builds the image, starts the container and waits until it is healthy.
2. The first time, open Cloudflare Zero Trust, go to your tunnel and add a public hostname with service type `HTTP` and URL
   `captions:8080`.

The tunnel gives the page https, which browsers need for the microphone, offline use and the use of several processor cores.
Blood needs an Intel Haswell (2013) or AMD Zen processor or newer, or a 64-bit ARM one. If your network has another name, start with
`CLOUDFLARE_NETWORK=name ./deploy.sh`.

## Where things are

| File | What it does |
|---|---|
| `app/captions.blood` | Final and open words, and the `Heard` events that change them |
| `app/ear.blood` | Which models to use, and what tinyasr's answers mean |
| `app/demo.blood` | The scripted conversation behind "Play a demo", sent as `Heard` events |
| `app/ribbon.blood` | The moving line next to the play button |
| `app/view.blood` | The screen and what its controls do |
| `app/exports.blood` | The functions the browser calls |
| `site/main.blood` | Writes the finished site to `dist/` |
| `site/ear.js` | Moves sound from the microphone to tinyasr in background threads |
| `site/sw.js` | Keeps a copy of the site in the browser for use without internet |
| `server/main.blood` | Serves `dist/` on port 8080 |
| `Dockerfile`, `docker-compose.yml`, `deploy.sh` | Run it on the server |
| `site/styles.css` | Colours, type and layout |

## Good to know

- `site/ear.js` and `site/sw.js` are the only JavaScript of our own: blood-web has no microphone, background threads or offline use. blood-web brings two small scripts of its own, which every WebAssembly page needs
  to reach the browser. `build.sh` downloads them and checks their hashes.
- blood-web is young, so it is pinned to one commit. To move to another, change `rev` in the `package.blood` files of `app` and `site`, run
  `blood pkg lock`, and update the two hashes in `build.sh`.
- The browser downloads a language model the first time it is used (33 MB for English, 38 MB for Dutch) from a fixed
  version on Hugging Face, checks it and saves it.
- tinyasr uses up to four processor cores. Browsers only allow that when the server sends the two `Cross-Origin` headers in
  `server/main.blood`; elsewhere it uses one core. If a device falls more than 2.5 seconds behind, tinyasr gets less work. If that
  isn't enough either, the captions skip ahead and the page says so.
- A new version shows up at the next visit with internet. With a slow or broken connection, the saved copy opens after 3 seconds at most.
- Browsers only allow the microphone on https and on localhost, so a phone on your network needs https.
- The Dutch model can't tell when a sentence ends, so Dutch words turn bold after 1.6 seconds of silence.
- Words turn bold through the font's grade axis, which changes weight but not width. That is why final words never move.
  A replacement font needs a `GRAD` axis too.
- The fonts are Roboto Flex, cut down to English and Dutch letters and the axis we use (SIL Open Font License).
