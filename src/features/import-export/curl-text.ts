/** Whether pasted text is a cURL command (`curl` followed by whitespace). */
export function isCurlCommand(text: string): boolean {
  return /^curl\s/i.test(text.trim());
}
