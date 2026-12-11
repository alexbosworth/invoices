const {createHash} = require('crypto');
const {decodeBigSize} = require('bolt01');

const hexAsBip353Name = require('./hex_as_bip353_name');
const hexAsFeatures = require('./hex_as_features');
const hexAsRecords = require('./hex_as_records');
const hexAsString = require('./hex_as_string');
const hexAsUtf8 = require('./hex_as_utf8');
const nextMarker = require('./next_marker');
const proofRoot = require('./proof_root');
const recordRange = require('./record_range');
const revealable = require('./conf/revealable_fields');
const {safeTokens} = require('./../bolt00');
const stringAsHex = require('./string_as_hex');
const taggedHash = require('./tagged_hash');
const truncatedAsNumber = require('./truncated_as_number');
const types = require('./conf/tlv_types');
const unsignedDetails = require('./unsigned_details');
const verifySignature = require('./verify_signature');

const asDate = sec => new Date(Number(sec) * msPerSec).toISOString();
const asText = n => hexAsUtf8({hex: n.value}).string;
const experimentalStart = BigInt(1e9);
const findRecord = (records, type) => records.find(n => n.type === type);
const hashHexLength = 64;
const hexAsBuffer = hex => Buffer.from(hex, 'hex');
const invoiceRanges = ['invoice', 'offer', 'request'];
const invoiceTag = 'lightninginvoicesignature';
const isEven = type => !(BigInt(type) % BigInt(2));
const isHex = n => !(n.length % 2) && /^[0-9A-F]*$/i.test(n);
const {isSafeInteger} = Number;
const isString = n => typeof n === 'string';
const {keys} = Object;
const lastStandardType = BigInt(239);
const maxDateSeconds = BigInt(8640000000000);
const maxMarker = BigInt(3999999999);
const message = 'payer_proof';
const metadataType = '0';
const msPerSec = 1e3;
const prefix = 'lnp';
const preimageByteLength = 32;
const proofField = 'proof_signature';
const proofRange = 'proof';
const sha256 = hex => createHash('sha256').update(hexAsBuffer(hex)).digest();
const utf8AsHex = utf8 => Buffer.from(utf8, 'utf8').toString('hex');
const {values} = Object;

