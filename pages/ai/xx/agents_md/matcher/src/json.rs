/*
 * Minimal json: parser + helpers to write json by hand (no dependency for it on purpose,
 * see MATCHER.md "Implementation").
 *
 * Parser reads every line coming from the socket (request of the client):
 *
 *   json::parse("{\"tags\": [\"a\", \"b\"]}") -> Ok(Json::Obj([("tags", Json::Arr([Json::Str("a"), Json::Str("b")]))]))
 *   json::parse("{\"tags\": ")                -> Err("unexpected end of json at character 10")
 *
 * Responses are built with format!() and these helpers:
 *
 *   json::string("a\"b")                      -> "a\"b"   (with the quotes around)
 *   json::optional_string(&None)              -> null
 *   json::string_list(&["a".to_string()])     -> ["a"]
 *   json::number(Some(5)) / json::number(None) -> 5 / null
 */

#[derive(Clone, Debug, PartialEq)]
pub enum Json {
    Null,
    Bool(bool),
    Num(f64),
    Str(String),
    Arr(Vec<Json>),
    Obj(Vec<(String, Json)>),
}

impl Json {
    // name of the type for error messages
    pub fn kind(&self) -> &'static str {
        match self {
            Json::Null => "null",
            Json::Bool(_) => "boolean",
            Json::Num(_) => "number",
            Json::Str(_) => "string",
            Json::Arr(_) => "array",
            Json::Obj(_) => "object",
        }
    }

    // value of the key of an object, None when it is not an object or the key is not there
    pub fn get(&self, key: &str) -> Option<&Json> {
        match self {
            Json::Obj(entries) => entries.iter().find(|(k, _)| k == key).map(|(_, v)| v),
            _ => None,
        }
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            Json::Str(s) => Some(s.as_str()),
            _ => None,
        }
    }
}

// text -> json string, with the quotes around
pub fn string(s: &str) -> String {
    let mut out = String::from("\"");

    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }

    out.push('"');

    out
}

pub fn optional_string(value: &Option<String>) -> String {
    match value {
        Some(s) => string(s),
        None => "null".to_string(),
    }
}

// ["a","b"]
pub fn string_list(list: &[String]) -> String {
    format!("[{}]", list.iter().map(|s| string(s)).collect::<Vec<String>>().join(","))
}

pub fn number(value: Option<usize>) -> String {
    match value {
        Some(n) => n.to_string(),
        None => "null".to_string(),
    }
}

struct Parser {
    chars: Vec<char>,
    pos: usize,
}

// Parses the whole text as one json value (only whitespace is allowed around it)
pub fn parse(text: &str) -> Result<Json, String> {
    let mut parser = Parser {
        chars: text.chars().collect(),
        pos: 0,
    };

    let value = parser.value()?;

    parser.whitespace();

    if parser.pos < parser.chars.len() {
        return Err(parser.error("unexpected text after the end of json"));
    }

    Ok(value)
}

impl Parser {
    fn error(&self, message: &str) -> String {
        format!("{} at character {}", message, self.pos + 1)
    }

    fn peek(&self) -> Option<char> {
        self.chars.get(self.pos).copied()
    }

    fn whitespace(&mut self) {
        while matches!(self.peek(), Some(' ') | Some('\n') | Some('\r') | Some('\t')) {
            self.pos += 1;
        }
    }

    fn value(&mut self) -> Result<Json, String> {
        self.whitespace();

        match self.peek() {
            None => Err(self.error("unexpected end of json")),
            Some('{') => self.object(),
            Some('[') => self.array(),
            Some('"') => Ok(Json::Str(self.string()?)),
            Some('t') => self.literal("true", Json::Bool(true)),
            Some('f') => self.literal("false", Json::Bool(false)),
            Some('n') => self.literal("null", Json::Null),
            Some(c) if c == '-' || c.is_ascii_digit() => self.number(),
            Some(c) => Err(self.error(&format!("unexpected character '{}'", c))),
        }
    }

    fn literal(&mut self, word: &str, value: Json) -> Result<Json, String> {
        let end = self.pos + word.len();

        if end <= self.chars.len() && self.chars[self.pos..end].iter().collect::<String>() == word {
            self.pos = end;

            Ok(value)
        } else {
            Err(self.error(&format!("invalid value (expected {})", word)))
        }
    }

