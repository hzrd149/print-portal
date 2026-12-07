<script lang="ts">
  /*
   * Share the connected server: the NAP-INTENT convention URI and a public
   * Kehto Paja link that opens this napplet on it. Each field is read-only
   * text the user can select; Copy tries the clipboard and otherwise selects
   * the text for a manual copy.
   */
  import CopyIcon from '@lucide/svelte/icons/copy';
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Dialog from '$lib/components/ui/dialog/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { Textarea } from '$lib/components/ui/textarea/index.js';

  let {
    fields,
    onclose,
    title = 'Share print server',
    note = 'Anyone with the link can open the napplet on this server; only allowlisted accounts can print.',
  }: {
    fields: { id: string; label: string; value: string }[];
    onclose: () => void;
    title?: string;
    note?: string;
  } = $props();
  let status = $state('');

  function select(id: string) {
    const area = document.getElementById(id) as HTMLTextAreaElement | null;
    area?.focus();
    area?.select();
  }
  async function copy(field: { id: string; label: string; value: string }) {
    select(field.id);
    try {
      await navigator.clipboard.writeText(field.value);
      status = `Copied the ${field.label.toLowerCase()}.`;
    } catch {
      status = 'The host blocked the clipboard. The text is selected; press Ctrl+C to copy it.';
    }
  }
</script>

<Dialog.Root
  open
  onOpenChange={(open) => {
    if (!open) onclose();
  }}
>
  <Dialog.Content class="gap-4 p-4 sm:max-w-lg" showCloseButton={false} interactOutsideBehavior="ignore">
    <Dialog.Header>
      <Dialog.Title>{title}</Dialog.Title>
    </Dialog.Header>
    {#each fields as field (field.id)}
      <div class="grid min-w-0 gap-1.5">
        <Label for={field.id}>{field.label}</Label>
        <Textarea
          id={field.id}
          readonly
          rows={3}
          value={field.value}
          class="field-sizing-fixed min-h-0 resize-none font-mono text-xs break-all"
          onfocus={(e) => e.currentTarget.select()}
        />
        <div>
          <Button variant="outline" onclick={() => copy(field)}><CopyIcon aria-hidden="true" />Copy</Button>
        </div>
      </div>
    {/each}
    <p class="text-xs text-muted-foreground" aria-live="polite">{status || note}</p>
    <Dialog.Footer>
      <Button variant="secondary" onclick={onclose} class="min-w-20">Close</Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
