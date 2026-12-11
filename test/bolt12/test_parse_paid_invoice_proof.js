const {createHash} = require('crypto');
const {encodeBigSize} = require('bolt01');
const {encodeTlvStream} = require('bolt01');

const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');
const {throws} = require('node:assert').strict;

const hexAsRecords = require('./../../bolt12/hex_as_records');
const {parsePaidInvoiceProof} = require('./../../');
const proofHashes = require('./../../bolt12/proof_hashes');
const proofVectors = require('./vectors/payer_proofs.json');
const signHash = require('./../../bolt12/sign_hash');
const unsignedDetails = require('./../../bolt12/unsigned_details');

const {keys} = proofVectors;
const preimage = '01'.repeat(32);
const sha256 = hex => createHash('sha256').update(Buffer.from(hex, 'hex'));
const sortByType = (a, b) => BigInt(a.type) < BigInt(b.type) ? -1 : 1;
const stream = records => encodeTlvStream({records}).encoded;
const tooLate = '07dba8218001';
const utf8AsHex = utf8 => Buffer.from(utf8, 'utf8').toString('hex');
const [vector] = proofVectors.valid_vectors;

// Sign an invoice with the given records and prove it, including all records
const makeProof = ({extra, omit, payerId, proofExtra}) => {
  const invoice = [
    {type: '0', value: '00'.repeat(16)},
    {type: '88', value: payerId || keys.invreq_payer_id.pubkey},
    {type: '168', value: sha256(preimage).digest('hex')},
    {type: '176', value: keys.invoice_node_id.pubkey},
  ];

  const records = invoice.concat(extra || []).sort(sortByType);

  const signed = signHash({
    hash: unsignedDetails({records, message: 'invoice'}).hash,
    secret: keys.invoice_node_id.secret,
  });

  const included = records
    .map(n => n.type)
    .filter(n => n !== '0' && !(omit || []).includes(n));

  const hashes = proofHashes({included, records});

  const markers = hashes.omitted_tlvs.map(number => {
    return encodeBigSize({number}).encoded;
  });

  const proof = records.filter(n => included.includes(n.type)).concat([
    {type: '240', value: signed.signature},
    {type: '1001', value: preimage},
    {type: '1002', value: markers.join('')},
    {type: '1003', value: hashes.missing_hashes.join('')},
    {type: '1004', value: hashes.leaf_hashes.join('')},
  ])
    .concat(proofExtra || []);

  const {hash} = unsignedDetails({
    field: 'proof_signature',
    message: 'payer_proof',
    records: proof,
  });

  // An invalid payer id cannot sign, so use a placeholder signature
  const proofSignature = !!payerId ? '00'.repeat(64) : signHash({
    hash,
    secret: keys.invreq_payer_id.secret,
  }).signature;

  const signedProof = proof.concat({type: '241', value: proofSignature});

  return encodeTlvStream({records: signedProof.sort(sortByType)}).encoded;
};

// Replace a record in the full disclosure proof vector
const withRecord = (type, value) => {
  const {encoded} = parsePaidInvoiceProof({proof: vector.result.bech32});

  const {records} = hexAsRecords({hex: encoded});

  const updated = records.filter(n => n.type !== type).concat({type, value});

  return encodeTlvStream({records: updated.sort(sortByType)}).encoded;
};

