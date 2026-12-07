<script lang="ts">
  import { onMount } from 'svelte';
  import { identity } from '@napplet/sdk';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import CircleMinusIcon from '@lucide/svelte/icons/circle-minus';
  import CircleXIcon from '@lucide/svelte/icons/circle-x';
  import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
  import { Badge } from '$lib/components/ui/badge/index.js';
  import * as Card from '$lib/components/ui/card/index.js';
  import { runtimeHasDomain } from '../domain-availability.js';
  import { OPTIONAL_NAPS, REQUIRED_NAPS } from '../naps.js';
  import Portal from './Portal.svelte';
  import StatusLine from './StatusLine.svelte';
  // Injected domains are fixed for the load, so one check at startup suffices.
  const shell = Boolean((window as Window & { napplet?: unknown }).napplet);
  const required = REQUIRED_NAPS.map((nap) => ({ ...nap, present: runtimeHasDomain(nap.domain) }));
  const optional = OPTIONAL_NAPS.map((nap) => ({ ...nap, present: runtimeHasDomain(nap.domain) }));
  const missing = required.filter((nap) => !nap.present);
  const names = new Intl.ListFormat('en', { type: 'conjunction' }).format(missing.map((nap) => nap.name));
  let user = $state('');
  let message = $state('Reading shell identity…');
  onMount(() => {
    if (missing.length) return;
    let changed = false;
    function set(value: string) {
      user = value;
      message = 'Sign in to the host app to print.';
    }
    const sub = identity.onChanged((value) => {
      changed = true;
      set(value);
    });
    identity
      .getPublicKey()
      .then((value) => {
        if (!changed) set(value);
      })
      .catch(() => (message = 'Shell identity unavailable.'));
    return () => sub.close();
  });
</script>

{#snippet naps(title: string, list: typeof required, isRequired: boolean)}
  <Card.Root size="sm" role="group" aria-labelledby="naps-{title}">
    <Card.Header>
      <Card.Title id="naps-{title}">{title}</Card.Title>
    </Card.Header>
    <Card.Content>
      <ul class="m-0 grid list-none gap-2.5 p-0">
        {#each list as nap (nap.domain)}
          <li class="grid grid-cols-[1rem_minmax(0,1fr)] gap-2 break-words">
            {#if nap.present}
              <CircleCheckIcon class="mt-0.5 size-4 text-success" aria-hidden="true" />
            {:else if isRequired}
              <CircleXIcon class="mt-0.5 size-4 text-destructive" aria-hidden="true" />
            {:else}
              <CircleMinusIcon class="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />
            {/if}
            <span class="grid min-w-0 gap-0.5">
              <span class="flex flex-wrap items-center gap-1.5">
                <b class={['font-medium', isRequired && !nap.present && 'text-destructive']}>{nap.name}</b>
                <Badge variant={nap.present ? 'success' : isRequired ? 'destructive' : 'secondary'}>
                  {nap.present ? 'available' : isRequired ? 'missing' : 'not available'}
                </Badge>
              </span>
              <span class="text-xs text-muted-foreground">{nap.use}</span>
            </span>
          </li>
        {/each}
      </ul>
    </Card.Content>
  </Card.Root>
{/snippet}

{#if missing.length}
  <div class="flex h-full flex-col">
    <div class="@container min-h-0 flex-1 overflow-auto p-2" data-select="text">
      <div class="grid grid-cols-1 gap-3 @2xl:grid-cols-2">
        <div class="grid gap-1.5 @2xl:col-span-2">
          <p class="flex items-center gap-2 font-heading text-base font-medium text-destructive" role="alert">
            <TriangleAlertIcon class="size-4 shrink-0" aria-hidden="true" />
            {shell ? 'This shell cannot run Print Portal.' : 'Print Portal must run inside a napplet shell.'}
          </p>
          <p class="text-muted-foreground">
            {#if shell}
              It does not offer {names}, which Print Portal needs to sign you in and
              send documents to a print server. Open it in a shell that supports
              {missing.length === 1 ? 'this API' : 'these APIs'}, or ask the shell's developers to add
              {missing.length === 1 ? 'it' : 'them'}.
            {:else}
              It is a napplet: a sandboxed Nostr app that a shell loads and gives access to your account and relays. On its
              own, as a plain web page, it cannot sign in or print. Open it from a napplet shell.
            {/if}
          </p>
        </div>
        {@render naps('Required', required, true)}
        {@render naps('Optional', optional, false)}
      </div>
    </div>
    <StatusLine fields={['Unsupported shell']} />
  </div>
{:else if user}{#key user}<Portal {user} />{/key}{:else}
  <div class="flex h-full flex-col">
    <div class="min-h-0 flex-1 overflow-auto p-2"><p class="text-muted-foreground">{message}</p></div>
    <StatusLine fields={['Not signed in']} />
  </div>
{/if}
