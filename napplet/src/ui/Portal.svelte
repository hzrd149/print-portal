<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { intent } from '@napplet/sdk';
  import BanIcon from '@lucide/svelte/icons/ban';
  import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import CrownIcon from '@lucide/svelte/icons/crown';
  import FolderOpenIcon from '@lucide/svelte/icons/folder-open';
  import ListChecksIcon from '@lucide/svelte/icons/list-checks';
  import LogOutIcon from '@lucide/svelte/icons/log-out';
  import NotebookPenIcon from '@lucide/svelte/icons/notebook-pen';
  import PrinterIcon from '@lucide/svelte/icons/printer';
  import RefreshCcwIcon from '@lucide/svelte/icons/refresh-ccw';
  import RotateCwIcon from '@lucide/svelte/icons/rotate-cw';
  import ServerIcon from '@lucide/svelte/icons/server';
  import Share2Icon from '@lucide/svelte/icons/share-2';
  import ShieldIcon from '@lucide/svelte/icons/shield';
  import TicketIcon from '@lucide/svelte/icons/ticket';
  import Trash2Icon from '@lucide/svelte/icons/trash-2';
  import UserPlusIcon from '@lucide/svelte/icons/user-plus';
  import UsersIcon from '@lucide/svelte/icons/users';
  import WrenchIcon from '@lucide/svelte/icons/wrench';
  import XIcon from '@lucide/svelte/icons/x';
  import { Badge } from '$lib/components/ui/badge/index.js';
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Card from '$lib/components/ui/card/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { NativeSelect } from '$lib/components/ui/native-select/index.js';
  import { Progress } from '$lib/components/ui/progress/index.js';
  import { Switch } from '$lib/components/ui/switch/index.js';
  import * as Tooltip from '$lib/components/ui/tooltip/index.js';
  import { statusInfo } from './job-status.js';
  import StatusLine from './StatusLine.svelte';
  import TipButton from './TipButton.svelte';
  import { intentServer, NAPPLET_NADDR, PAJA_URL, pajaIntentLink, PRINT_OPEN, printOpenUri } from '../intent.js';
  import ShareDialog from './ShareDialog.svelte';
  import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
  import { describeInvite, INVITE_DAY_PRESETS, INVITE_JOB_PRESETS, inviteLink, WEB_APP_URL } from '../invite.js';
  import { ACCEPT, client, FsPickerUnavailable, loadRecent, mib, pickDocument, readDocumentFile, saveRecent, sizeProblem, uploadBlob, type LoginStep, type PickedFile } from '../api.js';
  import type { BlobRef } from '../blob.js';
  import ProgressDialog from './ProgressDialog.svelte';
  import { providePaperPresets } from '../paper-presets.svelte.js';
  import { withPaper, paperError, type Paper } from '../paper.js';
  import NoteComposer from './NoteComposer.svelte';
  import Preview from './Preview.svelte';
  import { describe, PDF } from '../formats.js';
  import PrintOptions from './PrintOptions.svelte';
  import { NO_CAPABILITIES, defaultOptions, describeOptions, parsePageRanges, type PrintCapabilities, type PrintOptions as JobOptions } from '../print-options.js';
  import { runtimeHasDomain } from '../domain-availability.js';
  import { parsePubkey, parseServerAddress } from '../address.js';
  import { forget, remember, type RecentServer } from '../recent.js';
  import { npub, shortKey as short } from '../names.js';
  import { label, nameOf } from '../profiles.svelte.js';
  import { CHUNK_BYTES, MAX_BYTES, MAX_INVITE_DAYS, MAX_INVITE_JOBS, TERMINAL_JOB_STATUSES, type Account, type AccountCounts, type AccountKind, type Job, type PrinterAccess, type PrinterStats } from '../protocol.js';
  let { user }: { user: string } = $props();
  providePaperPresets(untrack(() => user));
  const PAGE = 50;
  // Cards sit on the frame background with compact padding, roomier from 448px.
  const CARD = '[--card-spacing:--spacing(3)] @md:[--card-spacing:--spacing(4)]';
  const LOGIN_STEPS = [
    { id: 'contact', label: 'Contact print server', detail: 'Contacting the print server over Nostr…' },
    { id: 'sign', label: 'Sign login proof', detail: 'Signing the login proof. Approve it in your host app if asked.' },
    { id: 'verify', label: 'Verify account', detail: 'Checking your account with the print server…' },
    { id: 'load', label: 'Load printers and jobs', detail: 'Loading your printers and jobs…' },
  ] as const;
  const stepIndex = (id: LoginStep | 'load') => LOGIN_STEPS.findIndex((s) => s.id === id);
  let address = $state(import.meta.env.VITE_PRINT_SERVER ?? '');
  // Server data is replaced wholesale, never mutated in place: keep it raw (no
  // deep proxies), which is cheaper and safe to hand to the shell.
  let recent = $state.raw<RecentServer[]>([]);
  // Explain a malformed address only once the user has finished typing it.
  let addressTouched = $state(false);
  const addressError = $derived.by(() => {
    if (!address.trim()) return '';
    try {
      parseServerAddress(cleanAddress(address));
      return '';
    } catch {
      return "That isn't a print server address. It starts with nprofile1, or is a 64-character hex key.";
    }
  });
  let api: ReturnType<typeof client>;
  let me = $state.raw<Account>();
  // The sign-in dialog: open while connecting, and kept open to show a failure.
  let signIn = $state.raw<{ step: number; error?: string }>();
  // The Share dialog on the Printers tab: open while set.
  let sharing = $state(false);
  // Create invite (Accounts tab): the form while set, then the link, shown once.
  // The guest's secret key exists only in `inviteUrl` and is dropped on close.
  let inviting = $state(false),
    inviteGrants = $state<string[]>([]),
    inviteDays = $state<string>('7'),
    customDays = $state(14),
    inviteJobs = $state<string>('5'),
    customJobs = $state(10),
    inviteDaily = $state(10),
    inviteUrl = $state('');
  const webApp = import.meta.env.VITE_WEB_APP_URL || WEB_APP_URL;
  const roleOf = (row: Account | PrinterAccess) =>
    row.owner ? 'Owner' : row.admin ? 'Admin' : row.invite ? 'Guest' : 'User';
  const shareFields = $derived(
    me
      ? [
          { id: 'share-intent', label: 'NAP-INTENT URI', value: printOpenUri(address) },
          { id: 'share-paja', label: 'Kehto Paja link', value: pajaIntentLink(address, NAPPLET_NADDR, PAJA_URL) },
        ]
      : [],
  );
  let busy = $state(false),
    message = $state('');
  let progress = $state<number>();
  let tab = $state<'print' | 'jobs' | 'printers' | 'accounts'>('print');
  let printers = $state.raw<string[]>([]),
    printer = $state('');
  // MIME types each granted queue accepts; older servers send none, meaning PDF only.
  let formats = $state.raw<Record<string, string[]>>({});
  let composing = $state(false);
  let generated: { id: string; paper: Paper } | undefined;
  let file = $state.raw<PickedFile>();
  const accepted = $derived(formats[printer] ?? [PDF]);
  const unsupported = $derived(!!file && !accepted.includes(file.format.mime));
  // Files over MAX_BYTES go as an encrypted blob: the server sets the limit
  // (0 = it does not download), and the shell must offer NAP-UPLOAD.
  let maxBlob = $state(0);
  const canUpload = runtimeHasDomain('upload');
  const maxFile = $derived(canUpload && maxBlob > MAX_BYTES ? maxBlob : MAX_BYTES);
  // Checked against the current server, so the warning follows a reconnect or a changed limit.
  const tooLarge = $derived(file ? sizeProblem(file.bytes.length, maxBlob, canUpload) : '');
  const sizeNote = $derived(
    maxBlob > MAX_BYTES && !canUpload ? ` (this shell cannot upload larger files; the server takes up to ${mib(maxBlob)})` : '',
  );
  // The blob staged for a file, reused on retry so a lost reply never re-uploads with a new key.
  let staged: { id: string; blob: BlobRef } | undefined;
  // Per-queue settings from printers_list (null when CUPS could not describe
  // the queue), and this job's choices, reset to a queue's defaults on switch.
  let capabilities = $state.raw<Record<string, PrintCapabilities | null>>({}),
    jobOptions = $state.raw<JobOptions>({}),
    optionsFor = '';
  const caps = $derived(capabilities[printer] ?? null);
  $effect(() => {
    if (printer === optionsFor && caps) return;
    // Only a queue whose capabilities have arrived counts as done: a printer
    // remembered from the last visit is chosen before printers_list answers,
    // and its defaults must still apply once they do.
    optionsFor = caps ? printer : '';
    const defaults = caps ? defaultOptions(caps) : {};
    jobOptions = generated && generated.id === file?.id ? noteOptions(defaults, generated.paper) : defaults;
  });
  /** A job's non-default settings as one line; rows from before settings have none. */
  function settingsOf(job: Job) {
    try {
      return describeOptions(JSON.parse(job.options ?? '{}'));
    } catch {
      return '';
    }
  }
  function noteOptions(base: JobOptions, paper: Paper) {
    const options = withPaper(base, paper);
    if (caps?.scaling.supported.includes('none')) options.scaling = 'none';
    return options;
  }
  function stageNote(doc: PickedFile, paper: Paper) {
    generated = { id: doc.id, paper };
    file = doc;
    jobOptions = noteOptions(jobOptions, paper);
    attempted = false;
    composing = false;
  }
  const invalidPaper = $derived(paperError(jobOptions, caps ?? NO_CAPABILITIES));
  const pagesInvalid = $derived.by(() => {
    try {
      if (jobOptions.pages?.trim()) parsePageRanges(jobOptions.pages);
      return false;
    } catch {
      return true;
    }
  });
  // Browse uses the shell's NAP-FS picker, and falls back for good to a plain
  // file input when fs is absent or its picker fails (some shells inject fs
  // but answer pickFile with `unsupported`).
  let fsPicker = $state(runtimeHasDomain('fs'));
  let fileInput = $state<HTMLInputElement>();
  async function browse() {
    if (fsPicker) {
      await act(async () => {
        try {
          file = await pickDocument();
          attempted = false;
        } catch (e) {
          if (!(e instanceof FsPickerUnavailable)) throw e;
          fsPicker = false;
        }
      });
      if (fsPicker) return;
      await tick(); // let the busy gate re-enable the input
    }
    fileInput?.click();
  }
  let attempted = $state(false);
  let all = $state(false),
    offset = $state(0),
    userOffset = $state(0),
    userKind = $state<AccountKind>('members');
  let counts = $state.raw<AccountCounts>();
  let jobs = $state.raw<Job[]>([]),
    users = $state.raw<Account[]>([]),
    queues = $state.raw<string[]>([]);
  let selectedJob = $state('');
  // Admin printers view: queue stats, a page of accounts with their grants, and
  // an optional printer filter for the all-jobs list.
  let stats = $state.raw<PrinterStats[]>([]),
    access = $state.raw<PrinterAccess[]>([]),
    accessOffset = $state(0),
    selectedPrinter = $state(''),
    jobPrinter = $state('');
  let original = $state.raw<Account>(),
    target = $state(''),
    grants = $state<string[]>([]),
    limit = $state(10),
    enabled = $state(true);

  const job = $derived(jobs.find((row) => row.id === selectedJob));
  const editing = $derived(!!original);
  const account = $derived(users.find((row) => row.pubkey === original?.pubkey));
  const targetKey = $derived.by(() => {
    try {
      return parsePubkey(target);
    } catch {
      return '';
    }
  });
  const queue = $derived(stats.find((row) => row.name === selectedPrinter));
  const tabs = $derived(
    [
      ['print', 'Print', PrinterIcon] as const,
      ['jobs', all ? 'All jobs' : 'My jobs', ListChecksIcon] as const,
      ...(me?.admin ? [['printers', 'Printers', WrenchIcon] as const] : []),
      ...(me?.owner ? [['accounts', 'Accounts', UsersIcon] as const] : []),
    ] satisfies (readonly [typeof tab, string, typeof PrinterIcon])[],
  );
  const when = (time: number) =>
    new Date(time).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });

  onMount(() => {
    loadRecent(user).then((list) => (recent = list));
    if (!runtimeHasDomain('intent')) return;
    // The runtime replays a delivery retained before this subscription.
    const sub = intent.onDelivery((delivery) => {
      if (delivery.convention !== PRINT_OPEN) return;
      const server = intentServer(delivery.payload);
      if (server) void openServer(server);
    });
    return () => sub.close();
  });
  /** Open a server named by a `napplet:print/open` intent, switching if signed in elsewhere. */
  async function openServer(server: string) {
    const { pubkey } = parseServerAddress(server);
    if (me && parseServerAddress(address).pubkey === pubkey) return;
    if (busy) {
      message = 'Finish the current task, then connect to the requested server.';
      if (!me) address = server;
      return;
    }
    await act(async () => {
      if (me) await disconnect();
      address = server;
      await connect();
    });
  }
  function keepRecent(next: RecentServer[]) {
    recent = next;
    void saveRecent(user, next);
  }

  async function act(fn: () => Promise<void>) {
    if (busy) return;
    busy = true;
    message = '';
    try {
      await fn();
    } catch (e) {
      message = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
      progress = undefined;
    }
  }
  const jobTool = (action: string) => (all ? 'admin_' : '') + 'jobs_' + action;
  async function listJobs() {
    const filter = all && jobPrinter ? { printer: jobPrinter } : {};
    jobs = (await api.call<{ jobs: Job[] }>(jobTool('list'), { offset, ...filter })).jobs;
  }
  /** Switch tabs and reload what the tab shows: job states and queue counts change on the server. */
  function openTab(id: typeof tab) {
    tab = id;
    const load = id === 'jobs' ? listJobs : id === 'printers' ? listPrinters : null;
    if (load && !busy) load().catch((e) => (message = e instanceof Error ? e.message : String(e)));
  }
  async function listPrinters() {
    const page = await api.call<{ printers: PrinterStats[]; users: PrinterAccess[] }>('admin_printers_list', {
      offset: accessOffset,
    });
    stats = page.printers;
    access = page.users;
    if (!stats.some((row) => row.name === selectedPrinter)) selectedPrinter = stats[0]?.name ?? '';
  }
  async function refresh(account = me) {
    const list = await api.call<{
      printers: string[];
      formats?: Record<string, string[]>;
      options?: Record<string, PrintCapabilities | null>;
      max_blob_bytes?: number;
    }>('printers_list');
    maxBlob = list.max_blob_bytes ?? 0;
    printers = list.printers;
    formats = list.formats ?? {};
    capabilities = list.options ?? {};
    if (!printers.includes(printer)) printer = printers[0] ?? '';
    await listJobs();
    if (account?.admin) await listPrinters();
    if (account?.owner) {
      const page = await api.call<{ users: Account[]; queues: string[]; counts?: AccountCounts }>('admin_users_list', {
        offset: userOffset,
        kind: userKind,
      });
      // Servers before 0.3.1 ignore `kind` and send no counts.
      users = page.users.filter((row) => (userKind === 'guests' ? !!row.invite : !row.invite));
      queues = page.queues;
      counts = page.counts;
    }
  }
  /** Accept a pasted `nostr:` URI as well as a bare address. */
  function cleanAddress(value: string) {
    return value.trim().replace(/^nostr:/i, '');
  }
  /** "today", "yesterday", "3 days ago": recent servers are told apart by when they were used. */
  function ago(time: number) {
    const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(time).setHours(0, 0, 0, 0)) / 86_400_000);
    if (days > 30) return when(time);
    return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(-days, 'day');
  }
  function submitAddress() {
    addressTouched = true;
    if (address.trim() && !addressError) act(() => connect());
  }
  async function connect(serverAddress = cleanAddress(address)) {
    signIn = { step: 0 };
    try {
      api = client(serverAddress, user);
      const account = await api.login((step) => (signIn = { step: stepIndex(step) }));
      signIn = { step: stepIndex('load') };
      // Prefer the queue last used on this server; refresh() keeps it if still granted.
      const { pubkey } = parseServerAddress(serverAddress);
      printer = recent.find((row) => row.pubkey === pubkey)?.printer ?? '';
      await refresh(account);
      address = serverAddress;
      me = account;
    } catch (e) {
      resetConnection();
      signIn = { step: signIn?.step ?? 0, error: e instanceof Error ? e.message : String(e) };
      throw e;
    }
    signIn = undefined;
    keepRecent(remember(recent, address, Date.now()));
    message = 'Signed in';
  }
  async function disconnect() {
    try {
      await api.call('logout');
    } finally {
      resetConnection();
    }
  }
  function resetConnection() {
    me = undefined;
    printers = [];
    composing = false;
    generated = undefined;
    printer = '';
    formats = {};
    capabilities = {};
    maxBlob = 0;
    staged = undefined;
    jobOptions = {};
    optionsFor = '';
    jobs = [];
    users = [];
    queues = [];
    stats = [];
    access = [];
    file = undefined;
    attempted = false;
    all = false;
    offset = 0;
    userOffset = 0;
    userKind = 'members';
    counts = undefined;
    accessOffset = 0;
    jobPrinter = '';
    selectedPrinter = '';
    tab = 'print';
    selectedJob = '';
    inviting = false;
    inviteUrl = '';
    edit();
  }
  async function print() {
    if (!file || !printer || unsupported || tooLarge || invalidPaper) return;
    const { id, digest, bytes } = file;
    // After a lost submit response retry the identical operation, not a new upload/job.
    if (!attempted && bytes.length > MAX_BYTES) {
      if (staged?.id !== id) {
        message = 'Encrypting and uploading…';
        progress = 0;
        const blob = await uploadBlob(bytes, user, (share) => {
          progress = share;
          message = `Uploading ${Math.floor(100 * share)}%`;
        });
        staged = { id, blob };
      }
      progress = 1;
      await api.call('uploads_begin', { id, digest, size: bytes.length, blob: staged.blob });
      attempted = true;
    }
    if (!attempted) {
      const { positions } = await api.call<{ positions: number[] }>('uploads_begin', {
        id,
        digest,
        size: bytes.length,
      });
      for (let pos = 0; pos < bytes.length; pos += CHUNK_BYTES) {
        progress = pos / bytes.length;
        if (positions.includes(pos)) continue;
        message = `Uploading ${Math.floor(100 * progress)}%`;
        const data = btoa(String.fromCharCode(...bytes.subarray(pos, pos + CHUNK_BYTES)));
        await api.call('uploads_put', { id, pos, data });
      }
      progress = 1;
      attempted = true;
    }
    message = bytes.length > MAX_BYTES ? 'The print server is downloading the file…' : 'Sending to printer…';
    // A blob is downloaded first, which may take the server up to 2 minutes.
    const job = await api.call<Job>('jobs_submit', { id, printer, options: jobOptions }, bytes.length > MAX_BYTES ? 200_000 : 20_000);
    keepRecent(remember(recent, address, Date.now(), printer));
    file = undefined;
    attempted = false;
    staged = undefined;
    message = jobMessage(job);
    selectedJob = job.id;
    await listJobs();
  }
  function edit(account?: Account) {
    if (account) inviting = false;
    original = account;
    target = account?.pubkey ?? '';
    limit = account?.daily_jobs ?? 10;
    enabled = !!(account?.enabled ?? true);
    grants = account?.printers.split(',').filter(Boolean) ?? [];
  }
  async function save() {
    const pubkey = parsePubkey(target);
    if (limit === undefined || !Number.isInteger(limit) || limit < 0 || limit > 10000)
      throw Error('Enter a daily job limit from 0 to 10000');
    const printers = [...grants];
    if (original) {
      const before = original.printers.split(',').filter(Boolean);
      const grantsChanged = printers.length !== before.length || printers.some((p) => !before.includes(p));
      await api.call('admin_users_update', {
        pubkey,
        ...(grantsChanged ? { printers, previous_printers: original.printers } : {}),
        ...(limit !== original.daily_jobs ? { daily_jobs: limit } : {}),
        ...(enabled !== !!original.enabled ? { enabled } : {}),
      });
    } else {
      await api.call('admin_users_add', { pubkey, printers, daily_jobs: limit, enabled });
    }
    message = editing ? 'Account saved' : 'Account added';
    edit();
    await refresh();
  }
  function startInvite() {
    edit();
    inviting = true;
    inviteGrants = queues.length === 1 ? [...queues] : [];
  }
  async function createInvite() {
    const days = inviteDays === 'none' ? null : inviteDays === 'custom' ? customDays : Number(inviteDays);
    const jobs = inviteJobs === 'none' ? null : inviteJobs === 'custom' ? customJobs : Number(inviteJobs);
    if (!inviteGrants.length) throw Error('Choose at least one printer for the invite');
    if (days === null && jobs === null) throw Error('An invite needs an expiry, a print limit or both');
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > MAX_INVITE_DAYS))
      throw Error(`Enter a number of days from 1 to ${MAX_INVITE_DAYS}`);
    if (jobs !== null && (!Number.isInteger(jobs) || jobs < 1 || jobs > MAX_INVITE_JOBS))
      throw Error(`Enter a number of prints from 1 to ${MAX_INVITE_JOBS}`);
    if (!Number.isInteger(inviteDaily) || inviteDaily < 0 || inviteDaily > 10000)
      throw Error('Enter a daily job limit from 0 to 10000');
    // A fresh key made here; only its public key goes to the server.
    const secret = generateSecretKey();
    await api.call('admin_invites_create', {
      pubkey: getPublicKey(secret),
      printers: queues.filter((q) => inviteGrants.includes(q)),
      daily_jobs: inviteDaily,
      ...(days !== null ? { expires: Date.now() + days * 86_400_000 } : {}),
      ...(jobs !== null ? { max_jobs: jobs } : {}),
    });
    inviteUrl = inviteLink({ secret, server: address, by: user }, webApp);
    inviting = false;
    message = 'Invite created';
    userKind = 'guests';
    userOffset = 0;
    await refresh();
  }
  async function endInvite(account: Account) {
    await api.call('admin_users_update', { pubkey: account.pubkey, enabled: false });
    edit();
    await refresh();
    message = 'Invite ended';
  }
  async function setRole(account: Account) {
    await api.call('admin_users_set_role', { pubkey: account.pubkey, admin: !account.admin });
    await refresh();
  }
  async function removeAccount(account: Account) {
    await api.call('admin_users_remove', { pubkey: account.pubkey });
    edit();
    await refresh();
    message = 'Account removed';
  }
  const holds = (row: PrinterAccess, name: string) => row.printers.split(',').includes(name);
  async function setAccess(row: PrinterAccess, name: string, granted: boolean) {
    await api.call('admin_printers_grant', { printer: name, pubkey: row.pubkey, granted });
    message = `${granted ? 'Granted' : 'Revoked'} ${name} for ${label(row.pubkey)}`;
    await refresh();
  }
  async function showJobs(name: string) {
    all = true;
    jobPrinter = name;
    offset = 0;
    selectedJob = '';
    tab = 'jobs';
    await listJobs();
  }
  async function inspect(job: Job, cancel: boolean) {
    const updated = await api.call<Job>(jobTool(cancel ? 'cancel' : 'get'), { id: job.id });
    jobs = jobs.map((row) => (row.id === job.id ? updated : row));
    message = jobMessage(updated);
  }
  const jobMessage = (job: Job) => `Job ${job.status}` + (job.reason ? `: ${job.reason}` : '');
  function onEnter(event: KeyboardEvent, fn: () => void) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      fn();
    }
  }
