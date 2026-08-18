const nullifyNonNumber = (value) => {
  value = Number(value);
  if (!isNaN(value)) {
    return value;
  }
  return null;
};

module.exports = { nullifyNonNumber };
