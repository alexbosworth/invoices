const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const leafHashes = require('./../../bolt12/leaf_hashes');
const proofVectors = require('./vectors/payer_proofs.json');

const [vector] = proofVectors.valid_vectors;

// The first record of the payer proof vector invoices is the metadata
const [metadata] = vector.input.invoice_fields;

const first = `0010${metadata.hex}`;

// Included records have their nonce hashes listed as proof leaf hashes
const included = vector.input.invoice_fields.filter(n => !!n.included);

const tests = included.map((field, i) => ({
  args: {first, record: {type: field.type.toString(), value: field.hex}},
  description: `Nonce hash is derived for record type ${field.type}`,
  expected: vector.working.proof_leaf_hashes[i],
}));

tests.forEach(({args, description, expected}) => {
  return test(description, (t, end) => {
    strictSame(leafHashes(args).nonce, expected, 'Got expected nonce hash');

    return end();
  });
});
