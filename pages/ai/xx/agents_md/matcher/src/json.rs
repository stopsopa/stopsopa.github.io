/*
 * Json: serde_json (https://docs.rs/serde_json) + a few helpers, so the rest of the code has one place to look at.
 *
 * Parsing - every line coming from the socket (request of the client), config.json, json files of projects:
 *
 *   json::parse("{\"tags\": [\"a\", \"b\"]}") -> Ok(Json::Object({"tags": Json::Array([Json::String("a"), ...])}))
 *   json::parse("{\"tags\": ")                -> Err("EOF while parsing a value at line 1 column 9")
 *
 * Json = serde_json::Value: Null, Bool, Number, String, Array, Object. Its own methods are used directly
 * (value.get("key"), value.as_str(), value.as_f64() ...). Added here: value.kind() (trait Kind).
 *
 * Responses are one line of json built with format!() - fixed order of keys, written next to the data they show -
 * and values are encoded by these helpers (serde_json does the escaping):
 *
 *   json::string("a\"b")                      -> "a\"b"   (with the quotes around)
 *   json::optional_string(&None)              -> null
 *   json::string_list(&["a".to_string()])     -> ["a"]
 *   json::number(Some(5)) / json::number(None) -> 5 / null
 *
 * Formatted json (a file for people, e.g. json of a project): build a Json with serde_json::json!() and
 *
 *   json::pretty(&value)                      -> text, 2 spaces, the form of JSON.stringify(value, null, 2)
 */

pub use serde_json::json;

pub type Json = serde_json::Value;

pub trait Kind {
    // name of the type for error messages
    fn kind(&self) -> &'static str;
}

impl Kind for Json {
    fn kind(&self) -> &'static str {
        match self {
            Json::Null => "null",
            Json::Bool(_) => "boolean",
            Json::Number(_) => "number",
            Json::String(_) => "string",
            Json::Array(_) => "array",
            Json::Object(_) => "object",
        }
    }
}

// text -> json string, with the quotes around
pub fn string(s: &str) -> String {
    Json::from(s).to_string()
}

pub fn optional_string(value: &Option<String>) -> String {
    match value {
        Some(s) => string(s),
        None => "null".to_string(),
    }
}

// ["a","b"]
pub fn string_list(list: &[String]) -> String {
    Json::from(list).to_string()
}

pub fn number(value: Option<usize>) -> String {
    match value {
        Some(n) => n.to_string(),
        None => "null".to_string(),
    }
}

// Parses the whole text as one json value (only whitespace is allowed around it)
pub fn parse(text: &str) -> Result<Json, String> {
    serde_json::from_str(text).map_err(|e| e.to_string())
}

// formatted json: 2 spaces, keys in the order they were put in - the same text as JSON.stringify(value, null, 2)
pub fn pretty(value: &Json) -> String {
    serde_json::to_string_pretty(value).unwrap_or_else(|_| value.to_string())
}
