# Letter Forge

- Install the authoring skills with `bunx --bun skills add napplet/napplet`. Follow the [authoring checklist](../docs/authoring-checklist.md) for SDK boundaries, optional domains and frame sizes in both themes. Use buttons and Enter handlers instead of `<form>`; sandboxed submissions silently fail.
- `@/` resolves to `../website/src/`. Share provider-free components and theme tokens, and include shared components in Tailwind `@source` scanning. Edit `src/naps.ts` for manifest capabilities; keep `public/` assets out of the single-file build.
- `src/render/scene.ts` supplies the display list for both preview and PDF. Make layout changes there so both render at true size.
- Edit the icon master in `assets/icon.svg`, then run `bun scripts/icons.ts` from the root (Inkscape and ImageMagick) and commit the generated assets.
- After source or dependency changes, run `bun run letter-forge:test:conformance` from the root (real Chromium).
