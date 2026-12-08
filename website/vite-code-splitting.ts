import type { Plugin } from 'vite';

/**
 * Rolldown deprecated `output.inlineDynamicImports` for `codeSplitting: false`
 * and warns on every build. `@napplet/vite-plugin` (its single-file artifact)
 * and `vite-plugin-pwa` (its injectManifest worker build) still set the old
 * option, so this rewrites it before Rolldown reads the output options.
 * Remove it once both plugins set `codeSplitting` themselves.
 */
export function codeSplittingOption(): Plugin {
  return {
    name: 'code-splitting-option',
    enforce: 'post',
    outputOptions(options) {
      const { inlineDynamicImports, ...rest } = options as typeof options & { inlineDynamicImports?: boolean };
      if (inlineDynamicImports === undefined) return null;
      return inlineDynamicImports ? { ...rest, codeSplitting: false } : rest;
    },
  };
}
