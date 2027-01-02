//! The checker: spec/08-constraints.md, ported from `ref/src/check.ts`. Every diagnostic is an error (CN-1a); codes keep
//! Solid's names where one exists (CN-1b); `rule` is the spec rule enforced. Names resolve lexically (RG-7a); provisions
//! resolve through the static application tree (RG-7b). The walk also records the resolved model (CP-6, `model.rs`).
//!
//! The port keeps the reference's structure — a walk that records readers, applications, actions and provisions, lazy row
//! and failure thunks over symbols, and a resolution over the application tree after the walk — so that its verdicts,
//! messages and their order are the reference's (`ref/crate.ts` diffs them on every scenario program).

use crate::ast::*;
use crate::content::{misnested, misnested_inside, Shape, P_CLOSERS, P_SCOPE};
use crate::infer::{action_waits, stmt_await, inferred_action, run_findings, scalar_type, trigger_text, Code, RunOpts};
use crate::model::{ModelBuilder, ModelSymbol};
use crate::modules::ModuleSet;
use crate::parse::{js_trim, JsDecl, Part, Shape as FShape};
use crate::signature::{Catch, CompSig, ExportSig, ModSig, Own, PropSig, SigParam, HOLD};
use indexmap::{IndexMap, IndexSet};
use regex::Regex;
use std::cell::Cell;
use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

#[derive(Debug, Clone, PartialEq)]
pub struct Diagnostic {
    pub code: String,
    pub rule: String,
    pub line: i64,
    pub msg: String,
    pub file: Option<String>,
}
impl Diagnostic {
    pub fn to_json(&self) -> serde_json::Value {
        let mut m = serde_json::Map::new();
        m.insert("code".into(), self.code.clone().into());
        m.insert("rule".into(), self.rule.clone().into());
        m.insert("line".into(), self.line.into());
        m.insert("msg".into(), self.msg.clone().into());
        if let Some(f) = &self.file {
            m.insert("file".into(), f.clone().into());
        }
        serde_json::Value::Object(m)
    }
}

const BUILTINS: &[&str] = &["len", "str", "map", "filter", "sum", "fail", "fetch", "every", "indexOf"];
/// EF-5's cleanup shapes: a `return` of a closure anywhere in the body, a closure as its last expression, or an expression body that is one.
fn returns_closure(f: &Expr) -> bool {
    fn in_stmts(ss: &[Stmt]) -> bool {
        ss.iter().any(|s| match &s.k {
            StmtKind::Return(Some(Expr { k: ExprKind::Fn { .. }, .. })) => true,
            StmtKind::Sif { t, f, .. } => in_stmts(t) || in_stmts(f),
            StmtKind::Try { body, handler, fin, .. } => in_stmts(body) || handler.as_deref().is_some_and(in_stmts) || fin.as_deref().is_some_and(in_stmts),
            _ => false,
        })
    }
    match &f.k {
        ExprKind::Fn { stmts: None, body, .. } => matches!(body.k, ExprKind::Fn { .. }),
        ExprKind::Fn { stmts: Some(ss), .. } => in_stmts(ss) || matches!(ss.last().map(|s| &s.k), Some(StmtKind::Expr(Expr { k: ExprKind::Fn { .. }, .. }))),
        _ => false,
    }
}

// AC-1j. Look for both writes in one statement list. An early exit can
// commit the first write, so only follow straight-line work and caught waits.
fn held_pair(body: &[Stmt], first: &Stmt, last: &Stmt) -> bool {
    fn plain(e: &Expr) -> bool {
        if matches!(e.k, ExprKind::Await { .. } | ExprKind::Throw(_) | ExprKind::Draft { .. } | ExprKind::ServerFn { .. } | ExprKind::Fn { stmts: Some(_), .. }) {
            return false;
        }
        if matches!(&e.k, ExprKind::Call { f, .. } if matches!(&f.k, ExprKind::Id(n) if n == "fail")) {
            return false;
        }
        children(Node::E(e), false).into_iter().all(|n| matches!(n, Node::E(child) if plain(child)))
    }
    fn falls_through(s: &Stmt) -> bool {
        match &s.k {
            StmtKind::Sif { c, t, f } => plain(c) && t.iter().chain(f).all(falls_through),
            StmtKind::Write { target, e } | StmtKind::Optimistic { target, e } => target.path.is_empty() && plain(e),
            StmtKind::Let { e, .. } | StmtKind::Expr(e) => {
                if let ExprKind::Catch { e: inner, classes: None, alt, .. } = &e.k {
                    if let ExprKind::Await { e: value, .. } = &inner.k {
                        return plain(value) && plain(alt);
                    }
                }
                plain(e)
            }
            _ => false,
        }
    }
    let Some(i) = body.iter().position(|s| std::ptr::eq(s, first)) else {
        return body.iter().any(|s| matches!(&s.k, StmtKind::Sif { t, f, .. } if held_pair(t, first, last) || held_pair(f, first, last)));
    };
    let rest = &body[i + 1..];
    let Some(j) = rest.iter().position(|s| std::ptr::eq(s, last)) else { return false };
    rest[..j].iter().any(stmt_await) && rest[..j].iter().all(falls_through)
}

fn is_handler(attr: &str) -> bool {
    let b = attr.as_bytes();
    b.len() > 2 && b[0] == b'o' && b[1] == b'n' && (b[2].is_ascii_uppercase() || b[2] == b':')
}
fn is_upper_tag(tag: &str) -> bool {
    tag.as_bytes().first().is_some_and(|c| c.is_ascii_uppercase())
}
static ROW_WORDS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^((?:io|pending|lane|fails\([^)]*\))\s+)+").unwrap());
static DOLLAR_PARAM: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\$\d+$").unwrap());
static USE_JSON: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#""k":"use","name":"([^"]+)""#).unwrap());
static AT_SUFFIX: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"@\d+$").unwrap());

/// `s.split(/\s+(?![^(]*\))/)`: whitespace runs, except those inside a parenthesis.
fn split_rows(s: &str) -> Vec<String> {
    let mut out = vec![];
    let mut cur = String::new();
    let chars: Vec<(usize, char)> = s.char_indices().collect();
    let mut k = 0;
    while k < chars.len() {
        let (_, c) = chars[k];
        if c.is_whitespace() {
            let mut j = k;
            while j < chars.len() && chars[j].1.is_whitespace() {
                j += 1;
            }
            let after = if j < chars.len() { &s[chars[j].0..] } else { "" };
            let inside = match after.find(['(', ')']) {
                Some(i) => after.as_bytes()[i] == b')',
                None => false,
            };
            if inside {
                for (_, c) in &chars[k..j] {
                    cur.push(*c);
                }
            } else {
                out.push(std::mem::take(&mut cur));
            }
            k = j;
        } else {
            cur.push(c);
            k += 1;
        }
    }
    out.push(cur);
    out
}

/// A context key (`file#name`, `@n` for one declared in a block) → its name.
pub fn key_name(k: &str) -> String {
    let last = k.split('#').last().unwrap_or("");
    AT_SUFFIX.replace(last, "").to_string()
}

type RId = usize;
type SId = usize;
type EId = usize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum SymKind {
    Source,
    Eq,
    Props,
    Value,
    Fn,
    Action,
    Comp,
    Import,
    ErrClass,
    Context,
    Server,
}
impl SymKind {
    pub fn as_str(self) -> &'static str {
        match self {
            SymKind::Source => "source",
            SymKind::Eq => "eq",
            SymKind::Props => "props",
            SymKind::Value => "value",
            SymKind::Fn => "fn",
            SymKind::Action => "action",
            SymKind::Comp => "comp",
            SymKind::Import => "import",
            SymKind::ErrClass => "errclass",
            SymKind::Context => "context",
            SymKind::Server => "server",
        }
    }
    fn reactive(self) -> bool {
        matches!(self, SymKind::Source | SymKind::Eq | SymKind::Props)
    }
}

struct Region {
    id: usize,
    depth: i64,
    parent: Option<RId>,
    component: Option<RId>,
    is_component_root: bool,
    provides: IndexSet<String>,
    catches: Option<Catch>,
    /// children passed to a component: (the component's root, the site)
    kids: Option<(RId, RId)>,
    /// RG-4e: a component value passed to that prop, read where the component applies it (else `children`)
    kids_field: Option<String>,
    /// RG-4e: an .rx component's props declared `Component`
    comp_fields: Option<IndexSet<String>>,
    /// MO-11: a JS component's root (or a factory's): its `Component` props take values among its children
    js: bool,
    sig: Option<CompSig>,
}

#[derive(Clone)]
struct PropRef {
    comp: RId,
    field: String,
    pre: Vec<Catch>,
}
#[derive(Clone, Default)]
struct Fails {
    cls: IndexSet<String>,
    props: Vec<PropRef>,
}
impl Fails {
    fn add(&mut self, b: Fails) {
        for x in b.cls {
            self.cls.insert(x);
        }
        self.props.extend(b.props);
    }
}

enum RowsT<'a> {
    Expr { e: &'a Expr, env: EId, cache: Option<IndexSet<String>>, busy: bool },
    Fixed(IndexSet<String>),
}
enum FailsT<'a> {
    Expr { e: &'a Expr, env: EId, cache: Option<Fails>, busy: bool },
    Fixed(IndexSet<String>),
}
enum ServerRejects<'a> {
    Body { body: &'a [Stmt], env: EId, cache: Option<IndexSet<String>> },
    Fixed(IndexSet<String>),
}

#[derive(Clone)]
struct CtxInfo {
    key: String,
    source: bool,
    dflt: bool,
    contract: Option<(IndexSet<String>, IndexSet<String>)>,
}

/// MO-11f/g: what a declared JS fn's declaration says that a factory's call needs.
#[derive(Debug)]
struct JsInfo {
    ptypes: Vec<Option<String>>,
    aliases: IndexMap<String, String>,
    fails: Option<Vec<String>>,
}
/// MO-11f/g: the components a factory was given, as they render: a component and what renders inside it, or a `? :`.
#[derive(Debug, Clone)]
enum VTree {
    Comp(String, Vec<VTree>),
    If(Vec<VTree>, Vec<VTree>),
}
fn wrap_tree(outer: Vec<VTree>, kids: &[VTree]) -> Vec<VTree> {
    if outer.is_empty() {
        return kids.to_vec();
    }
    outer
        .into_iter()
        .map(|o| match o {
            VTree::Comp(n, mut k) => {
                k.extend(kids.iter().cloned());
                VTree::Comp(n, k)
            }
            VTree::If(a, b) => VTree::If(wrap_tree(a, kids), wrap_tree(b, kids)),
        })
        .collect()
}
struct Sym<'a> {
    kind: SymKind,
    name: String,
    region: RId,
    line: i64,
    question: bool,
    io: bool,
    /// a fn's parameter: never a write target (O-4)
    param: bool,
    instantiating: bool,
    params: Option<Vec<SigParam>>,
    captures: Vec<SId>,
    /// what calling that value can return holding (O-3); None: as `captures`
    ret_captures: Option<Vec<SId>>,
    /// O-3: not a name but a prop's argument, stored — its captures are the caller's ("*": all of props)
    prop_of: Option<(RId, String)>,
    maps_records: bool,
    /// a declared equation, and whether it is deferred: a guess may sit over one that is not (AC-3, ST-5c)
    eq_decl: Option<bool>,
    rows: Option<RowsT<'a>>,
    comp: Option<&'a Decl>,
    expr: Option<(&'a Expr, EId)>,
    comp_region: Option<RId>,
    comp_env: Option<EId>,
    fails_t: Option<FailsT<'a>>,
    fn_tail: Option<(&'a Expr, EId)>,
    rejects: Option<IndexSet<String>>,
    imported: Option<String>,
    ctx: Option<CtxInfo>,
    side: Option<Side>,
    io_via: Option<String>,
    /// an imported fn: what its body names that is the client's, from its signature (12 SF-3)
    reads: Option<String>,
    server_rejects: Option<ServerRejects<'a>>,
    fn_decl: Option<&'a Decl>,
    /// #116: an action declared here (a run that calls it walks its body), with `decl_env`
    action_decl: Option<&'a Decl>,
    decl_env: Option<EId>,
    /// MO-10: a declared JS primitive (a fn) or an instance of one, or a part of it (an equation): what its result is
    foreign: Option<FShape>,
    /// MO-11f: a component a JS factory made — the call's arguments, the scope they name from, and the factory (MO-11g)
    factory: Option<(&'a [Expr], EId, Option<SId>)>,
    /// MO-11f/g: a declared JS fn's parameter types, its file's type aliases, and what a component it makes fails with
    js: Option<std::rc::Rc<JsInfo>>,
    /// MO-10d: bound from a foreign accessor — it may hold, as a question's reader does
    reader: bool,
    /// an action declared here: how many arguments a call passes (AC-1f)
    arity: Option<usize>,
    /// an action declared here: whether its change can outlast the call (an `await`, `refresh`, `affects`; AC-1h)
    waits: Option<bool>,
    /// RG-4b: the props of `component C()`, which declares none — C's name: reading them is UNBOUND
    no_props: Option<String>,
}
impl<'a> Sym<'a> {
    fn new(kind: SymKind, name: &str, region: RId, line: i64) -> Self {
        Sym {
            kind,
            name: name.to_string(),
            region,
            line,
            question: false,
            io: false,
            param: false,
            instantiating: false,
            params: None,
            captures: vec![],
            ret_captures: None,
            prop_of: None,
            maps_records: false,
            eq_decl: None,
            rows: None,
            comp: None,
            expr: None,
            comp_region: None,
            comp_env: None,
            fails_t: None,
            fn_tail: None,
            rejects: None,
            imported: None,
            ctx: None,
            side: None,
            io_via: None,
            reads: None,
            server_rejects: None,
            fn_decl: None,
            action_decl: None,
            decl_env: None,
            foreign: None,
            factory: None,
            js: None,
            reader: false,
            arity: None,
            waits: None,
            no_props: None,
        }
    }
}

struct Env {
    vars: IndexMap<String, SId>,
    parent: Option<EId>,
    region: RId,
}

#[derive(Clone, Copy, Default)]
struct Ctx {
    imperative: bool,
    in_fn: bool,
    in_action: bool,
    server: bool,
}
impl Ctx {
    fn reactive() -> Ctx {
        Ctx::default()
    }
    fn imperative() -> Ctx {
        Ctx { imperative: true, ..Ctx::default() }
    }
}

/// R-8: the names a handler reads as snapshots (not under `pending?` or `peek`), each with whether a `try` or a `catch`
/// expression around it takes its failure; `locals`: the names the handler binds itself (parameters, `let`s).
fn snapshot_reads<'a>(n: Node<'a>, caught: bool, locals: &mut HashSet<String>, out: &mut Vec<(String, bool)>) {
    match n {
        Node::E(e) => match &e.k {
            ExprKind::Id(name) => {
                out.push((name.clone(), caught));
                return;
            }
            ExprKind::Pending(_) | ExprKind::Peek(_) => return,
            ExprKind::Fn { params, .. } => locals.extend(params.iter().cloned()),
            ExprKind::Catch { e: inner, alt, .. } => {
                snapshot_reads(Node::E(inner), true, locals, out);
                snapshot_reads(Node::E(alt), caught, locals, out);
                return;
            }
            _ => {}
        },
        Node::S(st) => match &st.k {
            StmtKind::Let { name, .. } => {
                locals.insert(name.clone());
            }
            StmtKind::Try { body, handler, fin, catch_name, .. } => {
                for x in body {
                    snapshot_reads(Node::S(x), caught || handler.is_some(), locals, out);
                }
                if let Some(n) = catch_name {
                    locals.insert(n.clone());
                }
                for x in handler.iter().chain(fin.iter()).flatten() {
                    snapshot_reads(Node::S(x), caught, locals, out);
                }
                return;
            }
            _ => {}
        },
    }
    for c in children(n, false) {
        snapshot_reads(c, caught, locals, out);
    }
}
/// R-8 through props: `props.f` reads in a handler (the root, the field, whether a `try`/`catch` covers it).
fn prop_snapshot_reads<'a>(n: Node<'a>, caught: bool, locals: &mut HashSet<String>, out: &mut Vec<(String, String, bool)>) {
    match n {
        Node::E(e) => match &e.k {
            ExprKind::Member { o, p, .. } => {
                if let ExprKind::Id(root) = &o.k {
                    out.push((root.clone(), p.clone(), caught));
                    return;
                }
            }
            ExprKind::Pending(_) | ExprKind::Peek(_) => return,
            ExprKind::Fn { params, .. } => locals.extend(params.iter().cloned()),
            ExprKind::Catch { e: inner, alt, .. } => {
                prop_snapshot_reads(Node::E(inner), true, locals, out);
                prop_snapshot_reads(Node::E(alt), caught, locals, out);
                return;
            }
            _ => {}
        },
        Node::S(st) => match &st.k {
            StmtKind::Let { name, .. } => {
                locals.insert(name.clone());
            }
            StmtKind::Try { body, handler, fin, catch_name, .. } => {
                for x in body {
                    prop_snapshot_reads(Node::S(x), caught || handler.is_some(), locals, out);
                }
                if let Some(n) = catch_name {
                    locals.insert(n.clone());
                }
                for x in handler.iter().chain(fin.iter()).flatten() {
                    prop_snapshot_reads(Node::S(x), caught, locals, out);
                }
                return;
            }
            _ => {}
        },
    }
    for c in children(n, false) {
        prop_snapshot_reads(c, caught, locals, out);
    }
}
/// R-8: one site's props, for `sure_parts`: the props value's name and the site's `(field, value)` pairs
type SiteArgs<'s, 'a> = Option<(&'s str, &'s [(String, &'a Expr, EId)])>;
#[derive(PartialEq)]
enum CV {
    B(bool),
    N(f64),
    S(String),
    Nil,
}
impl CV {
    fn truthy(&self) -> bool {
        match self {
            CV::B(b) => *b,
            CV::N(n) => *n != 0.0,
            CV::S(s) => !s.is_empty(),
            CV::Nil => false,
        }
    }
}
/// a value known at this site: a literal, a prop the site binds to a literal, and `!`, `==`, `!=`, `&&`, `||` over them
fn const_eval(e: &Expr, site: SiteArgs) -> Option<CV> {
    match &e.k {
        ExprKind::Lit(l) => Some(match l {
            Lit::Bool(b) => CV::B(*b),
            Lit::Num(n) => CV::N(*n),
            Lit::Str(s) => CV::S(s.clone()),
            Lit::Null | Lit::Undefined => CV::Nil,
        }),
        ExprKind::Member { o, p, .. } => {
            let (root, args) = site?;
            if !matches!(&o.k, ExprKind::Id(r) if r == root) {
                return None;
            }
            let (_, v, _) = args.iter().find(|(f, _, _)| f == p)?;
            if matches!(v.k, ExprKind::Lit(_)) { const_eval(v, None) } else { None }
        }
        ExprKind::Un { op, e } if op == "!" => const_eval(e, site).map(|v| CV::B(!v.truthy())),
        ExprKind::Bin { op, l, r } => match op.as_str() {
            "==" | "===" => Some(CV::B(const_eval(l, site)? == const_eval(r, site)?)),
            "!=" | "!==" => Some(CV::B(const_eval(l, site)? != const_eval(r, site)?)),
            "&&" => { let a = const_eval(l, site)?; if !a.truthy() { Some(a) } else { const_eval(r, site) } }
            "||" => { let a = const_eval(l, site)?; if a.truthy() { Some(a) } else { const_eval(r, site) } }
            _ => None,
        },
        _ => None,
    }
}
/// R-8: the parts of `e` that every evaluation reads: the left of `&&`, `||`, `??` and the test of `?:`, and what
/// they lead to only when the site's props decide it (`col == "done" && props.full` reads `props.full` only in the done
/// column)
fn sure_parts<'a>(e: &'a Expr, site: SiteArgs, out: &mut Vec<&'a Expr>) {
    match &e.k {
        ExprKind::Bin { op, l, r } if op == "&&" || op == "||" || op == "??" => {
            sure_parts(l, site, out);
            let go = match (op.as_str(), const_eval(l, site)) {
                ("&&", Some(v)) => v.truthy(),
                ("||", Some(v)) => !v.truthy(),
                ("??", Some(v)) => v == CV::Nil,
                _ => false,
            };
            if go {
                sure_parts(r, site, out);
            }
        }
        ExprKind::If { c, t, f } => {
            sure_parts(c, site, out);
            match const_eval(c, site) {
                Some(v) if v.truthy() => sure_parts(t, site, out),
                Some(_) => sure_parts(f, site, out),
                None => {}
            }
        }
        ExprKind::Fn { .. } => {}
        _ => out.push(e),
    }
}
/// `reads_member` over the parts of `e` that every evaluation reads (`sure_parts`)
fn reads_member_sure(e: &Expr, root: &str, f: &str, site: SiteArgs) -> bool {
    let mut ps = vec![];
    sure_parts(e, site, &mut ps);
    ps.iter().any(|p| match &p.k {
        ExprKind::Bin { l, r, .. } => reads_member_sure(l, root, f, site) || reads_member_sure(r, root, f, site),
        ExprKind::Un { e, .. } => reads_member_sure(e, root, f, site),
        _ => reads_member(p, root, f),
    })
}
/// whether `e` reads `root.f` (or the whole `root`, as a spread or an argument)
fn reads_member(e: &Expr, root: &str, f: &str) -> bool {
    let mut stack = vec![Node::E(e)];
    while let Some(n) = stack.pop() {
        if let Node::E(x) = n {
            match &x.k {
                ExprKind::Member { o, p, .. } => {
                    if let ExprKind::Id(r) = &o.k {
                        if r == root {
                            if p == f {
                                return true;
                            }
                            continue;
                        }
                    }
                }
                ExprKind::Id(r) if r == root => return true,
                _ => {}
            }
        }
        stack.extend(children(n, false));
    }
    false
}
/// AC-3a: the submit buttons of a form's markup (a `<button>` without `type`, or `type="submit"`), not through components.
/// 07 §4: a spread attribute (`{...e}`) passes every field: "*"
fn field_of(name: &str) -> String {
    if name == "..." { "*".into() } else { name.to_string() }
}

/// an argument as a message shows it: `x={…}`, or `{...…}` for a spread
fn arg_show(field: &str) -> String {
    if field == "*" { "{...…}".into() } else { format!("{field}={{…}}") }
}

fn submit_buttons<'a>(ms: &'a [Markup], out: &mut Vec<&'a [Attr]>) {
    for m in ms {
        match &m.kind {
            MarkupKind::El { tag, attrs, children } => {
                if tag == "button" && !attrs.iter().any(|a| a.name == "type" && !matches!(&a.e.k, ExprKind::Lit(Lit::Str(v)) if v == "submit")) {
                    out.push(attrs);
                }
                submit_buttons(children, out);
            }
            MarkupKind::Mif { t, f, .. } => {
                submit_buttons(t, out);
                submit_buttons(f, out);
            }
            MarkupKind::Mfor { body, .. } | MarkupKind::Loading { body, .. } | MarkupKind::Errored { body, .. } | MarkupKind::Portal { body, .. } => submit_buttons(body, out),
            _ => {}
        }
    }
}
/// A node the reference walks generically (`Object.values`): an expression, or a statement inside one.
#[derive(Clone, Copy)]
pub(crate) enum Node<'a> {
    E(&'a Expr),
    S(&'a Stmt),
}
/// The children of a node in the order `Object.values` gives them; `paths`: also a write's target path (an object without
/// `k`, which only a walk over every value reaches).
/// AC-4: an equation's own expression awaits (a call it makes awaits, not a name it reads)
fn own_await(e: &Expr) -> bool {
    let mut stack = vec![Node::E(e)];
    while let Some(n) = stack.pop() {
        if let Node::E(x) = n {
            match &x.k {
                ExprKind::Fn { .. } | ExprKind::ServerFn { .. } | ExprKind::Peek(_) => continue,
                ExprKind::Await { .. } => return true,
                _ => {}
            }
        }
        stack.extend(children(n, false));
    }
    false
}

pub(crate) fn children<'a>(n: Node<'a>, paths: bool) -> Vec<Node<'a>> {
    let mut out = vec![];
    let ss = |out: &mut Vec<Node<'a>>, ss: &'a [Stmt]| out.extend(ss.iter().map(Node::S));
    match n {
        Node::E(e) => match &e.k {
            ExprKind::Lit(_) | ExprKind::Id(_) | ExprKind::Use(_) | ExprKind::StyleMap { .. } => {}
            ExprKind::Bin { l, r, .. } => out.extend([Node::E(l), Node::E(r)]),
            ExprKind::Un { e, .. } | ExprKind::Peek(e) | ExprKind::Latest(e) | ExprKind::Pending(e) | ExprKind::Spread(e) | ExprKind::Omit { e, .. } | ExprKind::Throw(e) => out.push(Node::E(e)),
            ExprKind::Pre { init, .. } => out.extend(init.iter().map(|x| Node::E(x))),
            ExprKind::Await { e, init, .. } => {
                out.push(Node::E(e));
                out.extend(init.iter().map(|x| Node::E(x)));
            }
            ExprKind::If { c, t, f } => out.extend([Node::E(c), Node::E(t), Node::E(f)]),
            ExprKind::Tpl(parts) => out.extend(parts.iter().filter_map(|p| if let TplPart::Expr(e) = p { Some(Node::E(e)) } else { None })),
            ExprKind::Member { o, .. } => out.push(Node::E(o)),
            ExprKind::Index { o, i, .. } => out.extend([Node::E(o), Node::E(i)]),
            ExprKind::Call { f, args } => {
                out.push(Node::E(f));
                out.extend(args.iter().map(Node::E));
            }
            ExprKind::Arr(items) => out.extend(items.iter().map(Node::E)),
            ExprKind::Rec(fields) => out.extend(fields.iter().map(|f| match f {
                Field::Kv { v, .. } => Node::E(v),
                Field::Spread(e) => Node::E(e),
            })),
            ExprKind::Fn { body, stmts, .. } => {
                out.push(Node::E(body));
                if let Some(s) = stmts {
                    ss(&mut out, s);
                }
            }
            ExprKind::Draft { seed, body } => {
                out.push(Node::E(seed));
                ss(&mut out, body);
            }
            ExprKind::Catch { e, alt, .. } => out.extend([Node::E(e), Node::E(alt)]),
            ExprKind::ServerFn { body, .. } => ss(&mut out, body),
        },
        Node::S(s) => match &s.k {
            StmtKind::Write { target, e } | StmtKind::Optimistic { target, e } => {
                if paths {
                    out.extend(target.path.iter().filter_map(|p| if let PathSeg::Expr(x) = p { Some(Node::E(x)) } else { None }));
                }
                out.push(Node::E(e));
            }
            StmtKind::Let { e, .. } | StmtKind::Expr(e) | StmtKind::Throw(e) => out.push(Node::E(e)),
            StmtKind::Refresh(_) | StmtKind::Affects(_) => {}
            StmtKind::Action(body) => ss(&mut out, body),
            StmtKind::Sif { c, t, f } => {
                out.push(Node::E(c));
                ss(&mut out, t);
                ss(&mut out, f);
            }
            StmtKind::Return(e) => out.extend(e.iter().map(Node::E)),
            StmtKind::Try { body, handler, fin, .. } => {
                ss(&mut out, body);
                if let Some(h) = handler {
                    ss(&mut out, h);
                }
                if let Some(f) = fin {
                    ss(&mut out, f);
                }
            }
        },
    }
    out
}

// ---------------------------------------------------------------- free names
/// Free identifiers of an expression (`pre:x` for `pre x`), minus names bound inside it.
pub(crate) fn free_names(e: &Expr, bound: &HashSet<String>, out: &mut IndexSet<String>) {
    let go = |x: &Expr, out: &mut IndexSet<String>| free_names(x, bound, out);
    match &e.k {
        ExprKind::Lit(_) | ExprKind::Use(_) => {}
        ExprKind::Id(n) => {
            if !bound.contains(n) {
                out.insert(n.clone());
            }
        }
        ExprKind::Pre { name, .. } => {
            if !bound.contains(name) {
                out.insert(format!("pre:{}", name));
            }
        }
        ExprKind::Peek(x) => go(x, out),
        ExprKind::Await { e, init, .. } => {
            go(e, out);
            if let Some(i) = init {
                go(i, out);
            }
        }
        ExprKind::Latest(x) | ExprKind::Pending(x) | ExprKind::Un { e: x, .. } | ExprKind::Spread(x) | ExprKind::Omit { e: x, .. } => go(x, out),
        ExprKind::Bin { l, r, .. } => {
            go(l, out);
            go(r, out);
        }
        ExprKind::If { c, t, f } => {
            go(c, out);
            go(t, out);
            go(f, out);
        }
        ExprKind::Tpl(parts) => {
            for p in parts {
                if let TplPart::Expr(x) = p {
                    go(x, out);
                }
            }
        }
        ExprKind::Member { o, .. } => go(o, out),
        ExprKind::Index { o, i, .. } => {
            go(o, out);
            go(i, out);
        }
        ExprKind::Call { f, args } => {
            go(f, out);
            for a in args {
                go(a, out);
            }
        }
        ExprKind::Arr(items) => {
            for a in items {
                go(a, out);
            }
        }
        ExprKind::Rec(fields) => {
            for f in fields {
                match f {
                    Field::Kv { v, .. } => go(v, out),
                    Field::Spread(x) => go(x, out),
                }
            }
        }
        ExprKind::Fn { params, body, stmts } => {
            let mut b = bound.clone();
            b.extend(params.iter().cloned());
            free_names(body, &b, out);
            if let Some(ss) = stmts {
                free_names_stmts(ss, &b, out);
            }
        }
        ExprKind::Draft { seed, body } => {
            go(seed, out);
            let mut b = bound.clone();
            b.insert("d".into());
            free_names_stmts(body, &b, out);
        }
        ExprKind::Throw(x) => go(x, out),
        ExprKind::Catch { e, name, alt, .. } => {
            go(e, out);
            match name {
                Some(n) => {
                    let mut b = bound.clone();
                    b.insert(n.clone());
                    free_names(alt, &b, out);
                }
                None => free_names(alt, bound, out),
            }
        }
        ExprKind::StyleMap { .. } | ExprKind::ServerFn { .. } => {}
    }
}
pub(crate) fn free_names_stmts(ss: &[Stmt], bound0: &HashSet<String>, out: &mut IndexSet<String>) {
    let mut bound = bound0.clone();
    for s in ss {
        match &s.k {
            StmtKind::Let { name, e, .. } => {
                free_names(e, &bound, out);
                bound.insert(name.clone());
            }
            StmtKind::Write { target, e } | StmtKind::Optimistic { target, e } => {
                if !target.is_ctx() && !bound.contains(&target.name) {
                    out.insert(target.name.clone());
                }
                for p in &target.path {
                    if let PathSeg::Expr(x) = p {
                        free_names(x, &bound, out);
                    }
                }
                free_names(e, &bound, out);
            }
            StmtKind::Expr(e) | StmtKind::Throw(e) => free_names(e, &bound, out),
            StmtKind::Return(e) => {
                if let Some(e) = e {
                    free_names(e, &bound, out);
                }
            }
            StmtKind::Refresh(n) | StmtKind::Affects(n) => {
                if !bound.contains(n) {
                    out.insert(n.clone());
                }
            }
            StmtKind::Action(body) => free_names_stmts(body, &bound, out),
            StmtKind::Sif { c, t, f } => {
                free_names(c, &bound, out);
                free_names_stmts(t, &bound, out);
                free_names_stmts(f, &bound, out);
            }
            StmtKind::Try { body, catch_name, handler, fin, .. } => {
                free_names_stmts(body, &bound, out);
                if let Some(h) = handler {
                    let mut b = bound.clone();
                    if let Some(n) = catch_name {
                        b.insert(n.clone());
                    }
                    free_names_stmts(h, &b, out);
                }
                if let Some(f) = fin {
                    free_names_stmts(f, &bound, out);
                }
            }
        }
    }
}
/// A closure whose body makes another closure (O-3: what calling it returns may hold one).
fn contains_fn(f: &Expr) -> bool {
    fn any(n: Node) -> bool {
        children(n, true).into_iter().any(|c| matches!(c, Node::E(Expr { k: ExprKind::Fn { .. }, .. })) || any(c))
    }
    any(Node::E(f))
}
fn names_of(e: &Expr) -> IndexSet<String> {
    let mut out = IndexSet::new();
    free_names(e, &HashSet::new(), &mut out);
    out
}
fn strip_pre(n: &str) -> &str {
    n.strip_prefix("pre:").unwrap_or(n)
}
/// Free names outside `peek` — the reads that make an initializer a snapshot (E-4).
fn reads_outside_peek(n: Node, out: &mut IndexSet<String>) {
    match n {
        Node::E(Expr { k: ExprKind::Peek(_), .. }) | Node::E(Expr { k: ExprKind::Fn { .. }, .. }) => {}
        Node::E(Expr { k: ExprKind::Id(name), .. }) => {
            out.insert(name.clone());
        }
        Node::E(Expr { k: ExprKind::Pre { name, .. }, .. }) => {
            out.insert(name.clone());
        }
        _ => {
            for c in children(n, false) {
                reads_outside_peek(c, out);
            }
        }
    }
}
/// `map(xs, x => ({…}))` / `xs.map(x => ({…}))`
fn maps_into_records(e: &Expr) -> bool {
    let ExprKind::Call { f, args } = &e.k else { return false };
    let fn_arg = match &f.k {
        ExprKind::Id(n) if n == "map" => args.get(1),
        ExprKind::Member { p, .. } if p == "map" => args.first(),
        _ => None,
    };
    matches!(fn_arg, Some(Expr { k: ExprKind::Fn { stmts: None, body, .. }, .. }) if matches!(&body.k, ExprKind::Rec(_)))
}
/// 12 SF-1d: the server fn a declaration's value is — itself, or wrapped by calls.
pub fn unwrap_server(e: &Expr) -> Option<&Expr> {
    match &e.k {
        ExprKind::ServerFn { .. } => Some(e),
        ExprKind::Call { args, .. } => {
            let inner: Vec<&Expr> = args.iter().filter_map(unwrap_server).collect();
            if inner.len() == 1 { Some(inner[0]) } else { None }
        }
        _ => None,
    }
}
fn js_string(s: &str) -> String {
    serde_json::Value::String(s.to_string()).to_string()
}
/// A short rendering of an expression, for messages.
/// W-1a: the methods that change an array in place. Not a Map's or a Set's (`set`, `add`, `delete`, `clear`): without
/// types those names are as often a record of actions (`reg.add(row)`, S-region-7).
const MUTATING_METHODS: [&str; 9] = ["push", "pop", "shift", "unshift", "splice", "sort", "reverse", "fill", "copyWithin"];
pub fn show(e: &Expr) -> String {
    match &e.k {
        ExprKind::Lit(l) => match l {
            Lit::Undefined => "undefined".into(),
            Lit::Null => "null".into(),
            Lit::Bool(b) => b.to_string(),
            Lit::Num(n) => js_number(*n),
            Lit::Str(s) => js_string(s),
        },
        ExprKind::Id(n) => n.clone(),
        ExprKind::Member { o, p, .. } => format!("{}.{}", show(o), p),
        ExprKind::Call { f, .. } => format!("{}(…)", show(f)),
        ExprKind::Await { e, .. } => format!("await {}", show(e)),
        ExprKind::Latest(e) => format!("latest {}", show(e)),
        ExprKind::Peek(e) => format!("peek {}", show(e)),
        ExprKind::Throw(e) => format!("throw {}", show(e)),
        ExprKind::Index { o, .. } => format!("{}[…]", show(o)),
        ExprKind::Use(n) => format!("use {}", n),
        ExprKind::Catch { e, .. } => format!("{} catch …", show(e)),
        ExprKind::Tpl(_) => "`…`".into(),
        ExprKind::Bin { op, l, r } => format!("{} {} {}", show(l), op, show(r)),
        ExprKind::If { c, .. } => format!("{} ? … : …", show(c)),
        _ => "…".into(),
    }
}
pub fn js_number(n: f64) -> String {
    if n.is_nan() {
        "null".into()
    } else if n.fract() == 0.0 && n.abs() < 1e21 {
        format!("{}", n as i128)
    } else {
        format!("{}", n)
    }
}

