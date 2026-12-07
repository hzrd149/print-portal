import { useEffect, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from 'react';
import { intent, upload } from '@napplet/sdk';
import {
  BanIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  FolderOpenIcon,
  ListChecksIcon,
  LogOutIcon,
  NotebookPenIcon,
  PrinterIcon,
  RefreshCcwIcon,
  RotateCwIcon,
  ServerIcon,
  Share2Icon,
  ShieldIcon,
  TicketIcon,
  Trash2Icon,
  UserPlusIcon,
  UsersIcon,
  WrenchIcon,
  XIcon,
  type LucideIcon,
} from 'lucide-react';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { jobMessage } from '@/components/jobs/job-text';
import { RoleBadge } from '@/components/admin/RoleBadge';
import { formatWhen, jobOptionsText } from '@/components/jobs/job-model';
import { JobStatusBadge } from '@/components/jobs/JobStatusBadge';
import { Badge } from '@/components/ui/badge';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Switch } from '@/components/ui/switch';
import { TooltipProvider } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { parsePubkey, parseServerAddress } from '@print-portal/client/address';
import {
  ACCEPT,
  connectClient,
  FsPickerUnavailable,
  loadRecent,
  pickDocument,
  readDocumentFile,
  saveRecent,
  type PickedFile,
} from '../api.js';
import type { LoginStep, PrintClient } from '@print-portal/client/client';
import { docProblem, isLarge, mib } from '@print-portal/client/documents';
import { toPrintError } from '@print-portal/client/errors';
import { nappletUploader } from '@print-portal/client/napplet';
import { SUBMIT_SETTLING, type PrintProgress, type PrintState } from '@print-portal/client/print';
import { runtimeHasDomain } from '../domain-availability.js';
import { describe, PDF } from '@print-portal/client/formats';
import { intentServer, NAPPLET_NADDR, PAJA_URL, pajaIntentLink, PRINT_OPEN, printOpenUri } from '../intent.js';
import { describeInvite, INVITE_DAY_PRESETS, INVITE_JOB_PRESETS, inviteLink, WEB_APP_URL } from '@/lib/invite-link';
import { npub, shortKey as short } from '../names.js';
import { PaperPresetsProvider } from '../paper-presets';
import { paperError, withPaper, type Paper } from '../paper.js';
import {
  defaultOptions,
  NO_CAPABILITIES,
  parsePageRanges,
  type PrintCapabilities,
  type PrintOptions as JobOptions,
} from '@print-portal/client/print-options';
import { useNames } from '../profiles';
import {
  MAX_BYTES,
  MAX_INVITE_DAYS,
  MAX_INVITE_JOBS,
  TERMINAL_JOB_STATUSES,
  type Account,
  type AccountCounts,
  type AccountKind,
  type Job,
  type PrinterAccess,
  type PrinterStats,
} from '@print-portal/client/protocol';
import { forget, remember, type RecentServer } from '../recent.js';
import { Button } from '@/components/ui/button';
import { CheckBox, Input, NativeSelect } from './kit';
import { NoteComposer } from './NoteComposer';
import { Preview } from './Preview';
import { PrintOptions } from './PrintOptions';
import { ProgressDialog } from './ProgressDialog';
import { ShareDialog } from './ShareDialog';
import { StatusLine } from './StatusLine';
import { TipButton } from './TipButton';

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
const webApp = import.meta.env.VITE_WEB_APP_URL || WEB_APP_URL;
const canUpload = runtimeHasDomain('upload');

type Tab = 'print' | 'jobs' | 'printers' | 'accounts';

/** Which page of which list the tabs show; loaders take it explicitly so a change and its reload agree. */
interface View {
  /** Every user's jobs (admins), optionally on one printer. */
  all: boolean;
  jobPrinter: string;
  offset: number;
  userKind: AccountKind;
  userOffset: number;
  accessOffset: number;
}
const VIEW0: View = { all: false, jobPrinter: '', offset: 0, userKind: 'members', userOffset: 0, accessOffset: 0 };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const roleOf = (row: Account | PrinterAccess) =>
  row.owner ? 'Owner' : row.admin ? 'Admin' : row.invite ? 'Guest' : 'User';
/** Accept a pasted `nostr:` URI as well as a bare address. */
const cleanAddress = (value: string) => value.trim().replace(/^nostr:/i, '');
const holds = (row: PrinterAccess, name: string) => row.printers.split(',').includes(name);
const toggled = (list: string[], item: string, on: boolean) =>
  on ? [...list.filter((x) => x !== item), item] : list.filter((x) => x !== item);

/** "today", "yesterday", "3 days ago": recent servers are told apart by when they were used. */
function ago(time: number) {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(time).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days > 30) return formatWhen(time);
  return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(-days, 'day');
}

function addressProblem(address: string) {
  if (!address.trim()) return '';
  try {
    parseServerAddress(cleanAddress(address));
    return '';
  } catch {
    return "That isn't a print server address. It starts with nprofile1, or is a 64-character hex key.";
  }
}

/** Space or Enter picks a listbox option. */
function onEnter(event: KeyboardEvent, fn: () => void) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    fn();
  }
}

/** A number field holding a number (NaN while empty). */
function NumberInput({
  value,
  onValue,
  ...props
}: Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'type'> & {
  value: number;
  onValue: (n: number) => void;
}) {
  return (
    <Input
      type="number"
      value={Number.isNaN(value) ? '' : value}
      onChange={(e) => onValue(e.currentTarget.valueAsNumber)}
      {...props}
    />
  );
}

function Pager({ at, count, go }: { at: number; count: number; go: (delta: number) => void }) {
  return (
    <div className="flex items-center gap-1">
      <TipButton variant="ghost" size="icon-sm" tip="Previous page" disabled={!at} onClick={() => go(-PAGE)}>
        <ChevronLeftIcon />
      </TipButton>
      <TipButton variant="ghost" size="icon-sm" tip="Next page" disabled={count < PAGE} onClick={() => go(PAGE)}>
        <ChevronRightIcon />
      </TipButton>
    </div>
  );
}

