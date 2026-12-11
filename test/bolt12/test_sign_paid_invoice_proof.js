const {encodeTlvStream} = require('bolt01');

const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');
const {throws} = require('node:assert').strict;

const {createPaidInvoiceProof} = require('./../../');
const hexAsRecords = require('./../../bolt12/hex_as_records');
const {parsePaidInvoiceProof} = require('./../../');
const proofVectors = require('./vectors/payer_proofs.json');
const signHash = require('./../../bolt12/sign_hash');
const {signPaidInvoiceProof} = require('./../../');

const [vector] = proofVectors.valid_vectors;

const {encoded} = createPaidInvoiceProof({
  invoice: vector.input.invoice,
  preimage: vector.input.preimage,
  reveal: ['mtokens'],
});

const secret = proofVectors.payer_secret;

// Remove a record from the unsigned proof
const withoutRecord = type => encodeTlvStream({
  records: hexAsRecords({hex: encoded}).records.filter(n => n.type !== type),
}).encoded;

// Add the proof signature from the with note vector to an unsigned proof
const withNoteVector = proofVectors.valid_vectors.find(n => !!n.input.note);

const tests = [
  {
    args: {secret},
    description: 'An encoded unsigned proof is required',
    error: 'ExpectedHexEncodedUnsignedPaidInvoiceProofToSign',
  },
  {
    args: {encoded},
    description: 'A secret or a signature is required',
    error: 'ExpectedSecretKeyOrSignatureToSignPaidInvoiceProof',
  },
  {
    args: {encoded, secret, signature: '00'.repeat(64)},
    description: 'Only one of a secret or a signature is allowed',
    error: 'UnexpectedSecretKeyAndSignatureToSignPaidInvoiceProof',
  },
  {
    args: {
      secret,
      encoded: parsePaidInvoiceProof({
        proof: withNoteVector.result.bech32,
      }).encoded,
    },
    description: 'A proof that is already signed is not signed again',
    error: 'UnexpectedProofSignatureInUnsignedPaidInvoiceProof',
  },
  {
    args: {secret, encoded: withoutRecord('88')},
    description: 'A payer id is required',
    error: 'ExpectedPayerIdInUnsignedPaidInvoiceProofToSign',
  },
  {
    args: {encoded, secret: '43'.repeat(32)},
    description: 'The secret key is the payer id key',
    error: 'ExpectedSecretKeyForPayerIdToSignPaidInvoiceProof',
  },
  {
    args: {encoded, signature: '00'},
    description: 'A signature is a BIP 340 signature',
    error: 'ExpectedValidSignatureEncodingToSignPaidInvoiceProof',
  },
  {
    args: {encoded, signature: withNoteVector.result.payer_sig},
    description: 'A signature is by the payer id over the proof',
    error: 'ExpectedValidSignatureForPayerIdToSignPaidInvoiceProof',
  },
  {
    args: {secret, encoded: withoutRecord('1001')},
    description: 'The signed proof is a valid payer proof',
    error: 'ExpectedPreimageInPaidInvoiceProof',
  },
  {
    args: {encoded, secret},
    description: 'A payer proof is signed with a secret key',
    expected: {mtokens: '1000'},
  },
];

// These vectors only reveal fields that can be named
const vectors = {
  left_subtree_omitted: ['mtokens'],
  minimal_disclosure: undefined,
  with_note: undefined,
};

proofVectors.valid_vectors
  .filter(n => Object.keys(vectors).includes(n.name))
  .forEach(({input, name, result}) => {
    const unsigned = createPaidInvoiceProof({
      encoded: input.invoice_hex,
      note: input.note,
      preimage: input.preimage,
      reveal: vectors[name],
    });

    return tests.push({
      args: {encoded: unsigned.encoded, signature: result.payer_sig},
      description: `Paid invoice proof vector is signed: ${name}`,
      expected: {proof: result.bech32},
    });
  });

tests.forEach(({args, description, error, expected}) => {
  return test(description, (t, end) => {
    if (!!error) {
      const sign = () => signPaidInvoiceProof(args);

      throws(sign, new Error(error), 'Got expected error');

      return end();
    }

    const {proof} = signPaidInvoiceProof(args);

    if (!!expected.proof) {
      strictSame(proof, expected.proof, 'Got expected payer proof');
    } else {
      const {mtokens} = parsePaidInvoiceProof({proof});

      strictSame(mtokens, expected.mtokens, 'Got expected amount');
    }

    return end();
  });
});

test('Upper case hex is signed into a lower case proof', (t, end) => {
  const unsigned = createPaidInvoiceProof({
    invoice: vector.input.invoice,
    preimage: vector.input.preimage,
  });

  const {signature} = signHash({hash: unsigned.hash, secret});

  const withSignature = signPaidInvoiceProof({
    encoded: unsigned.encoded,
    signature: signature.toUpperCase(),
  });

  const withSecret = signPaidInvoiceProof({
    secret,
    encoded: unsigned.encoded.toUpperCase(),
  });

  // Signatures differ by their random nonce, both proofs are lower case
  [withSignature, withSecret].forEach(({encoded, proof}) => {
    strictSame(encoded, encoded.toLowerCase(), 'Got lower case encoding');
    strictSame(!!parsePaidInvoiceProof({proof}).id, true, 'Got valid proof');
  });

  return end();
});
