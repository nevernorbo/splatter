# Live captions

Large live captions in the browser, in English and Dutch.

- **Private:** speech is recognised on your own device by [tinyasr](https://github.com/dkaraush/tinyasr). Sound never leaves it.
- **Works offline:** once a language has been downloaded, it no longer needs internet.
- **Written in [Blood](https://github.com/anomalyco/blood):** the interface runs as WebAssembly, using
  [blood-web](https://github.com/anomalyco/blood-web). The site builder and the web server are in Blood too.

## Run it

You need Linux, Blood 0.0.26, Clang 16 or newer, `wasm-ld`, `git` and `curl`. The first build also needs internet.

```sh
./build.sh
.blood-web/serve
```

Then open http://localhost:8080. To run the tests, use `blood test app server`.

## Deploy it

The app runs as a Docker container behind a [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/).
It publishes no ports: `cloudflared` reaches it over a shared Docker network.

You need Docker with Compose, and a `cloudflared` container on a Docker network called `cloudflare-network`. The processor must be
an Intel Haswell (2013), an AMD Zen, or newer, or a 64-bit ARM one.

1. Run `./deploy.sh`. It builds the image, starts the container and waits until it is healthy.
2. In Cloudflare Zero Trust, add a public hostname to your tunnel with type `HTTP` and URL `captions:8080`.

To update, run `./deploy.sh` again. If your network has another name, use `CLOUDFLARE_NETWORK=name ./deploy.sh`.

You can use another reverse proxy, as long as it serves the page over https. Browsers only allow the microphone and offline use on
https or localhost.

## Where things are

| File | What it does |
|---|---|
| `app/view.blood` | The screen and what its controls do |
| `app/captions.blood` | Final and open words, and the events that change them |
| `app/ear.blood` | Which speech models to use, and what tinyasr's answers mean |
| `app/demo.blood` | The scripted conversation behind "Play a demo" |
| `app/ribbon.blood` | The moving line next to the start button |
| `app/exports.blood` | The functions the browser calls |
| `site/main.blood` | Writes the finished site to `dist/` |
| `site/styles.css` | Colours, type and layout |
| `site/ear.js` | Moves sound from the microphone to tinyasr in background threads |
| `site/sw.js` | Keeps a copy of the site in the browser for offline use |
| `server/main.blood` | Serves `dist/` on port 8080 |

## Good to know

### Speech recognition

- The first use of a language downloads its model from Hugging Face: 33 MB for English, 38 MB for Dutch. The browser checks and
  saves it.
- tinyasr uses up to four processor cores. Browsers only allow that with the two `Cross-Origin` headers that `server/main.blood`
  sends. Without them it uses one core.
- On a device that falls more than 2.5 seconds behind, tinyasr switches to lighter work. If that isn't enough, the captions skip
  ahead and the page says so.
- The Dutch model can't tell when a sentence ends, so Dutch words become final after 1.6 seconds of silence.

### Code

- `site/ear.js` and `site/sw.js` are the only JavaScript in this repository. They cover what blood-web doesn't offer: the
  microphone, background threads and offline use. `build.sh` also downloads two small scripts from blood-web and checks their hashes.
- blood-web is young, so it is pinned to one commit. To move to another, change `rev` in `app/package.blood` and
  `site/package.blood`, run `blood pkg lock`, and update the two blood-web hashes in `build.sh`.
- Final words turn bold through the font's grade axis, which changes weight but not width, so the text never shifts. A
  replacement font needs a `GRAD` axis too.

## Fonts

The fonts are Roboto Flex, cut down to the letters and axes used here, under the
[SIL Open Font License](site/public/fonts/LICENSE.txt).
