<script lang="ts">
  /*
   * A modal dialog with a progress bar and a step checklist, for multi-step
   * work the user must wait on. Focus and input stay in it; Escape and clicks
   * outside are ignored until the work fails and there is an OK to press.
   */
  import CheckIcon from '@lucide/svelte/icons/check';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Dialog from '$lib/components/ui/dialog/index.js';
  import { Progress } from '$lib/components/ui/progress/index.js';

  let {
    title,
    steps,
    step,
    error,
    onclose,
  }: {
    title: string;
    /** `label` is the checklist entry; `detail` explains the step while it runs. */
    steps: { label: string; detail: string }[];
    /** Index of the step in progress. */
    step: number;
    error?: string;
    onclose: () => void;
  } = $props();

  // Never empty while work runs, never full until it is done.
  const value = $derived((step + 1) / (steps.length + 1));
  function focus(node: HTMLElement) {
    node.focus();
  }
</script>

<Dialog.Root
  open
  onOpenChange={(open) => {
    if (!open && error) onclose();
  }}
>
  <Dialog.Content
    class="gap-4 p-4 sm:max-w-sm"
    showCloseButton={false}
    escapeKeydownBehavior={error ? 'close' : 'ignore'}
    interactOutsideBehavior="ignore"
    aria-describedby="progress-dialog-message"
  >
    <Dialog.Header>
      <Dialog.Title class={error ? 'text-destructive' : undefined}>{title}</Dialog.Title>
      <Dialog.Description id="progress-dialog-message" aria-live="polite">
        {error ?? steps[step]?.detail}
      </Dialog.Description>
    </Dialog.Header>
    {#if error}
      <Dialog.Footer>
        <Button {@attach focus} onclick={onclose} class="min-w-20">OK</Button>
      </Dialog.Footer>
    {:else}
      <Progress max={1} {value} aria-label="{title}: step {step + 1} of {steps.length}" />
      <ol class="m-0 grid list-none gap-1 p-0 text-xs text-muted-foreground max-[239px]:hidden [@media(max-height:200px)]:hidden">
        {#each steps as { label }, i (label)}
          <li class={['flex items-center gap-1.5', i === step && 'font-medium text-foreground']}>
            <span class="grid size-4 place-items-center" aria-hidden="true">
              {#if i < step}<CheckIcon class="size-3.5 text-success" />{:else if i === step}<ChevronRightIcon
                  class="size-3.5 text-primary"
                />{/if}
            </span>{label}
          </li>
        {/each}
      </ol>
    {/if}
  </Dialog.Content>
</Dialog.Root>
