const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const branchHash = require('./../../bolt12/branch_hash');
const taggedHash = require('./../../bolt12/tagged_hash');

const lesser = '00'.repeat(32);
const greater = 'ff'.repeat(32);

// The branch tag is the UTF-8 encoding of LnBranch
const expected = taggedHash({
  data: `${lesser}${greater}`,
  tag: Buffer.from('LnBranch', 'utf8').toString('hex'),
});

const tests = [
  {
    args: {hashes: [lesser, greater]},
    description: 'A branch hashes the lesser hash first',
    expected,
  },
  {
    args: {hashes: [greater, lesser]},
    description: 'A branch hashes the lesser hash first regardless of order',
    expected,
  },
];

tests.forEach(({args, description, expected}) => {
  return test(description, (t, end) => {
    strictSame(branchHash(args), expected, 'Got expected branch hash');

    return end();
  });
});
