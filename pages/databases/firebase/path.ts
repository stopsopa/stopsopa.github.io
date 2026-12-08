/**
 * Where the custom state lives in firebase realtime database: users/<userId>/<section>/<key>
 *
 * Shared by both sides of the firebase plugin (browser: useFirebase.ts, node: cliFirebase.ts) - pure functions,
 * no firebase sdk here. Security rules of the database rely on this layout:
 *
 *   "users": { "$email": { ".write": "$email === auth.token.email.replace('.', ',')" } }
 *
 * Example:
 *
 *   userId("john.doe@gmail.com")                          -> "john,doe@gmail,com"
 *   sectionRoot("john.doe@gmail.com", "my_namespace")     -> "users/john,doe@gmail,com/my_namespace"
 *   sectionRoot("john,doe@gmail,com", "my_namespace")     -> the same (already converted email is fine)
 */

// email with dots replaced by commas - firebase keys can't have dots
export function userId(email: string): string {
  if (typeof email !== "string" || !email.trim()) {
    throw new Error(`firebase path error: email is not specified`);
  }

  return email.replace(/\./g, ",");
}

// absolute path of the section - `root` for createCustomState()
export function sectionRoot(email: string, section: string): string {
  if (typeof section !== "string" || !section.trim()) {
    throw new Error(`firebase path error: section is not specified`);
  }

  return `users/${userId(email)}/${section.trim()}`;
}
