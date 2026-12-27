# "Font" embedded in plain text (Unicode pseudo-fonts)

Example seen in a YouTube title:

```
𝟷𝟿𝟿𝟼 𝙸𝙽𝙳𝙸𝙶𝙾 𝚁𝙴𝙻𝙰𝚈 | Cyberpunk Synthwave & Retrowave Playlist for Study, Focus and Night Drives
```

The first part looks like it is rendered in a monospace font, even though a YouTube title is plain text and
cannot carry any formatting.

## What is really going on

There is no font information in the text. Those are **not** the letters `A-Z` and digits `0-9` at all. They are
completely different Unicode characters which just happen to look like styled Latin letters.

Unicode has a block called **Mathematical Alphanumeric Symbols** (`U+1D400` - `U+1D7FF`). It was added so
mathematicians can distinguish e.g. bold `𝐯` (vector) from italic `𝑣` (variable) in plain text. It holds full
copies of the Latin alphabet (and digits) in several styles: bold, italic, script, fraktur, double-struck,
sans-serif, monospace.

So the title is built like this:

| visible | real character                    | code point | plain equivalent |
| ------- | --------------------------------- | ---------- | ---------------- |
| `𝟷`     | MATHEMATICAL MONOSPACE DIGIT ONE  | `U+1D7F7`  | `1` (`U+0031`)   |
| `𝟿`     | MATHEMATICAL MONOSPACE DIGIT NINE | `U+1D7FF`  | `9` (`U+0039`)   |
| `𝙸`     | MATHEMATICAL MONOSPACE CAPITAL I  | `U+1D678`  | `I` (`U+0049`)   |
| `𝙽`     | MATHEMATICAL MONOSPACE CAPITAL N  | `U+1D67D`  | `N` (`U+004E`)   |

The "style" travels with the text because it is the identity of the character itself, not a property applied to
it. Any place which accepts Unicode text (titles, tweets, bios, file names, commit messages) will show it, as
long as the font on the reader's device has glyphs for that block.

## The technique

Each style is a contiguous run in the same order as ASCII, so conversion is just adding a fixed offset to the
code point.

| style                  | `A`       | `a`       | `0`       | sample    |
| ---------------------- | --------- | --------- | --------- | --------- |
| bold                   | `U+1D400` | `U+1D41A` | `U+1D7CE` | `𝐀𝐛𝐜 𝟏𝟐𝟑` |
| italic                 | `U+1D434` | `U+1D44E` | -         | `𝐴𝑏𝑐`     |
| bold italic            | `U+1D468` | `U+1D482` | -         | `𝑨𝒃𝒄`     |
| script                 | `U+1D49C` | `U+1D4B6` | -         | `𝒜𝒷𝒸`     |
| bold script            | `U+1D4D0` | `U+1D4EA` | -         | `𝓐𝓫𝓬`     |
| fraktur                | `U+1D504` | `U+1D51E` | -         | `𝔄𝔟𝔠`     |
| double-struck          | `U+1D538` | `U+1D552` | `U+1D7D8` | `𝔸𝕓𝕔 𝟙𝟚𝟛` |
| bold fraktur           | `U+1D56C` | `U+1D586` | -         | `𝕬𝖇𝖈`     |
| sans-serif             | `U+1D5A0` | `U+1D5BA` | `U+1D7E2` | `𝖠𝖻𝖼 𝟣𝟤𝟥` |
| sans-serif bold        | `U+1D5D4` | `U+1D5EE` | `U+1D7EC` | `𝗔𝗯𝗰 𝟭𝟮𝟯` |
| sans-serif italic      | `U+1D608` | `U+1D622` | -         | `𝘈𝘣𝘤`     |
| sans-serif bold italic | `U+1D63C` | `U+1D656` | -         | `𝘼𝙗𝙘`     |
| monospace              | `U+1D670` | `U+1D68A` | `U+1D7F6` | `𝙰𝚋𝚌 𝟷𝟸𝟹` |

Minimal converter (monospace, the style from the title):

```js
const MONO = { upper: 0x1d670, lower: 0x1d68a, digit: 0x1d7f6 };

function toMonospace(text) {
  return Array.from(text, (ch) => {
    const code = ch.codePointAt(0);

    if (code >= 0x41 && code <= 0x5a) {
      return String.fromCodePoint(MONO.upper + code - 0x41);
    }

    if (code >= 0x61 && code <= 0x7a) {
      return String.fromCodePoint(MONO.lower + code - 0x61);
    }

    if (code >= 0x30 && code <= 0x39) {
      return String.fromCodePoint(MONO.digit + code - 0x30);
    }

    return ch;
  }).join("");
}

toMonospace("1996 INDIGO RELAY"); // "𝟷𝟿𝟿𝟼 𝙸𝙽𝙳𝙸𝙶𝙾 𝚁𝙴𝙻𝙰𝚈"
```

Reverse direction needs no table. Unicode compatibility normalization maps these characters back to ASCII:

```js
"𝟷𝟿𝟿𝟼 𝙸𝙽𝙳𝙸𝙶𝙾 𝚁𝙴𝙻𝙰𝚈".normalize("NFKC"); // "1996 INDIGO RELAY"
```

## Gotchas

- **Holes in the block.** Some letters existed earlier in the Letterlike Symbols block and were not duplicated, so
  the slot is reserved/empty and the simple offset produces an unassigned code point. Examples: italic `h` is
  `ℎ` (`U+210E`), script `B E F H I L M R e g o` (`ℬ ℰ ℱ ℋ ℐ ℒ ℳ ℛ ℯ ℊ ℴ`), fraktur `C H I R Z`
  (`ℭ ℌ ℑ ℜ ℨ`), double-struck `C H N P Q R Z` (`ℂ ℍ ℕ ℙ ℚ ℝ ℤ`). Monospace, bold and sans-serif styles have no
  holes.
- **Astral plane.** All of them are above `U+FFFF`, so in UTF-16 (JavaScript strings) each one is a surrogate
  pair: `"𝙸".length === 2`. Use `Array.from()`, `codePointAt()`, `String.fromCodePoint()` and not
  `charAt()`/`charCodeAt()`. In UTF-8 each takes 4 bytes.
- **Only basic Latin, Greek and digits.** No `ą ę ł ö`, no punctuation. Unsupported characters stay unstyled.
- **Search.** `grep "INDIGO"` or Ctrl+F will not match unless the tool normalizes with NFKC first. Big search
  engines usually normalize, most other tools don't.
- **Accessibility.** Screen readers read it as "mathematical monospace capital I, mathematical monospace capital
  N, ..." or skip it entirely. Avoid for anything which carries real meaning.
- **Font fallback.** Device without a font covering the block shows boxes (tofu).
- **Case conversion does nothing.** `toUpperCase()`/`toLowerCase()` leave these characters unchanged because
  they have no case mapping.

## Related tricks from the same family

Same idea (lookalike characters with different code points), different Unicode blocks:

- fullwidth forms: `ＡＢＣ １２３` (`U+FF21`, `U+FF41`, `U+FF10`) - the "vaporwave" look
- enclosed alphanumerics: `ⒶⒷⒸ ⓐⓑⓒ` (`U+24B6`, `U+24D0`)
- small capitals: `ᴀʙᴄ` (scattered through IPA/phonetic blocks, needs a lookup table)
- combining marks on normal letters: strikethrough `a̶b̶c̶` (`U+0336`), underline `a̲b̲c̲` (`U+0332`)
