/**
 * Read a raised-dot decimal ("0·5 mg", common in British documents) as a decimal point.
 *
 * Left alone, the digits after the dot are read as a whole number, so "0·5 mg" matched
 * and verified "5 mg", a tenfold error. Only a dot written tightly between two digit runs
 * is read this way. A dot before a power of ten ("5·10⁹", "5·10^9") is multiplication and
 * a chain ("1·2·3") is a list, so both are left as written.
 */
export function foldRaisedDotDecimals(text: string): string {
  return text.replace(/(?<![\d.,·‧∙⋅])(\d+)[·‧∙⋅](\d+)(?![\d·‧∙⋅]|[.,]\d|\s*\^|[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻])/g, "$1.$2");
}