// ---------------------------------------------------------------- the checker

#[derive(Clone)]
struct Step {
    f: Option<Catch>,
    p: Option<Catch>,
}
#[derive(Clone)]
struct PFEntry {
    chain: Vec<Step>,
    term: Option<(i64, String)>,
}
#[derive(Clone)]
struct Item {
    cls: String,
    line: i64,
    what: String,
}
#[derive(Clone)]
struct Req {
    name: String,
    line: i64,
    what: String,
}
#[derive(Clone, Default)]
struct Esc {
    fails: Vec<Item>,
    reqs: Vec<Req>,
}
fn ck(c: &Option<Catch>) -> String {
    match c {
        None => "-".into(),
        Some(Catch::All) => "*".into(),
        Some(Catch::Set(s)) => {
            let mut v: Vec<&String> = s.iter().collect();
            v.sort();
            v.into_iter().cloned().collect::<Vec<_>>().join("|")
        }
    }
}
fn chain_key(c: &[Step]) -> String {
    c.iter().map(|x| format!("{}~{}", ck(&x.f), ck(&x.p))).collect::<Vec<_>>().join("/")
}
fn dedupe_chains(xs: Vec<Vec<Step>>) -> Vec<Vec<Step>> {
    let mut seen = HashSet::new();
    xs.into_iter().filter(|x| seen.insert(chain_key(x))).collect()
}
fn dedupe_entries(xs: Vec<PFEntry>) -> Vec<PFEntry> {
    let mut seen = HashSet::new();
    xs.into_iter()
        .filter(|x| {
            let term = match &x.term {
                None => "null".to_string(),
                Some((l, n)) => format!("{{\"line\":{},\"name\":{}}}", l, js_string(n)),
            };
            seen.insert(chain_key(&x.chain) + &term)
        })
        .collect()
}
fn esc_f(chain: &[Step], cls: &str) -> bool {
    !chain.iter().any(|s| s.f.as_ref().is_some_and(|f| f.caught(cls)))
}
fn esc_p(chain: &[Step], name: &str) -> bool {
    !chain.iter().any(|s| match &s.p {
        Some(Catch::All) => true,
        Some(Catch::Set(p)) => p.contains(name),
        None => false,
    })
}
fn meet(a: Catch, b: &Catch) -> Catch {
    match (a, b) {
        (Catch::All, b) => b.clone(),
        (a, Catch::All) => a,
        (Catch::Set(a), Catch::Set(b)) => Catch::Set(a.into_iter().filter(|x| b.contains(x)).collect()),
    }
}
fn along(chain: &[Step], f: bool) -> Catch {
    let mut out = IndexSet::new();
    for st in chain {
        let c = if f { &st.f } else { &st.p };
        match c {
            Some(Catch::All) => return Catch::All,
            Some(Catch::Set(s)) => out.extend(s.iter().cloned()),
            None => {}
        }
    }
    Catch::Set(out)
}

#[derive(Clone)]
enum Via {
    Reader(RId),
    Arg { comp: RId, field: String, site: RId },
    Action { line: i64, name: String },
}
#[derive(Clone)]
struct Occ {
    comp: RId,
    field: String,
    pre: Vec<Step>,
    via: Via,
}

struct UseRec {
    region: RId,
    name: String,
    line: i64,
    display: String,
}
struct ReaderRec<'a> {
    region: RId,
    e: &'a Expr,
    env: EId,
    line: i64,
}
/// R-8: an event handler on an element, with the element's attributes (its `disabled` covers the handler).
struct HandlerRec<'a> {
    attrs: &'a [Attr],
    /// the element's children: a `<form>`'s submit buttons cover its `onSubmit` (AC-3a)
    kids: &'a [Markup],
    h: &'a Expr,
    env: EId,
    region: RId,
    line: i64,
    what: String,
    /// a callback prop's: the component it is given to
    comp: Option<RId>,
}
struct AppRec<'a> {
    comp: RId,
    site: RId,
    line: i64,
    tag: String,
    args: Vec<(String, &'a Expr, EId)>,
    /// every attribute, handlers too (O-3)
    passed: Vec<(String, &'a Expr, EId)>,
}
struct ActionRec<'a> {
    name: String,
    body: &'a [Stmt],
    env: EId,
    line: i64,
}
struct Provision<'a> {
    key: String,
    e: &'a Expr,
    env: EId,
}
enum Later<'a> {
    Content { ms: &'a [Markup], env: EId, anc: Vec<String> },
    Provide { name: String, e: &'a Expr, env: EId, line: i64, contract: (IndexSet<String>, IndexSet<String>) },
    RowFails { name: String, env: EId, fw: Option<String>, written: String, line: i64 },
    Escape { target: &'a Target, e: &'a Expr, tsym: Option<SId>, env: EId, line: i64 },
}

pub struct Opts<'a> {
    pub sigs: &'a IndexMap<String, ModSig>,
    pub file: Option<String>,
    pub declarations: &'a IndexMap<String, Vec<JsDecl>>,
    /// CN-3d: a client-only build (no SSR): a first load nothing holds shows nothing, so every reader that can have
    /// no value yet needs a `loading` region above it, as a client question's reader does (SV-7b).
    pub spa: bool,
}

pub struct Checker<'a> {
    /// RG-4e: the expression each tag that may apply a component prop stands for (`props.icon`, `Icon`), made before the walk
    tag_exprs: &'a HashMap<String, Expr>,
    /// RG-4e: component props read where they may be — applied, passed on, bound by destructuring
    allowed: HashSet<*const Expr>,
    /// RG-4e: presence tests of a component prop: not where it is applied
    tests: HashSet<*const Expr>,
    /// MO-11f: the components in a factory call's arguments (values there, not reads), and each factory's, by its symbol
    value_ids: HashSet<*const Expr>,
    factory_trees: HashMap<SId, Vec<VTree>>,
    /// MO-11f: the factories being expanded, per walk (markup, content, shape); a factory may be given itself (C-1 reports it)
    expanding: [HashSet<SId>; 3],
    /// AC-1g: local type aliases of a plain value
    scalar_aliases: HashSet<String>,
    /// MO-10d: CN-3e asks what may hold, where a foreign reader counts (R-8 asks what may be absent, where it does not)
    holds_mode: Cell<bool>,
    pub diags: Vec<Diagnostic>,
    pub model: ModelBuilder,
    opts: Opts<'a>,
    root_env: Option<EId>,
    line: i64,
    seq: usize,
    uses: Vec<UseRec>,
    readers: Vec<ReaderRec<'a>>,
    /// CN-3e: `loading on(…)` regions (the region made, its `on`) and effect inputs, by where they are.
    load_ons: Vec<ReaderRec<'a>>,
    effect_ins: Vec<ReaderRec<'a>>,
    handlers: Vec<HandlerRec<'a>>,
    /// R-8: a callback prop given to a component (`onMove={(…) => …}`): it runs on the child's click
    comp_handlers: Vec<HandlerRec<'a>>,
    apps: Vec<AppRec<'a>>,
    actions: Vec<ActionRec<'a>>,
    provisions: Vec<Provision<'a>>,
    /// MO-1d: the symbols import declarations bound, which no declaration in a nested block may shadow.
    import_syms: HashSet<SId>,
    later: Vec<Later<'a>>,
    comp_syms: HashMap<RId, SId>,
    rows_busy: HashSet<String>,
    /// O-3: per component, the props it stores where they outlive it — "d:<depth>" (a source), "p:<key>" (a provision above)
    retains: HashMap<RId, IndexMap<String, IndexSet<String>>>,
    regions: Vec<Region>,
    syms: Vec<Sym<'a>>,
    envs: Vec<Env>,
    awaited_calls: HashSet<*const Expr>,
    server_exprs: HashMap<*const Expr, SId>,
    literal_writes: HashMap<SId, (&'a Lit, Vec<&'a Stmt>)>,
    stmt_awaits: HashSet<*const Expr>,
    shapes: HashMap<SId, Option<Shape>>,
    // the application tree (resolve_tree), kept for the signature's component summaries
    occ: Vec<Occ>,
    r_memo: HashMap<RId, Vec<Vec<Step>>>,
    r_busy: HashSet<RId>,
    pf_memo: HashMap<(RId, String), Vec<PFEntry>>,
    pf_busy: HashSet<(RId, String)>,
    esc_memo: HashMap<Option<RId>, Esc>,
    esc_busy: HashSet<Option<RId>>,
    reader_f: Vec<(RId, &'a Expr, i64, Fails)>,
    arg_r: Vec<(usize, String)>,
    arg_f: Vec<(usize, String, Fails)>,
}

pub struct CheckResult {
    pub diags: Vec<Diagnostic>,
    pub sig: ModSig,
    pub model: serde_json::Value,
}

/// RG-4e: an expression for each tag that may apply a component prop — `props.icon` (a dotted tag), `Icon` (a capitalised
/// one) — so a reader of it lives as long as the program.
fn tag_exprs(p: &Program) -> HashMap<String, Expr> {
    fn decls(ds: &[Decl], out: &mut HashMap<String, Expr>) {
        for d in ds {
            if let Decl::Component { decls: inner, view, .. } = d {
                decls(inner, out);
                markup(view, out);
            }
        }
    }
    fn markup(ms: &[Markup], out: &mut HashMap<String, Expr>) {
        for m in ms {
            match &m.kind {
                MarkupKind::El { tag, children, .. } => {
                    if let Some(i) = tag.find('.') {
                        let e = Expr::new(ExprKind::Member { o: Box::new(Expr::new(ExprKind::Id(tag[..i].to_string()), Span::NONE)), p: tag[i + 1..].to_string(), opt: false }, Span::NONE);
                        out.entry(tag.clone()).or_insert(e);
                    } else if is_upper_tag(tag) {
                        out.entry(tag.clone()).or_insert_with(|| Expr::new(ExprKind::Id(tag.clone()), Span::NONE));
                    }
                    markup(children, out);
                }
                MarkupKind::Mif { t, t_decls, f, f_decls, .. } => {
                    decls(t_decls, out);
                    decls(f_decls, out);
                    markup(t, out);
                    markup(f, out);
                }
                MarkupKind::Mfor { decls: d, body, .. } | MarkupKind::Portal { decls: d, body, .. } => {
                    decls(d, out);
                    markup(body, out);
                }
                MarkupKind::Loading { fallback, decls: d, body, .. } | MarkupKind::Errored { fallback, decls: d, body, .. } => {
                    decls(d, out);
                    markup(fallback, out);
                    markup(body, out);
                }
                _ => {}
            }
        }
    }
    let mut out = HashMap::new();
    decls(&p.decls, &mut out);
    markup(&p.view, &mut out);
    out
}

pub fn check_with_signature(p: &Program, opts: Opts) -> CheckResult {
    let file = opts.file.clone().unwrap_or_else(|| "main.rx".into());
    let tags = tag_exprs(p);
    let mut c = Checker::new(opts, &tags);
    c.run(p);
    let sig = c.signature(p);
    let model = c.build_model(&file);
    CheckResult { diags: c.diags, sig, model }
}

pub struct Checked {
    pub diags: Vec<Diagnostic>,
    pub sigs: IndexMap<String, ModSig>,
    pub models: IndexMap<String, serde_json::Value>,
}
/// CN-4b / MO-3: check every module of a program, dependencies first, each against its imports' signatures only.
pub fn check_modules(set: &ModuleSet, spa: bool) -> Checked {
    let mut sigs: IndexMap<String, ModSig> = set.signatures.clone();
    let mut diags = set.diags.clone();
    let mut models = IndexMap::new();
    for path in &set.order {
        let r = check_with_signature(&set.programs[path], Opts { sigs: &sigs, file: Some(path.clone()), declarations: &set.declarations, spa });
        diags.extend(r.diags);
        sigs.insert(path.clone(), r.sig);
        models.insert(path.clone(), r.model);
    }
    Checked { diags, sigs, models }
}

impl<'a> Checker<'a> {
    pub fn new(opts: Opts<'a>, tag_exprs: &'a HashMap<String, Expr>) -> Self {
        Checker {
            tag_exprs,
            allowed: HashSet::new(),
            tests: HashSet::new(),
            holds_mode: Cell::new(false),
            value_ids: HashSet::new(),
            factory_trees: HashMap::new(),
            expanding: Default::default(),
            diags: vec![],
            model: ModelBuilder::default(),
            opts,
            root_env: None,
            line: 1,
            seq: 0,
            uses: vec![],
            readers: vec![],
            load_ons: vec![],
            effect_ins: vec![],
            handlers: vec![],
            comp_handlers: vec![],
            apps: vec![],
            actions: vec![],
            scalar_aliases: HashSet::new(),
            provisions: vec![],
            import_syms: HashSet::new(),
            later: vec![],
            comp_syms: HashMap::new(),
            rows_busy: HashSet::new(),
            retains: HashMap::new(),
            regions: vec![],
            syms: vec![],
            envs: vec![],
            awaited_calls: HashSet::new(),
            server_exprs: HashMap::new(),
            literal_writes: HashMap::new(),
            stmt_awaits: HashSet::new(),
            shapes: HashMap::new(),
            occ: vec![],
            r_memo: HashMap::new(),
            r_busy: HashSet::new(),
            pf_memo: HashMap::new(),
            pf_busy: HashSet::new(),
            esc_memo: HashMap::new(),
            esc_busy: HashSet::new(),
            reader_f: vec![],
            arg_r: vec![],
            arg_f: vec![],
        }
    }

    /// W-1a: `xs.push(x)` on a value reached from a source, an equation, props or a context changes it in place, outside
    /// its writer: no reader is told, and a store drops the write (Solid's STORE_WRITE_OUTSIDE_SETTER, in dev only).
    fn mutating_call(&mut self, o: &Expr, p: &str, env: EId, ctx: Ctx) {
        let mut r = o;
        while let ExprKind::Member { o, .. } | ExprKind::Index { o, .. } = &r.k {
            r = o;
        }
        let (kind, imported) = match &r.k {
            ExprKind::Use(_) => (Some(SymKind::Context), false),
            ExprKind::Id(n) => match self.lookup(env, n) {
                Some(s) => (Some(self.syms[s].kind), self.syms[s].imported.is_some()),
                None => (None, false),
            },
            _ => (None, false),
        };
        if !matches!(kind, Some(SymKind::Source | SymKind::Eq | SymKind::Props | SymKind::Context)) {
            return;
        }
        let (recv, root) = (show(o), show(r));
        let own = kind == Some(SymKind::Source) && !imported;
        if own && ctx.imperative {
            self.err("MUTATING_METHOD", "W-1a", format!("{recv}.{p}(…) changes {root}'s value in place, where no reader sees it and a store drops it: only `:=` and `guess` write a source — write it explicitly, changing the draft in a block, `{recv} := v => {{ v.{p}(…) }}` (W-6)"));
        } else {
            let owner = if own { String::new() } else { format!(", or call an action {root}'s owner passes that writes it (O-4)") };
            self.err("MUTATING_METHOD", "W-1a", format!("{recv}.{p}(…) changes {root}'s value in place, where no reader sees it: compute a changed copy (`[...xs, x]`, `xs.toSorted()`, `xs.toSpliced(…)`){owner}"));
        }
    }
    /// W-6: `xs := v => v.push(x)` writes what `push` returns (a length), not the changed draft: a draft is changed in a
    /// block, which returns nothing (Solid's setter keeps the draft when its function returns nothing).
    fn draft_return(&mut self, name: &str, e: &Expr) {
        let ExprKind::Fn { params, body, stmts: None } = &e.k else { return };
        let ExprKind::Call { f, .. } = &body.k else { return };
        let ExprKind::Member { o, p: m, .. } = &f.k else { return };
        if !MUTATING_METHODS.contains(&m.as_str()) {
            return;
        }
        let mut r: &Expr = o;
        while let ExprKind::Member { o, .. } | ExprKind::Index { o, .. } = &r.k {
            r = o;
        }
        let ExprKind::Id(root) = &r.k else { return };
        if !params.contains(root) {
            return;
        }
        let ps = if params.len() == 1 { params[0].clone() } else { format!("({})", params.join(", ")) };
        self.err(
            "MUTATING_METHOD",
            "W-6",
            format!("{name} := {ps} => {} writes what {m} returns, not the changed {root}: a function that returns a value replaces the slot. Change the draft in a block, `{name} := {ps} => {{ {}.{m}(…) }}`, which returns nothing and writes the changed draft", show(body), show(o)),
        );
    }
    /// W-6 (#113): a functional write's function computes a value or changes its draft; an action called in it is refused
    /// (ACTION_IN_SETTER), once per action, in the order the reference's walk over every value meets the calls.
    fn action_in_setter(&mut self, shown: &str, e: &Expr, env: EId) {
        let ExprKind::Fn { body, stmts, .. } = &e.k else { return };
        let mut found: Vec<String> = vec![];
        let mut stack: Vec<Node> = match stmts {
            Some(ss) => ss.iter().rev().map(Node::S).collect(),
            None => vec![Node::E(body)],
        };
        while let Some(n) = stack.pop() {
            if let Node::E(x) = n {
                if let ExprKind::Call { f, .. } = &x.k {
                    if let ExprKind::Id(name) = &f.k {
                        if self.lookup(env, name).is_some_and(|s| self.syms[s].kind == SymKind::Action) && !found.contains(name) {
                            found.push(name.clone());
                        }
                    }
                }
            }
            let mut cs = children(n, true);
            cs.reverse();
            stack.extend(cs);
        }
        for n in found {
            self.err("ACTION_IN_SETTER", "W-6", format!("{n}(…) is called inside the function written to {shown}: a functional write computes the new value or changes its draft (W-6), and an action called there starts in the middle of the write, so what it holds and what lands with it is unclear — call {n} from the handler or action around the write (`let v = …; {shown} := v; {n}(v)`)"));
        }
    }
    fn err(&mut self, code: &str, rule: &str, msg: String) {
        let line = self.line;
        if !self.diags.iter().any(|d| d.code == code && d.line == line && d.msg == msg) {
            self.diags.push(Diagnostic { code: code.into(), rule: rule.into(), line, msg, file: self.opts.file.clone() });
        }
    }
    fn region(&mut self, parent: Option<RId>, kind: &'static str, component: bool, name: Option<String>) -> RId {
        let id = self.seq;
        self.seq += 1;
        let r = self.regions.len();
        let depth = parent.map(|p| self.regions[p].depth + 1).unwrap_or(0);
        let comp = if component { Some(r) } else { parent.and_then(|p| self.regions[p].component) };
        self.regions.push(Region { id, depth, parent, component: comp, is_component_root: component, provides: IndexSet::new(), catches: None, kids: None, kids_field: None, comp_fields: None, js: false, sig: None });
        self.model.region(id, kind, parent.map(|p| self.regions[p].id), name);
        r
    }
    fn env(&mut self, parent: Option<EId>, region: RId) -> EId {
        self.envs.push(Env { vars: IndexMap::new(), parent, region });
        self.envs.len() - 1
    }
    fn lookup(&self, env: EId, n: &str) -> Option<SId> {
        let mut e = Some(env);
        while let Some(i) = e {
            if let Some(&s) = self.envs[i].vars.get(n) {
                return Some(s);
            }
            e = self.envs[i].parent;
        }
        None
    }
    // R-1a applies to declared equations, including imports. A ref
    // parameter can instead stand for a source containing a promise.
    fn equation_operand(&self, e: &Expr, env: EId) -> bool {
        let ExprKind::Id(name) = &e.k else { return false };
        self.lookup(env, name).is_some_and(|s| self.syms[s].kind == SymKind::Eq && !self.syms[s].param)
    }
    fn new_sym(&mut self, s: Sym<'a>) -> SId {
        self.syms.push(s);
        self.syms.len() - 1
    }
    /// A constant (`let`, a parameter, a row binding): bound, not part of the model.
    fn set_value(&mut self, env: EId, name: &str, line: i64) {
        let region = self.envs[env].region;
        let s = self.new_sym(Sym::new(SymKind::Value, name, region, line));
        self.envs[env].vars.insert(name.to_string(), s);
    }
    /// CP-6: a symbol bound in `env`, recorded for the model.
    fn bind(&mut self, env: EId, name: &str, sym: Sym<'a>) -> SId {
        let kind = sym.kind;
        let s = self.new_sym(sym);
        self.envs[env].vars.insert(name.to_string(), s);
        self.model.sym(s, kind.as_str());
        s
    }
    fn reg(&self, env: EId) -> RId {
        self.envs[env].region
    }
    /// CP-6: a computation the walk enters.
    fn comp<F: FnOnce(&mut Self)>(&mut self, kind: &'static str, env: EId, name: Option<String>, at: Option<String>, f: F) {
        let region = self.regions[self.reg(env)].id;
        let saved = self.model.within(kind, region, self.line, name, at);
        f(self);
        self.model.leave(saved);
    }
    fn read(&mut self, s: SId, ctx: Ctx, pre: bool, field: Option<&str>) {
        let kind = self.syms[s].kind.as_str();
        self.model.read(s, kind, ctx.imperative, pre, field);
    }
    pub fn build_model(&self, file: &str) -> serde_json::Value {
        self.model.build(file, |i| {
            let s = &self.syms[i];
            ModelSymbol {
                name: s.name.clone(),
                kind: s.kind.as_str(),
                region: self.regions[s.region].id,
                line: s.line,
                question: if s.kind == SymKind::Source { Some(s.question) } else { None },
                io: s.io,
                from: s.imported.clone(),
            }
        })
    }

    pub fn run(&mut self, p: &'a Program) {
        let r = self.region(None, "program", false, None);
        let root = self.env(None, r);
        self.root_env = Some(root);
        if p.legacy_view == Some(true) {
            self.line = p.view.first().and_then(|m| m.line).unwrap_or(1) as i64;
            self.err("TOP_LEVEL_MARKUP", "MO-1c", "markup at a module's top level: a module is declarations; the app's view is a component — `export default component App() { … }`".into());
        }
        self.block(&p.decls, &p.view, root, Ctx::reactive());
        self.later.push(Later::Content { ms: &p.view, env: root, anc: vec![] });
        let mut i = 0;
        while i < self.later.len() {
            let job = std::mem::replace(&mut self.later[i], Later::Content { ms: &[], env: root, anc: vec![] });
            self.run_later(job);
            i += 1;
        }
        self.retained();
        self.resolve_tree();
        self.loading_on_outside();
        self.snapshot_guards();
        self.held_transient_reads();
        self.guess_while_loading();
    }
    fn run_later(&mut self, job: Later<'a>) {
        match job {
            Later::Content { ms, env, anc } => self.content_check(ms, env, &anc),
            Later::Escape { target, e, tsym, env, line } => {
                self.line = line;
                self.escape(target, e, tsym, env);
            }
            Later::Provide { name, e, env, line, contract } => {
                let rows = self.rows_of(e, env);
                let f = self.fails_of(e, env, false, &HashMap::new());
                self.line = line;
                for r in rows {
                    if !contract.0.contains(&r) {
                        self.err("ROW_NARROWER_THAN_INFERRED", "RG-7e", format!("context {} is declared without `{}`, but this provision is {}", name, r, r));
                    }
                }
                for x in f.cls {
                    if !contract.1.contains("Error") && !contract.1.contains(&x) {
                        self.err("ROW_NARROWER_THAN_INFERRED", "RG-7e", format!("context {} is declared without fails({}), but this provision can fail with {}", name, x, x));
                    }
                }
            }
            Later::RowFails { name, env, fw, written, line } => {
                let Some(s) = self.envs[env].vars.get(&name).copied() else { return };
                if self.syms[s].fails_t.is_none() {
                    return;
                }
                let f = self.sym_fails(s);
                let allowed: Option<Vec<String>> = fw.as_ref().map(|fw| fw[6..fw.len() - 1].split('|').map(|x| js_trim(x).to_string()).filter(|x| !x.is_empty()).collect());
                let all = allowed.as_ref().is_none_or(|a| a.iter().any(|x| x == "Error"));
                if fw.is_none() && f.cls.is_empty() {
                    return;
                }
                for c in f.cls {
                    if fw.is_none() || (!all && !allowed.as_ref().unwrap().contains(&c)) {
                        self.line = line;
                        self.err("ROW_NARROWER_THAN_INFERRED", "CN-4a", format!("{} is declared `{}` but its value also fails with {}", name, written, c));
                    }
                }
            }
        }
    }

