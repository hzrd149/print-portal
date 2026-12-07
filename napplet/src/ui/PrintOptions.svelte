<script lang="ts">
  /*
   * The Print tab's per-job settings. Only what the selected queue reports as
   * supported is offered, starting from the queue's own defaults; the server
   * checks every value again before it reaches CUPS.
   */
  import { Input } from '$lib/components/ui/input/index.js';
  import { NativeSelect } from '$lib/components/ui/native-select/index.js';
  import { Switch } from '$lib/components/ui/switch/index.js';
  import PaperPicker from './PaperPicker.svelte';
  import { withPaper } from '../paper.js';
  import {
    COLOR_LABELS,
    MAX_COPIES,
    ORIENTATION_LABELS,
    parsePageRanges,
    SCALING_LABELS,
    SIDES_LABELS,
    type PrintCapabilities,
    type PrintOptions,
  } from '../print-options.js';

  let {
    caps,
    options = $bindable(),
    disabled = false,
  }: { caps: PrintCapabilities; options: PrintOptions; disabled?: boolean } = $props();

  let more = $state(false);
  const maxCopies = $derived(Math.min(caps.copies, MAX_COPIES));
  const pagesError = $derived.by(() => {
    if (!options.pages?.trim()) return '';
    try {
      parsePageRanges(options.pages);
      return '';
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  });
  const hasMore = $derived(
    caps.orientation.supported.length > 0 || caps.numberUp.supported.length > 1 || caps.pageRanges || caps.borderless,
  );

  /** Store a select's value, or drop the key so the queue decides. */
  function set<K extends keyof PrintOptions>(key: K, value: PrintOptions[K] | undefined) {
    const next = { ...options };
    if (value === undefined) delete next[key];
    else next[key] = value;
    options = next;
  }
  const label = (labels: Record<string, string>, value: string | number) => labels[value] ?? String(value);
</script>

<fieldset class="grid gap-2" {disabled}>
  <div class="option-grid">
    {#if maxCopies > 1}
      <label for="opt-copies">Copies</label>
      <Input
        id="opt-copies"
        class="w-24"
        type="number"
        min="1"
        max={maxCopies}
        value={options.copies ?? 1}
        oninput={(e) => {
          const n = Math.trunc(e.currentTarget.valueAsNumber);
          set('copies', Number.isFinite(n) ? Math.min(Math.max(n, 1), maxCopies) : 1);
        }}
      />
    {/if}
    {#if caps.media.supported.length || caps.mediaSizes?.length || options.mediaSize || options.media}
      <div class="paper-fields span"><PaperPicker {caps} paper={options} optional onchange={(p) => (options = withPaper(options, p))} /></div>
    {/if}
    {#if caps.sides.supported.length > 1}
      <label for="opt-sides">Sides</label>
      <NativeSelect id="opt-sides" value={options.sides ?? ''} onchange={(e) => set('sides', e.currentTarget.value || undefined)}>
        {#if caps.sides.default === null}<option value="">Printer default</option>{/if}
        {#each caps.sides.supported as s (s)}<option value={s}>{label(SIDES_LABELS, s)}</option>{/each}
      </NativeSelect>
    {/if}
    {#if caps.color.supported.length > 1}
      <label for="opt-color">Color</label>
      <NativeSelect id="opt-color" value={options.color ?? ''} onchange={(e) => set('color', e.currentTarget.value || undefined)}>
        {#if caps.color.default === null}<option value="">Printer default</option>{/if}
        {#each caps.color.supported as c (c)}<option value={c}>{label(COLOR_LABELS, c)}</option>{/each}
      </NativeSelect>
    {/if}
    {#if caps.scaling.supported.length}
      <label for="opt-scaling" title="How each page fits the paper's printable area">Scaling</label>
      <NativeSelect
        id="opt-scaling"
        value={options.scaling ?? ''}
        onchange={(e) => set('scaling', e.currentTarget.value || undefined)}
      >
        {#if caps.scaling.default === null}<option value="">Printer default</option>{/if}
        {#each caps.scaling.supported as s (s)}<option value={s}>{label(SCALING_LABELS, s)}</option>{/each}
      </NativeSelect>
    {/if}
    {#if hasMore}
      <div class="span flex items-center gap-2 py-1">
        <Switch id="opt-more" bind:checked={more} />
        <label for="opt-more" class="cursor-pointer">More settings</label>
      </div>
    {/if}
    {#if more && hasMore}
      {#if caps.orientation.supported.length}
        <label for="opt-orientation">Orientation</label>
        <NativeSelect
          id="opt-orientation"
          value={options.orientation ?? ''}
          onchange={(e) => set('orientation', e.currentTarget.value ? Number(e.currentTarget.value) : undefined)}
        >
          <option value="">Automatic</option>
          {#each caps.orientation.supported as o (o)}<option value={o}>{label(ORIENTATION_LABELS, o)}</option>{/each}
        </NativeSelect>
      {/if}
      {#if caps.numberUp.supported.length > 1}
        <label for="opt-up">Pages per sheet</label>
        <NativeSelect
          id="opt-up"
          value={options.numberUp ?? ''}
          onchange={(e) => set('numberUp', e.currentTarget.value ? Number(e.currentTarget.value) : undefined)}
        >
          {#if caps.numberUp.default === null}<option value="">Printer default</option>{/if}
          {#each caps.numberUp.supported as n (n)}<option value={n}>{n}</option>{/each}
        </NativeSelect>
      {/if}
      {#if caps.pageRanges}
        <label for="opt-pages">Pages</label>
        <Input
          id="opt-pages"
          type="text"
          placeholder="All (or e.g. 1-3, 5)"
          aria-invalid={pagesError ? 'true' : undefined}
          aria-describedby={pagesError ? 'opt-pages-error' : undefined}
          value={options.pages ?? ''}
          oninput={(e) => set('pages', e.currentTarget.value || undefined)}
        />
        {#if pagesError}<p id="opt-pages-error" class="option-error">{pagesError}</p>{/if}
      {/if}
      {#if caps.borderless}
        <div class="span flex items-center gap-2 py-1">
          <Switch
            id="opt-borderless"
            checked={options.borderless ?? false}
            onCheckedChange={(checked) => set('borderless', checked || undefined)}
          />
          <label for="opt-borderless" class="cursor-pointer">Borderless</label>
        </div>
      {/if}
    {/if}
  </div>
</fieldset>
