<script lang="ts">
  /*
   * The one-line status strip at the foot of the frame: the first field is the
   * live status, the rest are short facts that drop out in tiny frames.
   */
  let { fields }: { fields: string[] } = $props();
</script>

<div
  class="flex h-7 shrink-0 items-center gap-3 overflow-hidden border-t bg-card/60 px-2.5 text-xs whitespace-nowrap text-muted-foreground"
>
  {#each fields as field, i (i)}
    <p
      class={[
        'm-0 min-w-0 truncate',
        i === 0 ? 'flex-1 text-foreground/80' : 'shrink-0 border-l pl-3 max-[239px]:hidden',
      ]}
      aria-live={i === 0 ? 'polite' : undefined}
    >
      {field}
    </p>
  {/each}
</div>
