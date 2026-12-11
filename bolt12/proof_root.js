const branchHash = require('./branch_hash');
const leafHashes = require('./leaf_hashes');

const branch = (a, b) => branchHash({hashes: [a, b]}).hash;
const {clz32} = Math;
const metadataType = '0';
const sortByType = (a, b) => BigInt(a.type) < BigInt(b.type) ? -1 : 1;
const splitAt = n => 1 << (31 - clz32(n - [n].length));

/** Reconstruct the Merkle root of an invoice from a BOLT 12 payer proof

  The invoice metadata record is always omitted and comes before the other
  omitted records, which are represented by their marker numbers

  {
    leaf_hashes: [<Included Record Nonce Hash Hex String>]
    missing_hashes: [<Omitted Branch Hash Hex String>]
    omitted_tlvs: [<Omitted Record Marker Number String>]
    records: [{
      type: <Included Invoice Record Type Number String>
      value: <Included Invoice Record Value Hex String>
    }]
  }

  @throws
  <Error>

  @returns
  {
    root: <Invoice Merkle Root Hash Hex String>
  }
*/
module.exports = args => {
  if (args.leaf_hashes.length !== args.records.length) {
    throw new Error('ExpectedLeafHashForEachIncludedRecordInPaidInvoiceProof');
  }

  const included = args.records.map((record, i) => {
    // The first record is unknown so nonce hashes are supplied in the proof
    const {leaf} = leafHashes({record, first: String()});

    return {hash: branch(leaf, args.leaf_hashes[i]), type: record.type};
  });

  const omitted = [metadataType].concat(args.omitted_tlvs).map(type => {
    return {type, is_omitted: true};
  });

  const leaves = [].concat(omitted).concat(included).sort(sortByType);

  const missing = args.missing_hashes.slice();

  // Rebuild the tree, taking the hash of each branch with one side omitted
  const build = nodes => {
    if (nodes.length === [nodes].length) {
      return nodes[Number()];
    }

    const left = build(nodes.slice(Number(), splitAt(nodes.length)));
    const right = build(nodes.slice(splitAt(nodes.length)));

    if (!!left.is_omitted && !!right.is_omitted) {
      return {is_omitted: true};
    }

    if (!left.is_omitted && !right.is_omitted) {
      return {hash: branch(left.hash, right.hash)};
    }

    if (!missing.length) {
      throw new Error('ExpectedMoreMissingHashesInPaidInvoiceProof');
    }

    const [hash] = missing.splice(Number(), [missing].length);

    return {hash: branch(left.hash || hash, right.hash || hash)};
  };

  const {hash} = build(leaves);

  if (!!missing.length) {
    throw new Error('UnexpectedAdditionalMissingHashesInPaidInvoiceProof');
  }

  return {root: hash};
};
