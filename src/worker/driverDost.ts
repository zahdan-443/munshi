/**
 * Read-only Driver Dost integration.
 *
 * Driver Dost stores its data in Firebase Cloud Firestore project `warraich-goods`.
 * The owner signs in with Google in the browser; the browser keeps the Firebase
 * session and sends a short-lived ID token with Munshi API requests. This module
 * uses that token only for Firestore *read* calls (list/get/runQuery). It never
 * writes, updates or deletes anything in Driver Dost.
 */
import type {
  DriverDostBiltySummary,
  DriverDostBranch,
  DriverDostLedgerAccountSummary,
  DriverDostStatusResponse,
  DriverDostSummary,
} from '../shared/types';

export const DRIVER_DOST_PROJECT_ID = 'warraich-goods';
export const DRIVER_DOST_OWNER_EMAIL = 'warraichgoods43@gmail.com';
const FIRESTORE_DOCUMENTS_BASE = `https://firestore.googleapis.com/v1/projects/${DRIVER_DOST_PROJECT_ID}/databases/(default)/documents`;
const MAX_BRANCHES = 4;
const MAX_LIST_PAGES = 6;
const SNAPSHOT_TTL_MS = 60_000;
const MINI_MAZDA_BRANCH_ID = 'warraich_mini_mazda';

export class DriverDostError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 502, code = 'driver_dost_error') {
    super(message);
    this.name = 'DriverDostError';
    this.status = status;
    this.code = code;
  }
}

export interface DriverDostIdentity {
  uid: string;
  email: string;
  expiresAt: number;
}

export function decodeFirebaseToken(token: string): DriverDostIdentity | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const payloadPart = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = payloadPart + '='.repeat((4 - (payloadPart.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const payload = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    const uid =
      typeof payload.user_id === 'string'
        ? payload.user_id
        : typeof payload.sub === 'string'
          ? payload.sub
          : '';
    const email = typeof payload.email === 'string' ? payload.email : '';
    const exp = typeof payload.exp === 'number' ? payload.exp : 0;
    if (!uid || !email || !exp) return null;
    const expiresAt = exp * 1000;
    if (expiresAt <= Date.now()) return null;
    return { uid, email, expiresAt };
  } catch {
    return null;
  }
}

export function isDriverDostOwner(identity: Pick<DriverDostIdentity, 'email'>): boolean {
  return identity.email.trim().toLowerCase() === DRIVER_DOST_OWNER_EMAIL;
}

export function assertDriverDostIdentity(token: string): DriverDostIdentity {
  const identity = decodeFirebaseToken(token);
  if (!identity) {
    throw new DriverDostError(
      'Driver Dost sign-in has expired. Open Settings and connect Driver Dost again.',
      401,
      'invalid_token',
    );
  }
  if (!isDriverDostOwner(identity)) {
    throw new DriverDostError(
      'Only the Driver Dost owner account (warraichgoods43@gmail.com) can connect.',
      403,
      'not_owner',
    );
  }
  return identity;
}

// ---------- Firestore value decoding ----------

type FirestoreValue = Record<string, unknown>;

export function decodeFirestoreValue(value: unknown): unknown {
  if (!value || typeof value !== 'object') return null;
  const v = value as FirestoreValue;
  if ('nullValue' in v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return v.timestampValue;
  if ('referenceValue' in v) return v.referenceValue;
  if ('bytesValue' in v) return v.bytesValue;
  if ('geoPointValue' in v) return v.geoPointValue;
  if ('mapValue' in v) {
    const map = v.mapValue as { fields?: Record<string, unknown> } | undefined;
    return decodeFirestoreFields(map?.fields);
  }
  if ('arrayValue' in v) {
    const array = v.arrayValue as { values?: unknown[] } | undefined;
    return Array.isArray(array?.values) ? array.values.map(decodeFirestoreValue) : [];
  }
  return null;
}

export function decodeFirestoreFields(fields: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields || typeof fields !== 'object') return out;
  for (const [key, value] of Object.entries(fields as Record<string, unknown>)) {
    out[key] = decodeFirestoreValue(value);
  }
  return out;
}

interface FirestoreDocument {
  name?: string;
  fields?: Record<string, unknown>;
}

function docIdFromName(name: string | undefined): string {
  if (!name) return '';
  const parts = name.split('/');
  return parts[parts.length - 1] ?? '';
}

function decodeDocument(raw: FirestoreDocument): Record<string, unknown> | null {
  const data = decodeFirestoreFields(raw.fields);
  const id = docIdFromName(raw.name);
  if (id && !data.id) data.id = id;
  if (data._deleted === true) return null;
  return data;
}

// ---------- Firestore REST client (read-only) ----------

function encodePath(path: string): string {
  return path
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

class FirestoreReadClient {
  constructor(private readonly token: string) {}

  private async request(url: string, init: RequestInit = {}): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        headers: {
          authorization: `Bearer ${this.token}`,
          'content-type': 'application/json',
        },
      });
    } catch {
      throw new DriverDostError(
        'Could not reach Driver Dost (Firebase). Check the internet connection and try again.',
        502,
        'network',
      );
    }
    if (response.status === 401) {
      throw new DriverDostError(
        'Driver Dost sign-in has expired. Open Settings and connect Driver Dost again.',
        401,
        'invalid_token',
      );
    }
    if (response.status === 403) {
      throw new DriverDostError(
        'This Google account cannot read Driver Dost data. Connect with the owner account warraichgoods43@gmail.com.',
        403,
        'not_owner',
      );
    }
    return response;
  }

  async list(collectionPath: string): Promise<Array<Record<string, unknown>>> {
    const results: Array<Record<string, unknown>> = [];
    let pageToken = '';
    for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
      const params = new URLSearchParams({ pageSize: '300' });
      if (pageToken) params.set('pageToken', pageToken);
      const url = `${FIRESTORE_DOCUMENTS_BASE}/${encodePath(collectionPath)}?${params.toString()}`;
      const response = await this.request(url, { method: 'GET' });
      if (response.status === 404) break;
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new DriverDostError(
          `Driver Dost read failed (${response.status}). ${text.slice(0, 160)}`.trim(),
          502,
          'firestore_error',
        );
      }
      const data = (await response.json().catch(() => ({}))) as {
        documents?: FirestoreDocument[];
        nextPageToken?: string;
      };
      for (const raw of data.documents ?? []) {
        const decoded = decodeDocument(raw);
        if (decoded) results.push(decoded);
      }
      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
    }
    return results;
  }

  async get(documentPath: string): Promise<Record<string, unknown> | null> {
    const url = `${FIRESTORE_DOCUMENTS_BASE}/${encodePath(documentPath)}`;
    const response = await this.request(url, { method: 'GET' });
    if (response.status === 404) return null;
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new DriverDostError(
        `Driver Dost read failed (${response.status}). ${text.slice(0, 160)}`.trim(),
        502,
        'firestore_error',
      );
    }
    const raw = (await response.json()) as FirestoreDocument;
    return decodeDocument(raw);
  }

  /**
   * Runs a Firestore structured read query (`documents:runQuery`).
   * This is a read-only query endpoint; it never changes data.
   */
  async runQuery(structuredQuery: Record<string, unknown>): Promise<Array<Record<string, unknown>>> {
    const url = `${FIRESTORE_DOCUMENTS_BASE}:runQuery`;
    const response = await this.request(url, {
      method: 'POST',
      body: JSON.stringify({ structuredQuery }),
    });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new DriverDostError(
        `Driver Dost query failed (${response.status}). ${text.slice(0, 160)}`.trim(),
        502,
        'firestore_error',
      );
    }
    const rows = (await response.json().catch(() => [])) as Array<{
      document?: FirestoreDocument;
      error?: unknown;
    }>;
    const out: Array<Record<string, unknown>> = [];
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (!row || !row.document) continue;
        const decoded = decodeDocument(row.document);
        if (decoded) out.push(decoded);
      }
    }
    return out;
  }
}