const errors = {
  contains_invreq_metadata: 'UnexpectedPayerMetadataInPaidInvoiceProof',
  missing_invoice_node_id: 'ExpectedInvoiceNodeIdInPaidInvoiceProof',
  missing_invoice_payment_hash: 'ExpectedPaymentHashInPaidInvoiceProof',
  missing_invreq_payer_id: 'ExpectedPayerIdInPaidInvoiceProof',
  missing_proof_leaf_hashes: 'ExpectedLeafHashesInPaidInvoiceProof',
  missing_proof_missing_hashes: 'ExpectedMissingHashesInPaidInvoiceProof',
  missing_proof_preimage: 'ExpectedPreimageInPaidInvoiceProof',
  missing_proof_signature: 'ExpectedProofSignatureInPaidInvoiceProof',
  missing_signature: 'ExpectedInvoiceSignatureInPaidInvoiceProof',
  proof_leaf_hashes_too_few: 'ExpectedLeafHashForEachIncludedRecordInPaidInvoiceProof',
  proof_leaf_hashes_too_many: 'ExpectedLeafHashForEachIncludedRecordInPaidInvoiceProof',
  proof_missing_hashes_too_few: 'ExpectedMoreMissingHashesInPaidInvoiceProof',
  proof_missing_hashes_too_many: 'UnexpectedAdditionalMissingHashesInPaidInvoiceProof',
  proof_omitted_tlvs_contains_high_field: 'ExpectedOmittedTlvsInInvoiceRangesInPaidInvoiceProof',
  proof_omitted_tlvs_contains_included_tlv_field: 'UnexpectedIncludedTypeInPaidInvoiceProofOmittedTlvs',
  proof_omitted_tlvs_contains_proof_field: 'ExpectedOmittedTlvsInInvoiceRangesInPaidInvoiceProof',
  proof_omitted_tlvs_contains_signature_field: 'ExpectedOmittedTlvsInInvoiceRangesInPaidInvoiceProof',
  proof_omitted_tlvs_contains_zero: 'UnexpectedZeroInPaidInvoiceProofOmittedTlvs',
  proof_omitted_tlvs_not_ascending: 'ExpectedAscendingPaidInvoiceProofOmittedTlvs',
  proof_omitted_tlvs_not_sequential: 'ExpectedSequentialPaidInvoiceProofOmittedTlvs',
  wrong_invoice_signature: 'ExpectedValidInvoiceSignatureInPaidInvoiceProof',
  wrong_proof_preimage: 'ExpectedPreimageForPaymentHashInPaidInvoiceProof',
  wrong_proof_signature: 'ExpectedValidProofSignatureInPaidInvoiceProof',
};

// Expected details for the payer proof test vectors
const expected = {
  empty_proof_omitted_tlvs_explicit: {
    created_at: '2024-12-06T04:11:52.000Z',
    mtokens: '1000',
    revealed: ['created_at', 'mtokens'],
    safe_tokens: 1,
    tokens: 1,
  },
  full_disclosure: {
    created_at: '2024-12-06T04:11:52.000Z',
    features: [{bit: 99, is_required: false, type: undefined}],
    mtokens: '1000',
    revealed: ['created_at', 'mtokens'],
    safe_tokens: 1,
    tokens: 1,
  },
  left_subtree_omitted: {
    mtokens: '1000',
    revealed: ['mtokens'],
    safe_tokens: 1,
    tokens: 1,
  },
  minimal_disclosure: {},
  with_note: {note: 'test note'},
};

