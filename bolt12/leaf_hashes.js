const {encodeBigSize} = require('bolt01');
const {encodeTlvRecord} = require('bolt01');

const taggedHash = require('./tagged_hash');

const leafTag = Buffer.from('LnLeaf', 'utf8').toString('hex');
const nonceTag = Buffer.from('LnNonce', 'utf8').toString('hex');

/** Derive the BOLT 12 Merkle tree leaf and nonce hashes for a record

  {
    first: <Numerically First Record In Stream TLV Hex String>
    record: {
      type: <Record Type Number String>
      value: <Record Value Hex String>
    }
  }

  @throws
  <Error>

  @returns
  {
    leaf: <Record Leaf Hash Hex String>
    nonce: <Record Nonce Hash Hex String>
  }
*/
module.exports = ({first, record}) => {
  const {encoded} = encodeTlvRecord({type: record.type, value: record.value});

  // The nonce tag commits to the numerically first record in the stream
  const nonce = taggedHash({
    data: encodeBigSize({number: record.type}).encoded,
    tag: `${nonceTag}${first}`,
  });

  return {
    leaf: taggedHash({data: encoded, tag: leafTag}).hash,
    nonce: nonce.hash,
  };
};
