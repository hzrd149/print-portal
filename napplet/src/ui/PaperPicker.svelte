<script lang="ts">
  import { getPaperPresets } from '../paper-presets.svelte.js';
  import { SLIP, paperError, type Paper } from '../paper.js';
  import { mediaLabel, type PrintCapabilities } from '../print-options.js';
  let {
    caps,
    paper,
    onchange,
    optional = false,
  }: { caps: PrintCapabilities; paper: Paper; onchange: (p: Paper) => void; optional?: boolean } = $props();
  const presets = getPaperPresets();
  let name = $state(''),
    saveError = $state('');
  async function save() {
    if (!name.trim() || !paper.mediaSize || error || !presets.ready) return;
    try {
      await presets.save(name.trim(), paper.mediaSize);
      name = '';
      saveError = '';
    } catch {
      saveError = 'Could not save this size.';
    }
  }
  let unit = $state('in');
  const scale = $derived(unit === 'in' ? 2540 : 100);
  const error = $derived(paperError(paper, caps));
</script>

<label>
  Paper <select
    value={paper.mediaSize ? 'custom' : (paper.media ?? '')}
    onchange={(e) => {
      const v = e.currentTarget.value;
      onchange(v === 'custom' ? { mediaSize: SLIP } : v ? { media: v } : {});
    }}
  >
    {#if optional}<option value="">Printer default</option>{/if}
    {#if paper.media && !caps.media.supported.includes(paper.media)}<option value={paper.media}>
        {mediaLabel(paper.media)}
      </option>{/if}
    {#each caps.media.supported as m (m)}<option value={m}>{mediaLabel(m)}</option>{/each}
    {#if caps.mediaSizes?.length || paper.mediaSize}<option value="custom">Custom dimensions</option>{/if}
  </select>
</label>
{#if paper.mediaSize}
  <label>
    Units <select bind:value={unit}>
      <option>in</option>
      <option>mm</option>
    </select>
  </label>
  {#each ['x', 'y'] as axis (axis)}
    {@const k = axis as 'x' | 'y'}
    <label>
      {k === 'x' ? 'Width' : 'Height'} ({unit})
      <input
        type="number"
        step="any"
        min="0"
        value={Number((paper.mediaSize[k] / scale).toFixed(6)) || ''}
        oninput={(e) =>
          onchange({ mediaSize: { ...paper.mediaSize!, [k]: Math.round(Number(e.currentTarget.value) * scale) } })}
      />
    </label>
  {/each}
  <label>
    Size preset <select
      value=""
      onchange={(e) => {
        const idx = Number(e.currentTarget.value);
        onchange({ mediaSize: idx < 0 ? SLIP : presets.list[idx].size });
        e.currentTarget.value = '';
      }}
    >
      <option disabled value="">Apply preset…</option>
      <option value="-1">3 × 8.5 in slip</option>
      {#each presets.list as preset, i (preset.name)}<option value={i}>{preset.name}</option>{/each}
    </select>
  </label>
  <label>
    Preset name <input maxlength="60" bind:value={name} />
  </label>
  <button disabled={!name.trim() || !!error || !presets.ready} onclick={save}>Save size</button>
  {#if saveError}<p role="alert" class="warn">{saveError}</p>{/if}
{/if}
{#if error}<p class="warn" role="alert">{error}</p>{/if}
