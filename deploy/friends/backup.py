"""Verified private snapshots of long-lived data. Never copy live rooms."""
import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import tempfile
import time
from contextlib import closing

DATABASES = ('accounts.sqlite', 'spy-words.sqlite')
TABLES = {DATABASES[0]: {'users', 'devices', 'results'}, DATABASES[1]: {'spy_packs', 'spy_words'}}
PENDING = 'accounts.sqlite.pending'
MANIFEST = 'manifest.json'
STATUS = 'backup-status.json'
FORMAT = 'penggeju-backup-v1'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def private_dir(path):
    require(not path.is_symlink(), 'Unexpected directory link')
    path.mkdir(mode=0o700, exist_ok=True)
    return path


def regular(path):
    require(not path.is_symlink() and path.is_file(), 'Expected regular file')
    return path


def safe_number(value):
    return type(value) is int and abs(value) <= (1 << 53) - 1


def valid_feats(items):
    valid = {'triple', 'regular', 'actor', 'detective', 'collector', 'farmer', 'allin', 'hero', 'prophet'}
    return (isinstance(items, list) and len(items) <= len(valid)
            and all(isinstance(item, str) and item in valid for item in items))


def pending(root):
    directory = root / PENDING
    require(not directory.is_symlink(), 'Invalid pending directory')
    jobs = {}
    if not directory.exists():
        return jobs
    for file in directory.iterdir():
        if file.name.endswith('.tmp'):
            continue
        require(re.fullmatch(r'[0-9a-f]{64}\.json', file.name), 'Invalid pending filename')
        if file.is_symlink() or (file.exists() and not file.is_file()):
            raise ValueError('Invalid pending job')
        try:
            data = file.read_bytes()
        except FileNotFoundError:
            # The account store deletes a pending file only after commit.
            continue
        job = json.loads(data)
        rows = job.get('rows')
        require(isinstance(job.get('id'), str) and hashlib.sha256(job['id'].encode()).hexdigest() == file.stem
                and ('gathering' not in job or re.fullmatch(r'[a-f0-9]{20}', str(job['gathering'])))
                and safe_number(job.get('at')) and job.get('mode') in ('friends', 'practice')
                and job.get('gameId') in ('ddz', 'poker', 'spy', 'uno', 'fuse', 'sync', 'dice', 'sketch', 'tianji')
                and isinstance(rows, list) and 1 <= len(rows) <= 12
                and all(isinstance(row, dict) and safe_number(row.get('change'))
                        and re.fullmatch(r'[1-9][0-9]{7}', str(row.get('uid')))
                        and valid_feats(row.get('feats', [])) for row in rows),
                'Invalid pending job')
        jobs[PENDING + '/' + file.name] = data
    return jobs


def copy_db(source, target):
    uri = regular(source).as_uri() + '?mode=ro'
    with closing(sqlite3.connect(uri, uri=True)) as src, closing(sqlite3.connect(target)) as dst:
        src.backup(dst, pages=256, sleep=0.05)
        # A standalone copy must never require a companion WAL.
        dst.execute('PRAGMA journal_mode=DELETE').fetchall()


def digest(path):
    result = hashlib.sha256()
    with regular(path).open('rb') as file:
        for block in iter(lambda: file.read(1024 * 1024), b''):
            result.update(block)
    return result.hexdigest()


def checksums(directory):
    names = [*DATABASES, *pending(directory)]
    return {name: digest(directory / name) for name in names}


def verify(directory):
    require(not directory.is_symlink(), 'Invalid directory')
    directory = directory.resolve(strict=True)
    info = json.loads(regular(directory / MANIFEST).read_bytes())
    require(info['format'] == FORMAT and info['files'] == checksums(directory), 'Backup checksum mismatch')
    for name in DATABASES:
        uri = (directory / name).as_uri() + '?mode=ro&immutable=1'
        with closing(sqlite3.connect(uri, uri=True)) as db:
            require(db.execute('PRAGMA quick_check').fetchall() == [('ok',)], 'Invalid database')
            tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            require(TABLES[name] <= tables, 'Wrong database schema')
            if name == DATABASES[0] and db.execute('PRAGMA user_version').fetchone()[0] >= 2:
                required = {'account_labels', 'account_label_history', 'account_label_batches'}
                require(required <= tables, 'Account labels missing')
            if name == DATABASES[0] and db.execute('PRAGMA user_version').fetchone()[0] >= 3:
                require({'account_looks', 'account_achievements', 'account_gatherings'} <= tables, 'Growth tables missing')
    return info


