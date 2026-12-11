const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');
const {throws} = require('node:assert').strict;

const hexAsRecords = require('./../../bolt12/hex_as_records');

const tests = [
  {
    args: {},
    description: 'Hex is required',
    error: 'ExpectedHexEncodedTlvStreamToDecodeRecords',
  },
  {
    args: {hex: 'zz'},
    description: 'Valid hex is required',
    error: 'ExpectedHexEncodedTlvStreamToDecodeRecords',
  },
  {
    args: {hex: '0a03'},
    description: 'A valid TLV stream is required',
    error: 'ExpectedValidTlvStreamToDecodeRecords',
  },
  {
    args: {hex: '0a01000801ff'},
    description: 'Ascending record types are required',
    error: 'ExpectedAscendingRecordTypesInTlvStream',
  },
  {
    args: {hex: '0a01000a0101'},
    description: 'Repeated record types are not allowed',
    error: 'ExpectedAscendingRecordTypesInTlvStream',
  },
  {
    args: {hex: ''},
    description: 'An empty stream has no records',
    expected: {records: []},
  },
  {
    args: {hex: '00'.repeat(32769)},
    description: 'A stream is limited to the size of an onion message',
    error: 'ExpectedShorterTlvStreamToDecodeRecords',
  },
  {
    args: {hex: '0801ff0a00fe3b9aca210568656c6c6f'},
    description: 'Records are decoded from a stream',
    expected: {
      records: [
        {type: '8', value: 'ff'},
        {type: '10', value: ''},
        {type: '1000000033', value: '68656c6c6f'},
      ],
    },
  },
];

// From the BOLT 01 TLV test vectors: streams that fail to decode
const invalidStreams = [
  {hex: 'fd', reason: 'type truncated'},
  {hex: 'fd01', reason: 'type truncated'},
  {hex: 'fd000100', reason: 'not minimally encoded type'},
  {hex: 'fd0101', reason: 'missing length'},
  {hex: '0ffd', reason: 'length truncated'},
  {hex: '0ffd26', reason: 'length truncated'},
  {hex: '0ffd2602', reason: 'missing value'},
  {hex: '0ffd000100', reason: 'not minimally encoded length'},
  {hex: `0ffd0201${'00'.repeat(512)}`, reason: 'value truncated'},
];

// From the BOLT 01 TLV test vectors: streams with records out of order
const unorderedStreams = [
  {
    hex: '02080000000000000226' + '01012a',
    reason: 'valid TLV records but invalid ordering',
  },
  {
    hex: '02080000000000000231' + '02080000000000000451',
    reason: 'duplicate TLV type',
  },
  {
    hex: '1f000f012a',
    reason: 'valid (ignored) TLV records but invalid ordering',
  },
  {hex: '1f001f012a', reason: 'duplicate TLV type (ignored)'},
  {
    hex: 'ffffffffffffffffff000000',
    reason: 'valid TLV records but invalid ordering',
  },
];

// From the BOLT 01 TLV test vectors: streams that decode
const validStreams = [
  {hex: '', records: []},
  {hex: '2100', records: [{type: '33', value: ''}]},
  {hex: 'fd020100', records: [{type: '513', value: ''}]},
  {hex: 'fd00fd00', records: [{type: '253', value: ''}]},
  {hex: 'fd00ff00', records: [{type: '255', value: ''}]},
  {hex: 'fe0200000100', records: [{type: '33554433', value: ''}]},
  {
    hex: 'ff020000000000000100',
    records: [{type: '144115188075855873', value: ''}],
  },
  {hex: '0100', records: [{type: '1', value: ''}]},
  {
    hex: '02080000000000000226',
    records: [{type: '2', value: '0000000000000226'}],
  },
  {hex: 'fd00fe020226', records: [{type: '254', value: '0226'}]},
];

invalidStreams.forEach(({hex, reason}) => {
  return tests.push({
    args: {hex},
    description: `BOLT 01 invalid stream is rejected: ${reason}`,
    error: 'ExpectedValidTlvStreamToDecodeRecords',
  });
});

unorderedStreams.forEach(({hex, reason}) => {
  return tests.push({
    args: {hex},
    description: `BOLT 01 invalid stream is rejected: ${reason}`,
    error: 'ExpectedAscendingRecordTypesInTlvStream',
  });
});

validStreams.forEach(({hex, records}) => {
  return tests.push({
    args: {hex},
    description: `BOLT 01 valid stream is decoded: ${hex || 'empty'}`,
    expected: {records},
  });
});

tests.forEach(({args, description, error, expected}) => {
  return test(description, (t, end) => {
    if (!!error) {
      throws(() => hexAsRecords(args), new Error(error), 'Got error');
    } else {
      strictSame(hexAsRecords(args), expected, 'Got expected result');
    }

    return end();
  });
});
