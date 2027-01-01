use reactivescript::app::{app_with, target};
use serde_json::Value;

fn compile(source: &str) -> Value {
    let entry = "/app/main.rx";
    app_with(entry, target("dom"), "@solidjs/web", false, false, &|path| {
        (path == entry).then(|| source.to_string())
    })
}

const APP: &str = r#"export default component App() {
    source p: Promise<number> | null := null
    published = await p catch => 0
    action read() {
        const seen = published
        const score = await published
        const later = await p catch => 0
        log(seen, score, later)
    }
    <button onClick={() => read()}>Read</button>
}"#;

#[test]
fn only_explicit_await_of_the_equation_follows_the_accessor() {
    let out = compile(APP);
    let code = out["modules"]["/app/main.rx"]["code"].as_str().unwrap_or_default();
    assert!(code.contains("__rt.snapshot(v$published)"), "{out}");
    assert!(code.contains("__rt.awaited(__rt.resolve(v$published))"), "{out}");
    assert!(code.contains("__rt.awaited(__rt.snapshot(v$p))"), "{out}");
    assert_eq!(code.matches("__rt.resolve(").count(), 1);
}

#[test]
fn uncaught_equation_failure_still_reaches_action() {
    let out = compile(&APP.replace("published = await p catch => 0", "published = await p")
        .replace("const seen = published", "const seen = 0"));
    assert!(out["diagnostics"].as_array().unwrap().iter().any(|d| d["code"] == "UNCAUGHT_ACTION_FAILURE"), "{out}");
}

#[test]
fn an_ordinary_promise_still_needs_a_catch() {
    let out = compile(&APP.replace("later = await p catch => 0", "later = await p"));
    assert!(out["diagnostics"].as_array().unwrap().iter().any(|d| d["code"] == "UNCAUGHT_ACTION_FAILURE"), "{out}");
}

#[test]
fn a_local_alias_is_also_a_reactive_read() {
    let out = compile(&APP.replace("action read()", "alias = published\n    action read()")
        .replace("score = await published", "score = await alias"));
    let code = out["modules"]["/app/main.rx"]["code"].as_str().unwrap_or_default();
    assert!(code.contains("__rt.resolve(v$alias)"), "{out}");
}

#[test]
fn a_reactive_equation_read_already_propagates_pending() {
    let out = compile(&APP.replace("action read()", "copy = await published\n    action read()"));
    let diags = out["diagnostics"].as_array().unwrap();
    assert_eq!(diags.len(), 1, "{out}");
    assert_eq!(diags[0]["code"], "REDUNDANT_AWAIT");
}

#[test]
fn an_imported_equation_in_an_inline_handler_uses_its_accessor() {
    let entry = "/app/main.rx";
    let out = app_with(entry, target("dom"), "@solidjs/web", false, false, &|path| match path {
        "/app/main.rx" => Some(r#"import { reading } from "./sensor.rx"
            export default component App() {
              <button onClick={() => { const x = await reading; log(x) }}>Read</button>
            }"#.to_string()),
        "/app/sensor.rx" => Some("export reading = 42".to_string()),
        _ => None,
    });
    let code = out["modules"][entry]["code"].as_str().unwrap_or_default();
    assert!(code.contains("await __rt.awaited(__rt.resolve("), "{out}");
}
