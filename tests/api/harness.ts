/**
 * Test harness for the store API: a fake Stripe + Resend HTTP server, and a local Worker
 * (`wrangler dev --local`) with its own temporary config, .dev.vars and D1 state.
 * Nothing here touches the project's own .dev.vars or .wrangler/ state.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
/** Set JV_API_TEST_PORT to run beside another local server that already uses 8787. */
export const PORT = Number(process.env.JV_API_TEST_PORT) || 8787;
export const BASE = `http://127.0.0.1:${PORT}`;

const CHILD_ENV = { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1', NO_COLOR: '1', FORCE_COLOR: '0' };

// ------------------------------------------------------------------ fake Stripe and Resend

export interface FakeSession {
  id: string;
  url: string;
  status: 'open' | 'complete' | 'expired';
  payment_status: 'paid' | 'unpaid' | 'no_payment_required';
  amount_total?: number;
  total_details?: { amount_discount: number; amount_tax: number; amount_shipping: number };
  customer_details?: { email: string; name: string; phone: string };
  collected_information?: {
    shipping_details: {
      name: string;
      address: { line1: string; line2: string | null; city: string; state: string; postal_code: string; country: string };
    };
  };
}

export interface Fakes {
  url: string;
  creates: Array<{ form: URLSearchParams; auth: string }>;
  sessions: Map<string, FakeSession>;
  emails: Array<{ auth: string; body: Record<string, unknown> }>;
  /** Number of upcoming session creates that should fail with a Stripe error. */
  failNextCreate: number;
  sessionGets: number;
  close(): Promise<void>;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((ok, fail) => {
    let data = '';
    req.setEncoding('utf8');
    req.on('data', (c: string) => (data += c));
    req.on('end', () => ok(data));
    req.on('error', fail);
  });
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

export async function startFakes(): Promise<Fakes> {
  let n = 0;
  const fakes: Fakes = {
    url: '',
    creates: [],
    sessions: new Map(),
    emails: [],
    failNextCreate: 0,
    sessionGets: 0,
    close: async () => undefined,
  };
  const server = createServer((req, res) => {
    void (async () => {
      const auth = String(req.headers.authorization ?? '');
      const path = (req.url ?? '').split('?')[0] ?? '';
      if (req.method === 'POST' && path === '/v1/checkout/sessions') {
        const form = new URLSearchParams(await readBody(req));
        fakes.creates.push({ form, auth });
        if (fakes.failNextCreate > 0) {
          fakes.failNextCreate -= 1;
          return send(res, 400, { error: { type: 'invalid_request_error', message: 'Fake Stripe refused this session.' } });
        }
        n += 1;
        const id = `cs_test_fake_${n}`;
        const session: FakeSession = { id, url: `https://checkout.stripe.test/c/pay/${id}`, status: 'open', payment_status: 'unpaid' };
        fakes.sessions.set(id, session);
        return send(res, 200, session);
      }
      const m = /^\/v1\/checkout\/sessions\/([^/]+)$/.exec(path);
      if (req.method === 'GET' && m) {
        fakes.sessionGets += 1;
        const session = fakes.sessions.get(decodeURIComponent(m[1] ?? ''));
        return session ? send(res, 200, session) : send(res, 404, { error: { message: 'No such session' } });
      }
      if (req.method === 'POST' && path === '/emails') {
        const body = JSON.parse(await readBody(req)) as Record<string, unknown>;
        fakes.emails.push({ auth, body });
        return send(res, 200, { id: `email_${fakes.emails.length}` });
      }
      send(res, 404, { error: { message: 'Unknown fake route' } });
    })().catch((err: unknown) => send(res, 500, { error: { message: String(err) } }));
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('fake server has no port');
  fakes.url = `http://127.0.0.1:${addr.port}`;
  fakes.close = () => new Promise<void>((ok) => server.close(() => ok()));
  return fakes;
}

// ------------------------------------------------------------------ local Worker

export function ensureDist(): void {
  if (existsSync(join(ROOT, 'dist', 'index.html'))) return;
  execFileSync('npx', ['vite', 'build'], { cwd: ROOT, stdio: 'inherit', env: CHILD_ENV });
}

function portInUse(port: number): Promise<boolean> {
  return new Promise((ok) => {
    const socket = connect({ port, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.destroy();
      ok(true);
    });
    socket.once('error', () => ok(false));
  });
}

function stripJsonComments(source: string): string {
  return source
    .split('\n')
    .filter((l) => !/^\s*\/\//.test(l))
    .join('\n')
    .replace(/,(\s*[}\]])/g, '$1');
}

export interface Worker {
  dir: string;
  logs(): string;
  stop(): Promise<void>;
}

export interface WorkerOptions {
  /** Written to the temporary .dev.vars (secrets and var overrides). */
  vars: Record<string, string>;
  /** SQL run after the schema, before the Worker starts. */
  seedSql?: string;
}

/** Starts `wrangler dev --local` on port 8787 with a temporary config built from wrangler.jsonc. */
export async function startWorker(options: WorkerOptions): Promise<Worker> {
  if (await portInUse(PORT)) throw new Error(`Port ${PORT} is already in use. Stop the other server or set JV_API_TEST_PORT.`);
  const dir = mkdtempSync(join(tmpdir(), 'jv-api-'));
  const configDir = join(dir, 'config');
  const state = join(dir, 'state');
  mkdirSync(configDir);

  // The real config, with absolute paths and without the account id.
  const real = JSON.parse(stripJsonComments(readFileSync(join(ROOT, 'wrangler.jsonc'), 'utf8'))) as Record<string, unknown>;
  const assets = real.assets as Record<string, unknown>;
  const config = {
    ...real,
    $schema: undefined,
    account_id: undefined,
    name: 'just-vintage-api-test',
    main: join(ROOT, 'worker', 'index.ts'),
    assets: { ...assets, directory: join(ROOT, 'dist') },
    observability: { enabled: false },
  };
  const configPath = join(configDir, 'wrangler.json');
  writeFileSync(configPath, JSON.stringify(config, null, 2));
  writeFileSync(
    join(configDir, '.dev.vars'),
    Object.entries(options.vars)
      .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
      .join('\n') + '\n',
  );

  const d1 = (args: string[]) =>
    execFileSync('npx', ['wrangler', 'd1', 'execute', 'just-vintage', '--local', '--config', configPath, '--persist-to', state, ...args], {
      cwd: ROOT,
      env: CHILD_ENV,
      stdio: 'pipe',
    });
  d1(['--file', join(ROOT, 'db', 'schema.sql')]);
  if (options.seedSql) d1(['--command', options.seedSql]);

  let output = '';
  const child: ChildProcess = spawn(
    'npx',
    [
      'wrangler', 'dev', '--local', '--port', String(PORT), '--ip', '127.0.0.1', '--config', configPath, '--persist-to', state,
      '--show-interactive-dev-session=false', '--inspector-port', '0',
    ],
    { cwd: ROOT, env: CHILD_ENV, detached: true, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  child.stdout?.on('data', (c: Buffer) => (output += c.toString()));
  child.stderr?.on('data', (c: Buffer) => (output += c.toString()));
  let exited = false;
  child.on('exit', () => (exited = true));

  const stop = async () => {
    if (!exited && child.pid) {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        /* already gone */
      }
      const deadline = Date.now() + 8000;
      while (!exited && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
      if (!exited) {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          /* already gone */
        }
      }
    }
    rmSync(dir, { recursive: true, force: true });
  };

  const deadline = Date.now() + 90_000;
  for (;;) {
    if (exited) {
      await stop();
      throw new Error(`wrangler dev exited early:\n${output}`);
    }
    try {
      const res = await fetch(`${BASE}/api/config`);
      if (res.ok) break;
    } catch {
      /* not up yet */
    }
    if (Date.now() > deadline) {
      await stop();
      throw new Error(`wrangler dev did not start within 90 seconds:\n${output}`);
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return { dir, logs: () => output, stop };
}

// ------------------------------------------------------------------ requests

export interface CallOptions {
  method?: string;
  json?: unknown;
  /** Raw body (sent as is). */
  body?: string;
  ip?: string;
  origin?: string;
  cookie?: string;
  headers?: Record<string, string>;
}

export interface CallResult {
  status: number;
  headers: Headers;
  text: string;
  body: any;
}

export async function call(path: string, opts: CallOptions = {}): Promise<CallResult> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.json !== undefined) headers['content-type'] ??= 'application/json';
  if (opts.ip) headers['cf-connecting-ip'] = opts.ip;
  if (opts.origin) headers.origin = opts.origin;
  if (opts.cookie) headers.cookie = opts.cookie;
  const res = await fetch(BASE + path, {
    method: opts.method ?? (opts.json !== undefined || opts.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: opts.json !== undefined ? JSON.stringify(opts.json) : opts.body,
    redirect: 'manual',
  });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  return { status: res.status, headers: res.headers, text, body };
}

let ipCounter = 0;
/** A fresh client address, so rate limits from one test never leak into another. */
export function nextIp(): string {
  ipCounter += 1;
  return `10.20.${Math.floor(ipCounter / 250)}.${(ipCounter % 250) + 1}`;
}

export async function waitFor<T>(probe: () => T | undefined | null | false, ms = 5000): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = probe();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('timed out waiting for a condition');
    await new Promise((r) => setTimeout(r, 50));
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** RFC 4180 parser (enough for the export test). */
export function parseCsv(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quoted) {
      if (c === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\r' && input[i + 1] === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i++;
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}
