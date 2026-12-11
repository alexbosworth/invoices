const {createHash} = require('crypto');
const {encodeBigSize} = require('bolt01');
const {encodeTlvStream} = require('bolt01');

const hexAsRecords = require('./hex_as_records');
const parseInvoice = require('./parse_invoice');
const proofHashes = require('./proof_hashes');
const recordRange = require('./record_range');
const revealable = require('./conf/revealable_fields');
const {textValidity} = require('./../bolt00');
const types = require('./conf/tlv_types');
const unsignedDetails = require('./unsigned_details');

const field = 'proof_signature';
const hexAsBuffer = hex => Buffer.from(hex, 'hex');
const {isArray} = Array;
const isHex = n => !(n.length % 2) && /^[0-9A-F]*$/i.test(n);
const isSignatureType = type => recordRange({type}).range === 'signature';
const isString = n => typeof n === 'string';
const isText = n => textValidity({text: n}).is_writable;
const {keys} = Object;
const maxByteLength = 32768;
const message = 'payer_proof';
const preimageByteLength = 32;
const proofSignatureByteLength = 66;
const sha256 = hex => createHash('sha256').update(hexAsBuffer(hex)).digest();
const sortByType = (a, b) => BigInt(a.type) < BigInt(b.type) ? -1 : 1;
const utf8AsHex = utf8 => Buffer.from(utf8, 'utf8').toString('hex');

/** Create a BOLT 12 paid invoice proof (a BOLT 12 payer proof)

  Either `encoded` or `invoice` is required

  The proof always reveals the payer id, payment hash, invoice node id and
  invoice features. Other invoice fields are hidden unless named in `reveal`:
  bip353_name, created_at, description, issuer, mtokens, payer_note, quantity

  The proof needs a signature by the `payer_id` key of the invoice request:
  sign `hash` directly with a BIP 340 signature or sign `root` with `tag` as
  the tagged hash tag, then use `signPaidInvoiceProof`.

  {
    [encoded]: <Invoice TLV Stream Hex String>
    [invoice]: <BOLT 12 Invoice String>
    [note]: <Proof Note String>
    preimage: <Payment Preimage Hex String>
    [reveal]: [<Invoice Field Name String>]
  }

  @throws
  <Error>

  @returns
  {
    encoded: <Unsigned Paid Invoice Proof TLV Stream Hex String>
    hash: <Tagged Merkle Root Hash To Sign Hex String>
    revealed: [<Revealed Invoice Field Name String>]
    root: <Merkle Root Hash Hex String>
    tag: <Signature Tag String>
  }
*/
module.exports = args => {
  if (args.note !== undefined && !isString(args.note)) {
    throw new Error('ExpectedNoteStringToCreatePaidInvoiceProof');
  }

  if (args.note !== undefined && !isText(args.note)) {
    throw new Error('ExpectedValidUtf8NoteToCreatePaidInvoiceProof');
  }

  if (!isString(args.preimage) || !isHex(args.preimage)) {
    throw new Error('ExpectedHexEncodedPreimageToCreatePaidInvoiceProof');
  }

  if (hexAsBuffer(args.preimage).length !== preimageByteLength) {
    throw new Error('ExpectedPreimageByteLengthToCreatePaidInvoiceProof');
  }

  if (args.reveal !== undefined && !isArray(args.reveal)) {
    throw new Error('ExpectedArrayOfFieldNamesToRevealInPaidInvoiceProof');
  }

  const reveal = args.reveal || [];

  if (!reveal.every(name => keys(revealable).includes(name))) {
    throw new Error('ExpectedKnownFieldNamesToRevealInPaidInvoiceProof');
  }

  // Confirm that the invoice is a valid signed invoice
  const invoice = parseInvoice({encoded: args.encoded, invoice: args.invoice});

  // The preimage shows that the invoice was paid
  if (sha256(args.preimage).toString('hex') !== invoice.id) {
    throw new Error('ExpectedPaymentPreimageToCreatePaidInvoiceProof');
  }

  const {records} = hexAsRecords({hex: invoice.encoded});

  const revealTypes = reveal.map(name => revealable[name]);

  // A field to reveal has to be in the invoice
  if (!revealTypes.every(type => records.some(n => n.type === type))) {
    throw new Error('ExpectedInvoiceFieldsToRevealInPaidInvoiceProof');
  }

  // These records are always revealed, the proof cannot be checked without
  const required = [
    types.invoice.features,
    types.invoice.node_id,
    types.invoice.payment_hash,
    types.request.payer_id,
  ];

  const included = required.concat(revealTypes);

  // Signature records are not part of the invoice Merkle tree
  const unsigned = records.filter(n => !isSignatureType(n.type));

  const hashes = proofHashes({included, records: unsigned});

  const signature = records.find(n => n.type === types.signature);

  const omitted = hashes.omitted_tlvs.map(number => {
    return encodeBigSize({number}).encoded;
  });

  // Invoice paths are never revealed so there are always omitted records
  const proofRecords = [
    {type: types.proof.preimage, value: args.preimage.toLowerCase()},
    {type: types.proof.omitted_tlvs, value: omitted.join('')},
    {type: types.proof.missing_hashes, value: hashes.missing_hashes.join('')},
    {type: types.proof.leaf_hashes, value: hashes.leaf_hashes.join('')},
  ];

  if (args.note !== undefined) {
    proofRecords.push({type: types.proof.note, value: utf8AsHex(args.note)});
  }

  const proof = unsigned
    .filter(n => included.includes(n.type))
    .concat(signature)
    .concat(proofRecords)
    .sort(sortByType);

  const encoded = encodeTlvStream({records: proof}).encoded.toLowerCase();

  // The signature record adds a type byte, a length byte and the signature
  const signedByteLength = encoded.length / 2 + proofSignatureByteLength;

  // A proof is a TLV stream, limited to the size of an onion message
  if (signedByteLength > maxByteLength) {
    throw new Error('ExpectedProofWithinMaxSizeToCreatePaidInvoiceProof');
  }

  const details = unsignedDetails({field, message, records: proof});

  return {
    encoded,
    hash: details.hash,
    revealed: keys(revealable).filter(name => reveal.includes(name)),
    root: details.root,
    tag: details.tag,
  };
};
