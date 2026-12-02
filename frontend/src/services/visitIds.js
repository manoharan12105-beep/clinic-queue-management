// Match whole JSON strings, optionally followed by the number of a property.
// Scanning whole strings protects text such as a patient's name from being rewritten.
const stringOrNumericProperty = /("(?:[^"\\]|\\[\s\S])*")(?:(\s*:\s*)(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)(?=\s*[,}]))?/g;
const maxVisitId = '9223372036854775807';

export function isVisitId(value) {
  return typeof value === 'string' && /^[1-9][0-9]{0,18}$/.test(value) &&
    (value.length < maxVisitId.length || value <= maxVisitId);
}

export function parseVisitJson(text) {
  const withDecimalIds = text.replace(stringOrNumericProperty, (match, key, separator, token) =>
    token !== undefined && JSON.parse(key) === 'visitId' ? `${key}${separator}"${token}"` : match);
  return JSON.parse(withDecimalIds);
}
