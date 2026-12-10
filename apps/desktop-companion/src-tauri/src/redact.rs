//! Rust mirror of packages/redaction-core patterns. The two copies MUST stay
//! in sync: the TS copy powers the web viewer + preview monitor, this one
//! powers the native frame pipeline where TS cannot run per-frame.

use regex::Regex;

pub struct Rule {
    pub id: &'static str,
    pub pattern: Regex,
}

pub fn rules() -> Vec<Rule> {
    vec![
        Rule {
            id: "openai-api-key",
            pattern: Regex::new(r"\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b").unwrap(),
        },
        Rule {
            id: "anthropic-api-key",
            pattern: Regex::new(r"\bsk-ant-[A-Za-z0-9_-]{20,}\b").unwrap(),
        },
        Rule {
            id: "github-token",
            pattern: Regex::new(
                r"\b(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{22,255})\b",
            )
            .unwrap(),
        },
        Rule {
            id: "aws-access-key-id",
            pattern: Regex::new(r"\b(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b").unwrap(),
        },
        Rule {
            id: "jwt",
            pattern: Regex::new(r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{2,}\b")
                .unwrap(),
        },
        Rule {
            id: "stripe-key",
            pattern: Regex::new(r"\b[rs]k_(?:live|test)_[0-9A-Za-z]{16,}\b").unwrap(),
        },
        Rule {
            id: "slack-token",
            pattern: Regex::new(r"\bxox[baprs]-[0-9A-Za-z-]{10,}\b").unwrap(),
        },
        Rule {
            id: "google-api-key",
            pattern: Regex::new(r"\bAIza[0-9A-Za-z_-]{35}\b").unwrap(),
        },
        Rule {
            id: "email-address",
            pattern: Regex::new(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b").unwrap(),
        },
        Rule {
            id: "ipv4-address",
            pattern: Regex::new(
                r"\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b",
            )
            .unwrap(),
        },
    ]
}

/// Shannon entropy in bits/char; tokens >= 4.5 with length >= 20 are secrets.
pub fn shannon_entropy(value: &str) -> f64 {
    use std::collections::HashMap;
    let mut counts: HashMap<char, usize> = HashMap::new();
    for ch in value.chars() {
        *counts.entry(ch).or_insert(0) += 1;
    }
    let len = value.chars().count() as f64;
    if len == 0.0 {
        return 0.0;
    }
    counts
        .values()
        .map(|c| {
            let p = *c as f64 / len;
            -p * p.log2()
        })
        .sum()
}

/// Workspace path guard (mirror of paths.ts).
pub fn is_restricted_path(path: &str) -> bool {
    let restricted = Regex::new(
        r"(?i)(^|/)(\.env(\..+)?|\.envrc|[^/]*\.pem|[^/]*\.key|[^/]*\.p12|[^/]*\.pfx|credentials?(\..+)?|secrets?(\..+)?|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|\.npmrc|\.netrc|\.pgpass)$",
    )
    .unwrap();
    path.contains("/.ssh/") || path.contains("/.gnupg/") || restricted.is_match(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_openai_key() {
        let rs = rules();
        let text = format!("key is sk-{}{} done", "x".repeat(20), "y".repeat(10));
        assert!(rs
            .iter()
            .any(|r| r.id == "openai-api-key" && r.pattern.is_match(&text)));
    }

    #[test]
    fn entropy_threshold() {
        assert_eq!(shannon_entropy("aaaaaaaaaaaaaaaaaaaaaa"), 0.0);
        assert!(shannon_entropy("Xq7Lm9V2sK4pR8tN5wZ1yB6uD3fH0jGa") > 4.5);
    }

    #[test]
    fn path_guard() {
        assert!(is_restricted_path("project/.env.local"));
        assert!(is_restricted_path("certs/server.pem"));
        assert!(!is_restricted_path("src/main.rs"));
    }
}
