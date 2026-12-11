const {encodeTlvStream} = require('bolt01');

const hexAsRecords = require('./hex_as_records');
const parsePaidInvoiceProof = require('./parse_paid_invoice_proof');
const signHash = require('./sign_hash');
const types = require('./conf/tlv_types');
const unsignedDetails = require('./unsigned_details');
const verifySignature = require('./verify_signature');

const field = 'proof_signature';
const isHex = n => !(n.length % 2) && /^[0-9A-F]*$/i.test(n);
const isString = n => typeof n === 'string';
const message = 'payer_proof';
const sortByType = (a, b) => BigInt(a.type) < BigInt(b.type) ? -1 : 1;

/** Sign a BOLT 12 paid invoice proof

  Either a `secret` key to sign with or a `signature` is required

  The `signature` is a BIP 340 signature by the `payer_id` key over the `hash`
  from the unsigned proof, such as from `signBytes` with the proof `root` as
  the preimage, the proof `tag` as the tag, and `schnorr` as the type.

  {
    encoded: <Unsigned Paid Invoice Proof TLV Stream Hex String>
    [secret]: <Payer Id Private Key Hex String>
    [signature]: <Payer Id BIP 340 Signature Hex String>
  }

  @throws
  <Error>

  @returns
  {
    encoded: <Signed Paid Invoice Proof TLV Stream Hex String>
    proof: <BOLT 12 Paid Invoice Proof String>
  }
*/
module.exports = ({encoded, secret, signature}) => {
  if (!encoded || !isString(encoded) || !isHex(encoded)) {
    throw new Error('ExpectedHexEncodedUnsignedPaidInvoiceProofToSign');
  }

  if (!secret && !signature) {
    throw new Error('ExpectedSecretKeyOrSignatureToSignPaidInvoiceProof');
  }

  if (!!secret && !!signature) {
    throw new Error('UnexpectedSecretKeyAndSignatureToSignPaidInvoiceProof');
  }

  const {records} = hexAsRecords({hex: encoded});

  if (records.some(n => n.type === types.proof.signature)) {
    throw new Error('UnexpectedProofSignatureInUnsignedPaidInvoiceProof');
  }

  const payerId = records.find(n => n.type === types.request.payer_id);

  if (!payerId) {
    throw new Error('ExpectedPayerIdInUnsignedPaidInvoiceProofToSign');
  }

  const {hash} = unsignedDetails({field, message, records});

  const signed = !secret ? {signature} : signHash({hash, secret});

  // A secret key must correspond to the payer id
  if (!!secret && signed.public_key !== payerId.value) {
    throw new Error('ExpectedSecretKeyForPayerIdToSignPaidInvoiceProof');
  }

  const verified = {};

  try {
    verified.signature = verifySignature({
      hash,
      public_key: payerId.value,
      signature: signed.signature,
    });
  } catch (err) {
    throw new Error('ExpectedValidSignatureEncodingToSignPaidInvoiceProof');
  }

  if (!verified.signature.is_valid) {
    throw new Error('ExpectedValidSignatureForPayerIdToSignPaidInvoiceProof');
  }

  const proofSignature = {
    type: types.proof.signature,
    value: signed.signature.toLowerCase(),
  };

  const signedStream = encodeTlvStream({
    records: records.concat(proofSignature).sort(sortByType),
  });

  // Confirm that the signed proof is a valid paid invoice proof
  const parsed = parsePaidInvoiceProof({encoded: signedStream.encoded});

  return {encoded: parsed.encoded, proof: parsed.proof};
};