def prune(directory):
    # Never remove unrecognised, old-format, manual, or damaged directories.
    verified = []
    for path in sorted(directory.iterdir(), reverse=True):
        if not re.fullmatch(r'\d{8}-\d{6}-\d{6}Z', path.name) or path.is_symlink() or not path.is_dir():
            continue
        try:
            meta = verify(path)
            if meta['kind'] != 'daily' or meta['stamp'] != path.name:
                continue
            entries = list(path.rglob('*'))
            allowed = set(meta['files']) | {MANIFEST, PENDING}
            if any(p.is_symlink() or p.relative_to(path).as_posix() not in allowed for p in entries):
                continue
        except (ValueError, KeyError, TypeError, OSError, sqlite3.Error):
            continue
        verified.append((path, meta))
    for path, meta in verified[7:]:
        for name in meta['files']:
            (path / name).unlink()
        if (path / PENDING).is_dir():
            (path / PENDING).rmdir()
        (path / MANIFEST).unlink()
        path.rmdir()


def snapshot(root, automatic=False):
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%d-%H%M%S-%fZ')
    parent = private_dir(root / 'backups')
    if automatic:
        parent = private_dir(parent / 'daily')
    destination = parent / stamp
    with tempfile.TemporaryDirectory(dir=parent) as temporary:
        stage = Path(temporary) / 'snapshot'
        stage.mkdir(mode=0o700)
        # Pending records move into accounts.sqlite asynchronously. Repeat
        # if a retry crossed the snapshot. Replays are also idempotent.
        for _ in range(4):
            jobs = pending(root)
            copy_db(root / DATABASES[0], stage / DATABASES[0])
            if jobs == pending(root):
                break
        else:
            raise RuntimeError('Pending results unstable, retry later')
        if jobs:
            private_dir(stage / PENDING)
            for name, data in jobs.items():
                (stage / name).write_bytes(data)
        copy_db(root / DATABASES[1], stage / DATABASES[1])
        meta = dict(format=FORMAT, stamp=stamp, kind='daily' if automatic else 'manual',
                    files=checksums(stage))
        (stage / MANIFEST).write_text(json.dumps(meta), encoding='utf8')
        verify(stage)
        stage.rename(destination)
    if automatic:
        prune(parent)
    return destination


def restore(directory, destination):
    meta = verify(directory)
    require(not destination.exists() and not destination.is_symlink(), 'Target must not already exist')
    with tempfile.TemporaryDirectory(dir=destination.parent) as temporary:
        stage = Path(temporary) / 'restore'
        stage.mkdir(mode=0o700)
        for name, checksum in meta['files'].items():
            target = stage / name
            private_dir(target.parent)
            shutil.copyfile(regular(directory / name), target)
            require(digest(target) == checksum, 'Restored checksum mismatch')
        stage.rename(destination)


def update_status(root, success):
    status = root / STATUS
    try:
        previous = json.loads(status.read_bytes()) if not status.is_symlink() else {}
    except (OSError, ValueError):
        previous = {}
    data = {k: previous.get(k) if isinstance(previous, dict) and isinstance(previous.get(k), int)
            else None for k in ('backupAt', 'backupFailedAt')}
    data['backupAt' if success else 'backupFailedAt'] = int(time.time() * 1000)
    with tempfile.NamedTemporaryFile('w', dir=root, delete=False, encoding='utf8') as file:
        json.dump(data, file)
    os.replace(file.name, status)


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    parser.add_argument('directory', type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--automatic', action='store_true')
    mode.add_argument('--verify', action='store_true')
    mode.add_argument('--restore', action='store_true')
    parser.add_argument('target', type=Path, nargs='?')
    args = parser.parse_args()
    if args.restore != bool(args.target):
        parser.error('Use --restore BACKUP NEW_DIRECTORY to restore')
    if args.verify:
        verify(args.directory)
        print('Backup verified')
    elif args.restore:
        restore(args.directory, args.target)
        print('Restored verified files into', args.target)
    else:
        root = args.directory.resolve(strict=True)
        try:
            result = snapshot(root, args.automatic)
        except Exception:
            if args.automatic:
                update_status(root, False)
            raise
        if args.automatic:
            update_status(root, True)
        print('Verified backup:', result)


if __name__ == '__main__':
    main()
