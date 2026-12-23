# tinyasr process

`server.py` loads [tinyasr](https://github.com/dkaraush/tinyasr) (GPL-3.0-or-later) and turns short
recordings into text. It is a program of its own: the worker (`ai_worker.router.speech`) starts it
and talks to it only through stdin and stdout. This directory is GPL-3.0-or-later (`LICENSE`); see
`docs/adr/0086-voice-search-tinyasr.md` before linking the library into anything else or sending
it, or its models, to browsers.

- `build.sh <dir>` builds the shared library from the pinned commit into `<dir>` (needs git, cargo).
- The models come from `scripts/fetch_models.py` (`config/local_models.yaml`, sha256-checked).