// ---------- Snapshot loading ----------

interface DriverDostSnapshot {
  identity: DriverDostIdentity;
  fetchedAt: number;
  branches: DriverDostBranch[];
  bilties: Array<Record<string, unknown>>;
  addaItems: Array<Record<string, unknown>>;
  addaBills: Array<Record<string, unknown>>;
  addaParties: Array<Record<string, unknown>>;
  miniBilties: Array<Record<string, unknown>>;
  miniOrders: Array<Record<string, unknown>>;
  miniDrivers: Array<Record<string, unknown>>;
  miniRooznamcha: Array<Record<string, unknown>>;
  trips: Array<Record<string, unknown>>;
  vehicles: Array<Record<string, unknown>>;
  drivers: Array<Record<string, unknown>>;
  fuel: Array<Record<string, unknown>>;
  routes: Array<Record<string, unknown>>;
  ledgerAccounts: Array<Record<string, unknown>>;
  ledgerEntries: Array<Record<string, unknown>>;
  cashbook: Array<Record<string, unknown>>;
  khataBills: Array<Record<string, unknown>>;
}

async function loadCollectionWithFallback(
  client: FirestoreReadClient,
  primaryPath: string,
  secondaryPath: string,
): Promise<Array<Record<string, unknown>>> {
  const items = await client.list(primaryPath);
  if (items.length > 0 || !secondaryPath) return items;
  return client.list(secondaryPath);
}

