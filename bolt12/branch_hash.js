const taggedHash = require('./tagged_hash');

const branchTag = Buffer.from('LnBranch', 'utf8').toString('hex');
const bufferAsHex = buffer => buffer.toString('hex');
const {compare} = Buffer;
const {concat} = Buffer;
const hexAsBuffer = hex => Buffer.from(hex, 'hex');

/** Hash two BOLT 12 Merkle tree nodes into their parent branch node

  {
    hashes: [<Child Node Hash Hex String>]
  }

  @throws
  <Error>

  @returns
  {
    hash: <Branch Node Hash Hex String>
  }
*/
module.exports = ({hashes}) => {
  // The lesser hash goes before the greater hash when hashing a branch
  const [lesser, greater] = hashes.map(hexAsBuffer).sort(compare);

  return taggedHash({
    data: bufferAsHex(concat([lesser, greater])),
    tag: branchTag,
  });
};
