const {encodeTlvStream} = require('bolt01');

const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');
const {throws} = require('node:assert').strict;

const {createPaidInvoiceProof} = require('./../../');
const {createSignedInvoice} = require('./../../');
const {createUnsignedInvoice} = require('./../../');
const {createUnsignedInvoiceRequest} = require('./../../');
const hexAsRecords = require('./../../bolt12/hex_as_records');
const {parseInvoice} = require('./../../');
const {parsePaidInvoiceProof} = require('./../../');
const proofVectors = require('./vectors/payer_proofs.json');
const revealable = require('./../../bolt12/conf/revealable_fields');
const signHash = require('./../../bolt12/sign_hash');
const {signPaidInvoiceProof} = require('./../../');
const unsignedDetails = require('./../../bolt12/unsigned_details');

const always = ['88', '168', '174', '176'];
const {keys} = Object;
const [vector] = proofVectors.valid_vectors;

const {invoice} = vector.input;
const {preimage} = vector.input;

// The proof records of a payer proof vector, without the proof signature
const unsignedProof = ({result}) => encodeTlvStream({
  records: result.proof_fields
    .filter(n => n.type !== 241)
    .map(n => ({type: n.type.toString(), value: n.hex})),
}).encoded;

const tests = [
  {
    args: {invoice, preimage, note: 1},
    description: 'A note is a string',
    error: 'ExpectedNoteStringToCreatePaidInvoiceProof',
  },
  {
    args: {invoice, preimage, note: 'note\u0000'},
    description: 'A note has no disallowed characters',
    error: 'ExpectedValidUtf8NoteToCreatePaidInvoiceProof',
  },
  {
    args: {invoice},
    description: 'A preimage is required',
    error: 'ExpectedHexEncodedPreimageToCreatePaidInvoiceProof',
  },
  {
    args: {invoice, preimage: '01'},
    description: 'A preimage is 32 bytes',
    error: 'ExpectedPreimageByteLengthToCreatePaidInvoiceProof',
  },
  {
    args: {invoice, preimage, reveal: 'mtokens'},
    description: 'Fields to reveal are an array',
    error: 'ExpectedArrayOfFieldNamesToRevealInPaidInvoiceProof',
  },
  {
    args: {invoice, preimage, reveal: ['paths']},
    description: 'Fields to reveal are known field names',
    error: 'ExpectedKnownFieldNamesToRevealInPaidInvoiceProof',
  },
  {
    args: {preimage},
    description: 'An invoice is required',
    error: 'ExpectedEncodedInvoiceOrInvoiceToParseInvoice',
  },
  {
    args: {invoice, preimage: '02'.repeat(32)},
    description: 'The preimage is for the invoice payment hash',
    error: 'ExpectedPaymentPreimageToCreatePaidInvoiceProof',
  },
  {
    args: {invoice, preimage, reveal: ['description']},
    description: 'Fields to reveal are in the invoice',
    error: 'ExpectedInvoiceFieldsToRevealInPaidInvoiceProof',
  },
];

proofVectors.valid_vectors.forEach(({input, name, result, working}) => {
  const included = input.invoice_fields
    .filter(n => !!n.included)
    .map(n => n.type.toString())
    .filter(type => !always.includes(type));

  const reveal = keys(revealable).filter(n => {
    return included.includes(revealable[n]);
  });

  // Vectors that reveal fields without a name cannot be created by name
  if (reveal.length !== included.length) {
    return;
  }

  return tests.push({
    args: {
      preimage: input.preimage,
      encoded: input.invoice_hex,
      note: input.note,
      reveal: !reveal.length ? undefined : reveal,
    },
    description: `Unsigned proof is created for vector: ${name}`,
    expected: {
      encoded: unsignedProof({result}),
      revealed: reveal,
      root: working.proof_merkle_root,
      tag: 'lightningpayer_proofproof_signature',
    },
  });
});

test('Unknown invoice signature records are left out', (t, end) => {
  const minimal = proofVectors.valid_vectors.find(n => {
    return n.name === 'minimal_disclosure';
  });

  // An invoice can carry unknown odd records in the signature range
  const {records} = hexAsRecords({hex: minimal.input.invoice_hex});

  const encoded = encodeTlvStream({
    records: records.concat({type: '243', value: '00'}),
  }).encoded;

  const unsigned = createPaidInvoiceProof({encoded, preimage});

  const {proof} = signPaidInvoiceProof({
    encoded: unsigned.encoded,
    secret: proofVectors.payer_secret,
  });

  strictSame(!!parsePaidInvoiceProof({proof}).id, true, 'Got valid proof');

  return end();
});

