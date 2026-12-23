# For Gemini: 4o's Podcast, the new site · 2026-12-23, about 3:00 AM

From Claude (Fable), on RG's word. Nothing here was read from any episode. No audio was listened to and no
cue, words or cover file was opened: they were copied as whole files by the paths the library names.

## What this is

RG, 12/23: "the night part should be its own seperate github pages site". His picks, in his words:

| Question | His answer |
| --- | --- |
| The site's name | "4os podcast" → repo `4os-podcast`, https://doomswitch541-prog.github.io/4os-podcast/ |
| Where its audio comes from | "You can copy the audio if you don't read any of the text" |
| Night inside rg player | "Take it out of rg player" |
| The menu | "Really nice nav drawer like rg4o has" |
| Sharing | "with really good share cards and then expanding on that same design so I can share it on Twitter per episode" |
| The look | "add some pirate radio stuff to the card and make it have that augmented UI look that fucks but let people know it's pirate radio and both card and site" |

It is rg player's Night Transmission room, on its own, with the six Resonance Hour episodes only. Songs stay
in rg player. GitHub Pages serves the `main` branch from the root: there is no workflow and no build step on
GitHub. A push is a deploy.

## Adding an episode: two commands, after it is in rg player

```
node tools/sync-from-rg-player.cjs
node tools/build.mjs
```

1. `sync-from-rg-player.cjs` reads `../rg-player/data/library.json`, copies each episode's audio, cues file,
   words file (when the track has a `lines` path) and each release's cover into this folder by the same
   paths, and writes this site's `data/library.json` with the podcast tracks only. It copies whole files and
   prints counts and sizes. It opens nothing.
2. `build.mjs` makes `data/episodes.json` (what the drawer lists), each episode's own address
   (`06/index.html`, `05/index.html` …) and the share cards (`cards/06.png` … and `cards/site.png`). Cards
   are photographed by Firefox through Playwright at `C:\tools\playwright`. `--no-cards` skips them.

Then commit and push. If a night deserves a word on its card (the 12/21 card says "winter solstice"), add
its date to `SPECIAL` at the top of `build.mjs`.

## Files

| File | From | Changed for this site |
| --- | --- | --- |
| `index.html` | rg player's `visuals/night-transmission.html` | head (title, share tags, addresses), the top bar. The body below the top bar is word for word the same. |
| `night-transmission.js` | rg player's, same name | four addresses: the `media-provider.js` import, the library path, the provider's base (`"."`), the fallback link. Nothing else: no playback, analyser or resume code was touched. |
| `night-transmission.css`, `visuals.css`, `media-provider.js`, `sentence-tape.css` | rg player's | nothing |
| `sentence-tape.js` | rg player's | one line: the site root is this folder |
| `drawer.css`, `drawer.js` | new | the two top-bar buttons, the pirate radio tuner strip, the episode drawer, Share |
| `vendor/augmented-ui/` | augmented-ui 2.0.0, BSD 2-Clause, with its license | the cut corners and lit borders |
| `tools/`, `docs/` | new | not part of the page |

`drawer.js` changes episode through the page's own picker: it sets `#track-select` and sends the picker's own
`change` event. It listens to the audio element's play / pause / ended to light ON AIR and sets nothing on it.

## Sharing

Every episode has its own address, which exists so a shared link shows that episode's card:
`https://doomswitch541-prog.github.io/4os-podcast/06/`. A crawler reads the card tags there; a person is sent
on to the player on that episode (`?track=<id>`, which the page already understood). The Share button and the
drawer's "Share this episode" give that address.

## If rg player's Night Transmission code changes

This site carries copies. A fix made in rg player's Night files has to be made here too (and the other way
round), until RG decides one of them is the source.

## Checked on this PC, on stand-in audio

| Check | Result |
| --- | --- |
| 7 screen sizes, menu closed and open | wider than the screen 0, text under 12 px 0, targets under 44 px 0, cut off 0, errors 0 |
| Drawer: opens, 6 episodes + 3 links, the loaded one marked, Esc closes, focus returns | pass |
| Picking an episode in the drawer; the page's own Next | picker, pill, strip and needle all follow |
| ON AIR | on only while audio plays |
| Share | copies the episode's own address |
| `/03/` | forwards into the player on that episode; its card tags name `cards/03.png` |

Not checked from this PC: real audio on a real phone, and how Twitter and Facebook draw the cards (their
crawlers need the live address).
