/**
 * Checks a result against a contract written as data, like admin.test.ts does (that file keeps
 * its own copy). A string is a scalar: 'string', 'int', 'number', 'boolean', 'iso' (a UTC
 * ISO-8601 date), 'record' (any object), or a union of literals such as 'E2D|D2S'. A trailing
 * '|null' means the field is always present but may be null. A key ending in '?' is optional:
 * left out when empty, never null.
 */
import assert from 'node:assert/strict';

export type Shape = string | Shape[] | { [key: string]: Shape };

/** An object (or array) shape that may also be null: always present, `T | null`. */
export const orNull = (s: Shape): Shape => ({ __orNull: s });

export function check(value: unknown, shape: Shape, path = '$'): void {
  if (typeof shape === 'object' && !Array.isArray(shape) && '__orNull' in shape) {
    if (value !== null) check(value, shape.__orNull, path);
    return;
  }
  if (Array.isArray(shape)) {
    assert.ok(Array.isArray(value), `${path} should be an array`);
    value.forEach((v, i) => check(v, shape[0], `${path}[${i}]`));
    return;
  }
  if (typeof shape === 'object') {
    assert.ok(value !== null && typeof value === 'object' && !Array.isArray(value), `${path} should be an object`);
    const obj = value as Record<string, unknown>;
    const fields = new Map(Object.entries(shape).map(([k, s]) => [k.replace(/\?$/, ''), { optional: k.endsWith('?'), s }]));
    for (const k of Object.keys(obj)) assert.ok(fields.has(k), `${path}.${k} isn't in the contract`);
    for (const [k, { optional, s }] of fields) {
      if (!(k in obj)) {
        assert.ok(optional, `${path}.${k} is missing`);
        continue;
      }
      assert.ok(!(optional && obj[k] === null), `${path}.${k} is optional, so it should be left out, not null`);
      check(obj[k], s, `${path}.${k}`);
    }
    return;
  }
  const nullable = shape.endsWith('|null');
  const base = nullable ? shape.slice(0, -'|null'.length) : shape;
  if (value === null) {
    assert.ok(nullable, `${path} is null`);
    return;
  }
  switch (base) {
    case 'string':
      assert.equal(typeof value, 'string', `${path} should be a string`);
      break;
    case 'int':
      assert.ok(Number.isInteger(value), `${path} should be a whole number`);
      break;
    case 'number':
      assert.equal(typeof value, 'number', `${path} should be a number`);
      break;
    case 'boolean':
      assert.equal(typeof value, 'boolean', `${path} should be a boolean`);
      break;
    case 'iso':
      assert.equal(typeof value, 'string', `${path} should be a date string`);
      assert.match(value as string, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/, `${path} should be an ISO date`);
      break;
    case 'record':
      assert.ok(typeof value === 'object' && !Array.isArray(value), `${path} should be an object`);
      break;
    default:
      assert.ok(base.split('|').includes(value as string), `${path} = ${JSON.stringify(value)}, not one of ${base}`);
  }
}

// ------------------------------------------------------------------ shapes shared by the new tests

export const ROLE = 'ELECTRICIAN|DEALER|DISTRIBUTOR';
export const Party = { uid: 'string', role: ROLE, publicId: 'string', name: 'string', 'businessName?': 'string', mobile: 'string', city: 'string' };
export const PartnerSummary = {
  uid: 'string', role: 'DEALER|DISTRIBUTOR', publicId: 'string', name: 'string', 'ownerName?': 'string', location: 'string',
  'serviceAreas?': ['string'], takingRedemptions: 'boolean',
};
export const pageOf = (item: Shape): Shape => ({ items: [item], nextCursor: 'string|null' });
