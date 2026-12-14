"""Offline Pi resource discovery and persisted-session projection (stdlib only).

Never installs packages or evaluates extensions. Unsupported configuration is
reported, not silently treated as complete runtime inventory.
"""
import glob
import json
import re
from pathlib import Path


def read_json(path, warnings):
    try:
        value = json.loads(path.read_text())
        if not isinstance(value, dict):
            raise ValueError("expected object")
        return value
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as exc:
        warnings.append(f"Cannot read {path}: {exc}")
        return {}


def absolute(value, base):
    path = Path(value).expanduser()
    return (base / path).resolve() if not path.is_absolute() else path.resolve()


def skill_files(root):
    """Recurse through explicit symlink roots and nested skill groups, cycle-safe."""
    root = Path(root)
    if root.is_file():
        return [root.resolve()] if root.suffix == ".md" else []
    found, seen = [], set()
    def visit(directory):
        real = directory.resolve()
        if real in seen:
            return
        seen.add(real)
        try:
            children = sorted(directory.iterdir())
        except OSError:
            return
        skill = directory / "SKILL.md"
        if skill.is_file():
            found.append(skill.resolve())
            return  # Supporting subdirectories belong to this skill, not discovery.
        for child in children:
            if directory == root and child.is_file() and child.suffix == ".md":
                found.append(child.resolve())
            elif child.is_dir() and not child.name.startswith(".") and child.name != "node_modules":
                visit(child)
    if root.is_dir():
        visit(root)
    return found


def expand_patterns(patterns, base, warnings):
    """Python glob subset. Unsupported rich glob syntax fails closed per list."""
    if not isinstance(patterns, list) or any(not isinstance(p, str) for p in patterns):
        warnings.append(f"Invalid resource patterns under {base}; skipped")
        return set(), []
    if any(any(c in p for c in "{}()") for p in patterns):
        warnings.append(f"Unsupported brace/extglob patterns under {base}; resource list skipped")
        return set(), []
    includes, excludes = set(), []
    for pattern in patterns:
        negative = pattern.startswith(("!", "-"))
        exact = pattern.startswith(("+", "-"))
        value = pattern[1:] if pattern.startswith(("!", "+", "-")) else pattern
        full = str(absolute(value, base))
        paths = [Path(full)] if exact else [Path(p) for p in glob.glob(full, recursive=True)]
        if negative:
            excludes.extend(paths)
        else:
            for path in paths:
                includes.update(skill_files(path))
    return includes, excludes


def excluded(path, excludes):
    return any(path == p.resolve() or p.resolve() in path.parents for p in excludes)


def discover_pi_skills(repos, pi_home, extra_dirs, include_global, warnings):
    """Configured local packages + Pi/Agent Skills roots; does not infer extensions."""
    pi_home = Path(pi_home).resolve()
    scopes = []
    if include_global:
        scopes.append((pi_home, [pi_home / "skills", Path.home() / ".agents/skills"]))
    for repo in repos:
        repo = Path(repo).resolve()
        scopes.append((repo / ".pi", [repo / ".pi/skills", repo / ".agents/skills"]))
    selected = set()
    packages = {}
    scope_exclusions = []
    for base, defaults in scopes:
        settings = read_json(base / "settings.json", warnings)
        paths = {p for root in defaults for p in skill_files(root)}
        skill_patterns = settings.get("skills", [])
        configured, exclusions = expand_patterns(skill_patterns, base, warnings)
        if not isinstance(skill_patterns, list) or any(not isinstance(p, str) or any(c in p for c in "{}()") for p in skill_patterns):
            warnings.append(f"Cannot safely apply skill filters at {base}; scope skipped")
            continue
        scope_exclusions.extend(exclusions)
        paths.update(configured)
        selected.update(p for p in paths if not excluded(p, exclusions))
        declarations = settings.get("packages", [])
        if not isinstance(declarations, list):
            warnings.append(f"Invalid packages list at {base}; packages skipped")
            continue
        for declaration in declarations:
            source = declaration if isinstance(declaration, str) else declaration.get("source", "") if isinstance(declaration, dict) else ""
            if not isinstance(source, str) or not source or source.startswith(("npm:", "git:", "http:", "https:", "ssh:")):
                warnings.append(f"Unsupported remote package {source!r}; pass its installed local root via --skills-dir (filters then require manual review)")
                continue
            root = absolute(source, base)
            if isinstance(declaration, dict) and declaration.get("autoload") is False:
                # Filtering deltas require full package-manager identity/order semantics.
                warnings.append(f"Unsupported autoload:false package delta {root}; package skipped")
                packages[root] = None
            else:
                packages[root] = declaration
    for root, declaration in packages.items():
        if declaration is None:
            continue
        if not root.is_dir():
            warnings.append(f"Local package missing or not a directory: {root}")
            continue
        manifest = read_json(root / "package.json", warnings)
        pi = manifest.get("pi")
        patterns = pi.get("skills", []) if isinstance(pi, dict) else ["skills"]
        allowed, exclusions = expand_patterns(patterns, root, warnings)
        allowed = {p for p in allowed if not excluded(p, exclusions)}
        if isinstance(declaration, dict) and "skills" in declaration:
            filters = declaration["skills"]
            filtered, exclusions = expand_patterns(filters, root, warnings)
            if not isinstance(filters, list) or any(not isinstance(p, str) for p in filters):
                continue
            has_positive = any(not p.startswith(("!", "-")) for p in filters) if isinstance(filters, list) else False
            allowed = {p for p in allowed if (not has_positive or p in filtered) and not excluded(p, exclusions)} if filters else set()
            if any(any(c in p for c in "{}()") for p in filters):
                allowed = set()
        selected.update(allowed)
    selected = {p for p in selected if not excluded(p, scope_exclusions)}
    for value in extra_dirs:
        root = Path(value).expanduser().resolve()
        # Accept a package root as well as a skill root/file explicitly.
        manifest = read_json(root / "package.json", warnings) if root.is_dir() else {}
        if isinstance(manifest.get("pi"), dict):
            paths, exclusions = expand_patterns(manifest["pi"].get("skills", []), root, warnings)
            selected.update(p for p in paths if not excluded(p, exclusions))
        else:
            selected.update(skill_files(root))
    warnings.append("Inventory is present-day disk configuration, not historical availability. Project trust, CLI resource overrides, SDK/dynamic extension resources, remote package resolution, ancestor .agents roots outside supplied project paths, order-sensitive +/- re-enabling, and full YAML/glob syntax are not reconstructed.")
    return sorted(selected)