async function loadLedgerEntries(
  client: FirestoreReadClient,
  uid: string,
  accounts: Array<Record<string, unknown>>,
): Promise<Array<Record<string, unknown>>> {
  try {
    return await client.runQuery({
      from: [{ collectionId: 'entries', allDescendants: true }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'ownerUid' },
          op: 'EQUAL',
          value: { stringValue: uid },
        },
      },
    });
  } catch (error) {
    if (error instanceof DriverDostError && error.status === 401) throw error;
    // Collection-group query unavailable; fall back to per-account reads below.
  }

  const entries: Array<Record<string, unknown>> = [];
  for (const account of accounts.slice(0, 8)) {
    const accountId = typeof account.id === 'string' ? account.id : '';
    if (!accountId) continue;
    try {
      const sub = await client.list(`users/${uid}/ledgerAccounts/${accountId}/entries`);
      entries.push(...sub);
    } catch (error) {
      if (error instanceof DriverDostError && error.status === 401) throw error;
    }
  }
  return entries;
}

async function loadBranchData(
  client: FirestoreReadClient,
  branch: DriverDostBranch,
): Promise<{
  bilties: Array<Record<string, unknown>>;
  addaItems: Array<Record<string, unknown>>;
  addaBills: Array<Record<string, unknown>>;
  addaParties: Array<Record<string, unknown>>;
  miniBilties: Array<Record<string, unknown>>;
  miniOrders: Array<Record<string, unknown>>;
  miniDrivers: Array<Record<string, unknown>>;
  miniRooznamcha: Array<Record<string, unknown>>;
}> {
  const base = `branches/${branch.id}`;
  const empty = {
    bilties: [] as Array<Record<string, unknown>>,
    addaItems: [] as Array<Record<string, unknown>>,
    addaBills: [] as Array<Record<string, unknown>>,
    addaParties: [] as Array<Record<string, unknown>>,
    miniBilties: [] as Array<Record<string, unknown>>,
    miniOrders: [] as Array<Record<string, unknown>>,
    miniDrivers: [] as Array<Record<string, unknown>>,
    miniRooznamcha: [] as Array<Record<string, unknown>>,
  };

  if (branch.addaFlavor === 'mini_mazda') {
    const [miniBilties, miniOrders, miniDrivers, miniRooznamcha, bilties] = await Promise.all([
      client.list(`${base}/miniMazdaBilties`),
      client.list(`${base}/miniMazdaOrders`),
      client.list(`${base}/miniMazdaDrivers`),
      client.list(`${base}/miniMazdaRooznamcha`),
      loadCollectionWithFallback(client, `${base}/bilties`, `${base}/biltiesDocs`),
    ]);
    const tagged = bilties.map((b) => ({ ...b, __branch: branch.nameEn || branch.id }));
    return {
      ...empty,
      bilties: tagged,
      miniBilties: miniBilties.map((b) => ({ ...b, __branch: branch.nameEn || branch.id })),
      miniOrders,
      miniDrivers,
      miniRooznamcha: miniRooznamcha.map((r) => ({ ...r, __branch: branch.nameEn || branch.id })),
    };
  }

  const [bilties, addaItems, addaBills, addaParties] = await Promise.all([
    loadCollectionWithFallback(client, `${base}/bilties`, `${base}/biltiesDocs`),
    loadCollectionWithFallback(client, `${base}/adda_items`, `${base}/addaPendingFreight`),
    loadCollectionWithFallback(client, `${base}/adda_bills`, `${base}/addaBills`),
    client.list(`${base}/adda_parties`),
  ]);

  let extraCommissions: Array<Record<string, unknown>> = [];
  if (addaItems.length === 0) {
    extraCommissions = await client.list(`${base}/addaPendingCommissions`);
  }

  return {
    ...empty,
    bilties: bilties.map((b) => ({ ...b, __branch: branch.nameEn || branch.id })),
    addaItems: [
      ...addaItems.map((item) => ({ ...item, __kind: 'freight' })),
      ...extraCommissions.map((item) => ({ ...item, __kind: 'commission' })),
    ],
    addaBills,
    addaParties,
  };
}

const snapshotCache = new Map<string, { fetchedAt: number; snapshot: DriverDostSnapshot }>();

export function clearDriverDostCache(): void {
  snapshotCache.clear();
}

