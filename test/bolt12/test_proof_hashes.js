const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const proofHashes = require('./../../bolt12/proof_hashes');
const proofVectors = require('./vectors/payer_proofs.json');

// The payer proof vectors list the invoice records and which are included
const tests = proofVectors.valid_vectors.map(({input, name, working}) => {
  const fields = input.invoice_fields.filter(n => n.type !== 240);

  return {
    args: {
      included: fields.filter(n => n.included).map(n => n.type.toString()),
      records: fields.map(n => ({type: n.type.toString(), value: n.hex})),
    },
    description: `Payer proof hashes are derived for vector: ${name}`,
    expected: {
      leaf_hashes: working.proof_leaf_hashes,
      missing_hashes: working.proof_missing_hashes,
      omitted_tlvs: working.proof_omitted_tlvs.map(n => n.toString()),
    },
  };
});

tests.forEach(({args, description, expected}) => {
  return test(description, (t, end) => {
    strictSame(proofHashes(args), expected, 'Got expected proof hashes');

    return end();
  });
});

test('Markers skip from the standard range to experimental', (t, end) => {
  const {omitted_tlvs} = proofHashes({
    included: ['237'],
    records: [
      {type: '0', value: '00'},
      {type: '237', value: '01'},
      {type: '238', value: '02'},
      {type: '239', value: '03'},
      {type: '3000000001', value: '04'},
    ],
  });

  strictSame(omitted_tlvs, ['238', '239', '1000000000'], 'Got markers');

  return end();
});

test('Included type 239 is followed by an experimental marker', (t, end) => {
  const {omitted_tlvs} = proofHashes({
    included: ['239'],
    records: [
      {type: '0', value: '00'},
      {type: '239', value: '01'},
      {type: '3000000001', value: '02'},
    ],
  });

  strictSame(omitted_tlvs, ['1000000000'], 'Got markers');

  return end();
});
