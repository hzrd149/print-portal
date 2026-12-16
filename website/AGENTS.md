# Website

- From the root, run `bun run --cwd website test <test-file>` for one component suite (Vitest with happy-dom). Pages CI also runs `bun run --cwd website lint` separately from `verify`.
- Use `useObservableValue` instead of applesauce’s `use$` so the React Compiler recognizes the hook. Components shared with the napplets must work without website providers.
- Edit gateway setup text in `src/components/gateway/steps.ts`, shared by the landing page and in-app dialog. Keep commands and labels aligned with `../gateway/README.md`.
- `src/components/brand/icon.svg` is the master for the website, print napplet and gateway. From the root, run `bun scripts/icons.ts` (Inkscape and ImageMagick) and commit the generated assets.
