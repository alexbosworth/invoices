const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const nextMarker = require('./../../bolt12/next_marker');

const tests = [
  {
    args: {previous: BigInt(0)},
    description: 'The first marker is one',
    expected: {marker: BigInt(1)},
  },
  {
    args: {previous: BigInt(238)},
    description: 'Standard markers count up by one',
    expected: {marker: BigInt(239)},
  },
  {
    args: {previous: BigInt(239)},
    description: 'Markers skip from 239 to the experimental types',
    expected: {marker: BigInt(1e9)},
  },
  {
    args: {previous: BigInt(1000)},
    description: 'Markers skip signature and proof types',
    expected: {marker: BigInt(1e9)},
  },
  {
    args: {previous: BigInt(3000000001)},
    description: 'Experimental markers count up by one',
    expected: {marker: BigInt(3000000002)},
  },
];

tests.forEach(({args, description, expected}) => {
  return test(description, (t, end) => {
    strictSame(nextMarker(args), expected, 'Got expected next marker');

    return end();
  });
});