def skill_metadata(path, warnings):
    try:
        text = path.read_text(errors="replace")
    except OSError as exc:
        warnings.append(f"Cannot read skill {path}: {exc}")
        return None
    match = re.match(r"\A---\s*\n(.*?)\n---(?:\s*\n|$)", text, re.S)
    if not match:
        warnings.append(f"Missing frontmatter: {path}")
        return None
    fields = {}
    lines = match.group(1).splitlines()
    for i, line in enumerate(lines):
        field = re.match(r"^(name|description|disable-model-invocation):\s*(.*)$", line)
        if not field:
            continue
        key, value = field.groups()
        if value in (">", "|", ">-", "|-"):
            continuation = []
            for following in lines[i + 1:]:
                if following and not following[0].isspace():
                    break
                continuation.append(following.strip())
            value = " ".join(continuation)
        fields[key] = value.strip().strip("\"'")
    if not fields.get("description"):
        warnings.append(f"Missing/unsupported description: {path}")
        return None
    return {"name": fields.get("name", path.parent.name if path.name == "SKILL.md" else path.stem),
            "description": fields["description"], "path": str(path),
            "disable_model_invocation": fields.get("disable-model-invocation") == "true",
            "bytes": path.stat().st_size}


def project_session(records, leaf_id=None):
    """Active persisted branch and compacted context; summaries aren't direct evidence."""
    headers = [r for r in records if r.get("type") == "session"]
    nodes = [r for r in records if r.get("type") != "session"]
    warnings = []
    if not any("parentId" in r for r in nodes):
        warnings.append("Legacy/idless session: treated as linear; branch reconstruction unavailable")
        return headers + nodes, warnings
    by_id = {r["id"]: r for r in nodes if r.get("id")}
    leaf = leaf_id or next((r["id"] for r in reversed(nodes) if r.get("id")), None)
    path, seen = [], set()
    while leaf is not None:
        if leaf in seen or leaf not in by_id:
            warnings.append("Broken/cyclic branch ancestry; evidence incomplete")
            break
        seen.add(leaf)
        row = by_id[leaf]
        path.append(row)
        leaf = row.get("parentId")
    path.reverse()
    if leaf_id is None:
        warnings.append("Branch inferred from last persisted entry; an in-memory navigation without a new entry is not observable")
    compact = next((i for i in range(len(path) - 1, -1, -1) if path[i].get("type") == "compaction"), None)
    if compact is not None:
        row = path[compact]
        first = row.get("firstKeptEntryId")
        kept = next((i for i, r in enumerate(path[:compact + 1]) if r.get("id") == first), None)
        if kept is None:
            warnings.append("Invalid compaction boundary; pre-compaction evidence omitted")
            kept = compact
        path = [row] + path[kept:compact] + path[compact + 1:]
    edits = {r.get("targetId"): r.get("replacement") for r in path if r.get("type") == "context_edit"}
    projected = []
    for row in path:
        if row.get("id") in edits:
            replacement = edits[row["id"]]
            if replacement is None:
                continue
            row = dict(row)
            if row.get("type") == "message":
                row["message"] = {**row["message"], "content": replacement}
            elif row.get("type") == "custom_message":
                row["content"] = replacement
        projected.append(row)
    return headers + projected, warnings


def read_session_header(path):
    """Only the header is read before project-scope filtering."""
    try:
        with path.open(errors="replace") as stream:
            row = json.loads(stream.readline())
        return row if isinstance(row, dict) and row.get("type") == "session" else {}
    except (OSError, ValueError):
        return {}
