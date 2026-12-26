# Contributing to MusePiano

Thanks for helping! Contributions are welcome via pull requests.

## The flow

1. **Fork** this repository.
2. **Branch** from `main` with a short descriptive name (`fix/tempo-rounding`, `feat/loop-markers`).
3. Make your change, keeping it focused — one topic per pull request.
4. **Open a pull request** against `main`, fill in the PR template, and describe what changed and how you tested it.

## Running locally

```bash
npm install
npm run dev        # wrangler dev on http://localhost:8080
npm run typecheck  # type-check the Worker (src/)
npm test           # playback tests: tempo, repeats, endings, verses
```

The player in `public/` is plain HTML/CSS/JavaScript with no build step — edit and reload. The Worker (`src/`) is TypeScript.

## Guidelines

- **English only** for documentation, code comments, commit messages and PR text.
- Keep the player dependency-free on the front end (no new frameworks or bundlers); Worker changes should stay within the existing Wrangler/Durable Object setup.
- Test playback changes with at least one file from `samples/` and, if you touch the MCP tools, with a real client against a local room.
- **Music files:** only contribute scores that are public domain or freely licensed, and add their provenance and licence to `samples/README.md` in the same PR. Do not contribute copyrighted arrangements or scans.
- **Sounds:** only contribute recordings under an open licence (CC0, CC BY, CC BY-SA), and list them in `public/sounds/README.md`.
- By contributing, you agree to the [Code of Conduct](CODE_OF_CONDUCT.md) and that your contribution is licensed under the project's [MIT License](LICENSE).
