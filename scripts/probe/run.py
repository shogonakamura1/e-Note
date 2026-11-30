#!/usr/bin/env python3
"""実機（Tauri の WKWebView）での結合確認。

macOS では Tauri アプリを WebDriver で操作できないので、デバッグビルドにだけ入っている確認フック
（src-tauri/src/probe.rs）を使い、実際の画面操作をシナリオ（このフォルダの *.js）で流す。
モックに対する E2E（npm run e2e）では確かめられない、実際の IPC・ファイル書き込み・ファイル監視・CSP・
終了時の保存待ちを通した動作を見る。

使い方:
    npm run tauri build -- --debug        # デバッグビルドのバンドルを作る
    python3 scripts/probe/run.py          # 全シナリオを流す
    python3 scripts/probe/run.py main     # 名前を指定して 1 つだけ
    （--verbose で各項目の詳細、--keep で作業フォルダを残す）

シナリオごとにサンプルを一時フォルダへコピーして使い、「最近開いた一覧」も一時フォルダに差し替える。
ユーザーのプロジェクトや設定には触れない。終わると各項目の成否と、ディスク上の結果の確認を出す。
確認中はアプリのウィンドウが開く（数秒で閉じる）。
"""
from __future__ import annotations

import base64
import filecmp
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

REPO = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
APP = REPO / "src-tauri/target/debug/bundle/macos/e-Note.app/Contents/MacOS/e-Note"
SAMPLE = REPO / "samples/llm-prompt-study"
BUNDLE_ID = "com.e-note.desktop"
TIMEOUT_SECONDS = 240
REPORT_PREFIX = "[probe] "

# 1x1 の PNG。figures/ の表示確認用
TINY_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
)

Check = dict  # {"name": str, "ok": bool, "detail": object}


@dataclass(frozen=True)
class Scenario:
    name: str
    #: アプリが自分で終了するのが正しいシナリオか（終了時の保存待ちの確認）
    expects_exit: bool
    #: 必ず届いているべき報告の数（途中で止まっていないことの確認）
    min_reports: int
    disk_checks: Callable[[Path], list[tuple[str, bool]]]


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8") if path.exists() else ""


def main_disk_checks(project: Path) -> list[tuple[str, bool]]:
    nodes = project / "nodes"
    parent = read(nodes / "0002-list-format/node.md")
    child_dir = nodes / "0005-few-shot"
    child_config = read(child_dir / "config.yaml")
    parent_config = read(nodes / "0002-list-format/config.yaml")
    locked = read(nodes / "0003-temp-low/node.md")
    parent_config_untouched = filecmp.cmp(
        SAMPLE / "nodes/0002-list-format/config.yaml", nodes / "0002-list-format/config.yaml", shallow=False
    )
    return [
        ("0002 の node.md に入力が書かれている", "実機確認：ほぼ予測どおりだった。" in parent and "実機確認：リスト化で" in parent),
        (
            "0002 は reviewed、skip は解消済みとして残る",
            "status: reviewed" in parent and "resolved_at:" in parent and "trigger: { type: next_child }" in parent,
        ),
        ("0005 ができ、node.md に判断理由がある", "リスト形式で上がったので" in read(child_dir / "node.md")),
        (
            "0005 の config は親のコピーに 1 行だけ変更",
            child_config == parent_config.replace("max_tokens: 512", "max_tokens: 1024") and child_config != parent_config,
        ),
        ("親 0002 の config.yaml は 1 バイトも変わっていない", parent_config_untouched),
        (
            "0003 は予測ロック済み・done・理由つき",
            "prediction_locked_at: 2" in locked and "status: done" in locked and "実機確認：git_commit" in locked,
        ),
        ("EXPERIMENTS.md がある", (project / "EXPERIMENTS.md").exists()),
        ("一時ファイルが残っていない", not any(".tmp" in p.name for p in project.rglob("*"))),
    ]


def saved_before_exit(text: str) -> Callable[[Path], list[tuple[str, bool]]]:
    def checks(project: Path) -> list[tuple[str, bool]]:
        node = read(project / "nodes/0002-list-format/node.md")
        return [("終了直前の入力が node.md に書かれている", text in node)]

    return checks


