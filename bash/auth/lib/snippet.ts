/**
 * Generates ready to paste bash snippet calling bash/auth/auth.sh, from what the user defined
 * in the generator (direct mode of auth.html in the root of the project):
 *
 *   mode "map"  - sourced auth.sh --map <field> <ENV> ...   baseline: bash/auth/env_vars.sh
 *   mode "json" - sourced auth.sh --json <field> ...        baseline: bash/auth/json.sh
 *
 * Fields: "username" and "password" are switches (Bitwarden fills only these two from the login item itself,
 * so at least one is required), then any number of extra fields (custom fields of the login item in Bitwarden).
 * Name of env var not given: USERNAME / PASSWORD, for extra field its name in upper case.
 *
 * Used by: auth.html, loaded there as transpiled snippet.js (see TRANSPILATION.md and transpile.ignore).
 * Tests: node --test bash/auth/lib/snippet.test.ts
 *
 * Only erasable typescript syntax here - the file is also executed directly by node (native type stripping).
 *
 * Example:
 *   snippet({
 *     query: "?p=github.com/stopsopa/stopsopa.github.io&s=scripts/secureenv.sh",
 *     mode: "map",
 *     username: false,
 *     password: true,
 *     usernameEnv: "",
 *     passwordEnv: "MY_PASS",
 *     fields: [{ name: "extra_data", env: "" }],
 *   })
 *     ->
 *   export NODE_OPTIONS=
 *
 *   source "${_DIR}/auth.sh" "?p=github.com/...&s=scripts/secureenv.sh" --html --map password MY_PASS extra_data EXTRA_DATA <<EEE
 *   ...html shown above the form...
 *   EEE
 *
 *   collect(state)   // { list: [{ name: "password", env: "MY_PASS" }, { name: "extra_data", env: "EXTRA_DATA" }], errors: [] }
 */

export type Field = {
  // name of the field = id and name attributes of the input rendered by auth.html
  name: string;
  // name of env var the value is exported to (mode "map" only)
  env: string;
};

export type State = {
  // first argument of auth.sh (see toBitwarden.ts), "" = not defined yet
  query: string;
  mode: "map" | "json";
  username: boolean;
  password: boolean;
  usernameEnv: string;
  passwordEnv: string;
  // extra fields
  fields: Field[];
  // optional: url of the generator with its whole state, added to the snippet as a comment
  // (to come back and change the snippet later)
  url?: string;
};

// the same rules as in bash/auth/auth.ts
const FIELD_REG = /^[a-zA-Z0-9_]+$/;

const ENV_REG = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

/**
 * Final list of the fields (defaults of env vars applied, extra fields without a name skipped)
 * and list of problems with it (empty = valid).
 */
export function collect(state: State): { list: Field[]; errors: string[] } {
  const list: Field[] = [];

  const errors: string[] = [];

  if (state.username) {
    list.push({ name: "username", env: state.usernameEnv.trim() || "USERNAME" });
  }

  if (state.password) {
    list.push({ name: "password", env: state.passwordEnv.trim() || "PASSWORD" });
  }

  if (list.length === 0) {
    errors.push("select at least one of: username, password");
  }

  for (const field of state.fields) {
    const name: string = field.name.trim();

    if (name !== "") {
      list.push({ name, env: field.env.trim() || name.toUpperCase() });
    }
  }

  for (const { name, env } of list) {
    if (!FIELD_REG.test(name) || name === "state") {
      errors.push(`invalid name of the field >${name}<, allowed characters: a-z A-Z 0-9 _ ("state" is reserved)`);
    }

    if (state.mode === "map" && !ENV_REG.test(env)) {
      errors.push(`invalid name of env var >${env}<`);
    }
  }

  const names: string[] = list.map((field) => field.name);

  if (new Set(names).size !== names.length) {
    errors.push(`names of the fields have to be unique: ${names.join(", ")}`);
  }

  const envs: string[] = list.map((field) => field.env);

  if (state.mode === "map" && new Set(envs).size !== envs.length) {
    errors.push(`names of env vars have to be unique: ${envs.join(", ")}`);
  }

  return { list, errors };
}

// comment above the block which prints the delivered values at the end of the snippet
const PROOF = "# just to prove the values arrived - never do that in real script";

export default function snippet(state: State): string {
  const { list } = collect(state);

  const query: string = state.query || "?p=<project>&s=<script>";

  const head: string[] = [
    "export NODE_OPTIONS=",
    "",
    // url alone in its line: easy to copy, nothing to cut off
    ...(state.url ? ["# generated with (open to change it):", `# ${state.url}`] : []),
    "# ${_DIR} - directory where auth.sh lives (bash/auth)",
  ];

  const htmlHead: string[] = [
    '<script src="https://stopsopa.github.io/alert-webcomponent/alert-box.js"></script>',
    "<!-- the html is rendered above the form in full width of the page - the width is limited here -->",
    '<div style="max-width: 1000px; margin: 0 auto">',
  ];

  if (state.mode === "json") {
    const names: string = list.map((field) => field.name).join(" ");

    // labels padded to the longest one, to have the values in one column
    const jsonWidth: number = Math.max(0, ...list.map((field) => field.name.length)) + 1;

    return [
      ...head,
      `source "\${_DIR}/auth.sh" "${query}" --html --json ${names} <<EEE`,
      ...htmlHead,
      '<alert-box type="tip" data-oneline>Let Bitwarden fill the fields in.</alert-box>',
      "</div>",
      "EEE",
      "",
      `# from here: \${JSON_STDOUT} = {${list.map((field) => `"${field.name}":"..."`).join(",")}}`,
      "",
      "# use the json. Here: each value extracted with node (json goes through stdin, not through arguments,",
      "# to not expose it in the list of processes)",
      // bash variable = name of the field in upper case (env vars from the tab "env vars" are not used in this mode)
      ...list.map(
        (field) =>
          `${field.name.toUpperCase()}="$(node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0, "utf8")).${
            field.name
          })' <<< "\${JSON_STDOUT}")"`
      ),
      "",
      PROOF,
      "cat <<EEE",
      "",
      "  JSON_STDOUT: >${JSON_STDOUT}<",
      "",
      ...list.map((field) => `  ${`${field.name.toUpperCase()}:`.padEnd(jsonWidth)} >\${${field.name.toUpperCase()}}<`),
      "",
      "EEE",
      "",
    ].join("\n");
  }

  const pairs: string = list.map((field) => `${field.name} ${field.env}`).join(" ");

  // labels padded to the longest one, to have the values in one column
  const width: number = Math.max(0, ...list.map((field) => field.env.length)) + 1;

  return [
    ...head,
    `source "\${_DIR}/auth.sh" "${query}" --html --map ${pairs} <<EEE`,
    ...htmlHead,
    '<alert-box type="important" alert="Environment variables">',
    "  The values will be exported in the calling shell as",
    "  <ul>",
    ...list.map((field) => `    <li>${field.env}</li>`),
    "  </ul>",
    "</alert-box>",
    "</div>",
    "EEE",
    "",
    `# from here exported: ${list.map((field) => `\${${field.env}}`).join(" ")}`,
    "",
    PROOF,
    "cat <<EEE",
    "",
    ...list.map((field) => `  ${`${field.env}:`.padEnd(width)} >\${${field.env}}<`),
    "",
    "EEE",
    "",
  ].join("\n");
}
