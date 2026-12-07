import { describe, expect, it } from 'vitest';
import { auditText, describeAudit, parseAccountDetail } from './audit';

const alice = 'a'.repeat(64);
const bob = 'b'.repeat(64);
const names: Record<string, string> = { [alice]: 'Alice', [bob]: 'Bob' };
const say = (action: string, target: string, detail: string) =>
  auditText(describeAudit({ actor: alice, action, target, detail }), (k) => names[k] ?? k.slice(0, 6));

const account = (before: object, change: object) => JSON.stringify({ before, change });
const row = { pubkey: bob, admin: 0, enabled: 1, printers: 'office', daily_jobs: 10 };

describe('audit sentences', () => {
  it('describes grants, revokes, removals and cancels', () => {
    expect(say('grant', bob, 'office')).toBe('Alice granted Bob access to office');
    expect(say('revoke', bob, 'lab')).toBe("Alice revoked Bob's access to lab");
    expect(say('remove', bob, '')).toBe('Alice removed Bob from the server');
    expect(say('cancel', 'abcd1234-0000-4000-8000-000000000000', 'cancelled')).toBe('Alice cancelled job abcd1234');
    expect(say('cancel', 'abcd1234-0000-4000-8000-000000000000', 'cancellation requested')).toBe(
      'Alice asked the printer to cancel job abcd1234',
    );
    expect(say('cancel', 'abcd1234-0000-4000-8000-000000000000', 'completed')).toBe(
      'Alice cancelled job abcd1234 (now completed)',
    );
  });

  it('describes account changes from the before row and the change', () => {
    expect(say('account', bob, account(row, { pubkey: bob, daily_jobs: 20 }))).toBe(
      "Alice changed Bob's quota from 10 to 20",
    );
    expect(say('account', bob, account(row, { admin: true }))).toBe('Alice made Bob an admin');
    expect(say('account', bob, account({ ...row, admin: 1 }, { admin: false }))).toBe("Alice removed Bob's admin role");
    expect(say('account', bob, account(row, { enabled: false, daily_jobs: 5 }))).toBe(
      "Alice disabled Bob and changed Bob's quota from 10 to 5",
    );
    expect(say('account', bob, account(row, { printers: ['lab'], previous_printers: 'office' }))).toBe(
      "Alice granted Bob access to lab and revoked Bob's access to office",
    );
    expect(
      say(
        'account',
        bob,
        account({ ...row, printers: '' }, { create: true, daily_jobs: 10, printers: ['office'], enabled: true }),
      ),
    ).toBe('Alice added Bob with 10 jobs a day and access to office');
    expect(say('account', bob, account(row, { daily_jobs: 10 }))).toBe("Alice saved Bob's account without changes");
  });

  it('survives malformed or hostile detail text', () => {
    expect(say('account', bob, 'not json')).toBe("Alice changed Bob's account");
    expect(say('account', bob, 'null')).toBe("Alice changed Bob's account");
    expect(say('account', bob, '[1,2]')).toBe("Alice changed Bob's account");
    // Wrong types are ignored rather than shown.
    expect(say('account', bob, account({ daily_jobs: 'ten' }, { daily_jobs: '20', admin: 'yes' }))).toBe(
      "Alice saved Bob's account without changes",
    );
    expect(say('account', bob, account(row, { printers: [1, 2] }))).toBe("Alice saved Bob's account without changes");
    // Long and control-character values are clipped and cleaned.
    const long = say('grant', bob, `x‮${'y'.repeat(200)}`);
    expect(long.length).toBeLessThan(110);
    expect(long).not.toContain('‮');
    // A target that is not a key shows as written; an unknown action still reads.
    expect(say('grant', 'someone', 'office')).toBe('Alice granted someone access to office');
    expect(say('teleport', bob, '')).toBe('Alice did teleport to Bob');
  });

  it('keeps only well-typed fields when parsing', () => {
    expect(parseAccountDetail('{"before":{"admin":1,"printers":"a,b"},"change":{"enabled":false}}')).toEqual({
      before: { admin: true, enabled: undefined, printers: 'a,b', daily_jobs: undefined },
      change: { create: false, admin: undefined, enabled: false, printers: undefined, daily_jobs: undefined },
    });
    expect(parseAccountDetail('{')).toBeNull();
  });
});