def unsaved_config_checks(project: Path) -> list[tuple[str, bool]]:
    untouched = filecmp.cmp(
        SAMPLE / "nodes/0003-temp-low/config.yaml", project / "nodes/0003-temp-low/config.yaml", shallow=False
    )
    return [("保存しなかった config.yaml は 1 バイトも変わっていない", untouched)]


def issue_disk_checks(project: Path) -> list[tuple[str, bool]]:
    nodes = project / "nodes"
    issue = next((p for p in nodes.glob("0005-*/node.md")), None)
    issue_text = read(issue) if issue else ""
    exp = read(nodes / "0006-few-shot/node.md")
    parent = read(nodes / "0002-list-format/node.md")
    config_same = filecmp.cmp(
        nodes / "0002-list-format/config.yaml", nodes / "0006-few-shot/config.yaml", shallow=False
    )
    return [
        ("0005 は issue で、内容が ## 問い に書かれている", "type: issue" in issue_text and "例示を足せば" in issue_text),
        ("0005 に config.yaml・runs/ が無い", issue is not None and not (issue.parent / "config.yaml").exists() and not (issue.parent / "runs").exists()),
        ("0006 は 0005 の子の実験で closes: true", 'parent: "0005"' in exp and "closes: true" in exp),
        ("0006 の config.yaml は issue の親 0002 とバイト一致", config_same),
        ("スキップは 0002 に記録", "実機確認：issue から先に試す" in parent),
        ("0005 は開き直されて open、closed_by は空", "status: open" in issue_text and "closed_by: null" in issue_text),
    ]


SCENARIOS = [
    Scenario("main", expects_exit=False, min_reports=13, disk_checks=main_disk_checks),
    Scenario("exit-quit", expects_exit=True, min_reports=1, disk_checks=saved_before_exit("終了直前の入力：⌘Q でも消えない")),
    Scenario("exit-close", expects_exit=True, min_reports=1, disk_checks=saved_before_exit("終了直前の入力：赤ボタンでも消えない")),
    Scenario("exit-unsaved", expects_exit=True, min_reports=3, disk_checks=unsaved_config_checks),
    Scenario("dialogs", expects_exit=False, min_reports=2, disk_checks=lambda project: []),
    Scenario("issue", expects_exit=False, min_reports=4, disk_checks=issue_disk_checks),
]


def prepare(work: Path) -> Path:
    project = work / "llm-prompt-study"
    shutil.copytree(SAMPLE, project)
    figures = project / "nodes/0001-baseline/figures"
    figures.mkdir(exist_ok=True)
    (figures / "accuracy.png").write_bytes(TINY_PNG)
    (project / "nodes/bad_folder").mkdir()  # 規約違反（フォルダ名）
    config = work / "config"
    config.mkdir()
    recent = [{"path": str(project), "name": project.name, "openedAt": "2026-01-01T00:00:00+09:00"}]
    (config / "recent.json").write_text(json.dumps(recent), encoding="utf-8")
    return project


def build_script(work: Path, scenario: Scenario) -> Path:
    """共通の道具とシナリオを連結し、例外と終わりの合図を付ける。"""
    lib = (HERE / "lib.js").read_text(encoding="utf-8")
    body = (HERE / f"{scenario.name}.js").read_text(encoding="utf-8")
    script = (
        "(async () => {\n"
        f"{lib}\n"
        "try {\n"
        f"{body}\n"
        "} catch (error) {\n"
        '  await report("scenario: 途中で例外", false, { message: String(error), stack: error?.stack?.slice(0, 400) });\n'
        "}\n"
        'await report("DONE", true);\n'
        "})();\n"
    )
    path = work / "probe.js"
    path.write_text(script, encoding="utf-8")
    return path


def place_external_run(project: Path, node_dir: str = "0003-temp-low") -> None:
    """外部ツール（Claude Code など）が結果を置いたのと同じことをする。"""
    run = project / "nodes" / node_dir / "runs/seed0"
    run.mkdir(parents=True)
    (run / "metrics.json").write_text('{"metrics": {"exact_match": 0.6, "avg_tokens": 90}}', encoding="utf-8")