export async function loadDriverDostSnapshot(
  token: string,
  options: { fresh?: boolean } = {},
): Promise<DriverDostSnapshot> {
  const identity = assertDriverDostIdentity(token);
  const cached = snapshotCache.get(token);
  if (!options.fresh && cached && Date.now() - cached.fetchedAt < SNAPSHOT_TTL_MS) {
    return cached.snapshot;
  }

  const client = new FirestoreReadClient(token);
  const rawBranches = await client.list('branches');

  const branches: DriverDostBranch[] = rawBranches
    .map((raw) => {
      const id = typeof raw.id === 'string' ? raw.id : '';
      const flavor = raw.addaFlavor === 'mini_mazda' || id === MINI_MAZDA_BRANCH_ID ? 'mini_mazda' : 'standard';
      return {
        id,
        nameEn: typeof raw.nameEn === 'string' && raw.nameEn ? raw.nameEn : id,
        nameUr: typeof raw.nameUr === 'string' ? raw.nameUr : '',
        active: raw.active !== false,
        addaFlavor: flavor as DriverDostBranch['addaFlavor'],
      };
    })
    .filter((branch) => branch.id && branch.active);
  if (branches.some((b) => b.id === 'head')) {
    const deduped = branches.filter((b) => b.id !== 'samundri');
    branches.splice(0, branches.length, ...deduped);
  }
  branches.sort((a, b) => (a.id === 'head' ? -1 : b.id === 'head' ? 1 : a.id.localeCompare(b.id)));
  const activeBranches = branches.slice(0, MAX_BRANCHES);

  const userBase = `users/${identity.uid}`;
  const [branchResults, trips, vehicles, drivers, fuel, routes, ledgerAccounts, cashbook, khataBills] =
    await Promise.all([
      Promise.all(activeBranches.map((branch) => loadBranchData(client, branch))),
      loadCollectionWithFallback(client, `${userBase}/tripsDocs`, ''),
      loadCollectionWithFallback(client, `${userBase}/vehiclesDocs`, ''),
      loadCollectionWithFallback(client, `${userBase}/driversDocs`, ''),
      loadCollectionWithFallback(client, `${userBase}/fuelDocs`, ''),
      loadCollectionWithFallback(client, `${userBase}/routesDocs`, ''),
      client.list(`${userBase}/ledgerAccounts`),
      client.list(`${userBase}/cashbookEntries`),
      client.list(`${userBase}/khataBills`),
    ]);

  let bilties = branchResults.flatMap((result) => result.bilties);
  if (bilties.length === 0) {
    const personal = await loadCollectionWithFallback(client, `${userBase}/biltiesDocs`, '');
    bilties = personal.map((b) => ({ ...b, __branch: 'Personal' }));
  }

  const ledgerEntries = await loadLedgerEntries(client, identity.uid, ledgerAccounts);

  const snapshot: DriverDostSnapshot = {
    identity,
    fetchedAt: Date.now(),
    branches: activeBranches,
    bilties,
    addaItems: branchResults.flatMap((result) => result.addaItems),
    addaBills: branchResults.flatMap((result) => result.addaBills),
    addaParties: branchResults.flatMap((result) => result.addaParties),
    miniBilties: branchResults.flatMap((result) => result.miniBilties),
    miniOrders: branchResults.flatMap((result) => result.miniOrders),
    miniDrivers: branchResults.flatMap((result) => result.miniDrivers),
    miniRooznamcha: branchResults.flatMap((result) => result.miniRooznamcha),
    trips,
    vehicles,
    drivers,
    fuel,
    routes,
    ledgerAccounts,
    ledgerEntries,
    cashbook,
    khataBills,
  };

  if (snapshotCache.size >= 8) {
    const oldestKey = snapshotCache.keys().next().value;
    if (oldestKey) snapshotCache.delete(oldestKey);
  }
  snapshotCache.set(token, { fetchedAt: snapshot.fetchedAt, snapshot });
  return snapshot;
}

export async function getDriverDostStatus(token: string): Promise<DriverDostStatusResponse> {
  const identity = assertDriverDostIdentity(token);
  const client = new FirestoreReadClient(token);
  const rawBranches = await client.list('branches');
  const branches: DriverDostBranch[] = rawBranches
    .map((raw) => {
      const id = typeof raw.id === 'string' ? raw.id : '';
      const flavor = raw.addaFlavor === 'mini_mazda' || id === MINI_MAZDA_BRANCH_ID ? 'mini_mazda' : 'standard';
      return {
        id,
        nameEn: typeof raw.nameEn === 'string' && raw.nameEn ? raw.nameEn : id,
        nameUr: typeof raw.nameUr === 'string' ? raw.nameUr : '',
        active: raw.active !== false,
        addaFlavor: flavor as DriverDostBranch['addaFlavor'],
      };
    })
    .filter((branch) => branch.id && branch.active);
  return {
    connected: true,
    email: identity.email,
    uid: identity.uid,
    branches,
  };
}

// ---------- Summary ----------

function num(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value);
}

function sumBy<T>(items: T[], pick: (item: T) => number): number {
  return round2(items.reduce((sum, item) => sum + pick(item), 0));
}

function paisaToRupees(item: Record<string, unknown>, paisaKey: string, rupeeKey: string): number {
  if (typeof item[paisaKey] === 'number') return num(item[paisaKey]) / 100;
  return num(item[rupeeKey]);
}

function pakistanMonthKey(now = new Date()): string {
  return new Date(now.getTime() + 5 * 60 * 60 * 1000).toISOString().slice(0, 7);
}

function routeText(record: Record<string, unknown>): string {
  const from = str(record.sendingCity) || str(record.fromCity) || str(record.origin);
  const to = str(record.receivingCity) || str(record.toCity) || str(record.dest);
  return [from, to].filter(Boolean).join(' → ');
}

function partyText(record: Record<string, unknown>): string {
  return (
    str(record.senderName) ||
    str(record.consignor) ||
    str(record.partyName) ||
    str(record.customerName) ||
    str(record.receiverName)
  );
}

