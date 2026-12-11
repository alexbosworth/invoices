const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');
const {throws} = require('node:assert').strict;

const merkleRoot = require('./../../bolt12/merkle_root');
const proofHashes = require('./../../bolt12/proof_hashes');
const proofRoot = require('./../../bolt12/proof_root');
const proofVectors = require('./vectors/payer_proofs.json');

const asRecord = n => ({type: n.type.toString(), value: n.hex});

// Records that skip from the standard range to the experimental range
const records = [
  {type: '0', value: '00'},
  {type: '237', value: '01'},
  {type: '238', value: '02'},
  {type: '239', value: '03'},
  {type: '3000000001', value: '04'},
];

const skipping = proofHashes({records, included: ['237']});

const tests = [
  {
    args: {...skipping, records: [records[1]]},
    description: 'An invoice root is rebuilt across the experimental skip',
    expected: merkleRoot({records}),
  },
  {
    args: {...skipping, leaf_hashes: [], records: [records[1]]},
    description: 'A leaf hash is required for each included record',
    error: 'ExpectedLeafHashForEachIncludedRecordInPaidInvoiceProof',
  },
  {
    args: {
      ...skipping,
      missing_hashes: skipping.missing_hashes.slice(1),
      records: [records[1]],
    },
    description: 'A missing hash is required for each omitted branch',
    error: 'ExpectedMoreMissingHashesInPaidInvoiceProof',
  },
  {
    args: {
      ...skipping,
      missing_hashes: skipping.missing_hashes.concat('00'.repeat(32)),
      records: [records[1]],
    },
    description: 'Missing hashes are all used to rebuild the root',
    error: 'UnexpectedAdditionalMissingHashesInPaidInvoiceProof',
  },
];

proofVectors.valid_vectors.forEach(({input, name, working}) => {
  return tests.push({
    args: {
      leaf_hashes: working.proof_leaf_hashes,
      missing_hashes: working.proof_missing_hashes,
      omitted_tlvs: working.proof_omitted_tlvs.map(n => n.toString()),
      records: input.invoice_fields
        .filter(n => !!n.included)
        .map(asRecord),
    },
    description: `An invoice root is rebuilt for vector: ${name}`,
    expected: {root: working.invoice_merkle_root},
  });
});

tests.forEach(({args, description, error, expected}) => {
  return test(description, (t, end) => {
    if (!!error) {
      throws(() => proofRoot(args), new Error(error), 'Got expected error');
    } else {
      strictSame(proofRoot(args), expected, 'Got expected invoice root');
    }

    return end();
  });
});