    fn number(&mut self) -> Result<Json, String> {
        let start = self.pos;

        while matches!(self.peek(), Some(c) if c.is_ascii_digit() || matches!(c, '-' | '+' | '.' | 'e' | 'E')) {
            self.pos += 1;
        }

        let text: String = self.chars[start..self.pos].iter().collect();

        match text.parse::<f64>() {
            Ok(value) => Ok(Json::Num(value)),
            Err(_) => {
                self.pos = start;

                Err(self.error(&format!("invalid number '{}'", text)))
            }
        }
    }

    // 4 hex digits of \uXXXX, position is just after "u"
    fn hex4(&mut self) -> Result<u32, String> {
        let end = self.pos + 4;

        if end > self.chars.len() {
            return Err(self.error("unfinished \\u escape"));
        }

        let text: String = self.chars[self.pos..end].iter().collect();

        match u32::from_str_radix(&text, 16) {
            Ok(code) => {
                self.pos = end;

                Ok(code)
            }
            Err(_) => Err(self.error(&format!("invalid \\u escape '{}'", text))),
        }
    }

    // position is at the opening quote
    fn string(&mut self) -> Result<String, String> {
        self.pos += 1;

        let mut out = String::new();

        loop {
            let c = match self.peek() {
                Some(c) => c,
                None => return Err(self.error("unfinished string")),
            };

            self.pos += 1;

            match c {
                '"' => return Ok(out),
                '\\' => {
                    let escaped = match self.peek() {
                        Some(e) => e,
                        None => return Err(self.error("unfinished string")),
                    };

                    self.pos += 1;

                    match escaped {
                        '"' => out.push('"'),
                        '\\' => out.push('\\'),
                        '/' => out.push('/'),
                        'n' => out.push('\n'),
                        'r' => out.push('\r'),
                        't' => out.push('\t'),
                        'b' => out.push('\u{0008}'),
                        'f' => out.push('\u{000C}'),
                        'u' => {
                            let mut code = self.hex4()?;

                            // surrogate pair: 😀 is one character
                            if (0xD800..0xDC00).contains(&code)
                                && self.peek() == Some('\\')
                                && self.chars.get(self.pos + 1) == Some(&'u')
                            {
                                self.pos += 2;

                                let low = self.hex4()?;

                                if (0xDC00..0xE000).contains(&low) {
                                    code = 0x10000 + ((code - 0xD800) << 10) + (low - 0xDC00);
                                }
                            }

                            out.push(char::from_u32(code).unwrap_or('\u{FFFD}'));
                        }
                        other => {
                            self.pos -= 1;

                            return Err(self.error(&format!("invalid escape '\\{}'", other)));
                        }
                    }
                }
                c => out.push(c),
            }
        }
    }

    // position is at "["
    fn array(&mut self) -> Result<Json, String> {
        self.pos += 1;

        let mut items: Vec<Json> = Vec::new();

        self.whitespace();

        if self.peek() == Some(']') {
            self.pos += 1;

            return Ok(Json::Arr(items));
        }

        loop {
            items.push(self.value()?);

            self.whitespace();

            match self.peek() {
                Some(',') => self.pos += 1,
                Some(']') => {
                    self.pos += 1;

                    return Ok(Json::Arr(items));
                }
                _ => return Err(self.error("expected ',' or ']' in array")),
            }
        }
    }

    // position is at "{"
    fn object(&mut self) -> Result<Json, String> {
        self.pos += 1;

        let mut entries: Vec<(String, Json)> = Vec::new();

        self.whitespace();

        if self.peek() == Some('}') {
            self.pos += 1;

            return Ok(Json::Obj(entries));
        }

        loop {
            self.whitespace();

            if self.peek() != Some('"') {
                return Err(self.error("expected key of object (string)"));
            }

            let key = self.string()?;

            self.whitespace();

            if self.peek() != Some(':') {
                return Err(self.error("expected ':' after key of object"));
            }

            self.pos += 1;

            entries.push((key, self.value()?));

            self.whitespace();

            match self.peek() {
                Some(',') => self.pos += 1,
                Some('}') => {
                    self.pos += 1;

                    return Ok(Json::Obj(entries));
                }
                _ => return Err(self.error("expected ',' or '}' in object")),
            }
        }
    }
}
