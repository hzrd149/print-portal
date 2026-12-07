<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import PaperPicker from './PaperPicker.svelte';
  import { stageDocument, type PickedFile } from '../api.js';
  import { CARD_DEFAULTS, cardToPdf, noteToPdf, noteFileName, type CardStyle } from '../note.js';
  import { initialPaper, layoutPaper, paperError, type Paper } from '../paper.js';
  import type { PrintCapabilities } from '../print-options.js';
  let {
    caps,
    current,
    onstage,
  }: { caps: PrintCapabilities; current: Paper; onstage: (doc: PickedFile, paper: Paper) => void } = $props();
  let paper = $state<Paper>(untrack(() => initialPaper(caps, current)));
  let active = true;
  onDestroy(() => {
    active = false;
  });
  let title = $state(''),
    body = $state(''),
    card = $state(false),
    busy = $state(false),
    error = $state('');
  let style = $state<CardStyle>({ ...CARD_DEFAULTS });
  let fonts = $state<FileList>();
  async function stage() {
    busy = true;
    error = '';
    try {
      const problem = paperError(paper, caps);
      if (problem) throw Error(problem);
      const note = { title, body, paper: layoutPaper(paper) };
      const local = fonts?.[0];
      const bytes = card
        ? await cardToPdf(note, { ...style, fontFile: local && new Uint8Array(await local.arrayBuffer()) })
        : await noteToPdf(note);
      const doc = await stageDocument(noteFileName(title), bytes);
      if (active) onstage(doc, paper);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
    }
  }
</script>

<fieldset disabled={busy} class="paper-fields">
  <legend>Quick note</legend>
  <label>
    Layout <select bind:value={card}>
      <option value={false}>Quick note (paginated)</option>
      <option value={true}>Card / slip (one page)</option>
    </select>
  </label>
  <label>
    Title <input maxlength="120" bind:value={title} placeholder="Optional" />
  </label>
  <label class="span">
    Note <textarea rows="4" bind:value={body}></textarea>
  </label>
  <PaperPicker {caps} {paper} onchange={(p) => (paper = p)} />
  {#if card}
    <label>
      Font <select bind:value={style.font}>
        <option>Helvetica</option>
        <option>Times-Roman</option>
        <option>Courier</option>
      </select>
    </label>
    <label>
      Use local font instead <input type="file" accept=".ttf,.otf" bind:files={fonts} />
    </label>
    <label>
      Font size (pt) <input type="number" min="1" bind:value={style.size} />
    </label>
    <label>
      Margins (pt) <input type="number" min="0" bind:value={style.margin} />
    </label>
    <label>
      Horizontal <select bind:value={style.horizontal}>
        <option>left</option>
        <option>center</option>
        <option>right</option>
      </select>
    </label>
    <label>
      Vertical <select bind:value={style.vertical}>
        <option>top</option>
        <option>middle</option>
        <option>bottom</option>
      </select>
    </label>
  {/if}
  {#if error}<p role="alert" class="warn span">{error}</p>{/if}
  <button disabled={busy || (!title.trim() && !body.trim())} onclick={stage}>Stage and preview PDF</button>
</fieldset>