    // ---- blocks: declarations, then a view (02 §1, 03) ----
    fn block(&mut self, decls: &'a [Decl], view: &'a [Markup], env: EId, ctx: Ctx) {
        let region = self.reg(env);
        // 1. names (E-7: one declaration per name in a block)
        for d in decls {
            self.line = d.line() as i64;
            if let Decl::Import { names, .. } = d {
                if matches!(d, Decl::Import { resolved: Some(_), .. }) {
                    self.import_rx(d, env);
                } else if matches!(d, Decl::Import { declared: Some(_), .. }) {
                    self.import_declared(d, env);
                }
                if matches!(d, Decl::Import { resolved: Some(_), .. } | Decl::Import { declared: Some(_), .. }) {
                    for n in names {
                        if let Some(&s) = self.envs[env].vars.get(&n.alias) {
                            self.import_syms.insert(s);
                        }
                    }
                    continue;
                }
            }
            match d {
                Decl::Import { names, pure, fails, side, line, .. } => {
                    for n in names {
                        let mut s = Sym::new(SymKind::Import, &n.alias, region, *line as i64);
                        s.io = !pure;
                        s.rejects = Some(fails.clone().unwrap_or_else(|| vec!["Error".into()]).into_iter().collect());
                        s.side = *side;
                        let s = self.bind(env, &n.alias, s);
                        self.import_syms.insert(s);
                    }
                    continue;
                }
                Decl::TypeDecl { name, text, .. } => {
                    // AC-1g: a local alias of a plain value
                    let rhs = text.splitn(2, '=').nth(1).map(|r| r.trim());
                    if text.trim_start().starts_with("type") && rhs.map_or(false, scalar_type) {
                        self.scalar_aliases.insert(name.clone());
                    }
                    continue;
                }
                Decl::Effect { .. } | Decl::Provide { .. } => continue,
                Decl::Context { name, ty, source, dflt, line, exported, .. } => {
                    if self.envs[env].vars.contains_key(name) {
                        self.err("DUPLICATE_DECLARATION", "E-7", format!("{} is declared twice in one block", name));
                    }
                    let contract = if ty.as_ref().is_some_and(|t| ROW_WORDS.is_match(t)) || *exported { Some(contract_of(ty.as_deref())) } else { None };
                    if *source {
                        self.err("SOURCE_CONTEXT", "O-4", format!("context {}: source … is withdrawn (RG-7c, 2026-10-31): what is provided is read beneath it — provide the writes you allow, as actions (`context {}: {{ current: T; set: (v: T) => void }}`)", name, name));
                    }
                    let suffix = if self.regions[region].parent.is_some() {
                        let n = self.seq;
                        self.seq += 1;
                        format!("@{}", n)
                    } else {
                        String::new()
                    };
                    let key = format!("{}#{}{}", self.opts.file.as_deref().unwrap_or("main.rx"), name, suffix);
                    let mut s = Sym::new(SymKind::Context, name, region, *line as i64);
                    s.ctx = Some(CtxInfo { key: key.clone(), source: *source, dflt: dflt.is_some(), contract });
                    self.bind(env, name, s);
                    if let Some(e) = dflt {
                        self.provisions.push(Provision { key, e, env });
                    }
                    continue;
                }
                _ => {}
            }
            let name = d.name().unwrap();
            if let Some(&prev) = self.envs[env].vars.get(name) {
                if self.syms[prev].kind != SymKind::Import {
                    self.err("DUPLICATE_DECLARATION", "E-7", format!("{} is declared twice in one block", name));
                }
            }
            if let Some(shadowed) = self.envs[env].parent.and_then(|p| self.lookup(p, name)) {
                if self.import_syms.contains(&shadowed) {
                    self.err("SHADOWED_IMPORT", "MO-1d", format!("{} shadows the imported {}: rename one (`import {{ {} as … }}`)", name, name, name));
                }
            }
            let kind = match d {
                Decl::Fn { .. } => SymKind::Fn,
                Decl::Component { .. } => SymKind::Comp,
                Decl::Action { .. } => SymKind::Action,
                Decl::Server { .. } => SymKind::Server,
                Decl::Source { .. } => SymKind::Source,
                Decl::Error { .. } => SymKind::ErrClass,
                _ => SymKind::Eq,
            };
            let mut sym = Sym::new(kind, name, region, d.line() as i64);
            let mut server_expr = None;
            match d {
                Decl::Server { params, .. } => sym.params = Some(params.iter().map(|n| SigParam { name: n.clone(), r#ref: false, ty: None }).collect()),
                Decl::Source { question, .. } => sym.question = *question,
                Decl::Action { params, body, .. } => {
                    sym.io = true; // R-io-2: an action is io
                    sym.arity = Some(params.len()); // AC-1f: its parameters
                    sym.waits = Some(action_waits(body)); // AC-1h
                    sym.action_decl = Some(d); // #116
                    sym.decl_env = Some(env);
                }
                Decl::Fn { params, decls: fdecls, .. } => {
                    sym.params = Some(params.iter().map(|p| SigParam { name: p.name.clone(), r#ref: p.r#ref, ty: p.ty.clone() }).collect());
                    sym.instantiating = params.iter().any(|p| p.r#ref) || !fdecls.is_empty();
                    sym.fn_decl = Some(d);
                    sym.decl_env = Some(env);
                }
                Decl::Component { name, props_type, .. } => {
                    sym.comp = Some(d);
                    let r = self.region(Some(region), "component", true, Some(name.clone()));
                    sym.comp_region = Some(r);
                    // RG-4e: the props declared `Component`
                    if let Some(crate::parse::TypeNode::Rec(rec)) = crate::parse::read_type(props_type.as_deref(), &IndexMap::new(), &[]) {
                        self.regions[r].comp_fields = Some(rec.iter().filter(|(_, t, _)| crate::parse::is_component_type(js_trim(t))).map(|(k, _, _)| k.clone()).collect());
                    }
                }
                Decl::Eq { e, key, deferred, .. } => {
                    sym.eq_decl = Some(*deferred);
                    sym.maps_records = key.is_none() && maps_into_records(e);
                    if let ExprKind::Id(n) = &e.k {
                        if let Some(t) = self.lookup(env, n) {
                            if self.syms[t].io {
                                sym.io = true;
                            }
                        }
                    }
                    self.foreign_part(&mut sym, e, env);
                    if sym.foreign == Some(FShape::Comp) {
                        if let ExprKind::Call { f, args, .. } = &e.k {
                            // MO-11f: the bound name is a component
                            let made = match &f.k {
                                ExprKind::Id(n) => self.lookup(env, n).filter(|&t| self.syms[t].kind == SymKind::Fn && self.syms[t].foreign.is_some()),
                                _ => None,
                            };
                            let fails = made.and_then(|t| self.syms[t].js.as_ref().and_then(|j| j.fails.clone())).unwrap_or_else(|| vec!["Error".to_string()]);
                            let at = self.opts.file.as_ref().map(|f| f.split('/').last().unwrap_or("").to_string());
                            // its own body is JS, which may throw (MO-11a)
                            let own = fails.into_iter().map(|cls| Own { cls, what: format!("{}'s root", sym.name), at: at.clone() }).collect();
                            let r = self.region(None, "imported", true, Some(sym.name.clone()));
                            let mut props = IndexMap::new();
                            props.insert("*".to_string(), PropSig { f: Catch::Set(IndexSet::new()), p: Catch::Set(IndexSet::new()), rendered: true, action: None, component: false });
                            self.regions[r].sig = Some(CompSig { own, requires: vec![], props, shape: Some(crate::content::Shape { children_at: vec![vec![]], ..Default::default() }), stored: IndexMap::new() });
                            self.regions[r].js = true;
                            sym.kind = SymKind::Comp;
                            sym.comp_region = Some(r);
                            sym.factory = Some((args.as_slice(), env, made));
                        }
                    }
                    if let Some(sf) = unwrap_server(e) {
                        sym.kind = SymKind::Server;
                        if let ExprKind::ServerFn { params, .. } = &sf.k {
                            sym.params = Some(params.iter().map(|n| SigParam { name: n.clone(), r#ref: false, ty: None }).collect());
                        }
                        server_expr = Some(sf as *const Expr);
                    }
                }
                _ => {}
            }
            let comp_region = if sym.factory.is_some() { None } else { sym.comp_region };
            let s = self.bind(env, name, sym);
            if let Some(r) = comp_region {
                self.comp_syms.insert(r, s);
            }
            if let Some(p) = server_expr {
                self.server_exprs.insert(p, s);
            }
        }
        self.server_io(decls, env);
        for d in decls {
            if let Decl::Source { name, init, question: false, .. } = d {
                let s = self.envs[env].vars[name.as_str()];
                if self.regions[region].is_component_root {
                    if let ExprKind::Lit(seed) = &init.k {
                        self.literal_writes.insert(s, (seed, vec![]));
                    }
                }
                self.syms[s].fails_t = Some(FailsT::Expr { e: init, env, cache: None, busy: false });
            }
        }
        for d in decls {
            let (name, e) = match d {
                Decl::Eq { name, e, .. } => (name, e),
                Decl::Source { name, init, question: true, .. } => (name, init),
                _ => continue,
            };
            let s = self.envs[env].vars[name.as_str()];
            let sym = &mut self.syms[s];
            sym.rows = Some(RowsT::Expr { e, env, cache: None, busy: false });
            sym.expr = Some((e, env));
            sym.fails_t = Some(FailsT::Expr { e, env, cache: None, busy: false });
        }
        // 2. C-1 over this block's equations (the static graph, CN-3a)
        self.cycles(decls, env);
        // 3. each declaration
        for d in decls {
            self.line = d.line() as i64;
            self.decl(d, env, ctx);
        }
        // 4. the view
        let view_root = self.regions[region].is_component_root || self.regions[region].parent.is_none();
        self.markup(view, env, view_root);
    }

    /// 12 SF-1: a server fn is io when its body calls io — JS declared io, `log`, or another server fn that is.
    fn server_io(&mut self, decls: &'a [Decl], env: EId) {
        let mut servers: Vec<(&str, &[String], &[Stmt])> = vec![];
        for d in decls {
            match d {
                Decl::Server { name, params, body, .. } => servers.push((name, params, body)),
                Decl::Eq { name, e, .. } => {
                    if let Some(Expr { k: ExprKind::ServerFn { params, body, .. }, .. }) = unwrap_server(e) {
                        servers.push((name, params, body));
                    }
                }
                _ => {}
            }
        }
        let mut changed = true;
        while changed {
            changed = false;
            for (name, params, body) in &servers {
                let s = self.envs[env].vars[*name];
                if self.syms[s].io {
                    continue;
                }
                let mut calls = vec![];
                for st in body.iter() {
                    calls_in(Node::S(st), &mut calls);
                }
                let hit = calls.into_iter().find(|n| {
                    !params.contains(n)
                        && if n == "log" {
                            self.lookup(env, n).is_none()
                        } else {
                            self.lookup(env, n).is_some_and(|t| self.syms[t].io)
                        }
                });
                if let Some(h) = hit {
                    self.syms[s].io = true;
                    self.syms[s].io_via = Some(format!("{}(…)", h));
                    changed = true;
                }
            }
        }
    }

    /// MO-3/MO-4: bind an `.rx` import's names from its module's signature.
    fn import_rx(&mut self, d: &'a Decl, env: EId) {
        let Decl::Import { names, from, pure, line, fails, resolved, .. } = d else { return };
        let region = self.reg(env);
        let line = *line as i64;
        let sigs = self.opts.sigs;
        let sig = sigs.get(resolved.as_ref().unwrap());
        if fails.is_some() {
            self.err("IMPORT_ROW_MISMATCH", "MO-4", format!("`fails` asserts rows at the JS boundary; {} is .rx and its rows are its signature's", from));
        }
        for ImportName { name, alias } in names {
            let base = || Sym::new(SymKind::Import, alias, region, line);
            let Some(sig) = sig else {
                self.bind(env, alias, base());
                continue;
            };
            let Some(x) = sig.exports.get(name) else {
                self.err("NOT_EXPORTED", "MO-6", format!("{} does not export {}", from, if name == "default" { "a default".to_string() } else { name.clone() }));
                self.bind(env, alias, base());
                continue;
            };
            let set = |v: &Vec<String>| -> IndexSet<String> { v.iter().cloned().collect() };
            let sym = match x {
                ExportSig::Type => continue,
                ExportSig::Source { question, rows, fails } => {
                    let mut s = Sym::new(SymKind::Source, alias, region, line);
                    s.question = *question;
                    s.imported = Some(from.clone());
                    s.rows = Some(RowsT::Fixed(set(rows)));
                    s.fails_t = Some(FailsT::Fixed(set(fails)));
                    s
                }
                ExportSig::Eq { rows, fails, io } => {
                    let mut s = Sym::new(SymKind::Eq, alias, region, line);
                    s.io = *io;
                    s.rows = Some(RowsT::Fixed(set(rows)));
                    s.fails_t = Some(FailsT::Fixed(set(fails)));
                    s
                }
                ExportSig::Fn { params, instantiating, rows, fails, rejects, reads } => {
                    let mut s = Sym::new(SymKind::Fn, alias, region, line);
                    s.params = Some(params.clone());
                    s.instantiating = *instantiating;
                    s.rows = Some(RowsT::Fixed(set(rows)));
                    s.fails_t = Some(FailsT::Fixed(set(fails)));
                    s.rejects = Some(set(rejects));
                    s.reads = reads.clone();
                    s
                }
                ExportSig::Action => {
                    let mut s = Sym::new(SymKind::Action, alias, region, line);
                    s.io = true;
                    s
                }
                ExportSig::Server { io, params, rejects } => {
                    let mut s = Sym::new(SymKind::Server, alias, region, line);
                    s.io = *io;
                    s.params = Some(params.iter().map(|n| SigParam { name: n.clone(), r#ref: false, ty: None }).collect());
                    s.server_rejects = Some(ServerRejects::Fixed(set(rejects)));
                    s
                }
                ExportSig::ErrClass { .. } => Sym::new(SymKind::ErrClass, alias, region, line),
                ExportSig::Comp { sig } => {
                    let r = self.region(None, "imported", true, Some(alias.clone()));
                    self.regions[r].sig = Some(sig.clone());
                    let mut s = Sym::new(SymKind::Comp, alias, region, line);
                    s.comp_region = Some(r);
                    s
                }
                ExportSig::Context { key, source, dflt, rows, fails, .. } => {
                    let mut s = Sym::new(SymKind::Context, alias, region, line);
                    s.ctx = Some(CtxInfo { key: key.clone(), source: *source, dflt: *dflt, contract: Some((set(rows), set(fails))) });
                    s
                }
            };
            if *pure && sym.io {
                self.err("IMPORT_ROW_MISMATCH", "MO-4", format!("{} is io in {}'s signature; `pure` cannot lower an .rx row", name, from));
            }
            self.bind(env, alias, sym);
        }
    }
    /// RG-7: the context a `provide`/`use` names — lexically, like any name.
    fn ctx_of(&mut self, name: &str, env: EId) -> Option<SId> {
        let Some(s) = self.lookup(env, name) else {
            self.err("UNBOUND", "RG-7", format!("{} is not declared here: declare the context (`context {}: T`) or import it", name, name));
            return None;
        };
        let k = self.syms[s].kind;
        if k != SymKind::Context {
            let what = match k {
                SymKind::Source => "a source".to_string(),
                SymKind::Eq => "an equation".to_string(),
                k => format!("a {}", k.as_str()),
            };
            self.err("NOT_A_CONTEXT", "RG-7", format!("{} is {}, not a context: `provide` and `use` name a `context` declaration", name, what));
            return None;
        }
        Some(s)
    }
    /// MO-8: bind a JS import's names from its declaration file.
    fn import_declared(&mut self, d: &'a Decl, env: EId) {
        let Decl::Import { names, from, pure, line, fails, side, declared, .. } = d else { return };
        let region = self.reg(env);
        let line = *line as i64;
        let declared = declared.as_ref().unwrap();
        let decls: &[JsDecl] = self.opts.declarations.get(declared).map(|v| v.as_slice()).unwrap_or(&[]);
        let file = declared.split('/').last().unwrap_or("").to_string();
        if fails.is_some() {
            self.err("IMPORT_ROW_MISMATCH", "MO-8", format!("{}'s rows are declared in {}: `fails` on the import cannot restate them", from, file));
        }
        for ImportName { name, alias } in names {
            let Some(x) = decls.iter().find(|y| y.name() == name) else {
                self.err("NOT_EXPORTED", "MO-8", format!("{} declares no export {} (declare it, or it is not {}'s)", file, name, from));
                let mut s = Sym::new(SymKind::Import, alias, region, line);
                s.io = true;
                self.bind(env, alias, s);
                continue;
            };
            match x {
                JsDecl::Type { .. } => continue,
                JsDecl::Error { .. } => {
                    self.bind(env, alias, Sym::new(SymKind::ErrClass, alias, region, line));
                    continue;
                }
                JsDecl::Comp { props: xprops, fails: xfails, content, .. } => {
                    // MO-11a: a Solid component — its declaration is its summary; MO-11b: an undeclared prop is read too
                    let empty = || Catch::Set(IndexSet::new());
                    let mut props = IndexMap::new();
                    props.insert("*".to_string(), PropSig { f: empty(), p: empty(), rendered: true, action: None, component: false });
                    for p in xprops {
                        let f = match &p.catches {
                            Some(c) => Catch::of(c),
                            None => empty(),
                        };
                        props.insert(p.name.clone(), PropSig { f, p: empty(), rendered: true, action: None, component: p.component });
                    }
                    let own = xfails.iter().map(|c| Own { cls: c.clone(), what: format!("{}'s root", alias), at: Some(file.clone()) }).collect();
                    let r = self.region(None, "imported", true, Some(alias.clone()));
                    self.regions[r].sig = Some(CompSig { own, requires: vec![], props, shape: content.clone(), stored: IndexMap::new() });
                    self.regions[r].js = true;
                    let mut s = Sym::new(SymKind::Comp, alias, region, line);
                    s.comp_region = Some(r);
                    self.bind(env, alias, s);
                    continue;
                }
                JsDecl::Fn { pure: xpure, side: xside, rejects, params: xparams, refs, shape, instantiates, ptypes, fails: xfails, .. } => {
                    if *instantiates {
                        // MO-10a: a primitive is an instantiation (RG-6)
                        if *pure && !xpure {
                            self.err("IMPORT_ROW_MISMATCH", "MO-8", format!("{} is declared io in {} (`export fn`, not `export pure fn`); `pure` on the import cannot lower it", name, file));
                        }
                        let mut s = Sym::new(SymKind::Fn, alias, region, line);
                        s.params = Some(xparams.iter().enumerate().map(|(i, n)| SigParam { name: n.clone(), r#ref: refs.get(i).copied().unwrap_or(false), ty: None }).collect());
                        s.instantiating = true;
                        s.foreign = Some(shape.clone());
                        s.js = Some(std::rc::Rc::new(JsInfo { ptypes: ptypes.clone(), aliases: crate::parse::type_aliases(decls), fails: xfails.clone() }));
                        s.rows = Some(RowsT::Fixed(IndexSet::new()));
                        s.fails_t = Some(FailsT::Fixed(IndexSet::new()));
                        s.rejects = Some(IndexSet::new());
                        self.bind(env, alias, s);
                        continue;
                    }
                    if *pure && !xpure {
                        self.err("IMPORT_ROW_MISMATCH", "MO-8", format!("{} is declared io in {} (`export fn`, not `export pure fn`); `pure` on the import cannot lower it", name, file));
                    }
                    if let Some(sd) = side {
                        if *xside != Some(*sd) {
                            self.err(
                                "IMPORT_ROW_MISMATCH",
                                "SF-5",
                                format!("{} is declared {} in {}; `{}` on the import cannot restate it", name, xside.map(|x| format!("`{}`", x.as_str())).unwrap_or_else(|| "for both sides".into()), file, sd.as_str()),
                            );
                        }
                    }
                    let mut s = Sym::new(SymKind::Import, alias, region, line);
                    s.io = !xpure;
                    s.rejects = Some(rejects.clone().unwrap_or_else(|| vec!["Error".into()]).into_iter().collect());
                    s.side = *xside;
                    self.bind(env, alias, s);
                }
            }
        }
    }

    /// MO-10b: an equation bound from a primitive's result, or from a part of it (`[a, b] = f(…)`, `x.k`): a `ref` part is
    /// a reader (it may hold, MO-10d), a function part is io (R-io-3), anything else is a value.
    fn foreign_part(&self, sym: &mut Sym<'a>, e: &Expr, env: EId) {
        let shape: Option<FShape> = match &e.k {
            ExprKind::Call { f, .. } => match &f.k {
                ExprKind::Id(n) => self.lookup(env, n).and_then(|t| if self.syms[t].kind == SymKind::Fn { self.syms[t].foreign.clone() } else { None }),
                _ => None,
            },
            ExprKind::Index { o, i, .. } => match (&o.k, &i.k) {
                (ExprKind::Id(on), ExprKind::Lit(Lit::Num(v))) => match self.lookup(env, on).and_then(|t| self.syms[t].foreign.clone()) {
                    Some(FShape::Items(items)) if *v >= 0.0 && v.fract() == 0.0 => items.get(*v as usize).map(|p| FShape::Part(*p)),
                    _ => None,
                },
                _ => None,
            },
            ExprKind::Member { o, p, .. } => match &o.k {
                ExprKind::Id(on) => match self.lookup(env, on).and_then(|t| self.syms[t].foreign.clone()) {
                    Some(FShape::Fields(fields)) => fields.iter().find(|f| &f.0 == p).map(|f| FShape::Part(f.1)),
                    _ => None,
                },
                _ => None,
            },
            _ => None,
        };
        let Some(shape) = shape else { return };
        if shape == FShape::Part(Part::Fn) {
            sym.io = true;
        }
        if shape == FShape::Part(Part::Ref) {
            sym.reader = true;
        }
        sym.foreign = Some(shape);
    }
    /// MO-3: this module's signature — every export as an importer sees it.
    pub fn signature(&mut self, p: &'a Program) -> ModSig {
        let mut exports = IndexMap::new();
        let env = self.root_env.unwrap();
        let arr = |x: IndexSet<String>| -> Vec<String> { x.into_iter().collect() };
        for d in &p.decls {
            if !d.exported() {
                continue;
            }
            let Some(name) = d.name() else { continue };
            if let Decl::TypeDecl { .. } = d {
                exports.insert(name.to_string(), ExportSig::Type);
                continue;
            }
            let Some(&s) = self.envs[env].vars.get(name) else { continue };
            let x = match self.syms[s].kind {
                SymKind::Source => {
                    let rows = if self.syms[s].rows.is_some() { self.sym_rows(s) } else { IndexSet::new() };
                    let fails = if self.syms[s].fails_t.is_some() { self.sym_fails(s).cls } else { IndexSet::new() };
                    ExportSig::Source { question: self.syms[s].question, rows: arr(rows), fails: arr(fails) }
                }
                SymKind::Eq => {
                    let rows = if self.syms[s].rows.is_some() { self.sym_rows(s) } else { IndexSet::new() };
                    let fails = if self.syms[s].fails_t.is_some() { self.sym_fails(s).cls } else { IndexSet::new() };
                    ExportSig::Eq { rows: arr(rows), fails: arr(fails), io: self.syms[s].io }
                }
                SymKind::Fn => {
                    let rows = if self.syms[s].rows.is_some() { self.sym_rows(s) } else { IndexSet::new() };
                    let fails = if self.syms[s].fails_t.is_some() { self.sym_fails(s).cls } else { IndexSet::new() };
                    let rejects = match self.syms[s].fn_tail {
                        Some((t, te)) => self.rejects(t, te, &mut HashSet::new()),
                        None => self.syms[s].rejects.clone().unwrap_or_default(),
                    };
                    let reads = self.reach(s, &mut HashSet::new()).map(|r| r.rsplit(" → ").next().unwrap().trim_start_matches("use ").to_string());
                    ExportSig::Fn { params: self.syms[s].params.clone().unwrap_or_default(), instantiating: self.syms[s].instantiating, rows: arr(rows), fails: arr(fails), rejects: arr(rejects), reads }
                }
                SymKind::Action => ExportSig::Action,
                SymKind::Server => {
                    let rejects = if self.syms[s].server_rejects.is_some() { self.sym_server_rejects(s) } else { IndexSet::new() };
                    ExportSig::Server { io: self.syms[s].io, params: self.syms[s].params.clone().unwrap_or_default().into_iter().map(|p| p.name).collect(), rejects: arr(rejects) }
                }
                SymKind::ErrClass => ExportSig::ErrClass { params: if let Decl::Error { params, .. } = d { params.clone() } else { vec![] } },
                SymKind::Comp => {
                    let r = self.syms[s].comp_region.unwrap();
                    ExportSig::Comp { sig: self.comp_sig(r) }
                }
                SymKind::Context => {
                    let c = self.syms[s].ctx.clone().unwrap();
                    let (rows, fails) = c.contract.clone().unwrap_or_default();
                    let ty = if let Decl::Context { ty, .. } = d { ty.as_ref().map(|t| ROW_WORDS.replace(t, "").to_string()) } else { None };
                    ExportSig::Context { key: c.key, source: c.source, dflt: c.dflt, rows: arr(rows), fails: arr(fails), ty }
                }
                _ => continue,
            };
            exports.insert(name.to_string(), x);
        }
        ModSig { file: self.opts.file.clone().unwrap_or_default(), exports }
    }

    fn cycles(&mut self, decls: &'a [Decl], env: EId) {
        let mut eqs: IndexMap<&str, (&'a Expr, i64)> = IndexMap::new();
        for d in decls {
            match d {
                Decl::Eq { name, e, line, .. } => {
                    eqs.insert(name, (e, *line as i64));
                }
                Decl::Source { name, init, line, question: true, .. } => {
                    eqs.insert(name, (init, *line as i64));
                }
                _ => {}
            }
        }
        let mut color: HashMap<String, u8> = HashMap::new();
        let mut reported: HashSet<String> = HashSet::new();
        let names: Vec<&str> = eqs.keys().copied().collect();
        for n in names {
            self.visit_cycle(n, &[], &eqs, env, &mut color, &mut reported);
        }
    }
    fn visit_cycle(&mut self, n: &str, stack: &[String], eqs: &IndexMap<&str, (&'a Expr, i64)>, env: EId, color: &mut HashMap<String, u8>, reported: &mut HashSet<String>) {
        if color.get(n) == Some(&2) {
            return;
        }
        if color.get(n) == Some(&1) {
            let at = stack.iter().position(|s| s == n).map(|i| i as i64).unwrap_or(-1);
            let from = if at < 0 { stack.len().saturating_sub(1) } else { at as usize };
            let mut cyc: Vec<String> = stack[from..].to_vec();
            cyc.push(n.to_string());
            let mut sorted = cyc.clone();
            sorted.sort();
            let key = sorted.join(",");
            if reported.insert(key) {
                self.line = eqs[n].1;
                self.err("CYCLE", "C-1", format!("instantaneous cycle: {} (break it with `pre`, C-2)", cyc.join(" → ")));
            }
            return;
        }
        color.insert(n.to_string(), 1);
        let names = names_of(eqs[n].0);
        let region = self.reg(env);
        for m0 in names {
            if m0 == format!("pre:{}", n) {
                continue;
            }
            let m = strip_pre(&m0);
            if eqs.contains_key(m) && self.envs[env].vars.get(m).is_some_and(|&s| self.syms[s].region == region) {
                let mut st = stack.to_vec();
                st.push(n.to_string());
                self.visit_cycle(m, &st, eqs, env, color, reported);
            }
        }
        color.insert(n.to_string(), 2);
    }

    // ---- rows (R-13) ----
    fn sym_rows(&mut self, s: SId) -> IndexSet<String> {
        let (e, env) = match &mut self.syms[s].rows {
            None => return IndexSet::new(),
            Some(RowsT::Fixed(x)) => return x.clone(),
            Some(RowsT::Expr { cache: Some(c), .. }) => return c.clone(),
            Some(RowsT::Expr { busy: true, .. }) => return IndexSet::new(),
            Some(RowsT::Expr { e, env, busy, .. }) => {
                *busy = true;
                (*e, *env)
            }
        };
        let rows = self.rows_of(e, env);
        if let Some(RowsT::Expr { e: e2, cache, busy, .. }) = &mut self.syms[s].rows {
            if std::ptr::eq(*e2, e) {
                *busy = false;
                *cache = Some(rows.clone());
            }
        }
        rows
    }
    /// A fresh rows thunk over `e`, evaluated once (`this.rowsThunk(e, env)()`).
    fn rows_of(&mut self, e: &'a Expr, env: EId) -> IndexSet<String> {
        let mut rows = IndexSet::new();
        self.rows_walk(Node::E(e), env, &mut rows);
        rows
    }
    fn rows_walk(&mut self, x: Node<'a>, env: EId, rows: &mut IndexSet<String>) {
        if let Node::E(e) = x {
            match &e.k {
                ExprKind::Await { e: inner, init, .. } => {
                    rows.insert("pending".into());
                    if init.is_none() && self.client_call(inner, env) {
                        rows.insert("client".into());
                    }
                }
                ExprKind::Latest(_) | ExprKind::Pending(_) => {
                    rows.insert("lane".into());
                }
                ExprKind::Fn { .. } | ExprKind::ServerFn { .. } => return,
                ExprKind::Use(name) => {
                    let Some(c) = self.lookup(env, name).and_then(|s| self.syms[s].ctx.clone()) else { return };
                    if let Some((r, _)) = &c.contract {
                        rows.extend(r.iter().cloned());
                        return;
                    }
                    let mut i = 0;
                    while i < self.provisions.len() {
                        let (pk, pe, penv) = (self.provisions[i].key.clone(), self.provisions[i].e, self.provisions[i].env);
                        if pk == c.key && !self.rows_busy.contains(&c.key) {
                            self.rows_busy.insert(c.key.clone());
                            let r = self.rows_of(pe, penv);
                            rows.extend(r);
                            self.rows_busy.remove(&c.key);
                        }
                        i += 1;
                    }
                    return;
                }
                ExprKind::Id(n) => {
                    if let Some(s) = self.lookup(env, n) {
                        if self.syms[s].rows.is_some() {
                            let r = self.sym_rows(s);
                            rows.extend(r);
                        }
                    }
                    return;
                }
                _ => {}
            }
        }
        for c in children(x, false) {
            self.rows_walk(c, env, rows);
        }
    }

    /// SF-5b: a call into `client` JS.
    fn client_call(&self, e: &Expr, env: EId) -> bool {
        let f = if let ExprKind::Catch { e, .. } = &e.k { &**e } else { e };
        match &f.k {
            ExprKind::Call { f, .. } => match &f.k {
                ExprKind::Id(n) => self.lookup(env, n).is_some_and(|s| self.syms[s].side == Some(Side::Client)),
                _ => false,
            },
            _ => false,
        }
    }

    fn decl(&mut self, d: &'a Decl, env: EId, ctx: Ctx) {
        let reactive = Ctx { in_fn: ctx.in_fn, ..Ctx::reactive() };
        match d {
            Decl::Import { fails, .. } => {
                if let Some(f) = fails {
                    for n in f {
                        self.err_class(n, env);
                    }
                }
            }
            Decl::TypeDecl { .. } => {}
            Decl::Error { params, msg, line, .. } => {
                if let Some(m) = msg {
                    let region = self.reg(env);
                    let inner = self.env(Some(env), region);
                    for p in params {
                        self.set_value(inner, p, *line as i64);
                    }
                    self.expr(m, inner, Ctx { in_fn: true, ..Ctx::reactive() }, None);
                }
            }
            Decl::Source { name, init, question, ty, .. } => {
                if *question {
                    self.comp("question", env, Some(name.clone()), None, |c| c.expr(init, env, reactive, None));
                    self.row_check(name, ty.as_deref(), env);
                    return;
                }
                let mut reads = IndexSet::new();
                reads_outside_peek(Node::E(init), &mut reads);
                let hit = reads.iter().find(|n| self.lookup(env, n).is_some_and(|s| self.syms[s].kind.reactive())).cloned();
                if let Some(h) = hit {
                    self.err("SNAPSHOT_INITIALIZER", "E-4", format!("source {} := … reads {} outside peek(…): write the snapshot as one (DV-6)", name, h));
                }
                let c2 = Ctx { in_fn: ctx.in_fn, ..Ctx::reactive() };
                self.comp("seed", env, Some(name.clone()), None, |c| {
                    c.model.snap += 1;
                    c.expr(init, env, c2, None);
                });
            }
            Decl::Eq { name, e, deferred, key, ty, .. } => {
                // RG-4e: `{ icon: Icon }` binds the component prop, to apply as <Icon />
                if self.comp_prop(e, env).is_some() {
                    self.allowed.insert(e as *const Expr);
                }
                if let Some(&made) = self.envs[env].vars.get(name.as_str()) {
                    if self.syms[made].factory.is_some() {
                        self.factory_tree(made);
                        // the call runs once, here: its failures and holds are a reader's
                        self.readers.push(ReaderRec { region: self.reg(env), e, env, line: self.line });
                        if d.exported() {
                            self.err("COMPONENT_AS_VALUE", "MO-11f", format!("{} is a component made by a JS factory: apply it in this module (export the components it takes instead)", name));
                        }
                    }
                }
                let kind = if *deferred {
                    "deferred"
                } else if key.is_some() {
                    "keyed"
                } else {
                    "memo"
                };
                if let ExprKind::Call { f, args } = &e.k {
                    if let ExprKind::Id(fname) = &f.k {
                        if let Some(fs) = self.lookup(env, fname) {
                            if self.syms[fs].kind == SymKind::Fn && self.syms[fs].instantiating {
                                self.snapshot_args(e, fs, env);
                                let params = self.syms[fs].params.clone().unwrap_or_default();
                                self.comp(kind, env, Some(name.clone()), None, |c| {
                                    c.model.call(Some(fs), "fn");
                                    for (i, a) in args.iter().enumerate() {
                                        let value = params.get(i).is_some_and(|p| !p.r#ref);
                                        if value {
                                            c.model.snap += 1;
                                        }
                                        c.expr(a, env, reactive, None);
                                        if value {
                                            c.model.snap -= 1;
                                        }
                                    }
                                });
                                self.row_check(name, ty.as_deref(), env);
                                return;
                            }
                        }
                    }
                }
                self.comp(kind, env, Some(name.clone()), None, |c| c.expr(e, env, reactive, None));
                self.row_check(name, ty.as_deref(), env);
            }
            Decl::Provide { name, e, .. } => {
                self.comp("provide", env, Some(name.clone()), None, |c| c.expr(e, env, reactive, None));
                let Some(c) = self.ctx_of(name, env) else { return };
                let info = self.syms[c].ctx.clone().unwrap();
                let region = self.reg(env);
                self.regions[region].provides.insert(info.key.clone());
                self.provisions.push(Provision { key: info.key.clone(), e, env });
                if let Some(contract) = info.contract {
                    let line = self.line;
                    self.later.push(Later::Provide { name: name.clone(), e, env, line, contract });
                }
            }
            Decl::Context { name, dflt, .. } => {
                if let Some(dflt) = dflt {
                    self.comp("default", env, Some(name.clone()), None, |c| c.expr(dflt, env, reactive, None));
                }
            }
            Decl::Effect { inputs, body, line, .. } => {
                for i in inputs {
                    self.effect_ins.push(ReaderRec { region: self.reg(env), e: i, env, line: *line as i64 });
                }
                self.comp("effect", env, None, None, |c| {
                    for i in inputs {
                        c.expr(i, env, reactive, None);
                    }
                    c.comp("apply", env, None, None, |c| {
                        let region = c.reg(env);
                        let inner = c.env(Some(env), region);
                        c.stmts(body, inner, Ctx::imperative());
                    });
                    c.run_checks(body, false, &[], false, Some(env));
                });
                self.own_source_writes(inputs, body, env);
            }
            Decl::Action { name, params, ptypes, body, line, .. } => {
                let region = self.reg(env);
                let inner = self.env(Some(env), region);
                for p in params {
                    self.set_value(inner, p, *line as i64);
                }
                self.comp("action", env, Some(name.clone()), None, |c| c.stmts(body, inner, Ctx { in_action: true, ..Ctx::imperative() }));
                self.actions.push(ActionRec { name: name.clone(), body, env: inner, line: *line as i64 });
                let ptypes: Vec<Option<String>> = ptypes.iter().map(|t| t.as_ref().map(|t| if self.scalar_aliases.contains(t.trim()) { "string".to_string() } else { t.clone() })).collect();
                self.run_checks_with(body, true, params, false, ptypes, Some(inner), None, Some(inner));
            }
            Decl::Server { name, params, body, line, .. } => {
                let region = self.reg(env);
                let inner = self.env(Some(env), region);
                for p in params {
                    self.set_value(inner, p, *line as i64);
                }
                self.comp("server", env, Some(name.clone()), None, |c| c.stmts(body, inner, Ctx { server: true, ..Ctx::imperative() }));
                let s = self.lookup(env, name).unwrap();
                self.syms[s].server_rejects = Some(ServerRejects::Body { body, env: inner, cache: None });
            }
            Decl::Fn { name, params, decls, tail, line, .. } => {
                let region = self.reg(env);
                let r = if !decls.is_empty() { self.region(Some(region), "fn", false, Some(name.clone())) } else { region };
                let inner = self.env(Some(env), r);
                for p in params {
                    if p.r#ref {
                        let mut s = Sym::new(SymKind::Eq, &p.name, r, *line as i64);
                        s.param = true;
                        self.bind(inner, &p.name, s);
                    } else {
                        let mut s = Sym::new(SymKind::Value, &p.name, r, *line as i64);
                        s.param = true;
                        let s = self.new_sym(s);
                        self.envs[inner].vars.insert(p.name.clone(), s);
                    }
                }
                self.comp("fn", env, Some(name.clone()), None, |c| {
                    c.block(decls, &[], inner, Ctx { in_fn: true, ..Ctx::reactive() });
                    c.expr(tail, inner, Ctx { in_fn: true, ..Ctx::reactive() }, None);
                });
                let s = self.lookup(env, name).unwrap();
                let sym = &mut self.syms[s];
                sym.fn_tail = Some((tail, inner));
                sym.fails_t = Some(FailsT::Expr { e: tail, env: inner, cache: None, busy: false });
                sym.rows = Some(RowsT::Expr { e: tail, env: inner, cache: None, busy: false });
            }
            Decl::Component { name, props, decls, view, line, no_props, .. } => {
                let s = self.lookup(env, name).unwrap();
                let r = self.syms[s].comp_region.unwrap();
                let inner = self.env(Some(env), r);
                let mut ps = Sym::new(SymKind::Props, props, r, *line as i64);
                if *no_props {
                    ps.no_props = Some(name.clone());
                }
                self.bind(inner, props, ps);
                self.syms[s].comp_env = Some(inner);
                self.block(decls, view, inner, Ctx::reactive());
                self.later.push(Later::Content { ms: view, env: inner, anc: vec![] });
            }
        }
    }

    /// C-3 (ruled 2026-10-23): an apply block's own statements may not write a source its compute half reads.
    fn own_source_writes(&mut self, inputs: &'a [Expr], body: &'a [Stmt], env: EId) {
        let mut read: IndexMap<SId, String> = IndexMap::new();
        let mut seen: HashSet<SId> = HashSet::new();
        for i in inputs {
            self.osw_visit(i, env, "", &mut read, &mut seen);
        }
        self.osw_direct(body, env, &read);
    }
    fn osw_visit(&self, e: &Expr, scope: EId, via: &str, read: &mut IndexMap<SId, String>, seen: &mut HashSet<SId>) {
        for n0 in names_of(e) {
            let Some(s) = self.lookup(scope, strip_pre(&n0)) else { continue };
            if !seen.insert(s) {
                continue;
            }
            let path = if via.is_empty() { self.syms[s].name.clone() } else { format!("{} → {}", via, self.syms[s].name) };
            if self.syms[s].kind == SymKind::Source && !read.contains_key(&s) {
                read.insert(s, path.clone());
            }
            if let Some((x, xe)) = self.syms[s].expr {
                self.osw_visit(x, xe, &path, read, seen);
            }
        }
    }
    fn osw_direct(&mut self, ss: &'a [Stmt], env: EId, read: &IndexMap<SId, String>) {
        for st in ss {
            match &st.k {
                StmtKind::Write { target, .. } | StmtKind::Optimistic { target, .. } if !target.is_ctx() => {
                    if let Some(t) = self.lookup(env, &target.name) {
                        if let Some(path) = read.get(&t) {
                            let n = self.syms[t].name.clone();
                            self.err(
                                "EFFECT_WRITES_OWN_SOURCE",
                                "C-3",
                                format!(
                                    "the apply block writes {}, which its compute half reads ({}): a loop across instants — derive it as an equation, or as `source {} = …` (ST-5), or write it from the event that changes the inputs",
                                    n, path, n
                                ),
                            );
                        }
                    }
                }
                StmtKind::Sif { t, f, .. } => {
                    self.osw_direct(t, env, read);
                    self.osw_direct(f, env, read);
                }
                StmtKind::Try { body, handler, fin, .. } => {
                    self.osw_direct(body, env, read);
                    if let Some(h) = handler {
                        self.osw_direct(h, env, read);
                    }
                    if let Some(f) = fin {
                        self.osw_direct(f, env, read);
                    }
                }
                StmtKind::Action(body) => self.osw_direct(body, env, read),
                _ => {}
            }
        }
    }

    /// E-10: a reactive argument for a value parameter of an instantiating fn is snapshotted.
    fn snapshot_args(&mut self, call: &'a Expr, f: SId, env: EId) {
        let ExprKind::Call { args, .. } = &call.k else { return };
        let params = self.syms[f].params.clone().unwrap_or_default();
        let fname = self.syms[f].name.clone();
        for (i, p) in params.iter().enumerate() {
            let Some(a) = args.get(i) else { continue };
            if p.r#ref {
                continue;
            }
            let mut reads = IndexSet::new();
            reads_outside_peek(Node::E(a), &mut reads);
            let hit = reads.iter().find(|n| self.lookup(env, n).is_some_and(|s| self.syms[s].kind.reactive())).cloned();
            if let Some(h) = hit {
                self.err(
                    "SNAPSHOT_ARGUMENT",
                    "E-10",
                    format!("{}(…): the argument for value parameter {} reads {} and would be snapshotted — declare the parameter `ref`, or pass peek(…)", fname, p.name, h),
                );
            }
        }
    }

    /// CN-4a: a written row narrower than the inferred one.
    fn row_check(&mut self, name: &str, ty: Option<&str>, env: EId) {
        let Some(ty) = ty else { return };
        let Some(m) = ROW_WORDS.find(ty) else { return };
        let m0 = js_trim(m.as_str()).to_string();
        let words = split_rows(&m0);
        let written: HashSet<String> = words.iter().map(|w| match w.find('(') { Some(i) => w[..i].to_string(), None => w.clone() }).collect();
        let inferred = match self.envs[env].vars.get(name).copied() {
            Some(s) if self.syms[s].rows.is_some() => self.sym_rows(s),
            _ => IndexSet::new(),
        };
        for r in inferred {
            if !written.contains(&r) {
                self.err("ROW_NARROWER_THAN_INFERRED", "CN-4a", format!("{} is declared `{}` but its value is also `{}`", name, m0, r));
            }
        }
        let fw = words.iter().find(|w| w.starts_with("fails(")).cloned();
        let line = self.line;
        self.later.push(Later::RowFails { name: name.to_string(), env, fw, written: m0, line });
    }
    /// R-f-1: a name in a catch, a boundary or an import's `fails` must be an error class.
    fn err_class(&mut self, n: &str, env: EId) {
        if n == "Error" || n == "Panic" {
            return;
        }
        let ok = self.lookup(env, n).is_some_and(|s| matches!(self.syms[s].kind, SymKind::ErrClass | SymKind::Import));
        if !ok {
            self.err("NOT_AN_ERROR_CLASS", "R-f-1", format!("{} is not an error class (declare it: `error {}(…)`)", n, n));
        }
    }

    // ---- expressions ----
    fn resolve(&mut self, name: &str, env: EId, ctx: Ctx) -> Option<SId> {
        if let Some(s) = self.lookup(env, name) {
            if let Some(c) = self.syms[s].no_props.clone() {
                self.err("UNBOUND", "RG-4b", format!("{} is not declared here: component {} declares no props — declare what it takes, `component {}(props: {{ … }})`, and pass it where it is applied", name, c, c));
            }
            self.sided(s, ctx);
            return Some(s);
        }
        if BUILTINS.contains(&name) {
            return None;
        }
        if ctx.imperative && (name == "log" || DOLLAR_PARAM.is_match(name)) {
            return None;
        }
        self.err("UNBOUND", "SCOPE", format!("{} is not declared here (a component sees its declaration site, not its caller — RG-7a)", name));
        None
    }
    /// 12 SF-3/SF-5: what a name may be on this side.
    fn sided(&mut self, s: SId, ctx: Ctx) {
        let (name, kind, side) = (self.syms[s].name.clone(), self.syms[s].kind, self.syms[s].side);
        if !ctx.server {
            if side == Some(Side::Server) {
                self.err("SERVER_ONLY", "SF-5a", format!("{} is `server` JS: it is not in the client bundle — call it in a `server fn` body", name));
            }
            return;
        }
        if side == Some(Side::Client) {
            self.err("CLIENT_IN_SERVER", "SF-5c", format!("{} is `client` JS and this is a server function's body", name));
            return;
        }
        let what = if kind.reactive() {
            Some(match kind {
                SymKind::Source => "a source",
                SymKind::Eq => "an equation",
                _ => "the component's props",
            })
        } else {
            match kind {
                SymKind::Context => Some("a context"),
                SymKind::Comp => Some("a component"),
                SymKind::Action => Some("a client action"),
                _ => None,
            }
        };
        let via = if what.is_some() { None } else if kind == SymKind::Fn { self.reach(s, &mut HashSet::new()) } else { None };
        if let Some((_, js)) = via.as_ref().and_then(|v| v.rsplit(" → ").next().unwrap().split_once("client ")).filter(|(before, _)| before.is_empty()) {
            self.err("CLIENT_IN_SERVER", "SF-5c", format!("{} is a fn that names {}, `client` JS, and this is a server function's body", name, js));
            return;
        }
        if what.is_some() || via.is_some() {
            let w = match what {
                Some(w) => w.to_string(),
                None => format!("a fn that names {}", via.unwrap()),
            };
            self.err(
                "SERVER_CAPTURE",
                "SF-3",
                format!("a server function's body names {}, {}: it runs in its own request on the server, where that is not the client's — pass what it needs as an argument", name, w),
            );
        }
    }
    /// AC-1k: whether a value fn reads the symbol `t`, through the fns it calls.
    fn reaches_sym(&self, f: SId, t: SId, seen: &mut HashSet<SId>) -> bool {
        if seen.contains(&f) {
            return false;
        }
        let (Some(d), Some(denv)) = (self.syms[f].fn_decl, self.syms[f].decl_env) else { return false };
        seen.insert(f);
        let Decl::Fn { params, decls, tail, .. } = d else { return false };
        let mut bound: HashSet<String> = params.iter().map(|p| p.name.clone()).collect();
        for x in decls {
            if let Some(n) = x.name() {
                bound.insert(n.to_string());
            }
        }
        let mut names = IndexSet::new();
        for x in decls {
            match x {
                Decl::Eq { e, .. } => free_names(e, &bound, &mut names),
                Decl::Source { init, .. } => free_names(init, &bound, &mut names),
                _ => {}
            }
        }
        free_names(tail, &bound, &mut names);
        for n0 in names {
            let n = strip_pre(&n0);
            let Some(s) = self.lookup(denv, n) else { continue };
            if s == t {
                return true;
            }
            if self.syms[s].kind == SymKind::Fn && self.reaches_sym(s, t, seen) {
                return true;
            }
        }
        false
    }
    /// SF-3, SF-5c: what a value fn names that is the client's (reactive state, an action, `client` JS, which is written
    /// `client x`), through the fns it calls; `None` if nothing.
    fn reach(&self, f: SId, seen: &mut HashSet<SId>) -> Option<String> {
        if let Some(r) = &self.syms[f].reads {
            return Some(r.clone());
        }
        if seen.contains(&f) {
            return None;
        }
        let (Some(d), Some(denv)) = (self.syms[f].fn_decl, self.syms[f].decl_env) else { return None };
        seen.insert(f);
        let Decl::Fn { params, decls, tail, .. } = d else { return None };
        let mut bound: HashSet<String> = params.iter().map(|p| p.name.clone()).collect();
        for x in decls {
            if let Some(n) = x.name() {
                bound.insert(n.to_string());
            }
        }
        let mut names = IndexSet::new();
        for x in decls {
            match x {
                Decl::Eq { e, .. } => free_names(e, &bound, &mut names),
                Decl::Source { init, .. } => free_names(init, &bound, &mut names),
                _ => {}
            }
        }
        free_names(tail, &bound, &mut names);
        let text = serde_json::Value::Array(vec![decls_json(decls), tail.to_json()]).to_string();
        if let Some(u) = USE_JSON.captures(&text) {
            return Some(format!("use {}", &u[1]));
        }
        for n0 in names {
            let n = strip_pre(&n0);
            let Some(s) = self.lookup(denv, n) else { continue };
            let k = self.syms[s].kind;
            if self.syms[s].side == Some(Side::Client) {
                return Some(format!("client {}", n));
            }
            if k.reactive() || k == SymKind::Context || k == SymKind::Action {
                return Some(n.to_string());
            }
            if k == SymKind::Fn {
                if let Some(r) = self.reach(s, seen) {
                    return Some(format!("{} → {}", n, r));
                }
            }
        }
        None
    }

    /// `field`: the member read of an identifier (`props.title`), for the model (CP-6).
    fn expr(&mut self, e: &'a Expr, env: EId, ctx: Ctx, field: Option<&str>) {
        match &e.k {
            ExprKind::Lit(_) => {}
            ExprKind::Id(_) if self.value_ids.contains(&(e as *const Expr)) => {}
            ExprKind::Id(name) => {
                if !self.allowed.contains(&(e as *const Expr)) && self.comp_prop(e, env).is_some() {
                    self.err("COMPONENT_AS_VALUE", "RG-4e", format!("{} is a component prop: apply it, `<{} />`, or pass it to a `Component` prop", name, name));
                }
                let s = self.resolve(name, env, ctx);
                if let Some(s) = s {
                    self.read(s, ctx, false, field);
                    match self.syms[s].kind {
                        SymKind::Comp => self.err("COMPONENT_AS_VALUE", "RG-4a", format!("component {} used as a value: apply it in a view, or pass it where JS takes a `Component`: a JS component's prop, or a JS factory's arguments (MO-11c, MO-11f)", name)),
                        SymKind::Context => self.err("CONTEXT_AS_VALUE", "RG-7", format!("context {} used as a value: read the nearest provision with `use {}`", name, name)),
                        _ => {}
                    }
                }
            }
            ExprKind::Pre { name, init } => {
                let s = self.resolve(name, env, ctx);
                if let Some(s) = s {
                    self.read(s, ctx, true, None);
                    if !self.syms[s].kind.reactive() {
                        self.err("PRE_OF_NON_REACTIVE", "C-2", format!("pre of {}, which is not reactive", name));
                    }
                }
                if let Some(i) = init {
                    self.expr(i, env, ctx, None);
                }
            }
            ExprKind::Use(name) => {
                if ctx.server {
                    self.err("SERVER_CAPTURE", "SF-3", format!("a server function's body reads `use {}`: a provision is the client's — pass it as an argument", name));
                }
                let c = self.ctx_of(name, env);
                if let Some(c) = c {
                    self.read(c, ctx, false, None);
                    let info = self.syms[c].ctx.clone().unwrap();
                    if !info.dflt {
                        let region = self.reg(env);
                        self.uses.push(UseRec { region, name: info.key, line: self.line, display: name.clone() });
                    }
                }
            }
            ExprKind::Peek(x) => {
                self.model.snap += 1;
                self.expr(x, env, ctx, None);
                self.model.snap -= 1;
            }
            ExprKind::Latest(x) | ExprKind::Pending(x) => {
                let save = self.model.probe;
                self.model.probe = Some(if matches!(&e.k, ExprKind::Latest(_)) { "latest" } else { "pending" });
                self.expr(x, env, ctx, None);
                self.model.probe = save;
            }
            ExprKind::Un { e: x, .. } | ExprKind::Spread(x) | ExprKind::Omit { e: x, .. } => self.expr(x, env, ctx, None),
            ExprKind::Await { e: inner, init, .. } => {
                if ctx.imperative && !self.stmt_awaits.contains(&(e as *const Expr)) {
                    let sh = show(e);
                    self.err(
                        "AWAIT_IN_EXPRESSION",
                        "AC-1",
                        format!("`{}` inside an expression of imperative scope: a run suspends only at a statement — bind it first, `let v = {}` (a `catch (e) => alt` may follow it)", sh, sh),
                    );
                }
                if !ctx.imperative && self.equation_operand(inner, env) {
                    let n = show(inner);
                    self.err(
                        "REDUNDANT_AWAIT",
                        "R-1",
                        format!("`{n}` is already an equation. Read `{n}` directly in reactive scope. Pending propagates through the read."),
                    );
                }
                self.awaited_calls.insert(&**inner as *const Expr);
                self.expr(inner, env, ctx, None);
                if let Some(i) = init {
                    self.expr(i, env, ctx, None);
                }
            }
            ExprKind::ServerFn { params, body, .. } => {
                let region = self.reg(env);
                let inner = self.env(Some(env), region);
                for p in params {
                    self.set_value(inner, p, self.line);
                }
                self.comp("server", env, None, None, |c| c.stmts(body, inner, Ctx { server: true, ..Ctx::imperative() }));
                if let Some(&sym) = self.server_exprs.get(&(e as *const Expr)) {
                    self.syms[sym].server_rejects = Some(ServerRejects::Body { body, env: inner, cache: None });
                }
            }
            ExprKind::Throw(x) => self.expr(x, env, ctx, None),
            ExprKind::Catch { e: inner, name, classes, alt } => {
                if !matches!(&inner.k, ExprKind::Await { .. }) {
                    self.err(
                        "CATCH_NOT_ON_AWAIT",
                        "R-f-4",
                        format!("`{} catch …`: a catch follows an `await` — its rejection becomes an answer. A failure read from a value belongs to its own section: show it under `errored fallback(e) {{ … }} {{ … }}` where it is read", show(inner)),
                    );
                }
                self.expr(inner, env, ctx, None);
                if let Some(cs) = classes {
                    for n in cs {
                        self.err_class(n, env);
                    }
                }
                let region = self.reg(env);
                let ienv = self.env(Some(env), region);
                if let Some(n) = name {
                    self.set_value(ienv, n, self.line);
                }
                self.expr(alt, ienv, ctx, None);
            }
            ExprKind::Bin { l, r, .. } => {
                self.expr(l, env, ctx, None);
                self.expr(r, env, ctx, None);
            }
            ExprKind::If { c, t, f } => {
                self.presence(c, env);
                self.expr(c, env, ctx, None);
                self.expr(t, env, ctx, None);
                self.expr(f, env, ctx, None);
            }
            ExprKind::Tpl(parts) => {
                for p in parts {
                    if let TplPart::Expr(x) = p {
                        self.expr(x, env, ctx, None);
                    }
                }
            }
            ExprKind::Member { o, p, .. } => {
                if let ExprKind::Id(_) = &o.k {
                    if !self.allowed.contains(&(e as *const Expr)) && self.comp_prop(e, env).is_some() {
                        self.err("COMPONENT_AS_VALUE", "RG-4e", format!("props.{} is a component: apply it, `<props.{} />`, or pass it to a `Component` prop", p, p));
                    }
                    self.expr(o, env, ctx, Some(p));
                } else {
                    self.expr(o, env, ctx, None);
                }
            }
            ExprKind::Index { o, i, .. } => {
                self.expr(o, env, ctx, None);
                self.expr(i, env, ctx, None);
            }
            ExprKind::Arr(items) => {
                for x in items {
                    self.expr(x, env, ctx, None);
                }
            }
            ExprKind::Rec(fields) => {
                for f in fields {
                    match f {
                        Field::Kv { v, .. } => self.expr(v, env, ctx, None),
                        Field::Spread(x) => self.expr(x, env, ctx, None),
                    }
                }
            }
            ExprKind::Call { f, args } => {
                if let ExprKind::Id(fname) = &f.k {
                    if fname == "until" && self.lookup(env, "until").is_none() {
                        if !ctx.imperative {
                            self.err("IO_IN_REACTIVE", "AC-6", "until(…) waits for the world to confirm a condition: it is called from imperative scope (an action or a handler), and awaited".into());
                        }
                        let ok = args.len() == 1 && matches!(&args[0].k, ExprKind::Fn { params, .. } if params.is_empty());
                        if !ok {
                            self.err("UNTIL_PREDICATE", "AC-6", "until takes a predicate, `until(() => e)`: a value would be read once and never change".into());
                            for a in args {
                                self.expr(a, env, ctx, None);
                            }
                            return;
                        }
                        self.expr(&args[0], env, Ctx { server: ctx.server, ..Ctx::reactive() }, None);
                        return;
                    }
                    // EF-7, EF-8: Solid's onSettled / onFlush, functions of the language
                    if (fname == "onSettled" || fname == "onFlush") && self.lookup(env, fname).is_none() {
                        let settled = fname == "onSettled";
                        let rule = if settled { "EF-7" } else { "EF-8" };
                        if !ctx.imperative {
                            self.err("IO_IN_REACTIVE", rule, if settled { "onSettled(…) schedules work from imperative scope (a handler, an apply block, an action); in a component body the mount hook is `effect () { … }` (EF-4)".into() } else { "onFlush(…) is called from imperative scope (a handler, an apply block, an action): it starts a run of its own after this flush".into() });
                        }
                        let ok = args.len() == 1 && matches!(&args[0].k, ExprKind::Fn { params, .. } if params.is_empty());
                        if !ok {
                            self.err("HOOK_CALLBACK", rule, format!("{} takes a closure, `{}(() => {{ … }})`: its body is the run it schedules", fname, fname));
                            for a in args {
                                self.expr(a, env, ctx, None);
                            }
                            return;
                        }
                        if settled && returns_closure(&args[0]) {
                            self.err("SETTLED_CLEANUP_UNOWNED", "EF-7", "an onSettled callback returns a cleanup, but it has no region to bind it to: setup with teardown is `effect () { … }` (EF-4, EF-5)".into());
                        }
                        // the callback is imperative scope
                        self.expr(&args[0], env, Ctx { server: ctx.server, ..Ctx::imperative() }, None);
                        return;
                    }
                    let s = self.lookup(env, fname);
                    let (io, kind, side, io_via, instantiating, arity) = match s {
                        Some(s) => (self.syms[s].io, Some(self.syms[s].kind), self.syms[s].side, self.syms[s].io_via.clone(), self.syms[s].instantiating, self.syms[s].arity),
                        None => (false, None, None, None, false, None),
                    };
                    if !ctx.imperative && (io || (s.is_none() && fname == "log")) {
                        if ctx.in_fn {
                            self.err("IO_IN_FN", "R-io-2", format!("{}(…) is io; a fn is pure by definition", fname));
                        } else {
                            let code = if kind == Some(SymKind::Action) { "ACTION_CALLED_IN_OWNED_SCOPE" } else { "IO_IN_REACTIVE" };
                            self.err(code, "IO-2", format!("{}(…) is io and is called in reactive scope (R-io-3){}", fname, io_via.map(|v| format!(" — its server body calls {}", v)).unwrap_or_default()));
                        }
                    }
                    if side == Some(Side::Client) && !ctx.imperative && !ctx.server && !self.awaited_calls.contains(&(e as *const Expr)) {
                        self.err(
                            "CLIENT_NOT_AWAITED",
                            "SF-5b",
                            format!("{}(…) is `client` JS: in reactive scope it is awaited — a client question, asked once the browser has the page (SV-7b) — never called for its value now", fname),
                        );
                    }
                    if kind == Some(SymKind::Fn) && instantiating {
                        self.err("INSTANTIATION_NOT_BOUND", "E-9", format!("{}(…) declares state: bind it, `x = {}(…)` (RG-6)", fname, fname));
                    }
                    if kind == Some(SymKind::Comp) {
                        self.err("COMPONENT_AS_VALUE", "RG-4a", format!("component {} called as a function: apply it in a view", fname));
                    }
                    if let (Some(SymKind::Action), Some(n)) = (kind, arity) {
                        if args.len() != n {
                            let takes = match n {
                                0 => "no arguments".to_string(),
                                1 => "1 argument".to_string(),
                                n => format!("{} arguments", n),
                            };
                            self.err("ARGUMENT_COUNT", "AC-1f", format!("{} takes {} and is called with {}: an action's parameters are its whole input — pass each one, and nothing it does not declare", fname, takes, args.len()));
                        }
                    }
                    self.model.call(s, kind.map(|k| k.as_str()).unwrap_or(""));
                }
                if let ExprKind::Member { o, p, .. } = &f.k {
                    if MUTATING_METHODS.contains(&p.as_str()) {
                        self.mutating_call(o, p, env, ctx);
                    }
                }
                self.expr(f, env, ctx, None);
                for a in args {
                    self.expr(a, env, ctx, None);
                }
            }
            ExprKind::Fn { params, body, stmts } => {
                let region = self.reg(env);
                let inner = self.env(Some(env), region);
                for p in params {
                    self.set_value(inner, p, self.line);
                }
                if let Some(ss) = stmts {
                    if !ctx.imperative {
                        self.err("REACTIVE_WRITE_IN_OWNED_SCOPE", "W-2", "a statement-bodied closure in reactive scope (SC-3: a closure created here is a pure function)".into());
                        return;
                    }
                    // AC-1b: an arrow that guesses, or writes and awaits, is an action
                    let why = if ctx.server { None } else { inferred_action(ss) };
                    self.stmts(ss, inner, Ctx { server: ctx.server, in_action: why.is_some(), ..Ctx::imperative() });
                    if let Some(w) = why {
                        self.actions.push(ActionRec { name: format!("inferred here (AC-1b: {})", trigger_text(w)), body: ss, env: inner, line: self.line });
                    }
                    if !ctx.server {
                        self.run_checks_with(ss, why.is_some(), params, why.is_some(), vec![], None, Some(inner), Some(inner));
                    }
                    return;
                }
                self.expr(body, inner, Ctx { imperative: ctx.imperative, in_fn: ctx.in_fn, server: ctx.server, in_action: false }, None);
                if ctx.imperative && !ctx.server {
                    // #116: `() => add(n + 1)` is a run too
                    let run = [Stmt { k: StmtKind::Expr((**body).clone()), span: body.span }];
                    self.run_checks_with(&run, false, params, false, vec![], None, Some(inner), Some(inner));
                }
            }
            ExprKind::Draft { seed, body } => {
                self.expr(seed, env, ctx, None);
                let region = self.reg(env);
                let inner = self.env(Some(env), region);
                self.set_value(inner, "d", self.line);
                for s in body {
                    match &s.k {
                        StmtKind::Let { name, e, .. } => {
                            self.expr(e, inner, ctx, None);
                            self.set_value(inner, name, self.line);
                        }
                        StmtKind::Expr(x) => self.expr(x, inner, ctx, None),
                        StmtKind::Write { target, e } => {
                            if target.name != "d" || target.is_ctx() {
                                self.err("DRAFT_WRITE_OUTSIDE_DRAFT", "ST-3a", format!("a draft block writes only its draft, not {}{}", if target.is_ctx() { "use " } else { "" }, target.name));
                            }
                            for p in &target.path {
                                if let PathSeg::Expr(x) = p {
                                    self.expr(x, inner, ctx, None);
                                }
                            }
                            self.expr(e, inner, ctx, None);
                        }
                        other => self.err("ASYNC_STORE_SETTER", "ST-3b", format!("{} in a draft block: it is reactive scope (only let, expressions and writes to d)", other.kind())),
                    }
                }
            }
            ExprKind::StyleMap { .. } => {}
        }
    }

    // ---- imperative scope (SC-2) ----
    /// AC-1c, AC-1d, AC-1e over one imperative run (`crate::infer`).
    fn run_checks(&mut self, stmts: &[Stmt], action: bool, bound: &[String], inferred: bool, callees_in: Option<EId>) {
        self.run_checks_with(stmts, action, bound, inferred, vec![], None, None, callees_in);
    }
    /// `answers_in`: a declared action's scope, where AC-1g asks which names are sources with a question.
    /// `actions_in`: an arrow's scope, where AC-1h asks which names are actions whose change can outlast the call.
    /// `callees_in`: the run's scope, where #116 resolves the actions it calls by name.
    #[allow(clippy::too_many_arguments)]
    fn run_checks_with(&mut self, stmts: &[Stmt], action: bool, bound: &[String], inferred: bool, ptypes: Vec<Option<String>>, answers_in: Option<EId>, actions_in: Option<EId>, callees_in: Option<EId>) {
        let answered = |n: &str| answers_in.and_then(|env| self.lookup(env, n)).map_or(false, |t| self.syms[t].kind == SymKind::Source && self.syms[t].question);
        let stateful = |n: &str| answers_in.and_then(|env| self.lookup(env, n)).map_or(false, |t| self.syms[t].kind == SymKind::Source || self.syms[t].kind == SymKind::Eq);
        let is_action = |n: &str| actions_in.and_then(|env| self.lookup(env, n)).map_or(false, |t| self.syms[t].kind == SymKind::Action && self.syms[t].waits != Some(false));
        let callee = |scope: Option<usize>, n: &str| -> Option<(&[String], &[Stmt], usize)> {
            let t = self.lookup(scope.or(callees_in)?, n)?;
            match (self.syms[t].action_decl, self.syms[t].decl_env) {
                (Some(Decl::Action { params, body, .. }), Some(denv)) if self.syms[t].kind == SymKind::Action => Some((&params[..], &body[..], denv)),
                _ => None,
            }
        };
        let reaches = |f: &str, source: &str| -> bool {
            let Some(env) = callees_in else { return false };
            match (self.lookup(env, f), self.lookup(env, source)) {
                (Some(f), Some(t)) if self.syms[f].kind == SymKind::Fn => self.reaches_sym(f, t, &mut HashSet::new()),
                _ => false,
            }
        };
        let found = run_findings(stmts, action, bound, inferred, &RunOpts { ptypes, answered: if answers_in.is_some() { Some(&answered) } else { None }, stateful: if answers_in.is_some() { Some(&stateful) } else { None }, is_action: if actions_in.is_some() { Some(&is_action) } else { None }, callee: if callees_in.is_some() { Some(&callee) } else { None }, reaches: if callees_in.is_some() { Some(&reaches) } else { None } });
        for f in found {
            let n = &f.name;
            match f.code {
                Code::StaleCapture => {
                    let v = f.via.clone().unwrap_or_default();
                    self.err("STALE_CAPTURE", "AC-1g", format!("{n} := … after an `await` writes {v}, which is not the server's: {n} is the server's answer, and after the `await` it takes only what the server answered, plain arguments (an id, a title, an index) and its own value at the write (`{n} := rs => …`, finding rows there by id). A row passed in, or read from a source before the `await` or after it, is what the screen showed, and may be stale by now (a rename accepted, a reload, an earlier write declined, a write another action holds) — when the answer alone doesn't say where a row is now, re-ask the answers it left and joined (`refresh`)"))
                }
                Code::HeldWrite => self.err("HELD_WRITE", "AC-1c", format!("{n} := … comes before an `await` in a body that is an action because it writes and awaits (AC-1b), so it is held until the body ends (AC-1): for state that shows while the work runs, `guess {n} := …` (a source with a question, ST-5c); for a reset that lands now, `onFlush(() => {{ {n} := … }})` (EF-8); to hold it on purpose, declare the action (`action name() {{ … }}`); or write it after the `await`")),
                Code::StaleOwnRead if f.call.is_some() => {
                    let c = f.call.clone().unwrap_or_default();
                    let (what, sees) = if f.via.as_deref() == Some("latest") { (format!("latest {n}"), "the writes other changes hold, not this one's (AC-1h)") } else { (n.clone(), "the committed value, not the write (W-4)") };
                    self.err("STALE_OWN_READ", "AC-1d", format!("{c}(…) reads {what} after this change wrote {n}: {c} runs in the same change (AC-1), so its read sees {sees} — pass the value you wrote as an argument (`let v = …; {n} := v; {c}(v)`) and read that"))
                }
                Code::StaleNextRead if f.call.is_some() => {
                    let c = f.call.clone().unwrap_or_default();
                    self.err("STALE_NEXT_READ", "AC-1h", format!("{c} writes {n} from an argument this run computed from {n}, and the write is held: this run calls {c}, so its writes join that action's change until the change settles (AC-1). Until then the next run reads the committed {n}, not this write, and passes the same value again (a counter mints one id twice). Read it with `latest {n}` (R-9) where the argument is computed, or have {c} write it functionally (`{n} := v => …`, W-6)"))
                }
                Code::StaleOwnRead if f.via.as_deref() == Some("latest") => self.err("STALE_OWN_READ", "AC-1d", format!("latest {n} is read after this change wrote {n}: latest shows the writes other changes hold, not this one's (AC-1h), so it misses the write — keep the value you wrote in a local (`let v = …; {n} := v`) and read that")),
                Code::StaleOwnRead => self.err("STALE_OWN_READ", "AC-1d", format!("{n} is read after this change wrote it: the read sees the committed value, not the write (W-4) — keep the value you wrote in a local (`let v = …; {n} := v`) and read that, or write functionally (`{n} := v => …`, W-6)")),
                Code::StaleNextRead => {
                    let held = match &f.via {
                        Some(v) => format!("this run calls {v}, so its writes join that action's change"),
                        None => "an action holds its writes".into(),
                    };
                    self.err("STALE_NEXT_READ", "AC-1h", format!("{n} := … is computed from {n}, and it is held: {held} until the change settles (AC-1). Until then the next run reads the committed {n}, not this write, and computes the same value again (a counter mints one id twice). For the next run to build on the held value while the screen waits, read it with `latest {n}` (R-9), or write functionally (`{n} := v => …`, W-6) when this run doesn't need the value; for the write to show now, give it its own instant, `onFlush(() => {{ {n} := … }})` (EF-8)"))
                }
                Code::StaleIndex => {
                    let v = f.via.clone().unwrap_or_default();
                    self.err("STALE_INDEX", "AC-1k", format!("a write into {n} after an `await` finds its row by {v}, which reads {n} as this run read it: another change may hold a move of {n} by now, and the write lands on the held order, so it can hit another row — look the row up inside the brackets, where a read of {n} is taken at the write (`{n}…[indexOf({n}…, r => r.id == id)]`, W-7), or write functionally by id (`{n} := v => …`, W-6)"))
                }
                Code::StaleWriteBack => self.err("STALE_WRITE_BACK", "AC-1e", format!("{n} := … after an `await` is computed from {n} as it was read before that `await`: whatever changed {n} in between (another action, a reload) is overwritten — write functionally (`{n} := v => …`, W-6), which applies to {n} as it stands at the write, or guess it (`guess`, AC-3) and let the answer replace the guess")),
            }
        }
    }

    fn stmts(&mut self, ss: &'a [Stmt], env0: EId, ctx: Ctx) {
        let region = self.reg(env0);
        let env = self.env(Some(env0), region);
        for s in ss {
            if let StmtKind::Let { e, .. } | StmtKind::Expr(e) = &s.k {
                let t = if let ExprKind::Catch { e: inner, .. } = &e.k { &**inner } else { e };
                if let ExprKind::Await { .. } = &t.k {
                    self.stmt_awaits.insert(t as *const Expr);
                }
            }
            match &s.k {
                StmtKind::Let { name, e, .. } => {
                    self.expr(e, env, ctx, None);
                    let captures = self.stored(e, env, &mut HashSet::new(), false);
                    let ret = self.stored(e, env, &mut HashSet::new(), true);
                    let mut sym = Sym::new(SymKind::Value, name, region, self.line);
                    sym.captures = captures;
                    sym.ret_captures = Some(ret);
                    let id = self.new_sym(sym);
                    self.envs[env].vars.insert(name.clone(), id);
                }
                StmtKind::Expr(e) | StmtKind::Throw(e) => self.expr(e, env, ctx, None),
                StmtKind::Return(e) => {
                    if let Some(e) = e {
                        self.expr(e, env, ctx, None);
                    }
                }
                StmtKind::Write { target, e } | StmtKind::Optimistic { target, e } => {
                    let op = if matches!(&s.k, StmtKind::Optimistic { .. }) { "optimistic" } else { "write" };
                    if ctx.server {
                        self.err(
                            "SERVER_WRITE",
                            "SF-4",
                            format!(
                                "a server function writes {}{}: return the value, and write it in the action that awaited the call (`let r = await f(…); {} := r`)",
                                if target.is_ctx() { "use " } else { "" },
                                target.name,
                                target.name
                            ),
                        );
                        for p in &target.path {
                            if let PathSeg::Expr(x) = p {
                                self.expr(x, env, ctx, None);
                            }
                        }
                        self.expr(e, env, ctx, None);
                        continue;
                    }
                    let shown = target.name.clone() + &target.path.iter().map(|p| match p { PathSeg::Name(k) => format!(".{k}"), PathSeg::Expr(_) => "[…]".to_string() }).collect::<String>();
                    self.draft_return(&shown, e); // W-6
                    self.action_in_setter(&shown, e, env);
                    let mut tsym = None;
                    if target.is_ctx() {
                        if let Some(c) = self.ctx_of(&target.name, env) {
                            self.model.write(Some(c), op, !target.path.is_empty());
                            let info = self.syms[c].ctx.clone().unwrap();
                            self.uses.push(UseRec { region, name: info.key.clone(), line: self.line, display: target.name.clone() });
                            if !info.source {
                                self.err("WRITE_TO_NON_SOURCE", "O-4", format!("context {} is read beneath its provision: call an action it provides that writes it", target.name));
                            }
                        }
                    } else {
                        tsym = self.resolve(&target.name, env, ctx);
                        self.model.write(tsym, op, !target.path.is_empty());
                        if let Some(t) = tsym {
                            if let Some((_, writes)) = self.literal_writes.get_mut(&t) {
                                writes.push(s);
                            }
                            let k = self.syms[t].kind;
                            // AC-3: a guess may sit over an equation (Solid's createOptimistic(fn)); it is not a write of the truth
                            let guessable = op == "optimistic" && k == SymKind::Eq && self.syms[t].eq_decl.is_some() && !self.syms[t].param && self.syms[t].imported.is_none();
                            if guessable && self.syms[t].eq_decl == Some(true) {
                                self.err(
                                    "GUESS_ON_DEFERRED",
                                    "AC-3",
                                    format!("{} is deferred: its value is a lagging copy (V-16), so nothing would confirm a guess on it — guess the equation it lags", target.name),
                                );
                            } else if guessable {
                            } else if k != SymKind::Source {
                                let what = match k {
                                    SymKind::Eq => "an equation".to_string(),
                                    SymKind::Props => "props".to_string(),
                                    k => format!("a {}", k.as_str()),
                                };
                                let hint = if k == SymKind::Props || k == SymKind::Value || self.syms[t].param { " — a source is written only in the region that declares it: have its owner pass an action that writes it (O-4)" } else { "" };
                                self.err("WRITE_TO_NON_SOURCE", "W-1", format!("{} is {}: only sources are written{}", target.name, what, hint));
                            } else if let Some(imp) = self.syms[t].imported.clone() {
                                self.err(
                                    "WRITE_TO_NON_SOURCE",
                                    "MO-2",
                                    format!("{} is a source of {}: a module boundary is a value boundary — write it through an action {} exports", target.name, imp, imp),
                                );
                            }
                        }
                    }
                    if op == "optimistic" {
                        if !ctx.in_action {
                            self.err("GUESS_OUTSIDE_HOLD", "AC-3", "a guess outside an action: it needs a hold to live in — an apply block is never an action (its return is the cleanup, EF-5): declare one, `action save(v) { guess … }`, and call it from the block".into());
                        }
                    }
                    for p in &target.path {
                        if let PathSeg::Expr(x) = p {
                            self.expr(x, env, ctx, None);
                        }
                    }
                    self.expr(e, env, ctx, None);
                    self.later.push(Later::Escape { target, e, tsym, env, line: self.line }); // O-3: after every fn's result is known
                }
                StmtKind::Refresh(name) | StmtKind::Affects(name) => {
                    let is_refresh = matches!(&s.k, StmtKind::Refresh(_));
                    if ctx.server {
                        self.err(
                            "SERVER_CAPTURE",
                            "SF-3",
                            format!("`{} {}` in a server function's body: it is the client's (do it in the action that awaited the call)", if is_refresh { "refresh" } else { "affects" }, name),
                        );
                        continue;
                    }
                    let t = self.resolve(name, env, ctx);
                    if is_refresh {
                        self.model.write(t, "refresh", false);
                        if let Some(t) = t {
                            let k = self.syms[t].kind;
                            let reasks = match (self.syms[t].eq_decl, self.syms[t].expr) {
                                (Some(_), Some((e, _))) => own_await(e),
                                _ => true,
                            };
                            if k == SymKind::Eq && !reasks {
                                self.err(
                                    "INVALID_REFRESH_TARGET",
                                    "AC-4",
                                    format!("{} has no question to re-ask: it awaits nothing itself, so refreshing it re-runs nothing — refresh the equation or source whose await it reads", name),
                                );
                            } else if !(k == SymKind::Eq || (k == SymKind::Source && self.syms[t].question)) {
                                self.err("INVALID_REFRESH_TARGET", "AC-4", format!("{} has no question to re-ask", name));
                            }
                        }
                    } else {
                        self.model.write(t, "affects", false);
                        if let Some(t) = t {
                            if !self.syms[t].kind.reactive() {
                                self.err("INVALID_AFFECTS_TARGET", "AC-5", format!("{} is not reactive", name));
                            }
                        }
                    }
                }
                StmtKind::Action(body) => {
                    if ctx.server {
                        self.err("SERVER_CAPTURE", "SF-3", "`action { … }` in a server function's body: it is the client's (do it in the action that awaited the call)".into());
                        continue;
                    }
                    self.comp("action", env, Some("(inline)".into()), None, |c| c.stmts(body, env, Ctx { in_action: true, ..Ctx::imperative() }));
                    self.actions.push(ActionRec { name: "(inline)".into(), body, env, line: self.line });
                    self.run_checks(body, true, &[], false, Some(env));
                }
                StmtKind::Sif { c, t, f } => {
                    self.expr(c, env, ctx, None);
                    self.stmts(t, env, ctx);
                    self.stmts(f, env, ctx);
                }
                StmtKind::Try { body, catch_name, catch_classes, handler, fin } => {
                    self.stmts(body, env, ctx);
                    if let Some(cs) = catch_classes {
                        for n in cs {
                            self.err_class(n, env);
                        }
                    }
                    if let Some(h) = handler {
                        let henv = self.env(Some(env), region);
                        if let Some(n) = catch_name {
                            self.set_value(henv, n, self.line);
                        }
                        self.stmts(h, henv, ctx);
                    }
                    if let Some(f) = fin {
                        self.stmts(f, env, ctx);
                    }
                }
            }
        }
    }

    /// The reactive names captured by closures that a value stores (O-3). A functional write's own function is applied, not
    /// stored, and so is a closure handed to a prelude function (`map(xs, x => …)`). Through a name: a `let`'s captures, an
    /// equation's expression; through a call: what the fn's result captures — for an instantiation (RG-6), a name of the
    /// instance stands for the instance, which lives as long as the region of the call. A prop is marked (`prop_of`): what it
    /// captures is the caller's.
    fn stored(&mut self, e: &'a Expr, env: EId, seen: &mut HashSet<SId>, result: bool) -> Vec<SId> {
        let mut out = vec![];
        self.stored_walk(Node::E(e), env, seen, result, &mut out);
        out
    }
    fn prop_mark(&mut self, s: SId, name: String, field: &str) -> SId {
        let (region, line) = (self.syms[s].region, self.syms[s].line);
        let mut m = Sym::new(SymKind::Props, &name, region, line);
        m.prop_of = Some((region, field.to_string()));
        self.new_sym(m)
    }
    /// `res`: the value is called, and only what the call returns is stored — a closure stores nothing then unless its body
    /// makes one.
    fn stored_walk(&mut self, x: Node<'a>, env: EId, seen: &mut HashSet<SId>, res: bool, out: &mut Vec<SId>) {
        match x {
            Node::E(f @ Expr { k: ExprKind::Fn { .. }, .. }) => {
                if res && !contains_fn(f) {
                    return;
                }
                for n in names_of(f) {
                    if let Some(s) = self.lookup(env, strip_pre(&n)) {
                        if self.syms[s].kind.reactive() {
                            out.push(s);
                        }
                        out.extend(self.syms[s].captures.iter().copied());
                    }
                }
            }
            Node::E(Expr { k: ExprKind::Id(n), .. }) => {
                let Some(s) = self.lookup(env, n) else { return };
                let caps = match (&self.syms[s].ret_captures, res) {
                    (Some(r), true) => r.clone(),
                    _ => self.syms[s].captures.clone(),
                };
                out.extend(caps);
                if self.syms[s].kind == SymKind::Props {
                    let m = self.prop_mark(s, self.syms[s].name.clone(), "*");
                    out.push(m);
                }
                if self.syms[s].kind == SymKind::Eq && !seen.contains(&s) {
                    if let Some((xe, xenv)) = self.syms[s].expr {
                        seen.insert(s);
                        let c = self.stored(xe, xenv, seen, res);
                        out.extend(c);
                    }
                }
            }
            Node::E(Expr { k: ExprKind::Member { o, p, .. }, .. }) if matches!(&o.k, ExprKind::Id(n) if self.lookup(env, n).is_some_and(|s| self.syms[s].kind == SymKind::Props)) => {
                let ExprKind::Id(n) = &o.k else { unreachable!() };
                let s = self.lookup(env, n).unwrap();
                let m = self.prop_mark(s, format!("{}.{}", self.syms[s].name, p), p);
                out.push(m);
            }
            Node::E(Expr { k: ExprKind::Call { f, args }, .. }) => {
                let fs = match &f.k {
                    ExprKind::Id(name) => self.lookup(env, name),
                    _ => None,
                };
                if let ExprKind::Id(name) = &f.k {
                    if fs.is_none() && BUILTINS.contains(&name.as_str()) {
                        // a prelude function applies the closures it is given
                        for a in args {
                            let r = res || matches!(a.k, ExprKind::Fn { .. });
                            self.stored_walk(Node::E(a), env, seen, r, out);
                        }
                        return;
                    }
                }
                if let Some(fs) = fs {
                    if self.syms[fs].kind == SymKind::Fn && !seen.contains(&fs) {
                        if let Some((tail, fenv)) = self.syms[fs].fn_tail {
                            seen.insert(fs);
                            let r = self.reg(fenv);
                            let mut inst: Option<SId> = None;
                            for c in self.stored(tail, fenv, seen, res) {
                                let mut q = Some(self.syms[c].region);
                                while let Some(qi) = q {
                                    if qi == r {
                                        break;
                                    }
                                    q = self.regions[qi].parent;
                                }
                                if self.syms[fs].instantiating && q.is_some() && self.syms[c].prop_of.is_none() {
                                    let i = match inst {
                                        Some(i) => i,
                                        None => {
                                            let i = self.new_sym(Sym::new(SymKind::Eq, &format!("an instance of {}", self.syms[fs].name), self.reg(env), self.line));
                                            inst = Some(i);
                                            i
                                        }
                                    };
                                    out.push(i);
                                } else {
                                    out.push(c);
                                }
                            }
                            seen.remove(&fs);
                        }
                    }
                }
                // the callee is applied; what it returns may be an argument
                self.stored_walk(Node::E(f), env, seen, true, out);
                for a in args {
                    self.stored_walk(Node::E(a), env, seen, false, out);
                }
            }
            _ => {
                for c in children(x, false) {
                    self.stored_walk(c, env, seen, res, out);
                }
            }
        }
    }
    fn escape(&mut self, target: &Target, e: &'a Expr, tsym: Option<SId>, env: EId) {
        let value = match &e.k {
            ExprKind::Fn { body, stmts: None, .. } => &**body,
            _ => e,
        };
        let captured = self.stored(value, env, &mut HashSet::new(), false);
        if captured.is_empty() {
            return;
        }
        let mut prov: Option<String> = None;
        let t_depth = match tsym {
            Some(t) => self.regions[self.syms[t].region].depth,
            None => {
                let key = self.lookup(env, &target.name).and_then(|s| self.syms[s].ctx.as_ref().map(|c| c.key.clone())).unwrap_or_else(|| target.name.clone());
                let mut r = Some(self.reg(env));
                let mut found = None;
                while let Some(ri) = r {
                    if self.regions[ri].provides.contains(&key) {
                        found = Some(ri);
                        break;
                    }
                    if self.regions[ri].is_component_root {
                        break;
                    }
                    r = self.regions[ri].parent;
                }
                if found.is_none() {
                    prov = Some(key);
                }
                match found {
                    Some(f) => self.regions[f].depth,
                    None => match self.regions[self.reg(env)].component {
                        Some(c) => self.regions[c].depth - 1,
                        None => 0,
                    },
                }
            }
        };
        if let Some(&leak) = captured.iter().find(|&&c| self.syms[c].prop_of.is_none() && self.regions[self.syms[c].region].depth > t_depth) {
            let ln = self.syms[leak].name.clone();
            self.err(
                "REGION_ESCAPE",
                "O-3",
                format!("a closure capturing {} (declared in a region that ends sooner) is stored into {}{}, which outlives it", ln, if target.is_ctx() { "use " } else { "" }, target.name),
            );
        }
        for c in captured {
            if let Some((comp, field)) = self.syms[c].prop_of.clone() {
                if t_depth < self.regions[comp].depth {
                    let t = match &prov {
                        Some(k) => format!("p:{}", k),
                        None => format!("d:{}", t_depth),
                    };
                    self.retain(comp, &field, t); // checked where the component is applied
                }
            }
        }
    }
    fn retain(&mut self, comp: RId, field: &str, t: String) -> bool {
        self.retains.entry(comp).or_default().entry(field.to_string()).or_default().insert(t)
    }
    /// O-3 at an application: a closure passed for a prop the component stores must not capture a name that ends before where
    /// it is stored. A provision's place is found from the site; a prop passed on (`x={props.y}`) is stored by this component too.
    fn retained(&mut self) {
        let targets = |this: &Self, c: RId, field: &str| -> Vec<String> {
            if let Some(sig) = &this.regions[c].sig {
                // a spread ("*") goes wherever any field goes
                let mut v: Vec<String> = if field == "*" { sig.stored.values().flatten().cloned().collect() } else { sig.stored.get(field).cloned().unwrap_or_default() };
                if field != "*" {
                    v.extend(sig.stored.get("*").cloned().unwrap_or_default());
                }
                return v.into_iter().map(|t| if t == "module" { "d:0".to_string() } else { format!("p:{}", t) }).collect();
            }
            let Some(m) = this.retains.get(&c) else { return vec![] };
            let mut v: Vec<String> = if field == "*" { m.values().flatten().cloned().collect() } else { m.get(field).map(|x| x.iter().cloned().collect()).unwrap_or_default() };
            if field != "*" {
                v.extend(m.get("*").map(|x| x.iter().cloned().collect::<Vec<_>>()).unwrap_or_default());
            }
            v
        };
        let mut changed = true;
        while changed {
            changed = false;
            for ai in 0..self.apps.len() {
                let (acomp, asite, aline, atag) = (self.apps[ai].comp, self.apps[ai].site, self.apps[ai].line, self.apps[ai].tag.clone());
                for xi in 0..self.apps[ai].passed.len() {
                    let (field, xe, xenv) = self.apps[ai].passed[xi].clone();
                    let ts = targets(self, acomp, &field);
                    if ts.is_empty() {
                        continue;
                    }
                    let cap = self.stored(xe, xenv, &mut HashSet::new(), false);
                    for t in ts {
                        let limit = match t.strip_prefix("d:") {
                            Some(d) => d.parse::<i64>().unwrap_or(0),
                            None => self.prov_anchor(asite, &t[2..]),
                        };
                        if let Some(&leak) = cap.iter().find(|&&c| self.syms[c].prop_of.is_none() && self.regions[self.syms[c].region].depth > limit) {
                            self.line = aline;
                            let ln = self.syms[leak].name.clone();
                            self.err(
                                "REGION_ESCAPE",
                                "O-3",
                                format!(
                                    "<{} {}>: the closure passed captures {} (declared in a region that ends sooner), and {} stores {} (itself, or through a component it passes it to) where it outlives it",
                                    atag, arg_show(&field), ln, atag, if field == "*" { "a field of it" } else { field.as_str() }
                                ),
                            );
                        }
                        for &c in &cap {
                            if let Some((comp, f)) = self.syms[c].prop_of.clone() {
                                if limit < self.regions[comp].depth && self.retain(comp, &f, t.clone()) {
                                    changed = true;
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    /// The depth, in the site's lexical tree, of the region a provision written from beneath `site` lives as long as.
    fn prov_anchor(&self, site: RId, key: &str) -> i64 {
        let mut r = Some(site);
        while let Some(ri) = r {
            let reg = &self.regions[ri];
            if reg.provides.contains(key) {
                return reg.depth;
            }
            if let Some((comp, ksite)) = reg.kids {
                // RG-4c: children see the component's provisions, then the site's
                if self.regions[comp].provides.contains(key) {
                    return self.regions[ksite].depth;
                }
                r = Some(ksite);
                continue;
            }
            if reg.is_component_root {
                return reg.depth - 1; // above the component: it outlives every name in it
            }
            r = reg.parent;
        }
        0
    }

    // ---- views ----
    fn markup(&mut self, ms: &'a [Markup], env: EId, view_root: bool) {
        let mut styles = 0;
        for m in ms {
            if let Some(l) = m.line {
                self.line = l as i64;
            }
            let region = self.reg(env);
            match &m.kind {
                MarkupKind::Text(_) => {}
                MarkupKind::Style(_) => {
                    if !view_root {
                        self.err("STYLE_PLACEMENT", "CSS-1", "a <style> is written at the top level of a component's view (or the program's): it scopes that whole view, branches and loops included — move it there".into());
                    } else {
                        styles += 1;
                        if styles > 1 {
                            self.err("STYLE_PLACEMENT", "CSS-1", "a second <style> in one view: a view has one stylesheet".into());
                        }
                    }
                }
                MarkupKind::Read(e) => {
                    self.comp("reader", env, None, Some("{…}".into()), |c| c.expr(e, env, Ctx::reactive(), None));
                    self.readers.push(ReaderRec { region, e, env, line: self.line });
                }
                MarkupKind::El { tag, attrs, children } => {
                    if let Some((pe, field, ok)) = self.prop_tag(tag, env) {
                        // RG-4e: a component value the caller passed, applied here
                        if !ok {
                            self.err("UNKNOWN_COMPONENT", "RG-4e", format!("<{}> applies props.{}, which the props' type does not declare a component: write `{}: Component`", tag, field, field));
                        }
                        self.allowed.insert(pe as *const Expr);
                        // read where it is applied: what it lets out is checked here (R-f-5)
                        self.comp("reader", env, None, Some(format!("<{}>", tag)), |c| c.expr(pe, env, Ctx::reactive(), None));
                        self.readers.push(ReaderRec { region, e: pe, env, line: self.line });
                        // its arguments are read here: the component it will be is not known
                        for a in attrs {
                            let h = is_handler(&a.name);
                            let c2 = if h { Ctx::imperative() } else { Ctx::reactive() };
                            self.comp(if h { "handler" } else { "reader" }, env, None, Some(format!("{} {}", tag, a.name)), |c| c.expr(&a.e, env, c2, None));
                            if !h {
                                self.readers.push(ReaderRec { region, e: &a.e, env, line: self.line });
                            }
                        }
                        self.markup(children, env, false);
                        continue;
                    }
                    if is_upper_tag(tag) {
                        let s = self.lookup(env, tag);
                        let is_comp = s.is_some_and(|s| self.syms[s].kind == SymKind::Comp);
                        if !is_comp {
                            if s.is_some_and(|s| self.syms[s].kind == SymKind::Import) {
                                self.err("UNKNOWN_COMPONENT", "RG-4a", format!("<{}> is imported from JS, which declares no component {}: declare it beside the module, `export component {}(props: {{ … }})` (MO-11a)", tag, tag, tag));
                            } else {
                                self.err("UNKNOWN_COMPONENT", "RG-4a", format!("<{}> is not a component declared here", tag));
                            }
                        }
                        let values = self.component_values(tag, attrs, env);
                        // RG-4e: values for an .rx component's `Component` props
                        let passed = self.passed_values(tag, attrs, env);
                        let args: Vec<&'a Attr> = attrs.iter().enumerate().filter(|(i, _)| !values.iter().any(|(j, _)| j == i)).map(|(_, a)| a).collect();
                        for a in &args {
                            let h = is_handler(&a.name);
                            let c2 = if h { Ctx::imperative() } else { Ctx::reactive() };
                            self.comp(if h { "handler" } else { "prop" }, env, None, Some(format!("{} {}", tag, a.name)), |c| c.expr(&a.e, env, c2, None));
                        }
                        if is_comp {
                            let cr = self.syms[s.unwrap()].comp_region.unwrap();
                            self.apps.push(AppRec { comp: cr, site: region, line: self.line, tag: tag.clone(), args: args.iter().filter(|a| !is_handler(&a.name)).map(|a| (field_of(&a.name), &a.e, env)).collect(), passed: args.iter().map(|a| (field_of(&a.name), &a.e, env)).collect() });
                            for a in attrs.iter().filter(|a| is_handler(&a.name) && matches!(a.e.k, ExprKind::Fn { .. })) {
                                self.comp_handlers.push(HandlerRec { attrs, kids: children, h: &a.e, env, region, line: self.line, what: format!("<{}> {}", tag, a.name), comp: Some(cr) });
                            }
                            let kids = self.region(Some(region), "children", false, Some(tag.clone()));
                            self.regions[kids].kids = Some((cr, region));
                            let kenv = self.env(Some(env), kids);
                            self.markup(children, kenv, false);
                            for (_, v) in &values {
                                self.apply_value(v, &[], m.line, kenv);
                            }
                            self.apply_factory(s.unwrap(), kids, m.line);
                            // RG-4e: owned where the component applies props.<field>
                            for (field, v) in &passed {
                                let at = self.region(Some(region), "children", false, Some(tag.clone()));
                                self.regions[at].kids = Some((cr, region));
                                self.regions[at].kids_field = Some(field.clone());
                                let aenv = self.env(Some(env), at);
                                self.apply_value(v, &[], m.line, aenv);
                            }
                        } else {
                            self.markup(children, env, false);
                        }
                        continue;
                    }
                    for a in attrs {
                        let h = is_handler(&a.name);
                        let c2 = if h { Ctx::imperative() } else { Ctx::reactive() };
                        self.comp(if h { "handler" } else { "reader" }, env, None, Some(format!("{} {}", tag, a.name)), |c| c.expr(&a.e, env, c2, None));
                        if !h {
                            self.readers.push(ReaderRec { region, e: &a.e, env, line: self.line });
                        } else {
                            self.handlers.push(HandlerRec { attrs, kids: children, h: &a.e, env, region, line: self.line, what: format!("<{}> {}", tag, a.name), comp: None });
                        }
                    }
                    self.markup(children, env, false);
                }
                MarkupKind::Mif { c, t, t_decls, f, f_decls } => {
                    self.presence(c, env);
                    self.comp("reader", env, None, Some("if".into()), |cc| cc.expr(c, env, Ctx::reactive(), None));
                    self.readers.push(ReaderRec { region, e: c, env, line: self.line });
                    let r = self.region(Some(region), "then", false, None);
                    let e1 = self.env(Some(env), r);
                    self.block(t_decls, t, e1, Ctx::reactive());
                    let r = self.region(Some(region), "else", false, None);
                    let e2 = self.env(Some(env), r);
                    self.block(f_decls, f, e2, Ctx::reactive());
                }
                MarkupKind::Mfor { name, xs, decls, body } => {
                    self.comp("reader", env, None, Some("for".into()), |c| c.expr(xs, env, Ctx::reactive(), None));
                    self.readers.push(ReaderRec { region, e: xs, env, line: self.line });
                    let src = if let ExprKind::Id(n) = &xs.k { self.lookup(env, n) } else { None };
                    if src.is_some_and(|s| self.syms[s].maps_records) || maps_into_records(xs) {
                        self.err("UNSTABLE_LIST_IDENTITY", "ST-4b", format!("for {} in …: the rows are rebuilt as fresh records on every change — declare a key (`x key id = …`)", name));
                    }
                    let r = self.region(Some(region), "for", false, None);
                    let inner = self.env(Some(env), r);
                    let s = self.new_sym(Sym::new(SymKind::Value, name, r, self.line));
                    self.envs[inner].vars.insert(name.clone(), s);
                    self.block(decls, body, inner, Ctx::reactive());
                }
                MarkupKind::Loading { on, fallback, decls, body } => {
                    if let Some(on) = on {
                        self.comp("reader", env, None, Some("loading on".into()), |c| c.expr(on, env, Ctx::reactive(), None));
                        self.readers.push(ReaderRec { region, e: on, env, line: self.line });
                    }
                    self.markup(fallback, env, false);
                    let b = self.region(Some(region), "loading", false, None);
                    self.regions[b].provides.insert(HOLD.into());
                    if let Some(on) = on {
                        self.load_ons.push(ReaderRec { region: b, e: on, env, line: self.line });
                    }
                    let be = self.env(Some(env), b);
                    self.block(decls, body, be, Ctx::reactive());
                }
                MarkupKind::Portal { to, decls, body } => {
                    if let Some(to) = to {
                        self.comp("reader", env, None, Some("portal to".into()), |c| c.expr(to, env, Ctx::reactive(), None));
                        self.readers.push(ReaderRec { region, e: to, env, line: self.line });
                    }
                    let b = self.region(Some(region), "portal", false, None);
                    self.regions[b].provides.insert(HOLD.into());
                    let be = self.env(Some(env), b);
                    self.block(decls, body, be, Ctx::reactive());
                    self.later.push(Later::Content { ms: body, env, anc: vec!["body".into()] });
                }
                MarkupKind::Errored { fallback, decls, body, err_name, classes } => {
                    let fe = self.env(Some(env), region);
                    if let Some(n) = err_name {
                        self.set_value(fe, n, self.line);
                    }
                    self.markup(fallback, fe, false);
                    if let Some(cs) = classes {
                        for n in cs {
                            self.err_class(n, env);
                        }
                    }
                    let b = self.region(Some(region), "errored", false, None);
                    self.regions[b].catches = Some(Catch::of(classes));
                    let be = self.env(Some(env), b);
                    self.block(decls, body, be, Ctx::reactive());
                }
            }
        }
    }

    // ---- SV-7d: the content model across templates ----
    /// What a component contributes where it is applied: from its signature, or its body.
    fn shape(&mut self, c: SId) -> Shape {
        if let Some(r) = self.syms[c].comp_region {
            if let Some(sig) = &self.regions[r].sig {
                return sig.shape.clone().unwrap_or_default();
            }
        }
        if let Some(s) = self.shapes.get(&c) {
            return s.clone().unwrap_or_default();
        }
        let (Some(d), Some(cenv)) = (self.syms[c].comp, self.syms[c].comp_env) else { return Shape::default() };
        let Decl::Component { view, .. } = d else { return Shape::default() };
        self.shapes.insert(c, None);
        let mut sh = Shape::default();
        let mut roots: IndexSet<String> = IndexSet::new();
        self.shape_walk(view, &[], false, cenv, &mut sh, &mut roots);
        sh.roots = roots.into_iter().collect();
        self.shapes.insert(c, Some(sh.clone()));
        sh
    }
    fn shape_walk(&mut self, ms: &'a [Markup], anc: &[String], scoped: bool, env: EId, sh: &mut Shape, roots: &mut IndexSet<String>) {
        for m in ms {
            match &m.kind {
                MarkupKind::Text(_) => {
                    if anc.is_empty() {
                        roots.insert("#text".into());
                    }
                }
                MarkupKind::Read(e) => {
                    if self.reads_children(e, env) {
                        sh.children_at.push(anc.to_vec());
                    }
                }
                MarkupKind::El { tag, attrs, children } => {
                    if tag.is_empty() {
                        self.shape_walk(children, anc, scoped, env, sh, roots);
                        continue;
                    }
                    // RG-4e: not known here (SV-7d is not checked through it)
                    if self.prop_tag(tag, env).is_some() {
                        continue;
                    }
                    if is_upper_tag(tag) {
                        self.shape_app(tag, attrs, children, &[], env, anc, scoped, sh, roots);
                        continue;
                    }
                    if anc.is_empty() {
                        roots.insert(tag.clone());
                    }
                    if P_CLOSERS.contains(tag.as_str()) && !scoped {
                        sh.closes_p = true;
                    }
                    if tag == "a" {
                        sh.a = true;
                    }
                    if tag == "form" {
                        sh.form = true;
                    }
                    let mut a2 = anc.to_vec();
                    a2.push(tag.clone());
                    self.shape_walk(children, &a2, scoped || P_SCOPE.contains(tag.as_str()), env, sh, roots);
                }
                MarkupKind::Mif { t, f, .. } => {
                    self.shape_walk(t, anc, scoped, env, sh, roots);
                    self.shape_walk(f, anc, scoped, env, sh, roots);
                }
                MarkupKind::Mfor { body, .. } => self.shape_walk(body, anc, scoped, env, sh, roots),
                MarkupKind::Loading { fallback, body, .. } | MarkupKind::Errored { fallback, body, .. } => {
                    self.shape_walk(fallback, anc, scoped, env, sh, roots);
                    self.shape_walk(body, anc, scoped, env, sh, roots);
                }
                _ => {}
            }
        }
    }
    fn reads_children(&self, e: &Expr, env: EId) -> bool {
        match &e.k {
            ExprKind::Member { o, p, .. } if p == "children" => match &o.k {
                ExprKind::Id(n) => self.lookup(env, n).is_some_and(|s| self.syms[s].kind == SymKind::Props),
                _ => false,
            },
            _ => false,
        }
    }
    /// SV-7d: every element, text and component root of a view against the elements open above it.
    /// MO-11c: the components passed to a JS component's `Component` props (by attribute index) — each checked as applied,
    /// with no arguments, among the application's children (DV-24).
    /// RG-4e: a condition may test whether an optional component prop was passed — `if props.icon`, `!icon`,
    /// `props.icon != null` — and nothing more.
    fn presence(&mut self, c: &'a Expr, env: EId) {
        let nil = |e: &Expr| matches!(e.k, ExprKind::Lit(Lit::Null) | ExprKind::Lit(Lit::Undefined)) || matches!(&e.k, ExprKind::Id(n) if n == "undefined");
        if self.comp_prop(c, env).is_some() {
            self.allowed.insert(c as *const Expr);
            self.tests.insert(c as *const Expr);
            return;
        }
        match &c.k {
            ExprKind::Un { op, e } if op == "!" => self.presence(e, env),
            ExprKind::Bin { op, l, r } if op == "&&" || op == "||" => {
                self.presence(l, env);
                self.presence(r, env);
            }
            ExprKind::Bin { op, l, r } if ["==", "!=", "===", "!=="].contains(&op.as_str()) => {
                if nil(r) {
                    self.presence(l, env)
                } else if nil(l) {
                    self.presence(r, env)
                }
            }
            _ => {}
        }
    }
    fn comp_props(&self, g: Option<RId>) -> IndexSet<String> {
        let Some(g) = g else { return IndexSet::new() };
        let r = &self.regions[g];
        if r.js {
            return IndexSet::new();
        }
        if let Some(sig) = &r.sig {
            return sig.props.iter().filter(|(_, v)| v.component).map(|(k, _)| k.clone()).collect();
        }
        r.comp_fields.clone().unwrap_or_default()
    }
    /// RG-4e: the component prop an expression reads — `props.icon`, or `Icon` bound by `{ icon: Icon }` — if any.
    fn comp_prop(&self, e: &Expr, env: EId) -> Option<(RId, String)> {
        match &e.k {
            ExprKind::Member { o, p, .. } => {
                let ExprKind::Id(n) = &o.k else { return None };
                let s = self.lookup(env, n)?;
                if self.syms[s].kind == SymKind::Props && self.comp_props(Some(self.syms[s].region)).contains(p) {
                    return Some((self.syms[s].region, p.clone()));
                }
                None
            }
            ExprKind::Id(n) => {
                let s = self.lookup(env, n)?;
                if self.syms[s].kind != SymKind::Eq {
                    return None;
                }
                let (x, xe) = self.syms[s].expr?;
                if matches!(x.k, ExprKind::Member { .. }) {
                    self.comp_prop(x, xe)
                } else {
                    None
                }
            }
            _ => None,
        }
    }
    /// RG-4e: `<props.icon />`, or `<Icon />` for `{ icon: Icon }` — a component the caller passed: (what it reads, the field,
    /// whether the props' type declares it `Component`).
    fn prop_tag(&self, tag: &str, env: EId) -> Option<(&'a Expr, String, bool)> {
        if let Some(i) = tag.find('.') {
            let p = self.lookup(env, &tag[..i])?;
            let field = &tag[i + 1..];
            if self.syms[p].kind != SymKind::Props || field.contains('.') {
                return None;
            }
            let e = self.tag_exprs.get(tag)?;
            return Some((e, field.to_string(), self.comp_props(Some(self.syms[p].region)).contains(field)));
        }
        if !is_upper_tag(tag) {
            return None;
        }
        let s = self.lookup(env, tag)?;
        if self.syms[s].kind != SymKind::Eq {
            return None;
        }
        let (x, xe) = self.syms[s].expr?;
        let ExprKind::Member { o, p, .. } = &x.k else { return None };
        let ExprKind::Id(on) = &o.k else { return None };
        if !self.lookup(xe, on).is_some_and(|t| self.syms[t].kind == SymKind::Props) {
            return None;
        }
        let e = self.tag_exprs.get(tag)?;
        Some((e, p.clone(), self.comp_prop(x, xe).is_some()))
    }
    /// RG-4e: an application's values for an .rx component's `Component` props — each component it may be (both sides of a
    /// `? :`), checked in a region of its own, owned where the component applies the prop. A component prop passed on is
    /// an argument, checked where it is applied.
    fn passed_values(&mut self, tag: &str, attrs: &'a [Attr], env: EId) -> Vec<(String, String)> {
        let g = self.lookup(env, tag).and_then(|s| self.syms[s].comp_region);
        let fields = self.comp_props(g);
        let mut out = vec![];
        fn walk<'a>(c: &mut Checker<'a>, field: &str, e: &'a Expr, env: EId, out: &mut Vec<(String, String)>) {
            match &e.k {
                ExprKind::Id(n) if is_upper_tag(n) && c.lookup(env, n).is_some_and(|s| c.syms[s].kind == SymKind::Comp) => {
                    c.value_ids.insert(e as *const Expr);
                    out.push((field.to_string(), n.clone()));
                }
                ExprKind::If { t, f, .. } => {
                    walk(c, field, t, env, out);
                    walk(c, field, f, env, out);
                }
                _ => {
                    if c.comp_prop(e, env).is_some() {
                        c.allowed.insert(e as *const Expr);
                    }
                }
            }
        }
        for a in attrs {
            if fields.contains(&a.name) {
                walk(self, &a.name, &a.e, env, &mut out);
            }
        }
        out
    }
    fn component_values(&self, tag: &str, attrs: &'a [Attr], env: EId) -> Vec<(usize, String)> {
        let Some(sig) = self.lookup(env, tag).and_then(|s| self.syms[s].comp_region).and_then(|r| self.regions[r].sig.as_ref()) else { return vec![] };
        let mut out = vec![];
        for (i, a) in attrs.iter().enumerate() {
            if !sig.props.get(&a.name).is_some_and(|p| p.component) {
                continue;
            }
            if let ExprKind::Id(n) = &a.e.k {
                if is_upper_tag(n) && self.lookup(env, n).is_some_and(|s| self.syms[s].kind == SymKind::Comp) {
                    out.push((i, n.clone()));
                }
            }
        }
        out
    }
    /// MO-11f: the components in a factory call's arguments — anywhere inside its record and array literals, and either side
    /// of a `? :` (MO-11g). A record field declared `inside f` puts its components among the children of the record's `f`
    /// (`{ component: Layout, children: [{ component: Home }] }` is `<Layout><Home /></Layout>`); a record with no `f` passes
    /// them through to the nearest one that has it.
    fn factory_tree(&mut self, s: SId) -> Vec<VTree> {
        if let Some(v) = self.factory_trees.get(&s) {
            return v.clone();
        }
        let (args, fenv, made) = self.syms[s].factory.unwrap();
        let js = made.and_then(|t| self.syms[t].js.clone());
        let empty = IndexMap::new();
        let aliases = js.as_ref().map(|j| &j.aliases).unwrap_or(&empty);
        use crate::parse::{read_type, TypeNode};
        fn walk<'a>(c: &mut Checker<'a>, e: &'a Expr, t: Option<TypeNode>, fenv: EId, al: &IndexMap<String, String>) -> Vec<VTree> {
            let read = |x: Option<&str>| read_type(x, al, &[]);
            match &e.k {
                ExprKind::Id(n) => {
                    // a value is applied by its tag, so it is capitalised as one
                    if is_upper_tag(n) && c.lookup(fenv, n).is_some_and(|t| c.syms[t].kind == SymKind::Comp) {
                        c.value_ids.insert(e as *const Expr);
                        return vec![VTree::Comp(n.clone(), vec![])];
                    }
                    vec![]
                }
                ExprKind::If { t: a, f: b, .. } => {
                    let x = walk(c, a, t.clone(), fenv, al);
                    let y = walk(c, b, t, fenv, al);
                    if x.is_empty() && y.is_empty() {
                        vec![]
                    } else {
                        vec![VTree::If(x, y)]
                    }
                }
                ExprKind::Arr(items) => {
                    let it = match &t {
                        Some(TypeNode::Arr(x)) => read(Some(x)),
                        _ => None,
                    };
                    let mut out = vec![];
                    for x in items {
                        if !matches!(x.k, ExprKind::Spread(_)) {
                            out.extend(walk(c, x, it.clone(), fenv, al));
                        }
                    }
                    out
                }
                ExprKind::Rec(fields) => {
                    let rec = match &t {
                        Some(TypeNode::Rec(r)) => Some(r),
                        _ => None,
                    };
                    let ty = |k: &str| rec.and_then(|r| r.iter().find(|x| x.0 == k)).map(|x| x.1.clone());
                    let keys: HashSet<&str> = fields.iter().filter_map(|f| if let Field::Kv { key, .. } = f { Some(key.as_str()) } else { None }).collect();
                    // [children field, its holder]
                    let nest: Option<(String, String)> = rec.and_then(|r| r.iter().find(|(k, _, inside)| inside.as_ref().is_some_and(|i| keys.contains(k.as_str()) && keys.contains(i.as_str())))).map(|(k, _, i)| (k.clone(), i.clone().unwrap()));
                    let mut kids = vec![];
                    for f in fields {
                        if let Field::Kv { key, v } = f {
                            if nest.as_ref().is_some_and(|n| &n.0 == key) {
                                kids = walk(c, v, read(ty(key).as_deref()), fenv, al);
                            }
                        }
                    }
                    let mut out = vec![];
                    for f in fields {
                        let Field::Kv { key, v } = f else { continue };
                        if nest.as_ref().is_some_and(|n| &n.0 == key) {
                            continue;
                        }
                        let x = walk(c, v, read(ty(key).as_deref()), fenv, al);
                        if nest.as_ref().is_some_and(|n| &n.1 == key) {
                            out.extend(wrap_tree(x, &kids));
                        } else {
                            out.extend(x);
                        }
                    }
                    out
                }
                _ => vec![],
            }
        }
        let mut out = vec![];
        for (i, a) in args.iter().enumerate() {
            let t = read_type(js.as_ref().and_then(|j| j.ptypes.get(i).cloned().flatten()).as_deref(), aliases, &[]);
            out.extend(walk(self, a, t, fenv, aliases));
        }
        self.factory_trees.insert(s, out.clone());
        out
    }
    /// MO-11c: `<C />` for a component value, as `markup` applies a component with no attributes; a route's children (MO-11g)
    /// are its children.
    fn apply_value(&mut self, tag: &str, kids_t: &[VTree], line: Option<usize>, env: EId) {
        if let Some(l) = line {
            self.line = l as i64;
        }
        let region = self.reg(env);
        let Some(s) = self.lookup(env, tag) else { return };
        let Some(cr) = self.syms[s].comp_region else { return };
        self.apps.push(AppRec { comp: cr, site: region, line: self.line, tag: tag.to_string(), args: vec![], passed: vec![] });
        let kids = self.region(Some(region), "children", false, Some(tag.to_string()));
        self.regions[kids].kids = Some((cr, region));
        let kenv = self.env(Some(env), kids);
        self.apply_trees(kids_t, line, kenv);
        self.apply_factory(s, kids, line);
    }
    /// MO-11g: both sides of a `? :` are checked.
    fn apply_trees(&mut self, ts: &[VTree], line: Option<usize>, env: EId) {
        for t in ts {
            match t {
                VTree::Comp(n, k) => self.apply_value(n, k, line, env),
                VTree::If(a, b) => {
                    self.apply_trees(a, line, env);
                    self.apply_trees(b, line, env);
                }
            }
        }
    }
    /// MO-11f: what a factory was given, applied among the children of its component's application, named where it was called.
    fn apply_factory(&mut self, s: SId, kids: RId, line: Option<usize>) {
        let Some((_, fenv, _)) = self.syms[s].factory else { return };
        if !self.expanding[0].insert(s) {
            return;
        }
        let ts = self.factory_tree(s);
        let fe = self.env(Some(fenv), kids);
        self.apply_trees(&ts, line, fe);
        self.expanding[0].remove(&s);
    }
    fn content_trees(&mut self, ts: &[VTree], line: Option<usize>, env: EId, anc: &[String]) {
        for t in ts {
            match t {
                VTree::Comp(n, k) => self.content_app(n, &[], &[], k, line, env, anc),
                VTree::If(a, b) => {
                    self.content_trees(a, line, env, anc);
                    self.content_trees(b, line, env, anc);
                }
            }
        }
    }
    #[allow(clippy::too_many_arguments)]
    fn shape_trees(&mut self, ts: &[VTree], env: EId, anc: &[String], scoped: bool, sh: &mut Shape, roots: &mut IndexSet<String>) {
        for t in ts {
            match t {
                VTree::Comp(n, k) => self.shape_app(n, &[], &[], k, env, anc, scoped, sh, roots),
                VTree::If(a, b) => {
                    self.shape_trees(a, env, anc, scoped, sh, roots);
                    self.shape_trees(b, env, anc, scoped, sh, roots);
                }
            }
        }
    }
    /// SV-7d at a component's application: its roots against the elements open above it, then the children it is given (and
    /// its component values, MO-11c/f) where it places them.
    #[allow(clippy::too_many_arguments)]
    fn content_app(&mut self, tag: &str, attrs: &'a [Attr], children: &'a [Markup], kids_t: &[VTree], line: Option<usize>, env: EId, anc: &[String]) {
        if let Some(l) = line {
            self.line = l as i64;
        }
        let Some(s) = self.lookup(env, tag) else { return };
        if self.syms[s].kind != SymKind::Comp {
            return;
        }
        let ss = self.shape(s);
        for r in &ss.roots {
            let what = if r == "#text" { format!("<{}>'s text", tag) } else { format!("<{}>, the root of <{}>,", r, tag) };
            let why = misnested(anc, r);
            self.report_content(anc, what, why);
        }
        let why = misnested_inside(anc, &ss);
        self.report_content(anc, format!("<{}>", tag), why);
        for ch in &ss.children_at {
            let mut a2 = anc.to_vec();
            a2.extend(ch.iter().cloned());
            self.content_check(children, env, &a2);
            for (_, v) in self.component_values(tag, attrs, env) {
                self.content_app(&v, &[], &[], &[], line, env, &a2);
            }
            self.content_trees(kids_t, line, env, &a2);
            if let Some((_, fenv, _)) = self.syms[s].factory {
                if self.expanding[1].insert(s) {
                    let ts = self.factory_tree(s);
                    self.content_trees(&ts, line, fenv, &a2);
                    self.expanding[1].remove(&s);
                }
            }
        }
    }
    /// SV-7d's summary of a component application inside a view (`shape`): its roots and flags, then its children and
    /// component values where it places them.
    #[allow(clippy::too_many_arguments)]
    fn shape_app(&mut self, tag: &str, attrs: &'a [Attr], children: &'a [Markup], kids_t: &[VTree], env: EId, anc: &[String], scoped: bool, sh: &mut Shape, roots: &mut IndexSet<String>) {
        let Some(s) = self.lookup(env, tag) else { return };
        if self.syms[s].kind != SymKind::Comp {
            return;
        }
        let ss = self.shape(s);
        if anc.is_empty() {
            for r in &ss.roots {
                roots.insert(r.clone());
            }
        }
        if ss.closes_p && !scoped {
            sh.closes_p = true;
        }
        if ss.a {
            sh.a = true;
        }
        if ss.form {
            sh.form = true;
        }
        for ch in &ss.children_at {
            let mut a2 = anc.to_vec();
            a2.extend(ch.iter().cloned());
            let sc = scoped || ch.iter().any(|t| P_SCOPE.contains(t.as_str()));
            self.shape_walk(children, &a2, sc, env, sh, roots);
            for (_, v) in self.component_values(tag, attrs, env) {
                self.shape_app(&v, &[], &[], &[], env, &a2, sc, sh, roots);
            }
            self.shape_trees(kids_t, env, &a2, sc, sh, roots);
            if let Some((_, fenv, _)) = self.syms[s].factory {
                if self.expanding[2].insert(s) {
                    let ts = self.factory_tree(s);
                    self.shape_trees(&ts, fenv, &a2, sc, sh, roots);
                    self.expanding[2].remove(&s);
                }
            }
        }
    }
    fn content_check(&mut self, ms: &'a [Markup], env: EId, anc: &[String]) {
        for m in ms {
            if let Some(l) = m.line {
                self.line = l as i64;
            }
            match &m.kind {
                MarkupKind::Text(s) => {
                    if !js_trim(s).is_empty() {
                        let why = misnested(anc, "#text");
                        self.report_content(anc, "text".into(), why);
                    }
                }
                MarkupKind::El { tag, attrs, children } => {
                    if tag.is_empty() {
                        self.content_check(children, env, anc);
                        continue;
                    }
                    if self.prop_tag(tag, env).is_some() {
                        continue;
                    }
                    if is_upper_tag(tag) {
                        self.content_app(tag, attrs, children, &[], m.line, env, anc);
                        continue;
                    }
                    let why = misnested(anc, tag);
                    self.report_content(anc, format!("<{}>", tag), why);
                    let mut a2 = anc.to_vec();
                    a2.push(tag.clone());
                    self.content_check(children, env, &a2);
                }
                MarkupKind::Mif { t, f, .. } => {
                    self.content_check(t, env, anc);
                    self.content_check(f, env, anc);
                }
                MarkupKind::Mfor { body, .. } => self.content_check(body, env, anc),
                MarkupKind::Loading { fallback, body, .. } | MarkupKind::Errored { fallback, body, .. } => {
                    self.content_check(fallback, env, anc);
                    self.content_check(body, env, anc);
                }
                _ => {}
            }
        }
    }
    fn report_content(&mut self, anc: &[String], what: String, why: Option<String>) {
        if let Some(why) = why {
            self.err("CONTENT_MODEL", "SV-7d", format!("{} inside <{}>: the browser's HTML parser {}, so the served page is not the tree the client builds", what, anc.last().map(|s| s.as_str()).unwrap_or("undefined"), why));
        }
    }

    // ---- R-8: a handler's snapshot of a value that may be absent or failing ----
    /// R-8: every element handler's snapshot reads of an equation that can have no value yet (a first load with no `-> v`)
    /// or can fail, unless handled (`-> v`; a `try` or `catch` for the failure) or covered (the element's `disabled` reads
    /// it, or the element sits in a `loading` / `errored` region whose content reads it).
    fn snapshot_guards(&mut self) {
        let mut hs: Vec<(&'a [Attr], &'a Expr, EId, RId, i64, String, Option<RId>)> = self.handlers.iter().map(|h| (h.attrs, h.h, h.env, h.region, h.line, h.what.clone(), None)).collect();
        hs.extend(self.comp_handlers.iter().map(|h| (h.attrs, h.h, h.env, h.region, h.line, h.what.clone(), h.comp)));
        let mut absent_memo: HashMap<SId, bool> = HashMap::new();
        let mut done: HashSet<*const Expr> = HashSet::new();
        // values that can be absent or fail: what a value another reads takes its absence or failure from
        let risky: Vec<SId> = (0..self.syms.len()).filter(|&t| matches!(self.syms[t].kind, SymKind::Eq | SymKind::Source)).collect();
        let risky: Vec<SId> = risky.into_iter().filter(|&t| self.absent(t, &mut HashMap::new(), &mut HashSet::new()) || (self.syms[t].fails_t.is_some() && !self.sym_fails(t).cls.is_empty())).collect();
        for (attrs, h, env, region, line, what, comp) in hs {
            if !done.insert(h as *const Expr) {
                continue;
            }
            if comp.is_none() {
                self.prop_snapshot_guards(attrs, h, env, region, line, &what);
            }
            let mut locals: HashSet<String> = HashSet::new();
            let mut reads: Vec<(String, bool)> = vec![];
            snapshot_reads(Node::E(h), false, &mut locals, &mut reads);
            let mut seen: HashSet<SId> = HashSet::new();
            for (n, caught) in reads {
                if locals.contains(&n) {
                    continue;
                }
                let Some(s) = self.lookup(env, &n) else { continue };
                if !matches!(self.syms[s].kind, SymKind::Eq | SymKind::Source) || seen.contains(&s) {
                    continue;
                }
                let absent = self.absent(s, &mut absent_memo, &mut HashSet::new());
                let cls = if !caught && self.syms[s].fails_t.is_some() { self.sym_fails(s).cls } else { IndexSet::new() };
                let failing = !cls.is_empty();
                if !absent && !failing {
                    continue;
                }
                seen.insert(s);
                // a `disabled` that reads `s` covers the handler; for a failure it must read the value, since
                // `pending? s` of a failed `s` is false and leaves the element enabled
                // a callback prop is covered as well when the element hands the component the value by another prop
                // (the child shows it, and guards its own click)
                // (the child shows it, and guards its own click): the value, or a value it takes its failure from
                let from: Vec<SId> = if comp.is_some() { self.syms[s].expr.map(|(te, tenv)| risky.iter().copied().filter(|&u| u != s && self.depends_in(te, tenv, u, &mut HashSet::new(), false)).collect()).unwrap_or_default() } else { vec![] };
                let site_args: Vec<(String, &'a Expr, EId)> = attrs.iter().filter(|a| !is_handler(&a.name)).map(|a| (field_of(&a.name), &a.e, env)).collect();
                let disabled_by = |probes: bool| attrs.iter().any(|a| (a.name == "disabled" && self.sure_depends(&a.e, env, s, probes)) || (comp.is_some_and(|g| !is_handler(&a.name) && self.child_shows(g, &field_of(&a.name), probes, &site_args)) && (self.depends_in(&a.e, env, s, &mut HashSet::new(), probes) || from.iter().any(|&u| self.depends_in(&a.e, env, u, &mut HashSet::new(), probes)))));
                let need_hold = absent && !disabled_by(true) && !self.region_reads(region, s);
                let need_catch = failing && !disabled_by(false) && !self.region_reads_failure(region, s, &cls);
                if !need_hold && !need_catch {
                    continue;
                }
                let why = match (need_hold, need_catch) {
                    (true, true) => "can have no value yet (a first load) and can fail",
                    (true, false) => "can have no value yet (a first load)",
                    _ => "can fail",
                };
                self.line = line;
                self.err(
                    "UNGUARDED_SNAPSHOT",
                    "R-8",
                    format!(
                        "{} reads {} as a snapshot, and {} {}: the click then {} — move the element inside a `loading` / `errored` region whose content reads {} (with `disabled={{pending? {}}}` for a new question){}",
                        what,
                        n,
                        n,
                        why,
                        if need_hold { "sees no value" } else { "throws its error" },
                        n,
                        n,
                        if need_catch { format!(", or read it inside `try {{ … }} catch (e) {{ … }}`") } else { String::new() }
                    ),
                );
            }
        }
    }

    /// R-8 through props: an element handler that reads `props.f` as a snapshot, where some site gives the component a
    /// value for `f` that can fail, and neither the child (an `errored` region whose content reads `props.f`, or a
    /// `disabled` that reads it) nor the site (an `errored` region whose content reads the value) covers it.
    fn prop_snapshot_guards(&mut self, attrs: &'a [Attr], h: &'a Expr, env: EId, region: RId, line: i64, what: &str) {
        let mut locals: HashSet<String> = HashSet::new();
        let mut reads: Vec<(String, String, bool)> = vec![];
        prop_snapshot_reads(Node::E(h), false, &mut locals, &mut reads);
        let mut seen: HashSet<(String, String)> = HashSet::new();
        for (root, f, caught) in reads {
            if caught || locals.contains(&root) || !seen.insert((root.clone(), f.clone())) {
                continue;
            }
            let Some(ps) = self.lookup(env, &root) else { continue };
            if self.syms[ps].kind != SymKind::Props {
                continue;
            }
            let g = self.syms[ps].region;
            let failing: Vec<SId> = (0..self.syms.len()).filter(|&t| matches!(self.syms[t].kind, SymKind::Eq | SymKind::Source) && self.syms[t].fails_t.is_some()).collect();
            let failing: Vec<(SId, IndexSet<String>)> = failing.into_iter().map(|t| (t, self.sym_fails(t).cls)).filter(|(_, cls)| !cls.is_empty()).collect();
            let sites: Vec<(RId, i64, String, &'a Expr, EId, Vec<(String, &'a Expr, EId)>)> = self.apps.iter().filter(|a| a.comp == g).flat_map(|a| a.args.iter().filter(|(n, _, _)| *n == f).map(move |(_, e, aenv)| (a.site, a.line, a.tag.clone(), *e, *aenv, a.args.clone()))).collect();
            'site: for (site, sline, tag, e, aenv, args) in sites {
                for (t, cls) in &failing {
                    let t = *t;
                    if !self.depends_in(e, aenv, t, &mut HashSet::new(), false) || self.region_reads_failure(site, t, cls) {
                        continue;
                    }
                    // a failure `t` takes from another failing value `u` is shown wherever `u` is
                    let from = |u: SId| u != t && self.syms[t].expr.is_some_and(|(te, tenv)| self.depends_in(te, tenv, u, &mut HashSet::new(), false));
                    if failing.iter().any(|(u, ucls)| from(*u) && self.region_reads_failure(site, *u, ucls)) {
                        continue;
                    }
                    // the child covers it when its `disabled`, or the content of an `errored` region around the element,
                    // reads a prop this site binds to a value that reads `t` (it then fails with it, and the region shows it)
                    let covered = args.iter().any(|(gf, ge, genv)| {
                        self.depends_in(ge, *genv, t, &mut HashSet::new(), false)
                            && (attrs.iter().any(|a| a.name == "disabled" && reads_member_sure(&a.e, &root, gf, Some((root.as_str(), &args)))) || self.region_fails(region, cls, |rd| self.depends_member_sure(rd.e, rd.env, &root, gf, Some((root.as_str(), &args)))))
                    });
                    if !covered {
                        let tn = self.syms[t].name.clone();
                        self.line = line;
                        self.err(
                            "UNGUARDED_SNAPSHOT",
                            "R-8",
                            format!(
                                "{} reads {}.{} as a snapshot, and <{}> (line {}) gives it a value that reads {}, which can fail: the click then throws its error — read in the handler only what its region shows, or move the element inside an `errored` region whose content reads {}.{}, or read it inside `try {{ … }} catch (e) {{ … }}`",
                                what, root, f, tag, sline, tn, root, f
                            ),
                        );
                        break 'site;
                    }
                }
            }
        }
    }
    /// `depends_member` over the parts of `e` that every evaluation reads (`sure_parts`)
    fn depends_member_sure(&self, e: &Expr, env: EId, root: &str, f: &str, site: SiteArgs) -> bool {
        let mut ps = vec![];
        sure_parts(e, site, &mut ps);
        ps.iter().any(|p| match &p.k {
            ExprKind::Bin { l, r, .. } => self.depends_member_sure(l, env, root, f, site) || self.depends_member_sure(r, env, root, f, site),
            ExprKind::Un { e, .. } => self.depends_member_sure(e, env, root, f, site),
            _ => self.depends_member(p, env, root, f, &mut HashSet::new()),
        })
    }
    /// `depends_in` over the parts of `e` that every evaluation reads (`sure_parts`); an equation read is followed whole
    fn sure_depends(&self, e: &Expr, env: EId, s: SId, probes: bool) -> bool {
        let mut ps = vec![];
        sure_parts(e, None, &mut ps);
        ps.iter().any(|p| match &p.k {
            ExprKind::Bin { l, r, .. } => self.sure_depends(l, env, s, probes) || self.sure_depends(r, env, s, probes),
            ExprKind::Un { e, .. } => self.sure_depends(e, env, s, probes),
            _ => self.depends_in(p, env, s, &mut HashSet::new(), probes),
        })
    }
    /// whether component `g` reads `props.f` in an `errored` region's content (`probes`: or in a `disabled`), so a value
    /// bound to `f` that fails takes the elements there down with it
    fn child_shows(&self, g: RId, f: &str, probes: bool, site: &[(String, &'a Expr, EId)]) -> bool {
        // a component from another module (its body isn't here): trust that it shows what it is handed
        let Some(ps) = (0..self.syms.len()).find(|&t| self.syms[t].kind == SymKind::Props && self.syms[t].region == g) else { return true };
        let root = self.syms[ps].name.clone();
        let site: SiteArgs = Some((root.as_str(), site));
        let comp_of_r = |mut r: RId| loop {
            if self.regions[r].is_component_root || self.regions[r].parent.is_none() {
                return r;
            }
            r = self.regions[r].parent.unwrap();
        };
        let in_g = |r: RId| comp_of_r(r) == g;
        self.readers.iter().any(|rd| in_g(rd.region) && self.depends_member_sure(rd.e, rd.env, &root, f, site) && {
            let mut cur = Some(rd.region);
            let mut hit = false;
            while let Some(c) = cur {
                if self.regions[c].catches.is_some() || (probes && self.regions[c].provides.contains(HOLD)) {
                    hit = true;
                    break;
                }
                if self.regions[c].is_component_root {
                    break;
                }
                cur = self.regions[c].parent;
            }
            hit
        }) || self.handlers.iter().any(|h| in_g(h.region) && h.attrs.iter().any(|a| a.name == "disabled" && reads_member_sure(&a.e, &root, f, site)))
    }

    // AC-1j. Check the consumer, after all writers (including guesses) have resolved.
    fn held_transient_reads(&mut self) {
        let mut hidden = HashSet::new();
        for (&sym, (seed, writes)) in &self.literal_writes {
            let &[a, b] = writes.as_slice() else { continue };
            let StmtKind::Write { target: x, e: Expr { k: ExprKind::Lit(v), .. } } = &a.k else { continue };
            let StmtKind::Write { target: y, e: Expr { k: ExprKind::Lit(w), .. } } = &b.k else { continue };
            if !x.path.is_empty() || !y.path.is_empty() || v == *seed || w != *seed {
                continue;
            }
            if self.actions.iter().any(|act| held_pair(act.body, a, b)) {
                hidden.insert(sym);
            }
        }
        if hidden.is_empty() {
            return;
        }
        let mut found = vec![];
        for rd in &self.readers {
            let mut stack = vec![(Node::E(rd.e), Vec::<&str>::new())];
            while let Some((n, bound)) = stack.pop() {
                let Node::E(e) = n else { continue };
                match &e.k {
                    ExprKind::Latest(_) | ExprKind::Pending(_) | ExprKind::Peek(_) | ExprKind::Fn { .. } | ExprKind::ServerFn { .. } | ExprKind::Draft { .. } => {}
                    ExprKind::Catch { e, name: Some(name), alt, .. } => {
                        let mut inner = bound.clone();
                        inner.push(name);
                        stack.push((Node::E(alt), inner));
                        stack.push((Node::E(e), bound));
                    }
                    ExprKind::Id(name) if !bound.contains(&name.as_str()) => {
                        if self.lookup(rd.env, name).is_some_and(|s| hidden.contains(&s)) {
                            found.push((rd.line, name));
                        }
                    }
                    _ => stack.extend(children(n, false).into_iter().rev().map(|child| (child, bound.clone()))),
                }
            }
        }
        for (line, name) in found {
            self.line = line;
            self.err("HELD_TRANSIENT_READ", "AC-1j", format!("This read of `{name}` sees its committed value. The action holds the change across an await and restores the initial value before it lands. To show the held value, read `latest {name}`. For a busy indicator, use `pending? {name}`."));
        }
    }

    // ---- AC-3a: a guess a click can make while its target loads a new question ----
    /// AC-3a (D-34, Solid's `OPTIMISTIC_WRITE_WHILE_LOADING`): a handler starts a guess (in its own body, an inferred
    /// or inline action, or a named action it calls) on an equation or source that awaits, whose question reads what
    /// the click reads (a selection, a row), from an element that is not covered (R-8: inside a `loading` region whose
    /// content reads the target, or `disabled` reading it). While that question is out the guess composes on the
    /// previous answer, and the new answer replaces it: the user's change disappears while its action is out.
    fn guess_while_loading(&mut self) {
        let hs: Vec<(&'a [Attr], &'a [Markup], &'a Expr, EId, RId, i64, String)> = self.handlers.iter().map(|h| (h.attrs, h.kids, h.h, h.env, h.region, h.line, h.what.clone())).collect();
        let acts: Vec<(String, i64, &'a [Stmt], EId)> = self.actions.iter().map(|a| (a.name.clone(), a.line, a.body, a.env)).collect();
        let mut done: HashSet<*const Expr> = HashSet::new();
        for (attrs, kids, h, env, region, line, what) in hs {
            if !done.insert(h as *const Expr) {
                continue;
            }
            // a form submits only through its buttons: disabled submit buttons block it (HTML implicit submission)
            let mut submits: Vec<&'a [Attr]> = vec![];
            if what == "<form> onSubmit" {
                submit_buttons(kids, &mut submits);
            }
            // the bodies the click runs: the handler, the actions it calls by name, and (MO: through components) what a
            // site binds to a callback prop it calls, `props.f(…)`, with the actions that calls (`site`: that app)
            let mut bodies: Vec<(Node<'a>, EId, Option<String>, Option<usize>)> = vec![(Node::E(h), env, None, None)];
            let mut work: Vec<(Node<'a>, EId, Option<usize>)> = vec![(Node::E(h), env, None)];
            let mut followed: HashSet<*const Expr> = HashSet::new();
            while let Some((n, nenv, site)) = work.pop() {
                if let Node::E(Expr { k: ExprKind::Call { f, .. }, .. }) = n {
                    if let ExprKind::Id(name) = &f.k {
                        if let Some(a) = self.lookup(nenv, name) {
                            if self.syms[a].kind == SymKind::Action {
                                let l = self.syms[a].line;
                                for (an, al, body, aenv) in &acts {
                                    if an == name && *al == l {
                                        bodies.extend(body.iter().map(|st| (Node::S(st), *aenv, Some(name.clone()), site)));
                                    }
                                }
                            }
                        }
                    }
                    if let ExprKind::Member { o, p: pf, .. } = &f.k {
                        if let ExprKind::Id(root) = &o.k {
                            if let Some(ps) = self.lookup(nenv, root) {
                                if self.syms[ps].kind == SymKind::Props && site.is_none() {
                                    let g = self.syms[ps].region;
                                    for (i, ap) in self.apps.iter().enumerate() {
                                        if ap.comp != g {
                                            continue;
                                        }
                                        for (an, ae, aenv) in &ap.passed {
                                            if an == pf && followed.insert(*ae as *const Expr) {
                                                // an action passed by name runs its body; anything else (an arrow) runs as written
                                                let named = if let ExprKind::Id(nm) = &ae.k { self.lookup(*aenv, nm).filter(|&a| self.syms[a].kind == SymKind::Action).map(|a| (nm.clone(), self.syms[a].line)) } else { None };
                                                if let Some((nm, l)) = named {
                                                    for (an2, al, body, benv) in &acts {
                                                        if *an2 == nm && *al == l {
                                                            bodies.extend(body.iter().map(|st| (Node::S(st), *benv, Some(format!("{root}.{pf}` = `{nm}")), Some(i))));
                                                        }
                                                    }
                                                } else {
                                                    bodies.push((Node::E(ae), *aenv, Some(format!("{root}.{pf}")), Some(i)));
                                                    work.push((Node::E(ae), *aenv, Some(i)));
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                work.extend(children(n, false).into_iter().map(|c| (c, nenv, site)));
            }
            // what the click is about: the names those bodies read, outside their own writes and guesses
            let mut inputs: Vec<SId> = vec![];
            for (root, benv, _, _) in &bodies {
                let mut st = vec![*root];
                while let Some(n) = st.pop() {
                    match n {
                        Node::S(x) if matches!(x.k, StmtKind::Optimistic { .. } | StmtKind::Write { .. }) => continue,
                        Node::E(x) => {
                            if let ExprKind::Id(name) = &x.k {
                                if let Some(v) = self.lookup(*benv, name) {
                                    if matches!(self.syms[v].kind, SymKind::Source | SymKind::Eq | SymKind::Value | SymKind::Props) && !inputs.contains(&v) {
                                        inputs.push(v);
                                    }
                                }
                            }
                        }
                        _ => {}
                    }
                    st.extend(children(n, false));
                }
            }
            let mut seen: HashSet<SId> = HashSet::new();
            for (root, benv, via, site) in bodies {
                let mut st = vec![root];
                while let Some(n) = st.pop() {
                    if let Node::S(x) = n {
                        if let StmtKind::Optimistic { target, .. } = &x.k {
                            if let Some(t) = self.lookup(benv, &target.name) {
                                if !seen.contains(&t)
                                    && self.awaits(t, &mut HashSet::new())
                                    && (self.asks_about(t, &inputs) || self.unpainted(t))
                                    && !attrs.iter().any(|a| a.name == "disabled" && self.depends(&a.e, env, t, &mut HashSet::new()))
                                    && !(!submits.is_empty() && submits.iter().all(|b| b.iter().any(|a| a.name == "disabled" && self.depends(&a.e, env, t, &mut HashSet::new()))))
                                    && !self.region_reads(region, t)
                                    && !site.is_some_and(|i| self.site_covers(i, t, attrs, region))
                                {
                                    seen.insert(t);
                                    let n = &target.name;
                                    let why = if self.asks_about(t, &inputs) {
                                        format!("while {n} is loading a new question (its question reads what the click reads): the guess composes on the previous answer, and the new answer replaces it, so the change disappears while it is out (D-34)")
                                    } else {
                                        format!("before {n}'s first answer (its question awaits with no first paint): there is no value to guess over yet, and Solid's dev build throws OPTIMISTIC_WRITE_BEFORE_LOAD")
                                    };
                                    self.line = line;
                                    self.err(
                                        "GUESS_WHILE_LOADING",
                                        "AC-3a",
                                        format!(
                                            "{what} {} `guess {n}` {why} — put the element inside the `loading` region whose content reads {n}, or give it `disabled={{pending? {n}}}`, or keep the pending change in a source of its own until it lands",
                                            match &via { Some(a) => format!("starts `{a}`, which can run"), None => "can run".into() }
                                        ),
                                    );
                                }
                            }
                        }
                    }
                    st.extend(children(n, false));
                }
            }
        }
    }
    /// AC-3a: `t`'s value comes from an `await` (with or without a first paint), here or in what it reads.
    fn awaits(&self, t: SId, busy: &mut HashSet<SId>) -> bool {
        let Some((e, env)) = self.syms[t].expr else { return false };
        if !busy.insert(t) {
            return false;
        }
        let mut stack = vec![Node::E(e)];
        while let Some(n) = stack.pop() {
            if let Node::E(x) = n {
                match &x.k {
                    ExprKind::Fn { .. } | ExprKind::ServerFn { .. } | ExprKind::Peek(_) => continue,
                    ExprKind::Await { .. } => return true,
                    ExprKind::Id(name) => {
                        if let Some(u) = self.lookup(env, name) {
                            if u != t && matches!(self.syms[u].kind, SymKind::Eq | SymKind::Source) && self.awaits(u, busy) {
                                return true;
                            }
                        }
                        continue;
                    }
                    _ => {}
                }
            }
            stack.extend(children(n, false));
        }
        false
    }
    /// AC-3a through a callback prop: the click runs what app `i` binds to the prop, and the element in the child is
    /// covered for `t` when the app sits inside a `loading` region whose content reads `t`, or the element's `disabled`
    /// (or a `loading` region around it in the child) reads a prop this app binds to a value that reads `t`.
    fn site_covers(&self, i: usize, t: SId, attrs: &[Attr], region: RId) -> bool {
        let ap = &self.apps[i];
        if self.region_reads(ap.site, t) {
            return true;
        }
        // the app itself sits in a `loading` region and hands the child a value that reads `t`: the child is shown
        // only once `t` has answered
        let mut cur = Some(ap.site);
        while let Some(c) = cur {
            if self.regions[c].provides.contains(HOLD) && ap.args.iter().any(|(_, ge, genv)| self.depends(ge, *genv, t, &mut HashSet::new())) {
                return true;
            }
            if self.regions[c].is_component_root {
                break;
            }
            cur = self.regions[c].parent;
        }
        let Some(ps) = (0..self.syms.len()).find(|&p| self.syms[p].kind == SymKind::Props && self.syms[p].region == ap.comp) else { return true };
        let root = self.syms[ps].name.clone();
        let args = ap.args.clone();
        args.iter().any(|(gf, ge, genv)| {
            self.depends(ge, *genv, t, &mut HashSet::new())
                && (attrs.iter().any(|a| a.name == "disabled" && reads_member(&a.e, &root, gf)) || {
                    let mut cur = Some(region);
                    let mut hit = false;
                    while let Some(c) = cur {
                        if self.regions[c].provides.contains(HOLD) && self.readers.iter().any(|rd| self.inside(rd.region, c) && reads_member(rd.e, &root, gf)) {
                            hit = true;
                            break;
                        }
                        if self.regions[c].is_component_root {
                            break;
                        }
                        cur = self.regions[c].parent;
                    }
                    hit
                })
        })
    }
    /// AC-3a: `t`'s own question awaits with no first paint (`-> v`): before its first answer it has no value to guess
    /// over (Solid's dev build throws `OPTIMISTIC_WRITE_BEFORE_LOAD`), whatever the click reads.
    fn unpainted(&self, t: SId) -> bool {
        let Some((e, _)) = self.syms[t].expr else { return false };
        let mut stack = vec![Node::E(e)];
        while let Some(n) = stack.pop() {
            if let Node::E(x) = n {
                match &x.k {
                    ExprKind::Fn { .. } | ExprKind::ServerFn { .. } | ExprKind::Peek(_) => continue,
                    ExprKind::Await { init, .. } => {
                        if init.is_none() {
                            return true;
                        }
                    }
                    _ => {}
                }
            }
            stack.extend(children(n, false));
        }
        false
    }
    /// AC-3a: `t`'s question reads one of `inputs` (what a click reads) that does not itself follow `t`.
    fn asks_about(&self, t: SId, inputs: &[SId]) -> bool {
        let Some((e, env)) = self.syms[t].expr else { return false };
        inputs.iter().any(|&i| i != t && !self.syms[i].expr.is_some_and(|(ie, ienv)| self.depends(ie, ienv, t, &mut HashSet::new())) && self.depends(e, env, i, &mut HashSet::new()))
    }
    /// R-8: `s` can be read before its first answer: an `await` with no first paint (`-> v`, R-7) in it or what it reads.
    fn absent(&self, s: SId, memo: &mut HashMap<SId, bool>, busy: &mut HashSet<SId>) -> bool {
        self.sym_absent(s, false, memo, busy)
    }
    /// `first`: on the first load (CN-3d) rather than at any time (R-8). `memo` is per mode.
    fn sym_absent(&self, s: SId, first: bool, memo: &mut HashMap<SId, bool>, busy: &mut HashSet<SId>) -> bool {
        if let Some(&b) = memo.get(&s) {
            return b;
        }
        if self.holds_mode.get() {
            // MO-10: a reader may hold; a primitive's other parts are bound as they are
            if self.syms[s].reader {
                return true;
            }
            if matches!(self.syms[s].foreign, Some(FShape::Part(Part::Fn | Part::Value))) {
                return false;
            }
        }
        let Some((e, env)) = self.syms[s].expr else { return false };
        if !busy.insert(s) {
            return false;
        }
        let out = self.expr_absent(e, env, Some(s), first, memo, busy);
        busy.remove(&s);
        memo.insert(s, out);
        out
    }
    /// `e` can have no value yet: it awaits without a first paint (`-> v`), here or in an equation it reads (a probe
    /// too: R-9, no verdict before a first answer). R-8 (a handler's snapshot, at any time): `peek` is the snapshot's own read, and
    /// every branch counts. CN-3d (`first`): only what the first load surely asks: a question behind a condition
    /// (`c ? null : await f()`, `c && await f()`, a `catch`'s alternative) waits only if `c` lets it, which the
    /// checker cannot know.
    fn expr_absent(&self, e: &Expr, env: EId, own: Option<SId>, first: bool, memo: &mut HashMap<SId, bool>, busy: &mut HashSet<SId>) -> bool {
        let mut stack = vec![Node::E(e)];
        while let Some(n) = stack.pop() {
            if let Node::E(x) = n {
                match &x.k {
                    ExprKind::Fn { .. } | ExprKind::ServerFn { .. } => continue,
                    ExprKind::Peek(_) if !first => continue,
                    ExprKind::Await { init: None, .. } => return true,
                    ExprKind::Await { init: Some(_), .. } => continue,
                    ExprKind::If { c, .. } if first => {
                        stack.push(Node::E(c));
                        continue;
                    }
                    ExprKind::Bin { op, l, .. } if first && matches!(op.as_str(), "&&" | "||" | "??") => {
                        stack.push(Node::E(l));
                        continue;
                    }
                    ExprKind::Catch { e: inner, .. } if first => {
                        stack.push(Node::E(inner));
                        continue;
                    }
                    ExprKind::Id(name) => {
                        if let Some(t) = self.lookup(env, name) {
                            if Some(t) != own && matches!(self.syms[t].kind, SymKind::Eq | SymKind::Source) && self.sym_absent(t, first, memo, busy) {
                                return true;
                            }
                        }
                        continue;
                    }
                    _ => {}
                }
            }
            stack.extend(children(n, false));
        }
        false
    }
    /// CN-3e: a `loading on(k)` region re-arms when `k` changes, to show its fallback while what it waits on loads again.
    /// A reader outside the region of an equation that region waits on, and that `k` re-asks, holds the same change
    /// (nothing above it shows a fallback), so the region's fallback can never show: the change waits silently. Solid's
    /// dev build warns this at run time (LOADING_ON_OUTSIDE_HOLD); the checker sees it when both reads are in one
    /// component. `latest`, `pending?` and `peek` reads hold nothing.
    fn loading_on_outside(&mut self) {
        let mut found: Vec<(i64, String, String)> = vec![];
        let all_keys: Vec<Vec<(SId, Option<&str>)>> = self.load_ons.iter().map(|lo| self.on_keys(lo)).collect();
        for (li, lo) in self.load_ons.iter().enumerate() {
            let keys = &all_keys[li];
            // a reader in another region that re-arms on the same change shows that region's fallback: it holds nothing
            let rearmed = |r: RId| self.load_ons.iter().enumerate().any(|(oi, o)| oi != li && self.inside(r, o.region) && all_keys[oi].iter().any(|k| keys.contains(k)));
            // what the region waits on: questions read inside it that a key re-asks
            let mut waits: Vec<SId> = vec![];
            for rd in &self.readers {
                if !self.inside(rd.region, lo.region) {
                    continue;
                }
                for t in self.held_reads(rd.e, rd.env) {
                    if !waits.contains(&t) && keys.iter().any(|&(k, f)| t == k || self.syms[t].expr.is_some_and(|(e, env)| self.reads_key(e, env, k, f, &mut HashSet::new()))) {
                        waits.push(t);
                    }
                }
            }
            for rd in self.readers.iter().chain(self.effect_ins.iter()) {
                if self.inside(rd.region, lo.region) || std::ptr::eq(rd.e, lo.e) || self.regions[rd.region].component != self.regions[lo.region].component || rearmed(rd.region) {
                    continue;
                }
                let held = self.held_reads(rd.e, rd.env);
                if let Some(&t) = waits.iter().find(|&&t| held.contains(&t)) {
                    found.push((rd.line, self.syms[t].name.clone(), show(lo.e)));
                }
            }
        }
        for (line, name, on) in found {
            self.line = line;
            self.err(
                "LOADING_ON_OUTSIDE_HOLD",
                "CN-3e",
                format!(
                    "`{}` is read here, outside the `loading on({})` region that waits on it: when `{}` changes this read holds the change, so the region's fallback never shows and the old content stays up with no sign of the wait — move the read under the region, or read `latest {}` here",
                    name, on, on, name
                ),
            );
        }
    }
    /// CN-3e: the keys of a `loading on(…)`: the names its `on` reads, and for props the field read (`on(props.selected)`
    /// keys on `selected` alone).
    fn on_keys(&self, lo: &ReaderRec<'a>) -> Vec<(SId, Option<&'a str>)> {
        let mut keys = vec![];
        let mut stack = vec![Node::E(lo.e)];
        while let Some(n) = stack.pop() {
            if let Node::E(x) = n {
                if let ExprKind::Member { o, p, .. } = &x.k {
                    if let ExprKind::Id(name) = &o.k {
                        if let Some(t) = self.lookup(lo.env, name).filter(|&t| self.syms[t].kind == SymKind::Props) {
                            keys.push((t, Some(p.as_str())));
                            continue;
                        }
                    }
                }
                if let ExprKind::Id(name) = &x.k {
                    if let Some(t) = self.lookup(lo.env, name) {
                        keys.push((t, None));
                    }
                    continue;
                }
            }
            stack.extend(children(n, false));
        }
        keys
    }
    /// CN-3e: `e` reads `k` (with `f`, only the prop field `k.f`), directly or through the equations it reads.
    fn reads_key(&self, e: &Expr, env: EId, k: SId, f: Option<&str>, busy: &mut HashSet<SId>) -> bool {
        let Some(f) = f else { return self.depends(e, env, k, busy) };
        let mut stack = vec![Node::E(e)];
        while let Some(n) = stack.pop() {
            if let Node::E(x) = n {
                match &x.k {
                    ExprKind::Fn { .. } | ExprKind::ServerFn { .. } => continue,
                    ExprKind::Member { o, p, .. } if p == f && matches!(&o.k, ExprKind::Id(name) if self.lookup(env, name) == Some(k)) => return true,
                    ExprKind::Id(name) => {
                        if let Some(t) = self.lookup(env, name) {
                            if let Some((te, tenv)) = self.syms[t].expr {
                                if busy.insert(t) && self.reads_key(te, tenv, k, Some(f), busy) {
                                    return true;
                                }
                            }
                        }
                        continue;
                    }
                    _ => {}
                }
            }
            stack.extend(children(n, false));
        }
        false
    }
    /// CN-3e: the questions (async equations and sources) `e` holds on: what it reads, directly or through the equations it
    /// reads, outside `latest`, `pending?` and `peek`.
    fn held_reads(&self, e: &Expr, env: EId) -> Vec<SId> {
        let mut out = vec![];
        let mut busy = HashSet::new();
        let mut stack = vec![(e, env)];
        while let Some((e, env)) = stack.pop() {
            let mut nodes = vec![Node::E(e)];
            while let Some(n) = nodes.pop() {
                if let Node::E(x) = n {
                    match &x.k {
                        ExprKind::Fn { .. } | ExprKind::ServerFn { .. } | ExprKind::Peek(_) | ExprKind::Latest(_) | ExprKind::Pending(_) => continue,
                        ExprKind::Id(name) => {
                            if let Some(t) = self.lookup(env, name) {
                                if matches!(self.syms[t].kind, SymKind::Eq | SymKind::Source) && busy.insert(t) {
                                    self.holds_mode.set(true);
                                    let held = self.absent(t, &mut HashMap::new(), &mut HashSet::new());
                                    self.holds_mode.set(false);
                                    if held {
                                        out.push(t);
                                    }
                                    if let Some((te, tenv)) = self.syms[t].expr {
                                        stack.push((te, tenv));
                                    }
                                }
                            }
                            continue;
                        }
                        _ => {}
                    }
                }
                nodes.extend(children(n, false));
            }
        }
        out
    }
    /// R-8: `e` reads `s`, directly or through the equations it reads.
    fn depends(&self, e: &Expr, env: EId, s: SId, busy: &mut HashSet<SId>) -> bool {
        self.depends_in(e, env, s, busy, true)
    }
    /// `probes: false`: only reads of `s`'s value count, not of its verdict (`pending? s`), which takes no failure
    /// (R-8, ruled 2026-11-13).
    fn depends_in(&self, e: &Expr, env: EId, s: SId, busy: &mut HashSet<SId>, probes: bool) -> bool {
        let mut stack = vec![Node::E(e)];
        while let Some(n) = stack.pop() {
            if let Node::E(x) = n {
                match &x.k {
                    ExprKind::Fn { .. } | ExprKind::ServerFn { .. } => continue,
                    ExprKind::Pending(_) if !probes => continue,
                    ExprKind::Id(name) => {
                        if let Some(t) = self.lookup(env, name) {
                            if t == s {
                                return true;
                            }
                            if let Some((te, tenv)) = self.syms[t].expr {
                                if busy.insert(t) && self.depends_in(te, tenv, s, busy, probes) {
                                    return true;
                                }
                            }
                        }
                        continue;
                    }
                    _ => {}
                }
            }
            stack.extend(children(n, false));
        }
        false
    }
    /// R-8 through props: whether `e` reads `root.f` (or all of `root`), itself or through the equations it reads.
    fn depends_member(&self, e: &Expr, env: EId, root: &str, f: &str, busy: &mut HashSet<SId>) -> bool {
        let mut stack = vec![Node::E(e)];
        while let Some(n) = stack.pop() {
            if let Node::E(x) = n {
                match &x.k {
                    ExprKind::Fn { .. } | ExprKind::ServerFn { .. } | ExprKind::Pending(_) => continue,
                    ExprKind::Member { o, p, .. } => {
                        if let ExprKind::Id(r) = &o.k {
                            if r == root {
                                if p == f {
                                    return true;
                                }
                                continue;
                            }
                        }
                    }
                    ExprKind::Id(name) => {
                        if name == root {
                            return true;
                        }
                        if let Some(t) = self.lookup(env, name) {
                            if let Some((te, tenv)) = self.syms[t].expr {
                                if busy.insert(t) && self.depends_member(te, tenv, root, f, busy) {
                                    return true;
                                }
                            }
                        }
                        continue;
                    }
                    _ => {}
                }
            }
            stack.extend(children(n, false));
        }
        false
    }
    /// R-8: some `loading` region around `r` has a reader of `s` in it. A reader inside a nested `loading` doesn't count:
    /// that one takes the wait, so the outer content stays on screen.
    fn region_reads(&self, r: RId, s: SId) -> bool {
        self.around(r).into_iter().filter(|&c| self.regions[c].provides.contains(HOLD)).any(|c| {
            self.readers.iter().any(|rd| {
                self.inside(rd.region, c)
                    && !self.between(rd.region, c).any(|m| self.regions[m].provides.contains(HOLD))
                    && self.depends_in(rd.e, rd.env, s, &mut HashSet::new(), true)
            })
        })
    }
    /// R-8, the failure half: whichever of its classes `cls` the value fails with, some `errored` region around `r` has a
    /// reader (`reads`) whose failure gets to it. A nested `errored` takes the classes it catches (R-f-4) and lets the
    /// others through.
    fn region_fails(&self, r: RId, cls: &IndexSet<String>, reads: impl Fn(&ReaderRec<'a>) -> bool) -> bool {
        let regions: Vec<RId> = self.around(r).into_iter().filter(|&c| self.regions[c].catches.is_some()).collect();
        if regions.is_empty() {
            return false;
        }
        let from: Vec<RId> = self.readers.iter().filter(|rd| regions.iter().any(|&c| self.inside(rd.region, c)) && reads(rd)).map(|rd| rd.region).collect();
        cls.iter().all(|k| {
            regions.iter().any(|&c| from.iter().any(|&f| self.inside(f, c) && !self.between(f, c).any(|m| self.regions[m].catches.as_ref().is_some_and(|x| x.caught(k)))))
        })
    }
    /// `region_fails` for the readers of `s`. A read under `pending?` doesn't count: the region catches only what its
    /// content reads (ruled 2026-11-13, found by the desk9 reference's fuzz seed 11).
    fn region_reads_failure(&self, r: RId, s: SId, cls: &IndexSet<String>) -> bool {
        self.region_fails(r, cls, |rd| self.depends_in(rd.e, rd.env, s, &mut HashSet::new(), false))
    }
    /// `r` and the regions around it, up to its component's root.
    fn around(&self, r: RId) -> Vec<RId> {
        let mut out = vec![r];
        let mut c = r;
        while let Some(p) = self.regions[c].parent.filter(|_| !self.regions[c].is_component_root) {
            out.push(p);
            c = p;
        }
        out
    }
    /// The regions from `r` (included) out to `anc` (not included), for an `r` inside `anc`.
    fn between(&self, r: RId, anc: RId) -> impl Iterator<Item = RId> + '_ {
        std::iter::successors(Some(r), |&c| self.regions[c].parent).take_while(move |&c| c != anc)
    }
    fn inside(&self, r: RId, anc: RId) -> bool {
        let mut cur = Some(r);
        while let Some(c) = cur {
            if c == anc {
                return true;
            }
            cur = self.regions[c].parent;
        }
        false
    }

    // ---- R-f: failures ----
    fn sym_fails(&mut self, s: SId) -> Fails {
        let (e, env) = match &mut self.syms[s].fails_t {
            None => return Fails::default(),
            Some(FailsT::Fixed(x)) => return Fails { cls: x.clone(), props: vec![] },
            Some(FailsT::Expr { cache: Some(c), .. }) => return c.clone(),
            Some(FailsT::Expr { busy: true, .. }) => return Fails::default(),
            Some(FailsT::Expr { e, env, busy, .. }) => {
                *busy = true;
                (*e, *env)
            }
        };
        let f = self.fails_of(e, env, false, &HashMap::new());
        if let Some(FailsT::Expr { e: e2, cache, busy, .. }) = &mut self.syms[s].fails_t {
            if std::ptr::eq(*e2, e) {
                *busy = false;
                *cache = Some(f.clone());
            }
        }
        f
    }
    fn sym_server_rejects(&mut self, s: SId) -> IndexSet<String> {
        let (body, env) = match &self.syms[s].server_rejects {
            None => return ["Error".to_string()].into_iter().collect(),
            Some(ServerRejects::Fixed(x)) => return x.clone(),
            Some(ServerRejects::Body { cache: Some(c), .. }) => return c.clone(),
            Some(ServerRejects::Body { body, env, .. }) => (*body, *env),
        };
        let mut out = self.stmts_fails(body, env, &HashMap::new()).cls;
        out.insert("Error".into());
        if let Some(ServerRejects::Body { cache, .. }) = &mut self.syms[s].server_rejects {
            *cache = Some(out.clone());
        }
        out
    }
    /// R-f-2/3/4: the failures an expression's evaluation can produce. `imp`: imperative scope, where closures are not run
    /// now. `bound`: catch bindings in scope and what they caught (for a rethrow).
    fn fails_of(&mut self, e: &'a Expr, env: EId, imp: bool, bound: &HashMap<String, IndexSet<String>>) -> Fails {
        self.fails_node(Node::E(e), env, imp, bound)
    }
    fn fails_node(&mut self, n: Node<'a>, env: EId, imp: bool, bound: &HashMap<String, IndexSet<String>>) -> Fails {
        let mut out = Fails::default();
        let e = match n {
            // RG-4e: a presence test applies nothing
            Node::E(e) if self.tests.contains(&(e as *const Expr)) => return out,
            Node::E(e) => e,
            Node::S(Stmt { k: StmtKind::Throw(x), .. }) => {
                // a statement walked as an expression shares the expression's `throw` case
                let f = self.fails_of(x, env, imp, bound);
                out.add(f);
                out.cls.insert(self.class_of(x, env, bound));
                return out;
            }
            Node::S(_) => {
                for c in children(n, false) {
                    let f = self.fails_node(c, env, imp, bound);
                    out.add(f);
                }
                return out;
            }
        };
        match &e.k {
            ExprKind::Lit(_) | ExprKind::Pending(_) | ExprKind::Pre { .. } | ExprKind::ServerFn { .. } => out,
            ExprKind::Id(name) => {
                if bound.contains_key(name) {
                    return out;
                }
                let Some(s) = self.lookup(env, name) else { return out };
                match self.syms[s].kind {
                    SymKind::Props => {
                        out.props.push(PropRef { comp: self.syms[s].region, field: "*".into(), pre: vec![] });
                        out
                    }
                    SymKind::Eq | SymKind::Source if self.syms[s].fails_t.is_some() => {
                        let f = self.sym_fails(s);
                        out.add(f);
                        out
                    }
                    _ => out,
                }
            }
            ExprKind::Member { o, p, .. } => {
                if let ExprKind::Id(on) = &o.k {
                    if !bound.contains_key(on) {
                        if let Some(s) = self.lookup(env, on) {
                            if self.syms[s].kind == SymKind::Props {
                                out.props.push(PropRef { comp: self.syms[s].region, field: p.clone(), pre: vec![] });
                                return out;
                            }
                        }
                    }
                }
                let f = self.fails_of(o, env, imp, bound);
                out.add(f);
                out
            }
            ExprKind::Use(name) => {
                let Some(c) = self.lookup(env, name).and_then(|s| self.syms[s].ctx.clone()) else { return out };
                if let Some((_, fails)) = &c.contract {
                    out.cls.extend(fails.iter().cloned());
                    return out;
                }
                let mut i = 0;
                while i < self.provisions.len() {
                    let (pk, pe, penv) = (self.provisions[i].key.clone(), self.provisions[i].e, self.provisions[i].env);
                    if pk == c.key {
                        let f = self.fails_of(pe, penv, false, &HashMap::new());
                        out.add(f);
                    }
                    i += 1;
                }
                out
            }
            ExprKind::Await { e: inner, init, .. } => {
                let f = self.fails_of(inner, env, imp, bound);
                out.add(f);
                if let Some(i) = init {
                    let f = self.fails_of(i, env, imp, bound);
                    out.add(f);
                }
                // AC-1: an equation's answer already carries its failures through
                // fails_of above. Reading it adds no new promise rejection.
                if imp && self.equation_operand(inner, env) {
                    return out;
                }
                for c in self.rejects(inner, env, &mut HashSet::new()) {
                    out.cls.insert(c);
                }
                out
            }
            ExprKind::Throw(x) => {
                let f = self.fails_of(x, env, imp, bound);
                out.add(f);
                out.cls.insert(self.class_of(x, env, bound));
                out
            }
            ExprKind::Catch { e: inner, name, classes, alt } => {
                let inn = self.fails_of(inner, env, imp, bound);
                let c = Catch::of(classes);
                let got: IndexSet<String> = inn.cls.iter().filter(|x| c.caught(x)).cloned().collect();
                for x in &inn.cls {
                    if !c.caught(x) {
                        out.cls.insert(x.clone());
                    }
                }
                for pr in &inn.props {
                    let mut pre = pr.pre.clone();
                    pre.push(c.clone());
                    out.props.push(PropRef { comp: pr.comp, field: pr.field.clone(), pre });
                }
                let mut b2 = bound.clone();
                if let Some(n) = name {
                    b2.insert(n.clone(), if c == Catch::All { inn.cls.clone() } else { got });
                }
                let f = self.fails_of(alt, env, imp, &b2);
                out.add(f);
                out
            }
            ExprKind::Fn { params, body, stmts } => {
                if imp || stmts.is_some() {
                    return out;
                }
                let mut b2 = bound.clone();
                for p in params {
                    b2.insert(p.clone(), IndexSet::new());
                }
                let region = self.reg(env);
                let inner = self.env(Some(env), region);
                for p in params {
                    self.set_value(inner, p, 0);
                }
                let f = self.fails_of(body, inner, imp, &b2);
                out.add(f);
                out
            }
            ExprKind::Call { f, args } => {
                match &f.k {
                    ExprKind::Id(fname) if !bound.contains_key(fname) => {
                        if let Some(s) = self.lookup(env, fname) {
                            let k = self.syms[s].kind;
                            if k == SymKind::Fn && self.syms[s].fails_t.is_some() {
                                let x = self.sym_fails(s);
                                out.add(x);
                            } else if !matches!(k, SymKind::ErrClass | SymKind::Import | SymKind::Action | SymKind::Server) {
                                let x = self.fails_of(f, env, imp, bound);
                                out.add(x);
                            }
                        }
                    }
                    _ => {
                        let x = self.fails_of(f, env, imp, bound);
                        out.add(x);
                    }
                }
                for a in args {
                    let x = self.fails_of(a, env, imp, bound);
                    out.add(x);
                }
                out
            }
            ExprKind::Draft { seed, body } => {
                let x = self.fails_of(seed, env, imp, bound);
                out.add(x);
                for st in body {
                    if let StmtKind::Let { e, .. } | StmtKind::Expr(e) | StmtKind::Write { e, .. } = &st.k {
                        let x = self.fails_of(e, env, imp, bound);
                        out.add(x);
                    }
                }
                out
            }
            _ => {
                for c in children(Node::E(e), false) {
                    let x = self.fails_node(c, env, imp, bound);
                    out.add(x);
                }
                out
            }
        }
    }
    /// R-f-8: what an awaited value's promise may reject with.
    fn rejects(&mut self, e: &'a Expr, env: EId, seen: &mut HashSet<SId>) -> IndexSet<String> {
        fn root(x: &Expr) -> &Expr {
            match &x.k {
                ExprKind::Member { o, .. } | ExprKind::Index { o, .. } => root(o),
                _ => x,
            }
        }
        let error = || -> IndexSet<String> { ["Error".to_string()].into_iter().collect() };
        match &e.k {
            ExprKind::Lit(_) | ExprKind::Tpl(_) | ExprKind::Arr(_) | ExprKind::Rec(_) | ExprKind::Bin { .. } | ExprKind::Un { .. } => IndexSet::new(),
            ExprKind::If { t, f, .. } => {
                let mut a = self.rejects(t, env, seen);
                a.extend(self.rejects(f, env, seen));
                a
            }
            ExprKind::Call { f, args } => {
                let r = root(f);
                if let ExprKind::Id(fname) = &f.k {
                    if fname == "until" && self.lookup(env, "until").is_none() {
                        return match args.first() {
                            Some(Expr { k: ExprKind::Fn { body, stmts: None, .. }, .. }) => self.fails_of(body, env, false, &HashMap::new()).cls,
                            _ => IndexSet::new(),
                        };
                    }
                }
                if let ExprKind::Id(rn) = &r.k {
                    if let Some(s) = self.lookup(env, rn) {
                        let k = self.syms[s].kind;
                        if k == SymKind::Import {
                            return self.syms[s].rejects.clone().unwrap_or_else(error);
                        }
                        if k == SymKind::Server {
                            return if self.syms[s].server_rejects.is_some() { self.sym_server_rejects(s) } else { error() };
                        }
                        if k == SymKind::Fn {
                            if let Some((t, te)) = self.syms[s].fn_tail {
                                if matches!(&f.k, ExprKind::Id(_)) && !seen.contains(&s) {
                                    seen.insert(s);
                                    return self.rejects(t, te, seen);
                                }
                            }
                            if let Some(rj) = &self.syms[s].rejects {
                                return rj.clone();
                            }
                        }
                        if k == SymKind::Action {
                            return IndexSet::new();
                        }
                    }
                }
                error()
            }
            ExprKind::Id(name) => {
                if let Some(s) = self.lookup(env, name) {
                    if let Some((x, xe)) = self.syms[s].expr {
                        if !seen.contains(&s) {
                            seen.insert(s);
                            return self.rejects(x, xe, seen);
                        }
                    }
                }
                error()
            }
            _ => error(),
        }
    }
    /// R-f-3: the class a `throw` fails with — a declared class's construction, a rethrown catch binding, else Error.
    fn class_of(&self, e: &Expr, env: EId, bound: &HashMap<String, IndexSet<String>>) -> String {
        if let ExprKind::Call { f, .. } = &e.k {
            if let ExprKind::Id(n) = &f.k {
                if self.lookup(env, n).is_some_and(|s| matches!(self.syms[s].kind, SymKind::ErrClass | SymKind::Import)) {
                    return n.clone();
                }
            }
        }
        if let ExprKind::Id(n) = &e.k {
            if let Some(b) = bound.get(n) {
                return if b.len() == 1 {
                    b[0].clone()
                } else if !b.is_empty() {
                    b.iter().cloned().collect::<Vec<_>>().join("|")
                } else {
                    "Error".into()
                };
            }
        }
        "Error".into()
    }
    /// R-f-6: the failures an action body lets out.
    fn stmts_fails(&mut self, ss: &'a [Stmt], env0: EId, bound: &HashMap<String, IndexSet<String>>) -> Fails {
        let mut out = Fails::default();
        let region = self.reg(env0);
        let env = self.env(Some(env0), region);
        for s in ss {
            match &s.k {
                StmtKind::Let { name, e, .. } => {
                    let f = self.fails_of(e, env, true, bound);
                    out.add(f);
                    self.set_value(env, name, 0);
                }
                StmtKind::Expr(e) => {
                    let f = self.fails_of(e, env, true, bound);
                    out.add(f);
                }
                StmtKind::Return(e) => {
                    if let Some(e) = e {
                        let f = self.fails_of(e, env, true, bound);
                        out.add(f);
                    }
                }
                StmtKind::Write { target, e } | StmtKind::Optimistic { target, e } => {
                    for p in &target.path {
                        if let PathSeg::Expr(x) = p {
                            let f = self.fails_of(x, env, true, bound);
                            out.add(f);
                        }
                    }
                    let f = self.fails_of(e, env, true, bound);
                    out.add(f);
                }
                StmtKind::Throw(e) => {
                    let f = self.fails_of(e, env, true, bound);
                    out.add(f);
                    for c in self.class_of(e, env, bound).split('|') {
                        out.cls.insert(c.to_string());
                    }
                }
                StmtKind::Sif { c, t, f } => {
                    let x = self.fails_of(c, env, true, bound);
                    out.add(x);
                    let x = self.stmts_fails(t, env, bound);
                    out.add(x);
                    let x = self.stmts_fails(f, env, bound);
                    out.add(x);
                }
                StmtKind::Try { body, catch_name, catch_classes, handler, fin } => {
                    let b = self.stmts_fails(body, env, bound);
                    if let Some(h) = handler {
                        let c = Catch::of(catch_classes);
                        for x in &b.cls {
                            if !c.caught(x) {
                                out.cls.insert(x.clone());
                            }
                        }
                        for pr in &b.props {
                            let mut pre = pr.pre.clone();
                            pre.push(c.clone());
                            out.props.push(PropRef { comp: pr.comp, field: pr.field.clone(), pre });
                        }
                        let mut b2 = bound.clone();
                        if let Some(n) = catch_name {
                            b2.insert(n.clone(), b.cls.iter().filter(|x| c.caught(x)).cloned().collect());
                        }
                        let henv = self.env(Some(env), region);
                        if let Some(n) = catch_name {
                            self.set_value(henv, n, 0);
                        }
                        let x = self.stmts_fails(h, henv, &b2);
                        out.add(x);
                    } else {
                        out.add(b);
                    }
                    if let Some(f) = fin {
                        let x = self.stmts_fails(f, env, bound);
                        out.add(x);
                    }
                }
                StmtKind::Action(_) | StmtKind::Refresh(_) | StmtKind::Affects(_) => {}
            }
        }
        out
    }

    // ---- R-f-5/6 and RG-7b over the static application tree ----
    fn resolve_tree(&mut self) {
        let readers: Vec<(RId, &'a Expr, EId, i64)> = self.readers.iter().map(|r| (r.region, r.e, r.env, r.line)).collect();
        let mut reader_f = vec![];
        for &(region, e, env, line) in &readers {
            let f = self.fails_of(e, env, false, &HashMap::new());
            reader_f.push((region, e, line, f));
        }
        let mut memo = HashMap::new();
        for &(region, e, env, line) in &readers {
            if self.rows_of(e, env).contains("client") || (self.opts.spa && self.expr_absent(e, env, None, true, &mut memo, &mut HashSet::new())) {
                self.uses.push(UseRec { region, name: HOLD.into(), line, display: show(e) });
            }
        }
        let apps: Vec<(usize, Vec<(String, &'a Expr, EId)>)> = self.apps.iter().enumerate().map(|(i, a)| (i, a.args.clone())).collect();
        let mut arg_r = vec![];
        for (i, args) in &apps {
            for (field, e, env) in args {
                if self.rows_of(e, *env).contains("client") || (self.opts.spa && self.expr_absent(e, *env, None, true, &mut memo, &mut HashSet::new())) {
                    arg_r.push((*i, field.clone()));
                }
            }
        }
        let mut arg_f = vec![];
        for (i, args) in &apps {
            for (field, e, env) in args {
                let f = self.fails_of(e, *env, false, &HashMap::new());
                arg_f.push((*i, field.clone(), f));
            }
        }
        let actions: Vec<(String, &'a [Stmt], EId, i64)> = self.actions.iter().map(|a| (a.name.clone(), a.body, a.env, a.line)).collect();
        let mut act_f = vec![];
        for (name, body, env, line) in &actions {
            let f = self.stmts_fails(body, *env, &HashMap::new());
            act_f.push((name.clone(), *line, f));
        }
        let pre = |cs: &[Catch]| -> Vec<Step> { cs.iter().map(|f| Step { f: Some(f.clone()), p: None }).collect() };
        let mut occ = vec![];
        for (region, _, _, f) in &reader_f {
            for pr in &f.props {
                occ.push(Occ { comp: pr.comp, field: pr.field.clone(), pre: pre(&pr.pre), via: Via::Reader(*region) });
            }
        }
        for (i, field, f) in &arg_f {
            for pr in &f.props {
                let a = &self.apps[*i];
                occ.push(Occ { comp: pr.comp, field: pr.field.clone(), pre: pre(&pr.pre), via: Via::Arg { comp: a.comp, field: field.clone(), site: a.site } });
            }
        }
        for (name, line, f) in &act_f {
            for pr in &f.props {
                occ.push(Occ { comp: pr.comp, field: pr.field.clone(), pre: pre(&pr.pre), via: Via::Action { line: *line, name: name.clone() } });
            }
        }
        self.occ = occ;
        self.reader_f = reader_f;
        self.arg_r = arg_r;
        self.arg_f = arg_f;

        let top = self.esc(None);
        for it in top.fails {
            self.line = it.line;
            let suffix = if it.cls == "Error" { String::new() } else { format!(": {}", it.cls) };
            self.err(
                "UNHANDLED_FAILURE",
                "R-f-5",
                format!(
                    "a reader of {} can fail with {} and no catch or errored boundary above it discharges {} — show it where it is read: `errored fallback(e{}) {{ … }} {{ … }}` around the reader (or `await … catch (e) => …` at the await, to make the rejection an answer)",
                    it.what, it.cls, it.cls, suffix
                ),
            );
        }
        for it in top.reqs {
            self.line = it.line;
            if it.name == HOLD && self.opts.spa {
                self.err(
                    "ASYNC_OUTSIDE_LOADING_BOUNDARY",
                    "CN-3d",
                    format!(
                        "{} can have no value yet, and no `loading` region above it holds it on some path that renders it: in a client-only build the first load would show nothing until it answers — put it under `loading fallback {{ … }} {{ … }}`, or give the await a first paint (`await f() -> v`). Later answers are transitions and need no region",
                        it.what
                    ),
                );
                continue;
            }
            if it.name == HOLD {
                self.err(
                    "CLIENT_QUESTION_UNHELD",
                    "SV-7b",
                    format!(
                        "{} awaits `client` JS, and no `loading` region above it holds it on any path that renders it: the server never asks a client question, so it could never finish this page — put the reader under `loading fallback {{ … }} {{ … }}`, or give the await a first paint (`await f() -> v`)",
                        it.what
                    ),
                );
                continue;
            }
            let file = it.name.split('#').next().unwrap_or("").split('/').last().unwrap_or("").to_string();
            self.err("CONTEXT_NOT_FOUND", "RG-7b", format!("{}: no provision of {} (declared in {}) above this region on any path that renders it", it.what, key_name(&it.name), file));
        }
        for (name, line, f) in act_f {
            if !f.cls.is_empty() {
                self.line = line;
                self.err(
                    "UNCAUGHT_ACTION_FAILURE",
                    "R-f-6",
                    format!(
                        "action {} can fail with {} and does not catch it: a handler cannot (it does not await the action) — `try {{ … }} catch (e) {{ … }}` in the body",
                        name,
                        f.cls.iter().cloned().collect::<Vec<_>>().join(", ")
                    ),
                );
            }
        }
    }
    /// The steps from a region up to its component's root (or the program's), through children's reads.
    fn routes(&mut self, r0: RId) -> Vec<Vec<Step>> {
        if let Some(m) = self.r_memo.get(&r0) {
            return m.clone();
        }
        if self.r_busy.contains(&r0) {
            return vec![];
        }
        self.r_busy.insert(r0);
        let mut local: Vec<Step> = vec![];
        let mut out: Vec<Vec<Step>> = vec![];
        let mut r = Some(r0);
        while let Some(ri) = r {
            let (catches, provides, kids, kfield, root) = {
                let reg = &self.regions[ri];
                (reg.catches.clone(), reg.provides.clone(), reg.kids, reg.kids_field.clone(), reg.is_component_root || reg.parent.is_none())
            };
            if catches.is_some() || !provides.is_empty() {
                local.push(Step { f: catches, p: if provides.is_empty() { None } else { Some(Catch::Set(provides)) } });
            }
            if let Some((comp, site)) = kids {
                for p in self.pf(comp, kfield.as_deref().unwrap_or("children")) {
                    if p.term.is_none() {
                        for q in self.routes(site) {
                            let mut c = local.clone();
                            c.extend(p.chain.iter().cloned());
                            c.extend(q);
                            out.push(c);
                        }
                    }
                }
                break;
            }
            if root {
                out = vec![local.clone()];
                break;
            }
            r = self.regions[ri].parent;
        }
        let out = dedupe_chains(out);
        self.r_busy.remove(&r0);
        self.r_memo.insert(r0, out.clone());
        out
    }
    fn via(&mut self, v: &Via) -> Vec<PFEntry> {
        match v {
            Via::Reader(region) => self.routes(*region).into_iter().map(|q| PFEntry { chain: q, term: None }).collect(),
            Via::Arg { comp, field, site } => {
                let mut out = vec![];
                for p in self.pf(*comp, field) {
                    if p.term.is_some() {
                        out.push(p);
                    } else {
                        for q in self.routes(*site) {
                            let mut c = p.chain.clone();
                            c.extend(q);
                            out.push(PFEntry { chain: c, term: None });
                        }
                    }
                }
                out
            }
            Via::Action { line, name } => vec![PFEntry { chain: vec![], term: Some((*line, name.clone())) }],
        }
    }
    /// Where a component's prop field goes once read — up to its root, or out of an action.
    fn pf(&mut self, g: RId, field: &str) -> Vec<PFEntry> {
        if let Some(sig) = &self.regions[g].sig {
            // a spread ("*") goes wherever any field goes
            let ss: Vec<_> = if field == "*" { sig.props.values().collect() } else { sig.props.get(field).or_else(|| sig.props.get("*")).into_iter().collect() };
            let mut out = vec![];
            for s in ss {
                out.push(PFEntry { chain: vec![Step { f: Some(s.f.clone()), p: Some(s.p.clone()) }], term: None });
                if let Some((af, an)) = &s.action {
                    out.push(PFEntry { chain: vec![Step { f: Some(af.clone()), p: None }], term: Some((-1, an.clone())) });
                }
            }
            return out;
        }
        let k = (self.regions[g].id, field.to_string());
        if let Some(m) = self.pf_memo.get(&k) {
            return m.clone();
        }
        if self.pf_busy.contains(&k) {
            return vec![];
        }
        self.pf_busy.insert(k.clone());
        let mut out = vec![];
        let occ = self.occ.clone();
        for o in &occ {
            if o.comp == g && (o.field == field || o.field == "*" || field == "*") {
                for v in self.via(&o.via) {
                    let mut c = o.pre.clone();
                    c.extend(v.chain);
                    out.push(PFEntry { chain: c, term: v.term });
                }
            }
        }
        let res = dedupe_entries(out);
        self.pf_busy.remove(&k);
        self.pf_memo.insert(k, res.clone());
        res
    }
    /// What escapes each component's root (and the program's): failures and provisions.
    fn esc(&mut self, c: Option<RId>) -> Esc {
        if let Some(ci) = c {
            if let Some(sig) = &self.regions[ci].sig {
                return Esc {
                    fails: sig.own.iter().map(|o| Item { cls: o.cls.clone(), line: -1, what: match &o.at { Some(at) => format!("{} at {}", o.what, at), None => o.what.clone() } }).collect(),
                    reqs: sig.requires.iter().map(|n| Req { name: n.clone(), line: -1, what: if n == HOLD { "a reader of a client question".into() } else { format!("use {}", key_name(n)) } }).collect(),
                };
            }
        }
        if let Some(m) = self.esc_memo.get(&c) {
            return m.clone();
        }
        if self.esc_busy.contains(&c) {
            return Esc::default();
        }
        self.esc_busy.insert(c);
        let mut res = Esc::default();
        let mut seen: HashSet<String> = HashSet::new();
        let push_f = |res: &mut Esc, seen: &mut HashSet<String>, it: Item| {
            if seen.insert(format!("F{}@{}:{}", it.cls, it.line, it.what)) {
                res.fails.push(it);
            }
        };
        let push_r = |res: &mut Esc, seen: &mut HashSet<String>, it: Req| {
            if seen.insert(format!("R{}@{}:{}", it.name, it.line, it.what)) {
                res.reqs.push(it);
            }
        };
        let comp_of = |s: &Self, r: RId| s.regions[r].component;
        let reader_f: Vec<(RId, &'a Expr, i64, IndexSet<String>)> = self.reader_f.iter().map(|(r, e, l, f)| (*r, *e, *l, f.cls.clone())).collect();
        for (region, e, line, cls) in reader_f {
            if comp_of(self, region) != c {
                continue;
            }
            for cl in cls {
                if self.routes(region).iter().any(|q| esc_f(q, &cl)) {
                    push_f(&mut res, &mut seen, Item { cls: cl, line, what: show(e) });
                }
            }
        }
        let uses: Vec<(RId, String, i64, String)> = self.uses.iter().map(|u| (u.region, u.name.clone(), u.line, u.display.clone())).collect();
        for (region, name, line, display) in uses {
            if comp_of(self, region) != c {
                continue;
            }
            if self.routes(region).iter().any(|q| esc_p(q, &name)) {
                let what = if name == HOLD { format!("a reader of {}", display) } else { format!("use {}", display) };
                push_r(&mut res, &mut seen, Req { name, line, what });
            }
        }
        for (ai, field) in self.arg_r.clone() {
            let (acomp, asite, aline, atag) = (self.apps[ai].comp, self.apps[ai].site, self.apps[ai].line, self.apps[ai].tag.clone());
            if comp_of(self, asite) != c {
                continue;
            }
            for p in self.pf(acomp, &field) {
                if p.term.is_none()
                    && self.routes(asite).iter().any(|q| {
                        let mut ch = p.chain.clone();
                        ch.extend(q.iter().cloned());
                        esc_p(&ch, HOLD)
                    })
                {
                    push_r(&mut res, &mut seen, Req { name: HOLD.into(), line: aline, what: format!("<{} {}>, read in {},", atag, arg_show(&field), atag) });
                    break;
                }
            }
        }
        for ai in 0..self.apps.len() {
            let (acomp, asite, aline, atag) = (self.apps[ai].comp, self.apps[ai].site, self.apps[ai].line, self.apps[ai].tag.clone());
            if comp_of(self, asite) != c {
                continue;
            }
            let e = self.esc(Some(acomp));
            for it in e.fails {
                if self.routes(asite).iter().any(|q| esc_f(q, &it.cls)) {
                    let line = if it.line < 0 { aline } else { it.line };
                    push_f(&mut res, &mut seen, Item { cls: it.cls, line, what: format!("{} (in <{}>)", it.what, atag) });
                }
            }
            for it in e.reqs {
                if self.routes(asite).iter().any(|q| esc_p(q, &it.name)) {
                    let line = if it.line < 0 { aline } else { it.line };
                    push_r(&mut res, &mut seen, Req { name: it.name, line, what: format!("{} (in <{}>)", it.what, atag) });
                }
            }
        }
        for (ai, field, f) in self.arg_f.clone() {
            let (acomp, asite, aline, atag) = (self.apps[ai].comp, self.apps[ai].site, self.apps[ai].line, self.apps[ai].tag.clone());
            if comp_of(self, asite) != c {
                continue;
            }
            for cl in &f.cls {
                for p in self.pf(acomp, &field) {
                    if let Some((_, tname)) = &p.term {
                        if esc_f(&p.chain, cl) {
                            self.line = aline;
                            self.err(
                                "UNCAUGHT_ACTION_FAILURE",
                                "R-f-6",
                                format!("action {} in <{}> reads props.{}, which can fail with {} here (line {}), and does not catch it", tname, atag, field, cl, aline),
                            );
                        }
                        continue;
                    }
                    if self.routes(asite).iter().any(|q| {
                        let mut ch = p.chain.clone();
                        ch.extend(q.iter().cloned());
                        esc_f(&ch, cl)
                    }) {
                        push_f(&mut res, &mut seen, Item { cls: cl.clone(), line: aline, what: format!("<{} {}>", atag, arg_show(&field)) });
                        break;
                    }
                }
            }
        }
        self.esc_busy.remove(&c);
        self.esc_memo.insert(c, res.clone());
        res
    }
    /// MO-3: the summary an importing module checks a component against.
    fn comp_sig(&mut self, g: RId) -> CompSig {
        let fields: IndexSet<String> = self.occ.iter().filter(|o| o.comp == g).map(|o| o.field.clone()).collect();
        let mut props = IndexMap::new();
        for f in fields {
            let es = self.pf(g, &f);
            let mut df = Catch::All;
            let mut dp = Catch::All;
            let mut da: Option<Catch> = None;
            let mut an = String::new();
            let mut rendered = false;
            for e in &es {
                if let Some((_, tname)) = &e.term {
                    let a = along(&e.chain, true);
                    da = Some(match da {
                        None => a,
                        Some(d) => meet(d, &a),
                    });
                    an = tname.clone();
                } else {
                    rendered = true;
                    df = meet(df, &along(&e.chain, true));
                    dp = meet(dp, &along(&e.chain, false));
                }
            }
            let component = self.regions[g].comp_fields.as_ref().is_some_and(|c| c.contains(&f));
            props.insert(f, PropSig { f: df, p: dp, rendered, action: da.map(|d| (d, an)), component });
        }
        // RG-4e: never applied, but still a component prop
        for f in self.regions[g].comp_fields.clone().unwrap_or_default() {
            if !props.contains_key(&f) {
                props.insert(f, PropSig { f: Catch::All, p: Catch::All, rendered: false, action: None, component: true });
            }
        }
        let e = self.esc(Some(g));
        let file = self.opts.file.clone().unwrap_or_else(|| "main.rx".into()).split('/').last().unwrap_or("").to_string();
        let shape = match self.comp_syms.get(&g).copied() {
            Some(cs) => self.shape(cs),
            None => Shape::default(),
        };
        let requires: IndexSet<String> = e.reqs.iter().map(|r| r.name.clone()).collect();
        let mut stored: IndexMap<String, Vec<String>> = IndexMap::new();
        if let Some(st) = self.retains.get(&g) {
            for (f, ts) in st {
                // an exported component's outside is its module
                let mut v: Vec<String> = ts.iter().map(|t| if t.starts_with("d:") { "module".to_string() } else { t[2..].to_string() }).collect::<IndexSet<_>>().into_iter().collect();
                v.sort();
                stored.insert(f.clone(), v);
            }
        }
        CompSig { own: e.fails.iter().map(|i| Own { cls: i.cls.clone(), what: i.what.clone(), at: Some(format!("{}:{}", file, i.line)) }).collect(), requires: requires.into_iter().collect(), props, shape: Some(shape), stored }
    }
}

/// The calls by name in a server fn's body (`callsIn`: every value, a target's path included).
fn calls_in(n: Node, out: &mut Vec<String>) {
    if let Node::E(Expr { k: ExprKind::Call { f, .. }, .. }) = n {
        if let ExprKind::Id(name) = &f.k {
            out.push(name.clone());
        }
    }
    for c in children(n, true) {
        calls_in(c, out);
    }
}
/// RG-7e: a context's written rows — the row words before its type.
fn contract_of(ty: Option<&str>) -> (IndexSet<String>, IndexSet<String>) {
    let mut rows = IndexSet::new();
    let mut fails = IndexSet::new();
    if let Some(m) = ty.and_then(|t| ROW_WORDS.find(t)) {
        for w in split_rows(js_trim(m.as_str())) {
            if let Some(inner) = w.strip_prefix("fails(") {
                let inner = &inner[..inner.len().saturating_sub(1)];
                for x in inner.split('|').map(js_trim).filter(|x| !x.is_empty()) {
                    fails.insert(x.to_string());
                }
            } else {
                rows.insert(w);
            }
        }
    }
    (rows, fails)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::load_modules;

    fn codes(src: &str, spa: bool) -> Vec<(i64, String)> {
        let read = |p: &str| if p == "/app.rx" { Some(src.to_string()) } else { None };
        let set = load_modules("/app.rx", &read).unwrap();
        check_modules(&set, spa).diags.iter().map(|d| (d.line, d.code.clone())).collect()
    }

    #[test]
    fn transient_value_is_diagnosed_at_ordinary_readers_only() {
        let src = r#"export default component App() {
  source busy := false
  action save() {
    if (latest busy == false) {
      busy := true
      let r = await fetch("save") catch (e) => ""
      busy := false
    }
  }
  <div>
    <p>{busy ? "saving" : "idle"}</p>
    <input disabled={busy} />
    <p>{latest busy ? "saving" : "idle"}</p>
    <button onClick={() => { save() }} disabled={pending? busy}>save</button>
  </div>
}"#;
        let hits = |s: &str| codes(s, false).into_iter().filter_map(|(l, c)| (c == "HELD_TRANSIENT_READ").then_some(l)).collect::<Vec<_>>();
        assert_eq!(hits(src), vec![11, 12]);
        let shadow = src.replacen("busy ? \"saving\" : \"idle\"", "await fetch(\"msg\") catch (busy) => str(busy)", 1);
        assert_eq!(hits(&shadow), vec![12]);
        for other in [
            src.replace("busy := true", "guess busy := true"),
            src.replace("      busy := false", "      fail(\"panic\"); busy := false"),
            src.replace("busy := true", "onFlush(() => { busy := true })"),
            src.replace("      busy := false", "      if (r == \"ok\") { busy := false }"),
            src.replace("      busy := false", "      if (r == \"ok\") { return }; busy := false"),
            src.replace(" catch (e) => \"\"", ""),
            src.replace(" catch (e) => \"\"", " catch (e: Offline) => \"\"").replace("  source busy", "  error Offline()\n  source busy"),
            src.replace("  <div>", "  <div><button onClick={() => { busy := true }}>lock</button>"),
            src.replace("  <div>", "  <div><button onClick={() => { guess busy := true }}>lock</button>"),
            src.replace("  <div>", "  <div><button onClick={() => { busy := v => v }}>lock</button>"),
        ] {
            assert!(hits(&other).is_empty(), "{other}");
        }
        // Clearing a previous error can land with the answer. Whether to clear
        // it earlier is a UI choice that the checker cannot infer.
        let clear = r#"export default component App() {
  source message := ""
  action save() {
    message := ""
    let r = await fetch("save") catch (e) => "failed"
    message := r
  }
  <button onClick={() => { save() }}>{message}</button>
}"#;
        assert!(codes(clear, false).is_empty());
    }

    /// 04 R-8 (ruled 2026-11-13): an `errored` region covers a handler's read of a failing value only when its content
    /// reads the value; `pending? x` takes no failure (the desk9 reference's fuzz seed 11).
    #[test]
    fn errored_region_covers_only_a_value_read() {
        let src = r#"export default component App() {
  source id := 1
  labels = await fetch("labels:" + id)
  errored fallback(e) { <p>failed</p> } {
    loading fallback { <p>loading</p> } {
      <button disabled={pending? labels} onClick={() => { log(labels.length) }}>probe</button>
    }
  }
  errored fallback(e) { <p>failed</p> } {
    loading fallback { <p>loading</p> } {
      <p>{labels.length}</p>
      <button disabled={pending? labels} onClick={() => { log(labels.length) }}>read</button>
    }
  }
  loading fallback { <p>loading</p> } {
    <button disabled={labels.length > 9} onClick={() => { log(labels.length) }}>disabled</button>
  }
}
"#;
        let got: Vec<i64> = codes(src, false).iter().filter(|(_, c)| c == "UNGUARDED_SNAPSHOT").map(|(l, _)| *l).collect();
        // `probe`: its region reads only `pending? labels`, so a failure leaves it live; `read` sits beside a value
        // read; `disabled` reads the value, so a failure disables it
        assert_eq!(got, vec![6], "{:?}", codes(src, false));
    }

    /// 04 R-8 through components (taken by default 2026-11-25; r17 board apps 1 and 6): a callback prop runs on the
    /// child's click, so its reads are covered at the site, or by a prop the site hands the child that reads the same
    /// value; a child's handler that reads `props.f` is covered when its region (or its `disabled`) reads a prop the
    /// site binds to the same value, or the site's region reads it.
    #[test]
    fn snapshot_through_components() {
        let src = r#"component Lane(props: { cards: string; other: string; full: boolean; onGo: () => void }) {
  errored fallback(e) { <p>failed</p> } {
    loading fallback { <p>loading</p> } {
      <p>{props.cards}</p>
      <button onClick={() => { log(props.other) }}>other</button>
      <button disabled={props.full} onClick={() => { log(props.other) }}>full</button>
      <button onClick={() => { log(props.cards) }}>cards</button>
      <button onClick={() => { props.onGo() }}>go</button>
    }
  }
}
export default component App() {
  source id := 1
  rows = await fetch("u:" + id)
  other = await fetch("o:" + id)
  full = other.length > 2
  <Lane cards={rows} other={other} full={false} onGo={() => { log(other) }} />
  <Lane cards={rows} other={other} full={full} onGo={() => { log(rows) }} />
}
"#;
        let got: Vec<i64> = codes(src, false).iter().filter(|(_, c)| c == "UNGUARDED_SNAPSHOT").map(|(l, _)| *l).collect();
        // line 5: `props.other` is read by nothing its region shows (the first site's `full` is `false`); line 6: the
        // second site's `full` reads `other`, but the first site's doesn't; line 17: `onGo` reads `other`, which the
        // first site hands the child only through a prop it never shows. Line 18's `onGo` reads `rows`, shown as `cards`.
        assert_eq!(got, vec![5, 6, 17], "{:?}", codes(src, false));
    }

    /// 04 R-8: a `disabled` covers a read only if it makes it: the right of `&&` / `||` and the arms of `?:` count where
    /// the site's props decide them (r17 board app 6: `props.column == "done" && props.lens.doing >= 3`).
    #[test]
    fn snapshot_guard_behind_and() {
        let src = r#"component Lane(props: { column: string; lens: number }) {
  errored fallback(e) { <p>failed</p> } {
    <button disabled={props.column == "done" && props.lens > 2} onClick={() => { log(props.lens) }}>go</button>
  }
}
export default component App() {
  source id := 1
  n = await fetch("n:" + id) -> 0
  <Lane column="done" lens={n} />
  <Lane column="doing" lens={n} />
}
"#;
        let got: Vec<i64> = codes(src, false).iter().filter(|(_, c)| c == "UNGUARDED_SNAPSHOT").map(|(l, _)| *l).collect();
        // the done lane's `disabled` reads `props.lens`; the doing lane's skips it, so its click throws n's failure
        assert_eq!(got, vec![3], "{:?}", codes(src, false));
        let msgs: Vec<String> = { let read = |p: &str| if p == "/app.rx" { Some(src.to_string()) } else { None }; let set = load_modules("/app.rx", &read).unwrap(); check_modules(&set, false).diags.iter().map(|d| d.msg.clone()).collect() };
        assert!(msgs.iter().any(|m| m.contains("line 10")), "{:?}", msgs);
    }

    /// 06 AC-3a: a guess a click can make while its value loads a new question, unless the element is covered.
    #[test]
    fn guess_while_loading() {
        let src = r#"export default component App() {
  source sel := 1
  source filter := "open"
  source detail = await fetch("issue:" + sel)
  source rows = await fetch("rows:" + filter) -> []
  source note := ""
  action rename(t: string) {
    try {
      guess detail := d => d == null ? d : { ...d, title: t }
      guess rows := rs => rs
      await fetch("rename:" + sel + "," + t)
      refresh detail
    } catch (e) {
      note := e.message
    }
  }
  errored fallback(e) { <p>failed</p> } {
    loading on(sel) fallback { <p>loading</p> } {
      <h2>{detail.title}</h2>
      <button onClick={() => { rename("in") }}>in</button>
    }
    loading on(filter) fallback { <p>loading</p> } {
      <p>{rows.length}</p>
    }
  }
  <button onClick={() => { sel := sel + 1 }}>next</button>
  <button onClick={() => { rename("out") }}>out</button>
  <button disabled={pending? detail} onClick={() => { rename("off") }}>off</button>
  <form onSubmit={() => { rename("form") }}>
    <button disabled={pending? detail}>go</button>
  </form>
  <form onSubmit={() => { rename("form2") }}>
    <button>go</button>
  </form>
}
"#;
        let got: Vec<i64> = codes(src, false).iter().filter(|(_, c)| c == "GUESS_WHILE_LOADING").map(|(l, _)| *l).collect();
        // `out` and the second form: `detail` asks about `sel`, which `rename` reads; `rows` asks about `filter`,
        // which the click never reads (and has a first paint); `in` sits in detail's region, `off` and the first form
        // are disabled on it
        assert_eq!(got, vec![27, 32], "{:?}", codes(src, false));
    }

    /// 06 AC-3a, 04 R-8: a `loading` nested in the one around the element takes the wait, so the outer one doesn't cover.
    #[test]
    fn guess_while_loading_nested_region() {
        let src = r#"export default component App() {
  source sel := 1
  source items = await fetch("items:" + sel)
  source note := ""
  action add(t: string) {
    try {
      guess items := xs => [...xs, t]
      await fetch("add:" + sel + "," + t)
      refresh items
    } catch (e) {
      note := e.message
    }
  }
  <button onClick={() => { sel := sel + 1 }}>next</button>
  errored fallback(e) { <p>failed</p> } {
    loading fallback { <p>loading</p> } {
      loading on(sel) fallback { <p>loading items</p> } {
        <p>{items.length}</p>
        <button onClick={() => { add("in") }}>in</button>
      }
      <button onClick={() => { add("between") }}>between</button>
    }
  }
}
"#;
        let got: Vec<i64> = codes(src, false).iter().filter(|(_, c)| c == "GUESS_WHILE_LOADING").map(|(l, _)| *l).collect();
        assert_eq!(got, vec![21], "{:?}", codes(src, false));
    }

    /// 04 R-8, R-f-4: a nested `errored` takes only the classes it catches; the others get to the outer region, which goes
    /// with the element in it. `n` fails with `Missing` and `Error`, `m` with `Missing` only, `items` with `Error` only.
    #[test]
    fn snapshot_nested_typed_errored() {
        let src = r#"error Missing(m: string)
export default component App() {
  source sel := 1
  source msg := ""
  items = await fetch("l:" + sel) -> ""
  m = sel > 2 ? throw Missing("m") : sel
  n = items.length > 3 ? throw Missing("n") : items.length
  errored fallback(e) { <p>all</p> } {
    errored fallback(e: Missing) { <p>missing</p> } {
      <p>{items} {m} {n}</p>
      <button onClick={() => { msg := items + m + n }}>in</button>
    }
    <button onClick={() => { msg := items }}>through</button>
    <button onClick={() => { msg := "" + m }}>taken</button>
    <button onClick={() => { msg := "" + n }}>some taken</button>
  }
  errored fallback(e) { <p>all</p> } {
    errored fallback(e) { <p>any</p> } { <p>{items}</p> }
    <button onClick={() => { msg := items }}>all taken</button>
  }
  errored fallback(e) { <p>all</p> } {
    errored fallback(e: Missing) { <p>missing</p> } { <p>{n}</p> }
    <p>{n}</p>
    <button onClick={() => { msg := "" + n }}>read outside too</button>
  }
}
"#;
        let got: Vec<i64> = codes(src, false).iter().filter(|(_, c)| c == "UNGUARDED_SNAPSHOT").map(|(l, _)| *l).collect();
        assert_eq!(got, vec![14, 15, 19], "{:?}", codes(src, false));
    }

    /// The same through a prop: the child's nested regions decide which of the value's failures take its button away.
    #[test]
    fn snapshot_nested_typed_errored_prop() {
        let src = r#"error Missing(m: string)
component Card(props: { v: string }) {
  errored fallback(e) { <p>all</p> } {
    errored fallback(e: Missing) { <p>missing</p> } { <p>{props.v}</p> }
    <button onClick={() => { log(props.v) }}>through</button>
  }
}
component Line(props: { v: string }) {
  errored fallback(e) { <p>all</p> } {
    errored fallback(e) { <p>any</p> } { <p>{props.v}</p> }
    <button onClick={() => { log(props.v) }}>taken</button>
  }
}
export default component App() {
  source sel := 1
  items = await fetch("l:" + sel) -> ""
  <Card v={items} />
  <Line v={items} />
}
"#;
        let got: Vec<i64> = codes(src, false).iter().filter(|(_, c)| c == "UNGUARDED_SNAPSHOT").map(|(l, _)| *l).collect();
        assert_eq!(got, vec![11], "{:?}", codes(src, false));
    }

    /// 06 AC-3a, first load: a guess on a value whose own `await` has no first paint, from an element not covered,
    /// whatever the click reads (Solid's dev build throws OPTIMISTIC_WRITE_BEFORE_LOAD); through a callback prop too.
    #[test]
    fn guess_before_first_answer() {
        let src = r#"component Row(props: { cards: string[]; onAdd: (t: string) => void }) {
  loading fallback { <p>loading</p> } {
    <p>{props.cards.length}</p>
    <button onClick={() => { props.onAdd("in") }}>in</button>
  }
  <button onClick={() => { props.onAdd("out") }}>out</button>
}
export default component App() {
  cards = await fetch("cards")
  painted = await fetch("cards") -> []
  action add(t: string) {
    guess cards := cs => [...cs, t]
    await fetch("add:" + t)
    refresh cards
  }
  action addPainted(t: string) {
    guess painted := cs => [...cs, t]
    await fetch("add:" + t)
    refresh painted
  }
  <button onClick={() => { add("a") }}>a</button>
  <button disabled={pending? cards} onClick={() => { add("b") }}>b</button>
  <button onClick={() => { addPainted("c") }}>c</button>
  <Row cards={cards} onAdd={add} />
}
"#;
        let got: Vec<i64> = codes(src, false).iter().filter(|(_, c)| c == "GUESS_WHILE_LOADING").map(|(l, _)| *l).collect();
        // `a` (uncovered) and Row's `out` (outside the child's `loading` that reads props.cards); `b` is disabled on
        // `cards`, `c` guesses a value with a first paint, Row's `in` sits in a `loading` reading the prop bound to `cards`
        assert_eq!(got, vec![6, 21], "{:?}", codes(src, false));
    }

    /// 08 CN-3d: in a client-only build, a reader the first load surely waits on needs a `loading` above it.
    #[test]
    fn first_load_unheld_in_client_only_builds() {
        let src = r#"import pure { get } from "./api"
source q: string := ""
users = await get(1)
found = q == "" ? null : await get(2)
shown = await get(3) -> []
component Panel() {
  <p>{users}</p>
}
export default component App() {
  errored fallback(e) { <p>failed</p> } {
    <p>{users}</p>
    <p>{pending? users}</p>
    <p>{found}</p>
    <p>{shown}</p>
    <Panel />
    loading fallback { <p>…</p> } {
      <p>{users}</p>
      <Panel />
    }
  }
}
"#;
        assert_eq!(codes(src, false), vec![]);
        let spa = codes(src, true);
        let mut lines: Vec<i64> = spa.iter().filter(|(_, c)| c == "ASYNC_OUTSIDE_LOADING_BOUNDARY").map(|(l, _)| *l).collect();
        lines.sort();
        assert_eq!(lines, vec![7, 11, 12], "{spa:?}");
        assert_eq!(spa.len(), 3, "{spa:?}");
    }

    #[test]
    fn outside_read_holds_a_loading_on() {
        let src = r#"import pure { get } from "./api"
export default component App() {
  source filter := "open"
  source sel := 1
  issues = await get(filter)
  detail = await get(sel)
  count = issues.length
  effect (filter == "open" ? count : -1) {
    log($0)
  }
  errored fallback(e) { <p>failed</p> } {
    <p>{latest issues}</p>
    <p>{pending? issues}</p>
    loading on(filter) fallback { <p>loading</p> } {
      <p>{count}</p>
    }
    loading on(sel) fallback { <p>…</p> } {
      <h2>{detail}</h2>
      loading on(sel) fallback { <p>…</p> } {
        <p>{detail}</p>
      }
    }
    loading fallback { <p>…</p> } {
      <p>{detail}</p>
    }
  }
}
"#;
        let mut got: Vec<i64> = codes(src, false).iter().filter(|(_, c)| c == "LOADING_ON_OUTSIDE_HOLD").map(|(l, _)| *l).collect();
        got.sort();
        // the effect (line 8) and the detail read under a plain `loading` (line 24); not `latest`/`pending?`, not the
        // outer `on(sel)` region's own read of `detail` beside the inner one
        assert_eq!(got, vec![8, 24]);
    }

    /// 06 AC-1f: a call of a declared action passes one argument per parameter; 03 RG-4b: `component C()` has no
    /// `props` (the eval board's check-accepts-arity-and-missing-props.rx).
    #[test]
    fn argument_count_and_missing_props() {
        let src = r#"component Lane() { <h3>{props.col}</h3> }
component Card(props: { col: string }) { <p>{props.col}</p> }
export default component App() {
  source n := 0
  action go() { n := 1 }
  action by(k: number, m: number) { n := k + m }
  <div>
    <Lane col="todo" />
    <Card col="done" />
    <button onClick={() => { go(1, 2) }}>a</button>
    <button onClick={() => { go() }}>b</button>
    <button onClick={() => { by(1) }}>c</button>
    <button onClick={() => { by(1, 2) }}>d</button>
  </div>
}
"#;
        let got: Vec<(i64, String)> = codes(src, false).into_iter().filter(|(_, c)| c == "ARGUMENT_COUNT" || c == "UNBOUND").collect();
        assert_eq!(got, vec![(1, "UNBOUND".to_string()), (10, "ARGUMENT_COUNT".to_string()), (12, "ARGUMENT_COUNT".to_string())], "{:?}", codes(src, false));
    }
    /// 02 W-1a: an in-place array method on a source's value is refused (#97); a local's, and a record of actions', are not.
    #[test]
    fn mutating_method() {
        let src = r#"context reg: { add: (n: number) => void }
export default component App() {
  source store := { users: [1] }
  sorted = store.users.sort()
  r = use reg
  <main>
    <button onClick={() => { store.users.push(2) }}>a</button>
    <button onClick={() => { let xs = [1]; xs.push(2); r.add(1); store.users := v => [...v, 2] }}>b</button>
    <button onClick={() => { store.users := v => { v.push(2) } }}>c</button>
    <button onClick={() => { store.users := v => v.push(2) }}>d</button>
    <p>{len(sorted)}</p>
  </main>
}
"#;
        let got: Vec<(i64, String)> = codes(src, false).into_iter().filter(|(_, c)| c == "MUTATING_METHOD").collect();
        assert_eq!(got, vec![(4, "MUTATING_METHOD".to_string()), (7, "MUTATING_METHOD".to_string()), (10, "MUTATING_METHOD".to_string())], "{:?}", codes(src, false));
    }
}