function normalizeBilty(record: Record<string, unknown>, branchLabel: string): DriverDostBiltySummary {
  const total = num(record.total ?? record.freightAmount);
  const advance = num(record.advance ?? record.advancePaid);
  const rawBalance = record.payable ?? record.balanceDue;
  const balance = rawBalance !== undefined ? num(rawBalance) : Math.max(0, total - advance);
  const paymentType = str(record.paymentType) || (balance <= 0 ? 'Paid' : 'To-Pay');
  return {
    biltyNo: str(record.biltyNo) || str(record.biltyNumber),
    date: str(record.date),
    vehicleNo: str(record.vehicleNo) || str(record.gariNumber),
    route: routeText(record),
    party: partyText(record),
    goods: str(record.itemDescription) || str(record.goodsDescription) || str(record.goodsType),
    weight: str(record.weight),
    total: round2(total),
    advance: round2(advance),
    balance: round2(balance),
    paymentType,
    branch: branchLabel,
  };
}

function normalizeAddaAmount(item: Record<string, unknown>): number {
  return round2(paisaToRupees(item, 'amountPaisa', 'amount'));
}

function addaBillOutstanding(bill: Record<string, unknown>): number {
  const total = paisaToRupees(bill, 'totalAmountPaisa', 'totalAmount');
  const paid = paisaToRupees(bill, 'paidAmountPaisa', 'paidAmount');
  return Math.max(0, total - paid);
}

function accountBalance(
  account: Record<string, unknown>,
  entries: Array<Record<string, unknown>>,
): number {
  const openingPaisa = Math.round(
    (account.openingDirection === 'get' ? 1 : -1) * num(account.openingAmount) * 100,
  );
  let totalGave = 0;
  let totalGot = 0;
  for (const entry of entries) {
    const amountPaisa = Math.round(num(entry.amount) * 100);
    if (entry.type === 'gave') totalGave += amountPaisa;
    else if (entry.type === 'got') totalGot += amountPaisa;
  }
  return round2((openingPaisa + totalGave - totalGot) / 100);
}

