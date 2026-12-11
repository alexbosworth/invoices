const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const branchHash = require('./../../bolt12/branch_hash');
const hexAsRecords = require('./../../bolt12/hex_as_records');
const leafHashes = require('./../../bolt12/leaf_hashes');
const merkleRoot = require('./../../bolt12/merkle_root');
const {parseInvoiceRequest} = require('./../../');
const unsignedDetails = require('./../../bolt12/unsigned_details');
const vectors = require('./vectors/signatures.json');
const verifySignature = require('./../../bolt12/verify_signature');

const {entries} = Object;
const hashHexLength = 64;
const leafKey = /^H\(`LnLeaf`,([0-9a-f]+)\)$/;
const branchKey = /^H\(`LnBranch`,([0-9a-f]+)\)$/;

// The expected value of the first key matching a pattern
const find = (obj, pattern) => entries(obj).find(([k]) => pattern.test(k));

vectors.forEach(vector => {
  // Each leaf lists the encoded record, its leaf, nonce and paired hashes
  const leaves = vector.leaves.map(leaf => {
    const [key, hash] = find(leaf, leafKey);

    const [record] = hexAsRecords({hex: key.match(leafKey)[1]}).records;

    return {
      record,
      leaf: hash,
      nonce: find(leaf, /^H\(`LnNonce`/)[1],
      paired: find(leaf, /^H\(`LnBranch`,leaf\+nonce\)$/)[1],
    };
  });

  test(`Signature vector leaves: ${vector.comment}`, (t, end) => {
    leaves.forEach(({leaf, nonce, paired, record}) => {
      const hashes = leafHashes({record, first: vector['first-tlv']});

      strictSame(hashes, {leaf, nonce}, 'Got leaf and nonce hashes');

      const {hash} = branchHash({hashes: [leaf, nonce]});

      strictSame(hash, paired, 'Got leaf and nonce branch hash');
    });

    return end();
  });

  test(`Signature vector branches: ${vector.comment}`, (t, end) => {
    vector.branches.forEach(branch => {
      const [key, expected] = find(branch, branchKey);

      const children = key.match(branchKey)[1];

      const {hash} = branchHash({
        hashes: [
          children.slice(Number(), hashHexLength),
          children.slice(hashHexLength),
        ],
      });

      strictSame(hash, expected, `Got branch hash: ${branch.desc}`);
    });

    return end();
  });

  test(`Signature vector Merkle root: ${vector.comment}`, (t, end) => {
    const records = leaves.map(n => n.record);

    strictSame(merkleRoot({records}).root, vector.merkle, 'Got Merkle root');

    return end();
  });

  // Only the invoice request vector has a signature
  if (!vector.signature) {
    return;
  }

  test(`Signature vector signature: ${vector.comment}`, (t, end) => {
    const request = parseInvoiceRequest({request: vector.bolt12});

    const {records} = hexAsRecords({hex: request.encoded});

    const details = unsignedDetails({records, message: vector.tlv});

    strictSame(details.tag, vector.signature_tag, 'Got signature tag');
    strictSame(details.root, vector.merkle, 'Got signed Merkle root');
    strictSame(details.hash, vector['H(signature_tag,merkle)'], 'Got hash');

    const verified = verifySignature({
      hash: details.hash,
      public_key: request.payer_id,
      signature: vector.signature,
    });

    strictSame(verified.is_valid, true, 'Signature is valid');
    strictSame(request.signature, vector.signature, 'Got request signature');

    return end();
  });
});