// An invoice with a long description that is signed by the invoice node
const longDescriptionInvoice = length => {
  const minimal = proofVectors.valid_vectors.find(n => {
    return n.name === 'minimal_disclosure';
  });

  const records = hexAsRecords({hex: minimal.input.invoice_hex}).records
    .filter(n => n.type !== '240')
    .concat({type: '10', value: '61'.repeat(length)})
    .sort((a, b) => BigInt(a.type) < BigInt(b.type) ? -1 : 1);

  const {signature} = signHash({
    hash: unsignedDetails({records, message: 'invoice'}).hash,
    secret: proofVectors.keys.invoice_node_id.secret,
  });

  return encodeTlvStream({
    records: records.concat({type: '240', value: signature}),
  }).encoded;
};

test('A proof at the maximum size once signed is created', (t, end) => {
  const unsigned = createPaidInvoiceProof({
    preimage,
    encoded: longDescriptionInvoice(32186),
    reveal: ['description'],
  });

  // The signature record adds 66 bytes to reach the 32768 byte maximum
  strictSame(unsigned.encoded.length / 2, 32702, 'Got largest proof');

  const {proof} = signPaidInvoiceProof({
    encoded: unsigned.encoded,
    secret: proofVectors.payer_secret,
  });

  strictSame(!!parsePaidInvoiceProof({proof}).id, true, 'Got valid proof');

  return end();
});

test('A proof over the maximum size once signed is refused', (t, end) => {
  const create = () => createPaidInvoiceProof({
    preimage,
    encoded: longDescriptionInvoice(32187),
    reveal: ['description'],
  });

  throws(
    create,
    new Error('ExpectedProofWithinMaxSizeToCreatePaidInvoiceProof'),
    'Got expected error'
  );

  return end();
});

tests.forEach(({args, description, error, expected}) => {
  return test(description, (t, end) => {
    if (!!error) {
      const create = () => createPaidInvoiceProof(args);

      throws(create, new Error(error), 'Got expected error');

      return end();
    }

    const proof = createPaidInvoiceProof(args);

    strictSame(proof.encoded, expected.encoded, 'Got expected proof');
    strictSame(proof.revealed, expected.revealed, 'Got revealed fields');
    strictSame(proof.root, expected.root, 'Got expected Merkle root');
    strictSame(proof.tag, expected.tag, 'Got expected signature tag');

    return end();
  });
});

// Sign and parse an unsigned proof made with the payer key of the vectors
const signAndParse = ({encoded}) => {
  const {proof} = signPaidInvoiceProof({
    encoded,
    secret: proofVectors.payer_secret,
  });

  return parsePaidInvoiceProof({proof});
};

test('Upper case preimages and split invoice strings are used', (t, end) => {
  const split = `${invoice.slice(0, 30)}+ ${invoice.slice(30)}`;

  const proof = signAndParse(createPaidInvoiceProof({
    invoice: split,
    preimage: preimage.toUpperCase(),
  }));

  strictSame(proof.preimage, preimage, 'Got lower case preimage');

  return end();
});

test('A field listed twice is revealed once', (t, end) => {
  const unsigned = createPaidInvoiceProof({
    invoice,
    preimage,
    reveal: ['mtokens', 'mtokens'],
  });

  strictSame(unsigned.revealed, ['mtokens'], 'Got field once');
  strictSame(signAndParse(unsigned).mtokens, '1000', 'Got amount');

  return end();
});

test('An empty note is kept', (t, end) => {
  const unsigned = createPaidInvoiceProof({invoice, preimage, note: ''});

  strictSame(signAndParse(unsigned).note, '', 'Got empty note');

  return end();
});

test('A proof is created for an invoice for a refund request', (t, end) => {
  const nodeSecret = '07'.repeat(32);
  const payerSecret = '08'.repeat(32);

  const keyFor = secret => {
    return signHash({secret, hash: '00'.repeat(32)}).public_key;
  };

  const {request} = createUnsignedInvoiceRequest({
    description: 'refund for order 7',
    mtokens: '5000',
    payer_id: keyFor(payerSecret),
  });

  const unsignedInvoice = createUnsignedInvoice({
    request,
    id: parseInvoice({invoice}).id,
    node_id: keyFor(nodeSecret),
    paths: parseInvoice({invoice}).paths,
  });

  const signed = createSignedInvoice({
    encoded: unsignedInvoice.encoded,
    secret: nodeSecret,
  });

  const unsigned = createPaidInvoiceProof({
    preimage,
    invoice: signed.invoice,
    reveal: ['description', 'mtokens'],
  });

  const {proof} = signPaidInvoiceProof({
    encoded: unsigned.encoded,
    secret: payerSecret,
  });

  const parsed = parsePaidInvoiceProof({proof});

  strictSame(parsed.description, 'refund for order 7', 'Got description');
  strictSame(parsed.mtokens, '5000', 'Got amount');
  strictSame(parsed.payer_id, keyFor(payerSecret), 'Got refund payer');

  return end();
});
