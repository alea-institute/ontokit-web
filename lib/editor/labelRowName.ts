/** Names a label row for assistive technology by its language, and by its position when languages repeat. */
export function labelRowName(labels: { lang?: string }[], index: number): string {
  const languageOf = (label: { lang?: string }) => label.lang || "no language";
  const language = languageOf(labels[index]);
  const repeated = labels.some((other, otherIndex) => otherIndex !== index && languageOf(other) === language);
  return `(${language})${repeated ? `, row ${index + 1}` : ""}`;
}