def set_app_nap_disabled(disabled: bool) -> None:
    """確認中だけ App Nap を切る。

    ウィンドウが他のアプリの後ろにあると macOS がアプリを休ませ、画面側のタイマーが止まって
    シナリオが進まなくなる（アプリの不具合ではない）。終わったら必ず元に戻す。
    """
    if disabled:
        command = ["defaults", "write", BUNDLE_ID, "NSAppSleepDisabled", "-bool", "YES"]
    else:
        command = ["defaults", "delete", BUNDLE_ID, "NSAppSleepDisabled"]
    subprocess.run(command, check=False, capture_output=True)


def launch_and_collect(project: Path, config: Path, script: Path) -> tuple[list[Check], bool]:
    """アプリを起動して報告を集める。(報告, アプリが自分で終了したか) を返す。"""
    env = {**os.environ, "ENOTE_PROBE_SCRIPT": str(script), "ENOTE_CONFIG_DIR": str(config)}
    proc = subprocess.Popen([str(APP)], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    killer = threading.Timer(TIMEOUT_SECONDS, proc.kill)
    killer.start()
    reports: list[Check] = []
    finished_script = False
    try:
        assert proc.stdout is not None
        for line in proc.stdout:
            line = line.rstrip("\n")
            if not line.startswith(REPORT_PREFIX):
                print(f"  (app) {line}")
                continue
            item = json.loads(line[len(REPORT_PREFIX):])
            if item["name"] == "WAIT_EXTERNAL_RUN":
                time.sleep(0.5)
                place_external_run(project)
            elif item["name"] == "WAIT_EXTERNAL_RUN_0006":
                time.sleep(0.5)
                place_external_run(project, "0006-few-shot")
            elif item["name"] == "DONE":
                finished_script = True
                break
            else:
                reports.append(item)
        exited_by_itself = False
        if not finished_script:
            try:
                exited_by_itself = proc.wait(timeout=3) == 0
            except subprocess.TimeoutExpired:
                exited_by_itself = False
    finally:
        killer.cancel()
        proc.kill()
        proc.wait()
    return reports, exited_by_itself


def run_scenario(scenario: Scenario, keep: bool) -> list[Check]:
    work = Path(tempfile.mkdtemp(prefix=f"enote-probe-{scenario.name}-"))
    project = prepare(work)
    script = build_script(work, scenario)
    reports, exited_by_itself = launch_and_collect(project, work / "config", script)
    results = list(reports)
    results.append(
        {
            "name": f"{scenario.name}: 途中で止まらず最後まで進んだ",
            "ok": len(reports) >= scenario.min_reports,
            "detail": {"reports": len(reports), "expected_at_least": scenario.min_reports},
        }
    )
    if scenario.expects_exit:
        results.append({"name": f"{scenario.name}: アプリが自分で終了した", "ok": exited_by_itself, "detail": None})
    results += [
        {"name": f"disk: {name}", "ok": bool(ok), "detail": None} for name, ok in scenario.disk_checks(project)
    ]
    if keep or any(not item["ok"] for item in results):
        print(f"  作業フォルダ: {work}")
    else:
        shutil.rmtree(work, ignore_errors=True)
    return results


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    verbose = "--verbose" in sys.argv
    keep = "--keep" in sys.argv
    if not APP.exists():
        print(f"デバッグビルドがありません: {APP}\n先に `npm run tauri build -- --debug` を実行してください。")
        return 2
    selected = [s for s in SCENARIOS if not args or s.name in args]
    if not selected:
        print(f"シナリオがありません: {args}（選べるのは {[s.name for s in SCENARIOS]}）")
        return 2

    total = failed = 0
    set_app_nap_disabled(True)
    try:
        for scenario in selected:
            print(f"== {scenario.name}")
            for item in run_scenario(scenario, keep):
                total += 1
                failed += 0 if item["ok"] else 1
                print(f"{'OK  ' if item['ok'] else 'FAIL'} {item['name']}")
                if item["detail"] is not None and (verbose or not item["ok"]):
                    print(f"       {json.dumps(item['detail'], ensure_ascii=False)}")
    finally:
        set_app_nap_disabled(False)
    print(f"\n{total - failed}/{total} 項目が通過")
    return 1 if failed or total == 0 else 0


if __name__ == "__main__":
    sys.exit(main())