/** Parse a BOLT 12 paid invoice proof (a BOLT 12 payer proof)

  Either `encoded` or `proof` is required

  The proof is checked to be for an invoice signed by the invoice node, paid
  with the included preimage, and signed by the invoice request payer id

  `revealed` names the invoice fields that the proof reveals

  `other_records` are revealed invoice records without a name, like paths

  `other_proof_records` are unknown proof records, signed by the payer

  {
    [encoded]: <Paid Invoice Proof TLV Stream Hex String>
    [proof]: <BOLT 12 Paid Invoice Proof String>
  }

  @throws
  <Error>

  @returns
  {
    [bip353_name]: <BIP 353 Human Readable Name String>
    [created_at]: <Invoice Creation Date ISO 8601 String>
    [description]: <Offer Description String>
    encoded: <Paid Invoice Proof TLV Stream Hex String>
    features: [{
      bit: <BOLT 09 Feature Bit Number>
      is_required: <Feature Support is Required To Pay Bool>
      type: <Feature Type String>
    }]
    id: <Payment Hash Hex String>
    [issuer]: <Offer Issuer Identifier String>
    [mtokens]: <Invoice Amount Millitokens String>
    node_id: <Invoice Node Public Key Hex String>
    [note]: <Proof Note String>
    other_records: [{
      type: <Invoice Record Type Number String>
      value: <Invoice Record Value Hex String>
    }]
    other_proof_records: [{
      type: <Proof Record Type Number String>
      value: <Proof Record Value Hex String>
    }]
    payer_id: <Payer Public Key Hex String>
    [payer_note]: <Payer Note String>
    preimage: <Payment Preimage Hex String>
    proof: <BOLT 12 Paid Invoice Proof String>
    [quantity]: <Requested Quantity Number>
    revealed: [<Revealed Invoice Field Name String>]
    [safe_tokens]: <Invoice Amount Tokens Rounded Up Number>
    signature: <Invoice Node Id BIP 340 Signature Hex String>
    [tokens]: <Invoice Amount Tokens Rounded Down Number>
  }
*/
module.exports = ({encoded, proof}) => {
  if (!encoded && !proof) {
    throw new Error('ExpectedEncodedProofOrProofToParsePaidInvoiceProof');
  }

  if (!!encoded && !!proof) {
    throw new Error('UnexpectedEncodedProofAndProofToParsePaidInvoiceProof');
  }

  if (!!encoded && (!isString(encoded) || !isHex(encoded))) {
    throw new Error('ExpectedHexEncodedProofToParsePaidInvoiceProof');
  }

  if (!!proof && !isString(proof)) {
    throw new Error('ExpectedProofStringToParsePaidInvoiceProof');
  }

  // A string is decoded to hex, and hex is normalized to lower case
  const decoded = encoded || stringAsHex({prefix, string: proof}).hex;

  const hex = decoded.toLowerCase();

  const {records} = hexAsRecords({hex});

  // The metadata would allow omitted records to be guessed from their hashes
  if (!!findRecord(records, metadataType)) {
    throw new Error('UnexpectedPayerMetadataInPaidInvoiceProof');
  }

  const rangeOf = n => recordRange({type: n.type}).range;

  const isInvoiceRecord = n => invoiceRanges.includes(rangeOf(n));

  if (!records.every(n => isInvoiceRecord(n) || !!rangeOf(n))) {
    throw new Error('UnexpectedRecordTypeOutsidePaidInvoiceProofRanges');
  }

  const knownTypes = []
    .concat(values(types.invoice))
    .concat(values(types.offer))
    .concat(values(types.proof))
    .concat(values(types.request))
    .concat(types.signature);

  // Unknown even records cannot be understood, as BOLT 01 requires
  const isUnknownEven = n => isEven(n.type) && !knownTypes.includes(n.type);

  // Unknown proof records are covered by the payer signature
  const isOtherProofRecord = n => {
    return rangeOf(n) === proofRange && !knownTypes.includes(n.type);
  };

  if (records.some(isUnknownEven)) {
    throw new Error('UnexpectedUnknownEvenRecordTypeInPaidInvoiceProof');
  }

  const payerId = findRecord(records, types.request.payer_id);

  if (!payerId) {
    throw new Error('ExpectedPayerIdInPaidInvoiceProof');
  }

  const paymentHash = findRecord(records, types.invoice.payment_hash);

  if (!paymentHash) {
    throw new Error('ExpectedPaymentHashInPaidInvoiceProof');
  }

  const nodeId = findRecord(records, types.invoice.node_id);

  if (!nodeId) {
    throw new Error('ExpectedInvoiceNodeIdInPaidInvoiceProof');
  }

  const signature = findRecord(records, types.signature);

  if (!signature) {
    throw new Error('ExpectedInvoiceSignatureInPaidInvoiceProof');
  }

  const preimage = findRecord(records, types.proof.preimage);

  if (!preimage) {
    throw new Error('ExpectedPreimageInPaidInvoiceProof');
  }

  const missingHashes = findRecord(records, types.proof.missing_hashes);

  if (!missingHashes) {
    throw new Error('ExpectedMissingHashesInPaidInvoiceProof');
  }

  const leafHashes = findRecord(records, types.proof.leaf_hashes);

  if (!leafHashes) {
    throw new Error('ExpectedLeafHashesInPaidInvoiceProof');
  }

  const proofSignature = findRecord(records, types.proof.signature);

  if (!proofSignature) {
    throw new Error('ExpectedProofSignatureInPaidInvoiceProof');
  }

  if (hexAsBuffer(preimage.value).length !== preimageByteLength) {
    throw new Error('ExpectedPreimageByteLengthInPaidInvoiceProof');
  }

  // The payment preimage shows that the invoice was paid
  if (sha256(preimage.value).toString('hex') !== paymentHash.value) {
    throw new Error('ExpectedPreimageForPaymentHashInPaidInvoiceProof');
  }

  const isHashes = n => !!n.value.length && !(n.value.length % hashHexLength);

  if (!isHashes(missingHashes) || !isHashes(leafHashes)) {
    throw new Error('ExpectedSha256HashesInPaidInvoiceProofHashRecords');
  }

  const asHashes = n => n.value.match(/.{64}/g);

  const omittedRecord = findRecord(records, types.proof.omitted_tlvs);

  const markers = [];

  // Omitted record markers are a sequence of BigSize numbers
  try {
    const value = !omittedRecord ? String() : omittedRecord.value;

    for (let i = Number(); i < value.length;) {
      const marker = decodeBigSize({encoded: value.slice(i)});

      markers.push(BigInt(marker.decoded));

      i += marker.length * 2;
    }
  } catch (err) {
    throw new Error('ExpectedBigSizeNumbersInPaidInvoiceProofOmittedTlvs');
  }

  const invoiceRecords = records.filter(isInvoiceRecord);

  const includedTypes = invoiceRecords.map(n => BigInt(n.type));

  const isIncludedType = n => includedTypes.includes(n);

  const isMarkerType = n => {
    if (n <= lastStandardType) {
      return true;
    }

    return n >= experimentalStart && n <= maxMarker;
  };

  markers.forEach((marker, i) => {
    const previous = !i ? BigInt(Number()) : markers[i - [marker].length];

    if (!marker) {
      throw new Error('UnexpectedZeroInPaidInvoiceProofOmittedTlvs');
    }

    if (marker <= previous) {
      throw new Error('ExpectedAscendingPaidInvoiceProofOmittedTlvs');
    }

    if (!isMarkerType(marker)) {
      throw new Error('ExpectedOmittedTlvsInInvoiceRangesInPaidInvoiceProof');
    }

    if (isIncludedType(marker)) {
      throw new Error('UnexpectedIncludedTypeInPaidInvoiceProofOmittedTlvs');
    }

    const isNext = n => nextMarker({previous: n}).marker === marker;

    // Markers follow an included type or the previous marker
    if (!isNext(previous) && !includedTypes.some(isNext)) {
      throw new Error('ExpectedSequentialPaidInvoiceProofOmittedTlvs');
    }
  });

  const {root} = proofRoot({
    leaf_hashes: asHashes(leafHashes),
    missing_hashes: asHashes(missingHashes),
    omitted_tlvs: markers.map(n => n.toString()),
    records: invoiceRecords,
  });

  const verified = {};

  // The invoice signature is over the invoice Merkle root
  try {
    verified.invoice = verifySignature({
      hash: taggedHash({data: root, tag: utf8AsHex(invoiceTag)}).hash,
      public_key: nodeId.value,
      signature: signature.value,
    });
  } catch (err) {
    throw new Error('ExpectedValidInvoiceSignatureEncodingInPaidInvoiceProof');
  }

  if (!verified.invoice.is_valid) {
    throw new Error('ExpectedValidInvoiceSignatureInPaidInvoiceProof');
  }

  // The proof signature is over all records of the proof
  const {hash} = unsignedDetails({message, records, field: proofField});

  try {
    verified.proof = verifySignature({
      hash,
      public_key: payerId.value,
      signature: proofSignature.value,
    });
  } catch (err) {
    throw new Error('ExpectedValidProofSignatureEncodingInPaidInvoiceProof');
  }

  if (!verified.proof.is_valid) {
    throw new Error('ExpectedValidProofSignatureInPaidInvoiceProof');
  }

  const find = name => findRecord(records, revealable[name]);

  // Records that are always in a proof or have a field name are decoded
  const namedTypes = values(revealable).concat([
    types.invoice.features,
    types.invoice.node_id,
    types.invoice.payment_hash,
    types.request.payer_id,
  ]);

  const features = findRecord(records, types.invoice.features);
  const note = findRecord(records, types.proof.note);

  const fields = {};

  // Revealed invoice records were signed by the invoice node
  try {
    if (!!find('bip353_name')) {
      fields.bip353_name = hexAsBip353Name({
        hex: find('bip353_name').value,
      }).bip353_name;
    }

    if (!!find('created_at')) {
      fields.created_at = BigInt(truncatedAsNumber({
        hex: find('created_at').value,
      }).number);
    }

    if (!!find('description')) {
      fields.description = asText(find('description'));
    }

    fields.features = !features ? [] : hexAsFeatures({
      hex: features.value,
    }).features;

    if (!!find('issuer')) {
      fields.issuer = asText(find('issuer'));
    }

    if (!!find('mtokens')) {
      fields.mtokens = truncatedAsNumber({hex: find('mtokens').value}).number;
    }

    if (!!note) {
      fields.note = asText(note);
    }

    if (!!find('payer_note')) {
      fields.payer_note = asText(find('payer_note'));
    }

    if (!!find('quantity')) {
      fields.quantity = Number(truncatedAsNumber({
        hex: find('quantity').value,
      }).number);
    }
  } catch (err) {
    throw new Error('ExpectedValidRecordEncodingsInPaidInvoiceProof');
  }

  if (fields.created_at > maxDateSeconds) {
    throw new Error('ExpectedCreationDateWithinRangeInPaidInvoiceProof');
  }

  if (!!find('quantity') && !isSafeInteger(fields.quantity)) {
    throw new Error('ExpectedSafeQuantityInPaidInvoiceProof');
  }

  const amounts = !find('mtokens') ? {} : safeTokens({
    mtokens: fields.mtokens,
  });

  return {
    bip353_name: fields.bip353_name,
    created_at: !find('created_at') ? undefined : asDate(fields.created_at),
    description: fields.description,
    encoded: hex,
    features: fields.features,
    id: paymentHash.value,
    issuer: fields.issuer,
    mtokens: fields.mtokens,
    node_id: nodeId.value,
    note: fields.note,
    other_records: invoiceRecords.filter(n => !namedTypes.includes(n.type)),
    other_proof_records: records.filter(isOtherProofRecord),
    payer_id: payerId.value,
    payer_note: fields.payer_note,
    preimage: preimage.value,
    proof: hexAsString({hex, prefix}).string,
    quantity: fields.quantity,
    revealed: keys(revealable).filter(name => !!find(name)),
    safe_tokens: amounts.safe,
    signature: signature.value,
    tokens: amounts.tokens,
  };
};
