const {encodeTlvRecord} = require('bolt01');

const branchHash = require('./branch_hash');
const leafHashes = require('./leaf_hashes');
const nextMarker = require('./next_marker');

const branch = (a, b) => branchHash({hashes: [a, b]}).hash;
const {clz32} = Math;
const metadataType = '0';
const splitAt = n => 1 << (31 - clz32(n - [n].length));

/** Derive the hashes that let a BOLT 12 payer proof omit invoice records

  Each omitted record is replaced by a marker number that keeps its place in
  the order of records without revealing its type

  The hashes of omitted branches are listed in post-order, depth first and
  smallest to largest type

  {
    included: [<Included Record Type Number String>]
    records: [{
      type: <Unsigned Invoice Record Type Number String>
      value: <Unsigned Invoice Record Value Hex String>
    }]
  }

  @throws
  <Error>

  @returns
  {
    leaf_hashes: [<Included Record Nonce Hash Hex String>]
    missing_hashes: [<Omitted Branch Hash Hex String>]
    omitted_tlvs: [<Omitted Record Marker Number String>]
  }
*/
module.exports = ({included, records}) => {
  const isIncluded = record => included.includes(record.type);

  // The nonce tag commits to the numerically first record in the stream
  const first = encodeTlvRecord(records[Number()]).encoded;

  const leaves = records.map(record => {
    const {leaf, nonce} = leafHashes({first, record});

    return {nonce, hash: branch(leaf, nonce), is_omitted: !isIncluded(record)};
  });

  const missing = [];

  // Build the tree with the deepest branches on the lowest order leaves
  const build = nodes => {
    if (nodes.length === [nodes].length) {
      return nodes[Number()];
    }

    const left = build(nodes.slice(Number(), splitAt(nodes.length)));
    const right = build(nodes.slice(splitAt(nodes.length)));

    // A branch with only one side omitted needs the omitted side's hash
    if (left.is_omitted !== right.is_omitted) {
      missing.push(left.is_omitted ? left.hash : right.hash);
    }

    return {
      hash: branch(left.hash, right.hash),
      is_omitted: left.is_omitted && right.is_omitted,
    };
  };

  build(leaves);

  // Markers follow the previous included type or the previous marker
  const {markers} = records.reduce((sum, record) => {
    if (record.type === metadataType) {
      return sum;
    }

    if (isIncluded(record)) {
      return {markers: sum.markers, previous: BigInt(record.type)};
    }

    const {marker} = nextMarker({previous: sum.previous});

    return {markers: sum.markers.concat(marker), previous: marker};
  },
  {markers: [], previous: BigInt(Number())});

  return {
    leaf_hashes: leaves.filter(n => !n.is_omitted).map(n => n.nonce),
    missing_hashes: missing,
    omitted_tlvs: markers.map(n => n.toString()),
  };
};
