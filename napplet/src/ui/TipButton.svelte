<script lang="ts">
  /*
   * A button with a tooltip, for icon buttons and toolbar buttons whose label
   * hides in compact frames. The tip doubles as the accessible name unless an
   * aria-label is given.
   */
  import type { Snippet } from 'svelte';
  import { Button, type ButtonProps } from '$lib/components/ui/button/index.js';
  import * as Tooltip from '$lib/components/ui/tooltip/index.js';

  let { tip, children, onclick, disabled, ...rest }: ButtonProps & { tip: string; children: Snippet } = $props();
  // Both the trigger (it closes the tip) and the caller handle clicks.
  const call = (fn: unknown, e: MouseEvent) => typeof fn === 'function' && fn(e);
</script>

<Tooltip.Root>
  <!-- The trigger's props carry `disabled`, so it goes to the trigger. -->
  <Tooltip.Trigger {disabled}>
    {#snippet child({ props })}
      <Button
        aria-label={tip}
        {...rest}
        {...props}
        onclick={(e: MouseEvent) => {
          call(props.onclick, e);
          call(onclick, e);
        }}>{@render children()}</Button
      >
    {/snippet}
  </Tooltip.Trigger>
  <Tooltip.Content>{tip}</Tooltip.Content>
</Tooltip.Root>
