# content-machine

A personal command center that runs in the browser. It opens with a particle vortex that collapses into a glowing orb and greets you by time of day ("The weekend, sir. Still building, I see."). Then it drops you into a 3D particle landscape around a glowing core. Every project stands in it as a figure in its own beam of light. Click a figure and the camera flies to it and opens that project's dashboard. Press **Esc** to go back to the world.

## Run it

Open `index.html` in a browser, or serve the folder:

```sh
npx serve .        # or: python3 -m http.server
```

`dist/content-machine.html` is the same app bundled into one file you can open or host anywhere. Rebuild it after changes with `node scripts/build.mjs`.

Needs WebGL. Three.js (r128) loads from cdnjs. If WebGL isn't available, the dashboards still work from the bottom dock.

## What's in the world

| Figure | What it does |
| --- | --- |
| **Jarvis** | Command console. `status` reports on every system; `open trading bots`, `btc`, `time`, `back`, `help`. |
| **Trading Bots** | One paper trader at $250 on a simulated fresh-coin feed: $25 a trade, max 3 open, +40% take profit, −20% stop, 2-minute time stop, 1% fees each side. It has an equity curve, open positions, recent trades and a "what it's thinking" log. A **live trading gate** (50 trades, profitable after fees, profit factor ≥ 1.5, drawdown < 25%) must pass before real money. |
| **BTC 15m Recorder** | Watches 15-minute BTC up/down rounds. It shows the median price from Coinbase, Kraken and Bitstamp, the round's target (the price when the round opened), time left, and the implied Yes price from a volatility model. With 10 minutes left it calls UP (≥ 62%) or DOWN (≤ 38%) and records whether the call hit. It also has a price chart with the target line, a gauge, a particle vortex, a 48-round heatmap and a recorder log. If the exchange APIs can't be reached it switches to a clearly labelled simulated feed with 1×/10×/60× speed. |
| **Speaking** | Timed drills (30/60/90 s) on random prompts, self-scored 1–5 on Point, Reason, Example, Close, Clarity, Confidence and Concision. It shows your grade per drill, a skill radar, your weakest and strongest skills, and your streak. |
| **Content Machine** | An idea pipeline (Ideas → Scripting → Filmed → Posted) with a posting streak and a hook writer that drafts opening lines for a topic. |

All data is saved in your browser's `localStorage` and doesn't leave the machine. Market data in Trading Bots is simulated. BTC prices are live when the exchanges are reachable.

## Make it yours

Edit the top of `js/app.js`:

- `CM.config.owner` is what the greeting calls you (`'sir'` by default).
- `CM.projects` lists the figures. Each has an `id`, a `name`, a `pos: [x, z]` on the ground (the core sits at `z = -40`) and a beam `color`.

To add a project, add an entry there and register a dashboard in `js/panels/<name>.js`:

```js
CM.panels['my-project'] = {
  eyebrow: 'Dashboard',
  sub: 'One line about what this is.',
  status: () => 'shown under the figure',
  summary: () => 'what Jarvis says on "status"',
  mount(el) { el.innerHTML = '…'; },
  unmount() {},
};
```

Then add its `<script>` tag to `index.html`.

You can deep-link a dashboard with a hash, for example `index.html#btc-15m`.

## Layout

```
index.html          page shell
css/style.css       all styles
js/core.js          storage, formatting, chart helpers
js/scene.js         Three.js intro, particle world, figures, camera
js/app.js           projects config, greeting, routing, keyboard
js/panels/*.js      one file per dashboard
scripts/build.mjs   bundles everything into dist/
```