const tests = [
  {
    args: {},
    description: 'An encoded proof or a proof is required',
    error: 'ExpectedEncodedProofOrProofToParsePaidInvoiceProof',
  },
  {
    args: {encoded: '00', proof: 'lnp1'},
    description: 'Only one of encoded or proof is allowed',
    error: 'UnexpectedEncodedProofAndProofToParsePaidInvoiceProof',
  },
  {
    args: {encoded: 'z'},
    description: 'An encoded proof is hex',
    error: 'ExpectedHexEncodedProofToParsePaidInvoiceProof',
  },
  {
    args: {proof: 1},
    description: 'A proof is a string',
    error: 'ExpectedProofStringToParsePaidInvoiceProof',
  },
  {
    args: {proof: 'lni1qqqq'},
    description: 'A proof has the payer proof prefix',
    error: 'UnexpectedPrefixInBolt12String',
  },
  {
    args: {encoded: stream([{type: '4000000001', value: '00'}])},
    description: 'Records outside of payer proof ranges are rejected',
    error: 'UnexpectedRecordTypeOutsidePaidInvoiceProofRanges',
  },
  {
    args: {encoded: stream([{type: '242', value: '00'}])},
    description: 'Unknown even signature records are rejected',
    error: 'UnexpectedUnknownEvenRecordTypeInPaidInvoiceProof',
  },
  {
    args: {encoded: stream([{type: '1006', value: '00'}])},
    description: 'Unknown even proof records are rejected',
    error: 'UnexpectedUnknownEvenRecordTypeInPaidInvoiceProof',
  },
  {
    args: {encoded: withRecord('243', '00')},
    description: 'Unknown odd signature records are ignored',
    expected: {
      bip353_name: undefined,
      description: undefined,
      issuer: undefined,
      payer_note: undefined,
      quantity: undefined,
      revealed: ['created_at', 'mtokens'],
    },
  },
  {
    args: {
      encoded: makeProof({
        extra: [
          {type: '239', value: '00'},
          {type: '3000000001', value: '00'},
        ],
        omit: ['3000000001'],
      }),
    },
    description: 'A marker after an included type 239 is experimental',
    expected: {
      bip353_name: undefined,
      description: undefined,
      issuer: undefined,
      payer_note: undefined,
      quantity: undefined,
      revealed: [],
    },
  },
  {
    args: {encoded: makeProof({extra: [{type: '50', value: '01'}]})},
    description: 'Unknown even invoice records are rejected',
    error: 'UnexpectedUnknownEvenRecordTypeInPaidInvoiceProof',
  },
  {
    args: {encoded: makeProof({extra: [{type: '3000000002', value: '01'}]})},
    description: 'Unknown even experimental invoice records are rejected',
    error: 'UnexpectedUnknownEvenRecordTypeInPaidInvoiceProof',
  },
  {
    args: {encoded: withRecord('1001', '01'.repeat(31))},
    description: 'A preimage is 32 bytes',
    error: 'ExpectedPreimageByteLengthInPaidInvoiceProof',
  },
  {
    args: {encoded: withRecord('1003', '00')},
    description: 'Missing hashes are 32 byte hashes',
    error: 'ExpectedSha256HashesInPaidInvoiceProofHashRecords',
  },
  {
    args: {encoded: withRecord('1004', String())},
    description: 'Leaf hashes are 32 byte hashes',
    error: 'ExpectedSha256HashesInPaidInvoiceProofHashRecords',
  },
  {
    args: {encoded: withRecord('1002', 'fd')},
    description: 'Omitted records are BigSize numbers',
    error: 'ExpectedBigSizeNumbersInPaidInvoiceProofOmittedTlvs',
  },
  {
    args: {encoded: withRecord('176', `05${'00'.repeat(32)}`)},
    description: 'An invoice node id is a public key',
    error: 'ExpectedValidInvoiceSignatureEncodingInPaidInvoiceProof',
  },
  {
    args: {encoded: makeProof({payerId: `05${'00'.repeat(32)}`})},
    description: 'A payer id is a public key',
    error: 'ExpectedValidProofSignatureEncodingInPaidInvoiceProof',
  },
  {
    args: {encoded: makeProof({extra: [{type: '10', value: 'ff'}]})},
    description: 'Included text is valid UTF-8',
    error: 'ExpectedValidRecordEncodingsInPaidInvoiceProof',
  },
  {
    args: {encoded: makeProof({extra: [{type: '164', value: tooLate}]})},
    description: 'An invoice creation date is a date',
    error: 'ExpectedCreationDateWithinRangeInPaidInvoiceProof',
  },
  {
    args: {encoded: makeProof({extra: [{type: '86', value: '20000000000000'}]})},
    description: 'A quantity is a safe integer',
    error: 'ExpectedSafeQuantityInPaidInvoiceProof',
  },
  {
    args: {encoded: makeProof({extra: [{type: '170', value: '0001'}]})},
    description: 'An invoice amount is minimally encoded',
    error: 'ExpectedValidRecordEncodingsInPaidInvoiceProof',
  },
  {
    args: {
      encoded: makeProof({
        extra: [
          {type: '10', value: utf8AsHex('description')},
          {type: '18', value: utf8AsHex('issuer')},
          {type: '86', value: '02'},
          {type: '89', value: utf8AsHex('payer note')},
          {type: '91', value: '03626f62076578616d706c65'},
        ],
      }),
    },
    description: 'Revealed fields are returned',
    expected: {
      bip353_name: 'bob@example',
      description: 'description',
      issuer: 'issuer',
      payer_note: 'payer note',
      quantity: 2,
      revealed: [
        'bip353_name',
        'description',
        'issuer',
        'payer_note',
        'quantity',
      ],
    },
  },
];

proofVectors.invalid_vectors.forEach(({bech32, reason}) => {
  return tests.push({
    args: {proof: bech32},
    description: `Invalid payer proof vector is rejected: ${reason}`,
    error: errors[reason],
  });
});

// Fields with a name or that are always in a proof are not other records
const named = ['10', '18', '86', '88', '89', '91', '164', '168', '170', '174',
  '176'];

proofVectors.valid_vectors.forEach(({input, name, result, working}) => {
  const others = input.invoice_fields
    .filter(n => !!n.included && !named.includes(n.type.toString()))
    .map(n => ({type: n.type.toString(), value: n.hex}));

  return tests.push({
    args: {proof: result.bech32},
    description: `Payer proof vector is parsed: ${name}`,
    expected: {
      bip353_name: undefined,
      created_at: undefined,
      description: undefined,
      encoded: undefined,
      features: [],
      id: '72cd6e8422c407fb6d098690f1130b7ded7ec2f7f5e1d30bd9d521f015363793',
      issuer: undefined,
      mtokens: undefined,
      node_id: keys.invoice_node_id.pubkey,
      note: undefined,
      other_proof_records: [],
      other_records: others,
      payer_id: keys.invreq_payer_id.pubkey,
      payer_note: undefined,
      preimage: input.preimage,
      proof: result.bech32,
      quantity: undefined,
      revealed: [],
      safe_tokens: undefined,
      signature: working.invoice_signature,
      tokens: undefined,
      ...expected[name],
    },
  });
});