</script>

{#snippet pager(at: number, count: number, go: (delta: number) => void)}
  <div class="flex items-center gap-1">
    <TipButton variant="ghost" size="icon-sm" tip="Previous page" disabled={!at} onclick={() => go(-PAGE)}
      ><ChevronLeftIcon /></TipButton
    >
    <TipButton variant="ghost" size="icon-sm" tip="Next page" disabled={count < PAGE} onclick={() => go(PAGE)}
      ><ChevronRightIcon /></TipButton
    >
  </div>
{/snippet}

{#snippet roleBadge(row: Account | PrinterAccess)}
  {#if row.owner}
    <Badge variant="warning"><CrownIcon aria-hidden="true" />Owner</Badge>
  {:else if row.admin}
    <Badge variant="info"><ShieldIcon aria-hidden="true" />Admin</Badge>
  {:else if row.invite}
    <Badge variant="secondary"><TicketIcon aria-hidden="true" />Guest</Badge>
  {:else}
    <Badge variant="outline">User</Badge>
  {/if}
{/snippet}

{#snippet printPane()}
  <Card.Root class={CARD} role="group" aria-labelledby="print-title">
    <Card.Header>
      <Card.Title id="print-title">Print a document</Card.Title>
      <Card.Description class="truncate" title={npub(user)}>Printing as {label(user)}</Card.Description>
    </Card.Header>
    <Card.Content class="gap-3">
      {#if me?.invite}
        <p class="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <Badge variant="secondary"><TicketIcon aria-hidden="true" />Guest access</Badge>{describeInvite(me)}
        </p>
      {/if}
      {#if printers.length}
        <!-- Stacked when narrow; from 896px the document fills the left and the printer and settings the right. -->
        <div class="grid grid-cols-1 gap-3 @4xl:grid-cols-[minmax(0,1fr)_minmax(16rem,24rem)] @4xl:grid-rows-[auto_1fr]">
        <div class="grid min-w-0 content-start gap-1.5 @4xl:col-start-2 @4xl:row-start-1">
          <Label for="printer">Printer</Label>
          <NativeSelect id="printer" disabled={attempted} bind:value={printer}>
            {#each printers as p (p)}<option>{p}</option>{/each}
          </NativeSelect>
        </div>
        <div class="grid min-w-0 content-start gap-3 @4xl:col-start-1 @4xl:row-span-2 @4xl:row-start-1">
        <div class="flex min-w-0 flex-wrap items-center gap-2">
          <Button variant="outline" onclick={browse}><FolderOpenIcon aria-hidden="true" />Browse…</Button>
          <Button variant="outline" disabled={attempted} onclick={() => (composing = !composing)}>
            {#if composing}<XIcon aria-hidden="true" />Close editor{:else}<NotebookPenIcon aria-hidden="true" />Quick note{/if}
          </Button>
          {#if !fsPicker}
            <input
              bind:this={fileInput}
              type="file"
              accept={ACCEPT}
              hidden
              onchange={(e) => {
                const input = e.currentTarget;
                const chosen = input.files?.[0];
                input.value = '';
                if (chosen)
                  act(async () => {
                    file = await readDocumentFile(chosen);
                    attempted = false;
                  });
              }}
            />
          {/if}
          <span class="min-w-0 flex-1 truncate text-muted-foreground" title={file?.name}>
            {file ? `${file.name} (${file.bytes.length > 1048576 ? mib(file.bytes.length) : `${Math.ceil(file.bytes.length / 1024)} KB`})` : 'No file selected'}
          </span>
        </div>
        {#if composing}
          {#key printer}
            <NoteComposer caps={caps ?? NO_CAPABILITIES} current={jobOptions} onstage={stageNote} />
          {/key}
        {/if}
        {#if !caps && invalidPaper}<p role="alert" class="text-xs text-destructive">{invalidPaper}</p>{/if}
        {#if file}
          <Preview {file} />
          {#if unsupported}
            <p class="text-xs text-destructive" role="alert">
              {printer} cannot print {file.format.label} files. It accepts {describe(accepted)}.
            </p>
          {/if}
          {#if tooLarge}<p class="text-xs text-destructive" role="alert">{tooLarge}</p>{/if}
        {:else}
          <p class="text-xs text-muted-foreground">Accepts {describe(accepted)}, up to {mib(maxFile)}{sizeNote}.</p>
        {/if}
        </div>
        <!-- Its own container, so the settings grid sizes to the column, not the frame. -->
        <div class="@container grid min-w-0 content-start gap-3 @4xl:col-start-2 @4xl:row-start-2">
        {#if caps}<PrintOptions {caps} bind:options={jobOptions} disabled={attempted} />{/if}
        {#if progress !== undefined}<Progress max={1} value={progress} aria-label="Upload progress" />{/if}
        <div>
          <Button
            class="px-4"
            disabled={composing || !file || !printer || unsupported || !!tooLarge || pagesInvalid || !!invalidPaper}
            onclick={() => act(print)}
          >
            <PrinterIcon aria-hidden="true" />{attempted ? 'Retry same job' : 'Print'}
          </Button>
        </div>
        </div>
        </div>
      {:else}
        <p class="text-muted-foreground">No printer is granted to this account. Ask an administrator for access.</p>
      {/if}
    </Card.Content>
  </Card.Root>
{/snippet}

<Tooltip.Provider delayDuration={400}>
  <div class="flex h-full flex-col">
    <!-- Sections: a sidebar like the web app's once the frame is wide enough, else a tab strip on top. -->
    <div class="@container/frame flex min-h-0 flex-1 flex-col">
    <div class="flex min-h-0 min-w-0 flex-1 flex-col @3xl/frame:flex-row" class:cursor-progress={busy}>
      {#if me}
        <nav
          aria-label="Sections"
          class="flex min-w-0 shrink-0 items-center gap-1 px-2 pt-2 max-[239px]:px-1 max-[239px]:pt-1 @3xl/frame:w-52 @3xl/frame:flex-col @3xl/frame:items-stretch @3xl/frame:gap-2 @3xl/frame:border-r @3xl/frame:border-sidebar-border @3xl/frame:bg-sidebar @3xl/frame:p-2"
        >
          <ul
            class="no-scrollbar flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-lg bg-muted p-[3px] @3xl/frame:flex-col @3xl/frame:items-stretch @3xl/frame:overflow-visible @3xl/frame:bg-transparent @3xl/frame:p-0"
          >
            {#each tabs as [id, name, Icon] (id)}
              <li class="flex-none">
                <button
                  type="button"
                  disabled={busy}
                  aria-current={tab === id ? 'page' : undefined}
                  class="flex h-[26px] w-full cursor-pointer items-center gap-2 rounded-md px-2.5 text-sm font-medium whitespace-nowrap text-foreground/60 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=page]:bg-background aria-[current=page]:text-foreground aria-[current=page]:shadow-sm max-[239px]:px-1.5 @3xl/frame:h-8 @3xl/frame:px-2 @3xl/frame:text-sidebar-foreground/80 @3xl/frame:hover:bg-sidebar-accent/60 @3xl/frame:hover:text-sidebar-accent-foreground @3xl/frame:aria-[current=page]:bg-sidebar-accent @3xl/frame:aria-[current=page]:text-sidebar-accent-foreground @3xl/frame:aria-[current=page]:shadow-none"
                  onclick={() => openTab(id)}
                >
                  <Icon class="hidden size-4 shrink-0 @3xl/frame:block" aria-hidden="true" />{name}
                </button>
              </li>
            {/each}
          </ul>
          <div class="ml-auto flex shrink-0 gap-0.5 @3xl/frame:mt-auto @3xl/frame:ml-0 @3xl/frame:flex-col @3xl/frame:items-stretch">
            <TipButton
              variant="ghost"
              size="sm"
              class="@3xl/frame:justify-start"
              tip="Refresh lists"
              disabled={busy}
              onclick={() => act(refresh)}
            >
              <RotateCwIcon class={busy ? 'animate-spin' : undefined} aria-hidden="true" /><span
                class="max-[479px]:sr-only">Refresh</span
              >
            </TipButton>
            <TipButton
              variant="ghost"
              size="sm"
              class="@3xl/frame:justify-start"
              tip="Disconnect"
              disabled={busy}
              onclick={() => act(disconnect)}
            >
              <LogOutIcon aria-hidden="true" /><span class="max-[479px]:sr-only">Disconnect</span>
            </TipButton>
          </div>
        </nav>
      {/if}
      <div class="@container min-h-0 min-w-0 flex-1 overflow-auto p-2 max-[239px]:p-1">
        <fieldset class="grid min-w-0 grid-cols-1 gap-2" disabled={busy}>
        {#if !me}
          <div class="grid grid-cols-1 items-start gap-2 @2xl:grid-cols-2">
            {#if recent.length}
              <Card.Root class={CARD} role="group" aria-labelledby="recent-title">
                <Card.Header>
                  <Card.Title id="recent-title">Your print servers</Card.Title>
                </Card.Header>
                <Card.Content class="px-1.5">
                  <ul class="list max-h-none min-h-0 divide-y-0 rounded-none bg-transparent shadow-none ring-0" aria-label="Recent print servers">
                    {#each recent as row (row.pubkey)}
                      <li class="flex items-stretch gap-1 rounded-lg p-0 hover:bg-muted/60">
                        <button
                          class="grid min-w-0 flex-1 cursor-pointer gap-0.5 rounded-lg px-2 py-1.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                          title={`Connect to ${row.address}`}
                          onclick={() => act(() => connect(row.address))}
                        >
                          <span class="flex min-w-0 items-center gap-2 font-medium">
                            <ServerIcon class="size-4 shrink-0 text-primary" aria-hidden="true" />
                            <span class="truncate">Server {short(row.pubkey)}</span>
                          </span>
                          <span class="truncate text-xs text-muted-foreground">
                            {row.printer ? `Last printed on ${row.printer}` : 'No prints yet'} · {ago(row.used)}
                          </span>
                        </button>
                        <TipButton
                          variant="ghost"
                          size="icon-sm"
                          class="self-center text-muted-foreground hover:text-destructive"
                          tip="Forget this server"
                          aria-label={`Forget server ${short(row.pubkey)}`}
                          onclick={() => keepRecent(forget(recent, row.pubkey))}><XIcon /></TipButton
                        >
                      </li>
                    {/each}
                  </ul>
                </Card.Content>
              </Card.Root>
            {/if}
            <Card.Root class={CARD} role="group" aria-labelledby="connect-title">
              <Card.Header>
                <Card.Title id="connect-title">{recent.length ? 'Connect to another server' : 'Connect to a print server'}</Card.Title>
                {#if !recent.length}
                  <Card.Description>Paste the print server address that the printer's owner shared with you.</Card.Description>
                {/if}
              </Card.Header>
              <Card.Content class="gap-2">
                <div class="grid min-w-0 gap-1.5">
                  <Label for="server">Server address</Label>
                  <div class="flex min-w-0 gap-2">
                    <Input
                      id="server"
                      class="flex-1 font-mono"
                      type="text"
                      placeholder="nprofile1…"
                      spellcheck="false"
                      autocomplete="off"
                      aria-invalid={addressTouched && !!addressError}
                      aria-describedby="server-help"
                      bind:value={address}
                      onblur={() => (addressTouched = true)}
                      onkeydown={(e) => e.key === 'Enter' && submitAddress()}
                    />
                    <Button disabled={!address.trim() || !!addressError} onclick={submitAddress}>Connect</Button>
                  </div>
                </div>
                {#if addressTouched && addressError}
                  <p id="server-help" class="text-xs text-destructive" role="alert">{addressError}</p>
                {:else}
                  <p id="server-help" class="text-xs text-muted-foreground">
                    Don't have one? Ask the printer's owner to send it from Printers → Share….
                  </p>
                {/if}
                <p class="truncate text-xs text-muted-foreground" title={npub(user)}>
                  Signing in as {label(user)}. Only accounts the owner has added can print.
                </p>
              </Card.Content>
            </Card.Root>
          </div>
        {:else}
              {#if tab === 'print'}
                {@render printPane()}
              {:else if tab === 'jobs'}
                {#if me.admin}
                  <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                    <div class="flex items-center gap-2">
                      <Switch
                        id="all-jobs"
                        checked={all}
                        onCheckedChange={() =>
                          act(async () => {
                            all = !all;
                            jobPrinter = '';
                            offset = 0;
                            selectedJob = '';
                            await listJobs();
                          })}
                      />
                      <label for="all-jobs" class="cursor-pointer">Show every user's jobs</label>
                    </div>
                    {#if all && jobPrinter}
                      <Badge variant="info" class="max-w-full"><PrinterIcon aria-hidden="true" /><span class="truncate">{jobPrinter}</span></Badge>
                      <Button
                        variant="link"
                        size="xs"
                        class="px-0"
                        onclick={() =>
                          act(async () => {
                            jobPrinter = '';
                            offset = 0;
                            await listJobs();
                          })}>Show all printers</Button
                      >
                    {/if}
                  </div>
                {/if}
                <ul class="list" role="listbox" aria-label="Print jobs">
                  {#each jobs as row (row.id)}
                    {@const status = statusInfo(row.status)}
                    <li
                      role="option"
                      tabindex="0"
                      aria-selected={row.id === selectedJob}
                      onclick={() => (selectedJob = row.id)}
                      onkeydown={(e) => onEnter(e, () => (selectedJob = row.id))}
                    >
                      <span class="flex min-w-0 items-center gap-2 font-medium">
                        <PrinterIcon class="size-4 shrink-0 text-primary" aria-hidden="true" />
                        <span class="truncate">{row.printer}</span>
                      </span>
                      <Badge variant={status.tone} title={row.status}>{status.label}</Badge>
                      <span class="meta">
                        {when(row.created)}{#if settingsOf(row)}&nbsp;· {settingsOf(row)}{/if}{#if all}&nbsp;· <span
                            title={npub(row.owner)}>{label(row.owner)}</span
                          >{/if}
                      </span>
                      {#if row.reason}<span class="reason">{row.reason}</span>{/if}
                    </li>
                  {:else}
                    <li class="empty">No jobs on this page.</li>
                  {/each}
                </ul>
                <div class="flex min-w-0 flex-wrap items-center gap-2">
                  <Button variant="outline" disabled={!job} onclick={() => job && act(() => inspect(job, false))}>
                    <RefreshCcwIcon aria-hidden="true" />Check status
                  </Button>
                  <Button
                    variant="destructive"
                    disabled={!job || TERMINAL_JOB_STATUSES.includes(job.status)}
                    onclick={() => job && act(() => inspect(job, true))}><BanIcon aria-hidden="true" />Cancel job</Button
                  >
                  <span class="flex-1"></span>
                  {@render pager(offset, jobs.length, (delta) =>
                    act(async () => {
                      offset += delta;
                      await listJobs();
                    }),
                  )}
                </div>
              {:else if tab === 'printers'}
                <div class="flex min-w-0 flex-wrap items-center gap-2">
                  <span class="min-w-0 flex-1 text-muted-foreground">Invite people with a link that opens this server.</span>
                  <Button variant="outline" onclick={() => (sharing = true)}><Share2Icon aria-hidden="true" />Share…</Button>
                </div>
                <ul class="list" role="listbox" aria-label="Printers">
                  {#each stats as row (row.name)}
                    <li
                      role="option"
                      tabindex="0"
                      aria-selected={row.name === selectedPrinter}
                      onclick={() => (selectedPrinter = row.name)}
                      onkeydown={(e) => onEnter(e, () => (selectedPrinter = row.name))}
                    >
                      <span class="flex min-w-0 items-center gap-2 font-medium">
                        <PrinterIcon class="size-4 shrink-0 text-primary" aria-hidden="true" />
                        <span class="truncate">{row.name}</span>
                      </span>
                      <Badge variant={row.active ? 'info' : 'secondary'} title="Includes jobs whose final status could not be confirmed"
                        >{row.active} unfinished</Badge
                      >
                      <span class="meta">
                        {row.today} today · {access.filter((a) => holds(a, row.name)).length} with access
                      </span>
                    </li>
                  {:else}
                    <li class="empty">No printers are configured on this server.</li>
                  {/each}
                </ul>
                {#if queue}
                  {@const granted = access.filter((row) => holds(row, queue.name)).length}
                  <Card.Root class={CARD} role="group" aria-labelledby="access-title">
                    <Card.Header>
                      <Card.Title id="access-title">Access to {queue.name}</Card.Title>
                      <Card.Description>
                        {granted} of {access.length} account{access.length === 1 ? '' : 's'} can print here
                      </Card.Description>
                      <Card.Action>
                        <Button variant="outline" onclick={() => act(() => showJobs(queue.name))}>Show jobs</Button>
                      </Card.Action>
                    </Card.Header>
                    <Card.Content class="gap-2">
                      <ul class="list rounded-lg border bg-transparent shadow-none ring-0" aria-label="Accounts that can print on {queue.name}">
                        {#each access as row, i (row.pubkey)}
                          {@const locked = !!row.owner && !me.owner}
                          <li class="flex gap-2.5 py-0 hover:bg-muted/60">
                            <input
                              id="access-{i}"
                              class="checkbox"
                              type="checkbox"
                              checked={holds(row, queue.name)}
                              disabled={locked}
                              onchange={(e) => {
                                const box = e.currentTarget;
                                // The box flips before the call; undo it if the server refuses.
                                act(() =>
                                  setAccess(row, queue.name, box.checked).catch((err) => {
                                    box.checked = holds(row, queue.name);
                                    throw err;
                                  }),
                                );
                              }}
                            />
                            <label
                              for="access-{i}"
                              class={['flex min-w-0 flex-1 items-center gap-1.5 py-2', locked ? 'cursor-not-allowed' : 'cursor-pointer']}
                              title={locked ? "Only the server owner can change the owner's printers" : npub(row.pubkey)}
                            >
                              <span class={['min-w-0 truncate', !holds(row, queue.name) && 'text-muted-foreground']}
                                >{label(row.pubkey)}</span
                              >
                              {#if row.pubkey === user}<span class="text-xs text-muted-foreground">(you)</span>{/if}
                              {@render roleBadge(row)}
                              {#if !row.enabled}<Badge variant="destructive">Disabled</Badge>{/if}
                            </label>
                          </li>
                        {:else}
                          <li class="empty">No accounts on this page.</li>
                        {/each}
                      </ul>
                      {#if me.owner || accessOffset || access.length >= PAGE}
                        <div class="flex min-w-0 flex-wrap items-center gap-2">
                          {#if me.owner}
                            <Button variant="outline" onclick={() => (tab = 'accounts')}>
                              <UsersIcon aria-hidden="true" />Manage accounts…
                            </Button>
                          {/if}
                          <span class="flex-1"></span>
                          {#if accessOffset || access.length >= PAGE}
                            {@render pager(accessOffset, access.length, (delta) =>
                              act(async () => {
                                accessOffset += delta;
                                await listPrinters();
                              }),
                            )}
                          {/if}
                        </div>
                      {/if}
                    </Card.Content>
                  </Card.Root>
                {/if}
              {:else if tab === 'accounts'}
                <div class="flex min-w-0 flex-wrap items-center gap-2">
                  <div
                    class="inline-flex h-8 items-center rounded-lg bg-muted p-[3px] text-muted-foreground"
                    role="group"
                    aria-label="Account type"
                  >
                    {#each [['members', 'Members', counts?.members], ['guests', 'Guests', counts?.guests]] as const as [kind, name, count] (kind)}
                      <button
                        class="inline-flex h-full items-center gap-1.5 rounded-md border border-transparent px-2.5 text-sm font-medium whitespace-nowrap text-foreground/60 transition-all outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm dark:text-muted-foreground dark:aria-pressed:border-input dark:aria-pressed:bg-input/30 dark:aria-pressed:text-foreground"
                        aria-pressed={userKind === kind}
                        onclick={() =>
                          act(async () => {
                            userKind = kind;
                            userOffset = 0;
                            edit();
                            await refresh();
                          })}
                        >{name}{#if count !== undefined}<span class="text-xs tabular-nums opacity-70"> ({count})</span>{/if}</button
                      >
                    {/each}
                  </div>
                  {#if userKind === 'guests' && counts?.guests}
                    <span class="text-xs text-muted-foreground">{counts.active_guests} active</span>
                  {/if}
                </div>
                <ul class="list" role="listbox" aria-label={userKind === 'guests' ? 'Guests' : 'Members'}>
                  {#each users as row (row.pubkey)}
                    <li
                      role="option"
                      tabindex="0"
                      aria-selected={row.pubkey === original?.pubkey}
                      class={!row.enabled && row.pubkey !== original?.pubkey ? 'bg-muted/40' : undefined}
                      onclick={() => edit(row)}
                      onkeydown={(e) => onEnter(e, () => edit(row))}
                    >
                      <span class="truncate font-medium" title={npub(row.pubkey)}
                        >{label(row.pubkey)}{#if row.pubkey === user}<span class="ml-1 font-normal text-muted-foreground">(you)</span
                          >{/if}</span
                      >
                      <span class="flex items-center gap-1">
                        {#if !row.enabled}<Badge variant="secondary">Disabled</Badge>{/if}
                        {@render roleBadge(row)}
                      </span>
                      <span class="meta">
                        {row.enabled ? 'Enabled' : 'Disabled'} · {row.daily_jobs}/day · {row.printers || 'no printers'}{#if row.invite}&nbsp;· {describeInvite(row)}{/if}
                      </span>
                    </li>
                  {:else}
                    <li class="empty">{userKind === 'guests' ? 'No guests. Invite… creates one.' : 'No members on this page.'}</li>
                  {/each}
                </ul>
                <div class="flex min-w-0 flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    onclick={() => {
                      inviting = false;
                      edit();
                    }}><UserPlusIcon aria-hidden="true" />New</Button
                  >
                  <Button variant="outline" onclick={startInvite}><TicketIcon aria-hidden="true" />Invite…</Button>
                  <Button
                    variant="outline"
                    disabled={!account || !!account.owner || !!account.invite}
                    onclick={() => account && act(() => setRole(account))}
                  >
                    <ShieldIcon aria-hidden="true" />{account?.admin ? 'Remove admin' : 'Make admin'}
                  </Button>
                  <span class="flex-1"></span>
                  {@render pager(userOffset, users.length, (delta) =>
                    act(async () => {
                      userOffset += delta;
                      await refresh();
                    }),
                  )}
                </div>
                {#if inviting}
                  <Card.Root class={CARD} role="group" aria-labelledby="invite-title">
                    <Card.Header>
                      <Card.Title id="invite-title">Invite a guest</Card.Title>
                      <Card.Description>
                        A one-off account for someone without a Nostr key. The link signs them in on the web app.
                      </Card.Description>
                    </Card.Header>
                    <Card.Content class="gap-3">
                      {#if queues.length}
                        <div class="grid gap-1.5" role="group" aria-labelledby="invite-printers">
                          <span id="invite-printers" class="font-medium">Printers</span>
                          <div class="flex flex-wrap gap-x-4 gap-y-1.5">
                            {#each queues as queue, i (queue)}
                              <div class="flex items-center gap-2">
                                <input id="invite-queue-{i}" class="checkbox" type="checkbox" value={queue} bind:group={inviteGrants} />
                                <label for="invite-queue-{i}" class="cursor-pointer">{queue}</label>
                              </div>
                            {/each}
                          </div>
                        </div>
                      {/if}
                      <div class="option-grid">
                        <label for="invite-days">Expires after</label>
                        <div class="flex min-w-0 gap-2">
                          <NativeSelect id="invite-days" bind:value={inviteDays}>
                            {#each INVITE_DAY_PRESETS as n (n)}<option value={String(n)}>{n === 1 ? '1 day' : `${n} days`}</option>{/each}
                            <option value="custom">Custom</option>
                            <option value="none">No expiry</option>
                          </NativeSelect>
                          {#if inviteDays === 'custom'}
                            <Input class="w-24 shrink-0" aria-label="Days until it expires" type="number" min="1" max={MAX_INVITE_DAYS} bind:value={customDays} />
                          {/if}
                        </div>
                        <label for="invite-jobs">Prints in all</label>
                        <div class="flex min-w-0 gap-2">
                          <NativeSelect id="invite-jobs" bind:value={inviteJobs}>
                            {#each INVITE_JOB_PRESETS as n (n)}<option value={String(n)}>{n}</option>{/each}
                            <option value="custom">Custom</option>
                            <option value="none">No limit</option>
                          </NativeSelect>
                          {#if inviteJobs === 'custom'}
                            <Input class="w-24 shrink-0" aria-label="Prints allowed" type="number" min="1" max={MAX_INVITE_JOBS} bind:value={customJobs} />
                          {/if}
                        </div>
                        <label for="invite-daily">Jobs per UTC day</label>
                        <Input id="invite-daily" class="w-24" type="number" min="0" max="10000" bind:value={inviteDaily} />
                      </div>
                      <div class="flex flex-wrap gap-2">
                        <Button disabled={!inviteGrants.length} onclick={() => act(createInvite)}>Create invite</Button>
                        <Button variant="ghost" onclick={() => (inviting = false)}>Cancel</Button>
                      </div>
                    </Card.Content>
                  </Card.Root>
                {:else}
                  <Card.Root class={CARD} role="group" aria-labelledby="account-title">
                    <Card.Header>
                      <Card.Title id="account-title">{editing ? 'Edit account' : 'Add account'}</Card.Title>
                      {#if account?.invite}<Card.Description>Guest invite: {describeInvite(account)}</Card.Description>{/if}
                    </Card.Header>
                    <Card.Content class="gap-3">
                      <div class="grid min-w-0 gap-1.5">
                        <Label for="target">Nostr account (npub or hex)</Label>
                        <Input id="target" class="font-mono" type="text" disabled={editing} bind:value={target} />
                        {#if targetKey && nameOf(targetKey)}
                          <span class="truncate text-xs text-muted-foreground" title={npub(targetKey)}>{nameOf(targetKey)}</span>
                        {/if}
                      </div>
                      <div class="option-grid">
                        <label for="limit">Jobs per UTC day</label>
                        <Input id="limit" class="w-24" type="number" min="0" max="10000" bind:value={limit} />
                      </div>
                      <div class="flex items-center gap-2">
                        <Switch id="enabled" disabled={!!original?.owner} bind:checked={enabled} />
                        <label for="enabled" class="cursor-pointer">Enabled</label>
                      </div>
                      {#if queues.length}
                        <div class="grid gap-1.5" role="group" aria-labelledby="account-printers">
                          <span id="account-printers" class="font-medium">Printers</span>
                          <div class="flex flex-wrap gap-x-4 gap-y-1.5">
                            {#each queues as queue, i (queue)}
                              <div class="flex items-center gap-2">
                                <input id="queue-{i}" class="checkbox" type="checkbox" value={queue} bind:group={grants} />
                                <label for="queue-{i}" class="cursor-pointer">{queue}</label>
                              </div>
                            {/each}
                          </div>
                        </div>
                      {/if}
                      <div class="flex flex-wrap gap-2">
                        <Button disabled={!target} onclick={() => act(save)}>{editing ? 'Save' : 'Add'}</Button>
                        {#if editing}<Button variant="ghost" onclick={() => edit()}>Cancel</Button>{/if}
                        {#if account?.invite && account.enabled}<Button
                            variant="outline"
                            onclick={() => account && act(() => endInvite(account))}>End invite</Button
                          >{/if}
                        {#if account && !account.owner}<Button
                            variant="destructive"
                            onclick={() => account && act(() => removeAccount(account))}
                            ><Trash2Icon aria-hidden="true" />Remove user</Button
                          >{/if}
                      </div>
                    </Card.Content>
                  </Card.Root>
                {/if}
              {/if}
        {/if}
        </fieldset>
      </div>
    </div>
    </div>
    {#if sharing && me}
      <ShareDialog fields={shareFields} onclose={() => (sharing = false)} />
    {/if}
    {#if inviteUrl}
      <ShareDialog
        title="Invite link"
        fields={[{ id: 'invite-link', label: 'Invite link', value: inviteUrl }]}
        note="This link works like a password: anyone with it can print as the guest until the invite ends. It is shown only once; copy it now."
        onclose={() => (inviteUrl = '')}
      />
    {/if}
    {#if signIn}
      <ProgressDialog
        title={signIn.error ? "Couldn't sign in" : 'Signing in'}
        steps={[...LOGIN_STEPS]}
        step={signIn.step}
        error={signIn.error}
        onclose={() => (signIn = undefined)}
      />
    {/if}
    <StatusLine
      fields={[
        message || (busy ? 'Working…' : 'Ready'),
        me ? roleOf(me) : 'Not connected',
        ...(me ? [`${printers.length} printer${printers.length === 1 ? '' : 's'}`] : []),
      ]}
    />
  </div>
</Tooltip.Provider>
