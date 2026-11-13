//! YAML の値の変換と、frontmatter に書くスカラーの書式。

use serde_json::{Map, Number, Value as Json};
use serde_norway::Value as Yaml;

/// YAML → JSON。文字列でないキーは文字列化、NaN/Inf は文字列化、タグは捨てる。キー順は保つ。
pub fn yaml_to_json(value: &Yaml) -> Json {
    match value {
        Yaml::Null => Json::Null,
        Yaml::Bool(b) => Json::Bool(*b),
        Yaml::Number(n) => number_to_json(n),
        Yaml::String(s) => Json::String(s.clone()),
        Yaml::Sequence(seq) => Json::Array(seq.iter().map(yaml_to_json).collect()),
        Yaml::Mapping(map) => Json::Object(
            map.iter()
                .map(|(k, v)| (key_to_string(k), yaml_to_json(v)))
                .collect::<Map<String, Json>>(),
        ),
        Yaml::Tagged(tagged) => yaml_to_json(&tagged.value),
    }
}

fn number_to_json(n: &serde_norway::Number) -> Json {
    if let Some(u) = n.as_u64() {
        return Json::Number(u.into());
    }
    if let Some(i) = n.as_i64() {
        return Json::Number(i.into());
    }
    n.as_f64()
        .and_then(Number::from_f64)
        .map(Json::Number)
        .unwrap_or_else(|| Json::String(n.to_string()))
}

/// マッピングのキーを文字列にする。
pub fn key_to_string(key: &Yaml) -> String {
    match key {
        Yaml::String(s) => s.clone(),
        Yaml::Null => "null".to_string(),
        Yaml::Bool(b) => b.to_string(),
        Yaml::Number(n) => n.to_string(),
        Yaml::Tagged(t) => key_to_string(&t.value),
        other => serde_norway::to_string(other)
            .map(|s| s.trim_end().to_string())
            .unwrap_or_default(),
    }
}

/// スカラーを文字列として読む（文字列・数値・真偽値）。null・コレクションは None。
pub fn scalar_to_string(value: &Yaml) -> Option<String> {
    match value {
        Yaml::String(s) => Some(s.clone()),
        Yaml::Number(n) => Some(n.to_string()),
        Yaml::Bool(b) => Some(b.to_string()),
        Yaml::Tagged(t) => scalar_to_string(&t.value),
        _ => None,
    }
}

/// frontmatter に書く文字列の書式。プレーンで書いて読み戻して同じ文字列になるならプレーン、
/// ならなければダブルクォート（JSON 文字列のエスケープ。YAML のダブルクォートとして読める）。
pub fn format_string(s: &str) -> String {
    if plain_round_trips(s) {
        s.to_string()
    } else {
        quote(s)
    }
}

/// ダブルクォート文字列。
pub fn quote(s: &str) -> String {
    serde_json::to_string(s).unwrap_or_else(|_| format!("\"{}\"", s.replace('"', "\\\"")))
}

pub fn format_opt_string(s: Option<&str>) -> String {
    s.map(format_string).unwrap_or_else(|| "null".to_string())
}

/// `id` / `parent` はいつもダブルクォート。
pub fn format_id(s: Option<&str>) -> String {
    s.map(quote).unwrap_or_else(|| "null".to_string())
}

fn plain_round_trips(s: &str) -> bool {
    if s.is_empty() || s.trim() != s || s.contains(['\n', '\r', '\t']) {
        return false;
    }
    let doc = format!("k: {s}\n");
    match serde_norway::from_str::<Yaml>(&doc) {
        Ok(Yaml::Mapping(map)) => map.len() == 1 && map.get("k") == Some(&Yaml::String(s.into())),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_when_round_trip_is_identical() {
        assert_eq!(format_string("temperatureを下げる"), "temperatureを下げる");
        assert_eq!(
            format_string("2026-11-13T12:34:56+09:00"),
            "2026-11-13T12:34:56+09:00"
        );
    }

    #[test]
    fn quoted_when_plain_would_change_meaning() {
        assert_eq!(format_string("null"), "\"null\"");
        assert_eq!(format_string("2"), "\"2\"");
        assert_eq!(format_string("0.5"), "\"0.5\"");
        assert_eq!(format_string("true"), "\"true\"");
        assert_eq!(format_string("a: b"), "\"a: b\"");
        assert_eq!(format_string("x # y"), "\"x # y\"");
        assert_eq!(format_string("[a]"), "\"[a]\"");
        assert_eq!(format_string(""), "\"\"");
        assert_eq!(format_string(" lead"), "\" lead\"");
        assert_eq!(format_string("改行\nあり"), "\"改行\\nあり\"");
        assert_eq!(format_string("say \"hi\""), "say \"hi\"");
    }

    #[test]
    fn quoted_strings_read_back_identically() {
        for s in [
            "null",
            "a: b",
            "x # y",
            "改行\nあり",
            "tab\tx",
            "\"q\"",
            "back\\slash",
        ] {
            let doc = format!("k: {}\n", format_string(s));
            let v: Yaml = serde_norway::from_str(&doc).unwrap();
            assert_eq!(v.get("k"), Some(&Yaml::String(s.into())), "{s}");
        }
    }

    #[test]
    fn converts_yaml_to_json_keeping_key_order() {
        let v: Yaml = serde_norway::from_str("b: 1\na: [x, 2.5]\n3: !tag z\nn: .nan\n").unwrap();
        let j = yaml_to_json(&v);
        let keys: Vec<_> = j.as_object().unwrap().keys().cloned().collect();
        assert_eq!(keys, vec!["b", "a", "3", "n"]);
        assert_eq!(j["a"][1], serde_json::json!(2.5));
        assert_eq!(j["3"], serde_json::json!("z"));
        assert!(j["n"].is_string());
    }
}
