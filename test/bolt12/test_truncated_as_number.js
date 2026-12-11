const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');
const {throws} = require('node:assert').strict;

const truncatedAsNumber = require('./../../bolt12/truncated_as_number');

const tests = [
  {
    args: {},
    description: 'Hex is required',
    error: 'ExpectedHexEncodedTruncatedNumberToDecode',
  },
  {
    args: {hex: 'zz'},
    description: 'Valid hex is required',
    error: 'ExpectedHexEncodedTruncatedNumberToDecode',
  },
  {
    args: {hex: '010000000000000000'},
    description: 'A number within the default byte length is required',
    error: 'ExpectedTruncatedNumberWithinMaximumByteLength',
  },
  {
    args: {hex: '0100000000', max: 4},
    description: 'A number within the maximum byte length is required',
    error: 'ExpectedTruncatedNumberWithinMaximumByteLength',
  },
  {
    args: {hex: '0001'},
    description: 'A minimally encoded number is required',
    error: 'ExpectedMinimalEncodingOfTruncatedNumber',
  },
  {
    args: {hex: ''},
    description: 'No bytes is decoded as zero',
    expected: {number: '0'},
  },
  {
    args: {hex: '2710'},
    description: 'Bytes are decoded as a number',
    expected: {number: '10000'},
  },
  {
    args: {hex: 'ffffffffffffffff'},
    description: 'The maximum number is decoded',
    expected: {number: '18446744073709551615'},
  },
  {
    args: {hex: 'ffffffff', max: 4},
    description: 'A number within the maximum byte length is decoded',
    expected: {number: '4294967295'},
  },
];

// From the BOLT 01 TLV test vectors: tu64 amount_msat encodings
const validNumbers = [
  {hex: '', number: '0'},
  {hex: '01', number: '1'},
  {hex: '0100', number: '256'},
  {hex: '010000', number: '65536'},
  {hex: '01000000', number: '16777216'},
  {hex: '0100000000', number: '4294967296'},
  {hex: '010000000000', number: '1099511627776'},
  {hex: '01000000000000', number: '281474976710656'},
  {hex: '0100000000000000', number: '72057594037927936'},
];

// From the BOLT 01 TLV test vectors: tu64 encodings that are not minimal
const nonMinimal = [
  '00',
  '0001',
  '000100',
  '00010000',
  '0001000000',
  '000100000000',
  '00010000000000',
  '0001000000000000',
];

validNumbers.forEach(({hex, number}) => {
  return tests.push({
    args: {hex},
    description: `BOLT 01 tu64 is decoded: ${number}`,
    expected: {number},
  });
});

nonMinimal.forEach(hex => {
  return tests.push({
    args: {hex},
    description: `BOLT 01 tu64 that is not minimal is rejected: ${hex}`,
    error: 'ExpectedMinimalEncodingOfTruncatedNumber',
  });
});

tests.push({
  args: {hex: 'ff'.repeat(9)},
  description: 'BOLT 01 tu64 longer than its encoding length is rejected',
  error: 'ExpectedTruncatedNumberWithinMaximumByteLength',
});

tests.forEach(({args, description, error, expected}) => {
  return test(description, (t, end) => {
    if (!!error) {
      throws(() => truncatedAsNumber(args), new Error(error), 'Got error');
    } else {
      strictSame(truncatedAsNumber(args), expected, 'Got expected result');
    }

    return end();
  });
});
