<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { NativeSelect } from '$lib/components/ui/native-select/index.js';
  import { Textarea } from '$lib/components/ui/textarea/index.js';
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

<fieldset disabled={busy} class="paper-fields rounded-xl bg-muted/50 p-3 ring-1 ring-foreground/8">
  <legend class="float-left col-span-full mb-1 w-full font-heading text-sm font-medium">Quick note</legend>
  <label>
    Layout <NativeSelect bind:value={card}>
      <option value={false}>Quick note (paginated)</option>
      <option value={true}>Card / slip (one page)</option>
    </NativeSelect>
  </label>
  <label>
    Title <Input maxlength={120} bind:value={title} placeholder="Optional" />
  </label>
  <label class="span">
    Note <Textarea rows={4} class="field-sizing-fixed" bind:value={body} />
  </label>
  <PaperPicker {caps} {paper} onchange={(p) => (paper = p)} />
  {#if card}
    <label>
      Font <NativeSelect bind:value={style.font}>
        <option>Helvetica</option>
        <option>Times-Roman</option>
        <option>Courier</option>
      </NativeSelect>
    </label>
    <label>
      Use local font instead <Input type="file" accept=".ttf,.otf" bind:files={fonts} />
    </label>
    <label>
      Font size (pt) <Input type="number" min="1" bind:value={style.size} />
    </label>
    <label>
      Margins (pt) <Input type="number" min="0" bind:value={style.margin} />
    </label>
    <label>
      Horizontal <NativeSelect bind:value={style.horizontal}>
        <option>left</option>
        <option>center</option>
        <option>right</option>
      </NativeSelect>
    </label>
    <label>
      Vertical <NativeSelect bind:value={style.vertical}>
        <option>top</option>
        <option>middle</option>
        <option>bottom</option>
      </NativeSelect>
    </label>
  {/if}
  {#if error}<p role="alert" class="span text-xs text-destructive">{error}</p>{/if}
  <Button class="span justify-self-start" disabled={busy || (!title.trim() && !body.trim())} onclick={stage}>Stage and preview PDF</Button>
</fieldset>