test('Unknown odd invoice records are other records', (t, end) => {
  const encoded = makeProof({extra: [{type: '51', value: '01'}]});

  const proof = parsePaidInvoiceProof({encoded});

  strictSame(proof.other_records, [{type: '51', value: '01'}], 'Got record');

  return end();
});

test('Revealed records without a name are other records', (t, end) => {
  const fullDisclosure = proofVectors.valid_vectors.find(n => {
    return n.name === 'full_disclosure';
  });

  const proof = parsePaidInvoiceProof({proof: fullDisclosure.result.bech32});

  strictSame(
    proof.other_records.map(n => n.type),
    ['22', '82', '160', '162', '3000000001'],
    'Got issuer id, request amount, paths, pay info and experimental record'
  );

  return end();
});

tests.forEach(({args, description, error, expected}) => {
  return test(description, (t, end) => {
    if (!!error) {
      throws(() => parsePaidInvoiceProof(args), new Error(error), 'Got error');

      return end();
    }

    const parsed = parsePaidInvoiceProof(args);

    // The encoded proof is checked by encoding it as a proof string
    if (!!args.proof) {
      strictSame({...parsed, encoded: undefined}, expected, 'Got details');
    } else {
      strictSame(
        {
          bip353_name: parsed.bip353_name,
          description: parsed.description,
          issuer: parsed.issuer,
          payer_note: parsed.payer_note,
          quantity: parsed.quantity,
          revealed: parsed.revealed,
        },
        expected,
        'Got expected revealed fields'
      );
    }

    return end();
  });
});

// Parse a proof made by makeProof
const parse = args => parsePaidInvoiceProof({encoded: makeProof(args)});

test('Unknown odd proof records are other proof records', (t, end) => {
  const proof = parse({proofExtra: [{type: '1007', value: 'ab'}]});

  strictSame(proof.other_proof_records, [{type: '1007', value: 'ab'}], 'Got');
  strictSame(proof.other_records, [], 'Got no other invoice records');

  return end();
});

test('A note with invalid UTF-8 is rejected', (t, end) => {
  throws(
    () => parse({proofExtra: [{type: '1005', value: 'ff'}]}),
    new Error('ExpectedValidRecordEncodingsInPaidInvoiceProof'),
    'Got expected error'
  );

  return end();
});

test('Notes are returned as written', (t, end) => {
  const control = parse({proofExtra: [{type: '1005', value: '610062'}]});
  const empty = parse({proofExtra: [{type: '1005', value: ''}]});

  // Disallowed characters are not a reason to fail a parse
  strictSame(control.note, 'a\u0000b', 'Got note with a control character');
  strictSame(empty.note, '', 'Got empty note');

  return end();
});

test('Revealed zero values are returned', (t, end) => {
  const proof = parse({
    extra: [
      {type: '86', value: ''},
      {type: '164', value: ''},
      {type: '170', value: ''},
    ],
  });

  strictSame(proof.created_at, '1970-01-01T00:00:00.000Z', 'Got epoch date');
  strictSame(proof.mtokens, '0', 'Got zero amount');
  strictSame(proof.quantity, 0, 'Got zero quantity');
  strictSame(proof.safe_tokens, 0, 'Got zero safe tokens');
  strictSame(proof.tokens, 0, 'Got zero tokens');
  strictSame(proof.revealed, ['created_at', 'mtokens', 'quantity'], 'Got');

  return end();
});

test('Proof strings are parsed in their allowed forms', (t, end) => {
  const {bech32} = proofVectors.valid_vectors.find(n => !!n.input.note).result;

  const split = `${bech32.slice(0, 40)}+\n  ${bech32.slice(40)}`;

  const upper = parsePaidInvoiceProof({proof: bech32.toUpperCase()});

  strictSame(upper.note, 'test note', 'Upper case proof is parsed');
  strictSame(upper.proof, bech32, 'Proof is returned in lower case');

  const joined = parsePaidInvoiceProof({proof: split});

  strictSame(joined.proof, bech32, 'Proof split with + is parsed');

  throws(
    () => parsePaidInvoiceProof({proof: `L${bech32.slice(1)}`}),
    new Error('ExpectedConsistentCaseInBolt12String'),
    'Mixed case proof is rejected'
  );

  return end();
});