/** A labelled group of queue checkboxes. */
function QueueChecks({
  id,
  queues,
  checked,
  onChange,
}: {
  id: string;
  queues: string[];
  checked: string[];
  onChange: (next: string[]) => void;
}) {
  return (
    <div className="grid gap-1.5" role="group" aria-labelledby={id}>
      <span id={id} className="font-medium">
        Printers
      </span>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5">
        {queues.map((queue, i) => (
          <div key={queue} className="flex items-center gap-2">
            <CheckBox
              id={`${id}-${i}`}
              value={queue}
              checked={checked.includes(queue)}
              onChange={(e) => onChange(toggled(checked, queue, e.currentTarget.checked))}
            />
            <label htmlFor={`${id}-${i}`} className="cursor-pointer">
              {queue}
            </label>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Portal({ user }: { user: string }) {
  return (
    <PaperPresetsProvider user={user}>
      <TooltipProvider delay={400}>
        <PortalBody user={user} />
      </TooltipProvider>
    </PaperPresetsProvider>
  );
}

function PortalBody({ user }: { user: string }) {
  const { label, nameOf } = useNames();
  const [address, setAddress] = useState(import.meta.env.VITE_PRINT_SERVER ?? '');
  const [recent, setRecent] = useState<RecentServer[]>([]);
  // Explain a malformed address only once the user has finished typing it.
  const [addressTouched, setAddressTouched] = useState(false);
  const addressError = addressProblem(address);
  const api = useRef<PrintClient>(null);
  const [me, setMe] = useState<Account>();
  // The sign-in dialog: open while connecting, and kept open to show a failure.
  const [signIn, setSignIn] = useState<{ step: number; error?: string }>();
  // The Share dialog on the Printers tab: open while set.
  const [sharing, setSharing] = useState(false);
  // Create invite (Accounts tab): the form while set, then the link, shown once.
  // The guest's secret key exists only in `inviteUrl` and is dropped on close.
  const [inviting, setInviting] = useState(false);
  const [inviteGrants, setInviteGrants] = useState<string[]>([]);
  const [inviteDays, setInviteDays] = useState('7');
  const [customDays, setCustomDays] = useState(14);
  const [inviteJobs, setInviteJobs] = useState('5');
  const [customJobs, setCustomJobs] = useState(10);
  const [inviteDaily, setInviteDaily] = useState(10);
  const [inviteUrl, setInviteUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [message, setMessage] = useState('');
  const [progress, setProgress] = useState<number>();
  const [tab, setTab] = useState<Tab>('print');
  const [printers, setPrinters] = useState<string[]>([]);
  const [printer, setPrinter] = useState('');
  // MIME types each granted queue accepts; older servers send none, meaning PDF only.
  const [formats, setFormats] = useState<Record<string, string[]>>({});
  const [composing, setComposing] = useState(false);
  const generated = useRef<{ id: string; paper: Paper }>(undefined);
  const [file, setFile] = useState<PickedFile>();
  const accepted = formats[printer] ?? [PDF];
  const unsupported = !!file && !accepted.includes(file.format.mime);
  // Files over MAX_BYTES go as an encrypted blob: the server sets the limit
  // (0 = it does not download), and the shell must offer NAP-UPLOAD.
  const [maxBlob, setMaxBlob] = useState(0);
  const maxFile = canUpload && maxBlob > MAX_BYTES ? maxBlob : MAX_BYTES;
  // Checked against the current server, so the warning follows a reconnect or a changed limit.
  const tooLarge = !file
    ? ''
    : isLarge(file) && maxBlob > MAX_BYTES && !canUpload
      ? `This file is ${mib(file.size)}. The print server takes files up to ${mib(maxBlob)}, but this shell cannot upload files over ${mib(MAX_BYTES)}.`
      : docProblem(file, undefined, maxBlob);
  const sizeNote =
    maxBlob > MAX_BYTES && !canUpload
      ? ` (this shell cannot upload larger files; the server takes up to ${mib(maxBlob)})`
      : '';
  // Where the last failed print of a file stands, so a retry resumes the upload and never prints twice.
  const printState = useRef<{ file: string; state: PrintState }>(undefined);
  // Per-queue settings from printers_list (null when CUPS could not describe
  // the queue), and this job's choices, reset to a queue's defaults on switch.
  const [capabilities, setCapabilities] = useState<Record<string, PrintCapabilities | null>>({});
  const [jobOptions, setJobOptions] = useState<JobOptions>({});
  const optionsFor = useRef('');
  const caps = capabilities[printer] ?? null;
  const noteOptions = (base: JobOptions, paper: Paper) => {
    const options = withPaper(base, paper);
    if (caps?.scaling.supported.includes('none')) options.scaling = 'none';
    return options;
  };
  useEffect(() => {
    if (printer === optionsFor.current && caps) return;
    // Only a queue whose capabilities have arrived counts as done: a printer
    // remembered from the last visit is chosen before printers_list answers,
    // and its defaults must still apply once they do.
    optionsFor.current = caps ? printer : '';
    const defaults = caps ? defaultOptions(caps) : {};
    const note = generated.current;
    setJobOptions(note && note.id === file?.id ? noteOptions(defaults, note.paper) : defaults);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- noteOptions only reads caps
  }, [printer, caps, file]);
  function stageNote(doc: PickedFile, paper: Paper) {
    generated.current = { id: doc.id, paper };
    setFile(doc);
    setJobOptions(noteOptions(jobOptions, paper));
    setAttempted(false);
    setComposing(false);
  }
  const invalidPaper = paperError(jobOptions, caps ?? NO_CAPABILITIES);
  let pagesInvalid = false;
  try {
    if (jobOptions.pages?.trim()) parsePageRanges(jobOptions.pages);
  } catch {
    pagesInvalid = true;
  }
  // Browse uses the shell's NAP-FS picker, and falls back for good to a plain
  // file input when fs is absent or its picker fails (some shells inject fs
  // but answer pickFile with `unsupported`).
  const [fsPicker, setFsPicker] = useState(() => runtimeHasDomain('fs'));
  const fileInput = useRef<HTMLInputElement>(null);
  const [attempted, setAttempted] = useState(false);
  const [view, setView] = useState<View>(VIEW0);
  const [counts, setCounts] = useState<AccountCounts>();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [users, setUsers] = useState<Account[]>([]);
  const [queues, setQueues] = useState<string[]>([]);
  const [selectedJob, setSelectedJob] = useState('');
  // Admin printers view: queue stats, a page of accounts with their grants, and
  // an optional printer filter for the all-jobs list.
  const [stats, setStats] = useState<PrinterStats[]>([]);
  const [access, setAccess] = useState<PrinterAccess[]>([]);
  // Grants being changed: shown at once, until the server answers.
  const [pendingGrants, setPendingGrants] = useState<Record<string, boolean>>({});
  const [selectedPrinter, setSelectedPrinter] = useState('');
  const [original, setOriginal] = useState<Account>();
  const [target, setTarget] = useState('');
  const [grants, setGrants] = useState<string[]>([]);
  const [limit, setLimit] = useState(10);
  const [enabled, setEnabled] = useState(true);

  const job = jobs.find((row) => row.id === selectedJob);
  const editing = !!original;
  const account = users.find((row) => row.pubkey === original?.pubkey);
  let targetKey = '';
  try {
    targetKey = parsePubkey(target);
  } catch {
    /* not a key yet */
  }
  const queue = stats.find((row) => row.name === selectedPrinter);
  const tabs: [Tab, string, LucideIcon][] = [
    ['print', 'Print', PrinterIcon],
    ['jobs', view.all ? 'All jobs' : 'My jobs', ListChecksIcon],
    ...(me?.admin ? [['printers', 'Printers', WrenchIcon] as [Tab, string, LucideIcon]] : []),
    ...(me?.owner ? [['accounts', 'Accounts', UsersIcon] as [Tab, string, LucideIcon]] : []),
  ];
  const shareFields = me
    ? [
        { id: 'share-intent', label: 'NAP-INTENT URI', value: printOpenUri(address) },
        { id: 'share-paja', label: 'Kehto Paja link', value: pajaIntentLink(address, NAPPLET_NADDR, PAJA_URL) },
      ]
    : [];

  useEffect(() => {
    let live = true;
    void loadRecent(user).then((list) => {
      if (live) setRecent(list);
    });
    return () => {
      live = false;
    };
  }, [user]);

  // The intent subscription lives for the whole session; it calls the latest openServer.
  const openLatest = useRef<(server: string) => Promise<void>>(async () => {});
  useEffect(() => {
    openLatest.current = openServer;
  });
  useEffect(() => {
    if (!runtimeHasDomain('intent')) return;
    // The runtime replays a delivery retained before this subscription.
    const sub = intent.onDelivery((delivery) => {
      if (delivery.convention !== PRINT_OPEN) return;
      const server = intentServer(delivery.payload);
      if (server) void openLatest.current(server);
    });
    return () => sub.close();
  }, []);

  function call<T>(name: string, args?: Record<string, unknown>) {
    if (!api.current) throw Error('Not connected');
    return api.current.call<T>(name, args);
  }

  /** Open a server named by a `napplet:print/open` intent, switching if signed in elsewhere. */
  async function openServer(server: string) {
    const { pubkey } = parseServerAddress(server);
    if (me && parseServerAddress(address).pubkey === pubkey) return;
    if (busyRef.current) {
      setMessage('Finish the current task, then connect to the requested server.');
      if (!me) setAddress(server);
      return;
    }
    await act(async () => {
      if (me) await disconnect();
      setAddress(server);
      await connect(server);
    });
  }
  function keepRecent(next: RecentServer[]) {
    setRecent(next);
    void saveRecent(user, next);
  }

  async function act(fn: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMessage('');
    try {
      await fn();
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      busyRef.current = false;
      setBusy(false);
      setProgress(undefined);
    }
  }
  async function listJobs(v: View = view) {
    const filter = v.all && v.jobPrinter ? { printer: v.jobPrinter } : {};
    const tool = (v.all ? 'admin_' : '') + 'jobs_list';
    setJobs((await call<{ jobs: Job[] }>(tool, { offset: v.offset, ...filter })).jobs);
  }
  /** Switch tabs and reload what the tab shows: job states and queue counts change on the server. */
  function openTab(id: Tab) {
    setTab(id);
    const load = id === 'jobs' ? () => listJobs() : id === 'printers' ? () => listPrinters() : null;
    if (load && !busyRef.current) load().catch((e: unknown) => setMessage(errorText(e)));
  }
  async function listPrinters(v: View = view) {
    const page = await call<{ printers: PrinterStats[]; users: PrinterAccess[] }>('admin_printers_list', {
      offset: v.accessOffset,
    });
    setStats(page.printers);
    setAccess(page.users);
    setSelectedPrinter((current) =>
      page.printers.some((row) => row.name === current) ? current : (page.printers[0]?.name ?? ''),
    );
  }
  /** Reload everything the signed-in account can see; `want` is the printer to keep if still granted. */
  async function refresh(v: View = view, account = me, want = printer) {
    const list = await call<{
      printers: string[];
      formats?: Record<string, string[]>;
      options?: Record<string, PrintCapabilities | null>;
      max_blob_bytes?: number;
    }>('printers_list');
    setMaxBlob(list.max_blob_bytes ?? 0);
    setPrinters(list.printers);
    setFormats(list.formats ?? {});
    setCapabilities(list.options ?? {});
    setPrinter(list.printers.includes(want) ? want : (list.printers[0] ?? ''));
    await listJobs(v);
    if (account?.admin) await listPrinters(v);
    if (account?.owner) {
      const page = await call<{ users: Account[]; queues: string[]; counts?: AccountCounts }>('admin_users_list', {
        offset: v.userOffset,
        kind: v.userKind,
      });
      // Servers before 0.3.1 ignore `kind` and send no counts.
      setUsers(page.users.filter((row) => (v.userKind === 'guests' ? !!row.invite : !row.invite)));
      setQueues(page.queues);
      setCounts(page.counts);
    }
  }
  /** Change which page or list a tab shows, then reload it. */
  async function showView(change: Partial<View>, load: (v: View) => Promise<void>) {
    const next = { ...view, ...change };
    setView(next);
    await load(next);
  }
  function submitAddress() {
    setAddressTouched(true);
    if (address.trim() && !addressError) void act(() => connect(cleanAddress(address)));
  }
  async function connect(serverAddress: string) {
    let step = 0;
    const show = (index: number) => {
      step = index;
      setSignIn({ step });
    };
    show(0);
    try {
      api.current = connectClient(serverAddress, user);
      const account = await api.current.login((s) => show(stepIndex(s)));
      show(stepIndex('load'));
      // Prefer the queue last used on this server; refresh() keeps it if still granted.
      const { pubkey } = parseServerAddress(serverAddress);
      await refresh(VIEW0, account, recent.find((row) => row.pubkey === pubkey)?.printer ?? '');
      setAddress(serverAddress);
      setMe(account);
    } catch (e) {
      resetConnection();
      setSignIn({ step, error: errorText(e) });
      throw e;
    }
    setSignIn(undefined);
    keepRecent(remember(recent, serverAddress, Date.now()));
    setMessage('Signed in');
  }
  async function disconnect() {
    try {
      await api.current?.logout();
    } finally {
      resetConnection();
    }
  }
  function resetConnection() {
    setMe(undefined);
    setPrinters([]);
    setComposing(false);
    generated.current = undefined;
    setPrinter('');
    setFormats({});
    setCapabilities({});
    setMaxBlob(0);
    printState.current = undefined;
    setJobOptions({});
    optionsFor.current = '';
    setJobs([]);
    setUsers([]);
    setQueues([]);
    setStats([]);
    setAccess([]);
    setPendingGrants({});
    setFile(undefined);
    setAttempted(false);
    setView(VIEW0);
    setCounts(undefined);
    setSelectedPrinter('');
    setTab('print');
    setSelectedJob('');
    setInviting(false);
    setInviteUrl('');
    edit();
  }
  async function print() {
    if (!file || !printer || unsupported || tooLarge || invalidPaper) return;
    if (!api.current) throw Error('Not connected');
    const doc = file;
    const onProgress = ({ stage, share }: PrintProgress) => {
      if (share !== null) setProgress(share);
      setMessage(
        stage === 'checking'
          ? 'Checking whether the last attempt was queued…'
          : stage === 'encrypting'
            ? 'Encrypting…'
            : stage === 'uploading'
              ? `Uploading ${Math.floor(100 * (share ?? 0))}%`
              : stage === 'registering'
                ? 'Handing the upload to the print server…'
                : // A blob is downloaded first, which may take the server up to 2 minutes.
                  isLarge(doc)
                  ? 'The print server is downloading the file…'
                  : 'Sending to printer…',
      );
    };
    let done: Job;
    try {
      // The library resumes from the last attempt's state: it asks whether a lost submit
      // landed, reuses an uploaded blob, and switches to a fresh id when the settings changed.
      done = await api.current.print(doc, {
        printer,
        options: jobOptions,
        uploader: canUpload ? nappletUploader(upload) : undefined,
        onProgress,
        state: printState.current?.file === doc.id ? printState.current.state : undefined,
        onState: (state) => {
          printState.current = { file: doc.id, state };
        },
      });
    } catch (e) {
      setAttempted(true);
      const error = toPrintError(e);
      throw Error(
        error.message === SUBMIT_SETTLING
          ? `${error.message}.`
          : error.kind === 'unanswered'
            ? `No answer from the print server (${error.message}). Retry to check whether the job was queued.`
            : error.kind === 'upload-limit'
              ? `${error.message}. Wait for your other uploads to finish or expire, then retry.`
              : error.kind === 'upload-lost'
                ? `${error.message}. Retry to upload it again.`
                : error.message,
      );
    }
    keepRecent(remember(recent, address, Date.now(), printer));
    setFile(undefined);
    setAttempted(false);
    printState.current = undefined;
    setMessage(jobMessage(done));
    setSelectedJob(done.id);
    await listJobs();
  }
  async function browse() {
    if (fsPicker) {
      let unavailable = false;
      await act(async () => {
        try {
          setFile(await pickDocument());
          setAttempted(false);
        } catch (e) {
          if (!(e instanceof FsPickerUnavailable)) throw e;
          unavailable = true;
          setFsPicker(false);
        }
      });
      if (!unavailable) return;
    }
    fileInput.current?.click();
  }
  function edit(row?: Account) {
    if (row) setInviting(false);
    setOriginal(row);
    setTarget(row?.pubkey ?? '');
    setLimit(row?.daily_jobs ?? 10);
    setEnabled(!!(row?.enabled ?? true));
    setGrants(row?.printers.split(',').filter(Boolean) ?? []);
  }
  async function save() {
    const pubkey = parsePubkey(target);
    if (!Number.isInteger(limit) || limit < 0 || limit > 10000) throw Error('Enter a daily job limit from 0 to 10000');
    const chosen = [...grants];
    if (original) {
      const before = original.printers.split(',').filter(Boolean);
      const grantsChanged = chosen.length !== before.length || chosen.some((p) => !before.includes(p));
      await call('admin_users_update', {
        pubkey,
        ...(grantsChanged ? { printers: chosen, previous_printers: original.printers } : {}),
        ...(limit !== original.daily_jobs ? { daily_jobs: limit } : {}),
        ...(enabled !== !!original.enabled ? { enabled } : {}),
      });
    } else {
      await call('admin_users_add', { pubkey, printers: chosen, daily_jobs: limit, enabled });
    }
    setMessage(editing ? 'Account saved' : 'Account added');
    edit();
    await refresh();
  }
  function startInvite() {
    edit();
    setInviting(true);
    setInviteGrants(queues.length === 1 ? [...queues] : []);
  }
  async function createInvite() {
    const days = inviteDays === 'none' ? null : inviteDays === 'custom' ? customDays : Number(inviteDays);
    const prints = inviteJobs === 'none' ? null : inviteJobs === 'custom' ? customJobs : Number(inviteJobs);
    if (!inviteGrants.length) throw Error('Choose at least one printer for the invite');
    if (days === null && prints === null) throw Error('An invite needs an expiry, a print limit or both');
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > MAX_INVITE_DAYS))
      throw Error(`Enter a number of days from 1 to ${MAX_INVITE_DAYS}`);
    if (prints !== null && (!Number.isInteger(prints) || prints < 1 || prints > MAX_INVITE_JOBS))
      throw Error(`Enter a number of prints from 1 to ${MAX_INVITE_JOBS}`);
    if (!Number.isInteger(inviteDaily) || inviteDaily < 0 || inviteDaily > 10000)
      throw Error('Enter a daily job limit from 0 to 10000');
    // A fresh key made here; only its public key goes to the server.
    const secret = generateSecretKey();
    await call('admin_invites_create', {
      pubkey: getPublicKey(secret),
      printers: queues.filter((q) => inviteGrants.includes(q)),
      daily_jobs: inviteDaily,
      ...(days !== null ? { expires: Date.now() + days * 86_400_000 } : {}),
      ...(prints !== null ? { max_jobs: prints } : {}),
    });
    setInviteUrl(inviteLink({ secret, server: address, by: user }, webApp));
    setInviting(false);
    setMessage('Invite created');
    await showView({ userKind: 'guests', userOffset: 0 }, (v) => refresh(v));
  }
  async function endInvite(row: Account) {
    await call('admin_users_update', { pubkey: row.pubkey, enabled: false });
    edit();
    await refresh();
    setMessage('Invite ended');
  }
  async function setRole(row: Account) {
    await call('admin_users_set_role', { pubkey: row.pubkey, admin: !row.admin });
    await refresh();
  }
  async function removeAccount(row: Account) {
    await call('admin_users_remove', { pubkey: row.pubkey });
    edit();
    await refresh();
    setMessage('Account removed');
  }
  async function grant(row: PrinterAccess, name: string, granted: boolean) {
    const key = `${row.pubkey}:${name}`;
    // The box shows the new state at once; it falls back if the server refuses.
    setPendingGrants((p) => ({ ...p, [key]: granted }));
    try {
      await call('admin_printers_grant', { printer: name, pubkey: row.pubkey, granted });
      setMessage(`${granted ? 'Granted' : 'Revoked'} ${name} for ${label(row.pubkey)}`);
      await refresh();
    } finally {
      setPendingGrants(({ [key]: _, ...rest }) => rest);
    }
  }
  async function showJobs(name: string) {
    setSelectedJob('');
    setTab('jobs');
    await showView({ all: true, jobPrinter: name, offset: 0 }, listJobs);
  }
  async function inspect(row: Job, cancel: boolean) {
    const tool = (view.all ? 'admin_' : '') + 'jobs_' + (cancel ? 'cancel' : 'get');
    const updated = await call<Job>(tool, { id: row.id });
    setJobs((list) => list.map((item) => (item.id === row.id ? updated : item)));
    setMessage(jobMessage(updated));
  }

  const printPane = (
    <Card className={CARD} role="group" aria-labelledby="print-title">
      <CardHeader>
        <CardTitle id="print-title">Print a document</CardTitle>
        <CardDescription className="truncate" title={npub(user)}>
          Printing as {label(user)}
        </CardDescription>
      </CardHeader>
      <CardContent className="gap-3">
        {!!me?.invite && (
          <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <Badge variant="secondary">
              <TicketIcon aria-hidden />
              Guest access
            </Badge>
            {describeInvite(me)}
          </p>
        )}
        {printers.length ? (
          // Stacked when narrow; from 896px the document fills the left and the printer and settings the right.
          <div className="grid grid-cols-1 gap-3 @4xl:grid-cols-[minmax(0,1fr)_minmax(16rem,24rem)] @4xl:grid-rows-[auto_1fr]">
            <div className="grid min-w-0 content-start gap-1.5 @4xl:col-start-2 @4xl:row-start-1">
              <Label htmlFor="printer">Printer</Label>
              <NativeSelect id="printer" value={printer} onChange={(e) => setPrinter(e.currentTarget.value)}>
                {printers.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </NativeSelect>
            </div>
            <div className="grid min-w-0 content-start gap-3 @4xl:col-start-1 @4xl:row-span-2 @4xl:row-start-1">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Button variant="outline" onClick={() => void browse()}>
                  <FolderOpenIcon aria-hidden />
                  Browse…
                </Button>
                <Button variant="outline" onClick={() => setComposing(!composing)}>
                  {composing ? <XIcon aria-hidden /> : <NotebookPenIcon aria-hidden />}
                  {composing ? 'Close editor' : 'Quick note'}
                </Button>
                <span className="min-w-0 flex-1 truncate text-muted-foreground" title={file?.name}>
                  {file
                    ? `${file.name} (${file.bytes.length > 1048576 ? mib(file.bytes.length) : `${Math.ceil(file.bytes.length / 1024)} KB`})`
                    : 'No file selected'}
                </span>
              </div>
              {composing && (
                <NoteComposer
                  key={printer}
                  caps={caps ?? NO_CAPABILITIES}
                  current={jobOptions}
                  onStage={stageNote}
                  disabled={busy}
                />
              )}
              {!caps && invalidPaper && (
                <p role="alert" className="text-xs text-destructive">
                  {invalidPaper}
                </p>
              )}
              {file ? (
                <>
                  <Preview key={file.id} file={file} />
                  {unsupported && (
                    <p className="text-xs text-destructive" role="alert">
                      {printer} cannot print {file.format.label} files. It accepts {describe(accepted)}.
                    </p>
                  )}
                  {tooLarge && (
                    <p className="text-xs text-destructive" role="alert">
                      {tooLarge}
                    </p>
                  )}
                </>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Accepts {describe(accepted)}, up to {mib(maxFile)}
                  {sizeNote}.
                </p>
              )}
            </div>
            {/* Its own container, so the settings grid sizes to the column, not the frame. */}
            <div className="@container grid min-w-0 content-start gap-3 @4xl:col-start-2 @4xl:row-start-2">
              {caps && <PrintOptions caps={caps} options={jobOptions} onChange={setJobOptions} disabled={busy} />}
              {progress !== undefined && <Progress max={1} value={progress} aria-label="Upload progress" />}
              <div>
                <Button
                  className="px-4"
                  disabled={
                    composing || !file || !printer || unsupported || !!tooLarge || pagesInvalid || !!invalidPaper
                  }
                  onClick={() => void act(print)}
                >
                  <PrinterIcon aria-hidden />
                  {attempted ? 'Retry' : 'Print'}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-muted-foreground">
            No printer is granted to this account. Ask an administrator for access.
          </p>
        )}
      </CardContent>
    </Card>
  );

  const connectPane = (
    <div className="grid grid-cols-1 items-start gap-2 @2xl:grid-cols-2">
      {recent.length > 0 && (
        <Card className={CARD} role="group" aria-labelledby="recent-title">
          <CardHeader>
            <CardTitle id="recent-title">Your print servers</CardTitle>
          </CardHeader>
          <CardContent className="px-1.5">
            <ul
              className="list max-h-none min-h-0 divide-y-0 rounded-none bg-transparent shadow-none ring-0"
              aria-label="Recent print servers"
            >
              {recent.map((row) => (
                <li key={row.pubkey} className="flex items-stretch gap-1 rounded-lg p-0 hover:bg-muted/60">
                  <button
                    type="button"
                    className="grid min-w-0 flex-1 cursor-pointer gap-0.5 rounded-lg px-2 py-1.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                    title={`Connect to ${row.address}`}
                    onClick={() => void act(() => connect(row.address))}
                  >
                    <span className="flex min-w-0 items-center gap-2 font-medium">
                      <ServerIcon className="size-4 shrink-0 text-primary" aria-hidden />
                      <span className="truncate">Server {short(row.pubkey)}</span>
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {row.printer ? `Last printed on ${row.printer}` : 'No prints yet'} · {ago(row.used)}
                    </span>
                  </button>
                  <TipButton
                    variant="ghost"
                    size="icon-sm"
                    className="self-center text-muted-foreground hover:text-destructive"
                    tip="Forget this server"
                    aria-label={`Forget server ${short(row.pubkey)}`}
                    onClick={() => keepRecent(forget(recent, row.pubkey))}
                  >
                    <XIcon />
                  </TipButton>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
      <Card className={CARD} role="group" aria-labelledby="connect-title">
        <CardHeader>
          <CardTitle id="connect-title">
            {recent.length ? 'Connect to another server' : 'Connect to a print server'}
          </CardTitle>
          {!recent.length && (
            <CardDescription>Paste the print server address that the printer's owner shared with you.</CardDescription>
          )}
        </CardHeader>
        <CardContent className="gap-2">
          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor="server">Server address</Label>
            <div className="flex min-w-0 gap-2">
              <Input
                id="server"
                className="flex-1 font-mono"
                type="text"
                placeholder="nprofile1…"
                spellCheck={false}
                autoComplete="off"
                aria-invalid={addressTouched && !!addressError}
                aria-describedby="server-help"
                value={address}
                onChange={(e) => setAddress(e.currentTarget.value)}
                onBlur={() => setAddressTouched(true)}
                onKeyDown={(e) => e.key === 'Enter' && submitAddress()}
              />
              <Button disabled={!address.trim() || !!addressError} onClick={submitAddress}>
                Connect
              </Button>
            </div>
          </div>
          {addressTouched && addressError ? (
            <p id="server-help" className="text-xs text-destructive" role="alert">
              {addressError}
            </p>
          ) : (
            <p id="server-help" className="text-xs text-muted-foreground">
              Don't have one? Ask the printer's owner to send it from Printers → Share….
            </p>
          )}
          <p className="truncate text-xs text-muted-foreground" title={npub(user)}>
            Signing in as {label(user)}. Only accounts the owner has added can print.
          </p>
        </CardContent>
      </Card>
    </div>
  );

  const jobsPane = me && (
    <>
      {!!me.admin && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <div className="flex items-center gap-2">
            <Switch
              id="all-jobs"
              checked={view.all}
              disabled={busy}
              onCheckedChange={() =>
                void act(async () => {
                  setSelectedJob('');
                  await showView({ all: !view.all, jobPrinter: '', offset: 0 }, listJobs);
                })
              }
            />
            <label htmlFor="all-jobs" className="cursor-pointer">
              Show every user's jobs
            </label>
          </div>
          {view.all && view.jobPrinter && (
            <>
              <Badge variant="info" className="max-w-full">
                <PrinterIcon aria-hidden />
                <span className="truncate">{view.jobPrinter}</span>
              </Badge>
              <Button
                variant="link"
                size="xs"
                className="px-0"
                onClick={() => void act(() => showView({ jobPrinter: '', offset: 0 }, listJobs))}
              >
                Show all printers
              </Button>
            </>
          )}
        </div>
      )}
      <ul className="list" role="listbox" aria-label="Print jobs">
        {jobs.length ? (
          jobs.map((row) => {
            const settings = jobOptionsText(row);
            return (
              <li
                key={row.id}
                role="option"
                tabIndex={0}
                aria-selected={row.id === selectedJob}
                onClick={() => setSelectedJob(row.id)}
                onKeyDown={(e) => onEnter(e, () => setSelectedJob(row.id))}
              >
                <span className="flex min-w-0 items-center gap-2 font-medium">
                  <PrinterIcon className="size-4 shrink-0 text-primary" aria-hidden />
                  <span className="truncate">{row.printer}</span>
                </span>
                <JobStatusBadge status={row.status} title={row.status} />
                <span className="meta">
                  {formatWhen(row.created)}
                  {settings && <>&nbsp;· {settings}</>}
                  {view.all && (
                    <>
                      &nbsp;· <span title={npub(row.owner)}>{label(row.owner)}</span>
                    </>
                  )}
                </span>
                {row.reason && <span className="reason">{row.reason}</span>}
              </li>
            );
          })
        ) : (
          <li className="empty">No jobs on this page.</li>
        )}
      </ul>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Button variant="outline" disabled={!job} onClick={() => job && void act(() => inspect(job, false))}>
          <RefreshCcwIcon aria-hidden />
          Check status
        </Button>
        <Button
          variant="destructive"
          disabled={!job || TERMINAL_JOB_STATUSES.includes(job.status)}
          onClick={() => job && void act(() => inspect(job, true))}
        >
          <BanIcon aria-hidden />
          Cancel job
        </Button>
        <span className="flex-1" />
        <Pager
          at={view.offset}
          count={jobs.length}
          go={(delta) => void act(() => showView({ offset: view.offset + delta }, listJobs))}
        />
      </div>
    </>
  );

  let accessCard: ReactNode = null;
  if (me && queue) {
    const granted = access.filter((row) => holds(row, queue.name)).length;
    accessCard = (
      <Card className={CARD} role="group" aria-labelledby="access-title">
        <CardHeader>
          <CardTitle id="access-title">Access to {queue.name}</CardTitle>
          <CardDescription>
            {granted} of {access.length} account{access.length === 1 ? '' : 's'} can print here
          </CardDescription>
          <CardAction>
            <Button variant="outline" onClick={() => void act(() => showJobs(queue.name))}>
              Show jobs
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="gap-2">
          <ul
            className="list rounded-lg border bg-transparent shadow-none ring-0"
            aria-label={`Accounts that can print on ${queue.name}`}
          >
            {access.length ? (
              access.map((row, i) => {
                const locked = !!row.owner && !me.owner;
                const has = pendingGrants[`${row.pubkey}:${queue.name}`] ?? holds(row, queue.name);
                return (
                  <li key={row.pubkey} className="flex gap-2.5 py-0 hover:bg-muted/60">
                    <CheckBox
                      id={`access-${i}`}
                      checked={has}
                      disabled={locked}
                      onChange={(e) => {
                        const next = e.currentTarget.checked;
                        void act(() => grant(row, queue.name, next));
                      }}
                    />
                    <label
                      htmlFor={`access-${i}`}
                      className={cn(
                        'flex min-w-0 flex-1 items-center gap-1.5 py-2',
                        locked ? 'cursor-not-allowed' : 'cursor-pointer',
                      )}
                      title={locked ? "Only the server owner can change the owner's printers" : npub(row.pubkey)}
                    >
                      <span className={cn('min-w-0 truncate', !has && 'text-muted-foreground')}>
                        {label(row.pubkey)}
                      </span>
                      {row.pubkey === user && <span className="text-xs text-muted-foreground">(you)</span>}
                      <RoleBadge account={row} showUser />
                      {!row.enabled && <Badge variant="destructive">Disabled</Badge>}
                    </label>
                  </li>
                );
              })
            ) : (
              <li className="empty">No accounts on this page.</li>
            )}
          </ul>
          {(!!me.owner || !!view.accessOffset || access.length >= PAGE) && (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {!!me.owner && (
                <Button variant="outline" onClick={() => setTab('accounts')}>
                  <UsersIcon aria-hidden />
                  Manage accounts…
                </Button>
              )}
              <span className="flex-1" />
              {(!!view.accessOffset || access.length >= PAGE) && (
                <Pager
                  at={view.accessOffset}
                  count={access.length}
                  go={(delta) => void act(() => showView({ accessOffset: view.accessOffset + delta }, listPrinters))}
                />
              )}
            </div>
          )}
        </CardContent>
      </Card>
    );
  }

  const printersPane = (
    <>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 text-muted-foreground">Invite people with a link that opens this server.</span>
        <Button variant="outline" onClick={() => setSharing(true)}>
          <Share2Icon aria-hidden />
          Share…
        </Button>
      </div>
      <ul className="list" role="listbox" aria-label="Printers">
        {stats.length ? (
          stats.map((row) => (
            <li
              key={row.name}
              role="option"
              tabIndex={0}
              aria-selected={row.name === selectedPrinter}
              onClick={() => setSelectedPrinter(row.name)}
              onKeyDown={(e) => onEnter(e, () => setSelectedPrinter(row.name))}
            >
              <span className="flex min-w-0 items-center gap-2 font-medium">
                <PrinterIcon className="size-4 shrink-0 text-primary" aria-hidden />
                <span className="truncate">{row.name}</span>
              </span>
              <Badge
                variant={row.active ? 'info' : 'secondary'}
                title="Includes jobs whose final status could not be confirmed"
              >
                {row.active} unfinished
              </Badge>
              <span className="meta">
                {row.today} today · {access.filter((a) => holds(a, row.name)).length} with access
              </span>
            </li>
          ))
        ) : (
          <li className="empty">No printers are configured on this server.</li>
        )}
      </ul>
      {accessCard}
    </>
  );

  const accountForm = inviting ? (
    <Card className={CARD} role="group" aria-labelledby="invite-title">
      <CardHeader>
        <CardTitle id="invite-title">Invite a guest</CardTitle>
        <CardDescription>
          A one-off account for someone without a Nostr key. The link signs them in on the web app.
        </CardDescription>
      </CardHeader>
      <CardContent className="gap-3">
        {queues.length > 0 && (
          <QueueChecks id="invite-printers" queues={queues} checked={inviteGrants} onChange={setInviteGrants} />
        )}
        <div className="option-grid">
          <label htmlFor="invite-days">Expires after</label>
          <div className="flex min-w-0 gap-2">
            <NativeSelect id="invite-days" value={inviteDays} onChange={(e) => setInviteDays(e.currentTarget.value)}>
              {INVITE_DAY_PRESETS.map((n) => (
                <option key={n} value={String(n)}>
                  {n === 1 ? '1 day' : `${n} days`}
                </option>
              ))}
              <option value="custom">Custom</option>
              <option value="none">No expiry</option>
            </NativeSelect>
            {inviteDays === 'custom' && (
              <NumberInput
                className="w-24 shrink-0"
                aria-label="Days until it expires"
                min="1"
                max={MAX_INVITE_DAYS}
                value={customDays}
                onValue={setCustomDays}
              />
            )}
          </div>
          <label htmlFor="invite-jobs">Prints in all</label>
          <div className="flex min-w-0 gap-2">
            <NativeSelect id="invite-jobs" value={inviteJobs} onChange={(e) => setInviteJobs(e.currentTarget.value)}>
              {INVITE_JOB_PRESETS.map((n) => (
                <option key={n} value={String(n)}>
                  {n}
                </option>
              ))}
              <option value="custom">Custom</option>
              <option value="none">No limit</option>
            </NativeSelect>
            {inviteJobs === 'custom' && (
              <NumberInput
                className="w-24 shrink-0"
                aria-label="Prints allowed"
                min="1"
                max={MAX_INVITE_JOBS}
                value={customJobs}
                onValue={setCustomJobs}
              />
            )}
          </div>
          <label htmlFor="invite-daily">Jobs per UTC day</label>
          <NumberInput
            id="invite-daily"
            className="w-24"
            min="0"
            max="10000"
            value={inviteDaily}
            onValue={setInviteDaily}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!inviteGrants.length} onClick={() => void act(createInvite)}>
            Create invite
          </Button>
          <Button variant="ghost" onClick={() => setInviting(false)}>
            Cancel
          </Button>
        </div>
      </CardContent>
    </Card>
  ) : (
    <Card className={CARD} role="group" aria-labelledby="account-title">
      <CardHeader>
        <CardTitle id="account-title">{editing ? 'Edit account' : 'Add account'}</CardTitle>
        {!!account?.invite && <CardDescription>Guest invite: {describeInvite(account)}</CardDescription>}
      </CardHeader>
      <CardContent className="gap-3">
        <div className="grid min-w-0 gap-1.5">
          <Label htmlFor="target">Nostr account (npub or hex)</Label>
          <Input
            id="target"
            className="font-mono"
            type="text"
            disabled={editing}
            value={target}
            onChange={(e) => setTarget(e.currentTarget.value)}
          />
          {targetKey && nameOf(targetKey) && (
            <span className="truncate text-xs text-muted-foreground" title={npub(targetKey)}>
              {nameOf(targetKey)}
            </span>
          )}
        </div>
        <div className="option-grid">
          <label htmlFor="limit">Jobs per UTC day</label>
          <NumberInput id="limit" className="w-24" min="0" max="10000" value={limit} onValue={setLimit} />
        </div>
        <div className="flex items-center gap-2">
          <Switch id="enabled" disabled={busy || !!original?.owner} checked={enabled} onCheckedChange={setEnabled} />
          <label htmlFor="enabled" className="cursor-pointer">
            Enabled
          </label>
        </div>
        {queues.length > 0 && (
          <QueueChecks id="account-printers" queues={queues} checked={grants} onChange={setGrants} />
        )}
        <div className="flex flex-wrap gap-2">
          <Button disabled={!target} onClick={() => void act(save)}>
            {editing ? 'Save' : 'Add'}
          </Button>
          {editing && (
            <Button variant="ghost" onClick={() => edit()}>
              Cancel
            </Button>
          )}
          {!!account?.invite && !!account.enabled && (
            <Button variant="outline" onClick={() => void act(() => endInvite(account))}>
              End invite
            </Button>
          )}
          {account && !account.owner && (
            <Button variant="destructive" onClick={() => void act(() => removeAccount(account))}>
              <Trash2Icon aria-hidden />
              Remove user
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );

  const kinds = [
    ['members', 'Members', counts?.members],
    ['guests', 'Guests', counts?.guests],
  ] as const;
  const accountsPane = (
    <>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <div
          className="inline-flex h-8 items-center rounded-lg bg-muted p-[3px] text-muted-foreground"
          role="group"
          aria-label="Account type"
        >
          {kinds.map(([kind, name, count]) => (
            <button
              key={kind}
              type="button"
              className="inline-flex h-full items-center gap-1.5 rounded-md border border-transparent px-2.5 text-sm font-medium whitespace-nowrap text-foreground/60 transition-all outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm dark:text-muted-foreground dark:aria-pressed:border-input dark:aria-pressed:bg-input/30 dark:aria-pressed:text-foreground"
              aria-pressed={view.userKind === kind}
              onClick={() =>
                void act(async () => {
                  edit();
                  await showView({ userKind: kind, userOffset: 0 }, (v) => refresh(v));
                })
              }
            >
              {name}
              {count !== undefined && <span className="text-xs tabular-nums opacity-70"> ({count})</span>}
            </button>
          ))}
        </div>
        {view.userKind === 'guests' && !!counts?.guests && (
          <span className="text-xs text-muted-foreground">{counts.active_guests} active</span>
        )}
      </div>
      <ul className="list" role="listbox" aria-label={view.userKind === 'guests' ? 'Guests' : 'Members'}>
        {users.length ? (
          users.map((row) => (
            <li
              key={row.pubkey}
              role="option"
              tabIndex={0}
              aria-selected={row.pubkey === original?.pubkey}
              className={!row.enabled && row.pubkey !== original?.pubkey ? 'bg-muted/40' : undefined}
              onClick={() => edit(row)}
              onKeyDown={(e) => onEnter(e, () => edit(row))}
            >
              <span className="truncate font-medium" title={npub(row.pubkey)}>
                {label(row.pubkey)}
                {row.pubkey === user && <span className="ml-1 font-normal text-muted-foreground">(you)</span>}
              </span>
              <span className="flex items-center gap-1">
                {!row.enabled && <Badge variant="secondary">Disabled</Badge>}
                <RoleBadge account={row} showUser />
              </span>
              <span className="meta">
                {row.enabled ? 'Enabled' : 'Disabled'} · {row.daily_jobs}/day · {row.printers || 'no printers'}
                {!!row.invite && <>&nbsp;· {describeInvite(row)}</>}
              </span>
            </li>
          ))
        ) : (
          <li className="empty">
            {view.userKind === 'guests' ? 'No guests. Invite… creates one.' : 'No members on this page.'}
          </li>
        )}
      </ul>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Button
          variant="outline"
          onClick={() => {
            setInviting(false);
            edit();
          }}
        >
          <UserPlusIcon aria-hidden />
          New
        </Button>
        <Button variant="outline" onClick={startInvite}>
          <TicketIcon aria-hidden />
          Invite…
        </Button>
        <Button
          variant="outline"
          disabled={!account || !!account.owner || !!account.invite}
          onClick={() => account && void act(() => setRole(account))}
        >
          <ShieldIcon aria-hidden />
          {account?.admin ? 'Remove admin' : 'Make admin'}
        </Button>
        <span className="flex-1" />
        <Pager
          at={view.userOffset}
          count={users.length}
          go={(delta) => void act(() => showView({ userOffset: view.userOffset + delta }, (v) => refresh(v)))}
        />
      </div>
      {accountForm}
    </>
  );

  const panes: Record<Tab, ReactNode> = {
    print: printPane,
    jobs: jobsPane,
    printers: printersPane,
    accounts: accountsPane,
  };

  return (
    <div className="flex h-full flex-col">
      {/* Sections: a sidebar like the web app's once the frame is wide enough, else a tab strip on top. */}
      <div className="@container/frame flex min-h-0 flex-1 flex-col">
        <div className={cn('flex min-h-0 min-w-0 flex-1 flex-col @3xl/frame:flex-row', busy && 'cursor-progress')}>
          {me && (
            <nav
              aria-label="Sections"
              className="flex min-w-0 shrink-0 items-center gap-1 px-2 pt-2 max-[239px]:px-1 max-[239px]:pt-1 @3xl/frame:w-52 @3xl/frame:flex-col @3xl/frame:items-stretch @3xl/frame:gap-2 @3xl/frame:border-r @3xl/frame:border-sidebar-border @3xl/frame:bg-sidebar @3xl/frame:p-2"
            >
              <ul className="no-scrollbar flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-lg bg-muted p-[3px] @3xl/frame:flex-col @3xl/frame:items-stretch @3xl/frame:overflow-visible @3xl/frame:bg-transparent @3xl/frame:p-0">
                {tabs.map(([id, name, Icon]) => (
                  <li key={id} className="flex-none">
                    <button
                      type="button"
                      disabled={busy}
                      aria-current={tab === id ? 'page' : undefined}
                      className="flex h-[26px] w-full cursor-pointer items-center gap-2 rounded-md px-2.5 text-sm font-medium whitespace-nowrap text-foreground/60 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=page]:bg-background aria-[current=page]:text-foreground aria-[current=page]:shadow-sm max-[239px]:px-1.5 @3xl/frame:h-8 @3xl/frame:px-2 @3xl/frame:text-sidebar-foreground/80 @3xl/frame:hover:bg-sidebar-accent/60 @3xl/frame:hover:text-sidebar-accent-foreground @3xl/frame:aria-[current=page]:bg-sidebar-accent @3xl/frame:aria-[current=page]:text-sidebar-accent-foreground @3xl/frame:aria-[current=page]:shadow-none"
                      onClick={() => openTab(id)}
                    >
                      <Icon className="hidden size-4 shrink-0 @3xl/frame:block" aria-hidden />
                      {name}
                    </button>
                  </li>
                ))}
              </ul>
              <div className="ml-auto flex shrink-0 gap-0.5 @3xl/frame:mt-auto @3xl/frame:ml-0 @3xl/frame:flex-col @3xl/frame:items-stretch">
                <TipButton
                  variant="ghost"
                  size="sm"
                  className="@3xl/frame:justify-start"
                  tip="Refresh lists"
                  disabled={busy}
                  onClick={() => void act(() => refresh())}
                >
                  <RotateCwIcon className={busy ? 'animate-spin' : undefined} aria-hidden />
                  <span className="max-[479px]:sr-only">Refresh</span>
                </TipButton>
                <TipButton
                  variant="ghost"
                  size="sm"
                  className="@3xl/frame:justify-start"
                  tip="Disconnect"
                  disabled={busy}
                  onClick={() => void act(disconnect)}
                >
                  <LogOutIcon aria-hidden />
                  <span className="max-[479px]:sr-only">Disconnect</span>
                </TipButton>
              </div>
            </nav>
          )}
          <div className="@container min-h-0 min-w-0 flex-1 overflow-auto p-2 max-[239px]:p-1">
            <fieldset className="grid min-w-0 grid-cols-1 gap-2" disabled={busy}>
              {me ? panes[tab] : connectPane}
            </fieldset>
          </div>
        </div>
      </div>
      {/* The plain file picker, for shells without a NAP-FS picker. Outside the busy fieldset, so Browse can open it as the fallback right after the shell's picker fails. */}
      <input
        ref={fileInput}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(e) => {
          const input = e.currentTarget;
          const chosen = input.files?.[0];
          input.value = '';
          if (chosen)
            void act(async () => {
              setFile(await readDocumentFile(chosen));
              setAttempted(false);
            });
        }}
      />
      {sharing && me && <ShareDialog fields={shareFields} onClose={() => setSharing(false)} />}
      {inviteUrl && (
        <ShareDialog
          title="Invite link"
          fields={[{ id: 'invite-link', label: 'Invite link', value: inviteUrl }]}
          note="This link works like a password: anyone with it can print as the guest until the invite ends. It is shown only once; copy it now."
          onClose={() => setInviteUrl('')}
        />
      )}
      {signIn && (
        <ProgressDialog
          title={signIn.error ? "Couldn't sign in" : 'Signing in'}
          steps={LOGIN_STEPS}
          step={signIn.step}
          error={signIn.error}
          onClose={() => setSignIn(undefined)}
        />
      )}
      <StatusLine
        fields={[
          message || (busy ? 'Working…' : 'Ready'),
          me ? roleOf(me) : 'Not connected',
          ...(me ? [`${printers.length} printer${printers.length === 1 ? '' : 's'}`] : []),
        ]}
      />
    </div>
  );
}
