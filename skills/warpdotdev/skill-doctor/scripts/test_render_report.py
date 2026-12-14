#!/usr/bin/env python3
"""Synthetic report tests; replaces upstream promotion/letter-grade contracts."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from render_report import format_generated_at, main, open_report, parse_args, pct, render_page


class ReportRendererTests(unittest.TestCase):
    def test_unknown_scores_are_not_imputed_or_graded(self):
        page = render_page({"scores": {"efficiency": None, "code_quality": 0.8}})
        self.assertIn("insufficient evidence", page)
        self.assertIn("Heuristic evidence review", page)
        self.assertIn("<td>80</td>", page)
        self.assertNotIn('class="grade"', page)
        self.assertNotIn("Warp", page)
        self.assertNotIn("Request access", page)

    def test_no_external_assets_scripts_or_publish_links(self):
        page = render_page({"scores": {}, "cta_url": "https://example.invalid/ignored"})
        self.assertNotIn("<script", page)
        self.assertNotIn("https://", page)
        self.assertNotIn("href=", page)
        self.assertIn("default-src 'none'", page)
        self.assertIn("Local collection does not mean local model inference", page)

    def test_escapes_every_report_surface_and_diff(self):
        payload = '<script>alert("synthetic")</script>'
        page = render_page({"title": payload, "harness": payload,
                            "top_findings": [payload], "limitations": [payload],
                            "stats": {"x": payload}, "evidence_counts": {"efficiency": payload},
                            "suggestions": [{"skill": payload, "change": payload,
                                             "evidence": payload, "proposed_path": payload, "diff": payload}]})
        self.assertNotIn("<script>", page)
        self.assertIn("&lt;script&gt;", page)
        self.assertIn("<details>", page)
        self.assertIn("<pre>", page)

    def test_rejects_invalid_numeric_scores(self):
        for bad in (-1, 2, float("nan"), float("inf"), "0.5", True):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                pct(bad)
        self.assertEqual(pct(0.5), "50")
        self.assertEqual(pct(None), "insufficient evidence")

    def test_generated_timestamp_formatting(self):
        self.assertEqual(format_generated_at("2026-08-27T22:06:10+00"), "2026-08-27T22:06:10+00:00")
        self.assertEqual(format_generated_at("not-a-date"), "not-a-date")

    def test_open_report_uses_default_browser_with_file_uri(self):
        path = Path("/tmp/synthetic report/report.html")
        args = parse_args([str(path), "--open"])
        self.assertTrue(args.open_browser)
        with patch("render_report.webbrowser.open", return_value=True) as browser:
            self.assertTrue(open_report(path))
        browser.assert_called_once_with(path.absolute().as_uri(), new=2)
        with patch("render_report.webbrowser.open", side_effect=OSError):
            self.assertFalse(open_report(path))

    def test_cli_renders_without_opening_by_default(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "report.json"
            path.write_text(json.dumps({"scores": {"efficiency": None}}))
            with patch("render_report.webbrowser.open") as browser:
                main([str(path)])
            browser.assert_not_called()
            self.assertTrue(path.with_suffix(".html").is_file())

    def test_skill_privacy_and_evidence_contract(self):
        root = Path(__file__).resolve().parent.parent
        text = (root / "SKILL.md").read_text()
        self.assertIn("configured model provider", text)
        self.assertIn("Do not read history until", text)
        self.assertIn("null score", text)
        self.assertIn("No commits, publishing", text)
        self.assertNotIn("curve(score)", text)
        self.assertNotIn("warp.dev", text)
        for scorer in (root / "scorers").glob("*.md"):
            self.assertIn("insufficient_evidence", scorer.read_text())
            self.assertIn("score: null", scorer.read_text())


if __name__ == "__main__":
    unittest.main()
