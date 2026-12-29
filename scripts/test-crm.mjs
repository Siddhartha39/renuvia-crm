import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';

// Bundle the same modules as Vite, replacing only the network layer.
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
      export * from './src/services/callService';
      export * from './src/services/customerService';
      export * from './src/services/followUpService';
      export * from './src/lib/records';
      export * from './src/lib/accessScope';
      export * from './src/utils/dates';
    `,
  },
  platform: 'node', format: 'esm', bundle: true, write: false,
  plugins: [{
    name: 'memory-db',
    setup(builder) {
      builder.onResolve({ filter: /(^firebase\/firestore|\/firebase$|^react$|^sonner$)/ },
        args => ({ path: args.path, namespace: 'stub' }));
      builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: `
        export const db = {}, auth = {}, toast = {}, serverTimestamp = () => 1,
          collection = (_, name) => name, doc = (...args) => ({id: args[2] || 'auto-id'}),
          getDocs = async () => ({docs: globalThis.fixture, forEach: fn => globalThis.fixture.forEach(fn)}),
          query = (...args) => args, where = (...args) => args,
          writeBatch = () => ({
            set: (ref, data) => globalThis.writes.push(data),
            update: (ref, data) => globalThis.writes.push(data),
            commit: async () => globalThis.commits++,
          }),
          useRef = current => ({ current }), useEffect = fn => globalThis.cleanups.push(fn()),
          onSnapshot = (q, opts, fn) => {globalThis.receive = fn; return () => globalThis.stopped++;},
          addDoc = async () => {}, getDoc = null, updateDoc = null, deleteDoc = null,
          orderBy = null, runTransaction = null, setDoc = null, limit = null, arrayUnion = null;
      ` }));
    },
  }],
});
const crm = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const user = { uid: '123', email: 'staff@example.com' };
test('missing, employee and admin query scopes', () => {
  crm.setAccessScope();
  assert.throws(() => crm.scopedQuery('customers'));
  crm.setAccessScope(user);
  assert.deepEqual(crm.scopedQuery('customers')[1], ['assignedTo', '==', user.email]);
  assert.deepEqual(crm.scopedQuery('callLogs')[1], ['employeeEmail', '==', user.email]);
  crm.setAccessScope({ ...user, isAdmin: true });
  assert.deepEqual(crm.scopedQuery('followUps'), ['followUps']);
});
test('live records ignore cached data and share subscriptions until unmount', async () => {
  crm.setAccessScope(user);
  globalThis.cleanups = [];
  globalThis.stopped = 0;
  let updates = 0;
  crm.useLiveRecords(['customers'], () => updates++);
  const first = globalThis.receive;
  crm.useLiveRecords(['customers'], () => updates++);
  assert.equal(first, globalThis.receive);
  first({ metadata: { fromCache: true } });
  await new Promise(resolve => setTimeout(resolve, 90));
  assert.equal(updates, 0);
  first({ metadata: {}, docs: ['lead'] });
  await new Promise(resolve => setTimeout(resolve, 90));
  assert.equal(updates, 2);
  assert.deepEqual((await crm.readRecords('customers')).docs, ['lead']);
  globalThis.cleanups.forEach(fn => fn());
  assert.equal(globalThis.stopped, 1);
});
test('call attribution, conversion, and do-not-contact cancellation', async () => {
  crm.setAccessScope(user);
  globalThis.writes = [];
  globalThis.commits = 0;
  globalThis.fixture = [{ ref: {} }];
  const call = { user, customerId: 'lead', callOutcome: 'Converted / Contract & MOU Signed' };
  await crm.logCall(call);
  assert.equal(writes[0].employeeEmail, user.email);
  assert.equal(writes[1].leadStatus, 'Converted');
  await crm.logCall({ ...call, doNotContact: true, nextFollowUpDate: '2030-01-01' });
  assert.equal(writes[2].status, 'Cancelled');
  assert.equal(writes[4].leadStatus, 'Do Not Contact');
  assert.equal(writes[4].nextFollowUpDate, null);
  assert.equal(writes.length, 5);
  assert.equal(commits, 2);
});
test('customer and first task save atomically, with matching IDs', async () => {
  globalThis.writes = [];
  globalThis.commits = 0;
  await crm.createCustomer({ fullName: 'Example', phone: '9999999999', nextFollowUpDate: '2030-01-01' }, user);
  assert.equal(commits, 1);
  assert.equal(writes.length, 2);
  assert.equal(writes[0].customerId, writes[1].customerCustomId);
});
test('Kolkata midnight and inclusive follow-up window', async () => {
  assert.equal(crm.getKolkataTodayString(new Date('2026-12-31T19:00Z')), '2027-01-01');
  const start = Date.parse(crm.getKolkataTodayString());
  globalThis.fixture = [0, 1, 7, 8, 400].map(day => ({ data: () => ({
    assignedTo: user.email, status: 'Pending', dueDate: new Date(start + day * 86400000).toISOString().slice(0, 10),
  }) }));
  assert.equal((await crm.getUpcomingFollowUps(7)).length, 2);
  assert.equal((await crm.getUpcomingFollowUps(Infinity)).length, 4);
});
test('manifest icons match and service worker bypasses API traffic', async () => {
  const manifest = JSON.parse(readFileSync('public/manifest.webmanifest'));
  assert.equal(manifest.display, 'standalone');
  for (const icon of manifest.icons) {
    const png = readFileSync('public' + icon.src);
    assert.equal(icon.sizes, png.readUInt32BE(16) + 'x' + png.readUInt32BE(20));
  }
  const events = {};
  const origin = 'https://example.test';
  const self = { location: { origin }, addEventListener: (type, fn) => events[type] = fn };
  runInNewContext(readFileSync('public/sw.js', 'utf8'), {
    self, URL, Response, fetch: async () => { throw new Error('offline'); },
  });
  let response;
  const request = { method: 'GET', mode: 'cors', url: origin };
  const dispatch = () => events.fetch({ request, respondWith: promise => { response = promise; } });
  dispatch();
  assert.equal(response, undefined);
  request.mode = 'navigate';
  dispatch();
  assert.equal((await response).status, 503);
});
test('install button handles manual help, native prompt and installed mode', async () => {
  const { transform } = await import('esbuild');
  const source = readFileSync('src/components/layout/InstallApp.jsx', 'utf8');
  const { code } = await transform(source, { loader: 'jsx', format: 'cjs' });
  let shown = 0, prompted = 0;
  const events = {};
  const module = {};
  const react = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useSyncExternalStore: (_, getState) => getState(),
    useRef: () => ({ current: { showModal: () => shown++ } }),
    useEffect: () => {}, useState: initial => [initial, () => {}],
  };
  runInNewContext(code, {
    module, require: name => name === 'react' ? react : {},
    navigator: { userAgent: 'Android' },
    window: {
      isSecureContext: true, matchMedia: () => ({ matches: false, addEventListener() {} }),
      addEventListener: (name, handler) => { events[name] = handler; },
    },
  });
  const button = () => module.exports.InstallApp({ expanded: false }).children[0].props;
  assert.equal(button()['aria-label'], 'Install App');
  await button().onClick();
  assert.equal(shown, 1);
  events.beforeinstallprompt({ preventDefault() {}, prompt: () => prompted++, userChoice: Promise.resolve() });
  await button().onClick();
  assert.equal(prompted, 1);
  events.appinstalled();
  assert.equal(button().disabled, true);
});
