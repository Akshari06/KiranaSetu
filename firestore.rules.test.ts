/**
 * KiranaSetu Firestore Security Rules Test Matrix (Specification Reference)
 * Maps all 12 adversarial attack vectors from security_spec.md to expected rule denials.
 */
export interface SecurityTestCase {
  id: string;
  actor: 'anon' | 'customerA' | 'customerB' | 'ownerMalgudi' | 'ownerAkki';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  expected: 'ALLOW' | 'DENY';
  reason: string;
}

export const FIRESTORE_SECURITY_TEST_CASES: SecurityTestCase[] = [
  {
    id: 'T01',
    actor: 'anon',
    operation: 'get',
    path: '/orders/order-1',
    expected: 'DENY',
    reason: 'Orders contain customer PII and must never be publicly readable',
  },
  {
    id: 'T02',
    actor: 'customerA',
    operation: 'get',
    path: '/shops/malgudi-angadi/inventoryCosts/toor-dal',
    expected: 'DENY',
    reason: 'Cost prices are strictly private to the shop owner',
  },
  {
    id: 'T03',
    actor: 'ownerAkki',
    operation: 'update',
    path: '/shops/malgudi-angadi/inventory/toor-dal',
    expected: 'DENY',
    reason: 'Shop Owner B cannot modify Shop A inventory',
  },
  {
    id: 'T04',
    actor: 'ownerAkki',
    operation: 'get',
    path: '/shops/malgudi-angadi/inventoryCosts/toor-dal',
    expected: 'DENY',
    reason: 'Shop Owner B cannot view Shop A cost prices',
  },
  {
    id: 'T05',
    actor: 'ownerAkki',
    operation: 'update',
    path: '/shops/malgudi-angadi',
    expected: 'DENY',
    reason: 'Already-claimed shop ownership cannot be hijacked by another user',
  },
  {
    id: 'T06',
    actor: 'customerA',
    operation: 'create',
    path: '/orders/forged-order',
    expected: 'DENY',
    reason: 'Order customerUid must equal request.auth.uid',
  },
  {
    id: 'T07',
    actor: 'customerA',
    operation: 'update',
    path: '/users/customerA',
    expected: 'DENY',
    reason: 'Users cannot mutate their immutable role field from customer to owner',
  },
  {
    id: 'T08',
    actor: 'customerA',
    operation: 'create',
    path: '/shops/malgudi-angadi',
    expected: 'DENY',
    reason: 'Customer accounts cannot claim shop ownership (requires users/{uid}.role == owner)',
  },
  {
    id: 'T09',
    actor: 'customerA',
    operation: 'update',
    path: '/shops/malgudi-angadi/inventory/toor-dal',
    expected: 'DENY',
    reason: 'Standalone stock tampering without atomic order creation is rejected via existsAfter',
  },
  {
    id: 'T10',
    actor: 'ownerMalgudi',
    operation: 'update',
    path: '/orders/completed-order',
    expected: 'DENY',
    reason: 'Terminal order states (Completed / Cancelled) are locked against mutation',
  },
  {
    id: 'T11',
    actor: 'customerB',
    operation: 'get',
    path: '/orders/order-of-customerA',
    expected: 'DENY',
    reason: 'Customer B cannot read Customer A orders',
  },
  {
    id: 'T12',
    actor: 'ownerMalgudi',
    operation: 'delete',
    path: '/orders/order-1',
    expected: 'DENY',
    reason: 'Order history is immutable and cannot be deleted',
  },
];
