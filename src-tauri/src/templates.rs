//! アプリが書き出す固定のテキスト。

/// EXPERIMENTS.md（`docs/folder-convention.md` のテンプレート本文そのまま）。
pub const EXPERIMENTS_MD: &str = include_str!("../templates/EXPERIMENTS.md");

/// `config.template.yaml` が無いプロジェクトで最初のノードを作るときに書く既定の内容。
pub const DEFAULT_CONFIG_TEMPLATE: &str = include_str!("../templates/config.template.yaml");

/// ルートノードの `config.yaml` の雛形（推奨カテゴリ）。
pub const ROOT_CONFIG: &str = include_str!("../templates/config.root.yaml");