export function summarizeDriverDostSnapshot(snapshot: DriverDostSnapshot): DriverDostSummary {
  const bilties = snapshot.bilties
    .map((record) => normalizeBilty(record, str(record.__branch) || 'Main'))
    .sort((a, b) => b.date.localeCompare(a.date));

  const standbyBilties = bilties; // standard bilties (all branches)
  const miniBilties = snapshot.miniBilties
    .map((record) =>
      normalizeBilty(
        {
          ...record,
          biltyNo: record.biltyNumber ?? record.biltyNo,
          sendingCity: record.fromCity,
          receivingCity: record.toCity,
          senderName: record.senderName,
          itemDescription: record.goodsDescription,
          total: record.freightAmount,
          advance: record.advancePaid,
          payable: record.balanceDue,
        },
        str(record.__branch) || 'Mini Mazda',
      ),
    )
    .sort((a, b) => b.date.localeCompare(a.date));

  const trips = snapshot.trips;
  const tripCost = sumBy(trips, (trip) => num(trip.total));
  const tripIncome = sumBy(trips, (trip) => num(trip.totalIncome ?? trip.expectedIncome));
  const tripProfit = sumBy(trips, (trip) => {
    if (trip.netProfit !== undefined) return num(trip.netProfit);
    return num(trip.totalIncome ?? trip.expectedIncome) - num(trip.total);
  });

  const addaPendingItems = snapshot.addaItems.filter(
    (item) => str(item.status) === 'pending' || str(item.status) === '',
  );
  const addaPendingFreight = addaPendingItems.filter((item) => item.__kind !== 'commission');
  const addaPendingCommission = addaPendingItems.filter((item) => item.__kind === 'commission');
  const unpaidAddaBills = snapshot.addaBills.filter((bill) => {
    const status = str(bill.status);
    return status !== 'paid' && addaBillOutstanding(bill) > 0;
  });

  const roozIncome = sumBy(
    snapshot.miniRooznamcha.filter((entry) => entry.type === 'income'),
    (entry) => num(entry.amount),
  );
  const roozExpense = sumBy(
    snapshot.miniRooznamcha.filter((entry) => entry.type === 'expense'),
    (entry) => num(entry.amount),
  );

  const entriesByAccount = new Map<string, Array<Record<string, unknown>>>();
  for (const entry of snapshot.ledgerEntries) {
    const accountId = str(entry.accountId);
    if (!accountId) continue;
    const list = entriesByAccount.get(accountId) ?? [];
    list.push(entry);
    entriesByAccount.set(accountId, list);
  }

  const accounts: DriverDostLedgerAccountSummary[] = snapshot.ledgerAccounts.map((account) => ({
    name: str(account.name) || 'Unnamed',
    phone: str(account.phone),
    balance: accountBalance(account, entriesByAccount.get(str(account.id)) ?? []),
    dueDate: str(account.dueDate),
    kind: str(account.kind),
  }));
  const receivables = accounts.filter((account) => account.balance > 0);
  const payables = accounts.filter((account) => account.balance < 0);
  const totalReceivable = sumBy(receivables, (account) => account.balance);
  const totalPayable = sumBy(payables, (account) => Math.abs(account.balance));

  const month = pakistanMonthKey();
  const cashbook = snapshot.cashbook;
  const monthCash = cashbook.filter((entry) => str(entry.date).startsWith(month));
  const cashTotalIn = sumBy(
    cashbook.filter((entry) => entry.type === 'in'),
    (entry) => num(entry.amount),
  );
  const cashTotalOut = sumBy(
    cashbook.filter((entry) => entry.type === 'out'),
    (entry) => num(entry.amount),
  );
  const cashMonthIn = sumBy(
    monthCash.filter((entry) => entry.type === 'in'),
    (entry) => num(entry.amount),
  );
  const cashMonthOut = sumBy(
    monthCash.filter((entry) => entry.type === 'out'),
    (entry) => num(entry.amount),
  );

  const unpaidKhataBills = snapshot.khataBills.filter((bill) => {
    if (str(bill.status) === 'paid') return false;
    const balance = bill.balance !== undefined ? num(bill.balance) : num(bill.total) - num(bill.advance);
    return balance > 0;
  });

  return {
    connected: true,
    email: snapshot.identity.email,
    fetchedAt: new Date(snapshot.fetchedAt).toISOString(),
    branches: snapshot.branches,
    operations: {
      bilties: {
        count: standbyBilties.length,
        totalFreight: sumBy(standbyBilties, (b) => b.total),
        totalAdvance: sumBy(standbyBilties, (b) => b.advance),
        totalBalance: sumBy(standbyBilties, (b) => b.balance),
        paidCount: standbyBilties.filter((b) => b.paymentType === 'Paid' || b.balance <= 0).length,
        toPayCount: standbyBilties.filter((b) => b.paymentType !== 'Paid' && b.balance > 0).length,
        recent: standbyBilties.slice(0, 8),
      },
      miniMazda: {
        biltiesCount: miniBilties.length,
        freightTotal: sumBy(miniBilties, (b) => b.total),
        balanceDue: sumBy(miniBilties, (b) => b.balance),
        ordersCount: snapshot.miniOrders.length,
        driversCount: snapshot.miniDrivers.length,
        income: roozIncome,
        expense: roozExpense,
        net: round2(roozIncome - roozExpense),
      },
      trips: {
        count: trips.length,
        totalCost: tripCost,
        totalIncome: tripIncome,
        totalProfit: tripProfit,
      },
      fleet: {
        vehiclesCount: snapshot.vehicles.length,
        vehicles: snapshot.vehicles.slice(0, 12).map((vehicle) => ({
          reg: str(vehicle.reg),
          model: str(vehicle.model),
          capacity: num(vehicle.capacity),
          owner: str(vehicle.owner),
        })),
        driversCount: snapshot.drivers.length,
        fuelEntriesCount: snapshot.fuel.length,
      },
      adda: {
        pendingFreightCount: addaPendingFreight.length,
        pendingFreightTotal: sumBy(addaPendingFreight, normalizeAddaAmount),
        pendingCommissionCount: addaPendingCommission.length,
        pendingCommissionTotal: sumBy(addaPendingCommission, normalizeAddaAmount),
        unpaidBillsCount: unpaidAddaBills.length,
        unpaidBillsTotal: sumBy(unpaidAddaBills, addaBillOutstanding),
        partiesCount: snapshot.addaParties.length,
      },
    },
    money: {
      ledger: {
        accountsCount: accounts.length,
        totalReceivable,
        totalPayable,
        netBalance: round2(totalReceivable - totalPayable),
        topReceivables: receivables
          .sort((a, b) => b.balance - a.balance)
          .slice(0, 6)
          .map((account) => ({ ...account, balance: round2(account.balance) })),
        topPayables: payables
          .sort((a, b) => a.balance - b.balance)
          .slice(0, 6)
          .map((account) => ({ ...account, balance: round2(Math.abs(account.balance)) })),
      },
      cashbook: {
        totalIn: cashTotalIn,
        totalOut: cashTotalOut,
        net: round2(cashTotalIn - cashTotalOut),
        thisMonthIn: cashMonthIn,
        thisMonthOut: cashMonthOut,
      },
      khataBills: {
        unpaidCount: unpaidKhataBills.length,
        outstandingTotal: sumBy(unpaidKhataBills, (bill) =>
          bill.balance !== undefined ? num(bill.balance) : Math.max(0, num(bill.total) - num(bill.advance)),
        ),
      },
    },
  };
}

export async function getDriverDostSummary(
  token: string,
  options: { fresh?: boolean } = {},
): Promise<DriverDostSummary> {
  const snapshot = await loadDriverDostSnapshot(token, options);
  return summarizeDriverDostSnapshot(snapshot);
}

