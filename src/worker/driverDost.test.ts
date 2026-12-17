import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  assertDriverDostIdentity,
  clearDriverDostCache,
  decodeFirebaseToken,
  decodeFirestoreFields,
  DriverDostError,
  getDriverDostSummary,
  isDriverDostOwner,
  searchDriverDostSnapshot,
  summarizeDriverDostSnapshot,
  type DriverDostSnapshot,
} from './driverDost';
import { executeTool, TOOL_DECLARATIONS } from './ai/tools';

function makeToken(payload: Record<string, unknown>): string {
  const encode = (value: Record<string, unknown>) =>
    btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload)}.sig`;
}

const OWNER_EMAIL = 'warraichgoods43@gmail.com';
const futureExp = () => Math.floor(Date.now() / 1000) + 3600;
const ownerToken = () => makeToken({ user_id: 'owner-uid-1', email: OWNER_EMAIL, exp: futureExp() });

afterEach(() => {
  clearDriverDostCache();
  vi.unstubAllGlobals();
});

describe('Firebase identity and Firestore decoding', () => {
  it('decodes a valid owner ID token', () => {
    const identity = decodeFirebaseToken(ownerToken());
    expect(identity).not.toBeNull();
    expect(identity?.uid).toBe('owner-uid-1');
    expect(identity?.email).toBe(OWNER_EMAIL);
    expect(isDriverDostOwner(identity!)).toBe(true);
  });

  it('rejects malformed and expired tokens', () => {
    expect(decodeFirebaseToken('not-a-jwt')).toBeNull();
    const expired = makeToken({
      user_id: 'u1',
      email: OWNER_EMAIL,
      exp: Math.floor(Date.now() / 1000) - 10,
    });
    expect(decodeFirebaseToken(expired)).toBeNull();
    expect(() => assertDriverDostIdentity(expired)).toThrow(DriverDostError);
  });

  it('rejects non-owner Google accounts', () => {
    const other = makeToken({ user_id: 'u2', email: 'someone@example.com', exp: futureExp() });
    expect(isDriverDostOwner(decodeFirebaseToken(other)!)).toBe(false);
    try {
      assertDriverDostIdentity(other);
      throw new Error('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(DriverDostError);
      expect((error as DriverDostError).status).toBe(403);
    }
  });

  it('decodes Firestore REST typed values', () => {
    const decoded = decodeFirestoreFields({
      name: { stringValue: 'Bilty 12' },
      total: { integerValue: '8500' },
      advance: { doubleValue: 2000.5 },
      paid: { booleanValue: true },
      nothing: { nullValue: null },
      tags: { arrayValue: { values: [{ stringValue: 'a' }, { integerValue: '2' }] } },
      nested: { mapValue: { fields: { note: { stringValue: 'ok' } } } },
    });
    expect(decoded).toEqual({
      name: 'Bilty 12',
      total: 8500,
      advance: 2000.5,
      paid: true,
      nothing: null,
      tags: ['a', 2],
      nested: { note: 'ok' },
    });
  });
});

function fixtureSnapshot(): DriverDostSnapshot {
  return {
    identity: { uid: 'owner-uid-1', email: OWNER_EMAIL, expiresAt: Date.now() + 3600_000 },
    fetchedAt: Date.parse('2026-12-17T12:00:00Z'),
    branches: [
      { id: 'head', nameEn: 'Head Office', nameUr: 'ہیڈ آفس', active: true, addaFlavor: 'standard' },
    ],
    bilties: [
      {
        id: '1',
        biltyNo: 'WG-1001',
        date: '2026-12-15',
        vehicleNo: 'LHR-1234',
        sendingCity: 'Faisalabad',
        receivingCity: 'Lahore',
        senderName: 'Ahmed Traders',
        receiverName: 'Lahore Store',
        itemDescription: 'Fabric',
        weight: '8 ton',
        total: 5000,
        advance: 5000,
        payable: 0,
        paymentType: 'Paid',
        __branch: 'Head Office',
      },
      {
        id: '2',
        biltyNo: 'WG-1002',
        date: '2026-12-16',
        vehicleNo: 'LHR-5678',
        sendingCity: 'Faisalabad',
        receivingCity: 'Multan',
        senderName: 'Bilal Rice Mills',
        receiverName: 'Multan Depot',
        itemDescription: 'Rice bags',
        weight: '12 ton',
        total: 8000,
        advance: 2000,
        payable: 6000,
        paymentType: 'To-Pay',
        _deleted: false,
        __branch: 'Head Office',
      },
      { id: '3', biltyNo: 'WG-OLD', date: '2026-12-01', _deleted: true, __branch: 'Head Office' },
    ],
    addaItems: [
      { id: 'a1', partyName: 'Adda Party', date: '2026-12-16', status: 'pending', amountPaisa: 150000, __kind: 'freight' },
      { id: 'a2', fromWhomName: 'Commission Party', date: '2026-12-16', status: 'pending', amountPaisa: 2500, __kind: 'commission' },
      { id: 'a3', partyName: 'Paid Party', date: '2026-12-10', status: 'paid', amountPaisa: 90000, __kind: 'freight' },
    ],
    addaBills: [
      { id: 'b1', billNumber: 'AB-1', partyName: 'Adda Party', status: 'partial', totalAmountPaisa: 500000, paidAmountPaisa: 100000 },
      { id: 'b2', billNumber: 'AB-2', partyName: 'Clear Party', status: 'paid', totalAmountPaisa: 200000, paidAmountPaisa: 200000 },
    ],
    addaParties: [{ id: 'p1', name: 'Adda Party' }],
    miniBilties: [
      {
        id: 'm1',
        biltyNumber: 'MM-1',
        date: '2026-12-16',
        gariNumber: 'MZ-01',
        fromCity: 'Samundri',
        toCity: 'Faisalabad',
        senderName: 'Mini Customer',
        goodsDescription: 'Goods',
        freightAmount: 3000,
        advancePaid: 500,
        balanceDue: 2500,
        paymentType: 'To-Pay',
        __branch: 'Mini Mazda',
      },
    ],
    miniOrders: [{ id: 'o1' }],
    miniDrivers: [{ id: 'md1' }, { id: 'md2' }],
    miniRooznamcha: [
      { id: 'r1', type: 'income', amount: 5000 },
      { id: 'r2', type: 'expense', amount: 1200 },
    ],
    trips: [
      { id: 1, total: 3000, totalIncome: 5000, netProfit: 2000 },
      { id: 2, total: 1500, totalIncome: 2500 },
    ],
    vehicles: [{ id: 1, reg: 'LHR-1234', model: 'Mazda', capacity: 8, owner: 'Warraich' }],
    drivers: [{ id: 1, name: 'Driver One' }],
    fuel: [{ id: 1, date: '2026-12-17' }],
    routes: [{ id: 1, from: 'Faisalabad', to: 'Lahore' }],
    ledgerAccounts: [
      { id: 'acc1', name: 'Ahmed Traders', phone: '03001234567', kind: 'party', openingAmount: 1000, openingDirection: 'get', dueDate: '2026-12-20', note: 'Lahore party' },
      { id: 'acc2', name: 'Bilal Rice Mills', phone: '03007654321', kind: 'party', openingAmount: 500, openingDirection: 'give', dueDate: '2026-12-25' },
    ],
    ledgerEntries: [
      { id: 'e1', accountId: 'acc1', type: 'gave', amount: 500, date: '2026-12-15', note: 'Freight charged' },
      { id: 'e2', accountId: 'acc1', type: 'got', amount: 300, date: '2026-12-16', note: 'Payment received' },
      { id: 'e3', accountId: 'acc2', type: 'got', amount: 200, date: '2026-12-16', note: 'Advance received' },
    ],
    cashbook: [
      { id: 'c1', type: 'in', amount: 10000, date: '2026-12-16', note: 'Freight payment' },
      { id: 'c2', type: 'out', amount: 4000, date: '2026-12-16', category: 'fuel', note: 'Diesel' },
    ],
    khataBills: [
      { id: 'kb1', billNumber: 'BILL-0001', partyName: 'Ahmed Traders', date: '2026-12-15', status: 'partial', total: 5000, advance: 1000, balance: 4000 },
      { id: 'kb2', billNumber: 'BILL-0002', partyName: 'Paid Party', date: '2026-12-10', status: 'paid', total: 2000, advance: 2000, balance: 0 },
    ],
  };
}

describe('Driver Dost summary', () => {
  it('builds operations and money totals from recorded data only', () => {
    const snapshot = fixtureSnapshot();
    snapshot.bilties = snapshot.bilties.filter((b) => b._deleted !== true);
    const summary = summarizeDriverDostSnapshot(snapshot);

    expect(summary.email).toBe(OWNER_EMAIL);
    expect(summary.operations.bilties.count).toBe(2);
    expect(summary.operations.bilties.totalFreight).toBe(13000);
    expect(summary.operations.bilties.totalAdvance).toBe(7000);
    expect(summary.operations.bilties.totalBalance).toBe(6000);
    expect(summary.operations.bilties.paidCount).toBe(1);
    expect(summary.operations.bilties.toPayCount).toBe(1);
    expect(summary.operations.bilties.recent[0].biltyNo).toBe('WG-1002');

    expect(summary.operations.miniMazda.biltiesCount).toBe(1);
    expect(summary.operations.miniMazda.balanceDue).toBe(2500);
    expect(summary.operations.miniMazda.income).toBe(5000);
    expect(summary.operations.miniMazda.expense).toBe(1200);
    expect(summary.operations.miniMazda.net).toBe(3800);

    expect(summary.operations.trips.count).toBe(2);
    expect(summary.operations.trips.totalCost).toBe(4500);
    expect(summary.operations.trips.totalIncome).toBe(7500);
    expect(summary.operations.trips.totalProfit).toBe(3000);

    expect(summary.operations.fleet.vehiclesCount).toBe(1);
    expect(summary.operations.fleet.driversCount).toBe(1);

    expect(summary.operations.adda.pendingFreightCount).toBe(1);
    expect(summary.operations.adda.pendingFreightTotal).toBe(1500);
    expect(summary.operations.adda.pendingCommissionTotal).toBe(25);
    expect(summary.operations.adda.unpaidBillsCount).toBe(1);
    expect(summary.operations.adda.unpaidBillsTotal).toBe(4000);
    expect(summary.operations.adda.partiesCount).toBe(1);

    expect(summary.money.ledger.accountsCount).toBe(2);
    expect(summary.money.ledger.totalReceivable).toBe(1200);
    expect(summary.money.ledger.totalPayable).toBe(700);
    expect(summary.money.ledger.netBalance).toBe(500);
    expect(summary.money.ledger.topReceivables[0].name).toBe('Ahmed Traders');
    expect(summary.money.ledger.topPayables[0].name).toBe('Bilal Rice Mills');

    expect(summary.money.cashbook.totalIn).toBe(10000);
    expect(summary.money.cashbook.totalOut).toBe(4000);
    expect(summary.money.cashbook.net).toBe(6000);

    expect(summary.money.khataBills.unpaidCount).toBe(1);
    expect(summary.money.khataBills.outstandingTotal).toBe(4000);
  });

  it('searches bilties, ledger and adda records', () => {
    const snapshot = fixtureSnapshot();
    const lahore = searchDriverDostSnapshot(snapshot, 'Lahore', 'bilties', 10);
    expect(lahore.results.some((result) => result.title.includes('WG-1001'))).toBe(true);
    expect(lahore.results.some((result) => result.title.includes('WG-1002'))).toBe(false);

    const ledger = searchDriverDostSnapshot(snapshot, 'Ahmed', 'ledger', 10);
    expect(ledger.results.some((result) => result.type === 'ledger_receivable')).toBe(true);

    const adda = searchDriverDostSnapshot(snapshot, 'Commission', 'adda', 10);
    expect(adda.results.some((result) => result.type === 'adda_commission')).toBe(true);

    const bill = searchDriverDostSnapshot(snapshot, 'WG-1002', 'all', 10);
    expect(bill.results[0]?.type).toBe('bilty');
    expect(bill.results[0]?.detail).toContain('balance 6000');
  });

  it('never exposes a rate or price parameter on Driver Dost tools', () => {
    const ddTools = TOOL_DECLARATIONS.filter((tool) => tool.name.startsWith('driver_dost_'));
    expect(ddTools.length).toBeGreaterThanOrEqual(2);
    for (const tool of ddTools) {
      for (const name of Object.keys(tool.parameters.properties)) {
        expect(name.toLowerCase()).not.toContain('rate');
        expect(name.toLowerCase()).not.toContain('price');
      }
    }
    expect(ddTools.map((tool) => tool.name)).toContain('driver_dost_overview');
    expect(ddTools.map((tool) => tool.name)).toContain('driver_dost_search');
  });
});

describe('Firestore reads are read-only', () => {
  function doc(path: string, fields: Record<string, unknown>) {
    return { name: `projects/warraich-goods/databases/(default)/documents/${path}`, fields };
  }

  it('fetches the owner snapshot with read-only Firestore calls only', async () => {
    const calls: Array<{ url: string; method: string; auth: string | null }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        const headers = new Headers(init?.headers);
        calls.push({ url, method, auth: headers.get('authorization') });
        const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

        if (url.includes('/documents/branches?')) {
          return json({
            documents: [
              doc('branches/head', {
                nameEn: { stringValue: 'Head Office' },
                active: { booleanValue: true },
                addaFlavor: { stringValue: 'standard' },
              }),
            ],
          });
        }
        if (url.includes('/branches/head/bilties?')) {
          return json({
            documents: [
              doc('branches/head/bilties/b1', {
                biltyNo: { stringValue: 'WG-1001' },
                date: { stringValue: '2026-12-16' },
                sendingCity: { stringValue: 'Faisalabad' },
                receivingCity: { stringValue: 'Lahore' },
                senderName: { stringValue: 'Ahmed Traders' },
                itemDescription: { stringValue: 'Fabric' },
                weight: { stringValue: '8 ton' },
                total: { integerValue: '5000' },
                advance: { integerValue: '2000' },
                payable: { integerValue: '3000' },
                paymentType: { stringValue: 'To-Pay' },
              }),
            ],
          });
        }
        if (url.includes('/branches/head/adda_items?')) {
          return json({
            documents: [
              doc('branches/head/adda_items/a1', {
                partyName: { stringValue: 'Adda Party' },
                date: { stringValue: '2026-12-16' },
                status: { stringValue: 'pending' },
                amountPaisa: { integerValue: '150000' },
              }),
            ],
          });
        }
        if (url.includes('/users/owner-uid-1/ledgerAccounts?')) {
          return json({
            documents: [
              doc('users/owner-uid-1/ledgerAccounts/acc1', {
                name: { stringValue: 'Ahmed Traders' },
                openingAmount: { integerValue: '1000' },
                openingDirection: { stringValue: 'get' },
              }),
            ],
          });
        }
        if (url.endsWith('/documents:runQuery')) {
          return json([
            {
              document: doc('users/owner-uid-1/ledgerAccounts/acc1/entries/e1', {
                accountId: { stringValue: 'acc1' },
                type: { stringValue: 'gave' },
                amount: { integerValue: '500' },
                ownerUid: { stringValue: 'owner-uid-1' },
              }),
            },
          ]);
        }
        if (url.includes('/users/owner-uid-1/vehiclesDocs?')) {
          return json({
            documents: [
              doc('users/owner-uid-1/vehiclesDocs/v1', {
                reg: { stringValue: 'LHR-1234' },
                model: { stringValue: 'Mazda' },
                capacity: { integerValue: '8' },
                owner: { stringValue: 'Warraich' },
              }),
            ],
          });
        }
        // Missing collections and legacy fallback docs
        return json({});
      }),
    );

    const summary = await getDriverDostSummary(ownerToken());
    expect(summary.operations.bilties.count).toBe(1);
    expect(summary.operations.bilties.totalFreight).toBe(5000);
    expect(summary.operations.bilties.totalBalance).toBe(3000);
    expect(summary.operations.adda.pendingFreightTotal).toBe(1500);
    expect(summary.operations.fleet.vehiclesCount).toBe(1);
    expect(summary.money.ledger.totalReceivable).toBe(1500);

    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      expect(call.auth).toBe(`Bearer ${ownerToken()}`);
      if (call.method === 'POST') {
        // The only permitted POST is Firestore's read-only structured query endpoint.
        expect(call.url.endsWith('/documents:runQuery')).toBe(true);
      } else {
        expect(call.method).toBe('GET');
      }
    }
  });

  it('tools report not connected without a token and work with a valid owner token', async () => {
    const notConnected = (await executeTool({} as D1Database, 'driver_dost_overview', {})) as {
      ok: boolean;
      connected: boolean;
    };
    expect(notConnected.ok).toBe(false);
    expect(notConnected.connected).toBe(false);

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/documents/branches?')) {
        return new Response(
          JSON.stringify({
            documents: [
              doc('branches/head', {
                nameEn: { stringValue: 'Head Office' },
                active: { booleanValue: true },
              }),
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = (await executeTool({} as D1Database, 'driver_dost_overview', {}, {
      driverDost: { token: ownerToken(), uid: 'owner-uid-1', email: OWNER_EMAIL },
    })) as { ok: boolean; read_only: boolean; summary: { operations: { bilties: { count: number } } } };
    expect(result.ok).toBe(true);
    expect(result.read_only).toBe(true);
    expect(result.summary.operations.bilties.count).toBe(0);

    const search = (await executeTool({} as D1Database, 'driver_dost_search', { query: 'WG-1' }, {
      driverDost: { token: ownerToken(), uid: 'owner-uid-1', email: OWNER_EMAIL },
    })) as { ok: boolean; read_only: boolean; results: unknown[] };
    expect(search.ok).toBe(true);
    expect(search.read_only).toBe(true);
    expect(Array.isArray(search.results)).toBe(true);
  });
});
