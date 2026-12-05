#!/usr/bin/env python3
"""Install local KIESIS skills without overwriting existing skills."""
import argparse
import hashlib
from pathlib import Path
import shutil


def manifest(folder):
    return {str(p.relative_to(folder)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in folder.rglob('*') if p.is_file()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--project', required=True, type=Path)
    parser.add_argument('--agent', choices=['codex', 'claude', 'both'], default='codex')
    args = parser.parse_args()
    project = args.project.expanduser().resolve()
    if not project.is_dir():
        parser.error('Project folder must already exist.')
    src = Path(__file__).resolve().parent / 'skills'
    names = sorted(p for p in src.iterdir() if p.is_dir() and (p/'SKILL.md').is_file())
    if not names:
        parser.error('No skill folders found.')
    roots = {'codex': ['.agents'], 'claude': ['.claude'], 'both': ['.agents', '.claude']}[args.agent]
    plan = [(s, project / r / 'skills' / s.name) for r in roots for s in names]
    for s, d in plan:
        if not d.resolve().is_relative_to(project):
            parser.error(f'Unsafe destination: {d}')
        if d.exists() and (not d.is_dir() or manifest(s) != manifest(d)):
            parser.error(f'Existing different skill: {d}. Back up or merge manually; no changes made.')
    for s, d in plan:
        if d.exists():
            print(f'Already installed: {d}')
        else:
            d.parent.mkdir(parents=True, exist_ok=True)
            shutil.copytree(s, d)
            print(f'Installed: {d}')
    print('Start a new agent session in the project directory.')


if __name__ == '__main__':
    main()