// ---------- Search (for AI tools) ----------

export interface DriverDostSearchResult {
  type: string;
  title: string;
  date: string;
  detail: string;
  amount?: number;
  status?: string;
}

function matchesQuery(haystack: string, terms: string[]): boolean {
  if (terms.length === 0) return true;
  const lower = haystack.toLowerCase();
  return terms.every((term) => lower.includes(term));
}

export function searchDriverDostSnapshot(
  snapshot: DriverDostSnapshot,
  rawQuery: string,
  rawType = 'all',
  rawLimit = 15,
): { query: string; type: string; count: number; results: DriverDostSearchResult[] } {
  const query = rawQuery.trim().slice(0, 120);
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const limit = Math.min(Math.max(1, Math.floor(num(rawLimit)) || 15), 25);
  const type = ['all', 'bilties', 'ledger', 'cashbook', 'bills', 'adda'].includes(rawType)
    ? rawType
    : 'all';
  const results: DriverDostSearchResult[] = [];

  if (type === 'all' || type === 'bilties') {
    for (const raw of snapshot.bilties) {
      const bilty = normalizeBilty(raw, str(raw.__branch) || 'Main');
      const haystack = [
        bilty.biltyNo,
        bilty.date,
        bilty.vehicleNo,
        bilty.route,
        bilty.party,
        bilty.goods,
        bilty.paymentType,
        bilty.branch,
        str(raw.receiverName),
        str(raw.receiverMobile),
      ].join(' ');
      if (!matchesQuery(haystack, terms)) continue;
      results.push({
        type: 'bilty',
        title: `Bilty ${bilty.biltyNo || '—'} · ${bilty.route || '—'}`,
        date: bilty.date,
        detail: `${bilty.party || '—'} · ${bilty.goods || 'goods'} ${bilty.weight ? `· ${bilty.weight}` : ''} · ${bilty.vehicleNo || '—'} · total ${bilty.total}, advance ${bilty.advance}, balance ${bilty.balance} (${bilty.paymentType}) · ${bilty.branch}`,
        amount: bilty.total,
        status: bilty.paymentType,
      });
      if (results.length >= limit) break;
    }
    if (results.length < limit) {
      for (const raw of snapshot.miniBilties) {
        const bilty = normalizeBilty(
          {
            ...raw,
            biltyNo: raw.biltyNumber ?? raw.biltyNo,
            sendingCity: raw.fromCity,
            receivingCity: raw.toCity,
            senderName: raw.senderName,
            itemDescription: raw.goodsDescription,
            total: raw.freightAmount,
            advance: raw.advancePaid,
            payable: raw.balanceDue,
          },
          str(raw.__branch) || 'Mini Mazda',
        );
        const haystack = [
          bilty.biltyNo,
          bilty.date,
          bilty.vehicleNo,
          bilty.route,
          bilty.party,
          bilty.goods,
          bilty.paymentType,
          bilty.branch,
          str(raw.receiverName),
        ].join(' ');
        if (!matchesQuery(haystack, terms)) continue;
        results.push({
          type: 'mini_mazda_bilty',
          title: `Mini Mazda Bilty ${bilty.biltyNo || '—'} · ${bilty.route || '—'}`,
          date: bilty.date,
          detail: `${bilty.party || '—'} · ${bilty.goods || 'goods'} ${bilty.weight ? `· ${bilty.weight}` : ''} · ${bilty.vehicleNo || '—'} · freight ${bilty.total}, advance ${bilty.advance}, balance ${bilty.balance} (${bilty.paymentType})`,
          amount: bilty.total,
          status: bilty.paymentType,
        });
        if (results.length >= limit) break;
      }
    }
  }

  if ((type === 'all' || type === 'ledger') && results.length < limit) {
    const entriesByAccount = new Map<string, Array<Record<string, unknown>>>();
    for (const entry of snapshot.ledgerEntries) {
      const accountId = str(entry.accountId);
      if (!accountId) continue;
      const list = entriesByAccount.get(accountId) ?? [];
      list.push(entry);
      entriesByAccount.set(accountId, list);
    }
    for (const account of snapshot.ledgerAccounts) {
      const balance = accountBalance(account, entriesByAccount.get(str(account.id)) ?? []);
      const haystack = [account.name, account.phone, account.note, account.dueDate, account.kind].join(' ');
      if (!matchesQuery(haystack, terms)) continue;
      results.push({
        type: balance > 0 ? 'ledger_receivable' : balance < 0 ? 'ledger_payable' : 'ledger_account',
        title: `${str(account.name) || 'Account'}${account.phone ? ` · ${str(account.phone)}` : ''}`,
        date: str(account.dueDate),
        detail: `${balance > 0 ? `They owe company ${round2(balance)}` : balance < 0 ? `Company owes ${round2(Math.abs(balance))}` : 'Settled'} (${str(account.kind) || 'party'}${account.note ? ` · ${str(account.note)}` : ''})`,
        amount: round2(Math.abs(balance)),
        status: balance > 0 ? 'receivable' : balance < 0 ? 'payable' : 'settled',
      });
      if (results.length >= limit) break;
    }
    for (const entry of snapshot.ledgerEntries) {
      if (results.length >= limit) break;
      const haystack = [entry.note, entry.date, entry.type, entry.amount, entry.sourceRef].join(' ');
      if (!matchesQuery(haystack, terms)) continue;
      const account = snapshot.ledgerAccounts.find((item) => str(item.id) === str(entry.accountId));
      results.push({
        type: 'ledger_entry',
        title: `${str(account?.name) || 'Ledger'} · ${str(entry.type) === 'gave' ? 'gave' : 'got'} ${num(entry.amount)}`,
        date: str(entry.date),
        detail: str(entry.note) || 'Ledger entry',
        amount: num(entry.amount),
      });
    }
  }

  if ((type === 'all' || type === 'cashbook') && results.length < limit) {
    for (const entry of snapshot.cashbook) {
      if (results.length >= limit) break;
      const haystack = [entry.note, entry.date, entry.category, entry.vehicleNo, entry.type, entry.amount].join(' ');
      if (!matchesQuery(haystack, terms)) continue;
      results.push({
        type: 'cashbook',
        title: `Cash ${str(entry.type) === 'in' ? 'in' : 'out'} ${num(entry.amount)}${entry.category ? ` · ${str(entry.category)}` : ''}`,
        date: str(entry.date),
        detail: [str(entry.note), str(entry.vehicleNo)].filter(Boolean).join(' · ') || 'Cashbook entry',
        amount: num(entry.amount),
        status: str(entry.type),
      });
    }
  }

  if ((type === 'all' || type === 'bills') && results.length < limit) {
    for (const bill of snapshot.khataBills) {
      if (results.length >= limit) break;
      const balance = bill.balance !== undefined ? num(bill.balance) : num(bill.total) - num(bill.advance);
      const haystack = [bill.billNumber, bill.partyName, bill.partyPhone, bill.date, bill.status, bill.vehicleNo].join(' ');
      if (!matchesQuery(haystack, terms)) continue;
      results.push({
        type: 'khata_bill',
        title: `Khata bill ${str(bill.billNumber) || '—'} · ${str(bill.partyName) || '—'}`,
        date: str(bill.date),
        detail: `Total ${num(bill.total)} · advance ${num(bill.advance)} · balance ${round2(Math.max(0, balance))} · ${str(bill.status) || 'unpaid'}`,
        amount: num(bill.total),
        status: str(bill.status) || 'unpaid',
      });
    }
  }

  if ((type === 'all' || type === 'adda') && results.length < limit) {
    for (const item of snapshot.addaItems) {
      if (results.length >= limit) break;
      const kind = item.__kind === 'commission' ? 'commission' : 'freight';
      const haystack = [
        item.partyName,
        item.fromWhomName,
        item.biltyNo,
        item.date,
        item.route,
        item.vehicleNo,
        item.status,
        kind,
      ].join(' ');
      if (!matchesQuery(haystack, terms)) continue;
      results.push({
        type: `adda_${kind}`,
        title: `Adda ${kind} ${str(item.biltyNo) || ''} · ${str(item.partyName) || str(item.fromWhomName) || '—'}`,
        date: str(item.date),
        detail: `${str(item.route) || '—'} · ${str(item.vehicleNo) || '—'} · ${str(item.status) || 'pending'}`,
        amount: round2(paisaToRupees(item, 'amountPaisa', 'amount')),
        status: str(item.status) || 'pending',
      });
    }
    for (const bill of snapshot.addaBills) {
      if (results.length >= limit) break;
      const haystack = [bill.billNumber, bill.partyName, bill.partyMobile, bill.date, bill.status].join(' ');
      if (!matchesQuery(haystack, terms)) continue;
      results.push({
        type: 'adda_bill',
        title: `Adda bill ${str(bill.billNumber) || '—'} · ${str(bill.partyName) || '—'}`,
        date: str(bill.date),
        detail: `Total ${round2(paisaToRupees(bill, 'totalAmountPaisa', 'totalAmount'))} · outstanding ${round2(addaBillOutstanding(bill))} · ${str(bill.status) || 'unpaid'}`,
        amount: round2(paisaToRupees(bill, 'totalAmountPaisa', 'totalAmount')),
        status: str(bill.status) || 'unpaid',
      });
    }
  }

  return { query, type, count: results.length, results: results.slice(0, limit) };
}

export async function searchDriverDost(
  token: string,
  query: string,
  type = 'all',
  limit = 15,
): Promise<{ query: string; type: string; count: number; results: DriverDostSearchResult[] }> {
  const snapshot = await loadDriverDostSnapshot(token);
  return searchDriverDostSnapshot(snapshot, query, type, limit);
}

export type { DriverDostSnapshot };
