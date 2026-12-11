const experimentalStart = BigInt(1e9);
const lastStandardType = BigInt(239);
const one = BigInt(1);

/** Determine the payer proof marker number that follows a type or marker

  Markers skip the signature and proof types between the standard and the
  experimental invoice types, so writers and readers agree on what follows
  type or marker 239, as Core Lightning and LDK do.

  {
    previous: <Previous Included Type or Marker BigInt>
  }

  @returns
  {
    marker: <Next Marker Number BigInt>
  }
*/
module.exports = ({previous}) => {
  if (previous < lastStandardType) {
    return {marker: previous + one};
  }

  if (previous < experimentalStart) {
    return {marker: experimentalStart};
  }

  return {marker: previous + one};
};
